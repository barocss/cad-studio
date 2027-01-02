import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatThreadCallout,
  listThreadCatalog,
  lookupThreadCatalog,
  type ThreadCatalogEntry,
} from '@barocss/cad-model/app';
import type { Ctx, Values } from '@barocss/cad-model/app';
import { dimNumber, type ModelNode } from '@barocss/cad-model/doc';
import {
  bendAllowance,
  bendDeduction,
  type SheetUnfoldMethod,
} from '@barocss/cad-sheet';
import { Button } from '@/components/ui/button';
import { SliderWithReadout } from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { NumericDraftInput } from './NumericDraftInput';
import {
  applyFaceThreadPreset,
  applySheetUnfoldMethod,
  RULE_K_FACTOR,
  RULE_PRESS_BRAKE_MM,
  SEG_ACTIVE,
  SEG_IDLE,
  setFaceThreadMode,
  THREAD_SERIES_GROUPS,
  type FaceThreadNode,
  type SheetRuleNode,
} from './tierAPatchHelpers';

export const SheetUnfoldControls = memo(function SheetUnfoldControls({
  node,
  parameters,
  disabled,
  onPatch,
  onSubmitPatch,
}: {
  readonly node: SheetRuleNode;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled: boolean;
  readonly onPatch: (next: ModelNode) => void;
  readonly onSubmitPatch?: (next: ModelNode, opener?: HTMLElement | null) => void;
}) {
  const t = useStudioT();
  const [method, setMethod] = useState<SheetUnfoldMethod>('k_factor');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const thickness = node.thickness !== undefined ? dimNumber(node.thickness, parameters) : 2;
  const bendRadius = dimNumber(node.bendRadius, parameters);
  const kCurrent = typeof node.kFactor === 'number' && Number.isFinite(node.kFactor) ? node.kFactor : 0.4;
  const ba90 = Math.round(bendAllowance(Math.PI / 2, bendRadius, thickness, kCurrent) * 1000) / 1000;
  const bd90 = Math.round(bendDeduction(Math.PI / 2, bendRadius, thickness, kCurrent) * 1000) / 1000;
  const activeValue = method === 'k_factor' ? kCurrent : method === 'deduction' ? bd90 : ba90;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="sheet-unfold-method">
      <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.sheet.unfoldMethod')}</span>
      <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.sheet.unfoldMethod')}>
        {(
          [
            ['k_factor', 'v0523.sheet.kFactor'],
            ['deduction', 'v0523.sheet.bendDeduction'],
            ['allowance', 'v0523.sheet.bendAllowance'],
          ] as const
        ).map(([m, key]) => (
          <Button
            key={m}
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={method === m}
            data-sheet-unfold-method={m}
            className={`h-6 rounded px-1 text-[11px] ${method === m ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => {
              setMethod(m);
              setErrorMsg(null);
            }}
          >
            {t(key)}
          </Button>
        ))}
      </div>

      <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span>
          {method === 'k_factor'
            ? t('v0523.sheet.kFactor')
            : method === 'deduction'
              ? `${t('v0523.sheet.bd90')} (mm)`
              : `${t('v0523.sheet.ba90')} (mm)`}
        </span>
        <NumericDraftInput
          key={`sheet-unfold-${method}`}
          commitOnChange
          commitTolerance={method === 'k_factor' ? 1e-6 : 0.005}
          disabled={disabled}
          ariaLabel={
            method === 'k_factor'
              ? t('v0523.sheet.kFactor')
              : method === 'deduction'
                ? t('v0523.sheet.bd90')
                : t('v0523.sheet.ba90')
          }
          dataAttr={{ 'data-sheet-unfold-value': method }}
          value={activeValue}
          rule={method === 'k_factor' ? RULE_K_FACTOR : RULE_PRESS_BRAKE_MM}
          className="h-7 w-24 px-2 text-right font-mono text-[12px]"
          onRevert={() => setErrorMsg(null)}
          onCommit={v => {
            const res = applySheetUnfoldMethod(node, { unfoldMethod: method, value: v }, parameters);
            if (!res.ok) {
              setErrorMsg(res.error || t('v0523.sheet.outOfRange'));
              return false;
            }
            setErrorMsg(null);
            onPatch(res.node);
            return true;
          }}
          onSubmit={(v, opener) => {
            if (!onSubmitPatch) return;
            const res = applySheetUnfoldMethod(node, { unfoldMethod: method, value: v }, parameters);
            if (!res.ok) {
              setErrorMsg(res.error || t('v0523.sheet.outOfRange'));
              return;
            }
            setErrorMsg(null);
            onSubmitPatch(res.node, opener);
          }}
        />
      </label>

      {method === 'k_factor' && (
        <div className="hud-slider-row" data-sheet-unfold-slider="kFactor">
          <SliderWithReadout
            ariaLabel={t('hud.sliderQuickAdjust', { label: t('v0523.sheet.kFactor') })}
            min={0}
            max={1}
            step={0.01}
            value={kCurrent}
            unit=""
            onValueChange={next => {
              if (disabled) return;
              const rounded = Math.round(next * 100) / 100;
              const res = applySheetUnfoldMethod(node, { unfoldMethod: 'k_factor', value: rounded }, parameters);
              if (!res.ok) {
                setErrorMsg(res.error || t('v0523.sheet.outOfRange'));
                return;
              }
              setErrorMsg(null);
              onPatch(res.node);
            }}
          />
        </div>
      )}

      <p className="font-mono text-[11px] text-muted-foreground" data-sheet-unfold-readout="true">
        {t('v0523.sheet.equivalent', {
          k: kCurrent.toFixed(3),
          ba: ba90.toFixed(2),
          bd: bd90.toFixed(2),
        })}
      </p>
      {errorMsg && <p role="alert" className="text-[11.5px] text-destructive">{errorMsg}</p>}
    </div>
  );
});

/**
 * Replaces the Unicode depth arrow (`↧`, U+21A7) with universally rendered localized depth text
 * so missing-glyph fonts never display tofu boxes (`M10×1.5 ▯ 50`, #1532).
 */
export function formatSafeThreadCallout(
  raw: string,
  t: (key: 'thread.depthLabel', vars?: Record<string, string | number>) => string,
): string {
  return raw
    .replace(/\s*[\u21a7\u2335]\s*([0-9]+(?:\.[0-9]+)?(?:\s*mm)?)/gi, (_m, d: string) => ` · ${t('thread.depthLabel', { depth: d.replace(/\s*mm$/i, '') })}`)
    .replace(/[\u21a7\u2335]/g, '↓');
}

export const FaceThreadControls = memo(function FaceThreadControls({
  node,
  parameters,
  disabled,
  onPatch,
}: {
  readonly node: FaceThreadNode;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled: boolean;
  readonly onPatch: (next: ModelNode) => void;
}) {
  const t = useStudioT();
  const mode = node.mode ?? 'modeled';
  const catalog = useMemo(() => listThreadCatalog(), []);
  const matched = node.designation ? lookupThreadCatalog(node.designation) : undefined;
  const callout = useMemo(() => {
    const d = node.diameter !== undefined ? dimNumber(node.diameter, parameters) : matched?.majorDiameterMM;
    const p = node.pitch !== undefined ? dimNumber(node.pitch, parameters) : matched?.pitchMM;
    if (d && p) {
      const matchesCatalog = Boolean(
        matched
        && Math.abs(d - matched.majorDiameterMM) < 1e-4
        && Math.abs(p - matched.pitchMM) < 1e-4,
      );
      const raw = formatThreadCallout({
        designation: matchesCatalog ? (node.designation ?? matched!.designation) : `M${Number(d.toFixed(3))}×${Number(p.toFixed(3))}`,
        hand: node.hand ?? 'right',
        series: matchesCatalog ? matched?.series : undefined,
        effectiveDepthMM: node.length !== undefined ? dimNumber(node.length, parameters) : undefined,
        fullLength: node.length === undefined,
      });
      return formatSafeThreadCallout(raw, t);
    }
    return formatSafeThreadCallout(node.designation ?? '', t);
  }, [node, parameters, matched, t]);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2" data-tier-a-control="face-thread">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.thread.mode')}</span>
        <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.thread.mode')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={mode === 'cosmetic'}
            data-thread-mode="cosmetic"
            className={`h-6 rounded px-2 text-[11.5px] ${mode === 'cosmetic' ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onPatch(setFaceThreadMode(node, 'cosmetic'))}
          >
            {t('v0523.thread.cosmetic')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-pressed={mode === 'modeled'}
            data-thread-mode="modeled"
            className={`h-6 rounded px-2 text-[11.5px] ${mode === 'modeled' ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onPatch(setFaceThreadMode(node, 'modeled'))}
          >
            {t('v0523.thread.modeled')}
          </Button>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {mode === 'cosmetic' ? t('v0523.thread.cosmeticHint') : t('v0523.thread.modeledHint')}
      </p>

      <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span className="shrink-0 whitespace-nowrap">{t('v0523.thread.preset')}</span>
        <Select
          disabled={disabled}
          value={matched?.designation || '__custom__'}
          onValueChange={v => {
            if (v !== '__custom__') onPatch(applyFaceThreadPreset(node, v));
          }}
        >
          <SelectTrigger
            aria-label={t('v0523.thread.preset')}
            data-thread-preset="face-thread"
            className="h-7 w-44 font-mono text-[12px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__custom__">{t('v0523.thread.custom')}</SelectItem>
            {THREAD_SERIES_GROUPS.map(([series, labelKey]) => {
              const items = catalog.filter(entry => entry.series === series);
              if (!items.length) return null;
              return (
                <SelectGroup key={series}>
                  <SelectLabel>{t(labelKey)}</SelectLabel>
                  {items.map(entry => (
                    <SelectItem key={entry.designation} value={entry.designation} className="font-mono text-[12px]">
                      {entry.designation}
                    </SelectItem>
                  ))}
                </SelectGroup>
              );
            })}
          </SelectContent>
        </Select>
      </label>

      {callout && (
        <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
          <span>{t('v0523.thread.callout')}</span>
          <span className="font-mono font-semibold text-foreground" data-thread-callout="true">{callout}</span>
        </div>
      )}
    </div>
  );
});

/**
 * Recommends the closest ISO metric thread catalog preset for a picked cylindrical face diameter (#1442):
 * - Internal bore (`isExternal === false`): smallest ISO metric preset with `majorDiameterMM > faceDiameterMm + 0.1`
 *   whose nominal tap-drill diameter (`majorDiameterMM - pitchMM`) is closest to `faceDiameterMm`.
 * - External shaft (`isExternal === true`): ISO metric preset whose `majorDiameterMM` is closest to `faceDiameterMm`.
 */
export function recommendIsoThreadPreset(
  faceDiameterMm: number,
  isExternal: boolean,
  catalog: readonly ThreadCatalogEntry[] = listThreadCatalog(),
): ThreadCatalogEntry | null {
  if (!Number.isFinite(faceDiameterMm) || faceDiameterMm <= 0) return null;
  const iso = catalog.filter(entry => entry.designation.startsWith('M'));
  if (!iso.length) return null;
  if (!isExternal) {
    // Physically valid internal ISO metric threads require major Ø > bore Ø (closest tap drill major - pitch ≈ bore Ø, #1442).
    const candidates = iso.filter(entry => entry.majorDiameterMM > faceDiameterMm + 0.1);
    if (!candidates.length) return iso[iso.length - 1] ?? null;
    return [...candidates].sort((a, b) => {
      const da = Math.abs((a.majorDiameterMM - a.pitchMM) - faceDiameterMm);
      const db = Math.abs((b.majorDiameterMM - b.pitchMM) - faceDiameterMm);
      if (Math.abs(da - db) > 1e-6) return da - db;
      return a.majorDiameterMM - b.majorDiameterMM;
    })[0] ?? null;
  }
  return [...iso].sort((a, b) => {
    const da = Math.abs(a.majorDiameterMM - faceDiameterMm);
    const db = Math.abs(b.majorDiameterMM - faceDiameterMm);
    if (Math.abs(da - db) > 1e-6) return da - db;
    return a.majorDiameterMM - b.majorDiameterMM;
  })[0] ?? null;
}

/**
 * Flags nominal/tap-drill mismatch when an internal hole thread spec does not fit the selected
 * cylindrical bore (e.g. M10x1.5 needs Ø8.5 mm tap drill, not Ø8.0 mm Counterbored hole; M6 inside Ø12 mm) (#1972).
 */
export function hasThreadHoleDiameterMismatch(
  faceDiameterMm: number,
  nominalDiameterMm: number,
  pitchMm: number,
  isExternal: boolean,
): boolean {
  if (isExternal || !Number.isFinite(faceDiameterMm) || !Number.isFinite(nominalDiameterMm) || faceDiameterMm <= 0 || nominalDiameterMm <= 0) {
    return false;
  }
  const tapDrill = Number.isFinite(pitchMm) && pitchMm > 0 ? nominalDiameterMm - pitchMm : nominalDiameterMm;
  const nearTapDrill = Math.abs(tapDrill - faceDiameterMm) <= 0.3 && nominalDiameterMm > faceDiameterMm + 0.1;
  return !nearTapDrill;
}

/** Detect cylindrical face diameter & internal/external orientation from the current command context (#1442). */
function detectPickedThreadFace(ctx: Ctx): { diameterMm: number; isExternal: boolean } | null {
  const pick = ctx.selection.faces[0];
  if (!pick) return null;
  const body = ctx.bodies[pick.body];
  const face = body?.mesh.faces[pick.face];
  if (!body || !face || face.kind !== 'curved' || !face.radius || !Number.isFinite(face.radius)) return null;
  const m = body.mesh;
  const P = m.positions;
  const N = m.normals;
  let cx = 0, cy = 0, cz = 0, count = 0;
  for (let v = 0; v < m.faceOfVertex.length; v++) {
    if (m.faceOfVertex[v] !== pick.face) continue;
    cx += P[3 * v]; cy += P[3 * v + 1]; cz += P[3 * v + 2]; count++;
  }
  if (count === 0) return null;
  cx /= count; cy /= count; cz /= count;
  let out = 0;
  for (let v = 0; v < m.faceOfVertex.length; v++) {
    if (m.faceOfVertex[v] !== pick.face) continue;
    out += (P[3 * v] - cx) * N[3 * v] + (P[3 * v + 1] - cy) * N[3 * v + 1] + (P[3 * v + 2] - cz) * N[3 * v + 2];
  }
  return { diameterMm: face.radius * 2, isExternal: out > 0 };
}

/**
 * Initial Thread creation controls in HUD exposing the same ISO standard presets (M1.6 ~ M30)
 * and Cosmetic / Modeled toggle as timeline re-edit (`#1442`).
 */
export const HudFaceThreadControls = memo(function HudFaceThreadControls({
  ctx,
  values,
  onChange,
  onPatchValues,
}: {
  readonly ctx: Ctx;
  readonly values: Values;
  readonly onChange: (key: string, value: string | number) => void;
  readonly onPatchValues?: (patch: Values) => void;
}) {
  const t = useStudioT();
  const catalog = useMemo(() => listThreadCatalog(), []);
  const mode = values.threadMode === 'cosmetic' ? 'cosmetic' : 'modeled';
  const currentDesignation = typeof values.threadDesignation === 'string' ? values.threadDesignation : '';
  const pickedFace = useMemo(() => detectPickedThreadFace(ctx), [ctx]);
  const recommended = useMemo(
    () => (pickedFace ? recommendIsoThreadPreset(pickedFace.diameterMm, pickedFace.isExternal, catalog) : null),
    [pickedFace, catalog],
  );
  const autoAppliedRef = useRef(false);
  const externalPresetMismatch = Boolean(
    pickedFace
    && pickedFace.isExternal
    && recommended
    && Math.abs(recommended.majorDiameterMM - pickedFace.diameterMm) > 0.35,
  );
  const internalPresetMismatch = Boolean(
    pickedFace
    && !pickedFace.isExternal
    && recommended
    && hasThreadHoleDiameterMismatch(pickedFace.diameterMm, recommended.majorDiameterMM, recommended.pitchMM, false),
  );

  useEffect(() => {
    if (autoAppliedRef.current || currentDesignation || !recommended) return;
    autoAppliedRef.current = true;
    // Never auto-select an ISO preset that immediately fails nominal diameter validation (#1774).
    if (externalPresetMismatch || internalPresetMismatch) return;
    const patch: Values = {
      d: recommended.majorDiameterMM,
      pitch: recommended.pitchMM,
      threadDesignation: recommended.designation,
    };
    if (onPatchValues) {
      onPatchValues(patch);
    } else {
      onChange('d', recommended.majorDiameterMM);
      onChange('pitch', recommended.pitchMM);
      onChange('threadDesignation', recommended.designation);
    }
  }, [currentDesignation, recommended, externalPresetMismatch, internalPresetMismatch, onPatchValues, onChange]);

  const matched = useMemo(() => {
    if (currentDesignation) return lookupThreadCatalog(currentDesignation);
    const d = Number(values.d);
    const p = Number(values.pitch);
    if (Number.isFinite(d) && Number.isFinite(p)) {
      return catalog.find(e => Math.abs(e.majorDiameterMM - d) < 1e-4 && Math.abs(e.pitchMM - p) < 1e-4);
    }
    return undefined;
  }, [currentDesignation, values.d, values.pitch, catalog]);

  const callout = useMemo(() => {
    const d = Number(values.d) || matched?.majorDiameterMM;
    const p = Number(values.pitch) || matched?.pitchMM;
    if (d && p) {
      const raw = formatThreadCallout({
        designation: matched?.designation ?? `M${Number(d.toFixed(3))}×${Number(p.toFixed(3))}`,
        hand: values.hand === 'left' ? 'left' : 'right',
        series: matched?.series,
        effectiveDepthMM: Number(values.len) > 0 ? Number(values.len) : undefined,
        fullLength: !(Number(values.len) > 0),
      });
      return formatSafeThreadCallout(raw, t);
    }
    return '';
  }, [values.d, values.pitch, values.hand, values.len, matched, t]);

  const applyPreset = (designation: string) => {
    if (!designation) {
      onChange('threadDesignation', '');
      return;
    }
    const entry = lookupThreadCatalog(designation);
    if (!entry) return;
    const patch: Values = {
      d: entry.majorDiameterMM,
      pitch: entry.pitchMM,
      threadDesignation: entry.designation,
    };
    if (onPatchValues) onPatchValues(patch);
    else {
      onChange('d', entry.majorDiameterMM);
      onChange('pitch', entry.pitchMM);
      onChange('threadDesignation', entry.designation);
    }
  };

  return (
    <div className="mb-1 flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2" data-hud-face-thread-controls="true">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-muted-foreground">{t('v0523.thread.mode')}</span>
        <div className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5" role="group" aria-label={t('v0523.thread.mode')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={mode === 'cosmetic'}
            data-thread-mode="cosmetic"
            className={`h-6 rounded px-2 text-[11.5px] ${mode === 'cosmetic' ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onChange('threadMode', 'cosmetic')}
          >
            {t('v0523.thread.cosmetic')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={mode === 'modeled'}
            data-thread-mode="modeled"
            className={`h-6 rounded px-2 text-[11.5px] ${mode === 'modeled' ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => onChange('threadMode', 'modeled')}
          >
            {t('v0523.thread.modeled')}
          </Button>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {mode === 'cosmetic' ? t('v0523.thread.cosmeticHint') : t('v0523.thread.modeledHint')}
      </p>

      <label className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span className="shrink-0 whitespace-nowrap">{t('v0523.thread.preset')}</span>
        <Select
          value={matched?.designation || '__custom__'}
          onValueChange={v => applyPreset(v === '__custom__' ? '' : v)}
        >
          <SelectTrigger
            aria-label={t('v0523.thread.preset')}
            data-thread-preset="face-thread"
            className="h-7 w-44 font-mono text-[12px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__custom__">{t('v0523.thread.custom')}</SelectItem>
            {THREAD_SERIES_GROUPS.map(([series, labelKey]) => {
              const items = catalog.filter(entry => entry.series === series);
              if (!items.length) return null;
              return (
                <SelectGroup key={series}>
                  <SelectLabel>{t(labelKey)}</SelectLabel>
                  {items.map(entry => (
                    <SelectItem key={entry.designation} value={entry.designation} className="font-mono text-[12px]">
                      {entry.designation}
                    </SelectItem>
                  ))}
                </SelectGroup>
              );
            })}
          </SelectContent>
        </Select>
      </label>

      {externalPresetMismatch && !currentDesignation && pickedFace && recommended && (
        <div
          role="status"
          data-thread-external-mismatch-hint="true"
          className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
        >
          {t('thread.externalMismatchHint', {
            actual: String(Math.round(pickedFace.diameterMm * 100) / 100),
            preset: recommended.designation,
            nominal: String(recommended.majorDiameterMM),
          })}
        </div>
      )}

      {internalPresetMismatch && pickedFace && recommended && (() => {
        const lowerAlt = catalog
          .filter(entry => entry.designation.startsWith('M') && (entry.majorDiameterMM - entry.pitchMM) <= pickedFace.diameterMm + 0.05)
          .sort((a, b) => Math.abs((a.majorDiameterMM - a.pitchMM) - pickedFace.diameterMm) - Math.abs((b.majorDiameterMM - b.pitchMM) - pickedFace.diameterMm))[0];
        const altEntry = lowerAlt ?? recommended;
        return (
          <div
            role="alert"
            data-thread-internal-mismatch-hint="true"
            className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
          >
            {t('thread.internalMismatchHint', {
              bore: String(Math.round(pickedFace.diameterMm * 100) / 100),
              preset: recommended.designation,
              tapDrill: String(Math.round((recommended.majorDiameterMM - recommended.pitchMM) * 100) / 100),
              altPreset: altEntry.designation,
              altTapDrill: String(Math.round((altEntry.majorDiameterMM - altEntry.pitchMM) * 100) / 100),
            })}
          </div>
        );
      })()}

      {callout && (
        <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
          <span>{t('v0523.thread.callout')}</span>
          <span className="font-mono font-semibold text-foreground" data-thread-callout="true">{callout}</span>
        </div>
      )}
      {pickedFace && hasThreadHoleDiameterMismatch(
        pickedFace.diameterMm,
        Number(values.d) || matched?.majorDiameterMM || 0,
        Number(values.pitch) || matched?.pitchMM || 0,
        pickedFace.isExternal,
      ) && (
        <div
          role="alert"
          data-thread-diameter-mismatch="true"
          className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] leading-snug text-foreground"
        >
          {t('hud.thread.diameterMismatchWarn', {
            designation: matched?.designation ?? `M${Number(Number(values.d).toFixed(2))}`,
            nominal: String(Number((Number(values.d) || matched?.majorDiameterMM || 0).toFixed(2))),
            tapDrill: String(Number(((Number(values.d) || matched?.majorDiameterMM || 0) - (Number(values.pitch) || matched?.pitchMM || 0)).toFixed(2))),
            bore: String(Number(pickedFace.diameterMm.toFixed(2))),
          })}
        </div>
      )}
    </div>
  );
});
