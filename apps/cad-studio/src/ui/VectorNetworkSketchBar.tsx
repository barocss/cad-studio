import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from '@/components/ui/kbd';
import {
  applyLiveSketchBoolean,
  applySliceToSketchState,
  applyVertexCornerRadius,
  bakeLiveSketchBoolean,
  bendSegmentToCircularArc,
  bendSegmentToCubicBezier,
  canSliceSketchShapes,
  collectSketchRegions,
  computeDissolvedSharedWalls,
  computeVertexCornerHandles,
  createDirectRegionShape,
  evaluateSketchBoolean2D,
  extractSketchOuterBoundary,
  getActiveLiveSketchBooleanOp,
  healDeleteVertex,
  rectangleToPolygon,
  releaseLiveSketchBoolean,
  resolveBooleanTargetIndices,
  resolveOuterBoundaryTargetIndices,
  splitSegmentAtMidEdge,
  togglePaintBucketRegion,
  type SketchBooleanOp,
} from '../sketch/vectorNetworkSketch';
import { applyShapesToSketch, getSketchShapes } from '../sketch/sketch2dTransform';

import type { CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface VectorNetworkSketchBarProps {
  sketch: SketchState;
  selectedShapeIndices?: readonly number[];
  hideBooleans?: boolean;
  canvasVectorMode?: CanvasVectorTool | null;
  onChangeCanvasVectorMode?: (mode: CanvasVectorTool | null) => void;
  onUi?(patch: Pick<SketchState, 'picked' | 'editDim' | 'selectedRegionIds'>): void;
  onShape(shape: SketchShape | null): void;
  onReplaceSketch?(next: SketchState): void;
  onDirectRegionExtrude?(regionIds: readonly string[]): void;
}

/** Bold 18×18 (`size-[18px]`) geometric Venn SVG icons for 2D Boolean buttons (#367, #371). */
function BooleanVennIcon({ op }: { readonly op: SketchBooleanOp }) {
  if (op === 'union') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
        <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
        <circle cx="12.8" cy="7.4" r="5.2" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
      </svg>
    );
  }
  if (op === 'subtract') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
        <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="1.75" />
        <circle cx="12.8" cy="7.4" r="5.2" stroke="currentColor" strokeWidth="1.65" strokeDasharray="2.5 1.8" />
      </svg>
    );
  }
  if (op === 'intersect') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
        <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" />
        <circle cx="12.8" cy="7.4" r="5.2" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" />
        <path d="M7.6 6.8 A5.2 5.2 0 0 0 11.5 12.6 L11.5 6.8 Z" fill="currentColor" fillOpacity="0.82" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
      <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="12.8" cy="7.4" r="5.2" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
      <rect x="8.1" y="7.1" width="3.3" height="4.8" rx="0.7" fill="var(--bg, #0f172a)" />
    </svg>
  );
}

function SliceKnifeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-5 shrink-0">
      <rect x="2.5" y="4" width="15" height="12" rx="4" stroke="currentColor" strokeOpacity="0.48" strokeWidth="1.5" />
      <path d="M4.5 14.5C7.2 10.6 12.8 9.4 15.5 5.5" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
      <path d="M13.6 3.6L16.8 6.8" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

function ExtractOuterIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-5 shrink-0">
      <rect x="3" y="6.5" width="8.5" height="8.5" rx="1.2" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.35" strokeDasharray="2 1.6" />
      <circle cx="12.5" cy="8" r="4.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.35" strokeDasharray="2 1.6" />
      <path
        d="M3 15V6.5H8.2A4.5 4.5 0 1 1 11.5 12.4V15H3Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PaintBucketIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
      <path d="M3 10.6L9.4 4.2L15.4 10.2L9 16.6L3 10.6Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M16.2 12.6C16.2 12.6 18 14.6 18 15.8C18 16.8 17.2 17.6 16.2 17.6C15.2 17.6 14.4 16.8 14.4 15.8C14.4 14.6 16.2 12.6 16.2 12.6Z" fill="currentColor" />
    </svg>
  );
}

const BOOLEAN_OPS: readonly { op: SketchBooleanOp; labelKey: StudioI18nKey; titleKey: StudioI18nKey }[] = Object.freeze([
  { op: 'union', labelKey: 'sketch.booleans.union', titleKey: 'sketch.booleans.unionTip' },
  { op: 'subtract', labelKey: 'sketch.booleans.subtract', titleKey: 'sketch.booleans.subtractTip' },
  { op: 'intersect', labelKey: 'sketch.booleans.intersect', titleKey: 'sketch.booleans.intersectTip' },
  { op: 'exclude', labelKey: 'sketch.booleans.exclude', titleKey: 'sketch.booleans.excludeTip' },
]);

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Vector Network 2D Sketch & 2D Boolean Toolbar (#65):
 * - Paint Bucket Region Toggle (`B`), Shift+Click dissolved internal walls, Direct Region Actions (`E`/`O`/`M`)
 * - Live Non-Destructive 2D Sketch Booleans (`Union` / `Subtract` / `Intersect` / `Exclude`) + 1-click `Flatten`
 * - Direct Bend (`⌘+Drag` Arc / `⌥+⌘+Drag` Cubic Bézier), Per-Vertex Corner Radius, Mid-Edge Split & Heal-Delete (`⇧+Del`)
 */
export function VectorNetworkSketchBar({
  sketch,
  selectedShapeIndices,
  hideBooleans = false,
  canvasVectorMode,
  onChangeCanvasVectorMode,
  onUi,
  onShape,
  onReplaceSketch,
  onDirectRegionExtrude,
}: VectorNetworkSketchBarProps) {
  const t = useStudioT();
  const [localPaintBucketActive, setLocalPaintBucketActive] = useState(false);
  const paintBucketActive = onChangeCanvasVectorMode ? canvasVectorMode === 'paint-bucket' : localPaintBucketActive;
  const togglePaintBucketMode = useCallback(() => {
    if (onChangeCanvasVectorMode) {
      onChangeCanvasVectorMode(canvasVectorMode === 'paint-bucket' ? null : 'paint-bucket');
    } else {
      setLocalPaintBucketActive(prev => !prev);
    }
  }, [canvasVectorMode, onChangeCanvasVectorMode]);
  const activeLiveBooleanOp = useMemo(() => getActiveLiveSketchBooleanOp(sketch), [sketch]);
  const [cornerRadiusText, setCornerRadiusText] = useState('3');
  const [offsetDistText, setOffsetDistText] = useState('2');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const selfStatusCommitRef = useRef(false);

  // Clear stale action status message (e.g. slice / extract-outer / boolean) on external sketch changes like Undo/Redo (#1309, #1331)
  useEffect(() => {
    if (selfStatusCommitRef.current) {
      selfStatusCommitRef.current = false;
      return;
    }
    setStatusMessage(null);
  }, [sketch.shape, sketch.done, activeLiveBooleanOp]);

  const allShapes = useMemo(() => getSketchShapes(sketch), [sketch]);
  const canSliceAll = useMemo(() => canSliceSketchShapes(allShapes), [allShapes]);

  const closedNonConstIndices = useMemo(() => {
    const out: number[] = [];
    allShapes.forEach((sh, idx) => {
      if (sh.construction) return;
      if (
        sh.kind === 'rectangle' ||
        sh.kind === 'circle' ||
        sh.kind === 'slot' ||
        (sh.kind === 'polygon' &&
          sh.closed &&
          (sh.points.length >= 3 ||
            (sh.points.length === 2 &&
              (Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-6)) ||
                Boolean(sh.beziers?.some(Boolean))))))
      ) {
        out.push(idx);
      }
    });
    return out;
  }, [allShapes]);

  const regions = useMemo(() => collectSketchRegions(allShapes), [allShapes]);
  const activeRegionIds = useMemo(() => new Set(sketch.selectedRegionIds ?? []), [sketch.selectedRegionIds]);
  const dissolvedWalls = useMemo(
    () => computeDissolvedSharedWalls(regions, sketch.selectedRegionIds ?? []),
    [regions, sketch.selectedRegionIds],
  );

  // Selected polygon vertices & edges for Per-Vertex Corner Handles, Direct Bend, Mid-Edge Split, Heal-Delete
  const activePoly = sketch.shape?.kind === 'polygon' ? sketch.shape : null;
  const pickedVertexIndices = useMemo(
    () =>
      (sketch.picked ?? [])
        .filter(p => p.kind === 'point' && !p.done)
        .map(p => p.i),
    [sketch.picked],
  );
  const pickedEdgeIndices = useMemo(
    () =>
      (sketch.picked ?? [])
        .filter(p => p.kind === 'edge' && !p.done)
        .map(p => p.i),
    [sketch.picked],
  );

  const vertexCornerHandles = useMemo(
    () => (activePoly ? computeVertexCornerHandles(activePoly, pickedVertexIndices) : []),
    [activePoly, pickedVertexIndices],
  );

  const liveBooleanPreview = useMemo(() => {
    if (!activeLiveBooleanOp || activeLiveBooleanOp.kind === 'outer-boundary') return null;
    const sources = activeLiveBooleanOp.sourceIds
      .map(sid => allShapes.find(sh => sh.ids?.[0] === sid))
      .filter((sh): sh is SketchShape => Boolean(sh))
      .map(sh => (sh.construction ? (({ construction: _c, ...rest }) => rest as SketchShape)(sh) : sh));
    const evaluated = sources.length >= 2 ? evaluateSketchBoolean2D(activeLiveBooleanOp.kind, sources) : null;
    if (evaluated && evaluated.ok && (evaluated.area > 0 || activeLiveBooleanOp.kind === 'intersect')) {
      return evaluated;
    }
    // Fallback to actual live committed result contours in `allShapes` so the preview bar
    // never contradicts the active Regions panel (`0 mm² · 루프 0개` when valid result loops exist, #1576).
    const resultIdSet = new Set(activeLiveBooleanOp.resultIds);
    const resultRegions = regions.filter(r => r.area > 0);
    const matchingResultShapes = allShapes.filter(sh => sh.ids?.[0] && resultIdSet.has(sh.ids[0]) && !sh.construction);
    if (matchingResultShapes.length > 0 && resultRegions.length > 0) {
      const totalArea = resultRegions.reduce((sum, r) => sum + r.area, 0);
      return {
        ok: true as const,
        op: activeLiveBooleanOp.kind,
        loops: resultRegions.map(r => [...r.ring]),
        area: totalArea,
        dissolvedWalls: [],
      };
    }
    return evaluated;
  }, [activeLiveBooleanOp, allShapes, regions]);

  const handleToggleRegion = useCallback(
    (regionId: string, shiftKey: boolean) => {
      const result = togglePaintBucketRegion(regions, sketch.selectedRegionIds, regionId, shiftKey);
      onUi?.({ selectedRegionIds: result.selectedRegionIds.length ? [...result.selectedRegionIds] : undefined });
      if (result.dissolvedWalls.length > 0) {
        setStatusMessage(
          t('sketch.region.merged', {
            count: result.selectedRegionIds.length,
            walls: result.dissolvedWalls.length,
            area: Math.round(result.mergedArea),
          }),
        );
      } else {
        setStatusMessage(
          result.mode === 'solid'
            ? t('sketch.region.activeSolid', { area: Math.round(result.mergedArea) })
            : t('sketch.region.excludedHole'),
        );
      }
    },
    [regions, sketch.selectedRegionIds, onUi, t],
  );

  const handleDirectOffset = useCallback(() => {
    const firstId = sketch.selectedRegionIds?.[0] ?? regions[0]?.id;
    const region = regions.find(r => r.id === firstId);
    if (!region) return;
    const dist = Number(offsetDistText);
    const res = createDirectRegionShape(region, { kind: 'offset', distance: Number.isFinite(dist) && dist !== 0 ? dist : 2 });
    if (!res.ok) {
      setStatusMessage(res.reason);
      return;
    }
    if (onReplaceSketch) {
      const nextShapes = [...allShapes, res.shape];
      onReplaceSketch(applyShapesToSketch(sketch, nextShapes, nextShapes.length - 1));
    } else {
      onShape(res.shape);
    }
    setStatusMessage(`${t('sketch.regions.offset')} (${dist} mm)`);
  }, [allShapes, sketch, regions, offsetDistText, onReplaceSketch, onShape, t]);

  const handleDirectMirror = useCallback(() => {
    const firstId = sketch.selectedRegionIds?.[0] ?? regions[0]?.id;
    const region = regions.find(r => r.id === firstId);
    if (!region) return;
    const res = createDirectRegionShape(region, { kind: 'mirror', axis: 'y' });
    if (!res.ok) {
      setStatusMessage(res.reason);
      return;
    }
    if (onReplaceSketch) {
      const nextShapes = [...allShapes, res.shape];
      onReplaceSketch(applyShapesToSketch(sketch, nextShapes, nextShapes.length - 1));
    } else {
      onShape(res.shape);
    }
    setStatusMessage(t('sketch.regions.mirrorTip'));
  }, [allShapes, sketch, regions, onReplaceSketch, onShape, t]);

  const activeShapeIndex = useMemo(
    () => (sketch.shape ? allShapes.indexOf(sketch.shape) : -1),
    [allShapes, sketch.shape],
  );
  const booleanTargetIndices = useMemo(
    () => resolveBooleanTargetIndices(allShapes, selectedShapeIndices, activeShapeIndex >= 0 ? activeShapeIndex : undefined),
    [allShapes, selectedShapeIndices, activeShapeIndex],
  );
  const outerTargetIndices = useMemo(
    () => resolveOuterBoundaryTargetIndices(allShapes, selectedShapeIndices, activeShapeIndex >= 0 ? activeShapeIndex : undefined),
    [allShapes, selectedShapeIndices, activeShapeIndex],
  );

  const handleStartBoolean = useCallback(
    (op: SketchBooleanOp) => {
      const res = applyLiveSketchBoolean(sketch, op, { selectedShapeIndices });
      if (!res.ok) {
        setStatusMessage(res.reason);
        return;
      }
      selfStatusCommitRef.current = true;
      if (onReplaceSketch) {
        onReplaceSketch(res.next);
      } else {
        onShape(res.next.shape);
      }
      // Live boolean status is derived dynamically from `liveBooleanPreview` below (#1331),
      // so clear any stale one-shot status string rather than caching initial snapshot area.
      setStatusMessage(null);
    },
    [sketch, selectedShapeIndices, onReplaceSketch, onShape],
  );

  const handleSliceAll = useCallback(() => {
    const res = applySliceToSketchState(sketch);
    if (!res.ok) {
      setStatusMessage(
        res.reasonCode === 'need-shapes' ? t('sketch.slice.needShapes') : t('sketch.slice.noSplit'),
      );
      return;
    }
    selfStatusCommitRef.current = true;
    if (onReplaceSketch) {
      onReplaceSketch(res.next);
    } else {
      onShape(res.next.shape);
    }
    setStatusMessage(t('sketch.slice.doneDesc', { count: res.pieces.length }));
  }, [sketch, onReplaceSketch, onShape, t]);

  const handleExtractOuter = useCallback(() => {
    const res = extractSketchOuterBoundary(sketch, { selectedShapeIndices });
    if (!res.ok) {
      setStatusMessage(res.reason);
      return;
    }
    selfStatusCommitRef.current = true;
    if (onReplaceSketch) {
      onReplaceSketch(res.next);
    } else {
      onShape(res.next.shape);
    }
    setStatusMessage(
      res.preservedConstructionCount > 0
        ? t('sketch.booleans.extractOuterDoneGuides', {
            count: res.extractedCount,
            guides: res.preservedConstructionCount,
          })
        : t('sketch.booleans.extractOuterDone', { count: res.extractedCount }),
    );
  }, [sketch, selectedShapeIndices, onReplaceSketch, onShape, t]);

  const handleFlattenBoolean = useCallback(() => {
    if (!activeLiveBooleanOp) return;
    const next = bakeLiveSketchBoolean(sketch, activeLiveBooleanOp.id);
    selfStatusCommitRef.current = true;
    if (onReplaceSketch) {
      onReplaceSketch(next);
    } else {
      onShape(next.shape);
    }
    const count = activeLiveBooleanOp.resultIds.length;
    setStatusMessage(t('sketch.booleans.flattenedDone', { count }));
  }, [activeLiveBooleanOp, sketch, onReplaceSketch, onShape, t]);

  const handleCancelLiveBoolean = useCallback(() => {
    if (!activeLiveBooleanOp) return;
    const next = releaseLiveSketchBoolean(sketch, activeLiveBooleanOp.id);
    if (onReplaceSketch) {
      onReplaceSketch(next);
    } else {
      onShape(next.shape);
    }
    setStatusMessage(null);
  }, [activeLiveBooleanOp, sketch, onReplaceSketch, onShape]);

  const handleApplyCornerRadius = useCallback(() => {
    if (!activePoly || pickedVertexIndices.length === 0) return;
    const r = Number(cornerRadiusText);
    const res = applyVertexCornerRadius(activePoly, pickedVertexIndices, r);
    if (!res.ok) {
      setStatusMessage(res.reason);
      return;
    }
    onShape(res.shape);
    setStatusMessage(res.readout);
  }, [activePoly, pickedVertexIndices, cornerRadiusText, onShape]);

  const handleDirectBend = useCallback(
    (mode: 'arc' | 'bezier') => {
      const targetPoly = activePoly ?? (sketch.shape?.kind === 'rectangle' ? rectangleToPolygon(sketch.shape) : null);
      if (!targetPoly) return;
      const edgeIdx = pickedEdgeIndices[0] ?? 0;
      const n = targetPoly.points.length;
      const a = targetPoly.points[edgeIdx];
      const b = targetPoly.points[(edgeIdx + 1) % n];
      if (!a || !b) return;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) return;
      // Default outward deflection 20% of chord length
      const dragPt: [number, number] = [
        (a[0] + b[0]) * 0.5 + (dy / len) * (len * 0.2),
        (a[1] + b[1]) * 0.5 - (dx / len) * (len * 0.2),
      ];
      if (mode === 'arc') {
        const res = bendSegmentToCircularArc(targetPoly, edgeIdx, dragPt);
        if (!res.ok) {
          setStatusMessage(res.reason);
          return;
        }
        onShape(res.shape);
        setStatusMessage(`Bent edge ${edgeIdx + 1} to Arc · ${res.readout}`);
      } else {
        const res = bendSegmentToCubicBezier([a[0], a[1]], [b[0], b[1]], dragPt, true);
        if (!res.ok) {
          setStatusMessage(res.reason);
          return;
        }
        onShape(res.shape);
        setStatusMessage(res.readout);
      }
    },
    [activePoly, sketch.shape, pickedEdgeIndices, onShape],
  );

  const handleMidEdgeSplit = useCallback(() => {
    if (!activePoly || pickedEdgeIndices.length === 0) return;
    const res = splitSegmentAtMidEdge(activePoly, pickedEdgeIndices[0]);
    if (!res.ok) {
      setStatusMessage(res.reason);
      return;
    }
    onShape(res.shape);
    onUi?.({ picked: [{ kind: 'point', i: res.insertedIndex }] });
    setStatusMessage(`Split edge ${pickedEdgeIndices[0] + 1} at shared vertex P${res.insertedIndex + 1}`);
  }, [activePoly, pickedEdgeIndices, onShape, onUi]);

  const handleHealDelete = useCallback(() => {
    if (!activePoly || pickedVertexIndices.length === 0) return;
    const res = healDeleteVertex(activePoly, pickedVertexIndices[0]);
    if (!res.ok) {
      setStatusMessage(res.reason);
      return;
    }
    onShape(res.shape);
    onUi?.({ picked: [] });
    setStatusMessage(`Heal-deleted vertex P${pickedVertexIndices[0] + 1}`);
  }, [activePoly, pickedVertexIndices, onShape, onUi]);

  // Keyboard shortcuts with Korean/CJK IME composition guard (isComposing / keyCode 229)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (isTextInputTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'b' && regions.length >= 1 && !onChangeCanvasVectorMode) {
        event.preventDefault();
        togglePaintBucketMode();
        return;
      }
      if (event.shiftKey && (event.key === 'Delete' || event.key === 'Backspace') && activePoly && pickedVertexIndices.length > 0) {
        event.preventDefault();
        handleHealDelete();
        return;
      }
      if (paintBucketActive && activeRegionIds.size > 0) {
        if (key === 'e' && onDirectRegionExtrude) {
          event.preventDefault();
          onDirectRegionExtrude([...activeRegionIds]);
        } else if (key === 'o') {
          event.preventDefault();
          handleDirectOffset();
        } else if (key === 'm') {
          event.preventDefault();
          handleDirectMirror();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    regions.length,
    activePoly,
    pickedVertexIndices.length,
    paintBucketActive,
    activeRegionIds,
    onChangeCanvasVectorMode,
    togglePaintBucketMode,
    onDirectRegionExtrude,
    handleHealDelete,
    handleDirectOffset,
    handleDirectMirror,
  ]);

  const showRegions = regions.length >= 1;
  const showBooleans = closedNonConstIndices.length >= 2 || canSliceAll || outerTargetIndices.length >= 1;
  const showVertexOrEdgeTools = Boolean(activePoly && (pickedVertexIndices.length > 0 || pickedEdgeIndices.length > 0));

  if (!showRegions && !showBooleans && !showVertexOrEdgeTools) return null;

  return (
    <div className="mb-2 flex flex-col gap-2.5 border-t border-border/50 pt-2.5" data-vector-network-bar>
      {showRegions && (
        <div className="sk-auto-regions flex flex-col gap-1.5" data-sketch-auto-regions role="group" aria-label="Detected sketch regions">
          <div className="flex items-center justify-between gap-1 text-[11px]">
            <span className="font-semibold text-foreground">
              {t('sketch.regions.title')} ({regions.length})
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant={paintBucketActive ? 'default' : 'outline'}
                size="xs"
                className="h-[32px] gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium"
                data-action="toggle-paint-bucket"
                aria-pressed={paintBucketActive}
                title={t('sketch.regions.bucketTip')}
                onClick={togglePaintBucketMode}
              >
                <PaintBucketIcon />
                <span>{t('sketch.regions.bucket')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-[32px] rounded-md px-2.5 text-[12.5px] font-medium"
                data-action="select-all-regions"
                onClick={() => onUi?.({ selectedRegionIds: regions.map(r => r.id) })}
              >
                {t('sketch.regions.all')}
              </Button>
              {activeRegionIds.size > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 rounded-md px-2 text-[11px] font-medium"
                  data-action="clear-selected-regions"
                  onClick={() => onUi?.({ selectedRegionIds: undefined })}
                >
                  {t('sketch.regions.clear')}
                </Button>
              )}
            </div>
          </div>

          <div className={regions.length === 1 || regions.some(r => Math.abs(r.area) >= 10000) ? 'grid grid-cols-1 gap-1.5' : 'grid grid-cols-2 gap-1.5'}>
            {regions.map((region, idx) => {
              const selected = activeRegionIds.has(region.id);
              const regionLabel = `${t('sketch.dof.regionLabel', { index: idx + 1 })} · ${Math.round(region.area)} mm²`;
              return (
                <Button
                  key={region.id}
                  type="button"
                  variant={selected ? 'secondary' : 'outline'}
                  size="xs"
                  className={`h-[30px] justify-start gap-1.5 rounded-md px-2 text-[12px] font-medium ${selected ? 'border-sky-500/70 bg-sky-500/15 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  data-region-id={region.id}
                  aria-pressed={selected}
                  title={regionLabel}
                  onClick={event => handleToggleRegion(region.id, event.shiftKey)}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${selected ? 'bg-sky-400' : 'border border-muted-foreground/70 bg-transparent'}`}
                  />
                  <span className="truncate font-mono text-[12px]">{regionLabel}</span>
                </Button>
              );
            })}
          </div>

          {dissolvedWalls.length > 0 && (
            <div className="text-[11px] text-[var(--studio-accent-text)]" data-dissolved-walls-count={String(dissolvedWalls.length)}>
              {t('sketch.regions.dissolvedWallsCount', { count: dissolvedWalls.length })}
            </div>
          )}

          {activeRegionIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5" data-direct-region-actions>
              {onDirectRegionExtrude && (
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  data-region-action="extrude"
                  title={t('sketch.regions.extrudeTip')}
                  onClick={() => onDirectRegionExtrude([...activeRegionIds])}
                >
                  {t('sketch.regions.extrude')}
                </Button>
              )}
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  step="any"
                  aria-label="Region offset distance mm"
                  className="h-6 w-14 px-1.5 text-[11px]"
                  value={offsetDistText}
                  onChange={e => setOffsetDistText(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-region-action="offset"
                  title={t('sketch.regions.offsetTip')}
                  onClick={handleDirectOffset}
                >
                  {t('sketch.regions.offset')}
                </Button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-region-action="mirror"
                title={t('sketch.regions.mirrorTip')}
                onClick={handleDirectMirror}
              >
                {t('sketch.regions.mirror')}
              </Button>
            </div>
          )}
        </div>
      )}

      {showBooleans && hideBooleans && outerTargetIndices.length >= 1 && (
        <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2" data-sketch-outer-boundary-bar="true">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-[34px] w-full justify-start gap-2 rounded-md bg-background/60 px-2.5 text-[13px] font-medium hover:bg-accent/70"
            data-sketch-boolean="extract-outer"
            title={t('sketch.booleans.extractOuterTip')}
            onClick={handleExtractOuter}
          >
            <ExtractOuterIcon />
            <span>{t('sketch.booleans.extractOuter')}</span>
          </Button>
        </div>
      )}

      {showBooleans && !hideBooleans && (
        <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2" data-sketch-boolean-toolbar role="group" aria-label="2D Sketch Booleans">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-foreground">{t('sketch.booleans.title')}</span>
            {activeLiveBooleanOp && (
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary" data-live-boolean-op={activeLiveBooleanOp.kind}>
                Live · {activeLiveBooleanOp.kind}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {BOOLEAN_OPS.map(({ op, labelKey, titleKey }) => {
              const isActive = activeLiveBooleanOp?.kind === op;
              return (
                <Button
                  key={op}
                  type="button"
                  variant={isActive ? 'default' : 'outline'}
                  size="xs"
                  disabled={!activeLiveBooleanOp && booleanTargetIndices.length < 2}
                  className={`h-[36px] justify-start gap-2 rounded-md px-2.5 text-[13px] font-medium ${isActive ? 'shadow-sm' : 'bg-background/60 hover:bg-accent/70'}`}
                  aria-pressed={isActive}
                  data-sketch-boolean={op}
                  title={t(titleKey)}
                  onClick={() => handleStartBoolean(op)}
                >
                  <BooleanVennIcon op={op} />
                  <span>{t(labelKey)}</span>
                </Button>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!canSliceAll}
              className="col-span-2 h-[36px] justify-between rounded-md bg-background/60 px-2.5 text-[13px] font-medium hover:bg-accent/70"
              data-sketch-boolean="slice"
              title={t('sketch.modify.desc.slice')}
              onClick={handleSliceAll}
            >
              <span className="flex items-center gap-2">
                <SliceKnifeIcon />
                <span>{t('sketch.booleans.slice')}</span>
              </span>
              <ShortcutKeys keys="⇧⌘X" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={outerTargetIndices.length < 1}
              className="col-span-2 h-[36px] justify-start gap-2 rounded-md bg-background/60 px-2.5 text-[13px] font-medium hover:bg-accent/70"
              data-sketch-boolean="extract-outer"
              title={t('sketch.booleans.extractOuterTip')}
              onClick={handleExtractOuter}
            >
              <ExtractOuterIcon />
              <span>{t('sketch.booleans.extractOuter')}</span>
            </Button>
          </div>
          {activeLiveBooleanOp && (
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <Button
                type="button"
                variant="default"
                size="xs"
                className="col-span-2 h-8 rounded-md text-xs font-semibold"
                data-sketch-boolean-flatten="true"
                title={t('sketch.booleans.flattenTip')}
                onClick={handleFlattenBoolean}
              >
                {activeLiveBooleanOp.kind === 'union'
                  ? t('sketch.booleans.confirmUnion')
                  : activeLiveBooleanOp.kind === 'subtract'
                    ? t('sketch.booleans.confirmSubtract')
                    : activeLiveBooleanOp.kind === 'intersect'
                      ? t('sketch.booleans.confirmIntersect')
                      : activeLiveBooleanOp.kind === 'exclude'
                        ? t('sketch.booleans.confirmExclude')
                        : t('sketch.booleans.confirmFlatten')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-8 rounded-md text-xs"
                data-sketch-boolean-cancel="true"
                onClick={handleCancelLiveBoolean}
              >
                {t('common.cancel')}
              </Button>
            </div>
          )}
          {activeLiveBooleanOp && activeLiveBooleanOp.kind !== 'outer-boundary' && liveBooleanPreview && (
            <div
              className="text-[11px] text-muted-foreground"
              data-boolean-preview-area={String(liveBooleanPreview.ok ? Math.round(liveBooleanPreview.area) : 0)}
            >
              {t('sketch.booleans.previewSummary', {
                area: liveBooleanPreview.ok ? Math.round(liveBooleanPreview.area) : 0,
                loops: liveBooleanPreview.ok ? liveBooleanPreview.loops.length : 0,
              })}
            </div>
          )}
        </div>
      )}

      {showVertexOrEdgeTools && (
        <div className="flex flex-col gap-1.5 border-t border-border/50 pt-1.5" data-vector-network-edit-tools>
          <div className="text-[11px] font-semibold text-foreground">{t('sketch.vn.title')}</div>
          {vertexCornerHandles.length > 0 && (
            <div className="flex flex-wrap items-center gap-1" data-vertex-corner-radius-control>
              <span className="text-[10px] text-muted-foreground">{t('sketch.transform.cornerR')}</span>
              <Input
                type="number"
                step="0.5"
                min="0.25"
                aria-label="Per-vertex corner radius mm"
                className="h-6 w-16 px-1.5 text-[11px]"
                value={cornerRadiusText}
                onChange={e => setCornerRadiusText(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-action="apply-vertex-corner-radius"
                onClick={handleApplyCornerRadius}
              >
                {t('sketch.vn.round')} ({vertexCornerHandles.length})
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-action="heal-delete-vertex"
                title={t('sketch.vn.healDelTip')}
                onClick={handleHealDelete}
              >
                <span>{t('sketch.vn.healDel')}</span>
                <ShortcutKeys keys="⇧⌫" />
              </Button>
            </div>
          )}
          {pickedEdgeIndices.length > 0 && (
            <div className="flex flex-wrap items-center gap-1" data-edge-vector-tools>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-action="bend-edge-arc"
                title={t('sketch.vn.bendArcTip')}
                onClick={() => handleDirectBend('arc')}
              >
                <span>{t('sketch.vn.bendArc')}</span>
                <ShortcutKeys keys="⌘" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-action="bend-edge-bezier"
                title={t('sketch.vn.bezierTip')}
                onClick={() => handleDirectBend('bezier')}
              >
                <span>{t('sketch.vn.bezier')}</span>
                <ShortcutKeys keys="⌥⌘" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                data-action="split-mid-edge"
                title={t('sketch.vn.splitEdgeTip')}
                onClick={handleMidEdgeSplit}
              >
                {t('sketch.vn.splitEdge')}
              </Button>
            </div>
          )}
        </div>
      )}

      {(() => {
        const liveSummary =
          activeLiveBooleanOp && activeLiveBooleanOp.kind !== 'outer-boundary' && liveBooleanPreview
            ? t('sketch.booleans.liveSummary', {
                op: t(`sketch.booleans.${activeLiveBooleanOp.kind}` as 'sketch.booleans.union'),
                area: liveBooleanPreview.ok ? Math.round(liveBooleanPreview.area) : 0,
                count: liveBooleanPreview.ok ? liveBooleanPreview.loops.length : 0,
              })
            : null;
        const displayedStatus = liveSummary ?? statusMessage;
        return displayedStatus ? (
          <div className="text-[10px] text-muted-foreground" role="status" data-vector-network-status>
            {displayedStatus}
          </div>
        ) : null;
      })()}
    </div>
  );
}
