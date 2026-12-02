import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { open } from './helpers.ts';

/**
 * The portfolio's second set (ATLAS-SWE): SWE 2027–28, forty projects in twenty areas behind the set switcher, eleven
 * of them a dated path and the rest electives. The switcher and #/portfolio/swe, the Path · All and level filters,
 * project pages of both sets, no Claude link or Roles tile on an SWE page, and the fifty projects kept apart from the
 * plan's, the Library's and the Internships screen's.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const DECEMBER = new Date('2026-12-02T10:30:00+05:00');
const read = (file: string): { projects: { id: string; title: string; core: boolean; level: number; spec: string }[] } => JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'data', 'portfolio', file), 'utf8'));
const SWE = read('swe/projects.json').projects;
const NVIDIA = read('projects.json').projects;

const section = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Section' }).getByRole('radio', { name });
const setRadio = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio', { name });
const cards = (page: Page) => page.locator('[data-portfolio-card]');

test('the switcher moves between the sets, and #/portfolio/swe deep-links to the catalogue grouped by area', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio');
  await expect(setRadio(page, 'NVIDIA 2027')).toHaveAttribute('aria-checked', 'true');
  await expect(cards(page)).toHaveCount(10);
  await setRadio(page, 'SWE 2027–28').click();
  await expect(page).toHaveURL(/#\/portfolio\/swe$/);
  await expect(setRadio(page, 'SWE 2027–28')).toHaveAttribute('aria-checked', 'true');
  await expect(cards(page)).toHaveCount(40);
  await expect(page.getByText('0 of 55 path milestones · 0 building')).toBeVisible();
  await expect(page.locator('[data-catalogue-line]')).toHaveText('40 projects · 4,530 h in the catalogue');
  // The timeline holds the path alone; the diamonds are the two reviews.
  await expect(page.getByRole('heading', { name: 'Timeline · Dec 2026 – Dec 2028' })).toBeVisible();
  await expect(page.locator('[data-event-diamond]')).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^kernel, / })).toHaveCount(0);
  // Areas in the file's order, Backend first and Developer tools last, each with its cards in number order.
  const areas = page.locator('[data-portfolio-spec]');
  await expect(areas).toHaveCount(20);
  await expect(areas.first().getByRole('heading', { level: 2 })).toHaveText('Backend');
  await expect(areas.last().getByRole('heading', { level: 2 })).toHaveText('Developer tools');
  expect(await areas.first().locator('[data-portfolio-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-portfolio-card')))).toEqual(['bookit', 'ledger', 'gateway']);
  // A path card shows its level, the badge and its window; an elective says so.
  const bookit = page.locator('[data-portfolio-card="bookit"]');
  await expect(bookit).toContainText('L1 · Foundation');
  await expect(bookit).toContainText('On the path');
  await expect(bookit).toContainText('Dec 2026 – Jan 2027');
  await expect(bookit.getByRole('button', { name: /^Status of bookit: Next/ })).toBeVisible();
  const gateway = page.locator('[data-portfolio-card="gateway"]');
  await expect(gateway).toContainText('L3 · Advanced');
  await expect(gateway).toContainText('Elective');
  await expect(gateway).not.toContainText('On the path');
  await expect(gateway.getByRole('button', { name: /^Status of gateway: Later/ })).toBeVisible();
  await setRadio(page, 'NVIDIA 2027').click();
  await expect(page).toHaveURL(/#\/portfolio$/);
  await expect(cards(page)).toHaveCount(10);
});

test('Path and All, and the level chips, change the cards shown', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio/swe');
  const show = page.getByRole('group', { name: 'Show' });
  await expect(show.getByRole('button', { name: /^All 40$/ })).toHaveAttribute('aria-pressed', 'true');
  await show.getByRole('button', { name: /^Path 11$/ }).click();
  await expect(cards(page)).toHaveCount(11);
  expect((await cards(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-portfolio-card')))).sort()).toEqual(SWE.filter((p) => p.core).map((p) => p.id).sort());
  await show.getByRole('button', { name: 'L3 · Advanced' }).click();
  await expect(cards(page)).toHaveCount(SWE.filter((p) => p.core && p.level === 3).length);
  await show.getByRole('button', { name: /^All / }).click();
  await expect(cards(page)).toHaveCount(SWE.filter((p) => p.level === 3).length);
  await show.getByRole('button', { name: 'L3 · Advanced' }).click();
  await show.getByRole('button', { name: 'L1 · Foundation' }).click();
  await expect(cards(page)).toHaveCount(SWE.filter((p) => p.level === 1).length);
  await show.getByRole('button', { name: 'L1 · Foundation' }).click();
  await expect(cards(page)).toHaveCount(40);
});

test('g1-gpu, matchbook and the elective kernel render with their tech docs and diagrams; an SWE page has no Claude link and no Roles tile', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  for (const [id, back] of [['g1-gpu', 'Back to NVIDIA 2027'], ['matchbook', 'Back to SWE 2027–28'], ['kernel', 'Back to SWE 2027–28']] as const) {
    await open(page, './#/portfolio/' + id + '?tab=doc');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(id);
    await expect(page.getByRole('heading', { name: 'How it works' }), id).toBeVisible();
    await expect(page.getByRole('img', { name: /^Diagram of / }), id).toBeVisible();
    await expect(page.getByRole('link', { name: back })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Full tech doc in Claude/ }), id).toHaveCount(id === 'g1-gpu' ? 1 : 0);
  }
  await open(page, './#/portfolio/matchbook');
  await expect(page.locator('[data-project-area]')).toHaveText('High-speed systems · Level 3 · Advanced');
  await expect(page.getByText(/· On the path$/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Roles' })).toHaveCount(0);
  await open(page, './#/portfolio/kernel');
  await expect(page.getByText(/^Elective · \d+ weeks · \d+ h$/)).toBeVisible();
  // An elective can still be picked up.
  await page.getByRole('button', { name: /^Status of kernel: Later/ }).first().click();
  await expect(page.getByRole('button', { name: /^Status of kernel: Next/ }).first()).toBeVisible();
  // Its ship checklist is the set's own six rules.
  await section(page, 'Ship').click();
  await expect(page.getByText('0 of 6 shipped')).toBeVisible();
  // The back link returns to the set.
  await page.getByRole('link', { name: 'Back to SWE 2027–28' }).click();
  await expect(page).toHaveURL(/#\/portfolio\/swe$/);
});

test('Plan has a row per set, and the fifty portfolio projects stay out of Plan › Projects, the Library’s Projects shelf and Internships', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/plan');
  await expect(page.getByRole('link', { name: /^Portfolio · NVIDIA 2027 10 projects · / })).toBeVisible();
  const swe = page.getByRole('link', { name: /^Portfolio · SWE 2027–28 40 projects · next: bookit/ });
  await expect(swe).toBeVisible();
  await swe.click();
  await expect(page).toHaveURL(/#\/portfolio\/swe$/);
  const titles = [...NVIDIA, ...SWE].map((p) => p.title);
  expect(titles).toHaveLength(50);
  for (const path of ['./#/plan?view=projects', './#/internships?tab=projects', './#/library?type=project']) {
    await open(page, path);
    const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    for (const t of titles) expect(text, path + ': ' + t).not.toContain(t);
  }
  // Search finds an SWE project, labelled with its set and area.
  await open(page, './#/library?q=matching engine');
  await expect(page.getByRole('link', { name: /^matchbook: a low-latency matching engine Portfolio · SWE 2027–28 · High-speed systems/ })).toBeVisible();
});

test('the SWE screens fit 360 px without overflow, keep 44 px targets and pass axe', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ['./#/portfolio/swe', './#/portfolio/swe?show=path', './#/portfolio/matchbook', './#/portfolio/kernel?tab=doc']) {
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
