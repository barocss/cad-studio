import { memo, useMemo } from 'react';
import { dimNumber, type ModelNode } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { loadStudioLocale, t as studioT, type StudioI18nKey } from '../i18n/studioI18n';
import { NumericDraftInput, type NumericDraftRule } from './NumericDraftInput';
import {
  RULE_POSITIVE_HALF,
  SEG_ACTIVE,
  SEG_IDLE,
  type CellGridNode,
} from './tierAPatchHelpers';

export interface CellGridSketchOption {
  readonly index: number;
  readonly label: string;
}

const RULE_STAGGER: NumericDraftRule = Object.freeze({ min: 0, max: 1, step: 0.1 });
const RULE_CELL_ANGLE: NumericDraftRule = Object.freeze({ min: -360, max: 360, step: 15 });

const CELL_GRID_SHAPES: ReadonlyArray<readonly [CellGridNode['cellShape'], StudioI18nKey]> = Object.freeze([
  ['diamond', 'v0524.cellGrid.shape.diamond'],
  ['hex', 'v0524.cellGrid.shape.hex'],
  ['square', 'v0524.cellGrid.shape.square'],
  ['circle', 'v0524.cellGrid.shape.circle'],
  ['sketch', 'v0524.cellGrid.shape.sketch'],
]);

function isClosedCellSketchNode(node: ModelNode): boolean {
  if (node.suppressed) return false;
  if (node.kind === 'driven-sketch') return true;
  if (node.kind !== 'sketch') return false;
  if (node.profile === 'rectangle' || node.profile === 'circle') return true;
  if (node.profile === 'polygon' || node.profile === 'loop') return node.closed !== false;
  if (node.profile === 'curve') return node.closed === true;
  if (node.profile === 'equation-curve') return Boolean(node.close && node.close !== 'none');
  return false;
}

/** Collect earlier closed sketches usable as a `cell-grid` custom repeating cell (`#3861`). */
export function listClosedCellSketches(
  nodes: readonly ModelNode[] | undefined,
  beforeIndex: number | undefined,
): CellGridSketchOption[] {
  if (!nodes?.length) return [];
  const limit = beforeIndex === undefined ? nodes.length : Math.min(beforeIndex, nodes.length);
  const out: CellGridSketchOption[] = [];
  for (let i = 0; i < limit; i++) {
    const item = nodes[i];
    if (!item || !isClosedCellSketchNode(item)) continue;
    const rawName = 'name' in item && typeof item.name === 'string' && item.name.trim()
      ? item.name.trim()
      : studioT(loadStudioLocale(), 'v0524.cellGrid.sketchFallback', { index: i + 1 });
    out.push({ index: i, label: `${rawName} (#${i + 1})` });
  }
  return out;
}

/** Patch a `cell-grid` node cleanly with custom sketch, anisotropic pitch, stagger, flip, angle, web & clip (`#3861`). */
export function patchCellGridNode(
  node: CellGridNode,
  patch: Partial<{
    readonly cellShape: CellGridNode['cellShape'];
    readonly cellSketch: number | undefined;
    readonly pitchX: number;
    readonly pitchY: number;
    readonly web: number;
    readonly stagger: number;
    readonly cellAngle: number;
    readonly flip: boolean;
    readonly clip: NonNullable<CellGridNode['clip']>;
  }>,
  fallbackSketchIndex?: number,
): CellGridNode {
  const next: CellGridNode = { ...node };
  if (patch.cellShape !== undefined) {
    next.cellShape = patch.cellShape;
    if (patch.cellShape === 'sketch') {
      if (next.cellSketch === undefined && fallbackSketchIndex !== undefined) {
        next.cellSketch = fallbackSketchIndex;
      }
    } else {
      delete next.cellSketch;
    }
  }
  if ('cellSketch' in patch) {
    if (patch.cellSketch === undefined) delete next.cellSketch;
    else next.cellSketch = patch.cellSketch;
  }
  if (patch.pitchX !== undefined && Number.isFinite(patch.pitchX) && patch.pitchX > 0) {
    next.pitchX = patch.pitchX;
  }
  if (patch.pitchY !== undefined && Number.isFinite(patch.pitchY) && patch.pitchY > 0) {
    next.pitchY = patch.pitchY;
  }
  if (patch.web !== undefined && Number.isFinite(patch.web) && patch.web > 0) {
    next.web = patch.web;
  }
  if (patch.stagger !== undefined && Number.isFinite(patch.stagger)) {
    const clamped = Math.max(0, Math.min(1, patch.stagger));
    if (clamped === 0) delete next.stagger;
    else next.stagger = Math.round(clamped * 1000) / 1000;
  }
  if (patch.cellAngle !== undefined && Number.isFinite(patch.cellAngle)) {
    const clamped = Math.max(-360, Math.min(360, patch.cellAngle));
    if (clamped === 0) delete next.cellAngle;
    else next.cellAngle = clamped;
  }
  if (patch.flip !== undefined) {
    if (patch.flip) next.flip = true;
    else delete next.flip;
  }
  if (patch.clip !== undefined) {
    next.clip = patch.clip;
  }
  return next;
}

export const CellGridControls = memo(function CellGridControls({
  node,
  nodes,
  nodeIndex,
  parameters,
  disabled,
  onPatch,
}: {
  readonly node: CellGridNode;
  readonly nodes?: readonly ModelNode[];
  readonly nodeIndex?: number;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled: boolean;
  readonly onPatch: (next: ModelNode) => void;
}) {
  const t = useStudioT();
  const closedSketches = useMemo(() => listClosedCellSketches(nodes, nodeIndex), [nodes, nodeIndex]);
  const fallbackSketch = closedSketches[closedSketches.length - 1]?.index;
  const basePitch = node.pitch !== undefined ? dimNumber(node.pitch, parameters) : 12;
  const pitchX = node.pitchX !== undefined ? dimNumber(node.pitchX, parameters) : basePitch;
  const pitchY = node.pitchY !== undefined ? dimNumber(node.pitchY, parameters) : basePitch;
  const webVal =
    node.web !== undefined
      ? dimNumber(node.web, parameters)
      : node.wallWidth !== undefined
        ? dimNumber(node.wallWidth, parameters)
        : node.ribWidth !== undefined
          ? dimNumber(node.ribWidth, parameters)
          : 2;
  const staggerVal = typeof node.stagger === 'number' && Number.isFinite(node.stagger) ? node.stagger : 0;
  const cellAngleVal = typeof node.cellAngle === 'number' && Number.isFinite(node.cellAngle) ? node.cellAngle : 0;
  const clipMode = node.clip ?? 'whole';
  const flipOn = Boolean(node.flip);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="cell-grid">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{t('v0524.cellGrid.title')}</span>
      </div>

      <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span>{t('v0524.cellGrid.shape')}</span>
        <Select
          disabled={disabled}
          value={node.cellShape}
          onValueChange={v =>
            onPatch(
              patchCellGridNode(
                node,
                { cellShape: v as CellGridNode['cellShape'] },
                fallbackSketch,
              ),
            )
          }
        >
          <SelectTrigger
            aria-label={t('v0524.cellGrid.shape')}
            data-cell-grid-shape="true"
            className="h-7 w-36 text-[12px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CELL_GRID_SHAPES.map(([shape, key]) => (
              <SelectItem key={shape} value={shape} className="text-[12px]">
                {t(key)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>

      {node.cellShape === 'sketch' && (
        <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
          <span>{t('v0524.cellGrid.customSketch')}</span>
          {closedSketches.length > 0 ? (
            <Select
              disabled={disabled}
              value={node.cellSketch !== undefined ? String(node.cellSketch) : undefined}
              onValueChange={v =>
                onPatch(
                  patchCellGridNode(node, {
                    cellSketch: Number(v),
                  }),
                )
              }
            >
              <SelectTrigger
                aria-label={t('v0524.cellGrid.customSketch')}
                data-cell-grid-sketch="true"
                className="h-7 w-36 text-[12px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {closedSketches.map(opt => (
                  <SelectItem key={opt.index} value={String(opt.index)} className="text-[12px]">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="text-[11.5px] text-muted-foreground" data-cell-grid-no-sketch="true">
              {t('v0524.cellGrid.noClosedSketch')}
            </span>
          )}
        </label>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{t('v0524.cellGrid.clip')}</span>
        <div
          className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
          role="group"
          aria-label={t('v0524.cellGrid.clip')}
        >
          {(
            [
              ['whole', 'v0524.cellGrid.clip.whole'],
              ['free', 'v0524.cellGrid.clip.free'],
            ] as const
          ).map(([mode, key]) => (
            <Button
              key={mode}
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={clipMode === mode}
              data-cell-grid-clip={mode}
              className={`h-6 rounded px-2 text-[11.5px] ${clipMode === mode ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(patchCellGridNode(node, { clip: mode }))}
            >
              {t(key)}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="flex flex-col justify-between gap-0.5 text-[11.5px] text-muted-foreground">
          <span className="truncate whitespace-nowrap" title={`${t('v0524.cellGrid.pitchX')} (mm)`}>{t('v0524.cellGrid.pitchX')} (mm)</span>
          <NumericDraftInput
            key="cell-grid-pitch-x"
            commitOnChange
            disabled={disabled}
            ariaLabel={t('v0524.cellGrid.pitchX')}
            dataAttr={{ 'data-cell-grid-pitch-x': 'true' }}
            value={pitchX}
            rule={RULE_POSITIVE_HALF}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
            onCommit={v => onPatch(patchCellGridNode(node, { pitchX: v }))}
          />
        </label>
        <label className="flex flex-col justify-between gap-0.5 text-[11.5px] text-muted-foreground">
          <span className="truncate whitespace-nowrap" title={`${t('v0524.cellGrid.pitchY')} (mm)`}>{t('v0524.cellGrid.pitchY')} (mm)</span>
          <NumericDraftInput
            key="cell-grid-pitch-y"
            commitOnChange
            disabled={disabled}
            ariaLabel={t('v0524.cellGrid.pitchY')}
            dataAttr={{ 'data-cell-grid-pitch-y': 'true' }}
            value={pitchY}
            rule={RULE_POSITIVE_HALF}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
            onCommit={v => onPatch(patchCellGridNode(node, { pitchY: v }))}
          />
        </label>
        <label className="flex flex-col justify-between gap-0.5 text-[11.5px] text-muted-foreground">
          <span className="truncate whitespace-nowrap" title={`${t('v0524.cellGrid.web')} (mm)`}>{t('v0524.cellGrid.web')} (mm)</span>
          <NumericDraftInput
            key="cell-grid-web"
            commitOnChange
            disabled={disabled}
            ariaLabel={t('v0524.cellGrid.web')}
            dataAttr={{ 'data-cell-grid-web': 'true' }}
            value={webVal}
            rule={RULE_POSITIVE_HALF}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
            onCommit={v => onPatch(patchCellGridNode(node, { web: v }))}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
          <span>{t('v0524.cellGrid.stagger')}</span>
          <NumericDraftInput
            key="cell-grid-stagger"
            commitOnChange
            disabled={disabled}
            ariaLabel={t('v0524.cellGrid.stagger')}
            dataAttr={{ 'data-cell-grid-stagger': 'true' }}
            value={staggerVal}
            rule={RULE_STAGGER}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
            onCommit={v => onPatch(patchCellGridNode(node, { stagger: v }))}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
          <span>{t('v0524.cellGrid.cellAngle')} (°)</span>
          <NumericDraftInput
            key="cell-grid-angle"
            commitOnChange
            disabled={disabled}
            ariaLabel={t('v0524.cellGrid.cellAngle')}
            dataAttr={{ 'data-cell-grid-angle': 'true' }}
            value={cellAngleVal}
            rule={RULE_CELL_ANGLE}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
            onCommit={v => onPatch(patchCellGridNode(node, { cellAngle: v }))}
          />
        </label>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{t('v0524.cellGrid.flip')}</span>
        <div
          className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
          role="group"
          aria-label={t('v0524.cellGrid.flip')}
        >
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={!flipOn}
            data-cell-grid-flip="false"
            className={`h-6 rounded px-2 text-[11.5px] ${!flipOn ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onPatch(patchCellGridNode(node, { flip: false }))}
          >
            {t('v0524.cellGrid.flipOff')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={flipOn}
            data-cell-grid-flip="true"
            className={`h-6 rounded px-2 text-[11.5px] ${flipOn ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onPatch(patchCellGridNode(node, { flip: true }))}
          >
            {t('v0524.cellGrid.flipOn')}
          </Button>
        </div>
      </div>
    </div>
  );
});
