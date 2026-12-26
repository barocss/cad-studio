import { createElement, Fragment, useSyncExternalStore } from 'react';
import type React from 'react';
import type { BodyResult, DirectDisplay, Vec3 } from '@barocss/cad-model/engine';
import { countRender } from '../../devRenders';
import { createConstraintInspection } from '../../sketch/constraintInspection';
import type {
  DisplayModeStatus,
  InstanceItem,
  OverlayLabels,
  OverlayLines,
  OverlayPoints,
  ThemeName,
  ViewRenderer,
} from '../renderer';
import type { FrameTicker, FrameTriad, InstanceFace, ViewportProps } from './viewportTypes';

export const NO_CONSTRAINT_INSPECTION = createConstraintInspection();
// (R1b: the print views' empty lists, one each — new ones in every App render ran the effects keyed on them again.)
export const NO_BODIES: BodyResult[] = [];
export const NO_DIRECT: DirectDisplay[] = [];
export const NO_DIRECT_SELECTION: string[] = [];

export const fmtLen = (v: number) => String(Math.round(v * 10) / 10);

export function displayModeScope(props: ViewportProps): string | undefined {
  if (props.render) return 'CAD display modes are available in Model view.';
  if (props.analysis || props.scalarMaps?.length) return 'CAD display modes are not available with analysis.';
  if (props.mould) return 'CAD display modes are not available with mould displays.';
  if (props.proposal || props.direct?.length) return 'CAD display modes are not available with direct geometry or proposal previews.';
  if (props.instancePreview) return 'CAD display modes are not available while an instance is dragged.';
  if (props.sketch || props.cage || props.tool || props.regions?.length)
    return 'CAD display modes are not available while a sketch, cage or tool is being edited.';
}

/** Copy the current placed selection so later selection changes cannot change the isolated view. */
export function snapshotInstanceIsolation(
  selected: readonly string[],
  placed: readonly Pick<InstanceItem, 'id' | 'bodies'>[],
): readonly string[] | undefined {
  const visible = new Set(placed.filter(item => item.bodies.length > 0).map(item => item.id));
  const snapshot = [...new Set(selected.filter(id => visible.has(id)))];
  return snapshot.length ? snapshot : undefined;
}

/** Diagnose the actual bridge, rather than rejecting a backend that now draws and picks instances. */
export function instanceDisplayStatus(
  status: DisplayModeStatus | null,
  renderer: Pick<ViewRenderer, 'setInstances' | 'pickInstanceFace'> | null,
  hasInstances: boolean,
): DisplayModeStatus | null {
  if (!status || !hasInstances) return status;
  if (typeof renderer?.setInstances !== 'function' || typeof renderer?.pickInstanceFace !== 'function')
    return { ...status, supported: false, reason: 'Instance rendering requires the renderer instance bridge.' };
  return status;
}

/**
 * The overlay lines' looks (G7), as styles.css drew them in SVG; depth-tested now, their hidden parts faint (SVG drew them
 * all alike) — a measure line between two faces runs through the body.
 */
export const BBOX_LOOK = { color: '#7fb2f0', width: 1.2, opacity: 0.85, dash: [5, 4] as const, hidden: 0.6 };
export const ACCENT_OF: Record<ThemeName, string> = { dark: '#3b82f6', light: '#2563eb' };
export const UNDERLAY_LOOK = { color: '#8a93a3', width: 0.75, opacity: 0.7, hidden: 0.35 };
/** G15: the readout chips (styles.css .dim-chip and .dim-text a theme), and the underlays' texts (.underlay-text). */
export const CHIP_LOOKS: Record<ThemeName, Pick<OverlayLabels, 'color' | 'chip'>> = {
  dark: { color: '#f1f4f9', chip: { fill: '#181b21', border: '#3b82f6', padding: 4 } },
  light: { color: '#111827', chip: { fill: '#ffffff', border: '#2563eb', padding: 4 } },
};
export const chipLook = (theme: ThemeName) => CHIP_LOOKS[theme];
export const UNDERLAY_TEXT_LOOK = { color: '#8a93a3', opacity: 0.8, hidden: 0.35 };
/** G13: a frame's axes (the view triad's red, green and blue) and its name's chip — a tool's the accent, a sensor's cyan. */
export const FRAME_AXES = [['x', '#f05d56'], ['y', '#4dc470'], ['z', '#4f94ff']] as const;
export const FRAME_CHIP: Record<'tool' | 'sensor', string> = { tool: '#3b82f6', sensor: '#38bdf8' };

/** A frame's axis ends: its origin and o + size · each column of R. */
export function frameAxisEnds(f: FrameTriad, size: number): { x: Vec3; y: Vec3; z: Vec3 } {
  const end = (k: number): Vec3 => [f.o[0] + size * f.R[k], f.o[1] + size * f.R[3 + k], f.o[2] + size * f.R[6 + k]];
  return { x: end(0), y: end(1), z: end(2) };
}

/** An underlay text as a plane label: its height the em, the anchor its first line's baseline-left (as the SVG text had it). */
export function underlayLabel(
  t: { at: Vec3; dir: Vec3; up: Vec3; text: string; height: number },
): OverlayLabels['labels'][number] {
  const lines = Math.max(1, t.text.split('\n').length);
  const n = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  // (The first baseline sits 0.925 em below the box's top of 1.25 em a line — glyphs.ts' layout.)
  return { text: t.text, at: t.at, size: t.height, align: [0, 0.74 / lines], plane: { right: n(t.dir), up: n(t.up) } };
}

const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

function hslRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** The workspace map's band colours (sRGB 0–1), as the SVG's hsl(240 − 34k, 80 %, 55 %). */
const CLOUD_BANDS = Array.from({ length: 8 }, (_, k) => hslRgb(240 - k * 34, 0.8, 0.55));

/** The viewport's frame counter (R1): the overlay subscribes to it, so a frame draws the overlay again, not the whole viewport. */
export function frameTicker(): FrameTicker {
  const t: FrameTicker = {
    n: 0,
    listeners: new Set(),
    subscribe: l => {
      t.listeners.add(l);
      return () => { t.listeners.delete(l); };
    },
    get: () => t.n,
  };
  return t;
}

export function bumpTicker(t: FrameTicker): void {
  t.n++;
  for (const l of t.listeners) l();
}

/** What the viewport draws over its canvas, again in each frame (R1: the frame's render is this component's alone). */
export function FrameOverlay({ ticker, draw }: { ticker: FrameTicker; draw: () => React.ReactNode }) {
  useSyncExternalStore(ticker.subscribe, ticker.get);
  countRender('ViewportOverlay');
  return createElement(Fragment, null, draw());
}

/** A workspace map as overlay points (G8): a square of 3 a voxel, its band's colour, three quarters opaque. */
export function cloudPoints(cloud: readonly { at: Vec3; t: number }[]): OverlayPoints {
  const P = new Float32Array(3 * cloud.length), C = new Float32Array(3 * cloud.length);
  for (let i = 0; i < cloud.length; i++) {
    const c = cloud[i], b = CLOUD_BANDS[Math.min(7, Math.floor(c.t * 8))];
    P[3 * i] = c.at[0]; P[3 * i + 1] = c.at[1]; P[3 * i + 2] = c.at[2];
    C[3 * i] = b[0]; C[3 * i + 1] = b[1]; C[3 * i + 2] = b[2];
  }
  return { positions: P, colors: C, size: 3, shape: 'square', opacity: 0.75, hidden: 0.35 };
}

/** A box's 12 edges as segments, from min and max (six numbers). */
export function boxSegments(b: readonly number[]): OverlayLines['segments'] {
  const out = new Float32Array(72);
  BOX_EDGES.forEach(([i, j], e) => {
    for (const [k, c] of [[0, i], [1, j]]) {
      for (let a = 0; a < 3; a++) out[6 * e + 3 * k + a] = c & (1 << a) ? b[3 + a] : b[a];
    }
  });
  return out;
}

/** Polylines as segments. */
export function polylineSegments(lines: readonly (readonly Vec3[])[]): OverlayLines['segments'] {
  let n = 0;
  for (const l of lines) n += Math.max(0, l.length - 1);
  const out = new Float32Array(6 * n);
  let o = 0;
  for (const l of lines) {
    for (let i = 0; i + 1 < l.length; i++) {
      const p = l[i], q = l[i + 1];
      out[o++] = p[0]; out[o++] = p[1]; out[o++] = p[2];
      out[o++] = q[0]; out[o++] = q[1]; out[o++] = q[2];
    }
  }
  return out;
}

export function sameInstanceFaces(a: readonly InstanceFace[], b: readonly InstanceFace[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].body !== b[i].body || a[i].face !== b[i].face) return false;
  }
  return true;
}

export function isFarOverlay(coords: readonly number[]): boolean {
  return coords.some(v => Math.abs(v) >= 65536);
}
