import { memo, useMemo, useState } from 'react';
import {
  formatThreadCallout,
  listThreadCatalog,
  lookupThreadCatalog,
} from '@barocss/cad-model/app';
import {
  dimNumber,
  type ModelNode,
  type SurfaceEmbossNode,
} from '@barocss/cad-model/doc';
import {
  bendAllowance,
  bendDeduction,
  resolvePressBrakeUnfoldRule,
  type ResolvedPressBrakeRule,
  type SheetUnfoldMethod,
} from '@barocss/cad-sheet';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  formatNumericDraft,
  NumericDraftInput,
  stepNumericDraft,
  validateNumericDraft,
  type NumericDraftInputProps,
  type NumericDraftRule,
} from './NumericDraftInput';

export {
  formatNumericDraft,
  NumericDraftInput,
  stepNumericDraft,
  validateNumericDraft,
  type NumericDraftInputProps,
  type NumericDraftRule,
};

type ExtrudeNode = Extract<ModelNode, { kind: 'extrude' }>;
type HoleNode = Extract<ModelNode, { kind: 'hole' }>;
type FilletNode = Extract<ModelNode, { kind: 'fillet' }>;
type FaceThreadNode = Extract<ModelNode, { kind: 'face-thread' }>;
type SheetRuleNode = Extract<ModelNode, { kind: 'sheet-base' | 'sheet-contour' | 'sheet-convert' }>;
type CellGridNode = Extract<ModelNode, { kind: 'cell-grid' }>;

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

const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

/** Switch an Extrude node cleanly between fixed `Distance` and `To Next` (`#3866`). */
export function setExtrudeEndCondition(
  node: ExtrudeNode,
  mode: 'distance' | 'to-next',
  fallbackHeight = 10,
): ExtrudeNode {
  const next: ExtrudeNode = { ...node };
  if (mode === 'to-next') {
    next.to = 'next';
    delete next.height;
    delete next.cutDepth;
  } else {
    delete next.to;
    if (next.height === undefined) {
      next.height = Number.isFinite(fallbackHeight) && fallbackHeight > 0 ? fallbackHeight : 10;
    }
  }
  return next;
}

export type FarSeatKind = 'none' | 'counterbore' | 'countersink';

export function farSeatKindOf(far: HoleNode['far']): FarSeatKind {
  if (!far || far === 'same') return 'none';
  return far.type;
}

/** Mutate a Through-Hole node's Far-Side Seat (`#3866`). */
export function setHoleFarSeat(
  node: HoleNode,
  kind: FarSeatKind,
  parameters: Readonly<Record<string, number>> = {},
  patch?: { readonly diameter?: number; readonly depth?: number; readonly angle?: number },
): HoleNode {
  const next: HoleNode = { ...node };
  if (kind === 'none') {
    delete next.far;
    return next;
  }
  const drillDia = Math.max(0.5, dimNumber(node.radius, parameters) * 2);
  const existing = node.far && node.far !== 'same' ? node.far : null;
  const baseDia =
    existing && existing.type === kind
      ? dimNumber(existing.diameter, parameters)
      : Math.round((drillDia + 4) * 100) / 100;
  const diameter = patch?.diameter !== undefined && Number.isFinite(patch.diameter) && patch.diameter > 0
    ? patch.diameter
    : baseDia;

  if (kind === 'counterbore') {
    const baseDepth = existing?.type === 'counterbore' ? dimNumber(existing.depth, parameters) : 3;
    const depth = patch?.depth !== undefined && Number.isFinite(patch.depth) && patch.depth > 0
      ? patch.depth
      : baseDepth;
    next.far = { type: 'counterbore', diameter, depth };
    return next;
  }

  const baseAngle = existing?.type === 'countersink' && existing.angle !== undefined
    ? dimNumber(existing.angle, parameters)
    : 90;
  const angle = patch?.angle !== undefined && Number.isFinite(patch.angle) && patch.angle > 1 && patch.angle < 179
    ? patch.angle
    : baseAngle;
  next.far = { type: 'countersink', diameter, angle };
  return next;
}

export function isFilletG2(node: FilletNode): boolean {
  return node.continuity === 'g2' || node.continuity === 'curvature' || node.section?.kind === 'g2';
}

/** Toggle a Fillet node cleanly between `G1 Tangent` and `G2 Curvature` (`#3865`). */
export function setFilletContinuity(node: FilletNode, mode: 'g1' | 'g2'): FilletNode {
  const next: FilletNode = { ...node };
  if (mode === 'g2') {
    next.continuity = 'g2';
    // Kernel contract: G2 cross-section strips cannot be combined directly with setback G2 corners.
    if (next.corner === 'g2') delete next.corner;
    if (next.section?.kind === 'conic') delete next.section;
  } else {
    delete next.continuity;
    if (next.section?.kind === 'g2') delete next.section;
  }
  return next;
}

/** Toggle a Fillet node cleanly between `Ball` and `G2 Smooth` 3-edge corner blend (`#3865`). */
export function setFilletCorner(node: FilletNode, mode: 'ball' | 'g2'): FilletNode {
  const next: FilletNode = { ...node };
  if (mode === 'g2') {
    next.corner = 'g2';
    // Kernel contract: G2 setback corners apply to circular/G1 strips.
    if (next.continuity === 'g2' || next.continuity === 'curvature') delete next.continuity;
    if (next.section?.kind === 'g2') delete next.section;
  } else {
    delete next.corner;
  }
  return next;
}

/** Patch a Curved Surface Emboss node (`#3909`), omitting default 0/false values on serialization. */
export function patchSurfaceEmbossNode(
  node: SurfaceEmbossNode,
  patch: Partial<{
    readonly mode: SurfaceEmbossNode['mode'];
    readonly depth: number;
    readonly projection: NonNullable<SurfaceEmbossNode['projection']>;
    readonly tangentChain: boolean;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly rotationDeg: number;
  }>,
): SurfaceEmbossNode {
  const next: SurfaceEmbossNode = { ...node };
  if (patch.mode !== undefined) {
    next.mode = patch.mode;
    if (patch.mode === 'split-face') delete next.depth;
    else if (next.depth === undefined) next.depth = 2;
  }
  if (patch.depth !== undefined && Number.isFinite(patch.depth) && patch.depth > 0) {
    next.depth = patch.depth;
  }
  if (patch.projection !== undefined) {
    next.projection = patch.projection;
  }
  if (patch.tangentChain !== undefined) {
    if (patch.tangentChain) next.tangentChain = true;
    else delete next.tangentChain;
  }
  if (patch.offsetX !== undefined && Number.isFinite(patch.offsetX)) {
    if (patch.offsetX === 0) delete next.offsetX;
    else next.offsetX = patch.offsetX;
  }
  if (patch.offsetY !== undefined && Number.isFinite(patch.offsetY)) {
    if (patch.offsetY === 0) delete next.offsetY;
    else next.offsetY = patch.offsetY;
  }
  if (patch.rotationDeg !== undefined && Number.isFinite(patch.rotationDeg)) {
    if (patch.rotationDeg === 0) delete next.rotationDeg;
    else next.rotationDeg = patch.rotationDeg;
  }
  return next;
}

const RULE_POSITIVE_HALF: NumericDraftRule = Object.freeze({ exclusiveMin: 0, step: 0.5 });
const RULE_COUNTERSINK_ANGLE: NumericDraftRule = Object.freeze({ exclusiveMin: 1, exclusiveMax: 179, step: 5 });
const RULE_OFFSET: NumericDraftRule = Object.freeze({ step: 1 });
const RULE_ROTATION: NumericDraftRule = Object.freeze({ step: 5 });
const RULE_K_FACTOR: NumericDraftRule = Object.freeze({ min: 0, max: 1, step: 0.02 });
const RULE_PRESS_BRAKE_MM: NumericDraftRule = Object.freeze({ min: 0, step: 0.1 });

const THREAD_SERIES_GROUPS: ReadonlyArray<readonly [string, StudioI18nKey]> = Object.freeze([
  ['iso-metric', 'v0523.thread.seriesIso'],
  ['unc', 'v0523.thread.seriesUnc'],
  ['unf', 'v0523.thread.seriesUnf'],
  ['bspp', 'v0523.thread.seriesBspp'],
  ['bspt', 'v0523.thread.seriesBspt'],
  ['npt', 'v0523.thread.seriesNpt'],
]);

const HOLE_THREAD_SERIES: ReadonlySet<string> = new Set(['iso-metric', 'unc', 'unf']);

/** Switch a Face Thread node cleanly between `Cosmetic` (lightweight PMI/ring) and `Modeled` (3D helix) (`#3858`). */
export function setFaceThreadMode(node: FaceThreadNode, mode: 'cosmetic' | 'modeled'): FaceThreadNode {
  return { ...node, mode };
}

/** Apply a standard ISO/UNC/UNF/BSP/NPT catalog preset onto a `face-thread` node (`#3858`). */
export function applyFaceThreadPreset(node: FaceThreadNode, designation: string): FaceThreadNode {
  const entry = lookupThreadCatalog(designation);
  if (!entry) return node;
  return {
    ...node,
    designation: entry.designation,
    diameter: entry.majorDiameterMM,
    pitch: entry.pitchMM,
    flankAngle: entry.flankAngleDeg,
  };
}

/** Apply or clear a standard tapped-hole thread preset onto a `hole` node (`#3858`). */
export function applyHoleThreadPreset(node: HoleNode, designation: string | null): HoleNode {
  const next: HoleNode = { ...node };
  if (!designation) {
    delete next.thread;
    return next;
  }
  const entry = lookupThreadCatalog(designation);
  if (!entry) return node;
  next.thread = entry.designation;
  const tapDrill = entry.tapDrillMM ?? entry.minorDiameterMM;
  if (Number.isFinite(tapDrill) && tapDrill > 0) {
    next.radius = Math.round((tapDrill / 2) * 1000) / 1000;
  }
  return next;
}

/** Convert and apply a Press-Brake Unfold Method (`k_factor` | `deduction` | `allowance`) to a Sheet Metal base/rule node (`#3868`). */
export function applySheetUnfoldMethod(
  node: SheetRuleNode,
  spec: { readonly unfoldMethod: SheetUnfoldMethod; readonly value: number },
  parameters: Readonly<Record<string, number>> = {},
): { readonly ok: true; readonly node: SheetRuleNode; readonly resolved: ResolvedPressBrakeRule } | { readonly ok: false; readonly error: string } {
  const thickness = node.thickness !== undefined ? dimNumber(node.thickness, parameters) : 2;
  const bendRadius = dimNumber(node.bendRadius, parameters);
  const input =
    spec.unfoldMethod === 'k_factor'
      ? { unfoldMethod: 'k_factor' as const, kFactor: spec.value }
      : spec.unfoldMethod === 'deduction'
        ? { unfoldMethod: 'deduction' as const, bendDeduction: spec.value, referenceAngleDeg: 90 }
        : { unfoldMethod: 'allowance' as const, bendAllowance: spec.value, referenceAngleDeg: 90 };
  try {
    const resolved = resolvePressBrakeUnfoldRule(input, thickness, bendRadius);
    const roundedK = Math.round(resolved.kFactor * 1e6) / 1e6;
    const { bendTable: _dropTable, ...rest } = node;
    void _dropTable;
    const next = { ...rest, kFactor: roundedK } as SheetRuleNode;
    return { ok: true, node: next, resolved };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message.replace(/^\[\w+\]\s*/, '') : String(err),
    };
  }
}

const SheetUnfoldControls = memo(function SheetUnfoldControls({
  node,
  parameters,
  disabled,
  onPatch,
}: {
  readonly node: SheetRuleNode;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled: boolean;
  readonly onPatch: (next: ModelNode) => void;
}) {
  const t = useStudioT();
  const [method, setMethod] = useState<SheetUnfoldMethod>('k_factor');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const thickness = node.thickness !== undefined ? dimNumber(node.thickness, parameters) : 2;
  const bendRadius = dimNumber(node.bendRadius, parameters);
  const kCurrent = typeof node.kFactor === 'number' && Number.isFinite(node.kFactor) ? node.kFactor : 0.4;
  const ba90 = Math.round(bendAllowance(Math.PI / 2, bendRadius, thickness, kCurrent) * 1000) / 1000;
  const bd90 = Math.round(bendDeduction(Math.PI / 2, bendRadius, thickness, kCurrent) * 1000) / 1000;
  const activeValue = method === 'k_factor' ? kCurrent : method === 'deduction' ? bd90 : ba90;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="sheet-unfold-method">
      <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.sheet.unfoldMethod')}</span>
      <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.sheet.unfoldMethod')}>
        {(
          [
            ['k_factor', 'v0523.sheet.kFactor'],
            ['deduction', 'v0523.sheet.bendDeduction'],
            ['allowance', 'v0523.sheet.bendAllowance'],
          ] as const
        ).map(([m, key]) => (
          <Button
            key={m}
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={method === m}
            data-sheet-unfold-method={m}
            className={`h-6 rounded px-1 text-[11px] ${method === m ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => {
              setMethod(m);
              setErrorMsg(null);
            }}
          >
            {t(key)}
          </Button>
        ))}
      </div>

      <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span>
          {method === 'k_factor'
            ? t('v0523.sheet.kFactor')
            : method === 'deduction'
              ? `${t('v0523.sheet.bd90')} (mm)`
              : `${t('v0523.sheet.ba90')} (mm)`}
        </span>
        <NumericDraftInput
          key={`sheet-unfold-${method}`}
          commitOnChange
          commitTolerance={method === 'k_factor' ? 1e-6 : 0.005}
          disabled={disabled}
          ariaLabel={
            method === 'k_factor'
              ? t('v0523.sheet.kFactor')
              : method === 'deduction'
                ? t('v0523.sheet.bd90')
                : t('v0523.sheet.ba90')
          }
          dataAttr={{ 'data-sheet-unfold-value': method }}
          value={activeValue}
          rule={method === 'k_factor' ? RULE_K_FACTOR : RULE_PRESS_BRAKE_MM}
          className="h-7 w-24 px-2 text-right font-mono text-[12px]"
          onRevert={() => setErrorMsg(null)}
          onCommit={v => {
            const res = applySheetUnfoldMethod(node, { unfoldMethod: method, value: v }, parameters);
            if (!res.ok) {
              setErrorMsg(res.error || t('v0523.sheet.outOfRange'));
              return false;
            }
            setErrorMsg(null);
            onPatch(res.node);
            return true;
          }}
        />
      </label>

      <p className="font-mono text-[11px] text-muted-foreground" data-sheet-unfold-readout="true">
        {t('v0523.sheet.equivalent', {
          k: kCurrent.toFixed(3),
          ba: ba90.toFixed(2),
          bd: bd90.toFixed(2),
        })}
      </p>
      {errorMsg && <p role="alert" className="text-[11.5px] text-destructive">{errorMsg}</p>}
    </div>
  );
});

const FaceThreadControls = memo(function FaceThreadControls({
  node,
  parameters,
  disabled,
  onPatch,
}: {
  readonly node: FaceThreadNode;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled: boolean;
  readonly onPatch: (next: ModelNode) => void;
}) {
  const t = useStudioT();
  const mode = node.mode ?? 'modeled';
  const catalog = useMemo(() => listThreadCatalog(), []);
  const matched = node.designation ? lookupThreadCatalog(node.designation) : undefined;
  const callout = useMemo(() => {
    const d = node.diameter !== undefined ? dimNumber(node.diameter, parameters) : matched?.majorDiameterMM;
    const p = node.pitch !== undefined ? dimNumber(node.pitch, parameters) : matched?.pitchMM;
    if (d && p) {
      return formatThreadCallout({
        designation: node.designation ?? matched?.designation ?? `M${d}x${p}`,
        hand: node.hand ?? 'right',
        series: matched?.series,
        effectiveDepthMM: node.length !== undefined ? dimNumber(node.length, parameters) : undefined,
        fullLength: node.length === undefined,
      });
    }
    return node.designation ?? '';
  }, [node, parameters, matched]);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="face-thread">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.thread.mode')}</span>
        <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.thread.mode')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={mode === 'cosmetic'}
            data-thread-mode="cosmetic"
            className={`h-6 rounded px-2 text-[11.5px] ${mode === 'cosmetic' ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onPatch(setFaceThreadMode(node, 'cosmetic'))}
          >
            {t('v0523.thread.cosmetic')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={mode === 'modeled'}
            data-thread-mode="modeled"
            className={`h-6 rounded px-2 text-[11.5px] ${mode === 'modeled' ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onPatch(setFaceThreadMode(node, 'modeled'))}
          >
            {t('v0523.thread.modeled')}
          </Button>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {mode === 'cosmetic' ? t('v0523.thread.cosmeticHint') : t('v0523.thread.modeledHint')}
      </p>

      <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span>{t('v0523.thread.preset')}</span>
        <NativeSelect
          aria-label={t('v0523.thread.preset')}
          data-thread-preset="face-thread"
          disabled={disabled}
          value={matched?.designation ?? ''}
          className="h-7 w-36 font-mono text-[12px]"
          onChange={e => {
            if (e.target.value) onPatch(applyFaceThreadPreset(node, e.target.value));
          }}
        >
          <option value="">{t('v0523.thread.custom')}</option>
          {THREAD_SERIES_GROUPS.map(([series, labelKey]) => {
            const items = catalog.filter(entry => entry.series === series);
            if (!items.length) return null;
            return (
              <optgroup key={series} label={t(labelKey)}>
                {items.map(entry => (
                  <option key={entry.designation} value={entry.designation}>
                    {entry.designation}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </NativeSelect>
      </label>

      {callout && (
        <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
          <span>{t('v0523.thread.callout')}</span>
          <span className="font-mono font-semibold text-foreground" data-thread-callout="true">{callout}</span>
        </div>
      )}
    </div>
  );
});

const CellGridControls = memo(function CellGridControls({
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
        <NativeSelect
          aria-label={t('v0524.cellGrid.shape')}
          data-cell-grid-shape="true"
          disabled={disabled}
          value={node.cellShape}
          className="h-7 w-36 text-[12px]"
          onChange={e =>
            onPatch(
              patchCellGridNode(
                node,
                { cellShape: e.target.value as CellGridNode['cellShape'] },
                fallbackSketch,
              ),
            )
          }
        >
          {CELL_GRID_SHAPES.map(([shape, key]) => (
            <option key={shape} value={shape}>
              {t(key)}
            </option>
          ))}
        </NativeSelect>
      </label>

      {node.cellShape === 'sketch' && (
        <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
          <span>{t('v0524.cellGrid.customSketch')}</span>
          {closedSketches.length > 0 ? (
            <NativeSelect
              aria-label={t('v0524.cellGrid.customSketch')}
              data-cell-grid-sketch="true"
              disabled={disabled}
              value={node.cellSketch !== undefined ? String(node.cellSketch) : ''}
              className="h-7 w-36 text-[12px]"
              onChange={e =>
                onPatch(
                  patchCellGridNode(node, {
                    cellSketch: e.target.value === '' ? undefined : Number(e.target.value),
                  }),
                )
              }
            >
              {closedSketches.map(opt => (
                <option key={opt.index} value={String(opt.index)}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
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

/**
 * Compact Tier-A v0.5.22 kernel controls mounted inside `NodeEditor`:
 * - Extrude `To Next` (`#3866`)
 * - Through-Hole `Far-Side Seat` (`#3866`)
 * - Fillet `G1`/`G2` Curvature continuity & `Ball`/`G2 Smooth` corner (`#3865`)
 * - Curved Emboss `Wrap (Equidistant)` + `Tangent Chain` + `Offset X/Y` + `Rotation°` (`#3909`)
 */
export const TierAKernelControls = memo(function TierAKernelControls({
  node,
  nodes,
  nodeIndex,
  parameters,
  disabled = false,
  onPatch,
}: {
  readonly node: ModelNode | undefined;
  readonly nodes?: readonly ModelNode[];
  readonly nodeIndex?: number;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled?: boolean;
  readonly onPatch: (next: ModelNode) => void;
}) {
  const t = useStudioT();
  if (!node) return null;

  // 1. Extrude End Condition: Distance | To Next (#3866)
  if (node.kind === 'extrude' && node.cutDepth !== 'through') {
    const isToNext = node.to === 'next';
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="extrude-end">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.extrude.endCondition')}</span>
          <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.extrude.endCondition')}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={!isToNext}
              data-extrude-end="distance"
              className={`h-6 rounded px-2 text-[12px] ${!isToNext ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(setExtrudeEndCondition(node, 'distance'))}
            >
              {t('tierA.extrude.distance')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={isToNext}
              data-extrude-end="to-next"
              className={`h-6 rounded px-2 text-[12px] ${isToNext ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(setExtrudeEndCondition(node, 'to-next'))}
            >
              {t('tierA.extrude.toNext')}
            </Button>
          </div>
        </div>
        {isToNext && (
          <p className="text-[11.5px] text-muted-foreground">{t('tierA.extrude.toNextHint')}</p>
        )}
      </div>
    );
  }

  // 2. Hole Standard Thread Preset (#3858) & Through-Hole Far-Side Seat (#3866)
  if (node.kind === 'hole') {
    const isThrough = node.depth === undefined;
    const kind = farSeatKindOf(node.far);
    const farObj = node.far && node.far !== 'same' ? node.far : null;
    const farDia = farObj ? dimNumber(farObj.diameter, parameters) : Math.round((dimNumber(node.radius, parameters) * 2 + 4) * 100) / 100;
    const farDepth = farObj?.type === 'counterbore' ? dimNumber(farObj.depth, parameters) : 3;
    const farAngle = farObj?.type === 'countersink' && farObj.angle !== undefined ? dimNumber(farObj.angle, parameters) : 90;
    const matchedThread = node.thread ? lookupThreadCatalog(node.thread) : undefined;
    const holeCatalog = listThreadCatalog().filter(entry => HOLE_THREAD_SERIES.has(entry.series));
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="hole-thread-preset">
          <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
            <span>{t('v0523.thread.preset')}</span>
            <NativeSelect
              aria-label={t('v0523.thread.preset')}
              data-thread-preset="hole"
              disabled={disabled}
              value={matchedThread?.designation ?? ''}
              className="h-7 w-36 font-mono text-[12px]"
              onChange={e => onPatch(applyHoleThreadPreset(node, e.target.value || null))}
            >
              <option value="">{t('v0523.thread.none')}</option>
              {THREAD_SERIES_GROUPS.filter(([series]) => HOLE_THREAD_SERIES.has(series)).map(([series, labelKey]) => {
                const items = holeCatalog.filter(entry => entry.series === series);
                if (!items.length) return null;
                return (
                  <optgroup key={series} label={t(labelKey)}>
                    {items.map(entry => (
                      <option key={entry.designation} value={entry.designation}>
                        {entry.designation}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </NativeSelect>
          </label>
        </div>

        {isThrough && (
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="hole-far-seat">
        <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.hole.farSeat')}</span>
        <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.hole.farSeat')}>
          {(
            [
              ['none', 'tierA.hole.farNone'],
              ['counterbore', 'tierA.hole.farCbore'],
              ['countersink', 'tierA.hole.farCsink'],
            ] as const
          ).map(([id, key]) => (
            <Button
              key={id}
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={kind === id}
              data-hole-far-seat={id}
              className={`h-6 rounded px-1.5 text-[11.5px] ${kind === id ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(setHoleFarSeat(node, id, parameters))}
            >
              {t(key)}
            </Button>
          ))}
        </div>
        {kind !== 'none' && (
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
              <span>{t('tierA.hole.farDiameter')} (mm)</span>
              <NumericDraftInput
                key="far-dia"
                commitOnChange
                disabled={disabled}
                ariaLabel={t('tierA.hole.farDiameter')}
                dataAttr={{ 'data-hole-far-dia': 'true' }}
                value={farDia}
                rule={RULE_POSITIVE_HALF}
                className="h-7 px-2 font-mono text-[12px]"
                onCommit={v => onPatch(setHoleFarSeat(node, kind, parameters, { diameter: v }))}
              />
            </label>
            {kind === 'counterbore' ? (
              <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
                <span>{t('tierA.hole.farDepth')} (mm)</span>
                <NumericDraftInput
                  key="far-depth"
                  commitOnChange
                  disabled={disabled}
                  ariaLabel={t('tierA.hole.farDepth')}
                  dataAttr={{ 'data-hole-far-depth': 'true' }}
                  value={farDepth}
                  rule={RULE_POSITIVE_HALF}
                  className="h-7 px-2 font-mono text-[12px]"
                  onCommit={v => onPatch(setHoleFarSeat(node, 'counterbore', parameters, { depth: v }))}
                />
              </label>
            ) : (
              <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
                <span>{t('tierA.hole.farAngle')} (°)</span>
                <NumericDraftInput
                  key="far-angle"
                  commitOnChange
                  disabled={disabled}
                  ariaLabel={t('tierA.hole.farAngle')}
                  dataAttr={{ 'data-hole-far-angle': 'true' }}
                  value={farAngle}
                  rule={RULE_COUNTERSINK_ANGLE}
                  className="h-7 px-2 font-mono text-[12px]"
                  onCommit={v => onPatch(setHoleFarSeat(node, 'countersink', parameters, { angle: v }))}
                />
              </label>
            )}
          </div>
        )}
      </div>
        )}
      </div>
    );
  }

  // 3. Fillet G1 / G2 Curvature Continuity & Corner Blend (#3865)
  if (node.kind === 'fillet') {
    const g2 = isFilletG2(node);
    const cornerG2 = node.corner === 'g2';
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="fillet-continuity">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.fillet.continuity')}</span>
          <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.fillet.continuity')}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={!g2}
              data-fillet-continuity="g1"
              className={`h-6 rounded px-2 text-[12px] ${!g2 ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(setFilletContinuity(node, 'g1'))}
            >
              {t('tierA.fillet.g1')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={g2}
              data-fillet-continuity="g2"
              className={`h-6 rounded px-2 text-[12px] ${g2 ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(setFilletContinuity(node, 'g2'))}
            >
              {t('tierA.fillet.g2')}
            </Button>
          </div>
        </div>
        {node.edges.length >= 3 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.fillet.corner')}</span>
            <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.fillet.corner')}>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-pressed={!cornerG2}
                data-fillet-corner="ball"
                className={`h-6 rounded px-2 text-[12px] ${!cornerG2 ? SEG_ACTIVE : SEG_IDLE}`}
                onClick={() => onPatch(setFilletCorner(node, 'ball'))}
              >
                {t('tierA.fillet.cornerBall')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-pressed={cornerG2}
                data-fillet-corner="g2"
                className={`h-6 rounded px-2 text-[12px] ${cornerG2 ? SEG_ACTIVE : SEG_IDLE}`}
                onClick={() => onPatch(setFilletCorner(node, 'g2'))}
              >
                {t('tierA.fillet.cornerG2')}
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 4. Curved Surface Emboss: Mode + Depth + Wrap (Equidistant) + Tangent Chain + X/Y/Rot° (#3909)
  if (node.kind === 'surface-emboss') {
    const projection = node.projection ?? 'along-direction';
    const depthVal = node.depth !== undefined ? dimNumber(node.depth, parameters) : 2;
    const tangentOn = Boolean(node.tangentChain);
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="surface-emboss">
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.emboss.mode')}</span>
          <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.emboss.mode')}>
            {(
              [
                ['emboss', 'tierA.emboss.modeEmboss'],
                ['deboss', 'tierA.emboss.modeDeboss'],
                ['split-face', 'tierA.emboss.modeSplit'],
              ] as const
            ).map(([m, key]) => (
              <Button
                key={m}
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-pressed={node.mode === m}
                data-emboss-mode={m}
                className={`h-6 rounded px-1.5 text-[11.5px] ${node.mode === m ? SEG_ACTIVE : SEG_IDLE}`}
                onClick={() => onPatch(patchSurfaceEmbossNode(node, { mode: m }))}
              >
                {t(key)}
              </Button>
            ))}
          </div>
        </div>

        {node.mode !== 'split-face' && (
          <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
            <span>{t('tierA.emboss.depth')} (mm)</span>
            <NumericDraftInput
              key="emboss-depth"
              commitOnChange
              disabled={disabled}
              ariaLabel={t('tierA.emboss.depth')}
              dataAttr={{ 'data-emboss-depth': 'true' }}
              value={depthVal}
              rule={RULE_POSITIVE_HALF}
              className="h-7 w-24 px-2 text-right font-mono text-[12px]"
              onCommit={v => onPatch(patchSurfaceEmbossNode(node, { depth: v }))}
            />
          </label>
        )}

        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.emboss.projection')}</span>
          <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.emboss.projection')}>
            {(
              [
                ['along-direction', 'tierA.emboss.projDirection'],
                ['closest-point', 'tierA.emboss.projClosest'],
                ['wrap', 'tierA.emboss.projWrap'],
              ] as const
            ).map(([p, key]) => (
              <Button
                key={p}
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-pressed={projection === p}
                data-emboss-projection={p}
                className={`h-6 rounded px-1 text-[11.5px] ${projection === p ? SEG_ACTIVE : SEG_IDLE}`}
                onClick={() => onPatch(patchSurfaceEmbossNode(node, { projection: p }))}
              >
                {t(key)}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-muted-foreground">{t('tierA.emboss.tangentChain')}</span>
          <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('tierA.emboss.tangentChain')}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={!tangentOn}
              data-emboss-tangent-chain="false"
              className={`h-6 rounded px-2 text-[11.5px] ${!tangentOn ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(patchSurfaceEmbossNode(node, { tangentChain: false }))}
            >
              {t('tierA.emboss.tangentSelected')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={disabled}
              aria-pressed={tangentOn}
              data-emboss-tangent-chain="true"
              className={`h-6 rounded px-2 text-[11.5px] ${tangentOn ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => onPatch(patchSurfaceEmbossNode(node, { tangentChain: true }))}
            >
              {t('tierA.emboss.tangentFollow')}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
            <span>{t('tierA.emboss.offsetX')} (mm)</span>
            <NumericDraftInput
              key="emboss-offset-x"
              commitOnChange
              disabled={disabled}
              ariaLabel={t('tierA.emboss.offsetX')}
              dataAttr={{ 'data-emboss-offset-x': 'true' }}
              value={node.offsetX ?? 0}
              rule={RULE_OFFSET}
              className="h-7 px-1.5 text-right font-mono text-[12px]"
              onCommit={v => onPatch(patchSurfaceEmbossNode(node, { offsetX: v }))}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
            <span>{t('tierA.emboss.offsetY')} (mm)</span>
            <NumericDraftInput
              key="emboss-offset-y"
              commitOnChange
              disabled={disabled}
              ariaLabel={t('tierA.emboss.offsetY')}
              dataAttr={{ 'data-emboss-offset-y': 'true' }}
              value={node.offsetY ?? 0}
              rule={RULE_OFFSET}
              className="h-7 px-1.5 text-right font-mono text-[12px]"
              onCommit={v => onPatch(patchSurfaceEmbossNode(node, { offsetY: v }))}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
            <span>{t('tierA.emboss.rotation')} (°)</span>
            <NumericDraftInput
              key="emboss-rotation"
              commitOnChange
              disabled={disabled}
              ariaLabel={t('tierA.emboss.rotation')}
              dataAttr={{ 'data-emboss-rotation': 'true' }}
              value={node.rotationDeg ?? 0}
              rule={RULE_ROTATION}
              className="h-7 px-1.5 text-right font-mono text-[12px]"
              onCommit={v => onPatch(patchSurfaceEmbossNode(node, { rotationDeg: v }))}
            />
          </label>
        </div>
      </div>
    );
  }

  // 5. Face Thread Cosmetic vs Modeled + ISO/UNC/UNF/BSP/NPT Preset (#3858)
  if (node.kind === 'face-thread') {
    return <FaceThreadControls node={node} parameters={parameters} disabled={disabled} onPatch={onPatch} />;
  }

  // 6. Sheet Metal Unfold Method: K-Factor | Bend Deduction | Bend Allowance (#3868)
  if (node.kind === 'sheet-base' || node.kind === 'sheet-contour' || node.kind === 'sheet-convert') {
    return <SheetUnfoldControls node={node} parameters={parameters} disabled={disabled} onPatch={onPatch} />;
  }

  // 7. Cell-Grid Custom Sketch + Anisotropic Pitch + Stagger / Flip / Clip (#3861)
  if (node.kind === 'cell-grid') {
    return (
      <CellGridControls
        node={node}
        nodes={nodes}
        nodeIndex={nodeIndex}
        parameters={parameters}
        disabled={disabled}
        onPatch={onPatch}
      />
    );
  }

  return null;
});
