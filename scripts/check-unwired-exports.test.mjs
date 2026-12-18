import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  analyzeUnwiredExports,
  extractImportBindings,
  extractModuleSpecifiers,
  extractRuntimeExports,
  stripComments,
} from './check-unwired-exports.mjs';

function withTempWorkspace(setupFn) {
  const dir = mkdtempSync(join(tmpdir(), 'cad-studio-unwired-'));
  try {
    setupFn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

test('stripComments removes line and block comments while keeping string literals', () => {
  const input = `
    // import './ghost';
    /* export const dead = 1; */
    import './real';
    const literal = 'keep//slashes';
  `;
  const stripped = stripComments(input);
  assert.doesNotMatch(stripped, /ghost/);
  assert.doesNotMatch(stripped, /dead/);
  assert.match(stripped, /import '\.\/real'/);
  assert.match(stripped, /keep\/\/slashes/);
});

test('extractModuleSpecifiers detects static, dynamic, re-export, and worker URL edges', () => {
  const code = `
    import { a } from './alpha';
    export { b } from './beta';
    import './sideEffect';
    const lazy = () => import('./lazyMod');
    const worker = new Worker(new URL('./workers/calc.worker.ts', import.meta.url));
    // import './commented';
  `;
  const specs = extractModuleSpecifiers(code).sort();
  assert.deepEqual(specs, ['./alpha', './beta', './lazyMod', './sideEffect', './workers/calc.worker.ts']);
});

test('extractRuntimeExports skips type-only exports and collects value symbols', () => {
  const code = `
    export interface Foo { id: string }
    export type Bar = number;
    export const ANSWER = 42;
    export function compute() { return ANSWER; }
    export class Engine {}
    export { helper as publicHelper, type HiddenType };
    export default function main() {}
  `;
  const exportsList = extractRuntimeExports(code).sort();
  assert.deepEqual(exportsList, ['ANSWER', 'Engine', 'compute', 'default', 'publicHelper']);
});

test('extractImportBindings ignores type-only imports and detects namespace imports', () => {
  const code = `
    import type { OnlyType } from './types';
    import DefaultMod, { usedFn, type SkipType, other as renamed } from './helpers';
    import * as ns from './barrel';
  `;
  const bindings = extractImportBindings(code);
  assert.deepEqual(bindings, [
    { specifier: './helpers', isStar: false, names: ['usedFn', 'other', 'default'] },
    { specifier: './barrel', isStar: true, names: [] },
  ]);
});

test('analyzeUnwiredExports identifies unreachable files and unused runtime exports', () => {
  withTempWorkspace((root) => {
    writeFile(
      root,
      'apps/cad-studio/src/main.tsx',
      `
      import { usedHelper } from './utils/helpers';
      import './workers/analysis.worker.ts';
      export function boot() { return usedHelper(); }
      `,
    );
    writeFile(
      root,
      'apps/cad-studio/src/utils/helpers.ts',
      `
      export function usedHelper() { return 1; }
      export function unusedHelper() { return 2; }
      `,
    );
    writeFile(
      root,
      'apps/cad-studio/src/workers/analysis.worker.ts',
      `
      export const READY = true;
      `,
    );
    writeFile(
      root,
      'apps/cad-studio/src/utils/orphan.ts',
      `
      export function nobodyImportsMe() { return 3; }
      `,
    );
    writeFile(
      root,
      'apps/cad-studio/src/utils/orphan.test.ts',
      `
      import { nobodyImportsMe } from './orphan';
      export const checked = nobodyImportsMe();
      `,
    );

    const report = analyzeUnwiredExports({
      rootDir: root,
      srcRoot: 'apps/cad-studio/src',
      entries: ['apps/cad-studio/src/main.tsx', 'apps/cad-studio/src/workers/analysis.worker.ts'],
    });

    assert.equal(report.totalSourceFiles, 4);
    assert.equal(report.reachableSourceFiles, 3);
    assert.deepEqual(report.unreachableFiles, ['apps/cad-studio/src/utils/orphan.ts']);
    assert.deepEqual(report.unusedExports, [
      { file: 'apps/cad-studio/src/utils/helpers.ts', symbols: ['unusedHelper'] },
    ]);
    assert.equal(report.unusedExportSymbolCount, 1);
  });
});
