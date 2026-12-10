/**
 * Where the Atlas API keeps each account's data. The Worker uses D1 (d1-store.ts); the unit tests use the
 * in-memory store below, which behaves the same.
 *
 * An account's sync data is a tiny Git object store: blobs, trees and commits by sha, and the branch head.
 */

export type ObjectKind = 'blob' | 'tree' | 'commit';

export interface StoredObject {
  kind: ObjectKind;
  /** A blob's text; a tree's or a commit's JSON. */
  body: string;
}

export interface Store {
  getObject(uid: string, sha: string): Promise<StoredObject | null>;
  putObject(uid: string, sha: string, object: StoredObject): Promise<void>;
  getRef(uid: string, branch: string): Promise<string | null>;
  /** Moves the branch from `expected` (null: it must not exist yet) to `next`. False when it had moved. */
  swapRef(uid: string, branch: string, expected: string | null, next: string): Promise<boolean>;
  deleteRef(uid: string, branch: string): Promise<void>;
  /** Deletes the account's objects not in `keep`, if they are older than `before` (epoch ms). */
  pruneObjects(uid: string, keep: Set<string>, before: number): Promise<number>;
  /** Total stored bytes of the account. */
  usedBytes(uid: string): Promise<number>;
  /** Adds one to today's count of assistant requests and returns the new count. */
  countRequest(uid: string, day: string): Promise<number>;
  /** Removes everything the account has: objects, branches, counters. */
  deleteAccount(uid: string): Promise<void>;
}

export class MemoryStore implements Store {
  readonly objects = new Map<string, StoredObject & { at: number }>();
  readonly refs = new Map<string, string>();
  readonly counts = new Map<string, number>();
  now: () => number = Date.now;

  private key(uid: string, id: string): string {
    return uid + '\u0000' + id;
  }

  async getObject(uid: string, sha: string): Promise<StoredObject | null> {
    const o = this.objects.get(this.key(uid, sha));
    return o ? { kind: o.kind, body: o.body } : null;
  }

  async putObject(uid: string, sha: string, object: StoredObject): Promise<void> {
    const k = this.key(uid, sha);
    if (!this.objects.has(k)) this.objects.set(k, { ...object, at: this.now() });
  }

  async getRef(uid: string, branch: string): Promise<string | null> {
    return this.refs.get(this.key(uid, branch)) ?? null;
  }

  async swapRef(uid: string, branch: string, expected: string | null, next: string): Promise<boolean> {
    const k = this.key(uid, branch);
    if ((this.refs.get(k) ?? null) !== expected) return false;
    this.refs.set(k, next);
    return true;
  }

  async deleteRef(uid: string, branch: string): Promise<void> {
    this.refs.delete(this.key(uid, branch));
  }

  async pruneObjects(uid: string, keep: Set<string>, before: number): Promise<number> {
    let removed = 0;
    for (const [k, o] of this.objects) {
      const [owner, sha] = k.split('\u0000') as [string, string];
      if (owner === uid && !keep.has(sha) && o.at < before) {
        this.objects.delete(k);
        removed++;
      }
    }
    return removed;
  }

  async usedBytes(uid: string): Promise<number> {
    let total = 0;
    for (const [k, o] of this.objects) if (k.startsWith(uid + '\u0000')) total += new TextEncoder().encode(o.body).length;
    return total;
  }

  async countRequest(uid: string, day: string): Promise<number> {
    const k = this.key(uid, day);
    const n = (this.counts.get(k) ?? 0) + 1;
    this.counts.set(k, n);
    return n;
  }

  async deleteAccount(uid: string): Promise<void> {
    for (const map of [this.objects, this.refs, this.counts] as Map<string, unknown>[]) {
      for (const k of [...map.keys()]) if (k.startsWith(uid + '\u0000')) map.delete(k);
    }
  }
}
