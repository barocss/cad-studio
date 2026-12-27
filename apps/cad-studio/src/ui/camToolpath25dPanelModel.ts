import {
  computeChipLoadMM,
  computeSurfaceSpeedMPerMin,
  generateHelixBoreToolpath,
  generatePocketToolpath2D,
  generateProfileToolpath2D,
  type CamToolpath,
  type CamXY2D,
} from '@barocss/cad-cae/cam';
import type { CamGCodeReleaseArtifact } from '@barocss/cad-cae';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { CAM_25D_PARAM_LIMITS, splitGcodeLines } from '../cam/camCutParamValidation';
import { extractCamDocFeatures, type CamDocHoleFeature } from '../cam/camDocFeatures';
import {
  emitStudioGatedGCode,
  StudioGcodeGateRefusalError,
} from '../cam/studioGcodeReleaseGate';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { formatWorkspaceError } from '../i18n/workspaceErrorI18n';

export type CamOpPresetId = 'pocket-mold-cavity' | 'profile-outer-plate' | 'active-doc-contour';

export interface CamOpPresetMeta {
  readonly id: CamOpPresetId;
  readonly label: string;
  readonly opKind: 'pocket' | 'profile';
  readonly widthMM: number;
  readonly heightMM: number;
  readonly depthMM: number;
  readonly defaultToolDiaMM: number;
}

export const CAM_OP_PRESETS: readonly CamOpPresetMeta[] = [
  {
    id: 'pocket-mold-cavity',
    label: '2.5D Mold Cavity Pocket (60×40×8)',
    opKind: 'pocket',
    widthMM: 60,
    heightMM: 40,
    depthMM: 8,
    defaultToolDiaMM: 6,
  },
  {
    id: 'profile-outer-plate',
    label: 'Outside Contour Profile (80×48×10)',
    opKind: 'profile',
    widthMM: 80,
    heightMM: 48,
    depthMM: 10,
    defaultToolDiaMM: 8,
  },
  {
    id: 'active-doc-contour',
    label: 'Active Viewport Solid (2.5D Envelope)',
    opKind: 'profile',
    widthMM: 64,
    heightMM: 32,
    depthMM: 8,
    defaultToolDiaMM: 6,
  },
];

export const CAM_DIALECT_OPTIONS: readonly {
  readonly value: 'grbl' | 'fanuc';
  readonly label: string;
}[] = [
  { value: 'grbl', label: 'GRBL / ISO' },
  { value: 'fanuc', label: 'Fanuc O-Series' },
];

export interface CamToolpathInput {
  readonly presetId: CamOpPresetId;
  readonly toolDiaMM: number;
  readonly flutes: number;
  readonly spindleRpm: number;
  readonly feedMMPerMin: number;
  readonly stepdownMM: number;
  readonly stepoverPct: number;
  readonly dialect: 'grbl' | 'fanuc';
}

export const CAM_TOOLPATH_DEFAULTS: CamToolpathInput = {
  presetId: 'pocket-mold-cavity',
  toolDiaMM: 6,
  flutes: 3,
  spindleRpm: 12000,
  feedMMPerMin: 1800,
  stepdownMM: 2.5,
  stepoverPct: 45,
  dialect: 'grbl',
};

export interface CamSvgSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly kind: 'rapid' | 'feed';
}

export interface CamToolpathEvalResult {
  readonly valid: boolean;
  readonly error: string | null;
  readonly programName: string;
  readonly toolpath: CamToolpath | null;
  readonly toolpaths: readonly CamToolpath[];
  readonly gcode: string;
  readonly gcodeLines: number;
  readonly previewArtifact: CamGCodeReleaseArtifact | null;
  readonly buildReleaseArtifact: () => CamGCodeReleaseArtifact;
  readonly buildBypassArtifact: (bypass: { reason: string; actor?: string }) => CamGCodeReleaseArtifact;
  readonly chipLoadMM: number;
  readonly surfaceSpeedMPerMin: number;
  readonly contourXY: readonly CamXY2D[];
  readonly detectedHoles: readonly CamDocHoleFeature[];
  readonly machinableHoles: readonly CamDocHoleFeature[];
  readonly skippedHoles: readonly CamDocHoleFeature[];
  readonly skippedHolesWarning: string | null;
  readonly svgSegments: readonly CamSvgSegment[];
  readonly boundsMM: readonly [number, number, number, number];
  readonly limitViolations: readonly string[];
}

export function getCamOpPreset(id: CamOpPresetId): CamOpPresetMeta {
  return CAM_OP_PRESETS.find((p) => p.id === id) ?? CAM_OP_PRESETS[0];
}

/**
 * Selects the default 2.5D CAM operation preset for a document (#1808):
 * when the active document contains a solid (e.g. Bracket-01), default to `'active-doc-contour'`
 * so the preview and G-code match the actual part geometry instead of a fixed 60×40×8 demo pocket.
 */
export function resolveDefaultCamOpPresetId(doc: StudioDoc): CamOpPresetId {
  return extractCamDocFeatures(doc).hasSolid ? 'active-doc-contour' : CAM_TOOLPATH_DEFAULTS.presetId;
}

export function evaluateCamToolpathPanel(
  doc: StudioDoc,
  input: CamToolpathInput,
  locale?: StudioLocale,
  stockHeightMm?: number | null,
): CamToolpathEvalResult {
  const resolvedLocale = locale ?? loadStudioLocale();
  const preset = getCamOpPreset(input.presetId);
  const programName =
    preset.opKind === 'pocket' ? 'MOLD_CAVITY_25D' : 'PART_CONTOUR_25D';
  const docFeatures = input.presetId === 'active-doc-contour' ? extractCamDocFeatures(doc) : null;
  const live = docFeatures?.bounds ?? null;
  const detectedHoles = docFeatures?.holes ?? [];
  const w = live ? Math.max(16, live.widthMM) : preset.widthMM;
  const h = live ? Math.max(16, live.lengthMM) : preset.heightMM;
  const depth = live ? Math.max(2, Math.min(80, live.heightMM)) : preset.depthMM;

  const limitViolations: string[] = [];
  if (!Number.isFinite(input.toolDiaMM) || input.toolDiaMM < CAM_25D_PARAM_LIMITS.toolDiaMM.min || input.toolDiaMM > CAM_25D_PARAM_LIMITS.toolDiaMM.max) {
    limitViolations.push(`Tool Ø ${input.toolDiaMM} mm outside [${CAM_25D_PARAM_LIMITS.toolDiaMM.min}, ${CAM_25D_PARAM_LIMITS.toolDiaMM.max}] mm`);
  }
  if (!Number.isFinite(input.spindleRpm) || input.spindleRpm < CAM_25D_PARAM_LIMITS.spindleRpm.min || input.spindleRpm > CAM_25D_PARAM_LIMITS.spindleRpm.max) {
    limitViolations.push(`Spindle ${input.spindleRpm} RPM outside [${CAM_25D_PARAM_LIMITS.spindleRpm.min}, ${CAM_25D_PARAM_LIMITS.spindleRpm.max}] RPM`);
  }
  if (!Number.isFinite(input.feedMMPerMin) || input.feedMMPerMin < CAM_25D_PARAM_LIMITS.feedMMPerMin.min || input.feedMMPerMin > CAM_25D_PARAM_LIMITS.feedMMPerMin.max) {
    limitViolations.push(`Feed ${input.feedMMPerMin} mm/min outside [${CAM_25D_PARAM_LIMITS.feedMMPerMin.min}, ${CAM_25D_PARAM_LIMITS.feedMMPerMin.max}] mm/min`);
  }
  if (!Number.isFinite(input.stepdownMM) || input.stepdownMM < CAM_25D_PARAM_LIMITS.stepdownMM.min || input.stepdownMM > CAM_25D_PARAM_LIMITS.stepdownMM.max) {
    limitViolations.push(`Step Z ${input.stepdownMM} mm outside [${CAM_25D_PARAM_LIMITS.stepdownMM.min}, ${CAM_25D_PARAM_LIMITS.stepdownMM.max}] mm`);
  }
  if (!Number.isFinite(input.stepoverPct) || input.stepoverPct < CAM_25D_PARAM_LIMITS.stepoverPct.min || input.stepoverPct > CAM_25D_PARAM_LIMITS.stepoverPct.max) {
    limitViolations.push(`Stepover ${input.stepoverPct}% outside [${CAM_25D_PARAM_LIMITS.stepoverPct.min}, ${CAM_25D_PARAM_LIMITS.stepoverPct.max}]%`);
  }
  if (stockHeightMm !== null && stockHeightMm !== undefined && Number.isFinite(stockHeightMm) && stockHeightMm > 0 && depth > stockHeightMm + 1e-6) {
    limitViolations.push(`Cut depth ${depth.toFixed(1)} mm exceeds stock thickness ${stockHeightMm.toFixed(1)} mm`);
  }

  const dia = Math.max(CAM_25D_PARAM_LIMITS.toolDiaMM.min, Math.min(CAM_25D_PARAM_LIMITS.toolDiaMM.max, Number.isFinite(input.toolDiaMM) ? input.toolDiaMM : 6));
  const flutes = Math.max(1, Math.min(8, Math.round(input.flutes)));
  const rpm = Math.max(CAM_25D_PARAM_LIMITS.spindleRpm.min, Math.min(CAM_25D_PARAM_LIMITS.spindleRpm.max, Math.round(Number.isFinite(input.spindleRpm) ? input.spindleRpm : 12000)));
  const feed = Math.max(CAM_25D_PARAM_LIMITS.feedMMPerMin.min, Math.min(CAM_25D_PARAM_LIMITS.feedMMPerMin.max, Math.round(Number.isFinite(input.feedMMPerMin) ? input.feedMMPerMin : 1800)));
  const stepdown = Math.max(CAM_25D_PARAM_LIMITS.stepdownMM.min, Math.min(depth, Number.isFinite(input.stepdownMM) ? input.stepdownMM : 2.5));
  const stepoverRatio = Math.max(CAM_25D_PARAM_LIMITS.stepoverPct.min / 100, Math.min(CAM_25D_PARAM_LIMITS.stepoverPct.max / 100, (Number.isFinite(input.stepoverPct) ? input.stepoverPct : 45) / 100));

  const contour: readonly CamXY2D[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];

  const machinableHoles: CamDocHoleFeature[] =
    input.presetId === 'active-doc-contour'
      ? detectedHoles.filter((hole) => hole.diameterMM > dia + 1e-6)
      : [];
  const skippedHoles: CamDocHoleFeature[] =
    input.presetId === 'active-doc-contour'
      ? detectedHoles.filter((hole) => hole.diameterMM <= dia + 1e-6)
      : [];
  const skippedHolesWarning: string | null =
    skippedHoles.length > 0
      ? (() => {
          const minSkippedDia = Math.min(...skippedHoles.map((hole) => hole.diameterMM));
          const recDia = Math.max(1, +(minSkippedDia - 1).toFixed(1));
          return studioT(resolvedLocale, 'cam25d.holesSkippedWarning', {
            count: skippedHoles.length,
            minDia: minSkippedDia.toFixed(1),
            toolDia: dia.toFixed(1),
            recDia: recDia.toFixed(1),
          });
        })()
      : null;

  try {
    const tool = {
      number: 1,
      kind: 'flat-endmill' as const,
      diameterMM: dia,
      flutes,
      fluteLengthMM: Math.max(depth + 6, dia * 3),
    };
    const cutParams = {
      spindleRpm: rpm,
      feedRateMMPerMin: feed,
      plungeRateMMPerMin: Math.round(feed * 0.3),
      safeZMM: 12,
      retractZMM: 4,
      stepdownMM: stepdown,
      stepoverRatio,
    };

    const toolpath =
      preset.opKind === 'pocket'
        ? generatePocketToolpath2D(tool, cutParams, {
            boundary: contour,
            topZMM: 0,
            bottomZMM: -depth,
            finishPerimeter: true,
          })
        : generateProfileToolpath2D(tool, cutParams, {
            contour,
            topZMM: 0,
            bottomZMM: -depth,
            side: 'outside',
            cutDirection: 'climb',
          });

    if (toolpath.moves.length === 0) {
      const minFeature = Math.min(w, h);
      return {
        valid: false,
        error: studioT(resolvedLocale, 'cam25d.toolTooLargeError', {
          toolDia: dia.toFixed(1),
          minFeature: minFeature.toFixed(1),
        }),
        programName,
        toolpath: null,
        toolpaths: [],
        gcode: '',
        gcodeLines: 0,
        previewArtifact: null,
        buildReleaseArtifact: () => emitStudioGatedGCode({ toolpaths: [], dialect: input.dialect, programName, mode: 'release' }),
        buildBypassArtifact: bypass => emitStudioGatedGCode({ toolpaths: [], dialect: input.dialect, programName, mode: 'release', bypass }),
        chipLoadMM: computeChipLoadMM(feed, rpm, flutes),
        surfaceSpeedMPerMin: computeSurfaceSpeedMPerMin(dia, rpm),
        contourXY: contour,
        detectedHoles,
        machinableHoles,
        skippedHoles,
        skippedHolesWarning,
        svgSegments: [],
        boundsMM: [-6, -6, w + 6, h + 6],
        limitViolations,
      };
    }

    const toolpaths: CamToolpath[] = [toolpath];

    // Include machinable internal B-Rep holes when machining the active viewport solid (#1423, #1676, #1827).
    // All `machinableHoles` satisfy `hole.diameterMM > dia`, so we MUST interpolate them with helical boring
    // (`OP: helix-bore`, orbit radius `R = (holeD - toolD) / 2`) using the active flat endmill rather than
    // plunging an undersize `OP: drill` pass (#1827). This cuts the exact target diameter on both GRBL and Fanuc
    // without requiring an ATC tool change or producing an undersized bore.
    if (input.presetId === 'active-doc-contour' && machinableHoles.length > 0) {
      const holesByDepth = new Map<number, CamDocHoleFeature[]>();
      for (const hole of machinableHoles) {
        const clampedDepth = Math.max(2, Math.min(depth, Number(hole.depthMM.toFixed(3))));
        const bucket = holesByDepth.get(clampedDepth);
        if (bucket) bucket.push(hole);
        else holesByDepth.set(clampedDepth, [hole]);
      }
      const helixPitch = Math.max(0.5, Math.min(stepdown, dia * 0.25));
      for (const [groupDepth, groupHoles] of holesByDepth.entries()) {
        const helixPath = generateHelixBoreToolpath(tool, cutParams, {
          holes: groupHoles.map((hole) => ({
            center: [hole.relX, hole.relY] as CamXY2D,
            diameterMM: hole.diameterMM,
          })),
          topZMM: 0,
          bottomZMM: -groupDepth,
          pitchMM: helixPitch,
          segmentsPerTurn: 24,
          cutDirection: 'climb',
          finishFloorPass: true,
        });
        toolpaths.push(helixPath);
      }
    }

    const stock = {
      minX: -dia,
      minY: -dia,
      maxX: w + dia,
      maxY: h + dia,
      stockTopZMM: 0,
      stockBottomZMM: -depth - 2,
      nx: 32,
      ny: 24,
    };
    const clearance = { clearanceMarginMM: 0.25, flagDiagonalRapidDescent: false };
    const previewArtifact = emitStudioGatedGCode({
      toolpaths,
      dialect: input.dialect,
      programName,
      includeComments: true,
      mode: 'preview',
    });
    const gcode = previewArtifact.gcode;
    const buildReleaseArtifact = () => {
      if (limitViolations.length > 0) {
        throw new StudioGcodeGateRefusalError(
          'CAM_GCODE_RELEASE_REFUSED',
          limitViolations.join('; '),
          limitViolations,
        );
      }
      return emitStudioGatedGCode({
        toolpaths,
        dialect: input.dialect,
        programName,
        includeComments: true,
        mode: 'release',
        stock,
        clearance,
      });
    };
    const buildBypassArtifact = (bypass: { reason: string; actor?: string }) =>
      emitStudioGatedGCode({
        toolpaths,
        dialect: input.dialect,
        programName,
        includeComments: true,
        mode: 'release',
        bypass,
      });

    // Extract XY segments across all generated operations for clean, fast SVG rendering
    const segments: CamSvgSegment[] = [];
    let minX = 0;
    let minY = 0;
    let maxX = w;
    let maxY = h;
    for (const tp of toolpaths) {
      for (let i = 1; i < tp.moves.length && segments.length < 600; i++) {
        const prev = tp.moves[i - 1];
        const cur = tp.moves[i];
        if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 0.05) continue;
        if (cur.x < minX) minX = cur.x;
        if (cur.y < minY) minY = cur.y;
        if (cur.x > maxX) maxX = cur.x;
        if (cur.y > maxY) maxY = cur.y;
        segments.push({
          x1: prev.x,
          y1: prev.y,
          x2: cur.x,
          y2: cur.y,
          kind: cur.kind === 'rapid' ? 'rapid' : 'feed',
        });
      }
    }

    return {
      valid: true,
      error: null,
      programName,
      toolpath,
      toolpaths,
      gcode,
      gcodeLines: splitGcodeLines(gcode).length,
      previewArtifact,
      buildReleaseArtifact,
      buildBypassArtifact,
      chipLoadMM: computeChipLoadMM(feed, rpm, flutes),
      surfaceSpeedMPerMin: computeSurfaceSpeedMPerMin(dia, rpm),
      contourXY: contour,
      detectedHoles,
      machinableHoles,
      skippedHoles,
      skippedHolesWarning,
      svgSegments: segments,
      boundsMM: [minX - 6, minY - 6, maxX + 6, maxY + 6],
      limitViolations,
    };
  } catch (err) {
    const isToolTooLarge =
      (err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'TOOL_TOO_LARGE') ||
      (err instanceof Error && /too\s+small\s+for\s+tool|tool.*too\s+large/i.test(err.message));
    const minFeature =
      skippedHoles.length > 0
        ? Math.min(...skippedHoles.map((hole) => hole.diameterMM))
        : Math.min(w, h);
    return {
      valid: false,
      error: isToolTooLarge
        ? studioT(resolvedLocale, 'cam25d.toolTooLargeError', {
            toolDia: dia.toFixed(1),
            minFeature: minFeature.toFixed(1),
          })
        : formatWorkspaceError(err, 'cam-25d', resolvedLocale),
      programName,
      toolpath: null,
      toolpaths: [],
      gcode: '',
      gcodeLines: 0,
      previewArtifact: null,
      buildReleaseArtifact: () => emitStudioGatedGCode({ toolpaths: [], dialect: input.dialect, programName, mode: 'release' }),
      buildBypassArtifact: bypass => emitStudioGatedGCode({ toolpaths: [], dialect: input.dialect, programName, mode: 'release', bypass }),
      chipLoadMM: computeChipLoadMM(feed, rpm, flutes),
      surfaceSpeedMPerMin: computeSurfaceSpeedMPerMin(dia, rpm),
      contourXY: contour,
      detectedHoles,
      machinableHoles,
      skippedHoles,
      skippedHolesWarning,
      svgSegments: [],
      boundsMM: [-6, -6, w + 6, h + 6],
      limitViolations,
    };
  }
}
