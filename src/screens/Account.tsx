import { useAssistantAccess } from '../assistant/relay.ts';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { accountsEnabled } from '../account/config.ts';
import { checkVerified, createAccount, deleteAccount, prepareSignIn, resendVerification, resetPassword, signInWithEmail, signInWithGoogle, signOut, startAccountSync, useAccount } from '../account/session.ts';
import { navigate, useQueryParam } from '../router/router.tsx';
import { syncEngine } from '../sync/engine.ts';
import { statusText, useSyncView } from '../sync/status.ts';
import { Button } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';
import { Row, RowList } from '../ui/Row.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Card, Field, Section } from './settings/shared.tsx';
import { useFocusInvalid } from '../hooks/useFocusInvalid.ts';

type Mode = 'sign-in' | 'create' | 'forgot';

const isEmail = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/**
 * #/account: sign in or create an Atlas account, verify the email, reset a password, and, signed in, the account
 * itself: Account Sync's state, the assistant, signing out and deleting the account.
 */
export function Account() {
  const account = useAccount();
  // Where to go once signed in, e.g. back to the assistant with the message the person started with.
  const [next] = useQueryParam('next');
  useEffect(() => {
    if (accountsEnabled()) prepareSignIn();
  }, []);
  useEffect(() => {
    if (account.phase === 'signed-in' && next && next.startsWith('/') && !next.startsWith('//')) navigate(next, { replace: true });
  }, [account.phase, next]);

  return (
    <Screen title="Account">
      <Header title="Account" backTo="/settings" backLabel="Settings" sub="Your plan on every device" />
      {account.phase === 'off' && (
        <Card className="mt-5">
          <p className="text-body">Accounts are not set up in this copy of Atlas. Everything still works in this browser, and GitHub Sync can keep a copy of it.</p>
          <Button variant="filled" className="mt-4" to="/settings?section=sync">
            Set up GitHub Sync
          </Button>
        </Card>
      )}
      {account.phase === 'loading' && <p className="mt-6 px-1 text-meta text-ink2" role="status">Loading sign-in…</p>}
      {(account.phase === 'signed-out' || account.phase === 'guest') && <SignIn />}
      {account.phase === 'unverified' && <Verify email={account.email} />}
      {account.phase === 'signed-in' && <SignedIn name={account.name} email={account.email} />}
    </Screen>
  );
}

function Message({ text, alert }: { text: string | null; alert?: boolean }) {
  if (!text) return null;
  return (
    <p role={alert ? 'alert' : 'status'} className="mt-3 text-meta text-ink">
      {text}
    </p>
  );
}

function SignIn() {
  const [mode, setMode] = useState<Mode>('sign-in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [badEmail, setBadEmail] = useState<{ text: string } | null>(null);
  useFocusInvalid(badEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const run = async (fn: () => Promise<string | null>, success?: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const problem = await fn();
    setBusy(false);
    setError(Boolean(problem));
    setMessage(problem ?? success ?? null);
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!isEmail(email)) {
      setMessage(null);
      setBadEmail({ text: 'Write your email address, like name@example.com.' });
      return;
    }
    if (mode === 'forgot') void run(() => resetPassword(email), 'If there is an account with that email, a link to choose a new password is on its way.');
    else if (mode === 'create') void run(() => createAccount(name, email, password));
    else void run(() => signInWithEmail(email, password));
  };

  const title = mode === 'create' ? 'Create an account' : mode === 'forgot' ? 'Reset your password' : 'Sign in';
  return (
    <>
      <Section title={title}>
        <Card>
          {mode !== 'forgot' && (
            <>
              <Button variant="filled" size="lg" className="w-full" onClick={() => void run(signInWithGoogle)} aria-disabled={busy || undefined}>
                Continue with Google
              </Button>
              <p className="my-4 text-center text-meta text-ink2">or with your email</p>
            </>
          )}
          <form className="space-y-4" onSubmit={submit} noValidate>
            {mode === 'create' && <Field label="Your name" value={name} onChange={setName} autoComplete="name" />}
            <Field label="Email" type="email" value={email} onChange={(v) => { setEmail(v); setBadEmail(null); }} error={badEmail?.text ?? null} autoComplete="email" />
            {mode !== 'forgot' && (
              <Field
                label="Password"
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                {...(mode === 'create' ? { hint: 'At least 8 characters.' } : {})}
              />
            )}
            <Button type="submit" variant={mode === 'forgot' ? 'filled' : 'quiet'} className="w-full" aria-disabled={busy || undefined}>
              {busy ? 'One moment' : mode === 'create' ? 'Create account' : mode === 'forgot' ? 'Send the reset link' : 'Sign in'}
            </Button>
          </form>
          <Message text={message} alert={error} />
        </Card>
      </Section>
      <RowList className="mt-4">
        {mode !== 'sign-in' && <Row title="I have an account" meta="Sign in" onClick={() => { setMode('sign-in'); setMessage(null); }} chevron />}
        {mode !== 'create' && <Row title="New to Atlas?" meta="Create an account, it is free" onClick={() => { setMode('create'); setMessage(null); }} chevron />}
        {mode !== 'forgot' && <Row title="Forgot your password?" meta="Get a link to choose a new one" onClick={() => { setMode('forgot'); setMessage(null); }} chevron />}
      </RowList>
      <p className="mt-4 px-1 text-meta text-ink2">
        An account keeps your plan, settings and progress on every device you sign in on. Without one, Atlas works as it always has, in this browser only. Google handles the sign-in. Your data is stored on the Atlas server, and only your sign-in can read it.
      </p>
    </>
  );
}

function Verify({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const act = async (fn: () => Promise<string | null>, done: string | null): Promise<void> => {
    setBusy(true);
    setMessage((await fn()) ?? done);
    setBusy(false);
  };
  return (
    <Section title="Verify your email">
      <Card>
        <p className="text-body [overflow-wrap:anywhere]">
          We sent a link to <strong>{email}</strong>. Open it, then come back and tap “I have verified”. Check the spam folder if it is not there in a minute.
        </p>
        <div className="mt-4 flex flex-col gap-3">
          <Button variant="filled" size="lg" aria-disabled={busy || undefined} onClick={() => void act(checkVerified, null)}>
            I have verified
          </Button>
          <Button aria-disabled={busy || undefined} onClick={() => void act(resendVerification, 'Sent again.')}>
            Send the email again
          </Button>
          <Button onClick={() => void signOut()}>Use another account</Button>
        </div>
        <Message text={message} />
      </Card>
    </Section>
  );
}

function SignedIn({ name, email }: { name: string; email: string }) {
  const view = useSyncView();
  const access = useAssistantAccess();
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const account = view?.config?.provider === 'account';
  const githubOn = view?.connected && !account;

  return (
    <>
      <Section title="Signed in">
        <RowList>
          <Row title={name} meta={email} />
          {access.state === 'yes' && <Row title="Assistant" meta="Talk, type or attach a file; it runs Atlas with you" metaWraps to="/assistant" chevron />}
        </RowList>
      </Section>
      <Section title="Your plan on every device">
        <Card>
          {githubOn ? (
            <p className="text-body">GitHub Sync is on, so this device keeps your plan in your GitHub repository. To keep it in your account instead, disconnect GitHub Sync in Settings, then come back here.</p>
          ) : account && view ? (
            <>
              <p role="status" className="text-body font-medium">
                {statusText(view)}
              </p>
              <p className="mt-1 text-meta text-ink2">Your log, plan edits, settings and progress are saved to your account and come back on any device you sign in on.</p>
              <Button variant={confirming ? 'quiet' : 'filled'} className="mt-4" onClick={() => void syncEngine()?.syncNow({ force: true })}>
                Sync now
              </Button>
            </>
          ) : (
            <Button
              variant={confirming ? 'quiet' : 'filled'}
              onClick={() => {
                setBusy(true);
                void startAccountSync(name, email).then((m) => {
                  setBusy(false);
                  setMessage(m ?? 'Account Sync is on.');
                });
              }}
              aria-disabled={busy || undefined}
            >
              Turn on Account Sync
            </Button>
          )}
          <Message text={message} />
        </Card>
      </Section>
      <Section title="Account">
        <Card>
          {confirming && <p role="alert" className="mb-3 text-meta text-ink">This deletes your account and everything stored with it on the server. What is on this device stays, and you can still export it in Settings.</p>}
          <div className="flex flex-wrap gap-2">
            {confirming ? (
              <>
                <Button
                  variant="filled"
                  className="!whitespace-normal py-2"
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    setBusy(true);
                    void deleteAccount().then((m) => {
                      setBusy(false);
                      setConfirming(false);
                      setMessage(m);
                    });
                  }}
                >
                  Yes, delete my account and its data
                </Button>
                <Button onClick={() => setConfirming(false)}>Keep my account</Button>
              </>
            ) : (
              <>
                <Button onClick={() => void signOut()}>Sign out</Button>
                <Button onClick={() => setConfirming(true)}>Delete account…</Button>
              </>
            )}
          </div>
          <p className="mt-3 text-meta text-ink2">Signing out keeps everything on this device; it just stops syncing.</p>
        </Card>
      </Section>
    </>
  );
}
