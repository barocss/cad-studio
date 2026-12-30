import { useEffect, useMemo, useRef, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { useSimulatePanelSession } from '../app/workspacePanelSession';
import {
  dominantAxisFromNormal,
  pressureToTotalForceN,
  resolveConstraintAxisLocks,
  validateCustomMaterialProperties,
  type ExtendedConstraintKind,
} from '../fea/boundaryConditionSpecs';
import {
  DEFAULT_CONVERGENCE_THRESHOLD,
  evaluateMeshConvergence,
  type MeshRunSnapshot,
} from '../fea/meshConvergenceHint';
import {
  findDisplacementExtrema,
  findStressExtrema,
  probeNearestNode,
  scaleDeformedPosition,
  validateLegendRangeInput,
} from '../fea/resultProbe';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { STATIC_FEA_MATERIALS } from '../fea/feaMaterialsStatic';
import { evaluateResultFreshnessUi } from '../app/resultFreshnessUi';
import type {
  SimulationDisplayField,
  SimulationFaceTarget,
  SimulationForceLoad,
  SimulationLoadDirection,
  SimulationMaterialId,
  SimulationStudyDoc,
  SimulationTelemetryBindingDoc,
  SimulationTelemetryProtocol,
  StudioDoc,
} from '@barocss/cad-model/doc';
import { materialIdOf } from '@barocss/cad-model/app';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { translateNodeChoiceLabel } from '../i18n/fieldsRibbonI18n';
import { defaultSimulationStudy, type BodyResult } from '@barocss/cad-model/engine';
import { resolveFeaMaterialSync } from '../fea/materialSync';
import { resolveTelemetryDisplayState } from '../fea/telemetrySourceState';
import type { FaceRef } from '../viewport/renderer';
import {
  buildAutoCantileverStudy,
  detectFixedLoadFaceConflicts,
  detectStaleSimulationBoundaryConditions,
  formatFeaSafetyFactor,
  pruneStaleSimulationBoundaryConditions,
  type SimulationFaceTargetWithConstraint,
  type StudioSimulationOutcome,
} from '../viewport/simulationFea';
import {
  buildAutoTelemetryBindings,
  type StudioDigitalTwinSession,
} from '../viewport/simulationDigitalTwin';
import { Button } from '@/components/ui/button';
import { PropertyRow } from '@/components/ui/fields';
import { Input } from '@/components/ui/input';
import { DockTab, DockTabs } from '@/components/ui/inspector';
import { PanelCard, StatusBanner } from '@/components/ui/panel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusPill } from '@/components/ui/status-pill';
import { FIELD, NUM, TICK } from './panelStyles';
import { formatDisplacementReadoutMm, formatMapLegendValue } from './MapLegend';
import {
  formatWorkspaceReportCsv,
  WorkspaceKpiGrid,
  WorkspaceReportExportBar,
} from './WorkspaceKpiCard';
import {
  WORKSPACE_PALETTE_COMMAND_EVENT,
  type WorkspacePaletteTarget,
} from '../app/workspacePaletteCommands';
import {
  SimulateAdvancedSolverSection,
  type AdvancedStudyKind,
} from './SimulateAdvancedSolverSection';
import { DynamicsPlaybackSection } from './DynamicsPlaybackSection';
import { SeesawBendingSection } from './SeesawBendingSection';

export type SimulationPanelMode = 'fea' | 'dynamics' | 'forming' | 'twin';

export interface SimulateWorkspacePanelProps {
  doc: StudioDoc;
  docGeneration?: number;
  bodies: readonly BodyResult[];
  /** Placed solid instance bodies when the active tab is an Assembly without Part Studio base bodies (#1909). */
  assemblyBodies?: readonly BodyResult[];
  selectedFaces: readonly FaceRef[];
  mode: SimulationPanelMode;
  onMode(mode: SimulationPanelMode): void;
  outcome: StudioSimulationOutcome | null;
  digitalTwinSession: StudioDigitalTwinSession | null;
  twinReplayIndex: number;
  onTwinReplayIndex(index: number): void;
  overlayEnabled: boolean;
  onOverlayEnabled(enabled: boolean): void;
  onCommitStudy(nextStudy: SimulationStudyDoc): void;
  onSolve(studyOverride?: SimulationStudyDoc): void;
  onClearResults(): void;
  onDynamicsTransformsChange?: (transforms: Map<number, Float64Array> | null) => void;
  onCommitDoc?: (nextDoc: StudioDoc) => void;
  onFocusBody?: (bodyIndex: number, bodyKey: string) => void;
  /** Controlled 3D deformation scale factor mirrored into the viewport mesh renderer (#1511). */
  deformScale?: number;
  onDeformScaleChange?: (scale: number) => void;
  /** Controlled custom legend range mirrored into the viewport contour colormap (#1511). */
  onCustomLegendRangeChange?: (range: { readonly min: number; readonly max: number } | null) => void;
  /** 3D viewport click world point for interactive nearest-node probing (#1511). */
  probePoint?: readonly [number, number, number] | null;
  onProbePointChange?: (point: readonly [number, number, number] | null) => void;
}

const MATERIAL_OPTIONS: readonly {
  id: SimulationMaterialId;
  labelKey:
    | 'simulate.mat.aluminum6061'
    | 'simulate.mat.steelA36'
    | 'simulate.mat.stainless304'
    | 'simulate.mat.titaniumTi6Al4V'
    | 'simulate.mat.abs';
}[] = [
  { id: 'aluminum-6061', labelKey: 'simulate.mat.aluminum6061' },
  { id: 'steel-a36', labelKey: 'simulate.mat.steelA36' },
  { id: 'stainless-304', labelKey: 'simulate.mat.stainless304' },
  { id: 'titanium-ti6al4v', labelKey: 'simulate.mat.titaniumTi6Al4V' },
  { id: 'abs', labelKey: 'simulate.mat.abs' },
];

const DIRECTION_OPTIONS: readonly { id: SimulationLoadDirection; labelKey: 'simulate.dir.normal' | 'simulate.dir.negZ' | 'simulate.dir.posZ' | 'simulate.dir.negY' | 'simulate.dir.posY' | 'simulate.dir.negX' | 'simulate.dir.posX' }[] = [
  { id: 'normal', labelKey: 'simulate.dir.normal' },
  { id: '-z', labelKey: 'simulate.dir.negZ' },
  { id: '+z', labelKey: 'simulate.dir.posZ' },
  { id: '-y', labelKey: 'simulate.dir.negY' },
  { id: '+y', labelKey: 'simulate.dir.posY' },
  { id: '-x', labelKey: 'simulate.dir.negX' },
  { id: '+x', labelKey: 'simulate.dir.posX' },
];

const DISPLAY_FIELDS: readonly { id: SimulationDisplayField; label: string }[] = [
  { id: 'vonMises', label: 'Von Mises' },
  { id: 'safetyFactor', label: 'Safety Factor' },
  { id: 'displacement', label: 'Displacement' },
];

export type SimulationInvalidationReason = 'load' | 'boundary' | 'mesh' | 'material';

export type ForceInputParseResult =
  | { readonly valid: true; readonly value: number }
  | { readonly valid: false; readonly errorKey: 'simulate.error.invalidForce' };

/** Validates positive finite force magnitude input without snapping invalid drafts back onto old digits (#977). */
export function parsePositiveForceInput(raw: string): ForceInputParseResult {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, errorKey: 'simulate.error.invalidForce' };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { valid: false, errorKey: 'simulate.error.invalidForce' };
  }
  return { valid: true, value: parsed };
}

export interface SimulateDisabledTooltips {
  readonly addFixedKey: 'simulate.tooltip.pickFaceForFixed' | null;
  readonly addLoadKey: 'simulate.tooltip.pickFaceForLoad' | 'simulate.error.invalidForce' | null;
  readonly solveKey:
    | 'simulate.tooltip.solveNeedBody'
    | 'simulate.tooltip.solveNeedBoth'
    | 'simulate.tooltip.solveNeedFixed'
    | 'simulate.tooltip.solveNeedLoad'
    | 'simulate.error.invalidForce'
    | null;
}

/** Resolves localized disabled-reason tooltip keys for Simulate action buttons (#977, #1448). */
export function resolveSimulateDisabledTooltips(input: {
  readonly hasMesh: boolean;
  readonly hasPickedFace: boolean;
  readonly validDraftForce: boolean;
  readonly fixedCount: number;
  readonly loadCount: number;
  readonly gravity: boolean;
  readonly hasInvalidLoad?: boolean;
}): SimulateDisabledTooltips {
  const addFixedKey = input.hasPickedFace ? null : 'simulate.tooltip.pickFaceForFixed';
  const addLoadKey = !input.hasPickedFace
    ? 'simulate.tooltip.pickFaceForLoad'
    : !input.validDraftForce
      ? 'simulate.error.invalidForce'
      : null;
  const hasLoadOrGravity = input.loadCount > 0 || input.gravity;
  const solveKey = !input.hasMesh
    ? 'simulate.tooltip.solveNeedBody'
    : input.hasInvalidLoad
      ? 'simulate.error.invalidForce'
      : input.fixedCount === 0 && !hasLoadOrGravity
        ? 'simulate.tooltip.solveNeedBoth'
        : input.fixedCount === 0
          ? 'simulate.tooltip.solveNeedFixed'
          : !hasLoadOrGravity
            ? 'simulate.tooltip.solveNeedLoad'
            : null;
  return { addFixedKey, addLoadKey, solveKey };
}

/** Classifies which solver input change invalidated a prior FEA result so the UI shows an explicit notice (#1004). */
export function classifySimulationInvalidationReason(
  patch: Partial<SimulationStudyDoc>,
): SimulationInvalidationReason | null {
  if (patch.loads !== undefined || patch.gravity !== undefined) return 'load';
  if (patch.fixedFaces !== undefined) return 'boundary';
  if (patch.meshDivisions !== undefined) return 'mesh';
  if (patch.material !== undefined) return 'material';
  return null;
}

/** Returns true when a study patch alters solver inputs and should invalidate any prior FEA outcome (#821). */
export function isSimulationPatchSolverAffecting(patch: Partial<SimulationStudyDoc>): boolean {
  return (
    patch.fixedFaces !== undefined
    || patch.loads !== undefined
    || patch.gravity !== undefined
    || patch.material !== undefined
    || patch.meshDivisions !== undefined
  );
}

/**
 * Returns an invalidation reason ONLY when a prior valid solved FEA result (`outcome?.ok === true`)
 * is being cleared by a solver-affecting edit (#1901). Never emits a "previous results cleared" notice
 * before any FEA solve has succeeded (including when `outcome` is null or a prior validation error).
 */
export function resolveSimulationInvalidationOnPatch(
  patch: Partial<SimulationStudyDoc>,
  outcome: StudioSimulationOutcome | null,
): SimulationInvalidationReason | null {
  if (!outcome?.ok || !isSimulationPatchSolverAffecting(patch)) return null;
  return classifySimulationInvalidationReason(patch);
}

/** Computes FEA status badge and validity so an unsolvable or stale study never displays a stale PASS result (#821, barocss/cad#4970). */
export function resolveSimulationFeaStatus(
  canSolve: boolean,
  outcome: StudioSimulationOutcome | null,
  freshness: 'current' | 'stale' = 'current',
): {
  validResult: boolean;
  badge: 'SETUP' | 'READY' | 'STALE' | 'UNCONVERGED' | 'PASS' | 'BELOW TARGET';
  good: boolean;
  warn: boolean;
} {
  if (outcome?.ok && freshness === 'stale') {
    return {
      validResult: false,
      badge: 'STALE',
      good: false,
      warn: true,
    };
  }
  const validResult = canSolve && !!outcome?.ok;
  const feaConverged = validResult && outcome.fea.converged;
  const badge = validResult
    ? !feaConverged ? 'UNCONVERGED' : outcome.passesTargetSf ? 'PASS' : 'BELOW TARGET'
    : canSolve ? 'READY' : 'SETUP';
  return {
    validResult,
    badge,
    good: validResult && feaConverged && outcome.passesTargetSf,
    warn: validResult && (!feaConverged || !outcome.passesTargetSf),
  };
}

export interface SimulateTwinVisibilityInput {
  readonly mode: SimulationPanelMode;
  readonly hasBindings: boolean;
  readonly hasSession: boolean;
  readonly optIn: boolean;
}

/** Separates preview Digital Twin from the default FEA workflow unless active, bound, or opted in (#1000). */
export function resolveSimulateTwinVisibility(input: SimulateTwinVisibilityInput): {
  readonly showModeTabs: boolean;
  readonly showOptInCard: boolean;
} {
  const showModeTabs = input.mode === 'twin' || input.hasBindings || input.hasSession || input.optIn;
  return {
    showModeTabs,
    showOptInCard: input.mode === 'fea' && !showModeTabs,
  };
}

/** Validates FEA Target Safety Factor draft text strictly within `[1, 10]` (#1998). */
export function parseTargetSafetyFactorInput(
  raw: string,
): { readonly valid: true; readonly value: number } | { readonly valid: false; readonly errorKey: 'simulate.error.invalidTargetSf' } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, errorKey: 'simulate.error.invalidTargetSf' };
  const v = Number(trimmed);
  if (!Number.isFinite(v) || v < 1 || v > 10) {
    return { valid: false, errorKey: 'simulate.error.invalidTargetSf' };
  }
  return { valid: true, value: v };
}

/** Validates FEA face Pressure (MPa) draft text strictly within `(0, 1_000_000]` (#1998). */
export function parsePositivePressureInput(
  raw: string,
): { readonly valid: true; readonly value: number } | { readonly valid: false; readonly errorKey: 'simulate.error.invalidPressure' } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, errorKey: 'simulate.error.invalidPressure' };
  const v = Number(trimmed);
  if (!Number.isFinite(v) || v <= 0 || v > 1_000_000) {
    return { valid: false, errorKey: 'simulate.error.invalidPressure' };
  }
  return { valid: true, value: v };
}

/**
 * Resolves the active display field's `[min, max]` legend bounds from cached `scalarMapsByField`
 * so instant overlay switches (`vonMises -> displacement -> safetyFactor`) update custom legend
 * placeholders and validation bounds without re-running the FEA solver (#1998).
 */
export function resolveActiveFeaFieldBounds(
  outcome: StudioSimulationOutcome | null,
  activeField: SimulationDisplayField,
  stressExtrema?: { readonly min: { readonly vonMisesMpa: number }; readonly max: { readonly vonMisesMpa: number } } | null,
): [number, number] {
  if (!outcome?.ok) return [0, 1];
  const activeMaps = outcome.scalarMapsByField?.[activeField] ?? outcome.scalarMaps;
  const mapRange = activeMaps[0]?.range;
  if (mapRange && Number.isFinite(mapRange[0]) && Number.isFinite(mapRange[1]) && mapRange[1] > mapRange[0]) {
    return [mapRange[0], mapRange[1]];
  }
  if (activeField === 'displacement') return [0, Math.max(1e-4, outcome.fea.maxDisplacementMM)];
  if (activeField === 'safetyFactor') return [0, Math.max(4, Math.min(10, outcome.targetSafetyFactor * 3))];
  return [stressExtrema?.min.vonMisesMpa ?? 0, Math.max(1e-2, stressExtrema?.max.vonMisesMpa ?? outcome.fea.maxVonMisesMPa)];
}

/** Humanizes raw kernel B-Rep face identifiers (e.g. `n1.side3` -> `Side Face 4` / `측면 4`, `n1.top` -> `Top Face` / `상단 면`) for UI display. */
export function humanizeBrepFaceLabel(
  raw: string,
  t?: (key: Parameters<ReturnType<typeof useStudioT>>[0], vars?: Record<string, string | number>) => string,
): string {
  const cleaned = raw.replace(/#\d+/g, '').trim();
  const suffix = cleaned.includes('.') ? cleaned.slice(cleaned.lastIndexOf('.') + 1) : cleaned;
  const low = suffix.toLowerCase();
  if (low === 'top') return t ? t('simulate.face.top') : 'Top Face';
  if (low === 'bottom') return t ? t('simulate.face.bottom') : 'Bottom Face';
  if (low === 'front') return t ? t('simulate.face.front') : 'Front Face';
  if (low === 'back') return t ? t('simulate.face.back') : 'Back Face';
  if (low === 'left') return t ? t('simulate.face.left') : 'Left Face';
  if (low === 'right') return t ? t('simulate.face.right') : 'Right Face';
  const sideMatch = /^side(\d+)$/i.exec(low);
  if (sideMatch) {
    const idx = Number(sideMatch[1]) + 1;
    return t ? t('simulate.face.side', { index: idx }) : `Side Face ${idx}`;
  }
  if (low === 'face' || low === 'cap') return t ? t('simulate.face.feature') : 'Feature Face';
  if (low.includes('hole') || low.includes('bore') || low.includes('cyl')) return t ? t('simulate.face.cylindrical') : 'Cylindrical Face';
  if (low.includes('fillet')) return t ? t('simulate.face.fillet') : 'Fillet Face';
  if (low.includes('chamfer')) return t ? t('simulate.face.chamfer') : 'Chamfer Face';
  return suffix
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase()) || (t ? t('simulate.face.selected') : 'Selected Face');
}

function faceTargetFromPick(bodies: readonly BodyResult[], ref: FaceRef | undefined): {
  target: SimulationFaceTarget;
  areaMM2: number;
} | null {
  if (!ref) return null;
  const body = bodies[ref.body];
  const face = body?.mesh.faces[ref.face];
  if (!body || !face) return null;
  return {
    target: {
      bodyKey: body.key,
      face: face.name,
      centroid: [
        Number(face.centroid[0].toFixed(3)),
        Number(face.centroid[1].toFixed(3)),
        Number(face.centroid[2].toFixed(3)),
      ],
      normal: [
        Number(face.normal[0].toFixed(4)),
        Number(face.normal[1].toFixed(4)),
        Number(face.normal[2].toFixed(4)),
      ],
    },
    areaMM2: face.area,
  };
}

export function SimulateWorkspacePanel({
  doc,
  docGeneration,
  bodies,
  assemblyBodies,
  selectedFaces,
  mode,
  onMode,
  outcome,
  digitalTwinSession,
  twinReplayIndex,
  onTwinReplayIndex,
  overlayEnabled,
  onOverlayEnabled,
  onCommitStudy,
  onSolve,
  onClearResults,
  onDynamicsTransformsChange,
  onCommitDoc,
  onFocusBody,
  deformScale,
  onDeformScaleChange,
  onCustomLegendRangeChange,
  probePoint,
  onProbePointChange,
}: SimulateWorkspacePanelProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const study: SimulationStudyDoc = doc.simulation ?? defaultSimulationStudy();
  const [twinOptIn, setTwinOptIn] = useState(false);
  const [dynamicsStatus, setDynamicsStatus] = useState<{ badge: string; good: boolean; warn: boolean }>({
    badge: t('simulate.dynamics.statusReady'),
    good: false,
    warn: false,
  });
  const [formingStatus, setFormingStatus] = useState<{ badge: string; good: boolean; warn: boolean }>({
    badge: t('simulate.forming.statusReady'),
    good: true,
    warn: false,
  });
  const [simulateSession, patchSimulateSession] = useSimulatePanelSession();
  const advancedStudy = simulateSession.advancedStudy;
  const setAdvancedStudy = (next: AdvancedStudyKind) => patchSimulateSession({ advancedStudy: next });
  const draftForceText = simulateSession.draftForceText;
  const setDraftForceText = (next: string) => patchSimulateSession({ draftForceText: next });
  const parsedDraftForce = parsePositiveForceInput(draftForceText);
  const draftForceN = parsedDraftForce.valid ? parsedDraftForce.value : Number.NaN;
  const validDraftForce = parsedDraftForce.valid;
  const [loadDrafts, setLoadDrafts] = useState<Record<string, string>>({});
  const draftDirection = simulateSession.draftDirection;
  const setDraftDirection = (next: SimulationLoadDirection) => patchSimulateSession({ draftDirection: next });
  const constraintKind = simulateSession.constraintKind;
  const setConstraintKind = (next: ExtendedConstraintKind) => patchSimulateSession({ constraintKind: next });
  const draftPressureText = simulateSession.draftPressureText;
  const setDraftPressureText = (next: string) => patchSimulateSession({ draftPressureText: next });
  const parsedDraftPressure = parsePositivePressureInput(draftPressureText);
  const invalidDraftPressure = draftPressureText.trim().length > 0 && !parsedDraftPressure.valid;
  const [bcValidationError, setBcValidationError] = useState<'simulate.error.invalidPressure' | 'simulate.error.invalidArea' | 'simulate.error.selectFaceFirst' | null>(null);
  const [targetSfDraft, setTargetSfDraft] = useState<string>(() => String(study.targetSafetyFactor ?? 2.0));
  const [targetSfError, setTargetSfError] = useState<boolean>(false);
  useEffect(() => {
    setTargetSfDraft(String(study.targetSafetyFactor ?? 2.0));
    setTargetSfError(false);
  }, [study.targetSafetyFactor]);
  // Clear transient BC error banners whenever the simulation study mutates via Undo/Redo/Auto-Setup (#1998).
  useEffect(() => {
    setBcValidationError(null);
  }, [study.fixedFaces, study.loads]);
  const [deformScaleText, setDeformScaleText] = useState(() => String(deformScale ?? 10));
  const [legendMinText, setLegendMinText] = useState('');
  const [legendMaxText, setLegendMaxText] = useState('');
  const [probeCoords, setProbeCoords] = useState<readonly [number, number, number] | null>(null);
  const prevRunRef = useRef<MeshRunSnapshot | null>(null);
  const [previousSnapshot, setPreviousSnapshot] = useState<MeshRunSnapshot | null>(null);
  const [draftSensorLabel, setDraftSensorLabel] = useState(() => t('simulate.twinDefaultBoreLabel'));
  const [draftSensorProtocol, setDraftSensorProtocol] = useState<SimulationTelemetryProtocol>('mqtt');
  const [draftSensorTopic, setDraftSensorTopic] = useState('factory/cell1/sensor/temp_c');
  const [invalidatedReason, setInvalidatedReason] = useState<SimulationInvalidationReason | null>(null);

  useEffect(() => {
    if (outcome?.ok) {
      setInvalidatedReason(null);
      setBcValidationError(null);
    }
  }, [outcome]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onWorkspaceCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail || detail.workspace !== 'Simulate') return;
      if (detail.subAction === 'simulate-static') setAdvancedStudy('static');
      else if (detail.subAction === 'simulate-modal') setAdvancedStudy('modal');
      else if (detail.subAction === 'simulate-buckling') setAdvancedStudy('buckling');
      else if (detail.subAction === 'simulate-thermal') setAdvancedStudy('thermal');
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
  }, []);

  const picked = faceTargetFromPick(bodies, selectedFaces[0]);
  useEffect(() => {
    if (picked && bcValidationError === 'simulate.error.selectFaceFirst') {
      setBcValidationError(null);
    }
  }, [picked, bcValidationError]);
  const matSpec = STATIC_FEA_MATERIALS[study.material];
  const primaryBody = bodies[selectedFaces[0]?.body ?? 0] ?? bodies[0];
  const partMaterialId = primaryBody ? materialIdOf(doc, primaryBody) : undefined;
  const supportedFeaMaterialIds = MATERIAL_OPTIONS.map(m => m.id);
  const materialSync = resolveFeaMaterialSync({
    partMaterialId,
    studyMaterialId: study.material,
    supportedFeaMaterialIds,
    fallbackMaterialId: 'aluminum-6061',
  });
  const canSyncToPartMaterial =
    !!partMaterialId &&
    supportedFeaMaterialIds.includes(partMaterialId as SimulationMaterialId) &&
    study.material !== partMaterialId;
  // Built-in digital twin replay synthesizes demo frames locally without a live broker endpoint.
  const telemetryState = resolveTelemetryDisplayState({
    connected: false,
    endpointUrl: '',
  });
  const activeField: SimulationDisplayField = study.displayField ?? 'vonMises';
  const hasMeshBody = bodies.some(b => b.mesh.indices.length > 0);
  const hasInvalidLoadDraft = study.loads.some(load => {
    const raw = loadDrafts[load.id];
    if (raw !== undefined) return !parsePositiveForceInput(raw).valid;
    return !Number.isFinite(load.magnitudeN) || load.magnitudeN <= 0;
  });
  const canSolve = hasMeshBody
    && study.fixedFaces.length > 0
    && (study.loads.length > 0 || !!study.gravity)
    && !hasInvalidLoadDraft;
  const disabledTooltips = resolveSimulateDisabledTooltips({
    hasMesh: hasMeshBody,
    hasPickedFace: Boolean(picked),
    validDraftForce,
    fixedCount: study.fixedFaces.length,
    loadCount: study.loads.length,
    gravity: !!study.gravity,
    hasInvalidLoad: hasInvalidLoadDraft,
  });
  const telemetryBindings = study.telemetryBindings ?? [];
  const activeTwinFrame = digitalTwinSession
    ? digitalTwinSession.frames[Math.max(0, Math.min(digitalTwinSession.frames.length - 1, twinReplayIndex))]
    : null;

  const pickedNormalAxis = dominantAxisFromNormal(picked?.target.normal);
  const constraintAxisLocks = useMemo(
    () => resolveConstraintAxisLocks({ kind: constraintKind, normalAxis: pickedNormalAxis }),
    [constraintKind, pickedNormalAxis],
  );
  const fixedLoadConflicts = useMemo(() => detectFixedLoadFaceConflicts(study), [study]);
  const staleBcStatus = useMemo(() => detectStaleSimulationBoundaryConditions(bodies, study), [bodies, study]);
  const staleFixedSet = useMemo(() => new Set(staleBcStatus.staleFixedIndices), [staleBcStatus.staleFixedIndices]);
  const staleLoadSet = useMemo(() => new Set(staleBcStatus.staleLoadIds), [staleBcStatus.staleLoadIds]);
  const convergenceBaselineKey = useMemo(() => {
    const fixedKey = study.fixedFaces
      .map(raw => {
        const f = raw as SimulationFaceTargetWithConstraint;
        return `${f.bodyKey}:${f.face}:${f.constraintKind ?? 'fixed'}:${f.normalAxis ?? ''}`;
      })
      .sort()
      .join(',');
    const loadKey = study.loads
      .map(l => `${l.target.bodyKey}:${l.target.face}:${l.direction}:${l.magnitudeN}`)
      .sort()
      .join(',');
    return `${docGeneration ?? 0}|${study.material}|${study.gravity ? 1 : 0}|${fixedKey}|${loadKey}`;
  }, [docGeneration, study.material, study.gravity, study.fixedFaces, study.loads]);

  // Immediately invalidate mesh-convergence baseline snapshot whenever loads, supports, or material change (#1510).
  useEffect(() => {
    prevRunRef.current = null;
    setPreviousSnapshot(null);
  }, [convergenceBaselineKey]);
  const customMaterialValidation = useMemo(
    () => validateCustomMaterialProperties({
      youngsModulusMpa: matSpec.youngsModulusMPa,
      poissonsRatio: matSpec.poissonsRatio,
      yieldStrengthMpa: matSpec.yieldStrengthMPa,
      densityKgPerM3: matSpec.densityKgPerM3,
    }),
    [matSpec],
  );

  const stressExtrema = useMemo(
    () => (outcome?.ok && outcome.nodeSamples ? findStressExtrema(outcome.nodeSamples) : null),
    [outcome],
  );
  const displacementExtrema = useMemo(
    () => (outcome?.ok && outcome.nodeSamples ? findDisplacementExtrema(outcome.nodeSamples) : null),
    [outcome],
  );

  const currentSnapshot = useMemo<MeshRunSnapshot | null>(() => {
    if (!outcome?.ok || !outcome.meshTier) return null;
    const maxPos = stressExtrema?.max.position ?? [0, 0, 0];
    return {
      tier: outcome.meshTier,
      elementCount: outcome.elementCount,
      minAspectRatio: outcome.minAspectRatio ?? 1,
      maxStressMpa: outcome.fea.maxVonMisesMPa,
      maxDisplacementMm: outcome.fea.maxDisplacementMM,
      maxStressLocation: maxPos,
    };
  }, [outcome, stressExtrema]);

  useEffect(() => {
    if (!currentSnapshot) return;
    const prev = prevRunRef.current;
    if (prev && (prev.elementCount !== currentSnapshot.elementCount || prev.tier !== currentSnapshot.tier)) {
      setPreviousSnapshot(prev);
    }
    prevRunRef.current = currentSnapshot;
  }, [currentSnapshot]);

  const convergenceReport = useMemo(() => {
    if (!previousSnapshot || !currentSnapshot) return null;
    return evaluateMeshConvergence(previousSnapshot, currentSnapshot, DEFAULT_CONVERGENCE_THRESHOLD);
  }, [previousSnapshot, currentSnapshot]);

  const probedNode = useMemo(() => {
    if (!outcome?.ok || !outcome.nodeSamples || !outcome.nodeSamples.length) return null;
    const defaultTarget = activeField === 'displacement'
      ? (displacementExtrema?.max.position ?? stressExtrema?.max.position)
      : stressExtrema?.max.position;
    const target = probePoint ?? probeCoords ?? defaultTarget ?? outcome.nodeSamples[0].position;
    return probeNearestNode(outcome.nodeSamples, target);
  }, [outcome, activeField, probePoint, probeCoords, displacementExtrema, stressExtrema]);

  const activeFieldUnit = activeField === 'displacement' ? 'mm' : activeField === 'safetyFactor' ? t('simulate.probe.sfUnit') : 'MPa';
  const activeFieldBounds = useMemo<[number, number]>(
    () => resolveActiveFeaFieldBounds(outcome, activeField, stressExtrema),
    [outcome, activeField, stressExtrema],
  );

  // Reset custom legend inputs when switching contour field so old MPa bounds never linger in mm/SF mode (#1511).
  useEffect(() => {
    setLegendMinText('');
    setLegendMaxText('');
    onCustomLegendRangeChange?.(null);
  }, [activeField, onCustomLegendRangeChange]);

  const deformedPeakOutcome = useMemo(() => {
    const peakNode = displacementExtrema?.max ?? stressExtrema?.max;
    if (!peakNode) return null;
    const scaleNum = Number(deformScaleText);
    try {
      const pos = scaleDeformedPosition(
        peakNode.position,
        peakNode.displacement,
        scaleNum,
      );
      return { ok: true as const, position: pos, scaleNum };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const errorKey: 'simulate.error.invalidDeformationScale' | 'simulate.error.invalidProbeVector' =
        msg === 'simulate.error.invalidProbeVector' ? msg : 'simulate.error.invalidDeformationScale';
      return { ok: false as const, errorKey };
    }
  }, [displacementExtrema, stressExtrema, deformScaleText]);

  useEffect(() => {
    if (!onDeformScaleChange) return;
    if (deformedPeakOutcome?.ok) {
      onDeformScaleChange(deformedPeakOutcome.scaleNum);
    }
  }, [deformedPeakOutcome, onDeformScaleChange]);

  const legendRangeValidation = useMemo(() => {
    if (!outcome?.ok) return null;
    return validateLegendRangeInput(legendMinText, legendMaxText, activeFieldBounds[0], activeFieldBounds[1]);
  }, [outcome, legendMinText, legendMaxText, activeFieldBounds]);

  useEffect(() => {
    if (!onCustomLegendRangeChange) return;
    if (legendMinText.trim() === '' && legendMaxText.trim() === '') {
      onCustomLegendRangeChange(null);
      return;
    }
    if (legendRangeValidation?.valid) {
      onCustomLegendRangeChange(legendRangeValidation.range);
    } else {
      onCustomLegendRangeChange(null);
    }
  }, [legendMinText, legendMaxText, legendRangeValidation, onCustomLegendRangeChange]);

  const applyPressureAsForce = () => {
    setBcValidationError(null);
    const pressureVal = Number(draftPressureText);
    if (!Number.isFinite(pressureVal) || pressureVal <= 0 || pressureVal > 1_000_000) {
      setBcValidationError('simulate.error.invalidPressure');
      return;
    }
    if (!picked) {
      setBcValidationError('simulate.error.selectFaceFirst');
      return;
    }
    try {
      const area = picked.areaMM2;
      const forceN = pressureToTotalForceN(pressureVal, area);
      setDraftForceText(String(Number(forceN.toFixed(2))));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setBcValidationError(msg === 'simulate.error.invalidArea' ? msg : 'simulate.error.invalidPressure');
    }
  };

  const updateStudy = (patch: Partial<SimulationStudyDoc>, autoSolve = false) => {
    const next: SimulationStudyDoc = { ...study, ...patch, version: 1 };
    onCommitStudy(next);
    if (autoSolve) {
      setInvalidatedReason(null);
      onSolve(next);
    } else if (isSimulationPatchSolverAffecting(patch) && outcome) {
      const reason = resolveSimulationInvalidationOnPatch(patch, outcome);
      if (reason) setInvalidatedReason(reason);
      onClearResults();
    }
  };

  const addTelemetrySensor = () => {
    if (!picked || !draftSensorLabel.trim() || !draftSensorTopic.trim()) return;
    const nextBinding: SimulationTelemetryBindingDoc = {
      id: `twin-${telemetryBindings.length + 1}-${Date.now().toString(36).slice(-4)}`,
      label: draftSensorLabel.trim(),
      protocol: draftSensorProtocol,
      topic: draftSensorTopic.trim(),
      unit: '°C',
      target: picked.target,
      minValue: 25,
      maxValue: 95,
      warningThreshold: 70,
      criticalThreshold: 84,
    };
    updateStudy({ telemetryBindings: [...telemetryBindings, nextBinding] });
    onOverlayEnabled(true);
  };

  const removeTelemetrySensor = (id: string) => {
    updateStudy({ telemetryBindings: telemetryBindings.filter(b => b.id !== id) });
  };

  const runAutoTwinBind = () => {
    const auto = buildAutoTelemetryBindings(bodies);
    if (!auto.length) return;
    updateStudy({ telemetryBindings: auto });
    onOverlayEnabled(true);
    onTwinReplayIndex(12);
  };

  const addFixedFace = () => {
    if (!picked) return;
    if (study.fixedFaces.some(f => f.bodyKey === picked.target.bodyKey && f.face === picked.target.face)) return;
    setBcValidationError(null);
    const targetWithConstraint: SimulationFaceTargetWithConstraint = {
      ...picked.target,
      constraintKind,
      normalAxis: dominantAxisFromNormal(picked.target.normal),
    };
    updateStudy({ fixedFaces: [...study.fixedFaces, targetWithConstraint] });
  };

  const removeFixedFace = (index: number) => {
    updateStudy({ fixedFaces: study.fixedFaces.filter((_, i) => i !== index) });
  };

  const addForceLoad = () => {
    if (!picked || !validDraftForce) return;
    const nextId = `load-${study.loads.length + 1}-${Date.now().toString(36).slice(-4)}`;
    const nextLoad: SimulationForceLoad = {
      id: nextId,
      target: picked.target,
      magnitudeN: draftForceN,
      direction: draftDirection,
    };
    updateStudy({ loads: [...study.loads, nextLoad] });
  };

  const removeLoad = (id: string) => {
    setLoadDrafts(prev => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    updateStudy({ loads: study.loads.filter(l => l.id !== id) });
  };

  const updateLoadMagnitude = (id: string, magnitudeN: number) => {
    if (!(magnitudeN > 0) || !Number.isFinite(magnitudeN)) return;
    updateStudy({
      loads: study.loads.map(l => (l.id === id ? { ...l, magnitudeN } : l)),
    });
  };

  useEffect(() => {
    const invalidIds = study.loads
      .filter(load => {
        const raw = loadDrafts[load.id];
        if (raw !== undefined) return !parsePositiveForceInput(raw).valid;
        return !Number.isFinite(load.magnitudeN) || load.magnitudeN <= 0;
      })
      .map(load => load.id);
    const prev = simulateSession.invalidLoadIds;
    if (prev.length !== invalidIds.length || prev.some((id, idx) => id !== invalidIds[idx])) {
      patchSimulateSession({ invalidLoadIds: invalidIds });
    }
  }, [study.loads, loadDrafts, simulateSession.invalidLoadIds, patchSimulateSession]);

  const runAutoCantilever = () => {
    const preferred = parsedDraftForce.valid ? parsedDraftForce.value : undefined;
    const next = buildAutoCantileverStudy(bodies, study, preferred);
    if (!next) return;
    setBcValidationError(null);
    onCommitStudy(next);
    onOverlayEnabled(true);
    onSolve(next);
  };

  const feaFreshness = outcome?.ok
    ? evaluateResultFreshnessUi(outcome.stampedResult, doc, 'freshness.feaStaleBanner', locale)
    : null;
  const feaStatus = resolveSimulationFeaStatus(canSolve, outcome, feaFreshness?.status ?? 'current');
  const localizedFeaBadge = (badge: typeof feaStatus.badge): string => {
    switch (badge) {
      case 'SETUP': return t('simulate.badge.setup');
      case 'READY': return t('simulate.badge.ready');
      case 'STALE': return t('simulate.badge.stale');
      case 'UNCONVERGED': return t('simulate.badge.unconverged');
      case 'PASS': return t('simulate.badge.pass');
      case 'BELOW TARGET': return t('simulate.badge.belowTarget');
    }
  };
  const statusBadge = mode === 'twin'
    ? telemetryState.mode === 'demo'
      ? t(telemetryState.badgeKey)
      : activeTwinFrame
        ? activeTwinFrame.hasAnomaly ? t('simulate.badge.alert') : t(telemetryState.badgeKey)
        : t('simulate.badge.setup')
    : mode === 'dynamics'
      ? dynamicsStatus.badge
      : mode === 'forming'
        ? formingStatus.badge
        : feaStatus.badge === 'STALE' && feaFreshness?.badgeText
          ? feaFreshness.badgeText
          : localizedFeaBadge(feaStatus.badge);

  const badgeGood = mode === 'twin'
    ? telemetryState.showLiveHealthVerdict && !!activeTwinFrame && !activeTwinFrame.hasAnomaly
    : mode === 'dynamics'
      ? dynamicsStatus.good
      : mode === 'forming'
        ? formingStatus.good
        : feaStatus.good;
  const badgeWarn = mode === 'twin'
    ? telemetryState.mode === 'demo' || !!activeTwinFrame?.hasAnomaly
    : mode === 'dynamics'
      ? dynamicsStatus.warn
      : mode === 'forming'
        ? formingStatus.warn
        : feaStatus.warn;
  const twinVisibility = resolveSimulateTwinVisibility({
    mode,
    hasBindings: telemetryBindings.length > 0,
    hasSession: digitalTwinSession !== null,
    optIn: twinOptIn,
  });

  return (
    <aside className="card props" aria-label={t('simWs.asideAria')} data-simulate-workspace-panel="true">
      <div className="card-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <span>
          {mode === 'twin'
            ? t('simulate.headerTwin')
            : mode === 'dynamics'
              ? t('simulate.headerDynamics')
              : mode === 'forming'
                ? t('simulate.headerForming')
                : t('simulate.headerFea')}
        </span>
        <StatusPill
          tone={badgeGood ? 'ok' : badgeWarn ? 'danger' : 'neutral'}
          dot={badgeGood || badgeWarn}
          data-simulate-status={mode === 'fea' ? feaStatus.badge : statusBadge}
        >
          {statusBadge}
        </StatusPill>
      </div>

      <DockTabs aria-label={twinVisibility.showModeTabs ? t('simulate.aria.modeTabs') : t('simulate.aria.studyTabs')} className="mt-1.5 mb-1">
        <DockTab
          active={mode === 'fea'}
          data-simulate-mode="fea"
          cadTabId="simulate-fea"
          onClick={() => onMode('fea')}
        >
          {t('simulate.tabFea')}
        </DockTab>
        <DockTab
          active={mode === 'dynamics'}
          data-simulate-mode="dynamics"
          cadTabId="simulate-dynamics"
          onClick={() => onMode('dynamics')}
        >
          {t('simulate.tabDynamics')}
        </DockTab>
        <DockTab
          active={mode === 'forming'}
          data-simulate-mode="forming"
          cadTabId="simulate-forming"
          onClick={() => onMode('forming')}
        >
          {t('simulate.tabForming')}
        </DockTab>
        {twinVisibility.showModeTabs && (
          <DockTab
            active={mode === 'twin'}
            data-simulate-mode="twin"
            cadTabId="simulate-twin"
            onClick={() => onMode('twin')}
          >
            {t('simulate.tabTwin')}
          </DockTab>
        )}
      </DockTabs>

      {mode === 'dynamics' && (
        <DynamicsPlaybackSection
          doc={doc}
          docGeneration={docGeneration}
          bodies={bodies}
          assemblyBodies={assemblyBodies}
          onTransformsChange={onDynamicsTransformsChange}
          onFocusBody={onFocusBody}
          onStatusChange={setDynamicsStatus}
        />
      )}

      {mode === 'forming' && (
        <SeesawBendingSection
          doc={doc}
          bodies={bodies}
          docGeneration={docGeneration}
          onLoadAssemblyDoc={onCommitDoc}
          onTransformsChange={onDynamicsTransformsChange}
          onStatusChange={setFormingStatus}
        />
      )}

      {mode === 'twin' && (
        <div data-simulate-twin-panel="true">
          {telemetryState.noticeKey && (
            <StatusBanner
              tone="warn"
              className="mt-1.5 text-[11px]"
              data-simulate-telemetry-notice="true"
            >
              {t(telemetryState.noticeKey)}
            </StatusBanner>
          )}
          <div className="block" style={{ marginTop: 6 }}>
            <div className="block-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span>{t('simulate.twinBindingTitle')}</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-simulate-twin-autobind="true"
                disabled={!bodies.some(b => b.mesh.indices.length > 0)}
                onClick={runAutoTwinBind}
              >
                {t('simulate.twinAutoBind')}
              </Button>
            </div>
            <StatusBanner
              tone="info"
              role={undefined}
              className="mt-1 text-[11px]"
              data-simulate-picked-face={picked ? picked.target.face : ''}
            >
              {picked ? (
                <>
                  {t('simulate.pickedFace')} <span className="font-medium">{humanizeBrepFaceLabel(picked.target.face, t)}</span> ({picked.areaMM2.toFixed(1)} mm²)
                </>
              ) : (
                t('simulate.twinPickHint')
              )}
            </StatusBanner>

            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <label className="muted small flex min-w-0 flex-col gap-0.5">
                <span className="truncate">{t('simulate.twinSensorLabel')}</span>
                <Input
                  type="text"
                  aria-label={t('simWs.sensorLabelAria')}
                  className="w-full min-w-0"
                  value={draftSensorLabel}
                  onChange={e => setDraftSensorLabel(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                />
              </label>
              <label className="muted small flex min-w-0 flex-col gap-0.5">
                <span className="truncate">{t('simulate.twinProtocol')}</span>
                <Select
                  value={draftSensorProtocol}
                  onValueChange={value => setDraftSensorProtocol(value as SimulationTelemetryProtocol)}
                >
                  <SelectTrigger className="w-full min-w-0" aria-label={t('simWs.protocolAria')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mqtt">MQTT</SelectItem>
                    <SelectItem value="opcua">OPC-UA</SelectItem>
                    <SelectItem value="websocket">WebSocket</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </div>
            <label className="muted small" style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
              <span>{t('simulate.twinTopic')}</span>
              <Input
                type="text"
                aria-label={t('simWs.topicAria')}
                value={draftSensorTopic}
                onChange={e => setDraftSensorTopic(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
            </label>
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-simulate-twin-add="true"
                disabled={!picked}
                onClick={addTelemetrySensor}
              >
                {t('simulate.twinBindBtn')}
              </Button>
              {digitalTwinSession && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => onOverlayEnabled(!overlayEnabled)}
                >
                  {overlayEnabled ? t('simulate.twinHideThermal') : t('simulate.twinShowThermal')}
                </Button>
              )}
            </div>
          </div>

          <div className="block" style={{ marginTop: 8 }}>
            <div className="block-title">{t('simulate.twinBoundSensors', { count: telemetryBindings.length })}</div>
            {telemetryBindings.length === 0 && (
              <div className="muted small">{t('simulate.twinNoSensors')}</div>
            )}
            {telemetryBindings.map(b => {
              const ch = activeTwinFrame?.channels.find(c => c.channelId === b.id);
              const anc = digitalTwinSession?.anchorResolutions.find(a => a.id === b.id);
              return (
                <div key={b.id} className="kv flex-wrap" style={{ alignItems: 'center', marginTop: 4, gap: 4 }}>
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px]">
                    <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: ch?.colorHex ?? '#38bdf8' }} />
                    <span className="truncate">{b.label}</span>
                    <span className="muted shrink-0 whitespace-nowrap">({humanizeBrepFaceLabel(b.target.face)})</span>
                  </span>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                    {ch && (
                      <span className="mono" style={{ fontSize: 11, color: ch.severity === 'critical' ? 'var(--studio-danger)' : ch.severity === 'warning' ? 'var(--warn)' : 'var(--ok)' }}>
                        {ch.value}{ch.unit}
                      </span>
                    )}
                    {anc && <span className="muted mono whitespace-nowrap shrink-0" style={{ fontSize: 11 }}>{anc.strategy}</span>}
                    <Button type="button" size="xs" variant="ghost" aria-label={`Remove sensor ${b.label}`} onClick={() => removeTelemetrySensor(b.id)}>
                      ×
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>

          {digitalTwinSession && activeTwinFrame && (
            <div className="block" style={{ marginTop: 8 }} data-simulate-twin-replay="true">
              <div className="block-title">{t('simulate.twinReplayTitle')}</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <span className="muted small shrink-0 whitespace-nowrap">{t('simulate.twinTime')}</span>
                <Slider
                  aria-label={t('simWs.twinScrubAria')}
                  min={0}
                  max={Math.max(1, digitalTwinSession.frames.length - 1)}
                  step={1}
                  value={twinReplayIndex}
                  disabled={digitalTwinSession.frames.length <= 1}
                  onValueChange={next => onTwinReplayIndex(next)}
                  className="min-w-0 flex-1"
                />
                <span className="mono" style={{ fontSize: 11 }}>{activeTwinFrame.elapsedSec.toFixed(2)} s</span>
              </label>
              <div className="kv" style={{ marginTop: 4 }}>
                <span>{t('simulate.twinPeakSurfaceTemp')}</span>
                <span className="mono" style={{ color: activeTwinFrame.hasAnomaly ? 'var(--studio-danger)' : 'var(--ok)' }}>
                  {activeTwinFrame.maxTempC.toFixed(1)} °C · {t('simulate.twinAlerts', { count: digitalTwinSession.anomalyCount })}
                </span>
              </div>
              <div className="kv">
                <span>{t('simulate.twinRingBuffer')}</span>
                <span className="mono">{t('simulate.twinBufferMeta', { packets: digitalTwinSession.packetsIngested })}</span>
              </div>
              <div style={{ marginTop: 6, background: 'var(--studio-field)', borderRadius: 6, padding: 6, border: '1px solid var(--line-soft)' }}>
                <svg viewBox="0 0 300 58" width="100%" height="58" aria-label={t('simWs.twinSparkAria')}>
                  <text x="8" y="10" fill="var(--text-2)" fontFamily="ui-monospace, monospace" fontSize="8.5">
                    Primary Sensor Thermal History (°C) · 2.0s Duty Cycle
                  </text>
                  <polyline fill="none" stroke="var(--warn)" strokeWidth="1.8" points={digitalTwinSession.sparklinePoints} />
                  {(() => {
                    const px = 8 + (twinReplayIndex / Math.max(1, digitalTwinSession.frames.length - 1)) * 284;
                    return <line x1={px.toFixed(1)} y1="14" x2={px.toFixed(1)} y2="52" stroke="var(--accent)" strokeWidth="1.4" strokeDasharray="3,2" />;
                  })()}
                </svg>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'fea' && <>
      {outcome && !outcome.ok && (
        <StatusBanner tone="danger" className="mt-1.5" data-simulate-solve-error="true">
          {outcome.errorKey ? t(outcome.errorKey) : outcome.message}
        </StatusBanner>
      )}
      <div className="block" style={{ marginTop: 6 }}>
        <div className="block-title">{t('simulate.materialStudyTitle')}</div>
        <div className={FIELD}>
          <span>{t('simulate.materialLabel')}</span>
          <Select
            value={study.material}
            onValueChange={value => updateStudy({ material: value as SimulationMaterialId }, !!outcome?.ok)}
          >
            <SelectTrigger aria-label={t('simulate.materialLabel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MATERIAL_OPTIONS.map(m => (
                <SelectItem key={m.id} value={m.id}>{t(m.labelKey)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="muted small" style={{ marginTop: 2 }}>
          {t('simulate.materialSpecSummary', {
            eGpa: (matSpec.youngsModulusMPa / 1000).toFixed(1),
            nu: matSpec.poissonsRatio,
            yieldMpa: matSpec.yieldStrengthMPa,
          })}
        </div>
        {materialSync.warningKey && (() => {
          const resolveFriendlyMaterialName = (rawId: string): string => {
            const feaOpt = MATERIAL_OPTIONS.find(m => m.id === rawId);
            if (feaOpt) return t(feaOpt.labelKey);
            const preset = MATERIALS.find(m => m.id === rawId);
            if (preset) return translateNodeChoiceLabel(locale, preset.label);
            return rawId;
          };
          const localizedVars = materialSync.warningVars
            ? Object.fromEntries(
                Object.entries(materialSync.warningVars).map(([k, v]) => [k, resolveFriendlyMaterialName(v)]),
              )
            : undefined;
          return (
          <StatusBanner
            tone="warn"
            className="mt-1.5 text-[11px] flex flex-col gap-1"
            data-simulate-material-warning="true"
          >
            <span>{t(materialSync.warningKey, localizedVars)}</span>
            {canSyncToPartMaterial && (
              <div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-simulate-material-sync="true"
                  onClick={() => updateStudy({ material: materialSync.effectiveMaterialId as SimulationMaterialId }, !!outcome?.ok)}
                >
                  {t('simulate.materialSync.usePartMaterial')}
                </Button>
              </div>
            )}
          </StatusBanner>
          );
        })()}
        <label className={FIELD} style={{ marginTop: 4 }}>
          <span>{t('simulate.targetSfLabel')}</span>
          <span className={NUM}>
            <Input
              type="text"
              inputMode="decimal"
              aria-label={t('simulate.targetSfLabel')}
              aria-invalid={targetSfError || undefined}
              data-simulate-target-sf-input="true"
              className={`font-mono text-xs ${targetSfError ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
              value={targetSfDraft}
              onFocus={e => e.currentTarget.select()}
              onChange={e => {
                const raw = e.target.value;
                setTargetSfDraft(raw);
                const parsed = parseTargetSafetyFactorInput(raw);
                if (!parsed.valid) {
                  setTargetSfError(true);
                  return;
                }
                setTargetSfError(false);
                updateStudy({ targetSafetyFactor: parsed.value }, !!outcome?.ok);
              }}
              onBlur={() => {
                const parsed = parseTargetSafetyFactorInput(targetSfDraft);
                if (parsed.valid) {
                  setTargetSfDraft(String(parsed.value));
                  setTargetSfError(false);
                } else {
                  setTargetSfError(true);
                }
              }}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  const parsed = parseTargetSafetyFactorInput(targetSfDraft);
                  if (!parsed.valid) {
                    e.preventDefault();
                    setTargetSfError(true);
                  }
                } else if (e.key === 'Escape') {
                  setTargetSfDraft(String(study.targetSafetyFactor ?? 2.0));
                  setTargetSfError(false);
                }
              }}
            />
            <em>×</em>
          </span>
        </label>
        {targetSfError && (
          <StatusBanner tone="danger" className="mt-1" data-simulate-target-sf-error="true">
            {t('simulate.error.invalidTargetSf')}
          </StatusBanner>
        )}
        <div className={FIELD}>
          <span>{t('simulate.meshGridLabel')}</span>
          <Select
            value={String(study.meshDivisions ?? 10)}
            onValueChange={value => updateStudy({ meshDivisions: Number(value) }, !!outcome?.ok)}
          >
            <SelectTrigger aria-label={t('simulate.meshGridLabel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="8">{t('simulate.meshCoarse')}</SelectItem>
              <SelectItem value="10">{t('simulate.meshMedium')}</SelectItem>
              <SelectItem value="14">{t('simulate.meshFine')}</SelectItem>
              <SelectItem value="20">{t('simulate.meshUltraFine')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <label className={FIELD}>
          <span>{t('simulate.gravityLabel')}</span>
          <Checkbox
            aria-label={t('simulate.gravityLabel')}
            checked={!!study.gravity}
            onCheckedChange={checked => updateStudy({ gravity: checked }, !!outcome?.ok)}
          />
        </label>
      </div>

      <div className="block" style={{ marginTop: 8 }}>
        <div className="block-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span>{t('simulate.bcTitle')}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-simulate-auto-cantilever="true"
            disabled={!bodies.some(b => b.mesh.indices.length > 0)}
            onClick={runAutoCantilever}
          >
            {t('simulate.autoSetupSolve')}
          </Button>
        </div>

        <StatusBanner
          tone="info"
          role={undefined}
          className="mt-1 text-[11px]"
          data-simulate-picked-face={picked ? picked.target.face : ''}
        >
          {picked ? (
            <>
              {t('simulate.pickedFace')} <span className="mono">{humanizeBrepFaceLabel(picked.target.face, t)}</span> ({picked.areaMM2.toFixed(1)} mm²)
            </>
          ) : (
            t('simulate.pickFaceHint')
          )}
        </StatusBanner>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
          <span title={disabledTooltips.addFixedKey ? t(disabledTooltips.addFixedKey) : undefined}>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-simulate-add-fixed="true"
              disabled={!picked}
              title={disabledTooltips.addFixedKey ? t(disabledTooltips.addFixedKey) : undefined}
              aria-label={disabledTooltips.addFixedKey ? `${t('simulate.addFixed')} — ${t(disabledTooltips.addFixedKey)}` : t('simulate.addFixed')}
              onClick={addFixedFace}
            >
              {t('simulate.addFixed')}
            </Button>
          </span>
          <span title={disabledTooltips.addLoadKey ? t(disabledTooltips.addLoadKey) : undefined}>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-simulate-add-load="true"
              disabled={!picked || !validDraftForce}
              title={disabledTooltips.addLoadKey ? t(disabledTooltips.addLoadKey) : undefined}
              aria-label={disabledTooltips.addLoadKey ? `${t('simulate.addLoad')} — ${t(disabledTooltips.addLoadKey)}` : t('simulate.addLoad')}
              onClick={addForceLoad}
            >
              {t('simulate.addLoad')}
            </Button>
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6, marginTop: 6 }}>
          <label className="muted small" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span>{t('simulate.forceLabel')}</span>
            <Input
              type="text"
              inputMode="decimal"
              aria-label={t('simulate.forceLabel')}
              aria-invalid={!validDraftForce || undefined}
              className={`font-mono text-xs ${!validDraftForce ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
              value={draftForceText}
              onChange={e => setDraftForceText(e.target.value)}
              onBlur={() => { if (validDraftForce) setDraftForceText(String(draftForceN)); }}
              onKeyDown={e => e.stopPropagation()}
            />
          </label>
          <div className="muted small" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span>{t('simulate.directionLabel')}</span>
            <Select
              value={draftDirection}
              onValueChange={value => setDraftDirection(value as SimulationLoadDirection)}
            >
              <SelectTrigger aria-label={t('simulate.directionLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DIRECTION_OPTIONS.map(d => (
                  <SelectItem key={d.id} value={d.id}>{t(d.labelKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {!validDraftForce && (
          <div role="alert" data-simulate-force-error="true" className="mt-1 text-[11px] font-medium text-destructive">
            {t('simulate.error.invalidForce')}
          </div>
        )}
        {validDraftForce && draftForceN > 1_000_000 && (
          <StatusBanner tone="warn" className="mt-1 text-[11px]" data-simulate-force-extreme="true">
            {t('simulate.warn.extremeForce', { force: draftForceN.toLocaleString(({ ko: 'ko-KR', en: 'en-US' } as const)[locale]) })}
          </StatusBanner>
        )}

        <div className="mt-1.5 flex flex-col gap-1.5">
          <div className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span>{t('simulate.bc.constraintKind')}</span>
            <Select
              value={constraintKind}
              onValueChange={value => setConstraintKind(value as ExtendedConstraintKind)}
            >
              <SelectTrigger aria-label={t('simulate.bc.constraintKind')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fixed">{t('simulate.bc.kindFixed')}</SelectItem>
                <SelectItem value="pin">{t('simulate.bc.kindPin')}</SelectItem>
                <SelectItem value="roller">{t('simulate.bc.kindRoller')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
            <span>{t('simulate.bc.pressureLabel')}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('simulate.bc.pressureLabel')}
                aria-invalid={invalidDraftPressure || undefined}
                data-simulate-pressure-input="true"
                className={`h-7 min-w-[76px] flex-1 font-mono text-xs ${invalidDraftPressure ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                value={draftPressureText}
                onFocus={e => e.currentTarget.select()}
                onChange={e => {
                  const next = e.target.value;
                  setDraftPressureText(next);
                  const parsed = parsePositivePressureInput(next);
                  if (next.trim().length > 0 && !parsed.valid) {
                    setBcValidationError('simulate.error.invalidPressure');
                  } else if (bcValidationError === 'simulate.error.invalidPressure' || bcValidationError === 'simulate.error.invalidArea') {
                    setBcValidationError(null);
                  }
                }}
                onKeyDown={e => e.stopPropagation()}
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-auto shrink-0 whitespace-normal py-1 text-left leading-tight"
                data-simulate-pressure-convert="true"
                disabled={bodies.length === 0 || invalidDraftPressure || (!picked && parsedDraftPressure.valid)}
                onClick={applyPressureAsForce}
              >
                {t('simulate.bc.applyPressure')}
              </Button>
            </div>
          </label>
        </div>
        <div className="mt-1 font-mono text-[10px] text-muted-foreground" data-simulate-axis-locks="true">
          X:{constraintAxisLocks.fixX ? '1' : '0'} · Y:{constraintAxisLocks.fixY ? '1' : '0'} · Z:{constraintAxisLocks.fixZ ? '1' : '0'}
        </div>
        {bcValidationError && (
          <StatusBanner tone="danger" className="mt-1" data-simulate-bc-error="true">
            {t(bcValidationError)}
          </StatusBanner>
        )}
        {!customMaterialValidation.valid && (
          <StatusBanner tone="danger" className="mt-1" data-simulate-material-error="true">
            {customMaterialValidation.errors.map(key => t(key)).join(' ')}
          </StatusBanner>
        )}

        {fixedLoadConflicts.length > 0 && (
          <StatusBanner tone="warn" className="mt-1.5 text-[11px]" data-simulate-bc-conflict="true">
            {t('simulate.warn.fixedLoadConflict', {
              faces: fixedLoadConflicts.map(f => humanizeBrepFaceLabel(f, t)).join(', '),
            })}
          </StatusBanner>
        )}

        {staleBcStatus.hasStale && (
          <StatusBanner tone="warn" className="mt-1.5 text-[11px]" data-simulate-bc-stale="true">
            <div className="flex items-center justify-between gap-2">
              <span>{t('simulate.warn.staleFaces')}</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  const cleaned = pruneStaleSimulationBoundaryConditions(bodies, study);
                  updateStudy({ fixedFaces: cleaned.fixedFaces, loads: cleaned.loads });
                }}
                data-simulate-clear-stale="true"
              >
                {t('simulate.action.clearStale')}
              </Button>
            </div>
          </StatusBanner>
        )}

        <div style={{ marginTop: 8 }}>
          <div className="muted small" style={{ fontWeight: 600 }}>{t('simulate.fixedSupports', { count: study.fixedFaces.length })}</div>
          {study.fixedFaces.length === 0 && <div className="muted small">{t('simulate.noneAssigned')}</div>}
          {study.fixedFaces.map((rawFace, idx) => {
            const f = rawFace as SimulationFaceTargetWithConstraint;
            const isStale = staleFixedSet.has(idx);
            const kind = f.constraintKind ?? 'fixed';
            const kindLabel = kind === 'roller'
              ? `${t('simulate.bc.kindRoller')} ${(f.normalAxis ?? dominantAxisFromNormal(f.normal)).toUpperCase()}`
              : kind === 'pin'
                ? t('simulate.bc.kindPin')
                : t('simulate.bc.kindFixed');
            return (
              <div key={`${f.bodyKey}:${f.face}`} className="kv" style={{ alignItems: 'center', marginTop: 2 }}>
                <span className="text-[11px] font-medium" title={f.face}>
                  {humanizeBrepFaceLabel(f.face, t)}{' '}
                  <span className="text-[10px] text-muted-foreground">({kindLabel})</span>
                  {isStale && (
                    <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300" data-stale-bc-badge="true">
                      {t('simulate.badge.staleFace')}
                    </span>
                  )}
                </span>
                <Button type="button" size="xs" variant="ghost" aria-label={t('simulate.aria.removeFixed', { face: humanizeBrepFaceLabel(f.face, t) })} onClick={() => removeFixedFace(idx)}>
                  {t('simulate.remove')}
                </Button>
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 8 }}>
          <div className="muted small" style={{ fontWeight: 600 }}>{t('simulate.forceLoads', { count: study.loads.length })}</div>
          {study.loads.length === 0 && <div className="muted small">{t('simulate.noneAssigned')}</div>}
          {study.loads.map(load => {
            const draftStr = loadDrafts[load.id] ?? String(load.magnitudeN);
            const parsedLoad = parsePositiveForceInput(draftStr);
            const isStale = staleLoadSet.has(load.id);
            return (
            <div key={load.id} className="mt-1 flex flex-col gap-0.5">
              <div className="kv" style={{ alignItems: 'center', gap: 4 }}>
                <span className="text-[11px] font-medium" title={load.target.face}>
                  {humanizeBrepFaceLabel(load.target.face, t)} · {load.direction.toUpperCase()}
                  {isStale && (
                    <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300" data-stale-bc-badge="true">
                      {t('simulate.badge.staleFace')}
                    </span>
                  )}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Input
                    type="text"
                    inputMode="decimal"
                    aria-label={t('simulate.aria.loadMagnitudeFor', { face: humanizeBrepFaceLabel(load.target.face, t) })}
                    aria-invalid={!parsedLoad.valid || undefined}
                    className={`w-24 text-right font-mono text-xs ${!parsedLoad.valid ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                    value={draftStr}
                    onChange={e => {
                      const raw = e.target.value;
                      setLoadDrafts(prev => ({ ...prev, [load.id]: raw }));
                      const next = parsePositiveForceInput(raw);
                      if (next.valid) {
                        updateLoadMagnitude(load.id, next.value);
                      } else if (outcome) {
                        // Immediately invalidate stale FEA results when load becomes <= 0 / empty / NaN (#1448).
                        // Only flag "previous results cleared" if a valid solve existed (#1901).
                        if (outcome.ok) setInvalidatedReason('load');
                        onClearResults();
                      }
                    }}
                    onBlur={() => {
                      const next = parsePositiveForceInput(draftStr);
                      if (next.valid) {
                        setLoadDrafts(prev => {
                          if (!(load.id in prev)) return prev;
                          const copy = { ...prev };
                          delete copy[load.id];
                          return copy;
                        });
                      }
                    }}
                    onKeyDown={e => e.stopPropagation()}
                  />
                  <span className="mono" style={{ fontSize: 11 }}>N</span>
                  <Button type="button" size="xs" variant="ghost" aria-label={t('simulate.aria.removeLoad', { id: load.id })} onClick={() => removeLoad(load.id)}>
                    ×
                  </Button>
                </span>
              </div>
              {!parsedLoad.valid && (
                <div role="alert" data-simulate-load-error={load.id} className="text-right text-[11px] font-medium text-destructive">
                  {t(parsedLoad.errorKey)}
                </div>
              )}
            </div>
            );
          })}
        </div>
      </div>

      <div className="block" style={{ marginTop: 10 }}>
        <div className="block-title">{t('simulate.solverOverlayTitle')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          <span title={disabledTooltips.solveKey ? t(disabledTooltips.solveKey) : undefined}>
            <Button
              type="button"
              size="sm"
              variant="default"
              data-simulate-solve-btn="true"
              disabled={!canSolve}
              title={disabledTooltips.solveKey ? t(disabledTooltips.solveKey) : undefined}
              aria-label={disabledTooltips.solveKey ? `${t('simulate.solveFea')} — ${t(disabledTooltips.solveKey)}` : t('simulate.solveFea')}
              onClick={() => { if (!canSolve) return; setBcValidationError(null); onOverlayEnabled(true); onSolve(); }}
            >
              {t('simulate.solveFea')}
            </Button>
          </span>
          {feaStatus.validResult && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOverlayEnabled(!overlayEnabled)}
            >
              {overlayEnabled ? t('simulate.hide3dMap') : t('simulate.show3dMap')}
            </Button>
          )}
          {outcome && (
            <Button type="button" size="sm" variant="ghost" onClick={onClearResults}>
              {t('simulate.clear')}
            </Button>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
          {DISPLAY_FIELDS.map(f => (
            <Button
              key={f.id}
              type="button"
              size="xs"
              variant={activeField === f.id ? 'secondary' : 'outline'}
              data-simulate-field={f.id}
              onClick={() => updateStudy({ displayField: f.id }, Boolean(outcome?.ok && !outcome.scalarMapsByField))}
            >
              {t(`simulate.field.${f.id}`)}
            </Button>
          ))}
        </div>

        {outcome && !outcome.ok && (
          <StatusBanner tone="danger" className="mt-2">
            {outcome.errorKey ? t(outcome.errorKey) : outcome.message}
          </StatusBanner>
        )}

        {!outcome && invalidatedReason && (
          <StatusBanner tone="warn" className="mt-2" data-simulate-invalidated-notice={invalidatedReason}>
            <div className="flex flex-col items-start gap-1.5">
              <span className="leading-snug">
                {t(
                  invalidatedReason === 'load'
                    ? 'simulate.freshness.loadInvalidated'
                    : invalidatedReason === 'boundary'
                      ? 'simulate.freshness.boundaryInvalidated'
                      : invalidatedReason === 'mesh'
                        ? 'simulate.freshness.meshInvalidated'
                        : 'simulate.freshness.materialInvalidated',
                )}
              </span>
              {canSolve && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-auto whitespace-normal py-1 text-left leading-tight"
                  onClick={() => {
                    setInvalidatedReason(null);
                    onSolve(study);
                  }}
                >
                  {t('simulate.freshness.rerunFeaBtn')}
                </Button>
              )}
            </div>
          </StatusBanner>
        )}

        {outcome?.ok && feaFreshness?.status === 'stale' && (
          <StatusBanner tone="warn" className="mt-2" data-simulate-freshness-stale="true" data-simulate-stale-inputs={feaFreshness.staleInputs.join(',')}>
            <div className="flex flex-col items-start gap-1.5">
              <span>{feaFreshness.bannerText}</span>
              {canSolve && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setInvalidatedReason(null);
                    onSolve(study);
                  }}
                >
                  {t('simulate.freshness.rerunFeaBtn')}
                </Button>
              )}
            </div>
          </StatusBanner>
        )}

        {outcome?.ok && !canSolve && (
          <StatusBanner tone="warn" className="mt-2" data-simulate-stale-warning="true">
            {t('simulate.warn.staleBoundary')}
          </StatusBanner>
        )}

        {feaStatus.validResult && outcome?.ok && (
          <div style={{ marginTop: 8 }} data-simulate-results="true">
            {!outcome.fea.converged && (
              <StatusBanner tone="warn" className="mb-1.5" data-simulate-unconverged="true">
                PCG solver reached max iterations — try a finer Mesh Grid or assign larger planar faces for Fixed Support and Force Load.
              </StatusBanner>
            )}
            {outcome.largeDeformationWarning && (
              <StatusBanner tone="warn" className="mb-1.5" data-simulate-large-deformation-warning="true">
                {t('simulate.warn.largeDeformation', {
                  dispMm: outcome.fea.maxDisplacementMM >= 1000
                    ? outcome.fea.maxDisplacementMM.toExponential(1)
                    : outcome.fea.maxDisplacementMM.toFixed(2),
                  pct: (outcome.largeDeformationRatio * 100).toFixed(1),
                })}
              </StatusBanner>
            )}
            <WorkspaceKpiGrid
              workspace="simulate"
              metrics={[
                {
                  id: 'von-mises',
                  label: t('simulate.kpi.vonMises'),
                  value: `${formatMapLegendValue(outcome.fea.maxVonMisesMPa, 'MPa')} MPa`,
                  sub: t('simulate.kpi.yieldSub', { mpa: outcome.material.yieldStrengthMPa }),
                  tone: outcome.fea.converged && outcome.fea.maxVonMisesMPa <= outcome.material.yieldStrengthMPa ? 'neutral' : 'error',
                },
                {
                  id: 'safety-factor',
                  label: t('simulate.kpi.safety'),
                  value: formatFeaSafetyFactor(outcome.fea.minSafetyFactor),
                  sub: t('simulate.kpi.targetSub', { sf: outcome.targetSafetyFactor.toFixed(1) }),
                  badge: !outcome.fea.converged
                    ? t('simulate.badge.warn')
                    : outcome.passesTargetSf
                      ? t('simulate.badge.pass')
                      : t('simulate.badge.low'),
                  tone: outcome.fea.converged && outcome.passesTargetSf ? 'ok' : 'error',
                },
                {
                  id: 'displacement',
                  label: t('simulate.kpi.disp'),
                  ...(() => {
                    const disp = formatDisplacementReadoutMm(outcome.fea.maxDisplacementMM);
                    return {
                      value: disp.mm,
                      sub: disp.um ? `${disp.um} · ${outcome.solveTimeMs} ms` : `${outcome.solveTimeMs} ms`,
                    };
                  })(),
                  tone: 'neutral',
                },
              ]}
            />
            <details className="mt-1.5 rounded-md border border-border/60 bg-background/40 px-2 py-1.5" data-simulate-solver-details="true">
              <summary className="cursor-pointer select-none text-[11px] font-medium text-muted-foreground hover:text-foreground">
                {t('simulate.solverDetailsTitle')}
              </summary>
              <div className="mt-1.5 flex flex-col gap-0.5">
                <PropertyRow
                  label={t('simulate.row.meshPcg')}
                  value={`${outcome.elementCount} H8 · ${outcome.fea.dofCount.toLocaleString()} DOF · ${outcome.fea.iterations} it (${outcome.solveTimeMs} ms)`}
                />
                <PropertyRow
                  label={t('simulate.row.equilibrium')}
                  value={`${outcome.fea.converged ? t('simulate.solver.converged') : t('simulate.solver.maxIter')} · |ΣF| ${outcome.reactionBalanceErrN} N · ${t('simulate.solver.fixLoadCount', { fix: outcome.constrainedDofCount ?? outcome.fixedNodeCount * 3, load: outcome.loadedNodeCount })}`}
                />
              </div>
            </details>
            {convergenceReport && (
              <PanelCard className="mt-1.5 flex flex-col gap-1" data-simulate-convergence-card="true">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
                  {t('simulate.convergence.title')}
                </span>
                <PropertyRow
                  label={t('simulate.convergence.stressDelta', {
                    prev: convergenceReport.previousTier,
                    curr: convergenceReport.currentTier,
                  })}
                  tone={convergenceReport.converged ? 'ok' : 'danger'}
                  value={`${(convergenceReport.stressDeltaRatio * 100).toFixed(1)}%`}
                />
                <PropertyRow
                  label={t('simulate.convergence.dispDelta', {
                    prev: convergenceReport.previousTier,
                    curr: convergenceReport.currentTier,
                  })}
                  value={`${(convergenceReport.displacementDeltaRatio * 100).toFixed(1)}%`}
                />
                <PropertyRow
                  label={t('simulate.convergence.meshQuality')}
                  value={`${convergenceReport.elementCount} elem · AR ${convergenceReport.minAspectRatio.toFixed(2)}`}
                />
                <StatusBanner tone={convergenceReport.converged ? 'ok' : 'warn'}>
                  {convergenceReport.converged
                    ? t('simulate.convergence.converged', { pct: (convergenceReport.thresholdRatio * 100).toFixed(0) })
                    : t('simulate.convergence.notConverged', { pct: (convergenceReport.thresholdRatio * 100).toFixed(0) })}
                </StatusBanner>
                {convergenceReport.possibleSingularity && (
                  <StatusBanner tone="warn" data-simulate-singularity-warning="true">
                    {t('simulate.convergence.singularityWarning', {
                      x: convergenceReport.maxStressLocation[0].toFixed(1),
                      y: convergenceReport.maxStressLocation[1].toFixed(1),
                      z: convergenceReport.maxStressLocation[2].toFixed(1),
                    })}
                  </StatusBanner>
                )}
              </PanelCard>
            )}
            {stressExtrema && (
              <PanelCard className="mt-1.5 flex flex-col gap-1" data-simulate-probe-card="true">
                <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
                  {t('simulate.probe.title')}
                </span>
                <span className="text-[10.5px] leading-snug text-muted-foreground" data-simulate-probe-nodal-note="true">
                  {t('simulate.probe.nodalNote')}
                </span>
                <PropertyRow
                  label={t('simulate.probe.maxStress')}
                  value={`${stressExtrema.max.vonMisesMpa.toFixed(2)} MPa (${stressExtrema.max.position[0].toFixed(1)}, ${stressExtrema.max.position[1].toFixed(1)}, ${stressExtrema.max.position[2].toFixed(1)})`}
                />
                <PropertyRow
                  label={t('simulate.probe.minStress')}
                  value={`${stressExtrema.min.vonMisesMpa.toFixed(2)} MPa`}
                />
                {probedNode && (() => {
                  const pDisp = formatDisplacementReadoutMm(
                    Math.hypot(probedNode.displacement[0], probedNode.displacement[1], probedNode.displacement[2]),
                  );
                  return (
                    <PropertyRow
                      label={t('simulate.probe.nodeLabel', { id: probedNode.nodeId })}
                      value={`${probedNode.vonMisesMpa.toFixed(2)} MPa · ${pDisp.mm}${pDisp.um ? ` (${pDisp.um})` : ''} · ${t('simulate.probe.sfUnit')} ${formatFeaSafetyFactor(probedNode.safetyFactor)}`}
                    />
                  );
                })()}
                <span className="text-[10px] text-muted-foreground" data-simulate-probe-click-hint="true">
                  {t('simulate.probe.clickViewportHint')}
                </span>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] text-muted-foreground">{t('simulate.probe.deformScale')}</span>
                  <Input
                    type="number"
                    aria-label={t('simulate.probe.deformScale')}
                    min={0}
                    step={1}
                    className="h-7 w-24 text-xs"
                    value={deformScaleText}
                    onChange={e => setDeformScaleText(e.target.value)}
                    onKeyDown={e => e.stopPropagation()}
                  />
                </div>
                {deformedPeakOutcome?.ok && (
                  <PropertyRow
                    label={t('simulate.probe.deformedMaxPos')}
                    value={`(${deformedPeakOutcome.position[0].toFixed(2)}, ${deformedPeakOutcome.position[1].toFixed(2)}, ${deformedPeakOutcome.position[2].toFixed(2)})`}
                  />
                )}
                {deformedPeakOutcome && !deformedPeakOutcome.ok && (
                  <StatusBanner tone="danger" data-simulate-deform-error="true">
                    {t(deformedPeakOutcome.errorKey)}
                  </StatusBanner>
                )}
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <Input
                    type="number"
                    aria-label={`${t('simulate.probe.legendRangeUnit', { unit: activeFieldUnit })} min`}
                    placeholder={formatMapLegendValue(activeFieldBounds[0], activeFieldUnit)}
                    className={`h-7 text-xs ${legendRangeValidation && !legendRangeValidation.valid ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                    value={legendMinText}
                    onChange={e => setLegendMinText(e.target.value)}
                    onKeyDown={e => e.stopPropagation()}
                  />
                  <Input
                    type="number"
                    aria-label={`${t('simulate.probe.legendRangeUnit', { unit: activeFieldUnit })} max`}
                    placeholder={formatMapLegendValue(activeFieldBounds[1], activeFieldUnit)}
                    className={`h-7 text-xs ${legendRangeValidation && !legendRangeValidation.valid ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                    value={legendMaxText}
                    onChange={e => setLegendMaxText(e.target.value)}
                    onKeyDown={e => e.stopPropagation()}
                  />
                </div>
                {legendRangeValidation && !legendRangeValidation.valid ? (
                  <StatusBanner tone="danger" data-simulate-legend-error="true">
                    {t(legendRangeValidation.errorKey)}
                  </StatusBanner>
                ) : legendRangeValidation?.valid ? (
                  <PropertyRow
                    label={t('simulate.probe.legendRangeUnit', { unit: activeFieldUnit })}
                    value={`${formatMapLegendValue(legendRangeValidation.range.min, activeFieldUnit)} – ${formatMapLegendValue(legendRangeValidation.range.max, activeFieldUnit)} ${activeFieldUnit}`}
                  />
                ) : null}
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setProbeCoords(stressExtrema.max.position);
                      onProbePointChange?.(stressExtrema.max.position);
                    }}
                  >
                    {t('simulate.probe.maxStress')}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setProbeCoords(stressExtrema.min.position);
                      onProbePointChange?.(stressExtrema.min.position);
                    }}
                  >
                    {t('simulate.probe.minStress')}
                  </Button>
                </div>
              </PanelCard>
            )}
            <WorkspaceReportExportBar
              workspace="simulate"
              jsonFilename="barocss-simulate-fea-report.json"
              csvFilename="barocss-simulate-fea-report.csv"
              buildJson={() => ({
                workspace: 'simulate',
                mode: 'fea',
                material: study.material,
                yieldStrengthMPa: outcome.material.yieldStrengthMPa,
                targetSafetyFactor: outcome.targetSafetyFactor,
                passesTargetSf: outcome.passesTargetSf,
                maxVonMisesMPa: outcome.fea.maxVonMisesMPa,
                minSafetyFactor: outcome.fea.minSafetyFactor,
                maxDisplacementMM: outcome.fea.maxDisplacementMM,
                elementCount: outcome.elementCount,
                dofCount: outcome.fea.dofCount,
                iterations: outcome.fea.iterations,
                converged: outcome.fea.converged,
                solveTimeMs: outcome.solveTimeMs,
                reactionBalanceErrN: outcome.reactionBalanceErrN,
              })}
              buildCsv={() => formatWorkspaceReportCsv([
                {
                  metric: 'Max Von Mises Stress',
                  value: outcome.fea.maxVonMisesMPa.toFixed(4),
                  unit: 'MPa',
                  status: outcome.fea.maxVonMisesMPa <= outcome.material.yieldStrengthMPa ? 'OK' : 'EXCEEDS_YIELD',
                },
                {
                  metric: 'Min Safety Factor',
                  value: outcome.fea.minSafetyFactor.toFixed(4),
                  unit: 'x',
                  status: outcome.passesTargetSf ? 'PASS' : 'FAIL',
                },
                {
                  metric: 'Max Displacement',
                  value: outcome.fea.maxDisplacementMM.toFixed(6),
                  unit: 'mm',
                  status: 'INFO',
                },
                {
                  metric: 'Solver Convergence',
                  value: outcome.fea.iterations,
                  unit: 'iterations',
                  status: outcome.fea.converged ? 'CONVERGED' : 'MAX_ITER',
                },
              ])}
            />
          </div>
        )}
        <details
          className="mt-2 rounded-md border border-border/60 bg-background/40 px-2 py-1.5"
          data-simulate-advanced-disclosure="true"
          open={advancedStudy !== 'static' ? true : undefined}
        >
          <summary className="cursor-pointer select-none text-[12px] font-medium text-muted-foreground hover:text-foreground">
            {t('simulate.advancedSolverTitle')}
          </summary>
          <SimulateAdvancedSolverSection
            bodies={bodies}
            material={study.material}
            activeStudy={advancedStudy}
            onActiveStudy={setAdvancedStudy}
            selectedFixedFaceIds={study.fixedFaces.map(f => f.face)}
            meshDivisions={study.meshDivisions}
            staticOverlayActive={Boolean(feaStatus.validResult && overlayEnabled)}
            docGeneration={docGeneration}
            loadSignature={`${study.gravity ? 'g1' : 'g0'}|${study.loads.map(l => `${l.target.face}:${l.direction}:${l.magnitudeN}`).sort().join(',')}`}
          />
        </details>
      </div>
      {twinVisibility.showOptInCard && (
        <PanelCard className="mt-2 flex flex-col gap-1.5" data-simulate-twin-optin="true">
          <div className="text-[11px] font-semibold text-foreground">{t('simulate.twinOptInTitle')}</div>
          <div className="text-[11px] leading-snug text-muted-foreground">{t('simulate.twinOptInHint')}</div>
          <div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-simulate-open-twin="true"
              onClick={() => {
                setTwinOptIn(true);
                onMode('twin');
              }}
            >
              {t('simulate.twinOptInOpen')}
            </Button>
          </div>
        </PanelCard>
      )}
      </>}
    </aside>
  );
}
