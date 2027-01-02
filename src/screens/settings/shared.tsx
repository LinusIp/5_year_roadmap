import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { readSettings, updateSettings } from '../../db/settings.ts';
import type { StoredSettings } from '../../db/types.ts';
import { today } from '../../lib/dates.ts';
import { withScheduleEdit } from '../../lib/day-plan.ts';
import { seed } from '../../seed/index.ts';
import { SettingsDefaultsSchema } from '../../seed/schema.ts';
import type { SettingsDefaults } from '../../seed/schema.ts';
import { Button } from '../../ui/Button.tsx';
import { SegmentedControl } from '../../ui/SegmentedControl.tsx';
import type { Segment } from '../../ui/SegmentedControl.tsx';
import { DEFAULT_FOCUS_PREFS } from '../../lib/focus.ts';
import type { FocusPrefs } from '../../lib/focus.ts';
import { announceEdit } from '../../lib/edit-events.ts';

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** A date for each weekday (4 to 10 January 2026 run Sunday to Saturday), to name days with dayName. */
export const DATE_OF_DAY = ['2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10'];

/** The parts of the core settings that decide what a day plans. Editing them keeps the past's plan in history. */
function scheduleOf(core: SettingsDefaults): string {
  return JSON.stringify([core.templates, core.pattern, core.blocks.map((b) => [b.id, b.minutes, b.days])]);
}

/**
 * Saves a change to the core settings only if the result still passes the settings schema. A
 * change to templates, the weekly pattern or block minutes applies from today: earlier days keep their plan.
 */
export async function saveCore(change: (core: SettingsDefaults) => SettingsDefaults): Promise<string | null> {
  let problem: string | null = null;
  await updateSettings(seed.settings, (current) => {
    const parsed = SettingsDefaultsSchema.safeParse(change(structuredClone(current.core)));
    if (!parsed.success) {
      problem = parsed.error.issues[0]?.message ?? 'That value is not allowed.';
      return current;
    }
    const next = { ...current, core: parsed.data };
    return scheduleOf(parsed.data) === scheduleOf(current.core) ? next : withScheduleEdit(current, today(), () => next);
  });
  return problem === 'must be strictly ascending' ? 'Each heatmap level must start above the one before it.' : problem;
}

/** Saves a change to the settings outside the core (schedule, pace, layout). */
export async function saveSettings(change: (current: StoredSettings) => StoredSettings): Promise<void> {
  await updateSettings(seed.settings, change);
}

/** Saves a change to the Focus tab's preferences (ATLAS-FOCUS-MUSIC). */
export function saveFocusPrefs(change: (prefs: FocusPrefs) => FocusPrefs): void {
  void saveSettings((s) => ({ ...s, focus: change(structuredClone(s.focus ?? DEFAULT_FOCUS_PREFS)) }));
}

/**
 * A settings group. Its reset offers Undo in the toast: `resets` names the parts of the settings the reset touches, and
 * Undo puts those back as they were just before, and nothing else.
 */
export function Section({ id, title, children, onReset, resets = [] }: { id?: string; title: string; children: ReactNode; onReset?: () => void | Promise<unknown>; resets?: (keyof StoredSettings)[] }) {
  const reset = async (): Promise<void> => {
    const before = await readSettings(seed.settings);
    await onReset?.();
    announceEdit({
      group: 'settings:' + id,
      label: title.replace(/ · \d.*$/, '') + ' reset to default',
      undo: async () => {
        await saveSettings((current) => {
          const next: StoredSettings = { ...current };
          for (const key of resets) Object.assign(next, { [key]: before[key] });
          return next;
        });
        return true;
      },
    });
  };
  return (
    <section id={id} className="mt-6 scroll-mt-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="section-label mb-0">{title}</h2>
        {onReset && (
          <Button size="sm" variant="icon" className="-my-2 -mr-3.5 text-meta !text-blue-deep" onClick={() => void reset()}>
            Reset to default
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

/** A card for settings that are not rows: fields, a choice, a few buttons. */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={'tile px-[18px] py-4 ' + className}>{children}</div>;
}

/** A segmented control with its name in view above it. */
export function Choice<T extends string>({ label, ...rest }: { label: string; options: Segment<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div>
      {/* The control itself carries the name for assistive tech. */}
      <p aria-hidden="true" className="mb-1.5 text-label font-semibold text-ink2">
        {label}
      </p>
      <SegmentedControl label={label} {...rest} />
    </div>
  );
}

/**
 * Fields side by side. Each pair shares three lines (label, box, note), so a label of two lines or an error under one
 * field never puts the boxes out of line.
 */
export const FIELD_GRID = 'grid grid-cols-2 gap-x-3 [&>*]:row-span-3 [&>*]:grid [&>*]:grid-rows-subgrid [&>*]:pb-3 [&_label]:self-end';

/** A text field with its label above it, so an empty field still says what it is for while it is being filled in. */
export function Field({
  label,
  value,
  onChange,
  type = 'text',
  hint,
  error,
  onBlur,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'password' | 'url' | 'email' | 'number';
  hint?: string;
  error?: string | null;
  onBlur?: () => void;
  autoComplete?: string;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-label font-semibold text-ink2">
        {label}
      </label>
      <input
        id={id}
        // An email stays a text field with the phone's email keyboard: the app's own check says what is wrong with it.
        type={type === 'email' || type === 'number' ? 'text' : type}
        inputMode={type === 'email' ? 'email' : type === 'number' ? 'numeric' : undefined}
        autoCapitalize={type === 'text' ? undefined : 'none'}
        spellCheck={type === 'text' ? undefined : false}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        aria-describedby={note ? id + '-note' : undefined}
        aria-invalid={error ? true : undefined}
        className={'well block h-12 w-full rounded-knob border border-[var(--outline)] px-4 text-body text-ink focus-visible:outline-2 focus-visible:outline-blue-deep' + (error ? ' outline outline-2 outline-ink2' : '')}
      />
      {note && (
        <p id={id + '-note'} role={error ? 'alert' : undefined} className={'mt-1 text-meta ' + (error ? 'font-medium text-ink' : 'text-ink2')}>
          {note}
        </p>
      )}
    </div>
  );
}

/** A whole number, saved on blur when it is within range. */
export function NumberField({ label, value, min, max, hint, onCommit }: { label: string; value: number; min: number; max: number; hint?: string; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const n = Number(draft);
  const bad = draft !== null && !(draft.trim() !== '' && Number.isFinite(n) && n >= min && n <= max);
  return (
    <Field
      label={label}
      type="number"
      value={draft ?? String(value)}
      onChange={setDraft}
      hint={hint}
      error={bad ? 'Enter a number from ' + min + ' to ' + max + '.' : null}
      onBlur={() => {
        if (draft === null || bad) return;
        onCommit(Math.round(n));
        setDraft(null);
      }}
    />
  );
}

export function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="mt-2 text-meta font-medium text-ink">
      {text}
    </p>
  ) : null;
}

/** "every day", "Mon to Fri", or the days by name. */
export function describeDays(days: number[]): string {
  if (days.length === 7) return 'every day';
  if (days.join() === '1,2,3,4,5') return 'Mon to Fri';
  if (days.length === 0) return 'no days';
  return days.map((d) => DAY_SHORT[d]).join(', ');
}

/** "2026-12-12" typed into a field: a real date, or null. */
export function parseDateInput(text: string): string | null {
  const t = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d = new Date(t + 'T12:00:00');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? null : t;
}
