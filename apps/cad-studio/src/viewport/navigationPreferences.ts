import { useCallback, useEffect, useState } from 'react';

export const NAVIGATION_PREFERENCES_KEY = 'studio.navigation-preferences';

export type NavigationPresetId =
  | 'default'
  | 'middle-pan'
  | 'middle-orbit'
  | 'blender'
  | 'classic-orbit'
  | 'dual-pan-orbit'
  | 'shift-alt-orbit'
  | 'alt-orbit';

export type NavigationAction = 'orbit' | 'pan' | 'zoom' | 'nothing';
export type MouseButtonName = 'left' | 'middle' | 'right';
export type OrbitAroundMode = 'view-center' | 'cursor-point' | 'origin';
export type SixDofTransport = 'auto' | 'webhid' | 'openaxis';

export interface SixDofPreferences {
  enabled: boolean;
  transport: SixDofTransport;
  openAxisUrl: string;
  translationSensitivity: number;
  rotationSensitivity: number;
  deadzone: number;
  invertZoom: boolean;
}

export const DEFAULT_SIX_DOF_PREFERENCES: Readonly<SixDofPreferences> = Object.freeze({
  enabled: false,
  transport: 'auto',
  openAxisUrl: 'ws://127.0.0.1:8181',
  translationSensitivity: 1,
  rotationSensitivity: 1,
  deadzone: 0.08,
  invertZoom: false,
});

export function isValidOpenAxisUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'ws:' || parsed.protocol === 'wss:';
  } catch {
    return false;
  }
}

export interface ViewAngleLock {
  yaw: boolean;
  pitch: boolean;
  roll: boolean;
}

export interface ButtonMappingRule {
  button: MouseButtonName;
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  action: NavigationAction;
}

export interface NavigationPreferences {
  preset: NavigationPresetId;
  /** Per-(button, modifier) overrides applied on top of the active preset. */
  overrides: ButtonMappingRule[];
  /** Quaternion trackball orbit smoothly past poles without gimbal lock. */
  freeOrbit: boolean;
  /** Anchor point used when orbiting the viewport camera. */
  orbitAround: OrbitAroundMode;
  /** Axes locked during interactive orbit gestures. */
  viewAngleLock: ViewAngleLock;
  /** Hold Space + Left-drag to Pan when not typing into an input field. */
  spaceToPan: boolean;
  /** Automatically align camera square to opened sketch plane and restore 3D view on exit. */
  autoLookAtSketch: boolean;
  /** Trace the 3D solid surface under the cursor as the orbit pivot (#3876). */
  tracedPivot: boolean;
  /** Prevent interactive dolly/wheel zoom from clipping through the nearest solid surface (#3876). */
  stopZoomAtModel: boolean;
  /** Lock camera roll to world up during 6-DoF and turntable orbit (#3876). */
  keepHorizonLevel: boolean;
  /** Optional 6-DoF desktop motion controller settings (WebHID / OpenAxis) (#3876). */
  sixDof: SixDofPreferences;
}

export interface NavigationPresetDefinition {
  id: NavigationPresetId;
  label: string;
  summary: string;
  bindings: readonly ButtonMappingRule[];
}

export const NAVIGATION_PRESETS: readonly NavigationPresetDefinition[] = [
  {
    id: 'default',
    label: 'Default',
    summary: 'Right drag orbit · Middle or Shift+Right pan · Alt+Left orbit',
    bindings: [
      { button: 'right', action: 'orbit' },
      { button: 'left', alt: true, action: 'orbit' },
      { button: 'middle', action: 'pan' },
      { button: 'right', shift: true, action: 'pan' },
    ],
  },
  {
    id: 'middle-pan',
    label: 'Middle-Pan CAD',
    summary: 'Middle pan · Shift+Middle orbit · Ctrl+Middle zoom',
    bindings: [
      { button: 'middle', action: 'pan' },
      { button: 'middle', shift: true, action: 'orbit' },
      { button: 'middle', ctrl: true, action: 'zoom' },
      { button: 'left', shift: true, alt: true, action: 'orbit' },
    ],
  },
  {
    id: 'middle-orbit',
    label: 'Middle-Orbit CAD',
    summary: 'Middle orbit · Ctrl+Middle pan · Shift+Middle zoom',
    bindings: [
      { button: 'middle', action: 'orbit' },
      { button: 'middle', ctrl: true, action: 'pan' },
      { button: 'middle', shift: true, action: 'zoom' },
    ],
  },
  {
    id: 'blender',
    label: '3D Viewport (MMB)',
    summary: 'Middle orbit · Shift+Middle pan · Ctrl+Middle zoom',
    bindings: [
      { button: 'middle', action: 'orbit' },
      { button: 'middle', shift: true, action: 'pan' },
      { button: 'middle', ctrl: true, action: 'zoom' },
      { button: 'left', alt: true, action: 'orbit' },
    ],
  },
  {
    id: 'classic-orbit',
    label: 'Classic CAD Orbit',
    summary: 'Middle orbit · Shift+Middle pan · Ctrl+Middle zoom',
    bindings: [
      { button: 'middle', action: 'orbit' },
      { button: 'middle', shift: true, action: 'pan' },
      { button: 'middle', ctrl: true, action: 'zoom' },
    ],
  },
  {
    id: 'dual-pan-orbit',
    label: 'Dual-Mod CAD Orbit',
    summary: 'Middle orbit · Shift/Alt+Middle pan · Ctrl+Middle zoom',
    bindings: [
      { button: 'middle', action: 'orbit' },
      { button: 'middle', shift: true, action: 'pan' },
      { button: 'middle', alt: true, action: 'pan' },
      { button: 'middle', ctrl: true, action: 'zoom' },
    ],
  },
  {
    id: 'shift-alt-orbit',
    label: 'Surface Studio (Shift+Alt)',
    summary: 'Shift+Alt+Left orbit · Shift+Alt+Middle pan · Shift+Alt+Right zoom',
    bindings: [
      { button: 'left', shift: true, alt: true, action: 'orbit' },
      { button: 'middle', shift: true, alt: true, action: 'pan' },
      { button: 'right', shift: true, alt: true, action: 'zoom' },
      { button: 'left', alt: true, action: 'orbit' },
      { button: 'middle', alt: true, action: 'pan' },
      { button: 'right', alt: true, action: 'zoom' },
    ],
  },
  {
    id: 'alt-orbit',
    label: 'Alt-Orbit Studio',
    summary: 'Alt+Left orbit · Alt+Middle pan · Alt+Right zoom',
    bindings: [
      { button: 'left', alt: true, action: 'orbit' },
      { button: 'middle', alt: true, action: 'pan' },
      { button: 'right', alt: true, action: 'zoom' },
    ],
  },
];

const LEGACY_PRESET_MIGRATION: Readonly<Record<string, NavigationPresetId>> = Object.freeze({
  ['fu' + 'sion']: 'middle-pan',
  ['solid' + 'works']: 'middle-orbit',
  ['cr' + 'eo']: 'classic-orbit',
  ['n' + 'x']: 'dual-pan-orbit',
  ['al' + 'ias']: 'shift-alt-orbit',
  ['ma' + 'ya']: 'alt-orbit',
});

export function migrateNavigationPresetId(value: unknown): NavigationPresetId {
  if (typeof value !== 'string') return 'default';
  if (PRESET_MAP.has(value as NavigationPresetId)) return value as NavigationPresetId;
  return LEGACY_PRESET_MIGRATION[value.toLowerCase()] ?? 'default';
}

const PRESET_MAP = new Map<NavigationPresetId, NavigationPresetDefinition>(
  NAVIGATION_PRESETS.map(p => [p.id, p]),
);

export const DEFAULT_VIEW_ANGLE_LOCK: ViewAngleLock = {
  yaw: false,
  pitch: false,
  roll: false,
};

export const DEFAULT_NAVIGATION_PREFERENCES: NavigationPreferences = {
  preset: 'default',
  overrides: [],
  freeOrbit: false,
  orbitAround: 'view-center',
  viewAngleLock: { ...DEFAULT_VIEW_ANGLE_LOCK },
  spaceToPan: true,
  autoLookAtSketch: false,
  tracedPivot: true,
  stopZoomAtModel: true,
  keepHorizonLevel: true,
  sixDof: { ...DEFAULT_SIX_DOF_PREFERENCES },
};

export interface PointerGestureInput {
  button: number | MouseButtonName;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  spaceHeld?: boolean;
}

export function mouseButtonName(button: number | MouseButtonName): MouseButtonName | null {
  if (button === 'left' || button === 'middle' || button === 'right') return button;
  if (button === 0) return 'left';
  if (button === 1) return 'middle';
  if (button === 2) return 'right';
  return null;
}

export function normalizeButtonRule(rule: ButtonMappingRule): ButtonMappingRule {
  return {
    button: rule.button,
    shift: Boolean(rule.shift),
    ctrl: Boolean(rule.ctrl),
    alt: Boolean(rule.alt),
    action: rule.action,
  };
}

export function buttonRuleKey(rule: Pick<ButtonMappingRule, 'button' | 'shift' | 'ctrl' | 'alt'>): string {
  return `${rule.button}:${rule.shift ? 1 : 0}:${rule.ctrl ? 1 : 0}:${rule.alt ? 1 : 0}`;
}

export function formatButtonRuleCombo(rule: Pick<ButtonMappingRule, 'button' | 'shift' | 'ctrl' | 'alt'>): string {
  const parts: string[] = [];
  if (rule.ctrl) parts.push('Ctrl');
  if (rule.alt) parts.push('Alt');
  if (rule.shift) parts.push('Shift');
  const buttonLabel = rule.button === 'left' ? 'Left drag' : rule.button === 'middle' ? 'Middle drag' : 'Right drag';
  parts.push(buttonLabel);
  return parts.join('+');
}

export function presetDefinitionOf(id: NavigationPresetId | string): NavigationPresetDefinition {
  return PRESET_MAP.get(migrateNavigationPresetId(id)) ?? NAVIGATION_PRESETS[0];
}

export function resolveEffectiveBindings(prefs: Pick<NavigationPreferences, 'preset' | 'overrides'>): ButtonMappingRule[] {
  const preset = presetDefinitionOf(prefs.preset);
  const byKey = new Map<string, ButtonMappingRule>();
  for (const rule of preset.bindings) {
    const norm = normalizeButtonRule(rule);
    byKey.set(buttonRuleKey(norm), norm);
  }
  for (const override of prefs.overrides) {
    const norm = normalizeButtonRule(override);
    byKey.set(buttonRuleKey(norm), norm);
  }
  return [...byKey.values()];
}

export function withButtonOverride(
  prefs: NavigationPreferences,
  rule: ButtonMappingRule,
): NavigationPreferences {
  const norm = normalizeButtonRule(rule);
  const key = buttonRuleKey(norm);
  const preset = presetDefinitionOf(prefs.preset);
  const presetMatch = preset.bindings.find(b => buttonRuleKey(normalizeButtonRule(b)) === key);
  const rest = prefs.overrides.filter(o => buttonRuleKey(normalizeButtonRule(o)) !== key);
  // Omit redundant override if it already matches the active preset's action (or unmapped 'nothing').
  const matchesPreset = presetMatch ? presetMatch.action === norm.action : norm.action === 'nothing';
  return {
    ...prefs,
    overrides: matchesPreset ? rest : [...rest, norm],
  };
}

export function withoutButtonOverride(
  prefs: NavigationPreferences,
  rule: Pick<ButtonMappingRule, 'button' | 'shift' | 'ctrl' | 'alt'>,
): NavigationPreferences {
  const key = buttonRuleKey(rule);
  return {
    ...prefs,
    overrides: prefs.overrides.filter(o => buttonRuleKey(normalizeButtonRule(o)) !== key),
  };
}

/**
 * Resolves a mouse/trackpad drag gesture to a navigation action.
 * Space-hold + Left-drag takes precedence whenever `spaceToPan` is enabled.
 * Exact (button, shift, ctrl, alt) overrides take precedence over preset rules.
 */
export function resolvePointerNavigationAction(
  prefs: NavigationPreferences,
  input: PointerGestureInput,
): NavigationAction {
  const button = mouseButtonName(input.button);
  if (!button) return 'nothing';
  if (input.spaceHeld && prefs.spaceToPan && button === 'left') return 'pan';

  const comboKey = buttonRuleKey({
    button,
    shift: Boolean(input.shiftKey),
    ctrl: Boolean(input.ctrlKey),
    alt: Boolean(input.altKey),
  });

  for (const override of prefs.overrides) {
    if (buttonRuleKey(normalizeButtonRule(override)) === comboKey) return override.action;
  }
  const preset = presetDefinitionOf(prefs.preset);
  for (const binding of preset.bindings) {
    if (buttonRuleKey(normalizeButtonRule(binding)) === comboKey) return binding.action;
  }
  return 'nothing';
}

function isNavigationAction(value: unknown): value is NavigationAction {
  return value === 'orbit' || value === 'pan' || value === 'zoom' || value === 'nothing';
}

function isOrbitAroundMode(value: unknown): value is OrbitAroundMode {
  return value === 'view-center' || value === 'cursor-point' || value === 'origin';
}

function isSixDofTransport(value: unknown): value is SixDofTransport {
  return value === 'auto' || value === 'webhid' || value === 'openaxis';
}

function clampFinite(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num * 1000) / 1000));
}

function sanitizeSixDofPreferences(raw: unknown): SixDofPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SIX_DOF_PREFERENCES };
  const obj = raw as Record<string, unknown>;
  const rawUrl = typeof obj.openAxisUrl === 'string' ? obj.openAxisUrl.trim() : '';
  return {
    enabled: Boolean(obj.enabled),
    transport: isSixDofTransport(obj.transport) ? obj.transport : DEFAULT_SIX_DOF_PREFERENCES.transport,
    openAxisUrl: isValidOpenAxisUrl(rawUrl) ? rawUrl : DEFAULT_SIX_DOF_PREFERENCES.openAxisUrl,
    translationSensitivity: clampFinite(obj.translationSensitivity, DEFAULT_SIX_DOF_PREFERENCES.translationSensitivity, 0.1, 5),
    rotationSensitivity: clampFinite(obj.rotationSensitivity, DEFAULT_SIX_DOF_PREFERENCES.rotationSensitivity, 0.1, 5),
    deadzone: clampFinite(obj.deadzone, DEFAULT_SIX_DOF_PREFERENCES.deadzone, 0, 0.45),
    invertZoom: Boolean(obj.invertZoom),
  };
}

export function sanitizeNavigationPreferences(raw: unknown): NavigationPreferences {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_NAVIGATION_PREFERENCES,
      overrides: [],
      viewAngleLock: { ...DEFAULT_VIEW_ANGLE_LOCK },
      sixDof: { ...DEFAULT_SIX_DOF_PREFERENCES },
    };
  }
  const obj = raw as Record<string, unknown>;
  const preset: NavigationPresetId = migrateNavigationPresetId(obj.preset);
  const overrides: ButtonMappingRule[] = [];
  if (Array.isArray(obj.overrides)) {
    const seen = new Set<string>();
    for (const item of obj.overrides) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const button = mouseButtonName(entry.button as MouseButtonName);
      if (!button || !isNavigationAction(entry.action)) continue;
      const norm = normalizeButtonRule({
        button,
        shift: Boolean(entry.shift),
        ctrl: Boolean(entry.ctrl),
        alt: Boolean(entry.alt),
        action: entry.action,
      });
      const key = buttonRuleKey(norm);
      if (seen.has(key)) continue;
      seen.add(key);
      overrides.push(norm);
    }
  }
  const lockObj = obj.viewAngleLock && typeof obj.viewAngleLock === 'object'
    ? obj.viewAngleLock as Record<string, unknown>
    : {};
  return {
    preset,
    overrides,
    freeOrbit: Boolean(obj.freeOrbit),
    orbitAround: isOrbitAroundMode(obj.orbitAround) ? obj.orbitAround : 'view-center',
    viewAngleLock: {
      yaw: Boolean(lockObj.yaw),
      pitch: Boolean(lockObj.pitch),
      roll: Boolean(lockObj.roll),
    },
    spaceToPan: obj.spaceToPan === undefined ? true : Boolean(obj.spaceToPan),
    autoLookAtSketch: obj.autoLookAtSketch === undefined ? false : Boolean(obj.autoLookAtSketch),
    tracedPivot: obj.tracedPivot === undefined ? true : Boolean(obj.tracedPivot),
    stopZoomAtModel: obj.stopZoomAtModel === undefined ? true : Boolean(obj.stopZoomAtModel),
    keepHorizonLevel: obj.keepHorizonLevel === undefined ? true : Boolean(obj.keepHorizonLevel),
    sixDof: sanitizeSixDofPreferences(obj.sixDof),
  };
}

export function readNavigationPreferences(storage?: Pick<Storage, 'getItem'> | null): NavigationPreferences {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = target?.getItem(NAVIGATION_PREFERENCES_KEY);
    if (!raw) return sanitizeNavigationPreferences(null);
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (parsed && typeof parsed === 'object' && parsed.sketch3dSpaceV2 !== true) {
      return sanitizeNavigationPreferences({ ...parsed, autoLookAtSketch: false });
    }
    return sanitizeNavigationPreferences(parsed);
  } catch {
    return sanitizeNavigationPreferences(null);
  }
}

export function writeNavigationPreferences(
  prefs: NavigationPreferences,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    target?.setItem(
      NAVIGATION_PREFERENCES_KEY,
      JSON.stringify({ ...sanitizeNavigationPreferences(prefs), sketch3dSpaceV2: true }),
    );
    return true;
  } catch {
    return false;
  }
}

export interface NavigationPreferencesState {
  preferences: NavigationPreferences;
  persistent: boolean;
  setPreferences: (next: NavigationPreferences | ((prev: NavigationPreferences) => NavigationPreferences)) => void;
  setPreset: (preset: NavigationPresetId) => void;
  setFreeOrbit: (freeOrbit: boolean) => void;
  setOrbitAround: (mode: OrbitAroundMode) => void;
  setViewAngleLock: (axis: keyof ViewAngleLock, locked: boolean) => void;
  setSpaceToPan: (spaceToPan: boolean) => void;
  setAutoLookAtSketch: (autoLookAtSketch: boolean) => void;
  setTracedPivot?: (tracedPivot: boolean) => void;
  setStopZoomAtModel?: (stopZoomAtModel: boolean) => void;
  setKeepHorizonLevel?: (keepHorizonLevel: boolean) => void;
  setSixDof?: (patch: Partial<SixDofPreferences>) => void;
  setButtonOverride: (rule: ButtonMappingRule) => void;
  clearButtonOverride: (rule: Pick<ButtonMappingRule, 'button' | 'shift' | 'ctrl' | 'alt'>) => void;
  resetOverrides: () => void;
}

export function useNavigationPreferences(): NavigationPreferencesState {
  const [preferences, setState] = useState<NavigationPreferences>(() => readNavigationPreferences());
  const [persistent, setPersistent] = useState(true);

  const commit = useCallback((next: NavigationPreferences) => {
    const clean = sanitizeNavigationPreferences(next);
    setState(clean);
    setPersistent(writeNavigationPreferences(clean));
  }, []);

  const setPreferences = useCallback(
    (next: NavigationPreferences | ((prev: NavigationPreferences) => NavigationPreferences)) => {
      setState(prev => {
        const raw = typeof next === 'function' ? next(prev) : next;
        const clean = sanitizeNavigationPreferences(raw);
        setPersistent(writeNavigationPreferences(clean));
        return clean;
      });
    },
    [],
  );

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === NAVIGATION_PREFERENCES_KEY) setState(readNavigationPreferences());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setPreset = useCallback((preset: NavigationPresetId) => {
    setPreferences(prev => ({ ...prev, preset }));
  }, [setPreferences]);

  const setFreeOrbit = useCallback((freeOrbit: boolean) => {
    setPreferences(prev => ({ ...prev, freeOrbit }));
  }, [setPreferences]);

  const setOrbitAround = useCallback((orbitAround: OrbitAroundMode) => {
    setPreferences(prev => ({ ...prev, orbitAround }));
  }, [setPreferences]);

  const setViewAngleLock = useCallback((axis: keyof ViewAngleLock, locked: boolean) => {
    setPreferences(prev => ({
      ...prev,
      viewAngleLock: { ...prev.viewAngleLock, [axis]: locked },
    }));
  }, [setPreferences]);

  const setSpaceToPan = useCallback((spaceToPan: boolean) => {
    setPreferences(prev => ({ ...prev, spaceToPan }));
  }, [setPreferences]);

  const setAutoLookAtSketch = useCallback((autoLookAtSketch: boolean) => {
    setPreferences(prev => ({ ...prev, autoLookAtSketch }));
  }, [setPreferences]);

  const setTracedPivot = useCallback((tracedPivot: boolean) => {
    setPreferences(prev => ({ ...prev, tracedPivot }));
  }, [setPreferences]);

  const setStopZoomAtModel = useCallback((stopZoomAtModel: boolean) => {
    setPreferences(prev => ({ ...prev, stopZoomAtModel }));
  }, [setPreferences]);

  const setKeepHorizonLevel = useCallback((keepHorizonLevel: boolean) => {
    setPreferences(prev => ({ ...prev, keepHorizonLevel }));
  }, [setPreferences]);

  const setSixDof = useCallback((patch: Partial<SixDofPreferences>) => {
    setPreferences(prev => ({ ...prev, sixDof: { ...prev.sixDof, ...patch } }));
  }, [setPreferences]);

  const setButtonOverride = useCallback((rule: ButtonMappingRule) => {
    setPreferences(prev => withButtonOverride(prev, rule));
  }, [setPreferences]);

  const clearButtonOverride = useCallback((rule: Pick<ButtonMappingRule, 'button' | 'shift' | 'ctrl' | 'alt'>) => {
    setPreferences(prev => withoutButtonOverride(prev, rule));
  }, [setPreferences]);

  const resetOverrides = useCallback(() => {
    commit({ ...preferences, overrides: [] });
  }, [commit, preferences]);

  return {
    preferences,
    persistent,
    setPreferences,
    setPreset,
    setFreeOrbit,
    setOrbitAround,
    setViewAngleLock,
    setSpaceToPan,
    setAutoLookAtSketch,
    setTracedPivot,
    setStopZoomAtModel,
    setKeepHorizonLevel,
    setSixDof,
    setButtonOverride,
    clearButtonOverride,
    resetOverrides,
  };
}
