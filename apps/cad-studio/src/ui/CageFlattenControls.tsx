import type { CageFlattenInput } from '../subd/cageInsetDraft';
import type { CageEditor } from '../subd/useCageEditor';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';

export function CageFlattenControls({ editor }: { editor: CageEditor }) {
  const t = useStudioT();
  const draft = editor.flattenDraft;
  if (!draft) return null;
  const { input } = draft;
  return (
    <div className="space-y-2" role="group" aria-label={t('cage.flatten.groupAria')}>
      <div className="flex items-center gap-1" role="group" aria-label={t('cage.flatten.axisGroupAria')}>
        <span className="muted small mr-1">{t('cage.flatten.axisLabel')}</span>
        {(['x', 'y', 'z'] as const).map(axis => (
          <Button
            key={axis}
            variant={input.axis === axis ? 'default' : 'ghost'}
            aria-label={t('cage.flatten.axisAria', { axis: axis.toUpperCase() })}
            aria-pressed={input.axis === axis}
            onClick={() => editor.previewFlatten({ ...input, axis })}
          >
            {axis.toUpperCase()}
          </Button>
        ))}
      </div>
      <label className={FIELD}>
        <span>{t('cage.flatten.targetPlane')}</span>
        <NativeSelect
          className={CONTROL}
          aria-label={t('cage.flatten.targetModeAria')}
          value={input.mode}
          onChange={e => editor.previewFlatten({ ...input, mode: e.target.value as CageFlattenInput['mode'] })}
        >
          <option value="average">{t('cage.flatten.modeAverage')}</option>
          <option value="zero">{t('cage.flatten.modeZero')}</option>
          <option value="custom">{t('cage.flatten.modeCustom')}</option>
        </NativeSelect>
      </label>
      {input.mode === 'custom' && (
        <label className={FIELD}>
          <span>{t('cage.flatten.coordinateLabel', { axis: input.axis.toUpperCase() })}</span>
          <input
            className={CONTROL}
            aria-label={t('cage.flatten.coordinateAria')}
            type="number"
            step="1"
            value={input.coordinate}
            onChange={e => editor.previewFlatten({ ...input, coordinate: e.target.value })}
          />
        </label>
      )}
      <div className="muted small">{t('cage.flatten.help')}</div>
      {draft.error ? (
        <div className="warn" role="status">{draft.error}</div>
      ) : !editor.flattenReady && (
        <div className="muted small" role="status">{editor.loopStatus}</div>
      )}
      <div className="flex gap-1">
        <Button variant="ghost" onClick={editor.cancelFlatten}>{t('cage.flatten.cancel')}</Button>
        <Button disabled={!editor.flattenReady} onClick={editor.applyFlatten}>{t('cage.flatten.apply')}</Button>
      </div>
    </div>
  );
}
