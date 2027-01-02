import { memo, useEffect, useRef, useState } from 'react';
import type { SketchState } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { CadPrefixUnitInput } from '@/components/ui/inspector';
import { ShortcutKeys } from '@/components/ui/kbd';
import { Slider } from '@/components/ui/slider';
import { slotCentre } from '../sketch/slotCentre';
import { slotEndpoint } from '../sketch/slotEndpoint';
import { slotWidth } from '../sketch/slotWidth';
import { restoreNativeSlotShape } from '../sketch/restoreNativeSlots';
import {
  alignSelectedShapes,
  applyNumericBoxTransform,
  applyShapesToSketch,
  applyUnifiedConstructionToggle,
  cloneSelectedShapes,
  computeSelectionBounds,
  deleteSelectedShapes,
  distributeSelectedShapes,
  flipSelectedShapes,
  getSketchShapes,
  isConstructionActiveForSelection,
  type AlignMode,
  type DistributeAxis,
} from '../sketch/sketch2dTransform';
import {
  applyPolygonAllCornerRadius,
  applyRectCornerRadius,
  readShapeCornerRadius,
} from '../sketch/sketchUxV2';
import { resolveSketchInspectorApply } from '../sketch/sketchInspectorApplyIntent';
import {
  setLiveSketchScalePreviewFactor,
  useSketchScaleFocusToken,
} from '../sketch/sketchScalePreviewState';
import {
  applyCornerSmoothingG2,
  outlineStrokeToClosedProfile,
  scaleShapesProportionally,
  tidyUpShapes,
  type StrokeCapStyle,
  type StrokeJoinStyle,
} from '../sketch/sketchVectorWaveB';
import {
  applySliceToSketchState,
  canSliceSketchShapes,
  flattenSketchBooleanGroup,
  isClosedBooleanShape,
  type SketchBooleanOp,
} from '../sketch/vectorNetworkSketch';
import { isUndoRedoKeyEvent } from '../app/commands/inputArbitrator';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { formatOsShortcut } from '../state/studioHistoryControls';
import type { StudioI18nKey } from '../i18n/studioI18n';

const QUICK_BOOLEAN_OPS: readonly { readonly op: SketchBooleanOp; readonly labelKey: StudioI18nKey }[] = Object.freeze([
  Object.freeze({ op: 'union', labelKey: 'sketch.booleans.union' }),
  Object.freeze({ op: 'subtract', labelKey: 'sketch.booleans.subtract' }),
  Object.freeze({ op: 'intersect', labelKey: 'sketch.booleans.intersect' }),
  Object.freeze({ op: 'exclude', labelKey: 'sketch.booleans.exclude' }),
]);

function SliceKnifeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-5 shrink-0">
      <rect x="2.5" y="4" width="15" height="12" rx="4" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" />
      <path d="M4.5 14.5C7.2 10.6 12.8 9.4 15.5 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M13.6 3.6L16.8 6.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function CompactBooleanIcon({ op }: { readonly op: SketchBooleanOp }) {
  if (op === 'union') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
        <circle cx="12.8" cy="7.4" r="5.2" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
      </svg>
    );
  }
  if (op === 'subtract') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="1.75" />
        <circle cx="12.8" cy="7.4" r="5.2" stroke="currentColor" strokeWidth="1.65" strokeDasharray="2.5 1.8" />
      </svg>
    );
  }
  if (op === 'intersect') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" />
        <circle cx="12.8" cy="7.4" r="5.2" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" />
        <path d="M7.6 6.8 A5.2 5.2 0 0 0 11.5 12.6 L11.5 6.8 Z" fill="currentColor" fillOpacity="0.82" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-5 shrink-0">
      <rect x="2" y="6.5" width="9.5" height="9.5" rx="1.6" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="12.8" cy="7.4" r="5.2" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.75" />
      <rect x="8.1" y="7.1" width="3.3" height="4.8" rx="0.7" fill="var(--bg, #0f172a)" />
    </svg>
  );
}

/** Bold 20×20 (`size-5`) geometric SVG icons for the 6-button Align row (#371). */
function AlignIcon({ mode }: { readonly mode: AlignMode }) {
  if (mode === 'left') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <line x1="3" y1="2.5" x2="3" y2="17.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <rect x="6" y="4.5" width="11" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
        <rect x="6" y="11.5" width="7" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  if (mode === 'center-h') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <line x1="10" y1="2.5" x2="10" y2="17.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <rect x="4" y="4.5" width="12" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
        <rect x="6.5" y="11.5" width="7" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  if (mode === 'right') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <line x1="17" y1="2.5" x2="17" y2="17.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <rect x="3" y="4.5" width="11" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
        <rect x="7" y="11.5" width="7" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  if (mode === 'top') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <line x1="2.5" y1="3" x2="17.5" y2="3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <rect x="4.5" y="6" width="4" height="11" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
        <rect x="11.5" y="6" width="4" height="7" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  if (mode === 'center-v') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[20px] shrink-0">
        <line x1="2.5" y1="10" x2="17.5" y2="10" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        <rect x="4.5" y="4" width="4" height="12" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
        <rect x="11.5" y="6.5" width="4" height="7" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-5 shrink-0">
      <line x1="2.5" y1="17" x2="17.5" y2="17" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <rect x="4.5" y="3" width="4" height="11" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
      <rect x="11.5" y="7" width="4" height="7" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function TidyUpIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
      <rect x="2.5" y="5" width="4" height="10" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.7" />
      <rect x="8" y="5" width="4" height="10" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.7" />
      <rect x="13.5" y="5" width="4" height="10" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function OutlineStrokeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[18px] shrink-0">
      <path d="M3.5 14.5C6.5 6.5 13.5 13.5 16.5 5.5" stroke="currentColor" strokeWidth="5.2" strokeLinecap="round" strokeOpacity="0.28" />
      <path d="M3.5 14.5C6.5 6.5 13.5 13.5 16.5 5.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export interface SketchTransformPanelProps {
  readonly sketch: SketchState;
  readonly selectedShapeIndices: readonly number[];
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null) => void;
  readonly onChangeSelection: (indices: readonly number[]) => void;
  readonly onRequestPathEdit?: (index: number) => void;
  readonly onNotify?: (title: string, hint?: string) => void;
}

const ALIGN_ACTIONS: readonly { readonly id: AlignMode; readonly label: string; readonly glyph: string }[] = Object.freeze([
  Object.freeze({ id: 'left', label: 'Align Left', glyph: '⇤' }),
  Object.freeze({ id: 'center-h', label: 'Align Center H', glyph: '⇹' }),
  Object.freeze({ id: 'right', label: 'Align Right', glyph: '⇥' }),
  Object.freeze({ id: 'top', label: 'Align Top', glyph: '⤒' }),
  Object.freeze({ id: 'center-v', label: 'Align Center V', glyph: '⇳' }),
  Object.freeze({ id: 'bottom', label: 'Align Bottom', glyph: '⤓' }),
]);

function NumCell({
  label,
  ariaLabel,
  value,
  onCommit,
}: {
  readonly label: string;
  readonly ariaLabel: string;
  readonly value: number;
  readonly onCommit: (next: number) => void;
}) {
  const formatted = String(Math.round(value * 100) / 100);
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  const shown = draft && draft.base === formatted ? draft.text : formatted;
  const commit = () => {
    if (!draft || draft.base !== formatted) return;
    const n = Number(draft.text);
    setDraft(null);
    if (Number.isFinite(n)) onCommit(n);
  };
  return (
    <label className="flex items-center gap-1.5 rounded border border-border/60 bg-background/60 pl-2.5 pr-2 py-1 text-[12px]">
      <span className="w-5 shrink-0 font-mono text-muted-foreground">{label}</span>
      <Input
        type="number"
        step="any"
        aria-label={ariaLabel}
        value={shown}
        className="h-5 border-0 bg-transparent px-0.5 font-mono text-[13px] shadow-none focus-visible:ring-0"
        onChange={e => setDraft({ base: formatted, text: e.target.value })}
        onBlur={commit}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (isUndoRedoKeyEvent(e)) {
            setDraft(null);
            return;
          }
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(null);
          }
        }}
      />
    </label>
  );
}

const SHAPE_KIND_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  rectangle: 'sketch.shape.rectangle',
  circle: 'sketch.shape.circle',
  slot: 'sketch.shape.slot',
  polygon: 'sketch.shape.polygonShort',
  text: 'sketch.shape.text',
});

/**
 * Right Inspector 2D Transform + Align & Distribute + Corner R Panel (#103, #117).
 * Progressive disclosure: Transform shows for >= 1 selected shape; Align & Distribute
 * shows automatically when >= 2 shapes are selected (Distribute enabled for >= 3).
 */
export const SketchTransformPanel = memo(function SketchTransformPanel({
  sketch,
  selectedShapeIndices,
  onUpdateSketch,
  onChangeSelection,
  onRequestPathEdit,
  onNotify,
}: SketchTransformPanelProps) {
  const t = useStudioT();
  const shapes = getSketchShapes(sketch);
  const validIndices = selectedShapeIndices.filter(i => i >= 0 && i < shapes.length);
  const box = computeSelectionBounds(shapes, validIndices);
  const [angleDraft, setAngleDraft] = useState('0');
  const [smoothingDraft, setSmoothingDraft] = useState<{ readonly idx: number; readonly pct: number }>({ idx: -1, pct: 0 });
  const [scaleDraft, setScaleDraft] = useState('1.5');
  const scaleDraftRef = useRef(scaleDraft);
  scaleDraftRef.current = scaleDraft;
  const scaleBarRef = useRef<HTMLDivElement | null>(null);
  const scaleFocusToken = useSketchScaleFocusToken();
  const lastAppliedScaleSigRef = useRef<string | null>(null);
  const shapesSig = JSON.stringify(shapes);
  useEffect(() => {
    if (lastAppliedScaleSigRef.current !== null && shapesSig !== lastAppliedScaleSigRef.current) {
      lastAppliedScaleSigRef.current = null;
      setScaleDraft('1');
    }
  }, [shapesSig]);
  useEffect(() => {
    if (scaleFocusToken === 0) return;
    const bar = scaleBarRef.current;
    if (!bar) return;
    bar.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    const input = bar.querySelector<HTMLInputElement>('[data-sketch-scale-input="true"]');
    if (input) {
      input.focus();
      input.select?.();
    }
    const parsed = Number(scaleDraftRef.current);
    setLiveSketchScalePreviewFactor(Number.isFinite(parsed) && parsed > 0 && Math.abs(parsed - 1) > 1e-6 ? parsed : null);
  }, [scaleFocusToken]);
  useEffect(() => () => setLiveSketchScalePreviewFactor(null), []);
  const [cornerRadiusDraft, setCornerRadiusDraft] = useState<number | null>(null);
  const [activeApplyField, setActiveApplyField] = useState<'corner-radius' | 'scale' | 'unknown'>('unknown');
  const [outlineThickness, setOutlineThickness] = useState('2');
  const [outlineCap, setOutlineCap] = useState<StrokeCapStyle>('round');
  const [outlineJoin, setOutlineJoin] = useState<StrokeJoinStyle>('round');
  const [slotValidationError, setSlotValidationError] = useState<{ readonly owner: string; readonly message: string } | null>(null);
  const [boxDimValidationError, setBoxDimValidationError] = useState<string | null>(null);

  if (validIndices.length === 0 || !box) return null;

  const singleShape = validIndices.length === 1 ? shapes[validIndices[0]] : undefined;
  const isSingleCircle = singleShape?.kind === 'circle';
  const restoredSingleSlot = singleShape ? restoreNativeSlotShape(singleShape) : null;
  const singleSlot = restoredSingleSlot?.kind === 'slot' ? restoredSingleSlot : null;
  const updateSingleSlot = (updater: (slot: NonNullable<typeof singleSlot>) => NonNullable<typeof singleSlot>) => {
    if (!singleSlot || validIndices.length !== 1) return;
    const idx = validIndices[0];
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const rawTarget = cur[idx];
      const target = rawTarget ? restoreNativeSlotShape(rawTarget) : null;
      if (!target || target.kind !== 'slot') return prev;
      const nextSlot = updater(target);
      const nextShapes = cur.map((sh, i) => (i === idx ? nextSlot : sh));
      return applyShapesToSketch(prev, nextShapes, idx);
    });
  };
  const isSingleOpenPath = Boolean(
    singleShape &&
      ((singleShape.kind === 'polygon' && !singleShape.closed && singleShape.points.length >= 2) ||
        singleShape.kind === 'bezier'),
  );
  const cornerRadiusValue = singleShape ? readShapeCornerRadius(singleShape) : null;
  const activeSmoothingPct = validIndices.length === 1 && smoothingDraft.idx === validIndices[0] ? smoothingDraft.pct : 0;
  const singleKindKey = singleShape
    ? (singleShape.kind === 'polygon' && !singleShape.closed
        ? 'sketch.layers.itemPath'
        : SHAPE_KIND_KEYS[singleShape.kind])
    : undefined;
  const countLabel =
    validIndices.length === 1
      ? singleKindKey
        ? t(singleKindKey)
        : singleShape?.kind ?? 'Shape'
      : t('sketch.transform.shapesCount', { count: validIndices.length });

  const handleCornerRadiusCommit = (nextR: number) => {
    if (!singleShape || validIndices.length !== 1) return;
    setCornerRadiusDraft(nextR);
    setActiveApplyField('corner-radius');
    if (!Number.isFinite(nextR) || nextR <= 0) {
      onNotify?.(t('sketch.transform.cornerR'), t('sketch.transform.invalidRadius'));
      return;
    }
    const idx = validIndices[0];
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const target = cur[idx];
      if (!target) return prev;
      if (activeSmoothingPct > 0 && nextR >= 0.05) {
        const res = applyCornerSmoothingG2(target, nextR, activeSmoothingPct);
        if (!res.ok) return prev;
        const nextShapes = cur.map((sh, i) => (i === idx ? res.shape : sh));
        return applyShapesToSketch(prev, nextShapes, idx);
      }
      if (target.kind === 'rectangle') {
        const res = applyRectCornerRadius(target, nextR);
        if (!res.ok) return prev;
        const nextShapes = cur.map((sh, i) => (i === idx ? res.shape : sh));
        return applyShapesToSketch(prev, nextShapes, idx);
      }
      if (target.kind === 'polygon' && target.closed) {
        const res = applyPolygonAllCornerRadius(target, nextR);
        if (!res.ok) return prev;
        const nextShapes = cur.map((sh, i) => (i === idx ? res.shape : sh));
        return applyShapesToSketch(prev, nextShapes, idx);
      }
      return prev;
    });
  };

  const handleCornerSmoothingChange = (nextPct: number) => {
    if (!singleShape || validIndices.length !== 1) return;
    const idx = validIndices[0];
    const clampedPct = Math.max(0, Math.min(100, Math.round(nextPct)));
    const effectiveR =
      cornerRadiusValue && cornerRadiusValue > 0.05
        ? cornerRadiusValue
        : Math.max(1, Math.round(Math.min(box.width, box.height) * 0.2 * 10) / 10);
    setSmoothingDraft({ idx, pct: clampedPct });
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const target = cur[idx];
      if (!target) return prev;
      const res = applyCornerSmoothingG2(target, effectiveR, clampedPct);
      if (!res.ok) return prev;
      const nextShapes = cur.map((sh, i) => (i === idx ? res.shape : sh));
      return applyShapesToSketch(prev, nextShapes, idx);
    });
  };

  const preferredActiveIdx = validIndices[validIndices.length - 1];
  const isConstructionActive = isConstructionActiveForSelection(sketch, validIndices);
  const canEditSinglePath = Boolean(
    onRequestPathEdit &&
      validIndices.length === 1 &&
      singleShape &&
      (singleShape.kind === 'polygon' ||
        singleShape.kind === 'bezier' ||
        singleShape.kind === 'rectangle' ||
        singleShape.kind === 'circle' ||
        singleShape.kind === 'slot'),
  );

  const handleToggleConstruction = () => {
    let markedConstruction = false;
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const res = applyUnifiedConstructionToggle(prev, validIndices);
      markedConstruction = res.markedConstruction;
      return res.next;
    });
    onNotify?.(
      markedConstruction ? t('sketch.modify.toast.constructionOn') : t('sketch.modify.toast.constructionOff'),
    );
  };

  const handleDeleteSelected = () => {
    const count = validIndices.length;
    if (count === 0) return;
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const remaining = deleteSelectedShapes(cur, validIndices);
      const nextActive = remaining.length > 0 ? Math.min(validIndices[0], remaining.length - 1) : undefined;
      return applyShapesToSketch(prev, remaining, nextActive);
    });
    onChangeSelection([]);
    onNotify?.(
      count === 1 ? t('sketch.deleteShapes.doneOne') : t('sketch.deleteShapes.doneMany', { count }),
    );
  };

  const handleTidyUp = () => {
    const res = tidyUpShapes(shapes, validIndices);
    if (!res.ok) {
      onNotify?.(t('sketch.transform.tidyUp'), res.reason);
      return;
    }
    onUpdateSketch(prev => (prev ? applyShapesToSketch(prev, res.shapes, preferredActiveIdx) : prev));
    onNotify?.(t('sketch.transform.tidyUp'), `${res.layout} · ${Math.max(res.gapX, res.gapY)} mm`);
  };

  const handleApplyProportionalScale = (overrideFactor?: number) => {
    const factor = overrideFactor ?? Number(scaleDraft);
    const action = resolveSketchInspectorApply({
      activeField: overrideFactor !== undefined ? 'scale' : activeApplyField,
      cornerRadiusMm: cornerRadiusDraft ?? 0,
      scaleFactor: factor,
      defaultScaleFactor: 1.5,
    });
    if (action.kind === 'apply-corner-radius') {
      handleCornerRadiusCommit(action.radiusMm);
      onNotify?.(t('sketch.transform.cornerR'), `R ${action.radiusMm} mm`);
      setActiveApplyField('unknown');
      return;
    }
    if (action.kind === 'noop') {
      onNotify?.(
        action.reason === 'invalid-radius' ? t('sketch.transform.cornerR') : t('sketch.modify.scale'),
        action.reason === 'invalid-radius' ? t('sketch.transform.invalidRadius') : t('sketch.transform.identityScale'),
      );
      return;
    }
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const scaled = scaleShapesProportionally(cur, validIndices, action.factor);
      lastAppliedScaleSigRef.current = JSON.stringify(scaled);
      return applyShapesToSketch(prev, scaled, preferredActiveIdx);
    });
    setLiveSketchScalePreviewFactor(null);
    onNotify?.(t('sketch.modify.scale'), `${action.factor}×`);
    setActiveApplyField('unknown');
  };

  const handleApplyOutlineStroke = () => {
    if (!singleShape || validIndices.length !== 1) return;
    const idx = validIndices[0];
    const widthMm = Math.max(0.2, Number(outlineThickness) || 2);
    const res = outlineStrokeToClosedProfile(singleShape, {
      thicknessMm: widthMm,
      cap: outlineCap,
      join: outlineJoin,
    });
    if (!res.ok) {
      onNotify?.(t('sketch.outline.title'), res.reason);
      return;
    }
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const nextShapes = cur.map((sh, i) => (i === idx ? res.shape : sh));
      return applyShapesToSketch(prev, nextShapes, idx);
    });
    onNotify?.(t('sketch.outline.title'), `${widthMm} mm · ${res.areaMm2} mm²`);
  };

  const applyTransform = (patch: Parameters<typeof applyNumericBoxTransform>[2]) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const next = applyNumericBoxTransform(cur, validIndices, patch);
      return applyShapesToSketch(prev, next, preferredActiveIdx);
    });
  };

  const handleAlign = (mode: AlignMode) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      return applyShapesToSketch(prev, alignSelectedShapes(cur, validIndices, mode), preferredActiveIdx);
    });
    onNotify?.(`Aligned ${validIndices.length} shapes`, mode);
  };

  const handleDistribute = (axis: DistributeAxis) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      return applyShapesToSketch(prev, distributeSelectedShapes(cur, validIndices, axis), preferredActiveIdx);
    });
    onNotify?.(`Distributed ${validIndices.length} shapes`, axis === 'horizontal' ? 'Equal horizontal gap' : 'Equal vertical gap');
  };

  const handleFlip = (axis: 'horizontal' | 'vertical') => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      return applyShapesToSketch(prev, flipSelectedShapes(cur, validIndices, axis), preferredActiveIdx);
    });
  };

  const handleDuplicate = () => {
    let appended: number[] = [];
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const cloned = cloneSelectedShapes(cur, validIndices, 10, -10);
      appended = cloned.newIndices;
      const nextActive = cloned.newIndices[cloned.newIndices.length - 1] ?? preferredActiveIdx;
      return applyShapesToSketch(prev, cloned.shapes, nextActive);
    });
    if (appended.length > 0) onChangeSelection(appended);
  };

  const selectedClosedIndices = validIndices.filter(i => isClosedBooleanShape(shapes[i]));
  const selectedClosedCount = selectedClosedIndices.length;
  const canQuickSlice = canSliceSketchShapes(shapes, validIndices);

  const handleQuickBoolean = (op: SketchBooleanOp) => {
    if (selectedClosedCount < 2) return;
    const res = flattenSketchBooleanGroup(sketch, {
      id: `quick-${op}-${selectedClosedIndices.join('-')}`,
      op,
      sourceIndices: selectedClosedIndices,
      active: true,
    }, { preserveSourcesAsConstruction: true });
    if (!res.ok) {
      onNotify?.(t('sketch.booleans.title'), res.reason);
      return;
    }
    onUpdateSketch(() => res.next);
    const nextShapes = getSketchShapes(res.next);
    if (nextShapes.length > 0) onChangeSelection([nextShapes.length - 1]);
    onNotify?.(t('sketch.booleans.title'), `${t(`sketch.booleans.${op}` as StudioI18nKey)} (${res.flattenedCount})`);
  };

  const handleQuickSlice = () => {
    const res = applySliceToSketchState(sketch, validIndices);
    if (!res.ok) {
      onNotify?.(
        t('sketch.booleans.slice'),
        res.reasonCode === 'need-shapes' ? t('sketch.slice.needShapes') : t('sketch.slice.noSplit'),
      );
      return;
    }
    onUpdateSketch(() => res.next);
    if (res.newIndices.length > 0) onChangeSelection(res.newIndices);
    onNotify?.(t('sketch.booleans.slice'), t('sketch.slice.doneDesc', { count: res.pieces.length }));
  };

  const commitAngle = () => {
    const deg = Number(angleDraft);
    setAngleDraft('0');
    if (Number.isFinite(deg) && Math.abs(deg) > 1e-3) {
      applyTransform({ rotationDeg: deg });
    }
  };

  return (
    <section
      className="card props mb-2 flex flex-col gap-2"
      aria-label="2D Sketch Transform and Alignment"
      data-sketch-transform-panel="true"
    >
      <div className="card-title flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{t('sketch.transform.title')}</span>
          <Badge variant="secondary" className="text-[12px]">
            {countLabel}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1" data-sketch-transform-quick-actions="true">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={isConstructionActive}
            aria-label={t('sketch.dock.guideShort')}
            title={`${t('sketch.dock.guideShort')} (X)`}
            data-sketch-transform-construction="true"
            className={`h-[26px] rounded px-1.5 text-[12px] ${
              isConstructionActive
                ? 'border border-amber-500/70 bg-amber-500/18 font-semibold text-amber-400 hover:bg-amber-500/25'
                : 'border border-border/60 text-muted-foreground hover:text-foreground'
            }`}
            onClick={handleToggleConstruction}
          >
            {t('sketch.dock.guideShort')}
          </Button>
          {canEditSinglePath && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-label={t('sketch.ctx.editPath')}
              title={t('sketch.ctx.editPath')}
              data-sketch-transform-edit-path="true"
              className="h-[26px] rounded px-1.5 text-[12px]"
              onClick={() => onRequestPathEdit?.(validIndices[0])}
            >
              {t('sketch.ctx.editPath')}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('sketch.ctx.delete')}
            title={`${t('sketch.ctx.delete')} (⌫)`}
            data-sketch-transform-delete="true"
            className="h-[26px] rounded border border-border/60 px-1.5 text-[12px] text-muted-foreground hover:border-destructive/60 hover:text-destructive"
            onClick={handleDeleteSelected}
          >
            {t('sketch.ctx.delete')}
          </Button>
        </div>
      </div>

      {validIndices.length >= 2 && (
        <div
          className="flex flex-col gap-1 border-b border-border/60 pb-2"
          data-sketch-align-bar="true"
        >
          <span className="text-[12px] font-medium text-muted-foreground">{t('sketch.transform.alignDistribute')}</span>
          <div className="grid grid-cols-6 gap-1">
            {ALIGN_ACTIONS.map(action => (
              <Button
                key={action.id}
                type="button"
                size="xs"
                variant="outline"
                className="h-[32px] rounded-md px-0"
                aria-label={action.label}
                title={action.label}
                data-sketch-align={action.id}
                onClick={() => handleAlign(action.id)}
              >
                <AlignIcon mode={action.id} />
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-[30px] text-[12px]"
              disabled={validIndices.length < 3}
              data-sketch-distribute="horizontal"
              onClick={() => handleDistribute('horizontal')}
            >
              {t('sketch.transform.distributeH')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-[30px] text-[12px]"
              disabled={validIndices.length < 3}
              data-sketch-distribute="vertical"
              onClick={() => handleDistribute('vertical')}
            >
              {t('sketch.transform.distributeV')}
            </Button>
          </div>
          {validIndices.length >= 3 && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-[32px] w-full gap-1.5 rounded-md text-[13px] font-medium"
              data-sketch-tidy-up="true"
              onClick={handleTidyUp}
            >
              <TidyUpIcon />
              <span>{t('sketch.transform.tidyUp')}</span>
            </Button>
          )}
          <div className="grid grid-cols-5 gap-1 pt-1" data-transform-boolean-bar="true" role="group" aria-label={t('sketch.booleans.title')}>
            {QUICK_BOOLEAN_OPS.map(({ op, labelKey }) => (
              <Button
                key={op}
                type="button"
                size="xs"
                variant="outline"
                disabled={selectedClosedCount < 2}
                className="h-[32px] rounded-md px-0"
                title={t(labelKey)}
                aria-label={t(labelKey)}
                data-transform-boolean={op}
                onClick={() => handleQuickBoolean(op)}
              >
                <CompactBooleanIcon op={op} />
              </Button>
            ))}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!canQuickSlice}
              className="h-[32px] rounded-md px-0"
              title={`${t('sketch.booleans.slice')} (${formatOsShortcut('⇧⌘X')})`}
              aria-label={t('sketch.booleans.slice')}
              data-transform-boolean="slice"
              onClick={handleQuickSlice}
            >
              <SliceKnifeIcon />
            </Button>
          </div>
        </div>
      )}

      {singleSlot ? (
        (() => {
          const slotLen = Math.round(Math.hypot(singleSlot.b[0] - singleSlot.a[0], singleSlot.b[1] - singleSlot.a[1]) * 1000) / 1000;
          const slotAng = Math.round(((Math.atan2(singleSlot.b[1] - singleSlot.a[1], singleSlot.b[0] - singleSlot.a[0]) * 180) / Math.PI) * 100) / 100;
          const slotWid = Math.round(singleSlot.r * 2 * 1000) / 1000;
          const slotOwnerKey = `${validIndices[0]}:${singleSlot.a[0]},${singleSlot.a[1]}:${singleSlot.b[0]},${singleSlot.b[1]}:${singleSlot.r}`;
          const activeSlotError = slotValidationError?.owner === slotOwnerKey ? slotValidationError.message : null;
          return (
            <div className="flex flex-col gap-1.5" data-sketch-slot-params="true">
              <div className="grid grid-cols-2 gap-1.5">
                <NumCell
                  label="X₁"
                  ariaLabel={t('sketch.field.centreX')}
                  value={Math.round(singleSlot.a[0] * 1000) / 1000}
                  onCommit={x => { setSlotValidationError(null); updateSingleSlot(s => slotCentre(s, 0, x)); }}
                />
                <NumCell
                  label="Y₁"
                  ariaLabel={t('sketch.field.centreY')}
                  value={Math.round(singleSlot.a[1] * 1000) / 1000}
                  onCommit={y => { setSlotValidationError(null); updateSingleSlot(s => slotCentre(s, 1, y)); }}
                />
                <NumCell
                  label="L"
                  ariaLabel={t('sketch.field.length')}
                  value={slotLen}
                  onCommit={len => {
                    if (!Number.isFinite(len) || len <= 0) {
                      setSlotValidationError({ owner: slotOwnerKey, message: t('sketch.validation.slotLengthPositive') });
                      onNotify?.(t('sketch.validation.slotLengthPositive'));
                      return;
                    }
                    setSlotValidationError(null);
                    updateSingleSlot(s => slotEndpoint(s, Math.max(0.01, len), slotAng));
                  }}
                />
                <NumCell
                  label="W"
                  ariaLabel={t('sketch.field.width')}
                  value={slotWid}
                  onCommit={w => {
                    if (!Number.isFinite(w) || w <= 0) {
                      setSlotValidationError({ owner: slotOwnerKey, message: t('sketch.validation.slotWidthPositive') });
                      onNotify?.(t('sketch.validation.slotWidthPositive'));
                      return;
                    }
                    setSlotValidationError(null);
                    updateSingleSlot(s => slotWidth(s, Math.max(0.02, w)));
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <NumCell
                  label="R"
                  ariaLabel={t('sketch.field.radius')}
                  value={Math.round(singleSlot.r * 1000) / 1000}
                  onCommit={r => {
                    if (!Number.isFinite(r) || r <= 0) {
                      setSlotValidationError({ owner: slotOwnerKey, message: t('sketch.validation.slotWidthPositive') });
                      onNotify?.(t('sketch.validation.slotWidthPositive'));
                      return;
                    }
                    setSlotValidationError(null);
                    updateSingleSlot(s => slotWidth(s, Math.max(0.02, r * 2)));
                  }}
                />
                <NumCell
                  label="∠°"
                  ariaLabel={t('sketch.field.angle')}
                  value={slotAng}
                  onCommit={deg => { setSlotValidationError(null); updateSingleSlot(s => slotEndpoint(s, slotLen, deg)); }}
                />
              </div>
              {activeSlotError && (
                <div
                  role="alert"
                  data-sketch-slot-validation-error="true"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11.5px] text-destructive"
                >
                  {activeSlotError}
                </div>
              )}
            </div>
          );
        })()
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <NumCell
              label="X"
              ariaLabel={t('skt.centerX')}
              value={box.cx}
              onCommit={cx => { setBoxDimValidationError(null); applyTransform({ cx }); }}
            />
            <NumCell
              label="Y"
              ariaLabel={t('skt.centerY')}
              value={box.cy}
              onCommit={cy => { setBoxDimValidationError(null); applyTransform({ cy }); }}
            />
            <NumCell
              label={isSingleCircle ? 'Ø' : 'W'}
              ariaLabel={isSingleCircle ? t('skt.circleDia') : t('skt.width')}
              value={box.width}
              onCommit={width => {
                if (!Number.isFinite(width) || width <= 0) {
                  const msg = t('sketch.validation.dimensionPositive');
                  setBoxDimValidationError(msg);
                  onNotify?.(msg);
                  return;
                }
                setBoxDimValidationError(null);
                applyTransform(isSingleCircle ? { width, height: width } : { width });
              }}
            />
            <NumCell
              label="H"
              ariaLabel={t('skt.height')}
              value={box.height}
              onCommit={height => {
                if (!Number.isFinite(height) || height <= 0) {
                  const msg = t('sketch.validation.dimensionPositive');
                  setBoxDimValidationError(msg);
                  onNotify?.(msg);
                  return;
                }
                setBoxDimValidationError(null);
                applyTransform(isSingleCircle ? { width: height, height } : { height });
              }}
            />
          </div>
          {boxDimValidationError && (
            <div
              role="alert"
              data-sketch-dim-validation-error="true"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[12px] text-destructive"
            >
              {boxDimValidationError}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <div className={cornerRadiusValue !== null ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col'}>
          <label className="flex items-center gap-1 rounded border border-border/60 bg-background/60 px-2 py-1 text-[12px]">
            <span className="shrink-0 font-mono text-muted-foreground">∠°</span>
            <Input
              type="number"
              step={15}
              aria-label={t('skt.rotateDeg')}
              value={angleDraft}
              className="h-5 min-w-0 flex-1 border-0 bg-transparent px-0.5 font-mono text-[13px] shadow-none focus-visible:ring-0"
              onChange={e => setAngleDraft(e.target.value)}
              onBlur={commitAngle}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitAngle();
                }
              }}
            />
          </label>
          {cornerRadiusValue !== null && (
            <div data-sketch-corner-radius="true" onFocusCapture={() => setActiveApplyField('corner-radius')}>
              <NumCell
                label="R"
                ariaLabel={t('sketch.transform.cornerR')}
                value={cornerRadiusValue}
                onCommit={handleCornerRadiusCommit}
              />
            </div>
          )}
        </div>
        {cornerRadiusValue !== null && cornerRadiusValue > 0 && (
          <div
            className="flex flex-col gap-1 rounded-md border border-border/60 bg-background/50 px-2 py-1.5"
            data-corner-smoothing-control="true"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[12px] font-medium text-muted-foreground">
                {t('sketch.transform.smoothing')} · <span className="font-mono text-foreground">{activeSmoothingPct}%</span>
              </span>
            </div>
            <Slider
              aria-label={t('sketch.transform.smoothing')}
              min={0}
              max={100}
              step={5}
              value={activeSmoothingPct}
              data-corner-smoothing-slider="true"
              onValueChange={handleCornerSmoothingChange}
            />
          </div>
        )}
        {/* Proportional Scale (K) compact factor row (#119, #1817) — live canvas preview while typing, commits on Enter or step */}
        <div ref={scaleBarRef} className="flex items-center gap-1" data-sketch-scale-bar="true">
          <CadPrefixUnitInput
            prefixLabel={t('sketch.transform.scaleFactor')}
            unit="×"
            type="number"
            step={0.1}
            min={0.1}
            max={50}
            aria-label={t('sketch.modify.scale')}
            value={scaleDraft}
            data-sketch-scale-input="true"
            onFocus={() => {
              setActiveApplyField('scale');
              const parsed = Number(scaleDraft);
              setLiveSketchScalePreviewFactor(Number.isFinite(parsed) && parsed > 0 && Math.abs(parsed - 1) > 1e-6 ? parsed : null);
            }}
            onBlur={() => setLiveSketchScalePreviewFactor(null)}
            onStep={delta => {
              const base = Number.isFinite(Number(scaleDraft)) && Number(scaleDraft) > 0 ? Number(scaleDraft) : 1;
              const next = Math.max(0.1, Math.min(50, Math.round((base + delta * 0.1) * 100) / 100));
              setActiveApplyField('scale');
              setScaleDraft(String(next));
              setLiveSketchScalePreviewFactor(null);
              handleApplyProportionalScale(next);
            }}
            onChange={e => {
              const nextText = e.target.value;
              setActiveApplyField('scale');
              setScaleDraft(nextText);
              const parsed = Number(nextText);
              setLiveSketchScalePreviewFactor(Number.isFinite(parsed) && parsed > 0 && Math.abs(parsed - 1) > 1e-6 ? parsed : null);
            }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.stopPropagation();
              if (e.key === 'Escape') {
                setLiveSketchScalePreviewFactor(null);
                (e.currentTarget as HTMLInputElement).blur();
                return;
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyProportionalScale();
              }
            }}
          />
        </div>
        {/* Inline Outline Stroke (⇧⌘O) controls for selected open path (#119, #139, #389) */}
        {isSingleOpenPath && (
          <div
            className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/50 p-2.5"
            data-sketch-outline-stroke-panel="true"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[12.5px] font-semibold text-foreground">{t('sketch.outline.title')}</span>
              <ShortcutKeys keys="⇧⌘O" />
            </div>
            <label className="flex h-[32px] items-center gap-2 rounded-md border border-border/70 bg-background/75 px-2.5 text-[12.5px]">
              <span className="shrink-0 font-medium text-muted-foreground">{t('sketch.outline.thickness')}</span>
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('sketch.outline.thickness')}
                value={outlineThickness}
                className="h-full min-w-0 flex-1 border-0 bg-transparent px-0 text-right font-mono text-[13px] text-foreground shadow-none focus-visible:ring-0"
                data-outline-stroke-width="true"
                onChange={e => setOutlineThickness(e.target.value)}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.stopPropagation();
                  if (e.key === 'Enter') handleApplyOutlineStroke();
                }}
              />
              <span className="shrink-0 font-mono text-[12px] text-muted-foreground">mm</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-[11.5px] font-medium text-muted-foreground">{t('sketch.outline.capLabel')}</span>
                <div
                  className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
                  role="radiogroup"
                  aria-label={t('sketch.outline.capLabel')}
                >
                  <Button
                    type="button"
                    size="xs"
                    role="radio"
                    aria-checked={outlineCap === 'round'}
                    variant="ghost"
                    className={`h-[28px] gap-1 rounded px-1.5 text-[12px] ${
                      outlineCap === 'round'
                        ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
                        : 'border border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                    data-outline-stroke-cap="round"
                    onClick={() => setOutlineCap('round')}
                  >
                    <svg viewBox="0 0 16 12" fill="none" aria-hidden="true" className="h-3 w-3.5 shrink-0">
                      <path d="M2 2.5H9.5C11.7 2.5 13.5 4.1 13.5 6C13.5 7.9 11.7 9.5 9.5 9.5H2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                    <span>{t('sketch.outline.roundShort')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    role="radio"
                    aria-checked={outlineCap === 'flat'}
                    variant="ghost"
                    className={`h-[28px] gap-1 rounded px-1.5 text-[12px] ${
                      outlineCap === 'flat'
                        ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
                        : 'border border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                    data-outline-stroke-cap="flat"
                    onClick={() => setOutlineCap('flat')}
                  >
                    <svg viewBox="0 0 16 12" fill="none" aria-hidden="true" className="h-3 w-3.5 shrink-0">
                      <path d="M2 2.5H13V9.5H2" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="miter" />
                    </svg>
                    <span>{t('sketch.outline.flatShort')}</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11.5px] font-medium text-muted-foreground">{t('sketch.outline.joinLabel')}</span>
                <div
                  className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
                  role="radiogroup"
                  aria-label={t('sketch.outline.joinLabel')}
                >
                  <Button
                    type="button"
                    size="xs"
                    role="radio"
                    aria-checked={outlineJoin === 'round'}
                    variant="ghost"
                    className={`h-[28px] gap-1 rounded px-1.5 text-[12px] ${
                      outlineJoin === 'round'
                        ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
                        : 'border border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                    data-outline-stroke-join="round"
                    onClick={() => setOutlineJoin('round')}
                  >
                    <svg viewBox="0 0 14 14" fill="none" aria-hidden="true" className="h-3 w-3 shrink-0">
                      <path d="M3 11V7C3 4.8 4.8 3 7 3H11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    </svg>
                    <span>{t('sketch.outline.roundShort')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    role="radio"
                    aria-checked={outlineJoin === 'miter'}
                    variant="ghost"
                    className={`h-[28px] gap-1 rounded px-1.5 text-[12px] ${
                      outlineJoin === 'miter'
                        ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
                        : 'border border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                    data-outline-stroke-join="miter"
                    onClick={() => setOutlineJoin('miter')}
                  >
                    <svg viewBox="0 0 14 14" fill="none" aria-hidden="true" className="h-3 w-3 shrink-0">
                      <path d="M3 11V3H11" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="miter" />
                    </svg>
                    <span>{t('sketch.outline.miterShort')}</span>
                  </Button>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between px-0.5 text-[11.5px] text-muted-foreground" data-outline-stroke-spec="true">
              <span>
                {outlineThickness || '2'} mm · {outlineCap === 'round' ? t('sketch.outline.capRound') : t('sketch.outline.capFlat')} · {outlineJoin === 'round' ? t('sketch.outline.joinRound') : t('sketch.outline.joinMiter')}
              </span>
            </div>
            <Button
              type="button"
              size="xs"
              variant="default"
              className="h-[34px] w-full gap-1.5 rounded-md text-[13px] font-medium"
              data-sketch-outline-stroke-apply="true"
              onClick={handleApplyOutlineStroke}
            >
              <OutlineStrokeIcon />
              <span>{t('sketch.outline.apply')}</span>
            </Button>
          </div>
        )}
        <div className="grid grid-cols-3 gap-1">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-[30px] px-1 text-[12px]"
            aria-label={t('skt.flipHAria')}
            title={t('skt.flipHTip')}
            data-sketch-flip="horizontal"
            onClick={() => handleFlip('horizontal')}
          >
            {t('sketch.transform.flipH')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-[30px] px-1 text-[12px]"
            aria-label={t('skt.flipVAria')}
            title={t('skt.flipVTip')}
            data-sketch-flip="vertical"
            onClick={() => handleFlip('vertical')}
          >
            {t('sketch.transform.flipV')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[30px] px-1 text-[12px]"
            aria-label={t('skt.dupAria')}
            title={t('skt.dupTip')}
            data-sketch-duplicate="true"
            onClick={handleDuplicate}
          >
            {t('sketch.transform.dup')}
          </Button>
        </div>
      </div>
    </section>
  );
});
