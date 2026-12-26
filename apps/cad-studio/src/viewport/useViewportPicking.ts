import type { MeshCircleHit } from '../app/useMeshCircleMeasurement';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { RevolveAxisHit } from '../app/revolveAxisPick';
import { useCallback, type Dispatch, type SetStateAction, type RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { FriendlyError } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import { selectedBodies, type Selection, type Values } from '@barocss/cad-model/app';
import { sweepPath } from '@barocss/cad-model/app';
import { edgeChain } from '@barocss/cad-model/app/edgeChain';
import { pivotFaceCommand } from '@barocss/cad-model/app/pivotFaceCommand';
import type { MeasurePick } from '@barocss/cad-model/app';
import type { useAssembly } from '../assembly/useAssembly';
import type { ExtrudeEndHit } from '../app/extrudeEndFace';
import type { Active } from '../app/commandState';
import {
  isMultiProfileCommand,
  isMultiRegionCommand,
  isMultiTargetPickCommand,
  resolveActiveProfilePick,
  toggleProfileRegionSelection,
  toggleShellOpenFaceSelection,
} from '../app/commandFirstProfile';
import { isFrameMemberBody } from '../app/frameStudioCommands';
import { resolveSheetCornerReliefSnappedCtx } from '../app/directFaceRevolve';
import { emptySel } from '../app/studioConstants';
import type { createValueStore } from '../state/valueStore';
import { planeFromFace, type Section } from './sectionView';
import { bindMidpointPick } from '../app/midpointSketch';
import { captureMeasureTarget, capturePlacedMeasureFace, readMeasureTarget, sameMeasureOccurrence, type MeasureTarget, type PlacedMeasureSource } from '../app/measureTargets';
import { bindNativeVertexPick } from './vertexPick';
import type { SectionPick } from './useSectionSelection';
import type { ScenePickingActions } from './sceneSelection';
import { applyLassoSelectionUpdate, type LassoEnclosedResult, type LassoSelectionMode } from './lassoSelection';
import type { SelectOtherCandidate } from './selectOther';
import { resolveEdgeRepeatedClick } from './edgeRapidClickGuard';

export type ModelPickFilter = 'all' | 'face' | 'edge' | 'vertex' | 'body';

/**
 * Re-pick a curved (cylindrical / spherical / conical) face while the Hole HUD is active (#1193).
 * Preserves concentric snapping when the active hole targets a planar face; otherwise forwards the
 * newly clicked 3D surface `hit.point` into `ctx.pick` and resets local curved offsets (`angleDeg`, `x`, `y`).
 */
export function retargetActiveCurvedHolePick(
  cur: Active,
  hit: { face?: { body: number; face: number } | null; point: Vec3 | null },
): { selection: Selection; pick: Vec3 | null; ctx: Active['ctx']; values: Values } | { error: string } | null {
  if (cur.cmd.id !== 'hole' || !hit.face) return null;
  const currentFace = cur.ctx.selection.faces[0];
  const currentMeshFace = currentFace ? cur.ctx.bodies[currentFace.body]?.mesh.faces[currentFace.face] : undefined;
  if (currentMeshFace?.kind === 'plane') return null;
  const pickedMeshFace = cur.ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
  if (!pickedMeshFace || pickedMeshFace.kind !== 'curved') return null;
  const nextSelection: Selection = { ...emptySel, faces: [hit.face] };
  const nextCtx: Active['ctx'] = { ...cur.ctx, selection: nextSelection, pick: hit.point ?? undefined };
  const avail = cur.cmd.available(nextCtx);
  if (!avail.ok) return { error: avail.reason };
  const nextDefaults = cur.cmd.defaults ? cur.cmd.defaults(nextCtx) : {};
  return {
    selection: nextSelection,
    pick: hit.point,
    ctx: nextCtx,
    values: { ...nextDefaults, ...cur.values, angleDeg: 0, x: 0, y: 0 },
  };
}

/**
 * Re-pick or accumulate sheet-metal edges while `sheet-corner-relief` or `sheet-path-flange`
 * is active (#1651):
 * - `sheet-corner-relief`: rebinds the newly clicked edge (e.g. after clearing the Corner slot).
 * - `sheet-path-flange`: toggles/accumulates connected edges on the same sheet body on plain
 *   click without requiring Shift.
 */
export function retargetActiveSheetEdgePick(
  cur: Active,
  edge: { body: number; edge: number },
): { selection: Selection; ctx: Active['ctx']; values: Values; preview: 'busy' | 'input' } | { error: string } | null {
  if (cur.cmd.id === 'sheet-corner-relief') {
    const rawSelection: Selection = { ...emptySel, edges: [edge] };
    const rawCtx: Active['ctx'] = { ...cur.ctx, selection: rawSelection };
    const snappedCtx = resolveSheetCornerReliefSnappedCtx(rawCtx);
    const nextSelection = snappedCtx.selection;
    const nextCtx: Active['ctx'] = { ...cur.ctx, selection: nextSelection };
    const avail = cur.cmd.available(nextCtx);
    if (!avail.ok) return { error: avail.reason };
    const nextDefaults = cur.cmd.defaults ? cur.cmd.defaults(nextCtx) : {};
    return {
      selection: nextSelection,
      ctx: nextCtx,
      values: { ...nextDefaults, ...cur.values },
      preview: 'busy',
    };
  }
  if (cur.cmd.id === 'sheet-path-flange') {
    const body = cur.ctx.bodies[edge.body];
    if (!body?.sheet) return { error: 'Pick connected edges on a sheet-metal body.' };
    const prevEdges = cur.ctx.selection.edges;
    const sameBody = prevEdges.length > 0 && prevEdges[0].body === edge.body;
    const baseEdges = sameBody ? prevEdges : [];
    const exists = baseEdges.some(e => e.body === edge.body && e.edge === edge.edge);
    const nextEdges = exists
      ? baseEdges.filter(e => !(e.body === edge.body && e.edge === edge.edge))
      : [...baseEdges, edge];
    const nextSelection: Selection = { ...emptySel, edges: nextEdges };
    const nextCtx: Active['ctx'] = { ...cur.ctx, selection: nextSelection };
    const avail = cur.cmd.available(nextCtx);
    const nextDefaults = avail.ok && cur.cmd.defaults ? cur.cmd.defaults(nextCtx) : {};
    return {
      selection: nextSelection,
      ctx: nextCtx,
      values: avail.ok ? { ...nextDefaults, ...cur.values } : cur.values,
      preview: avail.ok ? 'busy' : 'input',
    };
  }
  return null;
}

/**
 * Pure selection transition for a viewport face/edge pick (#398, #1151).
 * - Additive (`Shift+click`) on empty background keeps the existing selection instead of resetting.
 * - Explicit `vertex` filter rejects face/edge clicks (vertex hits are handled prior to face/edge fallback).
 * - Explicit `face` filter always toggles/accumulates faces cleanly.
 * - When already building a multi-face selection (e.g. Loft / Blend), prefers `hit.face` over a nearby rim `hit.edge`.
 */
export function applyModelPickSelection(
  prev: Selection,
  hit: { readonly face: { body: number; face: number } | null; readonly edge: { body: number; edge: number } | null },
  additive: boolean,
  pickFilter: ModelPickFilter,
): Selection {
  if (pickFilter === 'vertex') return additive ? prev : emptySel;
  if (!hit.face && !hit.edge) return additive ? prev : emptySel;
  if (pickFilter === 'body') {
    const b = hit.face?.body ?? hit.edge!.body;
    const list = selectedBodies(prev);
    return { faces: [], edges: [], bodies: additive ? (list.includes(b) ? list.filter(x => x !== b) : [...list, b]) : [b] };
  }
  const toggle = <T,>(list: T[], x: T, same: (a: T, b: T) => boolean) =>
    list.some(y => same(x, y)) ? list.filter(y => !same(x, y)) : [...list, x];
  if (pickFilter === 'edge') {
    if (!hit.edge) return additive ? prev : emptySel;
    if (additive) {
      return { ...emptySel, faces: prev.faces, edges: toggle(prev.edges, hit.edge, (a, b) => a.body === b.body && a.edge === b.edge) };
    }
    return { faces: [], edges: [hit.edge], bodies: [] };
  }
  if (pickFilter === 'face') {
    if (!hit.face) return additive ? prev : emptySel;
    if (additive) {
      return { ...emptySel, faces: toggle(prev.faces, hit.face, (a, b) => a.body === b.body && a.face === b.face), edges: prev.edges };
    }
    return { faces: [hit.face], edges: [], bodies: [] };
  }
  if (additive) {
    if (!prev.bodies.length) {
      if (hit.face && prev.faces.length > 0 && prev.edges.length === 0) {
        return { ...emptySel, faces: toggle(prev.faces, hit.face, (a, b) => a.body === b.body && a.face === b.face), edges: prev.edges };
      }
      if (hit.edge) return { ...emptySel, faces: prev.faces, edges: toggle(prev.edges, hit.edge, (a, b) => a.body === b.body && a.edge === b.edge) };
      return { ...emptySel, faces: toggle(prev.faces, hit.face!, (a, b) => a.body === b.body && a.face === b.face), edges: prev.edges };
    }
    const b = hit.face?.body ?? hit.edge!.body;
    const list = selectedBodies(prev);
    return { faces: [], edges: [], bodies: list.includes(b) ? list.filter(x => x !== b) : [...list, b] };
  }
  return hit.edge ? { faces: [], edges: [hit.edge], bodies: [] } : { faces: [hit.face!], edges: [], bodies: [] };
}

export interface ViewportMenu {
  at: { x: number; y: number };
  selection: Selection;
  title: string;
  viewOnly?: true;
  instanceId?: string;
  measureSource?: { doc: StudioDoc; target: MeasureTarget };
  selectOtherCandidates?: SelectOtherCandidate[];
}

export function useViewportPicking({ meshCirclePick, doc, modelUnavailable, nativeVertexReady, nativePlanePickState, sectionPickRef, sectionVertexPick, activeStore, pendingInputPickIdRef, pendingInputPickMultiRef, setActive, measure, assembly, sectionRef, sectionFacePickRef, viewBodiesRef,
  sectionBoxRef, setSection, setSectionFacePick, setToast, activeRef, halvesShownRef, setPick, setInstanceSel, setSelection,
  directSel, setDirectSel, setMeasure, measureNativeReady, measureInstances, placedMeasureContextReady, pickFilterRef, onFilletPick, onReferenceFacePick, onRevolveAxisPick, onTransformFacePick, onPickSketchPlaneFace, onDoubleClickInstance, onDoubleClickFaceEdit, retargetSweep, scene }: {
  meshCirclePick?: RefObject<((hit: MeshCircleHit) => boolean) | null>;
  pendingInputPickIdRef?: RefObject<string | null>;
  pendingInputPickMultiRef?: RefObject<boolean>;
  retargetSweep(input: { profile: number } | { path: string }): boolean;
  onReferenceFacePick(hit: ExtrudeEndHit, blocked: boolean): boolean;
  onRevolveAxisPick(hit: RevolveAxisHit, blocked: boolean): boolean;
  onTransformFacePick(hit: ExtrudeEndHit, blocked: boolean): boolean;
  onPickSketchPlaneFace?(face: { body: number; face: number }): boolean;
  onDoubleClickInstance?(id: string, bodyIndex?: number): void;
  onDoubleClickFaceEdit?(face: { body: number; face: number }): void;
  onFilletPick?(hit: { face: { body: number; face: number } | null; edge: { body: number; edge: number } | null; instance?: string; sourceResolved?: boolean }, additive: boolean): boolean;
  sectionPickRef: RefObject<SectionPick>;
  sectionVertexPick?: RefObject<{ pick(hit: { vertex?: { body: number; at: Vec3 } }): boolean }>;
  nativePlanePickState: RefObject<{ midpointReady: boolean; insetReady: boolean }>;
  doc: StudioDoc; modelUnavailable: boolean; nativeVertexReady: boolean; activeStore: ReturnType<typeof createValueStore<Active | null>>;
  setActive: Dispatch<SetStateAction<Active | null>>; measure: MeasureTarget[] | null; assembly: ReturnType<typeof useAssembly>;
  sectionRef: RefObject<Section | null>; sectionFacePickRef: RefObject<number | null>; viewBodiesRef: RefObject<BodyResult[]>;
  sectionBoxRef: RefObject<{ min: Vec3; max: Vec3 }>; setSection: Dispatch<SetStateAction<Section | null>>;
  setSectionFacePick: Dispatch<SetStateAction<number | null>>; setToast(notice: FriendlyError): void;
  activeRef: RefObject<Active | null>; halvesShownRef: RefObject<boolean>; setPick: Dispatch<SetStateAction<Vec3 | null>>;
  setInstanceSel: Dispatch<SetStateAction<string[]>>; setSelection: Dispatch<SetStateAction<Selection>>;
  directSel: readonly string[];
  setDirectSel: Dispatch<SetStateAction<string[]>>; setMeasure: Dispatch<SetStateAction<MeasureTarget[] | null>>;
  measureNativeReady: RefObject<boolean>;
  measureInstances: RefObject<ReadonlyMap<string, PlacedMeasureSource>>;
  placedMeasureContextReady(): boolean;
  pickFilterRef: RefObject<ModelPickFilter>;
  scene: {
    active: Active | null;
    section: Section | null;
    sketch: boolean;
    rendering?: boolean;
    bodies: BodyResult[];
    commandDoc: StudioDoc;
    selection: Selection;
    instanceSelection?: readonly string[];
    setMenu(menu: ViewportMenu): void;
    openSelectOther?(at: { x: number; y: number }, candidates: SelectOtherCandidate[], additive: boolean): void;
  };
}) {
  const onPick = useCallback((hit: RevolveAxisHit & { face: { body: number; face: number } | null; edge: { body: number; edge: number } | null; edgeMesh?: BodyResult['mesh']; faceMesh?: BodyResult['mesh']; point: Vec3 | null; direct?: string; instance?: string; instanceFace?: { body: number; face: number }; instanceMesh?: BodyResult['mesh']; instanceCap?: { body: number }; vertex?: { body: number; at: Vec3 } }, additive: boolean) => {
    if (meshCirclePick?.current?.(hit)) return;
    if (modelUnavailable || sectionVertexPick?.current?.pick(hit)) return;
    const blocked = !!sectionRef.current || halvesShownRef.current;
    if (!blocked && hit.direct && retargetSweep({ path: hit.direct })) return;
    if (onReferenceFacePick(hit, blocked) || onRevolveAxisPick(hit, blocked) || onTransformFacePick(hit, blocked)) return;
    // Family and Chamfer attempts retire queued Apply even when an instance was removed or hidden.
    const activeNow = activeStore.get();
    if (!blocked && !activeNow && !measure && hit.face && onPickSketchPlaneFace?.(hit.face)) return;
    if (activeNow?.fillet || activeNow?.cmd.id === 'chamfer') {
      let filletHit: typeof hit & { sourceResolved?: boolean } = hit;
      if (sectionRef?.current && !hit.instance) {
        const target = sectionPickRef?.current?.(hit);
        if (target?.cap) return;
        if (target?.edge || target?.face) {
          filletHit = { ...hit, face: target.face, edge: target.edge, sourceResolved: true };
        }
      }
      if (onFilletPick?.(filletHit, additive)) return;
    }
    // (The section view shows cut copies of the bodies: picks wait until it is closed.)
    // (G19: a face for a section plane — its plane, the material behind it kept.)
    if (sectionRef.current && sectionFacePickRef.current !== null && hit.face) {
      const i = sectionFacePickRef.current, target = sectionPickRef.current(hit);
      const f = target.face && scene.bodies[target.face.body]?.mesh.faces[target.face.face];
      if (f && f.kind === 'plane') { const q = planeFromFace(f, sectionBoxRef.current); setSection(sc => sc && { ...sc, planes: sc.planes.map((p, j) => j === i ? q : p) }); setSectionFacePick(null); }
      else {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'pick.notFlatFaceTitle'), hint: studioT(locale, 'pick.notFlatFaceHint'), detail: '' });
      }
      return;
    }
    if (hit.instance?.includes('/') && !activeStore.get() && !measure && !sectionRef.current && !assembly.draft) {
      const [hostId, leafId] = hit.instance.split('/');
      const host = doc.instances?.find(inst => inst.id === hostId && !inst.hidden && !inst.ghost);
      if (host?.doc.instances?.some(inst => inst.id === leafId && !inst.hidden && !inst.ghost)) {
        setPick(null); setInstanceSel([hit.instance]); setSelection(emptySel); setDirectSel([]);
      }
      return;
    }
    const validInstance = !!hit.instance && !!doc.instances?.some(inst => inst.id === hit.instance && !inst.hidden && !inst.ghost);
    if (hit.instance && !validInstance) return;
    if (sectionRef.current && !validInstance) {
      if (activeRef.current || hit.direct) return;
      const target = sectionPickRef.current(hit);
      if (!target.face && !target.edge) {
        if (!additive) { setSelection(emptySel); setPick(null); setDirectSel([]); setInstanceSel([]); }
        return;
      }
      hit = { ...hit, face: target.face, edge: target.edge, vertex: undefined };
    }
    // (G6: while the mould's halves show, picks reach only them — none here.)
    if (halvesShownRef.current && !activeRef.current) return;
    const cur = activeStore.get();
    if (cur) {
      if (isMultiProfileCommand(cur.cmd.id) && hit.face) {
        const prevFaces = cur.ctx.selection.faces;
        const exists = prevFaces.some(f => f.body === hit.face!.body && f.face === hit.face!.face);
        const nextFaces = exists
          ? prevFaces.filter(f => !(f.body === hit.face!.body && f.face === hit.face!.face))
          : [...prevFaces, hit.face];
        const nextSelection: Selection = {
          ...emptySel,
          faces: nextFaces,
          ...(cur.ctx.selection.sketches?.length ? { sketches: cur.ctx.selection.sketches } : {}),
        };
        const nextCtx = { ...cur.ctx, selection: nextSelection };
        const avail = cur.cmd.available(nextCtx);
        const nextDefaults = avail.ok && cur.cmd.defaults ? cur.cmd.defaults(nextCtx) : {};
        setSelection(nextSelection);
        setActive(a => (a === cur
          ? {
              ...a,
              ctx: nextCtx,
              values: avail.ok ? { ...nextDefaults, ...a.values } : a.values,
              preview: avail.ok ? 'busy' : 'input',
              error: undefined,
            }
          : a));
        return;
      }
      if (cur.cmd.id === 'shell' && hit.face) {
        const pickedBodies = selectedBodies(cur.ctx.selection);
        const targetBody = pickedBodies[0] ?? hit.face.body;
        let nextSelection = toggleShellOpenFaceSelection(cur.ctx.selection, targetBody, hit.face);
        // When no open faces have been picked yet and the user clicks a face on a different body,
        // retarget shell to that clicked body instead of silently stalling at Open faces: 0 (#1987).
        if (!nextSelection && cur.ctx.selection.faces.length === 0) {
          nextSelection = toggleShellOpenFaceSelection(emptySel, hit.face.body, hit.face);
        }
        if (nextSelection) {
          const nextCtx = { ...cur.ctx, selection: nextSelection };
          const avail = cur.cmd.available(nextCtx);
          if (!avail.ok) {
            setToast({ title: studioT(loadStudioLocale(), 'pick.notThatOneTitle', { label: cur.cmd.label }), hint: avail.reason, detail: '' });
            return;
          }
          const nextDefaults = cur.cmd.defaults ? cur.cmd.defaults(nextCtx) : {};
          setSelection(nextSelection);
          setActive(a => (a === cur ? { ...a, ctx: nextCtx, values: { ...nextDefaults, ...a.values }, preview: 'busy', error: undefined } : a));
          return;
        }
        setToast({
          title: studioT(loadStudioLocale(), 'pick.notThatOneTitle', { label: cur.cmd.label }),
          hint: studioT(loadStudioLocale(), 'hud.shell.openFacesEmptyHint'),
          detail: '',
        });
        return;
      }
      if (cur.cmd.id === 'transform-face' && hit.face) {
        // Allow plain-click and Shift-click multi-face accumulation on the same body
        // so hollow cylindrical bosses (outer wall + top ring + inner bore) move together (#1729).
        const prevFaces = cur.ctx.selection.faces;
        const targetBody = prevFaces[0]?.body ?? hit.face.body;
        if (hit.face.body !== targetBody) {
          if (prevFaces.length > 0) {
            return;
          }
        }
        const exists = prevFaces.some(f => f.body === hit.face!.body && f.face === hit.face!.face);
        const nextFaces = exists
          ? prevFaces.filter(f => !(f.body === hit.face!.body && f.face === hit.face!.face))
          : [...prevFaces, hit.face];
        if (nextFaces.length === 0) return;
        const nextSelection: Selection = { ...emptySel, faces: nextFaces };
        const nextCtx = { ...cur.ctx, selection: nextSelection };
        setSelection(nextSelection);
        setActive(a => (a === cur ? { ...a, ctx: nextCtx, preview: 'busy', error: undefined } : a));
        return;
      }
      if (cur.cmd.id === 'hole' && hit.face) {
        const retarget = retargetActiveCurvedHolePick(cur, hit);
        if (retarget) {
          if ('error' in retarget) {
            setToast({ title: studioT(loadStudioLocale(), 'pick.notThatOneTitle', { label: cur.cmd.label }), hint: retarget.error, detail: '' });
            return;
          }
          setPick(retarget.pick);
          setSelection(retarget.selection);
          setActive(a => (a === cur ? { ...a, ctx: retarget.ctx, values: retarget.values, preview: 'busy', error: undefined } : a));
          return;
        }
      }
      if ((cur.cmd.id === 'sheet-corner-relief' || cur.cmd.id === 'sheet-path-flange') && hit.edge) {
        const retarget = retargetActiveSheetEdgePick(cur, hit.edge);
        if (retarget) {
          if ('error' in retarget) {
            setToast({ title: studioT(loadStudioLocale(), 'pick.notThatOneTitle', { label: cur.cmd.label }), hint: retarget.error, detail: '' });
            return;
          }
          setSelection(retarget.selection);
          setActive(a => (a === cur ? { ...a, ctx: retarget.ctx, values: retarget.values, preview: retarget.preview, error: undefined } : a));
          return;
        }
      }
      // A command that takes a pick (a revolve's axis edge) gets the click; others ignore it. (R1d: its values as they are
      // now, from the store.)
      if (!cur.cmd.onPick) return;
      const r = cur.cmd.onPick(cur.ctx, cur.values, {
        face: hit.face,
        edge: hit.edge,
        vertex: hit.vertex ?? null,
        additive,
        instance: validInstance ? hit.instance : undefined,
        instanceFace: validInstance ? (hit.instanceFace ?? null) : null,
      });
      if (!r) return;
      if ('error' in r && typeof r.error === 'string' && Object.keys(r).length === 1) { setToast({ title: studioT(loadStudioLocale(), 'pick.notThatOneTitle', { label: cur.cmd.label }), hint: r.error, detail: '' }); return; }
      setActive(a => a && { ...a, values: r as Values, preview: 'busy' }); return;
    }
    const addMeasurement = (target: MeasureTarget, root: readonly BodyResult[]) => {
      setMeasure(current => {
        if (!current?.length) return [target];
        const missing = current.findIndex(previous => {
          if (!previous.occurrence) return !readMeasureTarget(previous, doc, root);
          const part = measureInstances.current.get(previous.occurrence.id);
          return !part || !sameMeasureOccurrence(previous.occurrence, part.inst) || part.hidden.has(previous.body) || !readMeasureTarget(previous, doc, part.bodies);
        });
        if (missing >= 0) return current.map((previous, index) => index === missing ? target : previous);
        return current.length >= 2 ? [target] : [...current, target];
      });
    };
    if (measure && validInstance && !assembly.draft) {
      const target = hit.instanceFace && capturePlacedMeasureFace(hit.instanceFace, doc, measureInstances.current.get(hit.instance!));
      if (!target) {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'pick.placedFaceUnavailableTitle'), hint: studioT(locale, 'pick.placedFaceUnavailableHint'), detail: '' });
        return;
      }
      addMeasurement(target, scene.bodies);
      return;
    }
    if (validInstance && !hit.instanceFace) {
      setPick(null); setInstanceSel([hit.instance!]); setSelection(emptySel); setDirectSel([]);
      if (hit.instanceCap) {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'pick.instanceSelectedTitle'), hint: studioT(locale, 'pick.instanceSelectedHint'), detail: '' });
      }
      return; // A generated cap or unknown face never enters native mate-face picking.
    }
    if (assembly.pick(hit)) return;
    setPick(hit.point);
    if (hit.direct) {
      const id = hit.direct;
      setDirectSel(prev => additive ? (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]) : [id]);
      const keepProfile = !additive && typeof sweepPath(doc, [id]) !== 'string';
      setSelection(previous => keepProfile && previous.sketches?.length === 1 && !previous.profileRegions?.indices.length
        ? { ...emptySel, sketches: previous.sketches } : emptySel);
      setInstanceSel([]); return;
    }
    if (hit.instance) {
      const id = hit.instance;
      const bodyIdx = hit.instanceFace?.body;
      setInstanceSel(prev => {
        if (scene.rendering && bodyIdx !== undefined) {
          const token = `${id}#${bodyIdx}`;
          if (prev.some(s => s.startsWith(`${id}#`))) {
            if (additive) return prev.includes(token) ? prev.filter(s => s !== token) : [...prev, token];
            return [token];
          }
        }
        return [id];
      });
      setSelection(emptySel); setDirectSel([]); return;
    }
    const pendingPickCmdId = pendingInputPickIdRef?.current;
    const isFrameMemberMultiPick = pendingPickCmdId === 'gusset' || pendingPickCmdId === 'frame-miter';
    const effectiveAdditive = additive || Boolean(pendingInputPickMultiRef?.current || isMultiTargetPickCommand(pendingPickCmdId));
    if (!effectiveAdditive) { setDirectSel([]); setInstanceSel([]); }
    if (measure) {
      if (!hit.face && !hit.edge && !hit.vertex) return;
      const p: MeasurePick = hit.vertex ? { body: hit.vertex.body, vertex: hit.vertex.at } : hit.edge ? { body: hit.edge.body, edge: hit.edge.edge } : { body: hit.face!.body, face: hit.face!.face };
      const source = sectionRef.current ? scene.bodies : viewBodiesRef.current;
      const target = captureMeasureTarget(p, doc, source[p.body], measureNativeReady.current);
      if (!target) return;
      addMeasurement(target, source);
      return;
    }
    // For multi-member structural frame tools (Gusset, Corner Trim / Miter), filter picks strictly to
    // frame member bodies (excluding end caps / gussets / weld beads) and accumulate cleanly on plain click (#1683).
    if (isFrameMemberMultiPick && (hit.face || hit.edge)) {
      const clickedBodyIdx = hit.face?.body ?? hit.edge!.body;
      if (!isFrameMemberBody(doc, scene.bodies[clickedBodyIdx])) return;
      setSelection(prev => {
        const list = selectedBodies(prev).filter(bi => isFrameMemberBody(doc, scene.bodies[bi]));
        const nextBodies = list.includes(clickedBodyIdx)
          ? list.filter(x => x !== clickedBodyIdx)
          : [...list, clickedBodyIdx];
        return { faces: [], edges: [], bodies: nextBodies };
      });
      return;
    }
    // A corner: picked on its own (Shift or armed multi-target pick adds/toggles another, #1169).
    if (hit.vertex) { const v = hit.vertex; if (nativeVertexReady) bindNativeVertexPick(v, doc); setPick(null); setSelection(prev => { const list = prev.vertices ?? [], same = (a: typeof v) => a.body === v.body && a.at.every((x, k) => Math.abs(x - v.at[k]) < 1e-9); return { ...emptySel, vertices: effectiveAdditive ? (list.some(same) ? list.filter(a => !same(a)) : [...list, v]) : [v] }; }); return; }
    if (!sectionRef.current && hit.face && (nativePlanePickState.current.midpointReady || nativePlanePickState.current.insetReady)) bindMidpointPick(hit.face, doc, viewBodiesRef.current[hit.face.body]);
    setSelection(prev => applyModelPickSelection(prev, hit, effectiveAdditive, pickFilterRef.current));
  }, [meshCirclePick, activeStore, pendingInputPickIdRef, pendingInputPickMultiRef, measure, measureNativeReady, measureInstances, assembly, doc, modelUnavailable, nativeVertexReady, nativePlanePickState, viewBodiesRef, sectionPickRef, sectionVertexPick, scene.bodies, scene.rendering, onFilletPick, onReferenceFacePick, onRevolveAxisPick, onTransformFacePick, onPickSketchPlaneFace, retargetSweep]);

  // The viewport, Browser and History use the same action for a finished sketch.
  const onPickProfile = useCallback((id: number | null, additive: boolean, region?: number) => {
    if (meshCirclePick?.current?.({})) return;
    if (id === null || retargetSweep({ profile: id })) return;
    const activeNow = activeStore.get();
    const activeCmdId = activeNow?.cmd.id ?? pendingInputPickIdRef?.current;
    const effectiveAdditive = additive || isMultiProfileCommand(activeCmdId);
    const regionAccumulate = additive || isMultiRegionCommand(activeCmdId);
    const computeNext = (prev: Selection): Selection => {
      const list = prev.sketches ?? [];
      if (region !== undefined && (!effectiveAdditive || !list.length || (list.length === 1 && list[0] === id) || isMultiRegionCommand(activeCmdId))) {
        return toggleProfileRegionSelection(prev, id, region, regionAccumulate);
      }
      return {
        ...emptySel,
        ...(effectiveAdditive && prev.faces.length ? { faces: prev.faces } : {}),
        sketches: effectiveAdditive ? (list.includes(id) ? list.filter(x => x !== id) : [...list, id]) : [id],
      };
    };
    const resolution = resolveActiveProfilePick(activeNow, computeNext);
    if (resolution.kind === 'reject') return;
    if (activeCmdId === 'project-curve' || region !== undefined || (typeof sweepPath(doc, directSel) === 'string' && !directSel.every(id => id.startsWith('proj:')))) setDirectSel([]);
    setInstanceSel([]);
    if (resolution.kind === 'retarget') {
      setSelection(resolution.selection);
      setActive(cur => (cur === activeNow ? resolution.active : cur));
      return;
    }
    setSelection(computeNext);
  }, [meshCirclePick, activeStore, pendingInputPickIdRef, setActive, doc, directSel, retargetSweep]);

  const picking = {
    onPick,
    onPickProfile,
    onDoubleClickInstance(id: string, bodyIndex?: number) {
      if (modelUnavailable || scene.active || scene.section || scene.sketch) return;
      onDoubleClickInstance?.(id, bodyIndex);
    },
    onPickBody(body) {
      if (meshCirclePick?.current?.({})) return;
      if (modelUnavailable || scene.active || scene.section) return;
      const pendingPickCmdId = pendingInputPickIdRef?.current;
      const isFrameMemberMultiPick = pendingPickCmdId === 'gusset' || pendingPickCmdId === 'frame-miter';
      if (isFrameMemberMultiPick && !isFrameMemberBody(doc, scene.bodies[body])) return;
      setDirectSel([]);
      setInstanceSel([]);
      const multiBodyPick = Boolean(pendingInputPickMultiRef?.current || isMultiTargetPickCommand(pendingPickCmdId));
      setSelection(prev => {
        if (!multiBodyPick) return { faces: [], edges: [], bodies: [body] };
        const base = selectedBodies(prev);
        const list = isFrameMemberMultiPick ? base.filter(bi => isFrameMemberBody(doc, scene.bodies[bi])) : base;
        return { faces: [], edges: [], bodies: list.includes(body) ? list.filter(x => x !== body) : [...list, body] };
      });
    },
    onDoubleClickFace(face) {
      if (meshCirclePick?.current?.({})) return;
      if (modelUnavailable || scene.active || scene.section || scene.sketch || !scene.bodies[face.body]) return;
      if (pickFilterRef.current === 'edge') {
        const outcome = resolveEdgeRepeatedClick({
          entityKind: 'edge',
          dragDistancePx: 0,
          offsetDistanceMm: 0,
          clickCount: 2,
        });
        if (outcome === 'keep-selection') return;
      }
      setDirectSel([]);
      setInstanceSel([]);
      setSelection({ faces: [], edges: [], bodies: [face.body] });
      onDoubleClickFaceEdit?.(face);
    },
    onPickChain(body, edge) {
      if (meshCirclePick?.current?.({})) return;
      const targetMesh = scene.bodies[body]?.mesh;
      if (modelUnavailable || scene.active || scene.section || !targetMesh) return;
      setDirectSel([]);
      setInstanceSel([]);
      setSelection({
        faces: [], edges: edgeChain(targetMesh, edge).map(edge => ({ body, edge })), bodies: [],
      });
    },
    onBoxSelect(picked, additive, pickedSketches = [], pickedDirect = []) {
      if (meshCirclePick?.current?.({})) return;
      if (modelUnavailable) return;
      const activeNow = activeStore.get();
      if (activeNow) {
        if (pickedSketches.length > 0 && isMultiProfileCommand(activeNow.cmd.id)) {
          const computeNext = (prev: Selection): Selection => {
            const base = additive ? (prev.sketches ?? []) : [];
            return {
              ...emptySel,
              ...(additive && prev.faces.length ? { faces: prev.faces } : {}),
              sketches: [...new Set([...base, ...pickedSketches])],
            };
          };
          const resolution = resolveActiveProfilePick(activeNow, computeNext);
          if (resolution.kind === 'retarget') {
            setSelection(resolution.selection);
            setActive(cur => (cur === activeNow ? resolution.active : cur));
          }
        }
        return;
      }
      setDirectSel(prev => {
        const baseDirect = additive ? prev : [];
        return [...new Set([...baseDirect, ...pickedDirect])];
      });
      setSelection(prev => {
        const pendingPickCmdId = pendingInputPickIdRef?.current;
        const isFrameMemberMultiPick = pendingPickCmdId === 'gusset' || pendingPickCmdId === 'frame-miter';
        const filteredPicked = isFrameMemberMultiPick
          ? picked.filter(bi => isFrameMemberBody(doc, scene.bodies[bi]))
          : picked;
        const baseBodies = additive ? selectedBodies(prev) : [];
        const baseSketches = additive ? (prev.sketches ?? []) : [];
        const nextBodies = [...new Set([...baseBodies, ...filteredPicked])];
        const nextSketches = [...new Set([...baseSketches, ...pickedSketches])];
        return {
          faces: [],
          edges: [],
          bodies: nextBodies,
          ...(nextSketches.length > 0 ? { sketches: nextSketches } : {}),
        };
      });
    },
    onLassoSelect(hit: LassoEnclosedResult, mode: LassoSelectionMode, subHits: { faces: { body: number; face: number }[]; edges: { body: number; edge: number }[]; vertices?: { body: number; at: Vec3 }[] }) {
      if (meshCirclePick?.current?.({})) return;
      if (modelUnavailable || scene.active) return;
      if (mode === 'replace') setDirectSel([]);
      const next = applyLassoSelectionUpdate(scene.selection, scene.instanceSelection ?? [], hit, pickFilterRef.current, mode, subHits);
      setSelection(next.selection);
      if (next.instanceSelection !== undefined) setInstanceSel(next.instanceSelection);
    },
    onSelectOther(at, candidates, additive) {
      if (meshCirclePick?.current?.({})) return;
      if (modelUnavailable || scene.sketch) return;
      scene.openSelectOther?.(at, candidates, additive);
    },
    onContextMenu(at, hit) {
      if (meshCirclePick?.current?.({})) return;
      if (modelUnavailable || scene.active || scene.sketch) return;
      if (hit.instance) {
        const placed = placedMeasureContextReady() ? measureInstances.current.get(hit.instance) : undefined;
        const target = hit.instanceFace && hit.instanceMesh && placed?.bodies[hit.instanceFace.body]?.mesh === hit.instanceMesh
          ? capturePlacedMeasureFace(hit.instanceFace, doc, placed) : null;
        scene.setMenu({ at, selection: emptySel, title: target ? 'PLACED FACE' : hit.instanceCap ? 'SECTION CAP' : 'VIEW', viewOnly: true,
          instanceId: hit.instance,
          ...(target ? { measureSource: { doc, target } } : {}),
          ...(hit.selectOtherCandidates?.length ? { selectOtherCandidates: hit.selectOtherCandidates } : {}) });
        return;
      }
      if (scene.section) {
        const target = sectionPickRef.current(hit);
        if (!target.face && !target.edge) {
          setSelection(emptySel);
          scene.setMenu({ at, selection: emptySel, title: target.cap ? 'SECTION CAP' : 'SECTION VIEW', viewOnly: true });
          return;
        }
        hit = { face: target.face, edge: target.edge, point: null };
      }
      if (hit.face && !hit.edge && !scene.section && (nativePlanePickState.current.midpointReady || nativePlanePickState.current.insetReady)) bindMidpointPick(hit.face, doc, viewBodiesRef.current[hit.face.body]);
      const [selectedFace] = scene.selection.faces, [selectedEdge] = scene.selection.edges;
      const hitsSelectedMember = hit.edge
        ? selectedEdge?.body === hit.edge.body && selectedEdge.edge === hit.edge.edge
        : !!hit.face && selectedFace?.body === hit.face.body && selectedFace.face === hit.face.face;
      const keepPivotPair = !scene.section && !directSel.length && hitsSelectedMember
        && pivotFaceCommand.available({ doc: scene.commandDoc, bodies: scene.bodies, selection: scene.selection }).ok;
      const clicked: Selection = hit.edge ? { faces: [], edges: [hit.edge], bodies: [] }
        : hit.face ? { faces: [hit.face], edges: [], bodies: [] }
        : scene.selection;
      const next = keepPivotPair ? scene.selection : clicked;
      if (hit.edge || hit.face) {
        setSelection(next);
        setPick(hit.point);
        if (scene.section) { setDirectSel([]); setInstanceSel([]); }
      }
      const count = hit.edge || hit.face ? 0 : selectedBodies(next).length;
      const title = hit.edge ? 'EDGE' : hit.face ? 'FACE' : count ? `${count} BOD${count > 1 ? 'IES' : 'Y'}` : 'VIEW';
      const measurePick = hit.edge ?? hit.face;
      const source = scene.section ? scene.bodies : viewBodiesRef.current;
      const target = measurePick && captureMeasureTarget(measurePick, doc, source[measurePick.body], !scene.section && measureNativeReady.current);
      scene.setMenu({
        at,
        selection: next,
        title,
        ...(target ? { measureSource: { doc, target } } : {}),
        ...(hit.selectOtherCandidates?.length ? { selectOtherCandidates: hit.selectOtherCandidates } : {}),
      });
    },
  } satisfies ScenePickingActions;

  return { onPick, picking };
}
