import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildServiceWorkerSource } from '../../scripts/lib/vite-plugin-sw.ts';

type Handler = (event: Record<string, unknown>) => void;

class FakeRequest {
  url: string;
  cache: string | undefined;
  constructor(url: string, init?: { cache?: string }) {
    this.url = url;
    this.cache = init?.cache;
  }
}

/** Runs the generated service worker against fakes of `self` and `caches`. */
function boot(files: string[], version: string, existingCaches: string[] = [], answers: Record<string, number[]> = {}) {
  const handlers = new Map<string, Handler>();
  const stored = new Map<string, string[]>(existingCaches.map((name) => [name, []]));
  const modes: string[] = [];
  const attempts: string[] = [];
  let skipped = false;
  const caches = {
    open: async (name: string) => ({
      match: async (url: string) => (stored.get(name)?.includes(url) ? { ok: true, url, kept: true } : undefined),
      put: async (url: string, response: { ok: boolean }) => {
        if (!response.ok) throw new Error('put of a failed response');
        stored.set(name, [...(stored.get(name) ?? []).filter((u) => u !== url), url]);
      },
    }),
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
    // Like a host that sends "Vary: Origin": a request carrying an Origin header misses unless Vary is ignored.
    match: async (req: unknown, opts: { cacheName?: string; ignoreVary?: boolean }) => {
      const url = typeof req === 'string' ? req : (req as { url: string }).url;
      const origin = typeof req === 'string' ? undefined : (req as { headers?: Record<string, string> }).headers?.origin;
      if (origin && !opts.ignoreVary) return undefined;
      if (opts.cacheName === undefined) return [...stored.values()].some((urls) => urls.includes(url)) ? { ok: true, url, kept: true } : undefined;
      const cached = stored.get(opts.cacheName) ?? [];
      return cached.some((u) => u !== './' && url.endsWith(u.replace(/^\.\//, ''))) ? 'cached:' + url : undefined;
    },
  };
  const told: unknown[] = [];
  const self = {
    location: { origin: 'https://linusip.github.io' },
    clients: { claim: async () => undefined, matchAll: async () => [{ postMessage: (m: unknown) => told.push(m) }] },
    skipWaiting: () => {
      skipped = true;
    },
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
  };
  // The install's fetches answer as `answers` says for that URL (a status per attempt, 200 once the list runs out);
  // a page's fetch falls through to the network.
  const fetch = async (r: FakeRequest | { url: string }) => {
    if (!(r instanceof FakeRequest)) return 'network:' + r.url;
    modes.push(r.cache ?? 'default');
    attempts.push(r.url);
    const status = answers[r.url]?.shift() ?? 200;
    return { ok: status >= 200 && status < 300, status, url: r.url };
  };
  vm.runInNewContext(buildServiceWorkerSource(files, version), { self, caches, URL, Promise, Request: FakeRequest, fetch, Error, setTimeout: (fn: () => void) => fn() });
  return { handlers, stored, modes, attempts, told, wasSkipped: () => skipped };
}

async function dispatch(handler: Handler | undefined, event: Record<string, unknown>): Promise<unknown> {
  let result: unknown;
  let responded = false;
  handler!({
    ...event,
    waitUntil: (p: Promise<unknown>) => {
      result = p;
    },
    respondWith: (p: Promise<unknown>) => {
      responded = true;
      result = p;
    },
  });
  return { value: await result, responded };
}

describe('generated service worker', () => {
  const files = ['assets/index-abc.js', 'assets/index-abc.css', 'index.html', 'manifest.webmanifest'];

  it('precaches every built file, relative to its own location', async () => {
    const sw = boot(files, 'v1');
    await dispatch(sw.handlers.get('install'), {});
    expect([...sw.stored.get('atlas-v1')!].sort()).toEqual(['./', './assets/index-abc.css', './assets/index-abc.js', './index.html', './manifest.webmanifest']);
  });

  it('tries a file that fails again, a few times, so a host\'s hiccup after a deploy cannot leave users on the old build', async () => {
    const sw = boot(files, 'v1', [], { './index.html': [503], './manifest.webmanifest': [503, 500] });
    await dispatch(sw.handlers.get('install'), {});
    expect(sw.stored.get('atlas-v1')).toHaveLength(5);
    expect(sw.attempts.filter((u) => u === './index.html')).toHaveLength(2);
    expect(sw.attempts.filter((u) => u === './manifest.webmanifest')).toHaveLength(3);
    // Three failures are a failed install, as before, and the open pages are told which file, so Settings can say.
    const broken = boot(files, 'v2', [], { './index.html': [503, 503, 503] });
    await expect(dispatch(broken.handlers.get('install'), {})).rejects.toThrow(/answered 503/);
    expect(broken.told).toEqual([{ installFailed: './index.html answered 503' }]);
  });

  it('keeps what arrived when a file fails, and the next try asks only for the rest and the page', async () => {
    const sw = boot(files, 'v1', [], { './assets/index-abc.js': [503, 503, 503] });
    await expect(dispatch(sw.handlers.get('install'), {})).rejects.toThrow('./assets/index-abc.js answered 503');
    expect([...sw.stored.get('atlas-v1')!].sort()).toEqual(['./assets/index-abc.css', './manifest.webmanifest']);
    // The page is not asked for before everything it needs is in.
    expect(sw.attempts).not.toContain('./index.html');
    sw.attempts.length = 0;
    await dispatch(sw.handlers.get('install'), {});
    expect([...sw.attempts].sort()).toEqual(['./', './assets/index-abc.js', './index.html']);
    expect(sw.stored.get('atlas-v1')).toHaveLength(5);
  });

  it('takes an unchanged hashed file from the version before, and never the page or a file without a hash', async () => {
    const sw = boot(['assets/index-AbCd_123.js', 'assets/new-ZyXw9876.js', 'index.html', 'manifest.webmanifest'], 'v2', ['atlas-v1']);
    sw.stored.set('atlas-v1', ['./', './index.html', './manifest.webmanifest', './assets/index-AbCd_123.js']);
    await dispatch(sw.handlers.get('install'), {});
    expect([...sw.attempts].sort()).toEqual(['./', './assets/new-ZyXw9876.js', './index.html', './manifest.webmanifest']);
    expect(sw.stored.get('atlas-v2')).toContain('./assets/index-AbCd_123.js');
  });

  it('tells a page its version when asked, over the port the page sends', () => {
    const sw = boot(files, 'v7');
    const answers: unknown[] = [];
    sw.handlers.get('message')!({ data: 'version', ports: [{ postMessage: (m: unknown) => answers.push(m) }] });
    expect(answers).toEqual(['v7']);
    sw.handlers.get('message')!({ data: 'version', ports: [] });
    expect(answers).toEqual(['v7']);
  });

  it('fetches them past the HTTP cache, so a fresh install never stores the old build\'s page', async () => {
    const sw = boot(files, 'v1');
    await dispatch(sw.handlers.get('install'), {});
    expect(sw.modes).toHaveLength(5);
    expect(sw.modes.every((m) => m === 'reload')).toBe(true);
  });

  it('keeps the version before on activate, drops older ones, and leaves foreign caches alone', async () => {
    const sw = boot(files, 'v3', ['atlas-v1', 'someone-else', 'atlas-v2']);
    await dispatch(sw.handlers.get('install'), {});
    await dispatch(sw.handlers.get('activate'), {});
    expect([...sw.stored.keys()].sort()).toEqual(['atlas-v2', 'atlas-v3', 'someone-else']);
  });

  it('answers a page still opening in the version before with that version\'s own files', async () => {
    const sw = boot(files, 'v2', ['atlas-v1']);
    sw.stored.set('atlas-v1', ['./index.html', 'https://linusip.github.io/5_year_roadmap/assets/old-AbCd1234.js']);
    await dispatch(sw.handlers.get('install'), {});
    await dispatch(sw.handlers.get('activate'), {});
    const old = await dispatch(sw.handlers.get('fetch'), { request: { method: 'GET', mode: 'cors', url: 'https://linusip.github.io/5_year_roadmap/assets/old-AbCd1234.js' } });
    expect(old).toMatchObject({ responded: true, value: { kept: true } });
  });

  it('serves the app shell for navigations, so deep links work offline', async () => {
    const sw = boot(files, 'v1');
    await dispatch(sw.handlers.get('install'), {});
    const res = (await dispatch(sw.handlers.get('fetch'), {
      request: { method: 'GET', mode: 'navigate', url: 'https://linusip.github.io/5_year_roadmap/' },
    })) as { value: string; responded: boolean };
    expect(res.responded).toBe(true);
    expect(res.value).toBe('cached:./index.html');
  });

  it('serves crossorigin scripts and stylesheets from the cache even when the host varies on Origin', async () => {
    const sw = boot(files, 'v1');
    await dispatch(sw.handlers.get('install'), {});
    const res = (await dispatch(sw.handlers.get('fetch'), {
      request: { method: 'GET', mode: 'cors', url: 'https://linusip.github.io/5_year_roadmap/assets/index-abc.js', headers: { origin: 'https://linusip.github.io' } },
    })) as { value: string };
    expect(res.value).toBe('cached:https://linusip.github.io/5_year_roadmap/assets/index-abc.js');
  });

  it('never intercepts cross-origin requests (the optional GitHub API call) or non-GET requests', async () => {
    const sw = boot(files, 'v1');
    const cross = (await dispatch(sw.handlers.get('fetch'), {
      request: { method: 'GET', mode: 'cors', url: 'https://api.github.com/graphql' },
    })) as { responded: boolean };
    const post = (await dispatch(sw.handlers.get('fetch'), {
      request: { method: 'POST', mode: 'cors', url: 'https://linusip.github.io/5_year_roadmap/x' },
    })) as { responded: boolean };
    expect(cross.responded).toBe(false);
    expect(post.responded).toBe(false);
  });

  it('only skips waiting when the page asks for it', () => {
    const sw = boot(files, 'v1');
    sw.handlers.get('message')!({ data: 'something-else' });
    expect(sw.wasSkipped()).toBe(false);
    sw.handlers.get('message')!({ data: 'skip-waiting' });
    expect(sw.wasSkipped()).toBe(true);
  });
});

/* A host that redirects /index.html to / (Cloudflare Pages): a cached redirect must never answer a page load. */
describe('a host that redirects', () => {
  function run(cached: Map<string, { redirected?: boolean; body: string }>) {
    const handlers = new Map<string, Handler>();
    class FakeResponse {
      body: unknown;
      redirected = false;
      status: number;
      constructor(body: unknown, init: { status: number }) {
        this.body = body;
        this.status = init.status;
      }
    }
    const caches = {
      open: async () => ({ put: async (url: string, r: { redirected?: boolean; body: string }) => void cached.set(url, r) }),
      keys: async () => [],
      delete: async () => true,
      match: async (url: string) => cached.get(url),
    };
    const fetch = async (r: { url: string }) =>
      r.url === './index.html' ? { ok: true, redirected: true, status: 200, statusText: '', headers: {}, blob: async () => 'page', body: 'redirect' } : { ok: true, redirected: false, status: 200, body: 'file', url: r.url };
    const self = { location: { origin: 'https://example.pages.dev' }, clients: { claim: async () => undefined, matchAll: async () => [] }, skipWaiting: () => undefined, addEventListener: (t: string, h: Handler) => handlers.set(t, h) };
    vm.runInNewContext(buildServiceWorkerSource(['index.html'], 'v1'), { self, caches, URL, Promise, Request: FakeRequest, Response: FakeResponse, fetch, Error, setTimeout: (fn: () => void) => fn() });
    return handlers;
  }

  it('caches the content of a redirected file, not the redirect', async () => {
    const cached = new Map<string, { redirected?: boolean; body: string }>();
    await dispatch(run(cached).get('install'), {});
    expect(cached.get('./index.html')).toMatchObject({ redirected: false, body: 'page' });
  });

  it('answers a page load from the network when the cached page is a redirect', async () => {
    const cached = new Map([['./index.html', { redirected: true, body: 'old redirect' }]]);
    const result = (await dispatch(run(cached).get('fetch'), { request: { method: 'GET', url: 'https://example.pages.dev/atlas/', mode: 'navigate' } })) as { value: { body: string } };
    expect(result.value.body).toBe('file');
  });
});
