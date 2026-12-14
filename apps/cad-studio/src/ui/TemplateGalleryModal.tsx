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
import { prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { ToolIconButton } from '@/components/ui/tool-button';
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
}

type GalleryActionItem = TemplateGalleryCardMeta & (
  | { kind: 'lazy'; entry: StudioTemplateEntry }
  | { kind: 'saved'; savedDoc: StudioDoc }
  | { kind: 'robot'; sample: RobotSample }
);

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
}: TemplateGalleryModalProps) {
  const [category, setCategory] = useState<TemplateGalleryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedRevision, setSavedRevision] = useState(0);

  const panel = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setCategory('all');
    setSearchQuery('');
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

  const openLazyTemplate = (entry: StudioTemplateEntry) => {
    const built = finalizeTemplateDoc(entry.doc());
    onTemplate(built, originFocus.current, entry.name);
    onClose(false);
    onCloseOverflow?.();
  };

  const openSavedTemplate = (name: string, savedDoc: StudioDoc) => {
    onTemplate(finalizeTemplateDoc(savedDoc), originFocus.current, name);
    onClose(false);
    onCloseOverflow?.();
  };

  const openRobotSample = (sample: RobotSample) => {
    onClose(false);
    onCloseOverflow?.();
    void robotSampleFile(sample).then(open, e => setToast({
      title: studioT(loadStudioLocale(), 'toast.cannotOpenSample'),
      hint: e instanceof Error ? e.message : String(e),
      detail: '',
    }));
  };

  const allItems = useMemo<readonly GalleryActionItem[]>(() => {
    void savedRevision;
    const parametric: GalleryActionItem[] = PARAMETRIC_TEMPLATES.map(entry => ({
      ...templateMetaForEntry(entry.name, entry.description, 'parametric'),
      kind: 'lazy',
      entry,
    }));
    const assemblies: GalleryActionItem[] = ASSEMBLY_TEMPLATES.map(entry => ({
      ...templateMetaForEntry(entry.name, entry.description, 'assemblies'),
      kind: 'lazy',
      entry,
    }));
    const robots: GalleryActionItem[] = ROBOT_SAMPLES.map(sample => ({
      ...templateMetaForRobot(sample.id, sample.title, sample.about),
      kind: 'robot',
      sample,
    }));
    const builtIn: GalleryActionItem[] = BUILT_IN.map(entry => ({
      ...templateMetaForEntry(entry.name, entry.description, 'starters'),
      kind: 'lazy',
      entry,
    }));
    const saved: GalleryActionItem[] = savedTemplates().map(entry => ({
      ...templateMetaForEntry(entry.name, 'Saved locally in this browser', 'starters'),
      id: `saved:${entry.name}`,
      kind: 'saved',
      savedDoc: entry.doc,
    }));
    return [...parametric, ...assemblies, ...robots, ...builtIn, ...saved];
  }, [savedRevision]);

  const categoryCounts = useMemo(() => countTemplateCategories(allItems), [allItems]);
  const filteredItems = useMemo(
    () => filterTemplateGalleryItems(allItems, category, searchQuery),
    [allItems, category, searchQuery],
  );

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
        role="menu"
        aria-label="Templates"
        aria-modal="true"
      >
        <div className="tpl-gallery-head">
          <div className="tpl-gallery-title-group">
            <span className="tpl-gallery-icon">
              <Icon name="library_add" small />
            </span>
            <div>
              <h2 className="tpl-gallery-title">Templates</h2>
              <p className="tpl-gallery-sub">
                Choose a parametric part, engineering assembly, or robot mechanism to start modeling.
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
                aria-label="Search templates"
                placeholder="Search flange, piping, robot…"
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
                  aria-label="Clear template search"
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
              aria-label="Close templates"
              title="Close (Esc)"
              onClick={() => onClose(true)}
            >
              <Icon name="close" small />
            </ToolIconButton>
          </div>
        </div>

        <div className="tpl-gallery-tabs" role="tablist" aria-label="Template categories">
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
                <span>{tab.label}</span>
                <span className="tpl-gallery-tab-count">{count}</span>
              </Button>
            );
          })}
        </div>

        <div className="tpl-gallery-body">
          {filteredItems.length === 0 ? (
            <div className="tpl-gallery-empty">
              <p>No templates match “{searchQuery.trim()}”.</p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setCategory('all');
                  searchInput.current?.focus();
                }}
              >
                Show all templates
              </Button>
            </div>
          ) : (
            <div className="tpl-gallery-grid">
              {filteredItems.map(item => {
                const actionLabel = item.kind === 'robot'
                  ? `Open sample ${item.name}`
                  : `New from ${item.name}`;
                const handleOpen = () => {
                  if (item.kind === 'lazy') openLazyTemplate(item.entry);
                  else if (item.kind === 'saved') openSavedTemplate(item.name, item.savedDoc);
                  else openRobotSample(item.sample);
                };
                return (
                  <div key={item.id} className="tpl-card">
                    <Button
                      type="button"
                      variant="ghost"
                      role="menuitem"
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
                        aria-label={`Remove template ${item.name}`}
                        title={`Remove ${item.name}`}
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
          <span className="tpl-gallery-footer-label">Save current part as template</span>
          <div className="tpl-gallery-save-form">
            <Input
              className="kv-input"
              aria-label="Template name"
              placeholder="Keep this part as…"
              value={templateName}
              onChange={e => setTemplateName(e.target.value)}
              onKeyDown={e => {
                if (e.key !== 'Escape') e.stopPropagation();
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              aria-label="Save as a template"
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
              Save template
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
