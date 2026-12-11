#!/usr/bin/env node
/**
 * Reusable Live Studio WebGPU PR Screenshot Helper.
 *
 * Loads any `.step`, `.stp`, `.bcad`, `.iges`, `.stl`, or `.obj` model into
 * `apps/cad-studio` running on real Chrome hardware WebGPU, fits the camera,
 * asserts zero WebGPU/console/page errors, and captures a crisp high-res PNG.
 *
 * Usage:
 *   node apps/cad-studio/scripts/render-studio-shot.mjs \
 *     --input /path/to/model.step \
 *     --out /tmp/studio-shot.png \
 *     [--width 1440] [--height 900] [--dist-dir <dir>] [--build] [--wait-ms 1800]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '../..');

const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.bcad': 'application/octet-stream',
});

function parseArgs(argv) {
  const opts = {
    input: null,
    out: '/tmp/studio-shot.png',
    width: 1440,
    height: 900,
    distDir: null,
    build: false,
    waitMs: 1800,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: node render-studio-shot.mjs [--input <file.step|file.bcad>] [--out /tmp/shot.png] [--width 1440] [--height 900] [--dist-dir <dir>] [--build] [--wait-ms 1800]');
      process.exit(0);
    } else if (arg === '--input' || arg === '-i') {
      opts.input = argv[++i];
    } else if (arg === '--out' || arg === '-o') {
      opts.out = argv[++i];
    } else if (arg === '--width') {
      opts.width = Number(argv[++i]);
    } else if (arg === '--height') {
      opts.height = Number(argv[++i]);
    } else if (arg === '--dist-dir') {
      opts.distDir = argv[++i];
    } else if (arg === '--wait-ms') {
      opts.waitMs = Number(argv[++i]);
    } else if (arg === '--build') {
      opts.build = true;
    } else if (!arg.startsWith('-') && !opts.input) {
      opts.input = arg;
    }
  }
  return opts;
}

function loadPlaywright() {
  const candidates = [
    process.env.BAROCSS_PLAYWRIGHT_DIR && path.join(process.env.BAROCSS_PLAYWRIGHT_DIR, 'node_modules/playwright'),
    path.join(os.homedir(), '.cache/barocss-playwright/node_modules/playwright'),
    'playwright',
  ].filter(Boolean);
  for (const modPath of candidates) {
    try {
      return require(modPath);
    } catch {
      // Try next candidate.
    }
  }
  throw new Error('Playwright not found. Set BAROCSS_PLAYWRIGHT_DIR or install playwright.');
}

function resolveChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(macChrome)) return macChrome;
  for (const linuxBin of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(linuxBin)) return linuxBin;
  }
  return undefined;
}

function resolveDistDir(explicitDir, shouldBuild) {
  if (explicitDir) {
    const resolved = path.resolve(explicitDir);
    if (!fs.existsSync(path.join(resolved, 'index.html'))) {
      throw new Error(`--dist-dir '${resolved}' does not contain index.html`);
    }
    return resolved;
  }
  const candidates = [
    path.join(STUDIO_ROOT, 'dist'),
    path.join(REPO_ROOT, 'dist-site'),
  ];
  if (!shouldBuild) {
    for (const dir of candidates) {
      if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
    }
  }
  execFileSync('pnpm', ['--filter', '@barocss/cad-studio', 'build'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  return path.join(STUDIO_ROOT, 'dist');
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      if (cleanUrl === '/api/chat/status' || cleanUrl === '/api/mcp-live-doc/status') {
        res.writeHead(404);
        res.end();
        return;
      }
      let filePath = path.join(rootDir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function main() {
  const t0 = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const inputPath = opts.input ? path.resolve(opts.input) : null;
  if (inputPath && !fs.existsSync(inputPath)) {
    throw new Error(`Input file not found: ${inputPath}`);
  }
  const outPath = path.resolve(opts.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const distDir = resolveDistDir(opts.distDir, opts.build);
  const { chromium } = loadPlaywright();
  const executablePath = resolveChromeExecutable();
  const { server, url } = await startStaticServer(distDir);

  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  });

  const errors = [];
  try {
    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (text.includes('/api/chat/status') || text.includes('/api/mcp-live-doc/status') || text.includes('status of 404')) return;
        errors.push(`console.error: ${text}`);
      }
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    const gpuInfo = await page.evaluate(async () => {
      const adapter = navigator.gpu ? await navigator.gpu.requestAdapter() : null;
      const vp = document.querySelector('[data-focus-scope="viewport"]');
      return {
        hasWebGpu: Boolean(adapter),
        renderer: vp?.getAttribute('data-renderer') ?? 'unknown',
      };
    });
    if (!gpuInfo.hasWebGpu) {
      throw new Error('Hardware WebGPU adapter is unavailable in this browser session.');
    }

    // Dismiss template gallery if present
    const gallery = page.locator('.tpl-gallery-backdrop');
    if (await gallery.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(350);
    }

    if (inputPath) {
      const modelInput = page.locator('input[aria-label="Model file"]').first();
      await modelInput.setInputFiles(inputPath);
      // Wait for geometry import & B-Rep tessellation to complete
      await page.waitForTimeout(Math.max(1200, opts.waitMs));
      await page.waitForFunction(() => {
        const toastErr = document.querySelector('.vp-error[role="alert"]');
        if (toastErr) return true;
        const treeText = document.querySelector('[data-focus-scope="model-tree"]')?.textContent ?? '';
        return /BODIES\s*[1-9]/i.test(treeText);
      }, { timeout: 25000 }).catch(() => {});
      // Dismiss any transient import notification toast if present? Keep clean canvas!
      await page.locator('[data-focus-scope="viewport"]').focus();
      await page.keyboard.press('f');
      await page.waitForTimeout(800);
      // Dismiss transient info toast (e.g. "STEP opened") so the 3D viewport is completely unobstructed.
      const toastClose = page.locator('.toast button').first();
      if (await toastClose.isVisible().catch(() => false)) {
        await toastClose.click().catch(() => {});
        await page.waitForTimeout(200);
      }
    } else {
      await page.locator('[data-focus-scope="viewport"]').focus();
      await page.keyboard.press('f');
      await page.waitForTimeout(600);
    }

    const stats = await page.evaluate(() => {
      const vp = document.querySelector('[data-focus-scope="viewport"]');
      const vpError = document.querySelector('.vp-error[role="alert"]')?.textContent ?? null;
      const treeText = document.querySelector('[data-focus-scope="model-tree"]')?.textContent ?? '';
      const bodiesMatch = /BODIES\s*(\d+)/i.exec(treeText);
      return {
        renderer: vp?.getAttribute('data-renderer') ?? 'unknown',
        vpError,
        bodyCount: bodiesMatch ? Number(bodiesMatch[1]) : null,
      };
    });

    if (stats.vpError) {
      throw new Error(`Viewport error alert displayed: ${stats.vpError}`);
    }
    if (errors.length > 0) {
      throw new Error(`Console/page errors:\n${errors.join('\n')}`);
    }

    await page.screenshot({ path: outPath });
    console.log(JSON.stringify({
      ok: true,
      input: inputPath,
      out: outPath,
      renderer: stats.renderer,
      bodyCount: stats.bodyCount,
      viewport: `${opts.width}x${opts.height}@2x`,
      durationMs: Date.now() - t0,
    }, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch(err => {
  console.error('[render-studio-shot] FAILED:', err);
  process.exit(1);
});
