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
import { wrapCoilCommand } from './coilHistoryEdit';
import { humanizeFaceName } from './humanizeEntityIds';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { refusal } from '@barocss/cad-model/engine';
import type { Command, Ctx } from '@barocss/cad-model/app';

function computeTextReliefFaceDefaults(ctx: Ctx, values: Values): { x: number; y: number } | null {
  const fSel = ctx.selection.faces[0];
  if (!fSel) return null;
  const body = ctx.bodies[fSel.body];
  const face = body?.mesh.faces[fSel.face];
  if (!body || !face) return null;
  const { positions, faceOfVertex } = body.mesh;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, count = 0;
  for (let i = 0; i < faceOfVertex.length; i++) {
    if (faceOfVertex[i] !== fSel.face) continue;
    const x = positions[3 * i];
    const y = positions[3 * i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    count++;
  }
  if (count < 3 || !Number.isFinite(minX) || !(maxX > minX) || !(maxY > minY)) {
    const c = face.centroid;
    if (!c) return null;
    return { x: Math.round(c[0] * 10) / 10, y: Math.round(c[1] * 10) / 10 };
  }
  const size = typeof values.size === 'number' && Number.isFinite(values.size) && values.size > 0 ? values.size : 10;
  const textLen = typeof values.text === 'string' && values.text.length > 0 ? values.text.length : DEFAULT_HUD_TEXT.length;
  const estWidth = Math.min(maxX - minX - 2, textLen * size * 0.56);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const x = Math.round(Math.max(minX + 1.5, Math.min(maxX - 1.5, cx - estWidth * 0.5)) * 10) / 10;
  const y = Math.round(Math.max(minY + 1.5, Math.min(maxY - 1.5, cy - size * 0.35)) * 10) / 10;
  return { x, y };
}

function detectCylinderAxisLabel(ctx: Ctx): string {
  const fSel = ctx.selection.faces[0];
  const face = fSel ? ctx.bodies[fSel.body]?.mesh.faces[fSel.face] : undefined;
  const cylAxis = (face?.exact as { kind?: string; a?: readonly [number, number, number] } | undefined)?.kind === 'cylinder'
    ? (face?.exact as { a?: readonly [number, number, number] }).a
    : undefined;
  if (cylAxis) {
    const ax = Math.abs(cylAxis[0]);
    const ay = Math.abs(cylAxis[1]);
    const az = Math.abs(cylAxis[2]);
    if (az >= ax && az >= ay) return cylAxis[2] >= 0 ? '+Z' : '−Z';
    if (ay >= ax && ay >= az) return cylAxis[1] >= 0 ? '+Y' : '−Y';
    return cylAxis[0] >= 0 ? '+X' : '−X';
  }
  return '+Z';
}

function wrapCylindricalWrapCommand(base: Command): Command {
  return {
    ...base,
    fields: (ctx, values) => {
      const locale = loadStudioLocale();
      const raw = base.fields?.(ctx, values) ?? [];
      return [
        {
          key: 'wrapMode',
          label: studioT(locale, 'hud.cylWrap.operation'),
          kind: 'choice' as const,
          options: [
            { value: 'emboss', label: studioT(locale, 'plastic.textRelief.emboss') },
            { value: 'deboss', label: studioT(locale, 'plastic.textRelief.deboss') },
          ],
        },
        ...raw,
      ];
    },
    defaults: (ctx) => ({
      ...(base.defaults?.(ctx) ?? {}),
      wrapMode: 'emboss',
    }),
    steps: (ctx, values) => {
      const locale = loadStudioLocale();
      const axis = detectCylinderAxisLabel(ctx);
      const raw = base.steps?.(ctx, values) ?? [];
      return raw.map(step => {
        if (step.label === 'Region') {
          const isOriginal = /original/i.test(step.text);
          return {
            ...step,
            text: studioT(locale, isOriginal ? 'hud.cylWrap.axisRegionOriginal' : 'hud.cylWrap.axisRegion', { axis }),
          };
        }
        return step;
      });
    },
    build: (ctx, values) => {
      if (values.wrapMode === 'deboss') {
        throw refusal('VALUE', studioT(loadStudioLocale(), 'hud.cylWrap.debossUnsupported'));
      }
      const { wrapMode: _wrapMode, ...forward } = values;
      void _wrapMode;
      return base.build!(ctx, forward);
    },
  };
}

function wrapThreePointPlaneCommand(base: Command): Command {
  return {
    ...base,
    fields: (ctx, values) => {
      const raw = base.fields?.(ctx, values) ?? [];
      return raw.map(field => {
        if (field.kind !== 'choice' || !Array.isArray(field.options)) return field;
        if (field.key !== 'p1Source' && field.key !== 'p2Source' && field.key !== 'p3Source') return field;
        return {
          ...field,
          options: field.options.map(opt => {
            if (typeof opt.value === 'string' && opt.value.startsWith('edge-end:')) {
              return { ...opt, label: humanizeFaceName(opt.value, ctx.doc) };
            }
            return opt;
          }),
        };
      });
    },
    defaults: (ctx) => {
      const baseDefaults = base.defaults?.(ctx) ?? {};
      const allFields = base.fields?.(ctx, baseDefaults) ?? [];
      const p1Field = allFields.find(f => f.key === 'p1Source');
      const candidates = (p1Field && p1Field.kind === 'choice' && Array.isArray(p1Field.options))
        ? p1Field.options.filter(o => typeof o.value === 'string' && o.value !== 'custom')
        : [];
      const pickDistinct = (existing: unknown, used: Set<string>, fallbackIdx: number): string => {
        if (typeof existing === 'string' && existing !== 'custom' && !used.has(existing)) {
          used.add(existing);
          return existing;
        }
        const unique = candidates.find(o => !used.has(String(o.value)));
        if (unique) {
          used.add(String(unique.value));
          return String(unique.value);
        }
        const idxCand = candidates[fallbackIdx];
        if (idxCand && !used.has(String(idxCand.value))) {
          used.add(String(idxCand.value));
          return String(idxCand.value);
        }
        return 'custom';
      };
      const used = new Set<string>();
      // Prefer geometrically distinct vertex keys (different edge ends / distinct edges) so launch never pre-fails with P1 == P2 (#1763).
      const p1Source = pickDistinct(baseDefaults.p1Source, used, 0);
      const p2Source = pickDistinct(baseDefaults.p2Source, used, 1);
      const p3Source = pickDistinct(baseDefaults.p3Source, used, 2);
      return {
        ...baseDefaults,
        p1Source,
        p2Source,
        p3Source,
      };
    },
  };
}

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
  const cmd = rawCmd.id === 'sheet-card-guide'
    ? wrapCardGuideCommandForSolid(rawCmd)
    : rawCmd.id === 'cylindrical-wrap'
      ? wrapCylindricalWrapCommand(rawCmd)
      : rawCmd.id === 'three-point-plane'
        ? wrapThreePointPlaneCommand(rawCmd)
        : rawCmd.id === 'coil'
          ? wrapCoilCommand(rawCmd)
          : rawCmd.id === 'reverse-surface'
            ? {
                ...rawCmd,
                handles: (c: Ctx) => {
                  const bIdx = c.selection?.bodies?.[0];
                  const fSel = c.selection?.faces?.[0];
                  const body = fSel ? c.bodies[fSel.body] : (bIdx !== undefined ? c.bodies[bIdx] : c.bodies.find(b => Boolean(b.sheet)));
                  if (!body?.mesh?.faces?.length) return [];
                  const face = fSel ? body.mesh.faces[fSel.face] : body.mesh.faces[0];
                  if (!face) return [];
                  const n = face.normal ?? [0, 0, 1];
                  const len = Math.hypot(n[0], n[1], n[2]) || 1;
                  return [{
                    key: 'flipPreview',
                    at: [face.centroid[0], face.centroid[1], face.centroid[2]] as [number, number, number],
                    dir: [n[0] / len, n[1] / len, n[2] / len] as [number, number, number],
                    step: 1,
                  }];
                },
              }
            : rawCmd;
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
  const rawStartCtxBase = commandLaunchContext(launch);
  // Clear stale unrelated face selections when launching 3-point plane so banners never blame e.g. `Cylinder 1 · Side 1` (#1763).
  const rawStartCtx = cmd.id === 'three-point-plane' && rawStartCtxBase.selection.faces.length > 0 && (rawStartCtxBase.selection.vertices?.length ?? 0) === 0
    ? { ...rawStartCtxBase, selection: { ...rawStartCtxBase.selection, faces: [] } }
    : rawStartCtxBase;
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
  if (cmd.id === 'mirror' && initial?.result === undefined) {
    const selBodyIndices = startCtx.selection.bodies ?? [];
    const targetBodies = selBodyIndices.length > 0
      ? selBodyIndices.map(i => startCtx.bodies[i]).filter(Boolean)
      : startCtx.bodies;
    if (targetBodies.some(b => Boolean(b?.sheet) || b?.topology?.kind === 'sheet')) {
      values.result = 'separate';
    }
  }
  if (cmd.id === 'vent' && initial?.x === undefined && initial?.y === undefined) {
    const clampedVent = clampVentDefaultsToFaceBounds(startCtx, values);
    Object.assign(values, clampedVent);
  }
  if (cmd.id === 'direct-move-edge') {
    if (initial?.dx === undefined) values.dx = 0;
    if (initial?.dy === undefined) values.dy = 0;
    if (initial?.dz === undefined) values.dz = 0;
    if (initial?.distance === undefined) values.distance = 0;
    if (initial?.angle === undefined) values.angle = 0;
    if (initial?.autoReblend === undefined) values.autoReblend = 'yes';
  }
  if (cmd.id === 'untrim-surface' && initial?.mode === undefined) {
    const selBody = startCtx.selection.bodies[0] !== undefined
      ? startCtx.bodies[startCtx.selection.bodies[0]]
      : startCtx.selection.faces[0]
        ? startCtx.bodies[startCtx.selection.faces[0].body]
        : startCtx.bodies.find(b => Boolean(b.sheet));
    const hasInnerHoleLoop = Boolean(
      selBody?.mesh?.faces?.some(f => Array.isArray((f as unknown as { innerLoops?: unknown[] }).innerLoops) && (f as unknown as { innerLoops: unknown[] }).innerLoops.length > 0),
    ) || Boolean(
      selBody && ((selBody.mesh as unknown as { boundaryLoops?: unknown[] }).boundaryLoops?.length ?? 0) > 1,
    ) || Boolean(
      selBody?.mesh?.edges?.some(e => e.boundary && !e.straight),
    );
    if (!hasInnerHoleLoop) {
      values.mode = 'all';
    }
  }
  if (cmd.id === 'extend-surface' && initial?.side === undefined) {
    const selBody = startCtx.selection.bodies[0] !== undefined
      ? startCtx.bodies[startCtx.selection.bodies[0]]
      : startCtx.selection.faces[0]
        ? startCtx.bodies[startCtx.selection.faces[0].body]
        : startCtx.bodies.find(b => Boolean(b.sheet));
    const selNode = selBody?.ref ? startCtx.doc.nodes[selBody.ref.node] : undefined;
    if (selNode?.kind === 'ruled-surface') {
      values.side = 'v-max';
    }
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
  if (cmd.id === 'text-relief' && initial?.x === undefined && initial?.y === undefined) {
    const faceBaseline = computeTextReliefFaceDefaults(startCtx, values);
    if (faceBaseline) {
      values.x = faceBaseline.x;
      values.y = faceBaseline.y;
    }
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
