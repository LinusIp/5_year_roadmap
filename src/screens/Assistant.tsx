import { useEffect, useReducer, useRef, useState } from 'react';
import { accountConfig } from '../account/config.ts';
import { idToken, prepareSignIn, useAccount } from '../account/session.ts';
import { Conversation } from '../assistant/agent.ts';
import type { Relay } from '../assistant/agent.ts';
import type { AssistantContext } from '../assistant/tools.ts';
import { useAtlas } from '../hooks/useAtlas.ts';
import { useQueryParam } from '../router/router.tsx';
import { today } from '../lib/dates.ts';
import { loadLibrary } from '../seed/index.ts';
import { Button } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';
import { Screen } from '../ui/Screen.tsx';
import { TextField } from '../ui/TextField.tsx';

/** The Atlas API's relay, with the signed-in account's token. */
const relay: Relay = async (body) => {
  const config = accountConfig();
  const token = await idToken();
  if (!config || !token) return { ok: false, message: 'Sign in again to use the assistant.' };
  try {
    const response = await fetch(config.api + '/v1/assistant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: string; message?: string; candidates?: never[]; usage?: { today: number; limit: number } };
    if (!response.ok) return { ok: false, message: json.error ?? json.message ?? 'The assistant could not answer (' + response.status + ').' };
    return { ok: true, candidates: json.candidates ?? [], ...(json.usage ? { usage: json.usage } : {}) };
  } catch {
    return { ok: false, message: 'No connection. Check your internet and try again.' };
  }
};

// One conversation for the visit: leaving the screen and coming back keeps it.
let conversation = new Conversation(relay);

const STARTERS = [
  'I want to become a machine learning engineer. Help me reshape the plan.',
  'I only have 3 hours on weekdays and more at weekends.',
  'I am new to programming. What should I start with?',
  'Make the plan focus on game development.',
];

/**
 * #/assistant: a chat that helps the person shape the plan and the Library to their goals. Signed-in only:
 * the conversation goes through the Atlas API to Gemini. Its suggestions arrive as previews; nothing changes
 * until Apply, and the plan edits it makes are undoable like any other.
 */
export function Assistant() {
  const account = useAccount();
  const atlas = useAtlas();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  // A first message handed over in the address (#/assistant?q=…), e.g. from the website's "Your own Atlas".
  const [handed, setHanded] = useQueryParam('q');
  const started = useRef(false);

  useEffect(() => {
    prepareSignIn();
    void loadLibrary();
  }, []);
  useEffect(() => end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }), [conversation.entries.length, busy]);

  const context = (): AssistantContext | null =>
    atlas ? { seed: atlas.seed, settings: atlas.settings, states: atlas.states, library: atlas.seed.resources, today: today() } : null;

  const send = async (text: string): Promise<void> => {
    const ctx = context();
    if (!text.trim() || busy || !ctx) return;
    setDraft('');
    setBusy(true);
    await loadLibrary();
    await conversation.send(text.trim(), context() ?? ctx, redraw);
    setBusy(false);
  };

  // Sends the handed-over message once, as soon as the person is signed in and the plan is loaded.
  useEffect(() => {
    if (!handed || started.current || account.phase !== 'signed-in' || !atlas) return;
    started.current = true;
    setHanded(null);
    if (conversation.entries.length === 0) void send(handed);
    else setDraft(handed);
  });

  if (account.phase !== 'signed-in') {
    return (
      <Screen title="Assistant">
        <Header title="Assistant" backTo="/settings" backLabel="Settings" />
        <p className="mt-6 text-body">
          {account.phase === 'off'
            ? 'The assistant is not set up in this copy of Atlas.'
            : account.phase === 'unverified'
              ? 'Verify your email first, then the assistant is yours to use.'
              : 'Sign in to talk with the assistant. It shapes Atlas into your own plan: your goals, your schedule, your courses. Your Atlas is saved to your account, on every device.'}
        </p>
        {handed && account.phase !== 'off' && <p className="tile mt-4 whitespace-pre-wrap px-4 py-3 text-body">“{handed}”<span className="mt-1 block text-meta text-ink2">Sent as your first message once you are signed in.</span></p>}
        {account.phase !== 'off' && (
          <Button className="mt-4" variant="filled" to={'/account?next=' + encodeURIComponent('/assistant' + (handed ? '?q=' + encodeURIComponent(handed) : ''))}>
            {account.phase === 'unverified' ? 'Verify your email' : 'Sign in or create an account'}
          </Button>
        )}
      </Screen>
    );
  }

  const entries = conversation.entries;
  return (
    <Screen title="Assistant">
      <Header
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
      />
      <div className="mt-6 space-y-3" aria-live="polite">
        {entries.length === 0 && (
          <div className="tile px-[18px] py-4">
            <p className="text-body">
              Hi {account.name.split(' ')[0]}! Tell me what you want these five years to lead to, what you already know, and how much time you really have. I will suggest changes to your plan and Library; you see each one first and decide.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <Button key={s} size="sm" variant="ice" onClick={() => void send(s)}>
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {entries.map((entry, n) => {
          if (entry.kind === 'person') {
            return (
              <p key={n} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-[18px] bg-[var(--x0)] px-4 py-2.5 text-body text-white">
                {entry.text}
              </p>
            );
          }
          if (entry.kind === 'assistant') {
            return (
              <p key={n} className="tile max-w-[90%] whitespace-pre-wrap px-4 py-2.5 text-body">
                {entry.text}
              </p>
            );
          }
          if (entry.kind === 'error') {
            return (
              <p key={n} role="alert" className="text-meta text-ink">
                {entry.text}
              </p>
            );
          }
          const { proposal, state, id } = entry;
          return (
            <section key={n} aria-label="Suggested changes" className="tile px-[18px] py-4">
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
          <p role="status" className="text-meta text-ink2">
            Thinking…
          </p>
        )}
        {problem && (
          <p role="alert" className="text-meta text-ink">
            {problem}
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className="mt-4 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <TextField
          className="flex-1"
          label="Message"
          value={draft}
          onChange={setDraft}
          multiline
          rows={2}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
        />
        <Button type="submit" variant="filled" aria-disabled={busy || !draft.trim() || !atlas || undefined}>
          Send
        </Button>
      </form>
      <p className="mt-2 text-meta text-ink2">The assistant uses Google&apos;s Gemini. Your messages and a summary of your plan are sent to it; nothing changes until you tap Apply.</p>
    </Screen>
  );
}
