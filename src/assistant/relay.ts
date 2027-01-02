/**
 * The way to the assistant: the Atlas API with the signed-in account's token. Also who may use it: the assistant
 * is private to its owner for now, so the app asks the API once per visit and remembers the answer, and shows
 * nothing of the assistant to anyone else. The API checks every request again; this only decides what is drawn.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { accountConfig } from '../account/config.ts';
import { accountState, idToken, useAccount } from '../account/session.ts';
import type { Relay } from './agent.ts';

async function call(path: string, init: { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal }): Promise<Response | string> {
  const config = accountConfig();
  const token = await idToken().catch(() => null);
  if (!config || !token) return 'Sign in to use the assistant.';
  try {
    return await fetch(config.api + path, {
      method: init.method,
      headers: { ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), authorization: 'Bearer ' + token },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch {
    return init.signal?.aborted ? 'Stopped.' : 'No connection. Check your internet and try again.';
  }
}

async function problem(response: Response): Promise<string> {
  const json = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
  return json.error ?? json.message ?? 'The assistant could not answer (' + response.status + ').';
}

export const relay: Relay = async (body) => {
  const response = await call('/v1/assistant', { method: 'POST', body });
  if (typeof response === 'string') return { ok: false, message: response };
  if (!response.ok) return { ok: false, message: await problem(response), passing: response.status >= 502 };
  const json = (await response.json().catch(() => ({}))) as { candidates?: never[]; usage?: { today: number; limit: number } };
  return { ok: true, candidates: json.candidates ?? [], ...(json.usage ? { usage: json.usage } : {}) };
};

/** Speech to text. `audio` is base64. */
export async function transcribe(audio: string, format: string): Promise<{ ok: true; text: string } | { ok: false; message: string }> {
  const response = await call('/v1/assistant/transcribe', { method: 'POST', body: { audio, format } });
  if (typeof response === 'string') return { ok: false, message: response };
  if (!response.ok) return { ok: false, message: await problem(response) };
  const json = (await response.json().catch(() => ({}))) as { text?: string };
  return { ok: true, text: json.text ?? '' };
}

/** Text to speech, as an MP3. */
export async function speech(text: string, signal?: AbortSignal): Promise<Blob | string> {
  const response = await call('/v1/assistant/speak', { method: 'POST', body: { text }, ...(signal ? { signal } : {}) });
  if (typeof response === 'string') return response;
  return response.ok ? response.blob() : problem(response);
}

/* ------------------------------------------------------------------ who may use it */

export interface Access {
  state: 'no' | 'checking' | 'yes';
  provider?: 'openrouter' | 'gemini';
  voice?: boolean;
}

/** The account that was allowed last time, so its chat button is there at once and offline. */
const KEY = 'atlas-assistant';
let access: Access = { state: 'checking' };
/** Whose answer `access` is, and who was asked about already this visit. */
let accessFor: string | null = null;
let checkedFor: string | null = null;
const listeners = new Set<() => void>();

function set(next: Access): void {
  access = next;
  for (const l of listeners) l();
}

interface Remembered extends Omit<Access, 'state'> {
  uid: string;
}
function remembered(): Remembered | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Remembered | null;
    return value && typeof value.uid === 'string' ? value : null;
  } catch {
    return null;
  }
}

async function check(uid: string): Promise<void> {
  checkedFor = uid;
  accessFor = uid;
  const before = remembered();
  if (before?.uid === uid) set({ ...before, state: 'yes' });
  else set({ state: 'checking' });
  const response = await call('/v1/assistant', { method: 'GET' });
  const now = accountState();
  if (now.phase !== 'signed-in' || now.uid !== uid) return;
  // Offline, or the API is down: what was known stays, and the next visit asks again.
  if (typeof response === 'string' || (!response.ok && response.status >= 500)) {
    checkedFor = null;
    if (before?.uid !== uid) set({ state: 'no' });
    return;
  }
  const json = (await response.json().catch(() => ({}))) as { allowed?: boolean; provider?: Access['provider']; voice?: boolean };
  if (!response.ok || !json.allowed) {
    localStorage.removeItem(KEY);
    set({ state: 'no' });
    return;
  }
  const known = { ...(json.provider ? { provider: json.provider } : {}), voice: Boolean(json.voice) };
  localStorage.setItem(KEY, JSON.stringify({ uid, ...known }));
  set({ state: 'yes', ...known });
}

/** Whether the signed-in account may use the assistant. */
export function useAssistantAccess(): Access {
  const account = useAccount();
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => access,
  );
  const uid = account.phase === 'signed-in' ? account.uid : null;
  useEffect(() => {
    if (uid && checkedFor !== uid) void check(uid);
    if (!uid) checkedFor = null;
  }, [uid]);
  if (!uid) return { state: account.phase === 'loading' ? 'checking' : 'no' };
  return accessFor === uid ? value : { state: 'checking' };
}
