/**
 * Where a roadmap's boxes sit on its canvas. Wide: the stages run down the middle and their topics branch to both
 * sides, as roadmap.sh draws them. Compact (a phone): the stages are full-width bars and the topics hang off a line
 * at the left, so the text is readable without zooming. Pure.
 */
import type { ItemStatus } from '../db/types.ts';
import type { MapSection, MapTopic, RoadmapTree } from '../seed/maps.ts';

export interface MapBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type MapNode = MapBox & ({ kind: 'section'; section: MapSection; index: number } | { kind: 'topic'; topic: MapTopic; sectionIndex: number });
export interface MapEdge {
  d: string;
  kind: 'spine' | 'branch' | 'optional';
}
export interface MapLayout {
  width: number;
  height: number;
  nodes: MapNode[];
  edges: MapEdge[];
}

const PAD = 16;
const WIDE = { topic: 236, section: 232, gap: 64, row: 14, block: 44 };
const COMPACT = { width: 344, indent: 40, row: 12, block: 32 };

/** A box's height for its words: about `perLine` characters fit on a line of 15 px text. */
function heightFor(title: string, perLine: number): number {
  let lines = 1;
  let room = perLine;
  for (const word of title.split(' ')) {
    if (word.length > room && room < perLine) {
      lines += 1;
      room = perLine;
    }
    room -= word.length + 1;
  }
  return 28 + lines * 20;
}

const stack = (topics: readonly MapTopic[], perLine: number, row: number): number => topics.reduce((h, t) => h + heightFor(t.title, perLine) + row, -row);

export function layoutMap(map: Pick<RoadmapTree, 'sections'>, compact: boolean): MapLayout {
  return compact ? layoutCompact(map) : layoutWide(map);
}

function layoutWide(map: Pick<RoadmapTree, 'sections'>): MapLayout {
  const nodes: MapNode[] = [];
  const edges: MapEdge[] = [];
  const middle = PAD + WIDE.topic + WIDE.gap;
  const right = middle + WIDE.section + WIDE.gap;
  const centre = middle + WIDE.section / 2;
  let y = PAD;
  let from: number | null = null;
  map.sections.forEach((section, index) => {
    // The first half on the left, the rest on the right: read down one side, then the other.
    const half = Math.ceil(section.topics.length / 2);
    const sides = [section.topics.slice(0, half), section.topics.slice(half)] as const;
    const heights = sides.map((s) => (s.length > 0 ? stack(s, 26, WIDE.row) : 0));
    const own = heightFor(section.title, 22) + 8;
    const block = Math.max(own, ...heights);
    const top = y + (block - own) / 2;
    if (from !== null) edges.push({ kind: 'spine', d: `M${centre} ${from}V${top}` });
    nodes.push({ kind: 'section', section, index, x: middle, y: top, w: WIDE.section, h: own });
    sides.forEach((topics, side) => {
      let at = y + (block - heights[side]!) / 2;
      for (const topic of topics) {
        const h = heightFor(topic.title, 26);
        const x = side === 0 ? PAD : right;
        nodes.push({ kind: 'topic', topic, sectionIndex: index, x, y: at, w: WIDE.topic, h });
        const start = side === 0 ? middle : middle + WIDE.section;
        const end = side === 0 ? x + WIDE.topic : x;
        const bend = (start + end) / 2;
        edges.push({ kind: topic.optional ? 'optional' : 'branch', d: `M${start} ${y + block / 2}C${bend} ${y + block / 2} ${bend} ${at + h / 2} ${end} ${at + h / 2}` });
        at += h + WIDE.row;
      }
    });
    from = top + own;
    y += block + WIDE.block;
  });
  return { width: right + WIDE.topic + PAD, height: y - WIDE.block + PAD, nodes, edges };
}

function layoutCompact(map: Pick<RoadmapTree, 'sections'>): MapLayout {
  const nodes: MapNode[] = [];
  const edges: MapEdge[] = [];
  const line = 20;
  let y = 8;
  let from: number | null = null;
  map.sections.forEach((section, index) => {
    const own = heightFor(section.title, 34) + 4;
    if (from !== null) edges.push({ kind: 'spine', d: `M${line} ${from}V${y}` });
    nodes.push({ kind: 'section', section, index, x: 4, y, w: COMPACT.width - 8, h: own });
    const trunk = y + own;
    let at = trunk + COMPACT.row + 2;
    let last = trunk;
    for (const topic of section.topics) {
      const h = heightFor(topic.title, 32);
      nodes.push({ kind: 'topic', topic, sectionIndex: index, x: COMPACT.indent, y: at, w: COMPACT.width - COMPACT.indent - 4, h });
      last = at + h / 2;
      edges.push({ kind: topic.optional ? 'optional' : 'branch', d: `M${line} ${last - 10}Q${line} ${last} ${line + 10} ${last}H${COMPACT.indent}` });
      at += h + COMPACT.row;
    }
    edges.push({ kind: 'spine', d: `M${line} ${trunk}V${last - 10}` });
    from = last - 10;
    y = at - COMPACT.row + COMPACT.block;
  });
  return { width: COMPACT.width, height: y - COMPACT.block + 8, nodes, edges };
}

/* ------------------------------------------------------------------ progress */

/** Where a roadmap's ticks are kept: one item state per roadmap, its topics as units, like the roadmap.sh lists. */
export const mapStateId = (mapId: string): string => 'map:' + mapId;

export type TopicState = 'todo' | 'started' | 'done';

/** Done is the person's own tick; started when an item under it is under way or finished. */
export function topicState(topic: MapTopic, done: ReadonlySet<string>, statusOf: (id: string) => ItemStatus | undefined): TopicState {
  if (done.has(topic.id)) return 'done';
  return topic.resources.some((id) => statusOf(id) === 'active' || statusOf(id) === 'done') ? 'started' : 'todo';
}

/** Ticked topics over all but the optional ones; ticking optional ones never takes it past the whole. */
export function mapProgress(map: Pick<RoadmapTree, 'sections'>, done: ReadonlySet<string>): { done: number; total: number } {
  const needed = map.sections.flatMap((s) => s.topics).filter((t) => !t.optional);
  const all = needed.length > 0 ? needed : map.sections.flatMap((s) => s.topics);
  return { done: all.filter((t) => done.has(t.id)).length, total: all.length };
}
