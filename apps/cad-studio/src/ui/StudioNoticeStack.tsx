import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { ToolIconButton } from '@/components/ui/tool-button';
import { humanizeHudStepText } from '../app/humanizeEntityIds';
import type { Recovery } from '../app/recovery';
import type { StudioNotice } from '../app/studioNotice';
import { Icon } from './atoms';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { isFacetedMeshDiagnostic, parseWaveADiagnosticSummary } from './threadClearancePresets';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateNoticeText } from '../i18n/fieldsRibbonI18n';
import { translateStudioCompanion } from '../i18n/interferenceI18n';
import { localizeExtraValidationHint, localizeExtraValidationTitle, sanitizeKernelDetailText } from './FeatureFailureNotice';

interface StudioNoticeStackProps {
  doc?: StudioDoc;
  recovery: Pick<Recovery, 'savedAt' | 'fileName' | 'kind' | 'displayLabel'> | null;
  notice: StudioNotice | null;
  restoreRecovery(): void;
  discardRecovery(): void;
  dismissNotice?(): void;
  onConvertMeshToCad?(): void;
  /** Optional initial deferred state (primarily for unit tests / controlled reopen pill verification). */
  initialRecoveryDeferred?: boolean;
  /** When true (e.g. Section View bottom bar is open), lift the bottom-right recovery pill so it never overlaps (#1427). */
  sectionBarOpen?: boolean;
  children?: ReactNode;
}

/** Pure helper determining whether a toast is a transient informational hint that should never block subsequent UI clicks (#827, #989). */
export function isTransientInfoNotice(
  notice: StudioNotice | null,
  options: { readonly showConvertMeshCta: boolean; readonly safeDetail: string },
): boolean {
  return Boolean(notice && !notice.inputPick && !notice.action && !options.showConvertMeshCta && !options.safeDetail);
}

function coerceNoticeText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  if (value instanceof Error) return value.message;
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const parts = [rec.title, rec.hint, rec.detail]
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    if (parts.length > 0) return parts.join(' — ');
  }
  return String(value);
}

export function StudioNoticeStack({
  doc,
  recovery,
  notice,
  restoreRecovery,
  discardRecovery,
  dismissNotice,
  onConvertMeshToCad,
  initialRecoveryDeferred = false,
  sectionBarOpen = false,
  children,
}: StudioNoticeStackProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const stackRef = useRef<HTMLDivElement | null>(null);
  const rawRecoveryName = recovery?.displayLabel || recovery?.fileName || '';
  const recoveryPartMatch = /^Part Studio\s+(\d+)$/.exec(rawRecoveryName.trim());
  const recoveryAsmMatch = /^Assembly\s+(\d+)$/.exec(rawRecoveryName.trim());
  const recoveryDwgMatch = /^Drawing\s+(\d+)$/.exec(rawRecoveryName.trim());
  const recoveryDisplayName = recoveryPartMatch
    ? t('tabs.default.partStudio', { n: recoveryPartMatch[1]! })
    : recoveryAsmMatch
      ? t('tabs.default.assembly', { n: recoveryAsmMatch[1]! })
      : recoveryDwgMatch
        ? t('tabs.default.drawing', { n: recoveryDwgMatch[1]! })
        : rawRecoveryName === 'Untitled'
          ? t('file.untitled')
          : rawRecoveryName;
  const recoveryKey = recovery ? `${recovery.savedAt}:${recoveryDisplayName}:${recovery.kind ?? 'unsaved'}` : null;
  const [deferredKey, setDeferredKey] = useState<string | null>(() =>
    initialRecoveryDeferred && recoveryKey ? recoveryKey : null,
  );
  const isRecoveryDeferred = Boolean(recovery && recoveryKey && deferredKey === recoveryKey);
  const hasUnconvertedImportedMesh = Boolean(
    notice?.documentOpen
      && doc?.nodes.some(n => n.kind === 'mesh')
      && !doc.nodes.some(n => n.kind === 'convert-mesh-to-cad'),
  );
  const showConvertMeshCta = Boolean(
    notice && !notice.action && onConvertMeshToCad && (isFacetedMeshDiagnostic(notice) || hasUnconvertedImportedMesh),
  );
  const waveADiag = parseWaveADiagnosticSummary(notice);
  const rawTitle = notice ? humanizeHudStepText(coerceNoticeText(notice.title).replace(/\s*\(b\d+(?:_part\d+|_neg|_pos)?\)/g, ''), doc) : '';
  const rawHint = notice ? humanizeHudStepText(coerceNoticeText(notice.hint).replace(/\s*\(b\d+(?:_part\d+|_neg|_pos)?\)/g, ''), doc) : '';
  const safeTitle = notice ? (localizeExtraValidationTitle(rawTitle, locale) ?? translateNoticeText(locale, rawTitle)) : '';
  const safeHint = notice ? (localizeExtraValidationHint(rawHint, locale) ?? localizeExtraValidationTitle(rawHint, locale) ?? translateNoticeText(locale, rawHint)) : '';
  const safeDetail = notice ? sanitizeKernelDetailText(coerceNoticeText(notice.detail), doc, locale) : '';
  const transientInfo = isTransientInfoNotice(notice, { showConvertMeshCta, safeDetail });

  // #827: Dismiss transient informational toasts (such as mate guidance) automatically after a short
  // window or when the user interacts with another control (like opening templates/samples).
  useEffect(() => {
    if (!transientInfo || !dismissNotice || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => dismissNotice(), 6000);
    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && stackRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-recovery-reopen="true"]')) return;
      dismissNotice();
    };
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };
  }, [transientInfo, notice, dismissNotice]);

  return <>
    <div ref={stackRef} className="toast-stack">
      {recovery && !isRecoveryDeferred && <div className="toast card recovery" role="dialog" aria-label={t('recovery.ariaLabel')} data-recovery-kind={recovery.kind ?? 'unsaved'}>
        <Icon name="history" className="text-primary" />
        <div>
          <div className="toast-title">
            {t(recovery.kind === 'saved' ? 'recovery.savedTitle' : 'recovery.title', { time: new Date(recovery.savedAt).toLocaleString(({ ko: 'ko-KR', en: 'en-US' } as const)[locale]) })}
          </div>
          <div className="toast-hint">
            {t(recovery.kind === 'saved' ? 'recovery.savedHint' : 'recovery.hint', { fileName: recoveryDisplayName })}
          </div>
          <div className="row-actions">
            <Button variant="default" size="sm" className="primary" onClick={restoreRecovery}>
              {t(recovery.kind === 'saved' ? 'recovery.reopen' : 'recovery.restore')}
            </Button>
            <Button variant="outline" size="sm" onClick={discardRecovery}>{t('recovery.discard')}</Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-recovery-later="true"
              onClick={() => setDeferredKey(recoveryKey)}
            >
              {translateStudioCompanion(locale, 'recovery.later')}
            </Button>
          </div>
        </div>
        <ToolIconButton
          aria-label={translateStudioCompanion(locale, 'recovery.later')}
          data-recovery-close="true"
          onClick={() => setDeferredKey(recoveryKey)}
        >
          <Icon name="close" small />
        </ToolIconButton>
      </div>}
      {children}
      {notice && <div
      className="toast card"
      role="alert"
      data-transient-notice={transientInfo ? 'true' : 'false'}
      onPointerDown={e => e.stopPropagation()}
      onPointerUp={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
    >
      <Icon name="info" className="text-primary" />
      <div
        className={notice.action ? 'cursor-pointer' : undefined}
        onClick={notice.action ? event => {
          if ((event.target as HTMLElement | null)?.closest('button, a, summary')) return;
          notice.action?.run();
        } : undefined}
      >
        <div className="toast-title">{safeTitle}</div>
        <div className="toast-hint">{safeHint}</div>
        {waveADiag && (
          <div className="mt-1 flex flex-col gap-0.5" data-wave-a-diagnostic={waveADiag.code}>
            <Badge variant="secondary" className="w-fit font-mono text-[9.5px]">
              {waveADiag.badge}
            </Badge>
            <span className="text-[11px] text-muted-foreground">{waveADiag.actionHint}</span>
          </div>
        )}
        {safeDetail && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="xs" className="mt-1 h-5 px-1 text-[10.5px] text-muted-foreground">
                {t('notice.details')}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <code className="mt-1 block break-all text-[10.5px]">{safeDetail}</code>
            </CollapsibleContent>
          </Collapsible>
        )}
        {notice.action && <div className="row-actions"><Button variant="outline" size="sm" onClick={notice.action.run}>{notice.action.label}</Button></div>}
        {showConvertMeshCta && (
          <div className="row-actions">
            <Button
              type="button"
              variant="default"
              size="sm"
              data-convert-mesh-cta="true"
              onClick={() => {
                dismissNotice?.();
                onConvertMeshToCad?.();
              }}
            >
              {t('meshFlow.noticeCta')}
            </Button>
          </div>
        )}
      </div>
      {dismissNotice && (
        <ToolIconButton
          aria-label={t('common.close')}
          onPointerDown={e => { e.stopPropagation(); e.preventDefault(); }}
          onPointerUp={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); dismissNotice(); }}
        >
          <Icon name="close" small />
        </ToolIconButton>
      )}
    </div>}
      {recovery && isRecoveryDeferred && !notice && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className={`pointer-events-auto self-end ${!notice && sectionBarOpen ? 'mb-8' : ''} gap-1.5 border-[#6e4220] bg-[var(--panel-solid)]`}
          data-recovery-reopen="true"
          aria-label={translateStudioCompanion(locale, 'recovery.reopenBannerAria', { fileName: recoveryDisplayName })}
          title={translateStudioCompanion(locale, 'recovery.reopenBannerAria', { fileName: recoveryDisplayName })}
          onClick={() => setDeferredKey(null)}
        >
          <Icon name="history" small />
          <span>{translateStudioCompanion(locale, 'recovery.reopenBanner', { fileName: recoveryDisplayName })}</span>
        </Button>
      )}
    </div>
  </>;
}
