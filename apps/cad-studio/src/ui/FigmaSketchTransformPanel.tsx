import { memo, useState } from 'react';
import type { SketchState } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  alignSelectedShapes,
  applyNumericBoxTransform,
  applyShapesToSketch,
  cloneSelectedShapes,
  computeSelectionBounds,
  distributeSelectedShapes,
  flipSelectedShapes,
  getSketchShapes,
  type AlignMode,
  type DistributeAxis,
} from '../sketch/figma2dTransform';
import {
  applyPolygonAllCornerRadius,
  applyRectCornerRadius,
  readShapeCornerRadius,
} from '../sketch/sketchUxV2';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface FigmaSketchTransformPanelProps {
  readonly sketch: SketchState;
  readonly selectedShapeIndices: readonly number[];
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null) => void;
  readonly onChangeSelection: (indices: readonly number[]) => void;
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
    <label className="flex items-center gap-1 rounded border border-border/60 bg-background/60 px-1.5 py-0.5 text-[10.5px]">
      <span className="w-3.5 shrink-0 font-mono text-muted-foreground">{label}</span>
      <Input
        type="number"
        step="any"
        aria-label={ariaLabel}
        value={shown}
        className="h-5 border-0 bg-transparent px-0.5 font-mono text-[11px] shadow-none focus-visible:ring-0"
        onChange={e => setDraft({ base: formatted, text: e.target.value })}
        onBlur={commit}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
 * Figma-style Right Inspector Transform + Align & Distribute + Corner R Panel (#103, #117).
 * Progressive disclosure: Transform shows for >= 1 selected shape; Align & Distribute
 * shows automatically when >= 2 shapes are selected (Distribute enabled for >= 3).
 */
export const FigmaSketchTransformPanel = memo(function FigmaSketchTransformPanel({
  sketch,
  selectedShapeIndices,
  onUpdateSketch,
  onChangeSelection,
  onNotify,
}: FigmaSketchTransformPanelProps) {
  const t = useStudioT();
  const shapes = getSketchShapes(sketch);
  const validIndices = selectedShapeIndices.filter(i => i >= 0 && i < shapes.length);
  const box = computeSelectionBounds(shapes, validIndices);
  const [angleDraft, setAngleDraft] = useState('0');

  if (validIndices.length === 0 || !box) return null;

  const singleShape = validIndices.length === 1 ? shapes[validIndices[0]] : undefined;
  const isSingleCircle = singleShape?.kind === 'circle';
  const cornerRadiusValue = singleShape ? readShapeCornerRadius(singleShape) : null;
  const singleKindKey = singleShape ? SHAPE_KIND_KEYS[singleShape.kind] : undefined;
  const countLabel =
    validIndices.length === 1
      ? singleKindKey
        ? t(singleKindKey)
        : singleShape?.kind ?? 'Shape'
      : t('sketch.transform.shapesCount', { count: validIndices.length });

  const handleCornerRadiusCommit = (nextR: number) => {
    if (!singleShape || validIndices.length !== 1) return;
    const idx = validIndices[0];
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const target = cur[idx];
      if (!target) return prev;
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

  const applyTransform = (patch: Parameters<typeof applyNumericBoxTransform>[2]) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const next = applyNumericBoxTransform(cur, validIndices, patch);
      return applyShapesToSketch(prev, next);
    });
  };

  const handleAlign = (mode: AlignMode) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      return applyShapesToSketch(prev, alignSelectedShapes(cur, validIndices, mode));
    });
    onNotify?.(`Aligned ${validIndices.length} shapes`, mode);
  };

  const handleDistribute = (axis: DistributeAxis) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      return applyShapesToSketch(prev, distributeSelectedShapes(cur, validIndices, axis));
    });
    onNotify?.(`Distributed ${validIndices.length} shapes`, axis === 'horizontal' ? 'Equal horizontal gap' : 'Equal vertical gap');
  };

  const handleFlip = (axis: 'horizontal' | 'vertical') => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      return applyShapesToSketch(prev, flipSelectedShapes(cur, validIndices, axis));
    });
  };

  const handleDuplicate = () => {
    let appended: number[] = [];
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const cloned = cloneSelectedShapes(cur, validIndices, 10, -10);
      appended = cloned.newIndices;
      return applyShapesToSketch(prev, cloned.shapes);
    });
    if (appended.length > 0) onChangeSelection(appended);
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
      aria-label="Figma 2D Transform and Alignment"
      data-figma-transform-panel="true"
    >
      <div className="card-title flex items-center justify-between gap-2">
        <span>{t('sketch.transform.title')}</span>
        <Badge variant="secondary" className="text-[10px]">
          {countLabel}
        </Badge>
      </div>

      {validIndices.length >= 2 && (
        <div
          className="flex flex-col gap-1 border-b border-border/60 pb-2"
          data-figma-align-bar="true"
        >
          <span className="text-[10px] font-medium text-muted-foreground">{t('sketch.transform.alignDistribute')}</span>
          <div className="grid grid-cols-6 gap-1">
            {ALIGN_ACTIONS.map(action => (
              <Button
                key={action.id}
                type="button"
                size="xs"
                variant="outline"
                className="h-6 px-0 text-xs"
                aria-label={action.label}
                title={action.label}
                data-figma-align={action.id}
                onClick={() => handleAlign(action.id)}
              >
                {action.glyph}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 text-[10.5px]"
              disabled={validIndices.length < 3}
              data-figma-distribute="horizontal"
              onClick={() => handleDistribute('horizontal')}
            >
              {t('sketch.transform.distributeH')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 text-[10.5px]"
              disabled={validIndices.length < 3}
              data-figma-distribute="vertical"
              onClick={() => handleDistribute('vertical')}
            >
              {t('sketch.transform.distributeV')}
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <NumCell
          label="X"
          ariaLabel="Selection center X mm"
          value={box.cx}
          onCommit={cx => applyTransform({ cx })}
        />
        <NumCell
          label="Y"
          ariaLabel="Selection center Y mm"
          value={box.cy}
          onCommit={cy => applyTransform({ cy })}
        />
        <NumCell
          label={isSingleCircle ? 'Ø' : 'W'}
          ariaLabel={isSingleCircle ? 'Circle diameter mm' : 'Selection width mm'}
          value={box.width}
          onCommit={width => applyTransform(isSingleCircle ? { width, height: width } : { width })}
        />
        <NumCell
          label="H"
          ariaLabel="Selection height mm"
          value={box.height}
          onCommit={height => applyTransform(isSingleCircle ? { width: height, height } : { height })}
        />
      </div>

      <div className="flex flex-col gap-1">
        <div className={cornerRadiusValue !== null ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col'}>
          <label className="flex items-center gap-1 rounded border border-border/60 bg-background/60 px-1.5 py-0.5 text-[10.5px]">
            <span className="shrink-0 font-mono text-muted-foreground">∠°</span>
            <Input
              type="number"
              step={15}
              aria-label="Rotate selection degrees"
              value={angleDraft}
              className="h-5 min-w-0 flex-1 border-0 bg-transparent px-0.5 font-mono text-[11px] shadow-none focus-visible:ring-0"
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
            <div data-sketch-corner-radius="true">
              <NumCell
                label="R"
                ariaLabel={t('sketch.transform.cornerR')}
                value={cornerRadiusValue}
                onCommit={handleCornerRadiusCommit}
              />
            </div>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-6 px-1 text-[10.5px]"
            aria-label="Flip Horizontal (Shift+H)"
            title="Flip Horizontal (⇧H)"
            data-figma-flip="horizontal"
            onClick={() => handleFlip('horizontal')}
          >
            {t('sketch.transform.flipH')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-6 px-1 text-[10.5px]"
            aria-label="Flip Vertical (Shift+V)"
            title="Flip Vertical (⇧V)"
            data-figma-flip="vertical"
            onClick={() => handleFlip('vertical')}
          >
            {t('sketch.transform.flipV')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-6 px-1 text-[10.5px]"
            aria-label="Duplicate selection (Cmd+D)"
            title="Duplicate (⌘D)"
            data-figma-duplicate="true"
            onClick={handleDuplicate}
          >
            {t('sketch.transform.dup')}
          </Button>
        </div>
      </div>
    </section>
  );
});
