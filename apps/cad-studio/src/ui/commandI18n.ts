import type { Command } from '@barocss/cad-model/app';
import { ribbonShortLabel } from '../app/designRibbonDomains';
import { summarizeCommandHint } from '../app/commandPrereq';
import type { StudioTranslateFn } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

/** Single source of truth for localized command labels (used by both Ribbon tiles and ToolButton data-tips). */
export const CMD_LABEL_I18N_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  sketch: 'cmd.sketch',
  sketch3d: 'cmd.sketch3d',
  'project-to-sketch': 'cmd.projectToSketch',
  'sketch-at-midpoint': 'cmd.sketchAtMidpoint',
  extrude: 'cmd.extrude',
  'thin-extrude': 'cmd.thinExtrude',
  revolve: 'cmd.revolve',
  'sweep-curve': 'cmd.sweep',
  sweep: 'cmd.sweep',
  loft: 'cmd.loft',
  'smooth-turn': 'cmd.smoothTurn',
  'ruled-turn': 'cmd.ruledTurn',
  fillet: 'cmd.fillet',
  'face-fillet': 'cmd.faceFillet',
  'full-round': 'cmd.fullRound',
  chamfer: 'cmd.chamfer',
  shell: 'cmd.shell',
  hole: 'cmd.hole',
  pipe: 'cmd.pipe',
  split: 'cmd.split',
  'offset-face': 'cmd.face',
  'replace-face': 'cmd.replaceFace',
  'transform-face': 'cmd.transformFace',
  'delete-face': 'cmd.deleteFace',
  'pivot-face': 'cmd.pivotFace',
  'split-face': 'cmd.splitFace',
  defeature: 'cmd.defeature',
  'split-line': 'cmd.splitLine',
  'remove-history': 'cmd.removeHistory',
  'face-thread': 'cmd.thread',
  'face-dome': 'cmd.dome',
  'face-knurl': 'cmd.knurl',
  move: 'cmd.move',
  rotate: 'cmd.rotate',
  scale: 'cmd.scale',
  align: 'cmd.align',
  distribute: 'cmd.distribute',
  'snap-move': 'cmd.snapMove',
  'center-between-faces': 'cmd.centerBetweenFaces',
  'place-on-face': 'cmd.placeOnFace',
  mirror: 'cmd.mirror',
  pattern: 'cmd.pattern',
  draft: 'cmd.draft',
  boolean: 'cmd.boolean',
  combine: 'cmd.boolean',
  offset: 'cmd.offset',
  rib: 'cmd.rib',
  section: 'cmd.section',
  measure: 'cmd.measure',
  mate: 'cmd.mate',
  explode: 'cmd.explode',
  interference: 'cmd.interference',
});

/** Tooltip-specific label override where the tile shows a shorter label than the full command name. */
export const CMD_TOOLTIP_LABEL_I18N_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  'offset-face': 'cmd.offsetFace',
});

/** Localized rich tooltip descriptions for core Ribbon commands. */
export const CMD_HINT_I18N_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  sketch: 'tooltip.sketch',
  extrude: 'tooltip.extrude',
  loft: 'tooltip.loft',
  revolve: 'tooltip.revolve',
  'sweep-curve': 'tooltip.sweep',
  sweep: 'tooltip.sweep',
  hole: 'tooltip.hole',
  pipe: 'tooltip.pipe',
  fillet: 'tooltip.fillet',
  chamfer: 'tooltip.chamfer',
  shell: 'tooltip.shell',
  draft: 'tooltip.draft',
  split: 'tooltip.split',
  'offset-face': 'tooltip.offsetFace',
  'face-thread': 'tooltip.thread',
  'face-dome': 'tooltip.dome',
  'face-knurl': 'tooltip.knurl',
  move: 'tooltip.move',
});

export function localizedRibbonLabel(c: Command, t: StudioTranslateFn): string {
  const key = CMD_LABEL_I18N_KEY[c.id];
  return key ? t(key) : ribbonShortLabel(c);
}

export function localizedCommandTooltipLabel(c: Command, t: StudioTranslateFn): string {
  const key = CMD_TOOLTIP_LABEL_I18N_KEY[c.id] ?? CMD_LABEL_I18N_KEY[c.id];
  return key ? t(key) : c.label;
}

export function localizedCommandTooltipDesc(c: Command, t: StudioTranslateFn, helpText?: string): string | undefined {
  if (helpText) return helpText;
  const key = CMD_HINT_I18N_KEY[c.id];
  return key ? t(key) : summarizeCommandHint(c.hint);
}
