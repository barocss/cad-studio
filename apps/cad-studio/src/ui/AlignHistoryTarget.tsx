import { useEffect, useState } from 'react';
import type { AlignNode } from '@barocss/cad-model/doc';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type Target = AlignNode['target'];
export type AlignTargetOption = { target: Target; bodyName: string; hidden?: true };
const keyOf = (target: Target) => 'plane' in target ? JSON.stringify(['plane', target.plane]) : JSON.stringify([target.feature, target.face, target.axis, target.sign]);
const labelOf = (target: Target, bodyName: string) => 'plane' in target ? (bodyName || `Construction plane #${target.plane + 1}`) : (bodyName ? `${bodyName} · ${target.face}` : target.face);

export function AlignHistoryTarget({ value, disabled, read, onChange }: {
  value: Target;
  disabled: boolean;
  read(): Promise<AlignTargetOption[]>;
  onChange(target: Target): void;
}) {
  const [options, setOptions] = useState<AlignTargetOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void read().then(targets => { if (current) { setOptions(targets); setFailed(false); } },
      () => { if (current) { setOptions([]); setFailed(true); } });
    return () => { current = false; };
  }, [read]);
  const key = keyOf(value);
  const current = options?.find(({ target }) => keyOf(target) === key);
  const available = options?.filter(option => !option.hidden) ?? [];
  const choices = current && !current.hidden ? available : [current ?? { target: value, bodyName: '' }, ...available];
  return <div className="field">
    <span>Target face</span>
    <Select disabled={disabled || !available.length} value={key} onValueChange={v => {
      const next = available.find(({ target }) => keyOf(target) === v);
      if (next) onChange(next.target);
    }}>
      <SelectTrigger aria-label="Target face" className="h-7 w-full text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map(({ target, bodyName, hidden }) => <SelectItem key={keyOf(target)} value={keyOf(target)} disabled={hidden}>
          {labelOf(target, bodyName)}
        </SelectItem>)}
      </SelectContent>
    </Select>
    {current && (
      <div className="col-start-2 min-w-0 [overflow-wrap:anywhere]" role="group" aria-label="Current Align target">
        <div>{current.bodyName}</div>
        <div><span>{'plane' in value ? `Construction plane #${value.plane + 1}` : value.face}</span>{current.hidden && <> · <span>Hidden</span></>}</div>
      </div>
    )}
    {failed && <span className="muted small col-span-2">The preceding model could not be evaluated.</span>}
  </div>;
}
