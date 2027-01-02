import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { FIRST_DAY, laterRow, nowCard, open, reload, writesSettled } from './helpers.ts';

/**
 * The flexibility brief, through the real UI: the day's schedule, plan editing, pace and layout. The clock is
 * pinned to the first day of the plan (a Monday), in the user's zone.
 */
test.use({ timezoneId: 'Asia/Tashkent' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(FIRST_DAY) });
});

async function changeToday(page: Page) {
  await page.getByRole('button', { name: 'Change today' }).click();
  return page.getByRole('dialog', { name: 'Change today' });
}

test('changing today to a University day changes the targets', async ({ page }) => {
  await open(page, './');
  await expect(page.getByText('Planned today: 10 h.')).toBeVisible();

  const sheet = await changeToday(page);
  await sheet.getByRole('button', { name: /^Template/ }).click();
  await page.getByRole('dialog', { name: 'Template for today' }).getByRole('button', { name: /^University day/ }).click();
  await expect(sheet.getByText('Blocks · 3 h')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();

  await expect(page.getByText('Planned today: 3 h, University day.')).toBeVisible();
  await expect(nowCard(page).getByText('0 m of 1 h · GameDevHQ Unity course')).toBeVisible();
  // A University day has four blocks: Hugging Face (H) and Projects (D) are not part of it.
  await expect(page.getByText('0 of 4 done')).toBeVisible();
  await expect(laterRow(page, /^Hugging Face/)).toHaveCount(0);
  await expect(laterRow(page, /Weekly build/)).toHaveCount(0);

  await reload(page);
  await expect(page.getByText('Planned today: 3 h, University day.')).toBeVisible();
  await page.screenshot({ path: 'test-results/flex-university-today.png', fullPage: true });
});

test('skips a block and moves another to tomorrow, for this day only', async ({ page }) => {
  await open(page, './');
  const sheet = await changeToday(page);

  await sheet.getByRole('button', { name: /^Math and physics Block E/ }).click();
  await sheet.getByRole('button', { name: 'Skip today' }).click();
  await expect(sheet.getByText('Skipped today')).toBeVisible();

  await sheet.getByRole('button', { name: /^LLMs from scratch Block C/ }).click();
  await sheet.getByRole('button', { name: 'Move to Tuesday' }).click();
  await expect(sheet.getByText('Moved to Tuesday')).toBeVisible();
  await page.screenshot({ path: 'test-results/flex-change-today-sheet.png' });
  await sheet.getByRole('button', { name: 'Close' }).click();

  await expect(page.getByText('Planned today: 6 h.')).toBeVisible();
  await expect(laterRow(page, /^Math and physics/)).toHaveCount(0);
  await expect(laterRow(page, /^LLMs from scratch/)).toHaveCount(0);

  // Tomorrow carries LLMs from scratch twice over.
  await writesSettled(page);
  await page.goto('./#/?date=2026-09-22');
  await expect(page.getByText(/of 12 h today/)).toBeVisible();
});

test('changes one block’s minutes and makes a rest day', async ({ page }) => {
  await open(page, './');
  const sheet = await changeToday(page);
  await sheet.getByRole('button', { name: /^GameDevHQ/ }).click();
  const minutes = sheet.getByRole('textbox', { name: /^Minutes for GameDevHQ today/ });
  await minutes.fill('30');
  await minutes.blur();
  await expect(sheet.getByText('Blocks · 8 h 30 m')).toBeVisible();

  await sheet.getByRole('switch', { name: /^Rest day/ }).click();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('A rest day.')).toBeVisible();
  await expect(page.getByText('0 m of 0 m today · rest day · no streak yet')).toBeVisible();

  // Undo the day's changes from the sheet.
  const again = await changeToday(page);
  await again.getByRole('button', { name: "Undo today's changes" }).click();
  await again.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Planned today: 10 h.')).toBeVisible();
});

test('an exam-week date range shifts the forecast', async ({ page }) => {
  // A verdict needs a week of window and three logged days (ATLAS-FORECAST-FIX): a week in, with GameDevHQ hours
  // on three past days, logged from Calendar's day view.
  await page.clock.setFixedTime(new Date('2026-09-28T09:00:00+05:00'));
  for (const date of ['2026-09-22', '2026-09-24', '2026-09-26']) {
    await open(page, './#/calendar?view=day&date=' + date);
    await page.getByRole('button', { name: /^GameDevHQ ?, \d/ }).click();
    await page.getByRole('dialog', { name: 'GameDevHQ' }).getByRole('button', { name: /^Edit logged time/ }).click();
    await page.getByRole('dialog', { name: /^Logged on / }).getByRole('button', { name: 'Add logged time' }).click();
    const sheet = page.getByRole('dialog', { name: 'Log time' });
    await sheet.getByRole('button', { name: 'Block A', exact: true }).click();
    await sheet.getByRole('textbox', { name: 'What did you do?' }).fill('GameDevHQ');
    await sheet.getByRole('textbox', { name: 'Minutes' }).fill('150');
    await sheet.getByRole('textbox', { name: 'Minutes' }).press('Enter');
    await writesSettled(page);
    // Whatever sheets are left open close on Escape, so the next day's view is not behind one.
    for (let i = 0; i < 3 && (await page.getByRole('dialog').count()) > 0; i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }

  await open(page, './#/plan');
  const gamedev = page.getByRole('button', { name: /^GameDevHQ \d+ weeks? behind 08:00–10:00/ });
  const before = Number(/(\d+) weeks? behind/.exec((await gamedev.textContent()) ?? '')?.[1]);
  expect(before).toBeGreaterThan(0);

  await open(page, './#/settings?section=schedule');
  const opener = page.getByRole('button', { name: /^Give a date or a range another template/ });
  const sheet = page.getByRole('dialog', { name: 'Give dates another template' });
  // Closing the sheet gives focus back to the row that opened it, and the next opening is a fresh form.
  await opener.click();
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Not kept');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('');
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Exam week');
  await sheet.getByRole('textbox', { name: 'First day' }).fill('2026-10-06');
  await sheet.getByRole('textbox', { name: 'Last day' }).fill('2026-10-19');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /^Exam week 6/ })).toBeVisible();

  await open(page, './#/plan');
  await expect(page.getByRole('button', { name: new RegExp('^GameDevHQ ' + (before + 2) + ' weeks behind 08:00–10:00') })).toBeVisible();
  await page.goto('./#/?date=2026-10-07');
  await expect(page.getByText(/^0 m of 1 h 30 m today · Exam week/)).toBeVisible();
});

test('adds, reorders, swaps, drops and restores a plan item, and undoes an edit', async ({ page }) => {
  // Add Nielsen and Chuang, not on the plan, to Block E of the first phase, from its sheet.
  await open(page, './#/library/nielsen-chuang');
  await page.getByRole('button', { name: /^Add to the plan/ }).click();
  const add = page.getByRole('dialog', { name: /^Add .* to the plan$/ });
  await add.getByRole('button', { name: /^Lane/ }).click();
  await page.getByRole('dialog', { name: 'Lane' }).getByRole('button', { name: /^Block E/ }).click();
  await add.getByRole('button', { name: 'Add to the plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Added .*(Quantum|Nielsen)/ })).toBeVisible();

  await open(page, './#/plan?lane=y1-p0.E');
  const sheet = page.getByRole('dialog', { name: /^Block E · Math/ });
  const items = sheet.getByRole('list').first().getByRole('listitem');
  // The row's short title since the tenth Atlas file (ATLAS-LIBRARY): "Nielsen & Chuang".
  await expect(items.last()).toContainText(/Quantum|Nielsen/);

  // Reorder with the arrows, then undo it from the toast.
  await sheet.getByRole('button', { name: 'Edit' }).click();
  const before = await items.allTextContents();
  await sheet.getByRole('button', { name: /^Move .*(Quantum|Nielsen).* up$/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /Moved .* up/ })).toBeVisible();
  await expect.poll(async () => (await items.allTextContents()).join('|')).not.toBe(before.join('|'));
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText(/^Undone: Moved/)).toBeVisible();
  await expect.poll(async () => (await items.allTextContents()).join('|')).toBe(before.join('|'));

  // In year 2, swap 6.041 for its named alternative, Stat 110.
  await open(page, './#/plan?lane=y2.E');
  const y2 = page.getByRole('dialog', { name: /^Block E · Math/ });
  await y2.getByRole('button', { name: 'Edit' }).click();
  await y2.getByRole('button', { name: /^Swap .*6\.041.* for another$/ }).click();
  const swap = page.getByRole('dialog', { name: /^Swap .* for$/ });
  await expect(swap.getByRole('list').getByRole('button').first()).toContainText(/Stat 110.*Alternative/);
  await swap.getByRole('button', { name: /Stat 110.*Alternative/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Swapped .* for .*Stat 110/ })).toBeVisible();
  await expect(y2).toContainText(/Stat 110/);

  // Drop the first item, then restore it from the Dropped group.
  const first = (await y2.getByRole('list').first().getByRole('listitem').first().textContent()) ?? '';
  await y2.getByRole('button', { name: /^Take .* off the plan$/ }).first().click();
  await expect(y2.getByRole('button', { name: /^Dropped · 1/ })).toBeVisible();
  await y2.getByRole('button', { name: /^Dropped · 1/ }).click();
  await y2.getByRole('button', { name: 'Restore' }).click();
  await expect(y2.getByRole('button', { name: /^Dropped/ })).toHaveCount(0);

  await reload(page);
  const again = page.getByRole('dialog', { name: /^Block E · Math/ });
  await expect(again.getByRole('list').first().getByRole('listitem').first()).toContainText(first);
  await expect(again).toContainText(/Stat 110/);
});

test('creates a resource of its own and a goal that shows on the Timeline', async ({ page }) => {
  await open(page, './#/library?type=course');
  await page.getByRole('button', { name: 'Add a resource' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a resource' });
  await sheet.getByRole('textbox', { name: 'Title' }).fill('My numerical methods notes');
  await sheet.getByRole('textbox', { name: 'Units' }).fill('Floating point\nRoot finding\nQuadrature');
  await sheet.getByRole('button', { name: 'Add to the library' }).click();
  await expect(page.getByRole('dialog', { name: 'My numerical methods notes' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'My numerical methods notes' }).getByRole('checkbox', { name: 'Root finding' })).toBeVisible();

  await open(page, './#/plan');
  await page.getByRole('button', { name: 'Edit plan' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit the plan' });
  await edit.getByRole('button', { name: /^Add a goal/ }).click();
  const goal = page.getByRole('dialog', { name: 'A goal' });
  await goal.getByRole('textbox', { name: 'Goal' }).fill('Finish linear algebra');
  await goal.getByRole('textbox', { name: 'By' }).fill('2027-12-31');
  await goal.getByRole('button', { name: /^What it depends on/ }).click();
  const picker = page.getByRole('dialog', { name: 'What it depends on' });
  await picker.getByRole('searchbox', { name: 'Search items and nodes' }).fill('18.06 Linear');
  // The whole Atlas Library adds the 2025 course repo beside OCW's course.
  await picker.getByRole('checkbox', { name: /^MIT 18\.06 Linear Algebra \(Gilbert Strang/ }).click();
  await picker.getByRole('button', { name: 'Close' }).click();
  await goal.getByRole('button', { name: 'Save' }).click();
  await edit.getByRole('button', { name: 'Close' }).click();

  await expect(page.getByRole('button', { name: /^Finish linear algebra By 31 December 2027.*On track/ })).toBeVisible();
  await reload(page);
  await expect(page.getByRole('button', { name: /^Finish linear algebra/ })).toBeVisible();
});

test('pauses a lane, giving its time to another, and resumes it', async ({ page }) => {
  await open(page, './#/plan?lane=y1-p0.A');
  const lane = page.getByRole('dialog', { name: /^Block A · GameDevHQ/ });
  await lane.getByRole('button', { name: /^Pace/ }).click();
  const pace = page.getByRole('dialog', { name: 'Pace · GameDevHQ' });
  await pace.getByRole('button', { name: 'Pause this lane' }).click();
  await pace.getByRole('textbox', { name: 'From' }).fill('2026-09-20');
  await pace.getByRole('button', { name: /^Its time goes to/ }).click();
  await page.getByRole('dialog', { name: 'Its time goes to' }).getByRole('button', { name: /^Block C/ }).click();
  await pace.getByRole('button', { name: 'Pause GameDevHQ' }).click();
  await expect(pace.getByText(/^Paused since .* until you resume it\. Its time goes to LLMs from scratch\./)).toBeVisible();

  await open(page, './');
  // LLMs from scratch takes GameDevHQ's two hours and its window, so at 09:00 it is Now, 06:00 to 10:00.
  await expect(page.locator('#now-title')).toHaveText('LLMs from scratch');
  await expect(nowCard(page).getByText('Now · 06:00–10:00')).toBeVisible();
  await expect(nowCard(page).getByText(/^0 m of 4 h · /)).toBeVisible();
  await expect(page.getByText('0 of 4 done')).toBeVisible();
  await expect(laterRow(page, /^GameDevHQ/)).toHaveCount(0);

  await open(page, './#/plan?lane=y1-p0.A');
  await page.getByRole('dialog', { name: /^Block A · GameDevHQ/ }).getByRole('button', { name: /^Pace/ }).click();
  await page.getByRole('dialog', { name: 'Pace · GameDevHQ' }).getByRole('button', { name: 'Resume' }).click();
  await open(page, './');
  await expect(page.locator('#now-title')).toHaveText('GameDevHQ');
  await expect(laterRow(page, /^LLMs from scratch .* 06:00–08:00$/)).toBeVisible();
});

test('compact Today, other tabs, and a reset to the default layout', async ({ page }) => {
  await open(page, './#/settings?section=layout');
  await page.getByRole('radio', { name: 'Compact' }).first().click();
  await open(page, './#/settings?section=tabs');
  await page.locator('section').filter({ has: page.getByRole('heading', { name: 'Layout · Tabs' }) }).getByRole('switch', { name: 'Calendar' }).click();
  await page.getByRole('switch', { name: 'Reviews' }).click();
  await page.getByRole('switch', { name: 'Library' }).click();
  await writesSettled(page);

  await open(page, './');
  const tabs = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  await expect(tabs).toHaveText(['Today', 'Plan', 'Stats', 'Focus', 'More']);
  await expect(laterRow(page, /^Coding lessons 18:00–20:00$/)).toBeVisible();
  await page.screenshot({ path: 'test-results/flex-compact-today.png' });

  await reload(page);
  // The first paint already shows the chosen tabs (mirrored to localStorage), never the six defaults.
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  expect(await tabs.allTextContents()).toEqual(['Today', 'Plan', 'Stats', 'Focus', 'More']);
  await expect(tabs).toHaveText(['Today', 'Plan', 'Stats', 'Focus', 'More']);

  for (const [section, heading] of [['layout', 'Layout · Today'], ['tabs', 'Layout · Tabs']] as const) {
    await open(page, './#/settings?section=' + section);
    await page.locator('section').filter({ has: page.getByRole('heading', { name: heading }) }).getByRole('button', { name: 'Reset to default' }).click();
  }
  await open(page, './');
  await expect(tabs).toHaveText(['Today', 'Plan', 'Calendar', 'Library', 'More']);
  await expect(laterRow(page, /^Coding lessons 30 Days of Python · day 1/)).toBeVisible();
});
