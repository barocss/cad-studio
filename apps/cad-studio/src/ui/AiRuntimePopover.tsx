// Compact AI Runtime status pill & 3-mode settings popover (Instant Trial / BYOK / Local MCP / Offline) (#929).
import { useCallback, useRef, useState } from 'react';
import {
  BYOK_PROVIDERS,
  byokProviderInfo,
  type AiRuntimePreference,
  type ByokProvider,
  type ResolvedAiRuntime,
  type StoredAiRuntimeSettings,
} from '../chat/aiRuntime';
import { START_CHAT_COMMAND } from '../chat/client';
import { AiModelRouterSection } from './AiModelRouterSection';
import { Icon } from './atoms';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { overlayT, type OverlayI18nKey } from '../i18n/overlayMenusI18n';
import { useOverlayDismiss } from './overlayDismiss';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import './quickstart.css';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { ToolIconButton } from '@/components/ui/tool-button';
export interface AiRuntimePopoverProps {
  settings: StoredAiRuntimeSettings;
  resolved: ResolvedAiRuntime;
  probingLocal?: boolean;
  /** Render popover aligned right (Chat header) or above (Quickstart overlay). */
  placement?: 'below-right' | 'above-right';
  /** Compact header mode (used inside the narrow Chat header) so the badge shows `shortLabel` without ellipsis clipping. */
  compact?: boolean;
  /** Optional controlled open signal (e.g. triggered from Chat setup button). */
  open?: boolean;
  onOpenChange?(open: boolean): void;
  onUpdateSettings(next: StoredAiRuntimeSettings): void;
  onRefreshLocal(): void;
}

const MODE_OPTIONS: readonly { id: AiRuntimePreference; labelKey: OverlayI18nKey; hintKey: OverlayI18nKey }[] = [
  { id: 'auto', labelKey: 'aiRuntime.mode.auto', hintKey: 'aiRuntime.mode.autoHint' },
  { id: 'trial', labelKey: 'aiRuntime.mode.trial', hintKey: 'aiRuntime.mode.trialHint' },
  { id: 'byok', labelKey: 'aiRuntime.mode.byok', hintKey: 'aiRuntime.mode.byokHint' },
  { id: 'local-mcp', labelKey: 'aiRuntime.mode.localMcp', hintKey: 'aiRuntime.mode.localMcpHint' },
  { id: 'offline', labelKey: 'aiRuntime.mode.offline', hintKey: 'aiRuntime.mode.offlineHint' },
];

export function AiRuntimePopover({
  settings,
  resolved,
  probingLocal = false,
  placement = 'below-right',
  compact = false,
  open: controlledOpen,
  onOpenChange,
  onUpdateSettings,
  onRefreshLocal,
}: AiRuntimePopoverProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [internalOpen, setInternalOpen] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = useCallback((next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }, [controlledOpen, onOpenChange]);

  const dismiss = useCallback(() => setOpen(false), [setOpen]);
  useOverlayDismiss({ open: isOpen, containerRef: rootRef, onDismiss: dismiss });

  const providerInfo = byokProviderInfo(settings.byok.provider);

  const setPreference = (preference: AiRuntimePreference) => {
    onUpdateSettings({ ...settings, preference });
  };

  const patchByok = (patch: Partial<StoredAiRuntimeSettings['byok']>) => {
    onUpdateSettings({
      ...settings,
      byok: { ...settings.byok, ...patch },
    });
  };

  const handleProviderChange = (provider: ByokProvider) => {
    onUpdateSettings({
      ...settings,
      preference: settings.preference === 'offline' ? 'byok' : settings.preference,
      byok: {
        ...settings.byok,
        provider,
        model: undefined,
        baseUrl: provider === 'openai-compatible' ? (settings.byok.baseUrl ?? byokProviderInfo(provider).defaultBaseUrl) : undefined,
      },
    });
  };

  return (
    <div className="ai-runtime-root" ref={rootRef}>
      <button
        type="button"
        className={`ai-runtime-pill tone-${resolved.badgeTone}`}
        aria-label={overlayT(locale, 'aiRuntime.pillAria', { label: resolved.label })}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={overlayT(locale, 'aiRuntime.pillTitle', { label: resolved.label })}
        onClick={() => setOpen(!isOpen)}
      >
        <span className={`ai-runtime-dot tone-${resolved.badgeTone}`} aria-hidden="true" />
        <span className="ai-runtime-label">
          {!compact && resolved.mode === 'local-mcp' && resolved.enabled
            ? overlayT(locale, 'aiRuntime.localMcpConnected')
            : resolved.mode === 'offline'
              ? t('aiRuntime.offline')
              : resolved.shortLabel}
        </span>
        <Icon name={isOpen ? 'expand_less' : 'expand_more'} small />
      </button>

      {isOpen && (
        <div
          className={`card ai-runtime-popover placement-${placement}`}
          role="dialog"
          aria-label={overlayT(locale, 'aiRuntime.settingsAria')}
          onKeyDown={e => e.stopPropagation()}
        >
          <div className="ai-runtime-head">
            <div>
              <div className="ai-runtime-title">{overlayT(locale, 'aiRuntime.title')}</div>
              <div className="muted small">{resolved.label}{resolved.model ? ` · ${resolved.model}` : ''}</div>
            </div>
            <ToolIconButton type="button" size="tiny" aria-label={overlayT(locale, 'aiRuntime.closeAria')} onClick={() => setOpen(false)}>
              <Icon name="close" small />
            </ToolIconButton>
          </div>

          <div className="ai-runtime-modes" role="radiogroup" aria-label={overlayT(locale, 'aiRuntime.modeGroupAria')}>
            {MODE_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={settings.preference === opt.id}
                className={'ai-runtime-mode-btn' + (settings.preference === opt.id ? ' active' : '')}
                title={overlayT(locale, opt.hintKey)}
                onClick={() => setPreference(opt.id)}
              >
                {opt.id === 'offline' ? t('aiRuntime.offline') : overlayT(locale, opt.labelKey)}
              </button>
            ))}
          </div>

          <div className="ai-runtime-section">
            <div className="ai-runtime-section-head">
              <span>{overlayT(locale, 'aiRuntime.byokHeading')}</span>
              <span className="muted small">{overlayT(locale, 'aiRuntime.byokSub')}</span>
            </div>
            <div className="ai-runtime-row">
              <label className="sr" htmlFor="byok-provider">{overlayT(locale, 'aiRuntime.providerLabel')}</label>
              <Select
                value={settings.byok.provider}
                onValueChange={v => handleProviderChange(v as ByokProvider)}
              >
                <SelectTrigger
                  id="byok-provider"
                  className="ai-runtime-select h-7 w-full text-xs"
                  aria-label={overlayT(locale, 'aiRuntime.providerAria')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BYOK_PROVIDERS.map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="ai-runtime-row">
              <Input
                type={showKey ? 'text' : 'password'}
                aria-label={overlayT(locale, 'aiRuntime.apiKeyAria')}
                placeholder={providerInfo.keyPlaceholder}
                value={settings.byok.apiKey}
                onChange={e => patchByok({ apiKey: e.currentTarget.value })}
                className="min-w-0 flex-1 mono"
              />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={showKey ? overlayT(locale, 'aiRuntime.hideKeyAria') : overlayT(locale, 'aiRuntime.showKeyAria')}
                onClick={() => setShowKey(v => !v)}
              >
                <Icon name={showKey ? 'visibility_off' : 'visibility'} small />
              </Button>
              {settings.byok.apiKey && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label={overlayT(locale, 'aiRuntime.clearKeyAria')}
                  onClick={() => patchByok({ apiKey: '' })}
                >
                  {overlayT(locale, 'aiRuntime.clear')}
                </Button>
              )}
            </div>
            <div className="ai-runtime-row">
              <Input
                type="text"
                aria-label={overlayT(locale, 'aiRuntime.modelOverrideAria')}
                placeholder={overlayT(locale, 'aiRuntime.modelPlaceholder', { model: providerInfo.defaultModel })}
                value={settings.byok.model ?? ''}
                onChange={e => patchByok({ model: e.currentTarget.value.trim() || undefined })}
                className="min-w-0 flex-1 mono"
              />
            </div>
            {settings.byok.provider === 'openai-compatible' && (
              <div className="ai-runtime-row">
                <Input
                  type="url"
                  aria-label={overlayT(locale, 'aiRuntime.endpointUrlAria')}
                  placeholder={providerInfo.defaultBaseUrl}
                  value={settings.byok.baseUrl ?? ''}
                  onChange={e => patchByok({ baseUrl: e.currentTarget.value.trim() || undefined })}
                  className="min-w-0 flex-1 mono"
                />
              </div>
            )}
            <div className="muted small">{overlayT(locale, 'aiRuntime.localStorageNote')}</div>
          </div>

          <AiModelRouterSection settings={settings} onUpdateSettings={onUpdateSettings} />

          <div className="ai-runtime-section">
            <div className="ai-runtime-section-head">
              <span>{overlayT(locale, 'aiRuntime.trialHeading')}</span>
              <span className="muted small">
                {resolved.trialConfigured
                  ? overlayT(locale, 'aiRuntime.trialTurnsLeft', {
                      remaining: resolved.trialRemaining ?? 0,
                      max: resolved.trialMax ?? 10,
                    })
                  : overlayT(locale, 'aiRuntime.trialOptionalProxy')}
              </span>
            </div>
            <div className="ai-runtime-row">
              <Input
                type="url"
                aria-label={overlayT(locale, 'aiRuntime.trialProxyUrlAria')}
                placeholder="https://trial.barocss.dev/api/chat"
                value={settings.trialUrl ?? ''}
                onChange={e => onUpdateSettings({ ...settings, trialUrl: e.currentTarget.value.trim() || undefined })}
                className="min-w-0 flex-1 mono"
              />
            </div>
          </div>

          <div className="ai-runtime-section">
            <div className="ai-runtime-section-head">
              <span>{overlayT(locale, 'aiRuntime.localCliHeading')}</span>
              <span className={resolved.localAvailable ? 'ai-runtime-ok small' : 'muted small'}>
                {probingLocal
                  ? overlayT(locale, 'aiRuntime.statusChecking')
                  : resolved.localAvailable
                    ? overlayT(locale, 'aiRuntime.statusConnected')
                    : overlayT(locale, 'aiRuntime.statusNotDetected')}
              </span>
            </div>
            <div className="ai-runtime-row">
              <code className="ai-runtime-code">{START_CHAT_COMMAND}</code>
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={overlayT(locale, 'aiRuntime.recheckAria')}
                disabled={probingLocal}
                onClick={onRefreshLocal}
              >
                <Icon name="refresh" small />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
