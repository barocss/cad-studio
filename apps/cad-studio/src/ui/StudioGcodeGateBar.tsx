import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { splitGcodeLines } from '../cam/camCutParamValidation';
import {
  downloadStudioGatedGCode,
  StudioGcodeGateRefusalError,
  type AnyStudioGatedGcodeArtifact,
} from '../cam/studioGcodeReleaseGate';

export interface StudioGcodeGateBarProps {
  /** Key identifying the current toolpath inputs; resets verification state whenever inputs change. */
  readonly inputSignature: string;
  readonly filename: string;
  readonly previewArtifact: AnyStudioGatedGcodeArtifact | null;
  readonly buildReleaseArtifact: () => AnyStudioGatedGcodeArtifact;
  readonly buildBypassArtifact: (bypass: { reason: string; actor?: string }) => AnyStudioGatedGcodeArtifact;
  readonly downloadActionAttr?: string;
  /** External safety blockers (e.g. setup operation depth > stock Z thickness) that forbid 3-way verification (#1422). */
  readonly externalBlockReasons?: readonly string[];
}

export function StudioGcodeGateBar({
  inputSignature,
  filename,
  previewArtifact,
  buildReleaseArtifact,
  buildBypassArtifact,
  downloadActionAttr = 'download-cam-gcode',
  externalBlockReasons = [],
}: StudioGcodeGateBarProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [verifiedState, setVerifiedState] = useState<{
    readonly sig: string;
    readonly artifact: AnyStudioGatedGcodeArtifact;
  } | null>(null);
  const [bypassState, setBypassState] = useState<{
    readonly sig: string;
    readonly artifact: AnyStudioGatedGcodeArtifact;
  } | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideActor, setOverrideActor] = useState('');
  const [refusal, setRefusal] = useState<{ readonly code: string; readonly message: string } | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerSearch, setViewerSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [exportedInfo, setExportedInfo] = useState<string | null>(null);

  const notifyExportComplete = (artifact: AnyStudioGatedGcodeArtifact | null) => {
    if (!artifact) return;
    const lines = splitGcodeLines(artifact.gcode ?? '').length;
    const bytes = new TextEncoder().encode(artifact.gcode ?? '').byteLength;
    const title = t('cam.gate.exportedTitle', { fileName: filename });
    const bcp47 = ({ ko: 'ko-KR', en: 'en-US' } as const)[locale];
    const hint = t('cam.gate.exportedHint', {
      lines: lines.toLocaleString(bcp47),
      bytes: bytes.toLocaleString(bcp47),
    });
    setExportedInfo(`${title} (${hint})`);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('barocss:studio-notice', {
        detail: { title, hint, detail: '', autoDismissMs: 4200 },
      }));
    }
  };

  const hasExternalBlock = externalBlockReasons.length > 0;
  const effectiveSig = `${inputSignature}|blk:${externalBlockReasons.join('|')}`;

  useEffect(() => {
    setRefusal(null);
    setExportedInfo(null);
  }, [effectiveSig]);

  const activeVerified = !hasExternalBlock && verifiedState?.sig === effectiveSig ? verifiedState.artifact : null;
  const activeBypass = bypassState?.sig === effectiveSig ? bypassState.artifact : null;
  const effectiveArtifact = activeVerified ?? activeBypass ?? previewArtifact;

  const statusKind: 'verified' | 'override' | 'preview' = activeVerified
    ? 'verified'
    : activeBypass
      ? 'override'
      : 'preview';

  const checks = effectiveArtifact?.verification;

  const gcodeLines = useMemo(() => {
    const raw = effectiveArtifact?.gcode ?? '';
    return splitGcodeLines(raw);
  }, [effectiveArtifact?.gcode]);

  const filteredGcodeLines = useMemo(() => {
    const q = viewerSearch.trim().toLowerCase();
    const indexed = gcodeLines.map((text, idx) => ({ lineNumber: idx + 1, text }));
    if (!q) return indexed;
    return indexed.filter((row) => row.text.toLowerCase().includes(q));
  }, [gcodeLines, viewerSearch]);

  const canSubmitBypass =
    Boolean(previewArtifact) &&
    overrideReason.trim().length > 0 &&
    overrideActor.trim().length > 0;

  const handleCopyGcode = async () => {
    const text = effectiveArtifact?.gcode ?? '';
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in headless/non-secure context
    }
  };

  const handleVerify = () => {
    setRefusal(null);
    if (hasExternalBlock) {
      setVerifiedState(null);
      setRefusal({
        code: 'CAM_GCODE_RELEASE_REFUSED',
        message: externalBlockReasons.join(' · '),
      });
      return;
    }
    try {
      const verified = buildReleaseArtifact();
      setVerifiedState({ sig: effectiveSig, artifact: verified });
      setBypassState(null);
    } catch (err) {
      if (err instanceof StudioGcodeGateRefusalError) {
        setRefusal({ code: err.code, message: err.message });
      } else {
        setRefusal({ code: 'CAM_GCODE_RELEASE_REFUSED', message: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  const handleDownloadPreview = () => {
    setRefusal(null);
    if (hasExternalBlock) {
      setRefusal({
        code: 'CAM_GCODE_RELEASE_REFUSED',
        message: externalBlockReasons.join(' · '),
      });
      return;
    }
    try {
      downloadStudioGatedGCode(previewArtifact, filename, locale);
      notifyExportComplete(previewArtifact);
    } catch (err) {
      if (err instanceof StudioGcodeGateRefusalError) {
        setRefusal({ code: err.code, message: err.message });
      } else {
        setRefusal({ code: 'CAM_EMPTY_PROGRAM', message: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  const handleDownloadVerified = () => {
    setRefusal(null);
    if (hasExternalBlock) {
      setVerifiedState(null);
      setRefusal({
        code: 'CAM_GCODE_RELEASE_REFUSED',
        message: externalBlockReasons.join(' · '),
      });
      return;
    }
    try {
      const artifact = activeVerified ?? buildReleaseArtifact();
      setVerifiedState({ sig: effectiveSig, artifact });
      downloadStudioGatedGCode(artifact, filename, locale);
      notifyExportComplete(artifact);
    } catch (err) {
      if (err instanceof StudioGcodeGateRefusalError) {
        setRefusal({ code: err.code, message: err.message });
      } else {
        setRefusal({ code: 'CAM_GCODE_RELEASE_REFUSED', message: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  const handleBypassExport = () => {
    setRefusal(null);
    if (!canSubmitBypass) {
      setRefusal({
        code: 'CAM_BYPASS_REASON_REQUIRED',
        message: t('cam.gate.overrideRequiredHint'),
      });
      return;
    }
    try {
      const bypassed = buildBypassArtifact({
        reason: overrideReason.trim(),
        actor: overrideActor.trim(),
      });
      setBypassState({ sig: effectiveSig, artifact: bypassed });
      downloadStudioGatedGCode(bypassed, filename, locale);
      notifyExportComplete(bypassed);
    } catch (err) {
      if (err instanceof StudioGcodeGateRefusalError) {
        setRefusal({ code: err.code, message: err.message });
      } else {
        setRefusal({ code: 'CAM_BYPASS_REASON_REQUIRED', message: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  return (
    <div
      className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/50 p-2 break-keep"
      data-studio-gcode-gate="true"
      data-studio-gcode-policy-state={statusKind}
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Badge
          variant={statusKind === 'verified' ? 'secondary' : 'outline'}
          className={
            statusKind === 'verified'
              ? 'border-[color-mix(in_srgb,var(--studio-ok)_45%,transparent)] bg-[color-mix(in_srgb,var(--studio-ok)_14%,transparent)] font-mono text-[10.5px] font-semibold text-[var(--studio-ok)]'
              : 'border-[color-mix(in_srgb,var(--studio-warn)_45%,transparent)] bg-[color-mix(in_srgb,var(--studio-warn)_14%,transparent)] font-mono text-[10.5px] font-semibold text-[var(--studio-warn)]'
          }
          data-gcode-gate-badge={statusKind}
        >
          {statusKind === 'verified'
            ? t('cam.gate.status.verified')
            : statusKind === 'override'
              ? t('cam.gate.status.override')
              : t('cam.gate.status.preview')}
        </Badge>
        <Button
          type="button"
          size="xs"
          variant={statusKind === 'verified' ? 'outline' : 'secondary'}
          disabled={!previewArtifact || hasExternalBlock}
          onClick={handleVerify}
          data-gcode-gate-verify="true"
        >
          {t('cam.gate.verifyBtn')}
        </Button>
      </div>

      {checks && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] break-keep" data-gcode-gate-checks="true">
          <span
            className={`whitespace-nowrap ${checks.zmap.passed && !hasExternalBlock ? 'text-emerald-400' : 'text-muted-foreground'}`}
            data-gcode-check-zmap={checks.zmap.passed && !hasExternalBlock ? 'pass' : checks.zmap.executed ? 'fail' : 'pending'}
          >
            {checks.zmap.passed && !hasExternalBlock ? '✓' : '○'} {t('cam.gate.check.zmap')}
          </span>
          <span
            className={`whitespace-nowrap ${checks.clearance.passed && !hasExternalBlock ? 'text-emerald-400' : 'text-muted-foreground'}`}
            data-gcode-check-clearance={checks.clearance.passed && !hasExternalBlock ? 'pass' : checks.clearance.executed ? 'fail' : 'pending'}
          >
            {checks.clearance.passed && !hasExternalBlock ? '✓' : '○'} {t('cam.gate.check.clearance')}
          </span>
          <span
            className={`whitespace-nowrap ${checks.replay.passed && !hasExternalBlock ? 'text-emerald-400' : 'text-muted-foreground'}`}
            data-gcode-check-replay={checks.replay.passed && !hasExternalBlock ? 'pass' : checks.replay.executed ? 'fail' : 'pending'}
          >
            {checks.replay.passed && !hasExternalBlock ? '✓' : '○'} {t('cam.gate.check.replay')}
          </span>
        </div>
      )}

      {hasExternalBlock && (
        <div
          role="alert"
          data-gcode-gate-external-block="true"
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2 py-1 text-[10.5px] leading-snug text-destructive break-keep"
        >
          {externalBlockReasons.join(' · ') || t('cam.limit.throughCutBlocked')}
        </div>
      )}

      {!hasExternalBlock && effectiveArtifact && gcodeLines.length > 0 && (
        <div className="flex flex-col gap-1" data-gcode-inline-viewer="true">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="flex-1 text-[10.5px]"
              data-gcode-viewer-toggle="true"
              aria-expanded={viewerOpen}
              onClick={() => setViewerOpen((v) => !v)}
            >
              {viewerOpen
                ? t('cam.gate.viewerHide')
                : t('cam.gate.viewerShow', { lines: gcodeLines.length })}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="shrink-0 text-[10.5px]"
              data-gcode-viewer-copy="true"
              onClick={() => void handleCopyGcode()}
            >
              {copied ? t('cam.gate.viewerCopied') : t('cam.gate.viewerCopy')}
            </Button>
          </div>
          {viewerOpen && (
            <div className="flex flex-col gap-1 rounded border border-border/60 bg-[#0f172a] p-1.5">
              <div className="flex items-center gap-1.5">
                <Input
                  type="text"
                  value={viewerSearch}
                  onChange={(e) => setViewerSearch(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={t('cam.gate.viewerSearchPlaceholder')}
                  aria-label={t('cam.gate.viewerSearchPlaceholder')}
                  data-gcode-viewer-search="true"
                  className="h-6 min-w-0 flex-1 bg-background/80 px-1.5 font-mono text-[10px]"
                />
                <span className="shrink-0 font-mono text-[9.5px] text-[#94a3b8]">
                  {t('cam.gate.viewerMatchCount', {
                    shown: filteredGcodeLines.length,
                    total: gcodeLines.length,
                  })}
                </span>
              </div>
              <pre
                className="m-0 max-h-44 overflow-auto whitespace-pre-wrap break-all font-mono text-[9.5px] leading-snug text-[#cbd5e1]"
                data-gcode-viewer-body="true"
              >
                {filteredGcodeLines
                  .map((row) => `${String(row.lineNumber).padStart(4, ' ')} | ${row.text}`)
                  .join('\n')}
              </pre>
            </div>
          )}
        </div>
      )}

      {effectiveArtifact && (
        <details className="text-[10.5px] text-muted-foreground" data-gcode-gate-hashes="true">
          <summary className="cursor-pointer select-none hover:text-foreground">
            {t('cam.gate.hashDetails')}
          </summary>
          <div className="mt-1 flex flex-col gap-0.5 font-mono text-[10px]">
            <span className="break-all" title={effectiveArtifact.evidenceSha256}>
              {t('cam.gate.evidenceHashLabel')}: {effectiveArtifact.evidenceSha256.slice(0, 16)}…
            </span>
            <span className="break-all" title={effectiveArtifact.gcodeSha256}>
              {t('cam.gate.gcodeHashLabel')}: {effectiveArtifact.gcodeSha256.slice(0, 16)}…
            </span>
          </div>
        </details>
      )}

      <div className="grid grid-cols-1 gap-1">
        {statusKind === 'verified' ? (
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={!effectiveArtifact || hasExternalBlock}
            onClick={handleDownloadVerified}
            className="w-full"
            data-cad-action={downloadActionAttr}
            data-gcode-export-mode="verified"
          >
            {t('cam.gate.exportVerifiedBtn')}
          </Button>
        ) : (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!previewArtifact || hasExternalBlock}
            onClick={handleDownloadPreview}
            className="w-full"
            data-cad-action={downloadActionAttr}
            data-gcode-export-mode="preview"
          >
            {t('cam.gate.exportPreviewBtn')}
          </Button>
        )}
      </div>

      {statusKind !== 'verified' && (
        <div className="flex flex-col gap-1 pt-0.5">
          <button
            type="button"
            className="self-start text-left text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            aria-label={t('cam.gate.overrideToggle')}
            data-gcode-override-toggle="true"
            aria-expanded={overrideOpen}
            onClick={() => setOverrideOpen(v => !v)}
          >
            {t('cam.gate.overrideToggle')}
          </button>
          {overrideOpen && (
            <div className="flex flex-col gap-1 pt-0.5" data-gcode-override-form="true">
              <Input
                type="text"
                value={overrideReason}
                onChange={e => setOverrideReason(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
                placeholder={t('cam.gate.overrideReasonPlaceholder')}
                aria-label={t('cam.gate.overrideReasonPlaceholder')}
                data-gcode-override-reason="true"
                className="h-7 px-2 text-[11.5px]"
              />
              <div className="flex items-center gap-1">
                <Input
                  type="text"
                  value={overrideActor}
                  onChange={e => setOverrideActor(e.target.value)}
                  onKeyDown={e => e.stopPropagation()}
                  placeholder={t('cam.gate.overrideActorPlaceholder')}
                  aria-label={t('cam.gate.overrideActorPlaceholder')}
                  data-gcode-override-actor="true"
                  className="h-7 flex-1 px-2 text-[11.5px]"
                />
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={!canSubmitBypass}
                  onClick={handleBypassExport}
                  data-gcode-override-submit="true"
                >
                  {t('cam.gate.exportOverrideBtn')}
                </Button>
              </div>
              {!canSubmitBypass && (
                <span className="text-[10px] text-muted-foreground" data-gcode-override-hint="true">
                  {t('cam.gate.overrideRequiredHint')}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {exportedInfo && (
        <div
          role="status"
          data-gcode-export-success="true"
          className="rounded-md border border-emerald-600/40 bg-emerald-600/10 px-2 py-1 text-[11px] font-medium text-foreground"
        >
          {exportedInfo}
        </div>
      )}

      {refusal && (
        <div
          role="alert"
          data-gcode-gate-refusal={refusal.code}
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] text-destructive"
        >
          {t('cam.gate.refusedPrefix', { code: refusal.code, message: refusal.message })}
        </div>
      )}
    </div>
  );
}
