// The view cube, as CAD tools have it: a small cube turned with the camera, its faces named (Top, Front,
// Right …). A click on a face looks straight at it; on a corner, from that corner (isometric); on an edge,
// from between its two faces. Dragging it orbits. Hovered parts light up.
import { memo, useRef, useState } from 'react';
import type { Vec3 } from '@barocss/cad-model/engine';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from '../ui/atoms';

type ViewCubeFaceKey = 'top' | 'bottom' | 'front' | 'back' | 'right' | 'left';
type ViewCubeFaceI18nKey = `viewCube.face.${ViewCubeFaceKey}`;

const FACES: { n: Vec3; label: string; faceKey: ViewCubeFaceKey }[] = [
  { n: [0, 0, 1], label: 'TOP', faceKey: 'top' },
  { n: [0, 0, -1], label: 'BOTTOM', faceKey: 'bottom' },
  { n: [0, -1, 0], label: 'FRONT', faceKey: 'front' },
  { n: [0, 1, 0], label: 'BACK', faceKey: 'back' },
  { n: [1, 0, 0], label: 'RIGHT', faceKey: 'right' },
  { n: [-1, 0, 0], label: 'LEFT', faceKey: 'left' },
];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const SIZE = 96, HALF = 28, CUT = 0.24;
const VIEW_CUBE_CELLS = [-1, -1 + CUT, 1 - CUT, 1] as const;
const DIRECTION_SIGNS = [-1, 0, 1] as const;

const unit = (v: Vec3): Vec3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

export function formatViewCubeDirectionLabel(
  faceKeys: readonly ViewCubeFaceKey[],
  t: (key: ViewCubeFaceI18nKey) => string,
): string {
  return faceKeys.map(faceKey => t(`viewCube.face.${faceKey}`)).join(' ');
}

function directionGroups() {
  const groups: {
    key: 'faces' | 'edges' | 'corners';
    labelKey: 'viewCube.group.faces' | 'viewCube.group.edges' | 'viewCube.group.corners';
    directions: { id: string; faceKeys: readonly ViewCubeFaceKey[]; from: Vec3 }[];
  }[] = [
    {
      key: 'faces',
      labelKey: 'viewCube.group.faces',
      directions: FACES.map(({ n, faceKey }) => ({ id: faceKey, faceKeys: [faceKey], from: n })),
    },
    { key: 'edges', labelKey: 'viewCube.group.edges', directions: [] },
    { key: 'corners', labelKey: 'viewCube.group.corners', directions: [] },
  ];
  for (const x of DIRECTION_SIGNS) for (const y of DIRECTION_SIGNS) for (const z of DIRECTION_SIGNS) {
    const from: Vec3 = [x, y, z];
    const faces = FACES.filter(face => dot(face.n, from) > 0);
    if (faces.length < 2) continue;
    const faceKeys = faces.map(face => face.faceKey);
    groups[faces.length - 1].directions.push({ id: faceKeys.join('-'), faceKeys, from: unit(from) });
  }
  return groups;
}
export const VIEW_CUBE_DIRECTION_GROUPS = directionGroups();

function ViewCubeDirections({ onLook }: { onLook(from: Vec3): void }) {
  const t = useStudioT();
  const directionsAria = t('viewCube.directionsAria');
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <ToolIconButton size="tiny" className="vc-directions" aria-label={directionsAria} title={directionsAria}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ' || event.key.startsWith('Arrow')) event.stopPropagation();
        }}>
        <Icon name="expand_more" small />
      </ToolIconButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="vc-directions-menu z-[60]" aria-label={directionsAria} loop
      onKeyDown={event => event.stopPropagation()} onEscapeKeyDown={event => event.stopPropagation()}>
      {VIEW_CUBE_DIRECTION_GROUPS.map(({ key, labelKey, directions }) => {
        const groupLabel = t(labelKey);
        return <DropdownMenuGroup key={key} aria-label={groupLabel}>
          <DropdownMenuLabel>{groupLabel}</DropdownMenuLabel>
          {directions.map(({ id, faceKeys, from }) => (
            <DropdownMenuItem key={id} onSelect={() => onLook(from)}>
              {formatViewCubeDirectionLabel(faceKeys, t)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>;
      })}
    </DropdownMenuContent>
  </DropdownMenu>;
}

/**
 * `basis`: the camera's right, up and forward (world). `onLook(dir)`: look along −dir (from dir, a unit
 * vector from the target to the eye). `onOrbit(dx, dy)`: a drag on the cube, in pixels.
 */
type ViewCubeProps = { right: Vec3; up: Vec3; forward: Vec3; onLook(from: Vec3): void; onOrbit(dx: number, dy: number): void };
const sameVec = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
/**
 * (G13: drawn again only when the camera turns — the overlay renders on every frame and on every App update; the
 * callbacks are the viewport's, which read its refs, so the ones from an earlier render do the same.)
 */
export const ViewCube = memo(ViewCubeView, (a: ViewCubeProps, b: ViewCubeProps) => sameVec(a.right, b.right) && sameVec(a.up, b.up) && sameVec(a.forward, b.forward));
function ViewCubeView({ right, up, forward, onLook, onOrbit }: ViewCubeProps) {
  const t = useStudioT();
  const [hot, setHot] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const c = SIZE / 2, P = (p: Vec3): [number, number] => [c + dot(p, right) * HALF, c - dot(p, up) * HALF];
  const toward = (n: Vec3) => -dot(n, forward);
  // Each face as its middle square, with eight bevel pieces round it (edges and corners) to click.
  type Part = { id: string; key: string; from: Vec3; pts: [number, number][]; fullPts?: [number, number][]; depth: number; face?: string; faceLabel?: string };
  const parts: Part[] = [];
  for (const f of FACES) {
    if (toward(f.n) <= 0.02) continue;
    const k = f.n.findIndex(x => x !== 0), [i, j] = [0, 1, 2].filter(a => a !== k), s = f.n[k];
    const at = (u: number, v: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[k] = s; p[i] = u; p[j] = v; return p; };
    const fullPts = [at(-0.96, -0.96), at(0.96, -0.96), at(0.96, 0.96), at(-0.96, 0.96)].map(P);
    const cells = VIEW_CUBE_CELLS;
    const localizedFaceLabel = t(`viewCube.face.${f.faceKey}` as ViewCubeFaceI18nKey);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const [u0, u1, v0, v1] = [cells[a], cells[a + 1], cells[b], cells[b + 1]];
      const from: Vec3 = [...f.n] as Vec3;
      if (a !== 1) from[i] = a === 0 ? -1 : 1;
      if (b !== 1) from[j] = b === 0 ? -1 : 1;
      const id = from.map(x => x > 0 ? '+' : x < 0 ? '-' : '0').join('');
      const pts = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)].map(P);
      parts.push({ id, key: `${f.label}${a}${b}`, from, pts, depth: toward(f.n), ...(a === 1 && b === 1 ? { face: f.label, faceLabel: localizedFaceLabel, fullPts } : {}) });
    }
  }
  parts.sort((p, q) => p.depth - q.depth);
  return (
    <div className="view-cube" role="group" aria-label={t('viewCube.aria')}>
      <svg className="vc-orbit" width={SIZE} height={SIZE} aria-hidden="true"
        onPointerDown={e => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, moved: false }; }}
        onPointerMove={e => { const d = drag.current; if (!d || !(e.buttons & 1)) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) < 3) return; d.moved = true; d.x = e.clientX; d.y = e.clientY; onOrbit(dx, dy); }}
        onPointerUp={() => { setTimeout(() => { drag.current = null; }, 0); }}
        onPointerLeave={() => setHot(null)}>
        <defs>
          {parts.filter(p => p.face).map(p => (
            <clipPath key={'cp' + p.face} id={`vc-clip-${p.face}`}>
              <polygon points={(p.fullPts ?? p.pts).map(q => q.map(x => x.toFixed(1)).join(',')).join(' ')} />
            </clipPath>
          ))}
        </defs>
        {parts.map(p => {
          const on = hot === p.id, face = !!p.face;
          // (Keyed by its face and cell: a turn updates its points rather than making it again.)
          return <polygon key={p.key} points={p.pts.map(q => q.map(x => x.toFixed(1)).join(',')).join(' ')} data-view={p.id}
            className={'vc-part' + (face ? ' face' : '') + (on ? ' hot' : '')} style={{ ['--shade' as string]: String(0.55 + 0.45 * p.depth) }}
            onPointerEnter={() => setHot(p.id)} onClick={() => { if (!drag.current?.moved) onLook(unit(p.from)); }} />;
        })}
        {parts.filter(p => p.face).map(p => {
          const m = p.pts.reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4], [0, 0]);
          // Fade out labels on grazing foreshortened faces and clip to the face polygon so text never overflows.
          // #1304, #1864: Reach full opacity by depth >= 0.38 so RIGHT/FRONT/TOP stay crisp & high-contrast.
          const labelOpacity = p.depth <= 0.22 ? 0 : Math.min(1, (p.depth - 0.22) / 0.16);
          const labelText = p.faceLabel ?? p.face ?? '';
          const labelFontSize = labelText.length >= 3 ? 8 : undefined;
          return <text key={'l' + p.face} x={m[0]} y={m[1] + 3} textAnchor="middle" className="vc-label"
            clipPath={`url(#vc-clip-${p.face})`} style={{ opacity: labelOpacity, ...(labelFontSize ? { fontSize: labelFontSize } : {}) }}>{labelText}</text>;
        })}
      </svg>
      <ViewCubeDirections onLook={onLook} />
    </div>
  );
}
