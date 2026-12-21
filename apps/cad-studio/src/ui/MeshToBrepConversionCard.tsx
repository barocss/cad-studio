import { useState, type Dispatch, type SetStateAction } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { Selection } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InspectorSection } from '@/components/ui/inspector';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  assessMeshBodyBrepConversion,
  convertMeshBodyToEditableBrepDoc,
} from './meshToBrepFlowModel';

export interface MeshToBrepConversionCardProps {
  readonly doc: StudioDoc;
  readonly body: BodyResult;
  readonly disabled?: boolean;
  readonly commit: (next: StudioDoc) => boolean;
  readonly setSelection: Dispatch<SetStateAction<Selection>>;
  readonly onNotify?: (notice: { title: string; hint?: string }) => void;
}

export function MeshToBrepConversionCard({
  doc,
  body,
  disabled = false,
  commit,
  setSelection,
  onNotify,
}: MeshToBrepConversionCardProps) {
  const t = useStudioT();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const assessment = assessMeshBodyBrepConversion(doc, body);

  const handleConvert = () => {
    setErrorMsg(null);
    const outcome = convertMeshBodyToEditableBrepDoc(doc, body);
    if (!outcome.ok) {
      setErrorMsg(t(outcome.failureReasonKey, outcome.failureVars));
      return;
    }
    if (commit(outcome.doc)) {
      setSelection({ faces: [], edges: [], bodies: [outcome.convertedBodyIndex] });
      onNotify?.({
        title: t('meshFlow.convertedTitle'),
        hint: t('meshFlow.convertedHint', {
          analytic: outcome.assessment.analyticFaces,
          error: fmt(Math.round(outcome.assessment.maxFittingErrorMm * 1000) / 1000),
        }),
      });
    }
  };

  const blockedMessage = !assessment.feasible && assessment.failureReasonKey
    ? t(assessment.failureReasonKey, assessment.failureVars)
    : null;

  return (
    <InspectorSection
      className="mb-2 rounded-md border border-primary/35 bg-primary/5 p-2"
      data-mesh-to-brep-card="true"
      data-mesh-to-brep-feasible={assessment.feasible ? 'true' : 'false'}
      title={t('meshFlow.sectionTitle')}
      meta={
        <Badge
          variant={assessment.feasible ? 'secondary' : 'outline'}
          className="font-mono text-[10.5px]"
          data-mesh-to-brep-badge={assessment.feasible ? 'ready' : 'blocked'}
        >
          {t(assessment.feasible ? 'meshFlow.readyBadge' : 'meshFlow.blockedBadge')}
        </Badge>
      }
    >
      <div className="insp-kv-list flex flex-col gap-0.5 text-[12px]">
        <div className="kv" data-mesh-watertight={assessment.watertight ? 'true' : 'false'}>
          <span>{t('meshFlow.watertightLabel')}</span>
          <b>{t(assessment.watertight ? 'meshFlow.watertightYes' : 'meshFlow.watertightNo')}</b>
        </div>
        {assessment.feasible && (
          <>
            <div className="kv" data-mesh-analytic-faces={assessment.analyticFaces}>
              <span>{t('meshFlow.analyticFacesLabel')}</span>
              <b>
                {t('meshFlow.analyticFacesVal', {
                  analytic: assessment.analyticFaces,
                  facets: assessment.facetFaces,
                })}
              </b>
            </div>
            <div className="kv" data-mesh-fitting-error-mm={assessment.maxFittingErrorMm}>
              <span>{t('meshFlow.fitErrorLabel')}</span>
              <b>
                {assessment.estimatedOnly ? '≈ ' : ''}
                {fmt(Math.round(assessment.maxFittingErrorMm * 10000) / 10000)} mm
              </b>
            </div>
          </>
        )}
      </div>

      {(blockedMessage || errorMsg) && (
        <div
          role="alert"
          data-mesh-to-brep-error="true"
          className="mt-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
        >
          {errorMsg ?? blockedMessage}
        </div>
      )}

      <div className="pt-1.5">
        <Button
          type="button"
          size="sm"
          variant={assessment.feasible ? 'default' : 'outline'}
          className="w-full"
          disabled={disabled || !assessment.feasible}
          data-mesh-to-brep-convert-btn="true"
          onClick={handleConvert}
        >
          {t('meshFlow.convertBtn')}
        </Button>
      </div>
    </InspectorSection>
  );
}
