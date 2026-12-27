import { useCallback, useMemo, useState } from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { BuildTranslateFn } from '../buildModeTypes';
import {
  buildPartSummaryItems,
  togglePartHiddenKey,
  togglePartIsolatedKey,
} from '../BuildPartsAndVersionsPopover';

export interface UseBuildPartFiltersOptions {
  readonly bodies: readonly BodyResult[];
  readonly doc: StudioDoc;
  readonly render?: RenderSettings;
  readonly hiddenBodyKeys?: ReadonlySet<string>;
  readonly isolatedBodyKeys?: ReadonlySet<string>;
  readonly onChangePartFilters?: (next: {
    readonly hiddenKeys: ReadonlySet<string>;
    readonly isolatedKeys: ReadonlySet<string>;
  }) => void;
  readonly t: BuildTranslateFn;
}

export function useBuildPartFilters({
  bodies,
  doc,
  render,
  hiddenBodyKeys,
  isolatedBodyKeys,
  onChangePartFilters,
  t,
}: UseBuildPartFiltersOptions) {
  const [localHiddenBodyKeys, setLocalHiddenBodyKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [localIsolatedBodyKeys, setLocalIsolatedBodyKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const effectiveHiddenBodyKeys = hiddenBodyKeys ?? localHiddenBodyKeys;
  const effectiveIsolatedBodyKeys = isolatedBodyKeys ?? localIsolatedBodyKeys;

  const partItems = useMemo(
    () =>
      buildPartSummaryItems(
        bodies,
        doc,
        effectiveHiddenBodyKeys,
        effectiveIsolatedBodyKeys,
        index => t('buildMode.parts.fallbackName', { index }),
        render,
      ),
    [bodies, doc, effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, render, t],
  );

  const hasActivePartFilter =
    effectiveHiddenBodyKeys.size > 0 || effectiveIsolatedBodyKeys.size > 0;

  const updatePartFilters = useCallback(
    (next: {
      readonly hiddenKeys: ReadonlySet<string>;
      readonly isolatedKeys: ReadonlySet<string>;
    }) => {
      setLocalHiddenBodyKeys(next.hiddenKeys);
      setLocalIsolatedBodyKeys(next.isolatedKeys);
      onChangePartFilters?.(next);
    },
    [onChangePartFilters],
  );

  const handleTogglePartHidden = useCallback(
    (bodyKey: string) => {
      updatePartFilters(
        togglePartHiddenKey(effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, bodyKey),
      );
    },
    [effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, updatePartFilters],
  );

  const handleTogglePartIsolate = useCallback(
    (bodyKey: string) => {
      updatePartFilters(
        togglePartIsolatedKey(effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, bodyKey),
      );
    },
    [effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, updatePartFilters],
  );

  const handleTogglePartGroupHidden = useCallback(
    (bodyKeys: readonly string[]) => {
      if (bodyKeys.length === 0) return;
      const allHidden = bodyKeys.every(k => effectiveHiddenBodyKeys.has(k));
      const nextHidden = new Set(effectiveHiddenBodyKeys);
      const nextIsolated = new Set(effectiveIsolatedBodyKeys);
      for (const k of bodyKeys) {
        if (allHidden) {
          nextHidden.delete(k);
        } else {
          nextHidden.add(k);
          nextIsolated.delete(k);
        }
      }
      updatePartFilters({ hiddenKeys: nextHidden, isolatedKeys: nextIsolated });
    },
    [effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, updatePartFilters],
  );

  const handleTogglePartGroupIsolate = useCallback(
    (bodyKeys: readonly string[]) => {
      if (bodyKeys.length === 0) return;
      const allIsolated =
        effectiveIsolatedBodyKeys.size === bodyKeys.length
        && bodyKeys.every(k => effectiveIsolatedBodyKeys.has(k));
      if (allIsolated) {
        updatePartFilters({ hiddenKeys: new Set(effectiveHiddenBodyKeys), isolatedKeys: new Set() });
        return;
      }
      const nextHidden = new Set(effectiveHiddenBodyKeys);
      const nextIsolated = new Set<string>();
      for (const k of bodyKeys) {
        nextIsolated.add(k);
        nextHidden.delete(k);
      }
      updatePartFilters({ hiddenKeys: nextHidden, isolatedKeys: nextIsolated });
    },
    [effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, updatePartFilters],
  );

  const handleShowAllParts = useCallback(() => {
    updatePartFilters({ hiddenKeys: new Set(), isolatedKeys: new Set() });
  }, [updatePartFilters]);

  return {
    partItems,
    hasActivePartFilter,
    handleTogglePartHidden,
    handleTogglePartIsolate,
    handleTogglePartGroupHidden,
    handleTogglePartGroupIsolate,
    handleShowAllParts,
  };
}
