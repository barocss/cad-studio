import { useStudioT } from '../i18n/StudioLocaleContext';

/** Creation and editing state the ownership and reference-point mask in the same terms. */
export function FillPatternHints() {
  const t = useStudioT();
  return <div className="empty small">
    <p>{t('fillPattern.hint.snapshot')}</p>
    <p>{t('fillPattern.hint.region')}</p>
  </div>;
}
