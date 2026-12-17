import { useCallback, useEffect, useMemo, useState } from 'react';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { VersionLog } from '@barocss/cad-model/versions/log';
import type {
  PlmLifecycleState,
  PlmPartRevision,
  RollupBomReport,
  WhereUsedImpactReport,
} from '@barocss/plugin-plm-streaming';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { derivePlmCheckInPayload } from '../storage/plmCheckInDerivation';

interface PlmVaultResponse {
  readonly revisions: readonly PlmPartRevision[];
  readonly rootPartId: string | null;
  readonly rootRevision: string | null;
  readonly rollupBom: RollupBomReport | null;
}

const STATE_COLOR: Record<PlmLifecycleState, { bg: string; fg: string }> = {
  WIP: { bg: 'rgba(148,163,184,0.18)', fg: '#cbd5e1' },
  IN_REVIEW: { bg: 'rgba(251,191,36,0.2)', fg: '#fbbf24' },
  RELEASED: { bg: 'rgba(34,197,94,0.18)', fg: '#4ade80' },
  OBSOLETE: { bg: 'rgba(248,113,113,0.18)', fg: '#f87171' },
};

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

export interface PlmVaultPanelProps {
  readonly baseUrl: string;
  readonly doc?: StudioDoc;
  readonly activePartName?: string;
  readonly versionLog?: VersionLog | null;
  readonly author?: string;
  readonly evaluatedBodies?: readonly BodyResult[];
  readonly dfmCriticalCount?: number;
  readonly assemblyInterferenceCount?: number;
}

export function PlmVaultPanel({
  baseUrl,
  doc,
  activePartName,
  versionLog,
  author,
  evaluatedBodies,
  dfmCriticalCount,
  assemblyInterferenceCount,
}: PlmVaultPanelProps) {
  const [vault, setVault] = useState<PlmVaultResponse | null>(null);
  const [whereUsed, setWhereUsed] = useState<WhereUsedImpactReport | null>(null);
  const [partIdOverride, setPartIdOverride] = useState<string | null>(null);
  const [revisionOverride, setRevisionOverride] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const plmBase = `${baseUrl.replace(/\/+$/, '')}/plm`;

  const derived = useMemo(
    () =>
      derivePlmCheckInPayload({
        doc: doc ?? emptyDoc(),
        activePartName,
        vaultRevisions: vault?.revisions ?? [],
        versionLog: versionLog ?? null,
        author,
        evaluatedBodies,
        dfmCriticalCount,
        assemblyInterferenceCount,
      }),
    [
      activePartName,
      assemblyInterferenceCount,
      author,
      dfmCriticalCount,
      doc,
      evaluatedBodies,
      vault?.revisions,
      versionLog,
    ],
  );

  // Reset manual overrides whenever the active document changes
  useEffect(() => {
    setPartIdOverride(null);
    setRevisionOverride(null);
  }, [activePartName, doc]);

  const effectivePartId = partIdOverride ?? derived.partId;
  const effectiveRevision = revisionOverride ?? derived.revision;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${plmBase}/vault`);
      if (!res.ok) throw new Error(`PLM vault HTTP ${res.status}`);
      const data = (await res.json()) as PlmVaultResponse;
      setVault(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [plmBase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const checkIn = async () => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const targetPartId = effectivePartId.trim() || derived.partId;
      const targetRevision = effectiveRevision.trim() || derived.revision;
      const res = await fetch(`${plmBase}/revisions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partId: targetPartId,
          revision: targetRevision,
          name: derived.name,
          author: derived.author,
          ...(derived.parentRevision ? { parentRevision: derived.parentRevision } : {}),
          unitMassG: derived.unitMassG,
          unitCostUsd: derived.unitCostUsd,
          processCategory: derived.processCategory,
          requiredApprovals: derived.requiredApprovals,
          children: derived.children,
          linkedDrawingIds: derived.linkedDrawingIds,
          linkedMateIds: derived.linkedMateIds,
          linkedSimIds: derived.linkedSimIds,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const created = (await res.json()) as PlmPartRevision;
      setPartIdOverride(null);
      setRevisionOverride(null);
      setStatusMsg(
        `Checked in ${created.partId}@${created.revision} (${created.state} · ${derived.unitMassG.toFixed(1)} g · $${derived.unitCostUsd.toFixed(2)})`,
      );
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const submitReview = async (pid: string, rev: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${plmBase}/revisions/${encodeURIComponent(pid)}/${encodeURIComponent(rev)}/submit`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(await res.text());
      setStatusMsg(`Submitted ${pid}@${rev} for ECO review`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const approveRelease = async (pid: string, rev: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${plmBase}/revisions/${encodeURIComponent(pid)}/${encodeURIComponent(rev)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approver: derived.author,
          gateChecks: derived.gateChecks,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const updated = (await res.json()) as PlmPartRevision;
      setStatusMsg(`ECO Gate PASS → ${updated.partId}@${updated.revision} ${updated.state}`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const inspectWhereUsed = async (pid: string) => {
    setError(null);
    try {
      const res = await fetch(`${plmBase}/where-used/${encodeURIComponent(pid)}`);
      if (!res.ok) throw new Error(await res.text());
      setWhereUsed((await res.json()) as WhereUsedImpactReport);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const downloadBomCsv = async () => {
    if (!vault?.rootPartId || !vault.rootRevision) return;
    try {
      const res = await fetch(
        `${plmBase}/revisions/${encodeURIComponent(vault.rootPartId)}/${encodeURIComponent(vault.rootRevision)}/bom?format=csv`,
      );
      if (!res.ok) throw new Error(`BOM export failed (${res.status})`);
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${vault.rootPartId}-${vault.rootRevision}-mbom.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Exported ERP MBOM CSV (${csv.split('\n').length - 1} items)`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div
      className="mt-1.5 space-y-1.5 rounded-md border border-[var(--line)] bg-[var(--panel-2)]/40 p-1.5 text-[11px]"
      data-plm-vault-panel="true"
      aria-label="PLM Vault and ECO Release"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <span className="font-medium uppercase tracking-wide text-[10px] text-muted-foreground">PLM Vault &amp; ECO</span>
        {vault && (
          <span className="font-mono text-[9.5px] text-muted-foreground" style={{ whiteSpace: 'nowrap' }}>
            {vault.revisions.length} revs
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <TextInput
          aria-label="PLM Part ID"
          value={effectivePartId}
          onChange={e => setPartIdOverride(e.target.value)}
          onKeyDown={stop}
          style={{ flex: 1, minWidth: 0 }}
        />
        <TextInput
          aria-label="PLM Revision"
          value={effectiveRevision}
          onChange={e => setRevisionOverride(e.target.value)}
          onKeyDown={stop}
          style={{ width: 34 }}
        />
        <Button type="button" size="xs" variant="default" disabled={busy} data-plm-checkin="true" onClick={() => { void checkIn(); }}>
          Check-in
        </Button>
      </div>

      <div
        className="rounded border border-[var(--line)]/70 bg-[var(--panel)]/60 px-1.5 py-1 text-[10px] font-mono text-muted-foreground"
        data-plm-derived-summary="true"
      >
        <div>
          {derived.processCategory} · {derived.unitMassG.toFixed(1)} g · ${derived.unitCostUsd.toFixed(2)}
          {derived.children.length > 0 ? ` · ${derived.children.length} BOM` : ''}
        </div>
        <div>
          Gate: {derived.gateChecks.brepValid ? 'B-Rep OK' : 'B-Rep FAIL'} · DFM {derived.gateChecks.dfmCriticalCount} · Clash {derived.gateChecks.assemblyInterferenceCount}
        </div>
      </div>

      {vault?.rollupBom && (
        <div
          className="rounded border border-[var(--line)] bg-[var(--panel)] px-1.5 py-1 text-[10px]"
          data-plm-bom-summary="true"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
            <span className="font-mono font-medium">
              {vault.rootPartId}@{vault.rootRevision}
            </span>
            <Button type="button" size="xs" variant="ghost" data-plm-export-csv="true" onClick={() => { void downloadBomCsv(); }}>
              ERP CSV
            </Button>
          </div>
          <div className="font-mono text-muted-foreground">
            {vault.rollupBom.totalInstanceCount} parts · {vault.rollupBom.totalMassG.toFixed(1)} g · ${vault.rollupBom.totalCostUsd.toFixed(2)}
          </div>
        </div>
      )}

      {vault && (
        <div className="space-y-1" data-plm-revisions="true">
          {vault.revisions.slice(-4).map(rev => {
            const pill = STATE_COLOR[rev.state];
            return (
              <div
                key={`${rev.partId}@${rev.revision}`}
                style={{
                  padding: '4px 6px',
                  borderRadius: 6,
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                  <span className="font-mono" style={{ fontSize: 10, fontWeight: 600 }}>
                    {rev.partId}@{rev.revision}
                  </span>
                  <span
                    className="font-mono"
                    data-plm-rev-state={`${rev.partId}@${rev.revision}:${rev.state}`}
                    style={{
                      fontSize: 9,
                      padding: '1px 5px',
                      borderRadius: 99,
                      background: pill.bg,
                      color: pill.fg,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {rev.state}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginTop: 2 }}>
                  <span className="truncate text-[10px] text-muted-foreground">{rev.name}</span>
                  <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                    {rev.state === 'WIP' && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        data-plm-submit={`${rev.partId}@${rev.revision}`}
                        onClick={() => { void submitReview(rev.partId, rev.revision); }}
                      >
                        Review
                      </Button>
                    )}
                    {rev.state === 'IN_REVIEW' && (
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        disabled={busy}
                        data-plm-approve={`${rev.partId}@${rev.revision}`}
                        onClick={() => { void approveRelease(rev.partId, rev.revision); }}
                      >
                        Release
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      data-plm-where-used={rev.partId}
                      onClick={() => { void inspectWhereUsed(rev.partId); }}
                    >
                      Used
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {whereUsed && (
        <div
          className="rounded border border-[var(--line)] bg-[var(--panel)] px-1.5 py-1 text-[10px] font-mono"
          data-plm-where-used-report="true"
        >
          <div style={{ color: '#fbbf24', fontWeight: 600 }}>Where-Used: {whereUsed.targetPartId}</div>
          <div>Top: {whereUsed.affectedTopAssemblies.join(', ') || 'None'}</div>
          <div className="text-muted-foreground">
            Impacted: {whereUsed.allImpactedParts.length} asm · {whereUsed.affectedDrawingIds.length} dwg ({whereUsed.queryTimeMs}ms)
          </div>
        </div>
      )}

      {statusMsg && <div role="status" className="text-[10px] font-mono" style={{ color: '#4ade80' }}>{statusMsg}</div>}
      {error && <div role="alert" className="text-[10px] text-red-400">{error}</div>}
    </div>
  );
}
