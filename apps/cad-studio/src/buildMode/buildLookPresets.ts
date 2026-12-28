import { directionFrom, type Appearance, type Hex, type RenderSettings, type StudioDoc } from '@barocss/cad-model/doc';
import {
  applyStudioLightingPreset,
  ENGINEERING_MATERIAL_SWATCHES,
  NO_POST,
} from '../ui/renderPanelPresets';
import type { BarocadRenderSpec } from './barocadCompiler';
import type {
  BuildCritiqueItem,
  BuildCritiquePatchKind,
  BuildLookPreset,
  BuildSpecDiff,
  BuildTranslateFn,
  BuildVariantCard,
} from './buildModeTypes';

export type PinRefinementKind =
  | 'reduce-glare'
  | 'softer-rim'
  | 'warmer-key'
  | 'darker-mood'
  | 'brushed-metal';

export type BuildPartMaterialPresetId =
  | 'original'
  | 'aluminum'
  | 'anodized-black'
  | 'cobalt-coat'
  | 'matte-white'
  | 'brass'
  | 'titanium';

export interface BuildPartMaterialPresetOption {
  readonly id: BuildPartMaterialPresetId;
  readonly labelKey:
    | 'buildMode.parts.material.original'
    | 'buildMode.parts.material.aluminum'
    | 'buildMode.parts.material.anodizedBlack'
    | 'buildMode.parts.material.cobaltCoat'
    | 'buildMode.parts.material.matteWhite'
    | 'buildMode.parts.material.brass'
    | 'buildMode.parts.material.titanium';
  readonly appearance?: Appearance;
}

export const BUILD_PART_MATERIAL_PRESET_OPTIONS: readonly BuildPartMaterialPresetOption[] = [
  { id: 'original', labelKey: 'buildMode.parts.material.original' },
  {
    id: 'aluminum',
    labelKey: 'buildMode.parts.material.aluminum',
    appearance: {
      color: '#cdd3da',
      metallic: 0.92,
      roughness: 0.28,
      opacity: 1,
      finish: { kind: 'brushed', scale: 0.5, strength: 0.45, axis: [1, 0, 0] },
    },
  },
  {
    id: 'anodized-black',
    labelKey: 'buildMode.parts.material.anodizedBlack',
    appearance: {
      color: '#1f242c',
      metallic: 0.85,
      roughness: 0.34,
      opacity: 1,
      finish: { kind: 'blasted', scale: 0.4, strength: 0.35 },
    },
  },
  {
    id: 'cobalt-coat',
    labelKey: 'buildMode.parts.material.cobaltCoat',
    appearance: {
      color: '#2563eb',
      metallic: 0.22,
      roughness: 0.24,
      opacity: 1,
      clearcoat: 0.42,
    },
  },
  {
    id: 'matte-white',
    labelKey: 'buildMode.parts.material.matteWhite',
    appearance: {
      color: '#f1f5f9',
      metallic: 0.04,
      roughness: 0.56,
      opacity: 1,
    },
  },
  {
    id: 'brass',
    labelKey: 'buildMode.parts.material.brass',
    appearance: {
      color: '#d4a84f',
      metallic: 0.94,
      roughness: 0.24,
      opacity: 1,
      finish: { kind: 'machined', scale: 0.45, strength: 0.28, axis: [0, 0, 1] },
    },
  },
  {
    id: 'titanium',
    labelKey: 'buildMode.parts.material.titanium',
    appearance: {
      color: '#8c919b',
      metallic: 0.9,
      roughness: 0.32,
      opacity: 1,
      finish: { kind: 'blasted', scale: 0.5, strength: 0.4 },
    },
  },
];

const PRE_CLAY_APPEARANCES_KEY = 'barocad:pre-clay-appearances';
const ORIGINAL_APPEARANCES_KEY = 'barocad:original-appearances';

function cloneAppearance(app: Appearance): Appearance {
  return {
    ...app,
    ...(app.finish ? { finish: { ...app.finish } } : {}),
  };
}

function cloneAppearancesMap(
  map: Readonly<Record<string, Appearance>>,
): Record<string, Appearance> {
  const out: Record<string, Appearance> = {};
  for (const [key, app] of Object.entries(map)) {
    if (app && typeof app.color === 'string') {
      out[key] = cloneAppearance(app);
    }
  }
  return out;
}

function parseAppearancesMetadata(raw: string | undefined): Record<string, Appearance> | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, Appearance> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (val && typeof val === 'object' && typeof (val as { color?: unknown }).color === 'string') {
        out[key] = cloneAppearance(val as Appearance);
      }
    }
    return out;
  } catch {
    return null;
  }
}

function appearancesMatch(a: Appearance, b: Appearance): boolean {
  return (
    a.color.toLowerCase() === b.color.toLowerCase()
    && Math.abs(a.metallic - b.metallic) < 0.02
    && Math.abs(a.roughness - b.roughness) < 0.02
    && Math.abs((a.opacity ?? 1) - (b.opacity ?? 1)) < 0.02
    && Math.abs((a.clearcoat ?? 0) - (b.clearcoat ?? 0)) < 0.02
    && (a.finish?.kind ?? null) === (b.finish?.kind ?? null)
  );
}

/**
 * Resolves a part/body's own effective swatch color and active per-part material preset ID
 * without being clobbered by stage lighting or temporary CAD clay inspection mode.
 */
export function resolvePartAppearanceInfo(
  render: RenderSettings | undefined,
  doc: StudioDoc,
  bodyKey: string,
): { readonly colorHex: string; readonly materialPresetId: BuildPartMaterialPresetId } {
  const effectiveRender = render ?? doc.render;
  const explicit = effectiveRender?.appearances?.[bodyKey];
  const stashedPreClay = !explicit && effectiveRender
    ? parseAppearancesMetadata(effectiveRender.materials?.[PRE_CLAY_APPEARANCES_KEY])?.[bodyKey]
    : undefined;
  const activeApp = explicit ?? stashedPreClay;

  const docBodyColor = doc.bodies?.[bodyKey]?.color;
  const colorHex =
    activeApp?.color
    ?? (typeof docBodyColor === 'string' && docBodyColor.startsWith('#') ? docBodyColor : undefined)
    ?? effectiveRender?.defaultAppearance?.color
    ?? '#94a3b8';

  if (!activeApp) {
    return { colorHex, materialPresetId: 'original' };
  }

  const originalMap = effectiveRender
    ? parseAppearancesMetadata(effectiveRender.materials?.[ORIGINAL_APPEARANCES_KEY])
    : null;
  const originalApp = originalMap?.[bodyKey];
  if (originalApp && appearancesMatch(activeApp, originalApp)) {
    return { colorHex, materialPresetId: 'original' };
  }

  for (const opt of BUILD_PART_MATERIAL_PRESET_OPTIONS) {
    if (opt.appearance && appearancesMatch(activeApp, opt.appearance)) {
      return { colorHex, materialPresetId: opt.id };
    }
  }

  return { colorHex, materialPresetId: 'original' };
}

/**
 * Updates ONLY a single part/body's appearance (`render.appearances[bodyKey]`), leaving every
 * sibling part/body's material and the active studio stage lighting 100% untouched.
 */
export function applyPartMaterialPreset(
  current: RenderSettings,
  bodyKey: string,
  presetId: BuildPartMaterialPresetId,
): RenderSettings {
  const nextAppearances = cloneAppearancesMap(current.appearances);
  const nextMaterials: Record<string, string> = { ...current.materials };
  const preClayMap = parseAppearancesMetadata(current.materials[PRE_CLAY_APPEARANCES_KEY]);

  if (presetId === 'original') {
    const origMap = parseAppearancesMetadata(current.materials[ORIGINAL_APPEARANCES_KEY]);
    const origApp = origMap?.[bodyKey];
    if (origApp) {
      nextAppearances[bodyKey] = cloneAppearance(origApp);
      if (preClayMap) {
        preClayMap[bodyKey] = cloneAppearance(origApp);
        nextMaterials[PRE_CLAY_APPEARANCES_KEY] = JSON.stringify(preClayMap);
      }
    } else {
      delete nextAppearances[bodyKey];
      if (preClayMap) {
        delete preClayMap[bodyKey];
        if (Object.keys(preClayMap).length > 0) {
          nextMaterials[PRE_CLAY_APPEARANCES_KEY] = JSON.stringify(preClayMap);
        } else {
          delete nextMaterials[PRE_CLAY_APPEARANCES_KEY];
        }
      }
    }
    return {
      ...current,
      appearances: nextAppearances,
      materials: nextMaterials,
    };
  }

  const presetOpt = BUILD_PART_MATERIAL_PRESET_OPTIONS.find(o => o.id === presetId);
  if (!presetOpt?.appearance) {
    return current;
  }

  if (!nextMaterials[ORIGINAL_APPEARANCES_KEY]) {
    const baseline = preClayMap ?? (Object.keys(current.appearances).length > 0 ? cloneAppearancesMap(current.appearances) : null);
    if (baseline && Object.keys(baseline).length > 0) {
      nextMaterials[ORIGINAL_APPEARANCES_KEY] = JSON.stringify(baseline);
    }
  }

  nextAppearances[bodyKey] = cloneAppearance(presetOpt.appearance);
  if (preClayMap) {
    preClayMap[bodyKey] = cloneAppearance(presetOpt.appearance);
    nextMaterials[PRE_CLAY_APPEARANCES_KEY] = JSON.stringify(preClayMap);
  }

  return {
    ...current,
    appearances: nextAppearances,
    materials: nextMaterials,
  };
}

function findSwatchAppearance(id: string): Appearance {
  const swatch = ENGINEERING_MATERIAL_SWATCHES.find(s => s.id === id);
  if (swatch) return { ...swatch.appearance };
  return { color: '#cdd3da', metallic: 0.9, roughness: 0.3, opacity: 1 };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatNum(n: number): string {
  return round2(n).toFixed(2);
}

/**
 * Applies one of the 4 curated BaroCSS 3D Build Studio Look presets to a live `RenderSettings`
 * object, returning both the updated `RenderSettings` and concise `BuildSpecDiff[]` badges.
 */
export function applyBuildLookPreset(
  current: RenderSettings,
  preset: BuildLookPreset,
  materialOverrideId?: string,
): { readonly nextRender: RenderSettings; readonly diffs: readonly BuildSpecDiff[] } {
  const prevExposure = current.environment.exposure;
  const prevRoughness = current.defaultAppearance.roughness;
  const prevMetallic = current.defaultAppearance.metallic;

  let base: RenderSettings;
  let appearance: Appearance;

  switch (preset) {
    case 'dark-rim': {
      base = applyStudioLightingPreset(current, 'high-contrast-metallic');
      base = {
        ...base,
        environment: {
          ...base.environment,
          top: '#1f2533',
          bottom: '#0b0e14',
          ambient: 0.22,
          exposure: 1.08,
        },
      };
      appearance = findSwatchAppearance(materialOverrideId ?? 'brushed-aluminum');
      break;
    }
    case 'studio-white': {
      base = applyStudioLightingPreset(current, 'studio-soft');
      const studioFillLights = base.lights.map((light, idx) =>
        idx === 2
          ? {
              ...light,
              direction: directionFrom(-35, -28),
              color: '#f1f5f9' as Hex,
              intensity: 0.76,
            }
          : { ...light },
      );
      base = {
        ...base,
        lights: studioFillLights,
        environment: {
          ...base.environment,
          top: '#f8fafc',
          bottom: '#e2e8f0',
          ambient: 0.58,
          exposure: 1.02,
        },
      };
      appearance = materialOverrideId
        ? findSwatchAppearance(materialOverrideId)
        : { color: '#d8dee8', metallic: 0.15, roughness: 0.48, opacity: 1 };
      break;
    }
    case 'matte-black': {
      base = applyStudioLightingPreset(current, 'high-contrast-metallic');
      base = {
        ...base,
        environment: {
          ...base.environment,
          top: '#262b36',
          bottom: '#0d1016',
          ambient: 0.26,
          exposure: 1.14,
        },
      };
      appearance = findSwatchAppearance(materialOverrideId ?? 'black-anodized');
      break;
    }
    case 'cad-clay': {
      base = applyStudioLightingPreset(current, 'warm-product');
      base = {
        ...base,
        environment: {
          ...base.environment,
          top: '#e7e5e4',
          bottom: '#c7c2bc',
          ambient: 0.48,
          exposure: 1.0,
        },
      };
      appearance = materialOverrideId
        ? findSwatchAppearance(materialOverrideId)
        : { color: '#d6cdc4', metallic: 0.02, roughness: 0.72, opacity: 1 };
      break;
    }
  }

  let nextAppearances: Record<string, Appearance>;
  const nextMaterials: Record<string, string> = { ...current.materials };

  if (materialOverrideId) {
    nextAppearances = {};
    delete nextMaterials[PRE_CLAY_APPEARANCES_KEY];
  } else if (preset === 'cad-clay') {
    const existingStashed = parseAppearancesMetadata(current.materials[PRE_CLAY_APPEARANCES_KEY]);
    const mergedToStash: Record<string, Appearance> = {
      ...(existingStashed ?? {}),
      ...cloneAppearancesMap(current.appearances),
    };
    if (Object.keys(mergedToStash).length > 0) {
      nextMaterials[PRE_CLAY_APPEARANCES_KEY] = JSON.stringify(mergedToStash);
    } else {
      delete nextMaterials[PRE_CLAY_APPEARANCES_KEY];
    }
    nextAppearances = {};
  } else {
    const stashed = parseAppearancesMetadata(current.materials[PRE_CLAY_APPEARANCES_KEY]);
    nextAppearances = {
      ...(stashed ?? {}),
      ...cloneAppearancesMap(current.appearances),
    };
    delete nextMaterials[PRE_CLAY_APPEARANCES_KEY];
  }

  const nextRender: RenderSettings = {
    ...base,
    defaultAppearance: appearance,
    appearances: nextAppearances,
    materials: nextMaterials,
  };

  const diffs: BuildSpecDiff[] = [
    { param: 'exposure', from: formatNum(prevExposure), to: formatNum(nextRender.environment.exposure) },
    { param: 'roughness', from: formatNum(prevRoughness), to: formatNum(appearance.roughness) },
    { param: 'metallic', from: formatNum(prevMetallic), to: formatNum(appearance.metallic) },
  ];

  return { nextRender, diffs };
}

/**
 * Applies a targeted Pin-to-Edit render refinement (e.g. "too bright", "softer rim", "warmer").
 */
export function applyPinRefinementToRender(
  current: RenderSettings,
  kind: PinRefinementKind,
): { readonly nextRender: RenderSettings; readonly diffs: readonly BuildSpecDiff[] } {
  const prevExposure = current.environment.exposure;
  const prevRoughness = current.defaultAppearance.roughness;
  const prevRim = current.lights[1]?.intensity ?? 0.8;

  if (kind === 'brushed-metal') {
    const brushed = findSwatchAppearance('brushed-aluminum');
    const existingKeys = Object.keys(current.appearances);
    const nextAppearances: Record<string, Appearance> = {};
    for (const key of existingKeys) {
      const app = current.appearances[key];
      nextAppearances[key] = {
        ...app,
        metallic: Math.max(app.metallic, brushed.metallic),
        roughness: brushed.roughness,
        ...(brushed.finish ? { finish: { ...brushed.finish } } : {}),
      };
    }
    const nextRender: RenderSettings = {
      ...current,
      defaultAppearance: existingKeys.length > 0
        ? {
            ...current.defaultAppearance,
            metallic: brushed.metallic,
            roughness: brushed.roughness,
            ...(brushed.finish ? { finish: { ...brushed.finish } } : {}),
          }
        : brushed,
      appearances: nextAppearances,
    };
    return {
      nextRender,
      diffs: [
        { param: 'metallic', from: formatNum(current.defaultAppearance.metallic), to: formatNum(brushed.metallic) },
        { param: 'roughness', from: formatNum(prevRoughness), to: formatNum(brushed.roughness) },
      ],
    };
  }

  if (kind === 'reduce-glare') {
    const nextExposure = round2(Math.max(0.75, prevExposure - 0.16));
    const nextRoughness = round2(Math.min(0.85, prevRoughness + 0.12));
    const nextRender: RenderSettings = {
      ...current,
      defaultAppearance: { ...current.defaultAppearance, roughness: nextRoughness },
      environment: { ...current.environment, exposure: nextExposure },
    };
    return {
      nextRender,
      diffs: [
        { param: 'exposure', from: formatNum(prevExposure), to: formatNum(nextExposure) },
        { param: 'roughness', from: formatNum(prevRoughness), to: formatNum(nextRoughness) },
      ],
    };
  }

  if (kind === 'softer-rim') {
    const nextRim = round2(Math.max(0.25, prevRim * 0.65));
    const nextLights = current.lights.map((light, idx) =>
      idx === 1 ? { ...light, intensity: nextRim } : { ...light },
    );
    const nextAmbient = round2(Math.min(0.65, current.environment.ambient + 0.08));
    const nextRender: RenderSettings = {
      ...current,
      lights: nextLights,
      environment: { ...current.environment, ambient: nextAmbient },
    };
    return {
      nextRender,
      diffs: [
        { param: 'rim', from: formatNum(prevRim), to: formatNum(nextRim) },
        { param: 'ambient', from: formatNum(current.environment.ambient), to: formatNum(nextAmbient) },
      ],
    };
  }

  if (kind === 'warmer-key') {
    const nextPost = {
      ...(current.environment.post ?? NO_POST),
      grade: 'warm' as const,
      saturation: round2(Math.min(1.25, (current.environment.post?.saturation ?? 1) + 0.06)),
    };
    const nextLights = current.lights.map((light, idx) =>
      idx === 0 ? { ...light, color: '#fff0db' as const } : { ...light },
    );
    const nextRender: RenderSettings = {
      ...current,
      lights: nextLights,
      environment: { ...current.environment, post: nextPost },
    };
    return {
      nextRender,
      diffs: [
        { param: 'grade', from: current.environment.post?.grade ?? 'neutral', to: 'warm' },
        { param: 'keyColor', from: current.lights[0]?.color ?? '#ffffff', to: '#fff0db' },
      ],
    };
  }

  // darker-mood
  const nextExposure = round2(Math.max(0.72, prevExposure - 0.14));
  const nextAmbient = round2(Math.max(0.14, current.environment.ambient - 0.08));
  const nextRender: RenderSettings = {
    ...current,
    environment: {
      ...current.environment,
      exposure: nextExposure,
      ambient: nextAmbient,
    },
  };
  return {
    nextRender,
    diffs: [
      { param: 'exposure', from: formatNum(prevExposure), to: formatNum(nextExposure) },
      { param: 'ambient', from: formatNum(current.environment.ambient), to: formatNum(nextAmbient) },
    ],
  };
}

/** Builds the 3 clickable A/B/C Look Explorer cards localized via `t`. */
export function buildLookVariantCards(t: BuildTranslateFn): readonly BuildVariantCard[] {
  return [
    {
      id: 'variant-a-dark-rim',
      key: 'A',
      title: t('buildMode.variant.a.title'),
      subtitle: t('buildMode.variant.a.sub'),
      lookPreset: 'dark-rim',
      swatchGradient: 'linear-gradient(135deg, #1b2230 0%, #3b4b68 55%, #0f1116 100%)',
      accentHex: '#7db4ff',
      materialId: 'brushed-aluminum',
    },
    {
      id: 'variant-b-studio-white',
      key: 'B',
      title: t('buildMode.variant.b.title'),
      subtitle: t('buildMode.variant.b.sub'),
      lookPreset: 'studio-white',
      swatchGradient: 'linear-gradient(135deg, #f8fafc 0%, #cbd5e1 60%, #94a3b8 100%)',
      accentHex: '#60a5fa',
      materialId: 'matte-abs',
    },
    {
      id: 'variant-c-warm-titanium',
      key: 'C',
      title: t('buildMode.variant.c.title'),
      subtitle: t('buildMode.variant.c.sub'),
      lookPreset: 'cad-clay',
      swatchGradient: 'linear-gradient(135deg, #d6cdc4 0%, #9ca2ad 55%, #4b453f 100%)',
      accentHex: '#fbbf24',
      materialId: 'titanium',
    },
  ];
}

/** Generates 3 actionable AI Render Critique items from the live `RenderSettings`. */
export function buildRenderCritiqueItems(
  current: RenderSettings,
  t: BuildTranslateFn,
): readonly BuildCritiqueItem[] {
  const curExposure = round2(current.environment.exposure);
  const targetExposure = round2(curExposure > 1.02 ? Math.max(0.92, curExposure - 0.12) : 1.04);
  const curRim = round2(current.lights[1]?.intensity ?? 0.85);
  const targetRim = round2(curRim > 0.7 ? Math.max(0.55, curRim - 0.2) : 0.78);
  const curRoughness = round2(current.defaultAppearance.roughness);
  const targetRoughness = round2(curRoughness < 0.3 ? 0.34 : Math.max(0.24, curRoughness - 0.1));

  return [
    {
      id: 'critique-exposure',
      title: t('buildMode.critique.exposure.title'),
      detail: t('buildMode.critique.exposure.detail', { from: formatNum(curExposure), to: formatNum(targetExposure) }),
      checked: true,
      patchKind: 'exposure',
      specDiff: { param: 'exposure', from: formatNum(curExposure), to: formatNum(targetExposure) },
    },
    {
      id: 'critique-rim',
      title: t('buildMode.critique.rim.title'),
      detail: t('buildMode.critique.rim.detail', { from: formatNum(curRim), to: formatNum(targetRim) }),
      checked: true,
      patchKind: 'rim',
      specDiff: { param: 'rim', from: formatNum(curRim), to: formatNum(targetRim) },
    },
    {
      id: 'critique-roughness',
      title: t('buildMode.critique.roughness.title'),
      detail: t('buildMode.critique.roughness.detail', { from: formatNum(curRoughness), to: formatNum(targetRoughness) }),
      checked: true,
      patchKind: 'roughness',
      specDiff: { param: 'roughness', from: formatNum(curRoughness), to: formatNum(targetRoughness) },
    },
  ];
}

/** Applies checked AI Critique items onto `RenderSettings` as a single undoable edit. */
export function applyCritiqueItemsToRender(
  current: RenderSettings,
  items: readonly BuildCritiqueItem[],
): { readonly nextRender: RenderSettings; readonly diffs: readonly BuildSpecDiff[] } {
  let next: RenderSettings = {
    ...current,
    defaultAppearance: { ...current.defaultAppearance },
    lights: current.lights.map(l => ({ ...l })),
    environment: { ...current.environment },
  };
  const diffs: BuildSpecDiff[] = [];

  const applyOne = (kind: BuildCritiquePatchKind, item: BuildCritiqueItem) => {
    const target = Number(item.specDiff.to);
    if (!Number.isFinite(target)) return;
    if (kind === 'exposure') {
      next = { ...next, environment: { ...next.environment, exposure: target } };
      diffs.push(item.specDiff);
    } else if (kind === 'rim') {
      next = {
        ...next,
        lights: next.lights.map((l, idx) => (idx === 1 ? { ...l, intensity: target } : l)),
      };
      diffs.push(item.specDiff);
    } else if (kind === 'roughness') {
      next = {
        ...next,
        defaultAppearance: { ...next.defaultAppearance, roughness: target },
      };
      diffs.push(item.specDiff);
    }
  };

  for (const item of items) {
    if (item.checked) applyOne(item.patchKind, item);
  }
  return { nextRender: next, diffs };
}

/**
 * Applies a BaroCAD v2–v4 `render:` block + `material` PBR overrides onto live `RenderSettings`.
 */
export function applyBarocadRenderSpec(
  current: RenderSettings,
  spec: BarocadRenderSpec,
): { readonly nextRender: RenderSettings; readonly nextLookPreset?: BuildLookPreset } {
  let next: RenderSettings = {
    ...current,
    defaultAppearance: { ...current.defaultAppearance },
    appearances: { ...current.appearances },
    materials: { ...current.materials },
    lights: current.lights.map(l => ({ ...l })),
    environment: { ...current.environment },
    animation: { ...current.animation },
  };
  let nextLookPreset: BuildLookPreset | undefined;

  if (spec.look) {
    if (spec.look === 'warm-hero') {
      const { nextRender } = applyBuildLookPreset(next, 'cad-clay', 'titanium');
      next = {
        ...nextRender,
        materials: { ...next.materials },
        lights: nextRender.lights.map((light, idx) =>
          idx === 0 ? { ...light, color: '#fff0db' as Hex } : { ...light },
        ),
        environment: {
          ...nextRender.environment,
          post: {
            ...(nextRender.environment.post ?? NO_POST),
            grade: 'warm',
            saturation: 1.06,
          },
        },
      };
      nextLookPreset = 'cad-clay';
    } else {
      const { nextRender } = applyBuildLookPreset(next, spec.look);
      next = { ...nextRender, materials: { ...next.materials } };
      nextLookPreset = spec.look;
    }
  }

  if (typeof spec.background === 'string' && /^#[0-9a-f]{3,8}$/i.test(spec.background)) {
    const bgHex = spec.background as Hex;
    next = {
      ...next,
      environment: { ...next.environment, top: bgHex, bottom: bgHex },
    };
  }

  if (typeof spec.groundShadow === 'boolean') {
    next = {
      ...next,
      environment: { ...next.environment, ground: spec.groundShadow },
    };
  }

  if (typeof spec.exposure === 'number' && Number.isFinite(spec.exposure)) {
    next = {
      ...next,
      environment: { ...next.environment, exposure: round2(spec.exposure) },
    };
  }

  if (typeof spec.rim === 'number' && Number.isFinite(spec.rim)) {
    next = {
      ...next,
      lights: next.lights.map((l, idx) => (idx === 1 ? { ...l, intensity: round2(spec.rim!) } : l)),
    };
  }

  if (typeof spec.roughness === 'number' && Number.isFinite(spec.roughness)) {
    next = {
      ...next,
      defaultAppearance: { ...next.defaultAppearance, roughness: round2(spec.roughness) },
    };
  }

  if (typeof spec.fov === 'number' && Number.isFinite(spec.fov)) {
    const clampedFov = round2(Math.max(10, Math.min(120, spec.fov)));
    next = {
      ...next,
      camera: next.camera
        ? { ...next.camera, fovY: clampedFov }
        : {
            target: spec.cameraTarget
              ? [spec.cameraTarget[0], spec.cameraTarget[1], spec.cameraTarget[2]]
              : [0, 0, 0],
            distance: 200,
            yaw: 45,
            pitch: 30,
            fovY: clampedFov,
            ortho: false,
          },
    };
  }

  if (spec.turntable) {
    next = {
      ...next,
      animation: {
        ...next.animation,
        turntable: spec.turntable.enabled,
        ...(typeof spec.turntable.seconds === 'number' && Number.isFinite(spec.turntable.seconds)
          ? { duration: spec.turntable.seconds }
          : {}),
      },
    };
  }

  if (spec.bodyAppearances && Object.keys(spec.bodyAppearances).length > 0) {
    const appearances: Record<string, Appearance> = {};
    const materials: Record<string, string> = { ...next.materials };
    delete materials[PRE_CLAY_APPEARANCES_KEY];
    for (const [key, mat] of Object.entries(spec.bodyAppearances)) {
      const metallic = mat.metallic ?? next.defaultAppearance.metallic;
      const transmission =
        typeof mat.transmission === 'number' && Number.isFinite(mat.transmission)
          ? round2(Math.max(0, Math.min(1, mat.transmission)))
          : undefined;
      const ior =
        typeof mat.ior === 'number' && Number.isFinite(mat.ior)
          ? round2(Math.max(1, Math.min(2.5, mat.ior)))
          : undefined;
      const film =
        typeof mat.film === 'number' && Number.isFinite(mat.film)
          ? round2(Math.max(0, Math.min(1, mat.film)))
          : undefined;
      const explicitClearcoat =
        typeof mat.clearcoat === 'number' && Number.isFinite(mat.clearcoat)
          ? round2(Math.max(0, Math.min(1, mat.clearcoat)))
          : undefined;
      // Boost Fresnel specular rim highlights for optical dielectric glass in realtime WebGPU rasterizer
      // while avoiding solid-white overhead softbox blowouts on flat horizontal windows.
      const clearcoat =
        explicitClearcoat !== undefined
          ? explicitClearcoat
          : transmission !== undefined && transmission >= 0.3 && metallic < 0.2
            ? 0.55
            : undefined;
      // Realtime WebGPU rasterizer uses `opacity` for alpha blending; path tracer uses `transmission`/`ior`.
      // Derive translucent realtime opacity when a dielectric material specifies `transmission` without `opacity`.
      const explicitOpacity =
        typeof mat.opacity === 'number' && Number.isFinite(mat.opacity)
          ? round2(Math.max(0.05, Math.min(1, mat.opacity)))
          : undefined;
      const opacity =
        explicitOpacity !== undefined
          ? explicitOpacity
          : transmission !== undefined && transmission > 0.05 && metallic < 0.2
            ? round2(Math.max(0.18, Math.min(0.88, 1 - transmission * 0.72)))
            : 1;
      const finish = mat.finish
        ? {
            kind: mat.finish,
            scale:
              typeof mat.finishScale === 'number' && Number.isFinite(mat.finishScale)
                ? mat.finishScale
                : 0.5,
            strength:
              typeof mat.finishStrength === 'number' && Number.isFinite(mat.finishStrength)
                ? Math.max(0, Math.min(1, mat.finishStrength))
                : 0.5,
            ...(mat.finishAxis ? { axis: [mat.finishAxis[0], mat.finishAxis[1], mat.finishAxis[2]] as [number, number, number] } : {}),
          }
        : undefined;
      appearances[key] = {
        color: mat.color as Hex,
        metallic,
        roughness: mat.roughness ?? next.defaultAppearance.roughness,
        opacity,
        ...(clearcoat !== undefined ? { clearcoat } : {}),
        ...(transmission !== undefined ? { transmission } : {}),
        ...(ior !== undefined ? { ior } : {}),
        ...(film !== undefined ? { film } : {}),
        ...(finish ? { finish } : {}),
      };
      if (typeof mat.emissive === 'string' && mat.emissive.trim().length > 0) {
        materials[`barocad:emissive:${key}`] = mat.emissive;
      }
    }
    materials[ORIGINAL_APPEARANCES_KEY] = JSON.stringify(appearances);
    next = { ...next, appearances, materials };
  }

  return { nextRender: next, nextLookPreset };
}

/**
 * Merges a compiled BaroCAD `StudioDoc` with its `BarocadRenderSpec` into a single atomic
 * `StudioDoc` so Studio commits geometry + PBR appearances + render look in one `onCommitDoc`
 * transaction without triggering a stale-doc second `onCommitRender` call.
 */
export function buildAtomicBarocadDoc(
  doc: StudioDoc,
  currentRender: RenderSettings,
  renderSpec?: BarocadRenderSpec,
): { readonly nextDoc: StudioDoc; readonly nextLookPreset?: BuildLookPreset } {
  if (!renderSpec) {
    return { nextDoc: doc };
  }
  const { nextRender, nextLookPreset } = applyBarocadRenderSpec(currentRender, renderSpec);
  return {
    nextDoc: { ...doc, render: nextRender },
    nextLookPreset,
  };
}
