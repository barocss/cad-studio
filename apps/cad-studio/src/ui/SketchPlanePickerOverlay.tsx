import { memo, useEffect, useMemo, useState } from 'react';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { ShortcutKeys } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { ORIGIN_DATUM_PLANES } from '../sketch/sketchLaunch';

export interface SketchConstructionPlaneOption {
  readonly nodeIndex: number;
  readonly label: string;
}

type HighlightTarget =
  | { readonly kind: 'datum'; readonly plane: PlaneKind }
  | { readonly kind: 'construction'; readonly nodeIndex: number };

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

function ConstructionPlaneIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <polygon points="10,3 17,7 10,11 3,7" fill="#7db4ff" fillOpacity="0.26" stroke="#7db4ff" strokeWidth="1.5" strokeLinejoin="round" />
      <polyline points="3,12 10,16 17,12" stroke="#7db4ff" strokeOpacity="0.65" strokeWidth="1.25" strokeDasharray="2 2" strokeLinejoin="round" />
    </svg>
  );
}

interface Props {
  readonly open: boolean;
  readonly onPickPlane: (plane: PlaneKind) => void;
  readonly constructionPlanes?: readonly SketchConstructionPlaneOption[];
  readonly onPickConstructionPlane?: (nodeIndex: number) => void;
  readonly onCancel: () => void;
}

/**
 * In-viewport Origin & Construction Plane Picker shown when starting `New Sketch` with no pre-selected face or plane
 * (Overhaul #6, #405): lets users 1-click `XY (Top)`, `XZ (Front)`, `YZ (Right)`, or any user-created datum/offset
 * plane (or press `1`–`9` / `Arrow` / `Enter`), or click any planar 3D body face in the viewport directly.
 */
export const SketchPlanePickerOverlay = memo(function SketchPlanePickerOverlay({
  open,
  onPickPlane,
  constructionPlanes = [],
  onPickConstructionPlane,
  onCancel,
}: Props) {
  const t = useStudioT();
  const options = useMemo<readonly HighlightTarget[]>(() => [
    ...ORIGIN_DATUM_PLANES.map(item => ({ kind: 'datum' as const, plane: item.id })),
    ...(onPickConstructionPlane
      ? constructionPlanes.map(item => ({ kind: 'construction' as const, nodeIndex: item.nodeIndex }))
      : []),
  ], [constructionPlanes, onPickConstructionPlane]);
  const [highlighted, setHighlighted] = useState<HighlightTarget>({ kind: 'datum', plane: 'xy' });

  useEffect(() => {
    if (!open) return;
    setHighlighted({ kind: 'datum', plane: 'xy' });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const confirmTarget = (target: HighlightTarget) => {
      if (target.kind === 'datum') onPickPlane(target.plane);
      else onPickConstructionPlane?.(target.nodeIndex);
    };
    const isSame = (a: HighlightTarget, b: HighlightTarget) =>
      a.kind === b.kind && (a.kind === 'datum' ? a.plane === (b as { plane: PlaneKind }).plane : a.nodeIndex === (b as { nodeIndex: number }).nodeIndex);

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
      if (onPickConstructionPlane && constructionPlanes.length > 0) {
        const digitMatch = /^Digit([4-9])$/.exec(e.code) ?? /^([4-9])$/.exec(e.key);
        if (digitMatch) {
          const idx = Number(digitMatch[1]) - 4;
          const planeItem = constructionPlanes[idx];
          if (planeItem) {
            e.preventDefault();
            e.stopPropagation();
            onPickConstructionPlane(planeItem.nodeIndex);
            return;
          }
        }
      }
      if (e.code === 'ArrowRight' || e.code === 'Tab' || e.key === 'ArrowRight' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        setHighlighted(cur => {
          const idx = options.findIndex(opt => isSame(opt, cur));
          return options[(idx + 1) % options.length] ?? options[0];
        });
        return;
      }
      if (e.code === 'ArrowLeft' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setHighlighted(cur => {
          const idx = options.findIndex(opt => isSame(opt, cur));
          return options[(idx - 1 + options.length) % options.length] ?? options[0];
        });
        return;
      }
      if (e.code === 'Enter' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        confirmTarget(highlighted);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, highlighted, options, constructionPlanes, onPickPlane, onPickConstructionPlane, onCancel]);

  if (!open) return null;

  const confirmHighlighted = () => {
    if (highlighted.kind === 'datum') onPickPlane(highlighted.plane);
    else onPickConstructionPlane?.(highlighted.nodeIndex);
  };

  return (
    <div
      className="pointer-events-none absolute left-3 right-[132px] top-[calc(var(--chrome-top,166px)+12px)] z-30 flex justify-center"
      data-sketch-plane-picker="true"
    >
      <div
        role="dialog"
        aria-label={`${t('cmd.sketch')} · ${t('sketch.panel.plane')}`}
        className="pointer-events-auto flex max-w-[min(calc(100%-8px),740px)] flex-wrap items-center justify-center gap-1 rounded-xl border border-primary/50 bg-card/95 px-2 py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.52)] backdrop-blur-md"
      >
        <span className="shrink-0 whitespace-nowrap px-1 text-[12.5px] font-semibold text-foreground">
          {t('cmd.sketch')} · {t('sketch.panel.plane')}
        </span>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('sketch.panel.plane')}>
          {ORIGIN_DATUM_PLANES.map(item => {
            const active = highlighted.kind === 'datum' && highlighted.plane === item.id;
            return (
              <Button
                key={item.id}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={active}
                data-sketch-plane-option={item.id}
                className={`h-8 gap-1.5 rounded-lg border px-2.5 text-[12.5px] ${active ? ACTIVE_PLANE_BTN : IDLE_PLANE_BTN}`}
                onClick={() => onPickPlane(item.id)}
              >
                <DatumPlaneIcon plane={item.id} />
                <span>{t(`sketch.planePicker.${item.id}`)}</span>
                <ShortcutKeys keys={item.shortcut} className="ml-0.5 opacity-80" />
              </Button>
            );
          })}
          {onPickConstructionPlane && constructionPlanes.length > 0 && (
            <>
              <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden="true" />
              {constructionPlanes.map((item, idx) => {
                const active = highlighted.kind === 'construction' && highlighted.nodeIndex === item.nodeIndex;
                const shortcut = idx < 6 ? String(idx + 4) : null;
                return (
                  <Button
                    key={item.nodeIndex}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={active}
                    data-sketch-construction-plane={item.nodeIndex}
                    className={`h-8 max-w-[220px] gap-1.5 rounded-lg border px-2.5 text-[12.5px] ${active ? ACTIVE_PLANE_BTN : IDLE_PLANE_BTN}`}
                    onClick={() => onPickConstructionPlane(item.nodeIndex)}
                  >
                    <ConstructionPlaneIcon />
                    <span className="truncate">{item.label}</span>
                    {shortcut && <ShortcutKeys keys={shortcut} className="ml-0.5 opacity-80" />}
                  </Button>
                );
              })}
            </>
          )}
        </div>
        <div className="flex shrink-0 flex-nowrap items-center gap-1" data-sketch-plane-actions="true">
          <Button
            type="button"
            variant="default"
            size="sm"
            data-sketch-plane-confirm="true"
            className="h-8 shrink-0 gap-1 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] font-semibold"
            onClick={confirmHighlighted}
          >
            <span>{t('common.apply')}</span>
            <ShortcutKeys keys="Enter" className="opacity-85" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-sketch-plane-cancel="true"
            className="h-8 shrink-0 gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] text-muted-foreground hover:text-foreground"
            onClick={onCancel}
          >
            <span>{t('common.cancel')}</span>
            <ShortcutKeys keys="Esc" className="opacity-80" />
          </Button>
        </div>
      </div>
    </div>
  );
});
