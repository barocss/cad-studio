import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  ListFilter,
  Maximize2,
  PanelRightClose,
  Search,
  X,
} from 'lucide-react';
import type { LazyViewSpec } from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from '@/components/ui/kbd';
import { PanelCard } from '@/components/ui/panel';
import { isStaleChunkReloadInFlight } from '../StudioErrorBoundary';
import {
  getLabPackId,
  getStudioPluginChannels,
  loadEnabledLabPacks,
  OPTIONAL_LAB_PACK_IDS,
  saveEnabledLabPacks,
  setStudioPluginChannels,
  studioPluginHostV3,
  subscribeStudioPluginHostV3,
  toggleOptionalLabPack,
  type LabsPluginPackId,
  type StudioLabViewComponentProps,
  type StudioLabViewModule,
} from '../plugins/studioPluginHostV3';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  countVerificationLabsByCategory,
  countVerificationLabsByScope,
  filterVerificationLabs,
  findMatchingDisabledLabPacks,
  getVerificationLabIndexInCategory,
  getVerificationLabsForPacks,
  loadLabsWorkbenchMode,
  pickKoreanWaGwa,
  resolveCategorySelection,
  saveLabsWorkbenchMode,
  stepVerificationLabInCategory,
  VERIFICATION_LAB_CATEGORIES,
  VERIFICATION_LAB_CATEGORY_LABELS,
  VERIFICATION_LAB_ENTRIES,
  VERIFICATION_LAB_SCOPE_META_MAP,
  VERIFICATION_LAB_SCOPES,
  type LabsWorkbenchMode,
  type VerificationLabCategory,
  type VerificationLabCategoryFilter,
  type VerificationLabCategoryId,
  type VerificationLabEntry,
  type VerificationLabId,
  type VerificationLabScope,
  type VerificationLabScopeFilter,
  type VerificationLabSummaryKey,
} from './verificationLabsSearchModel';

export {
  VERIFICATION_LAB_CATEGORIES,
  VERIFICATION_LAB_ENTRIES,
  VERIFICATION_LAB_SCOPES,
  type LabsWorkbenchMode,
  type VerificationLabCategory,
  type VerificationLabCategoryId,
  type VerificationLabEntry,
  type VerificationLabId,
  type VerificationLabScope,
};

const LAZY_VIEW_CACHE = new Map<string, LazyExoticComponent<ComponentType<StudioLabViewComponentProps>>>();

interface PersistedLabsSelection {
  readonly category: VerificationLabCategoryId;
  readonly workbenchCategory: VerificationLabCategoryFilter;
  readonly scopeFilter: VerificationLabScopeFilter;
  readonly activeLab: VerificationLabId;
}

const LABS_SELECTION_STORAGE_KEY = 'studio.labs.selection.v1';
let inMemoryLabsSelection: PersistedLabsSelection | null = null;
let lastConsumedRequestedLabSeq: number | null = null;

export function loadPersistedLabsSelection(): PersistedLabsSelection {
  if (inMemoryLabsSelection) return inMemoryLabsSelection;
  const fallback: PersistedLabsSelection = {
    category: 'domain',
    workbenchCategory: 'all',
    scopeFilter: 'all',
    activeLab: 'direct-modeling',
  };
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(LABS_SELECTION_STORAGE_KEY) : null;
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedLabsSelection>;
    const validCat = VERIFICATION_LAB_CATEGORIES.some(c => c.id === parsed.category)
      ? parsed.category!
      : 'domain';
    const validWbCat: VerificationLabCategoryFilter =
      parsed.workbenchCategory === 'all' || VERIFICATION_LAB_CATEGORIES.some(c => c.id === parsed.workbenchCategory)
        ? parsed.workbenchCategory!
        : 'all';
    const validScope: VerificationLabScopeFilter =
      parsed.scopeFilter === 'all' || VERIFICATION_LAB_SCOPES.some(s => s.id === parsed.scopeFilter)
        ? parsed.scopeFilter!
        : 'all';
    const validLab = VERIFICATION_LAB_ENTRIES.some(e => e.id === parsed.activeLab)
      ? parsed.activeLab!
      : 'direct-modeling';
    const loaded: PersistedLabsSelection = {
      category: validCat,
      workbenchCategory: validWbCat,
      scopeFilter: validScope,
      activeLab: validLab,
    };
    inMemoryLabsSelection = loaded;
    return loaded;
  } catch {
    return fallback;
  }
}

export function savePersistedLabsSelection(next: PersistedLabsSelection): void {
  inMemoryLabsSelection = next;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(LABS_SELECTION_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

/** Test-only helper to reset persisted Labs selection state between unit tests. */
export function resetPersistedLabsSelectionForTest(): void {
  inMemoryLabsSelection = null;
  lastConsumedRequestedLabSeq = null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LABS_SELECTION_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted environments.
  }
}

function getLazyLabComponent(
  spec: LazyViewSpec,
): LazyExoticComponent<ComponentType<StudioLabViewComponentProps>> {
  let cached = LAZY_VIEW_CACHE.get(spec.id);
  if (!cached) {
    const loadOnce = async (): Promise<StudioLabViewModule> => {
      const mod = (await spec.load()) as Partial<StudioLabViewModule> | undefined;
      const resolved = mod && typeof mod === 'object' ? mod.default : undefined;
      if (typeof resolved !== 'function' && (typeof resolved !== 'object' || resolved === null)) {
        if (isStaleChunkReloadInFlight()) {
          return new Promise<never>(() => {});
        }
        throw new Error(`ChunkLoadError: lab view "${spec.id}" module export was unavailable.`);
      }
      return { default: resolved };
    };
    cached = lazy(async () => {
      try {
        return await loadOnce();
      } catch {
        if (isStaleChunkReloadInFlight()) {
          return new Promise<never>(() => {});
        }
        await new Promise<void>(resolve => { setTimeout(resolve, 60); });
        return loadOnce();
      }
    });
    LAZY_VIEW_CACHE.set(spec.id, cached);
  }
  return cached;
}

export interface VerificationLabsDrawerProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
  sandboxOriginName?: string | null;
  onRestoreFromSandbox?: () => void;
  onVerifyOriginIntact?: () => boolean;
  defaultOpen?: boolean;
  /** Optional external request to open the drawer and focus a specific lab section (#1525). */
  requestedLab?: { readonly id: VerificationLabId; readonly seq: number } | null;
}

/**
 * Unified `CadPluginV3`-backed Verification Labs Workbench:
 * - Resolves all 59 CAE, FEA, Manufacturing, AI, and Kernel qualification views dynamically from
 *   `studioPluginHostV3.listViews('inspector')` (`channel: 'lab'`), keeping cold-boot at 0 KB of Labs.
 * - Toggles seamlessly between Side-by-Side 3D Drawer (~460px) and Wide 2-Column Workbench (~1120px)
 *   with persisted layout preference, Escape collapse, scope badges, and EN/KO 1-line summaries.
 */
export function VerificationLabsDrawer({
  doc,
  onCommit,
  sandboxOriginName = null,
  onRestoreFromSandbox,
  onVerifyOriginIntact,
  defaultOpen = false,
  requestedLab = null,
}: VerificationLabsDrawerProps) {
  const t = useStudioT();
  const initialSel = useMemo(() => loadPersistedLabsSelection(), []);
  const [open, setOpen] = useState(defaultOpen);
  const [mode, setMode] = useState<LabsWorkbenchMode>(() => loadLabsWorkbenchMode());
  const [enabledPacks, setEnabledPacks] = useState<readonly LabsPluginPackId[]>(() => {
    const base = loadEnabledLabPacks();
    const activePackId = getLabPackId(initialSel.activeLab);
    return base.includes(activePackId) ? base : toggleOptionalLabPack(base, activePackId);
  });
  const [category, setCategory] = useState<VerificationLabCategoryId>(() => initialSel.category);
  const [workbenchCategory, setWorkbenchCategory] = useState<VerificationLabCategoryFilter>(() => initialSel.workbenchCategory);
  const [scopeFilter, setScopeFilter] = useState<VerificationLabScopeFilter>(() => initialSel.scopeFilter);
  const [activeLab, setActiveLab] = useState<VerificationLabId>(() => initialSel.activeLab);
  const [comboOpen, setComboOpen] = useState(false);
  const [mobileDirectoryOpen, setMobileDirectoryOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [hostTick, setHostTick] = useState(0);

  const comboRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const workbenchSearchRef = useRef<HTMLInputElement | null>(null);
  const drawerStageRef = useRef<HTMLDivElement | null>(null);
  const workbenchStageRef = useRef<HTMLDivElement | null>(null);
  // Single persistent portal host so toggling Drawer <-> Workbench reparents the live DOM subtree
  // without unmounting the active lab component or losing its execution results (#1905).
  const labHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.className = 'labs-persistent-host';
    return el;
  }, []);

  useEffect(() => subscribeStudioPluginHostV3(() => setHostTick(v => v + 1)), []);

  useEffect(() => {
    if (!requestedLab) return;
    if (lastConsumedRequestedLabSeq === requestedLab.seq) return;
    lastConsumedRequestedLabSeq = requestedLab.seq;
    const entry = VERIFICATION_LAB_ENTRIES.find(e => e.id === requestedLab.id);
    if (!entry) return;
    setOpen(true);
    setSearchQuery('');
    setScopeFilter('all');
    setComboOpen(false);
    setMobileDirectoryOpen(false);
    const packId = getLabPackId(entry.id);
    setEnabledPacks(prev => {
      if (prev.includes(packId)) return prev;
      const nextPacks = toggleOptionalLabPack(prev, packId);
      saveEnabledLabPacks(nextPacks);
      return nextPacks;
    });
    setActiveLab(entry.id);
    setCategory(entry.category);
  }, [requestedLab]);

  const enabledInspectorViews = useMemo(() => {
    void hostTick;
    return studioPluginHostV3.listViews('inspector');
  }, [hostTick]);

  const viewMap = useMemo(() => {
    const map = new Map<string, LazyViewSpec>();
    for (const v of enabledInspectorViews) map.set(v.id, v);
    return map;
  }, [enabledInspectorViews]);

  const labChannelEnabled = useMemo(() => {
    void hostTick;
    return studioPluginHostV3.isChannelEnabled('lab');
  }, [hostTick]);

  const isWorkbench = open && labChannelEnabled && mode === 'workbench';

  useLayoutEffect(() => {
    if (!labHostEl || !open || !labChannelEnabled) return;
    const target = isWorkbench ? workbenchStageRef.current : drawerStageRef.current;
    if (target && labHostEl.parentNode !== target) {
      target.appendChild(labHostEl);
    }
  }, [isWorkbench, labChannelEnabled, labHostEl, open]);

  const cleanupStaleSandboxOnLabSwitch = useCallback((nextLabId: VerificationLabId) => {
    if (nextLabId === activeLab) return;
    if (!sandboxOriginName || !onRestoreFromSandbox) return;
    // Clear leftover assembly/kinematics instances (e.g. 5 parts from 3D Kinematics & Sweep)
    // when switching to another lab so stale browser instances never mix across labs (#1905).
    if ((doc.instances?.length ?? 0) > 0) {
      onRestoreFromSandbox();
    }
  }, [activeLab, doc.instances?.length, onRestoreFromSandbox, sandboxOriginName]);

  const setPersistedMode = useCallback((next: LabsWorkbenchMode) => {
    setMode(next);
    saveLabsWorkbenchMode(next);
    setComboOpen(false);
    setMobileDirectoryOpen(false);
  }, []);

  const resolveSummary = useCallback((summaryKey: VerificationLabSummaryKey) => t(summaryKey), [t]);
  const resolveLabLabelById = useCallback((id: VerificationLabId) => {
    const key = `labsWorkbench.label.${id}`;
    const translated = (t as unknown as (k: string) => string)(key);
    return translated && translated !== key ? translated : '';
  }, [t]);

  const enabledLabEntries = useMemo(
    () => getVerificationLabsForPacks(enabledPacks),
    [enabledPacks],
  );

  const activeEntry = useMemo(
    () => enabledLabEntries.find(e => e.id === activeLab) ?? enabledLabEntries[0] ?? VERIFICATION_LAB_ENTRIES[0],
    [activeLab, enabledLabEntries],
  );

  const drawerFiltered = useMemo(
    () => filterVerificationLabs(searchQuery, category, scopeFilter, resolveSummary, enabledPacks, resolveLabLabelById),
    [searchQuery, category, scopeFilter, resolveSummary, enabledPacks, resolveLabLabelById],
  );

  const workbenchFiltered = useMemo(
    () => filterVerificationLabs(searchQuery, workbenchCategory, scopeFilter, resolveSummary, enabledPacks, resolveLabLabelById),
    [searchQuery, workbenchCategory, scopeFilter, resolveSummary, enabledPacks, resolveLabLabelById],
  );

  const disabledPackSearchHits = useMemo(
    () => findMatchingDisabledLabPacks(searchQuery, enabledPacks, resolveSummary, resolveLabLabelById),
    [searchQuery, enabledPacks, resolveSummary, resolveLabLabelById],
  );

  const scopeCountsAll = useMemo(
    () => countVerificationLabsByScope('all', enabledPacks),
    [enabledPacks],
  );
  const categoryCountsAll = useMemo(
    () => countVerificationLabsByCategory('all', enabledPacks),
    [enabledPacks],
  );
  const categoryCountsForScope = useMemo(
    () => countVerificationLabsByCategory(scopeFilter, enabledPacks),
    [scopeFilter, enabledPacks],
  );

  const position = useMemo(
    () => getVerificationLabIndexInCategory(activeLab, isWorkbench ? workbenchCategory : category, scopeFilter, enabledPacks),
    [activeLab, isWorkbench, workbenchCategory, category, scopeFilter, enabledPacks],
  );

  const updateEnabledPacks = useCallback((nextPacks: readonly LabsPluginPackId[], preferredLab?: VerificationLabEntry) => {
    setEnabledPacks(nextPacks);
    saveEnabledLabPacks(nextPacks);
    if (preferredLab) {
      setActiveLab(preferredLab.id);
      setCategory(preferredLab.category);
      return;
    }
    const allowed = getVerificationLabsForPacks(nextPacks);
    if (!allowed.some(e => e.id === activeLab)) {
      const fallback = allowed[0] ?? VERIFICATION_LAB_ENTRIES[0];
      setActiveLab(fallback.id);
      setCategory(fallback.category);
      setWorkbenchCategory('all');
    }
  }, [activeLab]);

  const handleToggleOptionalPack = useCallback((packId: LabsPluginPackId) => {
    const nextPacks = toggleOptionalLabPack(enabledPacks, packId);
    const wasEnabled = enabledPacks.includes(packId);
    if (!wasEnabled && packId === 'barocss.studio.labs.kernel-qa' && category === 'kernel') {
      const firstKernel = getVerificationLabsForPacks(nextPacks).find(e => e.category === 'kernel');
      updateEnabledPacks(nextPacks, firstKernel);
      return;
    }
    updateEnabledPacks(nextPacks);
  }, [category, enabledPacks, updateEnabledPacks]);

  const handleActivatePackForSearchHit = useCallback((packId: LabsPluginPackId, lab: VerificationLabEntry) => {
    const nextPacks = enabledPacks.includes(packId)
      ? enabledPacks
      : toggleOptionalLabPack(enabledPacks, packId);
    updateEnabledPacks(nextPacks, lab);
    setComboOpen(false);
    setMobileDirectoryOpen(false);
  }, [enabledPacks, updateEnabledPacks]);

  useEffect(() => {
    if (!comboOpen) return;
    setHighlightIdx(0);
    const id = requestAnimationFrame(() => searchInputRef.current?.focus());
    const onPointerDown = (ev: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(ev.target as Node)) {
        setComboOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [comboOpen]);

  useEffect(() => {
    if (!isWorkbench) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' || ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        setPersistedMode('drawer');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isWorkbench, setPersistedMode]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [searchQuery, category, scopeFilter]);

  const selectCategory = (nextCat: VerificationLabCategoryId) => {
    const transition = resolveCategorySelection(nextCat, enabledPacks, scopeFilter);
    if (transition.packsChanged) {
      setEnabledPacks(transition.nextPacks);
      saveEnabledLabPacks(transition.nextPacks);
    }
    setCategory(nextCat);
    if (transition.nextScopeFilter !== scopeFilter) {
      setScopeFilter(transition.nextScopeFilter);
    }
    if (transition.preferredLab) {
      cleanupStaleSandboxOnLabSwitch(transition.preferredLab.id);
      setActiveLab(transition.preferredLab.id);
    }
    setSearchQuery('');
  };

  const selectWorkbenchCategory = (nextCat: VerificationLabCategoryId) => {
    const transition = resolveCategorySelection(nextCat, enabledPacks, scopeFilter);
    if (transition.packsChanged) {
      updateEnabledPacks(transition.nextPacks, transition.preferredLab);
      setSearchQuery('');
    } else if (transition.preferredLab && activeEntry.category !== nextCat) {
      cleanupStaleSandboxOnLabSwitch(transition.preferredLab.id);
      setActiveLab(transition.preferredLab.id);
      setCategory(transition.preferredLab.category);
    }
    if (transition.nextScopeFilter !== scopeFilter) {
      setScopeFilter(transition.nextScopeFilter);
    }
    setWorkbenchCategory(nextCat);
  };

  const selectScope = (nextScope: VerificationLabScopeFilter) => {
    setScopeFilter(nextScope);
    if (nextScope === 'all') return;
    if (isWorkbench) {
      const catPool = enabledLabEntries.filter(
        e => e.scope === nextScope && (workbenchCategory === 'all' || e.category === workbenchCategory),
      );
      if (catPool.length === 0) {
        setWorkbenchCategory('all');
      }
      if (activeEntry.scope !== nextScope) {
        const first = catPool[0] ?? enabledLabEntries.find(e => e.scope === nextScope);
        if (first) {
          setActiveLab(first.id);
          setCategory(first.category);
        }
      }
    } else {
      const catPool = enabledLabEntries.filter(e => e.scope === nextScope && e.category === category);
      const target = catPool[0] ?? enabledLabEntries.find(e => e.scope === nextScope);
      if (target) {
        if (target.category !== category) setCategory(target.category);
        if (activeEntry.scope !== nextScope) setActiveLab(target.id);
      }
    }
  };

  const pickLab = (entry: VerificationLabEntry) => {
    cleanupStaleSandboxOnLabSwitch(entry.id);
    setActiveLab(entry.id);
    if (entry.category !== category) setCategory(entry.category);
    setComboOpen(false);
    setMobileDirectoryOpen(false);
  };

  const stepLab = (delta: -1 | 1) => {
    const next = stepVerificationLabInCategory(
      activeLab,
      isWorkbench ? workbenchCategory : category,
      delta,
      scopeFilter,
      enabledPacks,
    );
    cleanupStaleSandboxOnLabSwitch(next.id);
    setActiveLab(next.id);
    if (next.category !== category) setCategory(next.category);
  };

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    const list = drawerFiltered.entries;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (list.length > 0) setHighlightIdx(i => (i + 1) % list.length);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (list.length > 0) setHighlightIdx(i => (i - 1 + list.length) % list.length);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const target = list[highlightIdx] ?? list[0];
      if (target) pickLab(target);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      setComboOpen(false);
    }
  };

  const activeViewSpec = viewMap.get(activeLab) ?? null;
  const ActiveLabComponent = activeViewSpec ? getLazyLabComponent(activeViewSpec) : null;
  const effectiveCommit = useCallback(
    (next: StudioDoc, reset?: boolean) => onCommit(next, Boolean(reset)),
    [onCommit],
  );

  useEffect(() => {
    savePersistedLabsSelection({
      category,
      workbenchCategory,
      scopeFilter,
      activeLab,
    });
  }, [category, workbenchCategory, scopeFilter, activeLab]);

  const activeScopeMeta = VERIFICATION_LAB_SCOPE_META_MAP[activeEntry.scope];

  const renderScopeBadge = (scope: VerificationLabScope, compact = false) => {
    const meta = VERIFICATION_LAB_SCOPE_META_MAP[scope];
    return (
      <span
        className={`labs-scope-badge ${compact ? 'labs-scope-badge-compact' : ''}`}
        data-scope={scope}
        title={t(meta.hintKey)}
      >
        {t(meta.labelKey)}
      </span>
    );
  };

  const renderPackToggleBar = () => (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label={t('labsWorkbench.packs.barAria')}
      data-labs-pack-bar="true"
    >
      <span
        className="inline-flex h-7 items-center rounded-md border border-border/70 bg-muted/30 px-2 text-[12px] font-medium text-muted-foreground"
        title={t('labsWorkbench.packs.coreHint')}
        data-labs-pack-baseline="true"
      >
        {t('labsWorkbench.packs.coreBadge', { count: 17 })}
      </span>
      {OPTIONAL_LAB_PACK_IDS.map(packId => {
        const active = enabledPacks.includes(packId);
        const isCae = packId === 'barocss.studio.labs.cae-showcase';
        return (
          <Button
            key={packId}
            type="button"
            size="xs"
            variant="outline"
            data-labs-pack-toggle={packId}
            data-active={active ? 'true' : 'false'}
            aria-pressed={active}
            title={t(isCae ? 'labsWorkbench.packs.caeShowcaseHint' : 'labsWorkbench.packs.kernelQaHint')}
            onClick={() => handleToggleOptionalPack(packId)}
            className={`h-7 gap-1 px-2 text-[12px] ${
              active
                ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]'
                : 'border-border/80 bg-transparent font-medium text-foreground/80 hover:border-border hover:text-foreground'
            }`}
          >
            {active && <Check className="size-3.5 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />}
            <span>{t(isCae ? 'labsWorkbench.packs.caeShowcase' : 'labsWorkbench.packs.kernelQa')}</span>
          </Button>
        );
      })}
    </div>
  );

  const renderDisabledPackSearchPrompts = () => {
    if (disabledPackSearchHits.length === 0) return null;
    return (
      <div className="mt-1.5 flex flex-col gap-1 border-t border-[var(--line-soft)] pt-1.5" data-labs-disabled-pack-hits="true">
        {disabledPackSearchHits.map(hit => {
          const isCae = hit.packId === 'barocss.studio.labs.cae-showcase';
          const packLabel = t(isCae ? 'labsWorkbench.packs.caeShowcase' : 'labsWorkbench.packs.kernelQa');
          return (
            <Button
              key={hit.packId}
              type="button"
              size="xs"
              variant="outline"
              data-labs-enable-pack-hit={hit.packId}
              onClick={() => handleActivatePackForSearchHit(hit.packId, hit.firstLab)}
              className="h-auto w-full justify-between gap-2 border-primary/50 bg-primary/10 px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/20"
            >
              <span className="truncate">
                {t('labsWorkbench.packs.enablePackForMatches', { pack: packLabel, count: hit.matchCount })}
              </span>
              <span className="shrink-0 font-mono text-[11px]">{localizedLabLabel(hit.firstLab)}</span>
            </Button>
          );
        })}
      </div>
    );
  };

  const renderScopeFilterBar = (compact = false) => (
    <div
      className={`labs-scope-filter-bar ${compact ? 'labs-scope-filter-bar-compact' : ''}`}
      role="group"
      aria-label={t('labsWorkbench.scopeFilterAria')}
      data-labs-scope-bar="true"
    >
      <Button
        type="button"
        size="xs"
        variant="outline"
        data-labs-scope-chip="all"
        data-active={scopeFilter === 'all' ? 'true' : 'false'}
        aria-pressed={scopeFilter === 'all'}
        onClick={() => selectScope('all')}
        className={`labs-filter-chip ${
          scopeFilter === 'all'
            ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]'
            : 'border-border/80 bg-transparent text-foreground/80 hover:border-border hover:text-foreground'
        }`}
      >
        <span>{t('labsWorkbench.scopeAll')}</span>
        <span className="labs-chip-count">{scopeCountsAll.all}</span>
      </Button>
      {VERIFICATION_LAB_SCOPES.map(meta => {
        const active = scopeFilter === meta.id;
        return (
          <Button
            key={meta.id}
            type="button"
            size="xs"
            variant="outline"
            data-labs-scope-chip={meta.id}
            data-active={active ? 'true' : 'false'}
            aria-pressed={active}
            title={t(meta.hintKey)}
            onClick={() => selectScope(meta.id)}
            className={`labs-filter-chip ${
              active
                ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]'
                : 'border-border/80 bg-transparent text-foreground/80 hover:border-border hover:text-foreground'
            }`}
          >
            <span>{t(meta.labelKey)}</span>
            <span className="labs-chip-count">{scopeCountsAll[meta.id]}</span>
          </Button>
        );
      })}
    </div>
  );

  const localizedLabLabel = (entry: VerificationLabEntry): string => {
    const key = `labsWorkbench.label.${entry.id}`;
    const translated = (t as unknown as (k: string) => string)(key);
    return translated && translated !== key ? translated : entry.label;
  };

  const localizedCategoryLabel = (catId: VerificationLabCategoryId): string => {
    const key = ({
      domain: 'labs.category.domain',
      simulation: 'labs.category.simulation',
      'ai-agents': 'labs.category.aiAgents',
      kernel: 'labs.category.kernel',
    } as const)[catId];
    return t(key) || VERIFICATION_LAB_CATEGORY_LABELS[catId];
  };

  const renderActiveLabContent = () => (
    <Suspense fallback={<div className="labs-workbench-loading">{t('labsWorkbench.loadingLab')}</div>}>
      {ActiveLabComponent ? (
        <ActiveLabComponent
          doc={doc}
          onCommit={effectiveCommit}
          t={t as unknown as (key: string, vars?: Record<string, string | number>) => string}
          sandboxIsolated={Boolean(sandboxOriginName)}
          isOriginDocIntact={onVerifyOriginIntact}
        />
      ) : (
        <div className="labs-workbench-loading">{t('labsWorkbench.unavailableLab')}</div>
      )}
    </Suspense>
  );

  const workbenchPortal = isWorkbench && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="labs-workbench-backdrop"
          data-labs-workbench-overlay="true"
          onMouseDown={(ev) => {
            if (ev.target === ev.currentTarget) setPersistedMode('drawer');
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={t('labsWorkbench.title')}
            className="labs-workbench labs-workbench-shell"
            data-labs-workbench="true"
            data-labs-mode="workbench"
            data-plugin-v3-views={enabledInspectorViews.length}
          >
            {/* Top Workbench Header */}
            <header className="labs-workbench-header">
              <div className="flex min-w-0 items-center gap-2.5">
                <FlaskConical className="size-5 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
                <h2 className="m-0 truncate text-[16px] font-semibold tracking-tight text-foreground">
                  {t('labsWorkbench.title')} · {enabledLabEntries.length}
                </h2>
                <Badge variant="outline" className="h-5 shrink-0 px-1.5 font-mono text-[11px]">
                  SPI v3
                </Badge>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-labs-mobile-dir-toggle="true"
                  aria-expanded={mobileDirectoryOpen}
                  onClick={() => setMobileDirectoryOpen(v => !v)}
                  className="labs-mobile-dir-btn gap-1.5 text-[13px]"
                >
                  <ListFilter className="size-4 shrink-0" aria-hidden="true" />
                  <span>{t('labsWorkbench.directoryToggle', { count: workbenchFiltered.entries.length })}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-labs-mode-toggle="true"
                  data-labs-dock-btn="true"
                  title={t('labsWorkbench.dockTip')}
                  onClick={() => setPersistedMode('drawer')}
                  className="gap-2 border-primary/50 bg-primary/10 px-3 text-[13px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/20"
                >
                  <PanelRightClose className="size-4 shrink-0" aria-hidden="true" />
                  <span>{t('labsWorkbench.dockBtn')}</span>
                  <ShortcutKeys keys="Esc" />
                </Button>
              </div>
            </header>

            {/* 2-Column Workbench Body */}
            <div className="labs-workbench-body">
              {/* Left 280px Searchable Category & Scope Directory */}
              <aside
                className={`labs-workbench-sidebar ${mobileDirectoryOpen ? 'is-mobile-open' : ''}`}
                aria-label={t('labsWorkbench.directoryTitle')}
                data-labs-directory="true"
              >
                <div className="labs-workbench-sidebar-controls">
                  {/* Search input */}
                  <div className="labs-search-field">
                    <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <Input
                      ref={workbenchSearchRef}
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder={t('labsWorkbench.searchPlaceholder', { count: enabledLabEntries.length })}
                      aria-label={t('labsWorkbench.searchAria')}
                      data-labs-workbench-search="true"
                      className="h-9 border-0 bg-transparent px-1 text-[13px] shadow-none focus-visible:ring-0"
                    />
                    {searchQuery && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={t('labsWorkbench.clearSearchAria')}
                        onClick={() => {
                          setSearchQuery('');
                          workbenchSearchRef.current?.focus();
                        }}
                        className="size-6 shrink-0 px-0 text-muted-foreground"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>

                  {/* Official Lab Plugin Pack Toggles */}
                  {renderPackToggleBar()}

                  {/* Scope Filter Chips */}
                  {renderScopeFilterBar(false)}

                  {/* Category Filter Pills */}
                  <div
                    className="labs-category-pills"
                    role="group"
                    aria-label={t('labsWorkbench.categoryFilterAria')}
                    data-labs-category-bar="true"
                  >
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-labs-cat-chip="all"
                      aria-pressed={workbenchCategory === 'all'}
                      onClick={() => setWorkbenchCategory('all')}
                      className={`labs-filter-chip ${
                        workbenchCategory === 'all'
                          ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]'
                          : 'border-border/70 bg-transparent text-foreground/80'
                      }`}
                    >
                      <span>{t('labsWorkbench.categoryAll')}</span>
                      <span className="labs-chip-count">{categoryCountsForScope.all}</span>
                    </Button>
                    {VERIFICATION_LAB_CATEGORIES.map(cat => {
                      const active = workbenchCategory === cat.id;
                      const count = categoryCountsForScope[cat.id];
                      const canAutoEnableKernel = cat.id === 'kernel' && !enabledPacks.includes('barocss.studio.labs.kernel-qa');
                      return (
                        <Button
                          key={cat.id}
                          type="button"
                          size="xs"
                          variant="outline"
                          data-labs-cat-chip={cat.id}
                          aria-pressed={active}
                          disabled={categoryCountsAll[cat.id] === 0 && !canAutoEnableKernel}
                          onClick={() => selectWorkbenchCategory(cat.id)}
                          className={`labs-filter-chip ${
                            active
                              ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]'
                              : 'border-border/70 bg-transparent text-foreground/80'
                          }`}
                        >
                          <span>{localizedCategoryLabel(cat.id)}</span>
                          <span className="labs-chip-count">{canAutoEnableKernel ? '+16' : count}</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>

                {/* Scrollable 59-Lab Directory List */}
                <div className="labs-workbench-list" role="listbox" aria-label={t('labsWorkbench.directoryTitle')}>
                  {workbenchFiltered.entries.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 px-3 py-6 text-center text-[13px] text-muted-foreground">
                      <span>
                        {searchQuery.trim()
                          ? t('labsWorkbench.noMatches', {
                              query: searchQuery.trim(),
                              particle: pickKoreanWaGwa(searchQuery.trim()),
                            })
                          : t('labsWorkbench.noMatchesFiltered')}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setSearchQuery('');
                          setScopeFilter('all');
                          setWorkbenchCategory('all');
                        }}
                      >
                        {t('labsWorkbench.resetFilters')}
                      </Button>
                    </div>
                  ) : (
                    workbenchFiltered.entries.map(entry => {
                      const selected = entry.id === activeLab;
                      return (
                        <Button
                          key={entry.id}
                          type="button"
                          variant="ghost"
                          role="option"
                          aria-selected={selected}
                          data-lab-directory-item={entry.id}
                          data-lab-scope={entry.scope}
                          data-lab-pack={getLabPackId(entry.id)}
                          onClick={() => pickLab(entry)}
                          className={`labs-directory-card ${selected ? 'is-selected' : ''}`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span
                              className="truncate text-[13px] font-semibold text-foreground"
                              title={localizedLabLabel(entry)}
                            >
                              {localizedLabLabel(entry)}
                            </span>
                            {renderScopeBadge(entry.scope, true)}
                          </div>
                          <p className="m-0 line-clamp-2 w-full whitespace-normal text-left text-[12px] leading-snug font-normal text-muted-foreground">
                            {t(entry.summaryKey)}
                          </p>
                        </Button>
                      );
                    })
                  )}
                  {renderDisabledPackSearchPrompts()}
                </div>
              </aside>

              {/* Right Spacious Active Lab Inspector (~800px) */}
              <main className="labs-workbench-main" data-active-verification-lab={activeLab}>
                {sandboxOriginName && (
                  <div
                    className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/50 bg-primary/10 px-3 py-2 text-[12.5px]"
                    role="status"
                    data-labs-demo-sandbox="true"
                  >
                    <span className="font-medium text-foreground">
                      {t('labs.demoSandboxBadge', { name: sandboxOriginName })}
                    </span>
                    {onRestoreFromSandbox && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-labs-restore-user-doc="true"
                        onClick={onRestoreFromSandbox}
                        className="border-primary/60 text-[var(--studio-accent-text)]"
                      >
                        {t('labs.demoRestoreUserDoc', { name: sandboxOriginName })}
                      </Button>
                    )}
                  </div>
                )}
                <div className="labs-active-hero">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="m-0 text-[16px] font-semibold text-foreground">
                        {localizedLabLabel(activeEntry)}
                      </h3>
                      {renderScopeBadge(activeEntry.scope)}
                      <Badge variant="outline" className="h-5 px-2 font-mono text-[11px] text-muted-foreground">
                        {localizedCategoryLabel(activeEntry.category)}
                      </Badge>
                    </div>
                    <p className="m-0 mt-1 text-[13px] leading-relaxed text-muted-foreground">
                      {t(activeEntry.summaryKey)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[12px] text-muted-foreground tabular-nums">
                      {position.index}/{position.total}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t('labsWorkbench.prevLab')}
                      title={t('labsWorkbench.prevLab')}
                      data-lab-step-prev="true"
                      onClick={() => stepLab(-1)}
                      className="size-8 px-0"
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t('labsWorkbench.nextLab')}
                      title={t('labsWorkbench.nextLab')}
                      data-lab-step-next="true"
                      onClick={() => stepLab(1)}
                      className="size-8 px-0"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div className="labs-workbench-stage" ref={workbenchStageRef}>
                  {!labHostEl ? renderActiveLabContent() : null}
                </div>
              </main>
            </div>
          </section>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <div
        className={
          defaultOpen
            ? 'labs-workbench block px-3 py-2.5'
            : open
              ? 'labs-workbench block mt-2 border-t border-[var(--line-soft)] px-3 py-2.5'
              : 'labs-workbench block mt-2 border-t border-[var(--line-soft)] px-3 py-2'
        }
        data-verification-labs-drawer="true"
        data-labs-workbench="true"
        data-labs-mode={isWorkbench ? 'workbench' : 'drawer'}
        data-plugin-v3-views={enabledInspectorViews.length}
      >
        <div className="block-title flex items-center justify-between gap-2 text-[13px] font-semibold tracking-[0.02em] text-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <FlaskConical className="size-4 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
            <span className="truncate">{t('labsWorkbench.title')} · {enabledLabEntries.length}</span>
            <Badge variant="outline" className="h-5 shrink-0 px-1.5 font-mono text-[10.5px]">
              SPI v3
            </Badge>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {open && labChannelEnabled && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-labs-mode-toggle="true"
                data-labs-expand-btn="true"
                title={isWorkbench ? t('labsWorkbench.dockTip') : t('labsWorkbench.expandTip')}
                onClick={() => setPersistedMode(isWorkbench ? 'drawer' : 'workbench')}
                className="h-7 gap-1.5 border-primary/50 bg-primary/10 px-2.5 text-[12px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/20"
              >
                {isWorkbench ? (
                  <PanelRightClose className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Maximize2 className="size-4 shrink-0" aria-hidden="true" />
                )}
                <span>{isWorkbench ? t('labsWorkbench.dockBtn') : t('labsWorkbench.expandBtn')}</span>
              </Button>
            )}
            {!defaultOpen && (
              <Button
                type="button"
                size="xs"
                variant={open ? 'secondary' : 'outline'}
                data-verification-labs-toggle="true"
                onClick={() => setOpen(v => !v)}
              >
                {open
                  ? t('labsWorkbench.hideLabs')
                  : t('labsWorkbench.openCount', { count: enabledLabEntries.length })}
              </Button>
            )}
          </div>
        </div>

        {open && !labChannelEnabled && (
          <PanelCard variant="inset" className="mt-2.5 flex flex-col gap-2.5 p-3" data-lab-channel-disabled="true">
            <p className="m-0 text-[13px] leading-snug text-muted-foreground">
              {t('pluginLab.labChannelDisabledHint')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="self-start border border-primary/60 text-[13px] font-medium text-foreground"
              data-enable-lab-channel-btn="true"
              onClick={() => setStudioPluginChannels([...getStudioPluginChannels(), 'lab'])}
            >
              {t('pluginLab.enableLabChannelBtn')}
            </Button>
          </PanelCard>
        )}

        {open && labChannelEnabled && isWorkbench && (
          <PanelCard
            variant="inset"
            className="mt-2.5 flex flex-col gap-2.5 p-3.5"
            data-labs-expanded-placeholder="true"
          >
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
              <Maximize2 className="size-4 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
              <span>{t('labsWorkbench.expandedBannerTitle')}</span>
            </div>
            <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
              {t('labsWorkbench.expandedBannerHint')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPersistedMode('drawer')}
              className="self-start gap-2 border-primary/50 bg-primary/10 text-[13px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/20"
            >
              <PanelRightClose className="size-4 shrink-0" aria-hidden="true" />
              <span>{t('labsWorkbench.dockBtn')}</span>
              <ShortcutKeys keys="Esc" />
            </Button>
          </PanelCard>
        )}

        {open && sandboxOriginName && (
          <div
            className="mt-2.5 flex flex-col gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-2.5 py-2 text-[12px]"
            role="status"
            data-labs-demo-sandbox="true"
          >
            <span className="font-medium text-foreground">
              {t('labs.demoSandboxBadge', { name: sandboxOriginName })}
            </span>
            {onRestoreFromSandbox && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-labs-restore-user-doc="true"
                onClick={onRestoreFromSandbox}
                className="self-start border-primary/60 text-[var(--studio-accent-text)]"
              >
                {t('labs.demoRestoreUserDoc', { name: sandboxOriginName })}
              </Button>
            )}
          </div>
        )}

        {open && labChannelEnabled && !isWorkbench && (
          <div className="mt-2.5 flex flex-col gap-2.5">
            {/* Official Lab Plugin Pack Toggles (Core + Extensions default; CAE & Kernel QA opt-in) */}
            {renderPackToggleBar()}

            {/* Scope Filter Chips */}
            {renderScopeFilterBar(true)}

            {/* Category Rail (2x2 clean grid so CAE & LOD / AI & Agents never collide at 260px dock width) */}
            <div
              className="grid grid-cols-2 gap-1 rounded-lg border border-border/70 bg-background/60 p-1"
              role="tablist"
              aria-label={t('labsWorkbench.categoryFilterAria')}
              data-labs-category-grid="true"
            >
              {VERIFICATION_LAB_CATEGORIES.map(cat => {
                const active = category === cat.id;
                const catLabelKey = ({
                  domain: 'labs.category.domain',
                  simulation: 'labs.category.simulation',
                  'ai-agents': 'labs.category.aiAgents',
                  kernel: 'labs.category.kernel',
                } as const)[cat.id];
                return (
                  <Button
                    key={cat.id}
                    type="button"
                    size="xs"
                    variant={active ? 'outline' : 'ghost'}
                    role="tab"
                    aria-selected={active}
                    data-cad-tab={`lab-cat-${cat.id}`}
                    className={`h-7 min-w-0 w-full justify-center truncate px-2 text-[12px] ${
                      active
                        ? 'border-primary/60 bg-primary/15 font-semibold text-foreground shadow-xs hover:bg-primary/20'
                        : 'text-muted-foreground hover:text-foreground font-medium'
                    }`}
                    onClick={() => selectCategory(cat.id)}
                  >
                    <span className="truncate">{t(catLabelKey)}</span>
                  </Button>
                );
              })}
            </div>

            {/* Searchable Combobox Select (full-width row 1) + Scope Badge & Prev/Next Stepper (row 2) */}
            <div ref={comboRef} className="relative" data-verification-lab-combobox="true">
              <Button
                type="button"
                variant="outline"
                size="sm"
                role="combobox"
                aria-expanded={comboOpen}
                aria-haspopup="listbox"
                aria-controls="verification-labs-listbox"
                data-lab-combobox-trigger="true"
                onClick={() => setComboOpen(v => !v)}
                className="h-9 w-full min-w-0 justify-between gap-2 px-2.5 text-left text-[13px] font-medium"
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{localizedLabLabel(activeEntry)}</span>
                </span>
                <ChevronDown
                  className={`size-4 shrink-0 text-muted-foreground transition-transform ${comboOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </Button>
              <div className="mt-1.5 flex items-center justify-between gap-1.5" data-lab-stepper-row="true">
                <span className="min-w-0 truncate">{renderScopeBadge(activeEntry.scope, true)}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
                    {position.index}/{position.total}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-label={t('labsWorkbench.prevLab')}
                    title={t('labsWorkbench.prevLab')}
                    data-lab-step-prev="true"
                    onClick={() => stepLab(-1)}
                    className="size-7 shrink-0 px-0"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-label={t('labsWorkbench.nextLab')}
                    title={t('labsWorkbench.nextLab')}
                    data-lab-step-next="true"
                    onClick={() => stepLab(1)}
                    className="size-7 shrink-0 px-0"
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {comboOpen && (
                <div
                  className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-[var(--line-soft)] bg-popover shadow-xl"
                  data-lab-combobox-popover="true"
                >
                  <div className="flex items-center gap-1.5 border-b border-[var(--line-soft)] px-2.5 py-2">
                    <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <Input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder={t('labsWorkbench.searchPlaceholder', { count: enabledLabEntries.length })}
                      aria-label={t('labsWorkbench.searchAria')}
                      data-lab-combobox-search="true"
                      className="h-7 border-0 bg-transparent px-1 text-[13px] shadow-none focus-visible:ring-0"
                    />
                    {searchQuery && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={t('labsWorkbench.clearSearchAria')}
                        onClick={() => {
                          setSearchQuery('');
                          searchInputRef.current?.focus();
                        }}
                        className="size-6 shrink-0 px-0 text-muted-foreground"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-b border-[var(--line-soft)] bg-muted/20 px-2.5 py-1.5 text-[12px] text-muted-foreground">
                    <span>
                      {drawerFiltered.isGlobalSearch
                        ? t('labsWorkbench.matchSummaryGlobal', {
                            total: enabledLabEntries.length,
                            matches: drawerFiltered.entries.length,
                          })
                        : t('labsWorkbench.matchSummaryCategory', {
                            category: localizedCategoryLabel(category),
                            matches: drawerFiltered.entries.length,
                          })}
                    </span>
                    <span className="font-mono text-[11px]">↑↓ ↵</span>
                  </div>

                  <div
                    id="verification-labs-listbox"
                    role="listbox"
                    aria-label={t('labsWorkbench.title')}
                    className="max-h-72 overflow-y-auto p-1.5"
                  >
                    {drawerFiltered.entries.length === 0 ? (
                      <div className="px-2.5 py-4 text-center text-[13px] text-muted-foreground">
                        {searchQuery.trim()
                          ? t('labsWorkbench.noMatches', {
                              query: searchQuery.trim(),
                              particle: pickKoreanWaGwa(searchQuery.trim()),
                            })
                          : t('labsWorkbench.noMatchesFiltered')}
                      </div>
                    ) : (
                      drawerFiltered.entries.map((entry, idx) => {
                        const selected = entry.id === activeLab;
                        const highlighted = idx === highlightIdx;
                        return (
                          <Button
                            key={entry.id}
                            type="button"
                            variant="ghost"
                            size="sm"
                            role="option"
                            aria-selected={selected}
                            data-lab-option={entry.id}
                            data-lab-scope={entry.scope}
                            onMouseEnter={() => setHighlightIdx(idx)}
                            onClick={() => pickLab(entry)}
                            className={`h-auto w-full flex-col items-start gap-0.5 rounded-md px-2.5 py-2 text-left font-normal ${
                              selected
                                ? 'bg-primary/15 text-foreground'
                                : highlighted
                                  ? 'bg-muted/50 text-foreground'
                                  : 'text-foreground/90'
                            }`}
                          >
                            <span className="flex w-full items-center justify-between gap-1.5">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <Check
                                  className={`size-3.5 shrink-0 text-primary ${selected ? 'opacity-100' : 'opacity-0'}`}
                                  aria-hidden="true"
                                />
                                <span className="truncate text-[13px] font-medium">{localizedLabLabel(entry)}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                {renderScopeBadge(entry.scope, true)}
                                {drawerFiltered.isGlobalSearch && (
                                  <Badge variant="outline" className="h-4 shrink-0 px-1 font-mono text-[10px]">
                                    {localizedCategoryLabel(entry.category)}
                                  </Badge>
                                )}
                              </span>
                            </span>
                            <span className="line-clamp-1 w-full pl-5 text-[12px] text-muted-foreground">
                              {t(entry.summaryKey)}
                            </span>
                          </Button>
                        );
                      })
                    )}
                    {renderDisabledPackSearchPrompts()}
                  </div>
                </div>
              )}
            </div>

            {/* Active Lab Scope + 1-Line Summary Strip */}
            <div className="labs-drawer-summary-strip" data-active-lab-scope={activeEntry.scope}>
              <div className="flex items-center justify-between gap-2">
                {renderScopeBadge(activeEntry.scope)}
                <span className="truncate text-[12px] text-muted-foreground" title={t(activeScopeMeta.hintKey)}>
                  {t(activeScopeMeta.hintKey)}
                </span>
              </div>
              <p className="m-0 text-[12.5px] leading-snug text-foreground/90">
                {t(activeEntry.summaryKey)}
              </p>
            </div>

            {/* Single Active Lab View loaded lazily via CadPluginHostV3 */}
            <PanelCard
              variant="inset"
              data-active-verification-lab={activeLab}
              className="labs-workbench-stage break-words p-3"
            >
              <div ref={drawerStageRef}>
                {!labHostEl ? renderActiveLabContent() : null}
              </div>
            </PanelCard>
          </div>
        )}
      </div>

      {open && labChannelEnabled && labHostEl ? createPortal(renderActiveLabContent(), labHostEl) : null}
      {workbenchPortal}
    </>
  );
}
