import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SESSION_PIPELINE_FILES = [
  'session/studioSessionTypes.ts',
  'session/useStudioCoreBootstrap.ts',
  'session/useStudioDocumentLifecycle.ts',
  'session/useStudioEvaluationAndCommits.ts',
  'session/useStudioTnpAndCommands.ts',
  'session/useStudioSketchAndGestures.ts',
  'session/useStudioPickingAndDocuments.ts',
  'session/useStudioWorkspaceAndExport.ts',
  'session/useStudioPrintAndKeyboard.ts',
  'session/useStudioSimulationAndHandles.ts',
  'session/useStudioViewportAndBrowser.ts',
  'session/useStudioSweepAndEdgeActions.ts',
  'session/useStudioVersionAndHud.ts',
  'session/useStudioTabsAndLabs.ts',
  'useStudioSessionController.ts',
] as const;

function resolveControllersDir(): string {
  const candidates = [
    resolve(process.cwd(), 'src/app/controllers'),
    resolve(process.cwd(), 'apps/cad-studio/src/app/controllers'),
    resolve(import.meta.dirname, '../../src/app/controllers'),
    resolve(import.meta.dirname, '../src/app/controllers'),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'useStudioSessionController.ts'))) return dir;
  }
  return candidates[0];
}

/**
 * Reads all extracted session controller modules in exact pipeline order
 * followed by `useStudioSessionController.ts` for source-level regression tests.
 */
export function readSessionControllerSource(): string {
  const controllersDir = resolveControllersDir();
  return SESSION_PIPELINE_FILES
    .map(rel => readFileSync(join(controllersDir, rel), 'utf8'))
    .join('\n');
}
