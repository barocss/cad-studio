import { curveDomain, evaluateCurve, type Curve } from '@barocss/cad';
import type { Command, Ctx, EditField, Values } from '@barocss/cad-model/app';
import { dimNumber, emptyDoc, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { refusal } from '@barocss/cad-model/engine';
import { skeletonPathToSweepCurve } from '@barocss/cad-model/sketch';
import { isOpenPathSketchNode, sketchNodeToSweepPath3D } from '../sketch/openPathSweepBridge';
import { copyDirectLoftGuide } from './loftGuideFeedback';

export type LoftQuadraticGuideValue = {
  readonly kind: 'quadratic-bezier';
  readonly controlPoints: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
};

export type LoftCubicGuideValue = {
  readonly kind: 'cubic-bezier';
  readonly controlPoints: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
};

export type LoftNurbsGuideValue = {
  readonly kind: 'nurbs';
  readonly degree: number;
  readonly knots: readonly number[];
  readonly controlPoints: readonly (readonly [number, number, number])[];
};

export type LoftGuideValue = LoftQuadraticGuideValue | LoftCubicGuideValue | LoftNurbsGuideValue;

export interface LoftGuideOption {
  readonly value: string;
  readonly label: string;
  readonly kind: 'direct' | 'skeleton' | 'sketch';
}

export type LoftGuideResolution =
  | { readonly ok: true; readonly name: string; readonly guide: LoftGuideValue }
  | { readonly ok: false; readonly name?: string; readonly reason: string };

const SKELETON_VALUE_PREFIX = 'skeleton:';
const SKETCH_VALUE_PREFIX = 'sketch:';
const CURRENT_COPIED_SENTINEL = '__current__';

export function isStudioLoftGuideValue(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value.startsWith(SKELETON_VALUE_PREFIX) || value.startsWith(SKETCH_VALUE_PREFIX))
  );
}

function finitePoint(p: readonly number[] | undefined): p is [number, number, number] {
  return Boolean(
    Array.isArray(p) &&
    p.length === 3 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Number.isFinite(p[2]),
  );
}

function copyPoint(p: readonly [number, number, number]): [number, number, number] {
  return [p[0], p[1], p[2]];
}

function fitQuadraticBezierFromCurve(
  path: {
    readonly degree: number;
    readonly knots: readonly number[];
    readonly controlPoints: readonly (readonly [number, number, number])[];
    readonly weights: readonly number[];
  },
): LoftQuadraticGuideValue | null {
  if (
    path.degree === 2 &&
    path.controlPoints.length === 3 &&
    path.weights.every(w => Number.isFinite(w) && w > 0 && w === path.weights[0]) &&
    path.controlPoints.every(finitePoint)
  ) {
    return {
      kind: 'quadratic-bezier',
      controlPoints: [
        copyPoint(path.controlPoints[0]),
        copyPoint(path.controlPoints[1]),
        copyPoint(path.controlPoints[2]),
      ],
    };
  }
  try {
    const curve: Curve = {
      kind: 'curve',
      id: 'loft-guide-fit',
      degree: path.degree,
      knots: [...path.knots],
      controlPoints: path.controlPoints.map(p => [p[0], p[1], p[2]]),
      weights: [...path.weights],
    };
    const [u0, u1] = curveDomain(curve);
    if (!Number.isFinite(u0) || !Number.isFinite(u1) || !(u1 > u0)) return null;
    const p0 = evaluateCurve(curve, u0);
    const pMid = evaluateCurve(curve, (u0 + u1) * 0.5);
    const pEnd = evaluateCurve(curve, u1);
    if (!finitePoint(p0) || !finitePoint(pMid) || !finitePoint(pEnd)) return null;
    // Exact quadratic Bezier control point so B(0)=p0, B(0.5)=pMid, B(1)=pEnd.
    const p1: [number, number, number] = [
      2 * pMid[0] - 0.5 * (p0[0] + pEnd[0]),
      2 * pMid[1] - 0.5 * (p0[1] + pEnd[1]),
      2 * pMid[2] - 0.5 * (p0[2] + pEnd[2]),
    ];
    if (!finitePoint(p1)) return null;
    return { kind: 'quadratic-bezier', controlPoints: [copyPoint(p0), p1, copyPoint(pEnd)] };
  } catch {
    return null;
  }
}

function nurbsPathToLoftGuide(
  path: {
    readonly degree: number;
    readonly knots: readonly number[];
    readonly controlPoints: readonly (readonly [number, number, number])[];
    readonly weights: readonly number[];
  },
  name: string,
  opts?: { readonly requireQuadratic?: boolean; readonly preferNurbs?: boolean },
): LoftGuideResolution {
  const { degree, knots, controlPoints, weights } = path;
  if (!Number.isInteger(degree) || degree < 1 || degree > 5) {
    return { ok: false, name, reason: 'A loft guide needs a degree from 1 to 5.' };
  }
  if (!Array.isArray(controlPoints) || controlPoints.length < degree + 1 || controlPoints.length > 64 || !controlPoints.every(finitePoint)) {
    return { ok: false, name, reason: `The guide needs ${degree + 1} to 64 finite world-mm control points.` };
  }
  if (!Array.isArray(knots) || knots.length !== controlPoints.length + degree + 1 || !knots.every(k => Number.isFinite(k))) {
    return { ok: false, name, reason: 'The guide needs finite clamped knots.' };
  }
  if (opts?.requireQuadratic) {
    const quad = fitQuadraticBezierFromCurve(path);
    if (!quad) return { ok: false, name, reason: 'Could not derive a quadratic Bézier guide from this curve.' };
    return { ok: true, name, guide: quad };
  }
  const equalWeights = Array.isArray(weights) && weights.length === controlPoints.length
    && weights.every(w => Number.isFinite(w) && w > 0 && Math.abs(w - weights[0]) <= 1e-9);
  if (!equalWeights) {
    // Rational curve (e.g. exact circular arc): fit a polynomial quadratic guide if possible.
    const quad = fitQuadraticBezierFromCurve(path);
    if (quad) {
      if (opts?.preferNurbs) {
        return {
          ok: true,
          name,
          guide: {
            kind: 'nurbs',
            degree: 2,
            knots: [0, 0, 0, 1, 1, 1],
            controlPoints: quad.controlPoints.map(copyPoint),
          },
        };
      }
      return { ok: true, name, guide: quad };
    }
    return { ok: false, name, reason: 'Only polynomial curves with equal weights are supported as loft guides.' };
  }
  const copied = controlPoints.map(copyPoint);
  if (opts?.preferNurbs) {
    return {
      ok: true,
      name,
      guide: { kind: 'nurbs', degree, knots: [...knots], controlPoints: copied },
    };
  }
  if (copied.length === degree + 1 && degree === 2) {
    return { ok: true, name, guide: { kind: 'quadratic-bezier', controlPoints: [copied[0], copied[1], copied[2]] } };
  }
  if (copied.length === degree + 1 && degree === 3) {
    return { ok: true, name, guide: { kind: 'cubic-bezier', controlPoints: [copied[0], copied[1], copied[2], copied[3]] } };
  }
  return { ok: true, name, guide: { kind: 'nurbs', degree, knots: [...knots], controlPoints: copied } };
}

function extractSkeletonLoftGuide(
  doc: StudioDoc,
  nodeIndex: number,
  opts?: { readonly requireQuadratic?: boolean; readonly preferNurbs?: boolean },
): LoftGuideResolution {
  const node = doc.nodes[nodeIndex];
  if (!node || node.kind !== 'skeleton' || node.suppressed) {
    return { ok: false, reason: 'The selected 3D spline is no longer available.' };
  }
  const name = node.name?.trim() || `Skeleton ${nodeIndex + 1}`;
  if (!Array.isArray(node.points) || node.points.length < 2) {
    return { ok: false, name, reason: 'A 3D spline guide needs at least two points.' };
  }
  const pts: [number, number, number][] = node.points.map(pt => [
    dimNumber(pt[0], doc.parameters),
    dimNumber(pt[1], doc.parameters),
    dimNumber(pt[2], doc.parameters),
  ]);
  if (!pts.every(finitePoint)) {
    return { ok: false, name, reason: 'The 3D spline contains non-finite coordinates.' };
  }
  try {
    const segments: readonly [number, number][] =
      Array.isArray(node.segments) && node.segments.length > 0
        ? node.segments
        : pts.slice(0, -1).map((_, k): [number, number] => [k, k + 1]);
    const exported = skeletonPathToSweepCurve({
      points: pts,
      segments,
      ...(node.curves?.length ? { curves: node.curves } : {}),
    });
    if (!exported.ok) {
      return { ok: false, name, reason: exported.reason ?? 'Could not extract a 3D curve from this skeleton path.' };
    }
    const weights = exported.path.weights ?? exported.path.controlPoints.map(() => 1);
    return nurbsPathToLoftGuide(
      {
        degree: exported.path.degree,
        knots: exported.path.knots,
        controlPoints: exported.path.controlPoints,
        weights,
      },
      name,
      opts,
    );
  } catch (err) {
    return { ok: false, name, reason: err instanceof Error ? err.message : String(err) };
  }
}

function extractOpenSketchLoftGuide(
  doc: StudioDoc,
  nodeIndex: number,
  opts?: { readonly requireQuadratic?: boolean; readonly preferNurbs?: boolean },
): LoftGuideResolution {
  const node = doc.nodes[nodeIndex];
  if (!node || !isOpenPathSketchNode(node) || node.suppressed) {
    return { ok: false, reason: 'The selected open 2D sketch is no longer available.' };
  }
  const rawName = (node as { name?: string }).name;
  const name = rawName?.trim() || `Sketch ${nodeIndex + 1}`;
  try {
    const res = sketchNodeToSweepPath3D(doc, nodeIndex);
    if (!res.ok) {
      return { ok: false, name, reason: res.reason ?? 'Could not extract an open curve from this sketch.' };
    }
    return nurbsPathToLoftGuide(res.path, name, opts);
  } catch (err) {
    return { ok: false, name, reason: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Resolves any Loft guide value (`direct` object ID, `skeleton:<idx>`, or `sketch:<idx>`)
 * into a kernel-compatible `LoftGuideValue`.
 */
export function resolveLoftGuide(
  doc: StudioDoc,
  value: string,
  opts?: { readonly requireQuadratic?: boolean; readonly preferNurbs?: boolean },
): LoftGuideResolution {
  if (value.startsWith(SKELETON_VALUE_PREFIX)) {
    const idx = Number(value.slice(SKELETON_VALUE_PREFIX.length));
    if (!Number.isInteger(idx) || idx < 0) {
      return { ok: false, reason: 'Invalid 3D spline guide reference.' };
    }
    return extractSkeletonLoftGuide(doc, idx, opts);
  }
  if (value.startsWith(SKETCH_VALUE_PREFIX)) {
    const idx = Number(value.slice(SKETCH_VALUE_PREFIX.length));
    if (!Number.isInteger(idx) || idx < 0) {
      return { ok: false, reason: 'Invalid open 2D sketch guide reference.' };
    }
    return extractOpenSketchLoftGuide(doc, idx, opts);
  }
  const directCopy = copyDirectLoftGuide(doc, value);
  if (!directCopy.ok) return directCopy;
  if (opts?.requireQuadratic && directCopy.guide.kind !== 'quadratic-bezier') {
    return { ok: false, name: directCopy.name, reason: 'Choose a quadratic Bézier curve for the second guide.' };
  }
  if (opts?.preferNurbs && directCopy.guide.kind !== 'nurbs') {
    const cps = directCopy.guide.controlPoints.map(copyPoint);
    const deg = directCopy.guide.kind === 'quadratic-bezier' ? 2 : 3;
    const knots = deg === 2 ? [0, 0, 0, 1, 1, 1] : [0, 0, 0, 0, 1, 1, 1, 1];
    return { ok: true, name: directCopy.name, guide: { kind: 'nurbs', degree: deg, knots, controlPoints: cps } };
  }
  return { ok: true, name: directCopy.name, guide: directCopy.guide as LoftGuideValue };
}

/**
 * Lists all eligible Loft guide curve candidates in `doc`:
 * 1. Direct curves (`doc.direct?.objects`)
 * 2. 3D Spline / Skeleton paths (`node.kind === 'skeleton'`)
 * 3. Open 2D Sketch splines / paths (`isOpenPathSketchNode(node)`), excluding profile sketches
 */
export function listLoftGuideCandidates(
  doc: StudioDoc,
  excludedSketchIndices: ReadonlySet<number>,
  opts?: { readonly requireQuadratic?: boolean; readonly includeDirect?: boolean },
): LoftGuideOption[] {
  const out: LoftGuideOption[] = [];
  if (opts?.includeDirect !== false) {
    for (const obj of doc.direct?.objects ?? []) {
      const res = resolveLoftGuide(doc, obj.id, { requireQuadratic: opts?.requireQuadratic });
      if (res.ok) {
        out.push({
          value: obj.id,
          label: obj.hidden ? `${res.name} (hidden)` : res.name,
          kind: 'direct',
        });
      }
    }
  }
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!node || node.suppressed) continue;
    if (node.kind === 'skeleton') {
      const res = extractSkeletonLoftGuide(doc, i, { requireQuadratic: opts?.requireQuadratic });
      if (res.ok) {
        out.push({
          value: `${SKELETON_VALUE_PREFIX}${i}`,
          label: res.name,
          kind: 'skeleton',
        });
      }
    } else if (!excludedSketchIndices.has(i) && isOpenPathSketchNode(node)) {
      const res = extractOpenSketchLoftGuide(doc, i, { requireQuadratic: opts?.requireQuadratic });
      if (res.ok) {
        out.push({
          value: `${SKETCH_VALUE_PREFIX}${i}`,
          label: res.name,
          kind: 'sketch',
        });
      }
    }
  }
  return out;
}

function guideToNurbs(guide: LoftGuideValue): LoftNurbsGuideValue {
  if (guide.kind === 'nurbs') return guide;
  const deg = guide.kind === 'quadratic-bezier' ? 2 : 3;
  const knots = deg === 2 ? [0, 0, 0, 1, 1, 1] : [0, 0, 0, 0, 1, 1, 1, 1];
  return { kind: 'nurbs', degree: deg, knots, controlPoints: guide.controlPoints.map(copyPoint) };
}

function multiGuideToSingle(guide: NonNullable<Extract<ModelNode, { kind: 'loft' }>['guides']>[number]): LoftGuideValue | null {
  if (guide.kind === 'quadratic-bezier' && guide.controlPoints.length === 3) {
    return {
      kind: 'quadratic-bezier',
      controlPoints: [copyPoint(guide.controlPoints[0]), copyPoint(guide.controlPoints[1]), copyPoint(guide.controlPoints[2])],
    };
  }
  if (guide.kind === 'cubic-bezier' && guide.controlPoints.length === 4) {
    return {
      kind: 'cubic-bezier',
      controlPoints: [
        copyPoint(guide.controlPoints[0]),
        copyPoint(guide.controlPoints[1]),
        copyPoint(guide.controlPoints[2]),
        copyPoint(guide.controlPoints[3]),
      ],
    };
  }
  if (guide.kind === 'nurbs') {
    return {
      kind: 'nurbs',
      degree: guide.degree,
      knots: [...guide.knots],
      controlPoints: guide.controlPoints.map(copyPoint),
    };
  }
  return null;
}

function sameLoftGuide(a: unknown, b: unknown): boolean {
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Wraps the SDK `loft` command so both `guide` and `guideB` dropdowns include 3D Skeleton
 * splines AND open 2D Sketch splines/paths alongside direct curves.
 */
export function wrapStudioLoftCommand(base: Command): Command {
  return {
    ...base,
    fields: (ctx: Ctx, values: Values) => {
      const baseFields = base.fields?.(ctx, values) ?? [];
      const excluded = new Set(ctx.selection.sketches ?? []);
      return baseFields.map(field => {
        if (field.kind !== 'choice' || (field.key !== 'guide' && field.key !== 'guideB')) {
          return field;
        }
        const isSecond = field.key === 'guideB';
        const extraCandidates = listLoftGuideCandidates(ctx.doc, excluded, {
          requireQuadratic: isSecond,
          includeDirect: false,
        });
        if (extraCandidates.length === 0) return field;
        const existingValues = new Set(field.options.map(o => o.value));
        const mergedOptions = [
          ...field.options,
          ...extraCandidates
            .filter(c => !existingValues.has(c.value))
            .map(c => ({ value: c.value, label: c.label })),
        ];
        return {
          ...field,
          options: mergedOptions,
          unknown: (value: string) => {
            if (isStudioLoftGuideValue(value)) {
              const res = resolveLoftGuide(ctx.doc, value, { requireQuadratic: isSecond });
              return res.ok ? 'Choose an available guide or None.' : res.reason;
            }
            return field.unknown ? field.unknown(value) : 'Choose an available guide or None.';
          },
        };
      });
    },
    steps: (ctx: Ctx, values: Values) => {
      const g1 = typeof values.guide === 'string' ? values.guide : '';
      const g2 = typeof values.guideB === 'string' ? values.guideB : '';
      if (!isStudioLoftGuideValue(g1) && !isStudioLoftGuideValue(g2)) {
        return base.steps?.(ctx, values) ?? [];
      }
      const baseNoGuideSteps = (base.steps?.(ctx, { ...values, guide: '', guideB: '' }) ?? [])
        .filter(step => step.label !== 'Guide' && step.label !== 'Mode' && !step.label.startsWith('Unavailable guide'));
      if (g2) {
        const first = g1 ? resolveLoftGuide(ctx.doc, g1, { requireQuadratic: true }) : null;
        const second = resolveLoftGuide(ctx.doc, g2, { requireQuadratic: true });
        const pairOk = Boolean(first?.ok && second.ok && g1 !== g2);
        return [
          ...baseNoGuideSteps,
          {
            label: 'Guides',
            text: pairOk
              ? `${first!.name} → ${second.name} (copied)`
              : 'Choose two different guide curves.',
            done: pairOk,
          },
        ];
      }
      const first = resolveLoftGuide(ctx.doc, g1, { preferNurbs: true });
      return [
        ...baseNoGuideSteps,
        {
          label: 'Guide',
          text: first.ok
            ? `${first.name}. Copied world-mm values; later curve edits do not update this loft.`
            : first.reason,
          done: first.ok,
        },
      ];
    },
    build: (ctx: Ctx, values: Values) => {
      const g1 = typeof values.guide === 'string' ? values.guide : '';
      const g2 = typeof values.guideB === 'string' ? values.guideB : '';
      if (!isStudioLoftGuideValue(g1) && !isStudioLoftGuideValue(g2)) {
        return base.build ? base.build(ctx, values) : ctx.doc;
      }
      if (!base.build) return ctx.doc;
      const baseDoc = base.build(ctx, { ...values, guide: '', guideB: '' });
      const loftIdx = baseDoc.nodes.length - 1;
      const loftNode = baseDoc.nodes[loftIdx];
      if (!loftNode || loftNode.kind !== 'loft') return baseDoc;

      if (g2) {
        if (!g1 || g1 === g2) {
          throw refusal('DIRECT_PICK', 'Choose two different guide curves.');
        }
        const first = resolveLoftGuide(ctx.doc, g1, { requireQuadratic: true });
        if (!first.ok) throw refusal('DIRECT_PICK', first.reason);
        const second = resolveLoftGuide(ctx.doc, g2, { requireQuadratic: true });
        if (!second.ok) throw refusal('DIRECT_PICK', second.reason);
        const nextLoft = { ...loftNode };
        delete nextLoft.smooth;
        delete nextLoft.guide;
        nextLoft.guides = [
          first.guide as LoftQuadraticGuideValue,
          second.guide as LoftQuadraticGuideValue,
        ];
        return {
          ...baseDoc,
          nodes: baseDoc.nodes.map((n, i) => (i === loftIdx ? nextLoft : n)),
        };
      }

      const first = resolveLoftGuide(ctx.doc, g1, { preferNurbs: true });
      if (!first.ok) throw refusal('DIRECT_PICK', first.reason);
      const nextLoft = { ...loftNode };
      delete nextLoft.smooth;
      delete nextLoft.guides;
      nextLoft.guide = guideToNurbs(first.guide);
      return {
        ...baseDoc,
        nodes: baseDoc.nodes.map((n, i) => (i === loftIdx ? nextLoft : n)),
      };
    },
  };
}

/**
 * Builds `Guide curve` and `Second guide curve` timeline re-edit fields for a `loft` node
 * in `NodeEditor`, exposing direct curves, 3D Skeleton splines, and open 2D Sketch paths.
 */
export function buildLoftHistoryGuideFields(
  draft: readonly ModelNode[],
  index: number,
  doc: StudioDoc | undefined,
): EditField[] {
  const node = draft[index];
  if (!node || node.kind !== 'loft') return [];
  const sourceDoc: StudioDoc = doc ? { ...doc, nodes: [...draft] } : { ...emptyDoc(), nodes: [...draft] };
  const excluded = new Set<number>();
  for (const sec of node.sections) excluded.add(sec.sketch);
  for (const src of node.from ?? []) excluded.add(src);

  const primaryCandidates = listLoftGuideCandidates(sourceDoc, excluded, { includeDirect: true });
  const secondaryCandidates = listLoftGuideCandidates(sourceDoc, excluded, {
    requireQuadratic: true,
    includeDirect: true,
  });

  const matchPrimaryValue = (cur: Extract<ModelNode, { kind: 'loft' }>): string => {
    const activeGuide = cur.guides?.[0] ?? cur.guide;
    if (!activeGuide) return '';
    for (const c of primaryCandidates) {
      const rExact = resolveLoftGuide(sourceDoc, c.value);
      if (rExact.ok && sameLoftGuide(activeGuide, rExact.guide)) return c.value;
      const rNurbs = resolveLoftGuide(sourceDoc, c.value, { preferNurbs: true });
      if (rNurbs.ok && sameLoftGuide(activeGuide, rNurbs.guide)) return c.value;
      const rQuad = resolveLoftGuide(sourceDoc, c.value, { requireQuadratic: true });
      if (rQuad.ok && sameLoftGuide(activeGuide, rQuad.guide)) return c.value;
    }
    return CURRENT_COPIED_SENTINEL;
  };

  const matchSecondaryValue = (cur: Extract<ModelNode, { kind: 'loft' }>): string => {
    const activeGuide2 = cur.guides?.[1];
    if (!activeGuide2) return '';
    for (const c of secondaryCandidates) {
      const rQuad = resolveLoftGuide(sourceDoc, c.value, { requireQuadratic: true });
      if (rQuad.ok && sameLoftGuide(activeGuide2, rQuad.guide)) return c.value;
    }
    return CURRENT_COPIED_SENTINEL;
  };

  const initialPrimary = matchPrimaryValue(node);
  const initialSecondary = matchSecondaryValue(node);

  const primaryOptions: { value: string; label: string }[] = [
    { value: '', label: 'None' },
    ...(initialPrimary === CURRENT_COPIED_SENTINEL ? [{ value: CURRENT_COPIED_SENTINEL, label: 'Current copied guide' }] : []),
    ...primaryCandidates.map(c => ({ value: c.value, label: c.label })),
  ];

  const fields: EditField[] = [
    {
      kind: 'choice',
      key: 'guide',
      label: 'Guide curve',
      options: primaryOptions,
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'loft' ? matchPrimaryValue(cur) : '';
      },
      set: (ns, val) => ns.map((item, k) => {
        if (k !== index || item.kind !== 'loft') return item;
        if (val === CURRENT_COPIED_SENTINEL) return item;
        const next = { ...item };
        if (val === '') {
          delete next.guide;
          delete next.guides;
          return next;
        }
        const usesZ = item.sections.every(s => !('frame' in s) || s.frame === undefined);
        if (item.guides?.length === 2) {
          const r1 = resolveLoftGuide(sourceDoc, val, { requireQuadratic: true });
          if (!r1.ok) return item;
          delete next.smooth;
          delete next.guide;
          next.guides = [r1.guide as LoftQuadraticGuideValue, item.guides[1]];
          return next;
        }
        const r = resolveLoftGuide(sourceDoc, val, { preferNurbs: usesZ });
        if (!r.ok) return item;
        delete next.smooth;
        delete next.guides;
        next.guide = usesZ ? guideToNurbs(r.guide) : r.guide;
        return next;
      }),
    },
  ];

  if (node.sections.length === 2 || node.sections.length === 3) {
    const secondaryOptions: { value: string; label: string }[] = [
      { value: '', label: 'None' },
      ...(initialSecondary === CURRENT_COPIED_SENTINEL ? [{ value: CURRENT_COPIED_SENTINEL, label: 'Current copied guide' }] : []),
      ...secondaryCandidates.map(c => ({ value: c.value, label: c.label })),
    ];
    fields.push({
      kind: 'choice',
      key: 'guideB',
      label: 'Second guide curve',
      options: secondaryOptions,
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'loft' ? matchSecondaryValue(cur) : '';
      },
      set: (ns, val) => ns.map((item, k) => {
        if (k !== index || item.kind !== 'loft') return item;
        if (val === CURRENT_COPIED_SENTINEL) return item;
        const next = { ...item };
        if (val === '') {
          if (item.guides?.length === 2) {
            const g1 = multiGuideToSingle(item.guides[0]);
            delete next.guides;
            if (g1) {
              const usesZ = item.sections.every(s => !('frame' in s) || s.frame === undefined);
              next.guide = usesZ ? guideToNurbs(g1) : g1;
            }
          }
          return next;
        }
        const r2 = resolveLoftGuide(sourceDoc, val, { requireQuadratic: true });
        if (!r2.ok) return item;
        let q1: LoftQuadraticGuideValue | null = null;
        const firstExisting = item.guides?.[0];
        if (firstExisting?.kind === 'quadratic-bezier' && firstExisting.controlPoints.length === 3) {
          q1 = {
            kind: 'quadratic-bezier',
            controlPoints: [
              copyPoint(firstExisting.controlPoints[0]),
              copyPoint(firstExisting.controlPoints[1]),
              copyPoint(firstExisting.controlPoints[2]),
            ],
          };
        } else if (item.guide) {
          if (item.guide.kind === 'quadratic-bezier') {
            q1 = {
              kind: 'quadratic-bezier',
              controlPoints: [
                copyPoint(item.guide.controlPoints[0]),
                copyPoint(item.guide.controlPoints[1]),
                copyPoint(item.guide.controlPoints[2]),
              ],
            };
          } else {
            const p1Val = matchPrimaryValue(item);
            if (p1Val && p1Val !== CURRENT_COPIED_SENTINEL) {
              const r1 = resolveLoftGuide(sourceDoc, p1Val, { requireQuadratic: true });
              if (r1.ok) q1 = r1.guide as LoftQuadraticGuideValue;
            }
          }
        }
        if (!q1) return item;
        delete next.smooth;
        delete next.guide;
        next.guides = [q1, r2.guide as LoftQuadraticGuideValue];
        return next;
      }),
    });
  }

  return fields;
}
