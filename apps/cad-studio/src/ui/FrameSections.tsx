// The section library (FRc, O117): the person's own rows of frame sections — by their dimensions, each with where its
// sizes come from or flagged as an estimate (none is built in, D122) — added, edited, removed (a row a frame uses
// stays) or loaded from a file. A frame or member takes a row as its section; an edited row moves every frame on it.
import { useState } from 'react';
import type { FrameSectionRow, InlineSection, StudioDoc } from '@barocss/cad-model/doc';
import { editSections, sectionUses } from '@barocss/cad-model/frames/sections';
import { sectionLabel } from '@barocss/cad-model/doc';
import { isSectionTable, sectionTableRows } from '@barocss/cad-model/frames/sectionTables';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { CONTROL, FIELD, ROW, TICK } from './panelStyles';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Each kind's dimensions, in the kernel's names, with their i18n keys. */
const KINDS: Record<InlineSection['kind'], readonly (readonly [string, StudioI18nKey])[]> = {
  'rect-tube': [['width', 'frameSections.dim.width'], ['height', 'frameSections.dim.height'], ['wall', 'frameSections.dim.wall'], ['outerRadius', 'frameSections.dim.outerRadius']],
  'round-tube': [['diameter', 'frameSections.dim.diameter'], ['wall', 'frameSections.dim.wall']],
  angle: [['legX', 'frameSections.dim.legX'], ['legY', 'frameSections.dim.legY'], ['thickness', 'frameSections.dim.thickness'], ['rootRadius', 'frameSections.dim.rootRadius'], ['toeRadius', 'frameSections.dim.toeRadius']],
  channel: [['height', 'frameSections.dim.height'], ['width', 'frameSections.dim.width'], ['web', 'frameSections.dim.web'], ['flange', 'frameSections.dim.flange'], ['rootRadius', 'frameSections.dim.rootRadius'], ['toeRadius', 'frameSections.dim.toeRadius'], ['flangeSlope', 'frameSections.dim.flangeSlope']],
  'i-beam': [['height', 'frameSections.dim.height'], ['width', 'frameSections.dim.width'], ['web', 'frameSections.dim.web'], ['flange', 'frameSections.dim.flange'], ['rootRadius', 'frameSections.dim.rootRadius'], ['toeRadius', 'frameSections.dim.toeRadius'], ['flangeSlope', 'frameSections.dim.flangeSlope']],
  tslot: [['size', 'frameSections.dim.size'], ['cells', 'frameSections.dim.cells'], ['openSlots', 'frameSections.dim.openSlots'], ['opening', 'frameSections.dim.opening'], ['lip', 'frameSections.dim.lip'], ['undercut', 'frameSections.dim.undercut'], ['depth', 'frameSections.dim.depth'], ['bore', 'frameSections.dim.bore']],
};
const KIND_LABEL_KEYS: Record<InlineSection['kind'], StudioI18nKey> = {
  'rect-tube': 'frameSections.kind.rect-tube',
  'round-tube': 'frameSections.kind.round-tube',
  angle: 'frameSections.kind.angle',
  channel: 'frameSections.kind.channel',
  'i-beam': 'frameSections.kind.i-beam',
  tslot: 'frameSections.kind.tslot',
};
/** A row being written: `editing` an existing one keeps its id (a new id is a new row). */
interface Draft { id: string; name: string; kind: InlineSection['kind']; dims: Record<string, string>; source: string; estimate: boolean; editing: boolean }
const EMPTY: Draft = { id: '', name: '', kind: 'rect-tube', dims: {}, source: '', estimate: false, editing: false };

/** A draft from a row, to edit it. */
const draftOf = (r: FrameSectionRow): Draft => ({ id: r.id, name: r.name ?? '', kind: r.section.kind, dims: Object.fromEntries(Object.entries(r.section).filter(([k]) => k !== 'kind').map(([k, v]) => [k, String(v)])), source: r.source ?? '', estimate: !!r.estimate, editing: true });
/** The row a draft makes: its kind's dimensions as numbers (an empty one left out, the check says which is needed). */
function rowOf(d: Draft): Record<string, unknown> {
  const section: Record<string, unknown> = { kind: d.kind };
  for (const [k] of KINDS[d.kind]) { const t = d.dims[k]?.trim(); if (t) section[k] = Number(t); }
  if (d.kind === 'tslot' && section.cells === 2) delete section.openSlots;
  return { id: d.id.trim(), ...(d.name.trim() ? { name: d.name.trim() } : {}), section, ...(d.source.trim() ? { source: d.source.trim() } : d.estimate ? { estimate: true } : {}) };
}

export function FrameSections({ doc, onCommit, onError }: { doc: StudioDoc; onCommit(next: StudioDoc): void; onError(title: string, message: string): void }) {
  const t = useStudioT();
  const [draft, setDraft] = useState<Draft | null>(null);
  const rows = doc.frames?.sections ?? [], uses = sectionUses(doc);
  const apply = (add: unknown[], remove: string[] = []) => {
    const r = editSections(doc, add, remove);
    if ('error' in r) { onError(t('frameSections.errorTitle'), r.error); return false; }
    onCommit(r.doc); return true;
  };
  const addFile = async (file: File) => {
    try {
      const j = JSON.parse(await file.text()) as unknown;
      // (R12c.7, D162: a section table — one kind's named sizes — loads as a row a size, checked whole first.)
      if (isSectionTable(j)) { const tr = sectionTableRows(j); if ('error' in tr) onError(t('frameSections.tableRefusedTitle'), tr.error); else apply(tr.rows); return; }
      apply(Array.isArray(j) ? j : [j]);
    }
    catch (cause) { onError(t('frameSections.readFailedTitle'), cause instanceof Error ? cause.message : String(cause)); }
  };
  const set = (patch: Partial<Draft>) => setDraft(d => d && { ...d, ...patch });
  return <section aria-label={t('frameSections.aria')}>
    <div className="card-title" style={{ marginTop: 8 }}>{t('frameSections.heading')}</div>
    {!rows.length && <div className="empty">{t('frameSections.empty')}</div>}
    {rows.map(r => {
      const by = uses.get(r.id) ?? [];
      return <div key={r.id} className={ROW} aria-label={`Section ${r.id}`}>
        <span title={r.source ?? t('frameSections.estimateTitle')}><b>{r.name ?? r.id}</b> <span className="muted small">{sectionLabel(r.section, String)} · {r.source ?? t('frameSections.estimateWord')}{by.length ? ` · ${by.length === 1 ? t('frameSections.featureCountOne') : t('frameSections.featureCountMany', { count: by.length })}` : ''}</span></span>
        <Button variant="ghost" aria-label={`Edit section ${r.id}`} onClick={() => setDraft(draftOf(r))}>{t('frameSections.edit')}</Button>
        <Button variant="ghost" aria-label={`Remove section ${r.id}`} disabled={!!by.length} title={by.length ? t('frameSections.usedByTitle', { features: by.join(', ') }) : t('frameSections.removeTitle')} onClick={() => apply([], [r.id])}><Icon name="delete" small /></Button>
      </div>;
    })}
    {/* (Keyed: the form and the buttons are different elements — the file input never becomes a text field.) */}
    {draft ? <div key="form" className="library" aria-label={t('frameSections.rowAria')}>
      <label className={FIELD}><span>{t('frameSections.id')}</span><Input className={CONTROL} aria-label={t('fs.aria.id')} value={draft.id} disabled={draft.editing} onChange={ev => set({ id: ev.target.value })} /></label>
      <label className={FIELD}><span>{t('frameSections.name')}</span><Input className={CONTROL} aria-label={t('fs.aria.name')} value={draft.name} onChange={ev => set({ name: ev.target.value })} /></label>
      <label className={FIELD}><span>{t('frameSections.kind')}</span><Select value={draft.kind} onValueChange={v => set({ kind: v as InlineSection['kind'] })}>
        <SelectTrigger className={`${CONTROL} w-full`} aria-label={t('fs.aria.kind')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(KINDS) as InlineSection['kind'][]).map(k => <SelectItem key={k} value={k}>{t(KIND_LABEL_KEYS[k])}</SelectItem>)}
        </SelectContent>
      </Select></label>
      {(draft.kind === 'i-beam' || draft.kind === 'channel') && <div className="muted small" id="section-profile-help">
        {draft.kind === 'i-beam' ? t('frameSections.profileHelpIBeam') : t('frameSections.profileHelpChannel')}
      </div>}
      {KINDS[draft.kind].map(([k, labelKey]) => <label key={k} className={FIELD}><span>{t(labelKey)}</span><Input className={CONTROL} aria-label={`Section ${k}`} inputMode="decimal" aria-describedby={draft.kind === 'i-beam' || draft.kind === 'channel' ? 'section-profile-help' : undefined} value={draft.dims[k] ?? ''} onChange={ev => set({ dims: { ...draft.dims, [k]: ev.target.value } })} /></label>)}
      <label className={FIELD}><span>{t('frameSections.source')}</span><Input className={CONTROL} aria-label={t('fs.aria.source')} placeholder={t('frameSections.sourcePlaceholder')} value={draft.source} onChange={ev => set({ source: ev.target.value })} /></label>
      <label className={FIELD}><span>{t('frameSections.estimate')}</span><Checkbox aria-label={t('fs.aria.estimate')} checked={draft.estimate} disabled={!!draft.source.trim()} onCheckedChange={checked => set({ estimate: checked })} /></label>
      <div className="flex flex-wrap gap-1">
        <Button variant="default" aria-label={t('fs.aria.save')} onClick={() => { if (apply([rowOf(draft)])) setDraft(null); }}>{t('frameSections.save')}</Button>
        <Button variant="ghost" aria-label={t('fs.aria.cancel')} onClick={() => setDraft(null)}>{t('frameSections.cancel')}</Button>
      </div>
    </div> : <div key="actions" className="row-actions">
      <Button variant="ghost" aria-label={t('fs.aria.add')} onClick={() => setDraft({ ...EMPTY })}>{t('frameSections.add')}</Button>
      <Button variant="ghost" asChild><label className="file-button">{t('frameSections.addFile')}<input type="file" accept="application/json,.json" aria-label={t('fs.aria.file')} hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
    </div>}
  </section>;
}
