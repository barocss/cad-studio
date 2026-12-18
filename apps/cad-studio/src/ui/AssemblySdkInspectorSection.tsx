/**
 * Parametric Assembly Solver, Exact Interference, `#30863` BOM Rollup (`indented | flat | per-parent`),
 * Exploded Transform Telemetry, and STEP AP242 Export section backed by `@barocss/cad/assembly`.
 */
import { useMemo, useState } from 'react';
import type { AssemblyBomMode } from '@barocss/cad/assembly';
import type { Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { createValueStore, useStoreValue, type ValueStore } from '../state/valueStore';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect } from '@/components/ui/native-select';
import { Slider } from '@/components/ui/slider';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  classifyAssemblyPairUi,
  evaluateStudioSdkAssembly,
  exportStudioSdkAssemblyStep,
  SDK_ASSEMBLY_BOM_MODES,
} from '../assembly/sdkAssemblyBridge';
import { downloadBytes } from './files';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { filterDistinctActiveInterferencePairs, summarizeDistinctInterferencePairs } from '../assembly/interferencePairs';
import { evaluateSampleHomePose } from '../assembly/interferenceTriage';
import { resolveMechanismSolverDisplay } from '../robotics/solverStatusDisplay';
import { CONTROL, FIELD } from './panelStyles';

export interface AssemblySdkInspectorSectionProps {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly name: string;
  readonly hideBomTable?: boolean;
  readonly explodeStore?: ValueStore<number>;
  readonly onSelectBodies?: (selection: Selection) => void;
  readonly onSelectInstance?: (instanceId: string) => void;
}

const FALLBACK_EXPLODE_STORE = createValueStore(0);

export function AssemblySdkInspectorSection({
  doc,
  bodies,
  name,
  hideBomTable = false,
  explodeStore,
  onSelectBodies,
  onSelectInstance,
}: AssemblySdkInspectorSectionProps) {
  const t = useStudioT();
  const [bomMode, setBomMode] = useState<AssemblyBomMode>('flat');
  const [localExplodePct, setLocalExplodePct] = useState<number>(0);
  const storeExplodeFactor = useStoreValue(explodeStore ?? FALLBACK_EXPLODE_STORE, Boolean(explodeStore));
  const explodePct = explodeStore ? Math.round(Math.max(0, Math.min(1, storeExplodeFactor)) * 100) : localExplodePct;
  const setExplodePct = (nextPct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
    if (explodeStore) explodeStore.set(clamped / 100);
    else setLocalExplodePct(clamped);
  };
  const [inferPressFit, setInferPressFit] = useState<boolean>(true);

  const report = useMemo(
    () => evaluateStudioSdkAssembly(doc, bodies, {
      assemblyName: name || 'Studio Assembly',
      bomMode,
      explodeScale: explodePct / 100,
      ...(inferPressFit ? { inferPressFitMaxDepthMm: 0.05 } : {}),
    }),
    [doc, bodies, name, bomMode, explodePct, inferPressFit],
  );

  const handleSelectPart = (partId: string) => {
    if (!report) return;
    const mapped = report.partMappings.get(partId);
    if (!mapped) return;
    if (mapped.instanceId && onSelectInstance) {
      onSelectInstance(mapped.instanceId);
    } else if (mapped.bodyIndex !== undefined && onSelectBodies) {
      onSelectBodies({ faces: [], edges: [], bodies: [mapped.bodyIndex] });
    }
  };

  const handleSelectPair = (idA: string, idB: string) => {
    if (!report || !onSelectBodies || idA === idB) return;
    const mapA = report.partMappings.get(idA);
    const mapB = report.partMappings.get(idB);
    const indices = [mapA?.bodyIndex, mapB?.bodyIndex].filter((v): v is number => v !== undefined);
    if (indices.length > 0) {
      onSelectBodies({ faces: [], edges: [], bodies: indices });
    } else if (mapA?.instanceId && onSelectInstance) {
      onSelectInstance(mapA.instanceId);
    }
  };

  const handleExportStep = () => {
    if (!report) return;
    const stepText = exportStudioSdkAssemblyStep(report, { exploded: explodePct > 0 });
    const suffix = explodePct > 0 ? `-exploded-${explodePct}pct` : '';
    downloadBytes(
      new TextEncoder().encode(stepText),
      `${(name || 'assembly').replace(/[^A-Za-z0-9_-]/g, '_')}${suffix}-ap242.step`,
      'application/step',
    );
  };

  if (!report) return null;

  const { interference, clearance, bom, exploded } = report;
  const activePairs = filterDistinctActiveInterferencePairs(interference.pairs);
  const pairSummary = summarizeDistinctInterferencePairs(activePairs);
  const maxDispMm = Object.values(exploded.displacements).reduce((acc, d) => {
    const mag = Math.hypot(d[0], d[1], d[2]);
    return mag > acc ? mag : acc;
  }, 0);
  const homePoseTriage = evaluateSampleHomePose(
    name || 'assembly',
    activePairs.map(pair => ({
      partA: pair.idA,
      partB: pair.idB,
      volumeMm3: pair.interferenceVolumeMm3,
      penetrationDepthMm: pair.interferenceDepthMm,
    })),
  );
  const solverDisplay = resolveMechanismSolverDisplay({
    rawOverConstrained: report.solved.status === 'over-constrained',
    movableJointCount: report.solved.degreesOfFreedom,
    motionPass: report.solved.degreesOfFreedom > 0 && report.solved.status !== 'conflicting',
    dof: report.solved.degreesOfFreedom,
  });
  const solveStatusLabel =
    solverDisplay.state === 'redundant-ok'
      ? t('assemble.panel.status.redundantOk')
      : report.solved.status === 'fully-constrained'
        ? t('assemble.panel.status.solved')
        : report.solved.status === 'under-constrained'
          ? t('assemble.panel.status.under-constrained')
          : report.solved.status === 'over-constrained'
            ? t('assemble.panel.status.over-constrained')
            : t('assemble.panel.status.conflicting');
  const localizePairLabel = (pair: (typeof activePairs)[number], fallback: string) => {
    if (pair.classification === 'intentional') {
      const kind = pair.intentionalKind ?? 'press-fit';
      return pair.inferred
        ? t('assemble.pair.intentionalInferred', { kind })
        : t('assemble.pair.intentional', { kind });
    }
    if (pair.classification === 'collision') {
      return pair.allowanceExceeded
        ? t('assemble.pair.collisionExceeded')
        : t('assemble.pair.collision');
    }
    if (pair.classification === 'contact') return t('assemble.pair.contact');
    if (pair.classification === 'clear') return t('assemble.pair.clear');
    return fallback;
  };

  return (
    <section
      className="card props mb-2"
      data-sdk-assembly-panel="true"
      aria-label={t('assemble.panel.title')}
    >
      <div className="card-title flex items-center justify-between gap-1">
        <span>{t('assemble.panel.title')}</span>
        <Badge
          variant={pairSummary.hasCollision ? 'destructive' : 'secondary'}
          data-sdk-interference-badge="true"
          data-sdk-clash-count={pairSummary.collisionPairCount}
          data-sdk-intentional-count={pairSummary.intentionalPairCount}
          className="font-mono text-[9.5px]"
        >
          {pairSummary.hasCollision
            ? t('assemble.panel.collisions', { count: pairSummary.collisionPairCount })
            : pairSummary.intentionalPairCount > 0
              ? t('assemble.panel.pressFit', { count: pairSummary.intentionalPairCount })
              : t('assemble.panel.zeroCollisions')}
        </Badge>
      </div>

      {/* Solver & Clearance Telemetry */}
      <div className="grid grid-cols-3 gap-1 rounded border border-border/60 bg-muted/20 p-1.5 text-center font-mono text-[10px]">
        <div>
          <div className="text-[9px] uppercase text-muted-foreground">{t('assemble.panel.parts')}</div>
          <div className="font-semibold text-foreground" data-sdk-assembly-parts={bom.totalPartCount}>
            {bom.totalPartCount} ({bom.uniquePartCount})
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-muted-foreground">{t('assemble.panel.minClear')}</div>
          <div className="font-semibold text-foreground" data-sdk-min-clearance="true">
            {Number.isFinite(clearance.minClearanceMm) ? `${clearance.minClearanceMm.toFixed(2)} mm` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-muted-foreground">{t('assemble.panel.totalMass')}</div>
          <div className="font-semibold text-foreground">
            {(bom.totalMassKg * 1000).toFixed(1)} g
          </div>
        </div>
      </div>

      {/* #29179 Press-fit inference toggle */}
      <label className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
        <span>{t('assemble.panel.autoPressFit')}</span>
        <Checkbox
          aria-label={t('assemble.panel.autoPressFit')}
          data-sdk-infer-pressfit="true"
          checked={inferPressFit}
          onCheckedChange={checked => setInferPressFit(checked)}
        />
      </label>

      {/* Exact B-Rep Interference & Contact Pairs (#29179) */}
      {activePairs.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1" data-sdk-clash-list="true">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
            <span>{t('assemble.panel.pairClass')}</span>
            <span className="font-mono">
              {t('assemble.panel.clashVol', { vol: pairSummary.totalCollisionVolumeMm3.toFixed(1) })}
            </span>
          </div>
          <div
            className="text-[10px] text-muted-foreground"
            data-sdk-interference-triage="true"
            data-sdk-home-clean={homePoseTriage.isHomePoseClean ? 'true' : 'false'}
          >
            {homePoseTriage.isHomePoseClean
              ? t('assemble.interference.homeClean', { contacts: homePoseTriage.contactCount })
              : t('assemble.interference.triageSummary', {
                  penetrations: homePoseTriage.penetrationCount,
                  contacts: homePoseTriage.contactCount,
                })}
          </div>
          {activePairs.slice(0, 5).map(pair => {
            const cls = classifyAssemblyPairUi(pair);
            return (
              <Button
                key={`${pair.idA}::${pair.idB}`}
                type="button"
                size="xs"
                variant="outline"
                data-sdk-clash-pair={`${pair.idA}:${pair.idB}`}
                data-sdk-pair-class={pair.classification}
                onClick={() => handleSelectPair(pair.idA, pair.idB)}
                className="flex h-auto w-full flex-col items-stretch gap-0.5 px-2 py-1 text-left font-mono text-[10px]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-semibold text-foreground">{pair.idA} ∩ {pair.idB}</span>
                  <Badge
                    variant={cls.tone === 'danger' ? 'destructive' : cls.tone === 'ok' ? 'secondary' : 'outline'}
                    className="font-mono text-[9px]"
                  >
                    {localizePairLabel(pair, cls.label)}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-[9.5px] text-muted-foreground">
                  <span>{t('assemble.panel.depthLabel', { depth: pair.interferenceDepthMm.toFixed(3) })}</span>
                  <span>{pair.interferenceVolumeMm3.toFixed(2)} mm³</span>
                </div>
              </Button>
            );
          })}
        </div>
      )}

      {/* #30863 BOM Rollup Mode (omitted when unified BomPanel is already open above) */}
      {!hideBomTable && (
        <div className="mt-2 flex flex-col gap-1">
          <label className={FIELD}>
            <span>{t('assemble.panel.bomMode')}</span>
            <NativeSelect
              className={CONTROL}
              aria-label={t('assemble.panel.bomMode')}
              data-sdk-bom-mode
              value={bomMode}
              onChange={e => setBomMode(e.target.value as AssemblyBomMode)}
            >
              {SDK_ASSEMBLY_BOM_MODES.map(opt => (
                <option key={opt.id} value={opt.id}>
                  {opt.id === 'indented' ? t('assemble.bom.indented') : opt.id === 'flat' ? t('assemble.bom.flat') : t('assemble.bom.perParent')}
                </option>
              ))}
            </NativeSelect>
          </label>

          <Table className="bom-table mt-1" aria-label="Assembly SDK BOM table" data-sdk-bom-table="true">
            <TableHeader>
              <TableRow>
                <TableHead className="w-7">#</TableHead>
                <TableHead>{t('assemble.panel.colPart')}</TableHead>
                <TableHead className="w-10 text-right">{t('assemble.panel.colQty')}</TableHead>
                <TableHead className="w-14 text-right">{t('assemble.panel.colMass')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bom.rows.map(row => (
                <TableRow
                  key={`${row.itemNumber}-${row.path}`}
                  className="cursor-pointer hover:bg-muted/30"
                  onClick={() => handleSelectPart(row.path)}
                >
                  <TableCell className="mono text-[10px]">{row.itemNumber}</TableCell>
                  <TableCell
                    className="truncate text-[10.5px]"
                    title={`${row.name} (${row.partNumber})`}
                    style={row.level > 0 ? { paddingLeft: `${0.4 + row.level * 0.55}rem` } : undefined}
                  >
                    {row.name}
                  </TableCell>
                  <TableCell className="mono text-right text-[10px]">
                    {bomMode === 'per-parent' ? row.perParentQuantity : row.quantity}
                  </TableCell>
                  <TableCell className="mono text-right text-[10px]">
                    {(row.totalMassKg * 1000).toFixed(0)}g
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Explode Transform Telemetry + STEP AP242 Export */}
      <div className="mt-2 flex flex-col gap-1 border-t border-border/60 pt-1.5">
        <div className="flex items-center justify-between gap-2 text-[10.5px]">
          <span className="text-muted-foreground">{t('assemble.panel.explodeFactor')}</span>
          <span className="font-mono text-foreground" data-sdk-explode-readout="true">
            {explodePct}%{explodePct > 0 ? ` (${t('assemble.panel.explodeMax', { mm: maxDispMm.toFixed(1) })})` : ''}
          </span>
        </div>
        <Slider
          min={0}
          max={100}
          step={10}
          aria-label={t('assemble.panel.explodeFactor')}
          data-sdk-explode-slider
          value={explodePct}
          onValueChange={setExplodePct}
          className="h-1 w-full"
        />
        <div className="mt-1 flex items-center justify-between gap-1.5">
          <span
            className="font-mono text-[9.5px] text-muted-foreground"
            data-sdk-solve-status={report.solved.status}
            data-sdk-solver-display={solverDisplay.state}
          >
            {t('assemble.panel.solveLabel', { status: solveStatusLabel, dof: solverDisplay.dof })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-sdk-export-ap242
            onClick={handleExportStep}
          >
            {t('assemble.panel.exportStepAp242')}
          </Button>
        </div>
      </div>
    </section>
  );
}
