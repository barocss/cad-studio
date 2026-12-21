import { Button } from '@/components/ui/button';
import { Icon } from './atoms';
import { useStoreValue, type ValueStore } from '../state/valueStore';
import { useStudioT } from '../i18n/StudioLocaleContext';

export function explodePercentOf(factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return 0;
  return Math.round(Math.min(200, factor * 100));
}

export function explodeFactorFromPercent(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round(Math.min(200, percent)) / 100;
}

/**
 * Exploded view control: keeps the 1-click preset cycle button (`Explode` / `Explode ×0.5` / `×1` / `×2`)
 * and adds a continuous 0%–100% slider right beside it for smooth real-time assembly inspection.
 */
export function ExplodeButton({ store }: { store: ValueStore<number> }) {
  const t = useStudioT();
  const explode = useStoreValue(store);
  const pct = explodePercentOf(explode);
  const sliderValue = Math.min(100, pct);
  return (
    <span className="inline-flex items-center gap-0.5" data-explode-control>
      <Button
        size="sm"
        variant={explode ? 'default' : 'secondary'}
        className={'chip snap' + (explode ? ' on' : '')}
        aria-label="Explode"
        data-tip={t('explode.tip')}
        data-tip-desc={t('explode.tipDesc')}
        onClick={() => store.set(e => [0, 0.5, 1, 2][([0, 0.5, 1, 2].indexOf(e) + 1) % 4])}
      >
        <Icon name="open_with" small />
        {explode ? t('explode.buttonFactor', { factor: explode }) : t('explode.tip')}
      </Button>
      <label
        className="inline-flex h-6 items-center gap-0.5 rounded-md border border-border/60 bg-secondary/70 px-1 text-[10px] text-muted-foreground"
        title={t('explode.sliderTitle')}
      >
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          aria-label="Explode slider"
          data-explode-slider
          value={sliderValue}
          onChange={e => store.set(explodeFactorFromPercent(Number(e.target.value)))}
          className="h-1 w-10 cursor-pointer accent-primary"
        />
        <span data-explode-percent className="w-6 text-right font-mono tabular-nums text-foreground">
          {pct}%
        </span>
      </label>
    </span>
  );
}
