import type { StoredSettings } from '../../db/types.ts';
import { SCENES, useCurrentScene } from '../../hooks/useScenes.ts';
import { DEFAULT_SCENE_PREFS, isoOf, pickScene } from '../../lib/scenes.ts';
import type { ScenePrefs } from '../../lib/scenes.ts';
import { Button } from '../../ui/Button.tsx';
import { Row, RowList } from '../../ui/Row.tsx';
import { SceneSwatches } from '../../ui/ScenePanel.tsx';
import { Section, saveSettings } from './shared.tsx';

export function savePrefs(change: (prefs: ScenePrefs) => ScenePrefs): void {
  void saveSettings((s) => ({ ...s, scenes: change(structuredClone(s.scenes ?? DEFAULT_SCENE_PREFS)) }));
}

/**
 * Settings › Appearance (ATLAS-DAILY-SCENES): the daily photo on or off, the pin, a skip for today, favourites only,
 * and the way to the Daily photos page.
 */
export function Appearance({ settings }: { settings: StoredSettings }) {
  const prefs = settings.scenes ?? DEFAULT_SCENE_PREFS;
  const { scene, day } = useCurrentScene();
  const todays = pickScene(SCENES, day, { ...prefs, on: true })?.scene ?? null;
  const pinned = prefs.pinned ? SCENES.find((s) => s.id === prefs.pinned) : undefined;
  const skippedToday = prefs.skipped?.date === isoOf(day);
  const starred = prefs.favourites.filter((id) => SCENES.some((s) => s.id === id)).length;
  return (
    <Section id="appearance" title="Photo" resets={['scenes']} onReset={() => saveSettings((s) => ({ ...s, scenes: { ...DEFAULT_SCENE_PREFS } }))}>
      <RowList>
        <Row title="Daily photo" metaWraps meta="A new photo and its colours every day. Off keeps one fixed set of colours." toggle={{ on: prefs.on, onChange: (on) => savePrefs((p) => ({ ...p, on })) }} />
        {prefs.on && todays && (
          <Row
            title={pinned ? 'Pinned · ' + pinned.name : "Today's photo · " + todays.name}
            meta={pinned ? 'Kept until unpinned' : skippedToday ? 'Skipped once today' : 'Changes at midnight'}
            trailing={<SceneSwatches scene={scene ?? todays} size={12} />}
            to="/scenes"
            chevron
          />
        )}
        {prefs.on && todays && (
          <Row
            title="Pin this photo"
            metaWraps
            meta={pinned ? 'Unpin to let the days turn again' : 'Keep ' + todays.name + ' until unpinned'}
            toggle={{ on: pinned !== undefined, onChange: (on) => savePrefs((p) => (on ? { ...p, pinned: (scene ?? todays).id } : (({ pinned: _pinned, ...rest }) => rest)(p))) }}
          />
        )}
        {prefs.on && (
          <Row title="Favourites only" metaWraps meta={starred > 0 ? 'Rotate through the ' + starred + ' starred photo' + (starred === 1 ? '' : 's') : 'Star some on the Daily photos page first'} toggle={{ on: prefs.favouritesOnly, onChange: (on) => savePrefs((p) => ({ ...p, favouritesOnly: on })) }} />
        )}
      </RowList>
      {prefs.on && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" className="flex-1" icon="chevronRight" aria-disabled={pinned !== undefined || undefined} onClick={() => !pinned && savePrefs((p) => ({ ...p, skipped: { date: isoOf(day), steps: (p.skipped?.date === isoOf(day) ? p.skipped.steps : 0) + 1 } }))}>
            Skip today's photo
          </Button>
          <Button size="sm" className="flex-1" icon="image" to="/scenes">
            All daily photos
          </Button>
        </div>
      )}
    </Section>
  );
}
