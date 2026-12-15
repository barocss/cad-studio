import { memo, useEffect, useState, type KeyboardEvent } from 'react';
import {
  dimNumber,
  type ModelNode,
  type SurfaceEmbossNode,
} from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';

type ExtrudeNode = Extract<ModelNode, { kind: 'extrude' }>;
type HoleNode = Extract<ModelNode, { kind: 'hole' }>;
type FilletNode = Extract<ModelNode, { kind: 'fillet' }>;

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

export interface NumericDraftRule {
  readonly min?: number;
  readonly max?: number;
  readonly exclusiveMin?: number;
  readonly exclusiveMax?: number;
  readonly step?: number;
}

export function formatNumericDraft(value: number): string {
  return Number.isFinite(value) ? String(value) : '0';
}

export function validateNumericDraft(raw: string, rule: NumericDraftRule = {}): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  if (rule.min !== undefined && n < rule.min) return null;
  if (rule.max !== undefined && n > rule.max) return null;
  if (rule.exclusiveMin !== undefined && !(n > rule.exclusiveMin)) return null;
  if (rule.exclusiveMax !== undefined && !(n < rule.exclusiveMax)) return null;
  return n;
}

/** Step a numeric draft value by ±step while respecting validation bounds. */
export function stepNumericDraft(
  currentText: string,
  fallbackValue: number,
  direction: 1 | -1,
  rule: NumericDraftRule,
): number | null {
  if (!rule.step) return null;
  const base = validateNumericDraft(currentText, {}) ?? fallbackValue;
  const candidate = Math.round((base + direction * rule.step) * 1e6) / 1e6;
  return validateNumericDraft(String(candidate), rule);
}

const RULE_POSITIVE_HALF: NumericDraftRule = Object.freeze({ exclusiveMin: 0, step: 0.5 });
const RULE_COUNTERSINK_ANGLE: NumericDraftRule = Object.freeze({ exclusiveMin: 1, exclusiveMax: 179, step: 5 });
const RULE_OFFSET: NumericDraftRule = Object.freeze({ step: 1 });
const RULE_ROTATION: NumericDraftRule = Object.freeze({ step: 5 });

export interface NumericDraftInputProps {
  readonly value: number;
  readonly rule?: NumericDraftRule;
  readonly disabled?: boolean;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly dataAttr?: Readonly<Record<string, string>>;
  readonly onCommit: (next: number) => void;
}

/**
 * Buffered text-draft numeric input for CAD parameters (#363).
 * Preserves intermediate strings (`""`, `"-"`, `"0."`, `"1"`) while typing,
 * commits valid finite values once on `Enter` or `blur`, and reverts invalid or
 * `Escape`-cancelled drafts cleanly back to the model value.
 */
export const NumericDraftInput = memo(function NumericDraftInput({
  value,
  rule = {},
  disabled = false,
  ariaLabel,
  className,
  dataAttr,
  onCommit,
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    setDraft(null);
  }, [value]);

  const commitOrRevert = (raw: string) => {
    const parsed = validateNumericDraft(raw, rule);
    setDraft(null);
    if (parsed !== null && parsed !== value) {
      onCommit(parsed);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitOrRevert(draft ?? formatNumericDraft(value));
      return;
    }
    if (e.key === 'Escape') {
      if (draft !== null) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent?.stopImmediatePropagation?.();
        setDraft(null);
      }
      return;
    }
    if (!disabled && rule.step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      const stepped = stepNumericDraft(
        draft ?? formatNumericDraft(value),
        value,
        e.key === 'ArrowUp' ? 1 : -1,
        rule,
      );
      if (stepped !== null) {
        setDraft(null);
        if (stepped !== value) onCommit(stepped);
      }
    }
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      disabled={disabled}
      aria-label={ariaLabel}
      value={draft ?? formatNumericDraft(value)}
      className={className}
      {...dataAttr}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) commitOrRevert(draft);
      }}
      onKeyDown={handleKeyDown}
    />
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
  parameters,
  disabled = false,
  onPatch,
}: {
  readonly node: ModelNode | undefined;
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

  // 2. Through-Hole Far-Side Seat (#3866)
  if (node.kind === 'hole' && node.depth === undefined) {
    const kind = farSeatKindOf(node.far);
    const farObj = node.far && node.far !== 'same' ? node.far : null;
    const farDia = farObj ? dimNumber(farObj.diameter, parameters) : Math.round((dimNumber(node.radius, parameters) * 2 + 4) * 100) / 100;
    const farDepth = farObj?.type === 'counterbore' ? dimNumber(farObj.depth, parameters) : 3;
    const farAngle = farObj?.type === 'countersink' && farObj.angle !== undefined ? dimNumber(farObj.angle, parameters) : 90;
    return (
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

  return null;
});
