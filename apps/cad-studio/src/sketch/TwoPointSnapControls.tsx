import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CONTROL, FIELD } from '../ui/panelStyles';
import type { useTwoPointSnap } from './useTwoPointSnap';

export function TwoPointSnapControls({ snap }: { snap: ReturnType<typeof useTwoPointSnap> }) {
  const { visible: draft, preview } = snap;
  if (!draft) return snap.available ? <Button variant="ghost" onClick={snap.begin} onKeyDown={event => { if (event.key === 'Enter') event.stopPropagation(); }}>Two-point snap</Button> : null;
  return <form aria-label="Two-point snap"
    onKeyDown={event => { if (event.key === 'Enter') event.stopPropagation(); }}
    onSubmit={event => { event.preventDefault(); snap.apply(); }}>
    <p role="status">{!draft.a ? 'Pick the first endpoint.' : !draft.b ? 'Pick the second endpoint.' : preview ? `Point ${preview.join(', ')} mm` : 'Enter a valid value.'}</p>
    {draft.problem && <p role="alert">{draft.problem}</p>}
    {draft.b && <>
      <label className={FIELD}><span>Measure</span><Select value={draft.mode}
        onValueChange={v => snap.setMode(v === 'distance' ? 'distance' : 'ratio')}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label="Snap measure"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="ratio">Ratio</SelectItem><SelectItem value="distance">Distance (mm)</SelectItem></SelectContent>
      </Select></label>
      <label className={FIELD}><span>Value</span><Input aria-label="Snap value" inputMode="decimal" value={draft.value}
        onChange={event => snap.setValue(event.target.value)} /></label>
    </>}
    <Button type="submit" disabled={!preview}>Use point</Button>
    <Button type="button" variant="ghost" onClick={snap.cancel}>Cancel snap</Button>
  </form>;
}
