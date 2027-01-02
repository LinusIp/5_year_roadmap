import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { Link, useOpenedFromMore } from '../router/router.tsx';

/** The one back button: a 44 px knob with a chevron, before the title. */
export function BackKnob({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} aria-label={label} className="press knob grid size-11 shrink-0 place-items-center text-[var(--x0)]">
      <Icon name="chevronLeft" size={18} />
    </Link>
  );
}

/**
 * The top of a screen, as the mockup draws it: no app bar, the header row 44 px down (the phone's safe area). The
 * title (24/900) and one meta line on the left, controls on the right; `backTo` puts a back
 * knob before the title (a shelf, a path, Sleep, the log). A screen opened from More goes back to More.
 */
export function Header({ title, sub, actions, back, backTo, backLabel = 'Back' }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: ReactNode; backTo?: string; backLabel?: string }) {
  const fromMore = useOpenedFromMore();
  const knob = fromMore ? <BackKnob to="/more" label="Back to More" /> : backTo ? <BackKnob to={backTo} label={backLabel} /> : back;
  return (
    <header className="flex items-center justify-between gap-3 px-1 pt-[max(44px,env(safe-area-inset-top))]">
      {knob && <div className="shrink-0">{knob}</div>}
      <div className="min-w-0 flex-1">
        <h1 className="text-headline font-black tracking-[-0.01em]">{title}</h1>
        {sub && <p className="mt-0.5 text-meta text-ink2">{sub}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
