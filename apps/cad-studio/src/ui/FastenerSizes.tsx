// The shop rows (O7e, O7c, O14): the person's own fastener sizes, casting rules and mounts — none is built in — from their
// file or the shipped sample (examples to check against the standard, the supplier, the foundry and the
// part's datasheet), each load the person's act in the studio (app/sizesFile). The agent cannot press it. Fasteners and
// tapped holes need a size's row; a cast part's rules need its process's; a mount needs its row. O16: on shadcn's
// components, drawn again only when its props change.
import { memo, useEffect, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { loadShopFile, sampleFile, type ShopKind } from '../app/sizesFile';
import { getPartsFieldLabels } from '../features/parts/partsAndFramesI18n';
import { formatPartsError } from '../features/parts/partsErrorSanitizer';
import { loadStudioLocale, subscribeStudioLocale, t, type StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import sizes from '@barocss/cad-model/samples/rows/fastener-sizes.json';
import casting from '@barocss/cad-model/samples/rows/casting-rules.json';
import mounts from '@barocss/cad-model/samples/rows/mounts.json';
import { Button } from '@/components/ui/button';

type ShopEntry = {
  kind: ShopKind;
  ariaLabel: string;
  labelKey: 'parts.rows.shop.fastenerSizes' | 'parts.rows.shop.castingRules' | 'parts.rows.shop.mounts';
  noneKey: 'parts.rows.shop.fastenerSizesNone' | 'parts.rows.shop.castingRulesNone' | 'parts.rows.shop.mountsNone';
  sample: unknown;
  loaded(doc: StudioDoc): string;
  what: string;
};

const KINDS: ShopEntry[] = [
  { kind: 'fastener-sizes', ariaLabel: 'Fastener sizes', labelKey: 'parts.rows.shop.fastenerSizes', noneKey: 'parts.rows.shop.fastenerSizesNone', sample: sizes, loaded: d => (d.fastenerSizes?.rows ?? []).map(r => r.id).join(', '), what: 'fastener sizes' },
  { kind: 'casting-rules', ariaLabel: 'Casting rules', labelKey: 'parts.rows.shop.castingRules', noneKey: 'parts.rows.shop.castingRulesNone', sample: casting, loaded: d => [...new Set((d.castingRules?.rows ?? []).map(r => r.process))].map(p => `${p} (${d.castingRules!.rows.filter(r => r.process === p).length})`).join(', '), what: 'casting rules' },
  { kind: 'mounts', ariaLabel: 'Mounts', labelKey: 'parts.rows.shop.mounts', noneKey: 'parts.rows.shop.mountsNone', sample: mounts, loaded: d => (d.mounts?.rows ?? []).map(r => r.id).join(', '), what: 'mounts' },
];

type Props = { doc: StudioDoc; onCommit(next: StudioDoc): void; onError(title: string, message: string): void; locale?: StudioLocale };
function ShopRows({ doc, onCommit, onError, locale: localeProp }: Props) {
  const ctxLocale = useStudioLocale();
  const [savedLocale, setSavedLocale] = useState<StudioLocale>(() => loadStudioLocale());
  useEffect(() => subscribeStudioLocale(setSavedLocale), []);
  const locale = localeProp ?? (ctxLocale !== 'en' ? ctxLocale : savedLocale);
  const partLabels = getPartsFieldLabels(locale);

  const load = (kind: ShopKind, what: string, name: string, text: string) => {
    const r = loadShopFile(doc, kind, name, text);
    if ('error' in r) {
      onError(t(locale, 'parts.rows.shop.refusedTitle', { what }), formatPartsError(r.error, locale).message);
    } else {
      onCommit(r.doc);
    }
  };
  const addFile = async (kind: ShopKind, what: string, file: File) => {
    try { load(kind, what, file.name, await file.text()); }
    catch (cause) { onError(t(locale, 'parts.rows.shop.readErrorTitle', { what }), formatPartsError(cause instanceof Error ? cause.message : String(cause), locale).message); }
  };
  return <section aria-label="Shop rows">
    <div className="card-title" style={{ marginTop: 8 }}>{t(locale, 'parts.header.shopRows')}</div>
    {KINDS.map(k => {
      const displayLabel = k.kind === 'fastener-sizes' ? partLabels.fastenerTerm : t(locale, k.labelKey);
      const noneText = t(locale, k.noneKey);
      const loadLabel = k.kind === 'fastener-sizes'
        ? partLabels.loadSampleFasteners
        : t(locale, 'parts.rows.shop.loadSampleLabel', { what: k.what });
      return <div key={k.kind} className="mb-1.5">
        <div className="flex items-baseline gap-2 py-0.5" aria-label={`${k.ariaLabel} loaded`}><span className="shrink-0">{displayLabel}</span><b className="min-w-0 flex-1 truncate text-right" title={k.loaded(doc) || noneText}>{k.loaded(doc) || noneText}</b></div>
        <div className="flex flex-col items-start gap-0.5">
          <Button variant="ghost" aria-label={`Load sample ${k.what}`} title={t(locale, 'parts.rows.shop.loadSampleTitle')} onClick={() => load(k.kind, k.what, sampleFile(k.kind), JSON.stringify(k.sample))}>{loadLabel}</Button>
          <Button variant="ghost" asChild><label className="file-button">{t(locale, 'parts.rows.shop.addFileLabel', { what: k.what })}<input type="file" accept="application/json,.json" aria-label={`${k.ariaLabel} file`} hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(k.kind, k.what, f); ev.currentTarget.value = ''; }} /></label></Button>
        </div>
      </div>;
    })}
  </section>;
}
/** Drawn again only when its props change (memo: the panel's own render, O16). A load builds on the document as it is, so it
 *  is never skipped for a document whose other fields changed. */
export const FastenerSizes = memo(ShopRows);
