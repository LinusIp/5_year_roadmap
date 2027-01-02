/**
 * The Atlas API: a Cloudflare Worker that gives Atlas accounts (signed in with Firebase Authentication)
 *   - Account Sync:  /v1/git/...        the GitHub API slice GitHub Sync uses, per account (git.ts)
 *   - the assistant: POST /v1/assistant  a relay to the AI provider with the server's key (assistant.ts)
 *                    GET  /v1/assistant  whether this account may use it
 *                    POST /v1/assistant/transcribe, /v1/assistant/speak  voice (openrouter.ts)
 *     For its owners only (the OWNERS secret), unless ASSISTANT_PUBLIC is "1".
 *   - DELETE /v1/account                 removes everything stored for the account
 *
 * Deployed from server/ with `npx wrangler deploy` (see server/README.md).
 */
import { relayChat } from './assistant.ts';
import { verifyIdToken } from './auth.ts';
import type { Account } from './auth.ts';
import { D1Store } from './d1-store.ts';
import type { D1Like } from './d1-store.ts';
import { GitService } from './git.ts';
import { speak, transcribe } from './openrouter.ts';
import type { OpenRouterConfig } from './openrouter.ts';
import type { Store } from './store.ts';

export interface Env {
  DB: D1Like;
  /** The Firebase project id, e.g. "atlas-12345". */
  FIREBASE_PROJECT_ID: string;
  /** Comma-separated origins the browser may call from. */
  ALLOWED_ORIGINS: string;
  /** Secret. */
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Secret. When set, the assistant runs on OpenRouter and nothing goes to Gemini. */
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  STT_MODEL?: string;
  TTS_MODEL?: string;
  TTS_VOICE?: string;
  /** Secret: who may use the assistant, comma-separated: account ids, or the verified emails they sign in with. */
  OWNERS?: string;
  /** "1" opens the assistant to everyone, guests included, within the limits below. */
  ASSISTANT_PUBLIC?: string;
  DAILY_LIMIT?: string;
  GUEST_LIMIT?: string;
  NETWORK_LIMIT?: string;
  VOICE_LIMIT?: string;
  /**
   * Secret shared with the website's /atlas/api proxy (a Cloudflare Pages Function). Requests through it come from
   * Cloudflare, not the visitor; with this secret the proxy passes on the visitor's address for the guest limits.
   */
  PROXY_SECRET?: string;
}

/** Recordings and spoken sentences per account per day. */
export const DEFAULT_VOICE_LIMIT = 1500;

const positive = (v: string | undefined): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export async function networkHash(request: Request, salt: string, proxySecret?: string): Promise<string | undefined> {
  const viaProxy = !!proxySecret && request.headers.get('x-atlas-proxy') === proxySecret;
  const ip = (viaProxy && request.headers.get('x-atlas-client-ip')) || request.headers.get('cf-connecting-ip');
  if (!ip) return undefined;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + ip));
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Whether this account may use the assistant. With no owner set, nobody may: it never opens by accident. */
export function mayUseAssistant(account: Account, env: Pick<Env, 'OWNERS' | 'ASSISTANT_PUBLIC'>): boolean {
  if (env.ASSISTANT_PUBLIC === '1') return true;
  if (account.guest) return false;
  const owners = (env.OWNERS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  return owners.some((o) => o === account.uid || (o.includes('@') && o.toLowerCase() === account.email.toLowerCase()));
}

const MAX_BODY_BYTES = 3 * 1024 * 1024;

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export async function handleRequest(request: Request, env: Env, store: Store, fetchFn?: typeof fetch): Promise<Response> {
  const cors = corsHeaders(request, env);
  const url = new URL(request.url);
  // A browser on another site gets no CORS headers, so it cannot read any answer.
  if (request.method === 'OPTIONS') return new Response(null, { status: cors['access-control-allow-origin'] ? 204 : 403, headers: cors });
  if (url.pathname === '/v1/health') return json({ ok: true }, 200, cors);

  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) return json({ message: 'Request too large.' }, 413, cors);
  const raw = ['GET', 'HEAD', 'DELETE'].includes(request.method) ? '' : await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ message: 'Request too large.' }, 413, cors);

  // Guests may use the assistant only; sync and deleting an account need a real account.
  const assistant = url.pathname === '/v1/assistant' || url.pathname.startsWith('/v1/assistant/');
  const auth = await verifyIdToken(request.headers.get('authorization'), env.FIREBASE_PROJECT_ID, { ...(fetchFn ? { fetchFn } : {}), allowGuests: assistant });
  if (!auth.ok) return json({ message: auth.message, error: auth.message }, auth.status, cors);

  if (url.pathname.startsWith('/v1/git/')) {
    let body: unknown = undefined;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ message: 'Problems parsing JSON' }, 400, cors);
      }
    }
    const result = await new GitService(store, auth.account).handle(request.method, url.pathname.slice('/v1/git'.length) + url.search, body);
    return json(result.body, result.status, cors);
  }
  const openRouter: OpenRouterConfig | undefined = env.OPENROUTER_API_KEY
    ? { apiKey: env.OPENROUTER_API_KEY, model: env.OPENROUTER_MODEL, sttModel: env.STT_MODEL, ttsModel: env.TTS_MODEL, ttsVoice: env.TTS_VOICE, ...(fetchFn ? { fetchFn } : {}) }
    : undefined;
  if (assistant) {
    const allowed = mayUseAssistant(auth.account, env);
    if (url.pathname === '/v1/assistant' && request.method === 'GET') {
      return json({ allowed, ...(allowed ? { provider: openRouter ? 'openrouter' : 'gemini', voice: Boolean(openRouter) } : {}) }, 200, cors);
    }
    if (!allowed) return json({ error: 'The assistant is private for now.' }, 403, cors);
  }
  if (request.method === 'POST' && (url.pathname === '/v1/assistant/transcribe' || url.pathname === '/v1/assistant/speak')) {
    if (!openRouter) return json({ error: 'Voice needs the OpenRouter key on the server.' }, 503, cors);
    // Voice has its own daily count, so a long talk does not use up the messages.
    const used = await store.countRequest('voice:' + auth.account.uid, new Date().toISOString().slice(0, 10));
    if (used > (positive(env.VOICE_LIMIT) ?? DEFAULT_VOICE_LIMIT)) return json({ error: "That is today's voice limit. It resets at midnight UTC." }, 429, cors);
    let input: Record<string, unknown>;
    try {
      input = Object(JSON.parse(raw)) as Record<string, unknown>;
    } catch {
      return json({ error: 'The request is not JSON.' }, 400, cors);
    }
    if (url.pathname.endsWith('/transcribe')) {
      const result = await transcribe(input, openRouter);
      return json(result.body, result.status, cors);
    }
    const said = await speak(input, openRouter);
    if (!said.ok) return json(said.error.body, said.error.status, cors);
    return new Response(said.audio, { status: 200, headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store', ...cors } });
  }
  if (url.pathname === '/v1/assistant' && request.method === 'POST') {
    const result = await relayChat(store, auth.account, raw, {
      apiKey: env.GEMINI_API_KEY,
      openRouter,
      model: env.GEMINI_MODEL,
      dailyLimit: positive(env.DAILY_LIMIT),
      guestLimit: positive(env.GUEST_LIMIT),
      networkLimit: positive(env.NETWORK_LIMIT),
      network: auth.account.guest ? await networkHash(request, env.FIREBASE_PROJECT_ID, env.PROXY_SECRET) : undefined,
      ...(fetchFn ? { fetchFn } : {}),
    });
    return json(result.body, result.status, { ...cors, ...(result.trace ? { 'x-atlas-trace': result.trace, 'access-control-expose-headers': 'x-atlas-trace' } : {}) });
  }
  if (url.pathname === '/v1/account' && request.method === 'DELETE') {
    await store.deleteAccount(auth.account.uid);
    await store.deleteAccount('voice:' + auth.account.uid);
    return json(null, 204, cors);
  }
  return json({ message: 'Not Found' }, 404, cors);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(request, env, new D1Store(env.DB));
    } catch (err) {
      console.error(err instanceof Error ? err.stack : err);
      return json({ message: 'Something went wrong on the server.' }, 500, corsHeaders(request, env));
    }
  },
};
