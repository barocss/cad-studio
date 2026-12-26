import { captureNoteTarget, resolveNoteLeader } from '@barocss/cad-model/drawing/noteTargets';
import { nextStandaloneFrameId } from './frameIdentity';
import type { DetailCropHit, SectionCutHit } from './sectionCutDrag';
import { reconnectDetailDiameter, visibleDetailRim } from './detailDiameterReattachment';
import { drawingBrokenEdgeAt } from './drawingBrokenPick';
import { withDatumTargetAreaDraft } from './datumTargetAreaDraft';
import { drawingFixControlLoss } from '@barocss/cad-model/drawing/fixProtection';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { ProjectedEdge } from '@barocss/cad';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { presetFor } from '@barocss/cad-model/drawing';
import { buildSheet, placementOf } from '@barocss/cad-model/drawing';
import type { SheetAnnotationSelection } from '@barocss/cad-model/io/svg';
import { mergeSheet, moveToSheet } from '@barocss/cad-model/drawing';
import { fromSheet } from '@barocss/cad-model/drawing';
import { angleBetween, inView, resolveLine, newDimensionId, orientFor, resolveDimension, roundIn } from '@barocss/cad-model/drawing';
import { pickArcLengthEdge } from '@barocss/cad-model/drawing/arcLength';
import { pickChamferLineEdge, resolveChamferEdges } from '@barocss/cad-model/drawing/chamferDim';
import { pickRadialThicknessCircle, resolveRadialThicknessEdges } from '@barocss/cad-model/drawing/radialThickness';
import { pickCylinderSilhouette } from '@barocss/cad-model/drawing/cylinderDiameter';
import { pickCircleSeparationEdge, resolveCircleSeparationEdges } from '@barocss/cad-model/drawing/circleSeparation';
import { newArcCenterlineId, pickArcCenterlineEdge, resolveArcCenterline } from '@barocss/cad-model/drawing/arcCenterline';
import { pickCenterMarkGroupCircle, validateCenterMarkGroupCandidate } from '@barocss/cad-model/drawing/centerMarkGroup';
import { newBisectorCenterlineId, pickBisectorCenterlineEdge, resolveBisectorCenterline } from '@barocss/cad-model/drawing/bisectorCenterline';
import { newVirtualSharpId, pickVirtualSharpEdge, resolveVirtualSharp } from '@barocss/cad-model/drawing/virtualSharp';
import { newCenterOfMassId } from '@barocss/cad-model/drawing/centerOfMass';
import { baselineAxisFor, newBaselineGroupId, newBaselineMemberId, type SheetViewId } from '@barocss/cad-model/drawing';
import { newOrdinateGroupId, newOrdinateMemberId, ordinateAxisFor } from '@barocss/cad-model/drawing/ordinate';
import { HOLE_TABLE_MAX_MEMBERS, newHoleTableMemberId, nextHoleTableTag, qualifyHoleTableRim } from '@barocss/cad-model/drawing/holeTable';
import { checkEdgeConditionValues, newEdgeConditionId, pickEdgeConditionEdge, resolveEdgeCondition } from '@barocss/cad-model/drawing/edgeCondition';
import { DETAIL_PARENTS, type DetailParent, type DrawingDetail } from '@barocss/cad-model/drawing';
import { annotatedDetailLetters, isDetailRef, isPictorialView, isSectionRef, isViewId, nextSectionId, reservedDetailLetters, sectionsOf, type CircleSeparationMode, type DetailShape, type DrawingArcCenterline, type DrawingBaselineGroup, type DrawingBisectorCenterline, type DrawingCenterOfMass, type DrawingEdgeCondition, type DrawingHoleTableMember, type DrawingOrdinateGroup, type DrawingVirtualSharp, type DimView, type DrawingNote, type EdgeRef, type DrawingDimension, type DrawingSettings, type DrawingViews, type SectionViewId, type Vec3, type ViewId, type XY } from '@barocss/cad-model/drawing';
import { today } from '../useDrawingSheet';
import { nextDatumTargetIdentity } from './datumTargetIdentity';
import type { DatumTargetDraft } from './DatumTargetsEditor';
import { checkDatumTargetOptions, datumTargetConflicts, resolveDatumTarget, type DatumTargetPoint } from '@barocss/cad-model/drawing/datumTargets';
import { type DrawingDatumTarget } from '@barocss/cad-model/drawing';
import { checkDrawingFrames, readFrames } from '@barocss/cad-model/drawing/controls';
import { type DrawingFrame } from '@barocss/cad-model/drawing';
import { endpointSnap, pointIn } from './workspaceSnap';
import { detailFor, showDetailHidden, viewLabel, type DiameterReattachment, type DimensionGroupDrag, type EdgeConditionDraft, type Hover, type Pending, type Tool } from './workspaceTypes';
import { dimensionPairLabelsMoved, drawingDimensionPair, moveDrawingDimensionPair, type DrawingDimensionPair } from '../../app/drawingDimensionGroup';
import { loadStudioLocale, t as studioT, type StudioMessageKey } from '../../i18n/studioI18n';
const msg = (key: StudioMessageKey) => studioT(loadStudioLocale(), key);
export interface CreateDrawingAnnotationActionsContext {
  sourceDoc: StudioDoc;
  wholeSettings: DrawingSettings;
  current: number;
  settings: DrawingSettings;
  scopeRead: { scope: import("@barocss/cad-model/drawing").DrawingScope; error: string | null; } | { scope: import("@barocss/cad-model/drawing").DrawingScope | null; error: string; };
  scope: import("@barocss/cad-model/drawing").DrawingScope;
  doc: StudioDoc;
  model: StudioDoc;
  currentModel: import("react").RefObject<StudioDoc>;
  bodies: readonly BodyResult[] | undefined;
  views: DrawingViews | null;
  projectionCurrent: boolean;
  busy: boolean;
  title: string;
  cuts: import("@barocss/cad-model/drawing").SheetSection[];
  layout: import("@barocss/cad-model/drawing").SheetLayout | null;
  callout: ((edge: string, diameter?: number, f?: import("@barocss/cad-model/drawing").LengthFormat) => string | null) & { holeKind: (edge: string) => string | null; patternQuantity: (view: ViewId, edge: string, radius: number) => number | null | undefined; stalePatternSpacing: (dimension: DrawingDimension) => boolean; };
  threads: Map<string, import("@barocss/cad-model/app").FaceThread>;
  bom: import("@barocss/cad-model/doc/domainTypes").Bom | null;
  tableContentOf: (x: import("@barocss/cad-model/drawing").DrawingTable, context?: { resolved: readonly import("@barocss/cad-model/drawing").Resolved[]; settings: DrawingSettings; }) => import("@barocss/cad-model/drawing").TableContent | { error: string; };
  weldJoints: readonly import("@barocss/cad-model/frames/welds").WeldJoint[] | undefined;
  bodyFaces: Record<string, string[]> | undefined;
  bodyMassSources: Map<string, import("@barocss/cad-model/drawing/centerOfMass").DrawingBodyMassSource> | undefined;
  svgSectionTextClearance: boolean;
  sheet: import("@barocss/cad-model/drawing").Sheet | null;
  comBodyList: import("@barocss/cad-model/drawing/centerOfMass").DrawingBodyMassSource[];
  activeComBodyKey: string;
  projectionActionOwner: {};
  liveProjectionAction: import("react").RefObject<{}>;
  commitWhole: (next: DrawingSettings) => boolean;
  onChange: (next: DrawingSettings) => boolean;
  cropReady: boolean;
  cropOwner: {};
  liveCrop: import("react").RefObject<{ owner: {}; settings: DrawingSettings; ready: boolean; model: StudioDoc; }>;
  tool: Tool;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  circleGapMode: CircleSeparationMode;
  setCircleGapMode: import("react").Dispatch<import("react").SetStateAction<CircleSeparationMode>>;
  ecDraft: EdgeConditionDraft;
  pending: Pending | null;
  setPending: import("react").Dispatch<import("react").SetStateAction<Pending | null>>;
  selected: SheetAnnotationSelection | null;
  setSelected: import("react").Dispatch<import("react").SetStateAction<SheetAnnotationSelection | null>>;
  groupReady: boolean;
  setSelectedTarget: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setSelectedFrame: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setRimChoice: import("react").Dispatch<import("react").SetStateAction<{ view: DimView; projection: DrawingViews; settings: DrawingSettings; rims: readonly ProjectedEdge[]; } | null>>;
  currentRimChoice: { view: DimView; projection: DrawingViews; settings: DrawingSettings; rims: readonly ProjectedEdge[]; } | null;
  rimLabel: (edge: ProjectedEdge) => string;
  reattach: DiameterReattachment | null;
  setReattach: import("react").Dispatch<import("react").SetStateAction<DiameterReattachment | null>>;
  currentReattachment: DiameterReattachment | null;
  setTargetChoices: import("react").Dispatch<import("react").SetStateAction<DrawingDatumTarget[]>>;
  reselectTarget: DrawingDatumTarget | null;
  setReselectTarget: import("react").Dispatch<import("react").SetStateAction<DrawingDatumTarget | null>>;
  targetDraft: DatumTargetDraft;
  selectAnnotationRow: (kind: SheetAnnotationSelection["kind"], id: string) => void;
  setRadiusMove: import("react").Dispatch<import("react").SetStateAction<{ owner: object; dim: DrawingDimension; preview?: XY; } | null>>;
  setMessage: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  requestControlDeletion: (loss: string[], run: () => void) => void;
  setDrag: import("react").Dispatch<import("react").SetStateAction<DimensionGroupDrag | { id: string; place: XY; } | { ordinate: string; lineCoord: number; } | { baseline: string; lineCoord: number; } | { edgeCondition: string; place: XY; } | { target: string; original: DrawingDatumTarget; place: XY; } | { standaloneFrame: string; original: Extract<DrawingFrame, { view: DimView }>; place: XY; } | { note: string; at: XY; grab: XY; } | { revisionMarker: string; at: XY; grab: XY; } | { inspectionItem: string; offset: XY; startPointer: XY; initialOffset: XY; } | { detail: string; original: DrawingDetail; owner: object; initialAt: XY; initialPointer: XY; at: XY; grab: XY; } | { detailCrop: string; original: DrawingDetail; owner: object; mode: "move" | "resize"; initialCenter: XY; initialPointer: XY; center: XY; radius: number; placement: DetailCropHit["placement"]; } | { sectionCut: string; original: SectionCutHit["section"]; hit: SectionCutHit; at: number; } | { removed: string; at: XY; grab: XY; } | { sheetTable: string; box: readonly [number, number, number, number]; at: XY; grab: XY; } | { stdView: SheetViewId; startPointer: XY; delta: XY; freeMove?: boolean; } | { pan: XY; box: [number, number, number, number]; } | null>>;
  detailShape: DetailShape;
  clearDimensionGroup: () => void;
  noteDraft: string | null;
  setNoteDraft: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  noteAttach: { note: DrawingNote; owner: object; choices?: { view: ViewId; points: DatumTargetPoint[]; }; } | null;
  setNoteAttach: import("react").Dispatch<import("react").SetStateAction<{ note: DrawingNote; owner: object; choices?: { view: ViewId; points: DatumTargetPoint[]; }; } | null>>;
  noteAttachReady: boolean;
  setTypeNote: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  svg: import("react").RefObject<SVGSVGElement | null>;
  lossByDimension: Map<string, string>;
  sheetPoint: (clientX: number, clientY: number) => XY | null;
  mmPerPx: () => number;
  placementAt: (v: DimView) => import("@barocss/cad-model/drawing").ViewPlacement | undefined;
  projectionAt: (v: DimView) => import("@barocss/cad").BrepProjection | undefined;
  getLate: () => {
    setInspectorTabState: import("react").Dispatch<import("react").SetStateAction<import("./inspectorTabState").InspectorTabState>>;
    focusChecksTargetTab: (id: string) => void;
  };
}
export function createDrawingAnnotationActions(ctx: CreateDrawingAnnotationActionsContext) {
  const { sourceDoc, wholeSettings, current, settings, scopeRead, scope, doc, model, currentModel, bodies, views, projectionCurrent, busy, title, cuts, layout, callout, threads, bom, tableContentOf, weldJoints, bodyFaces, bodyMassSources, svgSectionTextClearance, sheet, comBodyList, activeComBodyKey, projectionActionOwner, liveProjectionAction, commitWhole, onChange, cropReady, cropOwner, liveCrop, tool, setTool, circleGapMode, setCircleGapMode, ecDraft, pending, setPending, selected, setSelected, groupReady, setSelectedTarget, setSelectedFrame, setRimChoice, currentRimChoice, rimLabel, reattach, setReattach, currentReattachment, setTargetChoices, reselectTarget, setReselectTarget, targetDraft, selectAnnotationRow, setRadiusMove, setMessage, requestControlDeletion, setDrag, detailShape, clearDimensionGroup, noteDraft, setNoteDraft, noteAttach, setNoteAttach, noteAttachReady, setTypeNote, svg, lossByDimension, sheetPoint, mmPerPx, placementAt, projectionAt, getLate } = ctx;
  const placingAt = (clientX: number, clientY: number): Hover | null => {
    if (!pending || pending.kind === 'note' || pending.kind === 'detail-center' || pending.kind === 'arc-centerline' || pending.kind === 'center-mark-group' || pending.kind === 'bisector-centerline' || pending.kind === 'virtual-sharp' || pending.kind === 'ordinate-members' || pending.kind === 'baseline-members' || pending.kind === 'hole-table' || ((pending.kind === 'linear' || pending.kind === 'angle') && !pending.b) || (pending.kind === 'chamfer' && !pending.adjacent) || ((pending.kind === 'radial-thickness' || pending.kind === 'circle-separation') && !pending.second) || (pending.kind === 'cylinder-diameter' && !pending.cylinder)) return null;
    const q = sheetPoint(clientX, clientY), v = q && placementAt(pending.view);
    return q && v ? { q, view: pending.view, at: fromSheet(v, q), snap: null, edge: null } : null;
  };

  const commitDims = (dimensions: DrawingDimension[]) => onChange({ ...settings, dimensions });
  const changeDimensionTemplate = (id: string, template: string | undefined) => {
    const clean = template?.trim();
    commitDims(settings.dimensions.map(d => {
      if (d.id !== id) return d;
      if (!clean) { const { template: _t, ...rest } = d; void _t; return rest as DrawingDimension; }
      return { ...d, template: clean };
    }));
  };
  const resolveDimensionGroup = (ids: readonly [string, string]) => {
    if (!groupReady || !sheet || !layout || currentModel.current !== model ||
        liveProjectionAction.current !== projectionActionOwner) return;
    const pair = drawingDimensionPair(settings.dimensions, wholeSettings.dimensions, ids,
      dimension => sheet.dimensions.some(result => result.ok && result.dim === dimension));
    const placement = pair && placementOf(layout, sheet, pair[0].view);
    if (pair && placement && !placement.hidden && !placement.breaks && placement.scale > 0) return { pair, scale: placement.scale };
  };
  const previewDimensionGroup = (pair: DrawingDimensionPair, scale: number, paperDelta: number) => {
    if (!views || !layout || !sheet) return;
    const dimensions = moveDrawingDimensionPair(settings.dimensions, pair, scale, paperDelta);
    if (dimensions === settings.dimensions) return;
    const preview = buildSheet(views, layout, { ...settings, dimensions }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts);
    if (dimensionPairLabelsMoved(sheet, preview, pair, paperDelta)) return { dimensions, preview };
  };
  const commitFrames = (frames: DrawingFrame[]) => {
    if (!scopeRead.scope) { setMessage(scopeRead.error ?? 'Invalid drawing scope.'); return false; }
    const cleaned = readFrames(frames) ?? [];
    const { frames: _prevFrames, ...baseSettings } = settings;
    void _prevFrames;
    const nextSheet = cleaned.length ? { ...baseSettings, frames: cleaned } : baseSettings;
    const mergedFrames = mergeSheet(wholeSettings, current, nextSheet).frames ?? [];
    const why = checkDrawingFrames({ frames: mergedFrames }, wholeSettings.frames ?? [])[0];
    if (why) { setMessage(why.message); return false; }
    return onChange(nextSheet);
  };
  const removeFrame = (frame: DrawingFrame) => {
    if (frame.dim !== undefined) return;
    requestControlDeletion(drawingFixControlLoss(settings, { kind: 'remove-frame', frame: frame.id }), () => {
      if (commitFrames((settings.frames ?? []).filter(row => row !== frame && row.id !== frame.id))) {
        setSelectedFrame(null); setDrag(null); setPending(null); setMessage(null);
      }
    });
  };
  const commitTargets = (datumTargets: DrawingDatumTarget[]) => {
    if (!scopeRead.scope) { setMessage(scopeRead.error ?? 'Invalid drawing scope.'); return false; }
    if (datumTargets.length > 200 || datumTargetConflicts(datumTargets).size) { setMessage('Datum targets need at most 200 rows with unique IDs and letter-number pairs.'); return false; }
    // Saved legacy rows may remain untouched while one row is explicitly repaired. New objects stay strict.
    const existing = new Set(settings.datumTargets ?? []), changed = datumTargets.filter(row => !existing.has(row));
    const mergedTargets = mergeSheet(wholeSettings, current, { ...settings, datumTargets }).datumTargets ?? [];
    const conflicts = datumTargetConflicts(mergedTargets);
    // Other sheets (including unresolved targets) reserve their labels too. Untouched legacy peers stay repairable.
    if (mergedTargets.length > 200 || changed.some(row => conflicts.has(row))) {
      setMessage('Datum targets need at most 200 rows with unique IDs and letter-number pairs across all sheets.'); return false;
    }
    const why = checkDatumTargetOptions({ datumTargets: changed })[0];
    if (why) { setMessage(why.message); return false; }
    onChange({ ...settings, datumTargets }); setPending(null); setTargetChoices([]); return true;
  };
  const cancel = () => { setRadiusMove(null); clearDimensionGroup(); setNoteAttach(null); setReattach(null); setRimChoice(null); setPending(null); setTargetChoices([]); setReselectTarget(null); setMessage(null); };
  const startNoteAttach = (note: DrawingNote) => {
    cancel();
    if (noteDraft !== null && noteDraft.trimEnd() !== note.text) { setMessage('Finish the note text edit, then select Attach to endpoint again.'); return; }
    if (!noteAttachReady || settings.notes?.filter(n => n.id === note.id).length !== 1 || !settings.notes.includes(note)) { setMessage('The note or drawing changed. Select the note again when its drawing is ready.'); return; }
    setTool('select'); setDrag(null); setNoteAttach({ note, owner: projectionActionOwner });
    setMessage('Select a visible straight edge endpoint in a front, top or right view on this sheet. Esc cancels.');
    svg.current?.focus();
  };
  const chooseNoteEndpoint = (view: ViewId, point: DatumTargetPoint) => {
    const session = noteAttach, placement = layout?.views[view];
    if (!session || tool !== 'select' || selected?.kind !== 'note' || selected.id !== session.note.id || session.owner !== liveProjectionAction.current || !noteAttachReady || !views || !placement || placement.hidden || placement.breaks || !['front', 'top', 'right'].includes(view)
      || settings.notes?.filter(n => n.id === session.note.id).length !== 1 || !settings.notes.includes(session.note)) {
      setNoteAttach(null); setMessage('The note or drawing changed. Select Attach to endpoint again.'); return;
    }
    const target = captureNoteTarget(views[view], point.edge, point.near);
    if (!target) { setMessage('The current endpoint could not be verified. Select a current straight edge endpoint.'); return; }
    const { sheet: _sheet, ...kept } = session.note; void _sheet;
    const next: DrawingNote = { ...kept, leader: { view, at: inView(views[view], point.near), target } };
    const resolved = resolveNoteLeader(views, next, settings);
    if (!resolved.ok) { setMessage(resolved.reason); return; }
    if (onChange({ ...settings, notes: settings.notes!.map(n => n === session.note ? next : n) })) {
      setNoteAttach(null); setMessage(null); setSelected({ kind: 'note', id: next.id });
    }
  };
  const chooseTarget = (target: DrawingDatumTarget, moving = false) => {
    setSelectedFrame(null);
    if (reselectTarget && !moving) {
      const current = (settings.datumTargets ?? []).filter(row => row.id === reselectTarget.id);
      if (!views || busy || current.length !== 1 || current[0] !== reselectTarget) { setMessage('The target changed or its current drawing is not ready. Select Reselect endpoint again.'); return; }
      const next = { ...reselectTarget, point: target.point } as DrawingDatumTarget, resolved = resolveDatumTarget(views[next.view], next);
      if (!resolved.ok) { setMessage(`${resolved.code}: ${resolved.reason}`); return; }
      if (commitTargets(settings.datumTargets!.map(row => row === reselectTarget ? next : row))) {
        setReselectTarget(null); setTargetChoices([]); setTool('select'); setSelected(null); setSelectedTarget(next.id); setMessage(null);
        getLate().focusChecksTargetTab(next.id);
      }
      return;
    }
    setReselectTarget(null);
    setTargetChoices([]); setPending({ kind: 'datum-target', view: target.view, target, moving });
    setMessage('Click where the target symbol goes. Esc cancels.');
  };
  const placeFrame = (view: DimView, frame?: DrawingFrame) => {
    const placement = placementAt(view);
    if (busy || !views || !placement || placement.hidden) { setMessage('Show the frame view and wait for the current drawing before placing a frame.'); return; }
    if (frame && frame.dim !== undefined) return;
    const id = frame?.id ?? nextStandaloneFrameId(wholeSettings.frames);
    if (id === null) { setMessage('A drawing can contain up to 200 geometric control frames.'); return; }
    cancel(); setSelected(null); setSelectedTarget(null); setSelectedFrame(frame?.id ?? null); setTool('select'); setDrag(null);
    setPending({ kind: 'standalone-frame', view, frame: frame ?? { id, view, place: [0, 0], characteristic: 'position', value: 0.1, datums: [] }, moving: !!frame, settings, sourceDoc, model });
    setMessage(studioT(loadStudioLocale(), 'drawWs.ws.hintStandaloneFrame', { view: viewLabel(view) }));
  };

  /** A line or area target: its points are clicked in a view (a snapped edge end or centre, else the exact point). */
  const pickFreeTarget = (h: Hover, view: ViewId) => {
    const identity = nextDatumTargetIdentity(wholeSettings.datumTargets), round = (p: readonly number[]): XY => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
    if (!identity) { setMessage('A drawing can contain up to 200 datum targets and needs an unused A1–A99 number for a new target.'); return; }
    const picked = round(h.snap ? h.snap.at : h.at);
    const head = { ...identity, view, place: round(h.at) };
    if (targetDraft.kind === 'line') {
      if (pending?.kind !== 'datum-line') { setPending({ kind: 'datum-line', view, from: picked }); setMessage('Click the other end of the target line. Esc cancels.'); return; }
      if (pending.view !== view) { setMessage(`Pick the other end in the ${pending.view} view.`); return; }
      if (pending.from[0] === picked[0] && pending.from[1] === picked[1]) { setMessage('A target line needs two distinct points.'); return; }
      chooseTarget({ ...head, kind: 'line', line: { from: pending.from, to: picked } }); return;
    }
    const number = (v: string) => v.trim() ? Number(v) : NaN;
    const area = targetDraft.shape === 'circle' ? { shape: 'circle' as const, at: picked, d: number(targetDraft.d) } : { shape: 'rect' as const, at: picked, w: number(targetDraft.w), h: number(targetDraft.h) };
    const why = checkDatumTargetOptions({ datumTargets: [{ ...head, kind: 'area', area }] })[0];
    if (why) { setMessage(why.message); return; }
    chooseTarget({ ...head, kind: 'area', area });
  };

  const startCircleSeparationReselect = (id: string) => {
    const originals = settings.dimensions.filter(dim => dim.id === id);
    const original = originals[0];
    if (!views || busy || scope.kind !== 'part' || originals.length !== 1
      || wholeSettings.dimensions.filter(dim => dim.id === id).length !== 1
      || original.kind !== 'circle-separation' || !isViewId(original.view) || original.view === 'iso') return;
    if (placementAt(original.view)?.breaks?.length) {
      setMessage('Circle separation dimensions are not supported on a broken view.');
      return;
    }
    cancel();
    setTool('circle-separation');
    setCircleGapMode(original.mode);
    setSelected({ kind: 'dimension', id });
    setPending({ kind: 'circle-separation', view: original.view, mode: original.mode, reselect: original, source: { projection: views, settings } });
    setMessage(`Select the first disjoint full circle in the ${viewLabel(original.view)} to reconnect ${id}. Esc cancels.`);
  };

  const changeCircleSeparationMode = (id: string, mode: CircleSeparationMode) => {
    if (!views || busy || scope.kind !== 'part') return;
    const originals = settings.dimensions.filter(dim => dim.id === id);
    const orig = originals[0];
    if (originals.length !== 1 || wholeSettings.dimensions.filter(dim => dim.id === id).length !== 1
      || orig.kind !== 'circle-separation' || orig.mode === mode) return;
    const next: DrawingDimension = { ...orig, mode };
    const resolved = resolveDimension(views, next);
    if (!resolved.ok) { setMessage(resolved.reason); return; }
    commitDims(settings.dimensions.map(d => d === orig ? next : d));
    setMessage(null);
  };

  const startCylinderDiameterReselect = (id: string) => {
    const originals = settings.dimensions.filter(dim => dim.id === id);
    const original = originals[0];
    if (!views || busy || scope.kind !== 'part' || originals.length !== 1
      || wholeSettings.dimensions.filter(dim => dim.id === id).length !== 1
      || original.kind !== 'cylinder-diameter' || !isViewId(original.view) || original.view === 'iso') return;
    if (placementAt(original.view)?.breaks?.length) {
      setMessage('Cylinder side diameter dimensions are not supported on a broken view.');
      return;
    }
    cancel();
    setTool('cylinder-diameter');
    setSelected({ kind: 'dimension', id });
    setPending({ kind: 'cylinder-diameter', view: original.view, reselect: original, source: { projection: views, settings } });
    setMessage(`Select a visible cylinder silhouette in the ${viewLabel(original.view)} to reconnect ${id}. Esc cancels.`);
  };

  const startRadialThicknessReselect = (id: string) => {
    const originals = settings.dimensions.filter(dim => dim.id === id);
    const original = originals[0];
    if (!views || busy || scope.kind !== 'part' || originals.length !== 1
      || wholeSettings.dimensions.filter(dim => dim.id === id).length !== 1
      || original.kind !== 'radial-thickness' || !isViewId(original.view) || original.view === 'iso') return;
    if (placementAt(original.view)?.breaks?.length) {
      setMessage('Radial thickness dimensions are not supported on a broken view.');
      return;
    }
    cancel();
    setTool('radial-thickness');
    setSelected({ kind: 'dimension', id });
    setPending({ kind: 'radial-thickness', view: original.view, reselect: original, source: { projection: views, settings } });
    setMessage(`Select the first concentric circle in the ${viewLabel(original.view)} to reconnect ${id}. Esc cancels.`);
  };

  const startChamferReselect = (id: string) => {
    const originals = settings.dimensions.filter(dim => dim.id === id);
    const original = originals[0];
    if (!views || busy || scope.kind !== 'part' || originals.length !== 1
      || wholeSettings.dimensions.filter(dim => dim.id === id).length !== 1
      || original.kind !== 'chamfer' || !isViewId(original.view) || original.view === 'iso') return;
    if (placementAt(original.view)?.breaks?.length) {
      setMessage('Chamfer dimensions are not supported on a broken view.');
      return;
    }
    cancel();
    setTool('chamfer');
    setSelected({ kind: 'dimension', id });
    setPending({ kind: 'chamfer', view: original.view, reselect: original, source: { projection: views, settings } });
    setMessage(`Select the 45° chamfer bevel edge in the ${viewLabel(original.view)} to reconnect ${id}. Esc cancels.`);
  };

  const startReattachment = (id: string) => {
    const originals = settings.dimensions.filter(dim => dim.id === id);
    const original = originals[0];
    const detailRepair = original?.kind === 'diameter' && scope.kind === 'part' && isDetailRef(original.view)
      && cropReady && currentModel.current === model && !!detailFor(settings, original.view)
      && !!sheet?.details?.some(d => `detail:${d.id}` === original.view)
      && !!sheet?.dimensions.some(r => r.dim === original && !r.ok);
    if (!views || busy || originals.length !== 1 || wholeSettings.dimensions.filter(dim => dim.id === id).length !== 1
      || original.kind !== 'diameter' || (!detailRepair && (original.view === 'iso' || !isViewId(original.view) || !lossByDimension.has(id)))) return;
    cancel();
    setTool('diameter');
    setSelected({ kind: 'dimension', id });
    setReattach({ original, settings, projection: views, ...(detailRepair ? { detailOwner: cropOwner } : {}) });
  };

  const cancelReattachment = () => {
    cancel();
    setTool('select');
  };

  const confirmReattachment = () => {
    if (!currentReattachment?.candidate || !views) return;
    const { original, candidate } = currentReattachment;
    let next: typeof original;
    if (currentReattachment.detailOwner) {
      const live = liveCrop.current, pr = projectionAt(original.view), detail = detailFor(settings, original.view);
      if (currentReattachment.detailOwner !== live.owner || !live.ready || currentModel.current !== live.model
        || scope.kind !== 'part' || wholeSettings.dimensions.filter(d => d.id === original.id).length !== 1 || !pr || !detail) { cancelReattachment(); return; }
      const repaired = reconnectDetailDiameter(settings, original, pr, detail, candidate);
      if (!repaired) { setMessage('The selected rim is no longer drawable in this detail. Select a current visible rim.'); return; }
      next = repaired;
    } else {
      const { sig: _sig, was: _was, ...retained } = original;
      void _sig; void _was;
      next = { ...retained, edge: candidate.edge, near: candidate.near };
      const resolved = resolveDimension(views, next);
      if (!resolved.ok) { setMessage(resolved.reason); return; }
    }
    if (commitDims(settings.dimensions.map(dim => dim === original ? next : dim))) {
      cancelReattachment();
    }
  };

  const startDiameter = (view: DimView, edge: ProjectedEdge) => {
    if (!edge.circle || !views || busy) return;
    if (currentRimChoice) svg.current?.focus();
    setRimChoice(null);
    if (currentReattachment) {
      if (view !== currentReattachment.original.view) return;
      if (currentReattachment.detailOwner) {
        const pr = projectionAt(view);
        if (!pr || !visibleDetailRim(pr, edge)) { setMessage('Select a visible circular arc in this detail.'); return; }
      }
      setReattach({ ...currentReattachment,
        candidate: { edge: edge.name, near: [...edge.circle.center] as Vec3, label: rimLabel(edge), diameter: 2 * edge.circle.radius } });
      return;
    }
    setPending({ kind: 'diameter', view, edge: edge.name, near: [...edge.circle.center] as Vec3,
      source: { projection: views, settings }, ...(scope.kind === 'assembly' ? { owner: rimLabel(edge) } : {}) });
  };

  const click = (h: Hover) => {
    if (!views) return;
    if (pending?.kind === 'standalone-frame') return; // Placed directly from its explicit view in onPointerDown.
    setMessage(null);
    if (tool === 'datum-target') {
      if (busy) { setMessage('Wait for the current drawing.'); return; }
      if (pending?.kind === 'datum-target') {
        const currentTarget = pending.moving ? pending.target : withDatumTargetAreaDraft(pending.target, targetDraft);
        const target = { ...currentTarget, place: fromSheet(layout!.views[pending.view], h.q) };
        const why = checkDatumTargetOptions({ datumTargets: [target] })[0];
        if (why) { setMessage(why.message); return; }
        const resolved = resolveDatumTarget(views[pending.view], target);
        if (!resolved.ok) { setMessage(`${resolved.code}: ${resolved.reason}`); return; }
        const rows = settings.datumTargets ?? [];
        const current = rows.filter(t => t.id === target.id);
        if (pending.moving && (current.length !== 1 || current[0] !== pending.target)) { setMessage('The target changed. Select it again before moving its symbol.'); return; }
        if (commitTargets(pending.moving ? rows.map(t => t === pending.target ? target : t) : [...rows, target])) {
          setPending(null); setTool('select'); setSelected(null); setSelectedTarget(target.id);
          getLate().focusChecksTargetTab(target.id);
        }
        return;
      }
      if (!isViewId(h.view)) { setMessage('Datum targets use a base view. Select a point on the front, top or right view.'); return; }
      if (!reselectTarget && targetDraft.kind !== 'point') { pickFreeTarget(h, h.view); return; }
      if (reselectTarget && h.view !== reselectTarget.view) { setMessage(`Select a current endpoint in the target's ${reselectTarget.view} view.`); return; }
      if (!bodies) { setMessage('Wait for the current drawing bodies before selecting a target endpoint.'); return; }
      const identity = nextDatumTargetIdentity(wholeSettings.datumTargets);
      if (!reselectTarget && !identity) { setMessage('A drawing can contain up to 200 datum targets and needs an unused A1–A99 number for a new target.'); return; }
      const pr = views[h.view], placement = layout!.views[h.view];
      const picked = endpointSnap(pr, h.at, 9 * mmPerPx() / placement.scale, bodies);
      if (picked.error) { setMessage(picked.error); return; }
      const candidates = picked.points.map((point): DrawingDatumTarget => reselectTarget ? { ...reselectTarget, point } as DrawingDatumTarget : { ...identity!, view: h.view as ViewId, place: [...h.at] as XY, point, ...(targetDraft.moveable ? { moveable: true as const } : {}) });
      if (!candidates.length) { setMessage('Select a visible straight edge endpoint. Circle centres and curved edges are not supported.'); return; }
      if (candidates.length > 1) { setTargetChoices(candidates); getLate().setInspectorTabState(prev => prev.tab === 'checks' ? prev : { ...prev, tab: 'checks' }); setMessage('Endpoints overlap here. Choose the exact edge and endpoint in Point datum targets.'); return; }
      const resolved = resolveDatumTarget(pr, candidates[0]);
      if (!resolved.ok) { setMessage(`${resolved.code}: ${resolved.reason}`); return; }
      chooseTarget(candidates[0]); return;
    }
    // Where a dimension goes is read in its own view, wherever the pointer is.
    if (pending?.kind === 'note') { addNote(h.q, pending.leader); return; }
    if (tool === 'detail') { pickDetail(h); return; }
    const placing = pending && pending.kind !== 'arc-centerline' && pending.kind !== 'center-mark-group' && pending.kind !== 'bisector-centerline' && pending.kind !== 'virtual-sharp' && pending.kind !== 'ordinate-members' && pending.kind !== 'baseline-members' && ((pending.kind !== 'linear' && pending.kind !== 'angle' && pending.kind !== 'chamfer' && pending.kind !== 'radial-thickness' && pending.kind !== 'cylinder-diameter' && pending.kind !== 'circle-separation') || (pending.kind === 'chamfer' ? !!pending.adjacent : pending.kind === 'radial-thickness' || pending.kind === 'circle-separation' ? !!pending.second : pending.kind === 'cylinder-diameter' ? !!pending.cylinder : !!pending.b));
    const into = placing ? placementAt(pending.view) : null, place = placing && into ? fromSheet(into, h.q) : h.at;
    if (isPictorialView(h.view) && !placing) { setMessage('Dimensions go on the front, top and right views.'); return; }
    const pr = projectionAt(placing ? pending.view : h.view); if (!pr) return;
    if (tool === 'linear') {
      if (pending?.kind === 'linear' && pending.b) {
        const a = pointIn(pr, pending.a, bodyMassSources), b = pointIn(pr, pending.b, bodyMassSources);
        commitDims([...settings.dimensions, { id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames), view: pending.view, kind: 'linear', a: pending.a, b: pending.b, orient: orientFor(a, b, place), place }]);
        setPending(null); return;
      }
      if (pending?.kind === 'linear' && pending.view !== h.view) { setMessage(msg('drawing.msg.pickSecondSameView')); return; }
      if (h.snap) {
        if (!pending || pending.kind !== 'linear') { setPending({ kind: 'linear', view: h.view, a: h.snap.ref }); return; }
        const a = pointIn(pr, pending.a, bodyMassSources);
        if (Math.hypot(a[0] - h.snap.at[0], a[1] - h.snap.at[1]) < 1e-9) { setMessage(msg('drawing.msg.pickDifferentPoint')); return; }
        setPending({ ...pending, b: h.snap.ref }); return;
      }
      if (h.edge && !pending && h.edge.ends && h.edge.kind !== 'circle' && h.edge.kind !== 'curve') {
        const [p, q] = h.edge.ends;
        setPending({ kind: 'linear', view: h.view, a: { edge: h.edge.name, at: 'end', near: [...p] as Vec3 }, b: { edge: h.edge.name, at: 'end', near: [...q] as Vec3 } }); return;
      }
      setMessage(pending ? msg('drawing.msg.clickEndOrCenter') : msg('drawing.msg.clickEndCenterOrEdge')); return;
    }
    if (tool === 'angle' || tool === 'reflex-angle') {
      const reflex = tool === 'reflex-angle';
      if (reflex && scope.kind !== 'part') { setMessage('Reflex angles use a part drawing.'); return; }
      if (reflex && (busy || !projectionCurrent || (pending?.kind === 'angle' && pending.owner !== projectionActionOwner))) {
        setPending(null); setMessage('The drawing changed. Pick both reflex angle edges again.'); return;
      }
      if (pending?.kind === 'angle' && pending.b) {
        const dim: DrawingDimension = { id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames), view: pending.view, kind: 'angle',
          a: pending.a, b: pending.b, place, ...(pending.mode ? { mode: pending.mode } : {}) };
        if (reflex) {
          const resolved = resolveDimension(views, dim);
          if (!resolved.ok) { setMessage(resolved.reason); return; }
        }
        commitDims([...settings.dimensions, dim]);
        setPending(null); return;
      }
      if (reflex && (h.view !== 'top' || placementAt(h.view)?.breaks?.length)) {
        setMessage('Pick two straight edges in an unbroken Top view.'); return;
      }
      // A straight edge under the pointer, including near its ends.
      const e = h.edge ?? (reflex ? null : drawingBrokenEdgeAt(pr, h.at, 6 * mmPerPx() / (placementAt(h.view)?.scale ?? 1), placementAt(h.view)?.breaks));
      if (!e || !e.ends || e.circle || (e.kind !== 'line' && (reflex || e.kind !== 'silhouette'))) { setMessage('Click a straight edge.'); return; }
      const ref: EdgeRef = { edge: e.name, near: [0, 1, 2].map(k => (e.ends![0][k] + e.ends![1][k]) / 2) as Vec3 };
      if (pending?.kind !== 'angle') {
        setPending({ kind: 'angle', view: h.view, a: ref, ...(reflex ? { mode: 'reflex', owner: projectionActionOwner } : {}) }); return;
      }
      if (pending.view !== h.view) { setMessage('Pick the second edge in the same view.'); return; }
      if (reflex) {
        const resolved = resolveDimension(views, { id: 'preview', view: pending.view, kind: 'angle', mode: 'reflex', a: pending.a, b: ref, place: h.at });
        if (!resolved.ok) { setMessage(resolved.reason); return; }
      } else {
        const a = resolveLine(pr, pending.a), b = resolveLine(pr, ref);
        if (!a || !b || !angleBetween(a, b, h.at)) { setMessage('These edges are parallel here — pick one that meets the first at an angle.'); return; }
      }
      setPending({ ...pending, b: ref }); return;
    }
    if (tool === 'diameter' || tool === 'radius') {
      if (pending && pending.kind === tool) {
        if (pending.source && (pending.source.projection !== views || pending.source.settings !== settings || busy)) {
          cancel(); setMessage('The drawing changed. Select the rim again.'); return;
        }
        const dim: DrawingDimension = { id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames), view: pending.view, kind: tool, edge: pending.edge, near: pending.near, place };
        if (tool === 'diameter' && isDetailRef(dim.view)) {
          const resolved = resolveDimension({ [dim.view]: pr }, dim, detailFor(settings, dim.view), showDetailHidden(settings, dim.view));
          if (!resolved.ok) { setMessage(resolved.reason); return; }
        }
        commitDims([...settings.dimensions, dim]);
        setPending(null); return;
      }
      if (tool === 'diameter' && reattach && !currentReattachment) { cancelReattachment(); return; }
      if (tool === 'diameter' && (currentRimChoice || currentReattachment?.candidate)) return;
      if (tool === 'diameter' && currentReattachment && h.view !== currentReattachment.original.view) {
        setMessage(`Select a rim in the ${viewLabel(currentReattachment.original.view)}.`); return;
      }
      if (tool === 'diameter' && h.rims && h.rims.length > 1) {
        setRimChoice({ view: h.view, projection: views, settings, rims: h.rims }); return;
      }
      const e = h.edge ?? (h.snap ? pr.edges.find(x => x.name === h.snap!.ref.edge && x.circle) ?? null : null);
      if (!e?.circle) { setMessage('Click a circle or an arc.'); return; }
      if (!roundIn(pr, e)) { setMessage(`This circle is not round in the ${viewLabel(h.view)} — dimension it where it shows as a circle.`); return; }
      if (tool === 'diameter' && (h.rims || currentReattachment)) startDiameter(h.view, e);
      else setPending({ kind: tool, view: h.view, edge: e.name, near: [...e.circle.center] as Vec3 });
      return;
    }
    if (tool === 'arc-length') {
      if (pending?.kind === 'arc-length') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Select the circular arc again.'); return;
        }
        if (placementAt(pending.view)?.breaks?.length) {
          cancel(); setMessage('Arc length dimensions are not supported on a broken view.'); return;
        }
        const dim: DrawingDimension = {
          id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames),
          view: pending.view,
          kind: 'arc-length',
          arc: pending.arc,
          place,
        };
        const resolved = resolveDimension(views, dim);
        if (!resolved.ok) { setMessage(resolved.reason); return; }
        commitDims([...settings.dimensions, dim]);
        setPending(null); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Arc length dimensions are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Arc length dimensions are supported only on ordinary front, top, and right views.'); return;
      }
      if (!h.edge) {
        setMessage('Click a partial circular arc edge.'); return;
      }
      const picked = pickArcLengthEdge(pr, h.edge, h.view, false);
      if (!picked.ok) { setMessage(picked.reason); return; }
      setPending({ kind: 'arc-length', view: h.view, arc: picked.ref, source: { projection: views, settings } });
      return;
    }
    if (tool === 'chamfer') {
      if (scope.kind !== 'part') { setMessage('45° chamfer dimensions use a part drawing.'); return; }
      if (pending?.kind === 'chamfer') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Select the 45° chamfer edges again.'); return;
        }
        if (pending.adjacent && pending.chamfer) {
          if (placementAt(pending.view)?.breaks?.length) {
            cancel(); setMessage('45° chamfer dimensions are not supported on a broken view.'); return;
          }
          const dim: DrawingDimension = {
            id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames),
            view: pending.view,
            kind: 'chamfer',
            chamfer: pending.chamfer,
            adjacent: pending.adjacent,
            place,
          };
          const resolved = resolveDimension(views, dim);
          if (!resolved.ok) { setMessage(resolved.reason); return; }
          commitDims([...settings.dimensions, dim]);
          setPending(null); return;
        }
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('45° chamfer dimensions are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Chamfer dimensions are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'chamfer' && pending.view !== h.view) {
        setMessage(`Select the edge in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage(pending?.kind === 'chamfer' && pending.chamfer ? 'Click an adjacent straight wall sharing a corner with the bevel.' : 'Click a 45° chamfer bevel edge.');
        return;
      }
      const picked = pickChamferLineEdge(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (!pending || pending.kind !== 'chamfer' || !pending.chamfer) {
        setPending({ kind: 'chamfer', view: h.view, chamfer: picked.ref, ...(pending?.kind === 'chamfer' && pending.reselect ? { reselect: pending.reselect } : {}), source: { projection: views, settings } });
        return;
      }
      const verified = resolveChamferEdges(pr, pending.chamfer, picked.ref, h.view);
      if (!verified.ok) { setMessage(verified.reason); return; }
      if (pending.reselect) {
        const orig = pending.reselect;
        const next: DrawingDimension = { id: orig.id, view: orig.view, kind: 'chamfer', chamfer: pending.chamfer, adjacent: picked.ref, place: orig.place };
        const resolved = resolveDimension(views, next);
        if (!resolved.ok) { setMessage(resolved.reason); return; }
        commitDims(settings.dimensions.map(d => d === orig ? next : d));
        setPending(null);
        setTool('select');
        setSelected({ kind: 'dimension', id: orig.id });
        return;
      }
      setPending({ ...pending, adjacent: picked.ref });
      return;
    }
    if (tool === 'radial-thickness') {
      if (scope.kind !== 'part') { setMessage('Radial thickness dimensions use a part drawing.'); return; }
      if (pending?.kind === 'radial-thickness') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Select both concentric circles again.'); return;
        }
        if (pending.first && pending.second) {
          if (placementAt(pending.view)?.breaks?.length) {
            cancel(); setMessage('Radial thickness dimensions are not supported on a broken view.'); return;
          }
          const checked = resolveRadialThicknessEdges(pr, pending.first, pending.second, pending.view, place);
          if (!checked.ok) { setMessage(checked.reason); return; }
          if (Math.hypot(place[0] - checked.geometry.center[0], place[1] - checked.geometry.center[1]) <= 1e-4) {
            setMessage('Click away from the shared circle centre to choose the radial measurement direction.');
            return;
          }
          const dim: DrawingDimension = {
            id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames),
            view: pending.view,
            kind: 'radial-thickness',
            first: pending.first,
            second: pending.second,
            place,
          };
          const resolved = resolveDimension(views, dim);
          if (!resolved.ok) { setMessage(resolved.reason); return; }
          commitDims([...settings.dimensions, dim]);
          setPending(null); return;
        }
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Radial thickness dimensions are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Radial thickness dimensions are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'radial-thickness' && pending.view !== h.view) {
        setMessage(`Select the second concentric circle in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage(pending?.kind === 'radial-thickness' && pending.first ? 'Click the second concentric full circle.' : 'Click a full circular edge.');
        return;
      }
      const picked = pickRadialThicknessCircle(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (!pending || pending.kind !== 'radial-thickness' || !pending.first) {
        setPending({ kind: 'radial-thickness', view: h.view, first: picked.ref, ...(pending?.kind === 'radial-thickness' && pending.reselect ? { reselect: pending.reselect } : {}), source: { projection: views, settings } });
        return;
      }
      const verified = resolveRadialThicknessEdges(pr, pending.first, picked.ref, h.view, h.at);
      if (!verified.ok) { setMessage(verified.reason); return; }
      if (pending.reselect) {
        const orig = pending.reselect;
        const next: DrawingDimension = { ...orig, first: pending.first, second: picked.ref };
        const resolved = resolveDimension(views, next);
        if (!resolved.ok) { setMessage(resolved.reason); return; }
        commitDims(settings.dimensions.map(d => d === orig ? next : d));
        setPending(null);
        setTool('select');
        setSelected({ kind: 'dimension', id: orig.id });
        return;
      }
      setPending({ ...pending, second: picked.ref });
      return;
    }
    if (tool === 'cylinder-diameter') {
      if (scope.kind !== 'part') { setMessage('Cylinder side diameter dimensions use a part drawing.'); return; }
      if (pending?.kind === 'cylinder-diameter') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Select the cylinder silhouette again.'); return;
        }
        if (pending.cylinder) {
          if (placementAt(pending.view)?.breaks?.length) {
            cancel(); setMessage('Cylinder side diameter dimensions are not supported on a broken view.'); return;
          }
          const dim: DrawingDimension = {
            id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames),
            view: pending.view,
            kind: 'cylinder-diameter',
            cylinder: pending.cylinder,
            place,
          };
          const resolved = resolveDimension(views, dim);
          if (!resolved.ok) { setMessage(resolved.reason); return; }
          commitDims([...settings.dimensions, dim]);
          setPending(null); return;
        }
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Cylinder side diameter dimensions are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Cylinder side diameter dimensions are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'cylinder-diameter' && pending.reselect && pending.view !== h.view) {
        setMessage(`Select a cylinder silhouette in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage('Click a visible straight silhouette of a cylinder.'); return;
      }
      const picked = pickCylinderSilhouette(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (pending?.kind === 'cylinder-diameter' && pending.reselect) {
        const orig = pending.reselect;
        const next: DrawingDimension = { ...orig, cylinder: picked.ref };
        const resolved = resolveDimension(views, next);
        if (!resolved.ok) { setMessage(resolved.reason); return; }
        commitDims(settings.dimensions.map(d => d === orig ? next : d));
        setPending(null);
        setTool('select');
        setSelected({ kind: 'dimension', id: orig.id });
        return;
      }
      setPending({ kind: 'cylinder-diameter', view: h.view, cylinder: picked.ref, source: { projection: views, settings } });
      return;
    }
    if (tool === 'circle-separation') {
      if (scope.kind !== 'part') { setMessage('Circle separation dimensions use a part drawing.'); return; }
      if (pending?.kind === 'circle-separation') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Select both disjoint circles again.'); return;
        }
        if (pending.first && pending.second) {
          if (placementAt(pending.view)?.breaks?.length) {
            cancel(); setMessage('Circle separation dimensions are not supported on a broken view.'); return;
          }
          const mode = circleGapMode;
          const dim: DrawingDimension = {
            id: newDimensionId(wholeSettings.dimensions, wholeSettings.frames),
            view: pending.view,
            kind: 'circle-separation',
            first: pending.first,
            second: pending.second,
            mode,
            place,
          };
          const resolved = resolveDimension(views, dim);
          if (!resolved.ok) { setMessage(resolved.reason); return; }
          commitDims([...settings.dimensions, dim]);
          setPending(null); return;
        }
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Circle separation dimensions are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Circle separation dimensions are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'circle-separation' && pending.view !== h.view) {
        setMessage(`Select the second disjoint circle in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage(pending?.kind === 'circle-separation' && pending.first ? 'Click the second disjoint full circle.' : 'Click a full circular edge.');
        return;
      }
      const picked = pickCircleSeparationEdge(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (!pending || pending.kind !== 'circle-separation' || !pending.first) {
        setPending({ kind: 'circle-separation', view: h.view, first: picked.ref, mode: circleGapMode, ...(pending?.kind === 'circle-separation' && pending.reselect ? { reselect: pending.reselect } : {}), source: { projection: views, settings } });
        return;
      }
      const verified = resolveCircleSeparationEdges(pr, pending.first, picked.ref, circleGapMode, h.view);
      if (!verified.ok) { setMessage(verified.reason); return; }
      if (pending.reselect) {
        const orig = pending.reselect;
        const next: DrawingDimension = { ...orig, first: pending.first, second: picked.ref, mode: circleGapMode };
        const resolved = resolveDimension(views, next);
        if (!resolved.ok) { setMessage(resolved.reason); return; }
        commitDims(settings.dimensions.map(d => d === orig ? next : d));
        setPending(null);
        setTool('select');
        setSelected({ kind: 'dimension', id: orig.id });
        return;
      }
      setPending({ ...pending, second: picked.ref, mode: circleGapMode });
      return;
    }
    if (tool === 'arc-centerline') {
      if (scope.kind !== 'part') { setMessage('Curved centerlines use a part drawing.'); return; }
      if (pending?.kind === 'arc-centerline' && (pending.source.projection !== views || pending.source.settings !== settings || busy)) {
        cancel(); setMessage('The drawing changed. Select both concentric partial arcs again.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Curved centerlines are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Curved centerlines are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'arc-centerline' && pending.view !== h.view) {
        setMessage(`Select the second concentric partial arc in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage(pending?.kind === 'arc-centerline' ? 'Click the second concentric partial circular arc.' : 'Click the first partial circular arc.');
        return;
      }
      const picked = pickArcCenterlineEdge(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (!pending || pending.kind !== 'arc-centerline') {
        setPending({ kind: 'arc-centerline', view: h.view as SectionViewId, first: picked.ref, source: { projection: views, settings } });
        return;
      }
      const verified = resolveArcCenterline(pr, pending.first, picked.ref, h.view);
      if (!verified.ok) { setMessage(verified.reason); return; }
      const item: DrawingArcCenterline = {
        id: newArcCenterlineId(wholeSettings.arcCenterlines),
        view: pending.view,
        first: pending.first,
        second: picked.ref,
      };
      onChange({ ...settings, arcCenterlines: [...(settings.arcCenterlines ?? []), item] });
      setPending(null);
      setSelected({ kind: 'arc-centerline', id: item.id });
      return;
    }
    if (tool === 'center-mark-group') {
      if (scope.kind !== 'part') { setMessage('Hole row center mark groups use a part drawing.'); return; }
      if (pending?.kind === 'center-mark-group' && (pending.source.projection !== views || pending.source.settings !== settings || busy)) {
        cancel(); setMessage('The drawing changed. Select the hole row again.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Hole row center mark groups are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Hole row center mark groups are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'center-mark-group' && pending.view !== h.view) {
        setMessage(`Select holes in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage('Click a visible full circular hole in this view.');
        return;
      }
      const picked = pickCenterMarkGroupCircle(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      const existing = pending?.kind === 'center-mark-group' ? pending.members : [];
      const check = validateCenterMarkGroupCandidate(pr, existing, picked.ref, h.view);
      if (!check.ok) { setMessage(check.reason); return; }
      setPending({
        kind: 'center-mark-group',
        view: h.view as SectionViewId,
        members: [...existing, picked.ref],
        source: pending?.kind === 'center-mark-group' ? pending.source : { projection: views, settings },
      });
      setMessage(null);
      return;
    }
    if (tool === 'bisector-centerline') {
      if (scope.kind !== 'part') { setMessage('Parallel-edge centerlines use a part drawing.'); return; }
      if (pending?.kind === 'bisector-centerline' && (pending.source.projection !== views || pending.source.settings !== settings || busy)) {
        cancel(); setMessage('The drawing changed. Select both parallel straight edges again.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Parallel-edge centerlines are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Parallel-edge centerlines are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'bisector-centerline' && pending.view !== h.view) {
        setMessage(`Select the second parallel straight edge in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage(pending?.kind === 'bisector-centerline' ? 'Click the second parallel straight edge.' : 'Click the first straight edge.');
        return;
      }
      const picked = pickBisectorCenterlineEdge(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (!pending || pending.kind !== 'bisector-centerline') {
        setPending({ kind: 'bisector-centerline', view: h.view as SectionViewId, first: picked.ref, source: { projection: views, settings } });
        setMessage(null);
        return;
      }
      const verified = resolveBisectorCenterline(pr, pending.first, picked.ref, h.view);
      if (!verified.ok) { setMessage(verified.reason); return; }
      const item: DrawingBisectorCenterline = {
        id: newBisectorCenterlineId(wholeSettings.bisectorCenterlines),
        view: pending.view,
        first: pending.first,
        second: picked.ref,
      };
      if (!onChange({ ...settings, bisectorCenterlines: [...(settings.bisectorCenterlines ?? []), item] })) return;
      setPending(null);
      setMessage(null);
      setTool('select');
      setSelected({ kind: 'bisector-centerline', id: item.id });
      setSelectedTarget(null);
      setSelectedFrame(null);
      return;
    }
    if (tool === 'virtual-sharp') {
      if (scope.kind !== 'part') { setMessage('Virtual sharps use a part drawing.'); return; }
      if (pending?.kind === 'virtual-sharp' && (pending.source.projection !== views || pending.source.settings !== settings || busy)) {
        cancel(); setMessage('The drawing changed. Select both straight edges again.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Virtual sharps are not supported on a broken view.'); return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Virtual sharps are supported only on ordinary front, top, and right views.'); return;
      }
      if (pending?.kind === 'virtual-sharp' && pending.view !== h.view) {
        setMessage(`Select the second straight edge in the ${viewLabel(pending.view)}.`); return;
      }
      if (!h.edge) {
        setMessage(pending?.kind === 'virtual-sharp' ? 'Click the second non-parallel straight edge.' : 'Click the first straight edge.');
        return;
      }
      const picked = pickVirtualSharpEdge(pr, h.edge, h.view);
      if (!picked.ok) { setMessage(picked.reason); return; }
      if (!pending || pending.kind !== 'virtual-sharp') {
        setPending({ kind: 'virtual-sharp', view: h.view as SectionViewId, first: picked.ref, source: { projection: views, settings } });
        setMessage(null);
        return;
      }
      const verified = resolveVirtualSharp(pr, pending.first, picked.ref, h.view);
      if (!verified.ok) { setMessage(verified.reason); return; }
      const item: DrawingVirtualSharp = {
        id: newVirtualSharpId(wholeSettings.virtualSharps),
        view: pending.view,
        first: pending.first,
        second: picked.ref,
      };
      if (!onChange({ ...settings, virtualSharps: [...(settings.virtualSharps ?? []), item] })) return;
      setPending(null);
      setMessage(null);
      setTool('select');
      setSelected({ kind: 'virtual-sharp', id: item.id });
      setSelectedTarget(null);
      setSelectedFrame(null);
      return;
    }
    if (tool === 'edge-condition') {
      if (scope.kind !== 'part') { setMessage('Edge-condition symbols use a part drawing.'); return; }
      if (pending?.kind === 'edge-condition') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Select the target edge again.'); return;
        }
        const upperMm = ecDraft.sign === 'unspecified' || !ecDraft.upper.trim() ? undefined : Number(ecDraft.upper.trim());
        const lowerMm = ecDraft.sign === 'unspecified' || !ecDraft.lower.trim() ? undefined : Number(ecDraft.lower.trim());
        const check = checkEdgeConditionValues(ecDraft.sign, ecDraft.direction, upperMm, lowerMm);
        if (!check.ok) { setMessage(check.reason); return; }
        const item: DrawingEdgeCondition = {
          id: newEdgeConditionId(wholeSettings.edgeConditions),
          view: pending.view,
          edge: pending.edge,
          place,
          sign: ecDraft.sign,
          ...(upperMm !== undefined ? { upperMm } : {}),
          ...(lowerMm !== undefined ? { lowerMm } : {}),
          direction: ecDraft.direction,
          ...(ecDraft.allAround ? { allAround: true as const } : {}),
        };
        const resolved = resolveEdgeCondition(views[pending.view], item, pending.view, presetFor(settings));
        if (!resolved.ok) { setMessage(resolved.reason); return; }
        if (!onChange({ ...settings, edgeConditions: [...(settings.edgeConditions ?? []), item] })) return;
        setPending(null);
        setSelected({ kind: 'edge-condition', id: item.id });
        setSelectedTarget(null);
        setSelectedFrame(null);
        setMessage(null);
        return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Edge-condition symbols are supported only on ordinary front, top, and right views.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Edge-condition symbols are not supported on a broken view.'); return;
      }
      if (!h.edge) { setMessage('Click a visible edge in this view.'); return; }
      const picked = pickEdgeConditionEdge(pr, h.edge, h.view as SectionViewId);
      if (!picked.ok) { setMessage(picked.reason); return; }
      setPending({ kind: 'edge-condition', view: h.view as SectionViewId, edge: picked.ref, source: { projection: views, settings } });
      setMessage(null);
      return;
    }
    if (tool === 'center-of-mass') {
      if (scope.kind !== 'part') { setMessage('Center of mass uses a part drawing.'); return; }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Center of mass is supported only on ordinary front, top, and right views.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Center of mass is not supported on a broken view.'); return;
      }
      if (!bodyMassSources || !comBodyList.length) {
        setMessage('No qualified solid body center of mass is available yet.'); return;
      }
      if (!activeComBodyKey) {
        setMessage('Choose a body in the Center of mass panel first.'); return;
      }
      if ((settings.centerOfMass ?? []).some(x => x.view === h.view && x.bodyKey === activeComBodyKey)) {
        setMessage(`Center of mass for ${activeComBodyKey} is already on the ${viewLabel(h.view)}.`); return;
      }
      const item: DrawingCenterOfMass = {
        id: newCenterOfMassId(wholeSettings.centerOfMass),
        view: h.view as SectionViewId,
        bodyKey: activeComBodyKey,
      };
      if (!onChange({ ...settings, centerOfMass: [...(settings.centerOfMass ?? []), item] })) return;
      setPending(null);
      setMessage(null);
      setTool('select');
      setSelected({ kind: 'center-of-mass', id: item.id });
      setSelectedTarget(null);
      setSelectedFrame(null);
      return;
    }
    if (tool === 'ordinate') {
      if (scope.kind !== 'part') { setMessage('Ordinate dimension groups use a part drawing.'); return; }
      if (pending?.kind === 'ordinate-origin') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Pick the ordinate origin again.'); return;
        }
        const originView = pointIn(pr, pending.origin, bodyMassSources);
        const axis = ordinateAxisFor(originView, place);
        const lineCoord = Math.round((axis === 'horizontal' ? place[1] : place[0]) * 1000) / 1000;
        const group: DrawingOrdinateGroup = {
          id: newOrdinateGroupId(wholeSettings.ordinateGroups),
          view: pending.view,
          axis,
          origin: pending.origin,
          lineCoord,
          members: [],
        };
        if (!onChange({ ...settings, ordinateGroups: [...(settings.ordinateGroups ?? []), group] })) return;
        setPending({ kind: 'ordinate-members', view: pending.view, groupId: group.id });
        setSelected({ kind: 'ordinate-group', id: group.id });
        setSelectedTarget(null);
        setSelectedFrame(null);
        setMessage(null);
        return;
      }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Ordinate dimension groups are supported only on ordinary front, top, and right views.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Ordinate dimension groups are not supported on a broken view.'); return;
      }
      if (pending?.kind === 'ordinate-members') {
        if (pending.view !== h.view) { setMessage(`Pick ordinate members in the ${viewLabel(pending.view)}.`); return; }
        if (!h.snap) { setMessage(msg('drawing.msg.clickOrdinateMember')); return; }
        const currentGroup = settings.ordinateGroups?.find(g => g.id === pending.groupId);
        if (!currentGroup) { cancel(); setMessage('The ordinate group is no longer on this sheet.'); return; }
        const member = { id: newOrdinateMemberId(currentGroup.members), point: h.snap.ref };
        if (!onChange({
          ...settings,
          ordinateGroups: settings.ordinateGroups!.map(g => g.id === currentGroup.id ? { ...g, members: [...g.members, member] } : g),
        })) return;
        setMessage(null);
        return;
      }
      if (!h.snap) { setMessage(msg('drawing.msg.clickOrdinateOrigin')); return; }
      setPending({ kind: 'ordinate-origin', view: h.view as SectionViewId, origin: h.snap.ref, source: { projection: views, settings } });
      setMessage(null);
      return;
    }
    if (tool === 'baseline') {
      if (scope.kind !== 'part') { setMessage('Baseline dimension sets use a part drawing.'); return; }
      if (pending?.kind === 'baseline-origin') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Pick the baseline origin again.'); return;
        }
        const originView = pointIn(pr, pending.origin, bodyMassSources);
        const axis = baselineAxisFor(originView, place);
        const lineCoord = Math.round((axis === 'horizontal' ? place[1] : place[0]) * 1000) / 1000;
        const group: DrawingBaselineGroup = {
          id: newBaselineGroupId(wholeSettings.baselineGroups),
          view: pending.view,
          axis,
          origin: pending.origin,
          lineCoord,
          members: [],
        };
        if (!onChange({ ...settings, baselineGroups: [...(settings.baselineGroups ?? []), group] })) return;
        setPending({ kind: 'baseline-members', view: pending.view, groupId: group.id });
        setSelected({ kind: 'baseline-group', id: group.id });
        setSelectedTarget(null);
        setSelectedFrame(null);
        setMessage(null);
        return;
      }
      if (!isViewId(h.view) || isPictorialView(h.view)) {
        setMessage('Baseline dimension sets are supported only on ordinary front, top, and right views.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Baseline dimension sets are not supported on a broken view.'); return;
      }
      if (pending?.kind === 'baseline-members') {
        if (pending.view !== h.view) { setMessage(`Pick baseline members in the ${viewLabel(pending.view)}.`); return; }
        if (!h.snap) { setMessage(msg('drawing.msg.clickBaselineMember')); return; }
        const currentGroup = settings.baselineGroups?.find(g => g.id === pending.groupId);
        if (!currentGroup) { cancel(); setMessage('The baseline group is no longer on this sheet.'); return; }
        const member = { id: newBaselineMemberId(currentGroup.members), point: h.snap.ref };
        if (!onChange({
          ...settings,
          baselineGroups: settings.baselineGroups!.map(g => g.id === currentGroup.id ? { ...g, members: [...g.members, member] } : g),
        })) return;
        setMessage(null);
        return;
      }
      if (!h.snap) { setMessage(msg('drawing.msg.clickBaselineOrigin')); return; }
      setPending({ kind: 'baseline-origin', view: h.view as SectionViewId, origin: h.snap.ref, source: { projection: views, settings } });
      setMessage(null);
      return;
    }
    if (tool === 'hole-table') {
      if (scope.kind !== 'part') { setMessage('Hole tables are supported only on base-part drawings.'); return; }
      if (!isViewId(h.view) || h.view === 'iso') {
        setMessage('Hole tables are supported only on ordinary front, top, and right views.'); return;
      }
      if (placementAt(h.view)?.breaks?.length) {
        setMessage('Hole tables are not supported on a broken view.'); return;
      }
      if (pending?.kind === 'hole-table') {
        if (pending.source.projection !== views || pending.source.settings !== settings || busy) {
          cancel(); setMessage('The drawing changed. Start the hole table again.'); return;
        }
        if (pending.view !== h.view) { setMessage(`Pick plain through-hole rims in the ${viewLabel(pending.view)}.`); return; }
        if (pending.members.length >= HOLE_TABLE_MAX_MEMBERS) {
          setMessage(`At most ${HOLE_TABLE_MAX_MEMBERS} selected holes are supported in a v1 hole table. Click Create hole table.`); return;
        }
        const edge = h.edge;
        if (!edge) { setMessage('Click a visible full-circle plain through-hole rim.'); return; }
        const q = qualifyHoleTableRim(doc, pr, h.view, edge);
        if (!q.ok) { setMessage(q.reason); return; }
        if (pending.members.some(m => m.owner === q.owner)) {
          setMessage(`Hole ${q.owner} is already selected in this hole table.`); return;
        }
        const member: DrawingHoleTableMember = {
          id: newHoleTableMemberId(pending.members),
          tag: nextHoleTableTag(pending.members),
          owner: q.owner,
          rim: q.rim,
        };
        setPending({ ...pending, members: [...pending.members, member] });
        setMessage(null);
        return;
      }
      if (!h.snap) { setMessage(msg('drawing.msg.clickHoleTableOrigin')); return; }
      setPending({ kind: 'hole-table', view: h.view as SectionViewId, origin: h.snap.ref, members: [], source: { projection: views, settings } });
      setMessage(null);
      return;
    }
  };

  /** DR-1: the detail tool — its centre on a view or a section, then a point its circle reaches; the next free letter, its scale and place automatic. */
  const pickDetail = (h: Hover) => {
    const moving = pending?.kind === 'detail-center' || pending?.kind === 'detail' ? pending.moving : undefined;
    if (moving && (busy || moving.owner !== wholeSettings || moving.model !== currentModel.current)) {
      cancel();
      setMessage('The drawing changed. Select Move again.');
      return;
    }
    if (pending?.kind === 'detail') {
      const into = placementAt(pending.view);
      if (!into || into.hidden) return;
      const at = fromSheet(into, h.q);
      const shape = pending.shape ?? detailShape;
      if (shape === 'rect') {
        const width = Math.round(Math.abs(at[0] - pending.center[0]) * 2 * 100) / 100;
        const height = Math.round(Math.abs(at[1] - pending.center[1]) * 2 * 100) / 100;
        if (!(width > 0 && height > 0)) { setMessage('Click away from the centre diagonally to set the rectangle width and height.'); return; }
        const radius = Math.round(Math.max(width, height) / 2 * 100) / 100;
        if (moving) {
          const detail = { ...moving.detail, shape: 'rect' as const, center: pending.center, width, height, radius };
          if (commitWhole({ ...wholeSettings, details: wholeSettings.details?.map(d => d.id === detail.id ? detail : d) })) {
            setPending(null);
            setTool('select');
          }
          return;
        }
        const used = [...(wholeSettings.details ?? []).map(d => d.id), ...reservedDetailLetters(wholeSettings)];
        const id = nextSectionId([{ id: 'A', view: 'front', at: 0 }, ...sectionsOf(wholeSettings)], used);
        onChange({ ...settings, details: [...(settings.details ?? []), { id, view: pending.view, shape: 'rect', center: pending.center, width, height, radius }] });
        setPending(null); return;
      }
      const radius = Math.round(Math.hypot(at[0] - pending.center[0], at[1] - pending.center[1]) * 100) / 100;
      if (!(radius > 0)) { setMessage('Click away from the centre: that is how far the circle reaches.'); return; }
      if (moving) {
        const { shape: _s, width: _w, height: _h, ...cleanMoving } = moving.detail;
        void _s; void _w; void _h;
        const detail = { ...cleanMoving, center: pending.center, radius };
        if (commitWhole({ ...wholeSettings, details: wholeSettings.details?.map(d => d.id === detail.id ? detail : d) })) {
          setPending(null);
          setTool('select');
        }
        return;
      }
      // (A stays the front section's, by its checkbox, as added sections leave it.)
      const used = [...(wholeSettings.details ?? []).map(d => d.id), ...reservedDetailLetters(wholeSettings)];
      const id = nextSectionId([{ id: 'A', view: 'front', at: 0 }, ...sectionsOf(wholeSettings)], used);
      onChange({ ...settings, details: [...(settings.details ?? []), { id, view: pending.view, center: pending.center, radius }] });
      setPending(null); return;
    }
    if (moving && h.view !== moving.detail.view) {
      setMessage(`Select the centre of Detail ${moving.detail.id} on the ${viewLabel(moving.detail.view)}.`);
      return;
    }
    if (!(DETAIL_PARENTS as readonly string[]).includes(h.view) && !isSectionRef(h.view)) { setMessage('A detail enlarges part of the front, top or right view, or of a section.'); return; }
    const c = h.snap?.at ?? h.at;
    setPending({ kind: 'detail', view: h.view as DetailParent, center: [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100], shape: moving ? (moving.detail.shape === 'rect' ? 'rect' : 'circle') : detailShape, ...(moving ? { moving } : {}) });
  };

  const removeDetail = (id: string) => {
    if (annotatedDetailLetters(wholeSettings).has(id)) {
      setMessage(`Detail ${id} has dimensions or geometric controls. Remove those annotations first.`);
      return;
    }
    const details = (wholeSettings.details ?? []).filter(d => d.id !== id), next = { ...wholeSettings };
    delete next.details;
    if (details.length) next.details = details;
    if (next.sheets) next.sheets = moveToSheet(wholeSettings, `detail:${id}`, 0);
    if (commitWhole(next)) setMessage(null);
  };

  const newNoteId = () => {
    const ids = new Set((wholeSettings.notes ?? []).map(note => note.id));
    let index = 1;
    while (ids.has(`n${index}`)) index++;
    return `n${index}`;
  };

  /** A new note at a sheet point (with a leader to a view point), selected with its text ready to type. */
  const addNote = (at: XY, leader?: DrawingNote['leader']) => {
    const note: DrawingNote = { id: newNoteId(), text: msg('drawing.defaultNoteText'), at: [Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10], ...(leader ? { leader } : {}) };
    if (!onChange({ ...settings, notes: [...(settings.notes ?? []), note] })) return;
    selectAnnotationRow('note', note.id);
    setNoteDraft(note.text);
    setTypeNote(note.id);
  };

  const removeNoteLeader = (note: DrawingNote) => {
    if (!note.leader) return;
    const detached = { ...note };
    delete detached.leader;
    delete detached.sheet;
    const owner = current > 0 ? wholeSettings.sheets?.[current - 1]?.id : undefined;
    const next = owner ? { ...detached, sheet: owner } : detached;
    onChange({ ...settings, notes: settings.notes?.map(row => row === note ? next : row) });
  };

  const duplicateNote = (note: DrawingNote) => {
    const copy: DrawingNote = { ...note, id: newNoteId(), at: [note.at[0] + 5, note.at[1] + 5] };
    if (!onChange({ ...settings, notes: [...(settings.notes ?? []), copy] })) return;
    selectAnnotationRow('note', copy.id);
    setNoteDraft(copy.text);
  };

  return { placingAt, commitDims, changeDimensionTemplate, resolveDimensionGroup, previewDimensionGroup, commitFrames, removeFrame, commitTargets, cancel, startNoteAttach, chooseNoteEndpoint, chooseTarget, placeFrame, startCircleSeparationReselect, changeCircleSeparationMode, startCylinderDiameterReselect, startRadialThicknessReselect, startChamferReselect, startReattachment, cancelReattachment, confirmReattachment, startDiameter, click, removeDetail, addNote, removeNoteLeader, duplicateNote };
}
