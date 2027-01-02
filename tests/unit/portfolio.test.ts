import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadInternships } from '../../scripts/lib/load-internships.ts';
import { loadAliases, loadPortfolio, loadPortfolios, PORTFOLIO_SETS } from '../../scripts/lib/load-portfolio.ts';
import { DATA_DIR, loadSeedOrThrow } from '../../scripts/lib/load-seed.ts';
import { createBackup, importBackup, serialiseBackup } from '../../src/db/backup.ts';
import { AtlasDB } from '../../src/db/db.ts';
import { setPortfolioRepo, setPortfolioStatus, setTick, updatePortfolio } from '../../src/db/portfolio.ts';
import type { DayLog, PortfolioState } from '../../src/db/types.ts';
import { addEntry } from '../../src/lib/logs.ts';
import { paceForBlock } from '../../src/lib/forecast.ts';
import { laneBalance } from '../../src/lib/pace.ts';
import { defaultSettings } from '../../src/lib/settings.ts';
import {
  allDoneWhen, currentProject, cycleStatus, directionOf, shortSetName, daysToEvent, defaultStatus, isElective, isOverrun, isPortfolioRef, isRepoUrl, matchesSearch, planRowMeta, portfolioLabel, portfolioRef, portfolioTrack, progressLine, progressOf,
  statusOf, timelineOf, windowLabel,
} from '../../src/lib/portfolio.ts';
import { parsePortfolio, renderPortfolio } from '../../src/sync/files.ts';
import { idOfPortfolioPath, isPulledPath, pathsForRecord, portfolioPath } from '../../src/sync/paths.ts';
import { PortfolioFileSchema, readPortfolio } from '../../src/seed/portfolio.ts';
import type { PortfolioProject } from '../../src/seed/portfolio.ts';

/** The portfolio (ATLAS-PORTFOLIO, ATLAS-SWE, ATLAS-SCIENCE): data/portfolio/, data/portfolio/swe/ and data/portfolio/science/, the loader's checks, the rules and the progress store. */
const seed = loadSeedOrThrow();
const internships = loadInternships(seed).goals;
const aliases = loadAliases(seed);
const loaded = loadPortfolio({ seed, internships, aliases: aliases.aliases });
const portfolio = loaded.portfolio!;
const project = (id: string): PortfolioProject => portfolio.projects.find((p) => p.id === id)!;
const sweLoaded = loadPortfolio({ seed, internships, aliases: aliases.aliases }, PORTFOLIO_SETS[1]);
const swe = sweLoaded.portfolio!;
const sweProject = (id: string): PortfolioProject => swe.projects.find((p) => p.id === id)!;
const scienceLoaded = loadPortfolio({ seed, internships, aliases: aliases.aliases }, PORTFOLIO_SETS[2]);
const science = scienceLoaded.portfolio!;
const llmLoaded = loadPortfolio({ seed, internships, aliases: aliases.aliases }, PORTFOLIO_SETS[3]);
const llm = llmLoaded.portfolio!;
const y27Loaded = loadPortfolio({ seed, internships, aliases: aliases.aliases }, PORTFOLIO_SETS[4]);
const y27 = y27Loaded.portfolio!;
const state = (patch: Partial<PortfolioState> = {}): PortfolioState => ({ id: 'nanoserve', milestones: [], doneWhen: [], ship: [], ...patch });

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
/** A copy of data/portfolio/ to break one thing in. */
function copy(change: (json: Record<string, unknown> & { projects: Record<string, unknown>[] }, dir: string) => void): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-portfolio-'));
  dirs.push(dir);
  cpSync(join(DATA_DIR, 'portfolio'), join(dir, 'portfolio'), { recursive: true });
  const file = join(dir, 'portfolio', 'projects.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  change(json, dir);
  writeFileSync(file, JSON.stringify(json));
  return loadPortfolio({ seed, internships, dataDir: dir, aliases: aliases.aliases }).errors;
}

describe('the files', () => {
  it('load with no errors: ten projects, 52 milestones, a doc and a full design each, every related project still there', () => {
    expect(aliases.errors).toEqual([]);
    expect(loaded.errors).toEqual([]);
    expect(loaded.warnings).toEqual([]);
    expect(portfolio.projects.map((p) => p.id)).toEqual(['nanoserve', 'kernel-lab', 'minitrain', 'kvroute', 'forge', 'raftkv', 'splat', 'drive-perf', 'world-model-capstone', 'g1-gpu']);
    expect(portfolio.projects.reduce((n, p) => n + p.milestones.length, 0)).toBe(52);
    expect(portfolio.title).toBe('NVIDIA 2027');
    expect(portfolio.key).toBe('nvidia');
    expect(Object.keys(portfolio.docs).sort()).toEqual(portfolio.projects.map((p) => p.id).sort());
    expect(Object.keys(portfolio.designs).sort()).toEqual(portfolio.projects.map((p) => p.id).sort());
    expect(portfolio.projects.filter((p) => p.core).map((p) => p.number)).toEqual([1, 2, 5]);
  });

  it('resolve the Library file’s ids through data/library-aliases.json, in read_first, the docs and the designs, and never rewrite the files', () => {
    expect(loaded.resolved).toContain('paper-pagedattention-vllm → pagedattention');
    expect(project('nanoserve').read_first.map((r) => r.library_id)).toContain('pagedattention');
    expect(portfolio.docs.nanoserve).toMatch(/\*\*References\.\*\* pagedattention, orca, flashattention-2,/);
    expect(portfolio.designs.nanoserve!.learn.map((l) => l.ref)).toContain('eagle');
    expect(readFileSync(join(DATA_DIR, 'portfolio', 'docs', 'nanoserve.md'), 'utf8')).toContain('paper-pagedattention-vllm');
    const ids = new Set([...seed.resources.map((r) => r.id), ...seed.papers.map((p) => p.id)]);
    for (const p of portfolio.projects) for (const r of p.read_first) if (r.library_id) expect(ids.has(r.library_id), r.library_id).toBe(true);
  });

  it('keep their ids apart from the plan’s and the Internships screen’s projects', () => {
    const others = new Set([...seed.projects.map((p) => p.id), ...internships.flatMap((g) => g.projects.map((p) => p.id))]);
    for (const p of portfolio.projects) expect(others.has(p.id), p.id).toBe(false);
  });
});

describe('the checks', () => {
  it('refuse a duplicate id, a milestone sum that is not estHours, an unknown library id and months out of order', () => {
    expect(copy((j) => ((j.projects[1]!.milestones as { id: string }[])[0]!.id = 'nanoserve-m1'))).toContain('data/portfolio/projects.json: the id "nanoserve-m1" (a milestone of kernel-lab) is already used by a milestone of nanoserve');
    expect(copy((j) => ((j.projects[0]!.milestones as { hours: number }[])[0]!.hours = 50))).toEqual(
      expect.arrayContaining(['data/portfolio/projects.json (nanoserve): milestones add up to 330 h, estHours is 336', expect.stringMatching(/^data\/portfolio\/docs\/nanoserve\.md: milestones read .*Correct forward pass \(56 h\).*projects\.json has .*Correct forward pass \(50 h\)/)]),
    );
    expect(copy((j) => ((j.projects[0]!.read_first as { library_id: string }[])[0]!.library_id = 'paper-not-in-atlas'))).toEqual(['data/portfolio/projects.json (nanoserve): read_first "PagedAttention (vLLM)" names "paper-not-in-atlas", which is not in the Library']);
    expect(copy((j) => ((j.projects[0]!.schedule as { from: string }[])[0]!.from = '2027-02'))).toEqual(['data/portfolio/projects.json (nanoserve): a schedule window runs from 2027-02 to 2027-01']);
    expect(copy((j) => ((j.projects[0]!.schedule as { from: string }[])[0]!.from = '2026-13'))[0]).toMatch(/a month is YYYY-MM/);
    expect(copy((j) => ((j.projects[0]!.read_first as { url: string }[])[0]!.url = 'http://arxiv.org/abs/2309.06180'))[0]).toMatch(/a URL is https/);
  });

  it('refuse a doc whose milestones differ from the file, and a missing design; a related project that left is a warning', () => {
    expect(
      copy((_, dir) => {
        const doc = join(dir, 'portfolio', 'docs', 'raftkv.md');
        writeFileSync(doc, readFileSync(doc, 'utf8').replace(/\*\*Milestones\.\*\* [^\n]+/, (line) => line.replace(/^(\*\*Milestones\.\*\* )([^(]+)/, '$1Renamed')));
      }).some((e) => e.startsWith('data/portfolio/docs/raftkv.md: milestones read "Renamed')),
    ).toBe(true);
    expect(copy((_, dir) => rmSync(join(dir, 'portfolio', 'design', 'splat.yaml')))).toEqual(['data/portfolio/design/splat.yaml: missing (every portfolio project has a full design)']);
    const dir = mkdtempSync(join(tmpdir(), 'atlas-portfolio-'));
    dirs.push(dir);
    cpSync(join(DATA_DIR, 'portfolio'), join(dir, 'portfolio'), { recursive: true });
    const file = join(dir, 'portfolio', 'projects.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    json.projects[0].related.push({ where: 'plan', id: 'gone-project', title: 'Gone' });
    writeFileSync(file, JSON.stringify(json));
    const result = loadPortfolio({ seed, internships, dataDir: dir, aliases: aliases.aliases });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual(['data/portfolio/projects.json (nanoserve): related plan project "gone-project" (Gone) no longer exists; dropped']);
    expect(result.portfolio!.projects[0]!.related.map((r) => r.id)).not.toContain('gone-project');
  });

  it('refuse a project that names a role the file does not list', () => {
    const raw = JSON.parse(readFileSync(join(DATA_DIR, 'portfolio', 'projects.json'), 'utf8'));
    raw.projects[0].roles = ['JR-NONE'];
    expect(readPortfolio(raw, 'f.json').errors).toEqual(['f.json (nanoserve): role "JR-NONE" is not in roles']);
  });
});

describe('the rules', () => {
  it('default a status from the schedule: next once the first window has started or starts within 30 days, later before', () => {
    // nanoserve starts 1 November 2026: within 30 days from 2 October, not from 1 October.
    expect(defaultStatus(project('nanoserve'), '2026-10-02')).toBe('next');
    expect(defaultStatus(project('nanoserve'), '2026-10-01')).toBe('later');
    expect(defaultStatus(project('nanoserve'), '2027-03-01')).toBe('next');
    expect(defaultStatus(project('forge'), '2026-11-05')).toBe('later'); // March 2027
    expect(defaultStatus(project('forge'), '2027-02-01')).toBe('next');
    expect(statusOf(project('forge'), state({ status: 'building' }), '2026-11-05')).toBe('building');
    expect(cycleStatus('later')).toBe('next');
    expect(cycleStatus('done')).toBe('later');
  });

  it('count progress by checked milestone hours over estHours', () => {
    const p = project('nanoserve');
    expect(progressOf(p, undefined)).toBe(0);
    expect(progressOf(p, state({ milestones: ['nanoserve-m1', 'nanoserve-m4'] }))).toBeCloseTo((56 + 96) / 336);
    expect(progressOf(p, state({ milestones: ['nanoserve-m1', 'not-a-milestone'] }))).toBeCloseTo(56 / 336);
    expect(progressLine(portfolio.projects, new Map([['nanoserve', state({ status: 'building', milestones: ['nanoserve-m1'] })]]), '2026-11-05')).toBe('1 of 52 milestones · 1 building');
  });

  it('show the overrun hint only past the last window by more than half its length, and never once done', () => {
    const p = project('raftkv'); // October to December 2027: 92 days
    expect(isOverrun(p, 'building', '2027-12-31')).toBe(false);
    expect(isOverrun(p, 'building', '2028-02-15')).toBe(false); // 46 days past
    expect(isOverrun(p, 'building', '2028-02-16')).toBe(true); // 47 days past
    expect(isOverrun(p, 'done', '2029-01-01')).toBe(false);
  });

  it('name the window, the Plan row’s project, the countdown and the timeline from the data alone', () => {
    expect(windowLabel(project('nanoserve'))).toBe('Nov 2026 – Jun 2027');
    expect(windowLabel(project('world-model-capstone'))).toBe('Mar 2028 – Sep 2028');
    expect(planRowMeta(portfolio.projects, new Map(), '2026-11-05')).toBe('10 projects · next: nanoserve');
    expect(planRowMeta(portfolio.projects, new Map([['kernel-lab', state({ id: 'kernel-lab', status: 'building' })]]), '2026-11-05')).toBe('10 projects · building kernel-lab');
    expect(currentProject(portfolio.projects, new Map(portfolio.projects.map((p) => [p.id, state({ id: p.id, status: 'done' })])), '2026-11-05')).toBeUndefined();
    expect(daysToEvent(portfolio.events[0]!, '2026-11-05')).toBe(208);
    const t = timelineOf(portfolio, '2026-11-16');
    expect(t.months[0]).toBe('2026-11');
    expect(t.months.at(-1)).toBe('2028-12'); // g1-gpu, October to December 2028
    expect(t.months).toHaveLength(26);
    expect(t.today).toBeCloseTo(15 / 30);
    expect(t.events).toEqual([{ index: 7, title: portfolio.events[0]!.title, date: '2027-06' }]);
    expect(t.rows[0]!.bars[0]).toMatchObject({ from: 0, to: 2, label: 'Nov 2026 – Jan 2027' });
  });

  it('offer done only when every done-when item is ticked; search by code, title and stack; check a repository URL', () => {
    expect(allDoneWhen(project('nanoserve'), state({ doneWhen: ['nanoserve-d1', 'nanoserve-d2'] }))).toBe(false);
    expect(allDoneWhen(project('nanoserve'), state({ doneWhen: ['nanoserve-d1', 'nanoserve-d2', 'nanoserve-d3'] }))).toBe(true);
    expect(portfolio.projects.filter((p) => matchesSearch(p, 'raft')).map((p) => p.id)).toEqual(['raftkv']);
    expect(portfolio.projects.filter((p) => matchesSearch(p, 'cuda kernel')).map((p) => p.id)).toContain('kernel-lab');
    expect(isRepoUrl('https://github.com/octo/nanoserve')).toBe(true);
    expect(isRepoUrl('https://gitlab.com/octo/nanoserve')).toBe(false);
    expect(isRepoUrl('https://github.com/octo')).toBe(false);
  });
});

describe('the SWE 2027–28 catalogue', () => {
  it('loads with no errors: 40 projects, 201 milestones, a doc and a full design each, 20 specs, every project in one with a level', () => {
    expect(sweLoaded.errors).toEqual([]);
    expect(sweLoaded.warnings).toEqual([]);
    expect(swe.key).toBe('swe');
    expect(swe.title).toBe('SWE 2027–28');
    expect(swe.source_doc).toBeUndefined();
    expect(swe.projects).toHaveLength(40);
    expect(swe.projects.reduce((n, p) => n + p.milestones.length, 0)).toBe(201);
    expect(swe.projects.reduce((n, p) => n + p.estHours, 0)).toBe(4530);
    expect(Object.keys(swe.docs).sort()).toEqual(swe.projects.map((p) => p.id).sort());
    expect(Object.keys(swe.designs).sort()).toEqual(swe.projects.map((p) => p.id).sort());
    expect(swe.specs).toHaveLength(20);
    const specs = new Set(swe.specs!.map((s) => s.id));
    for (const p of swe.projects) {
      expect(specs.has(p.spec!), p.id).toBe(true);
      expect([1, 2, 3], p.id).toContain(p.level);
      expect(p.tech_doc, p.id).toBeNull();
    }
    expect(swe.projects.map((p) => p.number)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  });

  it('has exactly eleven projects on the path, whose windows never overlap, and electives with no schedule', () => {
    const path = swe.projects.filter((p) => p.core);
    expect(path.map((p) => p.id).sort()).toEqual(['bookit', 'evalkit', 'fastcache', 'groundtruth', 'imagegen', 'ledger', 'matchbook', 'practice', 'rigid', 'studio', 'visiontrack']);
    expect(path.reduce((n, p) => n + p.milestones.length, 0)).toBe(55);
    expect(path.reduce((n, p) => n + p.estHours, 0)).toBe(1120);
    const windows = path.flatMap((p) => p.schedule).sort((a, b) => a.from.localeCompare(b.from));
    for (let i = 1; i < windows.length; i++) expect(windows[i]!.from > windows[i - 1]!.to, windows[i]!.from).toBe(true);
    for (const p of swe.projects.filter((p) => !p.core)) expect(p.schedule, p.id).toEqual([]);
  });

  it('keeps every id apart from the NVIDIA set’s, and a project id in both sets fails', () => {
    const both = loadPortfolios({ seed, internships, aliases: aliases.aliases });
    expect(both.errors).toEqual([]);
    expect(both.sets.map((s) => s.key)).toEqual(['nvidia', 'swe', 'science', 'llm', 'y2027', 'fusion']);
    const dir = mkdtempSync(join(tmpdir(), 'atlas-portfolio-'));
    dirs.push(dir);
    cpSync(join(DATA_DIR, 'portfolio'), join(dir, 'portfolio'), { recursive: true });
    const file = join(dir, 'portfolio', 'swe', 'projects.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    json.projects[0].milestones[0].id = 'nanoserve-m1';
    writeFileSync(file, JSON.stringify(json));
    expect(loadPortfolios({ seed, internships, dataDir: dir, aliases: aliases.aliases }).errors).toContain(
      'data/portfolio/swe/projects.json: the id "nanoserve-m1" (a milestone of bookit) is already used in data/portfolio/projects.json (a milestone of nanoserve)',
    );
    json.projects[0].milestones[0].id = 'bookit-m1';
    json.projects[0].id = 'nanoserve';
    writeFileSync(file, JSON.stringify(json));
    expect(loadPortfolios({ seed, internships, dataDir: dir, aliases: aliases.aliases }).errors).toContain('data/portfolio/swe/projects.json: the id "nanoserve" (a project) is already used in data/portfolio/projects.json (a project)');
  });

  it('accepts tech_doc null and an empty schedule, and refuses a spec that is not in specs or a project without a level', () => {
    const raw = JSON.parse(readFileSync(join(DATA_DIR, 'portfolio', 'swe', 'projects.json'), 'utf8'));
    expect(PortfolioFileSchema.safeParse(raw).success).toBe(true);
    expect(readPortfolio(raw, 'f.json').errors).toEqual([]);
    raw.projects[0].spec = 'astrology';
    delete raw.projects[1].level;
    expect(readPortfolio(raw, 'f.json').errors).toEqual(['f.json (bookit): spec "astrology" is not one of the file\'s specs', 'f.json (ledger): a catalogue project needs a level']);
    const nvidia = JSON.parse(readFileSync(join(DATA_DIR, 'portfolio', 'projects.json'), 'utf8'));
    nvidia.projects[0].tech_doc = null;
    nvidia.projects[0].schedule = [];
    expect(PortfolioFileSchema.safeParse(nvidia).success).toBe(true);
  });

  it('gives an elective the later status, no overrun and "Elective" for its window', () => {
    const kernel = sweProject('kernel');
    expect(isElective(kernel)).toBe(true);
    expect(defaultStatus(kernel, '2026-12-02')).toBe('later');
    expect(defaultStatus(kernel, '2030-01-01')).toBe('later');
    expect(isOverrun(kernel, 'building', '2030-01-01')).toBe(false);
    expect(windowLabel(kernel)).toBe('Elective');
    expect(defaultStatus(sweProject('bookit'), '2026-12-02')).toBe('next');
    expect(windowLabel(sweProject('bookit'))).toBe('Dec 2026 – Jan 2027');
  });

  it('draws the path alone on the timeline, December 2026 to December 2028, and names the path on Plan’s row', () => {
    const t = timelineOf(swe, '2026-12-02');
    expect(t.months[0]).toBe('2026-12');
    expect(t.months.at(-1)).toBe('2028-12');
    expect(t.rows.map((r) => r.project.id)).toEqual(swe.projects.filter((p) => p.core).sort((a, b) => a.number - b.number).map((p) => p.id));
    expect(t.events.map((e) => e.date)).toEqual(['2027-12', '2028-06']);
    expect(planRowMeta(swe.projects, new Map(), '2026-12-02')).toBe('40 projects · next: bookit');
    // An elective is named only while it is being built.
    expect(planRowMeta(swe.projects, new Map([['kernel', state({ id: 'kernel', status: 'building' })]]), '2026-12-02')).toBe('40 projects · building kernel');
    expect(progressLine(swe.projects.filter((p) => p.core), new Map(), '2026-12-02', 'path milestones')).toBe('0 of 55 path milestones · 0 building');
  });
});

describe('the Fusion path set', () => {
  const loaded = loadPortfolio({ seed, internships, aliases: aliases.aliases }, { key: 'fusion', dir: 'portfolio/fusion' });
  const fusion = loaded.portfolio!;

  it('loads with no errors: five undated steps in order, 21 milestones, 586 h', () => {
    expect(loaded.errors).toEqual([]);
    expect(loaded.warnings).toEqual([]);
    expect(fusion.title).toBe('Fusion path');
    expect(fusion.projects.map((p) => p.id)).toEqual(['fus-picture', 'fus-fields', 'fus-plasma', 'fus-ml', 'fus-mhd']);
    expect(fusion.projects.every((p) => isElective(p) && !p.core)).toBe(true);
    expect(fusion.projects.reduce((n, p) => n + p.milestones.length, 0)).toBe(21);
    expect(fusion.projects.reduce((n, p) => n + p.estHours, 0)).toBe(586);
    for (const p of fusion.projects) expect(p.milestones.reduce((n, m) => n + m.hours, 0), p.id).toBe(p.estHours);
    expect(shortSetName(fusion.title!)).toBe('Fusion');
  });
});

describe('the 2027 Capstones set', () => {
  it('loads with no errors: 12 projects, one per month of 2027, on the path, rising from 100 h to 180 h', () => {
    expect(y27Loaded.errors).toEqual([]);
    expect(y27Loaded.warnings).toEqual([]);
    expect(y27.key).toBe('y2027');
    expect(y27.title).toBe('2027 Capstones');
    expect(y27.projects).toHaveLength(12);
    expect(y27.projects.map((p) => p.schedule[0]!.from)).toEqual(Array.from({ length: 12 }, (_, i) => '2027-' + String(i + 1).padStart(2, '0')));
    expect(y27.projects.every((p) => p.core && p.schedule.length === 1)).toBe(true);
    expect(y27.projects[0]!.estHours).toBe(100);
    expect(y27.projects[11]!.estHours).toBe(180);
    expect(y27.projects.reduce((n, p) => n + p.estHours, 0)).toBe(1640);
    expect(shortSetName(y27.title!)).toBe('2027');
  });
});

describe('the LLM path set', () => {
  it('loads with no errors: 14 projects in order, 61 milestones, 555 h, 7 phases, every project an elective with no schedule', () => {
    expect(llmLoaded.errors).toEqual([]);
    expect(llmLoaded.warnings).toEqual([]);
    expect(llm.key).toBe('llm');
    expect(llm.title).toBe('LLM path');
    expect(llm.projects).toHaveLength(14);
    expect(llm.projects.reduce((n, p) => n + p.milestones.length, 0)).toBe(61);
    expect(llm.projects.reduce((n, p) => n + p.estHours, 0)).toBe(555);
    expect(llm.specs?.map((s) => s.id)).toEqual(['foundations', 'training', 'diffusion', 'inference', 'serving', 'kernels', 'capstone']);
    expect(llm.projects.every((p) => p.core === false && p.schedule.length === 0 && isElective(p))).toBe(true);
    expect(llm.projects.map((p) => p.number)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(llm.projects[0]!.id).toBe('llmp-autograd');
    expect(llm.projects[13]!.id).toBe('llmp-agent');
  });

  it('counts its milestones in the progress line and has a short switcher label', () => {
    expect(progressLine(llm.projects, new Map(), '2026-12-14')).toBe('0 of 61 milestones · 0 building');
    expect(planRowMeta(llm.projects, new Map(), '2026-12-14')).toBe('14 electives · none started');
    expect(shortSetName(llm.title!)).toBe('LLM');
  });
});

describe('the Science 2027–28 set', () => {
  it('loads with no errors: 17 projects, 79 milestones, 1,750 h, 9 specs, every project an elective with no schedule', () => {
    expect(scienceLoaded.errors).toEqual([]);
    expect(scienceLoaded.warnings).toEqual([]);
    expect(science.key).toBe('science');
    expect(science.title).toBe('Science 2027–28');
    expect(science.projects).toHaveLength(17);
    expect(science.projects.reduce((n, p) => n + p.milestones.length, 0)).toBe(79);
    expect(science.projects.reduce((n, p) => n + p.estHours, 0)).toBe(1750);
    expect(science.specs).toHaveLength(9);
    expect(science.projects.every((p) => p.core === false && p.schedule.length === 0 && isElective(p))).toBe(true);
    expect(science.projects.map((p) => p.number)).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
  });

  it('counts every project in its progress line, with no path to count', () => {
    expect(progressLine(science.projects, new Map(), '2026-12-11')).toBe('0 of 79 milestones · 0 building');
  });

  it('says "none started" on Plan\u2019s row until one is begun, names the one being built, and "all done" only when all are', () => {
    expect(planRowMeta(science.projects, new Map(), '2026-12-11')).toBe('17 electives · none started');
    expect(planRowMeta(science.projects, new Map([['mdgpu', state({ id: 'mdgpu', status: 'building' })]]), '2026-12-11')).toBe('17 electives · building mdgpu');
    expect(planRowMeta(science.projects, new Map([['mdgpu', state({ id: 'mdgpu', status: 'done' })]]), '2026-12-11')).toBe('17 electives · 1 done');
    const allDone = new Map(science.projects.map((p) => [p.id, state({ id: p.id, status: 'done' })]));
    expect(planRowMeta(science.projects, allDone, '2026-12-11')).toBe('17 electives · all done');
  });

  it('names each project\u2019s direction from its first area, and gives the switcher a short label', () => {
    expect(directionOf(science.projects.find((p) => p.id === 'medseg')!)).toBe('CS → Medicine');
    expect(science.projects.every((p) => directionOf(p) !== null)).toBe(true);
    expect(swe.projects.some((p) => directionOf(p) !== null)).toBe(false);
    expect(['NVIDIA 2027', 'SWE 2027–28', 'Science 2027–28'].map(shortSetName)).toEqual(['NVIDIA', 'SWE', 'Science']);
  });

  it('refuses an id copied from the SWE set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-portfolio-'));
    dirs.push(dir);
    cpSync(join(DATA_DIR, 'portfolio'), join(dir, 'portfolio'), { recursive: true });
    const file = join(dir, 'portfolio', 'science', 'projects.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    json.projects[0].id = swe.projects[0]!.id;
    writeFileSync(file, JSON.stringify(json));
    const errors = loadPortfolios({ seed, internships, dataDir: dir, aliases: aliases.aliases }).errors;
    expect(errors.some((e) => e.startsWith('data/portfolio/science/projects.json: the id "' + swe.projects[0]!.id + '" (a project) is already used in data/portfolio/swe/projects.json'))).toBe(true);
  });
});

describe('time logged to a portfolio project', () => {
  const log = (entries: DayLog['entries']): DayLog => ({ date: '2026-11-04', entries });
  it('counts for the day, is named "Portfolio · <code>", and never moves a lane’s balance or pace', () => {
    const plain = addEntry(log([]), { block: 'D', track: 'ai', refId: 'some-resource', minutes: 60 });
    const withPortfolio = addEntry(plain, { block: 'D', track: portfolioTrack('inference'), refId: portfolioRef('nanoserve'), note: portfolioLabel('nanoserve'), minutes: 30 });
    const merged = addEntry(withPortfolio, { block: 'D', track: 'ai', refId: portfolioRef('nanoserve'), note: portfolioLabel('nanoserve'), minutes: 15 });
    expect(merged.entries).toHaveLength(2);
    expect(merged.entries[1]).toMatchObject({ refId: 'portfolio:nanoserve', note: 'Portfolio · nanoserve', minutes: 45, track: 'ai' });
    expect(merged.entries.reduce((s, e) => s + e.minutes, 0)).toBe(105);
    expect(isPortfolioRef(merged.entries[1]!.refId)).toBe(true);
    expect(paceForBlock([merged], 'D', '2026-11-04', 1)).toBe(paceForBlock([plain], 'D', '2026-11-04', 1));
    const settings = defaultSettings(seed.settings);
    expect(laneBalance(settings, [merged], 'D', '2026-11-04', '2026-11-05').logged).toBe(60);
  });
});

describe('the progress store', () => {
  it('ticks, sets a status and a repository in a table of its own, synced as portfolio/<id>.json and kept in backups', async () => {
    const db = new AtlasDB('portfolio-test-' + Math.random());
    await db.open();
    await setTick('nanoserve', 'milestones', 'nanoserve-m1', undefined, db);
    await setTick('nanoserve', 'milestones', 'nanoserve-m2', true, db);
    await setTick('nanoserve', 'milestones', 'nanoserve-m1', undefined, db);
    await setTick('nanoserve', 'ship', 'rule-1', true, db);
    await setPortfolioStatus('nanoserve', 'building', db);
    await setPortfolioRepo('nanoserve', 'https://github.com/octo/nanoserve', db);
    const row = await db.portfolio.get('nanoserve');
    expect(row).toMatchObject({ id: 'nanoserve', milestones: ['nanoserve-m2'], ship: ['rule-1'], status: 'building', repo: 'https://github.com/octo/nanoserve' });
    // Nothing reaches the plan's item states.
    expect(await db.itemStates.count()).toBe(0);

    expect(pathsForRecord('portfolio', 'nanoserve', row, () => false)).toEqual(['portfolio/nanoserve.json']);
    expect(portfolioPath('kernel-lab')).toBe('portfolio/kernel-lab.json');
    expect(idOfPortfolioPath('portfolio/kernel-lab.json')).toBe('kernel-lab');
    expect(isPulledPath('portfolio/kernel-lab.json')).toBe(true);
    const parsed = parsePortfolio(renderPortfolio(row!), 'nanoserve');
    expect(parsed.ok && parsed.value).toEqual(row);

    const file = await createBackup(new Date('2026-11-06T10:00:00Z'), db);
    expect(file.data.portfolio).toHaveLength(1);
    const other = new AtlasDB('portfolio-test-' + Math.random());
    await other.open();
    const result = await importBackup(serialiseBackup(file), other);
    expect(result.ok).toBe(true);
    expect(await other.portfolio.get('nanoserve')).toMatchObject({ status: 'building', milestones: ['nanoserve-m2'] });
    await updatePortfolio('kernel-lab', (s) => ({ ...s, notes: 'Start with the roofline.' }), other);
    expect((await other.portfolio.get('kernel-lab'))!.notes).toBe('Start with the roofline.');
    db.close();
    other.close();
  });
});
