// Point targets use stored exact edge references; line and area targets are placed by view points. Unresolved targets remain visible in this list.
import { inView } from '@barocss/cad-model/drawing';
import { useEffect, useState, type CSSProperties } from 'react';
import { datumTargetSizeText, resolveDatumTarget, sheetDatumTargetConflicts, type DatumTargetIdentityKey, type DatumTargetKind } from '@barocss/cad-model/drawing/datumTargets';
import { type DrawingDatumTarget } from '@barocss/cad-model/drawing';
import type { DrawingSettings, DrawingViews, ViewId } from '@barocss/cad-model/drawing';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { CONTROL, FIELD } from './sheetShared';
import { useStudioT } from '../../i18n/StudioLocaleContext';

const TARGET_WRAP: CSSProperties = { minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', whiteSpace: 'normal', overflowWrap: 'anywhere' };
const TARGET_FIELD: CSSProperties = { display: 'grid', gridTemplateColumns: '64px minmax(0, 1fr)', minWidth: 0, maxWidth: '100%' };
const TARGET_INPUT: CSSProperties = { minWidth: 0, width: '100%', maxWidth: '100%', boxSizing: 'border-box' };
const TARGET_ACTION: CSSProperties = { ...TARGET_WRAP, height: 'auto' };

/** What the next added target is: its kind, area shape and size (typed, model mm) and whether a point target is the moveable symbol. */
export interface DatumTargetDraft { kind: DatumTargetKind; shape: 'circle' | 'rect'; d: string; w: string; h: string; moveable: boolean }
export const DEFAULT_TARGET_DRAFT: DatumTargetDraft = { kind: 'point', shape: 'circle', d: '6', w: '6', h: '4', moveable: false };

export function DatumTargetsEditor({ settings, allTargets, views, hiddenViews, selected, choices, draft, onDraft, onChoose, onInspect, onSelect, onAdd, onMove, onReselect, onCommit, onRefused }: {
  settings: DrawingSettings; allTargets?: readonly DatumTargetIdentityKey[]; views: DrawingViews | null; hiddenViews: ViewId[]; selected: string | null; choices: DrawingDatumTarget[]; draft: DatumTargetDraft; onDraft(draft: DatumTargetDraft): void;
  onInspect(target: DrawingDatumTarget | null): void;
  onChoose(target: DrawingDatumTarget): void; onSelect(id: string): void; onAdd(): void; onMove(target: DrawingDatumTarget): void;
  onReselect(target: DrawingDatumTarget): void;
  onCommit(rows: DrawingDatumTarget[]): boolean; onRefused(message: string): void;
}) {
  const t = useStudioT();
  const rows = settings.datumTargets ?? [];
  const conflicts = sheetDatumTargetConflicts(rows, allTargets ?? settings.sheetContext?.allDatumTargets);
  const set = (patch: Partial<DatumTargetDraft>) => onDraft({ ...draft, ...patch });
  return <Collapsible defaultOpen data-drawing-section="datum-targets" aria-label={t('drawWs.targets.ariaSection')}>
    <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.targets.heading', { count: rows.length })}</CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-1 pt-1">
    <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.kind')}</span><Select value={draft.kind} onValueChange={v => set({ kind: v as DatumTargetKind })}>
      <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.targets.ariaKind')}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="point">{t('drawWs.targets.point')}</SelectItem>
        <SelectItem value="line">{t('drawWs.targets.line')}</SelectItem>
        <SelectItem value="area">{t('drawWs.targets.area')}</SelectItem>
      </SelectContent>
    </Select></label>
    <Collapsible className="text-[11px]" style={TARGET_WRAP}>
      <CollapsibleTrigger className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.targets.kindHelp')}</CollapsibleTrigger>
      <CollapsibleContent><p>{t('drawWs.targets.kindHelpBody')}</p></CollapsibleContent>
    </Collapsible>
    {draft.kind === 'area' && <>
      <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.areaShape')}</span><Select value={draft.shape} onValueChange={v => set({ shape: v as 'circle' | 'rect' })}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.targets.ariaAreaShape')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="circle">{t('drawWs.targets.circle')}</SelectItem>
          <SelectItem value="rect">{t('drawWs.targets.rectangle')}</SelectItem>
        </SelectContent>
      </Select></label>
      {draft.shape === 'circle'
        ? <label className={FIELD} style={TARGET_FIELD}><span>Ø (mm)</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaAreaDiam')} type="number" min={0} step="any" value={draft.d} onChange={e => set({ d: e.target.value })} /></label>
        : <>
          <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.widthMm')}</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaAreaWidth')} type="number" min={0} step="any" value={draft.w} onChange={e => set({ w: e.target.value })} /></label>
          <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.heightMm')}</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaAreaHeight')} type="number" min={0} step="any" value={draft.h} onChange={e => set({ h: e.target.value })} /></label>
        </>}
    </>}
    {draft.kind === 'point' && <Collapsible className="text-[11px]" style={TARGET_WRAP}>
      <CollapsibleTrigger className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground" style={TARGET_WRAP}>{t('drawWs.targets.details')}</CollapsibleTrigger>
      <CollapsibleContent><label className="flex items-center gap-1.5"><Checkbox aria-label={t('drawWs.targets.ariaNewMoveable')} checked={draft.moveable} onCheckedChange={checked => set({ moveable: checked })} />{t('drawWs.targets.moveableSymbol')}</label></CollapsibleContent>
    </Collapsible>}
    <Button variant="outline" size="sm" aria-label={t('drawWs.targets.ariaAdd')} disabled={!views || rows.length >= 200} onClick={onAdd}>{draft.kind === 'point' ? t('drawWs.targets.addPoint') : draft.kind === 'line' ? t('drawWs.targets.addLine') : t('drawWs.targets.addArea')}</Button>
    {choices.length > 0 && <div role="group" aria-label={t('drawWs.targets.ariaChoices')}>
      <p className="text-[11px]">{t('drawWs.targets.chooseEdgePrompt')}</p>
      {choices.map((target, i) => {
        const current = views && resolveDatumTarget(views[target.view], target);
        const projection = views?.[target.view], edge = projection?.edges.find(e => e.name === target.point?.edge);
        const ends = edge?.ends;
        const direction = projection && ends ? (() => {
          const a = inView(projection, ends[0]), b = inView(projection, ends[1]);
          return Math.abs(a[1] - b[1]) < 1e-6 ? t('drawWs.targets.dirHorizontal') : Math.abs(a[0] - b[0]) < 1e-6 ? t('drawWs.targets.dirVertical') : t('drawWs.targets.dirSlanted');
        })() : t('drawWs.targets.dirUnavailable');
        const pair = ends?.map(p => `[${p.map(n => Number(n.toFixed(3))).join(', ')}]`).join(' → ');
        return <Button key={i} onMouseEnter={() => onInspect(target)} onMouseLeave={() => onInspect(null)} onFocus={() => onInspect(target)} onBlur={() => onInspect(null)} variant="ghost" size="xs" title={target.point?.edge} className="h-auto max-w-full whitespace-normal text-left" onClick={() => {
        const r = views && resolveDatumTarget(views[target.view], target);
        if (!r) onRefused(t('drawWs.targets.waitDrawing')); else if (!r.ok) onRefused(r.reason); else onChoose(target);
      }}>{t('drawWs.targets.endpointChoice', { index: i + 1, dir: direction, pos: current?.ok ? `${pair} mm` : t('drawWs.targets.posUnavailable') })}</Button>;
      })}
    </div>}
    {rows.map((target, index) => <TargetRow key={`${index}:${target.id}`} target={target} views={views} hidden={hiddenViews.includes(target.view)} conflict={conflicts.has(target)} selected={selected === target.id}
      onSelect={() => onSelect(target.id)} onMove={() => onMove(target)} onReselect={() => onReselect(target)} onRemove={() => onCommit(rows.filter((_, i) => i !== index))}
      onEdit={next => onCommit(rows.map((row, i) => i === index ? next : row))} />)}
    {rows.length > 0 && <Button variant="ghost" size="xs" onClick={() => onCommit([])}>{t('drawWs.targets.clear')}</Button>}
    </CollapsibleContent>
  </Collapsible>;
}

function TargetRow({ target, views, hidden, conflict, selected, onSelect, onMove, onReselect, onRemove, onEdit }: {
  target: DrawingDatumTarget; views: DrawingViews | null; hidden: boolean; conflict: boolean; selected: boolean; onSelect(): void; onMove(): void; onReselect(): void; onRemove(): void; onEdit(target: DrawingDatumTarget): boolean;
}) {
  const t = useStudioT();
  const [draft, setDraft] = useState<{ letter: string; number: string; d: string; w: string; h: string } | null>(null);
  useEffect(() => { setDraft(null); }, [target]);
  const resolved = views && resolveDatumTarget(views[target.view], target);
  const kind = target.kind ?? 'point', size = datumTargetSizeText(target);
  const label = `${target.letter}${target.number}`;
  const fields = (): { letter: string; number: string; d: string; w: string; h: string } => draft ?? { letter: target.letter, number: String(target.number), d: target.kind === 'area' && target.area.shape === 'circle' ? String(target.area.d) : '', w: target.kind === 'area' && target.area.shape === 'rect' ? String(target.area.w) : '', h: target.kind === 'area' && target.area.shape === 'rect' ? String(target.area.h) : '' };
  const at = (p: readonly number[]) => `[${p.join(', ')}]`;
  // A saved row from before the strict rules is kept as it is; changing it would hit the strict authoring check, so say what to repair first.
  const legacy = target.point && (!target.point.endpoint ? t('drawWs.targets.legacyNoEndpoint') : target.number > 99 ? t('drawWs.targets.legacyNumberAbove') : null);
  return <div className={selected ? 'dw-dim sel' : 'dw-dim'} style={{ ...TARGET_WRAP, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignItems: 'stretch', width: '100%', boxSizing: 'border-box' }}>
    <Button variant="ghost" size="xs" style={{ ...TARGET_ACTION, justifyContent: 'flex-start', textAlign: 'left' }} data-target-id={target.id} aria-pressed={selected} onClick={onSelect}>{t('drawWs.targets.rowLabel', { label, view: target.view, kind: `${kind}${size ? ` ${size}` : ''}` })}</Button>
    <div className="text-[11px]" role="status" style={TARGET_WRAP}>{conflict ? t('drawWs.targets.statusDuplicate') : !resolved ? t('drawWs.targets.statusNotReady') : resolved.ok ? (target.kind === 'line' ? t('drawWs.targets.statusLine', { from: at(target.line.from), to: at(target.line.to) }) : target.kind === 'area' ? t('drawWs.targets.statusArea', { shape: target.area.shape === 'circle' ? t('drawWs.targets.circle') : t('drawWs.targets.rectangle'), size: size ?? '', at: at(target.area.at) }) : t('drawWs.targets.statusPoint', { at: resolved.at.join(', ') })) : resolved.reason}</div>
    {hidden && <div className="text-[11px]" style={TARGET_WRAP}>{t('drawWs.targets.hiddenNotice')}</div>}
    <Collapsible className="text-[11px]" style={TARGET_WRAP}>
      <CollapsibleTrigger className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground" style={TARGET_WRAP}>{t('drawWs.targets.refDetails')}</CollapsibleTrigger>
      <CollapsibleContent>
      {target.point && <>
        <div className="break-all">{t('drawWs.targets.edge', { edge: target.point.edge })}</div>
        <div>{t('drawWs.targets.endpointIdentity', { id: target.point.endpoint ?? t('drawWs.targets.notRecorded') })}</div>
        <div>{t('drawWs.targets.savedHint', { near: target.point.near.join(', ') })}</div>
        {target.point.was !== undefined && <div>{t('drawWs.targets.needsConfirm', { was: target.point.was })}</div>}
        {legacy
          ? <div role="status">{t('drawWs.targets.moveableBlocked', { reason: legacy })}</div>
          : <label className="flex items-center gap-1.5"><Checkbox aria-label={t('drawWs.targets.ariaMoveable', { label })} checked={!!target.moveable} onCheckedChange={checked => onEdit(setMoveable(target, checked))} />{t('drawWs.targets.moveableSymbol')}</label>}
      </>}
      <div>{t('drawWs.targets.symbolPos', { place: target.place.join(', ') })}</div>
      {conflict && <div>DATUM_TARGET_DUPLICATE</div>}
      {resolved && !resolved.ok && <div>{resolved.code}</div>}
      </CollapsibleContent>
    </Collapsible>
    <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.letter')}</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaLetter', { label })} value={fields().letter} maxLength={1}
      onChange={e => setDraft({ ...fields(), letter: e.target.value.toUpperCase() })} /></label>
    <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.number')}</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaNumber', { label })} type="number" min={1} step={1} value={fields().number}
      onChange={e => setDraft({ ...fields(), number: e.target.value })} /></label>
    {target.kind === 'area' && (target.area.shape === 'circle'
      ? <label className={FIELD} style={TARGET_FIELD}><span>Ø (mm)</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaDiameter', { label })} type="number" min={0} step="any" value={fields().d} onChange={e => setDraft({ ...fields(), d: e.target.value })} /></label>
      : <>
        <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.width')}</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaWidth', { label })} type="number" min={0} step="any" value={fields().w} onChange={e => setDraft({ ...fields(), w: e.target.value })} /></label>
        <label className={FIELD} style={TARGET_FIELD}><span>{t('drawWs.targets.height')}</span><Input className={CONTROL} style={TARGET_INPUT} aria-label={t('drawWs.targets.ariaHeight', { label })} type="number" min={0} step="any" value={fields().h} onChange={e => setDraft({ ...fields(), h: e.target.value })} /></label>
      </>)}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0, maxWidth: '100%' }}>
      <Button variant="ghost" size="xs" style={TARGET_ACTION} disabled={!draft} onClick={() => {
        if (draft && onEdit(relabelled(target, draft))) setDraft(null);
      }}>{t('drawWs.targets.applyLabel')}</Button>
      <Button variant="ghost" size="xs" style={TARGET_ACTION} disabled={hidden || conflict || !resolved?.ok} onClick={onMove}>{t('drawWs.targets.moveSymbol')}</Button>
      {kind === 'point' && <Button variant="ghost" size="xs" style={TARGET_ACTION} aria-label={t('drawWs.targets.ariaReselect', { label })} disabled={!views || conflict} onClick={onReselect}>{t('drawWs.targets.reselect')}</Button>}
      <Button variant="ghost" size="xs" style={TARGET_ACTION} aria-label={t('drawWs.targets.ariaRemove', { label })} onClick={onRemove}>{t('drawWs.targets.remove')}</Button>
    </div>
  </div>;
}

/** The row with its letter, number and (an area's) size as typed; a size that is not a number reaches the refusal as NaN. */
function relabelled(target: DrawingDatumTarget, draft: { letter: string; number: string; d: string; w: string; h: string }): DrawingDatumTarget {
  const number = draft.number.trim() ? Number(draft.number) : NaN, size = (v: string) => v.trim() ? Number(v) : NaN;
  if (target.kind !== 'area') return { ...target, letter: draft.letter, number };
  return { ...target, letter: draft.letter, number, area: target.area.shape === 'circle' ? { ...target.area, d: size(draft.d) } : { ...target.area, w: size(draft.w), h: size(draft.h) } };
}
function setMoveable(target: DrawingDatumTarget, on: boolean): DrawingDatumTarget {
  if (target.kind === 'line' || target.kind === 'area') return target;
  const next = { ...target }; delete next.moveable;
  return on ? { ...next, moveable: true } : next;
}
