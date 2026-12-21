import type { Vec3 } from '@barocss/cad-model/engine';
import type { MeshDefectCategory, MeshDefectMarker } from '../ui/meshRepairDefectModel';

export interface MeshDefectOverlayProps {
  markers: readonly MeshDefectMarker[];
  projectPoint(point: Vec3): readonly [number, number] | null;
  ariaLabel?: string;
}

interface DefectCategoryPalette {
  readonly pulseFill: string;
  readonly stroke: string;
  readonly coreFill: string;
  readonly pillStroke: string;
  readonly pillText: string;
}

const DEFECT_PALETTE: Record<MeshDefectCategory, DefectCategoryPalette> = {
  selfIntersections: {
    pulseFill: 'rgba(244, 63, 94, 0.24)',
    stroke: '#f43f5e',
    coreFill: '#fb7185',
    pillStroke: '#fb7185',
    pillText: '#ffe4e6',
  },
  holes: {
    pulseFill: 'rgba(245, 158, 11, 0.24)',
    stroke: '#f59e0b',
    coreFill: '#fbbf24',
    pillStroke: '#fbbf24',
    pillText: '#fef3c7',
  },
  nonManifold: {
    pulseFill: 'rgba(168, 85, 247, 0.24)',
    stroke: '#a855f7',
    coreFill: '#c084fc',
    pillStroke: '#c084fc',
    pillText: '#f3e8ff',
  },
  inconsistent: {
    pulseFill: 'rgba(139, 92, 246, 0.24)',
    stroke: '#8b5cf6',
    coreFill: '#a78bfa',
    pillStroke: '#a78bfa',
    pillText: '#ede9fe',
  },
  degenerate: {
    pulseFill: 'rgba(56, 189, 248, 0.22)',
    stroke: '#38bdf8',
    coreFill: '#7dd3fc',
    pillStroke: '#7dd3fc',
    pillText: '#e0f2fe',
  },
  floaters: {
    pulseFill: 'rgba(20, 184, 166, 0.22)',
    stroke: '#14b8a6',
    coreFill: '#2dd4bf',
    pillStroke: '#2dd4bf',
    pillText: '#ccfbf1',
  },
};

/**
 * SVG overlay rendered inside `Viewport`'s `<svg className="vp-overlay">`:
 * projects active 3D mesh defect marker coordinates into screen space and renders
 * pulsing category-colored target pins with readable labels.
 */
export function MeshDefectOverlay({
  markers,
  projectPoint,
  ariaLabel = 'Mesh defect location highlight',
}: MeshDefectOverlayProps) {
  if (markers.length === 0) return null;

  return (
    <g
      className="mesh-defect-overlay"
      data-mesh-defect-overlay="true"
      aria-label={ariaLabel}
      pointerEvents="none"
    >
      {markers.map(marker => {
        const pt = projectPoint([marker.point[0], marker.point[1], marker.point[2]]);
        if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return null;
        const palette = DEFECT_PALETTE[marker.category];
        const coordsText = `(${marker.point[0].toFixed(1)}, ${marker.point[1].toFixed(1)}, ${marker.point[2].toFixed(1)}) mm`;
        const labelWidth = Math.max(28, marker.label.length * 7 + 12);

        return (
          <g
            key={marker.id}
            data-mesh-defect-marker="true"
            data-mesh-defect-category={marker.category}
            data-mesh-defect-repaired={marker.repaired ? 'true' : 'false'}
            transform={`translate(${pt[0].toFixed(1)}, ${pt[1].toFixed(1)})`}
          >
            <title>{`${marker.label} · ${coordsText}`}</title>
            <circle
              r={14}
              className="mesh-defect-pulse"
              fill={palette.pulseFill}
              stroke={palette.stroke}
              strokeWidth={1.6}
            />
            <circle
              r={7.5}
              fill="rgba(17, 20, 26, 0.72)"
              stroke={palette.stroke}
              strokeWidth={2}
              strokeDasharray={marker.repaired ? '3 2' : undefined}
            />
            <circle
              r={3}
              fill={palette.coreFill}
              stroke="#11141a"
              strokeWidth={1.2}
            />
            <g transform="translate(11, -13)">
              <rect
                x={0}
                y={-9}
                width={labelWidth}
                height={18}
                rx={4}
                fill="rgba(17, 20, 26, 0.9)"
                stroke={palette.pillStroke}
                strokeWidth={1}
              />
              <text
                x={labelWidth / 2}
                y={3.5}
                textAnchor="middle"
                fill={palette.pillText}
                fontSize={10.5}
                fontWeight={600}
              >
                {marker.label}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}
