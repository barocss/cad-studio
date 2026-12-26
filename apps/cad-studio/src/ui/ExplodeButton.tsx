import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from './atoms';
import type { ExplodeValueStore } from '../app/controllers/useStudioRobotMotion';
import { useStoreValue } from '../state/valueStore';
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
export function ExplodeButton({ store }: { store: ExplodeValueStore }) {
  const t = useStudioT();
  const explode = useStoreValue(store);
  const pct = explodePercentOf(explode);
  const sliderValue = Math.min(100, pct);
  const dragBaseRef = useRef<number | null>(null);
  const commitDragUndo = () => {
    if (dragBaseRef.current !== null) {
      const base = dragBaseRef.current;
      dragBaseRef.current = null;
      store.recordUndo?.(base);
    }
  };
  return (
    <span className="inline-flex items-center gap-0.5" data-explode-control>
      <Button
        size="sm"
        variant={explode ? 'default' : 'secondary'}
        className={'chip snap' + (explode ? ' on' : '')}
        aria-label="Explode"
        data-tip={t('explode.tip')}
        data-tip-desc={t('explode.tipDesc')}
        onClick={() => {
          const prev = store.get();
          const next = [0, 0.5, 1, 2][([0, 0.5, 1, 2].indexOf(prev) + 1) % 4]!;
          store.set(next);
          store.recordUndo?.(prev, next);
        }}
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
          onPointerDown={() => { dragBaseRef.current = store.get(); }}
          onPointerUp={commitDragUndo}
          onPointerCancel={commitDragUndo}
          onKeyUp={commitDragUndo}
          onBlur={commitDragUndo}
          onChange={e => {
            const prev = store.get();
            const next = explodeFactorFromPercent(Number(e.target.value));
            if (dragBaseRef.current === null) dragBaseRef.current = prev;
            store.set(next);
          }}
          className="h-1 w-10 cursor-pointer accent-primary"
        />
        <span data-explode-percent className="w-6 text-right font-mono tabular-nums text-foreground">
          {pct}%
        </span>
      </label>
    </span>
  );
}
