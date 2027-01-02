import { useEffect } from 'react';
import { embedded } from '../lib/embed.ts';
import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import { useSettings } from '../db/settings.ts';
import type { TabId } from '../db/types.ts';
import { Link, useLocation } from '../router/router.tsx';
import { isWithin } from '../router/paths.ts';
import { seed } from '../seed/index.ts';
import { useFocusPlayer } from '../lib/focus-player.ts';
import { readCachedTabs, writeCachedTabs } from '../lib/tabs-cache.ts';

/** Every tab Settings > Layout can show. The default six: Today, Plan, Calendar, Library, Stats, Focus (the redesign mockup). */
export const TAB_DEFS: Record<TabId, { to: string; label: string; icon: IconName }> = {
  today: { to: '/', label: 'Today', icon: 'today' },
  plan: { to: '/plan', label: 'Plan', icon: 'plan' },
  calendar: { to: '/calendar', label: 'Calendar', icon: 'calendar' },
  library: { to: '/library', label: 'Library', icon: 'library' },
  activity: { to: '/activity', label: 'Stats', icon: 'stats' },
  focus: { to: '/focus', label: 'Focus', icon: 'headphones' },
  projects: { to: '/plan?view=projects', label: 'Projects', icon: 'projects' },
  map: { to: '/plan/map', label: 'Map', icon: 'map' },
  reviews: { to: '/reviews', label: 'Reviews', icon: 'reviews' },
};
/** The bar shows this many of the chosen tabs, in the chosen order; More is always the last one and lists the rest. */
export const BAR_TABS = 4;
const MORE_TAB = { to: '/more', label: 'More', icon: 'more' as IconName };
const DEFAULT_TABS: TabId[] = ['today', 'plan', 'calendar', 'library', 'activity', 'focus'];

/**
 * A screen (DESIGN.md): one column of cards 16 px apart, 20 px gutters, at most 640 px wide and centred, above the
 * docked tab bar.
 */
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title + ' · Atlas';
  }, [title]);
  const settings = useSettings(seed.settings);
  // Until IndexedDB answers, the tabs the user last saw (mirrored to localStorage), so the bar never flashes the defaults.
  const tabIds = settings?.layout.tabs ?? readCachedTabs() ?? DEFAULT_TABS;
  useEffect(() => {
    if (settings) writeCachedTabs(settings.layout.tabs);
  }, [settings]);
  const tabs = [...tabIds.slice(0, BAR_TABS).map((id) => TAB_DEFS[id]), MORE_TAB];
  // The docked Focus player (ATLAS-FOCUS-MUSIC) takes 232 px above the tab bar: the page keeps that room under its
  // last card, so nothing sits under the player.
  const player = useFocusPlayer();
  const dockedPlayer = player.session !== null && player.docked;
  useEffect(() => {
    if (!dockedPlayer) return undefined;
    const root = document.documentElement;
    root.style.setProperty('--dock-room', '260px');
    return () => void root.style.removeProperty('--dock-room');
  }, [dockedPlayer]);
  const location = useLocation();
  // The tab that matches the address most closely: Projects (/plan?view=projects) and Map (/plan/map) beat Plan.
  const score = (to: string): number => {
    const [path, query] = to.split('?') as [string, string | undefined];
    if (!isWithin(path, location.path)) return -1;
    if (query && [...new URLSearchParams(query)].some(([k, v]) => location.query.get(k) !== v)) return -1;
    return path.length + (query ? 1 : 0);
  };
  const active = tabs.reduce<{ to: string; score: number } | null>((best, t) => {
    const s = score(t.to);
    return s >= 0 && (!best || s > best.score) ? { to: t.to, score: s } : best;
  }, null)?.to ?? MORE_TAB.to; // Everything without a tab of its own is found under More.

  if (embedded()) {
    return (
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[640px] px-4 pb-4 outline-none">
        {children}
      </main>
    );
  }

  return (
    <>
      {/* Room under the last card for the docked tab bar, 24 px of air, and the Focus player while it is out. The
          layout test checks it at 360, 390 and 412 px. */}
      <main id="main" tabIndex={-1} className={'mx-auto w-full max-w-[640px] px-5 outline-none ' + (dockedPlayer ? 'pb-[calc(var(--tab-bar)+24px+232px)]' : 'pb-[calc(var(--tab-bar)+24px)]')}>
        {children}
      </main>
      {/* Docked to the bottom edge, in reach of a thumb: each tab is its icon over its name, the active one in the accent. */}
      <nav aria-label="Main" className="tab-bar fixed inset-x-0 bottom-0 z-10">
        <ul className="mx-auto flex h-[59px] max-w-[640px] items-stretch justify-between px-2">
          {tabs.map((tab) => (
            <li key={tab.to} className="min-w-0 flex-1">
              <Link
                to={tab.to}
                aria-current={tab.to === active ? 'page' : undefined}
                className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-knob text-ink2 aria-[current=page]:text-[var(--tab-on-text)]"
              >
                <Icon name={tab.icon} size={24} />
                <span className="text-small font-semibold leading-none">{tab.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
