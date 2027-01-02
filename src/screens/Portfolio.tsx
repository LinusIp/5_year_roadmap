/**
 * The portfolio (ATLAS-PORTFOLIO, ATLAS-SWE, ATLAS-SCIENCE), a section of its own with three sets behind a switcher:
 * NVIDIA 2027, the ten flagship projects for the 2027–28 internship applications (`#/portfolio`); SWE 2027–28, a catalogue
 * of forty projects in twenty areas with an eleven-project path (`#/portfolio/swe`); and Science 2027–28, seventeen
 * electives where software meets other fields, with no path (`#/portfolio/science`): no Path chip, its progress over
 * every project, and a direction chip ("CS → Medicine") from each project's first area. A list has the focus tile and countdown, the
 * timeline strip and a card per project (the catalogue's grouped by area, with Path · All and level filters);
 * `#/portfolio/<id>` is one project of any set (Overview · Tech doc · Ship). Nothing here reads or writes the plan's
 * projects, the Internships screen's or the Library's project shelves: the data is its own chunk and the progress its
 * own table.
 */
import { useEffect, useMemo, useState } from 'react';
import { usePaperStates } from '../db/state.ts';
import { setPortfolioNotes, setPortfolioRepo, setPortfolioStatus, setTick, usePortfolioStates } from '../db/portfolio.ts';
import { startTimer, useRunningTimer } from '../db/timer.ts';
import type { PortfolioState } from '../db/types.ts';
import { useAtlas, useLibrary } from '../hooks/useAtlas.ts';
import type { Atlas } from '../hooks/useAtlas.ts';
import { usePortfolio } from '../hooks/usePortfolio.ts';
import { today as todayDate } from '../lib/dates.ts';
import { Markdown } from '../lib/markdown.tsx';
import {
  allDoneWhen, currentProject, cycleStatus, daysToEvent, hoursDone, isElective, isOverrun, isRepoUrl, portfolioLabel, portfolioRef, portfolioTrack, progressLine, progressOf, repoName, shipCount, statusLabel, statusOf,
  tickedMilestones, timelineOf, windowLabel, directionOf, shortSetName,
} from '../lib/portfolio.ts';
import { parseDoc, readmeSkeleton } from '../lib/project-doc.ts';
import type { ProjectDoc } from '../lib/project-doc.ts';
import { navigate, useQueryParam } from '../router/router.tsx';
import type { PortfolioProject, PortfolioSeed, PortfolioStatus } from '../seed/portfolio.ts';
import { Button } from '../ui/Button.tsx';
import { Chips } from '../ui/Chips.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { FadeStrip } from '../ui/FadeStrip.tsx';
import { IconTile, TypeTile } from '../ui/glyphs.tsx';
import { Header } from '../ui/Header.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ProgressLine } from '../ui/ProgressLine.tsx';
import { Row, RowList } from '../ui/Row.tsx';
import { Screen } from '../ui/Screen.tsx';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { tileDescription } from '../ui/StarRating.tsx';
import { TextField } from '../ui/TextField.tsx';
import { SHELF_ICON } from './library/Home.tsx';
import { shelfOf } from '../lib/library-home.ts';
import { ItemSheet } from './parts/ItemSheet.tsx';
import { LogTimeSheet } from './parts/LogTimeSheet.tsx';
import { TechDoc } from './parts/TechDoc.tsx';
import type { TechDocModel } from './parts/TechDoc.tsx';
import { plural } from './parts/text.ts';
import { PaperSheet } from './plan/PapersView.tsx';

/** The label every portfolio card and page wears, so these never read as plan projects. */
function PortfolioMark() {
  return (
    <span className="whitespace-nowrap font-semibold">
      <Icon name="trophy" size={14} className="mr-1 inline align-[-2px]" />
      Portfolio
    </span>
  );
}

function StatusButton({ project, status }: { project: PortfolioProject; status: PortfolioStatus }) {
  return (
    <Button size="sm" className="shrink-0" name={'Status of ' + project.code + ': ' + statusLabel(status) + '. Tap for the next'} onClick={() => void setPortfolioStatus(project.id, cycleStatus(status))}>
      {statusLabel(status)}
    </Button>
  );
}

function Chip({ children }: { children: string }) {
  return <li className="well rounded-pill px-3 py-1 text-small font-medium text-ink2">{children}</li>;
}

/* ------------------------------------------------------------------ the timeline strip */

const MONTH_W = 44;
const ROW_H = 44;

function Timeline({ portfolio, today }: { portfolio: PortfolioSeed; today: string }) {
  const catalogue = Boolean(portfolio.specs);
  const model = useMemo(() => timelineOf(portfolio, today), [portfolio, today]);
  const [picked, setPicked] = useState<{ project: string; bar: number } | null>(null);
  const width = model.months.length * MONTH_W;
  const pickedRow = picked ? model.rows.find((r) => r.project.id === picked.project) : undefined;
  const pickedBar = pickedRow?.bars[picked!.bar];
  return (
    <section aria-labelledby="portfolio-timeline" className="tile px-[18px] py-4">
      <h2 id="portfolio-timeline" className="section-label">
        {'Timeline · ' + windowLabel({ schedule: [{ from: model.months[0]!, to: model.months[model.months.length - 1]!, what: '' }] })}
      </h2>
      <div className="flex">
        <ul className="w-[92px] shrink-0 pt-[28px]" aria-hidden="true">
          {model.rows.map((r) => (
            <li key={r.project.id} className="flex items-center pr-2 text-small font-semibold" style={{ height: ROW_H }}>
              <span className="line-clamp-2 min-w-0 leading-tight [overflow-wrap:anywhere]">{r.project.number + ' · ' + r.project.code}</span>
            </li>
          ))}
        </ul>
        <FadeStrip open="current" className="min-w-0 flex-1">
          <div className="relative" style={{ width }}>
            <ol className="flex h-[28px] items-end" aria-hidden="true">
              {model.months.map((m, i) => (
                <li key={m} className="shrink-0 text-center text-small font-semibold text-ink2" style={{ width: MONTH_W }} {...(model.today !== null && Math.floor(model.today) === i ? { 'aria-current': 'date' } : {})}>
                  {m.slice(5) === '01' || i === 0 ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1] + " '" + m.slice(2, 4) : ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'][Number(m.slice(5)) - 1]}
                </li>
              ))}
            </ol>
            <ul>
              {model.rows.map((r) => (
                <li key={r.project.id} className="relative" style={{ height: ROW_H }}>
                  {r.bars.map((b, i) => {
                    const on = picked?.project === r.project.id && picked.bar === i;
                    return (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={on}
                        aria-label={r.project.code + ', ' + b.label + ': ' + b.what}
                        onClick={() => setPicked(on ? null : { project: r.project.id, bar: i })}
                        className="absolute top-0 flex items-center px-[3px]"
                        style={{ left: b.from * MONTH_W, width: (b.to - b.from + 1) * MONTH_W, height: ROW_H }}
                      >
                        <span className={'block h-[18px] w-full rounded-pill ' + (r.project.core ? 'bg-[var(--l0)]' : 'bg-[var(--d0)]') + (on ? ' outline outline-2 outline-offset-1 outline-ink' : '')} />
                      </button>
                    );
                  })}
                </li>
              ))}
            </ul>
            {model.today !== null && <span aria-hidden="true" data-today-line className="pointer-events-none absolute bottom-0 top-[24px] w-[2px] rounded-pill bg-ink" style={{ left: model.today * MONTH_W }} />}
            {model.events.map((e) => (
              <span key={e.date} aria-hidden="true" data-event-diamond title={e.title} className="pointer-events-none absolute top-[17px] size-[10px] rotate-45 bg-[var(--x0)]" style={{ left: e.index * MONTH_W + MONTH_W / 2 - 5 }} />
            ))}
          </div>
        </FadeStrip>
      </div>
      <p role="status" className="mt-2 min-h-[2.5em] text-meta text-ink2">
        {pickedRow && pickedBar ? <><strong className="font-semibold text-ink">{pickedRow.project.code + ' · ' + pickedBar.label + ':'}</strong> {pickedBar.what}</> : catalogue ? 'Tap a bar for what that window is for. The line is today; the diamonds, the reviews.' : 'Tap a bar for what that window is for. The line is today; the diamond, the application date.'}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ the list */

/** "On the path" in a catalogue, "Core for 2027" in the NVIDIA set. */
function coreLabel(portfolio: PortfolioSeed): string {
  return portfolio.specs ? 'On the path' : 'Core for 2027';
}

/** "L2 · Core", from the set's levels. */
function levelLabel(portfolio: PortfolioSeed, level: number): string {
  return 'L' + level + ' · ' + (portfolio.levels?.find((l) => l.level === level)?.title ?? 'Level ' + level);
}

function ProjectCard({ portfolio, project, state, today, nested = false }: { portfolio: PortfolioSeed; project: PortfolioProject; state: PortfolioState | undefined; today: string; nested?: boolean }) {
  const Title = nested ? 'h3' : 'h2';
  const status = statusOf(project, state, today);
  const value = progressOf(project, state);
  return (
    <section aria-labelledby={'portfolio-card-' + project.id} data-portfolio-card={project.id} className="tile flex flex-col gap-2.5 p-[18px]">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="lane-tile lane-0 grid size-11 shrink-0 place-items-center rounded-box text-lead font-black">
          {project.number}
        </span>
        <div className="min-w-0 flex-1">
          <Title id={'portfolio-card-' + project.id} className="text-body font-semibold leading-tight">
            <a href={'#/portfolio/' + project.id} className="flex min-h-11 items-center gap-2 underline-offset-2 hover:underline">
              <span className="min-w-0 flex-1">
                <span className="sr-only">{'Portfolio project ' + project.number + ': '}</span>
                {project.title}
              </span>
              <Icon name="chevronRight" size={18} className="text-ink2" />
            </a>
          </Title>
          <p className="text-meta text-ink2">
            <PortfolioMark />
            {' · ' + windowLabel(project)}
          </p>
        </div>
      </div>
      {(project.core || project.level !== undefined || directionOf(project)) && (
        <p className="flex flex-wrap gap-1.5">
          {project.level !== undefined && <span className="well inline-flex items-center rounded-pill px-2.5 py-0.5 text-small font-semibold text-ink2" data-level={project.level}>{levelLabel(portfolio, project.level)}</span>}
          {directionOf(project) && <DirectionChip direction={directionOf(project)!} />}
          {project.core && (
            <span className="pill-tint lane-0 inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 text-small font-semibold">
              <Icon name="star" size={12} />
              {coreLabel(portfolio)}
            </span>
          )}
        </p>
      )}
      <p className="text-meta">
        <span className="section-label mb-0 mr-1.5 inline">Proves</span>
        {project.proves}
      </p>
      <ul className="flex flex-wrap gap-1.5" aria-label="Stack">
        {project.stack.map((s) => (
          <Chip key={s}>{s}</Chip>
        ))}
      </ul>
      <div className="flex items-end gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-1">
          <span className="text-meta text-ink2 tabular-nums">{hoursDone(project, state) + ' of ' + project.estHours + ' h'}</span>
          <ProgressLine value={value} label={project.code + ' progress'} size={12} />
        </div>
        <StatusButton project={project} status={status} />
      </div>
      {isOverrun(project, status, today) && (
        <p className="well rounded-box px-3 py-2 text-meta" data-overrun>
          {portfolio.overrun_rule}
        </p>
      )}
    </section>
  );
}

function PortfolioList({ portfolio, states, today }: { portfolio: PortfolioSeed; states: Map<string, PortfolioState>; today: string }) {
  const projects = [...portfolio.projects].sort((a, b) => a.number - b.number);
  const catalogue = Boolean(portfolio.specs);
  // The countdown is to the set's next event (the application date in the NVIDIA set); once all have passed, the last.
  const event = catalogue ? (portfolio.events.find((e) => daysToEvent(e, today) >= 0) ?? portfolio.events[portfolio.events.length - 1]) : portfolio.events[0];
  const days = event ? daysToEvent(event, today) : null;
  const what = catalogue ? 'the next review' : 'the application date';
  const current = currentProject(projects, states, today);
  return (
    <div className="mt-4 flex flex-col gap-4">
      <section aria-labelledby="portfolio-focus" className="tile flex flex-col gap-2 p-[18px]">
        {event && days !== null && (
          <p className="flex items-baseline gap-2">
            <span className="text-hero font-black text-[var(--x0)] tabular-nums">{Math.max(0, days)}</span>
            <span className="text-body font-semibold">{(days === 1 ? 'day' : 'days') + ' to ' + what + (days < 0 ? ' (passed)' : '')}</span>
          </p>
        )}
        {event && <p className="text-meta text-ink2">{event.title}</p>}
        {/* The project Plan names too: the one building, else the next. */}
        {current && (
          <Button variant="filled" size="lg" icon="projects" className="my-1 w-full" to={'/portfolio/' + current.id}>
            {'Open ' + current.code}
          </Button>
        )}
        <h2 id="portfolio-focus" className="section-label mb-0 mt-1">
          Focus
        </h2>
        <p className="text-body">{portfolio.focus_note}</p>
      </section>
      {projects.some((p) => !isElective(p)) && <Timeline portfolio={portfolio} today={today} />}
      {catalogue ? (
        <CatalogueCards portfolio={portfolio} projects={projects} states={states} today={today} />
      ) : (
        <div className="flex flex-col gap-4">
          {projects.map((p) => (
            <ProjectCard key={p.id} portfolio={portfolio} project={p} state={states.get(p.id)} today={today} />
          ))}
        </div>
      )}
      <p className="text-meta text-ink2">{portfolio.time_note}</p>
      {portfolio.source_doc && (
        <RowList flat>
          <Row title="Portfolio Projects 2027" meta={'The source doc, in Claude · ' + (portfolio.source_doc.note ?? '')} metaWraps href={portfolio.source_doc.url} icon={<IconTile icon="doc" tone="neutral" />} />
        </RowList>
      )}
    </div>
  );
}

/** The catalogue's cards: Path · All and a level, then a group per area in the file's order, cards by number. */
function CatalogueCards({ portfolio, projects, states, today }: { portfolio: PortfolioSeed; projects: PortfolioProject[]; states: Map<string, PortfolioState>; today: string }) {
  const [showParam, setShow] = useQueryParam('show');
  const [levelParam, setLevel] = useQueryParam('level');
  // A catalogue with no path (Science 2027–28: electives only) has no Path chip and ignores a stale show=path.
  const hasPath = projects.some((p) => p.core);
  const path = hasPath && showParam === 'path';
  const level = levelParam && /^[1-3]$/.test(levelParam) ? Number(levelParam) : null;
  const shown = projects.filter((p) => (!path || p.core) && (level === null || p.level === level));
  const groups = (portfolio.specs ?? []).map((spec) => ({ spec, cards: shown.filter((p) => p.spec === spec.id) })).filter((g) => g.cards.length > 0);
  return (
    <>
      <Chips
        label="Show"
        items={[
          ...(hasPath ? [{ key: 'path', label: 'Path', count: projects.filter((p) => p.core && (level === null || p.level === level)).length, pressed: path, onClick: () => setShow('path') }] : []),
          { key: 'all', label: 'All', count: projects.filter((p) => level === null || p.level === level).length, pressed: !path, onClick: () => setShow(null) },
          ...(portfolio.levels ?? []).map((l) => ({
            key: 'level-' + l.level,
            label: levelLabel(portfolio, l.level),
            pressed: level === l.level,
            onClick: () => setLevel(level === l.level ? null : String(l.level)),
          })),
        ]}
      />
      <p className="sr-only" role="status">
        {plural(shown.length, 'project') + ' shown'}
      </p>
      {groups.length === 0 && <EmptyState action={<Button onClick={() => setLevel(null)}>Show every level</Button>}>{path ? 'No project on the path at this level.' : 'No project at this level.'}</EmptyState>}
      {groups.map(({ spec, cards }) => (
        <section key={spec.id} aria-labelledby={'portfolio-spec-' + spec.id} data-portfolio-spec={spec.id} className="flex flex-col gap-3">
          <div>
            <h2 id={'portfolio-spec-' + spec.id} className="text-lead font-black leading-tight">
              {spec.title}
            </h2>
            <p className="text-meta text-ink2">{spec.blurb}</p>
          </div>
          {cards.map((p) => (
            <ProjectCard key={p.id} portfolio={portfolio} project={p} state={states.get(p.id)} today={today} nested />
          ))}
        </section>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ one project */

type Tab = 'overview' | 'doc' | 'ship';
const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'doc', label: 'Tech doc' },
  { value: 'ship', label: 'Ship' },
];

/** The doc's milestones carry the file's ids, so a tick in the doc and one on the page are the same tick. */
function portfolioDocModel(project: PortfolioProject, doc: ProjectDoc, atlas: Atlas, onOpen: (kind: 'resource' | 'paper', id: string) => void): TechDocModel {
  const md = (source: string | undefined) => (source ? <Markdown source={source} className="doc-text text-body text-ink2" /> : undefined);
  const extra = (title: string, section: keyof ProjectDoc['sections'], as = title) => (doc.sections[section] ? [{ title: as, body: md(doc.sections[section]) }] : []);
  const plain = (s: string): string => s.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();
  return {
    id: portfolioRef(project.id),
    title: project.title,
    meta: 'Portfolio · project ' + project.number + ' · ' + project.weeks + ' weeks · ' + project.estHours + ' h',
    light: false,
    situation: plain(doc.sections.Goal ?? project.summary),
    overviewMore: [...extra('Why', 'Why'), ...extra('Scope', 'Scope')],
    designMore: extra('Stack', 'Stack'),
    steps: { label: 'Milestones', units: project.milestones.map((m) => ({ id: m.id, title: m.title, hours: m.hours })), hours: project.estHours },
    buildMore: extra('Pitfalls', 'Pitfalls'),
    doneWhen: project.done_when.map((d) => ({ id: d.id, title: d.text })),
    checksMore: [...extra('Measure', 'Measure and report'), ...extra('Write-up', 'Write-up')],
    stretch: [],
    related:
      doc.references.length > 0 ? (
        <RowList label="References">
          {doc.references.map((id) => {
            const r = atlas.seed.resources.find((x) => x.id === id);
            const p = r ? undefined : atlas.seed.papers.find((x) => x.id === id);
            return <Row key={id} title={r?.title ?? p?.title ?? id} meta={r ? (r.provider ?? 'Resource') : p ? 'Paper' + (p.year ? ' · ' + p.year : '') : 'Reference'} onClick={r ? () => onOpen('resource', id) : p ? () => onOpen('paper', id) : undefined} />;
          })}
        </RowList>
      ) : undefined,
    readme: () => readmeSkeleton(doc),
  };
}

function ReadFirst({ project, atlas, onOpen }: { project: PortfolioProject; atlas: Atlas; onOpen: (kind: 'resource' | 'paper', id: string) => void }) {
  return (
    <RowList label="Read first" className="mt-4">
      {project.read_first.map((item) => {
        const r = item.library_id ? atlas.seed.resources.find((x) => x.id === item.library_id) : undefined;
        const p = !r && item.library_id ? atlas.seed.papers.find((x) => x.id === item.library_id) : undefined;
        if (r) {
          const shelf = shelfOf(r);
          return (
            <Row
              key={item.title}
              icon={<TypeTile icon={SHELF_ICON[shelf]} tone={shelf === 'practice' || shelf === 'paper' || shelf === 'blog' ? 'ice' : 'blue'} quality={r.quality} />}
              describe={tileDescription(shelf === 'paper' ? 'Paper' : 'Resource', r.quality)}
              title={r.short ?? r.title}
              meta={r.provider ?? undefined}
              truncate
              onClick={() => onOpen('resource', r.id)}
            />
          );
        }
        if (p) return <Row key={item.title} icon={<TypeTile icon="paper" tone="ice" quality={p.quality} />} describe={tileDescription('Paper', p.quality)} title={p.short ?? p.title} meta={'Paper' + (p.year ? ' · ' + p.year : '')} truncate onClick={() => onOpen('paper', p.id)} />;
        return <Row key={item.title} icon={<IconTile icon="external" tone="neutral" />} title={item.title} meta="Not in the Library · opens the page" href={item.url} />;
      })}
    </RowList>
  );
}

function Overview({ portfolio, project, state, atlas, today, onOpen }: { portfolio: PortfolioSeed; project: PortfolioProject; state: PortfolioState | undefined; atlas: Atlas; today: string; onOpen: (kind: 'resource' | 'paper', id: string) => void }) {
  const status = statusOf(project, state, today);
  const ticked = new Set(state?.milestones ?? []);
  const doneWhen = new Set(state?.doneWhen ?? []);
  const roles = project.roles.map((req) => portfolio.roles.find((r) => r.req === req)).filter((r) => r !== undefined);
  const value = progressOf(project, state);
  return (
    <>
      <section className="tile mt-4 flex flex-col gap-2.5 p-[18px]">
        <p className="text-body">{project.summary}</p>
        <h2 className="section-label mb-0 mt-1">Why it stands out</h2>
        <p className="text-meta">{project.why}</p>
        <ul className="flex flex-wrap gap-1.5" aria-label="Stack">
          {project.stack.map((s) => (
            <Chip key={s}>{s}</Chip>
          ))}
        </ul>
        <p className="text-meta text-ink2">{windowLabel(project) + ' · ' + project.weeks + ' weeks · ' + project.estHours + ' h' + (project.core ? ' · ' + coreLabel(portfolio) : '')}</p>
        {project.hardware_note && <p className="well rounded-box px-3 py-2 text-meta">{project.hardware_note}</p>}
        {isOverrun(project, status, today) && <p className="well rounded-box px-3 py-2 text-meta">{portfolio.overrun_rule}</p>}
      </section>

      {roles.length > 0 && (
        <section aria-labelledby="portfolio-roles" className="tile mt-4 flex flex-col gap-2 p-[18px]">
          <h2 id="portfolio-roles" className="section-label mb-0">
            Roles
          </h2>
          <ul className="flex flex-wrap gap-2">
            {roles.map((r) => (
              <li key={r.req}>
                {r.url ? (
                  <Button size="sm" href={r.url} icon="external" name={r.req + ': ' + r.title + ' (opens the posting)'}>
                    {r.req}
                  </Button>
                ) : (
                  <span className="well inline-flex min-h-11 items-center rounded-pill px-4 text-chip text-ink2" title={r.note ?? r.title}>
                    {r.req}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-small text-ink2">Postings change often; re-check before applying.</p>
        </section>
      )}

      <RowList label="Milestones" className="mt-4" aside={hoursDone(project, state) + ' of ' + project.estHours + ' h'}>
        <li className="pb-2 pt-1">
          <ProgressLine value={value} label={'Milestones of ' + project.code} size={12} />
        </li>
        {project.milestones.map((m, i) => (
          <Row
            key={m.id}
            title={i + 1 + '. ' + m.title + (m.stretch && !/stretch/i.test(m.title) ? ' · Stretch' : '')}
            meta={
              <>
                {m.detail + ' · ' + m.hours + ' h'}
                {m.examples && (
                  <ul className="mt-1 list-disc pl-5">
                    {m.examples.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
              </>
            }
            metaWraps
            check={{ checked: ticked.has(m.id), onChange: (on) => void setTick(project.id, 'milestones', m.id, on), label: i + 1 + '. ' + m.title }}
          />
        ))}
      </RowList>

      <RowList label="Done when" className="mt-4" aside={project.done_when.filter((d) => doneWhen.has(d.id)).length + ' of ' + project.done_when.length}>
        {project.done_when.map((d) => (
          <Row key={d.id} title={d.text} plainTitle metaWraps check={{ checked: doneWhen.has(d.id), onChange: (on) => void setTick(project.id, 'doneWhen', d.id, on), label: d.text }} />
        ))}
      </RowList>
      {allDoneWhen(project, state) && status !== 'done' && (
        <section className="tile mt-4 flex flex-wrap items-center gap-3 p-[18px]" aria-live="polite">
          <p className="min-w-0 flex-1 text-body font-semibold">Every check is ticked. Mark {project.code} done?</p>
          <Button size="sm" onClick={() => void setPortfolioStatus(project.id, 'done')}>
            Mark done
          </Button>
        </section>
      )}

      <ReadFirst project={project} atlas={atlas} onOpen={onOpen} />

      {project.related.length > 0 && (
        <RowList label="Also in Atlas" className="mt-4">
          {project.related.map((rel) => (
            <Row key={rel.where + rel.id} height={48} title={rel.title} meta={rel.where === 'internships' ? 'Internships · a project of its own' : 'Plan · a project of its own'} to={rel.where === 'internships' ? '/internships?tab=projects' : '/library/' + rel.id} chevron />
          ))}
        </RowList>
      )}
    </>
  );
}

function Ship({ portfolio, project, state }: { portfolio: PortfolioSeed; project: PortfolioProject; state: PortfolioState | undefined }) {
  const shipped = new Set(state?.ship ?? []);
  const [repo, setRepo] = useState(state?.repo ?? '');
  const [repoError, setRepoError] = useState<string | null>(null);
  const [notes, setNotes] = useState(state?.notes ?? '');
  const saveRepo = (): void => {
    const value = repo.trim();
    if (!value) {
      setRepoError(null);
      void setPortfolioRepo(project.id, null);
    } else if (!isRepoUrl(value)) setRepoError('A repository is https://github.com/owner/repo.');
    else {
      setRepoError(null);
      void setPortfolioRepo(project.id, value);
    }
  };
  return (
    <>
      <RowList label="Ship checklist" className="mt-4" aside={shipCount(portfolio.rules, state) + ' of ' + portfolio.rules.length + ' shipped'}>
        {portfolio.rules.map((rule) => (
          <Row key={rule.id} title={rule.title} meta={rule.detail} metaWraps check={{ checked: shipped.has(rule.id), onChange: (on) => void setTick(project.id, 'ship', rule.id, on), label: rule.title }} />
        ))}
      </RowList>
      <p className="mt-3 text-meta text-ink2">{portfolio.habits}</p>
      <section aria-labelledby="portfolio-repo" className="tile mt-4 flex flex-col gap-3 p-[18px]">
        <h2 id="portfolio-repo" className="section-label mb-0">
          Repository and notes
        </h2>
        <TextField label="GitHub repository" value={repo} onChange={(v) => { setRepo(v); setRepoError(null); }} onBlur={saveRepo} onKeyDown={(e) => e.key === 'Enter' && saveRepo()} error={repoError} hint="https://github.com/owner/repo" autoComplete="url" />
        {state?.repo && (
          <Button size="sm" href={state.repo} icon="external" className="self-start">
            {repoName(state.repo)}
          </Button>
        )}
        <TextField label="Notes" value={notes} onChange={setNotes} onBlur={() => void setPortfolioNotes(project.id, notes)} multiline rows={4} />
      </section>
    </>
  );
}

function ProjectPage({ portfolio, project, states, atlas, today }: { portfolio: PortfolioSeed; project: PortfolioProject; states: Map<string, PortfolioState>; atlas: Atlas; today: string }) {
  const state = states.get(project.id);
  const status = statusOf(project, state, today);
  const [tabParam, setTab] = useQueryParam('tab');
  const [itemParam, setItem] = useQueryParam('item');
  const [paperParam, setPaper] = useQueryParam('paper');
  const [logging, setLogging] = useState(false);
  const paperStates = usePaperStates();
  const timer = useRunningTimer();
  const tab: Tab = TABS.some((t) => t.value === tabParam) ? (tabParam as Tab) : 'overview';
  const doc = useMemo(() => (portfolio.docs[project.id] ? parseDoc(portfolio.docs[project.id]!).doc : null), [portfolio, project.id]);
  const design = portfolio.designs[project.id] ?? null;
  const onOpen = (kind: 'resource' | 'paper', id: string): void => (kind === 'resource' ? setItem(id, { replace: false }) : setPaper(id, { replace: false }));
  const block = atlas.settings.core.blocks.find((b) => b.id === 'D')?.id ?? atlas.settings.core.blocks[0]!.id;
  const track = portfolioTrack(project.track);
  const running = timer?.refId === portfolioRef(project.id);
  const done = [...(state?.milestones ?? []), ...(state?.doneWhen ?? [])];
  const milestoneIds = new Set(project.milestones.map((m) => m.id));
  return (
    <>
      <Header title={project.code} backTo={setPath(portfolio)} backLabel={'Back to ' + setName(portfolio)} sub={<><PortfolioMark />{' · project ' + project.number + ' · ' + statusLabel(status) + ' · ' + tickedMilestones(project, state).length + ' of ' + project.milestones.length + ' milestones'}</>} />
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="min-w-0 text-lead font-semibold">{project.title}</p>
        <StatusButton project={project} status={status} />
      </div>
      {directionOf(project) && (
        <p className="mt-2 flex">
          <DirectionChip direction={directionOf(project)!} />
        </p>
      )}
      {project.spec && (
        <p className="mt-1 text-meta text-ink2" data-project-area>
          {[portfolio.specs?.find((s) => s.id === project.spec)?.title ?? project.spec, project.level !== undefined ? 'Level ' + project.level + ' · ' + (portfolio.levels?.find((l) => l.level === project.level)?.title ?? '') : null].filter(Boolean).join(' · ')}
        </p>
      )}
      <div className="mt-3 flex gap-2.5">
        <Button variant="filled" size="lg" icon="clock" className="flex-1 !px-3" onClick={() => setLogging(true)}>
          Log time
        </Button>
        <Button icon={running ? 'clock' : 'play'} className="!min-h-14 flex-1 !px-3" onClick={() => void startTimer({ block, track, refId: portfolioRef(project.id), note: portfolioLabel(project.code) })} disabled={running}>
          {running ? 'Timer running' : 'Start timer'}
        </Button>
      </div>
      <div className="mt-4">
        <SegmentedControl label="Section" value={tab} onChange={(v) => setTab(v === 'overview' ? null : v)} options={TABS} />
      </div>
      {tab === 'overview' && <Overview portfolio={portfolio} project={project} state={state} atlas={atlas} today={today} onOpen={onOpen} />}
      {tab === 'doc' && (
        <div className="mt-4">
          <h2 className="sr-only">Tech doc</h2>
          {doc ? (
            <TechDoc
              atlas={atlas}
              model={portfolioDocModel(project, doc, atlas, onOpen)}
              design={design}
              done={done}
              onToggle={(unitId) => void setTick(project.id, milestoneIds.has(unitId) ? 'milestones' : 'doneWhen', unitId)}
              onOpen={({ kind, id }) => onOpen(kind, id)}
            />
          ) : (
            <EmptyState>This project has no tech doc.</EmptyState>
          )}
          {project.tech_doc && (
            <RowList flat className="mt-4">
              <Row title="Full tech doc in Claude" meta={project.tech_doc.tab} href={project.tech_doc.url} icon={<IconTile icon="doc" tone="neutral" />} />
            </RowList>
          )}
        </div>
      )}
      {tab === 'ship' && <Ship portfolio={portfolio} project={project} state={state} />}
      <LogTimeSheet open={logging} onClose={() => setLogging(false)} date={today} block={block} portfolio={{ id: project.id, code: project.code, track }} />
      <ItemSheet atlas={atlas} id={itemParam} onClose={() => setItem(null)} />
      <PaperSheet paper={paperParam ? (atlas.seed.papers.find((p) => p.id === paperParam) ?? null) : null} state={paperParam ? paperStates?.get(paperParam) : undefined} onClose={() => setPaper(null)} />
    </>
  );
}

/* ------------------------------------------------------------------ the screen */

/** A set's list: `#/portfolio` for the first (NVIDIA), `#/portfolio/<key>` for the others. */
function setPath(portfolio: PortfolioSeed): string {
  return portfolio.key === 'nvidia' ? '/portfolio' : '/portfolio/' + portfolio.key;
}

function setName(portfolio: PortfolioSeed): string {
  return portfolio.title ?? 'Portfolio';
}

/** "CS → Medicine": which way the project crosses fields, next to its level. */
function DirectionChip({ direction }: { direction: string }) {
  return (
    <span className="well inline-flex items-center rounded-pill px-2.5 py-0.5 text-small font-semibold text-ink2" data-direction>
      {direction}
    </span>
  );
}

/** Below 480 px: three full titles do not fit the switcher, so each shows its first word. */
function useNarrow(): boolean {
  const query = '(max-width: 479.98px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = (): void => setNarrow(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}

/** The switcher between the sets, from each file's title; on a narrow screen its first word, the title still its name. */
function SetSwitcher({ sets, current }: { sets: readonly PortfolioSeed[]; current: PortfolioSeed }) {
  const narrow = useNarrow();
  if (sets.length < 2) return null;
  return (
    <div className="mt-4">
      {/* The strip's end fade is square: this keeps it inside the track's round end. */}
      <div className="overflow-hidden rounded-pill">
        <SegmentedControl
          label="Portfolio set"
          value={current.key}
          onChange={(key) => navigate(setPath(sets.find((s) => s.key === key)!))}
          options={sets.map((s) => ({ value: s.key, label: narrow ? shortSetName(setName(s)) : setName(s), name: setName(s) }))}
        />
      </div>
    </div>
  );
}

export function Portfolio({ id }: { id?: string }) {
  const atlas = useAtlas();
  // Read first rows name resources of the Library's long tail: ask for it at once.
  useLibrary(true);
  const sets = usePortfolio();
  const states = usePortfolioStates();
  const today = todayDate();
  // `#/portfolio/<key>` is a set's list; any other id is a project of any set (ids are unique across them).
  const listed = sets?.find((s) => s.key !== 'nvidia' && s.key === id) ?? (id === undefined ? sets?.[0] : undefined);
  const owner = id && !listed ? sets?.find((s) => s.projects.some((p) => p.id === id)) : undefined;
  const project = owner?.projects.find((p) => p.id === id);

  if (!atlas || sets === undefined || !states) {
    return (
      <Screen title="Portfolio">
        <Header title="Portfolio" backTo="/plan" backLabel="Back to Plan" />
        <p className="pt-6 text-meta text-ink2" role="status">
          Loading your projects…
        </p>
      </Screen>
    );
  }
  if (sets.length === 0) {
    return (
      <Screen title="Portfolio">
        <Header title="Portfolio" backTo="/plan" backLabel="Back to Plan" sub="No portfolio yet" />
        <EmptyState>No portfolio yet. Add data/portfolio/projects.json and rebuild.</EmptyState>
      </Screen>
    );
  }
  if (!listed) {
    return (
      <Screen title={project ? project.code + ' · Portfolio' : 'Portfolio'}>
        {owner && project ? (
          <ProjectPage key={project.id} portfolio={owner} project={project} states={states} atlas={atlas} today={today} />
        ) : (
          <>
            <Header title="Portfolio" backTo="/portfolio" backLabel="Back to Portfolio" />
            <EmptyState action={<Button variant="filled" size="lg" to="/portfolio">Open the portfolio</Button>}>No portfolio project has that id.</EmptyState>
          </>
        )}
      </Screen>
    );
  }
  const intro = listed.intro.split(':')[0]!.replace(/\.$/, '') + '.';
  // A catalogue counts its path; one with no path (Science 2027–28: electives only) counts all of it.
  const hasPath = !!listed.specs && listed.projects.some((p) => p.core);
  const path = hasPath ? listed.projects.filter((p) => p.core) : listed.projects;
  return (
    <Screen title={listed.key === 'nvidia' ? 'Portfolio' : setName(listed) + ' · Portfolio'}>
      <Header
        title="Portfolio"
        backTo="/plan"
        backLabel="Back to Plan"
        sub={
          <>
            {progressLine(path, states, today, hasPath ? 'path milestones' : 'milestones')}
            {listed.specs && (
              <span className="block" data-catalogue-line>
                {plural(listed.projects.length, 'project') + ' · ' + listed.projects.reduce((n, p) => n + p.estHours, 0).toLocaleString('en-US') + ' h in the catalogue'}
              </span>
            )}
          </>
        }
      />
      <SetSwitcher sets={sets} current={listed} />
      <p className="mt-3 text-meta text-ink2">{intro}</p>
      <PortfolioList portfolio={listed} states={states} today={today} />
      <p className="sr-only">{plural(listed.projects.length, 'portfolio project')}</p>
    </Screen>
  );
}
