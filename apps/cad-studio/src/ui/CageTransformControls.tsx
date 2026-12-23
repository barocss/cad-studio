import { CageProportionalControls } from './CageProportionalControls';
import { cageLocalDirection, type CageLocalFrame } from '@barocss/cad-model/subd/cageLocalDirection';
import type { CageEditor } from '../subd/useCageEditor';
import { selectedVertices } from '@barocss/cad-model/subd/cageEdit';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';

export function CageTransformControls({ editor }: { editor: CageEditor }) {
  const t = useStudioT();
  const draft = editor.transformDraft;
  if (!draft) return null;
  const input = draft.input, rotate = input.kind === 'rotate', move = input.kind === 'move';
  const frame = input.frame ?? 'world';
  let direction: readonly number[] | null = null;
  if ((move || rotate) && frame !== 'world') { try { direction = cageLocalDirection(draft.base, frame); } catch { /* The draft error below explains the refusal. */ } }
  return <div className="space-y-2" role="group" aria-label={t('cage.transform.groupAria')}>
    <div className="muted small">{move ? t('cage.transform.summaryMove') : rotate ? t('cage.transform.summaryRotate') : t('cage.transform.summaryScale')} {input.proportional ? t('cage.transform.scopeProportional') : t('cage.transform.scopePicked')} {t('cage.transform.originalCoordsNote')}</div>
    {(move || rotate) && <label className={FIELD}><span>{move ? t('cage.transform.moveFrame') : t('cage.transform.rotationFrame')}</span><NativeSelect className={CONTROL} aria-label={move ? t('cage.transform.translationFrameAria') : t('cage.transform.rotationFrame')} disabled={!!input.proportional} value={frame} onChange={e => editor.previewTransform({ ...input, frame: e.target.value as 'world' | CageLocalFrame })}><option value="world">{t('cage.transform.frameWorld')}</option><option value="edge">{t('cage.transform.frameEdge')}</option><option value="face">{t('cage.transform.frameFace')}</option><option value="face-u">{t('cage.transform.frameFaceU')}</option><option value="face-v">{t('cage.transform.frameFaceV')}</option></NativeSelect></label>}
    {move && <CageProportionalControls editor={editor} />}
    {(move || rotate) && frame !== 'world' && <div className="muted small">{frame === 'edge' ? t('cage.transform.localEdgeNote') : frame === 'face' ? t('cage.transform.localFaceNote') : t('cage.transform.localUvNote')} {t('cage.transform.localFixedNote')}</div>}
    {direction && <div className="muted small" aria-label={move ? t('cage.transform.unitDirAriaMove') : t('cage.transform.unitDirAriaRotate')}>{t('cage.transform.unitDir', { coords: direction.map(v => Number(v.toFixed(4))).join(', ') })}</div>}
    {((rotate || move) && frame === 'world') && <label className={FIELD}><span>{t('cage.transform.worldAxis')}</span><NativeSelect className={CONTROL} aria-label={move ? t('cage.transform.worldAxisAriaMove') : t('cage.transform.worldAxisAriaRotate')} value={input.axis} onChange={e => editor.previewTransform({ ...input, axis: Number(e.target.value) as 0 | 1 | 2 })}><option value="0">X</option><option value="1">Y</option><option value="2">Z</option></NativeSelect></label>}
    <label className={FIELD}><span>{move ? t('cage.transform.distanceLabel') : rotate ? t('cage.transform.angleLabel') : t('cage.transform.scaleLabel')}</span><input className={CONTROL} aria-label={move ? t('cage.transform.distanceAria') : rotate ? t('cage.transform.angleAria') : t('cage.transform.scaleAria')} type="number" step={move || rotate ? '1' : '0.05'} value={input.value} onChange={e => editor.previewTransform({ ...input, value: e.target.value })} /></label>
    {!move && <label className={FIELD}><span>{t('cage.transform.pivotLabel')}</span><NativeSelect className={CONTROL} aria-label={t('cage.transform.pivotAria')} value={input.pivot} onChange={e => editor.previewTransform({ ...input, pivot: e.target.value as 'centre' | 'vertex' })}><option value="centre">{t('cage.transform.pivotCentre')}</option><option value="vertex">{t('cage.transform.pivotVertex')}</option></NativeSelect></label>}
    {!move && input.pivot === 'vertex' && <label className={FIELD}><span>{t('cage.transform.vertexIdLabel')}</span><input className={CONTROL} aria-label={t('cage.transform.vertexIdAria')} type="number" step="1" min="0" value={input.vertex} onChange={e => editor.previewTransform({ ...input, vertex: e.target.value })} /></label>}
    <div className="muted small">{t('cage.transform.pickedVertices', { ids: selectedVertices(draft.base).join(', ') })}</div>
    {draft.pivot && <div className="muted small" aria-label={t('cage.transform.pivotCoordsAria')}>{t('cage.transform.pivotCoords', { coords: draft.pivot.map(v => Number(v.toFixed(3))).join(', ') })}</div>}
    {draft.base.mirror && <div className="muted small">{t('cage.transform.mirrorNote')}</div>}
    {draft.error ? <div className="warn" role="status">{draft.error}</div> : !editor.transformReady && <div className="muted small" role="status">{editor.loopStatus}</div>}
    <div className="flex gap-1"><Button variant="ghost" onClick={editor.cancelTransform}>{t('cage.transform.cancel')}</Button><Button disabled={!editor.transformReady} onClick={editor.applyTransform}>{t('cage.transform.apply')}</Button></div>
  </div>;
}
