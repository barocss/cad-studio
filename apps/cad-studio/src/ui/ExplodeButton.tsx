import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from './atoms';
import type { ExplodeValueStore } from '../app/controllers/useStudioRobotMotion';
import { useStoreValue } from '../state/valueStore';
import { useStudioT } from '../i18n/StudioLocaleContext';

const EXPLODE_PRESETS = [0, 0.5, 1] as const;

export function explodePercentOf(factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return 0;
  return Math.round(Math.min(100, factor * 100));
}

export function explodeFactorFromPercent(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round(Math.min(100, percent)) / 100;
}

/**
 * Exploded view control: keeps the 1-click preset cycle button (`Explode` / `Explode ×0.5` / `×1`,
 * bounded strictly to the slider's `0%–100%` range so ×1 never overflows to 200%, #1967)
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
        aria-label={t('explode.tip')}
        data-tip={t('explode.tip')}
        data-tip-desc={t('explode.tipDesc')}
        onClick={() => {
          const prev = store.get();
          const curIdx = EXPLODE_PRESETS.indexOf(prev as (typeof EXPLODE_PRESETS)[number]);
          const next = curIdx >= 0 ? EXPLODE_PRESETS[(curIdx + 1) % EXPLODE_PRESETS.length]! : 0;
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
          aria-label={t('explode.sliderAria')}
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
