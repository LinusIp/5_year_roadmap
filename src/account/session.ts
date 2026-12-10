/**
 * Atlas accounts: sign-in with Firebase Authentication (Google, or email and password with a verification
 * email and password reset), and what follows from being signed in:
 *   - Account Sync starts (the GitHub Sync engine against the Atlas API, src/sync), unless GitHub Sync is on;
 *   - the assistant can be used (src/assistant).
 *
 * The Firebase SDK is loaded only when someone opens the sign-in screen, or on start when this browser was
 * signed in before (a flag in localStorage). Someone who never signs in never loads it, and the app still
 * makes no network calls for them.
 */
import { useSyncExternalStore } from 'react';
import type { Auth, User } from 'firebase/auth';
import { setAccountTokenSource } from '../sync/account-token.ts';
import { syncEngine } from '../sync/engine.ts';
import { accountConfig } from './config.ts';

const SIGNED_IN_FLAG = 'atlas-account';

export type AccountState =
  | { phase: 'off' }
  | { phase: 'loading' }
  | { phase: 'signed-out' }
  /** Chatting without an account (Firebase's anonymous sign-in): the assistant only, nothing synced yet. */
  | { phase: 'guest'; uid: string }
  | { phase: 'unverified'; email: string }
  | { phase: 'signed-in'; uid: string; email: string; name: string; photo: string | null };

let state: AccountState = accountConfig() ? { phase: 'signed-out' } : { phase: 'off' };
const listeners = new Set<() => void>();

function set(next: AccountState): void {
  state = next;
  for (const l of listeners) l();
}

export function accountState(): AccountState {
  return state;
}

export function useAccount(): AccountState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/* ------------------------------------------------------------------ Firebase, loaded on demand */

type AuthModule = typeof import('firebase/auth');
let loading: Promise<{ auth: Auth; m: AuthModule }> | null = null;

function firebase(): Promise<{ auth: Auth; m: AuthModule }> {
  const config = accountConfig();
  if (!config) return Promise.reject(new Error('Accounts are not set up in this build.'));
  loading ??= (async () => {
    set({ phase: 'loading' });
    const [{ initializeApp }, m] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app = initializeApp(config.firebase);
    const auth = m.getAuth(app);
    auth.useDeviceLanguage();
    m.onAuthStateChanged(auth, (user) => void changed(user));
    await auth.authStateReady();
    return { auth, m };
  })().catch((err: unknown) => {
    loading = null;
    set({ phase: 'signed-out' });
    throw err;
  });
  return loading;
}

let current: User | null = null;

async function changed(user: User | null): Promise<void> {
  current = user;
  if (!user) {
    localStorage.removeItem(SIGNED_IN_FLAG);
    setAccountTokenSource(null);
    set({ phase: 'signed-out' });
    return;
  }
  localStorage.setItem(SIGNED_IN_FLAG, '1');
  if (user.isAnonymous) {
    setAccountTokenSource(null);
    set({ phase: 'guest', uid: user.uid });
    return;
  }
  if (!user.emailVerified) {
    setAccountTokenSource(null);
    set({ phase: 'unverified', email: user.email ?? '' });
    return;
  }
  setAccountTokenSource(() => user.getIdToken());
  const email = user.email ?? '';
  const name = user.displayName || email.split('@')[0] || 'You';
  set({ phase: 'signed-in', uid: user.uid, email, name, photo: user.photoURL });
  await startAccountSync(name, email);
}

/** Turns on Account Sync for the signed-in account, unless GitHub Sync is the source of truth here. */
export async function startAccountSync(name: string, email: string): Promise<string | null> {
  const config = accountConfig();
  const engine = syncEngine();
  if (!config || !engine) return null;
  const existing = await engine.config();
  if (existing && existing.provider !== 'account') return 'GitHub Sync is on, so your plan syncs to your repository rather than to your account.';
  if (existing?.provider === 'account') {
    void engine.syncNow({ force: true });
    return null;
  }
  const result = await engine.connectAccount({ apiBase: config.api + '/v1/git', name, email });
  return result.ok ? null : result.message;
}

/** True while a browser that was signed in before is still signing back in (Firebase not answered yet). */
export function restoring(): boolean {
  return state.phase === 'loading' || (state.phase === 'signed-out' && Boolean(accountConfig()) && localStorage.getItem(SIGNED_IN_FLAG) === '1');
}

/** On app start: reconnects only if this browser was signed in before, so nobody else loads Firebase. */
export function restoreAccount(): void {
  if (accountConfig() && localStorage.getItem(SIGNED_IN_FLAG)) void firebase().catch(() => undefined);
}

/* ------------------------------------------------------------------ actions, each returning an error to show or null */

function explain(err: unknown): string {
  const code = (err as { code?: string }).code ?? '';
  const messages: Record<string, string> = {
    'auth/invalid-credential': 'That email and password do not match an account.',
    'auth/wrong-password': 'That email and password do not match an account.',
    'auth/user-not-found': 'That email and password do not match an account.',
    'auth/invalid-email': 'That does not look like an email address.',
    'auth/email-already-in-use': 'There is already an account with that email. Sign in instead, or reset the password.',
    'auth/weak-password': 'Use a password of at least 8 characters.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
    'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
    'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
    'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this site and try again.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
    'auth/requires-recent-login': 'For your safety, sign in again first, then try once more.',
    'auth/account-exists-with-different-credential': 'This email already has an account with a password. Sign in with the email and password.',
  };
  return messages[code] ?? (err instanceof Error ? err.message : 'Something went wrong. Try again.');
}

async function attempt(fn: (f: { auth: Auth; m: AuthModule }) => Promise<unknown>): Promise<string | null> {
  try {
    await fn(await firebase());
    return null;
  } catch (err) {
    return explain(err);
  }
}

/** Loads sign-in, for the account screen. */
export function prepareSignIn(): void {
  void firebase().catch(() => undefined);
}

/**
 * Continue with Google. A guest's session becomes the account (linked, so the same user id carries on); when that
 * Google account already exists, it signs in to it instead, and what the guest built on this device syncs into it.
 */
export const signInWithGoogle = (): Promise<string | null> =>
  attempt(async ({ auth, m }) => {
    const provider = new m.GoogleAuthProvider();
    if (current?.isAnonymous) {
      try {
        const linked = await m.linkWithPopup(current, provider);
        await changed(linked.user);
        return;
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code !== 'auth/credential-already-in-use' && code !== 'auth/email-already-in-use') throw err;
        const credential = m.GoogleAuthProvider.credentialFromError(err as never);
        if (credential) {
          await m.signInWithCredential(auth, credential);
          return;
        }
      }
    }
    await m.signInWithPopup(auth, provider);
  });

/** A guest session for the assistant, made on the first message: no sign-up needed to start chatting. */
export async function ensureGuest(): Promise<string | null> {
  if (state.phase === 'signed-in' || state.phase === 'guest') return null;
  return attempt(async ({ auth, m }) => {
    if (!auth.currentUser) await m.signInAnonymously(auth);
  });
}

export const signInWithEmail = (email: string, password: string): Promise<string | null> =>
  attempt(({ auth, m }) => m.signInWithEmailAndPassword(auth, email.trim(), password));

export async function createAccount(name: string, email: string, password: string): Promise<string | null> {
  if (password.length < 8) return 'Use a password of at least 8 characters.';
  return attempt(async ({ auth, m }) => {
    // A guest keeps its session (and user id): the email and password are added to it.
    const { user } = current?.isAnonymous
      ? await m.linkWithCredential(current, m.EmailAuthProvider.credential(email.trim(), password))
      : await m.createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) await m.updateProfile(user, { displayName: name.trim() });
    await m.sendEmailVerification(user, { url: location.origin + location.pathname });
  });
}

export const resendVerification = (): Promise<string | null> =>
  attempt(async ({ m }) => {
    if (current) await m.sendEmailVerification(current, { url: location.origin + location.pathname });
  });

/** After clicking the link in the email: reloads the account so the app sees it verified. */
export const checkVerified = (): Promise<string | null> =>
  attempt(async () => {
    if (!current) return;
    await current.reload();
    await current.getIdToken(true);
    await changed(current);
    if (!current.emailVerified) throw new Error('Not verified yet. Open the link in the email, then try again.');
  });

export const resetPassword = (email: string): Promise<string | null> =>
  attempt(({ auth, m }) => m.sendPasswordResetEmail(auth, email.trim()));

/** Signs out. What is on this device stays; Account Sync stops until someone signs in again. */
export async function signOut(): Promise<void> {
  const engine = syncEngine();
  if ((await engine?.config())?.provider === 'account') await engine?.disconnect();
  await attempt(({ auth, m }) => m.signOut(auth));
}

/**
 * Deletes the account: first everything the Atlas API keeps for it, then the sign-in itself. What is on this
 * device stays (it is the person's own browser); a backup export still works.
 */
export async function deleteAccount(): Promise<string | null> {
  const config = accountConfig();
  if (!config || !current) return 'Sign in first.';
  try {
    const token = await current.getIdToken(true);
    const response = await fetch(config.api + '/v1/account', { method: 'DELETE', headers: { authorization: 'Bearer ' + token } });
    if (!response.ok && response.status !== 404) return 'The server could not delete your data (' + response.status + '). Try again.';
  } catch {
    return 'No connection. Check your internet and try again.';
  }
  const engine = syncEngine();
  if ((await engine?.config())?.provider === 'account') await engine?.disconnect();
  return attempt(async ({ m }) => {
    if (current) await m.deleteUser(current);
  });
}

/** A fresh sign-in token for the Atlas API (a guest's too, for the assistant), or null when signed out or unverified. */
export async function idToken(): Promise<string | null> {
  return current && (current.emailVerified || current.isAnonymous) ? current.getIdToken() : null;
}
