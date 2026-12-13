import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  loadStudioLocale,
  saveStudioLocale,
  subscribeStudioLocale,
  t as translateStudioKey,
  type StudioI18nKey,
  type StudioLocale,
} from './studioI18n';

export type StudioTranslateFn = (
  key: StudioI18nKey,
  vars?: Record<string, string | number>,
) => string;

interface StudioLocaleContextValue {
  readonly locale: StudioLocale;
  readonly setLocale: (next: StudioLocale) => void;
  readonly t: StudioTranslateFn;
}

const DEFAULT_VALUE: StudioLocaleContextValue = {
  locale: 'en',
  setLocale: (next) => {
    saveStudioLocale(next);
  },
  t: (key, vars) => translateStudioKey('en', key, vars),
};

const StudioLocaleContext = createContext<StudioLocaleContextValue>(DEFAULT_VALUE);

export function StudioLocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<StudioLocale>(() => loadStudioLocale());

  useEffect(() => subscribeStudioLocale(setLocaleState), []);

  const setLocale = useCallback((next: StudioLocale) => {
    saveStudioLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo<StudioLocaleContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => translateStudioKey(locale, key, vars),
    }),
    [locale, setLocale],
  );

  return (
    <StudioLocaleContext.Provider value={value}>
      {children}
    </StudioLocaleContext.Provider>
  );
}

export function useStudioLocale(): StudioLocale {
  return useContext(StudioLocaleContext).locale;
}

export function useSetStudioLocale(): (next: StudioLocale) => void {
  return useContext(StudioLocaleContext).setLocale;
}

export function useStudioT(): StudioTranslateFn {
  return useContext(StudioLocaleContext).t;
}
