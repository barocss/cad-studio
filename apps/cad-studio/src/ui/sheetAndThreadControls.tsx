import { memo, useMemo, useState } from 'react';
import {
  formatThreadCallout,
  listThreadCatalog,
  lookupThreadCatalog,
} from '@barocss/cad-model/app';
import { dimNumber, type ModelNode } from '@barocss/cad-model/doc';
import {
  bendAllowance,
  bendDeduction,
  type SheetUnfoldMethod,
} from '@barocss/cad-sheet';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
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
}: {
  readonly node: SheetRuleNode;
  readonly parameters: Readonly<Record<string, number>>;
  readonly disabled: boolean;
  readonly onPatch: (next: ModelNode) => void;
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
        />
      </label>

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
      return formatThreadCallout({
        designation: node.designation ?? matched?.designation ?? `M${d}x${p}`,
        hand: node.hand ?? 'right',
        series: matched?.series,
        effectiveDepthMM: node.length !== undefined ? dimNumber(node.length, parameters) : undefined,
        fullLength: node.length === undefined,
      });
    }
    return node.designation ?? '';
  }, [node, parameters, matched]);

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
        <span>{t('v0523.thread.preset')}</span>
        <NativeSelect
          aria-label={t('v0523.thread.preset')}
          data-thread-preset="face-thread"
          disabled={disabled}
          value={matched?.designation ?? ''}
          className="h-7 w-36 font-mono text-[12px]"
          onChange={e => {
            if (e.target.value) onPatch(applyFaceThreadPreset(node, e.target.value));
          }}
        >
          <option value="">{t('v0523.thread.custom')}</option>
          {THREAD_SERIES_GROUPS.map(([series, labelKey]) => {
            const items = catalog.filter(entry => entry.series === series);
            if (!items.length) return null;
            return (
              <optgroup key={series} label={t(labelKey)}>
                {items.map(entry => (
                  <option key={entry.designation} value={entry.designation}>
                    {entry.designation}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </NativeSelect>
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
