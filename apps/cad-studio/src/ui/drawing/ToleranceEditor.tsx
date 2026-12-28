// The selected dimension's TOLERANCE (O16: split from DrawingWorkspace, on shadcn's components): none, ±, upper / lower, or a fit.
import type { Dispatch, SetStateAction } from 'react';
import type { DrawingDimension, DrawingSettings, Tolerance } from '@barocss/cad-model/drawing';
import { FIELD, CONTROL } from './sheetShared';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../../i18n/StudioLocaleContext';

export function ToleranceEditor({ selDim, settings, tolDraft, setTolDraft, commitDims, setMessage }: {
  selDim: DrawingDimension | undefined; settings: DrawingSettings; tolDraft: Record<string, string>; setTolDraft: Dispatch<SetStateAction<Record<string, string>>>;
  commitDims(dimensions: DrawingDimension[]): void; setMessage(message: string | null): void;
}) {
  const t = useStudioT();
  return <>
        {selDim && selDim.kind !== 'chamfer' && <>
          <div className="card-title" style={{ marginTop: 8 }}>{t('drawWs.tol.heading')}</div>
          <label className={FIELD}><span>{t('drawWs.tol.kind')}</span><Select value={selDim.tol?.kind ?? 'none'} onValueChange={k => {
            const rest = { ...selDim }; delete rest.tol;
            const tol: Tolerance | null = k === 'symmetric' ? { kind: 'symmetric', value: 0.1 } : k === 'deviation' ? { kind: 'deviation', upper: 0.1, lower: 0 } : k === 'fit' ? { kind: 'fit', code: selDim.kind === 'diameter' ? 'H7' : 'h7' } : null;
            setTolDraft({}); commitDims(settings.dimensions.map(d => d.id === selDim.id ? (tol ? { ...rest, tol } : rest) as DrawingDimension : d));
          }}><SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.tol.ariaKind')}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">{t('drawWs.tol.none')}</SelectItem><SelectItem value="symmetric">{t('drawWs.tol.symmetric')}</SelectItem><SelectItem value="deviation">{t('drawWs.tol.deviation')}</SelectItem><SelectItem value="fit">{t('drawWs.tol.fitOption')}</SelectItem></SelectContent></Select></label>
          {selDim.tol && (selDim.tol.kind === 'symmetric' ? [['value', '±']] : selDim.tol.kind === 'deviation' ? [['upper', t('drawWs.tol.upper')], ['lower', t('drawWs.tol.lower')]] : [['code', t('drawWs.tol.fit')]]).map(([key, label]) => {
            const tolRecord = selDim.tol as Record<string, unknown>, shown = tolDraft[key] ?? String(tolRecord[key]);
            const clearDraft = () => setTolDraft(m => { const rest = { ...m }; delete rest[key]; return rest; });
            const apply = () => {
              const raw = tolDraft[key]; if (raw === undefined) return;
              if (key !== 'code' && !raw.trim()) { setMessage(t('drawWs.tol.errEmpty')); clearDraft(); return; }
              const next = { ...tolRecord, [key]: key === 'code' ? raw.trim() : Number(raw) } as Tolerance;
              const ok = next.kind === 'fit' ? /^[A-Za-z]{1,2}\d{1,2}$/.test(next.code) : next.kind === 'symmetric' ? Number.isFinite(next.value) && next.value > 0 : Number.isFinite(next.upper) && Number.isFinite(next.lower) && next.upper >= next.lower;
              if (ok) { setMessage(null); commitDims(settings.dimensions.map(d => d.id === selDim.id ? { ...d, tol: next } as DrawingDimension : d)); }
              else setMessage(next.kind === 'fit' ? t('drawWs.tol.errFit') : next.kind === 'symmetric' ? t('drawWs.tol.errSymmetric') : t('drawWs.tol.errDeviation'));
              clearDraft();
            };
            return <label key={key} className={FIELD}><span>{label}{key !== 'code' && ` (${selDim.kind === 'angle' ? '°' : 'mm'})`}</span><Input className={CONTROL} aria-label={t('drawWs.tol.ariaField', { label })} aria-description={key === 'code' ? undefined : selDim.kind === 'angle' ? t('drawWs.tol.descDegrees') : t('drawWs.tol.descMm')} type={key === 'code' ? 'text' : 'number'} step="any" value={shown}
              onChange={e => setTolDraft(m => ({ ...m, [key]: e.target.value }))} onBlur={apply} onKeyDown={e => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape' && tolDraft[key] !== undefined) {
                  e.stopPropagation();
                  clearDraft();
                }
              }} /></label>;
          })}
        </>}
  </>;
}
