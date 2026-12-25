import { curvatureReadout } from './curvatureReadout';
import { COMB_DENSITIES, type CurvatureCombControls } from '../app/useEdgeCurvature';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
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
      <NativeSelect aria-label={t('curvature.scale')} value={overlay.scale} onChange={event => setScale(Number(event.target.value))}>
        {scales.map(scale => <option key={scale} value={scale}>{scale}</option>)}
      </NativeSelect>
    </label>
      <label className="field"><span>{t('curvature.density')}</span>
        <NativeSelect aria-label={t('curvature.density')} value={overlay.density} onChange={event => {
          const density = COMB_DENSITIES.find(value => String(value) === event.target.value);
          if (density) setDensity(density);
        }}>
          {COMB_DENSITIES.map(density => <option key={density} value={density}>{t('curvature.perSpan', { count: density })}</option>)}
        </NativeSelect>
      </label>
    </>}
  </section>;
}
