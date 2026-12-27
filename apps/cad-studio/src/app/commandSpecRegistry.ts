import type { StudioI18nKey } from '../i18n/studioI18n';

export type CoreModelingCommandId =
  | 'extrude'
  | 'hole'
  | 'fillet'
  | 'chamfer'
  | 'shell'
  | 'draft'
  | 'revolve'
  | 'sweep'
  | 'loft'
  | 'linear-pattern'
  | 'circular-pattern'
  | 'offset-face';

export type Phase2CommandId =
  // Sheet Metal (9)
  | 'sheet-base'
  | 'sheet-flange'
  | 'sheet-hem'
  | 'sheet-jog'
  | 'sheet-corner-relief'
  | 'sheet-louver'
  | 'sheet-gusset'
  | 'sheet-bead'
  | 'sheet-lofted-flange'
  // Surface (4)
  | 'offset-surface'
  | 'surface-revolve'
  | 'surface-sweep'
  | 'thicken'
  // Plastics (5)
  | 'lip-groove'
  | 'panel-cutout'
  | 'vent'
  | 'snap-fit'
  | 'mounting-boss'
  // Structural Frames (5)
  | 'frame'
  | 'frame-member'
  | 'end-cap'
  | 'gusset'
  | 'weld-bead'
  // Secondary Modeling (5)
  | 'scale'
  | 'move'
  | 'torus'
  | 'thin-extrude'
  | 'split';

export type RegisteredCommandId = CoreModelingCommandId | Phase2CommandId;

export type CommandDomain =
  | 'core'
  | 'sheet-metal'
  | 'surface'
  | 'plastics'
  | 'frames'
  | 'secondary';

export type CommandFieldUnit = 'mm' | 'deg' | 'count' | 'ratio' | 'enum' | 'bool';

export interface CommandFieldBounds {
  readonly min?: number;
  readonly max?: number;
  readonly positiveOnly?: boolean;
  readonly nonzero?: boolean;
  readonly integer?: boolean;
  readonly openUnit?: boolean;
  readonly zeroNeutral?: boolean;
  readonly signedOffset?: boolean;
}

export interface CommandFieldSpec {
  readonly key: string;
  readonly reEditKeys?: readonly string[];
  readonly unit: CommandFieldUnit;
  readonly bounds?: CommandFieldBounds;
  readonly requiredInCreateAndReEdit: boolean;
}

export interface CreateOnlyHandleSpec {
  readonly key: string;
  readonly reason: string;
}

export interface CommandSpec {
  readonly commandId: RegisteredCommandId;
  readonly domain: CommandDomain;
  readonly commandAliases?: readonly string[];
  readonly historyNodeKinds: readonly string[];
  readonly fields: readonly CommandFieldSpec[];
  readonly reeditGizmo: boolean;
  readonly reeditGizmoKind?: 'handles' | 'transform' | 'both';
  readonly reeditHandleWrapper?: string;
  readonly requiredCreateHandles: readonly string[];
  readonly requiredReEditHandles: readonly string[];
  readonly createOnlyHandles?: readonly CreateOnlyHandleSpec[];
  readonly undoLabelKey: StudioI18nKey;
}

/**
 * Declarative Single Source of Truth (SSOT) for Phase 1 + Phase 2 Modeling Commands (40 total:
 * 12 Core + 9 Sheet Metal + 4 Surface + 5 Plastics + 5 Structural Frames + 5 Secondary Modeling).
 * Drives field units, numeric/slider bounds, create ↔ re-edit handle/gizmo parity, and undo labels.
 */
export const COMMAND_SPEC_REGISTRY: readonly CommandSpec[] = Object.freeze([
  // ── Phase 1: Core 12 Modeling Commands ──────────────────────────────────────
  {
    commandId: 'extrude',
    domain: 'core',
    historyNodeKinds: ['extrude', 'region-extrude', 'face-end-extrude'],
    fields: [
      { key: 'h', reEditKeys: ['h1'], unit: 'mm', bounds: { nonzero: true }, requiredInCreateAndReEdit: true },
      { key: 'h2', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'from', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'draft', unit: 'deg', bounds: { min: -44, max: 44, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['h'],
    requiredReEditHandles: ['h'],
    undoLabelKey: 'history.feature.extrude',
  },
  {
    commandId: 'hole',
    domain: 'core',
    historyNodeKinds: ['hole', 'blind-drill-hole'],
    fields: [
      { key: 'd', reEditKeys: ['dia'], unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'depth', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'drillDepth', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'pointAngle', unit: 'deg', bounds: { min: 60, max: 170 }, requiredInCreateAndReEdit: false },
      { key: 'csd', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'csa', unit: 'deg', bounds: { min: 30, max: 150 }, requiredInCreateAndReEdit: false },
      { key: 'cd', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'ch', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'pn', unit: 'count', bounds: { min: 2, max: 64, integer: true }, requiredInCreateAndReEdit: false },
      { key: 'x', reEditKeys: ['c0'], unit: 'mm', bounds: { signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'y', reEditKeys: ['c1'], unit: 'mm', bounds: { signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'angleDeg', unit: 'deg', bounds: { min: -360, max: 360, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'type', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['x', 'd'],
    requiredReEditHandles: ['c0', 'dia'],
    undoLabelKey: 'history.feature.hole',
  },
  {
    commandId: 'fillet',
    domain: 'core',
    historyNodeKinds: ['fillet'],
    fields: [
      { key: 'radius', reEditKeys: ['r'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'endRadius', reEditKeys: ['r1'], unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'rho', unit: 'ratio', bounds: { min: 0, max: 1, openUnit: true }, requiredInCreateAndReEdit: false },
      { key: 'tension', unit: 'ratio', bounds: { min: 0, max: 1, openUnit: true }, requiredInCreateAndReEdit: false },
      { key: 'shape', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'overflow', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'cornerSolution', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['radius'],
    requiredReEditHandles: ['r'],
    undoLabelKey: 'history.feature.fillet',
  },
  {
    commandId: 'chamfer',
    domain: 'core',
    historyNodeKinds: ['chamfer'],
    fields: [
      { key: 'distance', reEditKeys: ['d'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'distance2', reEditKeys: ['d2'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'angle', unit: 'deg', bounds: { min: 0, max: 90, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'profile', reEditKeys: ['chamferProfile'], unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'overflow', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['distance'],
    requiredReEditHandles: ['d'],
    undoLabelKey: 'history.feature.chamfer',
  },
  {
    commandId: 'shell',
    domain: 'core',
    historyNodeKinds: ['shell', 'shell-corner', 'shell-walls'],
    fields: [
      { key: 't', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'wallMode', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['t'],
    requiredReEditHandles: ['t'],
    undoLabelKey: 'history.feature.shell',
  },
  {
    commandId: 'draft',
    domain: 'core',
    commandAliases: ['draft-edit', 'pivot-face'],
    historyNodeKinds: ['draft'],
    fields: [
      { key: 'deg', unit: 'deg', bounds: { min: -44, max: 44, nonzero: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'deg2', unit: 'deg', bounds: { min: -44, max: 44, nonzero: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'neutral', unit: 'mm', bounds: { min: -10000, max: 10000, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'sides', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'pull', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['deg'],
    requiredReEditHandles: ['deg'],
    undoLabelKey: 'history.feature.draft',
  },
  {
    commandId: 'revolve',
    domain: 'core',
    historyNodeKinds: ['revolve'],
    fields: [
      { key: 'deg', unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: true },
      { key: 'deg2', unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: false },
      { key: 'axisOffset', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'axis', reEditKeys: ['sketchAxis'], unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['axisOffset', 'deg'],
    requiredReEditHandles: ['axisOffset', 'deg'],
    undoLabelKey: 'history.feature.revolve',
  },
  {
    commandId: 'sweep',
    domain: 'core',
    commandAliases: ['sweep-curve'],
    historyNodeKinds: ['sweep', 'sweep-curve'],
    fields: [
      { key: 'sweepTwist', reEditKeys: ['twist', 'twistDeg'], unit: 'deg', bounds: { min: -360, max: 360, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'sweepScale', reEditKeys: ['scale', 'scaleFactor', 'endScale'], unit: 'ratio', bounds: { min: 0.05, max: 10, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'sweepFrame', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'both',
    reeditHandleWrapper: 'withSweepCurveEditHandles',
    requiredCreateHandles: ['sweepScale'],
    requiredReEditHandles: ['sweepScale'],
    undoLabelKey: 'history.feature.sweep',
  },
  {
    commandId: 'loft',
    domain: 'core',
    historyNodeKinds: ['loft'],
    fields: [
      { key: 'z0', unit: 'mm', bounds: { signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'z1', unit: 'mm', bounds: { signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'startMagnitude', unit: 'ratio', bounds: { min: 0, max: 5, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'endMagnitude', unit: 'ratio', bounds: { min: 0, max: 5, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'guide', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'guideB', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSurfaceLoftEditHandles',
    requiredCreateHandles: ['startMagnitude', 'endMagnitude'],
    requiredReEditHandles: ['startMagnitude', 'endMagnitude'],
    undoLabelKey: 'history.feature.loft',
  },
  {
    commandId: 'linear-pattern',
    domain: 'core',
    historyNodeKinds: ['linear-pattern', 'linear-span-pattern'],
    fields: [
      { key: 'spacing', unit: 'mm', bounds: { nonzero: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'count', unit: 'count', bounds: { min: 2, max: 24, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'count2', unit: 'count', bounds: { min: 1, max: 20, integer: true }, requiredInCreateAndReEdit: false },
      { key: 'spacing2', unit: 'mm', bounds: { nonzero: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'span', unit: 'mm', bounds: { nonzero: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'axis', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'result', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'both',
    requiredCreateHandles: ['spacing', 'count'],
    requiredReEditHandles: ['spacing', 'count'],
    undoLabelKey: 'history.feature.linearPattern',
  },
  {
    commandId: 'circular-pattern',
    domain: 'core',
    historyNodeKinds: ['circular-pattern'],
    fields: [
      { key: 'count', unit: 'count', bounds: { min: 2, max: 64, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'span', reEditKeys: ['step', 'spacing', 'angle'], unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: true },
      { key: 'px', reEditKeys: ['axisAt0', 'pivotX'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'py', reEditKeys: ['axisAt1', 'pivotY'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'pz', reEditKeys: ['pivotZ'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'axis', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'result', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'both',
    requiredCreateHandles: ['px', 'span'],
    requiredReEditHandles: ['span'],
    createOnlyHandles: [
      {
        key: 'px',
        reason: 'Pivot origin is positioned interactively during creation; on re-edit the pattern axis origin is edited via axisAt0/axisAt1 fields.',
      },
    ],
    undoLabelKey: 'history.feature.circularPattern',
  },
  {
    commandId: 'offset-face',
    domain: 'core',
    commandAliases: ['offset-face-edit'],
    historyNodeKinds: ['offset-face'],
    fields: [
      { key: 'd', reEditKeys: ['distance'], unit: 'mm', bounds: { min: -10000, max: 10000, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['d'],
    requiredReEditHandles: ['d'],
    undoLabelKey: 'history.feature.offsetFace',
  },

  // ── Phase 2: Sheet Metal (9) ────────────────────────────────────────────────
  {
    commandId: 'sheet-base',
    domain: 'sheet-metal',
    commandAliases: ['sheet-plate'],
    historyNodeKinds: ['sheet-base'],
    fields: [
      { key: 't', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'r', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'k', unit: 'ratio', bounds: { min: 0, max: 1, openUnit: true }, requiredInCreateAndReEdit: true },
      { key: 'side', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetBaseEditHandles',
    requiredCreateHandles: ['t'],
    requiredReEditHandles: ['t'],
    undoLabelKey: 'history.feature.sheetPlate',
  },
  {
    commandId: 'sheet-flange',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-flange'],
    fields: [
      { key: 'length', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'angle', unit: 'deg', bounds: { min: 1, max: 179 }, requiredInCreateAndReEdit: true },
      { key: 'r', reEditKeys: ['ownBendRadius'], unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'o0', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'o1', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'rw', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'rd', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'cornerGap', unit: 'mm', bounds: { min: 0.01, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'overlapRatio', unit: 'ratio', bounds: { min: 0.05, max: 0.95 }, requiredInCreateAndReEdit: false },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'cornerOverlap', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetFlangeEditHandles',
    requiredCreateHandles: ['length', 'angle'],
    requiredReEditHandles: ['length', 'angle'],
    undoLabelKey: 'history.feature.flange',
  },
  {
    commandId: 'sheet-hem',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-hem'],
    fields: [
      { key: 'length', unit: 'mm', bounds: { min: 0.2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'gap', unit: 'mm', bounds: { min: 0.2, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'radius', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'angle', unit: 'deg', bounds: { min: 185, max: 270 }, requiredInCreateAndReEdit: false },
      { key: 'o0', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'o1', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'hemType', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetHemEditHandles',
    requiredCreateHandles: ['length'],
    requiredReEditHandles: ['length'],
    undoLabelKey: 'history.feature.hem',
  },
  {
    commandId: 'sheet-jog',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-jog'],
    fields: [
      { key: 'offset', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'length', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'angle', unit: 'deg', bounds: { min: 15, max: 90 }, requiredInCreateAndReEdit: true },
      { key: 'o0', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'o1', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetJogEditHandles',
    requiredCreateHandles: ['offset', 'length'],
    requiredReEditHandles: ['offset', 'length'],
    undoLabelKey: 'history.feature.jog',
  },
  {
    commandId: 'sheet-corner-relief',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-corner-relief'],
    fields: [
      { key: 'size', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'shape', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetCornerReliefEditCommand',
    requiredCreateHandles: [],
    requiredReEditHandles: ['size'],
    undoLabelKey: 'history.feature.cornerRelief',
  },
  {
    commandId: 'sheet-louver',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-louver'],
    fields: [
      { key: 'length', unit: 'mm', bounds: { min: 4, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'width', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'height', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'count', unit: 'count', bounds: { min: 1, max: 12, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'spacing', unit: 'mm', bounds: { min: 2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'angle', unit: 'deg', bounds: { min: -180, max: 180, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'u', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'v', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetLouverEditHandles',
    requiredCreateHandles: ['u', 'height', 'length'],
    requiredReEditHandles: ['u', 'height', 'length'],
    undoLabelKey: 'cmd.sheetLouver',
  },
  {
    commandId: 'sheet-gusset',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-gusset'],
    fields: [
      { key: 'width', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'leg1', unit: 'mm', bounds: { min: 2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'leg2', unit: 'mm', bounds: { min: 2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'count', unit: 'count', bounds: { min: 1, max: 8, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'spacing', unit: 'mm', bounds: { min: 4, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'offset', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'profile', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'style', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetGussetEditHandles',
    requiredCreateHandles: ['offset', 'width', 'leg1'],
    requiredReEditHandles: ['offset', 'width', 'leg1'],
    undoLabelKey: 'cmd.sheetGusset',
  },
  {
    commandId: 'sheet-bead',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-bead'],
    fields: [
      { key: 'width', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'depth', unit: 'mm', bounds: { min: 0.2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'draftAngle', unit: 'deg', bounds: { min: 0, max: 84.9, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'filletRadius', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'endCondition', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetBeadEditHandles',
    requiredCreateHandles: ['depth', 'width'],
    requiredReEditHandles: ['depth', 'width'],
    undoLabelKey: 'cmd.sheetBead',
  },
  {
    commandId: 'sheet-lofted-flange',
    domain: 'sheet-metal',
    historyNodeKinds: ['sheet-lofted-flange'],
    fields: [
      { key: 'baseW', unit: 'mm', bounds: { min: 8, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'baseD', unit: 'mm', bounds: { min: 8, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'topD', reEditKeys: ['topDepth'], unit: 'mm', bounds: { min: 6, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'height', unit: 'mm', bounds: { min: 4, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 't', reEditKeys: ['thickness'], unit: 'mm', bounds: { min: 0.2, max: 20, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'r', reEditKeys: ['bendRadius'], unit: 'mm', bounds: { min: 0, max: 50, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'facets', reEditKeys: ['facetsPerQuarter'], unit: 'count', bounds: { min: 1, max: 12, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'seamGap', unit: 'mm', bounds: { min: 0, max: 10, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'k', reEditKeys: ['kFactor'], unit: 'ratio', bounds: { min: 0, max: 1, openUnit: true }, requiredInCreateAndReEdit: true },
      { key: 'forming', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'side', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSheetLoftedFlangeEditHandles',
    requiredCreateHandles: ['height', 'baseW', 'topD'],
    requiredReEditHandles: ['height', 'baseW', 'topD'],
    undoLabelKey: 'cmd.sheetLoftedFlange',
  },

  // ── Phase 2: Surface (4) ────────────────────────────────────────────────────
  {
    commandId: 'offset-surface',
    domain: 'surface',
    historyNodeKinds: ['offset-surface'],
    fields: [
      { key: 'distance', reEditKeys: ['d'], unit: 'mm', bounds: { min: -1000, max: 1000, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'flip', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withOffsetSurfaceEditHandles',
    requiredCreateHandles: ['distance'],
    requiredReEditHandles: ['distance'],
    undoLabelKey: 'ctxMenu.cmd.offset-surface',
  },
  {
    commandId: 'surface-revolve',
    domain: 'surface',
    historyNodeKinds: ['surface-revolve'],
    fields: [
      { key: 'angle', unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: true },
      { key: 'angle2', unit: 'deg', bounds: { min: 1, max: 359 }, requiredInCreateAndReEdit: false },
      { key: 'axisOffset', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'flip', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSurfaceRevolveEditHandles',
    requiredCreateHandles: ['angle'],
    requiredReEditHandles: ['angle'],
    undoLabelKey: 'ctxMenu.cmd.surface-revolve',
  },
  {
    commandId: 'surface-sweep',
    domain: 'surface',
    historyNodeKinds: ['surface-sweep'],
    fields: [
      { key: 'twistAngle', unit: 'deg', bounds: { min: -720, max: 720, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'endScale', unit: 'ratio', bounds: { min: 0.05, max: 20, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'orientation', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'both',
    reeditHandleWrapper: 'withSurfaceSweepEditHandles',
    requiredCreateHandles: [],
    requiredReEditHandles: ['endScale'],
    undoLabelKey: 'cmd.surfaceSweep',
  },
  {
    commandId: 'thicken',
    domain: 'surface',
    historyNodeKinds: ['thicken'],
    fields: [
      { key: 't', reEditKeys: ['thickness'], unit: 'mm', bounds: { min: 0.1, max: 10000, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'side', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['t'],
    requiredReEditHandles: ['t'],
    undoLabelKey: 'cmd.thicken',
  },

  // ── Phase 2: Plastics (5) ───────────────────────────────────────────────────
  {
    commandId: 'lip-groove',
    domain: 'plastics',
    historyNodeKinds: ['lip-groove'],
    fields: [
      { key: 'lipHeight', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'lipThickness', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'clearance', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'mode', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'side', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withLipGrooveEditHandles',
    requiredCreateHandles: ['lipHeight', 'lipThickness'],
    requiredReEditHandles: ['lipHeight', 'lipThickness'],
    undoLabelKey: 'ctxMenu.cmd.lip-groove',
  },
  {
    commandId: 'panel-cutout',
    domain: 'plastics',
    historyNodeKinds: ['panel-cutout'],
    fields: [
      { key: 'diameter', unit: 'mm', bounds: { min: 4, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'flatSpan', unit: 'mm', bounds: { min: 2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'keyWidth', unit: 'mm', bounds: { min: 1.2, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'keyDepth', unit: 'mm', bounds: { min: 0.8, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'mountHoleDiameter', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'mountHoleSpacing', unit: 'mm', bounds: { min: 8, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'depth', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'angle', unit: 'deg', bounds: { min: -180, max: 180, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'x', reEditKeys: ['centerU'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'y', reEditKeys: ['centerV'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'style', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withPanelCutoutEditHandles',
    requiredCreateHandles: ['x', 'diameter', 'flatSpan', 'mountHoleSpacing'],
    requiredReEditHandles: ['x', 'diameter', 'flatSpan', 'mountHoleSpacing'],
    undoLabelKey: 'cmd.panelCutout',
  },
  {
    commandId: 'vent',
    domain: 'plastics',
    historyNodeKinds: ['vent'],
    fields: [
      { key: 'width', unit: 'mm', bounds: { min: 2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'height', unit: 'mm', bounds: { min: 2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'rimWidth', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'sparWidth', unit: 'mm', bounds: { min: 0.2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'slotWidth', unit: 'mm', bounds: { min: 0.3, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'depth', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'spokeCount', unit: 'count', bounds: { min: 3, max: 16, integer: true }, requiredInCreateAndReEdit: false },
      { key: 'angle', unit: 'deg', bounds: { min: -180, max: 180, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'x', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'y', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'pattern', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withVentEditHandles',
    requiredCreateHandles: ['x', 'width', 'height'],
    requiredReEditHandles: ['x', 'width', 'height'],
    undoLabelKey: 'cmd.vent',
  },
  {
    commandId: 'snap-fit',
    domain: 'plastics',
    historyNodeKinds: ['snap-fit'],
    fields: [
      { key: 'beamLength', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'width', unit: 'mm', bounds: { min: 0.3, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'baseThickness', unit: 'mm', bounds: { min: 0.2, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'tipThickness', unit: 'mm', bounds: { min: 0.15, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'hookUndercut', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'entryAngle', unit: 'deg', bounds: { min: 5, max: 85 }, requiredInCreateAndReEdit: true },
      { key: 'retentionAngle', unit: 'deg', bounds: { min: 15, max: 90 }, requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'deg', bounds: { min: -180, max: 360, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'x', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'y', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withSnapFitEditHandles',
    requiredCreateHandles: ['x', 'beamLength'],
    requiredReEditHandles: ['x', 'beamLength'],
    undoLabelKey: 'cmd.snapFit',
  },
  {
    commandId: 'mounting-boss',
    domain: 'plastics',
    historyNodeKinds: ['mounting-boss'],
    fields: [
      { key: 'outerDiameter', unit: 'mm', bounds: { min: 0.4, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'height', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'holeDiameter', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'holeDepth', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'draft', unit: 'deg', bounds: { min: 0, max: 25, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'ribCount', unit: 'count', bounds: { min: 0, max: 12, integer: true, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'ribThickness', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'ribHeight', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'ribLength', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'ribAngle', unit: 'deg', bounds: { min: -180, max: 180, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'x', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'y', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withMountingBossEditHandles',
    requiredCreateHandles: ['x', 'height', 'outerDiameter'],
    requiredReEditHandles: ['x', 'height', 'outerDiameter'],
    undoLabelKey: 'ctxMenu.cmd.mounting-boss',
  },

  // ── Phase 2: Structural Frames (5) ──────────────────────────────────────────
  {
    commandId: 'frame',
    domain: 'frames',
    historyNodeKinds: ['frame'],
    fields: [
      { key: 'W', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'D', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'H', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'w', reEditKeys: ['s.width'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'h', reEditKeys: ['s.height'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 't', reEditKeys: ['s.wall'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'ro', reEditKeys: ['s.outerRadius'], unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'roll', unit: 'deg', bounds: { min: -360, max: 360, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'gap', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'anchor', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'corners', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withFrameEditHandles',
    requiredCreateHandles: ['x', 'W', 'D', 'H'],
    requiredReEditHandles: ['roll'],
    createOnlyHandles: [
      { key: 'x', reason: 'Skeleton origin handle is used during initial preset frame placement; on re-edit vertices p0..pN are edited directly.' },
      { key: 'W', reason: 'Preset skeleton width applies only during initial preset creation; committed frames edit individual vertices.' },
      { key: 'D', reason: 'Preset skeleton depth applies only during initial preset creation; committed frames edit individual vertices.' },
      { key: 'H', reason: 'Preset skeleton height applies only during initial preset creation; committed frames edit individual vertices.' },
    ],
    undoLabelKey: 'cmd.frame',
  },
  {
    commandId: 'frame-member',
    domain: 'frames',
    historyNodeKinds: ['frame-member'],
    fields: [
      { key: 'w', reEditKeys: ['s.width'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'h', reEditKeys: ['s.height'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 't', reEditKeys: ['s.wall'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'ro', reEditKeys: ['s.outerRadius'], unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'len', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'roll', unit: 'deg', bounds: { min: -360, max: 360, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'anchor', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withFrameMemberEditHandles',
    requiredCreateHandles: ['x0', 'x1', 'z1', 'roll'],
    requiredReEditHandles: ['len', 'roll'],
    createOnlyHandles: [
      { key: 'x0', reason: 'Start endpoint handle is used during member creation; re-edit drives total length along the member axis via len.' },
      { key: 'x1', reason: 'End endpoint handle is used during member creation; re-edit drives total length along the member axis via len.' },
      { key: 'z1', reason: 'Vertical endpoint offset handle is used during member creation; re-edit drives total length along the member axis via len.' },
    ],
    undoLabelKey: 'cmd.frameMember',
  },
  {
    commandId: 'end-cap',
    domain: 'frames',
    historyNodeKinds: ['end-cap'],
    fields: [
      { key: 't', reEditKeys: ['thickness'], unit: 'mm', bounds: { min: 0.5, max: 100, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'end', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'fit', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withEndCapEditHandles',
    requiredCreateHandles: ['t'],
    requiredReEditHandles: ['thickness'],
    undoLabelKey: 'cmd.endCap',
  },
  {
    commandId: 'gusset',
    domain: 'frames',
    historyNodeKinds: ['gusset'],
    fields: [
      { key: 'l1', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'l2', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 't', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'clip', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: true },
      { key: 'offset', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withGussetEditHandles',
    requiredCreateHandles: [],
    requiredReEditHandles: ['l1', 'l2'],
    undoLabelKey: 'cmd.gusset',
  },
  {
    commandId: 'weld-bead',
    domain: 'frames',
    historyNodeKinds: ['weld-bead'],
    fields: [
      { key: 'leg', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'end', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'inner', unit: 'bool', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'withWeldBeadEditHandles',
    requiredCreateHandles: [],
    requiredReEditHandles: ['leg'],
    undoLabelKey: 'cmd.weldBead',
  },

  // ── Phase 2: Secondary Modeling (5) ─────────────────────────────────────────
  {
    commandId: 'scale',
    domain: 'secondary',
    historyNodeKinds: ['scale'],
    fields: [
      { key: 'factor', reEditKeys: ['k', 'kx', 'ky', 'kz', 'sx', 'sy', 'sz'], unit: 'ratio', bounds: { min: 0, max: 1000, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'px', reEditKeys: ['p0'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'py', reEditKeys: ['p1'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'pz', reEditKeys: ['p2'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'mode', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'transform',
    reeditHandleWrapper: 'buildHistoryEditTransformGizmo',
    requiredCreateHandles: [],
    requiredReEditHandles: [],
    undoLabelKey: 'history.feature.scale',
  },
  {
    commandId: 'move',
    domain: 'secondary',
    historyNodeKinds: ['translate'],
    fields: [
      { key: 'x', reEditKeys: ['o0'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'y', reEditKeys: ['o1'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'z', reEditKeys: ['o2'], unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'transform',
    reeditHandleWrapper: 'buildHistoryEditTransformGizmo',
    requiredCreateHandles: [],
    requiredReEditHandles: [],
    undoLabelKey: 'history.feature.move',
  },
  {
    commandId: 'torus',
    domain: 'secondary',
    // Torus commits a `revolve` node stamped with `made.command === 'torus'`; keep historyNodeKinds
    // disjoint from `'revolve'` so SPEC_LOOKUP never overwrites generic Revolve.
    historyNodeKinds: ['torus'],
    fields: [
      { key: 'R', unit: 'mm', bounds: { min: 1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'r', unit: 'mm', bounds: { min: 0.5, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'x', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'y', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'z', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    reeditHandleWrapper: 'torusHistoryEditCommand',
    requiredCreateHandles: ['x', 'R', 'r'],
    requiredReEditHandles: ['x', 'R', 'r'],
    undoLabelKey: 'history.feature.torus',
  },
  {
    commandId: 'thin-extrude',
    domain: 'secondary',
    historyNodeKinds: ['thin-extrude'],
    fields: [
      { key: 'wallThickness', unit: 'mm', bounds: { min: 0.05, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'h', unit: 'mm', bounds: { min: 0.1, nonzero: true }, requiredInCreateAndReEdit: true },
      { key: 'height2', unit: 'mm', bounds: { min: 0, zeroNeutral: true }, requiredInCreateAndReEdit: false },
      { key: 'from', unit: 'mm', bounds: { min: -10000, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'draft', unit: 'deg', bounds: { min: -60, max: 60, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'draft2', unit: 'deg', bounds: { min: -60, max: 60, zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: false },
      { key: 'wallSide', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'extent', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'handles',
    requiredCreateHandles: ['h'],
    requiredReEditHandles: ['h'],
    undoLabelKey: 'cmd.thinExtrude',
  },
  {
    commandId: 'split',
    domain: 'secondary',
    historyNodeKinds: ['split'],
    fields: [
      { key: 'at', unit: 'mm', bounds: { zeroNeutral: true, signedOffset: true }, requiredInCreateAndReEdit: true },
      { key: 'axis', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'outputSide', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    reeditGizmo: true,
    reeditGizmoKind: 'transform',
    reeditHandleWrapper: 'buildHistoryEditTransformGizmo',
    requiredCreateHandles: ['at'],
    requiredReEditHandles: [],
    createOnlyHandles: [
      { key: 'at', reason: 'Split plane offset is driven on re-edit by the dedicated Split Plane TransformGizmo (previewPlane + move/moveAlong + axisBar).' },
    ],
    undoLabelKey: 'history.feature.split',
  },
]);

const SPEC_LOOKUP = new Map<string, CommandSpec>();
for (const spec of COMMAND_SPEC_REGISTRY) {
  SPEC_LOOKUP.set(spec.commandId, spec);
  for (const alias of spec.commandAliases ?? []) {
    SPEC_LOOKUP.set(alias, spec);
  }
  for (const nodeKind of spec.historyNodeKinds) {
    SPEC_LOOKUP.set(nodeKind, spec);
  }
}

function findFieldSpec(spec: CommandSpec | undefined, fieldKey: string): CommandFieldSpec | undefined {
  if (!spec) return undefined;
  return spec.fields.find(f => f.key === fieldKey || f.reEditKeys?.includes(fieldKey));
}

export function getCommandSpec(commandOrNodeKind: string): CommandSpec | undefined {
  return SPEC_LOOKUP.get(commandOrNodeKind);
}

export function getCommandFieldUnit(commandOrNodeKind: string, fieldKey: string): CommandFieldUnit | undefined {
  return findFieldSpec(getCommandSpec(commandOrNodeKind), fieldKey)?.unit;
}

export function getCommandFieldBounds(commandOrNodeKind: string, fieldKey: string): CommandFieldBounds | undefined {
  return findFieldSpec(getCommandSpec(commandOrNodeKind), fieldKey)?.bounds;
}

export function getRequiredReEditHandles(commandOrNodeKind: string): readonly string[] {
  return getCommandSpec(commandOrNodeKind)?.requiredReEditHandles ?? [];
}

export function getCommandSpecsByDomain(domain: CommandDomain): readonly CommandSpec[] {
  return COMMAND_SPEC_REGISTRY.filter(spec => spec.domain === domain);
}
