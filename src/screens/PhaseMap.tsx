import { useEffect, useRef } from 'react';
import { useAtlas } from '../hooks/useAtlas.ts';
import { monthName, today } from '../lib/dates.ts';
import type { Phase } from '../seed/schema.ts';
import { Header } from '../ui/Header.tsx';
import { Screen } from '../ui/Screen.tsx';
import { buildModel } from './plan/model.ts';

const STAGE_NAME: Record<number, string> = { 1: 'Software', 2: 'Engineering' };

const short = (date: string): string => monthName(Number(date.slice(5, 7)) - 1, true) + ' ' + date.slice(0, 4);

/** Where each pin sits, in percent of the route's width, left to right, repeating; the card goes on the other side. */
const PIN_X = [36, 65, 33, 62, 37, 64, 34];
/** The first pin's place, the way from one pin to the next, and the room the second stage's divider takes, in px. */
const START_Y = 28;
const STEP = 208;
const DIVIDER = 56;
/** From a pin to the edge of its card. */
const GAP = 28;
const CARD = 'tile absolute flex flex-col gap-0.5 px-4 py-3';

interface Stop {
  phase: Phase;
  x: number;
  y: number;
  lane: number;
}

/** A smooth route through the pins: one cubic curve between each pair, straight down at every pin. */
function routePath(points: { x: number; y: number }[]): string {
  return points
    .map((b, i) => {
      if (i === 0) return 'M' + b.x + ' ' + b.y;
      const a = points[i - 1]!;
      const bend = (b.y - a.y) * 0.5;
      return 'C' + a.x + ' ' + (a.y + bend) + ' ' + b.x + ' ' + (b.y - bend) + ' ' + b.x + ' ' + b.y;
    })
    .join(' ');
}

function Pin({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  return <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-pill shadow-[0_0_0_4px_var(--bg)]" style={{ left: x + '%', top: y, width: size, height: size, background: color }} aria-hidden="true" />;
}

/**
 * The five-year map: a dashed route winding down the page, a pin and a card per phase ("Year 1 · you are here", the
 * title, what it covers), a divider where the second stage begins, and the finish at the end. The route is as wide as
 * the column, so every card keeps the 20 px gutter. No picture behind it: the scene made the route hard to read.
 */
export function PhaseMap() {
  const atlas = useAtlas();
  // The map opens at the current phase: its card in the middle of the screen, the route above and below it.
  const hereRef = useRef<HTMLDivElement>(null);
  const ready = atlas !== undefined;
  useEffect(() => {
    if (ready) hereRef.current?.scrollIntoView({ block: 'center' });
  }, [ready]);
  if (!atlas) {
    return (
      <Screen title="Five-year map">
        <Header title="Five-year map" backTo="/plan" backLabel="Back to Plan" />
        <p className="mt-6 px-1 text-body text-ink2" role="status">
          Loading the map…
        </p>
      </Screen>
    );
  }

  const { seed } = atlas;
  const phases = seed.phases;
  const first = phases[0]!;
  const last = phases.at(-1)!;
  const asOf = today();
  const model = buildModel(atlas, asOf);
  const nowId = phases.find((p) => p.start <= asOf && asOf <= p.end)?.id;
  const stageTwo = phases.findIndex((p) => p.stage === 2);
  const stops: Stop[] = phases.map((phase, i) => ({
    phase,
    x: PIN_X[i % PIN_X.length]!,
    y: START_Y + 96 + i * STEP + (stageTwo >= 0 && i >= stageTwo ? DIVIDER : 0),
    lane: (i + 1) % 5,
  }));
  const start = { x: 48, y: START_Y };
  const finishY = stops.at(-1)!.y + STEP;
  const height = finishY + 72;
  const path = routePath([start, ...stops, { x: 50, y: finishY }]);

  return (
    <Screen title="Five-year map">
      <Header title="Five-year map" sub={short(first.start) + ' → ' + short(last.end)} backTo="/plan" backLabel="Back to Plan" />
      <div className="relative mx-auto mt-6 max-w-[440px]" style={{ height }}>
        {/* The route: a pale road in the first lane's tint, the dashes in its colour. */}
        <svg viewBox={'0 0 100 ' + height} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <path d={path} fill="none" stroke="var(--t0)" strokeWidth="12" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={path} fill="none" stroke="var(--l0)" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 12" vectorEffect="non-scaling-stroke" />
        </svg>

        <Pin x={start.x} y={start.y} size={18} color="var(--l4)" />
        <div className={CARD} style={{ left: 0, top: 0 }}>
          <span className="text-label font-semibold text-[var(--x4)]">Start</span>
          <span className="text-body font-semibold leading-tight">{short(first.start)}</span>
        </div>

        {stageTwo >= 0 && (
          <div className="absolute inset-x-0 flex items-center gap-2.5" style={{ top: stops[stageTwo]!.y - 84 }} aria-hidden="true">
            <span className="h-0.5 flex-1 bg-[var(--rule)]" />
            <span className="rounded-pill bg-[var(--card)] px-3 py-1 text-label font-semibold">{'Stage 2 · ' + STAGE_NAME[2]}</span>
            <span className="h-0.5 flex-1 bg-[var(--rule)]" />
          </div>
        )}

        <ol>
          {stops.map((s) => {
            const here = s.phase.id === nowId;
            const m = model.find((x) => x.phase.id === s.phase.id);
            const topics = s.phase.topics ?? s.phase.theme ?? '';
            const color = 'var(--l' + s.lane + ')';
            // The card goes where there is more room; its far side is the column's edge.
            const side = s.x > 50 ? { left: 0, maxWidth: 'calc(' + s.x + '% - ' + GAP + 'px)' } : { left: 'calc(' + s.x + '% + ' + GAP + 'px)' };
            return (
              <li key={s.phase.id} aria-current={here ? 'step' : undefined}>
                <Pin x={s.x} y={s.y} size={here ? 26 : 18} color={color} />
                <div ref={here ? hereRef : undefined} className={CARD} style={{ ...side, top: s.y - 36, ...(here ? { boxShadow: '0 0 0 2px ' + color } : {}) }}>
                  <span className="text-label font-semibold" style={{ color: 'var(--x' + s.lane + ')' }}>{'Year ' + s.phase.year + (here ? ' · you are here' : '')}</span>
                  <h2 className="line-clamp-3 text-body font-semibold leading-tight">{s.phase.title}</h2>
                  {/* A plan of the person's own can hold any length of text: at most this much, so a card never reaches the next one. */}
                  <span className="line-clamp-4 text-meta text-ink2">{topics + (here && m ? (topics ? ' ·\u00a0' : '') + Math.round(m.progress.fraction * 100) + '%' : '')}</span>
                </div>
              </li>
            );
          })}
        </ol>

        <div className={CARD + ' -translate-x-1/2 items-center'} style={{ left: '50%', top: finishY - 8 }}>
          <span className="text-label font-semibold text-[var(--x0)]">The finish</span>
          <span className="whitespace-nowrap text-body font-semibold leading-tight">{short(last.end)}</span>
        </div>
      </div>
    </Screen>
  );
}
