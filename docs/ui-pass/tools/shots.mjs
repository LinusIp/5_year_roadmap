import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { DEMO_TIME, demoBackupText } from '../scripts/lib/demo.ts';
const OUT = process.argv[2], PART = Number(process.argv[3]), OF = 3;
const base = readBase();
function readBase() { return process.env.BASE; }
const S = [
 ['today','/'],['activity','/activity'],['plan','/plan'],['plan-projects','/plan?view=projects'],['plan-papers','/plan?view=papers'],['plan-credentials','/plan?view=credentials'],['plan-map','/plan/map'],['pick','/plan/pick'],
 ['library','/library'],['library-filters','/library','filters'],['library-shelf','/library?type=course'],['library-search','/library?q=graphics'],['library-path','/library?path=ai'],['library-item','/library/mit-18-06'],['library-empty','/library?q=zzzzqq'],
 ['calendar-month','/calendar?view=month'],['calendar-week','/calendar?view=week'],['calendar-day','/calendar?view=day'],
 ['reviews','/reviews'],['stats','/stats'],['sleep','/sleep'],['blog','/blog'],['focus','/focus'],['internships','/internships'],['internships-prep','/internships?tab=prep'],
 ['portfolio','/portfolio'],['maps','/maps'],['map-tree','/maps/data-structures-algorithms'],['map-topic','/maps/data-structures-algorithms','topic'],
 ['settings','/settings'],['scenes','/scenes'],['account','/account'],['assistant-signed-out','/assistant'],['not-found','/nope'],
 ['assistant','/assistant','owner'],['quiz','/quiz','owner'],['memory','/memory','owner'],
].filter((_, i) => i % OF === PART);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Asia/Tashkent', serviceWorkers: 'block', hasTouch: true, isMobile: true });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
await p.clock.setFixedTime(new Date(DEMO_TIME));
await p.goto(base + '#/settings?section=backup'); await p.getByLabel('Backup file to import').setInputFiles({ name: 'd.json', mimeType: 'application/json', buffer: Buffer.from(demoBackupText('light')) });
await p.getByRole('button', { name: 'Replace', exact: true }).click(); await p.getByText(/Restored \d+ records/).waitFor();
let owner = false; const report = {};
for (const [name, path, act] of S) {
  if (act === 'owner' && !owner) {
    owner = true; const now = Math.floor(Date.parse(DEMO_TIME) / 1000) || Math.floor(Date.now() / 1000);
    const u = { localId: 'own', email: 'owner@example.com', emailVerified: true, displayName: 'Sam' };
    const tok = [b64({ alg: 'none' }), b64({ sub: 'own', user_id: 'own', email: u.email, email_verified: true, iat: now, exp: now + 9e6, firebase: { sign_in_provider: 'password' } }), 'x'].join('.');
    await p.route(/\/v1\//, (r) => r.request().url().includes('googleapis') ? r.fallback() : /\/v1\/assistant$/.test(r.request().url()) ? r.fulfill({ json: { allowed: true, provider: 'openrouter', voice: true } }) : r.fulfill({ status: 404, json: {} }));
    await p.route(/identitytoolkit|securetoken/, (r) => r.fulfill({ json: r.request().url().includes('lookup') ? { users: [u] } : { ...u, idToken: tok, refreshToken: 'r', expiresIn: '3600', registered: true } }));
    await p.goto(base + '#/account');
    await p.getByLabel('Email').fill(u.email); await p.getByLabel('Password').first().fill('password-1');
    await p.getByRole('button', { name: 'Sign in', exact: true }).click(); await p.waitForTimeout(2500);
  }
  await p.goto(base + '#' + path); await p.locator('h1').first().waitFor({ timeout: 15000 }); await p.waitForTimeout(900);
  if (act === 'filters') { await p.getByRole('button', { name: /^Filters/ }).click(); await p.waitForTimeout(700); }
  if (act === 'topic') { const n = p.locator('main button').filter({ hasText: /Big-O|Arrays|rray/ }).first(); if (await n.count()) await n.click(); await p.waitForTimeout(700); }
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: OUT + '/' + name + '.png' });
  report[name] = await p.evaluate(() => {
    const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('main') ?? document.body;
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden'; };
    const ctl = [...root.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=radio],[role=tab]')].filter(vis).filter((e) => !e.closest('.sr-only'));
    const small = ctl.filter((e) => { const r = e.getBoundingClientRect(); const a = getComputedStyle(e, '::after'); const ins = a.content !== 'none' && a.position === 'absolute'; return !ins && (r.height < 43.5 || r.width < 43.5); }).map((e) => { const r = e.getBoundingClientRect(); return (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 34) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); });
    const sizes = {}; const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const e = w.currentNode.parentElement; if (w.currentNode.data.trim() && e && vis(e)) { const k = getComputedStyle(e); const q = Math.round(parseFloat(k.fontSize) * 10) / 10; sizes[q] = (sizes[q] ?? 0) + 1; } }
    return { height: document.documentElement.scrollHeight, screens: +(document.documentElement.scrollHeight / 844).toFixed(1), overflowX: document.documentElement.scrollWidth - innerWidth, controls: ctl.length, small: small.length, smallEx: [...new Set(small)].slice(0, 5), sizes, firstScreenControls: ctl.filter((e) => { const r = e.getBoundingClientRect(); return r.top < 844 && r.bottom > 0 && r.left < 390; }).length };
  });
}
writeFileSync('scratch/report-' + PART + '.json', JSON.stringify({ report, errs }, null, 1)); await b.close();
