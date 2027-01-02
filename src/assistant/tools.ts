/**
 * What the assistant can see and do, as pure functions over the person's own Atlas (the curriculum with their
 * edits, their settings and progress). They run in the browser: the model asks for a tool, the app answers it
 * from local data, so nothing but the conversation and these answers leaves the device.
 *
 * The assistant never changes anything itself. `propose_changes` only checks a proposal and describes it; the
 * person sees the preview and taps Apply, which stores ordinary plan edits (one undoable group) and a settings
 * change through the same path as Settings.
 */
import { z } from 'zod';
import type { NewPlanPatch, StoredSettings, UserItemState } from '../db/types.ts';
import { moveToLane, newPlanItemId, placeInLane } from '../lib/plan-edit.ts';
import { SettingsDefaultsSchema } from '../seed/schema.ts';
import type { AppSeed, BlockId, PlanItem, SettingsDefaults } from '../seed/schema.ts';

export interface AssistantContext {
  seed: AppSeed;
  settings: StoredSettings;
  states: Map<string, UserItemState>;
  /** Every Library resource, the long tail included (loaded before the chat starts). */
  library: AppSeed['resources'];
  today: string;
  /** Everything the person wrote or attached in this chat, to tell their links from invented ones. */
  said?: string;
  /** Chatting without an account: the assistant suggests signing in once the plan is built. */
  guest?: boolean;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function titleOf(ctx: AssistantContext, refId: string | undefined): string {
  if (!refId) return '?';
  const r = ctx.library.find((x) => x.id === refId) ?? ctx.seed.resources.find((x) => x.id === refId);
  if (r) return r.short ?? r.title;
  return ctx.seed.projects.find((p) => p.id === refId)?.title ?? refId;
}

const refOf = (i: PlanItem): string => i.resourceId ?? i.projectId ?? '';
const statusOf = (ctx: AssistantContext, refId: string): string => ctx.states.get(refId)?.status ?? 'todo';
const blockName = (ctx: AssistantContext, id: string): string => ctx.settings.core.blocks.find((b) => b.id === id)?.name ?? id;

/* ------------------------------------------------------------------ the overview in the system prompt */

/** A compact picture of the plan: the schedule, then each phase with its lanes' first items. */
export function planOverview(ctx: AssistantContext): string {
  const lines: string[] = [];
  lines.push('Today: ' + ctx.today + '.');
  lines.push('Daily blocks (lanes), id: name, minutes a day, weekdays:');
  for (const b of ctx.settings.core.blocks) lines.push(`- ${b.id}: ${b.name}, ${b.minutes} min, ${b.days.map((d) => WEEKDAYS[d]).join(' ')}`);
  lines.push('Phases, in order (id: title, dates, goal; then per lane the first items, "+N" more; use get_phase for all):');
  for (const phase of ctx.seed.phases) {
    lines.push(`- ${phase.id}: ${phase.title}, ${phase.start} to ${phase.end}. Goal: ${phase.goal}`);
    const lanes = new Map<string, PlanItem[]>();
    for (const item of ctx.seed.plan.filter((i) => i.phaseId === phase.id)) lanes.set(item.block, [...(lanes.get(item.block) ?? []), item]);
    for (const [block, items] of lanes) {
      const sorted = items.sort((a, b) => a.order - b.order);
      const names = sorted.slice(0, 3).map((i) => titleOf(ctx, refOf(i)) + (statusOf(ctx, refOf(i)) === 'done' ? ' (done)' : ''));
      lines.push(`    ${block}: ${names.join('; ')}${sorted.length > 3 ? '; +' + (sorted.length - 3) : ''}`);
    }
  }
  const goals = ctx.seed.goals ?? [];
  if (goals.length) lines.push('Goals: ' + goals.map((g) => `${g.title} by ${g.date}`).join('; '));
  const done = [...ctx.states.values()].filter((s) => s.status === 'done').length;
  lines.push(`Progress: ${done} items done. Library: ${ctx.library.length} resources, ${ctx.seed.projects.length} projects.`);
  const held = new Map<string, number>();
  for (const r of ctx.library) for (const t of r.tracks) held.set(t, (held.get(t) ?? 0) + 1);
  lines.push('Fields of the Library (track id for search filters: name, resources): ' + ctx.seed.tracks.map((t) => `${t.id}: ${t.name}, ${held.get(t.id) ?? 0}`).join('; ') + '.');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ read tools */

export function getPhase(ctx: AssistantContext, phaseId: string): unknown {
  const phase = ctx.seed.phases.find((p) => p.id === phaseId);
  if (!phase) return { error: 'No phase "' + phaseId + '". Phases: ' + ctx.seed.phases.map((p) => p.id).join(', ') };
  const items = ctx.seed.plan.filter((i) => i.phaseId === phaseId).sort((a, b) => (a.block === b.block ? a.order - b.order : a.block.localeCompare(b.block)));
  const dropped = (ctx.seed.dropped ?? []).filter((i) => i.phaseId === phaseId);
  return {
    id: phase.id,
    title: phase.title,
    start: phase.start,
    end: phase.end,
    goal: phase.goal,
    lanes: [...new Set(items.map((i) => i.block))].map((block) => ({
      block,
      name: blockName(ctx, block),
      items: items
        .filter((i) => i.block === block)
        .map((i, n) => ({ position: n + 1, planItemId: i.id, refId: refOf(i), title: titleOf(ctx, refOf(i)), status: statusOf(ctx, refOf(i)) })),
    })),
    dropped: dropped.map((i) => ({ planItemId: i.id, refId: refOf(i), title: titleOf(ctx, refOf(i)), block: i.block })),
  };
}

/** Words that say nothing about the subject ("how to become a doctor" is about "doctor"). */
const FILLER = new Set('a an and are as at be become becoming by can course courses do for free from get good help how i im in into is it know learn me my need of on or plan really start study studying that the this to want what where which with work would you your'.split(' '));
/** Words that ask for a starting point: they favour intro items instead of being searched for. */
const BEGINNER = new Set(['basic', 'basics', 'beginner', 'beginners', 'beginning', 'introduction', 'introductory', 'intro', 'scratch', 'newcomer', 'newcomers']);
/**
 * The words people use for a field or a job, the words its resources use, and the field's tracks. Such a match counts
 * for less than the word itself, and only inside the field: "anatomy" helps a doctor, not in "Anatomy of a syscall".
 */
const RELATED: readonly { ask: readonly string[]; find: readonly string[]; tracks: readonly string[] }[] = [
  { ask: ['doctor', 'physician', 'surgeon'], find: ['anatomy', 'physiology', 'pathology', 'internal medicine', 'medical terminology'], tracks: ['med'] },
  { ask: ['medicine', 'medical'], find: ['medicine', 'medical', 'clinical', 'anatomy', 'physiology', 'pathology'], tracks: ['med'] },
  { ask: ['nurse', 'nursing', 'paramedic', 'midwife'], find: ['nursing', 'clinical', 'patient', 'patients', 'anatomy', 'physiology', 'pharmacology'], tracks: ['med'] },
  { ask: ['dentist', 'dentistry', 'dental'], find: ['dental', 'head and neck', 'anatomy', 'physiology'], tracks: ['med'] },
  { ask: ['pharmacist', 'pharmacy', 'pharmacology', 'drug', 'drugs'], find: ['pharmacology', 'pharmacy', 'drug', 'drugs', 'medicinal'], tracks: ['med', 'chem'] },
  { ask: ['biomedical', 'bioengineering'], find: ['biomedical', 'bioengineering', 'biomechanics', 'biomaterials', 'medical imaging'], tracks: ['med', 'bio', 'engineering'] },
  { ask: ['solar', 'photovoltaic', 'photovoltaics'], find: ['solar cell', 'solar cells', 'photovoltaic', 'photovoltaics', 'pvcdrom'], tracks: ['engineering', 'physics', 'ee'] },
  { ask: ['civil'], find: ['civil', 'structural', 'geotechnical', 'concrete', 'construction'], tracks: ['engineering', 'mech'] },
  { ask: ['aerospace', 'aeronautical', 'aircraft', 'pilot'], find: ['aerospace', 'aircraft', 'spacecraft', 'aerodynamics', 'flight', 'propulsion'], tracks: ['engineering', 'mech'] },
  { ask: ['environmental', 'environment'], find: ['environmental', 'climate', 'ecology', 'water treatment'], tracks: ['engineering', 'bio', 'chem'] },
  { ask: ['chemist'], find: ['chemistry'], tracks: ['chem'] },
  { ask: ['biologist'], find: ['biology'], tracks: ['bio'] },
  { ask: ['physicist'], find: ['physics', 'mechanics'], tracks: ['physics'] },
  { ask: ['mathematician', 'maths'], find: ['mathematics', 'algebra', 'calculus', 'analysis'], tracks: ['math'] },
  { ask: ['programmer', 'programming', 'coding', 'coder'], find: ['programming', 'python', 'computer science'], tracks: ['languages', 'swe'] },
  { ask: ['electrician', 'electrical'], find: ['electrical', 'circuits', 'electric'], tracks: ['ee', 'engineering'] },
];

/** How a word is looked for: a short word as itself (so "law" is not "Lawson"), a longer one by its stem. */
function wordPattern(word: string): RegExp {
  const safe = word.replace(/[^\p{L}\p{N}]/gu, '');
  if (safe.length <= 4) return new RegExp('(?<![\\p{L}\\p{N}])' + safe + 's?(?![\\p{L}\\p{N}])', 'iu');
  const stem = safe.length > 6 ? safe.slice(0, -2) : safe.endsWith('s') ? safe.slice(0, -1) : safe;
  return new RegExp('(?<![\\p{L}\\p{N}])' + stem, 'iu');
}

/**
 * The Library items that best match a person's words. A rare word ("solar") weighs more than a common one ("design"),
 * an item that covers more of the words comes first, and quality breaks ties. When nothing covers the words, the
 * answer says so, so the assistant can be honest about a field the Library hardly holds.
 */
export function searchLibrary(ctx: AssistantContext, args: { query?: string; track?: string; level?: string; type?: string; kind?: string }): unknown {
  const asked = (args.query ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  // Someone who wants to become something, or asks where to start, is at the start.
  const beginner = asked.some((w) => BEGINNER.has(w) || ['become', 'becoming', 'start', 'starting'].includes(w));
  const words = [...new Set(asked.filter((w) => !FILLER.has(w) && !BEGINNER.has(w)))];
  const planned = new Set(ctx.seed.plan.map(refOf));
  type Hit = { id: string; kind: 'resource' | 'project'; title: string; text: string; tracks: string[]; level?: string; type?: string; hours?: number; summary?: string; quality: number };
  const everything: Hit[] = [
    ...(args.kind === 'project'
      ? []
      : ctx.library.map((r) => ({
          id: r.id,
          kind: 'resource' as const,
          title: r.title,
          text: [r.title, r.short, r.provider, r.summary, r.type, ...(r.tags ?? []), ...r.tracks].join(' '),
          tracks: r.tracks as string[],
          level: r.level,
          type: r.type,
          hours: r.estHours,
          quality: r.quality ?? 3,
          ...(r.summary ? { summary: r.summary } : {}),
        }))),
    ...(args.kind === 'resource'
      ? []
      : ctx.seed.projects.map((p) => ({ id: p.id, kind: 'project' as const, title: p.title, text: [p.title, p.brief, ...p.tracks].join(' '), tracks: p.tracks as string[], summary: p.brief, quality: 3 }))),
  ];
  const all = everything.filter((h) => (!args.track || h.tracks.includes(args.track)) && (!args.level || h.level === args.level) && (!args.type || h.type === args.type));

  const score = new Map<Hit, { points: number; covered: number }>();
  for (const h of all) score.set(h, { points: 0, covered: 0 });
  for (const word of words) {
    const own = wordPattern(word);
    const exact = new RegExp('(?<![\\p{L}\\p{N}])' + word + 's?(?![\\p{L}\\p{N}])', 'iu');
    const related = RELATED.filter((g) => g.ask.includes(word)).map((g) => ({ tracks: g.tracks, words: new RegExp('(?<![\\p{L}\\p{N}])(?:' + g.find.join('|') + ')(?![\\p{L}\\p{N}])', 'iu') }));
    // A job ("biologist", "doctor") stands for its field: its own letters also sit in "biological" and "doctoral".
    const job = related.length > 0 && /(?:ist|ian|er|or|eon|ot)$/.test(word);
    const strength = all.map((h) => {
      const near = related.filter((g) => g.tracks.includes(h.tracks[0] ?? ''));
      // The word itself ("biology") says more about an item than another form of it ("biological").
      if (!job && own.test(h.title)) return exact.test(h.title) ? 3 : 2.5;
      if (near.some((g) => g.words.test(h.title))) return 2;
      return !job && own.test(h.text) ? 1 : near.some((g) => g.words.test(h.text)) ? 0.5 : 0;
    });
    const rarity = Math.log(1 + all.length / (1 + strength.filter((s) => s > 0).length));
    all.forEach((h, i) => {
      if (!strength[i]) return;
      const s = score.get(h)!;
      s.points += strength[i]! * rarity;
      s.covered++;
    });
  }
  const level = (h: Hit): number => (beginner ? (h.level === 'intro' ? 1.5 : h.level === 'advanced' ? 0.6 : 1) : 1);
  const rank = (h: Hit): number => {
    const s = score.get(h)!;
    return words.length === 0 ? h.quality * level(h) : s.points * (s.covered / words.length) * level(h) * (0.7 + h.quality / 10);
  };
  const scored = all
    .filter((h) => words.length === 0 || score.get(h)!.covered > 0)
    .map((h) => ({ h, rank: rank(h) }))
    .sort((a, b) => b.rank - a.rank);
  const full = words.length === 0 ? scored.length : scored.filter(({ h }) => score.get(h)!.covered === words.length).length;
  return {
    results: scored.slice(0, 12).map(({ h }) => ({
      refId: h.id,
      kind: h.kind,
      title: h.title,
      tracks: h.tracks,
      ...(h.level ? { level: h.level } : {}),
      ...(h.type ? { type: h.type } : {}),
      ...(h.hours !== undefined ? { hours: h.hours } : {}),
      ...(h.summary ? { summary: h.summary.slice(0, 200) } : {}),
      onPlan: planned.has(h.id),
      status: statusOf(ctx, h.id),
    })),
    ...(full < 3 ? { note: 'Few or no items cover all of these words, so the results may be off-topic: use only those that truly fit, try one simpler word, and if the field is missing from the Library say so.' } : {}),
  };
}

/* ------------------------------------------------------------------ proposals */

export const ChangeSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add_item'), refId: z.string(), phaseId: z.string(), block: z.string(), position: z.number().int().min(1).optional() }),
  z.object({ op: z.literal('drop_item'), planItemId: z.string() }),
  z.object({ op: z.literal('restore_item'), planItemId: z.string() }),
  z.object({ op: z.literal('move_item'), planItemId: z.string(), phaseId: z.string().optional(), block: z.string().optional(), position: z.number().int().min(1).optional() }),
  z.object({ op: z.literal('swap_item'), planItemId: z.string(), refId: z.string() }),
  z.object({ op: z.literal('edit_phase'), phaseId: z.string(), title: z.string().optional(), goal: z.string().optional(), start: z.string().optional(), end: z.string().optional() }),
  z.object({ op: z.literal('set_goal'), title: z.string().min(1), date: z.string(), links: z.array(z.string()).optional() }),
  z.object({ op: z.literal('set_block'), block: z.string(), minutes: z.number().int().min(0).max(720).optional(), days: z.array(z.number().int().min(0).max(6)).min(1).optional(), name: z.string().min(1).optional() }),
]);
export type Change = z.infer<typeof ChangeSchema>;

export interface Proposal {
  summary: string;
  /** One line per change, as the preview shows it. */
  lines: string[];
  patches: NewPlanPatch[];
  /** The schedule after the change, when the proposal touches blocks. */
  core: SettingsDefaults | null;
}

export type ProposalResult = { ok: true; proposal: Proposal } | { ok: false; errors: string[] };

const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'goal';

/**
 * Checks a proposal against the person's plan and turns it into plan patches and a schedule. Each change is
 * applied to a working copy, so later changes see earlier ones (two adds to one lane land in the right order).
 */
export function buildProposal(ctx: AssistantContext, input: { summary?: unknown; changes?: unknown }): ProposalResult {
  const parsed = z.object({ summary: z.string().min(1).max(300), changes: z.array(ChangeSchema).min(1).max(40) }).safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.slice(0, 8).map((i) => (i.path.join('.') || 'proposal') + ': ' + i.message) };

  const errors: string[] = [];
  const lines: string[] = [];
  const patches: NewPlanPatch[] = [];
  let plan = ctx.seed.plan.map((i) => ({ ...i }));
  let dropped = (ctx.seed.dropped ?? []).map((i) => ({ ...i }));
  let core: SettingsDefaults | null = null;
  const phaseIds = new Set(ctx.seed.phases.map((p) => p.id));
  const blocks = (): SettingsDefaults['blocks'] => (core ?? ctx.settings.core).blocks;
  const isBlock = (b: string): boolean => blocks().some((x) => x.id === b);
  const refExists = (id: string): boolean => ctx.library.some((r) => r.id === id) || ctx.seed.resources.some((r) => r.id === id) || ctx.seed.projects.some((p) => p.id === id);
  const phaseTitle = (id: string): string => ctx.seed.phases.find((p) => p.id === id)?.title ?? id;
  const working = (): Pick<AppSeed, 'plan' | 'dropped' | 'resources'> => ({ plan, dropped, resources: ctx.library.length ? ctx.library : ctx.seed.resources });

  /** Applies patches to the working copy the way src/lib/plan.ts does. */
  const take = (next: NewPlanPatch[]): void => {
    for (const p of next) {
      if (p.op === 'add') plan.push({ ...p.item });
      else if (p.op === 'move') plan = plan.map((i) => (i.id === p.planItemId ? { ...i, order: p.order, ...(p.phaseId ? { phaseId: p.phaseId } : {}), ...(p.block ? { block: p.block } : {}) } : i));
      else if (p.op === 'drop') {
        const item = plan.find((i) => i.id === p.planItemId);
        if (item) {
          plan = plan.filter((i) => i !== item);
          dropped.push(item);
        }
      } else if (p.op === 'restore') {
        const item = dropped.find((i) => i.id === p.planItemId);
        if (item) {
          dropped = dropped.filter((i) => i !== item);
          plan.push(item);
        }
      } else if (p.op === 'swap') plan = plan.map((i) => (i.id === p.planItemId ? { ...i, resourceId: p.resourceId, projectId: p.projectId } as PlanItem : i));
      patches.push(p);
    }
  };

  parsed.data.changes.forEach((c, n) => {
    const where = `change ${n + 1} (${c.op})`;
    switch (c.op) {
      case 'add_item': {
        if (!refExists(c.refId)) return void errors.push(`${where}: no Library item "${c.refId}". Use search_library and its refId.`);
        if (!phaseIds.has(c.phaseId)) return void errors.push(`${where}: no phase "${c.phaseId}".`);
        if (!isBlock(c.block)) return void errors.push(`${where}: no block "${c.block}".`);
        take(placeInLane(working(), c.refId, c.phaseId, c.block as BlockId, (c.position ?? 9999) - 1));
        lines.push(`Add ${titleOf(ctx, c.refId)} to ${phaseTitle(c.phaseId)} · ${blockName(ctx, c.block)}${c.position ? ', position ' + c.position : ''}`);
        return;
      }
      case 'drop_item': {
        const item = plan.find((i) => i.id === c.planItemId);
        if (!item) return void errors.push(`${where}: no plan item "${c.planItemId}" on the plan. Use get_phase for planItemIds.`);
        take([{ op: 'drop', planItemId: c.planItemId }]);
        lines.push(`Take ${titleOf(ctx, refOf(item))} off the plan (${phaseTitle(item.phaseId)}; it can be restored)`);
        return;
      }
      case 'restore_item': {
        const item = dropped.find((i) => i.id === c.planItemId);
        if (!item) return void errors.push(`${where}: "${c.planItemId}" is not a dropped item.`);
        take([{ op: 'restore', planItemId: c.planItemId }]);
        lines.push(`Bring back ${titleOf(ctx, refOf(item))}`);
        return;
      }
      case 'move_item': {
        const item = plan.find((i) => i.id === c.planItemId);
        if (!item) return void errors.push(`${where}: no plan item "${c.planItemId}".`);
        const phaseId = c.phaseId ?? item.phaseId;
        const block = c.block ?? item.block;
        if (!phaseIds.has(phaseId)) return void errors.push(`${where}: no phase "${phaseId}".`);
        if (!isBlock(block)) return void errors.push(`${where}: no block "${block}".`);
        if (phaseId !== item.phaseId || block !== item.block) take(moveToLane(plan, item.id, phaseId, block as BlockId));
        if (c.position !== undefined) take(placeInLane(working(), refOf(item), phaseId, block as BlockId, c.position - 1));
        lines.push(`Move ${titleOf(ctx, refOf(item))} to ${phaseTitle(phaseId)} · ${blockName(ctx, block)}${c.position ? ', position ' + c.position : ''}`);
        return;
      }
      case 'swap_item': {
        const item = plan.find((i) => i.id === c.planItemId);
        if (!item) return void errors.push(`${where}: no plan item "${c.planItemId}".`);
        if (!refExists(c.refId)) return void errors.push(`${where}: no Library item "${c.refId}".`);
        const isProject = ctx.seed.projects.some((p) => p.id === c.refId);
        take([{ op: 'swap', planItemId: c.planItemId, ...(isProject ? { projectId: c.refId } : { resourceId: c.refId }) }]);
        lines.push(`Replace ${titleOf(ctx, refOf(item))} with ${titleOf(ctx, c.refId)}`);
        return;
      }
      case 'edit_phase': {
        if (!phaseIds.has(c.phaseId)) return void errors.push(`${where}: no phase "${c.phaseId}".`);
        if ((c.start && !isDate(c.start)) || (c.end && !isDate(c.end))) return void errors.push(`${where}: dates are written YYYY-MM-DD.`);
        const edit = { ...(c.title ? { title: c.title } : {}), ...(c.goal ? { goal: c.goal } : {}), ...(c.start ? { start: c.start } : {}), ...(c.end ? { end: c.end } : {}) };
        if (Object.keys(edit).length === 0) return void errors.push(`${where}: nothing to change.`);
        take([{ op: 'editPhase', phaseId: c.phaseId, ...edit }]);
        lines.push(`Phase ${phaseTitle(c.phaseId)}: ` + Object.entries(edit).map(([k, v]) => `${k} → ${v}`).join(', '));
        return;
      }
      case 'set_goal': {
        if (!isDate(c.date)) return void errors.push(`${where}: the date is written YYYY-MM-DD.`);
        const links = (c.links ?? []).filter(refExists);
        take([{ op: 'goal', goal: { id: 'goal.' + slug(c.title), title: c.title, date: c.date, links } }]);
        lines.push(`Goal: ${c.title} by ${c.date}`);
        return;
      }
      case 'set_block': {
        const base = core ?? structuredClone(ctx.settings.core);
        const block = base.blocks.find((b) => b.id === c.block);
        if (!block) return void errors.push(`${where}: no block "${c.block}". Blocks: ${base.blocks.map((b) => b.id).join(', ')}.`);
        if (c.minutes === undefined && !c.days && !c.name) return void errors.push(`${where}: nothing to change.`);
        const next: SettingsDefaults = { ...base, blocks: base.blocks.map((b) => (b.id === c.block ? { ...b, ...(c.minutes !== undefined ? { minutes: c.minutes } : {}), ...(c.days ? { days: [...new Set(c.days)].sort() } : {}), ...(c.name ? { name: c.name } : {}) } : b)) };
        const valid = SettingsDefaultsSchema.safeParse(next);
        if (!valid.success) return void errors.push(`${where}: ${valid.error.issues[0]?.message ?? 'not allowed'}.`);
        core = valid.data;
        const bits = [c.name ? `rename to "${c.name}"` : '', c.minutes !== undefined ? `${c.minutes} min a day` : '', c.days ? 'on ' + c.days.map((d) => WEEKDAYS[d]).join(' ') : ''].filter(Boolean);
        lines.push(`Block ${block.name}: ${bits.join(', ')}`);
        return;
      }
    }
  });

  if (errors.length) return { ok: false, errors };
  return { ok: true, proposal: { summary: parsed.data.summary, lines, patches, core } };
}

/** A plan-item id for an addition, exposed for tests. */
export { newPlanItemId };

/* ------------------------------------------------------------------ a complete plan of the person's own */

/** " (weekdays)", " (Mon, Wed)", or nothing for every day. */
function dayWords(days: number[] | undefined): string {
  const set = [...new Set(days ?? [0, 1, 2, 3, 4, 5, 6])].sort();
  if (set.length === 7) return '';
  if (set.join() === '1,2,3,4,5') return ' (weekdays)';
  if (set.join() === '0,6') return ' (weekends)';
  return ' (' + set.map((d) => WEEKDAYS[d]).join(', ') + ')';
}

function daysBetweenDates(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time like 18:00');

export const BuildPlanSchema = z.object({
  summary: z.string().min(1).max(300),
  /** The daily lanes, in the order of the day: 1 to 8. */
  lanes: z
    .array(z.object({ name: z.string().min(1).max(40), minutes: z.number().int().min(10).max(480), days: z.array(z.number().int().min(0).max(6)).min(1).optional() }))
    .min(1)
    .max(8),
  /** When the first lane starts each day; the others follow it. */
  dayStart: Clock.optional(),
  /** The phases, in order, covering the whole time span the person asked for: 1 to 16. */
  phases: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        start: z.string(),
        end: z.string(),
        goal: z.string().min(1).max(300),
        /** Library items per lane, in the order to study them; `lane` is the lane's number, 1 = first. */
        items: z.array(z.object({ lane: z.number().int().min(1), refId: z.string() })).max(40),
      }),
    )
    .min(1)
    .max(16),
  goals: z.array(z.object({ title: z.string().min(1), date: z.string() })).max(5).optional(),
});

/** A lane about writing code, and a lane of software projects: the only ones that get the app's coding extras. */
const CODING_LANE = /\b(?:programming|coding|code|python|rust|java|javascript|typescript|go|golang|c\+\+|software|algorithms?|leetcode|machine learning|deep learning|ai|web|game dev\w*|data science)(?![\p{L}\p{N}])/iu;
const PROJECT_LANE = /\b(?:projects?|builds?|building|portfolio)\b/i;

/**
 * The block ids the lanes take: the curriculum's first (so lane colours and icons carry on), then new ones. Two ids
 * carry programming extras in the app, B the daily coding challenge and D the weekly software build, so they go only to
 * a coding lane and to the project lane of a plan that has code in it: "Clinical skills" must not get a compiler to write.
 */
function laneIds(existing: string[], names: string[]): string[] {
  const codes = names.some((n) => CODING_LANE.test(n));
  const b = names.findIndex((n) => CODING_LANE.test(n) && !PROJECT_LANE.test(n));
  const d = codes ? names.findIndex((n) => PROJECT_LANE.test(n)) : -1;
  const plain = existing.filter((id) => id !== 'B' && id !== 'D');
  return names.map((_, i) => (i === b && existing.includes('B') ? 'B' : i === d && existing.includes('D') ? 'D' : (plain.shift() ?? 'L' + (i + 1))));
}

/**
 * The whole plan, rebuilt for the person: their lanes become the daily schedule (one day template, on the weekdays
 * each lane names), their phases replace the curriculum's (renamed and re-dated, extra ones removed, missing ones
 * added), the old items all go under Dropped, and each phase's lanes are filled from the Library. One proposal: one
 * preview, one Apply, one Undo for the plan part.
 */
export function buildFullPlan(ctx: AssistantContext, input: unknown): ProposalResult {
  const parsed = BuildPlanSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.slice(0, 8).map((i) => (i.path.join('.') || 'plan') + ': ' + i.message) };
  const spec = parsed.data;
  const errors: string[] = [];
  const refExists = (id: string): boolean => ctx.library.some((r) => r.id === id) || ctx.seed.resources.some((r) => r.id === id) || ctx.seed.projects.some((p) => p.id === id);
  const isProject = (id: string): boolean => ctx.seed.projects.some((p) => p.id === id);

  // Progress is kept per item, so an item planned twice would be done the first time and leave a hole the second.
  const placed = new Map<string, number>();
  spec.phases.forEach((ph, i) => {
    if (!isDate(ph.start) || !isDate(ph.end) || ph.end < ph.start) errors.push(`phases.${i}: dates are YYYY-MM-DD, end after start.`);
    if (i > 0 && ph.start < spec.phases[i - 1]!.end) errors.push(`phases.${i}: starts before phase ${i} ends.`);
    ph.items.forEach((it, j) => {
      if (it.lane > spec.lanes.length) errors.push(`phases.${i}.items.${j}: there are only ${spec.lanes.length} lanes.`);
      if (!refExists(it.refId)) errors.push(`phases.${i}.items.${j}: no Library item "${it.refId}". Use search_library and its refId.`);
      const first = placed.get(it.refId);
      if (first !== undefined) errors.push(`phases.${i}.items.${j}: "${it.refId}" is already in phase ${first + 1}. Use each item once: pick another here, or leave it out.`);
      else placed.set(it.refId, i);
    });
  });
  for (const [i, g] of (spec.goals ?? []).entries()) if (!isDate(g.date)) errors.push(`goals.${i}: the date is YYYY-MM-DD.`);
  if (errors.length) return { ok: false, errors: errors.slice(0, 12) };
  // Each lane's items must fit the time it has in that phase (a little over is fine: plans slip both ways).
  const hoursOf = (id: string): number => ctx.library.find((r) => r.id === id)?.estHours ?? ctx.seed.resources.find((r) => r.id === id)?.estHours ?? 0;
  spec.phases.forEach((ph, i) => {
    const days = daysBetweenDates(ph.start, ph.end) + 1;
    spec.lanes.forEach((lane, l) => {
      const need = ph.items.filter((it) => it.lane === l + 1).reduce((sum, it) => sum + hoursOf(it.refId), 0);
      const have = (days * (lane.days ?? [0, 1, 2, 3, 4, 5, 6]).length / 7) * (lane.minutes / 60);
      if (need > have * 1.3)
        errors.push(`phases.${i} lane ${l + 1} (${lane.name}): ${Math.round(need)} h of items but only ${Math.round(have)} h of time. Move items to a later phase, pick shorter ones, or give the lane more minutes.`);
    });
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 12) };

  /* ---- the schedule */
  const base = ctx.settings.core;
  const ids = laneIds(base.blocks.map((b) => b.id), spec.lanes.map((l) => l.name));
  const allDays = [0, 1, 2, 3, 4, 5, 6];
  const blocks = spec.lanes.map((lane, i) => ({
    id: ids[i]!,
    name: lane.name,
    minutes: lane.minutes,
    days: [...new Set(lane.days ?? allDays)].sort(),
    summary: lane.name,
  }));
  // The curriculum's other lanes stay defined (its dropped items still point at them) but get no time: they drop
  // out of the day and of Today.
  for (const old of base.blocks) if (!ids.includes(old.id)) blocks.push({ ...old, minutes: 0 });
  // The lanes run one after another from the day's start.
  const [h0, m0] = (spec.dayStart ?? '18:00').split(':').map(Number) as [number, number];
  let at = h0 * 60 + m0;
  const clock = (mins: number): string => String(Math.floor(mins / 60) % 24).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  const template = {
    id: 'my-day',
    name: 'My day',
    blocks: blocks.slice(0, spec.lanes.length).map((b) => {
      const start = clock(at);
      at += b.minutes;
      return { block: b.id, minutes: b.minutes, start };
    }),
  };
  const core = SettingsDefaultsSchema.safeParse({
    ...base,
    blocks,
    templates: [template, ...base.templates.filter((t) => t.id !== 'my-day').map((t) => ({ ...t, blocks: t.blocks.filter((b) => ids.includes(b.block)) }))],
    pattern: allDays.map(() => 'my-day'),
    review: { ...base.review, block: ids[0]! },
  });
  if (!core.success) return { ok: false, errors: ['schedule: ' + (core.error.issues[0]?.message ?? 'not allowed')] };

  /* ---- the plan */
  const patches: NewPlanPatch[] = [{ op: 'clearPlan' }];
  const old = ctx.seed.phases;
  const phaseIds: string[] = [];
  spec.phases.forEach((ph, i) => {
    const edit = { title: ph.title, start: ph.start, end: ph.end, goal: ph.goal };
    if (i < old.length) {
      patches.push({ op: 'editPhase', phaseId: old[i]!.id, ...edit });
      phaseIds.push(old[i]!.id);
    } else {
      const id = 'my-phase-' + (i + 1);
      patches.push({ op: 'addPhase', after: phaseIds[i - 1]!, phase: { id, ...edit } });
      phaseIds.push(id);
    }
  });
  for (const extra of old.slice(spec.phases.length)) patches.push({ op: 'removePhase', phaseId: extra.id });
  const taken = new Set([...ctx.seed.plan, ...(ctx.seed.dropped ?? [])].map((i) => i.id));
  let count = 0;
  spec.phases.forEach((ph, i) => {
    const orderIn = new Map<string, number>();
    for (const it of ph.items) {
      const block = ids[it.lane - 1]!;
      const order = (orderIn.get(block) ?? 0) + 10;
      orderIn.set(block, order);
      let id = 'plan.' + it.refId + '.my';
      for (let n = 2; taken.has(id); n++) id = 'plan.' + it.refId + '.my' + n;
      taken.add(id);
      patches.push({ op: 'add', item: { id, phaseId: phaseIds[i]!, block, order, ...(isProject(it.refId) ? { projectId: it.refId } : { resourceId: it.refId }) } });
      count++;
    }
  });
  for (const g of spec.goals ?? []) patches.push({ op: 'goal', goal: { id: 'goal.' + slug(g.title), title: g.title, date: g.date, links: [] } });

  const first = spec.phases[0]!;
  const last = spec.phases.at(-1)!;
  const lines = [
    `Your plan: ${first.start} to ${last.end}, ${spec.phases.length} ${spec.phases.length === 1 ? 'phase' : 'phases'}, ${count} items (the old plan goes under Dropped, restorable)`,
    'Each day: ' + spec.lanes.map((l) => `${l.name} ${l.minutes} min${dayWords(l.days)}`).join(' · ') + ` from ${spec.dayStart ?? '18:00'}`,
    ...spec.phases.map((ph) => `${ph.title} (${ph.start} to ${ph.end}): ` + (ph.items.slice(0, 4).map((it) => titleOf(ctx, it.refId)).join(', ') || 'no items') + (ph.items.length > 4 ? ` +${ph.items.length - 4}` : '')),
    ...(spec.goals ?? []).map((g) => `Goal: ${g.title} by ${g.date}`),
  ];
  return { ok: true, proposal: { summary: spec.summary, lines, patches, core: core.data } };
}
