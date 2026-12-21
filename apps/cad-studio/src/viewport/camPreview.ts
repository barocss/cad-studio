import { useEffect, useMemo, useRef, useState } from 'react';
import { CAM_PACKAGE_VERSION, type CamPackage } from '@barocss/cad-model/mfg';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { CamDisplay, CamOptions } from './camDisplay';
import type { CamReply, CamRequest } from './cam.worker';

// G23 CNC (G-R3, from Codex's source 5c9f861f): the preview's worker, one per enable. A display is shown only for the
// request it answers; a source, setup or tool change clears it at once (pending), so old removal never shows over a new
// part. The package's metadata (setups, move counts) stays while only the progress or the grid changes.

export interface CamState { stage: 'pending' | 'ready' | 'error'; display: CamDisplay | null; package?: CamPackage; count?: number; error?: string }
const PENDING: CamState = { stage: 'pending', display: null };

/**
 * Projects a target move progress and interpolated tool tip position onto a ready CamDisplay
 * within the same setup/grid scope so 60-FPS playback never drops the stock/tool/toolpath overlay
 * or flashes a false pending banner while the worker computes the next heightfield (#1072).
 */
export function interpolateCamDisplayProgress(base: CamDisplay, targetProgress: number): CamDisplay {
  const moves = base.setup.moves;
  if (!moves.length || !Number.isFinite(targetProgress)) return base;
  const clamped = Math.max(0, Math.min(targetProgress, moves.length));
  if (clamped === base.progress) return base;
  const index = Math.min(Math.floor(clamped), moves.length - 1);
  const move = moves[index];
  const fraction = clamped >= moves.length ? 1 : clamped - index;
  const position: [number, number, number] = [
    move.a[0] + (move.b[0] - move.a[0]) * fraction,
    move.a[1] + (move.b[1] - move.a[1]) * fraction,
    move.a[2] + (move.b[2] - move.a[2]) * fraction,
  ];
  return { ...base, progress: clamped, position };
}

export function useCamPreview(active: boolean, doc: StudioDoc, bodies: BodyResult[], options: CamOptions): CamState {
  const worker = useRef<Worker | null>(null), request = useRef(0), source = useRef({ doc, bodies, key: 1 }), sent = useRef(0);
  if (source.current.doc !== doc || source.current.bodies !== bodies) source.current = { doc, bodies, key: source.current.key + 1 };
  const tool = options.tool;
  const toolKey = tool ? `${tool.kind ?? ''}|${tool.diameter ?? ''}|${tool.cornerRadius ?? ''}|${tool.fluteLength ?? ''}|${tool.shankDiameter ?? ''}` : '';
  const scope = useMemo(() => ({}), [active, doc, bodies, toolKey]);
  const rangeScope = useMemo(() => ({}), [scope, options.setup]);
  const evalScope = useMemo(() => ({}), [rangeScope, options.cellPitch]);
  const metadata = useRef<{ scope: object; packageKey: number; package: CamPackage } | null>(null);
  const range = useRef<{ scope: object; count: number } | null>(null);
  const inFlight = useRef<{ id: number; evalScope: object; progress: number } | null>(null);
  const queued = useRef<{ evalScope: object; options: CamOptions; doc: StudioDoc; bodies: BodyResult[] } | null>(null);
  const [result, setResult] = useState<{ evalScope: object; state: CamState } | null>(null);

  useEffect(() => {
    if (!active) return;
    const next = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module', name: 'cam' });
    worker.current = next; metadata.current = null; range.current = null; sent.current = 0; inFlight.current = null; queued.current = null;
    return () => { request.current++; inFlight.current = null; queued.current = null; next.terminate(); if (worker.current === next) worker.current = null; };
  }, [active]);

  useEffect(() => {
    if (!active) { inFlight.current = null; queued.current = null; return; }
    inFlight.current = null;
    queued.current = null;
    setResult(prev => (prev?.evalScope === evalScope ? prev : { evalScope, state: PENDING }));
  }, [active, evalScope]);

  useEffect(() => {
    const next = worker.current;
    if (!active || !next) return;

    const dispatchJob = (jobEvalScope: object, jobOptions: CamOptions, jobDoc: StudioDoc, jobBodies: BodyResult[]) => {
      const id = ++request.current;
      inFlight.current = { id, evalScope: jobEvalScope, progress: jobOptions.progress };
      const fresh = sent.current !== source.current.key;
      const job: CamRequest = { ...jobOptions, request: id, sourceKey: source.current.key, ...(fresh ? { source: { doc: jobDoc, bodies: jobBodies } } : {}) };
      try {
        next.postMessage(job);
        sent.current = source.current.key;
      } catch (error) {
        inFlight.current = null;
        setResult({ evalScope: jobEvalScope, state: { stage: 'error', display: null, error: error instanceof Error ? error.message : String(error) } });
      }
    };

    next.onmessage = (event: MessageEvent<CamReply>) => {
      const value = event.data;
      const currentFlight = inFlight.current;
      if (!currentFlight || value.request !== currentFlight.id) return;
      const replyEvalScope = currentFlight.evalScope;
      inFlight.current = null;

      if (value.package) {
        if (value.package.version !== CAM_PACKAGE_VERSION || value.package.notForProduction !== true) {
          queued.current = null;
          setResult({ evalScope: replyEvalScope, state: { stage: 'error', display: null, error: 'The CNC package version or its NOT FOR PRODUCTION banner is not the one this preview reads.' } });
          return;
        }
        if (metadata.current?.scope !== scope || metadata.current.packageKey !== value.packageKey) metadata.current = { scope, packageKey: value.packageKey!, package: value.package };
        const count = value.package.setups[options.setup]?.moves.length;
        if (count !== undefined) range.current = { scope: rangeScope, count };
      }
      if (value.error) {
        queued.current = null;
        setResult({ evalScope: replyEvalScope, state: { stage: 'error', display: null, error: value.error } });
        return;
      }
      if (!value.display || !metadata.current) {
        queued.current = null;
        setResult({ evalScope: replyEvalScope, state: { stage: 'error', display: null, error: 'The CNC worker returned no current display.' } });
        return;
      }
      const pkg = metadata.current.package;
      setResult({ evalScope: replyEvalScope, state: { stage: 'ready', display: { ...value.display, package: pkg, setup: pkg.setups[value.display.setupIndex] } } });

      const pending = queued.current;
      if (pending && pending.evalScope === replyEvalScope && pending.options.progress !== value.display.progress) {
        queued.current = null;
        dispatchJob(pending.evalScope, pending.options, pending.doc, pending.bodies);
      } else {
        queued.current = null;
      }
    };
    next.onerror = event => {
      if (inFlight.current?.evalScope === evalScope) {
        inFlight.current = null;
        queued.current = null;
        setResult({ evalScope, state: { stage: 'error', display: null, error: event.message || 'The CNC preview worker failed.' } });
      }
    };

    if (inFlight.current && inFlight.current.evalScope === evalScope) {
      if (inFlight.current.progress !== options.progress) {
        queued.current = { evalScope, options, doc, bodies };
      }
      return;
    }

    queued.current = null;
    dispatchJob(evalScope, options, doc, bodies);
  }, [active, evalScope, options.progress, doc, bodies]);

  const rawState = active && result?.evalScope === evalScope ? result.state : PENDING;
  const projectedDisplay = rawState.stage === 'ready' && rawState.display
    ? interpolateCamDisplayProgress(rawState.display, options.progress)
    : rawState.display;

  return {
    ...rawState,
    display: projectedDisplay,
    package: active && metadata.current?.scope === scope ? metadata.current.package : undefined,
    count: active && range.current?.scope === rangeScope ? range.current.count : undefined,
  };
}
