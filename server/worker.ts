/**
 * The Atlas API: a Cloudflare Worker that gives Atlas accounts (signed in with Firebase Authentication)
 *   - Account Sync:  /v1/git/...        the GitHub API slice GitHub Sync uses, per account (git.ts)
 *   - the assistant: POST /v1/assistant  a relay to Gemini with the server's key (assistant.ts)
 *   - DELETE /v1/account                 removes everything stored for the account
 *
 * Deployed from server/ with `npx wrangler deploy` (see server/README.md).
 */
import { relayChat } from './assistant.ts';
import { verifyIdToken } from './auth.ts';
import { D1Store } from './d1-store.ts';
import type { D1Like } from './d1-store.ts';
import { GitService } from './git.ts';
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
  DAILY_LIMIT?: string;
  GUEST_LIMIT?: string;
  NETWORK_LIMIT?: string;
  /**
   * Secret shared with the website's /atlas/api proxy (a Cloudflare Pages Function). Requests through it come from
   * Cloudflare, not the visitor; with this secret the proxy passes on the visitor's address for the guest limits.
   */
  PROXY_SECRET?: string;
}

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
  const assistant = url.pathname === '/v1/assistant';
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
  if (url.pathname === '/v1/assistant' && request.method === 'POST') {
    const result = await relayChat(store, auth.account, raw, {
      apiKey: env.GEMINI_API_KEY,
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
