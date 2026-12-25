import {
  commands,
  refOf,
  resolveDirectEditInverse,
  type Ctx,
  type InverseEditCandidate,
  type InverseEditClass,
  type InverseEditResolution,
  type Values,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { stampCoilMade } from './coilHistoryEdit';
import { stampRevolvePrimitiveMade } from './torusHistoryEdit';
import { syncSplitPlanesFromConstructionPlanes } from './mcadCommands/splitPlaneCommandWrapper';
import type { Active } from './commandState';

export const DIRECT_INVERSE_MODE_KEY = '__directInverseMode' as const;

export type DirectInverseMode = 'parametric' | 'direct-offset';

export interface StudioDirectInverseState {
  readonly resolution: InverseEditResolution;
  readonly classification: InverseEditClass;
  readonly activeMode: DirectInverseMode;
  readonly activeCandidate: InverseEditCandidate;
  readonly parametricCandidate: InverseEditCandidate | null;
  readonly directCandidate: InverseEditCandidate | null;
  readonly canToggle: boolean;
  readonly doc: StudioDoc;
  readonly targetLabel: string;
  readonly unit: 'mm' | 'deg';
  readonly isProbeOnly: boolean;
}

const NODE_KIND_DISPLAY: Readonly<Record<string, string>> = Object.freeze({
  extrude: 'Extrude',
  sketch: 'Sketch',
  hole: 'Hole',
  fillet: 'Fillet',
  chamfer: 'Chamfer',
  revolve: 'Revolve',
  shell: 'Shell',
  'sweep-curve': 'Sweep',
  'offset-face': 'Offset Face',
});

export function formatInverseParamTarget(doc: StudioDoc, candidate: InverseEditCandidate): string {
  if (candidate.kind === 'direct-offset') return 'Offset Face';
  const node = doc.nodes[candidate.targetNodeIndex];
  const prefix = (node && NODE_KIND_DISPLAY[node.kind]) || node?.kind || candidate.targetFeatureId;
  return `${prefix}.${candidate.parameterKey}`;
}

function readPreferredMode(values: Values): DirectInverseMode {
  return values[DIRECT_INVERSE_MODE_KEY] === 'direct-offset' ? 'direct-offset' : 'parametric';
}

function numericDimVal(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Keeps `made.values` (`w`, `d`, `h` for Box; `r`, `h` for Cylinder) synchronized when Class 1
 * parametric inverse (`+0` history) updates a primitive's `extrude.height` or underlying `sketch`
 * so the timeline node label (`Box W×D×H` / `Cylinder ØD×H`) immediately reflects the new dimensions (#1317, #1592).
 */
export function syncParametricBoxMadeValues(doc: StudioDoc, targetNodeIndex: number): StudioDoc {
  const nodes = doc.nodes;
  if (!nodes.length) return doc;
  const target = nodes[targetNodeIndex];
  if (!target) return doc;

  // Locate the owning `extrude` with `made.command === 'box' | 'cylinder'` (either target itself or an extrude consuming target sketch).
  let primExtrudeIndex = -1;
  if (target.kind === 'extrude' && (target.made?.command === 'box' || target.made?.command === 'cylinder')) {
    primExtrudeIndex = targetNodeIndex;
  } else if (target.kind === 'sketch') {
    for (let i = targetNodeIndex + 1; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.kind === 'extrude' && n.sketch === targetNodeIndex && (n.made?.command === 'box' || n.made?.command === 'cylinder')) {
        primExtrudeIndex = i;
        break;
      }
    }
  }
  if (primExtrudeIndex < 0) return doc;
  const extrudeNode = nodes[primExtrudeIndex];
  if (extrudeNode.kind !== 'extrude' || !extrudeNode.made) return doc;

  const sketchNode = nodes[extrudeNode.sketch];
  const nextValues: Record<string, unknown> = { ...(extrudeNode.made.values ?? {}) };
  let changed = false;

  const hNum = numericDimVal(extrudeNode.height);
  if (hNum !== null) {
    const roundedH = Math.round(Math.abs(hNum) * 1000) / 1000;
    if (nextValues.h !== roundedH) {
      nextValues.h = roundedH;
      changed = true;
    }
  }
  if (extrudeNode.made.command === 'box' && sketchNode?.kind === 'sketch' && sketchNode.profile === 'rectangle') {
    const x0 = numericDimVal(sketchNode.min[0]);
    const y0 = numericDimVal(sketchNode.min[1]);
    const x1 = numericDimVal(sketchNode.max[0]);
    const y1 = numericDimVal(sketchNode.max[1]);
    if (x0 !== null && x1 !== null) {
      const w = Math.round(Math.abs(x1 - x0) * 1000) / 1000;
      if (nextValues.w !== w) {
        nextValues.w = w;
        changed = true;
      }
    }
    if (y0 !== null && y1 !== null) {
      const d = Math.round(Math.abs(y1 - y0) * 1000) / 1000;
      if (nextValues.d !== d) {
        nextValues.d = d;
        changed = true;
      }
    }
  } else if (extrudeNode.made.command === 'cylinder' && sketchNode?.kind === 'sketch' && sketchNode.profile === 'circle') {
    const rNum = numericDimVal(sketchNode.radius);
    if (rNum !== null) {
      const roundedR = Math.round(Math.abs(rNum) * 1000) / 1000;
      if (nextValues.r !== roundedR) {
        nextValues.r = roundedR;
        changed = true;
      }
      if ('d' in nextValues) {
        const roundedD = Math.round(roundedR * 2 * 1000) / 1000;
        if (nextValues.d !== roundedD) {
          nextValues.d = roundedD;
          changed = true;
        }
      }
    }
  }
  if (!changed) return doc;
  const nextNodes = nodes.slice();
  nextNodes[primExtrudeIndex] = {
    ...extrudeNode,
    made: {
      ...extrudeNode.made,
      values: nextValues as typeof extrudeNode.made.values,
    },
  };
  return { ...doc, nodes: nextNodes };
}

function resolveSignedFaceDelta(
  cmdId: string,
  ctx: Ctx,
  values: Values,
): { delta: number; faceName: string; bodyIdx: number } | null {
  if (ctx.selection.faces.length !== 1) return null;
  const pick = ctx.selection.faces[0];
  if (!pick) return null;
  const face = ctx.bodies[pick.body]?.mesh.faces[pick.face];
  if (!face?.name) return null;

  if (cmdId === 'offset-face') {
    const raw = Number(values.d);
    if (!Number.isFinite(raw)) return null;
    return { delta: raw, faceName: face.name, bodyIdx: pick.body };
  }

  if (cmdId === 'transform-face' && values.mode === 'resize-cylinder') {
    const targetRadius = Number(values.radius);
    if (!Number.isFinite(targetRadius)) return null;
    const cyl = face.exact?.kind === 'cylinder' ? face.exact : null;
    if (!cyl || !Number.isFinite(cyl.r)) return null;
    const isBore = (cyl.out ?? 1) < 0;
    const delta = isBore ? (cyl.r - targetRadius) : (targetRadius - cyl.r);
    return { delta, faceName: face.name, bodyIdx: pick.body };
  }

  if (cmdId === 'fillet') {
    const targetRadius = Number(values.radius);
    if (!Number.isFinite(targetRadius)) return null;
    const cyl = face.exact?.kind === 'cylinder' ? face.exact : null;
    if (!cyl || !Number.isFinite(cyl.r)) return null;
    return { delta: targetRadius - cyl.r, faceName: face.name, bodyIdx: pick.body };
  }

  return null;
}

/**
 * Resolves a direct 3D face/wall/cylinder/fillet/revolve/sweep manipulation into Class 1/2/3 via
 * `@barocss/cad-model`'s `resolveDirectEditInverse` (#183, #196).
 *
 * - Defaults to Class 1 parametric inverse (`+0` history nodes) whenever an exact upstream
 *   parameter owns the target face (`Extrude.height`, `Sketch.*`, `Hole.radius`, `Fillet.radius`,
 *   `Revolve.angle`, `Sweep` section radius/width), while retaining the `Direct Offset (+1)`
 *   candidate when available so the user can toggle in 1 click from the HUD chip.
 * - When `allowZeroProbe` is true and the current delta is `0`, probes with a tiny `1 mm`
 *   virtual delta purely so the HUD displays the resolved target badge immediately on open.
 */
export function resolveStudioDirectEditInverse(
  cmdId: string,
  ctx: Ctx,
  values: Values,
  options?: { readonly allowZeroProbe?: boolean },
): StudioDirectInverseState | null {
  const target = resolveSignedFaceDelta(cmdId, ctx, values);
  if (!target) return null;

  const isZero = Math.abs(target.delta) < 1e-6;
  if (isZero && !options?.allowZeroProbe) return null;

  const probeDelta = isZero ? 1 : target.delta;
  const body = ctx.bodies[target.bodyIdx];
  const bodyRef = body ? refOf(body) : undefined;
  const pick = ctx.selection.faces[0];
  const targetFace = pick ? ctx.bodies[pick.body]?.mesh.faces[pick.face] : undefined;
  // For internal cylindrical bores (e.g. Hole side walls), offset-face +d adds material (shrinking
  // bore radius r - d) while -d removes material (enlarging bore radius r + |d|). Negate the
  // parametric delta passed to resolveDirectEditInverse so Hole.radius matches offset-face sign (#550).
  const isInternalBoreOffset = cmdId === 'offset-face'
    && targetFace?.exact?.kind === 'cylinder'
    && (targetFace.exact.out ?? 1) < 0;
  const inverseDelta = isInternalBoreOffset ? -probeDelta : probeDelta;

  let resolution: InverseEditResolution;
  try {
    resolution = resolveDirectEditInverse(
      ctx.doc,
      { face: target.faceName, body: bodyRef },
      { delta: inverseDelta },
      { bodies: ctx.bodies, includeDirectAlternative: true },
    );
  } catch {
    return null;
  }

  const rawParametric = resolution.candidates.find(c => c.kind === 'parametric') ?? null;
  const parametricCandidate = rawParametric
    ? Object.freeze({
        ...rawParametric,
        doc: syncParametricBoxMadeValues(rawParametric.doc, rawParametric.targetNodeIndex),
      })
    : null;
  let directCandidate = resolution.candidates.find(c => c.kind === 'direct-offset') ?? null;
  // Always build offset-face direct candidates via offsetCmd.build() so face signatures are
  // captured (preventing BAD_VALUE "stored individual signature" refusals on curved/hole faces, #550).
  if (cmdId === 'offset-face') {
    const offsetCmd = commands.find(c => c.id === 'offset-face');
    if (offsetCmd?.build) {
      try {
        const directDoc = offsetCmd.build(ctx, { ...values, d: probeDelta });
        if (directDoc.nodes.length > ctx.doc.nodes.length) {
          const targetNodeIndex = directDoc.nodes.length - 1;
          const targetFeatureId = directDoc.nodes[targetNodeIndex]?.id ?? `n${targetNodeIndex}`;
          directCandidate = Object.freeze({
            id: `direct-offset:${target.faceName}`,
            kind: 'direct-offset',
            labelKey: 'directEdit.inverse.directOffsetFace',
            label: 'Offset face directly instead (+1 feature)',
            labelParams: { face: target.faceName, distance: probeDelta, featureId: targetFeatureId },
            doc: directDoc,
            nodeCountDelta: directDoc.nodes.length - ctx.doc.nodes.length,
            targetNodeIndex,
            targetFeatureId,
            parameterKey: 'distance',
            unit: 'mm',
            previousValue: 0,
            nextValue: probeDelta,
          });
        }
      } catch {
        // Keep parametric-only when direct offset is unavailable (e.g. Fillet blend, Revolve cap, Sweep wall).
        if (parametricCandidate) directCandidate = null;
      }
    }
  }
  const preferred = readPreferredMode(values);
  const activeMode: DirectInverseMode = preferred === 'direct-offset' && directCandidate
    ? 'direct-offset'
    : parametricCandidate
      ? 'parametric'
      : 'direct-offset';
  const activeCandidate = (activeMode === 'parametric' ? parametricCandidate : directCandidate) ?? resolution.primary;

  return Object.freeze({
    resolution,
    classification: resolution.classification,
    activeMode,
    activeCandidate,
    parametricCandidate,
    directCandidate,
    canToggle: parametricCandidate !== null && directCandidate !== null,
    doc: activeCandidate.doc,
    targetLabel: formatInverseParamTarget(ctx.doc, activeCandidate),
    unit: activeCandidate.unit,
    isProbeOnly: isZero,
  });
}

/**
 * Probes whether the currently selected single 3D face resolves to a Class 1 (`+0` history)
 * upstream parametric inverse (Extrude height, Sketch wall, Hole radius, Fillet radius,
 * Revolve angle, or Sweep/Pipe wall) BEFORE raw `offset-face` can refuse multi-loop/curved faces (#196).
 */
export function probeClass1ParametricInverse(
  ctx: Ctx,
  probeDelta = 1,
): StudioDirectInverseState | null {
  if (!ctx.doc?.nodes?.length || ctx.selection.faces.length !== 1) return null;
  const res = resolveStudioDirectEditInverse('offset-face', ctx, { d: probeDelta }, { allowZeroProbe: true });
  if (!res?.parametricCandidate) return null;
  return res;
}

/**
 * Unified command candidate doc builder shared by live preview (`useCommandPreview`) and commit
 * (`useStudioCommandApply`) so Direct ↔ Parametric inverse resolution and 1-click toggle stay 100%
 * synchronized between preview and accepted document (#183, #196).
 */
export function buildStudioCommandDoc(
  active: Pick<Active, 'cmd' | 'ctx' | 'values'>,
  ctxOverride?: Ctx,
  valuesOverride?: Values,
): { readonly doc: StudioDoc; readonly inverse: StudioDirectInverseState | null } {
  const ctx = ctxOverride ?? active.ctx;
  const values = valuesOverride ?? active.values;
  const inverse = resolveStudioDirectEditInverse(active.cmd.id, ctx, values, { allowZeroProbe: false });
  if (inverse) {
    return { doc: inverse.doc, inverse };
  }
  const builtDoc = active.cmd.build!(ctx, values);
  // Preserve parametric Coil metadata on the created sweep-curve so re-edit restores all
  // coil parameters and 3D gizmos instead of flattening to static Sweep along coil (#1389).
  if (active.cmd.id === 'coil') {
    return { doc: stampCoilMade(builtDoc, ctx.doc.nodes.length, values), inverse: null };
  }
  // Preserve parametric Torus / Sphere / Cone metadata on the created revolve so re-edit
  // restores the dedicated primitive UI instead of generic Revolve (#1682, #1906).
  if (active.cmd.id === 'torus' || active.cmd.id === 'sphere' || active.cmd.id === 'cone') {
    return { doc: stampRevolvePrimitiveMade(active.cmd.id, builtDoc, ctx.doc.nodes.length, values), inverse: null };
  }
  // Synchronize downstream plane-linked Split nodes when an upstream Construction Plane is edited (#1682).
  if (active.cmd.id === 'edit') {
    const syncedNodes = syncSplitPlanesFromConstructionPlanes(builtDoc, ctx.doc.nodes, builtDoc.nodes);
    if (syncedNodes !== builtDoc.nodes) {
      return { doc: { ...builtDoc, nodes: syncedNodes }, inverse: null };
    }
  }
  // Preserve two-sided Extrude mode metadata so History re-edit restores `Two-sided` with
  // `Distance 1` & `Distance 2` instead of collapsing into single `Distance + Start offset` (#1355).
  if (active.cmd.id === 'extrude' && values.direction === 'two-sided') {
    const h = Number(values.h);
    const h2 = Number(values.h2 ?? 4);
    const from = Number(values.from ?? 0);
    if (Number.isFinite(h) && h > 0 && Number.isFinite(h2) && h2 > 0) {
      const startIndex = ctx.doc.nodes.length;
      let patched = false;
      const nextNodes = builtDoc.nodes.map((node, idx) => {
        if (idx >= startIndex && node.kind === 'extrude' && !node.made) {
          patched = true;
          return {
            ...node,
            made: {
              command: 'extrude',
              values: {
                direction: 'two-sided',
                h,
                h2,
                from: Number.isFinite(from) ? from : 0,
              },
            },
          };
        }
        return node;
      });
      if (patched) {
        return { doc: { ...builtDoc, nodes: nextNodes }, inverse: null };
      }
    }
  }
  // Preserve Cosmetic/Modeled mode and ISO designation chosen in initial Thread creation HUD (#1442).
  if (active.cmd.id === 'face-thread') {
    const mode: 'cosmetic' | 'modeled' | undefined =
      values.threadMode === 'cosmetic'
        ? 'cosmetic'
        : values.threadMode === 'modeled'
          ? 'modeled'
          : undefined;
    const designation = typeof values.threadDesignation === 'string' && values.threadDesignation.trim()
      ? values.threadDesignation.trim()
      : undefined;
    if (mode || designation) {
      const startIndex = ctx.doc.nodes.length;
      let patched = false;
      const nextNodes = builtDoc.nodes.map((node, idx) => {
        if (idx >= startIndex && node.kind === 'face-thread') {
          patched = true;
          return {
            ...node,
            ...(mode ? { mode } : {}),
            ...(designation ? { designation } : {}),
          };
        }
        return node;
      });
      if (patched) {
        return { doc: { ...builtDoc, nodes: nextNodes }, inverse: null };
      }
    }
  }
  return { doc: builtDoc, inverse: null };
}
