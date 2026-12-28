import { curvatureReadout } from './curvatureReadout';
import { COMB_DENSITIES, type CurvatureCombControls } from '../app/useEdgeCurvature';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';

const scales = [1, 2, 4, 8, 16, 32, 64];

export function EdgeCurvature({ overlay, error, pending, show, clear, setScale, setDensity, kind = 'edge' }: CurvatureCombControls & { kind?: 'edge' | 'curve' }) {
  const t = useStudioT();
  const label = kind === 'edge' ? t('curvature.edgeAria') : t('curvature.curveAria');
  return <section aria-label={label} className="mt-2 space-y-1">
    <Button size="xs" variant="outline" aria-disabled={pending || undefined} aria-busy={pending || undefined} aria-pressed={!!overlay} onClick={() => { if (!pending) { if (overlay) clear(); else void show(); } }}>
      {pending ? t('curvature.measuring') : overlay ? (overlay.measurement.maximum === 0 ? t('curvature.clear') : t('curvature.hide')) : t('curvature.show')}
    </Button>
    <div role="status" aria-label={t('curvature.resultAria', { label })}>
      {error && <div className="empty">{error}</div>}
      {overlay && <div className="kv"><span>{kind === 'edge' ? t('curvature.sampledEdge') : t('curvature.sampledCurve')}</span>
        <b>{curvatureReadout(overlay.measurement.minimum, overlay.measurement.maximum)} mm⁻¹</b></div>}
    </div>
    {overlay && overlay.measurement.maximum > 0 && <><label className="field"><span>{t('curvature.scale')}</span>
      <Select value={String(overlay.scale)} onValueChange={v => setScale(Number(v))}>
        <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('curvature.scale')}><SelectValue /></SelectTrigger>
        <SelectContent>{scales.map(scale => <SelectItem key={scale} value={String(scale)}>{scale}</SelectItem>)}</SelectContent>
      </Select>
    </label>
      <label className="field"><span>{t('curvature.density')}</span>
        <Select value={String(overlay.density)} onValueChange={v => {
          const density = COMB_DENSITIES.find(value => String(value) === v);
          if (density) setDensity(density);
        }}>
          <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('curvature.density')}><SelectValue /></SelectTrigger>
          <SelectContent>{COMB_DENSITIES.map(density => <SelectItem key={density} value={String(density)}>{t('curvature.perSpan', { count: density })}</SelectItem>)}</SelectContent>
        </Select>
      </label>
    </>}
  </section>;
}
