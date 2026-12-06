// Dev-only headless smoke walk (never loaded by the game). Needs a static server on the game root
// and Playwright (resolved from the global npm root) driving /usr/bin/chromium.
//   python3 -m http.server 4305 &
//   node tests/smoke.mjs [--url http://localhost:4305/] [--out DIR] [--size 960x540|390x844]
//        [--query '?speed=4'] [--reduced] [--video] [--prefs '{"cb":true}'] [--keep-storage]
// Walks title -> stake (first-run tips) -> double accept -> seal -> fight -> result -> verify ->
// continue -> walk-away confirm (Esc asks, Esc stays, button confirms) -> end card. Takes
// screenshots, runs window.__omGame.runSelfTests(), reports the smallest button and font on
// screen and the status of every recorded sound sample it loaded, and fails on console errors
// or failed requests.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const arg = (name, d) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('url', 'http://localhost:4305/');
const OUT = arg('out', 'smoke-out');
const [W, H] = arg('size', '960x540').split('x').map(Number);
const QUERY = arg('query', '');
const FRESH = !process.argv.includes('--keep-storage');
const REDUCED = process.argv.includes('--reduced');
const VIDEO = process.argv.includes('--video');
const PREFS = arg('prefs', '');              // e.g. '{"cb":true,"captions":true}' seeded before load
const require = createRequire(join(execSync('npm root -g').toString().trim(), 'noop.js'));
const { chromium } = require('playwright');

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < H, isMobile: W < H,
  reducedMotion: REDUCED ? 'reduce' : 'no-preference',
  ...(VIDEO ? { recordVideo: { dir: OUT, size: { width: W, height: H } } } : {}),
});
const page = await context.newPage();
const errors = [], failed = [], samples = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
page.on('requestfailed', r => failed.push(`${r.url()} ${r.failure()?.errorText}`));
page.on('response', r => {
  if (r.status() >= 400) failed.push(`${r.url()} ${r.status()}`);
  if (/\.mp3$|\/motion-api\//.test(r.url())) samples.push(`${r.status()} ${r.url()}`);
});

const log = (...a) => console.log(...a);
const state = () => page.evaluate(() => window.__omGame?.getState());
const shot = async name => { const p = join(OUT, `${W}x${H}-${name}.png`); await page.screenshot({ path: p }); log('shot', p); };
async function until(fn, ms = 30000, what = 'condition') {
  const t0 = Date.now();
  for (;;) { const s = await state(); if (s && fn(s)) return s; if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${what}: ${JSON.stringify(s && { screen: s.screen, phase: s.logicPhase, stage: s.stage })}`); await page.waitForTimeout(50); }
}
// Overflow check: no element of the visible UI may poke out of the viewport horizontally.
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1);
// Smallest rendered size of any visible, enabled button (CSS px on screen).
const minTarget = () => page.evaluate(() => {
  let min = 1e9, who = '';
  for (const b of document.querySelectorAll('#stage button')) {
    if (b.disabled || !b.offsetParent) continue;
    const r = b.getBoundingClientRect(); if (!r.width) continue;
    const m = Math.min(r.width, r.height); if (m < min) { min = m; who = b.id || b.dataset.stake || b.textContent.trim().slice(0, 16); }
  }
  return { min: Math.round(min * 10) / 10, who };
});
// Smallest computed on-screen font size among visible text in the current screen.
const minFont = () => page.evaluate(() => {
  const st = document.getElementById('stage'), s = st.getBoundingClientRect().width / st.offsetWidth;
  let min = 1e9, who = '';
  for (const el of st.querySelectorAll('*')) {
    if (!el.offsetParent || !el.childNodes.length) continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const px = parseFloat(getComputedStyle(el).fontSize) * s;
    if (px < min) { min = px; who = `${el.tagName.toLowerCase()}#${el.id}.${el.className}`.slice(0, 50); }
  }
  return { min: Math.round(min * 10) / 10, who };
});

const report = {};
try {
  await page.goto(URL_ + QUERY, { waitUntil: 'load' });
  if (FRESH) {
    await page.evaluate(p => { localStorage.clear(); if (p) localStorage.setItem('arcade.sand-circle.prefs', p); }, PREFS);
    await page.reload({ waitUntil: 'load' });
  }
  await until(s => s.screen === 'title', 10000, 'title');
  await page.waitForTimeout(300);
  await shot('01-title');
  report.titleOverflow = await overflow(); report.titleMinTarget = await minTarget(); report.titleMinFont = await minFont();

  await page.click('#start');
  await until(s => s.logicPhase === 'stake', 5000, 'stake');
  await page.waitForTimeout(400);
  await shot('02-stake');
  report.stakeOverflow = await overflow(); report.stakeMinTarget = await minTarget(); report.stakeMinFont = await minFont();
  report.coachStake = await page.evaluate(() => !document.getElementById('coach').hidden && document.getElementById('coach').textContent);

  report.selfTests = await page.evaluate(() => window.__omGame.runSelfTests());

  // Lower the stake once with the UI button, then accept twice (the rival accepts on its own).
  await page.click('[data-stake="a:-1"]');
  await page.waitForTimeout(250);
  await shot('03-stake-changed');
  report.coachAfterStake = await page.evaluate(() => !document.getElementById('coach').hidden && document.getElementById('coach').textContent);
  await page.click('#sa-accept');
  await until(s => s.stage === 2, 5000, 'stage 2');
  await page.waitForTimeout(300);
  await shot('04-stage2');
  report.coachStage2 = await page.evaluate(() => !document.getElementById('coach').hidden && document.getElementById('coach').textContent);
  await page.click('#sa-accept');
  await until(s => ['commit', 'intro'].includes(s.logicPhase), 5000, 'seal');
  await page.waitForTimeout(500);
  await shot('05-seal');
  await until(s => s.logicPhase === 'fight', 10000, 'fight');
  // Frame burst across the first swings (impact frames, hitstop, squash).
  await page.waitForTimeout(450);
  for (let i = 0; i < 8; i++) { await shot(`06-fight-${String(i).padStart(2, '0')}`); await page.waitForTimeout(60); }
  report.fightMinFont = await minFont();
  await until(s => s.logicPhase === 'result', 120000, 'result');
  await page.waitForTimeout(700);
  await shot('07-result');
  report.resultOverflow = await overflow(); report.resultMinTarget = await minTarget(); report.resultMinFont = await minFont();
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(400);
  await shot('08-verify');
  report.verify = await page.evaluate(() => `${document.getElementById('vf-verdict').textContent} | ${document.getElementById('vf-replay').textContent}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  const s2 = await until(s => !['result'].includes(s.logicPhase), 5000, 'after continue');
  report.afterContinue = s2.logicPhase;
  // Walk away: Esc asks first; Esc again stays; the Walk away button ends the session.
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await shot('09-walk-confirm');
  report.confirmShown = await page.evaluate(() => !document.getElementById('confirm').hidden);
  await page.keyboard.press('Escape');
  report.confirmStayKeepsStake = (await state()).logicPhase === 'stake' && await page.evaluate(() => document.getElementById('confirm').hidden);
  await page.click('#btn-leave');
  await page.click('#confirm-yes');
  const s3 = await until(s => s.logicPhase === 'closed', 5000, 'walked away');
  await page.waitForTimeout(400);
  await shot('10-walked-end');
  report.walkedEnd = { phase: s3.phase, logicPhase: s3.logicPhase, purse: s3.purse, title: await page.evaluate(() => document.getElementById('end-title').textContent) };
  report.walkedOverflow = await overflow(); report.walkedMinTarget = await minTarget();
  report.savedAfterWalk = await page.evaluate(() => localStorage.getItem('arcade.sand-circle.save'));
  report.final = await state();
} catch (err) {
  report.error = String(err);
  await shot('zz-error').catch(() => {});
}
report.consoleErrors = errors;
report.failedRequests = failed;
report.samples = samples;
log(JSON.stringify(report, null, 1));
await context.close();
await browser.close();
const selfOk = report.selfTests && Object.values(report.selfTests).every(t => t.pass);
process.exitCode = !report.error && !errors.length && !failed.length && selfOk ? 0 : 1;
