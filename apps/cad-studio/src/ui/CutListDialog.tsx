// A part's cut list (FR4a, D127): a row a group of identical members — quantity, section, material, axis length, long
// point, each end's cut, mass — the totals, and its CSV. The densities are the materials library's estimates. FRb
// (O116): with the shop's stock lengths loaded, the pieces nested into them — the bars, the waste, the kerf and its CSV.
// O16: its table and actions on shadcn's Table and Button; the dialog's box is the studio's (G12f's shell).
import { useMemo, useRef, useState } from 'react';
import { cutListCsv, type CutEnd } from '@barocss/cad-frames';
import { partCutList, type PartCutList } from '@barocss/cad-model/app/cutList';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import type { BodyResult } from '@barocss/cad-model/engine';
import { nestCutList, nestingCsv, type NestResult } from '@barocss/cad-model/frames/nesting';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { overlayT } from '../i18n/overlayMenusI18n';
import { translateNodeChoiceLabel } from '../i18n/fieldsRibbonI18n';
import { downloadBytes } from './files';
import { Icon } from './atoms';
import { useOverlayDismiss } from './overlayDismiss';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

const f3 = (v: number) => String(Math.round(v * 1000) / 1000);

/** Localizes raw structural profile identifiers (e.g. `rect-tube 40 × 40 × 3, ro 6, ri 3 (concentric)` -> `사각 강관 40 × 40 × 3, 외측 R6, 내측 R3 (동심)`, #1684, #2039). */
export function formatCutListSectionLabel(rawSection: string, locale: StudioLocale = 'en'): string {
  return rawSection
    .replace(/^rect-tube\b/i, overlayT(locale, 'cutList.section.rectTube'))
    .replace(/^round-tube\b/i, overlayT(locale, 'cutList.section.roundTube'))
    .replace(/^angle\b/i, overlayT(locale, 'cutList.section.angle'))
    .replace(/^channel\b/i, overlayT(locale, 'cutList.section.channel'))
    .replace(/^i-beam\b/i, overlayT(locale, 'cutList.section.iBeam'))
    .replace(/^tslot\b/i, overlayT(locale, 'cutList.section.tslot'))
    .replace(/\bro\s+([0-9.]+),\s*ri\s+([0-9.]+)/gi, (_m, ro: string, ri: string) =>
      studioT(locale, 'cutList.section.radii', { ro, ri }),
    )
    .replace(/\(concentric\)/gi, studioT(locale, 'cutList.section.concentric'));
}

/** An end's cut in words: square, a mitre and bevel, or what finishes it where it is no plane. */
export function cutText(e: CutEnd, locale: StudioLocale = 'en'): string {
  const squareLabel = overlayT(locale, 'cutList.cut.square');
  const mitreLabel = e.kind === 'mitre'
    ? overlayT(locale, 'cutList.cut.mitre')
    : e.kind === 'butt'
      ? overlayT(locale, 'cutList.cut.butt')
      : e.kind === 'cope'
        ? overlayT(locale, 'cutList.cut.cope')
        : e.kind === 'trim'
          ? overlayT(locale, 'cutList.cut.trim')
          : e.kind;
  const bevelLabel = overlayT(locale, 'cutList.cut.bevel');
  const gapLabel = overlayT(locale, 'cutList.cut.gap');
  const cut = e.kind === 'square' || e.kind === 'through'
    ? squareLabel
    : e.mitre === null
      ? mitreLabel
      : `${mitreLabel} ${f3(e.mitre)}°${e.bevel ? `, ${bevelLabel} ${f3(e.bevel)}°` : ''}`;
  const gap = e.gap ? ` · ${gapLabel} ${f3(e.gap) === '0' ? String(e.gap) : f3(e.gap)} mm` : '';
  const notch = e.notch
    ? e.notch.kind === 'holesaw'
      ? ` · ${studioT(locale, 'cutList.notch.holesaw', { dia: f3(e.notch.diameter), offset: f3(e.notch.offset) })}`
      : ` · ${studioT(locale, 'cutList.notch.v', { depth: f3(e.notch.depth), angle: f3(e.notch.angle) })}`
    : '';
  return cut + gap + notch;
}

export interface CutListAccessoryPlate {
  readonly kind: 'end-cap' | 'gusset' | 'base-plate';
  readonly spec: string;
  readonly quantity: number;
  readonly massEach: number;
  readonly material: string;
}

/** Collects End Cap, Gusset, and standalone Base Plate accessory bodies so Cut List matches Part Overview count and mass (#1684, #2005). */
export function collectCutListAccessoryPlates(
  doc: StudioDoc | undefined,
  bodies: readonly BodyResult[] | undefined,
  fallbackMaterial: string,
): CutListAccessoryPlate[] {
  if (!doc || !bodies?.length) return [];
  const findMat = (idOrLabel: string | undefined) => {
    if (!idOrLabel) return undefined;
    const low = idOrLabel.toLowerCase();
    return MATERIALS.find(m => m.id.toLowerCase() === low || m.label.toLowerCase() === low);
  };
  const defaultDensity = findMat(fallbackMaterial)?.density ?? 2.7;
  const groups = new Map<string, CutListAccessoryPlate>();
  for (const body of bodies) {
    if (body.cutPiece) continue;
    const node = body.ref ? doc.nodes[body.ref.node] : undefined;
    if (!node || node.suppressed) continue;
    const isBasePlate = node.kind === 'frame-base-plate' && !node.join;
    if (node.kind !== 'end-cap' && node.kind !== 'gusset' && !isBasePlate) continue;
    const lookMat = doc.bodies?.[body.key]?.material;
    const matObj = findMat(lookMat) ?? findMat(fallbackMaterial);
    const density = matObj?.density ?? defaultDensity;
    const massEach = body.volume !== null && Number.isFinite(body.volume) && body.volume > 0
      ? Math.round((body.volume * density / 1000) * 1000) / 1000
      : 0;
    const plateKind: CutListAccessoryPlate['kind'] = isBasePlate ? 'base-plate' : (node.kind as 'end-cap' | 'gusset');
    const spec = node.kind === 'end-cap'
      ? `${f3(Number(node.thickness) || 0)} mm`
      : node.kind === 'frame-base-plate'
        ? `${f3(Number(node.width) || 0)} × ${f3(Number(node.length) || 0)} × ${f3(Number(node.thickness) || 0)} mm`
        : `${f3(Number(node.legs?.[0]) || 0)} × ${f3(Number(node.legs?.[1]) || 0)} × ${f3(Number(node.thickness) || 0)} mm`;
    const matLabel = matObj?.label ?? fallbackMaterial;
    const key = `${plateKind}|${spec}|${matLabel}`;
    const existing = groups.get(key);
    if (existing) {
      groups.set(key, { ...existing, quantity: existing.quantity + 1 });
    } else {
      groups.set(key, { kind: plateKind, spec, quantity: 1, massEach, material: matLabel });
    }
  }
  return [...groups.values()];
}

function estimateQuickNesting(list: PartCutList, stockMm: number, kerfMm: number): { bars: number; waste: number } | null {
  if (!Number.isFinite(stockMm) || stockMm <= 0) return null;
  const kerf = Number.isFinite(kerfMm) && kerfMm >= 0 ? kerfMm : 0;
  const pieces: number[] = [];
  for (const row of list.rows) {
    const len = row.longPoint > 0 ? row.longPoint : row.axisLength;
    if (len > stockMm) return null;
    for (let i = 0; i < row.quantity; i++) pieces.push(len);
  }
  pieces.sort((a, b) => b - a);
  const bins: number[] = [];
  for (const p of pieces) {
    let placed = false;
    for (let i = 0; i < bins.length; i++) {
      const needed = p + kerf;
      if (bins[i]! >= needed) {
        bins[i] = bins[i]! - needed;
        placed = true;
        break;
      }
    }
    if (!placed) bins.push(stockMm - p);
  }
  const waste = bins.reduce((s, r) => s + Math.max(0, r), 0);
  return { bars: bins.length, waste: Math.round(waste * 1000) / 1000 };
}

export function CutListDialog({
  list,
  nesting,
  plates = [],
  name,
  onClose,
}: {
  list: PartCutList;
  nesting?: NestResult;
  plates?: readonly CutListAccessoryPlate[];
  name: string;
  onClose: () => void;
}) {
  const locale = useStudioLocale();
  const rootRef = useRef<HTMLDivElement>(null);
  const [stockLengthInput, setStockLengthInput] = useState('6000');
  const [kerfInput, setKerfInput] = useState('3');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  useOverlayDismiss({ open: true, containerRef: rootRef, onDismiss: onClose });
  const safeFileBase = name.trim().replace(/[^\p{L}\p{N}._-]+/gu, '_') || 'part';
  // (The CSV names each row's pieces by their bodies' names.)
  const exportCsv = () => {
    const file = `${safeFileBase}-cut-list.csv`;
    downloadBytes(new TextEncoder().encode(cutListCsv({ ...list, rows: list.rows.map(r => ({ ...r, pieces: r.pieces.map(k => list.names[k] ?? k) })) })), file, 'text/csv');
    setExportNotice(studioT(locale, 'cutList.exportedToast', { file }));
  };
  const n = nesting?.ok ? nesting.nesting : null;
  const exportNesting = () => {
    if (!n) return;
    const file = `${safeFileBase}-nesting.csv`;
    downloadBytes(new TextEncoder().encode(nestingCsv(n)), file, 'text/csv');
    setExportNotice(studioT(locale, 'cutList.exportedToast', { file }));
  };
  const plateCount = plates.reduce((s, p) => s + p.quantity, 0);
  const plateMass = Math.round(plates.reduce((s, p) => s + p.massEach * p.quantity, 0) * 1000) / 1000;
  const totalWithPlatesMass = Math.round((list.totals.mass + plateMass) * 1000) / 1000;
  const trimmedStock = stockLengthInput.trim();
  const parsedStockVal = trimmedStock === '' ? NaN : Number(trimmedStock);
  const stockLengthInvalid = trimmedStock !== '' && (!Number.isFinite(parsedStockVal) || parsedStockVal <= 0 || parsedStockVal > 20000);
  const longestPieceMm = useMemo(
    () => list.rows.reduce((max, row) => Math.max(max, row.longPoint > 0 ? row.longPoint : row.axisLength), 0),
    [list.rows],
  );
  const stockTooShort = !stockLengthInvalid && trimmedStock !== '' && Number.isFinite(parsedStockVal) && longestPieceMm > parsedStockVal;
  const trimmedKerf = kerfInput.trim();
  const parsedKerfVal = trimmedKerf === '' ? 0 : Number(trimmedKerf);
  const kerfInvalid = !Number.isFinite(parsedKerfVal) || parsedKerfVal < 0 || parsedKerfVal > 50;
  const quickNest = useMemo(() => {
    if (n || trimmedStock === '' || stockLengthInvalid || stockTooShort || kerfInvalid) return null;
    return estimateQuickNesting(list, parsedStockVal, parsedKerfVal);
  }, [list, n, trimmedStock, stockLengthInvalid, stockTooShort, kerfInvalid, parsedStockVal, parsedKerfVal]);
  return <div ref={rootRef} className="toast card recovery cut-list" role="dialog" aria-modal="true" aria-label={overlayT(locale, 'cutList.ariaLabel')}>
    <Icon name="list" className="text-primary shrink-0" />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div className="toast-title">{overlayT(locale, 'cutList.ariaLabel')} · {name}</div>
      <div className="toast-hint">
        {overlayT(locale, 'cutList.summary', { pieces: list.totals.quantity, rows: list.rows.length, length: f3(list.totals.axisLength), mass: f3(list.totals.mass) })}
        {plateCount > 0 ? ` ${overlayT(locale, 'cutList.platesSummary', { count: plateCount, mass: f3(plateMass), totalMass: f3(totalWithPlatesMass) })}` : ''}
      </div>
      {exportNotice && (
        <div role="status" data-cut-list-export-toast="true" className="mt-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          {exportNotice}
        </div>
      )}
      {/* Wrap table in overflow-x-auto so narrow viewports never clip left title or right mass column (#1684). */}
      <div className="w-full overflow-x-auto">
        <Table className="cut-list-table my-2 table-auto text-xs tabular-nums" aria-label={overlayT(locale, 'cutList.rowsAria')}>
          <TableHeader><TableRow><TableHead>#</TableHead><TableHead>{overlayT(locale, 'cutList.col.qty')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.section')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.material')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.length')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.longPoint')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.start')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.end')}</TableHead><TableHead>{overlayT(locale, 'cutList.col.massEach')}</TableHead></TableRow></TableHeader>
          <TableBody>{list.rows.map(r => <TableRow key={r.item}>
            <TableCell>{r.item}</TableCell><TableCell>{r.quantity}</TableCell><TableCell>{formatCutListSectionLabel(r.section, locale)}{r.mirrored ? ` ${overlayT(locale, 'cutList.mirrored')}` : ''}</TableCell><TableCell>{translateNodeChoiceLabel(locale, r.material ?? list.material ?? '')}</TableCell>
            <TableCell>{f3(r.axisLength)}{r.fromVolume ? ` ${overlayT(locale, 'cutList.byVolume')}` : ''}</TableCell><TableCell>{f3(r.longPoint)}</TableCell><TableCell>{cutText(r.ends[0], locale)}</TableCell><TableCell>{cutText(r.ends[1], locale)}</TableCell><TableCell>{f3(r.mass)} g</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>
      {plates.length > 0 && (
        <div className="mt-2" data-cut-list-plates="true">
          <div className="text-xs font-medium text-foreground/90">{overlayT(locale, 'cutList.platesTitle')}</div>
          <div className="w-full overflow-x-auto">
            <Table className="cut-list-table my-1 table-auto text-xs tabular-nums" aria-label={overlayT(locale, 'cutList.platesTitle')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{overlayT(locale, 'cutList.col.qty')}</TableHead>
                  <TableHead>{overlayT(locale, 'cutList.col.section')}</TableHead>
                  <TableHead>{overlayT(locale, 'cutList.col.material')}</TableHead>
                  <TableHead>{overlayT(locale, 'cutList.col.massEach')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plates.map((p, idx) => (
                  <TableRow key={idx}>
                    <TableCell>{p.quantity}</TableCell>
                    <TableCell>{overlayT(locale, p.kind === 'end-cap' ? 'cutList.plate.endCap' : p.kind === 'base-plate' ? 'cutList.plate.basePlate' : 'cutList.plate.gusset')} ({p.spec})</TableCell>
                    <TableCell>{translateNodeChoiceLabel(locale, p.material)}</TableCell>
                    <TableCell>{f3(p.massEach)} g</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
      <div className="hint warn"><Icon name="warning" small /> {overlayT(locale, 'cutList.densityDisclaimer')}</div>
      {n ? <div className="toast-hint" aria-label={studioT(locale, 'cutList.nestingAria')}>
        {studioT(locale, 'cutList.nestedTotals', {
          bars: n.totals.bars,
          stock: f3(n.totals.stock),
          waste: f3(n.totals.waste),
          kerf: f3(n.kerf.value),
        })}{n.kerf.basis === 'estimate' ? ` ${studioT(locale, 'cutList.nestedKerfEstimate')}` : ''}
        {n.sections.map(x => <div key={x.section}>
          {formatCutListSectionLabel(x.section, locale)}:{' '}
          {x.method === 'exact' ? studioT(locale, 'cutList.nestedMethodExact') : studioT(locale, 'cutList.nestedMethodFfd')}
          {x.optimal ? `, ${studioT(locale, 'cutList.nestedOptimal')}` : `, ${studioT(locale, 'cutList.nestedOverBound', { over: f3(x.stock - x.lowerBound) })}`}
        </div>)}
        {n.unplaced.length ? <div className="hint warn">{studioT(locale, 'cutList.nestedUnplaced', {
          items: n.unplaced.map(p => `${p.name} (${p.code === 'NEST_TOO_LONG' ? studioT(locale, 'cutList.nestedTooLong') : studioT(locale, 'cutList.nestedStockSpent')})`).join(', '),
        })}</div> : null}
      </div> : (
        <div className="mt-2 flex flex-col gap-1.5" aria-label={studioT(locale, 'cutList.nestingAria')} data-cut-list-stock-input="true">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">{overlayT(locale, 'cutList.stockLengthLabel')}</span>
              <Input
                type="text"
                inputMode="decimal"
                className={`h-7 w-24 text-right font-mono text-xs ${stockLengthInvalid || stockTooShort ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                aria-label={overlayT(locale, 'cutList.stockLengthLabel')}
                aria-invalid={stockLengthInvalid || stockTooShort || undefined}
                placeholder={overlayT(locale, 'cutList.stockLengthPlaceholder')}
                value={stockLengthInput}
                onChange={e => setStockLengthInput(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">{overlayT(locale, 'cutList.stockKerfLabel')}</span>
              <Input
                type="text"
                inputMode="decimal"
                className={`h-7 w-16 text-right font-mono text-xs ${kerfInvalid ? 'border-destructive focus-visible:ring-destructive/40' : ''}`}
                aria-label={overlayT(locale, 'cutList.stockKerfLabel')}
                aria-invalid={kerfInvalid || undefined}
                value={kerfInput}
                onChange={e => setKerfInput(e.target.value)}
              />
            </label>
          </div>
          {(stockLengthInvalid || stockTooShort || kerfInvalid) && (
            <div role="alert" data-cut-list-stock-error="true" className="text-[11px] font-medium text-destructive">
              {stockLengthInvalid
                ? overlayT(locale, 'cutList.invalidStockLength')
                : stockTooShort
                  ? studioT(locale, 'cutList.stockTooShort', { stock: f3(parsedStockVal), longest: f3(longestPieceMm) })
                  : overlayT(locale, 'cutList.invalidKerf')}
            </div>
          )}
          <div className="toast-hint">
            {quickNest
              ? overlayT(locale, 'cutList.nestingSummary', { bars: quickNest.bars, stock: f3(parsedStockVal), waste: f3(quickNest.waste), kerf: f3(parsedKerfVal) })
              : !(stockLengthInvalid || stockTooShort || kerfInvalid)
                ? overlayT(locale, 'cutList.noStockLengths')
                : null}
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1">
        <Button variant="default" aria-label={overlayT(locale, 'cutList.exportCsvAria')} onClick={exportCsv} title={studioT(locale, 'cutList.exportCsvTitle')}>CSV</Button>
        {n ? <Button variant="ghost" aria-label={overlayT(locale, 'cutList.exportNestingAria')} onClick={exportNesting} title={studioT(locale, 'cutList.exportNestingTitle')}>{overlayT(locale, 'cutList.nestingCsv')}</Button> : null}
        <Button variant="ghost" aria-label={overlayT(locale, 'cutList.closeAria')} onClick={onClose}>{overlayT(locale, 'cutList.close')}</Button>
      </div>
    </div>
  </div>;
}

export function CutListModal({
  doc,
  bodies,
  material,
  name,
  onClose,
}: {
  doc: StudioDoc;
  bodies: BodyResult[];
  material: string;
  name: string;
  onClose: () => void;
}) {
  const locale = useStudioLocale();
  const list = partCutList(doc, bodies, material);
  if (!list) {
    return (
      <div className="toast card recovery cut-list" role="dialog" aria-modal="true" aria-label={overlayT(locale, 'cutList.ariaLabel')}>
        <Icon name="list" className="text-primary shrink-0" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="toast-title">{overlayT(locale, 'cutList.ariaLabel')} · {name}</div>
          <div className="toast-hint">{overlayT(locale, 'cutList.emptyOrEvaluating')}</div>
          <div className="mt-2 flex flex-wrap gap-1">
            <Button variant="ghost" aria-label={overlayT(locale, 'cutList.closeAria')} onClick={onClose}>{overlayT(locale, 'cutList.close')}</Button>
          </div>
        </div>
      </div>
    );
  }
  const plates = collectCutListAccessoryPlates(doc, bodies, material);
  return <CutListDialog list={list} nesting={nestCutList(doc, list)} plates={plates} name={name} onClose={onClose} />;
}
