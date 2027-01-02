/** Reads the clickable roadmaps, data/maps/<id>.yaml, and checks each against the Library. Node only. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_SCHEMA, load } from 'js-yaml';
import { MAP_AREAS, MapSchema, mapProblems } from '../../src/seed/maps.ts';
import type { RoadmapTree } from '../../src/seed/maps.ts';
import type { Seed } from '../../src/seed/schema.ts';
import { DATA_DIR } from './load-seed.ts';

export function loadMaps(seed: Pick<Seed, 'resources' | 'papers' | 'projects'>, dir = join(DATA_DIR, 'maps')): { maps: RoadmapTree[]; errors: string[] } {
  const maps: RoadmapTree[] = [];
  const errors: string[] = [];
  if (!existsSync(dir)) return { maps, errors };
  const known = new Set([...seed.resources, ...seed.papers, ...seed.projects].map((x) => x.id));
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort()) {
    let raw: unknown;
    try {
      raw = load(readFileSync(join(dir, file), 'utf8'), { schema: CORE_SCHEMA });
    } catch (err) {
      errors.push('maps/' + file + ': ' + (err instanceof Error ? err.message : String(err)));
      continue;
    }
    const parsed = MapSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push(...parsed.error.issues.slice(0, 20).map((i) => 'maps/' + file + ': ' + i.path.join('.') + ': ' + i.message));
      continue;
    }
    if (parsed.data.id + '.yaml' !== file) errors.push('maps/' + file + ': the id must be the file name');
    if (parsed.data.id.startsWith('my-')) errors.push('maps/' + file + ': ids starting with my- are for people\'s own roadmaps');
    errors.push(...mapProblems(parsed.data, known));
    maps.push(parsed.data);
  }
  maps.sort((a, b) => MAP_AREAS.indexOf(a.area) - MAP_AREAS.indexOf(b.area) || a.title.localeCompare(b.title));
  return { maps, errors };
}
