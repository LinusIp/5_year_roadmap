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
  lines.push('Tracks (for search filters): ' + ctx.seed.tracks.map((t) => t.id).join(', ') + '.');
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

export function searchLibrary(ctx: AssistantContext, args: { query?: string; track?: string; level?: string; type?: string; kind?: string }): unknown {
  const words = (args.query ?? '').toLowerCase().split(/\W+/).filter((w) => w.length > 1);
  const planned = new Set(ctx.seed.plan.map(refOf));
  type Hit = { id: string; kind: 'resource' | 'project'; title: string; text: string; tracks: string[]; level?: string; type?: string; hours?: number; summary?: string };
  const all: Hit[] = [
    ...(args.kind === 'project'
      ? []
      : ctx.library.map((r) => ({
          id: r.id,
          kind: 'resource' as const,
          title: r.title,
          text: [r.title, r.short, r.provider, r.summary, r.type, ...r.tracks].join(' ').toLowerCase(),
          tracks: r.tracks as string[],
          level: r.level,
          type: r.type,
          hours: r.estHours,
          ...(r.summary ? { summary: r.summary } : {}),
        }))),
    ...(args.kind === 'resource'
      ? []
      : ctx.seed.projects.map((p) => ({ id: p.id, kind: 'project' as const, title: p.title, text: [p.title, p.brief, ...p.tracks].join(' ').toLowerCase(), tracks: p.tracks as string[], summary: p.brief }))),
  ];
  const scored = all
    .filter((h) => (!args.track || h.tracks.includes(args.track)) && (!args.level || h.level === args.level) && (!args.type || h.type === args.type))
    .map((h) => ({ h, score: words.length === 0 ? 1 : words.reduce((s, w) => s + (h.title.toLowerCase().includes(w) ? 3 : h.text.includes(w) ? 1 : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
  return {
    results: scored.map(({ h }) => ({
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
