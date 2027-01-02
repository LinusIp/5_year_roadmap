import type { StoredSettings, DayLog } from '../../db/types.ts';
import { plannedFor } from '../../lib/day-plan.ts';
import { freezesSpentInMonth, streak } from '../../lib/streaks.ts';
import { useCurrentScene } from '../../hooks/useScenes.ts';
import { ScenePanel } from '../../ui/ScenePanel.tsx';
import { hours, plural } from './text.ts';
import { againstLastWeek, plannedLine, weekHours } from './weekHours.ts';

/** This week's hours over the day's photo, and the streak beside it: the same on Stats and on Charts. */
export function WeekAndStreak({ logs, settings, today }: { logs: DayLog[]; settings: StoredSettings; today: string }) {
  const { scene } = useCurrentScene();
  const week = weekHours(logs, settings, today);
  const change = againstLastWeek(week);
  const rules = settings.core.streak;
  const planned = plannedFor(settings);
  const state = streak(logs, rules, today, planned);
  const freezesLeft = Math.max(0, rules.freezesPerMonth - freezesSpentInMonth(logs, rules, today, planned));
  const milestone = [7, 30, 100, 365, 1000].find((m) => m > state.current);
  const numbers = (
    <>
      <h2 className="section-label mb-0">This week</h2>
      <p className="text-big font-black">
        {hours(week.logged)}
        <span className="text-meta font-semibold text-ink2"> logged</span>
      </p>
      <p className="text-meta text-ink2">{plannedLine(week)}</p>
      {change && <p className="text-meta text-ink2">{change}</p>}
    </>
  );
  return (
    <>
      <ScenePanel
        slot="stats-week"
        className="mt-4 h-[200px]"
        focal="50% 20%"
        decorative
        fallback={
          <section className="tile mt-4 px-[18px] py-4" aria-label="This week">
            {numbers}
          </section>
        }
      >
        <section className="scene-chip absolute bottom-4 left-4 max-w-[calc(100%-2rem)] px-4 py-3" aria-label="This week">
          {numbers}
        </section>
      </ScenePanel>
      <section className="tile mt-4 flex min-h-[140px] overflow-hidden" aria-label="Streak">
        {scene && <ScenePanel slot="stats-streak" focal="80% 70%" decorative bare className="w-[118px] shrink-0" />}
        <div className="flex min-w-0 flex-col justify-center gap-0.5 px-[18px] py-4">
          <h2 className="section-label mb-0">Streak</h2>
          <p className="text-big font-black">{plural(state.current, 'day')}</p>
          {milestone && <p className="text-meta text-ink2">{milestone - state.current + ' more to reach ' + milestone}</p>}
          <p className="text-meta text-ink2">{'Longest so far: ' + plural(state.longest, 'day')}</p>
          <p className="text-meta text-ink2">{plural(freezesLeft, 'freeze') + ' left this month'}</p>
        </div>
      </section>
    </>
  );
}
