import { cageProportionalWeights } from '@barocss/cad-model/subd/cageProportional';
import type { CageEditor } from '../subd/useCageEditor';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Checkbox } from '@/components/ui/checkbox';
export function CageProportionalControls({ editor }: { editor: CageEditor }) {
  const t = useStudioT();
  const draft = editor.transformDraft;
  if (!draft || draft.input.kind !== 'move') return null;
  const input = draft.input, enabled = !!input.proportional;
  let affected: { id: number; weight: number }[] | null = null;
  if (enabled) { try { affected = cageProportionalWeights(draft.base, Number(input.radius)).flatMap((weight, id) => weight > 0 ? [{ id, weight }] : []); } catch { /* Exact error is displayed by the transform preview. */ } }
  return <div className="space-y-1">
    <label className="flex items-center gap-2"><Checkbox aria-label={t('cage.proportional.toggleLabel')} checked={enabled} disabled={draft.base.mode !== 'vertex'} onCheckedChange={checked => editor.previewTransform({ ...input, proportional: checked, radius: input.radius ?? '10', frame: 'world' })} />{t('cage.proportional.toggleLabel')}</label>
    {draft.base.mode !== 'vertex' && <div className="muted small">{t('cage.proportional.needsVertices')}</div>}
    {enabled && <>
      <label className={FIELD}><span>{t('cage.proportional.radiusLabel')}</span><input className={CONTROL} aria-label={t('cage.proportional.radiusAria')} type="number" min="0" step="1" value={input.radius ?? ''} onChange={e => editor.previewTransform({ ...input, radius: e.target.value })} /></label>
      <div className="muted small">{t('cage.proportional.help')}</div>
      {draft.base.mirror && <div className="muted small">{t('cage.proportional.mirrorNote')}</div>}
      {affected && <details className="muted small"><summary aria-label={t('cage.proportional.affectedAria')}>{t('cage.proportional.affectedCount', { count: affected.length })}</summary><div className="max-h-24 overflow-auto" aria-label={t('cage.proportional.weightsAria')}>{affected.map(({ id, weight }) => <div key={id}>v{id}: {Number(weight.toPrecision(5))}</div>)}</div></details>}
    </>}
  </div>;
}
