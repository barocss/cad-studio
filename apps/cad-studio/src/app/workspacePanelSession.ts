import { useSyncExternalStore } from 'react';
import type { SimulationLoadDirection } from '@barocss/cad-model/doc';
import type { ExtendedConstraintKind } from '../fea/boundaryConditionSpecs';
import type { AdvancedStudyKind } from '../ui/SimulateAdvancedSolverSection';

export interface RenderPanelSessionState {
  readonly tab: 'look' | 'camera';
  readonly method: 'raster' | 'path-tracing';
  readonly showLightControls: boolean;
  readonly showPostControls: boolean;
}

export interface SimulatePanelSessionState {
  readonly advancedStudy: AdvancedStudyKind;
  readonly draftDirection: SimulationLoadDirection;
  readonly draftForceText: string;
  readonly constraintKind: ExtendedConstraintKind;
  readonly draftPressureText: string;
}

const DEFAULT_RENDER_PANEL_SESSION: RenderPanelSessionState = Object.freeze({
  tab: 'look',
  method: 'raster',
  showLightControls: false,
  showPostControls: false,
});

const DEFAULT_SIMULATE_PANEL_SESSION: SimulatePanelSessionState = Object.freeze({
  advancedStudy: 'static',
  draftDirection: '-z',
  draftForceText: '250',
  constraintKind: 'fixed',
  draftPressureText: '1.0',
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

export function patchRenderPanelSession(patch: Partial<RenderPanelSessionState>): void {
  renderSession = { ...renderSession, ...patch };
  notifyListeners();
}

export function patchSimulatePanelSession(patch: Partial<SimulatePanelSessionState>): void {
  simulateSession = { ...simulateSession, ...patch };
  notifyListeners();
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
