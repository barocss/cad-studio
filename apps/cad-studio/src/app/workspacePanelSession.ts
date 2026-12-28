import { useSyncExternalStore } from 'react';
import type { LinearBucklingResult, StructuralModalResult } from '@barocss/cad-cae';
import type { SimulationLoadDirection } from '@barocss/cad-model/doc';
import type { ExtendedConstraintKind } from '../fea/boundaryConditionSpecs';
import type { ScalarMap } from '../viewport/scalarMaps';
import { DEFAULT_APERTURE_DOF, type ApertureBokehDofSettings } from '../viewport/post';
import type { AdvancedStudyKind, ImportedVtkSummary } from '../ui/SimulateAdvancedSolverSection';

export interface RenderPanelSessionState {
  readonly tab: 'look' | 'camera';
  readonly method: 'raster' | 'path-tracing';
  readonly showLightControls: boolean;
  readonly showPostControls: boolean;
  readonly apertureDof: ApertureBokehDofSettings;
}

export interface SimulatePanelSessionState {
  readonly advancedStudy: AdvancedStudyKind;
  readonly draftDirection: SimulationLoadDirection;
  readonly draftForceText: string;
  readonly constraintKind: ExtendedConstraintKind;
  readonly draftPressureText: string;
  /** Document generation that owns the cached Modal/Buckling/VTK results (prevents cross-document leaks). */
  readonly resultsDocGeneration: number | null;
  readonly modalResult: StructuralModalResult | null;
  readonly modalSolvedSig: string | null;
  readonly bucklingResult: LinearBucklingResult | null;
  readonly bucklingSolvedSig: string | null;
  readonly bucklingRefLoadN: number;
  readonly vtkSummary: ImportedVtkSummary | null;
  /** Monotonic trigger bumped by the top-ribbon Solve button when modal/buckling/thermal is active (#1747). */
  readonly advancedSolveNonce: number;
  /** Active 3D contour scalar map for modal / buckling / thermal results (#1747). */
  readonly advancedScalarMap: ScalarMap | null;
  /** Load IDs whose inline editor draft is currently invalid (0 or negative), hiding stale 3D load arrows (#1734). */
  readonly invalidLoadIds: readonly string[];
}

export interface ScopedAdvancedResults {
  readonly modalResult: StructuralModalResult | null;
  readonly modalSolvedSig: string | null;
  readonly bucklingResult: LinearBucklingResult | null;
  readonly bucklingSolvedSig: string | null;
  readonly vtkSummary: ImportedVtkSummary | null;
}

/**
 * Pure FEA persistence & staleness state snapshot mirroring `StudioFeaPersistence.antt`.
 * Used for formal differential conformance and UI status derivation.
 */
export interface FeaPersistenceSnapshot {
  readonly docGen: number;
  readonly solvedRev: number;
  readonly currentRev: number;
  readonly hasStatic: boolean;
  readonly hasModal: boolean;
  readonly hasBuckling: boolean;
  readonly stale: boolean;
  readonly showStaleNotice: boolean;
}

export function deriveFeaPersistenceSnapshot(input: {
  readonly docGen: number;
  readonly solvedRev: number;
  readonly currentRev: number;
  readonly hasStatic: boolean;
  readonly hasModal: boolean;
  readonly hasBuckling: boolean;
}): FeaPersistenceSnapshot {
  const hasAny = input.hasStatic || input.hasModal || input.hasBuckling;
  const stale = hasAny && input.solvedRev !== input.currentRev;
  return {
    docGen: input.docGen,
    solvedRev: input.solvedRev,
    currentRev: input.currentRev,
    hasStatic: input.hasStatic,
    hasModal: input.hasModal,
    hasBuckling: input.hasBuckling,
    stale,
    showStaleNotice: stale,
  };
}

/** Workspace round-trip (Simulate <-> Design) with unchanged geometry/setup preserves all results and freshness. */
export function stepFeaWorkspaceRoundtrip(state: FeaPersistenceSnapshot): FeaPersistenceSnapshot {
  return deriveFeaPersistenceSnapshot({
    docGen: state.docGen,
    solvedRev: state.solvedRev,
    currentRev: state.currentRev,
    hasStatic: state.hasStatic,
    hasModal: state.hasModal,
    hasBuckling: state.hasBuckling,
  });
}

/** Mutating geometry or FEA setup advances `currentRev`, marking valid results stale without silently wiping them. */
export function stepFeaSetupMutation(state: FeaPersistenceSnapshot): FeaPersistenceSnapshot {
  return deriveFeaPersistenceSnapshot({
    docGen: state.docGen,
    solvedRev: state.solvedRev,
    currentRev: state.currentRev + 1,
    hasStatic: state.hasStatic,
    hasModal: state.hasModal,
    hasBuckling: state.hasBuckling,
  });
}

/** Switching or resetting the active document clears all cached FEA results to prevent cross-document leaks. */
export function stepFeaDocReset(state: FeaPersistenceSnapshot): FeaPersistenceSnapshot {
  return deriveFeaPersistenceSnapshot({
    docGen: state.docGen + 1,
    solvedRev: 0,
    currentRev: 0,
    hasStatic: false,
    hasModal: false,
    hasBuckling: false,
  });
}

const DEFAULT_RENDER_PANEL_SESSION: RenderPanelSessionState = Object.freeze({
  tab: 'look',
  method: 'raster',
  showLightControls: false,
  showPostControls: false,
  apertureDof: DEFAULT_APERTURE_DOF,
});

const DEFAULT_SIMULATE_PANEL_SESSION: SimulatePanelSessionState = Object.freeze({
  advancedStudy: 'static',
  draftDirection: '-z',
  draftForceText: '250',
  constraintKind: 'fixed',
  draftPressureText: '1.0',
  resultsDocGeneration: null,
  modalResult: null,
  modalSolvedSig: null,
  bucklingResult: null,
  bucklingSolvedSig: null,
  bucklingRefLoadN: 1000,
  vtkSummary: null,
  advancedSolveNonce: 0,
  advancedScalarMap: null,
  invalidLoadIds: [],
});

let renderSession: RenderPanelSessionState = DEFAULT_RENDER_PANEL_SESSION;
let simulateSession: SimulatePanelSessionState = DEFAULT_SIMULATE_PANEL_SESSION;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getRenderPanelSession(): RenderPanelSessionState {
  return renderSession;
}

export function patchRenderPanelSession(patch: Partial<RenderPanelSessionState>): void {
  renderSession = { ...renderSession, ...patch };
  notifyListeners();
}

export function patchSimulatePanelSession(patch: Partial<SimulatePanelSessionState>): void {
  simulateSession = { ...simulateSession, ...patch };
  notifyListeners();
}

export function getSimulatePanelSession(): SimulatePanelSessionState {
  return simulateSession;
}

/** Clears cached Modal/Buckling/VTK results when switching or creating a new document. */
export function resetSimulateAdvancedResults(docGeneration: number | null = null): void {
  if (
    simulateSession.resultsDocGeneration === docGeneration
    && simulateSession.modalResult === null
    && simulateSession.modalSolvedSig === null
    && simulateSession.bucklingResult === null
    && simulateSession.bucklingSolvedSig === null
    && simulateSession.bucklingRefLoadN === 1000
    && simulateSession.vtkSummary === null
    && simulateSession.advancedScalarMap === null
    && simulateSession.invalidLoadIds.length === 0
  ) {
    return;
  }
  simulateSession = {
    ...simulateSession,
    resultsDocGeneration: docGeneration,
    modalResult: null,
    modalSolvedSig: null,
    bucklingResult: null,
    bucklingSolvedSig: null,
    bucklingRefLoadN: 1000,
    vtkSummary: null,
    advancedScalarMap: null,
    invalidLoadIds: [],
  };
  notifyListeners();
}

export function resetSimulatePanelSession(): void {
  simulateSession = DEFAULT_SIMULATE_PANEL_SESSION;
  notifyListeners();
}

/** Returns Modal/Buckling/VTK results only when they belong to the active document generation. */
export function resolveScopedAdvancedResults(
  session: SimulatePanelSessionState,
  docGeneration: number | null,
): ScopedAdvancedResults {
  if (
    docGeneration !== null
    && session.resultsDocGeneration !== null
    && session.resultsDocGeneration !== docGeneration
  ) {
    return {
      modalResult: null,
      modalSolvedSig: null,
      bucklingResult: null,
      bucklingSolvedSig: null,
      vtkSummary: null,
    };
  }
  return {
    modalResult: session.modalResult,
    modalSolvedSig: session.modalSolvedSig,
    bucklingResult: session.bucklingResult,
    bucklingSolvedSig: session.bucklingSolvedSig,
    vtkSummary: session.vtkSummary,
  };
}

export function useRenderPanelSession(): readonly [
  RenderPanelSessionState,
  (patch: Partial<RenderPanelSessionState>) => void,
] {
  const state = useSyncExternalStore(
    subscribe,
    () => renderSession,
    () => renderSession,
  );
  return [state, patchRenderPanelSession] as const;
}

export function useSimulatePanelSession(): readonly [
  SimulatePanelSessionState,
  (patch: Partial<SimulatePanelSessionState>) => void,
] {
  const state = useSyncExternalStore(
    subscribe,
    () => simulateSession,
    () => simulateSession,
  );
  return [state, patchSimulatePanelSession] as const;
}
