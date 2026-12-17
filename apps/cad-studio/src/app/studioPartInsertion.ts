import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { freshPartId, revisionOf } from '@barocss/cad-model/assembly/definitions';
import { nextInstanceId } from '@barocss/cad-model/assembly/takenIds';
import { readStudioFile } from '@barocss/cad-model/engine/container';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/engine/doc';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import { refusal } from '@barocss/cad-model/engine/refusal';
import { loadStudioLocale } from '../i18n/studioI18n';
import { assemblyMeasurementUxT } from '../i18n/assemblyMeasurementUxI18n';
import { insertedCurvePartProblem } from './directCurveCandidate';
import { retireStudioNotice, type StudioNotice } from './studioNotice';

export interface NonOverlappingInsertInput {
  readonly bodies: readonly Pick<BodyResult, 'mesh'>[];
  readonly instanceBodies: ReadonlyMap<string, { readonly bodies: readonly Pick<BodyResult, 'mesh'>[] }>;
  readonly existingInstances?: readonly Pick<PartInstance, 'position'>[];
  readonly clearanceMm?: number;
  readonly fallbackSpanMm?: number;
}

export interface NonOverlappingInsertPlacement {
  readonly position: [number, number, number];
  readonly placedBesideExisting: boolean;
  readonly offsetX: number;
}

/**
 * Computes a non-overlapping X-axis insertion position so newly inserted assembly parts
 * never spawn at `[0, 0, 0]` on top of existing root bodies or placed instances.
 */
export function computeNonOverlappingInsertPosition({
  bodies,
  instanceBodies,
  existingInstances = [],
  clearanceMm = 20,
  fallbackSpanMm = 60,
}: NonOverlappingInsertInput): NonOverlappingInsertPlacement {
  let maxRight = -Infinity;
  let hasExisting = false;

  for (const body of bodies) {
    const xMax = body.mesh.bounds.max[0];
    if (Number.isFinite(xMax)) {
      hasExisting = true;
      if (xMax > maxRight) maxRight = xMax;
    }
  }
  for (const entry of instanceBodies.values()) {
    for (const body of entry.bodies) {
      const xMax = body.mesh.bounds.max[0];
      if (Number.isFinite(xMax)) {
        hasExisting = true;
        if (xMax > maxRight) maxRight = xMax;
      }
    }
  }
  for (const inst of existingInstances) {
    const xPos = inst.position?.[0];
    if (Number.isFinite(xPos)) {
      hasExisting = true;
      const estimatedRight = xPos + fallbackSpanMm;
      if (estimatedRight > maxRight) maxRight = estimatedRight;
    }
  }

  if (!hasExisting || !Number.isFinite(maxRight)) {
    return { position: [0, 0, 0], placedBesideExisting: false, offsetX: 0 };
  }

  const offsetX = Math.ceil(Math.max(0, maxRight) + clearanceMm);
  return {
    position: [offsetX, 0, 0],
    placedBesideExisting: true,
    offsetX,
  };
}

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

      // Place the new part clear of root bodies, evaluated instances, and any unevaluated existing instances.
      const placement = computeNonOverlappingInsertPosition({
        bodies,
        instanceBodies,
        existingInstances: doc.instances ?? [],
      });
      const name = file.name.replace(/\.(bcad|json)$/i, '');
      const instance: PartInstance = {
        id: nextInstanceId(doc, 'inst'),
        name,
        doc: { ...parsed, render: undefined, direct: undefined },
        position: placement.position,
        rotation: [0, 0, 0],
        part: { id: freshPartId(doc), rev: revisionOf(parsed), source },
      };
      if (!commitInstances([...(doc.instances ?? []), instance], [instance.id])) return;
      if (request === requestRef.current && retried && failed.current === retried) {
        failed.current = null;
        setNotice(notice => retireStudioNotice(notice, retried));
      }
      if (placement.placedBesideExisting) {
        const locale = loadStudioLocale();
        setNotice({
          title: assemblyMeasurementUxT(locale, 'partInsertPlacedTitle'),
          hint: assemblyMeasurementUxT(locale, 'partInsertPlacedHint', { name, x: placement.offsetX }),
          detail: '',
        });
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
