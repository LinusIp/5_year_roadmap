import { useState } from 'react';
import { relay, useAssistantAccess } from '../assistant/relay.ts';
import { writeQuiz } from '../assistant/quiz.ts';
import { addQuestions, answerQuestion, flagQuestion, useQuizzes } from '../db/quizzes.ts';
import type { QuizQuestion } from '../db/types.ts';
import { useAtlas } from '../hooks/useAtlas.ts';
import { useMaps } from '../hooks/useMaps.ts';
import { today } from '../lib/dates.ts';
import { dueReviews, NEW_QUESTIONS, quizTopics, scoreOf } from '../lib/quiz.ts';
import { useQueryParam } from '../router/router.tsx';
import { Button } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ProgressLine } from '../ui/ProgressLine.tsx';
import { Screen } from '../ui/Screen.tsx';

/**
 * #/quiz: five questions a day on what the person is studying now, plus up to two they missed before. One question
 * at a time; the answer and the reason show at once. `?topic=` asks about one topic instead (from a roadmap or the
 * assistant). Questions need a connection to be written; once written, the quiz works offline.
 */
export function Quiz() {
  const atlas = useAtlas();
  const maps = useMaps();
  const history = useQuizzes();
  const access = useAssistantAccess();
  const [topic, setTopic] = useQueryParam('topic');
  const [writing, setWriting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The question on screen: kept after it is answered, until Next. */
  const [shown, setShown] = useState<string | null>(null);
  const date = today();

  if (!atlas || !maps || !history) {
    return (
      <Screen title="Daily quiz">
        <Header title="Daily quiz" backTo="/" backLabel="Today" />
      </Screen>
    );
  }
  const all = history.find((d) => d.date === date)?.questions ?? [];
  const questions = topic ? all.filter((q) => q.topic === topic.slice(0, 120)) : all;
  const question = questions.find((q) => q.id === shown) ?? questions.find((q) => q.picked === undefined && !q.flagged);
  const score = scoreOf(questions);

  const write = async (): Promise<void> => {
    if (writing) return;
    setWriting(true);
    setProblem(null);
    // Questions missed before need no AI: they are there at once, and offline.
    const reviews = topic || all.length ? [] : dueReviews(history, date);
    if (reviews.length) await addQuestions(date, reviews);
    const topics = topic ? [{ topic: topic.slice(0, 120) }] : quizTopics(atlas.seed, atlas.states, [...maps.own, ...maps.atlas], date);
    if (!topics.length) setProblem('There is nothing to ask about yet. Start an item on your plan or tick a roadmap topic first.');
    else {
      const asked = history.flatMap((d) => d.questions).filter((q) => topics.some((t) => t.topic === q.topic)).map((q) => q.question);
      const made = await writeQuiz(relay, topics, { date, count: NEW_QUESTIONS, avoid: asked.reverse() });
      if (!made.ok) setProblem(made.message);
      else if (!(await addQuestions(date, made.questions))) setProblem('That is the most questions for one day. Come back tomorrow.');
    }
    setShown(null);
    setWriting(false);
  };

  const may = access.state === 'yes';
  const writeButton = (words: string) =>
    may ? (
      <Button variant="filled" icon="zap" aria-disabled={writing || undefined} onClick={() => void write()}>
        {writing ? 'Writing your questions…' : words}
      </Button>
    ) : access.state === 'checking' ? (
      <p role="status" className="text-meta text-ink2">Checking your account…</p>
    ) : (
      <p className="text-body">New questions are written by the assistant, which is private for now.</p>
    );

  return (
    <Screen title="Daily quiz">
      <Header title={topic ? 'Quiz: ' + topic : 'Daily quiz'} backTo="/" backLabel="Today" sub={topic ? 'Questions on one topic' : 'On what you are studying now, and what you missed before'} />
      {questions.length > 0 && (
        <div className="mt-5">
          <ProgressLine value={score.total ? score.answered / score.total : 0} label={`${score.answered} of ${score.total} answered`} />
          <p className="mt-2 text-meta text-ink2" role="status">
            {score.answered} of {score.total} answered · {score.right} right
          </p>
        </div>
      )}
      {question ? (
        <Question
          key={question.id}
          q={question}
          onPick={(i) => {
            setShown(question.id);
            void answerQuestion(date, question.id, i);
          }}
          onFlag={(on) => {
            setShown(question.id);
            void flagQuestion(date, question.id, on);
          }}
          onNext={() => setShown(null)}
        />
      ) : (
        <section className="tile mt-5 px-[18px] py-5" aria-live="polite">
          <h2 className="text-body font-semibold">
            {questions.length === 0 ? (topic ? 'Ready for a few questions?' : `Today's ${NEW_QUESTIONS} questions`) : score.total === 0 ? 'No questions left' : `Done: ${score.right} of ${score.total} right`}
          </h2>
          <p className="mb-4 mt-1 text-meta text-ink2">
            {questions.length === 0
              ? 'It takes about half a minute to write and check them.'
              : score.right < score.total
                ? 'The ones you missed come back tomorrow, then after 3, 7 and 21 days.'
                : 'Everything right. Want more?'}
          </p>
          {writeButton(questions.length === 0 ? 'Start the quiz' : 'Five more')}
          {topic && (
            <Button className="mt-3" onClick={() => setTopic(null)}>
              Go to the daily quiz
            </Button>
          )}
        </section>
      )}
      {problem && (
        <p role="alert" className="mt-3 text-meta">
          {problem}
        </p>
      )}
      <p className="mt-6 text-meta text-ink2">Questions are written by AI and checked by a second pass, and can still be wrong. Report one that is, and it leaves your score.</p>
    </Screen>
  );
}

function Question({ q, onPick, onFlag, onNext }: { q: QuizQuestion; onPick: (i: number) => void; onFlag: (on: boolean) => void; onNext: () => void }) {
  const answered = q.picked !== undefined;
  const right = q.picked === q.answer;
  return (
    <section className="tile mt-5 px-[18px] py-5" aria-labelledby="quiz-question">
      <p className="text-meta text-ink2">
        {q.topic}
        {q.reviewOf ? ' · you missed this before' : ''}
      </p>
      <h2 id="quiz-question" className="mt-1 whitespace-pre-wrap text-body font-semibold">
        {q.question}
      </h2>
      <div className="mt-4 flex flex-col gap-2.5" role="group" aria-label="Answers">
        {q.options.map((option, i) => {
          const isRight = answered && i === q.answer;
          const isWrong = answered && i === q.picked && !right;
          return (
            <button
              key={i}
              type="button"
              aria-disabled={answered || undefined}
              aria-pressed={q.picked === i}
              onClick={() => !answered && onPick(i)}
              className={'flex min-h-12 items-center gap-3 rounded-[18px] px-4 py-3 text-left text-body ' + (isRight ? 'btn-tint font-semibold' : 'well') + (answered && !isRight && !isWrong ? ' opacity-60' : '')}
            >
              <span className="grid size-6 shrink-0 place-items-center">{isRight ? <Icon name="check" size={18} /> : isWrong ? <Icon name="x" size={18} /> : <span className="text-meta font-semibold text-ink2">{'ABCD'[i]}</span>}</span>
              <span className="min-w-0">
                {option}
                {isRight && <span className="sr-only"> (the right answer)</span>}
                {isWrong && <span className="sr-only"> (your answer, wrong)</span>}
              </span>
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        {answered && (
          <div className="mt-4">
            <p className="text-body font-semibold">{right ? 'Right.' : 'Not quite.'}</p>
            <p className="mt-1 text-body">{q.why}</p>
          </div>
        )}
        {q.flagged && <p className="mt-3 text-meta text-ink2">Reported: it does not count and will not come back.</p>}
      </div>
      {(answered || q.flagged) && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="filled" onClick={onNext}>
            Next
          </Button>
          {q.refId && <Button to={'/library/' + q.refId}>Open what it is from</Button>}
          <Button icon="flag" onClick={() => onFlag(!q.flagged)}>
            {q.flagged ? 'Count it after all' : 'This question is wrong'}
          </Button>
        </div>
      )}
    </section>
  );
}
