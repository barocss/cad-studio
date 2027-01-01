import { ELLIPSE_TOOL_ENTRY, resolveSketchToolByKeyboardEvent } from './ellipseToolRegistration';
import type { SketchPick, SketchState, SketchTool } from '@barocss/cad-model/sketch';
import type { CanvasVectorTool } from './canvasVectorNetwork';

/**
 * Pure state/logic helpers for the BaroCSS 2D Sketch Chrome Overhaul (Issue #94):
 * - 7-Slot Bottom-Center Floating Tool Dock exclusivity
 * - Auto-Collapse Left Model Tree on Sketch Entry & Restore on Exit
 * - Progressive Disclosure Right Inspector context classification (`idle` / `vertex` / `edge` / `multi`)
 * - Cursor-adjacent Floating Constraint Pill valid constraint filtering
 */

export type SketchDockSlotId =
  | 'select'
  | 'pen'
  | 'shapes'
  | 'bend'
  | 'paint-bucket'
  | 'dimension'
  | 'modify';

export type SketchInspectorContextKind = 'idle' | 'vertex' | 'edge' | 'multi';

export interface FloatingConstraintAction {
  readonly id:
    | 'horizontal'
    | 'vertical'
    | 'fix'
    | 'parallel'
    | 'perpendicular'
    | 'equal'
    | 'tangent'
    | 'coincident'
    | 'symmetric'
    | 'angle'
    | 'distance';
  readonly label: string;
  readonly shortLabel: string;
  readonly glyph: string;
  readonly hint: string;
}

export const SHAPE_FLYOUT_TOOLS: readonly { readonly tool: SketchTool; readonly label: string; readonly shortcut?: string }[] = Object.freeze([
  Object.freeze({ tool: 'rectangle', label: 'Rectangle', shortcut: 'R' }),
  Object.freeze({ tool: 'circle', label: 'Circle', shortcut: 'C' }),
  Object.freeze({ tool: ELLIPSE_TOOL_ENTRY.id, label: 'Ellipse', shortcut: ELLIPSE_TOOL_ENTRY.shortcut }),
  Object.freeze({ tool: 'arc', label: 'Arc (3-Pt)', shortcut: 'A' }),
  Object.freeze({ tool: 'carc', label: 'Center Arc', shortcut: 'Q' }),
  Object.freeze({ tool: 'slot', label: 'Slot', shortcut: '⇧O' }),
  Object.freeze({ tool: 'polygon', label: 'Polygon / Line', shortcut: 'L' }),
  Object.freeze({ tool: 'spline', label: 'Fit-Point Spline', shortcut: '⇧S' }),
  Object.freeze({ tool: 'equation-curve', label: 'Equation Curve', shortcut: 'U' }),
  Object.freeze({ tool: 'band', label: 'Sheet Band', shortcut: '⇧M' }),
  Object.freeze({ tool: 'text', label: 'Text', shortcut: 'G' }),
]);

export type ModifyFlyoutItemId =
  | SketchTool
  | 'fillet'
  | 'chamfer'
  | 'offset'
  | 'mirror'
  | 'pattern'
  | 'project-3d'
  | 'blend'
  | 'join'
  | 'outline-stroke'
  | 'slice'
  | 'scale'
  | 'construction'
  | 'export-clean-dxf'
  | 'clear';

export type ModifyFlyoutSectionId = 'line' | 'transform' | 'properties';

export type ModifyInlinePillKind =
  | 'offset'
  | 'mirror'
  | 'pattern'
  | 'project-3d'
  | 'blend'
  | 'outline-stroke'
  | null;

export interface ModifyFlyoutToolItem {
  readonly id: ModifyFlyoutItemId;
  readonly section: ModifyFlyoutSectionId;
  readonly label: string;
  readonly descKey: string;
  readonly shortcut?: string;
  readonly destructive?: boolean;
}

export const MODIFY_FLYOUT_TOOLS: readonly ModifyFlyoutToolItem[] = Object.freeze([
  Object.freeze({ id: 'trim', section: 'line', label: 'Trim', descKey: 'sketch.modify.desc.trim', shortcut: 'T' }),
  Object.freeze({ id: 'extend', section: 'line', label: 'Extend', descKey: 'sketch.modify.desc.extend', shortcut: 'E' }),
  Object.freeze({ id: 'split', section: 'line', label: 'Split', descKey: 'sketch.modify.desc.split', shortcut: '⇧K' }),
  Object.freeze({ id: 'fillet', section: 'transform', label: 'Fillet / Corner', descKey: 'sketch.modify.desc.fillet', shortcut: 'F' }),
  Object.freeze({ id: 'chamfer', section: 'transform', label: '2D Chamfer', descKey: 'sketch.modify.desc.chamfer' }),
  Object.freeze({ id: 'offset', section: 'transform', label: 'Offset', descKey: 'sketch.modify.desc.offset', shortcut: 'O' }),
  Object.freeze({ id: 'mirror', section: 'transform', label: 'Mirror', descKey: 'sketch.modify.desc.mirror', shortcut: 'M' }),
  Object.freeze({ id: 'pattern', section: 'transform', label: '2D Pattern', descKey: 'sketch.modify.desc.pattern', shortcut: '⇧G' }),
  Object.freeze({ id: 'project-3d', section: 'transform', label: 'Project / Intersect 3D', descKey: 'sketch.modify.desc.project3d', shortcut: '⇧U' }),
  Object.freeze({ id: 'blend', section: 'transform', label: '2D Loft / Blend', descKey: 'sketch.modify.desc.blend', shortcut: '⇧B' }),
  Object.freeze({ id: 'join', section: 'transform', label: 'Join', descKey: 'sketch.modify.desc.join', shortcut: '⌘J' }),
  Object.freeze({ id: 'outline-stroke', section: 'transform', label: 'Outline Stroke', descKey: 'sketch.modify.desc.outlineStroke', shortcut: '⇧⌘O' }),
  Object.freeze({ id: 'slice', section: 'transform', label: 'Slice', descKey: 'sketch.modify.desc.slice', shortcut: '⇧⌘X' }),
  Object.freeze({ id: 'scale', section: 'transform', label: 'Scale', descKey: 'sketch.modify.desc.scale', shortcut: 'K' }),
  Object.freeze({ id: 'construction', section: 'properties', label: 'Construction', descKey: 'sketch.modify.desc.construction', shortcut: 'X' }),
  Object.freeze({ id: 'export-clean-dxf', section: 'properties', label: 'Export Clean DXF (1:1)', descKey: 'sketch.modify.desc.exportCleanDxf' }),
  Object.freeze({ id: 'clear', section: 'properties', label: 'Clear sketch', descKey: 'sketch.modify.desc.clear', destructive: true }),
]);

export const MODIFY_FLYOUT_SECTIONS: readonly { readonly id: ModifyFlyoutSectionId; readonly titleKey: string }[] = Object.freeze([
  Object.freeze({ id: 'line', titleKey: 'sketch.modify.sectionLine' }),
  Object.freeze({ id: 'transform', titleKey: 'sketch.modify.sectionTransform' }),
  Object.freeze({ id: 'properties', titleKey: 'sketch.modify.sectionProperties' }),
]);

const SHAPE_TOOL_SET = new Set<SketchTool>([
  'rectangle',
  'circle',
  'arc',
  'carc',
  'slot',
  'polygon',
  'ellipse',
  'spline',
  'bezier',
  'equation-curve',
  'text',
  'band',
]);

const MODIFY_TOOL_SET = new Set<SketchTool>(['trim', 'extend', 'split']);

/**
 * Strictly maps the active Sketch tool + Vector Network mode to EXACTLY ONE
 * of the 7 2D Sketch Tool Dock slots (#94, #128).
 */
export function resolveActiveSketchDockSlot(
  sketchTool: SketchTool,
  canvasVectorMode: CanvasVectorTool | null,
  activeModifyPill: ModifyInlinePillKind = null,
): SketchDockSlotId {
  if (activeModifyPill !== null) return 'modify';
  if (canvasVectorMode === 'pen' || canvasVectorMode === 'pencil') return 'pen';
  if (canvasVectorMode === 'bend') return 'bend';
  if (canvasVectorMode === 'paint-bucket') return 'paint-bucket';
  if (canvasVectorMode === 'scale' || canvasVectorMode === 'fillet') return 'modify';
  if (canvasVectorMode === 'select') return 'select';
  if (sketchTool === 'dimension') return 'dimension';
  if (MODIFY_TOOL_SET.has(sketchTool)) return 'modify';
  if (SHAPE_TOOL_SET.has(sketchTool)) return 'shapes';
  return 'select';
}

/** Resolve dynamic Slot 7 (`Modify ▾`) label key when a Modify sub-tool or inline pill is active (#128). */
export function resolveModifyDockLabelKey(
  sketchTool: SketchTool,
  canvasVectorMode: CanvasVectorTool | null,
  activeModifyPill: ModifyInlinePillKind = null,
  cornerBlendKind: 'fillet' | 'chamfer' = 'fillet',
): string {
  if (activeModifyPill === 'offset') return 'sketch.modify.offset';
  if (activeModifyPill === 'mirror') return 'sketch.modify.mirror';
  if (activeModifyPill === 'pattern') return 'sketch.modify.pattern';
  if (activeModifyPill === 'project-3d') return 'sketch.modify.project3dShort';
  if (activeModifyPill === 'blend') return 'sketch.modify.blendShort';
  if (activeModifyPill === 'outline-stroke') return 'sketch.modify.outlineStroke';
  if (canvasVectorMode === 'fillet') return cornerBlendKind === 'chamfer' ? 'sketch.modify.chamfer' : 'sketch.modify.fillet';
  if (canvasVectorMode === 'scale') return 'sketch.dock.scale';
  if (sketchTool === 'trim') return 'sketch.modify.trim';
  if (sketchTool === 'extend') return 'sketch.modify.extend';
  if (sketchTool === 'split') return 'sketch.modify.split';
  return 'sketch.dock.modify';
}

/** Resolve dynamic Slot 7 (`Modify ▾`) icon id so active sub-tools like Mirror never keep the Trim scissor icon (#1882). */
export function resolveModifyDockIconId(
  sketchTool: SketchTool,
  canvasVectorMode: CanvasVectorTool | null,
  activeModifyPill: ModifyInlinePillKind = null,
  cornerBlendKind: 'fillet' | 'chamfer' = 'fillet',
): 'offset' | 'mirror' | 'pattern' | 'project-3d' | 'blend' | 'outline-stroke' | 'fillet' | 'chamfer' | 'scale' | 'extend' | 'split' | 'trim' {
  if (activeModifyPill === 'offset') return 'offset';
  if (activeModifyPill === 'mirror') return 'mirror';
  if (activeModifyPill === 'pattern') return 'pattern';
  if (activeModifyPill === 'project-3d') return 'project-3d';
  if (activeModifyPill === 'blend') return 'blend';
  if (activeModifyPill === 'outline-stroke') return 'outline-stroke';
  if (canvasVectorMode === 'fillet') return cornerBlendKind === 'chamfer' ? 'chamfer' : 'fillet';
  if (canvasVectorMode === 'scale') return 'scale';
  if (sketchTool === 'extend') return 'extend';
  if (sketchTool === 'split') return 'split';
  return 'trim';
}

/**
 * Classify the Right Sketch Inspector into one of 4 progressive-disclosure modes
 * based on the current sketch selection (`sketch.picked`):
 * - `idle`: 0 selected -> Regions, 2D Booleans (if >=2 closed regions), collapsed Sketch Settings
 * - `vertex`: 1 vertex selected -> X/Y, live Corner Radius (R), Tangent Mode
 * - `edge`: 1 edge selected -> Length/Radius, Geometry, Construction (X), single-edge H/V/Fix
 * - `multi`: 2+ entities selected -> Cursor-adjacent Floating Constraint Pill
 */
export function classifySketchInspectorContext(sketch: SketchState | null): {
  readonly kind: SketchInspectorContextKind;
  readonly picked: readonly SketchPick[];
  readonly vertexIndex: number | null;
  readonly edgeIndex: number | null;
} {
  const picked = sketch?.picked ?? [];
  if (picked.length === 0) {
    return { kind: 'idle', picked, vertexIndex: null, edgeIndex: null };
  }
  if (picked.length === 1) {
    const first = picked[0];
    if (first.kind === 'point') {
      return { kind: 'vertex', picked, vertexIndex: first.i, edgeIndex: null };
    }
    if (first.kind === 'edge') {
      return { kind: 'edge', picked, vertexIndex: null, edgeIndex: first.i };
    }
  }
  return { kind: 'multi', picked, vertexIndex: null, edgeIndex: null };
}

const SINGLE_EDGE_CONSTRAINTS: readonly FloatingConstraintAction[] = Object.freeze([
  Object.freeze({ id: 'horizontal', label: 'Horizontal', shortLabel: 'H', glyph: '―', hint: 'Lock line horizontal' }),
  Object.freeze({ id: 'vertical', label: 'Vertical', shortLabel: 'V', glyph: '│', hint: 'Lock line vertical' }),
  Object.freeze({ id: 'fix', label: 'Fix', shortLabel: 'Fix', glyph: '⚓', hint: 'Anchor geometry in place' }),
]);

const MULTI_EDGE_LINE_CONSTRAINTS: readonly FloatingConstraintAction[] = Object.freeze([
  Object.freeze({ id: 'parallel', label: 'Parallel', shortLabel: 'Parallel', glyph: '∥', hint: 'Keep selected segments parallel' }),
  Object.freeze({ id: 'perpendicular', label: 'Perpendicular', shortLabel: 'Perp', glyph: '⊥', hint: 'Lock selected segments at 90°' }),
  Object.freeze({ id: 'equal', label: 'Equal', shortLabel: 'Equal', glyph: '=', hint: 'Constrain lengths or radii equal' }),
  Object.freeze({ id: 'angle', label: 'Angle', shortLabel: 'Angle', glyph: '∠', hint: 'Lock angle between segments' }),
  Object.freeze({ id: 'distance', label: 'Distance', shortLabel: 'Dist', glyph: '↔', hint: 'Lock spacing between entities' }),
]);

const ARC_OR_CIRCLE_PAIR_CONSTRAINTS: readonly FloatingConstraintAction[] = Object.freeze([
  Object.freeze({ id: 'tangent', label: 'Tangent', shortLabel: 'Tangent', glyph: '⏣', hint: 'Make curve smooth tangent' }),
  Object.freeze({ id: 'equal', label: 'Equal Radius', shortLabel: 'Equal', glyph: '=', hint: 'Match radii' }),
  Object.freeze({ id: 'coincident', label: 'Concentric / Coincident', shortLabel: 'Coinc', glyph: '⊙', hint: 'Share center or endpoint' }),
  Object.freeze({ id: 'distance', label: 'Distance', shortLabel: 'Dist', glyph: '↔', hint: 'Lock center distance' }),
]);

const MULTI_POINT_CONSTRAINTS: readonly FloatingConstraintAction[] = Object.freeze([
  Object.freeze({ id: 'coincident', label: 'Coincident', shortLabel: 'Coinc', glyph: '⊙', hint: 'Merge/lock endpoints together' }),
  Object.freeze({ id: 'horizontal', label: 'Horizontal Align', shortLabel: 'H', glyph: '―', hint: 'Align points horizontally' }),
  Object.freeze({ id: 'vertical', label: 'Vertical Align', shortLabel: 'V', glyph: '│', hint: 'Align points vertically' }),
  Object.freeze({ id: 'symmetric', label: 'Symmetric', shortLabel: 'Sym', glyph: '⇔', hint: 'Mirror symmetrically' }),
  Object.freeze({ id: 'distance', label: 'Distance', shortLabel: 'Dist', glyph: '↔', hint: 'Lock point-to-point distance' }),
]);

/**
 * Filter constraint actions to ONLY those geometrically valid for the active selection
 * (used by both the Edge Inspector and the cursor-adjacent Floating Constraint Pill).
 */
export function resolveValidConstraintsForSelection(sketch: SketchState | null): readonly FloatingConstraintAction[] {
  const ctx = classifySketchInspectorContext(sketch);
  if (ctx.kind === 'idle' || ctx.kind === 'vertex') return [];
  if (ctx.kind === 'edge') {
    const poly = sketch?.shape?.kind === 'polygon' ? sketch.shape : null;
    const isArc = Boolean(poly && ctx.edgeIndex !== null && Math.abs(poly.bulges?.[ctx.edgeIndex] ?? 0) > 1e-5);
    if (isArc) {
      return SINGLE_EDGE_CONSTRAINTS.filter(c => c.id === 'fix');
    }
    return SINGLE_EDGE_CONSTRAINTS;
  }

  const hasCircle = ctx.picked.some(p => p.kind === 'circle');
  const points = ctx.picked.filter(p => p.kind === 'point');
  const edges = ctx.picked.filter(p => p.kind === 'edge');
  const poly = sketch?.shape?.kind === 'polygon' ? sketch.shape : null;
  const hasArcEdge = Boolean(
    poly && edges.some(e => Math.abs(poly.bulges?.[e.i] ?? 0) > 1e-5),
  );

  if (hasCircle || hasArcEdge) {
    return ARC_OR_CIRCLE_PAIR_CONSTRAINTS;
  }
  if (points.length >= 2 && edges.length === 0) {
    return MULTI_POINT_CONSTRAINTS;
  }
  if (edges.length >= 2) {
    return MULTI_EDGE_LINE_CONSTRAINTS;
  }
  // Mixed point + edge
  return [
    MULTI_POINT_CONSTRAINTS[0], // Coincident
    MULTI_POINT_CONSTRAINTS[4], // Distance
    MULTI_POINT_CONSTRAINTS[3], // Symmetric
  ];
}

/**
 * Pure state transition for Auto-Collapsing the Left Model Tree on Sketch Entry
 * and restoring the user's previous open/collapsed state on Sketch Exit (#94).
 */
export function computeSketchTreeAutoCollapseTransition(input: {
  readonly wasSketching: boolean;
  readonly isSketching: boolean;
  readonly currentBrowserOpen: boolean;
  readonly savedBrowserOpen: boolean | null;
}): {
  readonly nextBrowserOpen: boolean | null;
  readonly nextSavedBrowserOpen: boolean | null;
} {
  if (!input.wasSketching && input.isSketching) {
    // Entering Sketch Mode: remember prior state and collapse Left Tree to free 260px canvas width
    return {
      nextBrowserOpen: false,
      nextSavedBrowserOpen: input.currentBrowserOpen,
    };
  }
  if (input.wasSketching && !input.isSketching) {
    // Exiting Sketch Mode: restore previous open/collapsed state
    return {
      nextBrowserOpen: input.savedBrowserOpen ?? input.currentBrowserOpen,
      nextSavedBrowserOpen: null,
    };
  }
  return {
    nextBrowserOpen: null,
    nextSavedBrowserOpen: input.savedBrowserOpen,
  };
}

export { ELLIPSE_TOOL_ENTRY, resolveSketchToolByKeyboardEvent };
