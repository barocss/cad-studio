import { useEffect, useState } from 'react';
import type { Connector } from '@barocss/cad-model/assembly/connectors';
import type { MateFace } from '@barocss/cad-model/assembly';
import { CONTROL, FIELD, TICK } from './panelStyles';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';

/** Options describe a geometry reference; the core remains the authority for their validity. */
export function ConnectorEditor({ label, face, value, onChange }: { label: string; face?: MateFace; value?: Connector; onChange(value: Connector | null): void }) {
  const t = useStudioT();
  const points = face?.kind === 'line' || face?.kind === 'curve' ? ['start', 'mid', 'end'] : face?.kind === 'slot' ? ['centre', 'start', 'mid', 'end'] : face?.kind === 'circle' && face.ends ? ['centre', 'start', 'mid', 'end'] : face?.kind === 'cone' ? ['centre', 'start', 'end', 'apex'] : face?.kind === 'cylinder' ? ['centre', 'start', 'end'] : ['centre'];
  return <fieldset aria-label={`${label} connector`} className="grid gap-1 border-0 p-0">
    <legend className="muted">{t('mate.connector.legend', { label })}</legend>
    <label className="flex items-center gap-2 py-0.5 text-[11px]" data-mate-connector-toggle="true"><Checkbox className={TICK} aria-label={`${label} use connector`} checked={value !== undefined} onCheckedChange={checked => onChange(checked ? {} : null)} /><span>{t('mate.connector.label')}</span></label>
    {value !== undefined && <>
      <label className={FIELD}><span>{t('mate.connector.point')}</span><Select value={value.point || '__default__'} onValueChange={v => { const next = { ...value }; if (v !== '__default__') next.point = v as Connector['point']; else delete next.point; onChange(next); }}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={`${label} connector point`}><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="__default__">{t('mate.connector.default')}</SelectItem>{points.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
      </Select></label>
      {(['X', 'Y', 'Z'] as const).map((axis, k) => <ConnectorNumber key={axis} label={`${label} offset ${axis}`} title={`Offset ${axis}`} value={value.offset?.[k] ?? 0} unit="mm" onChange={n => { const offset: [number, number, number] = [...value.offset ?? [0, 0, 0]]; offset[k] = n; onChange({ ...value, offset }); }} />)}
      <ConnectorNumber label={`${label} connector turn`} title={t('mate.connector.turn')} value={value.turn ?? 0} unit="°" onChange={turn => onChange({ ...value, turn })} />
      <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={`${label} connector flip`} checked={value.flip ?? false} onCheckedChange={checked => onChange({ ...value, flip: checked })} /><span>{t('mate.connector.flipZ')}</span></label>
    </>}
  </fieldset>;
}

function ConnectorNumber({ label, title, value, unit, onChange }: { label: string; title: string; value: number; unit: string; onChange(n: number): void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => { const n = Number(draft); if (draft.trim() && Number.isFinite(n) && n !== value) onChange(n); setDraft(String(value)); };
  return <label className={FIELD}><span>{title}</span><span className="num"><input type="number" step="any" aria-label={label} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} /><em>{unit}</em></span></label>;
}
