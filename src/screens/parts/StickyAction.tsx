import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useAssistantAccess } from '../../assistant/relay.ts';
import { onEdit } from '../../lib/edit-events.ts';
import { useFocusPlayer } from '../../lib/focus-player.ts';

/** How long the Undo toast stays above the tab bar (src/ui/UndoToast.tsx). */
const TOAST_MS = 8_000;

/**
 * A screen's main action, in reach of a thumb: the last thing in the page, and until the page is scrolled that far it
 * stays just above the tab bar. It moves up while the Undo toast takes that place, sits above the docked Focus player,
 * and leaves room for the assistant's round button.
 */
export function StickyAction({ children }: { children: ReactNode }) {
  const player = useFocusPlayer();
  const access = useAssistantAccess();
  const [lifted, setLifted] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onEdit(() => {
      setLifted(true);
      clearTimeout(timer);
      timer = setTimeout(() => setLifted(false), TOAST_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);
  const docked = player.session !== null && player.docked;
  // What takes the keyboard's focus scrolls clear of the button, never behind it.
  useEffect(() => {
    const root = document.documentElement;
    root.style.scrollPaddingBottom = 'calc(var(--tab-bar) + ' + (docked ? 340 : 96) + 'px)';
    return () => void root.style.removeProperty('scroll-padding-bottom');
  }, [docked]);
  return (
    <div
      className={
        // The ground fades in behind it, so nothing shows through around the button.
        'pointer-events-none sticky z-[5] -mx-5 flex bg-linear-to-b from-transparent to-bg to-25% px-5 pb-3 pt-4 transition-transform duration-150 [&>*]:pointer-events-auto [&>*]:flex-1 ' +
        (docked ? 'bottom-[calc(var(--tab-bar)+12px+232px)]' : 'bottom-[var(--tab-bar)]') +
        (access.state === 'yes' ? ' max-[760px]:pr-20' : '') +
        (lifted ? ' -translate-y-16 after:absolute after:inset-x-0 after:top-full after:h-16 after:bg-bg' : '')
      }
    >
      {children}
    </div>
  );
}
