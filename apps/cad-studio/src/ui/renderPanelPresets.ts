import type { RenderPathTraceSession } from '../viewport/renderer';
import { directionFrom, validateRenderShadowLights, type Appearance, type Hex, type RenderLight, type RenderPost, type RenderSettings, type AppearanceFinish, type FinishKind, type StudioKind } from '@barocss/cad-model/doc';

export const PRESET_KEYS = ['color', 'metallic', 'roughness', 'opacity', 'finish', 'clearcoat', 'film', 'transmission', 'ior'] as const;
export const NO_POST: RenderPost = { grade: 'neutral', contrast: 1, saturation: 1, vignette: 0 };

export function changeRenderLights(render: RenderSettings, lights: readonly RenderLight[], onChange: (next: RenderSettings) => void): void {
  validateRenderShadowLights(lights);
  onChange({ ...render, lights: [...lights] });
}

export interface EngineeringMaterialSwatch {
  readonly id: string;
  readonly label: string;
  readonly swatchBg: string;
  readonly appearance: Omit<Appearance, 'twoSided' | 'texture' | 'cutout' | 'shader'>;
}

export const ENGINEERING_MATERIAL_SWATCHES: readonly EngineeringMaterialSwatch[] = [
  {
    id: 'brushed-aluminum',
    label: 'Brushed Al',
    swatchBg: 'linear-gradient(135deg, #e5eaf0 0%, #aeb6c2 55%, #d6dce3 100%)',
    appearance: {
      color: '#cdd3da',
      metallic: 0.92,
      roughness: 0.28,
      opacity: 1,
      finish: { kind: 'brushed', scale: 0.5, strength: 0.45, axis: [1, 0, 0] },
    },
  },
  {
    id: 'black-anodized',
    label: 'Black Anodized',
    swatchBg: 'linear-gradient(135deg, #3c434f 0%, #171b22 65%, #2b313c 100%)',
    appearance: {
      color: '#1f242c',
      metallic: 0.85,
      roughness: 0.34,
      opacity: 1,
      finish: { kind: 'blasted', scale: 0.4, strength: 0.35 },
    },
  },
  {
    id: 'stainless-steel',
    label: 'Stainless',
    swatchBg: 'linear-gradient(135deg, #edf1f5 0%, #99a3b0 50%, #dce2e8 100%)',
    appearance: {
      color: '#c5cbd3',
      metallic: 0.96,
      roughness: 0.2,
      opacity: 1,
      finish: { kind: 'machined', scale: 0.45, strength: 0.3, axis: [0, 0, 1] },
    },
  },
  {
    id: 'titanium',
    label: 'Titanium',
    swatchBg: 'linear-gradient(135deg, #b5bac4 0%, #6d737e 55%, #9ca2ad 100%)',
    appearance: {
      color: '#8c919b',
      metallic: 0.9,
      roughness: 0.32,
      opacity: 1,
      finish: { kind: 'blasted', scale: 0.5, strength: 0.4 },
    },
  },
  {
    id: 'matte-abs',
    label: 'Matte ABS',
    swatchBg: 'linear-gradient(135deg, #525965 0%, #343a44 100%)',
    appearance: {
      color: '#3b414c',
      metallic: 0,
      roughness: 0.62,
      opacity: 1,
    },
  },
  {
    id: 'clear-acrylic',
    label: 'Clear Acrylic',
    swatchBg: 'linear-gradient(135deg, rgba(230,244,255,0.92) 0%, rgba(154,206,238,0.45) 55%, rgba(255,255,255,0.85) 100%)',
    appearance: {
      color: '#e6f2fa',
      metallic: 0,
      roughness: 0.06,
      opacity: 0.35,
      clearcoat: 0.9,
      transmission: 0.9,
      ior: 1.49,
    },
  },
];

export type StudioLightingPresetId = 'studio-soft' | 'high-contrast-metallic' | 'warm-product';

export interface StudioLightingPreset {
  readonly id: StudioLightingPresetId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly lights: readonly RenderLight[];
  readonly environment: {
    readonly top: Hex;
    readonly bottom: Hex;
    readonly ambient: number;
    readonly exposure: number;
    readonly toneMapping: RenderSettings['environment']['toneMapping'];
    readonly studio: { readonly kind: StudioKind; readonly intensity: number };
    readonly post: RenderPost;
  };
}

export const STUDIO_LIGHTING_PRESETS: readonly StudioLightingPreset[] = [
  {
    id: 'studio-soft',
    label: 'Studio Soft',
    shortLabel: 'Studio Soft',
    description: 'Balanced 3-point softbox lighting with neutral filmic highlights',
    lights: [
      { kind: 'directional', direction: directionFrom(42, 48), color: '#ffffff', intensity: 1.35, castShadow: true },
      { kind: 'directional', direction: directionFrom(-125, 28), color: '#eef4ff', intensity: 0.72, castShadow: false },
      { kind: 'directional', direction: directionFrom(165, 35), color: '#f8fbff', intensity: 0.55, castShadow: false },
    ],
    environment: {
      top: '#f4f6fa',
      bottom: '#cfd5df',
      ambient: 0.45,
      exposure: 1.05,
      toneMapping: 'agx',
      studio: { kind: 'softbox', intensity: 1.1 },
      post: { grade: 'neutral', contrast: 1.0, saturation: 1.0, vignette: 0.08 },
    },
  },
  {
    id: 'high-contrast-metallic',
    label: 'High-Contrast Metallic',
    shortLabel: 'Metallic',
    description: 'Crisp raking key and cool rim highlights tuned for CNC metals',
    lights: [
      { kind: 'directional', direction: directionFrom(58, 34), color: '#ffffff', intensity: 1.85, castShadow: true },
      { kind: 'directional', direction: directionFrom(-140, 22), color: '#cce0ff', intensity: 0.95, castShadow: false },
      { kind: 'directional', direction: directionFrom(-35, 62), color: '#e8f0ff', intensity: 0.4, castShadow: false },
    ],
    environment: {
      top: '#d9e3f0',
      bottom: '#1f2530',
      ambient: 0.24,
      exposure: 1.12,
      toneMapping: 'aces',
      studio: { kind: 'softbox', intensity: 1.35 },
      post: { grade: 'cool', contrast: 1.18, saturation: 1.04, vignette: 0.16 },
    },
  },
  {
    id: 'warm-product',
    label: 'Warm Product',
    shortLabel: 'Warm',
    description: 'Editorial warm key light with soft cool fill for hero product shots',
    lights: [
      { kind: 'directional', direction: directionFrom(32, 44), color: '#fff0db', intensity: 1.55, castShadow: true },
      { kind: 'directional', direction: directionFrom(-118, 30), color: '#dbe8ff', intensity: 0.68, castShadow: false },
      { kind: 'directional', direction: directionFrom(155, 25), color: '#ffe6c4', intensity: 0.62, castShadow: false },
    ],
    environment: {
      top: '#faf2e8',
      bottom: '#d6cdc2',
      ambient: 0.4,
      exposure: 1.08,
      toneMapping: 'agx',
      studio: { kind: 'softbox', intensity: 1.0 },
      post: { grade: 'warm', contrast: 1.05, saturation: 1.08, vignette: 0.12 },
    },
  },
];

function appearanceNumberMatches(a: number | undefined, b: number | undefined, fallback = 0): boolean {
  return Math.abs((a ?? fallback) - (b ?? fallback)) < 1e-3;
}

const NON_DIRECTIONAL_FINISH_KINDS: ReadonlySet<FinishKind> = new Set([
  'cast',
  'sand-cast',
  'cast_grain',
  'blasted',
  'bead_blasted',
  'leather_grain',
]);

function appearanceFinishMatches(a: AppearanceFinish | undefined, b: AppearanceFinish | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (!appearanceNumberMatches(a.scale, b.scale)) return false;
  if (!appearanceNumberMatches(a.strength, b.strength)) return false;
  if (a.mapping !== b.mapping && (a.mapping ?? undefined) !== (b.mapping ?? undefined)) return false;
  if ((a.brushDir ?? 'u') !== (b.brushDir ?? 'u')) return false;
  if (NON_DIRECTIONAL_FINISH_KINDS.has(a.kind) && !a.axis) return true;
  if (!a.axis && !b.axis) return true;
  if (!a.axis || !b.axis) return false;
  return Math.abs(a.axis[0] - b.axis[0]) < 1e-3
    && Math.abs(a.axis[1] - b.axis[1]) < 1e-3
    && Math.abs(a.axis[2] - b.axis[2]) < 1e-3;
}

export function matchEngineeringSwatch(appearance: Appearance): string | null {
  const normColor = full(appearance.color).toLowerCase();
  const matched = ENGINEERING_MATERIAL_SWATCHES.find(swatch => {
    const target = swatch.appearance;
    const iorMatches = target.ior !== undefined
      ? appearanceNumberMatches(target.ior, appearance.ior, 1.5)
      : (appearance.ior === undefined || appearanceNumberMatches(1.5, appearance.ior, 1.5));
    return full(target.color).toLowerCase() === normColor
      && appearanceNumberMatches(target.metallic, appearance.metallic, 0)
      && appearanceNumberMatches(target.roughness, appearance.roughness, 0.5)
      && appearanceNumberMatches(target.opacity, appearance.opacity, 1)
      && appearanceNumberMatches(target.clearcoat, appearance.clearcoat, 0)
      && appearanceNumberMatches(target.film, appearance.film, 0)
      && appearanceNumberMatches(target.transmission, appearance.transmission, 0)
      && iorMatches
      && appearanceFinishMatches(target.finish, appearance.finish);
  });
  return matched?.id ?? null;
}

export function matchStudioLightingPreset(render: RenderSettings): StudioLightingPresetId | null {
  const env = render.environment;
  const grade = env.post?.grade ?? 'neutral';
  const found = STUDIO_LIGHTING_PRESETS.find(preset =>
    !env.map
    && env.studio?.kind === preset.environment.studio.kind
    && Math.abs((env.studio?.intensity ?? 0) - preset.environment.studio.intensity) < 0.02
    && env.toneMapping === preset.environment.toneMapping
    && grade === preset.environment.post.grade
    && render.lights.length === preset.lights.length
    && Math.abs(env.exposure - preset.environment.exposure) < 0.02,
  );
  return found?.id ?? null;
}

export function applyStudioLightingPreset(render: RenderSettings, presetId: StudioLightingPresetId): RenderSettings {
  const preset = STUDIO_LIGHTING_PRESETS.find(p => p.id === presetId);
  if (!preset) return render;
  validateRenderShadowLights(preset.lights);
  const nextEnv: RenderSettings['environment'] = {
    ...render.environment,
    top: preset.environment.top,
    bottom: preset.environment.bottom,
    ambient: preset.environment.ambient,
    exposure: preset.environment.exposure,
    toneMapping: preset.environment.toneMapping,
    studio: { ...preset.environment.studio },
    post: {
      ...(render.environment.post ?? NO_POST),
      ...preset.environment.post,
    },
  };
  delete nextEnv.map;
  return {
    ...render,
    defaultAppearance: { ...render.defaultAppearance },
    appearances: { ...render.appearances },
    lights: preset.lights.map(l => ({ ...l })),
    environment: nextEnv,
  };
}

/** G15a: the finishes' names, a new finish's start, and its direction by axis. */
export const FINISH_LABEL: Record<FinishKind, string> = {
  cast: 'Cast',
  'sand-cast': 'Sand-cast',
  cast_grain: 'Cast grain',
  machined: 'Machined',
  turned: 'Turned',
  brushed: 'Brushed',
  brushed_metal: 'Brushed metal',
  carbon_weave: 'Carbon weave',
  knurled: 'Knurled',
  straight_knurl: 'Straight knurl',
  leather_grain: 'Leather grain',
  bead_blasted: 'Bead-blasted satin',
  blasted: 'Bead-blasted',
  wire_mesh: 'Wire mesh',
  wood_grain: 'Wood grain',
};
export const FINISH_START: AppearanceFinish = { kind: 'cast', scale: 0.5, strength: 0.6 };
export const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const satisfies Record<string, [number, number, number]>;
export const axisName = (a: AppearanceFinish['axis']): keyof typeof AXES => {
  if (!a) return 'z';
  const m = [Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2])];
  return m[0] >= m[1] && m[0] >= m[2] ? 'x' : m[1] >= m[2] ? 'y' : 'z';
};


/** #rgb as #rrggbb (the colour input wants six digits). */
export const full = (h: Hex) => h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;

/** Capture a PNG blob from an active PathTraceSession and immediately zero out its temporary canvas. */
export async function captureTracePng(
  session: RenderPathTraceSession,
  denoise: boolean,
): Promise<{ blob: Blob; width: number; height: number; samples: number }> {
  const frame = await session.capture(denoise);
  const canvas = new OffscreenCanvas(frame.width, frame.height);
  try {
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height), 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return { blob, width: frame.width, height: frame.height, samples: frame.samples };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** An image file as a data URL for a texture, at most `most` (1024) pixels across (PNG keeps transparency; others JPEG). */
export async function textureImage(file: File, most: number): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const k = Math.min(1, most / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bitmap.width * k));
    c.height = Math.max(1, Math.round(bitmap.height * k));
    c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
    return c.toDataURL(file.type === 'image/png' || file.type === 'image/gif' ? 'image/png' : 'image/jpeg', 0.9);
  } finally { bitmap.close(); }
}

