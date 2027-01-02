import { useMemo, useState } from 'react';
import { useCertStates, useMilestoneStates } from '../db/credentials.ts';
import { usePaperStates, useWeekPick } from '../db/state.ts';
import { useAtlas, useLibrary } from '../hooks/useAtlas.ts';
import { useCatalogueIndex } from '../hooks/useCatalogue.ts';
import { useUnits } from '../hooks/useUnits.ts';
import { startOfWeek, today as todayDate } from '../lib/dates.ts';
import { weeklyBuildFor } from '../lib/schedule.ts';
import { Link, useQueryParam } from '../router/router.tsx';
import type { BlockId, Goal } from '../seed/schema.ts';
import { EditPlanSheet, GoalSheet } from './plan/EditSheets.tsx';
import { Header } from '../ui/Header.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Screen } from '../ui/Screen.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { ItemSheet } from './parts/ItemSheet.tsx';
import { nameOf } from './parts/text.ts';
import { CredentialsView } from './plan/CredentialsView.tsx';
import { LaneSheet } from './plan/LaneSheet.tsx';
import { buildModel, currentPhase } from './plan/model.ts';
import { PapersView } from './plan/PapersView.tsx';
import { ProjectsView } from './plan/ProjectsView.tsx';
import { ReplanSheet } from './plan/ReplanSheet.tsx';
import { Timeline } from './plan/Timeline.tsx';

type View = 'timeline' | 'projects' | 'papers' | 'credentials';
const VIEWS: { value: View; label: string; name?: string }[] = [
  { value: 'timeline', label: 'Timeline' },
  { value: 'projects', label: 'Projects' },
  { value: 'papers', label: 'Papers' },
  { value: 'credentials', label: 'Certs', name: 'Credentials' },
];

/**
 * Plan: Timeline, Projects, Papers and Credentials behind one segmented control. A lane, an item, a paper or a
 * credential opens in a sheet whose address is in the URL, so the back button closes it.
 */
export function Plan() {
  const atlas = useAtlas();
  // The plan's pickers (add, swap, a goal's dependencies) offer every resource: ask for the Library's long tail at once.
  useLibrary(true);
  const units = useUnits();
  const paperStates = usePaperStates();
  const certStates = useCertStates();
  const milestoneStates = useMilestoneStates();
  const catalogue = useCatalogueIndex();
  const [viewParam, setView] = useQueryParam('view');
  const [laneParam, setLane] = useQueryParam('lane');
  const [itemParam, setItem] = useQueryParam('item');
  const [replanOpen, setReplanOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState<Goal | null>(null);
  const asOf = todayDate();
  // With no view in the address, the one chosen in Settings > Layout (roadmaps live at the top of Credentials).
  const preferred = atlas?.settings.layout.plan.segment ?? 'timeline';
  const fallback: View = preferred === 'roadmaps' ? 'credentials' : preferred;
  const view: View = VIEWS.some((v) => v.value === viewParam) ? (viewParam as View) : fallback;
  const weekStart = startOfWeek(asOf, atlas?.settings.core.weekStartsOn ?? 1);
  const weekPick = useWeekPick(weekStart);
  const model = useMemo(() => (atlas ? buildModel(atlas, asOf) : null), [atlas, asOf]);

  if (!atlas || !model) {
    return (
      <Screen title="Plan">
        <Header title="Plan" />
        <p className="mt-6 px-1 text-body text-ink2" role="status">
          Loading your plan…
        </p>
      </Screen>
    );
  }

  const phase = currentPhase(atlas, asOf);
  // The week's build, which can be one of the catalogue's medium builds once its index has loaded.
  const weekly = weeklyBuildFor(phase, weekPick?.projectId, { seed: atlas.seed, states: atlas.states, ...(catalogue ? { catalogue } : {}) });

  const [lanePhaseId, laneBlock] = laneParam ? (laneParam.split('.') as [string, BlockId]) : [null, null];
  const laneModel = lanePhaseId ? model.find((m) => m.phase.id === lanePhaseId) : undefined;
  const lane = laneModel?.progress.lanes.find((l) => l.block === laneBlock) ?? null;
  const openItem = (id: string): void => setItem(id, { replace: false });

  return (
    <Screen title="Plan">
      {/* The mockup's header: the title, and the way to the five-year map on the right; the phase sits on the scene below. */}
      <Header
        title="Plan"
        actions={
          <Link to="/plan/map" className="flex min-h-11 items-center gap-1 text-meta font-semibold text-[var(--x0)]">
            Five-year map
            <Icon name="chevronRight" size={16} />
          </Link>
        }
      />
      <div className="mt-4">
        <SegmentedControl label="View" value={view} onChange={(v) => setView(v === fallback ? null : v)} options={VIEWS} />
      </div>

      {view === 'timeline' && (
        <Timeline
          atlas={atlas}
          model={model}
          currentId={phase?.id ?? null}
          units={units}
          weekly={weekly ? nameOf(weekly) : null}
          onLane={(phaseId, block) => setLane(phaseId + '.' + block, { replace: false })}
          onReplan={() => setReplanOpen(true)}
          onEdit={() => setEditOpen(true)}
          onGoal={(goal) => setGoalOpen(goal)}
        />
      )}
      {view !== 'timeline' && (
        <div className="mt-4">
          {view === 'projects' && <ProjectsView atlas={atlas} phase={phase} weekly={weekly} onOpenItem={openItem} />}
          {view === 'papers' && paperStates && <PapersView atlas={atlas} states={paperStates} />}
          {view === 'credentials' && certStates && milestoneStates && <CredentialsView atlas={atlas} certStates={certStates} milestoneStates={milestoneStates} onOpenItem={openItem} />}
        </div>
      )}

      <LaneSheet
        atlas={atlas}
        phase={laneModel?.phase ?? null}
        lane={itemParam ? null : lane}
        forecast={laneModel && laneModel.phase.id === phase?.id ? (laneModel.forecast.lanes.find((l) => l.block === laneBlock) ?? null) : null}
        units={units}
        onClose={() => setLane(null)}
        onOpenItem={openItem}
      />
      <ItemSheet atlas={atlas} id={itemParam} onClose={() => setItem(null)} />
      <EditPlanSheet atlas={atlas} open={editOpen} onClose={() => setEditOpen(false)} />
      {goalOpen && <GoalSheet key={goalOpen.id} atlas={atlas} goal={goalOpen} onClose={() => setGoalOpen(null)} />}
      <ReplanSheet open={replanOpen} onClose={() => setReplanOpen(false)} seed={atlas.seed} settings={atlas.settings} states={atlas.states} asOf={asOf} />
    </Screen>
  );
}
