import { useMemo } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { noteBaselineStatus } from '../state/noteBaselineStatus';
import { AuditDisclosure } from './AuditDisclosure';
import { cadContractAttrs } from './cadContract';

export function NoteBaselineStatus({ doc }: { doc: StudioDoc }) {
  const t = useStudioT();
  const rows = useMemo(() => noteBaselineStatus(doc), [doc]);
  if (!rows.length) return null;
  const hasIssue = rows.some(row => row.state !== 'matching');
  return <section aria-label={t('noteBaseline.sectionAria')} className="muted small" {...cadContractAttrs({ status: hasIssue ? 'invalid' : 'ready', count: rows.length })}>
    {rows.map(row => <p key={row.id} role="status" {...cadContractAttrs({ status: row.state === 'matching' ? 'ready' : 'invalid' })}>
      {row.id}: {row.state === 'matching' ? t('noteBaseline.matching')
        : row.state === 'changed' ? t('noteBaseline.changed')
          : t('noteBaseline.unverified')}
      {row.details.length > 0 && <> {row.details.join('; ')}.</>}
    </p>)}
    <AuditDisclosure auditId="note-baseline-disclaimer" kind="disclaimer" summary={t('noteBaseline.scopeSummary')}>
      <p className="cad-audit-item">{t('noteBaseline.scopeDisclaimer')}</p>
    </AuditDisclosure>
  </section>;
}
