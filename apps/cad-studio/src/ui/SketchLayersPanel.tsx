import { memo, useMemo } from 'react';
import { arcOf, evaluateEquationCurveShape, wellFormedEquationCurve, type P2, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  activateSelectedShapeInSketch,
  applyShapesToSketch,
  computeShapeBounds,
  deleteSelectedShapes,
  getSketchShapes,
} from '../sketch/sketch2dTransform';
import { restoreNativeSlotShape } from '../sketch/restoreNativeSlots';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export type SketchLayerGroupKind = 'closed' | 'open';

export type SketchLayerGlyphKind = 'rectangle' | 'circle' | 'arc' | 'slot' | 'polygon' | 'path' | 'bezier' | 'text';

export interface SketchLayerEntry {
  readonly index: number;
  readonly shape: SketchShape;
  readonly group: SketchLayerGroupKind;
  readonly glyph: SketchLayerGlyphKind;
  readonly labelKey: StudioMessageKey;
  readonly ordinal: number;
  readonly customName?: string;
  readonly summaryText: string;
  readonly ptsCount?: number;
  readonly isConstruction: boolean;
}

export interface ReferenceCanvasLayerItem {
  readonly id: string;
  readonly name: string;
  readonly visible?: boolean;
  readonly opacity?: number;
}

export interface SketchLayersPanelProps {
  readonly sketch: SketchState;
  readonly parameters?: Readonly<Record<string, number>>;
  readonly selectedShapeIndices: readonly number[];
  readonly hoveredShapeIndex: number | null;
  readonly referenceImages?: readonly ReferenceCanvasLayerItem[];
  readonly onChangeSelectedShapes: (indices: readonly number[]) => void;
  readonly onHoverShape: (index: number | null) => void;
  readonly onRequestPathEdit: (index: number) => void;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  readonly onSelectSketchTool?: (tool: 'select') => void;
  readonly onNotify?: (title: string, hint?: string) => void;
}

/**
 * Exact analytic check that a 4-vertex closed polygon is a true non-self-intersecting rectangle
 * (4 non-degenerate edges, all 4 consecutive angles orthogonal within tolerance, and all 4 corner
 * cross products sharing the same non-zero winding sign — rejects bowties/figure-8s, #1866).
 */
export function isTrueRectanglePolygon(points: readonly (readonly [number, number])[]): boolean {
  if (points.length !== 4) return false;
  let windingSign = 0;
  for (let i = 0; i < 4; i++) {
    const prev = points[(i + 3) % 4];
    const curr = points[i];
    const next = points[(i + 1) % 4];
    const e1x = curr[0] - prev[0];
    const e1y = curr[1] - prev[1];
    const e2x = next[0] - curr[0];
    const e2y = next[1] - curr[1];
    const len1 = Math.hypot(e1x, e1y);
    const len2 = Math.hypot(e2x, e2y);
    if (!Number.isFinite(len1) || !Number.isFinite(len2) || len1 < 1e-4 || len2 < 1e-4) return false;
    const dot = (e1x * e2x + e1y * e2y) / (len1 * len2);
    if (Math.abs(dot) > 1e-2) return false;
    const cross = e1x * e2y - e1y * e2x;
    if (Math.abs(cross) < 1e-6 * len1 * len2) return false;
    const sign = cross > 0 ? 1 : -1;
    if (windingSign === 0) windingSign = sign;
    else if (windingSign !== sign) return false;
  }
  return windingSign !== 0;
}

function round1(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * Pure classification & summary builder for the 2D Sketch Elements / Layers list (#126).
 * Groups every shape into `closed` (Closed Shapes) or `open` (Open Paths & Construction Guides)
 * with friendly localized keys and dimension/vertex summaries.
 */
export function classifySketchLayerItems(
  shapes: readonly SketchShape[],
  parameters: Readonly<Record<string, number>> = {},
): readonly SketchLayerEntry[] {
  const counters: Record<string, number> = {};
  const nextOrd = (key: string) => {
    counters[key] = (counters[key] ?? 0) + 1;
    return counters[key];
  };

  return shapes.map((rawShape, index): SketchLayerEntry => {
    const shape = restoreNativeSlotShape(rawShape) ?? rawShape;
    const isConstruction = Boolean(shape.construction);
    const bounds = computeShapeBounds(shape);

    if (shape.kind === 'rectangle') {
      const w = bounds ? round1(bounds.width) : '0';
      const h = bounds ? round1(bounds.height) : '0';
      return {
        index,
        shape,
        group: isConstruction ? 'open' : 'closed',
        glyph: 'rectangle',
        labelKey: 'sketch.shape.rectangle',
        ordinal: nextOrd('rectangle'),
        summaryText: `${w}×${h}`,
        isConstruction,
      };
    }

    if (shape.kind === 'circle') {
      return {
        index,
        shape,
        group: isConstruction ? 'open' : 'closed',
        glyph: 'circle',
        labelKey: 'sketch.shape.circle',
        ordinal: nextOrd('circle'),
        summaryText: `Ø${round1(shape.r * 2)}`,
        isConstruction,
      };
    }

    if (shape.kind === 'slot') {
      const len = Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]);
      return {
        index,
        shape,
        group: isConstruction ? 'open' : 'closed',
        glyph: 'slot',
        labelKey: 'sketch.shape.slot',
        ordinal: nextOrd('slot'),
        summaryText: `${round1(len)}×${round1(shape.r * 2)}`,
        isConstruction,
      };
    }

    if (shape.kind === 'text') {
      const trimmed = shape.text.trim();
      return {
        index,
        shape,
        group: isConstruction ? 'open' : 'closed',
        glyph: 'text',
        labelKey: 'sketch.shape.text',
        ordinal: nextOrd('text'),
        customName: trimmed ? `"${trimmed.slice(0, 14)}"` : undefined,
        summaryText: `${round1(shape.size)} mm`,
        isConstruction,
      };
    }

    if (shape.kind === 'bezier') {
      return {
        index,
        shape,
        group: 'open',
        glyph: 'bezier',
        labelKey: 'sketch.layers.itemCurve',
        ordinal: nextOrd('bezier'),
        summaryText: '',
        ptsCount: shape.poles.length,
        isConstruction,
      };
    }

    if (shape.kind === 'equation-curve') {
      const isClosedEquation = !isConstruction
        && wellFormedEquationCurve(shape)
        && (() => {
          const ev = evaluateEquationCurveShape(shape, parameters);
          return ev.ok && ev.result.closedProfile;
        })();
      return {
        index,
        shape,
        group: isClosedEquation ? 'closed' : 'open',
        glyph: 'bezier',
        labelKey: 'sketch.shape.equationCurve',
        ordinal: nextOrd('equation-curve'),
        summaryText: shape.mode === 'parametric' ? 'x(t), y(t)' : 'y = f(x)',
        isConstruction,
      };
    }

    if (shape.kind === 'polygon') {
      if (shape.ellipse || shape.fromEllipse) {
        const summaryText = shape.ellipse
          ? `Rx ${round1(shape.ellipse.rx)} · Ry ${round1(shape.ellipse.ry)}`
          : bounds
            ? `${round1(bounds.width)}×${round1(bounds.height)}`
            : '';
        return {
          index,
          shape,
          group: isConstruction ? 'open' : 'closed',
          glyph: 'circle',
          labelKey: 'sketch.shape.ellipse',
          ordinal: nextOrd('ellipse'),
          summaryText,
          isConstruction,
        };
      }
      if (shape.spline || shape.fromSpline) {
        return {
          index,
          shape,
          group: isConstruction || !shape.closed ? 'open' : 'closed',
          glyph: 'bezier',
          labelKey: 'sketch.shape.spline',
          ordinal: nextOrd('spline'),
          summaryText: '',
          ptsCount: shape.spline?.fit?.length ?? shape.points.length,
          isConstruction,
        };
      }
      const hasArcBulge = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4));
      const hasBezier = Boolean(shape.beziers?.some(Boolean));
      if (!shape.closed) {
        const isSingleArc = shape.points.length === 2 && hasArcBulge;
        let summaryText = '';
        if (isSingleArc) {
          const arc = arcOf(shape.points[0] as P2, shape.points[1] as P2, shape.bulges![0]);
          if (arc && Number.isFinite(arc.radius)) {
            summaryText = `R ${round1(arc.radius)} mm`;
          }
        }
        const kindKey = hasBezier ? 'bezier' : isSingleArc || hasArcBulge ? 'arc' : 'path';
        const isCenterArc = isSingleArc && shape.dimHints?.arcTool === 'carc';
        return {
          index,
          shape,
          group: 'open',
          glyph: hasBezier ? 'bezier' : hasArcBulge ? 'arc' : 'path',
          labelKey:
            kindKey === 'bezier'
              ? 'sketch.layers.itemCurve'
              : kindKey === 'arc'
                ? (isCenterArc ? 'sketch.shape.carc' : 'sketch.layers.itemArc')
                : 'sketch.layers.itemPath',
          ordinal: nextOrd(isCenterArc ? 'carc' : kindKey),
          summaryText,
          ptsCount: summaryText ? undefined : shape.points.length,
          isConstruction,
        };
      }
      const isQuad = shape.points.length === 4 && !hasArcBulge && !hasBezier && isTrueRectanglePolygon(shape.points);
      const summaryText = bounds
        ? `${round1(bounds.width)}×${round1(bounds.height)}`
        : '';
      return {
        index,
        shape,
        group: isConstruction ? 'open' : 'closed',
        glyph: hasBezier ? 'bezier' : isQuad ? 'rectangle' : 'polygon',
        labelKey: isQuad ? 'sketch.shape.rectangle' : 'sketch.shape.polygonShort',
        ordinal: nextOrd(isQuad ? 'rectangle' : 'polygon'),
        summaryText,
        ptsCount: summaryText ? undefined : shape.points.length,
        isConstruction,
      };
    }

    return {
      index,
      shape,
      group: 'open',
      glyph: 'path',
      labelKey: 'sketch.layers.itemCurve',
      ordinal: nextOrd('other'),
      summaryText: bounds ? `${round1(bounds.width)}×${round1(bounds.height)}` : '',
      isConstruction,
    };
  });
}

/**
 * Partition classified sketch layer items into distinct display groups so closed
 * construction shapes appear under "Construction" rather than "Open Paths".
 */
export function partitionSketchLayerGroups(entries: readonly SketchLayerEntry[]): {
  readonly closedEntries: readonly SketchLayerEntry[];
  readonly openPathEntries: readonly SketchLayerEntry[];
  readonly constructionEntries: readonly SketchLayerEntry[];
} {
  return {
    closedEntries: entries.filter(e => e.group === 'closed' && !e.isConstruction),
    openPathEntries: entries.filter(e => e.group === 'open' && !e.isConstruction),
    constructionEntries: entries.filter(e => e.isConstruction),
  };
}

function LayerGlyph({ glyph, construction }: { readonly glyph: SketchLayerGlyphKind; readonly construction: boolean }) {
  const dash = construction ? '2.2 1.8' : undefined;
  if (glyph === 'rectangle') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
        <rect x="3" y="4.5" width="14" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.75" strokeDasharray={dash} />
      </svg>
    );
  }
  if (glyph === 'circle') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
        <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.75" strokeDasharray={dash} />
      </svg>
    );
  }
  if (glyph === 'slot') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
        <rect x="2.5" y="6" width="15" height="8" rx="4" stroke="currentColor" strokeWidth="1.75" strokeDasharray={dash} />
      </svg>
    );
  }
  if (glyph === 'arc') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
        <path d="M4 14.5C5 6.5 15 6.5 16 14.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeDasharray={dash} />
        <circle cx="4" cy="14.5" r="1.5" fill="currentColor" />
        <circle cx="16" cy="14.5" r="1.5" fill="currentColor" />
      </svg>
    );
  }
  if (glyph === 'bezier' || glyph === 'path') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
        <path d="M3.5 14.5C6.5 5 13.5 15 16.5 5.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeDasharray={dash} />
        <circle cx="3.5" cy="14.5" r="1.5" fill="currentColor" />
        <circle cx="16.5" cy="5.5" r="1.5" fill="currentColor" />
      </svg>
    );
  }
  if (glyph === 'text') {
    return (
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
        <path d="M4.5 5H15.5M10 5V15.5M7.5 15.5H12.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
      <polygon points="10,3 16.5,7.8 14,15.5 6,15.5 3.5,7.8" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeDasharray={dash} />
    </svg>
  );
}

function ConstructionActionIcon({ active }: { readonly active: boolean }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
      <line x1="3" y1="15" x2="17" y2="5" stroke="currentColor" strokeWidth="1.75" strokeDasharray={active ? undefined : '3 2.2'} strokeLinecap="round" />
    </svg>
  );
}

function DeleteActionIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
      <path d="M4.5 6H15.5M8 6V4.2H12V6M6.5 6L7.2 15.8H12.8L13.5 6" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ReferenceImageIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-[16px] shrink-0">
      <rect x="3" y="4" width="14" height="12" rx="1.6" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="7.5" cy="8" r="1.4" fill="currentColor" />
      <path d="M4 14L8.2 10.2L11.5 13L13.8 11L16.5 14" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 2D Sketch Layers / Shapes & Paths List Panel (#126).
 * Lives inside the Left Sidebar during 2D Sketch Mode alongside the 3D Model Tree toggle.
 */
export const SketchLayersPanel = memo(function SketchLayersPanel({
  sketch,
  parameters,
  selectedShapeIndices,
  hoveredShapeIndex,
  referenceImages = [],
  onChangeSelectedShapes,
  onHoverShape,
  onRequestPathEdit,
  onUpdateSketch,
  onSelectSketchTool,
  onNotify,
}: SketchLayersPanelProps) {
  const t = useStudioT();
  const shapes = useMemo(() => getSketchShapes(sketch), [sketch]);
  const entries = useMemo(() => classifySketchLayerItems(shapes, parameters), [parameters, shapes]);
  const { closedEntries, openPathEntries, constructionEntries } = useMemo(
    () => partitionSketchLayerGroups(entries),
    [entries],
  );
  const selectedSet = useMemo(() => new Set(selectedShapeIndices), [selectedShapeIndices]);

  const handleRowClick = (index: number, shiftKey: boolean) => {
    let nextSel: number[];
    if (shiftKey) {
      nextSel = selectedSet.has(index)
        ? selectedShapeIndices.filter(i => i !== index)
        : [...selectedShapeIndices, index];
    } else {
      nextSel = [index];
    }
    if (sketch.tool !== 'select' && sketch.tool !== 'dimension') {
      onSelectSketchTool?.('select');
    }
    onChangeSelectedShapes(nextSel);
    if (nextSel.length === 1) {
      onUpdateSketch(prev => (prev ? activateSelectedShapeInSketch(prev, nextSel[0]) : prev), { transient: true });
    }
  };

  const handleToggleConstruction = (index: number) => {
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const next = cur.map((sh, i) => {
        if (i !== index) return sh;
        if (sh.construction) {
          const clone = { ...sh } as Record<string, unknown>;
          delete clone.construction;
          return clone as unknown as SketchShape;
        }
        return { ...sh, construction: true as const };
      });
      return applyShapesToSketch(prev, next, index);
    });
    onNotify?.(t('sketch.layers.toggleConstruction'));
  };

  const handleDeleteRow = (index: number) => {
    const nextSel = selectedShapeIndices
      .filter(i => i !== index)
      .map(i => (i > index ? i - 1 : i));
    onUpdateSketch(prev => {
      if (!prev) return prev;
      const cur = getSketchShapes(prev);
      const next = deleteSelectedShapes(cur, [index]);
      if (nextSel.length === 1 && nextSel[0] >= 0 && nextSel[0] < next.length) {
        return applyShapesToSketch(prev, next, nextSel[0]);
      }
      return applyShapesToSketch(prev, next, undefined, { keepAllInDone: true });
    });
    onChangeSelectedShapes(nextSel);
    onHoverShape(null);
    onNotify?.(t('sketch.layers.deleteItem'));
  };

  const renderGroup = (title: string, items: readonly SketchLayerEntry[], groupId: string) => {
    if (items.length === 0) return null;
    return (
      <div className="flex flex-col gap-1" data-sketch-layers-group={groupId}>
        <div className="flex items-center justify-between px-1.5 pt-1 text-[12px] font-semibold text-muted-foreground">
          <span>{title}</span>
          <span className="font-mono text-[12px] opacity-80">{items.length}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          {items.map(entry => {
            const isSelected = selectedSet.has(entry.index);
            const isHovered = hoveredShapeIndex === entry.index;
            const displayName = entry.customName
              ? `${t(entry.labelKey)} ${entry.customName}`
              : `${t(entry.labelKey)} ${entry.ordinal}`;
            const summary = entry.summaryText || (entry.ptsCount !== undefined ? t('sketch.layers.ptsSummary', { count: entry.ptsCount }) : '');
            return (
              <div
                key={`layer-${entry.index}`}
                role="option"
                aria-selected={isSelected}
                data-sketch-layer-row={String(entry.index)}
                data-sketch-layer-selected={isSelected ? 'true' : 'false'}
                className={`group flex items-center gap-1 rounded-md border px-1.5 py-1 transition-colors ${
                  isSelected
                    ? 'border-sky-500/70 bg-sky-500/15 text-foreground'
                    : isHovered
                      ? 'border-border/80 bg-accent/60 text-foreground'
                      : 'border-transparent bg-transparent text-foreground/90 hover:bg-accent/45'
                }`}
                onMouseEnter={() => onHoverShape(entry.index)}
                onMouseLeave={() => onHoverShape(null)}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-auto min-w-0 flex-1 justify-start gap-1.5 rounded px-0.5 py-0.5 text-left text-[13px] font-medium hover:bg-transparent"
                  data-sketch-layer-select={String(entry.index)}
                  onClick={e => handleRowClick(entry.index, e.shiftKey)}
                  onDoubleClick={() => onRequestPathEdit(entry.index)}
                >
                  <span className={entry.isConstruction ? 'text-amber-400' : isSelected ? 'text-sky-400' : 'text-muted-foreground'}>
                    <LayerGlyph glyph={entry.glyph} construction={entry.isConstruction} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{displayName}</span>
                  {summary && (
                    <span className="max-w-[44%] shrink-0 truncate font-mono text-[11px] text-muted-foreground">
                      {summary}
                    </span>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className={`h-[24px] w-[22px] shrink-0 rounded px-0 ${entry.isConstruction ? 'text-amber-400' : 'text-muted-foreground opacity-75 hover:opacity-100'}`}
                  aria-label={t('sketch.layers.toggleConstruction')}
                  title={t('sketch.layers.toggleConstruction')}
                  data-sketch-layer-construction={String(entry.index)}
                  onClick={e => {
                    e.stopPropagation();
                    handleToggleConstruction(entry.index);
                  }}
                >
                  <ConstructionActionIcon active={entry.isConstruction} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-[24px] w-[22px] shrink-0 rounded px-0 text-muted-foreground opacity-75 hover:text-destructive hover:opacity-100"
                  aria-label={t('sketch.layers.deleteItem')}
                  title={t('sketch.layers.deleteItem')}
                  data-sketch-layer-delete={String(entry.index)}
                  onClick={e => {
                    e.stopPropagation();
                    handleDeleteRow(entry.index);
                  }}
                >
                  <DeleteActionIcon />
                </Button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section
      className="flex h-full flex-col gap-2 overflow-y-auto p-2 text-[13px]"
      aria-label={t('sketch.layers.title')}
      data-sketch-layers-panel="true"
    >


      {entries.length === 0 && referenceImages.length === 0 ? (
        <p className="rounded-md border border-dashed border-border/70 px-2.5 py-4 text-center text-[12px] leading-relaxed text-muted-foreground">
          {t('sketch.layers.empty')}
        </p>
      ) : (
        <div className="flex flex-col gap-2.5" role="listbox" aria-multiselectable="true">
          {renderGroup(t('sketch.layers.closedGroup'), closedEntries, 'closed')}
          {renderGroup(t('sketch.layers.openPathsGroup'), openPathEntries, 'open')}
          {renderGroup(t('sketch.layers.constructionGroup'), constructionEntries, 'construction')}
          {referenceImages.length > 0 && (
            <div className="flex flex-col gap-1" data-sketch-layers-group="references">
              <div className="flex items-center justify-between px-1.5 pt-1 text-[12px] font-semibold text-muted-foreground">
                <span>{t('sketch.layers.refsGroup')}</span>
                <span className="font-mono text-[12px] opacity-80">{referenceImages.length}</span>
              </div>
              <div className="flex flex-col gap-0.5">
                {referenceImages.map(ref => (
                  <div
                    key={ref.id}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-muted-foreground"
                    data-sketch-layer-ref={ref.id}
                  >
                    <ReferenceImageIcon />
                    <span className="min-w-0 flex-1 truncate text-foreground/90">{ref.name}</span>
                    {ref.opacity !== undefined && (
                      <span className="font-mono text-[12px]">{Math.round(ref.opacity * 100)}%</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-auto border-t border-border/60 pt-2 text-[12px] leading-relaxed text-muted-foreground [word-break:keep-all]">
        {t('sketch.layers.doubleClickHint')}
      </div>
    </section>
  );
});
