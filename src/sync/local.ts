/**
 * The local half of GitHub Sync: the device's records as repository files, and repository files applied back
 * to the device. Writes made here are silent (not stamped, not queued): they are GitHub's version, not edits.
 */
import { currentSettings } from '../lib/settings.ts';
import Dexie from 'dexie';
import type { AtlasDB } from '../db/db.ts';
import type {
  BlogPost, SleepNight, QuizDay, OwnMap, MemoryFile, PortfolioState, CertState, CustomEntity, DayLog, MilestoneState, Override, PaperState, PlanPatch, ChallengeEvent, ReplanRecord, Review, StoredSettingsInput,
  UserItemState, WeekPick,
} from '../db/types.ts';
import { renderDayMarkdown, titleIndex } from '../lib/day-markdown.ts';
import type { AppSeed } from '../seed/schema.ts';
import { renderSleep, renderQuiz, renderMap, renderMemory, renderPortfolio, renderBlogPost, renderChallenges, renderDay, renderItems, renderPlan, renderProject, renderReview, renderSettings } from './files.ts';
import type { ItemsData, PlanData } from './files.ts';
import { markSilent } from './middleware.ts';
import {
  CHALLENGES_PATH, ITEMS_PATH, blogPath, dateOfBlogPath, sleepPath, dateOfSleepPath, quizPath, dateOfQuizPath, mapPath, idOfMapPath, MEMORY_PATH, portfolioPath, idOfPortfolioPath, PLAN_PATH, SETTINGS_PATH, dateOfLogPath, logMarkdownPath, logPath, projectPath, reviewPath,
} from './paths.ts';

export interface LocalState {
  dayLogs: DayLog[];
  itemStates: UserItemState[];
  paperStates: PaperState[];
  certStates: CertState[];
  milestoneStates: MilestoneState[];
  customEntities: CustomEntity[];
  overrides: Override[];
  reviews: Review[];
  weekPicks: WeekPick[];
  replans: ReplanRecord[];
  planPatches: PlanPatch[];
  challenges: ChallengeEvent[];
  blogPosts: BlogPost[];
  sleep: SleepNight[];
  quizzes: QuizDay[];
  maps: OwnMap[];
  memory: MemoryFile[];
  portfolio: PortfolioState[];
  settings: StoredSettingsInput[];
}

export async function readLocal(database: AtlasDB): Promise<LocalState> {
  return database.transaction(
    'r',
    [database.dayLogs, database.itemStates, database.paperStates, database.certStates, database.milestoneStates, database.customEntities, database.overrides, database.reviews, database.weekPicks, database.replans, database.planPatches, database.challenges, database.blogPosts, database.sleep, database.quizzes, database.maps, database.memory, database.portfolio, database.settings],
    async () => ({
      dayLogs: await database.dayLogs.toArray(),
      itemStates: await database.itemStates.toArray(),
      paperStates: await database.paperStates.toArray(),
      certStates: await database.certStates.toArray(),
      milestoneStates: await database.milestoneStates.toArray(),
      customEntities: await database.customEntities.toArray(),
      overrides: await database.overrides.toArray(),
      reviews: await database.reviews.toArray(),
      weekPicks: await database.weekPicks.toArray(),
      replans: await database.replans.toArray(),
      planPatches: await database.planPatches.toArray(),
      challenges: await database.challenges.toArray(),
      blogPosts: await database.blogPosts.toArray(),
      sleep: await database.sleep.toArray(),
      quizzes: await database.quizzes.toArray(),
      maps: await database.maps.toArray(),
      memory: await database.memory.toArray(),
      portfolio: await database.portfolio.toArray(),
      settings: await database.settings.toArray(),
    }),
  );
}

export function itemsOf(local: LocalState): ItemsData {
  return { itemStates: local.itemStates, paperStates: local.paperStates, certStates: local.certStates, milestoneStates: local.milestoneStates };
}

export function planOf(local: LocalState): PlanData {
  return { overrides: local.overrides, customEntities: local.customEntities, replans: local.replans, weekPicks: local.weekPicks, patches: local.planPatches };
}

/** Every file the device's records make, for a first sync or after an import. */
export function allPaths(local: LocalState, seed: AppSeed): string[] {
  const projects = new Set(seed.projects.map((p) => p.id));
  const paths = [ITEMS_PATH, PLAN_PATH];
  if (local.settings.length > 0) paths.push(SETTINGS_PATH);
  if (local.challenges.length > 0) paths.push(CHALLENGES_PATH);
  for (const log of local.dayLogs) paths.push(logPath(log.date));
  for (const post of local.blogPosts) paths.push(blogPath(post.date));
  for (const night of local.sleep) paths.push(sleepPath(night.date));
  for (const quiz of local.quizzes) paths.push(quizPath(quiz.date));
  for (const map of local.maps) paths.push(mapPath(map.id));
  if (local.memory[0]) paths.push(MEMORY_PATH);
  for (const state of local.portfolio) paths.push(portfolioPath(state.id));
  for (const review of local.reviews) paths.push(reviewPath(review.id));
  for (const state of local.itemStates) if (projects.has(state.refId)) paths.push(projectPath(state.refId));
  return paths;
}

/** The outbox's paths with their generated companions: a day's Markdown twin goes with its JSON. */
export function withCompanions(paths: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const path of paths) {
    out.add(path);
    const date = dateOfLogPath(path);
    if (date) out.add(logMarkdownPath(date));
  }
  return [...out].sort();
}

/** A file's content as the device's records have it, or null when the file should not exist. */
export function renderPath(path: string, local: LocalState, seed: AppSeed): string | null {
  if (path === ITEMS_PATH) return renderItems(itemsOf(local));
  if (path === CHALLENGES_PATH) return local.challenges.length > 0 ? renderChallenges(local.challenges) : null;
  if (path === PLAN_PATH) return renderPlan(planOf(local));
  if (path === SETTINGS_PATH) return local.settings[0] ? renderSettings(local.settings[0]) : null;

  const sleepDate = dateOfSleepPath(path);
  if (sleepDate) {
    const night = local.sleep.find((n) => n.date === sleepDate);
    return night ? renderSleep(night) : null;
  }

  const quizDate = dateOfQuizPath(path);
  if (quizDate) {
    const quiz = local.quizzes.find((q) => q.date === quizDate);
    return quiz ? renderQuiz(quiz) : null;
  }

  if (path === MEMORY_PATH) return local.memory[0] ? renderMemory(local.memory[0]) : null;

  const mapId = idOfMapPath(path);
  if (mapId) {
    const map = local.maps.find((m) => m.id === mapId);
    return map ? renderMap(map) : null;
  }

  const portfolioId = idOfPortfolioPath(path);
  if (portfolioId) {
    const state = local.portfolio.find((p) => p.id === portfolioId);
    return state ? renderPortfolio(state) : null;
  }

  const blogDate = dateOfBlogPath(path);
  if (blogDate) {
    const post = local.blogPosts.find((p) => p.date === blogDate);
    return post ? renderBlogPost(post) : null;
  }

  const date = dateOfLogPath(path);
  if (date) {
    const log = local.dayLogs.find((l) => l.date === date);
    return log ? renderDay(log) : null;
  }
  const mdDate = /^log\/\d{4}\/\d{2}\/(\d{4}-\d{2}-\d{2})\.md$/.exec(path)?.[1];
  if (mdDate) {
    const log = local.dayLogs.find((l) => l.date === mdDate);
    if (!log) return null;
    const core = currentSettings(local.settings[0], seed.settings).core;
    return renderDayMarkdown(log, { core, titles: titleIndex(seed), planStart: seed.phases[0]!.start, states: itemsOf(local) }, { reflections: true });
  }
  if (path.startsWith('reviews/')) {
    const review = local.reviews.find((r) => reviewPath(r.id) === path);
    return review ? renderReview(review) : null;
  }
  const projectId = /^projects\/(.+)\.md$/.exec(path)?.[1];
  if (projectId) {
    const project = seed.projects.find((p) => p.id === projectId);
    const state = local.itemStates.find((s) => s.refId === projectId);
    return project && state ? renderProject(project, state) : null;
  }
  return null;
}

/* ------------------------------------------------------------------ applying GitHub's version */

async function silently(database: AtlasDB, tables: Dexie.Table[], fn: () => Promise<void>): Promise<void> {
  await database.transaction('rw', tables, async () => {
    markSilent(Dexie.currentTransaction);
    await fn();
  });
}

export async function writeItems(database: AtlasDB, data: ItemsData): Promise<void> {
  await silently(database, [database.itemStates, database.paperStates, database.certStates, database.milestoneStates], async () => {
    await database.itemStates.clear();
    await database.itemStates.bulkPut(data.itemStates);
    await database.paperStates.clear();
    await database.paperStates.bulkPut(data.paperStates);
    await database.certStates.clear();
    await database.certStates.bulkPut(data.certStates);
    await database.milestoneStates.clear();
    await database.milestoneStates.bulkPut(data.milestoneStates);
  });
}

export async function writePlan(database: AtlasDB, data: PlanData): Promise<void> {
  await silently(database, [database.overrides, database.customEntities, database.replans, database.weekPicks, database.planPatches], async () => {
    await database.overrides.clear();
    await database.overrides.bulkPut(data.overrides);
    await database.customEntities.clear();
    await database.customEntities.bulkPut(data.customEntities);
    await database.replans.clear();
    await database.replans.bulkPut(data.replans);
    await database.weekPicks.clear();
    await database.weekPicks.bulkPut(data.weekPicks);
    await database.planPatches.clear();
    await database.planPatches.bulkPut(data.patches);
  });
}

export async function writeSettings(database: AtlasDB, settings: StoredSettingsInput): Promise<void> {
  await silently(database, [database.settings], async () => {
    await database.settings.put(settings);
  });
}

export async function writeDay(database: AtlasDB, log: DayLog | null, date: string): Promise<void> {
  await silently(database, [database.dayLogs], async () => {
    if (log) await database.dayLogs.put(log);
    else await database.dayLogs.delete(date);
  });
}

export async function writeReview(database: AtlasDB, review: Review): Promise<void> {
  await silently(database, [database.reviews], async () => {
    await database.reviews.put(review);
  });
}

/** Challenge events from GitHub, merged with this device's by id: an event is never lost. */
export async function writeBlogPost(database: AtlasDB, post: BlogPost): Promise<void> {
  await silently(database, [database.blogPosts], async () => {
    await database.blogPosts.put(post);
  });
}

/** A night from GitHub. */
export async function writeSleep(database: AtlasDB, night: SleepNight): Promise<void> {
  await silently(database, [database.sleep], async () => {
    await database.sleep.put(night);
  });
}

/** A day's quiz from GitHub. */
export async function writeQuiz(database: AtlasDB, quiz: QuizDay): Promise<void> {
  await silently(database, [database.quizzes], async () => {
    await database.quizzes.put(quiz);
  });
}

/** A roadmap of the person's own from GitHub; null when it was deleted there. */
export async function writeMemory(database: AtlasDB, memory: MemoryFile): Promise<void> {
  await silently(database, [database.memory], async () => {
    await database.memory.put(memory);
  });
}
export async function writeMap(database: AtlasDB, map: OwnMap | null, id: string): Promise<void> {
  await silently(database, [database.maps], async () => {
    if (map) await database.maps.put(map);
    else await database.maps.delete(id);
  });
}

/** A portfolio project's progress from GitHub. */
export async function writePortfolio(database: AtlasDB, state: PortfolioState): Promise<void> {
  await silently(database, [database.portfolio], async () => {
    await database.portfolio.put(state);
  });
}

export async function writeChallenges(database: AtlasDB, events: ChallengeEvent[]): Promise<void> {
  await silently(database, [database.challenges], async () => {
    await database.challenges.bulkPut(events);
  });
}
