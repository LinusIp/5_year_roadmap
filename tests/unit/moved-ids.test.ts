import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AtlasDB } from '../../src/db/db.ts';
import { MOVED_RESOURCE_IDS, moveRetiredIds } from '../../src/db/moved-ids.ts';
import { DATA_DIR, loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';

/** Library v29 and v30 (ATLAS-SWE): progress on the three rows that left moves to the rows that replace them. */
let database: AtlasDB;
let n = 0;
beforeEach(() => {
  database = new AtlasDB('moved-ids-test-' + n++);
});
afterEach(async () => {
  database.close();
  await database.delete();
});

describe('the rows that left for another', () => {
  it('are gone from /data, their targets are there, and data/library-aliases.json maps them the same way', () => {
    const seed = loadSeedOrThrow();
    const ids = new Set(seed.resources.map((r) => r.id));
    const aliases = JSON.parse(readFileSync(join(DATA_DIR, 'library-aliases.json'), 'utf8')).aliases as Record<string, string>;
    for (const [from, to] of Object.entries(MOVED_RESOURCE_IDS)) {
      expect(ids.has(from), from).toBe(false);
      expect(ids.has(to), to).toBe(true);
      expect(aliases[from]).toBe(to);
    }
    const pmpp = seed.resources.find((r) => r.id === 'pmpp-book')!;
    expect(pmpp.title).toBe('Programming Massively Parallel Processors: A Hands-on Approach (5th ed.)');
    expect(pmpp.quality).toBe(5);
    expect(pmpp.priority).toBe(1);
  });

  it('move a status, notes, an edit and logged time to the new id, and keep an old state where the new id has its own', async () => {
    await database.itemStates.bulkPut([
      { refId: 'book-pmpp-4e', status: 'active', unitsDone: [], notes: 'Chapter 5' },
      { refId: 'cmu-10-714', status: 'done', unitsDone: [] },
      { refId: 'cmu-10-414', status: 'active', unitsDone: ['hw1'] },
    ]);
    await database.overrides.put({ kind: 'resource', id: 'nvidia-dli-cuda', patch: { estHours: 10 } });
    await database.dayLogs.put({ date: '2026-11-30', entries: [{ block: 'D', track: 'ai', refId: 'book-pmpp-4e', minutes: 45 }, { block: 'E', track: 'math', refId: 'mit-18-06', minutes: 30 }] });

    expect((await moveRetiredIds(database)).sort()).toEqual(['book-pmpp-4e', 'nvidia-dli-cuda']);
    expect(await database.itemStates.get('pmpp-book')).toMatchObject({ status: 'active', notes: 'Chapter 5' });
    expect(await database.itemStates.get('book-pmpp-4e')).toBeUndefined();
    // cmu-10-414 had progress of its own: it stays, and the old row's state is kept under its old id, never merged over it.
    expect(await database.itemStates.get('cmu-10-414')).toMatchObject({ status: 'active', unitsDone: ['hw1'] });
    expect(await database.itemStates.get('cmu-10-714')).toMatchObject({ status: 'done' });
    expect(await database.overrides.get(['resource', 'cert-dli-cuda-cpp'])).toMatchObject({ patch: { estHours: 10 } });
    expect(await database.overrides.get(['resource', 'nvidia-dli-cuda'])).toBeUndefined();
    expect((await database.dayLogs.get('2026-11-30'))!.entries.map((e) => e.refId)).toEqual(['pmpp-book', 'mit-18-06']);

    // A second start finds nothing to move.
    expect(await moveRetiredIds(database)).toEqual([]);
  });
});
