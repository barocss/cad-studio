import type { Ctx, Selection } from '@barocss/cad-model/app';
import { faceProfile } from '@barocss/cad-model/app/faceProfile';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { xyPlane, type SketchPlane } from '@barocss/cad-model/sketch';
import { sketchShapes } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import type { EngineClient } from '../engine/client';
import type { useMidpointSketch } from '../sketch/useMidpointSketch';
import type { OpenScope } from '../state/openOwnership';
import { footprintBody } from './materialFootprint';
import { midpointFaces, midpointSelectionHint } from './midpointSketch';
import { sketchRegion } from './sketchControls';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

type Model = { doc: StudioDoc; evaluated: StudioDoc; ctx: Ctx };
type LiveOwner = {
  doc: StudioDoc;
  evaluated: StudioDoc;
  open: OpenScope;
  worker: number;
  scope: object;
  generation: object;
  sketchRevision: number;
  selection: Selection | null;
  commandActive: boolean;
};
type Launch = {
  readOwner(): LiveOwner;
  projection: { ready(): boolean; request: number; currentRequest(): number };
  midpoint: { ready(): boolean; review: ReturnType<typeof useMidpointSketch>['start'] };
  engine: Pick<EngineClient, 'midpointPlane' | 'projectFootprint'>;
  canChangeDocument(): boolean;
  notice(error: FriendlyError): void;
  clearNotice?(): void;
  editor: {
    setSketch(sketch: SketchState): void;
    discardFeatureDraft(): void;
    clearPreview(): void;
    clearHistoryEditor(): void;
    frame(min: [number, number], max: [number, number], plane: SketchPlane): void;
  };
};

function captureSourceCheck(model: Model, readOwner: Launch['readOwner']): () => boolean {
  const start = readOwner();
  return () => {
    const live = readOwner();
    // The model must still match the render that supplied the command selection.
    return live.doc === model.doc && live.evaluated === model.evaluated && live.selection === model.ctx.selection
      && live.open === start.open && live.worker === start.worker && live.scope === start.scope
      && live.generation === start.generation && live.sketchRevision === start.sketchRevision && !live.commandActive;
  };
}

type P2 = [number, number];

const cross3 = (a: readonly [number, number, number], b: readonly [number, number, number]): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function mapPlanePointToXy(plane: SketchPlane, p: P2): P2 {
  const yAxis = cross3(plane.normal, plane.xAxis);
  return [
    plane.origin[0] + p[0] * plane.xAxis[0] + p[1] * yAxis[0],
    plane.origin[1] + p[0] * plane.xAxis[1] + p[1] * yAxis[1],
  ];
}

function mapShapeFromPlaneToXy(shape: SketchShape, plane: SketchPlane): SketchShape {
  const yAxis = cross3(plane.normal, plane.xAxis);
  const det = plane.xAxis[0] * yAxis[1] - plane.xAxis[1] * yAxis[0];
  const flipsOrientation = det < 0;
  if (shape.kind === 'circle') {
    return { ...shape, c: mapPlanePointToXy(plane, shape.c) };
  }
  if (shape.kind === 'polygon') {
    const mappedPoints = shape.points.map(pt => mapPlanePointToXy(plane, pt));
    if (!flipsOrientation || !shape.bulges?.some(b => Math.abs(b) > 1e-9)) {
      return { ...shape, points: mappedPoints };
    }
    return { ...shape, points: mappedPoints, bulges: shape.bulges.map(b => -b) };
  }
  if (shape.kind === 'rectangle') {
    const p0 = mapPlanePointToXy(plane, shape.a);
    const p1 = mapPlanePointToXy(plane, [shape.b[0], shape.a[1]]);
    const p2 = mapPlanePointToXy(plane, shape.b);
    const p3 = mapPlanePointToXy(plane, [shape.a[0], shape.b[1]]);
    return { kind: 'polygon', points: [p0, p1, p2, p3], closed: true, bulges: [0, 0, 0, 0] };
  }
  if (shape.kind === 'slot') {
    return { ...shape, a: mapPlanePointToXy(plane, shape.a), b: mapPlanePointToXy(plane, shape.b) };
  }
  return shape;
}

function shapeXyBoundsArea(shape: SketchShape): number {
  if (shape.kind === 'circle') return Math.PI * shape.r * shape.r;
  if (shape.kind === 'rectangle') return Math.abs((shape.b[0] - shape.a[0]) * (shape.b[1] - shape.a[1]));
  if (shape.kind === 'polygon' && shape.points.length >= 2) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of shape.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return Math.max(0, (maxX - minX) * (maxY - minY));
  }
  return 0;
}

/**
 * Analytic horizontal-face XY footprint fallback (#554) when `engine.projectFootprint`
 * refuses solids with curved/circular edges (such as Bracket-01 with Hole Ø8, cylinders,
 * or filleted blocks). Preserves exact circles, arcs, and polygon loops without polyline tessellation.
 */
export function projectBodyFaceFootprintToXy(
  body: BodyResult | undefined,
): { shape: SketchShape; done: SketchShape[] } | null {
  if (!body?.mesh?.faces?.length) return null;
  let best: { score: number; upward: boolean; shape: SketchShape; done: SketchShape[] } | null = null;
  for (let i = 0; i < body.mesh.faces.length; i++) {
    const face = body.mesh.faces[i];
    if (!face || face.kind !== 'plane' || Math.abs(face.normal[2]) <= 0.99) continue;
    const profile = faceProfile(body.mesh, i);
    if (!profile) continue;
    const extracted = sketchShapes(profile);
    const primary = extracted.shape;
    if (!primary) continue;
    const srcPlane = profile.plane ?? xyPlane();
    const mappedShape = mapShapeFromPlaneToXy(primary, srcPlane);
    const mappedDone = (extracted.done ?? []).map(item => mapShapeFromPlaneToXy(item, srcPlane));
    const score = shapeXyBoundsArea(mappedShape);
    const upward = face.normal[2] > 0;
    if (
      !best
      || score > best.score + 1e-3
      || (Math.abs(score - best.score) <= 1e-3 && upward && !best.upward)
    ) {
      best = { score, upward, shape: mappedShape, done: mappedDone };
    }
  }
  return best ? { shape: best.shape, done: best.done } : null;
}

/**
 * Strips raw kernel error tags (`[VALUE]`, `Project to sketch: `) and localizes
 * standard projection refusals so raw tokens/English never leak into Korean UI (#554).
 */
export function localizeProjectionError(raw: string, locale: StudioLocale): string {
  const cleaned = raw
    .replace(/^\s*\[[A-Z0-9_-]+\]\s*/i, '')
    .replace(/^\s*Project to sketch:\s*/i, '')
    .trim();
  if (/straight axis-aligned native edges|native axis-aligned planes/i.test(cleaned)) {
    return studioT(locale, 'derivedSketch.err.needsPlanarFootprint');
  }
  if (/select one closed native solid/i.test(cleaned)) {
    return studioT(locale, 'derivedSketch.selectOneSolid');
  }
  if (/exceeds the projection limit/i.test(cleaned)) {
    return studioT(locale, 'derivedSketch.err.tooComplex');
  }
  if (/invalid boundary|incomplete trim|outside its exact plane|outside the coordinate range/i.test(cleaned)) {
    return studioT(locale, 'derivedSketch.err.invalidSolid');
  }
  return cleaned || studioT(locale, 'derivedSketch.err.needsPlanarFootprint');
}

export function launchDerivedSketch(kind: 'midpoint' | 'projection', model: Model, launch: Launch): boolean {
  const { doc, evaluated, ctx } = model;
  const { engine, editor, midpoint, projection, canChangeDocument, readOwner, notice, clearNotice } = launch;
  const frame = (plane: SketchPlane) => {
    const [min, max] = sketchRegion(ctx.bodies, plane);
    editor.frame(min, max, plane);
  };
  const locale = loadStudioLocale();
  if (kind === 'midpoint') {
    const refuse = (hint: string) => notice({ title: studioT(locale, 'derivedSketch.midpointNotStarted'), hint, detail: '' });
    const target = midpointFaces(ctx, doc);
    if (!target) { refuse(midpointSelectionHint); return false; }
    if (!midpoint.ready()) { refuse(studioT(locale, 'derivedSketch.closeOtherTools')); return false; }
    if (!canChangeDocument()) return false;
    clearNotice?.();
    const current = captureSourceCheck(model, readOwner);
    midpoint.review({
      faces: target.faces,
      current: () => current() && midpoint.ready(),
      read: () => engine.midpointPlane(evaluated, target.key, target.faces),
      refuse,
      adopt: plane => {
        if (!canChangeDocument()) return;
        clearNotice?.();
        editor.discardFeatureDraft();
        editor.setSketch({ plane, anchor: { kind: 'midpoint', offset: 0, midpointPlane: plane }, tool: 'rectangle', shape: null, base: null });
        editor.clearPreview();
        frame(plane);
      },
    });
    return true;
  }

  const refuse = (hint: string) => notice({ title: studioT(locale, 'derivedSketch.projectionNotStarted'), hint, detail: '' });
  if (!projection.ready()) {
    refuse(studioT(locale, 'derivedSketch.closeOtherTools'));
    return false;
  }
  const key = footprintBody(ctx);
  if (!key || !canChangeDocument()) {
    refuse(studioT(locale, 'derivedSketch.selectOneSolid'));
    return false;
  }
  clearNotice?.();
  const current = captureSourceCheck(model, readOwner);
  void engine.projectFootprint(evaluated, key).then(result => {
    if (projection.request !== projection.currentRequest() || !current() || !projection.ready()) return;
    const plane = xyPlane();
    if ('error' in result) {
      const targetBody = ctx.bodies.find(b => b.key === key);
      const fallback = projectBodyFaceFootprintToXy(targetBody);
      if (fallback) {
        clearNotice?.();
        editor.clearHistoryEditor();
        editor.setSketch({ plane, anchor: { kind: 'xy', offset: 0 }, tool: 'rectangle', shape: fallback.shape, done: fallback.done, base: null });
        frame(plane);
        return;
      }
      refuse(localizeProjectionError(result.error, locale));
      return;
    }
    const { shape, done } = sketchShapes(result.sketch);
    clearNotice?.();
    editor.clearHistoryEditor();
    editor.setSketch({ plane, anchor: { kind: 'xy', offset: 0 }, tool: 'rectangle', shape, done, base: null });
    frame(plane);
  });
  return true;
}
