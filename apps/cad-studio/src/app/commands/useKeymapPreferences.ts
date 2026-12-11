import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  formatCanonicalKeyChord,
  getShortcutLabel,
  KEYMAP_STORAGE_KEY,
  loadKeymapPreferences,
  sanitizeKeymapPreferences,
  saveKeymapPreferences,
  type KeymapPreferences,
  type KeymapPresetId,
} from './keymap';
import type { StudioCommandId } from './commandRegistry';

export interface KeymapPreferencesState {
  readonly preferences: KeymapPreferences;
  readonly persistent: boolean;
  readonly setPreset: (preset: KeymapPresetId) => void;
  readonly setCommandBinding: (commandId: StudioCommandId, chord: string) => void;
  readonly resetCommandBinding: (commandId: StudioCommandId) => void;
  readonly resetAll: () => void;
  readonly applyPreferences: (next: KeymapPreferences) => void;
  readonly getShortcut: (commandId: StudioCommandId) => string | null;
}

export function useKeymapPreferences(): KeymapPreferencesState {
  const [preferences, setPreferencesState] = useState<KeymapPreferences>(() => loadKeymapPreferences());
  const [persistent, setPersistent] = useState(true);

  const commit = useCallback((updater: (prev: KeymapPreferences) => KeymapPreferences) => {
    setPreferencesState(prev => {
      const next = updater(prev);
      setPersistent(saveKeymapPreferences(next));
      return next;
    });
  }, []);

  const setPreset = useCallback((preset: KeymapPresetId) => {
    commit(prev => Object.freeze({ preset, overrides: prev.overrides }));
  }, [commit]);

  const setCommandBinding = useCallback((commandId: StudioCommandId, chord: string) => {
    const normalized = formatCanonicalKeyChord(chord);
    if (!normalized) return;
    commit(prev => Object.freeze({
      preset: prev.preset,
      overrides: Object.freeze({
        ...prev.overrides,
        [commandId]: Object.freeze([normalized]),
      }),
    }));
  }, [commit]);

  const resetCommandBinding = useCallback((commandId: StudioCommandId) => {
    commit(prev => {
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[commandId];
      return Object.freeze({
        preset: prev.preset,
        overrides: Object.freeze(nextOverrides),
      });
    });
  }, [commit]);

  const resetAll = useCallback(() => {
    commit(prev => Object.freeze({
      preset: prev.preset,
      overrides: DEFAULT_KEYMAP_PREFERENCES.overrides,
    }));
  }, [commit]);

  const applyPreferences = useCallback((next: KeymapPreferences) => {
    const clean = sanitizeKeymapPreferences(next);
    commit(() => clean);
  }, [commit]);

  const getShortcut = useCallback(
    (commandId: StudioCommandId) => getShortcutLabel(commandId, preferences),
    [preferences],
  );

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === KEYMAP_STORAGE_KEY) {
        setPreferencesState(loadKeymapPreferences());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return {
    preferences,
    persistent,
    setPreset,
    setCommandBinding,
    resetCommandBinding,
    resetAll,
    applyPreferences,
    getShortcut,
  };
}

const KeymapContext = createContext<KeymapPreferences>(DEFAULT_KEYMAP_PREFERENCES);

export const KeymapProvider = KeymapContext.Provider;

export function useActiveKeymap(): KeymapPreferences {
  return useContext(KeymapContext);
}
