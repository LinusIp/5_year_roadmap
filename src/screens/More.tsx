import { useAssistantAccess } from '../assistant/relay.ts';
import { useAccount } from '../account/session.ts';
import { useSettings } from '../db/settings.ts';
import { seed } from '../seed/index.ts';
import { Header } from '../ui/Header.tsx';
import type { IconName } from '../ui/Icon.tsx';
import { IconTile } from '../ui/glyphs.tsx';
import { Row, RowList } from '../ui/Row.tsx';
import { BAR_TABS, Screen, TAB_DEFS } from '../ui/Screen.tsx';

interface Entry {
  to: string;
  title: string;
  meta: string;
  icon: IconName;
}

const LEARN: Entry[] = [
  { to: '/focus', title: 'Focus', meta: 'Music and a timer', icon: 'headphones' },
  { to: '/maps', title: 'Roadmaps', meta: 'Topic by topic, as a tree', icon: 'network' },
  { to: '/plan?view=projects', title: 'Projects', meta: 'What you are building', icon: 'projects' },
  { to: '/plan/map', title: 'Five-year map', meta: 'Every phase on one page', icon: 'map' },
  { to: '/portfolio', title: 'Portfolio', meta: 'Project sets by field', icon: 'trophy' },
  { to: '/internships', title: 'Internships', meta: 'Dates, gates and preparation', icon: 'briefcase' },
];
const PROGRESS: Entry[] = [
  { to: '/activity', title: 'Stats', meta: 'Hours, heatmap and streak', icon: 'stats' },
  { to: '/stats', title: 'Charts', meta: 'Hours per track and pace', icon: 'gauge' },
  { to: '/reviews', title: 'Weekly reviews', meta: 'What worked, what to change', icon: 'reviews' },
  { to: '/sleep', title: 'Sleep', meta: 'Last night and the week', icon: 'moon' },
  { to: '/blog', title: 'Daily log', meta: 'Today’s post', icon: 'blog' },
];
const OWNER: Entry[] = [
  { to: '/assistant', title: 'Assistant', meta: 'Ask, plan or change anything in Atlas', icon: 'chat' },
  { to: '/quiz', title: 'Daily quiz', meta: 'Five questions on what you study', icon: 'hint' },
  { to: '/memory', title: 'Memory', meta: 'What the assistant knows about you', icon: 'brain' },
];

/** Everything that has no tab of its own (DESIGN.md, Navigation), and the chosen tabs the bar has no room for. */
export function More() {
  const access = useAssistantAccess();
  const account = useAccount();
  const settings = useSettings(seed.settings);
  const spare = (settings?.layout.tabs ?? []).slice(BAR_TABS).map((id) => TAB_DEFS[id]);
  const inBar = new Set((settings?.layout.tabs ?? []).slice(0, BAR_TABS).map((id) => TAB_DEFS[id].to));
  // Plan, Calendar and Library are listed only when the bar does not show them.
  const main = (['plan', 'calendar', 'library'] as const).map((id) => TAB_DEFS[id]).filter((t) => settings && !inBar.has(t.to));
  const first = [...main, ...spare.filter((t) => !main.includes(t) && ![...LEARN, ...PROGRESS].some((e) => e.to === t.to))];
  const rows = (entries: Entry[]) =>
    entries.filter((e) => !inBar.has(e.to)).map((e) => <Row key={e.to} icon={<IconTile icon={e.icon} lane={0} />} title={e.title} metaWraps meta={e.meta} to={e.to} chevron />);
  const signedIn = account.phase === 'signed-in';
  return (
    <Screen title="More">
      <Header title="More" />
      {first.length > 0 && <RowList className="mt-4">{first.map((t) => <Row key={t.to} icon={<IconTile icon={t.icon} lane={0} />} title={t.label} to={t.to} chevron />)}</RowList>}
      {access.state === 'yes' && <RowList className="mt-4" label="Assistant">{rows(OWNER)}</RowList>}
      <RowList className="mt-4" label="Learn">{rows(LEARN)}</RowList>
      <RowList className="mt-4" label="Progress">{rows(PROGRESS)}</RowList>
      <RowList className="mt-4" label="Atlas">
        <Row icon={<IconTile icon="gear" lane={0} />} title="Settings" meta="Schedule, appearance, backup" to="/settings" chevron />
        <Row icon={<IconTile icon="shield" lane={0} />} title="Account" metaWraps meta={signedIn ? 'Signed in' : 'Keep your data on every device'} to="/account" chevron />
        <Row icon={<IconTile icon="image" lane={0} />} title="Daily photos" meta="Pin or star one" to="/scenes" chevron />
      </RowList>
    </Screen>
  );
}
