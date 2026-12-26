import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { isTemplateCardLoading, translateUxPolish } from '../i18n/uxPolishI18n';
import { prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from './atoms';
import {
  ASSEMBLY_TEMPLATES,
  BUILT_IN,
  PARAMETRIC_TEMPLATES,
  fontTemplateProblem,
  removeTemplate,
  saveTemplate,
  savedTemplates,
  type StudioTemplateEntry,
} from '../app/templates';
import { ROBOT_SAMPLES, robotSampleFile, type RobotSample } from '../app/samples';
import {
  TEMPLATE_CATEGORY_TABS,
  countTemplateCategories,
  filterTemplateGalleryItems,
  templateMetaForEntry,
  templateMetaForRobot,
  type TemplateGalleryCardMeta,
  type TemplateGalleryCategory,
} from './templateGalleryCatalog';
import { TemplatePreviewArtwork } from './TemplatePreviewArtwork';
import {
  CATALOG_MANIFEST,
  acknowledgeCatalogVersion,
  detectCatalogVersionChange,
  findRemovedCatalogMatches,
  type CatalogVersionChangeResult,
} from '../templates/catalogManifest';

export interface TemplateGalleryModalProps {
  inOverflow?: boolean;
  onCloseOverflow?: () => void;
  doc: StudioDoc;
  templateName: string;
  setTemplateName: Dispatch<SetStateAction<string>>;
  onClose(restoreFocus?: boolean): void;
  onTemplate(doc: StudioDoc, focus: HTMLElement | null, title?: string): void;
  open(file: File): Promise<boolean | void>;
  onNotice(notice: FriendlyError): void;
  originFocus: RefObject<HTMLElement | null>;
  focusOnOpen: RefObject<boolean>;
  /** Optional initial loading item ID for deterministic UI verification. */
  initialLoadingItemId?: string | null;
  /** Optional initial category tab for deterministic UI/SSR verification. */
  initialCategory?: TemplateGalleryCategory;
  /** Optional initial search query for deterministic UI/SSR verification. */
  initialSearchQuery?: string;
  /** Optional session version-change state override for deterministic UI/SSR verification. */
  initialVersionChange?: CatalogVersionChangeResult | null;
}

type GalleryActionItem = TemplateGalleryCardMeta & (
  | { kind: 'lazy'; entry: StudioTemplateEntry }
  | { kind: 'saved'; savedDoc: StudioDoc }
  | { kind: 'robot'; sample: RobotSample }
);

export { isTemplateCardLoading };

function finalizeTemplateDoc(doc: StudioDoc): StudioDoc {
  const hasExplicitOutputs = Object.keys(doc.outputs ?? {}).length > 0;
  return hasExplicitOutputs ? doc : { ...doc, outputs: prefixDoc(doc, doc.nodes.length).outputs };
}

export function TemplateGalleryModal({
  doc,
  templateName,
  setTemplateName,
  onClose,
  onTemplate,
  open,
  onNotice: setToast,
  inOverflow,
  onCloseOverflow,
  originFocus,
  focusOnOpen,
  initialLoadingItemId = null,
  initialCategory = 'all',
  initialSearchQuery = '',
  initialVersionChange,
}: TemplateGalleryModalProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const manifest = CATALOG_MANIFEST;
  const [category, setCategory] = useState<TemplateGalleryCategory>(initialCategory);
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [savedRevision, setSavedRevision] = useState(0);
  const [loadingItemId, setLoadingItemId] = useState<string | null>(initialLoadingItemId);
  const [loadingItemName, setLoadingItemName] = useState<string | null>(null);
  const [versionNotice, setVersionNotice] = useState<CatalogVersionChangeResult | null>(() =>
    initialVersionChange !== undefined ? initialVersionChange : detectCatalogVersionChange(manifest.version),
  );
  const [versionNoticeDismissed, setVersionNoticeDismissed] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const panel = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSavedRevision(v => v + 1);
  }, []);

  useLayoutEffect(() => {
    if (focusOnOpen.current) {
      focusOnOpen.current = false;
      panel.current?.querySelector<HTMLElement>('button[role="menuitem"]:not([disabled])')?.focus();
      return;
    }
    if (!inOverflow) {
      searchInput.current?.focus();
    }
  }, [inOverflow, focusOnOpen]);

  const openLazyTemplate = (itemId: string, entry: StudioTemplateEntry) => {
    if (loadingItemId !== null) return;
    setLoadingItemId(itemId);
    setLoadingItemName(entry.name);
    const built = finalizeTemplateDoc(entry.doc());
    onTemplate(built, originFocus.current, entry.name);
    onClose(false);
    onCloseOverflow?.();
  };

  const openSavedTemplate = (itemId: string, name: string, savedDoc: StudioDoc) => {
    if (loadingItemId !== null) return;
    setLoadingItemId(itemId);
    setLoadingItemName(name);
    onTemplate(finalizeTemplateDoc(savedDoc), originFocus.current, name);
    onClose(false);
    onCloseOverflow?.();
  };

  const openRobotSample = (itemId: string, sample: RobotSample) => {
    if (loadingItemId !== null) return;
    setLoadingItemId(itemId);
    setLoadingItemName(sample.title);
    void robotSampleFile(sample)
      .then(file => open(file))
      .then((opened) => {
        if (!mountedRef.current) return;
        setLoadingItemId(null);
        setLoadingItemName(null);
        onClose(false);
        onCloseOverflow?.();
        if (opened !== false && typeof window !== 'undefined') {
          // Open built-in robot templates directly in Assemble/Robotics so joints/IK/URDF are ready (#1719).
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
              const railBtn = document.querySelector<HTMLButtonElement>('[data-rail-mode="Assemble"]');
              railBtn?.click();
            });
          });
        }
      }, e => {
        if (mountedRef.current) {
          setLoadingItemId(null);
          setLoadingItemName(null);
        }
        setToast({
          title: studioT(loadStudioLocale(), 'toast.cannotOpenSample'),
          hint: e instanceof Error ? e.message : String(e),
          detail: '',
        });
      });
  };

  const allItems = useMemo<readonly GalleryActionItem[]>(() => {
    void savedRevision;
    const parametric: GalleryActionItem[] = PARAMETRIC_TEMPLATES.map(entry => ({
      ...templateMetaForEntry(entry.name, entry.description, 'parametric', locale),
      kind: 'lazy',
      entry,
    }));
    const assemblies: GalleryActionItem[] = ASSEMBLY_TEMPLATES.map(entry => ({
      ...templateMetaForEntry(entry.name, entry.description, 'assemblies', locale),
      kind: 'lazy',
      entry,
    }));
    const robots: GalleryActionItem[] = ROBOT_SAMPLES.map(sample => {
      const titleKey = `robot.sample.${sample.id}.title` as Parameters<typeof t>[0];
      const aboutKey = `robot.sample.${sample.id}.about` as Parameters<typeof t>[0];
      return {
        ...templateMetaForRobot(sample.id, t(titleKey) || sample.title, t(aboutKey) || sample.about),
        kind: 'robot',
        sample,
      };
    });
    const builtIn: GalleryActionItem[] = BUILT_IN.map(entry => ({
      ...templateMetaForEntry(entry.name, entry.description, 'starters', locale),
      kind: 'lazy',
      entry,
    }));
    const saved: GalleryActionItem[] = savedTemplates().map(entry => ({
      ...templateMetaForEntry(entry.name, t('templates.savedLocally'), 'starters', locale),
      id: `saved:${entry.name}`,
      kind: 'saved',
      savedDoc: entry.doc,
    }));
    return [...parametric, ...assemblies, ...robots, ...builtIn, ...saved];
  }, [savedRevision, locale, t]);

  const categoryCounts = useMemo(() => countTemplateCategories(allItems), [allItems]);
  const filteredItems = useMemo(
    () => filterTemplateGalleryItems(allItems, category, searchQuery),
    [allItems, category, searchQuery],
  );
  const removedMatches = useMemo(
    () => findRemovedCatalogMatches(searchQuery),
    [searchQuery],
  );
  const coveredRobotCategoryCount = useMemo(
    () => manifest.robotCoverage.filter(item => item.covered).length,
    [manifest.robotCoverage],
  );
  const showRobotCoverage = category === 'robots' || category === 'all';
  const showVersionNotice = Boolean(versionNotice?.changed) && !versionNoticeDismissed;

  const dismissVersionNotice = () => {
    acknowledgeCatalogVersion(manifest.version);
    setVersionNoticeDismissed(true);
    setVersionNotice(prev => (prev ? { ...prev, changed: false } : prev));
  };

  const modal = (
    <div
      className="tpl-gallery-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose(true);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          if (inOverflow) {
            onClose(false);
            return;
          }
          event.stopPropagation();
          onClose(true);
          return;
        }
        if (inOverflow) event.stopPropagation();
      }}
    >
      <div
        ref={panel}
        className="card tpl-gallery-dialog"
        role="dialog"
        aria-label={t('templates.title')}
        aria-modal="true"
      >
        <div className="tpl-gallery-head">
          <div className="tpl-gallery-title-group">
            <span className="tpl-gallery-icon">
              <Icon name="library_add" small />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="tpl-gallery-title">{t('templates.title')}</h2>
                <Badge
                  variant="secondary"
                  className="font-mono text-[11px] font-medium"
                  data-catalog-manifest-version={manifest.version}
                  title={t('templates.catalog.versionTitle', {
                    version: manifest.version,
                    templates: String(manifest.templateIds.length),
                    robots: String(manifest.robotSampleIds.length),
                  })}
                >
                  {t('templates.catalog.versionBadge', { version: manifest.version })}
                </Badge>
              </div>
              <p className="tpl-gallery-sub">
                {t('templates.subtitle')}
              </p>
            </div>
          </div>

          <div className="tpl-gallery-head-right">
            <div className="tpl-gallery-search">
              <Icon name="search" small />
              <input
                ref={searchInput}
                type="text"
                className="tpl-gallery-search-input"
                aria-label={t('templates.searchAria')}
                placeholder={t('templates.searchPlaceholder')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape' && searchQuery) {
                    e.stopPropagation();
                    setSearchQuery('');
                    return;
                  }
                  if (e.key !== 'Escape') e.stopPropagation();
                }}
              />
              {searchQuery && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="tpl-gallery-search-clear"
                  aria-label={t('templates.clearSearch')}
                  onClick={() => {
                    setSearchQuery('');
                    searchInput.current?.focus();
                  }}
                >
                  <Icon name="close" small />
                </Button>
              )}
            </div>
            <ToolIconButton
              size="tiny"
              className="tpl-gallery-close"
              aria-label={t('templates.closeAria')}
              title={t('templates.closeTitle')}
              onClick={() => onClose(true)}
            >
              <Icon name="close" small />
            </ToolIconButton>
          </div>
        </div>

        <div className="tpl-gallery-tabs" role="tablist" aria-label={t('templates.categoriesAria')}>
          {TEMPLATE_CATEGORY_TABS.map(tab => {
            const active = category === tab.id;
            const count = categoryCounts[tab.id];
            return (
              <Button
                key={tab.id}
                type="button"
                variant="ghost"
                size="xs"
                role="tab"
                aria-selected={active}
                className={'tpl-gallery-tab' + (active ? ' active' : '')}
                onClick={() => setCategory(tab.id)}
              >
                <span>{t(tab.labelKey)}</span>
                <span className="tpl-gallery-tab-count">{count}</span>
              </Button>
            );
          })}
        </div>

        {showVersionNotice && versionNotice && (
          <div
            className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs text-foreground"
            role="status"
            aria-live="polite"
            data-catalog-version-changed="true"
            data-catalog-prev-version={versionNotice.previousVersion ?? ''}
            data-catalog-curr-version={versionNotice.currentVersion}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="font-semibold text-foreground">{t('templates.catalog.versionChangedTitle')}</strong>
              <span className="text-muted-foreground">
                {t('templates.catalog.versionChangedDetail', {
                  previous: versionNotice.previousVersion ?? '',
                  current: versionNotice.currentVersion,
                })}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={dismissVersionNotice}
            >
              {t('templates.catalog.dismissNotice')}
            </Button>
          </div>
        )}

        {showRobotCoverage && (
          <div
            className="mx-3 mt-2 flex flex-wrap items-center gap-1.5 rounded border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs"
            data-catalog-coverage="true"
          >
            <span className="font-medium text-foreground">{t('templates.catalog.coverageTitle')}</span>
            <span className="text-[11px] text-muted-foreground">
              ({t('templates.catalog.coverageSummary', {
                covered: String(coveredRobotCategoryCount),
                total: String(manifest.robotCoverage.length),
              })})
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {manifest.robotCoverage.map(cov => (
                <Badge
                  key={cov.id}
                  variant={cov.covered ? 'secondary' : 'outline'}
                  className={cov.covered ? 'border-primary/40 text-foreground' : 'text-muted-foreground opacity-80'}
                  data-coverage-category={cov.id}
                  data-coverage-count={cov.count}
                  data-coverage-included={cov.covered ? 'true' : 'false'}
                >
                  {cov.covered
                    ? `${t(cov.labelKey)} · ${cov.count}`
                    : `${t(cov.labelKey)} · 0 (${t('templates.catalog.coverageNotIncluded')})`}
                </Badge>
              ))}
            </div>
          </div>
        )}

        {loadingItemId !== null && (
          <div
            className="mx-3 mt-2 flex items-center gap-2 rounded border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs text-foreground"
            role="status"
            aria-live="polite"
            aria-busy="true"
            data-template-loading-banner="true"
          >
            <Icon name="progress_activity" small className="animate-spin" />
            <span>{translateUxPolish(locale, 'templates.loadingBanner', { name: loadingItemName ?? loadingItemId })}</span>
          </div>
        )}

        <div className="tpl-gallery-body" aria-busy={loadingItemId !== null || undefined}>
          {removedMatches.length > 0 && filteredItems.length > 0 && (
            <div
              className="mb-3 rounded border border-primary/35 bg-primary/10 px-3 py-2 text-xs text-foreground"
              role="status"
              aria-live="polite"
              data-catalog-removed-notice="true"
            >
              <div className="font-semibold text-foreground">{t('templates.catalog.removedNoticeTitle')}</div>
              <div className="mt-1 flex flex-col gap-1.5">
                {removedMatches.map(match => (
                  <div key={match.legacyId} className="flex flex-wrap items-center justify-between gap-2" data-removed-legacy-id={match.legacyId}>
                    <span className="text-muted-foreground">{t(match.reasonKey)}</span>
                    {match.replacementName && match.replacementSearchQuery && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setCategory('all');
                          setSearchQuery(match.replacementSearchQuery!);
                          searchInput.current?.focus();
                        }}
                      >
                        {t('templates.catalog.removedActionTryReplacement', { name: match.replacementName })}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {filteredItems.length === 0 ? (
            <div className="tpl-gallery-empty">
              {removedMatches.length > 0 ? (
                <div
                  className="mx-auto mb-3 max-w-lg rounded border border-primary/35 bg-primary/10 px-3 py-2.5 text-left text-xs text-foreground"
                  role="status"
                  aria-live="polite"
                  data-catalog-removed-notice="true"
                >
                  <div className="font-semibold text-foreground">{t('templates.catalog.removedNoticeTitle')}</div>
                  <div className="mt-1.5 flex flex-col gap-2">
                    {removedMatches.map(match => (
                      <div key={match.legacyId} className="flex flex-wrap items-center justify-between gap-2" data-removed-legacy-id={match.legacyId}>
                        <span className="text-muted-foreground">{t(match.reasonKey)}</span>
                        {match.replacementName && match.replacementSearchQuery && (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              setCategory('all');
                              setSearchQuery(match.replacementSearchQuery!);
                              searchInput.current?.focus();
                            }}
                          >
                            {t('templates.catalog.removedActionTryReplacement', { name: match.replacementName })}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p>{t('templates.noMatch', { query: searchQuery.trim() })}</p>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setCategory('all');
                  searchInput.current?.focus();
                }}
              >
                {t('templates.showAll')}
              </Button>
            </div>
          ) : (
            <div className="tpl-gallery-grid">
              {filteredItems.map(item => {
                const actionLabel = item.kind === 'robot'
                  ? t('templates.openSampleAria', { name: item.name })
                  : t('templates.newFromAria', { name: item.name });
                const isCardLoading = isTemplateCardLoading(loadingItemId, item.id);
                const isAnyLoading = loadingItemId !== null;
                const handleOpen = () => {
                  if (isAnyLoading) return;
                  if (item.kind === 'lazy') openLazyTemplate(item.id, item.entry);
                  else if (item.kind === 'saved') openSavedTemplate(item.id, item.name, item.savedDoc);
                  else openRobotSample(item.id, item.sample);
                };
                return (
                  <div key={item.id} className="tpl-card" data-template-loading={isCardLoading ? 'true' : undefined}>
                    <Button
                      type="button"
                      variant="ghost"
                      role="menuitem"
                      disabled={isAnyLoading}
                      aria-busy={isCardLoading || undefined}
                      className="tpl-card-btn h-auto w-full justify-start p-0 text-left font-normal whitespace-normal"
                      aria-label={actionLabel}
                      title={item.description || item.name}
                      onClick={handleOpen}
                    >
                      <div className="tpl-card-thumb">
                        <TemplatePreviewArtwork kind={item.previewKind} />
                        <span className="tpl-card-badge">{item.primaryBadge}</span>
                      </div>
                      <div className="tpl-card-meta">
                        <div className="tpl-card-head">
                          <span className="tpl-card-name">{item.name}</span>
                          {isCardLoading && (
                            <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] font-medium text-primary" data-template-card-spinner="true">
                              <Icon name="progress_activity" small className="animate-spin" />
                              {translateUxPolish(locale, 'templates.loadingCard')}
                            </span>
                          )}
                        </div>
                        <p className="tpl-card-desc">{item.description}</p>
                        {item.secondaryBadge && (
                          <span className="tpl-card-tag">{item.secondaryBadge}</span>
                        )}
                      </div>
                    </Button>
                    {item.kind === 'saved' && (
                      <ToolIconButton
                        size="tiny"
                        className="tpl-card-remove"
                        aria-label={t('templates.removeAria', { name: item.name })}
                        title={t('templates.removeTitle', { name: item.name })}
                        onClick={event => {
                          event.stopPropagation();
                          removeTemplate(item.name);
                          setSavedRevision(v => v + 1);
                          onClose(false);
                        }}
                      >
                        <Icon name="close" small />
                      </ToolIconButton>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="tpl-gallery-footer">
          <span className="tpl-gallery-footer-label">{t('templates.saveCurrentLabel')}</span>
          <div className="tpl-gallery-save-form">
            <Input
              className="kv-input"
              aria-label={t('templates.nameAria')}
              placeholder={t('templates.namePlaceholder')}
              value={templateName}
              onChange={e => setTemplateName(e.target.value)}
              onKeyDown={e => {
                if (e.key !== 'Escape') e.stopPropagation();
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('templates.saveAria')}
              disabled={!templateName.trim()}
              onClick={() => {
                const locale = loadStudioLocale();
                if (saveTemplate(templateName.trim(), doc)) {
                  setToast({ title: studioT(locale, 'toast.templateSavedTitle'), hint: studioT(locale, 'toast.templateSavedHint', { name: templateName.trim() }), detail: '' });
                } else {
                  setToast({ title: studioT(locale, 'toast.templateSaveFailedTitle'), hint: fontTemplateProblem(doc) ?? studioT(locale, 'toast.templateSaveStorageHint'), detail: '' });
                }
                setTemplateName('');
                setSavedRevision(v => v + 1);
                onClose(false);
              }}
            >
              {t('templates.saveBtn')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
