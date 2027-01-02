/** Roadmaps of one's own (table `maps`, synced as maps/<id>.json) and the ticks on every roadmap. */
import { useLiveQuery } from 'dexie-react-hooks';
import { mapStateId } from '../lib/map-layout.ts';
import { today } from '../lib/dates.ts';
import type { RoadmapTree } from '../seed/maps.ts';
import { db } from './db.ts';
import type { AtlasDB } from './db.ts';
import { editItemState } from './state.ts';
import { OwnMapSchema } from './types.ts';
import type { OwnMap } from './types.ts';

export function useOwnMaps(): OwnMap[] | undefined {
  return useLiveQuery(async () => (await db.maps.toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.title.localeCompare(b.title)), []);
}

/** Saves a roadmap as a new one of the person's own, under an id not taken yet. */
export async function saveOwnMap(map: Omit<RoadmapTree, 'id'>, database: AtlasDB = db): Promise<OwnMap> {
  return database.transaction('rw', database.maps, async () => {
    const taken = new Set((await database.maps.toArray()).map((m) => m.id));
    const base = 'my-' + (map.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '') || 'roadmap');
    let id = base;
    for (let n = 2; taken.has(id); n++) id = base + '-' + n;
    const record = OwnMapSchema.parse({ ...map, id, createdAt: today() });
    await database.maps.put(record);
    return record;
  });
}

/** Removes one; returns it, for Undo. Its ticks stay, so an undone removal finds them. */
export async function deleteOwnMap(id: string, database: AtlasDB = db): Promise<OwnMap | undefined> {
  return database.transaction('rw', database.maps, async () => {
    const before = await database.maps.get(id);
    await database.maps.delete(id);
    return before;
  });
}

export async function restoreOwnMap(map: OwnMap, database: AtlasDB = db): Promise<void> {
  const { updatedAt: _u, deviceId: _d, ...rest } = map;
  await database.maps.put(rest);
}

/** Ticks a topic on or off; `done` sets it to that. */
export async function setTopicDone(mapId: string, topicId: string, done?: boolean, database: AtlasDB = db): Promise<void> {
  await editItemState(
    mapStateId(mapId),
    (state) => {
      const has = state.unitsDone.includes(topicId);
      if ((done ?? !has) === has) return state;
      return { ...state, unitsDone: has ? state.unitsDone.filter((u) => u !== topicId) : [...state.unitsDone, topicId] };
    },
    database,
  );
}
