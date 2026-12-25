import { refOf } from '@barocss/cad-model/app';
import { bodyBounds } from '@barocss/cad-model/doc';
import { withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { friendlyCause } from '@barocss/cad-model/engine/errors';
import { type FriendlyError } from '@barocss/cad-model/engine';
import type { BodyResult } from '@barocss/cad-model/engine';
import { bodyKeyFor } from '@barocss/cad-model/doc';
import type { VolumeReply } from '../engine/client';
import type { FreshnessStampedResult } from './resultFreshnessUi';

interface Pair { a: string; b: string }
export interface InterferenceReport {
  checked: string[];
  scope?: 'all' | 'selected';
  pairs: number;
  clashes: (Pair & { volume: number })[];
  failures: (Pair & { error: FriendlyError })[];
  stampedResult?: FreshnessStampedResult;
}

const minimumVolume = 1e-6;
/** Per-pair timeout (ms) so pathological high-polygon boolean intersections (e.g. worm gear + throated worm wheel) cannot hang the check indefinitely (#1813). */
export const DEFAULT_INTERFERENCE_PAIR_TIMEOUT_MS = 5000;
/** Conservative AABB safety margin (mm) for tessellated (non-native) bounds broadphase culling (#1813). */
const TESSELLATED_AABB_MARGIN_MM = 1.0;

const unavailable = (detail: string): FriendlyError => ({ title: 'Intersection not checked', hint: detail, detail });
function intersectionVolume(reply: VolumeReply, key: string): number | FriendlyError {
  if (!reply.ok) return reply.error === 'stopped' ? unavailable('The worker stopped.') : reply.error;
  const result = reply.volumes.find(row => row.key === key);
  if (!result) return reply.emptyIntersection === key ? 0 : unavailable('Intersection output is missing.');
  const volume = result.volume;
  if (volume === null) return unavailable('Intersection volume is unavailable.');
  return Number.isFinite(volume) && volume >= 0 ? volume : unavailable('Intersection volume is invalid.');
}

function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise.then(value => ({ timedOut: false as const, value }));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
    promise.then(
      value => { clearTimeout(timer); resolve({ timedOut: false, value }); },
      err => { clearTimeout(timer); reject(err); },
    );
  });
}

/** Remove duplicate body entries by key so self-interference pairs (a === b) are never checked (#662). */
export function dedupeInterferenceBodies(bodies: readonly BodyResult[]): BodyResult[] {
  const seen = new Set<string>();
  const unique: BodyResult[] = [];
  for (const body of bodies) {
    if (seen.has(body.key)) continue;
    seen.add(body.key);
    unique.push(body);
  }
  return unique;
}

/** Check the selected pairs against the existing bounds and volume thresholds. */
export async function checkInterferencePairs(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  volumes: (probe: StudioDoc) => Promise<VolumeReply>,
  current = () => true,
  options?: { pairTimeoutMs?: number },
): Promise<InterferenceReport | null> {
  const uniqueBodies = dedupeInterferenceBodies(bodies);
  const pairTimeoutMs = options?.pairTimeoutMs ?? DEFAULT_INTERFERENCE_PAIR_TIMEOUT_MS;
  const report: InterferenceReport = { checked: uniqueBodies.map(body => body.key), pairs: uniqueBodies.length * (uniqueBodies.length - 1) / 2, clashes: [], failures: [] };
  const bounds = uniqueBodies.map(bodyBounds);
  for (let i = 0; i < uniqueBodies.length; i++) for (let j = i + 1; j < uniqueBodies.length; j++) {
    if (!current()) return null;
    const a = uniqueBodies[i], b = uniqueBodies[j], A = bounds[i], B = bounds[j];
    if (a.key === b.key) continue;
    // Exact zero-margin AABB cull when both bounds are native; conservative 1 mm margin when tessellated (#1813).
    const margin = A.basis === 'native' && B.basis === 'native' ? 0 : TESSELLATED_AABB_MARGIN_MM;
    if ([0, 1, 2].some(k => A.max[k] + margin <= B.min[k] || B.max[k] + margin <= A.min[k])) continue;
    const pair = { a: a.key, b: b.key };
    try {
      const probe = withNode(doc, { kind: 'intersect', left: refOf(a), right: refOf(b) });
      const raced = await raceWithTimeout(volumes(probe), pairTimeoutMs);
      if (!current()) return null;
      if (raced.timedOut) {
        report.failures.push({ ...pair, error: unavailable(`Pair intersection timed out after ${Math.round(pairTimeoutMs / 1000)}s.`) });
        continue;
      }
      const result = intersectionVolume(raced.value, bodyKeyFor(probe.nodes, probe.nodes.length - 1));
      if (typeof result !== 'number') report.failures.push({ ...pair, error: result });
      else if (result > minimumVolume) report.clashes.push({ ...pair, volume: result });
    } catch (cause) {
      if (!current()) return null;
      report.failures.push({ ...pair, error: friendlyCause(cause) });
    }
  }
  return current() ? report : null;
}
