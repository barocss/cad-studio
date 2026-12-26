// A row section's empty state: concise 1-line prompt with schema details behind AuditDisclosure.
import type { ReactNode } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { AuditDisclosure } from './AuditDisclosure';
import { InfoTip } from './InfoTip';
import { cadContractAttrs } from './cadContract';

export function RowsEmpty({ none, holds, after }: { none: string; holds: ReactNode; after?: string }) {
  const t = useStudioT();
  const resolvedAfter = after ?? t('parts.rows.empty.noneBuiltIn');
  return (
    <div className="empty" {...cadContractAttrs({ status: 'empty' })}>
      <div className="cad-scope-row">
        <span>{t('parts.rows.empty.loadFilePrompt', { none })}</span>
        {resolvedAfter && <InfoTip title={none} desc={resolvedAfter} auditId="rows-empty-note" />}
      </div>
      <AuditDisclosure auditId="rows-empty-format" kind="scope" summary={t('parts.rows.empty.whatFileHolds')}>
        {holds}
      </AuditDisclosure>
    </div>
  );
}
