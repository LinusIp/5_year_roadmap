/**
 * Where accounts live: a Firebase project (sign-in only) and the Atlas API Worker (Account Sync and the
 * assistant, server/). These values are public: a Firebase web config identifies the project, it grants
 * nothing; the API checks every request's sign-in token itself.
 *
 * Set them at build time with VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID,
 * VITE_FIREBASE_APP_ID and VITE_ATLAS_API, or in the constants below. Until they are set, the app has no
 * account features at all and behaves exactly as before.
 */

export interface AccountConfig {
  firebase: { apiKey: string; authDomain: string; projectId: string; appId: string };
  /** The Atlas API Worker, without a trailing slash, e.g. "https://atlas-api.example.workers.dev". */
  api: string;
}

/** The live setup: the Firebase project atlas-6680b and the atlas-api Worker. Analytics is not used. */
const DEFAULTS = {
  apiKey: 'AIzaSyBliFfBxydbDb3HfFmfdormcGS4AkUVgFM',
  authDomain: 'atlas-6680b.firebaseapp.com',
  projectId: 'atlas-6680b',
  appId: '1:322999308580:web:c2d72912cdee21728063b1',
  api: 'https://atlas-api.250399-103.workers.dev',
};

/**
 * On the website (abdullohshavkatjonov.pages.dev/atlas/) the API is reached through the site's own address, a proxy
 * at /atlas/api: some networks block workers.dev, and a phone that loads the site then also reaches the assistant.
 */
const SAME_SITE_HOSTS = ['abdullohshavkatjonov.pages.dev'];

function sameSiteApi(): string | null {
  if (typeof location === 'undefined' || !SAME_SITE_HOSTS.includes(location.hostname)) return null;
  return location.origin + '/atlas/api';
}

function read(name: string, fallback: string): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return (env?.[name] ?? '').trim() || fallback;
}

export function accountConfig(): AccountConfig | null {
  const firebase = {
    apiKey: read('VITE_FIREBASE_API_KEY', DEFAULTS.apiKey),
    authDomain: read('VITE_FIREBASE_AUTH_DOMAIN', DEFAULTS.authDomain),
    projectId: read('VITE_FIREBASE_PROJECT_ID', DEFAULTS.projectId),
    appId: read('VITE_FIREBASE_APP_ID', DEFAULTS.appId),
  };
  const api = sameSiteApi() ?? read('VITE_ATLAS_API', DEFAULTS.api).replace(/\/+$/, '');
  if (!firebase.apiKey || !firebase.authDomain || !firebase.projectId || !firebase.appId || !api) return null;
  return { firebase, api };
}

export const accountsEnabled = (): boolean => accountConfig() !== null;
