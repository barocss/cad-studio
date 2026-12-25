import { useMemo, useRef } from 'react';
import { AlertTriangle, ArrowDownRight } from 'lucide-react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { analyzeFeatureDependencies } from '../app/featureDependencyGraph';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';

interface DeleteDependentsDialogProps {
  request: { label: string; deps: string[]; all?: readonly number[]; opener: HTMLElement | null } | null;
  doc?: StudioDoc;
  onHoverNode?(index: number | null): void;
  onCancel(): void;
  onDelete(): void;
}

export function DeleteDependentsDialog({ request, doc, onHoverNode, onCancel, onDelete }: DeleteDependentsDialogProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const localizedRequestLabel = request ? formatTreeFeatureLabel(request.label, locale) : '';
  const localizeRelation = (rel: string): string => {
    const norm = rel.trim().toLowerCase();
    if (norm === 'face/edge') return t('dep.relation.faceEdge');
    if (norm === 'body') return t('dep.relation.body');
    if (norm === 'sketch') return t('dep.relation.sketch');
    if (norm === 'plane') return t('dep.relation.plane');
    if (norm === 'axis') return t('dep.relation.axis');
    if (norm === 'feature') return t('dep.relation.feature');
    return rel;
  };

  const report = useMemo(() => {
    const targetIdx = request?.all?.[0];
    if (!doc || typeof targetIdx !== 'number') return null;
    return analyzeFeatureDependencies(doc, targetIdx);
  }, [doc, request]);

  const handleCancel = () => {
    onHoverNode?.(null);
    onCancel();
  };

  const handleDelete = () => {
    onHoverNode?.(null);
    onDelete();
  };

  return <Dialog open={!!request} onOpenChange={open => { if (!open) handleCancel(); }}>
    <DialogContent role="dialog" aria-modal="true" className="w-[460px] max-w-[92vw] p-4" aria-label={t('dep.deleteDialogAria')} aria-labelledby={undefined}
      data-pre-delete-impact-dialog="true"
      onOpenAutoFocus={event => {
        event.preventDefault();
        opener.current = request?.opener ?? null;
        cancel.current?.focus();
      }}
      onEscapeKeyDown={event => event.stopPropagation()}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
        opener.current = null;
      }}>
      {request && <>
        <DialogTitle className="m-0 flex items-center gap-1.5 text-sm font-semibold">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>
            {request.deps.length === 1
              ? t('dep.deleteTitleOne', { label: localizedRequestLabel })
              : t('dep.deleteTitleMany', { label: localizedRequestLabel, count: request.deps.length })}
          </span>
        </DialogTitle>
        <DialogDescription className="mt-2 text-xs text-muted-foreground">
          {request.deps.length === 1
            ? t('dep.deleteDescOne')
            : t('dep.deleteDescMany', { count: request.deps.length })}
        </DialogDescription>
        <div className="mt-3 max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-border/70 bg-muted/20 p-1.5" role="list" aria-label={t('dep.impactedListAria')}>
          {report && report.children.length > 0 ? (
            report.children.map(child => (
              <Button
                key={child.featureId}
                type="button"
                variant="ghost"
                size="sm"
                className="h-auto w-full justify-between px-2 py-1 text-left font-normal"
                data-impact-node={child.index}
                onMouseEnter={() => onHoverNode?.(child.index)}
                onMouseLeave={() => onHoverNode?.(null)}
                onFocus={() => onHoverNode?.(child.index)}
                onBlur={() => onHoverNode?.(null)}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
                  <span className="truncate text-xs font-medium text-foreground">
                    #{child.index + 1} {formatTreeFeatureLabel(child.label, locale)}
                  </span>
                </span>
                <span className="ml-2 flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{localizeRelation(child.relation)}</span>
                  <span className="rounded bg-muted/70 px-1.5 py-0.5">{child.direct ? t('dep.badgeDirect') : t('dep.badgeCascade')}</span>
                </span>
              </Button>
            ))
          ) : (
            request.deps.map((depLabel, i) => (
              <div key={`${depLabel}-${i}`} role="listitem" className="flex items-center gap-1.5 px-2 py-1 text-xs text-foreground">
                <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
                <span className="truncate">{formatTreeFeatureLabel(depLabel, locale)}</span>
              </div>
            ))
          )}
        </div>
        {report && (report.impactedMates.length > 0 || report.impactedDrawingCount > 0) && (
          <div className="mt-2 rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{t('dep.alsoImpactedLabel')}</span>
            {report.impactedMates.length > 0 && (
              <span>
                {report.impactedMates.length === 1
                  ? t('dep.assemblyMateOne', { count: 1 })
                  : t('dep.assemblyMateMany', { count: report.impactedMates.length })}
              </span>
            )}
            {report.impactedMates.length > 0 && report.impactedDrawingCount > 0 && <span> · </span>}
            {report.impactedDrawingCount > 0 && (
              <span>
                {report.impactedDrawingCount === 1
                  ? t('dep.drawingAnnoOne', { count: 1 })
                  : t('dep.drawingAnnoMany', { count: report.impactedDrawingCount })}
              </span>
            )}
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button ref={cancel} variant="outline" size="sm" onClick={handleCancel}>{t('dep.cancelBtn')}</Button>
          <Button variant="destructive" size="sm" onClick={handleDelete}>{t('dep.confirmDeleteBtn', { count: request.deps.length + 1 })}</Button>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
