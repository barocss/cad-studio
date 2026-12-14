#!/usr/bin/env node
/**
 * BaroCSS CAD 13-Package SDK Absorption & Subpath Coverage Auditor.
 *
 * Verifies:
 *   1. All 13 MIT `@barocss/*` SDK packages are present in the monorepo dependency graph.
 *   2. `docs/SDK_ABSORPTION_SPEC.md` tracks every one of the 13 packages with explicit status markers.
 *   3. Reports live subpath import telemetry across `apps/` and `packages/` so newly published SDK
 *      capabilities are continuously tracked and absorbed into Studio UI.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

const ALL_13_SDK_PACKAGES = Object.freeze([
  '@barocss/cad',
  '@barocss/cad-model',
  '@barocss/cad-cli',
  '@barocss/cad-projection',
  '@barocss/cad-interop',
  '@barocss/cad-react',
  '@barocss/viewer',
  '@barocss/gpu',
  '@barocss/cad-frames',
  '@barocss/cad-sheet',
  '@barocss/cad-parts',
  '@barocss/cad-cae',
  '@barocss/physics',
]);

const SEARCH_ROOTS = Object.freeze([
  'apps/cad-studio/src',
  'apps/cad-viewer/src',
  'apps/casual-studio/src',
  'packages/barocss-cad-worker/src',
  'packages/barocss-studio-ui/src',
  'packages/studio-plugin-labs-cae-showcase/src',
  'packages/studio-plugin-labs-kernel-qa/src',
]);

function walkSource(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walkSource(full, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry)) out.push(full);
  }
  return out;
}

function findInstalledPkgJson(pkgName) {
  const rel = join('node_modules', ...pkgName.split('/'), 'package.json');
  const candidates = [
    join(root, rel),
    join(root, 'apps/cad-studio', rel),
    join(root, 'apps/cad-viewer', rel),
    join(root, 'apps/casual-studio', rel),
    join(root, 'packages/barocss-cad-worker', rel),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return JSON.parse(readFileSync(candidate, 'utf8'));
    }
  }
  const pnpmDir = join(root, 'node_modules/.pnpm');
  if (existsSync(pnpmDir)) {
    const prefix = `${pkgName.replace('/', '+')}@`;
    const matches = [];
    for (const entry of readdirSync(pnpmDir)) {
      if (!entry.startsWith(prefix)) continue;
      const nested = join(pnpmDir, entry, 'node_modules', ...pkgName.split('/'), 'package.json');
      if (existsSync(nested)) {
        matches.push(JSON.parse(readFileSync(nested, 'utf8')));
      }
    }
    if (matches.length > 0) {
      matches.sort((a, b) => {
        const av = String(a.version);
        const bv = String(b.version);
        const aBase = av.split('-')[0];
        const bBase = bv.split('-')[0];
        const baseCmp = bBase.localeCompare(aBase, undefined, { numeric: true });
        if (baseCmp !== 0) return baseCmp;
        const aPre = av.includes('-') ? 1 : 0;
        const bPre = bv.includes('-') ? 1 : 0;
        if (aPre !== bPre) return aPre - bPre;
        return bv.localeCompare(av, undefined, { numeric: true });
      });
      return matches[0];
    }
  }
  return null;
}

const errors = [];
const specPath = join(root, 'docs/SDK_ABSORPTION_SPEC.md');
if (!existsSync(specPath)) {
  errors.push('Missing docs/SDK_ABSORPTION_SPEC.md');
}
const specText = existsSync(specPath) ? readFileSync(specPath, 'utf8') : '';

const importedSpecifiers = new Set();
const IMPORT_RE = /(?:from\s+['"]|import\(\s*['"])(@barocss\/[^'"]+)['"]/g;
for (const relRoot of SEARCH_ROOTS) {
  for (const file of walkSource(join(root, relRoot))) {
    const text = readFileSync(file, 'utf8');
    let match;
    while ((match = IMPORT_RE.exec(text)) !== null) {
      importedSpecifiers.add(match[1]);
    }
  }
}

let totalSubpaths = 0;
let absorbedSubpaths = 0;
const rows = [];

for (const pkgName of ALL_13_SDK_PACKAGES) {
  const pj = findInstalledPkgJson(pkgName);
  if (!pj) {
    errors.push(`SDK package ${pkgName} is not installed in workspace node_modules.`);
    continue;
  }
  if (!specText.includes(pkgName)) {
    errors.push(`docs/SDK_ABSORPTION_SPEC.md must document ${pkgName}.`);
  }
  const exportsObj = pj.exports && typeof pj.exports === 'object' ? pj.exports : { '.': {} };
  const publicSubpaths = Object.keys(exportsObj).filter(k => !k.includes('*'));
  totalSubpaths += publicSubpaths.length;

  let usedCount = 0;
  for (const sp of publicSubpaths) {
    const fullSpec = sp === '.' ? pkgName : `${pkgName}/${sp.slice(2)}`;
    if (importedSpecifiers.has(fullSpec) || [...importedSpecifiers].some(s => s.startsWith(`${fullSpec}/`))) {
      usedCount++;
    }
  }
  absorbedSubpaths += usedCount;
  rows.push({ pkgName, version: pj.version, usedCount, total: publicSubpaths.length });
}

if (errors.length > 0) {
  console.error('[check-sdk-absorption] FAILED:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `[check-sdk-absorption] OK · ${rows.length}/13 MIT SDK packages verified · ` +
  `subpaths imported in Studio: ${absorbedSubpaths}/${totalSubpaths}`,
);
if (process.argv.includes('--verbose')) {
  for (const r of rows) {
    console.log(`  - ${r.pkgName.padEnd(26)} @ ${r.version.padEnd(14)} subpaths: ${r.usedCount}/${r.total}`);
  }
}
