import { useMemo, useSyncExternalStore } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  reconcileMeasuredVariables,
  type PromotedMeasuredVariable,
} from '../app/measuredVariablePromotion';

type Listener = () => void;
type DocCommitter = (nextDoc: StudioDoc) => unknown;

let promotedRecords: Readonly<Record<string, PromotedMeasuredVariable>> = {};
let activeCommitter: DocCommitter | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPromotedMeasuredVariables(): Readonly<Record<string, PromotedMeasuredVariable>> {
  return promotedRecords;
}

export function recordPromotedMeasuredVariable(record: PromotedMeasuredVariable): void {
  promotedRecords = { ...promotedRecords, [record.name]: record };
  emit();
}

export function clearPromotedMeasuredVariables(): void {
  promotedRecords = {};
  emit();
}

export function registerPromotedVariableCommitter(committer: DocCommitter | null): () => void {
  activeCommitter = committer;
  return () => {
    if (activeCommitter === committer) {
      activeCommitter = null;
    }
  };
}

export function commitPromotedMeasuredVariable(nextDoc: StudioDoc): boolean {
  if (!activeCommitter) return false;
  const result = activeCommitter(nextDoc);
  return result !== false;
}

export function useReconciledPromotedVariables(doc: StudioDoc): Readonly<Record<string, PromotedMeasuredVariable>> {
  const records = useSyncExternalStore(subscribe, getPromotedMeasuredVariables, getPromotedMeasuredVariables);
  return useMemo(() => {
    if (Object.keys(records).length === 0) return records;
    return reconcileMeasuredVariables({ doc, records }).records;
  }, [doc, records]);
}
