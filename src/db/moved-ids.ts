/**
 * Library rows that left /data for another row that covers the same thing (ATLAS-SWE, library v29 and v30): the PMPP
 * 4th edition for the 5th, and two curated duplicates with no link. A device that kept progress on one of them moves it
 * to the row that replaces it, once, never over progress the new row already has. The same pairs are in
 * data/library-aliases.json, for the data files written against the old ids.
 */
import { db } from './db.ts';
import type { AtlasDB } from './db.ts';
import type { EntityKind } from './types.ts';

export const MOVED_RESOURCE_IDS: Readonly<Record<string, string>> = {
  'book-pmpp-4e': 'pmpp-book',
  'cmu-10-714': 'cmu-10-414',
  'nvidia-dli-cuda': 'cert-dli-cuda-cpp',
};

/**
 * Moves a status, notes, progress or edit kept under an old id to its new id (unless the new id has its own), and time
 * logged against it. Runs at
 * every start (three lookups), so a state that arrives later through Sync moves too; the writes sync like any edit.
 * Resolves with the old ids it found anything under.
 */
export async function moveRetiredIds(database: AtlasDB = db, moves: Readonly<Record<string, string>> = MOVED_RESOURCE_IDS): Promise<string[]> {
  const moved = new Set<string>();
  await database.transaction('rw', [database.itemStates, database.overrides, database.dayLogs], async () => {
    for (const [from, to] of Object.entries(moves)) {
      // Where the new row has progress of its own, the old state stays under the old id, as on any removed row.
      const state = await database.itemStates.get(from);
      if (state && !(await database.itemStates.get(to))) {
        await database.itemStates.put({ ...state, refId: to });
        await database.itemStates.delete(from);
        moved.add(from);
      }
      const key: [EntityKind, string] = ['resource', from];
      const override = await database.overrides.get(key);
      if (override && !(await database.overrides.get(['resource', to]))) {
        await database.overrides.put({ ...override, id: to });
        await database.overrides.delete(key);
        moved.add(from);
      }
    }
    // Time logged against an old id counts for the new one. Only days that name one are written.
    const logs = await database.dayLogs.filter((log) => log.entries.some((e) => e.refId !== undefined && Object.hasOwn(moves, e.refId))).toArray();
    for (const log of logs) {
      for (const e of log.entries) if (e.refId !== undefined && Object.hasOwn(moves, e.refId)) moved.add(e.refId);
      await database.dayLogs.put({ ...log, entries: log.entries.map((e) => (e.refId !== undefined && Object.hasOwn(moves, e.refId) ? { ...e, refId: moves[e.refId]! } : e)) });
    }
  });
  return [...moved];
}
