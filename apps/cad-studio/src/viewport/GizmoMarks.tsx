import { historyFilletEndOnBlocked } from './scalarHandleDrag';
// The transform gizmo and feature handles as SVG marks over the viewport (see gizmo.ts): thin shafts with
// cone heads, translucent plane squares, quarter arcs, a centre dot; hover uses the accent colour,
// active transforms add a heavier outline, and only a nonzero turn drag shows a signed arrow.
import type React from 'react';
import { AXIS_COLORS, handleLayout, layout, type FeatureHandle, type GizmoHit, type Projector, type TransformGizmo } from './gizmo';

type XY = [number, number];
const HOT = 'var(--gizmo-hot, #f59e0b)';
const DRAG_EDGE = '#ffffff';
// Plane color identifies its normal axis, using the same XYZ palette as the handles.
const mix = [AXIS_COLORS[2], AXIS_COLORS[0], AXIS_COLORS[1]];
const HALO = 'var(--gizmo-halo, rgba(8, 12, 20, 0.66))';
const pts = (p: XY[]) => p.map(q => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
/** Sleek machined 3D cone head at `to`, pointing from `from`, with a subtle recessed tail collar (`notch`) so the shaft seats seamlessly inside the base. */
function cone(from: XY, to: XY, len: number, half: number, notch = 1.8): XY[] {
  const dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const b: XY = [to[0] - ux * len, to[1] - uy * len], m: XY = [to[0] - ux * (len - notch), to[1] - uy * (len - notch)];
  return [to, [b[0] - uy * half, b[1] + ux * half], m, [b[0] + uy * half, b[1] - ux * half]];
}
/** Two-tone 3D specular highlight facet along one side of a cone head (`<path>` so `<polygon points>` contracts stay untouched). */
function coneSpecularPath(head: XY[]): string {
  const [tip, wing, collar] = head;
  return `M${tip[0].toFixed(1)},${tip[1].toFixed(1)} L${wing[0].toFixed(1)},${wing[1].toFixed(1)} L${collar[0].toFixed(1)},${collar[1].toFixed(1)} Z`;
}
function trimShaftStart(from: XY, end: XY, trimPx: number): XY {
  const dx = end[0] - from[0], dy = end[1] - from[1], len = Math.hypot(dx, dy);
  if (len <= trimPx * 2.5) return from;
  return [from[0] + (dx / len) * trimPx, from[1] + (dy / len) * trimPx];
}
const same = (a: GizmoHit | null, b: GizmoHit) => !!a && JSON.stringify(a) === JSON.stringify(b);

/** Canvas-pixel box the viewport actually shows (not under the docked panel). */
export interface VisibleBox { left: number; top: number; right: number; bottom: number }
export const READOUT_H = 22;
/** Where the readout chip goes: 16 px right of and 32 px above `at`, moved back inside `bounds` when it would run past an edge. */
export function placeReadout(at: XY, width: number, bounds?: VisibleBox | null): XY {
  let x = at[0] + 16, y = at[1] - 32;
  if (bounds) {
    if (x + width > bounds.right) x = Math.min(at[0] - 16 - width, bounds.right - width);
    x = Math.max(bounds.left, x);
    y = Math.min(Math.max(bounds.top, y), bounds.bottom - READOUT_H);
  }
  return [x, y];
}

/** Places a readout chip cleanly to the left/top-left of `at` (e.g. draft-knob opposite the right-anchored Distance box). */
export function placeReadoutLeft(at: XY, width: number, bounds?: VisibleBox | null): XY {
  let x = at[0] - width - 16, y = at[1] - 28;
  if (bounds) {
    if (x < bounds.left) x = Math.min(at[0] + 16, bounds.right - width);
    x = Math.max(bounds.left, Math.min(x, bounds.right - width));
    y = Math.min(Math.max(bounds.top, y), bounds.bottom - READOUT_H);
  }
  return [x, y];
}

export function clampPatternGuidePill(at: XY, pillW: number, bounds: VisibleBox | null): XY {
  let x = at[0] + 10;
  let y = at[1] - 12;
  if (bounds) {
    if (x + pillW > bounds.right) x = at[0] - pillW - 10;
    x = Math.max(bounds.left, Math.min(x, bounds.right - pillW));
    y = Math.max(bounds.top + 10, Math.min(y, bounds.bottom - 10));
  }
  return [x, y];
}

export function gizmoMarks(g: TransformGizmo | null, handles: readonly FeatureHandle[], P: Projector, hot: GizmoHit | null, readout: { at: XY; text: string } | null, drag: { hit: GizmoHit; degrees?: number } | null = null, bounds: VisibleBox | null = null): React.ReactNode[] {
  const items: React.ReactNode[] = [];
  if (g) {
    const L = layout(g, P);
    // Only an existing transform handle owns this hierarchy. Stale/feature hits do not dim it.
    const dragging = !!drag && (
      L.planes.some(q => same(drag.hit, { kind: "plane", axes: q.axes }))
      || L.arcs.some(q => same(drag.hit, { kind: "turn", axis: q.axis }))
      || L.customArcs.some(q => same(drag.hit, { kind: "turn-ring", index: q.index }))
      || L.arrows.some(q => same(drag.hit, { kind: "move", axis: q.axis }))
      || !!L.along && drag.hit.kind === 'move-along'
      || !!L.localArc && drag.hit.kind === 'turn-along'
      || L.cubes.some(q => same(drag.hit, { kind: "scale", axis: q.axis }))
    );
    const emphasis = (active: boolean) => dragging && !active ? 0.45 : 1;
    if (L.previewPlane) {
      const pp = L.previewPlane;
      items.push(
        <g key="g-preview-plane" pointerEvents="none" data-gizmo="split-preview-plane">
          <polygon
            points={pts(pp.points)}
            fill={pp.color}
            fillOpacity={dragging ? 0.2 : 0.12}
            stroke={pp.color}
            strokeOpacity={dragging ? 0.95 : 0.78}
            strokeWidth={dragging ? 2 : 1.5}
            strokeDasharray={dragging ? undefined : '5 3'}
            strokeLinejoin="round"
          />
        </g>,
      );
    }
    if (L.patternGuide) {
      const pg = L.patternGuide;
      const endPt = pg.sweepArc[pg.sweepArc.length - 1];
      const pillText = `${pg.spanDeg}° · ${pg.count}×`;
      const pillW = Math.max(60, pillText.length * 7 + 14);
      items.push(
        <g key="g-pattern-guide" pointerEvents="none" data-gizmo="circular-pattern-guide">
          {/* Rotation center axis rod */}
          <line
            x1={pg.axisLine[0][0]} y1={pg.axisLine[0][1]}
            x2={pg.axisLine[1][0]} y2={pg.axisLine[1][1]}
            stroke="#f59e0b" strokeWidth={1.75} strokeDasharray="5 4" strokeOpacity={0.9}
          />
          {/* Full 360° reference orbit */}
          <polyline
            points={pts(pg.fullCircle)} fill="none"
            stroke={pg.color} strokeWidth={1.15} strokeDasharray="4 4" strokeOpacity={0.38}
          />
          {/* Active sweep span arc */}
          <polyline
            points={pts(pg.sweepArc)} fill="none"
            stroke={pg.color} strokeWidth={2.2} strokeOpacity={0.92} strokeLinecap="round"
          />
          {/* Radial spokes from center to each patterned copy */}
          {pg.copyPoints.map((cp, idx) => (
            <g key={`pg-copy-${idx}`}>
              <line
                x1={L.origin[0]} y1={L.origin[1]} x2={cp[0]} y2={cp[1]}
                stroke={idx === 0 ? '#f59e0b' : pg.color}
                strokeWidth={idx === 0 ? 1.6 : 1.15}
                strokeDasharray={idx === 0 ? undefined : '3 3'}
                strokeOpacity={idx === 0 ? 0.9 : 0.65}
              />
              <circle
                cx={cp[0]} cy={cp[1]} r={idx === 0 ? 4.2 : 3.2}
                fill={idx === 0 ? '#f59e0b' : pg.color}
                stroke="#0f172a" strokeWidth={1.25}
              />
            </g>
          ))}
          {/* Center pivot marker */}
          <circle cx={L.origin[0]} cy={L.origin[1]} r={5} fill="#f59e0b" fillOpacity={0.28} stroke="#f59e0b" strokeWidth={1.6} />
          {/* Live span & count pill */}
          {endPt && (() => {
            const [px, py] = clampPatternGuidePill(endPt, pillW, bounds);
            return (
              <g transform={`translate(${px}, ${py})`}>
                <rect x={0} y={-10} width={pillW} height={20} rx={5} fill="rgba(15, 23, 42, 0.86)" stroke={pg.color} strokeWidth={1} />
                <text x={pillW / 2} y={3.5} textAnchor="middle" fill="#e2e8f0" fontSize={11} fontWeight={600}>{pillText}</text>
              </g>
            );
          })()}
        </g>,
      );
    }
    if (L.linearPatternGuide) {
      const lg = L.linearPatternGuide;
      const firstPt = lg.copyPoints[0];
      const lastPt = lg.copyPoints[lg.copyPoints.length - 1];
      const pillText = lg.count2 ? `${lg.spacing} mm · ${lg.count}×${lg.count2}` : `${lg.spacing} mm · ${lg.count}×`;
      const pillW = Math.max(66, pillText.length * 7 + 14);
      const lastPt2 = lg.copyPoints2?.[lg.copyPoints2.length - 1];
      items.push(
        <g key="g-linear-pattern-guide" pointerEvents="none" data-gizmo="linear-pattern-guide">
          <line
            x1={firstPt[0]} y1={firstPt[1]} x2={lastPt[0]} y2={lastPt[1]}
            stroke={lg.color} strokeWidth={2} strokeDasharray="5 3" strokeOpacity={0.85}
          />
          {lg.copyPoints2 && lastPt2 && (
            <>
              <line
                x1={firstPt[0]} y1={firstPt[1]} x2={lastPt2[0]} y2={lastPt2[1]}
                stroke="#34d399" strokeWidth={2} strokeDasharray="5 3" strokeOpacity={0.85}
              />
              {lg.copyPoints2.slice(1).map((cp, idx) => (
                <circle
                  key={`lg-copy2-${idx}`}
                  cx={cp[0]} cy={cp[1]} r={3.5}
                  fill="#34d399"
                  stroke="#0f172a" strokeWidth={1.25}
                />
              ))}
            </>
          )}
          {lg.copyPoints.map((cp, idx) => (
            <circle
              key={`lg-copy-${idx}`}
              cx={cp[0]} cy={cp[1]} r={idx === 0 ? 4.5 : 3.5}
              fill={idx === 0 ? '#f59e0b' : lg.color}
              stroke="#0f172a" strokeWidth={1.25}
            />
          ))}
          {(() => {
            const [px, py] = clampPatternGuidePill(lastPt, pillW, bounds);
            return (
              <g transform={`translate(${px}, ${py})`}>
                <rect x={0} y={-10} width={pillW} height={20} rx={5} fill="rgba(15, 23, 42, 0.86)" stroke={lg.color} strokeWidth={1} />
                <text x={pillW / 2} y={3.5} textAnchor="middle" fill="#e2e8f0" fontSize={11} fontWeight={600}>{pillText}</text>
              </g>
            );
          })()}
        </g>,
      );
    }
    if (L.curvePatternGuide) {
      const cg = L.curvePatternGuide;
      const midPt = cg.pathPoints[Math.floor(cg.pathPoints.length / 2)] ?? cg.pathPoints[0]!;
      const pillText = `${cg.count}× · ${cg.totalLengthMm} mm`;
      const pillW = Math.max(76, pillText.length * 7 + 14);
      items.push(
        <g key="g-curve-pattern-guide" pointerEvents="none" data-gizmo="curve-pattern-guide">
          <polyline
            points={pts(cg.pathPoints)}
            fill="none"
            stroke={cg.color}
            strokeWidth={2.2}
            strokeDasharray="6 4"
            strokeOpacity={0.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {cg.stationPoints.map((sp, idx) => (
            <circle
              key={`cg-station-${idx}`}
              cx={sp[0]} cy={sp[1]} r={idx === 0 ? 5 : 3.8}
              fill={idx === 0 ? '#f59e0b' : cg.color}
              stroke="#0f172a" strokeWidth={1.25}
            />
          ))}
          {(() => {
            const [px, py] = clampPatternGuidePill(midPt, pillW, bounds);
            return (
              <g transform={`translate(${px}, ${py})`}>
                <rect x={0} y={-10} width={pillW} height={20} rx={5} fill="rgba(15, 23, 42, 0.86)" stroke={cg.color} strokeWidth={1} />
                <text x={pillW / 2} y={3.5} textAnchor="middle" fill="#e2e8f0" fontSize={11} fontWeight={600}>{pillText}</text>
              </g>
            );
          })()}
        </g>,
      );
    }
    for (const q of L.planes) {
      const active = same(drag?.hit ?? null, { kind: 'plane', axes: q.axes }), on = active || same(hot, { kind: 'plane', axes: q.axes }), color = on ? HOT : mix[q.axes[0] === 0 && q.axes[1] === 1 ? 0 : q.axes[0] === 1 ? 1 : 2];
      items.push(<polygon key={'gp' + q.axes.join('')} points={pts(q.points)} fill={color} fillOpacity={active ? 0.44 : on ? 0.32 : 0.14} stroke={active ? DRAG_EDGE : color} strokeOpacity={active ? 0.95 : on ? 0.9 : 0.72} strokeWidth={active ? 2.2 : on ? 1.8 : 1.3} strokeLinejoin="round" className="gizmo-plane" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo={'plane' + q.axes.map(a => 'XYZ'[a]).join('')} />);
    }
    for (const r of L.arcs) {
      const active = same(drag?.hit ?? null, { kind: 'turn', axis: r.axis }), on = active || same(hot, { kind: 'turn', axis: r.axis }), color = on ? HOT : AXIS_COLORS[r.axis];
      const u = (r.axis + 1) % 3, v = (r.axis + 2) % 3;
      // layout's cyclic u/v quarter arc runs with world sign su*sv, not a fixed screen direction.
      const su = P.forward[u] > 0 ? -1 : 1, sv = P.forward[v] > 0 ? -1 : 1;
      const forward = Math.sign(drag?.degrees ?? 0) === su * sv;
      const end = r.points[forward ? r.points.length - 1 : 0], prev = r.points[forward ? r.points.length - 3 : 2];
      const first = r.points[0], last = r.points[r.points.length - 1];
      const area = (first[0] - L.origin[0]) * (last[1] - L.origin[1]) - (first[1] - L.origin[1]) * (last[0] - L.origin[0]);
      const showTurn = active && Number.isFinite(drag?.degrees) && drag?.degrees !== 0
        && P.forward.every(Number.isFinite) && r.points.every(p => p.every(Number.isFinite))
        && Number.isFinite(area) && Math.abs(area) > 1e-6 && Math.hypot(end[0] - prev[0], end[1] - prev[1]) > 1e-6;
      const turnCone = showTurn ? cone(prev, end, 11, 4.2, 1.6) : null;
      items.push(<g key={'gr' + r.axis} className="gizmo-arc" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo={'turn' + 'XYZ'[r.axis]}>
        <polyline points={pts(r.points)} fill="none" stroke={active ? DRAG_EDGE : HALO} strokeOpacity={active ? 0.55 : 1} strokeWidth={active ? 6.2 : on ? 5.2 : 4.2} strokeLinecap="round" />
        <polyline points={pts(r.points)} fill="none" stroke={color} strokeWidth={active ? 3.8 : on ? 3.2 : 2.4} strokeLinecap="round" />
        {turnCone && <polygon points={pts(turnCone)} fill={color} stroke={DRAG_EDGE} strokeWidth={1.2} strokeLinejoin="round" />}
        {turnCone && <path d={coneSpecularPath(turnCone)} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />}</g>);
    }
    for (const r of L.customArcs) {
      const active = same(drag?.hit ?? null, { kind: 'turn-ring', index: r.index });
      const on = active || same(hot, { kind: 'turn-ring', index: r.index });
      const color = on ? HOT : (r.color ?? 'var(--gizmo-neutral, #e8e9eb)');
      if (r.style === 'draft-knob') {
        const knob = r.knob ?? r.points[Math.floor(r.points.length / 2)];
        const degVal = Math.round((r.valueDeg ?? 0) * 10) / 10;
        const showLabel = on || active || Math.abs(degVal) > 1e-4;
        const labelText = `${r.label} ${degVal}°`;
        const pillW = Math.max(58, labelText.length * 7 + 16);
        const [lx, ly] = placeReadoutLeft(knob, pillW, bounds);
        items.push(<g key={'gcr-' + r.id} className="gizmo-arc gizmo-draft-arc" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo={'turnRing-' + r.id} aria-label={r.label}>
          <polyline
            points={pts(r.points)}
            fill="none"
            stroke={active ? DRAG_EDGE : HALO}
            strokeOpacity={active ? 0.5 : on ? 0.45 : 0.25}
            strokeWidth={active ? 5.2 : on ? 4.4 : 3.2}
            strokeDasharray={active || on ? undefined : '4 3'}
            strokeLinecap="round"
          />
          <polyline
            points={pts(r.points)}
            fill="none"
            stroke={color}
            strokeOpacity={active || on ? 0.95 : 0.4}
            strokeWidth={active ? 3.0 : on ? 2.5 : 1.8}
            strokeDasharray={active || on ? undefined : '4 3'}
            strokeLinecap="round"
          />
          <g data-gizmo-draft-knob="true">
            <circle
              cx={knob[0]}
              cy={knob[1]}
              r={active ? 7.2 : on ? 6.5 : 5.4}
              fill="#0f172a"
              fillOpacity={0.9}
              stroke={active ? DRAG_EDGE : color}
              strokeWidth={active ? 2.4 : 2.0}
            />
            <circle
              cx={knob[0]}
              cy={knob[1]}
              r={active ? 2.8 : 2.2}
              fill={active ? DRAG_EDGE : color}
            />
          </g>
          {showLabel && (
            <g className="gizmo-readout" data-gizmo-draft-label="true" pointerEvents="none">
              <rect x={lx} y={ly} width={pillW} height={READOUT_H} rx={6} className="dim-chip" />
              <text x={lx + pillW / 2} y={ly + 15} textAnchor="middle" className="dim-text">{labelText}</text>
            </g>
          )}
        </g>);
        continue;
      }
      const forward = Math.sign(drag?.degrees ?? 0) === r.windingSign;
      const end = r.points[forward ? r.points.length - 1 : 0], prev = r.points[forward ? r.points.length - 3 : 2];
      const showTurn = active && Number.isFinite(drag?.degrees) && drag?.degrees !== 0
        && Math.hypot(end[0] - prev[0], end[1] - prev[1]) > 1e-6;
      const turnCone = showTurn ? cone(prev, end, 11, 4.2, 1.6) : null;
      items.push(<g key={'gcr-' + r.id} className="gizmo-arc" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo={'turnRing-' + r.id} aria-label={`Rotate ${r.label}`}>
        <polyline points={pts(r.points)} fill="none" stroke={active ? DRAG_EDGE : HALO} strokeOpacity={active ? 0.55 : 1} strokeWidth={active ? 6.2 : on ? 5.2 : 4.2} strokeLinecap="round" />
        <polyline points={pts(r.points)} fill="none" stroke={color} strokeWidth={active ? 3.8 : on ? 3.2 : 2.4} strokeLinecap="round" />
        {turnCone && <polygon points={pts(turnCone)} fill={color} stroke={DRAG_EDGE} strokeWidth={1.2} strokeLinejoin="round" />}
        {turnCone && <path d={coneSpecularPath(turnCone)} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />}
      </g>);
    }
    if (L.localArc) {
      const { points, label } = L.localArc;
      const active = drag?.hit.kind === 'turn-along', on = active || hot?.kind === 'turn-along';
      const color = on ? HOT : 'var(--gizmo-neutral, #e8e9eb)', forward = (drag?.degrees ?? 0) > 0;
      const end = points[forward ? points.length - 1 : 0], prev = points[forward ? points.length - 3 : 2];
      const localTurnCone = active && drag.degrees !== undefined && drag.degrees !== 0 ? cone(prev, end, 11, 4.2, 1.6) : null;
      items.push(<g key="turnAlong" className="gizmo-arc" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo="turnAlong" aria-label={`Rotate about ${label}`}>
        <polyline points={pts(points)} fill="none" stroke={active ? DRAG_EDGE : HALO} strokeOpacity={active ? 0.55 : 1} strokeWidth={active ? 6.2 : 4.2} strokeLinecap="round" />
        <polyline points={pts(points)} fill="none" stroke={color} strokeWidth={active ? 3.8 : on ? 3.2 : 2.4} strokeLinecap="round" />
        {localTurnCone && <polygon points={pts(localTurnCone)} fill={color} stroke={DRAG_EDGE} strokeWidth={1.2} strokeLinejoin="round" />}
        {localTurnCone && <path d={coneSpecularPath(localTurnCone)} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />}
      </g>);
    }
    const moveArrow = ({ from, to }: { from: XY; to: XY }, hit: GizmoHit, id: string, axisLabel: string, idleColor: string) => {
      const active = same(drag?.hit ?? null, hit), on = active || same(hot, hit);
      const color = on ? HOT : idleColor, head = cone(from, to, 14.5, 4.4, 2.0);
      const base = head[2], length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const label: XY = [to[0] + (to[0] - from[0]) / length * 12, to[1] + (to[1] - from[1]) / length * 12];
      items.push(<g key={id} className="gizmo-arrow" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo={id}>
        <line x1={from[0]} y1={from[1]} x2={base[0]} y2={base[1]} stroke={active ? DRAG_EDGE : HALO} strokeOpacity={active ? 0.75 : 1} strokeWidth={active ? 6.2 : on ? 5.4 : 4.6} strokeLinecap="round" />
        <line x1={from[0]} y1={from[1]} x2={base[0]} y2={base[1]} stroke={color} strokeWidth={active ? 3.6 : on ? 3.1 : 2.5} strokeLinecap="round" />
        <polygon points={pts(head)} fill={color} stroke={active ? DRAG_EDGE : HALO} strokeWidth={active ? 2.2 : 2.0} strokeLinejoin="round" className="gizmo-cone-head" />
        <path d={coneSpecularPath(head)} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />
        <text x={label[0]} y={label[1]} className="gizmo-axis-label" fill={color} textAnchor="middle" dominantBaseline="central">{axisLabel}</text></g>);
    };
    for (const a of L.arrows) moveArrow(a, { kind: 'move', axis: a.axis }, 'move' + 'XYZ'[a.axis], 'XYZ'[a.axis], AXIS_COLORS[a.axis]);
    if (L.along) moveArrow(L.along, { kind: 'move-along' }, 'moveAlong', L.along.label, L.along.color ?? 'var(--gizmo-neutral, #e8e9eb)');
    for (const c of L.cubes) {
      const active = same(drag?.hit ?? null, { kind: 'scale', axis: c.axis }), on = active || same(hot, { kind: 'scale', axis: c.axis }), half = c.axis === null ? 6.5 : 4.8, color = on ? HOT : c.axis === null ? 'var(--gizmo-neutral, #e8e9eb)' : AXIS_COLORS[c.axis];
      if (c.axis !== null) {
        items.push(<line key={'gsl' + c.axis} opacity={emphasis(active)} x1={L.origin[0]} y1={L.origin[1]} x2={c.at[0]} y2={c.at[1]} stroke={color} strokeOpacity={active ? 0.95 : 0.65} strokeWidth={active ? 2.4 : 1.5} strokeDasharray="3 2.5" />);
      }
      items.push(<rect key={'gs' + c.axis} x={c.at[0] - half} y={c.at[1] - half} width={half * 2} height={half * 2} rx={2.5} fill={color} stroke={active ? DRAG_EDGE : 'rgba(255, 255, 255, 0.72)'} strokeWidth={active ? 2 : 1.1}
        className="gizmo-scale" opacity={emphasis(active)} data-active={on} data-dragging={active} data-gizmo={'scale' + (c.axis === null ? '' : 'XYZ'[c.axis])} />);
      if (c.axis !== null && !L.arrows.some(a => a.axis === c.axis)) {
        const dx = c.at[0] - L.origin[0], dy = c.at[1] - L.origin[1], len = Math.hypot(dx, dy);
        if (len >= 12) {
          const lx = c.at[0] + (dx / len) * 13, ly = c.at[1] + (dy / len) * 13;
          items.push(<text key={'gslab' + c.axis} x={lx} y={ly} className="gizmo-axis-label" fill={color} opacity={emphasis(active)} textAnchor="middle" dominantBaseline="central">{'XYZ'[c.axis]}</text>);
        }
      }
    }
    const hasCenterPuck = handles.some(h => Boolean(h.plane));
    if (!L.cubes.length && !hasCenterPuck) items.push(<g key="go" aria-hidden="true">
      <circle cx={L.origin[0]} cy={L.origin[1]} r={4.4} className="gizmo-origin" />
      <circle cx={L.origin[0]} cy={L.origin[1]} r={1.5} className="gizmo-origin-core" /></g>);
  }
  handles.forEach((h, index) => {
    const { from, to, points } = handleLayout(h, P), on = same(hot, { kind: 'handle', index });
    if (h.plane) {
      // Precision 2D planar target ring with four sleek directional chevrons.
      const tips = [h.dir, h.plane.dir2].flatMap(d => { const e = P.project([h.at[0] + d[0] * P.size, h.at[1] + d[1] * P.size, h.at[2] + d[2] * P.size]), l = Math.hypot(e[0] - to[0], e[1] - to[1]) || 1, u: XY = [(e[0] - to[0]) / l, (e[1] - to[1]) / l]; return [u, [-u[0], -u[1]] as XY]; });
      const r = on ? 7.2 : 6.4;
      items.push(<g key={'gh' + h.id} className={'gizmo-handle puck' + (on ? ' hot' : '')} data-handle={h.id}>
        <circle cx={to[0]} cy={to[1]} r={r + 1.2} fill="rgba(15, 23, 42, 0.16)" stroke="none" />
        <circle cx={to[0]} cy={to[1]} r={r} className="gizmo-anchor-ring gizmo-puck-ring" />
        {tips.map((u, k) => <polygon key={k} points={pts(cone([to[0] + u[0] * (r + 1.2), to[1] + u[1] * (r + 1.2)], [to[0] + u[0] * (r + 8.5), to[1] + u[1] * (r + 8.5)], 7, 2.9, 1.4))} />)}</g>);
      return;
    }
    if (points) {
      const prev = points[Math.max(0, points.length - 3)], tip = cone(prev, to, on ? 14.5 : 13, on ? 4.6 : 4.1, 1.8);
      const ownerId = (h.owner as { id?: string } | undefined)?.id;
      const revAxisLine = h.arc && !h.arc.worldPlane && (ownerId === 'revolve' || h.id === 'deg')
        ? (() => {
            const [cx, cy, cz] = h.arc.centre;
            const [ax, ay, az] = h.arc.axis;
            const len = Math.hypot(ax, ay, az);
            if (len < 1e-6) return null;
            const span = Math.max(P.size * 1.8, 28) / len;
            const p0 = P.project([cx - ax * span, cy - ay * span, cz - az * span]);
            const p1 = P.project([cx + ax * span, cy + ay * span, cz + az * span]);
            const pc = P.project([cx, cy, cz]);
            return { p0, p1, pc };
          })()
        : null;
      items.push(<g key={'gh' + h.id} className={'gizmo-handle' + (on ? ' hot' : '')} data-handle={h.id}>
        {revAxisLine && (
          <g className="gizmo-revolve-axis-guide" data-revolve-axis-guide="true" pointerEvents="none">
            <line
              x1={revAxisLine.p0[0]}
              y1={revAxisLine.p0[1]}
              x2={revAxisLine.p1[0]}
              y2={revAxisLine.p1[1]}
              stroke={HALO}
              strokeWidth={3.4}
              strokeDasharray="10 4 2 4"
              strokeLinecap="round"
            />
            <line
              x1={revAxisLine.p0[0]}
              y1={revAxisLine.p0[1]}
              x2={revAxisLine.p1[0]}
              y2={revAxisLine.p1[1]}
              stroke="#38bdf8"
              strokeWidth={1.8}
              strokeDasharray="10 4 2 4"
              strokeLinecap="round"
            />
            <circle cx={revAxisLine.pc[0]} cy={revAxisLine.pc[1]} r={3.2} fill="#0f172a" stroke="#38bdf8" strokeWidth={1.6} />
          </g>
        )}
        <polyline points={pts(points)} fill="none" stroke={HALO} strokeWidth={on ? 5.4 : 4.6} strokeLinecap="round" />
        <polyline points={pts(points)} fill="none" strokeWidth={on ? 3.2 : 2.5} strokeLinecap="round" className="arc" />
        <polygon points={pts(tip)} className="gizmo-cone-head" />
        <path d={coneSpecularPath(tip)} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />
        <circle cx={from[0]} cy={from[1]} r={on ? 3.2 : 2.9} className="gizmo-anchor-ring" /></g>);
      return;
    }
    const head = cone(from, to, on ? 15.5 : 14, on ? 4.8 : 4.3, 2.0);
    const waiting = historyFilletEndOnBlocked(h,P);
    const smartClass = h.smartDirect ? ` smart-direct smart-direct-${h.accent ?? 'direct'}` : '';
    const anchorR = h.smartDirect ? 3.1 : 2.9;
    const shaftStart = trimShaftStart(from, head[2], anchorR + 0.35);
    items.push(<g key={'gh' + h.id} className={'gizmo-handle' + (on && !waiting ? ' hot' : '') + smartClass} data-handle={h.id} data-smart-handle={h.smartDirect ? 'true' : undefined} aria-disabled={waiting||undefined}>
      {waiting ? <title>{h.label}: {h.historyFilletProofPending === 'circular'
        ? 'Drag needs a verified original circular edge. You can type Radius in History.'
        : h.historyFilletProofPending === 'pair' ? 'Drag needs both original edges. You can type Radius in History.'
          : h.historyFilletProofPending === 'group' ? 'Drag needs every original edge. You can type Radius in History.'
          : 'End-on drag needs a verified original edge. Turn the view to drag, or type Radius in History.'}</title>
        : h.hint ? <title>{h.label}: {h.hint}</title>
        : h.scalarDragSession && <title>{h.label}: when viewed end-on, drag up to increase or down to decrease. Sensitivity is fixed when the drag starts.</title>}
      <line x1={shaftStart[0]} y1={shaftStart[1]} x2={head[2][0]} y2={head[2][1]} stroke={HALO} strokeWidth={on ? 5.6 : 4.8} strokeLinecap="round" />
      <line x1={shaftStart[0]} y1={shaftStart[1]} x2={head[2][0]} y2={head[2][1]} strokeWidth={on ? 3.2 : 2.6} strokeLinecap="round" />
      <polygon points={pts(head)} className="gizmo-cone-head" />
      <path d={coneSpecularPath(head)} fill="#ffffff" fillOpacity={0.28} pointerEvents="none" />
      <circle cx={from[0]} cy={from[1]} r={anchorR} className="gizmo-anchor-ring" /></g>);
  });
  let effectiveReadout = readout;
  if (!effectiveReadout && hot) {
    if (hot.kind === 'handle') {
      const h = handles[hot.index];
      if (h && !historyFilletEndOnBlocked(h, P)) {
        const { to } = handleLayout(h, P);
        const valText = h.plane ? `${h.format(h.value)}, ${h.format(h.plane.value2)}` : h.format(h.value);
        effectiveReadout = { at: to, text: `${h.label} ${valText}` };
      }
    } else if (g) {
      const L = layout(g, P);
      if (hot.kind === 'move') {
        const arrow = L.arrows.find(a => a.axis === hot.axis);
        if (arrow) effectiveReadout = { at: arrow.to, text: `Move ${'XYZ'[hot.axis]}` };
      } else if (hot.kind === 'move-along' && L.along) {
        effectiveReadout = { at: L.along.to, text: `Move ${L.along.label}` };
      } else if (hot.kind === 'plane') {
        const plane = L.planes.find(q => q.axes[0] === hot.axes[0] && q.axes[1] === hot.axes[1]);
        if (plane) effectiveReadout = { at: plane.points[2], text: `Move ${'XYZ'[hot.axes[0]]}${'XYZ'[hot.axes[1]]}` };
      } else if (hot.kind === 'turn') {
        const arc = L.arcs.find(r => r.axis === hot.axis);
        if (arc) effectiveReadout = { at: arc.points[Math.floor(arc.points.length / 2)], text: `Rotate ${'XYZ'[hot.axis]}` };
      } else if (hot.kind === 'turn-ring') {
        const arc = L.customArcs.find(r => r.index === hot.index);
        if (arc && arc.style !== 'draft-knob') effectiveReadout = { at: arc.points[Math.floor(arc.points.length / 2)], text: `Rotate ${arc.label}` };
      } else if (hot.kind === 'turn-along' && L.localArc) {
        effectiveReadout = { at: L.localArc.points[Math.floor(L.localArc.points.length / 2)], text: `Rotate ${L.localArc.label}` };
      } else if (hot.kind === 'scale') {
        const cube = L.cubes.find(c => c.axis === hot.axis);
        if (cube) {
          const text = g.scaleMode === 'non-uniform'
            ? (hot.axis === null ? 'Scale XYZ' : `Scale ${'XYZ'[hot.axis]}`)
            : 'Uniform Scale';
          effectiveReadout = { at: cube.at, text };
        }
      }
    }
  }
  const suppressDuplicateDraftReadout = Boolean(
    drag?.hit.kind === 'turn-ring'
    && g?.turnRings?.[drag.hit.index]?.style === 'draft-knob',
  );
  if (effectiveReadout && !suppressDuplicateDraftReadout) {
    const w = Math.max(52, effectiveReadout.text.length * 7 + 18), [x, y] = placeReadout(effectiveReadout.at, w, bounds);
    items.push(<g key="gread" className="gizmo-readout"><rect x={x} y={y} width={w} height={READOUT_H} rx={6} className="dim-chip" />
      <text x={x + w / 2} y={y + 15} textAnchor="middle" className="dim-text">{effectiveReadout.text}</text></g>);
  }
  return items;
}
