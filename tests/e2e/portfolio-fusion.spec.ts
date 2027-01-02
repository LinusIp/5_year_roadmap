import { expect, test } from '@playwright/test';
import { open } from './helpers.ts';

/** The Fusion path: five undated study steps, each linked to its Library items, at #/portfolio/fusion. */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('#/portfolio/fusion lists the five steps, and a step links its Library items', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-02T09:00:00+05:00') });
  await open(page, './#/portfolio/fusion');
  await expect(page.locator('[data-portfolio-card]')).toHaveCount(5);
  await expect(page.getByText('0 of 21 milestones · 0 building')).toBeVisible();
  // Six sets are wider than a phone: the strip scrolls so that the selected one is in view.
  const chosen = page.getByRole('radiogroup', { name: 'Portfolio set' }).getByRole('radio', { name: 'Fusion path' });
  await expect(chosen).toHaveAttribute('aria-checked', 'true');
  const box = (await chosen.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await open(page, './#/portfolio/fus-plasma');
  await expect(page.getByRole('link', { name: 'Back to Fusion path' })).toBeVisible();
  await expect(page.getByText('Introduction to Plasma Physics and Controlled Fusion').first()).toBeVisible();
});
