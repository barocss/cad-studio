/**
 * Shared reactive `SolvedAssemblyState` store (#741 / ASM-01):
 * Ensures Studio's Viewport world matrices, `JOINTS` (`RobotInspector` / `JointsPanel`),
 * `BOM` (`BomPanel`), and `Interference` (`AssemblySdkInspectorSection` / `InterferenceInspector`)
 * all subscribe to a single `SolvedAssemblyState` evaluation per `(doc, bodies, jointFk)` revision
 * without duplicate solves or cold-boot main-bundle bloat.
 */
import { useEffect } from 'react';
import type { Matrix4, SolvedAssemblyState } from '@barocss/cad/assembly';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { FkResult } from '@barocss/cad-model/robot';
import { createValueStore, useStoreValue, type ValueStore } from '../state/valueStore';
import type { StudioSdkAssemblyFastEvaluation } from './sdkAssemblyBridge';

export interface SolvedAssemblyStoreSnapshot {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly assemblyName: string;
  readonly jointFk: FkResult | null;
  readonly defaultMaterialId?: string;
  readonly instanceWorldMatrices: Readonly<Record<string, Matrix4>>;
  readonly evaluation: StudioSdkAssemblyFastEvaluation | null;
  readonly solvedState: SolvedAssemblyState | null;
  /** Number of actual solver evaluations performed for telemetry & single-solve verification tests. */
  readonly solveRevision: number;
}

export const SOLVED_ASSEMBLY_STATE_STORE: ValueStore<SolvedAssemblyStoreSnapshot | null> =
  createValueStore<SolvedAssemblyStoreSnapshot | null>(null);

type BridgeModule = typeof import('./sdkAssemblyBridge');
let cachedBridgeModule: BridgeModule | null = null;
let solveCounter = 0;

/** Registers an already-imported `sdkAssemblyBridge` module so synchronous callers hit 0-ms resolution. */
export function registerSolvedAssemblyBridgeModule(mod: BridgeModule): void {
  cachedBridgeModule = mod;
}

function matchesSnapshotInputs(
  snap: SolvedAssemblyStoreSnapshot | null,
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  assemblyName: string,
  jointFk: FkResult | null,
  defaultMaterialId?: string,
): snap is SolvedAssemblyStoreSnapshot {
  return (
    snap !== null
    && snap.doc === doc
    && snap.bodies === bodies
    && snap.assemblyName === assemblyName
    && snap.jointFk === jointFk
    && snap.defaultMaterialId === defaultMaterialId
  );
}

/**
 * Computes (or returns the already-cached) `SolvedAssemblyStoreSnapshot` for `(doc, bodies, assemblyName, jointFk, defaultMaterialId)`
 * and publishes it to `SOLVED_ASSEMBLY_STATE_STORE` so every subscriber shares the exact same `SolvedAssemblyState`.
 */
export function ensureSolvedAssemblySnapshot(
  bridge: Pick<BridgeModule, 'buildStudioInstanceWorldMatrices' | 'evaluateStudioSdkAssemblyFast'>,
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  assemblyName = 'Studio Assembly',
  jointFk: FkResult | null = null,
  defaultMaterialId?: string,
): SolvedAssemblyStoreSnapshot {
  const normalizedName = assemblyName || 'Studio Assembly';
  const current = SOLVED_ASSEMBLY_STATE_STORE.get();
  if (matchesSnapshotInputs(current, doc, bodies, normalizedName, jointFk, defaultMaterialId)) {
    return current;
  }
  const homeWorldMatrices = bridge.buildStudioInstanceWorldMatrices(doc, null);
  const evaluation = bridge.evaluateStudioSdkAssemblyFast(doc, bodies, {
    assemblyName: normalizedName,
    bomMode: 'flat',
    explodeScale: 0,
    instanceWorldMatrices: homeWorldMatrices,
    ...(defaultMaterialId ? { defaultMaterialId } : {}),
  });
  const instanceWorldMatrices = jointFk
    ? bridge.buildStudioInstanceWorldMatrices(doc, jointFk)
    : homeWorldMatrices;
  const next: SolvedAssemblyStoreSnapshot = Object.freeze({
    doc,
    bodies,
    assemblyName: normalizedName,
    jointFk,
    ...(defaultMaterialId ? { defaultMaterialId } : {}),
    instanceWorldMatrices,
    evaluation,
    solvedState: evaluation?.solvedState ?? null,
    solveRevision: ++solveCounter,
  });
  SOLVED_ASSEMBLY_STATE_STORE.set(next);
  return next;
}

/** Subscribes to the shared `SolvedAssemblyStoreSnapshot` (`null` before an assembly is evaluated). */
export function useSolvedAssemblySnapshot(subscribed = true): SolvedAssemblyStoreSnapshot | null {
  return useStoreValue(SOLVED_ASSEMBLY_STATE_STORE, subscribed);
}

/** Subscribes to the canonical `SolvedAssemblyState` for the given `doc` (returns `null` if stale or empty). */
export function useSolvedAssemblyStateForDoc(doc: StudioDoc, subscribed = true): SolvedAssemblyState | null {
  const snap = useStoreValue(SOLVED_ASSEMBLY_STATE_STORE, subscribed);
  return snap && snap.doc === doc ? snap.solvedState : null;
}

/**
 * Keeps `SOLVED_ASSEMBLY_STATE_STORE` synchronized whenever assembly surfaces (`Assemble`, `BOM`, `JOINTS`, `Interference`)
 * are active, lazy-loading `sdkAssemblyBridge` on demand so cold-boot main chunk size stays untouched.
 */
export function useSyncSolvedAssemblyStore({
  doc,
  bodies,
  name,
  jointFk = null,
  defaultMaterialId,
  enabled = true,
}: {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly name: string;
  readonly jointFk?: FkResult | null;
  readonly defaultMaterialId?: string;
  readonly enabled?: boolean;
}): void {
  useEffect(() => {
    if (!enabled) return;
    const normalizedName = name || 'Studio Assembly';
    if (cachedBridgeModule) {
      ensureSolvedAssemblySnapshot(cachedBridgeModule, doc, bodies, normalizedName, jointFk, defaultMaterialId);
      return;
    }
    let cancelled = false;
    void import('./sdkAssemblyBridge').then(mod => {
      cachedBridgeModule = mod;
      if (cancelled) return;
      ensureSolvedAssemblySnapshot(mod, doc, bodies, normalizedName, jointFk, defaultMaterialId);
    });
    return () => {
      cancelled = true;
    };
  }, [doc, bodies, name, jointFk, defaultMaterialId, enabled]);
}
