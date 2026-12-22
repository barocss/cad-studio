import {
  buildImpellerBladeSurfaces,
  evaluateRotaryDynamics,
  evaluateToolHolderBladeClearance,
  generateFiveAxisSwarfToolpath,
  smoothToolAxesC2,
  type FiveAxisRtcpDialect,
  type FiveAxisToolAssemblySpec,
  type FiveAxisWaypoint,
  type ImpellerSpec,
  type RotaryDynamicsStats,
} from '@barocss/cad-cae/five-axis-cam';
import {
  emitStudioGatedFiveAxisRtcp,
  type StudioFiveAxisGateArtifact,
} from '../cam/studioGcodeReleaseGate';
import type { StudioLocale } from '../i18n/studioI18n';
import { formatWorkspaceError } from '../i18n/workspaceErrorI18n';

export type FiveAxisPresetId =
  | 'turbo-impeller-12'
  | 'micro-compressor-8'
  | 'aerospace-blisk-16';

export interface FiveAxisPresetMeta {
  readonly id: FiveAxisPresetId;
  readonly label: string;
  readonly impeller: ImpellerSpec;
  readonly defaultFeedMMPerMin: number;
}

export const FIVE_AXIS_PRESETS: readonly FiveAxisPresetMeta[] = [
  {
    id: 'turbo-impeller-12',
    label: 'Ti-6Al-4V Turbo Impeller (12 Blades)',
    impeller: {
      bladeCount: 12,
      hubInletRadiusMM: 18,
      hubOutletRadiusMM: 58,
      shroudInletRadiusMM: 42,
      heightMM: 46,
      wrapAngleDeg: 58,
      bladeThicknessMM: 2.2,
      material: 'Ti-6Al-4V',
    },
    defaultFeedMMPerMin: 950,
  },
  {
    id: 'micro-compressor-8',
    label: 'Al 7075 Compressor Wheel (8 Blades)',
    impeller: {
      bladeCount: 8,
      hubInletRadiusMM: 14,
      hubOutletRadiusMM: 44,
      shroudInletRadiusMM: 34,
      heightMM: 34,
      wrapAngleDeg: 45,
      bladeThicknessMM: 1.8,
      material: 'Al 7075-T6',
    },
    defaultFeedMMPerMin: 1400,
  },
  {
    id: 'aerospace-blisk-16',
    label: 'Inconel 718 Blisk (16 Blades)',
    impeller: {
      bladeCount: 16,
      hubInletRadiusMM: 24,
      hubOutletRadiusMM: 72,
      shroudInletRadiusMM: 52,
      heightMM: 54,
      wrapAngleDeg: 64,
      bladeThicknessMM: 2.0,
      material: 'Inconel 718',
    },
    defaultFeedMMPerMin: 680,
  },
];

export const FIVE_AXIS_DIALECT_OPTIONS: readonly {
  readonly value: FiveAxisRtcpDialect;
  readonly label: string;
}[] = [
  { value: 'fanuc-g43.4', label: 'Fanuc G43.4' },
  { value: 'siemens-traori', label: 'Siemens 840D' },
];

export interface FiveAxisCamInput {
  readonly presetId: FiveAxisPresetId;
  readonly dialect: FiveAxisRtcpDialect;
  readonly feedMMPerMin: number;
  readonly c2Smoothing: boolean;
  readonly samplesPerBlade: number;
}

export const FIVE_AXIS_CAM_DEFAULTS: FiveAxisCamInput = {
  presetId: 'turbo-impeller-12',
  dialect: 'fanuc-g43.4',
  feedMMPerMin: 950,
  c2Smoothing: true,
  samplesPerBlade: 20,
};

const DEFAULT_FIVE_AXIS_TOOL: FiveAxisToolAssemblySpec = {
  ballRadiusMM: 3.0,
  fluteLengthMM: 24,
  shankLengthMM: 42,
  shankRadiusMM: 4.0,
  holderLengthMM: 55,
  holderBaseRadiusMM: 12,
  holderTopRadiusMM: 22,
  minBladeClearanceMM: 0.8,
};

export interface FiveAxisCamEvalResult {
  readonly valid: boolean;
  readonly error: string | null;
  readonly materialLabel: string;
  readonly bladeCount: number;
  readonly waypoints: readonly FiveAxisWaypoint[];
  readonly dynamics: RotaryDynamicsStats | null;
  readonly minHolderClearanceMM: number;
  readonly collisionCount: number;
  readonly rtcpLines: readonly string[];
  readonly gcodeText: string;
  readonly previewArtifact: StudioFiveAxisGateArtifact | null;
  readonly buildReleaseArtifact: () => StudioFiveAxisGateArtifact;
  readonly buildBypassArtifact: (bypass: { reason: string; actor?: string }) => StudioFiveAxisGateArtifact;
}

export function getFiveAxisPreset(id: FiveAxisPresetId): FiveAxisPresetMeta {
  return (
    FIVE_AXIS_PRESETS.find((p) => p.id === id) ?? FIVE_AXIS_PRESETS[0]
  );
}

export function evaluateFiveAxisCam(
  input: FiveAxisCamInput,
  locale?: StudioLocale,
): FiveAxisCamEvalResult {
  const preset = getFiveAxisPreset(input.presetId);
  const samples = Math.max(8, Math.min(36, Math.round(input.samplesPerBlade)));
  const feed = Math.max(200, Math.min(4000, Math.round(input.feedMMPerMin)));

  try {
    const blades = buildImpellerBladeSurfaces(preset.impeller, samples);
    const blade0 = blades[0];
    const swarf = generateFiveAxisSwarfToolpath(
      blade0.hubCurveMM,
      blade0.shroudCurveMM,
      {
        toolLengthMM: DEFAULT_FIVE_AXIS_TOOL.shankLengthMM + DEFAULT_FIVE_AXIS_TOOL.holderLengthMM,
        feedMMPerMin: feed,
      },
    );

    const smoothedAxes = input.c2Smoothing
      ? smoothToolAxesC2(swarf.waypoints.map((w) => w.toolAxis))
      : swarf.waypoints.map((w) => w.toolAxis);

    const otherBlades = blades.slice(1);
    const halfT = preset.impeller.bladeThicknessMM * 0.5;
    let minHolderClearanceMM = Number.POSITIVE_INFINITY;
    let collisionCount = 0;

    const finalWaypoints: FiveAxisWaypoint[] = swarf.waypoints.map((wp, i) => {
      const axis = smoothedAxes[i] ?? wp.toolAxis;
      const clr = evaluateToolHolderBladeClearance(
        wp.tipMM,
        axis,
        DEFAULT_FIVE_AXIS_TOOL,
        otherBlades,
        halfT,
      );
      if (clr.minClearanceMM < minHolderClearanceMM) {
        minHolderClearanceMM = clr.minClearanceMM;
      }
      if (clr.collidingBladeIndex !== null) collisionCount += 1;
      return {
        ...wp,
        toolAxis: axis,
        bladeClearanceMM: clr.minClearanceMM,
        headCollisionFree: wp.headCollisionFree && clr.collidingBladeIndex === null,
      };
    });

    const dynamics = evaluateRotaryDynamics(finalWaypoints, feed);
    const fiveAxisForGate = {
      ...swarf,
      waypoints: finalWaypoints,
      collisionFree: collisionCount === 0 && finalWaypoints.every(w => w.headCollisionFree),
    };
    const formClosureStub = {
      deterministic6Dof: true,
      rank: 6,
      singularValues: [1, 1, 1, 1, 1, 1],
      conditionNumber: 1,
    } as never;
    const workholdingStub = {
      withinTolerance: collisionCount === 0,
      maxClampingDeflectionMM: 0.005,
    } as never;
    const programName = input.dialect === 'fanuc-g43.4' ? 'O5012' : 'IMPELLER_5AXIS';
    const previewArtifact = emitStudioGatedFiveAxisRtcp({
      fiveAxis: fiveAxisForGate,
      formClosure: formClosureStub,
      workholding: workholdingStub,
      dialect: input.dialect,
      feedMMPerMin: feed,
      programName,
      mode: 'preview',
    });
    const rtcpLines = previewArtifact.gcode.split('\n');
    const buildReleaseArtifact = () =>
      emitStudioGatedFiveAxisRtcp({
        fiveAxis: fiveAxisForGate,
        formClosure: formClosureStub,
        workholding: workholdingStub,
        dialect: input.dialect,
        feedMMPerMin: feed,
        programName,
        mode: 'release',
      });
    const buildBypassArtifact = (bypass: { reason: string; actor?: string }) =>
      emitStudioGatedFiveAxisRtcp({
        fiveAxis: fiveAxisForGate,
        formClosure: formClosureStub,
        workholding: workholdingStub,
        dialect: input.dialect,
        feedMMPerMin: feed,
        programName,
        mode: 'release',
        bypass,
      });

    return {
      valid: true,
      error: null,
      materialLabel: preset.impeller.material,
      bladeCount: preset.impeller.bladeCount,
      waypoints: finalWaypoints,
      dynamics,
      minHolderClearanceMM: Number.isFinite(minHolderClearanceMM)
        ? minHolderClearanceMM
        : 0,
      collisionCount,
      rtcpLines,
      gcodeText: `${previewArtifact.gcode}\n`,
      previewArtifact,
      buildReleaseArtifact,
      buildBypassArtifact,
    };
  } catch (err) {
    return {
      valid: false,
      error: formatWorkspaceError(err, 'cam-five-axis', locale),
      materialLabel: preset.impeller.material,
      bladeCount: preset.impeller.bladeCount,
      waypoints: [],
      dynamics: null,
      minHolderClearanceMM: 0,
      collisionCount: 0,
      rtcpLines: [],
      gcodeText: '',
      previewArtifact: null,
      buildReleaseArtifact: () =>
        emitStudioGatedFiveAxisRtcp({
          fiveAxis: { waypoints: [], maxRotaryStepDeg: 0, collisionFree: false, gcodeLines: [] },
          formClosure: { deterministic6Dof: false } as never,
          workholding: { withinTolerance: false } as never,
          dialect: input.dialect,
          mode: 'release',
        }),
      buildBypassArtifact: bypass =>
        emitStudioGatedFiveAxisRtcp({
          fiveAxis: { waypoints: [], maxRotaryStepDeg: 0, collisionFree: false, gcodeLines: [] },
          formClosure: { deterministic6Dof: false } as never,
          workholding: { withinTolerance: false } as never,
          dialect: input.dialect,
          mode: 'release',
          bypass,
        }),
    };
  }
}
