import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type {
  BarocadFlexPipeSpec,
  BarocadGearInstanceSpec,
  BarocadInstanceSpec,
  BarocadMateSpec,
  BarocadStudySpec,
} from '../barocadCompiler';
import {
  computeDynamicFlexPipeGeometry,
  getArticulatedMates,
  getMateInitialValue,
  getMateLimits,
} from '../barocadRuntimeWiring';
import {
  MATE_PLAYBACK_UI_SYNC_INTERVAL_MS,
  applyMateSafeEnvelopes,
  precomputeMateSafeEnvelopes,
  shouldSyncPlaybackUi,
} from '../kinematics/matePlaybackEnvelope';
import { computeStressIsStale, type BuildTranslateFn } from '../buildModeTypes';
import {
  assessLateralPushTipping,
  clampPushLoadKg,
  composePhysicsAndMateBodyTransforms,
  computePhysicsAssemblyMetrics,
  sampleGravityDropKinematics,
  sampleLateralPushKinematics,
  type BuildPhysicsMode,
} from './buildPhysicsSandbox';

export interface UseBuildMatesAndPhysicsOptions {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly activeStressSource?: string | null;
  readonly hasStressResult?: boolean;
  readonly onApplyBodyTransforms?: (transforms: Map<number, Float64Array> | null) => void;
  readonly onApplyFlexPipeBodies?: (overrides: Map<number, BodyResult> | null) => void;
  readonly onResetView: () => void;
  readonly t: BuildTranslateFn;
}

export function useBuildMatesAndPhysics({
  doc,
  bodies,
  activeStressSource = null,
  hasStressResult = false,
  onApplyBodyTransforms,
  onApplyFlexPipeBodies,
  onResetView,
  t,
}: UseBuildMatesAndPhysicsOptions) {
  const [compiledMates, setCompiledMates] = useState<readonly BarocadMateSpec[]>([]);
  const [compiledGears, setCompiledGears] = useState<readonly BarocadGearInstanceSpec[]>([]);
  const [compiledFlexPipes, setCompiledFlexPipes] = useState<readonly BarocadFlexPipeSpec[]>([]);
  const [compiledInstances, setCompiledInstances] = useState<readonly BarocadInstanceSpec[]>([]);
  const [mateValues, setMateValues] = useState<Readonly<Record<string, number>>>({});
  const [matePlaying, setMatePlaying] = useState(false);
  const [compiledStudies, setCompiledStudies] = useState<readonly BarocadStudySpec[]>([]);
  const [stressEvaluatedSource, setStressEvaluatedSource] = useState<string | null>(null);
  const [stressManualStale, setStressManualStale] = useState(false);
  const [activeLoadCaseId, setActiveLoadCaseId] = useState<string | null>(null);
  const [tryStatusNote, setTryStatusNote] = useState<string | null>(null);
  const [pushLoadKg, setPushLoadKg] = useState<number>(() => clampPushLoadKg(1.5));
  const [physicsMode, setPhysicsMode] = useState<BuildPhysicsMode>('idle');
  const [physicsTipped, setPhysicsTipped] = useState(false);
  const [physicsTransform, setPhysicsTransform] = useState<Float64Array | null>(null);

  const physicsRafRef = useRef<number | null>(null);
  const physicsRunIdRef = useRef(0);
  const latestPlaybackValuesRef = useRef<Record<string, number> | null>(null);
  const onApplyBodyTransformsRef = useRef(onApplyBodyTransforms);
  onApplyBodyTransformsRef.current = onApplyBodyTransforms;
  const onApplyFlexPipeBodiesRef = useRef(onApplyFlexPipeBodies);
  onApplyFlexPipeBodiesRef.current = onApplyFlexPipeBodies;

  const docRef = useRef(doc);
  docRef.current = doc;
  const bodiesRef = useRef(bodies);
  bodiesRef.current = bodies;
  const compiledMatesRef = useRef(compiledMates);
  compiledMatesRef.current = compiledMates;
  const compiledGearsRef = useRef(compiledGears);
  compiledGearsRef.current = compiledGears;
  const compiledFlexPipesRef = useRef(compiledFlexPipes);
  compiledFlexPipesRef.current = compiledFlexPipes;
  const physicsTransformRef = useRef(physicsTransform);
  physicsTransformRef.current = physicsTransform;

  const cancelPhysicsRaf = useCallback(() => {
    physicsRunIdRef.current += 1;
    if (physicsRafRef.current !== null) {
      window.cancelAnimationFrame(physicsRafRef.current);
      physicsRafRef.current = null;
    }
  }, []);

  const articulatedMates = useMemo(() => getArticulatedMates(compiledMates), [compiledMates]);
  const physicsMetrics = useMemo(() => computePhysicsAssemblyMetrics(bodies), [bodies]);
  // Precompute each mate's safe collision envelope once per model (batched min/max probes),
  // avoiding per-frame 3D triangle-mesh collision sweeps during both playback and manual dragging.
  const mateSafeEnvelopes = useMemo(
    () =>
      precomputeMateSafeEnvelopes(
        compiledMates,
        bodies,
        doc,
        getMateLimits,
        compiledGears,
        compiledFlexPipes,
      ),
    [bodies, compiledFlexPipes, compiledGears, compiledMates, doc],
  );
  const mateSafeEnvelopesRef = useRef(mateSafeEnvelopes);
  mateSafeEnvelopesRef.current = mateSafeEnvelopes;

  const collisionClamp = useMemo(
    () => applyMateSafeEnvelopes(articulatedMates, mateValues, mateSafeEnvelopes),
    [articulatedMates, mateSafeEnvelopes, mateValues],
  );
  const clampedMates = collisionClamp.clampedMates;

  const liveTransforms = useMemo(
    () =>
      composePhysicsAndMateBodyTransforms(
        physicsTransform,
        compiledMates,
        collisionClamp.effectiveValues,
        bodies,
        doc,
        compiledGears,
      ),
    [bodies, collisionClamp.effectiveValues, compiledGears, compiledMates, doc, physicsTransform],
  );

  const flexDynamics = useMemo(
    () => computeDynamicFlexPipeGeometry(compiledFlexPipes, liveTransforms, bodies, doc),
    [bodies, compiledFlexPipes, doc, liveTransforms],
  );

  const flexKinkStatusNote = useMemo(() => {
    const kinked = flexDynamics.diagnostics.find(d => d.kinked);
    if (!kinked) return null;
    return t('buildMode.try.flexPipeKinkWarn', {
      id: kinked.id,
      minR: kinked.minBendRadiusMm.toFixed(1),
      outerR: kinked.outerRadiusMm.toFixed(1),
    });
  }, [flexDynamics.diagnostics, t]);

  const contactLimitStatusNote = useMemo(() => {
    for (const mate of articulatedMates) {
      const entry = clampedMates[mate.id];
      if (entry?.collided) {
        const formattedVal =
          mate.kind === 'slider' ? `${entry.applied.toFixed(1)} mm` : `${Math.round(entry.applied)}°`;
        return t('buildMode.try.contactLimitNote', { mate: mate.id, value: formattedVal });
      }
    }
    return null;
  }, [articulatedMates, clampedMates, t]);

  const syncCompiledMatesAndStudies = useCallback(
    (
      mates: readonly BarocadMateSpec[],
      studies: readonly BarocadStudySpec[],
      gears: readonly BarocadGearInstanceSpec[] = [],
      flexPipes: readonly BarocadFlexPipeSpec[] = [],
      instances: readonly BarocadInstanceSpec[] = [],
    ) => {
      cancelPhysicsRaf();
      setPhysicsMode('idle');
      setPhysicsTipped(false);
      setPhysicsTransform(null);
      setCompiledMates(mates);
      setCompiledStudies(studies);
      setCompiledGears(gears);
      setCompiledFlexPipes(flexPipes);
      setCompiledInstances(instances);
      const nextArticulated = getArticulatedMates(mates);
      if (nextArticulated.length === 0) {
        setMatePlaying(false);
        setMateValues({});
        onApplyBodyTransformsRef.current?.(null);
        onApplyFlexPipeBodiesRef.current?.(null);
        return;
      }
      setMateValues(prev => {
        const next: Record<string, number> = {};
        for (const m of nextArticulated) {
          const [min, max] = getMateLimits(m);
          const existing = prev[m.id];
          next[m.id] =
            existing !== undefined && Number.isFinite(existing)
              ? Math.max(min, Math.min(max, existing))
              : getMateInitialValue(m);
        }
        return next;
      });
    },
    [cancelPhysicsRaf],
  );

  useEffect(() => {
    // While matePlaying is active, the 60fps RAF loop pushes transforms directly to Three.js.
    if (matePlaying) return;
    onApplyBodyTransformsRef.current?.(liveTransforms);
    onApplyFlexPipeBodiesRef.current?.(flexDynamics.bodyOverrides);
  }, [flexDynamics.bodyOverrides, liveTransforms, matePlaying]);

  useEffect(
    () => () => {
      cancelPhysicsRaf();
      onApplyBodyTransformsRef.current?.(null);
      onApplyFlexPipeBodiesRef.current?.(null);
    },
    [cancelPhysicsRaf],
  );

  useEffect(() => {
    if (!matePlaying || articulatedMates.length === 0) return;
    let rafId = 0;
    const startMs = performance.now();
    let lastUiSyncMs = startMs - MATE_PLAYBACK_UI_SYNC_INTERVAL_MS;
    let pendingFlush = false;
    latestPlaybackValuesRef.current = null;

    const tick = (nowMs: number) => {
      const elapsedSec = (nowMs - startMs) / 1000;
      const phase = 0.5 - 0.5 * Math.cos(elapsedSec * 1.6);
      const next: Record<string, number> = {};
      for (const mate of articulatedMates) {
        const [min, max] = getMateLimits(mate);
        next[mate.id] = min + phase * (max - min);
      }
      latestPlaybackValuesRef.current = next;
      pendingFlush = true;

      // O(1) envelope clamp + direct 60fps Three.js transform push without React re-renders.
      const clamped = applyMateSafeEnvelopes(articulatedMates, next, mateSafeEnvelopesRef.current);
      const frameTransforms = composePhysicsAndMateBodyTransforms(
        physicsTransformRef.current,
        compiledMatesRef.current,
        clamped.effectiveValues,
        bodiesRef.current,
        docRef.current,
        compiledGearsRef.current,
      );
      onApplyBodyTransformsRef.current?.(frameTransforms);
      if (compiledFlexPipesRef.current.length > 0) {
        const frameFlex = computeDynamicFlexPipeGeometry(
          compiledFlexPipesRef.current,
          frameTransforms,
          bodiesRef.current,
          docRef.current,
        );
        onApplyFlexPipeBodiesRef.current?.(frameFlex.bodyOverrides);
      }

      if (shouldSyncPlaybackUi(nowMs, lastUiSyncMs, MATE_PLAYBACK_UI_SYNC_INTERVAL_MS)) {
        lastUiSyncMs = nowMs;
        pendingFlush = false;
        setMateValues(next);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      const finalValues = latestPlaybackValuesRef.current;
      latestPlaybackValuesRef.current = null;
      if (pendingFlush && finalValues) {
        setMateValues(finalValues);
      }
    };
  }, [articulatedMates, matePlaying]);

  const handleSetPushLoadKg = useCallback((nextKg: number) => {
    setPushLoadKg(clampPushLoadKg(nextKg));
  }, []);

  const handlePlayGravity = useCallback(() => {
    cancelPhysicsRaf();
    if (!physicsMetrics.hasBodies) {
      setPhysicsMode('idle');
      setPhysicsTipped(false);
      setPhysicsTransform(null);
      setTryStatusNote(t('buildMode.try.empty'));
      return;
    }

    const runId = physicsRunIdRef.current;
    const minZLabel = Math.round(physicsMetrics.minZ * 10) / 10;
    const margin = physicsMetrics.baseMarginPct;
    const initial = sampleGravityDropKinematics(0);
    setPhysicsMode('gravity');
    setPhysicsTipped(false);
    setPhysicsTransform(initial.transform);
    setTryStatusNote(t('buildMode.try.gravityDropping'));

    const startMs = performance.now();
    const tick = (nowMs: number) => {
      if (physicsRunIdRef.current !== runId) return;
      const elapsedSec = (nowMs - startMs) / 1000;
      const sample = sampleGravityDropKinematics(elapsedSec);
      setPhysicsTransform(sample.transform);
      if (sample.done) {
        physicsRafRef.current = null;
        setPhysicsMode('idle');
        setTryStatusNote(
          t('buildMode.try.gravitySettled', {
            minZ: minZLabel,
            margin,
          }),
        );
        return;
      }
      physicsRafRef.current = window.requestAnimationFrame(tick);
    };
    physicsRafRef.current = window.requestAnimationFrame(tick);
  }, [cancelPhysicsRaf, physicsMetrics, t]);

  const handlePushTest = useCallback(() => {
    cancelPhysicsRaf();
    if (!physicsMetrics.hasBodies) {
      setPhysicsMode('idle');
      setPhysicsTipped(false);
      setPhysicsTransform(null);
      setTryStatusNote(t('buildMode.try.empty'));
      return;
    }

    const runId = physicsRunIdRef.current;
    const assessment = assessLateralPushTipping(physicsMetrics, pushLoadKg);
    const loadLabel = assessment.pushLoadKg.toFixed(1);
    const forceLabel = assessment.forceN.toFixed(1);
    const criticalLabel = assessment.criticalKg.toFixed(2);
    const peakLabel = assessment.peakTiltDeg.toFixed(1);

    setPhysicsMode('push');
    setPhysicsTipped(false);
    setPhysicsTransform(null);
    setTryStatusNote(
      assessment.willTip
        ? t('buildMode.try.pushToppling', {
            loadKg: loadLabel,
            forceN: forceLabel,
            criticalKg: criticalLabel,
          })
        : t('buildMode.try.pushRocking', {
            loadKg: loadLabel,
            forceN: forceLabel,
            peakDeg: peakLabel,
            criticalKg: criticalLabel,
          }),
    );

    const startMs = performance.now();
    const tick = (nowMs: number) => {
      if (physicsRunIdRef.current !== runId) return;
      const elapsedSec = (nowMs - startMs) / 1000;
      const sample = sampleLateralPushKinematics(elapsedSec, physicsMetrics, assessment);
      setPhysicsTransform(sample.transform);
      if (sample.tipped) {
        setPhysicsTipped(true);
      }

      if (sample.done) {
        physicsRafRef.current = null;
        if (sample.willTip) {
          setPhysicsMode('push');
          setPhysicsTipped(true);
          setTryStatusNote(
            t('buildMode.try.pushTipped', {
              loadKg: loadLabel,
              forceN: forceLabel,
              criticalKg: criticalLabel,
              comZ: assessment.comZMm,
            }),
          );
        } else {
          setPhysicsMode('idle');
          setPhysicsTipped(false);
          setTryStatusNote(
            t('buildMode.try.pushPassed', {
              loadKg: loadLabel,
              forceN: forceLabel,
              criticalKg: criticalLabel,
              peakDeg: peakLabel,
            }),
          );
        }
        return;
      }
      physicsRafRef.current = window.requestAnimationFrame(tick);
    };
    physicsRafRef.current = window.requestAnimationFrame(tick);
  }, [cancelPhysicsRaf, physicsMetrics, pushLoadKg, t]);

  const handleResetPhysics = useCallback(() => {
    cancelPhysicsRaf();
    setPhysicsMode('idle');
    setPhysicsTipped(false);
    setPhysicsTransform(null);
    latestPlaybackValuesRef.current = null;
    setMatePlaying(false);
    if (articulatedMates.length > 0) {
      const resetVals: Record<string, number> = {};
      for (const m of articulatedMates) {
        resetVals[m.id] = getMateInitialValue(m);
      }
      setMateValues(resetVals);
    }
    onApplyBodyTransformsRef.current?.(null);
    onApplyFlexPipeBodiesRef.current?.(null);
    setTryStatusNote(null);
    onResetView();
  }, [articulatedMates, cancelPhysicsRaf, onResetView]);

  const handleSetMateValue = useCallback((mateId: string, value: number) => {
    setMatePlaying(false);
    setMateValues(prev => ({ ...prev, [mateId]: value }));
  }, []);

  const handleToggleMatePlaying = useCallback(() => {
    setMatePlaying(prev => !prev);
  }, []);

  const stressIsStale = useMemo(
    () =>
      computeStressIsStale(
        hasStressResult,
        stressEvaluatedSource,
        activeStressSource,
        stressManualStale,
      ),
    [activeStressSource, hasStressResult, stressEvaluatedSource, stressManualStale],
  );

  const recordStressEvaluated = useCallback(
    (source: string | null, loadCaseId?: string | null) => {
      setStressEvaluatedSource(source);
      setStressManualStale(false);
      if (loadCaseId !== undefined) setActiveLoadCaseId(loadCaseId);
    },
    [],
  );

  const markStressStale = useCallback(() => {
    setStressManualStale(true);
  }, []);

  const resetMatesAndPhysics = useCallback(() => {
    cancelPhysicsRaf();
    setPhysicsMode('idle');
    setPhysicsTipped(false);
    setPhysicsTransform(null);
    setTryStatusNote(null);
    setCompiledMates([]);
    setCompiledGears([]);
    setCompiledFlexPipes([]);
    setCompiledInstances([]);
    setMateValues({});
    setMatePlaying(false);
    setCompiledStudies([]);
    setStressEvaluatedSource(null);
    setStressManualStale(false);
    setActiveLoadCaseId(null);
    onApplyBodyTransformsRef.current?.(null);
    onApplyFlexPipeBodiesRef.current?.(null);
  }, [cancelPhysicsRaf]);

  return {
    compiledMates,
    compiledGears,
    compiledFlexPipes,
    compiledInstances,
    mateValues,
    clampedMates,
    matePlaying,
    compiledStudies,
    stressEvaluatedSource,
    stressIsStale,
    activeLoadCaseId,
    recordStressEvaluated,
    markStressStale,
    tryStatusNote: tryStatusNote ?? contactLimitStatusNote ?? flexKinkStatusNote,
    pushLoadKg,
    physicsMode,
    physicsTipped,
    syncCompiledMatesAndStudies,
    handleSetPushLoadKg,
    handlePlayGravity,
    handlePushTest,
    handleResetPhysics,
    handleSetMateValue,
    handleToggleMatePlaying,
    resetMatesAndPhysics,
  };
}
