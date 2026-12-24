import {
  analyzePcbThermalPath,
  checkPcbEnclosureClearance,
  generateHarnessNailboardSvg,
  routeMultiBranchHarness3D,
  type EcadClearanceFinding,
  type EnclosureKeepoutBox,
  type HarnessBranchSpec,
  type MultiBranchHarnessReport,
  type PcbComponentBox,
  type ThermalViaPathResult,
} from '@barocss/cad-cae';

export type NailboardPresetId =
  | 'ev-inverter-loom'
  | 'robotics-effector'
  | 'avionic-bay';

export interface NailboardPresetSpec {
  readonly id: NailboardPresetId;
  readonly label: string;
  readonly harnessId: string;
  readonly spliceNodeMM: readonly [number, number, number];
  readonly branches: readonly HarnessBranchSpec[];
  readonly hotComp: PcbComponentBox;
}

export const NAILBOARD_PRESETS: readonly NailboardPresetSpec[] = [
  {
    id: 'ev-inverter-loom',
    label: 'EV Inverter 3-Branch Loom',
    harnessId: 'EV_INV_MAIN',
    spliceNodeMM: [35, 20, 8],
    branches: [
      {
        branchId: 'BR_PWR_HV',
        fromConnector: 'J0',
        toConnector: 'J1_HV',
        gaugeAwg: 12,
        colorHex: '#ef4444',
        waypoints: [
          [35, 20, 8],
          [85, 20, 8],
          [85, 58, 12],
          [115, 58, 12],
        ],
        outerDiameterMM: 4.5,
        minBendRadiusMM: 12,
        slackRatio: 0.06,
      },
      {
        branchId: 'BR_CAN_BUS',
        fromConnector: 'J0',
        toConnector: 'J2_CAN',
        gaugeAwg: 20,
        colorHex: '#38bdf8',
        waypoints: [
          [35, 20, 8],
          [60, 20, 8],
          [60, -18, 10],
          [105, -18, 10],
        ],
        outerDiameterMM: 2.6,
        minBendRadiusMM: 8,
        slackRatio: 0.05,
      },
      {
        branchId: 'BR_TEMP_SENSE',
        fromConnector: 'J0',
        toConnector: 'J3_NTC',
        gaugeAwg: 24,
        colorHex: '#22c55e',
        waypoints: [
          [35, 20, 8],
          [55, 42, 14],
          [92, 42, 14],
        ],
        outerDiameterMM: 2.0,
        minBendRadiusMM: 6,
        slackRatio: 0.05,
      },
    ],
    hotComp: {
      refDes: 'Q1_SIC',
      minMM: [20, 15, 1.6],
      maxMM: [34, 29, 7.6],
      powerW: 12,
      maxJunctionTempC: 115,
    },
  },
  {
    id: 'robotics-effector',
    label: 'Cobots Wrist Actuator Harness',
    harnessId: 'WRIST_ACT',
    spliceNodeMM: [20, 10, 6],
    branches: [
      {
        branchId: 'BR_MOTOR_24V',
        fromConnector: 'J0',
        toConnector: 'J1_MTR',
        gaugeAwg: 16,
        colorHex: '#f59e0b',
        waypoints: [
          [20, 10, 6],
          [62, 10, 6],
          [62, 34, 10],
          [96, 34, 10],
        ],
        outerDiameterMM: 3.4,
        minBendRadiusMM: 10,
        slackRatio: 0.08,
      },
      {
        branchId: 'BR_ENC_SPI',
        fromConnector: 'J0',
        toConnector: 'J2_ENC',
        gaugeAwg: 26,
        colorHex: '#38bdf8',
        waypoints: [
          [20, 10, 6],
          [48, -14, 8],
          [88, -14, 8],
        ],
        outerDiameterMM: 2.1,
        minBendRadiusMM: 6,
        slackRatio: 0.06,
      },
    ],
    hotComp: {
      refDes: 'U2_DRV',
      minMM: [14, 12, 1.6],
      maxMM: [26, 24, 6.2],
      powerW: 6.5,
      maxJunctionTempC: 105,
    },
  },
];

export interface EcadNailboardInput {
  readonly presetId: NailboardPresetId;
  readonly lidHeightMM: number;
  readonly minClearanceMM: number;
  readonly thermalVias: number;
  readonly ambientTempC: number;
}

export const ECAD_NAILBOARD_DEFAULTS: EcadNailboardInput = {
  presetId: 'ev-inverter-loom',
  lidHeightMM: 11.5,
  minClearanceMM: 1.5,
  thermalVias: 64,
  ambientTempC: 35,
};

export interface EcadNailboardEvalResult {
  readonly valid: boolean;
  readonly error: string | null;
  readonly harness: MultiBranchHarnessReport | null;
  readonly clearance: readonly EcadClearanceFinding[];
  readonly thermal: ThermalViaPathResult | null;
  readonly allClear: boolean;
  readonly nailboardSvg: string;
}

/**
 * Post-processes the generated nailboard SVG so branch connector tag boxes
 * (e.g. `J1_HV`) never overlap the top summary header strip (`y=20`, #1502).
 */
export function fixNailboardSvgHeaderClearance(svg: string): string {
  if (!svg || !svg.includes('<svg')) return svg;
  const vbMatch = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
  if (!vbMatch) return svg;
  const vbW = Number(vbMatch[1]);
  const vbH = Number(vbMatch[2]);
  if (!Number.isFinite(vbW) || !Number.isFinite(vbH)) return svg;

  // Locate the header text (`<text x="14" y="20"...>...</text>`) and footer text at bottom.
  // Any diagram elements after the header text that have y < 44 overlap the header strip.
  const headerRe = /(<text\b[^>]*\by="20"[^>]*>[\s\S]*?<\/text>)/;
  const headerMatch = headerRe.exec(svg);
  if (!headerMatch) return svg;

  const headerEnd = headerMatch.index + headerMatch[0].length;
  const beforeBody = svg.slice(0, headerEnd);
  const rest = svg.slice(headerEnd);

  // Extract trailing footer text (e.g. `<text x="14" y="242" ...>...</text></svg>`)
  const footerRe = /(<text\b[^>]*\by="(\d+(?:\.\d+)?)"[^>]*>[^<]*<\/text>)\s*<\/svg>\s*$/;
  const footerMatch = footerRe.exec(rest);
  const body = footerMatch ? rest.slice(0, footerMatch.index) : rest.replace(/<\/svg>\s*$/, '');
  const footerText = footerMatch ? footerMatch[1] : '';
  const footerY = footerMatch ? Number(footerMatch[2]) : vbH - 8;

  // Scan minimum Y across lines, rects, circles, and texts inside the diagram body
  let minBodyY = Infinity;
  const attrRe = /\b(?:y|y1|y2|cy)="(-?\d+(?:\.\d+)?)"/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(body)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val < minBodyY) minBodyY = val;
  }

  // Require at least 24px separation below header baseline y=20 -> minBodyY >= 44
  const targetMinY = 46;
  const shiftY = minBodyY < targetMinY ? Math.ceil(targetMinY - minBodyY) : 0;
  if (shiftY <= 0) return svg;

  const nextH = vbH + shiftY;
  const updatedBefore = beforeBody.replace(
    /viewBox="0 0 \d+(?:\.\d+)? \d+(?:\.\d+)?"/,
    `viewBox="0 0 ${vbW} ${nextH}"`,
  );
  const updatedFooter = footerText
    ? footerText.replace(/\by="(\d+(?:\.\d+)?)"/, `y="${footerY + shiftY}"`)
    : '';
  return `${updatedBefore}<g transform="translate(0,${shiftY})">${body}</g>${updatedFooter}</svg>`;
}

export function evaluateEcadNailboard(
  input: EcadNailboardInput,
): EcadNailboardEvalResult {
  const preset =
    NAILBOARD_PRESETS.find((p) => p.id === input.presetId) ??
    NAILBOARD_PRESETS[0];
  const lidZ = Math.max(6, Math.min(30, input.lidHeightMM));
  const minClr = Math.max(0.2, Math.min(8, input.minClearanceMM));
  const viaCount = Math.max(1, Math.min(64, Math.round(input.thermalVias)));
  const ambientTempC = Math.max(-10, Math.min(85, input.ambientTempC));

  try {
    const keepouts: readonly EnclosureKeepoutBox[] = [
      {
        id: 'TOP_LID',
        minMM: [0, 0, lidZ],
        maxMM: [120, 80, lidZ + 3],
      },
    ];
    const clearance = checkPcbEnclosureClearance(
      [preset.hotComp],
      keepouts,
      minClr,
    );
    const thermal = analyzePcbThermalPath(preset.hotComp, {
      ambientTempC,
      viaCount,
      pcbThicknessMM: 1.6,
      timThicknessMM: 0.8,
      timConductivityWPerMK: 3.5,
    });
    const harness = routeMultiBranchHarness3D(
      preset.harnessId,
      preset.spliceNodeMM,
      preset.branches,
      [],
      16,
    );
    const allClear = clearance.every((f) => f.pass);
    const minObsClr = clearance[0]?.clearanceMM ?? 0;
    const nailboardSvg = fixNailboardSvgHeaderClearance(
      generateHarnessNailboardSvg(harness, {
        clearanceSummary: `${allClear ? 'PASS' : 'CLASH'} (${minObsClr.toFixed(1)}mm)`,
        thermalSummary: `${preset.hotComp.refDes} ${thermal.estimatedTempC.toFixed(0)}C`,
      }),
    );

    return {
      valid: true,
      error: null,
      harness,
      clearance,
      thermal,
      allClear,
      nailboardSvg,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      harness: null,
      clearance: [],
      thermal: null,
      allClear: false,
      nailboardSvg: '',
    };
  }
}
