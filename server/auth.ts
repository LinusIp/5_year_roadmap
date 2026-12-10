/**
 * Who is asking: a Firebase Authentication ID token (the `Authorization: Bearer` header), checked the way
 * Firebase documents it: RS256, signed by one of Google's securetoken keys, for this project, not expired,
 * with a user id. Only accounts with a verified email are let in (Google sign-ins always are; email and
 * password accounts once the person clicks the link in the verification email).
 */

export const FIREBASE_JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export interface Account {
  uid: string;
  email: string;
  name: string;
  /** A guest: Firebase's anonymous sign-in, no email. Only the assistant takes guests, with smaller limits. */
  guest?: boolean;
}

export type AuthResult = { ok: true; account: Account } | { ok: false; status: 401 | 403; message: string };

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

type FetchFn = (url: string) => Promise<Response>;

let cachedKeys: { keys: Map<string, CryptoKey>; until: number } | null = null;

/** For tests: forget the cached keys. */
export function resetKeyCache(): void {
  cachedKeys = null;
}

async function signingKeys(fetchFn: FetchFn, now: number, refresh: boolean): Promise<Map<string, CryptoKey>> {
  if (cachedKeys && cachedKeys.until > now && !refresh) return cachedKeys.keys;
  const response = await fetchFn(FIREBASE_JWKS);
  if (!response.ok) throw new Error('Could not load Google sign-in keys (' + response.status + ').');
  const json = (await response.json()) as { keys: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of json.keys) {
    if (jwk.kty !== 'RSA') continue;
    keys.set(jwk.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 3600);
  cachedKeys = { keys, until: now + Math.min(maxAge, 6 * 3600) * 1000 };
  return keys;
}

function base64UrlBytes(part: string): Uint8Array<ArrayBuffer> {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(base64UrlBytes(part)));
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const fail = (message: string, status: 401 | 403 = 401): AuthResult => ({ ok: false, status, message });

export async function verifyIdToken(
  header: string | null,
  projectId: string,
  options: { fetchFn?: FetchFn; now?: number; allowGuests?: boolean } = {},
): Promise<AuthResult> {
  const token = /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
  if (!token) return fail('Sign in to use this.');
  const parts = token.split('.');
  if (parts.length !== 3) return fail('The sign-in token is malformed.');
  const [h, p, s] = parts as [string, string, string];
  const head = decodeJson(h);
  const claims = decodeJson(p);
  if (!head || !claims || head.alg !== 'RS256' || typeof head.kid !== 'string') return fail('The sign-in token is malformed.');

  const now = options.now ?? Date.now();
  const fetchFn = options.fetchFn ?? ((url: string) => fetch(url));
  let keys = await signingKeys(fetchFn, now, false);
  // Google rotates its keys: an unknown key id may be a new one, so look once more before refusing.
  if (!keys.has(head.kid)) keys = await signingKeys(fetchFn, now, true);
  const key = keys.get(head.kid);
  if (!key) return fail('The sign-in token was signed by an unknown key.');
  const signed = new TextEncoder().encode(h + '.' + p);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64UrlBytes(s), signed);
  if (!valid) return fail('The sign-in token signature is not valid.');

  const seconds = Math.floor(now / 1000);
  const skew = 60;
  if (claims.aud !== projectId || claims.iss !== 'https://securetoken.google.com/' + projectId) return fail('The sign-in token is for another app.');
  if (typeof claims.exp !== 'number' || claims.exp + skew < seconds) return fail('Your sign-in has expired. Sign in again.');
  if (typeof claims.iat !== 'number' || claims.iat - skew > seconds) return fail('The sign-in token is not valid yet.');
  if (typeof claims.auth_time === 'number' && claims.auth_time - skew > seconds) return fail('The sign-in token is not valid yet.');
  const uid = claims.sub;
  if (typeof uid !== 'string' || uid.length === 0 || uid.length > 128) return fail('The sign-in token has no user.');
  const email = typeof claims.email === 'string' ? claims.email : '';
  const provider = (claims.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider;
  if (provider === 'anonymous') {
    if (!options.allowGuests) return fail('Sign in to your account to use this.', 403);
    return { ok: true, account: { uid, email: '', name: 'Guest', guest: true } };
  }
  if (claims.email_verified !== true) return fail('Verify your email address first: open the link Atlas emailed you, then try again.', 403);
  const name = typeof claims.name === 'string' && claims.name ? claims.name : email.split('@')[0] || 'Atlas user';
  return { ok: true, account: { uid, email, name } };
}
