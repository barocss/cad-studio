import { useEffect, useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { ROW } from '../ui/panelStyles';
import {
  compareLocalSnapshot,
  deleteLocalSnapshot,
  loadLocalSnapshots,
  saveLocalSnapshot,
  type LocalVersionSnapshot,
} from './localVersionSnapshots';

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
  fallbackNotice = false,
}: LocalVersionSnapshotsCardProps) {
  const t = useStudioT();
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

  const handleSave = () => {
    const updated = saveLocalSnapshot(scopeKey, doc, draftName.trim() || undefined);
    setSnapshots(updated);
    setDraftName('');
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
        className={ROW}
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        <TextInput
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
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-medium" title={snap.name}>
                    {snap.name}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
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
            <div className="mt-0.5 font-mono text-[10.5px]">
              {t('versions.compareChangeSummary', {
                features: compared.features.length,
                params: compared.parameters.length,
                fields: compared.fields.length,
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
