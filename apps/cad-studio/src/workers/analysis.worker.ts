/// <reference lib="webworker" />
// Shared ES module worker entry for auxiliary CAD analysis lanes (`faces`, `clearance`, `cam`, `print`, `solver`).
// Delegates routing/queuing to `@barocss/cad-worker/analysis` while keeping each lane chunked once.
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import { createAnalysisWorkerRouter } from '@barocss/cad-worker/analysis';

registerDefaultCadExtensions();

createAnalysisWorkerRouter({
  faces: () => import('../assembly/faces.worker'),
  clearance: () => import('../viewport/clearance.worker'),
  cam: () => import('../viewport/cam.worker'),
  print: () => import('../viewport/print.worker'),
  solver: () => import('../fea/solver.worker'),
  sdkClash: () => import('../assembly/sdkClash.worker'),
});
