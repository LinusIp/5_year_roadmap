import { expect, test } from '@playwright/test';
import { FIRST_DAY, open, writesSettled } from './helpers.ts';

/**
 * What the design audits found (the UI and UX pass): a focused field shows its ring, the keyboard's focus never hides
 * behind the tab bar, a form says what is missing at the field it is missing from and keeps what was typed, a reset and
 * a delete can be undone, notices never cover a screen's main button, and back from a page opened from More is More.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(FIRST_DAY) });
});

const ring = (el: Element): string => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).outlineWidth;

test('a focused text field shows its ring', async ({ page }) => {
  await open(page, './#/library');
  const search = page.getByRole('searchbox', { name: 'Search the library' });
  await search.focus();
  expect(await search.evaluate(ring)).toBe('solid 2px');
  await open(page, './#/account');
  const email = page.getByLabel('Email', { exact: true });
  await email.focus();
  expect(await email.evaluate(ring)).toBe('solid 2px');
  // A wrong address is said at the field, which takes the focus.
  await email.fill('nope');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toBeFocused();
});

test('tabbing down a page keeps what has the focus above the tab bar', async ({ page }) => {
  for (const url of ['./#/plan', './#/settings?section=theme', './#/more']) {
    await open(page, url);
    const hidden: string[] = [];
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const check = () => page.evaluate(() => {
        const el = document.activeElement;
        const bar = document.querySelector('.tab-bar')!;
        if (!el || el === document.body || bar.contains(el)) return null;
        const r = el.getBoundingClientRect();
        return r.height < 500 && r.bottom > bar.getBoundingClientRect().top + 1 ? (el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 40) : null;
      });
      // A page still loading may move under the focus for a moment: only what stays hidden counts.
      if ((await check()) !== null) await page.waitForTimeout(250);
      const under = await check();
      if (under !== null) hidden.push(under);
    }
    expect(hidden, url).toEqual([]);
  }
});

test('Add a resource marks the field that is missing, and keeps the draft when the sheet closes', async ({ page }) => {
  await open(page, './#/library');
  await page.getByRole('button', { name: 'Add a resource' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a resource' });
  await sheet.getByRole('button', { name: 'Add to the library' }).click();
  const title = sheet.getByLabel('Title', { exact: true });
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toBeFocused();
  await expect(sheet.getByText('Give it a title.')).toBeInViewport();
  await title.fill('My course');
  await expect(sheet.getByText('Give it a title.')).toHaveCount(0);
  await sheet.getByLabel('Estimated hours').fill('10');
  await sheet.getByRole('button', { name: /^Tracks/ }).click();
  const tracks = page.getByRole('dialog', { name: 'Tracks' });
  await tracks.getByRole('checkbox', { name: 'Software engineering' }).click();
  await tracks.getByRole('button', { name: 'Close' }).click();
  // No field to sit under: the tracks' own error stands above the button.
  await sheet.getByRole('button', { name: 'Add to the library' }).click();
  await expect(sheet.getByText('Pick at least one track.')).toBeInViewport();
  await page.mouse.click(195, 10);
  await expect(sheet).toBeHidden();
  await page.getByRole('button', { name: 'Add a resource' }).click();
  await expect(title).toHaveValue('My course');
  await sheet.getByRole('button', { name: 'Clear the form' }).click();
  await expect(title).toHaveValue('');
});

test('a reset in Settings can be undone', async ({ page }) => {
  await open(page, './#/settings?section=theme');
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await writesSettled(page);
  await page.locator('section#theme').getByRole('button', { name: 'Reset to default' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a deleted day template comes back with Undo', async ({ page }) => {
  await open(page, './#/settings?section=schedule');
  await page.getByRole('button', { name: /^Add a template/ }).click();
  const sheet = page.getByRole('dialog', { name: 'My day' });
  await sheet.getByRole('button', { name: 'Delete template' }).click();
  await expect(page.getByRole('button', { name: /^My day/ })).toHaveCount(0);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /^My day/ })).toBeVisible();
});

test('logged time: the error is at the right field, and a removed entry comes back with Undo', async ({ page }) => {
  await open(page, './#/calendar?view=day');
  await page.getByRole('button', { name: /^GameDevHQ ?, \d/ }).click();
  await page.getByRole('dialog', { name: 'GameDevHQ' }).getByRole('button', { name: /^Edit logged time/ }).click();
  const logged = page.getByRole('dialog', { name: /^Logged on / });
  await logged.getByRole('button', { name: 'Add logged time' }).click();
  const form = page.getByRole('dialog', { name: 'Log time' });
  await form.getByLabel('Minutes', { exact: true }).fill('45');
  await form.getByRole('button', { name: 'Log time', exact: true }).click();
  const what = form.getByLabel('What did you do?');
  await expect(what).toBeFocused();
  await expect(what).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByLabel('Minutes', { exact: true })).not.toHaveAttribute('aria-invalid', 'true');
  await what.fill('Read the brief');
  await form.getByRole('button', { name: 'Log time', exact: true }).click();
  await logged.getByRole('button', { name: /^Remove 45 m/ }).click();
  await expect(logged.getByText('Nothing logged.')).toBeVisible();
  await logged.getByRole('button', { name: 'Undo' }).click();
  await expect(logged.getByRole('button', { name: /^Remove 45 m/ })).toBeVisible();
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  test('the install notice sits above the main button, not over it', async ({ page }) => {
    await open(page, './#/calendar');
    await page.clock.fastForward(9_000);
    await expect(page.getByText('Install Atlas on your phone.')).toBeVisible();
    const button = page.getByRole('button', { name: 'Add time', exact: true });
    expect(
      await button.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    ).toBe(true);
  });
});

test('back from a page opened from More is More, and from its usual place otherwise', async ({ page }) => {
  await open(page, './#/more');
  await page.getByRole('link', { name: /^Roadmaps/ }).click();
  await page.getByRole('link', { name: 'Back to More' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'More' })).toBeVisible();
  await page.getByRole('link', { name: /^Charts/ }).click();
  await expect(page.getByRole('link', { name: 'Back to More' })).toBeVisible();
  await open(page, './#/library');
  await open(page, './#/maps');
  await expect(page.getByRole('link', { name: 'Back to the Library' })).toBeVisible();
});

test('Clear filters also takes off a quick filter inside a shelf, and an unknown shelf opens the Library', async ({ page }) => {
  await open(page, './#/library?pick=certificates&type=course&q=zzzq');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/pick=/);
  await open(page, './#/library?type=video');
  await expect(page.getByRole('searchbox', { name: 'Search the library' })).toBeVisible();
});
