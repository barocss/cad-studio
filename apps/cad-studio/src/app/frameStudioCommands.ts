import {
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import { featureLabel, withNode, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { refusal } from '@barocss/cad-model/engine';
import { toWorld, xyPlane } from '@barocss/cad-model/sketch';

type FrameNode = Extract<ModelNode, { kind: 'frame' }>;
type Vec3 = [number, number, number];

const POINT_WELD_TOL = 1e-4;
const JOINT_MEET_TOL = 1.0;

function dist3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function round6(v: number): number {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

function addWeldedPoint(points: Vec3[], pt: readonly number[]): number {
  const q: Vec3 = [round6(pt[0]), round6(pt[1]), round6(pt[2])];
  const idx = points.findIndex(p => dist3(p, q) <= POINT_WELD_TOL);
  if (idx >= 0) return idx;
  points.push(q);
  return points.length - 1;
}

function pushSegment(points: Vec3[], segments: [number, number][], a: readonly number[], b: readonly number[]): void {
  if (dist3(a, b) <= 1e-4) return;
  const ia = addWeldedPoint(points, a);
  const ib = addWeldedPoint(points, b);
  if (ia === ib) return;
  if (segments.some(([u, v]) => (u === ia && v === ib) || (u === ib && v === ia))) return;
  segments.push([ia, ib]);
}

function resolveDim(v: unknown, params: Readonly<Record<string, number>>): number {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && 'param' in v && typeof (v as { param: unknown }).param === 'string') {
    const val = params[(v as { param: string }).param];
    return typeof val === 'number' && Number.isFinite(val) ? val : NaN;
  }
  return Number(v);
}

function resolveVec3(pt: readonly unknown[], params: Readonly<Record<string, number>>): Vec3 | null {
  if (!Array.isArray(pt) || pt.length < 3) return null;
  const x = resolveDim(pt[0], params);
  const y = resolveDim(pt[1], params);
  const z = resolveDim(pt[2], params);
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? [x, y, z] : null;
}

/** Extracts straight 3D centerline segments from a 2D `sketch` or 3D `skeleton` node (#1438). */
export function extractSketchPathSkeleton(
  doc: StudioDoc,
  nodeIndex: number,
): { readonly points: Vec3[]; readonly segments: [number, number][] } | null {
  const node = doc.nodes[nodeIndex];
  if (!node || node.suppressed) return null;
  const params = doc.parameters ?? {};
  const points: Vec3[] = [];
  const segments: [number, number][] = [];

  if (node.kind === 'skeleton') {
    const skPts = (node.points ?? []).map(p => resolveVec3(p, params));
    for (const seg of node.segments ?? []) {
      const i0 = Array.isArray(seg) ? seg[0] : (seg as { from?: number }).from;
      const i1 = Array.isArray(seg) ? seg[1] : (seg as { to?: number }).to;
      if (typeof i0 !== 'number' || typeof i1 !== 'number') continue;
      const p0 = skPts[i0];
      const p1 = skPts[i1];
      if (p0 && p1) pushSegment(points, segments, p0, p1);
    }
    return segments.length > 0 ? { points, segments } : null;
  }

  if (node.kind !== 'sketch') return null;
  const sketch = node as SketchNode;
  const plane = sketch.plane ?? xyPlane();
  const to3 = (p2: readonly [number, number]): Vec3 => {
    const w = toWorld(plane, [p2[0], p2[1]]);
    return [w[0], w[1], w[2]];
  };

  if (sketch.profile === 'rectangle') {
    const minX = resolveDim(sketch.min[0], params);
    const minY = resolveDim(sketch.min[1], params);
    const maxX = resolveDim(sketch.max[0], params);
    const maxY = resolveDim(sketch.max[1], params);
    if (![minX, minY, maxX, maxY].every(Number.isFinite) || Math.abs(maxX - minX) < 1e-4 || Math.abs(maxY - minY) < 1e-4) return null;
    const c0 = to3([minX, minY]);
    const c1 = to3([maxX, minY]);
    const c2 = to3([maxX, maxY]);
    const c3 = to3([minX, maxY]);
    pushSegment(points, segments, c0, c1);
    pushSegment(points, segments, c1, c2);
    pushSegment(points, segments, c2, c3);
    pushSegment(points, segments, c3, c0);
    return segments.length > 0 ? { points, segments } : null;
  }

  if (sketch.profile === 'polygon' && Array.isArray(sketch.points) && sketch.points.length >= 2) {
    const closed = sketch.closed !== false;
    const pts2 = sketch.points
      .map(p => [resolveDim(p[0], params), resolveDim(p[1], params)] as const)
      .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts2.length < 2) return null;
    const count = closed ? pts2.length : pts2.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts2[i]!;
      const b = pts2[(i + 1) % pts2.length]!;
      pushSegment(points, segments, to3(a), to3(b));
    }
    return segments.length > 0 ? { points, segments } : null;
  }

  if (sketch.profile === 'loop' && Array.isArray(sketch.segments)) {
    const segs = sketch.segments;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (!seg || seg.kind !== 'line') continue;
      const a2 = seg.start;
      const b2 = 'end' in seg && seg.end ? seg.end : segs[(i + 1) % segs.length]?.start;
      if (!a2 || !b2) continue;
      const ax = resolveDim(a2[0], params);
      const ay = resolveDim(a2[1], params);
      const bx = resolveDim(b2[0], params);
      const by = resolveDim(b2[1], params);
      if (Number.isFinite(ax) && Number.isFinite(ay) && Number.isFinite(bx) && Number.isFinite(by)) {
        pushSegment(points, segments, to3([ax, ay]), to3([bx, by]));
      }
    }
    return segments.length > 0 ? { points, segments } : null;
  }

  return null;
}

export function listSketchPathChoices(doc: StudioDoc): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!node || node.suppressed) continue;
    if (node.kind !== 'sketch' && node.kind !== 'skeleton') continue;
    const sk = extractSketchPathSkeleton(doc, i);
    if (!sk) continue;
    out.push({
      value: String(i),
      label: `${featureLabel(node, i, doc.nodes)} (${sk.segments.length})`,
    });
  }
  return out;
}

function selectedSketchPathIndex(ctx: Ctx): number | null {
  const skeletonPicked = (ctx as Ctx & { readonly skeletonSelection?: readonly number[] }).skeletonSelection ?? [];
  for (const idx of skeletonPicked) {
    if (Number.isInteger(idx) && extractSketchPathSkeleton(ctx.doc, idx)) return idx;
  }
  const picked = ctx.selection.sketches ?? [];
  for (const token of picked) {
    const match = /^(\d+)/.exec(String(token));
    if (!match) continue;
    const idx = Number(match[1]);
    if (extractSketchPathSkeleton(ctx.doc, idx)) return idx;
  }
  return null;
}

/**
 * Proportionally shrinks a rectangular hollow section (`rect-tube`) outer corner radius when
 * width/height shrinks so a small profile (e.g. 15×15 mm) does not keep an oversized 6 mm radius
 * and collapse into a round tube (#1851). Returns the adjusted radius, or `null` when unchanged.
 */
export function clampRectTubeOuterRadiusForSize(
  width: number,
  height: number,
  currentOuterRadius: number,
): number | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  if (!Number.isFinite(currentOuterRadius) || currentOuterRadius <= 0) return null;
  const minDim = Math.min(width, height);
  if (currentOuterRadius <= minDim * 0.25 + 1e-6) return null;
  return Math.max(0, Math.round(minDim * 0.15 * 10) / 10);
}

function buildSectionFromValues(v: Values): FrameNode['section'] {
  const n = (k: string) => Number(v[k]);
  switch (String(v.section)) {
    case 'rect-tube':
      return { kind: 'rect-tube', width: n('w'), height: n('h'), wall: n('t'), outerRadius: n('ro') };
    case 'round-tube':
      return { kind: 'round-tube', diameter: n('d'), wall: n('t') };
    case 'angle':
      return { kind: 'angle', legX: n('a'), legY: n('b'), thickness: n('th'), rootRadius: n('r1'), toeRadius: n('r2') };
    case 'channel':
      return { kind: 'channel', height: n('h'), width: n('w'), web: n('tw'), flange: n('tf'), rootRadius: n('r1'), toeRadius: n('toe'), flangeSlope: n('slope') };
    case 'i-beam':
      return { kind: 'i-beam', height: n('h'), width: n('w'), web: n('tw'), flange: n('tf'), rootRadius: n('r1'), toeRadius: n('toe'), flangeSlope: n('slope') };
    case 'tslot': {
      const base = { size: 20, opening: 6.2, lip: 1.8, undercut: 11, depth: 6.1, bore: 4.2 };
      return v.cells === '2' ? { kind: 'tslot', cells: 2, ...base } : { kind: 'tslot', cells: 1, openSlots: 4, ...base };
    }
    case 'library':
      if (v.row) return { kind: 'library', id: String(v.row) };
      throw refusal('FRAME_SECTION_PICK', 'Pick a row of your section library.');
    default:
      throw refusal('FRAME_SECTION_PICK', 'Pick a section kind.');
  }
}

export interface StandaloneFrameMemberPair {
  readonly nodeIdxA: number;
  readonly nodeIdxB: number;
  readonly nodeA: Extract<ModelNode, { kind: 'frame-member' }>;
  readonly nodeB: Extract<ModelNode, { kind: 'frame-member' }>;
  readonly points: Vec3[];
  readonly segments: [number, number][];
  readonly sharedPointIdx: number;
  readonly isTee: boolean;
}

function pointOnSegmentInterior(p: Vec3, a: Vec3, b: Vec3): { readonly onSegment: boolean; readonly proj: Vec3 } {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-8) return { onSegment: false, proj: a };
  const t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / lenSq;
  if (t <= 0.01 || t >= 0.99) return { onSegment: false, proj: a };
  const proj: Vec3 = [a[0] + abx * t, a[1] + aby * t, a[2] + abz * t];
  return { onSegment: dist3(p, proj) <= JOINT_MEET_TOL, proj };
}

/**
 * Resolves two selected standalone `frame-member` bodies whose centerlines meet at a corner
 * or T-junction, enabling Gusset and Corner Trim / Miter on independent members (#1438).
 */
export function resolveStandaloneFrameMemberPair(ctx: Ctx): StandaloneFrameMemberPair | null {
  const bodyIndices = selectedBodies(ctx.selection);
  if (bodyIndices.length !== 2) return null;
  const b0 = ctx.bodies[bodyIndices[0]];
  const b1 = ctx.bodies[bodyIndices[1]];
  if (!b0?.ref || !b1?.ref) return null;
  const n0 = ctx.doc.nodes[b0.ref.node];
  const n1 = ctx.doc.nodes[b1.ref.node];
  if (!n0 || !n1 || n0.kind !== 'frame-member' || n1.kind !== 'frame-member') return null;
  if (b0.ref.node === b1.ref.node) return null;

  const params = ctx.doc.parameters ?? {};
  const a0 = resolveVec3(n0.start, params);
  const a1 = resolveVec3(n0.end, params);
  const c0 = resolveVec3(n1.start, params);
  const c1 = resolveVec3(n1.end, params);
  if (!a0 || !a1 || !c0 || !c1) return null;

  // 1. Corner meeting (shared endpoint within JOINT_MEET_TOL)
  const pairs: readonly [Vec3, Vec3, Vec3, Vec3][] = [
    [a0, a1, c0, c1],
    [a0, a1, c1, c0],
    [a1, a0, c0, c1],
    [a1, a0, c1, c0],
  ];
  for (const [sharedA, otherA, sharedB, otherB] of pairs) {
    if (dist3(sharedA, sharedB) <= JOINT_MEET_TOL) {
      const joint: Vec3 = [
        round6((sharedA[0] + sharedB[0]) / 2),
        round6((sharedA[1] + sharedB[1]) / 2),
        round6((sharedA[2] + sharedB[2]) / 2),
      ];
      return {
        nodeIdxA: b0.ref.node,
        nodeIdxB: b1.ref.node,
        nodeA: n0,
        nodeB: n1,
        points: [otherA, joint, otherB],
        segments: [[0, 1], [1, 2]],
        sharedPointIdx: 1,
        isTee: false,
      };
    }
  }

  // 2. T-junction (endpoint of one member lands on interior of the other)
  for (const [endPt, farPt] of [[c0, c1], [c1, c0]] as const) {
    const hit = pointOnSegmentInterior(endPt, a0, a1);
    if (hit.onSegment) {
      return {
        nodeIdxA: b0.ref.node,
        nodeIdxB: b1.ref.node,
        nodeA: n0,
        nodeB: n1,
        points: [a0, a1, farPt, hit.proj],
        segments: [[0, 1], [2, 3]],
        sharedPointIdx: 3,
        isTee: true,
      };
    }
  }
  for (const [endPt, farPt] of [[a0, a1], [a1, a0]] as const) {
    const hit = pointOnSegmentInterior(endPt, c0, c1);
    if (hit.onSegment) {
      return {
        nodeIdxA: b1.ref.node,
        nodeIdxB: b0.ref.node,
        nodeA: n1,
        nodeB: n0,
        points: [c0, c1, farPt, hit.proj],
        segments: [[0, 1], [2, 3]],
        sharedPointIdx: 3,
        isTee: true,
      };
    }
  }

  return null;
}

function suppressStandalonePairAndAddFrame(
  doc: StudioDoc,
  pair: StandaloneFrameMemberPair,
  corners: FrameNode['corners'],
): { readonly doc: StudioDoc; readonly frameIndex: number } {
  const nextNodes: ModelNode[] = doc.nodes.map((node, idx) =>
    idx === pair.nodeIdxA || idx === pair.nodeIdxB
      ? ({ ...node, suppressed: true as const } as ModelNode)
      : node,
  );
  const frameNode: FrameNode = {
    kind: 'frame',
    points: pair.points,
    segments: pair.segments,
    section: pair.nodeA.section,
    ...(pair.nodeA.anchor ? { anchor: pair.nodeA.anchor } : {}),
    ...(pair.nodeA.roll ? { roll: pair.nodeA.roll } : {}),
    corners,
    ...(pair.nodeA.estimates ? { estimates: pair.nodeA.estimates } : {}),
  };
  const nextDoc = withNode({ ...doc, nodes: nextNodes }, frameNode);
  return { doc: nextDoc, frameIndex: nextDoc.nodes.length - 1 };
}

/**
 * Returns true when `body` represents a structural frame member (from a `frame` or `frame-member` node),
 * excluding accessory plates/beads (`end-cap`, `gusset`, `weld-bead`) so multi-member picking for
 * Gusset / Corner Trim never grabs adjacent end caps (#1683).
 */
export function isFrameMemberBody(doc: StudioDoc, body: { readonly ref?: { readonly node: number }; readonly cutPiece?: unknown } | undefined): boolean {
  if (!body) return false;
  if (body.cutPiece) return true;
  const refNode = body.ref ? doc.nodes[body.ref.node] : undefined;
  return refNode?.kind === 'frame' || refNode?.kind === 'frame-member';
}

function buildSectionRollHandle(p0: Vec3, p1: Vec3, rollDeg = 0): {
  key: 'roll';
  at: Vec3;
  dir: Vec3;
  arc: { centre: Vec3; axis: Vec3; from: Vec3 };
  min: number;
  max: number;
  step: number;
  unit: '°';
} | null {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  const ux = dx / len, uy = dy / len, uz = dz / len;
  const mid: Vec3 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
  const refAxis: Vec3 = Math.abs(uz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const nx = uy * refAxis[2] - uz * refAxis[1];
  const ny = uz * refAxis[0] - ux * refAxis[2];
  const nz = ux * refAxis[1] - uy * refAxis[0];
  const nLen = Math.hypot(nx, ny, nz);
  const from: Vec3 = nLen > 1e-6 ? [nx / nLen, ny / nLen, nz / nLen] : [0, 0, 1];
  const reach = Math.max(18, Math.min(45, len * 0.18));
  const rad = (Number.isFinite(rollDeg) ? rollDeg : 0) * Math.PI / 180;
  // Rodrigues rotation of `from` around unit axis `u` by `rad`.
  const bx = uy * from[2] - uz * from[1];
  const by = uz * from[0] - ux * from[2];
  const bz = ux * from[1] - uy * from[0];
  const c = Math.cos(rad), s = Math.sin(rad);
  const dir: Vec3 = [from[0] * c + bx * s, from[1] * c + by * s, from[2] * c + bz * s];
  return {
    key: 'roll',
    at: [mid[0] + dir[0] * reach, mid[1] + dir[1] * reach, mid[2] + dir[2] * reach],
    dir,
    arc: { centre: mid, axis: [ux, uy, uz], from },
    min: -180,
    max: 180,
    step: 15,
    unit: '°',
  };
}

/** Wraps SDK `frame` command to support Sketch path selection (`skeleton: 'sketch'`, #1438) and 3D roll gizmo (#1684). */
export function wrapFrameCommand(base: Command): Command {
  return {
    ...base,
    keywords: `${base.keywords ?? ''} profile section tube beam structural 프로파일 단면 강관 형강 구조 프레임`.trim(),
    defaults(ctx: Ctx) {
      const baseDefaults = base.defaults?.(ctx) ?? {};
      const choices = listSketchPathChoices(ctx.doc);
      const pickedSketch = selectedSketchPathIndex(ctx);
      if (pickedSketch !== null) {
        return { ...baseDefaults, skeleton: 'sketch', sketchRef: String(pickedSketch) };
      }
      if (choices.length === 1 && ctx.bodies.length === 0 && baseDefaults.skeleton !== 'edges') {
        return { ...baseDefaults, skeleton: 'sketch', sketchRef: choices[0]!.value };
      }
      return { ...baseDefaults, sketchRef: choices[0]?.value ?? '' };
    },
    fields(ctx: Ctx, values: Values) {
      const choices = listSketchPathChoices(ctx.doc);
      const baseFields = base.fields?.(ctx, values) ?? [];
      const out: Field[] = [];
      for (const f of baseFields) {
        if (f.key === 'skeleton' && f.kind === 'choice') {
          const hasSketchOpt = f.options.some(o => o.value === 'sketch');
          const opts = choices.length > 0 && !hasSketchOpt
            ? [...f.options, { value: 'sketch', label: 'Sketch path' }]
            : f.options;
          out.push({ ...f, options: opts });
          if (choices.length > 0 && !baseFields.some(bf => bf.key === 'sketchRef')) {
            out.push({
              key: 'sketchRef',
              label: 'Sketch path',
              kind: 'choice',
              options: choices,
              when: v => v.skeleton === 'sketch',
            });
          }
          continue;
        }
        if (f.key === 'W' || f.key === 'D' || f.key === 'H' || f.key === 'x' || f.key === 'y' || f.key === 'z') {
          const origWhen = f.when;
          out.push({
            ...f,
            when: v => v.skeleton !== 'sketch' && (origWhen ? origWhen(v) : true),
          });
          continue;
        }
        out.push(f);
      }
      return out;
    },
    handles(ctx: Ctx, values: Values) {
      const rollDeg = Number(values.roll) || 0;
      if (values.skeleton === 'sketch') {
        const idx = Number(values.sketchRef);
        const sk = Number.isInteger(idx) ? extractSketchPathSkeleton(ctx.doc, idx) : null;
        if (!sk || sk.segments.length === 0) return [];
        const [i0, i1] = sk.segments[0]!;
        const p0 = sk.points[i0];
        const p1 = sk.points[i1];
        if (!p0 || !p1) return [];
        const handle = buildSectionRollHandle(p0, p1, rollDeg);
        return handle ? [handle] : [];
      }
      const existing = base.handles?.(ctx, values) ?? [];
      if (existing.some(h => h.key === 'roll')) return existing;
      const ox = Number(values.x) || 0;
      const oy = Number(values.y) || 0;
      const oz = Number(values.z) || 0;
      const W = Math.max(40, Number(values.W) || 400);
      const handle = buildSectionRollHandle([ox, oy, oz], [ox + W, oy, oz], rollDeg);
      return handle ? [...existing, handle] : existing;
    },
    build(ctx: Ctx, v: Values) {
      if (v.skeleton !== 'sketch') {
        return base.build!(ctx, v);
      }
      const idx = Number(v.sketchRef);
      const sk = Number.isInteger(idx) ? extractSketchPathSkeleton(ctx.doc, idx) : null;
      if (!sk) {
        throw refusal('FRAME_SKELETON_PICK', 'Select a 2D or 3D sketch with at least one straight line segment.');
      }
      const roll = Number(v.roll) || 0;
      const anchor = String(v.anchor ?? 'centroid') as FrameNode['anchor'];
      const corners = (['mitre', 'butt', 'none'].includes(String(v.corners)) ? String(v.corners) : 'mitre') as 'mitre' | 'butt' | 'none';
      const multi = v.multi === 'none' ? 'none' : 'order';
      const tee = (['butt', 'cope', 'none'].includes(String(v.tee)) ? String(v.tee) : 'butt') as 'butt' | 'cope' | 'none';
      const gap = Number(v.gap ?? 0);
      const node: FrameNode = {
        kind: 'frame',
        points: sk.points,
        segments: sk.segments,
        section: buildSectionFromValues(v),
        ...(anchor && anchor !== 'centroid' ? { anchor } : {}),
        ...(roll ? { roll } : {}),
        corners: { default: corners, multi, tee, ...(gap !== 0 ? { gap } : {}) },
      };
      return withNode(ctx.doc, node);
    },
  };
}

/** Wraps SDK `frame-member` command to support Sketch path selection (`path: 'sketch'`, #1438) and 3D roll gizmo (#1684). */
export function wrapFrameMemberCommand(base: Command): Command {
  return {
    ...base,
    keywords: `${base.keywords ?? ''} profile section tube beam structural member 프로파일 단면 강관 형강 부재`.trim(),
    defaults(ctx: Ctx) {
      const baseDefaults = base.defaults?.(ctx) ?? {};
      const choices = listSketchPathChoices(ctx.doc);
      const pickedSketch = selectedSketchPathIndex(ctx);
      if (pickedSketch !== null) {
        return { ...baseDefaults, path: 'sketch', sketchRef: String(pickedSketch) };
      }
      return { ...baseDefaults, sketchRef: choices[0]?.value ?? '' };
    },
    fields(ctx: Ctx, values: Values) {
      const choices = listSketchPathChoices(ctx.doc);
      const baseFields = base.fields?.(ctx, values) ?? [];
      const out: Field[] = [];
      for (const f of baseFields) {
        if (f.key === 'path' && f.kind === 'choice') {
          const hasSketchOpt = f.options.some(o => o.value === 'sketch');
          const opts = choices.length > 0 && !hasSketchOpt
            ? [...f.options, { value: 'sketch', label: 'Sketch path' }]
            : f.options;
          out.push({ ...f, options: opts });
          if (choices.length > 0 && !baseFields.some(bf => bf.key === 'sketchRef')) {
            out.push({
              key: 'sketchRef',
              label: 'Sketch path',
              kind: 'choice',
              options: choices,
              when: v => v.path === 'sketch',
            });
          }
          continue;
        }
        if (f.key === 'x0' || f.key === 'y0' || f.key === 'z0' || f.key === 'x1' || f.key === 'y1' || f.key === 'z1') {
          const origWhen = f.when;
          out.push({
            ...f,
            when: v => v.path !== 'sketch' && (origWhen ? origWhen(v) : true),
          });
          continue;
        }
        out.push(f);
      }
      return out;
    },
    handles(ctx: Ctx, values: Values) {
      const rollDeg = Number(values.roll) || 0;
      if (values.path === 'sketch') {
        const idx = Number(values.sketchRef);
        const sk = Number.isInteger(idx) ? extractSketchPathSkeleton(ctx.doc, idx) : null;
        if (!sk || sk.segments.length === 0) return [];
        const [i0, i1] = sk.segments[0]!;
        const p0 = sk.points[i0];
        const p1 = sk.points[i1];
        if (!p0 || !p1) return [];
        const handle = buildSectionRollHandle(p0, p1, rollDeg);
        return handle ? [handle] : [];
      }
      const existing = base.handles?.(ctx, values) ?? [];
      if (existing.some(h => h.key === 'roll')) return existing;
      const p0: Vec3 = [Number(values.x0) || 0, Number(values.y0) || 0, Number(values.z0) || 0];
      const p1: Vec3 = [
        Number.isFinite(Number(values.x1)) ? Number(values.x1) : 500,
        Number(values.y1) || 0,
        Number(values.z1) || 0,
      ];
      const handle = buildSectionRollHandle(p0, p1, rollDeg);
      return handle ? [...existing, handle] : existing;
    },
    build(ctx: Ctx, v: Values) {
      if (v.path !== 'sketch') {
        return base.build!(ctx, v);
      }
      const idx = Number(v.sketchRef);
      const sk = Number.isInteger(idx) ? extractSketchPathSkeleton(ctx.doc, idx) : null;
      if (!sk) {
        throw refusal('FRAME_MEMBER', 'Select a 2D or 3D sketch with at least one straight line segment.');
      }
      const roll = Number(v.roll) || 0;
      const anchor = String(v.anchor ?? 'centroid') as FrameNode['anchor'];
      const section = buildSectionFromValues(v);
      if (sk.segments.length === 1) {
        const [i0, i1] = sk.segments[0]!;
        return withNode(ctx.doc, {
          kind: 'frame-member',
          section,
          start: sk.points[i0]!,
          end: sk.points[i1]!,
          ...(anchor && anchor !== 'centroid' ? { anchor } : {}),
          ...(roll ? { roll } : {}),
        });
      }
      // Independent multi-segment member group starts untrimmed (`none`) so applying
      // Corner Trim / Miter produces a distinct geometry mutation & Undo step (#1683).
      return withNode(ctx.doc, {
        kind: 'frame',
        points: sk.points,
        segments: sk.segments,
        section,
        ...(anchor && anchor !== 'centroid' ? { anchor } : {}),
        ...(roll ? { roll } : {}),
        corners: { default: 'none', multi: 'none', tee: 'none' },
      });
    },
  };
}

function sectionNominalWidthMm(section: FrameNode['section'] | undefined): number {
  if (!section) return 30;
  switch (section.kind) {
    case 'rect-tube':
      return Math.max(Number(section.width) || 0, Number(section.height) || 0) || 30;
    case 'round-tube':
      return Number(section.diameter) || 30;
    case 'angle':
      return Math.max(Number(section.legX) || 0, Number(section.legY) || 0) || 30;
    case 'channel':
    case 'i-beam':
      return Math.max(Number(section.width) || 0, Number(section.height) || 0) || 30;
    case 'tslot':
      return Number(section.size) || 20;
    default:
      return 30;
  }
}

/**
 * Computes adaptive initial Gusset dimensions clamped to the target joint's member lengths
 * and section width instead of hardcoded 100×100 mm that immediately refuses on compact frames (#1569).
 */
export function computeAdaptiveGussetDefaults(ctx: Ctx, baseDefaults: Values): Values {
  const pickedBodyIndices = [...new Set([
    ...ctx.selection.bodies,
    ...ctx.selection.faces.map(f => f.body),
  ])];
  if (pickedBodyIndices.length !== 2) return baseDefaults;

  let minMemberSpan = Infinity;
  let sectionWidth = 30;
  for (const bi of pickedBodyIndices) {
    const body = ctx.bodies[bi];
    if (!body) continue;
    const { min, max } = body.mesh.bounds;
    const span = Math.max(Math.abs(max[0] - min[0]), Math.abs(max[1] - min[1]), Math.abs(max[2] - min[2]));
    if (Number.isFinite(span) && span > 1) {
      minMemberSpan = Math.min(minMemberSpan, span);
    }
    const refNode = body.ref ? ctx.doc.nodes[body.ref.node] : undefined;
    if (refNode?.kind === 'frame' || refNode?.kind === 'frame-member') {
      sectionWidth = sectionNominalWidthMm(refNode.section);
    }
  }
  if (!Number.isFinite(minMemberSpan)) return baseDefaults;

  // Inner clear face length is roughly member span minus section width at the corner.
  const clearSpan = Math.max(12, minMemberSpan - sectionWidth);
  const safeLeg = Math.max(15, Math.min(80, Math.round(Math.min(clearSpan * 0.45, sectionWidth * 1.5))));
  const safeClip = Math.min(10, Math.max(0, Math.round(safeLeg * 0.2)));
  const safeT = Math.min(5, Math.max(2, Math.round(sectionWidth * 0.2)));
  return {
    ...baseDefaults,
    l1: safeLeg,
    l2: safeLeg,
    t: safeT,
    clip: safeClip,
  };
}

/** Wraps SDK `gusset` command so 2 meeting standalone `frame-member` bodies are accepted (#1438) and initial dimensions adapt to joint size (#1569). */
export function wrapGussetCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const res = base.available(ctx);
      if (res.ok) return res;
      if (resolveStandaloneFrameMemberPair(ctx)) return { ok: true };
      return res;
    },
    defaults(ctx: Ctx) {
      const baseDefaults = base.defaults?.(ctx) ?? { l1: 40, l2: 40, t: 5, clip: 8, offset: 0, along: '1' };
      return computeAdaptiveGussetDefaults(ctx, baseDefaults);
    },
    fields(ctx: Ctx, values: Values) {
      if (base.available(ctx).ok) {
        return base.fields?.(ctx, values) ?? [];
      }
      const pair = resolveStandaloneFrameMemberPair(ctx);
      const baseFields: Field[] = [
        { key: 'l1', label: 'Leg along the first member', kind: 'mm', min: 0.1 },
        { key: 'l2', label: 'Leg along the second member', kind: 'mm', min: 0.1 },
        { key: 't', label: 'Thickness', kind: 'mm', min: 0.1 },
        { key: 'clip', label: 'Corner clip (0: none)', kind: 'mm', min: 0 },
        { key: 'offset', label: "Off the members' plane", kind: 'mm' },
      ];
      if (pair?.isTee) {
        baseFields.push({
          key: 'along',
          label: 'Along the member running through',
          kind: 'choice',
          options: [
            { value: '1', label: 'Its own direction' },
            { value: '-1', label: 'The other way' },
          ],
        });
      }
      return baseFields;
    },
    build(ctx: Ctx, v: Values) {
      if (base.available(ctx).ok) {
        return base.build!(ctx, v);
      }
      const pair = resolveStandaloneFrameMemberPair(ctx);
      if (!pair) {
        return base.build!(ctx, v);
      }
      const { doc: withFrame, frameIndex } = suppressStandalonePairAndAddFrame(ctx.doc, pair, {
        default: 'mitre',
        multi: 'order',
        tee: 'butt',
      });
      const clip = Number(v.clip) || 0;
      const offset = Number(v.offset) || 0;
      return withNode(withFrame, {
        kind: 'gusset',
        frame: frameIndex,
        point: pair.sharedPointIdx,
        members: [0, 1],
        ...(pair.isTee ? { along: Number(v.along) < 0 ? -1 : 1 } : {}),
        legs: [Number(v.l1), Number(v.l2)],
        thickness: Number(v.t),
        ...(clip ? { clip } : {}),
        ...(offset ? { offset } : {}),
      });
    },
  };
}

function resolveSameFramePair(ctx: Ctx): { readonly frameIndex: number; readonly node: FrameNode } | null {
  const bodyIndices = selectedBodies(ctx.selection);
  if (bodyIndices.length < 1 || bodyIndices.length > 2) return null;
  const refs = bodyIndices.map(i => ctx.bodies[i]?.ref);
  if (refs.some(r => !r)) return null;
  const firstIdx = refs[0]!.node;
  if (!refs.every(r => r!.node === firstIdx)) return null;
  const node = ctx.doc.nodes[firstIdx];
  if (!node || node.kind !== 'frame') return null;
  return { frameIndex: firstIdx, node };
}

const FRAME_MITER_FIELDS: readonly Field[] = [
  {
    key: 'jointStyle',
    label: 'Corner joint',
    kind: 'choice',
    options: [
      { value: 'mitre', label: 'Mitre (45°)' },
      { value: 'butt', label: 'Butt' },
      { value: 'none', label: 'None (overlap)' },
    ],
  },
  { key: 'gap', label: 'Weld end gap', kind: 'mm', min: 0, max: 50, step: 0.5 },
];

/** Studio Corner Trim / Miter command for meeting structural frame members (#1438). */
export const FRAME_MITER_COMMAND: Command = {
  id: 'frame-miter',
  label: 'Corner Trim / Miter',
  icon: 'cad-frame',
  group: 'modify',
  keywords: 'miter mitre corner trim butt joint frame weldment 마이터 연귀 맞댐 코너 트림',
  hint: 'Apply a 45° miter, butt, or square corner trim between two meeting structural frame members.',
  available(ctx: Ctx) {
    if (resolveStandaloneFrameMemberPair(ctx) || resolveSameFramePair(ctx)) {
      return { ok: true };
    }
    return {
      ok: false,
      code: 'FRAME_MITER_TWO_MEMBERS',
      reason: 'Select two meeting frame members to apply a miter or butt corner trim.',
    };
  },
  fields: () => FRAME_MITER_FIELDS,
  defaults(ctx: Ctx) {
    const same = resolveSameFramePair(ctx);
    const existingStyle = same?.node.corners?.default;
    const defaultStyle = existingStyle && existingStyle !== 'none' ? existingStyle : 'mitre';
    const existingGap = typeof same?.node.corners?.gap === 'number' ? same.node.corners.gap : 0;
    return { jointStyle: defaultStyle, gap: existingGap };
  },
  build(ctx: Ctx, v: Values) {
    const style = (['mitre', 'butt', 'none'].includes(String(v.jointStyle)) ? String(v.jointStyle) : 'mitre') as 'mitre' | 'butt' | 'none';
    const rawGap = v.gap === undefined || v.gap === '' ? 0 : Number(v.gap);
    if (!Number.isFinite(rawGap) || rawGap < 0 || rawGap > 50) {
      throw refusal('VALUE', 'Weld gap must be between 0 and 50 mm.');
    }
    const gap = rawGap;
    const same = resolveSameFramePair(ctx);
    if (same) {
      const prevCorners = { ...(same.node.corners ?? { default: style, multi: 'order' as const, tee: 'butt' as const }) };
      if (gap <= 0) delete prevCorners.gap;
      const updatedNode: FrameNode = {
        ...same.node,
        corners: {
          ...prevCorners,
          default: style,
          multi: style === 'none' ? 'none' : (prevCorners.multi === 'none' ? 'order' : (prevCorners.multi ?? 'order')),
          tee: style === 'none' ? 'none' : (prevCorners.tee === 'none' ? 'butt' : (prevCorners.tee ?? 'butt')),
          ...(gap > 0 ? { gap } : {}),
        },
      };
      return {
        ...ctx.doc,
        nodes: ctx.doc.nodes.map((n, idx) => (idx === same.frameIndex ? updatedNode : n)),
      };
    }
    const pair = resolveStandaloneFrameMemberPair(ctx);
    if (!pair) {
      throw refusal('FRAME_MEMBER', 'Select two meeting frame members to apply a miter or butt corner trim.');
    }
    const { doc } = suppressStandalonePairAndAddFrame(ctx.doc, pair, {
      default: style,
      multi: 'order',
      tee: 'butt',
      ...(gap > 0 ? { gap } : {}),
    });
    return doc;
  },
};

const WELD_BEAD_TYPE_FIELD: Field = {
  key: 'beadType',
  label: 'Bead type',
  kind: 'choice',
  options: [
    { value: 'fillet', label: 'Fillet (square / gusset)' },
    { value: 'groove', label: 'Groove (mitre)' },
    { value: 'corner', label: 'Corner (end cap)' },
  ],
};

function detectPickedWeldJoint(ctx: Ctx, endChoice?: string): {
  readonly bodyKey: string;
  readonly isEndCap: boolean;
  readonly isMitre: boolean;
  readonly jointId: string;
} | null {
  const pickedBodies = [...new Set([
    ...ctx.selection.bodies,
    ...ctx.selection.faces.map(f => f.body),
  ])];
  if (pickedBodies.length !== 1) return null;
  const body = ctx.bodies[pickedBodies[0]];
  if (!body) return null;
  const refNode = body.ref ? ctx.doc.nodes[body.ref.node] : undefined;
  if (refNode?.kind === 'end-cap') {
    return { bodyKey: body.key, isEndCap: true, isMitre: false, jointId: `${body.key}.cap` };
  }
  const cutPiece = (body as unknown as {
    cutPiece?: {
      id: string;
      ends?: readonly { end: 'start' | 'end'; kind: string; with?: number; point?: number }[];
    };
  }).cutPiece;
  const targetEnd = endChoice === 'start' ? 'start' : 'end';
  const matchedEnd = cutPiece?.ends?.find(e => e.end === targetEnd) ?? cutPiece?.ends?.[0];
  if (matchedEnd?.kind === 'mitre') {
    const mine = `${body.key}.${matchedEnd.end}`;
    let jointId = mine;
    if (cutPiece && matchedEnd.with !== undefined && cutPiece.id.includes('/')) {
      const framePrefix = cutPiece.id.slice(0, cutPiece.id.lastIndexOf('/'));
      const partnerId = `${framePrefix}/${matchedEnd.with}`;
      const partner = ctx.bodies.find(b => (b as unknown as { cutPiece?: { id: string } }).cutPiece?.id === partnerId);
      const partnerEnds = (partner as unknown as {
        cutPiece?: { ends?: readonly { end: 'start' | 'end'; kind: string; with?: number; point?: number }[] };
      })?.cutPiece?.ends;
      const back = partnerEnds?.find(x =>
        x.kind === 'mitre' && x.with !== undefined && `${framePrefix}/${x.with}` === cutPiece.id && x.point === matchedEnd.point,
      );
      if (partner && back) {
        const theirs = `${partner.key}.${back.end}`;
        jointId = mine < theirs ? mine : theirs;
      }
    }
    return { bodyKey: body.key, isEndCap: false, isMitre: true, jointId };
  }
  return { bodyKey: body.key, isEndCap: false, isMitre: false, jointId: `${body.key}.${targetEnd}` };
}

/**
 * Wraps SDK `weld-bead` command so mitre joints auto-switch to Groove weld (and flush end caps to Corner weld)
 * instead of refusing with BEAD_KIND, while preserving 3D fillet beads on square/gusset joints (#1569).
 */
export function wrapWeldBeadCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const res = base.available(ctx);
      if (res.ok) return res;
      const info = detectPickedWeldJoint(ctx);
      if (info?.isEndCap) return { ok: true };
      return res;
    },
    defaults(ctx: Ctx) {
      const baseDefaults = base.defaults?.(ctx) ?? { end: 'end', leg: 3, inner: 'no' };
      const info = detectPickedWeldJoint(ctx, String(baseDefaults.end ?? 'end'));
      const defaultBeadType = info?.isEndCap ? 'corner' : info?.isMitre ? 'groove' : 'fillet';
      return { ...baseDefaults, beadType: defaultBeadType };
    },
    fields(ctx: Ctx, values: Values) {
      const baseFields = base.fields?.(ctx, values) ?? [{ key: 'leg', label: 'Leg size', kind: 'mm', min: 0.1 }];
      const info = detectPickedWeldJoint(ctx, String(values.end ?? 'end'));
      if (info?.isEndCap) {
        return [WELD_BEAD_TYPE_FIELD, { key: 'leg', label: 'Leg size', kind: 'mm', min: 0.1 }];
      }
      return [WELD_BEAD_TYPE_FIELD, ...baseFields];
    },
    build(ctx: Ctx, v: Values) {
      const beadType = String(v.beadType ?? 'fillet');
      const leg = Number(v.leg ?? 3);
      if (!Number.isFinite(leg) || leg <= 0) {
        throw refusal('VALUE', 'Weld bead leg size must be a positive number.');
      }
      const info = detectPickedWeldJoint(ctx, String(v.end ?? 'end'));
      if (beadType === 'groove' || beadType === 'corner' || info?.isEndCap || (beadType === 'fillet' && info?.isMitre)) {
        const jointId = info?.jointId ?? 'joint.0';
        const existingWelds = ctx.doc.frames?.welds ?? [];
        const nextRecord = {
          joint: jointId,
          kind: 'butt' as const,
          size: leg,
          notes: beadType === 'corner' || info?.isEndCap ? 'corner' : 'groove',
        };
        const nextWelds = [
          ...existingWelds.filter(w => w.joint !== jointId),
          nextRecord,
        ];
        return {
          ...ctx.doc,
          frames: {
            ...(ctx.doc.frames ?? { version: 1 as const }),
            version: 1 as const,
            welds: nextWelds,
          },
        };
      }
      return base.build!(ctx, v);
    },
  };
}
