/**
 * The clickable roadmaps (data/maps/*.yaml): a field as a tree of stages and topics, each topic with what to learn
 * and the Library items that teach it. The app draws them on a canvas (src/screens/Maps.tsx); the assistant makes
 * personal ones of the same shape (OwnMapSchema in src/db/types.ts).
 *
 * Pure: the build, the validator, the app and the tests share it.
 */
import { z } from 'zod';

const Id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a slug').max(80);

/** The groups on #/maps, in order: software first. */
export const MAP_AREAS = ['software', 'ai', 'engineering', 'science', 'medicine', 'other'] as const;
export type MapArea = (typeof MAP_AREAS)[number];
export const MAP_AREA_LABEL: Readonly<Record<MapArea, string>> = {
  software: 'Software engineering',
  ai: 'AI and machine learning',
  engineering: 'Engineering',
  science: 'Science and mathematics',
  medicine: 'Medicine and life sciences',
  other: 'Business, languages and arts',
};

export const MapTopicSchema = z.strictObject({
  id: Id,
  title: z.string().min(2).max(60),
  /** What to be able to do or explain after it, in a sentence or two. */
  about: z.string().min(1).max(320).optional(),
  /** Library ids, the best first step first. */
  resources: z.array(Id).max(12),
  /** Worth knowing, not needed to go on. */
  optional: z.literal(true).optional(),
});
export type MapTopic = z.infer<typeof MapTopicSchema>;

export const MapSectionSchema = z.strictObject({
  id: Id,
  title: z.string().min(2).max(60),
  about: z.string().min(1).max(240).optional(),
  topics: z.array(MapTopicSchema).min(1).max(16),
});
export type MapSection = z.infer<typeof MapSectionSchema>;

export const MapSchema = z.strictObject({
  id: Id,
  title: z.string().min(2).max(70),
  area: z.enum(MAP_AREAS),
  summary: z.string().min(1).max(240),
  sections: z.array(MapSectionSchema).min(1).max(20),
});
export type RoadmapTree = z.infer<typeof MapSchema>;

export const topicsOfMap = (map: Pick<RoadmapTree, 'sections'>): MapTopic[] => map.sections.flatMap((s) => s.topics);

/** What the schema cannot see: ids used twice, and Library items that do not exist. */
export function mapProblems(map: RoadmapTree, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of map.sections) {
    for (const part of [s, ...s.topics]) {
      if (seen.has(part.id)) out.push(map.id + ': the id ' + part.id + ' is used twice');
      seen.add(part.id);
    }
    for (const t of s.topics) {
      for (const id of t.resources) if (!known.has(id)) out.push(map.id + '/' + t.id + ': there is no Library item ' + id);
      if (new Set(t.resources).size !== t.resources.length) out.push(map.id + '/' + t.id + ': lists an item twice');
    }
  }
  return out;
}
