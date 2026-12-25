// G17 + #144: the 3D sketch's marks in the viewport's overlay (SVG, alike on either renderer, over the scene):
// work plane grid, straight & curved 3D segments (exact sampled 3D arcs & 3D cubic Béziers), 3D Bézier tangent
// handles, hover mid-path `+` insert badge, 3D corner fillet highlight rings, 3D alignment guides, rubber band,
// axis lock guide, free/defined/selected points, snap ring, and constraint marks. Other skeletons drawn faint.
import type { ModelNode, SkeletonSegmentCurve } from '@barocss/cad-model/doc';
import type { Axis3, V3 } from '@barocss/cad-model/frames/sketch3d';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { ToolView } from '../viewport/Viewport';
import { resolveSkeletonPoint } from './skeletonBounds';
import {
  canFilletVertex3D,
  sampleSkeletonSegment3D,
  type SegmentHit3D,
} from './skeletonCurveBridge';
import {
  constraintMarks,
  PLANE_AXES,
  type Diagnosis,
  type Selection3D,
  type SkeletonDraft,
  type Snap,
  type WorkPlane,
} from './skeletonTool';
import {
  computeSegment3DReadout,
  computeTriadOverlay2D,
  parseTypedLength3D,
  resolveTypedLengthTarget3D,
  WORKPLANE_TINT,
} from './skeletonDrawHud';

const AXIS_COLOR = { x: '#e5534b', y: '#57b26b', z: '#4f8ff7' } as const;
const UNIT = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;

const isFinite3 = (p: readonly number[]): p is V3 =>
  Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

function buildProjectedPathD(pts3: readonly V3[], project: (p: V3) => readonly number[]): string | null {
  const parts: string[] = [];
  for (let i = 0; i < pts3.length; i++) {
    const q = project(pts3[i]);
    if (!Number.isFinite(q[0]) || !Number.isFinite(q[1])) return null;
    parts.push(`${i === 0 ? 'M' : 'L'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`);
  }
  return parts.length >= 2 ? parts.join(' ') : null;
}

export interface SkeletonAlignGuide3D {
  readonly axis: Axis3;
  readonly from: V3;
  readonly to: V3;
}

export interface SkeletonPenBezierPreview {
  readonly p0: V3;
  readonly c1: V3;
  readonly c2: V3;
  readonly p3: V3;
}

export function SkeletonMarks({
  view,
  skeletons,
  skeletonNodeIndices,
  parameters,
  selectedSkeletons,
  draft,
  diagnosis,
  selection,
  mode = 'draw',
  chainFrom,
  hover,
  hoverSegment = null,
  dragging,
  plane,
  axis,
  typedLength = '',
  alignGuides = [],
  penBezierPreview = null,
  onPickConstraint,
  onInsertMidpoint,
  onPickFilletCorner,
  onSelectPlane,
  onSelectAxis,
  onPickSkeleton,
}: {
  view: ToolView;
  skeletons: readonly Extract<ModelNode, { kind: 'skeleton' }>[];
  skeletonNodeIndices?: readonly number[];
  parameters?: Readonly<Record<string, number>>;
  selectedSkeletons?: ReadonlySet<number>;
  draft: SkeletonDraft | null;
  diagnosis: Diagnosis | null;
  selection: Selection3D;
  mode?: 'draw' | 'select' | 'bend' | 'fillet';
  chainFrom: number | null;
  hover: { at: V3 | null; snap: Snap | null } | null;
  hoverSegment?: SegmentHit3D | null;
  dragging: number | null;
  plane: WorkPlane;
  axis: Axis3 | null;
  typedLength?: string;
  alignGuides?: readonly SkeletonAlignGuide3D[];
  penBezierPreview?: SkeletonPenBezierPreview | null;
  onPickConstraint(k: number, additive: boolean): void;
  onInsertMidpoint?(segmentIndex: number, t: number): void;
  onPickFilletCorner?(vertexIndex: number): void;
  onSelectPlane?(plane: WorkPlane): void;
  onSelectAxis?(axis: Axis3): void;
  onPickSkeleton?(nodeIndex: number, additive: boolean): void;
}) {
  const P = (p: readonly number[]) => view.project(p as V3);
  const faint = skeletons.flatMap((n, s) => {
    const resolved = n.points.map(pt => resolveSkeletonPoint(pt, parameters));
    const isSelected = !!selectedSkeletons?.has(s);
    const nodeIndex = skeletonNodeIndices?.[s];
    const interactiveHitProps = !draft && onPickSkeleton && nodeIndex !== undefined
      ? {
          style: { cursor: 'pointer', pointerEvents: 'stroke' as const },
          onPointerDown: (e: React.PointerEvent) => {
            if (e.button !== 0 || e.altKey) return;
            e.stopPropagation();
            e.preventDefault();
            onPickSkeleton(nodeIndex, e.shiftKey || e.metaKey || e.ctrlKey);
          },
        }
      : null;
    const lines = n.segments.flatMap(([i, j], k) => {
      const p = resolved[i];
      const q = resolved[j];
      if (!p || !q || !isFinite3(p) || !isFinite3(q)) return [];
      const curve = n.curves?.[k] ?? null;
      if (curve && curve.kind !== 'line') {
        const sampled = sampleSkeletonSegment3D(p, q, curve, 24);
        const d = buildProjectedPathD(sampled, P);
        if (!d) return [];
        return [
          <path key={`f${s}.${k}`} d={d} fill="none" className={isSelected ? 'skel-faint sel' : 'skel-faint'} />,
          ...(interactiveHitProps
            ? [<path key={`fh${s}.${k}`} d={d} fill="none" stroke="transparent" strokeWidth={12} data-skel-pick-node={nodeIndex} {...interactiveHitProps} />]
            : []),
        ];
      }
      const a = P(p);
      const b = P(q);
      if (!Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) return [];
      return [
        <line key={`f${s}.${k}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={isSelected ? 'skel-faint sel' : 'skel-faint'} />,
        ...(interactiveHitProps
          ? [<line key={`fh${s}.${k}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={12} data-skel-pick-node={nodeIndex} {...interactiveHitProps} />]
          : []),
      ];
    });
    if (!draft && isSelected) {
      const dots = resolved.flatMap((pt, vi) => {
        if (!isFinite3(pt)) return [];
        const c = P(pt);
        if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) return [];
        return [<circle key={`fp${s}.${vi}`} cx={c[0]} cy={c[1]} r={3} className="skel-sel-pt" />];
      });
      return [...lines, ...dots];
    }
    return lines;
  });
  if (!draft) return <g aria-label="Skeletons">{faint}</g>;

  const solve = diagnosis && !('error' in diagnosis) ? diagnosis.solve : null;
  const free = new Set(solve?.free ?? []);
  const unmet = new Set(solve?.unmet.map(u => u.constraint) ?? []);
  const redundant = new Set(solve?.redundant ?? []);
  const anchor: V3 = hover?.at ?? (chainFrom !== null ? draft.points[chainFrom] : null) ?? [0, 0, 0];
  const items: React.ReactNode[] = [...faint];

  // The work plane: a grid of round steps round the anchor, about 160 px across.
  {
    const [u, v] = PLANE_AXES[plane].map(a => UNIT[a]);
    const o = P(anchor);
    const e = P([anchor[0] + u[0], anchor[1] + u[1], anchor[2] + u[2]]);
    const perMm = Math.hypot(e[0] - o[0], e[1] - o[1]) || 1;
    const step = 10 ** Math.ceil(Math.log10(24 / perMm));
    const n = 3;
    const c = anchor.map(x => Math.round(x / step) * step);
    const at = (i: number, j: number) => P([0, 1, 2].map(k => c[k] + u[k] * i * step + v[k] * j * step));
    const d: string[] = [];
    for (let i = -n; i <= n; i++) {
      const a = at(i, -n);
      const b = at(i, n);
      const p = at(-n, i);
      const q = at(n, i);
      d.push(
        `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`,
      );
    }
    items.push(
      <path
        key="plane"
        d={d.join('')}
        className="skel-plane"
        data-plane={plane}
        style={{ stroke: WORKPLANE_TINT[plane], strokeOpacity: 0.28 }}
      />,
    );
  }

  // RGB 3D Axis Triad + 3 clickable plane flaps (XY/XZ/YZ) attached directly to the selected vertex
  // (or active pen chain endpoint / hover anchor, #1590).
  const selectedVertexAnchor: V3 | null =
    selection.points.length > 0 && draft.points[selection.points[0]]
      ? draft.points[selection.points[0]]
      : null;
  const triadAnchor: V3 = selectedVertexAnchor ?? (chainFrom !== null ? draft.points[chainFrom] : null) ?? hover?.at ?? [0, 0, 0];
  // Disable axis/plane triad pointer hit-testing whenever a 3D snap candidate is active (or while
  // hovering with no placed anchor) so clicking a snapped solid vertex places a point instead of
  // accidentally toggling Z-axis lock (#1678).
  const triadInteractive = !hover?.snap && (selectedVertexAnchor !== null || chainFrom !== null);
  const triad = computeTriadOverlay2D(triadAnchor, P, plane);
  if (triad) {
    items.push(
      <g
        key="triad"
        data-skel-triad="true"
        data-skel-triad-interactive={triadInteractive ? 'true' : 'false'}
        data-skel-triad-vertex={selectedVertexAnchor ? selection.points[0] : undefined}
        data-plane={plane}
      >
        {triad.flaps.map(flap => (
          <polygon
            key={`flap-${flap.plane}`}
            points={flap.points}
            fill={flap.color}
            fillOpacity={flap.active ? 0.34 : 0.12}
            stroke={flap.color}
            strokeWidth={flap.active ? 1.4 : 0.9}
            strokeOpacity={flap.active ? 0.9 : 0.45}
            data-skel-plane-flap={flap.plane}
            style={{
              cursor: triadInteractive && onSelectPlane ? 'pointer' : 'default',
              pointerEvents: triadInteractive && onSelectPlane ? 'auto' : 'none',
            }}
            onPointerDown={e => {
              if (!triadInteractive || !onSelectPlane) return;
              e.stopPropagation();
              e.preventDefault();
              onSelectPlane(flap.plane);
            }}
          />
        ))}
        {triad.arms.map(arm => {
          const dx = arm.x2 - triad.origin[0];
          const dy = arm.y2 - triad.origin[1];
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const px = -uy;
          const py = ux;
          const headLen = 7;
          const headW = 3.5;
          const arrowPts = `${arm.x2.toFixed(1)},${arm.y2.toFixed(1)} ${(arm.x2 - ux * headLen + px * headW).toFixed(1)},${(arm.y2 - uy * headLen + py * headW).toFixed(1)} ${(arm.x2 - ux * headLen - px * headW).toFixed(1)},${(arm.y2 - uy * headLen - py * headW).toFixed(1)}`;
          return (
            <g
              key={`arm-${arm.axis}`}
              data-skel-triad-axis={arm.axis}
              style={{
                cursor: triadInteractive && onSelectAxis ? 'pointer' : 'default',
                pointerEvents: triadInteractive && onSelectAxis ? 'auto' : 'none',
              }}
              onPointerDown={e => {
                if (!triadInteractive || !onSelectAxis) return;
                e.stopPropagation();
                e.preventDefault();
                onSelectAxis(arm.axis);
              }}
            >
              <line
                x1={triad.origin[0]}
                y1={triad.origin[1]}
                x2={arm.x2}
                y2={arm.y2}
                stroke="transparent"
                strokeWidth={10}
              />
              <line
                x1={triad.origin[0]}
                y1={triad.origin[1]}
                x2={arm.x2}
                y2={arm.y2}
                stroke={arm.color}
                strokeWidth={axis === arm.axis ? 2.8 : 1.8}
                strokeLinecap="round"
              />
              <polygon points={arrowPts} fill={arm.color} />
              <text
                x={arm.labelX}
              y={arm.labelY + 3.5}
              textAnchor="middle"
              fill={arm.color}
              fontSize={10.5}
              fontWeight={700}
              fontFamily="var(--font-mono, monospace)"
            >
              {arm.axis.toUpperCase()}
              </text>
            </g>
          );
        })}
      </g>,
    );
  }

  // 3D alignment guides during vertex drag
  for (let gi = 0; gi < alignGuides.length; gi++) {
    const g = alignGuides[gi];
    const a = P(g.from);
    const b = P(g.to);
    if (Number.isFinite(a[0]) && Number.isFinite(b[0])) {
      items.push(
        <line
          key={`ag${gi}`}
          x1={a[0]}
          y1={a[1]}
          x2={b[0]}
          y2={b[1]}
          stroke={AXIS_COLOR[g.axis]}
          strokeWidth={1.25}
          strokeDasharray="4 3"
          opacity={0.85}
          pointerEvents="none"
        />,
      );
    }
  }

  // Draft segments: straight, exact 3D circular arcs, and exact 3D cubic Béziers
  const bezierHandles: React.ReactNode[] = [];
  draft.segments.forEach(([i, j], k) => {
    const p0 = draft.points[i];
    const p1 = draft.points[j];
    if (!p0 || !p1) return;
    const on = selection.segments.includes(k);
    const hovered = hoverSegment?.segment === k;
    const curve: SkeletonSegmentCurve | null = draft.curves?.[k] ?? null;
    if (curve && curve.kind !== 'line') {
      const sampled = sampleSkeletonSegment3D(p0, p1, curve, 28);
      const d = buildProjectedPathD(sampled, P);
      if (d) {
        items.push(
          <path
            key={'s' + k}
            d={d}
            fill="none"
            className={'skel-seg' + (on ? ' sel' : '')}
            data-segment={k}
            data-curve-kind={curve.kind}
            stroke={on ? '#60a5fa' : hovered && mode === 'bend' ? '#38bdf8' : undefined}
            strokeWidth={on ? 2.5 : hovered && mode === 'bend' ? 2.4 : undefined}
          />,
        );
      }
      if (
        curve.kind === 'cubic-bezier' &&
        (on || selection.points.includes(i) || selection.points.includes(j) || mode === 'bend')
      ) {
        const s0 = P(p0);
        const s1 = P(p1);
        const sc1 = P(curve.c1);
        const sc2 = P(curve.c2);
        if (Number.isFinite(sc1[0]) && Number.isFinite(sc2[0])) {
          bezierHandles.push(
            <g key={`bh${k}`} data-bezier-segment={k}>
              <line x1={s0[0]} y1={s0[1]} x2={sc1[0]} y2={sc1[1]} stroke="#60a5fa" strokeWidth={1.2} strokeDasharray="3 2" opacity={0.85} />
              <line x1={s1[0]} y1={s1[1]} x2={sc2[0]} y2={sc2[1]} stroke="#60a5fa" strokeWidth={1.2} strokeDasharray="3 2" opacity={0.85} />
              <rect
                x={sc1[0] - 4}
                y={sc1[1] - 4}
                width={8}
                height={8}
                rx={1.5}
                fill="#0f172a"
                stroke="#60a5fa"
                strokeWidth={1.6}
                transform={`rotate(45 ${sc1[0]} ${sc1[1]})`}
                data-bezier-handle="c1"
              />
              <rect
                x={sc2[0] - 4}
                y={sc2[1] - 4}
                width={8}
                height={8}
                rx={1.5}
                fill="#0f172a"
                stroke="#60a5fa"
                strokeWidth={1.6}
                transform={`rotate(45 ${sc2[0]} ${sc2[1]})`}
                data-bezier-handle="c2"
              />
            </g>,
          );
        }
      }
    } else {
      const a = P(p0);
      const b = P(p1);
      items.push(
        <line
          key={'s' + k}
          x1={a[0]}
          y1={a[1]}
          x2={b[0]}
          y2={b[1]}
          className={'skel-seg' + (on ? ' sel' : '')}
          data-segment={k}
          data-curve-kind="line"
          stroke={hovered && mode === 'bend' ? '#38bdf8' : undefined}
          strokeWidth={hovered && mode === 'bend' ? 2.4 : undefined}
        />,
      );
    }
  });
  if (bezierHandles.length) items.push(...bezierHandles);

  // An axis lock's guide through the point the next segment starts from (or the one dragged), in the axis's colour.
  const through = dragging !== null ? draft.points[dragging] : chainFrom !== null ? draft.points[chainFrom] : null;
  if (axis && through) {
    const a = UNIT[axis];
    const o = P(through);
    const e = P([through[0] + a[0], through[1] + a[1], through[2] + a[2]]);
    const dx = e[0] - o[0];
    const dy = e[1] - o[1];
    const l = Math.hypot(dx, dy) || 1;
    const L = 4000;
    items.push(
      <line
        key="axis"
        x1={o[0] - (dx / l) * L}
        y1={o[1] - (dy / l) * L}
        x2={o[0] + (dx / l) * L}
        y2={o[1] + (dy / l) * L}
        className="skel-axis"
        style={{ stroke: AXIS_COLOR[axis] }}
        data-axis={axis}
      />,
    );
  }

  // Live 3D Pen Bezier preview OR straight rubber band
  if (penBezierPreview) {
    const sampled = sampleSkeletonSegment3D(
      penBezierPreview.p0,
      penBezierPreview.p3,
      { kind: 'cubic-bezier', c1: penBezierPreview.c1, c2: penBezierPreview.c2 },
      24,
    );
    const d = buildProjectedPathD(sampled, P);
    const sc2 = P(penBezierPreview.c2);
    const sp3 = P(penBezierPreview.p3);
    if (d) {
      items.push(
        <g key="pen-bez-preview" pointerEvents="none">
          <path d={d} fill="none" stroke="#60a5fa" strokeWidth={2} strokeDasharray="5 3" />
          <line x1={sp3[0]} y1={sp3[1]} x2={sc2[0]} y2={sc2[1]} stroke="#38bdf8" strokeWidth={1.3} />
          <circle cx={sc2[0]} cy={sc2[1]} r={3.5} fill="#0f172a" stroke="#38bdf8" strokeWidth={1.5} />
        </g>,
      );
    }
  } else if (chainFrom !== null && draft.points[chainFrom] && (hover?.at || parseTypedLength3D(typedLength) !== null)) {
    const startPt = draft.points[chainFrom];
    const lockedLen = parseTypedLength3D(typedLength);
    const previewTo: V3 = lockedLen !== null
      ? resolveTypedLengthTarget3D({ from: startPt, cursor: hover?.at ?? null, lengthMm: lockedLen, plane, axis })
      : hover!.at!;
    const a = P(startPt);
    const b = P(previewTo);
    items.push(<line key="band" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="skel-band" />);
    if (Number.isFinite(a[0]) && Number.isFinite(b[0])) {
      const readout = computeSegment3DReadout({ from: startPt, to: previewTo, plane, axis, typedLength });
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2 - 16;
      const pillW = Math.max(96, readout.label.length * 6.8 + 16);
      items.push(
        <g key="band-readout" data-skel-live-readout="true" data-typed-lock={lockedLen !== null ? 'true' : 'false'} pointerEvents="none">
          <rect
            x={mx - pillW / 2}
            y={my - 11}
            width={pillW}
            height={22}
            rx={6}
            fill="rgba(15, 23, 42, 0.92)"
            stroke={lockedLen !== null ? '#60a5fa' : 'rgba(148, 163, 184, 0.55)'}
            strokeWidth={lockedLen !== null ? 1.5 : 1}
          />
          <text
            x={mx}
            y={my + 4}
            textAnchor="middle"
            fill={lockedLen !== null ? '#93c5fd' : '#f1f5f9'}
            fontSize={11.5}
            fontWeight={600}
            fontFamily="var(--font-mono, monospace)"
          >
            {readout.label}
          </text>
        </g>,
      );
    }
  }

  // Hover mid-path `+` point insert badge in Select mode
  if (mode === 'select' && hoverSegment && dragging === null && !hover?.snap && onInsertMidpoint) {
    const { segment, t, screenX, screenY } = hoverSegment;
    items.push(
      <g
        key="mid-insert"
        data-skel-mid-insert="true"
        data-segment={segment}
        style={{ cursor: 'pointer', pointerEvents: 'auto' }}
        onPointerDown={e => {
          e.stopPropagation();
          e.preventDefault();
          onInsertMidpoint(segment, t);
        }}
      >
        <circle cx={screenX} cy={screenY} r={8.5} fill="#0f172a" stroke="#60a5fa" strokeWidth={1.6} />
        <path
          d={`M${(screenX - 3.5).toFixed(1)} ${screenY.toFixed(1)}H${(screenX + 3.5).toFixed(1)}M${screenX.toFixed(1)} ${(screenY - 3.5).toFixed(1)}V${(screenY + 3.5).toFixed(1)}`}
          stroke="#e2e8f0"
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      </g>,
    );
  }

  // Points (+ 3D Fillet corner target rings in Fillet mode)
  draft.points.forEach((p, i) => {
    const q = P(p);
    const on = selection.points.includes(i);
    const filletable = mode === 'fillet' && canFilletVertex3D(draft, i);
    const isHoverFillet = filletable && hover?.snap?.kind === 'point' && hover.snap.index === i;
    if (filletable) {
      items.push(
        <circle
          key={`fc${i}`}
          cx={q[0]}
          cy={q[1]}
          r={isHoverFillet ? 11 : 9}
          fill={isHoverFillet ? 'rgba(59, 130, 246, 0.28)' : 'rgba(59, 130, 246, 0.12)'}
          stroke="#60a5fa"
          strokeWidth={isHoverFillet ? 2 : 1.3}
          strokeDasharray={isHoverFillet ? undefined : '3 2'}
          data-skel-fillet-corner={i}
          style={{ cursor: 'pointer', pointerEvents: 'auto' }}
          onPointerDown={e => {
            if (!onPickFilletCorner) return;
            e.stopPropagation();
            e.preventDefault();
            onPickFilletCorner(i);
          }}
        />,
      );
    }
    items.push(
      <circle
        key={'p' + i}
        cx={q[0]}
        cy={q[1]}
        r={dragging === i ? 6 : 4.5}
        className={'skel-point' + (free.has(i) ? ' free' : '') + (on ? ' sel' : '')}
        data-point={i}
      />,
    );
  });

  if (hover?.snap) {
    const q = P(hover.snap.at);
    const locale = loadStudioLocale();
    const fmtCoord = (v: number) => (Math.abs(v) < 1e-4 ? '0' : Number(v.toFixed(1)).toString());
    const snapLabel =
      hover.snap.kind === 'midpoint'
        ? studioT(locale, 'sketch3d.snap.midpoint')
        : hover.snap.kind === 'vertex'
          ? studioT(locale, 'sketch3d.snap.endpoint')
          : studioT(locale, 'sketch3d.snap.point');
    const coordText = `${snapLabel} (${fmtCoord(hover.snap.at[0])}, ${fmtCoord(hover.snap.at[1])}, ${fmtCoord(hover.snap.at[2])})`;
    const badgeW = Math.max(82, coordText.length * 6.8 + 14);
    items.push(
      hover.snap.kind === 'point' ? (
        <circle key="snap" cx={q[0]} cy={q[1]} r={8} className="skel-snap" />
      ) : hover.snap.kind === 'midpoint' ? (
        <polygon
          key="snap"
          points={`${q[0]},${q[1] - 7} ${q[0] + 7},${q[1] + 5} ${q[0] - 7},${q[1] + 5}`}
          className="skel-snap"
          data-skel-snap-kind="midpoint"
        />
      ) : (
        <rect key="snap" x={q[0] - 6} y={q[1] - 6} width={12} height={12} className="skel-snap" data-skel-snap-kind="vertex" />
      ),
      <g key="snap-badge" data-skel-snap-badge={hover.snap.kind} style={{ pointerEvents: 'none' }}>
        <rect
          x={q[0] + 12}
          y={q[1] - 24}
          width={badgeW}
          height={20}
          rx={5}
          fill="#111827"
          fillOpacity={0.92}
          stroke="#38bdf8"
          strokeWidth={1.1}
        />
        <text
          x={q[0] + 12 + badgeW / 2}
          y={q[1] - 10.5}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize={11}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {coordText}
        </text>
      </g>,
    );
  } else if (hover?.at) {
    const q = P(hover.at);
    items.push(<circle key="cursor" cx={q[0]} cy={q[1]} r={3} className="skel-cursor" />);
  }

  for (const m of constraintMarks(draft, P)) {
    const k = m.constraint;
    const w = m.text.length * 7 + 10;
    const cls =
      'skel-mark' +
      (unmet.has(k) ? ' bad' : redundant.has(k) ? ' over' : '') +
      (selection.constraints.includes(k) ? ' sel' : '');
    items.push(
      <g
        key={`c${k}`}
        className={cls}
        data-constraint={k}
        onPointerDown={e => {
          e.stopPropagation();
          e.preventDefault();
          onPickConstraint(k, e.shiftKey || e.metaKey || e.ctrlKey);
        }}
      >
        <rect x={m.at[0] - w / 2} y={m.at[1] - 9} width={w} height={18} rx={4} />
        <text x={m.at[0]} y={m.at[1] + 4} textAnchor="middle">
          {m.text}
        </text>
      </g>,
    );
  }

  const curveCount = draft.curves?.filter(Boolean).length ?? 0;
  return (
    <g
      aria-label="3D sketch"
      data-points={draft.points.length}
      data-segments={draft.segments.length}
      data-curves={curveCount}
      data-mode={mode}
      data-status={solve?.status ?? 'error'}
    >
      {items}
    </g>
  );
}
