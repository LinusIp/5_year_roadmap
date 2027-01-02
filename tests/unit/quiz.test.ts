/** The daily quiz: what it asks about, what comes back and when, the double check, and the score. */
import { beforeEach, describe, expect, it } from 'vitest';
import { loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';
import { splitSeed } from '../../scripts/lib/vite-plugin-seed.ts';
import { writeQuiz } from '../../src/assistant/quiz.ts';
import type { Relay } from '../../src/assistant/agent.ts';
import { db } from '../../src/db/db.ts';
import { addQuestions, answerQuestion, flagQuestion } from '../../src/db/quizzes.ts';
import type { QuizDay, QuizQuestion, UserItemState } from '../../src/db/types.ts';
import { addDays } from '../../src/lib/dates.ts';
import { dueReviews, quizTopics, scoreOf, shuffled } from '../../src/lib/quiz.ts';
import type { AppSeed } from '../../src/seed/schema.ts';

const seed = splitSeed(loadSeedOrThrow()).app as AppSeed;
const q = (id: string, more: Partial<QuizQuestion> = {}): QuizQuestion => ({ id, topic: 'T', question: 'Q ' + id, options: ['a', 'b', 'c', 'd'], answer: 1, why: 'w', ...more });
const day = (date: string, ...questions: QuizQuestion[]): QuizDay => ({ date, questions });
const START = '2027-01-10';

describe('what the quiz asks about', () => {
  const refs = seed.resources.slice(0, 12).map((r) => r.id);
  it('is what is in progress, with the days differing, never repeating a topic', () => {
    const states = new Map<string, UserItemState>(refs.map((refId) => [refId, { refId, status: 'active', unitsDone: [] }]));
    const one = quizTopics(seed, states, [], START);
    const two = quizTopics(seed, states, [], addDays(START, 1));
    expect(one).toHaveLength(5);
    expect(new Set(one.map((t) => t.topic)).size).toBe(5);
    expect(two.map((t) => t.topic)).not.toEqual(one.map((t) => t.topic));
  });
  it("is the phase's next items when nothing is started, and roadmap topics only of roadmaps in use", () => {
    expect(quizTopics(seed, new Map(), [], START).length).toBeGreaterThan(0);
    const map = { id: 'm', title: 'M', area: 'software' as const, summary: 's', sections: [{ id: 's', title: 'S1', topics: [{ id: 'a', title: 'Aa', resources: [] }, { id: 'b', title: 'Bb', resources: [] }, { id: 'c', title: 'Cc', resources: [] }] }] };
    const empty = { ...seed, plan: [] };
    expect(quizTopics(empty, new Map(), [map], START)).toEqual([]);
    const states = new Map<string, UserItemState>([['map:m', { refId: 'map:m', status: 'todo', unitsDone: ['a'] }]]);
    expect(quizTopics(empty, states, [map], START).map((t) => t.topic)).toEqual(['Aa', 'Bb']);
  });
});

describe('questions that come back', () => {
  it('return after 1, 3, 7 and 21 days while answered right, then are learnt', () => {
    let history = [day(START, q('x', { picked: 0 }))];
    let on = START;
    for (const gap of [1, 3, 7, 21]) {
      expect(dueReviews(history, addDays(on, gap - 1)).length, 'a day early').toBe(0);
      on = addDays(on, gap);
      const [back] = dueReviews(history, on);
      expect(back).toMatchObject({ reviewOf: 'x' });
      expect(back!.picked).toBeUndefined();
      history = [...history, day(on, { ...back!, picked: 1 })];
    }
    expect(dueReviews(history, addDays(on, 400))).toEqual([]);
  });
  it('start over when missed again, and never return when reported or right the first time', () => {
    const missedAgain = [day(START, q('x', { picked: 0 })), day(addDays(START, 1), q('r', { reviewOf: 'x', picked: 3 }))];
    expect(dueReviews(missedAgain, addDays(START, 2))).toHaveLength(1);
    expect(dueReviews([day(START, q('x', { picked: 0, flagged: true }), q('y', { picked: 1 }), q('z'))], addDays(START, 30))).toEqual([]);
  });
});

it('keeps the right answer right when the options are mixed', () => {
  for (let i = 0; i < 50; i++) {
    const s = shuffled(q('x'));
    expect(s.options[s.answer]).toBe('b');
    expect([...s.options].sort()).toEqual(['a', 'b', 'c', 'd']);
  }
});

describe('writing questions', () => {
  const raw = (question: string, options = ['a', 'b', 'c', 'd']) => ({ topic: 1, question, options, answer: 1, why: 'w' });
  /** A model that writes `questions`, then checks them with `judge` (its option text, or -1). */
  const model = (questions: object[], judge: (question: string) => string | -1): Relay => async (body) => {
    const text = (body as { contents: { parts: { text: string }[] }[] }).contents[0]!.parts[0]!.text;
    const call = JSON.stringify(body).includes('give_quiz"')
      ? { name: 'give_quiz', args: { questions } }
      : { name: 'give_answers', args: { answers: text.split('\n\n').map((block, i) => { const pick = judge(block); return { question: i + 1, answer: pick === -1 ? -1 : block.split('\n').slice(1).findIndex((l) => l.endsWith(') ' + pick)) }; }) } };
    return { ok: true, candidates: [{ content: { role: 'model', parts: [{ functionCall: call }] } }] };
  };
  const options = { date: START, count: 5, stamp: 's' };
  it('keeps only questions of the right shape that a second reading answers the same', async () => {
    const made = await writeQuiz(model([raw('good'), raw('disputed'), raw('three', ['a', 'b', 'c']), raw('twins', ['a', 'b', 'B ', 'd'])], (t) => (t.includes('disputed') ? 'c' : 'b')), [{ topic: 'T' }], options);
    expect(made.ok && made.questions.map((x) => x.question)).toEqual(['good']);
  });
  it('says so when nothing passes, or the assistant is busy', async () => {
    expect(await writeQuiz(model([raw('x')], () => -1), [{ topic: 'T' }], options)).toMatchObject({ ok: false });
    expect(await writeQuiz(async () => ({ ok: false, message: 'Busy', passing: true }), [{ topic: 'T' }], options)).toEqual({ ok: false, message: 'Busy', passing: true });
  });
});

describe("the day's record", () => {
  beforeEach(() => db.quizzes.clear());
  it('keeps the first answer, leaves reported questions out of the score, and has a limit', async () => {
    await addQuestions(START, [q('a'), q('b')]);
    await answerQuestion(START, 'a', 1);
    await answerQuestion(START, 'a', 2);
    await answerQuestion(START, 'b', 0);
    const read = async () => scoreOf((await db.quizzes.get(START))!.questions);
    expect(await read()).toEqual({ right: 1, answered: 2, total: 2 });
    await flagQuestion(START, 'b', true);
    expect(await read()).toEqual({ right: 1, answered: 1, total: 1 });
    await addQuestions(START, Array.from({ length: 60 }, (_, i) => q('n' + i)));
    expect((await db.quizzes.get(START))!.questions).toHaveLength(40);
    expect(await addQuestions(START, [q('late')])).toBe(false);
  });
});
