/**
 * The assistant's relay: to OpenRouter when the Worker has OPENROUTER_API_KEY (openrouter.ts), otherwise to
 * Google's Gemini API with GEMINI_API_KEY. Never both for one message: with OpenRouter set, nothing goes to
 * Google. The keys live only here; the browser never sees them. The browser builds the conversation (the plan summary, the
 * person's messages, the tools' answers) and runs the tools itself; this relay adds the key, fixes the model
 * and the limits, and counts each account's requests per day.
 */
import type { Account } from './auth.ts';
import { openRouterChat } from './openrouter.ts';
import type { OpenRouterConfig } from './openrouter.ts';
import type { Store } from './store.ts';

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/** Used when the main model stays busy. */
export const FALLBACK_MODEL = 'gemini-3.5-flash';
export const DEFAULT_DAILY_LIMIT = 100;
/** Guests (no account yet): per guest, and per network, since a guest session costs nothing to make. */
export const DEFAULT_GUEST_LIMIT = 30;
export const DEFAULT_NETWORK_LIMIT = 80;
/** Pictures are sent inside the conversation, so a request can be large; the Worker itself stops at 3 MB. */
export const MAX_REQUEST_BYTES = 3 * 1024 * 1024;
const MAX_TURNS = 80;
const MAX_OUTPUT_TOKENS = 4096;

/** The Gemini API (Google AI Studio), whatever the key looks like: "AIza…" and the newer "AQ.…" keys alike. */
export function geminiUrl(model: string): string {
  return `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`;
}

/** The model found to work when the configured one is not available to the key (kept while the Worker lives). */
let discovered: string | null = null;
/** Models that answered busy, and until when they are skipped. */
const busyUntil = new Map<string, number>();
const BUSY_MS = 5 * 60_000;

/** For tests: forget what earlier calls learnt. */
export function resetModelMemory(): void {
  discovered = null;
  busyUntil.clear();
}

/**
 * Asks Google which models this key may use and picks a Flash model that can generate content: the newest stable
 * one, else any. Google retires model names; this keeps the assistant answering without a redeploy.
 */
export async function pickModel(apiKey: string, fetchFn: (url: string, init: RequestInit) => Promise<Response>, skip: Set<string> = new Set()): Promise<string | null> {
  const response = await fetchFn(`${GEMINI_BASE}/models?pageSize=200`, { method: 'GET', headers: { 'x-goog-api-key': apiKey } }).catch(() => null);
  if (!response?.ok) return null;
  const json = (await response.json().catch(() => null)) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] } | null;
  const usable = (json?.models ?? [])
    .filter((m) => m.name && (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => m.name!.replace(/^models\//, ''))
    .filter((n) => !skip.has(n));
  const flash = usable.filter((n) => /flash/.test(n) && !/lite|image|tts|audio|live|exp|preview|thinking/.test(n));
  const latest = usable.find((n) => n === 'gemini-flash-latest');
  const ranked = flash.sort((x, y) => y.localeCompare(x, undefined, { numeric: true }));
  return latest ?? ranked[0] ?? usable.find((n) => /flash/.test(n)) ?? null;
}

export interface AssistantConfig {
  apiKey: string | undefined;
  model?: string | undefined;
  /** Set when the Worker has an OpenRouter key: every message then goes there. */
  openRouter?: OpenRouterConfig | undefined;
  dailyLimit?: number | undefined;
  guestLimit?: number | undefined;
  networkLimit?: number | undefined;
  /** A hash of the caller's IP address, for the guests' per-network limit. */
  network?: string | undefined;
  fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
  /** How long to wait for the main model before trying the light one, and for any call. */
  firstTimeoutMs?: number;
  timeoutMs?: number;
  /** After how long a second, identical request is sent alongside a slow first one (default 8 s). */
  hedgeMs?: number;
  now?: () => number;
  /** "YYYY-MM-DD" in UTC; the daily limit resets at midnight UTC. */
  today?: string;
}

export interface RelayResponse {
  status: number;
  body: unknown;
  trace?: string;
}

const refuse = (status: number, message: string): RelayResponse => ({ status, body: { error: message } });

export async function relayChat(store: Store, account: Account, rawBody: string, config: AssistantConfig): Promise<RelayResponse> {
  if (!config.apiKey && !config.openRouter) return refuse(503, 'The assistant is not set up yet: the server has no API key.');
  if (new TextEncoder().encode(rawBody).length > MAX_REQUEST_BYTES) return refuse(413, 'The conversation is too long. Start a new chat.');
  let input: { contents?: unknown; systemInstruction?: unknown; tools?: unknown; toolConfig?: unknown };
  try {
    input = JSON.parse(rawBody) as typeof input;
  } catch {
    return refuse(400, 'The request is not JSON.');
  }
  if (!Array.isArray(input.contents) || input.contents.length === 0 || input.contents.length > MAX_TURNS) {
    return refuse(400, 'The conversation is empty or too long. Start a new chat.');
  }

  const limit = account.guest ? (config.guestLimit ?? DEFAULT_GUEST_LIMIT) : (config.dailyLimit ?? DEFAULT_DAILY_LIMIT);
  const day = config.today ?? new Date().toISOString().slice(0, 10);
  if (account.guest && config.network) {
    const fromNetwork = await store.countRequest('net:' + config.network, day);
    if (fromNetwork > (config.networkLimit ?? DEFAULT_NETWORK_LIMIT)) {
      return refuse(429, 'Many guests are chatting from your network today. Sign in to keep going: accounts have their own limit.');
    }
  }
  const used = await store.countRequest(account.uid, day);
  if (used > limit) {
    return refuse(429, account.guest ? `That's today's ${limit} guest messages. Sign in to keep going: your account gets more.` : `You have used today's ${limit} assistant messages. They reset at midnight UTC.`);
  }

  if (config.openRouter) {
    const answer = await openRouterChat(input as Parameters<typeof openRouterChat>[0], config.openRouter);
    return answer.status === 200 ? { ...answer, body: { ...(answer.body as object), usage: { today: used, limit } } } : answer;
  }
  const geminiKey = config.apiKey!;

  // Only these fields reach Gemini, whatever else the request carried; the model and limits are the server's.
  const body: Record<string, unknown> = {
    contents: input.contents,
    // Brief thinking: Gemini 3's default thinks for a long time (over a minute on a full plan), which a chat cannot
    // wait for. Dropped again below if a model refuses the setting.
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.4, thinkingConfig: { thinkingLevel: 'low' } },
  };
  if (input.systemInstruction) body.systemInstruction = input.systemInstruction;
  if (input.tools) body.tools = input.tools;
  if (input.toolConfig) body.toolConfig = input.toolConfig;

  const fetchFn = config.fetchFn ?? ((url: string, init: RequestInit) => fetch(url, init));
  // What each call cost, for the x-atlas-trace header: "gemini-3.5-flash 200 4120ms".
  const trace: string[] = [];
  const once = async (model: string, timeoutMs: number, cancel?: AbortSignal): Promise<Response> => {
    const started = Date.now();
    let r: Response;
    try {
      r = await fetchFn(geminiUrl(model), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify(body),
        signal: cancel ? AbortSignal.any([AbortSignal.timeout(timeoutMs), cancel]) : AbortSignal.timeout(timeoutMs),
      });
    } catch {
      r = new Response(JSON.stringify({ error: { message: cancel?.aborted ? 'cancelled' : 'timed out' } }), { status: 503 });
    }
    trace.push(model + ' ' + r.status + (cancel?.aborted ? ' cancelled ' : ' ') + (Date.now() - started) + 'ms');
    return r;
  };
  // Gemini usually answers in 1 to 3 s, but now and then one request stalls for a minute. So when the first has not
  // answered after a few seconds, the same request goes again alongside it, and the first good answer wins.
  const hedgeMs = config.hedgeMs ?? 8_000;
  const call = (model: string, timeoutMs: number): Promise<Response> =>
    new Promise<Response>((resolve) => {
      const cancels: AbortController[] = [];
      let open = 0;
      let settled = false;
      // Cancels the others, never the winner: its body is still being read.
      const finish = (r: Response, winner: AbortController): void => {
        settled = true;
        clearTimeout(timer);
        for (const c of cancels) if (c !== winner) c.abort();
        resolve(r);
      };
      const start = (): void => {
        const c = new AbortController();
        cancels.push(c);
        open++;
        void once(model, timeoutMs, c.signal).then((r) => {
          open--;
          if (settled) return;
          if (r.status !== 503 && r.status !== 429) return finish(r, c);
          // Busy: the next model is tried (by the caller) once nothing is still waiting here.
          if (open === 0) finish(r, c);
        });
      };
      const timer = setTimeout(() => {
        if (!settled) start();
      }, hedgeMs);
      start();
    });
  const now = config.now ?? Date.now;
  let response: Response | null = null;
  try {
    // The main model, then the light one. A model that is busy (Gemini answers 503 or 429 at peak times, sometimes
    // after 20 s) is skipped for five minutes, so only one person waits for it, not everyone.
    const order = [discovered ?? (config.model || DEFAULT_MODEL), FALLBACK_MODEL].filter((m, i, all) => all.indexOf(m) === i);
    const ready = order.filter((m) => (busyUntil.get(m) ?? 0) <= now());
    for (const [i, model] of (ready.length ? ready : order).entries()) {
      response = await call(model, i === 0 && ready.length > 1 ? (config.firstTimeoutMs ?? 30_000) : (config.timeoutMs ?? 60_000));
      // A model that does not know the thinking setting answers 400: ask again without it.
      if (response.status === 400 && (body.generationConfig as Record<string, unknown>).thinkingConfig) {
        delete (body.generationConfig as Record<string, unknown>).thinkingConfig;
        response = await call(model, config.timeoutMs ?? 60_000);
      }
      // Not available to this key (retired, or not in its tier): find one that is, once.
      if (response.status === 404) {
        const picked = await pickModel(geminiKey, fetchFn);
        if (picked && picked !== model) {
          discovered = picked;
          response = await call(picked, config.timeoutMs ?? 60_000);
        }
      }
      if (response.status !== 503 && response.status !== 429) break;
      busyUntil.set(model, now() + BUSY_MS);
    }
    // Both busy: any other Flash model this key may use (another generation is often less crowded).
    if (response && (response.status === 503 || response.status === 429)) {
      const other = await pickModel(geminiKey, fetchFn, new Set(order));
      if (other) response = await call(other, config.timeoutMs ?? 60_000);
    }
  } catch {
    return refuse(502, 'Could not reach the assistant. Try again in a moment.');
  }
  if (!response) return refuse(502, 'Could not reach the assistant. Try again in a moment.');
  const text = await response.text().catch(() => '');
  const json = ((): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  })() as {
    candidates?: unknown;
    usageMetadata?: unknown;
    promptFeedback?: unknown;
    error?: { message?: string; status?: string };
  } | null;
  if (!response.ok || !json) {
    const failed = (r: RelayResponse): RelayResponse => ({ ...r, trace: trace.join(', ') });
    const reason = json?.error?.status;
    const why = typeof json?.error?.message === 'string' ? ' (' + json.error.message.slice(0, 300) + ')' : '';
    if (response.status === 429) return failed(refuse(429, 'The assistant is busy right now. Try again in a minute.'));
    if (reason === 'PERMISSION_DENIED' || reason === 'UNAUTHENTICATED' || response.status === 403) {
      return failed(refuse(502, 'The server could not use the Gemini API key. The site owner needs to check it.' + why));
    }
    // Google's own message (it never contains the key) says what is wrong: a retired model, a key without access.
    const detail = typeof json?.error?.message === 'string' ? ': ' + json.error.message.slice(0, 300) : text ? ': ' + text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    return failed(refuse(502, 'The assistant could not answer (' + response.status + detail + '). Try again.'));
  }
  // How much it wrote and thought, and why it stopped: shows when an answer runs long.
  const usage = json.usageMetadata as { candidatesTokenCount?: number; thoughtsTokenCount?: number } | undefined;
  const stop = (json.candidates as { finishReason?: string }[] | undefined)?.[0]?.finishReason;
  if (usage) trace.push(`out ${usage.candidatesTokenCount ?? 0} think ${usage.thoughtsTokenCount ?? 0}${stop ? ' ' + stop : ''}`);
  return {
    status: 200,
    body: { candidates: json.candidates ?? [], promptFeedback: json.promptFeedback, usage: { today: used, limit } },
    trace: trace.join(', '),
  };
}
