import { useCallback, useEffect, useRef, useState } from 'react';
import { RobotWorkspacePanel } from './RobotWorkspacePanel';
import { convexHullPositions } from './robotConvexHull';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { BASE, type Mate } from '@barocss/cad-model/assembly';
import { motionOf } from '@barocss/cad-model/robot';
import { sweepLinks } from '@barocss/cad-model/robot';
import { sweepTimed, type TimedSweep } from '@barocss/cad-model/robot/ccd';
import { collectRobotPartMeshes, type EngineClient } from '../engine/client';
import { localizeMotionRefusalMessage } from '../ui/JointsPanel';
import { JointsPanelLive } from '../ui/JointsPanelLive';
import { draftPath, independentMotionPose, pathLimits, refuseMotionSweep, timedMotion, type LoopMotionContext } from '../state/motion';
import { gearLinesAt, poseKinematics, solveInteractiveJointPose, type useJoints } from '../state/useJoints';
import { closureOfDoc, loopCloserOf } from '@barocss/cad-model/robot/loop';
import type { RobotExportController } from './useRobotExports';
import { applyJointLimitToDoc, clampJointPoseToSettings, type JointSettingsWithActuator } from '../assembly/jointLimitEditor';
import {
  applyLinkPhysicalOverrideToDoc,
  removeRobotFrameFromDoc,
  upsertRobotFrameInDoc,
} from '../assembly/robotPanelModel';
import { buildServoBracketInstance } from '../robotics/servoCatalog';
import { useSolvedAssemblyStateForDoc } from '../assembly/useSolvedAssemblyState';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { applyJointPoseToDoc, instancePoses, mergeAbsoluteJointPose, readCommittedJointPose, subtractCommittedJointPose } from '../viewport/instancePose';
import { canonicalInterferencePairKey, clampJointValueAtContact, evaluateLiveAssemblyInterference, type InterferenceBox3D } from '../assembly/liveJointInterference';
import { useStoreValue } from '../state/valueStore';

import type { RecordVideoOptions } from '../viewport/useRenderPlayback';
import {
  buildUserJointMetricValues,
  evaluatePlaybackMetrics,
  type PlaybackMetricBinding,
  type PlaybackMetricSourceCatalog,
} from '../viewport/playbackMetricOverlay';

export interface RobotInspectorMetricOverlays {
  bindings: readonly PlaybackMetricBinding[];
  onChange(next: PlaybackMetricBinding[]): void;
  sources: PlaybackMetricSourceCatalog;
  parameters?: Record<string, number>;
  measurements?: Record<string, number>;
}

export interface RobotInspectorChanges {
  canChangeDocument(): boolean;
  pushUndo(): void;
  setDoc(next: StudioDoc): boolean;
  setDirty(dirty: boolean): void;
  clearRedo?(): void;
}

export interface RobotInspectorProps {
  controller: RobotExportController;
  motion: ReturnType<typeof useJoints>;
  loopMotionContext?: LoopMotionContext;
  chosenMotion: { duration?: number; problem?: string };
  video: { busy: boolean; record(seconds: number, draw: (time: number) => void, name: string, options?: RecordVideoOptions): Promise<void> };
  changes: RobotInspectorChanges;
  engine?: EngineClient;
  metricOverlays?: RobotInspectorMetricOverlays;
  comOverlay?: { enabled: boolean; onToggle(): void };
  onEditMate?: (id: string, patch: Partial<Mate>) => string | null;
  contactStop?: { enabled: boolean; toggle(): void };
  onHighlightInterference?: (boxes: readonly InterferenceBox3D[] | null) => void;
  onImportRobotFile?: (file: File) => void | Promise<boolean | void>;
}

/** Existing joints/motion inspector, using the assembly's robot export controller. */
export function RobotInspector({ controller, motion: joints, loopMotionContext, chosenMotion, video, changes, engine, metricOverlays, comOverlay, onEditMate, contactStop, onHighlightInterference, onImportRobotFile }: RobotInspectorProps) {
  const pathCheckReq = useRef(0);
  const { model: { doc, bodies, instanceBodies }, fileName, onNotice: setToast, jointTree, robotReady, linkInertias, jointMasses,
    collisionMode, setCollisionMode,
    reportMotionError, exportUrdfFile, exportMjcfFile, exportSdfFile, exportUsdFile } = controller;
  const { poseStore, jointInputStore, readJointInputs, setJointValues, recordPoseUndo, jointPlaying, setJointPlaying, pathCheck, setPathCheck,
    jointWaypoints, setJointWaypoints, workspace, setWorkspace, motionTime, motion, motionPlaying, setMotionPlaying,
    motionLoop, setMotionLoop, motionSpeed, setMotionSpeed, includeMotionTimeScaleOverlay, setIncludeMotionTimeScaleOverlay, playMotion, scrubMotion, stopMotion, motionChoice,
    setMotionChoice, freezeMotion, showMotionAt, motionContact, contactShown } = joints;
  const { busy: videoBusy, record: recordVideo } = video;
  const { canChangeDocument, pushUndo, setDoc, setDirty, clearRedo } = changes;
  const solvedAssemblyState = useSolvedAssemblyStateForDoc(doc);
  const [localContactStop, setLocalContactStop] = useState(false);
  const [contactStoppedPart, setContactStoppedPart] = useState<string | null>(null);
  const contactStopEnabled = contactStop ? contactStop.enabled : localContactStop;
  const toggleContactStop = useCallback(() => {
    setContactStoppedPart(null);
    if (contactStop) contactStop.toggle();
    else setLocalContactStop(prev => !prev);
  }, [contactStop]);
  const livePose = useStoreValue(poseStore);
  const evaluateInterferenceAt = useCallback((poseValues: Record<string, number>) => {
    if (!jointTree || !robotReady) return { clashCount: 0, pairs: [], totalOverlapVolumeMm3: 0 };
    const fk = poseKinematics(jointTree, poseValues);
    const placed = (doc.instances ?? []).map(i => ({
      id: i.id,
      bodies: instanceBodies.get(i.id)?.bodies ?? [],
      grounded: i.grounded,
    }));
    const transforms = instancePoses(bodies, placed, fk, 0, jointTree.base);
    const parts = [
      ...(bodies.length ? [{ id: BASE, name: 'Base', bodies, transform: null }] : []),
      ...(doc.instances ?? []).map(i => ({
        id: i.id,
        name: i.name,
        bodies: instanceBodies.get(i.id)?.bodies ?? [],
        transform: transforms.get(i.id) ?? null,
      })),
    ];
    // Exclude directly mated articulated joint parent-child pairs (whose hubs/bearings intentionally overlap
    // in AABB space while having 0 B-Rep collision under the ≤ 0.05 mm press-fit policy, #1783)
    // and properly meshed gear-coupled part pairs (#1881).
    let ignoredPairs: Set<string> | undefined;
    for (const j of jointTree.joints) {
      if (j.parent && j.child && j.parent !== j.child) {
        if (!ignoredPairs) ignoredPairs = new Set<string>();
        ignoredPairs.add(canonicalInterferencePairKey(j.parent, j.child));
      }
    }
    for (const loop of jointTree.loops) {
      const [partA, partB] = loop.parts;
      if (partA && partB && partA !== partB) {
        if (!ignoredPairs) ignoredPairs = new Set<string>();
        ignoredPairs.add(canonicalInterferencePairKey(partA, partB));
      }
    }
    if (jointTree.couplings.length > 0) {
      const jointChildByKey = new Map(jointTree.joints.map(j => [j.key, j.child]));
      for (const g of gearLinesAt(jointTree, fk)) {
        if (!g.held) continue;
        const partA = jointChildByKey.get(g.leader);
        const partB = jointChildByKey.get(g.follower);
        if (partA && partB && partA !== partB) {
          if (!ignoredPairs) ignoredPairs = new Set<string>();
          ignoredPairs.add(canonicalInterferencePairKey(partA, partB));
        }
      }
    }
    return evaluateLiveAssemblyInterference(parts, 0.05, ignoredPairs);
  }, [jointTree, robotReady, doc.instances, instanceBodies, bodies]);
  const liveClash = evaluateInterferenceAt(livePose);
  useEffect(() => {
    if (!onHighlightInterference) return;
    if (liveClash.pairs.length > 0 && Object.values(livePose).some(v => Math.abs(v) > 1e-6)) {
      onHighlightInterference(liveClash.pairs.map(p => p.overlapBounds));
    } else {
      onHighlightInterference(null);
    }
  }, [liveClash.clashCount, livePose, onHighlightInterference]);
  if (!jointTree) return null;
  const applyJointSettings = (key: string, settings: JointSettingsWithActuator | null): boolean => {
    if (!canChangeDocument()) return false;
    const joint = jointTree.joints.find(j => j.key === key);
    if (!joint) return false;
    stopMotion();
    setJointPlaying(null);
    const nextDoc = applyJointLimitToDoc(doc, key, settings);
    pushUndo();
    if (!setDoc(nextDoc)) return false;
    setDirty(true);
    setJointValues(prev => {
      const current = prev[key];
      if (current === undefined || !Number.isFinite(current)) return prev;
      const clamped = clampJointPoseToSettings(joint.type, current, settings);
      return clamped === current ? prev : { ...prev, [key]: clamped };
    });
    return true;
  };
  const locale = loadStudioLocale();
  const committedPose = readCommittedJointPose(doc);
  return <JointsPanelLive poseStore={poseStore} tree={jointTree} masses={jointMasses} instances={doc.instances ?? []} doc={doc}
        solverDof={solvedAssemblyState?.dof}
        comOverlayEnabled={comOverlay?.enabled}
        onToggleComOverlay={comOverlay?.onToggle}
        onEditMate={onEditMate}
        liveInterference={{
          clashCount: liveClash.clashCount,
          totalOverlapVolumeMm3: liveClash.totalOverlapVolumeMm3,
          contactStopEnabled,
          onToggleContactStop: toggleContactStop,
          contactStoppedPart,
        }}
        onValue={(k, absVal) => {
          stopMotion();
          setJointPlaying(null);
          const rawDelta = absVal - (committedPose[k] ?? 0);
          if (contactStopEnabled) {
            const prevPose = poseStore.get();
            const prevVal = prevPose[k] ?? 0;
            const clamped = clampJointValueAtContact(prevVal, rawDelta, cand => {
              const res = evaluateInterferenceAt({ ...prevPose, [k]: cand });
              return res.clashCount > 0;
            });
            if (clamped.stopped) {
              const hitAtTarget = evaluateInterferenceAt({ ...prevPose, [k]: rawDelta });
              const firstPair = hitAtTarget.pairs[0];
              setContactStoppedPart(firstPair ? `${firstPair.nameA} ↔ ${firstPair.nameB}` : 'part');
            } else {
              setContactStoppedPart(null);
            }
            setJointValues(x => ({ ...x, [k]: clamped.value }));
            return;
          }
          setContactStoppedPart(null);
          setJointValues(x => ({ ...x, [k]: rawDelta }));
        }}
        onRecordPoseUndo={recordPoseUndo}
        onApplyPose={absPose => {
          const before = { ...poseStore.get() };
          stopMotion();
          setJointPlaying(null);
          setJointValues(subtractCommittedJointPose(absPose, committedPose));
          recordPoseUndo(before);
          // Clear any stale document redo branch once IK commits a new pose (#1719).
          clearRedo?.();
        }}
        onCheckIkCollision={absPose => {
          const delta = subtractCommittedJointPose(absPose, committedPose);
          const result = evaluateInterferenceAt(delta);
          return { clashCount: result.clashCount, totalOverlapVolumeMm3: result.totalOverlapVolumeMm3 };
        }}
        onCommitJointPose={(k, absVal) => {
          stopMotion();
          setJointPlaying(null);
          const prevDelta = poseStore.get();
          let nextAbsolute = { ...mergeAbsoluteJointPose(committedPose, prevDelta), [k]: absVal };
          // Closed kinematic loops (e.g. 4-bar linkage) must solve dependent follower joint angles
          // via `closeLoops` before baking placements so pin joints never detach on Apply (#1881).
          if (jointTree.loops.length > 0 && loopMotionContext) {
            let closer: ReturnType<typeof loopCloserOf> | null = null;
            let planarClosure: ReturnType<typeof closureOfDoc> | null = null;
            try {
              closer = loopCloserOf(loopMotionContext.doc, jointTree);
            } catch {
              closer = null;
            }
            if (jointTree.loops.length === 1) {
              try {
                planarClosure = closureOfDoc(loopMotionContext.doc, jointTree, jointTree.loops[0]!);
              } catch {
                planarClosure = null;
              }
            }
            if (closer) {
              const targetDelta = subtractCommittedJointPose(nextAbsolute, committedPose);
              const solved = solveInteractiveJointPose(jointTree, prevDelta, targetDelta, closer, planarClosure);
              if (!solved.ok) {
                reportMotionError(solved.error);
                return;
              }
              nextAbsolute = mergeAbsoluteJointPose(committedPose, solved.pose);
            }
          }
          if (!canChangeDocument()) {
            setJointValues(subtractCommittedJointPose(nextAbsolute, committedPose));
            return;
          }
          const nextDoc = applyJointPoseToDoc(doc, jointTree, nextAbsolute, bodies.length > 0);
          if (!nextDoc) {
            setJointValues(subtractCommittedJointPose(nextAbsolute, committedPose));
            return;
          }
          pushUndo();
          if (!setDoc(nextDoc)) return;
          setDirty(true);
          setJointValues({});
        }}
        onHome={() => {
          const before = { ...poseStore.get() };
          stopMotion();
          setJointPlaying(null);
          if (Object.keys(committedPose).length > 0) {
            if (canChangeDocument()) {
              const nextDoc = applyJointPoseToDoc(doc, jointTree, {}, bodies.length > 0);
              if (nextDoc) {
                pushUndo();
                if (setDoc(nextDoc)) {
                  setDirty(true);
                  setJointValues({});
                  return;
                }
              }
            }
            setJointValues(subtractCommittedJointPose({}, committedPose));
            recordPoseUndo(before);
            return;
          }
          setJointValues({});
          recordPoseUndo(before);
        }} playing={jointPlaying} onPlay={k => { stopMotion(); setJointPlaying(k); }} links={linkInertias}
        motionState={{ time: motionTime, inputs: jointInputStore, context: loopMotionContext, motion, waypoints: jointWaypoints, playing: motionPlaying, loop: motionLoop, speed: motionSpeed,
          contact: contactShown && motionContact
            ? studioT(locale, 'robot.motion.contact', {
                a: jointTree.links.find(x => x.id === motionContact.links[0])?.name ?? motionContact.links[0],
                b: jointTree.links.find(x => x.id === motionContact.links[1])?.name ?? motionContact.links[1],
                toi: motionContact.toi.toFixed(2),
              })
            : null,
          chosenDuration: chosenMotion.duration, chosenProblem: chosenMotion.problem,
          controls: { onPlay: playMotion, onPause: () => setMotionPlaying(false), onTime: scrubMotion, onLoop: setMotionLoop, onSpeed: setMotionSpeed,
            includeTimeScaleOverlay: includeMotionTimeScaleOverlay,
            onIncludeTimeScaleOverlay: setIncludeMotionTimeScaleOverlay,
            metricBindings: metricOverlays?.bindings,
            onMetricBindingsChange: metricOverlays?.onChange,
            metricSources: metricOverlays?.sources,
            onExportVideo: () => {
              const m = freezeMotion();
              if (!m) return;
              setMotionPlaying(false);
              const bindings = metricOverlays?.bindings ?? [];
              const evaluateMetrics = bindings.some(b => b.enabled)
                ? () => evaluatePlaybackMetrics(bindings, {
                    parameters: metricOverlays?.parameters,
                    jointValues: buildUserJointMetricValues(jointTree, poseStore.get()),
                    measurements: metricOverlays?.measurements,
                  })
                : undefined;
              void recordVideo(
                m.duration,
                t => showMotionAt(m, t),
                `${fileName}-${motionChoice ?? 'motion'}.webm`,
                {
                  timeScale: motionSpeed,
                  includeTimeScaleOverlay: includeMotionTimeScaleOverlay,
                  evaluateMetrics,
                },
              );
            }, exporting: videoBusy,
            saved: (doc.robot?.motions ?? []).map(m => m.name), choice: motionChoice, onChoose: setMotionChoice,
            // (The draft kept in the document: replacing one of the same name; an undo step, the file dirty.)
            onSave: name => {
              const loc = loadStudioLocale();
              const linkNameOf = (id: string) =>
                id === BASE
                  ? studioT(loc, 'jointsPanel.basePart')
                  : (jointTree.links.find(l => l.id === id)?.name ?? doc.instances?.find(i => i.id === id)?.name ?? id);
              let path; try {
                const draft = draftPath(jointTree, jointWaypoints, readJointInputs());
                if (jointTree.loops.length) timedMotion(draft, loopMotionContext);
                path = motionOf(jointTree, draft);
              } catch (e) {
                const raw = e instanceof Error ? e.message : String(e);
                setToast({
                  title: studioT(loc, 'robot.motion.saveFailed'),
                  hint: localizeMotionRefusalMessage(raw, jointTree, linkNameOf, (k, v) => studioT(loc, k as Parameters<typeof studioT>[1], v as never)),
                  detail: '',
                });
                return;
              }
              if (!canChangeDocument()) return;
              const robot = { ...(doc.robot ?? { version: 1 as const }) };
              robot.motions = [...(robot.motions ?? []).filter(m => m.name !== name), { name, path }];
              pushUndo(); if (!setDoc({ ...doc, robot })) return; setDirty(true); setMotionChoice(name);
            } } }}
        onExportUrdf={exportUrdfFile}
        waypoints={jointWaypoints.length} onAddWaypoint={() => {
          const v = independentMotionPose(jointTree, readJointInputs());
          try {
            if (jointTree.loops.length) timedMotion(draftPath(jointTree, jointWaypoints, v), loopMotionContext);
            setJointWaypoints(w => [...w, { ...v }]);
          } catch (error) { reportMotionError(error); }
        }} onClearWaypoints={() => { setJointWaypoints([]); setPathCheck(null); }}
        workspacePanel={<RobotWorkspacePanel tree={jointTree} instances={doc.instances ?? []} readBodies={p => p === BASE ? bodies : instanceBodies.get(p)?.bodies}
          ready={robotReady} workspace={workspace} onChange={setWorkspace} fileName={fileName} onNotice={setToast} engine={engine}
          onApplyServoToJoint={(jointKey, settings) => applyJointSettings(jointKey, settings)}
          onInsertBracketDraft={draft => {
            if (!canChangeDocument()) return false;
            const inst = buildServoBracketInstance(doc, draft);
            pushUndo();
            if (!setDoc({ ...doc, instances: [...(doc.instances ?? []), inst] })) return false;
            setDirty(true);
            const activeLocale = loadStudioLocale();
            setToast({
              title: studioT(activeLocale, 'servoCatalog.insertedSolidTitle'),
              hint: studioT(activeLocale, 'servoCatalog.insertedSolidHint', {
                partName: draft.partName,
                width: draft.widthMm,
                depth: draft.depthMm,
                height: draft.heightMm,
              }),
              detail: '',
            });
            return true;
          }} />}
        path={pathCheck} ready={robotReady}
        onCheckPath={() => {
          const activeLocale = loadStudioLocale();
          const linkNameOf = (id: string) =>
            id === BASE
              ? studioT(activeLocale, 'jointsPanel.basePart')
              : (jointTree.links.find(l => l.id === id)?.name ?? doc.instances?.find(i => i.id === id)?.name ?? id);
          try { refuseMotionSweep(jointTree); }
          catch (error) {
            const raw = error instanceof Error ? error.message : String(error);
            setToast({
              title: studioT(activeLocale, 'robot.path.refusedTitle'),
              hint: localizeMotionRefusalMessage(raw, jointTree, linkNameOf, (k, v) => studioT(activeLocale, k as Parameters<typeof studioT>[1], v as never)),
              detail: '',
            });
            return;
          }
          const { limits, assumed } = pathLimits(jointTree);
          const path = {
            waypoints: [
              {},
              ...jointWaypoints.map(w => independentMotionPose(jointTree, w)),
              independentMotionPose(jointTree, poseStore.get()),
            ],
            profile: 'trapezoid' as const,
            limits,
          };
          const formatSweep = (r: TimedSweep) => {
            const loc = loadStudioLocale();
            const name = (l: string) => jointTree.links.find(x => x.id === l)?.name ?? l, total = r.segments.reduce((t, g) => t + g.duration, 0), n = r.segments.length;
            const note = assumed.length ? studioT(loc, 'robot.path.assumedVelocity', { joints: assumed.join(', ') }) : '';
            if (r.exhausted) {
              const seg = n > 1 ? studioT(loc, 'robot.path.segment', { idx: r.exhausted.segment + 1, total: n }) : '';
              const clearance = r.minClearance ? `${r.minClearance.mm.toFixed(2)} mm` : studioT(loc, 'robot.path.noneMet');
              setPathCheck({
                contact: false,
                uncertified: true,
                text: studioT(loc, 'robot.path.uncertified', {
                  t: r.exhausted.t.toFixed(3),
                  seg,
                  clearance,
                  samples: r.samples,
                  note,
                }),
              });
              return;
            }
            if (r.toi !== undefined) {
              const seg = n > 1 ? studioT(loc, 'robot.path.segment', { idx: r.segment! + 1, total: n }) : '';
              setPathCheck({
                contact: true,
                text: studioT(loc, 'robot.path.contact', {
                  a: name(r.links![0]),
                  b: name(r.links![1]),
                  pct: (total > 0 ? (r.toi / total) * 100 : 0).toFixed(1),
                  toi: r.toi.toFixed(3),
                  seg,
                  samples: r.samples,
                  note,
                }),
              });
              return;
            }
            const seg = n > 1 ? studioT(loc, 'robot.path.segments', { total: n }) : '';
            const clearance = r.minClearance
              ? studioT(loc, 'robot.path.leastClearance', {
                  mm: r.minClearance.mm.toFixed(2),
                  t: r.minClearance.t.toFixed(3),
                  a: name(r.minClearance.links[0]),
                  b: name(r.minClearance.links[1]),
                })
              : '';
            setPathCheck({
              contact: false,
              text: studioT(loc, 'robot.path.clear', {
                total: total.toFixed(3),
                seg,
                samples: r.samples,
                note,
                clearance,
              }),
            });
          };
          if (engine) {
            const reqId = ++pathCheckReq.current;
            const partMeshes = collectRobotPartMeshes(jointTree, p => p === BASE ? bodies : instanceBodies.get(p)?.bodies);
            void engine.robotSweep({ tree: jointTree, partMeshes, path }).then(reply => {
              if (pathCheckReq.current !== reqId) return;
              if ('error' in reply) {
                if (reply.error !== 'stopped') setToast({ title: studioT(loadStudioLocale(), 'robot.path.refusedTitle'), hint: reply.error, detail: '' });
                return;
              }
              formatSweep(reply.sweep);
            });
            return;
          }
          // Fallback when no worker engine is passed (e.g. isolated component unit tests).
          const links = sweepLinks(jointTree, p => p === BASE ? bodies : instanceBodies.get(p)?.bodies, convexHullPositions);
          formatSweep(sweepTimed(jointTree, links, path));
        }}
        onExportMjcf={exportMjcfFile}
        onImportRobotFile={onImportRobotFile}
        onExportSdf={exportSdfFile}
        onExportUsd={exportUsdFile}
        collisionMode={collisionMode}
        onChangeCollisionMode={setCollisionMode}
        onEditLimit={applyJointSettings}
        onUpsertFrame={(frameName, settings) => {
          if (!canChangeDocument()) return false;
          const nextDoc = upsertRobotFrameInDoc(doc, frameName, settings);
          pushUndo();
          if (!setDoc(nextDoc)) return false;
          setDirty(true);
          return true;
        }}
        onRemoveFrame={frameName => {
          if (!canChangeDocument()) return false;
          const nextDoc = removeRobotFrameFromDoc(doc, frameName);
          pushUndo();
          if (!setDoc(nextDoc)) return false;
          setDirty(true);
          return true;
        }}
        onOverrideLinkInertia={(instanceId, override) => {
          if (!canChangeDocument()) return false;
          const nextDoc = applyLinkPhysicalOverrideToDoc(doc, instanceId, override);
          pushUndo();
          if (!setDoc(nextDoc)) return false;
          setDirty(true);
          return true;
        }}
        onBase={b => { if (!canChangeDocument()) return; const robot = { ...(doc.robot ?? { version: 1 as const }) }; if (b === BASE) delete robot.base; else robot.base = b; pushUndo(); if (!setDoc({ ...doc, robot })) return; setDirty(true); }} />;
}
