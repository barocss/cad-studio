import { memo, useEffect, useState } from 'react';
import {
  clearBodyCollisionOverride,
  clearBodyPhysicalOverride,
  clearInstanceCollisionOverride,
  clearInstancePhysicalOverride,
  setBodyCollisionOverride,
  setBodyPhysicalOverride,
  setInstanceCollisionOverride,
  setInstancePhysicalOverride,
} from '@barocss/cad-model/assembly';
import {
  validateCollisionOverride,
  validatePhysicalOverride,
  type CollisionOverride,
  type CollisionProxyMode,
  type PhysicalOverride,
  type PhysicalProvenance,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { NumericDraftInput, type NumericDraftRule } from './NumericDraftInput';

export type CotsTarget =
  | { readonly kind: 'body'; readonly bodyKey: string }
  | { readonly kind: 'instance'; readonly instanceId: string };

const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

const RULE_MASS_KG: NumericDraftRule = Object.freeze({ exclusiveMin: 0, step: 0.05 });
const RULE_COM_MM: NumericDraftRule = Object.freeze({ step: 1 });
const RULE_MARGIN_MM: NumericDraftRule = Object.freeze({ min: 0, step: 0.5 });

const PROXY_MODE_OPTIONS: ReadonlyArray<readonly [Exclude<CollisionProxyMode, 'custom_body'>, StudioI18nKey]> = Object.freeze([
  ['convex_hull', 'v0523.cots.proxyConvexHull'],
  ['box', 'v0523.cots.proxyBox'],
  ['cylinder', 'v0523.cots.proxyCylinder'],
  ['sphere', 'v0523.cots.proxySphere'],
  ['exact_mesh', 'v0523.cots.proxyExactMesh'],
]);

/** Provenance label key for Body/Instance mass badges (#3877). */
export function provenanceLabelKey(provenance: PhysicalProvenance | undefined): StudioI18nKey {
  if (provenance === 'vendor_datasheet') return 'v0523.cots.provVendor';
  if (provenance === 'measured') return 'v0523.cots.provMeasured';
  return 'v0523.cots.provCalculated';
}

export function applyCotsPhysicalOverride(
  doc: StudioDoc,
  target: CotsTarget,
  override: PhysicalOverride,
): { readonly ok: true; readonly doc: StudioDoc } | { readonly ok: false; readonly error: string } {
  const issues = validatePhysicalOverride(override);
  if (issues.length > 0) {
    return { ok: false, error: issues[0].message };
  }
  const next = target.kind === 'body'
    ? setBodyPhysicalOverride(doc, target.bodyKey, override)
    : setInstancePhysicalOverride(doc, target.instanceId, override);
  return { ok: true, doc: next };
}

export function resetCotsPhysicalOverride(doc: StudioDoc, target: CotsTarget): StudioDoc {
  return target.kind === 'body'
    ? clearBodyPhysicalOverride(doc, target.bodyKey)
    : clearInstancePhysicalOverride(doc, target.instanceId);
}

export function applyCotsCollisionOverride(
  doc: StudioDoc,
  target: CotsTarget,
  override: CollisionOverride,
): { readonly ok: true; readonly doc: StudioDoc } | { readonly ok: false; readonly error: string } {
  const issues = validateCollisionOverride(override);
  if (issues.length > 0) {
    return { ok: false, error: issues[0].message };
  }
  const next = target.kind === 'body'
    ? setBodyCollisionOverride(doc, target.bodyKey, override)
    : setInstanceCollisionOverride(doc, target.instanceId, override);
  return { ok: true, doc: next };
}

export function resetCotsCollisionOverride(doc: StudioDoc, target: CotsTarget): StudioDoc {
  return target.kind === 'body'
    ? clearBodyCollisionOverride(doc, target.bodyKey)
    : clearInstanceCollisionOverride(doc, target.instanceId);
}

function currentOverridesOf(doc: StudioDoc, target: CotsTarget): {
  physical: PhysicalOverride | undefined;
  collision: CollisionOverride | undefined;
} {
  if (target.kind === 'body') {
    const look = doc.bodies?.[target.bodyKey];
    return { physical: look?.physicalOverride, collision: look?.collisionOverride };
  }
  const inst = doc.instances?.find(item => item.id === target.instanceId);
  return { physical: inst?.physicalOverride, collision: inst?.collisionOverride };
}

/**
 * COTS Physical Override (Mass / Local CoM / Provenance) & Visual-Separated Collision Proxy
 * controls (#3877). Commits through Studio's standard document commit so every change is 1-step Undo/Redo.
 */
export const CotsPhysicalOverrideControls = memo(function CotsPhysicalOverrideControls({
  doc,
  target,
  calculatedMassKg,
  calculatedComMm,
  disabled = false,
  defaultExpanded = false,
  onCommitDoc,
}: {
  readonly doc: StudioDoc;
  readonly target: CotsTarget;
  readonly calculatedMassKg?: number;
  readonly calculatedComMm?: readonly [number, number, number];
  readonly disabled?: boolean;
  readonly defaultExpanded?: boolean;
  readonly onCommitDoc: (next: StudioDoc) => void;
}) {
  const t = useStudioT();
  const { physical, collision } = currentOverridesOf(doc, target);
  const [expanded, setExpanded] = useState(defaultExpanded || Boolean(physical) || Boolean(collision));
  const [sourceDraft, setSourceDraft] = useState(physical?.sourceNote ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSourceDraft(physical?.sourceNote ?? '');
    setErrorMsg(null);
  }, [physical?.sourceNote, target.kind === 'body' ? target.bodyKey : target.instanceId]);

  const effectiveMassKg = physical?.massKg ?? (calculatedMassKg && calculatedMassKg > 0 ? Math.round(calculatedMassKg * 10000) / 10000 : 0.1);
  const effectiveCom: readonly [number, number, number] = physical?.centerOfMassLocal ?? calculatedComMm ?? [0, 0, 0];
  const provenance: PhysicalProvenance = physical?.provenance ?? 'calculated';
  const collisionEnabled = collision?.enabled ?? true;
  const proxyMode: CollisionProxyMode = collision?.mode ?? 'convex_hull';
  const marginMm = collision?.marginMm ?? 0;

  const commitPhysical = (patch: Partial<PhysicalOverride>) => {
    const nextOverride: PhysicalOverride = {
      massKg: patch.massKg ?? effectiveMassKg,
      provenance: patch.provenance ?? (physical?.provenance && physical.provenance !== 'calculated' ? physical.provenance : 'vendor_datasheet'),
      centerOfMassLocal: patch.centerOfMassLocal ?? physical?.centerOfMassLocal,
      ...(physical?.inertiaTensorLocal ? { inertiaTensorLocal: physical.inertiaTensorLocal } : {}),
      ...((patch.sourceNote ?? sourceDraft).trim() ? { sourceNote: (patch.sourceNote ?? sourceDraft).trim() } : {}),
      ...(physical?.documentRef ? { documentRef: physical.documentRef } : {}),
    };
    const res = applyCotsPhysicalOverride(doc, target, nextOverride);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setErrorMsg(null);
    onCommitDoc(res.doc);
  };

  const commitCollision = (patch: Partial<CollisionOverride>) => {
    const nextOverride: CollisionOverride = {
      enabled: patch.enabled ?? collisionEnabled,
      mode: patch.mode ?? proxyMode,
      ...(patch.marginMm !== undefined ? (patch.marginMm > 0 ? { marginMm: patch.marginMm } : {}) : (marginMm > 0 ? { marginMm } : {})),
      ...(collision?.customBodyKey && (patch.mode ?? proxyMode) === 'custom_body' ? { customBodyKey: collision.customBodyKey } : {}),
      ...(collision?.note ? { note: collision.note } : {}),
    };
    const res = applyCotsCollisionOverride(doc, target, nextOverride);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setErrorMsg(null);
    onCommitDoc(res.doc);
  };

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-cots-controls={target.kind}>
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={expanded}
          data-cots-toggle="true"
          className="h-6 justify-start px-1 text-[12px] font-semibold text-foreground hover:bg-secondary/60"
          onClick={() => setExpanded(prev => !prev)}
        >
          <span>{expanded ? '▾' : '▸'} {t('v0523.cots.title')}</span>
        </Button>
        <span
          data-physical-provenance={provenance}
          className={
            physical
              ? 'rounded border border-primary/60 bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--studio-accent-text)]'
              : 'rounded border border-border/70 bg-secondary/40 px-1.5 py-0.5 text-[11px] text-muted-foreground'
          }
        >
          {t(provenanceLabelKey(provenance))}
        </span>
      </div>

      {expanded && (
        <div className="flex flex-col gap-2 pt-1">
          {/* 1. Physical Property Override */}
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-background/60 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.cots.physicalTitle')}</span>
              {physical && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  data-cots-reset-physical="true"
                  className="h-6 px-1.5 text-[11.5px] text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setErrorMsg(null);
                    onCommitDoc(resetCotsPhysicalOverride(doc, target));
                  }}
                >
                  {t('v0523.cots.resetCalculated')}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.cots.provenance')}>
              {(
                [
                  ['measured', 'v0523.cots.provMeasured'],
                  ['vendor_datasheet', 'v0523.cots.provVendor'],
                ] as const
              ).map(([prov, key]) => (
                <Button
                  key={prov}
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  aria-pressed={provenance === prov}
                  data-cots-provenance={prov}
                  className={`h-6 rounded px-1.5 text-[11.5px] ${provenance === prov ? SEG_ACTIVE : SEG_IDLE}`}
                  onClick={() => commitPhysical({ provenance: prov })}
                >
                  {t(key)}
                </Button>
              ))}
            </div>

            <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
              <span>{t('v0523.cots.massKg')} (kg)</span>
              <NumericDraftInput
                key={`cots-mass-${target.kind === 'body' ? target.bodyKey : target.instanceId}`}
                disabled={disabled}
                ariaLabel={t('v0523.cots.massKg')}
                dataAttr={{ 'data-cots-mass-kg': 'true' }}
                value={effectiveMassKg}
                rule={RULE_MASS_KG}
                className="h-7 w-24 px-2 text-right font-mono text-[12px]"
                onCommit={v => commitPhysical({ massKg: v })}
              />
            </label>

            <div className="flex flex-col gap-0.5">
              <span className="text-[11.5px] text-muted-foreground">{t('v0523.cots.comLocal')}</span>
              <div className="grid grid-cols-3 gap-1">
                {(['X', 'Y', 'Z'] as const).map((axis, axisIdx) => (
                  <NumericDraftInput
                    key={`cots-com-${axis}`}
                    disabled={disabled}
                    ariaLabel={`${t('v0523.cots.comLocal')} ${axis}`}
                    dataAttr={{ [`data-cots-com-${axis.toLowerCase()}`]: 'true' }}
                    value={Math.round(effectiveCom[axisIdx] * 1000) / 1000}
                    rule={RULE_COM_MM}
                    className="h-7 px-1.5 text-right font-mono text-[12px]"
                    onCommit={v => {
                      const nextCom: [number, number, number] = [effectiveCom[0], effectiveCom[1], effectiveCom[2]];
                      nextCom[axisIdx] = v;
                      commitPhysical({ centerOfMassLocal: nextCom });
                    }}
                  />
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
              <span>{t('v0523.cots.sourceNote')}</span>
              <Input
                type="text"
                disabled={disabled}
                aria-label={t('v0523.cots.sourceNote')}
                data-cots-source-note="true"
                placeholder={t('v0523.cots.sourcePlaceholder')}
                value={sourceDraft}
                className="h-7 px-2 text-[12px]"
                onChange={e => setSourceDraft(e.target.value)}
                onBlur={() => {
                  if (sourceDraft.trim() !== (physical?.sourceNote ?? '')) {
                    commitPhysical({ sourceNote: sourceDraft });
                  }
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    commitPhysical({ sourceNote: sourceDraft });
                  }
                }}
              />
            </label>
          </div>

          {/* 2. Visual-Separated Collision Proxy */}
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-background/60 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.cots.collisionTitle')}</span>
              {collision && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  data-cots-reset-collision="true"
                  className="h-6 px-1.5 text-[11.5px] text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setErrorMsg(null);
                    onCommitDoc(resetCotsCollisionOverride(doc, target));
                  }}
                >
                  {t('v0523.cots.resetCollision')}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.cots.collisionStatus')}>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-pressed={collisionEnabled}
                data-collision-enabled="true"
                className={`h-6 rounded px-2 text-[11.5px] ${collisionEnabled ? SEG_ACTIVE : SEG_IDLE}`}
                onClick={() => commitCollision({ enabled: true })}
              >
                {t('v0523.cots.collisionEnabled')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-pressed={!collisionEnabled}
                data-collision-enabled="false"
                className={`h-6 rounded px-2 text-[11.5px] ${!collisionEnabled ? SEG_ACTIVE : SEG_IDLE}`}
                onClick={() => commitCollision({ enabled: false })}
              >
                {t('v0523.cots.collisionExcluded')}
              </Button>
            </div>

            {collisionEnabled && (
              <>
                <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                  <span>{t('v0523.cots.proxyMode')}</span>
                  <Select
                    disabled={disabled}
                    value={proxyMode === 'custom_body' ? 'convex_hull' : proxyMode}
                    onValueChange={v => commitCollision({ mode: v as CollisionProxyMode })}
                  >
                    <SelectTrigger
                      aria-label={t('v0523.cots.proxyMode')}
                      data-collision-proxy-mode="true"
                      className="h-7 w-32 text-[12px]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROXY_MODE_OPTIONS.map(([modeVal, key]) => (
                        <SelectItem key={modeVal} value={modeVal}>{t(key)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>

                <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                  <span>{t('v0523.cots.marginMm')} (mm)</span>
                  <NumericDraftInput
                    key={`cots-margin-${target.kind === 'body' ? target.bodyKey : target.instanceId}`}
                    disabled={disabled}
                    ariaLabel={t('v0523.cots.marginMm')}
                    dataAttr={{ 'data-cots-margin-mm': 'true' }}
                    value={marginMm}
                    rule={RULE_MARGIN_MM}
                    className="h-7 w-24 px-2 text-right font-mono text-[12px]"
                    onCommit={v => commitCollision({ marginMm: v })}
                  />
                </label>
              </>
            )}
          </div>

          {errorMsg && (
            <p role="alert" className="text-[11.5px] text-destructive">{errorMsg}</p>
          )}
        </div>
      )}
    </div>
  );
});
