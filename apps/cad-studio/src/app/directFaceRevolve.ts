import {
  bodyName,
  commands,
  extrudeProfile,
  lookOf,
  revolveCommand,
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import {
  computeSheetCornerReliefMaxSafeSizeMmFromCtx,
  computeSheetSafeMaxThicknessMm,
  plasticFaceUVBasis,
  resolveSheetLoftedFlangeMaxSafeThicknessMm,
  validateSubdBoxValues,
  validateSubdFromBodyValues,
} from './gizmoSafeLimits';
import { findVoxelHollowCavityNodeIndex } from '../features/mesh/meshConversionAndHollowGuards';
import { seedSheetFormingUv, SHEET_FORMING_UV_COMMAND_IDS } from '../sheet/sheetFormingPlacement';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { CadNumericPolicy, marchingTetrahedra, voxelInsideFlags, voxelNode } from '@barocss/cad';
import { ribAttachment } from '@barocss/cad-model/app/attachedRibCommand';
import { refOf } from '@barocss/cad-model/app';
import { featureId, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, refusal } from '@barocss/cad-model/engine';
import { isCombineHudCommandId, wrapCombineCommand } from './combineCommand';
import { wrapTextCommand } from './textCommandWrapper';
import {
  wrapCircularPatternCommand,
  wrapHoleCommand,
  wrapLinearFeaturePatternCommand,
  wrapRectangularFeaturePatternCommand,
  wrapCircularFeaturePatternCommand,
  wrapLinearPatternCommand,
  wrapMirrorCommand,
} from './mcadAxisUnconstrainedCommands';
import { wrapSplitCommand } from './mcadCommands/splitPlaneCommandWrapper';
import {
  wrapBearingCommand,
  wrapBeltDriveCommand,
  wrapBevelGearCommand,
  wrapCamCommand,
  wrapGearCommand,
  wrapGearMeshCommand,
  wrapGearRackCommand,
} from './mcadCommands/machineElementsCommands';
import { resolveCoaxialHoleSnap } from './holePlaneAngleEdit';
import {
  FRAME_MITER_COMMAND,
  wrapFrameCommand,
  wrapFrameMemberCommand,
  wrapGussetCommand,
  wrapWeldBeadCommand,
} from './frameStudioCommands';
import { wrapStudioLoftCommand } from './loftGuideCurves';
import type { SketchNode } from '@barocss/cad-model/doc';
import { toLocal, xyPlane } from '@barocss/cad-model/sketch';
import { humanizeFaceName } from './humanizeEntityIds';
import { isUnexplodedTextSketchNode } from '../sketch/openPathSweepBridge';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

const EPS = 1e-4;
const TWO_PI = Math.PI * 2;
const CARDINAL_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;

function curvedFaceRefusal(locale: StudioLocale = loadStudioLocale()): string {
  return studioT(locale, 'revolve.err.curvedFace');
}

function needProfileOrFaceRefusal(locale: StudioLocale = loadStudioLocale()): string {
  return studioT(locale, 'revolve.err.needProfileOrFace');
}

function revolveOpWithIntersect(locale: StudioLocale = loadStudioLocale()): readonly { value: string; label: string }[] {
  return [
    { value: 'join', label: studioT(locale, 'revolve.op.join') },
    { value: 'new', label: studioT(locale, 'revolve.op.new') },
    { value: 'cut', label: studioT(locale, 'revolve.op.cut') },
    { value: 'intersect', label: studioT(locale, 'revolve.op.intersect') },
  ];
}

type LoopSeg = NonNullable<Extract<SketchNode, { profile: 'loop' }>['segments']>[number];

interface LoopBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

function normAngle(theta: number): number {
  const m = theta % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

function angleOnArc(theta: number, startAngle: number, endAngle: number, ccw: boolean): boolean {
  const s = normAngle(startAngle);
  const e = normAngle(endAngle);
  const t = normAngle(theta);
  if (ccw) {
    const sweep = e >= s ? e - s : TWO_PI - (s - e);
    const delta = t >= s ? t - s : TWO_PI - (s - t);
    return delta > 1e-9 && delta < sweep - 1e-9;
  }
  const sweep = s >= e ? s - e : TWO_PI - (e - s);
  const delta = s >= t ? s - t : TWO_PI - (t - s);
  return delta > 1e-9 && delta < sweep - 1e-9;
}

function num(v: unknown): number {
  return typeof v === 'number' ? v : Number(v);
}

function analyticLoopBounds(segments: readonly LoopSeg[]): LoopBounds | null {
  if (!segments.length) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const next = segments[(i + 1) % segments.length];
    const sx = num(seg.start[0]);
    const sy = num(seg.start[1]);
    const nx = num(next.start[0]);
    const ny = num(next.start[1]);
    include(sx, sy);
    include(nx, ny);
    if (seg.kind === 'arc') {
      const cx = num(seg.center[0]);
      const cy = num(seg.center[1]);
      const r = Math.hypot(sx - cx, sy - cy);
      if (r <= 1e-9) continue;
      const fullCircle = segments.length === 1 || Math.hypot(nx - sx, ny - sy) <= 1e-6;
      if (fullCircle) {
        include(cx - r, cy);
        include(cx + r, cy);
        include(cx, cy - r);
        include(cx, cy + r);
      } else {
        const a0 = Math.atan2(sy - cy, sx - cx);
        const a1 = Math.atan2(ny - cy, nx - cx);
        const ccw = seg.direction !== 'cw';
        for (const cardinal of CARDINAL_ANGLES) {
          if (angleOnArc(cardinal, a0, a1, ccw)) {
            include(cx + r * Math.cos(cardinal), cy + r * Math.sin(cardinal));
          }
        }
      }
    } else if ('cp1' in seg && 'cp2' in seg && Array.isArray(seg.cp1) && Array.isArray(seg.cp2)) {
      include(num(seg.cp1[0]), num(seg.cp1[1]));
      include(num(seg.cp2[0]), num(seg.cp2[1]));
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { minX, maxX, minY, maxY };
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Compute a safe non-self-intersecting default revolution axis for an extracted planar face profile:
 * - Prefers the longest straight outer boundary edge lying strictly on an extreme bound
 *   (`x = minX`, `x = maxX`, `y = minY`, or `y = maxY`) so the entire face sits in one half-plane
 *   and hinges cleanly without pinching or self-intersection.
 * - Falls back to a strictly exterior offset Y-axis (`minX - pad`) for circular / fully curved caps.
 */
export function safeFaceRevolveAxis(node: SketchNode): Values {
  if (node.profile === 'loop' && Array.isArray(node.segments) && node.segments.length > 0) {
    const segments = node.segments;
    const bounds = analyticLoopBounds(segments);
    if (bounds) {
      let best: { ox: number; oy: number; dx: number; dy: number; len: number; priority: number } | null = null;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (seg.kind !== 'line') continue;
        const ax = num(seg.start[0]);
        const ay = num(seg.start[1]);
        const bx = num(segments[(i + 1) % segments.length].start[0]);
        const by = num(segments[(i + 1) % segments.length].start[1]);
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len <= EPS) continue;
        const onMinX = Math.abs(ax - bounds.minX) <= EPS && Math.abs(bx - bounds.minX) <= EPS;
        const onMaxX = Math.abs(ax - bounds.maxX) <= EPS && Math.abs(bx - bounds.maxX) <= EPS;
        const onMinY = Math.abs(ay - bounds.minY) <= EPS && Math.abs(by - bounds.minY) <= EPS;
        const onMaxY = Math.abs(ay - bounds.maxY) <= EPS && Math.abs(by - bounds.maxY) <= EPS;
        if (!onMinX && !onMaxX && !onMinY && !onMaxY) continue;
        const priority = onMinX || onMaxX ? 2 : 1;
        if (!best || len > best.len + EPS || (Math.abs(len - best.len) <= EPS && priority > best.priority)) {
          best = { ox: round6(ax), oy: round6(ay), dx: round6(dx), dy: round6(dy), len, priority };
        }
      }
      if (best) {
        return {
          axis: 'edge',
          ox: best.ox,
          oy: best.oy,
          dx: best.dx,
          dy: best.dy,
          edgeName: studioT(loadStudioLocale(), 'revolve.step.faceBoundary'),
          axisOffset: 0,
          direction: 'one-side',
          deg: 90,
          deg2: 90,
          op: 'join',
        };
      }
      const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
      const pad = Math.max(1, Math.round(span * 0.1 * 10) / 10);
      return {
        axis: 'y',
        axisOffset: round6(bounds.minX - pad),
        direction: 'one-side',
        deg: 90,
        deg2: 90,
        op: 'join',
      };
    }
  }
  return {
    axis: 'y',
    axisOffset: -10,
    direction: 'one-side',
    deg: 90,
    deg2: 90,
    op: 'join',
  };
}

function isSingleFaceSelection(ctx: Ctx): boolean {
  const { faces, edges, bodies, sketches } = ctx.selection;
  return faces.length === 1 && !edges.length && !bodies.length && !sketches?.length;
}

function resolveFaceProfile(ctx: Ctx): { index: number; node: SketchNode } | null {
  if (!isSingleFaceSelection(ctx)) return null;
  const p = extrudeProfile(ctx);
  if (!p || !p.fresh) return null;
  return { index: p.index, node: p.node };
}

function syntheticFaceCtx(ctx: Ctx, faceProfile: { index: number; node: SketchNode }): Ctx {
  return {
    ...ctx,
    doc: {
      ...ctx.doc,
      nodes: [...ctx.doc.nodes, faceProfile.node],
    },
    selection: {
      faces: [],
      edges: [],
      bodies: [],
      sketches: [faceProfile.index],
    },
  };
}

function withIntersectOpField(fields: readonly Field[]): Field[] {
  const options = revolveOpWithIntersect();
  return fields.map(field => {
    if (field.key !== 'op' || field.kind !== 'choice') return field;
    return { ...field, options: [...options] };
  });
}

const BASE_REVOLVE: Command = commands.find(c => c.id === 'revolve') ?? revolveCommand;

/**
 * Studio-enhanced `revolve` command (#172):
 * Supports selecting a single planar face on any 3D solid (extracting its exact `faceProfile`
 * with holes and defaulting to a safe non-intersecting outer boundary edge-axis at 90° Join)
 * alongside finished closed sketches, while keeping full compatibility with upstream `@barocss/cad-model`.
 */
export const STUDIO_REVOLVE_COMMAND: Command = {
  ...BASE_REVOLVE,
  hint: 'Turn a flat face or finished closed sketch about an axis (one side, symmetric, or two-sided): a face boundary, sketch axis, or straight edge you click',
  available(ctx) {
    if (isSingleFaceSelection(ctx)) {
      const sel = ctx.selection.faces[0];
      const mf = ctx.bodies[sel.body]?.mesh.faces[sel.face];
      if (!mf) return { ok: false, reason: needProfileOrFaceRefusal() };
      if (mf.kind !== 'plane') return { ok: false, reason: curvedFaceRefusal() };
      const faceProfile = resolveFaceProfile(ctx);
      if (!faceProfile) return { ok: false, reason: curvedFaceRefusal() };
      return { ok: true };
    }
    const textProfile = extrudeProfile(ctx);
    if (textProfile && isUnexplodedTextSketchNode(textProfile.node)) {
      return { ok: true };
    }
    const base = BASE_REVOLVE.available(ctx);
    if (base.ok) return base;
    if (/sketch|profile/i.test(base.reason) && !/open|text/i.test(base.reason)) {
      return { ok: false, reason: needProfileOrFaceRefusal() };
    }
    return base;
  },
  fields(ctx, values) {
    const faceProfile = resolveFaceProfile(ctx);
    const baseFields = faceProfile
      ? BASE_REVOLVE.fields?.(syntheticFaceCtx(ctx, faceProfile), values) ?? []
      : BASE_REVOLVE.fields?.(ctx, values) ?? [];
    return withIntersectOpField(baseFields);
  },
  defaults(ctx) {
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) return safeFaceRevolveAxis(faceProfile.node);
    return BASE_REVOLVE.defaults ? BASE_REVOLVE.defaults(ctx) : {};
  },
  derive(ctx, values, changed) {
    const faceProfile = resolveFaceProfile(ctx);
    if (!BASE_REVOLVE.derive) return values;
    return faceProfile
      ? BASE_REVOLVE.derive(syntheticFaceCtx(ctx, faceProfile), values, changed)
      : BASE_REVOLVE.derive(ctx, values, changed);
  },
  steps(ctx, values) {
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) {
      const locale = loadStudioLocale();
      const faceSel = ctx.selection.faces[0];
      const rawEdgeName = String(values.edgeName || '');
      const edgeName = !rawEdgeName || rawEdgeName === 'Face boundary'
        ? studioT(locale, 'revolve.step.faceBoundary')
        : rawEdgeName;
      const axisText = values.axis === 'edge'
        ? studioT(locale, values.sourceFeature ? 'revolve.step.edgeAxisLinked' : 'revolve.step.edgeAxisBoundary', { name: edgeName })
        : studioT(locale, 'revolve.step.faceAxisHint', { axis: String(values.axis ?? 'y').toUpperCase() });
      return [
        { label: studioT(locale, 'revolve.step.profile'), text: studioT(locale, 'revolve.step.faceN', { index: faceSel.face + 1 }), done: true },
        { label: studioT(locale, 'revolve.step.axis'), text: axisText, done: true },
      ];
    }
    return BASE_REVOLVE.steps ? BASE_REVOLVE.steps(ctx, values) : [];
  },
  onPick(ctx, values, hit) {
    const faceProfile = resolveFaceProfile(ctx);
    if (!BASE_REVOLVE.onPick) return null;
    return faceProfile
      ? BASE_REVOLVE.onPick(syntheticFaceCtx(ctx, faceProfile), values, hit)
      : BASE_REVOLVE.onPick(ctx, values, hit);
  },
  build(ctx, values) {
    if (!BASE_REVOLVE.build) return ctx.doc;
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) {
      return BASE_REVOLVE.build(syntheticFaceCtx(ctx, faceProfile), values);
    }
    return BASE_REVOLVE.build(ctx, values);
  },
  handles(ctx, values) {
    if (!BASE_REVOLVE.handles) return [];
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) {
      return BASE_REVOLVE.handles(syntheticFaceCtx(ctx, faceProfile), values);
    }
    return BASE_REVOLVE.handles(ctx, values);
  },
};

const COMBINE_WRAPPED = new WeakMap<Command, Command>();
const TEXT_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const SOLID_FACE_WRAPPED = new WeakMap<Command, Command>();
const SUBD_CONVERT_WRAPPED = new WeakMap<Command, Command>();
const PLANAR_RIB_WRAPPED = new WeakMap<Command, Command>();
const THIN_EXTRUDE_WRAPPED = new WeakMap<Command, Command>();

function isSelectedBodyAlreadySubd(ctx: Ctx): boolean {
  const picked = selectedBodies(ctx.selection);
  const targets = picked.length > 0 ? picked : (ctx.bodies.length === 1 ? [0] : []);
  if (targets.length === 0) return false;
  return targets.every(bi => {
    const body = ctx.bodies[bi];
    if (!body) return false;
    const node = ctx.doc.nodes[refOf(body).node];
    return node?.kind === 'subd';
  });
}

function wrapSubdFromBodyCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (isSelectedBodyAlreadySubd(ctx)) {
        return { ok: false, code: 'SUBD_ALREADY_SUBD', reason: studioT(loadStudioLocale(), 'prereq.alreadySubd') };
      }
      return base.available(ctx);
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (isSelectedBodyAlreadySubd(ctx)) {
          throw new Error(studioT(loadStudioLocale(), 'prereq.alreadySubd'));
        }
        const issue = validateSubdFromBodyValues(values);
        if (issue) {
          const locale = loadStudioLocale();
          const msg = issue.kind === 'spansPerFace'
            ? studioT(locale, 'subd.validation.spansPerFaceRange', { min: issue.min, max: issue.max })
            : studioT(locale, 'subd.validation.creaseAngleRange', { min: issue.min, max: issue.max });
          throw refusal('VALUE', msg);
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

const SOLID_FACE_ONLY_COMMAND_IDS: ReadonlySet<string> = new Set([
  'vent',
  'mounting-boss',
  'lip-groove',
  'snap-fit',
  'snap-groove',
  'crush-rib',
  'keyhole-slot',
  'captive-nut-slot',
  'panel-cutout',
  'cable-grommet',
  'plastic-rest',
  'living-hinge',
  'face-dome',
]);

function hasPickedOpenSheetFace(ctx: Ctx): boolean {
  return ctx.selection.faces.some(f => {
    const body = ctx.bodies[f.body];
    return Boolean(body && (body.topology?.kind === 'sheet' || (body.topology?.openShells ?? 0) > 0));
  });
}

function wrapSolidFaceOnlyCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (hasPickedOpenSheetFace(ctx)) {
        return { ok: false, code: 'SOLID_FACE_REQUIRED', reason: studioT(loadStudioLocale(), 'prereq.solidFaceRequired') };
      }
      return base.available(ctx);
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (hasPickedOpenSheetFace(ctx)) {
          throw new Error(studioT(loadStudioLocale(), 'prereq.solidFaceRequired'));
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

const EXTRUDE_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const PIVOT_FACE_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const TRIM_SURFACE_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const RULED_SURFACE_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const PANEL_CUTOUT_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const SHEET_CORNER_RELIEF_WRAPPED = new WeakMap<Command, Command>();
const SUBD_BOX_WRAPPED = new WeakMap<Command, Command>();

/**
 * Computes the world-projected UV lower-left origin `(minU, minV)` for the first selected
 * planar face using the same `faceUVBasis` convention as `@barocss/cad-model` (#1551).
 */
export function resolveSelectedPlanarFaceLocalUVOrigin(ctx: Ctx): { minU: number; minV: number; spanU: number; spanV: number } | null {
  const fSel = ctx.selection.faces[0];
  if (!fSel) return null;
  const body = ctx.bodies[fSel.body];
  const face = body?.mesh?.faces[fSel.face];
  if (!body?.mesh || !face || face.kind !== 'plane') return null;
  const { uAxis, vAxis } = plasticFaceUVBasis(face.normal);
  const { positions, faceOfVertex } = body.mesh;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  let count = 0;
  for (let i = 0; i < faceOfVertex.length; i++) {
    if (faceOfVertex[i] !== fSel.face) continue;
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const u = x * uAxis[0] + y * uAxis[1] + z * uAxis[2];
    const v = x * vAxis[0] + y * vAxis[1] + z * vAxis[2];
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    count++;
  }
  if (count < 3 || ![minU, maxU, minV, maxV].every(Number.isFinite)) return null;
  return { minU, minV, spanU: maxU - minU, spanV: maxV - minV };
}

/**
 * Normalizes `panel-cutout` `(x, y)` UI coordinates to the selected planar face's local
 * `[0, spanU] x [0, spanV]` frame (lower-left `(0, 0)`, center `(spanU / 2, spanV / 2)`)
 * while converting back to `@barocss/cad-model`'s world-projected UV for handles and build (#1551).
 */
function wrapPanelCutoutCommand(base: Command): Command {
  const solidGuarded = wrapSolidFaceOnlyCommand(base);
  const toWorldValues = (ctx: Ctx, values: Values): Values => {
    const origin = resolveSelectedPlanarFaceLocalUVOrigin(ctx);
    if (!origin) return values;
    const lx = Number(values.x);
    const ly = Number(values.y);
    return {
      ...values,
      ...(Number.isFinite(lx) ? { x: Math.round((lx + origin.minU) * 10000) / 10000 } : {}),
      ...(Number.isFinite(ly) ? { y: Math.round((ly + origin.minV) * 10000) / 10000 } : {}),
    };
  };
  return {
    ...solidGuarded,
    defaults(ctx: Ctx) {
      const defs = solidGuarded.defaults?.(ctx) ?? {};
      const origin = resolveSelectedPlanarFaceLocalUVOrigin(ctx);
      if (!origin) return defs;
      const wx = Number(defs.x);
      const wy = Number(defs.y);
      const minSpan = Math.min(origin.spanU, origin.spanV);
      const rawDia = Number(defs.diameter);
      const safeDia = Number.isFinite(rawDia) && rawDia > 0
        ? Math.min(rawDia, Math.max(4, Math.floor(minSpan * 0.6 * 10) / 10))
        : Math.max(4, Math.min(16, Math.floor(minSpan * 0.6 * 10) / 10));
      const r = safeDia / 2;
      const rawLocalX = Number.isFinite(wx) ? wx - origin.minU : origin.spanU / 2;
      const rawLocalY = Number.isFinite(wy) ? wy - origin.minV : origin.spanV / 2;
      const minX = Math.min(origin.spanU / 2, r + 0.5);
      const maxX = Math.max(origin.spanU / 2, origin.spanU - r - 0.5);
      const minY = Math.min(origin.spanV / 2, r + 0.5);
      const maxY = Math.max(origin.spanV / 2, origin.spanV - r - 0.5);
      const localX = Math.round(Math.min(maxX, Math.max(minX, rawLocalX)) * 2) / 2;
      const localY = Math.round(Math.min(maxY, Math.max(minY, rawLocalY)) * 2) / 2;
      const flatSpan = Number(defs.flatSpan);
      const safeFlatSpan = Number.isFinite(flatSpan)
        ? Math.min(flatSpan, Math.max(2, Math.round((safeDia - 0.5) * 10) / 10))
        : Math.round(safeDia * 0.85 * 10) / 10;
      return { ...defs, diameter: safeDia, flatSpan: safeFlatSpan, x: localX, y: localY };
    },
    handles(ctx: Ctx, values: Values) {
      return solidGuarded.handles?.(ctx, toWorldValues(ctx, values)) ?? [];
    },
    ...(solidGuarded.build ? {
      build(ctx: Ctx, values: Values) {
        return solidGuarded.build!(ctx, toWorldValues(ctx, values));
      },
    } : {}),
  };
}

/**
 * When a user picks a long vertical intersection edge between two adjacent 90° flanges for
 * `sheet-corner-relief`, snaps to the nearest adjacent thickness-length straight corner edge
 * sharing an endpoint so the corner relief resolves cleanly instead of refusing the edge (#1550).
 */
export function resolveSheetCornerReliefSnappedCtx(ctx: Ctx): Ctx {
  const sel = ctx.selection.edges;
  if (sel.length !== 1) return ctx;
  const pickRef = sel[0]!;
  const body = ctx.bodies[pickRef.body];
  const edge = body?.mesh?.edges[pickRef.edge];
  if (!body?.sheet || !edge) return ctx;
  const T = body.sheet.thickness;
  if (!(Number.isFinite(T) && T > 0)) return ctx;
  const edgeLen = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]);
  const tol = Math.max(0.25, T * 0.25);
  if (edge.straight && Math.abs(edgeLen - T) <= tol) return ctx;

  const dist3 = (p: readonly [number, number, number], q: readonly [number, number, number]) =>
    Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const snapTol = Math.max(0.5, T * 0.35);
  let bestIdx = -1;
  let bestScore = Infinity;
  for (let i = 0; i < body.mesh.edges.length; i++) {
    if (i === pickRef.edge) continue;
    const cand = body.mesh.edges[i];
    if (!cand?.straight) continue;
    const candLen = dist3(cand.a, cand.b);
    if (Math.abs(candLen - T) > tol) continue;
    const endpointDist = Math.min(
      dist3(cand.a, edge.a),
      dist3(cand.a, edge.b),
      dist3(cand.b, edge.a),
      dist3(cand.b, edge.b),
    );
    if (endpointDist > snapTol) continue;
    const candMid: [number, number, number] = [
      (cand.a[0] + cand.b[0]) * 0.5,
      (cand.a[1] + cand.b[1]) * 0.5,
      (cand.a[2] + cand.b[2]) * 0.5,
    ];
    const pickBias = ctx.pick ? dist3(candMid, ctx.pick) * 0.01 : 0;
    const score = endpointDist + pickBias;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return ctx;
  return {
    ...ctx,
    selection: {
      ...ctx.selection,
      edges: [{ body: pickRef.body, edge: bestIdx }],
    },
  };
}

function wrapSheetCornerReliefCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      return base.available(resolveSheetCornerReliefSnappedCtx(ctx));
    },
    defaults(ctx: Ctx) {
      return base.defaults?.(resolveSheetCornerReliefSnappedCtx(ctx)) ?? {};
    },
    steps(ctx: Ctx, values: Values) {
      return base.steps?.(resolveSheetCornerReliefSnappedCtx(ctx), values) ?? [];
    },
    handles(ctx: Ctx, values: Values) {
      return base.handles?.(resolveSheetCornerReliefSnappedCtx(ctx), values) ?? [];
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        const snapped = resolveSheetCornerReliefSnappedCtx(ctx);
        const rawSize = Number(values.size);
        const maxSafe = computeSheetCornerReliefMaxSafeSizeMmFromCtx(snapped.selection, snapped.bodies);
        if (maxSafe !== null && Number.isFinite(rawSize) && rawSize > maxSafe + 1e-6) {
          const locale = loadStudioLocale();
          throw refusal(
            'VALUE',
            studioT(locale, 'hud.cornerRelief.sizeLimitHint', {
              value: String(Math.round(rawSize * 100) / 100),
              max: String(maxSafe),
            }),
          );
        }
        return base.build!(snapped, values);
      },
    } : {}),
  };
}

function wrapSubdBoxCommand(base: Command): Command {
  return {
    ...base,
    defaults(ctx: Ctx) {
      const d = base.defaults?.(ctx) ?? {};
      // Start centred at the origin when the document has no visible bodies yet (#1857).
      if (ctx.bodies.length === 0) {
        return { ...d, x: 0, y: 0, z: 0 };
      }
      return d;
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        const issue = validateSubdBoxValues(values);
        if (issue) {
          const locale = loadStudioLocale();
          const msg = issue.kind === 'dimensions'
            ? studioT(locale, 'subd.validation.positiveDimensions')
            : issue.kind === 'dimensionsMax'
              ? studioT(locale, 'subd.validation.dimensionsMax', { max: String(issue.max) })
              : studioT(locale, 'subd.validation.quadsRange', { min: issue.min, max: issue.max });
          throw refusal('PRIMITIVE_SIZE', msg);
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

const TILTED_FACE_JOIN_OVERLAP_MM = 1e-4;

/**
 * Detects a direct sketch on a tilted (non-axis-aligned) planar solid face such as a 45° chamfer face
 * where one-sided Join extrude starting at `from = 0` can suffer ~1e-15 mm IEEE-754 plane separation
 * and be rejected as `2 separate pieces` (#1568).
 */
export function shouldApplyTiltedFaceJoinOverlap(ctx: Ctx, values: Values): boolean {
  const op = String(values.op ?? '');
  if (op !== 'join' && !op.startsWith('join:')) return false;
  const direction = values.direction !== undefined ? String(values.direction) : 'one-side';
  if (direction !== 'one-side') return false;
  const from = values.from === undefined ? 0 : Number(values.from);
  if (!Number.isFinite(from) || Math.abs(from) > 1e-6) return false;
  const h = Number(values.h);
  if (!Number.isFinite(h) || h <= 0) return false;
  const profile = extrudeProfile(ctx);
  if (!profile) return false;
  const plane = profile.node.plane;
  if (!plane) return false;
  const [nx, ny, nz] = plane.normal;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen <= 1e-9) return false;
  const unx = nx / nLen, uny = ny / nLen, unz = nz / nLen;
  // Axis-aligned planes already align cleanly; only tilted planes (e.g. 45° chamfers) need micro-overlap.
  if (Math.max(Math.abs(unx), Math.abs(uny), Math.abs(unz)) >= 1 - 1e-4) return false;
  const [ox, oy, oz] = plane.origin;
  for (const body of ctx.bodies) {
    if (!body?.mesh?.faces?.length) continue;
    if (body.topology?.kind === 'sheet' || (body.topology?.openShells ?? 0) > 0) continue;
    for (const face of body.mesh.faces) {
      if (face.kind !== 'plane' && face.exact?.kind !== 'plane') continue;
      const fn = face.exact?.kind === 'plane' ? face.exact.n : face.normal;
      const dot = Math.abs(fn[0] * unx + fn[1] * uny + fn[2] * unz);
      if (dot < 1 - 1e-3) continue;
      const signedDist = Math.abs(
        (face.centroid[0] - ox) * unx
        + (face.centroid[1] - oy) * uny
        + (face.centroid[2] - oz) * unz,
      );
      if (signedDist <= 1e-2) {
        return true;
      }
    }
  }
  return false;
}

function wrapStudioExtrudeCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const profile = extrudeProfile(ctx);
      if (profile && isUnexplodedTextSketchNode(profile.node)) {
        return { ok: true };
      }
      return base.available(ctx);
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (shouldApplyTiltedFaceJoinOverlap(ctx, values)) {
          const h = Number(values.h);
          return base.build!(ctx, {
            ...values,
            from: -TILTED_FACE_JOIN_OVERLAP_MM,
            h: h + TILTED_FACE_JOIN_OVERLAP_MM,
          });
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

interface FallbackPivotFaceTarget {
  readonly parent: ReturnType<typeof refOf>;
  readonly faceName: string;
  readonly pull: 'x' | '-x' | 'y' | '-y' | 'z' | '-z';
  readonly neutral: number;
}

function axisDirectionFromNormal(n: readonly [number, number, number]): { axis: 'x' | 'y' | 'z'; sign: 1 | -1; coordIdx: 0 | 1 | 2 } | null {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  if (ax >= 1 - 1e-4 && ay <= 1e-4 && az <= 1e-4) return { axis: 'x', sign: n[0] >= 0 ? 1 : -1, coordIdx: 0 };
  if (ay >= 1 - 1e-4 && ax <= 1e-4 && az <= 1e-4) return { axis: 'y', sign: n[1] >= 0 ? 1 : -1, coordIdx: 1 };
  if (az >= 1 - 1e-4 && ax <= 1e-4 && ay <= 1e-4) return { axis: 'z', sign: n[2] >= 0 ? 1 : -1, coordIdx: 2 };
  return null;
}

/**
 * Fallback resolver for `pivot-face` (`면 회전`) on solid bodies modified by direct edits such as
 * `offset-face` (`Push/Pull`, #1572), where the base stock validator only walks `translate`/`rotate`.
 */
export function resolveDirectPivotFaceFallback(ctx: Ctx): FallbackPivotFaceTarget | null {
  const { faces, edges, bodies, sketches, vertices, profileRegions } = ctx.selection;
  if (
    faces.length !== 1
    || edges.length !== 1
    || bodies.length > 0
    || (sketches?.length ?? 0) > 0
    || (vertices?.length ?? 0) > 0
    || profileRegions
    || ctx.direct?.length
    || faces[0].body !== edges[0].body
  ) {
    return null;
  }
  const body = ctx.bodies[faces[0].body];
  if (!body || body.topology?.kind !== 'solid' || body.topology.bodyCount !== 1) return null;
  const face = body.mesh.faces[faces[0].face];
  const edge = body.mesh.edges[edges[0].edge];
  if (!face || !edge || !edge.straight || edge.faces.length !== 2 || !edge.faces.includes(faces[0].face)) {
    return null;
  }
  if (face.kind !== 'plane' && face.exact?.kind !== 'plane') return null;
  const otherIndex = edge.faces.find(idx => idx !== faces[0].face);
  const other = otherIndex !== undefined ? body.mesh.faces[otherIndex] : undefined;
  if (!other || (other.kind !== 'plane' && other.exact?.kind !== 'plane')) return null;
  const faceDir = axisDirectionFromNormal(face.exact?.kind === 'plane' ? face.exact.n : face.normal);
  const otherDir = axisDirectionFromNormal(other.exact?.kind === 'plane' ? other.exact.n : other.normal);
  if (!faceDir || !otherDir || faceDir.axis === otherDir.axis) return null;
  const pull: FallbackPivotFaceTarget['pull'] = otherDir.sign === -1 ? otherDir.axis : (`-${otherDir.axis}` as FallbackPivotFaceTarget['pull']);
  const neutral = other.centroid[otherDir.coordIdx];
  if (!Number.isFinite(neutral)) return null;
  return {
    parent: refOf(body),
    faceName: face.nativePlaneName ?? face.name,
    pull,
    neutral,
  };
}

function wrapStudioPivotFaceCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const baseAvail = base.available(ctx);
      if (baseAvail.ok) return baseAvail;
      if (resolveDirectPivotFaceFallback(ctx)) return { ok: true };
      return baseAvail;
    },
    handles(ctx: Ctx, values: Values) {
      const existing = base.handles?.(ctx, values) ?? [];
      if (existing.some(h => Boolean(h.arc))) return existing;
      const fSel = ctx.selection.faces[0];
      const eSel = ctx.selection.edges[0];
      const body = fSel ? ctx.bodies[fSel.body] : (eSel ? ctx.bodies[eSel.body] : undefined);
      const face = fSel && body ? body.mesh.faces[fSel.face] : undefined;
      const edge = eSel && body ? body.mesh.edges[eSel.edge] : undefined;
      if (!face || !edge) return existing;
      const dx = edge.b[0] - edge.a[0];
      const dy = edge.b[1] - edge.a[1];
      const dz = edge.b[2] - edge.a[2];
      const elen = Math.hypot(dx, dy, dz);
      if (elen <= 1e-6) return existing;
      const axis: [number, number, number] = [dx / elen, dy / elen, dz / elen];
      const mid: [number, number, number] = [
        (edge.a[0] + edge.b[0]) * 0.5,
        (edge.a[1] + edge.b[1]) * 0.5,
        (edge.a[2] + edge.b[2]) * 0.5,
      ];
      const vx = face.centroid[0] - mid[0];
      const vy = face.centroid[1] - mid[1];
      const vz = face.centroid[2] - mid[2];
      const dot = vx * axis[0] + vy * axis[1] + vz * axis[2];
      const rx = vx - axis[0] * dot;
      const ry = vy - axis[1] * dot;
      const rz = vz - axis[2] * dot;
      const rlen = Math.hypot(rx, ry, rz);
      const radius = Math.max(6, Math.min(40, rlen > 1e-4 ? rlen : 12));
      const fn = face.normal ?? [0, 0, 1];
      const from: [number, number, number] = rlen > 1e-4
        ? [rx / rlen, ry / rlen, rz / rlen]
        : [fn[0], fn[1], fn[2]];
      return [{
        key: 'deg',
        at: [mid[0] + from[0] * radius, mid[1] + from[1] * radius, mid[2] + from[2] * radius],
        dir: axis,
        step: 1,
        unit: 'deg' as const,
        arc: { centre: mid, axis, from },
      }];
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (base.available(ctx).ok) {
          return base.build!(ctx, values);
        }
        const fallback = resolveDirectPivotFaceFallback(ctx);
        if (!fallback) return base.build!(ctx, values);
        const angle = Number(values.deg ?? 5);
        if (!Number.isFinite(angle) || angle === 0 || Math.abs(angle) >= 45) {
          throw refusal('DRAFT_ANGLE', studioT(loadStudioLocale(), 'mesh.draft.angleRangeError'));
        }
        return withNode(ctx.doc, {
          kind: 'draft',
          parent: fallback.parent,
          faces: [fallback.faceName],
          pull: fallback.pull,
          neutral: fallback.neutral,
          angle,
        });
      },
    } : {}),
  };
}

/**
 * Computes an adaptive default SDF voxel size `h` (mm) for `hollow` so CPU previews complete
 * quickly across both small and medium parts while always satisfying `0 < h ≤ t/2` (#1770).
 */
export function computeAdaptiveHollowVoxelMm(
  bounds: { min: readonly [number, number, number]; max: readonly [number, number, number] } | undefined,
  wallMm: number,
  targetMaxVoxels = 24000,
): number {
  const t = Number.isFinite(wallMm) && wallMm > 0 ? wallMm : 2;
  const maxValid = Math.max(0.1, Math.round((t / 2) * 100) / 100);
  if (!bounds) return Math.min(0.5, maxValid);
  const dx = Math.max(1e-3, bounds.max[0] - bounds.min[0]);
  const dy = Math.max(1e-3, bounds.max[1] - bounds.min[1]);
  const dz = Math.max(1e-3, bounds.max[2] - bounds.min[2]);
  const volume = dx * dy * dz;
  if (!Number.isFinite(volume) || volume <= 0) return Math.min(0.5, maxValid);
  const estimatedH = Math.cbrt(volume / Math.max(1000, targetMaxVoxels));
  const rounded = Math.ceil(estimatedH * 20) / 20;
  return Math.max(0.5, Math.min(maxValid, rounded));
}

const HOLLOW_STUDIO_WRAPPED = new WeakMap<Command, Command>();

function wrapStudioHollowCommand(base: Command): Command {
  const resolveSingleVisibleHollowCtx = (ctx: Ctx): Ctx => {
    const selIdx = selectedBodies(ctx.selection);
    if (selIdx.length === 1 && ctx.bodies[selIdx[0]!]) return ctx;
    const visibleEntries = ctx.bodies
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => !lookOf(ctx.doc, b).hidden);
    if (visibleEntries.length === 1) {
      const only = visibleEntries[0]!;
      return {
        ...ctx,
        bodies: [only.b],
        selection: { faces: [], edges: [], bodies: [0] },
      };
    }
    return ctx;
  };
  return {
    ...base,
    available(ctx: Ctx) {
      const resolved = resolveSingleVisibleHollowCtx(ctx);
      const res = base.available(resolved);
      if (!res.ok && /^select one solid body to hollow for printing/i.test(res.reason)) {
        return { ok: false, code: 'MESH_HOLLOW_SELECT_SINGLE', reason: studioT(loadStudioLocale(), 'mesh.hollow.selectSingleHint') };
      }
      return res;
    },
    defaults(ctx: Ctx): Values {
      const resolved = resolveSingleVisibleHollowCtx(ctx);
      const baseDefaults = base.defaults ? base.defaults(resolved) : { t: 2, h: 0.5, drain: 4 };
      const selIdx = selectedBodies(resolved.selection);
      const target = (selIdx.length === 1 ? resolved.bodies[selIdx[0]!] : undefined) ?? (resolved.bodies.length === 1 ? resolved.bodies[0] : undefined);
      const wall = Number(baseDefaults.t ?? 2);
      const adaptiveH = computeAdaptiveHollowVoxelMm(target?.mesh.bounds, wall);
      return {
        ...baseDefaults,
        h: adaptiveH,
      };
    },
    ...(base.handles ? {
      handles: (ctx: Ctx, values: Values) => base.handles!(resolveSingleVisibleHollowCtx(ctx), values),
    } : {}),
    ...(base.build ? {
      build: (ctx: Ctx, values: Values) => base.build!(resolveSingleVisibleHollowCtx(ctx), values),
    } : {}),
  };
}

function wrapStudioRuledSurfaceCommand(base: Command): Command {
  const surfaceExtrudeCmd = () => commands.find(c => c.id === 'surface-extrude');
  const isSingleOpenSketch = (ctx: Ctx): boolean => {
    const skSel = ctx.selection.sketches ?? [];
    if (skSel.length !== 1 || ctx.selection.edges.length > 0 || ctx.selection.faces.length > 0) return false;
    const node = ctx.doc.nodes[skSel[0]!];
    return Boolean(node && node.kind === 'sketch' && (node.profile === 'curve' || node.profile === 'equation-curve' || (node.profile === 'polygon' && node.closed === false)));
  };
  return {
    ...base,
    available(ctx: Ctx) {
      const orig = base.available(ctx);
      if (orig.ok) return orig;
      const se = surfaceExtrudeCmd();
      if (se && isSingleOpenSketch(ctx) && se.available(ctx).ok) {
        return { ok: true };
      }
      return orig;
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (!base.available(ctx).ok && isSingleOpenSketch(ctx)) {
          const se = surfaceExtrudeCmd();
          if (se?.build) {
            const seDefaults = se.defaults?.(ctx) ?? {};
            const len = Number(values.length ?? 12);
            const draft = Number(values.draftAngle ?? 0);
            const sign = values.flip === 'yes' ? -1 : 1;
            return se.build(ctx, {
              ...seDefaults,
              distance: Number.isFinite(len) && len > 0 ? len * sign : 12 * sign,
              draftAngle: Number.isFinite(draft) ? draft : 0,
              direction: 'one',
            });
          }
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

function wrapStudioTrimSurfaceCommand(base: Command): Command {
  const isSheet = (b: Ctx['bodies'][number] | undefined) =>
    Boolean(b && (b.topology?.kind === 'sheet' || (b.topology?.openShells ?? 0) > 0));
  return {
    ...base,
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      const selBodies = selectedBodies(ctx.selection).map(i => ctx.bodies[i]).filter(Boolean);
      const sheet = selBodies.find(isSheet);
      const preselectedTool = sheet ? selBodies.find(b => b.key !== sheet.key) : undefined;
      const otherBody = sheet ? ctx.bodies.find(b => b.key !== sheet.key) : undefined;
      return {
        ...baseDefaults,
        toolMode: preselectedTool ? 'body' : 'plane',
        toolBody: preselectedTool?.key ?? otherBody?.key ?? '',
      };
    },
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? [...base.fields(ctx, values)] : [];
      const selBodies = selectedBodies(ctx.selection).map(i => ctx.bodies[i]).filter(Boolean);
      const sheet = selBodies.find(isSheet);
      const otherBodies = sheet ? ctx.bodies.filter(b => b.key !== sheet.key) : [];
      const locale = loadStudioLocale();
      const enhancedFields: Field[] = [];
      if (otherBodies.length > 0) {
        enhancedFields.push({
          key: 'toolMode',
          label: studioT(locale, 'trimSurface.toolMode'),
          kind: 'choice',
          options: [
            { value: 'plane', label: studioT(locale, 'trimSurface.toolMode.plane') },
            { value: 'body', label: studioT(locale, 'trimSurface.toolMode.body') },
          ],
        });
        if (values.toolMode === 'body') {
          const baseLabels = otherBodies.map(b => bodyName(ctx.doc, b));
          const counts = new Map<string, number>();
          for (const lbl of baseLabels) counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
          const seen = new Map<string, number>();
          const formatUniqueBodyLabel = (b: Ctx['bodies'][number], baseLabel: string): string => {
            if ((counts.get(baseLabel) ?? 0) <= 1) return baseLabel;
            const ord = (seen.get(baseLabel) ?? 0) + 1;
            seen.set(baseLabel, ord);
            const node = ctx.doc.nodes[refOf(b).node];
            const isMoved = node?.kind === 'translate' || node?.kind === 'rotate';
            const suffix = isMoved ? ` · ${studioT(locale, 'trimSurface.movedSuffix')}` : '';
            return `${baseLabel} #${ord}${suffix}`;
          };
          enhancedFields.push({
            key: 'toolBody',
            label: studioT(locale, 'trimSurface.toolBody'),
            kind: 'choice',
            options: otherBodies.map((b, idx) => ({ value: b.key, label: formatUniqueBodyLabel(b, baseLabels[idx]!) })),
          });
        }
      }
      for (const field of baseFields) {
        if (field.key === 'keep' && field.kind === 'choice') {
          const opts = [...field.options];
          if (!opts.some(o => o.value === 'both')) {
            opts.push({ value: 'both', label: studioT(locale, 'trimSurface.keep.both') });
          }
          enhancedFields.push({ ...field, options: opts });
        } else if (values.toolMode === 'body' && (field.key === 'axis' || field.key === 'offset' || field.key === 'nx' || field.key === 'ny' || field.key === 'nz')) {
          continue;
        } else {
          enhancedFields.push(field);
        }
      }
      return enhancedFields;
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        const selIndices = selectedBodies(ctx.selection);
        const selBodies = selIndices.map(i => ctx.bodies[i]).filter(Boolean);
        const sheet = selBodies.find(isSheet);
        if (!sheet) return base.build!(ctx, values);
        const sheetIdx = ctx.bodies.findIndex(b => b.key === sheet.key);
        const wantsBodyTool = values.toolMode === 'body' && typeof values.toolBody === 'string' && values.toolBody.length > 0;
        const toolIdx = wantsBodyTool ? ctx.bodies.findIndex(b => b.key === values.toolBody && b.key !== sheet.key) : -1;
        const effectiveCtx: Ctx = wantsBodyTool && toolIdx >= 0 && sheetIdx >= 0
          ? {
              ...ctx,
              selection: { faces: [], edges: [], bodies: [sheetIdx, toolIdx] },
            }
          : values.toolMode === 'plane' && sheetIdx >= 0
            ? {
                ...ctx,
                selection: { faces: [], edges: [], bodies: [sheetIdx] },
              }
            : ctx;
        if (values.keep === 'both') {
          const docPos = base.build!(effectiveCtx, { ...values, keep: 'positive' });
          const docNeg = base.build!(effectiveCtx, { ...values, keep: 'negative' });
          const negNode = docNeg.nodes[docNeg.nodes.length - 1];
          return negNode ? withNode(docPos, negNode) : docPos;
        }
        return base.build!(effectiveCtx, values);
      },
    } : {}),
  };
}

const MCAD_AXIS_WRAPPED = new WeakMap<Command, Command>();
const MACHINE_ELEMENT_WRAPPED = new WeakMap<Command, Command>();
const COAXIAL_SNAP_WRAPPED = new WeakMap<Command, Command>();

function wrapCoaxialHoleSnapCommand(base: Command): Command {
  return {
    ...base,
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      const snap = resolveCoaxialHoleSnap(ctx);
      if (!snap) return baseDefaults;
      return {
        ...baseDefaults,
        x: snap.x,
        y: snap.y,
        z: snap.z,
      };
    },
    onPick(ctx: Ctx, values: Values, hit) {
      const snap = resolveCoaxialHoleSnap(ctx, hit);
      if (snap) {
        return {
          ...values,
          x: snap.x,
          y: snap.y,
          z: snap.z,
        };
      }
      return base.onPick ? base.onPick(ctx, values, hit) : null;
    },
  };
}

/** Resolve Studio command wrappers (`revolve` direct face, `extrude` unexploded text, `union`/`difference`/`intersect` Combine HUD, `#1173` axis-unconstrained Hole/Pattern/Mirror, and solid-face open-sheet guards). */
const FRAME_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const LOFT_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const SHEET_FORMING_UV_WRAPPED = new WeakMap<Command, Command>();
const SHEET_LOFTED_FLANGE_WRAPPED = new WeakMap<Command, Command>();

function wrapSheetFormingUvCommand(base: Command): Command {
  return {
    ...base,
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return seedSheetFormingUv(base.id, ctx, baseDefaults);
    },
  };
}

function wrapSheetLoftedFlangeCommand(base: Command): Command {
  return {
    ...base,
    build(ctx: Ctx, values: Values) {
      const tVal = Number(values.t ?? values.thickness);
      const limit = resolveSheetLoftedFlangeMaxSafeThicknessMm(values, ctx.doc);
      if (limit && Number.isFinite(tVal) && (tVal >= limit.minRadiusMm - 1e-6 || tVal > limit.maxMm + 1e-6)) {
        const locale = loadStudioLocale();
        throw refusal(
          'SHEET_VALUE',
          studioT(locale, 'hud.loftedFlange.thicknessLimitHint', {
            value: String(Math.round(tVal * 100) / 100),
            max: String(limit.maxMm),
            radius: String(limit.minRadiusMm),
          }),
        );
      }
      return base.build ? base.build(ctx, values) : ctx.doc;
    },
  };
}

const DATUM_CONSTRUCT_WRAPPED = new WeakMap<Command, Command>();

/** Computes the next non-empty auto-incremented default datum name (`Axis1`, `Axis2` / `Pt1`, `Pt2`, #1913). */
export function nextDefaultDatumName(doc: StudioDoc, prefix: 'Axis' | 'Pt'): string {
  const used = new Set<string>();
  for (const node of doc.nodes) {
    if (node.kind !== 'skeleton') continue;
    const raw = (node as { name?: string }).name;
    if (typeof raw === 'string' && raw.trim()) {
      used.add(raw.trim().replace(/\s+/g, '').toLowerCase());
    }
  }
  const lowerPrefix = prefix.toLowerCase();
  let n = 1;
  while (used.has(`${lowerPrefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

function wrapDatumConstructCommand(base: Command): Command {
  const prefix: 'Axis' | 'Pt' = base.id === 'construct-axis' ? 'Axis' : 'Pt';
  return {
    ...base,
    defaults: ctx => {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      const existingName = typeof baseDefaults.name === 'string' ? baseDefaults.name.trim() : '';
      return {
        ...baseDefaults,
        name: existingName || nextDefaultDatumName(ctx.doc, prefix),
      };
    },
  };
}

const DUPLICATE_STUDIO_WRAPPED = new WeakMap<Command, Command>();

function wrapStudioDuplicateCommand(base: Command): Command {
  return {
    ...base,
    build(ctx: Ctx, values: Values): StudioDoc {
      const built = base.build!(ctx, values);
      const srcIdx = selectedBodies(ctx.selection)[0];
      const srcBody = srcIdx !== undefined ? ctx.bodies[srcIdx] : undefined;
      const newOutputKeys = Object.keys(built.outputs).filter(k => !(k in ctx.doc.outputs));

      // Inherit source body material, custom density, color, and opacity onto duplicated outputs (#1871).
      let nextBodies = built.bodies;
      if (srcBody && newOutputKeys.length > 0) {
        const srcLook = lookOf(ctx.doc, srcBody);
        const inherited: Record<string, unknown> = {};
        if (srcLook.material !== undefined) inherited.material = srcLook.material;
        const srcEntry = ctx.doc.bodies?.[srcBody.key] as { customDensityGCm3?: number } | undefined;
        if (srcEntry?.customDensityGCm3 !== undefined) inherited.customDensityGCm3 = srcEntry.customDensityGCm3;
        if (srcLook.color !== undefined) inherited.color = srcLook.color;
        if (srcLook.opacity !== undefined) inherited.opacity = srcLook.opacity;
        if (Object.keys(inherited).length > 0) {
          const bodiesMap = { ...(built.bodies ?? {}) } as Record<string, Record<string, unknown>>;
          for (const key of newOutputKeys) {
            bodiesMap[key] = { ...(bodiesMap[key] ?? {}), ...inherited };
          }
          nextBodies = bodiesMap as StudioDoc['bodies'];
        }
      }

      // Tag the appended translate node with `made.command = 'duplicate'` so Undo reports Duplicate, not Linear Pattern (#1871).
      let nextNodes = built.nodes;
      const appendedCount = built.nodes.length - ctx.doc.nodes.length;
      if (appendedCount > 0) {
        const lastIdx = built.nodes.length - 1;
        const lastNode = built.nodes[lastIdx];
        if (lastNode?.kind === 'translate' && !lastNode.made?.command) {
          nextNodes = [...built.nodes];
          nextNodes[lastIdx] = {
            ...lastNode,
            made: { command: 'duplicate', nodes: appendedCount, values: { ...values } },
          };
        }
      }

      return nextBodies === built.bodies && nextNodes === built.nodes
        ? built
        : { ...built, nodes: nextNodes, ...(nextBodies ? { bodies: nextBodies } : {}) };
    },
  };
}

export function resolveStudioCommand(cmd: Command): Command {
  if (cmd.id === 'duplicate') {
    let wrapped = DUPLICATE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioDuplicateCommand(cmd);
      DUPLICATE_STUDIO_WRAPPED.set(cmd, wrapped);
      DUPLICATE_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'construct-axis' || cmd.id === 'construct-point') {
    let wrapped = DATUM_CONSTRUCT_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapDatumConstructCommand(cmd);
      DATUM_CONSTRUCT_WRAPPED.set(cmd, wrapped);
      DATUM_CONSTRUCT_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (SHEET_FORMING_UV_COMMAND_IDS.has(cmd.id)) {
    let wrapped = SHEET_FORMING_UV_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSheetFormingUvCommand(cmd);
      SHEET_FORMING_UV_WRAPPED.set(cmd, wrapped);
      SHEET_FORMING_UV_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'sheet-lofted-flange') {
    let wrapped = SHEET_LOFTED_FLANGE_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSheetLoftedFlangeCommand(cmd);
      SHEET_LOFTED_FLANGE_WRAPPED.set(cmd, wrapped);
      SHEET_LOFTED_FLANGE_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'loft') {
    let wrapped = LOFT_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioLoftCommand(cmd);
      LOFT_STUDIO_WRAPPED.set(cmd, wrapped);
      LOFT_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'extrude') {
    let wrapped = EXTRUDE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioExtrudeCommand(cmd);
      EXTRUDE_STUDIO_WRAPPED.set(cmd, wrapped);
      EXTRUDE_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'revolve') return STUDIO_REVOLVE_COMMAND;
  if (cmd.id === 'frame-miter') return FRAME_MITER_COMMAND;
  if (cmd.id === 'frame' || cmd.id === 'frame-member' || cmd.id === 'gusset' || cmd.id === 'weld-bead') {
    let wrapped = FRAME_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = cmd.id === 'frame'
        ? wrapFrameCommand(cmd)
        : cmd.id === 'frame-member'
          ? wrapFrameMemberCommand(cmd)
          : cmd.id === 'gusset'
            ? wrapGussetCommand(cmd)
            : wrapWeldBeadCommand(cmd);
      FRAME_STUDIO_WRAPPED.set(cmd, wrapped);
      FRAME_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'fastener' || cmd.id === 'shaft') {
    let wrapped = COAXIAL_SNAP_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapCoaxialHoleSnapCommand(cmd);
      COAXIAL_SNAP_WRAPPED.set(cmd, wrapped);
      COAXIAL_SNAP_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (
    cmd.id === 'hole'
    || cmd.id === 'circular-pattern'
    || cmd.id === 'linear-pattern'
    || cmd.id === 'linear-feature-pattern'
    || cmd.id === 'rectangular-feature-pattern'
    || cmd.id === 'circular-feature-pattern'
    || cmd.id === 'mirror'
    || cmd.id === 'split'
  ) {
    let wrapped = MCAD_AXIS_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = cmd.id === 'hole'
        ? wrapHoleCommand(cmd)
        : cmd.id === 'circular-pattern'
          ? wrapCircularPatternCommand(cmd)
          : cmd.id === 'linear-pattern'
            ? wrapLinearPatternCommand(cmd)
            : cmd.id === 'linear-feature-pattern'
              ? wrapLinearFeaturePatternCommand(cmd)
              : cmd.id === 'rectangular-feature-pattern'
                ? wrapRectangularFeaturePatternCommand(cmd)
                : cmd.id === 'circular-feature-pattern'
                  ? wrapCircularFeaturePatternCommand(cmd)
                  : cmd.id === 'split'
                    ? wrapSplitCommand(cmd)
                    : wrapMirrorCommand(cmd);
      MCAD_AXIS_WRAPPED.set(cmd, wrapped);
      MCAD_AXIS_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (
    cmd.id === 'gear'
    || cmd.id === 'gear-mesh'
    || cmd.id === 'gear-rack'
    || cmd.id === 'cam'
    || cmd.id === 'belt-drive'
    || cmd.id === 'bevel-gear'
    || cmd.id === 'bearing'
  ) {
    let wrapped = MACHINE_ELEMENT_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = cmd.id === 'gear'
        ? wrapGearCommand(cmd)
        : cmd.id === 'gear-mesh'
        ? wrapGearMeshCommand(cmd)
        : cmd.id === 'gear-rack'
          ? wrapGearRackCommand(cmd)
          : cmd.id === 'cam'
            ? wrapCamCommand(cmd)
            : cmd.id === 'belt-drive'
              ? wrapBeltDriveCommand(cmd)
              : cmd.id === 'bevel-gear'
                ? wrapBevelGearCommand(cmd)
                : wrapBearingCommand(cmd);
      MACHINE_ELEMENT_WRAPPED.set(cmd, wrapped);
      MACHINE_ELEMENT_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'thin-extrude') {
    let wrapped = THIN_EXTRUDE_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioThinExtrudeCommand(cmd);
      THIN_EXTRUDE_WRAPPED.set(cmd, wrapped);
      THIN_EXTRUDE_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (isCombineHudCommandId(cmd.id)) {
    let wrapped = COMBINE_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapCombineCommand(cmd);
      COMBINE_WRAPPED.set(cmd, wrapped);
      COMBINE_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'text') {
    let wrapped = TEXT_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapTextCommand(cmd);
      TEXT_STUDIO_WRAPPED.set(cmd, wrapped);
      TEXT_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'subd-from-body') {
    let wrapped = SUBD_CONVERT_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSubdFromBodyCommand(cmd);
      SUBD_CONVERT_WRAPPED.set(cmd, wrapped);
      SUBD_CONVERT_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'rib') {
    let wrapped = PLANAR_RIB_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapPlanarRibCommand(cmd);
      PLANAR_RIB_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'thicken') {
    let wrapped = THICKEN_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapThickenCommand(cmd);
      THICKEN_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'pivot-face') {
    let wrapped = PIVOT_FACE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioPivotFaceCommand(cmd);
      PIVOT_FACE_STUDIO_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'trim-surface') {
    let wrapped = TRIM_SURFACE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioTrimSurfaceCommand(cmd);
      TRIM_SURFACE_STUDIO_WRAPPED.set(cmd, wrapped);
      TRIM_SURFACE_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'ruled-surface') {
    let wrapped = RULED_SURFACE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioRuledSurfaceCommand(cmd);
      RULED_SURFACE_STUDIO_WRAPPED.set(cmd, wrapped);
      RULED_SURFACE_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'hollow') {
    let wrapped = HOLLOW_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioHollowCommand(cmd);
      HOLLOW_STUDIO_WRAPPED.set(cmd, wrapped);
      HOLLOW_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'lattice') {
    let wrapped = LATTICE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioLatticeCommand(cmd);
      LATTICE_STUDIO_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'split-bed') {
    let wrapped = SPLIT_BED_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioSplitBedCommand(cmd);
      SPLIT_BED_STUDIO_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'fit-mesh-section') {
    let wrapped = FIT_MESH_SECTION_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioFitMeshSectionCommand(cmd);
      FIT_MESH_SECTION_STUDIO_WRAPPED.set(cmd, wrapped);
      FIT_MESH_SECTION_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'decimate' || cmd.id === 'convert-mesh-to-cad') {
    let wrapped = MESH_TARGET_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioMeshTargetCommand(cmd);
      MESH_TARGET_STUDIO_WRAPPED.set(cmd, wrapped);
      MESH_TARGET_STUDIO_WRAPPED.set(wrapped, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'panel-cutout') {
    let wrapped = PANEL_CUTOUT_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapPanelCutoutCommand(cmd);
      PANEL_CUTOUT_STUDIO_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'sheet-corner-relief') {
    let wrapped = SHEET_CORNER_RELIEF_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSheetCornerReliefCommand(cmd);
      SHEET_CORNER_RELIEF_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'subd-box') {
    let wrapped = SUBD_BOX_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSubdBoxCommand(cmd);
      SUBD_BOX_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'delete-face') {
    let wrapped = DELETE_FACE_STUDIO_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapStudioDeleteFaceCommand(cmd);
      DELETE_FACE_STUDIO_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (SOLID_FACE_ONLY_COMMAND_IDS.has(cmd.id)) {
    let wrapped = SOLID_FACE_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSolidFaceOnlyCommand(cmd);
      SOLID_FACE_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  return cmd;
}

const RIB_ENGAGEMENT = 1;

interface PlanarRibTarget {
  readonly parent: ReturnType<typeof refOf>;
  readonly faceName: string;
  readonly sign: 1 | -1;
  readonly center: readonly [number, number, number];
}

function planarRibTarget(ctx: Ctx): PlanarRibTarget | null {
  if (
    ctx.selection.faces.length !== 1
    || ctx.selection.edges.length > 0
    || ctx.selection.bodies.length > 0
    || ctx.selection.sketches?.length
    || ctx.selection.vertices?.length
    || ctx.direct?.length
  ) {
    return null;
  }
  const picked = ctx.selection.faces[0];
  const body = ctx.bodies[picked.body];
  const face = body?.mesh.faces[picked.face];
  if (!body || !face || face.kind !== 'plane') return null;
  if (body.topology?.kind !== 'solid' || body.topology.bodyCount !== 1 || (body.topology.openShells ?? 0) > 0) {
    return null;
  }
  const nz = face.normal[2];
  if (Math.abs(nz) < 1 - 1e-6) return null;
  const sign: 1 | -1 = nz > 0 ? 1 : -1;
  const faceName = face.name.split('+')[0] || (sign > 0 ? 'top' : 'bottom');
  const anchor = ctx.pick ?? face.centroid;
  const z = face.nativeAxisPlane?.axis === 'z' ? face.nativeAxisPlane.at : face.centroid[2];
  return { parent: refOf(body), faceName, sign, center: [anchor[0], anchor[1], z] };
}

function wrapPlanarRibCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (hasPickedOpenSheetFace(ctx)) {
        return { ok: false, code: 'SOLID_FACE_REQUIRED', reason: studioT(loadStudioLocale(), 'prereq.solidFaceRequired') };
      }
      if (ribAttachment(ctx)) return base.available(ctx);
      if (planarRibTarget(ctx)) return { ok: true };
      return base.available(ctx);
    },
    defaults(ctx: Ctx): Values {
      if (ribAttachment(ctx)) return { ...(base.defaults?.(ctx) ?? {}), flip: 'no' };
      const target = planarRibTarget(ctx);
      if (!target) return { ...(base.defaults?.(ctx) ?? {}), flip: 'no' };
      return {
        length: 20,
        width: 2,
        height: 5,
        x: Math.round(target.center[0] * 2) / 2,
        y: Math.round(target.center[1] * 2) / 2,
        flip: 'no',
      };
    },
    steps(ctx: Ctx, values: Values) {
      const flipped = values.flip === 'yes';
      const att = ribAttachment(ctx);
      if (att) {
        const s = flipped ? -att.sign : att.sign;
        return [{
          label: 'Attachment',
          text: `${s > 0 ? 'Top · +Z' : 'Bottom · −Z'} · ${att.opening}`,
          done: true,
        }];
      }
      const target = planarRibTarget(ctx);
      if (!target) return base.steps?.(ctx, values) ?? [];
      const s = flipped ? -target.sign : target.sign;
      return [{
        label: 'Attachment',
        text: `${s > 0 ? 'Top · +Z' : 'Bottom · −Z'} · ${target.faceName}`,
        done: true,
      }];
    },
    handles(ctx: Ctx, values: Values) {
      const flipped = values.flip === 'yes';
      const att = ribAttachment(ctx);
      const target = att ? null : planarRibTarget(ctx);
      const z = att ? att.attachment.p[2] : target?.center[2];
      const baseSign = att ? att.sign : target?.sign;
      if (z === undefined || baseSign === undefined) return [];
      const [length, height, x, y] = [values.length, values.height, values.x, values.y].map(Number);
      if (![length, height, x, y].every(Number.isFinite)) return [];
      const s = flipped ? -baseSign : baseSign;
      // Clamp visual length & height handles within target body bounds so oversized input never sends the gizmo behind ViewCube (#1370, #1378).
      const pickedBodyIdx = ctx.selection.faces[0]?.body ?? ctx.selection.bodies[0];
      const bodyBounds = pickedBodyIdx !== undefined ? ctx.bodies[pickedBodyIdx]?.mesh.bounds : undefined;
      const maxVisualLen = bodyBounds ? Math.max(0.5, bodyBounds.max[0] - bodyBounds.min[0]) : Infinity;
      const maxVisualHeight = bodyBounds
        ? Math.max(1, bodyBounds.max[0] - bodyBounds.min[0], bodyBounds.max[1] - bodyBounds.min[1], bodyBounds.max[2] - bodyBounds.min[2])
        : Infinity;
      const visualLen = Math.min(Math.max(0.5, length), maxVisualLen);
      const visualHeight = Math.min(Math.max(0.1, height), maxVisualHeight);
      return [
        { key: 'x', at: [x, y, z], dir: [1, 0, 0], pair: { key: 'y', dir: [0, 1, 0] } },
        { key: 'height', at: [x, y, z + s * visualHeight], dir: [0, 0, s], min: 0.1 },
        { key: 'length', at: [x + visualLen / 2, y, z + s * (visualHeight / 2)], dir: [1, 0, 0], min: 0.5, scale: 2 },
      ];
    },
    build(ctx: Ctx, values: Values) {
      if (hasPickedOpenSheetFace(ctx)) {
        throw new Error(studioT(loadStudioLocale(), 'prereq.solidFaceRequired'));
      }
      const flipped = values.flip === 'yes';
      const att = ribAttachment(ctx);
      if (att && !flipped) return base.build!(ctx, values);
      const target = att
        ? { parent: att.parent, sign: (flipped ? -att.sign : att.sign) as 1 | -1, center: att.attachment.p as readonly [number, number, number] }
        : planarRibTarget(ctx);
      if (!target) return base.build!(ctx, values);
      const [length, width, height, x, y] = [values.length, values.width, values.height, values.x, values.y].map(Number);
      if (
        ![length, width, height].every(v => Number.isFinite(v) && v > CadNumericPolicy.linearTolerance)
        || !Number.isFinite(x)
        || !Number.isFinite(y)
      ) {
        throw refusal('VALUE', 'Enter a positive length, width and protrusion, and a finite centre.');
      }
      const z = target.center[2];
      const s = att ? target.sign : (flipped ? -target.sign : target.sign);
      const min: [number, number, number] = [x - length / 2, y - width / 2, z - (s > 0 ? RIB_ENGAGEMENT : height)];
      const max: [number, number, number] = [x + length / 2, y + width / 2, z + (s > 0 ? height : RIB_ENGAGEMENT)];
      if (![...min, ...max].every(v => Math.abs(v) <= CadNumericPolicy.coordinateAbs)) {
        throw refusal('VALUE', 'The rib must fit within the model coordinate range.');
      }
      return withNode(ctx.doc, { kind: 'rib', parent: target.parent, min, max });
    },
  };
}

const THICKEN_WRAPPED = new WeakMap<Command, Command>();
const LATTICE_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const SPLIT_BED_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const FIT_MESH_SECTION_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const MESH_TARGET_STUDIO_WRAPPED = new WeakMap<Command, Command>();
const DELETE_FACE_STUDIO_WRAPPED = new WeakMap<Command, Command>();

function isStudioMeshBodyCandidate(ctx: Ctx, bodyIdx: number): boolean {
  const body = ctx.bodies[bodyIdx];
  if (!body) return false;
  if (body.family === 'faceted' || body.family === 'mesh') return true;
  const nodeIdx = body.ref?.node;
  return typeof nodeIdx === 'number' && ctx.doc.nodes[nodeIdx]?.kind === 'mesh';
}

/**
 * Resolves a context for `decimate` (`Simplify mesh`) and `convert-mesh-to-cad` (`To B-Rep`):
 * - Uses the explicitly selected mesh body when `selectedBodies(ctx.selection).length === 1`.
 * - Auto-targets the single visible mesh/faceted body in the document (e.g. after `Convert to Mesh`
 *   hides the original B-Rep solid, or after `Hollow`) when `selectedBodies(ctx.selection).length === 0` (#2023).
 */
function resolveStudioMeshTargetCtx(ctx: Ctx): Ctx | null {
  const picked = selectedBodies(ctx.selection);
  if (picked.length > 1) return null;
  if (picked.length === 1) {
    return isStudioMeshBodyCandidate(ctx, picked[0]!) ? ctx : null;
  }
  const visibleMeshIndices: number[] = [];
  const allMeshIndices: number[] = [];
  for (let i = 0; i < ctx.bodies.length; i++) {
    if (!isStudioMeshBodyCandidate(ctx, i)) continue;
    allMeshIndices.push(i);
    if (!lookOf(ctx.doc, ctx.bodies[i]!).hidden) {
      visibleMeshIndices.push(i);
    }
  }
  const targetIdx = visibleMeshIndices.length === 1
    ? visibleMeshIndices[0]!
    : (visibleMeshIndices.length === 0 && allMeshIndices.length === 1 ? allMeshIndices[0]! : -1);
  if (targetIdx < 0) return null;
  return {
    ...ctx,
    selection: {
      faces: [],
      edges: [],
      bodies: [targetIdx],
    },
  };
}

function wrapStudioMeshTargetCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const resolved = resolveStudioMeshTargetCtx(ctx);
      if (resolved) return base.available(resolved);
      return {
        ok: false,
        reason: studioT(loadStudioLocale(), 'prereq.reason.meshBody'),
      };
    },
    defaults(ctx: Ctx) {
      const resolved = resolveStudioMeshTargetCtx(ctx) ?? ctx;
      return base.defaults?.(resolved) ?? {};
    },
    fields(ctx: Ctx, values: Values) {
      const resolved = resolveStudioMeshTargetCtx(ctx) ?? ctx;
      return base.fields?.(resolved, values) ?? [];
    },
    derive(ctx: Ctx, values: Values, changed, previous) {
      if (!base.derive) return values;
      const resolved = resolveStudioMeshTargetCtx(ctx) ?? ctx;
      return base.derive(resolved, values, changed, previous);
    },
    steps(ctx: Ctx, values: Values) {
      const resolved = resolveStudioMeshTargetCtx(ctx) ?? ctx;
      return base.steps?.(resolved, values) ?? [];
    },
    handles(ctx: Ctx, values: Values) {
      const resolved = resolveStudioMeshTargetCtx(ctx) ?? ctx;
      return base.handles?.(resolved, values) ?? [];
    },
    onPick(ctx: Ctx, values: Values, hit) {
      if (!base.onPick) return null;
      const resolved = resolveStudioMeshTargetCtx(ctx) ?? ctx;
      return base.onPick(resolved, values, hit);
    },
    build(ctx: Ctx, values: Values) {
      const resolved = resolveStudioMeshTargetCtx(ctx);
      if (!resolved) {
        throw refusal('BAD_REFERENCE', studioT(loadStudioLocale(), 'prereq.reason.meshBody'));
      }
      if (base.id === 'decimate' && values.maxError !== undefined && values.maxError !== '') {
        const maxErr = Number(values.maxError);
        if (!Number.isFinite(maxErr) || maxErr < 0) {
          throw refusal('VALUE', studioT(loadStudioLocale(), 'decimate.validation.maxErrorNonNegative'));
        }
      }
      return base.build!(resolved, values);
    },
  };
}

function sourceNodeOfFaceName(nodes: StudioDoc['nodes'], faceName: string) {
  const dot = faceName.indexOf('.');
  if (dot <= 0) return undefined;
  const fid = faceName.slice(0, dot);
  for (let i = 0; i < nodes.length; i++) {
    if (featureId(nodes, i) === fid) return { index: i, node: nodes[i]! };
  }
  return undefined;
}

/**
 * Resolves generalized B-Rep `delete-face` healing targets for multi-edge `chamfer` / `fillet`
 * bevels, coaxial through-hole walls, and history-free base/imported solids (#2037).
 */
export function resolveStudioGeneralizedDeleteFaceTargets(
  ctx: Ctx,
): { readonly parent: { readonly node: number; readonly side: 'solid' }; readonly faces: readonly string[] } | null {
  const { selection } = ctx;
  if (
    selection.faces.length < 1
    || selection.edges.length > 0
    || selection.bodies.length > 0
    || selection.sketches?.length
    || selection.vertices?.length
    || selection.profileRegions
    || ctx.direct?.length
  ) {
    return null;
  }
  let targetBodyIdx: number | null = null;
  let parentRef: { readonly node: number; readonly side: 'solid' } | null = null;
  const faceNames: string[] = [];
  for (const pick of selection.faces) {
    if (targetBodyIdx !== null && pick.body !== targetBodyIdx) return null;
    targetBodyIdx = pick.body;
    const body = ctx.bodies[pick.body];
    const ref = body?.ref;
    const face = body?.mesh.faces[pick.face];
    if (!body || !ref || ref.side !== 'solid' || !face || face.facet) return null;
    if (!Number.isFinite(face.area) || face.area <= 0) return null;
    const parentNode = ctx.doc.nodes[ref.node];
    let nativeName: string | undefined;
    if (face.kind === 'plane') {
      nativeName = face.nativePlaneName
        ?? face.nativeFaces?.find(m => !!m.name && !/[+\0]/.test(m.name))?.name
        ?? (face.name && !/[+\0]/.test(face.name) ? face.name : undefined);
      if (!nativeName) return null;
      const source = sourceNodeOfFaceName(ctx.doc.nodes, nativeName);
      const isSupported = (source?.node.kind === 'chamfer')
        || parentNode?.kind === 'base-feature'
        || parentNode?.kind === 'import';
      if (!isSupported) return null;
    } else if (face.kind === 'curved') {
      const validMembers = (face.nativeFaces ?? [])
        .filter(m => m.kind === 'curved' && !!m.name && !/[+\0]/.test(m.name))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      nativeName = validMembers[0]?.name
        ?? (face.name && !/[+\0]/.test(face.name) ? face.name : undefined);
      if (!nativeName) return null;
      const source = sourceNodeOfFaceName(ctx.doc.nodes, nativeName);
      const isSupported = Boolean(
        source && (
          source.node.kind === 'fillet'
          || (source.node.kind === 'hole' && source.node.depth === undefined && !source.node.countersink)
        ),
      ) || parentNode?.kind === 'base-feature' || parentNode?.kind === 'import';
      if (!isSupported) return null;
    } else {
      return null;
    }
    parentRef = { node: ref.node, side: 'solid' };
    if (!faceNames.includes(nativeName)) faceNames.push(nativeName);
  }
  if (!parentRef || faceNames.length === 0) return null;
  return { parent: parentRef, faces: faceNames };
}

function wrapStudioDeleteFaceCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const native = base.available(ctx);
      if (native.ok) return native;
      if (resolveStudioGeneralizedDeleteFaceTargets(ctx)) return { ok: true };
      return native;
    },
    build(ctx: Ctx, values: Values) {
      if (base.available(ctx).ok) return base.build!(ctx, values);
      const generalized = resolveStudioGeneralizedDeleteFaceTargets(ctx);
      if (!generalized) return base.build!(ctx, values);
      let nextDoc = ctx.doc;
      for (let i = 0; i < generalized.faces.length; i++) {
        nextDoc = withNode(nextDoc, {
          kind: 'delete-face',
          parent: i === 0 ? generalized.parent : { node: nextDoc.nodes.length - 1, side: 'solid' },
          faces: [generalized.faces[i]!],
          generalized: true,
        });
      }
      return nextDoc;
    },
  };
}

const CUSTOM_BED_PRINTER_ID = 'custom-bed';

/**
 * Filters `ctx.bodies` for `split-bed` so an internal lattice infill mesh body does not shadow
 * the outer solid part body when computing bed fit bounds (#1811).
 */
export function solidTargetCtxForSplitBed(ctx: Ctx): Ctx {
  const isInfillMesh = (b: Ctx['bodies'][number]): boolean => {
    const node = b.ref ? ctx.doc.nodes[b.ref.node] : undefined;
    return node?.kind === 'mesh' && (node.role === 'infill' || node.name === 'lattice');
  };
  const selIdx = selectedBodies(ctx.selection);
  if (selIdx.length === 1 && ctx.bodies[selIdx[0]] && !isInfillMesh(ctx.bodies[selIdx[0]]!)) {
    return ctx;
  }
  const visibleSolids = ctx.bodies.filter(b => !lookOf(ctx.doc, b).hidden && b.family !== 'faceted' && !isInfillMesh(b));
  if (visibleSolids.length === 1 && ctx.bodies.length > 1) {
    return { ...ctx, bodies: visibleSolids, selection: { faces: [], edges: [], bodies: [0] } };
  }
  return ctx;
}

/**
 * Wraps `split-bed` to:
 * 1) Prefer the outer solid body over internal lattice infill meshes (#1811), and
 * 2) Provide a `Custom bed size` option with explicit `Bed X / Bed Y / Bed Z` (mm) inputs
 *    so users can test and split small parts on arbitrary printer volumes (#1811).
 */
export function wrapStudioSplitBedCommand(base: Command): Command {
  const withCustomPrinter = (ctx: Ctx, values: Values): Ctx => {
    const solidCtx = solidTargetCtxForSplitBed(ctx);
    if (String(values.printer ?? '') !== CUSTOM_BED_PRINTER_ID) return solidCtx;
    const bx = Number(values.bedX ?? 40);
    const by = Number(values.bedY ?? 40);
    const bz = Number(values.bedZ ?? 40);
    if (!Number.isFinite(bx) || bx <= 0 || !Number.isFinite(by) || by <= 0 || !Number.isFinite(bz) || bz <= 0) {
      throw refusal('BAD_VALUES', 'Custom bed size X, Y, and Z must be positive numbers (mm).');
    }
    const customProfile = {
      id: CUSTOM_BED_PRINTER_ID,
      label: `Custom (${bx}×${by}×${bz} mm)`,
      process: solidCtx.doc.process ?? 'fdm',
      buildVolume: [bx, by, bz] as [number, number, number],
      layerHeight: 0.2,
      source: 'user' as const,
    };
    const existing = (solidCtx.printers ?? []).filter(p => p.id !== CUSTOM_BED_PRINTER_ID);
    return { ...solidCtx, printers: [...existing, customProfile] };
  };
  return {
    ...base,
    available(ctx: Ctx) {
      return base.available(solidTargetCtxForSplitBed(ctx));
    },
    defaults(ctx: Ctx) {
      const solidCtx = solidTargetCtxForSplitBed(ctx);
      const baseDefaults = base.defaults?.(solidCtx) ?? {};
      return {
        ...baseDefaults,
        bedX: 40,
        bedY: 40,
        bedZ: 40,
      };
    },
    fields(ctx: Ctx, values: Values) {
      const solidCtx = solidTargetCtxForSplitBed(ctx);
      const baseFields = base.fields?.(solidCtx, values) ?? [];
      const out: Field[] = [];
      for (const f of baseFields) {
        if (f.key === 'printer' && f.kind === 'choice') {
          out.push({
            ...f,
            options: [
              ...f.options,
              { value: CUSTOM_BED_PRINTER_ID, label: 'Custom bed size (X×Y×Z)' },
            ],
          });
          if (String(values.printer ?? '') === CUSTOM_BED_PRINTER_ID) {
            out.push(
              { key: 'bedX', label: 'Bed X', kind: 'mm', min: 10 },
              { key: 'bedY', label: 'Bed Y', kind: 'mm', min: 10 },
              { key: 'bedZ', label: 'Bed Z', kind: 'mm', min: 10 },
            );
          }
        } else {
          out.push(f);
        }
      }
      return out;
    },
    handles(ctx: Ctx, values: Values) {
      return base.handles?.(solidTargetCtxForSplitBed(ctx), values) ?? [];
    },
    build(ctx: Ctx, values: Values) {
      const nextCtx = withCustomPrinter(ctx, values);
      return base.build!(nextCtx, values);
    },
  };
}

/**
 * Filters `ctx.bodies` to active (visible) bodies for `lattice` so hidden source solids left
 * behind by Convert to Mesh or Convergent never trigger a false multi-body deadlock (#1553).
 */
function activeBodiesCtxForLattice(ctx: Ctx): Ctx {
  const selIdx = selectedBodies(ctx.selection);
  if (selIdx.length === 1 && ctx.bodies[selIdx[0]]) {
    const picked = ctx.bodies[selIdx[0]];
    if (!lookOf(ctx.doc, picked).hidden) {
      return { ...ctx, bodies: [picked], selection: { faces: [], edges: [], bodies: [0] } };
    }
  }
  const visible = ctx.bodies.filter(b => !lookOf(ctx.doc, b).hidden);
  if (visible.length > 0 && visible.length < ctx.bodies.length) {
    return { ...ctx, bodies: visible };
  }
  return ctx;
}

function evalTpmsScalar(kind: string, p: readonly [number, number, number], o: readonly [number, number, number], L: number): number {
  const w = (2 * Math.PI) / L;
  const X = w * (p[0] - o[0]);
  const Y = w * (p[1] - o[1]);
  const Z = w * (p[2] - o[2]);
  if (kind === 'schwarz-p') return Math.cos(X) + Math.cos(Y) + Math.cos(Z);
  if (kind === 'schwarz-d') {
    return Math.sin(X) * Math.sin(Y) * Math.sin(Z)
      + Math.sin(X) * Math.cos(Y) * Math.cos(Z)
      + Math.cos(X) * Math.sin(Y) * Math.cos(Z)
      + Math.cos(X) * Math.cos(Y) * Math.sin(Z);
  }
  if (kind === 'lidinoid') {
    return 0.5 * (Math.sin(2 * X) * Math.cos(Y) * Math.sin(Z) + Math.sin(2 * Y) * Math.cos(Z) * Math.sin(X) + Math.sin(2 * Z) * Math.cos(X) * Math.sin(Y))
      - 0.5 * (Math.cos(2 * X) * Math.cos(2 * Y) + Math.cos(2 * Y) * Math.cos(2 * Z) + Math.cos(2 * Z) * Math.cos(2 * X))
      + 0.15;
  }
  return Math.sin(X) * Math.cos(Y) + Math.sin(Y) * Math.cos(Z) + Math.sin(Z) * Math.cos(X);
}

/**
 * Generates a TPMS infill mesh inside a voxel-hollowed cavity (`mesh[name='cavity']` -> `difference`)
 * when `planHollow` fell back from exact shell to voxel cavity subtraction (#1997).
 */
function buildVoxelHollowLatticeDoc(
  doc: StudioDoc,
  cavityNodeIdx: number,
  values: Values,
): StudioDoc {
  const kind = String(values.kind ?? 'gyroid');
  const L = Number(values.cell ?? 8);
  const k = Number(values.thickness ?? 0.6);
  const rawH = Number(values.h ?? L / 12);
  if (!(L > 0 && k > 0 && k < 1.5 && rawH > 0 && rawH <= L / 4 + 1e-9)) {
    throw refusal('BAD_VALUES', `a cell L > 0, a band 0 < k < 1.5 and a voxel 0 < h ≤ L/4 (L ${L}, k ${k}, h ${rawH})`);
  }
  const cavEval = evaluateDoc({ ...doc, nodes: doc.nodes.slice(0, cavityNodeIdx + 1), outputs: {} }, 0);
  const cavBody = cavEval.ok ? cavEval.bodies.find(b => b.ref?.node === cavityNodeIdx) : undefined;
  if (!cavBody || !cavBody.mesh.positions.length || !cavBody.mesh.indices.length) {
    throw refusal('NOT_HOLLOW', 'the hollowed cavity could not be evaluated');
  }
  const lo = cavBody.mesh.bounds.min;
  const hi = cavBody.mesh.bounds.max;
  const spanX = Math.max(1e-3, hi[0] - lo[0]);
  const spanY = Math.max(1e-3, hi[1] - lo[1]);
  const spanZ = Math.max(1e-3, hi[2] - lo[2]);
  const MAX_VOXEL_NODES = 350_000;
  let h = rawH;
  const estNodes = (step: number) =>
    (Math.ceil(spanX / step) + 5) * (Math.ceil(spanY / step) + 5) * (Math.ceil(spanZ / step) + 5);
  if (estNodes(h) > MAX_VOXEL_NODES) {
    h = Math.max(h, Math.cbrt((spanX * spanY * spanZ) / (MAX_VOXEL_NODES * 0.65)));
  }
  const o: [number, number, number] = [
    lo[0] - 2 * h + (1 / Math.PI) * h,
    lo[1] - 2 * h + (1 / Math.E) * h,
    lo[2] - 2 * h + (Math.SQRT2 - 1) * h,
  ];
  const n: [number, number, number] = [
    Math.ceil((hi[0] - o[0] + 2 * h) / h) + 1,
    Math.ceil((hi[1] - o[1] + 2 * h) / h) + 1,
    Math.ceil((hi[2] - o[2] + 2 * h) / h) + 1,
  ];
  const inside = voxelInsideFlags(cavBody.mesh.positions, cavBody.mesh.indices, o, h, n);
  const total = n[0] * n[1] * n[2];
  const psi = new Float64Array(total);
  const origin: [number, number, number] = [lo[0], lo[1], lo[2]];
  const grid = { o, h, n, phi: psi };
  const tau = 1e-4;
  for (let id = 0; id < total; id++) {
    if (!inside[id]) {
      psi[id] = -1;
      continue;
    }
    const p = voxelNode(grid, id);
    const G = evalTpmsScalar(kind, p, origin, L);
    let v = Math.min(k - G, k + G);
    if (Math.abs(v) < tau) v = -tau;
    psi[id] = v;
  }
  const mesh = marchingTetrahedra(grid);
  if (!mesh.indices.length) {
    throw refusal('NO_LATTICE', `no lattice is left in the cavity at L ${L}, k ${k}`);
  }
  return withNode(doc, {
    kind: 'mesh',
    name: 'lattice',
    role: 'infill',
    unit: 'mm',
    representation: 'facets',
    positions: Array.from(mesh.positions),
    indices: Array.from(mesh.indices),
    made: {
      command: 'lattice',
      values: {
        kind,
        cell: L,
        thickness: k,
        h: rawH,
      },
    },
  } as Parameters<typeof withNode>[1]);
}

function wrapStudioLatticeCommand(base: Command): Command {
  const resolveTargetVoxelCavity = (resolved: Ctx): number => {
    if (resolved.bodies.length !== 1) return -1;
    const targetBody = resolved.bodies[0];
    if (!targetBody || lookOf(resolved.doc, targetBody).hidden) return -1;
    return findVoxelHollowCavityNodeIndex(resolved.doc.nodes, targetBody.ref?.node);
  };
  return {
    ...base,
    available(ctx: Ctx) {
      const resolved = activeBodiesCtxForLattice(ctx);
      const baseAvail = base.available(resolved);
      if (baseAvail.ok) return baseAvail;
      if (resolveTargetVoxelCavity(resolved) >= 0) {
        return { ok: true };
      }
      return baseAvail;
    },
    handles(ctx: Ctx, values: Values) {
      return base.handles?.(activeBodiesCtxForLattice(ctx), values) ?? [];
    },
    build(ctx: Ctx, values: Values) {
      const resolved = activeBodiesCtxForLattice(ctx);
      const built = base.available(resolved).ok
        ? base.build!(resolved, values)
        : (() => {
            const cavIdx = resolveTargetVoxelCavity(resolved);
            if (cavIdx >= 0) {
              return buildVoxelHollowLatticeDoc(resolved.doc, cavIdx, values);
            }
            return base.build!(resolved, values);
          })();
      const lastIdx = built.nodes.length - 1;
      const last = built.nodes[lastIdx];
      if (last?.kind === 'mesh' && (last.role === 'infill' || last.name === 'lattice')) {
        const madeValues = {
          kind: String(values.kind ?? 'gyroid'),
          cell: Number(values.cell ?? 8),
          thickness: Number(values.thickness ?? 0.6),
          h: Number(values.h ?? 0.5),
        };
        return {
          ...built,
          nodes: built.nodes.map((n, i) => (
            i === lastIdx
              ? ({ ...n, made: { command: 'lattice', values: madeValues } } as typeof n)
              : n
          )),
        };
      }
      return built;
    },
  };
}

/**
 * Attaches a 3D plane-offset arrow gizmo to `fit-mesh-section` along the chosen XY/XZ/YZ plane
 * normal within the mesh body's symmetric bounding half-span (#1553).
 */
function wrapStudioFitMeshSectionCommand(base: Command): Command {
  return {
    ...base,
    handles(ctx: Ctx, values: Values) {
      const existing = base.handles?.(ctx, values) ?? [];
      if (existing.length > 0) return existing;
      const selIdx = selectedBodies(ctx.selection);
      const target = (selIdx.length === 1 ? ctx.bodies[selIdx[0]] : undefined)
        ?? ctx.bodies.find(b => b.family === 'faceted' && !lookOf(ctx.doc, b).hidden)
        ?? ctx.bodies.find(b => !lookOf(ctx.doc, b).hidden)
        ?? ctx.bodies[0];
      if (!target) return [];
      const { min, max } = target.mesh.bounds;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      const cz = (min[2] + max[2]) / 2;
      const plane = String(values.plane ?? 'xy');
      const axisIdx = plane === 'yz' ? 0 : plane === 'xz' ? 1 : 2;
      const dir: [number, number, number] = axisIdx === 0 ? [1, 0, 0] : axisIdx === 1 ? [0, 1, 0] : [0, 0, 1];
      const halfSpan = Math.max(10, Math.ceil(((max[axisIdx] - min[axisIdx]) / 2) * 1.25));
      const offset = Number(values.offset ?? 0);
      const safeOffset = Number.isFinite(offset) ? offset : 0;
      return [{
        key: 'offset',
        at: [
          cx + dir[0] * safeOffset,
          cy + dir[1] * safeOffset,
          cz + dir[2] * safeOffset,
        ],
        dir,
        min: -halfSpan,
        max: halfSpan,
        step: 0.5,
        unit: 'mm',
      }];
    },
  };
}

function selectedSheetBodyForThicken(ctx: Ctx) {
  const seen = new Set<number>();
  const sheets: Ctx['bodies'][number][] = [];
  const visit = (bi: number) => {
    if (seen.has(bi)) return;
    seen.add(bi);
    const body = ctx.bodies[bi];
    if (body?.topology?.kind === 'sheet') sheets.push(body);
  };
  for (const bi of ctx.selection.bodies) visit(bi);
  for (const f of ctx.selection.faces) visit(f.body);
  for (const e of ctx.selection.edges) visit(e.body);
  return sheets.length === 1 ? sheets[0] : null;
}

function wrapThickenCommand(base: Command): Command {
  return {
    ...base,
    steps(ctx: Ctx, values: Values) {
      const sheet = selectedSheetBodyForThicken(ctx);
      if (sheet) {
        const displayName = formatTreeFeatureLabel(bodyName(ctx.doc, sheet), loadStudioLocale());
        return [{ label: 'Target sheet', text: displayName, done: true }];
      }
      return base.steps?.(ctx, values) ?? [];
    },
    handles(ctx: Ctx, values: Values) {
      const sheet = selectedSheetBodyForThicken(ctx);
      if (sheet) {
        const safeMax = computeSheetSafeMaxThicknessMm(sheet, values.side);
        const rawT = Number(values.t);
        if (safeMax !== null && Number.isFinite(rawT) && rawT > safeMax) {
          // Clamp the visual arrow offset to the safe maximum so rejected oversized thickness never detaches the gizmo into empty space (#1372).
          return base.handles?.(ctx, { ...values, t: safeMax }) ?? [];
        }
      }
      return base.handles?.(ctx, values) ?? [];
    },
    build(ctx: Ctx, values: Values) {
      const built = base.build!(ctx, values);
      const sheet = selectedSheetBodyForThicken(ctx);
      if (!sheet) return built;
      const lastIdx = built.nodes.length - 1;
      const last = built.nodes[lastIdx];
      if (last?.kind === 'thicken' && typeof last.name === 'string' && /^b\d+$/.test(last.name)) {
        const userLabel = bodyName(ctx.doc, sheet);
        const nextNode = { ...last, name: userLabel && !/^b\d+$/.test(userLabel) ? userLabel : 'Surface' };
        return {
          ...built,
          nodes: built.nodes.map((n, i) => (i === lastIdx ? nextNode : n)),
        };
      }
      return built;
    },
  };
}

interface DerivedThinExtrudeTarget {
  readonly ctx: Ctx;
  readonly defaultWallSide: 'other-side' | 'symmetric';
  readonly profileLabel: string;
}

function stripSketchHoles(node: SketchNode): SketchNode {
  if (!('holes' in node) || !node.holes?.length) return node;
  const clone = { ...node } as Record<string, unknown>;
  delete clone.holes;
  return clone as unknown as SketchNode;
}

function chainCoplanarStraightEdges2D(
  segments: readonly (readonly [readonly [number, number], readonly [number, number]])[],
): { readonly points: [number, number][]; readonly closed: boolean } | null {
  if (segments.length === 0) return null;
  const tol = 1e-3;
  const near = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  const used = new Array<boolean>(segments.length).fill(false);
  used[0] = true;
  const chain: [number, number][] = [
    [round6(segments[0][0][0]), round6(segments[0][0][1])],
    [round6(segments[0][1][0]), round6(segments[0][1][1])],
  ];
  let progress = true;
  while (progress) {
    progress = false;
    for (let i = 0; i < segments.length; i++) {
      if (used[i]) continue;
      const [p0, p1] = segments[i];
      const head = chain[0];
      const tail = chain[chain.length - 1];
      if (near(tail, p0)) {
        chain.push([round6(p1[0]), round6(p1[1])]);
        used[i] = true;
        progress = true;
      } else if (near(tail, p1)) {
        chain.push([round6(p0[0]), round6(p0[1])]);
        used[i] = true;
        progress = true;
      } else if (near(head, p1)) {
        chain.unshift([round6(p0[0]), round6(p0[1])]);
        used[i] = true;
        progress = true;
      } else if (near(head, p0)) {
        chain.unshift([round6(p1[0]), round6(p1[1])]);
        used[i] = true;
        progress = true;
      }
    }
  }
  if (used.some(u => !u)) return null;
  const closed = chain.length >= 4 && near(chain[0], chain[chain.length - 1]);
  if (closed) chain.pop();
  return chain.length >= 2 ? { points: chain, closed } : null;
}

function resolveThinExtrudeDerivedTarget(ctx: Ctx): DerivedThinExtrudeTarget | null {
  const { faces, edges, bodies, sketches } = ctx.selection;
  if (bodies.length > 0 || (sketches?.length ?? 0) > 0 || (ctx.direct?.length ?? 0) > 0 || (ctx.selection.sketchEdges?.indices.length ?? 0) > 0) {
    return null;
  }
  // 1. Direct planar face selection (with or without interior holes): extrude outer boundary inward flush onto the face.
  if (faces.length === 1 && edges.length === 0) {
    const faceSel = faces[0];
    const mf = ctx.bodies[faceSel.body]?.mesh.faces[faceSel.face];
    if (!mf || mf.kind !== 'plane') return null;
    const p = extrudeProfile(ctx);
    if (!p || !p.fresh) return null;
    const outerNode = stripSketchHoles(p.node);
    return {
      ctx: syntheticFaceCtx(ctx, { index: p.index, node: outerNode }),
      defaultWallSide: 'other-side',
      profileLabel: humanizeFaceName(mf.name, ctx.doc),
    };
  }
  // 2. Selected 3D edge(s) or 3D edge loop sharing a planar face on a single body.
  if (edges.length >= 1 && faces.length === 0) {
    const bodyIdx = edges[0].body;
    if (!edges.every(e => e.body === bodyIdx)) return null;
    const body = ctx.bodies[bodyIdx];
    if (!body) return null;
    const pickedEdges = edges.map(e => body.mesh.edges[e.edge]).filter(Boolean);
    if (pickedEdges.length !== edges.length) return null;
    const candidateFaces = pickedEdges[0].faces.filter(
      fi => fi >= 0 && body.mesh.faces[fi]?.kind === 'plane' && pickedEdges.every(pe => pe.faces.includes(fi)),
    );
    const sharedFaceIdx = candidateFaces[0];
    if (sharedFaceIdx === undefined) return null;
    const faceOnlyCtx: Ctx = {
      ...ctx,
      selection: { faces: [{ body: bodyIdx, face: sharedFaceIdx }], edges: [], bodies: [] },
    };
    const p = extrudeProfile(faceOnlyCtx);
    if (!p || !p.fresh) return null;
    const outerNode = stripSketchHoles(p.node);
    const outerSegCount = outerNode.profile === 'loop' ? outerNode.segments.length : -1;
    const plane = outerNode.plane ?? xyPlane();
    if (pickedEdges.every(pe => pe.straight)) {
      const segs2D = pickedEdges.map(pe => [toLocal(plane, [...pe.a]), toLocal(plane, [...pe.b])] as const);
      const chained = chainCoplanarStraightEdges2D(segs2D);
      if (chained && !chained.closed) {
        const openNode: SketchNode = {
          kind: 'sketch',
          profile: 'polygon',
          points: chained.points,
          closed: false,
          plane,
          ...(outerNode.on ? { on: outerNode.on } : {}),
        };
        return {
          ctx: syntheticFaceCtx(ctx, { index: ctx.doc.nodes.length, node: openNode }),
          defaultWallSide: 'symmetric',
          profileLabel: `${edges.length} edge(s)`,
        };
      }
      if (chained && chained.closed && edges.length === outerSegCount) {
        return {
          ctx: syntheticFaceCtx(ctx, { index: p.index, node: outerNode }),
          defaultWallSide: 'other-side',
          profileLabel: humanizeFaceName(body.mesh.faces[sharedFaceIdx].name, ctx.doc),
        };
      }
      if (chained && chained.closed) {
        const closedPolyNode: SketchNode = {
          kind: 'sketch',
          profile: 'polygon',
          points: chained.points,
          plane,
          ...(outerNode.on ? { on: outerNode.on } : {}),
        };
        return {
          ctx: syntheticFaceCtx(ctx, { index: ctx.doc.nodes.length, node: closedPolyNode }),
          defaultWallSide: 'symmetric',
          profileLabel: `${edges.length} edge loop`,
        };
      }
    }
    // Curved closed face perimeter loop (e.g. cylinder end cap edge)
    if (edges.length >= 1 && outerSegCount > 0 && edges.length === outerSegCount) {
      return {
        ctx: syntheticFaceCtx(ctx, { index: p.index, node: outerNode }),
        defaultWallSide: 'other-side',
        profileLabel: humanizeFaceName(body.mesh.faces[sharedFaceIdx].name, ctx.doc),
      };
    }
  }
  return null;
}

function wrapStudioThinExtrudeCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (resolveThinExtrudeDerivedTarget(ctx)) return { ok: true };
      return base.available(ctx);
    },
    defaults(ctx: Ctx) {
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      if (derived) {
        const defs = base.defaults?.(derived.ctx) ?? {};
        return { ...defs, wallSide: derived.defaultWallSide };
      }
      return base.defaults?.(ctx) ?? {};
    },
    fields(ctx: Ctx, values: Values) {
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      return base.fields?.(derived ? derived.ctx : ctx, values) ?? [];
    },
    derive(ctx: Ctx, values: Values, changed, previous) {
      if (!base.derive) return values;
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      return base.derive(derived ? derived.ctx : ctx, values, changed, previous);
    },
    steps(ctx: Ctx, values: Values) {
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      if (derived) {
        return [{ label: 'Profile', text: derived.profileLabel, done: true }];
      }
      return base.steps?.(ctx, values) ?? [];
    },
    handles(ctx: Ctx, values: Values) {
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      return base.handles?.(derived ? derived.ctx : ctx, values) ?? [];
    },
    onPick(ctx: Ctx, values: Values, hit) {
      if (!base.onPick) return null;
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      return base.onPick(derived ? derived.ctx : ctx, values, hit);
    },
    build(ctx: Ctx, values: Values) {
      const derived = resolveThinExtrudeDerivedTarget(ctx);
      return base.build!(derived ? derived.ctx : ctx, values);
    },
  };
}

/** Resolve any command list so `'revolve'` uses `STUDIO_REVOLVE_COMMAND`. */
export function withStudioCommands(list: readonly Command[]): Command[] {
  return list.map(resolveStudioCommand);
}
