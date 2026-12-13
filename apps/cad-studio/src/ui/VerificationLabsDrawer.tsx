import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ComponentType, type LazyExoticComponent } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, FlaskConical, Search, X } from 'lucide-react';
import type { LazyViewSpec } from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DockTab, DockTabs } from '@/components/ui/inspector';
import { PanelCard } from '@/components/ui/panel';
import {
  getStudioPluginChannels,
  setStudioPluginChannels,
  studioPluginHostV3,
  subscribeStudioPluginHostV3,
  type StudioLabViewComponentProps,
  type StudioLabViewModule,
} from '../plugins/studioPluginHostV3';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  filterVerificationLabs,
  getVerificationLabIndexInCategory,
  stepVerificationLabInCategory,
  VERIFICATION_LAB_CATEGORIES,
  VERIFICATION_LAB_CATEGORY_LABELS,
  VERIFICATION_LAB_ENTRIES,
  type VerificationLabCategory,
  type VerificationLabCategoryId,
  type VerificationLabEntry,
  type VerificationLabId,
} from './verificationLabsSearchModel';

export {
  VERIFICATION_LAB_CATEGORIES,
  VERIFICATION_LAB_ENTRIES,
  type VerificationLabCategory,
  type VerificationLabCategoryId,
  type VerificationLabEntry,
  type VerificationLabId,
};

const LAZY_VIEW_CACHE = new Map<string, LazyExoticComponent<ComponentType<StudioLabViewComponentProps>>>();

function getLazyLabComponent(
  spec: LazyViewSpec,
): LazyExoticComponent<ComponentType<StudioLabViewComponentProps>> {
  let cached = LAZY_VIEW_CACHE.get(spec.id);
  if (!cached) {
    cached = lazy(() => spec.load() as Promise<StudioLabViewModule>);
    LAZY_VIEW_CACHE.set(spec.id, cached);
  }
  return cached;
}

export interface VerificationLabsDrawerProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
  defaultOpen?: boolean;
}

/**
 * Unified `CadPluginV3`-backed Verification Labs Drawer (#184 Wave 3 S2):
 * Resolves all 59 CAE, FEA, Manufacturing, AI, and Kernel qualification views dynamically from
 * `studioPluginHostV3.listViews('inspector')` (`channel: 'lab'`), keeping cold-boot at 0 KB of Labs.
 */
export function VerificationLabsDrawer({ doc, onCommit, defaultOpen = false }: VerificationLabsDrawerProps) {
  const t = useStudioT();
  const [open, setOpen] = useState(defaultOpen);
  const [category, setCategory] = useState<VerificationLabCategoryId>('domain');
  const [activeLab, setActiveLab] = useState<VerificationLabId>('assembly-kinematics');
  const [comboOpen, setComboOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [hostTick, setHostTick] = useState(0);

  const comboRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => subscribeStudioPluginHostV3(() => setHostTick(v => v + 1)), []);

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

  const activeEntry = useMemo(
    () => VERIFICATION_LAB_ENTRIES.find(e => e.id === activeLab) ?? VERIFICATION_LAB_ENTRIES[0],
    [activeLab],
  );
  const filtered = useMemo(
    () => filterVerificationLabs(searchQuery, category),
    [searchQuery, category],
  );
  const position = useMemo(
    () => getVerificationLabIndexInCategory(activeLab, category),
    [activeLab, category],
  );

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
    setHighlightIdx(0);
  }, [searchQuery, category]);

  const selectCategory = (nextCat: VerificationLabCategoryId) => {
    setCategory(nextCat);
    const first = VERIFICATION_LAB_ENTRIES.find(e => e.category === nextCat);
    if (first) setActiveLab(first.id);
    setSearchQuery('');
  };

  const pickLab = (entry: VerificationLabEntry) => {
    setActiveLab(entry.id);
    if (entry.category !== category) setCategory(entry.category);
    setSearchQuery('');
    setComboOpen(false);
  };

  const stepLab = (delta: -1 | 1) => {
    const next = stepVerificationLabInCategory(activeLab, category, delta);
    setActiveLab(next.id);
  };

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    const list = filtered.entries;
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
  const effectiveCommit = activeLab === 'step-named-ucs'
    ? (next: StudioDoc) => onCommit(next, false)
    : onCommit;

  return (
    <div
      className={
        defaultOpen
          ? 'block px-3 py-2.5'
          : open
            ? 'block mt-2 border-t border-[var(--line-soft)] px-3 py-2.5'
            : 'block mt-2 border-t border-[var(--line-soft)] px-3 py-2'
      }
      data-verification-labs-drawer="true"
      data-plugin-v3-views={enabledInspectorViews.length}
    >
      <div className="block-title flex items-center justify-between gap-1.5 text-[12px] font-semibold tracking-[0.04em] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <FlaskConical className="size-3.5 shrink-0 text-[var(--studio-accent-text)]" aria-hidden="true" />
          <span>VERIFICATION LABS · {enabledInspectorViews.length}</span>
          <Badge variant="outline" className="h-4 px-1 font-mono text-[10px]">
            SPI v3
          </Badge>
        </span>
        {!defaultOpen && (
          <Button
            type="button"
            size="xs"
            variant={open ? 'secondary' : 'outline'}
            data-verification-labs-toggle="true"
            onClick={() => setOpen(v => !v)}
          >
            {open ? 'Hide Labs' : `Open (${enabledInspectorViews.length})`}
          </Button>
        )}
      </div>

      {open && !labChannelEnabled && (
        <PanelCard variant="inset" className="mt-2 flex flex-col gap-2 p-3" data-lab-channel-disabled="true">
          <p className="m-0 text-[12.5px] leading-snug text-muted-foreground">
            {t('pluginLab.labChannelDisabledHint')}
          </p>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="self-start border border-primary/60 text-[12px] font-medium text-foreground"
            data-enable-lab-channel-btn="true"
            onClick={() => setStudioPluginChannels([...getStudioPluginChannels(), 'lab'])}
          >
            {t('pluginLab.enableLabChannelBtn')}
          </Button>
        </PanelCard>
      )}

      {open && labChannelEnabled && (
        <div className="mt-2 flex flex-col gap-2">
          {/* Category Rail (4-group quick filter) */}
          <DockTabs aria-label="Verification Lab Categories">
            {VERIFICATION_LAB_CATEGORIES.map(cat => (
              <DockTab
                key={cat.id}
                active={category === cat.id}
                cadTabId={`lab-cat-${cat.id}`}
                className="px-1 text-[12px]"
                onClick={() => selectCategory(cat.id)}
              >
                {cat.label}
              </DockTab>
            ))}
          </DockTabs>

          {/* Compact Searchable Combobox Select + Prev/Next Step Controls */}
          <div ref={comboRef} className="relative" data-verification-lab-combobox="true">
            <div className="flex items-center gap-1">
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
                className="h-7 min-w-0 flex-1 justify-between gap-1.5 px-2 text-left text-[12px] font-medium"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{activeEntry.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {position.index}/{position.total}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${comboOpen ? 'rotate-180' : ''}`}
                  />
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Previous lab"
                title="Previous lab in category"
                data-lab-step-prev="true"
                onClick={() => stepLab(-1)}
                className="h-7 w-6 shrink-0 px-0"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Next lab"
                title="Next lab in category"
                data-lab-step-next="true"
                onClick={() => stepLab(1)}
                className="h-7 w-6 shrink-0 px-0"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>

            {comboOpen && (
              <div
                className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-md border border-[var(--line-soft)] bg-popover shadow-lg"
                data-lab-combobox-popover="true"
              >
                <div className="flex items-center gap-1 border-b border-[var(--line-soft)] px-2 py-1.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <Input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={`Search all ${VERIFICATION_LAB_ENTRIES.length} labs…`}
                    aria-label="Search verification labs"
                    data-lab-combobox-search="true"
                    className="h-6 border-0 bg-transparent px-1 text-[12px] shadow-none focus-visible:ring-0"
                  />
                  {searchQuery && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label="Clear lab search"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      className="h-5 w-5 shrink-0 px-0 text-muted-foreground"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  )}
                </div>

                <div className="flex items-center justify-between border-b border-[var(--line-soft)] bg-muted/20 px-2 py-1 text-[11px] text-muted-foreground">
                  <span>
                    {filtered.isGlobalSearch
                      ? `All ${VERIFICATION_LAB_ENTRIES.length} labs · ${filtered.entries.length} match${filtered.entries.length === 1 ? '' : 'es'}`
                      : `${VERIFICATION_LAB_CATEGORY_LABELS[category]} (${filtered.entries.length}) · type to search all`}
                  </span>
                  <span className="font-mono text-[10px]">↑↓ ↵</span>
                </div>

                <div
                  id="verification-labs-listbox"
                  role="listbox"
                  aria-label="Verification Labs"
                  className="max-h-64 overflow-y-auto p-1"
                >
                  {filtered.entries.length === 0 ? (
                    <div className="px-2 py-4 text-center text-[12px] text-muted-foreground">
                      No labs match &ldquo;{searchQuery.trim()}&rdquo;
                    </div>
                  ) : (
                    filtered.entries.map((entry, idx) => {
                      const selected = entry.id === activeLab;
                      const highlighted = idx === highlightIdx;
                      return (
                        <Button
                          key={entry.id}
                          type="button"
                          variant="ghost"
                          size="xs"
                          role="option"
                          aria-selected={selected}
                          data-lab-option={entry.id}
                          onMouseEnter={() => setHighlightIdx(idx)}
                          onClick={() => pickLab(entry)}
                          className={`h-7 w-full justify-between gap-1.5 rounded px-2 text-left text-[12px] font-normal ${
                            selected
                              ? 'bg-primary/15 font-medium text-foreground'
                              : highlighted
                                ? 'bg-muted/50 text-foreground'
                                : 'text-foreground/90'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <Check
                              className={`h-3 w-3 shrink-0 text-primary ${selected ? 'opacity-100' : 'opacity-0'}`}
                            />
                            <span className="truncate">{entry.label}</span>
                          </span>
                          {filtered.isGlobalSearch && (
                            <Badge variant="outline" className="h-4 shrink-0 px-1 font-mono text-[10px]">
                              {VERIFICATION_LAB_CATEGORY_LABELS[entry.category]}
                            </Badge>
                          )}
                        </Button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Single Active Lab View loaded lazily via CadPluginHostV3 */}
          <PanelCard
            variant="inset"
            data-active-verification-lab={activeLab}
            className="break-words"
          >
            <Suspense fallback={<div className="muted small">Loading lab…</div>}>
              {ActiveLabComponent ? (
                <ActiveLabComponent doc={doc} onCommit={effectiveCommit} />
              ) : (
                <div className="muted small">Lab view unavailable in current plugin channel.</div>
              )}
            </Suspense>
          </PanelCard>
        </div>
      )}
    </div>
  );
}
