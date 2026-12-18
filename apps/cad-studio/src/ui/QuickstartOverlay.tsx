// First-60s Canvas Quickstart Dock (#929 / Web Phase 1 FTUE):
// Compact bottom-anchored starter dock keeping the live 3D WebGPU solid unobstructed above.
// Surfaces the 4 instant CAD starting paths first, and only expands the inline AI prompt bar
// when an AI runtime is connected (keeping AI setup as a quiet pill in the header when offline).
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { QUICKSTART_CARDS, type QuickstartCardId } from '../app/quickstartTemplates';
import type { ResolvedAiRuntime, StoredAiRuntimeSettings } from '../chat/aiRuntime';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { AiRuntimePopover } from './AiRuntimePopover';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  handleOnboardingDialogKeyDown,
  resolveOnboardingLaunchTarget,
} from '../utils/onboardingCatalogI18n';
import './quickstart.css';

const QUICKSTART_CARD_I18N: Readonly<Record<QuickstartCardId, {
  readonly title: StudioI18nKey;
  readonly sub: StudioI18nKey;
  readonly badge: StudioI18nKey;
}>> = Object.freeze({
  nema17: { title: 'quickstart.card.nema17.title', sub: 'quickstart.card.nema17.sub', badge: 'quickstart.card.nema17.badge' },
  enclosure: { title: 'quickstart.card.enclosure.title', sub: 'quickstart.card.enclosure.sub', badge: 'quickstart.card.enclosure.badge' },
  import: { title: 'quickstart.card.import.title', sub: 'quickstart.card.import.sub', badge: 'quickstart.card.import.badge' },
  'blank-sketch': { title: 'quickstart.card.blankSketch.title', sub: 'quickstart.card.blankSketch.sub', badge: 'quickstart.card.blankSketch.badge' },
});

export interface QuickstartOverlayProps {
  runtimeSettings: StoredAiRuntimeSettings;
  resolvedRuntime: ResolvedAiRuntime;
  probingLocal?: boolean;
  hideOnStartup?: boolean;
  onHideOnStartupChange?(hidden: boolean): void;
  recentBrowserProjects?: readonly string[];
  recentFolderName?: string | null;
  onOpenBrowserProject?(name: string): void;
  onReopenFolder?(): void;
  onUpdateRuntime(next: StoredAiRuntimeSettings): void;
  onRefreshLocal(): void;
  onSubmitPrompt(prompt: string): void;
  onSelectCard(cardId: QuickstartCardId): void;
  onDropFiles(files: FileList): void;
  onStartGuidedTutorial?(): void;
  onDismiss(): void;
}

const MAX_RECENT_QUICKSTART_PROJECTS = 4;

export function QuickstartOverlay({
  runtimeSettings,
  resolvedRuntime,
  probingLocal = false,
  hideOnStartup = false,
  onHideOnStartupChange,
  recentBrowserProjects = [],
  recentFolderName = null,
  onOpenBrowserProject,
  onReopenFolder,
  onUpdateRuntime,
  onRefreshLocal,
  onSubmitPrompt,
  onSelectCard,
  onDropFiles,
  onStartGuidedTutorial,
  onDismiss,
}: QuickstartOverlayProps) {
  const t = useStudioT();
  const onboardingTarget = resolveOnboardingLaunchTarget('quickstart-overlay');
  const [prompt, setPrompt] = useState('');
  const [runtimeOpen, setRuntimeOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!runtimeOpen) handleOnboardingDialogKeyDown(event.key, onDismiss);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss, runtimeOpen]);

  const handleSubmit = () => {
    if (!resolvedRuntime.enabled) {
      setRuntimeOpen(true);
      return;
    }
    const trimmed = prompt.trim();
    if (!trimmed) return;
    onSubmitPrompt(trimmed);
    setPrompt('');
  };

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDragging(true);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    setDragging(false);
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    onDropFiles(event.dataTransfer.files);
  };

  return (
    <section
      className="quickstart-layer"
      aria-label="Quickstart"
      data-onboarding-route={onboardingTarget.route}
      onDragOver={handleDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <div className={'card quickstart-card' + (dragging ? ' dragging' : '')}>
        <div className="quickstart-header">
          <div className="quickstart-title-row">
            <span className="quickstart-eyebrow">{t('quickstart.eyebrow')}</span>
            <span className="muted small">{t('quickstart.subtitle')}</span>
          </div>
          <div className="quickstart-header-actions">
            {onStartGuidedTutorial && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Start 3-Minute Guided Tutorial"
                data-start-guided-tutorial="quickstart"
                onClick={() => {
                  onDismiss();
                  onStartGuidedTutorial();
                }}
              >
                {t('quickstart.tutorial')}
              </Button>
            )}
            {onHideOnStartupChange && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-muted-foreground"
                aria-label="Don't show Quickstart on startup"
                onClick={() => onHideOnStartupChange(!hideOnStartup)}
              >
                {t('quickstart.dontShowAgain')}
              </Button>
            )}
            <AiRuntimePopover
              settings={runtimeSettings}
              resolved={resolvedRuntime}
              probingLocal={probingLocal}
              placement="above-right"
              open={runtimeOpen}
              onOpenChange={setRuntimeOpen}
              onUpdateSettings={onUpdateRuntime}
              onRefreshLocal={onRefreshLocal}
            />
            <ToolIconButton
              type="button"
              size="tiny"
              aria-label="Dismiss quickstart"
              title="Dismiss quickstart (Esc)"
              onClick={onDismiss}
            >
              <Icon name="close" small />
            </ToolIconButton>
          </div>
        </div>

        {resolvedRuntime.enabled && (
          <form
            className="quickstart-prompt-bar"
            onSubmit={e => {
              e.preventDefault();
              handleSubmit();
            }}
          >
            <Icon name="chat" small className="quickstart-prompt-icon" />
            <input
              type="text"
              className="quickstart-prompt-input"
              aria-label="Quickstart AI prompt"
              placeholder="Describe a part or edit (e.g. “60×40×6 mounting plate with four M4 corner holes”)…"
              value={prompt}
              onChange={e => setPrompt(e.currentTarget.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <Button
              type="submit"
              variant="default"
              size="sm"
              className="quickstart-submit"
              disabled={!prompt.trim()}
            >
              Generate
            </Button>
          </form>
        )}

        <input
          ref={importInputRef}
          type="file"
          accept=".bcad,.step,.stp,.stl,.3mf,.obj,.igs,.iges,.dxf,.kicad_pcb,image/*"
          hidden
          aria-label="Quickstart import file"
          onChange={e => {
            if (e.target.files?.length) onDropFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="quickstart-grid" role="list" aria-label="Starter templates">
          {QUICKSTART_CARDS.map(card => (
            <button
              key={card.id}
              type="button"
              role="listitem"
              className="quickstart-starter"
              data-quickstart-card={card.id}
              onClick={() => {
                if (card.id === 'import') {
                  importInputRef.current?.click();
                  return;
                }
                onSelectCard(card.id);
              }}
            >
              <div className="quickstart-starter-top">
                <Icon name={card.icon} small className="quickstart-starter-icon" />
                <span className="quickstart-starter-badge">{t(QUICKSTART_CARD_I18N[card.id].badge)}</span>
              </div>
              <div className="quickstart-starter-title">{t(QUICKSTART_CARD_I18N[card.id].title)}</div>
              <div className="quickstart-starter-sub">{t(QUICKSTART_CARD_I18N[card.id].sub)}</div>
            </button>
          ))}
        </div>
        {((recentBrowserProjects.length > 0 && onOpenBrowserProject) || (recentFolderName && onReopenFolder)) && (
          <div className="quickstart-recent-strip" aria-label="Recent projects">
            <span className="quickstart-recent-label">Continue</span>
            <div className="quickstart-recent-chips">
              {recentFolderName && onReopenFolder && (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  aria-label={`Reopen local folder ${recentFolderName}`}
                  onClick={onReopenFolder}
                >
                  Folder: {recentFolderName}
                </Button>
              )}
              {onOpenBrowserProject && recentBrowserProjects.slice(0, MAX_RECENT_QUICKSTART_PROJECTS).map(name => (
                <Button
                  key={name}
                  type="button"
                  variant="secondary"
                  size="xs"
                  aria-label={`Continue browser project ${name}`}
                  onClick={() => onOpenBrowserProject(name)}
                >
                  {name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
