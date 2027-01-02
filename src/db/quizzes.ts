/** Daily quizzes (table `quizzes`, one record per date, synced as quiz/<date>.json). */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db.ts';
import type { AtlasDB } from './db.ts';
import { QuizDaySchema } from './types.ts';
import type { QuizDay, QuizQuestion } from './types.ts';

const MAX_A_DAY = 40;

export function useQuizzes(): QuizDay[] | undefined {
  return useLiveQuery(() => db.quizzes.toArray(), []);
}

/** Adds questions to a day, after those already there. False when the day is full. */
export async function addQuestions(date: string, questions: QuizQuestion[], database: AtlasDB = db): Promise<boolean> {
  return database.transaction('rw', database.quizzes, async () => {
    const day = (await database.quizzes.get(date)) ?? { date, questions: [] };
    const ids = new Set(day.questions.map((q) => q.id));
    const fresh = questions.filter((q) => !ids.has(q.id)).slice(0, MAX_A_DAY - day.questions.length);
    if (!fresh.length) return false;
    await database.quizzes.put(QuizDaySchema.parse({ ...day, questions: [...day.questions, ...fresh] }));
    return true;
  });
}

async function change(date: string, id: string, edit: (q: QuizQuestion) => QuizQuestion, database: AtlasDB): Promise<void> {
  await database.transaction('rw', database.quizzes, async () => {
    const day = await database.quizzes.get(date);
    if (day) await database.quizzes.put({ ...day, questions: day.questions.map((q) => (q.id === id ? edit(q) : q)) });
  });
}

/** Records an answer; the first one counts. */
export const answerQuestion = (date: string, id: string, picked: number, database: AtlasDB = db): Promise<void> => change(date, id, (q) => (q.picked === undefined ? { ...q, picked } : q), database);

/** "This question is wrong": out of the score, never asked again. Again, it counts as before. */
export const flagQuestion = (date: string, id: string, on: boolean, database: AtlasDB = db): Promise<void> =>
  change(
    date,
    id,
    (q) => {
      const { flagged: _f, ...rest } = q;
      return on ? { ...rest, flagged: true } : rest;
    },
    database,
  );
