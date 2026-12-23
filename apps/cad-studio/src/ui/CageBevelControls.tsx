import type { CageEditor } from '../subd/useCageEditor';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';

export function CageBevelControls({ editor }: { editor: CageEditor }) {
  const t = useStudioT();
  const draft = editor.bevelDraft;
  if (!draft) return null;
  const count = draft.base.sel.edges.length;
  return (
    <div className="space-y-2" role="group" aria-label={count > 1 ? t('cage.bevel.groupEdges') : t('cage.bevel.groupEdge')}>
      <label className={FIELD}>
        <span>{t('cage.bevel.ratioLabel')}</span>
        <input
          className={CONTROL}
          aria-label={t('cage.bevel.ratioAria')}
          type="number"
          step="0.05"
          min="0.05"
          max="0.45"
          value={draft.value}
          onChange={e => editor.previewBevel(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        {(['0.15', '0.25', '0.35'] as const).map(preset => (
          <Button key={preset} variant="ghost" aria-label={t('cage.bevel.presetAria', { preset })} onClick={() => editor.previewBevel(preset)}>
            {preset}
          </Button>
        ))}
      </div>
      <div className="muted small">{t('cage.bevel.help')}</div>
      {draft.error ? (
        <div className="warn" role="status">{draft.error}</div>
      ) : !editor.bevelReady && (
        <div className="muted small" role="status">{editor.loopStatus}</div>
      )}
      <div className="flex gap-1">
        <Button variant="ghost" onClick={editor.cancelBevel}>{t('cage.bevel.cancel')}</Button>
        <Button disabled={!editor.bevelReady} onClick={editor.applyBevel}>{t('cage.bevel.apply')}</Button>
      </div>
    </div>
  );
}
