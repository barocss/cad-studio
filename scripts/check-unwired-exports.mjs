#!/usr/bin/env node
/**
 * BaroCSS CAD Studio Unwired Files & Unused Exports Gate (#1048).
 *
 * Traces static & dynamic ES imports (plus `new URL(..., import.meta.url)` worker URLs
 * and `@/*` tsconfig path aliases) from `apps/cad-studio/src/main.tsx`, worker entry
 * points, and `apps/cad-studio/vite.config.ts` to detect:
 *   1. Production `src/` files unreachable from any runtime entry point.
 *   2. Runtime `export` value symbols declared in reachable files that are never
 *      imported by another reachable production file (excluding entry points).
 *
 * Modes:
 *   - Default (advisory): Prints full summary and exits 0.
 *   - `--base <git-ref>`: CI PR gate — exits 1 if any newly added `src/` file in
 *     `<git-ref>...HEAD` is unreachable from the runtime entry points.
 *   - `--strict`: Full-repo gate — exits 1 if any unreachable `src/` file exists.
 *   - `--strict-exports`: Also fail when unused runtime exports are found (with `--strict`).
 *   - `--json`: Emit machine-readable JSON summary to stdout.
 *   - `--verbose`: List unreachable files and unused export counts.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const SOURCE_EXT_RE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_FILE_RE = /\.(?:test|spec)\.(?:ts|tsx|mts|js|jsx|mjs)$/;
const DECL_FILE_RE = /\.d\.ts$/;
const WORKER_FILE_RE = /\.worker\.(?:ts|tsx|js|mjs)$/;

const RESOLVE_EXTENSIONS = Object.freeze([
  '',
  '.ts',
  '.tsx',
  '.mts',
  '.js',
  '.jsx',
  '.mjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.mjs',
]);

const DEFAULT_SRC_ROOT = 'apps/cad-studio/src';

const DEFAULT_EXTRA_ENTRIES = Object.freeze([
  'apps/cad-studio/src/main.tsx',
  'apps/cad-studio/vite.config.ts',
  'packages/barocss-cad-worker/src/index.ts',
  'packages/barocss-cad-worker/src/engine.worker.ts',
  'packages/barocss-cad-worker/src/analysis.worker.ts',
]);

function toPosix(p) {
  return p.split('\\').join('/');
}

function isProductionSource(relPath) {
  if (!SOURCE_EXT_RE.test(relPath)) return false;
  if (DECL_FILE_RE.test(relPath)) return false;
  if (TEST_FILE_RE.test(relPath)) return false;
  return true;
}

function walkProductionSources(dir, rootDir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.tsbuild') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkProductionSources(full, rootDir, out);
    } else {
      const rel = toPosix(relative(rootDir, full));
      if (isProductionSource(rel)) {
        out.push(full);
      }
    }
  }
  return out;
}

/**
 * Strips single-line and block comments in linear O(n) time while preserving
 * string literals so commented-out imports or exports do not create false edges.
 */
export function stripComments(source) {
  let out = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      out += source.slice(start, i);
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Extracts local module specifiers (relative `./`/`../` and `@/` alias paths)
 * referenced via static import/export, side-effect import, dynamic import(), or
 * `new URL(..., import.meta.url)`. Uses strictly linear-time patterns.
 */
export function extractModuleSpecifiers(rawSource) {
  const code = stripComments(rawSource);
  const specifiers = new Set();

  const patterns = [
    /\bfrom\s*["']((?:\.|@\/)[^"']+)["']/g,
    /\bimport\s+["']((?:\.|@\/)[^"']+)["']/g,
    /\bimport\s*\(\s*["']((?:\.|@\/)[^"']+)["']\s*\)/g,
    /new\s+URL\s*\(\s*["']((?:\.|@\/)[^"']+)["']\s*,\s*import\.meta\.url\s*\)/g,
  ];

  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code)) !== null) {
      specifiers.add(m[1]);
    }
  }
  return [...specifiers];
}

/**
 * Extracts imported runtime binding names mapped to their local specifier.
 * Returns `{ specifier, isStar, names: string[] }[]`.
 */
export function extractImportBindings(rawSource) {
  const code = stripComments(rawSource);
  const results = [];

  const stmtRe = /^\s*(?:import|export)\s+(?:type\s+)?([^;]*?)\s+from\s+["']((?:\.|@\/)[^"']+)["']/gm;
  let m;
  while ((m = stmtRe.exec(code)) !== null) {
    const fullMatch = m[0];
    if (/^\s*(?:import|export)\s+type\s+/.test(fullMatch)) continue;

    const clause = m[1].trim();
    const specifier = m[2];
    if (clause === '*' || /^\*\s+as\s+\w+$/.test(clause)) {
      results.push({ specifier, isStar: true, names: [] });
      continue;
    }

    const names = [];
    const braceStart = clause.indexOf('{');
    const braceEnd = braceStart >= 0 ? clause.indexOf('}', braceStart) : -1;
    if (braceStart >= 0 && braceEnd > braceStart) {
      const inner = clause.slice(braceStart + 1, braceEnd);
      for (const part of inner.split(',')) {
        const cleaned = part.trim();
        if (!cleaned || /^type\s+/.test(cleaned)) continue;
        const orig = cleaned.split(/\s+as\s+/)[0]?.trim();
        if (orig) names.push(orig);
      }
    }

    const beforeBrace = (braceStart >= 0 ? clause.slice(0, braceStart) : clause)
      .replace(/,\s*$/, '')
      .trim();
    if (beforeBrace && !beforeBrace.startsWith('*') && !beforeBrace.includes(' ')) {
      names.push('default');
    }

    results.push({ specifier, isStar: false, names });
  }

  return results;
}

/**
 * Extracts runtime value export names declared in a module (skips type/interface exports).
 */
export function extractRuntimeExports(rawSource) {
  const code = stripComments(rawSource);
  const names = new Set();

  const declRe = /\bexport\s+(?:async\s+)?(?:function|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = declRe.exec(code)) !== null) {
    names.add(m[1]);
  }

  if (/\bexport\s+default\b/.test(code)) {
    names.add('default');
  }

  const listRe = /\bexport\s+\{([^}]+)\}(?!\s*from\b)/g;
  while ((m = listRe.exec(code)) !== null) {
    for (const part of m[1].split(',')) {
      const cleaned = part.trim();
      if (!cleaned || /^type\s+/.test(cleaned)) continue;
      const parts = cleaned.split(/\s+as\s+/);
      const exported = (parts[1] ?? parts[0])?.trim();
      if (exported) names.add(exported);
    }
  }

  return [...names];
}

function resolveLocalImport(fromFile, specifier, srcRootAbs) {
  const base = specifier.startsWith('@/')
    ? resolve(srcRootAbs, specifier.slice(2))
    : resolve(dirname(fromFile), specifier);
  const withoutJsExt = base.endsWith('.js') ? base.slice(0, -3) : base;
  const candidates = [];

  for (const ext of RESOLVE_EXTENSIONS) {
    candidates.push(base + ext);
  }
  if (withoutJsExt !== base) {
    for (const ext of ['.ts', '.tsx', '.mts', '.mjs']) {
      candidates.push(withoutJsExt + ext);
    }
  }

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile() && isProductionSource(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Runs reachability and unused-export analysis for a workspace root.
 */
export function analyzeUnwiredExports(options = {}) {
  const rootDir = resolve(options.rootDir ?? DEFAULT_ROOT);
  const srcRootRel = toPosix(options.srcRoot ?? DEFAULT_SRC_ROOT);
  const srcRootAbs = resolve(rootDir, srcRootRel);

  const allSrcFiles = walkProductionSources(srcRootAbs, rootDir);
  const discoveredWorkers = allSrcFiles.filter((f) => WORKER_FILE_RE.test(f));

  const entryCandidates = options.entries
    ? options.entries.map((e) => resolve(rootDir, e))
    : [...DEFAULT_EXTRA_ENTRIES.map((e) => resolve(rootDir, e)), ...discoveredWorkers];

  const entries = [...new Set(entryCandidates.filter((f) => existsSync(f)))];
  const entrySet = new Set(entries);

  const reachable = new Set();
  const queue = [...entries];
  const usedExportsByFile = new Map();
  const starImportedFiles = new Set();
  const sourceCache = new Map();

  function readCached(file) {
    if (!sourceCache.has(file)) {
      sourceCache.set(file, readFileSync(file, 'utf8'));
    }
    return sourceCache.get(file);
  }

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || reachable.has(current)) continue;
    reachable.add(current);

    let text;
    try {
      text = readCached(current);
    } catch {
      continue;
    }

    for (const spec of extractModuleSpecifiers(text)) {
      const target = resolveLocalImport(current, spec, srcRootAbs);
      if (target && !reachable.has(target)) {
        queue.push(target);
      }
    }

    for (const binding of extractImportBindings(text)) {
      const target = resolveLocalImport(current, binding.specifier, srcRootAbs);
      if (!target) continue;
      if (binding.isStar) {
        starImportedFiles.add(target);
        continue;
      }
      if (!usedExportsByFile.has(target)) {
        usedExportsByFile.set(target, new Set());
      }
      const bucket = usedExportsByFile.get(target);
      for (const name of binding.names) {
        bucket.add(name);
      }
    }
  }

  const unreachableFiles = allSrcFiles
    .filter((f) => !reachable.has(f))
    .map((f) => toPosix(relative(rootDir, f)))
    .sort();

  const unusedExports = [];
  for (const file of allSrcFiles) {
    if (!reachable.has(file)) continue;
    if (entrySet.has(file) || starImportedFiles.has(file)) continue;
    const declared = extractRuntimeExports(readCached(file));
    if (declared.length === 0) continue;
    const used = usedExportsByFile.get(file) ?? new Set();
    const unused = declared.filter((name) => !used.has(name));
    if (unused.length > 0) {
      unusedExports.push({
        file: toPosix(relative(rootDir, file)),
        symbols: unused.sort(),
      });
    }
  }

  unusedExports.sort((a, b) => a.file.localeCompare(b.file));

  return {
    rootDir,
    srcRoot: srcRootRel,
    entries: entries.map((f) => toPosix(relative(rootDir, f))).sort(),
    totalSourceFiles: allSrcFiles.length,
    reachableSourceFiles: allSrcFiles.length - unreachableFiles.length,
    unreachableFiles,
    unusedExports,
    unusedExportSymbolCount: unusedExports.reduce((sum, item) => sum + item.symbols.length, 0),
  };
}

function getAddedFilesSince(rootDir, baseRef, srcRootRel) {
  let output;
  try {
    output = execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=A', `${baseRef}...HEAD`, '--', srcRootRel],
      { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (err) {
    const stderr = String(err?.stderr ?? '');
    if (!stderr.includes('no merge base')) throw err;
    // Shallow CI checkouts (depth=1 on HEAD) lack a merge base; compare baseRef directly to HEAD.
    output = execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=A', baseRef, 'HEAD', '--', srcRootRel],
      { cwd: rootDir, encoding: 'utf8' },
    );
  }
  return output
    .split(/\r?\n/)
    .map((line) => toPosix(line.trim()))
    .filter((line) => line.length > 0 && isProductionSource(line));
}

function parseArgs(argv) {
  const opts = {
    rootDir: DEFAULT_ROOT,
    srcRoot: DEFAULT_SRC_ROOT,
    baseRef: null,
    strict: false,
    strictExports: false,
    json: false,
    verbose: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--base' && argv[i + 1]) {
      opts.baseRef = argv[++i];
    } else if (arg === '--src-root' && argv[i + 1]) {
      opts.srcRoot = argv[++i];
    } else if (arg === '--root' && argv[i + 1]) {
      opts.rootDir = argv[++i];
    } else if (arg === '--strict') {
      opts.strict = true;
    } else if (arg === '--strict-exports') {
      opts.strictExports = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--verbose') {
      opts.verbose = true;
    }
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const report = analyzeUnwiredExports({
    rootDir: opts.rootDir,
    srcRoot: opts.srcRoot,
  });

  const unreachableSet = new Set(report.unreachableFiles);
  let addedUnreachable = [];
  if (opts.baseRef) {
    const addedFiles = getAddedFilesSince(report.rootDir, opts.baseRef, report.srcRoot);
    addedUnreachable = addedFiles.filter((file) => unreachableSet.has(file));
  }

  const shouldFail =
    (opts.baseRef !== null && addedUnreachable.length > 0) ||
    (opts.strict && report.unreachableFiles.length > 0) ||
    (opts.strict && opts.strictExports && report.unusedExportSymbolCount > 0);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ...report,
          addedUnreachable,
          ok: !shouldFail,
        },
        null,
        2,
      ),
    );
    process.exit(shouldFail ? 1 : 0);
  }

  const ratio =
    report.totalSourceFiles > 0
      ? ((report.unreachableFiles.length / report.totalSourceFiles) * 100).toFixed(1)
      : '0.0';

  if (shouldFail) {
    console.error('[check-unwired-exports] FAILED:');
    if (addedUnreachable.length > 0) {
      console.error(
        `  - ${addedUnreachable.length} newly added file(s) since ${opts.baseRef} are unreachable from runtime entry points:`,
      );
      for (const file of addedUnreachable) {
        console.error(`      * ${file}`);
      }
    } else if (opts.strict && report.unreachableFiles.length > 0) {
      console.error(`  - ${report.unreachableFiles.length} unreachable file(s) in ${report.srcRoot}:`);
      for (const file of report.unreachableFiles) {
        console.error(`      * ${file}`);
      }
    }
    if (opts.strict && opts.strictExports && report.unusedExportSymbolCount > 0) {
      console.error(`  - ${report.unusedExportSymbolCount} unused runtime export symbol(s) detected.`);
    }
    process.exit(1);
  }

  console.log(
    `[check-unwired-exports] OK · ${report.entries.length} entries · ` +
      `${report.reachableSourceFiles}/${report.totalSourceFiles} reachable · ` +
      `${report.unreachableFiles.length} unreachable (${ratio}%) · ` +
      `${report.unusedExportSymbolCount} unused runtime exports`,
  );

  if (opts.verbose && report.unreachableFiles.length > 0) {
    console.log('  Unreachable production files:');
    for (const file of report.unreachableFiles) {
      console.log(`    - ${file}`);
    }
  }
  if (opts.verbose && report.unusedExports.length > 0) {
    console.log('  Top files with unused runtime exports:');
    for (const item of report.unusedExports.slice(0, 20)) {
      console.log(`    - ${item.file} (${item.symbols.length}): ${item.symbols.join(', ')}`);
    }
  }
}

const isDirectExecution =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  main();
}
