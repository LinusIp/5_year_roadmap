import type { DayLog, StoredSettings } from '../../db/types.ts';
import { addDays, endOfWeek, startOfWeek } from '../../lib/dates.ts';
import { plannedOver } from '../../lib/day-plan.ts';
import { totalMinutes } from '../../lib/logs.ts';
import { hours } from './text.ts';

export interface WeekHours {
  logged: number;
  /** Planned from the week's first day up to and including today. */
  plannedSoFar: number;
  plannedWeek: number;
  lastWeek: number;
}

/** This week's minutes, logged and planned: the one count Stats and Charts both show. */
export function weekHours(logs: readonly DayLog[], settings: StoredSettings, today: string): WeekHours {
  const start = startOfWeek(today, settings.core.weekStartsOn);
  const between = (from: string, to: string): number => logs.filter((l) => l.date >= from && l.date <= to).reduce((sum, l) => sum + totalMinutes(l), 0);
  return {
    logged: between(start, today),
    plannedSoFar: plannedOver(settings, start, today),
    plannedWeek: plannedOver(settings, start, endOfWeek(today, settings.core.weekStartsOn)),
    lastWeek: between(addDays(start, -7), addDays(start, -1)),
  };
}

/** "30 h planned so far, 70 h this week". */
export function plannedLine(week: WeekHours): string {
  return hours(week.plannedSoFar) + ' planned so far, ' + hours(week.plannedWeek) + ' this week';
}

/** "33 h less than last week"; nothing to say when last week has no time. */
export function againstLastWeek(week: WeekHours): string | null {
  if (week.lastWeek === 0) return null;
  const delta = Math.round((week.logged - week.lastWeek) / 60);
  if (delta === 0) return 'The same as last week';
  return Math.abs(delta) + ' h ' + (delta > 0 ? 'more' : 'less') + ' than last week';
}
