import { CageProportionalControls } from './CageProportionalControls';
import { cageLocalDirection, type CageLocalFrame } from '@barocss/cad-model/subd/cageLocalDirection';
import type { CageEditor } from '../subd/useCageEditor';
import { selectedVertices } from '@barocss/cad-model/subd/cageEdit';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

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
    {(move || rotate) && <label className={FIELD}><span>{move ? t('cage.transform.moveFrame') : t('cage.transform.rotationFrame')}</span><Select disabled={!!input.proportional} value={frame} onValueChange={v => editor.previewTransform({ ...input, frame: v as 'world' | CageLocalFrame })}><SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={move ? t('cage.transform.translationFrameAria') : t('cage.transform.rotationFrame')}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="world">{t('cage.transform.frameWorld')}</SelectItem><SelectItem value="edge">{t('cage.transform.frameEdge')}</SelectItem><SelectItem value="face">{t('cage.transform.frameFace')}</SelectItem><SelectItem value="face-u">{t('cage.transform.frameFaceU')}</SelectItem><SelectItem value="face-v">{t('cage.transform.frameFaceV')}</SelectItem></SelectContent></Select></label>}
    {move && <CageProportionalControls editor={editor} />}
    {(move || rotate) && frame !== 'world' && <div className="muted small">{frame === 'edge' ? t('cage.transform.localEdgeNote') : frame === 'face' ? t('cage.transform.localFaceNote') : t('cage.transform.localUvNote')} {t('cage.transform.localFixedNote')}</div>}
    {direction && <div className="muted small" aria-label={move ? t('cage.transform.unitDirAriaMove') : t('cage.transform.unitDirAriaRotate')}>{t('cage.transform.unitDir', { coords: direction.map(v => Number(v.toFixed(4))).join(', ') })}</div>}
    {((rotate || move) && frame === 'world') && <label className={FIELD}><span>{t('cage.transform.worldAxis')}</span><Select value={String(input.axis)} onValueChange={v => editor.previewTransform({ ...input, axis: Number(v) as 0 | 1 | 2 })}><SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={move ? t('cage.transform.worldAxisAriaMove') : t('cage.transform.worldAxisAriaRotate')}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="0">X</SelectItem><SelectItem value="1">Y</SelectItem><SelectItem value="2">Z</SelectItem></SelectContent></Select></label>}
    <label className={FIELD}><span>{move ? t('cage.transform.distanceLabel') : rotate ? t('cage.transform.angleLabel') : t('cage.transform.scaleLabel')}</span><input className={CONTROL} aria-label={move ? t('cage.transform.distanceAria') : rotate ? t('cage.transform.angleAria') : t('cage.transform.scaleAria')} type="number" step={move || rotate ? '1' : '0.05'} value={input.value} onChange={e => editor.previewTransform({ ...input, value: e.target.value })} /></label>
    {!move && <label className={FIELD}><span>{t('cage.transform.pivotLabel')}</span><Select value={input.pivot} onValueChange={v => editor.previewTransform({ ...input, pivot: v as 'centre' | 'vertex' })}><SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('cage.transform.pivotAria')}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="centre">{t('cage.transform.pivotCentre')}</SelectItem><SelectItem value="vertex">{t('cage.transform.pivotVertex')}</SelectItem></SelectContent></Select></label>}
    {!move && input.pivot === 'vertex' && <label className={FIELD}><span>{t('cage.transform.vertexIdLabel')}</span><input className={CONTROL} aria-label={t('cage.transform.vertexIdAria')} type="number" step="1" min="0" value={input.vertex} onChange={e => editor.previewTransform({ ...input, vertex: e.target.value })} /></label>}
    <div className="muted small">{t('cage.transform.pickedVertices', { ids: selectedVertices(draft.base).join(', ') })}</div>
    {draft.pivot && <div className="muted small" aria-label={t('cage.transform.pivotCoordsAria')}>{t('cage.transform.pivotCoords', { coords: draft.pivot.map(v => Number(v.toFixed(3))).join(', ') })}</div>}
    {draft.base.mirror && <div className="muted small">{t('cage.transform.mirrorNote')}</div>}
    {draft.error ? <div className="warn" role="status">{draft.error}</div> : !editor.transformReady && <div className="muted small" role="status">{editor.loopStatus}</div>}
    <div className="flex gap-1"><Button variant="ghost" onClick={editor.cancelTransform}>{t('cage.transform.cancel')}</Button><Button disabled={!editor.transformReady} onClick={editor.applyTransform}>{t('cage.transform.apply')}</Button></div>
  </div>;
}
