import type { CageEditor } from '../subd/useCageEditor';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';
export function CageInsetControls({ editor }: { editor: CageEditor }) {
  const t = useStudioT();
  const draft = editor.insetDraft;
  if (!draft) return null;
  return <div className="space-y-2" role="group" aria-label={draft.base.sel.faces.length > 1 ? t('cage.inset.groupRegion') : t('cage.inset.groupFace')}>
    <label className={FIELD}><span>{t('cage.inset.distanceLabel')}</span><input className={CONTROL} aria-label={t('cage.inset.distanceAria')} type="number" step="0.1" min="0" value={draft.value} onChange={e => editor.previewInset(e.target.value)} /></label>
    <div className="muted small">{t('cage.inset.help')}</div>
    {draft.error ? <div className="warn" role="status">{draft.error}</div> : !editor.insetReady && <div className="muted small" role="status">{editor.loopStatus}</div>}
    <div className="flex gap-1"><Button variant="ghost" onClick={editor.cancelInset}>{t('cage.inset.cancel')}</Button><Button disabled={!editor.insetReady} onClick={editor.applyInset}>{t('cage.inset.apply')}</Button></div>
  </div>;
}
