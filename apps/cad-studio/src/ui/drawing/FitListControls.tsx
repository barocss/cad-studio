import { useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { readDrawing } from '@barocss/cad-model/drawing';
import type { DrawingSettings, DrawingTable } from '@barocss/cad-model/drawing';
import { addFitList, fitListScopeProblem, moveFitList, removeFitList } from './fitListSettings';
import { AuditDisclosure } from '../AuditDisclosure';
import { InfoTip } from '../InfoTip';
import { cadContractAttrs } from '../cadContract';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../../i18n/StudioLocaleContext';

function Position({ table, settings, onChange }: { table: DrawingTable; settings: DrawingSettings; onChange(next: DrawingSettings): boolean }) {
  const t = useStudioT();
  const [draft, setDraft] = useState<{ owner: DrawingSettings; x: string; y: string } | null>(null);
  const current = draft?.owner === settings ? draft : null;
  const x = current?.x ?? String(table.at?.[0] ?? ''), y = current?.y ?? String(table.at?.[1] ?? '');
  const next = moveFitList(settings, table.id, x, y);
  return <div>
    <div>{table.id}: {table.at ? t('drawWs.fitList.customPosition', { x: table.at[0], y: table.at[1] }) : t('drawWs.fitList.autoPosition')}</div>
    <label> X (mm)<Input aria-label={`Fit list ${table.id} X (mm)`} value={x} onChange={e => setDraft({ owner: settings, x: e.target.value, y })} /></label>
    <label> Y (mm)<Input aria-label={`Fit list ${table.id} Y (mm)`} value={y} onChange={e => setDraft({ owner: settings, x, y: e.target.value })} /></label>
    <Button variant="ghost" disabled={!next || next === settings} onClick={() => { if (next && onChange(next)) setDraft(null); }}>{t('drawWs.fitList.moveBtn', { id: table.id })}</Button>
    <Button variant="ghost" onClick={() => onChange(removeFitList(settings, table.id))}>{t('drawWs.fitList.removeBtn', { id: table.id })}</Button>
  </div>;
}
export function FitListControls({ settings, sourceDoc, onChange }: { settings: DrawingSettings; sourceDoc: StudioDoc; onChange(next: DrawingSettings): boolean }) {
  const t = useStudioT();
  const problem = fitListScopeProblem(readDrawing(sourceDoc.drawing)) ?? (sourceDoc.instances?.length ? t('drawWs.fitList.instancesError') : null), lists = settings.tables?.filter(tbl => tbl.from === 'fits') ?? [];
  return <AuditDisclosure auditId="drawing-fit-lists" kind="disclaimer" ariaLabel={t('drawWs.fitList.ariaSection')} summary={t('drawing.fitLists.summary')} count={lists.length || undefined}>
    <div className="cad-scope-row">
      <Button variant="ghost" disabled={!!problem || !!lists.length} onClick={() => onChange(addFitList(settings))}>{t('drawWs.fitList.addBtn')}</Button>
      <InfoTip
        title={t('drawWs.fitList.helpTitle')}
        desc={t('drawWs.fitList.helpDesc')}
        auditId="drawing-fit-lists-help"
        auditKind="disclaimer"
      />
    </div>
    {problem && <p role="status" {...cadContractAttrs({ status: 'invalid' })}>{problem}</p>}
    {lists.map(tbl => <Position key={tbl.id} table={tbl} settings={settings} onChange={onChange} />)}
  </AuditDisclosure>;
}
