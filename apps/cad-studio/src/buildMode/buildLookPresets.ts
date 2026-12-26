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

  const nextRender: RenderSettings = {
    ...base,
    defaultAppearance: appearance,
    appearances: {},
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
    const nextRender: RenderSettings = {
      ...current,
      defaultAppearance: brushed,
      appearances: {},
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
    for (const [key, mat] of Object.entries(spec.bodyAppearances)) {
      appearances[key] = {
        color: mat.color as Hex,
        metallic: mat.metallic ?? next.defaultAppearance.metallic,
        roughness: mat.roughness ?? next.defaultAppearance.roughness,
        opacity: mat.opacity ?? 1,
        ...(typeof mat.clearcoat === 'number' && Number.isFinite(mat.clearcoat)
          ? { clearcoat: round2(Math.max(0, Math.min(1, mat.clearcoat))) }
          : {}),
      };
      if (typeof mat.emissive === 'string' && mat.emissive.trim().length > 0) {
        materials[`barocad:emissive:${key}`] = mat.emissive;
      }
    }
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
