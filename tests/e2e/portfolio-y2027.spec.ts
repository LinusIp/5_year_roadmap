import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { open } from './helpers.ts';

/**
 * The portfolio's fifth set: 2027 Capstones, twelve projects, one per month of 2027, on a dated path.
 * #/portfolio/y2027 deep-links, the switcher fits five labels at 390 px, a project page opens with its tech doc and
 * diagram, and the projects stay out of the other project lists.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const DECEMBER = new Date('2026-12-30T02:00:00+05:00');
const cards = (page: import('@playwright/test').Page) => page.locator('[data-portfolio-card]');

test('#/portfolio/y2027 lists the twelve monthly capstones, and the five-set switcher fits at 390 px', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio/y2027');
  const radios = page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio');
  await expect(radios).toHaveCount(5);
  await expect(page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio', { name: '2027 Capstones' })).toHaveAttribute('aria-checked', 'true');
  const clipped = await radios.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
  expect(clipped).toEqual([]);
  await expect(cards(page)).toHaveCount(12);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('a capstone page opens with its tech doc and diagram', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  await open(page, './#/portfolio/y27-inference');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('inference');
  await expect(page.getByRole('link', { name: 'Back to 2027 Capstones' })).toBeVisible();
  await open(page, './#/portfolio/y27-inference?tab=doc');
  await expect(page.getByRole('heading', { name: 'How it works' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Diagram of / })).toBeVisible();
});

test('the capstones stay out of Plan › Projects, the Library shelf and Internships', async ({ page }) => {
  await page.clock.install({ time: DECEMBER });
  for (const path of ['./#/plan?view=projects', './#/internships?tab=projects', './#/library?type=project']) {
    await open(page, path);
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('main a[href*="#/portfolio/y27-"]'), path).toHaveCount(0);
  }
});
