import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Focus goes back to what opened a sheet, also after a sheet over it was open. The native dialog does this by itself
 * for one sheet; but a sheet that makes way for a second one (a picker, a lane's pace) opens again from there, and so
 * forgets the button on the page. `open` is true for as long as any of them is out.
 */
export function useReturnFocus(open: boolean): void {
  const opener = useRef<Element | null>(null);
  // Before the dialog's own effect moves focus into it.
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);
  // After it has closed: only when nothing else took the focus.
  useEffect(() => {
    if (open) return;
    const el = opener.current;
    opener.current = null;
    if (el instanceof HTMLElement && el.isConnected && (!document.activeElement || document.activeElement === document.body || document.activeElement.id === 'main')) el.focus({ preventScroll: true });
  }, [open]);
}
