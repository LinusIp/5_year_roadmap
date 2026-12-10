/**
 * The Store on Cloudflare D1. The schema is server/schema.sql; it is created on first use as well.
 */
import type { ObjectKind, Store, StoredObject } from './store.ts';

/** The part of Cloudflare's D1 binding the store uses. */
export interface D1Like {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown[]>;
}
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS objects (
     uid TEXT NOT NULL, sha TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
     bytes INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (uid, sha))`,
  `CREATE TABLE IF NOT EXISTS refs (uid TEXT NOT NULL, branch TEXT NOT NULL, sha TEXT NOT NULL, PRIMARY KEY (uid, branch))`,
  `CREATE TABLE IF NOT EXISTS usage (uid TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (uid, day))`,
];

export class D1Store implements Store {
  private readonly db: D1Like;
  private ready: Promise<unknown> | null = null;

  constructor(db: D1Like) {
    this.db = db;
  }

  private async init(): Promise<D1Like> {
    this.ready ??= this.db.batch(SCHEMA.map((s) => this.db.prepare(s))).catch((err: unknown) => {
      this.ready = null;
      throw err;
    });
    await this.ready;
    return this.db;
  }

  async getObject(uid: string, sha: string): Promise<StoredObject | null> {
    const db = await this.init();
    const row = await db.prepare('SELECT kind, body FROM objects WHERE uid = ? AND sha = ?').bind(uid, sha).first<{ kind: ObjectKind; body: string }>();
    return row ? { kind: row.kind, body: row.body } : null;
  }

  async putObject(uid: string, sha: string, object: StoredObject): Promise<void> {
    const db = await this.init();
    await db
      .prepare('INSERT OR IGNORE INTO objects (uid, sha, kind, body, bytes, at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid, sha, object.kind, object.body, new TextEncoder().encode(object.body).length, Date.now())
      .run();
  }

  async getRef(uid: string, branch: string): Promise<string | null> {
    const db = await this.init();
    const row = await db.prepare('SELECT sha FROM refs WHERE uid = ? AND branch = ?').bind(uid, branch).first<{ sha: string }>();
    return row?.sha ?? null;
  }

  async swapRef(uid: string, branch: string, expected: string | null, next: string): Promise<boolean> {
    const db = await this.init();
    // One statement each way, so two devices pushing at once cannot both win.
    const result =
      expected === null
        ? await db.prepare('INSERT OR IGNORE INTO refs (uid, branch, sha) VALUES (?, ?, ?)').bind(uid, branch, next).run()
        : await db.prepare('UPDATE refs SET sha = ? WHERE uid = ? AND branch = ? AND sha = ?').bind(next, uid, branch, expected).run();
    return result.meta.changes === 1;
  }

  async deleteRef(uid: string, branch: string): Promise<void> {
    const db = await this.init();
    await db.prepare('DELETE FROM refs WHERE uid = ? AND branch = ?').bind(uid, branch).run();
  }

  async pruneObjects(uid: string, keep: Set<string>, before: number): Promise<number> {
    const db = await this.init();
    const { results } = await db.prepare('SELECT sha FROM objects WHERE uid = ? AND at < ?').bind(uid, before).all<{ sha: string }>();
    const gone = results.map((r) => r.sha).filter((sha) => !keep.has(sha));
    for (let i = 0; i < gone.length; i += 50) {
      const part = gone.slice(i, i + 50);
      await db.prepare(`DELETE FROM objects WHERE uid = ? AND sha IN (${part.map(() => '?').join(',')})`).bind(uid, ...part).run();
    }
    return gone.length;
  }

  async usedBytes(uid: string): Promise<number> {
    const db = await this.init();
    const row = await db.prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM objects WHERE uid = ?').bind(uid).first<{ n: number }>();
    return row?.n ?? 0;
  }

  async countRequest(uid: string, day: string): Promise<number> {
    const db = await this.init();
    const row = await db
      .prepare('INSERT INTO usage (uid, day, n) VALUES (?, ?, 1) ON CONFLICT (uid, day) DO UPDATE SET n = n + 1 RETURNING n')
      .bind(uid, day)
      .first<{ n: number }>();
    return row?.n ?? 1;
  }

  async deleteAccount(uid: string): Promise<void> {
    const db = await this.init();
    await db.batch(['objects', 'refs', 'usage'].map((t) => db.prepare(`DELETE FROM ${t} WHERE uid = ?`).bind(uid)));
  }
}
