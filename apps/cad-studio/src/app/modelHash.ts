import type { StudioDoc } from '@barocss/cad-model/doc';

const MM_PER_INCH = 25.4;
const hashes = new WeakMap<
  readonly unknown[],
  { readonly parameters: StudioDoc['parameters']; readonly bodies: StudioDoc['bodies']; readonly hash: string }
>();

/**
 * Deterministic 8-hex FNV-1a hash of a document's authored model (`nodes`, `parameters`, `bodies`),
 * matching `@barocss/cad-model/chat/specMeta` without pulling the full AI chat tools barrel into cold boot (#168).
 */
export function modelHash(doc: Pick<StudioDoc, 'nodes' | 'parameters' | 'bodies'>): string {
  const cached = hashes.get(doc.nodes);
  if (cached && cached.parameters === doc.parameters && cached.bodies === doc.bodies) {
    return cached.hash;
  }
  const s = JSON.stringify([doc.nodes, doc.parameters, doc.bodies]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const hash = h.toString(16).padStart(8, '0');
  hashes.set(doc.nodes, { parameters: doc.parameters, bodies: doc.bodies, hash });
  return hash;
}

/**
 * Convert an exact authored `hole_diameter` requirement predicate into millimetres,
 * matching `@barocss/cad-model/chat/specMeta` without pulling the chat tools barrel into cold boot (#168).
 */
export function holeDiameterRequirementMm(p: {
  readonly query?: { readonly fn?: string };
  readonly op?: string;
  readonly unit?: string;
  readonly value?: number;
  readonly tol?: number;
}): { readonly diameterMm: number; readonly toleranceMm: number } | undefined {
  if (
    p.query?.fn !== 'hole_diameter' ||
    p.op !== '==' ||
    (p.unit !== 'mm' && p.unit !== 'in') ||
    typeof p.value !== 'number' ||
    !Number.isFinite(p.value) ||
    p.value <= 0
  ) {
    return undefined;
  }
  const tolerance = p.tol === undefined ? 0 : p.tol;
  if (!Number.isFinite(tolerance) || tolerance < 0) return undefined;
  const factor = p.unit === 'in' ? MM_PER_INCH : 1;
  const diameterMm = p.value * factor;
  const toleranceMm = tolerance * factor;
  if (!Number.isFinite(diameterMm + toleranceMm)) return undefined;
  return { diameterMm, toleranceMm };
}
