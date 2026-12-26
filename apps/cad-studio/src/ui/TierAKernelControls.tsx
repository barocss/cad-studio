import { memo } from 'react';
import { listThreadCatalog, lookupThreadCatalog } from '@barocss/cad-model/app';
import { dimNumber, type ModelNode } from '@barocss/cad-model/doc';
import { SURFACE_EMBOSS_MAX_CAP_MM } from '../app/gizmoSafeLimits';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { formatNumericDraft, NumericDraftInput, stepNumericDraft, validateNumericDraft, type NumericDraftInputProps, type NumericDraftRule } from './NumericDraftInput';
import { CellGridControls } from './cellGridControls';
import { FaceThreadControls, SheetUnfoldControls } from './sheetAndThreadControls';
import {
  applyHoleThreadPreset,
  farSeatKindOf,
  HOLE_THREAD_SERIES,
  isFilletG2,
  patchSurfaceEmbossNode,
  RULE_COUNTERSINK_ANGLE,
  RULE_OFFSET,
  RULE_POSITIVE_HALF,
  RULE_ROTATION,
  SEG_ACTIVE,
  SEG_IDLE,
  setExtrudeEndCondition,
  setFilletContinuity,
  setFilletCorner,
  setHoleFarSeat,
  THREAD_SERIES_GROUPS,
} from './tierAPatchHelpers';

export {
  formatNumericDraft,
  NumericDraftInput,
  stepNumericDraft,
  validateNumericDraft,
  type NumericDraftInputProps,
  type NumericDraftRule,
};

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
  onSubmitPatch,
}: {
  readonly node: ModelNode | undefined;
  readonly nodes?: readonly ModelNode[];
  readonly nodeIndex?: number;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled?: boolean;
  readonly onPatch: (next: ModelNode) => void;
  readonly onSubmitPatch?: (next: ModelNode, opener?: HTMLElement | null) => void;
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
          <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
            <span>{t('v0523.thread.preset')}</span>
            <Select
              disabled={disabled}
              value={matchedThread?.designation || '__none__'}
              onValueChange={v => onPatch(applyHoleThreadPreset(node, v === '__none__' ? null : v))}
            >
              <SelectTrigger
                size="sm"
                aria-label={t('v0523.thread.preset')}
                data-thread-preset="hole"
                className="h-7 min-w-0 flex-1 max-w-[12.5rem] font-mono text-[12px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('v0523.thread.none')}</SelectItem>
                {THREAD_SERIES_GROUPS.filter(([series]) => HOLE_THREAD_SERIES.has(series)).map(([series, labelKey]) => {
                  const items = holeCatalog.filter(entry => entry.series === series);
                  if (!items.length) return null;
                  return (
                    <SelectGroup key={series}>
                      <SelectLabel>{t(labelKey)}</SelectLabel>
                      {items.map(entry => (
                        <SelectItem key={entry.designation} value={entry.designation}>
                          {entry.designation}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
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
              rule={{ ...RULE_POSITIVE_HALF, max: SURFACE_EMBOSS_MAX_CAP_MM }}
              className="h-7 w-24 px-2 text-right font-mono text-[12px]"
              onCommit={v => onPatch(patchSurfaceEmbossNode(node, { depth: Math.min(SURFACE_EMBOSS_MAX_CAP_MM, v) }))}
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
    return <SheetUnfoldControls node={node} parameters={parameters} disabled={disabled} onPatch={onPatch} onSubmitPatch={onSubmitPatch} />;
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

export {
  listClosedCellSketches,
  patchCellGridNode,
  type CellGridSketchOption,
} from './cellGridControls';
export {
  applyFaceThreadPreset,
  applyHoleThreadPreset,
  applySheetUnfoldMethod,
  farSeatKindOf,
  isFilletG2,
  patchSurfaceEmbossNode,
  setExtrudeEndCondition,
  setFaceThreadMode,
  setFilletContinuity,
  setFilletCorner,
  setHoleFarSeat,
  type FarSeatKind,
} from './tierAPatchHelpers';
