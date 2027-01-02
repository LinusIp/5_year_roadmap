import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: { data?: unknown }) => void;

/** A service worker as the page sees it: a state that changes, and the listeners told when it does. */
class FakeWorker {
  listeners: Handler[] = [];
  sent: unknown[] = [];
  state: string;
  constructor(state: string) {
    this.state = state;
  }
  addEventListener(_type: string, handler: Handler): void {
    this.listeners.push(handler);
  }
  postMessage(message: unknown, ports?: MessagePort[]): void {
    this.sent.push(message);
    if (message === 'version') ports?.[0]?.postMessage('v-running');
  }
  become(state: string): void {
    this.state = state;
    for (const l of this.listeners) l({});
  }
}

class FakeRegistration {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  handlers = new Map<string, Handler>();
  updates = 0;
  /** What the next `update()` finds: a worker to install, or nothing. */
  next: FakeWorker | null = null;
  addEventListener(type: string, handler: Handler): void {
    this.handlers.set(type, handler);
  }
  async update(): Promise<void> {
    this.updates += 1;
    if (this.next) {
      this.installing = this.next;
      this.next = null;
      this.handlers.get('updatefound')?.({});
    }
  }
  async unregister(): Promise<boolean> {
    return true;
  }
}

function setUp(controller: FakeWorker | null) {
  const swListeners = new Map<string, Handler>();
  const reloads: number[] = [];
  const registrations = [new FakeRegistration()];
  const deleted: string[] = [];
  vi.stubGlobal('navigator', {
    serviceWorker: {
      controller,
      addEventListener: (type: string, handler: Handler) => swListeners.set(type, handler),
      getRegistrations: async () => registrations,
    },
  });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined });
  const replaced: string[] = [];
  vi.stubGlobal('window', { location: { reload: () => reloads.push(Date.now()), replace: (url: string) => replaced.push(url), origin: 'https://example.test', pathname: '/atlas/', hash: '#/settings' }, addEventListener: () => undefined });
  vi.stubGlobal('caches', { keys: async () => ['atlas-old', 'someone-else'], delete: async (k: string) => deleted.push(k) });
  return { swListeners, reloads, registrations, deleted, replaced };
}

async function load() {
  vi.resetModules();
  return import('../../src/pwa/register.ts');
}

describe('service worker registration on the page', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('offers an update already waiting when the page opens, and one found later once it has installed', async () => {
    setUp(new FakeWorker('activated'));
    const sw = await load();
    const reg = new FakeRegistration();
    reg.waiting = new FakeWorker('installed');
    let offered = 0;
    sw.onUpdateReady(() => offered++);
    sw.attach(reg as unknown as ServiceWorkerRegistration);
    expect(offered).toBe(1);
    expect(reg.updates).toBe(1); // asked the site on open

    const fresh = await load();
    const reg2 = new FakeRegistration();
    fresh.attach(reg2 as unknown as ServiceWorkerRegistration);
    let offered2 = 0;
    fresh.onUpdateReady(() => offered2++);
    const worker = new FakeWorker('installing');
    reg2.installing = worker;
    reg2.handlers.get('updatefound')!({});
    expect(offered2).toBe(0);
    worker.become('installed');
    expect(offered2).toBe(1);
    await expect(fresh.checkForUpdate()).resolves.toBe('ready');
  });

  it('follows an install that was under way when the page loaded: updatefound fired for the page before', async () => {
    setUp(new FakeWorker('activated'));
    const sw = await load();
    const reg = new FakeRegistration();
    const worker = new FakeWorker('installing');
    reg.installing = worker;
    let offered = 0;
    sw.onUpdateReady(() => offered++);
    sw.attach(reg as unknown as ServiceWorkerRegistration);
    worker.become('installed');
    expect(offered).toBe(1);
  });

  it('never offers a first install as an update, and says so on a check', async () => {
    setUp(null);
    const sw = await load();
    const reg = new FakeRegistration();
    sw.attach(reg as unknown as ServiceWorkerRegistration);
    let offered = 0;
    sw.onUpdateReady(() => offered++);
    const worker = new FakeWorker('installing');
    reg.next = worker;
    const result = sw.checkForUpdate();
    await Promise.resolve();
    await Promise.resolve();
    worker.become('installed');
    await expect(result).resolves.toBe('latest');
    expect(offered).toBe(0);
  });

  it('reports a failed install with the reason the worker gave, and tries again a little later', async () => {
    const { swListeners } = setUp(new FakeWorker('activated'));
    const sw = await load();
    const reg = new FakeRegistration();
    sw.attach(reg as unknown as ServiceWorkerRegistration);
    const worker = new FakeWorker('installing');
    reg.next = worker;
    const result = sw.checkForUpdate();
    await Promise.resolve();
    await Promise.resolve();
    swListeners.get('message')!({ data: { installFailed: './brand/atlas-favicon-dark-16.png answered 503' } });
    worker.become('redundant');
    await expect(result).resolves.toBe('failed');
    expect(sw.failure()).toBe('./brand/atlas-favicon-dark-16.png answered 503');
    const before = reg.updates;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(reg.updates).toBe(before + 1);
  });

  it('is unavailable before a registration, and the latest version when the site has nothing newer', async () => {
    setUp(new FakeWorker('activated'));
    const sw = await load();
    await expect(sw.checkForUpdate()).resolves.toBe('unavailable');
    const reg = new FakeRegistration();
    sw.attach(reg as unknown as ServiceWorkerRegistration);
    await expect(sw.checkForUpdate()).resolves.toBe('latest');
  });

  it('tries a failed registration again: on a check, on a timer, and uses one the browser already holds', async () => {
    const { swListeners } = setUp(new FakeWorker('activated'));
    const attempts: number[] = [];
    let fails = 2;
    const fresh = new FakeRegistration();
    Object.assign(navigator.serviceWorker, {
      getRegistration: async () => undefined,
      register: async () => {
        attempts.push(Date.now());
        if (fails > 0) {
          fails -= 1;
          throw new TypeError('Failed to fetch');
        }
        return fresh;
      },
    });
    const sw = await load();
    // Opened from the cache with the network away: register rejects, the reason is kept, nothing is attached.
    await expect(sw.ensureRegistration()).resolves.toBeNull();
    expect(sw.failure()).toBe('Failed to fetch');
    expect(attempts).toHaveLength(1);
    // The Settings check registers first and reports the failure, with its reason.
    await expect(sw.checkForUpdate()).resolves.toBe('failed');
    expect(attempts).toHaveLength(2);
    // The timer tries again; this time the site answers, the registration is attached and checked.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(attempts).toHaveLength(3);
    expect(fresh.updates).toBe(1);
    await expect(sw.checkForUpdate()).resolves.toBe('latest');
    expect(attempts).toHaveLength(3);
    expect(swListeners.has('message')).toBe(true);
  });

  it('attaches to the registration the browser already holds rather than registering again', async () => {
    setUp(new FakeWorker('activated'));
    const held = new FakeRegistration();
    held.waiting = new FakeWorker('installed');
    let registered = 0;
    Object.assign(navigator.serviceWorker, {
      getRegistration: async () => held,
      register: async () => {
        registered += 1;
        return held;
      },
    });
    const sw = await load();
    const ready = vi.fn();
    sw.onUpdateReady(ready);
    await expect(sw.ensureRegistration()).resolves.toBe(held);
    expect(registered).toBe(0);
    expect(ready).toHaveBeenCalled();
    await expect(sw.checkForUpdate()).resolves.toBe('ready');
  });

  it('asks the running worker for its version, and has none without a worker', async () => {
    vi.useRealTimers();
    setUp(new FakeWorker('activated'));
    const sw = await load();
    await expect(sw.runningVersion()).resolves.toBe('v-running');
    setUp(null);
    const bare = await load();
    await expect(bare.runningVersion()).resolves.toBeNull();
  });

  it('resets the offline copy: every registration and Atlas cache goes, then the page loads afresh from the site', async () => {
    const { deleted, replaced } = setUp(new FakeWorker('activated'));
    const sw = await load();
    await expect(sw.resetOfflineCopy()).resolves.toBeNull();
    expect(deleted).toEqual(['atlas-old']);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toMatch(/^https:\/\/example\.test\/atlas\/\?reset=\d+#\/settings$/);
  });

  it('still loads the page afresh when a step of the reset is refused, and says which', async () => {
    const { replaced } = setUp(new FakeWorker('activated'));
    vi.stubGlobal('caches', {
      keys: async () => {
        throw new Error('no storage');
      },
    });
    const sw = await load();
    await expect(sw.resetOfflineCopy()).resolves.toBe('caches: no storage');
    expect(replaced).toHaveLength(1);
  });
});

describe('updating by itself', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A page with events that can be fired, a focused element and session storage. */
  function page() {
    const doc: Record<string, Handler[]> = {};
    const win: Record<string, Handler[]> = {};
    const store = new Map<string, string>();
    const state = { visibilityState: 'visible', activeElement: null as unknown };
    vi.stubGlobal('document', {
      get visibilityState() {
        return state.visibilityState;
      },
      get activeElement() {
        return state.activeElement;
      },
      addEventListener: (type: string, h: Handler) => (doc[type] ??= []).push(h),
    });
    const reloads: number[] = [];
    vi.stubGlobal('window', { location: { reload: () => reloads.push(1) }, addEventListener: (type: string, h: Handler) => (win[type] ??= []).push(h) });
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    const fire = (type: string) => (doc[type] ?? []).forEach((h) => h({}));
    return { state, fire, win, store };
  }

  async function ready() {
    const swListeners = new Map<string, Handler>();
    vi.stubGlobal('navigator', { serviceWorker: { controller: new FakeWorker('activated'), addEventListener: (t: string, h: Handler) => swListeners.set(t, h) } });
    const sw = await load();
    const reg = new FakeRegistration();
    const worker = new FakeWorker('installed');
    return { sw, reg, worker, attach: () => { reg.waiting = worker; sw.attach(reg as unknown as ServiceWorkerRegistration); } };
  }

  it('brings a new version in on its own when the app has just opened and nothing was touched', async () => {
    page();
    const { sw, worker, attach } = await ready();
    sw.enableAutoUpdate();
    attach();
    expect(worker.sent).toContain('skip-waiting');
  });

  it('waits once the person has started using the app, then brings it in when the app goes to the background', async () => {
    const p = page();
    const { sw, worker, attach } = await ready();
    sw.enableAutoUpdate();
    p.fire('pointerdown');
    attach();
    expect(worker.sent).not.toContain('skip-waiting');
    p.state.visibilityState = 'hidden';
    p.fire('visibilitychange');
    vi.advanceTimersByTime(1_000);
    expect(worker.sent).toContain('skip-waiting');
  });

  it('does not switch versions the moment the page is hidden, which a reload does too', async () => {
    const p = page();
    const { sw, worker, attach } = await ready();
    sw.enableAutoUpdate();
    p.fire('pointerdown');
    attach();
    p.state.visibilityState = 'hidden';
    p.fire('visibilitychange');
    expect(worker.sent).not.toContain('skip-waiting');
    vi.advanceTimersByTime(500);
    expect(worker.sent).not.toContain('skip-waiting');
  });

  it('waits more than ten seconds after opening, until the app comes back into view untouched', async () => {
    const p = page();
    const { sw, worker, attach } = await ready();
    sw.enableAutoUpdate();
    vi.advanceTimersByTime(11_000);
    attach();
    expect(worker.sent).not.toContain('skip-waiting');
    p.fire('visibilitychange'); // back into view
    expect(worker.sent).toContain('skip-waiting');
  });

  it('never interrupts typing, typed text on the screen, or a hold such as music playing', async () => {
    const p = page();
    const { sw, worker, attach } = await ready();
    sw.enableAutoUpdate();
    p.state.activeElement = { tagName: 'TEXTAREA' };
    attach();
    expect(worker.sent).not.toContain('skip-waiting');

    p.state.activeElement = null;
    p.fire('input'); // typed, then left the field
    p.state.visibilityState = 'hidden';
    p.fire('visibilitychange');
    vi.advanceTimersByTime(1_000);
    expect(worker.sent).not.toContain('skip-waiting');
    (p.win.hashchange ?? []).forEach((h) => h({})); // another screen: what was typed is gone anyway

    let playing = true;
    const release = sw.holdUpdatesWhile(() => playing);
    p.fire('visibilitychange');
    vi.advanceTimersByTime(1_000);
    expect(worker.sent).not.toContain('skip-waiting');
    playing = false;
    release();
    p.fire('visibilitychange');
    vi.advanceTimersByTime(1_000);
    expect(worker.sent).toContain('skip-waiting');
  });

  it('brings in at most one version in two minutes, so it can never reload in a loop', async () => {
    const p = page();
    p.store.set('atlas-auto-update', String(Date.now()));
    const { sw, worker, attach } = await ready();
    sw.enableAutoUpdate();
    attach();
    expect(worker.sent).not.toContain('skip-waiting');
    vi.advanceTimersByTime(121_000);
    p.state.visibilityState = 'hidden';
    p.fire('visibilitychange');
    vi.advanceTimersByTime(1_000);
    expect(worker.sent).toContain('skip-waiting');
  });

  it('stays off unless turned on: tapping Reload is still the only way in the tests above', async () => {
    page();
    const { worker, attach } = await ready();
    attach();
    expect(worker.sent).not.toContain('skip-waiting');
  });
});
