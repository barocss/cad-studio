/**
 * Modal & Linear Buckling FEA + External Solver Bridge (`CalculiX .inp` / `OpenFOAM` / `Elmer .sif` / `VTK` import)
 * powered by `@barocss/cad-cae`, `@barocss/cad-cae/fea`, and `@barocss/cad-cae/solver-bridge`.
 *
 * Strictly built on `@barocss/studio-ui` primitives (0 raw HTML controls, 0 inline styles).
 */
import { useMemo, useRef, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  computeMassGrams,
  evaluateModalMeshMass,
  resolveModalConstraintBinding,
} from '../fea/modalMassCheck';
import {
  solveLinearBuckling,
  solveStructuralModal,
  type LinearBucklingResult,
  type StructuralModalResult,
} from '@barocss/cad-cae';
import {
  FEA_MATERIALS,
  generateHexBoxFeaMesh,
  selectFeaNodesOnPlane,
  type FeaMaterialId,
} from '@barocss/cad-cae/fea';
import {
  exportCalculixDeck,
  exportElmerSif,
  exportOpenFoamCase,
  externalSolverResultToEngineeringReport,
  parseLegacyVtkAscii,
  type ExternalSolverKind,
} from '@barocss/cad-cae/solver-bridge';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PropertyRow } from '@/components/ui/fields';
import { Input } from '@/components/ui/input';
import { PanelCard, StatusBanner } from '@/components/ui/panel';

export type AdvancedStudyKind = 'static' | 'modal' | 'buckling';

export interface SimulateAdvancedSolverSectionProps {
  readonly bodies: readonly BodyResult[];
  readonly material: FeaMaterialId;
  readonly activeStudy: AdvancedStudyKind;
  readonly onActiveStudy: (kind: AdvancedStudyKind) => void;
  readonly selectedFixedFaceIds?: readonly string[];
  readonly meshDivisions?: number;
  readonly staticOverlayActive?: boolean;
}

/** Deterministic input signature for Modal/Buckling result freshness tracking (#1004). */
export function buildAdvancedStudyInputSignature(input: {
  readonly material: FeaMaterialId;
  readonly partDims: readonly [number, number, number];
  readonly meshDivisions?: number;
  readonly refLoadN?: number;
}): string {
  const dims = input.partDims.map(v => v.toFixed(3)).join('x');
  const mesh = input.meshDivisions !== undefined ? String(input.meshDivisions) : 'default';
  const load = input.refLoadN !== undefined ? String(input.refLoadN) : 'na';
  return `${input.material}|${dims}|${mesh}|${load}`;
}

/** Returns true when a solved Modal or Buckling result no longer matches current study inputs (#1004). */
export function isAdvancedStudyResultStale(
  solvedSignature: string | null,
  currentSignature: string,
): boolean {
  return solvedSignature !== null && solvedSignature !== currentSignature;
}

export interface ImportedVtkSummary {
  readonly filename: string;
  readonly nodeCount: number;
  readonly fieldCount: number;
  readonly maxStressMPa: number | null;
  readonly headline: string;
}

const STUDY_TABS = Object.freeze([
  Object.freeze({ id: 'static' as AdvancedStudyKind, label: 'Static' }),
  Object.freeze({ id: 'modal' as AdvancedStudyKind, label: 'Modal' }),
  Object.freeze({ id: 'buckling' as AdvancedStudyKind, label: 'Buckling' }),
] as const);

function partDimensionsFromBodies(bodies: readonly BodyResult[]): readonly [number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const b of bodies) {
    const pos = b.mesh.positions;
    for (let i = 0; i + 2 < pos.length; i += 3) {
      if (pos[i] < minX) minX = pos[i];
      if (pos[i + 1] < minY) minY = pos[i + 1];
      if (pos[i + 2] < minZ) minZ = pos[i + 2];
      if (pos[i] > maxX) maxX = pos[i];
      if (pos[i + 1] > maxY) maxY = pos[i + 1];
      if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
    }
  }
  if (!Number.isFinite(minX)) return [60, 20, 10];
  return [
    Math.max(4, maxX - minX),
    Math.max(4, maxY - minY),
    Math.max(4, maxZ - minZ),
  ];
}

function partVolumeMm3FromBodies(bodies: readonly BodyResult[]): number {
  let total = 0;
  for (const b of bodies) {
    const pos = b.mesh.positions;
    const idx = b.mesh.indices;
    let bodyVol = 0;
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const i0 = idx[t] * 3;
      const i1 = idx[t + 1] * 3;
      const i2 = idx[t + 2] * 3;
      const x0 = pos[i0], y0 = pos[i0 + 1], z0 = pos[i0 + 2];
      const x1 = pos[i1], y1 = pos[i1 + 1], z1 = pos[i1 + 2];
      const x2 = pos[i2], y2 = pos[i2 + 1], z2 = pos[i2 + 2];
      bodyVol += (
        x0 * (y1 * z2 - z1 * y2)
        - y0 * (x1 * z2 - z1 * x2)
        + z0 * (x1 * y2 - y1 * x2)
      ) / 6;
    }
    total += Math.abs(bodyVol);
  }
  return total;
}

/** Runs 3D solid natural frequency (Modal) analysis via `@barocss/cad-cae` `solveStructuralModal`. */
export function runStudioModalStudy(
  bodies: readonly BodyResult[],
  material: FeaMaterialId,
  modeCount = 4,
): StructuralModalResult {
  const [lx, ly, lz] = partDimensionsFromBodies(bodies);
  const { mesh } = generateHexBoxFeaMesh([[0, 0, 0], [lx, ly, lz]], [5, 2, 2]);
  const fixedNodes = selectFeaNodesOnPlane(mesh, [0, 0, 0], [1, 0, 0], 1e-4);
  return solveStructuralModal({
    mesh,
    material,
    fixedConstraints: fixedNodes.map(nodeIndex => ({ nodeIndex })),
    modeCount,
    maxIterations: 40,
  });
}

/** Runs 3D solid linear eigenvalue buckling analysis via `@barocss/cad-cae` `solveLinearBuckling`. */
export function runStudioBucklingStudy(
  bodies: readonly BodyResult[],
  material: FeaMaterialId,
  referenceLoadN = 1000,
): LinearBucklingResult {
  const [lx, ly, lz] = partDimensionsFromBodies(bodies);
  const { mesh } = generateHexBoxFeaMesh([[0, 0, 0], [lx, ly, lz]], [5, 2, 2]);
  const fixedNodes = selectFeaNodesOnPlane(mesh, [0, 0, 0], [1, 0, 0], 1e-4);
  const loadedNodes = selectFeaNodesOnPlane(mesh, [lx, 0, 0], [1, 0, 0], 1e-4);
  const perNode = -Math.abs(referenceLoadN) / Math.max(1, loadedNodes.length);
  return solveLinearBuckling({
    mesh,
    material,
    fixedConstraints: fixedNodes.map(nodeIndex => ({ nodeIndex })),
    referenceLoads: loadedNodes.map(nodeIndex => ({ nodeIndex, forceN: [perNode, 0, 0] })),
    modeCount: 3,
    maxIterations: 40,
  });
}

/** Exports an external solver bundle (`calculix` `.inp`, `openfoam` case, or `elmer` `.sif`) via `@barocss/cad-cae/solver-bridge`. */
export function buildExternalSolverBundleForBodies(
  solver: ExternalSolverKind,
  bodies: readonly BodyResult[],
  material: FeaMaterialId,
  jobName = 'barocss_part',
) {
  const [lx, ly, lz] = partDimensionsFromBodies(bodies);
  const { mesh } = generateHexBoxFeaMesh([[0, 0, 0], [lx, ly, lz]], [4, 2, 2]);
  const fixedNodes = selectFeaNodesOnPlane(mesh, [0, 0, 0], [1, 0, 0], 1e-4);
  const loadedNodes = selectFeaNodesOnPlane(mesh, [lx, 0, 0], [1, 0, 0], 1e-4);
  const perNodeZ = -250 / Math.max(1, loadedNodes.length);

  if (solver === 'calculix') {
    return exportCalculixDeck({
      jobName,
      mesh,
      material,
      fixedConstraints: fixedNodes.map(nodeIndex => ({ nodeIndex })),
      nodalLoads: loadedNodes.map(nodeIndex => ({ nodeIndex, forceN: [0, 0, perNodeZ] })),
      analysisType: 'static',
    });
  }
  if (solver === 'openfoam') {
    const first = bodies[0]?.mesh;
    const geometry = first && first.positions.length >= 9 && first.indices.length >= 3
      ? { positions: first.positions, indices: first.indices }
      : {
          positions: new Float32Array([0, 0, 0, lx, 0, 0, lx, ly, 0, 0, ly, 0]),
          indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        };
    return exportOpenFoamCase({
      partName: jobName,
      geometry,
      inletVelocityMPerS: [5, 0, 0],
      cellResolution: [16, 10, 10],
    });
  }
  return exportElmerSif({
    jobName,
    mesh,
    material,
    physics: 'linear-elastic',
    boundaryConditions: [
      { id: 1, name: 'FixedSupport', targetBoundaries: [1], displacementX: 0, displacementY: 0, displacementZ: 0 },
      { id: 2, name: 'AppliedLoad', targetBoundaries: [2], normalForcePa: 1e6 },
    ],
  });
}

/** Parses a legacy ASCII VTK result file and extracts a normalized engineering report fragment. */
export function summarizeImportedVtkAscii(filename: string, sourceText: string): ImportedVtkSummary {
  const parsed = parseLegacyVtkAscii(sourceText);
  const report = externalSolverResultToEngineeringReport(parsed);
  const maxStressMPa = report.fea?.maxVonMisesMPa ?? null;
  return {
    filename,
    nodeCount: parsed.nodeCount,
    fieldCount: parsed.fields.length,
    maxStressMPa,
    headline: maxStressMPa !== null
      ? `${parsed.nodeCount} nodes · Max Von Mises ${maxStressMPa.toFixed(1)} MPa`
      : `${parsed.nodeCount} nodes · ${parsed.fields.length} field(s) imported`,
  };
}

export function SimulateAdvancedSolverSection({
  bodies,
  material,
  activeStudy,
  onActiveStudy,
  selectedFixedFaceIds = [],
  meshDivisions,
  staticOverlayActive = false,
}: SimulateAdvancedSolverSectionProps) {
  const t = useStudioT();
  const [modalResult, setModalResult] = useState<StructuralModalResult | null>(null);
  const [modalSolvedSig, setModalSolvedSig] = useState<string | null>(null);
  const [bucklingResult, setBucklingResult] = useState<LinearBucklingResult | null>(null);
  const [bucklingSolvedSig, setBucklingSolvedSig] = useState<string | null>(null);
  const [refLoadN, setRefLoadN] = useState<number>(1000);
  const [solverNotice, setSolverNotice] = useState<string | null>(null);
  const [vtkSummary, setVtkSummary] = useState<ImportedVtkSummary | null>(null);
  const [solverError, setSolverError] = useState<string | null>(null);
  const vtkInputRef = useRef<HTMLInputElement>(null);

  const partDims = useMemo(() => partDimensionsFromBodies(bodies), [bodies]);
  const modalMassReport = useMemo(() => {
    const bboxVol = partDims[0] * partDims[1] * partDims[2];
    const actualVol = partVolumeMm3FromBodies(bodies);
    const density = FEA_MATERIALS[material].densityKgPerM3;
    return evaluateModalMeshMass({
      meshSource: 'bounding-box',
      meshVolumeMm3: bboxVol,
      actualVolumeMm3: actualVol > 0 ? actualVol : bboxVol,
      densityKgPerM3: density,
    });
  }, [bodies, material, partDims]);
  const modalConstraint = useMemo(
    () => resolveModalConstraintBinding({
      selectedFaceIds: selectedFixedFaceIds,
      fallbackPlane: 'min-x',
    }),
    [selectedFixedFaceIds],
  );
  const actualMassDisplayG = useMemo(() => {
    const actualVol = partVolumeMm3FromBodies(bodies);
    return computeMassGrams(actualVol > 0 ? actualVol : partDims[0] * partDims[1] * partDims[2], FEA_MATERIALS[material].densityKgPerM3);
  }, [bodies, material, partDims]);

  const modalInputSig = useMemo(
    () => buildAdvancedStudyInputSignature({ material, partDims, meshDivisions }),
    [material, partDims, meshDivisions],
  );
  const bucklingInputSig = useMemo(
    () => buildAdvancedStudyInputSignature({ material, partDims, meshDivisions, refLoadN }),
    [material, partDims, meshDivisions, refLoadN],
  );
  const modalStale = isAdvancedStudyResultStale(modalSolvedSig, modalInputSig);
  const bucklingStale = isAdvancedStudyResultStale(bucklingSolvedSig, bucklingInputSig);

  const handleRunModal = () => {
    setSolverError(null);
    try {
      setModalResult(runStudioModalStudy(bodies, material, 4));
      setModalSolvedSig(modalInputSig);
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRunBuckling = () => {
    setSolverError(null);
    try {
      setBucklingResult(runStudioBucklingStudy(bodies, material, refLoadN));
      setBucklingSolvedSig(bucklingInputSig);
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportSolver = (solver: ExternalSolverKind) => {
    setSolverError(null);
    try {
      const bundle = buildExternalSolverBundleForBodies(solver, bodies, material);
      const primaryContent = bundle.files[bundle.entryFile] ?? Object.values(bundle.files)[0] ?? '';
      const blob = new Blob([primaryContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = bundle.entryFile.split('/').pop() ?? `barocss-${solver}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      setSolverNotice(
        `Exported ${solver.toUpperCase()} (${Object.keys(bundle.files).length} file${Object.keys(bundle.files).length > 1 ? 's' : ''}, ${bundle.meshStats.elementCount} elem · ${bundle.entryFile})`,
      );
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleVtkFile = async (file: File) => {
    setSolverError(null);
    try {
      const text = await file.text();
      setVtkSummary(summarizeImportedVtkAscii(file.name, text));
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="mt-2 flex flex-col gap-2" data-simulate-advanced-section="true">
      {/* Study Type Switcher: Static | Modal | Buckling */}
      <PanelCard className="flex flex-col gap-2" aria-label="FEA Study Switcher">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
            FEA Study Type
          </span>
          <Badge variant="outline" className="font-mono text-[9.5px]">
            {partDims[0].toFixed(0)}×{partDims[1].toFixed(0)}×{partDims[2].toFixed(0)} mm
          </Badge>
        </div>
        <div className="grid grid-cols-3 gap-1" role="tablist" aria-label="Simulation study type">
          {STUDY_TABS.map(tab => (
            <Button
              key={tab.id}
              type="button"
              size="xs"
              variant={activeStudy === tab.id ? 'default' : 'outline'}
              role="tab"
              aria-selected={activeStudy === tab.id}
              data-sim-study-tab={tab.id}
              onClick={() => onActiveStudy(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        {activeStudy !== 'static' && staticOverlayActive && (
          <StatusBanner tone="info" data-sim-static-overlay-notice="true">
            {t('simulate.freshness.staticOverlayNotice', {
              study: activeStudy === 'buckling' ? 'Buckling' : 'Modal',
            })}
          </StatusBanner>
        )}

        {activeStudy === 'modal' && (
          <div className="flex flex-col gap-1.5" data-sim-modal-panel="true">
            {modalResult && modalStale && (
              <StatusBanner tone="warn" data-sim-modal-stale="true">
                <div className="flex items-center justify-between gap-2">
                  <span>{t('simulate.freshness.modalStale')}</span>
                  <Button type="button" size="xs" variant="outline" onClick={handleRunModal}>
                    {t('simulate.freshness.resolveBtn')}
                  </Button>
                </div>
              </StatusBanner>
            )}
            <Button type="button" size="sm" variant="default" data-sim-run-modal="true" onClick={handleRunModal}>
              Solve Modal Frequencies (f₁–f₄)
            </Button>
            {modalResult && (
              <div className="flex flex-col gap-0.5 rounded border border-border/60 bg-background/60 p-2">
                {modalResult.modes.map(mode => (
                  <PropertyRow
                    key={mode.modeIndex}
                    label={`Mode ${mode.modeIndex}`}
                    value={`${mode.frequencyHz.toFixed(1)} Hz`}
                  />
                ))}
                <PropertyRow
                  label="Mass / Status"
                  value={`${modalResult.totalMassGrams.toFixed(1)} g · ${modalResult.converged ? 'Converged' : 'Iter limit'}`}
                />
                <PropertyRow
                  label={t('simulate.modal.massCheckLabel')}
                  tone={modalMassReport.matchesActualMass ? 'ok' : 'danger'}
                  value={`${modalMassReport.meshMassG.toFixed(1)} g / ${actualMassDisplayG.toFixed(1)} g (${(modalMassReport.relativeErrorRatio * 100).toFixed(1)}%)`}
                />
                <PropertyRow
                  label={t('simulate.modal.constraintSourceLabel')}
                  value={modalConstraint.source === 'selected-faces'
                    ? t('simulate.modal.constraintSelected', { count: modalConstraint.faceIds.length })
                    : t('simulate.modal.constraintFallback', { plane: modalConstraint.fallbackPlane ?? 'min-x' })}
                />
              </div>
            )}
            {modalMassReport.warningCode === 'BOUNDING_BOX_APPROX' && (
              <StatusBanner tone="warn" data-sim-modal-bbox-warning="true">
                {t('simulate.modal.bboxWarning', {
                  meshG: modalMassReport.meshMassG.toFixed(1),
                  actualG: modalMassReport.actualMassG.toFixed(1),
                  errPct: (modalMassReport.relativeErrorRatio * 100).toFixed(1),
                })}
              </StatusBanner>
            )}
            {modalMassReport.warningCode === 'MASS_MISMATCH' && (
              <StatusBanner tone="warn" data-sim-modal-mass-warning="true">
                {t('simulate.modal.massMismatchWarning', {
                  meshG: modalMassReport.meshMassG.toFixed(1),
                  actualG: modalMassReport.actualMassG.toFixed(1),
                  errPct: (modalMassReport.relativeErrorRatio * 100).toFixed(1),
                })}
              </StatusBanner>
            )}
          </div>
        )}

        {activeStudy === 'buckling' && (
          <div className="flex flex-col gap-1.5" data-sim-buckling-panel="true">
            <label className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground">Compressive Ref Load (N)</span>
              <Input
                type="number"
                aria-label="Buckling reference load Newtons"
                min={10}
                step={100}
                className="h-7 w-28 text-xs"
                value={refLoadN}
                onChange={e => setRefLoadN(Math.max(10, Number(e.target.value) || 1000))}
              />
            </label>
            <Button type="button" size="sm" variant="default" data-sim-run-buckling="true" onClick={handleRunBuckling}>
              Solve Linear Buckling (λ_cr)
            </Button>
            {bucklingResult && bucklingStale && (
              <StatusBanner tone="warn" data-sim-buckling-stale="true">
                <div className="flex items-center justify-between gap-2">
                  <span>{t('simulate.freshness.bucklingStale')}</span>
                  <Button type="button" size="xs" variant="outline" onClick={handleRunBuckling}>
                    {t('simulate.freshness.resolveBtn')}
                  </Button>
                </div>
              </StatusBanner>
            )}
            {bucklingResult && (
              <div className="flex flex-col gap-0.5 rounded border border-border/60 bg-background/60 p-2" data-sim-buckling-freshness={bucklingStale ? 'stale' : 'fresh'}>
                <PropertyRow
                  label="Critical Multiplier λ₁"
                  tone={bucklingResult.criticalLoadFactor >= 2 ? 'ok' : 'danger'}
                  value={`${bucklingResult.criticalLoadFactor.toFixed(2)}×`}
                />
                <PropertyRow
                  label="Critical Load P_cr"
                  value={`${(bucklingResult.criticalLoadFactor * refLoadN).toFixed(0)} N`}
                />
                <PropertyRow
                  label="Ref Static Stress"
                  value={`${bucklingResult.staticMaxVonMisesMPa.toFixed(1)} MPa`}
                />
              </div>
            )}
          </div>
        )}
      </PanelCard>

      {/* External Solver Bridge: CalculiX / OpenFOAM / Elmer + VTK Import */}
      <PanelCard className="flex flex-col gap-1.5" data-sim-solver-bridge="true" aria-label="External Solver Bridge">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
            External Solver Bridge
          </span>
          <Badge variant="secondary" className="font-mono text-[9.5px]">
            CalculiX · OpenFOAM · Elmer
          </Badge>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <Button type="button" size="xs" variant="outline" data-solver-export="calculix" onClick={() => handleExportSolver('calculix')}>
            CalculiX .inp
          </Button>
          <Button type="button" size="xs" variant="outline" data-solver-export="openfoam" onClick={() => handleExportSolver('openfoam')}>
            OpenFOAM
          </Button>
          <Button type="button" size="xs" variant="outline" data-solver-export="elmer" onClick={() => handleExportSolver('elmer')}>
            Elmer .sif
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <Input
            ref={vtkInputRef}
            type="file"
            accept=".vtk,.txt"
            aria-label="Import VTK solver result"
            className="sr-only"
            onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleVtkFile(file);
            }}
          />
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-solver-import-vtk="true"
            onClick={() => vtkInputRef.current?.click()}
          >
            Import VTK Result (.vtk)
          </Button>
          {vtkSummary && (
            <Badge variant="outline" className="truncate font-mono text-[9.5px]" data-solver-vtk-summary="true">
              {vtkSummary.headline}
            </Badge>
          )}
        </div>
        {solverNotice && <StatusBanner tone="ok">{solverNotice}</StatusBanner>}
        {solverError && <StatusBanner tone="danger">{solverError}</StatusBanner>}
      </PanelCard>
    </div>
  );
}
