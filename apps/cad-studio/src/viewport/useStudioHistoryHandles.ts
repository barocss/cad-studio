import { useEffect, useLayoutEffect, useMemo } from 'react';
import { previewMatrix } from '@barocss/cad-model/assembly';
import { historyHandleIsCurrent, type Active } from '../app/commandState';
import { useHistoryFilletRadius } from '../app/useHistoryFilletRadius';
import { useSplitSourceBounds } from '../app/useSplitSourceBounds';
import { useCommandGizmos } from './useCommandGizmos';

type GizmoOptions = Parameters<typeof useCommandGizmos>[0];
type SplitOptions = Parameters<typeof useSplitSourceBounds>[0];
type FilletOptions = Parameters<typeof useHistoryFilletRadius>[0];
interface Options extends Pick<GizmoOptions, 'model' | 'context' | 'drag' | 'contactStop'> {
  command: GizmoOptions['command'] & { readActive: NonNullable<GizmoOptions['command']['readActive']> };
  source: Pick<SplitOptions['source'], 'commandDoc' | 'variant' | 'fresh' | 'busy' | 'instances' | 'inPlace'> &
    Pick<FilletOptions, 'worker' | 'open' | 'scope'> & {
      engine: SplitOptions['engine']; nextRevision(): number;
  };
  enabled: { viewport: boolean; fillet: boolean };
  ownership: {
    split(): boolean; fillet(): boolean; editor(): boolean; idle(): boolean; canChangeDocument(): boolean;
  };
  lifecycle: { previewBodies: GizmoOptions['model']['bodies'] | null; previewFor?: string | null; retirePreview(): void; clearApply(): void };
}

/**
 * Computes the immediate 4x4 transform matrix map for the active `move` body so typed `ΔX/ΔY/ΔZ`
 * or `To X/Y/Z` edits move the 3D body at 60 FPS with zero lag while the worker preview settles,
 * and clears automatically once `previewBodies` already contains the settled translated mesh
 * (preventing double-translation — #1722).
 */
export function resolveLiveMovePreviewTransform(options: {
  readonly active: Pick<Active, 'cmd' | 'values' | 'preview'> | null;
  readonly cmdBody: number | undefined;
  readonly bodyDrag: { readonly matrix: Float64Array; readonly settling: boolean } | null;
  readonly previewBodies: readonly unknown[] | null;
  readonly previewFor?: string | null;
}): { readonly transforms: Map<number, Float64Array> | null; readonly usingLiveMoveTransform: boolean } {
  const { active, cmdBody, bodyDrag, previewBodies, previewFor } = options;
  if (cmdBody === undefined) return { transforms: null, usingLiveMoveTransform: false };
  if (bodyDrag) return { transforms: new Map([[cmdBody, bodyDrag.matrix]]), usingLiveMoveTransform: false };
  if (active?.cmd.id !== 'move') return { transforms: null, usingLiveMoveTransform: false };
  const dx = Number(active.values.x ?? 0);
  const dy = Number(active.values.y ?? 0);
  const dz = Number(active.values.z ?? 0);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) {
    return { transforms: null, usingLiveMoveTransform: false };
  }
  const hasNonZeroDelta = Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9 || Math.abs(dz) > 1e-9;
  const settledMatchesValues =
    Boolean(previewBodies)
    && active.preview === 'ok'
    && (previewFor === undefined || previewFor === JSON.stringify(active.values));
  if (settledMatchesValues) {
    return { transforms: null, usingLiveMoveTransform: false };
  }
  if (!hasNonZeroDelta) {
    return { transforms: null, usingLiveMoveTransform: false };
  }
  return {
    transforms: new Map([[cmdBody, previewMatrix({ kind: 'move', delta: [dx, dy, dz] })]]),
    usingLiveMoveTransform: true,
  };
}

/** Read original History geometry before offering a handle, and retire drags when their source changes. */
export function useStudioHistoryHandles({ model, command, source, context, drag, contactStop, enabled, ownership, lifecycle }: Options) {
  const { doc, evaluated, bodies, marker, editNode } = model;
  const { active, readActive, setActive } = command;
  const { commandDoc, engine, worker, open, variant, fresh, busy, instances, inPlace, scope, nextRevision } = source;
  const { sketch, rendering, drawing, measure, assemblyDraft } = context;
  const allowed = enabled.viewport && !sketch && !rendering && !drawing && !measure && !assemblyDraft;
  const splitSource = useSplitSourceBounds({
    source: { doc, commandDoc, evaluated, worker, open, engine, marker, variant, fresh, busy, instances, inPlace },
    index: editNode, enabled: allowed && !active, engine, nextRevision,
    liveSourceCurrent: ownership.split, editorCurrent: () => ownership.editor() && !readActive(),
  });
  const historyFillet = useHistoryFilletRadius({
    doc, commandDoc, evaluated, bodies, index: editNode, worker, open, scope, engine, readIdle: !active,
    enabled: allowed && enabled.fillet, revision: nextRevision,
    idle: ownership.idle, liveSourceCurrent: ownership.fillet,
  });

  useLayoutEffect(() => {
    const running = readActive();
    if (!running || historyHandleIsCurrent(running)) return;
    lifecycle.retirePreview();
    lifecycle.clearApply();
    setActive(current => current === running ? null : current);
  });
  const gizmos = useCommandGizmos({
    model, command, context, drag, contactStop, historyFillet,
    retireScalarDraft: () => { lifecycle.retirePreview(); lifecycle.clearApply(); },
    splitSource: { evidence: splitSource, canStart: evidence => {
      const running = readActive();
      return ownership.canChangeDocument() && (running
        ? !!evidence && running.ctx.splitSourceBounds === evidence && running.ownsSource?.() === true
        : ownership.editor());
    } },
  });
  const { bodyDrag } = drag;
  const { gizmo, handles, cmdBody } = gizmos;
  useEffect(() => gizmos.settleDrag(), [lifecycle.previewBodies, bodyDrag, active]);
  useEffect(() => gizmos.resetDrag(), [active?.cmd.id]);
  const { transforms: dragTransforms, usingLiveMoveTransform } = useMemo(
    () => resolveLiveMovePreviewTransform({
      active,
      cmdBody,
      bodyDrag,
      previewBodies: lifecycle.previewBodies,
      previewFor: lifecycle.previewFor,
    }),
    [active, cmdBody, bodyDrag, lifecycle.previewBodies, lifecycle.previewFor],
  );
  return { gizmo, handles, dragTransforms, usingLiveMoveTransform };
}
