import type { Command } from '@barocss/cad-model/app';
import type { ParametricSketchProfileKind } from '@barocss/cad-model/sketch';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

const PALETTE_OK = { ok: true as const };

export const SKETCH_PATTERN_2D_COMMAND_ID = 'sketch-pattern-2d';
export const SKETCH_EQUATION_CURVE_COMMAND_ID = 'sketch-equation-curve';
export const SKETCH_TRIM_COMMAND_ID = 'sketch-trim';
export const SKETCH_OFFSET_COMMAND_ID = 'sketch-offset';
export const SKETCH_PARAMETRIC_PROFILE_COMMAND_PREFIX = 'sketch-parametric-';

export const SKETCH_OPEN_MODIFY_PILL_EVENT = 'barocss:sketch-open-modify-pill';
export const SKETCH_OPEN_PARAMETRIC_PROFILE_EVENT = 'barocss:sketch-open-parametric-profile';

const PARAMETRIC_PALETTE_SPECS: readonly {
  readonly kind: ParametricSketchProfileKind;
  readonly labelKey:
    | 'sketch.parametricProfile.kind.involute-gear'
    | 'sketch.parametricProfile.kind.bolt-circle'
    | 'sketch.parametricProfile.kind.keyway-shaft'
    | 'sketch.parametricProfile.kind.hex-nut';
  readonly keywords: readonly string[];
}[] = Object.freeze([
  {
    kind: 'involute-gear',
    labelKey: 'sketch.parametricProfile.kind.involute-gear',
    keywords: ['gear', 'involute', 'involute gear', '2d gear', '2d involute gear', 'spur gear', '기어', '인벌류트', '2D 기어', '2D 인벌류트 기어', '치차'],
  },
  {
    kind: 'bolt-circle',
    labelKey: 'sketch.parametricProfile.kind.bolt-circle',
    keywords: ['bolt', 'bolt circle', 'pcd', '2d bolt circle', 'flange', '볼트', '볼트 서클', '볼트 원', '2D 볼트 서클', '피치원'],
  },
  {
    kind: 'keyway-shaft',
    labelKey: 'sketch.parametricProfile.kind.keyway-shaft',
    keywords: ['keyway', 'shaft', 'hub', 'din 6885', '2d keyway', '키홈', '샤프트', '축', '허브', '2D 키홈', '키홈 샤프트'],
  },
  {
    kind: 'hex-nut',
    labelKey: 'sketch.parametricProfile.kind.hex-nut',
    keywords: ['hex', 'hex nut', 'hexagon', 'nut', '2d hex nut', '육각', '너트', '육각 너트', '2D 육각 너트'],
  },
]);

/** Returns the parametric profile kind if `commandId` is a Sketch Mode parametric profile palette command. */
export function parametricProfileKindForCommandId(commandId: string): ParametricSketchProfileKind | null {
  if (!commandId.startsWith(SKETCH_PARAMETRIC_PROFILE_COMMAND_PREFIX)) return null;
  const kind = commandId.slice(SKETCH_PARAMETRIC_PROFILE_COMMAND_PREFIX.length);
  return PARAMETRIC_PALETTE_SPECS.some(item => item.kind === kind)
    ? (kind as ParametricSketchProfileKind)
    : null;
}

/**
 * Builds Sketch Mode Command Palette entries (`Equation Curve`, `Trim`, `Sketch Offset`,
 * `2D Pattern`, + standard 2D parametric profiles) so users can discover and launch them
 * directly via Ctrl+K / Cmd+K (#1892, #1874).
 */
export function createSketchModePaletteCommands(locale: StudioLocale, inSketch: boolean): readonly Command[] {
  const sketchModeOnlyAvailability = inSketch
    ? PALETTE_OK
    : { ok: false as const, reason: studioT(locale, 'palette.sketchModeOnlyReason') };

  const coreSketchTools: Command[] = [
    {
      id: SKETCH_EQUATION_CURVE_COMMAND_ID,
      label: studioT(locale, 'ribbon.sketchTool.equationCurve'),
      icon: 'cad-sk-equation',
      group: 'create',
      action: 'sketch',
      shortcut: 'U',
      keywords: [
        'equation',
        'equation curve',
        'formula',
        'parametric curve',
        '수식',
        '수식 곡선',
        '수식곡선',
        '방정식',
        '방정식 곡선',
      ].join(' '),
      available: () => sketchModeOnlyAvailability,
    },
    {
      id: SKETCH_TRIM_COMMAND_ID,
      label: studioT(locale, 'ribbon.sketchTool.trim'),
      icon: 'cad-trim',
      group: 'modify',
      action: 'sketch',
      shortcut: 'T',
      keywords: [
        'trim',
        'cut',
        'clip',
        'sketch trim',
        '자르기',
        '트림',
        '스케치 자르기',
      ].join(' '),
      available: () => sketchModeOnlyAvailability,
    },
    {
      id: SKETCH_OFFSET_COMMAND_ID,
      label: studioT(locale, 'sketch.modify.offset'),
      icon: 'cad-offset',
      group: 'modify',
      action: 'sketch',
      shortcut: 'O',
      keywords: [
        'offset',
        'sketch offset',
        'offset entities',
        'parallel',
        '오프셋',
        '스케치 오프셋',
        '평행 복사',
      ].join(' '),
      available: () => sketchModeOnlyAvailability,
    },
  ];

  if (!inSketch) return coreSketchTools;

  const patternCmd: Command = {
    id: SKETCH_PATTERN_2D_COMMAND_ID,
    label: studioT(locale, 'sketch.modify.pattern'),
    icon: 'pattern',
    group: 'modify',
    action: 'sketch',
    shortcut: '⇧G',
    keywords: [
      'pattern',
      '2d pattern',
      'linear pattern',
      'circular pattern',
      'associative pattern',
      '패턴',
      '2D 패턴',
      '선형 패턴',
      '원형 패턴',
      '연관 패턴',
    ].join(' '),
    available: () => PALETTE_OK,
  };

  const profileCmds: Command[] = PARAMETRIC_PALETTE_SPECS.map(spec => ({
    id: `${SKETCH_PARAMETRIC_PROFILE_COMMAND_PREFIX}${spec.kind}`,
    label: studioT(locale, spec.labelKey),
    icon: 'sketch',
    group: 'create',
    action: 'sketch',
    keywords: spec.keywords.join(' '),
    available: () => PALETTE_OK,
  }));

  return [...coreSketchTools, patternCmd, ...profileCmds];
}
