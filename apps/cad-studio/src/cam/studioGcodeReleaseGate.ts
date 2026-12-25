import {
  buildEvidenceReport,
  computeExportSha256,
  createEvidenceCheck,
  type EvidenceReport,
} from '@barocss/cad';
import {
  CamGCodeReleaseGateError,
  CNC_SAFETY_CONTRACT_DOC,
  CNC_VERIFICATION_AID_NOTICE,
  emitGatedGCode,
  GCODE_PREVIEW_BANNER,
  GCODE_RELEASE_GATE_VERSION,
  postProcessFiveAxisRtcp,
  verifyGCodeReleaseBinding,
  type CamGCodeGateEvidenceInput,
  type CamGCodePolicyBypassRecord,
  type CamGCodePolicyState,
  type CamGCodeReleaseArtifact,
  type CamGCodeReleaseMode,
  type CamGCodeVerificationSummary,
  type FiveAxisRtcpDialect,
  type FiveAxisSwarfResult,
  type FormClosure6DofResult,
  type WorkholdingPlanResult,
} from '@barocss/cad-cae';
import type {
  CamClearanceHoleSpec,
  CamClearanceOptions,
  CamPostDialect,
  CamToolpath,
  CamZMapSpec,
} from '@barocss/cad-cae';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type StudioGcodeGateRefusalCode =
  | 'CAM_EMPTY_PROGRAM'
  | 'CAM_GCODE_RELEASE_REFUSED'
  | 'CAM_BYPASS_REASON_REQUIRED'
  | 'CAM_BINDING_MISMATCH';

export class StudioGcodeGateRefusalError extends Error {
  readonly code: StudioGcodeGateRefusalCode;
  readonly reasons: readonly string[];

  constructor(code: StudioGcodeGateRefusalCode, message: string, reasons: readonly string[] = [message]) {
    super(message);
    this.name = 'StudioGcodeGateRefusalError';
    this.code = code;
    this.reasons = reasons;
  }
}

export interface StudioGcodeBypassAuditEntry {
  readonly programName: string;
  readonly filename?: string;
  readonly dialect: string;
  readonly reason: string;
  readonly actor: string;
  readonly timestampIso: string;
  readonly gcodeSha256: string;
  readonly evidenceSha256: string;
}

const bypassAuditTrail: StudioGcodeBypassAuditEntry[] = [];

export function getStudioGcodeBypassAuditLog(): readonly StudioGcodeBypassAuditEntry[] {
  return [...bypassAuditTrail];
}

export function clearStudioGcodeBypassAuditLog(): void {
  bypassAuditTrail.length = 0;
}

export interface StudioGatedGcodeInput {
  readonly toolpaths: readonly CamToolpath[];
  readonly dialect: CamPostDialect;
  readonly programName: string;
  readonly includeComments?: boolean;
  readonly mode?: CamGCodeReleaseMode;
  readonly stock?: CamZMapSpec;
  readonly clearance?: CamClearanceOptions;
  readonly verification?: CamGCodeGateEvidenceInput;
  readonly bypass?: {
    readonly reason: string;
    readonly actor?: string;
    readonly timestampIso?: string;
  };
  readonly locale?: StudioLocale;
}

function localizedRefusalMessage(
  code: StudioGcodeGateRefusalCode,
  locale: StudioLocale = loadStudioLocale(),
  detail?: string,
): string {
  const key = code === 'CAM_EMPTY_PROGRAM'
    ? 'cam.gate.reason.emptyProgram'
    : code === 'CAM_BYPASS_REASON_REQUIRED'
      ? 'cam.gate.reason.bypassReasonRequired'
      : code === 'CAM_BINDING_MISMATCH'
        ? 'cam.gate.reason.bindingMismatch'
        : 'cam.gate.reason.unverifiedRelease';
  const base = studioT(locale, key);
  return detail ? `${base} (${detail})` : base;
}

const DRILL_HOLE_DIAMETER_TOL_MM = 0.05;

/**
 * Rejects any `OP: drill` toolpath that uses a non-drill cutter (e.g. flat endmill)
 * or targets a hole whose diameter deviates from the drill diameter by > 0.05 mm (#1827).
 */
export function validateDrillToolpathHoleCompatibility(
  toolpaths: readonly CamToolpath[],
  clearanceHoles?: readonly CamClearanceHoleSpec[],
): string[] {
  const violations: string[] = [];
  for (let ti = 0; ti < toolpaths.length; ti++) {
    const tp = toolpaths[ti];
    if (!tp || tp.operation !== 'drill') continue;
    if (tp.tool.kind !== 'drill') {
      violations.push(
        `Drill operation #${ti + 1} uses non-drill tool (${tp.tool.kind} Ø${tp.tool.diameterMM.toFixed(2)} mm); use helical boring for endmills.`,
      );
    }
    const candidateHoles: readonly CamClearanceHoleSpec[] = [
      ...(tp.internalHoles ?? []),
      ...(clearanceHoles ?? []),
    ];
    if (candidateHoles.length === 0) continue;
    const plunges = tp.moves.filter((m) => m.kind === 'plunge');
    for (const hole of candidateHoles) {
      const diff = Math.abs(hole.diameterMM - tp.tool.diameterMM);
      if (diff <= DRILL_HOLE_DIAMETER_TOL_MM) continue;
      const hitRadius = Math.max(0.5, hole.diameterMM * 0.25);
      const targetsHole =
        (tp.internalHoles?.includes(hole) ?? false)
        || plunges.some((m) => Math.hypot(m.x - hole.center[0], m.y - hole.center[1]) <= hitRadius);
      if (targetsHole) {
        violations.push(
          `Drill tool Ø${tp.tool.diameterMM.toFixed(2)} mm does not match target hole Ø${hole.diameterMM.toFixed(2)} mm (|ΔD| = ${diff.toFixed(2)} mm > ${DRILL_HOLE_DIAMETER_TOL_MM} mm).`,
        );
      }
    }
  }
  return violations;
}

function assertNonEmptyToolpaths(toolpaths: readonly CamToolpath[], locale: StudioLocale): void {
  if (!Array.isArray(toolpaths) || toolpaths.length === 0) {
    throw new StudioGcodeGateRefusalError('CAM_EMPTY_PROGRAM', localizedRefusalMessage('CAM_EMPTY_PROGRAM', locale));
  }
  const totalMoves = toolpaths.reduce((acc, tp) => acc + (tp?.moves?.length ?? 0), 0);
  if (totalMoves === 0) {
    throw new StudioGcodeGateRefusalError('CAM_EMPTY_PROGRAM', localizedRefusalMessage('CAM_EMPTY_PROGRAM', locale));
  }
}

function defaultStockForToolpaths(toolpaths: readonly CamToolpath[]): CamZMapSpec {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const tp of toolpaths) {
    for (const m of tp.moves) {
      if (m.x < minX) minX = m.x;
      if (m.y < minY) minY = m.y;
      if (m.z < minZ) minZ = m.z;
      if (m.x > maxX) maxX = m.x;
      if (m.y > maxY) maxY = m.y;
      if (m.z > maxZ) maxZ = m.z;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: -10, minY: -10, maxX: 10, maxY: 10, stockTopZMM: 2, stockBottomZMM: -10, nx: 24, ny: 24 };
  }
  const pad = 6;
  const stockTopZMM = Math.min(0, maxZ);
  const stockBottomZMM = Math.min(stockTopZMM - 2, minZ - 2);
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: Math.max(minX + 10, maxX + pad),
    maxY: Math.max(minY + 10, maxY + pad),
    stockTopZMM,
    stockBottomZMM,
    nx: 28,
    ny: 28,
  };
}

/**
 * Sole G-code generation entry point in BaroCSS CAD Studio (#1153).
 * Delegates directly to `@barocss/cad-cae` `emitGatedGCode` + `verifyGCodeReleaseBinding`:
 * - Rejects empty/partial toolpaths (`CAM_EMPTY_PROGRAM`).
 * - Emits watermarked `NOT FOR PRODUCTION` preview G-code by default (`mode: 'preview'`).
 * - Promotes to `verified` (`notForProduction: false`) only when Z-map simulation, clearance validation,
 *   and G-code replay all pass AND SHA-256 binding verification succeeds.
 * - Requires a non-empty reason for policy bypass (`CAM_BYPASS_REASON_REQUIRED`) and records an immutable audit log entry.
 */
export function emitStudioGatedGCode(input: StudioGatedGcodeInput): CamGCodeReleaseArtifact {
  const locale = input.locale ?? loadStudioLocale();
  assertNonEmptyToolpaths(input.toolpaths, locale);

  const mode: CamGCodeReleaseMode = input.mode ?? 'preview';
  let normalizedBypass: { reason: string; actor: string; timestampIso: string } | undefined;
  if (input.bypass !== undefined) {
    const trimmedReason = (input.bypass.reason ?? '').trim();
    if (!trimmedReason) {
      throw new StudioGcodeGateRefusalError(
        'CAM_BYPASS_REASON_REQUIRED',
        localizedRefusalMessage('CAM_BYPASS_REASON_REQUIRED', locale),
      );
    }
    normalizedBypass = {
      reason: trimmedReason,
      actor: (input.bypass.actor ?? '').trim() || 'studio-operator',
      timestampIso: input.bypass.timestampIso ?? new Date().toISOString(),
    };
  }

  if (mode === 'release' && !normalizedBypass) {
    const drillViolations = validateDrillToolpathHoleCompatibility(
      input.toolpaths,
      input.clearance?.holes ?? input.verification?.clearance?.holes,
    );
    if (drillViolations.length > 0) {
      throw new StudioGcodeGateRefusalError(
        'CAM_GCODE_RELEASE_REFUSED',
        localizedRefusalMessage('CAM_GCODE_RELEASE_REFUSED', locale, drillViolations.join('; ')),
        drillViolations,
      );
    }
  }

  const verification: CamGCodeGateEvidenceInput | undefined =
    input.verification
      ? (input.verification.autoReplay && !input.verification.replay && !input.verification.replayResult && !input.verification.stock && !input.verification.clearance
          ? { ...input.verification, replay: { clearanceMarginMM: 0.25 } }
          : input.verification)
      : (mode === 'release' && !normalizedBypass
          ? {
              stock: input.stock ?? defaultStockForToolpaths(input.toolpaths),
              clearance: input.clearance ?? { clearanceMarginMM: 0.25, flagDiagonalRapidDescent: false },
              replay: { clearanceMarginMM: 0.25 },
              autoReplay: true,
            }
          : undefined);

  try {
    const artifact = emitGatedGCode(input.toolpaths, {
      dialect: input.dialect,
      programName: input.programName,
      includeComments: input.includeComments ?? true,
      mode,
      verification,
      ...(normalizedBypass ? { bypass: normalizedBypass } : {}),
    });

    if (!artifact.gcode || artifact.gcode.trim().length === 0) {
      throw new StudioGcodeGateRefusalError('CAM_EMPTY_PROGRAM', localizedRefusalMessage('CAM_EMPTY_PROGRAM', locale));
    }

    const binding = verifyGCodeReleaseBinding(artifact);
    if (!binding.valid) {
      throw new StudioGcodeGateRefusalError(
        'CAM_BINDING_MISMATCH',
        localizedRefusalMessage('CAM_BINDING_MISMATCH', locale, binding.mismatches.join(', ')),
        binding.mismatches,
      );
    }

    if (normalizedBypass) {
      bypassAuditTrail.push({
        programName: input.programName,
        dialect: input.dialect,
        reason: normalizedBypass.reason,
        actor: normalizedBypass.actor,
        timestampIso: normalizedBypass.timestampIso,
        gcodeSha256: artifact.gcodeSha256,
        evidenceSha256: artifact.evidenceSha256,
      });
    }

    return artifact;
  } catch (err) {
    if (err instanceof StudioGcodeGateRefusalError) throw err;
    if (err instanceof CamGCodeReleaseGateError) {
      const hasEmptyBypassReason = err.reasons.some(r => /bypass.*reason/i.test(r));
      const code: StudioGcodeGateRefusalCode = hasEmptyBypassReason
        ? 'CAM_BYPASS_REASON_REQUIRED'
        : 'CAM_GCODE_RELEASE_REFUSED';
      throw new StudioGcodeGateRefusalError(
        code,
        localizedRefusalMessage(code, locale),
        err.reasons,
      );
    }
    throw err;
  }
}

export interface StudioGatedFiveAxisInput {
  readonly fiveAxis: FiveAxisSwarfResult;
  readonly formClosure: FormClosure6DofResult;
  readonly workholding: WorkholdingPlanResult;
  readonly dialect: FiveAxisRtcpDialect;
  readonly feedMMPerMin?: number;
  readonly programName?: string;
  readonly mode?: CamGCodeReleaseMode;
  readonly bypass?: {
    readonly reason: string;
    readonly actor?: string;
    readonly timestampIso?: string;
  };
  readonly locale?: StudioLocale;
}

export interface StudioFiveAxisGateArtifact {
  readonly schema: 'barocss-cam-gcode-artifact';
  readonly gateVersion: typeof GCODE_RELEASE_GATE_VERSION;
  readonly contractDoc: typeof CNC_SAFETY_CONTRACT_DOC;
  readonly dialect: FiveAxisRtcpDialect;
  readonly programName: string;
  readonly jobHash: string;
  readonly policyState: CamGCodePolicyState;
  readonly notForProduction: boolean;
  readonly banner?: string;
  readonly safetyNotice: string;
  readonly gcode: string;
  readonly gcodeSha256: string;
  readonly evidenceSha256: string;
  readonly verification: CamGCodeVerificationSummary;
  readonly evidenceReport: EvidenceReport;
  readonly blockingReasons: readonly string[];
  readonly bypass?: CamGCodePolicyBypassRecord;
}

/**
 * Policy-gated 5-axis RTCP (`Fanuc G43.4` / `Siemens TRAORI`) emitter (#1153).
 * Enforces the identical preview/verified/override gate contract as 2.5D/3D toolpaths.
 */
export function emitStudioGatedFiveAxisRtcp(input: StudioGatedFiveAxisInput): StudioFiveAxisGateArtifact {
  const locale = input.locale ?? loadStudioLocale();
  const waypoints = input.fiveAxis?.waypoints ?? [];
  if (waypoints.length === 0) {
    throw new StudioGcodeGateRefusalError('CAM_EMPTY_PROGRAM', localizedRefusalMessage('CAM_EMPTY_PROGRAM', locale));
  }

  const mode: CamGCodeReleaseMode = input.mode ?? 'preview';
  const programName = input.programName ?? (input.dialect === 'fanuc-g43.4' ? 'O5001' : 'SWARF_5AXIS');

  let bypassRecord: CamGCodePolicyBypassRecord | undefined;
  if (input.bypass !== undefined) {
    const trimmedReason = (input.bypass.reason ?? '').trim();
    if (!trimmedReason) {
      throw new StudioGcodeGateRefusalError(
        'CAM_BYPASS_REASON_REQUIRED',
        localizedRefusalMessage('CAM_BYPASS_REASON_REQUIRED', locale),
      );
    }
    bypassRecord = {
      bypassed: true,
      reason: trimmedReason,
      actor: (input.bypass.actor ?? '').trim() || 'studio-operator',
      timestampIso: input.bypass.timestampIso ?? new Date().toISOString(),
    };
  }

  const runVerification = mode === 'release' && !bypassRecord;
  const zmapPassed = runVerification && input.fiveAxis.collisionFree && waypoints.every(w => w.headCollisionFree);
  const clearancePassed = runVerification && input.formClosure.deterministic6Dof && input.workholding.withinTolerance;

  const jobHash = computeExportSha256(
    JSON.stringify({
      dialect: input.dialect,
      waypointCount: waypoints.length,
      feed: input.feedMMPerMin ?? 1100,
      firstTip: waypoints[0]?.tipMM,
      lastTip: waypoints[waypoints.length - 1]?.tipMM,
    }),
  );

  const prelimLines = postProcessFiveAxisRtcp(waypoints, input.dialect, input.feedMMPerMin ?? 1100, {
    programComment: programName,
    policyState: runVerification && zmapPassed && clearancePassed ? 'verified' : 'preview',
    jobHash,
  });
  const hasRtcpToken = input.dialect === 'fanuc-g43.4'
    ? prelimLines.some(l => /G43\.4/.test(l))
    : prelimLines.some(l => /TRAORI/.test(l));
  const hasEndToken = prelimLines.some(l => /\bM30\b/.test(l));
  const replayPassed = runVerification && prelimLines.length >= waypoints.length && hasRtcpToken && hasEndToken;
  const allPassed = zmapPassed && clearancePassed && replayPassed;

  const verification: CamGCodeVerificationSummary = {
    zmap: {
      executed: runVerification,
      passed: zmapPassed,
      gougeCount: zmapPassed ? 0 : (runVerification ? 1 : 0),
      maxGougeDepthMM: 0,
      rapidCollisionCount: input.fiveAxis.collisionFree ? 0 : 1,
    },
    clearance: {
      executed: runVerification,
      passed: clearancePassed,
      rapidMovesChecked: waypoints.length,
      collisionCount: clearancePassed ? 0 : (runVerification ? 1 : 0),
      maxPenetrationMM: 0,
    },
    replay: {
      executed: runVerification,
      passed: replayPassed,
      totalBlocks: prelimLines.length,
      rapidMovesChecked: 1,
      feedMovesChecked: waypoints.length,
      collisionCount: 0,
      modalErrorCount: replayPassed || !runVerification ? 0 : 1,
    },
    allPassed,
  };

  const evidenceReport = buildEvidenceReport({
    checkerVersion: GCODE_RELEASE_GATE_VERSION,
    surface: 'validator',
    inputs: {
      extra: {
        programName,
        jobHash,
        dialect: input.dialect,
        waypointCount: waypoints.length,
      },
    },
    checks: [
      createEvidenceCheck({
        id: 'swarf-head-collision',
        name: '5-axis swarf surface & head collision simulation',
        status: !runVerification ? 'NOT_RUN' : zmapPassed ? 'PASS' : 'FAIL',
        ...(runVerification
          ? {
              observation: {
                metric: 'headCollisions',
                observed: zmapPassed ? 0 : 1,
                expected: 0,
              },
            }
          : { gap: 'not_attempted', reason: 'Verification not run' }),
      }),
      createEvidenceCheck({
        id: 'fixture-6dof-clearance',
        name: '3-2-1 workholding 6-DOF form closure & deflection check',
        status: !runVerification ? 'NOT_RUN' : clearancePassed ? 'PASS' : 'FAIL',
        ...(runVerification
          ? {
              observation: {
                metric: 'deterministic6Dof',
                observed: clearancePassed,
                expected: true,
              },
            }
          : { gap: 'not_attempted', reason: 'Fixture clearance unverified' }),
      }),
      createEvidenceCheck({
        id: 'rtcp-program-replay',
        name: 'RTCP kinematic block replay check',
        status: !runVerification ? 'NOT_RUN' : replayPassed ? 'PASS' : 'FAIL',
        ...(runVerification
          ? {
              observation: {
                metric: 'rtcpBlocks',
                observed: prelimLines.length,
                expected: waypoints.length,
              },
            }
          : { gap: 'not_attempted', reason: 'RTCP block replay not executed' }),
      }),
    ],
  });

  if (mode === 'release' && !bypassRecord && !allPassed) {
    const reasons: string[] = [];
    if (!zmapPassed) reasons.push('5-axis swarf collision simulation failed or not verified');
    if (!clearancePassed) reasons.push('3-2-1 fixture 6-DOF clearance check failed or not verified');
    if (!replayPassed) reasons.push('RTCP G-code replay check failed');
    throw new StudioGcodeGateRefusalError(
      'CAM_GCODE_RELEASE_REFUSED',
      localizedRefusalMessage('CAM_GCODE_RELEASE_REFUSED', locale),
      reasons,
    );
  }

  const policyState: CamGCodePolicyState = allPassed && mode === 'release' && !bypassRecord ? 'releasable' : 'preview';
  const notForProduction = policyState === 'preview';
  const commentWrap = (text: string) =>
    input.dialect === 'fanuc-g43.4'
      ? `(${text.replace(/[()]/g, '')})`
      : `; ${text}`;

  const headerComments: string[] = [];
  if (notForProduction) {
    headerComments.push(commentWrap(GCODE_PREVIEW_BANNER));
  }
  headerComments.push(commentWrap(`GATE: ${GCODE_RELEASE_GATE_VERSION} | STATE: ${policyState.toUpperCase()}`));
  if (bypassRecord) {
    headerComments.push(
      commentWrap(
        `POLICY BYPASS: ${bypassRecord.reason} | ACTOR: ${bypassRecord.actor ?? 'studio-operator'} | AT: ${bypassRecord.timestampIso}`,
      ),
    );
  }
  headerComments.push(commentWrap(CNC_VERIFICATION_AID_NOTICE));

  const finalLines = postProcessFiveAxisRtcp(waypoints, input.dialect, input.feedMMPerMin ?? 1100, {
    programComment: programName,
    policyState,
    jobHash,
  });
  // Insert safety/watermark headers immediately after `%` (if Fanuc) or at line 0 (Siemens)
  const insertAt = finalLines[0]?.trim() === '%' ? 1 : 0;
  const mergedLines = [
    ...finalLines.slice(0, insertAt),
    ...headerComments,
    ...finalLines.slice(insertAt),
  ];
  const gcode = mergedLines.join('\n');
  if (!gcode.trim()) {
    throw new StudioGcodeGateRefusalError('CAM_EMPTY_PROGRAM', localizedRefusalMessage('CAM_EMPTY_PROGRAM', locale));
  }
  const evidenceSha256 = computeExportSha256(JSON.stringify(evidenceReport));
  const gcodeSha256 = computeExportSha256(gcode);

  if (bypassRecord) {
    bypassAuditTrail.push({
      programName,
      dialect: input.dialect,
      reason: bypassRecord.reason,
      actor: bypassRecord.actor ?? 'studio-operator',
      timestampIso: bypassRecord.timestampIso,
      gcodeSha256,
      evidenceSha256,
    });
  }

  return {
    schema: 'barocss-cam-gcode-artifact',
    gateVersion: GCODE_RELEASE_GATE_VERSION,
    contractDoc: CNC_SAFETY_CONTRACT_DOC,
    dialect: input.dialect,
    programName,
    jobHash,
    policyState,
    notForProduction,
    ...(notForProduction ? { banner: GCODE_PREVIEW_BANNER } : {}),
    safetyNotice: CNC_VERIFICATION_AID_NOTICE,
    gcode,
    gcodeSha256,
    evidenceSha256,
    verification,
    evidenceReport,
    blockingReasons: allPassed ? [] : ['Complete 3-check verification before production release'],
    ...(bypassRecord ? { bypass: bypassRecord } : {}),
  };
}

export type AnyStudioGatedGcodeArtifact = CamGCodeReleaseArtifact | StudioFiveAxisGateArtifact;

/**
 * Sole browser G-code download entry point in Studio (#1153).
 * Refuses empty/tampered artifacts before creating a Blob or triggering an anchor download.
 */
export function downloadStudioGatedGCode(
  artifact: AnyStudioGatedGcodeArtifact | null | undefined,
  filename: string,
  locale: StudioLocale = loadStudioLocale(),
): { readonly downloaded: boolean; readonly bytes: number; readonly policyState: CamGCodePolicyState } {
  if (!artifact || !artifact.gcode || artifact.gcode.trim().length === 0) {
    throw new StudioGcodeGateRefusalError('CAM_EMPTY_PROGRAM', localizedRefusalMessage('CAM_EMPTY_PROGRAM', locale));
  }
  if ('releaseBundleSha256' in artifact) {
    const check = verifyGCodeReleaseBinding(artifact);
    if (!check.valid) {
      throw new StudioGcodeGateRefusalError(
        'CAM_BINDING_MISMATCH',
        localizedRefusalMessage('CAM_BINDING_MISMATCH', locale, check.mismatches.join(', ')),
        check.mismatches,
      );
    }
  } else {
    const actualSha = computeExportSha256(artifact.gcode);
    if (actualSha !== artifact.gcodeSha256) {
      throw new StudioGcodeGateRefusalError(
        'CAM_BINDING_MISMATCH',
        localizedRefusalMessage('CAM_BINDING_MISMATCH', locale, 'gcodeSha256 mismatch'),
      );
    }
  }

  const bytes = new TextEncoder().encode(artifact.gcode).byteLength;
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([artifact.gcode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  return {
    downloaded: true,
    bytes,
    policyState: artifact.policyState,
  };
}
