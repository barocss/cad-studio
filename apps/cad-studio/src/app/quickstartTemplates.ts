// First-60s Quickstart parametric starter templates & auto-surfaced canvas parameter slider helpers (#929).
// Every starter document builds valid, kernel-verified parametric B-Rep solids with named top-level parameters
// that immediately surface as tactile canvas sliders for zero-CLI onboarding.
import { emptyDoc, prefixDoc, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import type { PrintToleranceMode } from '../viewport/printSettings';

export type QuickstartCardId = 'nema17' | 'enclosure' | 'import' | 'blank-sketch';

export interface QuickstartCard {
  readonly id: QuickstartCardId;
  readonly title: string;
  readonly subtitle: string;
  readonly badge: string;
  readonly titleKey: StudioMessageKey;
  readonly subtitleKey: StudioMessageKey;
  readonly badgeKey: StudioMessageKey;
  readonly icon: string;
  readonly suggestedPrompt?: string;
}

export const QUICKSTART_CARDS: readonly QuickstartCard[] = [
  {
    id: 'nema17',
    title: 'NEMA-17 Motor Bracket',
    subtitle: 'Parametric mount plate with Ø22 pilot bore & 31 mm M3 pattern',
    badge: 'Parametric',
    titleKey: 'quickstart.card.nema17.title',
    subtitleKey: 'quickstart.card.nema17.sub',
    badgeKey: 'quickstart.card.nema17.badge',
    icon: 'build',
    suggestedPrompt: 'Add a 90° mounting flange with two M4 slots on the bottom edge of this NEMA-17 bracket.',
  },
  {
    id: 'enclosure',
    title: 'Sensor Board Enclosure',
    subtitle: 'Quick-Fit shelled housing with live size & wall sliders',
    badge: 'Quick-Fit',
    titleKey: 'quickstart.card.enclosure.title',
    subtitleKey: 'quickstart.card.enclosure.sub',
    badgeKey: 'quickstart.card.enclosure.badge',
    icon: 'deployed_code',
    suggestedPrompt: 'Add a USB-C cutout on the front wall and four corner standoffs inside the enclosure.',
  },
  {
    id: 'import',
    title: 'Import STEP / DXF / IGES',
    subtitle: 'Open or drop a 3D model, 2D DXF profile, or photo',
    badge: 'Drop file',
    titleKey: 'quickstart.card.import.title',
    subtitleKey: 'quickstart.card.import.sub',
    badgeKey: 'quickstart.card.import.badge',
    icon: 'file_open',
  },
  {
    id: 'blank-sketch',
    title: 'Blank Sketch',
    subtitle: 'Start on an empty XY sketch plane for manual modeling',
    badge: 'Manual CAD',
    titleKey: 'quickstart.card.blankSketch.title',
    subtitleKey: 'quickstart.card.blankSketch.sub',
    badgeKey: 'quickstart.card.blankSketch.badge',
    icon: 'draw',
  },
];

/** Returns the 4 Quickstart template cards localized for `locale` (`en` / `ko`) from JSON i18n (#1008). */
export function getLocalizedQuickstartCards(locale: StudioLocale): readonly QuickstartCard[] {
  return QUICKSTART_CARDS.map(card => ({
    ...card,
    title: studioT(locale, card.titleKey),
    subtitle: studioT(locale, card.subtitleKey),
    badge: studioT(locale, card.badgeKey),
  }));
}

/**
 * NEMA-17 Motor Bracket parametric starter document:
 * 48 × 48 × 5 mm mounting plate with parametric Ø22 pilot bore (radius 11 mm)
 * and four M3.5 clearance mounting holes on the standard 31 mm square NEMA-17 pattern.
 */
export function nema17BracketDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.parameters = {
    plate_width: 48,
    plate_height: 48,
    thickness: 5,
    pilot_radius: 11,
    bolt_radius: 1.75,
  };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'plate_width' }, { parameter: 'plate_height' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'thickness' } },
    { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [24, 24], radius: { parameter: 'pilot_radius' } },
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [8.5, 8.5], radius: { parameter: 'bolt_radius' }, pattern: { count: 4, about: [24, 24] } },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

/**
 * Sensor Board Enclosure Quick-Fit parametric starter document:
 * Shelled rectangular housing driven by live `width`, `depth`, `height`, and `wall` parameters.
 */
export function sensorEnclosureDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.parameters = {
    width: 64,
    depth: 44,
    height: 22,
    wall: 2.5,
  };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'width' }, { parameter: 'depth' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'height' } },
    {
      kind: 'shell',
      parent: { node: 1, side: 'solid' },
      open: ['n1.top'],
      thickness: { parameter: 'wall' },
    },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

const STARTER_SIGNATURE = JSON.stringify({ nodes: starterDoc().nodes, parameters: starterDoc().parameters });
const EMPTY_SIGNATURE = JSON.stringify({ nodes: emptyDoc().nodes, parameters: emptyDoc().parameters });

/** Whether the current document is still the untouched initial starter/empty workspace. */
export function isInitialStarterWorkspace(doc: StudioDoc): boolean {
  if (doc.instances?.length || doc.direct?.objects.length || doc.history?.length) return false;
  const sig = JSON.stringify({ nodes: doc.nodes, parameters: doc.parameters });
  return sig === STARTER_SIGNATURE || sig === EMPTY_SIGNATURE;
}

/** Returns top-level numeric parameter names that were newly created between `prev` and `next`. */
export function diffCreatedParameters(
  prev: Readonly<Record<string, number>> | undefined,
  next: Readonly<Record<string, number>> | undefined,
): string[] {
  if (!next) return [];
  const before = prev ?? {};
  return Object.keys(next).filter(name => typeof next[name] === 'number' && Number.isFinite(next[name]) && !(name in before));
}

export interface ParameterSliderBounds {
  min: number;
  max: number;
  step: number;
}

/** Infers display unit (`mm`, `°`, `×`, or unitless `''` for counts) from a CAD parameter name. */
export function parameterUnit(name: string): string {
  const n = name.trim();
  if (/^(count|num|qty|teeth|holes|copies|ribs|fins|blades|slots|rows|cols|steps|segments|sides|turns|bolts|n)\b|_(count|num|qty|teeth|holes|copies|ribs|fins|blades|slots|rows|cols|steps|segments|sides|turns|bolts|n)$/i.test(n)) return '';
  if (/(^|_)(angle|deg|degrees|tilt|draft|twist|taper|sweep_angle)$/i.test(n)) return '°';
  if (/(^|_)(ratio|factor|scale)$/i.test(n)) return '×';
  return 'mm';
}

function decimalAlignedStep(value: number, defaultStep: number): number {
  const scaled10 = value * 10;
  const hasTenths = Math.abs(scaled10 - Math.round(scaled10)) < 1e-6 && Math.abs(value - Math.round(value)) > 1e-6;
  if (hasTenths && defaultStep > 0.1) return 0.1;
  const scaled100 = value * 100;
  const hasHundredths = Math.abs(scaled100 - Math.round(scaled100)) < 1e-6 && Math.abs(scaled10 - Math.round(scaled10)) > 1e-6;
  if (hasHundredths && defaultStep > 0.05) return 0.05;
  return defaultStep;
}

function alignMinToStep(min: number, step: number): number {
  return Number((Math.floor(min / step) * step).toFixed(4));
}

/** Computes ergonomic tactile slider bounds `[min, max, step]` for a top-level numeric CAD parameter. */
export function sliderBoundsForParameter(name: string, value: number): ParameterSliderBounds {
  const lower = name.toLowerCase();
  if (!Number.isFinite(value)) return { min: 1, max: 100, step: 1 };
  if (lower.includes('wall') || lower.includes('thick') || lower.includes('fillet') || lower.includes('chamfer')) {
    const step = decimalAlignedStep(value, value <= 5 ? 0.25 : 0.5);
    const min = Math.max(step, alignMinToStep(Math.max(0.5, value * 0.4), step));
    const max = Math.max(value * 2.5, value + 4);
    return { min, max: Number(max.toFixed(2)), step };
  }
  if (lower.includes('radius') || lower.includes('bolt') || lower.includes('hole') || lower.includes('dia')) {
    const step = decimalAlignedStep(value, value < 5 ? 0.25 : 0.5);
    const min = Math.max(step, alignMinToStep(Math.max(0.5, value * 0.5), step));
    const max = Math.max(value * 2, value + 4);
    return { min, max: Number(max.toFixed(2)), step };
  }
  if (value > 0) {
    const step = decimalAlignedStep(value, value >= 20 ? 1 : 0.5);
    const min = Math.max(step, alignMinToStep(Math.max(1, value * 0.4), step));
    const max = Math.max(min + 10, Math.round(value * 2.2));
    return { min, max, step };
  }
  if (value < 0) {
    const step = decimalAlignedStep(value, 1);
    const span = Math.max(10, Math.abs(value));
    return { min: alignMinToStep(value - span, step), max: Math.round(value + span), step };
  }
  return { min: -50, max: 50, step: 1 };
}

/** Beginner-friendly verified PLA 3D printing starter templates (#2380). */
export type MakerStarterTemplateId = 'pla-adapter' | 'pla-desk-clip' | 'pla-utility-box';

export interface MakerStarterTemplate {
  readonly id: MakerStarterTemplateId;
  readonly fileName: string;
  readonly titleKey: StudioMessageKey;
  readonly subtitleKey: StudioMessageKey;
  readonly recommendedMode: PrintToleranceMode;
}

export const MAKER_STARTER_TEMPLATES: readonly MakerStarterTemplate[] = Object.freeze([
  Object.freeze({
    id: 'pla-adapter',
    fileName: 'PLA-Precision-Adapter',
    titleKey: 'mfg.print.starter.adapterTitle',
    subtitleKey: 'mfg.print.starter.adapterSub',
    recommendedMode: 'precision-fit',
  }),
  Object.freeze({
    id: 'pla-desk-clip',
    fileName: 'PLA-Desk-Cable-Clip',
    titleKey: 'mfg.print.starter.clipTitle',
    subtitleKey: 'mfg.print.starter.clipSub',
    recommendedMode: 'kid-safe-durability',
  }),
  Object.freeze({
    id: 'pla-utility-box',
    fileName: 'PLA-Utility-Box',
    titleKey: 'mfg.print.starter.boxTitle',
    subtitleKey: 'mfg.print.starter.boxSub',
    recommendedMode: 'pla-standard',
  }),
]);

function plaAdapterDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.process = 'fdm';
  doc.printPreview = { version: 1, layerHeight: 0.16, supports: false, printed: true };
  doc.parameters = {
    flange_size: 44,
    height: 12,
    bore_radius: 10.15,
    bolt_radius: 1.75,
  };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'flange_size' }, { parameter: 'flange_size' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'height' } },
    { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [22, 22], radius: { parameter: 'bore_radius' } },
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [7, 7], radius: { parameter: 'bolt_radius' }, pattern: { count: 4, about: [22, 22] } },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

function plaDeskClipDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.process = 'fdm';
  doc.printPreview = { version: 1, layerHeight: 0.2, supports: false, printed: true };
  doc.parameters = {
    clip_length: 42,
    clip_width: 24,
    clip_height: 14,
    cable_radius: 5.5,
  };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'clip_length' }, { parameter: 'clip_width' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'clip_height' } },
    { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [14, 12], radius: { parameter: 'cable_radius' } },
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [28, 12], radius: { parameter: 'cable_radius' } },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

function plaUtilityBoxDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.process = 'fdm';
  doc.printPreview = { version: 1, layerHeight: 0.2, supports: false, printed: true };
  doc.parameters = {
    width: 60,
    depth: 45,
    height: 24,
    wall: 2.4,
  };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'width' }, { parameter: 'depth' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'height' } },
    {
      kind: 'shell',
      parent: { node: 1, side: 'solid' },
      open: ['n1.top'],
      thickness: { parameter: 'wall' },
    },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

/** Builds a kernel-verified parametric PLA starter document along with its recommended tolerance mode. */
export function buildMakerStarterDoc(id: MakerStarterTemplateId): {
  readonly doc: StudioDoc;
  readonly fileName: string;
  readonly recommendedMode: PrintToleranceMode;
} {
  const meta = MAKER_STARTER_TEMPLATES.find(item => item.id === id) ?? MAKER_STARTER_TEMPLATES[0];
  const doc = id === 'pla-desk-clip'
    ? plaDeskClipDoc()
    : id === 'pla-utility-box'
      ? plaUtilityBoxDoc()
      : plaAdapterDoc();
  return {
    doc,
    fileName: meta.fileName,
    recommendedMode: meta.recommendedMode,
  };
}
