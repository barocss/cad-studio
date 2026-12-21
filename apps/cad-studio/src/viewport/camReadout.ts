import type { CamPackage, Move, SetupProgram } from '@barocss/cad-model/mfg';
import type { CamDisplay } from './camDisplay';

export type CamReadoutMoveKind = 'rapid' | 'cut' | 'arc' | 'plunge' | 'retract' | 'dwell' | 'unknown';
export type CamModalPlane = 'G17' | 'G18' | 'G19';
export type CamDistanceMode = 'G90' | 'G91';

export interface CamReadoutPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CamRotaryPose {
  readonly a: number | null;
  readonly b: number | null;
  readonly c: number | null;
  readonly i: number | null;
  readonly j: number | null;
  readonly k: number | null;
}

export interface CamDistanceToGo {
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly total: number;
}

export interface CamModalState {
  readonly motionMode: string | null;
  readonly plane: CamModalPlane | null;
  readonly distanceMode: CamDistanceMode | null;
  readonly wcs: string | null;
  readonly lengthComp: string | null;
  readonly diameterComp: string | null;
}

export interface CamMachineToolState {
  readonly feedRate: number | null;
  readonly spindleRpm: number | null;
  readonly toolNumber: string | number | null;
  readonly lengthOffsetNumber: string | number | null;
  readonly diameterOffsetNumber: string | number | null;
}

export interface CamPlaybackReadout {
  /** 0-based active move index within the current setup program. */
  readonly moveIndex: number;
  /** 1-based block/move number for operator display. */
  readonly moveNumber: number;
  readonly totalMoves: number;
  readonly moveKind: CamReadoutMoveKind;
  /** Optional explicit G-code line or block label if declared on the move/program. */
  readonly blockLabel: string | null;
  /** Optional pass feature name when the active move lies inside a declared Pass range. */
  readonly passFeature: string | null;
  readonly position: CamReadoutPosition;
  /** 5-axis rotary angles (A/B/C deg) or tool-axis vector (I/J/K); null for 3-axis programs. */
  readonly rotaryPose: CamRotaryPose | null;
  readonly dtg: CamDistanceToGo;
  readonly modal: CamModalState;
  readonly machine: CamMachineToolState;
}

type UnknownRecord = Record<string, unknown>;

const cleanZero = (n: number): number => (Object.is(n, -0) || Math.abs(n) < 1e-12 ? 0 : n);

function asRecord(v: unknown): UnknownRecord | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as UnknownRecord) : null;
}

function asFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? cleanZero(v) : null;
}

function asNonEmptyString(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asCodeValue(v: unknown): string | number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return cleanZero(v);
  return asNonEmptyString(v);
}

function normalizeMotionWord(raw: string | null): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (/^G0?0$/.test(upper)) return 'G0';
  if (/^G0?1$/.test(upper)) return 'G1';
  if (/^G0?2$/.test(upper)) return 'G2';
  if (/^G0?3$/.test(upper)) return 'G3';
  if (/^G0?4$/.test(upper)) return 'G4';
  if (/^G\d+(?:\.\d+)?$/.test(upper)) return upper;
  return null;
}

function normalizePlane(raw: unknown): CamModalPlane | null {
  const s = asNonEmptyString(raw)?.toUpperCase();
  if (s === 'G17' || s === 'G18' || s === 'G19') return s;
  return null;
}

function normalizeDistanceMode(raw: unknown): CamDistanceMode | null {
  const s = asNonEmptyString(raw)?.toUpperCase();
  if (s === 'G90' || s === 'G91') return s;
  return null;
}

function normalizeWcs(raw: unknown): string | null {
  const s = asNonEmptyString(raw)?.toUpperCase();
  if (!s) return null;
  if (/^G5[4-9](?:\.\d+)?(?:\s+P\d+)?$/.test(s)) return s;
  return s;
}

function normalizeLengthComp(raw: unknown): string | null {
  const s = asNonEmptyString(raw)?.toUpperCase();
  if (!s) return null;
  if (/^G(?:43(?:\.\d+)?|44|49)$/.test(s)) return s;
  return s;
}

function normalizeDiameterComp(raw: unknown): string | null {
  const s = asNonEmptyString(raw)?.toUpperCase();
  if (!s) return null;
  if (/^G4[012]$/.test(s)) return s;
  return s;
}

function normalizeMoveKind(rawKind: unknown): CamReadoutMoveKind {
  const s = typeof rawKind === 'string' ? rawKind.trim().toLowerCase() : '';
  if (s === 'rapid' || s === 'g0' || s === 'g00') return 'rapid';
  if (s === 'feed' || s === 'cut' || s === 'ramp' || s === 'linear' || s === 'g1' || s === 'g01') return 'cut';
  if (s === 'arc' || s === 'cw' || s === 'ccw' || s === 'arc-cw' || s === 'arc-ccw' || s === 'g2' || s === 'g3') return 'arc';
  if (s === 'plunge') return 'plunge';
  if (s === 'retract') return 'retract';
  if (s === 'dwell' || s === 'g4' || s === 'g04') return 'dwell';
  return 'unknown';
}

function deriveMotionModeFromMoveKind(rawKind: unknown): string | null {
  const s = typeof rawKind === 'string' ? rawKind.trim().toLowerCase() : '';
  if (s === 'rapid' || s === 'g0' || s === 'g00') return 'G0';
  if (s === 'feed' || s === 'cut' || s === 'plunge' || s === 'ramp' || s === 'retract' || s === 'linear' || s === 'g1' || s === 'g01') return 'G1';
  if (s === 'arc-cw' || s === 'cw' || s === 'g2' || s === 'g02') return 'G2';
  if (s === 'arc-ccw' || s === 'ccw' || s === 'g3' || s === 'g03') return 'G3';
  if (s === 'dwell' || s === 'g4' || s === 'g04') return 'G4';
  return null;
}

interface ParsedGcodeWords {
  motionMode?: string;
  plane?: CamModalPlane;
  distanceMode?: CamDistanceMode;
  wcs?: string;
  lengthComp?: string;
  diameterComp?: string;
  feedRate?: number;
  spindleRpm?: number;
  toolNumber?: string;
  lengthOffsetNumber?: string;
  diameterOffsetNumber?: string;
}

function parseGcodeLine(line: string | null): ParsedGcodeWords {
  if (!line) return {};
  const cleaned = line.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '').trim().toUpperCase();
  if (!cleaned) return {};
  const out: ParsedGcodeWords = {};

  const motionMatch = cleaned.match(/\b(G0?[0-4])\b/);
  if (motionMatch) {
    const normalized = normalizeMotionWord(motionMatch[1]);
    if (normalized) out.motionMode = normalized;
  }

  const planeMatch = cleaned.match(/\b(G1[789])\b/);
  if (planeMatch) out.plane = planeMatch[1] as CamModalPlane;

  const distMatch = cleaned.match(/\b(G9[01])\b/);
  if (distMatch) out.distanceMode = distMatch[1] as CamDistanceMode;

  const wcsMatch = cleaned.match(/\b(G5[4-9](?:\.\d+)?(?:\s+P\d+)?)\b/);
  if (wcsMatch) out.wcs = wcsMatch[1];

  const lenCompMatch = cleaned.match(/\b(G(?:43(?:\.\d+)?|44|49))\b/);
  if (lenCompMatch) out.lengthComp = lenCompMatch[1];

  const diaCompMatch = cleaned.match(/\b(G4[012])\b/);
  if (diaCompMatch) out.diameterComp = diaCompMatch[1];

  const feedMatch = cleaned.match(/\bF(\d+(?:\.\d+)?)\b/);
  if (feedMatch) {
    const f = Number(feedMatch[1]);
    if (Number.isFinite(f) && f >= 0) out.feedRate = cleanZero(f);
  }

  const spindleMatch = cleaned.match(/\bS(\d+(?:\.\d+)?)\b/);
  if (spindleMatch) {
    const s = Number(spindleMatch[1]);
    if (Number.isFinite(s) && s >= 0) out.spindleRpm = cleanZero(s);
  }

  const toolMatch = cleaned.match(/\b(T\d+)\b/);
  if (toolMatch) out.toolNumber = toolMatch[1];

  const hMatch = cleaned.match(/\b(H\d+)\b/);
  if (hMatch) out.lengthOffsetNumber = hMatch[1];

  const dMatch = cleaned.match(/\b(D\d+)\b/);
  if (dMatch) out.diameterOffsetNumber = dMatch[1];

  return out;
}

function readBlockLabel(move: UnknownRecord): string | null {
  const direct =
    asNonEmptyString(move.blockLabel) ??
    asNonEmptyString(move.gcode) ??
    asNonEmptyString(move.block) ??
    asNonEmptyString(move.line);
  if (direct) return direct;
  const lineNumber = asFiniteNumber(move.lineNumber) ?? asFiniteNumber(move.blockNumber);
  if (lineNumber !== null) return `N${Math.trunc(lineNumber)}`;
  return null;
}

interface MutableModalMachine {
  motionMode: string | null;
  plane: CamModalPlane | null;
  distanceMode: CamDistanceMode | null;
  wcs: string | null;
  lengthComp: string | null;
  diameterComp: string | null;
  feedRate: number | null;
  spindleRpm: number | null;
  toolNumber: string | number | null;
  lengthOffsetNumber: string | number | null;
  diameterOffsetNumber: string | number | null;
}

function applyDeclaredState(target: MutableModalMachine, source: UnknownRecord | null): void {
  if (!source) return;
  const nestedModal = asRecord(source.modal) ?? asRecord(source.modalState);
  const nestedMachine = asRecord(source.machine) ?? asRecord(source.machineState);
  const nestedTool = asRecord(source.tool);

  const gcodeText =
    asNonEmptyString(source.gcode) ??
    asNonEmptyString(source.block) ??
    asNonEmptyString(source.line);
  const parsed = parseGcodeLine(gcodeText);

  const motionMode =
    normalizeMotionWord(asNonEmptyString(nestedModal?.motionMode ?? source.motionMode)) ??
    parsed.motionMode ??
    null;
  if (motionMode !== null) target.motionMode = motionMode;

  const plane =
    normalizePlane(nestedModal?.plane ?? source.plane) ??
    parsed.plane ??
    null;
  if (plane !== null) target.plane = plane;

  const distanceMode =
    normalizeDistanceMode(nestedModal?.distanceMode ?? source.distanceMode) ??
    parsed.distanceMode ??
    null;
  if (distanceMode !== null) target.distanceMode = distanceMode;

  const wcs =
    normalizeWcs(nestedModal?.wcs ?? source.wcs ?? source.workOffset) ??
    parsed.wcs ??
    null;
  if (wcs !== null) target.wcs = wcs;

  const lengthComp =
    normalizeLengthComp(nestedModal?.lengthComp ?? source.lengthComp ?? source.toolLengthComp) ??
    parsed.lengthComp ??
    null;
  if (lengthComp !== null) target.lengthComp = lengthComp;

  const diameterComp =
    normalizeDiameterComp(nestedModal?.diameterComp ?? source.diameterComp ?? source.cutterComp) ??
    parsed.diameterComp ??
    null;
  if (diameterComp !== null) target.diameterComp = diameterComp;

  const feedRate =
    asFiniteNumber(nestedMachine?.feedRate ?? source.feedRate ?? source.feed ?? source.F) ??
    parsed.feedRate ??
    null;
  if (feedRate !== null) target.feedRate = feedRate;

  const spindleRpm =
    asFiniteNumber(nestedMachine?.spindleRpm ?? source.spindleRpm ?? source.spindle ?? source.rpm ?? source.S) ??
    parsed.spindleRpm ??
    null;
  if (spindleRpm !== null) target.spindleRpm = spindleRpm;

  const toolNumber =
    asCodeValue(
      nestedMachine?.toolNumber ??
        source.toolNumber ??
        source.toolNo ??
        source.T ??
        nestedTool?.toolNumber ??
        nestedTool?.number,
    ) ??
    parsed.toolNumber ??
    null;
  if (toolNumber !== null) target.toolNumber = toolNumber;

  const lengthOffsetNumber =
    asCodeValue(
      nestedMachine?.lengthOffsetNumber ??
        source.lengthOffsetNumber ??
        source.lengthOffset ??
        source.hOffset ??
        source.H ??
        nestedTool?.lengthOffsetNumber ??
        nestedTool?.hOffset,
    ) ??
    parsed.lengthOffsetNumber ??
    null;
  if (lengthOffsetNumber !== null) target.lengthOffsetNumber = lengthOffsetNumber;

  const diameterOffsetNumber =
    asCodeValue(
      nestedMachine?.diameterOffsetNumber ??
        source.diameterOffsetNumber ??
        source.diameterOffset ??
        source.dOffset ??
        source.D ??
        nestedTool?.diameterOffsetNumber ??
        nestedTool?.dOffset,
    ) ??
    parsed.diameterOffsetNumber ??
    null;
  if (diameterOffsetNumber !== null) target.diameterOffsetNumber = diameterOffsetNumber;
}

function readAxisTuple(raw: unknown): [number, number, number] | null {
  if (Array.isArray(raw) && raw.length === 3) {
    const i = asFiniteNumber(raw[0]);
    const j = asFiniteNumber(raw[1]);
    const k = asFiniteNumber(raw[2]);
    if (i !== null && j !== null && k !== null) return [i, j, k];
  }
  const rec = asRecord(raw);
  if (rec) {
    const i = asFiniteNumber(rec.i ?? rec.x);
    const j = asFiniteNumber(rec.j ?? rec.y);
    const k = asFiniteNumber(rec.k ?? rec.z);
    if (i !== null && j !== null && k !== null) return [i, j, k];
  }
  return null;
}

function lerpNullable(a: number | null, b: number | null, t: number): number | null {
  if (a !== null && b !== null) return cleanZero(a + (b - a) * t);
  return b ?? a;
}

function extractRotaryPose(
  moveRec: UnknownRecord,
  displayRec: UnknownRecord | null,
  fraction: number,
): CamRotaryPose | null {
  const readAnglesFrom = (rec: UnknownRecord | null, allowLowerAbc: boolean) => {
    if (!rec) return { a: null, b: null, c: null };
    const nested = asRecord(rec.rotary) ?? asRecord(rec.rotaryAngles) ?? asRecord(rec.rotaryPose);
    const a = asFiniteNumber(nested?.a ?? nested?.A ?? rec.aDeg ?? rec.rotaryA ?? rec.A ?? (allowLowerAbc ? rec.a : undefined));
    const b = asFiniteNumber(nested?.b ?? nested?.B ?? rec.bDeg ?? rec.rotaryB ?? rec.B ?? (allowLowerAbc ? rec.b : undefined));
    const c = asFiniteNumber(nested?.c ?? nested?.C ?? rec.cDeg ?? rec.rotaryC ?? rec.C ?? (allowLowerAbc ? rec.c : undefined));
    return { a, b, c };
  };

  const readVectorFrom = (rec: UnknownRecord | null) => {
    if (!rec) return { i: null, j: null, k: null };
    const nestedPose = asRecord(rec.rotaryPose);
    const tuple = readAxisTuple(rec.toolAxis ?? rec.axis ?? rec.ijk);
    const i = asFiniteNumber(nestedPose?.i ?? rec.i ?? rec.I) ?? (tuple ? tuple[0] : null);
    const j = asFiniteNumber(nestedPose?.j ?? rec.j ?? rec.J) ?? (tuple ? tuple[1] : null);
    const k = asFiniteNumber(nestedPose?.k ?? rec.k ?? rec.K) ?? (tuple ? tuple[2] : null);
    return { i, j, k };
  };

  // Support interpolated start/end rotary angles when provided on a 5-axis move.
  const startRot = asRecord(moveRec.rotaryStart ?? moveRec.rotaryFrom);
  const endRot = asRecord(moveRec.rotaryEnd ?? moveRec.rotaryTo);

  const dispAngles = readAnglesFrom(displayRec, true);
  const moveAngles = startRot || endRot
    ? {
        a: lerpNullable(asFiniteNumber(startRot?.a ?? startRot?.A), asFiniteNumber(endRot?.a ?? endRot?.A), fraction),
        b: lerpNullable(asFiniteNumber(startRot?.b ?? startRot?.B), asFiniteNumber(endRot?.b ?? endRot?.B), fraction),
        c: lerpNullable(asFiniteNumber(startRot?.c ?? startRot?.C), asFiniteNumber(endRot?.c ?? endRot?.C), fraction),
      }
    : readAnglesFrom(moveRec, false);

  const dispVec = readVectorFrom(displayRec);
  const moveVec = readVectorFrom(moveRec);

  const a = dispAngles.a ?? moveAngles.a;
  const b = dispAngles.b ?? moveAngles.b;
  const c = dispAngles.c ?? moveAngles.c;
  const i = dispVec.i ?? moveVec.i;
  const j = dispVec.j ?? moveVec.j;
  const k = dispVec.k ?? moveVec.k;

  if (a === null && b === null && c === null && i === null && j === null && k === null) {
    return null;
  }
  return { a, b, c, i, j, k };
}

/**
 * Computes a pure, deterministic CNC playback controller readout from the active CAM package,
 * display snapshot, and optional move index. Never fabricates undeclared modal or machine fields.
 */
export function computeCamPlaybackReadout(
  pkg: CamPackage | undefined | null,
  display: CamDisplay | undefined | null,
  moveIndex?: number,
): CamPlaybackReadout | null {
  const effectivePkg = pkg ?? display?.package ?? null;
  const setup: SetupProgram | undefined = display?.setup ?? effectivePkg?.setups[0];
  if (!setup || !setup.moves.length) return null;

  const totalMoves = setup.moves.length;
  const hasExplicitMoveIndex = moveIndex !== undefined && Number.isFinite(moveIndex);
  const displayClampedProgress = display && Number.isFinite(display.progress)
    ? Math.max(0, Math.min(display.progress, totalMoves))
    : null;
  const displayActiveIndex = displayClampedProgress !== null
    ? Math.min(Math.floor(displayClampedProgress), totalMoves - 1)
    : null;

  const targetProgress = hasExplicitMoveIndex
    ? Math.max(0, Math.min(moveIndex, totalMoves))
    : (displayClampedProgress ?? 0);
  const activeIndex = Math.min(Math.floor(targetProgress), totalMoves - 1);
  const fraction = targetProgress >= totalMoves ? 1 : Math.max(0, Math.min(1, targetProgress - activeIndex));
  const move: Move = setup.moves[activeIndex];

  const useDisplayPosition = Boolean(
    display &&
      display.position &&
      (!hasExplicitMoveIndex || displayActiveIndex === activeIndex),
  );

  const px = useDisplayPosition
    ? cleanZero(display!.position[0])
    : cleanZero(move.a[0] + (move.b[0] - move.a[0]) * fraction);
  const py = useDisplayPosition
    ? cleanZero(display!.position[1])
    : cleanZero(move.a[1] + (move.b[1] - move.a[1]) * fraction);
  const pz = useDisplayPosition
    ? cleanZero(display!.position[2])
    : cleanZero(move.a[2] + (move.b[2] - move.a[2]) * fraction);

  const dx = cleanZero(move.b[0] - px);
  const dy = cleanZero(move.b[1] - py);
  const dz = cleanZero(move.b[2] - pz);
  const totalDtg = cleanZero(Math.hypot(dx, dy, dz));

  const state: MutableModalMachine = {
    motionMode: null,
    plane: null,
    distanceMode: null,
    wcs: null,
    lengthComp: null,
    diameterComp: null,
    feedRate: null,
    spindleRpm: null,
    toolNumber: null,
    lengthOffsetNumber: null,
    diameterOffsetNumber: null,
  };

  // Apply declared state from broadest scope -> narrowest scope, never fabricating defaults.
  applyDeclaredState(state, asRecord(effectivePkg));
  applyDeclaredState(state, asRecord(setup));
  for (let i = 0; i <= activeIndex; i++) {
    applyDeclaredState(state, asRecord(setup.moves[i]));
  }
  applyDeclaredState(state, asRecord(display));

  // Derive motion mode from the active move's kind only when not explicitly overridden by a G-code word on this move.
  const activeMoveRec = asRecord(move) ?? {};
  const activeMoveParsed = parseGcodeLine(
    asNonEmptyString(activeMoveRec.gcode) ??
      asNonEmptyString(activeMoveRec.block) ??
      asNonEmptyString(activeMoveRec.line),
  );
  const activeMoveModal = asRecord(activeMoveRec.modal) ?? asRecord(activeMoveRec.modalState);
  const explicitMoveMotion =
    normalizeMotionWord(asNonEmptyString(activeMoveModal?.motionMode ?? activeMoveRec.motionMode)) ??
    activeMoveParsed.motionMode ??
    null;
  const motionMode = explicitMoveMotion ?? deriveMotionModeFromMoveKind(move.kind) ?? state.motionMode;

  const activePass = setup.passes.find(p => activeIndex >= p.from && activeIndex < p.to);
  const rotaryPose = extractRotaryPose(activeMoveRec, asRecord(display), fraction);

  return {
    moveIndex: activeIndex,
    moveNumber: activeIndex + 1,
    totalMoves,
    moveKind: normalizeMoveKind(move.kind),
    blockLabel: readBlockLabel(activeMoveRec),
    passFeature: activePass?.feature ?? null,
    position: { x: px, y: py, z: pz },
    rotaryPose,
    dtg: { dx, dy, dz, total: totalDtg },
    modal: {
      motionMode,
      plane: state.plane,
      distanceMode: state.distanceMode,
      wcs: state.wcs,
      lengthComp: state.lengthComp,
      diameterComp: state.diameterComp,
    },
    machine: {
      feedRate: state.feedRate,
      spindleRpm: state.spindleRpm,
      toolNumber: state.toolNumber,
      lengthOffsetNumber: state.lengthOffsetNumber,
      diameterOffsetNumber: state.diameterOffsetNumber,
    },
  };
}

/** Formats a coordinate or delta value in mm with fixed decimal precision. */
export function formatCamCoord(value: number, decimals = 3): string {
  return cleanZero(value).toFixed(decimals);
}

/** Formats a signed delta value (e.g. +1.250 / -0.500 / 0.000). */
export function formatCamSignedDelta(value: number, decimals = 3): string {
  const clean = cleanZero(value);
  const sign = clean > 0 ? '+' : '';
  return `${sign}${clean.toFixed(decimals)}`;
}

/** Formats a tool or offset code (e.g. T2, H2, D2) or returns null when undeclared. */
export function formatCamCode(prefix: 'T' | 'H' | 'D', value: string | number | null): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? `${prefix}${cleanZero(value)}` : null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.toUpperCase().startsWith(prefix) ? trimmed.toUpperCase() : `${prefix}${trimmed}`;
}
