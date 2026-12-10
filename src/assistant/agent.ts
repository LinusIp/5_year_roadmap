/**
 * The assistant's conversation: Gemini, through the Atlas API's relay (server/assistant.ts), with the tools of
 * tools.ts run here in the browser. One `send` is one person message: the model may call tools several times
 * before it answers in words; a proposal it makes is kept for the screen to preview, never applied here.
 */
import { addPlanEdit } from '../db/edits.ts';
import { saveCore } from '../screens/settings/shared.tsx';
import { buildProposal, getPhase, planOverview, searchLibrary } from './tools.ts';
import type { AssistantContext, Proposal } from './tools.ts';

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
  | { kind: 'error'; text: string };

/** The relay call: the Atlas API with a fresh sign-in token. Injected, so tests can stand in for Gemini. */
export type Relay = (body: unknown) => Promise<{ ok: true; candidates: { content?: Content; finishReason?: string }[]; usage?: { today: number; limit: number } } | { ok: false; message: string }>;

const MAX_STEPS = 8;

export function systemPrompt(ctx: AssistantContext): string {
  return [
    'You are the Atlas assistant, inside Atlas: a five-year personal learning plan (AI, game development, maths and',
    'physics, coding and more) with a daily schedule of study blocks and a large Library of courses, books and projects.',
    'Your job: help this person make the plan and the Library fit THEM. Talk with them first: their goals (a job, a',
    'degree, a field), what they already know, how many hours a day they really have and on which days, deadlines, and',
    'what they want less or more of. Ask one or two short questions at a time; do not interrogate.',
    'When you know enough, propose concrete changes with propose_changes: add Library items to lanes, drop or swap',
    'items that do not fit, move items between phases, retitle phases or set goals, change block minutes or weekdays.',
    'Rules:',
    '- Only use ids you got from the overview, get_phase or search_library. Never invent a course or an id.',
    '- Look items up with search_library before adding them; prefer free items unless they say otherwise.',
    '- Keep each proposal focused (a handful of changes) and explain why in one or two sentences.',
    '- propose_changes does NOT change anything: the person sees a preview and decides. Say so, briefly.',
    '- If propose_changes returns errors, fix them and call it again.',
    '- Be warm, practical and short. Answer in the language the person writes in.',
    '',
    "The person's plan now:",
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
    const note = this.notes.length ? '[' + this.notes.join(' ') + ']\n' : '';
    this.notes = [];
    this.entries.push({ kind: 'person', text });
    this.history.push({ role: 'user', parts: [{ text: note + text }] });
    onUpdate();

    for (let step = 0; step < MAX_STEPS; step++) {
      const result = await this.relay({ systemInstruction: { parts: [{ text: systemPrompt(ctx) }] }, contents: this.history, tools: TOOLS });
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
    if (name === 'get_phase') return { result: getPhase(ctx, String(args.phaseId ?? '')) };
    if (name === 'search_library') return { result: searchLibrary(ctx, args as Parameters<typeof searchLibrary>[1]) };
    if (name === 'propose_changes') {
      const built = buildProposal(ctx, args);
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
