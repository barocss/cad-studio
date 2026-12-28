import type { CageThickenInput } from '../subd/cageInsetDraft';
import type { CageEditor } from '../subd/useCageEditor';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function CageThickenControls({ editor }: { editor: CageEditor }) {
  const t = useStudioT();
  const draft = editor.thickenDraft;
  if (!draft) return null;
  const { input } = draft;
  return (
    <div className="space-y-2" role="group" aria-label={t('cage.thicken.groupAria')}>
      <label className={FIELD}>
        <span>{t('cage.thicken.thicknessLabel')}</span>
        <input
          className={CONTROL}
          aria-label={t('cage.thicken.thicknessAria')}
          type="number"
          step="0.5"
          min="0.1"
          max="500"
          value={input.thickness}
          onChange={e => editor.previewThicken({ ...input, thickness: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        {(['1', '2', '3', '5'] as const).map(preset => (
          <Button
            key={preset}
            variant="ghost"
            aria-label={t('cage.thicken.presetAria', { preset })}
            onClick={() => editor.previewThicken({ ...input, thickness: preset })}
          >
            {preset} mm
          </Button>
        ))}
      </div>
      <label className={FIELD}>
        <span>{t('cage.thicken.directionLabel')}</span>
        <Select
          value={input.direction}
          onValueChange={v => editor.previewThicken({ ...input, direction: v as CageThickenInput['direction'] })}
        >
          <SelectTrigger className={`${CONTROL} w-full`} aria-label={t('cage.thicken.directionAria')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="outward">{t('cage.thicken.dirOutward')}</SelectItem>
            <SelectItem value="inward">{t('cage.thicken.dirInward')}</SelectItem>
            <SelectItem value="symmetric">{t('cage.thicken.dirSymmetric')}</SelectItem>
          </SelectContent>
        </Select>
      </label>
      <label className="flex items-center gap-2 text-xs">
        <Checkbox
          aria-label={t('cage.thicken.creaseRim')}
          checked={input.creaseRim}
          onCheckedChange={checked => editor.previewThicken({ ...input, creaseRim: checked })}
        />
        {t('cage.thicken.creaseRim')}
      </label>
      <div className="muted small">{t('cage.thicken.help')}</div>
      {draft.error ? (
        <div className="warn" role="status">{draft.error}</div>
      ) : !editor.thickenReady && (
        <div className="muted small" role="status">{editor.loopStatus}</div>
      )}
      <div className="flex gap-1">
        <Button variant="ghost" onClick={editor.cancelThicken}>{t('cage.thicken.cancel')}</Button>
        <Button disabled={!editor.thickenReady} onClick={editor.applyThicken}>{t('cage.thicken.apply')}</Button>
      </div>
    </div>
  );
}
