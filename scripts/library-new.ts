/**
 * Checks a batch of new Library rows (a YAML file in data/resources/) before it is kept: no id and no link the
 * Library already has (its resource files and the reading queue, data/papers.yaml) (links compared without scheme, "www.", trailing slash, fragment or utm_ tags), no title twice, and a count
 * per track, type and level so the curator sees the batch's shape. The full schema check is `npm run validate:data`.
 *
 *   node scripts/library-new.ts data/resources/library-curated-biology.yaml
 *
 * Exits 1 on any duplicate. Used by the library curator (.claude/agents/library-curator.md).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parse } from 'yaml';

interface Row {
  id?: string;
  title?: string;
  url?: string | null;
  tracks?: string[];
  type?: string;
  level?: string;
  quality?: number;
}

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/library-new.ts data/resources/<file>.yaml');
  process.exit(2);
}

const dir = resolve('data/resources');
const target = resolve(file);
// The query stays (YouTube's ?list= and ?v= are the resource); only a fragment and tracking tags (utm_*) go.
const norm = (url: string): string => {
  const [base = '', query = ''] = url.trim().replace(/#.*$/, '').split('?');
  const kept = query
    .split('&')
    .filter((p) => p && !/^utm_/i.test(p))
    .join('&');
  const path = base
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
  return kept ? path + '?' + kept : path;
};
const titleKey = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const read = (path: string): Row[] => (parse(readFileSync(path, 'utf8')) as Row[] | null) ?? [];

// Everything the Library has, outside the batch.
const ids = new Map<string, string>();
const urls = new Map<string, string>();
const titles = new Map<string, string>();
// The resource files and the reading queue's papers (data/papers.yaml): a paper the queue holds is in the Library too.
const sources = [...readdirSync(dir).filter((n) => n.endsWith('.yaml')).map((n) => join(dir, n)), resolve('data/papers.yaml')];
for (const path of sources) {
  if (path === target) continue;
  const name = basename(path);
  for (const r of read(path)) {
    if (r.id) ids.set(r.id, name);
    if (r.url) urls.set(norm(r.url), name + ' (' + r.id + ')');
    if (r.title) titles.set(titleKey(r.title), name + ' (' + r.id + ')');
  }
}

const batch = read(target);
const problems: string[] = [];
const seenIds = new Set<string>();
const seenUrls = new Set<string>();
const count = { tracks: {} as Record<string, number>, types: {} as Record<string, number>, levels: {} as Record<string, number>, quality: {} as Record<string, number> };
const add = (m: Record<string, number>, k: string | number | undefined): void => {
  const key = String(k ?? 'none');
  m[key] = (m[key] ?? 0) + 1;
};

for (const r of batch) {
  const at = r.id ?? r.title ?? '?';
  if (r.id && ids.has(r.id)) problems.push(`${at}: id already in ${ids.get(r.id)}`);
  if (r.id && seenIds.has(r.id)) problems.push(`${at}: id twice in this batch`);
  if (r.id) seenIds.add(r.id);
  if (r.url) {
    const u = norm(r.url);
    if (urls.has(u)) problems.push(`${at}: link already in ${urls.get(u)}`);
    if (seenUrls.has(u)) problems.push(`${at}: link twice in this batch`);
    seenUrls.add(u);
  }
  if (r.title && titles.has(titleKey(r.title))) problems.push(`${at}: title already in ${titles.get(titleKey(r.title))} (check it is not the same work)`);
  for (const t of r.tracks ?? []) add(count.tracks, t);
  add(count.types, r.type);
  add(count.levels, r.level);
  add(count.quality, r.quality);
}

console.log(`${basename(target)}: ${batch.length} rows`);
console.log('  tracks  ' + JSON.stringify(count.tracks));
console.log('  types   ' + JSON.stringify(count.types));
console.log('  levels  ' + JSON.stringify(count.levels));
console.log('  quality ' + JSON.stringify(count.quality));
if (problems.length) {
  console.log(`\n${problems.length} duplicate${problems.length === 1 ? '' : 's'}:`);
  for (const p of problems) console.log('  - ' + p);
  process.exit(1);
}
console.log('\nno duplicates');
