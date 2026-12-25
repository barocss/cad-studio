import { useEffect, useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { useStudioLocale, useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { STUDIO_I18N_DICTIONARY, type StudioI18nKey } from '../i18n/studioI18n';
import { ROW } from '../ui/panelStyles';
import {
  compareLocalSnapshot,
  deleteLocalSnapshot,
  diffLocalSnapshotDetails,
  loadLocalSnapshots,
  saveLocalSnapshot,
  type LocalVersionSnapshot,
} from './localVersionSnapshots';

function localizeDiffFieldKey(t: StudioTranslateFn, fieldKey: string): string {
  const key = `versions.diff.field.${fieldKey}` as StudioI18nKey;
  if (Object.prototype.hasOwnProperty.call(STUDIO_I18N_DICTIONARY.en, key)) {
    return t(key);
  }
  return fieldKey;
}

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

function formatSnapshotTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export interface LocalVersionSnapshotsCardProps {
  readonly doc: StudioDoc;
  readonly scopeKey: string;
  readonly onOpen: (next: StudioDoc) => void;
  readonly onSaved?: (snapshot: LocalVersionSnapshot, totalCount: number) => void;
  readonly fallbackNotice?: boolean;
}

/**
 * Immediate local snapshot store UI for unauthenticated / local sessions and
 * timeout/chunk-error fallback so the Versions tab never stalls on "Loading versions..." (#1445).
 */
export function LocalVersionSnapshotsCard({
  doc,
  scopeKey,
  onOpen,
  onSaved,
  fallbackNotice = false,
}: LocalVersionSnapshotsCardProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [snapshots, setSnapshots] = useState<LocalVersionSnapshot[]>(() =>
    loadLocalSnapshots(scopeKey),
  );
  const [draftName, setDraftName] = useState('');
  const [comparingId, setComparingId] = useState<string | null>(null);

  useEffect(() => {
    setSnapshots(loadLocalSnapshots(scopeKey));
    setComparingId(null);
  }, [scopeKey]);

  const comparingSnap = useMemo(
    () => (comparingId ? snapshots.find((s) => s.id === comparingId) ?? null : null),
    [comparingId, snapshots],
  );

  const compared = useMemo(
    () => (comparingSnap ? compareLocalSnapshot(comparingSnap.doc, doc) : null),
    [comparingSnap, doc],
  );

  const diffDetails = useMemo(
    () => (comparingSnap ? diffLocalSnapshotDetails(comparingSnap.doc, doc) : null),
    [comparingSnap, doc],
  );

  const handleSave = () => {
    const updated = saveLocalSnapshot(scopeKey, doc, draftName.trim() || undefined);
    setSnapshots(updated);
    setDraftName('');
    const created = updated[0];
    if (created) onSaved?.(created, updated.length);
  };

  return (
    <div
      className="mt-1 space-y-1.5 rounded-md border border-[var(--line)] bg-[var(--panel-2)]/40 p-2"
      data-local-version-snapshots="true"
      aria-label={t('versions.localSnapshotsTitle')}
    >
      <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
        <span>{t('versions.localSnapshotsTitle')}</span>
        <span className="font-mono text-[10px] text-muted-foreground">{snapshots.length}</span>
      </div>

      {fallbackNotice && (
        <div className="text-[10.5px] text-muted-foreground" role="status" data-versions-local-fallback="true">
          {t('versions.localFallbackNotice')}
        </div>
      )}

      <form
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        <TextInput
          className="min-w-0 w-full"
          aria-label={t('versions.versionNamePlaceholder')}
          placeholder={t('versions.versionNamePlaceholder')}
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onKeyDown={stop}
        />
        <Button
          type="submit"
          variant="default"
          size="xs"
          className="w-full shrink-0"
          data-local-snapshot-save="true"
        >
          {t('versions.saveSnapshotBtn')}
        </Button>
      </form>

      {snapshots.length === 0 ? (
        <div
          className="py-1 text-[11px] text-muted-foreground"
          role="status"
          data-local-snapshots-empty="true"
        >
          {t('versions.localEmpty')}
        </div>
      ) : (
        <ul className="m-0 list-none space-y-1.5 pl-0" aria-label={t('versions.localSnapshotsTitle')}>
          {snapshots.map((snap) => {
            const isComparing = comparingId === snap.id;
            return (
              <li
                key={snap.id}
                className="flex flex-col gap-1 rounded border border-[var(--line)]/60 bg-[var(--panel)]/50 px-2 py-1.5 text-[11px]"
                data-local-snapshot-item={snap.id}
              >
                <div className="flex flex-col gap-0.5">
                  <span className="min-w-[80px] break-words font-medium leading-snug" title={snap.name}>
                    {snap.name}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {formatSnapshotTime(snap.createdAt)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setComparingId(isComparing ? null : snap.id)}
                  >
                    {isComparing ? t('versions.hideBtn') : t('versions.compareBtn')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onOpen(snap.doc)}
                  >
                    {t('versions.restoreBtn')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="ml-auto text-muted-foreground"
                    aria-label={t('versions.deleteSnapshotAria', { name: snap.name })}
                    onClick={() => {
                      if (comparingId === snap.id) setComparingId(null);
                      setSnapshots(deleteLocalSnapshot(scopeKey, snap.id));
                    }}
                  >
                    ×
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {compared && comparingSnap && (
        <div
          className="rounded border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-[11px]"
          role="status"
          data-local-snapshot-compare="true"
        >
          <div className="font-medium text-muted-foreground">
            {comparingSnap.name} → {t('versions.workingDocLabel')}
          </div>
          {compared.same ? (
            <div className="mt-0.5 text-muted-foreground">{t('versions.compareNoChanges')}</div>
          ) : (
            <>
              <div className="mt-0.5 font-mono text-[10.5px]">
                {t('versions.compareChangeSummary', {
                  features: compared.features.length,
                  params: compared.parameters.length,
                  fields: compared.fields.length + (diffDetails?.fieldChangesCount ?? 0),
                })}
              </div>
              {diffDetails && (diffDetails.features.length > 0 || diffDetails.parameters.length > 0) && (
                <ul
                  className="m-0 mt-1.5 list-none space-y-1 border-t border-[var(--line)]/60 pt-1.5 pl-0 text-[10.5px]"
                  data-local-snapshot-diff-list="true"
                >
                  {diffDetails.features.map((feat) => {
                    const localizedLabel = formatTreeFeatureLabel(feat.featureLabel, locale);
                    if (feat.kind === 'added' || feat.kind === 'removed') {
                      const sign = feat.kind === 'added' ? '+' : '−';
                      const badge = feat.kind === 'added' ? t('versions.diff.added') : t('versions.diff.removed');
                      return (
                        <li
                          key={`${feat.kind}-${feat.nodeIndex}`}
                          className="flex flex-wrap items-baseline gap-1 font-mono"
                          data-snapshot-diff-row={feat.kind}
                        >
                          <span className={feat.kind === 'added' ? 'text-emerald-400' : 'text-rose-400'}>
                            {sign}
                          </span>
                          <span className="font-medium text-foreground">
                            #{feat.nodeIndex + 1} {localizedLabel}
                          </span>
                          <span className="text-muted-foreground">({badge})</span>
                        </li>
                      );
                    }
                    if (feat.fields.length === 0) {
                      return (
                        <li
                          key={`mod-${feat.nodeIndex}`}
                          className="font-mono text-foreground"
                          data-snapshot-diff-row="modified"
                        >
                          #{feat.nodeIndex + 1} {localizedLabel}
                        </li>
                      );
                    }
                    return feat.fields.map((field) => {
                      const unitSuffix = field.unit ? ` ${field.unit}` : '';
                      return (
                        <li
                          key={`mod-${feat.nodeIndex}-${field.fieldKey}`}
                          className="flex flex-wrap items-baseline gap-1 font-mono leading-snug"
                          data-snapshot-diff-row="field"
                          data-snapshot-diff-field={field.fieldKey}
                        >
                          <span className="font-medium text-foreground">
                            #{feat.nodeIndex + 1} {localizedLabel}
                          </span>
                          <span className="text-muted-foreground">
                            · {localizeDiffFieldKey(t, field.fieldKey)}:
                          </span>
                          <span className="text-muted-foreground line-through">
                            {field.before}
                            {unitSuffix}
                          </span>
                          <span className="text-muted-foreground">→</span>
                          <span className="font-semibold text-foreground">
                            {field.after}
                            {unitSuffix}
                          </span>
                        </li>
                      );
                    });
                  })}
                  {diffDetails.parameters.map((param) => (
                    <li
                      key={`param-${param.name}`}
                      className="flex flex-wrap items-baseline gap-1 font-mono leading-snug"
                      data-snapshot-diff-row="param"
                    >
                      <span className="text-muted-foreground">{t('versions.diff.paramPrefix')}</span>
                      <span className="font-medium text-foreground">{param.name}:</span>
                      <span className="text-muted-foreground line-through">
                        {param.before ?? '—'}
                      </span>
                      <span className="text-muted-foreground">→</span>
                      <span className="font-semibold text-foreground">
                        {param.after ?? '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
