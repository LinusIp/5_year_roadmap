/**
 * What the assistant remembers about the person: one record (table `memory`), synced as memory/about-me.json and
 * part of every backup. The person can read, edit, delete and switch it off; it reaches the AI provider only
 * inside a message to the assistant.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { today } from '../lib/dates.ts';
import { db } from './db.ts';
import type { AtlasDB } from './db.ts';
import { MAX_MEMORIES, MEMORY_KINDS, MemorySchema } from './types.ts';
import type { Memory, MemoryFile } from './types.ts';

export const EMPTY_MEMORY: MemoryFile = { id: 'about-me', on: true, items: [] };

export async function readMemory(database: AtlasDB = db): Promise<MemoryFile> {
  return (await database.memory.get('about-me')) ?? EMPTY_MEMORY;
}

export function useMemory(): MemoryFile | undefined {
  return useLiveQuery(() => readMemory(), []);
}

async function edit(change: (file: MemoryFile) => MemoryFile, database: AtlasDB): Promise<MemoryFile> {
  return database.transaction('rw', database.memory, async () => {
    const current = await readMemory(database);
    const next = change(current);
    if (next !== current) await database.memory.put(next);
    return next;
  });
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/[.\s]+$/, '') === b.trim().toLowerCase().replace(/[.\s]+$/, '');

/** Adds a fact, or rewrites the one with `id`. Returns it, or why it was not saved. */
export async function remember(input: { text: string; kind?: string; id?: string }, database: AtlasDB = db): Promise<Memory | string> {
  const kind = MEMORY_KINDS.find((k) => k === input.kind) ?? 'other';
  const text = input.text.trim().slice(0, 400);
  if (!text) return 'There is nothing to remember.';
  let result: Memory | string = 'Memory is switched off.';
  await edit((file) => {
    if (!file.on) return file;
    const known = input.id ? file.items.find((m) => m.id === input.id) : file.items.find((m) => same(m.text, text));
    if (input.id && !known) {
      result = 'There is no memory with that id.';
      return file;
    }
    if (!known && file.items.length >= MAX_MEMORIES) {
      result = 'Memory is full. Delete something first.';
      return file;
    }
    const taken = new Set(file.items.map((m) => m.id));
    let n = file.items.length + 1;
    while (taken.has('m' + n)) n++;
    const item = MemorySchema.parse({ id: known?.id ?? 'm' + n, kind: input.kind ? kind : (known?.kind ?? kind), text, at: today() });
    result = item;
    return { ...file, items: known ? file.items.map((m) => (m.id === known.id ? item : m)) : [...file.items, item] };
  }, database);
  return result;
}

/** Forgets one; returns it, for Undo. */
export async function forget(id: string, database: AtlasDB = db): Promise<Memory | undefined> {
  let gone: Memory | undefined;
  await edit((file) => {
    gone = file.items.find((m) => m.id === id);
    return gone ? { ...file, items: file.items.filter((m) => m.id !== id) } : file;
  }, database);
  return gone;
}

export async function restoreMemories(items: Memory[], database: AtlasDB = db): Promise<void> {
  await edit((file) => ({ ...file, items: [...file.items, ...items.filter((i) => !file.items.some((m) => m.id === i.id))] }), database);
}

export async function forgetAll(database: AtlasDB = db): Promise<Memory[]> {
  let gone: Memory[] = [];
  await edit((file) => {
    gone = file.items;
    return { ...file, items: [] };
  }, database);
  return gone;
}

export async function setMemoryOn(on: boolean, database: AtlasDB = db): Promise<void> {
  await edit((file) => ({ ...file, on }), database);
}
