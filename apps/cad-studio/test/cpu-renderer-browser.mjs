// CPU-renderer mouse verification (#388/#389): boots the studio with ?renderer=cpu in a
// headless Chromium (no GPU flags at all), drives it with real mouse/keyboard input, and
// checks document state after each operation. Writes a screenshot per step and a PASS/FAIL
// table; exits non-zero when a step fails.
//
//   PW_DIR=/path/to/node_modules/playwright-core [CHROME=/path/to/chrome] node test/cpu-renderer-browser.mjs [out-dir]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const root = resolve(import.meta.dirname, '..');
if (!process.env.PW_DIR) { console.error('Set PW_DIR to a Playwright (or playwright-core) package directory.'); process.exit(2); }
const { chromium } = createRequire(join(process.env.PW_DIR, 'package.json'))(process.env.PW_DIR.includes('playwright-core') ? 'playwright-core' : 'playwright');
const { createServer } = await import('vite');
const out = resolve(process.argv[2] ?? join(tmpdir(), 'cad-studio-cpu'));
mkdirSync(out, { recursive: true });

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port: 52041, strictPort: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0] + '?renderer=cpu';
// No GPU flags: the CPU backend must not need WebGPU/WebGL. --disable-gpu proves it.
const browser = await chromium.launch({
  executablePath: process.env.CHROME, headless: true,
  args: ['--disable-gpu', '--disable-software-rasterizer', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('dialog', d => d.accept());

const results = [];
let stepNo = 0;
async function step(name, fn) {
  stepNo++;
  try {
    await fn();
    await page.screenshot({ path: join(out, `${String(stepNo).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`) });
    results.push({ name, pass: true });
    console.log(`PASS ${name}`);
  } catch (e) {
    await page.screenshot({ path: join(out, `${String(stepNo).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}-FAIL.png`) }).catch(() => {});
    results.push({ name, pass: false, error: String(e).split('\n')[0] });
    console.log(`FAIL ${name}: ${String(e).split('\n')[0]}`);
  }
}
const idle = () => page.waitForFunction(
  () => !/Computing/.test(document.querySelector('.corner-left')?.textContent ?? '') && window.__studioBodies?.().massReady !== false,
  null, { timeout: 30000 });
const hudReady = async () => {
  await page.waitForTimeout(250);
  return page.waitForFunction(() => /preview|refused/.test(document.querySelector('.hud .status')?.textContent ?? ''), null, { timeout: 15000 });
};
const field = label => page.locator('.hud .field', { has: page.locator(`span:text-is("${label}")`) }).locator('input, select');
const canvasBox = async () => page.locator('canvas.vp-canvas').boundingBox();
/** Distinct colours in the viewport canvas: >1 means something actually rasterized. */
const canvasColours = () => page.evaluate(() => {
  const c = document.querySelector('canvas.vp-canvas');
  const ctx = c.getContext('2d');
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let i = 0; i < data.length; i += 4 * 997) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
  return seen.size;
});

try {
  await page.goto(url);
  await step('studio loads on the CPU renderer and rasterizes', async () => {
    await page.waitForSelector('.viewport[data-renderer="cpu"]', { timeout: 20000 });
    await idle();
    assert.ok(await canvasColours() > 3, 'canvas has shaded content, not a blank fill');
  });

  await step('new part and box by keyboard', async () => {
    await idle();
    await page.click('[aria-label="New part"]');
    await page.waitForTimeout(600); await idle();
    await page.keyboard.press('b'); await hudReady(); await page.keyboard.press('Enter'); await idle();
    await page.waitForFunction(() => window.__studioBodies?.().bodies.length === 1, null, { timeout: 15000 });
    const bodies = await page.evaluate(() => window.__studioBodies());
    assert.equal(bodies.bodies.length, 1);
    assert.ok(bodies.bodies[0].volume > 0, 'box has volume');
    assert.ok(await canvasColours() > 3, 'box is drawn');
  });

  await step('mouse click selects a face (CPU raycast picking)', async () => {
    await page.click('.views button:text-is("Top")');
    await page.waitForTimeout(400);
    const b = await canvasBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForFunction(
      () => /SELECTION · .*FACE/.test(document.querySelector('[aria-label="Selection"]')?.textContent ?? ''),
      null, { timeout: 10000 });
  });

  await step('right-drag orbits the camera and redraws', async () => {
    const before = await page.evaluate(() => document.querySelector('canvas.vp-canvas').toDataURL().length);
    const b = await canvasBox();
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(cx + 220, cy + 90, { steps: 12 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => document.querySelector('canvas.vp-canvas').toDataURL().length);
    assert.notEqual(after, before, 'frame changed after orbit');
    assert.ok(await canvasColours() > 3, 'still drawn after orbit');
  });

  await step('wheel zoom redraws', async () => {
    const b = await canvasBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const before = await page.evaluate(() => document.querySelector('canvas.vp-canvas').toDataURL().length);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => document.querySelector('canvas.vp-canvas').toDataURL().length);
    assert.notEqual(after, before, 'frame changed after zoom');
  });

  await step('hole (curved operation) on the selected face', async () => {
    await page.click('.views button:text-is("Top")');
    await page.waitForTimeout(400);
    const b = await canvasBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForFunction(
      () => /SELECTION · .*FACE/.test(document.querySelector('[aria-label="Selection"]')?.textContent ?? ''),
      null, { timeout: 10000 });
    const volumeBefore = await page.evaluate(() => window.__studioBodies().bodies[0].volume);
    await page.keyboard.press('h'); await hudReady();
    await field('Diameter').fill('8');
    await page.waitForFunction(() => document.querySelector('.hud .status')?.textContent === 'preview', null, { timeout: 15000 });
    await page.keyboard.press('Enter'); await idle();
    await page.waitForFunction(() => window.__studioDoc.nodes.some(n => n.kind === 'hole'), null, { timeout: 15000 });
    const volumeAfter = await page.evaluate(() => window.__studioBodies().bodies[0].volume);
    assert.ok(volumeAfter < volumeBefore, `hole removed material (${volumeBefore} -> ${volumeAfter})`);
  });

  await step('fillet (curved operation) on a picked edge', async () => {
    const picked = await page.evaluate(() => {
      const doc = window.__studioDoc;
      const ext = doc.nodes.findIndex(n => n.kind === 'extrude' || n.kind === 'box');
      return window.__studioPickEdge?.(`n${ext}.side0|n${ext}.top`) ?? false;
    });
    assert.ok(picked, 'edge picked through the viewport pick path');
    await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Shift+F'); await hudReady();
    await field('Radius').fill('3'); await hudReady(); await page.waitForTimeout(300);
    await page.keyboard.press('Enter'); await idle();
    await page.waitForFunction(() => window.__studioDoc.nodes.at(-1)?.kind === 'fillet', null, { timeout: 20000 });
  });

  await step('undo and redo', async () => {
    await page.keyboard.press('Meta+z'); await idle();
    await page.waitForFunction(() => window.__studioDoc.nodes.at(-1)?.kind !== 'fillet', null, { timeout: 15000 });
    await page.keyboard.press('Meta+Shift+z'); await idle();
    await page.waitForFunction(() => window.__studioDoc.nodes.at(-1)?.kind === 'fillet', null, { timeout: 15000 });
  });

  await step('no page errors', async () => {
    assert.deepEqual(errors, []);
  });
} finally {
  writeFileSync(join(out, 'results.json'), JSON.stringify({ url, results, errors }, null, 2) + '\n');
  await browser.close().catch(() => {});
  await server.close().catch(() => {});
}
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} steps passed; screenshots in ${out}`);
process.exit(failed.length ? 1 : 0);
