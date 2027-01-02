/**
 * The daily quiz's rules, pure: what to ask about, which earlier questions come back, and how the score reads.
 * The questions themselves are written by the AI model (src/assistant/quiz.ts); each day's quiz is stored with its
 * answers (table `quizzes`), and the history of answers decides what returns.
 */
import type { OwnMap, QuizDay, QuizQuestion, UserItemState } from '../db/types.ts';
import { topicsOfMap } from '../seed/maps.ts';
import type { RoadmapTree } from '../seed/maps.ts';
import type { AppSeed } from '../seed/schema.ts';
import { daysBetween } from './dates.ts';
import { mapStateId } from './map-layout.ts';

export const NEW_QUESTIONS = 5;
const MAX_REVIEWS = 2;
/** Days until a missed question is asked again, then again, each time it is answered right; then it is learnt. */
export const REVIEW_AFTER = [1, 3, 7, 21] as const;

export interface QuizTopic {
  topic: string;
  /** What exactly to ask about: the item's summary, what was ticked lately. */
  detail?: string;
  refId?: string;
}

/**
 * What today's questions are about: items in progress, then each lane's next item in the current phase, then the
 * roadmap topics done or next on the roadmaps the person follows. Turned by the date, so the days differ.
 */
export function quizTopics(seed: AppSeed, states: ReadonlyMap<string, UserItemState>, maps: readonly (RoadmapTree | OwnMap)[], date: string, count: number = NEW_QUESTIONS): QuizTopic[] {
  const about = new Map(seed.resources.map((r) => [r.id, r]));
  const fromItem = (refId: string): QuizTopic | null => {
    const r = about.get(refId);
    if (r) return { topic: (r.short ?? r.title).slice(0, 120), refId, ...(r.summary ? { detail: r.summary } : {}) };
    const p = seed.projects.find((x) => x.id === refId);
    return p ? { topic: p.title.slice(0, 120), refId, detail: p.brief } : null;
  };
  const lists: string[][] = [
    [...states.values()].filter((s) => s.status === 'active').map((s) => s.refId),
    (() => {
      const phase = seed.phases.find((p) => p.start <= date && date <= p.end) ?? seed.phases.find((p) => p.start > date);
      const lanes = new Map<string, string>();
      for (const i of seed.plan.filter((x) => x.phaseId === phase?.id).sort((a, b) => a.order - b.order)) {
        const ref = i.resourceId ?? i.projectId ?? '';
        if (!lanes.has(i.block) && states.get(ref)?.status !== 'done') lanes.set(i.block, ref);
      }
      return [...lanes.values()];
    })(),
  ];
  const found = lists.flat().map(fromItem).filter((t): t is QuizTopic => t !== null);
  for (const map of maps) {
    const done = new Set(states.get(mapStateId(map.id))?.unitsDone ?? []);
    if (done.size === 0) continue;
    const all = topicsOfMap(map);
    for (const t of [...all.filter((x) => done.has(x.id)), ...all.filter((x) => !done.has(x.id)).slice(0, 1)]) found.push({ topic: t.title, detail: map.title + (t.about ? ': ' + t.about : '') });
  }
  const seen = new Set<string>();
  const unique = found.filter((t) => !seen.has(t.topic) && seen.add(t.topic));
  if (unique.length <= count) return unique;
  const turn = Math.abs(daysBetween('2026-01-01', date)) * count;
  return Array.from({ length: count }, (_, i) => unique[(turn + i) % unique.length]!);
}

const rootOf = (q: QuizQuestion): string => q.reviewOf ?? q.id;

/** Earlier questions due again on `date`: missed once, and not yet answered right as often as REVIEW_AFTER asks. */
export function dueReviews(history: readonly QuizDay[], date: string, max: number = MAX_REVIEWS): QuizQuestion[] {
  const asked = new Map<string, { q: QuizQuestion; missed: boolean; rightSince: number; last: string; flagged: boolean }>();
  for (const day of [...history].filter((d) => d.date < date).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const q of day.questions) {
      const key = rootOf(q);
      const entry = asked.get(key) ?? { q, missed: false, rightSince: 0, last: day.date, flagged: false };
      if (q.flagged) entry.flagged = true;
      if (q.picked !== undefined) {
        entry.last = day.date;
        if (q.picked === q.answer) entry.rightSince++;
        else {
          entry.missed = true;
          entry.rightSince = 0;
        }
      }
      asked.set(key, entry);
    }
  }
  return [...asked.values()]
    .filter((e) => e.missed && !e.flagged && e.rightSince < REVIEW_AFTER.length && daysBetween(e.last, date) >= REVIEW_AFTER[e.rightSince]!)
    .sort((a, b) => a.last.localeCompare(b.last))
    .slice(0, max)
    .map(({ q }) => {
      const { picked: _p, flagged: _f, ...rest } = q;
      return { ...rest, id: 'r-' + date + '-' + rootOf(q).slice(-60), reviewOf: rootOf(q) };
    });
}

/** The same question with its options in another order; `random` gives 0 to 1. */
export function shuffled(q: QuizQuestion, random: () => number = Math.random): QuizQuestion {
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return { ...q, options: order.map((i) => q.options[i]!), answer: order.indexOf(q.answer) };
}

export interface QuizScore {
  right: number;
  answered: number;
  total: number;
}
/** Questions reported as wrong do not count. */
export function scoreOf(questions: readonly QuizQuestion[]): QuizScore {
  const counted = questions.filter((q) => !q.flagged);
  const answered = counted.filter((q) => q.picked !== undefined);
  return { right: answered.filter((q) => q.picked === q.answer).length, answered: answered.length, total: counted.length };
}
