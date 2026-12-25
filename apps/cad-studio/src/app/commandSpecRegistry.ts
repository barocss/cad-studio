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

export type CommandFieldUnit = 'mm' | 'deg' | 'count' | 'ratio' | 'enum' | 'bool';

export interface CommandFieldBounds {
  readonly min?: number;
  readonly max?: number;
  readonly positiveOnly?: boolean;
  readonly nonzero?: boolean;
  readonly integer?: boolean;
  readonly openUnit?: boolean;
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
  readonly commandId: CoreModelingCommandId;
  readonly commandAliases?: readonly string[];
  readonly historyNodeKinds: readonly string[];
  readonly fields: readonly CommandFieldSpec[];
  readonly requiredCreateHandles: readonly string[];
  readonly requiredReEditHandles: readonly string[];
  readonly createOnlyHandles?: readonly CreateOnlyHandleSpec[];
  readonly undoLabelKey: StudioI18nKey;
}

/**
 * Declarative Single Source of Truth (SSOT) for the Core 12 Modeling Commands.
 * Drives field units, numeric/slider bounds, create ↔ re-edit handle parity, and undo labels.
 */
export const COMMAND_SPEC_REGISTRY: readonly CommandSpec[] = Object.freeze([
  {
    commandId: 'extrude',
    historyNodeKinds: ['extrude', 'region-extrude', 'face-end-extrude'],
    fields: [
      { key: 'h', reEditKeys: ['h1'], unit: 'mm', bounds: { nonzero: true }, requiredInCreateAndReEdit: true },
      { key: 'h2', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'from', unit: 'mm', requiredInCreateAndReEdit: true },
      { key: 'draft', unit: 'deg', bounds: { min: -44, max: 44 }, requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    requiredCreateHandles: ['h'],
    requiredReEditHandles: ['h'],
    undoLabelKey: 'history.feature.extrude',
  },
  {
    commandId: 'hole',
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
      { key: 'x', reEditKeys: ['c0'], unit: 'mm', requiredInCreateAndReEdit: true },
      { key: 'y', reEditKeys: ['c1'], unit: 'mm', requiredInCreateAndReEdit: true },
      { key: 'angleDeg', unit: 'deg', bounds: { min: -360, max: 360 }, requiredInCreateAndReEdit: false },
      { key: 'type', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    requiredCreateHandles: ['x', 'd'],
    requiredReEditHandles: ['c0', 'dia'],
    undoLabelKey: 'history.feature.hole',
  },
  {
    commandId: 'fillet',
    historyNodeKinds: ['fillet'],
    fields: [
      { key: 'radius', reEditKeys: ['r'], unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'endRadius', reEditKeys: ['r1'], unit: 'mm', bounds: { min: 0 }, requiredInCreateAndReEdit: false },
      { key: 'rho', unit: 'ratio', bounds: { min: 0, max: 1, openUnit: true }, requiredInCreateAndReEdit: false },
      { key: 'tension', unit: 'ratio', bounds: { min: 0, max: 1, openUnit: true }, requiredInCreateAndReEdit: false },
      { key: 'shape', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'overflow', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    requiredCreateHandles: ['radius'],
    requiredReEditHandles: ['r'],
    undoLabelKey: 'history.feature.fillet',
  },
  {
    commandId: 'chamfer',
    historyNodeKinds: ['chamfer'],
    fields: [
      { key: 'distance', reEditKeys: ['d'], unit: 'mm', bounds: { min: 0, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'distance2', reEditKeys: ['d2'], unit: 'mm', bounds: { min: 0, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'angle', unit: 'deg', bounds: { min: 0, max: 90, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'profile', reEditKeys: ['chamferProfile'], unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'overflow', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    requiredCreateHandles: ['distance'],
    requiredReEditHandles: ['d'],
    undoLabelKey: 'history.feature.chamfer',
  },
  {
    commandId: 'shell',
    historyNodeKinds: ['shell', 'shell-corner', 'shell-walls'],
    fields: [
      { key: 't', unit: 'mm', bounds: { min: 0.1, positiveOnly: true }, requiredInCreateAndReEdit: true },
      { key: 'wallMode', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    requiredCreateHandles: ['t'],
    requiredReEditHandles: ['t'],
    undoLabelKey: 'history.feature.shell',
  },
  {
    commandId: 'draft',
    commandAliases: ['draft-edit', 'pivot-face'],
    historyNodeKinds: ['draft'],
    fields: [
      { key: 'deg', unit: 'deg', bounds: { min: -44, max: 44, nonzero: true }, requiredInCreateAndReEdit: true },
      { key: 'deg2', unit: 'deg', bounds: { min: -44, max: 44, nonzero: true }, requiredInCreateAndReEdit: false },
      { key: 'neutral', unit: 'mm', bounds: { min: -10000, max: 10000 }, requiredInCreateAndReEdit: false },
      { key: 'sides', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'pull', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    requiredCreateHandles: ['deg'],
    requiredReEditHandles: ['deg'],
    undoLabelKey: 'history.feature.draft',
  },
  {
    commandId: 'revolve',
    historyNodeKinds: ['revolve'],
    fields: [
      { key: 'deg', unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: true },
      { key: 'deg2', unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: false },
      { key: 'axisOffset', unit: 'mm', requiredInCreateAndReEdit: true },
      { key: 'direction', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'axis', reEditKeys: ['sketchAxis'], unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    requiredCreateHandles: ['axisOffset', 'deg'],
    requiredReEditHandles: ['axisOffset', 'deg'],
    undoLabelKey: 'history.feature.revolve',
  },
  {
    commandId: 'sweep',
    commandAliases: ['sweep-curve'],
    historyNodeKinds: ['sweep', 'sweep-curve'],
    fields: [
      { key: 'sweepTwist', reEditKeys: ['twist', 'twistDeg'], unit: 'deg', bounds: { min: -360, max: 360 }, requiredInCreateAndReEdit: false },
      { key: 'sweepScale', reEditKeys: ['scale', 'scaleFactor', 'endScale'], unit: 'ratio', bounds: { min: 0.05, max: 10, positiveOnly: true }, requiredInCreateAndReEdit: false },
      { key: 'sweepFrame', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    requiredCreateHandles: ['sweepScale'],
    requiredReEditHandles: ['sweepScale'],
    undoLabelKey: 'history.feature.sweep',
  },
  {
    commandId: 'loft',
    historyNodeKinds: ['loft'],
    fields: [
      { key: 'z0', unit: 'mm', requiredInCreateAndReEdit: false },
      { key: 'z1', unit: 'mm', requiredInCreateAndReEdit: false },
      { key: 'startMagnitude', unit: 'ratio', bounds: { min: 0, max: 5 }, requiredInCreateAndReEdit: false },
      { key: 'endMagnitude', unit: 'ratio', bounds: { min: 0, max: 5 }, requiredInCreateAndReEdit: false },
      { key: 'guide', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'guideB', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
    requiredCreateHandles: ['startMagnitude', 'endMagnitude'],
    requiredReEditHandles: ['startMagnitude', 'endMagnitude'],
    undoLabelKey: 'history.feature.loft',
  },
  {
    commandId: 'linear-pattern',
    historyNodeKinds: ['linear-pattern', 'linear-span-pattern'],
    fields: [
      { key: 'spacing', unit: 'mm', bounds: { nonzero: true }, requiredInCreateAndReEdit: true },
      { key: 'count', unit: 'count', bounds: { min: 2, max: 24, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'count2', unit: 'count', bounds: { min: 1, max: 20, integer: true }, requiredInCreateAndReEdit: false },
      { key: 'spacing2', unit: 'mm', bounds: { nonzero: true }, requiredInCreateAndReEdit: false },
      { key: 'span', unit: 'mm', bounds: { nonzero: true }, requiredInCreateAndReEdit: false },
      { key: 'axis', unit: 'enum', requiredInCreateAndReEdit: true },
      { key: 'result', unit: 'enum', requiredInCreateAndReEdit: true },
    ],
    requiredCreateHandles: ['spacing', 'count'],
    requiredReEditHandles: ['spacing', 'count'],
    undoLabelKey: 'history.feature.linearPattern',
  },
  {
    commandId: 'circular-pattern',
    historyNodeKinds: ['circular-pattern'],
    fields: [
      { key: 'count', unit: 'count', bounds: { min: 2, max: 64, integer: true }, requiredInCreateAndReEdit: true },
      { key: 'span', reEditKeys: ['step', 'spacing', 'angle'], unit: 'deg', bounds: { min: 1, max: 360 }, requiredInCreateAndReEdit: true },
      { key: 'px', reEditKeys: ['axisAt0', 'pivotX'], unit: 'mm', requiredInCreateAndReEdit: false },
      { key: 'py', reEditKeys: ['axisAt1', 'pivotY'], unit: 'mm', requiredInCreateAndReEdit: false },
      { key: 'pz', reEditKeys: ['pivotZ'], unit: 'mm', requiredInCreateAndReEdit: false },
      { key: 'axis', unit: 'enum', requiredInCreateAndReEdit: false },
      { key: 'result', unit: 'enum', requiredInCreateAndReEdit: false },
    ],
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
    commandAliases: ['offset-face-edit'],
    historyNodeKinds: ['offset-face'],
    fields: [
      { key: 'd', reEditKeys: ['distance'], unit: 'mm', bounds: { min: -10000, max: 10000 }, requiredInCreateAndReEdit: true },
    ],
    requiredCreateHandles: ['d'],
    requiredReEditHandles: ['d'],
    undoLabelKey: 'history.feature.offsetFace',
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
