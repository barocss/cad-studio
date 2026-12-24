import { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight, GitBranch, Pencil, Trash2 } from 'lucide-react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { analyzeFeatureDependencies, type DependencyRelation, type FeatureDependencyEntry } from '../app/featureDependencyGraph';
import { useStudioLocale, useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';

function localizeDependencyRelation(relation: DependencyRelation, t: StudioTranslateFn): string {
  switch (relation) {
    case 'sketch': return t('dep.relation.sketch');
    case 'plane': return t('dep.relation.plane');
    case 'solid': return t('dep.relation.solid');
    case 'face/edge': return t('dep.relation.faceEdge');
    case 'profile': return t('dep.relation.profile');
    case 'reference': return t('dep.relation.reference');
  }
}

export interface FeatureDependencyInspectorProps {
  doc: StudioDoc;
  nodeIndex: number | null;
  onClose(): void;
  onSelectNode(index: number): void;
  onHoverNode(index: number | null): void;
  onEditNode(index: number): void;
  onDeleteNode(index: number): void;
}

function DependencyRow({
  entry,
  direction,
  onSelect,
  onHover,
}: {
  entry: FeatureDependencyEntry;
  direction: 'parent' | 'child';
  onSelect(index: number): void;
  onHover(index: number | null): void;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-auto w-full justify-between px-2 py-1.5 text-left font-normal"
      data-dependency-row={direction}
      data-dependency-node={entry.index}
      onMouseEnter={() => onHover(entry.index)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(entry.index)}
      onBlur={() => onHover(null)}
      onClick={() => onSelect(entry.index)}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {direction === 'parent' ? (
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
        ) : (
          <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
        )}
        <span className="truncate text-xs font-medium text-foreground">
          #{entry.index + 1} {formatTreeFeatureLabel(entry.label, locale)}
        </span>
      </span>
      <span className="ml-2 flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{localizeDependencyRelation(entry.relation, t)}</span>
        <span className="rounded bg-muted/70 px-1.5 py-0.5">
          {entry.direct
            ? t('dep.badgeDirect')
            : direction === 'parent'
              ? t('dep.badgeIndirect')
              : t('dep.badgeCascade')}
        </span>
      </span>
    </Button>
  );
}

export function FeatureDependencyInspector({
  doc,
  nodeIndex,
  onClose,
  onSelectNode,
  onHoverNode,
  onEditNode,
  onDeleteNode,
}: FeatureDependencyInspectorProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const report = useMemo(
    () => (nodeIndex === null ? null : analyzeFeatureDependencies(doc, nodeIndex)),
    [doc, nodeIndex],
  );

  return (
    <Dialog
      open={Boolean(report)}
      onOpenChange={open => {
        if (!open) {
          onHoverNode(null);
          onClose();
        }
      }}
    >
      <DialogContent
        className="w-[460px] max-w-[92vw] p-4"
        aria-label={t('dep.inspectorAria')}
        data-feature-dependency-inspector="true"
        onEscapeKeyDown={event => event.stopPropagation()}
      >
        {report && (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <DialogTitle className="m-0 flex items-center gap-1.5 text-sm font-semibold">
                  <GitBranch className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                  <span className="truncate">
                    #{report.target.index + 1} {formatTreeFeatureLabel(report.target.label, locale)}
                  </span>
                </DialogTitle>
                <DialogDescription className="mt-1 text-xs text-muted-foreground">
                  {t('dep.inspectorDesc')}
                </DialogDescription>
              </div>
            </div>

            <div className="mt-3 space-y-3">
              <section aria-label={t('dep.upstreamParents')} className="rounded-md border border-border/70 bg-muted/20 p-2">
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>{t('dep.upstreamParents')}</span>
                  <span className="font-mono">{report.parents.length}</span>
                </div>
                {report.parents.length === 0 ? (
                  <p className="px-1 py-1 text-xs text-muted-foreground">{t('dep.noParents')}</p>
                ) : (
                  <div className="max-h-36 space-y-0.5 overflow-y-auto">
                    {report.parents.map(entry => (
                      <DependencyRow
                        key={entry.featureId}
                        entry={entry}
                        direction="parent"
                        onSelect={onSelectNode}
                        onHover={onHoverNode}
                      />
                    ))}
                  </div>
                )}
              </section>

              <section aria-label={t('dep.downstreamChildren')} className="rounded-md border border-border/70 bg-muted/20 p-2">
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>{t('dep.downstreamChildren')}</span>
                  <span className="font-mono">{report.children.length}</span>
                </div>
                {report.children.length === 0 ? (
                  <p className="px-1 py-1 text-xs text-muted-foreground">{t('dep.noChildren')}</p>
                ) : (
                  <div className="max-h-40 space-y-0.5 overflow-y-auto">
                    {report.children.map(entry => (
                      <DependencyRow
                        key={entry.featureId}
                        entry={entry}
                        direction="child"
                        onSelect={onSelectNode}
                        onHover={onHoverNode}
                      />
                    ))}
                  </div>
                )}
              </section>

              {(report.impactedMates.length > 0 || report.impactedDrawingCount > 0) && (
                <div
                  className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground"
                  data-dependency-cross-impact="true"
                >
                  <span className="font-medium text-foreground">{t('dep.crossImpactLabel')}</span>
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
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const idx = report.target.index;
                    onHoverNode(null);
                    onClose();
                    onEditNode(idx);
                  }}
                >
                  <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {t('dep.editBtn')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    const idx = report.target.index;
                    onHoverNode(null);
                    onClose();
                    onDeleteNode(idx);
                  }}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {t('dep.deleteBtn')}
                </Button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onHoverNode(null);
                  onClose();
                }}
              >
                {t('dep.closeBtn')}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
