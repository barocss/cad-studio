/**
 * Layer 1 — Unified Studio Command Registry.
 *
 * Single canonical source of truth for Studio Command IDs and declarative `when`
 * context expressions across Modeling, Sketch, Drawing, SubD, and Skeleton modes.
 * Keyboard dispatch, ribbon buttons, context menus, and Command Palette can all
 * query and execute through the same command definitions so UI and shortcuts never drift.
 */
import type { SketchTool } from '@barocss/cad-model/sketch';

export type StudioCommandMode = 'modeling' | 'sketch' | 'drawing' | 'subd' | 'skeleton';

export type StudioSelectionKind =
  | 'body'
  | 'face'
  | 'edge'
  | 'vertex'
  | 'sketch-entity'
  | 'sketch-dimension'
  | 'sketch-constraint'
  | 'annotation';

export type StudioCommandCategory =
  | 'general'
  | 'modeling'
  | 'sketch'
  | 'view'
  | 'drawing'
  | 'subd'
  | 'skeleton';

export type StudioCommandId =
  // General
  | 'general.undo'
  | 'general.redo'
  | 'general.save'
  | 'general.open'
  | 'general.openPalette'
  | 'general.openHelp'
  | 'general.toggleAi'
  | 'chat.attachSelection'
  | 'general.repeatLast'
  | 'general.cancel'
  | 'general.apply'
  // View
  | 'view.fit'
  // Modeling
  | 'model.deleteSelection'
  | 'model.duplicate'
  | 'model.copy'
  | 'model.paste'
  | 'model.printFace'
  | 'feature.sketch'
  | 'feature.extrude'
  | 'feature.box'
  | 'feature.cylinder'
  | 'feature.revolve'
  | 'feature.loft'
  | 'feature.sweep'
  | 'feature.hole'
  | 'feature.fillet'
  | 'feature.chamfer'
  | 'feature.shell'
  | 'feature.draft'
  | 'feature.split'
  | 'feature.union'
  | 'feature.difference'
  | 'feature.intersect'
  | 'feature.move'
  | 'feature.rotate'
  | 'feature.align'
  | 'feature.mirror'
  | 'feature.linearPattern'
  | 'feature.placeOnFace'
  | 'feature.offset'
  | 'inspect.measure'
  | 'select.edgeLoop'
  | 'select.boundaryEdges'
  | 'select.sharpEdges'
  | 'select.invert'
  // Sketch
  | 'sketch.deleteSelection'
  | 'sketch.deleteDimension'
  | 'sketch.deleteConstraint'
  | 'sketch.toggleConstruction'
  | 'sketch.lookAt'
  | 'sketch.finish'
  | 'sketch.finishAndExtrude'
  | 'sketch.tool.rectangle'
  | 'sketch.tool.circle'
  | 'sketch.tool.line'
  | 'sketch.tool.arc'
  | 'sketch.tool.centreArc'
  | 'sketch.tool.ellipse'
  | 'sketch.tool.slot'
  | 'sketch.tool.spline'
  | 'sketch.tool.bezier'
  | 'sketch.tool.equationCurve'
  | 'sketch.tool.text'
  | 'sketch.tool.band'
  | 'sketch.tool.trim'
  | 'sketch.tool.extend'
  | 'sketch.tool.split'
  | 'sketch.tool.select'
  | 'sketch.tool.dimension'
  // Drawing
  | 'drawing.deleteSelection'
  | 'drawing.cancel'
  // SubD
  | 'subd.delete'
  | 'subd.extrude'
  | 'subd.insertLoop'
  | 'subd.bridge'
  | 'subd.fill'
  | 'subd.weld'
  | 'subd.crease'
  | 'subd.toggleSmooth'
  | 'subd.mode.vertex'
  | 'subd.mode.edge'
  | 'subd.mode.face'
  // Skeleton
  | 'skeleton.deleteSelection'
  | 'skeleton.tool.draw'
  | 'skeleton.tool.select'
  | 'skeleton.cyclePlane';

export interface StudioCommandContext {
  readonly mode: StudioCommandMode;
  readonly hasSelection: boolean;
  readonly selectionKinds?: readonly StudioSelectionKind[];
  readonly typing: boolean;
  readonly numberBox?: boolean;
  readonly activeCommand: boolean;
  readonly measurementActive: boolean;
  readonly paletteOpen: boolean;
  readonly dialogBlocked: boolean;
}

export interface CommandWhenCondition {
  readonly modes?: readonly StudioCommandMode[];
  readonly notTyping?: boolean;
  readonly allowSketchNumberBox?: boolean;
  readonly requireNoActiveCommand?: boolean;
  readonly requireNoMeasurement?: boolean;
  readonly requireSelection?: boolean;
  readonly requireSelectionKinds?: readonly StudioSelectionKind[];
}

export interface StudioCommandDefinition {
  readonly id: StudioCommandId;
  readonly label: string;
  readonly category: StudioCommandCategory;
  readonly when: CommandWhenCondition;
  readonly modelCommandId?: string;
  readonly sketchTool?: SketchTool;
  readonly rebindable: boolean;
  /** Layer 4 explicit global whitelist: may bypass text-input / panel focus scopes when a command modifier is held. */
  readonly globalInInput?: boolean;
}

const WHEN_GLOBAL_NOT_TYPING: CommandWhenCondition = Object.freeze({ notTyping: true });
const WHEN_MODEL_IDLE: CommandWhenCondition = Object.freeze({
  modes: Object.freeze(['modeling'] as const),
  notTyping: true,
  requireNoActiveCommand: true,
  requireNoMeasurement: true,
});
const WHEN_MODEL_BODY: CommandWhenCondition = Object.freeze({
  ...WHEN_MODEL_IDLE,
  requireSelectionKinds: Object.freeze(['body'] as const),
});
const WHEN_MODEL_FACE: CommandWhenCondition = Object.freeze({
  ...WHEN_MODEL_IDLE,
  requireSelectionKinds: Object.freeze(['face'] as const),
});
const WHEN_MODEL_EDGE: CommandWhenCondition = Object.freeze({
  ...WHEN_MODEL_IDLE,
  requireSelectionKinds: Object.freeze(['edge'] as const),
});
const WHEN_MODEL_FACE_OR_BODY: CommandWhenCondition = Object.freeze({
  ...WHEN_MODEL_IDLE,
  requireSelectionKinds: Object.freeze(['face', 'body'] as const),
});
const WHEN_MODEL_ANY_SELECTION: CommandWhenCondition = Object.freeze({
  ...WHEN_MODEL_IDLE,
  requireSelectionKinds: Object.freeze(['body', 'face', 'edge', 'vertex'] as const),
});
const WHEN_SKETCH_EDIT: CommandWhenCondition = Object.freeze({
  modes: Object.freeze(['sketch'] as const),
  notTyping: true,
  requireNoActiveCommand: true,
  requireNoMeasurement: true,
});
const WHEN_SKETCH_DIMENSION: CommandWhenCondition = Object.freeze({
  ...WHEN_SKETCH_EDIT,
  requireSelectionKinds: Object.freeze(['sketch-dimension'] as const),
});
const WHEN_SKETCH_CONSTRAINT: CommandWhenCondition = Object.freeze({
  ...WHEN_SKETCH_EDIT,
  requireSelectionKinds: Object.freeze(['sketch-constraint'] as const),
});
const WHEN_SKETCH_TOOL: CommandWhenCondition = Object.freeze({
  modes: Object.freeze(['sketch'] as const),
  notTyping: true,
  allowSketchNumberBox: true,
  requireNoActiveCommand: true,
});
const WHEN_DRAWING: CommandWhenCondition = Object.freeze({
  modes: Object.freeze(['drawing'] as const),
  notTyping: true,
});
const WHEN_SUBD: CommandWhenCondition = Object.freeze({
  modes: Object.freeze(['subd'] as const),
  notTyping: true,
});
const WHEN_SKELETON: CommandWhenCondition = Object.freeze({
  modes: Object.freeze(['skeleton'] as const),
  notTyping: true,
});

export const STUDIO_COMMANDS: readonly StudioCommandDefinition[] = Object.freeze([
  // General
  Object.freeze({ id: 'general.undo', label: 'Undo', category: 'general', when: WHEN_GLOBAL_NOT_TYPING, rebindable: false }),
  Object.freeze({ id: 'general.redo', label: 'Redo', category: 'general', when: WHEN_GLOBAL_NOT_TYPING, rebindable: false }),
  Object.freeze({ id: 'general.save', label: 'Save (.bcad)', category: 'general', when: Object.freeze({}), rebindable: false, globalInInput: true }),
  Object.freeze({ id: 'general.open', label: 'Open file', category: 'general', when: Object.freeze({}), rebindable: false, globalInInput: true }),
  Object.freeze({ id: 'general.openPalette', label: 'Command Palette', category: 'general', when: WHEN_GLOBAL_NOT_TYPING, rebindable: true, globalInInput: true }),
  Object.freeze({ id: 'general.openHelp', label: 'Keyboard & Mouse Help', category: 'general', when: WHEN_GLOBAL_NOT_TYPING, rebindable: true }),
  Object.freeze({ id: 'general.toggleAi', label: 'Toggle AI Copilot', category: 'general', when: Object.freeze({}), rebindable: false, globalInInput: true }),
  Object.freeze({ id: 'chat.attachSelection', label: 'Ask AI with Selection', category: 'general', when: WHEN_GLOBAL_NOT_TYPING, rebindable: true }),
  Object.freeze({ id: 'general.repeatLast', label: 'Repeat Last Command', category: 'general', when: WHEN_GLOBAL_NOT_TYPING, rebindable: true }),
  Object.freeze({ id: 'general.cancel', label: 'Cancel / Clear Selection', category: 'general', when: Object.freeze({}), rebindable: false }),
  Object.freeze({ id: 'general.apply', label: 'Apply Active Command', category: 'general', when: Object.freeze({}), rebindable: false }),

  // View
  Object.freeze({
    id: 'view.fit',
    label: 'Fit View to Selection / Model',
    category: 'view',
    when: Object.freeze({
      modes: Object.freeze(['modeling', 'skeleton'] as const),
      notTyping: true,
      requireNoActiveCommand: false,
    }),
    rebindable: true,
  }),

  // Modeling
  Object.freeze({ id: 'model.deleteSelection', label: 'Delete Selected Feature / Body', category: 'modeling', when: WHEN_MODEL_IDLE, rebindable: true }),
  Object.freeze({ id: 'model.duplicate', label: 'Duplicate Body', category: 'modeling', when: WHEN_MODEL_BODY, modelCommandId: 'duplicate', rebindable: true }),
  Object.freeze({ id: 'model.copy', label: 'Copy Body', category: 'modeling', when: WHEN_MODEL_BODY, rebindable: false }),
  Object.freeze({ id: 'model.paste', label: 'Paste Body', category: 'modeling', when: WHEN_MODEL_IDLE, rebindable: false }),
  Object.freeze({ id: 'model.printFace', label: 'Set Print Face', category: 'modeling', when: WHEN_MODEL_FACE, rebindable: true }),
  Object.freeze({ id: 'feature.sketch', label: 'New Sketch', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'sketch', rebindable: true }),
  Object.freeze({ id: 'feature.extrude', label: 'Extrude', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'extrude', rebindable: true }),
  Object.freeze({ id: 'feature.box', label: 'Box', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'box', rebindable: true }),
  Object.freeze({ id: 'feature.cylinder', label: 'Cylinder', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'cylinder', rebindable: true }),
  Object.freeze({ id: 'feature.revolve', label: 'Revolve', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'revolve', rebindable: true }),
  Object.freeze({ id: 'feature.loft', label: 'Loft', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'loft', rebindable: true }),
  Object.freeze({ id: 'feature.sweep', label: 'Sweep', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'sweep-curve', rebindable: true }),
  Object.freeze({ id: 'feature.hole', label: 'Hole', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'hole', rebindable: true }),
  Object.freeze({ id: 'feature.fillet', label: 'Fillet', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'fillet', rebindable: true }),
  Object.freeze({ id: 'feature.chamfer', label: 'Chamfer', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'chamfer', rebindable: true }),
  Object.freeze({ id: 'feature.shell', label: 'Shell', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'shell', rebindable: true }),
  Object.freeze({ id: 'feature.draft', label: 'Draft', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'draft', rebindable: true }),
  Object.freeze({ id: 'feature.split', label: 'Split', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'split', rebindable: true }),
  Object.freeze({ id: 'feature.union', label: 'Union (Join)', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'union', rebindable: true }),
  Object.freeze({ id: 'feature.difference', label: 'Difference (Cut)', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'difference', rebindable: true }),
  Object.freeze({ id: 'feature.intersect', label: 'Intersect', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'intersect', rebindable: true }),
  Object.freeze({ id: 'feature.move', label: 'Move / Transform', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'move', rebindable: true }),
  Object.freeze({ id: 'feature.rotate', label: 'Rotate', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'rotate', rebindable: true }),
  Object.freeze({ id: 'feature.align', label: 'Align', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'align', rebindable: true }),
  Object.freeze({ id: 'feature.mirror', label: 'Mirror', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'mirror', rebindable: true }),
  Object.freeze({ id: 'feature.linearPattern', label: 'Linear Pattern', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'linear-pattern', rebindable: true }),
  Object.freeze({ id: 'feature.placeOnFace', label: 'Place on Face', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'place-on-face', rebindable: true }),
  Object.freeze({ id: 'feature.offset', label: 'Offset Face', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'offset-face', rebindable: true }),
  Object.freeze({ id: 'inspect.measure', label: 'Measure', category: 'modeling', when: WHEN_MODEL_IDLE, modelCommandId: 'measure', rebindable: true }),
  Object.freeze({ id: 'select.edgeLoop', label: 'Select Edge Loop', category: 'modeling', when: WHEN_MODEL_EDGE, modelCommandId: 'select-edge-loop', rebindable: true }),
  Object.freeze({ id: 'select.boundaryEdges', label: 'Select Boundary Edges', category: 'modeling', when: WHEN_MODEL_FACE_OR_BODY, modelCommandId: 'select-boundary-edges', rebindable: true }),
  Object.freeze({ id: 'select.sharpEdges', label: 'Select Sharp Edges', category: 'modeling', when: WHEN_MODEL_FACE_OR_BODY, modelCommandId: 'select-sharp-edges', rebindable: true }),
  Object.freeze({ id: 'select.invert', label: 'Invert Selection', category: 'modeling', when: WHEN_MODEL_ANY_SELECTION, modelCommandId: 'invert-selection', rebindable: true }),

  // Sketch
  Object.freeze({ id: 'sketch.deleteDimension', label: 'Delete Selected Sketch Dimension', category: 'sketch', when: WHEN_SKETCH_DIMENSION, rebindable: false }),
  Object.freeze({ id: 'sketch.deleteConstraint', label: 'Delete Selected Sketch Constraint', category: 'sketch', when: WHEN_SKETCH_CONSTRAINT, rebindable: false }),
  Object.freeze({ id: 'sketch.deleteSelection', label: 'Delete Selected Sketch Entity / Constraint', category: 'sketch', when: WHEN_SKETCH_EDIT, rebindable: true }),
  Object.freeze({ id: 'sketch.toggleConstruction', label: 'Toggle Construction Geometry', category: 'sketch', when: WHEN_SKETCH_TOOL, rebindable: true }),
  Object.freeze({ id: 'sketch.lookAt', label: 'Look At Sketch Plane', category: 'sketch', when: WHEN_SKETCH_TOOL, rebindable: true }),
  Object.freeze({ id: 'sketch.finish', label: 'Finish Sketch', category: 'sketch', when: WHEN_SKETCH_EDIT, rebindable: false }),
  Object.freeze({ id: 'sketch.finishAndExtrude', label: 'Finish Sketch & Extrude', category: 'sketch', when: WHEN_SKETCH_TOOL, rebindable: true }),
  Object.freeze({ id: 'sketch.tool.rectangle', label: 'Sketch Rectangle', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'rectangle', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.circle', label: 'Sketch Circle', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'circle', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.line', label: 'Sketch Line / Polyline', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'polygon', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.arc', label: 'Sketch Arc', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'arc', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.centreArc', label: 'Sketch Centre Arc', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'carc', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.ellipse', label: 'Sketch Ellipse', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'ellipse', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.slot', label: 'Sketch Slot', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'slot', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.spline', label: 'Sketch Spline', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'spline', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.bezier', label: 'Sketch Bézier', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'bezier', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.equationCurve', label: 'Sketch Equation Curve', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'equation-curve', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.text', label: 'Sketch Text', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'text', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.band', label: 'Sketch Band', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'band', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.trim', label: 'Sketch Trim', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'trim', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.extend', label: 'Sketch Extend', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'extend', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.split', label: 'Sketch Split', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'split', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.select', label: 'Sketch Select', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'select', rebindable: true }),
  Object.freeze({ id: 'sketch.tool.dimension', label: 'Sketch Dimension', category: 'sketch', when: WHEN_SKETCH_TOOL, sketchTool: 'dimension', rebindable: true }),

  // Drawing
  Object.freeze({ id: 'drawing.deleteSelection', label: 'Delete Selected Drawing Annotation', category: 'drawing', when: WHEN_DRAWING, rebindable: true }),
  Object.freeze({ id: 'drawing.cancel', label: 'Cancel Drawing Tool', category: 'drawing', when: WHEN_DRAWING, rebindable: false }),

  // SubD
  Object.freeze({ id: 'subd.delete', label: 'SubD Delete', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.extrude', label: 'SubD Extrude', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.insertLoop', label: 'SubD Insert Loop', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.bridge', label: 'SubD Bridge', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.fill', label: 'SubD Fill', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.weld', label: 'SubD Weld', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.crease', label: 'SubD Crease', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.toggleSmooth', label: 'SubD Toggle Smooth Cage', category: 'subd', when: WHEN_SUBD, rebindable: true }),
  Object.freeze({ id: 'subd.mode.vertex', label: 'SubD Vertex Mode', category: 'subd', when: WHEN_SUBD, rebindable: false }),
  Object.freeze({ id: 'subd.mode.edge', label: 'SubD Edge Mode', category: 'subd', when: WHEN_SUBD, rebindable: false }),
  Object.freeze({ id: 'subd.mode.face', label: 'SubD Face Mode', category: 'subd', when: WHEN_SUBD, rebindable: false }),

  // Skeleton (3D Sketch)
  Object.freeze({ id: 'skeleton.deleteSelection', label: 'Delete Selected 3D Sketch Entity', category: 'skeleton', when: WHEN_SKELETON, rebindable: true }),
  Object.freeze({ id: 'skeleton.tool.draw', label: '3D Sketch Line Tool', category: 'skeleton', when: WHEN_SKELETON, rebindable: true }),
  Object.freeze({ id: 'skeleton.tool.select', label: '3D Sketch Select Tool', category: 'skeleton', when: WHEN_SKELETON, rebindable: true }),
  Object.freeze({ id: 'skeleton.cyclePlane', label: '3D Sketch Cycle Plane', category: 'skeleton', when: WHEN_SKELETON, rebindable: true }),
] as const);

const COMMAND_BY_ID: ReadonlyMap<StudioCommandId, StudioCommandDefinition> = new Map(
  STUDIO_COMMANDS.map(cmd => [cmd.id, cmd]),
);

const COMMAND_BY_MODEL_ID: ReadonlyMap<string, StudioCommandId> = new Map(
  STUDIO_COMMANDS
    .filter((cmd): cmd is StudioCommandDefinition & { readonly modelCommandId: string } => Boolean(cmd.modelCommandId))
    .map(cmd => [cmd.modelCommandId, cmd.id]),
);

const COMMAND_BY_SKETCH_TOOL: ReadonlyMap<SketchTool, StudioCommandId> = new Map(
  STUDIO_COMMANDS
    .filter((cmd): cmd is StudioCommandDefinition & { readonly sketchTool: SketchTool } => Boolean(cmd.sketchTool))
    .map(cmd => [cmd.sketchTool, cmd.id]),
);

export function getStudioCommand(id: StudioCommandId | string): StudioCommandDefinition | undefined {
  return COMMAND_BY_ID.get(id as StudioCommandId);
}

export function studioCommandIdForModelCommand(modelCommandId: string): StudioCommandId | undefined {
  return COMMAND_BY_MODEL_ID.get(modelCommandId);
}

export function studioCommandIdForSketchTool(tool: SketchTool): StudioCommandId | undefined {
  return COMMAND_BY_SKETCH_TOOL.get(tool);
}

/**
 * Specificity rank for keymap resolution:
 * - 3: `mode + selectionKinds`
 * - 2: `mode`-only
 * - 1: global + `selectionKinds`
 * - 0: global
 */
export function commandSpecificity(when: CommandWhenCondition): number {
  const hasMode = Boolean(when.modes && when.modes.length > 0);
  const hasSelectionKinds = Boolean(when.requireSelectionKinds && when.requireSelectionKinds.length > 0);
  if (hasMode && hasSelectionKinds) return 3;
  if (hasMode) return 2;
  if (hasSelectionKinds) return 1;
  return 0;
}

export function evaluateWhen(when: CommandWhenCondition, ctx: StudioCommandContext): boolean {
  if (ctx.dialogBlocked || ctx.paletteOpen) return false;
  if (when.modes && !when.modes.includes(ctx.mode)) return false;
  if (when.notTyping && ctx.typing) {
    if (!(when.allowSketchNumberBox && ctx.mode === 'sketch' && ctx.numberBox)) {
      return false;
    }
  }
  if (when.requireNoActiveCommand && ctx.activeCommand) return false;
  if (when.requireNoMeasurement && ctx.measurementActive) return false;
  if (when.requireSelection && !ctx.hasSelection) return false;
  if (when.requireSelectionKinds && when.requireSelectionKinds.length > 0) {
    const activeKinds = ctx.selectionKinds;
    if (!activeKinds || activeKinds.length === 0) return false;
    if (!when.requireSelectionKinds.some(kind => activeKinds.includes(kind))) return false;
  }
  return true;
}

export type CommandHandler = () => boolean | void;

export interface CommandRegistry {
  canExecute(id: StudioCommandId, ctx: StudioCommandContext): boolean;
  executeCommand(id: StudioCommandId, ctx: StudioCommandContext): boolean;
  listCommands(mode?: StudioCommandMode): readonly StudioCommandDefinition[];
}

export function createCommandRegistry(
  handlers: Readonly<Partial<Record<StudioCommandId, CommandHandler>>>,
): CommandRegistry {
  return Object.freeze({
    canExecute(id: StudioCommandId, ctx: StudioCommandContext): boolean {
      const def = COMMAND_BY_ID.get(id);
      if (!def || !handlers[id]) return false;
      return evaluateWhen(def.when, ctx);
    },

    executeCommand(id: StudioCommandId, ctx: StudioCommandContext): boolean {
      const def = COMMAND_BY_ID.get(id);
      const handler = handlers[id];
      if (!def || !handler || !evaluateWhen(def.when, ctx)) return false;
      const result = handler();
      return result !== false;
    },

    listCommands(mode?: StudioCommandMode): readonly StudioCommandDefinition[] {
      if (!mode) return STUDIO_COMMANDS;
      return STUDIO_COMMANDS.filter(cmd => !cmd.when.modes || cmd.when.modes.includes(mode));
    },
  });
}
