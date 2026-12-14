import { memo, useEffect, useState } from 'react';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { ShortcutKeys } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { ORIGIN_DATUM_PLANES } from '../sketch/sketchLaunch';

const ACTIVE_PLANE_BTN =
  'border-primary bg-primary/20 text-[var(--studio-accent-text)] font-semibold shadow-sm hover:bg-primary/25';
const IDLE_PLANE_BTN =
  'border-border/70 bg-background/75 text-foreground/90 hover:border-primary/50 hover:bg-secondary/70 font-medium';

const PLANE_ACCENT: Readonly<Record<PlaneKind, string>> = {
  xy: '#4f8ff7',
  xz: '#57b26b',
  yz: '#e5534b',
};

function DatumPlaneIcon({ plane }: { readonly plane: PlaneKind }) {
  const stroke = PLANE_ACCENT[plane];
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      {plane === 'xy' && (
        <polygon points="10,4 17,8 10,12 3,8" fill={stroke} fillOpacity="0.22" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
      )}
      {plane === 'xz' && (
        <polygon points="4,5 16,5 16,15 4,15" fill={stroke} fillOpacity="0.22" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
      )}
      {plane === 'yz' && (
        <polygon points="6,3 14,7 14,17 6,13" fill={stroke} fillOpacity="0.22" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
      )}
    </svg>
  );
}

interface Props {
  readonly open: boolean;
  readonly onPickPlane: (plane: PlaneKind) => void;
  readonly onCancel: () => void;
}

/**
 * In-viewport Origin Datum Plane Picker shown when starting `New Sketch` with no pre-selected face or plane
 * (Overhaul #6): lets users 1-click `XY (Top)`, `XZ (Front)`, or `YZ (Right)` (or press `1`/`2`/`3`/`Enter`),
 * or click any planar 3D body face in the viewport directly.
 */
export const SketchPlanePickerOverlay = memo(function SketchPlanePickerOverlay({
  open,
  onPickPlane,
  onCancel,
}: Props) {
  const t = useStudioT();
  const [highlighted, setHighlighted] = useState<PlaneKind>('xy');

  useEffect(() => {
    if (!open) return;
    setHighlighted('xy');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.code === 'Digit1' || e.key === '1') {
        e.preventDefault();
        e.stopPropagation();
        onPickPlane('xy');
        return;
      }
      if (e.code === 'Digit2' || e.key === '2') {
        e.preventDefault();
        e.stopPropagation();
        onPickPlane('xz');
        return;
      }
      if (e.code === 'Digit3' || e.key === '3') {
        e.preventDefault();
        e.stopPropagation();
        onPickPlane('yz');
        return;
      }
      if (e.code === 'ArrowRight' || e.code === 'Tab' || e.key === 'ArrowRight' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        setHighlighted(cur => (cur === 'xy' ? 'xz' : cur === 'xz' ? 'yz' : 'xy'));
        return;
      }
      if (e.code === 'ArrowLeft' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setHighlighted(cur => (cur === 'xy' ? 'yz' : cur === 'yz' ? 'xz' : 'xy'));
        return;
      }
      if (e.code === 'Enter' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        onPickPlane(highlighted);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, highlighted, onPickPlane, onCancel]);

  if (!open) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-[calc(var(--chrome-top,110px)+14px)] z-30 flex justify-center px-3"
      data-sketch-plane-picker="true"
    >
      <div
        role="dialog"
        aria-label={`${t('cmd.sketch')} · ${t('sketch.panel.plane')}`}
        className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-primary/50 bg-card/95 px-2.5 py-2 shadow-[0_14px_34px_rgba(0,0,0,0.52)] backdrop-blur-md"
      >
        <span className="px-1 text-[12.5px] font-semibold text-foreground">
          {t('cmd.sketch')} · {t('sketch.panel.plane')}
        </span>
        <div className="flex items-center gap-1" role="group" aria-label={t('sketch.panel.plane')}>
          {ORIGIN_DATUM_PLANES.map(item => {
            const active = highlighted === item.id;
            return (
              <Button
                key={item.id}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={active}
                data-sketch-plane-option={item.id}
                className={`h-8 gap-1.5 rounded-lg border px-2.5 text-[12.5px] ${active ? ACTIVE_PLANE_BTN : IDLE_PLANE_BTN}`}
                onMouseEnter={() => setHighlighted(item.id)}
                onClick={() => onPickPlane(item.id)}
              >
                <DatumPlaneIcon plane={item.id} />
                <span>{t(`sketch.planePicker.${item.id}`)}</span>
                <ShortcutKeys keys={item.shortcut} className="ml-0.5 opacity-80" />
              </Button>
            );
          })}
        </div>
        <Button
          type="button"
          variant="default"
          size="sm"
          data-sketch-plane-confirm="true"
          className="h-8 gap-1 rounded-lg px-2.5 text-[12.5px] font-semibold"
          onClick={() => onPickPlane(highlighted)}
        >
          <span>{t('common.apply')}</span>
          <ShortcutKeys keys="Enter" className="opacity-85" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-sketch-plane-cancel="true"
          className="h-8 rounded-lg px-2 text-[12px] text-muted-foreground hover:text-foreground"
          onClick={onCancel}
        >
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
});
