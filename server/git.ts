/**
 * Account Sync's server side: the slice of GitHub's REST API that GitHub Sync uses (src/sync/github-api.ts),
 * answered from the account's own tiny Git object store. The app's sync engine, merge rules and all, then works
 * for an account unchanged; only the address and the token differ.
 *
 * Every account has exactly one repository. The owner and name in the path are ignored: who the data belongs
 * to comes from the verified sign-in token, never from the URL.
 *
 * Blob shas are real Git blob shas (the client compares them with its own); tree and commit shas are SHA-1s of
 * their stored JSON, which the client only passes back.
 */
import type { Account } from './auth.ts';
import type { Store } from './store.ts';

export const BRANCH = 'main';
/** Per account. The data is small JSON and Markdown: a day log is a few kilobytes. */
export const MAX_ACCOUNT_BYTES = 50 * 1024 * 1024;
export const MAX_BLOB_BYTES = 2 * 1024 * 1024;
/** Commits behind the head kept for a device that is mid-sync; older ones are pruned. */
const KEEP_COMMITS = 20;
/** An object written in the last hour is never pruned: it may belong to a push still in flight. */
const PRUNE_GRACE_MS = 60 * 60 * 1000;

type Tree = Record<string, string>;
interface Commit {
  tree: string;
  parents: string[];
  message: string;
  author: { name: string; email: string; date: string };
}

export interface GitResponse {
  status: number;
  body?: unknown;
}

const ok = (body: unknown, status = 200): GitResponse => ({ status, body });
const error = (status: number, message: string): GitResponse => ({ status, body: { message } });

async function sha1Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** sha1("blob <bytes>\0<content>"), as Git and the client compute it. */
export async function blobSha(content: string): Promise<string> {
  const body = new TextEncoder().encode(content);
  const header = new TextEncoder().encode('blob ' + body.length + '\0');
  const all = new Uint8Array(header.length + body.length);
  all.set(header);
  all.set(body, header.length);
  return sha1Hex(all);
}

const objectSha = (kind: string, json: string) => sha1Hex(new Uint8Array(new TextEncoder().encode(kind + '\0' + json)));

function toBase64(text: string): string {
  let binary = '';
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(b64: string): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(b64.replace(/\s+/g, '')), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

const SHA = /^[0-9a-f]{40}$/;
const PATH = /^(?!\/)(?!.*\/\/)(?!.*(^|\/)\.\.?(\/|$))[^\u0000]{1,300}$/;

export class GitService {
  private readonly store: Store;
  private readonly account: Account;

  constructor(store: Store, account: Account) {
    this.store = store;
    this.account = account;
  }

  private get uid(): string {
    return this.account.uid;
  }

  private async readTree(sha: string): Promise<Tree | null> {
    const o = await this.store.getObject(this.uid, sha);
    return o?.kind === 'tree' ? (JSON.parse(o.body) as Tree) : null;
  }

  private async readCommit(sha: string): Promise<Commit | null> {
    const o = await this.store.getObject(this.uid, sha);
    return o?.kind === 'commit' ? (JSON.parse(o.body) as Commit) : null;
  }

  private async putBlob(content: string): Promise<GitResponse | string> {
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > MAX_BLOB_BYTES) return error(413, 'A file can be at most 2 MB.');
    if ((await this.store.usedBytes(this.uid)) + bytes > MAX_ACCOUNT_BYTES) return error(413, 'This account has used its 50 MB of storage.');
    const sha = await blobSha(content);
    await this.store.putObject(this.uid, sha, { kind: 'blob', body: content });
    return sha;
  }

  private async putTree(tree: Tree): Promise<string> {
    const sorted: Tree = Object.fromEntries(Object.entries(tree).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    const json = JSON.stringify(sorted);
    const sha = await objectSha('tree', json);
    await this.store.putObject(this.uid, sha, { kind: 'tree', body: json });
    return sha;
  }

  private async putCommit(commit: Commit): Promise<string> {
    // A random salt, so two identical commits (same tree, parent, message, second) still get different shas.
    const json = JSON.stringify({ ...commit, salt: crypto.randomUUID() });
    const sha = await objectSha('commit', json);
    await this.store.putObject(this.uid, sha, { kind: 'commit', body: json });
    return sha;
  }

  /** Routes one request. `path` starts after the API base, e.g. "/repos/me/atlas/git/blobs". */
  async handle(method: string, path: string, body: unknown): Promise<GitResponse> {
    const url = new URL(path, 'https://x');
    const p = url.pathname;
    const b = (body ?? {}) as Record<string, unknown>;

    if (method === 'GET' && p === '/user') return ok({ login: this.account.email || this.uid, id: 0, name: this.account.name });
    if (method === 'GET' && p === '/user/emails') return ok(this.account.email ? [{ email: this.account.email, primary: true, verified: true }] : []);

    const m = /^\/repos\/[^/]+\/[^/]+(\/.*)?$/.exec(p);
    if (!m) return error(404, 'Not Found');
    const rest = decodeURIComponent(m[1] ?? '');

    if (method === 'GET' && rest === '') return ok({ private: true, default_branch: BRANCH, permissions: { push: true } });

    let r: RegExpExecArray | null;
    if ((r = /^\/git\/ref\/heads\/(.+)$/.exec(rest)) && method === 'GET') {
      const head = await this.store.getRef(this.uid, r[1]!);
      return head ? ok({ ref: 'refs/heads/' + r[1], object: { sha: head, type: 'commit' } }) : error(404, 'Not Found');
    }
    if ((r = /^\/git\/commits\/([0-9a-f]{40})$/.exec(rest)) && method === 'GET') {
      const c = await this.readCommit(r[1]!);
      return c ? ok({ sha: r[1], tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })), message: c.message, author: c.author }) : error(404, 'Not Found');
    }
    if ((r = /^\/git\/trees\/([0-9a-f]{40})$/.exec(rest)) && method === 'GET') {
      const t = await this.readTree(r[1]!);
      if (!t) return error(404, 'Not Found');
      return ok({ sha: r[1], tree: Object.entries(t).map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })), truncated: false });
    }
    if ((r = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(rest)) && method === 'GET') {
      const o = await this.store.getObject(this.uid, r[1]!);
      return o?.kind === 'blob' ? ok({ sha: r[1], content: toBase64(o.body), encoding: 'base64' }) : error(404, 'Not Found');
    }
    if (rest === '/git/blobs' && method === 'POST') {
      if (typeof b.content !== 'string') return error(422, 'content is required');
      const content = b.encoding === 'base64' ? fromBase64(b.content) : b.content;
      if (content === null) return error(422, 'Only UTF-8 text files are stored.');
      const sha = await this.putBlob(content);
      return typeof sha === 'string' ? ok({ sha }, 201) : sha;
    }
    if (rest === '/git/trees' && method === 'POST') return this.createTree(b);
    if (rest === '/git/commits' && method === 'POST') return this.createCommit(b);
    if ((r = /^\/git\/refs\/heads\/(.+)$/.exec(rest)) && method === 'PATCH') return this.updateRef(r[1]!, b);
    if (rest === '/git/refs' && method === 'POST') {
      const ref = typeof b.ref === 'string' ? /^refs\/heads\/(.+)$/.exec(b.ref)?.[1] : undefined;
      if (!ref || typeof b.sha !== 'string' || !(await this.readCommit(b.sha))) return error(422, 'Invalid ref or sha.');
      return (await this.store.swapRef(this.uid, ref, null, b.sha)) ? ok({ ref: b.ref, object: { sha: b.sha } }, 201) : error(422, 'Reference already exists');
    }
    if ((r = /^\/git\/refs\/heads\/(.+)$/.exec(rest)) && method === 'DELETE') {
      await this.store.deleteRef(this.uid, r[1]!);
      return { status: 204 };
    }
    if ((r = /^\/contents\/(.+)$/.exec(rest)) && method === 'PUT') return this.createFirstFile(r[1]!, b);
    if ((r = /^\/contents\/(.*)$/.exec(rest)) && method === 'GET') return this.listDirectory(r[1]!);
    return error(404, 'Not Found');
  }

  private async createTree(b: Record<string, unknown>): Promise<GitResponse> {
    if (!Array.isArray(b.tree)) return error(422, 'tree is required');
    let tree: Tree = {};
    if (b.base_tree !== undefined) {
      if (typeof b.base_tree !== 'string' || !SHA.test(b.base_tree)) return error(422, 'Invalid base_tree');
      const base = await this.readTree(b.base_tree);
      if (!base) return error(422, 'base_tree not found');
      tree = { ...base };
    }
    for (const raw of b.tree as unknown[]) {
      const e = raw as { path?: unknown; sha?: unknown; content?: unknown };
      if (typeof e.path !== 'string' || !PATH.test(e.path)) return error(422, 'Invalid path');
      if (e.sha === null) {
        delete tree[e.path];
      } else if (typeof e.sha === 'string' && SHA.test(e.sha)) {
        const o = await this.store.getObject(this.uid, e.sha);
        if (o?.kind !== 'blob') return error(422, 'Blob not found: ' + e.sha);
        tree[e.path] = e.sha;
      } else if (typeof e.content === 'string') {
        const sha = await this.putBlob(e.content);
        if (typeof sha !== 'string') return sha;
        tree[e.path] = sha;
      } else {
        return error(422, 'Each entry needs a sha or content');
      }
    }
    if (Object.keys(tree).length > 20000) return error(422, 'Too many files');
    return ok({ sha: await this.putTree(tree) }, 201);
  }

  private async createCommit(b: Record<string, unknown>): Promise<GitResponse> {
    if (typeof b.message !== 'string' || typeof b.tree !== 'string' || !(await this.readTree(b.tree))) return error(422, 'Invalid tree or message');
    const parents = Array.isArray(b.parents) ? b.parents : [];
    for (const parent of parents) if (typeof parent !== 'string' || !(await this.readCommit(parent))) return error(422, 'Parent not found');
    const a = (b.author ?? {}) as { name?: unknown; email?: unknown; date?: unknown };
    const commit: Commit = {
      tree: b.tree,
      parents: parents as string[],
      message: b.message.slice(0, 5000),
      author: {
        name: typeof a.name === 'string' ? a.name.slice(0, 200) : this.account.name,
        email: typeof a.email === 'string' ? a.email.slice(0, 200) : this.account.email,
        date: typeof a.date === 'string' ? a.date : new Date().toISOString(),
      },
    };
    return ok({ sha: await this.putCommit(commit) }, 201);
  }

  /** A fast-forward only, as the client asks (force: false): the new commit must descend from the head. */
  private async updateRef(branch: string, b: Record<string, unknown>): Promise<GitResponse> {
    if (typeof b.sha !== 'string' || !SHA.test(b.sha) || !(await this.readCommit(b.sha))) return error(422, 'Object does not exist');
    const head = await this.store.getRef(this.uid, branch);
    if (!head) return error(422, 'Reference does not exist');
    if (b.force !== true && !(await this.descends(b.sha, head))) return error(422, 'Update is not a fast forward');
    if (!(await this.store.swapRef(this.uid, branch, head, b.sha))) return error(422, 'Update is not a fast forward');
    await this.prune(b.sha);
    return ok({ ref: 'refs/heads/' + branch, object: { sha: b.sha } });
  }

  private async descends(sha: string, ancestor: string): Promise<boolean> {
    let current: string | undefined = sha;
    for (let i = 0; current && i < 100; i++) {
      if (current === ancestor) return true;
      current = (await this.readCommit(current))?.parents[0];
    }
    return false;
  }

  /** Keeps the head, the last commits before it, their trees and their blobs; drops the rest after a grace hour. */
  private async prune(head: string): Promise<void> {
    const keep = new Set<string>();
    let current: string | undefined = head;
    for (let i = 0; current && i < KEEP_COMMITS; i++) {
      const commit = await this.readCommit(current);
      if (!commit) break;
      keep.add(current);
      keep.add(commit.tree);
      for (const blob of Object.values((await this.readTree(commit.tree)) ?? {})) keep.add(blob);
      current = commit.parents[0];
    }
    await this.store.pruneObjects(this.uid, keep, Date.now() - PRUNE_GRACE_MS);
  }

  /** The contents API's create, used once: the README that starts an empty repository. */
  private async createFirstFile(path: string, b: Record<string, unknown>): Promise<GitResponse> {
    if (!PATH.test(path) || typeof b.content !== 'string' || typeof b.message !== 'string') return error(422, 'Invalid request');
    const branch = typeof b.branch === 'string' ? b.branch : BRANCH;
    const head = await this.store.getRef(this.uid, branch);
    if (head) return error(422, 'The repository already has commits; use the Git Data API.');
    const content = fromBase64(b.content);
    if (content === null) return error(422, 'Only UTF-8 text files are stored.');
    const blob = await this.putBlob(content);
    if (typeof blob !== 'string') return blob;
    const tree = await this.putTree({ [path]: blob });
    const a = (b.author ?? {}) as { name?: unknown; email?: unknown };
    const commit = await this.putCommit({
      tree,
      parents: [],
      message: b.message.slice(0, 5000),
      author: { name: typeof a.name === 'string' ? a.name : this.account.name, email: typeof a.email === 'string' ? a.email : this.account.email, date: new Date().toISOString() },
    });
    if (!(await this.store.swapRef(this.uid, branch, null, commit))) return error(409, 'Another device set the repository up first.');
    return ok({ content: { path, sha: blob }, commit: { sha: commit } }, 201);
  }

  private async listDirectory(folder: string): Promise<GitResponse> {
    const head = await this.store.getRef(this.uid, BRANCH);
    const commit = head ? await this.readCommit(head) : null;
    const tree = commit ? await this.readTree(commit.tree) : null;
    if (!tree) return error(404, 'Not Found');
    const prefix = folder.replace(/\/+$/, '') + '/';
    const rows = Object.entries(tree)
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .map(([path, sha]) => ({ name: path.slice(prefix.length), path, sha, type: 'file' }));
    return rows.length ? ok(rows) : error(404, 'Not Found');
  }
}
