import { fmt } from '@barocss/cad-model/doc';
import { linearSpanSpacing } from '@barocss/cad-model/engine/linearSpanPattern';
import { useStudioT } from '../i18n/StudioLocaleContext';

export function LinearSpanSpacing({ span, count }: { span: number; count: number }) {
  const t = useStudioT();
  const spacingLabel = t('hud.field.spacing');
  const result = linearSpanSpacing(span, count);
  const pitch = 'spacing' in result ? result.spacing : undefined;
  const label = pitch === undefined ? '—' : `${pitch < 0.005 ? pitch.toPrecision(3) : fmt(pitch)} mm`;
  return <div className="field"><span>{spacingLabel}</span><output aria-label={spacingLabel}>{label}</output></div>;
}
