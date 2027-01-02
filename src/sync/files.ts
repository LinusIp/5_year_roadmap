/**
 * The files of the data repository: how local records become text, and how text becomes records again.
 *
 * Plain JSON and Markdown, so the repository can be read and edited by hand and outlives the app. JSON is
 * canonical (keys sorted, two-space indent, a final newline), so an unchanged record is an unchanged file and
 * a commit only shows what changed. Everything read back is validated with the same schemas as a backup.
 */
import { z } from 'zod';
import { canonical } from '../db/backup-file.ts';
import {
  CertStateSchema, CustomEntitySchema, DayLogSchema, MilestoneStateSchema, OverrideSchema, PaperStateSchema,
  PlanPatchSchema, BlogPostSchema, SleepNightSchema, QuizDaySchema, OwnMapSchema, MemoryFileSchema, PortfolioStateSchema, ChallengeEventSchema, ReplanRecordSchema, ReviewSchema, StoredSettingsSchema, UserItemStateSchema, WeekPickSchema,
} from '../db/types.ts';
import { legacyPlanPatches } from '../lib/plan.ts';
import type { BlogPost, MemoryFile, OwnMap, QuizDay, SleepNight, PortfolioState, ChallengeEvent, DayLog, Review, StoredSettingsInput, UserItemState } from '../db/types.ts';
import { formatRange, monthName } from '../lib/dates.ts';
import type { Project } from '../seed/schema.ts';

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function toJson(value: unknown): string {
  return JSON.stringify(canonical(value), null, 2) + '\n';
}

function parseJson<T>(text: string, schema: z.ZodType<T>, what: string): ParseResult<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: what + ' is not valid JSON' };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: what + ': ' + parsed.error.issues.slice(0, 3).map((i) => (i.path.join('.') || '(top)') + ' ' + i.message).join('; ') };
  return { ok: true, value: parsed.data };
}

const byRefId = <T extends { refId: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => a.refId.localeCompare(b.refId));

/* ------------------------------------------------------------------ state/items.json */

export const ItemsFileSchema = z.strictObject({
  format: z.literal('atlas-items'),
  version: z.literal(1),
  itemStates: z.array(UserItemStateSchema),
  paperStates: z.array(PaperStateSchema),
  certStates: z.array(CertStateSchema),
  milestoneStates: z.array(MilestoneStateSchema),
});
export type ItemsFile = z.infer<typeof ItemsFileSchema>;
export type ItemsData = Omit<ItemsFile, 'format' | 'version'>;

export function renderItems(data: ItemsData): string {
  return toJson({
    format: 'atlas-items',
    version: 1,
    itemStates: byRefId(data.itemStates),
    paperStates: byRefId(data.paperStates),
    certStates: byRefId(data.certStates),
    milestoneStates: byRefId(data.milestoneStates),
  });
}

export function parseItems(text: string): ParseResult<ItemsData> {
  const result = parseJson(text, ItemsFileSchema, 'state/items.json');
  if (!result.ok) return result;
  const { format: _format, version: _version, ...data } = result.value;
  return { ok: true, value: data };
}

/* ------------------------------------------------------------------ state/plan.json */

/**
 * Version 2 (flexibility brief) adds `patches`, the plan edits in order. Version 1, written by a device on an
 * older build, is still read: its plan-item overrides and custom plan items become patches.
 */
const PlanFileV1Schema = z.strictObject({
  format: z.literal('atlas-plan'),
  version: z.literal(1),
  overrides: z.array(OverrideSchema),
  customEntities: z.array(CustomEntitySchema),
  replans: z.array(ReplanRecordSchema),
  weekPicks: z.array(WeekPickSchema),
});
export const PlanFileSchema = PlanFileV1Schema.extend({ version: z.literal(2), patches: z.array(PlanPatchSchema) });
export type PlanFile = z.infer<typeof PlanFileSchema>;
export type PlanData = Omit<PlanFile, 'format' | 'version'>;

export function renderPlan(data: PlanData): string {
  const byKind = <T extends { kind: string; id: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => (a.kind + '/' + a.id).localeCompare(b.kind + '/' + b.id));
  return toJson({
    format: 'atlas-plan',
    version: 2,
    overrides: byKind(data.overrides),
    customEntities: byKind(data.customEntities),
    replans: [...data.replans].sort((a, b) => a.id.localeCompare(b.id)),
    weekPicks: [...data.weekPicks].sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    patches: [...data.patches].sort((a, b) => (a.at === b.at ? a.id.localeCompare(b.id) : a.at.localeCompare(b.at))),
  });
}

export function parsePlan(text: string): ParseResult<PlanData> {
  const result = parseJson(text, z.union([PlanFileSchema, PlanFileV1Schema]), 'state/plan.json');
  if (!result.ok) return result;
  if (result.value.version === 2) {
    const { format: _format, version: _version, ...data } = result.value;
    return { ok: true, value: data };
  }
  const { format: _format, version: _version, ...v1 } = result.value;
  const patches = legacyPlanPatches(v1.overrides, v1.customEntities, planUpdatedAt({ ...v1, patches: [] }) || '1970-01-01T00:00:00.000Z');
  return {
    ok: true,
    value: {
      ...v1,
      overrides: v1.overrides.filter((o) => o.kind !== 'planItem'),
      customEntities: v1.customEntities.filter((c) => c.kind !== 'planItem'),
      patches,
    },
  };
}

/** The newest change in the plan file, for last-writer-wins. */
export function planUpdatedAt(data: PlanData): string {
  let newest = '';
  for (const row of [...data.overrides, ...data.customEntities, ...data.replans, ...data.weekPicks, ...data.patches]) {
    if ((row.updatedAt ?? '') > newest) newest = row.updatedAt!;
  }
  return newest;
}

/* ------------------------------------------------------------------ state/challenges.json */

export const ChallengesFileSchema = z.strictObject({
  format: z.literal('atlas-challenges'),
  version: z.literal(1),
  events: z.array(ChallengeEventSchema),
});

export function renderChallenges(events: readonly ChallengeEvent[]): string {
  return toJson({ format: 'atlas-challenges', version: 1, events: [...events].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date))) });
}

export function parseChallenges(text: string): ParseResult<ChallengeEvent[]> {
  const result = parseJson(text, ChallengesFileSchema, 'state/challenges.json');
  return result.ok ? { ok: true, value: result.value.events } : result;
}

/* ------------------------------------------------------------------ blog/<date>.json */

/** A day's blog record as its file holds it: the date is the file's name. */
export const BlogFileSchema = BlogPostSchema.omit({ date: true });

export function renderBlogPost(post: BlogPost): string {
  const { date: _date, ...rest } = post;
  return toJson(rest);
}

export function parseBlogPost(text: string, date: string): ParseResult<BlogPost> {
  const result = parseJson(text, BlogFileSchema, 'blog/' + date + '.json');
  return result.ok ? { ok: true, value: { date, ...result.value } } : result;
}

/* ------------------------------------------------------------------ sleep/<date>.json */

/** A night as its file holds it: the wake-up date is the file's name. */
export const SleepFileSchema = SleepNightSchema.omit({ date: true });

export function renderSleep(night: SleepNight): string {
  const { date: _date, ...rest } = night;
  return toJson(rest);
}

export function parseSleep(text: string, date: string): ParseResult<SleepNight> {
  const result = parseJson(text, SleepFileSchema, 'sleep/' + date + '.json');
  return result.ok ? { ok: true, value: { date, ...result.value } } : result;
}

/* ------------------------------------------------------------------ quiz/<date>.json and maps/<id>.json */

/** A day's quiz as its file holds it: the date is the file's name. */
export const QuizFileSchema = QuizDaySchema.omit({ date: true });

export function renderQuiz(quiz: QuizDay): string {
  const { date: _date, ...rest } = quiz;
  return toJson(rest);
}

export function parseQuiz(text: string, date: string): ParseResult<QuizDay> {
  const result = parseJson(text, QuizFileSchema, 'quiz/' + date + '.json');
  return result.ok ? { ok: true, value: { date, ...result.value } } : result;
}

/** A roadmap of one's own as its file holds it, its id included: the file reads by itself. */
export function renderMap(map: OwnMap): string {
  return toJson(map);
}

export function renderMemory(memory: MemoryFile): string {
  return toJson(memory);
}
export function parseMemory(text: string): ParseResult<MemoryFile> {
  return parseJson(text, MemoryFileSchema, 'memory/about-me.json');
}
export function parseMap(text: string, id: string): ParseResult<OwnMap> {
  const result = parseJson(text, OwnMapSchema, 'maps/' + id + '.json');
  return result.ok && result.value.id !== id ? { ok: false, error: 'maps/' + id + '.json holds another roadmap' } : result;
}

/* ------------------------------------------------------------------ portfolio/<id>.json */

/** A portfolio project's progress as its file holds it: the project id is the file's name. */
export const PortfolioFileSchema = PortfolioStateSchema.omit({ id: true });

export function renderPortfolio(state: PortfolioState): string {
  const { id: _id, ...rest } = state;
  return toJson(rest);
}

export function parsePortfolio(text: string, id: string): ParseResult<PortfolioState> {
  const result = parseJson(text, PortfolioFileSchema, 'portfolio/' + id + '.json');
  return result.ok ? { ok: true, value: { id, ...result.value } } : result;
}

/* ------------------------------------------------------------------ state/settings.json */

export function renderSettings(settings: StoredSettingsInput): string {
  return toJson(settings);
}

/** Version 1 or 2: the app upgrades when it reads (src/lib/settings.ts). */
export function parseSettings(text: string): ParseResult<StoredSettingsInput> {
  return parseJson(text, StoredSettingsSchema, 'state/settings.json');
}

/* ------------------------------------------------------------------ log/YYYY/MM/YYYY-MM-DD.json */

export function renderDay(log: DayLog): string {
  return toJson(log);
}

export function parseDay(text: string, path: string): ParseResult<DayLog> {
  return parseJson(text, DayLogSchema, path);
}

/* ------------------------------------------------------------------ reviews/*.md */

/**
 * A review is Markdown to read on GitHub, with the record itself as front matter (JSON is valid YAML), so it
 * reads back exactly.
 */
export function renderReview(review: Review): string {
  const lines = ['---', JSON.stringify(canonical(review)), '---', ''];
  const start = review.periodStart;
  if (review.kind === 'week') lines.push('# Week of ' + formatRange(start, addSix(start)));
  else if (review.kind === 'month') lines.push('# ' + monthName(Number(start.slice(5, 7)) - 1) + ' ' + start.slice(0, 4));
  else lines.push('# ' + review.id.slice('quarter:'.length).replace('-', ' '));
  lines.push('');
  if (review.completedAt) lines.push('Reviewed on ' + review.completedAt + '.', '');
  if (review.snapshot) {
    const hours = (m: number): string => (m / 60).toFixed(1).replace(/\.0$/, '') + ' h';
    lines.push(hours(review.snapshot.totalMinutes) + ' of ' + hours(review.snapshot.targetMinutes) + ', ' + review.snapshot.daysCounted + ' days counted.', '');
  }
  const next = review.kind === 'week' ? 'next week' : review.kind === 'month' ? 'next month' : 'next quarter';
  const sections: [string, string | undefined][] = [
    ['What worked', review.worked],
    ["What didn't", review.didnt],
    ['What changes ' + next, review.changes],
  ];
  if (review.kind === 'month' && review.projectShipped !== undefined) lines.push('A project shipped: ' + (review.projectShipped ? 'yes' : 'no') + '.', '');
  if (review.question) sections.unshift(["This quarter's research question", review.question]);
  if (review.reportUrl) lines.push('Report: ' + review.reportUrl, '');
  for (const [title, text] of sections) {
    if (!text?.trim()) continue;
    lines.push('## ' + title, '', text.trim(), '');
  }
  return lines.join('\n').trimEnd() + '\n';
}

function addSix(date: string): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}

export function parseReview(text: string, path: string): ParseResult<Review> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!m) return { ok: false, error: path + ' has no front matter' };
  return parseJson(m[1]!, ReviewSchema, path);
}

/* ------------------------------------------------------------------ projects/<id>.md (generated) */

export function renderProject(project: Project, state: UserItemState | undefined): string {
  const done = new Set(state?.unitsDone ?? []);
  const lines = ['# ' + project.title, ''];
  const facts = [
    project.number !== undefined ? 'No. ' + project.number : null,
    project.cadence === 'weekly' ? 'Weekly build' : project.cadence === 'monthly' ? 'Monthly project' : project.cadence === 'research' ? 'Research' : 'Capstone',
    project.estHours + ' h',
    'Status: ' + (state?.status ?? 'todo'),
  ].filter(Boolean);
  lines.push(facts.join(' · '), '');
  if (state?.repoUrl) lines.push('Repository: ' + state.repoUrl);
  if (state?.demoUrl) lines.push('Demo: ' + state.demoUrl);
  if (state?.repoUrl || state?.demoUrl) lines.push('');
  lines.push(project.brief.trim(), '', '## Done when', '');
  project.acceptance.forEach((criterion, i) => lines.push('- [' + (done.has('criterion-' + (i + 1)) ? 'x' : ' ') + '] ' + criterion));
  lines.push('');
  if (state?.writeUp?.trim()) lines.push('## Write-up', '', state.writeUp.trim(), '');
  if (state?.notes?.trim()) lines.push('## Notes', '', state.notes.trim(), '');
  return lines.join('\n').trimEnd() + '\n';
}

/* ------------------------------------------------------------------ README.md */

export function renderReadme(appUrl: string): string {
  return `# Atlas data

This private repository is where [Atlas](${appUrl}) keeps your learning log and progress. Atlas writes it; you can
read it here, edit it by hand, or take it elsewhere. Every study session is one commit.

| Path | What is in it |
|---|---|
| \`state/items.json\` | The status, ticked units, notes and links of every course, book, project, paper, certificate and milestone |
| \`state/plan.json\` | Your edits to the plan: moved and added items, re-plans, the builds you picked |
| \`state/settings.json\` | Blocks, day templates, the weekly pattern, date ranges, pace and layout. Never the token. |
| \`state/challenges.json\` | Catalogue challenges solved (and in which language), skipped or hidden for a day |
| \`log/YYYY/MM/YYYY-MM-DD.json\` | One day: the time logged, blocks done, reflection and energy |
| \`log/YYYY/MM/YYYY-MM-DD.md\` | The same day to read on GitHub, generated |
| \`reviews/\` | Weekly (\`2026-W41.md\`), monthly (\`2026-10.md\`) and quarterly (\`2027-Q1.md\`) reviews |
| \`projects/\` | Each project's write-up, links and checklist, generated |
| \`research/\` | Your quarterly research reports. Atlas never writes here. |

Editing by hand: keep the JSON valid and the ids as they are. Atlas reads \`state/\`, \`log/\` and \`reviews/\` back
on its next sync; a file it cannot read is left alone and named in Settings. The Markdown day files and project
pages are rewritten from the JSON, so edit the JSON instead.
`;
}
