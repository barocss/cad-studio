import { useCallback, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { overlayT } from '../i18n/overlayMenusI18n';
import { Icon } from './atoms';
import { useOverlayDismiss } from './overlayDismiss';

export interface BrowserSummaryControl {
  enabled: boolean;
  ready: boolean;
  failed: boolean;
  toggle(): void;
}

export interface BrowserProposalOption {
  kind: string;
  title: string;
  enabled: boolean;
  pending: boolean;
}

export interface BrowserProposalControl {
  options: readonly BrowserProposalOption[];
  ready: boolean;
  failed: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  toggle(kind: any): void;
}

export interface ChatIntegrationsPopoverProps {
  browserSummary?: BrowserSummaryControl;
  browserProposal?: BrowserProposalControl;
  onOpenAgentMcpSetup?: () => void;
  defaultOpen?: boolean;
}

export function ChatIntegrationsPopover({
  browserSummary,
  browserProposal,
  onOpenAgentMcpSetup,
  defaultOpen = false,
}: ChatIntegrationsPopoverProps) {
  const locale = useStudioLocale();
  const [open, setOpen] = useState(defaultOpen);
  const anchor = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const proposalOptions = browserProposal?.options ?? [];
  const hasActiveGrant = Boolean(
    browserSummary?.enabled || proposalOptions.some(option => option.enabled),
  );
  const hasAnyIntegration = Boolean(browserSummary || proposalOptions.length || onOpenAgentMcpSetup);

  const dismiss = useCallback(() => setOpen(false), []);
  useOverlayDismiss({ open, containerRef: anchor, onDismiss: dismiss, restoreFocusRef: trigger });

  return (
    <span ref={anchor} className="chat-integrations-anchor">
      <button
        ref={trigger}
        type="button"
        className={'tool small chat-integrations-trigger h-7 w-7 min-h-7 min-w-7 shrink-0 p-0 inline-flex items-center justify-center' + (open ? ' open' : '') + (hasActiveGrant ? ' active' : '')}
        aria-label={overlayT(locale, 'integrations.title')}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-integrations-active={hasActiveGrant ? 'true' : 'false'}
        title={hasActiveGrant ? overlayT(locale, 'integrations.titleActive') : overlayT(locale, 'integrations.title')}
        onClick={() => setOpen(value => !value)}
      >
        <Icon name="settings" small />
        {hasActiveGrant && <span className="chat-integrations-dot" aria-hidden="true" />}
      </button>
      {open && (
        <div
          className="card chat-integrations-popover"
          role="dialog"
          aria-label={overlayT(locale, 'integrations.dialogAria')}
        >
          <div className="chat-integrations-head">
            <span className="card-title">{overlayT(locale, 'integrations.heading')}</span>
            <ToolIconButton
              size="tiny"
              aria-label={overlayT(locale, 'integrations.closeAria')}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus({ preventScroll: true });
              }}
            >
              <Icon name="close" small />
            </ToolIconButton>
          </div>
          {!hasAnyIntegration ? (
            <div className="muted chat-integrations-empty">
              {overlayT(locale, 'integrations.empty')}
            </div>
          ) : (
            <div className="chat-integrations-body">
              {browserSummary && (
                <div className="chat-integrations-section">
                  <div className="chat-integrations-row">
                    <div className="chat-integrations-copy">
                      <span className="chat-integrations-label">{overlayT(locale, 'integrations.webMcpTitle')}</span>
                      <span className="muted chat-integrations-desc">
                        {overlayT(locale, 'integrations.webMcpDesc')}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant={browserSummary.enabled ? 'default' : 'outline'}
                      aria-label={overlayT(locale, 'integrations.webMcpAria')}
                      title={overlayT(locale, 'integrations.webMcpAria')}
                      aria-pressed={browserSummary.enabled}
                      disabled={!browserSummary.ready && !browserSummary.enabled}
                      onClick={browserSummary.toggle}
                    >
                      WebMCP
                    </Button>
                  </div>
                </div>
              )}
              {onOpenAgentMcpSetup && (
                <div className="chat-integrations-section">
                  <div className="chat-integrations-row">
                    <div className="chat-integrations-copy">
                      <span className="chat-integrations-label">{overlayT(locale, 'integrations.externalAgentTitle')}</span>
                      <span className="muted chat-integrations-desc">
                        {overlayT(locale, 'integrations.externalAgentDesc')}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-open-agent-mcp-setup="integrations-popover"
                      onClick={() => {
                        setOpen(false);
                        onOpenAgentMcpSetup();
                      }}
                    >
                      {overlayT(locale, 'integrations.setupBtn')}
                    </Button>
                  </div>
                </div>
              )}
              {proposalOptions.length > 0 && browserProposal && (
                <div className="chat-integrations-section">
                  <div className="chat-integrations-label">{overlayT(locale, 'integrations.proposalsHeading')}</div>
                  <div className="chat-integrations-grants">
                    {proposalOptions.map(option => (
                      <Button
                        key={option.kind}
                        type="button"
                        size="xs"
                        variant={option.enabled ? 'default' : 'outline'}
                        aria-label={overlayT(locale, 'integrations.allowProposalAria', { kind: option.kind })}
                        title={option.pending ? overlayT(locale, 'integrations.cancelProposalTitle') : option.title}
                        aria-pressed={option.enabled}
                        aria-busy={option.pending || undefined}
                        disabled={!browserProposal.ready && !option.enabled}
                        onClick={() => browserProposal.toggle(option.kind)}
                      >
                        {option.pending
                          ? overlayT(locale, 'integrations.evaluating')
                          : option.kind === 'Extrude'
                            ? overlayT(locale, 'integrations.propose')
                            : option.kind}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </span>
  );
}
