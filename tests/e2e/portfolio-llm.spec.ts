import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { open } from './helpers.ts';

/**
 * The portfolio's fourth set: the LLM path, fourteen projects from autograd to GPU kernels and an agent on your own
 * engine, in order but undated. #/portfolio/llm deep-links, its seven phases show in order, a project page opens with
 * its tech doc, Plan has a row for it, and its projects stay out of Plan › Projects, the Library's shelf and Internships.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const DECEMBER = new Date('2026-12-14T10:30:00+05:00');
const cards = (page: import('@playwright/test').Page) => page.locator('[data-portfolio-card]');

test('#/portfolio/llm lists 14 projects in seven phases, with no path and no timeline', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio/llm');
  await expect(page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio', { name: 'LLM path' })).toHaveAttribute('aria-checked', 'true');
  await expect(cards(page)).toHaveCount(14);
  await expect(page.getByText('0 of 61 milestones · 0 building')).toBeVisible();
  await expect(page.locator('[data-catalogue-line]')).toHaveText('14 projects · 555 h in the catalogue');
  await expect(page.getByRole('heading', { name: /^Timeline/ })).toHaveCount(0);
  await expect(page.locator('[data-portfolio-spec]')).toHaveCount(7);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('a project page opens with its tech doc', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio/llmp-serving');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('serving');
  await expect(page.getByText('Serving engine: continuous batching, paged KV cache, OpenAI API')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to LLM path' })).toBeVisible();
  await open(page, './#/portfolio/llmp-serving?tab=doc');
  await expect(page.getByRole('heading', { name: 'How it works' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Diagram of / })).toBeVisible();
});

test('Plan has an LLM path row, and the 14 projects stay out of the other project lists', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/plan');
  await expect(page.getByRole('link', { name: /^Portfolio · LLM path 14 electives · none started/ })).toBeVisible();
  for (const path of ['./#/plan?view=projects', './#/internships?tab=projects', './#/library?type=project']) {
    await open(page, path);
    await expect(page.locator('main')).toBeVisible();
    // Short titles such as "Speculative decoding" also occur inside plan projects' titles, so check links, not text.
    await expect(page.locator('main a[href*="#/portfolio/llmp-"]'), path).toHaveCount(0);
  }
});
