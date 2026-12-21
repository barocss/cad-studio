import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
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
}

export function StudioGcodeGateBar({
  inputSignature,
  filename,
  previewArtifact,
  buildReleaseArtifact,
  buildBypassArtifact,
  downloadActionAttr = 'download-cam-gcode',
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

  useEffect(() => {
    setRefusal(null);
  }, [inputSignature]);

  const activeVerified = verifiedState?.sig === inputSignature ? verifiedState.artifact : null;
  const activeBypass = bypassState?.sig === inputSignature ? bypassState.artifact : null;
  const effectiveArtifact = activeVerified ?? activeBypass ?? previewArtifact;

  const statusKind: 'verified' | 'override' | 'preview' = activeVerified
    ? 'verified'
    : activeBypass
      ? 'override'
      : 'preview';

  const checks = effectiveArtifact?.verification;

  const handleVerify = () => {
    setRefusal(null);
    try {
      const verified = buildReleaseArtifact();
      setVerifiedState({ sig: inputSignature, artifact: verified });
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
    try {
      downloadStudioGatedGCode(previewArtifact, filename, locale);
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
    try {
      const artifact = activeVerified ?? buildReleaseArtifact();
      setVerifiedState({ sig: inputSignature, artifact });
      downloadStudioGatedGCode(artifact, filename, locale);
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
    try {
      const bypassed = buildBypassArtifact({
        reason: overrideReason,
        actor: overrideActor,
      });
      setBypassState({ sig: inputSignature, artifact: bypassed });
      downloadStudioGatedGCode(bypassed, filename, locale);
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
      className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/50 p-2"
      data-studio-gcode-gate="true"
      data-studio-gcode-policy-state={statusKind}
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Badge
          variant={statusKind === 'verified' ? 'secondary' : 'outline'}
          className={
            statusKind === 'verified'
              ? 'border-emerald-500/50 bg-emerald-500/15 font-mono text-[10px] text-emerald-300'
              : 'border-amber-500/50 bg-amber-500/15 font-mono text-[10px] text-amber-300'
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
          disabled={!previewArtifact}
          onClick={handleVerify}
          data-gcode-gate-verify="true"
        >
          {t('cam.gate.verifyBtn')}
        </Button>
      </div>

      {checks && (
        <div className="grid grid-cols-3 gap-1 text-[10.5px]" data-gcode-gate-checks="true">
          <span
            className={checks.zmap.passed ? 'text-emerald-400' : 'text-muted-foreground'}
            data-gcode-check-zmap={checks.zmap.passed ? 'pass' : checks.zmap.executed ? 'fail' : 'pending'}
          >
            {checks.zmap.passed ? '✓' : '○'} {t('cam.gate.check.zmap')}
          </span>
          <span
            className={checks.clearance.passed ? 'text-emerald-400' : 'text-muted-foreground'}
            data-gcode-check-clearance={checks.clearance.passed ? 'pass' : checks.clearance.executed ? 'fail' : 'pending'}
          >
            {checks.clearance.passed ? '✓' : '○'} {t('cam.gate.check.clearance')}
          </span>
          <span
            className={checks.replay.passed ? 'text-emerald-400' : 'text-muted-foreground'}
            data-gcode-check-replay={checks.replay.passed ? 'pass' : checks.replay.executed ? 'fail' : 'pending'}
          >
            {checks.replay.passed ? '✓' : '○'} {t('cam.gate.check.replay')}
          </span>
        </div>
      )}

      {effectiveArtifact && (
        <div className="flex flex-col gap-0.5 font-mono text-[10px] text-muted-foreground" data-gcode-gate-hashes="true">
          <span className="truncate" title={effectiveArtifact.evidenceSha256}>
            {t('cam.gate.evidenceHashLabel')}: {effectiveArtifact.evidenceSha256.slice(0, 16)}…
          </span>
          <span className="truncate" title={effectiveArtifact.gcodeSha256}>
            {t('cam.gate.gcodeHashLabel')}: {effectiveArtifact.gcodeSha256.slice(0, 16)}…
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-1">
        {statusKind === 'verified' ? (
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={!effectiveArtifact}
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
            disabled={!previewArtifact}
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
                  disabled={!previewArtifact}
                  onClick={handleBypassExport}
                  data-gcode-override-submit="true"
                >
                  {t('cam.gate.exportOverrideBtn')}
                </Button>
              </div>
            </div>
          )}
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
