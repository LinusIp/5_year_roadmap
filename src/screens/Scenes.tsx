/**
 * The Daily photos page (ATLAS-DAILY-SCENES; the code calls a photo with its palette a scene): the picked photo large
 * with its name, when it next shows and its swatches, then every photo in a grid of thumbnails with three swatches
 * each, today's marked. A tap previews a photo (its palette too); the star keeps it among the favourites and the pin keeps it
 * until unpinned.
 */
import { useEffect, useRef, useState } from 'react';
import { SCENES, useCurrentScene } from '../hooks/useScenes.ts';
import { isoOf, upcoming, whenText } from '../lib/scenes.ts';
import { applyScene, resolveTheme } from '../lib/theme.ts';
import { useSettings } from '../db/settings.ts';
import { seed } from '../seed/index.ts';
import { Button } from '../ui/Button.tsx';
import { Header } from '../ui/Header.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ScenePanel } from '../ui/ScenePanel.tsx';
import { Screen } from '../ui/Screen.tsx';
import { savePrefs } from './settings/Appearance.tsx';

export function Scenes() {
  const settings = useSettings(seed.settings);
  const { scene: todays, prefs, day } = useCurrentScene();
  const [pick, setPick] = useState<string | null>(null);
  const selected = (pick ? SCENES.find((s) => s.id === pick) : undefined) ?? todays ?? SCENES[0] ?? null;
  const next = upcoming(SCENES, day, prefs);
  const theme = settings ? resolveTheme(settings.theme) : 'light';

  // A previewed scene colours the page while it is picked; leaving restores the day's.
  useEffect(() => {
    if (!prefs.on || !selected || selected.id === todays?.id) return undefined;
    applyScene(selected, theme);
    return () => applyScene(todays, theme);
  }, [selected, todays, theme, prefs.on]);

  const isStarred = (id: string): boolean => prefs.favourites.includes(id);
  const toggleStar = (id: string): void => savePrefs((p) => ({ ...p, favourites: p.favourites.includes(id) ? p.favourites.filter((f) => f !== id) : [...p.favourites, id] }));
  const togglePin = (id: string): void => savePrefs((p) => (p.pinned === id ? (({ pinned: _pinned, ...rest }) => rest)(p) : { ...p, pinned: id }));

  const card = useRef<HTMLElement>(null);
  // The picked photo is at the top: a pick far down the grid brings it, and its buttons, back into view.
  const preview = (id: string): void => {
    setPick(id);
    if (card.current && card.current.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  };

  return (
    <Screen title="Daily photos">
      <Header title="Daily photos" sub={prefs.on ? 'A new photo and its colours every day' : undefined} backTo="/" backLabel="Back to Today" />
      {!prefs.on && (
        <div className="tile mt-4 px-[18px] py-4">
          <p className="text-body">Daily photos are off. Turn them on to see one at the top of Today.</p>
          <Button variant="filled" className="mt-3" to="/settings?section=appearance">
            Open the photo settings
          </Button>
        </div>
      )}
      {selected && (
        <section ref={card} aria-labelledby="scene-name" className="tile mt-4 overflow-hidden !p-0">
          <ScenePanel slot="scenes-page" scene={selected} focal="50% 40%" bare className="h-[200px] rounded-t-[24px]" eager alt={'Photo: ' + selected.name} />
          <div className="flex flex-col gap-3 px-[18px] pb-[18px] pt-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="scene-name" className="text-lead font-black">
                {selected.name}
              </h2>
              <span className="shrink-0 text-meta font-semibold text-[var(--x0)]">{prefs.pinned === selected.id ? 'Pinned' : prefs.skipped?.date === isoOf(day) && selected.id === todays?.id ? 'Today (skipped to)' : whenText(next.get(selected.id))}</span>
            </div>
            <ul className="flex gap-1.5" aria-label={'Palette of ' + selected.name}>
              {[
                ['Paper', selected.paper],
                ['Ink', selected.ink],
                ['Primary', selected.lanes[0]],
                ['Lane 2', selected.lanes[1]],
                ['Lane 3', selected.lanes[2]],
                ['Lane 4', selected.lanes[3]],
                ['Lane 5', selected.lanes[4]],
              ].map(([label, hex]) => (
                <li key={label} className="flex-1">
                  <i aria-hidden="true" className="block h-8 w-full rounded-check" style={{ background: hex, boxShadow: 'inset 0 0 0 1px var(--rule)' }} />
                  <span className="sr-only">{label + ' ' + hex}</span>
                </li>
              ))}
            </ul>
            <p className="text-meta text-ink2">Colours are taken from the photo and adjusted so text and buttons stay readable.</p>
            <div className="flex gap-3">
              <Button
                variant={prefs.pinned === selected.id || !prefs.on ? 'ice' : 'filled'}
                size="lg"
                className="flex-1"
                icon="pin"
                aria-pressed={prefs.pinned === selected.id}
                onClick={() => togglePin(selected.id)}
              >
                {prefs.pinned === selected.id ? 'Pinned' : 'Pin'}
              </Button>
              <Button variant={isStarred(selected.id) ? 'ice' : 'quiet'} size="lg" className="flex-1" icon="star" aria-pressed={isStarred(selected.id)} onClick={() => toggleStar(selected.id)}>
                {isStarred(selected.id) ? 'Starred' : 'Star'}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="mt-6 flex items-baseline justify-between px-1">
        <h2 className="text-lead font-black">{'All ' + SCENES.length + ' photo' + (SCENES.length === 1 ? '' : 's')}</h2>
        <span className="text-meta text-ink2">Tap one to preview it</span>
      </div>
      <ul className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4" aria-label="Every photo">
        {SCENES.map((s) => {
          const days = next.get(s.id);
          const today = s.id === todays?.id;
          return (
            <li key={s.id} className="relative">
              <button
                type="button"
                onClick={() => preview(s.id)}
                aria-pressed={selected?.id === s.id}
                aria-label={'Preview photo ' + s.name + (today ? ', today' : days !== undefined ? ', in ' + days + ' days' : '') + (isStarred(s.id) ? ', starred' : '') + (prefs.pinned === s.id ? ', pinned' : '')}
                className={'relative block aspect-[3/4] w-full overflow-hidden rounded-knob ' + (selected?.id === s.id ? 'shadow-[0_0_0_3px_var(--bg),0_0_0_6px_var(--l0)]' : '')}
              >
                <ScenePanel slot="scenes-cell" scene={s} thumb bare focal="50% 40%" className="absolute inset-0" />
                {today && <span className="absolute left-1.5 top-1.5 rounded-pill bg-[var(--l0)] px-2 text-small font-semibold leading-5 text-[var(--on-lane)]">Today</span>}
                {(isStarred(s.id) || prefs.pinned === s.id) && (
                  <span className="scene-chip absolute right-1.5 top-1.5 grid size-6 place-items-center !rounded-pill text-ink">
                    <Icon name={prefs.pinned === s.id ? 'pin' : 'star'} size={12} />
                  </span>
                )}
                <span aria-hidden="true" className="absolute inset-x-1.5 bottom-1.5 flex gap-[3px] rounded-pill bg-[rgb(255_255_255/.85)] p-1">
                  {s.lanes.slice(0, 3).map((lane, i) => (
                    <i key={i} className="block h-1.5 flex-1 rounded-pill" style={{ background: lane }} />
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}
