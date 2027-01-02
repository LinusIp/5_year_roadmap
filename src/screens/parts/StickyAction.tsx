import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { useAssistantAccess } from '../../assistant/relay.ts';
import { useFocusPlayer } from '../../lib/focus-player.ts';

/**
 * A screen's main action, in reach of a thumb: the last thing in the page, and until the page is scrolled that far it
 * stays just above the tab bar. The notices and the Undo toast sit above it (`--action-room`), never over it. It sits above
 * the docked Focus player, and leaves room for the assistant's round button.
 */
export function StickyAction({ children }: { children: ReactNode }) {
  const player = useFocusPlayer();
  const access = useAssistantAccess();
  const docked = player.session !== null && player.docked;
  // What takes the keyboard's focus scrolls clear of the button, never behind it.
  useEffect(() => {
    const root = document.documentElement;
    root.style.scrollPaddingBottom = 'calc(var(--tab-bar) + ' + (docked ? 340 : 96) + 'px)';
    root.style.setProperty('--action-room', '64px');
    return () => {
      root.style.removeProperty('scroll-padding-bottom');
      root.style.removeProperty('--action-room');
    };
  }, [docked]);
  return (
    <div
      className={
        // The ground fades in behind it, so nothing shows through around the button.
        'pointer-events-none sticky z-[5] -mx-5 flex bg-linear-to-b from-transparent to-bg to-25% px-5 pb-3 pt-4 [&>*]:pointer-events-auto [&>*]:flex-1 ' +
        (docked ? 'bottom-[calc(var(--tab-bar)+12px+232px)]' : 'bottom-[var(--tab-bar)]') +
        (access.state === 'yes' ? ' max-[760px]:pr-20' : '')
      }
    >
      {children}
    </div>
  );
}
