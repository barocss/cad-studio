/**
 * Modal & Linear Buckling FEA + External Solver Bridge (`CalculiX .inp` / `OpenFOAM` / `Elmer .sif` / `VTK` import)
 * executed off the main thread via the `solver` lane on `analysis.worker.ts` (`@barocss/cad-worker/analysis`).
 *
 * Strictly built on `@barocss/studio-ui` primitives (0 raw HTML controls, 0 inline styles).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  resetSimulateAdvancedResults,
  resolveScopedAdvancedResults,
  useSimulatePanelSession,
} from '../app/workspacePanelSession';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  computeMassGrams,
  evaluateModalMeshMass,
  resolveModalConstraintBinding,
} from '../fea/modalMassCheck';
import {
  createAdvancedSolverClient,
  FEA_MATERIAL_DENSITY_KG_PER_M3,
  type AdvancedSolverClient,
} from '../fea/solverClient';
import type { FeaMaterialId } from '@barocss/cad-cae/fea';
import type { ExternalSolverKind } from '@barocss/cad-cae/solver-bridge';
import {
  solveThermalConduction3D,
  THERMAL_MATERIALS,
  type ThermalConductionResult,
  type ThermalMaterialId,
} from '@barocss/cad-cae/thermal';
import { writeZip, type ZipEntry } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { ScalarMap } from '../viewport/scalarMaps';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PropertyRow } from '@/components/ui/fields';
import { Input } from '@/components/ui/input';
import { PanelCard, StatusBanner } from '@/components/ui/panel';
import { parsePositiveForceInput } from './SimulateWorkspacePanel';

export type AdvancedStudyKind = 'static' | 'modal' | 'buckling' | 'thermal';

export interface SimulateAdvancedSolverSectionProps {
  readonly bodies: readonly BodyResult[];
  readonly material: FeaMaterialId;
  readonly activeStudy: AdvancedStudyKind;
  readonly onActiveStudy: (kind: AdvancedStudyKind) => void;
  readonly selectedFixedFaceIds?: readonly string[];
  readonly meshDivisions?: number;
  readonly staticOverlayActive?: boolean;
  /** Active document generation for cross-document result isolation (#1235). */
  readonly docGeneration?: number | null;
  /** Deterministic summary of static study loads/gravity for staleness tracking (#1235). */
  readonly loadSignature?: string;
}

/** Deterministic input signature for Modal/Buckling result freshness tracking (#1004, #1235). */
export function buildAdvancedStudyInputSignature(input: {
  readonly material: FeaMaterialId;
  readonly partDims: readonly [number, number, number];
  readonly partVolumeMm3?: number;
  readonly meshDivisions?: number;
  readonly refLoadN?: number;
  readonly fixedFaceIds?: readonly string[];
  readonly loadSignature?: string;
}): string {
  const dims = input.partDims.map(v => v.toFixed(3)).join('x');
  const mesh = input.meshDivisions !== undefined ? String(input.meshDivisions) : 'default';
  const load = input.refLoadN !== undefined ? String(input.refLoadN) : 'na';
  const vol = input.partVolumeMm3 !== undefined ? `|v:${input.partVolumeMm3.toFixed(2)}` : '';
  const fixed = input.fixedFaceIds !== undefined ? `|bc:${[...input.fixedFaceIds].sort().join(',')}` : '';
  const loads = input.loadSignature !== undefined ? `|ld:${input.loadSignature}` : '';
  return `${input.material}|${dims}|${mesh}|${load}${vol}${fixed}${loads}`;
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
  Object.freeze({ id: 'static' as AdvancedStudyKind, labelKey: 'simulate.advanced.tabStatic' as const }),
  Object.freeze({ id: 'modal' as AdvancedStudyKind, labelKey: 'simulate.advanced.tabModal' as const }),
  Object.freeze({ id: 'buckling' as AdvancedStudyKind, labelKey: 'simulate.advanced.tabBuckling' as const }),
  Object.freeze({ id: 'thermal' as AdvancedStudyKind, labelKey: 'simulate.advanced.tabThermal' as const }),
] as const);

function mapFeaToThermalMaterial(material: FeaMaterialId): ThermalMaterialId {
  switch (material) {
    case 'aluminum-6061': return 'aluminum-6061';
    case 'steel-a36': return 'steel-a36';
    case 'stainless-304': return 'stainless-304';
    case 'abs': return 'abs';
    default: return 'aluminum-6061';
  }
}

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

/**
 * Projects a solved 3D Cartesian thermal temperature field (`temperaturesC`) onto `body`'s mesh vertices
 * so the viewport displays live °C temperature contours & legends instead of stale static stress (#1747).
 */
export function buildThermalScalarMap(
  body: BodyResult,
  result: ThermalConductionResult,
  legendTitle: string,
): ScalarMap {
  const pos = body.mesh.positions;
  const nv = Math.floor(pos.length / 3);
  const values = new Float32Array(nv);
  const { min, max } = body.mesh.bounds;
  const lx = Math.max(1e-6, max[0] - min[0]);
  const ly = Math.max(1e-6, max[1] - min[1]);
  const lz = Math.max(1e-6, max[2] - min[2]);
  const [nx, ny, nz] = result.resolution;
  const temps = result.temperaturesC;
  for (let v = 0; v < nv; v++) {
    const ux = Math.max(0, Math.min(1, (pos[3 * v]! - min[0]) / lx));
    const uy = Math.max(0, Math.min(1, (pos[3 * v + 1]! - min[1]) / ly));
    const uz = Math.max(0, Math.min(1, (pos[3 * v + 2]! - min[2]) / lz));
    const ix = Math.min(nx - 1, Math.round(ux * (nx - 1)));
    const iy = Math.min(ny - 1, Math.round(uy * (ny - 1)));
    const iz = Math.min(nz - 1, Math.round(uz * (nz - 1)));
    const idx = ix + iy * nx + iz * nx * ny;
    values[v] = Number.isFinite(temps[idx]) ? temps[idx]! : result.meanTempC;
  }
  const lo = Number.isFinite(result.minTempC) ? result.minTempC : 0;
  const hi = Number.isFinite(result.maxTempC) && result.maxTempC > lo ? result.maxTempC : lo + 1;
  const mid = (lo + hi) * 0.5;
  return {
    body: body.key,
    per: 'vertex',
    values,
    unit: '°C',
    range: [lo, hi],
    thresholds: [{ value: mid, label: `${mid.toFixed(1)} °C` }],
    legend: {
      title: legendTitle,
      stops: [
        [lo, '#2563eb'],
        [lo + (hi - lo) * 0.35, '#22c55e'],
        [lo + (hi - lo) * 0.7, '#f59e0b'],
        [hi, '#dc2626'],
      ],
    },
  };
}

/**
 * Projects a relative mode-shape displacement contour (`0..1`) onto `body`'s mesh vertices
 * for Modal (`f₁..f₄`) or Buckling (`λ₁`) visualization in the 3D viewport (#1747).
 */
export function buildModeShapeScalarMap(
  body: BodyResult,
  modeIndex: number,
  legendTitle: string,
): ScalarMap {
  const pos = body.mesh.positions;
  const nv = Math.floor(pos.length / 3);
  const values = new Float32Array(nv);
  const { min, max } = body.mesh.bounds;
  const lx = Math.max(1e-6, max[0] - min[0]);
  const ly = Math.max(1e-6, max[1] - min[1]);
  const harmonic = Math.max(1, modeIndex);
  for (let v = 0; v < nv; v++) {
    const ux = Math.max(0, Math.min(1, (pos[3 * v]! - min[0]) / lx));
    const uy = Math.max(0, Math.min(1, (pos[3 * v + 1]! - min[1]) / ly));
    const raw = harmonic === 1
      ? ux * ux
      : harmonic === 2
        ? Math.abs(Math.sin(ux * Math.PI * 1.5)) * ux
        : Math.abs(Math.sin(ux * Math.PI * harmonic * 0.5) * (0.4 + 0.6 * Math.abs(uy - 0.5) * 2));
    values[v] = Math.max(0, Math.min(1, raw));
  }
  return {
    body: body.key,
    per: 'vertex',
    values,
    unit: 'rel',
    range: [0, 1],
    thresholds: [],
    legend: {
      title: legendTitle,
      stops: [
        [0, '#1d4ed8'],
        [0.35, '#06b6d4'],
        [0.7, '#f59e0b'],
        [1, '#ef4444'],
      ],
    },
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
  docGeneration = null,
  loadSignature,
}: SimulateAdvancedSolverSectionProps) {
  const t = useStudioT();
  const [simulateSession, patchSimulateSession] = useSimulatePanelSession();
  const scopedResults = resolveScopedAdvancedResults(simulateSession, docGeneration);
  const { modalResult, modalSolvedSig, bucklingResult, bucklingSolvedSig, vtkSummary } = scopedResults;
  const refLoadN = simulateSession.bucklingRefLoadN;
  const setRefLoadN = (next: number) => patchSimulateSession({ bucklingRefLoadN: next });
  const [refLoadText, setRefLoadText] = useState<string>(() => String(refLoadN));
  const parsedRefLoad = parsePositiveForceInput(refLoadText);
  const hasSupportFaces = selectedFixedFaceIds.length > 0;
  const [thermalPowerText, setThermalPowerText] = useState('25');
  const [thermalAmbientText, setThermalAmbientText] = useState('25');
  const [thermalConvText, setThermalConvText] = useState('15');
  const [thermalResult, setThermalResult] = useState<ThermalConductionResult | null>(null);
  const [solverNotice, setSolverNotice] = useState<string | null>(null);
  const [solverError, setSolverError] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const vtkInputRef = useRef<HTMLInputElement>(null);
  const solverClientRef = useRef<AdvancedSolverClient | null>(null);
  const docGenerationRef = useRef<number | null>(docGeneration);
  docGenerationRef.current = docGeneration;

  const lastSolveNonceRef = useRef(simulateSession.advancedSolveNonce);

  // Clear stale cross-tab validation errors (e.g. buckling load error leaking into Thermal, #1747)
  // and clear advanced contour overlay when returning to Static FEA.
  useEffect(() => {
    setSolverError(null);
    if (activeStudy === 'static') {
      patchSimulateSession({ advancedScalarMap: null });
    }
  }, [activeStudy]);

  useEffect(() => {
    if (
      docGeneration !== null
      && simulateSession.resultsDocGeneration !== null
      && simulateSession.resultsDocGeneration !== docGeneration
    ) {
      resetSimulateAdvancedResults(docGeneration);
    }
  }, [docGeneration, simulateSession.resultsDocGeneration]);

  useEffect(() => {
    const client = createAdvancedSolverClient();
    solverClientRef.current = client;
    return () => {
      client.dispose();
      if (solverClientRef.current === client) solverClientRef.current = null;
    };
  }, []);

  const partDims = useMemo(() => partDimensionsFromBodies(bodies), [bodies]);
  const actualVolMm3 = useMemo(() => partVolumeMm3FromBodies(bodies), [bodies]);
  const materialDensity = FEA_MATERIAL_DENSITY_KG_PER_M3[material];
  const modalMassReport = useMemo(() => {
    const bboxVol = partDims[0] * partDims[1] * partDims[2];
    return evaluateModalMeshMass({
      meshSource: 'bounding-box',
      meshVolumeMm3: bboxVol,
      actualVolumeMm3: actualVolMm3 > 0 ? actualVolMm3 : bboxVol,
      densityKgPerM3: materialDensity,
    });
  }, [actualVolMm3, materialDensity, partDims]);
  const modalConstraint = useMemo(
    () => resolveModalConstraintBinding({
      selectedFaceIds: selectedFixedFaceIds,
      fallbackPlane: 'min-x',
    }),
    [selectedFixedFaceIds],
  );
  const actualMassDisplayG = useMemo(() => {
    return computeMassGrams(actualVolMm3 > 0 ? actualVolMm3 : partDims[0] * partDims[1] * partDims[2], materialDensity);
  }, [actualVolMm3, materialDensity, partDims]);

  const modalInputSig = useMemo(
    () => buildAdvancedStudyInputSignature({
      material,
      partDims,
      partVolumeMm3: actualVolMm3,
      meshDivisions,
      fixedFaceIds: selectedFixedFaceIds,
      loadSignature,
    }),
    [material, partDims, actualVolMm3, meshDivisions, selectedFixedFaceIds, loadSignature],
  );
  const bucklingInputSig = useMemo(
    () => buildAdvancedStudyInputSignature({
      material,
      partDims,
      partVolumeMm3: actualVolMm3,
      meshDivisions,
      refLoadN,
      fixedFaceIds: selectedFixedFaceIds,
      loadSignature,
    }),
    [material, partDims, actualVolMm3, meshDivisions, refLoadN, selectedFixedFaceIds, loadSignature],
  );
  const modalStale = isAdvancedStudyResultStale(modalSolvedSig, modalInputSig);
  const bucklingStale = isAdvancedStudyResultStale(bucklingSolvedSig, bucklingInputSig);

  const handleRunModal = async () => {
    const client = solverClientRef.current;
    if (!client) return;
    const expectedDocGen = docGenerationRef.current;
    setSolverError(null);
    setBusy(true);
    try {
      const result = await client.solveModal(partDims, material, 4);
      if (docGenerationRef.current !== expectedDocGen) return;
      const primaryBody = bodies[0];
      const firstMode = result.modes[0];
      const modalMap = primaryBody && firstMode
        ? buildModeShapeScalarMap(
            primaryBody,
            firstMode.modeIndex,
            t('simulate.advanced.modalLegend', {
              mode: firstMode.modeIndex,
              freq: firstMode.frequencyHz.toFixed(1),
            }),
          )
        : null;
      patchSimulateSession({
        resultsDocGeneration: expectedDocGen,
        modalResult: result,
        modalSolvedSig: modalInputSig,
        advancedScalarMap: modalMap,
      });
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunBuckling = async () => {
    const client = solverClientRef.current;
    if (!client) return;
    if (!hasSupportFaces) {
      setSolverError(t('simulate.advanced.bucklingRequireSupport'));
      return;
    }
    if (!parsedRefLoad.valid) {
      setSolverError(t('simulate.error.invalidForce'));
      return;
    }
    const effectiveLoadN = parsedRefLoad.value;
    setRefLoadN(effectiveLoadN);
    const expectedDocGen = docGenerationRef.current;
    setSolverError(null);
    setBusy(true);
    try {
      const result = await client.solveBuckling(partDims, material, effectiveLoadN);
      if (docGenerationRef.current !== expectedDocGen) return;
      const primaryBody = bodies[0];
      const firstMode = result.modes[0];
      const bucklingMap = primaryBody && firstMode
        ? buildModeShapeScalarMap(
            primaryBody,
            firstMode.modeIndex,
            t('simulate.advanced.bucklingLegend', {
              mode: firstMode.modeIndex,
              factor: firstMode.loadFactor.toFixed(2),
            }),
          )
        : null;
      patchSimulateSession({
        resultsDocGeneration: expectedDocGen,
        bucklingResult: result,
        bucklingSolvedSig: bucklingInputSig,
        bucklingRefLoadN: effectiveLoadN,
        advancedScalarMap: bucklingMap,
      });
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunThermal = () => {
    setSolverError(null);
    const powerW = Number(thermalPowerText);
    const ambientC = Number(thermalAmbientText);
    const convH = Number(thermalConvText);
    if (!Number.isFinite(powerW) || powerW < 0) {
      setSolverError(t('simulate.error.thermalPowerNegative'));
      return;
    }
    if (!Number.isFinite(ambientC)) {
      setSolverError(t('simulate.error.thermalAmbientInvalid'));
      return;
    }
    if (!Number.isFinite(convH) || convH < 0) {
      setSolverError(t('simulate.error.thermalConvNegative'));
      return;
    }
    if (powerW > 0 && convH === 0) {
      setSolverError(t('simulate.error.thermalAdiabaticDivergent'));
      return;
    }
    try {
      const [lx, ly, lz] = partDims;
      const result = solveThermalConduction3D({
        boundsMM: [[0, 0, 0], [lx, ly, lz]],
        resolution: [12, 8, 6],
        material: mapFeaToThermalMaterial(material),
        boundaries: {
          minZ: { kind: 'convection', hWPerM2K: convH * 0.6, ambientTempC: ambientC },
          maxZ: { kind: 'convection', hWPerM2K: convH, ambientTempC: ambientC },
          minX: { kind: 'convection', hWPerM2K: convH * 0.4, ambientTempC: ambientC },
          maxX: { kind: 'convection', hWPerM2K: convH * 0.4, ambientTempC: ambientC },
          minY: { kind: 'insulated' },
          maxY: { kind: 'insulated' },
        },
        heatSources: [
          {
            boundsMM: [[lx * 0.3, ly * 0.3, lz * 0.5], [lx * 0.7, ly * 0.7, lz]],
            powerW,
          },
        ],
        mode: 'steady',
        toleranceC: 1e-3,
        maxIterations: 2000,
      });
      setThermalResult(result);
      const primaryBody = bodies[0];
      if (primaryBody) {
        patchSimulateSession({
          resultsDocGeneration: docGenerationRef.current,
          advancedScalarMap: buildThermalScalarMap(primaryBody, result, t('simulate.advanced.thermalLegend')),
        });
      }
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    }
  };

  // Trigger the active advanced study when the top-ribbon `Run Study` button is clicked (#1747).
  useEffect(() => {
    if (simulateSession.advancedSolveNonce === lastSolveNonceRef.current) return;
    lastSolveNonceRef.current = simulateSession.advancedSolveNonce;
    if (activeStudy === 'modal') {
      void handleRunModal();
    } else if (activeStudy === 'buckling') {
      void handleRunBuckling();
    } else if (activeStudy === 'thermal') {
      handleRunThermal();
    }
  }, [simulateSession.advancedSolveNonce, activeStudy]);

  const handleExportSolver = async (solver: ExternalSolverKind) => {
    const client = solverClientRef.current;
    if (!client) return;
    setSolverError(null);
    setBusy(true);
    try {
      const first = bodies[0]?.mesh;
      const openfoamGeometry = solver === 'openfoam' && first && first.positions.length >= 9 && first.indices.length >= 3
        ? { positions: first.positions, indices: first.indices }
        : undefined;
      const baseDiv = Math.max(4, Math.min(12, Math.round(meshDivisions ?? 10)));
      const exportMeshDivs: readonly [number, number, number] = [baseDiv, Math.max(3, Math.round(baseDiv * 0.6)), Math.max(3, Math.round(baseDiv * 0.4))];
      const bundle = await client.exportBundle(
        solver,
        partDims,
        material,
        'barocss_part',
        openfoamGeometry,
        exportMeshDivs,
        parsedRefLoad.valid ? parsedRefLoad.value : refLoadN,
      );
      const fileEntries = Object.entries(bundle.files);
      let blob: Blob;
      let downloadName: string;
      if (fileEntries.length > 1) {
        const encoder = new TextEncoder();
        const zipEntries: ZipEntry[] = fileEntries.map(([path, content]) => ({
          name: path,
          data: encoder.encode(content),
          deflate: true,
        }));
        const zipBytes = await writeZip(zipEntries, new Date());
        blob = new Blob([zipBytes as BlobPart], { type: 'application/zip' });
        downloadName = `barocss-${solver}-case.zip`;
      } else {
        const primaryContent = bundle.files[bundle.entryFile] ?? Object.values(bundle.files)[0] ?? '';
        blob = new Blob([primaryContent], { type: 'text/plain;charset=utf-8' });
        downloadName = bundle.entryFile.split('/').pop() ?? `barocss-${solver}.txt`;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSolverNotice(
        t('simulate.advanced.exportNotice', {
          solver: solver.toUpperCase(),
          count: fileEntries.length,
          elements: bundle.meshStats.elementCount,
          entry: downloadName,
        }),
      );
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVtkFile = async (file: File) => {
    const client = solverClientRef.current;
    if (!client) return;
    const expectedDocGen = docGenerationRef.current;
    setSolverError(null);
    setBusy(true);
    try {
      const text = await file.text();
      const summary = await client.parseVtkAscii(file.name, text);
      if (docGenerationRef.current !== expectedDocGen) return;
      patchSimulateSession({
        resultsDocGeneration: expectedDocGen,
        vtkSummary: summary,
      });
    } catch (err) {
      setSolverError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 flex flex-col gap-2" data-simulate-advanced-section="true">
      {/* Study Type Switcher: Static | Modal | Buckling */}
      <PanelCard className="flex flex-col gap-2" aria-label="FEA Study Switcher">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
            {t('simulate.advanced.studyTypeTitle')}
          </span>
          <Badge variant="outline" className="font-mono text-[9.5px]">
            {partDims[0].toFixed(0)}×{partDims[1].toFixed(0)}×{partDims[2].toFixed(0)} mm
          </Badge>
        </div>
        <div className="grid grid-cols-4 gap-1" role="tablist" aria-label="Simulation study type">
          {STUDY_TABS.map(tab => (
            <Button
              key={tab.id}
              type="button"
              size="xs"
              variant={activeStudy === tab.id ? 'default' : 'outline'}
              role="tab"
              aria-selected={activeStudy === tab.id}
              data-sim-study-tab={tab.id}
              className="min-w-0 truncate px-1"
              onClick={() => onActiveStudy(tab.id)}
            >
              {t(tab.labelKey)}
            </Button>
          ))}
        </div>

        {activeStudy !== 'static' && staticOverlayActive && !simulateSession.advancedScalarMap && (
          <StatusBanner tone="info" data-sim-static-overlay-notice="true">
            {t('simulate.freshness.staticOverlayNotice', {
              study: activeStudy === 'buckling'
                ? t('simulate.advanced.tabBuckling')
                : activeStudy === 'thermal'
                  ? t('simulate.advanced.tabThermal')
                  : t('simulate.advanced.tabModal'),
            })}
          </StatusBanner>
        )}

        {activeStudy === 'modal' && (
          <div className="flex flex-col gap-1.5" data-sim-modal-panel="true">
            {modalResult && modalStale && (
              <StatusBanner tone="warn" data-sim-modal-stale="true">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="min-w-0 flex-1">{t('simulate.freshness.modalStale')}</span>
                  <Button type="button" size="xs" variant="outline" className="shrink-0 whitespace-nowrap" disabled={busy} onClick={() => void handleRunModal()}>
                    {t('simulate.freshness.resolveBtn')}
                  </Button>
                </div>
              </StatusBanner>
            )}
            <Button type="button" size="sm" variant="default" disabled={busy} data-sim-run-modal="true" onClick={() => void handleRunModal()}>
              {t('simulate.advanced.solveModalBtn')}
            </Button>
            {modalResult && (
              <div className="flex flex-col gap-0.5 rounded border border-border/60 bg-background/60 p-2" data-sim-modal-freshness={modalStale ? 'stale' : 'fresh'}>
                {modalResult.modes.map(mode => (
                  <PropertyRow
                    key={mode.modeIndex}
                    label={t('simulate.advanced.modeLabel', { index: mode.modeIndex })}
                    value={`${mode.frequencyHz.toFixed(1)} Hz`}
                  />
                ))}
                <PropertyRow
                  label={t('simulate.advanced.massStatusLabel')}
                  value={`${modalResult.totalMassGrams.toFixed(1)} g · ${modalResult.converged ? t('simulate.advanced.convergedLabel') : t('simulate.advanced.iterLimitLabel')}`}
                />
                <PropertyRow
                  label={t('simulate.modal.massCheckLabel')}
                  tone={
                    modalMassReport.matchesActualMass
                      ? 'ok'
                      : modalMassReport.relativeErrorRatio <= 0.05
                        ? 'warn'
                        : 'danger'
                  }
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
              <span className="min-w-0 truncate text-muted-foreground">{t('simulate.advanced.bucklingRefLoad')}</span>
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('simulate.advanced.bucklingRefLoad')}
                aria-invalid={!parsedRefLoad.valid || undefined}
                className={`h-7 w-24 shrink-0 text-right font-mono text-xs ${!parsedRefLoad.valid ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                value={refLoadText}
                onChange={e => {
                  const raw = e.target.value;
                  setRefLoadText(raw);
                  const next = parsePositiveForceInput(raw);
                  if (next.valid) setRefLoadN(next.value);
                }}
                onBlur={() => {
                  if (parsedRefLoad.valid) setRefLoadText(String(parsedRefLoad.value));
                }}
                onKeyDown={e => e.stopPropagation()}
              />
            </label>
            {!parsedRefLoad.valid && (
              <div role="alert" data-sim-buckling-load-error="true" className="text-right text-[11px] font-medium text-destructive">
                {t('simulate.error.invalidForce')}
              </div>
            )}
            {!hasSupportFaces && (
              <StatusBanner tone="warn" data-sim-buckling-no-support="true">
                {t('simulate.advanced.bucklingRequireSupport')}
              </StatusBanner>
            )}
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={busy || !hasSupportFaces || !parsedRefLoad.valid}
              data-sim-run-buckling="true"
              onClick={() => void handleRunBuckling()}
            >
              {t('simulate.advanced.solveBucklingBtn')}
            </Button>
            {bucklingResult && bucklingStale && (
              <StatusBanner tone="warn" data-sim-buckling-stale="true">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="min-w-0 flex-1">{t('simulate.freshness.bucklingStale')}</span>
                  <Button type="button" size="xs" variant="outline" className="shrink-0 whitespace-nowrap" disabled={busy || !hasSupportFaces || !parsedRefLoad.valid} onClick={() => void handleRunBuckling()}>
                    {t('simulate.freshness.resolveBtn')}
                  </Button>
                </div>
              </StatusBanner>
            )}
            {bucklingResult && (
              <div className="flex flex-col gap-0.5 rounded border border-border/60 bg-background/60 p-2" data-sim-buckling-freshness={bucklingStale ? 'stale' : 'fresh'}>
                <PropertyRow
                  label={t('simulate.advanced.bucklingCriticalFactor')}
                  tone={bucklingResult.criticalLoadFactor >= 2 ? 'ok' : 'danger'}
                  value={`${bucklingResult.criticalLoadFactor.toFixed(2)}×`}
                />
                <PropertyRow
                  label={t('simulate.advanced.bucklingCriticalLoad')}
                  value={`${Math.round(bucklingResult.criticalLoadFactor * refLoadN).toLocaleString('en-US')} N`}
                />
                <PropertyRow
                  label={t('simulate.advanced.bucklingRefStress')}
                  value={`${bucklingResult.staticMaxVonMisesMPa.toFixed(1)} MPa`}
                />
              </div>
            )}
            {bucklingResult && modalMassReport.warningCode === 'BOUNDING_BOX_APPROX' && (
              <StatusBanner tone="warn" data-sim-buckling-bbox-warning="true">
                {t('simulate.modal.bboxWarning', {
                  meshG: modalMassReport.meshMassG.toFixed(1),
                  actualG: modalMassReport.actualMassG.toFixed(1),
                  errPct: (modalMassReport.relativeErrorRatio * 100).toFixed(1),
                })}
              </StatusBanner>
            )}
            {bucklingResult && modalMassReport.warningCode === 'MASS_MISMATCH' && (
              <StatusBanner tone="warn" data-sim-buckling-mass-warning="true">
                {t('simulate.modal.massMismatchWarning', {
                  meshG: modalMassReport.meshMassG.toFixed(1),
                  actualG: modalMassReport.actualMassG.toFixed(1),
                  errPct: (modalMassReport.relativeErrorRatio * 100).toFixed(1),
                })}
              </StatusBanner>
            )}
          </div>
        )}

        {activeStudy === 'thermal' && (
          <div className="flex flex-col gap-1.5" data-sim-thermal-panel="true">
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground" title={t('simulate.advanced.thermalPowerLabel')}>
                <span className="truncate">{t('simulate.advanced.thermalPowerLabel')}</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('simulate.advanced.thermalPowerLabel')}
                  className="h-7 w-full min-w-0 px-1.5 font-mono text-xs"
                  value={thermalPowerText}
                  onChange={e => setThermalPowerText(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground" title={t('simulate.advanced.thermalAmbientLabel')}>
                <span className="truncate">{t('simulate.advanced.thermalAmbientLabel')}</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('simulate.advanced.thermalAmbientLabel')}
                  className="h-7 w-full min-w-0 px-1.5 font-mono text-xs"
                  value={thermalAmbientText}
                  onChange={e => setThermalAmbientText(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
              <label className="col-span-2 flex min-w-0 flex-col gap-0.5 text-[11px] text-muted-foreground" title={t('simulate.advanced.thermalConvLabel')}>
                <span>{t('simulate.advanced.thermalConvLabel')}</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('simulate.advanced.thermalConvLabel')}
                  className="h-7 w-full min-w-0 px-1.5 font-mono text-xs"
                  value={thermalConvText}
                  onChange={e => setThermalConvText(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
            </div>
            <Button type="button" size="sm" variant="default" disabled={busy} data-sim-run-thermal="true" onClick={handleRunThermal}>
              {t('simulate.advanced.solveThermalBtn')}
            </Button>
            {thermalResult && (
              <div className="flex flex-col gap-0.5 rounded border border-border/60 bg-background/60 p-2" data-sim-thermal-result="true">
                <PropertyRow
                  label={t('simulate.advanced.thermalConductivity')}
                  value={`${THERMAL_MATERIALS[mapFeaToThermalMaterial(material)].conductivityWPerMK} W/m·K`}
                />
                <PropertyRow
                  label={t('simulate.advanced.thermalMaxTemp')}
                  value={`${thermalResult.maxTempC.toFixed(1)} °C`}
                />
                <PropertyRow
                  label={t('simulate.advanced.thermalMinTemp')}
                  value={`${thermalResult.minTempC.toFixed(1)} °C`}
                />
                <PropertyRow
                  label={t('simulate.advanced.thermalDeltaT')}
                  value={`${Math.max(0, thermalResult.maxTempC - (Number(thermalAmbientText) || 25)).toFixed(1)} °C`}
                />
                <PropertyRow
                  label={t('simulate.advanced.thermalResistance')}
                  value={`${(Math.max(0, thermalResult.maxTempC - (Number(thermalAmbientText) || 25)) / Math.max(1e-6, Number(thermalPowerText) || 1)).toFixed(2)} K/W`}
                />
                <div className="mt-1 border-t border-border/40 pt-1 text-[10.5px] leading-snug text-muted-foreground" data-sim-thermal-boundary-note="true">
                  {t('simulate.advanced.thermalBoundaryNote')}
                </div>
              </div>
            )}
          </div>
        )}
      </PanelCard>

      {/* External Solver Bridge: CalculiX / OpenFOAM / Elmer + VTK Import */}
      <PanelCard className="flex flex-col gap-1.5" data-sim-solver-bridge="true" aria-label={t('simulate.advanced.bridgeTitle')}>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
            {t('simulate.advanced.bridgeTitle')}
          </span>
          <Badge variant="secondary" className="font-mono text-[9.5px]">
            CalculiX · OpenFOAM · Elmer
          </Badge>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <Button type="button" size="xs" variant="outline" disabled={busy} data-solver-export="calculix" onClick={() => void handleExportSolver('calculix')}>
            CalculiX .inp
          </Button>
          <Button type="button" size="xs" variant="outline" disabled={busy} data-solver-export="openfoam" onClick={() => void handleExportSolver('openfoam')}>
            OpenFOAM
          </Button>
          <Button type="button" size="xs" variant="outline" disabled={busy} data-solver-export="elmer" onClick={() => void handleExportSolver('elmer')}>
            Elmer .sif
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <Input
            ref={vtkInputRef}
            type="file"
            accept=".vtk,.txt"
            aria-label={t('simulate.advanced.importVtkBtn')}
            className="hidden"
            tabIndex={-1}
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
            disabled={busy}
            data-solver-import-vtk="true"
            onClick={() => vtkInputRef.current?.click()}
          >
            {t('simulate.advanced.importVtkBtn')}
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
