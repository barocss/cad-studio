import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BodyResult } from '@barocss/cad-model/engine';
import { dedupeInterferenceBodies } from '../src/app/checkInterference';
import {
  filterDistinctActiveInterferencePairs,
  summarizeDistinctInterferencePairs,
} from '../src/assembly/interferencePairs';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');

describe('#662 — Assembly interference excludes self-interference and duplicate pairs', () => {
  it('deduplicates bodies by key before checking interference pairs', () => {
    const fakeBodies = [
      { key: 'b9' },
      { key: 'b12' },
      { key: 'b9' },
      { key: 'b12' },
    ] as unknown as BodyResult[];
    const unique = dedupeInterferenceBodies(fakeBodies);
    assert.deepEqual(unique.map(b => b.key), ['b9', 'b12']);
  });

  it('filters self-pairs, clear pairs, and reversed duplicate unordered pairs', () => {
    const filtered = filterDistinctActiveInterferencePairs([
      { idA: 'b9', idB: 'b9', classification: 'collision', interferenceVolumeMm3: 100 },
      { idA: 'b12', idB: 'b12', classification: 'collision', interferenceVolumeMm3: 50 },
      { idA: 'b9', idB: 'b12', classification: 'clear', interferenceVolumeMm3: 0 },
      { idA: 'b9', idB: 'b12', classification: 'collision', interferenceVolumeMm3: 12.5 },
      { idA: 'b12', idB: 'b9', classification: 'collision', interferenceVolumeMm3: 12.5 },
      { idA: 'link1', idB: 'pin1', classification: 'intentional', interferenceVolumeMm3: 2.0 },
    ]);
    assert.equal(filtered.length, 2);
    assert.equal(filtered[0].idA, 'b9');
    assert.equal(filtered[0].idB, 'b12');
    assert.equal(filtered[1].idA, 'link1');
    assert.equal(filtered[1].idB, 'pin1');

    const summary = summarizeDistinctInterferencePairs(filtered);
    assert.deepEqual(summary, {
      collisionPairCount: 1,
      intentionalPairCount: 1,
      totalCollisionVolumeMm3: 12.5,
      hasCollision: true,
    });
  });

  it('wires AssemblySdkInspectorSection to filtered pair counts and guards handleSelectPair', () => {
    const src = readFileSync(resolve(STUDIO_ROOT, 'src/ui/AssemblySdkInspectorSection.tsx'), 'utf8');
    assert.match(src, /filterDistinctActiveInterferencePairs\(interference\.pairs\)/);
    assert.match(src, /summarizeDistinctInterferencePairs\(activePairs\)/);
    assert.match(src, /if \(!report \|\| !onSelectBodies \|\| idA === idB\) return;/);
    assert.match(src, /data-sdk-clash-count=\{pairSummary\.collisionPairCount\}/);
  });
});
