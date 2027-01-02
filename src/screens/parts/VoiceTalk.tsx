import { useEffect, useRef, useState } from 'react';
import { Talk } from '../../assistant/voice.ts';
import type { TalkState } from '../../assistant/voice.ts';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';

const SAYS: Record<TalkState, string> = {
  starting: 'Opening the microphone…',
  listening: 'Listening. Just talk.',
  hearing: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Tap the circle to interrupt',
  muted: 'Microphone off',
  ended: 'Ended',
};

/**
 * The voice conversation: a full-screen circle that moves with the voice. It listens, answers aloud and listens
 * again; everything said is in the chat underneath afterwards.
 */
export function VoiceTalk({ ask, onClose }: { ask: (said: string) => Promise<string>; onClose: (problem: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const circle = useRef<HTMLButtonElement>(null);
  const talk = useRef<Talk | null>(null);
  const [state, setState] = useState<TalkState>('starting');
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<{ you?: string; atlas?: string }>({});
  const latest = useRef({ ask, onClose });
  latest.current = { ask, onClose };

  useEffect(() => {
    ref.current?.showModal();
    let trouble: string | null = null;
    let here = true;
    const t = new Talk({
      onState: (s) => {
        setState(s);
        if (s === 'ended' && here) latest.current.onClose(trouble);
      },
      onLevel: (level) => circle.current?.style.setProperty('--level', level.toFixed(3)),
      onProblem: (message) => {
        trouble = message;
        setProblem(message);
      },
      ask: async (words) => {
        setSaid({ you: words });
        const answer = await latest.current.ask(words);
        setSaid({ you: words, atlas: answer });
        return answer;
      },
    });
    talk.current = t;
    void t.start();
    // A call in the pocket: the microphone does not stay open behind another app.
    const hide = (): void => {
      if (document.hidden) t.end();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      here = false;
      t.end();
    };
  }, []);

  const muted = state === 'muted';
  return (
    <dialog
      ref={ref}
      aria-label="Voice conversation"
      onCancel={(e) => {
        e.preventDefault();
        talk.current?.end();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-[var(--bg)] text-ink"
    >
      <div className="mx-auto flex h-full max-w-[520px] flex-col items-center justify-between gap-6 px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(3rem+env(safe-area-inset-top))]">
        <div className="w-full text-center" aria-live="polite">
          <p className="text-lead font-semibold">{SAYS[state]}</p>
          {problem && (
            <p role="alert" className="mt-2 text-body">
              {problem}
            </p>
          )}
        </div>
        <button
          ref={circle}
          type="button"
          data-state={state}
          aria-label={state === 'speaking' ? 'Interrupt' : SAYS[state]}
          aria-disabled={state !== 'speaking' || undefined}
          onClick={() => talk.current?.interrupt()}
          className="voice-orb"
        />
        <div className="max-h-[30dvh] w-full overflow-y-auto text-center">
          {said.you && <p className="text-meta text-ink2">{said.you}</p>}
          {said.atlas && <p className="mt-2 whitespace-pre-wrap text-body">{said.atlas}</p>}
        </div>
        <div className="flex w-full max-w-sm flex-wrap justify-center gap-3">
          <Button className="flex-1" onClick={() => talk.current?.mute(!muted)} aria-pressed={muted}>
            <Icon name={muted ? 'micOff' : 'mic'} size={18} />
            {muted ? 'Turn microphone on' : 'Mute'}
          </Button>
          <Button className="flex-1" variant="filled" onClick={() => talk.current?.end()}>
            End
          </Button>
        </div>
      </div>
    </dialog>
  );
}
