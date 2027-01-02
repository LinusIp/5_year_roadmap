/**
 * The Atlas API (server/): sign-in tokens, the per-account Git store behind Account Sync, the assistant relay,
 * and, end to end, the app's real sync engine syncing two devices of one account through the Worker.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';
import { splitSeed } from '../../scripts/lib/vite-plugin-seed.ts';
import { AtlasDB } from '../../src/db/db.ts';
import { addEntry, editLog } from '../../src/lib/logs.ts';
import type { AppSeed } from '../../src/seed/schema.ts';
import { adoptDeviceId } from '../../src/sync/device.ts';
import { SyncEngine } from '../../src/sync/engine.ts';
import { queuedWrites } from '../../src/sync/middleware.ts';
import { relayChat, resetModelMemory } from '../../server/assistant.ts';
import { FIREBASE_JWKS, resetKeyCache, verifyIdToken } from '../../server/auth.ts';
import { GitService, blobSha } from '../../server/git.ts';
import { MemoryStore } from '../../server/store.ts';
import { handleRequest, networkHash } from '../../server/worker.ts';
import type { Env } from '../../server/worker.ts';

const PROJECT = 'atlas-test';
const API = 'https://api.atlas.test';
const ORIGIN = 'https://linusip.github.io';

/* ------------------------------------------------------------------ signed test tokens */

let keys: CryptoKeyPair;
let jwk: JsonWebKey;
const b64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (o: unknown): string => b64url(new TextEncoder().encode(JSON.stringify(o)));

beforeAll(async () => {
  keys = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
});

async function token(claims: Record<string, unknown> = {}, kid = 'k1'): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'RS256', kid, typ: 'JWT' });
  const body = enc({ iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT, sub: 'user-1', iat: now - 10, exp: now + 3600, auth_time: now - 10, email: 'a@example.com', email_verified: true, name: 'Ada', ...claims });
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(head + '.' + body)));
  return head + '.' + body + '.' + b64url(sig);
}

/** Google's key endpoint, answered locally; everything else (Gemini) through `gemini`. */
function fakeFetch(gemini?: (url: string, init: RequestInit) => Promise<Response>) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === FIREBASE_JWKS) return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256' }] }), { headers: { 'cache-control': 'max-age=3600' } });
    if (gemini) return gemini(url, init ?? {});
    throw new Error('unexpected fetch ' + url);
  }) as typeof fetch;
}

const env = (extra: Partial<Env> = {}): Env => ({ DB: undefined as never, FIREBASE_PROJECT_ID: PROJECT, ALLOWED_ORIGINS: ORIGIN, ASSISTANT_PUBLIC: '1', ...extra });

beforeEach(() => {
  resetKeyCache();
  resetModelMemory();
});

/* ------------------------------------------------------------------ sign-in tokens */

describe('sign-in tokens', () => {
  const check = async (t: string | null) => verifyIdToken(t === null ? null : 'Bearer ' + t, PROJECT, { fetchFn: fakeFetch() });

  it('accepts a valid, verified Firebase token and names the account', async () => {
    expect(await check(await token())).toEqual({ ok: true, account: { uid: 'user-1', email: 'a@example.com', name: 'Ada' } });
  });

  it('refuses a missing, expired, foreign, unverified, unknown-key or tampered token', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await check(null)).ok).toBe(false);
    expect((await check(await token({ exp: now - 600 }))).ok).toBe(false);
    expect((await check(await token({ aud: 'someone-else' }))).ok).toBe(false);
    expect((await check(await token({ iss: 'https://securetoken.google.com/someone-else' }))).ok).toBe(false);
    expect(await check(await token({ email_verified: false }))).toMatchObject({ ok: false, status: 403 });
    expect((await check(await token({}, 'unknown-kid'))).ok).toBe(false);
    const [h, , s] = (await token()).split('.');
    expect((await check(h + '.' + enc({ sub: 'attacker', aud: PROJECT }) + '.' + s)).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ the Git store */

describe('the per-account Git store', () => {
  const ada = { uid: 'ada', email: 'ada@example.com', name: 'Ada' };

  it('gives blobs real Git shas and builds trees and commits on them', async () => {
    const git = new GitService(new MemoryStore(), ada);
    const blob = await git.handle('POST', '/repos/me/atlas/git/blobs', { content: 'hello\n', encoding: 'utf-8' });
    // `printf 'hello\n' | git hash-object --stdin`
    expect(blob).toEqual({ status: 201, body: { sha: 'ce013625030ba8dba906f756967f9e9ca394464a' } });
    expect(await blobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    const read = await git.handle('GET', '/repos/me/atlas/git/blobs/ce013625030ba8dba906f756967f9e9ca394464a', undefined);
    expect(atob((read.body as { content: string }).content)).toBe('hello\n');
  });

  it('starts empty, takes a first file, then moves the branch only by fast-forward', async () => {
    const git = new GitService(new MemoryStore(), ada);
    expect((await git.handle('GET', '/repos/me/atlas/git/ref/heads/main', undefined)).status).toBe(404);
    const first = await git.handle('PUT', '/repos/me/atlas/contents/README.md', { message: 'set up', content: btoa('# Atlas\n'), branch: 'main' });
    const root = (first.body as { commit: { sha: string } }).commit.sha;
    const head = await git.handle('GET', '/repos/me/atlas/git/ref/heads/main', undefined);
    expect((head.body as { object: { sha: string } }).object.sha).toBe(root);

    const commitOn = async (parent: string, path: string, text: string) => {
      const tree = (await git.handle('GET', '/repos/me/atlas/git/commits/' + parent, undefined)).body as { tree: { sha: string } };
      const blob = (await git.handle('POST', '/repos/me/atlas/git/blobs', { content: text })).body as { sha: string };
      const next = (await git.handle('POST', '/repos/me/atlas/git/trees', { base_tree: tree.tree.sha, tree: [{ path, sha: blob.sha }] })).body as { sha: string };
      return ((await git.handle('POST', '/repos/me/atlas/git/commits', { message: 'm', tree: next.sha, parents: [parent] })).body as { sha: string }).sha;
    };
    const a = await commitOn(root, 'state/a.json', '{}');
    const b = await commitOn(root, 'state/b.json', '{}');
    expect((await git.handle('PATCH', '/repos/me/atlas/git/refs/heads/main', { sha: a, force: false })).status).toBe(200);
    // b was built on root, not on a: another device moved the branch first.
    expect((await git.handle('PATCH', '/repos/me/atlas/git/refs/heads/main', { sha: b, force: false })).status).toBe(422);

    const tree = (await git.handle('GET', '/repos/me/atlas/git/commits/' + a, undefined)).body as { tree: { sha: string } };
    const listing = (await git.handle('GET', '/repos/me/atlas/git/trees/' + tree.tree.sha + '?recursive=1', undefined)).body as { tree: { path: string }[] };
    expect(listing.tree.map((e) => e.path).sort()).toEqual(['README.md', 'state/a.json']);
  });

  it('keeps accounts apart: one account cannot read another\'s objects or branch', async () => {
    const store = new MemoryStore();
    const one = new GitService(store, ada);
    const two = new GitService(store, { uid: 'bob', email: 'bob@example.com', name: 'Bob' });
    const sha = ((await one.handle('POST', '/repos/me/atlas/git/blobs', { content: 'private' })).body as { sha: string }).sha;
    await one.handle('PUT', '/repos/me/atlas/contents/README.md', { message: 'x', content: btoa('x') });
    expect((await two.handle('GET', '/repos/me/atlas/git/blobs/' + sha, undefined)).status).toBe(404);
    expect((await two.handle('GET', '/repos/ada/atlas/git/ref/heads/main', undefined)).status).toBe(404);
  });

  it('refuses paths that climb out, and files over the size limit', async () => {
    const git = new GitService(new MemoryStore(), ada);
    const sha = ((await git.handle('POST', '/repos/me/atlas/git/blobs', { content: 'x' })).body as { sha: string }).sha;
    for (const path of ['../x', 'a/../b', '/abs', 'a//b']) expect((await git.handle('POST', '/repos/me/atlas/git/trees', { tree: [{ path, sha }] })).status).toBe(422);
    expect((await git.handle('POST', '/repos/me/atlas/git/blobs', { content: 'x'.repeat(2 * 1024 * 1024 + 1) })).status).toBe(413);
  });
});

/* ------------------------------------------------------------------ the Worker */

describe('the Worker', () => {
  it('answers CORS only for the allowed origin, and nothing without a sign-in', async () => {
    const store = new MemoryStore();
    const pre = (origin: string) => handleRequest(new Request(API + '/v1/assistant', { method: 'OPTIONS', headers: { origin } }), env(), store, fakeFetch());
    expect((await pre(ORIGIN)).headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect((await pre('https://evil.example')).status).toBe(403);
    const anon = await handleRequest(new Request(API + '/v1/git/user', { headers: { origin: ORIGIN } }), env(), store, fakeFetch());
    expect(anon.status).toBe(401);
  });

  it('deletes everything an account stored', async () => {
    const store = new MemoryStore();
    const auth = { authorization: 'Bearer ' + (await token()) };
    await handleRequest(new Request(API + '/v1/git/repos/me/atlas/git/blobs', { method: 'POST', headers: auth, body: JSON.stringify({ content: 'mine' }) }), env(), store, fakeFetch());
    expect(store.objects.size).toBe(1);
    expect((await handleRequest(new Request(API + '/v1/account', { method: 'DELETE', headers: auth }), env(), store, fakeFetch())).status).toBe(204);
    expect(store.objects.size).toBe(0);
  });
});

/* ------------------------------------------------------------------ the assistant relay */

describe('the assistant relay', () => {
  const ada = { uid: 'ada', email: 'ada@example.com', name: 'Ada' };
  const chat = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], tools: [{ functionDeclarations: [] }], generationConfig: { maxOutputTokens: 999999 }, model: 'gemini-ultra' });

  it('adds the key server-side, fixes the model and limits, and passes the answer back', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'Hello!' }] } }] }));
    };
    const result = await relayChat(new MemoryStore(), ada, chat, { apiKey: 'secret-key', fetchFn, today: '2026-12-10' });
    expect(result).toMatchObject({ status: 200, body: { candidates: [{ content: { role: 'model', parts: [{ text: 'Hello!' }] } }], usage: { today: 1, limit: 100 } } });
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect((calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-key');
    const sent = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(sent.generationConfig).toEqual({ maxOutputTokens: 4096, temperature: 0.4, thinkingConfig: { thinkingLevel: 'low' } });
    expect(sent.model).toBeUndefined();
  });

  it('counts each account\'s messages per day and stops at the limit', async () => {
    const store = new MemoryStore();
    const fetchFn = async () => new Response(JSON.stringify({ candidates: [] }));
    for (let i = 0; i < 3; i++) expect((await relayChat(store, ada, chat, { apiKey: 'k', fetchFn, dailyLimit: 3, today: '2026-12-10' })).status).toBe(200);
    expect((await relayChat(store, ada, chat, { apiKey: 'k', fetchFn, dailyLimit: 3, today: '2026-12-10' })).status).toBe(429);
    expect((await relayChat(store, { ...ada, uid: 'bob' }, chat, { apiKey: 'k', fetchFn, dailyLimit: 3, today: '2026-12-10' })).status).toBe(200);
    expect((await relayChat(store, ada, chat, { apiKey: 'k', fetchFn, dailyLimit: 3, today: '2026-12-11' })).status).toBe(200);
  });

  it('says so plainly when the server has no key', async () => {
    expect(await relayChat(new MemoryStore(), ada, chat, { apiKey: undefined })).toMatchObject({ status: 503 });
  });
});

/* ------------------------------------------------------------------ Account Sync end to end */

describe('Account Sync through the Worker', () => {
  const seed = splitSeed(loadSeedOrThrow()).app as AppSeed;
  const DAY = '2026-10-07';
  const databases: AtlasDB[] = [];
  const engines: SyncEngine[] = [];

  afterEach(async () => {
    for (const e of engines.splice(0)) e.dispose();
    for (const d of databases.splice(0)) {
      d.close();
      await d.delete();
    }
  });

  /** A device of the account `uid`, whose sync engine talks to the Worker in-process. */
  function device(name: string, store: MemoryStore, uid = 'user-1') {
    const db = new AtlasDB('account-' + name + '-' + Math.random().toString(36).slice(2));
    databases.push(db);
    const workerFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(String(input), init);
      return handleRequest(request, env(), store, fakeFetch());
    }) as typeof fetch;
    const engine = new SyncEngine({ database: db, seed, fetchImpl: workerFetch, appUrl: 'https://example.com/atlas/', accountToken: () => token({ sub: uid }) });
    engines.push(engine);
    const as = async <T,>(fn: () => Promise<T>): Promise<T> => {
      adoptDeviceId(name);
      const result = await fn();
      await queuedWrites();
      return result;
    };
    return { db, engine, as };
  }

  const entry = (minutes: number, block: 'A' | 'E') => ({ block, track: block === 'E' ? ('math' as const) : ('gamedev' as const), refId: block === 'E' ? 'mit-18-06' : 'a-small-game-1', minutes });

  it('a new device signing in gets the account\'s log, and both devices\' entries for one day merge', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-10-07T08:00:00Z'));
    try {
      const store = new MemoryStore();
      const phone = device('phone', store);
      await phone.as(() => editLog(DAY, (log) => addEntry(log, entry(30, 'A')), phone.db));
      const first = await phone.as(() => phone.engine.connectAccount({ apiBase: API + '/v1/git', name: 'Ada', email: 'a@example.com' }));
      expect(first, JSON.stringify(first)).toEqual({ ok: true, login: 'a@example.com' });
      expect((await phone.engine.status()).phase).toBe('idle');

      vi.setSystemTime(Date.parse('2026-10-07T09:00:00Z'));
      const laptop = device('laptop', store);
      await laptop.as(() => editLog(DAY, (log) => addEntry(log, entry(60, 'E')), laptop.db));
      expect((await laptop.as(() => laptop.engine.connectAccount({ apiBase: API + '/v1/git', name: 'Ada', email: 'a@example.com' }))).ok).toBe(true);
      expect((await laptop.db.dayLogs.get(DAY))!.entries.map((e) => e.minutes).sort((a, b) => a - b)).toEqual([30, 60]);

      await phone.as(() => phone.engine.syncNow());
      expect((await phone.db.dayLogs.get(DAY))!.entries.map((e) => e.minutes).sort((a, b) => a - b)).toEqual([30, 60]);

      // Another account on the same server sees none of it.
      const stranger = device('stranger', store, 'user-2');
      expect((await stranger.as(() => stranger.engine.connectAccount({ apiBase: API + '/v1/git', name: 'Bob', email: 'b@example.com' }))).ok).toBe(true);
      expect(await stranger.db.dayLogs.get(DAY)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says "sign in" when there is no account token, and refuses while GitHub Sync is on', async () => {
    const store = new MemoryStore();
    const d = device('signed-out', store);
    const signedOut = new SyncEngine({ database: d.db, seed, fetchImpl: fetch, accountToken: async () => null });
    engines.push(signedOut);
    await d.db.sync.put({ id: 'config', provider: 'account', apiBase: API + '/v1/git', owner: 'me', repo: 'atlas', branch: 'main', authorName: 'A', authorEmail: 'a@example.com', private: true });
    await signedOut.syncNow({ force: true });
    expect(await signedOut.status()).toMatchObject({ phase: 'unauthorized' });

    await d.db.sync.put({ id: 'config', owner: 'o', repo: 'r', branch: 'main', authorName: 'A', authorEmail: 'a@example.com', private: true });
    const refused = await d.engine.connectAccount({ apiBase: API + '/v1/git', name: 'A', email: 'a@example.com' });
    expect(refused.ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ guests (anonymous sign-in) */

describe('guests', () => {
  const guestToken = () => token({ firebase: { sign_in_provider: 'anonymous' }, email: undefined, email_verified: undefined, name: undefined, sub: 'guest-1' });

  it('may use the assistant, but not sync or delete an account', async () => {
    const store = new MemoryStore();
    const gemini = async () => new Response(JSON.stringify({ candidates: [] }));
    const auth = { authorization: 'Bearer ' + (await guestToken()), 'cf-connecting-ip': '203.0.113.7' };
    const chat = await handleRequest(new Request(API + '/v1/assistant', { method: 'POST', headers: auth, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }) }), env({ GEMINI_API_KEY: 'k' }), store, fakeFetch(gemini));
    expect(chat.status).toBe(200);
    expect(((await chat.json()) as { usage: { limit: number } }).usage.limit).toBe(30);
    expect((await handleRequest(new Request(API + '/v1/git/user', { headers: auth }), env(), store, fakeFetch())).status).toBe(403);
    expect((await handleRequest(new Request(API + '/v1/account', { method: 'DELETE', headers: auth }), env(), store, fakeFetch())).status).toBe(403);
  });

  it('have a smaller daily limit each, and a shared one per network', async () => {
    const store = new MemoryStore();
    const fetchFn = async () => new Response(JSON.stringify({ candidates: [] }));
    const chat = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] });
    const guest = (uid: string) => ({ uid, email: '', name: 'Guest', guest: true });
    const opts = { apiKey: 'k', fetchFn, today: '2026-12-10', guestLimit: 2, networkLimit: 3, network: 'net-a' };
    expect((await relayChat(store, guest('g1'), chat, opts)).status).toBe(200);
    expect((await relayChat(store, guest('g1'), chat, opts)).status).toBe(200);
    expect((await relayChat(store, guest('g1'), chat, opts)).status).toBe(429);
    // A new guest on the same network: its own count, but the network's is used up after one more.
    expect((await relayChat(store, guest('g2'), chat, opts)).status).toBe(429);
    expect((await relayChat(store, guest('g3'), chat, { ...opts, network: 'net-b' })).status).toBe(200);
  });
});

describe('which Gemini model answers', () => {
  it('goes to the light model when the main one is busy, and skips the busy one for a while', async () => {
    const { relayChat } = await import('../../server/assistant.ts');
    const asked: string[] = [];
    let clock = 1_000_000;
    const fetchFn = async (url: string) => {
      asked.push(url.replace(/.*models\//, ''));
      return url.includes('gemini-x') ? new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503 }) : new Response(JSON.stringify({ candidates: [] }));
    };
    const chat = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] });
    const opts = { apiKey: 'k', model: 'gemini-x', fetchFn, now: () => clock, today: '2026-12-10' };
    expect((await relayChat(new MemoryStore(), { uid: 'b', email: '', name: 'B' }, chat, opts)).status).toBe(200);
    expect((await relayChat(new MemoryStore(), { uid: 'c', email: '', name: 'C' }, chat, opts)).status).toBe(200);
    // The second person never waits for the busy model; five minutes later it is tried again.
    clock += 6 * 60_000;
    await relayChat(new MemoryStore(), { uid: 'd', email: '', name: 'D' }, chat, opts);
    expect(asked).toEqual(['gemini-x:generateContent', 'gemini-3.5-flash:generateContent', 'gemini-3.5-flash:generateContent', 'gemini-x:generateContent', 'gemini-3.5-flash:generateContent']);
  });

  it('asks Google for a usable Flash model when the configured one is not found, and uses it', async () => {
    const { relayChat } = await import('../../server/assistant.ts');
    const asked: string[] = [];
    const fetchFn = async (url: string) => {
      asked.push(url);
      if (url.includes('/models?')) return new Response(JSON.stringify({ models: [
        { name: 'models/gemini-3.0-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
      ] }));
      if (url.includes('gemini-3.5-flash:generateContent')) return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'hi' }] } }] }));
      return new Response('', { status: 404 });
    };
    const result = await relayChat(new MemoryStore(), { uid: 'u', email: '', name: 'U' }, JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }), { apiKey: 'AQ.key', model: 'gemini-old', fetchFn, today: '2026-12-10' });
    expect(result.status).toBe(200);
    expect(asked.map((u) => u.replace('https://generativelanguage.googleapis.com/v1beta/', ''))).toEqual(['models/gemini-old:generateContent', 'models?pageSize=200', 'models/gemini-3.5-flash:generateContent']);
  });
});

describe('a stalled Gemini request', () => {
  it('sends the same request again alongside a slow one and answers with whichever comes first', async () => {
    const { relayChat } = await import('../../server/assistant.ts');
    let calls = 0;
    let firstCancelled = false;
    const fetchFn = (_url: string, init: RequestInit) => {
      calls++;
      if (calls === 1)
        return new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => { firstCancelled = true; reject(new Error('aborted')); }));
      // The winner's body arrives in pieces after the headers, and breaks if its request is cancelled meanwhile.
      const text = JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'hello' }] } }] });
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          init.signal!.addEventListener('abort', () => controller.error(new Error('aborted')));
          await new Promise((r) => setTimeout(r, 30));
          if (init.signal!.aborted) return;
          controller.enqueue(new TextEncoder().encode(text));
          controller.close();
        },
      });
      return Promise.resolve(new Response(body));
    };
    const started = Date.now();
    const result = await relayChat(new MemoryStore(), { uid: 'h', email: '', name: 'H' }, JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }), { apiKey: 'k', model: 'gemini-x', fetchFn, hedgeMs: 50, today: '2026-12-10' });
    expect(result.status).toBe(200);
    expect(JSON.stringify(result.body)).toContain('hello');
    expect(calls).toBe(2);
    expect(firstCancelled).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("the website's proxy", () => {
  const req = (headers: Record<string, string>) => new Request('https://api.example/v1/assistant', { method: 'POST', headers });
  it("counts a guest by the visitor's address the proxy passes on, only with the shared secret", async () => {
    const direct = await networkHash(req({ 'cf-connecting-ip': '1.1.1.1' }), 'salt', 's3cret');
    const proxied = await networkHash(req({ 'cf-connecting-ip': '9.9.9.9', 'x-atlas-proxy': 's3cret', 'x-atlas-client-ip': '1.1.1.1' }), 'salt', 's3cret');
    const forged = await networkHash(req({ 'cf-connecting-ip': '9.9.9.9', 'x-atlas-proxy': 'guess', 'x-atlas-client-ip': '1.1.1.1' }), 'salt', 's3cret');
    const noSecret = await networkHash(req({ 'cf-connecting-ip': '9.9.9.9', 'x-atlas-proxy': '', 'x-atlas-client-ip': '1.1.1.1' }), 'salt', undefined);
    expect(proxied).toBe(direct);
    expect(forged).not.toBe(direct);
    expect(noSecret).not.toBe(direct);
  });
});
