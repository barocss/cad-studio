/**
 * Parametric Assembly Solver, Exact Interference, `#30863` BOM Rollup (`indented | flat | per-parent`),
 * Exploded Transform Telemetry, and STEP AP242 Export section backed by `@barocss/cad/assembly`.
 */
import { useMemo, useState } from 'react';
import type { AssemblyBomMode } from '@barocss/cad/assembly';
import type { Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  evaluateStudioSdkAssembly,
  exportStudioSdkAssemblyStep,
  SDK_ASSEMBLY_BOM_MODES,
} from '../assembly/sdkAssemblyBridge';
import { downloadBytes } from './files';
import { CONTROL, FIELD } from './panelStyles';

export interface AssemblySdkInspectorSectionProps {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly name: string;
  readonly onSelectBodies?: (selection: Selection) => void;
  readonly onSelectInstance?: (instanceId: string) => void;
}

export function AssemblySdkInspectorSection({
  doc,
  bodies,
  name,
  onSelectBodies,
  onSelectInstance,
}: AssemblySdkInspectorSectionProps) {
  const [bomMode, setBomMode] = useState<AssemblyBomMode>('per-parent');
  const [explodePct, setExplodePct] = useState<number>(0);

  const report = useMemo(
    () => evaluateStudioSdkAssembly(doc, bodies, {
      assemblyName: name || 'Studio Assembly',
      bomMode,
      explodeScale: explodePct / 100,
    }),
    [doc, bodies, name, bomMode, explodePct],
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
    if (!report || !onSelectBodies) return;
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
  const interferingPairs = interference.pairs.filter(p => p.interfering);
  const maxDispMm = Object.values(exploded.displacements).reduce((acc, d) => {
    const mag = Math.hypot(d[0], d[1], d[2]);
    return mag > acc ? mag : acc;
  }, 0);

  return (
    <section
      className="card props mb-2"
      data-sdk-assembly-panel="true"
      aria-label="Assembly Solver, Interference & BOM"
    >
      <div className="card-title flex items-center justify-between gap-1">
        <span>ASSEMBLY SOLVER &amp; BOM</span>
        <Badge
          variant={interference.hasInterference ? 'destructive' : 'secondary'}
          data-sdk-interference-badge="true"
          data-sdk-clash-count={interference.interferingPairCount}
          className="font-mono text-[9.5px]"
        >
          {interference.hasInterference
            ? `${interference.interferingPairCount} clash${interference.interferingPairCount === 1 ? '' : 'es'}`
            : '0 clashes'}
        </Badge>
      </div>

      {/* Solver & Clearance Telemetry */}
      <div className="grid grid-cols-3 gap-1 rounded border border-border/60 bg-muted/20 p-1.5 text-center font-mono text-[10px]">
        <div>
          <div className="text-[9px] uppercase text-muted-foreground">Parts</div>
          <div className="font-semibold text-foreground" data-sdk-assembly-parts={bom.totalPartCount}>
            {bom.totalPartCount} ({bom.uniquePartCount} uniq)
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-muted-foreground">Min Clear</div>
          <div className="font-semibold text-foreground" data-sdk-min-clearance="true">
            {Number.isFinite(clearance.minClearanceMm) ? `${clearance.minClearanceMm.toFixed(2)} mm` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase text-muted-foreground">Total Mass</div>
          <div className="font-semibold text-foreground">
            {(bom.totalMassKg * 1000).toFixed(1)} g
          </div>
        </div>
      </div>

      {/* Exact B-Rep Interference Pairs */}
      {interferingPairs.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1" data-sdk-clash-list="true">
          <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-amber-300">
            Exact B-Rep Interference ({interference.totalInterferenceVolumeMm3.toFixed(1)} mm³)
          </div>
          {interferingPairs.slice(0, 4).map(pair => (
            <button
              key={`${pair.idA}::${pair.idB}`}
              type="button"
              data-sdk-clash-pair={`${pair.idA}:${pair.idB}`}
              onClick={() => handleSelectPair(pair.idA, pair.idB)}
              className="flex items-center justify-between gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-left font-mono text-[10px] text-amber-200 hover:bg-amber-500/20"
            >
              <span className="truncate">{pair.idA} ∩ {pair.idB}</span>
              <span className="shrink-0 font-semibold">{pair.interferenceVolumeMm3.toFixed(1)} mm³</span>
            </button>
          ))}
        </div>
      )}

      {/* #30863 BOM Rollup Mode */}
      <div className="mt-2 flex flex-col gap-1">
        <label className={FIELD}>
          <span>BOM Mode</span>
          <NativeSelect
            className={CONTROL}
            aria-label="Assembly BOM rollup mode"
            data-sdk-bom-mode
            value={bomMode}
            onChange={e => setBomMode(e.target.value as AssemblyBomMode)}
          >
            {SDK_ASSEMBLY_BOM_MODES.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </NativeSelect>
        </label>

        <Table className="bom-table mt-1" aria-label="Assembly SDK BOM table" data-sdk-bom-table="true">
          <TableHeader>
            <TableRow>
              <TableHead className="w-7">#</TableHead>
              <TableHead>Part</TableHead>
              <TableHead className="w-10 text-right">Qty</TableHead>
              <TableHead className="w-14 text-right">Mass</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bom.rows.slice(0, 8).map(row => (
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

      {/* Explode Transform Telemetry + STEP AP242 Export */}
      <div className="mt-2 flex flex-col gap-1 border-t border-border/60 pt-1.5">
        <div className="flex items-center justify-between gap-2 text-[10.5px]">
          <span className="text-muted-foreground">Explode Factor</span>
          <span className="font-mono text-foreground" data-sdk-explode-readout="true">
            {explodePct}%{explodePct > 0 ? ` (max ${maxDispMm.toFixed(1)} mm)` : ''}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={10}
          aria-label="Assembly explode factor"
          data-sdk-explode-slider
          value={explodePct}
          onChange={e => setExplodePct(Number(e.target.value))}
          className="h-1 w-full cursor-pointer accent-primary"
        />
        <div className="mt-1 flex items-center justify-between gap-1.5">
          <span className="font-mono text-[9.5px] text-muted-foreground">
            Solve: {report.solved.status} · {report.solved.degreesOfFreedom} DOF
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-sdk-export-ap242
            onClick={handleExportStep}
          >
            Export STEP AP242
          </Button>
        </div>
      </div>
    </section>
  );
}
