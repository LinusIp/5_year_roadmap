import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Button } from './Button.tsx';

interface View {
  x: number;
  y: number;
  k: number;
}
const MIN = 0.35;
const MAX = 2;
/** A drag shorter than this is a tap on what is under the finger. */
const SLOP = 6;

/** Keeps the content on the canvas: centred when it is the smaller, else no further than its edges. */
export function clampView(view: View, canvas: { w: number; h: number }, content: { w: number; h: number }): View {
  const k = Math.min(MAX, Math.max(MIN, view.k));
  const axis = (at: number, room: number, size: number, centre: boolean): number => (size * k <= room ? (centre ? (room - size * k) / 2 : 0) : Math.min(0, Math.max(room - size * k, at)));
  return { k, x: axis(view.x, canvas.w, content.w, true), y: axis(view.y, canvas.h, content.h, false) };
}

/**
 * A canvas to move around: drag or scroll to pan, pinch, Ctrl + scroll or the buttons to zoom. What is on it stays
 * ordinary HTML, so its buttons work with a keyboard; one that takes the focus is brought into view. Scrolling past
 * the top or bottom of the canvas scrolls the page.
 */
export function PanZoom({ width, height, label, children, className = '', focusOn }: { width: number; height: number; label: string; children: ReactNode; className?: string; /** Opens with this box in view. */ focusOn?: { x: number; y: number; w: number; h: number } | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const start = useRef({ x: 0, y: 0 });

  const move = useCallback((change: (v: View) => View) => setView((v) => (v ? clampView(change(v), canvas, { w: width, h: height }) : v)), [canvas, width, height]);
  const zoomAt = useCallback((factor: number, px: number, py: number) => move((v) => {
    const k = Math.min(MAX, Math.max(MIN, v.k * factor));
    return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
  }), [move]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = (): void => setCanvas((c) => (c.w === el.clientWidth && c.h === el.clientHeight ? c : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Opens at the content's width, from the top (or on the box asked for); a resize keeps the place.
  const opened = useRef('');
  useLayoutEffect(() => {
    if (canvas.w === 0) return;
    const key = width + 'x' + height;
    if (opened.current === key) {
      setView((v) => (v ? clampView(v, canvas, { w: width, h: height }) : v));
      return;
    }
    opened.current = key;
    const k = Math.min(1, canvas.w / width);
    const y = focusOn ? canvas.h / 2 - (focusOn.y + focusOn.h / 2) * k : 0;
    setView(clampView({ k, x: 0, y }, canvas, { w: width, h: height }));
  }, [canvas, width, height, focusOn]);

  // React listens for wheel passively; this one has to hold the page still while the canvas moves.
  useEffect(() => {
    const el = box.current;
    if (!el || !view) return undefined;
    const onWheel = (e: WheelEvent): void => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const r = el.getBoundingClientRect();
        zoomAt(Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
        return;
      }
      const next = clampView({ ...view, x: view.x - e.deltaX, y: view.y - e.deltaY }, canvas, { w: width, h: height });
      if (next.x === view.x && next.y === view.y) return;
      e.preventDefault();
      setView(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [view, canvas, width, height, zoomAt]);

  const down = (e: ReactPointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (pointers.current.size === 0) {
      moved.current = false;
      start.current = { x: e.clientX, y: e.clientY };
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const drag = (e: ReactPointerEvent): void => {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    if (!moved.current) {
      if (pointers.current.size < 2 && Math.hypot(now.x - start.current.x, now.y - start.current.y) < SLOP) return;
      moved.current = true;
      // Only once it is a drag: a captured pointer's click would go to the canvas, not the box under it.
      for (const id of pointers.current.keys()) box.current?.setPointerCapture(id);
    }
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, now);
    if (!other) {
      move((v) => ({ ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y }));
      return;
    }
    const r = box.current!.getBoundingClientRect();
    const before = Math.hypot(last.x - other.x, last.y - other.y) || 1;
    zoomAt(Math.hypot(now.x - other.x, now.y - other.y) / before, (now.x + other.x) / 2 - r.left, (now.y + other.y) / 2 - r.top);
  };
  const up = (e: ReactPointerEvent): void => void pointers.current.delete(e.pointerId);

  return (
    <div className={'relative ' + className}>
      <div
        ref={box}
        role="group"
        aria-label={label}
        className={'well size-full touch-none overflow-hidden rounded-tile ' + (moved.current && pointers.current.size > 0 ? 'cursor-grabbing' : 'cursor-grab')}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={up}
        onPointerCancel={up}
        onClickCapture={(e) => {
          if (!moved.current) return;
          // The end of a drag is not a tap.
          moved.current = false;
          if (e.detail > 0) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onScroll={(e) => {
          // A focused box makes the browser scroll this clipped element; the view moves instead (onFocus).
          e.currentTarget.scrollTop = 0;
          e.currentTarget.scrollLeft = 0;
        }}
        onFocus={(e) => {
          const el = box.current;
          if (!el || e.target === el || !e.target.matches(':focus-visible')) return;
          // The browser scrolls the clipped canvas to a box far down before this runs: taken back before measuring.
          el.scrollTop = 0;
          el.scrollLeft = 0;
          const r = el.getBoundingClientRect();
          const t = e.target.getBoundingClientRect();
          const dx = t.left < r.left + 12 ? r.left + 12 - t.left : t.right > r.right - 12 ? r.right - 12 - t.right : 0;
          const dy = t.top < r.top + 12 ? r.top + 12 - t.top : t.bottom > r.bottom - 64 ? r.bottom - 64 - t.bottom : 0;
          if (dx || dy) move((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        }}
      >
        {/* Drawn once its place is known, so it never jumps. */}
        <div className="origin-top-left will-change-transform" style={{ width, height, transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.k})` : undefined, visibility: view ? undefined : 'hidden' }}>
          {children}
        </div>
      </div>
      <div className="absolute bottom-3 right-3 flex gap-2">
        <Button icon="minus" label="Zoom out" onClick={() => zoomAt(1 / 1.3, canvas.w / 2, canvas.h / 2)} />
        <Button icon="plus" label="Zoom in" onClick={() => zoomAt(1.3, canvas.w / 2, canvas.h / 2)} />
      </div>
    </div>
  );
}
