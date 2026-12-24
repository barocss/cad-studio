import type { StudioDoc } from '@barocss/cad-model/doc';

export type InsertFlowStep = 'place' | 'ground-prompt' | 'mate-prompt' | 'done';

export interface InsertFlowState {
  readonly step: InsertFlowStep;
  readonly insertedInstanceId: string;
  readonly position: readonly [number, number, number];
  readonly isFirstPart: boolean;
  readonly repeatCount: number;
}

/**
 * Starts the guided part insertion flow after placement, prompting origin grounding
 * for the first part or directly offering follow-up mate creation for subsequent parts.
 */
export function startInsertFlow(
  insertedInstanceId: string,
  existingInstanceCount: number,
  position: readonly [number, number, number],
): InsertFlowState {
  const isFirstPart = existingInstanceCount === 0;
  return {
    step: isFirstPart ? 'ground-prompt' : 'mate-prompt',
    insertedInstanceId,
    position,
    isFirstPart,
    repeatCount: 1,
  };
}

/**
 * Advances the guided flow from grounding to mate prompt or completion.
 */
export function advanceInsertFlow(
  state: InsertFlowState,
  action: 'confirm-ground' | 'skip-ground' | 'start-mate' | 'skip-mate' | 'repeat-insert',
  nextInstanceId?: string,
  nextPosition?: readonly [number, number, number],
): InsertFlowState {
  if (action === 'confirm-ground' || action === 'skip-ground') {
    return { ...state, step: 'done' };
  }
  if (action === 'start-mate' || action === 'skip-mate') {
    return { ...state, step: 'done' };
  }
  return {
    ...state,
    step: 'mate-prompt',
    insertedInstanceId: nextInstanceId ?? state.insertedInstanceId,
    position: nextPosition ?? state.position,
    isFirstPart: false,
    repeatCount: state.repeatCount + 1,
  };
}

/**
 * Computes a clean repeat-insertion offset avoiding overlap with the previous placement.
 */
export function nextRepeatInsertPosition(
  previous: readonly [number, number, number],
  partWidthMm: number,
  gapMm: number = 20,
): [number, number, number] {
  const stepX = Math.max(10, Number.isFinite(partWidthMm) ? partWidthMm : 0) + Math.max(0, gapMm);
  return [previous[0] + stepX, previous[1], previous[2]];
}

/**
 * Grounds the inserted first-part instance in `doc.instances` (`grounded: true`) when the user
 * confirms "Keep grounded" (#1338), so both the assembly solver and browser DOF badge reflect 0 DOF.
 */
export function groundInsertedInstanceInDoc(doc: StudioDoc, instanceId: string): StudioDoc {
  const instances = doc.instances;
  if (!instances?.length) return doc;
  if (!instances.some(inst => inst.id === instanceId && !inst.grounded)) return doc;
  return {
    ...doc,
    instances: instances.map(inst =>
      inst.id === instanceId ? { ...inst, grounded: true as const } : inst,
    ),
  };
}
