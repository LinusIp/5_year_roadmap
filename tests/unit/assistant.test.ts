/**
 * The assistant (src/assistant): its read tools, proposals checked against the real curriculum, and a whole
 * conversation with a scripted stand-in for Gemini, through to Apply storing one undoable plan edit.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';
import { splitSeed } from '../../scripts/lib/vite-plugin-seed.ts';
import { resetAll } from '../../src/db/backup.ts';
import { db } from '../../src/db/db.ts';
import { undoLastPlanEdit } from '../../src/db/edits.ts';
import { Conversation } from '../../src/assistant/agent.ts';
import type { Content, Relay } from '../../src/assistant/agent.ts';
import { buildFullPlan, buildProposal, getPhase, planOverview, searchLibrary } from '../../src/assistant/tools.ts';
import type { AssistantContext } from '../../src/assistant/tools.ts';
import { defaultSettings } from '../../src/lib/settings.ts';
import { resolveSeed, stampPatches } from '../../src/lib/plan.ts';
import type { AppSeed } from '../../src/seed/schema.ts';

const seed = splitSeed(loadSeedOrThrow()).app as AppSeed;
const ctx = (s: AppSeed = seed): AssistantContext => ({ seed: s, settings: defaultSettings(seed.settings), states: new Map(), library: s.resources, today: '2026-12-10' });
const lane = (s: AppSeed, phaseId: string, block: string) => s.plan.filter((i) => i.phaseId === phaseId && i.block === block).sort((a, b) => a.order - b.order);
const refOf = (i: { resourceId?: string; projectId?: string }) => i.resourceId ?? i.projectId;
const firstPhase = seed.phases[0]!.id;

afterEach(async () => {
  await resetAll();
});

describe('what the assistant can see', () => {
  it('summarises the schedule, every phase and the tracks in the system prompt', () => {
    const text = planOverview(ctx());
    for (const b of seed.settings.blocks) expect(text).toContain(`- ${b.id}: ${b.name}`);
    for (const p of seed.phases) expect(text).toContain(`- ${p.id}: ${p.title}`);
  });

  it('lists a phase lane by lane with plan item ids, and says which phases exist when asked for one that does not', () => {
    const phase = getPhase(ctx(), firstPhase) as { lanes: { block: string; items: { planItemId: string; position: number }[] }[] };
    expect(phase.lanes.length).toBeGreaterThan(0);
    expect(phase.lanes[0]!.items[0]!.position).toBe(1);
    expect(JSON.stringify(getPhase(ctx(), 'nope'))).toContain(firstPhase);
  });

  it('finds Library items by words, best title matches first, and filters by kind', () => {
    const hits = (searchLibrary(ctx(), { query: 'linear algebra' }) as { results: { refId: string; title: string; kind: string }[] }).results;
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.title.toLowerCase()).toMatch(/linear|algebra/);
    const projects = (searchLibrary(ctx(), { query: 'game', kind: 'project' }) as { results: { kind: string }[] }).results;
    expect(projects.every((h) => h.kind === 'project')).toBe(true);
  });
});

describe('the Library search, for people of every field', () => {
  const whole: AssistantContext = { ...ctx(), library: loadSeedOrThrow().resources as AssistantContext['library'] };
  const find = (query: string, more: object = {}) => searchLibrary(whole, { query, kind: 'resource', ...more }) as { results: { title: string; tracks: string[]; level?: string }[]; note?: string };

  it('understands a job or a field, not only the words in a title', () => {
    for (const query of ['I want to become a doctor', 'nursing', 'pharmacology', 'medicine']) {
      expect(find(query).results.slice(0, 3).every((r) => r.tracks.includes('med')), query).toBe(true);
    }
    expect(find('biologist').results.slice(0, 3).every((r) => r.tracks.includes('bio'))).toBe(true);
  });

  it('starts someone who wants to become something with intro material', () => {
    expect(find('I want to become a doctor').results.slice(0, 5).every((r) => r.level === 'intro' && r.tracks.includes('med'))).toBe(true);
  });

  it('takes "for beginners" as a level, not as a subject', () => {
    const top = find('biology for beginners').results.slice(0, 4);
    expect(top.every((r) => /biology/i.test(r.title))).toBe(true);
    expect(top.every((r) => r.level !== 'advanced')).toBe(true);
  });

  it('says so when nothing covers the words', () => {
    expect(find('underwater basket weaving').note).toMatch(/Few or no items/);
    expect(find('linear algebra').note).toBeUndefined();
  });
});

describe('proposals', () => {
  it('turns adds, drops and a block change into plan patches and a schedule, each described', () => {
    const target = lane(seed, firstPhase, 'E')[0]!;
    const block = seed.settings.blocks[0]!;
    const result = buildProposal(ctx(), {
      summary: 'More statistics, less of the first maths item',
      changes: [
        { op: 'add_item', refId: 'harvard-stat-110', phaseId: firstPhase, block: 'E', position: 1 },
        { op: 'drop_item', planItemId: target.id },
        { op: 'set_block', block: block.id, minutes: 60 },
      ],
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.lines).toHaveLength(3);
    expect(result.proposal.core!.blocks.find((b) => b.id === block.id)!.minutes).toBe(60);

    const after = resolveSeed(seed, [], [], stampPatches(result.proposal.patches, 'test'));
    expect(refOf(lane(after, firstPhase, 'E')[0]!)).toBe('harvard-stat-110');
    expect(after.dropped!.map((i) => i.id)).toContain(target.id);
  });

  it('refuses invented ids, unknown phases and blocks, and bad dates, with messages the model can act on', () => {
    const result = buildProposal(ctx(), {
      summary: 'Bad',
      changes: [
        { op: 'add_item', refId: 'made-up-course', phaseId: firstPhase, block: 'E' },
        { op: 'add_item', refId: 'harvard-stat-110', phaseId: 'no-such-phase', block: 'E' },
        { op: 'drop_item', planItemId: 'plan.nothing' },
        { op: 'set_goal', title: 'Job', date: 'next year' },
        { op: 'set_block', block: 'Z', minutes: 10 },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(5);
    expect(result.errors[0]).toMatch(/search_library/);
  });

  it('applies changes in order, so two adds to one lane both land where asked', () => {
    const result = buildProposal(ctx(), {
      summary: 'Two in a row',
      changes: [
        { op: 'add_item', refId: 'harvard-stat-110', phaseId: firstPhase, block: 'E', position: 1 },
        { op: 'add_item', refId: 'cs50x', phaseId: firstPhase, block: 'E', position: 2 },
      ],
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    const after = resolveSeed(seed, [], [], stampPatches(result.proposal.patches, 'test'));
    expect(lane(after, firstPhase, 'E').slice(0, 2).map(refOf)).toEqual(['harvard-stat-110', 'cs50x']);
  });
});

describe('a conversation', () => {
  /** A stand-in for Gemini that answers from a script, one reply per call, and records what it was sent. */
  function scripted(replies: Content[]): { relay: Relay; sent: unknown[] } {
    const sent: unknown[] = [];
    let n = 0;
    const relay: Relay = async (body) => {
      sent.push(structuredClone(body));
      const content = replies[n++];
      return content ? { ok: true, candidates: [{ content }], usage: { today: n, limit: 100 } } : { ok: false, message: 'no more replies' };
    };
    return { relay, sent };
  }

  it('runs the tools the model asks for, shows its proposal, and Apply stores one undoable edit', async () => {
    const { relay, sent } = scripted([
      { role: 'model', parts: [{ functionCall: { name: 'search_library', args: { query: 'statistics', track: null } } }] },
      {
        role: 'model',
        parts: [
          { text: 'Here is a plan with more statistics.' },
          { functionCall: { name: 'propose_changes', args: { summary: 'Start with statistics', changes: [{ op: 'add_item', refId: 'harvard-stat-110', phaseId: firstPhase, block: 'E', position: 1 }] } } },
        ],
      },
      { role: 'model', parts: [{ text: 'Tap Apply if it looks right.' }] },
    ]);
    const chat = new Conversation(relay);
    await chat.send('I love statistics', ctx());

    // The steps it took show between the messages: the search, then building the plan.
    expect(chat.entries.map((e) => e.kind)).toEqual(['person', 'activity', 'assistant', 'activity', 'proposal', 'assistant']);
    expect(chat.entries.filter((e) => e.kind === 'activity').map((e) => (e as { text: string }).text)).toEqual(['Searching the Library: statistics', 'Building your plan']);
    expect(chat.usage).toEqual({ today: 3, limit: 100 });
    // The tool's answer went back to the model as a function response.
    const second = sent[1] as { contents: Content[] };
    expect(second.contents.at(-1)!.parts[0]!.functionResponse!.name).toBe('search_library');

    const proposal = chat.entries.find((e) => e.kind === 'proposal')!;
    expect(proposal.kind === 'proposal' && proposal.proposal.lines[0]).toMatch(/^Add /);
    expect(await db.planPatches.count()).toBe(0);
    expect(await chat.apply(proposal.kind === 'proposal' ? proposal.id : -1)).toBeNull();
    // The add and the lane's renumbering: several patches, one group, one Undo.
    const stored = await db.planPatches.toArray();
    expect(stored.length).toBeGreaterThan(0);
    expect(new Set(stored.map((p) => p.group)).size).toBe(1);
    expect(stored[0]!.label).toBe('Assistant: Start with statistics');
    expect(await undoLastPlanEdit()).toBe('Assistant: Start with statistics');
  });

  it('tries a step once more when Gemini was only slow or busy, and no more than once', async () => {
    let calls = 0;
    const chat = new Conversation(async () => (++calls === 1 ? { ok: false, message: 'timed out', passing: true } : { ok: true, candidates: [{ content: { role: 'model', parts: [{ text: 'Hi' }] } }] }));
    await chat.send('Hello', ctx());
    expect(chat.entries.map((e) => e.kind)).toEqual(['person', 'assistant']);
    calls = 0;
    const down = new Conversation(async () => (calls++, { ok: false, message: 'timed out', passing: true }));
    await down.send('Hello', ctx());
    expect(calls).toBe(2);
    expect(down.entries.map((e) => e.kind)).toEqual(['person', 'error']);
  });

  it('shows a relay failure and keeps the conversation well-formed for the next try', async () => {
    const { relay } = scripted([]);
    const chat = new Conversation(relay);
    await chat.send('Hello', ctx());
    expect(chat.entries.map((e) => e.kind)).toEqual(['person', 'error']);
    expect(chat.history).toEqual([]);
  });
});

describe('a complete plan of their own', () => {
  const refs = seed.resources.slice(0, 6).map((r) => r.id);
  const spec = {
    summary: 'One year to a first job in data',
    dayStart: '07:30',
    lanes: [
      { name: 'Python', minutes: 60 },
      { name: 'Statistics', minutes: 30, days: [1, 3, 5] },
    ],
    phases: [
      { title: 'Foundations', start: '2026-12-10', end: '2027-05-31', goal: 'Write small programs', items: [{ lane: 1, refId: refs[0]! }, { lane: 1, refId: refs[1]! }, { lane: 2, refId: refs[2]! }] },
      { title: 'First projects', start: '2027-06-01', end: '2027-12-10', goal: 'Ship two projects', items: [{ lane: 1, refId: refs[3]! }, { lane: 2, refId: refs[4]! }] },
    ],
    goals: [{ title: 'Apply for data jobs', date: '2027-12-10' }],
  };

  it('replaces the example plan: only their phases, lanes and items remain, nothing of the old plan', () => {
    const built = buildFullPlan(ctx(), spec);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const { patches, core } = built.proposal;
    const resolved = resolveSeed(seed, [], [], stampPatches(patches, 'test'));
    expect(resolved.phases.map((p) => p.title)).toEqual(['Foundations', 'First projects']);
    expect(resolved.phases.at(-1)!.end).toBe('2027-12-10');
    expect(resolved.plan.map(refOf).sort()).toEqual([refs[0], refs[1], refs[2], refs[3], refs[4]].sort());
    expect(resolved.plan.every((i) => i.id.startsWith('plan.') && i.id.includes('.my'))).toBe(true);
    // The schedule is their two lanes, every day of the week, starting at 07:30.
    expect(core!.blocks.filter((b) => b.minutes > 0).map((b) => [b.name, b.minutes])).toEqual([['Python', 60], ['Statistics', 30]]);
    expect(core!.blocks[1]!.days).toEqual([1, 3, 5]);
    expect(core!.pattern.every((t) => t === 'my-day')).toBe(true);
    expect(core!.templates[0]!.blocks[0]!.start).toBe('07:30');
    expect(built.proposal.lines[0]).toContain('2026-12-10 to 2027-12-10');
  });

  it('runs the lanes one after another, and drops the example plan\'s phase texts', () => {
    const built = buildFullPlan(ctx(), spec);
    if (!built.ok) throw new Error(built.errors.join('; '));
    expect(built.proposal.core!.templates[0]!.blocks.map((b) => b.start)).toEqual(['07:30', '08:30']);
    const resolved = resolveSeed(seed, [], [], stampPatches(built.proposal.patches, 'test'));
    for (const phase of resolved.phases) {
      expect(phase.theme).toBeUndefined();
      expect(phase.topics).toBeUndefined();
      expect(phase.focus).toEqual({});
    }
  });

  it('gives the coding extras (daily challenge in B, weekly build in D) only to lanes about code', () => {
    const lanesOf = (...names: string[]) => {
      const built = buildFullPlan(ctx(), { ...spec, lanes: names.map((name) => ({ name, minutes: 30 })), phases: [{ ...spec.phases[0]!, items: [] }] });
      if (!built.ok) throw new Error(built.errors.join('; '));
      return Object.fromEntries(built.proposal.core!.templates[0]!.blocks.map((b) => [built.proposal.core!.blocks.find((x) => x.id === b.block)!.name, b.block]));
    };
    const medical = lanesOf('Anatomy', 'Physiology', 'Biochemistry', 'Clinical skills', 'Research project');
    expect(Object.values(medical)).not.toContain('B');
    expect(Object.values(medical)).not.toContain('D');
    expect(new Set(Object.values(medical)).size).toBe(5);
    expect(lanesOf('Maths', 'Python', 'Projects')).toMatchObject({ Python: 'B', Projects: 'D' });
  });

  it('sends back a lane whose items do not fit its time', () => {
    const long = [...seed.resources].filter((r) => (r.estHours ?? 0) >= 60).slice(0, 3).map((r) => r.id);
    const tight = { ...spec, lanes: [{ name: 'Python', minutes: 15, days: [6] }], phases: [{ ...spec.phases[0]!, items: long.map((refId) => ({ lane: 1, refId })) }] };
    const result = buildFullPlan(ctx(), tight);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/h of items but only \d+ h of time/);
  });

  it('adds phases past the example plan when the span needs more', () => {
    const many = { ...spec, phases: Array.from({ length: seed.phases.length + 2 }, (_, i) => ({ title: 'Stage ' + (i + 1), start: `20${27 + i}-01-01`, end: `20${27 + i}-12-31`, goal: 'Progress', items: [{ lane: 1, refId: seed.resources[i]!.id }] })) };
    const built = buildFullPlan(ctx(), many);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const resolved = resolveSeed(seed, [], [], stampPatches(built.proposal.patches, 'test'));
    expect(resolved.phases.map((p) => p.title)).toEqual(many.phases.map((p) => p.title));
  });

  it('refuses the same item twice, which would leave a hole once it is done', () => {
    const twice = buildFullPlan(ctx(), { ...spec, phases: [spec.phases[0]!, { ...spec.phases[1]!, items: [{ lane: 1, refId: refs[0]! }] }] });
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.errors.join(' ')).toMatch(/already in phase 1/);
  });

  it('refuses invented courses, missing lanes and overlapping phases, saying what to fix', () => {
    const bad = buildFullPlan(ctx(), {
      ...spec,
      phases: [
        { ...spec.phases[0]!, items: [{ lane: 3, refId: refs[0]! }, { lane: 1, refId: 'made-up-course' }] },
        { ...spec.phases[1]!, start: '2027-01-01' },
      ],
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    const text = bad.errors.join(' ');
    expect(text).toContain('only 2 lanes');
    expect(text).toContain('made-up-course');
    expect(text).toContain('starts before');
  });

  it('applies as one undoable edit through the chat', async () => {
    const replies: Content[] = [
      { role: 'model', parts: [{ functionCall: { name: 'build_plan', args: spec } }] },
      { role: 'model', parts: [{ text: 'Here is your plan. Tap Apply.' }] },
    ];
    const relay: Relay = async () => ({ ok: true, candidates: [{ content: replies.shift()! }] });
    const chat = new Conversation(relay);
    await chat.send('I want a data job in a year, 90 minutes a day', ctx());
    const proposal = chat.entries.find((e) => e.kind === 'proposal');
    expect(proposal).toBeTruthy();
    expect(chat.entries.some((e) => e.kind === 'activity' && e.text === 'Building your plan')).toBe(true);
    expect(await chat.apply((proposal as { id: number }).id)).toBeNull();
    const stored = await db.planPatches.toArray();
    expect(new Set(stored.map((p) => p.group)).size).toBe(1);
    expect(stored.some((p) => p.op === 'clearPlan')).toBe(true);
    await undoLastPlanEdit();
    expect(await db.planPatches.count()).toBe(0);
  });
});
