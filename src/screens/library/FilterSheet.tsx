import { useState } from 'react';
import { PRESETS, TIMES, TOPIC_GROUPS, topicLabel } from '../../lib/smart-filters.ts';
import { SHELVES } from '../../lib/library-home.ts';
import { Button } from '../../ui/Button.tsx';
import { SearchField } from '../../ui/TextField.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { count, plural } from '../parts/text.ts';

/** What the sheet can set: the URL's own names. */
export type FilterParam = 'lvl' | 'time' | 'cost' | 'type' | 'status' | 'rating';
export type FacetCounts = Record<FilterParam, Record<string, number>> & { topics: ReadonlyMap<string, number> };

const SECTIONS: { param: FilterParam; label: string; options: { key: string; label: string }[] }[] = [
  { param: 'lvl', label: 'Level', options: [{ key: 'intro', label: 'Beginner' }, { key: 'intermediate', label: 'Intermediate' }, { key: 'advanced', label: 'Advanced' }] },
  { param: 'time', label: 'Time it takes', options: TIMES.map(({ key, label }) => ({ key, label })) },
  { param: 'cost', label: 'Cost', options: [{ key: 'free', label: 'Free' }, { key: 'paid', label: 'Paid' }] },
  { param: 'type', label: 'Kind', options: SHELVES.filter((s) => s.key !== 'project').map((s) => ({ key: s.key, label: s.label })) },
  { param: 'rating', label: 'Rating', options: [{ key: '3', label: '3 stars and up' }, { key: '4', label: '4 stars and up' }, { key: '5', label: '5 stars' }] },
  { param: 'status', label: 'Your progress', options: [{ key: 'todo', label: 'Not started' }, { key: 'active', label: 'In progress' }, { key: 'done', label: 'Done' }] },
];

function Pill({ label, n, pressed, onClick }: { label: string; n: number; pressed: boolean; onClick: () => void }) {
  // An option with nothing behind it stays in its place, so the sheet does not jump; it can always be unpressed.
  const empty = n === 0 && !pressed;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-disabled={empty || undefined}
      onClick={() => !empty && onClick()}
      className={'inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3.5 text-meta font-medium lane-0 ' + (pressed ? 'lane-fill text-[var(--on-lane)]' : 'lane-tile') + (empty ? ' opacity-50' : '')}
    >
      {label}
      <span className="font-black opacity-70">{count(n)}</span>
    </button>
  );
}

/**
 * Every filter of the Library in one sheet. Each option says how many it would leave, with everything else as it is;
 * topics add up (React and Testing: about both). Changes show in the list behind at once.
 */
export function FilterSheet({
  open,
  total,
  values,
  topics,
  counts,
  onSet,
  onTopics,
  onPreset,
  onClear,
  onClose,
}: {
  open: boolean;
  total: number;
  values: Record<FilterParam, string | null>;
  topics: readonly string[];
  counts: FacetCounts | null;
  onSet: (param: FilterParam, value: string | null) => void;
  onTopics: (topics: string[]) => void;
  onPreset: (set: Readonly<Record<string, string>>) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [find, setFind] = useState('');
  const word = find.trim().toLowerCase();
  const groups = TOPIC_GROUPS.map((g) => ({ ...g, topics: g.topics.filter((x) => !word || x.label.toLowerCase().includes(word) || g.label.toLowerCase().includes(word) || x.key.includes(word)) })).filter((g) => g.topics.length > 0);
  const toggle = (key: string): void => onTopics(topics.includes(key) ? topics.filter((x) => x !== key) : [...topics, key]);
  return (
    <Sheet
      open={open}
      title="Filters"
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <Button variant="filled" onClick={onClose}>
            Show {plural(total, 'result')}
          </Button>
          <Button onClick={onClear}>Clear all</Button>
        </div>
      }
    >
      {counts && (
        <div className="flex flex-col gap-5 pb-2">
          <section aria-labelledby="filter-presets">
            <h3 id="filter-presets" className="section-label mb-2">
              Ready-made
            </h3>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <Button key={p.key} size="sm" onClick={() => onPreset(p.set)}>
                  {p.label}
                </Button>
              ))}
            </div>
          </section>
          {SECTIONS.map((s) => (
            <section key={s.param} role="group" aria-label={s.label}>
              <h3 className="section-label mb-2">{s.label}</h3>
              <div className="flex flex-wrap gap-2">
                {s.options.map((o) => (
                  <Pill key={o.key} label={o.label} n={counts[s.param][o.key] ?? 0} pressed={values[s.param] === o.key} onClick={() => onSet(s.param, values[s.param] === o.key ? null : o.key)} />
                ))}
              </div>
            </section>
          ))}
          <section aria-labelledby="filter-topics">
            <h3 id="filter-topics" className="section-label mb-2">
              Topics{topics.length > 0 ? ': ' + topics.map(topicLabel).join(' + ') : ''}
            </h3>
            <SearchField label="Find a topic" placeholder="Find a topic" value={find} onChange={setFind} />
            {groups.length === 0 && <p className="mt-3 text-meta text-ink2">No topic has that name. The search on the Library itself looks through titles and descriptions.</p>}
            {groups.map((g) => (
              <div key={g.label} role="group" aria-label={g.label} className="mt-4">
                <h4 className="mb-2 text-meta font-semibold">{g.label}</h4>
                <div className="flex flex-wrap gap-2">
                  {g.topics.map((x) => (
                    <Pill key={x.key} label={x.label} n={counts.topics.get(x.key) ?? 0} pressed={topics.includes(x.key)} onClick={() => toggle(x.key)} />
                  ))}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </Sheet>
  );
}
