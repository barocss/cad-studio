import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { freshPartId, revisionOf } from '@barocss/cad-model/assembly';
import { nextInstanceId } from '@barocss/cad-model/assembly/takenIds';
import { readStudioFile } from '@barocss/cad-model/doc';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { refusal } from '@barocss/cad-model/engine';
import { insertedCurvePartProblem } from './directCurveCandidate';
import { retireStudioNotice, type StudioNotice } from './studioNotice';
import { formatNonOverlappingInsertNotice } from '../i18n/sketchFeatureUxI18n';
import { loadStudioLocale } from '../i18n/studioI18n';
import { validateInsertedPartInstances } from '../assembly/insertPlacementFlow';

interface PartInsertionOwner {
  docNow: { readonly current: StudioDoc };
  openIntent: { readonly current: object };
  workerSessionNow: { readonly current: number };
  inPlaceNow: { readonly current: unknown };
}

interface PartInsertionOptions {
  doc: StudioDoc;
  owner: PartInsertionOwner;
  bodies: readonly BodyResult[];
  instanceBodies: ReadonlyMap<string, { bodies: readonly BodyResult[] }>;
  commitInstances(instances: PartInstance[], selection: string[]): boolean;
  clearSelection(): void;
  fit(): void;
  setNotice: Dispatch<SetStateAction<StudioNotice | null>>;
}

export interface NonOverlappingInsertOptions {
  readonly rootBodies: readonly BodyResult[];
  readonly instanceBodies: ReadonlyMap<string, { readonly bodies: readonly BodyResult[] }>;
  readonly existingInstances?: readonly PartInstance[];
  readonly insertedBounds?: { readonly min: readonly number[]; readonly max: readonly number[] } | null;
  readonly clearanceMm?: number;
  readonly defaultUnevaluatedSpanMm?: number;
}

/**
 * Computes a non-overlapping X-axis placement for a newly inserted assembly part,
 * accounting for root bodies, evaluated instance meshes, unevaluated instances already
 * queued in the document, and any negative minimum X extent of the inserted part itself.
 */
export function computeNonOverlappingInsertPosition({
  rootBodies,
  instanceBodies,
  existingInstances = [],
  insertedBounds = null,
  clearanceMm = 20,
  defaultUnevaluatedSpanMm = 40,
}: NonOverlappingInsertOptions): [number, number, number] {
  const safeClearance = Number.isFinite(clearanceMm) && clearanceMm > 0 ? clearanceMm : 20;
  const safeSpan = Number.isFinite(defaultUnevaluatedSpanMm) && defaultUnevaluatedSpanMm > 0 ? defaultUnevaluatedSpanMm : 40;
  let hasAnyExisting = false;
  let maxRightX = -Infinity;

  const recordRight = (x: number) => {
    if (!Number.isFinite(x)) return;
    hasAnyExisting = true;
    if (x > maxRightX) maxRightX = x;
  };

  for (const body of rootBodies) {
    recordRight(body.mesh.bounds.max[0]);
  }
  for (const entry of instanceBodies.values()) {
    for (const body of entry.bodies) {
      recordRight(body.mesh.bounds.max[0]);
    }
  }
  for (const inst of existingInstances) {
    const evaluated = instanceBodies.get(inst.id);
    if (!evaluated || evaluated.bodies.length === 0) {
      const baseX = Number.isFinite(inst.position[0]) ? inst.position[0] : 0;
      recordRight(baseX + safeSpan);
    }
  }

  if (!hasAnyExisting) {
    return [0, 0, 0];
  }

  const insertedMinX = insertedBounds && Number.isFinite(insertedBounds.min[0])
    ? insertedBounds.min[0]
    : 0;
  const targetX = Math.ceil(maxRightX + safeClearance - insertedMinX);
  return [Math.max(safeClearance, targetX), 0, 0];
}

export function useStudioPartInsertion({
  doc, owner, bodies, instanceBodies, commitInstances, clearSelection, fit, setNotice,
}: PartInsertionOptions) {
  const failed = useRef<StudioNotice | null>(null);
  const requestRef = useRef(0);
  const fitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    requestRef.current++;
    if (fitTimerRef.current !== null) {
      clearTimeout(fitTimerRef.current);
      fitTimerRef.current = null;
    }
  }, []);
  // A project document uses its link source, whereas an independently chosen file uses its file name.
  return async function insertPart(file: File, source = file.name) {
    const startDoc = doc;
    const startOpen = owner.openIntent.current;
    const startWorker = owner.workerSessionNow.current;
    const startInPlace = owner.inPlaceNow.current;
    const request = ++requestRef.current;
    const current = () =>
      request === requestRef.current
      && owner.docNow.current === startDoc
      && owner.openIntent.current === startOpen
      && owner.workerSessionNow.current === startWorker
      && owner.inPlaceNow.current === startInPlace;
    if (!current()) return;
    const retried = failed.current;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!current()) return;
      const read = await readStudioFile(bytes);
      if (!current()) return;
      if ('error' in read) throw new Error(read.error);
      const parsed = read.doc;
      const pathProblem = insertedCurvePartProblem(parsed);
      if (pathProblem) throw new Error(pathProblem);
      if (parsed.schema === 4 || Object.prototype.hasOwnProperty.call(parsed, 'routeBundles')) {
        throw refusal('BAD_REFERENCE', 'Route bundle: inserting a linked route document as a part is not supported. Detach the bundle first.');
      }

      // Place the new part cleanly to the right of all root bodies, evaluated instances, and queued instances.
      const placement = computeNonOverlappingInsertPosition({
        rootBodies: bodies,
        instanceBodies,
        existingInstances: doc.instances ?? [],
      });
      const partName = file.name.replace(/\.(bcad|json)$/i, '');
      const instance: PartInstance = {
        id: nextInstanceId(doc, 'inst'),
        name: partName,
        doc: { ...parsed, render: undefined, direct: undefined },
        position: placement,
        rotation: [0, 0, 0],
        part: { id: freshPartId(doc), rev: revisionOf(parsed), source },
      };
      const validation = validateInsertedPartInstances([instance]);
      if (!validation.ok) {
        throw new Error(validation.message);
      }
      if (!commitInstances([...(doc.instances ?? []), instance], [instance.id])) return;
      if (placement[0] > 0) {
        const placedNotice = formatNonOverlappingInsertNotice(partName, placement, loadStudioLocale());
        setNotice({ title: placedNotice.title, hint: placedNotice.hint, detail: '' });
      }
      if (request === requestRef.current && retried && failed.current === retried) {
        failed.current = null;
        setNotice(notice => retireStudioNotice(notice, retried));
      }
      clearSelection();
      if (fitTimerRef.current !== null) clearTimeout(fitTimerRef.current);
      const fitOpen = owner.openIntent.current;
      const fitWorker = owner.workerSessionNow.current;
      const fitInPlace = owner.inPlaceNow.current;
      fitTimerRef.current = setTimeout(() => {
        fitTimerRef.current = null;
        if (request !== requestRef.current
          || owner.openIntent.current !== fitOpen
          || owner.workerSessionNow.current !== fitWorker
          || owner.inPlaceNow.current !== fitInPlace) return;
        fit();
      }, 600);
    } catch (error) {
      if (!current()) return;
      const notice = { title: 'Could not insert this part', hint: error instanceof Error ? error.message : String(error), detail: '' };
      failed.current = notice;
      setNotice(notice);
    }
  };
}
