import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { prepareSignIn, restoring, useAccount } from '../account/session.ts';
import { Conversation } from '../assistant/agent.ts';
import { ACCEPT, MAX_FILES, readAttachment } from '../assistant/attachments.ts';
import type { Attachment } from '../assistant/attachments.ts';
import { relay, useAssistantAccess } from '../assistant/relay.ts';
import { dictate, voiceSupported } from '../assistant/voice.ts';
import type { Dictation } from '../assistant/voice.ts';
import type { AssistantContext } from '../assistant/tools.ts';
import { useAtlas } from '../hooks/useAtlas.ts';
import { useQueryParam } from '../router/router.tsx';
import { today } from '../lib/dates.ts';
import { loadLibrary, peekLibrary } from '../seed/index.ts';
import { Button } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { topicsOfMap } from '../seed/maps.ts';
import { VoiceTalk } from './parts/VoiceTalk.tsx';

// One conversation for the visit: leaving the screen and coming back keeps it.
let conversation = new Conversation(relay);

const STARTERS = [
  'What should I do next today?',
  'How am I doing this week?',
  'Build my plan for the next two years. Ask me what you need to know.',
  'Make me a roadmap for a field I name, topic by topic.',
];

/** The docked tab bar's height, as --tab-bar in src/index.css gives it. */
const TAB_BAR = 'calc(60px + env(safe-area-inset-bottom))';

/** How much of the window the on-screen keyboard covers, in px: 0 while it is away. Pinch-zoom does not count. */
function useKeyboard(): number {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const measure = (): void => {
      const hidden = Math.abs(view.scale - 1) < 0.01 ? window.innerHeight - view.height - view.offsetTop : 0;
      setCovered(hidden > 100 ? Math.round(hidden) : 0);
    };
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  }, []);
  return covered;
}

/**
 * #/assistant: a chat that runs Atlas with the person: it builds plans and roadmaps (as previews, until Apply), logs
 * time, opens screens, and remembers what is useful about them. It can be typed to, sent files, or talked with.
 * Private for now: the API answers only its owner's account, and everyone else sees that it is.
 */
export function Assistant() {
  const account = useAccount();
  const access = useAssistantAccess();
  const atlas = useAtlas();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const composer = useRef<HTMLFormElement>(null);
  const keyboard = useKeyboard();
  /** Following the newest message: from each new one until the person scrolls by hand. */
  const following = useRef(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [reading, setReading] = useState(0);
  const [dictation, setDictation] = useState<Dictation | 'opening' | 'writing' | null>(null);
  const [talking, setTalking] = useState(false);
  // A first message handed over in the address (#/assistant?q=…), e.g. from the website's "Your own Atlas".
  const [handed, setHanded] = useQueryParam('q');
  const started = useRef(false);

  useEffect(() => {
    prepareSignIn();
    void loadLibrary();
  }, []);
  // While the message box is out, --tab-bar counts it in (or the keyboard under it): the page keeps that much room
  // under the last message, and the notices, the undo toast and the docked Focus player sit above the box.
  const ready = access.state === 'yes';
  useLayoutEffect(() => {
    const el = composer.current;
    if (!ready || !el) return undefined;
    const root = document.documentElement;
    const measure = (): void => {
      // A box that grows (a longer message, a file) pushes the end of the conversation up with it.
      const atEnd = following.current || (window.scrollY > 0 && window.scrollY + window.innerHeight >= root.scrollHeight - 8);
      root.style.setProperty('--tab-bar', `calc(${keyboard ? keyboard + 'px' : TAB_BAR} + ${el.offsetHeight}px)`);
      if (atEnd) window.scrollTo(0, root.scrollHeight);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    const letGo = (): void => void (following.current = false);
    window.addEventListener('wheel', letGo, { passive: true });
    window.addEventListener('touchmove', letGo, { passive: true });
    return () => {
      watch.disconnect();
      window.removeEventListener('wheel', letGo);
      window.removeEventListener('touchmove', letGo);
      root.style.removeProperty('--tab-bar');
    };
  }, [ready, keyboard]);
  // Keeps the newest message in view, also when the keyboard opens. The first render has nothing to follow.
  useEffect(() => {
    if (conversation.entries.length === 0) return;
    following.current = true;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [conversation.entries.length, busy, keyboard]);

  // The whole Library, its long tail included: read when each message is sent, not from this render, since the tail
  // usually arrives after the chat opens.
  const fullLibrary = (resources: AssistantContext['library']): AssistantContext['library'] => {
    const tail = peekLibrary();
    if (!tail) return resources;
    const seen = new Set(resources.map((r) => r.id));
    return [...resources, ...tail.filter((r) => !seen.has(r.id))];
  };
  const context = (): AssistantContext | null =>
    atlas ? { seed: atlas.seed, settings: atlas.settings, states: atlas.states, library: fullLibrary(atlas.seed.resources), today: today() } : null;

  /** Sends a message; returns the assistant's words, for the voice conversation. */
  const send = async (text: string, options: { spoken?: boolean } = {}): Promise<string> => {
    const ctx = context();
    if ((!text.trim() && files.length === 0) || busy || reading > 0 || !ctx) return '';
    const attached = files;
    setDraft('');
    setFiles([]);
    if (box.current) box.current.style.height = '';
    setBusy(true);
    setProblem(null);
    const from = conversation.entries.length;
    try {
      await loadLibrary();
      await conversation.send(text.trim(), context() ?? ctx, redraw, { files: attached, ...(options.spoken ? { spoken: true } : {}) });
    } finally {
      setBusy(false);
    }
    return conversation.entries.slice(from).flatMap((e) => (e.kind === 'assistant' || e.kind === 'error' ? [e.text] : [])).join('\n');
  };

  const attach = async (chosen: File[]): Promise<void> => {
    if (!chosen.length) return;
    const room = MAX_FILES - files.length;
    setProblem(chosen.length > room ? `Up to ${MAX_FILES} files go with one message.` : null);
    const taken = chosen.slice(0, room);
    setReading((n) => n + taken.length);
    for (const file of taken) {
      const read = await readAttachment(file);
      if (typeof read === 'string') setProblem(read);
      else setFiles((now) => [...now, read]);
      setReading((n) => n - 1);
    }
  };

  const dictating = dictation !== null && typeof dictation === 'object';
  const speakInstead = async (): Promise<void> => {
    setProblem(null);
    if (dictation !== null && typeof dictation === 'object') {
      setDictation('writing');
      const heard = await dictation.finish();
      setDictation(null);
      if (!heard.ok) setProblem(heard.message);
      else if (heard.text) setDraft((d) => (d.trim() ? d.trimEnd() + ' ' : '') + heard.text);
      box.current?.focus();
      return;
    }
    if (dictation !== null) return;
    setDictation('opening');
    const started = await dictate();
    if (typeof started === 'string') {
      setProblem(started);
      setDictation(null);
    } else setDictation(started);
  };
  // Leaving the screen closes the microphone.
  const open = useRef<Dictation | null>(null);
  open.current = dictation !== null && typeof dictation === 'object' ? dictation : null;
  useEffect(() => () => open.current?.cancel(), []);

  // Sends the handed-over message once the plan is loaded (and a returning account has signed back in).
  useEffect(() => {
    if (!handed || started.current || account.phase === 'off' || account.phase === 'loading' || restoring() || !atlas || access.state !== 'yes') return;
    started.current = true;
    setHanded(null);
    if (conversation.entries.length === 0) void send(handed);
    else setDraft(handed);
  });

  if (access.state !== 'yes') {
    const waiting = account.phase !== 'off' && (access.state === 'checking' || restoring());
    return (
      <Screen title="Assistant">
        <Header title="Assistant" backTo="/settings" backLabel="Settings" />
        {waiting ? (
          <p role="status" className="mt-6 text-body text-ink2">
            Checking your account…
          </p>
        ) : (
          <section className="tile mt-4 p-5">
            {account.phase === 'off' ? (
              <p className="text-body">The assistant is not set up in this copy of Atlas.</p>
            ) : account.phase === 'signed-in' ? (
              <p className="text-body">The assistant is private for now: only its owner&apos;s account can use it. Everything else in Atlas is yours to use.</p>
            ) : (
              <>
                <p className="text-body">The assistant is private for now. If it is yours, sign in to use it.</p>
                <Button className="mt-4 w-full" size="lg" variant="filled" to={'/account?next=' + encodeURIComponent('/assistant')}>
                  Sign in
                </Button>
              </>
            )}
          </section>
        )}
      </Screen>
    );
  }

  const entries = conversation.entries;
  const voice = access.voice === true && voiceSupported();
  const runsOn = access.provider === 'openrouter' ? 'Runs on DeepSeek through OpenRouter' : "Runs on Google's Gemini";
  const last = entries.at(-1);
  const lastSaid = entries.findLast((e) => e.kind === 'person');
  const canSend = !busy && reading === 0 && Boolean(atlas) && (Boolean(draft.trim()) || files.length > 0);
  return (
    <Screen title="Assistant">
      <Header
        title="Assistant"
        backTo="/settings"
        backLabel="Settings"
        sub={entries.length === 0 ? 'Runs Atlas with you' : undefined}
        actions={
          <>
            <Button variant="icon" icon="brain" label="What it remembers about you" to="/memory" />
            {entries.length > 0 && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  conversation = new Conversation(relay);
                  setProblem(null);
                  redraw();
                }}
              >
                <span>
                  New<span className="max-[379px]:sr-only"> chat</span>
                </span>
              </Button>
            )}
          </>
        }
      />
      {/* One line; everything that leaves the device is behind Details. */}
      <div className="mt-2 flex items-center justify-between gap-1 pl-1">
        <p className="min-w-0 text-meta text-ink2">{runsOn}</p>
        <button type="button" aria-haspopup="dialog" aria-label="Details about privacy" onClick={() => setDetails(true)} className="-mr-2 min-h-11 shrink-0 rounded-knob px-2 text-meta font-semibold text-[var(--x0)]">
          Details
        </button>
      </div>
      <div className="mt-2 flex flex-col gap-3" aria-live="polite">
        <Bot>
          Hi{account.phase === 'signed-in' ? ' ' + account.name.split(' ')[0] : ''}! I can plan your studies, draw roadmaps, log your time, find resources and work the rest of Atlas for you. Type, attach a file{voice ? ', or talk to me' : ''}.
        </Bot>
        {entries.length === 0 && (
          <div className="ml-11 flex flex-col items-start gap-3" role="group" aria-label="Quick replies">
            {STARTERS.map((s) => (
              <button key={s} type="button" onClick={() => void send(s)} className="press knob min-h-11 px-4 py-2.5 text-left text-meta font-semibold text-[var(--x0)]">
                {s}
              </button>
            ))}
          </div>
        )}
        {entries.map((entry, n) => {
          if (entry.kind === 'person') {
            return (
              <p key={n} className="chat-in ml-auto max-w-[82%] whitespace-pre-wrap rounded-tile rounded-br-check bg-[var(--l0)] px-4 py-2.5 text-body" style={{ color: 'var(--on-lane)' }}>
                {entry.text}
                {entry.files?.map((name) => (
                  <span key={name} className={'flex items-center gap-1.5 text-meta' + (entry.text ? ' mt-1' : '')}>
                    <Icon name="attach" size={14} />
                    {name}
                  </span>
                ))}
              </p>
            );
          }
          if (entry.kind === 'assistant') return <Bot key={n}>{entry.text}</Bot>;
          if (entry.kind === 'activity') {
            return (
              <p key={n} className="chat-in ml-11 flex items-center gap-1.5 text-meta text-ink2">
                <Icon name={entry.undone ? 'undo' : 'check'} size={14} />
                <span className={entry.undone ? 'line-through' : undefined}>{entry.text}</span>
                {entry.undo && !entry.undone && (
                  <button
                    type="button"
                    aria-label={'Undo: ' + entry.text}
                    onClick={() => void conversation.undo(entry).then(redraw)}
                    className="min-h-11 shrink-0 px-2 font-semibold text-[var(--x0)]"
                  >
                    Undo
                  </button>
                )}
              </p>
            );
          }
          if (entry.kind === 'error') {
            return (
              <div key={n} role="alert" className="tile chat-in ml-11 p-4">
                <p className="text-body">{entry.text}</p>
                {/* The words can go out again as they were; files have to be attached again. */}
                {entry === last && !busy && lastSaid && !lastSaid.files && (
                  <Button className="mt-3" size="sm" icon="refresh" onClick={() => void send(lastSaid.text)}>
                    Send it again
                  </Button>
                )}
              </div>
            );
          }
          if (entry.kind === 'roadmap') {
            return (
              <section key={n} aria-label="Your roadmap" className="tile chat-in p-5">
                <h2 className="section-label mb-1">Your roadmap</h2>
                <p className="text-body font-semibold">{entry.map.title}</p>
                <p className="mt-1 text-meta">{entry.map.summary}</p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-meta">
                  {entry.map.sections.map((section) => (
                    <li key={section.id}>
                      <strong>{section.title}</strong>: {section.topics.map((t) => t.title).join(', ')}
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-meta text-ink2">
                  {topicsOfMap(entry.map).length} topics, {new Set(topicsOfMap(entry.map).flatMap((t) => t.resources)).size} resources
                </p>
                {entry.state === 'open' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="filled" onClick={() => void conversation.keepRoadmap(entry.id).then(redraw)}>
                      Apply
                    </Button>
                    <Button
                      onClick={() => {
                        conversation.dismiss(entry.id);
                        redraw();
                      }}
                    >
                      Not now
                    </Button>
                  </div>
                )}
                {entry.mapId && (
                  <Button className="mt-3" variant="filled" to={'/maps/' + entry.mapId}>
                    Open the roadmap
                  </Button>
                )}
                {entry.state === 'dismissed' && <p className="mt-3 text-meta text-ink2">Not kept.</p>}
              </section>
            );
          }
          const { proposal, state, id } = entry;
          return (
            <section key={n} aria-label="Suggested changes" className="tile chat-in p-5">
              <h2 className="section-label mb-1">Suggested changes</h2>
              <p className="text-body font-semibold">{proposal.summary}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-meta">
                {proposal.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {state === 'open' ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="filled"
                    onClick={() =>
                      void conversation.apply(id).then((m) => {
                        setProblem(m);
                        redraw();
                      })
                    }
                  >
                    Apply
                  </Button>
                  <Button
                    onClick={() => {
                      conversation.dismiss(id);
                      redraw();
                    }}
                  >
                    Not now
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-meta text-ink2">{state === 'applied' ? 'Applied. Undo it from Plan › Edit plan › Recent edits.' : 'Not applied.'}</p>
              )}
            </section>
          );
        })}
        {busy && (
          <Bot typing>
            <span className="sr-only">Atlas is typing</span>
          </Bot>
        )}
      </div>
      <form
        ref={composer}
        // Docked above the tab bar, or above the keyboard while it is up; the conversation scrolls behind it.
        className="fixed inset-x-0 z-10 bg-[var(--bg)] pb-3 pt-2 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-gradient-to-t before:from-[var(--bg)] before:to-transparent"
        style={{ bottom: keyboard ? keyboard : TAB_BAR }}
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void attach([...e.dataTransfer.files]);
        }}
      >
        <div className="mx-auto max-w-[640px] px-5">
          {problem && (
            <p role="alert" className="mb-2 px-1 text-meta text-ink">
              {problem}
            </p>
          )}
          {(dictating || dictation === 'writing') && (
            <p role="status" className="mb-2 px-1 text-meta text-ink2">
              {dictating ? 'Listening. Tap the square when you are done.' : 'Writing it down…'}
            </p>
          )}
          {(files.length > 0 || reading > 0) && (
            <ul aria-label="Attached files" className="mb-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto p-0.5">
              {files.map((file, i) => (
                <li key={file.name + i} className="flex min-h-11 max-w-full items-center gap-1.5 rounded-pill border border-[var(--rule)] bg-[var(--card)] pl-3.5 text-meta">
                  <Icon name={file.images.length ? 'image' : 'doc'} size={14} />
                  <span className="truncate">{file.name}</span>
                  {file.cut && <span className="shrink-0 text-ink2">first part</span>}
                  <button type="button" aria-label={'Remove ' + file.name} onClick={() => setFiles((now) => now.filter((_, k) => k !== i))} className="grid size-11 shrink-0 place-items-center">
                    <Icon name="x" size={14} />
                  </button>
                </li>
              ))}
              {reading > 0 && (
                <li role="status" className="flex min-h-11 items-center text-meta text-ink2">
                  Reading {reading === 1 ? 'the file' : reading + ' files'}…
                </li>
              )}
            </ul>
          )}
          <div className="flex items-end gap-2">
            <div className="well flex min-w-0 flex-1 items-end border border-[var(--outline)] focus-within:outline-2 focus-within:outline-[var(--x0)]">
              <input
                ref={picker}
                type="file"
                multiple
                accept={ACCEPT}
                aria-label="Choose files to attach"
                className="hidden"
                onChange={(e) => {
                  void attach([...(e.target.files ?? [])]);
                  e.target.value = '';
                }}
              />
              <button type="button" aria-label="Attach files" title="Attach files" onClick={() => picker.current?.click()} className="grid h-[46px] w-11 shrink-0 place-items-center rounded-knob text-[var(--x0)]">
                <Icon name="attach" size={20} />
              </button>
              <label htmlFor="assistant-message" className="sr-only">
                Message Atlas
              </label>
              <textarea
                id="assistant-message"
                ref={box}
                rows={1}
                value={draft}
                placeholder={dictating ? 'Listening…' : 'Message Atlas…'}
                onChange={(e) => {
                  setDraft(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px';
                }}
                onPaste={(e) => {
                  const pasted = [...e.clipboardData.files];
                  if (!pasted.length) return;
                  e.preventDefault();
                  void attach(pasted);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                className="min-h-[46px] min-w-0 flex-1 resize-none bg-transparent px-1 py-[10.5px] text-body text-ink outline-none placeholder:text-ink2"
              />
              {voice && (
                <button
                  type="button"
                  aria-label={dictating ? 'Stop and write it down' : 'Speak instead of typing'}
                  title={dictating ? 'Stop and write it down' : 'Speak instead of typing'}
                  aria-pressed={dictating}
                  aria-disabled={dictation === 'opening' || dictation === 'writing' || undefined}
                  onClick={() => void speakInstead()}
                  className={'grid h-[46px] w-11 shrink-0 place-items-center rounded-knob ' + (dictating ? 'bg-[var(--l0)] text-[var(--on-lane)]' : 'text-[var(--x0)]')}
                >
                  <Icon name={dictating ? 'stop' : 'mic'} size={20} />
                </button>
              )}
            </div>
            {voice && !draft.trim() && files.length === 0 && dictation === null ? (
              <button
                type="button"
                aria-label="Start a voice conversation"
                title="Start a voice conversation"
                aria-disabled={busy || !atlas || undefined}
                onClick={() => {
                  if (busy || !atlas) return;
                  setProblem(null);
                  setTalking(true);
                }}
                className="press btn-fill grid size-12 shrink-0 place-items-center rounded-knob aria-disabled:opacity-50"
              >
                <Icon name="voice" size={20} />
              </button>
            ) : (
              <button type="submit" aria-label="Send" aria-disabled={!canSend || undefined} className="press btn-fill grid size-12 shrink-0 place-items-center rounded-knob aria-disabled:opacity-50">
                <Icon name="arrowUp" size={20} />
              </button>
            )}
          </div>
        </div>
      </form>
      <Sheet open={details} title="What each message sends" onClose={() => setDetails(false)}>
        <p className="text-body">{access.provider === 'openrouter' ? 'Runs on DeepSeek through OpenRouter, asking only for providers that keep nothing and train on nothing.' : "Runs on Google's Gemini."}</p>
        <p className="text-body">Each message sends your words, attached text and pictures, its memory of you and a summary of your plan.</p>
        <p className="text-body">Plans and roadmaps change only when you tap Apply.</p>
      </Sheet>
      {talking && (
        <VoiceTalk
          ask={(words) => send(words, { spoken: true })}
          onClose={(message) => {
            setTalking(false);
            setProblem(message);
          }}
        />
      )}
    </Screen>
  );
}

/** One of Atlas's messages: its icon, then the bubble; `typing` draws the three dots. */
function Bot({ children, typing }: { children: ReactNode; typing?: boolean }) {
  return (
    <div className="chat-in flex max-w-[88%] items-end gap-2">
      <img src="brand/atlas-icon-light-192.png" alt="" width={36} height={36} className="size-9 shrink-0 rounded-box" />
      <div className={'tile rounded-tile rounded-bl-check px-4 py-2.5 text-body ' + (typing ? 'flex gap-1 py-3.5' : 'whitespace-pre-wrap')}>
        {typing && (
          <>
            <span className="typing-dot" />
            <span className="typing-dot [animation-delay:.15s]" />
            <span className="typing-dot [animation-delay:.3s]" />
          </>
        )}
        {children}
      </div>
    </div>
  );
}
