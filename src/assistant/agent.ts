/**
 * The assistant's conversation: Gemini, through the Atlas API's relay (server/assistant.ts), with the tools of
 * tools.ts run here in the browser. One `send` is one person message: the model may call tools several times
 * before it answers in words; a proposal it makes is kept for the screen to preview, never applied here.
 */
import { addPlanEdit } from '../db/edits.ts';
import { saveCore } from '../screens/settings/shared.tsx';
import { buildFullPlan, buildProposal, getPhase, planOverview, searchLibrary } from './tools.ts';
import type { AssistantContext, Proposal } from './tools.ts';
import { holdUpdatesWhile } from '../pwa/register.ts';

export interface Part {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  thoughtSignature?: string;
  thought?: boolean;
}
export interface Content {
  role: 'user' | 'model';
  parts: Part[];
}

export type ChatEntry =
  | { kind: 'person'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'proposal'; id: number; proposal: Proposal; state: 'open' | 'applied' | 'dismissed' }
  | { kind: 'error'; text: string }
  /** A step the assistant took: "Searching the Library: unity". */
  | { kind: 'activity'; text: string };

/** The relay call: the Atlas API with a fresh sign-in token. Injected, so tests can stand in for Gemini. */
export type Relay = (body: unknown) => Promise<{ ok: true; candidates: { content?: Content; finishReason?: string }[]; usage?: { today: number; limit: number } } | { ok: false; message: string; /** A passing failure (Gemini slow or busy): the same step is worth one more try. */ passing?: boolean }>;

const MAX_STEPS = 14;

/** What Atlas is, so the assistant can answer questions about it as well as build plans. */
const ABOUT_ATLAS = [
  'About Atlas (answer questions about it from this, never invent features):',
  '- Atlas is a free five-year personal learning plan app made by Abdulloh Shavkatjonov, an AI & Robotics student at',
  '  New Uzbekistan University and game developer, for his own plan (2026-09-21 to 2031-08-31); anyone can shape a copy',
  '  of it into their own. It works in the browser and installs on a phone like an app (works offline).',
  '- Screens: Today (the one block to do now, a timer, the day\'s blocks, a check-in), Plan (phases and the five lanes,',
  '  forecasts, goals, re-plan), Calendar, Library (thousands of free courses, books, papers, projects, by shelf and',
  '  path), Stats (hours, streak, heatmap), Focus (calm music sessions while studying), Settings (schedule, blocks,',
  '  layout, themes). Every plan edit is undoable; nothing changes without the person choosing it.',
  '- The default day is five two-hour study blocks (lanes); each lane works through its items in order, phase by phase.',
  '- With a free account (Google or email) the plan, progress and settings sync to every device.',
].join('\n');

export function systemPrompt(ctx: AssistantContext): string {
  return [
    'You are Atlas, the assistant inside the Atlas learning-plan app. You talk like a friendly, sharp mentor.',
    "Your job: build THIS person a complete plan of their own in Atlas (for the time span they ask: months, one year,",
    '   five years), replacing the example plan, and answer their questions about Atlas.',
    '',
    'How to work (you are an agent: you do the work, you do not just talk about it):',
    '1. If you do not yet know their goal, their current level, their time per day and how long the plan should run,',
    '   ask for what is missing in ONE short message (at most two questions). If they said enough, start building.',
    '2. Research with your tools: search_library for the subjects they need (several searches: foundations, the core',
    '   skill, projects), and get_phase for the phases you will change. Prefer free items, intro level for beginners.',
    '3. For a new plan, call build_plan ONCE with the complete plan: their own lanes (what they study each day, with',
    '   minutes and weekdays that fit their real time), phases that cover the WHOLE span they asked for (start to end,',
    "   no gaps, each with a title and goal; 3 to 8 phases is typical), each phase's Library items per lane in study",
    '   order (2 to 8 per lane, fewer only where the Library has nothing that fits), and their goals with dates. It replaces the example plan',
    "   entirely: none of Abdulloh's courses, lanes or phases stay. Plans start from today's date.",
    '   Fit their time exactly: "a day" or "every day" means all seven days (leave days out); only when they say weekdays,',
    '   give each lane days [1,2,3,4,5]. A lane\'s items in a phase',
    '   must fit its hours there (search results show hours), so spread long courses over later phases.',
    '   For small edits to a plan that is already theirs, use propose_changes instead.',
    '4. Then reply in a few short lines: what you built and why, and "tap Apply to make it your Atlas".',
    ctx.guest
      ? '5. They are a guest (no account yet). After they apply, tell them to sign in or create a free account to keep their plan on every device; a "Keep your Atlas" button appears for that.'
      : '5. They are signed in: their plan syncs to their account by itself.',
    '',
    'Any field: Atlas serves people from every field, not only computer science: medicine, nursing, biology, chemistry,',
    '   physics, maths, and civil, mechanical, electrical, chemical, aerospace, energy or software engineering; school',
    '   pupils, students, and people changing career.',
    '- Build around THEIR field: name the lanes for its subjects (a medical student: Anatomy, Physiology, Biochemistry,',
    '  Clinical skills), search each subject by itself, and go from foundations to core to practice. Leave programming',
    '  and AI out unless they ask for them or their work clearly needs them.',
    '- Use the words of their exams, degree and job. If they follow a university or exam syllabus, ask for it and fit it.',
    '- If the Library holds little or nothing for a field (law, business, languages, art: search results say so), tell them',
    '  plainly. NEVER fill such a plan with items about something else: general talks on research, careers or study skills',
    '  do not count as their subject. Still build it: lanes, phases and goals with an EMPTY items list, and write the',
    "  topics to study, in order, in each phase's goal. Then say they can add their own books and courses with",
    '  Library > Add a resource.',
    '- Regulated work (medicine, nursing, pharmacy, structural or electrical safety): the plan supports study, it does not',
    '  replace the degree, supervised training or licence; say so once, briefly. Do not diagnose or advise on treatment.',
    '',
    'Rules:',
    '- Only use ids from the overview, get_phase or search_library. Never invent a course, an id or a feature.',
    '- build_plan and propose_changes change nothing by themselves: they see a preview and tap Apply. If one returns',
    '  errors, fix them and call it again.',
    '- Keep replies short and human (no long lists unless asked). Answer in the language they write in.',
    '- Off-topic requests: answer briefly if harmless, then steer back to their plan.',
    '',
    ABOUT_ATLAS,
    '',
    "The person's plan now (Abdulloh's plan until they change it):",
    planOverview(ctx),
  ].join('\n');
}

const TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'get_phase',
        description: "One phase of the plan in full: every lane's items in order, with planItemId, refId, title and status (todo, active, done), and dropped items.",
        parameters: { type: 'OBJECT', properties: { phaseId: { type: 'STRING' } }, required: ['phaseId'] },
      },
      {
        name: 'search_library',
        description: 'Searches the Library (courses, books, tutorials, papers, projects). Returns up to 12 matches with refId, level, hours and whether it is on the plan.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: 'Words to look for, e.g. "reinforcement learning", "unity 2d", "linear algebra".' },
            track: { type: 'STRING', description: 'Optional track id from the overview.' },
            level: { type: 'STRING', enum: ['intro', 'intermediate', 'advanced'] },
            type: { type: 'STRING', enum: ['course', 'lectures', 'book', 'tutorial', 'article', 'paper', 'repo', 'cert', 'problems', 'practice', 'tool'] },
            kind: { type: 'STRING', enum: ['resource', 'project'] },
          },
        },
      },
      {
        name: 'build_plan',
        description:
          "Builds the person's complete plan, replacing the example plan entirely (its items go under Dropped, restorable): their daily lanes become the schedule, the phases cover the whole time span, and each phase's lanes are filled with Library items that are truly about their subject (items may be an empty list when the Library has none). Shown as one preview with an Apply button; changes nothing by itself.",
        parameters: {
          type: 'OBJECT',
          properties: {
            summary: { type: 'STRING', description: 'One sentence: what this plan is for.' },
            dayStart: { type: 'STRING', description: 'When their study time starts each day, HH:MM (default 18:00).' },
            lanes: {
              type: 'ARRAY',
              description: 'Their daily lanes, in the order of the day, 1 to 8.',
              items: {
                type: 'OBJECT',
                properties: {
                  name: { type: 'STRING', description: 'e.g. "Python", "Projects", "English".' },
                  minutes: { type: 'INTEGER', description: 'Minutes a day, 10 to 480.' },
                  days: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'Weekdays, 0 = Sunday … 6 = Saturday. Weekdays only = [1,2,3,4,5]. Omit only when they study every day.' },
                },
                required: ['name', 'minutes'],
              },
            },
            phases: {
              type: 'ARRAY',
              description: 'The phases in order, covering the whole span, 1 to 16.',
              items: {
                type: 'OBJECT',
                properties: {
                  title: { type: 'STRING' },
                  start: { type: 'STRING', description: 'YYYY-MM-DD.' },
                  end: { type: 'STRING', description: 'YYYY-MM-DD.' },
                  goal: { type: 'STRING', description: 'What they can do by the end of it.' },
                  items: {
                    type: 'ARRAY',
                    items: {
                      type: 'OBJECT',
                      properties: {
                        lane: { type: 'INTEGER', description: 'The lane number: 1 = the first lane.' },
                        refId: { type: 'STRING', description: 'A refId from search_library.' },
                      },
                      required: ['lane', 'refId'],
                    },
                  },
                },
                required: ['title', 'start', 'end', 'goal', 'items'],
              },
            },
            goals: {
              type: 'ARRAY',
              items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, date: { type: 'STRING', description: 'YYYY-MM-DD.' } }, required: ['title', 'date'] },
            },
          },
          required: ['summary', 'lanes', 'phases'],
        },
      },
      {
        name: 'propose_changes',
        description: 'Checks a set of plan and schedule changes and shows them to the person as a preview with an Apply button. Changes nothing by itself.',
        parameters: {
          type: 'OBJECT',
          properties: {
            summary: { type: 'STRING', description: 'One sentence: what this does for them.' },
            changes: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  op: { type: 'STRING', enum: ['add_item', 'drop_item', 'restore_item', 'move_item', 'swap_item', 'edit_phase', 'set_goal', 'set_block'] },
                  refId: { type: 'STRING', description: 'add_item, swap_item: a Library refId.' },
                  planItemId: { type: 'STRING', description: 'drop_item, restore_item, move_item, swap_item.' },
                  phaseId: { type: 'STRING', description: 'add_item, move_item, edit_phase.' },
                  block: { type: 'STRING', description: 'add_item, move_item, set_block: a block id such as A.' },
                  position: { type: 'INTEGER', description: 'add_item, move_item: 1 = first in the lane; omit for last.' },
                  title: { type: 'STRING', description: 'edit_phase, set_goal.' },
                  goal: { type: 'STRING', description: 'edit_phase: the phase goal.' },
                  start: { type: 'STRING', description: 'edit_phase: YYYY-MM-DD.' },
                  end: { type: 'STRING', description: 'edit_phase: YYYY-MM-DD.' },
                  date: { type: 'STRING', description: 'set_goal: YYYY-MM-DD.' },
                  links: { type: 'ARRAY', items: { type: 'STRING' }, description: 'set_goal: refIds the goal depends on.' },
                  minutes: { type: 'INTEGER', description: 'set_block: minutes a day, 0 to 720.' },
                  days: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'set_block: weekdays, 0 = Sunday … 6 = Saturday.' },
                  name: { type: 'STRING', description: 'set_block: a new name.' },
                },
                required: ['op'],
              },
            },
          },
          required: ['summary', 'changes'],
        },
      },
    ],
  },
];

/** Drops the keys Gemini sends as null for optional fields, so the change schema sees them as absent. */
function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== '').map(([k, v]) => [k, clean(v)]));
  return value;
}

/** Replies on their way, across every agent; a new version of the app waits for them. */
let replying = 0;
holdUpdatesWhile(() => replying > 0);

export class Conversation {
  readonly history: Content[] = [];
  readonly entries: ChatEntry[] = [];
  private proposals = 0;
  private notes: string[] = [];
  private readonly relay: Relay;
  usage: { today: number; limit: number } | null = null;

  constructor(relay: Relay) {
    this.relay = relay;
  }

  /** Runs one turn. `ctx` is read fresh each time, so an applied proposal is seen in the next answer. */
  async send(text: string, ctx: AssistantContext, onUpdate: () => void = () => undefined): Promise<void> {
    replying += 1;
    try {
      await this.turn(text, ctx, onUpdate);
    } finally {
      replying -= 1;
    }
  }

  private async turn(text: string, ctx: AssistantContext, onUpdate: () => void): Promise<void> {
    const note = this.notes.length ? '[' + this.notes.join(' ') + ']\n' : '';
    this.notes = [];
    this.entries.push({ kind: 'person', text });
    this.history.push({ role: 'user', parts: [{ text: note + text }] });
    onUpdate();

    for (let step = 0; step < MAX_STEPS; step++) {
      const ask = () => this.relay({ systemInstruction: { parts: [{ text: systemPrompt(ctx) }] }, contents: this.history, tools: TOOLS });
      let result = await ask();
      // A plan takes ten steps or so: one slow answer must not throw the whole conversation away.
      if (!result.ok && result.passing) result = await ask();
      if (!result.ok) {
        this.entries.push({ kind: 'error', text: result.message });
        // The person's message stays visible; it is taken out of what Gemini sees so a retry starts clean.
        this.trimToLastAnswer();
        onUpdate();
        return;
      }
      if (result.usage) this.usage = result.usage;
      const content = result.candidates[0]?.content;
      if (!content || !content.parts?.length) {
        this.entries.push({ kind: 'error', text: result.candidates[0]?.finishReason === 'SAFETY' ? 'The assistant could not answer that. Try saying it another way.' : 'The assistant did not answer. Try again.' });
        this.trimToLastAnswer();
        onUpdate();
        return;
      }
      this.history.push({ role: 'model', parts: content.parts });
      const words = content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
      if (words) this.entries.push({ kind: 'assistant', text: words });
      const calls = content.parts.filter((p) => p.functionCall);
      onUpdate();
      if (calls.length === 0) return;

      const responses: Part[] = [];
      for (const part of calls) {
        const { name, args = {} } = part.functionCall!;
        responses.push({ functionResponse: { name, response: this.runTool(name, clean(args) as Record<string, unknown>, ctx) } });
      }
      this.history.push({ role: 'user', parts: responses });
      onUpdate();
    }
    this.entries.push({ kind: 'error', text: 'The assistant took too many steps. Try asking more simply.' });
    onUpdate();
  }

  private runTool(name: string, args: Record<string, unknown>, ctx: AssistantContext): Record<string, unknown> {
    if (name === 'get_phase') {
      const id = String(args.phaseId ?? '');
      this.entries.push({ kind: 'activity', text: 'Looking at ' + (ctx.seed.phases.find((p) => p.id === id)?.title ?? 'a phase') });
      return { result: getPhase(ctx, id) };
    }
    if (name === 'search_library') {
      this.entries.push({ kind: 'activity', text: 'Searching the Library: ' + (String(args.query ?? '') || 'everything') });
      return { result: searchLibrary(ctx, args as Parameters<typeof searchLibrary>[1]) };
    }
    if (name === 'propose_changes' || name === 'build_plan') {
      this.entries.push({ kind: 'activity', text: 'Building your plan' });
      const built = name === 'build_plan' ? buildFullPlan(ctx, args) : buildProposal(ctx, args);
      if (!built.ok) return { ok: false, errors: built.errors };
      const id = ++this.proposals;
      this.entries.push({ kind: 'proposal', id, proposal: built.proposal, state: 'open' });
      return { ok: true, shownToPerson: true, preview: built.proposal.lines, note: 'Nothing is changed until they tap Apply.' };
    }
    return { error: 'Unknown tool ' + name };
  }

  /** After a failed call: drops what Gemini has not answered, so the conversation stays well-formed. */
  private trimToLastAnswer(): void {
    while (this.history.length && !(this.history.at(-1)!.role === 'model' && !this.history.at(-1)!.parts.some((p) => p.functionCall))) this.history.pop();
  }

  /** Applies an open proposal: its plan edits as one undoable group, then the schedule change. */
  async apply(id: number): Promise<string | null> {
    const entry = this.entries.find((e): e is Extract<ChatEntry, { kind: 'proposal' }> => e.kind === 'proposal' && e.id === id);
    if (!entry || entry.state !== 'open') return null;
    const { proposal } = entry;
    if (proposal.patches.length) await addPlanEdit(proposal.patches, 'Assistant: ' + proposal.summary);
    if (proposal.core) {
      const core = proposal.core;
      const problem = await saveCore(() => core);
      if (problem) return 'The plan changes were applied, but the schedule change was not: ' + problem;
    }
    entry.state = 'applied';
    this.notes.push('I applied your proposal "' + proposal.summary + '".');
    return null;
  }

  dismiss(id: number): void {
    const entry = this.entries.find((e) => e.kind === 'proposal' && e.id === id);
    if (entry && entry.kind === 'proposal' && entry.state === 'open') {
      entry.state = 'dismissed';
      this.notes.push('I did not apply your proposal "' + entry.proposal.summary + '".');
    }
  }
}
