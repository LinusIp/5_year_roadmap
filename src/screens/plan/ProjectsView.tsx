import { useState } from 'react';
import { stepsTicked } from '../../seed/catalogue.ts';
import type { Atlas } from '../../hooks/useAtlas.ts';
import { useCatalogueIndex } from '../../hooks/useCatalogue.ts';
import { today } from '../../lib/dates.ts';
import { minutesForRef } from '../../lib/logs.ts';
import { adherence } from '../../lib/shipping.ts';
import { isOpen, lane } from '../../lib/schedule.ts';
import type { ScheduledItem } from '../../lib/schedule.ts';
import type { Phase, Project } from '../../seed/schema.ts';
import { Button } from '../../ui/Button.tsx';
import { Row, RowList } from '../../ui/Row.tsx';
import { KindIcon } from '../../ui/glyphs.tsx';
import { ItemStatusPill } from '../parts/ItemSheet.tsx';
import { nameOf, plural, shortTitle } from '../parts/text.ts';

/**
 * Projects: four stacks, this week's build, this month's project, research and the capstones, each a list. What
 * is shipped folds into one row with a count; "Pick a project" opens the deck. Research cards show once their
 * phase has begun; before that, one row names the first of them.
 */
export function ProjectsView({ atlas, phase, weekly, onOpenItem }: { atlas: Atlas; phase: Phase | null; weekly: ScheduledItem | null; onOpenItem: (id: string) => void }) {
  const [showDone, setShowDone] = useState<string | null>(null);
  const catalogue = useCatalogueIndex();
  const { seed, states, logs, settings } = atlas;
  const asOf = today();
  const planStart = seed.phases[0]!.start;
  const hoursOn = (id: string): number => Math.round(logs.reduce((sum, l) => sum + minutesForRef(l, id), 0) / 60);
  /** "0 of 30 h", kept on one line when the meta wraps. */
  const hoursOf = (id: string, est: number): string => hoursOn(id) + '\u00a0of\u00a0' + est + '\u00a0h';
  const open = (p: Project): boolean => isOpen(p.id, states);

  // This month: the phase's monthly projects in Block D order, then any assigned to the phase but not laned.
  const laned = phase ? lane(seed, phase.id, 'D').map((i) => seed.projects.find((p) => p.id === i.projectId)).filter((p): p is Project => p?.cadence === 'monthly') : [];
  const monthly = [...laned, ...seed.projects.filter((p) => p.cadence === 'monthly' && phase && p.phaseId === phase.id && !laned.includes(p))];
  const capstones = seed.projects.filter((p) => p.cadence === 'capstone');
  const phaseStart = (id: string | undefined): string => seed.phases.find((ph) => ph.id === id)?.start ?? '9999';
  const research = seed.projects.filter((p) => p.cadence === 'research').sort((a, b) => phaseStart(a.phaseId).localeCompare(phaseStart(b.phaseId)) || (a.number ?? 999) - (b.number ?? 999));
  const researchNow = research.filter((p) => phaseStart(p.phaseId) <= (phase?.start ?? asOf));
  const firstResearch = research.find(open);
  const weeklyDone = seed.projects.filter((p) => p.cadence === 'weekly' && states.get(p.id)?.status === 'done');

  const [w, m, c] = (['weekly', 'monthly', 'capstone'] as const).map((cadence) => adherence(seed.projects, states, cadence, planStart, asOf, settings.core.weekStartsOn));
  const sentence =
    w!.periods > 0
      ? plural(w!.hit, 'week') + ' of ' + w!.periods + ' with a build shipped · ' + plural(m!.hit, 'month') + ' of ' + m!.periods + ' with a project · ' + plural(c!.shipped, 'capstone')
      : 'The plan has not started yet.';

  const projectRow = (p: Project, meta: string) => (
    <Row key={p.id} icon={<KindIcon kind={p.cadence === 'weekly' ? 'build' : 'case'} />} title={shortTitle(p.title)} meta={meta} metaWraps onClick={() => onOpenItem(p.id)} action={<ItemStatusPill kind="project" refId={p.id} title={p.title} state={states.get(p.id)} />} />
  );
  const doneRow = (key: string, done: Project[], noun: string) =>
    done.length > 0 && (
      <Row key={key + '-done'} title={plural(done.length, noun) + ' shipped'} trailing={showDone === key ? 'Hide' : 'Show'} chevron expanded={showDone === key} onClick={() => setShowDone(showDone === key ? null : key)}>
        {showDone === key && (
          <ul className="rows pb-2">
            {done.map((p) => (
              <Row key={p.id} title={shortTitle(p.title)} meta={states.get(p.id)?.repoUrl ?? 'Shipped'} metaWraps onClick={() => onOpenItem(p.id)} />
            ))}
          </ul>
        )}
      </Row>
    );

  return (
    <div className="space-y-4">
      <p className="px-1 text-meta text-ink2">{sentence}</p>

      <div>
        <RowList label="This week">
          {weekly && isOpen(weekly.refId, states) ? (
            <Row
              icon={<KindIcon kind="build" />}
              title={nameOf(weekly)}
              meta={'Weekly build · ' + hoursOf(weekly.refId, weekly.estHours) + ' done' + (weekly.unitCount > 0 ? ' · ' + weekly.unitsDone + ' of ' + weekly.unitCount + ' ticked' : '')}
              metaWraps
              onClick={() => onOpenItem(weekly.refId)}
              action={<ItemStatusPill kind="project" refId={weekly.refId} title={weekly.title} state={states.get(weekly.refId)} />}
            />
          ) : (
            <Row title="No build this week" meta="Pick one from the deck" chevron to="/plan/pick" />
          )}
          {doneRow('weekly', weeklyDone, 'weekly build')}
        </RowList>
        <Button variant="filled" size="lg" className="mt-4 w-full" icon="shuffle" to="/plan/pick">
          Pick a project
        </Button>
      </div>

      <RowList label="This month">
        {monthly.filter(open).map((p, i) => projectRow(p, (i === 0 ? 'Next in Block D · ' : '') + (p.number !== undefined ? 'No. ' + p.number + ' · ' : '') + hoursOf(p.id, p.estHours)))}
        {monthly.filter(open).length === 0 && <Row title="Every monthly project of this phase is shipped" meta="Pick one from the deck" chevron to="/plan/pick?cadence=monthly" />}
        {doneRow('monthly', monthly.filter((p) => !open(p)), 'monthly project')}
      </RowList>

      {catalogue && (
        <RowList label="Monthly queue · real cases">
          {catalogue
            .filter((e) => e.kind === 'case' && states.get(e.id)?.status === 'active')
            .map((e, i) => (
              <Row
                key={e.id}
                icon={<KindIcon kind="case" />}
                title={e.title}
                meta={(i === 0 ? 'Next in Block D · ' : '') + stepsTicked(states.get(e.id)?.unitsDone) + ' milestones ticked · ' + hoursOf(e.id, e.hours)}
                metaWraps
                onClick={() => onOpenItem(e.id)}
                action={<ItemStatusPill kind="project" refId={e.id} title={e.title} state={states.get(e.id)} />}
              />
            ))}
          {!catalogue.some((e) => e.kind === 'case' && states.get(e.id)?.status === 'active') && (
            <Row title="No case taken" meta={plural(catalogue.filter((e) => e.kind === 'case').length, 'real case') + ' in the deck'} chevron to="/plan/pick?cadence=monthly" />
          )}
        </RowList>
      )}

      <RowList label="Research">
        {researchNow.filter(open).map((p) => projectRow(p, (p.number !== undefined ? 'No. ' + p.number + ' · ' : '') + hoursOf(p.id, p.estHours)))}
        {researchNow.filter(open).length === 0 && firstResearch && (
          <Row
            title={'Research starts in year ' + (seed.phases.find((ph) => ph.id === firstResearch.phaseId)?.year ?? 2)}
            meta={'First: ' + shortTitle(firstResearch.title)}
            metaWraps
            chevron
            onClick={() => onOpenItem(firstResearch.id)}
          />
        )}
        {doneRow('research', research.filter((p) => !open(p)), 'research card')}
      </RowList>

      <RowList label="Capstones">
        {capstones.filter(open).map((p) => projectRow(p, (seed.phases.find((ph) => ph.id === p.phaseId)?.title ?? 'Capstone') + ' · ' + p.estHours + '\u00a0h'))}
        {doneRow('capstone', capstones.filter((p) => !open(p)), 'capstone')}
      </RowList>
    </div>
  );
}
