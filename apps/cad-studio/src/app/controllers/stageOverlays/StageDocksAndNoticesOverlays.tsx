import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { commands } from '@barocss/cad-model/app';
import { featureLabel } from '@barocss/cad-model/doc';
import { constructionPlaneIndices } from '@barocss/cad-model/engine';
import { buildExtrudeFromPlanarSkeletonLoop } from '../../../skeleton/skeletonPlanarLoop';
import { StudioNoticeStack } from '../../../ui/StudioNoticeStack';
import { ViewportNoticeSlot } from '../../../ui/ViewportNoticeSlot';
import { convertMeshBodyToEditableBrepDoc, isMeshFacetedBody } from '../../../ui/meshToBrepFlowModel';
import { PluginReadOnlyBanner } from '../../../ui/PluginReadOnlyBanner';
import { t as studioT, type StudioLocale } from '../../../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../../../i18n/fieldsRibbonI18n';
import {
  addPinReply,
  createSpatialReviewPin,
  deleteSpatialReviewPin,
  parseCollabRoomFromUrl,
  setPinStatus,
  type CollabAccessMode,
  type CollaboratorCameraState,
  type RoomCollaborator,
  type SpatialReviewPin,
} from '../../../collab/spatialReviewPins';
import {
  DEFAULT_TARGET_CLEARANCE_MM,
  evaluateReferenceClearance,
  listLockedGhostReferences,
  unpinGhostReference,
} from '../../../assembly/ghostReferenceWorkflow';
import { SkeletonFloatingDock } from '../../../ui/SkeletonFloatingDock';
import { SketchPlanePickerOverlay } from '../../../ui/SketchPlanePickerOverlay';
import { Button } from '@/components/ui/button';
import type { StudioSessionController } from '../useStudioSessionController';
import type { StageDocumentTabsController } from './useStageDocumentTabs';

const CollabRoomBar = lazy(() => import('../../../ui/CollabRoomBar').then(m => ({ default: m.CollabRoomBar })));
const DeleteDependentsDialog = lazy(() => import('../../../ui/DeleteDependentsDialog').then(m => ({ default: m.DeleteDependentsDialog })));
const DocumentTabStrip = lazy(() => import('../../../ui/DocumentTabStrip').then(m => ({ default: m.DocumentTabStrip })));
const GhostReferenceClearanceCard = lazy(() =>
  import('../../../ui/GhostReferenceClearanceCard').then(m => ({ default: m.GhostReferenceClearanceCard })),
);
const ModelessQuickDrawBar = lazy(() => import('../../../ui/ModelessQuickDrawBar').then(m => ({ default: m.ModelessQuickDrawBar })));
const TnpReviewPopover = lazy(() => import('../../../ui/TnpReviewPopover').then(m => ({ default: m.TnpReviewPopover })));

export interface StageDocksAndNoticesOverlaysProps {
  readonly c: StudioSessionController & { hudInInspector?: boolean };
  readonly studioLocale: StudioLocale;
  readonly onChangeStudioLocale: (next: StudioLocale) => void;
  readonly docTabs: StageDocumentTabsController;
  readonly onDependencyHover: (nodeIndex: number | null) => void;
  readonly onOpenPlugins?: () => void;
  readonly reviewPins: readonly SpatialReviewPin[];
  readonly onChangeReviewPins: (updater: (prev: SpatialReviewPin[]) => SpatialReviewPin[]) => void;
  readonly onJumpToPinCamera: (camera: CollaboratorCameraState) => void;
}

export function StageDocksAndNoticesOverlays({
  c,
  studioLocale,
  onChangeStudioLocale,
  docTabs,
  onDependencyHover,
  onOpenPlugins,
  reviewPins,
  onChangeReviewPins,
  onJumpToPinCamera,
}: StageDocksAndNoticesOverlaysProps) {
  const {
    doc, bodies, workerFailure, sceneInstanceBodies,
    drawing, sketch, selection, setSelection, setEditNode, setToast, commit,
    viewport, ortho, cameraEye, start, skel,
    modelExports, recovery, recoveryActions, toast, cascade, setCascade, deleteCascade,
    meshAsk, repairAsk, dxfAsk, stepAsk, stlAsk, active, workspace, requestSketchWorkspace,
  } = c;

  const [ghostTargetClearanceMm, setGhostTargetClearanceMm] = useState(DEFAULT_TARGET_CLEARANCE_MM);
  const lockedGhostReferences = useMemo(() => listLockedGhostReferences(doc), [doc]);
  const ghostReferenceClearance = useMemo(() => {
    if (lockedGhostReferences.length === 0) return null;
    const refBodies = lockedGhostReferences.flatMap(ref => sceneInstanceBodies.get(ref.id)?.bodies ?? []);
    return evaluateReferenceClearance(bodies, refBodies, ghostTargetClearanceMm);
  }, [bodies, ghostTargetClearanceMm, lockedGhostReferences, sceneInstanceBodies]);

  const [collabRoomId, setCollabRoomId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseCollabRoomFromUrl(window.location.search)?.roomId ?? null;
  });
  const [collabAccessMode, setCollabAccessMode] = useState<CollabAccessMode>(() => {
    if (typeof window === 'undefined') return 'edit';
    return parseCollabRoomFromUrl(window.location.search)?.access ?? 'edit';
  });
  const [collaborators, setCollaborators] = useState<RoomCollaborator[]>([]);
  const [followingActorId, setFollowingActorId] = useState<string | null>(null);

  const handleCreateOrJoinRoom = useCallback((rawInput?: string, access: CollabAccessMode = 'edit') => {
    const parsed = rawInput ? parseCollabRoomFromUrl(rawInput) : null;
    const nextRoomId = parsed?.roomId || rawInput?.trim() || `room-${Date.now().toString(36)}`;
    const nextAccess = parsed?.access ?? access;
    setCollabRoomId(nextRoomId);
    setCollabAccessMode(nextAccess);
    setCollaborators((prev) => {
      if (prev.length > 0) return prev;
      return [
        {
          actorId: 'local-user',
          displayName: 'You',
          color: '#38bdf8',
          cursor: [0, 0, 0],
          selectedIds: [],
          activeWorkspace: workspace,
          clock: 1,
          updatedAtMs: Date.now(),
          role: nextAccess === 'view' ? 'viewer' : 'owner',
          camera: Array.isArray(cameraEye) ? { eye: [cameraEye[0], cameraEye[1], cameraEye[2]], target: [0, 0, 0] } : null,
        },
      ];
    });
  }, [cameraEye, workspace]);

  const handleLeaveRoom = useCallback(() => {
    setCollabRoomId(null);
    setFollowingActorId(null);
    setCollaborators([]);
  }, []);

  const handleToggleFollowUser = useCallback((actorId: string) => {
    setFollowingActorId((cur) => (cur === actorId ? null : actorId));
  }, []);

  const handleDropReviewPin = useCallback((body: string) => {
    const firstFace = selection.faces[0];
    const firstEdge = selection.edges[0];
    const targetBodyIdx = firstFace?.body ?? firstEdge?.body ?? selection.bodies[0] ?? 0;
    const targetBody = bodies[targetBodyIdx];
    const bounds = targetBody?.mesh?.bounds;
    const centerPoint: readonly [number, number, number] = bounds
      ? [
          Number(((bounds.min[0] + bounds.max[0]) * 0.5).toFixed(2)),
          Number(((bounds.min[1] + bounds.max[1]) * 0.5).toFixed(2)),
          Number(bounds.max[2].toFixed(2)),
        ]
      : [0, 0, 0];
    const anchor = firstFace
      ? { kind: 'face' as const, bodyKey: targetBody?.key, faceIndex: firstFace.face, point: centerPoint }
      : firstEdge
        ? { kind: 'edge' as const, bodyKey: targetBody?.key, edgeIndex: firstEdge.edge, point: centerPoint }
        : { kind: 'point' as const, point: centerPoint };
    const liveCam = viewport.current?.getCamera();
    const savedCam: CollaboratorCameraState | null = liveCam
      ? {
          eye: [
            Number((liveCam.target[0] + liveCam.distance * Math.cos(liveCam.pitch) * Math.cos(liveCam.yaw)).toFixed(2)),
            Number((liveCam.target[1] + liveCam.distance * Math.cos(liveCam.pitch) * Math.sin(liveCam.yaw)).toFixed(2)),
            Number((liveCam.target[2] + liveCam.distance * Math.sin(liveCam.pitch)).toFixed(2)),
          ],
          target: [liveCam.target[0], liveCam.target[1], liveCam.target[2]],
          ortho: liveCam.ortho,
        }
      : Array.isArray(cameraEye)
        ? { eye: [cameraEye[0], cameraEye[1], cameraEye[2]], target: [0, 0, 0], ortho }
        : null;
    onChangeReviewPins((prev) => {
      const pin = createSpatialReviewPin(prev, {
        body,
        anchor,
        cameraView: savedCam,
        authorId: 'local-user',
        authorName: 'You',
      });
      return [pin, ...prev];
    });
  }, [bodies, cameraEye, onChangeReviewPins, ortho, selection.bodies, selection.edges, selection.faces, viewport]);

  const handleReplyReviewPin = useCallback((pinId: string, body: string) => {
    onChangeReviewPins((prev) => addPinReply(prev, pinId, { authorId: 'local-user', authorName: 'You', body }));
  }, [onChangeReviewPins]);

  const handleToggleReviewPinStatus = useCallback((pinId: string, nextStatus: 'open' | 'resolved') => {
    onChangeReviewPins((prev) => setPinStatus(prev, pinId, nextStatus, 'You'));
  }, [onChangeReviewPins]);

  const handleDeleteReviewPin = useCallback((pinId: string) => {
    onChangeReviewPins((prev) => deleteSpatialReviewPin(prev, pinId));
  }, [onChangeReviewPins]);

  return (
    <>
      {!sketch && (
        <Suspense fallback={null}>
          <DocumentTabStrip
            state={docTabs.documentTabs}
            locale={studioLocale}
            onSelectTab={docTabs.handleSelectDocumentTab}
            onAddTab={docTabs.handleAddDocumentTab}
            onRenameTab={docTabs.handleRenameDocumentTab}
            onDuplicateTab={docTabs.handleDuplicateDocumentTab}
            onReorderTab={docTabs.handleReorderDocumentTab}
            onDeleteTab={docTabs.handleDeleteDocumentTab}
            onCloseOtherTabs={docTabs.handleCloseOtherDocumentTabs}
            onChangeLocale={onChangeStudioLocale}
          />
        </Suspense>
      )}
      {!sketch && !drawing && lockedGhostReferences.length > 0 && ghostReferenceClearance && (
        <div className="pointer-events-auto fixed bottom-16 right-4 z-30">
          <Suspense fallback={null}>
            <GhostReferenceClearanceCard
              ghostReferences={lockedGhostReferences}
              clearance={ghostReferenceClearance}
              targetClearanceMm={ghostTargetClearanceMm}
              onTargetClearanceChange={setGhostTargetClearanceMm}
              onSketchOnReferencePlane={requestSketchWorkspace}
              onExportReplacementPartOnly={() => void modelExports.exportStepFile('auto', 'all')}
              onUnpinReference={id => {
                commit(unpinGhostReference(doc, id));
              }}
            />
          </Suspense>
        </div>
      )}
      {!sketch && !drawing && (
        <Suspense fallback={null}>
          <CollabRoomBar
            roomId={collabRoomId}
            accessMode={collabAccessMode}
            collaborators={collaborators}
            followingActorId={followingActorId}
            pins={reviewPins}
            canDropAtSelection={selection.faces.length > 0 || selection.edges.length > 0}
            onCreateOrJoinRoom={handleCreateOrJoinRoom}
            onLeaveRoom={handleLeaveRoom}
            onToggleFollowUser={handleToggleFollowUser}
            onDropPin={handleDropReviewPin}
            onReplyPin={handleReplyReviewPin}
            onTogglePinStatus={handleToggleReviewPinStatus}
            onDeletePin={handleDeleteReviewPin}
            onJumpToPinCamera={onJumpToPinCamera}
          />
        </Suspense>
      )}
      {skel.session && (
        <SkeletonFloatingDock
          editor={skel}
          onExtrudePlanarLoop={loop => {
            const built = buildExtrudeFromPlanarSkeletonLoop(doc, loop, 10);
            skel.cancel();
            c.commit(built.doc);
          }}
        />
      )}
      {c.pendingSketchPlanePick && !sketch && !active && !drawing && (
        <SketchPlanePickerOverlay
          open={c.pendingSketchPlanePick}
          onPickPlane={c.confirmSketchPlanePick}
          constructionPlanes={constructionPlaneIndices(doc.nodes)
            .filter(idx => !doc.nodes[idx]?.suppressed)
            .map(idx => ({
              nodeIndex: idx,
              label: formatTreeFeatureLabel(featureLabel(doc.nodes[idx], idx, doc.nodes), studioLocale),
            }))}
          onPickConstructionPlane={c.confirmSketchConstructionPlanePick}
          onCancel={c.cancelSketchPlanePick}
        />
      )}
      {c.tnpReview.open && c.tnpReview.items.length > 0 && (
        <Suspense fallback={null}>
          <TnpReviewPopover
            doc={doc}
            items={c.tnpReview.items}
            onHoverCandidate={c.tnpReview.hoverCandidate}
            onRebindCandidate={c.tnpReview.rebindCandidate}
            onAcceptAutoHealed={c.tnpReview.acceptAutoHealed}
            onRevertAutoHealed={c.tnpReview.revertAutoHealed}
            onAcceptAllAutoHealed={c.tnpReview.acceptAllAutoHealed}
            onAutoReattachAllNeedsReview={c.tnpReview.autoReattachAllNeedsReview}
            onOpenFeatureForRepick={nodeIndex => {
              c.tnpReview.dismiss();
              setEditNode(nodeIndex);
            }}
            onDismiss={c.tnpReview.dismiss}
          />
        </Suspense>
      )}
      {!c.tnpReview.open && c.tnpReview.items.length > 0 && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          data-tnp-reopen-pill="true"
          className="pointer-events-auto absolute top-[calc(var(--chrome-top,166px)+10px)] right-[118px] z-30 h-7 gap-1.5 border border-primary/60 bg-[var(--studio-surface)]/95 px-2.5 text-[12px] font-medium text-[var(--studio-accent-text)] shadow-lg backdrop-blur-md hover:bg-primary/20"
          onClick={c.tnpReview.reopen}
        >
          <span>TopoKey v2 ({c.tnpReview.items.length})</span>
        </Button>
      )}
      {c.quickDraw.session && sketch && (
        <Suspense fallback={null}>
          <ModelessQuickDrawBar
            faceLabel={c.quickDraw.session.faceLabel}
            activeTool={
              sketch.tool === 'rectangle' || sketch.tool === 'circle' || sketch.tool === 'polygon' || sketch.tool === 'arc' || sketch.tool === 'carc'
                ? sketch.tool
                : null
            }
            hasClosedProfile={c.quickDraw.hasClosedProfile}
            regionCount={c.quickDraw.regionCount}
            totalAreaMm2={c.quickDraw.totalAreaMm2}
            heightMm={c.quickDraw.session.heightMm}
            onChangeHeight={c.quickDraw.setHeight}
            onSelectTool={c.quickDraw.selectTool}
            onLookNormal={c.quickDraw.lookNormal}
            onPromoteToFullSketch={c.quickDraw.promoteToFullSketch}
            onExtrudeJoin={() => {
              c.quickDraw.commitSolid({
                kind: 'extrude',
                op: sketch.base ? 'join' : 'new',
                height: c.quickDraw.session!.heightMm,
              });
            }}
            onExtrudeCut={() => {
              c.quickDraw.commitSolid({
                kind: 'extrude',
                op: 'cut',
                height: c.quickDraw.session!.heightMm,
              });
            }}
            onRevolve={() => {
              c.quickDraw.commitSolid({
                kind: 'revolve',
                op: sketch.base ? 'join' : 'new',
                angleDeg: 90,
              });
            }}
            onLaunchFullExtrudeHandle={c.quickDraw.launchDragHandle}
            onCancel={c.quickDraw.cancel}
          />
        </Suspense>
      )}
      <ViewportNoticeSlot
        banner={<PluginReadOnlyBanner rebuildStore={c.rebuildStore} onOpenPlugins={onOpenPlugins} />}
      >
        <StudioNoticeStack
          doc={doc}
          recovery={recovery}
          sectionBarOpen={Boolean(c.section && !c.sketch && !c.drawing && !c.rendering)}
          notice={workerFailure || (!cascade && !meshAsk && !repairAsk && !dxfAsk && !stepAsk && !stlAsk) ? toast : null}
          restoreRecovery={recoveryActions.restore}
          discardRecovery={recoveryActions.discard}
          dismissNotice={workerFailure ? undefined : () => setToast(null)}
          onConvertMeshToCad={() => {
            const meshBodies = c.bodies.filter(b => isMeshFacetedBody(doc, b));
            if (meshBodies.length === 1) {
              const outcome = convertMeshBodyToEditableBrepDoc(doc, meshBodies[0]);
              if (!outcome.ok) {
                setToast({
                  title: studioT(studioLocale, 'meshFlow.sectionTitle'),
                  hint: studioT(studioLocale, outcome.failureReasonKey, outcome.failureVars),
                  detail: outcome.detail ?? '',
                });
                return;
              }
              if (commit(outcome.doc)) {
                setSelection({ faces: [], edges: [], bodies: [outcome.convertedBodyIndex] });
                setToast({
                  title: studioT(studioLocale, 'meshFlow.convertedTitle'),
                  hint: studioT(studioLocale, 'meshFlow.convertedHint', {
                    analytic: outcome.assessment.analyticFaces,
                    error: String(Math.round(outcome.assessment.maxFittingErrorMm * 1000) / 1000),
                  }),
                  detail: '',
                });
              }
              return;
            }
            const convertCmd = commands.find(cmd => cmd.id === 'convert-mesh-to-cad');
            if (convertCmd) start(convertCmd);
          }}
        >
          {cascade ? <Suspense fallback={null}><DeleteDependentsDialog request={cascade} doc={doc} onHoverNode={onDependencyHover} onCancel={() => setCascade(null)} onDelete={deleteCascade} /></Suspense> : null}
        </StudioNoticeStack>
      </ViewportNoticeSlot>
    </>
  );
}
