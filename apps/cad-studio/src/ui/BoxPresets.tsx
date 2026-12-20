import { useState } from 'react';
import type { Values } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { boxDimensions, readBoxPresets, writeBoxPresets, type BoxDimensions, type BoxPreset } from '../app/boxPresets';
import { PRESET_NAME_LIMIT, presetName, samePresetName } from '../app/presetName';
import { browserStore } from './browserStore';
import { useStudioT } from '../i18n/StudioLocaleContext';

const read = () => readBoxPresets(browserStore());
const field = 'h-[26px]! min-w-0 w-full px-1.5! text-xs!';

export function BoxPresets({ values, onUse }: { values: Values; onUse(dimensions: BoxDimensions): boolean }) {
  const t = useStudioT();
  const [stored, setStored] = useState(read);
  const [name, setName] = useState('');
  const [selection, setSelection] = useState('');
  const [message, setMessage] = useState('');
  const presets = stored.ok ? stored.presets : [];
  const selected = presets.find(entry => entry.name === selection);
  const select = (value: string) => { setSelection(value); setMessage(''); };
  const write = (next: BoxPreset[], nextSelection: string) => {
    const result = writeBoxPresets(browserStore(), presets, next);
    if (!result.ok) { setStored(read()); setMessage(result.message); return; }
    setStored(result);
    setName('');
    select(nextSelection);
  };
  return <details className="m-0! text-xs text-[var(--text-2)]"
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
    <summary className="cursor-pointer">{t('hud.boxPresets.title')}</summary>
    <fieldset className="m-0 mt-2 grid min-w-0 gap-1.5 border-0 p-0" aria-label={t('hud.boxPresets.title')} disabled={!stored.ok}>
      <p className="m-0">{t('hud.boxPresets.note')}</p>
      <div className="flex items-center gap-1.5">
        <Select
          value={selected?.name || '__choose__'}
          disabled={!stored.ok}
          onValueChange={v => select(v === '__choose__' ? '' : v)}
        >
          <SelectTrigger size="sm" aria-label={t('hud.boxPresets.title')} className={field}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__choose__">{t('hud.boxPresets.choose')}</SelectItem>
            {presets.map(entry => <SelectItem key={entry.name} value={entry.name}>{entry.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" disabled={!selected} onClick={() => {
          const latest = read();
          setStored(latest);
          const row = latest.ok && latest.presets.find(entry => entry.name === selection);
          if (!row || !selected || JSON.stringify(row) !== JSON.stringify(selected)) {
            setMessage('The selected box preset changed. Choose again.');
          } else setMessage(onUse(row.dimensions) ? '' : 'Finish or clear the linked dimension before using a preset.');
        }}>{t('hud.boxPresets.use')}</Button>
      </div>
      <div className="flex items-center gap-1.5">
        <Input aria-label={t('hud.boxPresets.namePlaceholder')} placeholder={t('hud.boxPresets.namePlaceholder')} className={field} maxLength={PRESET_NAME_LIMIT}
          value={name} onChange={e => { setName(e.currentTarget.value); setMessage(''); }} />
        <Button type="button" variant="outline" size="sm" disabled={!name.trim()} onClick={() => {
          const clean = presetName(name), dimensions = boxDimensions(values);
          if (!clean) { setMessage('Enter a valid preset name.'); return; }
          if (!dimensions) { setMessage('Enter valid box dimensions before saving.'); return; }
          if (presets.some(entry => samePresetName(entry.name, clean))) { setMessage('A box preset already uses this name.'); return; }
          write([...presets, { name: clean, dimensions }], clean);
        }}>{t('hud.boxPresets.save')}</Button>
      </div>
      {selected ? <Button type="button" variant="ghost" size="sm" onClick={() =>
        write(presets.filter(entry => entry !== selected), '')}>{t('hud.boxPresets.delete')}</Button> : null}
    </fieldset>
    {!stored.ok || message ? <p className="hud-error" role="status">{stored.ok ? message : stored.message}</p> : null}
  </details>;
}
