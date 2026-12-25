import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FIELD } from '../ui/panelStyles';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { useCircleFromChord } from './useCircleFromChord';

export function CircleChordControls({ circle }: { circle: ReturnType<typeof useCircleFromChord> }) {
  const t = useStudioT();
  const draft = circle.visible;
  if (!draft) return circle.available ? <Button variant="ghost" data-sketch-action onClick={circle.begin}>{t('sketch.circleChord.button')}</Button> : null;
  return <div role="group" aria-label={t('sketch.circleChord.button')}>
    {!draft.second && <p role="status">{draft.first ? t('sketch.circleChord.pickSecond') : t('sketch.circleChord.pickFirst')}</p>}
    {draft.second && <label className={FIELD}><span>{t('sketch.circleChord.radiusLabel')}</span>
      <Input aria-label="Circle radius" inputMode="decimal" value={draft.radius} onChange={event => circle.setRadius(event.target.value)} />
    </label>}
    {draft.problem && <p role="alert">{draft.problem}</p>}
    {draft.preview?.centers.map((_, index) => <Button key={index} data-sketch-action onClick={() => circle.choose(draft, index)}>
      {t('sketch.circleChord.useCircle', { index: index + 1 })}
    </Button>)}
    <Button variant="ghost" data-sketch-action onClick={circle.cancel}>{t('sketch.circleChord.cancel')}</Button>
  </div>;
}
