import { useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useAssistantAccess } from '../assistant/relay.ts';
import { deleteOwnMap, restoreOwnMap, setTopicDone } from '../db/maps.ts';
import { usePaperStates } from '../db/state.ts';
import type { ItemStatus } from '../db/types.ts';
import { useAtlas, useLibrary } from '../hooks/useAtlas.ts';
import type { Atlas } from '../hooks/useAtlas.ts';
import { useMaps } from '../hooks/useMaps.ts';
import { announceEdit } from '../lib/edit-events.ts';
import { shelfOf } from '../lib/library-home.ts';
import { layoutMap, mapProgress, mapStateId, topicState } from '../lib/map-layout.ts';
import type { TopicState } from '../lib/map-layout.ts';
import { navigate, useQueryParam } from '../router/router.tsx';
import { MAP_AREAS, MAP_AREA_LABEL, topicsOfMap } from '../seed/maps.ts';
import type { MapTopic, RoadmapTree } from '../seed/maps.ts';
import { Button } from '../ui/Button.tsx';
import { Chips } from '../ui/Chips.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Header } from '../ui/Header.tsx';
import { Icon } from '../ui/Icon.tsx';
import { PanZoom } from '../ui/PanZoom.tsx';
import { ProgressLine } from '../ui/ProgressLine.tsx';
import { Row, RowList } from '../ui/Row.tsx';
import { Screen } from '../ui/Screen.tsx';
import { Sheet } from '../ui/Sheet.tsx';
import { TypeTile, IconTile } from '../ui/glyphs.tsx';
import { SearchField, TextField } from '../ui/TextField.tsx';
import { tileDescription } from '../ui/StarRating.tsx';
import { SHELF_ICON } from './library/Home.tsx';
import { ItemSheet } from './parts/ItemSheet.tsx';
import { plural } from './parts/text.ts';
import { PaperSheet } from './plan/PapersView.tsx';

const NONE: ReadonlySet<string> = new Set();
const PAPER_AS_ITEM = { queued: 'todo', reading: 'active', read: 'done', implemented: 'done' } as const;
const STATUS_TEXT: Record<ItemStatus, string | undefined> = { todo: undefined, active: 'Active', done: 'Done', dropped: undefined };

const doneOf = (atlas: Atlas, mapId: string): ReadonlySet<string> => {
  const units = atlas.states.get(mapStateId(mapId))?.unitsDone;
  return units ? new Set(units) : NONE;
};

/**
 * #/maps: every clickable roadmap by area, the person's own first; #/maps/<id>: one as a tree on a canvas. A topic
 * opens with what to learn and the Library items that teach it (`topic=` in the address).
 */
export function Maps({ id }: { id?: string }) {
  const atlas = useAtlas();
  const library = useLibrary(true);
  const maps = useMaps();
  if (!atlas || !maps || !library) {
    return (
      <Screen title="Roadmaps">
        <Header title="Roadmaps" backTo="/library" backLabel="Back to the Library" />
        <p role="status" className="mt-6 text-meta text-ink2">
          Loading…
        </p>
      </Screen>
    );
  }
  if (!id) return <MapList atlas={atlas} own={maps.own} maps={maps.atlas} />;
  const map = [...maps.own, ...maps.atlas].find((m) => m.id === id);
  if (map) return <MapScreen key={map.id} atlas={atlas} map={map} own={maps.own.includes(map)} />;
  return (
    <Screen title="Roadmap">
      <Header title="Roadmap" backTo="/maps" backLabel="All roadmaps" />
      <EmptyState action={<Button to="/maps">See all roadmaps</Button>}>This roadmap is not here. It may have been removed.</EmptyState>
    </Screen>
  );
}

/* ------------------------------------------------------------------ the list */

function MapList({ atlas, own, maps }: { atlas: Atlas; own: readonly RoadmapTree[]; maps: readonly RoadmapTree[] }) {
  const [query, setQuery] = useQueryParam('q');
  const [area, setArea] = useQueryParam('area');
  const [wish, setWish] = useState('');
  const mayAsk = useAssistantAccess().state === 'yes';
  const words = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  // A search reads the topics too: "binary search" finds the roadmap that teaches it.
  const matches = (m: RoadmapTree): boolean => {
    if (words.length === 0) return true;
    const text = [m.title, m.summary, ...m.sections.flatMap((s) => [s.title, ...s.topics.map((t) => t.title)])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const shown = maps.filter(matches);
  const ownShown = own.filter(matches);
  const row = (m: RoadmapTree): ReactNode => {
    const progress = mapProgress(m, doneOf(atlas, m.id));
    return <Row key={m.id} icon={<IconTile icon="map" tone="neutral" />} title={m.title} meta={m.summary} trailing={progress.done > 0 ? progress.done + ' of ' + progress.total : plural(topicsOfMap(m).length, 'topic')} chevron to={'/maps/' + m.id} />;
  };
  const areas = MAP_AREAS.filter((a) => maps.some((m) => m.area === a));
  return (
    <Screen title="Roadmaps">
      <Header title="Roadmaps" sub="Pick a field, tap a topic, get what teaches it" backTo="/library" backLabel="Back to the Library" />
      <SearchField className="mt-4" label="Search roadmaps" placeholder="Search roadmaps and topics" searchBox value={query ?? ''} onChange={(v) => setQuery(v || null)} />
      <div className="mt-2.5">
        <Chips label="Field" items={areas.map((a, i) => ({ key: a, label: MAP_AREA_LABEL[a], count: maps.filter((m) => m.area === a).length, lane: i % 5, pressed: area === a, onClick: () => setArea(area === a ? null : a) }))} />
      </div>
      {ownShown.length > 0 && !area && (
        <RowList label="Your own" className="mt-[18px]">
          {ownShown.map(row)}
        </RowList>
      )}
      {areas
        .filter((a) => (!area || a === area) && shown.some((m) => m.area === a))
        .map((a) => (
          <RowList key={a} label={MAP_AREA_LABEL[a]} className="mt-[18px]">
            {shown.filter((m) => m.area === a).map(row)}
          </RowList>
        ))}
      {shown.length === 0 && ownShown.length === 0 && <EmptyState>{'No roadmap mentions “' + (query ?? '') + '”.'}{mayAsk ? ' Atlas can make one below.' : ''}</EmptyState>}
      {mayAsk && (
        <form
          className="tile mt-[18px] px-[18px] py-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (wish.trim()) navigate('/assistant?q=' + encodeURIComponent('Make me a roadmap for: ' + wish.trim()));
          }}
        >
          <h2 className="section-label mb-1">Make your own</h2>
          <p className="mb-3 text-meta text-ink2">Say what you want to learn. Atlas draws the roadmap from the Library and you choose whether to keep it.</p>
          <TextField label="What do you want to learn?" value={wish} onChange={setWish} />
          <Button type="submit" variant="filled" className="mt-3" aria-disabled={!wish.trim() || undefined}>
            Make my roadmap
          </Button>
        </form>
      )}
    </Screen>
  );
}

/* ------------------------------------------------------------------ one roadmap */

const WIDE_QUERY = '(min-width: 860px)';
function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const q = window.matchMedia(WIDE_QUERY);
      q.addEventListener('change', listener);
      return () => q.removeEventListener('change', listener);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
  );
}

const STATE_TEXT: Record<TopicState, string> = { todo: 'not started', started: 'started', done: 'done' };

function MapScreen({ atlas, map, own }: { atlas: Atlas; map: RoadmapTree; own: boolean }) {
  const wide = useWide();
  const papers = usePaperStates();
  const [topicId, setTopic] = useQueryParam('topic');
  const mayAsk = useAssistantAccess().state === 'yes';
  const [openId, setOpenId] = useState<string | null>(null);
  const layout = useMemo(() => layoutMap(map, !wide), [map, wide]);
  const done = doneOf(atlas, map.id);
  const statusOf = (ref: string): ItemStatus | undefined => atlas.states.get(ref)?.status ?? (papers?.get(ref) ? PAPER_AS_ITEM[papers.get(ref)!.status] : undefined);
  const stateOf = (t: MapTopic): TopicState => topicState(t, done, statusOf);
  const progress = mapProgress(map, done);
  const topics = topicsOfMap(map);
  const topic = topicId ? topics.find((t) => t.id === topicId) : undefined;
  const next = topics.find((t) => !t.optional && !done.has(t.id));
  // Opens on the topic in the address, else on the next one once some are done.
  const [startAt] = useState(() => topicId ?? (progress.done > 0 ? next?.id : undefined));
  const focusOn = useMemo(() => layout.nodes.find((n) => n.kind === 'topic' && n.topic.id === startAt), [layout, startAt]);
  const paperOpen = openId ? atlas.seed.papers.find((p) => p.id === openId) : undefined;

  const remove = async (): Promise<void> => {
    const before = await deleteOwnMap(map.id);
    navigate('/maps');
    if (before) announceEdit({ group: 'map:' + map.id, label: 'Removed ' + map.title, undo: async () => (await restoreOwnMap(before), true) });
  };

  return (
    <Screen title={map.title}>
      <Header title={map.title} sub={map.summary} backTo="/maps" backLabel="All roadmaps" />
      <div className="mt-4 flex items-center gap-3">
        <ProgressLine value={progress.total > 0 ? progress.done / progress.total : 0} label={map.title + ' progress'} />
        <span className="shrink-0 text-meta text-ink2">
          {progress.done} of {progress.total}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {next && (
          <Button variant="filled" size="sm" onClick={() => setTopic(next.id)}>
            {progress.done > 0 ? 'Next: ' : 'Start: '}
            {next.title}
          </Button>
        )}
        {mayAsk && (
          <Button size="sm" icon="chat" to={'/assistant?q=' + encodeURIComponent('Build my plan from the roadmap "' + map.title + '" (' + map.id + ').')}>
            Plan this with Atlas
          </Button>
        )}
      </div>
      <div className="relative left-1/2 mt-4 w-[min(calc(100vw-24px),1060px)] -translate-x-1/2">
        <PanZoom width={layout.width} height={layout.height} label={map.title + ', a map of topics'} focusOn={focusOn} className="h-[max(420px,calc(100dvh-330px))]">
          <svg aria-hidden="true" width={layout.width} height={layout.height} className="absolute left-0 top-0" fill="none" stroke="var(--deco)">
            {layout.edges.map((e, i) => (
              <path key={i} d={e.d} strokeWidth={e.kind === 'spine' ? 4 : 2} strokeDasharray={e.kind === 'optional' ? '3 6' : undefined} strokeLinecap="round" />
            ))}
          </svg>
          {layout.nodes.map((n) => {
            const place = { left: n.x, top: n.y, width: n.w, height: n.h };
            if (n.kind === 'section') {
              return (
                <h2 key={n.section.id} style={place} className="lane-fill lane-0 absolute flex items-center justify-center rounded-[16px] px-4 text-center text-[16px] font-black leading-[20px] text-[var(--on-lane)]">
                  {n.section.title}
                </h2>
              );
            }
            const state = stateOf(n.topic);
            return (
              <button
                key={n.topic.id}
                type="button"
                style={place}
                onClick={() => setTopic(n.topic.id)}
                aria-label={n.topic.title + ', ' + STATE_TEXT[state] + (n.topic.optional ? ', optional' : '')}
                className={
                  'absolute flex items-center gap-2 rounded-[14px] px-3 text-left text-[15px] font-semibold leading-[20px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--x0)] ' +
                  (state === 'done' ? 'lane-tile lane-2' : 'knob text-ink') +
                  (n.topic.optional && state !== 'done' ? ' border-2 border-dashed border-[var(--deco)]' : '')
                }
              >
                <span className="min-w-0 flex-1">{n.topic.title}</span>
                {state === 'done' && <Icon name="check" size={18} className="shrink-0" />}
                {state === 'started' && <Icon name="inProgress" size={18} className="shrink-0 text-[var(--x0)]" />}
              </button>
            );
          })}
        </PanZoom>
      </div>
      <p className="mt-2 text-meta text-ink2">Drag to move, pinch or use the buttons to zoom, tap a topic to open it. Dashed topics are optional.</p>
      {own && (
        <Button className="mt-4" size="sm" onClick={() => void remove()}>
          Remove this roadmap
        </Button>
      )}

      <TopicSheet
        atlas={atlas}
        topic={topic}
        map={map}
        done={topic ? done.has(topic.id) : false}
        statusOf={statusOf}
        // One sheet at a time: an item opened from a topic closes back to it.
        open={Boolean(topic) && !openId}
        onOpen={setOpenId}
        onNext={(id) => setTopic(id)}
        onClose={() => setTopic(null)}
      />
      <ItemSheet atlas={atlas} id={openId && !paperOpen ? openId : null} onClose={() => setOpenId(null)} />
      <PaperSheet paper={paperOpen ?? null} state={openId ? papers?.get(openId) : undefined} onClose={() => setOpenId(null)} />
    </Screen>
  );
}

function TopicSheet({ atlas, map, topic, done, statusOf, open, onOpen, onNext, onClose }: { atlas: Atlas; map: RoadmapTree; topic: MapTopic | undefined; done: boolean; statusOf: (id: string) => ItemStatus | undefined; open: boolean; onOpen: (id: string) => void; onNext: (id: string) => void; onClose: () => void }) {
  const mayAsk = useAssistantAccess().state === 'yes';
  const items = useMemo(
    () =>
      (topic?.resources ?? []).flatMap((id) => {
        const r = atlas.seed.resources.find((x) => x.id === id);
        if (r) return [{ id, title: r.short ?? r.title, meta: [r.type.charAt(0).toUpperCase() + r.type.slice(1), r.level ? { intro: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' }[r.level] : null, r.estHours + ' h', r.cost === 'paid' ? 'Paid' : null, r.provider].filter(Boolean).join(' · '), icon: SHELF_ICON[shelfOf(r)], quality: r.quality }];
        const p = atlas.seed.papers.find((x) => x.id === id);
        if (p) return [{ id, title: p.short ?? p.title, meta: ['Paper', p.authors, p.year].filter(Boolean).join(' · '), icon: SHELF_ICON.paper, quality: p.quality }];
        const j = atlas.seed.projects.find((x) => x.id === id);
        return j ? [{ id, title: j.title, meta: 'Project · ' + j.estHours + ' h', icon: SHELF_ICON.project, quality: undefined }] : [];
      }),
    [atlas.seed, topic],
  );
  const order = topicsOfMap(map);
  const following = topic ? order[order.indexOf(topic) + 1] : undefined;
  return (
    <Sheet
      open={open}
      title={topic?.title ?? ''}
      onClose={onClose}
      footer={
        topic && (
          <div className="flex flex-wrap gap-2">
            <Button variant={done ? 'quiet' : 'filled'} icon={done ? 'undo' : 'check'} onClick={() => void setTopicDone(map.id, topic.id, !done)}>
              {done ? 'Not done yet' : 'Mark done'}
            </Button>
            {following && <Button onClick={() => onNext(following.id)}>Next topic</Button>}
          </div>
        )
      }
    >
      {topic && (
        <div key={topic.id}>
          {topic.about && <p className="text-body">{topic.about}</p>}
          {items.length > 0 ? (
            <RowList label="Learn it with" className="mt-4">
              {items.map((i) => (
                <Row key={i.id} icon={<TypeTile icon={i.icon} quality={i.quality} />} describe={tileDescription('Resource', i.quality)} title={i.title} meta={i.meta} metaWraps trailing={STATUS_TEXT[statusOf(i.id) ?? 'todo']} onClick={() => onOpen(i.id)} />
              ))}
            </RowList>
          ) : (
            <p className="mt-4 text-body text-ink2">The Library has nothing for this topic yet.</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" icon="search" to={'/library?q=' + encodeURIComponent(topic.title)}>
              Search the Library
            </Button>
            {mayAsk && (
              <>
                <Button size="sm" icon="target" to={'/quiz?topic=' + encodeURIComponent(topic.title + ' (' + map.title + ')')}>
                  Quiz me on this
                </Button>
                <Button size="sm" icon="chat" to={'/assistant?q=' + encodeURIComponent('Explain "' + topic.title + '" from the ' + map.title + ' roadmap to me, and what to do first.')}>
                  Ask Atlas
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
