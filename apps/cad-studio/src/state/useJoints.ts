import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createValueStore, useStoreValue, type ValueStore } from './valueStore';
import { forwardKinematics, gearPairAt, sliderRange } from '@barocss/cad-model/robot';
import { closeLoop, closeLoops, closureOfDoc, loopCloserOf, loopJointsOf, type Closure, type LoopCloser } from '@barocss/cad-model/robot/loop';
import type { Joint, JointTree } from '@barocss/cad-model/robot';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { readCommittedJointPose } from '../viewport/instancePose';
import type { WorkspaceMap } from '@barocss/cad-model/robot';
import { timedPathOf, type Motion as SavedMotion } from '@barocss/cad-model/robot';
import { refusal } from '@barocss/cad-model/engine';
import { applyMotionFrame, draftPath, timedMotion, type LoopMotionContext, type Motion } from './motion';
import { advanceSimulationTime, sanitizePlaybackTimeScale } from '../viewport/playbackTimeScale';

/**
 * The robot's joints as the studio shows them (R1c (3a), moved out of App as it was): the joint-slider pose (RM2, a
 * preview only — the instances shown moved by forward kinematics, nothing saved), the joint played, the path checked, the
 * waypoints recorded (RM9a) and the workspace map shown (RM9b), with the pose's forward kinematics.
 *
 * R1c (3b): the pose lives in `poseStore`, outside React state. A joint played sets it in each frame, and only the
 * viewport (SceneViewport) and the Joints card's readout (JointsPanelLive) subscribe. The App reads it as it is when it
 * renders, and subscribes only while `subscribed` (a CPU section or the clearance check follows the pose there).
 */
function safeLoopCloserOf(doc: LoopMotionContext['doc'], tree: JointTree): LoopCloser | null {
  if (!tree.loops.length) return null;
  try {
    return loopCloserOf(doc, tree);
  } catch {
    return null;
  }
}

function safePlanarClosureOf(doc: StudioDoc | undefined, tree: JointTree): Closure | null {
  if (!doc || tree.loops.length !== 1) return null;
  try {
    return closureOfDoc(doc, tree, tree.loops[0]!);
  } catch {
    return null;
  }
}

export interface ClosedLoopJointRoles {
  readonly drivers: ReadonlySet<string>;
  /** Maps each passive loop-closure joint key to its primary driver joint key. */
  readonly dependents: ReadonlyMap<string, string>;
}

/**
 * Classifies closed-loop joints into independent driver(s) vs dependent loop-closure joint(s) (#2020).
 * Uses Jacobian-rank `loopCloserOf(doc, tree)` when `doc` is available, with a deterministic
 * topological fallback (base-mounted free loop joints first) for isolated tree-only renders.
 */
export function resolveClosedLoopJointRoles(
  tree: JointTree | null | undefined,
  doc?: StudioDoc,
): ClosedLoopJointRoles {
  if (!tree || tree.loops.length === 0) {
    return { drivers: new Set(), dependents: new Map() };
  }
  if (doc) {
    const closer = safeLoopCloserOf(doc, tree);
    if (closer && closer.drivers.length > 0) {
      const drivers = new Set(closer.drivers);
      const primaryDriver = closer.drivers[0]!;
      const dependents = new Map<string, string>();
      for (const key of closer.free) {
        if (!drivers.has(key)) {
          dependents.set(key, primaryDriver);
        }
      }
      return { drivers, dependents };
    }
  }
  const { free } = loopJointsOf(tree);
  if (free.length === 0) {
    return { drivers: new Set(), dependents: new Map() };
  }
  const movable = tree.joints.filter(j => j.type !== 'fixed' && !j.mimic);
  const allRevolute = movable.length > 0 && movable.every(j => j.type !== 'prismatic');
  let planarParallel = allRevolute;
  if (planarParallel && movable.length > 1) {
    const a0 = movable[0]!.axis;
    const len0 = Math.hypot(a0[0] ?? 0, a0[1] ?? 0, a0[2] ?? 0) || 1;
    for (let i = 1; i < movable.length; i++) {
      const ai = movable[i]!.axis;
      const leni = Math.hypot(ai[0] ?? 0, ai[1] ?? 0, ai[2] ?? 0) || 1;
      const dot = ((a0[0] ?? 0) * (ai[0] ?? 0) + (a0[1] ?? 0) * (ai[1] ?? 0) + (a0[2] ?? 0) * (ai[2] ?? 0)) / (len0 * leni);
      if (Math.abs(dot) < 0.999) {
        planarParallel = false;
        break;
      }
    }
  }
  const estFreedom = Math.max(1, free.length - (planarParallel ? 2 : 3) * tree.loops.length);
  const byKey = new Map(tree.joints.map(j => [j.key, j]));
  const sortedCandidates = [...free].sort((ka, kb) => {
    const baseA = byKey.get(ka)?.parent === tree.base ? 0 : 1;
    const baseB = byKey.get(kb)?.parent === tree.base ? 0 : 1;
    return baseA - baseB;
  });
  const chosen = sortedCandidates.slice(0, estFreedom);
  const drivers = new Set(chosen);
  const primaryDriver = chosen[0]!;
  const dependents = new Map<string, string>();
  for (const key of free) {
    if (!drivers.has(key)) dependents.set(key, primaryDriver);
  }
  return { drivers, dependents };
}

/**
 * Solves interactive joint slider updates on closed kinematic loops (e.g., 4-bar linkage)
 * via exact branch-preserving planar pin closure (`closeLoop`) when applicable, falling back to
 * `@barocss/cad-model/robot`'s `closeLoops` continuation solver so follower links articulate
 * smoothly on the assembled branch without detaching (#1499, #2020).
 */
export function solveInteractiveJointPose(
  tree: JointTree,
  prevPose: Readonly<Record<string, number>>,
  nextInputs: Readonly<Record<string, number>>,
  loopCloser?: LoopCloser | null,
  planarClosure?: Closure | null,
  doc?: StudioDoc,
): { readonly ok: true; readonly pose: Record<string, number>; readonly inputs: Record<string, number> } | { readonly ok: false; readonly error: unknown } {
  const effectiveCloser = loopCloser !== undefined ? loopCloser : (doc ? safeLoopCloserOf(doc, tree) : null);
  const effectivePlanar = planarClosure !== undefined ? planarClosure : (doc ? safePlanarClosureOf(doc, tree) : null);
  if (!tree.loops.length || !effectiveCloser) {
    return { ok: true, pose: { ...nextInputs }, inputs: { ...nextInputs } };
  }
  const hasNonZero = Object.values(nextInputs).some(v => Math.abs(v) > 1e-12);
  if (!hasNonZero) {
    return { ok: true, pose: {}, inputs: {} };
  }
  const freeSet = new Set(effectiveCloser.free);
  const canonicalDriverSet = new Set(effectiveCloser.drivers);
  const changedCanonicalDrivers: string[] = [];
  const changedOtherLoopKeys: string[] = [];
  for (const key of effectiveCloser.free) {
    const nextVal = nextInputs[key] ?? 0;
    const prevVal = prevPose[key] ?? 0;
    if (Math.abs(nextVal - prevVal) > 1e-12) {
      if (canonicalDriverSet.has(key)) changedCanonicalDrivers.push(key);
      else changedOtherLoopKeys.push(key);
    }
  }
  const freedom = Math.max(0, effectiveCloser.freedom);
  const driverKeys: string[] = [];
  for (const key of [...changedCanonicalDrivers, ...changedOtherLoopKeys]) {
    if (driverKeys.length < freedom) driverKeys.push(key);
  }
  for (const key of effectiveCloser.drivers) {
    if (driverKeys.length >= freedom) break;
    if (!driverKeys.includes(key)) driverKeys.push(key);
  }
  if (driverKeys.length === 0) {
    // Only non-loop joints changed; preserve existing closed-loop angles.
    const merged: Record<string, number> = { ...prevPose };
    for (const [k, v] of Object.entries(nextInputs)) {
      if (!freeSet.has(k)) merged[k] = v;
    }
    return { ok: true, pose: merged, inputs: { ...nextInputs } };
  }
  const drivers: Record<string, number> = {};
  for (const key of driverKeys) {
    drivers[key] = nextInputs[key] ?? prevPose[key] ?? 0;
  }
  if (effectivePlanar && driverKeys.length === 1) {
    const driverKey = driverKeys[0]!;
    try {
      const closedPlanar = closeLoop(tree, effectivePlanar, driverKey, drivers[driverKey]!, prevPose);
      const mergedPose: Record<string, number> = { ...nextInputs, ...closedPlanar.q };
      const cleanInputs: Record<string, number> = {};
      for (const [k, v] of Object.entries(nextInputs)) {
        if (!freeSet.has(k) || k in drivers) cleanInputs[k] = v;
      }
      return { ok: true, pose: mergedPose, inputs: cleanInputs };
    } catch (planarErr) {
      const code = (planarErr as { readonly code?: string } | undefined)?.code;
      if (code === 'NO_CLOSURE' || code === 'BRANCH_FLIP') {
        return { ok: false, error: planarErr };
      }
      // Fall through to general spatial continuation solver for non-planar/decomposed cases.
    }
  }
  try {
    const closed = closeLoops(tree, effectiveCloser, drivers, prevPose);
    const mergedPose: Record<string, number> = { ...nextInputs, ...closed.q };
    const cleanInputs: Record<string, number> = {};
    for (const [k, v] of Object.entries(nextInputs)) {
      if (!freeSet.has(k) || k in drivers) cleanInputs[k] = v;
    }
    return { ok: true, pose: mergedPose, inputs: cleanInputs };
  } catch (error) {
    return { ok: false, error };
  }
}

function posesEqual(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > 1e-6) return false;
  }
  return true;
}

/**
 * Computes a single-joint playback delta value relative to `committedValue`, strictly clamping
 * the resulting absolute pose within `[min, max]` (including one-sided or symmetric joint limits)
 * so revolute/prismatic playback never overshoots its configured range (#1909).
 */
export function computeJointPlaybackDeltaValue(
  joint: Pick<Joint, 'type' | 'limit'>,
  elapsedMs: number,
  committedValue = 0,
  periodMs = 4000,
): number {
  const r = sliderRange(joint as Joint);
  const min = joint.limit?.lower !== undefined ? Math.max(r.min, joint.limit.lower) : r.min;
  const max = joint.limit?.upper !== undefined ? Math.min(r.max, joint.limit.upper) : r.max;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const mid = (lo + hi) / 2;
  const amp = (hi - lo) / 2;
  const safePeriod = Number.isFinite(periodMs) && periodMs > 0 ? periodMs : 4000;
  const safeElapsed = Number.isFinite(elapsedMs) ? elapsedMs : 0;
  const rawAbs = mid + amp * Math.sin((2 * Math.PI * safeElapsed) / safePeriod);
  const clampedAbs = Math.min(hi, Math.max(lo, rawAbs));
  const base = Number.isFinite(committedValue) ? committedValue : 0;
  return clampedAbs - base;
}

export function useJoints(jointTree: JointTree | null, subscribed: boolean, savedMotions?: readonly SavedMotion[], loopContext?: LoopMotionContext, onMotionError?: (error: unknown) => void, docIdentity?: object) {
  const poseStore = useMemo(() => createValueStore<Record<string, number>>({}), []);
  // Displayed passives belong to FK, never to a later saved waypoint's driver inputs.
  const jointInputStore = useMemo(() => createValueStore<Record<string, number>>({}), []);
  const jointValues = useStoreValue(poseStore, subscribed);
  const loopCloser = useMemo(
    () => (jointTree && jointTree.loops.length > 0 && loopContext ? safeLoopCloserOf(loopContext.doc, jointTree) : null),
    [jointTree, loopContext],
  );
  const planarClosure = useMemo(
    () => (jointTree && jointTree.loops.length === 1 && loopContext ? safePlanarClosureOf(loopContext.doc, jointTree) : null),
    [jointTree, loopContext],
  );
  const setJointValues = useCallback<ValueStore<Record<string, number>>['set']>(next => {
    const prevPose = poseStore.get();
    const prevInputs = jointInputStore.get();
    const candidate = typeof next === 'function' ? next(prevPose) : next;
    if (jointTree && jointTree.loops.length > 0 && loopCloser) {
      const solved = solveInteractiveJointPose(jointTree, prevPose, candidate, loopCloser, planarClosure);
      if (solved.ok) {
        jointInputStore.set(solved.inputs);
        poseStore.set(solved.pose);
      } else {
        onMotionError?.(solved.error);
      }
      return;
    }
    jointInputStore.set(typeof next === 'function' ? next(prevInputs) : next);
    poseStore.set(jointInputStore.get());
  }, [jointInputStore, poseStore, jointTree, loopCloser, planarClosure, onMotionError]);
  const [jointPlaying, setJointPlaying] = useState<string | null>(null);
  const [poseUndo, setPoseUndo] = useState<Record<string, number>[]>([]);
  const [poseRedo, setPoseRedo] = useState<Record<string, number>[]>([]);
  const poseUndoRef = useRef<Record<string, number>[]>([]);
  const poseRedoRef = useRef<Record<string, number>[]>([]);
  const committedPoseRef = useRef<string>('');
  // Clear local joint-pose undo/redo whenever the document or joint tree changes so Ctrl+Z
  // always matches the most recent user action (#1624). Also clear any stale uncommitted preview
  // delta when Undo/Redo changes the committed `doc.robot.pose` (#2011).
  useEffect(() => {
    poseUndoRef.current = [];
    poseRedoRef.current = [];
    setPoseUndo([]);
    setPoseRedo([]);
    const nextCommittedKey = JSON.stringify(readCommittedJointPose(docIdentity as StudioDoc | undefined));
    if (committedPoseRef.current !== '' && committedPoseRef.current !== nextCommittedKey) {
      jointInputStore.set({});
      poseStore.set({});
    }
    committedPoseRef.current = nextCommittedKey;
  }, [docIdentity, jointTree, jointInputStore, poseStore]);
  const recordPoseUndo = useCallback((beforePose: Record<string, number>) => {
    const currentPose = poseStore.get();
    if (posesEqual(beforePose, currentPose)) return;
    const nextUndo = [...poseUndoRef.current.slice(-49), { ...beforePose }];
    poseUndoRef.current = nextUndo;
    poseRedoRef.current = [];
    setPoseUndo(nextUndo);
    setPoseRedo([]);
  }, [poseStore]);
  const undoPose = useCallback(() => {
    const prev = poseUndoRef.current.at(-1);
    if (!prev) return;
    const currentPose = { ...poseStore.get() };
    const nextUndo = poseUndoRef.current.slice(0, -1);
    const nextRedo = [...poseRedoRef.current.slice(-49), currentPose];
    poseUndoRef.current = nextUndo;
    poseRedoRef.current = nextRedo;
    setPoseUndo(nextUndo);
    setPoseRedo(nextRedo);
    setJointPlaying(null);
    setJointValues(prev);
  }, [poseStore, setJointValues]);
  const redoPose = useCallback(() => {
    const next = poseRedoRef.current.at(-1);
    if (!next) return;
    const currentPose = { ...poseStore.get() };
    const nextRedo = poseRedoRef.current.slice(0, -1);
    const nextUndo = [...poseUndoRef.current.slice(-49), currentPose];
    poseUndoRef.current = nextUndo;
    poseRedoRef.current = nextRedo;
    setPoseUndo(nextUndo);
    setPoseRedo(nextRedo);
    setJointPlaying(null);
    setJointValues(next);
  }, [poseStore, setJointValues]);
  const poseHistory = useMemo(() => ({
    availability: { undo: poseUndo.length > 0, redo: poseRedo.length > 0 },
    undo: undoPose,
    redo: redoPose,
  }), [poseUndo.length, poseRedo.length, undoPose, redoPose]);
  const [pathCheck, setPathCheck] = useState<{ text: string; contact: boolean; uncertified?: boolean } | null>(null);
  // (RM9a: the waypoints recorded for Check path, a preview like the pose; nothing saved.)
  const [jointWaypoints, setJointWaypoints] = useState<Record<string, number>[]>([]);
  // (RM9b: the workspace map shown, a preview; nothing saved.)
  const [workspace, setWorkspace] = useState<WorkspaceMap | null>(null);
  // (A path checked is for the pose it was checked to: moving a joint clears it — the store says when, a frame or not.)
  useEffect(() => setPathCheck(null), [jointTree]);
  useEffect(() => poseStore.subscribe(() => setPathCheck(null)), [poseStore]);
  useEffect(() => { setJointWaypoints([]); setWorkspace(null); }, [jointTree]);
  const jointFk = useMemo(() => jointTree && Object.values(jointValues).some(v => v !== 0) ? forwardKinematics(jointTree, jointValues) : null, [jointTree, jointValues]);
  // (Joints gone from the tree lose their values; a joint played swings through its range, a period of 4 s.)
  useEffect(() => { const keys = new Set(jointTree?.joints.map(j => j.key) ?? []); setJointValues(v => Object.keys(v).every(k => keys.has(k)) ? v : Object.fromEntries(Object.entries(v).filter(([k]) => keys.has(k)))); if (jointPlaying && !keys.has(jointPlaying)) setJointPlaying(null); }, [jointTree]);
  useEffect(() => {
    const j = jointPlaying ? jointTree?.joints.find(x => x.key === jointPlaying) : undefined;
    if (!j) return;
    if (jointTree?.loops.length) {
      setJointPlaying(null); onMotionError?.(refusal('LOOP_OPEN', 'single-joint preview does not close a loop; choose a supported motion instead')); return;
    }
    const committedDoc = (loopContext?.doc ?? docIdentity) as StudioDoc | undefined;
    const committedBase = readCommittedJointPose(committedDoc)[j.key] ?? 0;
    const t0 = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const nextDelta = computeJointPlaybackDeltaValue(j, now - t0, committedBase, 4000);
      setJointValues(v => ({ ...v, [j.key]: nextDelta }));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [jointPlaying, jointTree, loopContext, docIdentity, onMotionError]);
  // (RS2: the motion played — the draft path, home through the waypoints to the pose shown, frozen as Play starts or the
  // scrubber moves — its time in a store of its own, so a frame renders the Joints card's live part and the viewport,
  // never the App. A slider moved, Home, or the waypoints changed stop it; nothing is saved.)
  const motionTime = useMemo(() => createValueStore(0), []);
  const frameStores = useMemo(() => ({ inputs: jointInputStore, pose: poseStore, time: motionTime }), [jointInputStore, poseStore, motionTime]);
  const [motion, setMotion] = useState<Motion | null>(null);
  const [motionPlaying, setMotionPlaying] = useState(false), [motionLoop, setMotionLoop] = useState(false), [motionSpeed, setMotionSpeedRaw] = useState(1);
  const [includeMotionTimeScaleOverlay, setIncludeMotionTimeScaleOverlay] = useState(true);
  const setMotionSpeed = useCallback((next: number) => setMotionSpeedRaw(sanitizePlaybackTimeScale(next)), []);
  // (Which motion plays: the draft (null), or one the document saves by name — RobotSettings.motions, in degrees and mm,
  // timed as a radians path by the core's timedPathOf.)
  const [motionChoice, setMotionChoice] = useState<string | null>(null);
  const savedChoice = motionChoice === null ? undefined : savedMotions?.find(m => m.name === motionChoice);
  // (Its first contact — the time of impact and the two links, swept by the App, which has the bodies — and whether the
  // time shown is past it: set as t crosses it, so the App renders at the crossing, not in each frame.)
  const [motionContact, setMotionContact] = useState<{ toi: number; links: [string, string] } | null>(null);
  const [contactShown, setContactShown] = useState(false);
  useEffect(() => {
    const c = motionContact; let shown = false; setContactShown(false);
    if (!c) return;
    const check = () => { const v = motionTime.get() >= c.toi; if (v !== shown) { shown = v; setContactShown(v); } };
    check(); return motionTime.subscribe(check);
  }, [motionContact, motionTime]);
  const stopMotion = useCallback(() => { setMotionPlaying(false); setMotion(null); setMotionContact(null); motionTime.set(0); }, [motionTime]);
  useEffect(stopMotion, [jointTree, jointWaypoints, motionChoice, savedChoice, loopContext, stopMotion]);
  // (A saved motion gone from the document: back to the draft.)
  useEffect(() => { if (motionChoice !== null && !savedChoice) setMotionChoice(null); }, [motionChoice, savedChoice]);
  /** The motion to play: the one frozen, or the draft path frozen now (null when it can't be timed). */
  const frozenMotion = useCallback((): Motion | null => {
    if (motion) return motion;
    if (!jointTree) return null;
    try {
      const m = timedMotion(savedChoice ? timedPathOf(jointTree, savedChoice.path) : draftPath(jointTree, jointWaypoints, jointInputStore.get()), loopContext);
      setMotion(m); return m;
    } catch (error) { setMotionPlaying(false); onMotionError?.(error); return null; }
  }, [motion, jointTree, savedChoice, jointWaypoints, jointInputStore, loopContext, onMotionError]);
  const playMotion = useCallback(() => {
    const m = frozenMotion(); if (!m || !(m.duration > 0)) return;
    if (!jointTree) return;
    try {
      applyMotionFrame(jointTree, m, motionTime.get() >= m.duration ? 0 : motionTime.get(), frameStores);
      setJointPlaying(null); setMotionPlaying(true);
    } catch (error) { setMotionPlaying(false); onMotionError?.(error); }
  }, [frozenMotion, motionTime, jointTree, frameStores, onMotionError]);
  const scrubMotion = useCallback((t: number) => {
    const m = frozenMotion(); if (!m) return;
    setMotionPlaying(false); setJointPlaying(null);
    try { if (jointTree) applyMotionFrame(jointTree, m, t, frameStores); }
    catch (error) { onMotionError?.(error); }
  }, [frozenMotion, frameStores, jointTree, onMotionError]);
  /** A motion's pose shown at t, and its time (the video export steps it frame by frame). */
  const showMotionAt = useCallback((m: Motion, t: number) => {
    if (!jointTree) return;
    applyMotionFrame(jointTree, m, t, frameStores);
  }, [jointTree, frameStores]);
  useEffect(() => {
    if (!motionPlaying || !motion || !jointTree) return;
    const T = motion.duration, tree = jointTree;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      let t = advanceSimulationTime(motionTime.get(), (now - last) / 1000, motionSpeed), more = true; last = now;
      if (t >= T) { if (motionLoop && T > 0) t %= T; else { t = T; more = false; setMotionPlaying(false); } }
      try { applyMotionFrame(tree, motion, t, frameStores); }
      catch (error) { setMotionPlaying(false); onMotionError?.(error); return; }
      if (more) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [motionPlaying, motion, motionLoop, motionSpeed, motionTime, frameStores, jointTree, onMotionError]);
  return { poseStore, jointInputStore, readJointInputs: jointInputStore.get, jointValues, setJointValues, recordPoseUndo, poseHistory, jointPlaying, setJointPlaying, pathCheck, setPathCheck, jointWaypoints, setJointWaypoints, workspace, setWorkspace, jointFk,
    motionTime, motion, motionPlaying, setMotionPlaying, motionLoop, setMotionLoop, motionSpeed, setMotionSpeed, includeMotionTimeScaleOverlay, setIncludeMotionTimeScaleOverlay, playMotion, scrubMotion, stopMotion, motionChoice, setMotionChoice, freezeMotion: frozenMotion, showMotionAt,
    motionContact, setMotionContact, contactShown };
}

/** The pose's forward kinematics, as the App's was (null at home): for the subscribers that follow the pose each frame. */
export function poseKinematics(jointTree: JointTree | null, values: Record<string, number>) {
  return jointTree && Object.values(values).some(v => v !== 0) ? forwardKinematics(jointTree, values) : null;
}
/** The gear pairs at a pose (as the Joints card shows them). */
export function gearLinesAt(jointTree: JointTree | null, jointFk: ReturnType<typeof poseKinematics>) {
  return (jointTree?.couplings ?? []).map(c => { const at = gearPairAt(c, jointFk?.values ?? {}), home = gearPairAt(c, {}), d = Math.abs(at.phase - home.phase); return { leader: c.leader, follower: c.follower, multiplier: c.multiplier, held: Math.min(d, 360 / c.g2.spec.teeth - d) < 1e-6, backlash: at.backlash }; });
}
