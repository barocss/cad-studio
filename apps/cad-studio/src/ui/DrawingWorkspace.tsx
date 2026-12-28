import { sectionCutLineGeometry, type DetailCropHit, type SectionCutHit } from './drawing/sectionCutDrag';
import { commitTableDrag, previewLayoutWithViewDelta } from './drawing/sheetViewDrag';
import { registerDrawingUndoIsolation } from '../drawing/drawingUndoIsolation';
import { pickVisibleDetailRim } from './drawing/detailDiameterReattachment';
import { drawingBrokenPick } from './drawing/drawingBrokenPick';
import { editDetailCrop } from './drawing/detailCropEdit';
// The Drawing workspace: the part's standard views on a sheet, dimensioned by clicking in a view.
// Tools: Select (click a dimension to select it, drag to move it, Delete removes it), Linear (two
// points, or one straight edge, then where the dimension line goes), Diameter and Radius (a circle
// that shows round in the view, then where the text goes). The sheet exports as SVG, PDF or DXF (R11b, O1);
// section A–A also alone as a 1:1 DXF.
import { drawingCanDeleteSelection } from './drawing/drawingDeletePolicy';
import { applyDrawingSheetPresentation, fixProductionSheetBomAndBalloonsSvg, localizeProductionSheetSvg, type SectionPresentationEntry, type SectionPresentationMap } from './drawing/sectionPresentation';
import { captureDetailCropAnchor, remapDetailsForResizedViews, type DetailCropAnchor } from './drawing/detailCropAnchor';
import { renderSurfaceRoughnessCalloutsSvg, type SurfaceRoughnessCallout } from '../drawing/surfaceRoughnessCallout';
import { arbitrateStudioKeyEvent, focusViewportScope } from '../app/commands/inputArbitrator';
import { consumePendingDrawPaletteTarget, WORKSPACE_PALETTE_COMMAND_EVENT, type WorkspacePaletteTarget } from '../app/workspacePaletteCommands';
import { resolveKeyEventToCommand } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import type { StudioCommandContext, StudioCommandId } from '../app/commands/commandRegistry';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BodyResult } from '@barocss/cad-model/engine';
import { modelAnnotations } from '@barocss/cad-model/drawing/annotations3d';
import type { ProjectedEdge } from '@barocss/cad';
import type { EngineClient } from '../engine/client';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { type LinearExtensionJog } from '@barocss/cad-model/drawing';
import { presetFor } from '@barocss/cad-model/drawing';
import { buildSheet, placementOf, projectionOf } from '@barocss/cad-model/drawing';
import { marksSvg, sheetGroupsSvg, type SheetAnnotationSelection } from '@barocss/cad-model/io/svg';
import { forSheet, mergeSheet, sheetCount, sheetName } from '@barocss/cad-model/drawing';
import { SheetTabs, newSheetId } from './drawing/SheetSet';
import { fromSheet, toSheet } from '@barocss/cad-model/drawing';
import { edgeAt, orientFor, snapPoints, type SnapPoint } from '@barocss/cad-model/drawing';
import { MIN_CENTER_MARK_GROUP_MEMBERS } from '@barocss/cad-model/drawing/centerMarkGroup';
import { breakPreviewBandsOnSheet, type FeatureSafeBreakProposal, type SheetViewId } from '@barocss/cad-model/drawing';
import { revisionOf } from '@barocss/cad-model/engine';
import { HOLE_TABLE_MAX_MEMBERS } from '@barocss/cad-model/drawing/holeTable';
import { dimensionTargetKey, resolveAllInspectionItems } from '@barocss/cad-model/drawing/inspectionItems';
import { type DrawingDetail } from '@barocss/cad-model/drawing';
import { clipProjectionOutside } from '@barocss/cad-model/drawing';
import { occurrenceLosses, occurrenceLossText } from './drawing/occurrenceLoss';
import { drawingOccurrencePath } from '@barocss/cad-model/drawing/dimensionReferences';
import { diameterRims } from './drawing/diameterRims';
import { Button } from '@/components/ui/button';
import { applyDimensionTextHeightToSheetMarkup, DEFAULT_PROJECTION_BOM_CONFIG, DEFAULT_PROJECTION_DETAIL_VIEW, exportProjectionSheetSvg, formatMassGrams, hasActiveProductionSheetFeatures, renderProjectionBreakViewSvg, resolveDrawingEffectiveMaterialLabel, resolveDrawingScopeMassGrams, shouldShowStaticDrawingPreview } from './drawing/projectionSheetBridge';
import { ALL_VIEW_IDS, VIEW_IDS, annotatedDetailLetters, isDetailRef, isPictorialView, isViewId, sectionsOf, withSections, type CircleSeparationMode, type DetailShape, type DimView, type DrawingFrame, type DrawingNote, type DrawingDimension, type DrawingSettings, type DrawingViews, type Vec3, type ViewId, type XY } from '@barocss/cad-model/drawing';
import { resolveInitialDrawingSettings, translateDrawingCanvasMessage } from './drawing/initialDrawingScope';
import { resolveTitleBlockPropertiesStripRect } from './drawing/sectionDefaults';
import { ShortcutHelp } from './ShortcutHelp';
import { today, useDrawingSheet } from './useDrawingSheet';
import { Kbd } from './atoms';
import { DEFAULT_TARGET_DRAFT, type DatumTargetDraft } from './drawing/DatumTargetsEditor';
import { type DatumTargetPoint } from '@barocss/cad-model/drawing/datumTargets';
import { type DrawingDatumTarget } from '@barocss/cad-model/drawing';
import { referenceCandidate } from './drawing/referenceCandidate';
import { commitDrawingSettings } from './drawing/commitSettings';
import { checkDrawingFrames } from '@barocss/cad-model/drawing/controls';
import { DrawingAiCopilotBar } from './drawing/DrawingAiCopilotBar';
import { DrawingInspectorPanel } from './drawing/DrawingInspectorPanel';
import { DrawingToolRail } from './drawing/DrawingToolRail';
import { createInspectorTabState, selectInspectorTab, selectionSignature, syncInspectorTabForSelection } from './drawing/inspectorTabState';
import { pointIn } from './drawing/workspaceSnap';
import { useDrawingIssuesController } from './drawing/useDrawingIssuesController';
import { useDrawingExports } from './drawing/useDrawingExports';
import { useDrawingOverlay } from './drawing/useDrawingOverlay';
import { useDrawingExtensionControls } from './drawing/useDrawingExtensionControls';
import { TOOLS, showDetailHidden, viewLabel, type DiameterReattachment, type DimensionGroup, type DimensionGroupDrag, type DrawingReferenceLabel, type DrawingReferencePreview, type EdgeConditionDraft, type Hover, type Pending, type Tool } from './drawing/workspaceTypes';
import '../drawing/drawing.css';
import { DrawingInspectorTabsBody } from './drawing/DrawingInspectorTabsBody';
import { createDrawingPointerAndTableActions } from './drawing/drawingPointerAndTableActions';
import { createDrawingAnnotationActions } from './drawing/drawingAnnotationActions';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateDrawing } from '../i18n/drawingPanelsI18n';

export type { DrawingReferenceLabel, DrawingReferencePreview };

const EMPTY_REVISIONS: readonly NonNullable<DrawingSettings['revisions']>[number][] = [];

const MemoDrawingToolRail = memo(DrawingToolRail);
const MemoDrawingAiCopilotBar = memo(DrawingAiCopilotBar);
const MemoSheetTabs = memo(SheetTabs);

export interface DrawingEmptyRecoveryTarget {
  readonly tabId: string;
  readonly slotId: string;
  readonly title: string;
  readonly kind?: 'part' | 'assembly' | 'drawing' | 'bom' | 'analysis' | 'cam' | 'render';
  readonly annotationCount?: number;
  readonly isActive?: boolean;
}

export function DrawingWorkspace({ engine, doc: sourceDoc, bodies: sourceBodies, settings: rawWholeSettings, modelInput, workerSession, sourceCurrent, fileName, defaultMaterialId, onChange: sourceOnChange, onToast, onClearToast, referencePreview, onClearReferencePreview, onReferenceLabels, onAskDrawingAi, emptyRecoveryTargets, onSelectRecoveryTarget, onSelectConfiguration }: {
  engine: EngineClient; doc: StudioDoc; bodies?: readonly BodyResult[]; settings?: DrawingSettings; modelInput: StudioDoc; workerSession: number; sourceCurrent: boolean; fileName: string; defaultMaterialId?: string;
  onChange(next: DrawingSettings): boolean; onToast(e: FriendlyError): void; onClearToast(e: FriendlyError): void;
  referencePreview?: DrawingReferencePreview | null; onClearReferencePreview(): void; onReferenceLabels?(labels: readonly DrawingReferenceLabel[]): void;
  onAskDrawingAi?(prompt: string): void;
  emptyRecoveryTargets?: readonly DrawingEmptyRecoveryTarget[];
  onSelectRecoveryTarget?(tabId: string): void;
  onSelectConfiguration?(configName: string): void;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  useEffect(() => registerDrawingUndoIsolation(direction => {
    onToast({
      title: t(direction === 'undo' ? 'drawWs.undo.boundaryTitle' : 'drawWs.redo.boundaryTitle'),
      hint: t(direction === 'undo' ? 'drawWs.undo.boundaryHint' : 'drawWs.redo.boundaryHint'),
      detail: '',
    });
  }), [onToast, t]);
  const wholeSettings = useMemo(
    () => resolveInitialDrawingSettings(rawWholeSettings, sourceDoc, sourceBodies),
    [rawWholeSettings, sourceDoc, sourceBodies],
  );
  // 11 ④: a drawing of several sheets shows one at a time, as a drawing of its own (its views and what belongs to them); what is
  // edited on it is merged back into the whole drawing's settings. With one sheet `settings` is `wholeSettings`, untouched.
  const [sheetNo, setSheetNo] = useState(0);
  const sheetTotal = sheetCount(wholeSettings), current = Math.min(sheetNo, sheetTotal - 1);
  const selectSheet = (next: number) => {
    if (next !== current) onClearReferencePreview();
    setSheetNo(next);
  };
  const drawingSetWantsBom = !!wholeSettings.balloons || !!wholeSettings.tables?.some(table => table.from === 'bom');
  const settings = useMemo(() => {
    const local = forSheet(wholeSettings, current);
    // A continuation sheet omits the BOM table, but a legacy drawing still uses assembly scope.
    return current > 0 && local.scope === undefined && drawingSetWantsBom
      ? { ...local, scope: { kind: 'assembly' as const } }
      : local;
  }, [wholeSettings, current, drawingSetWantsBom]);
  const allSections = useMemo(
    () => (wholeSettings.sheets?.length ? sectionsOf(wholeSettings) : undefined),
    [wholeSettings],
  );
  // (The sheet's pipeline, shared with the viewport's 3D annotations, G24: views, layout, sheet and what they are built from.)
  const sheetPipeline = useDrawingSheet(true, { engine, doc: sourceDoc, bodies: sourceBodies, settings, fileName, modelInput, workerSession, sourceCurrent, drawingSetWantsBom, ...(allSections ? { allSections } : {}) });
  const { bodyScope, scopeRead, scope, scopeKey, doc, model, currentModel, bodies, views, projectionCurrent, cutsMade, sectionList, error, empty, busy, title, cuts, sectionA, cutA, layout, callout, threads, bom, bomError, tableContentOf, hasSheet, hasFrame, kinds, hasBought, weldJoints, bodyFaces, bodyMassSources, svgSectionTextClearance, sheet } = sheetPipeline;
  // #1768: Lift surface roughness callouts into an undoable workspace-level stack so callouts
  // survive tab switches, render as ISO 1302 ticks on the sheet SVG, and support ⌘Z/Ctrl+Z Undo.
  const [srHistory, setSrHistory] = useState<{
    callouts: readonly SurfaceRoughnessCallout[];
    past: readonly (readonly SurfaceRoughnessCallout[])[];
    future: readonly (readonly SurfaceRoughnessCallout[])[];
  }>({ callouts: [], past: [], future: [] });
  const surfaceRoughnessCallouts = srHistory.callouts;
  const handleSurfaceRoughnessChange = useCallback((next: readonly SurfaceRoughnessCallout[]) => {
    setSrHistory(prev => ({
      callouts: next,
      past: [...prev.past.slice(-29), prev.callouts],
      future: [],
    }));
  }, []);
  const srLastEditRef = useRef<'sr' | 'doc' | null>(null);
  const handleSurfaceRoughnessChangeTracked = useCallback((next: readonly SurfaceRoughnessCallout[]) => {
    srLastEditRef.current = 'sr';
    handleSurfaceRoughnessChange(next);
  }, [handleSurfaceRoughnessChange]);
  useEffect(() => {
    srLastEditRef.current = 'doc';
  }, [rawWholeSettings]);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const isUndo = (e.code === 'KeyZ' || e.key.toLowerCase() === 'z') && !e.shiftKey;
      const isRedo = ((e.code === 'KeyZ' || e.key.toLowerCase() === 'z') && e.shiftKey) || (e.code === 'KeyY' || e.key.toLowerCase() === 'y');
      if (!isUndo && !isRedo) return;
      if (isUndo && srLastEditRef.current === 'sr' && srHistory.past.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSrHistory(prev => {
          const restored = prev.past[prev.past.length - 1];
          if (!restored) return prev;
          return {
            callouts: restored,
            past: prev.past.slice(0, -1),
            future: [prev.callouts, ...prev.future.slice(0, 29)],
          };
        });
      } else if (isRedo && srHistory.future.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSrHistory(prev => {
          const restored = prev.future[0];
          if (!restored) return prev;
          return {
            callouts: restored,
            past: [...prev.past.slice(-29), prev.callouts],
            future: prev.future.slice(1),
          };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [srHistory.past.length, srHistory.future.length]);

  // #1768: Track detail crop anchors relative to parent view bounds/fillet arcs so 3D resizes
  // (e.g. width 60 -> 80 mm) automatically keep Detail B framing the resized corner fillet.
  const prevViewsRef = useRef<DrawingViews | null>(null);
  const detailCropAnchorsRef = useRef<Record<string, DetailCropAnchor>>({});
  useEffect(() => {
    if (!views) return;
    if (settings.details?.length) {
      for (const d of settings.details) {
        if (!detailCropAnchorsRef.current[d.id] || prevViewsRef.current === views) {
          const anchor = captureDetailCropAnchor(prevViewsRef.current ?? views, d);
          if (anchor) detailCropAnchorsRef.current[d.id] = anchor;
        }
      }
    }
    const prevViews = prevViewsRef.current;
    prevViewsRef.current = views;
    if (!prevViews || prevViews === views || !settings.details?.length) return;
    const remapped = remapDetailsForResizedViews(settings.details, prevViews, views, detailCropAnchorsRef.current);
    if (remapped && remapped !== settings.details) {
      // Refresh anchors after remap so subsequent resizes remain accurate.
      for (const d of remapped) {
        const nextAnchor = captureDetailCropAnchor(views, d);
        if (nextAnchor) detailCropAnchorsRef.current[d.id] = nextAnchor;
      }
      sourceOnChange(mergeSheet(wholeSettings, current, { ...settings, details: [...remapped] }));
    }
  }, [views]);

  // #1768: Interactive balloon dragging offsets (sheet mm from anchor) for ISO 128 sheets.
  const [balloonOffsets, setBalloonOffsets] = useState<Record<string, readonly [number, number]>>({});
  const balloonDragRef = useRef<{
    item: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    initialOffset: readonly [number, number];
    moved: boolean;
    mmPerPx: number;
  } | null>(null);
  const comBodyList = useMemo(() => bodyMassSources ? [...bodyMassSources.values()] : [], [bodyMassSources]);
  const [comBodyChoice, setComBodyChoice] = useState<string>('');
  const activeComBodyKey = comBodyList.some(b => b.key === comBodyChoice) ? comBodyChoice : (comBodyList.length === 1 ? comBodyList[0].key : '');
  const recordedRevisions = wholeSettings.revisions ?? EMPTY_REVISIONS;
  const [revMarkerChoice, setRevMarkerChoice] = useState<string>('');
  const [breakPreview, setBreakPreview] = useState<FeatureSafeBreakProposal | null>(null);
  const breakRevision = useMemo(
    () => `${revisionOf(sourceDoc)}:${current}:${JSON.stringify(settings.breaks ?? [])}:${JSON.stringify(settings.dimensions ?? [])}:${JSON.stringify(settings.views ?? [])}`,
    [sourceDoc, current, settings.breaks, settings.dimensions, settings.views],
  );
  const breakPreviewBands = useMemo(
    () => breakPreviewBandsOnSheet(views, layout, breakPreview),
    [views, layout, breakPreview],
  );
  const activeMarkerRevision = recordedRevisions.some(r => r.revision === revMarkerChoice)
    ? revMarkerChoice
    : (recordedRevisions.some(r => r.revision === wholeSettings.revision) ? wholeSettings.revision! : (recordedRevisions[recordedRevisions.length - 1]?.revision ?? ''));
  const projectionActionOwner = useMemo(() => ({}), [sourceDoc, wholeSettings, model, workerSession, engine, current, sourceCurrent]);
  const liveProjectionAction = useRef(projectionActionOwner); liveProjectionAction.current = projectionActionOwner;
  /** The whole drawing's next settings, as the file will have them. */
  const commitWhole = (next: DrawingSettings) => {
    if (!scopeRead.scope) { onToast({ title: t('drawWs.ws.scopeUnchanged'), hint: scopeRead.error ?? t('drawWs.ws.invalidScope'), detail: '' }); return false; }
    return commitDrawingSettings(next, scopeRead.scope, sourceOnChange, why => onToast({ title: t('drawWs.ws.drawingUnchanged'), hint: why, detail: '' }));
  };
  /** An edit of the sheet shown. */
  const onChange = (next: DrawingSettings) => commitWhole(mergeSheet(wholeSettings, current, next));
  const cropReady = sourceCurrent && projectionCurrent && !busy && !!scopeRead.scope;
  const cropOwner = useMemo(() => ({}), [wholeSettings, sourceDoc, model, modelInput, workerSession, current, cropReady]);
  const liveCrop = useRef({ owner: cropOwner, settings: wholeSettings, ready: cropReady, model });
  liveCrop.current = { owner: cropOwner, settings: wholeSettings, ready: cropReady, model };
  const annotatedDetails = useMemo(() => annotatedDetailLetters(wholeSettings), [wholeSettings]);
  const crop = useMemo(() => ({
    owner: cropOwner, ready: cropReady, annotated: annotatedDetails,
    apply(detail: NonNullable<DrawingSettings['details']>[number], fields: Parameters<typeof editDetailCrop>[2], owner: object) {
      const live = liveCrop.current;
      const result = editDetailCrop(live.settings, detail, fields, owner, live.owner, live.ready && currentModel.current === live.model);
      if ('error' in result) return result.error;
      if (result.settings === live.settings) return null;
      return latestActionsRef.current.commitWhole(result.settings) ? null : t('drawWs.ws.cropReopenError');
    },
  }), [cropOwner, cropReady, annotatedDetails]);
  const [dxfSection, setDxfSection] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [circleGapMode, setCircleGapMode] = useState<CircleSeparationMode>('min');
  const [ecDraft, setEcDraft] = useState<EdgeConditionDraft>({ sign: '-', direction: 'any', upper: '0.5', lower: '', allAround: false });
  const [shortcutHelp, setShortcutHelp] = useState(false);
  const shortcutOpener = useRef<HTMLElement | null>(null);
  const shortcutButton = useRef<HTMLButtonElement>(null);
  const openShortcutHelp = () => {
    shortcutOpener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement : shortcutButton.current;
    setShortcutHelp(true);
  };
  const [pending, setPending] = useState<Pending | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [selected, setSelected] = useState<SheetAnnotationSelection | null>(null);
  const [dimensionGroup, setDimensionGroup] = useState<DimensionGroup | null>(null);
  const groupReady = tool === 'select' && sourceCurrent && projectionCurrent && !busy && currentModel.current === model;
  const activeDimensionGroup = groupReady && dimensionGroup?.owner === projectionActionOwner ? dimensionGroup : null;
  const selectedDimensionIds = useMemo(() => activeDimensionGroup?.pair.map(dimension => dimension.id), [activeDimensionGroup]);
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [selectedFrame, setSelectedFrame] = useState<string | null>(null);
  const [selectedView, setSelectedView] = useState<SheetViewId | null>(null);
  const [rimChoice, setRimChoice] = useState<{ view: DimView; projection: DrawingViews; settings: DrawingSettings; rims: readonly ProjectedEdge[] } | null>(null);
  const currentRimChoice = tool === 'diameter' && views && !busy && rimChoice?.projection === views && rimChoice.settings === settings ? rimChoice : null;
  const rimChoices = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!currentRimChoice) return;
    // Let the sheet pointer event finish its native focus handling first.
    const timer = setTimeout(() => rimChoices.current?.querySelector('button')?.focus(), 0);
    return () => clearTimeout(timer);
  }, [currentRimChoice]);
  const rimLabel = (edge: ProjectedEdge) => {
    const path = drawingOccurrencePath(edge.name);
    if (!path) return t('drawWs.ws.basePart');
    let instances = model.instances, label = path;
    for (const id of path.split('/')) {
      const instance = instances?.find(part => part.id === id);
      if (!instance) return path;
      label = instance.name;
      instances = instance.doc.instances;
    }
    return `${label} (${path})`;
  };
  const [reattach, setReattach] = useState<DiameterReattachment | null>(null);
  const currentReattachment = tool === 'diameter' && !busy && reattach?.projection === views && reattach.settings === settings
    && (!reattach.detailOwner || (reattach.detailOwner === cropOwner && cropReady && currentModel.current === model)) ? reattach : null;
  useEffect(() => {
    if (!reattach || currentReattachment) return;
    setReattach(null);
    setRimChoice(null);
    if (tool === 'diameter') setTool('select');
  }, [reattach, currentReattachment, tool]);
  const [inspectedTarget, setInspectedTarget] = useState<DrawingDatumTarget | null>(null);
  const [targetChoices, setTargetChoices] = useState<DrawingDatumTarget[]>([]);
  const [reselectTarget, setReselectTarget] = useState<DrawingDatumTarget | null>(null);
  const [targetDraft, setTargetDraft] = useState<DatumTargetDraft>(DEFAULT_TARGET_DRAFT);
  const selectAnnotationRow = (kind: SheetAnnotationSelection['kind'], id: string) => {
    cancel();
    setSelected({ kind, id });
    setSelectedTarget(null);
    setSelectedFrame(null);
    setDrag(null);
    setTolDraft({});
    setTool('select');
  };
  const [radiusMove, setRadiusMove] = useState<{ owner: object; dim: DrawingDimension; preview?: XY } | null>(null);
  const [jogDrag, setJogDrag] = useState<{ owner: object; dim: Extract<DrawingDimension, { kind: 'linear' }>; pointer: number; preview: LinearExtensionJog } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (pending?.kind !== 'diameter' || !pending.source) return;
    if (pending.source.projection === views && pending.source.settings === settings && !busy) return;
    setPending(null);
    setHover(null);
    setMessage(t('drawWs.ws.selectRimAgain'));
  }, [pending, views, settings, busy]);
  const [controlDeletion, setControlDeletion] = useState<{ settings: DrawingSettings; model: typeof model; sheet: number; loss: string[]; run(): void } | null>(null);
  const currentControlDeletion = controlDeletion?.settings === wholeSettings && controlDeletion.model === model && controlDeletion.sheet === current ? controlDeletion : null;
  const requestControlDeletion = (loss: string[], run: () => void) => {
    if (!loss.length) { run(); return; }
    setControlDeletion({ settings: wholeSettings, model, sheet: current, loss, run });
  };
  const [drag, setDrag] = useState<DimensionGroupDrag | { id: string; place: XY } | { ordinate: string; lineCoord: number } | { baseline: string; lineCoord: number } | { edgeCondition: string; place: XY } | { target: string; original: DrawingDatumTarget; place: XY } | { standaloneFrame: string; original: Extract<DrawingFrame, { view: DimView }>; place: XY } | { note: string; at: XY; grab: XY } | { revisionMarker: string; at: XY; grab: XY } | { inspectionItem: string; offset: XY; startPointer: XY; initialOffset: XY } | { detail: string; original: DrawingDetail; owner: object; initialAt: XY; initialPointer: XY; at: XY; grab: XY } | { detailCrop: string; original: DrawingDetail; owner: object; mode: 'move' | 'resize'; initialCenter: XY; initialPointer: XY; center: XY; radius: number; placement: DetailCropHit['placement'] } | { sectionCut: string; original: SectionCutHit['section']; hit: SectionCutHit; at: number } | { removed: string; at: XY; grab: XY } | { sheetTable: string; box: readonly [number, number, number, number]; at: XY; grab: XY } | { stdView: SheetViewId; startPointer: XY; delta: XY; freeMove?: boolean } | { pan: XY; box: [number, number, number, number] } | null>(null);
  const [detailShape, setDetailShape] = useState<DetailShape>('circle');
  const cancelDimensionGroupDrag = () => setDrag(current => current && 'dimensionGroup' in current ? null : current);
  const clearDimensionGroup = () => { setDimensionGroup(null); cancelDimensionGroupDrag(); };
  /** The selected note's text while it is typed, and the selected dimension's tolerance fields. */
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [noteAttach, setNoteAttach] = useState<{ note: DrawingNote; owner: object; choices?: { view: ViewId; points: DatumTargetPoint[] } } | null>(null);
  const noteAttachReady = sourceCurrent && projectionCurrent && !busy && scope.kind === 'part' && !scope.part && !scope.body && !!views && !!bodies;
  useEffect(() => {
    if (noteAttach && (noteAttach.owner !== projectionActionOwner || !noteAttachReady || tool !== 'select' || selected?.kind !== 'note' || selected.id !== noteAttach.note.id)) { setNoteAttach(null); setMessage(t('drawWs.ws.noteAttachCancelled')); }
  }, [noteAttach, projectionActionOwner, noteAttachReady, tool, selected]);
  const [tolDraft, setTolDraft] = useState<Record<string, string>>({});
  /** A note just added: its text box takes the keyboard, its placeholder text selected. */
  const noteBox = useRef<HTMLTextAreaElement>(null), [typeNote, setTypeNote] = useState<string | null>(null);
  // (Once the new note has come back in the settings and its text box shows it.)
  const shownNote = selected?.kind === 'note' && settings.notes?.some(n => n.id === selected.id) ? selected.id : null;
  useEffect(() => {
    if (!typeNote || shownNote !== typeNote) return;
    const t = setTimeout(() => { noteBox.current?.focus(); noteBox.current?.select(); setTypeNote(null); }, 0);
    return () => clearTimeout(t);
  }, [typeNote, shownNote]);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    setNoteAttach(null); setPending(pending => pending?.kind === 'detail-center' && pending.moving.parentSheet === current ? pending : null); setSelected(null); setDimensionGroup(null); setSelectedTarget(null); setSelectedFrame(null); setSelectedView(null); setTargetChoices([]); setRimChoice(null); if (reattach) setTool('select'); setReattach(null); setReselectTarget(null); setHover(null); setDrag(null); setNoteDraft(null); setTolDraft({});
  }, [scopeKey, current]);

  const lostOccurrences = useMemo(() => scope.kind === 'assembly' && sheet ? occurrenceLosses(sheet.dimensions, model.instances) : [], [scope.kind, sheet, model.instances]);
  const lossByDimension = useMemo(() => new Map(lostOccurrences.map(loss => [loss.id, loss.reason])), [lostOccurrences]);

  // The drawing's issue list, suggestions, single fixes, and worker-offloaded Fix all (#915).
  const { issues, suggestions, acceptEvery, fixIssue, fixEvery } = useDrawingIssuesController({
    engine,
    sheetPipeline,
    wholeSettings,
    settings,
    current,
    sheetTotal,
    lossByDimension,
    projectionActionOwner,
    liveProjectionAction,
    onChange,
    onToast,
    selectSheet,
    setTool,
    setPending,
    setMessage,
    cancel: () => cancel(),
    removeDetail: id => removeDetail(id),
    requestControlDeletion,
  });
  // Reference inspection reads this sheet; it does not change the selected reference or the saved drawing.
  const referenceLabels = useMemo<readonly DrawingReferenceLabel[]>(() => !busy && sheet ? sheet.dimensions.map(r => ({ dimensionId: r.dim.id, view: r.dim.view, text: r.ok ? r.text : null, ...(!r.ok ? { reason: r.reason } : {}) })) : [], [busy, sheet]);
  useEffect(() => { onReferenceLabels?.(referenceLabels); }, [onReferenceLabels, referenceLabels]);
  const referenceInspection = useMemo(() => {
    if (!referencePreview) return null;
    const unavailable = (reason: string, dimensionId: string | null = null) => ({ dimensionId, markup: '', message: t('drawWs.ws.refPreviewUnavailable', { reason }) });
    const matches = wholeSettings.dimensions.filter(d => d.id === referencePreview.dimensionId);
    if (matches.length > 1) return unavailable(t('drawWs.ws.refReasonDuplicateId'));
    const dimension = settings.dimensions.find(d => d.id === referencePreview.dimensionId);
    if (!dimension) return unavailable(t('drawWs.ws.refReasonNotOnSheet'));
    if (busy || !views || !layout || !sheet) return unavailable(t('drawWs.ws.refReasonNotReady'));
    const placement = placementOf(layout, sheet, dimension.view), projection = projectionOf(views, sheet, dimension.view);
    if (!placement || placement.hidden || !projection) return unavailable(t('drawWs.ws.refReasonViewHidden'));
    const resolved = sheet.dimensions.filter(r => r.dim.id === dimension.id);
    if (resolved.length !== 1) return unavailable(t('drawWs.ws.refReasonNoDisplay'));
    const result = resolved[0];
    if (referencePreview.edge === undefined) {
      if (!result.ok) return unavailable(t('drawWs.ws.refReasonNoResolved'));
      return { dimensionId: dimension.id, markup: '', message: t('drawWs.ws.refHighlighted', { view: dimension.view, text: result.text }) };
    }
    const preview = referenceCandidate(placement, projection, referencePreview.edge);
    if ('reason' in preview) return unavailable(preview.reason, dimension.id);
    const candidate = referencePreview.candidateNumber === undefined ? t('drawWs.ws.refCandidate') : t('drawWs.ws.refCandidateNum', { num: referencePreview.candidateNumber });
    const description = result.ok ? result.text : t('drawWs.ws.refDimUnresolved', { reason: result.reason });
    return {
      dimensionId: dimension.id,
      markup: preview.markup,
      message: t('drawWs.ws.refCandidateHighlighted', { candidate, view: viewLabel(dimension.view), description }),
    };
  }, [referencePreview, wholeSettings.dimensions, settings.dimensions, busy, views, layout, sheet, t]);
  const referenceDimensionId = referenceInspection?.dimensionId ?? null;
  useEffect(() => {
    if (!referencePreview) return;
    setSelected(referenceDimensionId === null ? null : { kind: 'dimension', id: referenceDimensionId }); setSelectedTarget(null); setSelectedFrame(null); setTargetChoices([]); setReselectTarget(null); setTool('select'); setPending(null);
  }, [referencePreview, referenceDimensionId]);
  const allInspectionResolved = useMemo(
    () => (views ? resolveAllInspectionItems(views, wholeSettings, sheet?.dimensions ?? [], presetFor(wholeSettings)) : []),
    [views, wholeSettings, sheet?.dimensions],
  );
  // Fall back to placed ok dimensions when no explicit inspection balloons exist so
  // Export -> Inspection CSV works immediately after Auto-Dimension (#1971).
  const resolvedInspectionForCsv = useMemo(() => {
    if (allInspectionResolved.length > 0) return allInspectionResolved;
    const placedDims = (sheet?.dimensions ?? []).filter(d => d.ok);
    if (!placedDims.length) return allInspectionResolved;
    return placedDims.map((dim, idx) => {
      const rawNominal = 'distance' in dim && typeof dim.distance === 'number'
        ? dim.distance
        : 'radius' in dim && typeof dim.radius === 'number'
          ? dim.radius * 2
          : null;
      return {
        item: { id: `auto-${idx + 1}`, number: idx + 1, dim: dim.dim.id, targetKey: dimensionTargetKey(dim.dim) },
        status: 'ok' as const,
        reason: null,
        sheetNumber: current + 1,
        view: dim.dim.view,
        nominalMm: rawNominal,
        displayText: dim.text,
        tolerance: { kind: 'none' as const, summary: null, code: null, lowerMm: null, upperMm: null },
        reusedFromRevision: null,
      };
    });
  }, [allInspectionResolved, sheet?.dimensions, current]);
  const highlightedDimensionIds = useMemo(() => {
    const base = selectedDimensionIds ? [...selectedDimensionIds] : [];
    if (selected?.kind === 'inspection-item') {
      const linked = wholeSettings.inspectionItems?.find(item => item.id === selected.id)?.dim;
      if (linked && !base.includes(linked)) base.push(linked);
    }
    return base;
  }, [selectedDimensionIds, selected, wholeSettings.inspectionItems]);
  const [sectionPresentation, setSectionPresentation] = useState<SectionPresentationMap>({});
  const handleSectionPresentationChange = useCallback((sectionId: string, next: SectionPresentationEntry | undefined) => {
    setSectionPresentation(prev => {
      if (!next) {
        const copy = { ...prev };
        delete copy[sectionId];
        return copy;
      }
      return { ...prev, [sectionId]: next };
    });
  }, []);
  const presentedSheet = useMemo(
    () => applyDrawingSheetPresentation(sheet, { sectionPresentation, layout, sections: cuts, t }),
    [sheet, sectionPresentation, layout, cuts, t],
  );
  const sheetMarkup = useMemo(() => presentedSheet ? sheetGroupsSvg(presentedSheet, selected, selectedTarget, selectedFrame, highlightedDimensionIds) : '',
    [presentedSheet, selected, selectedTarget, selectedFrame, highlightedDimensionIds]);
  const [W, H] = layout?.size ?? [297, 210];
  const [box, setBox] = useState<[number, number, number, number] | null>(null);
  useEffect(() => { setBox(null); }, [settings.sheet, current]);
  const viewBox = box ?? [-6, -6, W + 12, H + 12];

  // Pointer position on the sheet (mm), and the view under it.
  const sheetPoint = useCallback((clientX: number, clientY: number): XY | null => {
    const el = svg.current, m = el?.getScreenCTM(); if (!el || !m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse()); return [p.x, p.y];
  }, []);
  const mmPerPx = () => { const m = svg.current?.getScreenCTM(); return m ? 1 / m.a : 0.3; };
  const viewAt = useCallback((q: XY): DimView | null => {
    if (!layout) return null;
    let best: DimView | null = null, bestD = 30;
    // (DR-4: a revolved section lies on its view: inside its box, it is taken before the view.)
    const near = (id: DimView, [x0, y0, x1, y1]: readonly number[], over = 0) => { const d = Math.max(x0 - q[0], q[0] - x1, y0 - q[1], q[1] - y1, 0); if (d - (d === 0 ? over : 0) < bestD) { bestD = d - (d === 0 ? over : 0); best = id; } };
    for (const id of VIEW_IDS) { const v = layout.views[id]; if (v && !v.hidden) near(id, v.box); }
    // (O148 X2: the sections as placed, dimensioned as views are.)
    for (const x of sheet?.sections ?? []) near(`section:${x.id}`, x.placement.box, x.form === 'revolved' ? 1 : 0);
    // (DR-1: the details as drawn, dimensioned as views are.)
    for (const x of sheet?.details ?? []) near(`detail:${x.id}`, x.placement.box);
    return best;
  }, [layout, sheet]);
  const snaps = useMemo(() => {
    if (!views) return null;
    const byView: Partial<Record<DimView, SnapPoint[]>> = {
      ...Object.fromEntries(ALL_VIEW_IDS.filter(id => !!views[id]).map(id => [id, snapPoints(views[id]!)])),
      ...Object.fromEntries((sheet?.sections ?? []).map(x => [`section:${x.id}`, snapPoints(x.projection)])),
      ...Object.fromEntries((sheet?.details ?? []).map(x => [`detail:${x.id}`, snapPoints(x.projection)])),
    };
    for (const r of sheet?.virtualSharps ?? []) {
      if (!r.ok) continue;
      (byView[r.item.view] ??= []).push({
        at: r.geometry.point,
        ref: {
          edge: r.item.first.edge,
          at: 'virtual-sharp',
          near: [...r.item.first.near] as Vec3,
          second: { edge: r.item.second.edge, near: [...r.item.second.near] as Vec3 },
          virtualSharpId: r.item.id,
        },
      });
    }
    for (const r of sheet?.centerOfMass ?? []) {
      if (!r.ok || r.item.hidden) continue;
      (byView[r.item.view] ??= []).push({
        at: r.geometry.point,
        ref: {
          edge: '',
          at: 'com',
          near: [...r.geometry.centroid3] as Vec3,
          bodyKey: r.item.bodyKey,
          comId: r.item.id,
        },
      });
    }
    return byView;
  }, [views, sheet?.sections, sheet?.details, sheet?.virtualSharps, sheet?.centerOfMass]);
  const placementAt = (v: DimView) => layout ? placementOf(layout, sheet ?? undefined, v) : undefined;
  const projectionAt = (v: DimView) => views ? projectionOf(views, sheet ?? undefined, v) : undefined;

  const hoverAt = useCallback((clientX: number, clientY: number): Hover | null => {
    const q = sheetPoint(clientX, clientY); if (!q || !layout || !views || !snaps) return null;
    const view = viewAt(q), v = view && placementOf(layout, sheet ?? undefined, view), pr = view && projectionOf(views, sheet ?? undefined, view); if (!view || !v || !pr) return null;
    const at = fromSheet(v, q), tol = 9 * mmPerPx() / v.scale;
    if (tool === 'diameter' && isDetailRef(view)) {
      return { q, view, at, snap: null, edge: currentReattachment?.detailOwner
        ? pickVisibleDetailRim(pr, at, 6 * mmPerPx() / v.scale)
        : edgeAt(pr, at, 6 * mmPerPx() / v.scale, !showDetailHidden(settings, view)) };
    }
    if (tool === 'diameter' && isViewId(view)) {
      const visibleRimOnly = !settings.hidden || isPictorialView(view);
      const projection = v.breaks ? clipProjectionOutside(pr, v.breaks) : pr;
      const rims = diameterRims(projection, at, 6 * mmPerPx() / v.scale, tol, visibleRimOnly, scope.kind === 'assembly');
      return { q, view, at, snap: null, edge: rims[0] ?? null, visibleRimOnly, rims };
    }
    if (tool === 'center-of-mass') return { q, view, at, snap: null, edge: null };
    if (tool === 'hole-table' && pending?.kind === 'hole-table') return { q, view, at, snap: null, edge: edgeAt(pr, at, 6 * mmPerPx() / v.scale, true) };
    if (tool === 'arc-length' || tool === 'chamfer' || tool === 'radial-thickness' || tool === 'cylinder-diameter' || tool === 'circle-separation' || tool === 'arc-centerline' || tool === 'center-mark-group' || tool === 'bisector-centerline' || tool === 'virtual-sharp' || tool === 'edge-condition') return { q, view, at, snap: null, edge: edgeAt(pr, at, 6 * mmPerPx() / v.scale, true) };
    if (tool === 'reflex-angle') return { q, view, at, snap: null, edge: view === 'top' && !v.breaks?.length
      ? edgeAt(pr, at, 6 * mmPerPx() / v.scale, true) : null };
    const breaks = tool === 'linear' || tool === 'ordinate' || tool === 'baseline' || tool === 'angle' || tool === 'radius' ? v.breaks : undefined;
    return { q, view, at, ...drawingBrokenPick(pr, snaps[view] ?? [], at, tol, 6 * mmPerPx() / v.scale, breaks) };
  }, [sheetPoint, layout, views, snaps, viewAt, sheet, tool, pending?.kind, settings, scope.kind, currentReattachment]);

  /** Placing a dimension (its points picked): where it goes, read in its own view wherever the pointer is on the sheet —
   *  beyond the views' reach too (hoverAt finds a view only within 30 mm), so a click out on the paper places it. */
  const { placingAt, commitDims, changeDimensionTemplate, resolveDimensionGroup, previewDimensionGroup, commitFrames, removeFrame, commitTargets, cancel, startNoteAttach, chooseNoteEndpoint, chooseTarget, placeFrame, startCircleSeparationReselect, changeCircleSeparationMode, startCylinderDiameterReselect, startRadialThicknessReselect, startChamferReselect, startReattachment, cancelReattachment, confirmReattachment, startDiameter, click, removeDetail, addNote, removeNoteLeader, duplicateNote } = createDrawingAnnotationActions({ sourceDoc, wholeSettings, current, settings, scopeRead, scope, doc, model, currentModel, bodies, views, projectionCurrent, busy, title, cuts, layout, callout, threads, bom, tableContentOf, weldJoints, bodyFaces, bodyMassSources, svgSectionTextClearance, sheet, comBodyList, activeComBodyKey, projectionActionOwner, liveProjectionAction, commitWhole, onChange, cropReady, cropOwner, liveCrop, tool, setTool, circleGapMode, setCircleGapMode, ecDraft, pending, setPending, selected, setSelected, groupReady, setSelectedTarget, setSelectedFrame, setRimChoice, currentRimChoice, rimLabel, reattach, setReattach, currentReattachment, setTargetChoices, reselectTarget, setReselectTarget, targetDraft, selectAnnotationRow, setRadiusMove, setMessage, requestControlDeletion, setDrag, detailShape, clearDimensionGroup, noteDraft, setNoteDraft, noteAttach, setNoteAttach, noteAttachReady, setTypeNote, svg, lossByDimension, sheetPoint, mmPerPx, placementAt, projectionAt, getLate: () => ({ setInspectorTabState, focusChecksTargetTab }) });
  const { onPointerDown, onPointerMove, onPointerUp, onWheel, commitCenterMarkGroup, toggleCenterMarkGroupLines, toggleCenterOfMassHidden, toggleOrdinateMemberJog, removeOrdinateMember, moveOrdinateBaseline, toggleOrdinateAutoSpace, removeBaselineMember, moveBaselineLine, commitHoleTable, renameHoleTableTag, moveHoleTableRow, nudgeHoleTable, nudgeRevisionMarker, toggleRevisionMarkerHidden, addInspectionItemForDim, renumberInspectionItem, recordInspectionBaseline, exportInspectionCsv, updateEdgeCondition, removeAnnotation } = createDrawingPointerAndTableActions({ sourceDoc, sourceCurrent, fileName, onToast, wholeSettings, current, settings, currentModel, bodies, views, busy, title, layout, bodyMassSources, sheet, activeMarkerRevision, projectionActionOwner, liveProjectionAction, commitWhole, onChange, cropOwner, liveCrop, tool, setTool, pending, setPending, setHover, selected, setSelected, setDimensionGroup, activeDimensionGroup, setSelectedTarget, setSelectedFrame, setSelectedView, svg, radiusMove, setRadiusMove, jogDrag, setJogDrag, setMessage, requestControlDeletion, drag, setDrag, clearDimensionGroup, setNoteDraft, noteAttach, setNoteAttach, noteAttachReady, setTolDraft, allInspectionResolved: resolvedInspectionForCsv, W, setBox, viewBox, sheetPoint, mmPerPx, placementAt, hoverAt, placingAt, commitDims, resolveDimensionGroup, previewDimensionGroup, commitFrames, commitTargets, cancel, chooseNoteEndpoint, click, addNote, getLate: () => ({ exportableSheet, liveExtensionOwner, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, selectedLinearGeom, currentJogDrag, changeExtensionJog }) });
  const activeKeymap = useActiveKeymap();
  const canDeleteSelection = drawingCanDeleteSelection({ tool, pending: !!pending || !!noteAttach || !!radiusMove, drag: !!drag, reattach: !!reattach, rimChoice: !!currentRimChoice, targetChoices: targetChoices.length, reselectTarget: !!reselectTarget, hasSelection: !!(selected || selectedTarget || selectedFrame) });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutHelp || e.defaultPrevented || e.isComposing) return;
      const arbitration = arbitrateStudioKeyEvent(e, {
        mode: 'drawing',
        dialogBlocked: shortcutHelp,
        paletteOpen: false,
        keymap: activeKeymap,
      });
      if (arbitration.action === 'blur-to-viewport') {
        e.preventDefault();
        if (typeof arbitration.target.blur === 'function') arbitration.target.blur();
        focusViewportScope(arbitration.target.ownerDocument);
        return;
      }
      if (arbitration.action !== 'dispatch-viewport') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const hasSelection = Boolean(selected || selectedTarget || selectedFrame);
      const drawingCtx: StudioCommandContext = {
        mode: 'drawing',
        hasSelection,
        selectionKinds: hasSelection ? ['annotation'] : [],
        typing: false,
        activeCommand: false,
        measurementActive: false,
        paletteOpen: false,
        dialogBlocked: shortcutHelp,
      };
      const drawingCmdIds = new Set<StudioCommandId>(['general.openHelp', 'drawing.deleteSelection', 'drawing.cancel']);
      const matchedCmd = resolveKeyEventToCommand(e, drawingCtx, activeKeymap, drawingCmdIds);

      if (matchedCmd === 'general.openHelp') { e.preventDefault(); openShortcutHelp(); return; }
      if (matchedCmd === 'drawing.cancel' || e.key === 'Escape') {
        if (currentRimChoice) { e.preventDefault(); svg.current?.focus(); }
        setControlDeletion(null);
        setDrag(null);
        setDimensionGroup(null);
        setHover(null);
        onClearReferencePreview();
        if (radiusMove) { setRadiusMove(null); setMessage(null); }
        if (jogDrag) { setJogDrag(null); setMessage(null); }
        else if (reattach) cancelReattachment();
        else if (noteAttach || pending || currentRimChoice || targetChoices.length || reselectTarget) cancel();
        else { setSelected(null); setSelectedTarget(null); setSelectedFrame(null); setSelectedView(null); setTool('select'); setMessage(null); }
        return;
      }
      if (matchedCmd === 'drawing.deleteSelection') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (!canDeleteSelection) return;
        if (selectedFrame) {
          const frames = (settings.frames ?? []).filter(frame => frame.dim === undefined && frame.id === selectedFrame);
          if (frames.length === 1) removeFrame(frames[0]);
          return;
        }
        if (selectedTarget) {
          if (commitTargets((settings.datumTargets ?? []).filter(t => t.id !== selectedTarget))) setSelectedTarget(null);
          return;
        }
        if (selected) { removeAnnotation(selected); return; }
      }
      if (!e.shiftKey) {
        const next = TOOLS.find(item => item.key.toLowerCase() === e.key.toLowerCase());
        if (next) {
          setTool(next.tool);
          if (next.tool !== 'select') {
            setProjectionConfig(prev => (
              prev.breakView.enabled || (hasActiveProductionSheetFeatures(prev) && (prev.previewTab ?? 'production') === 'production')
                ? { ...prev, previewTab: 'standard', breakView: { ...prev.breakView, enabled: false } }
                : prev
            ));
          }
          cancel();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Dev/test hooks: a view point (model mm in the view) in client pixels, and the sheet's state.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__studioDrawingAt = (view: DimView, u: number, v: number) => {
      const m = svg.current?.getScreenCTM(), at = layout && placementOf(layout, sheet ?? undefined, view); if (!m || !at) return null;
      const q = toSheet(at, [u, v]), p = new DOMPoint(q[0], q[1]).matrixTransform(m); return { x: p.x, y: p.y };
    };
    w.__studioDrawingSheetAt = (x: number, y: number) => {
      const m = svg.current?.getScreenCTM(); if (!m) return null;
      const p = new DOMPoint(x, y).matrixTransform(m); return { x: p.x, y: p.y };
    };
    w.__studioDrawing = () => sheet && { scale: layout?.scale, dimensions: sheet.dimensions.map(r => r.ok ? { id: r.dim.id, text: r.text, value: r.value } : { id: r.dim.id, lost: r.reason }),
      hidden: Object.fromEntries(ALL_VIEW_IDS.filter(id => !!views?.[id]).map(id => [id, views![id]!.edges.reduce((n, e) => n + e.pieces.filter(p => !p.visible).length, 0)])),
      section: cutA ? (cutA.result.ok ? { rings: cutA.result.rings.length, edges: cutA.result.projection.edges.length } : { error: cutA.result.error }) : null,
      sections: (cutsMade ?? []).map(c => ({ id: c.id, view: c.view, at: c.at, ...(c.result.ok ? { rings: c.result.rings.length, edges: c.result.projection.edges.length } : { error: c.result.error }) })),
      placedSections: (layout?.sections ?? []).map(p => ({ id: p.section, of: p.of, box: p.box })),
      apartSections: (sheet.sections ?? []).filter(x => x.form).map(x => ({ id: x.id, form: x.form, ...(x.on ? { on: x.on } : {}), scale: x.placement.scale, box: x.placement.box, edges: x.projection.edges.length })),
      details: (sheet.details ?? []).map(d => ({ id: d.id, view: d.view, scale: d.scale, box: d.placement.box, edges: d.projection.edges.length })),
      boxes: Object.fromEntries(ALL_VIEW_IDS.filter(id => !!layout?.views[id]).map(id => [id, layout!.views[id]!.box])), breaks: Object.fromEntries(VIEW_IDS.filter(id => layout!.views[id].breaks).map(id => [id, layout!.views[id].breaks])),
      issues: issues.map(x => ({ code: x.code, severity: x.severity, ...(x.fix ? { fix: x.fix.kind } : {}), ...(x.tables ? { tables: x.tables } : {}) })),
      tables: (sheet.tables ?? []).map(x => ({ id: x.id, box: x.box, ...(x.error ? { error: x.error } : {}) })),
      ...(sheet.welds ? { welds: { placed: sheet.welds.placed.map(p => ({ label: p.label, view: p.view })), unshown: sheet.welds.unshown } } : {}),
      ...(sheet.balloons ? { balloons: { placed: sheet.balloons.placed.map(p => ({ no: p.no, item: p.item, view: p.view, edge: p.edge })), unclear: sheet.balloons.unclear, noEdge: sheet.balloons.noEdge } } : {}),
      ...(sheet.centerMarkGroups ? { centerMarkGroups: sheet.centerMarkGroups.map(r => r.ok ? { id: r.item.id, view: r.item.view, count: r.item.members.length, connectingLines: r.item.connectingLines, segments: r.geometry.segments } : { id: r.item.id, view: r.item.view, connectingLines: r.item.connectingLines, lost: r.reason }) } : {}),
      ...(sheet.bisectorCenterlines ? { bisectorCenterlines: sheet.bisectorCenterlines.map(r => r.ok ? { id: r.item.id, view: r.item.view, start: r.geometry.start, end: r.geometry.end, length: r.geometry.length, separation: r.geometry.separation } : { id: r.item.id, view: r.item.view, lost: r.reason }) } : {}),
      ...(sheet.virtualSharps ? { virtualSharps: sheet.virtualSharps.map(r => r.ok ? { id: r.item.id, view: r.item.view, point: r.geometry.point, point3: r.geometry.point3, angleDeg: r.geometry.angleDeg } : { id: r.item.id, view: r.item.view, lost: r.reason }) } : {}),
      ...(sheet.centerOfMass ? { centerOfMass: sheet.centerOfMass.map(r => r.ok ? { id: r.item.id, view: r.item.view, bodyKey: r.item.bodyKey, hidden: !!r.item.hidden, diameter: r.geometry.diameter, point: r.geometry.point, centroid3: r.geometry.centroid3, massMethod: r.geometry.massMethod } : { id: r.item.id, view: r.item.view, bodyKey: r.item.bodyKey, hidden: !!r.item.hidden, lost: r.reason }) } : {}),
      ...(sheet.ordinateGroups ? { ordinateGroups: sheet.ordinateGroups.map(r => r.ok ? { id: r.group.id, view: r.group.view, axis: r.group.axis, lineCoord: r.group.lineCoord, origin: r.origin, originText: r.originText, members: r.members.map(m => m.ok ? { id: m.member.id, value: m.value, text: m.text, jog: m.jog } : { id: m.member.id, lost: m.reason }) } : { id: r.group.id, view: r.group.view, axis: r.group.axis, lost: r.reason }) } : {}),
      ...(sheet.baselineGroups ? { baselineGroups: sheet.baselineGroups.map(r => r.ok ? { id: r.group.id, view: r.group.view, axis: r.group.axis, lineCoord: r.group.lineCoord, origin: r.origin, members: r.members.map(m => m.ok ? { id: m.member.id, value: m.value, text: m.text, tier: m.tier } : { id: m.member.id, lost: m.reason }) } : { id: r.group.id, view: r.group.view, axis: r.group.axis, lost: r.reason }) } : {}),
      ...(sheet.holeTables ? { holeTables: sheet.holeTables.map(r => r.ok ? { id: r.table.id, view: r.table.view, origin: r.origin2, hasLostMember: r.hasLostMember, members: r.members.map(m => m.ok ? { id: m.member.id, tag: m.member.tag, owner: m.member.owner, x: m.x, y: m.y, diameter: m.diameter, xText: m.xText, yText: m.yText, sizeText: m.sizeText } : { id: m.member.id, tag: m.member.tag, owner: m.member.owner, lost: m.reason }) } : { id: r.table.id, view: r.table.view, lost: r.reason }) } : {}),
      ...(sheet.revisionMarkers ? { revisionMarkers: sheet.revisionMarkers.map(r => r.ok ? { id: r.marker.id, revision: r.marker.revision, sheet: r.marker.sheet, sheetNumber: r.sheetNumber, zone: r.zone, at: r.marker.at, hidden: !!r.marker.hidden } : { id: r.marker.id, revision: r.marker.revision, sheet: r.marker.sheet, code: r.code, lost: r.reason }) } : {}),
      ...(allInspectionResolved.length ? { inspectionItems: allInspectionResolved.map(r => ({ id: r.item.id, number: r.item.number, dim: r.item.dim, status: r.status, sheetNumber: r.sheetNumber, view: r.view, nominalMm: r.nominalMm, displayText: r.displayText, tolerance: r.tolerance, reusedFromRevision: r.reusedFromRevision, reason: r.reason })) } : {}),
      ...(sheet.edgeConditions ? { edgeConditions: sheet.edgeConditions.map(r => r.ok ? { id: r.item.id, view: r.item.view, sign: r.item.sign, direction: r.item.direction, upperMm: r.item.upperMm ?? null, lowerMm: r.item.lowerMm ?? null, allAround: !!r.item.allAround, upperText: r.upperText, lowerText: r.lowerText, summaryText: r.summaryText } : { id: r.item.id, view: r.item.view, code: r.code, lost: r.reason }) } : {}),
      suggestions: suggestions.map(x => ({ id: x.id, kind: x.kind, estimate: x.estimate })) };
    // (G24: the drawing's annotations on the model, for the GPU lane's 3D display and the flow.)
    w.__studioAnnotations = () => sheet && layout && views ? modelAnnotations({ views, layout, settings, sheet, ...(weldJoints ? { welds: weldJoints } : {}) }) : null;
    return () => { delete w.__studioDrawingAt; delete w.__studioDrawingSheetAt; delete w.__studioDrawing; delete w.__studioAnnotations; };
  }, [layout, sheet, views, cutsMade, issues, suggestions, settings, weldJoints]);

  const {
    exportableSheet, canExportPdf, dimensionCsvReady, exportDimensionCsv,
    dxfVersion, setDxfVersion, pdfTextMode, setPdfTextMode,
    projectionConfig, setProjectionConfig, projectionExportStats, exportProjectionPdf, exportProjectionDxf,
    exportConfirmation, setExportLoss,
    exportSvg, exportPdf, exportDxf, dxfCut, exportSectionDxf, autoDimension, turnTo,
  } = useDrawingExports({
    engine, sheetPipeline, wholeSettings, settings, current, sheetTotal, drawingSetWantsBom,
    sourceCurrent, fileName, lostOccurrences, dxfSection, projectionActionOwner, liveProjectionAction,
    sectionPresentation,
    commitWhole, onChange, onToast,
  });
  useEffect(() => {
    if (!error || empty) return;
    const errorText = typeof error === 'string' ? error : String(error);
    const isProjectionError = /budget|projection|hidden[- ]line|silhouette|view up direction/i.test(errorText);
    const owned = isProjectionError
      ? { title: t('drawWs.ws.projectErrorTitle'), hint: t('drawWs.ws.projectErrorHint'), detail: errorText }
      : { title: t('drawWs.ws.drawErrorTitle'), hint: t('drawWs.ws.drawErrorHint'), detail: errorText };
    onToast(owned);
    return () => onClearToast(owned);
  }, [error, empty, onToast, onClearToast]);

  // What follows the cursor: the snap, the hovered edge, and the dimension being placed or dragged.
  const overlay = useDrawingOverlay({
    sheetPipeline, hover, pending, tool, circleGapMode, ecDraft, settings,
    inspectedTarget, targetChoices, projectionActionOwner, selected, sourceCurrent, mmPerPx,
  });

  const activeDisplayLayout = useMemo(
    () => (layout && drag && 'stdView' in drag ? previewLayoutWithViewDelta(layout, drag.stdView, drag.delta, { freeMove: drag.freeMove }) : layout),
    [layout, drag],
  );
  const activeSectionCutHandles = useMemo(() => {
    if (!activeDisplayLayout || !views || tool !== 'select') return [];
    const activeSecs = drag && 'sectionCut' in drag
      ? sectionsOf(settings).map(s => (s.id === drag.sectionCut ? { ...s, at: drag.at } : s))
      : sectionsOf(settings);
    return activeSecs
      .map(s => sectionCutLineGeometry(activeDisplayLayout, views, s, settings.orientation))
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [activeDisplayLayout, views, settings, drag, tool]);

  // The dimension being dragged is drawn where it goes.
  const shownMarkup = useMemo(() => {
    if (!drag || 'pan' in drag || !views || !layout || !sheet) return sheetMarkup;
    const renderPreviewSheet = (
      built: NonNullable<typeof sheet>,
      previewLayout = layout,
      previewCuts = cuts,
      sel = selected,
      selTarget = selectedTarget,
      selFrame = selectedFrame,
      hlIds = highlightedDimensionIds,
    ) => {
      const styled = applyDrawingSheetPresentation(built, { sectionPresentation, layout: previewLayout, sections: previewCuts, t }) ?? built;
      return sheetGroupsSvg(styled, sel, selTarget, selFrame, hlIds);
    };
    if ('dimensionGroup' in drag) {
      if (drag.dimensionGroup !== activeDimensionGroup) return sheetMarkup;
      const moved = previewDimensionGroup(drag.dimensionGroup.pair, drag.scale, drag.paperDelta);
      return moved ? renderPreviewSheet(moved.preview, layout, cuts, null, null, null, selectedDimensionIds ?? []) : sheetMarkup;
    }
    if ('standaloneFrame' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, frames: (settings.frames ?? []).map(f => f.dim === undefined && f.id === drag.standaloneFrame ? { ...f, place: drag.place } : f) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('ordinate' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, ordinateGroups: (settings.ordinateGroups ?? []).map(g => g.id === drag.ordinate ? { ...g, lineCoord: drag.lineCoord } : g) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('baseline' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, baselineGroups: (settings.baselineGroups ?? []).map(g => g.id === drag.baseline ? { ...g, lineCoord: drag.lineCoord } : g) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('edgeCondition' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, edgeConditions: (settings.edgeConditions ?? []).map(ec => ec.id === drag.edgeCondition ? { ...ec, place: drag.place } : ec) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('target' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, datumTargets: (settings.datumTargets ?? []).map(t => t.id === drag.target ? { ...t, place: drag.place } : t) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('detailCrop' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, details: (settings.details ?? []).map(d => d.id === drag.detailCrop ? { ...d, center: drag.center, radius: drag.radius } : d) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('sectionCut' in drag) {
      const nextCuts = cuts.map(c => c.id === drag.sectionCut ? { ...c, at: drag.at } : c);
      return renderPreviewSheet(buildSheet(views, layout, withSections(settings, sectionsOf(settings).map(x => x.id === drag.sectionCut ? { ...x, at: drag.at } : x)), { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, nextCuts), layout, nextCuts);
    }
    if ('sheetTable' in drag) return renderPreviewSheet(buildSheet(views, layout, commitTableDrag(settings, drag.sheetTable, drag.at), { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('stdView' in drag) {
      const nextLayout = activeDisplayLayout ?? previewLayoutWithViewDelta(layout, drag.stdView, drag.delta, { freeMove: drag.freeMove });
      return renderPreviewSheet(buildSheet(views, nextLayout, settings, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts), nextLayout);
    }
    if ('detail' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, details: (settings.details ?? []).map(d => d.id === drag.detail ? { ...d, at: drag.at } : d) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('removed' in drag) return renderPreviewSheet(buildSheet(views, layout, withSections(settings, sectionsOf(settings).map(x => x.id === drag.removed && x.removed ? { ...x, removed: { ...x.removed, at: drag.at } } : x)), { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('note' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, notes: (settings.notes ?? []).map(n => n.id === drag.note ? { ...n, at: drag.at } : n) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('revisionMarker' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, revisionMarkers: (settings.revisionMarkers ?? []).map(rm => rm.id === drag.revisionMarker ? { ...rm, at: drag.at } : rm) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    if ('inspectionItem' in drag) return renderPreviewSheet(buildSheet(views, layout, { ...settings, inspectionItems: (settings.inspectionItems ?? []).map(ii => ii.id === drag.inspectionItem ? { ...ii, offset: drag.offset } : ii) }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
    const dims = settings.dimensions.map(d => d.id === drag.id ? (d.kind === 'linear' ? { ...d, place: drag.place, orient: orientFor(pointIn(projectionOf(views, sheet ?? undefined, d.view)!, d.a, bodyMassSources), pointIn(projectionOf(views, sheet ?? undefined, d.view)!, d.b, bodyMassSources), drag.place) } : { ...d, place: drag.place }) : d);
    return renderPreviewSheet(buildSheet(views, layout, { ...settings, dimensions: dims }, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}) }, cuts));
  }, [drag, views, layout, activeDisplayLayout, sheet, sheetMarkup, settings, title, selected, selectedTarget, selectedFrame, highlightedDimensionIds, sectionPresentation, cuts, t, weldJoints, bodyMassSources, bom, svgSectionTextClearance,
    activeDimensionGroup, selectedDimensionIds]);

  const localizedToolHint = (toolId: Tool): string => {
    const key = `drawing.tool.${toolId}.hint` as Parameters<typeof t>[0];
    const val = t(key);
    return val && val !== key ? val : TOOLS.find(item => item.tool === toolId)!.hint;
  };
  const hint = message ?? (radiusMove ? t('drawWs.ws.hintRadiusMove') : null) ?? (currentReattachment ? t('drawWs.ws.hintReattach', { view: viewLabel(currentReattachment.original.view) }) : null) ?? (pending ? (pending.kind === 'standalone-frame' ? t('drawWs.ws.hintStandaloneFrame', { view: viewLabel(pending.view) }) : pending.kind === 'datum-target' ? t('drawWs.ws.hintDatumTarget') : pending.kind === 'datum-line' ? t('drawWs.ws.hintDatumLine') : pending.kind === 'note' ? t('drawWs.ws.hintNote') : pending.kind === 'detail-center' ? t('drawWs.ws.hintDetailCenter', { id: pending.moving.detail.id, view: viewLabel(pending.view) }) : pending.kind === 'detail' ? ((pending.shape ?? detailShape) === 'rect' ? t('drawWs.ws.hintDetailRect') : t('drawWs.ws.hintDetailCircle')) : pending.kind === 'radial-thickness' ? (!pending.first ? t('drawWs.ws.hintRadialFirst') : !pending.second ? t('drawWs.ws.hintRadialSecond') : t('drawWs.ws.hintRadialPlace')) : pending.kind === 'cylinder-diameter' ? (!pending.cylinder ? t('drawWs.ws.hintCylSelect') : t('drawWs.ws.hintCylPlace')) : pending.kind === 'circle-separation' ? (!pending.first ? t('drawWs.ws.hintSepFirst') : !pending.second ? t('drawWs.ws.hintSepSecond') : t('drawWs.ws.hintSepPlace', { mode: circleGapMode === 'min' ? t('drawWs.ws.gapMin') : t('drawWs.ws.gapMax') })) : pending.kind === 'arc-centerline' ? t('drawWs.ws.hintArcCenterline') : pending.kind === 'center-mark-group' ? (pending.members.length < MIN_CENTER_MARK_GROUP_MEMBERS ? t('drawWs.ws.hintCenterMarkNeedMore', { count: pending.members.length, remaining: MIN_CENTER_MARK_GROUP_MEMBERS - pending.members.length }) : t('drawWs.ws.hintCenterMarkReady', { count: pending.members.length })) : pending.kind === 'bisector-centerline' ? t('drawWs.ws.hintBisector') : pending.kind === 'virtual-sharp' ? t('drawWs.ws.hintVirtualSharp') : pending.kind === 'ordinate-origin' ? t('drawWs.ws.hintOrdinateOrigin') : pending.kind === 'ordinate-members' ? t('drawWs.ws.hintOrdinateMembers', { view: viewLabel(pending.view), groupId: pending.groupId }) : pending.kind === 'baseline-origin' ? t('drawWs.ws.hintBaselineOrigin') : pending.kind === 'baseline-members' ? t('drawWs.ws.hintBaselineMembers', { view: viewLabel(pending.view), groupId: pending.groupId }) : pending.kind === 'hole-table' ? t('drawWs.ws.hintHoleTable', { count: pending.members.length, max: HOLE_TABLE_MAX_MEMBERS, view: viewLabel(pending.view) }) : pending.kind === 'edge-condition' ? t('drawWs.ws.hintEdgeCondition') : pending.kind === 'chamfer' ? (!pending.chamfer ? t('drawWs.ws.hintChamferBevel') : !pending.adjacent ? t('drawWs.ws.hintChamferWall') : t('drawWs.ws.hintChamferPlace')) : pending.kind === 'angle' ? (pending.b ? (pending.mode ? t('drawWs.ws.hintReflexAngle') : t('drawing.hint.placeAngle')) : t('drawing.hint.secondEdge')) : pending.kind === 'linear' && !pending.b ? t('drawing.hint.secondPoint') : pending.kind === 'diameter' && pending.owner ? `${pending.owner} · ${t('drawing.hint.placeDimension')}` : t('drawing.hint.placeDimension')) : tool === 'select' ? null : tool === 'datum-target' ? (targetDraft.kind === 'point' ? t('drawWs.ws.hintTargetPoint') : targetDraft.kind === 'line' ? t('drawWs.ws.hintTargetLine') : t('drawWs.ws.hintTargetArea')) : localizedToolHint(tool));
  const {
    selDim, extensionReady, extensionOwner, liveExtensionOwner, extensionPreview, decimalsReady, changeDimensionDecimals,
    radiusReady, radiusPlacement, currentRadiusMove, radiusPoint, checkRadiusOrigin, editRadius, radiusPreview,
    extensionMarkers, changeExtension, arrowReady, changeArrow, crossingBreakCandidates,
    changeCrossingBreak, selectedLinearGeom, currentJogDrag, jogHandle,
    changeExtensionJog, previewExtension,
  } = useDrawingExtensionControls({
    sheetPipeline, wholeSettings, settings, sourceCurrent, projectionActionOwner,
    selected, tool, drag, pending, radiusMove, setRadiusMove, jogDrag, setJogDrag,
    sheetPoint, commitDims, setMessage,
  });

  const selNote = selected?.kind === 'note' ? settings.notes?.find(n => n.id === selected.id) : undefined;
  const changeFrame = (next: DrawingSettings) => {
    if (!selectedFrame && selDim && wholeSettings.dimensions.filter(dim => dim.id === selDim.id).length !== 1) {
      setMessage(t('drawWs.ws.duplicateDimFrameError', { id: selDim.id }));
      return false;
    }
    const mergedFrames = mergeSheet(wholeSettings, current, next).frames ?? [];
    const why = checkDrawingFrames({ frames: mergedFrames }, wholeSettings.frames ?? [])[0];
    if (why) { setMessage(why.message); return false; }
    if (!onChange(next)) return false;
    setMessage(null);
    return true;
  };

  const [inspectorTabState, setInspectorTabState] = useState(() => createInspectorTabState('sheet'));
  const focusChecksTargetTab = (id: string) => setInspectorTabState({ tab: 'checks', lastSelection: `target:${id}` });
  const inspectorSelection = useMemo(
    () => ({
      selectedKind: selected?.kind ?? null,
      selectedId: selected?.id ?? null,
      selectedTarget,
      selectedFrame,
    }),
    [selected?.kind, selected?.id, selectedTarget, selectedFrame],
  );
  const inspectorSelectionKey = selectionSignature(inspectorSelection);
  useEffect(() => {
    setInspectorTabState(prev => syncInspectorTabForSelection(prev, inspectorSelection));
  }, [inspectorSelectionKey]);

  useEffect(() => {
    const applyDrawCmd = (detail: WorkspacePaletteTarget) => {
      if (detail.workspace !== 'Draw') return;
      if (detail.subAction === 'drawing-dimension') {
        cancel();
        setTool('linear');
      } else if (detail.subAction === 'drawing-bom') {
        setInspectorTabState(prev => selectInspectorTab(prev, 'sheet'));
      } else if (detail.subAction === 'drawing-note') {
        cancel();
        setTool('note');
      } else if (detail.subAction === 'drawing-gdt-frame') {
        setInspectorTabState(prev => selectInspectorTab(prev, 'checks'));
      } else if (detail.subAction === 'drawing-datum-target') {
        cancel();
        setInspectorTabState(prev => selectInspectorTab(prev, 'checks'));
        setTool('datum-target');
      } else if (detail.subAction === 'drawing-surface-roughness') {
        setInspectorTabState(prev => selectInspectorTab(prev, 'sheet'));
        const openRoughness = (attemptsLeft: number) => {
          const section = document.querySelector('[data-sheet-section="surface-roughness"]');
          if (!section) {
            if (attemptsLeft > 0) requestAnimationFrame(() => openRoughness(attemptsLeft - 1));
            return;
          }
          const closedTrigger = section.querySelector('[data-state="closed"][aria-expanded="false"], button[aria-expanded="false"]') as HTMLButtonElement | null;
          if (closedTrigger) closedTrigger.click();
          section.scrollIntoView?.({ block: 'nearest' });
        };
        requestAnimationFrame(() => openRoughness(8));
      }
    };
    const pending = consumePendingDrawPaletteTarget();
    if (pending) applyDrawCmd(pending);
    const onWorkspaceCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail || detail.workspace !== 'Draw') return;
      consumePendingDrawPaletteTarget();
      applyDrawCmd(detail);
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
  });

  const drawingAiContext = useMemo(
    () => ({
      sheetName: sheetName(wholeSettings, current),
      dimensionCount: settings.dimensions.length,
      issueCodes: issues.map(issue => issue.code),
      issueMessages: issues.map(issue => issue.message),
      scopeKind: scope.kind,
    }),
    [wholeSettings, current, settings.dimensions.length, issues, scope.kind],
  );
  const canAutoDimension = !!views && !!layout && sourceCurrent && !busy && scope.kind !== 'assembly';
  const canFixIssues = !!views && !!layout && sourceCurrent && !busy && issues.some(x => x.fix && (scope.kind !== 'assembly' || x.fix.kind !== 'auto-dimension'));
  const currentRadiusMoveDimId = currentRadiusMove?.dim.id;
  const breakReady = sourceCurrent && projectionCurrent && !busy && currentModel.current === model;
  const canExportInspectionCsv = !!exportableSheet && resolvedInspectionForCsv.length > 0 && !busy && sourceCurrent;

  // Keep latest handlers in a ref so memoized chrome and active inspector panel bail out cleanly
  // during 60fps 2D canvas hover/pan/zoom/drag without risking stale closures when clicked.
  const latestActionsRef = useRef({
    cancel, openShortcutHelp, autoDimension, fixEvery, selectSheet, commitWhole,
    wholeSettings, sheetTotal, onChange, onToast, turnTo, removeDetail, commitDims,
    changeFrame, startNoteAttach, selectAnnotationRow, removeAnnotation, removeNoteLeader,
    duplicateNote, chooseNoteEndpoint, changeDimensionDecimals, changeDimensionTemplate,
    editRadius, radiusReady, selDim, radiusPlacement, extensionOwner, changeArrow,
    changeCrossingBreak, changeExtensionJog, changeExtension, previewExtension,
    startReattachment, startChamferReselect, startRadialThicknessReselect,
    startCylinderDiameterReselect, startCircleSeparationReselect, changeCircleSeparationMode,
    toggleCenterMarkGroupLines, toggleCenterOfMassHidden, moveOrdinateBaseline,
    toggleOrdinateAutoSpace, toggleOrdinateMemberJog, removeOrdinateMember,
    moveBaselineLine, removeBaselineMember, nudgeHoleTable, renameHoleTableTag,
    moveHoleTableRow, nudgeRevisionMarker, toggleRevisionMarkerHidden,
    addInspectionItemForDim, recordInspectionBaseline, renumberInspectionItem,
    updateEdgeCondition, fixIssue, acceptEvery, focusChecksTargetTab, settings, placementAt,
    targetDraft, pending, layout, chooseTarget, commitTargets, placeFrame, removeFrame,
    exportDimensionCsv, exportInspectionCsv, exportSvg, exportPdf, exportDxf,
    exportSectionDxf, setExportLoss, setDxfVersion, setPdfTextMode, setDxfSection,
    setProjectionConfig, exportProjectionPdf, exportProjectionDxf,
    exportConfirmation,
  });
  latestActionsRef.current = {
    cancel, openShortcutHelp, autoDimension, fixEvery, selectSheet, commitWhole,
    wholeSettings, sheetTotal, onChange, onToast, turnTo, removeDetail, commitDims,
    changeFrame, startNoteAttach, selectAnnotationRow, removeAnnotation, removeNoteLeader,
    duplicateNote, chooseNoteEndpoint, changeDimensionDecimals, changeDimensionTemplate,
    editRadius, radiusReady, selDim, radiusPlacement, extensionOwner, changeArrow,
    changeCrossingBreak, changeExtensionJog, changeExtension, previewExtension,
    startReattachment, startChamferReselect, startRadialThicknessReselect,
    startCylinderDiameterReselect, startCircleSeparationReselect, changeCircleSeparationMode,
    toggleCenterMarkGroupLines, toggleCenterOfMassHidden, moveOrdinateBaseline,
    toggleOrdinateAutoSpace, toggleOrdinateMemberJog, removeOrdinateMember,
    moveBaselineLine, removeBaselineMember, nudgeHoleTable, renameHoleTableTag,
    moveHoleTableRow, nudgeRevisionMarker, toggleRevisionMarkerHidden,
    addInspectionItemForDim, recordInspectionBaseline, renumberInspectionItem,
    updateEdgeCondition, fixIssue, acceptEvery, focusChecksTargetTab, settings, placementAt,
    targetDraft, pending, layout, chooseTarget, commitTargets, placeFrame, removeFrame,
    exportDimensionCsv, exportInspectionCsv, exportSvg, exportPdf, exportDxf,
    exportSectionDxf, setExportLoss, setDxfVersion, setPdfTextMode, setDxfSection,
    setProjectionConfig, exportProjectionPdf, exportProjectionDxf,
    exportConfirmation,
  };

  const handleSelectTool = useCallback((next: Tool) => {
    setTool(next);
    if (next !== 'select') {
      latestActionsRef.current.setProjectionConfig(prev => (
        prev.breakView.enabled || (hasActiveProductionSheetFeatures(prev) && (prev.previewTab ?? 'production') === 'production')
          ? { ...prev, previewTab: 'standard', breakView: { ...prev.breakView, enabled: false } }
          : prev
      ));
    }
    latestActionsRef.current.cancel();
  }, []);
  const handleOpenShortcutHelp = useCallback(() => {
    latestActionsRef.current.openShortcutHelp();
  }, []);
  const handleFitSheet = useCallback(() => setBox(null), []);
  const handleAutoDimension = useCallback(() => {
    void latestActionsRef.current.autoDimension();
  }, []);
  const handleFixIssues = useCallback(() => {
    latestActionsRef.current.fixEvery();
  }, []);
  const handleSelectSheetTab = useCallback((k: number) => {
    latestActionsRef.current.selectSheet(k);
  }, []);
  const handleAddSheetTab = useCallback(() => {
    const a = latestActionsRef.current;
    if (a.commitWhole({ ...a.wholeSettings, sheets: [...(a.wholeSettings.sheets ?? []), { id: newSheetId(a.wholeSettings), views: [] }] })) {
      a.selectSheet(a.sheetTotal);
    }
  }, []);
  const handleSelectInspectorTab = useCallback((next: Parameters<typeof selectInspectorTab>[1]) => {
    setInspectorTabState(prev => selectInspectorTab(prev, next));
  }, []);

  const liveSectionList = useMemo(
    () => (drag && 'sectionCut' in drag ? sectionList.map(x => (x.id === drag.sectionCut ? { ...x, at: drag.at } : x)) : sectionList),
    [drag, sectionList],
  );
  const liveSectionA = useMemo(
    () => (sectionA ? liveSectionList.find(x => x.id === sectionA.id && x.view === sectionA.view) ?? sectionA : undefined),
    [liveSectionList, sectionA],
  );

  const activeTab = inspectorTabState.tab;
  const activeTabAnnotationCount =
    (wholeSettings.sections?.length ?? 0)
    + (wholeSettings.dimensions?.length ?? 0)
    + (wholeSettings.frames?.length ?? 0)
    + (wholeSettings.notes?.length ?? 0)
    + (wholeSettings.datumTargets?.length ?? 0)
    + (wholeSettings.tables?.length ?? 0)
    + (wholeSettings.balloons ? 1 : 0);
  const authoredOtherTabTarget = useMemo(
    () => (emptyRecoveryTargets ?? []).find(target => !target.isActive && (target.annotationCount ?? 0) > 0),
    [emptyRecoveryTargets],
  );
  const assemblyTabTarget = useMemo(
    () => (emptyRecoveryTargets ?? []).find(target => !target.isActive && target.kind === 'assembly'),
    [emptyRecoveryTargets],
  );
  const liveBomEnabled = Boolean(settings.tables?.some(tbl => tbl.from === 'bom'));
  const liveBomShowBalloons = Boolean(settings.balloons);
  const liveProjectionConfig = useMemo(
    () => ({
      ...projectionConfig,
      bom: {
        ...projectionConfig.bom,
        enabled: liveBomEnabled,
        showBalloons: liveBomShowBalloons,
      },
    }),
    [projectionConfig, liveBomEnabled, liveBomShowBalloons],
  );
  const activeInspectorPanel = useMemo(() => {
    return <DrawingInspectorTabsBody sourceDoc={sourceDoc} sourceCurrent={sourceCurrent} fileName={fileName} wholeSettings={wholeSettings} sheetTotal={sheetTotal} current={current} settings={settings} sheetPipeline={sheetPipeline} bodyScope={bodyScope} scopeRead={scopeRead} scope={scope} scopeKey={scopeKey} doc={doc} views={views} projectionCurrent={projectionCurrent} cutsMade={cutsMade} busy={busy} title={title} cuts={cuts} cutA={cutA} layout={layout} hasSheet={hasSheet} hasFrame={hasFrame} kinds={kinds} hasBought={hasBought} sheet={sheet} comBodyList={comBodyList} setComBodyChoice={setComBodyChoice} activeComBodyKey={activeComBodyKey} recordedRevisions={recordedRevisions} setRevMarkerChoice={setRevMarkerChoice} breakPreview={breakPreview} setBreakPreview={setBreakPreview} breakRevision={breakRevision} activeMarkerRevision={activeMarkerRevision} crop={crop} tool={tool} setTool={setTool} ecDraft={ecDraft} setEcDraft={setEcDraft} setPending={setPending} setHover={setHover} selected={selected} setSelected={setSelected} selectedTarget={selectedTarget} setSelectedTarget={setSelectedTarget} selectedFrame={selectedFrame} setSelectedFrame={setSelectedFrame} setInspectedTarget={setInspectedTarget} targetChoices={targetChoices} setTargetChoices={setTargetChoices} setReselectTarget={setReselectTarget} targetDraft={targetDraft} setTargetDraft={setTargetDraft} setRadiusMove={setRadiusMove} setMessage={setMessage} setDrag={setDrag} detailShape={detailShape} setDetailShape={setDetailShape} noteDraft={noteDraft} setNoteDraft={setNoteDraft} noteAttach={noteAttach} noteAttachReady={noteAttachReady} tolDraft={tolDraft} setTolDraft={setTolDraft} noteBox={noteBox} svg={svg} lossByDimension={lossByDimension} issues={issues} suggestions={suggestions} allInspectionResolved={allInspectionResolved} exportableSheet={exportableSheet} canExportPdf={canExportPdf} dimensionCsvReady={dimensionCsvReady} dxfVersion={dxfVersion} pdfTextMode={pdfTextMode} projectionConfig={liveProjectionConfig} projectionExportStats={projectionExportStats} exportConfirmation={exportConfirmation} dxfCut={dxfCut} selDim={selDim} extensionReady={extensionReady} decimalsReady={decimalsReady} arrowReady={arrowReady} crossingBreakCandidates={crossingBreakCandidates} selNote={selNote} currentRadiusMoveDimId={currentRadiusMoveDimId} breakReady={breakReady} canExportInspectionCsv={canExportInspectionCsv} latestActionsRef={latestActionsRef} liveSectionList={liveSectionList} liveSectionA={liveSectionA} sectionPresentation={sectionPresentation} onSectionPresentationChange={handleSectionPresentationChange} surfaceRoughnessCallouts={surfaceRoughnessCallouts} onSurfaceRoughnessCalloutsChange={handleSurfaceRoughnessChangeTracked} onSelectConfiguration={onSelectConfiguration} assemblyTabTarget={assemblyTabTarget} onSelectAssemblyTab={onSelectRecoveryTarget} activeTab={activeTab} />;
  }, [
    activeTab,
    // Sheet tab inputs
    bodyScope, scopeRead, scope, views, layout, liveSectionA, liveSectionList, cutA, cutsMade, hasSheet, hasFrame, kinds, hasBought, doc, title, busy,
    settings, wholeSettings, sourceDoc, fileName, current, crop, sheet, detailShape, breakRevision, breakReady, breakPreview,
    sectionPresentation, handleSectionPresentationChange, surfaceRoughnessCallouts, handleSurfaceRoughnessChangeTracked, onSelectConfiguration, assemblyTabTarget, onSelectRecoveryTarget,
    // Inspect tab inputs
    selDim, tolDraft, selectedFrame, noteAttachReady, selNote, noteDraft, noteAttach, decimalsReady, currentRadiusMoveDimId,
    extensionReady, arrowReady, crossingBreakCandidates, lossByDimension, tool, selected, comBodyList, activeComBodyKey,
    recordedRevisions, activeMarkerRevision, allInspectionResolved, ecDraft,
    // Checks tab inputs
    sheetTotal, issues, suggestions, scopeKey, sourceCurrent, projectionCurrent, targetDraft, selectedTarget, targetChoices,
    // Export tab inputs
    dimensionCsvReady, canExportInspectionCsv, exportableSheet, canExportPdf, cuts, dxfVersion, pdfTextMode, dxfCut, exportConfirmation, liveProjectionConfig, projectionExportStats,
  ]);

  const breakViewSvgPreview = useMemo(
    () => renderProjectionBreakViewSvg(views, settings, projectionConfig),
    [views, settings, projectionConfig],
  );

  const hasActiveCanvasToolOrSession = Boolean(
    pending || noteAttach || radiusMove || reattach || currentRimChoice || targetChoices.length || reselectTarget,
  );
  const canShowStaticPreview = shouldShowStaticDrawingPreview(tool, hasActiveCanvasToolOrSession);
  const hasProductionExtras = hasActiveProductionSheetFeatures(liveProjectionConfig);
  const showProductionPreview = canShowStaticPreview && hasProductionExtras && (liveProjectionConfig.previewTab ?? 'production') === 'production';

  const sheetEffectiveMassGrams = useMemo(
    () => resolveDrawingScopeMassGrams(scope, sheetPipeline.bodies, model, bom),
    [scope, sheetPipeline.bodies, model, bom],
  );
  const sheetEffectiveMaterial = useMemo(
    () => settings.titleBlock?.material?.trim() || resolveDrawingEffectiveMaterialLabel(model, sheetPipeline.bodies, locale, defaultMaterialId),
    [settings.titleBlock?.material, model, sheetPipeline.bodies, locale, defaultMaterialId],
  );
  const sheetMassDisplay = formatMassGrams(sheetEffectiveMassGrams);

  const productionSheetSvgPreview = useMemo(() => {
    if (!views || liveProjectionConfig.breakView.enabled || !showProductionPreview) {
      return null;
    }
    try {
      const rawSvg = exportProjectionSheetSvg({
        views,
        settings,
        config: liveProjectionConfig,
        title: sheetPipeline.title,
        date: today(),
        resolvedScale: layout?.scale,
        scaleLabel: layout ? (layout.scale >= 1 ? `${Math.round(layout.scale * 10) / 10}:1` : `1:${Math.round((1 / layout.scale) * 10) / 10}`) : undefined,
        massGrams: sheetEffectiveMassGrams,
        material: sheetEffectiveMaterial,
        sheetLabel: `${current + 1} of ${sheetTotal}`,
        doc: model,
        bodies: sheetPipeline.bodies,
        resolvedDimensions: sheet?.dimensions,
        cuts,
        balloonOffsets,
      });
      const localized = localizeProductionSheetSvg(rawSvg, t);
      const bomHint = bom?.lines?.map((line, i) => ({ item: String(i + 1), quantity: line.qty }));
      let enhanced = fixProductionSheetBomAndBalloonsSvg(localized, bomHint, t);
      if (surfaceRoughnessCallouts.length > 0) {
        const frontMatch = /<g data-view="front">[\s\S]*?<\/g>/.exec(enhanced);
        const viewBoxMatch = /viewBox="0 0 ([\d.-]+) ([\d.-]+)"/.exec(enhanced);
        if (frontMatch && viewBoxMatch) {
          const vw = Number(viewBoxMatch[1]);
          const vh = Number(viewBoxMatch[2]);
          const anchor = { minX: vw * 0.22, minY: vh * 0.42, maxX: vw * 0.48, maxY: vh * 0.65 };
          const srSvg = renderSurfaceRoughnessCalloutsSvg(surfaceRoughnessCallouts, anchor, locale, 3.6);
          enhanced = enhanced.replace(/<\/svg>$/, `${srSvg}</svg>`);
        }
      }
      return enhanced;
    } catch {
      return null;
    }
  }, [views, settings, liveProjectionConfig, showProductionPreview, sheetPipeline.title, sheetPipeline.bodies, layout, current, sheetTotal, model, sheetEffectiveMassGrams, sheetEffectiveMaterial, sheet?.dimensions, cuts, balloonOffsets, bom, surfaceRoughnessCallouts, locale, t]);

  return (
    <div className="dw" aria-label={t('drawWs.ws.ariaWorkspace')}>
      <MemoDrawingToolRail
        tool={tool}
        onSelectTool={handleSelectTool}
        onOpenShortcutHelp={handleOpenShortcutHelp}
        shortcutButtonRef={shortcutButton}
        onFitSheet={handleFitSheet}
      />
      {shortcutHelp && (
        <ShortcutHelp
          drawingTools={TOOLS.map(item => {
            const labelKey = `drawing.tool.${item.tool}.label` as Parameters<typeof t>[0];
            const hintKey = `drawing.tool.${item.tool}.hint` as Parameters<typeof t>[0];
            const localizedLabel = t(labelKey);
            const localizedHint = t(hintKey);
            return {
              label: localizedLabel && localizedLabel !== labelKey ? localizedLabel : item.label,
              key: item.key,
              hint: localizedHint && localizedHint !== hintKey ? localizedHint : item.hint,
            };
          })}
          returnFocus={shortcutOpener.current}
          onClose={() => setShortcutHelp(false)}
        />
      )}

      <div className="dw-canvas" data-focus-scope="viewport" tabIndex={-1}>
        {activeTabAnnotationCount === 0 && authoredOtherTabTarget && onSelectRecoveryTarget && (
          <div
            className="mx-3 mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 text-[12.5px] text-foreground"
            role="status"
            data-drawing-context-switch-banner="true"
          >
            <span>
              {t('drawing.contextBanner.title', {
                title: authoredOtherTabTarget.title,
                count: authoredOtherTabTarget.annotationCount ?? 0,
              })}
            </span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-drawing-context-switch-btn={authoredOtherTabTarget.tabId}
              className="border border-primary/60 font-medium text-[var(--studio-accent-text)]"
              onClick={() => onSelectRecoveryTarget(authoredOtherTabTarget.tabId)}
            >
              {t('drawing.contextBanner.switchBtn', { title: authoredOtherTabTarget.title })}
            </Button>
          </div>
        )}
        <MemoDrawingAiCopilotBar
          context={drawingAiContext}
          canAutoDimension={canAutoDimension}
          canFixIssues={canFixIssues}
          issueCount={issues.length}
          busy={busy}
          onAutoDimension={handleAutoDimension}
          onFixIssues={handleFixIssues}
          onAskDrawingAi={onAskDrawingAi}
        />
        {hasProductionExtras && !projectionConfig.breakView.enabled && (
          <div
            className="mx-3 mt-1.5 flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/90 px-2.5 py-1 text-[11px]"
            role="tablist"
            aria-label={t('drawWs.ws.ariaPreviewMode')}
            data-drawing-sheet-mode-tabs="true"
          >
            <div className="flex items-center gap-1">
              <Button
                type="button"
                role="tab"
                size="xs"
                variant={!showProductionPreview ? 'secondary' : 'ghost'}
                className={!showProductionPreview ? 'border border-primary/60 text-[var(--studio-accent-text)]' : ''}
                aria-selected={!showProductionPreview}
                data-sheet-mode-tab="standard"
                onClick={() => setProjectionConfig({ ...projectionConfig, previewTab: 'standard' })}
              >
                {translateDrawing(locale, 'prod.standardSheet')}
              </Button>
              <Button
                type="button"
                role="tab"
                size="xs"
                variant={showProductionPreview ? 'secondary' : 'ghost'}
                className={showProductionPreview ? 'border border-primary/60 text-[var(--studio-accent-text)]' : ''}
                aria-selected={showProductionPreview}
                data-sheet-mode-tab="production"
                onClick={() => setProjectionConfig({ ...projectionConfig, previewTab: 'production' })}
              >
                {translateDrawing(locale, 'prod.iso128Sheet')} ({projectionConfig.sheetSize})
              </Button>
            </div>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-sheet-mode-reset="true"
              onClick={() => setProjectionConfig({
                ...projectionConfig,
                previewTab: 'production',
                detailView: DEFAULT_PROJECTION_DETAIL_VIEW,
                sectionHatchMaterial: 'none',
                bom: DEFAULT_PROJECTION_BOM_CONFIG,
                includeSemanticPmi: false,
              })}
            >
              {translateDrawing(locale, 'prod.resetIso128')}
            </Button>
          </div>
        )}
        <div className="dw-paper">
          {canShowStaticPreview && projectionConfig.breakView.enabled && breakViewSvgPreview?.svg ? (
            <div
              className="flex h-full w-full flex-col overflow-hidden rounded border border-border bg-white shadow-sm"
              data-break-view-svg-preview="true"
              data-break-view-style={projectionConfig.breakView.style}
              data-break-view-orientation={projectionConfig.breakView.orientation}
              aria-label={t('drawWs.ws.ariaBreakPreview')}
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700">
                <span className="font-mono font-medium">
                  {t('drawWs.ws.breakBanner', { view: projectionConfig.breakView.viewId.toUpperCase(), orientation: projectionConfig.breakView.orientation, style: projectionConfig.breakView.style, collapsed: breakViewSvgPreview.collapsedMm })}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setProjectionConfig({ ...projectionConfig, breakView: { ...projectionConfig.breakView, enabled: false } })}
                >
                  {t('drawWs.ws.fullSheet')}
                </Button>
              </div>
              <div
                className="flex min-h-0 flex-1 items-center justify-center p-4 [&>svg]:max-h-full [&>svg]:max-w-full"
                dangerouslySetInnerHTML={{ __html: breakViewSvgPreview.svg }}
              />
            </div>
          ) : productionSheetSvgPreview ? (
            <div
              className="flex h-full w-full flex-col overflow-hidden rounded border border-border bg-white shadow-sm"
              data-production-sheet-svg-preview="true"
              data-prod-detail={String(projectionConfig.detailView.enabled)}
              data-prod-hatch={projectionConfig.sectionHatchMaterial}
              data-prod-bom={String(liveProjectionConfig.bom.enabled)}
              data-prod-bom-mode={liveProjectionConfig.bom.mode}
              aria-label={t('drawWs.ws.ariaProductionPreview')}
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700">
                <span className="font-mono font-medium">
                  {t('drawWs.ws.productionBanner', { size: projectionConfig.sheetSize })}
                  {projectionConfig.detailView.enabled ? ` · ${t('drawWs.ws.productionBannerDetail', { id: projectionConfig.detailView.id, scale: projectionConfig.detailView.scale })}` : ''}
                  {projectionConfig.sectionHatchMaterial !== 'none' ? ` · ${t('drawWs.ws.productionBannerHatch', { material: projectionConfig.sectionHatchMaterial })}` : ''}
                  {liveProjectionConfig.bom.enabled ? ` · ${t('drawWs.ws.productionBannerBom', { mode: liveProjectionConfig.bom.mode })}${liveProjectionConfig.bom.showBalloons ? t('drawWs.ws.productionBannerBalloons') : ''}` : ''}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setProjectionConfig({
                    ...projectionConfig,
                    previewTab: 'standard',
                  })}
                >
                  {translateDrawing(locale, 'prod.standardSheet')}
                </Button>
              </div>
              <div
                className="flex min-h-0 flex-1 items-center justify-center p-2 [&>svg]:max-h-full [&>svg]:max-w-full"
                onPointerDown={e => {
                  const target = e.target as Element | null;
                  const balloonEl = target?.closest?.('[data-balloon]');
                  if (!balloonEl || e.button !== 0) return;
                  const item = balloonEl.getAttribute('data-balloon');
                  if (!item) return;
                  e.stopPropagation();
                  e.preventDefault();
                  const svgEl = e.currentTarget.querySelector('svg');
                  const rect = svgEl?.getBoundingClientRect();
                  const vb = svgEl?.viewBox?.baseVal;
                  const ppm = rect && vb && rect.width > 0 ? (vb.width / rect.width) / 4 : 0.25;
                  balloonDragRef.current = {
                    item,
                    pointerId: e.pointerId,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    initialOffset: balloonOffsets[item] ?? [0, 0],
                    moved: false,
                    mmPerPx: ppm > 0 && Number.isFinite(ppm) ? ppm : 0.25,
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={e => {
                  const st = balloonDragRef.current;
                  if (!st || st.pointerId !== e.pointerId) return;
                  const dxPx = e.clientX - st.startClientX;
                  const dyPx = e.clientY - st.startClientY;
                  if (!st.moved && Math.hypot(dxPx, dyPx) < 3) return;
                  st.moved = true;
                  e.stopPropagation();
                  const nextOffset: readonly [number, number] = [
                    Math.round((st.initialOffset[0] + dxPx * st.mmPerPx) * 10) / 10,
                    Math.round((st.initialOffset[1] - dyPx * st.mmPerPx) * 10) / 10,
                  ];
                  setBalloonOffsets(prev => ({ ...prev, [st.item]: nextOffset }));
                }}
                onPointerUp={e => {
                  const st = balloonDragRef.current;
                  if (!st || st.pointerId !== e.pointerId) return;
                  balloonDragRef.current = null;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                onPointerCancel={() => {
                  balloonDragRef.current = null;
                }}
                dangerouslySetInnerHTML={{ __html: productionSheetSvgPreview }}
              />
            </div>
          ) : layout && <svg ref={svg} tabIndex={-1} viewBox={viewBox.join(' ')} className={drag && 'pan' in drag ? 'dw-pan' : ''} aria-label={t('drawWs.ws.ariaSheet')} data-scale={layout.scale} data-dim-text-height-mm={projectionConfig.dimensionTextHeightMm}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
            onPointerCancel={() => { cancelDimensionGroupDrag(); setRadiusMove(null); setJogDrag(null); setMessage(null); }} onLostPointerCapture={() => { cancelDimensionGroupDrag(); setJogDrag(null); }}
            onBlur={() => { cancelDimensionGroupDrag(); setJogDrag(null); }} onPointerLeave={() => setHover(null)} onWheel={onWheel}>
            <rect className="dw-sheet" x={0} y={0} width={W} height={H} fill="#fff" />
            <g fill="none" stroke="#000" strokeLinecap="round" strokeLinejoin="round" fontFamily="Helvetica, Arial, sans-serif" dangerouslySetInnerHTML={{ __html: applyDimensionTextHeightToSheetMarkup(shownMarkup, projectionConfig.dimensionTextHeightMm) }} />
            {surfaceRoughnessCallouts.length > 0 && (() => {
              const targetBox = layout.views.front?.box ?? layout.views.top?.box ?? layout.views.right?.box;
              if (!targetBox) return null;
              const srMarkup = renderSurfaceRoughnessCalloutsSvg(
                surfaceRoughnessCallouts,
                { minX: targetBox[0], minY: targetBox[1], maxX: targetBox[2], maxY: targetBox[3] },
                locale,
                1,
              );
              return srMarkup ? <g dangerouslySetInnerHTML={{ __html: srMarkup }} /> : null;
            })()}
            {(sheetEffectiveMaterial || sheetMassDisplay) && (() => {
              const strip = resolveTitleBlockPropertiesStripRect(layout.title);
              return (
                <g data-sheet-title-block-properties="true" pointerEvents="none" fontFamily="Helvetica, Arial, sans-serif">
                  <rect
                    x={strip.x}
                    y={strip.y}
                    width={strip.width}
                    height={strip.height}
                    fill="#ffffff"
                    stroke="#000000"
                    strokeWidth="0.3"
                  />
                  <line
                    x1={strip.splitX}
                    y1={strip.y}
                    x2={strip.splitX}
                    y2={strip.y + strip.height}
                    stroke="#000000"
                    strokeWidth="0.25"
                  />
                  <text
                    x={strip.x + 2}
                    y={strip.y + 5.4}
                    fontSize="2.6"
                    fill="#111111"
                    data-sheet-title-material={sheetEffectiveMaterial ?? ''}
                  >
                    {`${t('drawing.sheetTitle.materialShort')}: ${sheetEffectiveMaterial ?? '—'}`}
                  </text>
                  <text
                    x={strip.splitX + 2}
                    y={strip.y + 5.4}
                    fontSize="2.6"
                    fill="#111111"
                    data-sheet-title-mass={sheetMassDisplay ?? ''}
                  >
                    {`${t('drawing.sheetTitle.massShort')}: ${sheetMassDisplay ?? '—'}`}
                  </text>
                </g>
              );
            })()}
            <g dangerouslySetInnerHTML={{ __html: overlay }} />
            {radiusPreview?.ok && <g className="dw-hover" pointerEvents="none" aria-label={t('drawWs.ws.ariaForeshortenedPreview')} dangerouslySetInnerHTML={{ __html: marksSvg([{ kind: 'polyline', points: [...radiusPreview.geometry.polyline], pen: 'thin' }]) }} />}
            {!!extensionMarkers.length && <g pointerEvents="none" aria-label={t('drawWs.ws.ariaDimEndpointRoles')} fill="#075985" stroke="#fff" strokeWidth="0.25">
              {extensionMarkers.map(({ side, point }) => <g key={side} aria-label={t('drawWs.ws.ariaExtensionEndpoint', { side: side.toUpperCase() })}>
                <circle cx={point[0]} cy={point[1]} r={extensionPreview?.owner === extensionOwner && extensionPreview.side === side ? 1.8 : 1.1} />
                <text x={point[0] + 2} y={point[1] - 2} fontSize="3" stroke="none">{side.toUpperCase()}</text>
              </g>)}
            </g>}
            {jogHandle?.ok && selDim?.kind === 'linear' && tool === 'select' && <g aria-label={t('drawWs.ws.ariaJogHandle', { id: selDim.id })}>
              {currentJogDrag && <g className="dw-hover" pointerEvents="none" aria-label={t('drawWs.ws.ariaJogPreview')}
                dangerouslySetInnerHTML={{ __html: marksSvg(jogHandle.geometry.segments.map(([a, b]) => ({ kind: 'line' as const, a, b, pen: 'thin' as const, role: 'extension' as const }))) }} />}
              <circle data-jog-handle={selDim.id} cx={jogHandle.geometry.handle[0]} cy={jogHandle.geometry.handle[1]} r={1.8}
                fill="#0284c7" stroke="#fff" strokeWidth="0.35" style={{ cursor: 'grab' }}
                onPointerDown={e => {
                  if (e.button !== 0 || !arrowReady || !selDim.extensionJog) return;
                  e.stopPropagation();
                  e.preventDefault();
                  setJogDrag({ owner: extensionOwner, dim: selDim, pointer: e.pointerId, preview: selDim.extensionJog });
                  svg.current?.setPointerCapture(e.pointerId);
                }} />
            </g>}
            {selectedTarget && !(drag && 'target' in drag) && sheet?.groups.filter(g => g.datumTarget && g.id === selectedTarget).length === 1 && <g className="dw-hover" pointerEvents="none" aria-label={t('drawWs.ws.ariaSelectedTarget')} dangerouslySetInnerHTML={{ __html: marksSvg(sheet.groups.find(g => g.datumTarget && g.id === selectedTarget)!.marks) }} />}
            {selectedFrame && !(drag && 'standaloneFrame' in drag) && sheet?.groups.filter(g => g.standaloneFrame && g.id === selectedFrame).length === 1 && <g className="dw-hover" pointerEvents="none" aria-label={t('drawWs.ws.ariaSelectedFrame')} dangerouslySetInnerHTML={{ __html: marksSvg(sheet.groups.find(g => g.standaloneFrame && g.id === selectedFrame)!.marks) }} />}
            {tool === 'select' && activeDisplayLayout && (() => {
              const activeViewId = (drag && 'stdView' in drag ? drag.stdView : selectedView);
              const vp = activeViewId ? activeDisplayLayout.views[activeViewId] : undefined;
              if (!activeViewId || !vp || vp.hidden) return null;
              const pad = 2.5;
              const [bx0, by0, bx1, by1] = vp.box;
              const x0 = bx0 - pad, y0 = by0 - pad, x1 = bx1 + pad, y1 = by1 + pad;
              const hs = 2.2;
              const frontVp = activeDisplayLayout.views.front;
              const topVp = activeDisplayLayout.views.top;
              const rightVp = activeDisplayLayout.views.right;
              const showOrthoGuides = Boolean(drag && 'stdView' in drag && !drag.freeMove && (drag.stdView === 'front' || drag.stdView === 'top' || drag.stdView === 'right'));
              return (
                <g pointerEvents="none" data-selected-view={activeViewId} aria-label={t('drawWs.viewHandle.ariaSelected', { view: viewLabel(activeViewId) })}>
                  <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="rgba(37, 99, 235, 0.04)" stroke="#2563eb" strokeWidth="0.45" strokeDasharray="2.5 1.5" />
                  {([[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const).map(([cx, cy], idx) => (
                    <rect key={idx} data-view-handle={`corner-${idx}`} x={cx - hs / 2} y={cy - hs / 2} width={hs} height={hs} fill="#ffffff" stroke="#2563eb" strokeWidth="0.4" />
                  ))}
                  <circle data-view-handle="move" cx={(x0 + x1) * 0.5} cy={y0} r={1.6} fill="#2563eb" stroke="#ffffff" strokeWidth="0.35" />
                  {showOrthoGuides && frontVp && !frontVp.hidden && topVp && !topVp.hidden && (
                    <line data-projection-guide="vertical" x1={frontVp.origin[0]} y1={Math.min(frontVp.box[1], topVp.box[1]) - 4} x2={frontVp.origin[0]} y2={Math.max(frontVp.box[3], topVp.box[3]) + 4} stroke="#2563eb" strokeWidth="0.3" strokeDasharray="2 2" opacity="0.7" />
                  )}
                  {showOrthoGuides && frontVp && !frontVp.hidden && rightVp && !rightVp.hidden && (
                    <line data-projection-guide="horizontal" x1={Math.min(frontVp.box[0], rightVp.box[0]) - 4} y1={frontVp.origin[1]} x2={Math.max(frontVp.box[2], rightVp.box[2]) + 4} y2={frontVp.origin[1]} stroke="#2563eb" strokeWidth="0.3" strokeDasharray="2 2" opacity="0.7" />
                  )}
                </g>
              );
            })()}
            {!!activeSectionCutHandles.length && (
              <g pointerEvents="none" data-section-cut-handles="true">
                {activeSectionCutHandles.map(h => (
                  <g key={h.id} data-section-cut-handle={h.id}>
                    <circle cx={h.mid[0]} cy={h.mid[1]} r={1.7} fill="#0284c7" stroke="#ffffff" strokeWidth="0.35" />
                    <circle cx={h.a[0]} cy={h.a[1]} r={1.1} fill="#ffffff" stroke="#0284c7" strokeWidth="0.35" />
                    <circle cx={h.b[0]} cy={h.b[1]} r={1.1} fill="#ffffff" stroke="#0284c7" strokeWidth="0.35" />
                  </g>
                ))}
              </g>
            )}
            {referenceInspection?.markup && <g className="dw-hover" pointerEvents="none" aria-label={t('drawWs.ws.ariaRefPreview')} dangerouslySetInnerHTML={{ __html: referenceInspection.markup }} />}
            {!!breakPreviewBands.length && <g pointerEvents="none" aria-label={t('drawWs.ws.ariaSafeBreakPreview')}>
              {breakPreviewBands.map((band, idx) => <g key={`${band.view}-${idx}`} data-break-preview-view={band.view}>
                <rect x={band.x} y={band.y} width={band.width} height={band.height} fill="rgba(245, 158, 11, 0.16)" stroke="#d97706" strokeWidth="0.4" strokeDasharray="3 2" />
                {idx === 0 && <text x={band.x + band.width / 2} y={Math.max(6, band.y - 2)} textAnchor="middle" fontSize="3.2" fill="#b45309" fontFamily="Helvetica, Arial, sans-serif">{band.label}</text>}
              </g>)}
            </g>}
          </svg>}
          {busy && !views && <div className="dw-busy">{translateDrawingCanvasMessage(locale, 'Projecting views…')}</div>}
          {!busy && !views && (
            <div className="dw-busy flex flex-col items-center gap-3 text-center" data-drawing-empty-state="true">
              <div>{translateDrawingCanvasMessage(locale, error ?? 'Nothing to draw.')}</div>
              {!!emptyRecoveryTargets?.length && onSelectRecoveryTarget && (
                <div className="flex flex-col items-center gap-2" data-drawing-empty-recovery="true">
                  <span className="max-w-md text-[12.5px] text-muted-foreground">
                    {t('drawing.emptyRecoveryHint')}
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {emptyRecoveryTargets.map(target => (
                      <Button
                        key={target.tabId}
                        type="button"
                        size="sm"
                        variant="secondary"
                        data-drawing-recovery-target={target.tabId}
                        onClick={() => onSelectRecoveryTarget(target.tabId)}
                        className="border border-primary/60 text-[13px] font-medium text-[var(--studio-accent-text)]"
                      >
                        {t('drawing.emptyRecoverySwitchBtn', { title: target.title })}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        {!!lostOccurrences.length && <div className="card dw-hint warn" role="status" aria-label={t('drawWs.ws.ariaOccurrenceRefs')}>
          {lostOccurrences.map(loss => <span key={loss.id}>{occurrenceLossText(loss)}</span>)}
        </div>}
        {currentControlDeletion && <div className="card dw-hint warn" style={{ pointerEvents: 'auto' }} role="group" aria-label={t('drawWs.ws.ariaConfirmControlRemoval')}>
          <span>{t('drawWs.ws.confirmControlRemovalPrompt')}</span>
          <ul>{currentControlDeletion.loss.map((loss, index) => <li key={index}>{loss}</li>)}</ul>
          <Button variant="ghost" onClick={() => setControlDeletion(null)}>{t('drawWs.ws.cancelRemoval')}</Button>
          <Button variant="destructive" onClick={() => {
            setControlDeletion(null);
            if (currentControlDeletion.model === currentModel.current) currentControlDeletion.run();
          }}>{t('drawWs.ws.removeAnnotationAndControls')}</Button>
        </div>}
        <MemoSheetTabs whole={wholeSettings} current={current} onSelect={handleSelectSheetTab} onAdd={handleAddSheetTab} />
        {(currentReattachment?.candidate || currentRimChoice || bomError || hint || selected || selectedTarget || selectedFrame) &&
        <div className={'card dw-hint' + (bomError || message ? ' warn' : '')} role="status">
          {currentReattachment?.candidate
            ? <div className="dw-rim-choice" role="group" aria-label={t('drawWs.ws.ariaConfirmReattach')}>
              <span>{currentReattachment.candidate.label} · Ø{Number(currentReattachment.candidate.diameter.toFixed(6))} mm</span>
              <Button variant="ghost" onClick={cancelReattachment}>{t('drawWs.ws.cancel')}</Button>
              <Button variant="default" onClick={confirmReattachment}>{t('drawWs.ws.reattach')}</Button>
            </div>
            : currentRimChoice
            ? <div ref={rimChoices} className="dw-rim-choice" role="group" aria-label={t('drawWs.ws.ariaChooseRim')}>
              {currentRimChoice.rims.map(edge => <Button key={edge.name} variant="outline"
                onClick={() => startDiameter(currentRimChoice.view, edge)}>{rimLabel(edge)}</Button>)}
            </div>
            : <span>{bomError ?? hint}</span>}
          {tool === 'circle-separation' && <div className="dw-rim-choice" style={{ pointerEvents: 'auto' }} role="group" aria-label={t('drawWs.ws.ariaCircleGapMode')}>
            <Button variant={circleGapMode === 'min' ? 'default' : 'outline'} size="xs" aria-label={t('drawWs.ws.ariaCircleGapMin')} aria-pressed={circleGapMode === 'min'} onClick={() => setCircleGapMode('min')}>{t('drawWs.ws.gapMin')}</Button>
            <Button variant={circleGapMode === 'max' ? 'default' : 'outline'} size="xs" aria-label={t('drawWs.ws.ariaCircleGapMax')} aria-pressed={circleGapMode === 'max'} onClick={() => setCircleGapMode('max')}>{t('drawWs.ws.gapMax')}</Button>
          </div>}
          {tool === 'detail' && <div className="dw-rim-choice" style={{ pointerEvents: 'auto' }} role="group" aria-label={t('drawWs.ws.ariaDetailCropShape')}>
            <Button variant={detailShape === 'circle' ? 'default' : 'outline'} size="xs" aria-label={t('drawWs.ws.ariaDetailShapeCircle')} aria-pressed={detailShape === 'circle'} onClick={() => setDetailShape('circle')}>{t('drawWs.ws.shapeCircle')}</Button>
            <Button variant={detailShape === 'rect' ? 'default' : 'outline'} size="xs" aria-label={t('drawWs.ws.ariaDetailShapeRect')} aria-pressed={detailShape === 'rect'} onClick={() => setDetailShape('rect')}>{t('drawWs.ws.shapeRect')}</Button>
          </div>}
          {pending?.kind === 'center-mark-group' && <div className="dw-rim-choice" style={{ pointerEvents: 'auto' }} role="group" aria-label={t('drawWs.ws.ariaHoleRowActions')}>
            <Button variant="default" size="xs" aria-label={t('drawWs.ws.ariaCreateHoleRow')} disabled={pending.members.length < MIN_CENTER_MARK_GROUP_MEMBERS || busy} onClick={commitCenterMarkGroup}>{t('drawWs.ws.createRowCount', { count: pending.members.length })}</Button>
            <Button variant="ghost" size="xs" aria-label={t('drawWs.ws.ariaCancelHoleRow')} onClick={cancel}>{t('drawWs.ws.cancel')}</Button>
          </div>}
          {pending?.kind === 'hole-table' && <div className="dw-rim-choice" style={{ pointerEvents: 'auto' }} role="group" aria-label={t('drawWs.ws.ariaHoleTableActions')}>
            <Button variant="default" size="xs" aria-label={t('drawWs.ws.ariaCreateHoleTable')} disabled={pending.members.length < 1 || busy} onClick={commitHoleTable}>{t('drawWs.ws.createHoleTableCount', { count: pending.members.length })}</Button>
            <Button variant="ghost" size="xs" aria-label={t('drawWs.ws.ariaCancelHoleTable')} onClick={cancel}>{t('drawWs.ws.cancel')}</Button>
          </div>}
          {canDeleteSelection && <span><Kbd>Del</Kbd> {t('drawWs.ws.delRemove')}</span>}
        </div>}
      </div>

      <DrawingInspectorPanel
        activeTab={activeTab}
        onSelectTab={handleSelectInspectorTab}
        selection={inspectorSelection}
        issueCount={issues.length}
        activePanel={activeInspectorPanel}
        referenceInspectionMessage={referenceInspection?.message}
      />
    </div>
  );
}
