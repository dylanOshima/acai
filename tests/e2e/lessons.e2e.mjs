#!/usr/bin/env node
// Browser e2e of every bundled lesson (lessons spec §4.3).
//
//   corepack pnpm e2e                          every lesson
//   corepack pnpm e2e -- --lesson <lessonId>   one lesson
//   corepack pnpm e2e -- --viewport 1280x800   another window size (PNGs in <lessonId>@WxH/)
//
// Builds the app, serves it with `vite preview` on a free port and drives the cached headless
// Chromium through a cached playwright-core (no install). For each lesson and step at 1440x900:
// no pageerror; .lesson-card, the centre widgets and .mpk-map visible and inside the viewport;
// the card covers at most 45% of the widget area; window.acai.level() > 0.001 on drone steps
// and while a key is held on key steps. Each step is solved with the shared solver
// (src/lesson/solve.ts, injected as window.acaiE2E) and screenshotted to
// docs/mvp/e2e/<lessonId>/<nn>-<stepId>.png (gitignored). Exit 0 = every check passed.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'docs/mvp/e2e');
let VIEWPORT = { width: 1440, height: 900 }; // --viewport WxH to look at another size
const MAX_CARD_COVER = 0.45;
const MIN_LEVEL = 0.001;
const SETTLE_MS = 300;
const STEP_TIMEOUT_MS = 3000;
const KEY = 'z'; // note 60 at the default octave (src/input/screen-input.ts)

// ---- args ----

function parseArgs(argv) {
  const out = { lesson: null, viewport: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') continue;
    if (a === '--lesson') out.lesson = argv[++i] ?? null;
    else if (a.startsWith('--lesson=')) out.lesson = a.slice('--lesson='.length);
    else if (a === '--viewport') out.viewport = argv[++i] ?? '';
    else if (a.startsWith('--viewport=')) out.viewport = a.slice('--viewport='.length);
    else if (a === '--help' || a === '-h') {
      console.log('usage: corepack pnpm e2e [-- --lesson <lessonId>] [--viewport WxH]');
      process.exit(0);
    } else fatal(`unknown argument "${a}" (usage: corepack pnpm e2e [-- --lesson <lessonId>])`);
  }
  if (out.lesson === '') fatal('--lesson needs a lesson id');
  if (out.viewport !== null) {
    const m = /^(\d+)x(\d+)$/.exec(out.viewport);
    if (!m) fatal(`--viewport needs WxH, e.g. 1280x800 (got "${out.viewport}")`);
    VIEWPORT = { width: Number(m[1]), height: Number(m[2]) };
  }
  return out;
}

function fatal(msg) {
  console.error(`e2e: ${msg}`);
  process.exit(2);
}

// ---- locating the cached browser tooling ----

const versionKey = (v) => String(v).split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
const cmpVersion = (a, b) => {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
const dirs = (p) => {
  try {
    return readdirSync(p).map((n) => join(p, n)).filter((d) => statSync(d).isDirectory());
  } catch {
    return [];
  }
};

function findPlaywrightCore() {
  const base = join(homedir(), '.npm/_npx');
  const found = dirs(base)
    .map((d) => join(d, 'node_modules/playwright-core'))
    .filter((d) => existsSync(join(d, 'package.json')))
    .map((d) => ({ dir: d, version: JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).version ?? '0' }))
    .sort((a, b) => cmpVersion(b.version, a.version));
  return found[0] ?? null;
}

function findChromium() {
  const base = join(homedir(), 'Library/Caches/ms-playwright');
  const shells = dirs(base)
    .filter((d) => /chromium_headless_shell-\d+$/.test(d))
    .sort((a, b) => cmpVersion(b.split('-').pop(), a.split('-').pop()));
  for (const d of shells) {
    for (const sub of dirs(d)) {
      for (const exe of ['chrome-headless-shell', 'headless_shell']) {
        const p = join(sub, exe);
        if (existsSync(p)) return p;
      }
    }
  }
  return null;
}

// ---- server ----

function freePort() {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.unref();
    s.on('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

// ---- page helpers ----

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, '0');
const r4 = (v) => Math.round(v * 1e4) / 1e4;

async function waitFor(page, fn, arg, timeout, what) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 50 });
    return null;
  } catch {
    return `timed out after ${timeout} ms waiting for ${what}`;
  }
}

/** Highest app.level() seen over `ms`. */
async function peakLevel(page, ms) {
  return page.evaluate(async (ms) => {
    const end = performance.now() + ms;
    let peak = 0;
    while (performance.now() < end) {
      peak = Math.max(peak, window.acai.level());
      await new Promise((r) => setTimeout(r, 30));
    }
    return peak;
  }, ms);
}

/** Layout of the card, the step's widgets and the MPK map, in viewport pixels. */
async function layout(page, widgetIds) {
  return page.evaluate((ids) => {
    const box = (el) => {
      if (!el) return { found: false };
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const shown = !el.closest('[hidden]') && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 &&
        el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
      return { found: true, shown: shown && r.width > 0 && r.height > 0, x: r.left, y: r.top, w: r.width, h: r.height };
    };
    return {
      card: box(document.querySelector('.lesson-card')),
      map: box(document.querySelector('.mpk-map')),
      widgets: ids.map((id) => ({ id, ...box(document.querySelector(`.widget-host [data-widget="${CSS.escape(id)}"]`)) })),
      vw: window.innerWidth,
      vh: window.innerHeight,
    };
  }, widgetIds);
}

function layoutFailures(l) {
  const out = [];
  const inViewport = (b) => b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= l.vw + 0.5 && b.y + b.h <= l.vh + 0.5;
  const where = (b) => `at x=${Math.round(b.x)} y=${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)} (viewport ${l.vw}x${l.vh})`;
  const check = (name, b) => {
    if (!b.found) out.push(`${name}: not in the page`);
    else if (!b.shown) out.push(`${name}: not visible (hidden, display:none, or zero size)`);
    else if (!inViewport(b)) out.push(`${name}: not inside the viewport, ${where(b)}`);
  };
  check('.lesson-card', l.card);
  for (const w of l.widgets) check(`widget "${w.id}"`, w);
  check('.mpk-map', l.map);
  const shown = l.widgets.filter((w) => w.found && w.shown);
  if (l.card.found && l.card.shown && shown.length) {
    const total = shown.reduce((s, w) => s + w.w * w.h, 0);
    const covered = shown.reduce((s, w) => {
      const ix = Math.max(0, Math.min(w.x + w.w, l.card.x + l.card.w) - Math.max(w.x, l.card.x));
      const iy = Math.max(0, Math.min(w.y + w.h, l.card.y + l.card.h) - Math.max(w.y, l.card.y));
      return s + ix * iy;
    }, 0);
    const frac = total ? covered / total : 0;
    if (frac > MAX_CARD_COVER) out.push(`.lesson-card covers ${Math.round(frac * 100)}% of the widget area (max ${MAX_CARD_COVER * 100}%)`);
  }
  return out;
}

// ---- one lesson ----

async function runLesson(browser, url, bundle, id) {
  const failures = [];
  // The headless shell has no Web MIDI: the app runs on the screen source and shows its banner.
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript({ content: `${bundle}\n;window.acaiE2E.seed(${JSON.stringify(id)});` });
  const dir = join(OUT, VIEWPORT.width === 1440 && VIEWPORT.height === 900 ? id : `${id}@${VIEWPORT.width}x${VIEWPORT.height}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  const takeErrors = () => errors.splice(0).map((m) => `pageerror: ${m}`);
  try {
    await page.goto(url, { waitUntil: 'load' });
    await page.click('.start-overlay');
    const startErr = await waitFor(page, () => !!window.acai && !!document.querySelector('.screen'), undefined, 10000, 'the app to start (window.acai and .screen)');
    if (startErr) return [`${id}: start: ${startErr}`, ...takeErrors().map((e) => `${id}: start: ${e}`)];
    const steps = await page.evaluate((id) => window.acaiE2E.steps(id), id);
    await page.evaluate((id) => window.acai.dispatch({ type: 'lessonStart', lessonId: id }), id);
    console.log(`${id} (${steps.length} steps)`);

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const tag = `${id} step ${i + 1}/${steps.length} "${s.id}" (${s.kind})`;
      const fails = [];
      const facts = [];
      const onStep = await waitFor(page, (i) => window.acai.status().lesson?.step === i, i, STEP_TIMEOUT_MS, `the lesson to be on this step`);
      if (onStep) {
        const st = await page.evaluate(() => window.acai.status().lesson);
        failures.push(`${tag}: walk: ${onStep}; the lesson is ${st ? `on step ${st.step + 1}` : 'over'}`);
        console.log(`  ${pad2(i + 1)} ${s.id}  FAIL  walk: not on this step`);
        break;
      }
      await sleep(SETTLE_MS);
      if (process.env.E2E_DUMP) {
        // Diagnostics: what the selected track's lane and the live note log hold on this step.
        const d = await page.evaluate(() => {
          const s = window.acai.getState();
          const p = s.project.patterns[s.project.current];
          return { track: 'ABCDEFGH'[s.selectedTrack], bars: p.bars, lane: p.lanes[s.selectedTrack].map((e) => `${e.step}:${e.note}`), playing: s.playing, recording: s.recording };
        });
        console.log(`     dump ${s.id}: ${JSON.stringify(d)}`);
      }

      // layout
      fails.push(...layoutFailures(await layout(page, s.widgets.map((w) => w.id))).map((m) => `layout: ${m}`));

      // drone
      if (s.drone) {
        const lv = await peakLevel(page, 600);
        facts.push(`drone level ${r4(lv)}`);
        if (!(lv > MIN_LEVEL)) fails.push(`audio (drone): window.acai.level() peaked at ${r4(lv)} over 600 ms, expected > ${MIN_LEVEL}: the step holds a drone but nothing sounds`);
      }

      const shot = join(dir, `${pad2(i + 1)}-${s.id}.png`);
      await page.screenshot({ path: shot });

      // key: hold a real computer-keyboard key and listen
      if (s.keys) {
        await page.keyboard.down(KEY);
        const lv = await peakLevel(page, 500);
        await page.keyboard.up(KEY);
        facts.push(`key level ${r4(lv)}`);
        if (!(lv > MIN_LEVEL)) fails.push(`audio (keys): window.acai.level() peaked at ${r4(lv)} while key "${KEY}" was held, expected > ${MIN_LEVEL}: the step expects keys but a key press is silent`);
        await sleep(50);
      }

      // solve and advance
      const moved = () => page.evaluate((i) => window.acai.status().lesson?.step !== i, i);
      if (!(await moved())) {
        const plan = await page.evaluate(([id, i]) => window.acaiE2E.solve(id, i), [id, i]);
        await sleep(plan.waitMs + 120);
        if (!(await moved())) {
          if (await page.evaluate((id) => window.acaiE2E.canAdvance(id), id)) {
            await page.evaluate(() => window.acai.dispatch({ type: 'lessonNext' }));
          } else {
            const vals = await page.evaluate(() => window.acaiE2E.entryValues());
            fails.push(`walk: the check ${s.check ?? '(none)'} did not pass after the solver's input${vals ? `; ${vals}` : ''}${plan.notes.length ? `; ${plan.notes.join('; ')}` : ''}`);
          }
        }
        await page.evaluate((held) => window.acaiE2E.release(held), plan.held);
      }
      fails.push(...takeErrors());

      const rel = shot.slice(ROOT.length + 1);
      console.log(`  ${pad2(i + 1)} ${s.id.padEnd(20)} ${fails.length ? 'FAIL' : 'ok  '}  ${facts.join(', ')}${facts.length ? '  ' : ''}${rel}`);
      for (const f of fails) {
        console.log(`       - ${f}`);
        failures.push(`${tag}: ${f}`);
      }
      if (fails.some((f) => f.startsWith('walk:'))) break;
    }

    if (!failures.some((f) => f.includes(': walk:'))) {
      const done = await waitFor(page, () => window.acai.status().lesson === null, undefined, STEP_TIMEOUT_MS, 'the lesson to end');
      if (done) failures.push(`${id} after completion: ${done}`);
      else if (!(await page.evaluate((id) => window.acai.progress().completed.includes(id), id))) failures.push(`${id} after completion: progress does not record it as completed`);
    }
    failures.push(...takeErrors().map((e) => `${id}: ${e}`));
  } finally {
    await ctx.close();
  }
  return failures;
}

// ---- main ----

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pw = findPlaywrightCore();
  if (!pw) fatal(`playwright-core not found under ${join(homedir(), '.npm/_npx')}/*/node_modules/playwright-core. Fetch it once with: npx -y playwright-core --version`);
  const exe = findChromium();
  if (!exe) fatal(`no headless Chromium found under ${join(homedir(), 'Library/Caches/ms-playwright')}/chromium_headless_shell-*. Install it once with: npx -y playwright install chromium-headless-shell`);

  const vite = await import('vite');
  console.log('e2e: building the app');
  await vite.build({ root: ROOT, logLevel: 'warn' });
  const solver = await vite.build({
    root: ROOT,
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      minify: false,
      lib: { entry: join(ROOT, 'tests/e2e/solver-entry.ts'), formats: ['iife'], name: 'acaiE2EBundle', fileName: 'solver' },
    },
  });
  const bundle = [solver].flat()[0].output[0].code;

  const port = await freePort();
  const server = await vite.preview({ root: ROOT, logLevel: 'warn', preview: { port, strictPort: true, host: '127.0.0.1' } });
  const url = `http://127.0.0.1:${port}/`;
  const { chromium } = await import(pathToFileURL(join(pw.dir, 'index.mjs')).href).catch(() => import(pathToFileURL(join(pw.dir, 'index.js')).href));
  console.log(`e2e: ${url}  playwright-core ${pw.version}  ${exe.split('/ms-playwright/')[1] ?? exe}`);
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });

  let failures = [];
  try {
    const probe = await browser.newContext();
    const pp = await probe.newPage();
    await pp.addInitScript({ content: bundle });
    await pp.goto(url);
    const all = await pp.evaluate(() => window.acaiE2E.lessons());
    await probe.close();
    const ids = args.lesson ? [args.lesson] : all;
    if (args.lesson && !all.includes(args.lesson)) fatal(`no lesson "${args.lesson}"; bundled: ${all.join(', ')}`);
    for (const id of ids) failures.push(...(await runLesson(browser, url, bundle, id)));
    console.log('');
    if (failures.length) {
      console.log(`e2e: FAIL, ${failures.length} failure(s) in ${ids.length} lesson(s):`);
      for (const f of failures) console.log(`  ${f}`);
    } else {
      console.log(`e2e: PASS, ${ids.length} lesson(s); screenshots in ${OUT.slice(ROOT.length + 1)}/`);
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(`e2e: crashed: ${e?.stack ?? e}`);
  process.exit(2);
});
