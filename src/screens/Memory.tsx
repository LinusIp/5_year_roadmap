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
  const [problem, setProblem] = useState<string | null>(null);

  const edit = (fact: Fact | 'new'): void => {
    setText(fact === 'new' ? '' : fact.text);
    setProblem(null);
    setOpen(fact);
  };
  const save = async (): Promise<void> => {
    const saved = await remember({ text, ...(open && open !== 'new' ? { id: open.id } : {}) });
    if (typeof saved === 'string') return setProblem(saved);
    setOpen(null);
  };

  return (
    <Screen title="Assistant memory">
      <Header title="Assistant memory" backTo="/settings" backLabel="Settings" sub="What Atlas knows about you, so its answers and plans fit you." />
      {file && (
        <>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button size="sm" icon="plus" variant="filled" disabled={!file.on} onClick={() => edit('new')}>
              Add a memory
            </Button>
            <Button size="sm" aria-pressed={file.on} onClick={() => void setMemoryOn(!file.on)}>
              {file.on ? 'Turn memory off' : 'Turn memory on'}
            </Button>
            {file.items.length > 0 && (
              <Button size="sm" onClick={() => void forgetAll().then((gone) => undoable(gone, 'Deleted every memory'))}>
                Delete all
              </Button>
            )}
          </div>
          {!file.on && <p className="mt-4 text-body">Memory is off: the assistant neither reads this list nor adds to it.</p>}
          {file.items.length === 0 && <EmptyState>Nothing yet. Tell Atlas about your goals and how you like to study, and it keeps the useful parts here.</EmptyState>}
          {MEMORY_KINDS.map((kind) => {
            const facts = file.items.filter((m) => m.kind === kind);
            if (!facts.length) return null;
            return (
              <section key={kind} className="mt-6">
                <h2 className="section-label mb-2">{KIND_LABEL[kind]}</h2>
                <RowList>
                  {facts.map((fact) => (
                    <Row key={fact.id} title={fact.text} meta={'Saved ' + formatShort(fact.at)} onClick={() => edit(fact)} chevron />
                  ))}
                </RowList>
              </section>
            );
          })}
          <p className="mt-6 text-meta text-ink2">
            This list is part of your Atlas data: it syncs to your account and is in your backups. It is sent to the AI provider only with a message to the assistant.
          </p>
        </>
      )}
      <Sheet
        open={open !== null}
        title={open === 'new' ? 'Add a memory' : 'Change a memory'}
        onClose={() => setOpen(null)}
        footer={
          <div className="flex gap-2">
            <Button variant="filled" disabled={!text.trim()} onClick={() => void save()}>
              Save
            </Button>
            {open && open !== 'new' && (
              <Button
                onClick={() => {
                  setOpen(null);
                  void forget(open.id).then((gone) => gone && undoable([gone], 'Deleted a memory'));
                }}
              >
                Delete
              </Button>
            )}
          </div>
        }
      >
        <TextField label="What should Atlas know?" value={text} onChange={setText} multiline />
        {problem && (
          <p role="alert" className="mt-2 text-meta">
            {problem}
          </p>
        )}
      </Sheet>
    </Screen>
  );
}
