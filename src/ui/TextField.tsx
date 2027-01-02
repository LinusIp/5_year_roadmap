import { useId } from 'react';
import type { KeyboardEvent, Ref } from 'react';
import { Icon } from './Icon.tsx';

export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** number fields are text with a numeric keyboard: no native spinners. */
  type?: 'text' | 'password' | 'search' | 'url' | 'numeric';
  multiline?: boolean;
  rows?: number;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  /** Shown under the field, in ink, announced to screen readers. */
  error?: string | null;
  hint?: string;
  autoFocus?: boolean;
  autoComplete?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Marks the field the "/" shortcut focuses. */
  searchBox?: boolean;
  className?: string;
}

/** 48 px tall, the label above it (DESIGN.md), and an outline that turns to the accent on focus. */
export function TextField({ label, value, onChange, type = 'text', multiline, rows = 3, onBlur, onKeyDown, error, hint, autoFocus, autoComplete, inputRef, searchBox, className = '' }: TextFieldProps) {
  const id = useId();
  const describedBy = error ? id + '-error' : hint ? id + '-hint' : undefined;
  const field =
    'well block w-full rounded-knob border border-[var(--outline)] px-4 text-body text-ink outline-none focus-visible:outline-2 focus-visible:outline-blue-deep ' +
    (error ? 'outline outline-2 outline-ink2 ' : '');

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-label font-semibold text-ink2">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          className={field + 'min-h-24 resize-y py-3'}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- only for fields that appear because the user asked for them
          autoFocus={autoFocus}
        />
      ) : (
        <input
          id={id}
          ref={inputRef}
          type={type === 'numeric' ? 'text' : type}
          inputMode={type === 'numeric' ? 'numeric' : undefined}
          className={field + 'h-12'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          autoComplete={autoComplete}
          spellCheck={type === 'password' || type === 'url' ? false : undefined}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          data-search-box={searchBox ? '' : undefined}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- only for fields that appear because the user asked for them
          autoFocus={autoFocus}
        />
      )}
      {error && (
        <p id={id + '-error'} role="alert" className="mt-1 text-meta font-medium text-ink">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={id + '-hint'} className="mt-1 text-meta text-ink2">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * The Library's search field: a magnifier inside the field and a placeholder that says what can be
 * found. The field's name is a visually hidden label, so the placeholder never has to stand in for it.
 */
export function SearchField({ label, placeholder, value, onChange, searchBox, className = '' }: { label: string; placeholder: string; value: string; onChange: (value: string) => void; searchBox?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={'relative flex items-center ' + className}>
      <Icon name="search" size={19} className="pointer-events-none absolute left-4 text-ink2" />
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        data-search-box={searchBox ? '' : undefined}
        className="well h-12 w-full rounded-knob border border-[var(--outline)] pl-12 pr-4 text-body font-medium text-ink outline-none placeholder:text-ink2 focus-visible:outline-2 focus-visible:outline-blue-deep"
      />
    </div>
  );
}
