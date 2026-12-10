/**
 * The assistant's relay to Google's Gemini API. The API key lives only here, as the Worker secret
 * GEMINI_API_KEY; the browser never sees it. The browser builds the conversation (the plan summary, the
 * person's messages, the tools' answers) and runs the tools itself; this relay adds the key, fixes the model
 * and the limits, and counts each account's requests per day.
 */
import type { Account } from './auth.ts';
import type { Store } from './store.ts';

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_MODEL = 'gemini-3.5-flash';
/** Used when the main model stays busy. */
export const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_DAILY_LIMIT = 100;
/** Guests (no account yet): per guest, and per network, since a guest session costs nothing to make. */
export const DEFAULT_GUEST_LIMIT = 30;
export const DEFAULT_NETWORK_LIMIT = 80;
export const MAX_REQUEST_BYTES = 400 * 1024;
const MAX_TURNS = 80;
const MAX_OUTPUT_TOKENS = 4096;

/** The Gemini API (Google AI Studio), whatever the key looks like: "AIza…" and the newer "AQ.…" keys alike. */
export function geminiUrl(model: string): string {
  return `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`;
}

/** The model found to work when the configured one is not available to the key (kept while the Worker lives). */
let discovered: string | null = null;

/**
 * Asks Google which models this key may use and picks a Flash model that can generate content: the newest stable
 * one, else any. Google retires model names; this keeps the assistant answering without a redeploy.
 */
export async function pickModel(apiKey: string, fetchFn: (url: string, init: RequestInit) => Promise<Response>): Promise<string | null> {
  const response = await fetchFn(`${GEMINI_BASE}/models?pageSize=200`, { method: 'GET', headers: { 'x-goog-api-key': apiKey } }).catch(() => null);
  if (!response?.ok) return null;
  const json = (await response.json().catch(() => null)) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] } | null;
  const usable = (json?.models ?? [])
    .filter((m) => m.name && (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => m.name!.replace(/^models\//, ''));
  const flash = usable.filter((n) => /flash/.test(n) && !/lite|image|tts|audio|live|exp|preview|thinking/.test(n));
  const latest = usable.find((n) => n === 'gemini-flash-latest');
  const ranked = flash.sort((x, y) => y.localeCompare(x, undefined, { numeric: true }));
  return latest ?? ranked[0] ?? usable.find((n) => /flash/.test(n)) ?? null;
}

export interface AssistantConfig {
  apiKey: string | undefined;
  model?: string | undefined;
  dailyLimit?: number | undefined;
  guestLimit?: number | undefined;
  networkLimit?: number | undefined;
  /** A hash of the caller's IP address, for the guests' per-network limit. */
  network?: string | undefined;
  fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
  /** Wait before retrying a busy model (tests set 0). */
  retryMs?: number;
  /** "YYYY-MM-DD" in UTC; the daily limit resets at midnight UTC. */
  today?: string;
}

export interface RelayResponse {
  status: number;
  body: unknown;
}

const refuse = (status: number, message: string): RelayResponse => ({ status, body: { error: message } });

export async function relayChat(store: Store, account: Account, rawBody: string, config: AssistantConfig): Promise<RelayResponse> {
  if (!config.apiKey) return refuse(503, 'The assistant is not set up yet: the server has no Gemini API key.');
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

  // Only these fields reach Gemini, whatever else the request carried; the model and limits are the server's.
  const body: Record<string, unknown> = {
    contents: input.contents,
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.4 },
  };
  if (input.systemInstruction) body.systemInstruction = input.systemInstruction;
  if (input.tools) body.tools = input.tools;
  if (input.toolConfig) body.toolConfig = input.toolConfig;

  const fetchFn = config.fetchFn ?? ((url: string, init: RequestInit) => fetch(url, init));
  const call = (model: string): Promise<Response> =>
    fetchFn(geminiUrl(model), { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey! }, body: JSON.stringify(body) });
  let response: Response;
  try {
    response = await call(discovered ?? (config.model || DEFAULT_MODEL));
    // The model is not available to this key (retired, or not in its tier): find one that is, once.
    if (response.status === 404) {
      const model = await pickModel(config.apiKey, fetchFn);
      if (model) {
        discovered = model;
        response = await call(model);
      }
    }
    // Busy (Gemini answers 503 or 429 at peak times): once more shortly, then the newest Flash model the key may use
    // (newer models are often the less crowded ones), then the lighter Flash model.
    const busy = (): boolean => response.status === 503 || response.status === 429;
    if (busy()) {
      await new Promise((r) => setTimeout(r, config.retryMs ?? 1200));
      response = await call(discovered ?? (config.model || DEFAULT_MODEL));
    }
    if (busy()) {
      const newest = await pickModel(config.apiKey, fetchFn);
      if (newest && newest !== (discovered ?? (config.model || DEFAULT_MODEL))) {
        response = await call(newest);
        if (response.ok) discovered = newest;
      }
    }
    if (busy()) response = await call(FALLBACK_MODEL);
  } catch {
    return refuse(502, 'Could not reach the assistant. Try again in a moment.');
  }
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
    const reason = json?.error?.status;
    const why = typeof json?.error?.message === 'string' ? ' (' + json.error.message.slice(0, 300) + ')' : '';
    if (response.status === 429) return refuse(429, 'The assistant is busy right now. Try again in a minute.');
    if (reason === 'PERMISSION_DENIED' || reason === 'UNAUTHENTICATED' || response.status === 403) {
      return refuse(502, 'The server could not use the Gemini API key. The site owner needs to check it.' + why);
    }
    // Google's own message (it never contains the key) says what is wrong: a retired model, a key without access.
    const detail = typeof json?.error?.message === 'string' ? ': ' + json.error.message.slice(0, 300) : text ? ': ' + text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    return refuse(502, 'The assistant could not answer (' + response.status + detail + '). Try again.');
  }
  return {
    status: 200,
    body: { candidates: json.candidates ?? [], promptFeedback: json.promptFeedback, usage: { today: used, limit } },
  };
}
