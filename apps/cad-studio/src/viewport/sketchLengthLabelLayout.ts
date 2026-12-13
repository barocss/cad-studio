import { useLayoutEffect, useMemo, useRef, type MouseEvent, type PointerEvent } from 'react';
import type { Polygon } from '@barocss/cad-model/sketch/rules';
import type { SketchState } from '@barocss/cad-model/sketch/types';
import { getExportedBezierSpans } from '../sketch/canvasVectorNetwork';

type XY = [number, number];
type LabelPointer = PointerEvent<SVGGElement>;

export interface SketchLengthLabel {
  shape: Polygon;
  index: number;
  normal: XY;
  pixelsPerMillimeter: number;
  automatic: number;
}

interface Press {
  pointerId: number;
  target: SVGGElement;
  label: SketchLengthLabel;
  start: XY;
  initial: number | undefined;
  preview: number | undefined;
  moved: boolean;
}

/** A viewport-only layout for one sketch editing session. Offsets are in millimetres. */
function createSketchLengthLabelLayout(redraw: () => void) {
  const offsets = new Map<string, number>();
  // An unfinished document may have local outlines before they receive side IDs.
  // The H/V record survives dimension edits but changes with outline topology.
  const localOffsets = new WeakMap<object, Map<number, number>>();
  const clicks = new WeakMap<SVGGElement, { moved: boolean; blocked: boolean }>();
  let press: Press | null = null;

  function read({ shape, index }: SketchLengthLabel) {
    const id = shape.ids?.[index];
    return id ? offsets.get(id) : localOffsets.get(shape.hv ?? shape)?.get(index);
  }

  function write({ shape, index }: SketchLengthLabel, offset: number | undefined) {
    const id = shape.ids?.[index];
    if (id) {
      if (offset === undefined) offsets.delete(id);
      else offsets.set(id, offset);
    } else {
      const owner = shape.hv ?? shape;
      if (offset === undefined) localOffsets.get(owner)?.delete(index);
      else {
        const positions = localOffsets.get(owner) ?? new Map<number, number>();
        positions.set(index, offset);
        localOffsets.set(owner, positions);
      }
    }
  }

  function update(event: LabelPointer, active: Press) {
    const dx = event.clientX - active.start[0], dy = event.clientY - active.start[1];
    if (!active.moved && Math.hypot(dx, dy) < 4) return;
    active.moved = true;
    const { automatic, normal, pixelsPerMillimeter } = active.label;
    const travel = dx * normal[0] + dy * normal[1];
    const offset = Math.abs(travel) < 0.01 ? active.initial : (active.initial ?? automatic) + travel / pixelsPerMillimeter;
    if (offset === active.preview || (offset !== undefined && !Number.isFinite(offset))) return;
    active.preview = offset;
    redraw();
  }

  function end(active: Press, cancelled: boolean) {
    const state = clicks.get(active.target) ?? { moved: false, blocked: false };
    state.moved = active.moved || cancelled;
    clicks.set(active.target, state);
    press = null;
    if (active.target.hasPointerCapture(active.pointerId)) active.target.releasePointerCapture(active.pointerId);
    if (cancelled && active.target.isConnected && active.preview !== active.initial) redraw();
  }

  return {
    position(label: SketchLengthLabel) {
      return press?.label.shape === label.shape && press.label.index === label.index ? press.preview : read(label);
    },
    reset(label: SketchLengthLabel) {
      write(label, undefined);
      redraw();
    },
    cancel() {
      if (!press) return false;
      end(press, true);
      return true;
    },
    handlers(label: SketchLengthLabel, select: () => void, edit: () => void) {
      return {
        onPointerDown(event: LabelPointer) {
          event.stopPropagation();
          event.preventDefault();
          if (event.button !== 0 || !event.isPrimary || press) return;
          const target = event.currentTarget;
          target.setPointerCapture(event.pointerId);
          const initial = read(label);
          press = { pointerId: event.pointerId, target, label, start: [event.clientX, event.clientY], initial, preview: initial, moved: false };
        },
        onPointerMove(event: LabelPointer) {
          if (press?.pointerId === event.pointerId) update(event, press);
        },
        onPointerUp(event: LabelPointer) {
          if (press?.pointerId !== event.pointerId) return;
          const active = press;
          update(event, active);
          if (active.moved && active.initial !== active.preview) write(active.label, active.preview);
          end(active, false);
          if (!active.moved) select();
        },
        onPointerCancel(event: LabelPointer) {
          if (press?.pointerId === event.pointerId) end(press, true);
        },
        onLostPointerCapture(event: LabelPointer) {
          if (press?.pointerId === event.pointerId) end(press, true);
        },
        onClick(event: MouseEvent<SVGGElement>) {
          const state = clicks.get(event.currentTarget);
          if (state) state.blocked = state.moved || (event.detail > 1 && state.blocked);
        },
        onDoubleClick(event: MouseEvent<SVGGElement>) {
          event.stopPropagation();
          if (!clicks.get(event.currentTarget)?.blocked) edit();
        },
      };
    },
  };
}

export interface LabelScreenBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Pure screen-space auto-label collision culler & minimum-segment-length guard (#111).
 * Prevents stacked micro-length badges (`1.2 / 3.5 / 2.4 / 0.9`) from exploding over dense curves
 * while allowing explicit driving dimensions and hovered edges (`forceShow = true`) to always show.
 */
export function createScreenLabelCuller(minSegmentPx = 28, padPx = 4) {
  const placed: LabelScreenBox[] = [];
  const collides = (box: LabelScreenBox): boolean =>
    placed.some(
      other =>
        box.x - padPx < other.x + other.width &&
        other.x - padPx < box.x + box.width &&
        box.y - padPx < other.y + other.height &&
        other.y - padPx < box.y + box.height,
    );
  return {
    collides,
    reserve(box: LabelScreenBox): void {
      placed.push(box);
    },
    tryPlace(box: LabelScreenBox, segmentLengthPx?: number, forceShow = false): boolean {
      if (!forceShow && segmentLengthPx !== undefined && segmentLengthPx < minSegmentPx) {
        return false;
      }
      if (!forceShow && collides(box)) {
        return false;
      }
      placed.push(box);
      return true;
    },
    placedCount(): number {
      return placed.length;
    },
  };
}

/**
 * Classify smooth curve interior join vertices and sub-segment edges on a `Polygon` (#111):
 * - Biarc interior joins (`tangents` between two curved arcs)
 * - `fromSpline` smooth curves
 * - Dense smooth curve tessellations (interior angle > 155° with > 6 points)
 * Used by `sketchOverlay.tsx` so smooth curves show ONLY real anchor vertices (0 fake blue dots)
 * and 0 micro-segment length/radius badges.
 */
export function classifySmoothPolygonCurveVertices(poly: Polygon): {
  readonly interiorVertices: ReadonlySet<number>;
  readonly curveArcEdges: ReadonlySet<number>;
} {
  const interiorVertices = new Set<number>();
  const curveArcEdges = new Set<number>();
  const n = poly.points.length;
  if (n < 3) return { interiorVertices, curveArcEdges };

  if (poly.fromSpline) {
    for (let i = 0; i < n; i++) {
      interiorVertices.add(i);
      curveArcEdges.add(i);
    }
    return { interiorVertices, curveArcEdges };
  }

  const bezierSpans = getExportedBezierSpans(poly);
  if (bezierSpans) {
    for (const span of bezierSpans) {
      const end = span.endVertexIdx === 0 ? n : span.endVertexIdx;
      for (let k = span.startVertexIdx; k < end; k++) {
        curveArcEdges.add(k);
        if (k > span.startVertexIdx) interiorVertices.add(k);
      }
    }
  }

  const bulges = poly.bulges ?? [];
  for (const j of poly.tangents ?? []) {
    if (j < 0 || j >= n) continue;
    const prevEdge = (j - 1 + n) % n;
    const prevBulge = Math.abs(bulges[prevEdge] ?? 0);
    const nextBulge = Math.abs(bulges[j] ?? 0);
    if (prevBulge > 1e-4 && nextBulge > 1e-4) {
      interiorVertices.add(j);
      curveArcEdges.add(prevEdge);
      curveArcEdges.add(j);
    }
  }

  if (n > 6) {
    for (let i = 0; i < n; i++) {
      const prev = poly.points[(i - 1 + n) % n];
      const cur = poly.points[i];
      const next = poly.points[(i + 1) % n];
      const ax = prev[0] - cur[0], ay = prev[1] - cur[1];
      const bx = next[0] - cur[0], by = next[1] - cur[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 1e-4 || lb < 1e-4) continue;
      const cosAng = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
      const deg = (Math.acos(cosAng) * 180) / Math.PI;
      if (deg > 155) {
        interiorVertices.add(i);
        curveArcEdges.add((i - 1 + n) % n);
        curveArcEdges.add(i);
      }
    }
  }

  return { interiorVertices, curveArcEdges };
}

export type SketchLengthLabelLayout = ReturnType<typeof createSketchLengthLabelLayout>;

export function useSketchLengthLabelLayout(sketch: SketchState | null, redraw: () => void): SketchLengthLabelLayout {
  const { plane, editNode, shape, tool, editDim } = sketch ?? {};
  // Each start or reopen creates a plane object. Its identity spans draft changes.
  const layout = useMemo(() => createSketchLengthLabelLayout(redraw), [redraw, plane, editNode]);
  const activeLayout = useRef(layout);
  useLayoutEffect(() => {
    activeLayout.current = layout;
    // A changed interaction owner cancels the pointer without saving its preview.
    return () => { layout.cancel(); };
  }, [layout, shape, tool, editDim]);

  useLayoutEffect(() => {
    let consumedEscape = false;
    const cancel = () => { activeLayout.current.cancel(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!event.repeat) consumedEscape = activeLayout.current.cancel();
      if (!consumedEscape) return;
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    // Register before Studio's passive Escape handlers. Keep the order on sketch changes.
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
    };
  }, []);

  return layout;
}
