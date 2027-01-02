/** The private assistant: who may use it, OpenRouter's format and privacy settings, voice, files, memory, actions. */
import { deflateRawSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';
import { splitSeed } from '../../scripts/lib/vite-plugin-seed.ts';
import type { AppSeed } from '../../src/seed/schema.ts';
import { mayUseAssistant } from '../../server/worker.ts';
import { openRouterChat, toChatRequest, toMessages, transcribe, speak } from '../../server/openrouter.ts';
import { MemoryStore } from '../../server/store.ts';
import { relayChat } from '../../server/assistant.ts';
import { Conversation, systemPrompt } from '../../src/assistant/agent.ts';
import type { Relay } from '../../src/assistant/agent.ts';
import { buildRoadmap, runAction } from '../../src/assistant/actions.ts';
import { officeText } from '../../src/assistant/attachments.ts';
import type { AssistantContext } from '../../src/assistant/tools.ts';
import { SpeechDetector, TICK_MS, spokenPieces } from '../../src/assistant/voice.ts';
import { db } from '../../src/db/db.ts';
import { forget, forgetAll, readMemory, remember, restoreMemories, setMemoryOn } from '../../src/db/memory.ts';
import { defaultSettings } from '../../src/db/settings.ts';
import { MAX_MEMORIES } from '../../src/db/types.ts';
import { parseMemory, renderMemory } from '../../src/sync/files.ts';
import { isPulledPath } from '../../src/sync/paths.ts';

vi.mock('virtual:atlas-maps', () => ({ default: [{ id: 'dsa', title: 'DSA', area: 'software', summary: 'x', sections: [{ id: 's', title: 'Start', topics: [{ id: 'big-o', title: 'Big-O', resources: [] }] }] }] }));

const seed = splitSeed(loadSeedOrThrow()).app as AppSeed;
const ctx = (more: Partial<AssistantContext> = {}): AssistantContext => ({ seed, settings: defaultSettings(seed.settings), states: new Map(), library: seed.resources, today: '2027-01-02', ...more });
const account = (more = {}) => ({ uid: 'u1', email: 'Me@Example.com', name: 'Me', ...more });
const KEY = { apiKey: 'sk-test' };
const reply = (body: unknown, status = 200) => vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status }));

describe('who may use the assistant', () => {
  it('is nobody until an owner is set', () => {
    expect(mayUseAssistant(account(), {})).toBe(false);
    expect(mayUseAssistant(account(), { OWNERS: ' , ' })).toBe(false);
  });
  it('is the owner, by account id or verified email, and never a guest', () => {
    expect(mayUseAssistant(account(), { OWNERS: 'x, u1' })).toBe(true);
    expect(mayUseAssistant(account(), { OWNERS: 'me@example.com' })).toBe(true);
    expect(mayUseAssistant(account({ uid: 'u2', email: 'other@example.com' }), { OWNERS: 'u1,me@example.com' })).toBe(false);
    expect(mayUseAssistant(account({ guest: true, email: '' }), { OWNERS: 'u1,' })).toBe(false);
  });
  it('is everyone when it is opened', () => expect(mayUseAssistant(account({ guest: true }), { ASSISTANT_PUBLIC: '1' })).toBe(true));
});

describe('OpenRouter', () => {
  const input = {
    systemInstruction: { parts: [{ text: 'Be Atlas.' }] },
    contents: [
      { role: 'user', parts: [{ text: 'Look' }, { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } }] },
      { role: 'model', parts: [{ thought: true, reasoningDetails: [{ type: 'reasoning.text', text: 'hm' }] }, { functionCall: { name: 'search_library', args: { query: 'a' } } }, { functionCall: { name: 'search_library', args: { query: 'b' } } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'search_library', response: { n: 1 } } }, { functionResponse: { name: 'search_library', response: { n: 2 } } }] },
    ],
    tools: [{ functionDeclarations: [{ name: 'search_library', description: 'd', parameters: { type: 'OBJECT', properties: { type: { type: 'STRING', enum: ['BOOK'] } } } }] }],
  };

  it('ties each tool answer to its own call and keeps reasoning and pictures', () => {
    const m = toMessages(input);
    expect(m.map((x) => x.role)).toEqual(['system', 'user', 'assistant', 'tool', 'tool']);
    expect(m[1]!.content).toEqual([{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } }]);
    const calls = m[2]!.tool_calls as { id: string }[];
    expect([m[3]!.tool_call_id, m[4]!.tool_call_id]).toEqual(calls.map((c) => c.id));
    expect(m[4]!.content).toBe('{"n":2}');
    expect(m[2]!.reasoning_details).toEqual([{ type: 'reasoning.text', text: 'hm' }]);
  });

  it('always asks for zero data retention and no training, for words and for voice', async () => {
    expect(toChatRequest(input, 'm').provider).toEqual({ zdr: true, data_collection: 'deny' });
    const stt = reply({ text: ' hello ' });
    expect(await transcribe({ audio: 'AAAA', format: 'webm' }, { ...KEY, fetchFn: stt })).toMatchObject({ status: 200, body: { text: 'hello' } });
    const tts = reply({});
    await speak({ text: 'hi' }, { ...KEY, fetchFn: tts });
    for (const f of [stt, tts]) expect(JSON.parse(String(f.mock.calls[0]![1].body)).provider).toEqual({ zdr: true, data_collection: 'deny' });
  });

  it('writes JSON Schema types, leaving a property called "type" and its values alone', () => {
    const tools = toChatRequest(input, 'm').tools as { function: { parameters: unknown } }[];
    expect(tools[0]!.function.parameters).toEqual({ type: 'object', properties: { type: { type: 'string', enum: ['BOOK'] } } });
  });

  it('answers in the shape the app reads, and says what is wrong in plain words', async () => {
    const ok = await openRouterChat(input, { ...KEY, fetchFn: reply({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ function: { name: 'f', arguments: '{"a":1}' } }, { function: { name: 'g', arguments: '{broken' } }] } }] }) });
    expect(ok.body).toMatchObject({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'f', args: { a: 1 } } }, { functionCall: { name: 'g', args: {} } }] } }] });
    const say = async (status: number) => JSON.stringify((await openRouterChat(input, { ...KEY, fetchFn: reply({ error: { message: 'x' } }, status) })).body);
    expect(await say(401)).toContain('OPENROUTER_API_KEY');
    expect(await say(402)).toContain('credit');
    expect(await say(404)).toContain('zero data retention');
    expect(JSON.stringify((await openRouterChat(input, { ...KEY, fetchFn: reply({ error: { message: 'down', code: 502 } }) })).status)).toBe('502');
  });

  it('never falls back to Gemini once it is set', async () => {
    const fetchFn = reply({ error: { message: 'down' } }, 500);
    const r = await relayChat(new MemoryStore(), account(), JSON.stringify(input), { apiKey: 'gemini', openRouter: { ...KEY, fetchFn }, fetchFn });
    expect(r.status).toBe(502);
    expect(fetchFn.mock.calls.every(([url]) => url.startsWith('https://openrouter.ai/'))).toBe(true);
  });
});

describe('voice', () => {
  const feed = (d: SpeechDetector, level: number, ms: number) => Array.from({ length: ms / TICK_MS }, () => d.feed(level)).filter(Boolean);
  it('hears talking start and stop, not a click, a breath or a fan', () => {
    const d = new SpeechDetector();
    expect(feed(d, 0.004, 1000)).toEqual([]);
    expect(feed(d, 0.3, 50)).toEqual([]);
    expect(feed(d, 0.004, 500)).toEqual([]);
    expect(feed(d, 0.15, 600)).toEqual(['started']);
    expect(feed(d, 0.004, 600)).toEqual([]);
    expect(feed(d, 0.15, 600)).toEqual([]);
    expect(feed(d, 0.004, 1500)).toEqual(['stopped']);
    const fan = new SpeechDetector();
    expect(feed(fan, 0.015, 5000)).toEqual([]);
  });
  it('reads words out, not markdown, links or emoji, starting with a short piece', () => {
    const pieces = spokenPieces('**Hi!** Here is [CS50](https://x.y/z) 🎉\n- One\n- Two');
    expect(pieces[0]).toBe('Hi!');
    expect(pieces.join(' ')).toBe('Hi! Here is CS50. One. Two');
    expect(spokenPieces('a'.repeat(3000)).every((p) => p.length <= 1000)).toBe(true);
    expect(spokenPieces(' \n ')).toEqual([]);
  });
});

function zip(files: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = deflateRawSync(Buffer.from(text));
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(body.length, 20);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(at, 42);
    locals.push(head, Buffer.from(name), body);
    central.push(dir, Buffer.from(name));
    at += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...locals, ...central, end]));
}

describe('attached files', () => {
  it('reads Word, PowerPoint and Excel text on the device', async () => {
    expect(await officeText('docx', zip({ 'word/document.xml': '<w:p><w:r><w:t>Tom &amp; </w:t></w:r><w:r><w:t xml:space="preserve">Ann</w:t></w:r></w:p><w:p><w:t>Two</w:t></w:p>' }))).toBe('Tom & Ann\nTwo\n');
    const slides = await officeText('pptx', zip({ 'ppt/slides/slide10.xml': '<a:p><a:t>Ten</a:t></a:p>', 'ppt/slides/slide2.xml': '<a:p><a:t>Two</a:t></a:p>' }));
    expect(slides.indexOf('Two')).toBeLessThan(slides.indexOf('Ten'));
    expect(await officeText('xlsx', zip({ 'xl/sharedStrings.xml': '<sst><si><t>Name</t></si></sst>', 'xl/worksheets/sheet1.xml': '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/><c r="C1"><v>4.5</v></c></row>' }))).toBe('Sheet 1\nName\t\t4.5');
  });
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('memory', () => {
  it('adds, rewrites, does not repeat, forgets and restores', async () => {
    const first = await remember({ text: 'Wants to build robots.', kind: 'goal' });
    await remember({ text: 'wants to build robots', kind: 'goal' });
    expect((await readMemory()).items).toHaveLength(1);
    if (typeof first === 'string') throw new Error(first);
    await remember({ id: first.id, text: 'Wants to build drones.' });
    expect((await readMemory()).items).toMatchObject([{ id: first.id, kind: 'goal', text: 'Wants to build drones.' }]);
    const gone = await forget(first.id);
    expect((await readMemory()).items).toEqual([]);
    await restoreMemories([gone!]);
    expect((await readMemory()).items).toHaveLength(1);
    await forgetAll();
    expect((await readMemory()).items).toEqual([]);
  });
  it('keeps nothing while it is off, and has a limit', async () => {
    await setMemoryOn(false);
    expect(typeof (await remember({ text: 'x' }))).toBe('string');
    await setMemoryOn(true);
    for (let i = 0; i < MAX_MEMORIES; i++) await remember({ text: 'fact ' + i });
    expect(await remember({ text: 'one more' })).toMatch(/full/);
  });
  it('is a file that syncs, and reads back as it was', async () => {
    await remember({ text: 'Likes mornings', kind: 'schedule' });
    const file = await readMemory();
    expect(isPulledPath('memory/about-me.json')).toBe(true);
    expect(parseMemory(renderMemory(file))).toMatchObject({ ok: true, value: { items: [{ text: 'Likes mornings' }] } });
  });
  it('reaches the instructions when on, and not when off', () => {
    const items = [{ id: 'm1', kind: 'goal' as const, text: 'Wants robots', at: '2027-01-01' }];
    expect(systemPrompt(ctx(), { memory: { id: 'about-me', on: true, items } })).toContain('[m1] (goal, 2027-01-01) Wants robots');
    expect(systemPrompt(ctx(), { memory: { id: 'about-me', on: false, items } })).not.toContain('Wants robots');
  });
});

describe('working the app', () => {
  const book = seed.resources[0]!;
  it('logs time and takes it back, keeping what was there', async () => {
    const one = await runAction('log_time', { refId: book.id, minutes: 30 }, ctx());
    const two = await runAction('log_time', { refId: book.id, minutes: 15 }, ctx());
    expect(two!.result).toMatchObject({ ok: true, minutesThatDay: 45 });
    await two!.undo!();
    expect((await db.dayLogs.get('2027-01-02'))!.entries).toMatchObject([{ refId: book.id, minutes: 30 }]);
    const noted = await runAction('log_time', { block: seed.settings.blocks[0]!.id, minutes: 20, note: 'Quiz' }, ctx());
    await noted!.undo!();
    await one!.undo!();
    expect((await db.dayLogs.get('2027-01-02'))!.entries).toEqual([]);
  });
  it('refuses what makes no sense', async () => {
    for (const [name, args] of [
      ['log_time', { minutes: 30, date: '2027-01-03' }],
      ['log_time', { minutes: 0 }],
      ['log_time', { minutes: 30, refId: 'nope' }],
      ['set_item_status', { refId: 'nope', status: 'done' }],
      ['log_sleep', { bed: '25:00', wake: '07:00' }],
      ['open_screen', { screen: 'delete-account' }],
      ['set_topic_done', { roadmapId: 'dsa', topicId: 'nope', done: true }],
      ['timer', { action: 'stop' }],
    ] as const) expect((await runAction(name, { ...args }, ctx()))!.result, name).toMatchObject({ ok: false });
  });
  it('marks an item done and puts its state back', async () => {
    await db.itemStates.put({ refId: book.id, status: 'active', unitsDone: ['a'] });
    const done = await runAction('set_item_status', { refId: book.id, status: 'done' }, ctx());
    expect((await db.itemStates.get(book.id))!.status).toBe('done');
    await done!.undo!();
    expect(await db.itemStates.get(book.id)).toMatchObject({ status: 'active', unitsDone: ['a'] });
  });
  it('takes only links the person gave', async () => {
    const add = (said: string) => runAction('add_resource', { title: 'My notes', type: 'article', track: seed.tracks[0]!.id, url: 'https://example.com/n' }, ctx({ said }));
    expect((await add('add my notes'))!.result).toMatchObject({ ok: false });
    expect((await add('add https://example.com/n please'))!.result).toMatchObject({ ok: true });
  });
  it('builds roadmaps from real Library items only', () => {
    const draft = (ref: string) => ({ title: 'Robots', area: 'engineering', summary: 'All of it.', sections: [{ title: 'Start', topics: [{ title: 'Start', about: 'x', resources: [ref] }] }] });
    expect(buildRoadmap(ctx(), draft('made-up'))).toMatchObject({ ok: false });
    const good = buildRoadmap(ctx(), draft(book.id));
    expect(good).toMatchObject({ ok: true, map: { sections: [{ id: 'start', topics: [{ id: 'start-2' }] }] } });
  });
});

describe('the conversation', () => {
  const answers = (...parts: object[][]): { relay: Relay; bodies: { contents: { role: string; parts: Record<string, unknown>[] }[] }[] } => {
    const bodies: never[] = [];
    return {
      bodies,
      relay: async (body) => {
        bodies.push(structuredClone(body) as never);
        return { ok: true, candidates: [{ content: { role: 'model', parts: (parts.shift() ?? [{ text: 'Done.' }]) as never } }] };
      },
    };
  };
  it('does what was asked, offers Undo, and tells the model when it is undone', async () => {
    const { relay, bodies } = answers([{ functionCall: { name: 'remember', args: { text: 'Likes cats', kind: 'other' } } }]);
    const chat = new Conversation(relay);
    await chat.send('I like cats', ctx());
    const did = chat.entries.find((e) => e.kind === 'activity')!;
    expect((await readMemory()).items).toHaveLength(1);
    await chat.undo(did);
    await chat.undo(did);
    expect((await readMemory()).items).toEqual([]);
    await chat.send('ok', ctx());
    expect(JSON.stringify(bodies.at(-1)!.contents.at(-1))).toContain('I undid this');
  });
  it('sends a file once as text, and its picture only with its own message', async () => {
    const { relay, bodies } = answers();
    const chat = new Conversation(relay);
    await chat.send('What is this?', ctx(), undefined, { files: [{ name: 'a.pdf', text: 'PAGE', images: [] }, { name: 'b.jpg', images: [{ mimeType: 'image/jpeg', data: 'AAAA' }] }] });
    expect(JSON.stringify(bodies[0]!.contents)).toContain('AAAA');
    expect(JSON.stringify(bodies[0]!.contents)).toContain('[Attached file');
    await chat.send('And now?', ctx());
    expect(JSON.stringify(bodies[1]!.contents)).not.toContain('AAAA');
    expect(JSON.stringify(bodies[1]!.contents)).toContain('PAGE');
  });
  it('stays within what the relay takes, and always starts with the person', async () => {
    const { relay, bodies } = answers();
    const chat = new Conversation(relay);
    for (let i = 0; i < 60; i++) await chat.send('m' + i, ctx());
    expect(bodies.at(-1)!.contents.length).toBeLessThanOrEqual(80);
    expect(bodies.at(-1)!.contents[0]!.role).toBe('user');
  });
});
