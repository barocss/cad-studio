import type { StudioDoc } from '@barocss/cad-model/doc';

const MM_PER_INCH = 25.4;
const FNV1A_OFFSET = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;

const hashes = new WeakMap<
  readonly unknown[],
  { readonly parameters: StudioDoc['parameters']; readonly bodies: StudioDoc['bodies']; readonly hash: string }
>();

/**
 * Per-object WeakMap cache of canonical JSON segments for immutable timeline nodes,
 * parameters, and body metadata so editing 1 node in a 500-node timeline serializes O(1) nodes.
 */
const objectJsonCache = new WeakMap<object, string>();

let lastNodesRef: WeakRef<readonly unknown[]> | null = null;
let lastPrefixHashes: Uint32Array | null = null;

function fnv1aFeedChar(h: number, code: number): number {
  return Math.imul(h ^ code, FNV1A_PRIME) >>> 0;
}

function fnv1aFeedString(h: number, text: string): number {
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), FNV1A_PRIME) >>> 0;
  }
  return h;
}

const PREFIX_OPEN_PAIR = fnv1aFeedString(FNV1A_OFFSET, '[[');

function serializeJsonSegment(value: unknown): string {
  if (value !== null && typeof value === 'object') {
    const cached = objectJsonCache.get(value);
    if (cached !== undefined) return cached;
    const raw = JSON.stringify(value);
    const segment = raw === undefined ? 'null' : raw;
    objectJsonCache.set(value, segment);
    return segment;
  }
  const raw = JSON.stringify(value);
  return raw === undefined ? 'null' : raw;
}

/**
 * Deterministic 8-hex FNV-1a hash of a document's authored model (`nodes`, `parameters`, `bodies`),
 * bit-for-bit matching `@barocss/cad-model/chat/specMeta` without pulling the full AI chat tools barrel
 * into cold boot (#168), and using per-node WeakMap + prefix FNV-1a state reuse so editing 1 node
 * in a large timeline avoids full-timeline `JSON.stringify` (#2381).
 */
export function modelHash(doc: Pick<StudioDoc, 'nodes' | 'parameters' | 'bodies'>): string {
  const cached = hashes.get(doc.nodes);
  if (cached && cached.parameters === doc.parameters && cached.bodies === doc.bodies) {
    return cached.hash;
  }

  let h: number;
  const nodes = doc.nodes;
  if (Array.isArray(nodes)) {
    const nodeCount = nodes.length;
    const prefixHashes = new Uint32Array(nodeCount + 1);
    prefixHashes[0] = PREFIX_OPEN_PAIR;

    let common = 0;
    const prevNodes = lastNodesRef?.deref();
    if (prevNodes && lastPrefixHashes && lastPrefixHashes.length > 0) {
      const limit = Math.min(prevNodes.length, nodeCount, lastPrefixHashes.length - 1);
      while (common < limit && prevNodes[common] === nodes[common]) {
        common++;
      }
      if (common > 0) {
        prefixHashes.set(lastPrefixHashes.subarray(0, common + 1));
      }
    }

    h = prefixHashes[common];
    for (let i = common; i < nodeCount; i++) {
      if (i > 0) h = fnv1aFeedChar(h, 44); // ','
      h = fnv1aFeedString(h, serializeJsonSegment(nodes[i]));
      prefixHashes[i + 1] = h;
    }

    lastNodesRef = typeof WeakRef === 'function' ? new WeakRef(nodes) : null;
    lastPrefixHashes = prefixHashes;

    h = fnv1aFeedChar(h, 93); // ']'
    h = fnv1aFeedChar(h, 44); // ','
  } else {
    h = fnv1aFeedChar(FNV1A_OFFSET, 91); // '['
    h = fnv1aFeedString(h, serializeJsonSegment(nodes));
    h = fnv1aFeedChar(h, 44); // ','
  }

  h = fnv1aFeedString(h, serializeJsonSegment(doc.parameters));
  h = fnv1aFeedChar(h, 44); // ','

  const bodies = doc.bodies;
  if (Array.isArray(bodies)) {
    h = fnv1aFeedChar(h, 91); // '['
    for (let i = 0; i < bodies.length; i++) {
      if (i > 0) h = fnv1aFeedChar(h, 44); // ','
      h = fnv1aFeedString(h, serializeJsonSegment(bodies[i]));
    }
    h = fnv1aFeedChar(h, 93); // ']'
  } else {
    h = fnv1aFeedString(h, serializeJsonSegment(bodies));
  }

  h = fnv1aFeedChar(h, 93); // ']'

  const hash = h.toString(16).padStart(8, '0');
  hashes.set(doc.nodes, { parameters: doc.parameters, bodies: doc.bodies, hash });
  return hash;
}

export interface IncrementalTimelineGeneration {
  readonly generation: number;
  readonly hash: string;
  readonly nodeCount: number;
  readonly dirtyNodeCount: number;
  readonly nodesRef: readonly unknown[];
  readonly parametersRef: StudioDoc['parameters'];
  readonly bodiesRef: StudioDoc['bodies'];
}

/**
 * Computes a monotonic timeline generation and incremental dirty-node count in O(1) for unchanged
 * documents and O(changed) node serializations on edits without full-timeline `JSON.stringify`.
 */
export function computeIncrementalTimelineGeneration(
  doc: Pick<StudioDoc, 'nodes' | 'parameters' | 'bodies'>,
  previous?: IncrementalTimelineGeneration | null,
): IncrementalTimelineGeneration {
  if (
    previous
    && previous.nodesRef === doc.nodes
    && previous.parametersRef === doc.parameters
    && previous.bodiesRef === doc.bodies
  ) {
    return previous;
  }

  let dirtyNodeCount = doc.nodes.length;
  if (previous) {
    const prevNodes = previous.nodesRef;
    const minLen = Math.min(prevNodes.length, doc.nodes.length);
    dirtyNodeCount = Math.abs(doc.nodes.length - prevNodes.length);
    for (let i = 0; i < minLen; i++) {
      if (prevNodes[i] !== doc.nodes[i]) dirtyNodeCount++;
    }
  }

  const hash = modelHash(doc);
  const generation = previous
    ? (previous.hash === hash ? previous.generation : previous.generation + 1)
    : 1;

  return {
    generation,
    hash,
    nodeCount: doc.nodes.length,
    dirtyNodeCount,
    nodesRef: doc.nodes,
    parametersRef: doc.parameters,
    bodiesRef: doc.bodies,
  };
}

function isArrayNullishLikeJson(v: unknown): boolean {
  return v === null || v === undefined || typeof v === 'function';
}

/**
 * Zero-allocation structural equality for viewport overlays, gizmos, handles, and sketch shapes.
 * Mirrors `JSON.stringify(v, (_k, x) => typeof x === 'function' ? undefined : x)` without serializing
 * strings or allocating intermediate arrays in frame/pointer hot loops (#2381).
 */
export function shallowOverlayEqual(a: unknown, b: unknown, maxDepth = 10): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Number.isNaN(a) && Number.isNaN(b);
  }

  const aVal = typeof a === 'function' ? undefined : a;
  const bVal = typeof b === 'function' ? undefined : b;
  if (aVal === bVal) return true;
  if (aVal === null || bVal === null || typeof aVal !== 'object' || typeof bVal !== 'object') {
    return false;
  }
  if (maxDepth <= 0) return false;

  const aIsArray = Array.isArray(aVal);
  const bIsArray = Array.isArray(bVal);
  if (aIsArray || bIsArray) {
    if (!aIsArray || !bIsArray || aVal.length !== bVal.length) return false;
    for (let i = 0; i < aVal.length; i++) {
      const av = aVal[i];
      const bv = bVal[i];
      if (av === bv) continue;
      if (isArrayNullishLikeJson(av) && isArrayNullishLikeJson(bv)) continue;
      if (!shallowOverlayEqual(av, bv, maxDepth - 1)) return false;
    }
    return true;
  }

  const aIsView = ArrayBuffer.isView(aVal);
  const bIsView = ArrayBuffer.isView(bVal);
  if (aIsView || bIsView) {
    if (!aIsView || !bIsView || aVal.constructor !== bVal.constructor || aVal.byteLength !== bVal.byteLength) {
      return false;
    }
    if ('length' in aVal && 'length' in bVal) {
      const aTyped = aVal as unknown as ArrayLike<number | bigint>;
      const bTyped = bVal as unknown as ArrayLike<number | bigint>;
      const len = aTyped.length;
      if (len !== bTyped.length) return false;
      for (let i = 0; i < len; i++) {
        const av = aTyped[i];
        const bv = bTyped[i];
        if (av !== bv && !(typeof av === 'number' && typeof bv === 'number' && Number.isNaN(av) && Number.isNaN(bv))) {
          return false;
        }
      }
      return true;
    }
    const aBytes = new Uint8Array(aVal.buffer, aVal.byteOffset, aVal.byteLength);
    const bBytes = new Uint8Array(bVal.buffer, bVal.byteOffset, bVal.byteLength);
    for (let i = 0; i < aBytes.length; i++) {
      if (aBytes[i] !== bBytes[i]) return false;
    }
    return true;
  }

  if (aVal instanceof Set || bVal instanceof Set) {
    if (!(aVal instanceof Set) || !(bVal instanceof Set) || aVal.size !== bVal.size) return false;
    for (const item of aVal) {
      if (!bVal.has(item)) return false;
    }
    return true;
  }

  if (aVal instanceof Map || bVal instanceof Map) {
    if (!(aVal instanceof Map) || !(bVal instanceof Map) || aVal.size !== bVal.size) return false;
    for (const [k, v] of aVal) {
      if (!bVal.has(k) || !shallowOverlayEqual(v, bVal.get(k), maxDepth - 1)) return false;
    }
    return true;
  }

  const aRec = aVal as Record<string, unknown>;
  const bRec = bVal as Record<string, unknown>;
  let aCount = 0;
  for (const key in aRec) {
    if (!Object.prototype.hasOwnProperty.call(aRec, key)) continue;
    const av = aRec[key];
    if (av === undefined || typeof av === 'function') continue;
    aCount++;
    const bv = bRec[key];
    if (bv === undefined || typeof bv === 'function') return false;
    if (!shallowOverlayEqual(av, bv, maxDepth - 1)) return false;
  }
  let bCount = 0;
  for (const key in bRec) {
    if (!Object.prototype.hasOwnProperty.call(bRec, key)) continue;
    const bv = bRec[key];
    if (bv === undefined || typeof bv === 'function') continue;
    bCount++;
  }
  return aCount === bCount;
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
