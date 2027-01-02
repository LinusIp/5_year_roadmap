import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { open } from './helpers.ts';

/**
 * The assistant with Google's sign-in and Gemini answered by the test: a field the Library does not hold (law) gets a
 * plan of lanes, phases and goals with no items, and every screen works with it.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const b64 = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');

async function answer(page: Page, replies: object[][]): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const idToken = [b64({ alg: 'none' }), b64({ sub: 'guest', user_id: 'guest', iat: now, exp: now + 3600, firebase: { sign_in_provider: 'anonymous' } }), 'x'].join('.');
  await page.route(/identitytoolkit\.googleapis\.com/, (route) =>
    route.fulfill({ json: route.request().url().includes('lookup') ? { users: [{ localId: 'guest' }] } : { idToken, refreshToken: 'r', expiresIn: '3600', localId: 'guest' } }),
  );
  let turn = 0;
  await page.route(/\/v1\/assistant/, (route) => route.fulfill({ json: { candidates: [{ content: { role: 'model', parts: replies[Math.min(turn++, replies.length - 1)] } }], usage: { today: 1, limit: 30 } } }));
}

test('a law student gets lanes, phases and goals without off-topic items, and the app works with that plan', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const start = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10);
  await answer(page, [
    [{ functionCall: { name: 'build_plan', args: { summary: 'Pass the bar exam', lanes: [{ name: 'Contracts and torts', minutes: 60 }], phases: [{ title: 'Core law', start, end, goal: 'Contracts, torts, property.', items: [] }], goals: [{ title: 'Pass the bar exam', date: end }] } } }],
    [{ text: 'The Library has no law courses, so add your own books with Library > Add a resource.' }],
  ]);
  await open(page, './#/assistant');
  await page.getByRole('textbox').fill('I am a law student. Build my plan.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('The Library has no law courses')).toBeVisible();
  await page.getByRole('button', { name: /^Apply/ }).click();
  for (const [path, text] of [['./#/', 'Contracts and torts'], ['./#/plan', 'Core law'], ['./#/calendar', null], ['./#/stats', null], ['./#/library', 'Medicine and health']] as const) {
    await open(page, path);
    await expect(page.locator('main')).toBeVisible();
    if (text) await expect(page.getByText(text).first(), path).toBeVisible();
  }
  expect(errors).toEqual([]);
});
