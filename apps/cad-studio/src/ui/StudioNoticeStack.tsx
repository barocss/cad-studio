import type { ReactNode } from 'react';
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
import { useStudioT } from '../i18n/StudioLocaleContext';
interface StudioNoticeStackProps {
  doc?: StudioDoc;
  recovery: Pick<Recovery, 'savedAt' | 'fileName' | 'kind'> | null;
  notice: StudioNotice | null;
  restoreRecovery(): void;
  discardRecovery(): void;
  dismissNotice?(): void;
  onConvertMeshToCad?(): void;
  children: ReactNode;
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

export function StudioNoticeStack({ doc, recovery, notice, restoreRecovery, discardRecovery, dismissNotice, onConvertMeshToCad, children }: StudioNoticeStackProps) {
  const t = useStudioT();
  const showConvertMeshCta = Boolean(notice && !notice.action && onConvertMeshToCad && isFacetedMeshDiagnostic(notice));
  const waveADiag = parseWaveADiagnosticSummary(notice);
  const safeTitle = notice ? humanizeHudStepText(coerceNoticeText(notice.title), doc) : '';
  const safeHint = notice ? humanizeHudStepText(coerceNoticeText(notice.hint), doc) : '';
  const safeDetail = notice ? coerceNoticeText(notice.detail) : '';
  return <div className="toast-stack">
    {recovery && <div className="toast card recovery" role="dialog" aria-label={t('recovery.ariaLabel')} data-recovery-kind={recovery.kind ?? 'unsaved'}>
      <Icon name="history" className="accent" />
      <div>
        <div className="toast-title">
          {t(recovery.kind === 'saved' ? 'recovery.savedTitle' : 'recovery.title', { time: new Date(recovery.savedAt).toLocaleString() })}
        </div>
        <div className="toast-hint">
          {t(recovery.kind === 'saved' ? 'recovery.savedHint' : 'recovery.hint', { fileName: recovery.fileName })}
        </div>
        <div className="row-actions">
          <Button variant="default" size="sm" className="primary" onClick={restoreRecovery}>
            {t(recovery.kind === 'saved' ? 'recovery.reopen' : 'recovery.restore')}
          </Button>
          <Button variant="outline" size="sm" onClick={discardRecovery}>{t('recovery.discard')}</Button>
        </div>
      </div>
    </div>}
    {children}
    {notice && <div className="toast card" role="alert">
      <Icon name="info" className="accent" />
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
              Convert Mesh to CAD
            </Button>
          </div>
        )}
      </div>
      {dismissNotice && <ToolIconButton aria-label="Dismiss" onClick={dismissNotice}><Icon name="close" small /></ToolIconButton>}
    </div>}
  </div>;
}
