import { wheelZoomFactor } from '../../viewport/wheelZoomPreference';
import { commitDetailPaperDrag, detailPaperDragAt } from './detailPaperDrag';
import { commitSectionCutDrag, detailCropCenterFromDrag, detailCropRadiusFromDrag, hitDetailCrop, hitSectionCutLine, sectionCutAtFromSheetPoint, type DetailCropHit, type SectionCutHit } from './sectionCutDrag';
import { clampTableAt, commitStandardViewDrag, commitTableDrag, hitPlacedTable, hitStandardView } from './sheetViewDrag';
import { editDetailCrop } from './detailCropEdit';
import { drawingFixControlLoss } from '@barocss/cad-model/drawing/fixProtection';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { extensionJogFromSheetPoint } from '@barocss/cad-model/drawing/extensionJog';
import { type LinearExtensionJog } from '@barocss/cad-model/drawing';
import { presetFor } from '@barocss/cad-model/drawing';
import { placementOf, projectionOf } from '@barocss/cad-model/drawing';
import type { SheetAnnotationSelection } from '@barocss/cad-model/io/svg';
import { fromSheet, toSheet } from '@barocss/cad-model/drawing';
import { orientFor } from '@barocss/cad-model/drawing';
import { MIN_CENTER_MARK_GROUP_MEMBERS, newCenterMarkGroupId, resolveCenterMarkGroup } from '@barocss/cad-model/drawing/centerMarkGroup';
import type { SheetViewId } from '@barocss/cad-model/drawing';
import { HOLE_TABLE_MAX_MEMBERS, holeTagOk, newHoleTableId } from '@barocss/cad-model/drawing/holeTable';
import { borderZoneFor, newRevisionMarkerId, sheetIdForIndex } from '@barocss/cad-model/drawing/revisionMarkers';
import { captureInspectionBaseline, dimensionTargetKey, inspectionItemEligible, inspectionListCsv, inspectionNumberReuseRevision, newInspectionItemId, nextInspectionNumber, validateInspectionNumber } from '@barocss/cad-model/drawing/inspectionItems';
import { checkEdgeConditionValues } from '@barocss/cad-model/drawing/edgeCondition';
import type { DrawingDetail } from '@barocss/cad-model/drawing';
import { isViewId, sectionsOf, withSections, type DrawingCenterMarkGroup, type DrawingEdgeCondition, type DrawingHoleTable, type DrawingInspectionItem, type DrawingRevisionMarker, type DimView, type DrawingNote, type DrawingDimension, type DrawingSettings, type DrawingViews, type ViewId, type XY } from '@barocss/cad-model/drawing';
import { downloadBytes } from '../files';
import { withTable } from './sheetShared';
import { resolveDatumTarget, type DatumTargetPoint } from '@barocss/cad-model/drawing/datumTargets';
import { type DrawingDatumTarget } from '@barocss/cad-model/drawing';
import type { DrawingFrame } from '@barocss/cad-model/drawing';
import { endpointSnap, pointIn } from './workspaceSnap';
import { sameJsonValue, type DimensionGroup, type DimensionGroupDrag, type Hover, type Pending, type Tool } from './workspaceTypes';
import { dimensionPairPaperDelta, type DrawingDimensionPair } from '../../app/drawingDimensionGroup';
import { hitSheetDimension } from './sheetDimensionHitTest';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
export interface CreateDrawingPointerAndTableActionsContext {
  sourceDoc: StudioDoc;
  sourceCurrent: boolean;
  fileName: string;
  onToast: (e: FriendlyError) => void;
  wholeSettings: DrawingSettings;
  current: number;
  settings: DrawingSettings;
  currentModel: import("react").RefObject<StudioDoc>;
  bodies: readonly BodyResult[] | undefined;
  views: DrawingViews | null;
  busy: boolean;
  title: string;
  layout: import("@barocss/cad-model/drawing").SheetLayout | null;
  bodyMassSources: Map<string, import("@barocss/cad-model/drawing/centerOfMass").DrawingBodyMassSource> | undefined;
  sheet: import("@barocss/cad-model/drawing").Sheet | null;
  activeMarkerRevision: string;
  projectionActionOwner: {};
  liveProjectionAction: import("react").RefObject<{}>;
  commitWhole: (next: DrawingSettings) => boolean;
  onChange: (next: DrawingSettings) => boolean;
  cropOwner: {};
  liveCrop: import("react").RefObject<{ owner: {}; settings: DrawingSettings; ready: boolean; model: StudioDoc; }>;
  tool: Tool;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  pending: Pending | null;
  setPending: import("react").Dispatch<import("react").SetStateAction<Pending | null>>;
  setHover: import("react").Dispatch<import("react").SetStateAction<Hover | null>>;
  selected: SheetAnnotationSelection | null;
  setSelected: import("react").Dispatch<import("react").SetStateAction<SheetAnnotationSelection | null>>;
  setDimensionGroup: import("react").Dispatch<import("react").SetStateAction<DimensionGroup | null>>;
  activeDimensionGroup: DimensionGroup | null;
  setSelectedTarget: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setSelectedFrame: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setSelectedView: import("react").Dispatch<import("react").SetStateAction<SheetViewId | null>>;
  svg: import("react").RefObject<SVGSVGElement | null>;
  radiusMove: { owner: object; dim: DrawingDimension; preview?: XY; } | null;
  setRadiusMove: import("react").Dispatch<import("react").SetStateAction<{ owner: object; dim: DrawingDimension; preview?: XY; } | null>>;
  jogDrag: { owner: object; dim: Extract<DrawingDimension, { kind: "linear"; }>; pointer: number; preview: LinearExtensionJog; } | null;
  setJogDrag: import("react").Dispatch<import("react").SetStateAction<{ owner: object; dim: Extract<DrawingDimension, { kind: "linear"; }>; pointer: number; preview: LinearExtensionJog; } | null>>;
  setMessage: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  requestControlDeletion: (loss: string[], run: () => void) => void;
  drag: DimensionGroupDrag | { id: string; place: XY; } | { ordinate: string; lineCoord: number; } | { baseline: string; lineCoord: number; } | { edgeCondition: string; place: XY; } | { target: string; original: DrawingDatumTarget; place: XY; } | { standaloneFrame: string; original: Extract<DrawingFrame, { view: DimView }>; place: XY; } | { note: string; at: XY; grab: XY; } | { revisionMarker: string; at: XY; grab: XY; } | { inspectionItem: string; offset: XY; startPointer: XY; initialOffset: XY; } | { detail: string; original: DrawingDetail; owner: object; initialAt: XY; initialPointer: XY; at: XY; grab: XY; } | { detailCrop: string; original: DrawingDetail; owner: object; mode: "move" | "resize"; initialCenter: XY; initialPointer: XY; center: XY; radius: number; placement: DetailCropHit["placement"]; } | { sectionCut: string; original: SectionCutHit["section"]; hit: SectionCutHit; at: number; } | { removed: string; at: XY; grab: XY; } | { sheetTable: string; box: readonly [number, number, number, number]; at: XY; grab: XY; } | { stdView: SheetViewId; startPointer: XY; delta: XY; freeMove?: boolean; } | { pan: XY; box: [number, number, number, number]; } | null;
  setDrag: import("react").Dispatch<import("react").SetStateAction<DimensionGroupDrag | { id: string; place: XY; } | { ordinate: string; lineCoord: number; } | { baseline: string; lineCoord: number; } | { edgeCondition: string; place: XY; } | { target: string; original: DrawingDatumTarget; place: XY; } | { standaloneFrame: string; original: Extract<DrawingFrame, { view: DimView }>; place: XY; } | { note: string; at: XY; grab: XY; } | { revisionMarker: string; at: XY; grab: XY; } | { inspectionItem: string; offset: XY; startPointer: XY; initialOffset: XY; } | { detail: string; original: DrawingDetail; owner: object; initialAt: XY; initialPointer: XY; at: XY; grab: XY; } | { detailCrop: string; original: DrawingDetail; owner: object; mode: "move" | "resize"; initialCenter: XY; initialPointer: XY; center: XY; radius: number; placement: DetailCropHit["placement"]; } | { sectionCut: string; original: SectionCutHit["section"]; hit: SectionCutHit; at: number; } | { removed: string; at: XY; grab: XY; } | { sheetTable: string; box: readonly [number, number, number, number]; at: XY; grab: XY; } | { stdView: SheetViewId; startPointer: XY; delta: XY; freeMove?: boolean; } | { pan: XY; box: [number, number, number, number]; } | null>>;
  clearDimensionGroup: () => void;
  setNoteDraft: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  noteAttach: { note: DrawingNote; owner: object; choices?: { view: ViewId; points: DatumTargetPoint[]; }; } | null;
  setNoteAttach: import("react").Dispatch<import("react").SetStateAction<{ note: DrawingNote; owner: object; choices?: { view: ViewId; points: DatumTargetPoint[]; }; } | null>>;
  noteAttachReady: boolean;
  setTolDraft: import("react").Dispatch<import("react").SetStateAction<Record<string, string>>>;
  allInspectionResolved: import("@barocss/cad-model/drawing/inspectionItems").ResolvedInspectionItem[];
  W: number;
  setBox: import("react").Dispatch<import("react").SetStateAction<[number, number, number, number] | null>>;
  viewBox: [number, number, number, number];
  sheetPoint: (clientX: number, clientY: number) => XY | null;
  mmPerPx: () => number;
  placementAt: (v: DimView) => import("@barocss/cad-model/drawing").ViewPlacement | undefined;
  hoverAt: (clientX: number, clientY: number) => Hover | null;
  placingAt: (clientX: number, clientY: number) => Hover | null;
  commitDims: (dimensions: DrawingDimension[]) => boolean;
  resolveDimensionGroup: (ids: readonly [string, string]) => { pair: DrawingDimensionPair; scale: number; } | undefined;
  previewDimensionGroup: (pair: DrawingDimensionPair, scale: number, paperDelta: number) => { dimensions: DrawingDimension[]; preview: import("@barocss/cad-model/drawing").Sheet; } | undefined;
  commitFrames: (frames: DrawingFrame[]) => boolean;
  commitTargets: (datumTargets: DrawingDatumTarget[]) => boolean;
  cancel: () => void;
  chooseNoteEndpoint: (view: ViewId, point: DatumTargetPoint) => void;
  click: (h: Hover) => void;
  addNote: (at: XY, leader?: DrawingNote["leader"]) => void;
  getLate: () => {
    exportableSheet: import("@barocss/cad-model/drawing").Sheet | null;
    liveExtensionOwner: import("react").RefObject<{}>;
    currentRadiusMove: { owner: object; dim: DrawingDimension; preview?: XY; } | null;
    radiusPoint: (x: number, y: number) => XY | undefined;
    checkRadiusOrigin: (origin: XY) => import("@barocss/cad-model/drawing/foreshorten").ForeshortenedRadiusCheck | undefined;
    editRadius: (id: string, action: "add" | "move" | "remove", origin?: XY) => boolean;
    selectedLinearGeom: { A: XY; B: XY; A2: XY; B2: XY; axis: XY; } | null;
    currentJogDrag: { owner: object; dim: Extract<DrawingDimension, { kind: "linear"; }>; pointer: number; preview: LinearExtensionJog; } | null;
    changeExtensionJog: (id: string, jog: LinearExtensionJog | null) => void;
  };
}
export function createDrawingPointerAndTableActions(ctx: CreateDrawingPointerAndTableActionsContext) {
  const { sourceDoc, sourceCurrent, fileName, onToast, wholeSettings, current, settings, currentModel, bodies, views, busy, title, layout, bodyMassSources, sheet, activeMarkerRevision, projectionActionOwner, liveProjectionAction, commitWhole, onChange, cropOwner, liveCrop, tool, setTool, pending, setPending, setHover, selected, setSelected, setDimensionGroup, activeDimensionGroup, setSelectedTarget, setSelectedFrame, setSelectedView, svg, radiusMove, setRadiusMove, jogDrag, setJogDrag, setMessage, requestControlDeletion, drag, setDrag, clearDimensionGroup, setNoteDraft, noteAttach, setNoteAttach, noteAttachReady, setTolDraft, allInspectionResolved, W, setBox, viewBox, sheetPoint, mmPerPx, placementAt, hoverAt, placingAt, commitDims, resolveDimensionGroup, previewDimensionGroup, commitFrames, commitTargets, cancel, chooseNoteEndpoint, click, addNote, getLate } = ctx;
  const onPointerDown = (e: React.PointerEvent) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (e.button !== 0) return;
    if (radiusMove) {
      e.preventDefault();
      if (!currentRadiusMove) { setRadiusMove(null); return; }
      const point = radiusPoint(e.clientX, e.clientY);
      if (point && editRadius(currentRadiusMove.dim.id, 'move', point)) setRadiusMove(null);
      return;
    }
    if (noteAttach) {
      e.preventDefault();
      if (tool !== 'select' || selected?.kind !== 'note' || selected.id !== noteAttach.note.id || noteAttach.owner !== liveProjectionAction.current || !noteAttachReady) { setNoteAttach(null); setMessage('The drawing changed. Select Attach to endpoint again.'); return; }
      const h = hoverAt(e.clientX, e.clientY);
      if (!h || !isViewId(h.view) || !['front', 'top', 'right'].includes(h.view) || !views || !bodies) { setMessage('Select a front, top or right endpoint on this sheet.'); return; }
      const placement = layout?.views[h.view];
      if (!placement || placement.hidden || placement.breaks) { setMessage('Show an unbroken view on this sheet before connecting the note.'); return; }
      const picked = endpointSnap(views[h.view], h.at, 9 * mmPerPx() / placement.scale, bodies);
      if (picked.error || !picked.points.length) { setMessage(picked.error ?? studioT(loadStudioLocale(), 'drawWs.target.errStraightEndpoint')); return; }
      if (picked.points.length > 1) { setNoteAttach({ ...noteAttach, choices: { view: h.view, points: picked.points } }); setMessage(studioT(loadStudioLocale(), 'drawWs.note.errOverlapEndpoints')); return; }
      chooseNoteEndpoint(h.view, picked.points[0]); return;
    }

    if (pending?.kind === 'standalone-frame') {
      const q = sheetPoint(e.clientX, e.clientY), placement = placementAt(pending.view);
      const before = pending.sourceDoc;
      const documentChanged = sourceDoc.nodes !== before.nodes || sourceDoc.outputs !== before.outputs || sourceDoc.parameters !== before.parameters || sourceDoc.instances !== before.instances;
      if (busy || !views || !q || !placement || placement.hidden || documentChanged || currentModel.current !== pending.model || !sameJsonValue(settings, pending.settings)) { setMessage('The drawing changed or the frame view is not ready. Select Add or Move frame again.'); return; }
      const rows = settings.frames ?? [], current = rows.filter(row => row.id === pending.frame.id);
      if (pending.moving && (current.length !== 1 || current[0] !== pending.frame)) { setMessage('The frame changed. Select it again before moving it.'); return; }
      const next: DrawingFrame = { ...pending.frame, view: pending.view, place: fromSheet(placement, q) };
      if (commitFrames(pending.moving ? rows.map(row => row === pending.frame ? next : row) : [...rows, next])) {
        setPending(null); setSelectedFrame(next.id); setMessage(null);
      }
      return;
    }
    if (tool === 'note') e.preventDefault(); // (the note's text box keeps the focus it is given)
    if (tool === 'note' && !pending) {
      // On (or right by) a view: the leader's point first; elsewhere the note itself.
      const q = sheetPoint(e.clientX, e.clientY), h = hoverAt(e.clientX, e.clientY); if (!q || !layout) return;
      const hv = h && isViewId(h.view) ? h.view : null, [x0, y0, x1, y1] = hv ? layout.views[hv].box : [0, 0, 0, 0], on = hv && q[0] >= x0 - 3 && q[0] <= x1 + 3 && q[1] >= y0 - 3 && q[1] <= y1 + 3;
      if (h && hv && on) { setPending({ kind: 'note', leader: { view: hv, at: h.snap?.at ?? h.at } }); setMessage(null); } else addNote(q);
      return;
    }
    if (tool === 'note' && pending?.kind === 'note') { const q = sheetPoint(e.clientX, e.clientY); if (q) addNote(q, pending.leader); return; }
    if (tool === 'revision-marker') {
      const q = sheetPoint(e.clientX, e.clientY);
      if (!q || !layout) return;
      if (!activeMarkerRevision) {
        setMessage('Record a revision in Revision history before placing a revision marker.');
        return;
      }
      if (!borderZoneFor(settings.sheet, q, layout.frame)) {
        setMessage('Click inside the sheet frame to place a revision marker.');
        return;
      }
      const marker: DrawingRevisionMarker = {
        id: newRevisionMarkerId(wholeSettings.revisionMarkers ?? []),
        revision: activeMarkerRevision,
        sheet: sheetIdForIndex(wholeSettings, current),
        at: [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10],
      };
      if (!onChange({ ...settings, revisionMarkers: [...(settings.revisionMarkers ?? []), marker] })) return;
      setSelected({ kind: 'revision-marker', id: marker.id });
      setSelectedTarget(null);
      setSelectedFrame(null);
      setMessage(null);
      return;
    }
    if (tool === 'select') {
      const hit = e.target as Element;
      // Section marks are read-only ink. Keep removed-section and detail dragging on their sheet-space paths.
      const selectable = 'g.dimension[data-dim], g.note[data-dim], [data-standalone-frame], [data-datum-target]';
      const directPicked = hit.closest('g.section') ? null : hit.closest(selectable);
      const picked = directPicked
        ?? (typeof document !== 'undefined' && typeof document.elementsFromPoint === 'function'
          ? document.elementsFromPoint(e.clientX, e.clientY)
            .filter(element => e.currentTarget.contains(element))
            .map(element => element.closest(selectable))
            .find(Boolean) ?? null
          : null);
      const qd = sheetPoint(e.clientX, e.clientY);
      const geomDim = !picked && qd
        ? hitSheetDimension(qd, sheet, settings.dimensions, Math.max(3.2, 8 * mmPerPx()))
        : null;
      const target = picked?.hasAttribute('data-dim') ? picked : undefined;
      if (!target?.matches('g.dimension') && !geomDim) clearDimensionGroup();
      const frameId = picked?.getAttribute('data-standalone-frame');
      const frames = frameId ? (settings.frames ?? []).filter((frame): frame is Extract<DrawingFrame, { view: DimView }> => frame.dim === undefined && frame.id === frameId) : [];
      if (frames.length === 1) {
        setSelected(null); setSelectedTarget(null); setSelectedView(null); setSelectedFrame(frames[0].id);
        setDrag({ standaloneFrame: frames[0].id, original: frames[0], place: frames[0].place });
        svg.current?.focus({ preventScroll: true });
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      setSelectedFrame(null);
      const targetId = picked?.getAttribute('data-datum-target');
      const targets = targetId ? (settings.datumTargets ?? []).filter(t => t.id === targetId) : [];
      if (targets.length === 1) {
        setSelected(null); setSelectedView(null); setSelectedTarget(targets[0].id); setDrag({ target: targets[0].id, original: targets[0], place: targets[0].place });
        (e.currentTarget as Element).setPointerCapture(e.pointerId); return;
      }
      setSelectedTarget(null);
      // (DR-1: a detail grabbed anywhere in its square — not on one of its dimensions — moves it on the sheet.)
      const hasDimHit = !!target || !!geomDim;
      const det = !hasDimHit && qd ? sheet?.details?.find(x => qd[0] >= x.placement.box[0] && qd[0] <= x.placement.box[2] && qd[1] >= x.placement.box[1] && qd[1] <= x.placement.box[3]) : undefined;
      const sd = det && settings.details?.find(x => x.id === det.id);
      if (det && sd && qd) {
        const at = toSheet(det.placement, sd.center);
        setSelected(null); setSelectedView(null); setDrag({ detail: det.id, original: sd, owner: cropOwner, initialAt: at, initialPointer: qd, at, grab: [qd[0] - at[0], qd[1] - at[1]] }); (e.currentTarget as Element).setPointerCapture(e.pointerId); return;
      }
      // (DR-4: a removed section grabbed anywhere in its box moves it; its place is its box's centre.)
      const rem = !hasDimHit && qd ? sheet?.sections?.find(x => x.form === 'removed' && qd[0] >= x.placement.box[0] && qd[0] <= x.placement.box[2] && qd[1] >= x.placement.box[1] && qd[1] <= x.placement.box[3]) : undefined;
      if (rem && qd) {
        const b = rem.placement.box, at: XY = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        setSelected(null); setSelectedView(null); setDrag({ removed: rem.id, at, grab: [qd[0] - at[0], qd[1] - at[1]] }); (e.currentTarget as Element).setPointerCapture(e.pointerId); return;
      }
      // Direct drag of a detail crop circle/rectangle on its parent view (interior = move, circumference = resize radius, #1607).
      const cropHit = !hasDimHit && qd && layout && settings.details?.length
        ? hitDetailCrop(qd, layout, sheet, settings.details) : null;
      if (cropHit && qd) {
        setSelected(null);
        setSelectedView(null);
        setDrag({
          detailCrop: cropHit.detail.id,
          original: cropHit.detail,
          owner: cropOwner,
          mode: cropHit.mode,
          initialCenter: cropHit.detail.center,
          initialPointer: qd,
          center: cropHit.detail.center,
          radius: cropHit.detail.radius,
          placement: cropHit.placement,
        });
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      // Direct drag of a straight section cutting-plane line (e.g. Section A–A) across its parent view.
      const secHit = !hasDimHit && qd && layout && views
        ? hitSectionCutLine(qd, layout, views, sectionsOf(settings), settings.orientation) : null;
      if (secHit) {
        setSelected(null);
        setSelectedView(null);
        setDrag({ sectionCut: secHit.section.id, original: secHit.section, hit: secHit, at: secHit.section.at });
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      const id = target?.getAttribute('data-dim') ?? geomDim?.id ?? null;
      const acId = (e.target as Element).closest?.('g.arc-centerline[data-arc-centerline]')?.getAttribute('data-arc-centerline') ?? null;
      const cmgId = (e.target as Element).closest?.('g.center-mark-group[data-center-mark-group]')?.getAttribute('data-center-mark-group') ?? null;
      const clId = (e.target as Element).closest?.('g.bisector-centerline[data-bisector-centerline]')?.getAttribute('data-bisector-centerline') ?? null;
      const vsId = (e.target as Element).closest?.('g.virtual-sharp[data-virtual-sharp]')?.getAttribute('data-virtual-sharp') ?? null;
      const comId = (e.target as Element).closest?.('g.center-of-mass[data-center-of-mass]')?.getAttribute('data-center-of-mass') ?? null;
      const ordId = (e.target as Element).closest?.('g.ordinate-group[data-ordinate-group]')?.getAttribute('data-ordinate-group') ?? null;
      const bgId = (e.target as Element).closest?.('g.baseline-group[data-baseline-group]')?.getAttribute('data-baseline-group') ?? null;
      const htId = (e.target as Element).closest?.('g.hole-table[data-hole-table]')?.getAttribute('data-hole-table') ?? null;
      const rmId = (e.target as Element).closest?.('g.revision-marker[data-revision-marker]')?.getAttribute('data-revision-marker') ?? null;
      const iiId = (e.target as Element).closest?.('g.inspection-item[data-inspection-item]')?.getAttribute('data-inspection-item') ?? null;
      const ecId = (e.target as Element).closest?.('g.edge-condition[data-edge-condition]')?.getAttribute('data-edge-condition') ?? null;
      const d = geomDim ?? (target?.matches('g.dimension') ? settings.dimensions.find(x => x.id === id) : undefined);
      const n = target?.matches('g.note') ? settings.notes?.find(x => x.id === id) : undefined;
      const ac = !d && !n && acId ? settings.arcCenterlines?.find(x => x.id === acId) : undefined;
      const cmg = !d && !n && !ac && cmgId ? settings.centerMarkGroups?.find(x => x.id === cmgId) : undefined;
      const cl = !d && !n && !ac && !cmg && clId ? settings.bisectorCenterlines?.find(x => x.id === clId) : undefined;
      const vs = !d && !n && !ac && !cmg && !cl && vsId ? settings.virtualSharps?.find(x => x.id === vsId) : undefined;
      const com = !d && !n && !ac && !cmg && !cl && !vs && comId ? settings.centerOfMass?.find(x => x.id === comId) : undefined;
      const ord = !d && !n && !ac && !cmg && !cl && !vs && !com && ordId ? settings.ordinateGroups?.find(x => x.id === ordId) : undefined;
      const bg = !d && !n && !ac && !cmg && !cl && !vs && !com && !ord && bgId ? settings.baselineGroups?.find(x => x.id === bgId) : undefined;
      const ht = !d && !n && !ac && !cmg && !cl && !vs && !com && !ord && !bg && htId ? settings.holeTables?.find(x => x.id === htId) : undefined;
      const rm = !d && !n && !ac && !cmg && !cl && !vs && !com && !ord && !bg && !ht && rmId ? settings.revisionMarkers?.find(x => x.id === rmId) : undefined;
      const ii = !d && !n && !ac && !cmg && !cl && !vs && !com && !ord && !bg && !ht && !rm && iiId ? settings.inspectionItems?.find(x => x.id === iiId) : undefined;
      const ec = !d && !n && !ac && !cmg && !cl && !vs && !com && !ord && !bg && !ht && !rm && !ii && ecId ? settings.edgeConditions?.find(x => x.id === ecId) : undefined;
      if (d && e.shiftKey) {
        if (activeDimensionGroup) {
          const pair = activeDimensionGroup.pair;
          if (pair.some(dimension => dimension === d)) {
            const retained = pair[0] === d ? pair[1] : pair[0];
            clearDimensionGroup();
            setSelected({ kind: 'dimension', id: retained.id });
          }
          return;
        }
        if (selected?.kind === 'dimension' && selected.id !== d.id) {
          const group = resolveDimensionGroup([selected.id, d.id]);
          if (group) {
            setDimensionGroup({ owner: projectionActionOwner, pair: group.pair });
            setSelected(null); setNoteDraft(null); setTolDraft({});
          }
          return;
        }
      }
      if (d && qd && activeDimensionGroup?.pair.some(dimension => dimension === d)) {
        const [a, b] = activeDimensionGroup.pair;
        const group = resolveDimensionGroup([a.id, b.id]);
        if (!group) return;
        setDrag({ dimensionGroup: activeDimensionGroup, pointer: e.pointerId, start: qd, scale: group.scale, paperDelta: 0 });
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      clearDimensionGroup();
      setSelected(d ? { kind: 'dimension', id: d.id } : n ? { kind: 'note', id: n.id } : ac ? { kind: 'arc-centerline', id: ac.id } : cmg ? { kind: 'center-mark-group', id: cmg.id } : cl ? { kind: 'bisector-centerline', id: cl.id } : vs ? { kind: 'virtual-sharp', id: vs.id } : com ? { kind: 'center-of-mass', id: com.id } : ord ? { kind: 'ordinate-group', id: ord.id } : bg ? { kind: 'baseline-group', id: bg.id } : ht ? { kind: 'hole-table', id: ht.id } : rm ? { kind: 'revision-marker', id: rm.id } : ii ? { kind: 'inspection-item', id: ii.id } : ec ? { kind: 'edge-condition', id: ec.id } : null);
      setNoteDraft(null); setTolDraft({});
      if (n) setNoteDraft(n.text);
      if (d) { setSelectedView(null); setDrag({ id: d.id, place: d.place }); }
      else if (ord) { setSelectedView(null); setDrag({ ordinate: ord.id, lineCoord: ord.lineCoord }); }
      else if (bg) { setSelectedView(null); setDrag({ baseline: bg.id, lineCoord: bg.lineCoord }); }
      else if (ec) { setSelectedView(null); setDrag({ edgeCondition: ec.id, place: ec.place }); }
      else if (n && qd) { setSelectedView(null); setDrag({ note: n.id, at: n.at, grab: [qd[0] - n.at[0], qd[1] - n.at[1]] }); }
      else if (rm && qd) { setSelectedView(null); setDrag({ revisionMarker: rm.id, at: rm.at, grab: [qd[0] - rm.at[0], qd[1] - rm.at[1]] }); }
      else if (ii && qd) { setSelectedView(null); const init: XY = ii.offset ?? [0, -6]; setDrag({ inspectionItem: ii.id, offset: init, startPointer: qd, initialOffset: init }); }
      else if (ac || cmg || cl || vs || com || ht) { setSelectedView(null); return; }
      else {
        const tblHit = qd ? hitPlacedTable(qd, sheet?.tables, settings.tables) : null;
        if (tblHit && qd) {
          setSelectedView(null);
          const at: XY = [tblHit.box[0], tblHit.box[1]];
          setDrag({ sheetTable: tblHit.id, box: tblHit.box, at, grab: [qd[0] - at[0], qd[1] - at[1]] });
        } else {
          const viewHit = qd && layout ? hitStandardView(qd, layout) : null;
          if (viewHit && qd) {
            setSelectedView(viewHit.id);
            setDrag({ stdView: viewHit.id, startPointer: qd, delta: [0, 0], freeMove: e.shiftKey });
          } else {
            setSelectedView(null);
            setDrag({ pan: [e.clientX, e.clientY], box: [...viewBox] as [number, number, number, number] });
          }
        }
      }
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }
    const h = hoverAt(e.clientX, e.clientY) ?? placingAt(e.clientX, e.clientY);
    if (h) click(h);
    else if (layout) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q && (['dimetric', 'trimetric'] as const).some(pid => {
        const pv = layout.views[pid];
        return pv && !pv.hidden && q[0] >= pv.box[0] && q[0] <= pv.box[2] && q[1] >= pv.box[1] && q[1] <= pv.box[3];
      })) setMessage('Dimensions go on the front, top and right views.');
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (currentJogDrag) {
      if (e.pointerId !== currentJogDrag.pointer || !selectedLinearGeom) return;
      const q = sheetPoint(e.clientX, e.clientY);
      if (!q) return;
      const P = currentJogDrag.preview.side === 'a' ? selectedLinearGeom.A : selectedLinearGeom.B;
      const Q = currentJogDrag.preview.side === 'a' ? selectedLinearGeom.A2 : selectedLinearGeom.B2;
      const next = extensionJogFromSheetPoint(P, Q, selectedLinearGeom.axis, currentJogDrag.preview.side, q);
      if (next) setJogDrag({ ...currentJogDrag, preview: next });
      return;
    }
    if (currentRadiusMove) {
      const preview = radiusPoint(e.clientX, e.clientY);
      setRadiusMove({ ...currentRadiusMove, preview: preview && checkRadiusOrigin(preview)?.ok ? preview : undefined });
      return;
    }
    if (drag && 'dimensionGroup' in drag) {
      if (e.pointerId !== drag.pointer || drag.dimensionGroup !== activeDimensionGroup) return;
      const q = sheetPoint(e.clientX, e.clientY);
      if (q) setDrag({ ...drag, paperDelta: dimensionPairPaperDelta(drag.dimensionGroup.pair, drag.start, q) });
      return;
    }
    if (drag && 'pan' in drag) {
      const k = mmPerPx(); setBox([drag.box[0] - (e.clientX - drag.pan[0]) * k, drag.box[1] - (e.clientY - drag.pan[1]) * k, drag.box[2], drag.box[3]]); return;
    }
    if (drag && 'inspectionItem' in drag) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q) setDrag({
        ...drag,
        offset: [
          Math.round((drag.initialOffset[0] + q[0] - drag.startPointer[0]) * 10) / 10,
          Math.round((drag.initialOffset[1] + q[1] - drag.startPointer[1]) * 10) / 10,
        ],
      });
      return;
    }
    if (drag && 'standaloneFrame' in drag) {
      const q = sheetPoint(e.clientX, e.clientY);
      const placement = placementAt(drag.original.view);
      if (q && placement) setDrag({ ...drag, place: fromSheet(placement, q) });
      return;
    }
    if (drag && 'detailCrop' in drag) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q) {
        if (drag.mode === 'resize') {
          setDrag({ ...drag, radius: detailCropRadiusFromDrag(drag.original, q, drag.placement) });
        } else {
          setDrag({ ...drag, center: detailCropCenterFromDrag(drag.initialCenter, drag.initialPointer, q, drag.placement) });
        }
      }
      return;
    }
    if (drag && 'sectionCut' in drag) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q && layout && views) setDrag({ ...drag, at: sectionCutAtFromSheetPoint(q, layout, views, drag.hit) });
      return;
    }
    if (drag && 'sheetTable' in drag) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q && layout) {
        const nextAt = clampTableAt([q[0] - drag.grab[0], q[1] - drag.grab[1]], drag.box, layout.frame);
        setDrag({ ...drag, at: nextAt });
      }
      return;
    }
    if (drag && 'stdView' in drag) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q) {
        const dx = Math.round((q[0] - drag.startPointer[0]) * 10) / 10 || 0;
        const dy = Math.round((q[1] - drag.startPointer[1]) * 10) / 10 || 0;
        setDrag({ ...drag, delta: [dx, dy], freeMove: e.shiftKey });
      }
      return;
    }
    if (drag && ('note' in drag || 'revisionMarker' in drag || 'detail' in drag || 'removed' in drag)) {
      const q = sheetPoint(e.clientX, e.clientY);
      if (q) setDrag({ ...drag, at: 'detail' in drag ? detailPaperDragAt(drag.initialAt, drag.initialPointer, q)
        : [Math.round((q[0] - drag.grab[0]) * 10) / 10, Math.round((q[1] - drag.grab[1]) * 10) / 10] });
      return;
    }
    if (drag && 'edgeCondition' in drag) {
      const ec = settings.edgeConditions?.find(x => x.id === drag.edgeCondition), q = sheetPoint(e.clientX, e.clientY);
      if (ec && q && layout) setDrag({ edgeCondition: ec.id, place: fromSheet(layout.views[ec.view], q) });
      return;
    }
    if (drag && 'ordinate' in drag) {
      const ord = settings.ordinateGroups?.find(g => g.id === drag.ordinate), q = sheetPoint(e.clientX, e.clientY);
      if (ord && q && layout) {
        const at = fromSheet(layout.views[ord.view], q);
        setDrag({ ordinate: ord.id, lineCoord: Math.round((ord.axis === 'horizontal' ? at[1] : at[0]) * 100) / 100 });
      }
      return;
    }
    if (drag && 'baseline' in drag) {
      const bg = settings.baselineGroups?.find(g => g.id === drag.baseline), q = sheetPoint(e.clientX, e.clientY);
      if (bg && q && layout) {
        const at = fromSheet(layout.views[bg.view], q);
        setDrag({ baseline: bg.id, lineCoord: Math.round((bg.axis === 'horizontal' ? at[1] : at[0]) * 100) / 100 });
      }
      return;
    }
    if (drag && 'target' in drag) {
      const target = settings.datumTargets?.find(t => t.id === drag.target), q = sheetPoint(e.clientX, e.clientY);
      if (target && q && layout) setDrag({ ...drag, place: fromSheet(layout.views[target.view], q) });
      return;
    }
    if (drag && layout) {
      const q = sheetPoint(e.clientX, e.clientY), d = settings.dimensions.find(x => x.id === drag.id);
      const at = d && placementOf(layout, sheet ?? undefined, d.view);
      if (q && d && at) setDrag({ id: drag.id, place: fromSheet(at, q) });
      return;
    }
    setHover(hoverAt(e.clientX, e.clientY) ?? placingAt(e.clientX, e.clientY));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (jogDrag) {
      if (e.pointerId !== jogDrag.pointer) return;
      const active = currentJogDrag;
      setJogDrag(null);
      if (active && liveExtensionOwner.current === active.owner) changeExtensionJog(active.dim.id, active.preview);
      return;
    }
    if (drag && 'dimensionGroup' in drag) {
      if (e.pointerId !== drag.pointer) return;
      setDrag(null);
      if (drag.dimensionGroup !== activeDimensionGroup) return;
      const [a, b] = drag.dimensionGroup.pair;
      const group = resolveDimensionGroup([a.id, b.id]);
      const q = sheetPoint(e.clientX, e.clientY);
      if (!group || !q || group.pair[0] !== a || group.pair[1] !== b || group.scale !== drag.scale) return;
      const delta = dimensionPairPaperDelta(group.pair, drag.start, q);
      if (!delta) return;
      const moved = previewDimensionGroup(group.pair, group.scale, delta);
      if (moved) { if (commitDims(moved.dimensions)) setMessage(null); }
      else setMessage('The labels cannot keep their spacing at that position.');
      return;
    }
    if (drag && 'edgeCondition' in drag) {
      const ec = settings.edgeConditions?.find(x => x.id === drag.edgeCondition);
      if (ec && (ec.place[0] !== drag.place[0] || ec.place[1] !== drag.place[1])) {
        onChange({ ...settings, edgeConditions: settings.edgeConditions!.map(x => x.id === ec.id ? { ...x, place: drag.place } : x) });
      }
      setDrag(null); return;
    }
    if (drag && 'ordinate' in drag) {
      const ord = settings.ordinateGroups?.find(g => g.id === drag.ordinate);
      if (ord && Math.abs(ord.lineCoord - drag.lineCoord) > 1e-6) {
        onChange({ ...settings, ordinateGroups: settings.ordinateGroups!.map(g => g.id === ord.id ? { ...g, lineCoord: drag.lineCoord } : g) });
      }
      setDrag(null); return;
    }
    if (drag && 'baseline' in drag) {
      const bg = settings.baselineGroups?.find(g => g.id === drag.baseline);
      if (bg && Math.abs(bg.lineCoord - drag.lineCoord) > 1e-6) {
        onChange({ ...settings, baselineGroups: settings.baselineGroups!.map(g => g.id === bg.id ? { ...g, lineCoord: drag.lineCoord } : g) });
      }
      setDrag(null); return;
    }
    if (drag && 'standaloneFrame' in drag) {
      const frames = (settings.frames ?? []).filter(f => f.dim === undefined && f.id === drag.standaloneFrame);
      const currentFrame = frames[0];
      if (frames.length === 1 && currentFrame === drag.original && views && !busy) {
        const moved = Math.hypot(drag.place[0] - drag.original.place[0], drag.place[1] - drag.original.place[1]) > 0.1;
        if (moved) {
          const rounded: XY = [Math.round(drag.place[0] * 10) / 10, Math.round(drag.place[1] * 10) / 10];
          if (commitFrames((settings.frames ?? []).map(f => f === currentFrame ? { ...currentFrame, place: rounded } : f))) {
            setMessage(null);
          }
        }
      }
      setDrag(null); return;
    }
    if (drag && 'target' in drag) {
      const targets = (settings.datumTargets ?? []).filter(t => t.id === drag.target), target = targets[0];
      if (targets.length === 1 && target === drag.original && views && !busy) {
        const resolved = resolveDatumTarget(views[target.view], target);
        if (!resolved.ok) setMessage(`${resolved.code}: ${resolved.reason}`);
        else if (target.place[0] !== drag.place[0] || target.place[1] !== drag.place[1]) commitTargets(settings.datumTargets!.map(t => t === target ? { ...t, place: drag.place } : t));
      } else setMessage('The current target is not ready or has changed. Select it again.');
      setDrag(null); return;
    }
    if (drag && 'removed' in drag) {
      const list = sectionsOf(settings), x = list.find(y => y.id === drag.removed);
      if (x?.removed && (x.removed.at?.[0] !== drag.at[0] || x.removed.at?.[1] !== drag.at[1])) onChange(withSections(settings, list.map(y => y === x ? { ...y, removed: { ...y.removed, at: drag.at } } : y)));
      setDrag(null); return;
    }
    if (drag && 'detailCrop' in drag) {
      const live = liveCrop.current;
      const changed = drag.center[0] !== drag.original.center[0]
        || drag.center[1] !== drag.original.center[1]
        || drag.radius !== drag.original.radius;
      if (drag.owner === live.owner && live.ready && currentModel.current === live.model && changed) {
        const res = editDetailCrop(
          settings,
          drag.original,
          {
            x: String(drag.center[0]),
            y: String(drag.center[1]),
            radius: String(drag.radius),
            shape: drag.original.shape,
            ...(drag.original.width !== undefined ? { width: String(drag.original.width) } : {}),
            ...(drag.original.height !== undefined ? { height: String(drag.original.height) } : {}),
          },
          drag.owner,
          live.owner,
          live.ready,
        );
        if ('settings' in res && res.settings !== settings) { onChange(res.settings); setMessage(null); }
        else if ('error' in res) setMessage(res.error);
      }
      setDrag(null); return;
    }
    if (drag && 'sectionCut' in drag) {
      const next = commitSectionCutDrag(settings, drag.sectionCut, drag.at);
      if (next !== settings) {
        onChange(next);
        setMessage(null);
      }
      setDrag(null); return;
    }
    if (drag && 'sheetTable' in drag) {
      const next = commitTableDrag(settings, drag.sheetTable, drag.at);
      if (next !== settings) {
        onChange(next);
        setMessage(null);
      }
      setDrag(null); return;
    }
    if (drag && 'stdView' in drag) {
      if (Math.hypot(drag.delta[0], drag.delta[1]) >= 0.5) {
        const next = commitStandardViewDrag(settings, drag.stdView, drag.delta, { freeMove: drag.freeMove });
        if (next !== settings) {
          onChange(next);
          setMessage(null);
        }
      }
      setDrag(null); return;
    }
    if (drag && 'detail' in drag) {
      const live = liveCrop.current;
      if (drag.owner === live.owner && live.ready && currentModel.current === live.model) {
        const next = commitDetailPaperDrag(settings, drag.original, drag.initialAt, drag.at);
        if (next !== settings) onChange(next);
      }
      setDrag(null); return;
    }
    if (drag && 'inspectionItem' in drag) {
      const ii = settings.inspectionItems?.find(x => x.id === drag.inspectionItem);
      const prev = ii?.offset ?? [0, -6];
      if (ii && (prev[0] !== drag.offset[0] || prev[1] !== drag.offset[1])) {
        onChange({ ...settings, inspectionItems: settings.inspectionItems!.map(x => x.id === ii.id ? { ...x, offset: drag.offset } : x) });
      }
      setDrag(null); return;
    }
    if (drag && 'revisionMarker' in drag) {
      const rm = settings.revisionMarkers?.find(x => x.id === drag.revisionMarker);
      if (rm && layout && (rm.at[0] !== drag.at[0] || rm.at[1] !== drag.at[1])) {
        if (!borderZoneFor(settings.sheet, drag.at, layout.frame)) {
          setMessage('Revision marker must stay inside the sheet frame.');
        } else {
          onChange({ ...settings, revisionMarkers: settings.revisionMarkers!.map(x => x.id === rm.id ? { ...x, at: drag.at } : x) });
          setMessage(null);
        }
      }
      setDrag(null); return;
    }
    if (drag && 'note' in drag) {
      const n = settings.notes?.find(x => x.id === drag.note);
      if (n && (n.at[0] !== drag.at[0] || n.at[1] !== drag.at[1])) onChange({ ...settings, notes: settings.notes!.map(x => x.id === n.id ? { ...x, at: drag.at } : x) });
      setDrag(null); return;
    }
    if (drag && !('pan' in drag)) {
      const d = settings.dimensions.find(x => x.id === drag.id);
      if (d && (d.place[0] !== drag.place[0] || d.place[1] !== drag.place[1])) {
        commitDims(settings.dimensions.map(x => x.id !== d.id ? x : x.kind === 'linear' && views
          ? { ...x, place: drag.place, orient: orientFor(pointIn(projectionOf(views, sheet ?? undefined, x.view)!, x.a, bodyMassSources), pointIn(projectionOf(views, sheet ?? undefined, x.view)!, x.b, bodyMassSources), drag.place) } : { ...x, place: drag.place }));
      }
    }
    setDrag(null);
  };
  const onWheel = (e: React.WheelEvent) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    const q = sheetPoint(e.clientX, e.clientY); if (!q) return;
    const k = wheelZoomFactor(e), [x, y, w, h] = viewBox, nw = Math.min(W * 4, Math.max(20, w * k)), f = nw / w;
    setBox([q[0] - (q[0] - x) * f, q[1] - (q[1] - y) * f, nw, h * f]);
  };

  const commitCenterMarkGroup = () => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (pending?.kind !== 'center-mark-group' || !views || !sourceCurrent || busy) return;
    if (pending.source.projection !== views || pending.source.settings !== settings) {
      cancel(); setMessage('The drawing changed. Select the hole row again.'); return;
    }
    if (pending.members.length < MIN_CENTER_MARK_GROUP_MEMBERS) {
      setMessage(`Select at least ${MIN_CENTER_MARK_GROUP_MEMBERS} collinear equal-radius holes.`); return;
    }
    const verified = resolveCenterMarkGroup(views[pending.view], pending.members, pending.view);
    if (!verified.ok) { setMessage(verified.reason); return; }
    const item: DrawingCenterMarkGroup = {
      id: newCenterMarkGroupId(wholeSettings.centerMarkGroups),
      kind: 'linear',
      view: pending.view,
      members: pending.members,
      connectingLines: true,
    };
    if (!onChange({ ...settings, centerMarkGroups: [...(settings.centerMarkGroups ?? []), item] })) return;
    setPending(null);
    setMessage(null);
    setTool('select');
    setSelected({ kind: 'center-mark-group', id: item.id });
    setSelectedTarget(null);
    setSelectedFrame(null);
  };

  const toggleCenterMarkGroupLines = (id: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    if (settings.centerMarkGroups?.filter(g => g.id === id).length !== 1) return;
    onChange({
      ...settings,
      centerMarkGroups: settings.centerMarkGroups.map(g => g.id === id ? { ...g, connectingLines: !g.connectingLines } : g),
    });
  };

  const toggleCenterOfMassHidden = (id: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    if (settings.centerOfMass?.filter(cm => cm.id === id).length !== 1) return;
    onChange({
      ...settings,
      centerOfMass: settings.centerOfMass.map(cm => {
        if (cm.id !== id) return cm;
        if (cm.hidden) {
          const { hidden: _h, ...rest } = cm; void _h;
          return rest;
        }
        return { ...cm, hidden: true as const };
      }),
    });
  };

  const toggleOrdinateMemberJog = (groupId: string, memberId: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const group = settings.ordinateGroups?.find(g => g.id === groupId);
    if (!group) return;
    onChange({
      ...settings,
      ordinateGroups: settings.ordinateGroups!.map(g => g.id !== groupId ? g : {
        ...g,
        members: g.members.map(m => {
          if (m.id !== memberId) return m;
          if (m.jog !== undefined) {
            const { jog: _j, ...rest } = m; void _j;
            return rest;
          }
          return { ...m, jog: 5 };
        }),
      }),
    });
  };

  const removeOrdinateMember = (groupId: string, memberId: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const group = settings.ordinateGroups?.find(g => g.id === groupId);
    if (!group) return;
    onChange({
      ...settings,
      ordinateGroups: settings.ordinateGroups!.map(g => g.id !== groupId ? g : {
        ...g,
        members: g.members.filter(m => m.id !== memberId),
      }),
    });
  };

  const moveOrdinateBaseline = (groupId: string, delta: number) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const group = settings.ordinateGroups?.find(g => g.id === groupId);
    if (!group) return;
    onChange({
      ...settings,
      ordinateGroups: settings.ordinateGroups!.map(g => g.id === groupId ? { ...g, lineCoord: Math.round((g.lineCoord + delta) * 1000) / 1000 } : g),
    });
  };

  const toggleOrdinateAutoSpace = (groupId: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const group = settings.ordinateGroups?.find(g => g.id === groupId);
    if (!group) return;
    onChange({
      ...settings,
      ordinateGroups: settings.ordinateGroups!.map(g => {
        if (g.id !== groupId) return g;
        if (g.autoSpace === false) {
          const { autoSpace: _a, ...rest } = g; void _a;
          return rest;
        }
        return { ...g, autoSpace: false };
      }),
    });
  };

  const removeBaselineMember = (groupId: string, memberId: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const group = settings.baselineGroups?.find(g => g.id === groupId);
    if (!group) return;
    onChange({
      ...settings,
      baselineGroups: settings.baselineGroups!.map(g => g.id !== groupId ? g : {
        ...g,
        members: g.members.filter(m => m.id !== memberId),
      }),
    });
  };

  const moveBaselineLine = (groupId: string, delta: number) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const group = settings.baselineGroups?.find(g => g.id === groupId);
    if (!group) return;
    onChange({
      ...settings,
      baselineGroups: settings.baselineGroups!.map(g => g.id === groupId ? { ...g, lineCoord: Math.round((g.lineCoord + delta) * 1000) / 1000 } : g),
    });
  };

  const commitHoleTable = () => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (pending?.kind !== 'hole-table' || !views || !layout || busy || !sourceCurrent) return;
    if (pending.source.projection !== views || pending.source.settings !== settings) {
      cancel(); setMessage('The drawing changed. Start the hole table again.'); return;
    }
    if (!pending.members.length || pending.members.length > HOLE_TABLE_MAX_MEMBERS) {
      setMessage(`Select 1 to ${HOLE_TABLE_MAX_MEMBERS} plain through-holes before creating the hole table.`); return;
    }
    const table: DrawingHoleTable = {
      id: newHoleTableId(wholeSettings.holeTables),
      view: pending.view,
      origin: pending.origin,
      members: pending.members,
    };
    if (!onChange({ ...settings, holeTables: [...(settings.holeTables ?? []), table] })) return;
    setPending(null);
    setTool('select');
    setSelected({ kind: 'hole-table', id: table.id });
    setSelectedTarget(null);
    setSelectedFrame(null);
    setMessage(null);
  };

  const renameHoleTableTag = (tableId: string, memberId: string, rawTag: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const table = settings.holeTables?.find(t => t.id === tableId);
    if (!table) return;
    if (!holeTagOk(rawTag)) { setMessage('Hole tag must be 1–16 printable characters.'); return; }
    const tag = rawTag.trim();
    if (table.members.some(m => m.id !== memberId && m.tag.toUpperCase() === tag.toUpperCase())) {
      setMessage(`Tag "${tag}" is already used in hole table ${tableId}.`); return;
    }
    if (onChange({
      ...settings,
      holeTables: settings.holeTables!.map(t => t.id !== tableId ? t : {
        ...t,
        members: t.members.map(m => m.id === memberId ? { ...m, tag } : m),
      }),
    })) setMessage(null);
  };

  const moveHoleTableRow = (tableId: string, memberId: string, delta: -1 | 1) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const table = settings.holeTables?.find(t => t.id === tableId);
    if (!table) return;
    const idx = table.members.findIndex(m => m.id === memberId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= table.members.length) return;
    const members = [...table.members];
    [members[idx], members[nextIdx]] = [members[nextIdx], members[idx]];
    onChange({
      ...settings,
      holeTables: settings.holeTables!.map(t => t.id === tableId ? { ...t, members } : t),
    });
  };

  const nudgeHoleTable = (tableId: string, dx: number, dy: number) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent || !layout) return;
    const table = settings.holeTables?.find(t => t.id === tableId);
    if (!table) return;
    const base: XY = table.at ?? [layout.frame[0] + 6, layout.frame[3] - 6];
    const corner = table.at ? (table.corner ?? 'top-left') : 'bottom-left';
    onChange({
      ...settings,
      holeTables: settings.holeTables!.map(t => t.id === tableId ? { ...t, at: [Math.round((base[0] + dx) * 100) / 100, Math.round((base[1] + dy) * 100) / 100], corner } : t),
    });
  };

  const nudgeRevisionMarker = (id: string, dx: number, dy: number) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent || !layout) return;
    const rm = settings.revisionMarkers?.find(x => x.id === id);
    if (!rm) return;
    const nextAt: XY = [Math.round((rm.at[0] + dx) * 10) / 10, Math.round((rm.at[1] + dy) * 10) / 10];
    if (!borderZoneFor(settings.sheet, nextAt, layout.frame)) {
      setMessage('Revision marker cannot move outside the sheet frame.');
      return;
    }
    if (onChange({ ...settings, revisionMarkers: settings.revisionMarkers!.map(x => x.id === id ? { ...x, at: nextAt } : x) })) setMessage(null);
  };

  const toggleRevisionMarkerHidden = (id: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    if (settings.revisionMarkers?.filter(rm => rm.id === id).length !== 1) return;
    onChange({
      ...settings,
      revisionMarkers: settings.revisionMarkers.map(rm => {
        if (rm.id !== id) return rm;
        if (rm.hidden) {
          const { hidden: _h, ...rest } = rm; void _h;
          return rest;
        }
        return { ...rm, hidden: true as const };
      }),
    });
  };

  const addInspectionItemForDim = (dim: DrawingDimension) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const eligible = inspectionItemEligible(dim);
    if (!eligible.ok) { setMessage(eligible.reason); return; }
    const existing = wholeSettings.inspectionItems ?? [];
    if (existing.some(item => item.dim === dim.id)) {
      setMessage(`Dimension ${dim.id} already has an inspection item.`); return;
    }
    const item: DrawingInspectionItem = {
      id: newInspectionItemId(existing, wholeSettings.inspectionBaselines ?? []),
      number: nextInspectionNumber(existing, wholeSettings.inspectionBaselines ?? []),
      dim: dim.id,
      targetKey: dimensionTargetKey(dim),
    };
    const nextWhole: DrawingSettings = {
      ...wholeSettings,
      inspectionItems: [...existing, item],
    };
    const withInspectionTable = nextWhole.tables?.some(t => t.from === 'inspection')
      ? nextWhole
      : withTable(nextWhole, 'inspection', true);
    if (!commitWhole(withInspectionTable)) return;
    setSelected({ kind: 'inspection-item', id: item.id });
    setSelectedTarget(null);
    setSelectedFrame(null);
    setMessage(null);
  };

  const renumberInspectionItem = (id: string, raw: string) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const parsed = Number(raw.trim());
    const existing = wholeSettings.inspectionItems ?? [];
    const currentItem = existing.find(item => item.id === id);
    if (!currentItem) return;
    const check = validateInspectionNumber(parsed, existing, id);
    if (!check.ok) { setMessage(check.reason); return; }
    if (check.number === currentItem.number) return;
    const updated: DrawingInspectionItem = { ...currentItem, number: check.number };
    const nextItems = existing.map(item => item.id === id ? updated : item);
    if (!commitWhole({ ...wholeSettings, inspectionItems: nextItems })) return;
    const reusedFrom = inspectionNumberReuseRevision(updated, wholeSettings.inspectionBaselines ?? []);
    setMessage(reusedFrom ? `Warning: number ${check.number} was previously used in revision ${reusedFrom} for a different requirement.` : null);
  };

  const recordInspectionBaseline = () => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const rev = wholeSettings.revision?.trim();
    if (!rev) { setMessage('Set a Revision label before recording an inspection baseline.'); return; }
    if (!allInspectionResolved.length) { setMessage('Add at least one inspection item before recording a baseline.'); return; }
    const existing = wholeSettings.inspectionBaselines ?? [];
    if (existing.some(b => b.revision === rev)) {
      setMessage(`Inspection baseline for revision ${rev} is already recorded and cannot be overwritten.`); return;
    }
    const snapshot = captureInspectionBaseline(rev, allInspectionResolved);
    if (commitWhole({ ...wholeSettings, inspectionBaselines: [...existing, snapshot] })) setMessage(null);
  };

  const exportInspectionCsv = () => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (!exportableSheet || !views || busy || !sourceCurrent) return;
    const result = inspectionListCsv(title, wholeSettings, allInspectionResolved, presetFor(wholeSettings));
    if (!result.ok) {
      onToast({ title: 'Inspection CSV not written', hint: result.error, detail: '' });
      return;
    }
    downloadBytes(new TextEncoder().encode(result.csv), `${fileName}-inspection.csv`, 'text/csv;charset=utf-8');
  };

  const updateEdgeCondition = (id: string, patch: Partial<Pick<DrawingEdgeCondition, 'sign' | 'direction' | 'upperMm' | 'lowerMm' | 'allAround' | 'place'>>) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (busy || !sourceCurrent) return;
    const target = settings.edgeConditions?.find(ec => ec.id === id);
    if (!target) return;
    const nextSign = patch.sign ?? target.sign;
    const nextDir = patch.direction ?? target.direction;
    const nextUpper = nextSign === 'unspecified' ? undefined : ('upperMm' in patch ? patch.upperMm : target.upperMm);
    const nextLower = nextSign === 'unspecified' ? undefined : ('lowerMm' in patch ? patch.lowerMm : target.lowerMm);
    const check = checkEdgeConditionValues(nextSign, nextDir, nextUpper, nextLower);
    if (!check.ok) { setMessage(check.reason); return; }
    const { upperMm: _u, lowerMm: _l, allAround: _a, ...base } = target; void _u; void _l; void _a;
    const nextAllAround = 'allAround' in patch ? patch.allAround : target.allAround;
    const updated: DrawingEdgeCondition = {
      ...base,
      sign: nextSign,
      direction: nextDir,
      place: patch.place ?? target.place,
      ...(nextUpper !== undefined ? { upperMm: nextUpper } : {}),
      ...(nextLower !== undefined ? { lowerMm: nextLower } : {}),
      ...(nextAllAround ? { allAround: true as const } : {}),
    };
    if (onChange({ ...settings, edgeConditions: settings.edgeConditions!.map(ec => ec.id === id ? updated : ec) })) setMessage(null);
  };

  const removeAnnotation = ({ kind, id }: SheetAnnotationSelection) => {
    const { exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog } = getLate();
    if (kind === 'edge-condition') {
      if (settings.edgeConditions?.filter(ec => ec.id === id).length !== 1) return;
      const kept = settings.edgeConditions.filter(ec => ec.id !== id);
      const next = { ...settings };
      if (kept.length) next.edgeConditions = kept;
      else delete next.edgeConditions;
      if (!onChange(next)) return;
    } else if (kind === 'inspection-item') {
      const existing = wholeSettings.inspectionItems ?? [];
      if (existing.filter(ii => ii.id === id).length !== 1) return;
      const kept = existing.filter(ii => ii.id !== id);
      const next = { ...wholeSettings };
      if (kept.length) next.inspectionItems = kept;
      else delete next.inspectionItems;
      if (!commitWhole(next)) return;
    } else if (kind === 'revision-marker') {
      if (settings.revisionMarkers?.filter(rm => rm.id === id).length !== 1) return;
      const kept = settings.revisionMarkers.filter(rm => rm.id !== id);
      const next = { ...settings };
      if (kept.length) next.revisionMarkers = kept;
      else delete next.revisionMarkers;
      if (!onChange(next)) return;
    } else if (kind === 'hole-table') {
      if (settings.holeTables?.filter(ht => ht.id === id).length !== 1) return;
      const kept = settings.holeTables.filter(ht => ht.id !== id);
      const next = { ...settings };
      if (kept.length) next.holeTables = kept;
      else delete next.holeTables;
      if (!onChange(next)) return;
    } else if (kind === 'ordinate-group') {
      if (settings.ordinateGroups?.filter(og => og.id === id).length !== 1) return;
      const kept = settings.ordinateGroups.filter(og => og.id !== id);
      const next = { ...settings };
      if (kept.length) next.ordinateGroups = kept;
      else delete next.ordinateGroups;
      if (!onChange(next)) return;
    } else if (kind === 'baseline-group') {
      if (settings.baselineGroups?.filter(bg => bg.id === id).length !== 1) return;
      const kept = settings.baselineGroups.filter(bg => bg.id !== id);
      const next = { ...settings };
      if (kept.length) next.baselineGroups = kept;
      else delete next.baselineGroups;
      if (!onChange(next)) return;
    } else if (kind === 'center-of-mass') {
      if (settings.centerOfMass?.filter(cm => cm.id === id).length !== 1) return;
      const kept = settings.centerOfMass.filter(cm => cm.id !== id);
      const next = { ...settings };
      if (kept.length) next.centerOfMass = kept;
      else delete next.centerOfMass;
      if (!onChange(next)) return;
    } else if (kind === 'virtual-sharp') {
      if (settings.virtualSharps?.filter(vs => vs.id === id).length !== 1) return;
      const kept = settings.virtualSharps.filter(vs => vs.id !== id);
      const next = { ...settings };
      if (kept.length) next.virtualSharps = kept;
      else delete next.virtualSharps;
      if (!onChange(next)) return;
    } else if (kind === 'bisector-centerline') {
      if (settings.bisectorCenterlines?.filter(cl => cl.id === id).length !== 1) return;
      const kept = settings.bisectorCenterlines.filter(cl => cl.id !== id);
      const next = { ...settings };
      if (kept.length) next.bisectorCenterlines = kept;
      else delete next.bisectorCenterlines;
      if (!onChange(next)) return;
    } else if (kind === 'center-mark-group') {
      if (settings.centerMarkGroups?.filter(g => g.id === id).length !== 1) return;
      const kept = settings.centerMarkGroups.filter(g => g.id !== id);
      const next = { ...settings };
      if (kept.length) next.centerMarkGroups = kept;
      else delete next.centerMarkGroups;
      if (!onChange(next)) return;
    } else if (kind === 'arc-centerline') {
      if (settings.arcCenterlines?.filter(ac => ac.id === id).length !== 1) return;
      const kept = settings.arcCenterlines.filter(ac => ac.id !== id);
      const next = { ...settings };
      if (kept.length) next.arcCenterlines = kept;
      else delete next.arcCenterlines;
      if (!onChange(next)) return;
    } else if (kind === 'note') {
      if (settings.notes?.filter(note => note.id === id).length !== 1) return;
      const notes = settings.notes.filter(note => note.id !== id);
      const next = { ...settings };
      if (notes.length) next.notes = notes;
      else delete next.notes;
      if (!onChange(next)) return;
    } else {
      if (settings.dimensions.filter(dim => dim.id === id).length !== 1) return;
      const loss = drawingFixControlLoss(settings, { kind: 'remove', dim: id });
      if (loss.length) {
        requestControlDeletion(loss, () => {
          if (onChange({ ...settings, dimensions: settings.dimensions.filter(dim => dim.id !== id),
            ...(settings.frames?.some(frame => frame.dim === id) ? { frames: settings.frames.filter(frame => frame.dim !== id) } : {}) })) setSelected(null);
        });
        return;
      }
      if (!commitDims(settings.dimensions.filter(dim => dim.id !== id))) return;
    }
    if (selected?.kind === kind && selected.id === id) setSelected(null);
    if (kind === 'note') setNoteDraft(null);
  };
  return { onPointerDown, onPointerMove, onPointerUp, onWheel, commitCenterMarkGroup, toggleCenterMarkGroupLines, toggleCenterOfMassHidden, toggleOrdinateMemberJog, removeOrdinateMember, moveOrdinateBaseline, toggleOrdinateAutoSpace, removeBaselineMember, moveBaselineLine, commitHoleTable, renameHoleTableTag, moveHoleTableRow, nudgeHoleTable, nudgeRevisionMarker, toggleRevisionMarkerHidden, addInspectionItemForDim, renumberInspectionItem, recordInspectionBaseline, exportInspectionCsv, updateEdgeCondition, removeAnnotation };
}
