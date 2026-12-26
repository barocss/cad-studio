import type { ReactNode, RefObject } from 'react';
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import { sampleLoop } from '@barocss/cad-model/app/profiles';
import { bandShapes } from '@barocss/cad-model/sketch/band';
import { liveBand } from '@barocss/cad-model/sketch';
import { bezierSamples } from '@barocss/cad-model/sketch';
import { evaluateEquationCurveShape, wellFormedEquationCurve } from '@barocss/cad-model/sketch';
import { ellipseError, ellipseMatches } from '@barocss/cad-model/sketch/ellipse';
import { textShapePreviewOutlines } from '@barocss/cad-model/sketch';

registerDefaultCadExtensions();
import { shapeOutline } from '@barocss/cad-model/sketch';
import type { SnapPoint } from '@barocss/cad-model/sketch';
import { isDefaultPlane, toLocal, toWorld } from '@barocss/cad-model/sketch';
import { arcOf, sampleOutline, sampleSlot, type P2 } from '@barocss/cad-model/sketch';
import { hvOf, isSettled, type Polygon, type SketchPick } from '@barocss/cad-model/sketch';
import type { SplineDef } from '@barocss/cad-model/sketch/spline';
import { isReservedParameterIdentifier, PARAMETER_NAME } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { hasActiveExpressionEditor } from '../app/expressionReferenceBridge';
import { SKETCH_TEXT_FALLBACK_FONT_FAMILY } from '../app/defaultSketchFont';
import { drivingKeys, sketchMarks, type MarkHandlers } from '../ui/SketchMarks';
import { isDenseSketchOutline } from '../ui/sketchPresentation';
import { InlineSketchDimension } from '../ui/InlineSketchDimension';
import type { ScreenBox } from '../ui/sketchConstraintMarkLayout';
import type { OrbitCamera } from './camera';
import type { DragTrimPreview } from './dragTrimStroke';
import type { CircleChordDraft } from '../sketch/useCircleFromChord';
import type { SketchAlignmentResult } from '../sketch/sketchAlignmentGuides';
import { getSketchShapes } from '../sketch/sketch2dTransform';
import { computeHvBadgeScreenPosition, resolveVerifiedHvBadgeKind } from '../sketch/hvBadgeGeometry';
import { getSketchProjectedRefs, inspectActiveSketchProjections } from '../sketch/associativeProjection';
import { AlignmentGuideMarks } from './AlignmentGuideMarks';
import { CircleChordMarks } from './CircleChordMarks';
import type { PathGapDraft } from '../sketch/usePathGap';
import type { OverlaidLine } from '../sketch/overlaidLines';
import { openEndLabelOffsets, type SketchOpenEnd } from '../sketch/openEnds';
import { draftEllipse, ellipseAxis, ellipseSamples, type EllipseDraft } from './ellipseDraft';
import { closedSplineOf, splineHandleGeometry } from './splineHandles';
import { orthographicSketchScale, projectSketchCircle, projectSketchEdge, type SketchViewportPick } from './sketchOutlinePick';
import { projectedBezier } from './projectedBezier';
import { formatLiveDrawSizeLabel } from '../sketch/sketchUxV2';
import type { PrecisionDrawOverlayState } from '../sketch/precisionDrawInput';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import {
  classifySmoothPolygonCurveVertices,
  createScreenLabelCuller,
  type SketchLengthLabelLayout,
} from './sketchLengthLabelLayout';
import {
  computeArcRadialLeader,
  computeLinearSpanGeometry,
  normalizePolygonDimKey,
} from './sketchDimensionGeometry';
import {
  computeSketchPullOutPreview,
  type SketchPullOutDraft,
} from './sketchDimensionPullOut';
import {
  isCrossShapeDimKey,
  resolveCrossShapeMeasureFromKey,
  type CrossShapeAnchor,
  type CrossShapeMeasure,
} from './crossShapeDimension';
import { collectSketchRegions, computeDissolvedSharedWalls, computeVertexCornerHandles } from '../sketch/vectorNetworkSketch';

function coversSegment(box: ScreenBox, a: readonly number[], b: readonly number[]): boolean {
  let lo = 0, hi = 1;
  const min = [box.x, box.y], max = [box.x + box.width, box.y + box.height];
  for (let axis = 0; axis < 2; axis++) {
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (a[axis] < min[axis] || a[axis] > max[axis]) return false;
      continue;
    }
    const enter = (min[axis] - a[axis]) / delta, exit = (max[axis] - a[axis]) / delta;
    lo = Math.max(lo, Math.min(enter, exit));
    hi = Math.min(hi, Math.max(enter, exit));
    if (lo > hi) return false;
  }
  return true;
}

export interface SketchOverlayDraft {
  cursor: P2 | null;
  hover?: SketchViewportPick | null;
  bandHover?: number | null;
  snap?: SnapPoint | null;
  alignment?: SketchAlignmentResult | null;
  extension?: boolean;
  trim?: { kind: 'trim' | 'extend' | 'split'; points: P2[]; owner: SketchState; gap?: PathGapDraft; ends?: [P2, P2] } | null;
  dragReadout?: { at: P2; text: string; blocked?: boolean } | null;
  precision?: PrecisionDrawOverlayState | null;
  crossDimAnchor?: CrossShapeAnchor | null;
  crossDimHover?: CrossShapeMeasure | null;
  dimPullOut?: SketchPullOutDraft | null;
}

export interface CentreArcDraft {
  c: P2;
  a?: P2;
  last?: number;
  sweep: number;
  cursor?: P2;
}

/** The derived band outline cached by each Viewport. */
export interface SketchBandCache {
  done: SketchState['done'];
  shape: SketchShape | null;
  band: SketchState['band'];
  res: ReturnType<typeof liveBand>;
}

interface SketchOverlayInputs {
  sk: SketchState;
  shape: SketchShape | null;
  cam: OrbitCamera;
  w: number;
  h: number;
  rail?: ScreenBox;
  dimensionArea?: ScreenBox;
  draft: SketchOverlayDraft;
  bezierPoles: readonly P2[];
  ellipse: EllipseDraft | null;
  centreArc: CentreArcDraft | null;
  extensionGuide?: readonly P2[];
  pathGap?: PathGapDraft;
  circleChord?: CircleChordDraft;
  overlaidLine?: OverlaidLine;
  openEnds?: readonly SketchOpenEnd[];
  dragTrim?: DragTrimPreview | null;
  inspected?: readonly SketchPick[];
  constraintComparison?: Polygon;
  cornerPreview?: { shape?: Polygon; corners: readonly number[] };
  bandCache: RefObject<SketchBandCache | null>;
  picking: boolean;
  cutting: boolean;
  banding: boolean;
  pointDragging?: boolean;
  dimensions: MarkHandlers;
  parameters?: Readonly<Record<string, number>>;
  doc?: Pick<StudioDoc, 'parameters' | 'parameterExpressions' | 'drivenDimensions' | 'nodes'>;
  extraParameters?: Readonly<Record<string, number>>;
  extraExpressions?: Readonly<Record<string, string>>;
  quickDrawActive?: boolean;
  stabilityTone?: 'idle' | 'fully-defined' | 'under-defined' | 'over-constrained';
  lengthLabelLayout: SketchLengthLabelLayout;
  items: ReactNode[];
}

/**
 * Visibility predicate for 2D sketch dimension chips on canvas (Wave 61B):
 * - Committed driving dimensions (`isDriven === true`) ALWAYS render.
 * - While actively editing that dimension (`isEditing === true`), render its extension lines / editor.
 * - Uncommitted / undriven auto-chips ONLY render when the Dimension tool (`D`) is active.
 * - After drawing finishes in draw tools (`rectangle`, `circle`, `slot`, `polygon`, `line`, `arc`, etc.)
 *   or in `select` mode, uncommitted chips stay hidden so the canvas stays clutter-free.
 */
export function shouldShowSketchDimensionChip(
  isDriven: boolean,
  isDimensionTool: boolean,
  isEditing = false,
): boolean {
  return isDriven || isEditing || isDimensionTool;
}

/** Add the active sketch's SVG marks and return its separate HTML dimension editor. */
export function drawSketchOverlay({
  sk, shape, cam, w, h, rail, dimensionArea, draft, bezierPoles, ellipse, centreArc, extensionGuide, pathGap, circleChord, overlaidLine, openEnds, dragTrim, inspected, constraintComparison, cornerPreview, bandCache, picking, cutting, banding, pointDragging = false, dimensions, parameters = {}, doc, extraParameters, extraExpressions, quickDrawActive = false, stabilityTone, lengthLabelLayout, items,
}: SketchOverlayInputs): ReactNode {
  let editor: ReactNode = null;
  const P = (u: number, v: number) => cam.project(toWorld(sk.plane, [u, v]), w, h);
  // The sketch plane's grid (and fine sub-10mm subdivisions on the default XY plane when zoomed in):
  // lines a round 1–2–5 step apart around the view centre down to 0.001 mm, the plane's own axes brighter.
  const gridCentre = toLocal(sk.plane, cam.target);
  const gridHalf = cam.distance * Math.tan(cam.fovY / 2) * Math.max(1, cam.aspect) * 1.2;
  if (!isDefaultPlane(sk.plane) || gridHalf * 2 <= 40) {
    const centre = gridCentre, half = gridHalf;
    const step = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(k => (half * 2) / k <= 40) ?? 500;
    const u0 = Math.floor((centre[0] - half) / step) * step, u1 = Math.ceil((centre[0] + half) / step) * step;
    const v0 = Math.floor((centre[1] - half) / step) * step, v1 = Math.ceil((centre[1] + half) / step) * step;
    const seg = (a: [number, number], b: [number, number], key: string, axis: boolean) => {
      const p = P(a[0], a[1]), q = P(b[0], b[1]);
      items.push(<line key={key} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} className={axis ? 'sk-grid axis' : 'sk-grid'} />);
    };
    const countU = Math.min(120, Math.round((u1 - u0) / step));
    const countV = Math.min(120, Math.round((v1 - v0) / step));
    for (let iu = 0; iu <= countU; iu++) {
      const u = Math.round((u0 + iu * step) * 1e6) / 1e6;
      seg([u, v0], [u, v1], 'gu' + u, Math.abs(u) < 1e-7);
    }
    for (let iv = 0; iv <= countV; iv++) {
      const v = Math.round((v0 + iv * step) * 1e6) / 1e6;
      seg([u0, v], [u1, v], 'gv' + v, Math.abs(v) < 1e-7);
    }
  }
  const outlineLabels: ScreenBox[] = [];
  const labelCuller = createScreenLabelCuller(28, 4);
  const referenceAnchors = new Map<string, [number, number]>();
  const labelBox = (x: number, y: number): ScreenBox => ({ x: x - 26, y: y - 11, width: 52, height: 22 });
  const label = (
    x: number,
    y: number,
    text: string,
    key: string,
    openInline = false,
    targetShape?: SketchShape,
    keyDrag?: { readonly normal: [number, number]; readonly defaultOffsetPx: number },
  ) => {
    const exprMap = (targetShape as { expressions?: Record<string, string>; dimHints?: Record<string, string> } | undefined);
    const exprKey = key === 'slot-length' ? 'length' : key === 'slot-width' ? 'width' : key;
    const boundExpr = exprMap?.expressions?.[exprKey] ?? exprMap?.dimHints?.[exprKey];
    const trimmedBound = boundExpr?.trim();
    const isPlainNumericHint = Boolean(trimmedBound && /^-?\d+(?:\.\d+)?$/.test(trimmedBound));
    const isDrivenParenHint = Boolean(trimmedBound && /^\(\s*-?\d+(?:\.\d+)?\s*\)$/.test(trimmedBound));
    const displayText = !trimmedBound || isPlainNumericHint
      ? text
      : isDrivenParenHint
        ? trimmedBound
        : `${trimmedBound} = ${text}`;
    const width =
      key === 'diameter' || boundExpr || key.startsWith('live') || displayText.length > 5
        ? Math.max(52, Math.ceil(displayText.length * 7.4 + 14))
        : 52;
    const box = { ...labelBox(x, y), x: x - width / 2, width };
    if (!key.startsWith('live')) {
      outlineLabels.push(box);
      labelCuller.reserve(box);
    }
    const positionable = !key.startsWith('live') && picking && Boolean(keyDrag && lengthLabelLayout.keyHandlers) && !hasActiveExpressionEditor('sk-dim:' + key);
    const handlers = positionable
      ? lengthLabelLayout.keyHandlers!(
          key,
          keyDrag!.normal,
          keyDrag!.defaultOffsetPx,
          () => dimensions.onDimClick?.(key, targetShape as Extract<SketchShape, { kind: 'circle' }> | undefined),
          () => {
            if (hasActiveExpressionEditor('sk-dim:' + key)) dimensions.onDimClick?.(key, targetShape as Extract<SketchShape, { kind: 'circle' }> | undefined);
            else dimensions.onDimEdit?.(key);
          },
          openInline,
        )
      : {
          onPointerDown(e: React.PointerEvent<SVGGElement>) {
            if (key.startsWith('live')) return;
            e.stopPropagation(); e.preventDefault();
            if (openInline && !hasActiveExpressionEditor('sk-dim:' + key)) dimensions.onDimEdit?.(key);
            else dimensions.onDimClick?.(key, targetShape as Extract<SketchShape, { kind: 'circle' }> | undefined);
          },
          onDoubleClick(e: React.MouseEvent<SVGGElement>) {
            if (hasActiveExpressionEditor('sk-dim:' + key)) { e.stopPropagation(); e.preventDefault(); return; }
            if (key.startsWith('len') || key.startsWith('rad') || key === 'width' || key === 'height' || key === 'diameter' || key === 'slot-length' || key === 'slot-width') { e.stopPropagation(); dimensions.onDimEdit?.(key); }
          },
        };
    return <g key={'d' + key} className={(key.startsWith('live') ? 'dim live' : 'dim') + (positionable ? ' label-positionable' : '')} data-dim={key} data-dim-ref-source={key.startsWith('live') ? undefined : 'sk-dim:' + key} {...handlers}>
      <rect {...box} rx={4} className="dim-chip" /><text x={x} y={y + 4} textAnchor="middle" className="dim-text">{displayText}</text></g>;
  };
  const lengthLabel = (
    x: number,
    y: number,
    text: string,
    key: string,
    points: readonly (readonly number[])[],
    shape: Polygon,
    segmentLengthPx?: number,
    forceShow = false,
  ): ReactNode => {
    if (!forceShow && segmentLengthPx !== undefined && segmentLengthPx < 28) return null;
    const overlaps = (box: ScreenBox) =>
      labelCuller.collides(box)
      || outlineLabels.some(other => box.x < other.x + other.width && other.x < box.x + box.width
        && box.y < other.y + other.height && other.y < box.y + box.height);
    const blocked = (box: ScreenBox) => points.some((point, i) =>
      !shape.bulges?.[i] && coversSegment(box, point, points[(i + 1) % points.length]));
    const offsets = [20, -20, 44, -44, 68, -68];
    const chosenOffset = offsets.find(offset => {
      const box = labelBox(x, y + offset);
      return box.y >= 0 && box.y + box.height <= h && !overlaps(box) && !blocked(box);
    });
    if (chosenOffset === undefined && !forceShow) return null;
    const offset = chosenOffset ?? 20;
    const centerY = y + offset;
    if (offset !== 20) {
      referenceAnchors.set(key, [x, centerY]);
      items.push(<line key={key + '-leader'} x1={x} y1={y} x2={x} y2={centerY - Math.sign(offset) * 11} className="dim-ext" />);
    }
    return label(x, centerY, text, key, true, shape);
  };
  // A closed outline shows its kept H/V edges; while drawing, the edges that are H/V as drawn.
  // Verify actual segment geometry within angle tolerance so diagonal edges never get H/V badges,
  // and offset the badge away from midpoint length labels (#684).
  const hv = isSettled(sk.shape) ? hvOf(sk.shape) : null, driving = isSettled(sk.shape) ? drivingKeys(sk.shape) : new Set<string>();
  const glyph = (a: [number, number], b: [number, number], key: string, edge?: number) => {
    const declared = hv && edge !== undefined ? (hv.h.includes(edge) ? 'H' : hv.v.includes(edge) ? 'V' : null) : null;
    if (hv && edge !== undefined && !declared) return;
    const kind = resolveVerifiedHvBadgeKind(a, b, declared);
    if (!kind) return;
    const p0 = P(a[0], a[1]);
    const p1 = P(b[0], b[1]);
    const [rawBx, rawBy] = computeHvBadgeScreenPosition(p0, p1, kind);
    // Keep horizontal/vertical constraint badges clear of midpoint dimension pills (#1844, #1834).
    const segDx = Math.abs(p1[0] - p0[0]);
    const segDy = Math.abs(p1[1] - p0[1]);
    const bx = kind === 'H' && segDx >= 28
      ? (p0[0] + p1[0]) * 0.5 + Math.min(44, Math.max(30, segDx * 0.34))
      : rawBx;
    const by = kind === 'V' && segDy >= 28
      ? (p0[1] + p1[1]) * 0.5 - Math.min(34, Math.max(22, segDy * 0.3))
      : rawBy;
    const badgeLocale = loadStudioLocale();
    const badgeText = studioT(badgeLocale, kind === 'H' ? 'sketch.badge.horizontal' : 'sketch.badge.vertical');
    const badgeWidth = badgeText.length > 1 ? 26 : 16;
    labelCuller.reserve({ x: bx - badgeWidth / 2, y: by - 8, width: badgeWidth, height: 15 });
    items.push(<g key={'g' + key} data-sketch-hv-badge={kind.toLowerCase()}><rect x={bx - badgeWidth / 2} y={by - 8} width={badgeWidth} height={15} rx={3} className="cons-chip" /><text x={bx} y={by + 3} textAnchor="middle" className="cons-text">{badgeText}</text></g>);
  };
  const renderTextShape = (key: string, shapeText: Extract<SketchShape, { kind: 'text' }>, cls: string, activeBox: boolean) => {
    const out: ReactNode[] = [];
    const preview = textShapePreviewOutlines(shapeText);
    const anchorPt = P(shapeText.at[0], shapeText.at[1]);
    let hasVectorGlyphs = false;
    if (preview) {
      const pathD = [...preview.outer, ...preview.holes]
        .filter(ring => ring.length >= 2)
        .map(ring => 'M' + ring.map(q => { const pt = P(q[0], q[1]); return `${pt[0]},${pt[1]}`; }).join('L') + 'Z')
        .join('');
      if (pathD) {
        hasVectorGlyphs = true;
        out.push(<path key={key} d={pathD} fillRule="evenodd" className={cls} data-sketch-text={shapeText.text} />);
      }
      if (activeBox && hasVectorGlyphs) {
        const minP = P(preview.bounds.min[0], preview.bounds.min[1]);
        const maxP = P(preview.bounds.max[0], preview.bounds.max[1]);
        out.push(<rect key={key + '-box'} x={Math.min(minP[0], maxP[0])} y={Math.min(minP[1], maxP[1])} width={Math.max(4, Math.abs(maxP[0] - minP[0]))} height={Math.max(4, Math.abs(maxP[1] - minP[1]))} className="sk-guide" fill="none" />);
      }
    }
    if (!hasVectorGlyphs && shapeText.text.trim().length > 0) {
      // Fallback SVG text rendering when the active TrueType font lacks glyphs (e.g. Korean/CJK on Latin-only ABeeZee, #1571).
      const topPt = P(shapeText.at[0], shapeText.at[1] + Math.max(1, shapeText.size));
      const rightPt = P(shapeText.at[0] + 1, shapeText.at[1]);
      const fontSizePx = Math.max(10, Math.hypot(topPt[0] - anchorPt[0], topPt[1] - anchorPt[1]));
      const axisDeg = Math.atan2(rightPt[1] - anchorPt[1], rightPt[0] - anchorPt[0]) * (180 / Math.PI);
      const rotDeg = axisDeg - (shapeText.angle ?? 0);
      const transform = Math.abs(rotDeg) > 1e-3 ? `rotate(${rotDeg} ${anchorPt[0]} ${anchorPt[1]})` : undefined;
      out.push(
        <text
          key={key + '-fallback'}
          x={anchorPt[0]}
          y={anchorPt[1]}
          fontSize={fontSizePx}
          fontFamily={SKETCH_TEXT_FALLBACK_FONT_FAMILY}
          transform={transform}
          className={cls}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth={0.35}
          data-sketch-text={shapeText.text}
          data-sketch-text-fallback="canvas"
        >
          {shapeText.text}
        </text>,
      );
      if (activeBox) {
        const approxW = Math.max(fontSizePx * 0.8, shapeText.text.length * fontSizePx * 0.85);
        out.push(
          <rect
            key={key + '-fallback-box'}
            x={anchorPt[0]}
            y={anchorPt[1] - fontSizePx}
            width={approxW}
            height={fontSizePx * 1.15}
            transform={transform}
            className="sk-guide"
            fill="none"
          />,
        );
      }
    }
    out.push(<circle key={key + '-anchor'} cx={anchorPt[0]} cy={anchorPt[1]} r={3.5} className="sk-point" />);
    return out;
  };
  // Shapes finished earlier in this sketch (regions and holes of one profile).
  // (Open pieces — a trimmed shape's rest — as lines with their ends.)
  // Keep driving/key dimension chips visible on settled shapes so users can 1-click activate & edit (#2b).
  const canonicalShapes = getSketchShapes(sk);
  // In 2D Select (V) mode, CanvasVectorNetworkOverlay owns Object-Mode 8-handle BBox + W×H/Ø badge
  // and Path-Edit white/blue vertices, so suppress redundant legacy CAD dots/auto-chips (#111 / #346).
  const directSelectMode = sk.tool === 'select';
  const isDimensionTool = sk.tool === 'dimension';
  // When a cross-shape dimension anchor is armed on a shape in `sk.done`, promote that shape as the active
  // inline-dimension target so clicking a vertex on R2 shows R2's inline dimensions rather than stale R1.
  const crossAnchorShape =
    sk.tool === 'dimension' && draft.crossDimAnchor
      ? canonicalShapes[draft.crossDimAnchor.shapeIndex] ?? null
      : null;
  const activeOverlayShape = crossAnchorShape ?? shape;
  const doneOverlayShapes = crossAnchorShape && crossAnchorShape !== shape
    ? canonicalShapes.filter(sh => sh !== crossAnchorShape)
    : (sk.done ?? []);
  const sketchProjectedRefs = getSketchProjectedRefs(sk);
  const hasAssociativeProjection = sketchProjectedRefs.length > 0;
  const hasBrokenProjection = hasAssociativeProjection && (
    sketchProjectedRefs.some(r => r.broken)
    || (doc && 'nodes' in doc ? inspectActiveSketchProjections(doc as StudioDoc, sk).some(st => st.status === 'broken') : false)
  );
  const projectedCurveStyle = hasAssociativeProjection
    ? (hasBrokenProjection
        ? { stroke: '#f59e0b', strokeDasharray: '5 3' }
        : { stroke: '#a855f7' })
    : undefined;
  const projectedCurveAttrs = hasAssociativeProjection
    ? {
        'data-sketch-projected-curve': 'true' as const,
        ...(hasBrokenProjection ? { 'data-sketch-projected-broken': 'true' as const } : {}),
      }
    : {};
  const doneChip = (x: number, y: number, text: string, dimKey: string, key: string, shapeIdx: number, segPx: number, dataAttr = 'data-done-dim') => {
    const box = labelBox(x, y);
    if (!labelCuller.tryPlace(box, segPx, false)) return null;
    const wPill = Math.max(44, text.length * 7 + 14);
    const onActivate = (e: { stopPropagation(): void; preventDefault(): void }) => {
      e.stopPropagation();
      e.preventDefault();
      if (hasActiveExpressionEditor()) {
        dimensions.onDimClick?.(dimKey, canonicalShapes[shapeIdx]);
        return;
      }
      if (shapeIdx >= 0) dimensions.onDimEdit?.(`done:${shapeIdx}:${dimKey}`);
    };
    return (
      <g
        key={key}
        className="dim done-dim"
        {...{ [dataAttr]: dimKey }}
        data-done-shape-index={shapeIdx >= 0 ? String(shapeIdx) : undefined}
        onPointerDown={onActivate}
      >
        <rect x={x - wPill / 2} y={y - 10} width={wPill} height={20} rx={4} className="dim-chip" />
        <text x={x} y={y + 4} textAnchor="middle" className="dim-text">{text}</text>
      </g>
    );
  };
  doneOverlayShapes.forEach((d, i) => {
    if (sk.hideConstruction && d.construction) return;
    const shapeIdx = canonicalShapes.indexOf(d);
    const cls = 'sk-shape done' + (d.construction ? ' construction' : '');
    if (d.kind === 'bezier') { items.push(...bezierMarks('done' + i, d.poles, P, true, cam.ortho)); return; }
    if (d.kind === 'equation-curve') {
      const ev = wellFormedEquationCurve(d) ? evaluateEquationCurveShape(d, parameters) : null;
      const pts = shapeOutline(d, parameters).map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join(' ');
      if (pts) {
        if (ev?.ok && ev.result.closedProfile) items.push(<polygon key={'done' + i} points={pts} className={cls} />);
        else {
          items.push(<polyline key={'done' + i} points={pts} className={cls + ' open'} />);
          if (ev?.ok) for (const [k, q] of [ev.result.start, ev.result.end].entries()) {
            const p = P(q[0], q[1]);
            items.push(<circle key={'de' + i + '.' + k} cx={p[0]} cy={p[1]} r={3} className="sk-end" />);
          }
        }
      }
      return;
    }
    if (d.kind === 'text') { items.push(...renderTextShape('done' + i, d, cls, false)); return; }
    if (d.kind === 'polygon' && !d.closed) {
      items.push(<polyline key={'done' + i} points={sampleOutline(d.points, d.bulges, false, d.beziers).map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join(' ')} className={cls + ' open'} {...projectedCurveAttrs} style={projectedCurveStyle} />);
      for (const [k, q] of [d.points[0], d.points[d.points.length - 1]].entries()) { const p = P(q[0], q[1]); items.push(<circle key={'de' + i + '.' + k} cx={p[0]} cy={p[1]} r={3} className="sk-end" />); }
      if (!d.construction && d.points.length >= 2 && !isDenseSketchOutline(d.points.length)) {
        const donePts = d.points.map(q => P(q[0], q[1]));
        for (let seg = 0; seg < d.points.length - 1; seg++) {
          const a = d.points[seg], b = d.points[seg + 1], bulge = d.bulges?.[seg] ?? 0;
          const pa = donePts[seg], pb = donePts[seg + 1];
          const segPx = pa && pb ? Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) : 0;
          if (bulge) {
            const hasExplicitRad = d.radii?.[seg] !== undefined;
            if (shouldShowSketchDimensionChip(hasExplicitRad, isDimensionTool)) {
              const arc = arcOf(a, b, bulge), t = arc.start + arc.sweep / 2;
              const m = P(arc.center[0] + arc.radius * Math.cos(t), arc.center[1] + arc.radius * Math.sin(t));
              const cc = P(arc.center[0], arc.center[1]);
              const leader = computeArcRadialLeader(cc, m, 28);
              const text = 'R' + fmtLen(d.radii?.[seg] ?? arc.radius);
              const chipEl = doneChip(leader.pillAt[0], leader.pillAt[1], text, `rad${seg}`, `done-open-rad-${i}-${seg}`, shapeIdx, segPx, 'data-open-done-dim');
              if (chipEl) {
                items.push(
                  <line key={`done-open-radl-${i}-${seg}`} x1={leader.center[0]} y1={leader.center[1]} x2={leader.leaderEnd[0]} y2={leader.leaderEnd[1]} className="dim-line" />,
                  <path key={`done-open-rada-${i}-${seg}`} d={leader.arrowPath} className="dim-arrow" />,
                  chipEl,
                );
              }
            }
          } else {
            const hasExplicitLen = d.lengths?.[seg] !== undefined;
            const lenVal = d.lengths?.[seg] ?? Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (lenVal > 1e-4 && shouldShowSketchDimensionChip(hasExplicitLen, isDimensionTool)) {
              const m = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
              const chipEl = doneChip(m[0], m[1], fmtLen(lenVal), `len${seg}`, `done-open-len-${i}-${seg}`, shapeIdx, segPx, 'data-open-done-dim');
              if (chipEl) items.push(chipEl);
            }
          }
        }
      }
      return;
    }
    items.push(<polygon key={'done' + i} points={shapeOutline(d, parameters).map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join(' ')} className={cls} {...projectedCurveAttrs} style={projectedCurveStyle} />);
    if (d.construction) return;
    if (d.kind === 'rectangle') {
      const [x0, x1] = [Math.min(d.a[0], d.b[0]), Math.max(d.a[0], d.b[0])];
      const [y0, y1] = [Math.min(d.a[1], d.b[1]), Math.max(d.a[1], d.b[1])];
      const wVal = x1 - x0, hVal = y1 - y0;
      const showDoneW = shouldShowSketchDimensionChip(Boolean(d.expressions?.width ?? d.dimHints?.width), isDimensionTool);
      const showDoneH = shouldShowSketchDimensionChip(Boolean(d.expressions?.height ?? d.dimHints?.height), isDimensionTool);
      if (wVal > 1e-4 && hVal > 1e-4 && (showDoneW || showDoneH)) {
        const p00 = P(x0, y0), p10 = P(x1, y0), p11 = P(x1, y1);
        const wPx = Math.hypot(p10[0] - p00[0], p10[1] - p00[1]);
        const hPx = Math.hypot(p11[0] - p10[0], p11[1] - p10[1]);
        const wPos = P((x0 + x1) / 2, y0);
        const hPos = P(x1, (y0 + y1) / 2);
        const wChip = showDoneW ? doneChip(wPos[0], wPos[1] + 18, fmtLen(wVal), 'width', `done-rect-w-${i}`, shapeIdx, wPx) : null;
        const hChip = showDoneH ? doneChip(hPos[0] + 28, hPos[1], fmtLen(hVal), 'height', `done-rect-h-${i}`, shapeIdx, hPx) : null;
        if (wChip) items.push(wChip);
        if (hChip) items.push(hChip);
      }
    } else if (d.kind === 'circle' && d.r > 1e-4) {
      const c = P(d.c[0], d.c[1]), rim = P(d.c[0] + d.r, d.c[1]);
      if (!directSelectMode) items.push(<circle key={`done-cc-${i}`} cx={c[0]} cy={c[1]} r={3} className="sk-point" />);
      const hasDoneDiamExpr = Boolean(d.expressions?.diameter ?? d.dimHints?.diameter ?? d.expressions?.radius ?? d.dimHints?.radius);
      if (shouldShowSketchDimensionChip(hasDoneDiamExpr, isDimensionTool)) {
        const dChip = doneChip(rim[0] + 26, rim[1] - 10, 'Ø' + fmtLen(2 * d.r), 'diameter', `done-circ-d-${i}`, shapeIdx, Math.hypot(rim[0] - c[0], rim[1] - c[1]) * 2);
        if (dChip) items.push(dChip);
      }
    } else if (d.kind === 'slot' && d.r > 1e-4) {
      const pa = P(d.a[0], d.a[1]), pb = P(d.b[0], d.b[1]);
      if (!directSelectMode) {
        items.push(
          <circle key={`done-sa-${i}`} cx={pa[0]} cy={pa[1]} r={3} className="sk-point" />,
          <circle key={`done-sb-${i}`} cx={pb[0]} cy={pb[1]} r={3} className="sk-point" />,
        );
      }
      const sl = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
      const hasDoneSlotLenExpr = Boolean(d.expressions?.length ?? d.dimHints?.length);
      const hasDoneSlotWidthExpr = Boolean(d.expressions?.width ?? d.dimHints?.width);
      if (sl > 1e-4 && shouldShowSketchDimensionChip(hasDoneSlotLenExpr, isDimensionTool)) {
        const lChip = doneChip((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 - 18, fmtLen(sl), 'slot-length', `done-slot-l-${i}`, shapeIdx, Math.hypot(pb[0] - pa[0], pb[1] - pa[1]));
        if (lChip) items.push(lChip);
      }
      if (shouldShowSketchDimensionChip(hasDoneSlotWidthExpr, isDimensionTool)) {
        const wChip = doneChip(pb[0] + 28, pb[1] + 12, 'W ' + fmtLen(2 * d.r), 'slot-width', `done-slot-w-${i}`, shapeIdx, 40);
        if (wChip) items.push(wChip);
      }
    } else if (d.kind === 'polygon' && d.closed && !d.ellipse && !isDenseSketchOutline(d.points.length)) {
      const dn = d.points.length;
      const donePts = d.points.map(q => P(q[0], q[1]));
      for (let seg = 0; seg < dn; seg++) {
        const a = d.points[seg], b = d.points[(seg + 1) % dn], bulge = d.bulges?.[seg] ?? 0;
        const pa = donePts[seg], pb = donePts[(seg + 1) % dn];
        const segPx = pa && pb ? Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) : 0;
        if (bulge) {
          const hasDriving = d.radii?.[seg] !== undefined;
          if (!hasDriving && sk.tool !== 'dimension') continue;
          const arc = arcOf(a, b, bulge), t = arc.start + arc.sweep / 2;
          const m = P(arc.center[0] + arc.radius * Math.cos(t), arc.center[1] + arc.radius * Math.sin(t));
          const cc = P(arc.center[0], arc.center[1]);
          const leader = computeArcRadialLeader(cc, m, 28);
          const chipEl = doneChip(leader.pillAt[0], leader.pillAt[1], 'R' + fmtLen(d.radii?.[seg] ?? arc.radius), `rad${seg}`, `done-poly-rad-${i}-${seg}`, shapeIdx, segPx);
          if (chipEl) items.push(chipEl);
        } else {
          const hasDriving = d.lengths?.[seg] !== undefined;
          if (!hasDriving && sk.tool !== 'dimension') continue;
          const lenVal = d.lengths?.[seg] ?? Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (lenVal > 1e-4) {
            const m = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
            const chipEl = doneChip(m[0], m[1], fmtLen(lenVal), `len${seg}`, `done-poly-len-${i}-${seg}`, shapeIdx, segPx);
            if (chipEl) items.push(chipEl);
          }
        }
      }
    }
  });
  // #65 Paint Bucket active regions hatching + dissolved internal walls preview
  // #198 Modeless Quick Draw auto-highlights enclosed regions as soon as any loop closes
  if (sk.selectedRegionIds?.length || quickDrawActive) {
    const allShapes = getSketchShapes(sk);
    const regions = collectSketchRegions(allShapes);
    const hasExplicit = Boolean(sk.selectedRegionIds?.length);
    const activeSet = hasExplicit ? new Set(sk.selectedRegionIds) : null;
    const ptInRing = (pt: readonly [number, number], ring: readonly (readonly [number, number])[]): boolean => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i]![0], yi = ring[i]![1];
        const xj = ring[j]![0], yj = ring[j]![1];
        if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / ((yj - yi) || 1e-12) + xi) {
          inside = !inside;
        }
      }
      return inside;
    };
    const distToRing = (pt: readonly [number, number], ring: readonly (readonly [number, number])[]): number => {
      let best = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
        const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / l2)) : 0;
        const d = Math.hypot(pt[0] - (a[0] + dx * t), pt[1] - (a[1] + dy * t));
        if (d < best) best = d;
      }
      return best;
    };
    for (const region of regions) {
      if (activeSet && !activeSet.has(region.id)) continue;
      const pts = region.ring.map(q => {
        const pt = P(q[0], q[1]);
        return pt[0] + "," + pt[1];
      }).join(" ");
      // For annular regions enclosing smaller nested regions (holes), place the area label inside the
      // actual filled band rather than at the hole center so concentric labels never overlap (#1576).
      const nestedHoles = regions.filter(other => other !== region && other.area < region.area && ptInRing(other.centroid, region.ring));
      let labelWorld: readonly [number, number] = region.centroid;
      if (nestedHoles.some(h => ptInRing(region.centroid, h.ring)) || !ptInRing(region.centroid, region.ring)) {
        let bestPt: readonly [number, number] = region.centroid;
        let bestClearance = -1;
        const ringLen = region.ring.length;
        const step = Math.max(1, Math.floor(ringLen / 24));
        for (let i = 0; i < ringLen; i += step) {
          const v = region.ring[i]!;
          for (const alpha of [0.18, 0.35, 0.52, 0.7, 0.85]) {
            const cand: [number, number] = [
              region.centroid[0] + (v[0] - region.centroid[0]) * alpha,
              region.centroid[1] + (v[1] - region.centroid[1]) * alpha,
            ];
            if (!ptInRing(cand, region.ring)) continue;
            if (nestedHoles.some(h => ptInRing(cand, h.ring))) continue;
            let clearance = distToRing(cand, region.ring);
            for (const h of nestedHoles) {
              const hd = distToRing(cand, h.ring);
              if (hd < clearance) clearance = hd;
            }
            if (clearance > bestClearance) {
              bestClearance = clearance;
              bestPt = cand;
            }
          }
        }
        if (bestClearance > 0) labelWorld = bestPt;
      }
      const c = P(labelWorld[0], labelWorld[1]);
      items.push(
        <g
          key={(hasExplicit ? "vn-region-" : "qd-region-") + region.id}
          data-sketch-region-fill={region.id}
          data-quick-draw-region-highlight={!hasExplicit && quickDrawActive ? region.id : undefined}
          pointerEvents="none"
        >
          <polygon
            points={pts}
            fill={hasExplicit ? "rgba(59, 130, 246, 0.18)" : "rgba(59, 130, 246, 0.22)"}
            stroke={hasExplicit ? "rgba(59, 130, 246, 0.75)" : "#7db4ff"}
            strokeWidth={hasExplicit ? 1.5 : 1.75}
          />
          <text x={c[0]} y={c[1] + 4} textAnchor="middle" className="dim-text">{region.area < 1 ? Math.round(region.area * 1000) / 1000 : region.area < 10 ? Math.round(region.area * 100) / 100 : Math.round(region.area)} mm²</text>
        </g>,
      );
    }
    if (hasExplicit && sk.selectedRegionIds) {
      const walls = computeDissolvedSharedWalls(regions, sk.selectedRegionIds);
      walls.forEach(([a, b], wi) => {
        const pa = P(a[0], a[1]);
        const pb = P(b[0], b[1]);
        items.push(
          <line
            key={"vn-dissolved-" + wi}
            data-dissolved-wall={String(wi)}
            x1={pa[0]}
            y1={pa[1]}
            x2={pb[0]}
            y2={pb[1]}
            stroke="rgba(59, 130, 246, 0.55)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            pointerEvents="none"
          />,
        );
      });
    }
  }
  // #65 Per-vertex Inner circular corner-radius handles
  if (picking && shape?.kind === "polygon" && shape.closed && sk.picked?.length) {
    const pickedVerts = sk.picked.filter(pk => pk.kind === "point" && !pk.done).map(pk => pk.i);
    if (pickedVerts.length > 0) {
      const handles = computeVertexCornerHandles(shape, pickedVerts);
      for (const hd of handles) {
        const hp = P(hd.handlePosition[0], hd.handlePosition[1]);
        items.push(
          <circle
            key={"vn-corner-" + hd.vertexIndex}
            data-vertex-corner-handle={String(hd.vertexIndex)}
            cx={hp[0]}
            cy={hp[1]}
            r={4.5}
            fill="rgba(59, 130, 246, 0.2)"
            stroke="#3b82f6"
            strokeWidth={1.5}
            pointerEvents="none"
          />,
        );
      }
    }
  }
  // B1: the band's derived outline (solid, no handles), then the shapes the Band tool has picked and the one under the pointer.
  if (sk.band) {
    if (!bandCache.current || bandCache.current.done !== sk.done || bandCache.current.shape !== sk.shape || bandCache.current.band !== sk.band) bandCache.current = { done: sk.done, shape: sk.shape, band: sk.band, res: liveBand(sk) };
    const lb = bandCache.current.res;
    if (lb && !('error' in lb)) {
      const path = (loop: Parameters<typeof sampleLoop>[0]) => 'M' + sampleLoop(loop).map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join('L') + 'Z';
      items.push(<path key="band" d={path(lb.outer) + (lb.hole ? path(lb.hole) : '')} className="sk-band" />);
    }
  }
  if (banding) {
    const outline = (d: SketchShape) => d.kind === 'bezier' || (d.kind === 'polygon' && !d.closed)
      || (d.kind === 'equation-curve' && !(wellFormedEquationCurve(d) && (() => { const r = evaluateEquationCurveShape(d, parameters); return r.ok && r.result.closedProfile; })()))
      ? '' : shapeOutline(d, parameters).map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join(' ');
    const all = bandShapes(sk), hover = draft.bandHover;
    all.forEach((d, i) => { const on = !!d.ids?.[0] && !!sk.bandPicks?.includes(d.ids[0]), pts = on || i === hover ? outline(d) : ''; if (pts) items.push(<polygon key={'bp' + i} points={pts} className={on ? 'sk-band-pick' : 'sk-band-hover'} />); });
  }
  const stabilityStroke =
    stabilityTone === 'over-constrained'
      ? '#f87171'
      : stabilityTone === 'fully-defined'
        ? '#f8fafc'
        : stabilityTone === 'under-defined'
          ? '#60a5fa'
          : undefined;
  const stabilityStyle = stabilityStroke ? { stroke: stabilityStroke } : undefined;
  const s = activeOverlayShape;
  if (s?.kind === 'rectangle') {
    const [x0, x1] = [Math.min(s.a[0], s.b[0]), Math.max(s.a[0], s.b[0])], [y0, y1] = [Math.min(s.a[1], s.b[1]), Math.max(s.a[1], s.b[1])];
    const pts = [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
    items.push(<polygon key="r" points={pts.map(p => p[0] + ',' + p[1]).join(' ')} className={'sk-shape' + (s.construction ? ' construction' : '')} data-sketch-stability={s.construction ? undefined : stabilityTone} {...projectedCurveAttrs} style={projectedCurveStyle ?? (s.construction ? undefined : stabilityStyle)} />);
    if (!directSelectMode) {
      pts.forEach((p, i) => items.push(<circle key={'rp' + i} cx={p[0]} cy={p[1]} r={3} className="sk-point" />));
      if (x1 > x0 && y1 > y0) { glyph([x0, y0], [x1, y0], 'b'); glyph([x1, y0], [x1, y1], 'r'); }
    }
    const rectCentroid: [number, number] = [
      (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4,
      (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4,
    ];
    const widthOffset = lengthLabelLayout.keyOffset?.('width') ?? 24;
    const heightOffset = lengthLabelLayout.keyOffset?.('height') ?? 28;
    const widthSpan = computeLinearSpanGeometry(pts[0], pts[1], rectCentroid, widthOffset);
    const heightSpan = computeLinearSpanGeometry(pts[1], pts[2], rectCentroid, heightOffset);
    const widthAt: [number, number] = [widthSpan.pillAt[0], widthSpan.pillAt[1]];
    const heightAt: [number, number] = [heightSpan.pillAt[0], heightSpan.pillAt[1]];
    const hasRectW = Boolean(s.expressions?.width ?? s.dimHints?.width) || lengthLabelLayout.keyOffset?.('width') !== undefined;
    const hasRectH = Boolean(s.expressions?.height ?? s.dimHints?.height) || lengthLabelLayout.keyOffset?.('height') !== undefined;
    const showRectW = shouldShowSketchDimensionChip(hasRectW, isDimensionTool, sk.editDim === 'width');
    const showRectH = shouldShowSketchDimensionChip(hasRectH, isDimensionTool, sk.editDim === 'height');
    if (showRectW && (sk.tool === 'dimension' || sk.editDim === 'width')) {
      items.push(
        <line key="rect-wx1" data-dim-extension="width" x1={widthSpan.ext1[0][0]} y1={widthSpan.ext1[0][1]} x2={widthSpan.ext1[1][0]} y2={widthSpan.ext1[1][1]} className="dim-ext" />,
        <line key="rect-wx2" data-dim-extension="width" x1={widthSpan.ext2[0][0]} y1={widthSpan.ext2[0][1]} x2={widthSpan.ext2[1][0]} y2={widthSpan.ext2[1][1]} className="dim-ext" />,
        <line key="rect-wl" data-dim-line="width" x1={widthSpan.line[0][0]} y1={widthSpan.line[0][1]} x2={widthSpan.line[1][0]} y2={widthSpan.line[1][1]} className="dim-line" />,
        <path key="rect-wa1" data-dim-span-arrow="width" d={widthSpan.arrow1Path} className="dim-arrow" />,
        <path key="rect-wa2" data-dim-span-arrow="width" d={widthSpan.arrow2Path} className="dim-arrow" />,
      );
    }
    if (showRectH && (sk.tool === 'dimension' || sk.editDim === 'height')) {
      items.push(
        <line key="rect-hx1" data-dim-extension="height" x1={heightSpan.ext1[0][0]} y1={heightSpan.ext1[0][1]} x2={heightSpan.ext1[1][0]} y2={heightSpan.ext1[1][1]} className="dim-ext" />,
        <line key="rect-hx2" data-dim-extension="height" x1={heightSpan.ext2[0][0]} y1={heightSpan.ext2[0][1]} x2={heightSpan.ext2[1][0]} y2={heightSpan.ext2[1][1]} className="dim-ext" />,
        <line key="rect-hl" data-dim-line="height" x1={heightSpan.line[0][0]} y1={heightSpan.line[0][1]} x2={heightSpan.line[1][0]} y2={heightSpan.line[1][1]} className="dim-line" />,
        <path key="rect-ha1" data-dim-span-arrow="height" d={heightSpan.arrow1Path} className="dim-arrow" />,
        <path key="rect-ha2" data-dim-span-arrow="height" d={heightSpan.arrow2Path} className="dim-arrow" />,
      );
    }
    if (showRectW && sk.editDim !== 'width') items.push(label(widthAt[0], widthAt[1], fmtLen(x1 - x0), 'width', true, s, { normal: [widthSpan.outward[0], widthSpan.outward[1]], defaultOffsetPx: 24 }));
    if (showRectH && sk.editDim !== 'height') items.push(label(heightAt[0], heightAt[1], fmtLen(y1 - y0), 'height', true, s, { normal: [heightSpan.outward[0], heightSpan.outward[1]], defaultOffsetPx: 28 }));
    if (sk.shape === s && (sk.editDim === 'width' || sk.editDim === 'height') && dimensionArea) {
      const dimKey = sk.editDim;
      const isWidth = dimKey === 'width';
      const initialExpr = s.expressions?.[dimKey] ?? s.dimHints?.[dimKey] ?? null;
      const rawTrim = initialExpr?.trim() ?? '';
      const boundParameter = rawTrim && PARAMETER_NAME.test(rawTrim) && !isReservedParameterIdentifier(rawTrim) ? rawTrim : null;
      editor = <InlineSketchDimension key={dimKey} at={isWidth ? widthAt : heightAt} area={dimensionArea}
        label={isWidth ? 'Rectangle width' : 'Rectangle height'} value={isWidth ? (x1 - x0) : (y1 - y0)} driving arc={false}
        sourceId={'sk-dim:' + dimKey} doc={doc} extraParameters={extraParameters} extraExpressions={extraExpressions}
        initialExpr={initialExpr} boundParameter={boundParameter}
        onConfirm={(value, meta) => dimensions.onDimCommit?.(dimKey, value, s, meta)}
        onClose={() => dimensions.onDimEdit?.(null)}
        onTabNext={() => dimensions.onDimEdit?.(isWidth ? 'height' : 'width')} />;
    }
  } else if (s?.kind === 'circle') {
    const points = projectSketchCircle(s, P).map(point => point.join(',')).join(' ');
    items.push(<polygon key="c" points={points} className={'sk-shape' + (s.construction ? ' construction' : '')} {...projectedCurveAttrs} style={projectedCurveStyle} />);
    if (sk.tool === 'dimension' && draft.hover?.kind === 'active-circle' && draft.hover.outline === s) {
      items.push(<polygon key="active-circle-hover" points={points} className="sk-pick-edge hover" />);
    }
    const cc = P(s.c[0], s.c[1]);
    const e = P(s.c[0] + s.r, s.c[1]);
    const diamOffset = lengthLabelLayout.keyOffset?.('diameter');
    const diamLeader = diamOffset !== undefined ? computeArcRadialLeader(cc, P(s.c[0] + s.r * Math.SQRT1_2, s.c[1] + s.r * Math.SQRT1_2), diamOffset) : null;
    const at: [number, number] = diamLeader ? [diamLeader.pillAt[0], diamLeader.pillAt[1]] : [(cc[0] + e[0]) / 2, (cc[1] + e[1]) / 2 - 16];
    const hasDiamExpr = Boolean(s.expressions?.diameter ?? s.dimHints?.diameter ?? s.expressions?.radius ?? s.dimHints?.radius) || diamOffset !== undefined;
    if (!directSelectMode) {
      items.push(<circle key="cc" cx={cc[0]} cy={cc[1]} r={3} className="sk-point" />,
        <line key="rl" x1={cc[0]} y1={cc[1]} x2={e[0]} y2={e[1]} className="sk-guide" />);
    }
    if (diamLeader) {
      items.push(
        <line key="cd-l" data-dim-arc-leader="diameter" x1={diamLeader.center[0]} y1={diamLeader.center[1]} x2={diamLeader.leaderEnd[0]} y2={diamLeader.leaderEnd[1]} className="dim-line" />,
        <path key="cd-a" data-dim-arc-arrow="diameter" d={diamLeader.arrowPath} className="dim-arrow" />,
      );
    }
    if (shouldShowSketchDimensionChip(hasDiamExpr, isDimensionTool, sk.editDim === 'diameter') && sk.editDim !== 'diameter') {
      const dragNormal: [number, number] = diamLeader ? [diamLeader.dir[0], diamLeader.dir[1]] : [0, -1];
      items.push(label(...at, 'Ø' + Math.round(s.r * 2e4) / 1e4, 'diameter', true, s, { normal: dragNormal, defaultOffsetPx: 26 }));
    }
    if (sk.shape === s && sk.editDim === 'diameter' && dimensionArea) {
      const initialExpr = s.expressions?.diameter ?? s.dimHints?.diameter ?? (s.expressions?.radius ? `(${s.expressions.radius}) * 2` : s.dimHints?.radius ? `(${s.dimHints.radius}) * 2` : null);
      const rawTrim = initialExpr?.trim() ?? '';
      const boundParameter = rawTrim && PARAMETER_NAME.test(rawTrim) && !isReservedParameterIdentifier(rawTrim) ? rawTrim : null;
      editor = <InlineSketchDimension key="diameter" at={at} area={dimensionArea} label="Diameter of circle 1" value={2 * s.r} driving arc={false}
        sourceId="sk-dim:diameter" doc={doc} extraParameters={extraParameters} extraExpressions={extraExpressions}
        initialExpr={initialExpr} boundParameter={boundParameter}
        onConfirm={(value, meta) => dimensions.onDimCommit?.('diameter', value, s, meta)} onClose={() => dimensions.onDimEdit?.(null)} />;
    }
  } else if (s?.kind === 'slot') {
    const ring = s.r > 0 ? sampleSlot(s.a, s.b, s.r).map(p => P(p[0], p[1])) : [P(s.a[0], s.a[1]), P(s.b[0], s.b[1])];
    items.push(s.r > 0 ? <polygon key="sl" points={ring.map(p => p[0] + ',' + p[1]).join(' ')} className={'sk-shape' + (s.construction ? ' construction' : '')} />
      : <polyline key="sl" points={ring.map(p => p[0] + ',' + p[1]).join(' ')} className="sk-shape open" />);
    const a = P(s.a[0], s.a[1]), b = P(s.b[0], s.b[1]);
    const slotLen = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const slotMid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const slotLenOffset = lengthLabelLayout.keyOffset?.('slot-length') ?? 22;
    const slotLenSpan = computeLinearSpanGeometry(a, b, [slotMid[0], slotMid[1] + 40], slotLenOffset);
    const slotLenAt: [number, number] = [slotLenSpan.pillAt[0], slotLenSpan.pillAt[1]];
    const slotEdge = P(s.b[0], s.b[1] + s.r);
    const slotWidthOffset = lengthLabelLayout.keyOffset?.('slot-width') ?? 34;
    const slotWidthAt: [number, number] = [slotEdge[0] + slotWidthOffset, slotEdge[1]];
    const hasSlotLenExpr = Boolean(s.expressions?.length ?? s.dimHints?.length) || lengthLabelLayout.keyOffset?.('slot-length') !== undefined;
    const hasSlotWidthExpr = Boolean(s.expressions?.width ?? s.dimHints?.width) || lengthLabelLayout.keyOffset?.('slot-width') !== undefined;
    if (!directSelectMode) {
      items.push(<line key="slc" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="sk-guide" />,
        <circle key="sa" cx={a[0]} cy={a[1]} r={3} className="sk-point" />, <circle key="sb" cx={b[0]} cy={b[1]} r={3} className="sk-point" />);
    }
    if (slotLen > 0 && shouldShowSketchDimensionChip(hasSlotLenExpr, isDimensionTool, sk.editDim === 'slot-length')) {
      if (sk.tool === 'dimension' || sk.editDim === 'slot-length') {
        items.push(
          <line key="slot-lx1" data-dim-extension="slot-length" x1={slotLenSpan.ext1[0][0]} y1={slotLenSpan.ext1[0][1]} x2={slotLenSpan.ext1[1][0]} y2={slotLenSpan.ext1[1][1]} className="dim-ext" />,
          <line key="slot-lx2" data-dim-extension="slot-length" x1={slotLenSpan.ext2[0][0]} y1={slotLenSpan.ext2[0][1]} x2={slotLenSpan.ext2[1][0]} y2={slotLenSpan.ext2[1][1]} className="dim-ext" />,
          <line key="slot-ll" data-dim-line="slot-length" x1={slotLenSpan.line[0][0]} y1={slotLenSpan.line[0][1]} x2={slotLenSpan.line[1][0]} y2={slotLenSpan.line[1][1]} className="dim-line" />,
          <path key="slot-la1" data-dim-span-arrow="slot-length" d={slotLenSpan.arrow1Path} className="dim-arrow" />,
          <path key="slot-la2" data-dim-span-arrow="slot-length" d={slotLenSpan.arrow2Path} className="dim-arrow" />,
        );
      }
      if (sk.editDim !== 'slot-length') items.push(label(slotLenAt[0], slotLenAt[1], fmtLen(slotLen), 'slot-length', true, s, { normal: [slotLenSpan.outward[0], slotLenSpan.outward[1]], defaultOffsetPx: 22 }));
    }
    if (s.r > 0 && shouldShowSketchDimensionChip(hasSlotWidthExpr, isDimensionTool, sk.editDim === 'slot-width')) {
      if (sk.editDim !== 'slot-width') items.push(label(slotWidthAt[0], slotWidthAt[1], 'W ' + fmtLen(s.r * 2), 'slot-width', true, s, { normal: [1, 0], defaultOffsetPx: 34 }));
    }
    if (sk.shape === s && (sk.editDim === 'slot-length' || sk.editDim === 'slot-width') && dimensionArea) {
      const dimKey = sk.editDim;
      const isLen = dimKey === 'slot-length';
      const exprKey = isLen ? 'length' : 'width';
      const initialExpr = s.expressions?.[exprKey] ?? s.dimHints?.[exprKey] ?? null;
      const rawTrim = initialExpr?.trim() ?? '';
      const boundParameter = rawTrim && PARAMETER_NAME.test(rawTrim) && !isReservedParameterIdentifier(rawTrim) ? rawTrim : null;
      editor = <InlineSketchDimension key={dimKey} at={isLen ? slotLenAt : slotWidthAt} area={dimensionArea}
        label={studioT(loadStudioLocale(), isLen ? 'sketch.slot.centerLength' : 'sketch.slot.width')} value={isLen ? slotLen : s.r * 2} driving arc={false}
        sourceId={'sk-dim:' + dimKey} doc={doc} extraParameters={extraParameters} extraExpressions={extraExpressions}
        initialExpr={initialExpr} boundParameter={boundParameter}
        onConfirm={(value, meta) => dimensions.onDimCommit?.(dimKey, value, s, meta)}
        onClose={() => dimensions.onDimEdit?.(null)}
        onTabNext={() => dimensions.onDimEdit?.(isLen ? 'slot-width' : 'slot-length')} />;
    }
  } else if (s?.kind === 'bezier') {
    items.push(...bezierMarks('bz', s.poles, P, false, cam.ortho));
  } else if (s?.kind === 'equation-curve') {
    const ev = wellFormedEquationCurve(s) ? evaluateEquationCurveShape(s, parameters) : null;
    const samplePts = shapeOutline(s, parameters);
    const pts = samplePts.map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join(' ');
    const cls = 'sk-shape' + (s.construction ? ' construction' : '');
    if (pts) {
      if (ev?.ok && ev.result.closedProfile) items.push(<polygon key="eq" points={pts} className={cls} />);
      else items.push(<polyline key="eq" points={pts} className={cls + ' open'} />);
      if (ev?.ok) {
        const a = P(ev.result.start[0], ev.result.start[1]), b = P(ev.result.end[0], ev.result.end[1]);
        items.push(<circle key="eq-s" cx={a[0]} cy={a[1]} r={3.5} className="sk-point" />);
        if (!ev.result.closedProfile) items.push(<circle key="eq-e" cx={b[0]} cy={b[1]} r={3.5} className="sk-end" />);
        const midSample = ev.result.sampledPoints[Math.floor(ev.result.sampledPoints.length / 2)];
        if (midSample) {
          const m = P(midSample[0], midSample[1]);
          items.push(label(m[0], m[1] - 18, s.mode === 'parametric' ? 'f(t)' : 'y=f(x)', 'live-eq'));
        }
      }
    }
  } else if (s?.kind === 'text') {
    items.push(...renderTextShape('active-txt', s, 'sk-shape' + (s.construction ? ' construction' : ''), true));
  } else if (s?.kind === 'polygon') {
    const pts = s.points.map(p => P(p[0], p[1])); const cur = draft.cursor;
    const scale = orthographicSketchScale(cam, w, h);
    const paths = Array.from({ length: s.closed ? s.points.length : Math.max(0, s.points.length - 1) }, (_, i) => projectSketchEdge(s, i, P, scale));
    const ring = paths.flatMap(path => path.slice(0, -1));
    const last = pts.at(-1);
    if (!s.closed && last) ring.push([last[0], last[1]]);
    const drawCursorRubberband = !s.closed && !s.pending && (sk.tool === 'polygon' || sk.tool === 'arc');
    const line = drawCursorRubberband && cur ? [...ring, P(cur[0], cur[1])] : ring;
    const shapeClass = 'sk-shape' + (s.construction ? ' construction' : '') + (cornerPreview?.shape ? ' sk-corner-source' : '');
    const polyStyle = projectedCurveStyle ?? (s.construction ? undefined : stabilityStyle);
    items.push(s.closed ? <polygon key="pg" points={line.map(p => p[0] + ',' + p[1]).join(' ')} className={shapeClass} data-sketch-stability={s.construction ? undefined : stabilityTone} {...projectedCurveAttrs} style={polyStyle} />
      : <polyline key="pl" points={line.map(p => p[0] + ',' + p[1]).join(' ')} className={shapeClass + ' open'} data-sketch-stability={s.construction ? undefined : stabilityTone} {...projectedCurveAttrs} style={polyStyle} />);
    if (constraintComparison) {
      const comparison = constraintComparison.points.map(([u, v]) => P(u, v));
      items.push(<polygon key="constraint-comparison" className="sk-constraint-comparison" aria-hidden="true"
        points={comparison.map(p => `${p[0]},${p[1]}`).join(' ')} />);
    }
    if (cornerPreview?.shape) {
      const shape = cornerPreview.shape;
      const candidate = shape.points.flatMap((_, i) => projectSketchEdge(shape, i, P, scale).slice(0, -1));
      items.push(<polygon key="corner-preview" className="sk-corner-preview" aria-hidden="true"
        points={candidate.map(p => `${p[0]},${p[1]}`).join(' ')} />);
    }
    for (const i of cornerPreview?.corners ?? []) {
      const p = pts[i];
      if (p) items.push(<circle key={`corner-target-${i}`} cx={p[0]} cy={p[1]} r={6.5}
        className="sk-pick-point sk-corner-target" data-corner-index={i} aria-hidden="true" pointerEvents="none" />);
    }
    const underIndex = items.length;
    const ell = isSettled(s) && !!s.ellipse && ellipseMatches(s); // (An ellipse's 96 tiny arcs get no radius labels or centre dots; its centre and axis ends are marked instead.)
    const dense = !ell && isDenseSketchOutline(s.points.length);
    const smoothCurveInfo = !ell && !dense ? classifySmoothPolygonCurveVertices(s) : null;
    if (ell) [s.ellipse!.center, ...[0, 1, 2, 3].map(k => s.points[k * s.points.length / 4])].forEach((q, i) => { const p = P(q[0], q[1]); items.push(<circle key={'ep' + i} cx={p[0]} cy={p[1]} r={3.5} className="sk-point" />); });
    else if (!dense && !directSelectMode) pts.forEach((p, i) => {
      if (smoothCurveInfo?.interiorVertices.has(i)) return;
      items.push(<circle key={'p' + i} cx={p[0]} cy={p[1]} r={3.5} className="sk-point" />);
    });
    const csp = closedSplineOf(s); // (D353: handles only on a closed spline, whose radius chips are hidden so they do not cover them)
    if (csp) items.push(...splineHandleMarks(csp, P));
    if (!dense && !directSelectMode) (s.tangents ?? []).forEach(j => {
      if (smoothCurveInfo?.interiorVertices.has(j)) return;
      const p = pts[j];
      if (p) items.push(<g key={'tg' + j}><rect x={p[0] + 6} y={p[1] - 22} width={16} height={15} rx={3} className="cons-chip" /><text x={p[0] + 14} y={p[1] - 11} textAnchor="middle" className="cons-text">T</text></g>);
    });
    const hoveredEdgeIdx = draft.hover && 'kind' in draft.hover && draft.hover.kind === 'edge' && !draft.hover.done ? draft.hover.i : -1;
    const normalizedEditDim = sk.editDim ? normalizePolygonDimKey(s, sk.editDim) : null;
    const n = s.points.length;
    const polyCentroid: [number, number] = n > 0
      ? [pts.reduce((acc, p) => acc + p[0], 0) / n, pts.reduce((acc, p) => acc + p[1], 0) / n]
      : [0, 0];
    for (let i = 0; i < (s.closed ? n : n - 1); i++) {
      const a = s.points[i], b = s.points[(i + 1) % n], bulge = s.bulges?.[i] ?? 0;
      const pa = pts[i], pb = pts[(i + 1) % n];
      const segPx = pa && pb ? Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) : 0;
      const isCurveSubEdge = Boolean(smoothCurveInfo?.curveArcEdges.has(i));
      if (bulge) {
        if (isCurveSubEdge) continue;
        const arc = arcOf(a, b, bulge), t = arc.start + arc.sweep / 2, m = P(arc.center[0] + arc.radius * Math.cos(t), arc.center[1] + arc.radius * Math.sin(t));
        const cc = P(arc.center[0], arc.center[1]); if (!ell && !dense && !directSelectMode) items.push(<circle key={'ac' + i} cx={cc[0]} cy={cc[1]} r={2} className="sk-point" />);
        // Live 3-point arc radius & true 0°..360° sweep angle pill while bending the 3rd point (including >180° major arcs, #1332).
        const isPendingArc = Boolean(s.pending) && i === (s.closed ? n - 1 : n - 2);
        if (isPendingArc && Number.isFinite(arc.radius) && Math.abs(arc.sweep) > 1e-3) {
          const sweepDeg = Math.round((Math.abs(arc.sweep) * 1800) / Math.PI) / 10;
          const arcText = `R${fmtLen(arc.radius)} · ${sweepDeg}°`;
          const wChip = Math.max(86, arcText.length * 7.2 + 12);
          items.push(
            <g key={'dlive-arc3-' + i} className="dim live" data-dim="live-arc-3pt" data-sketch-live-dim="arc">
              <rect x={m[0] - wChip / 2} y={m[1] - 28} width={wChip} height={22} rx={4} className="dim-chip" />
              <text x={m[0]} y={m[1] - 13} textAnchor="middle" className="dim-text">{arcText}</text>
            </g>,
          );
        }
        const radKey = 'rad' + i;
        const isEditingRad = normalizedEditDim === radKey;
        const forceRad = hoveredEdgeIdx === i || isEditingRad;
        const hasExplicitRad = s.radii?.[i] !== undefined;
        if ((s.closed || n >= 2) && !s.pending && !csp && !ell && !dense && !driving.has(radKey) && shouldShowSketchDimensionChip(hasExplicitRad, isDimensionTool, isEditingRad)) {
          const leader = computeArcRadialLeader(cc, m, 30);
          referenceAnchors.set(radKey, [leader.pillAt[0], leader.pillAt[1]]);
          const radBox = labelBox(leader.pillAt[0], leader.pillAt[1]);
          if (isEditingRad) {
            // Leader & arrowhead are rendered by SketchMarks alongside InlineSketchDimension; hide static pill to prevent overlap (#299).
            labelCuller.reserve(radBox);
          } else if (labelCuller.tryPlace(radBox, segPx, forceRad)) {
            items.push(
              <line key={'arl' + i} data-dim-arc-leader={radKey} x1={leader.center[0]} y1={leader.center[1]} x2={leader.leaderEnd[0]} y2={leader.leaderEnd[1]} className="dim-line" />,
              <path key={'ara' + i} data-dim-arc-arrow={radKey} d={leader.arrowPath} className="dim-arrow" />,
              label(leader.pillAt[0], leader.pillAt[1], 'R' + fmtLen(arc.radius), radKey, true, s),
            );
          }
        }
        if (!dense && (s.equalRadii ?? []).some(p => p.includes(i))) items.push(<g key={'eq' + i}><rect x={m[0] + 30} y={m[1] - 26} width={16} height={15} rx={3} className="cons-chip" /><text x={m[0] + 38} y={m[1] - 15} textAnchor="middle" className="cons-text">=</text></g>);
        if (!dense && (s.concentric ?? []).some(p => p.includes(i))) items.push(<circle key={'oc' + i} cx={cc[0]} cy={cc[1]} r={6} className="sk-guide" fill="none" />);
        continue;
      }
      if (!dense && !isCurveSubEdge && !directSelectMode) glyph(a, b, 'p' + i, i);
      const lenKey = 'len' + i;
      const isEditingLen = normalizedEditDim === lenKey;
      const forceLen = hoveredEdgeIdx === i || isEditingLen;
      const hasExplicitLen = s.lengths?.[i] !== undefined;
      if ((s.closed || n >= 2) && !s.pending && !dense && !isCurveSubEdge && !driving.has(lenKey) && shouldShowSketchDimensionChip(hasExplicitLen, isDimensionTool, isEditingLen)) {
        if (isEditingLen) {
          // Static pill hidden while InlineSketchDimension + SketchMarks witness/arrows are active (#299).
          continue;
        }
        if (sk.tool === 'dimension' && pa && pb && (segPx >= 28 || forceLen)) {
          const span = computeLinearSpanGeometry(pa, pb, polyCentroid, 26);
          const spanBox = labelBox(span.pillAt[0], span.pillAt[1]);
          if (labelCuller.tryPlace(spanBox, segPx, forceLen)) {
            referenceAnchors.set(lenKey, [span.pillAt[0], span.pillAt[1]]);
            items.push(
              <line key={'slx1-' + i} data-dim-extension={lenKey} x1={span.ext1[0][0]} y1={span.ext1[0][1]} x2={span.ext1[1][0]} y2={span.ext1[1][1]} className="dim-ext" />,
              <line key={'slx2-' + i} data-dim-extension={lenKey} x1={span.ext2[0][0]} y1={span.ext2[0][1]} x2={span.ext2[1][0]} y2={span.ext2[1][1]} className="dim-ext" />,
              <line key={'sll-' + i} data-dim-line={lenKey} x1={span.line[0][0]} y1={span.line[0][1]} x2={span.line[1][0]} y2={span.line[1][1]} className="dim-line" />,
              <path key={'sla1-' + i} data-dim-span-arrow={lenKey} d={span.arrow1Path} className="dim-arrow" />,
              <path key={'sla2-' + i} data-dim-span-arrow={lenKey} d={span.arrow2Path} className="dim-arrow" />,
              label(span.pillAt[0], span.pillAt[1], fmtLen(Math.hypot(b[0] - a[0], b[1] - a[1])), lenKey, true, s),
            );
          }
        } else {
          const m = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
          const chipNode = lengthLabel(m[0], m[1], fmtLen(Math.hypot(b[0] - a[0], b[1] - a[1])), lenKey, pts, s, segPx, forceLen);
          if (chipNode) items.push(chipNode);
        }
      }
    }
    if (drawCursorRubberband && cur && n) {
      const last = s.points[n - 1];
      if (!draft.precision?.hasTypingOrLock && (cur[0] === last[0] || cur[1] === last[1])) glyph(last, cur, 'live');
      const dx = cur[0] - last[0];
      const dy = cur[1] - last[1];
      const len = Math.hypot(dx, dy);
      const angleDeg = len > 1e-9 ? Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10 : 0;
      const m = P((cur[0] + last[0]) / 2, (cur[1] + last[1]) / 2);
      if (len > 0) {
        const text = `${fmtLen(len)} mm · ${angleDeg}°`;
        const wChip = Math.max(88, text.length * 7.2 + 12);
        const pLast = P(last[0], last[1]);
        const pCur = P(cur[0], cur[1]);
        const screenLen = Math.hypot(pCur[0] - pLast[0], pCur[1] - pLast[1]);
        // Push the live dimension chip clear of the orange endpoint handle when segment is short (#1834).
        const yOffset = screenLen < 96 ? 24 : 12;
        const box = { x: m[0] - wChip / 2, y: m[1] + yOffset, width: wChip, height: 22 };
        items.push(
          <g key="dlive-len-angle" className="dim live" data-dim="live-len-angle" data-sketch-live-dim="line">
            <rect {...box} rx={4} className="dim-chip" />
            <text x={m[0]} y={m[1] + yOffset + 15} textAnchor="middle" className="dim-text">{text}</text>
          </g>,
        );
      }
    }
    const openInlineDimEditable = !s.closed && !s.pending && n >= 2 && Boolean(sk.editDim);
    if (isSettled(s) || openInlineDimEditable) {
      const marks = sketchMarks({ shape: s, view: { width: w, height: h }, dimensionArea, outlineLabels, referenceAnchors, rail, done: sk.done,
        project: P, outlinePath: index => paths[index], picked: sk.picked ?? [], inspected,
        hover: picking && draft.hover?.kind !== 'parked-outline-point' && draft.hover?.kind !== 'parked-shape' && draft.hover?.kind !== 'active-circle' ? draft.hover ?? null : null,
        editDim: sk.editDim, lengthLabelLayout, canDragLengthLabels: picking,
        doc, extraParameters, extraExpressions,
        onDimClick: dimensions.onDimClick, onDimEdit: dimensions.onDimEdit, onDimCommit: dimensions.onDimCommit, onRemoveConstraint: dimensions.onRemoveConstraint });
      items.splice(underIndex, 0, ...marks.under);
      items.push(...marks.svg);
      editor = marks.html;
    } else if (picking && sk.picked?.length) {
      const openPickedUnder: typeof items = [];
      sk.picked.forEach((p, idx) => {
        if (p.kind === 'point') {
          const q = pts[p.i];
          if (q) openPickedUnder.push(<circle key={`op-pt-${idx}`} data-sketch-entity={`point:${p.i}`} cx={q[0]} cy={q[1]} r={7} className="sk-pick-point" />);
        } else if (p.kind === 'edge' && paths[p.i]) {
          openPickedUnder.push(<polyline key={`op-ed-${idx}`} data-sketch-entity={`edge:${p.i}`} points={paths[p.i].map(q => q.join(',')).join(' ')} className="sk-pick-edge" />);
        }
      });
      if (openPickedUnder.length) items.splice(underIndex, 0, ...openPickedUnder);
    }
  }
  const hover = draft.hover;
  if (picking && hover?.kind === 'parked-outline-point' && sk.done?.includes(hover.outline)) {
    const [cx, cy] = P(...hover.point);
    items.push(<circle key="parked-outline-point" data-sketch-entity="point:parked" cx={cx} cy={cy} r={7} className="sk-pick-point hover" />);
  }
  if (picking && hover?.kind === 'parked-shape' && hover.anchor) {
    const [cx, cy] = P(...hover.anchor.point);
    items.push(<circle key="parked-shape-anchor" data-sketch-entity="point:parked-shape" cx={cx} cy={cy} r={6.5} className="sk-pick-point hover" />);
  }
  // Cross-Shape Smart Dimension (`D`) anchor highlight (edge segment or center/vertex dot), live CAD witness preview & active inline editor (#2b / #323)
  if (sk.tool === 'dimension' && draft.crossDimAnchor?.point) {
    const anchor = draft.crossDimAnchor;
    if (anchor.kind === 'edge' && anchor.edgeA && anchor.edgeB) {
      const [x1, y1] = P(...anchor.edgeA);
      const [x2, y2] = P(...anchor.edgeB);
      const [mx, my] = P(...anchor.point);
      items.push(
        <g key="cross-dim-anchor" data-cross-dim-anchor="true" data-cross-dim-anchor-kind="edge" pointerEvents="none">
          <line x1={x1} y1={y1} x2={x2} y2={y2} className="sk-pick-edge" />
          <circle cx={mx} cy={my} r={4.5} className="sk-pick-point" />
        </g>,
      );
    } else {
      const [ax, ay] = P(...anchor.point);
      items.push(
        <circle
          key="cross-dim-anchor"
          data-cross-dim-anchor="true"
          data-cross-dim-anchor-kind={anchor.kind}
          cx={ax}
          cy={ay}
          r={6.5}
          className="sk-pick-point"
        />,
      );
    }
  }
  const renderCrossMeasureSpan = (m: CrossShapeMeasure, keyPrefix: string, isPreview: boolean, dimKey?: string) => {
    if (!m.from || !m.to || !m.witnessFrom || !m.witnessTo) return null;
    const pFrom = P(...m.from), pTo = P(...m.to);
    const wFrom = P(...m.witnessFrom), wTo = P(...m.witnessTo);
    const centroid: [number, number] = [(wFrom[0] + wTo[0]) / 2, (wFrom[1] + wTo[1]) / 2];
    const placedOffset = dimKey ? (lengthLabelLayout.keyOffset?.(dimKey) ?? 26) : 26;
    const span = computeLinearSpanGeometry(wFrom, wTo, centroid, placedOffset, [pFrom, pTo]);
    const text = `${m.prefix}${fmtLen(m.value)} mm`;
    const pillW = Math.max(54, text.length * 7.2 + 14);
    items.push(
      <g
        key={keyPrefix}
        data-cross-dim-preview={isPreview ? 'true' : undefined}
        data-cross-dim-active={!isPreview ? 'true' : undefined}
        data-cross-dim-mode={m.mode}
        pointerEvents="none"
      >
        <line data-dim-extension="xdim" x1={span.ext1[0][0]} y1={span.ext1[0][1]} x2={span.ext1[1][0]} y2={span.ext1[1][1]} className="dim-ext" />
        <line data-dim-extension="xdim" x1={span.ext2[0][0]} y1={span.ext2[0][1]} x2={span.ext2[1][0]} y2={span.ext2[1][1]} className="dim-ext" />
        <line data-dim-line="xdim" x1={span.line[0][0]} y1={span.line[0][1]} x2={span.line[1][0]} y2={span.line[1][1]} className="dim-line" />
        <path data-dim-span-arrow="xdim" d={span.arrow1Path} className="dim-arrow" />
        <path data-dim-span-arrow="xdim" d={span.arrow2Path} className="dim-arrow" />
        {isPreview && (
          <>
            <rect x={span.pillAt[0] - pillW / 2} y={span.pillAt[1] - 10} width={pillW} height={20} rx={4} className="dim-chip" />
            <text x={span.pillAt[0]} y={span.pillAt[1] + 4} textAnchor="middle" className="dim-text">{text}</text>
          </>
        )}
      </g>,
    );
    return span;
  };
  if (sk.tool === 'dimension' && draft.crossDimHover && !isCrossShapeDimKey(sk.editDim)) {
    renderCrossMeasureSpan(draft.crossDimHover, 'cross-dim-hover-span', true);
  }
  if (sk.tool === 'dimension' && draft.dimPullOut) {
    const pullPreview = computeSketchPullOutPreview(draft.dimPullOut.target, draft.dimPullOut.cursorWorld, P);
    const pillText = pullPreview.formattedValue;
    const pillW = Math.max(54, Math.ceil(pillText.length * 7.6 + 16));
    if (pullPreview.linearGeometry) {
      const g = pullPreview.linearGeometry;
      items.push(
        <g
          key="dim-pullout-preview"
          data-dim-pullout-preview="true"
          data-dim-pullout-orient={pullPreview.orientation}
          data-dim-pullout-key={pullPreview.resolvedDimKey}
          pointerEvents="none"
        >
          <line x1={g.ext1[0][0]} y1={g.ext1[0][1]} x2={g.ext1[1][0]} y2={g.ext1[1][1]} className="dim-ext" />
          <line x1={g.ext2[0][0]} y1={g.ext2[0][1]} x2={g.ext2[1][0]} y2={g.ext2[1][1]} className="dim-ext" />
          <line x1={g.line[0][0]} y1={g.line[0][1]} x2={g.line[1][0]} y2={g.line[1][1]} className="dim-line" />
          <path d={g.arrow1Path} className="dim-arrow" />
          <path d={g.arrow2Path} className="dim-arrow" />
          <g className="dim driving">
            <rect x={g.pillAt[0] - pillW / 2} y={g.pillAt[1] - 11} width={pillW} height={22} rx={4} className="dim-chip" />
            <text x={g.pillAt[0]} y={g.pillAt[1] + 4} textAnchor="middle" className="dim-text">{pillText}</text>
          </g>
        </g>,
      );
    } else if (pullPreview.radialGeometry) {
      const r = pullPreview.radialGeometry;
      items.push(
        <g
          key="dim-pullout-preview"
          data-dim-pullout-preview="true"
          data-dim-pullout-orient="radial"
          data-dim-pullout-key={pullPreview.resolvedDimKey}
          pointerEvents="none"
        >
          <circle cx={r.center[0]} cy={r.center[1]} r={2.2} className="dim-arrow" />
          <line x1={r.center[0]} y1={r.center[1]} x2={r.leaderEnd[0]} y2={r.leaderEnd[1]} className="dim-line" />
          <path d={r.arrowPath} className="dim-arrow" />
          <g className="dim driving">
            <rect x={r.pillAt[0] - pillW / 2} y={r.pillAt[1] - 11} width={pillW} height={22} rx={4} className="dim-chip" />
            <text x={r.pillAt[0]} y={r.pillAt[1] + 4} textAnchor="middle" className="dim-text">{pillText}</text>
          </g>
        </g>,
      );
    }
  }
  if (isCrossShapeDimKey(sk.editDim) && dimensionArea) {
    const activeCross = resolveCrossShapeMeasureFromKey(sk, sk.editDim);
    if (activeCross) {
      const span = renderCrossMeasureSpan(activeCross, 'cross-dim-active-span', false, sk.editDim);
      const xKey = sk.editDim;
      const candidate = s ?? canonicalShapes[activeCross.movableShapeIndex];
      const dimSource = candidate && (candidate.kind === 'rectangle' || candidate.kind === 'circle' || candidate.kind === 'slot' || candidate.kind === 'polygon')
        ? candidate
        : canonicalShapes.find(
            (sh): sh is Extract<SketchShape, { kind: 'rectangle' | 'circle' | 'slot' | 'polygon' }> =>
              sh.kind === 'rectangle' || sh.kind === 'circle' || sh.kind === 'slot' || sh.kind === 'polygon',
          );
      if (span && dimSource) {
        editor = (
          <InlineSketchDimension
            key={xKey}
            at={span.pillAt}
            area={dimensionArea}
            label={
              activeCross.prefix
                ? studioT(loadStudioLocale(), 'sketch.crossDim.axisDistance', { prefix: activeCross.prefix.trim() })
                : studioT(loadStudioLocale(), 'sketch.crossDim.distance')
            }
            value={Math.round(activeCross.value * 1000) / 1000}
            driving
            arc={false}
            sourceId={'sk-dim:' + xKey}
            doc={doc}
            extraParameters={extraParameters}
            extraExpressions={extraExpressions}
            onConfirm={(v, meta) => dimensions.onDimCommit?.(xKey, v, dimSource, meta)}
            onClose={() => dimensions.onDimEdit?.(null)}
          />
        );
      }
    }
  }
  // The Bézier tool's control points so far, and (from the second) the curve they make with the cursor as the next one.
  if (sk.tool === 'bezier' && bezierPoles.length) {
    const cur = draft.cursor, bp = bezierPoles;
    items.push(...bezierMarks('bzd', cur ? [...bp, cur] : bp, P, false, cam.ortho));
  }
  // The Ellipse tool's draft: the circle of the first axis while its end is chosen, then the ellipse with the pointer as its other semi-axis.
  const ed = sk.tool === 'ellipse' ? ellipse : null, ec = draft.cursor;
  if (ed) {
    const C = P(ed.c[0], ed.c[1]); items.push(<circle key="ed-c" cx={C[0]} cy={C[1]} r={3.5} className="sk-point" />);
    if (!ed.a && ec) {
      const ax = ellipseAxis(ed.c, ec);
      if (ax) {
        const ring = ellipseSamples({ center: ed.c, rx: ax.rx, ry: ax.rx, angle: 0 }).map(q => P(q[0], q[1])), q = P(ec[0], ec[1]);
        items.push(<polygon key="ed-r" points={ring.map(p => p[0] + ',' + p[1]).join(' ')} className="sk-guide" fill="none" />, <line key="ed-l" x1={C[0]} y1={C[1]} x2={q[0]} y2={q[1]} className="sk-guide" />);
        items.push(label((C[0] + q[0]) / 2, (C[1] + q[1]) / 2 - 16, 'Rx ' + fmtLen(ax.rx) + ' · ' + (Math.round(ax.angle * 10) / 10) + '°', 'live-ellipse-rx'));
      }
    } else if (ed.a) {
      const A = P(ed.a[0], ed.a[1]), def = ec ? draftEllipse(ed, ec) : null;
      items.push(<line key="ed-a" x1={C[0]} y1={C[1]} x2={A[0]} y2={A[1]} className="sk-guide" />, <circle key="ed-ap" cx={A[0]} cy={A[1]} r={3.5} className="sk-point" />);
      if (def) {
        const ring = ellipseSamples(def).map(q => P(q[0], q[1])), why = ellipseError(def);
        items.push(<polygon key="ed-e" points={ring.map(p => p[0] + ',' + p[1]).join(' ')} className={why ? 'sk-guide' : 'sk-shape'} fill="none" />);
        const m = P(ec![0], ec![1]); items.push(label(m[0] + 30, m[1] - 14, 'Rx ' + fmtLen(def.rx) + ' · Ry ' + fmtLen(def.ry), 'live-ellipse-r'));
      }
    }
  }
  // The trim tool's target: the piece a click removes.
  // The centre arc being drawn: its circle while the start is chosen, then the arc so far and its radii.
  const ca = sk.tool === 'carc' ? centreArc : null;
  if (ca) {
    const C = P(ca.c[0], ca.c[1]); items.push(<circle key="ca-c" cx={C[0]} cy={C[1]} r={3} className="sk-point" />);
    if (!ca.a && ca.cursor) {
      const r = Math.hypot(ca.cursor[0] - ca.c[0], ca.cursor[1] - ca.c[1]), ring = Array.from({ length: 73 }, (_, k) => P(ca.c[0] + r * Math.cos(k * Math.PI / 36), ca.c[1] + r * Math.sin(k * Math.PI / 36)));
      const q = P(ca.cursor[0], ca.cursor[1]);
      items.push(<polyline key="ca-r" points={ring.map(p => p[0] + ',' + p[1]).join(' ')} className="sk-guide" fill="none" />, <line key="ca-l" x1={C[0]} y1={C[1]} x2={q[0]} y2={q[1]} className="sk-guide" />);
      if (r > 0) items.push(label((C[0] + q[0]) / 2, (C[1] + q[1]) / 2 - 18, 'R' + fmtLen(r), 'live-carc-r'));
    } else if (ca.a) {
      const r = Math.hypot(ca.a[0] - ca.c[0], ca.a[1] - ca.c[1]), t0 = Math.atan2(ca.a[1] - ca.c[1], ca.a[0] - ca.c[0]), n = Math.max(2, Math.ceil(Math.abs(ca.sweep) / (Math.PI / 36)));
      const arc = Array.from({ length: n + 1 }, (_, k) => P(ca.c[0] + r * Math.cos(t0 + ca.sweep * k / n), ca.c[1] + r * Math.sin(t0 + ca.sweep * k / n)));
      const A = P(ca.a[0], ca.a[1]), E = arc[arc.length - 1];
      items.push(<polyline key="ca-arc" points={arc.map(p => p[0] + ',' + p[1]).join(' ')} className="sk-shape open" />,
        <line key="ca-a" x1={C[0]} y1={C[1]} x2={A[0]} y2={A[1]} className="sk-guide" />, <line key="ca-e" x1={C[0]} y1={C[1]} x2={E[0]} y2={E[1]} className="sk-guide" />,
        <circle key="ca-ap" cx={A[0]} cy={A[1]} r={3.5} className="sk-point" />);
      if (Math.abs(ca.sweep) > 1e-3) {
        const arcText = `R${fmtLen(r)} · ${Math.round(Math.abs(ca.sweep) * 1800 / Math.PI) / 10}°`;
        const wChip = Math.max(86, arcText.length * 7.2 + 12);
        items.push(
          <g key="dlive-carc-ra" className="dim live" data-dim="live-carc-a" data-sketch-live-dim="arc">
            <rect x={E[0] + 10} y={E[1] - 25} width={wChip} height={22} rx={4} className="dim-chip" />
            <text x={E[0] + 10 + wChip / 2} y={E[1] - 10} textAnchor="middle" className="dim-text">{arcText}</text>
          </g>,
        );
      }
    }
  }
  if (circleChord) items.push(<CircleChordMarks key="circle-chord" draft={circleChord} project={P} />);
  const trim = cutting && draft.trim?.owner === sk && draft.trim.gap === pathGap ? draft.trim : null;
  if (extensionGuide) items.push(<polyline key="arc-extension" className="sk-guide sk-arc-extension" fill="none"
    points={extensionGuide.map(point => { const q = P(...point); return q[0] + ',' + q[1]; }).join(' ')} />);
  if (trim?.kind === 'split') { const p = P(trim.points[0][0], trim.points[0][1]); items.push(<circle key="split" cx={p[0]} cy={p[1]} r={5} className="sk-split" />); }
  else if (trim) items.push(<polyline key="trim" points={trim.points.map(q => { const p = P(q[0], q[1]); return p[0] + ',' + p[1]; }).join(' ')} className={trim.gap ? 'sk-trim sk-path-gap' : trim.kind === 'extend' ? 'sk-extend' : 'sk-trim'} />);
  trim?.ends?.forEach((point, index) => {
    const p = P(...point);
    items.push(<circle key={'gap-end-' + index} cx={p[0]} cy={p[1]} r={4} className="sk-split sk-path-gap-end" />);
  });
  if (dragTrim) {
    const points = (path: readonly P2[]) => path.map(point => {
      const [x, y] = P(...point);
      return x + ',' + y;
    }).join(' ');
    items.push(<g key="drag-trim" className="sk-drag-trim">
      <polyline className="sk-guide sk-drag-trim-path" fill="none" strokeDasharray="5 4" data-trim-swipe-trail="true" points={points(dragTrim.path)} />
      {dragTrim.intervals.map((interval, i) => <polyline key={i} className="sk-trim sk-drag-trim-interval" points={points(interval)} />)}
    </g>);
  }
  if (overlaidLine) {
    const a = P(...overlaidLine.start), b = P(...overlaidLine.end);
    items.push(<g key="overlaid-line" className="sk-overlaid-line" data-shape={overlaidLine.shape + 1} data-side={overlaidLine.side + 1} data-id={overlaidLine.id}>
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
      <circle cx={a[0]} cy={a[1]} r={3.5} />
      <circle cx={b[0]} cy={b[1]} r={3.5} fill="var(--bg)" />
    </g>);
  }
  if (openEnds?.length) {
    const projected: [number, number][] = openEnds.map(end => {
      const q = P(end.point[0], end.point[1]);
      return [q[0], q[1]];
    });
    const offsets = openEndLabelOffsets(projected);
    items.push(
      <g key="open-ends" className="sk-open-ends" pointerEvents="none">
        {openEnds.map((end, index) => {
          const [x, y] = projected[index];
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          const { dx, dy } = offsets[index];
          const labelWidth = Math.max(44, end.label.length * 6.8 + 10);
          const bx = dx < 0 ? x + dx : x + dx;
          const by = y + dy;
          const leaderX = dx < 0 ? bx + labelWidth : bx;
          return (
            <g
              key={`open-end-${end.chainIndex}-${end.role}`}
              className="sk-open-end"
              data-open-end={end.label}
              data-open-chain={end.chainIndex + 1}
              data-open-role={end.role}
              data-open-point={`${end.point[0]},${end.point[1]}`}
              pointerEvents="none"
            >
              <circle cx={x} cy={y} r={10} className="sk-open-end-ring" />
              <polygon points={`${x},${y - 5.5} ${x + 5.5},${y} ${x},${y + 5.5} ${x - 5.5},${y}`} className="sk-open-end-diamond" />
              <line x1={x} y1={y} x2={leaderX} y2={by + 9} className="sk-open-end-leader" />
              <rect x={bx} y={by} width={labelWidth} height={18} rx={4} className="sk-open-end-pill" />
              <text x={bx + labelWidth / 2} y={by + 12.5} textAnchor="middle" className="sk-open-end-text">{end.label}</text>
            </g>
          );
        })}
      </g>,
    );
  }
  const showAlignment = !!draft.alignment && !cutting && !banding && !circleChord?.second && (!picking || pointDragging);
  if (showAlignment && draft.alignment) {
    items.push(<AlignmentGuideMarks key="alignment-guides" alignment={draft.alignment} project={P} />);
  }
  if (draft.dragReadout) {
    const pos = P(draft.dragReadout.at[0], draft.dragReadout.at[1]);
    const text = draft.dragReadout.text;
    const width = Math.max(76, text.length * 6.8 + 18);
    const rx = pos[0] + 14;
    const ry = pos[1] - 28;
    items.push(
      <g key="sk-drag-readout" className="gizmo-readout" data-sketch-drag-readout data-blocked={draft.dragReadout.blocked ? 'true' : undefined}>
        <rect
          x={rx}
          y={ry}
          width={width}
          height={22}
          rx={5}
          className="dim-chip"
          stroke={draft.dragReadout.blocked ? '#f59e0b' : undefined}
        />
        <text x={rx + width / 2} y={ry + 14.5} textAnchor="middle" className="dim-text">
          {text}
        </text>
      </g>,
    );
  }
  const cur = picking || circleChord?.second ? null : draft.cursor;
  if (cur) {
    const p = P(cur[0], cur[1]);
    items.push(<g key="cur"><line x1={p[0] - 8} y1={p[1]} x2={p[0] + 8} y2={p[1]} className="sk-cursor" /><line x1={p[0]} y1={p[1] - 8} x2={p[0]} y2={p[1] + 8} className="sk-cursor" /></g>);
    // Live cursor size pill while dragging Rectangle / Circle / Slot (#117)
    const liveSizeLabel = !directSelectMode && (sk.tool === 'rectangle' || sk.tool === 'circle' || sk.tool === 'slot')
      ? formatLiveDrawSizeLabel(s)
      : null;
    if (liveSizeLabel && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      const pillW = Math.max(72, liveSizeLabel.length * 6.8 + 14);
      items.push(
        <g key="live-draw-size" className="pointer-events-none" data-sketch-live-size-pill="true">
          <rect x={p[0] + 14} y={p[1] + 12} width={pillW} height={20} rx={5} fill="#2563eb" />
          <text
            x={p[0] + 14 + pillW * 0.5}
            y={p[1] + 25.5}
            textAnchor="middle"
            fill="#ffffff"
            fontSize="10.5"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
          >
            {liveSizeLabel}
          </text>
        </g>,
      );
    }
  }
  // The object snap the pointer is on: its mark (square end, triangle middle, circle centre, diamond quarter) and name.
  const sn = picking ? null : draft.snap;
  if (cur && sn) {
    const p = P(cur[0], cur[1]), r = 6, mark = sn.kind === 'end' || sn.kind === 'origin' || sn.kind === 'calculated' ? <rect x={p[0] - r} y={p[1] - r} width={2 * r} height={2 * r} />
      : sn.kind === 'mid' ? <polygon points={`${p[0]},${p[1] - r - 1} ${p[0] + r + 1},${p[1] + r} ${p[0] - r - 1},${p[1] + r}`} />
      : sn.kind === 'centre' ? <circle cx={p[0]} cy={p[1]} r={r} /> : <polygon points={`${p[0]},${p[1] - r - 1} ${p[0] + r + 1},${p[1]} ${p[0]},${p[1] + r + 1} ${p[0] - r - 1},${p[1]}`} />;
    const occurrence = 'occurrenceId' in sn && typeof sn.occurrenceId === 'string' ? sn.occurrenceId : undefined;
    const osnapLocale = loadStudioLocale();
    const osnapKey = draft.extension
      ? 'sketch.osnap.extension'
      : ({
          end: 'sketch.osnap.end',
          mid: 'sketch.osnap.mid',
          centre: 'sketch.osnap.centre',
          quadrant: 'sketch.osnap.quadrant',
          origin: 'sketch.osnap.origin',
          calculated: 'sketch.osnap.calculated',
          crossing: 'sketch.osnap.crossing',
        } as const)[sn.kind];
    items.push(<g key="osnap" className="sk-osnap" data-snap-occurrence={occurrence}>{mark}<text x={p[0] + 11} y={p[1] - 9}>{studioT(osnapLocale, osnapKey)}</text></g>);
  }
  if (draft.precision && draft.cursor) {
    const locale = loadStudioLocale();
    const activeInput = draft.precision.hasTypingOrLock;
    const anchor = P(draft.cursor[0], draft.cursor[1]);
    const fieldLabel = (key: string): string => {
      switch (key) {
        case 'length': return studioT(locale, 'sketchPrecision.length');
        case 'angle': return studioT(locale, 'sketchPrecision.angle');
        case 'width': return studioT(locale, 'sketchPrecision.width');
        case 'height': return studioT(locale, 'sketchPrecision.height');
        case 'diameter': return studioT(locale, 'sketchPrecision.diameter');
        case 'radius': return studioT(locale, 'sketchPrecision.radius');
        case 'sweep': return studioT(locale, 'sketchPrecision.sweep');
        default: return key;
      }
    };
    const estimateWidth = (text: string, fontSize: number): number => {
      let width = 0;
      for (const ch of text) width += ch.charCodeAt(0) > 127 ? fontSize * 1.05 : fontSize * 0.64;
      return width;
    };
    const parts = draft.precision.fields.map(f => {
      const unitSuffix = f.unit === 'deg' ? '°' : ' mm';
      const displayVal = f.buffer !== null
        ? `${f.buffer}${/[a-zA-Z°]$/.test(f.buffer.trim()) ? '' : unitSuffix}`
        : `${Math.round(f.value * 100) / 100}${unitSuffix}`;
      const prefix = f.locked ? '🔒 ' : '';
      return `${prefix}${fieldLabel(f.key)}: ${displayVal}`;
    });
    const summaryText = parts.join('   ·   ');
    const hintText = draft.precision.error ?? studioT(locale, activeInput ? 'sketchPrecision.hintTabEnterEsc' : 'sketchPrecision.hintTypeValue');
    const rightDockReserve =
      typeof document !== 'undefined' && typeof window !== 'undefined'
        ? (() => {
            const dock = document.querySelector<HTMLElement>('aside.dock');
            if (!dock) return 0;
            const rect = dock.getBoundingClientRect();
            return rect.width > 0 && rect.left < window.innerWidth ? Math.min(340, Math.max(0, window.innerWidth - rect.left + 8)) : 0;
          })()
        : 0;
    const safeRightEdge = Math.max(260, w - (rightDockReserve > 0 && w >= window.innerWidth - 16 ? rightDockReserve : 0));
    const boxW = Math.max(
      activeInput ? 248 : 210,
      Math.min(
        Math.max(248, safeRightEdge - 32),
        Math.ceil(Math.max(estimateWidth(summaryText, 12.5), estimateWidth(hintText, 12)) + 28),
      ),
    );
    const boxH = 50;
    const px = Math.max(16, Math.min(safeRightEdge - boxW - 16, anchor[0] + 18));
    const py = Math.max(68, Math.min(h - boxH - 16, anchor[1] - boxH - 12));
    items.push(
      <g
        key="sketch-precision-hud"
        data-sketch-precision-hud="true"
        data-sketch-precision-active={activeInput ? 'true' : 'false'}
        data-sketch-precision-mode={draft.precision.mode}
        pointerEvents="none"
      >
        <rect
          x={px}
          y={py}
          width={boxW}
          height={boxH}
          rx={7}
          fill={activeInput ? 'rgba(18, 22, 31, 0.96)' : 'rgba(18, 22, 31, 0.86)'}
          stroke={draft.precision.error ? '#f87171' : activeInput ? '#7db4ff' : 'rgba(125, 180, 255, 0.45)'}
          strokeWidth={activeInput ? 1.5 : 1}
        />
        <text x={px + 12} y={py + 21} fill="#e6edf7" fontSize={12.5} fontWeight={600} fontFamily="var(--mono, monospace)">
          {summaryText}
        </text>
        <text x={px + 12} y={py + 40} fill={draft.precision.error ? '#fca5a5' : '#cbd5e1'} fontSize={12}>
          {hintText}
        </text>
      </g>,
    );
  }
  return editor;
}

export const fmtLen = (v: number) => {
  const abs = Math.abs(v);
  const scale = abs < 1 ? 1000 : abs < 10 ? 100 : 10;
  const r = Math.round(v * scale) / scale;
  return String(Object.is(r, -0) ? 0 : r);
};
/** A Bézier curve's marks (D354): the control polygon dashed, the curve solid (display samples), the control points as dots; `light`: a finished one. */
function bezierMarks(key: string, poles: readonly P2[], P: (u: number, v: number) => readonly number[], light: boolean, ortho: boolean): ReactNode[] {
  // (A malformed stored shape draws nothing.)
  if (!Array.isArray(poles) || poles.length > 4 || !poles.every(q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]))) return [];
  const pts = poles.map(([u, v]): P2 => {
    const [x, y] = P(u, v);
    return [x, y];
  });
  if (pts.some(point => !point.every(Number.isFinite))) return [];
  const str = (a: readonly (readonly number[])[]) => a.map(p => p[0] + ',' + p[1]).join(' ');
  const out: ReactNode[] = [];
  if (pts.length >= 2) out.push(<polyline key={key + 'g'} points={str(pts)} className="sk-guide" fill="none" />);
  if (poles.length >= 3) {
    const curve = ortho ? projectedBezier(pts) : bezierSamples(poles).map(q => P(q[0], q[1]));
    out.push(<polyline key={key + 'c'} points={str(curve)} data-sketch-curve="bezier"
      className={'sk-shape' + (light ? ' done' : '') + ' open'} style={{ fill: 'none' }} />);
  }
  pts.forEach((p, i) => out.push(<circle key={key + 'p' + i} cx={p[0]} cy={p[1]} r={light ? 3 : 3.5} className={light ? 'sk-end' : 'sk-point'} />));
  return out;
}
/** A spline's handles (D353): at each fit point a handle line 30 px each way along its tangent (the handle, else the automatic one) with a dot at each end; the fit points are dots. */
function splineHandleMarks(def: SplineDef, P: (u: number, v: number) => readonly number[]): ReactNode[] {
  const out: ReactNode[] = [];
  splineHandleGeometry(def, P).forEach((g, i) => {
    out.push(<line key={'sh' + i} x1={g.back[0]} y1={g.back[1]} x2={g.fwd[0]} y2={g.fwd[1]} className="sk-handle" />,
      <circle key={'sha' + i} cx={g.back[0]} cy={g.back[1]} r={4} className="sk-handle-end" />, <circle key={'shb' + i} cx={g.fwd[0]} cy={g.fwd[1]} r={4} className="sk-handle-end" />,
      <circle key={'shc' + i} cx={g.c[0]} cy={g.c[1]} r={3.5} className="sk-point" />);
  });
  return out;
}
