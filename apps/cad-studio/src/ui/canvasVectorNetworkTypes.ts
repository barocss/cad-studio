import { arcOf, type P2, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import { type CanvasCornerTarget, type CanvasVectorNetwork } from '../sketch/canvasVectorNetwork';
import { type Bounds2D, type TransformHandleId } from '../sketch/sketch2dTransform';
import { type CornerEditableRectShape } from '../sketch/sketchUxV2';


export type DragState =
  | {
      readonly kind: 'pen-drag';
      readonly anchor: P2;
      readonly placedVertexId: string;
      readonly createdSegmentId: string | null;
      readonly dragged: boolean;
    }
  | {
      readonly kind: 'tangent';
      readonly segmentId: string;
      readonly end: 'start' | 'end';
      readonly startClient: readonly [number, number];
      moved: boolean;
    }
  | {
      readonly kind: 'vertex';
      readonly vertexId: string;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly pointerType?: string;
      moved: boolean;
    }
  | {
      readonly kind: 'segment-move';
      readonly segmentIds: readonly string[];
      readonly baseNetwork: CanvasVectorNetwork;
      readonly startWorld: P2;
      readonly startClient: readonly [number, number];
      moved: boolean;
    }
  | { readonly kind: 'bend'; readonly segmentId: string; readonly altKey: boolean }
  | {
      readonly kind: 'cmd-segment';
      readonly segmentId: string;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly altKey: boolean;
    }
  | {
      readonly kind: 'corner';
      readonly target: CanvasCornerTarget;
      readonly basePolygon: Polygon;
      readonly vertexIndex: number;
      readonly allHandleIndices: readonly number[];
      readonly selectedVertexIndices: readonly number[];
      readonly vertex: P2;
      readonly maxRadius: number;
      readonly maxAllRadius: number;
      readonly startClient: readonly [number, number];
      moved: boolean;
    }
  | {
      readonly kind: 'shape-move';
      readonly startPt: P2;
      readonly baseShapes: readonly SketchShape[];
      readonly movingIndices: readonly number[];
      readonly plainClickIndex?: number;
      readonly altDuplicated: boolean;
      readonly moved: boolean;
      readonly lastDx: number;
      readonly lastDy: number;
    }
  | {
      readonly kind: 'marquee';
      readonly startPt: P2;
      readonly currentPt: P2;
      readonly additive: boolean;
      readonly baseSelection: readonly number[];
    }
  | {
      readonly kind: 'shape-scale';
      readonly handle: TransformHandleId;
      readonly baseBox: Bounds2D;
      readonly baseShapes: readonly SketchShape[];
      readonly indices: readonly number[];
      readonly lastScaleX: number;
      readonly lastScaleY: number;
    }
  | {
      readonly kind: 'shape-rotate';
      readonly center: P2;
      readonly startAngleDeg: number;
      readonly currentDeltaDeg: number;
      readonly baseShapes: readonly SketchShape[];
      readonly indices: readonly number[];
    }
  | {
      readonly kind: 'circle-center';
      readonly shapeIndex: number;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly baseShapes: readonly SketchShape[];
      moved: boolean;
    }
  | {
      readonly kind: 'circle-cardinal';
      readonly shapeIndex: number;
      readonly cardinalIndex: 0 | 1 | 2 | 3;
      readonly circle: Extract<SketchShape, { kind: 'circle' }>;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly baseShapes: readonly SketchShape[];
      moved: boolean;
    }
  | {
      readonly kind: 'slot-end';
      readonly shapeIndex: number;
      readonly end: 'a' | 'b';
      readonly slot: Extract<SketchShape, { kind: 'slot' }>;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'slot-radius';
      readonly shapeIndex: number;
      readonly slot: Extract<SketchShape, { kind: 'slot' }>;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'pattern-pivot';
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startCenter: P2;
      moved: boolean;
    }
  | {
      readonly kind: 'offset-drag';
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startDistance: number;
      moved: boolean;
    }
  | {
      readonly kind: 'pattern-dx' | 'pattern-dy';
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startSpacing: number;
      moved: boolean;
    }
  | {
      readonly kind: 'rect-corner';
      readonly shapeIndex: number;
      readonly cornerIndex: 0 | 1 | 2 | 3;
      readonly cornerPoint: P2;
      readonly inwardBisector: P2;
      readonly maxRadius: number;
      readonly baseRect: CornerEditableRectShape;
      readonly baseShapes: readonly SketchShape[];
    }
  | {
      readonly kind: 'pencil-draw';
      readonly points: P2[];
    }
  | {
      readonly kind: 'regular-polygon-draw';
      readonly center: P2;
      current: P2;
      readonly sides: number;
    }
  | {
      readonly kind: 'smart-gap';
      readonly axis: 'horizontal' | 'vertical';
      readonly handleIndex: number;
      readonly startGapMm: number;
      readonly startPt: P2;
      readonly orderedShapeIndices: readonly number[];
      readonly baseShapes: readonly SketchShape[];
      readonly currentGapMm: number;
    }
  | {
      readonly kind: 'ellipse-center';
      readonly shapeIndex: number;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly baseShapes: readonly SketchShape[];
      moved: boolean;
    }
  | {
      readonly kind: 'ellipse-rx';
      readonly shapeIndex: number;
      readonly sign: 1 | -1;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly baseShapes: readonly SketchShape[];
      moved: boolean;
    }
  | {
      readonly kind: 'ellipse-ry';
      readonly shapeIndex: number;
      readonly sign: 1 | -1;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly baseShapes: readonly SketchShape[];
      moved: boolean;
    }
  | {
      readonly kind: 'spline-fit';
      readonly shapeIndex: number;
      readonly fitIndex: number;
      readonly startClient: readonly [number, number];
      readonly startWorld: P2;
      readonly startPos: P2;
      readonly baseShapes: readonly SketchShape[];
      moved: boolean;
    };

export const TRANSFORM_HANDLE_CURSOR: Readonly<Record<TransformHandleId, string>> = Object.freeze({
  nw: 'cursor-nwse-resize',
  n: 'cursor-ns-resize',
  ne: 'cursor-nesw-resize',
  e: 'cursor-ew-resize',
  se: 'cursor-nwse-resize',
  s: 'cursor-ns-resize',
  sw: 'cursor-nesw-resize',
  w: 'cursor-ew-resize',
});

export const ORIGIN_BOX: Bounds2D = Object.freeze({
  minX: 0,
  minY: 0,
  maxX: 0,
  maxY: 0,
  cx: 0,
  cy: 0,
  width: 0,
  height: 0,
});

export type InlineDimEditorState =
  | {
      readonly kind: 'segment';
      readonly segmentId: string;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'arc-radius';
      readonly segmentId: string;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'slot-length';
      readonly shapeIndex: number;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'slot-radius';
      readonly shapeIndex: number;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    }
  | {
      readonly kind: 'circle-diameter';
      readonly shapeIndex: number;
      readonly worldAnchor: P2;
      readonly value: string;
      readonly error: string | null;
    };

export function ringToProjectedPoints(ring: readonly P2[], project: (pt: P2) => readonly [number, number]): string {
  return ring
    .map(pt => {
      const [sx, sy] = project(pt);
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join(' ');
}

export function segmentToProjectedPath(
  net: CanvasVectorNetwork,
  seg: CanvasVectorNetwork['segments'][number],
  project: (pt: P2) => readonly [number, number],
): string | null {
  const va = net.vertices.find(v => v.id === seg.startVertexId);
  const vb = net.vertices.find(v => v.id === seg.endVertexId);
  if (!va || !vb) return null;
  const [x0, y0] = project([va.x, va.y]);
  const [x1, y1] = project([vb.x, vb.y]);
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;

  if (seg.kind === 'cubic-bezier' && seg.tangentStart && seg.tangentEnd) {
    const [cx1, cy1] = project([va.x + seg.tangentStart[0], va.y + seg.tangentStart[1]]);
    const [cx2, cy2] = project([vb.x + seg.tangentEnd[0], vb.y + seg.tangentEnd[1]]);
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }

  if (seg.kind === 'arc' && seg.bulge && Math.abs(seg.bulge) > 1e-5) {
    const chord = Math.hypot(vb.x - va.x, vb.y - va.y);
    if (chord > 1e-5) {
      const arc = arcOf([va.x, va.y], [vb.x, vb.y], seg.bulge);
      if (Number.isFinite(arc.radius) && arc.radius > 1e-5 && Math.abs(arc.sweep) > 1e-5) {
        const steps = Math.max(24, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 24)));
        const parts: string[] = [`M ${x0.toFixed(1)} ${y0.toFixed(1)}`];
        for (let i = 1; i <= steps; i++) {
          const ang = arc.start + (arc.sweep * i) / steps;
          const [px, py] = project([arc.center[0] + Math.cos(ang) * arc.radius, arc.center[1] + Math.sin(ang) * arc.radius]);
          parts.push(`L ${px.toFixed(1)} ${py.toFixed(1)}`);
        }
        return parts.join(' ');
      }
    }
  }
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
