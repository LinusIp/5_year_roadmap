import { createContext, useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button.tsx';
import { UndoToast } from './UndoToast.tsx';

/** True inside a sheet. Groups in a sheet are tiles too: the sheet is the background they rise from. */
export const InSheet = createContext(false);

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Actions pinned under the content. */
  footer?: ReactNode;
  /** Quiet text in the header, after the title: a running timer. */
  aside?: ReactNode;
  /** Remembers how far the content was scrolled under this key, and goes back there the next time it opens. */
  scrollKey?: string;
}

/** Scroll positions by key, for this tab's session: a tech doc reopens where it was left. */
const SCROLL_STORE = 'atlas-sheet-scroll';
const scrollMemory = new Map<string, number>();
function readScroll(key: string): number {
  if (scrollMemory.has(key)) return scrollMemory.get(key)!;
  try {
    const saved = JSON.parse(sessionStorage.getItem(SCROLL_STORE) ?? '{}') as Record<string, number>;
    return typeof saved[key] === 'number' ? saved[key] : 0;
  } catch {
    return 0;
  }
}
function saveScroll(key: string, top: number): void {
  scrollMemory.set(key, top);
  try {
    const saved = JSON.parse(sessionStorage.getItem(SCROLL_STORE) ?? '{}') as Record<string, number>;
    saved[key] = top;
    sessionStorage.setItem(SCROLL_STORE, JSON.stringify(saved));
  } catch {
    // Storage blocked: the position is still kept in memory for this page.
  }
}

/**
 * A bottom sheet for details and forms, on the native <dialog>: it traps focus, closes on Escape or a tap
 * outside, and gives focus back to whatever opened it. Sheets can open other sheets (a picker over a form).
 */
export function Sheet({ open, title, onClose, children, footer, aside, scrollKey }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Back to the remembered position once the content is tall enough to hold it (a doc loads after the sheet opens).
  // Scroll anchoring is off on the body: content that loads in under the restored position must not move it.
  useEffect(() => {
    const el = body.current;
    if (!open || !scrollKey || !el) return undefined;
    const target = readScroll(scrollKey);
    if (target <= 0) return undefined;
    let frame = 0;
    let tries = 0;
    const restore = (): void => {
      el.scrollTop = target;
      if (Math.abs(el.scrollTop - target) > 1 && tries++ < 90) frame = requestAnimationFrame(restore);
    };
    restore();
    return () => cancelAnimationFrame(frame);
  }, [open, scrollKey]);

  // Closing saves where the content was scrolled: a scroll just before Escape has not reported itself yet.
  const close = (): void => {
    if (scrollKey && body.current) saveScroll(scrollKey, body.current.scrollTop);
    onClose();
  };

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // A sheet opened from inside this one (a status list) closes on its own: React hands its close and
      // cancel events up the component tree, so only this dialog's own events count.
      onClose={(e) => {
        if (e.target === e.currentTarget && open) close();
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        // A tap on the backdrop lands on the dialog element itself.
        if (e.target === ref.current) close();
      }}
      className="mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-[640px] rounded-t-tile bg-bg p-0 text-ink sm:mb-6 sm:rounded-tile"
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div aria-hidden="true" className="mx-auto mt-2.5 bg-[var(--rule)] h-[5px] w-10 rounded-pill" />
          <header className="flex items-start justify-between gap-3 px-5 pb-2 pt-3">
            <h2 id={titleId} className="min-w-0 flex-1 pt-2 text-card font-black">
              {title}
            </h2>
            {aside && <span className="max-w-[45%] self-center text-right">{aside}</span>}
            <Button variant="icon" icon="x" label="Close" onClick={close} />
          </header>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-2 [overflow-anchor:none] [&>*+*]:mt-[18px]" onScroll={scrollKey ? (e) => saveScroll(scrollKey, e.currentTarget.scrollTop) : undefined}>
            <InSheet.Provider value={true}>{children}</InSheet.Provider>
            <UndoToast inSheet />
          </div>
          {footer && <footer className="flex flex-wrap gap-3 px-5 pb-5 pt-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
