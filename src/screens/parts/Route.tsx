import type { ReactNode } from 'react';

/**
 * The day as a route (DESIGN.md): a time on the left, a line with a stop for each block, and the block itself. The
 * line is solid where the day has been and dashed where it is still to come. `first` and `last` end it at the stop.
 */
export function RouteStop({ time, until, state, first = false, last = false, children }: { time?: string | undefined; until?: string | undefined; state: 'done' | 'missed' | 'now' | 'ahead' | 'break'; first?: boolean; last?: boolean; children: ReactNode }) {
  const ahead = state === 'ahead' || state === 'break';
  return (
    <div className="flex items-stretch gap-3">
      {/* Drawn from an attribute: the block says its whole window itself, so the time is never read or copied twice. */}
      <div aria-hidden="true" data-time={time} data-until={until} className="w-11 shrink-0 self-center text-meta font-medium tabular-nums before:block before:content-[attr(data-time)] data-until:after:block data-until:after:text-small data-until:after:font-normal data-until:after:text-ink2 data-until:after:content-[attr(data-until)]" />
      <div aria-hidden="true" className="relative grid w-[26px] shrink-0 place-items-center">
        {!first && <i className="route-line bottom-1/2 top-0" data-ahead={ahead || undefined} />}
        {!last && <i className="route-line bottom-0 top-1/2" data-ahead={ahead || state === 'now' || undefined} />}
        {state !== 'break' && <i className="route-stop" data-state={state} />}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
