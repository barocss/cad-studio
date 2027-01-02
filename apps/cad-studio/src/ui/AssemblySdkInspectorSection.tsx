/**
 * Parametric Assembly Solver, Exact Interference, `#30863` BOM Rollup (`indented | flat | per-parent`),
 * Exploded Transform Telemetry, and STEP AP242 Export section backed by `@barocss/cad/assembly`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssemblyBomMode, Matrix4 } from '@barocss/cad/assembly';
import type { Selection } from '@barocss/cad-model/app';
import { getBlob, type BlobArray, type StudioDoc } from '@barocss/cad-model/doc';
import { clearanceBlobRefs } from '../viewport/clearanceBlobs';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { FkResult } from '@barocss/cad-model/robot';
import type { ExplodeValueStore } from '../app/controllers/useStudioRobotMotion';
import { createValueStore, useStoreValue } from '../state/valueStore';
import {
  buildDisambiguatedInstanceNameMap,
  humanizeRawAssemblyEntityId,
} from '../assembly/instanceDisplayLabels';
import { computeSafeExplodeOffsets, type ExplodePlacedInstance } from '../viewport/assemblyExplode';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  buildAndSolveStudioSdkAssembly,
  buildStudioInstanceWorldMatrices,
  classifyAssemblyPairUi,
  deriveStudioSdkAssemblyFastView,
  EMPTY_SDK_CLEARANCE,
  EMPTY_SDK_INTERFERENCE,
  evaluateStudioSdkAssemblyClash,
  evaluateStudioSdkAssemblyFast,
  exportStudioSdkAssemblyStep,
  inferMeshingGearIntentionalPairs,
  SDK_ASSEMBLY_BOM_MODES,
  type StudioSdkAssemblyClashEvaluation,
} from '../assembly/sdkAssemblyBridge';
import * as sdkAssemblyBridgeModule from '../assembly/sdkAssemblyBridge';
import {
  ensureSolvedAssemblySnapshot,
  registerSolvedAssemblyBridgeModule,
  useSolvedAssemblySnapshot,
} from '../assembly/useSolvedAssemblyState';
import type { SdkClashWorkerReply, SdkClashWorkerRequest } from '../assembly/sdkClash.worker';
import { downloadBytes } from './files';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { resolveBomMaterialLabel } from './BomPanel';
import {
  evaluateResultFreshnessUi,
  stampStudioInterferenceResult,
  type FreshnessStampedResult,
} from '../app/resultFreshnessUi';
import { filterDistinctActiveInterferencePairs, summarizeDistinctInterferencePairs } from '../assembly/interferencePairs';
import { evaluateSampleHomePose } from '../assembly/interferenceTriage';
import { intersectBoxes3D, type InterferenceBox3D } from '../assembly/liveJointInterference';
import { resolveMechanismSolverDisplay } from '../robotics/solverStatusDisplay';
import { CONTROL, FIELD } from './panelStyles';

export interface AssemblySdkInspectorSectionProps {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly name: string;
  readonly defaultMaterialId?: string;
  readonly hideBomTable?: boolean;
  readonly explodeStore?: ExplodeValueStore;
  readonly manualExplodeOffsets?: ReadonlyMap<string, Vec3> | null;
  readonly jointFk?: FkResult | null;
  /** Single-source minimum clearance gap (mm) from active `clearanceDisplay` so Solver · BOM matches Clearance panel (#1733). */
  readonly clearanceDisplayMinGapMm?: number;
  readonly onSelectBodies?: (selection: Selection) => void;
  readonly onSelectInstance?: (instanceId: string) => void;
  /** Highlights 3D interference overlap boxes in vivid red across WebGPU and CPU renderers (#1625). */
  readonly onHighlightInterference?: (boxes: readonly InterferenceBox3D[] | null) => void;
}

const FALLBACK_EXPLODE_STORE = createValueStore(0);

function extractWorldBoundsForBody(body: unknown): { readonly min: Vec3; readonly max: Vec3 } | null {
  const bb = (body as { readonly bounds?: { readonly min: readonly number[]; readonly max: readonly number[] } } | undefined)?.bounds;
  if (
    bb
    && bb.min.length >= 3
    && bb.max.length >= 3
    && [bb.min[0], bb.min[1], bb.min[2], bb.max[0], bb.max[1], bb.max[2]].every(Number.isFinite)
  ) {
    return {
      min: [bb.min[0]!, bb.min[1]!, bb.min[2]!],
      max: [bb.max[0]!, bb.max[1]!, bb.max[2]!],
    };
  }
  const pos = (body as { readonly mesh?: { readonly positions?: ArrayLike<number> } } | undefined)?.mesh?.positions;
  if (!pos || pos.length < 3) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i]!, y = pos[i + 1]!, z = pos[i + 2]!;
    if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
  }
  return Number.isFinite(minX)
    ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }
    : null;
}

/**
 * Computes the true world-space maximum explode displacement (mm) matching the 3D viewport's
 * `computeSafeExplodeOffsets` radial/axial separation & manual per-part offsets (#2061, #2062).
 */
export function computeActualExplodeMaxDisplacementMm(
  bodies: readonly BodyResult[],
  resolvedBodies: readonly { readonly id: string; readonly bounds?: unknown; readonly mesh?: unknown }[],
  partMappings: ReadonlyMap<string, { readonly instanceId?: string; readonly bodyIndex?: number }>,
  explodeFactor: number,
  fallbackDisplacements: Readonly<Record<string, readonly [number, number, number]>>,
  manualOffsets?: ReadonlyMap<string, Vec3> | null,
): number {
  if (!(explodeFactor > 0)) return 0;
  const rootPartBodies: BodyResult[] = [];
  const byInstance = new Map<string, BodyResult[]>();
  for (const rb of resolvedBodies) {
    const box = extractWorldBoundsForBody(rb);
    if (!box) continue;
    const syntheticBody = {
      key: rb.id,
      mesh: { bounds: box },
    } as unknown as BodyResult;
    const mapped = partMappings.get(rb.id);
    if (mapped?.instanceId) {
      let list = byInstance.get(mapped.instanceId);
      if (!list) {
        list = [];
        byInstance.set(mapped.instanceId, list);
      }
      list.push(syntheticBody);
    } else {
      rootPartBodies.push(syntheticBody);
    }
  }
  const effectiveRoots = rootPartBodies.length > 0 ? rootPartBodies : bodies;
  const placedInstances: ExplodePlacedInstance[] = [...byInstance.entries()].map(([id, instBodies]) => ({
    id,
    bodies: instBodies,
  }));
  if (placedInstances.length > 0) {
    const offsets = computeSafeExplodeOffsets(effectiveRoots, placedInstances, explodeFactor, manualOffsets);
    let maxMag = 0;
    for (const d of offsets.values()) {
      const mag = Math.hypot(d[0], d[1], d[2]);
      if (mag > maxMag) maxMag = mag;
    }
    if (maxMag > 0) return maxMag;
  }
  return Object.values(fallbackDisplacements).reduce((acc, d) => {
    const mag = Math.hypot(d[0], d[1], d[2]);
    return mag > acc ? mag : acc;
  }, 0);
}

/**
 * Module-level cache of the latest worker-computed clash/clearance result keyed by
 * `(doc, workerWorldMatrices, inferPressFit)` so switching panels (Library -> Interference,
 * Measure -> Esc) preserves `minClearanceMm` and interference results immediately (#1408, #1412).
 */
let lastCachedSdkClash: {
  readonly docRef: StudioDoc | null;
  readonly matricesRef: Readonly<Record<string, Matrix4>> | null;
  readonly inferPressFit: boolean;
  readonly result: StudioSdkAssemblyClashEvaluation | null;
  readonly stampedResult: FreshnessStampedResult | null;
} = { docRef: null, matricesRef: null, inferPressFit: true, result: null, stampedResult: null };

export function AssemblySdkInspectorSection({
  doc,
  bodies,
  name,
  defaultMaterialId,
  hideBomTable = false,
  explodeStore,
  manualExplodeOffsets = null,
  jointFk = null,
  clearanceDisplayMinGapMm,
  onSelectBodies,
  onSelectInstance,
  onHighlightInterference,
}: AssemblySdkInspectorSectionProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [bomMode, setBomMode] = useState<AssemblyBomMode>('flat');
  const [localExplodePct, setLocalExplodePct] = useState<number>(0);
  const storeExplodeFactor = useStoreValue(explodeStore ?? FALLBACK_EXPLODE_STORE, Boolean(explodeStore));
  const explodePct = explodeStore ? Math.round(Math.max(0, Math.min(1, storeExplodeFactor)) * 100) : localExplodePct;
  const explodeDragBaseRef = useRef<number | null>(null);
  const explodeIdleCommitTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const flushExplodeUndo = () => {
    if (explodeIdleCommitTimerRef.current !== null) {
      globalThis.clearTimeout(explodeIdleCommitTimerRef.current);
      explodeIdleCommitTimerRef.current = null;
    }
    if (explodeDragBaseRef.current !== null) {
      const base = explodeDragBaseRef.current;
      explodeDragBaseRef.current = null;
      explodeStore?.recordUndo?.(base);
    }
  };
  useEffect(() => () => {
    if (explodeIdleCommitTimerRef.current !== null) {
      globalThis.clearTimeout(explodeIdleCommitTimerRef.current);
    }
  }, []);
  const setExplodePct = (nextPct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
    if (explodeStore) {
      if (explodeDragBaseRef.current === null) {
        explodeDragBaseRef.current = explodeStore.get();
      }
      explodeStore.set(clamped / 100);
      if (explodeIdleCommitTimerRef.current !== null) {
        globalThis.clearTimeout(explodeIdleCommitTimerRef.current);
      }
      explodeIdleCommitTimerRef.current = globalThis.setTimeout(flushExplodeUndo, 280);
    } else {
      setLocalExplodePct(clamped);
    }
  };
  const knownPartNamesRef = useRef<Map<string, string>>(new Map());
  const [inferPressFit, setInferPressFit] = useState<boolean>(true);
  const [selectedClashKey, setSelectedClashKey] = useState<string | null>(null);

  registerSolvedAssemblyBridgeModule(sdkAssemblyBridgeModule);
  const subscribedSnapshot = useSolvedAssemblySnapshot(true);

  // Share the single canonical `SolvedAssemblyState` snapshot across Viewport, JOINTS, BOM, and Interference (#741).
  const sharedSnapshot = useMemo(() => {
    const normalizedName = name || 'Studio Assembly';
    if (
      subscribedSnapshot
      && subscribedSnapshot.doc === doc
      && subscribedSnapshot.bodies === bodies
      && subscribedSnapshot.assemblyName === normalizedName
      && subscribedSnapshot.jointFk === jointFk
      && subscribedSnapshot.defaultMaterialId === defaultMaterialId
    ) {
      return subscribedSnapshot;
    }
    return ensureSolvedAssemblySnapshot(
      { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssemblyFast },
      doc,
      bodies,
      normalizedName,
      jointFk,
      defaultMaterialId,
    );
  }, [subscribedSnapshot, doc, bodies, name, jointFk, defaultMaterialId]);

  const baseInstanceWorldMatrices = sharedSnapshot.instanceWorldMatrices;
  const baseFastReport = sharedSnapshot.evaluation;

  // Always evaluate pairwise clash/clearance at Studio's authoritative viewport world matrices (placementOf(inst) + jointFk, #882).
  const workerWorldMatrices = baseInstanceWorldMatrices;

  // Derive non-flat BOM or exploded views directly from the already-solved `baseFastReport` without re-solving (#741, #1088).
  const fastReport = useMemo(
    () => (baseFastReport
      ? deriveStudioSdkAssemblyFastView(baseFastReport, {
          bomMode,
          explodeScale: explodePct / 100,
        })
      : null),
    [baseFastReport, bomMode, explodePct],
  );

  // Synchronous fallback only for headless Node SSR tests where Web Workers do not exist and parts <= 12.
  const ssrFallbackClash = useMemo<StudioSdkAssemblyClashEvaluation | null>(() => {
    if (typeof Worker !== 'undefined' || !baseFastReport || baseFastReport.bom.totalPartCount > 12) {
      return null;
    }
    const locked = buildAndSolveStudioSdkAssembly(doc, bodies, name || 'Studio Assembly', {
      instanceWorldMatrices: baseInstanceWorldMatrices,
      lockToWorldMatrices: true,
      ...(defaultMaterialId ? { defaultMaterialId } : {}),
    });
    const intentional = inferPressFit ? inferMeshingGearIntentionalPairs(doc) : undefined;
    return evaluateStudioSdkAssemblyClash(locked?.solved ?? baseFastReport.solved, {
      computeExactVolume: true,
      ...(intentional?.length ? { intentional } : {}),
      ...(inferPressFit ? { inferPressFitMaxDepthMm: 0.05 } : {}),
    });
  }, [baseFastReport, doc, bodies, name, baseInstanceWorldMatrices, inferPressFit, defaultMaterialId]);

  const [asyncClash, setAsyncClash] = useState<{
    readonly docRef: StudioDoc | null;
    readonly matricesRef: Readonly<Record<string, Matrix4>> | null;
    readonly inferPressFit: boolean;
    readonly result: StudioSdkAssemblyClashEvaluation | null;
    readonly stampedResult: FreshnessStampedResult | null;
    readonly error?: string | null;
  }>(() => (
    lastCachedSdkClash.docRef === doc
    && lastCachedSdkClash.matricesRef === workerWorldMatrices
    && lastCachedSdkClash.inferPressFit === inferPressFit
    && lastCachedSdkClash.result
      ? lastCachedSdkClash
      : { docRef: null, matricesRef: null, inferPressFit: true, result: null, stampedResult: null, error: null }
  ));
  const [clashRetrySeq, setClashRetrySeq] = useState(0);

  useEffect(() => {
    if (typeof Worker === 'undefined' || !baseFastReport) return;
    if (
      clashRetrySeq === 0
      && lastCachedSdkClash.docRef === doc
      && lastCachedSdkClash.matricesRef === workerWorldMatrices
      && lastCachedSdkClash.inferPressFit === inferPressFit
      && lastCachedSdkClash.result
    ) {
      setAsyncClash(lastCachedSdkClash);
      return;
    }
    let cancelled = false;
    const worker = new Worker(
      new URL('../workers/analysis.worker.ts', import.meta.url),
      { type: 'module', name: 'sdkClash' },
    );
    const reqId = 1;
    const stampFor = (res: StudioSdkAssemblyClashEvaluation) =>
      stampStudioInterferenceResult(doc, res.interference, workerWorldMatrices);
    const commitClash = (res: StudioSdkAssemblyClashEvaluation) => {
      const next = {
        docRef: doc,
        matricesRef: workerWorldMatrices,
        inferPressFit,
        result: res,
        stampedResult: stampFor(res),
        error: null,
      };
      lastCachedSdkClash = next;
      setAsyncClash(next);
    };
    const commitClashError = (message: string) => {
      setAsyncClash({
        docRef: doc,
        matricesRef: workerWorldMatrices,
        inferPressFit,
        result: null,
        stampedResult: null,
        error: message,
      });
    };
    const watchdog = globalThis.setTimeout(() => {
      if (cancelled) return;
      cancelled = true;
      commitClashError('Interference worker timed out');
      worker.terminate();
    }, 15000);
    worker.onmessage = (event: MessageEvent<SdkClashWorkerReply>) => {
      if (cancelled || event.data.id !== reqId) return;
      globalThis.clearTimeout(watchdog);
      if ('error' in event.data) {
        commitClashError(event.data.error || 'Interference worker error');
      } else {
        commitClash({ interference: event.data.interference, clearance: event.data.clearance });
      }
      worker.terminate();
    };
    worker.onerror = (event) => {
      if (cancelled) return;
      globalThis.clearTimeout(watchdog);
      commitClashError(event.message || 'Interference worker failed');
      worker.terminate();
    };
    let blobs: [string, BlobArray][] | undefined;
    try {
      const refs = [...clearanceBlobRefs(doc)];
      if (refs.length > 0) {
        blobs = refs
          .map(hash => {
            const data = getBlob(hash);
            return data ? ([hash, data] as [string, BlobArray]) : null;
          })
          .filter((entry): entry is [string, BlobArray] => entry !== null);
      }
    } catch {
      blobs = undefined;
    }
    const payload: SdkClashWorkerRequest = {
      id: reqId,
      doc,
      assemblyName: name || 'Studio Assembly',
      computeExactVolume: baseFastReport.bom.totalPartCount <= 24,
      instanceWorldMatrices: workerWorldMatrices,
      ...(blobs && blobs.length > 0 ? { blobs } : {}),
      ...(inferPressFit ? { inferPressFitMaxDepthMm: 0.05 } : {}),
    };
    worker.postMessage(payload);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(watchdog);
      worker.terminate();
    };
  }, [doc, workerWorldMatrices, inferPressFit, baseFastReport, clashRetrySeq]);

  const sdkClashFreshness = !ssrFallbackClash && asyncClash.stampedResult
    ? evaluateResultFreshnessUi(
        asyncClash.stampedResult,
        doc,
        'freshness.interferenceStaleBanner',
        locale,
        workerWorldMatrices,
      )
    : null;

  const hasComputedClash =
    Boolean(ssrFallbackClash)
    || (
      asyncClash.docRef === doc
      && asyncClash.matricesRef === workerWorldMatrices
      && asyncClash.inferPressFit === inferPressFit
      && asyncClash.result !== null
    );
  const clashErrorForCurrent =
    !ssrFallbackClash
    && asyncClash.docRef === doc
    && asyncClash.matricesRef === workerWorldMatrices
    && asyncClash.inferPressFit === inferPressFit
      ? (asyncClash.error ?? null)
      : null;

  const activeClash: StudioSdkAssemblyClashEvaluation =
    ssrFallbackClash
    ?? (hasComputedClash && asyncClash.result
      ? asyncClash.result
      : { interference: EMPTY_SDK_INTERFERENCE, clearance: EMPTY_SDK_CLEARANCE });

  const report = useMemo(
    () => (fastReport ? { ...fastReport, ...activeClash } : null),
    [fastReport, activeClash],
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

  // #1029 / #1625: Highlight both overlapping parts and push exact 3D red overlap box to WebGPU & CPU renderers.
  const computePairOverlapBox = (idA: string, idB: string): InterferenceBox3D | null => {
    if (!report) return null;
    const bodyA = report.solved.resolvedBodies.find(b => b.id === idA);
    const bodyB = report.solved.resolvedBodies.find(b => b.id === idB);
    const toBox = (b: typeof bodyA): InterferenceBox3D | null => {
      const bb = (b as unknown as { bounds?: { min: [number, number, number]; max: [number, number, number] } } | undefined)?.bounds;
      if (bb && [...bb.min, ...bb.max].every(Number.isFinite)) return { min: bb.min, max: bb.max };
      const pos = (b as unknown as { mesh?: { positions?: ArrayLike<number> } } | undefined)?.mesh?.positions;
      if (!pos || pos.length < 3) return null;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i + 2 < pos.length; i += 3) {
        const x = pos[i]!, y = pos[i + 1]!, z = pos[i + 2]!;
        if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
      }
      return Number.isFinite(minX) ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] } : null;
    };
    const boxA = toBox(bodyA);
    const boxB = toBox(bodyB);
    if (!boxA || !boxB) return null;
    const overlap = intersectBoxes3D(boxA, boxB, 1e-4);
    if (overlap) return overlap.box;
    return {
      min: [Math.min(boxA.min[0], boxB.min[0]), Math.min(boxA.min[1], boxB.min[1]), Math.min(boxA.min[2], boxB.min[2])],
      max: [Math.max(boxA.max[0], boxB.max[0]), Math.max(boxA.max[1], boxB.max[1]), Math.max(boxA.max[2], boxB.max[2])],
    };
  };

  useEffect(() => () => { onHighlightInterference?.(null); }, [onHighlightInterference]);

  const handleSelectPair = (idA: string, idB: string) => {
    if (!report || idA === idB) return;
    const pairKey = `${idA}::${idB}`;
    if (selectedClashKey === pairKey) {
      setSelectedClashKey(null);
      onSelectBodies?.({ faces: [], edges: [], bodies: [] });
      onHighlightInterference?.(null);
      return;
    }
    setSelectedClashKey(pairKey);
    const mapA = report.partMappings.get(idA);
    const mapB = report.partMappings.get(idB);
    const indices = [mapA?.bodyIndex, mapB?.bodyIndex].filter((v): v is number => v !== undefined);
    if (indices.length > 0 && onSelectBodies) {
      onSelectBodies({ faces: [], edges: [], bodies: indices });
    }
    const overlapBox = computePairOverlapBox(idA, idB);
    onHighlightInterference?.(overlapBox ? [overlapBox] : null);
  };

  const handleClearClashHighlight = () => {
    setSelectedClashKey(null);
    onSelectBodies?.({ faces: [], edges: [], bodies: [] });
    onHighlightInterference?.(null);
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
  const fallbackPartWord = t('assemble.instance.unnamedPart');
  const disambiguatedInstNames = buildDisambiguatedInstanceNameMap(doc.instances, fallbackPartWord);
  const currentPartIds = new Set(report.solved.resolvedBodies.map(b => b.id));
  for (const rb of report.solved.resolvedBodies) {
    const mapped = report.partMappings.get(rb.id);
    const instLabel = mapped?.instanceId ? disambiguatedInstNames.get(mapped.instanceId) : undefined;
    const rawBodyName = rb.name?.trim();
    const humanizedBodyName = rawBodyName ? humanizeRawAssemblyEntityId(rawBodyName, fallbackPartWord) : '';
    const cleanLabel = instLabel || humanizedBodyName || humanizeRawAssemblyEntityId(rb.id, fallbackPartWord);
    knownPartNamesRef.current.set(rb.id, cleanLabel);
  }
  const partDisplayName = (partId: string): string => {
    const mapped = report.partMappings.get(partId);
    if (mapped?.instanceId && disambiguatedInstNames.has(mapped.instanceId)) {
      return disambiguatedInstNames.get(mapped.instanceId)!;
    }
    const body = report.solved.resolvedBodies.find(b => b.id === partId);
    if (body?.name?.trim()) return humanizeRawAssemblyEntityId(body.name.trim(), fallbackPartWord);
    const cached = knownPartNamesRef.current.get(partId);
    if (cached) return humanizeRawAssemblyEntityId(cached, fallbackPartWord);
    return humanizeRawAssemblyEntityId(partId, fallbackPartWord);
  };
  // Prune deleted-instance pairs from stale worker clash lists after Undo removes an instance (#2062).
  const activePairs = filterDistinctActiveInterferencePairs(interference.pairs).filter(
    pair => currentPartIds.has(pair.idA) && currentPartIds.has(pair.idB),
  );
  const pairSummary = summarizeDistinctInterferencePairs(activePairs);
  const selectedClashPair = selectedClashKey
    ? activePairs.find(pair => `${pair.idA}::${pair.idB}` === selectedClashKey) ?? null
    : null;
  const docDisplayName = (name ?? '').trim() || t('bom.untitledDoc');
  const isAssemblyDoc = (doc.instances?.length ?? 0) > 0;
  const maxDispMm = computeActualExplodeMaxDisplacementMm(
    bodies,
    report.solved.resolvedBodies,
    report.partMappings,
    explodePct / 100,
    exploded.displacements,
    manualExplodeOffsets,
  );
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
      const rawKind = pair.intentionalKind ?? 'press-fit';
      const kind = rawKind === 'press-fit' ? t('assemble.pair.kind.pressFit') : rawKind;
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
          variant={clashErrorForCurrent ? 'outline' : !hasComputedClash ? 'outline' : pairSummary.hasCollision ? 'destructive' : 'secondary'}
          data-sdk-interference-badge="true"
          data-sdk-clash-state={clashErrorForCurrent ? 'error' : !hasComputedClash ? 'pending' : 'ready'}
          data-sdk-clash-count={hasComputedClash ? pairSummary.collisionPairCount : undefined}
          data-sdk-intentional-count={hasComputedClash ? pairSummary.intentionalPairCount : undefined}
          data-sdk-clash-error={clashErrorForCurrent ? 'true' : undefined}
          className="font-mono text-[9.5px]"
        >
          {clashErrorForCurrent
            ? t('assemble.panel.clashRetry')
            : !hasComputedClash
              ? t('assemble.panel.clashNotRun')
              : pairSummary.hasCollision
                ? t(explodePct > 0 ? 'assemble.panel.collisionsAssembled' : 'assemble.panel.collisions', { count: pairSummary.collisionPairCount })
                : pairSummary.intentionalPairCount > 0
                  ? t('assemble.panel.pressFit', { count: pairSummary.intentionalPairCount })
                  : t('assemble.panel.zeroCollisions')}
        </Badge>
      </div>
      <div
        className="mb-1.5 flex items-center justify-between gap-1.5 rounded border border-border/50 bg-muted/20 px-2 py-1 text-[10px]"
        data-sdk-assembly-doc-context="true"
      >
        <span className="truncate font-medium text-foreground">
          {t('assemble.panel.docContext', { name: docDisplayName })}
        </span>
        <Badge variant="outline" className="shrink-0 font-mono text-[9px]">
          {isAssemblyDoc ? t('bom.docKind.assembly') : t('bom.docKind.part')}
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
            {clearanceDisplayMinGapMm !== undefined && Number.isFinite(clearanceDisplayMinGapMm)
              ? `${clearanceDisplayMinGapMm.toFixed(2)} mm`
              : hasComputedClash && Number.isFinite(clearance.minClearanceMm)
                ? `${clearance.minClearanceMm.toFixed(2)} mm`
                : '—'}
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

      {/* Exact B-Rep Interference & Contact Pairs (#29179, barocss/cad#4970) */}
      {clashErrorForCurrent && (
        <div
          role="status"
          data-sdk-clash-error-banner="true"
          className="mt-1.5 flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-300"
        >
          <span className="min-w-0 truncate">{t('assemble.panel.clashFailed')}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-5 shrink-0 px-1.5 text-[9.5px]"
            onClick={() => setClashRetrySeq(s => s + 1)}
          >
            {t('assemble.panel.clashRetry')}
          </Button>
        </div>
      )}
      {sdkClashFreshness?.status === 'stale' && (
        <div
          role="status"
          data-sdk-clash-freshness="stale"
          className="mt-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-300"
        >
          <span className="font-mono font-semibold">{sdkClashFreshness.badgeText}</span> — {sdkClashFreshness.bannerText}
        </div>
      )}
      {activePairs.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1" data-sdk-clash-list="true">
          <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.05em] text-muted-foreground">
            <span className="uppercase">{t('assemble.panel.pairClass')}</span>
            <span className="font-mono normal-case" data-sdk-clash-volume-total="true">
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
            const pairKey = `${pair.idA}::${pair.idB}`;
            const isActive = selectedClashKey === pairKey;
            return (
              <Button
                key={pairKey}
                type="button"
                size="xs"
                variant={isActive ? 'secondary' : 'outline'}
                aria-pressed={isActive}
                data-sdk-clash-pair={`${pair.idA}:${pair.idB}`}
                data-sdk-clash-active={isActive ? 'true' : undefined}
                data-sdk-pair-class={pair.classification}
                onClick={() => handleSelectPair(pair.idA, pair.idB)}
                className="flex h-auto w-full flex-col items-stretch gap-0.5 px-2 py-1 text-left font-mono text-[10px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="min-w-0 font-semibold text-foreground break-words">{partDisplayName(pair.idA)} ∩ {partDisplayName(pair.idB)}</span>
                  <Badge
                    variant={cls.tone === 'danger' ? 'destructive' : cls.tone === 'ok' ? 'secondary' : 'outline'}
                    className="shrink-0 font-mono text-[9px]"
                  >
                    {localizePairLabel(pair, cls.label)}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[9.5px] text-muted-foreground">
                  <span className="truncate">{t('assemble.panel.depthLabel', { depth: pair.interferenceDepthMm.toFixed(3) })}</span>
                  <span className="shrink-0 whitespace-nowrap">{pair.interferenceVolumeMm3.toFixed(2)} mm³</span>
                </div>
              </Button>
            );
          })}
          {selectedClashPair && (
            <div
              className="mt-1 rounded border border-destructive/40 bg-destructive/10 p-2 text-[10px]"
              role="status"
              data-sdk-clash-detail="true"
              data-sdk-clash-detail-pair={`${selectedClashPair.idA}:${selectedClashPair.idB}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-foreground">
                  {t('assemble.interference.selectedTitle', { a: partDisplayName(selectedClashPair.idA), b: partDisplayName(selectedClashPair.idB) })}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-sdk-clash-clear="true"
                  className="h-5 px-1.5 text-[9.5px]"
                  onClick={handleClearClashHighlight}
                >
                  {t('assemble.interference.clearHighlight')}
                </Button>
              </div>
              <div className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
                {t('assemble.panel.depthLabel', { depth: selectedClashPair.interferenceDepthMm.toFixed(3) })} · {selectedClashPair.interferenceVolumeMm3.toFixed(2)} mm³
              </div>
              <div className="mt-0.5 text-[9.5px] text-muted-foreground">
                {t('assemble.interference.keepListHint')}
              </div>
            </div>
          )}
        </div>
      )}

      {/* #30863 BOM Rollup Mode (omitted when unified BomPanel is already open above) */}
      {!hideBomTable && (
        <div className="mt-2 flex flex-col gap-1">
          <label className={FIELD}>
            <span>{t('assemble.panel.bomMode')}</span>
            <Select
              value={bomMode}
              onValueChange={val => setBomMode(val as AssemblyBomMode)}
            >
              <SelectTrigger
                className={CONTROL}
                aria-label={t('assemble.panel.bomMode')}
                data-sdk-bom-mode
              >
                <SelectValue>
                  {bomMode === 'indented'
                    ? t('assemble.bom.indented')
                    : bomMode === 'flat'
                      ? t('assemble.bom.flat')
                      : t('assemble.bom.perParent')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SDK_ASSEMBLY_BOM_MODES.map(opt => (
                  <SelectItem key={opt.id} value={opt.id}>
                    {opt.id === 'indented'
                      ? t('assemble.bom.indented')
                      : opt.id === 'flat'
                        ? t('assemble.bom.flat')
                        : t('assemble.bom.perParent')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="mt-1 w-full overflow-x-auto pb-1.5">
          <Table className="bom-table table-auto min-w-[320px] w-full" aria-label="Assembly SDK BOM table" data-sdk-bom-table="true">
            <TableHeader>
              <TableRow>
                <TableHead className="w-7 whitespace-nowrap">#</TableHead>
                <TableHead className="whitespace-nowrap">{t('assemble.panel.colPart')}</TableHead>
                <TableHead className="min-w-[6.75rem] whitespace-nowrap">{t('assemble.panel.colMaterial')}</TableHead>
                <TableHead className="w-10 whitespace-nowrap text-right">{t('assemble.panel.colQty')}</TableHead>
                <TableHead className="w-14 whitespace-nowrap text-right">{t('assemble.panel.colMass')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bom.rows.map(row => {
                const matLabel = resolveBomMaterialLabel(row.material, defaultMaterialId, locale);
                return (
                <TableRow
                  key={`${row.itemNumber}-${row.path}`}
                  className="cursor-pointer hover:bg-muted/30"
                  onClick={() => handleSelectPart(row.path)}
                >
                  <TableCell className="mono whitespace-nowrap text-[10px]">{row.itemNumber}</TableCell>
                  <TableCell
                    className="truncate text-[10.5px]"
                    title={`${row.name} (${row.partNumber})`}
                    style={row.level > 0 ? { paddingLeft: `${0.4 + row.level * 0.55}rem` } : undefined}
                  >
                    {row.name}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-[10px] text-muted-foreground" title={matLabel}>
                    {matLabel}
                  </TableCell>
                  <TableCell className="mono whitespace-nowrap text-right text-[10px]">
                    {bomMode === 'per-parent' ? row.perParentQuantity : row.quantity}
                  </TableCell>
                  <TableCell className="mono whitespace-nowrap text-right text-[10px]">
                    {(row.totalMassKg * 1000).toFixed(1)} g
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>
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
          step={5}
          aria-label={t('assemble.panel.explodeFactor')}
          data-sdk-explode-slider
          value={explodePct}
          onPointerDown={() => {
            if (explodeStore) explodeDragBaseRef.current = explodeStore.get();
          }}
          onPointerUp={flushExplodeUndo}
          onPointerCancel={flushExplodeUndo}
          onKeyUp={flushExplodeUndo}
          onBlur={flushExplodeUndo}
          onValueChange={setExplodePct}
          className="h-1 w-full"
        />
        <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5">
          <span
            className="min-w-0 font-mono text-[9.5px] text-muted-foreground"
            data-sdk-solve-status={report.solved.status}
            data-sdk-solver-display={solverDisplay.state}
          >
            {t('assemble.panel.solveLabel', { status: solveStatusLabel, dof: solverDisplay.dof })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="shrink-0 whitespace-nowrap"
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
