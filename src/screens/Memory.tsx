import { useState } from 'react';
import { forget, forgetAll, remember, restoreMemories, setMemoryOn, useMemory } from '../db/memory.ts';
import { MEMORY_KINDS } from '../db/types.ts';
import type { Memory as Fact } from '../db/types.ts';
import { announceEdit } from '../lib/edit-events.ts';
import { formatShort } from '../lib/dates.ts';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Header } from '../ui/Header.tsx';
import { Row, RowList } from '../ui/Row.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { TextField } from '../ui/TextField.tsx';
import { Waiting } from './parts/Waiting.tsx';
import { useFocusInvalid } from '../hooks/useFocusInvalid.ts';

const KIND_LABEL: Record<(typeof MEMORY_KINDS)[number], string> = {
  goal: 'Goals',
  background: 'Background',
  preference: 'Preferences',
  schedule: 'Time and schedule',
  learning: 'How you learn',
  other: 'Other',
};

/** Deleted memories come back from the toast. */
function undoable(gone: Fact[], label: string): void {
  if (gone.length) announceEdit({ group: 'memory', label, undo: async () => (await restoreMemories(gone), true) });
}

/** #/memory: everything the assistant remembers about the person, theirs to read, change, delete or switch off. */
export function Memory() {
  const file = useMemory();
  const [open, setOpen] = useState<Fact | 'new' | null>(null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<{ text: string } | null>(null);
  useFocusInvalid(problem);
  // What was typed when the sheet was closed without saving, for the next time it opens on the same memory.
  const [draft, setDraft] = useState<{ of: string; text: string } | null>(null);
  const keyOf = (fact: Fact | 'new'): string => (fact === 'new' ? 'new' : fact.id);

  const edit = (fact: Fact | 'new'): void => {
    setText(draft?.of === keyOf(fact) ? draft.text : fact === 'new' ? '' : fact.text);
    setProblem(null);
    setOpen(fact);
  };
  const dismiss = (): void => {
    if (open) setDraft({ of: keyOf(open), text });
    setOpen(null);
  };
  const save = async (): Promise<void> => {
    if (!text.trim()) return setProblem({ text: 'Write what Atlas should know.' });
    const saved = await remember({ text, ...(open && open !== 'new' ? { id: open.id } : {}) });
    if (typeof saved === 'string') return setProblem({ text: saved });
    setDraft(null);
    setOpen(null);
  };

  return (
    <Screen title="Assistant memory">
      <Header title="Assistant memory" backTo="/settings" backLabel="Settings" sub="What Atlas knows about you, so its answers and plans fit you." />
      {!file && <Waiting what="Your memories" />}
      {file && (
        <>
          {file.on && (
            <Button className="mt-4 w-full" size="lg" icon="plus" variant="filled" onClick={() => edit('new')}>
              Add a memory
            </Button>
          )}
          <RowList className="mt-4">
            <Row title="Use memory" meta={file.on ? 'The assistant reads this list and adds to it.' : 'Memory is off: the assistant neither reads this list nor adds to it.'} metaWraps toggle={{ on: file.on, onChange: (on) => void setMemoryOn(on) }} />
          </RowList>
          {file.items.length === 0 && <EmptyState>{file.on ? 'Nothing yet. Tell Atlas about your goals and how you like to study, and it keeps the useful parts here.' : 'Nothing is saved. Turn memory on to add what Atlas should know about you.'}</EmptyState>}
          {MEMORY_KINDS.map((kind) => {
            const facts = file.items.filter((m) => m.kind === kind);
            if (!facts.length) return null;
            return (
              <RowList key={kind} label={KIND_LABEL[kind]} className="mt-4">
                {facts.map((fact) => (
                  <Row key={fact.id} title={fact.text} meta={'Saved ' + formatShort(fact.at)} onClick={() => edit(fact)} chevron />
                ))}
              </RowList>
            );
          })}
          {file.items.length > 0 && (
            <Button className="mt-4" onClick={() => void forgetAll().then((gone) => undoable(gone, 'Deleted every memory'))}>
              Delete all
            </Button>
          )}
          <p className="mt-4 text-meta text-ink2">
            This list is part of your Atlas data: it syncs to your account and is in your backups. It is sent to the AI provider only with a message to the assistant.
          </p>
        </>
      )}
      <Sheet
        open={open !== null}
        title={open === 'new' ? 'Add a memory' : 'Change a memory'}
        onClose={dismiss}
        footer={
          <div className="flex gap-2">
            <Button variant="filled" onClick={() => void save()}>
              Save
            </Button>
            {open && open !== 'new' && (
              <Button
                onClick={() => {
                  setOpen(null);
                  setDraft(null);
                  void forget(open.id).then((gone) => gone && undoable([gone], 'Deleted a memory'));
                }}
              >
                Delete
              </Button>
            )}
          </div>
        }
      >
        <TextField label="What should Atlas know?" value={text} onChange={(v) => { setText(v); setProblem(null); }} error={problem?.text ?? null} multiline />
      </Sheet>
    </Screen>
  );
}
