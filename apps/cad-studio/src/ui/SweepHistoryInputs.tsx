import { fmt, type ModelNode } from '@barocss/cad-model/doc';
import { sweepRepresentationLabel, sweepPathGeometryLabel } from '@barocss/cad-model/app';
import { resolveSketchDims } from '@barocss/cad-model/sketch';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { sweepPathEndpoints } from '../utils/sweepPathEndpoints';
import { readOpenPathSweepMeta } from '../sketch/openPathSweepBridge';

interface Props {
  sweep: Extract<ModelNode, { kind: 'sweep-curve' }>;
  profile: ModelNode | undefined;
  parameters: Record<string, number>;
}

function profileLabel({ sweep, profile, parameters }: Props, unavailable: string, locale: ReturnType<typeof useStudioLocale>): string {
  if (profile?.kind !== 'sketch' && profile?.kind !== 'driven-sketch') return unavailable;
  const name = formatTreeFeatureLabel(`Sketch ${sweep.sketch + 1}`, locale);
  if (profile.kind !== 'sketch' || (profile.profile !== 'circle' && profile.profile !== 'rectangle')) return name;
  try {
    const resolved = resolveSketchDims(profile, parameters);
    if (resolved.profile === 'circle' && typeof resolved.radius === 'number' && Number.isFinite(resolved.radius)) {
      return `${name} · Ø${fmt(2 * resolved.radius)} mm`;
    }
    if (resolved.profile === 'rectangle') {
      const [left, bottom] = resolved.min, [right, top] = resolved.max;
      if (typeof left === 'number' && typeof bottom === 'number' && typeof right === 'number' && typeof top === 'number'
        && Number.isFinite(right - left) && Number.isFinite(top - bottom)) {
        return `${name} · ${fmt(right - left)} × ${fmt(top - bottom)} mm`;
      }
    }
  } catch {
    return `${name} · ${unavailable}`;
  }
  return name;
}

function pathEnds(path: Props['sweep']['path']) {
  const endpoints = sweepPathEndpoints(path);
  return endpoints ? endpoints.map(point => `${point.map(fmt).join(', ')} mm`) : null;
}

function localizeRepresentationLabel(raw: string, t: ReturnType<typeof useStudioT>): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'faceted') return t('sweepInputs.rep.faceted');
  if (lower === 'analytic') return t('sweepInputs.rep.analytic');
  if (lower === 'exact') return t('sweepInputs.rep.exact');
  return raw;
}

function localizePathGeometryLabel(raw: string, t: ReturnType<typeof useStudioT>): string {
  const nurbsMatch = /^Degree\s+(\d+)\s+NURBS$/i.exec(raw.trim());
  if (nurbsMatch) {
    return t('sweepInputs.degreeNurbs', { degree: nurbsMatch[1] });
  }
  return raw;
}

export function SweepHistoryInputs(props: Props) {
  const { sweep } = props;
  const t = useStudioT();
  const locale = useStudioLocale();
  const ends = pathEnds(sweep.path);
  const meta = readOpenPathSweepMeta(sweep);
  const sourceKind = sweep.routeBundleMember
    ? t('sweepInputs.linkedRoute')
    : meta?.pathSkeleton !== null && meta?.pathSkeleton !== undefined
      ? t('sweepInputs.linkedSkeleton')
      : meta?.pathSketch !== null && meta?.pathSketch !== undefined
        ? t('sweepInputs.linkedSketch')
        : t('sweepInputs.copied');
  const repLabel = localizeRepresentationLabel(sweepRepresentationLabel(sweep.mode, sweep.path), t);
  return <div role="group" aria-label={t('sweepInputs.group')}>
    <div className="field"><span>{t('sweepInputs.profile')}</span><span>{profileLabel(props, t('sweepInputs.unavailable'), locale)}</span></div>
    <div className="field"><span>{t('sweepInputs.path')}</span><span className="min-w-0 break-words" tabIndex={0} title={formatTreeFeatureLabel(sweep.name, locale)} aria-label={`${t('sweepInputs.path')}: ${formatTreeFeatureLabel(sweep.name, locale)}`}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Delete') event.stopPropagation(); }}>{formatTreeFeatureLabel(sweep.name, locale)} · {localizePathGeometryLabel(sweepPathGeometryLabel(sweep.path), t)} · {sourceKind}</span></div>
    <div className="field"><span>{t('sweepInputs.solidRepresentation')}</span><span>{repLabel}</span></div>
    {ends && <>
      <div className="field"><span>{t('sweepInputs.start')}</span><span>{ends[0]}</span></div>
      <div className="field"><span>{t('sweepInputs.end')}</span><span>{ends[1]}</span></div>
    </>}
    {!ends && <div className="field"><span>{t('sweepInputs.endpoints')}</span><span>{t('sweepInputs.unavailable')}</span></div>}
  </div>;
}
