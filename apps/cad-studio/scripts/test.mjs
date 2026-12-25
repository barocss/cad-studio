// Bundles matched tests with esbuild code splitting and runs them with node --test.
//
// Usage:
//   node scripts/test.mjs [name ...]              run tests whose filename contains any pattern (default: all)
//   node scripts/test.mjs --affected              run tests affected by git working-tree / diff changes
//   node scripts/test.mjs --concurrency=4 [..]    override node --test concurrency (or set TEST_CONCURRENCY)
//   node scripts/test.mjs --no-cache [..]         bypass persistent esbuild bundle cache (or set TEST_NO_CACHE=1)
//   node scripts/test.mjs --sourcemap [..]        include inline sourcemaps in test bundles (or set TEST_SOURCEMAP=1)
//   node scripts/test.mjs --list [..]             list matched test files without executing
import { build, version as esbuildVersion } from 'esbuild';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const dir = join(root, 'test');
const cacheRoot = join(root, 'node_modules', '.cache', 'barocss-test');
const CACHE_VERSION = 'v1';
const MAX_CACHE_ENTRIES = 64;

const rawArgs = process.argv.slice(2);
let affected = false;
let listOnly = false;
let noCache = process.env.TEST_NO_CACHE === '1' || process.env.TEST_NO_CACHE === 'true';
let sourcemap = process.env.TEST_SOURCEMAP === '1' || process.env.TEST_SOURCEMAP === 'true';
let concurrency = process.env.TEST_CONCURRENCY ? Number(process.env.TEST_CONCURRENCY) : undefined;
const patterns = [];

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === '--affected') {
    affected = true;
  } else if (arg === '--list') {
    listOnly = true;
  } else if (arg === '--no-cache') {
    noCache = true;
  } else if (arg === '--sourcemap') {
    sourcemap = true;
  } else if (arg.startsWith('--concurrency=')) {
    concurrency = Number(arg.slice('--concurrency='.length));
  } else if ((arg === '--concurrency' || arg === '-j') && i + 1 < rawArgs.length) {
    concurrency = Number(rawArgs[++i]);
  } else {
    patterns.push(arg);
  }
}

const allTests = readdirSync(dir).filter(name => name.endsWith('.test.ts')).sort();

function findAffectedTests() {
  const changed = new Set();
  for (const args of [
    ['diff', '--name-only', 'HEAD'],
    ['diff', '--name-only', '--cached'],
    ['ls-files', '--others', '--exclude-standard'],
  ]) {
    try {
      const out = execFileSync('git', args, { cwd: root, encoding: 'utf8' });
      for (const line of out.split('\n')) if (line.trim()) changed.add(line.trim());
    } catch { /* ignore if outside git */ }
  }
  const matched = new Set();
  const stems = new Set();
  for (const file of changed) {
    const mTest = file.match(/apps\/cad-studio\/test\/([^/]+\.test\.ts)$/);
    if (mTest) matched.add(mTest[1]);
    const mSrc = file.match(/(?:apps\/cad-studio|packages\/barocss-cad-model)\/src\/(?:[^/]+\/)*([^/]+)\.tsx?$/);
    if (mSrc) {
      const base = mSrc[1].toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (base.length >= 3) stems.add(base);
    }
  }
  if (stems.size > 0) {
    for (const name of allTests) {
      const norm = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
      for (const stem of stems) {
        if (norm.includes(stem)) { matched.add(name); break; }
      }
    }
  }
  return [...matched].sort();
}

let tests;
if (affected) {
  tests = findAffectedTests();
  if (patterns.length) tests = tests.filter(name => patterns.some(p => name.includes(p)));
  if (!tests.length) {
    process.stdout.write('No affected cad-studio tests matched current changes.\n');
    process.exit(0);
  }
} else {
  tests = allTests.filter(name => !patterns.length || patterns.some(p => name.includes(p)));
  if (!tests.length) {
    console.error(`no test file matches ${patterns.join(', ')}`);
    process.exit(1);
  }
}

if (listOnly) {
  process.stdout.write(`${tests.length} test files:\n${tests.join('\n')}\n`);
  process.exit(0);
}

function computeBundleKey(testList) {
  const hash = createHash('sha256');
  hash.update(`${CACHE_VERSION}\0esbuild:${esbuildVersion}\0dir:${dir}\0sm:${sourcemap ? 1 : 0}\0`);
  for (const name of testList) hash.update(`${name}\0`);
  return hash.digest('hex').slice(0, 24);
}

function isCacheFresh(cacheDir, testList) {
  const manifestPath = join(cacheDir, 'manifest.json');
  if (!existsSync(manifestPath)) return false;
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return false;
  }
  if (
    manifest?.version !== CACHE_VERSION ||
    manifest?.esbuildVersion !== esbuildVersion ||
    manifest?.sourcemap !== sourcemap ||
    !Array.isArray(manifest?.tests) ||
    manifest.tests.length !== testList.length ||
    manifest.tests.some((t, idx) => t !== testList[idx]) ||
    !Array.isArray(manifest?.inputs) ||
    !Array.isArray(manifest?.outputs)
  ) {
    return false;
  }
  for (const outFile of manifest.outputs) {
    if (!existsSync(join(cacheDir, outFile))) return false;
  }
  for (const entry of manifest.inputs) {
    try {
      const st = statSync(entry.path);
      if (st.mtimeMs !== entry.mtimeMs || st.size !== entry.size) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function buildManifestInputs(metafile) {
  const paths = new Set([
    join(root, 'package.json'),
    join(root, 'tsconfig.json'),
    join(root, '..', '..', 'package.json'),
  ]);
  if (metafile?.inputs) {
    for (const rel of Object.keys(metafile.inputs)) {
      paths.add(resolve(root, rel));
    }
  }
  const inputs = [];
  for (const p of paths) {
    try {
      const st = statSync(p);
      if (st.isFile()) inputs.push({ path: p, mtimeMs: st.mtimeMs, size: st.size });
    } catch { /* ignore virtual/non-file inputs */ }
  }
  return inputs;
}

function pruneCacheEntries() {
  try {
    const entries = readdirSync(cacheRoot, { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.includes('.tmp-'))
      .map(d => {
        const full = join(cacheRoot, d.name);
        try {
          return { full, mtimeMs: statSync(full).mtimeMs };
        } catch {
          return { full, mtimeMs: 0 };
        }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const stale of entries.slice(MAX_CACHE_ENTRIES)) {
      rmSync(stale.full, { recursive: true, force: true });
    }
  } catch { /* best-effort pruning */ }
}

const esbuildBaseOptions = {
  entryPoints: tests.map(name => join(dir, name)),
  absWorkingDir: root,
  bundle: true,
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outExtension: { '.js': '.mjs' },
  sourcemap: sourcemap ? 'inline' : false,
  logLevel: 'warning',
  define: { 'import.meta.dirname': JSON.stringify(dir) },
};

let outDir;
let cleanupDir = null;
let exitCode = 1;

try {
  if (noCache) {
    outDir = mkdtempSync(join(tmpdir(), 'cad-studio-test-'));
    cleanupDir = outDir;
    await build({
      ...esbuildBaseOptions,
      outdir: outDir,
      metafile: false,
    });
  } else {
    mkdirSync(cacheRoot, { recursive: true });
    const bundleKey = computeBundleKey(tests);
    const cacheDir = join(cacheRoot, bundleKey);
    if (isCacheFresh(cacheDir, tests)) {
      outDir = cacheDir;
      try {
        const now = new Date();
        utimesSync(cacheDir, now, now);
      } catch { /* ignore mtime touch failures */ }
    } else {
      const stagingDir = join(cacheRoot, `${bundleKey}.tmp-${process.pid}-${Date.now()}`);
      mkdirSync(stagingDir, { recursive: true });
      try {
        const result = await build({
          ...esbuildBaseOptions,
          outdir: stagingDir,
          metafile: true,
        });
        const expectedOutputs = tests.map(name => name.replace(/\.ts$/, '.mjs'));
        const manifest = {
          version: CACHE_VERSION,
          esbuildVersion,
          sourcemap,
          tests,
          outputs: expectedOutputs,
          inputs: buildManifestInputs(result.metafile),
        };
        writeFileSync(join(stagingDir, 'manifest.json'), JSON.stringify(manifest));
        rmSync(cacheDir, { recursive: true, force: true });
        try {
          renameSync(stagingDir, cacheDir);
          outDir = cacheDir;
        } catch {
          // Another concurrent process may have populated cacheDir; use stagingDir for this run.
          outDir = stagingDir;
          cleanupDir = stagingDir;
        }
        pruneCacheEntries();
      } catch (err) {
        rmSync(stagingDir, { recursive: true, force: true });
        throw err;
      }
    }
  }

  const effectiveConcurrency = Number.isFinite(concurrency) && concurrency > 0
    ? concurrency
    : (tests.length > 1 ? Math.min(4, Math.max(1, availableParallelism() - 1)) : 1);

  const result = spawnSync(
    process.execPath,
    [
      '--test',
      ...(effectiveConcurrency > 1 ? [`--test-concurrency=${effectiveConcurrency}`] : []),
      ...tests.map(name => join(outDir, name.replace(/\.ts$/, '.mjs'))),
    ],
    { stdio: 'inherit', cwd: root },
  );
  exitCode = result.status ?? 1;
} finally {
  if (cleanupDir) {
    rmSync(cleanupDir, { recursive: true, force: true });
  }
}
process.exit(exitCode);
