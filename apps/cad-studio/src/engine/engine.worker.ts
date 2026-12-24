/// <reference lib="webworker" />
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
registerDefaultCadExtensions();
import '@barocss/cad-worker/worker';
export type { DrawingAutoFixOptions, DrawingAutoFixResult, MassReply, WorkerRequest } from '@barocss/cad-worker/worker';
