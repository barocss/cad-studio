import type { useDirectFill } from '../app/useDirectFill';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CONTROL, FIELD } from './panelStyles';
import { useStudioT } from '../i18n/StudioLocaleContext';

export function DirectFillPanel({ tool }: { tool: ReturnType<typeof useDirectFill> }) {
  const t = useStudioT();
  if (!tool.picks) return null;
  if (!tool.shown) return <aside className="card props">
    <Button variant="ghost" onClick={() => tool.begin('tangent')}>Tangent Fill</Button>
    <Button variant="ghost" onClick={() => tool.begin('guided')}>Guided Fill</Button>
  </aside>;
  const guided = tool.mode === 'guided', name = guided ? 'Guided Fill' : 'Tangent Fill';
  const sides = tool.picks.curves.filter(curve => curve.id !== tool.seam && curve.id !== tool.guide);
  return <aside className="card props" aria-label={name}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); tool.cancel(); } }}>
    <div className="card-title">{name.toUpperCase()}</div>
    <div className="kv">Adjacent surface <b>{tool.picks.donor.name}</b></div>
    <label className={FIELD}><span>G1 seam</span>
      <Select value={tool.seam || '__none__'} onValueChange={v => tool.setSeam(v === '__none__' ? '' : v)}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label="G1 seam"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">Choose a boundary</SelectItem>
          {tool.picks.curves.map(curve => <SelectItem key={curve.id} value={curve.id}>{curve.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </label>
    {guided && <label className={FIELD}><span>Interior guide</span>
      <Select value={tool.guide || '__none__'} onValueChange={v => tool.setGuide(v === '__none__' ? '' : v)}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label="Interior guide"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">Choose a guide</SelectItem>
          {tool.picks.curves.filter(curve => curve.id !== tool.seam)
            .map(curve => <SelectItem key={curve.id} value={curve.id}>{curve.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </label>}
    {guided && tool.preview.length > 0 && <>
      <div className="kv">G0 boundaries <b>{sides.map(side => side.name).join(', ')}</b></div>
      <p className="muted small">{t('topology.openSurface')}</p>
    </>}
    {tool.error && <p role="alert" className="warn small">{tool.error}</p>}
    <div className="flex flex-wrap gap-1">
      <Button variant="ghost" onClick={tool.cancel}>{t('common.cancel')}</Button>
      <Button size="sm" onClick={tool.apply} disabled={!tool.preview.length}>{t('common.apply')}</Button>
    </div>
  </aside>;
}
