import { useState } from 'react';
import { PRESETS, TIMES, TOPIC_GROUPS, topicLabel } from '../../lib/smart-filters.ts';
import { SHELVES } from '../../lib/library-home.ts';
import { Button } from '../../ui/Button.tsx';
import { Row, RowList } from '../../ui/Row.tsx';
import { SearchField } from '../../ui/TextField.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { count } from '../parts/text.ts';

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

/** A filter with a long list of options (Track, Roadmap), or the order: a row that says its value and opens a picker. */
export interface FilterRow {
  key: string;
  label: string;
  value: string;
  on: boolean;
  onOpen: () => void;
}

/** What a filter's value is called, for the chip that shows it in use. */
export const optionLabel = (param: FilterParam, key: string): string => SECTIONS.find((s) => s.param === param)?.options.find((o) => o.key === key)?.label ?? key;

function Pill({ label, n, pressed, onClick }: { label: string; n: number; pressed: boolean; onClick: () => void }) {
  // An option with nothing behind it stays in its place, so the sheet does not jump; it can always be unpressed.
  const empty = n === 0 && !pressed;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-disabled={empty || undefined}
      onClick={() => !empty && onClick()}
      className={'press inline-flex min-h-11 items-center gap-1.5 rounded-pill px-3.5 text-meta font-medium lane-0 ' + (pressed ? 'lane-fill text-[var(--on-lane)]' : empty ? 'border border-[var(--rule)] text-ink2' : 'knob rounded-pill text-ink')}
    >
      {label}
      <span className={'font-semibold ' + (pressed ? '' : 'text-ink2')}>{count(n)}</span>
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
  rows,
  projects,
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
  rows: readonly FilterRow[];
  /** The Projects shelf: a project has no level, cost, rating or topic, so only what fits it is offered. */
  projects: boolean;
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
            {'Show ' + count(total) + (total === 1 ? ' result' : ' results')}
          </Button>
          <Button onClick={onClear}>Clear all</Button>
        </div>
      }
    >
      {counts && (
        <div className="flex flex-col gap-5 pb-2">
          {!projects && <section aria-labelledby="filter-presets">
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
          </section>}
          {SECTIONS.filter((s) => !projects || s.param === 'status').map((s) => (
            <section key={s.param} role="group" aria-label={s.label}>
              <h3 className="section-label mb-2">{s.label}</h3>
              <div className="flex flex-wrap gap-2">
                {s.options.map((o) => (
                  <Pill key={o.key} label={o.label} n={counts[s.param][o.key] ?? 0} pressed={values[s.param] === o.key} onClick={() => onSet(s.param, values[s.param] === o.key ? null : o.key)} />
                ))}
              </div>
            </section>
          ))}
          <RowList>
            {rows.map((r) => (
              <Row key={r.key} title={r.label} meta={<span className={r.on ? 'font-semibold text-[var(--x0)]' : ''}>{r.value}</span>} chevron onClick={r.onOpen} />
            ))}
          </RowList>
          {!projects && <section aria-labelledby="filter-topics">
            <h3 id="filter-topics" className="section-label mb-2">
              Topics{topics.length > 0 ? ': ' + topics.map(topicLabel).join(' + ') : ''}
            </h3>
            <SearchField label="Find a topic" placeholder="Find a topic" value={find} onChange={setFind} />
            {groups.length === 0 && <p className="mt-3 text-meta text-ink2">No topic has that name. The search on the Library itself looks through titles and descriptions.</p>}
            {groups.map((g) => (
              <div key={g.label} role="group" aria-label={g.label} className="mt-4">
                <h4 className="mb-2 text-meta font-semibold text-ink2">{g.label}</h4>
                <div className="flex flex-wrap gap-2">
                  {g.topics.map((x) => (
                    <Pill key={x.key} label={x.label} n={counts.topics.get(x.key) ?? 0} pressed={topics.includes(x.key)} onClick={() => toggle(x.key)} />
                  ))}
                </div>
              </div>
            ))}
          </section>}
        </div>
      )}
    </Sheet>
  );
}
