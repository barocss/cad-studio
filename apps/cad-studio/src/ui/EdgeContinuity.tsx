import { useLayoutEffect, useRef, useState } from 'react';
import type { ContinuityEdge, ContinuityReply, ContinuityRequest } from '@barocss/cad-model/engine/edgeContinuity';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

import { continuityAngleLabel } from './continuityAngleLabel';

type Result = Extract<ContinuityReply, { measurement: unknown }>['measurement'];

const REFUSAL_I18N: Record<Extract<Result, { status: 'unsupported' }>['reason'], StudioI18nKey> = {
  'edge-not-found': 'continuity.refusal.edgeNotFound',
  'invalid-incidence': 'continuity.refusal.invalidIncidence',
  'same-face-seam': 'continuity.refusal.sameFaceSeam',
  'faceted-geometry': 'continuity.refusal.facetedGeometry',
  'missing-pcurve': 'continuity.refusal.missingPcurve',
  'binding-mismatch': 'continuity.refusal.bindingMismatch',
  'derivative-unavailable': 'continuity.refusal.derivativeUnavailable',
};

function EdgeContinuityRead({ picked, selectedDisplayEdge = false, location, read }: {
  picked: Extract<ContinuityRequest, { kind: 'list' }>['picked'];
  selectedDisplayEdge?: boolean;
  location?: { choose(edgeId: string): void; error?: string };
  read(input: ContinuityRequest): Promise<ContinuityReply>;
}) {
  const [edges, setEdges] = useState<ContinuityEdge[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const live = useRef(false);
  const edgeSelect = useRef<HTMLSelectElement>(null);
  const resultStatus = useRef<HTMLDivElement>(null);
  const inspectButton = useRef<HTMLButtonElement>(null);
  const focusList = useRef(false);
  useLayoutEffect(() => {
    if (pending || !focusList.current) return;
    focusList.current = false;
    // Disabling the initiating button can send focus to body. Do not steal it from another control.
    if (document.activeElement === document.body || document.activeElement === inspectButton.current) {
      if (edges?.length) edgeSelect.current?.focus();
      else if (edges?.length === 0) resultStatus.current?.focus();
    }
  }, [edges, pending]);
  useLayoutEffect(() => {
    if (!pending && result?.status === 'unsupported'
      && (document.activeElement === document.body || document.activeElement === inspectButton.current)) {
      edgeSelect.current?.focus();
    }
  }, [pending, result]);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const t = useStudioT();
  async function measure(edgeId: string) {
    location?.choose(edgeId);
    const reply = await read({ kind: 'measure', edgeId, curvature: true });
    if (!live.current) return;
    if ('measurement' in reply) setResult(reply.measurement);
    else setError('error' in reply ? reply.error : t('continuity.error.measureFailed'));
  }
  async function inspect(keyboard: boolean) {
    focusList.current = keyboard && !edges;
    setPending(true);
    setResult(null);
    setError('');
    try {
      if (edges) {
        if (chosen) await measure(chosen);
        return;
      }
      const reply = await read({ kind: 'list', picked });
      if (!live.current) return;
      if (!('edges' in reply)) {
        setError('error' in reply ? reply.error : t('continuity.error.edgesUnavailable'));
        return;
      }
      setEdges(reply.edges);
      if (!reply.edges.length) {
        setError(t('continuity.error.noNativeJoints'));
        return;
      }
      if (reply.selected) {
        setChosen(reply.selected);
        await measure(reply.selected);
      } else if (picked) setError(t('continuity.error.selectedUnavailable'));
    } catch (cause) {
      if (live.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (live.current) setPending(false);
    }
  }
  return <details className="insp-accordion body-inertia mt-1.5" onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
    <summary>{t('inspector.edgeContinuity.title')}</summary>
    <section aria-label={t('inspector.edgeContinuity.title')} className="insp-accordion-body space-y-1.5">
      {selectedDisplayEdge && !picked && <div className="empty" data-continuity-scope>
        {t('continuity.scopeDisplayEdge')}
      </div>}
      {edges && edges.length > 0 && <div className="empty" data-continuity-list-scope>
        {t('continuity.scopeListNotice')}
      </div>}
      {edges && edges.length > 0 && <NativeSelect ref={edgeSelect} aria-label={t('continuity.nativeSharedEdgeAria')} value={chosen} disabled={pending}
        onChange={event => { setChosen(event.target.value); location?.choose(event.target.value); setResult(null); setError(''); }}>
        <option value="">{t('continuity.selectNativeEdge')}</option>
        {edges.map(edge => <option key={edge.id} value={edge.id}>{edge.faces.join(' / ')} · {edge.name}</option>)}
      </NativeSelect>}
      {location?.error && <div className="empty" role="status">{location.error}</div>}
      {edges?.length !== 0 && <Button ref={inspectButton} size="xs" variant="outline" disabled={pending || !!edges && !chosen || result?.status === 'unsupported'} onClick={event => void inspect(event.detail === 0)}>
        {pending ? t('curvature.measuring') : edges ? t('continuity.measureBtn') : picked ? t('continuity.inspectEdgeBtn') : t('continuity.inspectJointsBtn')}
      </Button>}
      <div ref={resultStatus} tabIndex={-1} role="status" aria-label={t('continuity.resultAria')}>
        {error && <div className="empty">{error}</div>}
        {result?.status === 'unsupported' && <div className="empty">
          <div>{result.reason === 'missing-pcurve' ? t('continuity.recovery.missingPcurve') : t('continuity.recovery.generic')}</div>
          <details><summary>{t('continuity.measurementDetail')}</summary>{t(REFUSAL_I18N[result.reason])}</details>
        </div>}
        {result?.status === 'measured' && <>
          <div className="kv"><span>{t('continuity.faceNormalAngle')}</span><b data-continuity-angle title={t('continuity.faceNormalAngleTip')}>{continuityAngleLabel(result.minimumAngleDegrees, result.maximumAngleDegrees)}</b></div>
          {result.curvature?.status === 'measured' && <div className="kv"><span>{t('continuity.crossEdgeCurvatureDiff')}</span>
            <b data-continuity-curvature>{formatValue(result.curvature.maximumDifference)} mm⁻¹</b></div>}
          {result.curvature?.status === 'unavailable' && <div className="empty" data-continuity-curvature-unavailable>
            {result.curvature.reason === 'non-tangent' ? t('continuity.curvatureNeedsTangent') : t('continuity.curvatureUnavailable')}
          </div>}
          <div className="kv"><span>{t('continuity.nativeSamples')}</span><b>{result.sampleCount}</b></div>
        </>}
      </div>
    </section>
  </details>;
}

const formatValue = (value: number): string => String(Number(value.toPrecision(7)));

export function EdgeContinuity({ source, ...props }: Parameters<typeof EdgeContinuityRead>[0] & { source: object }) {
  const [owner, setOwner] = useState({ source, version: 0 });
  if (owner.source !== source) setOwner({ source, version: owner.version + 1 });
  return <EdgeContinuityRead key={owner.version} {...props} />;
}
