import type { LinearBucklingResult, StructuralModalResult } from '@barocss/cad-cae';
import type { FeaMaterialId } from '@barocss/cad-cae/fea';
import type { ExternalSolverCaseBundle, ExternalSolverKind } from '@barocss/cad-cae/solver-bridge';
import type {
  AdvancedSolverReply,
  AdvancedSolverRequest,
  ImportedVtkSummaryPayload,
  OpenFoamGeometryPayload,
} from './solver.worker';

/** Density lookup matching `@barocss/cad-cae/fea` `FEA_MATERIALS` without importing the solver bundle on the main thread. */
export const FEA_MATERIAL_DENSITY_KG_PER_M3: Readonly<Record<FeaMaterialId, number>> = Object.freeze({
  'aluminum-6061': 2700,
  'steel-a36': 7850,
  'stainless-304': 8000,
  'titanium-ti6al4v': 4430,
  abs: 1040,
});

interface PendingEntry {
  resolve: (reply: AdvancedSolverReply) => void;
  reject: (reason: Error) => void;
}

/**
 * Lazy RPC client for the `solver` lane on `analysis.worker.ts` (`@barocss/cad-worker/analysis`).
 * Keeps `@barocss/cad-cae`, `@barocss/cad-cae/fea`, and `@barocss/cad-cae/solver-bridge` off the main thread.
 */
export interface AdvancedSolverClient {
  solveModal(
    partDims: readonly [number, number, number],
    material: FeaMaterialId,
    modeCount?: number,
  ): Promise<StructuralModalResult>;
  solveBuckling(
    partDims: readonly [number, number, number],
    material: FeaMaterialId,
    referenceLoadN?: number,
  ): Promise<LinearBucklingResult>;
  exportBundle(
    solver: ExternalSolverKind,
    partDims: readonly [number, number, number],
    material: FeaMaterialId,
    jobName?: string,
    openfoamGeometry?: OpenFoamGeometryPayload,
    meshDivisions?: readonly [number, number, number],
    appliedLoadN?: number,
  ): Promise<ExternalSolverCaseBundle>;
  parseVtkAscii(filename: string, sourceText: string): Promise<ImportedVtkSummaryPayload>;
  dispose(): void;
}

export function createAdvancedSolverClient(): AdvancedSolverClient {
  let worker: Worker | null = null;
  let nextId = 1;
  let disposed = false;
  const pending = new Map<number, PendingEntry>();

  const rejectAll = (message: string) => {
    const error = new Error(message);
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };

  const ensureWorker = (): Worker => {
    if (disposed) throw new Error('Advanced solver worker client has been disposed.');
    if (worker) return worker;
    const created = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), {
      type: 'module',
      name: 'solver',
    });
    created.onmessage = (event: MessageEvent<AdvancedSolverReply>) => {
      const reply = event.data;
      const entry = pending.get(reply.request);
      if (!entry) return;
      pending.delete(reply.request);
      if ('error' in reply) {
        entry.reject(new Error(reply.error));
      } else {
        entry.resolve(reply);
      }
    };
    created.onerror = event => {
      rejectAll(event.message || 'Advanced solver worker failed.');
    };
    worker = created;
    return created;
  };

  const send = (payload: AdvancedSolverRequest): Promise<AdvancedSolverReply> => {
    const active = ensureWorker();
    return new Promise<AdvancedSolverReply>((resolve, reject) => {
      pending.set(payload.request, { resolve, reject });
      try {
        active.postMessage(payload);
      } catch (err) {
        pending.delete(payload.request);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  return {
    async solveModal(partDims, material, modeCount = 4) {
      const reply = await send({ type: 'modal', request: nextId++, partDims, material, modeCount });
      if ('error' in reply || reply.type !== 'modal') throw new Error('Unexpected modal solver reply.');
      return reply.result;
    },
    async solveBuckling(partDims, material, referenceLoadN = 1000) {
      const reply = await send({ type: 'buckling', request: nextId++, partDims, material, referenceLoadN });
      if ('error' in reply || reply.type !== 'buckling') throw new Error('Unexpected buckling solver reply.');
      return reply.result;
    },
    async exportBundle(solver, partDims, material, jobName = 'barocss_part', openfoamGeometry, meshDivisions, appliedLoadN) {
      const reply = await send({
        type: 'export',
        request: nextId++,
        solver,
        partDims,
        material,
        jobName,
        ...(openfoamGeometry ? { openfoamGeometry } : {}),
        ...(meshDivisions ? { meshDivisions } : {}),
        ...(appliedLoadN !== undefined ? { appliedLoadN } : {}),
      });
      if ('error' in reply || reply.type !== 'export') throw new Error('Unexpected solver export reply.');
      return reply.bundle;
    },
    async parseVtkAscii(filename, sourceText) {
      const reply = await send({ type: 'parse-vtk', request: nextId++, filename, sourceText });
      if ('error' in reply || reply.type !== 'parse-vtk') throw new Error('Unexpected VTK parse reply.');
      return reply.summary;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      rejectAll('Advanced solver worker disposed.');
      if (worker) {
        worker.terminate();
        worker = null;
      }
    },
  };
}
