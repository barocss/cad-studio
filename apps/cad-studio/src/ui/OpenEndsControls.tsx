import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { SketchOpenEndsController } from '../sketch/useSketchOpenEnds';

const fmt = (value: number) => String(Math.round(value * 100) / 100);

export interface OpenEndsControlsProps {
  openEnds: SketchOpenEndsController;
}

export function OpenEndsControls({ openEnds }: OpenEndsControlsProps) {
  const t = useStudioT();
  if (!openEnds.enabled) return null;
  const { active, report } = openEnds;
  const { chains, ends } = report;
  return (
    <section
      aria-label={t('sketch.openEnds.sectionAria')}
      className="mt-1.5"
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
    >
      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={`w-full justify-start text-xs ${active ? 'border-primary/70 bg-primary/15 text-foreground font-medium' : ''}`}
          aria-pressed={active}
          onClick={openEnds.toggle}
        >
          {active ? t('sketch.openEnds.hide') : t('sketch.openEnds.find')}
        </Button>
      </div>
      {active ? (
        ends.length > 0 ? (
          <>
            <p role="status" className="muted small mt-1">
              {t('sketch.openEnds.found', {
                ends: ends.length,
                chains: chains.length,
                chainLabel: chains.length === 1 ? t('sketch.openEnds.chainSingular') : t('sketch.openEnds.chainPlural'),
              })}
            </p>
            <ul className="grid max-h-28 gap-0.5 overflow-y-auto text-xs text-muted-foreground" aria-label={t('sketch.openEnds.positionsAria')}>
              {ends.map(end => (
                <li key={`${end.chainIndex}:${end.role}`}>
                  <strong>{end.label}</strong> · ({fmt(end.point[0])}, {fmt(end.point[1])}) mm
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p role="status" className="muted small mt-1">
            {t('sketch.openEnds.noneFound')}
          </p>
        )
      ) : null}
    </section>
  );
}
