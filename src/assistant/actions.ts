/**
 * What the assistant can do in the app itself, besides plan changes (tools.ts): read progress and roadmaps, open
 * screens, log time and sleep, run the timer, tick items and topics, remember things about the person, add their own
 * resources, and draw up a roadmap.
 *
 * Two rules. Small, reversible things happen at once and come with an Undo in the chat; anything that reshapes
 * something (a plan, a roadmap) is a preview until the person taps Apply. And there is no tool at all for what
 * cannot be taken back: deleting the account or its data, secrets, sync and sign-in.
 */
import { SHELVES } from '../lib/library-home.ts';
import { TIMES, TOPICS, topicsFrom } from '../lib/smart-filters.ts';
import { addCustomEntity, deleteCustomEntity, slugifyId, undoLastPlanEdit } from '../db/edits.ts';
import { db } from '../db/db.ts';
import { setTopicDone } from '../db/maps.ts';
import { forget, remember, restoreMemories } from '../db/memory.ts';
import { restoreNight, saveNight } from '../db/sleep.ts';
import { setItemStatus } from '../db/state.ts';
import { startTimer, stopTimer } from '../db/timer.ts';
import type { OwnMap, Theme, UserItemState } from '../db/types.ts';
import { THEMES } from '../db/types.ts';
import { addEntry, editLog, readLog, removeEntry, totalMinutes } from '../lib/logs.ts';
import { mapProgress, mapStateId } from '../lib/map-layout.ts';
import { addDays } from '../lib/dates.ts';
import { plannedFor } from '../lib/day-plan.ts';
import { streak } from '../lib/streaks.ts';
import { navigate } from '../router/router.tsx';
import { buildPath } from '../router/paths.ts';
import { saveSettings } from '../screens/settings/shared.tsx';
import { loadMaps } from '../seed/index.ts';
import { MAP_AREAS, MapSchema, mapProblems, topicsOfMap } from '../seed/maps.ts';
import type { RoadmapTree } from '../seed/maps.ts';
import { RESOURCE_TYPES, ResourceSchema } from '../seed/schema.ts';
import type { BlockId, TrackId } from '../seed/schema.ts';
import type { AssistantContext } from './tools.ts';

/** What a tool did: what the model is told, what the chat shows, and how to take it back. */
export interface Outcome {
  result: Record<string, unknown>;
  /** A line in the chat: "Logged 45 min of Python". */
  said?: string;
  undo?: () => Promise<unknown>;
  /** A roadmap to preview. */
  roadmap?: Omit<RoadmapTree, 'id'>;
}

const S = (description: string, more: object = {}): object => ({ type: 'STRING', description, ...more });
const fn = (name: string, description: string, properties: Record<string, object>, required: string[] = []): object => ({
  name,
  description,
  parameters: { type: 'OBJECT', properties, required },
});

/** Every screen the assistant may open, and the address parameters each understands. */
export const SCREENS = {
  today: '/',
  plan: '/plan',
  calendar: '/calendar',
  library: '/library',
  roadmaps: '/maps',
  quiz: '/quiz',
  stats: '/stats',
  activity: '/activity',
  focus: '/focus',
  sleep: '/sleep',
  reviews: '/reviews',
  portfolio: '/portfolio',
  internships: '/internships',
  blog: '/blog',
  scenes: '/scenes',
  settings: '/settings',
  memory: '/memory',
} as const;

export const ACTION_TOOLS: object[] = [
  fn('get_progress', "How they are doing: today's blocks and minutes, the running timer, minutes per day and per track, streak, items in progress, sleep. Use it before advising on pace or saying what to do next.", {
    days: { type: 'INTEGER', description: 'How many days back, 1 to 60 (default 7).' },
  }),
  fn('get_roadmaps', 'The clickable roadmaps (fields as trees of topics). Without an id: the list with progress. With an id: its sections and topics with ids, Library resources and what is done.', { id: S('A roadmap id from the list.') }),
  fn('open_screen', 'Opens a screen of the app for them. For the Library, `search` and the filters narrow what it shows. They leave the chat screen (the chat is kept), so do it only when they ask to see or open something.', {
    screen: S('Which screen.', { enum: Object.keys(SCREENS) }),
    id: S('library: a refId to open. roadmaps: a roadmap id.'),
    search: S('library: words to search for. quiz: a topic to be quizzed on.'),
    track: S('library: a track id.'),
    kind: S('library: a kind.', { enum: SHELVES.map((s) => s.key) }),
    topics: { type: 'ARRAY', items: { type: 'STRING', enum: TOPICS.map((x) => x.key) }, description: 'library: topics it must be about, all of them. One or two at most.' },
    time: S('library: how long it takes. short up to 2 h, day 2 to 10, weeks 10 to 40, months over 40, reference to look things up.', { enum: TIMES.map((x) => x.key) }),
    cost: S('library: free or paid.', { enum: ['free', 'paid'] }),
    rating: S('library: at least this many stars.', { enum: ['3', '4', '5'] }),
    level: S('library: a level.', { enum: ['intro', 'intermediate', 'advanced'] }),
  }, ['screen']),
  fn('set_item_status', 'Marks a Library item or project as started, done, or back to not started.', { refId: S('A refId.'), status: S('The new status.', { enum: ['todo', 'active', 'done'] }) }, ['refId', 'status']),
  fn('set_topic_done', 'Ticks a roadmap topic as done, or unticks it.', { roadmapId: S('The roadmap id.'), topicId: S('The topic id.'), done: { type: 'BOOLEAN' } }, ['roadmapId', 'topicId', 'done']),
  fn('log_time', 'Logs study time they say they did. Give a refId when it was a Library item, or a block id.', {
    minutes: { type: 'INTEGER', description: '1 to 720.' },
    refId: S('What they studied.'),
    block: S('A block id from the schedule, such as A.'),
    date: S('YYYY-MM-DD, default today. Not in the future.'),
    note: S('A few words on what it was.'),
  }, ['minutes']),
  fn('timer', 'Starts the study timer on a block or item, or stops it (which logs the minutes).', { action: S('What to do.', { enum: ['start', 'stop'] }), refId: S('start: the item to study.'), block: S('start: a block id.') }, ['action']),
  fn('log_sleep', 'Logs a night of sleep under the date they woke up.', {
    date: S('The wake-up date, YYYY-MM-DD, default today.'),
    bed: S('Bedtime, HH:MM, 24-hour.'),
    wake: S('Wake-up time, HH:MM.'),
    rested: { type: 'INTEGER', description: 'How rested, 0 awful to 4 great, if they said.' },
  }, ['bed', 'wake']),
  fn('set_theme', 'Switches the app between light, dark and following the device.', { theme: S('The theme.', { enum: [...THEMES] }) }, ['theme']),
  fn('add_resource', 'Adds a resource of their own to the Library: only one they named or whose link they gave you. Never invent a link; leave url out if they gave none.', {
    title: S('Its title.'),
    type: S('What it is.', { enum: [...RESOURCE_TYPES] }),
    url: S('The link they gave, starting https://.'),
    provider: S('Who made it.'),
    track: S('A track id from the overview.'),
    level: S('Its level.', { enum: ['intro', 'intermediate', 'advanced'] }),
    hours: { type: 'NUMBER', description: 'About how long it takes.' },
  }, ['title', 'type', 'track']),
  fn('make_roadmap', 'Draws up a roadmap of their own (a clickable tree: sections in order, each with topics, each topic with Library resources) and shows it as a preview with an Apply button. Search the Library first, topic by topic, and use only refIds of resources it returned; a topic may have none. 4 to 12 sections, 3 to 10 topics each.', {
    title: S('Up to 70 characters.'),
    area: S('The group it belongs to.', { enum: [...MAP_AREAS] }),
    summary: S('One sentence, up to 240 characters.'),
    sections: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: S('Up to 60 characters.'),
          topics: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: { title: S('Up to 60 characters.'), about: S('What they can do or explain after it, up to 300 characters.'), resources: { type: 'ARRAY', items: { type: 'STRING' }, description: 'refIds, the best first step first, up to 6.' }, optional: { type: 'BOOLEAN' } },
              required: ['title', 'about', 'resources'],
            },
          },
        },
        required: ['title', 'topics'],
      },
    },
  }, ['title', 'area', 'summary', 'sections']),
  fn('remember', 'Saves one lasting fact about the person to their memory file, in a short sentence, or rewrites one (give its id). For goals, background, preferences, schedule, and how they learn or what they find hard. Not for passing remarks, what Atlas already stores (progress, plan), passwords, or anything they ask you not to keep.', {
    text: S('The fact, e.g. "Learns best from short videos, then practice."'),
    kind: S('What sort of fact.', { enum: ['goal', 'background', 'preference', 'schedule', 'learning', 'other'] }),
    id: S('The id of the memory this replaces, when it changed.'),
  }, ['text', 'kind']),
  fn('forget', 'Deletes one memory, when it is wrong, out of date, or they ask.', { id: S('The memory id.') }, ['id']),
  fn('undo_last_plan_edit', 'Takes back the last change to the plan, when they ask to undo it.', {}),
];

const fail = (error: string): Outcome => ({ result: { ok: false, error } });
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isTime = (s: string | undefined): s is string => s !== undefined && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

function item(ctx: AssistantContext, refId: string): { title: string; track: TrackId } | null {
  const r = ctx.library.find((x) => x.id === refId) ?? ctx.seed.resources.find((x) => x.id === refId);
  if (r) return { title: r.short ?? r.title, track: r.tracks[0]! };
  const p = ctx.seed.projects.find((x) => x.id === refId);
  return p ? { title: p.title, track: p.tracks[0]! } : null;
}

/** Where study time goes: the block asked for, else the item's own lane, else the first block. */
function placeOf(ctx: AssistantContext, refId: string | undefined, block: string | undefined): { block: BlockId; track: TrackId; refId?: string; title: string } | string {
  const found = refId ? item(ctx, refId) : null;
  if (refId && !found) return 'There is no Library item ' + refId + '.';
  const blocks = ctx.settings.core.blocks;
  if (block && !blocks.some((b) => b.id === block)) return 'There is no block ' + block + '. Blocks: ' + blocks.map((b) => b.id + ' ' + b.name).join(', ');
  const planned = refId ? ctx.seed.plan.find((i) => (i.resourceId ?? i.projectId) === refId)?.block : undefined;
  const id = (block ?? planned ?? blocks[0]?.id) as BlockId | undefined;
  const chosen = blocks.find((b) => b.id === id);
  if (!id || !chosen) return 'The schedule has no blocks yet.';
  const current = ctx.seed.plan.find((i) => i.block === id && ctx.states.get(i.resourceId ?? i.projectId ?? '')?.status === 'active') ?? ctx.seed.plan.find((i) => i.block === id);
  const track = found?.track ?? item(ctx, current?.resourceId ?? current?.projectId ?? '')?.track ?? ctx.seed.tracks[0]!.id;
  return { block: id, track: track as TrackId, ...(refId ? { refId } : {}), title: found?.title ?? chosen.name };
}

async function progress(ctx: AssistantContext, days: number): Promise<Record<string, unknown>> {
  const from = addDays(ctx.today, -(days - 1));
  const [logs, nights, timer] = await Promise.all([db.dayLogs.toArray(), db.sleep.where('date').aboveOrEqual(from).toArray(), db.meta.get('timer')]);
  const recent = logs.filter((l) => l.date >= from && l.date <= ctx.today);
  const planned = plannedFor(ctx.settings);
  const perTrack: Record<string, number> = {};
  for (const e of recent.flatMap((l) => l.entries)) perTrack[e.track] = (perTrack[e.track] ?? 0) + e.minutes;
  const s = streak(logs, ctx.settings.core.streak, ctx.today, planned);
  const todayLog = logs.find((l) => l.date === ctx.today);
  const states = await db.itemStates.toArray();
  const titled = (refId: string): string => item(ctx, refId)?.title ?? refId;
  return {
    today: {
      date: ctx.today,
      plannedMinutes: planned(ctx.today),
      minutes: totalMinutes(todayLog),
      entries: (todayLog?.entries ?? []).map((e) => ({ block: e.block, minutes: e.minutes, ...(e.refId ? { item: titled(e.refId) } : {}), ...(e.note ? { note: e.note } : {}) })),
      doneBlocks: todayLog?.doneBlocks ?? [],
    },
    timerRunning: timer ? timer.value : null,
    days: Array.from({ length: days }, (_, i) => addDays(from, i)).map((d) => ({ date: d, planned: planned(d), minutes: totalMinutes(recent.find((l) => l.date === d)) })),
    minutesPerTrack: perTrack,
    streak: { current: s.current, longest: s.longest, atRisk: s.atRisk },
    inProgress: states.filter((x) => x.status === 'active').slice(0, 20).map((x) => ({ refId: x.refId, title: titled(x.refId), since: x.startedAt })),
    finished: states.filter((x) => x.status === 'done').sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')).slice(0, 10).map((x) => ({ refId: x.refId, title: titled(x.refId), on: x.doneAt })),
    sleep: nights.map((n) => ({ date: n.date, hours: Math.round(n.minutes / 6) / 10 })),
  };
}

async function roadmaps(ctx: AssistantContext, id: string | undefined): Promise<Outcome> {
  const all: (RoadmapTree | OwnMap)[] = [...(await db.maps.toArray()), ...(await loadMaps())];
  const doneIn = async (map: string): Promise<Set<string>> => new Set((await db.itemStates.get(mapStateId(map)))?.unitsDone ?? []);
  if (!id) {
    const list = await Promise.all(all.map(async (m) => ({ id: m.id, title: m.title, area: m.area, own: m.id.startsWith('my-'), ...mapProgress(m, await doneIn(m.id)) })));
    return { result: { roadmaps: list } };
  }
  const map = all.find((m) => m.id === id);
  if (!map) return fail('There is no roadmap ' + id + '. Call get_roadmaps without an id for the list.');
  const done = await doneIn(id);
  return {
    said: 'Looking at the roadmap ' + map.title,
    result: {
      id,
      title: map.title,
      summary: map.summary,
      sections: map.sections.map((sec) => ({ title: sec.title, topics: sec.topics.map((t) => ({ id: t.id, title: t.title, done: done.has(t.id), ...(t.optional ? { optional: true } : {}), resources: t.resources.map((r) => ({ refId: r, title: item(ctx, r)?.title ?? r })) })) })),
    },
  };
}

const slug = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '') || 'part';

/** Turns what the model wrote into a valid roadmap, or says what is wrong with it. */
export function buildRoadmap(ctx: AssistantContext, args: Record<string, unknown>): { ok: true; map: Omit<RoadmapTree, 'id'> } | { ok: false; errors: string[] } {
  const used = new Set<string>();
  const idFor = (title: unknown): string => {
    const base = slug(String(title ?? ''));
    let id = base;
    for (let n = 2; used.has(id); n++) id = base + '-' + n;
    used.add(id);
    return id;
  };
  const known = new Set([...ctx.library, ...ctx.seed.resources].map((r) => r.id));
  const missing: string[] = [];
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
  const draft = {
    id: 'draft',
    title: args.title,
    area: args.area,
    summary: args.summary,
    sections: list(args.sections).map((s) => ({
      id: idFor(s.title),
      title: s.title,
      topics: list(s.topics).map((t) => {
        const refs = [...new Set((Array.isArray(t.resources) ? t.resources : []).map(String))];
        for (const r of refs) if (!known.has(r)) missing.push(r);
        return { id: idFor(t.title), title: t.title, ...(text(t.about) ? { about: text(t.about)!.slice(0, 320) } : {}), resources: refs.slice(0, 12), ...(t.optional === true ? { optional: true } : {}) };
      }),
    })),
  };
  if (missing.length) return { ok: false, errors: ['These are not Library resources: ' + missing.slice(0, 20).join(', ') + '. Use refIds of kind "resource" from search_library, or leave the list empty.'] };
  const parsed = MapSchema.safeParse(draft);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.slice(0, 8).map((i) => i.path.join('.') + ': ' + i.message) };
  const problems = mapProblems(parsed.data, known);
  if (problems.length) return { ok: false, errors: problems.slice(0, 8) };
  const { id: _draft, ...map } = parsed.data;
  return { ok: true, map };
}

/** Puts an item's whole state back, for Undo. */
async function restoreState(refId: string, before: UserItemState | undefined): Promise<void> {
  if (before) {
    const { updatedAt: _u, deviceId: _d, ...rest } = before;
    await db.itemStates.put(rest);
  } else await db.itemStates.delete(refId);
}

/** Runs one of ACTION_TOOLS; null when the name is not one of them. */
export async function runAction(name: string, args: Record<string, unknown>, ctx: AssistantContext): Promise<Outcome | null> {
  switch (name) {
    case 'get_progress': {
      const days = Math.min(60, Math.max(1, Math.round(Number(args.days) || 7)));
      return { said: 'Checking your progress', result: await progress(ctx, days) };
    }
    case 'get_roadmaps':
      return roadmaps(ctx, text(args.id));
    case 'open_screen': {
      const screen = text(args.screen) as keyof typeof SCREENS | undefined;
      if (!screen || !(screen in SCREENS)) return fail('There is no such screen. Screens: ' + Object.keys(SCREENS).join(', '));
      const id = text(args.id);
      let path: string = SCREENS[screen];
      const query: Record<string, string> = {};
      if (screen === 'library') {
        if (id) {
          if (!item(ctx, id)) return fail('There is no Library item ' + id + '.');
          path += '/' + encodeURIComponent(id);
        }
        const filters = { q: text(args.search), track: text(args.track), type: text(args.kind), lvl: text(args.level), time: text(args.time), cost: text(args.cost), rating: text(args.rating), topics: topicsFrom(Array.isArray(args.topics) ? args.topics.join(',') : null).join(',') };
        for (const [k, v] of Object.entries(filters)) if (v) query[k] = v;
      }
      if (screen === 'roadmaps' && id) {
        if (!(await loadMaps()).some((m) => m.id === id) && !(await db.maps.get(id))) return fail('There is no roadmap ' + id + '.');
        path += '/' + encodeURIComponent(id);
      }
      if (screen === 'quiz' && text(args.search)) query.topic = text(args.search)!;
      navigate(buildPath(path, query));
      return { said: 'Opened ' + screen[0]!.toUpperCase() + screen.slice(1), result: { ok: true } };
    }
    case 'set_item_status': {
      const refId = text(args.refId) ?? '';
      const found = item(ctx, refId);
      const status = (['todo', 'active', 'done'] as const).find((s) => s === args.status);
      if (!found || !status) return fail(found ? 'The status must be todo, active or done.' : 'There is no Library item ' + refId + '.');
      const before = await db.itemStates.get(refId);
      await setItemStatus(refId, status);
      return { said: { todo: 'Set back to not started: ', active: 'Started: ', done: 'Marked done: ' }[status] + found.title, result: { ok: true }, undo: () => restoreState(refId, before) };
    }
    case 'set_topic_done': {
      const id = text(args.roadmapId) ?? '';
      const map = (await db.maps.get(id)) ?? (await loadMaps()).find((m) => m.id === id);
      const topic = map && topicsOfMap(map).find((t) => t.id === args.topicId);
      if (!map || !topic) return fail('There is no such roadmap topic. Call get_roadmaps with the roadmap id for its topics.');
      const done = args.done !== false;
      const was = Boolean((await db.itemStates.get(mapStateId(id)))?.unitsDone.includes(topic.id));
      if (was === done) return { result: { ok: true, note: 'It already was.' } };
      await setTopicDone(id, topic.id, done);
      return { said: (done ? 'Ticked ' : 'Unticked ') + topic.title, result: { ok: true }, undo: () => setTopicDone(id, topic.id, was) };
    }
    case 'log_time': {
      const minutes = Math.round(Number(args.minutes));
      if (!(minutes >= 1 && minutes <= 720)) return fail('Minutes must be 1 to 720.');
      const date = text(args.date) ?? ctx.today;
      if (!isDay(date) || date > ctx.today) return fail('The date must be today or earlier, YYYY-MM-DD.');
      const place = placeOf(ctx, text(args.refId), text(args.block));
      if (typeof place === 'string') return fail(place);
      const note = text(args.note)?.slice(0, 200);
      const before = totalMinutes(await readLog(date));
      if (before + minutes > 1440) return fail('That would be more than 24 hours on one day.');
      const entry = { block: place.block, track: place.track, ...(place.refId ? { refId: place.refId } : {}), ...(note ? { note } : {}) };
      await editLog(date, (log) => addEntry(log, { ...entry, minutes }));
      return {
        said: `Logged ${minutes} min of ${place.title}${date === ctx.today ? '' : ' on ' + date}`,
        result: { ok: true, minutesThatDay: before + minutes },
        // Time may have been added to an entry that was there: take off what this added, not the entry.
        undo: () =>
          editLog(date, (log) => {
            if (!note) return addEntry(log, { ...entry, minutes: -minutes });
            const at = log.entries.findLastIndex((e) => e.note === note && e.minutes === minutes && e.block === place.block);
            return at < 0 ? log : removeEntry(log, at);
          }),
      };
    }
    case 'timer': {
      if (args.action === 'stop') {
        if (!(await db.meta.get('timer'))) return fail('No timer is running.');
        const logged = await stopTimer();
        return { said: `Stopped the timer: ${logged} min logged`, result: { ok: true, minutesLogged: logged } };
      }
      const place = placeOf(ctx, text(args.refId), text(args.block));
      if (typeof place === 'string') return fail(place);
      await startTimer({ block: place.block, track: place.track, ...(place.refId ? { refId: place.refId } : {}) });
      return { said: 'Started the timer on ' + place.title, result: { ok: true } };
    }
    case 'log_sleep': {
      const date = text(args.date) ?? ctx.today;
      const bed = text(args.bed);
      const wake = text(args.wake);
      if (!isDay(date) || date > ctx.today) return fail('The date must be today or earlier, YYYY-MM-DD.');
      if (!isTime(bed) || !isTime(wake) || bed === wake) return fail('Give bedtime and wake-up time as HH:MM.');
      const rested = [0, 1, 2, 3, 4].find((n) => n === args.rested) as 0 | 1 | 2 | 3 | 4 | undefined;
      const before = await saveNight({ date, bed, wake, ...(rested === undefined ? {} : { rested }) });
      return { said: `Logged sleep: ${bed} to ${wake}`, result: { ok: true, ...(before ? { replaced: `${before.bed} to ${before.wake}` } : {}) }, undo: () => restoreNight(date, before) };
    }
    case 'set_theme': {
      const theme = THEMES.find((t) => t === args.theme);
      if (!theme) return fail('The theme must be light, dark or system.');
      const before: Theme = ctx.settings.theme;
      await saveSettings((s) => ({ ...s, theme }));
      return { said: 'Switched to the ' + (theme === 'system' ? "device's" : theme) + ' theme', result: { ok: true }, undo: () => saveSettings((s) => ({ ...s, theme: before })) };
    }
    case 'add_resource': {
      const title = text(args.title) ?? '';
      const taken = new Set([...ctx.library, ...ctx.seed.resources, ...ctx.seed.projects, ...ctx.seed.papers, ...ctx.seed.certs].map((x) => x.id));
      const url = text(args.url);
      if (url && !url.startsWith('https://')) return fail('The link must start with https://.');
      // A made-up link would sit in the Library looking checked: only one the person wrote or attached is taken.
      if (url && !(ctx.said ?? '').includes(url)) return fail('They did not give that link. Ask for it, or leave url out.');
      if (!ctx.seed.tracks.some((t) => t.id === args.track)) return fail('There is no track ' + String(args.track) + '.');
      const id = slugifyId(title || 'resource', taken);
      const data = {
        id,
        title,
        provider: text(args.provider) ?? 'Mine',
        type: args.type,
        // As in the Add sheet: a link the person gives counts as checked by them, today.
        ...(url ? { url, urlVerified: true, lastVerified: ctx.today } : { url: null, urlVerified: false, searchHint: title }),
        tracks: [args.track],
        level: args.level ?? 'intro',
        cost: 'free',
        estHours: Number(args.hours) > 0 ? Number(args.hours) : 10,
        source: 'user',
      };
      const parsed = ResourceSchema.safeParse(data);
      if (!parsed.success) return fail(parsed.error.issues.map((i) => i.path.join('.') + ': ' + i.message).join('; '));
      await addCustomEntity('resource', id, data);
      return { said: 'Added to your Library: ' + title, result: { ok: true, refId: id }, undo: () => deleteCustomEntity('resource', id) };
    }
    case 'make_roadmap': {
      const built = buildRoadmap(ctx, args);
      if (!built.ok) return { result: { ok: false, errors: built.errors } };
      return { roadmap: built.map, result: { ok: true, shownToPerson: true, note: 'Nothing is saved until they tap Apply.' } };
    }
    case 'remember': {
      const before = text(args.id) ? (await db.memory.get('about-me'))?.items.find((m) => m.id === args.id) : undefined;
      const saved = await remember({ text: text(args.text) ?? '', ...(text(args.kind) ? { kind: text(args.kind)! } : {}), ...(text(args.id) ? { id: text(args.id)! } : {}) });
      if (typeof saved === 'string') return fail(saved);
      return { said: 'Remembered: ' + saved.text, result: { ok: true, id: saved.id }, undo: () => (before ? remember({ id: before.id, text: before.text, kind: before.kind }) : forget(saved.id)) };
    }
    case 'forget': {
      const gone = await forget(text(args.id) ?? '');
      if (!gone) return fail('There is no memory with that id.');
      return { said: 'Forgot: ' + gone.text, result: { ok: true }, undo: () => restoreMemories([gone]) };
    }
    case 'undo_last_plan_edit': {
      const label = await undoLastPlanEdit();
      return label ? { said: 'Undid: ' + label, result: { ok: true, undid: label } } : fail('There is no plan change to undo.');
    }
    default:
      return null;
  }
}
