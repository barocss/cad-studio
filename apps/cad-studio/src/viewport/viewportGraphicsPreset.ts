export type GraphicsPresetId = 'performance' | 'quality' | 'custom';
export type ViewportRenderPass = 'lightweight-interactive' | 'full-quality';

export interface ViewportGraphicsSettings {
  ssaoEnabled: boolean;
  groundShadowsEnabled: boolean;
  displayQuality: 'low' | 'high';
  supersampling: boolean;
  preset: GraphicsPresetId;
}

export const DEFAULT_VIEWPORT_GRAPHICS_SETTINGS: ViewportGraphicsSettings = {
  ssaoEnabled: false,
  groundShadowsEnabled: false,
  displayQuality: 'low',
  supersampling: false,
  preset: 'performance',
};

const PRESET_DEFINITIONS: Record<'performance' | 'quality', Omit<ViewportGraphicsSettings, 'preset'>> = {
  performance: {
    ssaoEnabled: false,
    groundShadowsEnabled: false,
    displayQuality: 'low',
    supersampling: false,
  },
  quality: {
    ssaoEnabled: true,
    groundShadowsEnabled: true,
    displayQuality: 'high',
    supersampling: true,
  },
};

function matchesPreset(
  settings: Omit<ViewportGraphicsSettings, 'preset'>,
  preset: 'performance' | 'quality',
): boolean {
  const target = PRESET_DEFINITIONS[preset];
  return (
    settings.ssaoEnabled === target.ssaoEnabled &&
    settings.groundShadowsEnabled === target.groundShadowsEnabled &&
    settings.displayQuality === target.displayQuality &&
    settings.supersampling === target.supersampling
  );
}

export function resolveGraphicsPreset(
  settings: Omit<ViewportGraphicsSettings, 'preset'>,
): GraphicsPresetId {
  if (matchesPreset(settings, 'performance')) {
    return 'performance';
  }
  if (matchesPreset(settings, 'quality')) {
    return 'quality';
  }
  return 'custom';
}

export function applyGraphicsPreset(
  preset: 'performance' | 'quality',
): { settings: ViewportGraphicsSettings; recordsUndo: false } {
  return {
    settings: {
      ...PRESET_DEFINITIONS[preset],
      preset,
    },
    recordsUndo: false,
  };
}

export function updateGraphicsSetting<K extends keyof Omit<ViewportGraphicsSettings, 'preset'>>(
  current: ViewportGraphicsSettings,
  key: K,
  value: ViewportGraphicsSettings[K],
): { settings: ViewportGraphicsSettings; recordsUndo: false } {
  const nextBase = {
    ssaoEnabled: current.ssaoEnabled,
    groundShadowsEnabled: current.groundShadowsEnabled,
    displayQuality: current.displayQuality,
    supersampling: current.supersampling,
    [key]: value,
  };
  return {
    settings: {
      ...nextBase,
      preset: resolveGraphicsPreset(nextBase),
    },
    recordsUndo: false,
  };
}

export function computeAdaptiveSsaoParams(options: {
  boundingRadiusMm: number;
  sectionClippingActive: boolean;
  cameraMoving: boolean;
  capturingFrame?: boolean;
}): {
  radiusMm: number;
  depthRejectionEnabled: boolean;
  applyToClippedInterior: boolean;
  suppressClippedExteriorShadow: boolean;
  pass: ViewportRenderPass;
} {
  const clampedRadius = Math.max(0.5, options.boundingRadiusMm * 0.04);
  const fullQuality = Boolean(options.capturingFrame) || !options.cameraMoving;
  return {
    radiusMm: Number(clampedRadius.toFixed(4)),
    depthRejectionEnabled: true,
    applyToClippedInterior: options.sectionClippingActive,
    suppressClippedExteriorShadow: options.sectionClippingActive,
    pass: fullQuality ? 'full-quality' : 'lightweight-interactive',
  };
}

export function serializeGraphicsSettings(settings: ViewportGraphicsSettings): string {
  return JSON.stringify(settings);
}

export function deserializeGraphicsSettings(raw: string | null | undefined): ViewportGraphicsSettings {
  if (!raw) {
    return { ...DEFAULT_VIEWPORT_GRAPHICS_SETTINGS };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ViewportGraphicsSettings>;
    const base = {
      ssaoEnabled: Boolean(parsed.ssaoEnabled),
      groundShadowsEnabled: Boolean(parsed.groundShadowsEnabled),
      displayQuality: parsed.displayQuality === 'high' ? 'high' : 'low',
      supersampling: Boolean(parsed.supersampling),
    } as const;
    return {
      ...base,
      preset: resolveGraphicsPreset(base),
    };
  } catch {
    return { ...DEFAULT_VIEWPORT_GRAPHICS_SETTINGS };
  }
}
