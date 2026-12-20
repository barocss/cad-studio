import { useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from 'react';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import {
  buildDesignHealthFixPrompt,
  type DesignHealthReport,
  type HealthCheckItem,
  type HealthItemCategory,
} from '../app/designHealth';
import { Icon } from './atoms';
import { useExclusivePopover } from '../app/popoverBus';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateNoticeText } from '../i18n/fieldsRibbonI18n';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface DesignHealthPillProps {
  report: DesignHealthReport;
  onSelectEntities?(item: HealthCheckItem): void;
  onApplyQuickFix?(item: HealthCheckItem): void;
  onFixWithAi?(prompt: string, item?: HealthCheckItem): void;
  state?: { open: boolean; setOpen: Dispatch<SetStateAction<boolean>> };
  defaultOpen?: boolean;
}

const CATEGORY_LABEL_KEYS: Record<HealthItemCategory, StudioI18nKey> = {
  spec: 'health.cat.spec',
  interference: 'health.cat.interference',
  dfm: 'health.cat.dfm',
  evaluation: 'health.cat.evaluation',
  reference: 'health.cat.reference',
  assembly: 'health.cat.assembly',
  stability: 'health.cat.stability',
};

type TranslateFn = ReturnType<typeof useStudioT>;

export function formatDesignHealthBadge(report: DesignHealthReport, t: TranslateFn): string {
  const { counts, status } = report;
  if (status === 'fail') {
    return counts.failTotal === 1
      ? t('health.badge.failOne')
      : t('health.badge.failMany', { count: counts.failTotal });
  }
  if (status === 'warn') {
    return counts.warnTotal === 1
      ? t('health.badge.warnOne')
      : t('health.badge.warnMany', { count: counts.warnTotal });
  }
  if (status === 'ok') {
    return counts.specTotal > 0
      ? t('health.badge.okSpec', { pass: counts.specPass, total: counts.specTotal })
      : t('health.badge.okChecks');
  }
  if (report.badgeText === 'Checking…') {
    return t('health.badge.checking');
  }
  if (counts.specTotal > 0) {
    return t('health.badge.specCount', { count: counts.specTotal });
  }
  return t('topbar.checks');
}

export function formatDesignHealthSummary(report: DesignHealthReport, t: TranslateFn): string {
  const { counts } = report;
  const parts: string[] = [];
  if (counts.specTotal > 0) parts.push(t('health.summary.spec', { pass: counts.specPass, total: counts.specTotal }));
  if (counts.failTotal > 0) parts.push(t('health.summary.fail', { count: counts.failTotal }));
  if (counts.warnTotal > 0) parts.push(t('health.summary.warn', { count: counts.warnTotal }));
  if (parts.length) return parts.join(' · ');
  return report.status === 'ok' ? t('health.summary.allClear') : t('health.summary.none');
}

export function DesignHealthPill({ report, onSelectEntities, onApplyQuickFix, onFixWithAi, state, defaultOpen = false }: DesignHealthPillProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = state ? state.open : internalOpen;
  const setOpen = state ? state.setOpen : setInternalOpen;
  const anchor = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useExclusivePopover('checks', open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !anchor.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, setOpen]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
  };

  const canHighlight = (item: HealthCheckItem) =>
    Boolean(onSelectEntities && (item.entities?.length || item.bodyIndices?.length));

  const fixItem = (item: HealthCheckItem) => {
    if (!onFixWithAi) return;
    const prompt = buildDesignHealthFixPrompt(report, item);
    setOpen(false);
    onFixWithAi(prompt, item);
  };

  const fixAll = () => {
    if (!onFixWithAi) return;
    const prompt = buildDesignHealthFixPrompt(report);
    setOpen(false);
    onFixWithAi(prompt);
  };

  const badgeLabel = formatDesignHealthBadge(report, t);
  const summaryLabel = formatDesignHealthSummary(report, t);

  return (
    <span ref={anchor} className="health-anchor">
      <button
        ref={trigger}
        type="button"
        className={`health-pill ${report.status}${open ? ' open' : ''}`}
        aria-label={`Design health: ${report.badgeText}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-health-status={report.status}
        data-tip={t('topbar.designHealthTip')}
        data-tip-desc={summaryLabel}
        onClick={() => setOpen(value => !value)}
      >
        <span className="health-pill-text">{badgeLabel}</span>
      </button>
      {open && (
        <div
          className="card health-drawer"
          role="dialog"
          aria-label="Design health checks"
          onKeyDown={handleKeyDown}
        >
          <div className="health-head">
            <div className="health-head-copy">
              <span className="card-title">{t('topbar.designHealth')}</span>
              <span className="muted health-summary">{summaryLabel}</span>
            </div>
            <ToolIconButton
              size="tiny"
              aria-label="Close design health"
              onClick={() => {
                setOpen(false);
                trigger.current?.focus({ preventScroll: true });
              }}
            >
              <Icon name="close" small />
            </ToolIconButton>
          </div>

          {report.items.length === 0 ? (
            <div className="health-empty">
              <Icon name={report.status === 'ok' ? 'check_circle' : 'info'} small />
              <span>
                {report.status === 'ok'
                  ? t('health.empty.ok')
                  : t('health.empty.idle')}
              </span>
            </div>
          ) : (
            <ul className="health-list" aria-label="Design health issues">
              {report.items.map(item => {
                const highlightable = canHighlight(item);
                const categoryLabel = t(CATEGORY_LABEL_KEYS[item.category]);
                return (
                  <li key={item.id} className={`health-item ${item.severity}`} data-health-category={item.category}>
                    <div className="health-item-row">
                      {highlightable ? (
                        <button
                          type="button"
                          className="health-item-main clickable"
                          aria-label={`Highlight ${item.label}`}
                          onClick={() => onSelectEntities?.(item)}
                        >
                          <Icon name={item.severity === 'fail' ? 'error' : 'warning'} small />
                          <span className="health-item-copy">
                            <span className="health-item-top">
                              <span className="health-cat">{categoryLabel}</span>
                              <span className="health-item-label">{translateNoticeText(locale, item.label)}</span>
                            </span>
                            <span className="health-item-detail">{translateNoticeText(locale, item.detail)}</span>
                          </span>
                        </button>
                      ) : (
                        <div className="health-item-main">
                          <Icon name={item.severity === 'fail' ? 'error' : 'warning'} small />
                          <span className="health-item-copy">
                            <span className="health-item-top">
                              <span className="health-cat">{categoryLabel}</span>
                              <span className="health-item-label">{translateNoticeText(locale, item.label)}</span>
                            </span>
                            <span className="health-item-detail">{translateNoticeText(locale, item.detail)}</span>
                          </span>
                        </div>
                      )}
                      <div className="health-item-actions">
                        {highlightable && (
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={`Locate ${item.label}`}
                            onClick={() => onSelectEntities?.(item)}
                          >
                            <Icon name="my_location" small />{t('health.action.locate')}
                          </Button>
                        )}
                        {onApplyQuickFix && item.quickFix && (
                          <Button
                            size="xs"
                            variant="default"
                            aria-label={`Quick fix: ${item.quickFix.label}`}
                            title={item.quickFix.label}
                            onClick={() => { setOpen(false); onApplyQuickFix(item); }}
                          >
                            <Icon name="build" small />{t('health.action.quickFix')}
                          </Button>
                        )}
                        {onFixWithAi && (
                          <Button
                            size="xs"
                            variant="secondary"
                            aria-label={`Fix with AI: ${item.label}`}
                            onClick={() => fixItem(item)}
                          >
                            <Icon name="chat" small />{t('health.action.fixWithAi')}
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {report.items.length > 1 && onFixWithAi && (
            <div className="health-footer">
              <Button size="sm" variant="default" aria-label="Fix all with AI" onClick={fixAll}>
                <Icon name="chat" small />{t('health.action.fixAllWithAi', { count: report.items.length })}
              </Button>
            </div>
          )}
        </div>
      )}
    </span>
  );
}
