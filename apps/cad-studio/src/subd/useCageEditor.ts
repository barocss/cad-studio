import { updateSubdCage } from '@barocss/cad-model/subd/cageProvenance';
// R8.2 (D81): the cage editor in the App — a session on one subd node: its overlay, picking, the gizmo (Shift held
// as a drag starts: extrude), the body shown (while dragged: the quick limit preview; after: the exact body, built
// once per step), the keys (1 2 3 modes, Tab Box/Smooth, ⌘Z the session's undo, Enter Done, Esc Cancel), and Done
// writing the node once (one step of the document's undo; the timeline keeps its one feature).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc, ModelNode } from '@barocss/cad-model/doc';
import type { BodyResult, EvalResult } from '@barocss/cad-model/engine';
import { triangleMesh } from '@barocss/cad-model/engine';
import { refOf } from '@barocss/cad-model/app';
import type { TransformGizmo } from '../viewport/gizmo';
import type { CageOverlay } from '../viewport/Viewport';
import { dragged, cageEdgeSlideDirections, fullCage, openRun, previewTriangles, redoSession, runOp, select, selectedVertices, setCreaseWeight as applyCreaseWeight, startSession, undoSession, validationOf, type CageHit, type CageMode, type CageOp, type CageSession, type StudioCage } from '@barocss/cad-model/subd/cageEdit';
import { cageLocalDirection } from '@barocss/cad-model/subd/cageLocalDirection';
import { scale } from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { mirrorCage } from '@barocss/cad';
import { Lanes } from '../engine/lanes';
import { cageDoneReadiness, detectCageSelfIntersections, type CageBuildReceipt } from './cageCommitReadiness';
import { previewCageTransform, type CageTransformInput } from './cageTransformDraft';
import { previewCageBevel, previewCageFlatten, previewCageInset, previewCageThicken, type CageFlattenInput, type CageThickenInput } from './cageInsetDraft';
import { previewCageLoop, previewCageSlide } from './cageLoopDraft';
import { cageBeginPolicy } from './cageBeginPolicy';
import { useCageGizmo } from './useCageGizmo';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  resolveKeyEventToCommand,
  type KeymapPreferences,
} from '../app/commands/keymap';
import type { StudioCommandContext, StudioCommandId } from '../app/commands/commandRegistry';

/** The cage's exact build: one lane, each step's build replacing the last. */
const CAGE_LANE = 'cage';
const INITIAL_EXTRUDE_OFFSET_MM = 4;

/**
 * Computes the unit average outward face normal across selected cage faces using Newell's method.
 * Handles triangles, n-gons, slightly non-planar B-Rep converted quads, and multi-face selections
 * where `cageLocalDirection(..., 'face')` throws (#716).
 */
export function averageSelectedFaceNormal(
  cage: CageSession['cage'],
  faces: readonly number[],
): [number, number, number] | null {
  const pos = cage.positions;
  const nv = Math.floor(pos.length / 3);
  let sx = 0, sy = 0, sz = 0;
  for (const fi of faces) {
    const loop = cage.faces[fi];
    if (!loop || loop.length < 3) continue;
    let nx = 0, ny = 0, nz = 0;
    let ok = true;
    for (let i = 0; i < loop.length; i++) {
      const ai = loop[i];
      const bi = loop[(i + 1) % loop.length];
      if (ai < 0 || ai >= nv || bi < 0 || bi >= nv) { ok = false; break; }
      const ax = pos[3 * ai], ay = pos[3 * ai + 1], az = pos[3 * ai + 2];
      const bx = pos[3 * bi], by = pos[3 * bi + 1], bz = pos[3 * bi + 2];
      nx += (ay - by) * (az + bz);
      ny += (az - bz) * (ax + bx);
      nz += (ax - bx) * (ay + by);
    }
    if (!ok) continue;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-9) {
      sx += nx / len;
      sy += ny / len;
      sz += nz / len;
    }
  }
  const total = Math.hypot(sx, sy, sz);
  if (total <= 1e-9) return null;
  return [sx / total, sy / total, sz / total];
}

/**
 * Collects all cage elements matching `mode` inside the screen marquee rectangle `[lx, hx] × [ly, hy]`.
 * - Window mode (`crossing === false`): every vertex of the element lies inside the box.
 * - Crossing mode (`crossing === true`): at least one vertex of the element lies inside the box.
 */
export function pickCageInBox(
  cage: StudioCage,
  project: (p: [number, number, number]) => [number, number, number],
  lx: number,
  ly: number,
  hx: number,
  hy: number,
  mode: CageMode,
  crossing: boolean,
): CageHit[] {
  const pos = cage.positions;
  const nv = Math.floor(pos.length / 3);
  const inside = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) {
    const q = project([pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
    if (Number.isFinite(q[0]) && Number.isFinite(q[1]) && q[0] >= lx && q[0] <= hx && q[1] >= ly && q[1] <= hy) {
      inside[i] = 1;
    }
  }
  if (mode === 'vertex') {
    const hits: CageHit[] = [];
    for (let i = 0; i < nv; i++) {
      if (inside[i]) hits.push({ kind: 'vertex', v: i });
    }
    return hits;
  }
  if (mode === 'edge') {
    const seen = new Set<string>();
    const hits: CageHit[] = [];
    for (const face of cage.faces) {
      for (let i = 0; i < face.length; i++) {
        const a = face[i]!;
        const b = face[(i + 1) % face.length]!;
        const lo = a < b ? a : b;
        const hi = a < b ? b : a;
        const key = `${lo}:${hi}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const match = crossing ? (inside[lo] === 1 || inside[hi] === 1) : (inside[lo] === 1 && inside[hi] === 1);
        if (match) hits.push({ kind: 'edge', a: lo, b: hi });
      }
    }
    return hits;
  }
  const hits: CageHit[] = [];
  for (let fi = 0; fi < cage.faces.length; fi++) {
    const face = cage.faces[fi]!;
    let insideCount = 0;
    for (const v of face) {
      if (inside[v]) insideCount++;
    }
    const match = crossing ? insideCount > 0 : (face.length > 0 && insideCount === face.length);
    if (match) hits.push({ kind: 'face', f: fi });
  }
  return hits;
}

/**
 * Selects all open boundary edges of `session.cage` (switches mode to `'edge'`).
 * Zero geometry mutation — preserves cage Undo/Redo stacks (#2003).
 */
export function selectCageBoundaryEdges(session: CageSession): CageSession {
  const v = validationOf(session);
  if (v.boundaryEdges.length === 0) return session;
  return {
    ...session,
    mode: 'edge',
    sel: {
      vertices: [],
      edges: v.boundaryEdges.map(([a, b]) => [a, b] as [number, number]),
      faces: [],
    },
  };
}

/**
 * Applies a batch of box-selected hits to `session`, preserving existing selection when `additive` is true.
 */
export function applyCageBoxSelection(
  session: CageSession,
  hits: readonly CageHit[],
  additive: boolean,
): CageSession {
  if (hits.length === 0) {
    return additive ? session : { ...session, sel: { vertices: [], edges: [], faces: [] } };
  }
  const baseSel = additive ? session.sel : { vertices: [], edges: [], faces: [] };
  const firstKind = hits[0]!.kind;
  if (firstKind === 'vertex') {
    const set = new Set(baseSel.vertices);
    for (const h of hits) {
      if (h.kind === 'vertex') set.add(h.v);
    }
    return { ...session, mode: 'vertex', sel: { vertices: [...set], edges: [], faces: [] } };
  }
  if (firstKind === 'edge') {
    const keyOf = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
    const seen = new Set(baseSel.edges.map(([a, b]) => keyOf(a, b)));
    const edges = [...baseSel.edges];
    for (const h of hits) {
      if (h.kind !== 'edge') continue;
      const k = keyOf(h.a, h.b);
      if (seen.has(k)) continue;
      seen.add(k);
      edges.push([h.a, h.b]);
    }
    return { ...session, mode: 'edge', sel: { vertices: [], edges, faces: [] } };
  }
  const set = new Set(baseSel.faces);
  for (const h of hits) {
    if (h.kind === 'face') set.add(h.f);
  }
  return { ...session, mode: 'face', sel: { vertices: [], edges: [], faces: [...set] } };
}

/**
 * Checks whether exactly two disjoint cage faces are selected so Bridge can delete both caps and bridge
 * their resulting boundary loops in one atomic undoable step (#2003).
 */
export function canBridgeTwoSelectedFaces(session: CageSession): boolean {
  if (session.sel.edges.length > 0 || session.sel.faces.length !== 2) return false;
  const fA = session.cage.faces[session.sel.faces[0]!];
  const fB = session.cage.faces[session.sel.faces[1]!];
  if (!fA || !fB || fA.length < 3 || fB.length < 3 || fA.length !== fB.length) return false;
  const vertsA = new Set(fA);
  return fB.every(v => !vertsA.has(v));
}

/**
 * Counts how many distinct pairs of currently selected cage vertices lie within `toleranceMm`
 * so the `Weld near` tolerance UI shows a live preview count before welding (#1877).
 */
export function countCageWeldNearPairs(session: CageSession, toleranceMm: number): number {
  if (!Number.isFinite(toleranceMm) || toleranceMm <= 0) return 0;
  const vs = selectedVertices(session);
  if (vs.length < 2) return 0;
  const pos = session.cage.positions;
  const tolSq = toleranceMm * toleranceMm;
  let pairs = 0;
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i]!;
    const ax = pos[3 * a]!, ay = pos[3 * a + 1]!, az = pos[3 * a + 2]!;
    for (let j = i + 1; j < vs.length; j++) {
      const b = vs[j]!;
      const dx = ax - pos[3 * b]!;
      const dy = ay - pos[3 * b + 1]!;
      const dz = az - pos[3 * b + 2]!;
      if (dx * dx + dy * dy + dz * dz <= tolSq) pairs++;
    }
  }
  return pairs;
}

/**
 * Formats SubD cage operation error strings using active locale keys (#1877).
 */
export function formatCageOpErrorMessage(raw: string): { title: string; hint: string } {
  const locale = loadStudioLocale();
  const cleaned = raw.replace(/^SubD:\s*/i, '').trim();
  const weldMatch = /^weld:\s*no two of the vertices are within\s*([0-9.]+)\s*mm/i.exec(cleaned);
  if (weldMatch) {
    return {
      title: studioT(locale, 'cage.op.notDone'),
      hint: studioT(locale, 'cage.error.weldNoPairs', { tol: weldMatch[1]! }),
    };
  }
  const mirrorMatch = /^mirror:\s*a face crosses the\s*([XYZ])\s*plane/i.exec(cleaned);
  if (mirrorMatch) {
    return {
      title: studioT(locale, 'cage.op.notDone'),
      hint: studioT(locale, 'cage.error.mirrorCrossesPlane', { axis: mirrorMatch[1]!.toUpperCase() }),
    };
  }
  return { title: studioT(locale, 'cage.op.notDone'), hint: cleaned };
}

/**
 * Runs a SubD cage op; for `extrude`, immediately offsets the new cap along its outward face normal
 * so the cage is valid manifold geometry on click (zero degenerate 0-height faces, #540) while keeping
 * one single Undo entry and leaving the gizmo ready for further drag or numeric refinement.
 * For `select-loop` on an open boundary edge, walks the full connected open boundary rim (`openRun`)
 * so `Fill (F)` is immediately ready on single-edge hole selections (#1877).
 * For `bridge` with 2 disjoint opposing faces selected, removes both caps and bridges their rims in
 * one single Undo entry (#2003).
 */
export function runCageOpWithInitialOffset(session: CageSession, op: CageOp, tolerance = 0.01): CageSession {
  if (op === 'select-loop' && session.sel.edges.length >= 1) {
    const [a, b] = session.sel.edges[0]!;
    const rim = openRun(session.cage, a, b);
    if (rim && rim.length > 1) {
      return {
        ...session,
        mode: 'edge',
        sel: {
          vertices: [],
          edges: rim.map(([u, v]) => [u, v] as [number, number]),
          faces: [],
        },
      };
    }
  }
  if (op === 'bridge' && canBridgeTwoSelectedFaces(session)) {
    const prevBoundary = new Set(
      validationOf(session).boundaryEdges.map(([a, b]) => (a < b ? `${a}:${b}` : `${b}:${a}`)),
    );
    const deleted = runOp(session, 'delete');
    const newBoundaryEdges = validationOf(deleted).boundaryEdges.filter(([a, b]) => {
      const k = a < b ? `${a}:${b}` : `${b}:${a}`;
      return !prevBoundary.has(k);
    });
    const bridgeEdges = newBoundaryEdges.length > 0 ? newBoundaryEdges : validationOf(deleted).boundaryEdges;
    const bridged = runOp(
      {
        ...deleted,
        mode: 'edge',
        sel: {
          vertices: [],
          edges: bridgeEdges.map(([a, b]) => [a, b] as [number, number]),
          faces: [],
        },
      },
      'bridge',
    );
    // Collapse the intermediate delete step into one single Undo entry pointing at the original session snapshot.
    return {
      ...bridged,
      undo: [...session.undo, { cage: session.cage, mirror: session.mirror, sel: session.sel }],
      redo: [],
    };
  }
  const next = runOp(session, op, tolerance);
  if (op !== 'extrude') return next;
  let dir: [number, number, number] = [0, 0, 1];
  try {
    dir = cageLocalDirection(next, 'face') as [number, number, number];
  } catch {
    dir = averageSelectedFaceNormal(next.cage, next.sel.faces) ?? [0, 0, 1];
  }
  try {
    const moved = dragged(next, scale(dir, INITIAL_EXTRUDE_OFFSET_MM), false);
    return { ...next, cage: moved.cage, sel: moved.sel };
  } catch {
    return next;
  }
}
type CageLoopDraft = { base: CageSession; value: string; error: string | null } & (
  { kind: 'insert' } | { kind: 'slide'; doc: StudioDoc; directions: ReturnType<typeof cageEdgeSlideDirections> }
);
export interface CageEditor {
  readonly session: CageSession | null;
  readonly previewActive: boolean;
  readonly dragging: boolean;
  readonly dragSettings: ReturnType<typeof useCageGizmo>['settings'];
  readonly transformDraft: { base: CageSession; input: CageTransformInput; error: string | null; pivot: readonly [number, number, number] | null } | null;
  readonly transformReady: boolean;
  previewTransform(input: CageTransformInput): void; applyTransform(): void; cancelTransform(): void;
  readonly insetDraft: { base: CageSession; value: string; error: string | null } | null;
  readonly insetReady: boolean;
  previewInset(value: string): void; applyInset(): void; cancelInset(): void;
  readonly bevelDraft: { base: CageSession; value: string; error: string | null } | null;
  readonly bevelReady: boolean;
  previewBevel(value: string): void; applyBevel(): void; cancelBevel(): void;
  readonly thickenDraft: { base: CageSession; input: CageThickenInput; error: string | null } | null;
  readonly thickenReady: boolean;
  previewThicken(input: CageThickenInput): void; applyThicken(): void; cancelThicken(): void;
  readonly flattenDraft: { base: CageSession; input: CageFlattenInput; error: string | null } | null;
  readonly flattenReady: boolean;
  previewFlatten(input: CageFlattenInput): void; applyFlatten(): void; cancelFlatten(): void;
  readonly loopDraft: CageLoopDraft | null;
  readonly loopReady: boolean;
  readonly loopStatus: string;
  beginSlide(): void; previewLoop(value: string): void; applyLoop(): void; cancelLoop(): void;
  readonly doneReadiness: { ok: boolean; reason: string };
  readonly selfIntersectionCount: number;
  begin(node: number, discardCurrent?: boolean): boolean;
  overlay: CageOverlay | null;
  pickDepth: 'front' | 'back';
  setPickDepth(depth: 'front' | 'back'): void;
  multiSelect: boolean;
  setMultiSelect(next: boolean): void;
  toggleMultiSelect(): void;
  selectBoundaryEdges(): number;
  notifyHint(title: string, hint: string): void;
  onPick(hit: CageHit | null, additive: boolean, grow?: 'loop' | 'ring'): void;
  onPickMany(hits: readonly CageHit[], additive: boolean): void;
  gizmo: TransformGizmo | null;
  /** The bodies to show: the edited node's body replaced by the preview or the exact body of the session's cage. */
  shown(bodies: BodyResult[]): BodyResult[];
  setMode(m: CageMode): void; toggleSmooth(): void; op(o: CageOp, tolerance?: number): void; setCreaseWeight(percent: number): void; undo(): void; redo(): void; done(options?: { readonly allowPendingPreview?: boolean }): boolean; cancel(): void;
  /** A key while editing: handled (true) or not. */
  onKey(e: KeyboardEvent, keymap?: KeymapPreferences): boolean;
  /** Milliseconds the last preview took (drag frames), for the panel. */
  previewMs: number | null;
}

export function useCageEditor(doc: StudioDoc, preview: (d: StudioDoc) => Promise<EvalResult>, commit: (next: StudioDoc) => void, fail: (title: string, hint: string, autoDismissMs?: number) => void): CageEditor {
  const [session, setSession] = useState<CageSession | null>(null);
  const [loopDraft, setLoopDraft] = useState<CageLoopDraft | null>(null);
  const [transformDraft, setTransformDraft] = useState<CageEditor['transformDraft']>(null);
  const [insetDraft, setInsetDraft] = useState<CageEditor['insetDraft']>(null);
  const [bevelDraft, setBevelDraft] = useState<CageEditor['bevelDraft']>(null);
  const [thickenDraft, setThickenDraft] = useState<CageEditor['thickenDraft']>(null);
  const [flattenDraft, setFlattenDraft] = useState<CageEditor['flattenDraft']>(null);
  const previewActive = !!loopDraft || !!transformDraft || !!insetDraft || !!bevelDraft || !!thickenDraft || !!flattenDraft;
  const slideSourceChanged = loopDraft?.kind === 'slide' && loopDraft.doc !== doc;
  const [pickDepth, setPickDepth] = useState<'front' | 'back'>('front');
  const [multiSelect, setMultiSelect] = useState(false);
  const from = useRef<ModelNode | null>(null);
  const sourceCurrent = !!session && doc.nodes[session.node] === from.current;
  const { gizmo, live, dragging, extruding, influence, isDragging, cancel: cancelDrag, reset: resetDrag, settings: dragSettings } = useCageGizmo(session, doc, sourceCurrent && !previewActive, setSession, fail);
  const [exact, setExact] = useState<{ of: CageSession; doc: StudioDoc; bodies: BodyResult[] } | null>(null);
  const [buildReceipt, setBuildReceipt] = useState<CageBuildReceipt<CageSession, StudioDoc> | null>(null);
  const selfIntersectionCount = useMemo(
    () => (session ? detectCageSelfIntersections(fullCage(session)) : 0),
    [session],
  );
  const exactReadiness = cageDoneReadiness(session, doc, dragging, buildReceipt, loadStudioLocale());
  const loopReady = !!loopDraft && !loopDraft.error && !slideSourceChanged && exactReadiness.ok;
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const withCage = useCallback((s: CageSession): StudioDoc => ({ ...doc, nodes: doc.nodes.map((node, i) => i === s.node && node.kind === 'subd' ? updateSubdCage(node, s.cage, s.mirror ?? undefined) : node) }), [doc]);
  // The exact body after each step. Pointer drafts leave the accepted session and its receipt intact.
  // (R4b: on its O9 lane — a newer step's build, or the session gone, makes an older reply stale, never shown.)
  const lanes = useMemo(() => new Lanes(), []);
  useEffect(() => {
    if (!session || !sourceCurrent || slideSourceChanged) return;
    let cancelled = false;
    setBuildReceipt({ session, doc, status: 'pending' });
    void lanes.run(CAGE_LANE, { revision: session.undo.length, source: `n${session.node}` }, () => preview(withCage(session))).then(r => {
      if (cancelled || r.stale) return;
      if (r.result.ok) {
        setExact({ of: session, doc, bodies: r.result.bodies });
        setBuildReceipt({ session, doc, status: 'success' });
      } else {
        setBuildReceipt({
          session,
          doc,
          status: 'error',
          reason: studioT(loadStudioLocale(), 'cage.error.buildFailed', {
            detail: `${r.result.error.title}. ${r.result.error.hint}`,
          }),
        });
      }
    }).catch(error => {
      if (!cancelled) setBuildReceipt({ session, doc, status: 'error', reason: `${error instanceof Error ? error.message : String(error)}. Adjust the cage or use Cage Undo; the draft has not been applied.` });
    });
    return () => { cancelled = true; lanes.cancel(CAGE_LANE); };
  }, [session, doc, sourceCurrent, slideSourceChanged, withCage, preview, lanes]);

  // The node the session began on. The part changed under it (a new part, a file opened, the agent's edit): the
  // session ends with nothing written, and says so — Done would write over the change (D84).
  useEffect(() => {
    if (!session) return;
    if (doc.nodes[session.node] !== from.current) {
      cancelDrag(); setLoopDraft(null); setTransformDraft(null); setInsetDraft(null); setBevelDraft(null); setThickenDraft(null); setFlattenDraft(null); setSession(null); setExact(null); setBuildReceipt(null); from.current = null;
      fail('Cage edit ended', 'The part changed while its cage was being edited; nothing was written. Edit the cage again.');
    } else if (slideSourceChanged) {
      setSession(loopDraft.base); setLoopDraft(null);
    }
  }, [doc, session, fail, loopDraft, slideSourceChanged, cancelDrag]);

  useEffect(() => {
    if (loopDraft?.kind !== 'slide' || slideSourceChanged || session === loopDraft.base
      || !buildReceipt || buildReceipt.session !== session || buildReceipt.doc !== doc || buildReceipt.status !== 'error') return;
    setSession(loopDraft.base);
    setLoopDraft({ ...loopDraft, error: buildReceipt.reason ?? 'This slide could not be evaluated.' });
  }, [loopDraft, slideSourceChanged, session, buildReceipt, doc]);

  const begin = useCallback((node: number, discardCurrent = false) => {
    const n = doc.nodes[node];
    const policy = cageBeginPolicy(node, n, session, from.current, discardCurrent);
    if (policy === 'refuse' || n?.kind !== 'subd') return false;
    if (policy === 'keep') return true;
    from.current = n;
    resetDrag(); setPickDepth('front'); setMultiSelect(false); setLoopDraft(null); setTransformDraft(null); setInsetDraft(null); setBevelDraft(null); setThickenDraft(null); setFlattenDraft(null);
    setSession(startSession(node, n.cage, n.mirror)); setExact(null); setBuildReceipt(null); return true;
  }, [doc.nodes, session, resetDrag]);
  const guard = useCallback((f: (s: CageSession) => CageSession) => {
    if (previewActive) return;
    cancelDrag();
    setSession(s => {
      if (!s) return s;
      try { return f(s); } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const formatted = formatCageOpErrorMessage(msg);
        fail(formatted.title, formatted.hint);
        return s;
      }
    });
  }, [fail, previewActive, cancelDrag]);

  const beginSlide = useCallback(() => {
    if (!session || previewActive || isDragging() || doc.nodes[session.node] !== from.current) return;
    try {
      const directions = cageEdgeSlideDirections(session);
      setLoopDraft({ kind: 'slide', base: session, doc, directions, value: '0', error: null });
    } catch (error) {
      fail('Cannot slide loop', error instanceof Error ? error.message.replace(/^SubD: /, '') : String(error));
    }
  }, [session, doc, previewActive, isDragging, fail]);
  const previewLoop = useCallback((value: string) => {
    const base = loopDraft?.base ?? session;
    if (!base || isDragging() || transformDraft || insetDraft || bevelDraft || thickenDraft || flattenDraft || slideSourceChanged) return;
    const result = loopDraft?.kind === 'slide' ? previewCageSlide(base, value) : previewCageLoop(base, value);
    setLoopDraft({ ...(loopDraft ?? { kind: 'insert', base }), value, error: result.error });
    setSession(result.session);
  }, [loopDraft, session, isDragging, transformDraft, insetDraft, bevelDraft, thickenDraft, flattenDraft, slideSourceChanged]);
  const cancelLoop = useCallback(() => { if (loopDraft) { setSession(loopDraft.base); setLoopDraft(null); } }, [loopDraft]);
  const applyLoop = useCallback(() => {
    if (loopReady) setLoopDraft(null);
  }, [loopReady]);

  const previewTransform = useCallback((input: CageTransformInput) => {
    const base = transformDraft?.base ?? session;
    if (!base || isDragging() || loopDraft || insetDraft || bevelDraft || thickenDraft || flattenDraft) return;
    const result = previewCageTransform(base, input);
    setTransformDraft({ base, input, error: result.error, pivot: result.pivot }); setSession(result.session);
  }, [transformDraft, session, isDragging, loopDraft, insetDraft, bevelDraft, thickenDraft, flattenDraft]);
  const cancelTransform = useCallback(() => { if (transformDraft) { setSession(transformDraft.base); setTransformDraft(null); } }, [transformDraft]);
  const applyTransform = useCallback(() => {
    if (transformDraft && !transformDraft.error && exactReadiness.ok) setTransformDraft(null);
  }, [transformDraft, exactReadiness.ok]);

  const previewInset = useCallback((value: string) => {
    const base = insetDraft?.base ?? session;
    if (!base || isDragging() || loopDraft || transformDraft || bevelDraft || thickenDraft || flattenDraft) return;
    const result = previewCageInset(base, value);
    setInsetDraft({ base, value, error: result.error }); setSession(result.session);
  }, [insetDraft, session, isDragging, loopDraft, transformDraft, bevelDraft, thickenDraft, flattenDraft]);
  const cancelInset = useCallback(() => { if (insetDraft) { setSession(insetDraft.base); setInsetDraft(null); } }, [insetDraft]);
  const applyInset = useCallback(() => {
    if (insetDraft && !insetDraft.error && exactReadiness.ok) setInsetDraft(null);
  }, [insetDraft, exactReadiness.ok]);

  const previewBevel = useCallback((value: string) => {
    const base = bevelDraft?.base ?? session;
    if (!base || isDragging() || loopDraft || transformDraft || insetDraft || thickenDraft || flattenDraft) return;
    const result = previewCageBevel(base, value);
    setBevelDraft({ base, value, error: result.error }); setSession(result.session);
  }, [bevelDraft, session, isDragging, loopDraft, transformDraft, insetDraft, thickenDraft, flattenDraft]);
  const cancelBevel = useCallback(() => { if (bevelDraft) { setSession(bevelDraft.base); setBevelDraft(null); } }, [bevelDraft]);
  const applyBevel = useCallback(() => {
    if (bevelDraft && !bevelDraft.error && exactReadiness.ok) setBevelDraft(null);
  }, [bevelDraft, exactReadiness.ok]);

  const previewThicken = useCallback((input: CageThickenInput) => {
    const base = thickenDraft?.base ?? session;
    if (!base || isDragging() || loopDraft || transformDraft || insetDraft || bevelDraft || flattenDraft) return;
    const result = previewCageThicken(base, input);
    setThickenDraft({ base, input, error: result.error }); setSession(result.session);
  }, [thickenDraft, session, isDragging, loopDraft, transformDraft, insetDraft, bevelDraft, flattenDraft]);
  const cancelThicken = useCallback(() => { if (thickenDraft) { setSession(thickenDraft.base); setThickenDraft(null); } }, [thickenDraft]);
  const applyThicken = useCallback(() => {
    if (thickenDraft && !thickenDraft.error && exactReadiness.ok) setThickenDraft(null);
  }, [thickenDraft, exactReadiness.ok]);

  const previewFlatten = useCallback((input: CageFlattenInput) => {
    const base = flattenDraft?.base ?? session;
    if (!base || isDragging() || loopDraft || transformDraft || insetDraft || bevelDraft || thickenDraft) return;
    const result = previewCageFlatten(base, input);
    setFlattenDraft({ base, input, error: result.error }); setSession(result.session);
  }, [flattenDraft, session, isDragging, loopDraft, transformDraft, insetDraft, bevelDraft, thickenDraft]);
  const cancelFlatten = useCallback(() => { if (flattenDraft) { setSession(flattenDraft.base); setFlattenDraft(null); } }, [flattenDraft]);
  const applyFlatten = useCallback(() => {
    if (flattenDraft && !flattenDraft.error && exactReadiness.ok) setFlattenDraft(null);
  }, [flattenDraft, exactReadiness.ok]);

  // (A move keeps the topology: the session's validation stands; an extrusion's is the dragged cage's.)
  const baseValidation = useMemo(() => session ? validationOf(session) : null, [session]);
  const overlay = useMemo((): CageOverlay | null => live ? { cage: live.cage, mode: live.mode, pickDepth, multiSelect, sel: live.sel, validation: extruding ? validationOf(live) : baseValidation!, influence, mirrored: live.mirror ? (() => { const full = mirrorCage(live.cage, live.mirror); return { positions: [...full.positions], faces: full.faces.slice(live.cage.faces.length).map(f => [...f]) } as never; })() : null } : null, [live, extruding, influence, baseValidation, pickDepth, multiSelect]);

  // The body while dragged, or in Box mode: triangles straight from the cage (or its quick limit preview).
  const quick = useMemo(() => {
    if (!live || (live === session && live.smooth && (exact?.of === session && exact.doc === doc))) return null;
    const t0 = performance.now(), t = previewTriangles(fullCage(live), live.smooth), mesh = triangleMesh(t.positions, t.indices, t.normals, `n${live.node}.cage`);
    return { mesh, ms: performance.now() - t0 };
  }, [live, exact, session, doc]);
  useEffect(() => { if (quick) setPreviewMs(ms => ms !== null && Math.abs(ms - quick.ms) < 0.05 ? ms : quick.ms); }, [quick]);
  const shown = useCallback((bodies: BodyResult[]): BodyResult[] => {
    if (!session) return bodies;
    if (quick) return bodies.map(b => refOf(b).node === session.node ? { ...b, mesh: quick.mesh } : b);
    return (exact?.of === session && exact.doc === doc) ? exact.bodies : bodies;
  }, [session, quick, exact, doc]);

  const setMode = useCallback((mode: CageMode) => guard(s => s.mode === mode ? s : { ...s, mode, sel: { vertices: [], edges: [], faces: [] } }), [guard]);
  const toggleSmooth = useCallback(() => guard(s => ({ ...s, smooth: !s.smooth })), [guard]);
  const doneReadiness = previewActive
    ? { ok: false, reason: 'Apply or cancel the cage preview first.' }
    : selfIntersectionCount > 0
      ? { ok: false, reason: studioT(loadStudioLocale(), 'cage.selfIntersectionNotice', { count: selfIntersectionCount }) }
      : exactReadiness;
  const done = useCallback((options?: { readonly allowPendingPreview?: boolean }): boolean => {
    if (!session) return false;
    const locale = loadStudioLocale();
    if (previewActive) { fail(studioT(locale, 'cage.error.previewActiveTitle'), studioT(locale, 'cage.error.previewActiveHint')); return false; }
    if (doc.nodes[session.node] !== from.current) { fail(studioT(locale, 'cage.error.sourceChangedTitle'), studioT(locale, 'cage.error.sourceChangedHint')); return false; }
    const readiness = cageDoneReadiness(session, doc, isDragging(), buildReceipt, locale);
    const pendingOnly = !readiness.ok
      && Boolean(options?.allowPendingPreview)
      && !isDragging()
      && (!buildReceipt || buildReceipt.status === 'pending' || buildReceipt.session !== session || buildReceipt.doc !== doc);
    if (!readiness.ok && !pendingOnly) { fail(studioT(locale, 'cage.error.notAppliedTitle'), readiness.reason); return false; }
    const v = validationOf(session);
    if (!v.valid) {
      fail(
        studioT(locale, 'cage.error.nonManifoldTitle'),
        studioT(locale, 'cage.error.nonManifoldHint', { edges: v.nonManifoldEdges.length, vertices: v.nonManifoldVertices.length }),
      );
      return false;
    }
    const crossings = detectCageSelfIntersections(fullCage(session));
    if (crossings > 0) {
      fail(
        studioT(locale, 'cage.selfIntersectionTitle'),
        studioT(locale, 'cage.selfIntersectionWarn', { count: crossings }),
      );
      return false;
    }
    const stepCount = session.undo.length;
    // (The session ends before the document changes: the change is its own.)
    cancelDrag(); setLoopDraft(null); setTransformDraft(null); setInsetDraft(null); setBevelDraft(null); setThickenDraft(null); setFlattenDraft(null); setSession(null); setExact(null); setBuildReceipt(null); from.current = null;
    if (stepCount) {
      commit(withCage(session));
      fail(
        studioT(locale, 'cage.toast.doneTitle'),
        studioT(locale, 'cage.toast.doneHint', { steps: stepCount }),
        2400,
      );
    }
    return true;
  }, [session, doc, isDragging, buildReceipt, commit, withCage, fail, previewActive, cancelDrag]);
  const cancel = useCallback(() => { cancelDrag(); setLoopDraft(null); setTransformDraft(null); setInsetDraft(null); setBevelDraft(null); setThickenDraft(null); setFlattenDraft(null); setSession(null); setExact(null); setBuildReceipt(null); from.current = null; }, [cancelDrag]);
  const selectBoundaryEdges = useCallback((): number => {
    if (!session || previewActive) return 0;
    const v = validationOf(session);
    if (v.boundaryEdges.length === 0) {
      const locale = loadStudioLocale();
      fail(
        studioT(locale, 'cage.op.selectBoundaryEdges'),
        studioT(locale, 'cage.op.selectBoundaryEdgesNone'),
      );
      return 0;
    }
    guard(selectCageBoundaryEdges);
    return v.boundaryEdges.length;
  }, [session, previewActive, fail, guard]);
  const toggleMultiSelect = useCallback(() => setMultiSelect(prev => !prev), []);
  const onPickMany = useCallback((hits: readonly CageHit[], additive: boolean) => {
    guard(s => applyCageBoxSelection(s, hits, additive));
  }, [guard]);
  const onKey = useCallback((e: KeyboardEvent, keymap: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES): boolean => {
    if (!session) return false;
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    if (previewActive) {
      if (e.key === 'Escape') { e.preventDefault(); if (loopDraft) cancelLoop(); else if (transformDraft) cancelTransform(); else if (bevelDraft) cancelBevel(); else if (thickenDraft) cancelThicken(); else if (flattenDraft) cancelFlatten(); else cancelInset(); return true; }
      if (typing && !((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's')) return false;
      e.preventDefault(); return true;
    }
    if (typing) return false;
    if (e.key === 'Enter') { e.preventDefault(); done(); return true; }
    // Handle `Shift+B` (`select.boundaryEdges`) with `event.code` so Korean IME works identically (#2003).
    if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && (e.code === 'KeyB' || e.key.toLowerCase() === 'b')) {
      e.preventDefault();
      selectBoundaryEdges();
      return true;
    }
    // (Esc clears the pick; with nothing picked it leaves — but not by throwing steps away: those need Cancel or Done, D84.)
    if (e.key === 'Escape') {
      if (isDragging()) { e.preventDefault(); cancelDrag(); }
      else if (session.sel.vertices.length || session.sel.edges.length || session.sel.faces.length) guard(s => ({ ...s, sel: { vertices: [], edges: [], faces: [] } }));
      else if (session.undo.length) {
        const locale = loadStudioLocale();
        fail(studioT(locale, 'cage.error.stillEditingTitle'), studioT(locale, 'cage.error.stillEditingHint', { steps: session.undo.length }));
      }
      else cancel();
      return true;
    }
    const subdSelectionKinds: ('vertex' | 'edge' | 'face')[] = [];
    if (session.sel.vertices.length) subdSelectionKinds.push('vertex');
    if (session.sel.edges.length) subdSelectionKinds.push('edge');
    if (session.sel.faces.length) subdSelectionKinds.push('face');
    const subdCtx: StudioCommandContext = {
      mode: 'subd',
      hasSelection: subdSelectionKinds.length > 0,
      selectionKinds: subdSelectionKinds,
      typing: false,
      activeCommand: false,
      measurementActive: false,
      paletteOpen: false,
      dialogBlocked: false,
    };
    const subdCommandToOp: Readonly<Partial<Record<StudioCommandId, CageOp>>> = {
      'subd.extrude': 'extrude',
      'subd.insertLoop': 'insert-loop',
      'subd.bridge': 'bridge',
      'subd.fill': 'fill',
      'subd.weld': 'weld',
      'subd.crease': 'crease',
      'subd.delete': 'delete',
    };
    const subdIds = new Set<StudioCommandId>([
      'subd.mode.vertex', 'subd.mode.edge', 'subd.mode.face',
      'subd.toggleSmooth', 'subd.extrude', 'subd.insertLoop', 'subd.bridge', 'subd.fill', 'subd.weld', 'subd.crease', 'subd.delete',
    ]);
    const matched = resolveKeyEventToCommand(e, subdCtx, keymap, subdIds);
    if (matched === 'subd.mode.vertex') { setMode('vertex'); return true; }
    if (matched === 'subd.mode.edge') { setMode('edge'); return true; }
    if (matched === 'subd.mode.face') { setMode('face'); return true; }
    if (matched === 'subd.toggleSmooth') { e.preventDefault(); toggleSmooth(); return true; }
    const op = matched ? subdCommandToOp[matched] : undefined;
    if (op) { e.preventDefault(); if (op === 'insert-loop') previewLoop('0.5'); else guard(s => runCageOpWithInitialOffset(s, op)); return true; }
    return false;
  }, [session, done, cancel, guard, fail, previewActive, loopDraft, transformDraft, bevelDraft, thickenDraft, flattenDraft, cancelLoop, cancelTransform, cancelBevel, cancelThicken, cancelFlatten, cancelInset, previewLoop, isDragging, cancelDrag, toggleSmooth, setMode, selectBoundaryEdges]);

  return {
    session, previewActive, dragging, dragSettings, doneReadiness, selfIntersectionCount, begin, overlay, gizmo, shown, previewMs, pickDepth, setPickDepth,
    multiSelect, setMultiSelect, toggleMultiSelect, selectBoundaryEdges, notifyHint: fail,
    insetDraft, insetReady: !!insetDraft && !insetDraft.error && exactReadiness.ok, previewInset, applyInset, cancelInset,
    bevelDraft, bevelReady: !!bevelDraft && !bevelDraft.error && exactReadiness.ok, previewBevel, applyBevel, cancelBevel,
    thickenDraft, thickenReady: !!thickenDraft && !thickenDraft.error && exactReadiness.ok, previewThicken, applyThicken, cancelThicken,
    flattenDraft, flattenReady: !!flattenDraft && !flattenDraft.error && exactReadiness.ok, previewFlatten, applyFlatten, cancelFlatten,
    transformDraft, transformReady: !!transformDraft && !transformDraft.error && exactReadiness.ok, previewTransform, applyTransform, cancelTransform,
    loopDraft, loopStatus: exactReadiness.reason, loopReady, beginSlide, previewLoop, applyLoop, cancelLoop,
    onPick: (hit, additive, grow) => guard(s => select(s, hit, additive, grow)),
    onPickMany,
    setMode, toggleSmooth,
    op: (o, tolerance) => {
      if (previewActive) return;
      if (o === 'insert-loop') {
        previewLoop('0.5');
        return;
      }
      if (o === 'subdivide') {
        guard(s => {
          const before = s.cage.faces.length;
          const next = runCageOpWithInitialOffset(s, o, tolerance);
          const after = next.cage.faces.length;
          if (after !== before) {
            const locale = loadStudioLocale();
            fail(
              studioT(locale, 'cage.toast.subdividedTitle'),
              studioT(locale, 'cage.toast.subdividedHint', { before, after }),
              2400,
            );
          }
          return next;
        });
        return;
      }
      guard(s => runCageOpWithInitialOffset(s, o, tolerance));
    },
    setCreaseWeight: percent => { if (previewActive) return; guard(s => applyCreaseWeight(s, percent)); },
    undo: () => guard(undoSession), redo: () => guard(redoSession),
    done, cancel, onKey,
  };
}
