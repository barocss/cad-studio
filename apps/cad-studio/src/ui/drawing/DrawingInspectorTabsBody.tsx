import { resolveNoteLeader } from '@barocss/cad-model/drawing/noteTargets';
import type { DetailCropHit, SectionCutHit } from './sectionCutDrag';
import type { editDetailCrop } from './detailCropEdit';
import { withDatumTargetAreaDraft } from './datumTargetAreaDraft';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { EngineClient } from '../../engine/client';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import type { LinearExtensionJog } from '@barocss/cad-model/drawing';
import type { SheetAnnotationSelection } from '@barocss/cad-model/io/svg';
import { sheetName } from '@barocss/cad-model/drawing';
import { SheetsMenu } from './SheetSet';
import type { FeatureSafeBreakProposal, SheetViewId } from '@barocss/cad-model/drawing';
import type { DrawingDetail } from '@barocss/cad-model/drawing';
import { DetailsList } from './DetailsList';
import { Button } from '@/components/ui/button';
import { BreaksList } from './BreaksList';
import { BreakViewControl } from './BreakViewControl';
import { withTable } from './sheetShared';
import { ProductionSheetControls } from './ProductionSheetControls';
import { clampDimensionTextHeightMm } from './projectionSheetBridge';
import { VIEW_IDS, type CircleSeparationMode, type DetailShape, type DrawingEdgeCondition, type DimView, type DrawingNote, type DrawingDimension, type DrawingSettings, type DrawingViews, type ViewId, type XY } from '@barocss/cad-model/drawing';
import { SheetSettings } from './SheetSettings';
import { IssuesList } from './IssuesList';
import { TolerancingList } from './TolerancingList';
import { DimensionsList } from './DimensionsList';
import { DatumsEditor } from './DatumsEditor';
import { DatumTargetsEditor, type DatumTargetDraft } from './DatumTargetsEditor';
import { checkDatumTargetOptions, type DatumTargetPoint } from '@barocss/cad-model/drawing/datumTargets';
import { type DrawingDatumTarget } from '@barocss/cad-model/drawing';
import { FrameEditor } from './FrameEditor';
import { StandaloneFramesEditor } from './StandaloneFramesEditor';
import type { DrawingFrame } from '@barocss/cad-model/drawing';
import { ToleranceEditor } from './ToleranceEditor';
import { ToleranceStack } from './ToleranceStack';
import { NotesList } from './NotesList';
import { ExportActions } from './ExportActions';
import { AnnotationLists } from './AnnotationLists';
import { toleranceStackKey, type DimensionGroupDrag, type EdgeConditionDraft, type Hover, type Pending, type Tool } from './workspaceTypes';
import { useStudioT } from '../../i18n/StudioLocaleContext';
export interface DrawingInspectorTabsBodyProps {
  sourceDoc: StudioDoc;
  sourceCurrent: boolean;
  fileName: string;
  wholeSettings: DrawingSettings;
  sheetTotal: number;
  current: number;
  settings: DrawingSettings;
  sheetPipeline: { source: string; bodyScope: { owner: {}; doc: StudioDoc; ready: boolean; choices: import("@barocss/cad-model/drawing").DrawingBodySelector[]; }; scopeRead: { scope: import("@barocss/cad-model/drawing").DrawingScope; error: string | null; } | { scope: import("@barocss/cad-model/drawing").DrawingScope | null; error: string; }; scope: import("@barocss/cad-model/drawing").DrawingScope; scopeKey: string; scoped: { doc: StudioDoc; authored: StudioDoc; error: null; } | { doc: StudioDoc; authored: null; error: string; }; doc: StudioDoc; model: StudioDoc; currentModel: import("react").RefObject<StudioDoc>; bodies: readonly BodyResult[] | undefined; projected: { views: DrawingViews; side: string; model: StudioDoc; inputKey: string; engine: EngineClient; } | null; projectionCurrent: boolean; views: DrawingViews | null; cutsMade: import("@barocss/cad-model/drawing/section").SectionCut[] | null; sectionList: import("@barocss/cad-model/drawing").DrawingSection[]; sectionKey: string; error: string | null; empty: boolean; busy: boolean; title: string; cuts: import("@barocss/cad-model/drawing").SheetSection[]; sectionA: import("@barocss/cad-model/drawing").DrawingSection | undefined; cutA: import("@barocss/cad-model/drawing/section").SectionCut | undefined; layout: import("@barocss/cad-model/drawing").SheetLayout | null; elements: import("@barocss/cad-model/drawing/elementCallouts").PartElement[]; callout: ((edge: string, diameter?: number, f?: import("@barocss/cad-model/drawing").LengthFormat) => string | null) & { holeKind: (edge: string) => string | null; patternQuantity: (view: ViewId, edge: string, radius: number) => number | null | undefined; stalePatternSpacing: (dimension: DrawingDimension) => boolean; }; locationOwner: (edge: string) => string | null; calloutsFor: (projection?: DrawingViews) => { callout: ((edge: string, diameter?: number, f?: import("@barocss/cad-model/drawing").LengthFormat) => string | null) & { holeKind: (edge: string) => string | null; patternQuantity: (view: ViewId, edge: string, radius: number) => number | null | undefined; stalePatternSpacing: (dimension: DrawingDimension) => boolean; }; locationOwner: (edge: string) => string | null; }; fitMissOf: (edge: string, diameter: number) => string | null; followedChanged: string[]; threads: Map<string, import("@barocss/cad-model/app").FaceThread>; wantsBom: boolean; bom: import("@barocss/cad-model/doc/domainTypes").Bom | null; bomError: string | null; sourced: Map<string, import("@barocss/cad-model/drawing").TableContent | { error: string; }>; tableContentOf: (x: import("@barocss/cad-model/drawing").DrawingTable, context?: { resolved: readonly import("@barocss/cad-model/drawing").Resolved[]; settings: DrawingSettings; }) => import("@barocss/cad-model/drawing").TableContent | { error: string; }; hasSheet: boolean; hasFrame: boolean; kinds: Set<"key" | "spring" | "shaft" | "keyway" | "retaining-ring" | "pin" | "bearing" | "oring-gland" | "oring" | "cam" | "sprocket" | "pulley" | "belt" | "coupling" | "connector-opening" | "connector-body" | "gusset" | "end-cap" | "weld-bead">; hasBought: boolean; weldJoints: readonly import("@barocss/cad-model/frames/welds").WeldJoint[] | undefined; bodyFaces: Record<string, string[]> | undefined; bodyMassSources: Map<string, import("@barocss/cad-model/drawing/centerOfMass").DrawingBodyMassSource> | undefined; svgSectionTextClearance: boolean; sheet: import("@barocss/cad-model/drawing").Sheet | null; annotations: import("@barocss/cad-model/drawing/annotations3d").ModelAnnotations | null; };
  bodyScope: { owner: {}; doc: StudioDoc; ready: boolean; choices: import("@barocss/cad-model/drawing").DrawingBodySelector[]; };
  scopeRead: { scope: import("@barocss/cad-model/drawing").DrawingScope; error: string | null; } | { scope: import("@barocss/cad-model/drawing").DrawingScope | null; error: string; };
  scope: import("@barocss/cad-model/drawing").DrawingScope;
  scopeKey: string;
  doc: StudioDoc;
  views: DrawingViews | null;
  projectionCurrent: boolean;
  cutsMade: import("@barocss/cad-model/drawing/section").SectionCut[] | null;
  busy: boolean;
  title: string;
  cuts: import("@barocss/cad-model/drawing").SheetSection[];
  cutA: import("@barocss/cad-model/drawing/section").SectionCut | undefined;
  layout: import("@barocss/cad-model/drawing").SheetLayout | null;
  hasSheet: boolean;
  hasFrame: boolean;
  kinds: Set<"key" | "spring" | "shaft" | "keyway" | "retaining-ring" | "pin" | "bearing" | "oring-gland" | "oring" | "cam" | "sprocket" | "pulley" | "belt" | "coupling" | "connector-opening" | "connector-body" | "gusset" | "end-cap" | "weld-bead">;
  hasBought: boolean;
  sheet: import("@barocss/cad-model/drawing").Sheet | null;
  comBodyList: import("@barocss/cad-model/drawing/centerOfMass").DrawingBodyMassSource[];
  setComBodyChoice: import("react").Dispatch<import("react").SetStateAction<string>>;
  activeComBodyKey: string;
  recordedRevisions: readonly import("@barocss/cad-model/drawing").DrawingRevision[];
  setRevMarkerChoice: import("react").Dispatch<import("react").SetStateAction<string>>;
  breakPreview: FeatureSafeBreakProposal | null;
  setBreakPreview: import("react").Dispatch<import("react").SetStateAction<FeatureSafeBreakProposal | null>>;
  breakRevision: string;
  activeMarkerRevision: string;
  crop: { owner: {}; ready: boolean; annotated: Set<string>; apply(detail: NonNullable<DrawingSettings["details"]>[number], fields: Parameters<typeof editDetailCrop>[2], owner: object): string | null; };
  tool: Tool;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  ecDraft: EdgeConditionDraft;
  setEcDraft: import("react").Dispatch<import("react").SetStateAction<EdgeConditionDraft>>;
  setPending: import("react").Dispatch<import("react").SetStateAction<Pending | null>>;
  setHover: import("react").Dispatch<import("react").SetStateAction<Hover | null>>;
  selected: SheetAnnotationSelection | null;
  setSelected: import("react").Dispatch<import("react").SetStateAction<SheetAnnotationSelection | null>>;
  selectedTarget: string | null;
  setSelectedTarget: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  selectedFrame: string | null;
  setSelectedFrame: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setInspectedTarget: import("react").Dispatch<import("react").SetStateAction<DrawingDatumTarget | null>>;
  targetChoices: DrawingDatumTarget[];
  setTargetChoices: import("react").Dispatch<import("react").SetStateAction<DrawingDatumTarget[]>>;
  setReselectTarget: import("react").Dispatch<import("react").SetStateAction<DrawingDatumTarget | null>>;
  targetDraft: DatumTargetDraft;
  setTargetDraft: import("react").Dispatch<import("react").SetStateAction<DatumTargetDraft>>;
  setRadiusMove: import("react").Dispatch<import("react").SetStateAction<{ owner: object; dim: DrawingDimension; preview?: XY; } | null>>;
  setMessage: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setDrag: import("react").Dispatch<import("react").SetStateAction<DimensionGroupDrag | { id: string; place: XY; } | { ordinate: string; lineCoord: number; } | { baseline: string; lineCoord: number; } | { edgeCondition: string; place: XY; } | { target: string; original: DrawingDatumTarget; place: XY; } | { standaloneFrame: string; original: Extract<DrawingFrame, { view: DimView }>; place: XY; } | { note: string; at: XY; grab: XY; } | { revisionMarker: string; at: XY; grab: XY; } | { inspectionItem: string; offset: XY; startPointer: XY; initialOffset: XY; } | { detail: string; original: DrawingDetail; owner: object; initialAt: XY; initialPointer: XY; at: XY; grab: XY; } | { detailCrop: string; original: DrawingDetail; owner: object; mode: "move" | "resize"; initialCenter: XY; initialPointer: XY; center: XY; radius: number; placement: DetailCropHit["placement"]; } | { sectionCut: string; original: SectionCutHit["section"]; hit: SectionCutHit; at: number; } | { removed: string; at: XY; grab: XY; } | { sheetTable: string; box: readonly [number, number, number, number]; at: XY; grab: XY; } | { stdView: SheetViewId; startPointer: XY; delta: XY; freeMove?: boolean; } | { pan: XY; box: [number, number, number, number]; } | null>>;
  detailShape: DetailShape;
  setDetailShape: import("react").Dispatch<import("react").SetStateAction<DetailShape>>;
  noteDraft: string | null;
  setNoteDraft: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  noteAttach: { note: DrawingNote; owner: object; choices?: { view: ViewId; points: DatumTargetPoint[]; }; } | null;
  noteAttachReady: boolean;
  tolDraft: Record<string, string>;
  setTolDraft: import("react").Dispatch<import("react").SetStateAction<Record<string, string>>>;
  noteBox: import("react").RefObject<HTMLTextAreaElement | null>;
  svg: import("react").RefObject<SVGSVGElement | null>;
  lossByDimension: Map<string, string>;
  issues: import("@barocss/cad-model/drawing").DrawingIssue[];
  suggestions: import("@barocss/cad-model/drawing").ToleranceSuggestion[];
  allInspectionResolved: import("@barocss/cad-model/drawing/inspectionItems").ResolvedInspectionItem[];
  exportableSheet: import("@barocss/cad-model/drawing").Sheet | null;
  canExportPdf: boolean;
  dimensionCsvReady: boolean;
  dxfVersion: import("@barocss/cad").DxfVersion;
  pdfTextMode: import("@barocss/cad-model/drawing").PdfTextMode;
  projectionConfig: import("./projectionSheetBridge").ProjectionSheetExportConfig;
  projectionExportStats: string | null;
  exportConfirmation: { format: "SVG" | "PDF" | "DXF"; sheet: NonNullable<import("@barocss/cad-model/drawing").Sheet | null>; name: string; settings: DrawingSettings; version?: import("@barocss/cad").DxfVersion; messages: string[]; write: () => void; } | null;
  dxfCut: import("@barocss/cad-model/drawing").SheetSection;
  selDim: DrawingDimension | undefined;
  extensionReady: boolean;
  decimalsReady: boolean;
  arrowReady: boolean;
  crossingBreakCandidates: import("@barocss/cad-model/drawing/crossingBreak").CrossingBreakCandidate[];
  selNote: DrawingNote | undefined;
  currentRadiusMoveDimId: string | undefined;
  breakReady: boolean;
  canExportInspectionCsv: boolean;
  latestActionsRef: import("react").RefObject<{ cancel: () => void; openShortcutHelp: () => void; autoDimension: () => Promise<void>; fixEvery: () => void; selectSheet: (next: number) => void; commitWhole: (next: DrawingSettings) => boolean; wholeSettings: DrawingSettings; sheetTotal: number; onChange: (next: DrawingSettings) => boolean; onToast: (e: FriendlyError) => void; turnTo: (o: import("@barocss/cad-projection/views").Orientation) => Promise<void>; removeDetail: (id: string) => void; commitDims: (dimensions: DrawingDimension[]) => boolean; changeFrame: (next: DrawingSettings) => boolean; startNoteAttach: (note: DrawingNote) => void; selectAnnotationRow: (kind: SheetAnnotationSelection["kind"], id: string) => void; removeAnnotation: ({ kind, id }: SheetAnnotationSelection) => void; removeNoteLeader: (note: DrawingNote) => void; duplicateNote: (note: DrawingNote) => void; chooseNoteEndpoint: (view: ViewId, point: DatumTargetPoint) => void; changeDimensionDecimals: (id: string, value: number | undefined) => void; changeDimensionTemplate: (id: string, template: string | undefined) => void; editRadius: (id: string, action: "add" | "move" | "remove", origin?: XY) => boolean; radiusReady: boolean | undefined; selDim: DrawingDimension | undefined; radiusPlacement: import("@barocss/cad-model/drawing").ViewPlacement | undefined; extensionOwner: {}; changeArrow: (id: string, side: "a" | "b", placement: import("@barocss/cad-model/drawing").LinearArrowSide | "auto") => void; changeCrossingBreak: (id: string, overId: string | null, gap?: number) => void; changeExtensionJog: (id: string, jog: LinearExtensionJog | null) => void; changeExtension: (id: string, side: "a" | "b" | undefined) => void; previewExtension: (side: "a" | "b" | null) => void; startReattachment: (id: string) => void; startChamferReselect: (id: string) => void; startRadialThicknessReselect: (id: string) => void; startCylinderDiameterReselect: (id: string) => void; startCircleSeparationReselect: (id: string) => void; changeCircleSeparationMode: (id: string, mode: CircleSeparationMode) => void; toggleCenterMarkGroupLines: (id: string) => void; toggleCenterOfMassHidden: (id: string) => void; moveOrdinateBaseline: (groupId: string, delta: number) => void; toggleOrdinateAutoSpace: (groupId: string) => void; toggleOrdinateMemberJog: (groupId: string, memberId: string) => void; removeOrdinateMember: (groupId: string, memberId: string) => void; moveBaselineLine: (groupId: string, delta: number) => void; removeBaselineMember: (groupId: string, memberId: string) => void; nudgeHoleTable: (tableId: string, dx: number, dy: number) => void; renameHoleTableTag: (tableId: string, memberId: string, rawTag: string) => void; moveHoleTableRow: (tableId: string, memberId: string, delta: -1 | 1) => void; nudgeRevisionMarker: (id: string, dx: number, dy: number) => void; toggleRevisionMarkerHidden: (id: string) => void; addInspectionItemForDim: (dim: DrawingDimension) => void; recordInspectionBaseline: () => void; renumberInspectionItem: (id: string, raw: string) => void; updateEdgeCondition: (id: string, patch: Partial<Pick<DrawingEdgeCondition, "sign" | "direction" | "upperMm" | "lowerMm" | "allAround" | "place">>) => void; fixIssue: (issue: import("@barocss/cad-model/drawing").DrawingIssue) => void; acceptEvery: () => void; focusChecksTargetTab: (id: string) => void; settings: DrawingSettings; placementAt: (v: DimView) => import("@barocss/cad-model/drawing").ViewPlacement | undefined; targetDraft: DatumTargetDraft; pending: Pending | null; layout: import("@barocss/cad-model/drawing").SheetLayout | null; chooseTarget: (target: DrawingDatumTarget, moving?: boolean) => void; commitTargets: (datumTargets: DrawingDatumTarget[]) => boolean; placeFrame: (view: DimView, frame?: DrawingFrame) => void; removeFrame: (frame: DrawingFrame) => void; exportDimensionCsv: () => void; exportInspectionCsv: () => void; exportSvg: () => void; exportPdf: () => void; exportDxf: () => void; exportSectionDxf: () => void; setExportLoss: import("react").Dispatch<import("react").SetStateAction<{ format: "SVG" | "PDF" | "DXF"; sheet: NonNullable<import("@barocss/cad-model/drawing").Sheet | null>; name: string; settings: DrawingSettings; version?: import("@barocss/cad").DxfVersion; messages: string[]; write: () => void; } | null>>; setDxfVersion: import("react").Dispatch<import("react").SetStateAction<import("@barocss/cad").DxfVersion>>; setPdfTextMode: import("react").Dispatch<import("react").SetStateAction<import("@barocss/cad-model/drawing").PdfTextMode>>; setDxfSection: import("react").Dispatch<import("react").SetStateAction<string | null>>; setProjectionConfig: import("react").Dispatch<import("react").SetStateAction<import("./projectionSheetBridge").ProjectionSheetExportConfig>>; exportProjectionPdf: () => void; exportProjectionDxf: () => void; exportConfirmation: { format: "SVG" | "PDF" | "DXF"; sheet: NonNullable<import("@barocss/cad-model/drawing").Sheet | null>; name: string; settings: DrawingSettings; version?: import("@barocss/cad").DxfVersion; messages: string[]; write: () => void; } | null; }>;
  liveSectionList: import("@barocss/cad-model/drawing").DrawingSection[];
  liveSectionA: import("@barocss/cad-model/drawing").DrawingSection | undefined;
  sectionPresentation?: import("./sectionPresentation").SectionPresentationMap;
  onSectionPresentationChange?: (sectionId: string, next: import("./sectionPresentation").SectionPresentationEntry | undefined) => void;
  surfaceRoughnessCallouts?: readonly import("../../drawing/surfaceRoughnessCallout").SurfaceRoughnessCallout[];
  onSurfaceRoughnessCalloutsChange?: (next: readonly import("../../drawing/surfaceRoughnessCallout").SurfaceRoughnessCallout[]) => void;
  onSelectConfiguration?: (configName: string) => void;
  assemblyTabTarget?: { readonly tabId: string; readonly title: string };
  onSelectAssemblyTab?: (tabId: string) => void;
  activeTab: import("./inspectorTabState").DrawingInspectorTabId;
}
export function DrawingInspectorTabsBody(props: DrawingInspectorTabsBodyProps) {
  const t = useStudioT();
  const { sourceDoc, sourceCurrent, fileName, wholeSettings, sheetTotal, current, settings, sheetPipeline, bodyScope, scopeRead, scope, scopeKey, doc, views, projectionCurrent, cutsMade, busy, title, cuts, cutA, layout, hasSheet, hasFrame, kinds, hasBought, sheet, comBodyList, setComBodyChoice, activeComBodyKey, recordedRevisions, setRevMarkerChoice, breakPreview, setBreakPreview, breakRevision, activeMarkerRevision, crop, tool, setTool, ecDraft, setEcDraft, setPending, setHover, selected, setSelected, selectedTarget, setSelectedTarget, selectedFrame, setSelectedFrame, setInspectedTarget, targetChoices, setTargetChoices, setReselectTarget, targetDraft, setTargetDraft, setRadiusMove, setMessage, setDrag, detailShape, setDetailShape, noteDraft, setNoteDraft, noteAttach, noteAttachReady, tolDraft, setTolDraft, noteBox, svg, lossByDimension, issues, suggestions, allInspectionResolved, exportableSheet, canExportPdf, dimensionCsvReady, dxfVersion, pdfTextMode, projectionConfig, projectionExportStats, exportConfirmation, dxfCut, selDim, extensionReady, decimalsReady, arrowReady, crossingBreakCandidates, selNote, currentRadiusMoveDimId, breakReady, canExportInspectionCsv, latestActionsRef, liveSectionList, liveSectionA, sectionPresentation, onSectionPresentationChange, surfaceRoughnessCallouts, onSurfaceRoughnessCalloutsChange, onSelectConfiguration, assemblyTabTarget, onSelectAssemblyTab, activeTab } = props;
    const a = () => latestActionsRef.current;
    if (activeTab === 'sheet') {
      return <>
        <SheetSettings
          sheet={{ bodyScope, scopeRead, scope, bodies: sheetPipeline.bodies, bom: sheetPipeline.bom, views, layout, sectionA: liveSectionA, sectionList: liveSectionList, cutA, cutsMade, hasSheet, hasFrame, kinds, hasBought, doc, title, busy }}
          settings={settings} wholeSettings={wholeSettings} sourceDoc={sourceDoc} fileName={fileName}
          onChange={next => a().onChange(next)}
          onToast={toast => a().onToast(toast)}
          onScopeChanged={() => { setPending(null); setSelected(null); setSelectedTarget(null); setSelectedFrame(null); setTargetChoices([]); setReselectTarget(null); setHover(null); setDrag(null); }}
          turnTo={o => a().turnTo(o)}
          later={current > 0}
          dimensionTextHeightMm={projectionConfig.dimensionTextHeightMm}
          onDimensionTextHeightChange={heightMm => a().setProjectionConfig({
            ...projectionConfig,
            dimensionTextHeightMm: clampDimensionTextHeightMm(heightMm),
          })}
          sectionPresentation={sectionPresentation}
          onSectionPresentationChange={onSectionPresentationChange}
          surfaceRoughnessCallouts={surfaceRoughnessCallouts}
          onSurfaceRoughnessCalloutsChange={onSurfaceRoughnessCalloutsChange}
          onSelectConfiguration={onSelectConfiguration}
          assemblyTabTarget={assemblyTabTarget}
          onSelectAssemblyTab={onSelectAssemblyTab}
        />

        <SheetsMenu whole={wholeSettings} current={current} onChange={(next, then) => { if (a().commitWhole(next) && then !== undefined) a().selectSheet(then); }} />

        <DetailsList crop={crop} settings={settings} sheet={sheet} layout={layout} onChange={next => a().onChange(next)} onRemove={id => a().removeDetail(id)} detailShape={detailShape} setDetailShape={setDetailShape} />

        <BreaksList
          settings={settings}
          views={views}
          revision={breakRevision}
          ready={breakReady}
          preview={breakPreview}
          onPreviewChange={setBreakPreview}
          onChange={next => a().onChange(next)}
          onRefused={why => a().onToast({ title: t('drawWs.body.breakUnchanged'), hint: why, detail: '' })}
        />

        <ProductionSheetControls
          views={views}
          config={{
            ...projectionConfig,
            bom: {
              ...projectionConfig.bom,
              // Active sheet tables/balloons are the single source of truth so Ctrl+Z / Ctrl+Shift+Z immediately syncs the toggle (#1696).
              enabled: Boolean(settings.tables?.some(tbl => tbl.from === 'bom')),
              showBalloons: Boolean(settings.balloons),
            },
          }}
          onChange={next => a().setProjectionConfig(next)}
          onSyncStandardBom={(enabled, showBalloons) => {
            const withBomTable = withTable(settings, 'bom', enabled);
            const { balloons: _prevBalloons, ...rest } = withBomTable;
            void _prevBalloons;
            a().onChange(enabled && showBalloons ? { ...rest, balloons: true } : rest);
          }}
          onExportPdf={() => a().exportProjectionPdf()}
          onExportDxf={() => a().exportProjectionDxf()}
        />

        <BreakViewControl
          views={views}
          value={projectionConfig.breakView}
          onChange={breakView => a().setProjectionConfig({ ...projectionConfig, breakView })}
          onExportPdf={() => a().exportProjectionPdf()}
          onExportDxf={() => a().exportProjectionDxf()}
        />
      </>;
    }
    if (activeTab === 'inspect') {
      return <>
        <ToleranceEditor selDim={selDim} settings={settings} tolDraft={tolDraft} setTolDraft={setTolDraft} commitDims={dims => a().commitDims(dims)} setMessage={setMessage} />

        <FrameEditor key={selectedFrame ? `frame:${selectedFrame}` : selDim?.id ?? 'none'} dim={selectedFrame ? undefined : selDim?.id} frameId={selectedFrame ?? undefined} settings={settings} allFrames={wholeSettings.frames ?? []} onChange={next => a().changeFrame(next)} onRefused={setMessage} />

        <NotesList
          onAttach={note => a().startNoteAttach(note)}
          attachReady={noteAttachReady}
          attachmentStatus={note => { if (!note.leader?.target) return note.leader ? t('drawWs.body.freeLeader') : t('drawWs.body.paperNote'); if (!noteAttachReady || !views) return t('drawWs.body.needsConfirmNotReady'); const r = resolveNoteLeader(views, note, settings); return r.ok ? t('drawWs.body.connectedEndpoint') : t('drawWs.body.needsConfirmReason', { reason: r.reason }); }}
          settings={settings} selected={selNote?.id ?? null} selNote={selNote} noteDraft={noteDraft} setNoteDraft={setNoteDraft} noteBox={noteBox}
          onSelect={n => { a().cancel(); a().selectAnnotationRow('note', n.id); setNoteDraft(n.text); }}
          remove={id => a().removeAnnotation({ kind: 'note', id })}
          onRemoveLeader={id => a().removeNoteLeader(id)}
          onDuplicate={id => a().duplicateNote(id)}
          onChange={next => a().onChange(next)}
        />
        {noteAttach && <div role="group" aria-label={t('drawWs.body.ariaNoteEndpointSelect')}>
          <Button variant="ghost" onClick={() => a().cancel()}>{t('drawWs.body.cancelNoteEndpointSelect')}</Button>
          {noteAttach.choices?.points.map((point, i) => <Button key={i} variant="ghost" onClick={() => a().chooseNoteEndpoint(noteAttach.choices!.view, point)}>{point.edge} · {point.endpoint} · {point.near.join(', ')}</Button>)}
        </div>}

        <DimensionsList
          decimalsReady={decimalsReady}
          onDecimals={(id, d) => a().changeDimensionDecimals(id, d)}
          onTemplate={(id, tpl) => a().changeDimensionTemplate(id, tpl)}
          foreshortenMovingId={currentRadiusMoveDimId}
          onForeshorten={id => { a().editRadius(id, 'add'); }}
          onForeshortenMove={id => {
            const cur = a();
            if (cur.radiusReady && cur.selDim?.id === id && cur.radiusPlacement && !cur.radiusPlacement.hidden && !cur.radiusPlacement.breaks?.length) {
              cur.cancel(); setDrag(null); setTool('select'); setRadiusMove({ owner: cur.extensionOwner, dim: cur.selDim }); svg.current?.focus();
            }
          }}
          onForeshortenRemove={id => { setRadiusMove(null); a().editRadius(id, 'remove'); }}
          extensionReady={extensionReady} arrowReady={arrowReady}
          onArrow={(id, side, placement) => a().changeArrow(id, side, placement)}
          crossingBreakReady={arrowReady} crossingBreakCandidates={crossingBreakCandidates}
          onCrossingBreak={(id, action) => a().changeCrossingBreak(id, action)}
          extensionJogReady={arrowReady}
          onExtensionJog={(id, jog) => a().changeExtensionJog(id, jog)}
          onExtension={(id, side) => a().changeExtension(id, side)}
          onExtensionPreview={p => a().previewExtension(p)}
          sheet={sheet} views={views} layout={layout} scope={scope} settings={settings} occurrenceReasons={lossByDimension}
          onReattach={id => a().startReattachment(id)}
          onReselectChamfer={id => a().startChamferReselect(id)}
          onReselectRadialThickness={id => a().startRadialThicknessReselect(id)}
          onReselectCylinderDiameter={id => a().startCylinderDiameterReselect(id)}
          onReselectCircleSeparation={id => a().startCircleSeparationReselect(id)}
          onCircleSeparationMode={(id, mode) => a().changeCircleSeparationMode(id, mode)}
          selected={selDim?.id ?? null}
          onSelect={id => { a().selectAnnotationRow('dimension', id); setNoteDraft(null); }}
          remove={id => a().removeAnnotation({ kind: 'dimension', id })}
          autoDimension={() => a().autoDimension()}
        />

        <AnnotationLists
          settings={settings}
          wholeSettings={wholeSettings}
          sheet={sheet}
          tool={tool}
          busy={busy}
          current={current}
          selected={selected}
          selDim={selDim}
          comBodyList={comBodyList}
          activeComBodyKey={activeComBodyKey}
          setComBodyChoice={setComBodyChoice}
          recordedRevisions={recordedRevisions}
          activeMarkerRevision={activeMarkerRevision}
          setRevMarkerChoice={setRevMarkerChoice}
          allInspectionResolved={allInspectionResolved}
          ecDraft={ecDraft}
          setEcDraft={setEcDraft}
          onSelectAnnotation={(sel, sheetIdx) => {
            a().cancel();
            setTool('select');
            if (sheetIdx !== undefined) a().selectSheet(sheetIdx);
            setSelected(sel);
            setSelectedTarget(null);
            setSelectedFrame(null);
          }}
          onRemoveAnnotation={item => a().removeAnnotation(item)}
          onToggleCenterMarkGroupLines={id => a().toggleCenterMarkGroupLines(id)}
          onToggleCenterOfMassHidden={id => a().toggleCenterOfMassHidden(id)}
          onStartOrdinateMembers={(view, groupId) => { setTool('ordinate'); setPending({ kind: 'ordinate-members', view, groupId }); setMessage(null); }}
          onMoveOrdinateBaseline={(id, delta) => a().moveOrdinateBaseline(id, delta)}
          onToggleOrdinateAutoSpace={id => a().toggleOrdinateAutoSpace(id)}
          onToggleOrdinateMemberJog={(groupId, memberId) => a().toggleOrdinateMemberJog(groupId, memberId)}
          onRemoveOrdinateMember={(groupId, memberId) => a().removeOrdinateMember(groupId, memberId)}
          onStartBaselineMembers={(view, groupId) => { setTool('baseline'); setPending({ kind: 'baseline-members', view, groupId }); setMessage(null); }}
          onMoveBaselineLine={(id, delta) => a().moveBaselineLine(id, delta)}
          onRemoveBaselineMember={(groupId, memberId) => a().removeBaselineMember(groupId, memberId)}
          onNudgeHoleTable={(id, dx, dy) => a().nudgeHoleTable(id, dx, dy)}
          onRenameHoleTableTag={(tableId, memberId, tag) => a().renameHoleTableTag(tableId, memberId, tag)}
          onMoveHoleTableRow={(tableId, memberId, dir) => a().moveHoleTableRow(tableId, memberId, dir)}
          onNudgeRevisionMarker={(id, dx, dy) => a().nudgeRevisionMarker(id, dx, dy)}
          onToggleRevisionMarkerHidden={id => a().toggleRevisionMarkerHidden(id)}
          onCommitWhole={next => a().commitWhole(next)}
          onAddInspectionItemForDim={dim => a().addInspectionItemForDim(dim)}
          onRecordInspectionBaseline={() => a().recordInspectionBaseline()}
          onRenumberInspectionItem={(id, raw) => a().renumberInspectionItem(id, raw)}
          onUpdateEdgeCondition={(id, patch) => a().updateEdgeCondition(id, patch)}
        />
      </>;
    }
    if (activeTab === 'checks') {
      return <>
        <IssuesList
          sheetLabel={sheetTotal > 1 ? t('drawWs.body.sheetOfTotal', { name: sheetName(wholeSettings, current), total: sheetTotal }) : undefined}
          issues={issues} scope={scope} views={views}
          fixIssue={issue => a().fixIssue(issue)}
          fixEvery={() => a().fixEvery()}
          onSelectDimension={id => a().selectAnnotationRow('dimension', id)}
          onSelectTarget={id => {
            const cur = a();
            const target = cur.settings.datumTargets?.find(t => t.id === id);
            if (!target) return;
            cur.cancel(); setSelectedTarget(id); setSelected(null); setSelectedFrame(null); setDrag(null); setTool('select');
            cur.focusChecksTargetTab(id);
            const editor = document.querySelector<HTMLElement>('[data-drawing-section="datum-targets"], details[aria-label="Datum targets"]');
            if (editor) {
              if ('open' in editor) (editor as HTMLDetailsElement).open = true;
              editor.querySelector<HTMLButtonElement>(`button[data-target-id="${CSS.escape(id)}"]`)?.focus();
            }
          }}
        />

        <TolerancingList suggestions={suggestions} settings={settings} views={views} onChange={next => a().onChange(next)} acceptEvery={() => a().acceptEvery()} />

        <ToleranceStack key={toleranceStackKey(wholeSettings, current, scopeKey)}
          dimensions={sourceCurrent && projectionCurrent && !busy ? sheet?.dimensions ?? null : null} settings={settings} />

        <DatumsEditor
          settings={settings} allDatums={wholeSettings.datums ?? []}
          availableViews={(['front', 'top', 'right'] as const).filter(id => { const placement = a().placementAt(id); return !!placement && !placement.hidden; })}
          views={views} scale={layout?.scale ?? 1}
          onChange={next => a().onChange(next)} onRefused={setMessage}
        />

        <DatumTargetsEditor
          draft={targetDraft}
          onDraft={next => {
            const cur = a();
            if (next.kind !== cur.targetDraft.kind && (cur.pending?.kind === 'datum-line' || (cur.pending?.kind === 'datum-target' && !cur.pending.moving))) cur.cancel();
            else if (cur.pending?.kind === 'datum-target' && !cur.pending.moving && cur.pending.target.kind === 'area') {
              const target = withDatumTargetAreaDraft(cur.pending.target, next);
              const why = checkDatumTargetOptions({ datumTargets: [target] })[0];
              if (why) setMessage(why.message);
              else { setPending({ ...cur.pending, target }); setMessage(t('drawWs.body.clickTargetSymbol')); }
            }
            setTargetDraft(next);
          }}
          settings={settings} allTargets={wholeSettings.datumTargets} views={busy ? null : views}
          hiddenViews={VIEW_IDS.filter(id => !!layout?.views[id].hidden)}
          selected={selectedTarget} choices={targetChoices} onInspect={setInspectedTarget}
          onChoose={target => { a().chooseTarget(target); svg.current?.focus(); }}
          onSelect={id => { setSelectedTarget(id); setSelected(null); setSelectedFrame(null); setTool('select'); a().cancel(); a().focusChecksTargetTab(id); }}
          onAdd={() => { setTool('datum-target'); a().cancel(); }}
          onMove={target => {
            const cur = a();
            cur.cancel();
            if (cur.layout?.views[target.view].hidden) { setMessage(t('drawWs.body.showViewBeforeMove')); return; }
            setTool('datum-target'); cur.chooseTarget(target, true);
          }}
          onReselect={target => {
            const cur = a();
            cur.cancel();
            if (cur.layout?.views[target.view].hidden) { setMessage(t('drawWs.body.showViewBeforeReselect')); return; }
            setTool('datum-target'); setReselectTarget(target); setSelected(null); setSelectedTarget(target.id); cur.focusChecksTargetTab(target.id);
            setMessage(t('drawWs.body.reselectTargetHint', { view: target.view }));
          }}
          onCommit={targets => a().commitTargets(targets)} onRefused={setMessage}
        />

        <StandaloneFramesEditor
          settings={settings} ready={!busy && !!views && !!layout} selected={selectedFrame}
          availableViews={([...VIEW_IDS, ...(sheet?.sections ?? []).map(x => `section:${x.id}` as DimView), ...(sheet?.details ?? []).map(x => `detail:${x.id}` as DimView)]).filter(id => { const placement = a().placementAt(id); return !!placement && !placement.hidden; })}
          onSelect={id => { a().cancel(); setSelected(null); setSelectedTarget(null); setSelectedFrame(id); setDrag(null); setTool('select'); }}
          onAdd={view => a().placeFrame(view)}
          onMove={frame => { if (frame.dim === undefined) a().placeFrame(frame.view, frame); }}
          onRemove={id => a().removeFrame(id)}
        />
      </>;
    }
    return <>
      <ExportActions
        canExportDimensionCsv={!!dimensionCsvReady}
        exportDimensionCsv={() => a().exportDimensionCsv()}
        canExportInspectionCsv={canExportInspectionCsv}
        exportInspectionCsv={() => a().exportInspectionCsv()}
        sheets={sheetTotal} sheet={exportableSheet} canExportPdf={canExportPdf} layout={layout} views={views} cuts={cuts} settings={settings}
        dxfVersion={dxfVersion}
        setDxfVersion={version => { a().setExportLoss(null); a().setDxfVersion(version); }}
        pdfTextMode={pdfTextMode} setPdfTextMode={mode => a().setPdfTextMode(mode)}
        dxfCut={dxfCut} setDxfSection={id => a().setDxfSection(id)}
        exportSvg={() => a().exportSvg()}
        exportPdf={() => a().exportPdf()}
        exportDxf={() => a().exportDxf()}
        exportSectionDxf={() => a().exportSectionDxf()}
        projectionExport={{
          config: projectionConfig,
          onChange: next => a().setProjectionConfig(next),
          stats: projectionExportStats,
          exportPdf: () => a().exportProjectionPdf(),
          exportDxf: () => a().exportProjectionDxf(),
        }}
        confirmation={exportConfirmation && {
          format: exportConfirmation.format,
          messages: exportConfirmation.messages,
          onCancel: () => a().setExportLoss(null),
          onConfirm: () => { const cur = a(); cur.setExportLoss(null); cur.exportConfirmation?.write(); },
        }}
      />
    </>;
}
