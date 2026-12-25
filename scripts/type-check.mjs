/* eslint-disable no-console */
// Parallel DAG workspace type-checker for barocss/cad-studio with declaration boundaries,
// incremental .tsbuildinfo, and deterministic SHA-256 content-hash task caching.
//
// Why this exists:
// - Studio-internal packages (`@barocss/studio-ui`, `@barocss/cad-model`, `@barocss/cad-worker`)
//   export raw `./src/*.ts` for Vite and esbuild.
// - Running `tsc --noEmit` independently in each app causes all 5 downstream consumers of
//   `@barocss/cad-model` to re-parse and re-typecheck `packages/barocss-cad-model/src/**/*.ts`
//   over and over (~11 min on 2-core CI runners).
// - This orchestrator emits `.d.ts` declarations for the 3 Studio-internal libraries into
//   `.tsbuild/types/<pkg>/` once, caches them by SHA-256 content digest, and checks all 4
//   downstream apps/CLI in parallel against those emitted `.d.ts` boundaries (while the 11
//   published MIT SDKs resolve directly from pre-built `node_modules/@barocss/*/dist/*.d.ts`).
//
// Usage:
//   node scripts/type-check.mjs [--concurrency=N] [--clean] [--no-cache] [--tsc] [--model-tests-bench]
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const TSBUILD_DIR = join(REPO_ROOT, '.tsbuild');
const CONFIGS_DIR = join(TSBUILD_DIR, 'configs');
const TYPES_DIR = join(TSBUILD_DIR, 'types');
const INFO_DIR = join(TSBUILD_DIR, 'info');

const DIGEST_VERSION = 'v2';
const SKIP_WALK_DIRS = new Set(['node_modules', 'dist', '.tsbuild', '.git']);
const PRUNE_CANDIDATE_EXTS = Object.freeze(['.ts', '.tsx', '.d.ts', '.mts', '.d.mts', '.cts', '.d.cts']);
const LARGE_HEAP_ARGS = Object.freeze(['--max-old-space-size=6144']);

const require = createRequire(join(REPO_ROOT, 'package.json'));
const TSC_BIN = require.resolve('typescript/bin/tsc');
const ts = require('typescript');
let TSGO_BIN = null;
let TSGO_VERSION = null;
try {
  const tsgoPkgPath = require.resolve('@typescript/native-preview/package.json');
  const tsgoPkg = JSON.parse(readFileSync(tsgoPkgPath, 'utf8'));
  const candidate = join(dirname(tsgoPkgPath), 'bin', 'tsgo');
  if (existsSync(candidate)) {
    TSGO_BIN = candidate;
    TSGO_VERSION = tsgoPkg.version ?? 'unknown';
  }
} catch {
  // @typescript/native-preview is optional; fall back to tsc
}

const toPosix = p => (sep === '/' ? p : p.split(sep).join('/'));

/**
 * Studio-internal workspace libraries that emit `.d.ts` declarations into `.tsbuild/types/<id>/`.
 * All 13 external MIT SDK packages (including `@barocss/cad-model` and `@barocss/cad-cli`)
 * resolve directly from `node_modules/@barocss/<sdk>/dist`.
 */
const LIBRARIES = Object.freeze([
  { id: 'barocss-studio-ui', dir: 'packages/barocss-studio-ui', tsconfig: 'tsconfig.json', deps: [] },
  { id: 'barocss-cad-worker', dir: 'packages/barocss-cad-worker', tsconfig: 'tsconfig.json', deps: [] },
  { id: 'studio-plugin-labs-cae-showcase', dir: 'packages/studio-plugin-labs-cae-showcase', tsconfig: 'tsconfig.json', deps: ['barocss-studio-ui'] },
  { id: 'studio-plugin-labs-kernel-qa', dir: 'packages/studio-plugin-labs-kernel-qa', tsconfig: 'tsconfig.json', deps: ['barocss-studio-ui'] },
]);

/**
 * Leaf/app type-check tasks (`noEmit: true`) that consume emitted `.d.ts` from upstream Studio libraries.
 */
const CHECKS = Object.freeze([
  { id: 'cad-studio', dir: 'apps/cad-studio', tsconfig: 'tsconfig.json', deps: ['barocss-cad-worker', 'barocss-studio-ui', 'studio-plugin-labs-cae-showcase', 'studio-plugin-labs-kernel-qa'], nodeArgs: LARGE_HEAP_ARGS },
  { id: 'casual-studio', dir: 'apps/casual-studio', tsconfig: 'tsconfig.json', deps: ['barocss-cad-worker'] },
  { id: 'cad-viewer', dir: 'apps/cad-viewer', tsconfig: 'tsconfig.json', deps: ['barocss-studio-ui'] },
]);

const LIB_BY_ID = new Map(LIBRARIES.map(lib => [lib.id, lib]));

function parseArgs(argv) {
  let clean = false;
  let noCache = false;
  let modelTestsBench = false;
  let engine = process.env.TYPECHECK_ENGINE === 'tsc' ? 'tsc' : (TSGO_BIN ? 'tsgo' : 'tsc');
  let concurrency = process.env.TYPECHECK_CONCURRENCY ? Number(process.env.TYPECHECK_CONCURRENCY) : undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--clean') {
      clean = true;
    } else if (arg === '--no-cache') {
      noCache = true;
    } else if (arg === '--tsc') {
      engine = 'tsc';
    } else if (arg === '--tsgo') {
      if (!TSGO_BIN) {
        console.error('type-check: --tsgo requested but @typescript/native-preview is not installed');
        process.exit(2);
      }
      engine = 'tsgo';
    } else if (arg === '--model-tests-bench') {
      modelTestsBench = true;
    } else if (arg.startsWith('--concurrency=')) {
      concurrency = Number(arg.slice('--concurrency='.length));
    } else if ((arg === '--concurrency' || arg === '-j') && i + 1 < argv.length) {
      concurrency = Number(argv[++i]);
    } else {
      console.error(`type-check: unknown argument "${arg}"`);
      process.exit(2);
    }
  }
  const effectiveConcurrency = Number.isInteger(concurrency) && concurrency > 0
    ? concurrency
    : Math.max(1, Math.min(4, availableParallelism()));
  return { clean, noCache, modelTestsBench, engine, concurrency: effectiveConcurrency };
}

/** Recursively collect transitive upstream library IDs (excluding self). */
function transitiveDeps(deps) {
  const seen = new Set();
  const visit = id => {
    if (seen.has(id)) return;
    seen.add(id);
    const lib = LIB_BY_ID.get(id);
    if (lib) for (const d of lib.deps) visit(d);
  };
  for (const d of deps) visit(d);
  return [...seen].sort();
}

function readTsConfigObject(filePath) {
  const raw = readFileSync(filePath, 'utf8');
  const parsed = ts.parseConfigFileTextToJson(filePath, raw);
  if (parsed.error) {
    throw new Error(`Failed to parse ${filePath}: ${ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')}`);
  }
  const cfg = parsed.config ?? {};
  if (typeof cfg.extends === 'string') {
    const parentPath = resolve(dirname(filePath), cfg.extends);
    const parent = readTsConfigObject(parentPath);
    return {
      ...parent,
      ...cfg,
      compilerOptions: {
        ...(parent.compilerOptions ?? {}),
        ...(cfg.compilerOptions ?? {}),
      },
    };
  }
  return cfg;
}

function collectTsConfigChain(filePath, out = []) {
  const abs = resolve(filePath);
  if (!existsSync(abs) || out.includes(abs)) return out;
  out.push(abs);
  const raw = readFileSync(abs, 'utf8');
  const parsed = ts.parseConfigFileTextToJson(abs, raw);
  const cfg = parsed.config ?? {};
  if (typeof cfg.extends === 'string') {
    collectTsConfigChain(resolve(dirname(abs), cfg.extends), out);
  }
  return out;
}

function relativePosix(fromDir, toPath) {
  const rel = toPosix(relative(fromDir, toPath));
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function buildLibraryPaths(lib, pathBaseDir) {
  const pkgRoot = join(REPO_ROOT, lib.dir);
  const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
  const pkgName = manifest.name;
  const exportsField = manifest.exports ?? {};
  const typesRoot = join(TYPES_DIR, lib.id);
  const paths = {};

  for (const [subpath, entry] of Object.entries(exportsField)) {
    const rawTarget = typeof entry === 'string'
      ? entry
      : (entry?.types ?? entry?.import ?? entry?.default ?? null);
    if (typeof rawTarget !== 'string' || !rawTarget.startsWith('./')) continue;

    const spec = subpath === '.' ? pkgName : `${pkgName}/${subpath.slice(2)}`;
    if (rawTarget.startsWith('./src/')) {
      const inner = rawTarget.slice('./src/'.length);
      if (/\.(?:tsx?|mts|cts)$/.test(inner)) {
        const dtsInner = inner
          .replace(/\.mts$/, '.d.mts')
          .replace(/\.cts$/, '.d.cts')
          .replace(/\.tsx?$/, '.d.ts');
        if (subpath === './*' && dtsInner === '*.d.ts') {
          paths[spec] = [
            relativePosix(pathBaseDir, join(typesRoot, '*.d.ts')),
            relativePosix(pathBaseDir, join(typesRoot, '*/index.d.ts')),
          ];
        } else {
          paths[spec] = [relativePosix(pathBaseDir, join(typesRoot, dtsInner))];
        }
      } else {
        paths[spec] = [relativePosix(pathBaseDir, join(pkgRoot, rawTarget))];
      }
    } else {
      paths[spec] = [relativePosix(pathBaseDir, join(pkgRoot, rawTarget))];
    }
  }
  return paths;
}

function pruneStaleDeclarations(srcDir, typesDir) {
  if (!existsSync(typesDir)) return;
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(typesDir, full);
      let stem = null;
      if (rel.endsWith('.d.ts')) stem = rel.slice(0, -'.d.ts'.length);
      else if (rel.endsWith('.d.mts')) stem = rel.slice(0, -'.d.mts'.length);
      else if (rel.endsWith('.d.cts')) stem = rel.slice(0, -'.d.cts'.length);
      if (stem === null) continue;
      if (!PRUNE_CANDIDATE_EXTS.some(ext => existsSync(join(srcDir, `${stem}${ext}`)))) {
        rmSync(full, { force: true });
      }
    }
  };
  walk(typesDir);
}

function writeIfChanged(filePath, content) {
  if (existsSync(filePath) && readFileSync(filePath, 'utf8') === content) return;
  writeFileSync(filePath, content, 'utf8');
}

function collectFilesRecursively(dir, filterFn = null, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_WALK_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursively(full, filterFn, out);
    } else if (entry.isFile() && (!filterFn || filterFn(full, entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function computeGlobalEnvHash(engine) {
  const hash = createHash('sha256');
  const engineVer = engine === 'tsgo' ? `tsgo:${TSGO_VERSION}` : `tsc:${ts.version}`;
  hash.update(`version:${DIGEST_VERSION}\0engine:${engineVer}\0`);
  for (const rootFile of ['package.json', 'pnpm-lock.yaml']) {
    const full = join(REPO_ROOT, rootFile);
    if (existsSync(full)) {
      hash.update(`${rootFile}\0`);
      hash.update(readFileSync(full));
      hash.update('\0');
    }
  }
  return hash.digest('hex');
}

function computeLibraryOutputDigest(lib) {
  const typesDir = join(TYPES_DIR, lib.id);
  const files = collectFilesRecursively(typesDir).sort();
  if (files.length === 0) return null;
  const hash = createHash('sha256');
  for (const full of files) {
    hash.update(toPosix(relative(typesDir, full)));
    hash.update('\0');
    hash.update(readFileSync(full));
    hash.update('\0');
  }
  const srcJsonFiles = collectFilesRecursively(join(REPO_ROOT, lib.dir, 'src'), (_, name) => name.endsWith('.json')).sort();
  for (const full of srcJsonFiles) {
    hash.update(`asset:${toPosix(relative(REPO_ROOT, full))}\0`);
    hash.update(readFileSync(full));
    hash.update('\0');
  }
  return hash.digest('hex');
}

function computeTaskInputDigest(task, configPath, globalEnvHash, depOutputDigests) {
  const pkgRoot = join(REPO_ROOT, task.dir);
  const baseTsconfigPath = join(pkgRoot, task.tsconfig);
  const hash = createHash('sha256');
  hash.update(`env:${globalEnvHash}\0task:${task.taskKey}\0kind:${task.kind}\0`);

  const configFiles = [
    configPath,
    join(pkgRoot, 'package.json'),
    ...collectTsConfigChain(baseTsconfigPath),
  ];
  for (const file of configFiles) {
    if (!existsSync(file)) continue;
    hash.update(`cfg:${toPosix(relative(REPO_ROOT, file))}\0`);
    hash.update(readFileSync(file));
    hash.update('\0');
  }

  const rawBase = ts.parseConfigFileTextToJson(baseTsconfigPath, readFileSync(baseTsconfigPath, 'utf8'));
  const parsed = ts.parseJsonConfigFileContent(rawBase.config ?? {}, ts.sys, pkgRoot, undefined, baseTsconfigPath);
  const inputSet = new Set();
  for (const f of parsed.fileNames) {
    const abs = resolve(f);
    const rel = toPosix(relative(REPO_ROOT, abs));
    if (rel.includes('/node_modules/') || rel.startsWith('.tsbuild/')) continue;
    inputSet.add(abs);
  }
  for (const jsonFile of collectFilesRecursively(join(pkgRoot, 'src'), (_, name) => name.endsWith('.json'))) {
    inputSet.add(resolve(jsonFile));
  }

  const sortedInputs = [...inputSet].sort((a, b) => toPosix(relative(REPO_ROOT, a)).localeCompare(toPosix(relative(REPO_ROOT, b))));
  for (const file of sortedInputs) {
    if (!existsSync(file)) continue;
    hash.update(`src:${toPosix(relative(REPO_ROOT, file))}\0`);
    hash.update(readFileSync(file));
    hash.update('\0');
  }

  for (const depId of transitiveDeps(task.deps)) {
    const depDigest = depOutputDigests.get(depId);
    if (!depDigest) return null;
    hash.update(`dep:${depId}:${depDigest}\0`);
  }

  return hash.digest('hex');
}

function digestFilePath(taskKey) {
  return join(INFO_DIR, `${taskKey}.digest.json`);
}

function readSavedDigest(taskKey) {
  const path = digestFilePath(taskKey);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed?.version !== DIGEST_VERSION || typeof parsed.inputHash !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function generateTaskConfig(task, engine) {
  const pkgRoot = join(REPO_ROOT, task.dir);
  const baseTsconfigPath = join(pkgRoot, task.tsconfig);
  const baseCfg = readTsConfigObject(baseTsconfigPath);
  const baseOpts = baseCfg.compilerOptions ?? {};

  const hasBaseUrl = typeof baseOpts.baseUrl === 'string';
  const pathBaseDir = hasBaseUrl ? resolve(pkgRoot, baseOpts.baseUrl) : CONFIGS_DIR;

  const mergedPaths = {};
  if (baseOpts.paths && typeof baseOpts.paths === 'object') {
    for (const [key, targets] of Object.entries(baseOpts.paths)) {
      if (key === '@barocss' || key.startsWith('@barocss/')) continue;
      mergedPaths[key] = targets.map(t => relativePosix(pathBaseDir, resolve(hasBaseUrl ? pathBaseDir : pkgRoot, t)));
    }
  }

  for (const depId of transitiveDeps(task.deps)) {
    const depLib = LIB_BY_ID.get(depId);
    Object.assign(mergedPaths, buildLibraryPaths(depLib, pathBaseDir));
  }

  const compilerOptions = {
    incremental: true,
    tsBuildInfoFile: relativePosix(CONFIGS_DIR, join(INFO_DIR, `${task.taskKey}.${engine}.tsbuildinfo`)),
  };

  if (!baseOpts.typeRoots) {
    const pkgTypeRoots = [
      join(pkgRoot, 'node_modules/@types'),
      join(REPO_ROOT, 'node_modules/@types'),
    ].filter(existsSync).map(p => relativePosix(CONFIGS_DIR, p));
    if (pkgTypeRoots.length > 0) {
      compilerOptions.typeRoots = pkgTypeRoots;
    }
  }

  const extraTypeFiles = [];
  if (Array.isArray(baseOpts.types) && baseOpts.types.some(t => t.includes('/'))) {
    const keptTypes = [];
    for (const t of baseOpts.types) {
      if (!t.includes('/')) {
        keptTypes.push(t);
        continue;
      }
      const candidates = [
        join(pkgRoot, 'node_modules', `${t}.d.ts`),
        join(REPO_ROOT, 'node_modules', `${t}.d.ts`),
      ];
      const found = candidates.find(existsSync);
      if (found) extraTypeFiles.push(relativePosix(CONFIGS_DIR, found));
      else keptTypes.push(t);
    }
    compilerOptions.types = keptTypes;
  }

  if (hasBaseUrl) {
    compilerOptions.baseUrl = relativePosix(CONFIGS_DIR, pathBaseDir);
  }
  if (Object.keys(mergedPaths).length > 0) {
    compilerOptions.paths = mergedPaths;
  }

  if (task.kind === 'emit') {
    compilerOptions.noEmit = false;
    compilerOptions.declaration = true;
    compilerOptions.emitDeclarationOnly = true;
    compilerOptions.rootDir = relativePosix(CONFIGS_DIR, join(pkgRoot, 'src'));
    compilerOptions.outDir = relativePosix(CONFIGS_DIR, join(TYPES_DIR, task.id));
  } else {
    compilerOptions.noEmit = true;
    compilerOptions.declaration = false;
    compilerOptions.emitDeclarationOnly = false;
  }

  const config = {
    extends: relativePosix(CONFIGS_DIR, baseTsconfigPath),
    compilerOptions,
    ...(extraTypeFiles.length > 0 ? { files: extraTypeFiles } : {}),
  };

  const configPath = join(CONFIGS_DIR, `${task.taskKey}.tsconfig.json`);
  writeIfChanged(configPath, JSON.stringify(config, null, 2) + '\n');
  return configPath;
}

function runTsc(task, configPath, engine) {
  return new Promise(resolvePromise => {
    const started = performance.now();
    const isTsgo = engine === 'tsgo' && TSGO_BIN;
    const bin = isTsgo ? TSGO_BIN : TSC_BIN;
    const nodeArgs = isTsgo ? [] : (task.nodeArgs ?? []);
    const child = spawn(process.execPath, [...nodeArgs, bin, '-p', configPath, '--pretty', 'false'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.on('close', code => {
      resolvePromise({
        task,
        code: code ?? 1,
        durationMs: performance.now() - started,
        output: output.trim(),
      });
    });
  });
}

async function main() {
  const { clean, noCache, engine, concurrency } = parseArgs(process.argv.slice(2));
  if (clean) {
    rmSync(TSBUILD_DIR, { recursive: true, force: true });
  }
  mkdirSync(CONFIGS_DIR, { recursive: true });
  mkdirSync(TYPES_DIR, { recursive: true });
  mkdirSync(INFO_DIR, { recursive: true });

  const checks = CHECKS;
  const libraries = LIBRARIES;
  const tasks = [
    ...libraries.map(lib => ({ ...lib, kind: 'emit', taskKey: `emit-${lib.id}`, depKeys: lib.deps.map(d => `emit-${d}`) })),
    ...checks.map(chk => ({ ...chk, kind: 'check', taskKey: `check-${chk.id}`, depKeys: chk.deps.map(d => `emit-${d}`) })),
  ];

  const dependentsCount = new Map(tasks.map(t => [t.taskKey, 0]));
  const taskByKey = new Map(tasks.map(t => [t.taskKey, t]));
  for (const t of tasks) {
    const visited = new Set();
    const markAncestors = key => {
      for (const dep of taskByKey.get(key).depKeys) {
        if (visited.has(dep)) continue;
        visited.add(dep);
        dependentsCount.set(dep, (dependentsCount.get(dep) ?? 0) + 1);
        markAncestors(dep);
      }
    };
    markAncestors(t.taskKey);
  }

  for (const lib of libraries) {
    const libTypesDir = join(TYPES_DIR, lib.id);
    mkdirSync(libTypesDir, { recursive: true });
    pruneStaleDeclarations(join(REPO_ROOT, lib.dir, 'src'), libTypesDir);
    // Mirror the library's own node_modules inside .tsbuild/types/<id>/ so emitted .d.ts files
    // resolve pnpm-isolated peer/external SDK imports (e.g. @barocss/cad, react, @radix-ui/*).
    const srcNodeModules = join(REPO_ROOT, lib.dir, 'node_modules');
    const linkPath = join(libTypesDir, 'node_modules');
    if (existsSync(srcNodeModules)) {
      let needsLink = true;
      try {
        lstatSync(linkPath);
        if (!existsSync(linkPath)) {
          rmSync(linkPath, { force: true });
        } else {
          needsLink = false;
        }
      } catch {
        needsLink = true;
      }
      if (needsLink) {
        const target = process.platform === 'win32' ? srcNodeModules : relative(libTypesDir, srcNodeModules);
        symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      }
    }
  }

  const configPaths = new Map();
  for (const task of tasks) {
    configPaths.set(task.taskKey, generateTaskConfig(task, engine));
  }

  const globalEnvHash = computeGlobalEnvHash(engine);
  const depOutputDigests = new Map();

  const totalStarted = performance.now();
  const completed = new Set();
  const failed = [];
  const running = new Set();
  const pending = new Set(tasks.map(t => t.taskKey));
  let cacheHits = 0;

  const readyQueue = () => [...pending]
    .filter(key => taskByKey.get(key).depKeys.every(dep => completed.has(dep)))
    .sort((a, b) => {
      const diff = (dependentsCount.get(b) ?? 0) - (dependentsCount.get(a) ?? 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

  console.log(`type-check: running ${tasks.length} tasks (engine=${engine}, concurrency=${concurrency}${noCache ? ', no-cache' : ''})`);

  await new Promise(resolveAll => {
    const schedule = () => {
      while (failed.length === 0) {
        let progressedSynchronously = false;
        for (const key of readyQueue()) {
          const task = taskByKey.get(key);
          const configPath = configPaths.get(key);
          const inputHash = computeTaskInputDigest(task, configPath, globalEnvHash, depOutputDigests);

          if (!noCache && inputHash) {
            const saved = readSavedDigest(task.taskKey);
            const buildInfoExists = existsSync(join(INFO_DIR, `${task.taskKey}.${engine}.tsbuildinfo`));
            if (saved && saved.inputHash === inputHash && buildInfoExists) {
              if (task.kind === 'emit') {
                const currentOutputHash = computeLibraryOutputDigest(task);
                if (currentOutputHash && currentOutputHash === saved.outputHash) {
                  pending.delete(key);
                  completed.add(key);
                  depOutputDigests.set(task.id, currentOutputHash);
                  cacheHits++;
                  console.log(`  hit  ${task.taskKey.padEnd(30)} 0.0s`);
                  progressedSynchronously = true;
                  continue;
                }
              } else {
                pending.delete(key);
                completed.add(key);
                cacheHits++;
                console.log(`  hit  ${task.taskKey.padEnd(30)} 0.0s`);
                progressedSynchronously = true;
                continue;
              }
            }
          }

          if (running.size >= concurrency) continue;
          pending.delete(key);
          running.add(key);
          runTsc(task, configPath, engine).then(result => {
            running.delete(key);
            const secs = (result.durationMs / 1000).toFixed(1);
            if (result.code === 0) {
              completed.add(key);
              const outputHash = task.kind === 'emit' ? computeLibraryOutputDigest(task) : null;
              if (outputHash) {
                depOutputDigests.set(task.id, outputHash);
              }
              if (inputHash) {
                writeIfChanged(
                  digestFilePath(task.taskKey),
                  JSON.stringify({ version: DIGEST_VERSION, inputHash, outputHash }, null, 2) + '\n',
                );
              }
              console.log(`  ok   ${task.taskKey.padEnd(30)} ${secs}s`);
            } else {
              failed.push(result);
              console.error(`  FAIL ${task.taskKey.padEnd(30)} ${secs}s`);
              if (result.output) console.error(result.output);
            }
            schedule();
          });
        }
        if (!progressedSynchronously) break;
      }
      if (running.size === 0) resolveAll();
    };
    schedule();
  });

  const totalSecs = ((performance.now() - totalStarted) / 1000).toFixed(1);
  if (failed.length > 0) {
    console.error(`type-check: ${failed.length} task(s) failed in ${totalSecs}s`);
    process.exit(1);
  }
  if (completed.size !== tasks.length) {
    console.error(`type-check: completed ${completed.size}/${tasks.length} tasks (check DAG for cycles)`);
    process.exit(1);
  }
  console.log(`type-check: all ${tasks.length} tasks passed in ${totalSecs}s (${cacheHits} cached)`);
}

await main();
