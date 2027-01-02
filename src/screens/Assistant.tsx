import { useEffect, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { accountConfig } from '../account/config.ts';
import { ensureGuest, idToken, prepareSignIn, restoring, useAccount } from '../account/session.ts';
import { Conversation } from '../assistant/agent.ts';
import type { Relay } from '../assistant/agent.ts';
import type { AssistantContext } from '../assistant/tools.ts';
import { useAtlas } from '../hooks/useAtlas.ts';
import { useQueryParam } from '../router/router.tsx';
import { embedded } from '../lib/embed.ts';
import { today } from '../lib/dates.ts';
import { loadLibrary, peekLibrary } from '../seed/index.ts';
import { Button } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Icon } from '../ui/Icon.tsx';

/** The Atlas API's relay, with the signed-in account's token. */
const relay: Relay = async (body) => {
  const config = accountConfig();
  const token = await idToken();
  if (!config || !token) return { ok: false, message: 'Could not start a chat session. Check your connection and try again.' };
  try {
    const response = await fetch(config.api + '/v1/assistant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string; message?: string; candidates?: never[]; usage?: { today: number; limit: number } };
    if (!response.ok) return { ok: false, message: json.error ?? json.message ?? 'The assistant could not answer (' + response.status + ').', passing: response.status >= 502 };
    return { ok: true, candidates: json.candidates ?? [], ...(json.usage ? { usage: json.usage } : {}) };
  } catch {
    return { ok: false, message: 'No connection. Check your internet and try again.' };
  }
};

// One conversation for the visit: leaving the screen and coming back keeps it.
let conversation = new Conversation(relay);

const STARTERS = [
  'I am a first-year medical student. Build my plan for anatomy, physiology and biochemistry.',
  'I study mechanical engineering. Plan my next two years.',
  'I want to become a machine learning engineer in three years.',
  'I am new to programming and have 3 hours on weekdays. Where do I start?',
];

/**
 * #/assistant: a chat that shapes the plan and the Library to the person's goals, through the Atlas API to Gemini.
 * Anyone can start: without an account the chat runs as a guest (Firebase anonymous sign-in), and once a plan is
 * applied it suggests signing in to keep it. Suggestions arrive as previews; nothing changes until Apply, and the
 * plan edits it makes are undoable like any other. Inside the website (an iframe) it draws only the chat.
 */
export function Assistant() {
  const account = useAccount();
  const atlas = useAtlas();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // A first message handed over in the address (#/assistant?q=…), e.g. from the website's "Your own Atlas".
  const [handed, setHanded] = useQueryParam('q');
  const started = useRef(false);

  useEffect(() => {
    prepareSignIn();
    void loadLibrary();
  }, []);
  // Keeps the newest message in view by scrolling this window only. scrollIntoView would also scroll every page this
  // one is embedded in (the website's "Build your own Atlas"), pulling a visitor down the site as the chat loads. The
  // first render has nothing to follow, so it does not scroll at all.
  useEffect(() => {
    const el = end.current;
    if (!el || conversation.entries.length === 0) return;
    const target = el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
    if (target > window.scrollY) window.scrollTo({ top: target, behavior: 'smooth' });
  }, [conversation.entries.length, busy]);

  const signedIn = account.phase === 'signed-in';
  // The whole Library, its long tail included: read when each message is sent, not from this render, since the tail
  // usually arrives after the chat opens.
  const fullLibrary = (resources: AssistantContext['library']): AssistantContext['library'] => {
    const tail = peekLibrary();
    if (!tail) return resources;
    const seen = new Set(resources.map((r) => r.id));
    return [...resources, ...tail.filter((r) => !seen.has(r.id))];
  };
  const context = (): AssistantContext | null =>
    atlas ? { seed: atlas.seed, settings: atlas.settings, states: atlas.states, library: fullLibrary(atlas.seed.resources), today: today(), guest: !signedIn } : null;

  const send = async (text: string): Promise<void> => {
    const ctx = context();
    if (!text.trim() || busy || !ctx) return;
    setDraft('');
    if (box.current) box.current.style.height = '';
    setBusy(true);
    setProblem(null);
    // No account yet: a guest session, made on the first message, so anyone can start talking at once.
    if (!signedIn) {
      const failed = await ensureGuest();
      if (failed) {
        setProblem(failed);
        setDraft(text);
        setBusy(false);
        return;
      }
    }
    await loadLibrary();
    await conversation.send(text.trim(), context() ?? ctx, redraw);
    setBusy(false);
  };

  // Sends the handed-over message once the plan is loaded (and a returning account has signed back in).
  useEffect(() => {
    if (!handed || started.current || account.phase === 'off' || account.phase === 'loading' || restoring() || !atlas) return;
    started.current = true;
    setHanded(null);
    if (conversation.entries.length === 0) void send(handed);
    else setDraft(handed);
  });

  if (account.phase === 'off') {
    return (
      <Screen title="Assistant">
        {!embedded() && <Header title="Assistant" backTo="/settings" backLabel="Settings" />}
        <p className="mt-6 text-body">The assistant is not set up in this copy of Atlas.</p>
      </Screen>
    );
  }

  const keepIt = !signedIn && conversation.entries.some((e) => e.kind === 'proposal' && e.state === 'applied');
  const entries = conversation.entries;
  const inPage = embedded();
  return (
    <Screen title="Assistant">
      {!inPage && <Header
        title="Assistant"
        backTo="/settings"
        backLabel="Settings"
        sub={conversation.usage ? `${conversation.usage.limit - conversation.usage.today} messages left today` : 'Shape the plan around your goals'}
        actions={
          entries.length > 0 ? (
            <Button
              size="sm"
              onClick={() => {
                conversation = new Conversation(relay);
                setProblem(null);
                redraw();
              }}
            >
              New chat
            </Button>
          ) : undefined
        }
      />}
      <div className={(inPage ? 'mt-3' : 'mt-6') + ' flex flex-col gap-2.5 pb-4'} aria-live="polite">
        <Bot>
          Hi{account.phase === 'signed-in' ? ' ' + account.name.split(' ')[0] : ''}! I&apos;m Atlas 👋 I build five-year learning plans. What do you want to become? Tell me what you already know and how much time you have each day, and I&apos;ll build your plan.
        </Bot>
        {entries.length === 0 && (
          <div className="ml-11 flex flex-wrap gap-2" aria-label="Quick replies">
            {STARTERS.map((s) => (
              <button key={s} type="button" onClick={() => void send(s)} className="min-h-[40px] rounded-pill border border-[var(--x0)]/30 px-3.5 py-1.5 text-left text-meta font-semibold text-[var(--x0)]">
                {s}
              </button>
            ))}
          </div>
        )}
        {entries.map((entry, n) => {
          if (entry.kind === 'person') {
            return (
              <p key={n} className="chat-in ml-auto max-w-[82%] whitespace-pre-wrap rounded-[20px] rounded-br-[6px] bg-[var(--x0)] px-4 py-2.5 text-body" style={{ color: 'var(--on-lane)' }}>
                {entry.text}
              </p>
            );
          }
          if (entry.kind === 'assistant') return <Bot key={n}>{entry.text}</Bot>;
          if (entry.kind === 'activity') {
            return (
              <p key={n} className="chat-in ml-11 flex items-center gap-1.5 text-meta text-ink2">
                <Icon name="check" size={14} />
                {entry.text}
              </p>
            );
          }
          if (entry.kind === 'error') {
            return (
              <p key={n} role="alert" className="ml-11 text-meta text-ink">
                {entry.text}
              </p>
            );
          }
          const { proposal, state, id } = entry;
          return (
            <section key={n} aria-label="Suggested changes" className="tile chat-in ml-11 px-[18px] py-4">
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
        {keepIt && !busy && (
          <section aria-label="Keep your Atlas" className="tile chat-in ml-11 px-[18px] py-4">
            <h2 className="section-label mb-1">Keep your Atlas</h2>
            <p className="text-body">Your plan is saved in this browser. Sign in or create a free account to keep it safe and have it on every device.</p>
            <Button className="mt-3" variant="filled" to={'/account?next=' + encodeURIComponent('/assistant')}>
              Sign in to keep my plan
            </Button>
          </section>
        )}
        {busy && (
          <Bot typing>
            <span className="sr-only">Atlas is typing</span>
          </Bot>
        )}
        {problem && (
          <p role="alert" className="ml-11 text-meta text-ink">
            {problem}
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className={(inPage ? 'sticky bottom-2' : 'sticky bottom-[calc(6rem+env(safe-area-inset-bottom))]') + ' z-10 -mx-1 mt-2 flex items-end gap-2 rounded-[26px] bg-[var(--bg)] p-1'}
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <label htmlFor="assistant-message" className="sr-only">
          Message Atlas
        </label>
        <textarea
          id="assistant-message"
          ref={box}
          rows={1}
          value={draft}
          placeholder="Message Atlas…"
          onChange={(e) => {
            setDraft(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px';
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
          className="well min-h-[48px] flex-1 resize-none rounded-[24px] px-4 py-3 text-body text-ink outline-none placeholder:text-ink2 focus-visible:outline-2 focus-visible:outline-[var(--x0)]"
        />
        <button
          type="submit"
          aria-label="Send"
          aria-disabled={busy || !draft.trim() || !atlas || undefined}
          className="grid size-12 shrink-0 place-items-center rounded-full bg-[var(--x0)] text-white aria-disabled:opacity-50"
        >
          <Icon name="arrowUp" size={20} />
        </button>
      </form>
      <p className="mt-2 text-meta text-ink2">Atlas uses Google&apos;s Gemini. Your messages and a summary of your plan are sent to it; nothing changes until you tap Apply.</p>
    </Screen>
  );
}

/** One of Atlas's messages: its icon, then the bubble; `typing` draws the three dots. */
function Bot({ children, typing }: { children: ReactNode; typing?: boolean }) {
  return (
    <div className="chat-in flex max-w-[88%] items-end gap-2">
      <img src="brand/atlas-icon-light-192.png" alt="" width={36} height={36} className="size-9 shrink-0 rounded-[11px]" />
      <div className={'tile rounded-[20px] rounded-bl-[6px] px-4 py-2.5 text-body ' + (typing ? 'flex gap-1 py-3.5' : 'whitespace-pre-wrap')}>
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
