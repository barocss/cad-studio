// Studio tangent-chain propagation & bottleneck edge diagnostics (#1192).
// Bridges active Fillet/Chamfer HUD Tangent propagation (On/Off) with 3D viewport picking,
// true curved/circular display edge polylines, and per-edge bottleneck isolation.
import type { Command, Ctx, Field, Selection, Values } from "@barocss/cad-model/app";
import type { DisplayEdge, DisplayMesh, Vec3 } from "@barocss/cad-model/engine";
import { cross, dot, len, norm, sub } from "@barocss/cad-model/engine";
import type { Active } from "./commandState";

export const TANGENT_PROPAGATION_KEY = "tangentPropagation";
const STUDIO_TANGENT_CHAIN_MAX_TURN_DEG = 15;

const TANGENT_PROPAGATION_OPTIONS = Object.freeze([
  { value: "yes", label: "On" },
  { value: "no", label: "Off" },
]);

const TANGENT_PROPAGATION_FIELD: Field = Object.freeze({
  key: TANGENT_PROPAGATION_KEY,
  label: "Tangent propagation",
  kind: "choice",
  options: TANGENT_PROPAGATION_OPTIONS,
});

export interface StudioEdgeBottleneck {
  readonly edge: number;
  readonly names: readonly string[];
  readonly maxSafeMm: number;
  readonly recommendedSafeMm: number;
  readonly reason: "arc-curvature" | "adjacent-face-width" | "face-curvature";
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

function meshEndpointTol(mesh: DisplayMesh): number {
  const coords = [
    ...mesh.bounds.max.map(Math.abs),
    ...mesh.bounds.min.map(Math.abs),
  ].filter(Number.isFinite);
  return 1e-4 * Math.max(1, ...coords);
}

function chainSegmentRuns(
  rawList: readonly [Vec3, Vec3][],
  startHint: Vec3 | undefined,
  nearTol: number,
): { points: Vec3[]; segments: [Vec3, Vec3][] } {
  const list = [...rawList];
  if (!list.length) return { points: [], segments: [] };
  const near = (p: Vec3, q: Vec3) => Math.hypot(...sub(p, q)) <= nearTol;
  const orderedSegments: [Vec3, Vec3][] = [];
  let primaryPoints: Vec3[] = [];

  while (list.length) {
    let start = 0;
    if (orderedSegments.length === 0 && startHint) {
      const idx = list.findIndex(([p, q]) => near(p, startHint) || near(q, startHint));
      if (idx >= 0) start = idx;
    }
    let [p, q] = list.splice(start, 1)[0];
    if (orderedSegments.length === 0 && startHint && !near(p, startHint) && near(q, startHint)) {
      [p, q] = [q, p];
    }
    const pts: Vec3[] = [p, q];
    orderedSegments.push([p, q]);
    while (list.length) {
      const tail = pts[pts.length - 1];
      const k = list.findIndex(([x, y]) => near(x, tail) || near(y, tail));
      if (k < 0) break;
      const [x, y] = list.splice(k, 1)[0];
      const next = near(x, tail) ? y : x;
      orderedSegments.push([tail, next]);
      pts.push(next);
    }
    if (!primaryPoints.length) primaryPoints = pts;
  }
  return { points: primaryPoints, segments: orderedSegments };
}

function polylinesOf(mesh: DisplayMesh): Map<number, Vec3[]> {
  const L = mesh.edgeLines;
  const segs = new Map<number, [Vec3, Vec3][]>();
  for (let s = 0; s * 6 + 5 < L.length; s++) {
    const e = mesh.edgeOfSegment[2 * s];
    const list = segs.get(e) ?? [];
    list.push([
      [L[6 * s], L[6 * s + 1], L[6 * s + 2]],
      [L[6 * s + 3], L[6 * s + 4], L[6 * s + 5]],
    ]);
    segs.set(e, list);
  }
  const tol = meshEndpointTol(mesh);
  const segTol = Math.max(1e-5, tol * 0.5);
  const out = new Map<number, Vec3[]>();
  for (const e of mesh.edges) {
    const raw = segs.get(e.index);
    if (raw && raw.length > 0) {
      const { points } = chainSegmentRuns(raw, e.a, segTol);
      if (points.length >= 2) out.set(e.index, points);
    } else if (Math.hypot(...sub(e.b, e.a)) > 1e-9) {
      out.set(e.index, [e.a, e.b]);
    }
  }
  return out;
}

/** Extract ordered multi-segment display polyline for straight, curved arc, and closed circular edges. */
export function extractStudioEdgePolyline(mesh: DisplayMesh, edgeIndex: number): [Vec3, Vec3][] {
  const edge = mesh.edges[edgeIndex];
  const tol = meshEndpointTol(mesh);
  const segTol = Math.max(1e-5, tol * 0.5);
  const L = mesh.edgeLines;
  const raw: [Vec3, Vec3][] = [];
  for (let s = 0; s * 6 + 5 < L.length; s++) {
    if (mesh.edgeOfSegment[2 * s] !== edgeIndex) continue;
    raw.push([
      [L[6 * s], L[6 * s + 1], L[6 * s + 2]],
      [L[6 * s + 3], L[6 * s + 4], L[6 * s + 5]],
    ]);
  }
  if (raw.length > 0) {
    return chainSegmentRuns(raw, edge?.a, segTol).segments;
  }
  if (edge && Math.hypot(...sub(edge.b, edge.a)) > 1e-9) {
    return [[edge.a, edge.b]];
  }
  return [];
}

/** Point at 50% cumulative arc length along `segments` (anchors callouts on curved & closed-circle edges). */
export function studioPolylineMidpoint(segments: readonly [Vec3, Vec3][], fallback: Vec3 = [0, 0, 0]): Vec3 {
  if (!segments.length) return fallback;
  const lengths = segments.map(([a, b]) => Math.hypot(...sub(b, a)));
  const total = lengths.reduce((acc, d) => acc + d, 0);
  if (!(total > 1e-9)) return segments[0][0];
  let rem = total * 0.5;
  for (let i = 0; i < segments.length; i++) {
    const d = lengths[i];
    if (rem <= d || i === segments.length - 1) {
      const t = d > 1e-9 ? Math.max(0, Math.min(1, rem / d)) : 0.5;
      return add3(segments[i][0], scale3(sub(segments[i][1], segments[i][0]), t));
    }
    rem -= d;
  }
  return segments[0][0];
}

function endpointOutDirection(edge: DisplayEdge | undefined, at: Vec3, intoPoint: Vec3): Vec3 {
  const chordOut = norm(sub(at, intoPoint));
  const circle = edge?.nativeCircle;
  if (circle && circle.radius > 1e-9) {
    const radial = sub(at, circle.centre);
    const rawTan = cross(circle.normal, radial);
    if (len(rawTan) > 1e-9) {
      const analytic = norm(rawTan);
      return dot(analytic, chordOut) >= 0 ? analytic : scale3(analytic, -1);
    }
  }
  return chordOut;
}

/** G1 tangent chain with exact analytic `nativeCircle` endpoint tangents. */
export function studioEdgeChain(
  mesh: DisplayMesh,
  edge: number,
  maxTurnDeg = STUDIO_TANGENT_CHAIN_MAX_TURN_DEG,
): number[] {
  const lines = polylinesOf(mesh);
  const cos = Math.cos((maxTurnDeg * Math.PI) / 180);
  const tol = meshEndpointTol(mesh);
  const ends = (e: number): { at: Vec3; out: Vec3 }[] => {
    const p = lines.get(e);
    if (!p || p.length < 2) return [];
    if (Math.hypot(...sub(p[0], p[p.length - 1])) < tol) return [];
    const meta = mesh.edges[e];
    return [
      { at: p[0], out: endpointOutDirection(meta, p[0], p[1]) },
      { at: p[p.length - 1], out: endpointOutDirection(meta, p[p.length - 1], p[p.length - 2]) },
    ];
  };
  const seen = new Set([edge]);
  const queue = [edge];
  while (queue.length) {
    const e = queue.pop()!;
    for (const end of ends(e)) {
      for (const other of mesh.edges) {
        if (seen.has(other.index)) continue;
        for (const o of ends(other.index)) {
          if (Math.hypot(...sub(o.at, end.at)) < tol && dot(o.out, end.out) <= -cos) {
            seen.add(other.index);
            queue.push(other.index);
            break;
          }
        }
      }
    }
  }
  return [...seen];
}

export function expandStudioTangentEdges(
  bodies: Ctx["bodies"],
  edges: Selection["edges"],
  maxTurnDeg = STUDIO_TANGENT_CHAIN_MAX_TURN_DEG,
): Selection["edges"] {
  const seen = new Set<string>();
  const out: { body: number; edge: number }[] = [];
  for (const seed of edges) {
    const mesh = bodies[seed.body]?.mesh;
    const chain = mesh ? studioEdgeChain(mesh, seed.edge, maxTurnDeg) : [seed.edge];
    for (const idx of chain) {
      const key = `${seed.body}:${idx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ body: seed.body, edge: idx });
    }
  }
  return out;
}

/** Collapse an expanded edge list down to 1 representative seed per connected G1 tangent chain. */
function collapseToChainRepresentatives(
  bodies: Ctx["bodies"],
  edges: Selection["edges"],
): Selection["edges"] {
  const covered = new Set<string>();
  const reps: { body: number; edge: number }[] = [];
  for (const item of edges) {
    const key = `${item.body}:${item.edge}`;
    if (covered.has(key)) continue;
    reps.push(item);
    const mesh = bodies[item.body]?.mesh;
    const chain = mesh ? studioEdgeChain(mesh, item.edge) : [item.edge];
    for (const idx of chain) covered.add(`${item.body}:${idx}`);
  }
  return reps;
}

/**
 * Compute updated `selection` and `tangentSeedEdges` when the user toggles
 * `Tangent propagation` (`yes` <-> `no`) in an active `Fillet` or `Chamfer` HUD.
 */
export function applyTangentPropagationToggle(
  active: Active,
  nextMode: "yes" | "no",
): { selection: Selection; tangentSeedEdges: Selection["edges"] } {
  const currentEdges = active.ctx.selection.edges;
  if (!currentEdges.length) {
    return { selection: active.ctx.selection, tangentSeedEdges: [] };
  }
  const currentKeys = new Set(currentEdges.map(e => `${e.body}:${e.edge}`));
  const survivingSeeds = (active.tangentSeedEdges ?? []).filter(e => currentKeys.has(`${e.body}:${e.edge}`));

  if (nextMode === "yes") {
    const seeds = survivingSeeds.length > 0
      ? survivingSeeds
      : collapseToChainRepresentatives(active.ctx.bodies, currentEdges);
    const expanded = expandStudioTangentEdges(active.ctx.bodies, currentEdges);
    return {
      selection: { ...active.ctx.selection, faces: [], edges: expanded, bodies: [] },
      tangentSeedEdges: seeds,
    };
  }

  const collapsed = survivingSeeds.length > 0
    ? survivingSeeds
    : collapseToChainRepresentatives(active.ctx.bodies, currentEdges);
  return {
    selection: { ...active.ctx.selection, faces: [], edges: collapsed, bodies: [] },
    tangentSeedEdges: collapsed,
  };
}

/**
 * Ensures `fillet` (edge) and `chamfer` expose `tangentPropagation` (`yes` / `no`) in HUD fields & defaults,
 * deduplicating cleanly if `@barocss/cad-model` already includes the field.
 */
export function withTangentPropagationCommand(cmd: Command): Command {
  return {
    ...cmd,
    defaults: ctx => {
      const base = cmd.defaults ? cmd.defaults(ctx) : {};
      if (TANGENT_PROPAGATION_KEY in base) return base;
      return { ...base, [TANGENT_PROPAGATION_KEY]: "yes" };
    },
    fields: (ctx, values) => {
      const base = cmd.fields ? [...cmd.fields(ctx, values)] : [];
      if (base.some(f => f.key === TANGENT_PROPAGATION_KEY)) return base;
      const insertBefore = base.findIndex(f => f.key === "rollOver" || f.key === "overflow");
      if (insertBefore >= 0) {
        base.splice(insertBefore, 0, TANGENT_PROPAGATION_FIELD);
        return base;
      }
      return [...base, TANGENT_PROPAGATION_FIELD];
    },
  };
}

function orthogonalAcrossDistance(
  segsA: readonly [Vec3, Vec3][],
  segsB: readonly [Vec3, Vec3][],
  tol: number,
): number {
  let best = Infinity;
  const probe = (fromSegs: readonly [Vec3, Vec3][], ontoSegs: readonly [Vec3, Vec3][]) => {
    for (const [p0, p1] of fromSegs) {
      const samples: Vec3[] = [p0, add3(scale3(p0, 0.5), scale3(p1, 0.5)), p1];
      for (const q of samples) {
        for (const [a, b] of ontoSegs) {
          const ab = sub(b, a);
          const L2 = dot(ab, ab);
          if (!(L2 > tol * tol)) continue;
          const u = dot(sub(q, a), ab) / L2;
          if (u < -0.02 || u > 1.02) continue;
          const clamped = Math.max(0, Math.min(1, u));
          const foot = add3(a, scale3(ab, clamped));
          const diff = sub(q, foot);
          const dist = len(diff);
          if (dist <= tol || dist >= best) continue;
          const dir = scale3(ab, 1 / Math.sqrt(L2));
          const transverse = len(cross(scale3(diff, 1 / dist), dir));
          if (transverse > 0.5) best = dist;
        }
      }
    }
  };
  probe(segsA, segsB);
  probe(segsB, segsA);
  return best;
}

function edgesShareOpenEndpoint(a: DisplayEdge, b: DisplayEdge, tol: number): boolean {
  const aClosed = Math.hypot(...sub(a.b, a.a)) <= tol;
  const bClosed = Math.hypot(...sub(b.b, b.a)) <= tol;
  if (aClosed || bClosed) return false;
  for (const pa of [a.a, a.b]) {
    for (const pb of [b.a, b.b]) {
      if (Math.hypot(...sub(pa, pb)) <= tol * 2) return true;
    }
  }
  return false;
}

function discreteSmoothMinRadius(pts: readonly Vec3[], tol: number): number {
  if (pts.length < 3) return Infinity;
  let minR = Infinity;
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const u = sub(b, a), v = sub(c, b), w = sub(c, a);
    const lu = len(u), lv = len(v), lw = len(w);
    if (lu <= tol || lv <= tol || lw <= tol) continue;
    if (dot(u, v) / (lu * lv) < Math.cos((45 * Math.PI) / 180)) continue;
    const area2 = len(cross(u, w));
    if (area2 <= 1e-9) continue;
    const R = (lu * lv * lw) / (2 * area2);
    if (R > tol && R < minR) minR = R;
  }
  return minR;
}

function roundSafeMm(maxSafeMm: number): number {
  const conservative = Math.floor(maxSafeMm * 0.9 * 100) / 100;
  if (conservative >= 0.05) return conservative;
  return Math.max(0.01, Math.floor(maxSafeMm * 0.8 * 100) / 100);
}

/**
 * Isolate which selected edges on `mesh` are geometric bottlenecks for `requestedSizeMm`,
 * sorted tightest-first with a conservative 1-click `recommendedSafeMm`.
 */
export function diagnoseStudioEdgeBottlenecks(
  mesh: DisplayMesh,
  edgeIndices: readonly number[],
  requestedSizeMm: number,
): StudioEdgeBottleneck[] {
  if (!(Number.isFinite(requestedSizeMm) && requestedSizeMm > 0)) return [];
  const uniqueIndices = [...new Set(edgeIndices.filter(i => i >= 0 && i < mesh.edges.length))];
  if (!uniqueIndices.length) return [];

  const tol = meshEndpointTol(mesh);
  const selectedSet = new Set(uniqueIndices);
  const segCache = new Map<number, [Vec3, Vec3][]>();
  const getSegs = (idx: number): [Vec3, Vec3][] => {
    let s = segCache.get(idx);
    if (!s) {
      s = extractStudioEdgePolyline(mesh, idx);
      segCache.set(idx, s);
    }
    return s;
  };
  const lines = polylinesOf(mesh);

  const facesToEdges = new Map<number, DisplayEdge[]>();
  for (const e of mesh.edges) {
    for (const fi of e.faces) {
      if (fi < 0) continue;
      const list = facesToEdges.get(fi) ?? [];
      list.push(e);
      facesToEdges.set(fi, list);
    }
  }

  const evaluated: {
    edge: number;
    names: readonly string[];
    maxSafeMm: number;
    reason: StudioEdgeBottleneck["reason"];
  }[] = [];

  for (const idx of uniqueIndices) {
    const e = mesh.edges[idx];
    if (!e) continue;
    let limitMm = Infinity;
    let reason: StudioEdgeBottleneck["reason"] = "adjacent-face-width";
    const incidentFaces = [mesh.faces[e.faces[0]], mesh.faces[e.faces[1]]].filter(
      (f): f is NonNullable<typeof f> => Boolean(f),
    );

    if (!e.straight) {
      if (e.nativeCircle && e.nativeCircle.radius > 0) {
        const r = e.nativeCircle.radius;
        const isOpenArc = Math.hypot(...sub(e.b, e.a)) > tol * 2;
        const hasConcaveBoreWall = incidentFaces.some(
          f => f.exact?.kind === "cylinder" && f.exact.out === -1,
        );
        const hasBoundedCapDisc = incidentFaces.some(
          f => f.kind === "plane" && f.area > 0 && f.area <= Math.PI * r * r * 1.08,
        );
        const isConvexCylinderWall = incidentFaces.some(
          f => f.exact?.kind === "cylinder" && f.exact.out !== -1,
        );
        if (isConvexCylinderWall || hasBoundedCapDisc || (isOpenArc && !hasConcaveBoreWall)) {
          if (r < limitMm) {
            limitMm = r;
            reason = "arc-curvature";
          }
        }
      } else {
        const pts = lines.get(idx);
        const hasConcaveBoreWall = incidentFaces.some(
          f => f.exact?.kind === "cylinder" && f.exact.out === -1,
        );
        if (pts && !hasConcaveBoreWall) {
          const minR = discreteSmoothMinRadius(pts, tol);
          if (minR < limitMm) {
            limitMm = minR;
            reason = "arc-curvature";
          }
        }
      }
    }

    const eSegs = getSegs(idx);
    if (eSegs.length > 0) {
      for (const fi of e.faces) {
        const siblings = facesToEdges.get(fi);
        if (!siblings) continue;
        for (const oe of siblings) {
          if (oe.index === idx) continue;
          if (edgesShareOpenEndpoint(e, oe, tol)) continue;
          const across = orthogonalAcrossDistance(eSegs, getSegs(oe.index), tol);
          if (!Number.isFinite(across)) continue;
          const room = selectedSet.has(oe.index) ? across * 0.5 : across;
          if (room < limitMm) {
            limitMm = room;
            reason = "adjacent-face-width";
          }
        }
      }
    }

    for (const f of incidentFaces) {
      if (f.kind === "curved" && typeof f.radius === "number" && f.radius > 0) {
        if (e.nativeCircle && Math.abs(e.nativeCircle.radius - f.radius) <= 1e-2 * Math.max(1, f.radius)) {
          continue;
        }
        if (f.radius < limitMm) {
          limitMm = f.radius;
          reason = "face-curvature";
        }
      }
    }

    if (Number.isFinite(limitMm) && limitMm > 0) {
      evaluated.push({ edge: idx, names: e.names, maxSafeMm: limitMm, reason });
    }
  }

  if (!evaluated.length) return [];
  evaluated.sort((a, b) => a.maxSafeMm - b.maxSafeMm);

  const directViolations = evaluated.filter(item => item.maxSafeMm < requestedSizeMm * 1.02);
  if (directViolations.length > 0) {
    return directViolations.map(item => ({
      ...item,
      recommendedSafeMm: roundSafeMm(item.maxSafeMm),
    }));
  }

  const tightest = evaluated[0].maxSafeMm;
  const loosest = evaluated[evaluated.length - 1].maxSafeMm;
  if (tightest < requestedSizeMm * 1.35 && loosest > tightest * 1.25) {
    return evaluated
      .filter(item => item.maxSafeMm <= tightest * 1.15)
      .map(item => ({
        ...item,
        recommendedSafeMm: roundSafeMm(item.maxSafeMm),
      }));
  }

  return [];
}
