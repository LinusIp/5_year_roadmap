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
import { TextField } from '../ui/TextField.tsx';
import { Section } from './settings/shared.tsx';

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
      <Header title="Account" backTo="/settings" backLabel="Settings" sub="Your plan on every device, and an assistant that shapes it with you." />
      {account.phase === 'off' && (
        <p className="mt-6 text-body">Accounts are not set up in this copy of Atlas. Everything still works in this browser, and GitHub Sync is in Settings.</p>
      )}
      {account.phase === 'loading' && <p className="mt-6 text-meta text-ink2" role="status">Loading sign-in…</p>}
      {(account.phase === 'signed-out' || account.phase === 'guest') && next?.startsWith('/assistant') && (
        <p className="tile mt-6 px-[18px] py-3.5 text-body">Sign in or create a free account to keep your Atlas. What you built in the chat stays, and you come straight back to it.</p>
      )}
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
      setError(true);
      setMessage('Write your email address, like name@example.com.');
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
        {mode !== 'forgot' && (
          <>
            <Button variant="filled" onClick={() => void run(signInWithGoogle)} aria-disabled={busy || undefined}>
              Continue with Google
            </Button>
            <p className="mt-3 text-meta text-ink2">or with your email</p>
          </>
        )}
        <form className="mt-3 space-y-3" onSubmit={submit} noValidate>
          {mode === 'create' && <TextField label="Your name" value={name} onChange={setName} autoComplete="name" />}
          <TextField label="Email" value={email} onChange={setEmail} autoComplete="email" />
          {mode !== 'forgot' && (
            <TextField
              label="Password"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
              {...(mode === 'create' ? { hint: 'At least 8 characters.' } : {})}
            />
          )}
          <Button type="submit" aria-disabled={busy || undefined}>
            {busy ? 'One moment' : mode === 'create' ? 'Create account' : mode === 'forgot' ? 'Send the reset link' : 'Sign in'}
          </Button>
        </form>
        <Message text={message} alert={error} />
      </Section>
      <RowList className="mt-6">
        {mode !== 'sign-in' && <Row title="I have an account" meta="Sign in" onClick={() => { setMode('sign-in'); setMessage(null); }} chevron />}
        {mode !== 'create' && <Row title="New to Atlas?" meta="Create an account: free, with Google or an email" onClick={() => { setMode('create'); setMessage(null); }} chevron />}
        {mode !== 'forgot' && <Row title="Forgot your password?" meta="Get a link to choose a new one" onClick={() => { setMode('forgot'); setMessage(null); }} chevron />}
      </RowList>
      <p className="mt-4 text-meta text-ink2">
        An account keeps your plan, settings and progress on every device you sign in on, and lets you use the assistant. Without one, Atlas works as it always has, in this browser only. Sign-in is by Google (Firebase); your data is stored on the Atlas server, readable only with your sign-in.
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
      <p className="text-body">
        We sent a link to <strong>{email}</strong>. Open it, then come back and tap “I have verified”. Check the spam folder if it is not there in a minute.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="filled" aria-disabled={busy || undefined} onClick={() => void act(checkVerified, null)}>
          I have verified
        </Button>
        <Button aria-disabled={busy || undefined} onClick={() => void act(resendVerification, 'Sent again.')}>
          Send the email again
        </Button>
        <Button onClick={() => void signOut()}>Use another account</Button>
      </div>
      <Message text={message} />
    </Section>
  );
}

function SignedIn({ name, email }: { name: string; email: string }) {
  const view = useSyncView();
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
          <Row title="Assistant" meta="Talk through your goals; it suggests changes to your plan and library" to="/assistant" chevron />
        </RowList>
      </Section>
      <Section title="Your plan on every device">
        {githubOn ? (
          <p className="text-body">GitHub Sync is on, so this device keeps your plan in your GitHub repository. To keep it in your account instead, disconnect GitHub Sync in Settings, then come back here.</p>
        ) : account && view ? (
          <>
            <p role="status" className="text-body">
              {statusText(view)}
            </p>
            <p className="mt-1 text-meta text-ink2">Your log, plan edits, settings and progress are saved to your account and come back on any device you sign in on.</p>
            <Button className="mt-3" onClick={() => void syncEngine()?.syncNow({ force: true })}>
              Sync now
            </Button>
          </>
        ) : (
          <Button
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
      </Section>
      <Section title="Account">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void signOut()}>Sign out</Button>
          {!confirming ? (
            <Button onClick={() => setConfirming(true)}>Delete account…</Button>
          ) : (
            <Button
              variant="filled"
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
          )}
        </div>
        {confirming && <p className="mt-2 text-meta text-ink">This deletes your account and everything stored with it on the server. What is on this device stays, and you can still export it in Settings.</p>}
        <p className="mt-3 text-meta text-ink2">Signing out keeps everything on this device; it just stops syncing.</p>
      </Section>
    </>
  );
}
