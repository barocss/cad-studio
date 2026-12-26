import { useStudioT } from '../i18n/StudioLocaleContext';

/** The persisted copy order, not the current Direct geometry selection. */
export function SewSourceList({ names }: { names: readonly string[] }) {
  const t = useStudioT();
  return <details className="panel-details">
    <summary>{t('sew.sources.summary', { count: names.length })}</summary>
    <ol aria-label={t('sew.sources.aria')} style={{ paddingLeft: 24 }}>
      {names.map((name, index) => <li key={index}>{name}</li>)}
    </ol>
    <p className="small muted">{t('sew.sources.note')}</p>
  </details>;
}
