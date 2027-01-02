import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useWeekPick } from '../db/state.ts';
import { useAtlas } from '../hooks/useAtlas.ts';
import { useCatalogueIndex } from '../hooks/useCatalogue.ts';
import { useUnits } from '../hooks/useUnits.ts';
import { dayLayout, withBlockLength, withBlockTime } from '../lib/calendar.ts';
import { busyConflict, busyOn, GRID_END, GRID_START, hm } from '../lib/calendar-layout.ts';
import { addDays, dayName, eachDay, monthName, startOfMonth, startOfWeek, today as todayDate } from '../lib/dates.ts';
import { laneSlot } from '../lib/scenes.ts';
import { isBlockDone } from '../lib/logs.ts';
import { useRunningTimer } from '../db/timer.ts';
import { totalMinutes } from '../lib/logs.ts';
import { planForDay } from '../lib/schedule.ts';
import type { ScheduleContext } from '../lib/schedule.ts';
import { useQueryParam } from '../router/router.tsx';
import { Button } from '../ui/Button.tsx';
import { useBlogPosts } from '../db/blog.ts';
import { Header } from '../ui/Header.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Screen } from '../ui/Screen.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { AddSheet, BlockSheet, BusySheet, ConflictSheet, TemplateSheet } from './calendar/CalendarSheets.tsx';
import { columnFor } from './calendar/model.ts';
import { DayColumn, GRID_HEIGHT, PX_PER_MIN } from './calendar/DayColumn.tsx';
import { calendarEdit } from './calendar/edit.ts';
import { downloadIcs } from './calendar/export.ts';
import { MonthView, shiftMonth } from './calendar/MonthView.tsx';
import { StickyAction } from './parts/StickyAction.tsx';
import { blockShort, dateTitle, span } from './parts/text.ts';
import { isoWeek } from '../sync/paths.ts';

type View = 'month' | 'week' | 'day';
const VIEWS: { value: View; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
];

export type CalendarSheet =
  | { kind: 'block'; date: string; block: string }
  | { kind: 'add'; date: string; minute: number }
  | { kind: 'busy'; date: string; id: string }
  | { kind: 'conflict'; date: string; block: string; start: number }
  | { kind: 'template'; date: string }
  | null;

const minDate = (a: string, b: string): string => (a < b ? a : b);
const maxDate = (a: string, b: string): string => (a > b ? a : b);

function nowMinute(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/** From this width the week shows its seven days side by side; under it, three at a time. */
const WIDE_QUERY = '(min-width: 640px)';
const PHONE_DAYS = 3;
function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(WIDE_QUERY);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
  );
}

/** The seven days of the week: a tap goes to one. The days on screen are filled (one) or tinted (several). */
function WeekStrip({ days, shown, today, onPick }: { days: string[]; shown: string[]; today: string; onPick: (date: string) => void }) {
  return (
    <nav aria-label="Days of the week" className="tile mt-4 flex px-1 py-2">
      {days.map((d) => {
        const on = shown.includes(d);
        const colour = !on ? 'text-ink2' : shown.length === 1 ? 'bg-[var(--l0)] text-[var(--on-lane)]' : 'bg-[var(--t0)] text-[var(--x0)]';
        return (
          <button
            key={d}
            type="button"
            onClick={() => onPick(d)}
            aria-current={on ? (shown.length === 1 ? 'date' : 'true') : undefined}
            className={'flex min-h-11 min-w-0 flex-1 flex-col items-center rounded-knob pb-1.5 pt-2 text-small font-semibold ' + colour}
          >
            <span aria-hidden="true">{dayName(d, true)}</span>
            <b aria-hidden="true" className={'text-body font-semibold ' + (on ? '' : 'text-ink')}>
              {Number(d.slice(8, 10))}
            </b>
            {/* A dot under today, whichever day is open. */}
            <span aria-hidden="true" className={'size-1.5 rounded-pill ' + (d === today ? 'bg-current' : '')} />
            <span className="sr-only">{(shown.length === 1 ? '' : 'Show ') + dateTitle(d) + (d === today ? ', today' : '')}</span>
          </button>
        );
      })}
    </nav>
  );
}

/**
 * Calendar: a month to look over, and a day (or a week) to change, like a calendar app. A date opens its day: a
 * time grid from 06:00 to 24:00 with the day's blocks at their times, busy events, and the current time. Blocks are
 * dragged to move and resized by their bottom edge; a tap opens a block's sheet, a tap on an empty slot adds a
 * block, a busy event or a rest day. Every change is the schedule's (one date, or every such weekday), with Undo.
 */
export function Calendar() {
  const atlas = useAtlas();
  const units = useUnits();
  const catalogue = useCatalogueIndex();
  const blogPosts = useBlogPosts();
  const timer = useRunningTimer();
  const now = todayDate();
  const [viewParam, setView] = useQueryParam('view');
  const [dateParam, setDate] = useQueryParam('date');
  // A phone opens on the day; a wider screen on the month. Week is a tap away on both.
  const narrow = typeof window !== 'undefined' && window.innerWidth < 600;
  const view: View = viewParam === 'week' || viewParam === 'day' || viewParam === 'month' ? viewParam : narrow ? 'day' : 'month';
  const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : now;
  const [month, setMonth] = useState(() => startOfMonth(date));
  const [sheet, setSheet] = useState<CalendarSheet>(null);
  const [minute, setMinute] = useState(nowMinute);
  const wide = useWide();
  const scroller = useRef<HTMLDivElement>(null);
  // Where the grid opens: the first block of the days shown (set while rendering, read once it is drawn).
  const firstStart = useRef(GRID_START);
  const weekStartsOn = atlas?.settings.core.weekStartsOn ?? 1;
  const weekStart = startOfWeek(date, weekStartsOn);
  const weekEnd = addDays(weekStart, 6);
  // The week on a phone: three of its days, the chosen one in the middle where the week has room.
  const firstShown = wide ? weekStart : maxDate(weekStart, minDate(addDays(date, -1), addDays(weekEnd, 1 - PHONE_DAYS)));
  const days = view === 'week' ? eachDay(firstShown, wide ? weekEnd : addDays(firstShown, PHONE_DAYS - 1)) : [date];
  const weekPick = useWeekPick(weekStart);
  const ctx = useMemo<ScheduleContext | null>(() => (atlas ? { seed: atlas.seed, states: atlas.states, units, ...(catalogue ? { catalogue } : {}) } : null), [atlas, units, catalogue]);

  useEffect(() => setMonth(startOfMonth(date)), [date]);
  useEffect(() => {
    const id = setInterval(() => setMinute(nowMinute()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The grid opens on the first block of the days shown, or around the current time on today.
  useEffect(() => {
    if (view === 'month' || !scroller.current) return;
    // On today it opens a little above the block that is on, so its name is in view, else an hour before now.
    const on = atlas && days.includes(now) ? dayLayout(now, atlas.settings).find((b) => b.start <= minute && minute < b.start + b.minutes && minute - b.start <= 150) : undefined;
    const at = days.includes(now) ? Math.max(firstStart.current, on ? on.start - 10 : minute - 60) : firstStart.current;
    scroller.current.scrollTop = Math.max(0, at - GRID_START) * PX_PER_MIN;
    // Only when the day or view changes (or the data first arrives and the grid is drawn), not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, date, Boolean(atlas && ctx)]);

  if (!atlas || !ctx) {
    return (
      <Screen title="Calendar">
        <Header title="Calendar" />
        <p className="mt-4 text-meta text-ink2" role="status">
          Loading your calendar…
        </p>
      </Screen>
    );
  }

  const { settings } = atlas;
  const core = settings.core;
  const busyAll = settings.schedule.busy ?? [];
  const go = (next: string, nextView: View = view): void => {
    setDate(next === now ? null : next, { replace: true });
    setView(nextView === (narrow ? 'day' : 'month') ? null : nextView, { replace: true });
  };
  // A step on a phone's week goes on from the days shown, never past one: Mon to Wed, Thu to Sat, Fri to Sun, Monday.
  const stepDays = (delta: number): string => {
    const first =
      delta > 0
        ? days.includes(weekEnd)
          ? addDays(weekEnd, 1)
          : minDate(addDays(firstShown, PHONE_DAYS), addDays(weekEnd, 1 - PHONE_DAYS))
        : firstShown === weekStart
          ? addDays(weekStart, -PHONE_DAYS)
          : maxDate(addDays(firstShown, -PHONE_DAYS), weekStart);
    return addDays(first, 1);
  };
  const step = (delta: number): void => {
    if (view === 'month') setMonth(shiftMonth(month, delta));
    else if (view === 'week') go(wide ? addDays(date, delta * 7) : stepDays(delta));
    else go(addDays(date, delta));
  };
  const stepName = view === 'month' ? 'month' : view === 'day' ? 'day' : wide ? 'week' : 'days';

  const move = (d: string, block: string, start: number): void => {
    const placed = dayLayout(d, settings).find((b) => b.id === block);
    if (placed && busyConflict(busyAll, d, start, placed.minutes)) {
      setSheet({ kind: 'conflict', date: d, block, start });
      return;
    }
    const name = blockShort(core.blocks.find((b) => b.id === block)?.name ?? block);
    void calendarEdit(core, 'Moved ' + name + ' to ' + hm(start), (s) => withBlockTime(s, d, block, start));
  };
  const resize = (d: string, block: string, minutes: number): void => {
    const name = blockShort(core.blocks.find((b) => b.id === block)?.name ?? block);
    void calendarEdit(core, name + ' is now ' + span(minutes), (s) => withBlockLength(s, d, block, minutes));
  };

  const short = (d: string): string => Number(d.slice(8, 10)) + ' ' + monthName(Number(d.slice(5, 7)) - 1, true);
  const title = dayName(date, true) + ' ' + short(date);
  // The header's line: the month in view.
  const shownMonth = view === 'month' ? month : date;
  const headerLine = monthName(Number(shownMonth.slice(5, 7)) - 1) + ' ' + shownMonth.slice(0, 4) + (view === 'month' ? '' : ' · week ' + Number(isoWeek(weekStart).slice(-2)));
  const away = date !== now || (view === 'month' && month !== startOfMonth(now));
  const columns = days.map((d) => ({ date: d, blocks: columnFor(d, atlas, ctx, d >= weekStart && d <= weekEnd ? weekPick?.projectId : undefined) }));
  firstStart.current = Math.max(GRID_START, Math.min(GRID_END - 120, ...columns.flatMap((c) => c.blocks.map((b) => b.start)), 24 * 60));
  const dayLog = atlas.logs.find((l) => l.date === date);
  const resolvedDay = view === 'day' ? planForDay({ date, settings, ctx, ...(weekPick?.projectId ? { weeklyPickId: weekPick.projectId } : {}) }) : null;
  const posted = blogPosts?.some((p) => p.date === date && p.posted) ?? false;
  const weekDays = eachDay(weekStart, weekEnd);
  const addAt = (): void => setSheet({ kind: 'add', date, minute: Math.min(22 * 60, Math.ceil(Math.max(date === now ? minute : 0, 8 * 60) / 30) * 30) });

  return (
    <Screen title="Calendar">
      <Header
        title="Calendar"
        sub={headerLine}
        actions={
          away && (
            <Button
              size="sm"
              onClick={() => {
                setMonth(startOfMonth(now));
                go(now);
              }}
            >
              Today
            </Button>
          )
        }
      />
      <div className="mt-4 flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <SegmentedControl label="View" value={view} options={VIEWS} onChange={(v) => go(date, v)} />
        </div>
        <Button variant="icon" icon="chevronLeft" className="!size-11" label={'Previous ' + stepName} onClick={() => step(-1)} />
        <Button variant="icon" icon="chevronRight" className="!size-11" label={'Next ' + stepName} onClick={() => step(1)} />
      </div>

      {view === 'month' && (
        <>
          <MonthView atlas={atlas} month={month} selected={date} today={now} onPick={(d) => go(d, 'day')} onMonth={(delta) => setMonth(shiftMonth(month, delta))} />
          <Button variant="ice" icon="calendar" className="mt-4" onClick={() => downloadIcs(atlas, ctx, now)}>
            Add to my calendar
          </Button>
          <p className="mt-2 px-1 text-meta text-ink2">The next four weeks of blocks, as a file your calendar app opens.</p>
        </>
      )}

      {view === 'day' && <WeekStrip days={weekDays} shown={days} today={now} onPick={(d) => go(d, 'day')} />}

      {view === 'day' && resolvedDay && (
        // The day's line: its hours against the plan, and the legend; the template and the blog under it.
        <section aria-label="Day" className="tile mt-4 px-4 pb-4 pt-3">
          <div className="flex items-start gap-3">
            <p className="min-w-0 flex-1 text-meta text-ink2">
              <span className="block text-body font-semibold text-ink">{title}</span>
              {resolvedDay.resolved.rest ? (
                <>
                  <span className="sr-only"> · rest day · </span>
                  {span(totalMinutes(dayLog)) + ' logged'}
                </>
              ) : (
                <>
                  <span className="sr-only"> · </span>
                  {span(totalMinutes(dayLog)) + ' of ' + span(resolvedDay.targetMinutes)}
                </>
              )}
            </p>
            <span className="flex gap-3 pt-1 text-small font-semibold text-ink2" aria-hidden="true">
              <span className="flex items-center gap-1.5">
                <i className="size-3 rounded-cell bg-[var(--l0)]" />
                Done
              </span>
              <span className="flex items-center gap-1.5">
                <i className="size-3 rounded-cell border border-dashed border-[var(--x0)] bg-[var(--t0)]" />
                Planned
              </span>
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" aria-haspopup="dialog" onClick={() => setSheet({ kind: 'template', date })}>
              {resolvedDay.resolved.rest ? 'Rest day' : resolvedDay.resolved.templateName}
              <Icon name="chevronDown" size={16} className="text-ink2" />
            </Button>
            {date <= now && (
              // The day's blog post: the facts and outline of that day, and whether it was posted (DAILY-BLOG).
              <Button size="sm" icon="blog" to={'/blog?date=' + date} name={posted ? 'Blog post, posted' : 'Blog post, not yet'}>
                {posted ? 'Blog post ✓' : 'Blog post'}
              </Button>
            )}
          </div>
        </section>
      )}

      {view !== 'month' && (
        <>
          <p id="calendar-drag-hint" className="sr-only">
            Drag to move it, drag its bottom edge to change its length, or open it to set its time and length.
          </p>
          {/* A phone shows three days: the strip above says which, and reaches the other four. */}
          {view === 'week' && !wide && <WeekStrip days={weekDays} shown={days} today={now} onPick={(d) => go(d)} />}
          {/* The time grid: a line and a label every two hours; the blocks in their lanes' colours.
              Isolated, so its time line stays under the main button. */}
          <div className="tile isolate mt-4 overflow-hidden">
            {view === 'week' && (
              <div className="flex gap-1.5 pb-2 pl-14 pr-2.5 pt-3">
                {days.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => go(d, 'day')}
                    className={'press knob flex min-h-11 min-w-0 flex-1 items-center justify-center !rounded-pill text-meta font-semibold ' + (d === now ? '!bg-[var(--t0)] text-[var(--x0)]' : 'text-ink')}
                  >
                    <span aria-hidden="true" className="whitespace-nowrap">
                      {dayName(d, true) + ' ' + Number(d.slice(8, 10))}
                    </span>
                    <span className="sr-only">{'Open ' + dateTitle(d) + (d === now ? ', today' : '')}</span>
                  </button>
                ))}
              </div>
            )}
            <div ref={scroller} data-calendar-grid className="relative overflow-y-auto pb-3 pl-3 pr-2.5 pt-3" style={{ maxHeight: 'max(20rem, calc(100dvh - 26rem))' }}>
              <div className="flex" style={{ height: GRID_HEIGHT }}>
                <div aria-hidden="true" className="relative w-11 shrink-0">
                  {Array.from({ length: 10 }, (_, i) => (
                    <span key={i} className="absolute left-0 -translate-y-1/2 text-small font-semibold text-ink2" style={{ top: i * 120 * PX_PER_MIN }}>
                      {hm(GRID_START + i * 120)}
                    </span>
                  ))}
                </div>
                {columns.map(({ date: d, blocks }) => (
                  <DayColumn
                    key={d}
                    date={d}
                    size={view === 'day' ? 'day' : wide ? 'seven' : 'three'}
                    blocks={blocks.map((b) => ({ ...b, lane: laneSlot(b.id), done: isBlockDone(atlas.logs.find((l) => l.date === d), b.id), running: d === now && timer?.block === b.id }))}
                    busy={busyOn(busyAll, d)}
                    {...(d === now ? { nowMinute: minute } : {})}
                    onOpenBlock={(block) => setSheet({ kind: 'block', date: d, block })}
                    onOpenBusy={(id) => setSheet({ kind: 'busy', date: d, id })}
                    onEmpty={(m) => setSheet({ kind: 'add', date: d, minute: m })}
                    onMove={(block, start) => move(d, block, start)}
                    onResize={(block, minutes) => resize(d, block, minutes)}
                  />
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      <StickyAction>
        <Button variant="filled" size="lg" icon="plus" onClick={addAt}>
          Add time
        </Button>
      </StickyAction>

      <BlockSheet atlas={atlas} ctx={ctx} sheet={sheet?.kind === 'block' ? sheet : null} today={now} onClose={() => setSheet(null)} />
      <AddSheet atlas={atlas} sheet={sheet?.kind === 'add' ? sheet : null} onClose={() => setSheet(null)} />
      <BusySheet atlas={atlas} sheet={sheet?.kind === 'busy' ? sheet : null} onClose={() => setSheet(null)} />
      <ConflictSheet atlas={atlas} sheet={sheet?.kind === 'conflict' ? sheet : null} onClose={() => setSheet(null)} />
      <TemplateSheet atlas={atlas} sheet={sheet?.kind === 'template' ? sheet : null} onClose={() => setSheet(null)} />
    </Screen>
  );
}
