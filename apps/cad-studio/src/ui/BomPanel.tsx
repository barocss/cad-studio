// The BOM panel (O147, B1): the part's or assembly's bill of materials — its placed parts' lines and the bought
// elements' lines (S1: merged by kind, size and row over copies), the made elements below them — with each element
// line's bought/made choice (the `bought` override on every node the line merges, one undoable change) and the purchase
// list as CSV (the bought lines; with made parts on a tick). Its evaluations go through the engine worker. O16: its
// contents on shadcn's Table, Button and NativeSelect, the columns fixed at the dock's width and no item name wrapped —
// each cut short with its whole text as the title.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, EvalResult } from '@barocss/cad-model/engine';
import { bomPanelData, purchaseCsv, type BomPanelData } from '@barocss/cad-model/app';
import { resolveBomSpecFallback } from '../catalog/enclosureHardwareCatalog';
import { partCutList } from '@barocss/cad-model/app/cutList';
import { setBought } from '@barocss/cad-model/bom/bom';
import type { CutEnd } from '@barocss/cad-frames';
import { cutText, formatCutListSectionLabel } from './CutListDialog';
import { downloadBytes } from './files';
import { BomBriefNotes } from './BomBriefNotes';
import { stripGhostReferencesFromDoc } from '../assembly/ghostReferenceWorkflow';
import { Icon } from './atoms';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

import { ToolIconButton } from '@/components/ui/tool-button';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { translateNodeChoiceLabel } from '../i18n/fieldsRibbonI18n';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateStudioCompanion } from '../i18n/interferenceI18n';
import { useSolvedAssemblyStateForDoc } from '../assembly/useSolvedAssemblyState';
type Choice = 'bought' | 'made' | 'default';
const valueOf = (c: Choice) => c === 'bought' ? true : c === 'made' ? false : null;
const fmt = (x: number) => `${+x.toFixed(1)}`;

export { bomHasLinkedHousing } from './bomLinkedHousing';

const GENERIC_BOM_ITEM_RE = /^(?:b\d+|untitled(?:\s*#\d+)?|base\s+feature|기본\s*피처)$/i;

function unwrapBaseFeatureLabel(raw: string): string {
  const trimmed = raw.trim();
  const match = /^base\s+feature\s*\((.+)\)$/i.exec(trimmed);
  return match && match[1] ? match[1].trim() : trimmed;
}

function normalizeDistinctBomInstanceBaseName(rawName: string | undefined): {
  readonly groupKey: string;
  readonly displayName: string;
} {
  const cleaned = unwrapBaseFeatureLabel(rawName ?? '');
  if (!cleaned || GENERIC_BOM_ITEM_RE.test(cleaned)) {
    return { groupKey: '', displayName: '' };
  }
  if (/^[a-z]$/i.test(cleaned) || /^(?:inst|p)[_-]?\d+$/i.test(cleaned)) {
    return { groupKey: '', displayName: '' };
  }
  const displayName = cleaned
    .replace(/\s+#\d+$/, '')
    .replace(/\s+\(\d+\)$/, '')
    .trim();
  return {
    groupKey: displayName.toLowerCase(),
    displayName,
  };
}

/**
 * Splits top-level merged `bomPanelData` placed-part rows when the referenced `doc.instances`
 * carry distinct semantic role/link names (e.g. `left finger` vs `right finger`, `link 1`..`link 6`),
 * while preserving quantity rollup for identical-named copies (`Bolt #1` + `Bolt #2`) and
 * single-letter placeholder links (`a` + `b` in 2R arm) (#2021, #2022).
 */
export function expandDistinctNamedInstanceBomLines<
  T extends {
    readonly item: string;
    readonly qty: number;
    readonly mass?: number;
    readonly parts: readonly string[];
    readonly kind?: string;
    readonly plate?: unknown;
    readonly parent?: string;
    readonly level?: number;
  },
>(lines: readonly T[], doc: StudioDoc): T[] {
  const instances = doc.instances ?? [];
  if (instances.length < 2) return [...lines];
  let changed = false;
  const out: T[] = [];
  for (const line of lines) {
    if (
      line.kind !== undefined
      || Boolean(line.plate)
      || Boolean(line.parent)
      || Boolean(line.level)
      || line.parts.length <= 1
    ) {
      out.push(line);
      continue;
    }
    const groups = new Map<string, { displayName: string; partRefs: string[] }>();
    for (const partRef of line.parts) {
      const instId = partRef.split(':')[0] ?? partRef;
      const inst = instances.find(item => item.id === instId || item.id === partRef);
      const { groupKey, displayName } = normalizeDistinctBomInstanceBaseName(inst?.name);
      const key = groupKey || '__default__';
      const existing = groups.get(key);
      if (existing) {
        existing.partRefs.push(partRef);
      } else {
        groups.set(key, {
          displayName: displayName || line.item,
          partRefs: [partRef],
        });
      }
    }
    if (groups.size <= 1) {
      out.push(line);
      continue;
    }
    changed = true;
    const totalParts = line.parts.length;
    for (const group of groups.values()) {
      const groupQty = group.partRefs.length;
      const groupMass =
        typeof line.mass === 'number' && Number.isFinite(line.mass) && totalParts > 0
          ? (line.mass * groupQty) / totalParts
          : line.mass;
      out.push({
        ...line,
        item: group.displayName,
        parts: group.partRefs,
        qty: groupQty,
        ...(groupMass !== undefined ? { mass: groupMass } : {}),
      });
    }
  }
  return changed ? out : [...lines];
}

/**
 * Resolves a human-readable, disambiguated BOM item label (#826, #834):
 * - Replaces placeholder names (`Untitled #n`, `b1`, `Base feature`, `기본 피처`) with the real
 *   library/instance/node name when available in the document or BOM view.
 * - Disambiguates duplicate generic names across multi-solid parts (e.g. 54-solid arrays)
 *   with a unique 1-based suffix so every row is distinguishable.
 */
export function resolveBomDisplayItemName(
  line: { readonly item: string; readonly parts: readonly string[]; readonly catalogue?: string },
  ctx: {
    readonly doc: StudioDoc;
    readonly viewParts?: readonly { readonly id: string; readonly name?: string }[];
    readonly docName: string;
    readonly basePartLabel: string;
    readonly duplicateIndex?: number;
    readonly duplicateTotal?: number;
  },
): { readonly label: string; readonly isUnnamedFallback: boolean } {
  const rawTrimmed = unwrapBaseFeatureLabel(line.item || '');
  const cleanDocName = (ctx.docName || '').trim();
  // #1031: Avoid bleeding stale starter name (e.g. Bracket-01) into an assembly or renamed/untitled document.
  const isStaleStarterBleed = /^bracket-01$/i.test(rawTrimmed)
    && cleanDocName !== ''
    && !/^bracket-01$/i.test(cleanDocName)
    && !(ctx.doc.instances ?? []).some(inst => /^bracket-01$/i.test((inst.name ?? '').trim()))
    && !(ctx.doc.nodes ?? []).some(n => /^bracket-01$/i.test(((n as { name?: string }).name ?? '').trim()));
  const isGeneric = !rawTrimmed || GENERIC_BOM_ITEM_RE.test(rawTrimmed) || isStaleStarterBleed;

  if (isGeneric) {
    const instances = ctx.doc.instances ?? [];
    for (const partRef of line.parts) {
      const instId = partRef.split(':')[0];
      const inst = instances.find(item => item.id === instId || item.id === partRef) as
        | { id: string; name?: string; part?: string; source?: { part?: string; library?: string } }
        | undefined;
      if (inst) {
        const instName = typeof inst.name === 'string' ? unwrapBaseFeatureLabel(inst.name) : '';
        if (instName && !GENERIC_BOM_ITEM_RE.test(instName)) {
          return { label: instName, isUnnamedFallback: false };
        }
        const libPartId = inst.source?.part ?? inst.part;
        if (libPartId && typeof libPartId === 'string') {
          const libDocs = ctx.doc.libraries ?? {};
          for (const lib of Object.values(libDocs) as Array<{ parts?: Record<string, { name?: string; title?: string }> }>) {
            const entry = lib?.parts?.[libPartId];
            const libName = entry?.name ?? entry?.title;
            if (libName && !GENERIC_BOM_ITEM_RE.test(libName.trim())) {
              return { label: libName.trim(), isUnnamedFallback: false };
            }
          }
          if (!GENERIC_BOM_ITEM_RE.test(libPartId.trim())) {
            return { label: libPartId.trim(), isUnnamedFallback: false };
          }
        }
      }
      const rawBodyKey = partRef.includes(':') ? (partRef.split(':').pop() ?? partRef) : partRef;
      const bodyLookName = ctx.doc.bodies?.[rawBodyKey]?.name;
      if (typeof bodyLookName === 'string') {
        const cleanedLook = unwrapBaseFeatureLabel(bodyLookName);
        if (cleanedLook && !GENERIC_BOM_ITEM_RE.test(cleanedLook)) {
          return { label: cleanedLook, isUnnamedFallback: false };
        }
      }
      const viewPart = ctx.viewParts?.find(vp => vp.id === partRef || vp.id === instId || vp.id === rawBodyKey);
      if (viewPart?.name) {
        const cleaned = unwrapBaseFeatureLabel(viewPart.name);
        if (cleaned && !GENERIC_BOM_ITEM_RE.test(cleaned)) {
          return { label: cleaned, isUnnamedFallback: false };
        }
      }
      const nodeMatch = (ctx.doc.nodes ?? []).find(
        (n, idx) =>
          (n as { id?: string }).id === partRef ||
          (n as { id?: string }).id === rawBodyKey ||
          `n${idx}` === rawBodyKey ||
          `b${idx}` === rawBodyKey,
      ) as { name?: string } | undefined;
      if (nodeMatch?.name) {
        const cleaned = unwrapBaseFeatureLabel(nodeMatch.name);
        if (cleaned && !GENERIC_BOM_ITEM_RE.test(cleaned)) {
          return { label: cleaned, isUnnamedFallback: false };
        }
      }
    }
    if (line.catalogue && !GENERIC_BOM_ITEM_RE.test(line.catalogue.trim())) {
      return { label: line.catalogue.trim(), isUnnamedFallback: false };
    }
  }

  let base = (/^b\d+$/.test(rawTrimmed) || isStaleStarterBleed)
    ? (cleanDocName || ctx.basePartLabel)
    : (rawTrimmed || cleanDocName || ctx.basePartLabel);
  if ((ctx.duplicateTotal ?? 1) > 1 && ctx.duplicateIndex !== undefined) {
    base = `${base} #${ctx.duplicateIndex + 1}`;
  }
  const isUnnamedFallback = /^untitled(?:\s*#\d+)?$/i.test(base);
  return { label: base, isUnnamedFallback };
}


/**
 * Computes the top-level part count displayed in the BOM summary.
 * `@barocss/cad-model`'s `deriveBom()` sets `totalQty` to `top.length`, omitting base part rows
 * (`view.base.others` / `view.base.members`) even though they appear in `bom.lines` and contribute
 * to `totalMass`. Exclude nested sub-assembly children (`level > 0` / `parent`), made plates
 * (tracked by `plateQty`), and bought elements (tracked by `elementQty`) to avoid double-counting.
 */
export function resolveBomPartCount(bom: {
  readonly lines: readonly {
    readonly qty: number;
    readonly level?: number;
    readonly parent?: string;
    readonly plate?: unknown;
    readonly kind?: string;
  }[];
  readonly totalQty: number;
}): number {
  let count = 0;
  for (const line of bom.lines) {
    if (line.level || line.parent) continue;
    if (line.plate) continue;
    if (line.kind !== undefined && line.kind !== 'fastener') continue;
    count += line.qty;
  }
  return count > 0 ? count : bom.totalQty;
}

/** Ensures an empty/cancelled BOM evaluation surfaces an error instead of leaving the working banner stuck (#659). */
export function resolveBomPanelOutcome(
  data: BomPanelData | null | undefined,
  fallbackError: string,
): { readonly data: BomPanelData | null; readonly error: string | null } {
  if (!data) return { data: null, error: fallbackError };
  return { data, error: null };
}

/**
 * Resolves a BOM row's raw material ID/label (e.g. `'steel'`, `'abs'`, or empty default) into a
 * localized human-readable material display name (#1466).
 */
export function resolveBomMaterialLabel(
  rawMaterial: string | undefined,
  defaultMaterialId: string | undefined,
  locale: 'en' | 'ko',
): string {
  const trimmed = (rawMaterial ?? '').trim();
  const normalizeMaterialToken = (token: string) =>
    token
      .toLowerCase()
      .replace(/\baluminium\b/g, 'aluminum')
      .replace(/\s*\(assumed\)\s*$/i, '')
      .trim();
  const stripTemper = (token: string) => token.replace(/-t\d+\b/gi, '').trim();
  const findPreset = (token: string) => {
    const normalized = normalizeMaterialToken(token);
    const direct = MATERIALS.find(
      m => normalizeMaterialToken(m.id) === normalized || normalizeMaterialToken(m.label) === normalized,
    );
    if (direct) return direct;
    const base = stripTemper(normalized);
    return MATERIALS.find(
      m => stripTemper(normalizeMaterialToken(m.id)) === base || stripTemper(normalizeMaterialToken(m.label)) === base,
    );
  };
  if (trimmed && trimmed !== '—' && trimmed !== '-') {
    const directTranslated = translateNodeChoiceLabel(locale, trimmed);
    if (directTranslated !== trimmed) return directTranslated;
    const preset = findPreset(trimmed);
    return translateNodeChoiceLabel(locale, preset ? preset.label : trimmed);
  }
  const fallback = (defaultMaterialId ? findPreset(defaultMaterialId) : undefined) ?? MATERIALS[0];
  return translateNodeChoiceLabel(locale, fallback.label);
}

export function BomPanel({ doc, name, bodies, material, evaluate, onCommit, onError, onClose, onOpenCutList }: {
  doc: StudioDoc; name: string; bodies?: readonly BodyResult[]; material?: string; evaluate(doc: StudioDoc): Promise<EvalResult | null>;
  onCommit(next: StudioDoc): void; onError(title: string, message: string): void; onClose(): void; onOpenCutList?: () => void;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const key = useMemo(() => ({}), [doc, name]);
  const current = useRef<object | null>(null);
  useLayoutEffect(() => {
    current.current = key;
    return () => { current.current = null; };
  }, [key]);
  const callbacks = useRef({ evaluate, onError, t }); callbacks.current = { evaluate, onError, t };
  const [result, setResult] = useState<{ key: object; data: BomPanelData | null; error: string | null } | null>(null);
  const [withMade, setWithMade] = useState(false);
  // Only show and act on a result produced for the current document and name.
  const latest = result?.key === key ? result : null;
  const data = latest?.data ?? null, error = latest?.error ?? null;
  useEffect(() => {
    let live = true;
    const bomDoc = stripGhostReferencesFromDoc(doc);
    bomPanelData(bomDoc, callbacks.current.evaluate, name).then(resolved => {
      if (!live || current.current !== key) return;
      const outcome = resolveBomPanelOutcome(resolved, callbacks.current.t('bom.errTitle'));
      setResult({ key, ...outcome });
    }, error => {
      if (!live || current.current !== key) return;
      const message = error instanceof Error ? error.message : String(error);
      setResult({ key, data: null, error: message });
      callbacks.current.onError(callbacks.current.t('bom.errTitle'), message);
    });
    return () => { live = false; };
  }, [doc, name, key]);
  const displayLines = useMemo(
    () => (data ? expandDistinctNamedInstanceBomLines(data.bom.lines, doc) : []),
    [data, doc],
  );
  const itemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of displayLines) {
      const baseResolved = resolveBomDisplayItemName(line, {
        doc,
        viewParts: data?.view.parts,
        docName: name,
        basePartLabel: t('bom.basePart'),
      });
      counts.set(baseResolved.label, (counts.get(baseResolved.label) ?? 0) + 1);
    }
    return counts;
  }, [data, displayLines, doc, name, t]);
  const why = (parts: readonly string[]) => (data?.view.elements ?? []).filter(e => parts.includes(`${e.part}:${e.item}`)).flatMap(e => e.why).filter((w, i, a) => a.indexOf(w) === i).join('; ');
  const parentName = (path: string) => data?.view.parts.find(p => p.id === path)?.name ?? path;
  const choose = (parts: readonly string[], c: Choice) => {
    if (data && current.current === key) onCommit(setBought(doc, parts, valueOf(c)));
  };
  const copies = (n: number) => n > 1 ? ` — applies to all ${n} copies` : '';
  const toggle = (parts: readonly string[], current: Choice, label: string) => (
    <Select value={current} onValueChange={v => choose(parts, v as Choice)}>
      <SelectTrigger aria-label={`Bought or made: ${label}`} title={`Bought or made${copies(parts.length)}; Default: by its kind`} className="h-7 w-auto min-w-[84px] text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="bought">{t('bom.choice.bought')}</SelectItem>
        <SelectItem value="made">{t('bom.choice.made')}</SelectItem>
        <SelectItem value="default">{t('bom.choice.default')}</SelectItem>
      </SelectContent>
    </Select>);
  const csv = () => {
    if (data && current.current === key) {
      const effectiveData = { ...data, bom: { ...data.bom, lines: displayLines } };
      downloadBytes(new TextEncoder().encode(purchaseCsv(effectiveData, withMade)), `${name} purchase list.csv`, 'text/csv');
    }
  };
  const docDisplayName = (name ?? '').trim() || t('bom.untitledDoc');
  const isAssemblyDoc = (doc.instances?.length ?? 0) > 0;
  const isEmptyDocument = doc.nodes.length === 0 && !isAssemblyDoc && !doc.direct?.objects?.length;
  const solvedAssemblyState = useSolvedAssemblyStateForDoc(doc);
  const frameCutList = useMemo(() => {
    if (bodies?.length && bodies.some(b => Boolean(b.cutPiece))) {
      const list = partCutList(doc, bodies, material ?? 'Aluminium 6061');
      if (list && list.rows.length > 0) return list;
    }
    // Also synthesize grouped frame cut-list rows from placed assembly instances containing frames (#1684).
    const instRows: { item: number; section: string; longPoint: number; ends: [CutEnd, CutEnd]; quantity: number }[] = [];
    const grouped = new Map<string, { section: string; longPoint: number; ends: [CutEnd, CutEnd]; quantity: number }>();
    for (const inst of doc.instances ?? []) {
      const params = inst.doc.parameters ?? {};
      for (const n of inst.doc.nodes ?? []) {
        if (n.suppressed) continue;
        if (n.kind === 'frame' && Array.isArray(n.points) && Array.isArray(n.segments)) {
          const sec = n.section.kind === 'rect-tube'
            ? `rect-tube ${n.section.width} × ${n.section.height} × ${n.section.wall}`
            : n.section.kind === 'round-tube'
              ? `round-tube Ø${n.section.diameter} × ${n.section.wall}`
              : n.section.kind === 'i-beam'
                ? `i-beam ${n.section.height} × ${n.section.width}`
                : n.section.kind;
          const jointKind = n.corners?.default === 'mitre' ? 'mitre' : n.corners?.default === 'butt' ? 'butt' : 'square';
          const mitreDeg = jointKind === 'mitre' ? 45 : null;
          for (const seg of n.segments) {
            const [i0, i1] = Array.isArray(seg) ? seg : [seg.from, seg.to];
            const p0 = n.points[i0];
            const p1 = n.points[i1];
            if (!p0 || !p1) continue;
            const num = (v: unknown) => (typeof v === 'number' ? v : (v && typeof v === 'object' && 'param' in v ? Number(params[(v as { param: string }).param]) : Number(v)));
            const len = Math.hypot(num(p1[0]) - num(p0[0]), num(p1[1]) - num(p0[1]), num(p1[2]) - num(p0[2]));
            if (!Number.isFinite(len) || len <= 0) continue;
            const rounded = Math.round(len * 10) / 10;
            const key = `${sec}|${rounded}|${jointKind}`;
            const cur = grouped.get(key);
            if (cur) cur.quantity += 1;
            else grouped.set(key, {
              section: sec,
              longPoint: rounded,
              ends: [
                { end: 'start', point: i0, kind: jointKind, mitre: mitreDeg, bevel: null },
                { end: 'end', point: i1, kind: jointKind, mitre: mitreDeg, bevel: null },
              ],
              quantity: 1,
            });
          }
        }
      }
    }
    let idx = 1;
    for (const g of grouped.values()) instRows.push({ item: idx++, ...g });
    return instRows.length > 0 ? { rows: instRows } : null;
  }, [doc, bodies, material]);
  return <aside className="card props bom-panel min-w-0 max-w-full overflow-x-hidden" aria-label="BOM panel" data-bom-solved-status={solvedAssemblyState?.status} data-bom-solved-dof={solvedAssemblyState?.dof}>
    <div className="card-title">{t('bom.title')} <ToolIconButton size="tiny" aria-label={t('bom.close')} onClick={onClose}><Icon name="close" small /></ToolIconButton></div>
    <div
      className="mb-1.5 flex items-center justify-between gap-1.5 rounded border border-border/50 bg-muted/20 px-2 py-1 text-[10px]"
      data-bom-doc-context="true"
      data-bom-doc-kind={isAssemblyDoc ? 'assembly' : 'part'}
    >
      <span className="truncate font-medium text-foreground">{t('bom.docContext', { name: docDisplayName })}</span>
      <Badge variant="outline" className="shrink-0 font-mono text-[9px]">
        {isAssemblyDoc ? t('bom.docKind.assembly') : t('bom.docKind.part')}
      </Badge>
    </div>
    {!data && error === null && !isEmptyDocument && <div className="empty" role="status">{t('bom.working')}</div>}
    {error !== null && <div className="empty warn" role="alert">{t('bom.errorPrefix')}: {error}</div>}
    {isEmptyDocument && (
      <div className="empty" role="status" data-bom-empty-assembly="true">
        {t('bom.emptyAssemblyHint')}
      </div>
    )}
    {!data && !isEmptyDocument && <div className="row-actions"><Button variant="outline" size="sm" aria-label={t('bom.exportPurchaseList')} disabled>{t('bom.exportPurchaseList')}</Button></div>}
    {data && !isEmptyDocument && <>
      <div className="w-full overflow-x-auto pb-2">
      <Table className="bom-table table-auto min-w-[620px] w-full" style={{ tableLayout: 'auto' }} aria-label="BOM lines">
        <TableHeader><TableRow><TableHead className="w-8 whitespace-nowrap">#</TableHead><TableHead className="min-w-[10.5rem] whitespace-nowrap">{t('bom.col.item')}</TableHead><TableHead className="w-12 min-w-[3.25rem] whitespace-nowrap">{t('bom.col.qty')}</TableHead><TableHead className="min-w-[7.5rem] whitespace-nowrap">{t('bom.col.material')}</TableHead><TableHead className="min-w-[5.5rem] whitespace-nowrap">{t('bom.col.row')}</TableHead><TableHead className="min-w-[5.5rem] whitespace-nowrap text-right">{t('bom.col.mass')}</TableHead><TableHead className="min-w-[5.5rem] whitespace-nowrap">{t('bom.col.source')}</TableHead><TableHead className="min-w-[5.25rem] whitespace-nowrap">{t('bom.col.action')}</TableHead></TableRow></TableHeader>
        <TableBody>{(() => {
          const seenPerKey = new Map<string, number>();
          return displayLines.map((l, k) => {
          // (A plate — a gusset, an end cap — may be set bought too: a laser-cut plate ordered in, FRk1.)
          // (F9: a placed fastener is bought as a part of its own — no element to mark made; its estimate's reason from its part.)
          const fastener = l.kind === 'fastener', element = (l.kind !== undefined && !fastener) || !!l.plate;
          const firstPart = data.view.parts.find(p => p.id === l.parts[0]);
          const w = fastener ? (firstPart?.fastener?.why ?? []).join('; ') : l.kind !== undefined ? why(l.parts) : '';
          const row = resolveBomSpecFallback(l);
          const mat = resolveBomMaterialLabel(
            l.material ?? firstPart?.material ?? doc.drawing?.titleBlock?.material,
            material,
            locale,
          );
          const rawLineMass = typeof l.mass === 'number' && Number.isFinite(l.mass) ? `${fmt(l.mass)} g` : '—';
          // Accessory plates (gusset, end-cap) already have their mass included in their parent part row (#1684).
          const lineMass = l.plate && rawLineMass !== '—' ? `(${rawLineMass})` : rawLineMass;
          const baseResolved = resolveBomDisplayItemName(l, {
            doc,
            viewParts: data.view.parts,
            docName: name,
            basePartLabel: t('bom.basePart'),
          });
          const dupIndex = seenPerKey.get(baseResolved.label) ?? 0;
          seenPerKey.set(baseResolved.label, dupIndex + 1);
          const resolvedItem = resolveBomDisplayItemName(l, {
            doc,
            viewParts: data.view.parts,
            docName: name,
            basePartLabel: t('bom.basePart'),
            duplicateIndex: dupIndex,
            duplicateTotal: itemCounts.get(baseResolved.label) ?? 1,
          });
          const displayItem = resolvedItem.label;
          const cellTitle = [
            l.parent ? `${parentName(l.parent)} ›` : '',
            displayItem,
            l.size,
            resolvedItem.isUnnamedFallback ? translateStudioCompanion(locale, 'bom.renameHint') : '',
          ].filter(Boolean).join(' — ');
          return <TableRow key={k} aria-label={`BOM line ${k + 1}`}>
            <TableCell className="mono whitespace-nowrap">{k + 1}</TableCell>
            <TableCell title={cellTitle} style={l.level ? { paddingLeft: `${0.5 + 0.75 * l.level}rem` } : undefined}>{l.parent ? <span className="muted small" aria-label={`In ${parentName(l.parent)}`}>{parentName(l.parent)} › </span> : null}{displayItem}{l.assembly ? <span className="muted small" aria-label="Sub-assembly"> · {t('bom.assembly')}</span> : null}{l.lumps ? <span className="muted small" aria-label="Lumps"> · {t('bom.lumps', { count: l.lumps })}</span> : null}</TableCell>
            <TableCell className="mono whitespace-nowrap">{l.qty}</TableCell>
            <TableCell className="whitespace-nowrap" title={mat}>{mat}</TableCell>
            <TableCell className="whitespace-nowrap" title={row}>{row}</TableCell>
            <TableCell className="mono whitespace-nowrap text-right">{lineMass}</TableCell>
            <TableCell title={[l.source, w].filter(Boolean).join(' — ')}>{l.source}{l.source && l.estimate ? ' · ' : ''}{l.estimate ? <span className="warn">{t('bom.estimate')}</span> : (!l.source ? '—' : null)}</TableCell>
            <TableCell>{element ? toggle(l.parts, l.override ? 'bought' : 'default', l.item) : <span className="muted small">{fastener ? t('bom.boughtPart') : l.source ? t('bom.cataloguePart') : t('bom.made')}</span>}</TableCell>
          </TableRow>;
        }); })()}</TableBody>
      </Table>
      </div>
      {!!data.made.length && <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('bom.madeElements')}</div>
        <Table className="bom-table" aria-label="Made elements">
          <colgroup><col /><col className="w-10" /><col className="w-[18%]" /><col className="w-[5.25rem]" /></colgroup>
          <TableBody>{data.made.map((m, k) => <TableRow key={k} aria-label={`Made element ${m.item}`}>
            <TableCell title={m.item}>{m.item}</TableCell><TableCell className="mono">{m.qty}</TableCell><TableCell title={m.row ?? ''}>{m.row ?? '—'}</TableCell>
            <TableCell>{toggle(m.parts, m.override ? 'made' : 'default', m.item)}</TableCell></TableRow>)}</TableBody>
        </Table>
      </>}
      {frameCutList && (
        <div className="mt-2" data-bom-frame-cut-list="true">
          <div className="card-title flex items-center justify-between gap-2">
            <span>{t('bom.cutListTitle')}</span>
            {onOpenCutList && (
              <Button type="button" variant="ghost" size="xs" className="h-6 px-1.5 text-[11px]" onClick={onOpenCutList}>
                {t('bom.cutListOpenFull')}
              </Button>
            )}
          </div>
          <Table className="bom-table" aria-label={t('bom.cutListTitle')}>
            <colgroup><col /><col className="w-16" /><col className="w-24" /><col className="w-10" /></colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>{t('bom.cutListProfile')}</TableHead>
                <TableHead>{t('bom.cutListLength')}</TableHead>
                <TableHead>{t('bom.cutListAngles')}</TableHead>
                <TableHead>{t('bom.cutListQty')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {frameCutList.rows.map(row => (
                <TableRow key={row.item} data-bom-cut-list-row={row.item}>
                  <TableCell title={formatCutListSectionLabel(row.section, locale)}>{formatCutListSectionLabel(row.section, locale)}</TableCell>
                  <TableCell className="mono">{Math.round(row.longPoint * 10) / 10} mm</TableCell>
                  <TableCell className="small">{`${cutText(row.ends[0], locale)} / ${cutText(row.ends[1], locale)}`}</TableCell>
                  <TableCell className="mono">{row.quantity}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <BomBriefNotes doc={doc} data={data} name={name} isCurrent={() => current.current === key} onError={onError} />
      <div className="muted small" aria-label={t('bom.totalsAria')}>{t('bom.totals', { parts: resolveBomPartCount(data.bom), elements: data.bom.elementQty ?? 0, mass: fmt(data.bom.totalMass) })}</div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 whitespace-nowrap"><Checkbox aria-label={t('bom.withMadeAria')} checked={withMade} onCheckedChange={checked => setWithMade(checked)} /><span>{t('bom.withMadeParts')}</span></label>
        <Button variant="outline" size="sm" aria-label={t('bom.exportPurchaseList')} onClick={csv}>{t('bom.exportPurchaseList')}</Button>
      </div>
    </>}
  </aside>;
}
