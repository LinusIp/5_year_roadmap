import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { usePortfolio } from '../hooks/usePortfolio.ts';
import { matchesSearch } from '../lib/portfolio.ts';
import type { ReactNode } from 'react';
import { useCertStates } from '../db/credentials.ts';
import { usePaperStates } from '../db/state.ts';
import type { ItemStatus, PaperStatus } from '../db/types.ts';
import { useAtlas, useLibrary } from '../hooks/useAtlas.ts';
import type { Atlas } from '../hooks/useAtlas.ts';
import { useUnits } from '../hooks/useUnits.ts';
import { useCatalogueIndex, useChallengeEvents } from '../hooks/useCatalogue.ts';
import { groupLabel, HOUR_BUCKETS, KIND_LABEL, matchesFilter, solvedSet } from '../lib/catalogue/filters.ts';
import type { Filterable, HourBucket, LibraryFilter } from '../lib/catalogue/filters.ts';
import type { CatalogueEntry, CatalogueKind, Difficulty } from '../seed/catalogue.ts';
import { monthName, today } from '../lib/dates.ts';
import { buildIndex, search } from '../lib/search.ts';
import { navigate, useLocation, useQueryParam } from '../router/router.tsx';
import type { Unit } from '../seed/schema.ts';
import { Chips } from '../ui/Chips.tsx';
import type { Chip } from '../ui/Chips.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Header } from '../ui/Header.tsx';
import { DifficultyDots, IconTile, KindIcon, StatusIcon, TypeTile } from '../ui/glyphs.tsx';
import { tileDescription } from '../ui/StarRating.tsx';
import { byRating, passesRating, ratingFrom } from '../lib/rating.ts';
import { buildPaths, byFit, fitOf, inProgress, isCanon, PATH_ALIASES, priorityOf, shelfCounts, groupResults, shelfOf, upNext } from '../lib/library-home.ts';
import { isCertificate, QUICK_FILTERS, quickFilterOf, quickPicks } from '../lib/quick-filters.ts';
import type { QuickInput } from '../lib/quick-filters.ts';
import { inTime, timeFrom, TIMES, topicLabel, topicsFrom, topicsOf } from '../lib/smart-filters.ts';
import { buildPath } from '../router/paths.ts';
import { FilterSheet, optionLabel } from './library/FilterSheet.tsx';
import type { FacetCounts, FilterParam, FilterRow } from './library/FilterSheet.tsx';
import type { Fit } from '../lib/library-home.ts';
import type { ShelfKey } from '../lib/library-home.ts';
import { LibraryHome, SHELF_ICON } from './library/Home.tsx';
import { PathView } from './library/PathView.tsx';
import { ResearchView } from './library/ResearchView.tsx';

import { Button } from '../ui/Button.tsx';
import { Row, RowList } from '../ui/Row.tsx';
import { Screen } from '../ui/Screen.tsx';
import { SearchField } from '../ui/TextField.tsx';
import { AddResourceSheet } from './library/AddResourceSheet.tsx';
import { ItemSheet } from './parts/ItemSheet.tsx';
import { PickerSheet } from './parts/PickerSheet.tsx';
import { count, plural, shortTitle, unitShort } from './parts/text.ts';
import { PaperSheet } from './plan/PapersView.tsx';

/** One shelf's name, for its own page: "Courses", "Blogs to follow". */
const SHELF_TITLE: Record<ShelfKey, string> = { course: 'Courses', book: 'Books', paper: 'Papers', article: 'Articles', blog: 'Blogs to follow', tool: 'Tools', practice: 'Practice', project: 'Projects' };
const SHELF_NOUN: Record<ShelfKey, [string, string]> = { course: ['course', 'courses'], book: ['book', 'books'], paper: ['paper', 'papers'], article: ['article', 'articles'], blog: ['blog', 'blogs'], tool: ['tool', 'tools'], practice: ['practice item', 'practice items'], project: ['project', 'projects'] };
const PAPER_AS_ITEM: Record<PaperStatus, ItemStatus> = { queued: 'todo', reading: 'active', read: 'done', implemented: 'done' };
const PAPER_LABEL: Record<PaperStatus, string> = { queued: '', reading: 'Reading', read: 'Read', implemented: 'Implemented' };

interface Entry {
  kind: 'resource' | 'project' | 'paper' | 'catalogue';
  id: string;
  title: string;
  body: string;
  type: string;
  tracks: string[];
  status: ItemStatus;
  meta: string;
  trailing: string;
  /** For the default order: active first, then by when the plan starts it. */
  sortKey: string;
  /** Projects: what Library › Projects filters on. A curriculum project has no catalogue entry. */
  project?: Filterable;
  /** Resources and papers that have them: what the Level and Roadmap chips filter on (MORE-RESOURCES, ATLAS-LIBRARY). */
  level?: 'intro' | 'intermediate' | 'advanced' | undefined;
  roadmap?: string | undefined;
  /** Priority, year and level: the order of every list (ATLAS-LIBRARY). */
  fit: Fit;
  /** The quick filters it is in (src/lib/quick-filters.ts), by key: the rows under the shelves, `pick=` in the URL. */
  picks: string[];
  /** What the quick filters read (resources and papers): the areas of the open pick are computed from it. */
  quick?: QuickInput | undefined;
  /** Estimated hours; 0 is something to look things up in. */
  hours?: number | undefined;
  /** A paid book (the books round): a Paid badge, the Books shelf's Free / Paid chip, and out of Up next until owned. */
  paid: boolean;
  /** A certificate row (the plan gap fill): a Certificate badge, and Earned in its sheet. */
  certificate: boolean;
  /** Graded 5 by the quality pass (ATLAS-QUALITY-AUDIT): a Canon badge, and in the "Canon only" list. */
  canon: boolean;
  /** The curated rating (ATLAS-STAR-RATING), 1 to 5; none when the row has no grade. */
  quality?: number | undefined;
}

/** The order of every list but Projects' (ATLAS-LIBRARY): what is in progress, then by fit, done and dropped last. */
/** A row's type in one word, for its tile's description (ATLAS-STAR-RATING). */
const TYPE_NAME: Readonly<Record<string, string>> = { course: 'Course', book: 'Book', paper: 'Paper', article: 'Article', blog: 'Blog', tool: 'Tool', practice: 'Practice' };

const STATUS_RANK: Record<ItemStatus, number> = { active: 0, todo: 1, done: 2, dropped: 3 };
function byPlanFit(a: Entry, b: Entry): number {
  return STATUS_RANK[a.status] - STATUS_RANK[b.status] || byFit(a.fit, b.fit) || a.title.localeCompare(b.title);
}

/** "day 19", or "55%" when the units have no numbered names. */
function progressOf(id: string, unitsDone: string[], units: Record<string, Unit[]> | undefined): string | null {
  const list = units?.[id];
  if (!list || list.length === 0 || unitsDone.length === 0) return null;
  const done = new Set(unitsDone);
  const next = list.find((u) => !done.has(u.id));
  if (!next) return null;
  const short = unitShort(next.title);
  return short !== next.title ? short : Math.round((unitsDone.length / list.length) * 100) + '%';
}

function buildEntries(
  atlas: Atlas,
  units: Record<string, Unit[]> | undefined,
  paperStates: Map<string, { status: PaperStatus }>,
  catalogue: readonly CatalogueEntry[] | null,
  solved: ReadonlySet<string>,
): Entry[] {
  const { seed, states } = atlas;
  const thisYear = today().slice(0, 4);
  const startOf = new Map<string, string>();
  for (const item of [...seed.plan].sort((a, b) => a.order - b.order)) {
    const ref = item.resourceId ?? item.projectId!;
    const phase = seed.phases.find((p) => p.id === item.phaseId);
    if (phase && !startOf.has(ref)) startOf.set(ref, phase.start + ':' + item.block + ':' + String(item.order).padStart(5, '0'));
  }
  const when = (ref: string): string => {
    const start = startOf.get(ref);
    if (!start) return '';
    const [y, m] = start.split('-');
    return monthName(Number(m) - 1, true) + (y === thisYear ? '' : ' ' + y);
  };
  const trailingFor = (ref: string, status: ItemStatus): string => (status === 'active' ? 'Active' : status === 'done' ? 'Done' : status === 'dropped' ? 'Dropped' : when(ref));
  // A planned item fits the year of its phase; one off the plan, the year the Library gives it.
  const planYear = new Map<string, number>();
  for (const item of seed.plan) {
    const ref = item.resourceId ?? item.projectId!;
    const year = seed.phases.find((p) => p.id === item.phaseId)?.year;
    if (year && !planYear.has(ref)) planYear.set(ref, year);
  }
  const sortFor = (ref: string, status: ItemStatus, title: string): string =>
    (status === 'active' ? '0' : status === 'todo' && startOf.has(ref) ? '1' + startOf.get(ref) : status === 'todo' ? '2' : '3') + title.toLowerCase();

  const resources: Entry[] = seed.resources.map((r) => {
    const state = states.get(r.id);
    const status = state?.status ?? 'todo';
    const quick: QuickInput = { id: r.id, title: r.title, summary: r.summary, track: r.tracks[0], tags: r.tags, shelf: shelfOf(r) };
    return {
      kind: 'resource',
      id: r.id,
      title: r.short ?? shortTitle(r.title),
      body: [r.title, r.short ?? '', r.provider, r.summary ?? '', r.tracks.join(' '), (r.tags ?? []).join(' '), r.type, state?.notes ?? ''].join(' '),
      type: shelfOf(r),
      tracks: r.tracks,
      status,
      meta: [isCanon(r.quality) ? 'Canon' : null, isCertificate(r.id) ? 'Certificate' : null, r.cost === 'paid' ? 'Paid' : null, r.type === 'paper' && r.fromYear ? 'Year ' + r.fromYear : null, r.provider, r.estHours > 0 ? r.estHours + ' h' : null, progressOf(r.id, state?.unitsDone ?? [], units)].filter(Boolean).join(' · '),
      trailing: trailingFor(r.id, status),
      sortKey: sortFor(r.id, status, r.title),
      level: r.level,
      roadmap: r.roadmap,
      fit: { ...fitOf(r), year: planYear.get(r.id) ?? r.fromYear },
      picks: quickPicks(quick),
      quick,
      hours: r.estHours,
      paid: r.cost === 'paid',
      certificate: isCertificate(r.id),
      canon: isCanon(r.quality),
      quality: r.quality,
    };
  });
  const papers: Entry[] = seed.papers.map((p) => {
    const paperStatus = paperStates.get(p.id)?.status ?? 'queued';
    const status = PAPER_AS_ITEM[paperStatus];
    const quick: QuickInput = { id: p.id, title: p.title, summary: p.summary, track: p.tracks[0], shelf: 'paper' };
    return {
      kind: 'paper',
      id: p.id,
      title: p.short ?? p.title,
      body: [p.title, p.authors ?? '', p.note ?? '', p.summary ?? '', p.tracks.join(' '), String(p.year ?? '')].join(' '),
      type: 'paper',
      tracks: p.tracks,
      status,
      meta: [isCanon(p.quality) ? 'Canon' : null, p.fromYear ? 'Year ' + p.fromYear : null, p.authors, p.year].filter(Boolean).join(' · '),
      trailing: PAPER_LABEL[paperStatus],
      sortKey: (status === 'active' ? '0' : status === 'todo' ? '2' : '3') + p.title.toLowerCase(),
      level: p.level,
      roadmap: p.roadmap,
      fit: fitOf(p),
      picks: quickPicks(quick),
      quick,
      paid: false,
      certificate: false,
      canon: isCanon(p.quality),
      quality: p.quality,
    };
  });
  // Projects follow everything else in the default order ("5…"), so the list opens as it always has; the Projects
  // chip and search find them.
  const projects: Entry[] = seed.projects.map((p) => {
    const status = states.get(p.id)?.status ?? 'todo';
    return {
      kind: 'project',
      id: p.id,
      title: shortTitle(p.title),
      body: [p.title, p.brief, p.cadence, p.tracks.join(' ')].join(' '),
      type: 'project',
      tracks: p.tracks,
      status,
      meta: ['Curriculum ' + p.cadence, p.estHours + ' h'].join(' · '),
      trailing: trailingFor(p.id, status),
      sortKey: '5' + sortFor(p.id, status, p.title),
      fit: { priority: priorityOf(p), year: planYear.get(p.id) },
      project: { kind: 'curriculum', group: p.cadence, phaseId: p.phaseId, hours: p.estHours, tracks: p.tracks },
      picks: [],
      paid: false,
      certificate: false,
      canon: false,
    };
  });
  const fromCatalogue: Entry[] = (catalogue ?? []).map((e) => {
    const status: ItemStatus = e.kind === 'challenge' ? (solved.has(e.id) ? 'done' : 'todo') : (states.get(e.id)?.status ?? 'todo');
    const size = e.kind === 'challenge' ? e.estMinutes + ' min' : e.hours + ' h';
    const phase = e.phaseId ? seed.phases.find((p) => p.id === e.phaseId) : undefined;
    const entry: Entry = {
      kind: 'catalogue',
      picks: [],
      paid: false,
      certificate: false,
      canon: false,
      id: e.id,
      title: e.title,
      body: [e.title, e.kind, e.difficulty, e.group, groupLabel(e.group), e.tracks.join(' ')].join(' '),
      type: 'project',
      tracks: e.tracks,
      status,
      meta: [KIND_LABEL[e.kind] + ' · ' + e.difficulty, groupLabel(e.group), phase ? 'Year ' + phase.year : null, size].filter(Boolean).join(' · '),
      trailing: status === 'done' ? (e.kind === 'challenge' ? 'Solved' : 'Done') : status === 'active' ? 'Active' : '',
      sortKey: '5' + (status === 'active' ? '0' : status === 'done' ? '3' : '2') + e.title.toLowerCase(),
      fit: { priority: priorityOf(e), year: phase?.year },
      project: { kind: e.kind, difficulty: e.difficulty, group: e.group, hours: e.hours, tracks: e.tracks },
    };
    if (e.phaseId) entry.project!.phaseId = e.phaseId;
    if (e.level) entry.project!.level = e.level;
    return entry;
  });
  // In the Library's order, so that search, which keeps the order among equal matches, follows it too.
  return [...[...resources, ...papers].sort(byPlanFit), ...projects, ...fromCatalogue];
}

/**
 * The long list, windowed: only the rows near the viewport are rendered, the rest are padding of the same height.
 * Row heights are measured from the rendered rows, so the scrollbar and the window stay true. Rows differ a little
 * (a two-line meta, the stars under a tile): the height only ever grows, to the tallest average seen. A height that
 * followed each window could flip between two windows deep in a long list and never settle, re-rendering without end
 * (and starving the deferred search of a quiet moment).
 */
function VirtualList<T>({ items, keyOf, render, label }: { items: T[]; keyOf: (item: T) => string; render: (item: T) => ReactNode; label?: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [rowHeight, setRowHeight] = useState(61);
  const [range, setRange] = useState<[number, number]>([0, 40]);
  useEffect(() => {
    const update = (): void => {
      const list = ref.current;
      if (!list) return;
      const rows = [...list.querySelectorAll(':scope > li:not(:first-child)')];
      const measured = rows.length > 0 ? rows.reduce((sum, li) => sum + li.getBoundingClientRect().height, 0) / rows.length : rowHeight;
      const height = measured > rowHeight + 0.5 ? measured : rowHeight;
      if (height !== rowHeight) setRowHeight(height);
      const top = list.getBoundingClientRect().top + window.scrollY;
      const start = Math.max(0, Math.floor((window.scrollY - top) / height) - 10);
      const end = Math.min(items.length, start + Math.ceil(window.innerHeight / height) + 30);
      setRange((r) => (r[0] === start && r[1] === end ? r : [start, end]));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [items, rowHeight]);
  const [start, end] = [Math.min(range[0], items.length), Math.min(Math.max(range[1], 40), items.length)];
  return (
    <section className="tile mt-[18px] px-[18px] pb-2 pt-3.5">
      {label && <h2 className="section-label">{label}</h2>}
      <ul ref={ref} className="rows" style={{ paddingTop: start * rowHeight, paddingBottom: (items.length - end) * rowHeight }}>
        {items.slice(start, end).map((item) => (
          <ListKey key={keyOf(item)}>{render(item)}</ListKey>
        ))}
      </ul>
    </section>
  );
}

function ListKey({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

type FilterKey = 'kind' | 'difficulty' | 'group' | 'phase' | 'level' | 'hours';

const PROJECT_FILTERS: { key: FilterKey; label: string; show: (value: string, seed: Atlas['seed']) => string }[] = [
  { key: 'kind', label: 'Kind', show: (v) => (v === 'curriculum' ? 'Curriculum' : KIND_LABEL[v as CatalogueKind] + 's') },
  { key: 'difficulty', label: 'Difficulty', show: (v) => v.charAt(0).toUpperCase() + v.slice(1) },
  { key: 'group', label: 'Topic or domain', show: (v) => groupLabel(v) },
  { key: 'phase', label: 'Phase', show: (v, seed) => phaseName(v, seed) },
  { key: 'level', label: 'Level', show: (v) => 'Level ' + v },
  { key: 'hours', label: 'Hours', show: (v) => HOUR_BUCKETS.find((b) => b.key === v)?.label ?? v },
];

function phaseName(id: string, seed: Atlas['seed']): string {
  const p = seed.phases.find((x) => x.id === id);
  return p ? 'Year ' + p.year + ' · ' + p.title : id;
}

function filterOptions(key: FilterKey, seed: Atlas['seed'], catalogue: readonly CatalogueEntry[]): { value: string; label: string }[] {
  switch (key) {
    case 'kind':
      return [...(['challenge', 'build', 'case'] as const).map((k) => ({ value: k, label: KIND_LABEL[k] + 's' })), { value: 'curriculum', label: 'Curriculum projects' }];
    case 'difficulty':
      return (['easy', 'medium', 'advanced'] as const).map((d) => ({ value: d, label: d.charAt(0).toUpperCase() + d.slice(1) }));
    case 'group':
      return [...new Set(catalogue.map((e) => e.group))].sort().map((g) => ({ value: g, label: groupLabel(g) }));
    case 'phase':
      return seed.phases.map((p) => ({ value: p.id, label: phaseName(p.id, seed) }));
    case 'level':
      return [1, 2, 3, 4, 5].map((l) => ({ value: String(l), label: 'Level ' + l }));
    case 'hours':
      return HOUR_BUCKETS.map((b) => ({ value: b.key, label: b.label }));
  }
}

/**
 * Library: a search field, one Filters button with the filters in use beside it, and one flat list of everything in
 * the plan. A row opens its details in a sheet; `/library/:id` is that sheet's address.
 */
export function Library({ openId }: { openId?: string }) {
  const atlas = useAtlas();
  // The Library's long tail (ATLAS-LIBRARY) loads right after the first screen; the Library waits for it.
  const library = useLibrary(true);
  const units = useUnits();
  const paperStates = usePaperStates();
  const certStates = useCertStates();
  const { query: params } = useLocation();
  const [query, setQuery] = useQueryParam('q');
  const [typeParam, setType] = useQueryParam('type');
  // An address with a shelf that does not exist opens the Library itself.
  const type = typeParam && Object.hasOwn(SHELF_TITLE, typeParam) ? typeParam : null;
  const [track, setTrack] = useQueryParam('track');
  const [status, setStatus] = useQueryParam('status');
  const [paperId, setPaperId] = useQueryParam('paper');
  const [pathParam] = useQueryParam('path');
  // The quick filters (ATLAS-LIBRARY, src/lib/quick-filters.ts): a cluster across every shelf, in the URL like a shelf;
  // a filter with areas (Security & defence, Agents & MCP, Build & ship, the craft round's) has them as chips (`area=`).
  const [pickParam, setPick] = useQueryParam('pick');
  const quick = quickFilterOf(pickParam);
  const pick = quick?.key ?? null;
  const [area, setArea] = useQueryParam('area');
  // The Books shelf's Free / Paid chip (the books round); nothing pressed is All.
  const [cost, setCost] = useQueryParam('cost');
  const paidOnly = cost === 'paid' ? true : cost === 'free' ? false : null;
  // The star rating (ATLAS-STAR-RATING): a minimum rating narrows any list (All, ★3+, ★4+, ★5); "Canon only" (canon=1)
  // was ★5 and an old address becomes it. Sort: the plan's order, or the rating first.
  const [canon, setCanon] = useQueryParam('canon');
  const [ratingParam, setRating] = useQueryParam('rating');
  const minRating = ratingFrom(ratingParam, canon);
  useEffect(() => {
    if (canon === '1') {
      setCanon(null);
      if (!ratingParam) setRating('5');
    }
  }, [canon, ratingParam, setCanon, setRating]);
  const [sortParam, setSort] = useQueryParam('sort');
  const sortByRating = sortParam === 'rating';
  const [pickingSort, setPickingSort] = useState(false);
  // The Filters sheet (src/lib/smart-filters.ts): topics add up, time is how long a thing takes.
  const [topicsParam, setTopics] = useQueryParam('topics');
  const topics = topicsFrom(topicsParam);
  const [timeParam, setTime] = useQueryParam('time');
  const time = timeFrom(timeParam);
  const [filtering, setFiltering] = useState(false);
  // An old link to Electrical and embedded or Mechanical opens Electrical, mechanical & aerospace (ATLAS-LIBRARY).
  const pathId = pathParam ? (PATH_ALIASES[pathParam] ?? pathParam) : pathParam;
  const [draft, setDraft] = useState<string | null>(null);
  const [pickingTrack, setPickingTrack] = useState(false);
  const [adding, setAdding] = useState(false);
  // What the Add sheet opens with: the words of a search that found nothing.
  const [addTitle, setAddTitle] = useState('');
  const startAdding = (title = ''): void => {
    setAddTitle(title);
    setAdding(true);
  };
  // The Filters sheet belongs to the list under it: going to another page, or back, closes it. Setting a filter only
  // replaces the address (`navigate` with `replace` sends its own, untrusted, event), and keeps it open.
  useEffect(() => {
    const moved = (e: HashChangeEvent): void => {
      if (e.isTrusted) setFiltering(false);
    };
    window.addEventListener('hashchange', moved);
    return () => window.removeEventListener('hashchange', moved);
  }, []);
  // Library › Projects: the project filters, also in the URL.
  const [kind, setKind] = useQueryParam('kind');
  const [difficulty, setDifficulty] = useQueryParam('difficulty');
  const [group, setGroup] = useQueryParam('group');
  const [phaseParam, setPhase] = useQueryParam('phase');
  const [level, setLevel] = useQueryParam('level');
  const [hours, setHours] = useQueryParam('hours');
  // The shelves' and search's level and roadmap (MORE-RESOURCES, ATLAS-LIBRARY).
  const [paperLevel, setPaperLevel] = useQueryParam('lvl');
  const [roadmap, setRoadmap] = useQueryParam('roadmap');
  const [pickingRoadmap, setPickingRoadmap] = useState(false);
  const [picking, setPicking] = useState<null | 'kind' | 'difficulty' | 'group' | 'phase' | 'level' | 'hours'>(null);
  const catalogue = useCatalogueIndex();
  const events = useChallengeEvents();
  const solved = useMemo(() => solvedSet(events ?? []), [events]);

  const entries = useMemo(() => (atlas && paperStates && library ? buildEntries(atlas, units, paperStates, catalogue, solved) : []), [atlas, library, units, paperStates, catalogue, solved]);
  const index = useMemo(() => buildIndex(entries), [entries]);
  // A few thousand entries (ATLAS-LIBRARY): the search runs on a deferred query, so typing never waits for the results.
  const deferredQuery = useDeferredValue(query ?? '');
  const matched = useMemo(() => search(index, deferredQuery), [index, deferredQuery]);
  // The portfolio (ATLAS-PORTFOLIO, ATLAS-SWE) answers a search in a group of its own, every set, each project labelled
  // with its set (and its area in the catalogue); its chunk loads with the first search.
  const portfolio = usePortfolio(Boolean(deferredQuery));
  const portfolioHits = useMemo(
    () =>
      portfolio && deferredQuery
        ? portfolio.flatMap((set) =>
            [...set.projects]
              .sort((a, b) => a.number - b.number)
              .filter((p) => matchesSearch(p, deferredQuery))
              .map((project) => ({ project, set: set.title ?? 'Portfolio', area: set.specs?.find((s) => s.id === project.spec)?.title })),
          )
        : [],
    [portfolio, deferredQuery],
  );
  // The home's counts and line, once per change to the curriculum or the user's progress.
  const summary = useMemo(() => {
    if (!atlas) return null;
    const activeCount = inProgress(atlas.seed.resources, atlas.states, Infinity).length;
    const nextCount = upNext(buildPaths(atlas.seed, atlas.states), atlas.seed, 3, atlas.states).length;
    return {
      counts: shelfCounts(atlas.seed, catalogue?.length ?? 0),
      homeSub: count(activeCount) + ' in progress · ' + count(atlas.seed.resources.length + atlas.seed.papers.length) + ' resources' + (nextCount > 0 ? ' · ' + count(nextCount) + ' up next' : ''),
    };
  }, [atlas, catalogue]);
  // The quick filters' counts, for the rows on the home: once per change to the entries.
  // The areas of the open pick, per entry of the pick (computed once per pick; the chips count them, the list filters by them).
  const pickAreas = useMemo(() => {
    if (!pick || !quick?.areasOf) return null;
    const areasOf = quick.areasOf;
    return new Map(entries.filter((e) => e.quick && e.picks.includes(pick)).map((e) => [e.id, areasOf(e.quick!)]));
  }, [entries, pick, quick]);
  const pickArea = area && pickAreas ? pickAreas : null;
  const quickCounts = useMemo(() => QUICK_FILTERS.map((f) => ({ key: f.key, label: f.label, icon: f.icon, tone: f.tone, count: entries.filter((e) => e.picks.includes(f.key)).length })), [entries]);

  if (!atlas || !paperStates || !certStates || !library || !summary) {
    return (
      <Screen title="Library">
        <Header title="Library" />
      </Screen>
    );
  }

  const { seed } = atlas;
  const text = draft ?? query ?? '';
  const projectFilter: LibraryFilter = {
    kind: kind as LibraryFilter['kind'],
    difficulty: difficulty as Difficulty | null,
    group,
    phaseId: phaseParam,
    level: level ? Number(level) : null,
    hours: hours as HourBucket | null,
  };
  const projectFiltersOn = Boolean(kind || difficulty || group || phaseParam || level || hours);
  const matchesProject = (e: Entry): boolean => !projectFiltersOn || (e.project ? matchesFilter(e.project, projectFilter) : false);
  // Each filter on its own, so the sheet can count what an option would leave with every other filter as it is.
  const tests: Record<FilterParam | 'topics' | 'rest', (e: Entry) => boolean> = {
    type: (e) => !type || e.type === type,
    cost: (e) => paidOnly === null || e.paid === paidOnly,
    status: (e) => !status || e.status === status,
    lvl: (e) => !paperLevel || e.level === paperLevel,
    time: (e) => !time || (e.hours !== undefined && inTime(e.hours, time)),
    topics: (e) => topics.length === 0 || (e.quick !== undefined && topics.every((k) => topicsOf(e.quick!).has(k))),
    rating: (e) => passesRating(e.quality, minRating),
    rest: (e) => (!pick || e.picks.includes(pick)) && (!pickArea || pickArea.get(e.id)?.includes(area!) === true) && (!track || e.tracks.includes(track)) && (!roadmap || e.roadmap === roadmap) && matchesProject(e),
  };
  const without = (skip: keyof typeof tests): Entry[] => {
    const rest = Object.entries(tests).filter(([k]) => k !== skip).map(([, test]) => test);
    return matched.filter((e) => rest.every((test) => test(e)));
  };
  const filtered = matched.filter((e) => Object.values(tests).every((test) => test(e)));
  const facets = (): FacetCounts => {
    const tally = (param: FilterParam, keys: (e: Entry) => readonly string[]): Record<string, number> => {
      const n: Record<string, number> = {};
      for (const e of without(param)) for (const k of keys(e)) n[k] = (n[k] ?? 0) + 1;
      return n;
    };
    const byTopic = new Map<string, number>();
    for (const e of filtered) if (e.quick) for (const k of topicsOf(e.quick)) byTopic.set(k, (byTopic.get(k) ?? 0) + 1);
    return {
      type: tally('type', (e) => [e.type]),
      cost: tally('cost', (e) => [e.paid ? 'paid' : 'free']),
      status: tally('status', (e) => [e.status]),
      lvl: tally('lvl', (e) => (e.level ? [e.level] : [])),
      time: tally('time', (e) => (e.hours === undefined ? [] : TIMES.filter((x) => inTime(e.hours!, x.key)).map((x) => x.key))),
      rating: tally('rating', (e) => (['3', '4', '5'] as const).filter((min) => passesRating(e.quality, min))),
      topics: byTopic,
    };
  };
  // Every shelf but Projects reads by fit: in progress first, then priority, year and level (ATLAS-LIBRARY). Projects
  // keep their order: the plan's first, then the catalogue.
  const results = sortByRating && type !== 'project' ? [...filtered].sort((a, b) => byRating(a.fit, b.fit) || a.title.localeCompare(b.title)) : deferredQuery ? filtered : type === 'project' ? [...filtered].sort((a, b) => a.sortKey.localeCompare(b.sortKey)) : filtered;
  const trackName = seed.tracks.find((t) => t.id === track)?.name;
  const keep = params.toString();
  const open = (entry: Entry): void => {
    if (entry.kind === 'paper') setPaperId(entry.id, { replace: false });
    else if (entry.kind === 'catalogue' && entry.project?.kind === 'challenge') navigate('/challenge/' + entry.id);
    else navigate('/library/' + entry.id + (keep ? '?' + keep : ''));
  };
  const clear = (): void => {
    for (const set of [setQuery, setType, setTrack, setStatus, setKind, setDifficulty, setGroup, setPhase, setLevel, setHours, setPaperLevel, setRoadmap, setPick, setArea, setTopics, setTime, setCost]) set(null);
    setCanon(null);
    setRating(null);
    setSort(null);
    setDraft(null);
  };

  const shelf = (type as ShelfKey | null) ?? null;
  // Level, rating and roadmap narrow a search in place; with nothing searched for, they open the list.
  const filtersOn = Boolean(type || track || status || projectFiltersOn || pick || paidOnly !== null || topics.length || time || (!query && (paperLevel || minRating || roadmap)));
  // The deferred query switches home to results too, so the first keystroke only updates the field.
  const mode: 'home' | 'path' | 'search' | 'shelf' = pathId ? 'path' : deferredQuery && !filtersOn ? 'search' : filtersOn ? 'shelf' : 'home';
  const { counts, homeSub } = summary;
  const goShelf = (key: ShelfKey): void => navigate('/library?type=' + key + (query ? '&q=' + encodeURIComponent(query) : ''), { replace: false });

  const row = (entry: Entry): ReactNode => (
    <Row
      key={entry.kind + entry.id}
      height={60}
      icon={
        entry.project ? (
          <KindIcon kind={entry.project.kind === 'curriculum' ? (entry.project.group === 'weekly' ? 'build' : 'case') : entry.project.kind} />
        ) : (
          <TypeTile icon={SHELF_ICON[entry.type as ShelfKey] ?? 'course'} tone={entry.kind === 'paper' || entry.type === 'paper' || entry.type === 'blog' || entry.type === 'practice' ? 'ice' : 'blue'} quality={entry.quality} />
        )
      }
      describe={entry.project ? undefined : tileDescription(TYPE_NAME[entry.type] ?? 'Resource', entry.quality)}
      title={entry.title}
      meta={
        entry.project?.difficulty ? (
          <>
            <DifficultyDots difficulty={entry.project.difficulty} /> {entry.meta}
          </>
        ) : (
          entry.meta
        )
      }
      trailing={
        entry.trailing ? (
          <>
            {entry.status === 'done' && <StatusIcon status="done" />}
            <span className={entry.status === 'active' ? 'font-semibold text-blue-deep' : ''}>{entry.trailing}</span>
          </>
        ) : undefined
      }
      onClick={() => open(entry)}
    />
  );

  const searchField = (
    <SearchField
      className="mt-4"
      label={shelf ? 'Search ' + SHELF_TITLE[shelf].toLowerCase() : quick ? quick.search : 'Search the library'}
      placeholder={shelf ? 'Search ' + SHELF_TITLE[shelf].toLowerCase() : quick ? quick.search : 'Search courses, books, papers'}
      searchBox
      value={text}
      onChange={(v) => {
        setDraft(v);
        setQuery(v.trim() ? v : null);
      }}
    />
  );

  // One Filters button, then only the filters in use; a tap takes one off. The shelf or quick filter a page is named
  // after is the page itself, not a filter on it.
  const roadmapName = seed.roadmaps.find((r) => r.id === roadmap)?.title;
  const projectValues = { kind, difficulty, group, phase: phaseParam, level, hours };
  const setProject = { kind: setKind, difficulty: setDifficulty, group: setGroup, phase: setPhase, level: setLevel, hours: setHours };
  const inUse: { key: string; label: string; off: () => void }[] = [
    ...(shelf && quick ? [{ key: 'pick', label: quick.label, off: () => { setPick(null); setArea(null); } }] : []),
    ...(paperLevel ? [{ key: 'lvl', label: optionLabel('lvl', paperLevel), off: () => setPaperLevel(null) }] : []),
    ...(time ? [{ key: 'time', label: optionLabel('time', time), off: () => setTime(null) }] : []),
    ...(paidOnly !== null ? [{ key: 'cost', label: paidOnly ? 'Paid' : 'Free', off: () => setCost(null) }] : []),
    ...(minRating ? [{ key: 'rating', label: optionLabel('rating', minRating), off: () => setRating(null) }] : []),
    ...(status ? [{ key: 'status', label: optionLabel('status', status), off: () => setStatus(null) }] : []),
    ...(track ? [{ key: 'track', label: trackName ?? track, off: () => setTrack(null) }] : []),
    ...(roadmap ? [{ key: 'roadmap', label: roadmapName ?? roadmap, off: () => setRoadmap(null) }] : []),
    ...PROJECT_FILTERS.flatMap((f) => (projectValues[f.key] ? [{ key: 'project-' + f.key, label: f.show(projectValues[f.key]!, seed), off: () => setProject[f.key](null) }] : [])),
    ...topics.map((k) => ({ key: 'topic-' + k, label: topicLabel(k), off: () => setTopics(topics.filter((x) => x !== k).join(',') || null) })),
  ];
  const filtersChip: Chip = { key: 'filters', label: 'Filters', count: inUse.length || undefined, pressed: false, chevron: true, onClick: () => setFiltering(true) };
  const filterChips = (
    <div className="mt-3">
      <Chips
        label="Filters in use"
        items={[
          filtersChip,
          ...inUse.map((f): Chip => ({ key: f.key, label: f.label, pressed: true, removes: true, onClick: f.off })),
          ...(sortByRating ? [{ key: 'sort', label: 'Highest rated first', pressed: true, removes: true, onClick: () => setSort(null) }] : []),
        ]}
      />
    </div>
  );
  const filterRows: FilterRow[] = [
    { key: 'track', label: 'Track', value: trackName ?? 'Every track', on: Boolean(track), onOpen: () => setPickingTrack(true) },
    ...(type === 'project'
      ? []
      : [
          { key: 'roadmap', label: 'Roadmap', value: roadmapName ?? 'Every roadmap', on: Boolean(roadmap), onOpen: () => setPickingRoadmap(true) },
          { key: 'sort', label: 'Sort', value: sortByRating ? 'Highest rated first' : 'Plan order', on: sortByRating, onOpen: () => setPickingSort(true) },
        ]),
    ...PROJECT_FILTERS.filter((f) => type === 'project' || projectValues[f.key]).map((f) => ({ key: f.key, label: f.label, value: projectValues[f.key] ? f.show(projectValues[f.key]!, seed) : 'Any', on: Boolean(projectValues[f.key]), onOpen: () => setPicking(f.key) })),
  ];
  const addAction = <Button variant="icon" icon="plus" label="Add a resource" onClick={() => startAdding()} />;

  // Nothing found: say what was searched for, and the ways on.
  const searched = (query ?? '').trim();
  const clearSearch = (): void => {
    setQuery(null);
    setDraft(null);
  };
  const clearFilters = (): void => {
    for (const set of [setTrack, setStatus, setKind, setDifficulty, setGroup, setPhase, setLevel, setHours, setPaperLevel, setRoadmap, setTopics, setTime, setRating, setArea]) set(null);
    // On a page named after them they are the page; "paid" and "free" are always a filter.
    setCost(null);
    // A quick filter inside a shelf is a filter on it; on its own it is the page.
    if (shelf) setPick(null);
  };
  const narrowed = inUse.length > 0 || Boolean(area);
  const nothing = (
    <EmptyState
      action={
        <div className="flex flex-wrap justify-center gap-2">
          {searched && <Button onClick={clearSearch}>Clear search</Button>}
          {narrowed && <Button onClick={clearFilters}>Clear filters</Button>}
          {searched && (
            <Button icon="plus" onClick={() => startAdding(searched)}>
              Add it yourself
            </Button>
          )}
        </div>
      }
    >
      {searched ? 'No results for “' + searched + '”' + (narrowed ? ' with these filters.' : '.') : 'Nothing matches these filters.'}
    </EmptyState>
  );

  // A shelf's line: how many it holds and how many are active.
  const shelfTotal = shelf ? entries.filter((e) => e.type === shelf).length : pick ? entries.filter((e) => e.picks.includes(pick)).length : entries.length;
  const shelfActive = shelf ? entries.filter((e) => e.type === shelf && e.status === 'active').length : 0;

  return (
    <Screen title="Library">
      {mode === 'path' && pathId === 'research' && <ResearchView atlas={atlas} onOpen={(id) => navigate('/library/' + id + (keep ? '?' + keep : ''))} onOpenPaper={(id) => setPaperId(id, { replace: false })} />}
      {mode === 'path' && pathId && pathId !== 'research' && <PathView atlas={atlas} pathId={pathId} onOpen={(id) => navigate('/library/' + id + (keep ? '?' + keep : ''))} onOpenPaper={(id) => setPaperId(id, { replace: false })} />}

      {/* Home and search share one header and one search box, so typing the first letter keeps focus. */}
      {(mode === 'home' || mode === 'search') && (
        <>
          <Header title="Library" sub={mode === 'home' ? homeSub : plural(results.length, 'match', 'matches')} actions={addAction} />
          {searchField}
          {mode === 'search' && filterChips}
          {/* The quick filters (ATLAS-LIBRARY) as the mockup's chips, each in a lane's tint with its count. */}
          {mode === 'home' && (
            <div className="mt-2.5">
              <Chips label="Quick filters" items={[filtersChip, ...quickCounts.map((q, i) => ({ key: q.key, label: q.label, count: count(q.count), lane: i % 5, pressed: false, onClick: () => navigate('/library?pick=' + q.key, { replace: false }) }))]} />
            </div>
          )}
          {mode === 'home' ? (
            <LibraryHome
              atlas={atlas}
              units={units}
              counts={counts}
              today={today()}
              onOpen={(id) => navigate('/library/' + id)}
              onPath={(id) => navigate('/library?path=' + id, { replace: false })}
              onShelf={goShelf}
            />
          ) : results.length === 0 && portfolioHits.length === 0 ? (
            nothing
          ) : (
            <>
            {portfolioHits.length > 0 && (
              <RowList label={'Portfolio · ' + portfolioHits.length} className="mt-[18px]">
                {portfolioHits.map(({ project: p, set, area }) => (
                  <Row key={p.id} icon={<IconTile icon="trophy" lane={2} />} title={p.title} meta={'Portfolio · ' + set + ' · ' + (area ? area + ' · ' : 'project ' + p.number + ' · ') + p.stack.join(', ')} to={'/portfolio/' + p.id} chevron />
                ))}
              </RowList>
            )}
            {groupResults(results.map((e) => ({ ...e, shelf: e.type as ShelfKey }))).map((g) => (
              <RowList key={g.shelf} label={SHELF_TITLE[g.shelf] + ' · ' + g.total} className="mt-[18px]">
                {g.items.map((e) => row(e))}
                {g.total > g.items.length && <Row title={'Show all ' + g.total} chevron height={44} onClick={() => goShelf(g.shelf)} />}
              </RowList>
            ))}
            </>
          )}
        </>
      )}

      {mode === 'shelf' && (
        <>
          <Header
            title={shelf ? SHELF_TITLE[shelf] : quick ? quick.label : 'Library'}
            sub={shelf ? plural(shelfTotal, ...SHELF_NOUN[shelf]) + (shelfActive > 0 ? ' · ' + shelfActive + ' active' : '') : quick ? plural(shelfTotal, 'resource', 'resources') + ' ' + quick.sub : plural(results.length, 'match', 'matches')}
            back={<Button variant="icon" icon="chevronLeft" label="Back to the Library" to="/library" />}
            actions={addAction}
          />
          {searchField}
          {filterChips}
          {quick?.areas && pickAreas && (
            <div className="mt-2">
              <Chips
                label="Area"
                items={quick.areas.map((a) => ({ key: a.key, label: a.label, count: [...pickAreas.values()].filter((v) => v.includes(a.key)).length, pressed: area === a.key, onClick: () => setArea(area === a.key ? null : a.key) }))}
              />
            </div>
          )}
          {results.length === 0 ? (
            nothing
          ) : (
            <VirtualList items={results} label={count(results.length) + ' of ' + count(shelfTotal)} keyOf={(entry) => entry.kind + entry.id} render={row} />
          )}
        </>
      )}

      <ItemSheet atlas={atlas} id={openId ?? null} onClose={() => navigate('/library' + (keep ? '?' + keep : ''))} />
      <PaperSheet paper={paperId ? (seed.papers.find((p) => p.id === paperId) ?? null) : null} state={paperId ? paperStates.get(paperId) : undefined} onClose={() => setPaperId(null)} />
      <AddResourceSheet key={addTitle} open={adding} startTitle={addTitle} onClose={() => setAdding(false)} seed={seed} />
      <FilterSheet
        open={filtering}
        total={results.length}
        values={{ type, cost, status, lvl: paperLevel, time, rating: minRating }}
        topics={topics}
        counts={filtering ? facets() : null}
        rows={filterRows}
        projects={type === 'project'}
        onSet={(param, value) => ({ type: setType, cost: setCost, status: setStatus, lvl: setPaperLevel, time: setTime, rating: setRating })[param](value)}
        onTopics={(next) => setTopics(next.length ? next.join(',') : null)}
        onPreset={(set) => {
          setDraft(null);
          navigate(buildPath('/library', { ...set }), { replace: true });
        }}
        onClear={clear}
        onClose={() => setFiltering(false)}
      />
      <PickerSheet
        open={pickingTrack}
        title="Track"
        searchLabel="Search tracks"
        value={track}
        clearLabel="Every track"
        options={seed.tracks.map((t) => ({ value: t.id, label: t.name, keywords: t.summary }))}
        onPick={(v) => setTrack(v)}
        onClose={() => setPickingTrack(false)}
      />
      <PickerSheet
        open={pickingRoadmap}
        title="Roadmap"
        searchLabel="Search roadmaps"
        value={roadmap}
        clearLabel="Every roadmap"
        options={seed.roadmaps.map((r) => ({ value: r.id, label: r.title + ' (roadmap.sh)' }))}
        onPick={(v) => setRoadmap(v)}
        onClose={() => setPickingRoadmap(false)}
      />
      <PickerSheet
        open={pickingSort}
        title="Sort"
        searchLabel="Search sort orders"
        value={sortByRating ? 'rating' : null}
        clearLabel="Plan order: priority, then rating, year and level"
        options={[{ value: 'rating', label: 'Rating (high → low)' }]}
        onPick={(v) => setSort(v)}
        onClose={() => setPickingSort(false)}
      />
      {picking && (
        <PickerSheet
          open
          title={PROJECT_FILTERS.find((f) => f.key === picking)!.label}
          searchLabel={'Search ' + PROJECT_FILTERS.find((f) => f.key === picking)!.label.toLowerCase()}
          value={projectValues[picking]}
          clearLabel="Any"
          options={filterOptions(picking, seed, catalogue ?? [])}
          onPick={(v) => setProject[picking](v)}
          onClose={() => setPicking(null)}
        />
      )}
    </Screen>
  );
}
