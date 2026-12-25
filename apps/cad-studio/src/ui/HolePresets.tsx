import { useMemo, useState } from 'react';
import { listThreadCatalog, lookupThreadCatalog, type Values } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { canUseHolePresets, HOLE_PRESET_NAME_LIMIT, holePresetName, holePresetOptions,
  readHolePresets, sameHolePresetName, writeHolePresets, type HoleOptions, type HolePreset } from '../app/holePresets';
import { HOLE_THREAD_SERIES, THREAD_SERIES_GROUPS } from './tierAPatchHelpers';
import { browserStore } from './browserStore';

const read = () => readHolePresets(browserStore());
const FIELD = 'h-[26px]! min-w-0 w-full px-1.5! text-xs!';

interface Props {
  values: Values;
  onUse(options: HoleOptions): boolean;
  onReset(): boolean;
}

export function HolePresets({ values, onUse, onReset }: Props) {
  const [stored, setStored] = useState(read);
  const [name, setName] = useState('');
  const [selection, setSelection] = useState('');
  const [message, setMessage] = useState('');
  const presets = stored.ok ? stored.presets : [];
  const selected = presets.find(preset => preset.name === selection);
  const allowed = canUseHolePresets(values);

  const save = (next: HolePreset[], nextSelection: string) => {
    const result = writeHolePresets(browserStore(), presets, next);
    if (!result.ok) {
      setStored(read());
      setMessage(result.message);
      return;
    }
    setStored(result);
    setSelection(nextSelection);
    setName(nextSelection);
    setMessage('');
  };
  const currentOptions = () => {
    const options = holePresetOptions(values);
    if (!options) setMessage('Enter valid hole dimensions before saving.');
    return options;
  };
  const changeName = (rename: boolean) => {
    const nextName = holePresetName(name);
    if (!nextName) { setMessage('Enter a valid preset name.'); return; }
    if (presets.some(preset => (!rename || preset !== selected) && sameHolePresetName(preset.name, nextName))) {
      setMessage('A hole preset already uses this name.');
      return;
    }
    if (rename && selected) {
      save(presets.map(preset => preset === selected ? { ...preset, name: nextName } : preset), nextName);
    } else if (!rename) {
      const options = currentOptions();
      if (options) save([...presets, { name: nextName, options }], nextName);
    }
  };
  const useSelected = () => {
    const latest = read();
    setStored(latest);
    if (!latest.ok || !selected) return;
    const current = latest.presets.find(preset => preset.name === selected.name);
    if (!current || JSON.stringify(current) !== JSON.stringify(selected)) {
      setMessage('The selected preset changed. Review it before use.');
      return;
    }
    setMessage(onUse(current.options) ? '' : 'Start Hole again on the current face.');
  };
  const selectPreset = (value: string) => {
    setSelection(value);
    setName(value);
    setMessage('');
  };
  const t = useStudioT();
  const holeCatalog = useMemo(
    () => listThreadCatalog().filter(entry => HOLE_THREAD_SERIES.has(entry.series)),
    [],
  );
  const currentDia = Number(values.d);
  const matchedStd = useMemo(
    () => (Number.isFinite(currentDia)
      ? holeCatalog.find(entry => Math.abs(entry.majorDiameterMM - currentDia) < 1e-4)
      : undefined),
    [currentDia, holeCatalog],
  );

  return <div className="flex flex-col gap-2">
    <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground" data-hud-hole-standard-preset="true">
      <span className="shrink-0">{t('v0523.thread.preset')}</span>
      <Select
        value={matchedStd?.designation || '__none__'}
        onValueChange={v => {
          if (v === '__none__') return;
          const entry = lookupThreadCatalog(v);
          if (!entry) return;
          const base = holePresetOptions(values);
          if (!base) return;
          let nextOpts: HoleOptions;
          if (base.type === 'counterbore') {
            nextOpts = {
              ...base,
              d: entry.majorDiameterMM,
              cd: Math.round(entry.majorDiameterMM * 1.65 * 10) / 10,
              ch: Math.round(entry.majorDiameterMM * 10) / 10,
            };
          } else if (base.type === 'countersink') {
            nextOpts = {
              ...base,
              d: entry.majorDiameterMM,
              csd: Math.round(entry.majorDiameterMM * 2 * 10) / 10,
            };
          } else {
            nextOpts = { ...base, d: entry.majorDiameterMM };
          }
          onUse(nextOpts);
        }}
      >
        <SelectTrigger
          size="sm"
          aria-label={t('v0523.thread.preset')}
          data-thread-preset="hole-create"
          className="h-7 min-w-0 flex-1 max-w-[12.5rem] font-mono text-[12px]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">{t('v0523.thread.none')}</SelectItem>
          {THREAD_SERIES_GROUPS.filter(([series]) => HOLE_THREAD_SERIES.has(series)).map(([series, labelKey]) => {
            const items = holeCatalog.filter(entry => entry.series === series);
            if (!items.length) return null;
            return (
              <SelectGroup key={series}>
                <SelectLabel>{t(labelKey)}</SelectLabel>
                {items.map(entry => (
                  <SelectItem key={entry.designation} value={entry.designation}>
                    {entry.designation}
                  </SelectItem>
                ))}
              </SelectGroup>
            );
          })}
        </SelectContent>
      </Select>
    </div>
    <details className="m-0! text-xs text-[var(--text-2)]"
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
    <summary className="cursor-pointer">{t('hud.holePresets.title')}</summary>
    <fieldset className="m-0 mt-2 grid min-w-0 gap-1.5 border-0 p-0" aria-label="Manage hole presets" disabled={!allowed || !stored.ok}>
      <div className="flex items-center gap-1.5">
        <Select
          value={selected?.name || '__choose__'}
          disabled={!allowed || !stored.ok}
          onValueChange={v => selectPreset(v === '__choose__' ? '' : v)}
        >
          <SelectTrigger size="sm" aria-label={t('hud.holePresets.title')} className={FIELD}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__choose__">{t('hud.holePresets.choose')}</SelectItem>
            {presets.map(preset => <SelectItem key={preset.name} value={preset.name}>{preset.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" size="sm" disabled={!selected} onClick={useSelected}>{t('hud.holePresets.use')}</Button>
      </div>
      <div className="flex items-center gap-1.5">
        <Input aria-label={t('hud.holePresets.namePlaceholder')} placeholder={t('hud.holePresets.namePlaceholder')} className={FIELD} maxLength={HOLE_PRESET_NAME_LIMIT}
          value={name} onChange={event => { setName(event.currentTarget.value); setMessage(''); }} />
        <Button type="button" variant="outline" size="sm" disabled={!name.trim()} onClick={() => changeName(false)}>{t('hud.holePresets.save')}</Button>
      </div>
      {selected ? <div className="flex flex-wrap gap-1.5">
        <Button type="button" variant="ghost" size="sm" disabled={!name.trim() || name.trim() === selected.name}
          onClick={() => changeName(true)}>{t('hud.holePresets.rename')}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => {
          const options = currentOptions();
          if (options) save(presets.map(preset => preset === selected ? { ...preset, options } : preset), selected.name);
        }}>{t('hud.holePresets.update')}</Button>
        <Button type="button" variant="ghost" size="sm"
          onClick={() => save(presets.filter(preset => preset !== selected), '')}>{t('hud.holePresets.delete')}</Button>
      </div> : null}
    </fieldset>
    <Button type="button" variant="ghost" size="sm" disabled={!allowed}
      onClick={() => setMessage(onReset() ? '' : 'Start Hole again on the current face.')}>Reset hole options</Button>
    {!allowed ? <p role="status">Presets require one through, blind, counterbored or countersunk hole.</p>
      : !stored.ok || message ? <p className="hud-error" role="status">{stored.ok ? message : stored.message}</p> : null}
  </details>
  </div>;
}
