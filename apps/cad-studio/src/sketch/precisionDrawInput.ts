/**
 * Precision Numeric Input While Drawing in 2D Sketch (#201):
 *
 * Pure, framework-free state machine and analytic geometry constraints for typing
 * exact dimensions and expressions while actively drawing Lines/Polygons, Rectangles,
 * Circles, and Center Arcs:
 *   - Preview segments always surface live length + angle (or width/height, diameter, radius/sweep).
 *   - Typing a number or formula (`2*width+5mm`, `40/2`, `30`) immediately locks the active dimension
 *     so inference/snap suggestions never overwrite it.
 *   - `Tab` cycles fields (`length ↔ angle`, `width ↔ height`, `radius ↔ sweep`), locking any valid buffer.
 *   - `Enter` commits exact geometry + driving dimensions (`lengths`, `radii`, `hv`, `rules`, `expressions`).
 *   - Clicking without typing leaves the segment unconstrained (free to dimension later).
 */
import type { P2, SketchShape } from '@barocss/cad-model/sketch';
import { evaluateNumericExpressionDetailed } from '../app/mathExpression';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

type SketchRule = NonNullable<Extract<SketchShape, { kind: 'polygon' }>['rules']>[number];

export type PrecisionDrawMode =
  | 'line'
  | 'rectangle'
  | 'circle'
  | 'arc-radius'
  | 'arc-sweep'
  | 'slot-length'
  | 'slot-width';
export type PrecisionFieldKey = 'length' | 'angle' | 'width' | 'height' | 'diameter' | 'radius' | 'sweep';

export interface PrecisionFieldSpec {
  readonly key: PrecisionFieldKey;
  readonly unit: 'mm' | 'deg';
  readonly positiveOnly: boolean;
}

export interface PrecisionFieldLock {
  readonly value: number;
  readonly raw: string;
  readonly expression: string | null;
}

export interface PrecisionDrawState {
  readonly mode: PrecisionDrawMode;
  readonly fields: readonly PrecisionFieldSpec[];
  readonly activeIndex: number;
  readonly buffer: string;
  readonly locks: Readonly<Partial<Record<PrecisionFieldKey, PrecisionFieldLock>>>;
  readonly error: string | null;
}

export interface PrecisionOverlayField {
  readonly key: PrecisionFieldKey;
  readonly value: number;
  readonly unit: 'mm' | 'deg';
  readonly active: boolean;
  readonly locked: boolean;
  readonly buffer: string | null;
}

export interface PrecisionDrawOverlayState {
  readonly mode: PrecisionDrawMode;
  readonly fields: readonly PrecisionOverlayField[];
  readonly hasTypingOrLock: boolean;
  readonly error: string | null;
}

const MODE_FIELDS: Readonly<Record<PrecisionDrawMode, readonly PrecisionFieldSpec[]>> = Object.freeze({
  line: Object.freeze([
    Object.freeze({ key: 'length', unit: 'mm', positiveOnly: true }),
    Object.freeze({ key: 'angle', unit: 'deg', positiveOnly: false }),
  ]),
  rectangle: Object.freeze([
    Object.freeze({ key: 'width', unit: 'mm', positiveOnly: true }),
    Object.freeze({ key: 'height', unit: 'mm', positiveOnly: true }),
  ]),
  circle: Object.freeze([
    Object.freeze({ key: 'diameter', unit: 'mm', positiveOnly: true }),
  ]),
  'arc-radius': Object.freeze([
    Object.freeze({ key: 'radius', unit: 'mm', positiveOnly: true }),
  ]),
  'arc-sweep': Object.freeze([
    Object.freeze({ key: 'sweep', unit: 'deg', positiveOnly: true }),
  ]),
  'slot-length': Object.freeze([
    Object.freeze({ key: 'length', unit: 'mm', positiveOnly: true }),
    Object.freeze({ key: 'angle', unit: 'deg', positiveOnly: false }),
  ]),
  'slot-width': Object.freeze([
    Object.freeze({ key: 'width', unit: 'mm', positiveOnly: true }),
  ]),
});

const ROUND_PRECISION = 1e6;
const round6 = (v: number): number => {
  const r = Math.round(v * ROUND_PRECISION) / ROUND_PRECISION;
  return Object.is(r, -0) ? 0 : r;
};

export function createPrecisionDrawState(mode: PrecisionDrawMode): PrecisionDrawState {
  return Object.freeze({
    mode,
    fields: MODE_FIELDS[mode],
    activeIndex: 0,
    buffer: '',
    locks: Object.freeze({}),
    error: null,
  });
}

export function hasActivePrecisionInput(state: PrecisionDrawState | null | undefined): boolean {
  if (!state) return false;
  return state.buffer.length > 0 || Object.keys(state.locks).length > 0;
}

const UNIT_SUFFIX_RE = /\s*(mm|cm|m|in|deg|°)\s*$/i;
const UNIT_SCALE_MM: Readonly<Record<string, number>> = Object.freeze({
  mm: 1,
  cm: 10,
  m: 1000,
  in: 25.4,
});
const PLAIN_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/**
 * Parses a typed numeric or formula string (e.g. `40`, `2*width+5mm`, `45deg`, `30+15`).
 * Returns evaluated finite value in the target field's unit (`mm` or `deg`) and preserves
 * the original formula string when non-literal expressions/variables are used.
 */
export function parsePrecisionExpression(
  raw: string,
  parameters: Readonly<Record<string, number>> = {},
  field: PrecisionFieldSpec,
): { readonly ok: true; readonly value: number; readonly expression: string | null } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Empty input' };

  let scale = 1;
  let exprBody = trimmed;
  const unitMatch = UNIT_SUFFIX_RE.exec(trimmed);
  if (unitMatch) {
    const unitToken = unitMatch[1].toLowerCase();
    exprBody = trimmed.slice(0, unitMatch.index).trim();
    if (field.unit === 'mm' && unitToken in UNIT_SCALE_MM) {
      scale = UNIT_SCALE_MM[unitToken];
    }
  }
  if (!exprBody) return { ok: false, error: 'Enter a number or formula.' };

  const evaluated = evaluateNumericExpressionDetailed(exprBody, parameters);
  if (!evaluated.ok) {
    return { ok: false, error: evaluated.error };
  }
  const value = round6(evaluated.value * scale);
  if (!Number.isFinite(value)) {
    return { ok: false, error: 'Value must be finite.' };
  }
  if (field.positiveOnly && value <= 1e-6) {
    return { ok: false, error: studioT(loadStudioLocale(), 'sketch.validation.dimensionPositive') };
  }
  if (field.unit === 'mm' && Math.abs(value) > 10000) {
    return { ok: false, error: studioT(loadStudioLocale(), 'sketch.reason.dimensionMaxLimit', { max: 10000 }) };
  }
  const isPlainNumber = PLAIN_NUMBER_RE.test(exprBody) && scale === 1;
  return {
    ok: true,
    value,
    expression: isPlainNumber ? null : exprBody,
  };
}

/** Whether a keystroke starts or continues precision numeric/formula entry while drawing. */
export function isPrecisionInputKey(key: string, hasBuffer: boolean): boolean {
  if (/^[0-9.]$/.test(key)) return true;
  if (key === '-' || key === '+' || key === '=' || key === '(') return true;
  // Once typing a formula, allow arithmetic operators, parens, and parameter identifier letters
  if (hasBuffer && /^[A-Za-z_*/^(),° ]$/.test(key)) return true;
  return false;
}

export interface PrecisionKeyStepResult {
  readonly state: PrecisionDrawState;
  readonly handled: boolean;
  readonly action: 'none' | 'update' | 'commit' | 'cancel';
}

function lockCurrentBuffer(
  state: PrecisionDrawState,
  parameters: Readonly<Record<string, number>>,
): { readonly state: PrecisionDrawState; readonly ok: boolean } {
  if (!state.buffer.trim()) return { state, ok: true };
  const field = state.fields[state.activeIndex];
  const parsed = parsePrecisionExpression(state.buffer, parameters, field);
  if (!parsed.ok) {
    return {
      state: { ...state, error: parsed.error },
      ok: false,
    };
  }
  const nextLocks: Partial<Record<PrecisionFieldKey, PrecisionFieldLock>> = {
    ...state.locks,
    [field.key]: Object.freeze({
      value: parsed.value,
      raw: state.buffer.trim(),
      expression: parsed.expression,
    }),
  };
  return {
    state: {
      ...state,
      buffer: '',
      locks: Object.freeze(nextLocks),
      error: null,
    },
    ok: true,
  };
}

/**
 * Pure keystroke reducer for Precision Numeric Input While Drawing (#201).
 * Handles digits/formulas, `Backspace`, `Tab` (field cycling + lock), `Enter` (commit), and `Escape` (unlock/cancel).
 */
export function applyPrecisionKey(
  state: PrecisionDrawState,
  key: string,
  code: string,
  parameters: Readonly<Record<string, number>> = {},
  shiftKey = false,
): PrecisionKeyStepResult {
  const hasAny = hasActivePrecisionInput(state);
  const field = state.fields[state.activeIndex];

  if (key === 'Escape' || code === 'Escape') {
    if (!hasAny) return { state, handled: false, action: 'none' };
    return {
      state: createPrecisionDrawState(state.mode),
      handled: true,
      action: 'cancel',
    };
  }

  if (key === 'Tab' || code === 'Tab') {
    const locked = lockCurrentBuffer(state, parameters);
    if (!locked.ok) {
      return { state: locked.state, handled: true, action: 'update' };
    }
    const len = locked.state.fields.length;
    const nextIndex = len > 1
      ? (locked.state.activeIndex + (shiftKey ? len - 1 : 1)) % len
      : 0;
    return {
      state: {
        ...locked.state,
        activeIndex: nextIndex,
        buffer: '',
        error: null,
      },
      handled: true,
      action: 'update',
    };
  }

  if (key === 'Enter' || code === 'Enter' || code === 'NumpadEnter') {
    if (!hasAny) return { state, handled: false, action: 'none' };
    const locked = lockCurrentBuffer(state, parameters);
    if (!locked.ok) {
      return { state: locked.state, handled: true, action: 'update' };
    }
    return {
      state: locked.state,
      handled: true,
      action: 'commit',
    };
  }

  if (key === 'Backspace' || code === 'Backspace') {
    if (state.buffer.length > 0) {
      const nextBuffer = state.buffer.slice(0, -1);
      const nextLocks = { ...state.locks };
      if (nextBuffer.trim()) {
        const parsed = parsePrecisionExpression(nextBuffer, parameters, field);
        if (parsed.ok) {
          nextLocks[field.key] = Object.freeze({
            value: parsed.value,
            raw: nextBuffer.trim(),
            expression: parsed.expression,
          });
        } else {
          delete nextLocks[field.key];
        }
      } else {
        delete nextLocks[field.key];
      }
      return {
        state: {
          ...state,
          buffer: nextBuffer,
          locks: Object.freeze(nextLocks),
          error: null,
        },
        handled: true,
        action: 'update',
      };
    }
    if (state.locks[field.key]) {
      const nextLocks = { ...state.locks };
      delete nextLocks[field.key];
      return {
        state: {
          ...state,
          locks: Object.freeze(nextLocks),
          error: null,
        },
        handled: true,
        action: 'update',
      };
    }
    return { state, handled: false, action: 'none' };
  }

  if (isPrecisionInputKey(key, state.buffer.length > 0)) {
    const nextBuffer = state.buffer + key;
    const parsed = parsePrecisionExpression(nextBuffer, parameters, field);
    const nextLocks = { ...state.locks };
    if (parsed.ok) {
      nextLocks[field.key] = Object.freeze({
        value: parsed.value,
        raw: nextBuffer.trim(),
        expression: parsed.expression,
      });
    }
    return {
      state: {
        ...state,
        buffer: nextBuffer,
        locks: Object.freeze(nextLocks),
        error: null,
      },
      handled: true,
      action: 'update',
    };
  }

  return { state, handled: false, action: 'none' };
}

/** Computes constrained line endpoint, length (mm), and angle (deg in [-180, 180]) from origin + pointer + locks. */
export function constrainPointByPrecisionLine(
  origin: P2,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): { readonly point: P2; readonly length: number; readonly angleDeg: number } {
  const dx = rawCursor[0] - origin[0];
  const dy = rawCursor[1] - origin[1];
  const rawLen = Math.hypot(dx, dy);
  const rawAngleDeg = rawLen > 1e-9 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

  const lengthLock = state?.mode === 'line' ? state.locks.length : undefined;
  const angleLock = state?.mode === 'line' ? state.locks.angle : undefined;

  const length = lengthLock ? lengthLock.value : rawLen;
  const angleDeg = angleLock ? angleLock.value : rawAngleDeg;
  const rad = (angleDeg * Math.PI) / 180;

  const point: P2 = lengthLock || angleLock
    ? [round6(origin[0] + length * Math.cos(rad)), round6(origin[1] + length * Math.sin(rad))]
    : rawCursor;

  return {
    point,
    length: round6(length),
    angleDeg: round6(angleDeg),
  };
}

/** Computes constrained rectangle corner `b` preserving cursor quadrant when width/height are locked. */
export function constrainRectByPrecision(
  anchor: P2,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): { readonly b: P2; readonly width: number; readonly height: number } {
  const dx = rawCursor[0] - anchor[0];
  const dy = rawCursor[1] - anchor[1];
  const sx = dx < 0 ? -1 : 1;
  const sy = dy < 0 ? -1 : 1;

  const wLock = state?.mode === 'rectangle' ? state.locks.width : undefined;
  const hLock = state?.mode === 'rectangle' ? state.locks.height : undefined;

  const width = wLock ? wLock.value : Math.abs(dx);
  const height = hLock ? hLock.value : Math.abs(dy);
  const b: P2 = wLock || hLock
    ? [round6(anchor[0] + sx * width), round6(anchor[1] + sy * height)]
    : rawCursor;

  return { b, width: round6(width), height: round6(height) };
}

/** Computes constrained circle radius (mm) and diameter (mm) from center + cursor + diameter lock. */
export function constrainCircleByPrecision(
  center: P2,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): { readonly r: number; readonly diameter: number } {
  const dLock = state?.mode === 'circle' ? state.locks.diameter : undefined;
  if (dLock) {
    return { r: round6(dLock.value / 2), diameter: round6(dLock.value) };
  }
  const r = Math.hypot(rawCursor[0] - center[0], rawCursor[1] - center[1]);
  return { r: round6(r), diameter: round6(r * 2) };
}

/** Computes constrained center-arc radius, sweep (rad), and endpoint from locks. */
export function constrainCentreArcByPrecision(
  center: P2,
  startPoint: P2 | undefined,
  currentSweepRad: number,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): { readonly radius: number; readonly startPoint: P2; readonly sweepRad: number; readonly endPoint: P2 } {
  const rLock = state?.mode === 'arc-radius' ? state.locks.radius : undefined;
  const sLock = state?.mode === 'arc-sweep' ? state.locks.sweep : undefined;

  if (!startPoint) {
    const dx = rawCursor[0] - center[0];
    const dy = rawCursor[1] - center[1];
    const rawR = Math.hypot(dx, dy);
    const angle = rawR > 1e-9 ? Math.atan2(dy, dx) : 0;
    const radius = rLock ? rLock.value : rawR;
    const a: P2 = rLock
      ? [round6(center[0] + radius * Math.cos(angle)), round6(center[1] + radius * Math.sin(angle))]
      : rawCursor;
    return { radius: round6(radius), startPoint: a, sweepRad: 0, endPoint: a };
  }

  const radius = Math.hypot(startPoint[0] - center[0], startPoint[1] - center[1]);
  const a0 = Math.atan2(startPoint[1] - center[1], startPoint[0] - center[0]);
  const sign = currentSweepRad < 0 ? -1 : 1;
  const clampedDeg = sLock ? Math.min(359.9, Math.max(0.1, sLock.value)) : null;
  const sweepRad = clampedDeg !== null ? sign * ((clampedDeg * Math.PI) / 180) : currentSweepRad;
  const endAngle = a0 + sweepRad;
  const endPoint: P2 = [
    round6(center[0] + radius * Math.cos(endAngle)),
    round6(center[1] + radius * Math.sin(endAngle)),
  ];
  return {
    radius: round6(radius),
    startPoint,
    sweepRad,
    endPoint,
  };
}

/**
 * Builds the committed open-arc polygon shape for a Center Arc (`carc`) when center + start point
 * are set and the sweep angle is committed via `Enter` (typed buffer or locked badge, #1520).
 */
export function buildCentreArcCommitFromPrecision(
  center: P2,
  startPoint: P2,
  currentSweepRad: number,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): Extract<SketchShape, { kind: 'polygon' }> | null {
  const constrained = constrainCentreArcByPrecision(center, startPoint, currentSweepRad || 1, rawCursor, state);
  const sw = Math.abs(constrained.sweepRad);
  if (!(sw > 1e-3 && sw < 2 * Math.PI - 1e-3)) return null;
  const bulge = Math.tan(constrained.sweepRad / 4);
  const storedBulge = sw === Math.PI / 2 ? bulge : Math.round(bulge * 1e9) / 1e9;
  return {
    kind: 'polygon',
    points: [startPoint, constrained.endPoint],
    bulges: [storedBulge, 0],
    closed: false,
    radii: { 0: constrained.radius },
    dimHints: { arcTool: 'carc' },
  };
}

function normalizeCardinalAngle(deg: number): 'h' | 'v' | null {
  const mod = ((deg % 180) + 180) % 180;
  if (mod < 1e-4 || Math.abs(mod - 180) < 1e-4) return 'h';
  if (Math.abs(mod - 90) < 1e-4) return 'v';
  return null;
}

/**
 * Commits a line segment into an open/closing polygon.
 * - When `length` and/or `angle` were locked by precision typing, attaches exact driving
 *   constraints (`lengths`, `hv`, `rules`, `expressions`) so the solver fixes the segment.
 * - When neither was typed/locked, leaves the segment unconstrained so it stays free!
 */
export function applyPrecisionCommitToLinePolygon(
  openPoly: Extract<SketchShape, { kind: 'polygon' }> | null,
  startPoint: P2,
  nextPoint: P2,
  state: PrecisionDrawState | null | undefined,
): Extract<SketchShape, { kind: 'polygon' }> {
  const pts: P2[] = openPoly ? [...openPoly.points] : [startPoint];
  const bulges: number[] = openPoly?.bulges ? [...openPoly.bulges] : pts.map(() => 0);
  const segIndex = pts.length - 1;
  const closing = pts.length >= 2
    && Math.hypot(pts[0][0] - nextPoint[0], pts[0][1] - nextPoint[1]) < 1e-4;

  const nextPts: P2[] = closing ? pts : [...pts, nextPoint];
  const nextBulges: number[] = closing ? bulges : [...bulges, 0];

  const lengthLock = state?.mode === 'line' ? state.locks.length : undefined;
  const angleLock = state?.mode === 'line' ? state.locks.angle : undefined;

  let lengths = openPoly?.lengths ? { ...openPoly.lengths } : undefined;
  let expressions = openPoly?.expressions ? { ...openPoly.expressions } : undefined;
  let hv = openPoly?.hv ? { h: [...openPoly.hv.h], v: [...openPoly.hv.v] } : undefined;
  let rules: SketchRule[] | undefined = openPoly?.rules ? [...openPoly.rules] : undefined;

  if (lengthLock) {
    lengths = { ...(lengths ?? {}), [segIndex]: lengthLock.value };
    if (lengthLock.expression) {
      expressions = { ...(expressions ?? {}), [`len${segIndex}`]: lengthLock.expression };
    }
  }

  if (angleLock) {
    const cardinal = normalizeCardinalAngle(angleLock.value);
    if (cardinal === 'h') {
      hv = hv ?? { h: [], v: [] };
      if (!hv.h.includes(segIndex)) hv.h.push(segIndex);
    } else if (cardinal === 'v') {
      hv = hv ?? { h: [], v: [] };
      if (!hv.v.includes(segIndex)) hv.v.push(segIndex);
    } else {
      rules = rules ?? [];
      // Relative angle against previous straight segment when available
      if (segIndex > 0 && !(nextBulges[segIndex - 1])) {
        const p0 = nextPts[segIndex - 1];
        const p1 = nextPts[segIndex];
        const p2 = closing ? nextPts[0] : nextPoint;
        const vPrev: P2 = [p0[0] - p1[0], p0[1] - p1[1]];
        const vCurr: P2 = [p2[0] - p1[0], p2[1] - p1[1]];
        const mPrev = Math.hypot(vPrev[0], vPrev[1]);
        const mCurr = Math.hypot(vCurr[0], vCurr[1]);
        if (mPrev > 1e-6 && mCurr > 1e-6) {
          const cos = Math.max(-1, Math.min(1, (vPrev[0] * vCurr[0] + vPrev[1] * vCurr[1]) / (mPrev * mCurr)));
          const included = round6((Math.acos(cos) * 180) / Math.PI);
          if (included > 1e-3 && included < 179.999) {
            rules.push({ kind: 'angle', a: segIndex - 1, b: segIndex, value: included });
          }
        }
      }
      // If both length & oblique angle are locked, also lock dx/dy so even segment 0 is fully fixed in the solver
      if (lengthLock && !closing) {
        const dx = round6(nextPoint[0] - nextPts[segIndex][0]);
        const dy = round6(nextPoint[1] - nextPts[segIndex][1]);
        if (Math.abs(dx) > 1e-6) rules.push({ kind: 'dx', a: segIndex, b: segIndex + 1, value: dx });
        if (Math.abs(dy) > 1e-6) rules.push({ kind: 'dy', a: segIndex, b: segIndex + 1, value: dy });
      }
    }
  }

  return {
    ...(openPoly ?? { kind: 'polygon', points: nextPts, closed: false }),
    kind: 'polygon',
    points: nextPts,
    closed: closing && (nextPts.length >= 3 || nextBulges.some(Boolean)),
    bulges: nextBulges,
    pending: false,
    ...(lengths ? { lengths } : {}),
    ...(expressions ? { expressions } : {}),
    ...(hv ? { hv } : {}),
    ...(rules ? { rules } : {}),
  };
}

/** Commits a rectangle with exact precision width/height and optional expressions. */
export function applyPrecisionCommitToRectangle(
  rect: Extract<SketchShape, { kind: 'rectangle' }>,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): Extract<SketchShape, { kind: 'rectangle' }> {
  const constrained = constrainRectByPrecision(rect.a, rawCursor, state);
  const wLock = state?.mode === 'rectangle' ? state.locks.width : undefined;
  const hLock = state?.mode === 'rectangle' ? state.locks.height : undefined;
  const nextExprs: Record<string, string> = { ...(rect.expressions ?? {}) };
  if (wLock?.expression) nextExprs.width = wLock.expression;
  if (hLock?.expression) nextExprs.height = hLock.expression;
  return {
    ...rect,
    b: constrained.b,
    ...(Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : {}),
  };
}

/**
 * Preserves live non-zero width/height from `baseRect.b` when `fallbackCursor` collapses onto `baseRect.a`
 * so pressing `Enter` after typing one dimension commits `W × liveH` (or `liveW × H`) cleanly (#1710).
 */
export function resolvePrecisionRectFallbackCursor(
  baseRect: Extract<SketchShape, { kind: 'rectangle' }>,
  fallbackCursor: P2,
): P2 {
  const dx = fallbackCursor[0] - baseRect.a[0];
  const dy = fallbackCursor[1] - baseRect.a[1];
  const liveDx = baseRect.b[0] - baseRect.a[0];
  const liveDy = baseRect.b[1] - baseRect.a[1];
  return [
    Math.abs(dx) < 1e-4 && Math.abs(liveDx) >= 1e-4 ? baseRect.b[0] : fallbackCursor[0],
    Math.abs(dy) < 1e-4 && Math.abs(liveDy) >= 1e-4 ? baseRect.b[1] : fallbackCursor[1],
  ];
}

/** Commits a circle with exact precision diameter (r = diameter / 2) and optional expression. */
export function applyPrecisionCommitToCircle(
  circle: Extract<SketchShape, { kind: 'circle' }>,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): Extract<SketchShape, { kind: 'circle' }> {
  const constrained = constrainCircleByPrecision(circle.c, rawCursor, state);
  const dLock = state?.mode === 'circle' ? state.locks.diameter : undefined;
  const nextExprs: Record<string, string> = { ...(circle.expressions ?? {}) };
  if (dLock?.expression) nextExprs.diameter = dLock.expression;
  return {
    ...circle,
    r: constrained.r,
    ...(Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : {}),
  };
}

/** Computes constrained slot centerline endpoint `b`, length (mm), and angle (deg) from anchor + cursor + locks (#1170). */
export function constrainSlotLengthByPrecision(
  a: P2,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): { readonly b: P2; readonly length: number; readonly angleDeg: number } {
  const dx = rawCursor[0] - a[0];
  const dy = rawCursor[1] - a[1];
  const rawLen = Math.hypot(dx, dy);
  const rawAngleDeg = rawLen > 1e-9 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

  const lengthLock = state?.mode === 'slot-length' ? state.locks.length : undefined;
  const angleLock = state?.mode === 'slot-length' ? state.locks.angle : undefined;

  const length = lengthLock ? lengthLock.value : rawLen;
  const angleDeg = angleLock ? angleLock.value : rawAngleDeg;
  const rad = (angleDeg * Math.PI) / 180;

  const b: P2 = lengthLock || angleLock
    ? [round6(a[0] + length * Math.cos(rad)), round6(a[1] + length * Math.sin(rad))]
    : rawCursor;

  return { b, length: round6(length), angleDeg: round6(angleDeg) };
}

/** Computes constrained slot radius (`width / 2`) and full width (mm) from centerline + cursor + width lock (#1170). */
export function constrainSlotWidthByPrecision(
  a: P2,
  b: P2,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): { readonly r: number; readonly width: number } {
  const wLock = state?.mode === 'slot-width' ? state.locks.width : undefined;
  if (wLock) {
    if (!Number.isFinite(wLock.value) || wLock.value <= 0) {
      return { r: 0, width: 0 };
    }
    return { r: round6(wLock.value / 2), width: round6(wLock.value) };
  }
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const perp = len > 1e-9
    ? Math.abs((rawCursor[0] - a[0]) * dy - (rawCursor[1] - a[1]) * dx) / len
    : Math.hypot(rawCursor[0] - a[0], rawCursor[1] - a[1]);
  const r = Number.isFinite(perp) && perp > 1e-6 ? perp : 0;
  return { r: round6(r), width: round6(r * 2) };
}

/** Commits a slot stage (`1` = centerline length/angle, `2` = full width) with optional expressions (#1170, #627). */
export function applyPrecisionCommitToSlot(
  slot: Extract<SketchShape, { kind: 'slot' }>,
  stage: 1 | 2,
  rawCursor: P2,
  state: PrecisionDrawState | null | undefined,
): Extract<SketchShape, { kind: 'slot' }> {
  const nextExprs: { length?: string; width?: string } = { ...(slot.expressions ?? {}) };
  if (stage === 1) {
    const constrained = constrainSlotLengthByPrecision(slot.a, rawCursor, state);
    const lLock = state?.mode === 'slot-length' ? state.locks.length : undefined;
    if (lLock?.expression) nextExprs.length = lLock.expression;
    const defaultR = Math.max(1, Math.min(20, round6(constrained.length * 0.25)));
    return {
      ...slot,
      b: constrained.b,
      r: slot.r > 1e-6 ? slot.r : defaultR,
      ...(Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : {}),
    };
  }
  const constrained = constrainSlotWidthByPrecision(slot.a, slot.b, rawCursor, state);
  if (!Number.isFinite(constrained.r) || constrained.r <= 1e-6) {
    return slot;
  }
  const wLock = state?.mode === 'slot-width' ? state.locks.width : undefined;
  if (wLock?.expression) nextExprs.width = wLock.expression;
  return {
    ...slot,
    r: constrained.r,
    ...(Object.keys(nextExprs).length > 0 ? { expressions: nextExprs } : {}),
  };
}

/** Builds a serializable overlay snapshot for `sketchOverlay.tsx` live labels and active/locked pills. */
export function buildPrecisionOverlayState(
  state: PrecisionDrawState | null | undefined,
  liveValues: Readonly<Partial<Record<PrecisionFieldKey, number>>>,
): PrecisionDrawOverlayState | null {
  if (!state) return null;
  const fields: PrecisionOverlayField[] = state.fields.map((spec, idx) => {
    const lock = state.locks[spec.key];
    const active = idx === state.activeIndex;
    return Object.freeze({
      key: spec.key,
      value: round6(lock ? lock.value : (liveValues[spec.key] ?? 0)),
      unit: spec.unit,
      active,
      locked: Boolean(lock),
      buffer: active && state.buffer.length > 0 ? state.buffer : null,
    });
  });
  return Object.freeze({
    mode: state.mode,
    fields: Object.freeze(fields),
    hasTypingOrLock: hasActivePrecisionInput(state),
    error: state.error,
  });
}

/**
 * Locks any pending typed buffer into `locks` before committing on pointer click/release.
 * Returns `null` when no active precision input exists or the typed buffer is not a valid finite value.
 */
export function lockPrecisionDraftForCommit(
  state: PrecisionDrawState | null | undefined,
  parameters: Readonly<Record<string, number>> = {},
): PrecisionDrawState | null {
  if (!state || !hasActivePrecisionInput(state)) return null;
  const locked = lockCurrentBuffer(state, parameters);
  if (!locked.ok) return null;
  return Object.keys(locked.state.locks).length > 0 ? locked.state : null;
}

export type PrecisionClickCommitResult =
  | { readonly kind: 'line'; readonly shape: Extract<SketchShape, { kind: 'polygon' }>; readonly cursor: P2 }
  | { readonly kind: 'rectangle'; readonly shape: Extract<SketchShape, { kind: 'rectangle' }>; readonly cursor: P2 }
  | { readonly kind: 'circle'; readonly shape: Extract<SketchShape, { kind: 'circle' }> }
  | { readonly kind: 'arc-radius'; readonly startPoint: P2; readonly radius: number }
  | { readonly kind: 'arc-sweep'; readonly endPoint: P2; readonly sweepRad: number; readonly radius: number; readonly bulge: number }
  | { readonly kind: 'slot-length'; readonly shape: Extract<SketchShape, { kind: 'slot' }>; readonly cursor: P2 }
  | { readonly kind: 'slot-width'; readonly shape: Extract<SketchShape, { kind: 'slot' }> };

export interface PrecisionClickCommitInput {
  readonly mode: PrecisionDrawMode;
  readonly state: PrecisionDrawState | null | undefined;
  readonly rawCursor: P2;
  readonly shape: SketchShape | null;
  readonly parameters?: Readonly<Record<string, number>>;
  readonly centreArc?: { readonly c: P2; readonly a?: P2; readonly sweep: number } | null;
}

/**
 * Resolves a left-click or drag-release commit when the user typed precision dimensions
 * (`50`, `80 Tab 40`, `2*w+5mm`) while drawing. Returns `null` when no precision input is active.
 */
export function resolvePrecisionClickCommit(input: PrecisionClickCommitInput): PrecisionClickCommitResult | null {
  const { mode, state, rawCursor, shape, parameters = {}, centreArc } = input;
  if (!state || state.mode !== mode) return null;
  const committed = lockPrecisionDraftForCommit(state, parameters);
  if (!committed) return null;

  if (mode === 'line' && shape?.kind === 'polygon' && !shape.closed && shape.points.length >= 1) {
    const origin = shape.points[shape.points.length - 1];
    const constrained = constrainPointByPrecisionLine(origin, rawCursor, committed);
    const nextPoly = applyPrecisionCommitToLinePolygon(shape, origin, constrained.point, committed);
    return { kind: 'line', shape: nextPoly, cursor: constrained.point };
  }

  if (mode === 'rectangle' && shape?.kind === 'rectangle') {
    const nextRect = applyPrecisionCommitToRectangle(shape, rawCursor, committed);
    return { kind: 'rectangle', shape: nextRect, cursor: nextRect.b };
  }

  if (mode === 'circle' && shape?.kind === 'circle') {
    const nextCircle = applyPrecisionCommitToCircle(shape, rawCursor, committed);
    return { kind: 'circle', shape: nextCircle };
  }

  if (mode === 'arc-radius' && centreArc && !centreArc.a) {
    const constrained = constrainCentreArcByPrecision(centreArc.c, undefined, 0, rawCursor, committed);
    return { kind: 'arc-radius', startPoint: constrained.startPoint, radius: constrained.radius };
  }

  if (mode === 'arc-sweep' && centreArc?.a) {
    const constrained = constrainCentreArcByPrecision(centreArc.c, centreArc.a, centreArc.sweep || 1, rawCursor, committed);
    const sw = Math.abs(constrained.sweepRad);
    if (!(sw > 1e-3 && sw < 2 * Math.PI - 1e-3)) return null;
    const rawBulge = Math.tan(constrained.sweepRad / 4);
    const bulge = sw === Math.PI / 2 ? rawBulge : Math.round(rawBulge * 1e9) / 1e9;
    return {
      kind: 'arc-sweep',
      endPoint: constrained.endPoint,
      sweepRad: constrained.sweepRad,
      radius: constrained.radius,
      bulge,
    };
  }

  if (mode === 'slot-length' && shape?.kind === 'slot') {
    const nextSlot = applyPrecisionCommitToSlot(shape, 1, rawCursor, committed);
    return { kind: 'slot-length', shape: nextSlot, cursor: nextSlot.b };
  }

  if (mode === 'slot-width' && shape?.kind === 'slot') {
    const nextSlot = applyPrecisionCommitToSlot(shape, 2, rawCursor, committed);
    return { kind: 'slot-width', shape: nextSlot };
  }

  return null;
}
