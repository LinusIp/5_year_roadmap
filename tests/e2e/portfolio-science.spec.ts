import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { open } from './helpers.ts';

/**
 * The portfolio's third set (ATLAS-SCIENCE): Science 2027–28, seventeen electives where software meets other fields,
 * with no path. Four sets (with the LLM path) behind the switcher (first words at 390 px, the full titles their names), #/portfolio/science,
 * no Path chip and no "path milestones", the level chips, the direction chips, two project pages with their tech docs
 * and diagrams, and all 67 portfolio projects kept apart from the plan's, the Library's and the Internships screen's.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const DECEMBER = new Date('2026-12-11T10:30:00+05:00');
const read = (file: string): { projects: { id: string; title: string; level: number; areas: string[] }[] } => JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'data', 'portfolio', file), 'utf8'));
const SCIENCE = read('science/projects.json').projects;
const SWE = read('swe/projects.json').projects;
const NVIDIA = read('projects.json').projects;

const setRadio = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio', { name });
const cards = (page: Page) => page.locator('[data-portfolio-card]');

test('the switcher shows six sets with short labels at 390 px, and #/portfolio/science deep-links', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio');
  const radios = page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio');
  await expect(radios).toHaveCount(6);
  // Each shows its title's first word, and keeps the full title as its name.
  await expect(radios).toHaveText(['NVIDIA', 'SWE', 'Science', 'LLM', '2027', 'Fusion']);
  await setRadio(page, 'Science 2027–28').click();
  await expect(page).toHaveURL(/#\/portfolio\/science$/);
  await expect(setRadio(page, 'Science 2027–28')).toHaveAttribute('aria-checked', 'true');
  await expect(cards(page)).toHaveCount(17);

  await open(page, './#/portfolio/science');
  await expect(cards(page)).toHaveCount(17);
  // No path: every project counts, and nothing says "path".
  await expect(page.getByText('0 of 79 milestones · 0 building')).toBeVisible();
  await expect(page.getByText(/path milestones/)).toHaveCount(0);
  await expect(page.locator('[data-catalogue-line]')).toHaveText('17 projects · 1,750 h in the catalogue');
  // No timeline: nothing is dated.
  await expect(page.getByRole('heading', { name: /^Timeline/ })).toHaveCount(0);
  // Nine areas in the file's order; each card carries its direction.
  await expect(page.locator('[data-portfolio-spec]')).toHaveCount(9);
  await expect(page.locator('[data-portfolio-card="medseg"] [data-direction]')).toHaveText('CS → Medicine');
  await expect(page.locator('[data-portfolio-card="spiking"] [data-direction]')).toHaveText('Neuroscience ↔ CS');
  await expect(page.locator('[data-portfolio-card="medseg"]')).toContainText('Elective');
});

test('no Path chip; the level chips filter the cards', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio/science');
  const show = page.getByRole('group', { name: 'Show' });
  await expect(show.getByRole('button', { name: /^Path/ })).toHaveCount(0);
  await expect(show.getByRole('button', { name: /^All 17$/ })).toHaveAttribute('aria-pressed', 'true');
  for (const [level, label] of [[1, 'L1 · Foundation'], [2, 'L2 · Core'], [3, 'L3 · Advanced']] as const) {
    await show.getByRole('button', { name: label }).click();
    await expect(cards(page), label).toHaveCount(SCIENCE.filter((p) => p.level === level).length);
    await show.getByRole('button', { name: label }).click();
  }
  await expect(cards(page)).toHaveCount(17);
  // A stale show=path shows everything rather than nothing.
  await open(page, './#/portfolio/science?show=path');
  await expect(cards(page)).toHaveCount(17);
});

test('mdgpu and medseg render their Overview, tech doc and diagram', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  for (const id of ['mdgpu', 'medseg']) {
    await open(page, './#/portfolio/' + id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(id);
    await expect(page.locator('[data-direction]').first(), id).toHaveText(SCIENCE.find((p) => p.id === id)!.areas[0]!);
    await expect(page.getByRole('link', { name: 'Back to Science 2027–28' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Full tech doc in Claude/ }), id).toHaveCount(0);
    await open(page, './#/portfolio/' + id + '?tab=doc');
    await expect(page.getByRole('heading', { name: 'How it works' }), id).toBeVisible();
    await expect(page.getByRole('img', { name: /^Diagram of / }), id).toBeVisible();
  }
});

test('Plan has a Science row; the 67 portfolio projects stay out of Plan › Projects, the Library’s Projects shelf and Internships', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/plan');
  const row = page.getByRole('link', { name: /^Portfolio · Science 2027–28 17 electives · none started/ });
  await expect(row).toBeVisible();
  await expect(page.getByText(/17 electives · all done/)).toHaveCount(0);
  const titles = [...NVIDIA, ...SWE, ...SCIENCE].map((p) => p.title);
  expect(titles).toHaveLength(67);
  for (const path of ['./#/plan?view=projects', './#/internships?tab=projects', './#/library?type=project']) {
    await open(page, path);
    const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    for (const t of titles) expect(text, path + ': ' + t).not.toContain(t);
  }
  // Search finds a Science project, labelled with its set and area.
  await open(page, './#/library?q=molecular dynamics');
  await expect(page.getByRole('link', { name: /Portfolio · Science 2027–28 · Chemistry/ }).first()).toBeVisible();
});

test('the Science screens fit 360 px without overflow, keep 44 px targets and pass axe', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ['./#/portfolio/science', './#/portfolio/mdgpu', './#/portfolio/medseg?tab=doc']) {
    await open(page, path);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main button, main a[href], main [role="checkbox"], main [role="radio"]')]
        .filter((el) => el.offsetParent !== null && !el.closest('[aria-hidden="true"]'))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && (r.height < 43.5 || r.width < 43.5))
        .filter(({ el }) => !el.closest('p, li.prose') || el.tagName !== 'A')
        .map(({ el, r }) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)),
    );
    expect(small, path).toEqual([]);
    const axe = await new AxeBuilder({ page }).include('main').analyze();
    expect(axe.violations.map((v) => v.id + ': ' + v.nodes.length), path).toEqual([]);
  }
});
