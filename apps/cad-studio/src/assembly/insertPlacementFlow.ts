import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import { evaluateVolumes } from '@barocss/cad-model/engine';
import { cleanInstanceBaseName, resolveInsertedInstanceOrdinal } from './instanceDisplayLabels';

export type InsertFlowStep = 'place' | 'ground-prompt' | 'mate-prompt' | 'done';

export interface InsertFlowState {
  readonly step: InsertFlowStep;
  readonly insertedInstanceId: string;
  readonly insertedInstanceName?: string;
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
  options?: {
    readonly insertedInstanceName?: string;
    readonly placementOrdinal?: number;
  },
): InsertFlowState {
  const isFirstPart = existingInstanceCount === 0;
  return {
    step: isFirstPart ? 'ground-prompt' : 'mate-prompt',
    insertedInstanceId,
    ...(options?.insertedInstanceName ? { insertedInstanceName: options.insertedInstanceName } : {}),
    position,
    isFirstPart,
    repeatCount: options?.placementOrdinal ?? 1,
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
  nextInstanceName?: string,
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
    ...(nextInstanceName
      ? { insertedInstanceName: nextInstanceName }
      : state.insertedInstanceName
        ? { insertedInstanceName: state.insertedInstanceName }
        : {}),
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

export type InsertedPartValidationResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly failedInstance: PartInstance;
      readonly title: string;
      readonly message: string;
    };

/**
 * Validates that every candidate `PartInstance` builds cleanly in the CAD kernel BEFORE committing
 * it to the assembly document, preventing ghost instances and false success notices (#1822).
 */
export function validateInsertedPartInstances(
  instances: readonly PartInstance[],
  maxDepth = 8,
): InsertedPartValidationResult {
  for (const inst of instances) {
    const subDoc = inst.doc;
    const hasNodes = Array.isArray(subDoc.nodes) && subDoc.nodes.length > 0;
    const hasChildInstances = Array.isArray(subDoc.instances) && subDoc.instances.length > 0;
    if (!hasNodes && !hasChildInstances) {
      return {
        ok: false,
        failedInstance: inst,
        title: 'Could not insert this part',
        message: `${inst.name}: part document has no geometry.`,
      };
    }
    if (hasNodes) {
      const check = evaluateVolumes(subDoc, 'read');
      if (!check.ok) {
        const detail = check.error.detail || check.error.hint || check.error.title;
        return {
          ok: false,
          failedInstance: inst,
          title: check.error.title,
          message: detail,
        };
      }
    }
    if (hasChildInstances && maxDepth > 0) {
      const childCheck = validateInsertedPartInstances(subDoc.instances!, maxDepth - 1);
      if (!childCheck.ok) {
        return {
          ...childCheck,
          failedInstance: inst,
        };
      }
    }
  }
  return { ok: true };
}

export interface CommitValidatedAssemblyInsertOptions {
  readonly doc: StudioDoc;
  readonly instances: readonly PartInstance[];
  readonly onCommit: (next: StudioDoc) => void;
  readonly onError: (title: string, message: string) => void;
  readonly onSuccess?: (flow: InsertFlowState) => void;
  readonly errorTitle?: string;
}

/**
 * Validates candidate assembly instances before committing them to `doc.instances`.
 * On kernel failure, commits nothing (zero ghost instance) and emits only `onError` (never `onSuccess`).
 */
export function commitValidatedAssemblyInsert({
  doc,
  instances,
  onCommit,
  onError,
  onSuccess,
  errorTitle = 'Could not insert this part',
}: CommitValidatedAssemblyInsertOptions): boolean {
  if (instances.length === 0) return false;
  const validation = validateInsertedPartInstances(instances);
  if (!validation.ok) {
    onError(errorTitle, validation.message);
    return false;
  }
  const existingCount = doc.instances?.length ?? 0;
  const nextInstances = [...(doc.instances ?? []), ...instances];
  onCommit({ ...doc, instances: nextInstances });
  const lastInserted = instances[instances.length - 1]!;
  const { baseName, ordinal } = resolveInsertedInstanceOrdinal(nextInstances, lastInserted);
  onSuccess?.(startInsertFlow(lastInserted.id, existingCount, lastInserted.position, {
    insertedInstanceName: baseName || cleanInstanceBaseName(lastInserted),
    placementOrdinal: ordinal,
  }));
  return true;
}
