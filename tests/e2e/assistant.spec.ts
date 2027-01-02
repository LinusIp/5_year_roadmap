import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { open } from './helpers.ts';

/**
 * The assistant with the sign-in and the Atlas API answered by the test. It is private: only its owner's account gets
 * the message box (GET /v1/assistant says so), and a visitor sees that it is. A field the Library does not hold (law)
 * gets a plan of lanes, phases and goals with no items, and every screen works with it.
 */
test.use({ timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const b64 = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');
type Reply = object[] | { error: string };

/** Signs in as the owner. The relay answers in one format for every provider: candidates with parts. */
async function signInAsOwner(page: Page, replies: Reply[] = []): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const user = { localId: 'own', email: 'owner@example.com', emailVerified: true, displayName: 'Sam' };
  const idToken = [b64({ alg: 'none' }), b64({ sub: 'own', user_id: 'own', email: user.email, email_verified: true, iat: now, exp: now + 3600, firebase: { sign_in_provider: 'password' } }), 'x'].join('.');
  await page.route(/identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com/, (route) =>
    route.fulfill({ json: route.request().url().includes('lookup') ? { users: [user] } : { ...user, idToken, refreshToken: 'r', expiresIn: '3600', registered: true } }),
  );
  let turn = 0;
  await page.route(/\/v1\/(assistant|git)\b/, (route) => {
    const request = route.request();
    if (!/\/v1\/assistant$/.test(new URL(request.url()).pathname)) return route.fulfill({ status: 404, json: {} });
    if (request.method() === 'GET') return route.fulfill({ json: { allowed: true, provider: 'openrouter', voice: true } });
    const reply = replies[Math.min(turn++, replies.length - 1)] ?? [];
    if (!Array.isArray(reply)) return route.fulfill({ status: 429, json: reply });
    return route.fulfill({ json: { candidates: [{ content: { role: 'model', parts: reply }, finishReason: 'STOP' }], usage: { today: turn, limit: 300 } } });
  });
  await open(page, './#/account?next=%2Fassistant');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').first().fill('password-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Message Atlas' })).toBeVisible();
}

test('a law student gets lanes, phases and goals without off-topic items, and the app works with that plan', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const start = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10);
  await signInAsOwner(page, [
    [{ functionCall: { name: 'build_plan', args: { summary: 'Pass the bar exam', lanes: [{ name: 'Contracts and torts', minutes: 60 }], phases: [{ title: 'Core law', start, end, goal: 'Contracts, torts, property.', items: [] }], goals: [{ title: 'Pass the bar exam', date: end }] } } }],
    [{ text: 'The Library has no law courses, so add your own books with Library > Add a resource.' }],
  ]);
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

test('a signed-out visitor sees that the assistant is private, and no message box', async ({ page }) => {
  await open(page, './#/assistant');
  await expect(page.getByText('The assistant is private for now. If it is yours, sign in to use it.')).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', /account\?next=/);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ask Atlas' })).toHaveCount(0);
});

test('the message box stays above the tab bar, the newest message stays above it, and Details holds the whole note', async ({ page }) => {
  await signInAsOwner(page, [[{ text: Array.from({ length: 60 }, (_, i) => 'Line ' + (i + 1)).join('\n') }]]);
  const box = page.getByRole('textbox', { name: 'Message Atlas' });
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  const composer = page.locator('form').filter({ has: box });
  const docked = async (): Promise<void> => {
    const at = (await composer.boundingBox())!;
    expect(Math.abs(at.y + at.height - bar.y)).toBeLessThanOrEqual(1);
  };
  await docked();
  for (const name of ['Attach files', 'Speak instead of typing', 'Start a voice conversation', 'What should I do next today?']) {
    const at = (await page.getByRole('button', { name }).boundingBox())!;
    expect(at.height, name).toBeGreaterThanOrEqual(44);
    expect(at.width, name).toBeGreaterThanOrEqual(44);
  }

  await box.fill('Count to sixty');
  await box.press('Enter');
  const last = page.getByText('Line 60');
  await expect(last).toBeInViewport();
  await expect.poll(async () => { const m = (await last.boundingBox())!; return m.y + m.height <= (await composer.boundingBox())!.y; }).toBe(true);
  await docked();
  await page.evaluate(() => window.scrollTo(0, 0));
  await docked();

  await page.getByRole('button', { name: /^Details/ }).click();
  const note = page.getByRole('dialog', { name: 'What each message sends' });
  await expect(note).toContainText('Runs on DeepSeek through OpenRouter, asking only for providers that keep nothing and train on nothing.');
  await expect(note).toContainText('Each message sends your words, attached text and pictures, its memory of you and a summary of your plan.');
  await expect(note).toContainText('Plans and roadmaps change only when you tap Apply.');
});

test('a message that could not be answered says why and can be sent again', async ({ page }) => {
  await signInAsOwner(page, [{ error: 'That is today’s limit. Try again tomorrow.' }, [{ text: 'Here now.' }]]);
  await page.getByRole('textbox').fill('Hello');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('That is today’s limit.');
  await page.getByRole('button', { name: 'Send it again' }).click();
  await expect(page.getByText('Here now.')).toBeVisible();
});

test('the chat button leaves the last control of a page clear', async ({ page }) => {
  await signInAsOwner(page);
  for (const path of ['./#/settings', './#/maps', './#/memory', './#/maps/data-structures-algorithms', './#/more']) {
    await open(page, path);
    await expect(page.getByRole('link', { name: 'Ask Atlas' })).toBeVisible();
    const covered = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const button = document.querySelector('a[aria-label="Ask Atlas"]')!.getBoundingClientRect();
      // The topics on a roadmap's canvas are clipped by it, so they do not count.
      const last = [...document.querySelectorAll('main button, main a[href], main input')].filter((e) => !e.closest('.touch-none')).map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0).sort((a, b) => a.bottom - b.bottom).at(-1)!;
      return last.bottom > button.top && last.top < button.bottom && last.right > button.left;
    });
    expect(covered, path).toBe(false);
  }
});

test('on a roadmap the zoom buttons and the main action sit under the tree, not over a topic', async ({ page }) => {
  await open(page, './#/maps/data-structures-algorithms');
  const tree = (await page.getByRole('group', { name: /a map of topics/ }).boundingBox())!;
  expect(tree.y).toBeLessThan(200);
  for (const name of ['Zoom in', 'Zoom out', /^Start: /]) expect((await page.getByRole('button', { name }).boundingBox())!.y).toBeGreaterThanOrEqual(tree.y + tree.height);
  // With a keyboard, every topic that takes the focus is brought onto the canvas, the last ones too.
  const topics = page.getByRole('group', { name: /a map of topics/ }).getByRole('button');
  await topics.first().focus();
  for (let i = 0; i < (await topics.count()); i++) {
    await expect(topics.nth(i)).toBeFocused();
    await expect.poll(async () => { const t = (await topics.nth(i).boundingBox())!; return t.y >= tree.y && t.y + t.height <= tree.y + tree.height; }, { message: 'topic ' + i }).toBe(true);
    await page.keyboard.press('Tab');
  }
  const before = /0 of (\d+) topics done/.exec(await page.locator('header').innerText());
  expect(before, 'the header counts the topics').not.toBeNull();
  await page.getByRole('button', { name: /^Start: / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Not done yet' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('header')).toContainText('1 of ' + before![1] + ' topics done');
});

test('the quiz says when it could not be written and offers another try; memory can be switched off and on', async ({ page }) => {
  await signInAsOwner(page, [{ error: 'The assistant is busy. Try again in a minute.' }]);
  // A topic of its own, so there is something to ask about in any plan.
  await open(page, './#/quiz?topic=Recursion');
  await page.getByRole('button', { name: 'Start the quiz' }).click();
  await expect(page.getByRole('alert')).toContainText('The assistant is busy.');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

  await open(page, './#/memory');
  await page.getByRole('button', { name: 'Add a memory' }).click();
  await page.getByLabel('What should Atlas know?').fill('I study in the morning.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /^I study in the morning\./ })).toBeVisible();
  await page.getByRole('switch', { name: 'Use memory' }).click();
  await expect(page.getByText('Memory is off: the assistant neither reads this list nor adds to it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a memory' })).toHaveCount(0);
  await page.getByRole('switch', { name: 'Use memory' }).click();
  await expect(page.getByRole('button', { name: 'Add a memory' })).toBeVisible();
});

test('five questions: the right answer shows after a wrong one, a wrong question can be reported, and the score follows', async ({ page }) => {
  const question = (n: number): object => ({ topic: 1, question: `What stops recursion number ${n}?`, options: [`A base case ${n}`, `A loop ${n}`, `A counter ${n}`, `Nothing ${n}`], answer: 0, why: 'Without a base case the stack runs out.' });
  await signInAsOwner(page);
  // The second request answers the quiz blind: it finds the base case wherever the shuffle put it.
  await page.route(/\/v1\/assistant$/, (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    const body = route.request().postData()!;
    const asked = (JSON.parse(body) as { contents: { parts: { text: string }[] }[] }).contents[0]!.parts[0]!.text;
    const call = body.includes('give_quiz')
      ? { name: 'give_quiz', args: { questions: [1, 2, 3, 4, 5].map(question) } }
      : { name: 'give_answers', args: { answers: [...asked.matchAll(/(\d)\) A base case/g)].map((m, i) => ({ question: i + 1, answer: Number(m[1]) })) } };
    return route.fulfill({ json: { candidates: [{ content: { role: 'model', parts: [{ functionCall: call }] }, finishReason: 'STOP' }], usage: { today: 1, limit: 300 } } });
  });
  await open(page, './#/quiz?topic=Recursion');
  await page.getByRole('button', { name: 'Start the quiz' }).click();
  await page.getByRole('button', { name: /A loop/ }).click();
  await expect(page.getByText('Not quite.')).toBeVisible();
  await expect(page.getByText('1 of 5 answered · 0 right')).toBeVisible();
  await page.getByRole('button', { name: 'This question is wrong' }).click();
  await expect(page.getByText('0 of 4 answered · 0 right')).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: /A base case/ }).click();
    await expect(page.getByText('Right.', { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Done: 4 of 4 right' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Five more' })).toBeVisible();
});
