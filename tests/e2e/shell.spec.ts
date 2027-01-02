import { expect, test } from '@playwright/test';
import { FIRST_DAY, open, reload, setTheme } from './helpers.ts';

test.use({ timezoneId: 'Asia/Tashkent' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(FIRST_DAY) });
});

test.describe('app shell', () => {
  test('opens light, navigates by hash, and keeps the theme across reloads', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await open(page, './');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plan' }).click();
    await expect(page).toHaveURL(/#\/plan$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
    await expect(page).toHaveTitle(/Plan/);
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plan' })).toHaveAttribute('aria-current', 'page');

    await setTheme(page, 'dark');
    await open(page, './');
    await reload(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    expect(pageErrors).toEqual([]);
  });

  test('unknown routes say so instead of rendering a blank page', async ({ page }) => {
    await open(page, './#/nowhere');
    await expect(page.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to Today', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Monday 21 September' })).toBeVisible();
  });

  test('Settings is under More', async ({ page }) => {
    await open(page, './');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'More' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
    await page.getByRole('link', { name: /^Settings/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to More' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
  });

  test('Settings is a list of short pages: each opens from its row, and its back button returns to the list', async ({ page }) => {
    await open(page, './#/settings');
    for (const title of ['Account and sync', 'Schedule', 'Blocks and projects', 'Appearance', 'Today screen', 'Tabs and Plan', 'Streak, sleep and log', 'Backup and about']) {
      await page.getByRole('main').getByRole('link', { name: new RegExp('^' + title) }).click();
      await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
      await expect(page.locator('main section[id]').first()).toBeVisible();
      await page.getByRole('link', { name: 'Back to Settings' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Settings', exact: true })).toBeVisible();
    }
  });

  test('a link to a section opens its page with that section in view', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const section of ['account', 'sync', 'schedule', 'blocks', 'projects', 'appearance', 'theme', 'layout', 'tabs', 'plan', 'streak', 'sleep', 'blog', 'backup', 'about', 'keyboard', 'quality']) {
      await open(page, './#/settings?section=' + section);
      await expect(page.locator('section#' + section).getByRole('heading').first()).toBeInViewport();
    }
    // A link to the first section, from further down the same page, goes back to the top.
    await page.evaluate(() => (location.hash = '#/settings?section=backup'));
    await expect(page.getByRole('heading', { level: 1, name: 'Backup and about' })).toBeInViewport();
    // The GitHub calendar's "Settings" links say github: that is Sync.
    await open(page, './#/settings?section=github');
    await expect(page.locator('section#sync').getByRole('heading').first()).toBeInViewport();
  });

  test('Settings names the build this device runs and checks the site for a newer one', async ({ page }) => {
    // The first visit installs the offline copy; a reload is the first page it serves, so the version is known.
    await open(page, './');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await reload(page);
    await open(page, './#/settings?section=about');
    const about = page.locator('section#about');
    await expect(about.getByRole('heading', { name: 'Atlas on this device' })).toBeVisible();
    await expect(about.getByText(/^[0-9a-f]{12}$/)).toBeVisible();
    await about.getByRole('button', { name: /^Check for updates/ }).click();
    await expect(about.getByText('This is the latest version')).toBeVisible();
    await expect(page.getByRole('button', { name: /A new version of Atlas is ready/ })).toHaveCount(0);
    // The reset drops the worker and loads the page afresh: no version until the next install has taken over.
    await about.getByRole('button', { name: 'Reset offline copy' }).click();
    await expect(page).toHaveURL(/\?reset=\d+#\/settings/);
    await expect(page.locator('section#about').getByText('Not kept offline yet')).toBeVisible();
  });

  test('addresses from before the redesign still land in the right place', async ({ page }) => {
    await open(page, './#/roadmap');
    await expect(page).toHaveURL(/#\/plan$/);
    await open(page, './#/projects');
    await expect(page).toHaveURL(/#\/plan\?view=projects$/);
    await open(page, './#/certs?subject=python');
    await expect(page).toHaveURL(/#\/plan\?view=credentials&subject=python$/);
    await open(page, './#/projects/w-c-ring-buffer');
    await expect(page.getByRole('dialog', { name: /ring buffer/i })).toBeVisible();
  });
});
