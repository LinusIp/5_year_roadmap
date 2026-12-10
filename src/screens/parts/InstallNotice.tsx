import { useEffect, useState } from 'react';

const DISMISSED = 'atlas-install-dismissed';
/** "Not now" holds for two weeks. */
const QUIET_MS = 14 * 24 * 3600 * 1000;
/** A first look at the app before asking. */
const DELAY_MS = 8000;

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
const waiting = new Set<() => void>();
if (typeof window !== 'undefined') {
  // Chrome and Edge on Android offer their own install sheet; keep the event so a tap can open it later.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    for (const w of waiting) w();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    localStorage.setItem(DISMISSED, String(Date.now() + 100 * 365 * 24 * 3600 * 1000));
    for (const w of waiting) w();
  });
}

function installed(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

function quiet(): boolean {
  return Date.now() < Number(localStorage.getItem(DISMISSED) ?? 0);
}

/** iPhone and iPad have no install prompt: Atlas says where the browser's own Add to Home Screen is. */
function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * On a phone, once: "Install Atlas on your phone". Where the browser can install it (Android), Install opens its
 * sheet; on iPhone the notice names the two taps. Not shown when Atlas already runs installed, on a computer
 * (unless the browser itself offers to install), or for two weeks after "Not now".
 */
export function InstallNotice() {
  const [, redraw] = useState(0);
  const [due, setDue] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const w = (): void => redraw((n) => n + 1);
    waiting.add(w);
    const timer = setTimeout(() => setDue(true), DELAY_MS);
    return () => {
      waiting.delete(w);
      clearTimeout(timer);
    };
  }, []);

  if (closed || !due || installed() || quiet()) return null;
  const ios = isIos();
  if (!deferred && !ios) return null;

  const dismiss = (): void => {
    localStorage.setItem(DISMISSED, String(Date.now() + QUIET_MS));
    setClosed(true);
  };
  const install = async (): Promise<void> => {
    if (!deferred) return;
    const prompt = deferred;
    deferred = null;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') setClosed(true);
    else dismiss();
  };

  return (
    <div role="status" aria-live="polite" className="fixed inset-x-0 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-[640px] px-5">
      <div className="knob flex flex-col gap-2 rounded-[22px] px-5 py-3.5 text-meta text-ink">
        <p>
          <span className="font-semibold">Install Atlas on your phone.</span>{' '}
          {ios ? (
            <>It opens like an app and works offline: tap Share, then “Add to Home Screen”.</>
          ) : (
            <>It opens like an app, from your home screen, and works offline.</>
          )}
        </p>
        <div className="flex justify-end gap-4">
          <button type="button" onClick={dismiss} className="min-h-[44px] px-1 text-ink2">
            Not now
          </button>
          {!ios && (
            <button type="button" onClick={() => void install()} className="min-h-[44px] px-1 font-semibold text-blue-deep">
              Install
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
