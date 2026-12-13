import type { Vec3 } from '@barocss/cad-model/engine/mesh';
import type { DisplayMode, ViewState } from './renderer';

// How the studio shows its display modes and its picks (R2): the same on both renderers, WebGL2's (renderer.ts) and
// WebGPU's (gpuRenderer.ts). Each renderer keeps what is tuned for it (its ambient, shadow and AO, its shaders).

/** A surface in x-ray: its opacity (at most). */
export const XRAY_OPACITY = 0.25;
/** What is faded — the parts outside an isolation, a faded instance: its opacity times this. */
export const FADED = 0.15;
/** A ghost body's opacity (at most). */
export const GHOST_OPACITY = 0.35;
/** Edges' opacity. */
export const EDGE_OPACITY = 0.9;
/** Edges' opacity when non-isolated bodies/instances render as wireframe context. */
export const ISOLATION_WIREFRAME_EDGE_OPACITY = 0.45;
/** Hidden lines dashed: the hidden part's share of the line's opacity, and its dash (CSS pixels on, off). */
export const HIDDEN_LINE_SHARE = 0.55;
export const HIDDEN_DASH: readonly [number, number] = [6, 4];
/** The section's hatch over a cut face: black at this opacity (its colour × 0.45 however it is lit). */
export const HATCH_OPACITY = 0.55;
/** Thread lines' opacity. */
export const THREAD_OPACITY = 0.55;
/** Tool/section accent and its share of a section cap's base colour. */
export const ACCENT: Vec3 = [0.910, 0.761, 0.353];
export const SELECT_MIX = 0.42;
/** Selection uses a high-contrast CAD blue palette; tool accents and section caps retain their existing colour. */
export const SELECTION_MIX = 0.64;
export const SELECTION_HOVER_MIX = 0.22;
/** Whole-body selection/hover wash (subtler than single-face selection so Body vs Face picks stay distinct). */
export const BODY_SELECTION_MIX = 0.28;
export const BODY_HOVER_MIX = 0.12;
export const SELECTION_EDGE_WIDTH = 3.4;
/** Individual edge strokes in CSS pixels, independent of other selected edges. */
export const PICKED_EDGE_WIDTH = 2;
export const HOVERED_EDGE_WIDTH = 2;
export const SELECTION_OUTLINE_WIDTH = 3;

/** The colours both renderers' themes share. */
export interface PaletteColors {
  readonly selection: Vec3;
  readonly selectionHover: Vec3;
  readonly bgTop: Vec3;
  readonly bgBottom: Vec3;
  readonly grid: Vec3;
  readonly base: Vec3;
  readonly edge: Vec3;
  /** High-contrast edge ink for line-only display modes (HLR, hidden-lines-dashed, wireframe) and wireframe context. */
  readonly lineModeEdge: Vec3;
  /** Subtle lifted unlit occlusion fill for HLR & hidden-lines-dashed so silhouettes separate cleanly from the backdrop. */
  readonly lineModeFill: Vec3;
}

export const PALETTE: Readonly<{ dark: PaletteColors; light: PaletteColors }> = Object.freeze({
  dark: Object.freeze({
    selection: [37 / 255, 132 / 255, 255 / 255] as Vec3,
    selectionHover: [96 / 255, 165 / 255, 250 / 255] as Vec3,
    bgTop: [0.180, 0.188, 0.208] as Vec3,
    bgBottom: [0.094, 0.098, 0.106] as Vec3,
    grid: [0.55, 0.55, 0.57] as Vec3,
    base: [0.74, 0.75, 0.78] as Vec3,
    edge: [0.05, 0.05, 0.06] as Vec3,
    lineModeEdge: [0.86, 0.90, 0.96] as Vec3,
    lineModeFill: [0.141, 0.161, 0.204] as Vec3,
  }),
  light: Object.freeze({
    selection: [29 / 255, 108 / 255, 232 / 255] as Vec3,
    selectionHover: [78 / 255, 142 / 255, 240 / 255] as Vec3,
    bgTop: [0.965, 0.972, 0.980] as Vec3,
    bgBottom: [0.780, 0.812, 0.851] as Vec3,
    grid: [0.30, 0.34, 0.40] as Vec3,
    base: [0.70, 0.74, 0.80] as Vec3,
    edge: [0.11, 0.14, 0.19] as Vec3,
    lineModeEdge: [0.118, 0.161, 0.231] as Vec3,
    lineModeFill: [0.941, 0.953, 0.969] as Vec3,
  }),
});

/** Whether a display mode renders native CAD edges without lit PBR/MatCap face shading. */
export function isLineOnlyDisplayMode(mode: DisplayMode): boolean {
  return mode === 'hidden-lines-removed' || mode === 'hidden-lines-dashed' || mode === 'wireframe';
}

/** Whether a display mode renders an unlit occlusion fill behind visible edges (HLR / hidden-lines-dashed). */
export function usesHlrOcclusionFill(mode: DisplayMode): boolean {
  return mode === 'hidden-lines-removed' || mode === 'hidden-lines-dashed';
}

/** Theme-aware native edge ink for ordinary vs line-only display modes and wireframe isolation context. */
export function edgeColorForDisplayMode(
  theme: Pick<PaletteColors, 'edge' | 'lineModeEdge'>,
  mode: DisplayMode,
  wireContext = false,
): Vec3 {
  return wireContext || isLineOnlyDisplayMode(mode) ? theme.lineModeEdge : theme.edge;
}

/** WCAG 2.1 relative luminance for an sRGB `[0..1]` triplet. */
export function srgbLuminance(rgb: Vec3): number {
  const linearize = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linearize(rgb[0]) + 0.7152 * linearize(rgb[1]) + 0.0722 * linearize(rgb[2]);
}

/** WCAG 2.1 contrast ratio (`1..21`) between two sRGB `[0..1]` colours. */
export function contrastRatio(a: Vec3, b: Vec3): number {
  const la = srgbLuminance(a);
  const lb = srgbLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** A body's faces as hovered (1) and selected (2): selection over hover. */
export function faceStateOf(view: ViewState, bi: number): Map<number, number> {
  const faceState = new Map<number, number>();
  if (view.hoverFace?.body === bi) faceState.set(view.hoverFace.face, 1);
  for (const f of view.selectedFaces) if (f.body === bi) faceState.set(f.face, 2);
  return faceState;
}
/** A body's edges as hovered (1) and selected (2): selection over hover. */
export function edgeStateOf(view: ViewState, bi: number): Map<number, number> {
  const edgeState = new Map<number, number>();
  if (view.hoverEdge?.body === bi) edgeState.set(view.hoverEdge.edge, 1);
  for (const e of view.selectedEdges) if (e.body === bi) edgeState.set(e.edge, 2);
  return edgeState;
}

/** These modes show native edges behind the front surface. */
export function showsRearEdges(mode: DisplayMode): boolean {
  return mode === 'wireframe' || mode === 'x-ray';
}
