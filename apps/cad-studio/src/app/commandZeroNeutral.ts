import { DRAFT_EDIT, OFFSET_FACE_EDIT, PIVOT_FACE, type Ctx, type Values } from '@barocss/cad-model/app';
import { fmt } from '@barocss/cad-model/doc';
import type { Active } from './commandState';

const ZERO_EPS = 1e-9;
const CYL_RADIUS_MATCH_EPS = 1e-6;

function parseFiniteNonEmpty(raw: unknown): number | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function isNearZero(raw: unknown): boolean {
  const num = parseFiniteNonEmpty(raw);
  return num !== null && Math.abs(num) <= ZERO_EPS;
}

function selectedSingleCylinderRadius(ctx: Ctx | undefined): number | null {
  if (!ctx || ctx.selection.faces.length !== 1) return null;
  const pick = ctx.selection.faces[0];
  if (!pick) return null;
  const face = ctx.bodies[pick.body]?.mesh.faces[pick.face];
  const cyl = face?.exact?.kind === 'cylinder' ? face.exact : null;
  return cyl && Number.isFinite(cyl.r) && cyl.r > 0 ? cyl.r : null;
}

/**
 * Single Source of Truth for whether a specific numeric parameter of a CAD Studio command
 * is currently at its neutral identity / zero-movement state (`0 mm`, `0°`, or unchanged cylinder radius).
 *
 * A zero/identity delta means "nothing moved yet" — never a validation failure or kernel error.
 */
export function isZeroDeltaNeutralField(
  cmdId: string,
  key: string,
  values: Values,
  ctx?: Ctx,
  fillet?: Active['fillet'],
): boolean {
  switch (cmdId) {
    case 'offset-face':
    case OFFSET_FACE_EDIT:
      return values.offsetMode !== 'to-plane' && key === 'd' && isNearZero(values.d);

    case 'transform-face': {
      const mode = String(values.mode ?? 'translate');
      if (mode === 'normal-offset') {
        return key === 'distance' && isNearZero(values.distance);
      }
      if (mode === 'rotate') {
        return key === 'angle' && isNearZero(values.angle);
      }
      if (mode === 'resize-cylinder') {
        if (key !== 'radius') return false;
        const r = parseFiniteNonEmpty(values.radius);
        if (r === null || r < 0) return false;
        if (Math.abs(r) <= ZERO_EPS) return true;
        const cylR = selectedSingleCylinderRadius(ctx);
        return cylR !== null && Math.abs(r - cylR) <= CYL_RADIUS_MATCH_EPS;
      }
      return (
        (key === 'dx' || key === 'dy' || key === 'dz') &&
        isNearZero(values.dx ?? 0) &&
        isNearZero(values.dy ?? 0) &&
        isNearZero(values.dz ?? 0)
      );
    }

    case 'direct-move-edge': {
      const mode = String(values.mode ?? 'translate');
      if (mode === 'slide') {
        return key === 'distance' && isNearZero(values.distance);
      }
      if (mode === 'tilt') {
        return key === 'angle' && isNearZero(values.angle);
      }
      return (
        (key === 'dx' || key === 'dy' || key === 'dz') &&
        isNearZero(values.dx ?? 0) &&
        isNearZero(values.dy ?? 0) &&
        isNearZero(values.dz ?? 0)
      );
    }

    case 'extrude': {
      if (values.depth === 'to-face') return false;
      if (values.op === 'cut' && values.depth === 'through') return false;
      if (key === 'h') return isNearZero(values.h);
      if (key === 'h2' && values.op !== 'cut' && values.direction === 'two-sided') {
        return isNearZero(values.h2);
      }
      return false;
    }

    case 'thin-extrude':
      return values.extent !== 'to-object' && key === 'h' && isNearZero(values.h);

    case 'surface-extrude':
      if (key === 'distance') return isNearZero(values.distance);
      if (key === 'distance2' && values.direction === 'two') return isNearZero(values.distance2);
      return false;

    case 'revolve':
      if (key === 'deg') return isNearZero(values.deg);
      if (key === 'deg2' && values.direction === 'two-sided') return isNearZero(values.deg2);
      return false;

    case 'surface-revolve':
      if (key === 'angle') return isNearZero(values.angle);
      if (key === 'angle2' && values.direction === 'two') return isNearZero(values.angle2);
      return false;

    case 'fillet': {
      if (key !== 'radius') return false;
      if (fillet?.radiusMode === 'varying') {
        const endR = parseFiniteNonEmpty(values.endRadius ?? 0);
        return isNearZero(values.radius) && endR !== null && Math.abs(endR) <= ZERO_EPS;
      }
      return isNearZero(values.radius);
    }

    case 'face-fillet':
      return key === 'r' && isNearZero(values.r);

    case 'chamfer':
      if (key === 'distance') return isNearZero(values.distance);
      if (key === 'distance2' && values.profile === 'two-distance') return isNearZero(values.distance2);
      return false;

    case 'draft':
    case DRAFT_EDIT:
    case PIVOT_FACE:
      if (key === 'deg') return isNearZero(values.deg);
      if (key === 'deg2' && (values.sides ?? 'one') !== 'one') return isNearZero(values.deg2);
      return false;

    case 'shell':
      return values.wallMode !== 'per-face' && key === 't' && isNearZero(values.t);

    case 'thicken':
      return key === 't' && isNearZero(values.t);

    case 'extend-surface':
      return key === 'distance' && isNearZero(values.distance);

    case 'ruled-surface':
      return key === 'length' && isNearZero(values.length);

    case 'sheet-flange':
      return (key === 'length' && isNearZero(values.length)) || (key === 'angle' && isNearZero(values.angle));

    case 'surface-emboss':
      return values.mode !== 'split-face' && key === 'depth' && isNearZero(values.depth);

    case 'text-relief':
    case 'profile-relief':
      return key === 'depth' && isNearZero(values.depth);

    case 'face-dome':
      return key === 'height' && isNearZero(values.height);

    default:
      return false;
  }
}

const PRIMARY_DELTA_KEYS_BY_CMD: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'offset-face': ['d'],
  [OFFSET_FACE_EDIT]: ['d'],
  'transform-face': ['distance', 'angle', 'radius', 'dx'],
  'direct-move-edge': ['distance', 'angle', 'dx'],
  extrude: ['h', 'h2'],
  'thin-extrude': ['h'],
  'surface-extrude': ['distance', 'distance2'],
  revolve: ['deg', 'deg2'],
  'surface-revolve': ['angle', 'angle2'],
  fillet: ['radius'],
  'face-fillet': ['r'],
  chamfer: ['distance', 'distance2'],
  draft: ['deg', 'deg2'],
  [DRAFT_EDIT]: ['deg', 'deg2'],
  [PIVOT_FACE]: ['deg'],
  shell: ['t'],
  thicken: ['t'],
  'extend-surface': ['distance'],
  'ruled-surface': ['length'],
  'sheet-flange': ['length', 'angle'],
  'surface-emboss': ['depth'],
  'text-relief': ['depth'],
  'profile-relief': ['depth'],
  'face-dome': ['height'],
});

/**
 * Returns `true` when the running command's driving delta/offset/blend parameter is at its
 * neutral zero-movement state (`0 mm`, `0°`, or unchanged cylinder radius), so preview and HUD
 * hold a clean `unchanged` (`preview: 'input'`) state instead of invoking kernel refusal.
 */
export function isZeroDeltaCommandNeutral(
  active: Pick<Active, 'cmd' | 'values' | 'ctx' | 'fillet'>,
): boolean {
  const keys = PRIMARY_DELTA_KEYS_BY_CMD[active.cmd.id];
  if (!keys) return false;
  return keys.some(key => isZeroDeltaNeutralField(active.cmd.id, key, active.values, active.ctx, active.fillet));
}

const ANGLE_ONLY_ZERO_DELTA_CMDS = new Set<string>([
  'revolve',
  'surface-revolve',
  'draft',
  DRAFT_EDIT,
  PIVOT_FACE,
]);

const MIXED_DISTANCE_ANGLE_ZERO_DELTA_CMDS = new Set<string>([
  'transform-face',
  'direct-move-edge',
  'sheet-flange',
]);

/**
 * Selects the localized zero-delta apply-blocked i18n key appropriate to the command's parameter kind
 * so distance-only commands (e.g. `thicken`, `offset-face`, `extrude`) never mention an angle field (#1984).
 */
export function zeroDeltaBlockedMessageKey(
  active: Pick<Active, 'cmd'>,
): 'hud.applyBlockedZeroDistance' | 'hud.applyBlockedZeroAngle' | 'hud.applyBlockedZeroDelta' {
  if (ANGLE_ONLY_ZERO_DELTA_CMDS.has(active.cmd.id)) return 'hud.applyBlockedZeroAngle';
  if (MIXED_DISTANCE_ANGLE_ZERO_DELTA_CMDS.has(active.cmd.id)) return 'hud.applyBlockedZeroDelta';
  return 'hud.applyBlockedZeroDistance';
}

export interface HudStepItem {
  readonly label: string;
  readonly text: string;
  readonly done: boolean;
}

const REDUNDANT_ECHO_STEP_BY_CMD: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  'face-dome': new Set(['Dome']),
  'face-knurl': new Set(['Knurl']),
  'crush-rib': new Set(['Crush ribs']),
});

/**
 * Strips verbose parenthetical prose (`(material added)`, `(material taken off)`, `(planar face)`,
 * `· Outward +Y`, `: the round tangent to both...`, etc.) and drops redundant value-echoing step rows
 * so the HUD header steps stay concise, localized, and 100% single-line height-stable during drags.
 */
export function compactHudSteps(
  cmdId: string,
  steps: readonly HudStepItem[],
  values: Values,
): HudStepItem[] {
  const dropLabels = REDUNDANT_ECHO_STEP_BY_CMD[cmdId];
  const out: HudStepItem[] = [];

  const swappedRailRevolve = cmdId === 'rail-revolve' && values.order === 'ba';
  const railProfileText = swappedRailRevolve ? steps.find(s => s.label === 'Profile')?.text : undefined;
  const railGuideText = swappedRailRevolve ? steps.find(s => s.label === 'Rail')?.text : undefined;

  for (const step of steps) {
    if (dropLabels?.has(step.label)) continue;
    if (cmdId === 'face-thread' && step.label === 'Thread' && step.done) continue;
    if (cmdId === 'loft' && step.label === 'Guide' && step.text === 'None. Use the existing section heights.') {
      continue;
    }

    let text = step.text;
    if (swappedRailRevolve && railProfileText && railGuideText) {
      if (step.label === 'Profile') text = railGuideText;
      else if (step.label === 'Rail') text = railProfileText;
    }

    if ((cmdId === 'offset-face' || cmdId === OFFSET_FACE_EDIT) && step.label === 'Face') {
      text = text
        .replace(/^(?:Top|Bottom)\s+end\s*·\s*/i, '')
        .replace(/\s*·\s*Outward\s+(?:[+−-][XYZ]|\[[^\]]+\])$/i, '')
        .trim();
    } else if ((cmdId === 'offset-face' || cmdId === OFFSET_FACE_EDIT) && step.label === 'Move') {
      const d = parseFiniteNonEmpty(values.d) ?? 0;
      const absText = fmt(Math.abs(d));
      text = Math.abs(d) <= ZERO_EPS ? '0 mm' : d > 0 ? `+${absText} mm` : `−${absText} mm`;
    } else if (cmdId === 'face-dome' && step.label === 'Face') {
      text = text.replace(/\s*\(planar face\)\s*$/i, '').trim();
    } else if (cmdId === 'face-fillet' && step.label === 'Faces' && step.done) {
      text = text.replace(/:\s*the round tangent to both.*$/i, '').trim();
    } else if (cmdId === 'full-round' && step.label === 'Faces' && step.done) {
      text = text.replace(/,\s*each rounded across its width\.?$/i, '').trim();
    } else if (cmdId === 'revolve' && step.label === 'Axis') {
      text = text.replace(/\s*—\s*or click a straight edge in the sketch plane\.?$/i, '').trim();
    } else if (cmdId === 'loft') {
      text = text
        .replace(/\s*\((?:station|picked|height) order\)/gi, '')
        .replace(/\s*\(copied\)/gi, '')
        .replace(/\.\s*Copied world-mm values;.*$/i, '')
        .trim();
    } else if (cmdId === 'hole' && step.label === 'Total depth') {
      text = text.replace(/\s+including the\s+[\d.]+°\s+point$/i, '').trim();
    }

    out.push(text === step.text ? step : { ...step, text });
  }

  return out;
}
