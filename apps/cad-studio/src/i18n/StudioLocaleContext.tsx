import * as React from 'react';
import type { ReactNode } from 'react';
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

const StudioLocaleContext =
  typeof React.createContext === 'function'
    ? React.createContext<StudioLocaleContextValue>(DEFAULT_VALUE)
    : null;

function readStudioLocaleContext(): StudioLocaleContextValue {
  if (!StudioLocaleContext || typeof React.useContext !== 'function') {
    return DEFAULT_VALUE;
  }
  try {
    return React.useContext(StudioLocaleContext);
  } catch {
    return DEFAULT_VALUE;
  }
}

export function StudioLocaleProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: StudioLocale;
}) {
  const [locale, setLocaleState] = React.useState<StudioLocale>(() => initialLocale ?? loadStudioLocale());

  React.useEffect(() => subscribeStudioLocale(setLocaleState), []);

  React.useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = React.useCallback((next: StudioLocale) => {
    saveStudioLocale(next);
    setLocaleState(next);
  }, []);

  const value = React.useMemo<StudioLocaleContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => translateStudioKey(locale, key, vars),
    }),
    [locale, setLocale],
  );

  if (!StudioLocaleContext) return <>{children}</>;
  return (
    <StudioLocaleContext.Provider value={value}>
      {children}
    </StudioLocaleContext.Provider>
  );
}

export function useStudioLocale(): StudioLocale {
  return readStudioLocaleContext().locale;
}

export function useSetStudioLocale(): (next: StudioLocale) => void {
  return readStudioLocaleContext().setLocale;
}

export function useStudioT(): StudioTranslateFn {
  return readStudioLocaleContext().t;
}
