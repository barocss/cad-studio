// G17 + #144: the 3D Spatial Path & Curve Studio editor in the App — a session on a new or existing skeleton node:
// 3D Pen / Line (click for straight, click-drag for 3D Cubic Bézier handles), Select + 4px-deadzone vertex & handle
// drag with X/Y/Z alignment guides, ⌘+Drag or Bend mode (exact 3D circular arc or 3D Cubic Bézier), 3D Corner Fillet
// (exact planar tangent circular bend), hover `+` mid-path point insert, ⇧⌫ 3D Heal-Delete, ΔX/ΔY/ΔZ numeric point
// entry, Korean IME-safe event.code shortcuts, ⌘Z/⌘⇧Z Undo/Redo, parametric linked-Sweep rebuild on Apply, and
// 1-click Finish directly into 3D Pipe / Sweep solid!
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { featureLabel, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/engine/doc';
import type { Command } from '@barocss/cad-model/app/commands';
import type { Axis3, BoundConstraint3D, V3 } from '@barocss/cad-model/frames/sketch3d';
import { checkSkeletonEdit, SKELETON_CODES, solvedSkeleton } from '@barocss/cad-model/frames/skeleton';
import { firstProblem, isRefusal } from '@barocss/cad-model/engine/refusal';
import type { ToolView, ViewportTool } from '../viewport/Viewport';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';
import {
  diagnoseDraft,
  dragSolve,
  NO_SELECTION,
  nearestSnap,
  onAxisLine,
  onGrid,
  onPlane,
  PLANE_AXES,
  PLANE_NORMAL,
  removeFromDraft,
  type Diagnosis,
  type Selection3D,
  type SkeletonDraft,
  type Snap,
  type WorkPlane,
} from './skeletonTool';
import {
  bendDraftSegment3D,
  build3DSkeletonSweepDocument,
  canFilletVertex3D,
  filletDraftCorner3D,
  findSweepsUsingSkeleton,
  healDeleteVertexInDraft3D,
  insertMidPointInDraft3D,
  normalizeDraftCurves,
  rebuildSweepsFromSkeleton,
  segmentHitTest3D,
  updateBezierControlPoint3D,
  type Bend3DTargetKind,
  type SegmentHit3D,
} from './skeletonCurveBridge';
import type { OpenPathSweepMeta, OpenPathSweepOptions } from '../sketch/openPathSweepBridge';
import {
  parseTypedLength3D,
  reduceSkeletonTypedLengthKey,
  resolveTypedLengthTarget3D,
} from './skeletonDrawHud';
import { listSkeletonItems } from './skeletonBounds';
import { SkeletonMarks, type SkeletonAlignGuide3D, type SkeletonPenBezierPreview } from './SkeletonMarks';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  resolveKeyEventToCommand,
  type KeymapPreferences,
} from '../app/commands/keymap';
import type { StudioCommandContext, StudioCommandId } from '../app/commands/commandRegistry';

type SkeletonNode = Extract<ModelNode, { kind: 'skeleton' }>;

/** The palette's command for it (the studio's own: the model's command list is the outer lane's). */
export const SKETCH3D_COMMAND: Command = {
  id: 'sketch3d',
  label: '3D sketch',
  icon: 'polyline',
  group: 'create',
  keywords: '3d sketch spatial path curve pipe sweep',
  hint: '3D spatial paths with lines, 3D Béziers, arcs, corner fillets, and 1-click Pipe/Sweep',
  available: () => ({ ok: true }),
};

export interface SkeletonSession {
  /** The node edited, or null for a new skeleton. */
  node: number | null;
  draft: SkeletonDraft;
  name?: string;
}

/** Copy the authored draft before solving; this is also the new-node shape used by Apply. */
function copySkeletonPoint(p: V3): [number, number, number] {
  return [p[0], p[1], p[2]];
}

export function skeletonSessionNode(session: SkeletonSession, previous?: SkeletonNode): SkeletonNode {
  const curves = normalizeDraftCurves(session.draft.segments.length, session.draft.curves);
  const node: SkeletonNode = {
    ...previous,
    kind: 'skeleton',
    points: session.draft.points.map(copySkeletonPoint),
    segments: session.draft.segments.map(([a, b]) => [a, b] as [number, number]),
  };
  // An empty draft list removes constraints/curves; spreading metadata must not resurrect old lists.
  delete node.constraints;
  delete node.name;
  delete node.curves;
  if (session.name) node.name = session.name;
  if (curves?.length) node.curves = curves;
  if (session.draft.constraints.length) node.constraints = session.draft.constraints;
  return node;
}

export type SkeletonMode = 'draw' | 'select' | 'bend' | 'fillet';

export function constraintNumberError(
  kind: BoundConstraint3D['kind'],
  raw: string,
  locale: StudioLocale = 'en',
): string | null {
  if (!raw.trim()) return studioT(locale, 'sketch3d.constraint.errorNumber');
  const value = Number(raw);
  if (kind === 'angle') {
    return Number.isFinite(value) && value > 0 && value < 180
      ? null
      : studioT(locale, 'sketch3d.constraint.errorAngle');
  }
  return Number.isFinite(value) && value > 0
    ? null
    : studioT(locale, 'sketch3d.constraint.errorPositive');
}

function withConstraintNumber(c: BoundConstraint3D, value: number): BoundConstraint3D {
  if (c.kind === 'angle' && c.degrees !== value) return { ...c, degrees: value };
  if ((c.kind === 'length' || c.kind === 'distance') && c.value !== value) return { ...c, value };
  return c;
}

export interface SkeletonEditor {
  readonly session: SkeletonSession | null;
  begin(node: number | null, seedPoint?: V3): void;
  readonly tool: ViewportTool | null;
  readonly historyAvailable: { undo: boolean; redo: boolean };
  readonly diagnosis: Diagnosis | null;
  readonly selection: Selection3D;
  select(sel: Selection3D): void;
  readonly mode: SkeletonMode;
  setMode(m: SkeletonMode): void;
  readonly bendKind: Bend3DTargetKind;
  setBendKind(k: Bend3DTargetKind): void;
  readonly filletRadiusMm: number;
  setFilletRadiusMm(r: number): void;
  readonly plane: WorkPlane;
  setPlane(p: WorkPlane): void;
  readonly axis: Axis3 | null;
  setAxis(a: Axis3 | null): void;
  /** Live inline numeric segment-length input typed while drawing a 3D Path segment (Overhaul #7). */
  readonly typedLength: string;
  /** Synchronous check for an active inline numeric segment-length draft (avoids React render races on fast Enter). */
  readonly hasTypedLength: () => boolean;
  /** Linked Pipe/Sweep features owned by the currently edited 3D Path node (Overhaul #7). */
  readonly linkedSweeps: readonly { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[];
  addConstraint(c: BoundConstraint3D): void;
  readonly constraintInputs: ReadonlyMap<BoundConstraint3D, string>;
  readonly invalidConstraintInput: boolean;
  setConstraintInput(c: BoundConstraint3D, raw: string): void;
  commitConstraintInput(c: BoundConstraint3D): void;
  /** Place a new 3D point at numeric `(ΔX, ΔY, ΔZ)` relative to the chain's last point (or origin if empty). */
  commitDeltaPoint(dx: number, dy: number, dz: number): void;
  /** Insert a mid-path vertex along `segmentIndex` at `t ∈ (0.01, 0.99)`. */
  insertMidpoint(segmentIndex: number, t?: number): void;
  /** Apply an exact 3D circular arc corner fillet (`fillet3DCorner`) at `vertexIndex` (or all selected eligible corners). */
  filletCorner(vertexIndex: number, radiusMm?: number): void;
  filletSelectedCorners(radiusMm?: number): void;
  /** Heal-delete selected 3D vertex (`⇧⌫`) preserving continuous line/arc/G1 cubic Bézier path. */
  healDeleteSelected(): void;
  /** Straighten selected curved segment(s) back to straight lines. */
  straightenSelectedSegments(): void;
  removeSelected(): void;
  undo(): void;
  redo(): void;
  apply(): void;
  /** Apply the 3D sketch and immediately build (or rebuild) a 3D Pipe/Sweep solid along it in 1 atomic commit. */
  finishAsSweep(opts: OpenPathSweepOptions): void;
  cancel(): void;
  onKey(e: KeyboardEvent, requestExit: (draft: () => object | null, close: () => void) => void, keymap?: KeymapPreferences): boolean;
  /** The last drag: whether the dragged point reached the pointer (for the flow and the panel). */
  readonly lastDrag: { index: number; reached: boolean } | null;
}

/** The draft's points set from a solve where it met them (anything short of a conflict), else kept. */
function settled(d: SkeletonDraft, parameters: Readonly<Record<string, number>>): SkeletonDraft {
  const r = diagnoseDraft(d, parameters);
  return 'error' in r || r.solve.status === 'conflict' ? d : { ...d, points: r.solve.points };
}

const NO_SELECTED_INDICES: readonly number[] = [];
const DRAG_DEADZONE_PX = 4;

function computeAlignSnapAndGuides(
  target: V3,
  others: readonly V3[],
  tolMm: number,
): { readonly snapped: V3; readonly guides: SkeletonAlignGuide3D[] } {
  const snapped: V3 = [target[0], target[1], target[2]];
  const guides: SkeletonAlignGuide3D[] = [];
  const axes: readonly Axis3[] = ['x', 'y', 'z'];
  for (let k = 0; k < 3; k++) {
    let bestDelta = tolMm;
    let bestPeer: V3 | null = null;
    for (let i = 0; i < others.length; i++) {
      const peer = others[i];
      const delta = Math.abs(target[k] - peer[k]);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestPeer = peer;
      }
    }
    if (bestPeer) {
      snapped[k] = bestPeer[k];
      guides.push({ axis: axes[k], from: [bestPeer[0], bestPeer[1], bestPeer[2]], to: [snapped[0], snapped[1], snapped[2]] });
    }
  }
  return { snapped, guides };
}

function findBezierHandleAt(
  x: number,
  y: number,
  project: (p: V3) => readonly number[],
  draft: SkeletonDraft,
  selection: Selection3D,
  mode: SkeletonMode,
  px = 9,
): { segment: number; handle: 'c1' | 'c2'; from: V3 } | null {
  if (!draft.curves) return null;
  let best: { segment: number; handle: 'c1' | 'c2'; from: V3 } | null = null;
  let bestDist = px;
  for (let k = 0; k < draft.segments.length; k++) {
    const curve = draft.curves[k];
    if (!curve || curve.kind !== 'cubic-bezier') continue;
    const [i, j] = draft.segments[k];
    const visible =
      selection.segments.includes(k) ||
      selection.points.includes(i) ||
      selection.points.includes(j) ||
      mode === 'bend';
    if (!visible) continue;
    for (const handle of ['c1', 'c2'] as const) {
      const pt = curve[handle];
      const q = project(pt);
      const d = Math.hypot(q[0] - x, q[1] - y);
      if (d < bestDist) {
        bestDist = d;
        best = { segment: k, handle, from: [pt[0], pt[1], pt[2]] };
      }
    }
  }
  return best;
}

export function useSkeletonEditor(
  doc: StudioDoc,
  commit: (next: StudioDoc) => void,
  fail: (title: string, hint: string) => void,
  snapStep: number,
  inputActive: boolean,
  display?: { hiddenKeys?: ReadonlySet<string>; selectedIndices?: readonly number[] },
): SkeletonEditor {
  const [session, setSession] = useState<SkeletonSession | null>(null);
  const [selection, select] = useState<Selection3D>(NO_SELECTION);
  const [mode, setModeState] = useState<SkeletonMode>('draw');
  const [bendKind, setBendKind] = useState<Bend3DTargetKind>('arc');
  const [filletRadiusMm, setFilletRadiusMm] = useState<number>(6);
  const [plane, setPlane] = useState<WorkPlane>('xy');
  const [axis, setAxis] = useState<Axis3 | null>(null);
  const [typedLength, setTypedLengthState] = useState<string>('');
  const typedLengthRef = useRef<string>('');
  const setTypedLength = useCallback((next: string) => {
    typedLengthRef.current = next;
    setTypedLengthState(next);
  }, []);
  const hasTypedLength = useCallback(() => typedLengthRef.current.length > 0, []);
  const linkedSweeps = useMemo(
    () => (session?.node !== null && session?.node !== undefined ? findSweepsUsingSkeleton(doc, session.node) : []),
    [doc, session?.node],
  );
  const [lastDrag, setLastDrag] = useState<{ index: number; reached: boolean } | null>(null);
  const [constraintInputs, setConstraintInputs] = useState(new Map<BoundConstraint3D, string>());
  const [, redraw] = useState(0);

  /** Interactive refs: chain head, hover state, vertex drag, bezier handle drag, bend drag, pen bezier drag, undo stack. */
  const chain = useRef<number | null>(null);
  const hover = useRef<{ at: V3 | null; snap: Snap | null }>({ at: null, snap: null });
  const hoverSeg = useRef<SegmentHit3D | null>(null);
  const alignGuides = useRef<SkeletonAlignGuide3D[]>([]);
  const drag = useRef<{ index: number; from: V3; x: number; y: number; moved: boolean; live: V3[] | null } | null>(null);
  const handleDrag = useRef<{
    segment: number;
    handle: 'c1' | 'c2';
    from: V3;
    x: number;
    y: number;
    moved: boolean;
    liveDraft: SkeletonDraft | null;
  } | null>(null);
  const bendDrag = useRef<{
    segment: number;
    anchor: V3;
    targetKind: Bend3DTargetKind;
    x: number;
    y: number;
    moved: boolean;
    liveDraft: SkeletonDraft | null;
  } | null>(null);
  const penPress = useRef<{
    x: number;
    y: number;
    at: V3;
    snap: Snap | null;
    draggedBezier: boolean;
    preview: SkeletonPenBezierPreview | null;
  } | null>(null);
  const history = useRef<{ past: SkeletonDraft[]; future: SkeletonDraft[] }>({ past: [], future: [] });

  const setMode = useCallback((m: SkeletonMode) => {
    setModeState(m);
    if (m !== 'draw') chain.current = null;
    if (typedLengthRef.current) setTypedLength('');
    hoverSeg.current = null;
    penPress.current = null;
  }, [setTypedLength]);

  const params = doc.parameters;
  const hiddenKeys = display?.hiddenKeys;
  const selectedIndices = display?.selectedIndices ?? NO_SELECTED_INDICES;
  const invalidConstraintInput =
    session?.draft.constraints.some(c => {
      const raw = constraintInputs.get(c);
      return raw !== undefined && !!constraintNumberError(c.kind, raw);
    }) ?? false;

  const ref = useRef({
    session,
    selection,
    mode,
    bendKind,
    filletRadiusMm,
    plane,
    axis,
    params,
    snapStep,
    inputActive,
    constraintInputs,
    invalidConstraintInput,
    selectedIndices,
  });
  ref.current = {
    session,
    selection,
    mode,
    bendKind,
    filletRadiusMm,
    plane,
    axis,
    params,
    snapStep,
    inputActive,
    constraintInputs,
    invalidConstraintInput,
    selectedIndices,
  };

  useLayoutEffect(() => {
    if (inputActive) return;
    penPress.current = null;
    drag.current = null;
    handleDrag.current = null;
    bendDrag.current = null;
    hover.current = { at: null, snap: null };
    hoverSeg.current = null;
    alignGuides.current = [];
    if (typedLengthRef.current) setTypedLength('');
  }, [inputActive, setTypedLength]);

  const diagnosis = useMemo(() => (session ? diagnoseDraft(session.draft, params) : null), [session, params]);
  const from = useRef<ModelNode | null>(null);

  /** The draft changed by a step (undone by ⌘Z). */
  const step = useCallback((next: SkeletonDraft) => {
    const s = ref.current.session;
    if (!s) return;
    history.current.past.push(s.draft);
    history.current.future = [];
    setSession({ ...s, draft: next });
  }, []);

  const begin = useCallback(
    (node: number | null, seedPoint?: V3) => {
      const n = node === null ? null : doc.nodes[node];
      if (n && n.kind !== 'skeleton') return;
      from.current = n ?? null;
      const draft: SkeletonDraft = n
        ? {
            points: n.points.map(p => p.map(Number) as V3),
            segments: n.segments.map(s => [...s] as [number, number]),
            ...(n.curves?.length ? { curves: normalizeDraftCurves(n.segments.length, n.curves) } : {}),
            constraints: [...(n.constraints ?? [])],
          }
        : seedPoint
          ? { points: [[seedPoint[0], seedPoint[1], seedPoint[2]]], segments: [], constraints: [] }
          : { points: [], segments: [], constraints: [] };
      setConstraintInputs(new Map());
      setSession({ node, draft, ...(n?.name ? { name: n.name } : {}) });
      select(NO_SELECTION);
      setModeState(n ? 'select' : 'draw');
      setAxis(null);
      setTypedLength('');
      setLastDrag(null);
      chain.current = !n && seedPoint ? 0 : null;
      penPress.current = null;
      drag.current = null;
      handleDrag.current = null;
      bendDrag.current = null;
      hoverSeg.current = null;
      alignGuides.current = [];
      history.current = { past: [], future: [] };
    },
    [doc, setTypedLength],
  );

  // The part changed under an edit (a file opened, the agent's edit): the session ends with nothing written, and says so.
  useEffect(() => {
    if (!session || session.node === null || doc.nodes[session.node] === from.current) return;
    setSession(null);
    from.current = null;
    fail('3D sketch ended', 'The part changed while the skeleton was being edited; nothing was written. Edit it again.');
  }, [doc, session, fail]);

  const end = useCallback(() => {
    setSession(null);
    setConstraintInputs(new Map());
    select(NO_SELECTION);
    setTypedLength('');
    chain.current = null;
    penPress.current = null;
    drag.current = null;
    handleDrag.current = null;
    bendDrag.current = null;
    hoverSeg.current = null;
    alignGuides.current = [];
    from.current = null;
  }, [setTypedLength]);

  const buildValidatedDoc = useCallback(
    (s: SkeletonSession): { readonly ok: true; readonly nextDoc: StudioDoc; readonly skeletonIndex: number } | { readonly ok: false } => {
      const { constraintInputs: cInputs } = ref.current;
      const constraints = s.draft.constraints.map(c => {
        const raw = cInputs.get(c);
        return raw === undefined ? c : withConstraintNumber(c, Number(raw));
      });
      const base = skeletonSessionNode(
        { ...s, draft: { ...s.draft, constraints } },
        s.node === null ? undefined : (doc.nodes[s.node] as SkeletonNode),
      );
      let solved: ReturnType<typeof solvedSkeleton>;
      try {
        solved = solvedSkeleton(base, doc.parameters);
      } catch (e) {
        if (!isRefusal(e, ...SKELETON_CODES)) throw e;
        fail('The 3D sketch cannot be applied', e.message);
        return { ok: false };
      }
      const node = solved.node as SkeletonNode;
      if (s.node === null) {
        const skeletonIndex = doc.nodes.length;
        return { ok: true, nextDoc: withNode(doc, node), skeletonIndex };
      }
      const why = firstProblem(checkSkeletonEdit(doc.nodes, s.node, node));
      if (why) {
        fail(`${featureLabel(doc.nodes[s.node], s.node, doc.nodes)} cannot change so`, why);
        return { ok: false };
      }
      const updatedDoc: StudioDoc = {
        ...doc,
        nodes: doc.nodes.map((n, i) => (i === s.node ? node : n)),
      };
      // Parametrically rebuild any 3D Sweeps / Pipes linked to this skeleton (#144)
      const rebuilt = rebuildSweepsFromSkeleton(updatedDoc, s.node);
      return { ok: true, nextDoc: rebuilt.doc, skeletonIndex: s.node };
    },
    [doc, fail],
  );

  const apply = useCallback(() => {
    const { session: s, invalidConstraintInput: badInput } = ref.current;
    if (!s || badInput) return;
    if (!s.draft.points.length) {
      end();
      return;
    }
    const built = buildValidatedDoc(s);
    if (!built.ok) return;
    commit(built.nextDoc);
    end();
  }, [buildValidatedDoc, commit, end]);

  const finishAsSweep = useCallback(
    (opts: OpenPathSweepOptions) => {
      const { session: s, invalidConstraintInput: badInput } = ref.current;
      if (!s || badInput) return;
      if (!s.draft.segments.length) {
        fail('3D Sweep needs a path', 'Draw at least one 3D segment before creating a Pipe or Sweep.');
        return;
      }
      const built = buildValidatedDoc(s);
      if (!built.ok) return;
      const swept = build3DSkeletonSweepDocument(built.nextDoc, built.skeletonIndex, opts);
      if (!swept.ok) {
        fail('Cannot create 3D Sweep', swept.reason);
        return;
      }
      commit(swept.nextDoc);
      end();
    },
    [buildValidatedDoc, commit, end, fail],
  );

  const addConstraint = useCallback(
    (c: BoundConstraint3D) => {
      const s = ref.current.session;
      if (!s) return;
      step(settled({ ...s.draft, constraints: [...s.draft.constraints, c] }, ref.current.params));
      select({ ...NO_SELECTION, constraints: [s.draft.constraints.length] });
    },
    [step],
  );

  const setConstraintInput = useCallback((c: BoundConstraint3D, raw: string) => {
    setConstraintInputs(inputs => new Map(inputs).set(c, raw));
  }, []);

  const commitConstraintInput = useCallback(
    (c: BoundConstraint3D) => {
      const { session: s, constraintInputs: cInputs, params: curParams } = ref.current;
      const raw = cInputs.get(c);
      if (!s?.draft.constraints.includes(c) || raw === undefined || constraintNumberError(c.kind, raw)) return;
      setConstraintInputs(inputs => {
        const next = new Map(inputs);
        next.delete(c);
        return next;
      });
      const next = withConstraintNumber(c, Number(raw));
      if (next !== c) step(settled({ ...s.draft, constraints: s.draft.constraints.map(x => (x === c ? next : x)) }, curParams));
    },
    [step],
  );

  const commitDeltaPoint = useCallback(
    (dx: number, dy: number, dz: number) => {
      const s = ref.current.session;
      if (!s || !Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) return;
      const anchorIdx =
        chain.current !== null && s.draft.points[chain.current]
          ? chain.current
          : s.draft.points.length > 0
            ? s.draft.points.length - 1
            : null;
      const base: V3 = anchorIdx !== null ? s.draft.points[anchorIdx] : [0, 0, 0];
      const nextPt: V3 = [base[0] + dx, base[1] + dy, base[2] + dz];
      const newIdx = s.draft.points.length;
      const nextPoints: V3[] = [...s.draft.points, nextPt];
      const nextSegments: [number, number][] =
        anchorIdx !== null && Math.hypot(dx, dy, dz) > 1e-6
          ? [...s.draft.segments, [anchorIdx, newIdx]]
          : [...s.draft.segments];
      const nextCurves = s.draft.curves
        ? [...s.draft.curves, ...(nextSegments.length > s.draft.segments.length ? [null] : [])]
        : undefined;
      chain.current = newIdx;
      step({
        ...s.draft,
        points: nextPoints,
        segments: nextSegments,
        ...(nextCurves ? { curves: nextCurves } : {}),
      });
      select({ ...NO_SELECTION, points: [newIdx] });
    },
    [step],
  );

  const insertMidpoint = useCallback(
    (segmentIndex: number, t = 0.5) => {
      const s = ref.current.session;
      if (!s) return;
      const res = insertMidPointInDraft3D(s.draft, segmentIndex, t);
      if (!res.ok) {
        fail('Cannot insert 3D midpoint', res.reason);
        return;
      }
      hoverSeg.current = null;
      step(res.draft);
      select({ ...NO_SELECTION, points: [res.insertedVertexIndex] });
    },
    [fail, step],
  );

  const filletCorner = useCallback(
    (vertexIndex: number, radiusMm?: number) => {
      const s = ref.current.session;
      if (!s) return;
      const r = radiusMm ?? ref.current.filletRadiusMm;
      const res = filletDraftCorner3D(s.draft, vertexIndex, r);
      if (!res.ok) {
        fail('Cannot fillet 3D corner', res.reason);
        return;
      }
      step(res.draft);
      select({ ...NO_SELECTION, segments: [res.arcSegmentIndex] });
    },
    [fail, step],
  );

  const filletSelectedCorners = useCallback(
    (radiusMm?: number) => {
      const s = ref.current.session;
      const sel = ref.current.selection;
      if (!s || sel.points.length === 0) return;
      const r = radiusMm ?? ref.current.filletRadiusMm;
      // Fillet highest index first so lower vertex indices stay valid
      const targets = [...sel.points].sort((a, b) => b - a);
      let working = s.draft;
      let applied = 0;
      let lastArc = -1;
      for (const vi of targets) {
        if (!canFilletVertex3D(working, vi)) continue;
        const res = filletDraftCorner3D(working, vi, r);
        if (res.ok) {
          working = res.draft;
          lastArc = res.arcSegmentIndex;
          applied++;
        }
      }
      if (applied === 0) {
        fail('No eligible 3D corner selected', 'Select a sharp corner vertex where two straight 3D segments meet.');
        return;
      }
      step(working);
      select(lastArc >= 0 ? { ...NO_SELECTION, segments: [lastArc] } : NO_SELECTION);
    },
    [fail, step],
  );

  const healDeleteSelected = useCallback(() => {
    const s = ref.current.session;
    const sel = ref.current.selection;
    if (!s || sel.points.length !== 1) {
      if (s && (sel.points.length || sel.segments.length || sel.constraints.length)) {
        step(removeFromDraft(s.draft, sel));
        select(NO_SELECTION);
        chain.current = null;
      }
      return;
    }
    const res = healDeleteVertexInDraft3D(s.draft, sel.points[0]);
    if (!res.ok) {
      step(removeFromDraft(s.draft, sel));
      select(NO_SELECTION);
      chain.current = null;
      return;
    }
    step(res.draft);
    select(NO_SELECTION);
    chain.current = null;
  }, [step]);

  const straightenSelectedSegments = useCallback(() => {
    const s = ref.current.session;
    const sel = ref.current.selection;
    if (!s || !sel.segments.length || !s.draft.curves) return;
    const picked = new Set(sel.segments);
    const nextCurves = s.draft.curves.map((c, idx) => (picked.has(idx) ? null : c));
    const normalized = nextCurves.some(Boolean) ? nextCurves : undefined;
    step({ ...s.draft, ...(normalized ? { curves: normalized } : { curves: undefined }) });
  }, [step]);

  const removeSelected = useCallback(() => {
    const s = ref.current.session;
    const sel = ref.current.selection;
    if (!s || (!sel.points.length && !sel.segments.length && !sel.constraints.length)) return;
    step(removeFromDraft(s.draft, sel));
    select(NO_SELECTION);
    chain.current = null;
  }, [step]);

  const undo = useCallback(() => {
    const s = ref.current.session;
    const prev = history.current.past.pop();
    if (!s || !prev) return;
    history.current.future.push(s.draft);
    setSession({ ...s, draft: prev });
    setConstraintInputs(new Map());
    select(NO_SELECTION);
    chain.current = null;
  }, []);

  const redo = useCallback(() => {
    const s = ref.current.session;
    const next = history.current.future.pop();
    if (!s || !next) return;
    history.current.past.push(s.draft);
    setSession({ ...s, draft: next });
    setConstraintInputs(new Map());
  }, []);

  /** Where the pointer puts a point: a snap, else the axis through the chain's last point, else the work plane through it (or the origin), on the grid. */
  const placeAt = (x: number, y: number, view: ToolView, shiftOrtho = false): { at: V3; snap: Snap | null } | null => {
    const { session: s, plane: pl, axis: ax, snapStep: grid } = ref.current;
    if (!s) return null;
    const snap =
      nearestSnap(x, y, view.project, s.draft.points, view.vertices()) ??
      (() => {
        const pt = view.scanPointAt?.(x, y, 10);
        return pt ? { kind: 'vertex' as const, at: [pt[0], pt[1], pt[2]] as V3 } : null;
      })();
    if (snap) return { at: snap.at, snap };
    const { origin, dir } = view.ray(x, y);
    const last = chain.current !== null ? s.draft.points[chain.current] : null;
    if (ax && last) {
      const p = onAxisLine(origin, dir, last, ax);
      return p ? { at: snapAlong(p, last, ax, grid), snap: null } : null;
    }
    const p = onPlane(origin, dir, pl, last ?? [0, 0, 0]);
    if (!p) return null;
    let out = onGrid(p, grid, pl);
    if (shiftOrtho && last) {
      const [uAx, vAx] = PLANE_AXES[pl];
      const ui = uAx === 'x' ? 0 : uAx === 'y' ? 1 : 2;
      const vi = vAx === 'x' ? 0 : vAx === 'y' ? 1 : 2;
      if (Math.abs(out[ui] - last[ui]) >= Math.abs(out[vi] - last[vi])) {
        out = [...out] as V3;
        out[vi] = last[vi];
      } else {
        out = [...out] as V3;
        out[ui] = last[ui];
      }
    }
    return { at: out, snap: null };
  };

  const tool = useMemo((): ViewportTool | null => {
    const allSkeletons = listSkeletonItems(doc, hiddenKeys);
    if ((!session || !inputActive) && !allSkeletons.length) return null;
    return {
      down(x, y, view, e) {
        const { session: s, mode: m, selection: curSel, bendKind: curBendKind } = ref.current;
        if (!s || !ref.current.inputActive) return false;

        // 1. Fillet mode: click eligible corner vertex -> apply exact 3D circular arc fillet
        if (m === 'fillet') {
          const snap = nearestSnap(x, y, view.project, s.draft.points, [], 12);
          if (snap?.kind === 'point' && canFilletVertex3D(s.draft, snap.index)) {
            filletCorner(snap.index);
            return true;
          }
          return true;
        }

        // 2. Check 3D cubic Bézier tangent handles first in Select / Bend modes
        if (m === 'select' || m === 'bend') {
          const handleHit = findBezierHandleAt(x, y, view.project, s.draft, curSel, m, 10);
          if (handleHit) {
            handleDrag.current = {
              segment: handleHit.segment,
              handle: handleHit.handle,
              from: handleHit.from,
              x,
              y,
              moved: false,
              liveDraft: null,
            };
            select({ ...NO_SELECTION, segments: [handleHit.segment] });
            return true;
          }
        }

        const snap = nearestSnap(x, y, view.project, s.draft.points, [], 9);

        // 3. Bend mode OR ⌘+Drag / Ctrl+Drag on a segment in Select mode -> direct 3D Bend!
        const cmdBend = m === 'select' && (e.metaKey || e.ctrlKey) && !snap;
        if (m === 'bend' || cmdBend) {
          const hit = segmentHitTest3D(x, y, view.project, s.draft, 12);
          if (hit) {
            const targetKind: Bend3DTargetKind = e.shiftKey ? 'cubic-bezier' : curBendKind;
            bendDrag.current = {
              segment: hit.segment,
              anchor: hit.point,
              targetKind,
              x,
              y,
              moved: false,
              liveDraft: null,
            };
            select({ ...NO_SELECTION, segments: [hit.segment] });
            return true;
          }
          if (m === 'bend') return true;
        }

        // 4. Select mode
        if (m === 'select') {
          if (snap?.kind === 'point') {
            const additive = e.shiftKey || e.metaKey || e.ctrlKey;
            if (!(additive && ref.current.selection.points.includes(snap.index))) {
              select(sel =>
                additive ? { ...sel, points: [...sel.points, snap.index] } : { ...NO_SELECTION, points: [snap.index] },
              );
            }
            drag.current = { index: snap.index, from: s.draft.points[snap.index], x, y, moved: false, live: null };
            return true;
          }
          const hit = segmentHitTest3D(x, y, view.project, s.draft, 9);
          const additive = e.shiftKey || e.metaKey || e.ctrlKey;
          if (hit) {
            select(sel =>
              additive
                ? sel.segments.includes(hit.segment)
                  ? { ...sel, segments: sel.segments.filter(k => k !== hit.segment) }
                  : { ...sel, segments: [...sel.segments, hit.segment] }
                : { ...NO_SELECTION, segments: [hit.segment] },
            );
          } else if (!additive) {
            select(NO_SELECTION);
          }
          return true;
        }

        // 5. 3D Pen / Draw mode: record press position for click (straight) or drag (3D Cubic Bézier handle pull!)
        const placed = snap?.kind === 'point' ? { at: snap.at, snap: snap as Snap } : placeAt(x, y, view, e.shiftKey);
        if (!placed) return true;
        penPress.current = {
          x,
          y,
          at: placed.at,
          snap: placed.snap,
          draggedBezier: false,
          preview: null,
        };
        return true;
      },

      move(x, y, view, e) {
        const s = ref.current.session;
        if (!s || !ref.current.inputActive) return false;

        // A. Active 3D Bézier tangent handle drag (4px deadzone)
        const hd = handleDrag.current;
        if (hd && e.buttons & 1) {
          if (!hd.moved && Math.hypot(x - hd.x, y - hd.y) < DRAG_DEADZONE_PX) return true;
          hd.moved = true;
          const { origin, dir } = view.ray(x, y);
          const ax = ref.current.axis;
          const raw = ax
            ? onAxisLine(origin, dir, hd.from, ax)
            : onPlane(origin, dir, ref.current.plane, hd.from);
          if (!raw) return true;
          const target = ax
            ? snapAlong(raw, hd.from, ax, ref.current.snapStep)
            : onGrid(raw, ref.current.snapStep, ref.current.plane);
          hd.liveDraft = updateBezierControlPoint3D(s.draft, hd.segment, hd.handle, target);
          hover.current = { at: target, snap: null };
          return true;
        }

        // B. Active 3D Bend drag (4px deadzone)
        const bd = bendDrag.current;
        if (bd && e.buttons & 1) {
          if (!bd.moved && Math.hypot(x - bd.x, y - bd.y) < DRAG_DEADZONE_PX) return true;
          bd.moved = true;
          const { origin, dir } = view.ray(x, y);
          const pl = ref.current.plane;
          const raw = onPlane(origin, dir, pl, bd.anchor);
          if (!raw) return true;
          const res = bendDraftSegment3D(s.draft, bd.segment, raw, {
            targetKind: bd.targetKind,
            planeNormal: PLANE_NORMAL[pl],
            planeOrigin: bd.anchor,
          });
          if (res.ok) bd.liveDraft = res.draft;
          hover.current = { at: raw, snap: null };
          return true;
        }

        // C. Active 3D Vertex drag (4px deadzone + X/Y/Z alignment snap & guides)
        const d = drag.current;
        if (d && e.buttons & 1) {
          if (!d.moved && Math.hypot(x - d.x, y - d.y) < DRAG_DEADZONE_PX) return true;
          d.moved = true;
          const { origin, dir } = view.ray(x, y);
          const ax = ref.current.axis;
          const others = s.draft.points.filter((_, i) => i !== d.index);
          const snap =
            nearestSnap(x, y, view.project, others, view.vertices()) ??
            (() => {
              const pt = view.scanPointAt?.(x, y, 10);
              return pt ? { kind: 'vertex' as const, at: [pt[0], pt[1], pt[2]] as V3 } : null;
            })();
          const raw = snap
            ? snap.at
            : ax
              ? onAxisLine(origin, dir, d.from, ax)
              : onPlane(origin, dir, ref.current.plane, d.from);
          if (!raw) return true;
          let target = snap
            ? raw
            : ax
              ? snapAlong(raw, d.from, ax, ref.current.snapStep)
              : onGrid(raw, ref.current.snapStep, ref.current.plane);
          if (!snap && others.length > 0) {
            const aligned = computeAlignSnapAndGuides(target, others, Math.max(1.5, ref.current.snapStep * 0.6));
            target = aligned.snapped;
            alignGuides.current = aligned.guides;
          } else {
            alignGuides.current = [];
          }
          const r = dragSolve(s.draft, d.index, target, ref.current.params);
          if (!('error' in r)) {
            d.live = r.points;
            setLastDrag({ index: d.index, reached: r.reached });
          }
          hover.current = { at: target, snap };
          return true;
        }

        // D. 3D Pen click-drag -> live 3D Cubic Bézier handle pull (or vertex drag if starting on existing point with no chain)
        const pp = penPress.current;
        if (pp && e.buttons & 1 && Math.hypot(x - pp.x, y - pp.y) >= DRAG_DEADZONE_PX) {
          if (chain.current === null && pp.snap?.kind === 'point') {
            drag.current = { index: pp.snap.index, from: pp.snap.at, x: pp.x, y: pp.y, moved: false, live: null };
            penPress.current = null;
            return this.move(x, y, view, e);
          }
          if (chain.current !== null) {
            const p0 = s.draft.points[chain.current];
            const p3 = pp.at;
            const { origin, dir } = view.ray(x, y);
            const handleOut = onPlane(origin, dir, ref.current.plane, p3);
            if (p0 && handleOut) {
              const hx = handleOut[0] - p3[0];
              const hy = handleOut[1] - p3[1];
              const hz = handleOut[2] - p3[2];
              const c2: V3 = [p3[0] - hx, p3[1] - hy, p3[2] - hz];
              const c1: V3 = [
                p0[0] + (p3[0] - p0[0]) / 3,
                p0[1] + (p3[1] - p0[1]) / 3,
                p0[2] + (p3[2] - p0[2]) / 3,
              ];
              pp.draggedBezier = true;
              pp.preview = { p0, c1, c2, p3 };
              hover.current = { at: handleOut, snap: null };
              return true;
            }
          }
        }

        // E. Passive hover tracking
        alignGuides.current = [];
        if (ref.current.mode === 'select' || ref.current.mode === 'bend') {
          const snap = nearestSnap(x, y, view.project, s.draft.points, [], 9);
          hover.current = { at: null, snap };
          hoverSeg.current = snap ? null : segmentHitTest3D(x, y, view.project, s.draft, 11);
          return true;
        }
        if (ref.current.mode === 'fillet') {
          hover.current = { at: null, snap: nearestSnap(x, y, view.project, s.draft.points, [], 12) };
          hoverSeg.current = null;
          return true;
        }
        hoverSeg.current = null;
        hover.current = placeAt(x, y, view, e.shiftKey) ?? { at: null, snap: null };
        return true;
      },

      up(x, y, view) {
        const s = ref.current.session;
        if (!s || !ref.current.inputActive) return;

        const hd = handleDrag.current;
        handleDrag.current = null;
        if (hd) {
          if (hd.moved && hd.liveDraft) step(hd.liveDraft);
          return;
        }

        const bd = bendDrag.current;
        bendDrag.current = null;
        if (bd) {
          if (bd.moved && bd.liveDraft) step(bd.liveDraft);
          return;
        }

        const d = drag.current;
        drag.current = null;
        alignGuides.current = [];
        if (d) {
          if (d.moved && d.live) step({ ...s.draft, points: d.live });
          return;
        }

        const pp = penPress.current;
        penPress.current = null;
        if (!pp) return;

        const a = chain.current;
        const lockedLength = a !== null && !pp.draggedBezier ? parseTypedLength3D(typedLengthRef.current) : null;
        const startPt = a !== null ? s.draft.points[a] : null;
        const at = lockedLength !== null && startPt
          ? {
              at: resolveTypedLengthTarget3D({
                from: startPt,
                cursor: pp.snap ? pp.snap.at : pp.at,
                lengthMm: lockedLength,
                plane: ref.current.plane,
                axis: ref.current.axis,
              }),
              snap: null as Snap | null,
            }
          : pp.snap
            ? { at: pp.snap.at, snap: pp.snap }
            : { at: pp.at, snap: null as Snap | null };
        let draft = s.draft;
        let index: number;
        if (at.snap?.kind === 'point') {
          index = at.snap.index;
        } else {
          index = draft.points.length;
          draft = { ...draft, points: [...draft.points, [...at.at] as V3] };
        }
        if (
          a !== null &&
          a !== index &&
          !draft.segments.some(([i, j]) => (i === a && j === index) || (i === index && j === a))
        ) {
          const nextSegs: [number, number][] = [...draft.segments, [a, index]];
          const nextSegIdx = nextSegs.length - 1;
          const nextConstraints = lockedLength !== null
            ? [...draft.constraints, { kind: 'length' as const, segment: nextSegIdx, value: lockedLength }]
            : draft.constraints;
          if (pp.draggedBezier && pp.preview) {
            const nextCurves = Array.from({ length: nextSegs.length }, (_, k) =>
              k === nextSegIdx
                ? {
                    kind: 'cubic-bezier' as const,
                    c1: pp.preview!.c1,
                    c2: pp.preview!.c2,
                  }
                : draft.curves?.[k] ?? null,
            );
            draft = { ...draft, segments: nextSegs, curves: nextCurves, constraints: nextConstraints };
          } else {
            const nextCurves = draft.curves ? [...draft.curves, null] : undefined;
            draft = { ...draft, segments: nextSegs, constraints: nextConstraints, ...(nextCurves ? { curves: nextCurves } : {}) };
          }
        }
        if (typedLengthRef.current) setTypedLength('');
        // Back on a point it already had: the chain ends there (closed loop).
        chain.current = at.snap?.kind === 'point' && a !== null ? null : index;
        if (draft !== s.draft) step(draft);
        void x;
        void y;
        void view;
      },

      marks(view) {
        const s = ref.current.inputActive ? ref.current.session : null;
        const visible = allSkeletons.filter(k => k.index !== s?.node && !k.hidden);
        const selectedSet = new Set<number>();
        if (!s && ref.current.selectedIndices.length) {
          const picked = new Set(ref.current.selectedIndices);
          visible.forEach((item, pos) => {
            if (picked.has(item.index)) selectedSet.add(pos);
          });
        }
        const liveDraft: SkeletonDraft | null = s
          ? handleDrag.current?.liveDraft ??
            bendDrag.current?.liveDraft ??
            (drag.current?.live ? { ...s.draft, points: drag.current.live } : s.draft)
          : null;
        return (
          <SkeletonMarks
            view={view}
            skeletons={visible.map(k => ({ ...k.node, points: k.points }))}
            parameters={ref.current.params}
            selectedSkeletons={selectedSet}
            draft={liveDraft}
            diagnosis={liveDraft ? (drag.current?.live ? diagnoseDraft(liveDraft, ref.current.params) : diagnosis) : null}
            selection={ref.current.selection}
            mode={ref.current.mode}
            chainFrom={ref.current.mode === 'draw' ? chain.current : null}
            hover={s ? hover.current : null}
            hoverSegment={s ? hoverSeg.current : null}
            dragging={drag.current?.moved ? drag.current.index : null}
            plane={ref.current.plane}
            axis={ref.current.axis}
            typedLength={typedLengthRef.current}
            alignGuides={alignGuides.current}
            penBezierPreview={penPress.current?.draggedBezier ? penPress.current.preview : null}
            onSelectPlane={setPlane}
            onPickConstraint={(k, additive) =>
              select(sel =>
                additive
                  ? {
                      ...sel,
                      constraints: sel.constraints.includes(k)
                        ? sel.constraints.filter(c => c !== k)
                        : [...sel.constraints, k],
                    }
                  : { ...NO_SELECTION, constraints: [k] },
              )
            }
            onInsertMidpoint={insertMidpoint}
            onPickFilletCorner={vi => filletCorner(vi)}
          />
        );
      },
    };
  }, [doc, hiddenKeys, selectedIndices, session, diagnosis, inputActive, step, insertMidpoint, filletCorner]);

  const onKey = useCallback<SkeletonEditor['onKey']>(
    (e, requestExit, keymap = DEFAULT_KEYMAP_PREFERENCES) => {
      const s = ref.current.session;
      if (!s) return false;
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select');
      if (typing && e.key !== 'Escape') return false;
      if (e.isComposing || e.keyCode === 229) return false;

      // Korean IME-safe ⌘Z / ⌘⇧Z / ⌘Y Undo & Redo
      if (e.metaKey || e.ctrlKey) {
        if (e.code === 'KeyZ' || e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
          return true;
        }
        if (e.code === 'KeyY' || e.key.toLowerCase() === 'y') {
          e.preventDefault();
          redo();
          return true;
        }
        return false;
      }
      if (e.altKey) {
        if (e.code === 'Digit1' || e.key === '1') { e.preventDefault(); setPlane('xy'); return true; }
        if (e.code === 'Digit2' || e.key === '2') { e.preventDefault(); setPlane('xz'); return true; }
        if (e.code === 'Digit3' || e.key === '3') { e.preventDefault(); setPlane('yz'); return true; }
        return false;
      }

      // Inline numeric length typing while actively drawing a 3D Path segment (Overhaul #7).
      if (ref.current.mode === 'draw' && chain.current !== null && !e.shiftKey) {
        const res = reduceSkeletonTypedLengthKey(typedLengthRef.current, e);
        if (res.handled) {
          e.preventDefault();
          e.stopPropagation();
          if (typeof HTMLButtonElement !== 'undefined' && e.target instanceof HTMLButtonElement) {
            e.target.blur();
          }
          if (res.commit) {
            const lengthMm = parseTypedLength3D(res.next);
            const a = chain.current;
            const startPt = a !== null ? s.draft.points[a] : null;
            if (lengthMm !== null && a !== null && startPt) {
              const targetPt = resolveTypedLengthTarget3D({
                from: startPt,
                cursor: hover.current.at,
                lengthMm,
                plane: ref.current.plane,
                axis: ref.current.axis,
              });
              const nextIdx = s.draft.points.length;
              const nextSegs: [number, number][] = [...s.draft.segments, [a, nextIdx]];
              const nextCurves = s.draft.curves ? [...s.draft.curves, null] : undefined;
              const nextDraft: SkeletonDraft = {
                ...s.draft,
                points: [...s.draft.points, targetPt],
                segments: nextSegs,
                ...(nextCurves ? { curves: nextCurves } : {}),
                constraints: [...s.draft.constraints, { kind: 'length', segment: nextSegs.length - 1, value: lengthMm }],
              };
              chain.current = nextIdx;
              setTypedLength('');
              step(nextDraft);
            } else {
              setTypedLength('');
            }
          } else {
            setTypedLength(res.next);
          }
          redraw(t => t + 1);
          return true;
        }
      }

      if (e.key === 'Escape') {
        if (typedLengthRef.current) { setTypedLength(''); redraw(t => t + 1); return true; }
        if (chain.current !== null) chain.current = null;
        else if (ref.current.axis) setAxis(null);
        else if (
          ref.current.selection !== NO_SELECTION &&
          (ref.current.selection.points.length || ref.current.selection.segments.length || ref.current.selection.constraints.length)
        ) {
          select(NO_SELECTION);
        } else {
          requestExit(() => (history.current.past.length ? ref.current.session : null), end);
          return true;
        }
        hover.current = { at: null, snap: null };
        redraw(t => t + 1);
        return true;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        apply();
        return true;
      }

      // Shift+Backspace / Shift+Delete -> 3D Heal-Delete (#144)
      if (e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete' || e.code === 'Backspace' || e.code === 'Delete')) {
        e.preventDefault();
        healDeleteSelected();
        return true;
      }

      const sel = ref.current.selection;
      const hasSelection = Boolean(sel.points.length || sel.segments.length || sel.constraints.length);
      const skelCtx: StudioCommandContext = {
        mode: 'skeleton',
        hasSelection,
        selectionKinds: hasSelection ? ['sketch-entity'] : [],
        typing: false,
        activeCommand: false,
        measurementActive: false,
        paletteOpen: false,
        dialogBlocked: false,
      };
      const skelIds = new Set<StudioCommandId>([
        'skeleton.deleteSelection',
        'skeleton.tool.draw',
        'skeleton.tool.select',
        'skeleton.cyclePlane',
      ]);
      const matched = resolveKeyEventToCommand(e, skelCtx, keymap, skelIds);
      if (matched === 'skeleton.deleteSelection') {
        e.preventDefault();
        removeSelected();
        return true;
      }
      if (matched === 'skeleton.tool.draw') {
        e.preventDefault();
        setMode('draw');
        return true;
      }
      if (matched === 'skeleton.tool.select') {
        e.preventDefault();
        setMode('select');
        return true;
      }
      if (matched === 'skeleton.cyclePlane') {
        e.preventDefault();
        setPlane(p => (p === 'xy' ? 'xz' : p === 'xz' ? 'yz' : 'xy'));
        return true;
      }

      // Korean IME-safe event.code + event.key tool & workplane bindings (#144)
      const code = e.code;
      const lower = e.key.toLowerCase();
      if (code === 'KeyV' || code === 'KeyS' || lower === 'v' || lower === 's') {
        e.preventDefault();
        setMode('select');
        return true;
      }
      if (code === 'KeyP' || code === 'KeyL' || lower === 'p' || lower === 'l') {
        e.preventDefault();
        setMode('draw');
        return true;
      }
      if (code === 'KeyB' || lower === 'b') {
        e.preventDefault();
        setMode('bend');
        return true;
      }
      if (code === 'KeyF' || lower === 'f') {
        e.preventDefault();
        setMode('fillet');
        return true;
      }
      if (code === 'Tab' || e.key === 'Tab') {
        e.preventDefault();
        setPlane(p => (p === 'xy' ? 'xz' : p === 'xz' ? 'yz' : 'xy'));
        return true;
      }
      if (code === 'KeyX' || lower === 'x') {
        setAxis(ax => (ax === 'x' ? null : 'x'));
        return true;
      }
      if (code === 'KeyY' || lower === 'y') {
        setAxis(ax => (ax === 'y' ? null : 'y'));
        return true;
      }
      if (code === 'KeyZ' || lower === 'z') {
        setAxis(ax => (ax === 'z' ? null : 'z'));
        return true;
      }
      if (code === 'Digit1' || lower === '1') {
        if (chain.current === null) { setPlane('xy'); return true; }
      }
      if (code === 'Digit2' || lower === '2') {
        if (chain.current === null) { setPlane('xz'); return true; }
      }
      if (code === 'Digit3' || lower === '3') {
        if (chain.current === null) { setPlane('yz'); return true; }
      }
      return e.key.length === 1;
    },
    [apply, end, healDeleteSelected, redo, removeSelected, setMode, setTypedLength, step, undo],
  );

  const historyAvailable = { undo: history.current.past.length > 0, redo: history.current.future.length > 0 };
  return {
    session,
    begin,
    tool,
    historyAvailable,
    diagnosis,
    selection,
    select,
    mode,
    setMode,
    bendKind,
    setBendKind,
    filletRadiusMm,
    setFilletRadiusMm,
    plane,
    setPlane,
    axis,
    setAxis,
    typedLength,
    hasTypedLength,
    linkedSweeps,
    addConstraint,
    constraintInputs,
    invalidConstraintInput,
    setConstraintInput,
    commitConstraintInput,
    commitDeltaPoint,
    insertMidpoint,
    filletCorner,
    filletSelectedCorners,
    healDeleteSelected,
    straightenSelectedSegments,
    removeSelected,
    undo,
    redo,
    apply,
    finishAsSweep,
    cancel: end,
    onKey,
    lastDrag,
  };
}

/** A point on an axis line through `from`, its distance along the axis on the grid. */
function snapAlong(p: V3, from: V3, axis: Axis3, step: number): V3 {
  if (!(step > 0)) return p;
  const k = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  const out = [...from] as V3;
  out[k] = from[k] + Math.round((p[k] - from[k]) / step) * step;
  return out;
}
