import { useCallback, useRef, type RefObject } from 'react';
import { ribAttachment } from '@barocss/cad-model/app/attachedRibCommand';
import { PLACE_ON_FACE } from '@barocss/cad-model/app';
import { bodyName } from '@barocss/cad-model/app';
import type { Values } from '@barocss/cad-model/app';
import { extrudeProfile, isIndependentExtrudeJoinProfile } from '@barocss/cad-model/app';
import { pickedSketches, planeOf } from '@barocss/cad-model/app/profiles';
import type { SketchNode, StudioDoc } from '@barocss/cad-model/doc';
import { resolveFitMeshSectionSketch } from '@barocss/cad-model/engine';
import type { OpenScope } from '../state/openOwnership';
import { offsetFaceLaunchView } from '../viewport/offsetFaceLaunchView';
import type { ViewportHandle } from '../viewport/Viewport';
import { commandLaunchContext } from './commandLaunchContext';
import type { Active } from './commandState';
import { DEFAULT_HUD_TEXT } from './defaultSketchFont';
import { isClosedProfileSketchNode } from '../sketch/openPathSweepBridge';
import { CHAMFER_ALL_LAUNCHER, FILLET_ALL_LAUNCHER, newFilletActive, type FilletType } from './filletFamily';
import { computeSafeBodyEdgeRadius, resolveBodyWideEdgeSelection } from './bodySharpEdges';
import { clampVentDefaultsToFaceBounds } from './gizmoSafeLimits';
import { LINKED_INSET_EXTRUDE } from './roundedInsetCommand';
import { wrapCardGuideCommandForSolid } from './solidCardGuideCommand';

export function resolveDefaultRailRevolveOrder(
  doc: StudioDoc,
  sketchIndices: readonly number[],
): 'ab' | 'ba' {
  if (sketchIndices.length !== 2) return 'ab';
  const first = doc.nodes[sketchIndices[0]!];
  const second = doc.nodes[sketchIndices[1]!];
  // When one sketch is a closed loop (rail) and the other is an open curve (profile),
  // automatically pair Open Profile around Closed Rail instead of blindly using selection order (#1759).
  if (isClosedProfileSketchNode(first) && !isClosedProfileSketchNode(second)) {
    return 'ba';
  }
  return 'ab';
}

export function useStudioCommandEntry(openIntent: RefObject<OpenScope>, readActive: () => Active | null,
  restoreEditorFocusAfterClose: (button: HTMLElement | null) => void) {
  const extrudeOpener = useRef<HTMLElement | null>(null);
  const holeOpener = useRef<HTMLElement | null>(null);
  const rememberOpener = useCallback((id: string) => {
    if (id !== 'extrude' && id !== 'thin-extrude' && id !== 'hole') return;
    const focused = document.activeElement;
    if (id === 'extrude' || id === 'thin-extrude') {
      extrudeOpener.current = focused instanceof HTMLElement && focused.matches('button')
        && !!focused.closest('nav[aria-label="Tools"], [aria-label="Browser"], .history') ? focused : null;
    } else {
      holeOpener.current = focused instanceof HTMLElement && focused.closest('nav[aria-label="Tools"]') ? focused : null;
    }
  }, []);
  const holeCloseFocus = useCallback((active: Active | null) => {
    if (active?.cmd.id !== 'hole') return;
    const opener = holeOpener.current;
    holeOpener.current = null;
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('nav[aria-label="Tools"]')) {
      document.activeElement.blur();
    }
    if (!document.activeElement?.closest('.hud')) return;
    const scope = openIntent.current;
    requestAnimationFrame(() => {
      if (openIntent.current !== scope || readActive() || document.activeElement !== document.body) return;
      if (opener?.isConnected && opener === document.activeElement) opener.blur();
    });
  }, [openIntent, readActive]);
  const restoreOpener = useCallback((active: Active | null) => {
    holeCloseFocus(active);
    if ((active?.cmd.id === 'extrude' || active?.cmd.id === 'thin-extrude') && document.activeElement?.closest('.hud')) {
      restoreEditorFocusAfterClose(extrudeOpener.current);
    }
  }, [holeCloseFocus, restoreEditorFocusAfterClose]);
  return { rememberOpener, restoreOpener, holeCloseFocus };
}

interface StudioFeatureEntry {
  launch: Parameters<typeof commandLaunchContext>[0];
  evaluated: StudioDoc;
  viewport: RefObject<ViewportHandle | null>;
  initial?: Values;
  rememberOpener(id: string): void;
  family: FilletType | null;
  prepareFillet(): void;
  join: { available: boolean; captureOwner(): () => boolean; readScope(): object | null };
}

const AUTO_ISO_PULL_COMMAND_IDS: ReadonlySet<string> = new Set([
  'extrude', 'thin-extrude', 'revolve', 'pipe', 'loft',
  'mounting-boss', 'lip-groove', 'snap-fit', 'snap-groove', 'keyhole-slot', 'captive-nut-slot', 'panel-cutout', 'cable-grommet', 'vent', 'web', 'plastic-rest', 'living-hinge', 'frame-base-plate', 'frame-lug', 'frame-clamp', 'frame-splice', 'frame-splice', 'cell-grid',
]);

const PICKED_FACE_NORMAL_COMMAND_IDS: ReadonlySet<string> = new Set([
  'mounting-boss', 'lip-groove', 'snap-fit', 'snap-groove', 'keyhole-slot', 'vent', 'web', 'plastic-rest', 'living-hinge', 'frame-base-plate', 'frame-lug', 'frame-clamp', 'cell-grid',
]);

/** Prepare a field command after the dispatcher admits its source and workspace. */
export function prepareStudioFeatureCommand({ launch, evaluated, viewport, initial, rememberOpener, family,
  prepareFillet, join }: StudioFeatureEntry): Active {
  const { command: rawCmd, ctx, doc, selection } = launch;
  const cmd = rawCmd.id === 'sheet-card-guide' ? wrapCardGuideCommandForSolid(rawCmd) : rawCmd;
  // Turn a head-on profile to show the direction of the pull.
  if (cmd.id === 'rib' || cmd === LINKED_INSET_EXTRUDE || AUTO_ISO_PULL_COMMAND_IDS.has(cmd.id)) {
    const [i] = pickedSketches(evaluated.nodes, selection.sketches), face = cmd.id === 'extrude' || cmd.id === 'thin-extrude' ? extrudeProfile(ctx) : null;
    const pickedFace = selection.faces.length === 1 ? ctx.bodies[selection.faces[0].body]?.mesh.faces[selection.faces[0].face] : null;
    const normal = cmd.id === 'rib' ? (ribAttachment(ctx)?.attachment.d ?? pickedFace?.normal ?? null)
      : PICKED_FACE_NORMAL_COMMAND_IDS.has(cmd.id) ? pickedFace?.normal ?? null
      : face ? planeOf(face.node).normal
      : i !== undefined
        ? planeOf(evaluated.nodes[i]?.kind === 'fit-mesh-section' ? resolveFitMeshSectionSketch(evaluated, i) : evaluated.nodes[i] as SketchNode).normal
        : null;
    const camera = viewport.current?.camera;
    if (normal && camera) {
      const forward = camera.basis().forward;
      const alignment = forward[0] * normal[0] + forward[1] * normal[1] + forward[2] * normal[2];
      if (Math.abs(alignment) > 0.95) viewport.current?.setView(cmd.id === 'rib' && normal[2] < 0 ? 'iso-bottom' : 'iso');
    }
  }
  const rawStartCtx = commandLaunchContext(launch);
  rememberOpener(cmd.id);
  if (family) {
    prepareFillet();
    return newFilletActive(family, rawStartCtx, initial, { expandBodyWide: cmd === FILLET_ALL_LAUNCHER });
  }

  // Issue #1163: Only explicit "Chamfer All" expands a selected body to all sharp edges;
  // default Chamfer launch starts with empty edge selection when no edges are picked yet.
  const chamferBodyWide = cmd === CHAMFER_ALL_LAUNCHER ? resolveBodyWideEdgeSelection(rawStartCtx) : null;
  let startCtx = chamferBodyWide
    ? { ...rawStartCtx, selection: { faces: [], edges: [...chamferBodyWide.edges], bodies: [] } }
    : (cmd.id === 'chamfer' && rawStartCtx.selection.edges.length === 0 && rawStartCtx.selection.faces.length === 0
        ? { ...rawStartCtx, selection: { faces: [], edges: [], bodies: [] } }
        : rawStartCtx);

  // Issue #1592: If the user pre-selected 2 faces before launching Replace Face, bind face[0] as the
  // target face on `startCtx` and immediately feed face[1] through `cmd.onPick` as the replacement face.
  let prePickedReplaceValues: Values | null = null;
  if (cmd.id === 'replace-face' && rawStartCtx.selection.faces.length === 2) {
    const [f0, f1] = rawStartCtx.selection.faces;
    const candidates: readonly [typeof f0, typeof f1][] = [[f0, f1], [f1, f0]];
    for (const [targetFace, refFace] of candidates) {
      const singleCtx = { ...rawStartCtx, selection: { faces: [targetFace], edges: [], bodies: [] } };
      if (!cmd.available(singleCtx).ok) continue;
      const baseVals = { ...(cmd.defaults?.(singleCtx) ?? {}), ...initial };
      const picked = cmd.onPick?.(singleCtx, baseVals, { face: refFace, edge: null });
      if (picked && typeof picked.error !== 'string') {
        startCtx = singleCtx;
        prePickedReplaceValues = picked as Values;
        break;
      }
      if (!prePickedReplaceValues) {
        startCtx = singleCtx;
      }
    }
  }

  const ownsModel = cmd.id === 'extrude' && join.available && isIndependentExtrudeJoinProfile(startCtx)
    ? join.captureOwner() : undefined;
  const values = prePickedReplaceValues ?? { ...(cmd.defaults?.(startCtx) ?? {}), ...initial };
  const selectedSketches = 'sketches' in startCtx.selection ? startCtx.selection.sketches : undefined;
  if (cmd.id === 'rail-revolve' && initial?.order === undefined && Array.isArray(selectedSketches) && selectedSketches.length === 2) {
    values.order = resolveDefaultRailRevolveOrder(startCtx.doc, selectedSketches);
  }
  if (cmd.id === 'vent' && initial?.x === undefined && initial?.y === undefined) {
    const clampedVent = clampVentDefaultsToFaceBounds(startCtx, values);
    Object.assign(values, clampedVent);
  }
  if (chamferBodyWide && initial?.distance === undefined && typeof values.distance === 'number' && Number.isFinite(values.distance)) {
    values.distance = computeSafeBodyEdgeRadius(chamferBodyWide.body, chamferBodyWide.edges, values.distance);
    if (typeof values.distance2 === 'number' && Number.isFinite(values.distance2) && initial?.distance2 === undefined) {
      values.distance2 = values.distance;
    }
  }
  if ((cmd.id === 'text' || cmd.id === 'text-relief') && initial?.text === undefined && values.text === '') {
    values.text = DEFAULT_HUD_TEXT;
  }
  if (cmd.id === 'offset-face' && viewport.current) {
    const view = offsetFaceLaunchView(cmd, startCtx, values, viewport.current.camera.basis().forward);
    if (view) viewport.current.setView(view);
  }
  const isFramePathMode = cmd.id === 'frame' && (values.skeleton === 'sketch' || values.skeleton === 'edges');
  return {
    cmd, values, preview: 'busy',
    ...(chamferBodyWide ? { seededFromBodyWide: true } : {}),
    ctx: ownsModel ? { ...startCtx, extrudeJoinLooks: { bodies: doc.bodies, nameOf: body => bodyName(doc, body) } } : { ...startCtx },
    ...(ownsModel ? { independentExtrude: { ownsModel, joinScope: () => ownsModel() ? join.readScope() : null } } : {}),
    ...((cmd.place && !isFramePathMode) || cmd.id === PLACE_ON_FACE ? { placing: true } : {}),
  };
}
