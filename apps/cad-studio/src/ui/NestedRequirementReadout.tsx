import { useEffect, useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { requirementEvidenceOf } from '@barocss/cad-model/chat';
import { expectedOf } from '@barocss/cad-model/chat';
import type { Evaluate } from '@barocss/cad-model/chat';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { missingFaceDiagnosis, type FaceDiagnosisSelection } from '../chat/faceDiagnosis';

import { Button } from '@/components/ui/button';
type Report = Awaited<ReturnType<typeof requirementEvidenceOf>>;
type Scope = { doc: StudioDoc; part: string; evaluate: Evaluate };
export type AttachFaceDiagnosis = (selection: FaceDiagnosisSelection) => void;
const mark = { pass: '✓', fail: '✗', unknown: '?' };

export function NestedRequirementReadout({ doc, part, evaluate, onAttachFaceDiagnosis }: Scope & { onAttachFaceDiagnosis?: AttachFaceDiagnosis }) {
  const t = useStudioT();
  const label = {
    pass: t('nestedReq.verdict.pass'),
    fail: t('nestedReq.verdict.fail'),
    unknown: t('nestedReq.verdict.unknown'),
  };
  const scope = useMemo(() => ({ doc, part, evaluate }), [doc, part, evaluate]);
  const [settled, setSettled] = useState<{ scope: Scope; report: Report }>();
  useEffect(() => {
    let active = true;
    void import('../chat/chatToolsRuntime')
      .then(({ requirementEvidenceOf }) => requirementEvidenceOf(scope.doc, scope.part, input => active ? scope.evaluate(input) : Promise.resolve(null)))
      .then(
        report => { if (active) setSettled({ scope, report }); },
        () => { if (active) setSettled({ scope, report: { error: t('nestedReq.checkFailed') } }); },
      );
    return () => { active = false; };
  }, [scope, t]);

  const report = settled?.scope === scope ? settled.report : undefined;
  return <section aria-label={t('nestedReq.sectionAria')}>
    <div className="card-title" style={{ marginTop: 8 }}>{t('nestedReq.heading')}</div>
    {!report ? <div className="kv muted small" role="status">{t('nestedReq.checking')}</div>
      : 'error' in report ? <div className="kv muted small" role="status">{report.error.replace(/^\[OUTPUT_\w+\]\s*/, '')}</div>
      : report.evidence.map(row => {
        const { requirement, result, freshness } = row;
        if (!requirement || result.kind !== 'requirement') return null;
        const current = report.part === part && result.part === part && result.run === report.revision &&
          result.subject === requirement.id && freshness.state === 'current' && !result.late;
        const verified = current && result.status === 'ok';
        const verdict = verified ? result.verdict ?? 'unknown' : 'unknown';
        const unit = 'kind' in requirement.check ? 'mm' : requirement.check.unit, measured = verified && Number.isFinite(result.number)
          ? String(result.number) + (unit ? ' ' + unit : '') : undefined;
        const why = !current ? freshness.unresolved[0]?.message ?? t('nestedReq.stale') : result.why;
        const diagnosis = current && onAttachFaceDiagnosis ? missingFaceDiagnosis(report, row) : undefined;
        return <div className={`req ${verdict} small`} key={requirement.id} role="group" aria-label={t('nestedReq.itemAria', { id: requirement.id })}>
          <div><span className="req-mark" aria-hidden="true">{mark[verdict]}</span><b>{requirement.id}</b> · {label[verdict]}</div>
          <div className="muted">{requirement.source}</div>
          {measured !== undefined && <div>{measured} <span className="muted">{t('nestedReq.want', { expected: expectedOf(requirement.check) })}</span></div>}
          {why && <div className="muted">{why}</div>}
          {diagnosis && <Button type="button" variant="outline" size="xs" onClick={() => onAttachFaceDiagnosis?.(diagnosis)}>{t('nestedReq.attachFaceDiagnosis')}</Button>}
        </div>;
      })}
  </section>;
}
