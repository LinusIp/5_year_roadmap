import { Suspense, lazy, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useSettings } from './db/settings.ts';
import { applyScene, applyTheme, resolveTheme, watchSystemTheme } from './lib/theme.ts';
import { matchPath } from './router/paths.ts';
import { navigate, useLocation } from './router/router.tsx';
import { KeyboardShortcuts } from './screens/Shortcuts.tsx';
import { ForgottenTimer } from './screens/parts/ForgottenTimer.tsx';
import { SyncNotice } from './screens/parts/SyncNotice.tsx';
import { UpdateNotice } from './screens/parts/UpdateNotice.tsx';
import { InstallNotice } from './screens/parts/InstallNotice.tsx';
import { FloatingChat } from './screens/parts/FloatingChat.tsx';
import { embedded } from './lib/embed.ts';
import { UndoToast } from './ui/UndoToast.tsx';
import { FocusPlayer } from './ui/FocusPlayer.tsx';
import { Today } from './screens/Today.tsx';
import { seed } from './seed/index.ts';
import { currentSceneFor, useLocalDay } from './hooks/useScenes.ts';
import { DEFAULT_SCENE_PREFS } from './lib/scenes.ts';

/*
 * Today is what the app opens on, so it ships in the main chunk. Every other screen is its own chunk, fetched
 * the first time it is visited; the service worker precaches all of them, so this changes how much is parsed
 * before the first screen, not whether the app works offline.
 */
const Activity = lazy(() => import('./screens/Activity.tsx').then((m) => ({ default: m.Activity })));
const Plan = lazy(() => import('./screens/Plan.tsx').then((m) => ({ default: m.Plan })));
const Focus = lazy(() => import('./screens/Focus.tsx').then((m) => ({ default: m.Focus })));
const More = lazy(() => import('./screens/More.tsx').then((m) => ({ default: m.More })));
const Scenes = lazy(() => import('./screens/Scenes.tsx').then((m) => ({ default: m.Scenes })));
const Library = lazy(() => import('./screens/Library.tsx').then((m) => ({ default: m.Library })));
const Reviews = lazy(() => import('./screens/Reviews.tsx').then((m) => ({ default: m.Reviews })));
const Stats = lazy(() => import('./screens/Stats.tsx').then((m) => ({ default: m.Stats })));
const Settings = lazy(() => import('./screens/Settings.tsx').then((m) => ({ default: m.Settings })));
const NotFound = lazy(() => import('./screens/NotFound.tsx').then((m) => ({ default: m.NotFound })));
const PhaseMap = lazy(() => import('./screens/PhaseMap.tsx').then((m) => ({ default: m.PhaseMap })));
const PickProject = lazy(() => import('./screens/PickProject.tsx').then((m) => ({ default: m.PickProject })));
const Challenge = lazy(() => import('./screens/Challenge.tsx').then((m) => ({ default: m.Challenge })));
const Internships = lazy(() => import('./screens/Internships.tsx').then((m) => ({ default: m.Internships })));
const Portfolio = lazy(() => import('./screens/Portfolio.tsx').then((m) => ({ default: m.Portfolio })));
const Sleep = lazy(() => import('./screens/Sleep.tsx').then((m) => ({ default: m.Sleep })));
const BlogPost = lazy(() => import('./screens/BlogPost.tsx').then((m) => ({ default: m.BlogPost })));
const Calendar = lazy(() => import('./screens/Calendar.tsx').then((m) => ({ default: m.Calendar })));
const Account = lazy(() => import('./screens/Account.tsx').then((m) => ({ default: m.Account })));
const Assistant = lazy(() => import('./screens/Assistant.tsx').then((m) => ({ default: m.Assistant })));
const Memory = lazy(() => import('./screens/Memory.tsx').then((m) => ({ default: m.Memory })));
const Quiz = lazy(() => import('./screens/Quiz.tsx').then((m) => ({ default: m.Quiz })));
const Maps = lazy(() => import('./screens/Maps.tsx').then((m) => ({ default: m.Maps })));
const DevComponents = lazy(() => import('./screens/DevComponents.tsx').then((m) => ({ default: m.DevComponents })));

interface RouteDef {
  pattern: string;
  render: (params: Record<string, string>) => ReactNode;
}

const ROUTES: RouteDef[] = [
  { pattern: '/', render: () => <Today /> },
  { pattern: '/activity', render: () => <Activity /> },
  { pattern: '/plan', render: () => <Plan /> },
  { pattern: '/plan/pick', render: () => <PickProject /> },
  { pattern: '/plan/map', render: () => <PhaseMap /> },
  { pattern: '/calendar', render: () => <Calendar /> },
  { pattern: '/library', render: () => <Library /> },
  { pattern: '/library/:id', render: (p) => <Library openId={p.id!} /> },
  { pattern: '/reviews', render: () => <Reviews /> },
  { pattern: '/stats', render: () => <Stats /> },
  { pattern: '/settings', render: () => <Settings /> },
  { pattern: '/account', render: () => <Account /> },
  { pattern: '/assistant', render: () => <Assistant /> },
  { pattern: '/quiz', render: () => <Quiz /> },
  { pattern: '/memory', render: () => <Memory /> },
  { pattern: '/more', render: () => <More /> },
  { pattern: '/scenes', render: () => <Scenes /> },
  { pattern: '/focus', render: () => <Focus /> },
  { pattern: '/challenge/:id', render: (p) => <Challenge id={p.id!} /> },
  { pattern: '/blog', render: () => <BlogPost /> },
  { pattern: '/sleep', render: () => <Sleep /> },
  { pattern: '/internships', render: () => <Internships /> },
  { pattern: '/portfolio', render: () => <Portfolio /> },
  { pattern: '/portfolio/:id', render: (p) => <Portfolio id={p.id!} /> },
  { pattern: '/maps', render: () => <Maps /> },
  { pattern: '/maps/:id', render: (p) => <Maps id={p.id!} /> },
  { pattern: '/dev/components', render: () => <DevComponents /> },
];

/** Addresses from before the redesign, kept working: Roadmap, Projects, Papers and Certifications live in Plan. */
const MOVED: Record<string, string> = {
  '/roadmap': '/plan',
  '/projects': '/plan?view=projects',
  '/papers': '/plan?view=papers',
  '/certs': '/plan?view=credentials',
};

function Loading() {
  return (
    <p className="mx-auto max-w-[640px] px-4 pt-6 text-meta text-ink2" role="status">
      Loading…
    </p>
  );
}

export function App() {
  const { path, query } = useLocation();
  const settings = useSettings(seed.settings);
  const theme = settings?.theme;
  const firstRender = useRef(true);

  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);
  // The day's scene lays its palette over the theme (ATLAS-DAILY-SCENES), and again when the theme or the day changes.
  // Picked from the same settings read as the theme: a second read of the record could land later and show the day's
  // scene for a moment where a pin or a skip holds another.
  const day = useLocalDay();
  const scene = settings ? currentSceneFor(settings.scenes ?? DEFAULT_SCENE_PREFS, day).scene : null;
  useEffect(() => {
    if (theme) applyScene(scene, resolveTheme(theme));
  }, [scene, theme]);
  const density = settings?.layout.general.density;
  useEffect(() => {
    if (density === 'compact') document.documentElement.dataset.density = 'compact';
    else delete document.documentElement.dataset.density;
  }, [density]);
  useEffect(
    () =>
      watchSystemTheme(() => {
        const current = theme ?? 'light';
        if (current === 'system') applyScene(scene, resolveTheme('system'));
        return current;
      }),
    [theme, scene],
  );

  // On navigation, move focus to the new screen so keyboard and screen-reader users land on it. An item's
  // sheet over the Library (/library/:id) is the same screen, so opening it keeps the list where it was.
  const screen = path.startsWith('/library/') ? '/library' : path;
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [screen]);

  const moved = MOVED[path] ?? (matchPath('/projects/:id', path) ? '/plan?view=projects&item=' + encodeURIComponent(path.split('/')[2]!) : null);
  useEffect(() => {
    if (moved) {
      const extra = query.toString();
      navigate(moved + (extra ? (moved.includes('?') ? '&' : '?') + extra : ''), { replace: true });
    }
  }, [moved, query]);

  let page: ReactNode = moved ? null : <NotFound path={path} />;
  for (const route of ROUTES) {
    const params = matchPath(route.pattern, path);
    if (params) {
      page = route.render(params);
      break;
    }
  }

  return (
    <>
      <Suspense fallback={<Loading />}>{page}</Suspense>
      {!embedded() && (
        <>
          <KeyboardShortcuts />
          {settings && <ForgottenTimer blocks={settings.core.blocks} clock={settings.layout.general.clock} />}
          <FocusPlayer />
          <SyncNotice />
          <UpdateNotice />
          <InstallNotice />
          <FloatingChat />
          <UndoToast />
        </>
      )}
    </>
  );
}
