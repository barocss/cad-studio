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
 * Post-processes the generated nailboard SVG so:
 * 1. Branch connector tag boxes (e.g. `J1_HV`) never overlap the top summary header strip (`y=20`, #1502).
 * 2. Lower branch connector boxes (e.g. `J3_NTC`) never clip at the bottom or right edge of the viewBox (#1883).
 * 3. Branch wire labels (`BR-PWR`, `BR-CAN`, `BR-ENC`) are offset clear of the diagonal wires with a high-contrast halo (#1883).
 * 4. Secondary footer/label text meets crisp contrast on the `#0f172a` dark canvas (#1883).
 */
export function fixNailboardSvgHeaderClearance(svg: string): string {
  if (!svg || !svg.includes('<svg')) return svg;
  const vbMatch = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
  if (!vbMatch) return svg;
  const vbW = Number(vbMatch[1]);
  const vbH = Number(vbMatch[2]);
  if (!Number.isFinite(vbW) || !Number.isFinite(vbH)) return svg;

  const headerRe = /(<text\b[^>]*\by="20"[^>]*>[\s\S]*?<\/text>)/;
  const headerMatch = headerRe.exec(svg);
  if (!headerMatch) return svg;

  const headerEnd = headerMatch.index + headerMatch[0].length;
  const beforeBody = svg.slice(0, headerEnd);
  const rest = svg.slice(headerEnd);

  // Extract optional dashed frame rect immediately after header so we can resize it to the final bounds.
  const frameRe = /^\s*(<rect\b[^>]*\bstroke-dasharray="[^"]*"[^>]*\/>)/;
  const frameMatch = frameRe.exec(rest);
  const afterFrame = frameMatch ? rest.slice(frameMatch[0].length) : rest;

  // Extract trailing footer text (e.g. `<text x="14" y="242" ...>...</text></svg>`)
  const footerRe = /(<text\b[^>]*\by="(\d+(?:\.\d+)?)"[^>]*>[^<]*<\/text>)\s*<\/svg>\s*$/;
  const footerMatch = footerRe.exec(afterFrame);
  let body = footerMatch ? afterFrame.slice(0, footerMatch.index) : afterFrame.replace(/<\/svg>\s*$/, '');
  const footerText = footerMatch ? footerMatch[1] : '';

  // Offset wire branch labels away from their diagonal wire lines and boost contrast with a dark halo.
  // Branch markup order from generator: <line .../> <rect .../> <text>connector</text> <text fill="#cbd5e1">branchId ...</text>
  let branchIdx = 0;
  body = body.replace(
    /(<line\b[^>]*\bx1="(-?\d+(?:\.\d+)?)"[^>]*\by1="(-?\d+(?:\.\d+)?)"[^>]*\bx2="(-?\d+(?:\.\d+)?)"[^>]*\by2="(-?\d+(?:\.\d+)?)"[^>]*\/>)([\s\S]*?)(<text\b[^>]*\bx="(-?\d+(?:\.\d+)?)"[^>]*\by="(-?\d+(?:\.\d+)?)"[^>]*\bfill="#cbd5e1"[^>]*>)([\s\S]*?<\/text>)/g,
    (_full, lineTag: string, _x1: string, y1Str: string, _x2: string, y2Str: string, middle: string, textOpen: string, txStr: string, tyStr: string, textRest: string) => {
      const y1 = Number(y1Str);
      const y2 = Number(y2Str);
      const tx = Number(txStr);
      const ty = Number(tyStr);
      branchIdx += 1;
      // Place label well clear of the wire: above for upward/horizontal branches, below for downward branches.
      const dy = y2 - y1;
      const offsetY = dy > 10 ? 18 : dy < -10 ? -12 : (branchIdx % 2 === 0 ? 15 : -11);
      const newTy = Number.isFinite(ty) ? Number((ty + offsetY).toFixed(1)) : ty;
      const newTx = Number.isFinite(tx) ? Number((tx + (dy > 10 ? -10 : dy < -10 ? -6 : 0)).toFixed(1)) : tx;
      const boostedOpen = textOpen
        .replace(/\bx="-?\d+(?:\.\d+)?"/, `x="${newTx}"`)
        .replace(/\by="-?\d+(?:\.\d+)?"/, `y="${newTy}"`)
        .replace(/\bfill="#cbd5e1"/, 'fill="#f1f5f9" stroke="#0f172a" stroke-width="3" paint-order="stroke"');
      return `${lineTag}${middle}${boostedOpen}${textRest}`;
    },
  );

  // Scan exact bounding box (minY, maxY, maxX) across all diagram elements in `body`.
  let minBodyY = Infinity;
  let maxBodyY = -Infinity;
  let maxBodyX = -Infinity;

  const rectRe = /<rect\b([^>]*)\/>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rectRe.exec(body)) !== null) {
    const attrs = rm[1]!;
    const x = Number(/\bx="(-?\d+(?:\.\d+)?)"/.exec(attrs)?.[1] ?? NaN);
    const y = Number(/\by="(-?\d+(?:\.\d+)?)"/.exec(attrs)?.[1] ?? NaN);
    const w = Number(/\bwidth="(-?\d+(?:\.\d+)?)"/.exec(attrs)?.[1] ?? 0);
    const h = Number(/\bheight="(-?\d+(?:\.\d+)?)"/.exec(attrs)?.[1] ?? 0);
    if (Number.isFinite(y)) {
      if (y < minBodyY) minBodyY = y;
      if (y + h > maxBodyY) maxBodyY = y + h;
    }
    if (Number.isFinite(x) && x + w > maxBodyX) maxBodyX = x + w;
  }

  const coordYRe = /\b(?:y|y1|y2|cy)="(-?\d+(?:\.\d+)?)"/g;
  let ym: RegExpExecArray | null;
  while ((ym = coordYRe.exec(body)) !== null) {
    const val = Number(ym[1]);
    if (!Number.isFinite(val)) continue;
    if (val < minBodyY) minBodyY = val;
    if (val + 10 > maxBodyY) maxBodyY = val + 10;
  }

  const coordXRe = /\b(?:x|x1|x2|cx)="(-?\d+(?:\.\d+)?)"/g;
  let xm: RegExpExecArray | null;
  while ((xm = coordXRe.exec(body)) !== null) {
    const val = Number(xm[1]);
    if (Number.isFinite(val) && val + 24 > maxBodyX) maxBodyX = val + 24;
  }

  // Require at least 26px separation below header baseline y=20 -> minBodyY >= 46.
  const targetMinY = 46;
  const shiftY = Number.isFinite(minBodyY) && minBodyY < targetMinY ? Math.ceil(targetMinY - minBodyY) : 0;
  const shiftedMaxY = Number.isFinite(maxBodyY) ? maxBodyY + shiftY : vbH - 26;
  const nextW = Math.max(vbW, Number.isFinite(maxBodyX) ? Math.ceil(maxBodyX + 16) : vbW);
  const nextH = Math.max(vbH + shiftY, Math.ceil(shiftedMaxY + 34));

  const updatedBefore = beforeBody.replace(
    /viewBox="0 0 \d+(?:\.\d+)? \d+(?:\.\d+)?"/,
    `viewBox="0 0 ${nextW} ${nextH}"`,
  );
  const updatedFrame = frameMatch
    ? frameMatch[1]!
        .replace(/\bwidth="\d+(?:\.\d+)?"/, `width="${nextW - 20}"`)
        .replace(/\bheight="\d+(?:\.\d+)?"/, `height="${Math.max(80, nextH - 56)}"`)
    : '';
  const updatedFooter = footerText
    ? footerText
        .replace(/\by="(\d+(?:\.\d+)?)"/, `y="${nextH - 10}"`)
        .replace(/\bfill="#94a3b8"/, 'fill="#cbd5e1"')
    : '';
  const bodyWrapped = shiftY > 0 ? `<g transform="translate(0,${shiftY})">${body}</g>` : body;
  return `${updatedBefore}${updatedFrame}${bodyWrapped}${updatedFooter}</svg>`;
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
