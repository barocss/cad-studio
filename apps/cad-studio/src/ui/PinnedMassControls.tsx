import { Crosshair, X } from 'lucide-react';
import { fmt } from '@barocss/cad-model/doc';
import type { PinnedMassResult } from '../app/pinnedMass';
import { Button } from '@/components/ui/button';
import { DockSection } from '../layout/DockSection';
import { useStudioT } from '../i18n/StudioLocaleContext';

/**
 * Flush collapsible Display Inspector section for Centre of Mass (COM) (#180):
 * Matches `PreviewSection` (`DockSection` border-b flush layout), adds a crisp Crosshair icon,
 * clear enabled/disabled contrast, inline guidance when `!canPin`, and 100% EN/KO i18n.
 */
export function PinnedMassControls({
  pinned,
  result,
  canPin,
  onPin,
  onClear,
}: {
  pinned: boolean;
  result: PinnedMassResult | null;
  canPin: boolean;
  onPin(): void;
  onClear(): void;
}) {
  const t = useStudioT();

  return (
    <DockSection
      id="centre-of-mass"
      title={t('display.comTitle')}
      summary={pinned && result?.ok ? `${fmt(result.mass)} g` : undefined}
    >
      <div
        className="flex flex-col gap-2"
        role="complementary"
        aria-label="Pinned centre of mass"
        data-display-com-section="true"
      >
        <Button
          type="button"
          variant={canPin ? 'secondary' : 'outline'}
          size="sm"
          className={
            'w-full justify-center gap-1.5 text-[12.5px] font-medium ' +
            (canPin ? 'border border-primary/50 text-foreground' : 'text-muted-foreground')
          }
          disabled={!canPin}
          data-com-pin-btn="true"
          data-tip={t('display.comTitle')}
          data-tip-desc={t('display.comPinTip')}
          onClick={onPin}
        >
          <Crosshair className="size-4 shrink-0" aria-hidden="true" />
          <span>{t('display.comPinBtn')}</span>
        </Button>

        {!canPin && !pinned && (
          <p className="m-0 text-xs leading-snug text-muted-foreground" data-com-hint="true">
            {t('display.comSelectHint')}
          </p>
        )}

        {pinned && (
          <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 p-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="self-start gap-1 text-xs"
              data-com-clear-btn="true"
              onClick={onClear}
            >
              <X className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t('display.comClearBtn')}</span>
            </Button>
            <p className="m-0 text-xs leading-snug text-muted-foreground">
              {t('display.comDisclaimer')}
            </p>
            {result?.ok ? (
              <>
                <div className="kv">
                  {t('display.comMassLabel')} <b>{fmt(result.mass)} g</b>
                </div>
                <div className="kv">
                  {t('display.comCoordsLabel')} <b>{result.centroid.map(fmt).join(', ')} mm</b>
                </div>
                {result.members.map(m => (
                  <p key={m.key} className="m-0 text-xs text-muted-foreground">
                    {m.name} ({m.key}){m.hidden ? t('display.comHiddenNote') : ''}
                    <br />
                    {m.basis}
                  </p>
                ))}
              </>
            ) : (
              <p role="status" className="m-0 text-xs text-amber-400">
                {t('display.comUnavailable', {
                  reason: result && !result.ok ? result.reason : t('display.comNoResult'),
                })}
              </p>
            )}
          </div>
        )}
      </div>
    </DockSection>
  );
}
