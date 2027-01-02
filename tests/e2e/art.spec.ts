import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { DEMO_TIME, demoBackupText } from '../../scripts/lib/demo.ts';
import { FIRST_DAY, open, writesSettled } from './helpers.ts';

/**
 * ATLAS-ART, through the real UI: Today's header sits on its picture and goes back to a plain row when the
 * illustrations are off; nothing laid over the art fails contrast; the panel reserves its space so nothing shifts;
 * the phases, the map, the empty states and the paths show theirs.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block' });

/** The daily scene (ATLAS-DAILY-SCENES) takes the header first; off, the illustration's slot shows again. */
async function sceneOff(page: Page): Promise<void> {
  await open(page, './#/settings?section=appearance');
  await page.getByRole('switch', { name: 'Daily photo' }).click();
  await writesSettled(page);
}

test('Today shows the art panel with the header on it, and hides it when the setting is off', async ({ page }) => {
  await page.clock.install({ time: new Date(FIRST_DAY) }); // 09:00: the morning
  await sceneOff(page);
  await open(page, './');
  const panel = page.locator('[data-art-slot]').first();
  await expect(panel).toHaveAttribute('data-art-slot', 'today-morning');
  await expect(panel).toHaveAttribute('data-art', 'placeholder');
  // The greeting and the date lie over the picture (DESIGN.md); the hours are at the foot of the Now card.
  await expect(page.getByText('Good morning')).toBeVisible();
  await expect(page.getByRole('button', { name: /pick a date/ })).toBeVisible();
  await expect(page.getByRole('region', { name: "Today's hours" })).toHaveCount(1);

  await open(page, './#/settings?section=layout');
  await page.getByRole('switch', { name: 'Illustrations' }).click();
  await writesSettled(page);
  await open(page, './');
  await expect(page.locator('[data-art-slot]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: "Today's hours" })).toBeVisible();
  await expect(page.getByRole('button', { name: /pick a date/ })).toBeVisible();
});

test('the header follows the hour, the season or the track as Settings says', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-09-21T19:30:00+05:00') });
  await sceneOff(page);
  await open(page, './');
  await expect(page.locator('[data-art-slot]').first()).toHaveAttribute('data-art-slot', 'today-evening');
  await open(page, './#/settings?section=layout');
  await page.getByRole('radio', { name: 'The season' }).click();
  await writesSettled(page);
  await open(page, './');
  await expect(page.locator('[data-art-slot]').first()).toHaveAttribute('data-art-slot', 'season-autumn');
  await open(page, './#/settings?section=layout');
  await page.getByRole('radio', { name: 'The track' }).click();
  await writesSettled(page);
  await open(page, './');
  // 19:30 is Coding lessons, the languages track.
  await expect(page.locator('[data-art-slot]').first()).toHaveAttribute('data-art-slot', 'track-languages');
});

for (const theme of ['light', 'dark'] as const) {
  test('no text over the art fails contrast, ' + theme + ' theme', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date(DEMO_TIME));
    await open(page, './#/settings?section=backup');
    await page.getByLabel('Backup file to import').setInputFiles({ name: 'atlas-backup-demo.json', mimeType: 'application/json', buffer: Buffer.from(demoBackupText(theme)) });
    await page.getByRole('button', { name: 'Replace', exact: true }).click();
    await expect(page.getByText(/Restored \d+ records/)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await sceneOff(page);
    await open(page, './');
    await expect(page.locator('[data-art-slot]').first()).toBeVisible();
    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations).toEqual([]);
    await open(page, './#/plan');
    await expect(page.locator('[data-art-slot^="phase-"]').first()).toBeVisible();
    const plan = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(plan.violations).toEqual([]);
  });
}

test('the panel reserves its space: nothing shifts while Today loads', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { hadRecentInput?: boolean; value: number })[]) {
        if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.clock.install({ time: new Date(FIRST_DAY) });
  await sceneOff(page);
  await open(page, './');
  await expect(page.locator('[data-art-slot]').first()).toBeVisible();
  await page.waitForTimeout(800);
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls).toBeLessThan(0.05);
  // The band's box is set by the layout, not by the picture: 150 px tall, or a little more when the date wraps.
  const box = await page.locator('[data-art-slot]').first().boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(149);
  expect(box!.height).toBeLessThanOrEqual(190);
});

test('the phases, the map, an empty search and a path show their art', async ({ page }) => {
  await page.clock.install({ time: new Date(FIRST_DAY) });
  await sceneOff(page);
  await open(page, './#/plan');
  await expect(page.locator('[data-art-slot="phase-y1-foundations"]').first()).toBeVisible();
  await page.getByRole('button', { name: /^Foundations II/ }).click();
  await expect(page.locator('[data-art-slot="phase-y1-foundations"]')).toHaveCount(2);
  await page.getByRole('button', { name: /^Building/ }).click();
  await expect(page.locator('[data-art-slot="phase-y2-building"]')).toBeVisible();

  // The map draws no picture at all: the route reads better on the paper (pull request #46).
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, './#/plan/map');
  await expect(page.locator('[data-art-slot], [data-scene-panel]')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, './#/library?type=book');
  await page.getByRole('searchbox').first().fill('zzzz-nothing-here');
  await expect(page.locator('[data-art-slot="empty-state"]')).toBeVisible();

  await open(page, './#/library?path=ai');
  await expect(page.locator('[data-art-slot="path-ai"]')).toBeVisible();
  await expect(page.locator('[data-art-slot="path-ai"]')).toHaveAttribute('aria-hidden', 'true');
});
