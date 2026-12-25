import { memo, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { SkeletonEditor, SkeletonMode } from '../skeleton/useSkeletonEditor';
import type { WorkPlane } from '../skeleton/skeletonTool';
import { describeLinkedSweepProfileBadge } from '../skeleton/skeletonDrawHud';
import { extractClosedPlanarLoopFromSkeleton, type PlanarSkeletonLoop } from '../skeleton/skeletonPlanarLoop';

const ACTIVE_PILL =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const IDLE_PILL =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

function SelectIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M5 3.5L15 10.2L10.3 11.4L8.4 16L5 3.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function Pen3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M4 15.5L8.5 6.5L15.5 4.5L13.5 11.5L4 15.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="10.2" cy="9.8" r="1.4" fill="currentColor" />
    </svg>
  );
}

function Rect3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <rect x="3.5" y="4.5" width="13" height="11" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function Circle3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <circle cx="10" cy="10" r="6.2" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function Arc3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M3.8 14.8A8 8 0 0 1 16.2 14.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="3.8" cy="14.8" r="1.5" fill="currentColor" />
      <circle cx="10" cy="6.8" r="1.5" fill="currentColor" />
      <circle cx="16.2" cy="14.8" r="1.5" fill="currentColor" />
    </svg>
  );
}

function Spline3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M3.5 14.5C5.5 5.5 9.5 5.5 10.5 10C11.5 14.5 14.8 14.5 16.5 5.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="3.5" cy="14.5" r="1.4" fill="currentColor" />
      <circle cx="10.5" cy="10" r="1.4" fill="currentColor" />
      <circle cx="16.5" cy="5.5" r="1.4" fill="currentColor" />
    </svg>
  );
}

function OnFace3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <polygon points="10,3 17,6.8 10,10.6 3,6.8" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" opacity="0.7" />
      <path d="M5.5 14.5C7.8 10.2 12.2 10.2 14.5 14.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="10" cy="11.3" r="1.5" fill="currentColor" />
    </svg>
  );
}

function Bend3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M4 14.5C6 5.5 14 5.5 16 14.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="4" cy="14.5" r="1.8" fill="currentColor" />
      <circle cx="16" cy="14.5" r="1.8" fill="currentColor" />
      <circle cx="10" cy="7.5" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Fillet3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M4.5 15.5V10.5C4.5 7.2 7.2 4.5 10.5 4.5H15.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M4.5 7.5V4.5H7.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" opacity="0.55" />
    </svg>
  );
}

function Pipe3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <circle cx="5.2" cy="14.2" r="2.7" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5.2 14.2C8.5 14.2 8.5 5.8 14.8 5.8" stroke="currentColor" strokeWidth="3.4" strokeOpacity="0.28" strokeLinecap="round" />
      <path d="M5.2 14.2C8.5 14.2 8.5 5.8 14.8 5.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function Slot3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <rect x="3" y="6.2" width="14" height="7.6" rx="3.8" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="6.8" cy="10" r="1.2" fill="currentColor" />
      <circle cx="13.2" cy="10" r="1.2" fill="currentColor" />
    </svg>
  );
}

function Polygon3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <polygon points="10,2.8 16.2,6.4 16.2,13.6 10,17.2 3.8,13.6 3.8,6.4" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function CenterArc3DIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0" aria-hidden="true">
      <path d="M15.8 10A5.8 5.8 0 1 0 10 15.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="10" cy="10" r="1.5" fill="currentColor" />
    </svg>
  );
}

const PLANES: readonly WorkPlane[] = Object.freeze(['xy', 'xz', 'yz']);

export function preventDockPointerFocus(e: { preventDefault: () => void }): void {
  e.preventDefault();
  if (typeof document !== 'undefined' && typeof HTMLButtonElement !== 'undefined' && document.activeElement instanceof HTMLButtonElement) {
    document.activeElement.blur();
  }
}

export const SkeletonFloatingDock = memo(function SkeletonFloatingDock({
  editor,
  onExtrudePlanarLoop,
}: {
  readonly editor: SkeletonEditor;
  readonly onExtrudePlanarLoop?: (loop: PlanarSkeletonLoop) => void;
}) {
  const t = useStudioT();
  const s = editor.session;
  const [filletDraft, setFilletDraft] = useState(String(editor.filletRadiusMm));
  useEffect(() => {
    setFilletDraft(String(editor.filletRadiusMm));
  }, [editor.filletRadiusMm]);
  if (!s) return null;

  const modes: readonly {
    readonly id: SkeletonMode;
    readonly label: string;
    readonly shortcut: string;
    readonly icon: React.ReactNode;
  }[] = [
    { id: 'select', label: t('sketch3d.tool.select'), shortcut: 'V', icon: <SelectIcon /> },
    { id: 'draw', label: t('sketch3d.tool.pen'), shortcut: 'P', icon: <Pen3DIcon /> },
    { id: 'rect3d', label: t('sketch3d.tool.rect'), shortcut: 'R', icon: <Rect3DIcon /> },
    { id: 'circle3d', label: t('sketch3d.tool.circle'), shortcut: 'C', icon: <Circle3DIcon /> },
    { id: 'slot3d', label: t('sketch3d.tool.slot'), shortcut: 'T', icon: <Slot3DIcon /> },
    { id: 'polygon3d', label: t('sketch3d.tool.polygon'), shortcut: 'N', icon: <Polygon3DIcon /> },
    { id: 'arc3d', label: t('sketch3d.tool.arc'), shortcut: 'A', icon: <Arc3DIcon /> },
    { id: 'centerArc3d', label: t('sketch3d.tool.centerArc'), shortcut: '⇧A', icon: <CenterArc3DIcon /> },
    { id: 'spline3d', label: t('sketch3d.tool.spline'), shortcut: 'G', icon: <Spline3DIcon /> },
    { id: 'bend', label: t('sketch3d.tool.bend'), shortcut: 'B', icon: <Bend3DIcon /> },
    { id: 'fillet', label: t('sketch3d.tool.fillet'), shortcut: 'F', icon: <Fillet3DIcon /> },
  ];

  const hintKey = editor.curveOnFace
    ? 'sketch3d.hint.curveOnFace'
    : editor.mode === 'draw'
      ? 'sketch3d.hint.draw'
      : editor.mode === 'rect3d'
        ? 'sketch3d.hint.rect'
        : editor.mode === 'circle3d'
          ? 'sketch3d.hint.circle'
          : editor.mode === 'slot3d'
            ? 'sketch3d.hint.slot'
            : editor.mode === 'polygon3d'
              ? 'sketch3d.hint.polygon'
              : editor.mode === 'arc3d'
                ? 'sketch3d.hint.arc'
                : editor.mode === 'centerArc3d'
                  ? 'sketch3d.hint.centerArc'
                  : editor.mode === 'spline3d'
                    ? 'sketch3d.hint.spline'
                    : editor.mode === 'bend'
                      ? 'sketch3d.hint.bend'
                      : editor.mode === 'fillet'
                        ? 'sketch3d.hint.fillet'
                        : 'sketch3d.hint.select';

  const nextPlane = (): WorkPlane =>
    editor.plane === 'xy' ? 'xz' : editor.plane === 'xz' ? 'yz' : 'xy';

  const commitFilletRadius = (raw: string) => {
    setFilletDraft(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0.1) {
      editor.setFilletRadiusMm(Math.round(parsed * 100) / 100);
    }
  };

  const d = editor.diagnosis;
  const solve = d && !('error' in d) ? d.solve : null;
  const canApply = !editor.invalidConstraintInput && solve?.status !== 'conflict' && !(d && 'error' in d);
  const canSweep = canApply && s.draft.segments.length > 0;
  const planarLoop = useMemo(() => (canApply ? extractClosedPlanarLoopFromSkeleton(s.draft) : null), [canApply, s.draft]);
  const linkedSweepBadge = describeLinkedSweepProfileBadge(editor.linkedSweeps);
  const editingLinkedSweep = editor.linkedSweeps.length > 0;

  return (
    <div
      className="pointer-events-none absolute inset-x-2 bottom-[168px] z-[21] flex max-w-[calc(100%-16px)] flex-col items-center gap-1.5 xl:bottom-[156px]"
      data-skeleton-floating-dock="true"
    >
      <div
        className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border border-border/80 bg-card/95 px-2 py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.52)] backdrop-blur-md"
        role="toolbar"
        aria-label={t('sketch3d.title')}
      >
        <div className="flex items-center gap-0.5" role="group" aria-label={t('sketch3d.toolsAria')}>
          {modes.map(item => {
            const active = editor.mode === item.id;
            return (
              <Button
                key={item.id}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={active}
                data-sketch3d-tool={item.id}
                className={`h-8 gap-1.5 rounded-lg px-2 text-[12.5px] ${active ? ACTIVE_PILL : IDLE_PILL}`}
                onMouseDown={preventDockPointerFocus}
                onClick={() => editor.setMode(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                <ShortcutKeys keys={item.shortcut} className="ml-0.5 opacity-80" />
              </Button>
            );
          })}
        </div>

        <span className="mx-1 h-5 w-px bg-border/80" aria-hidden="true" />

        {/* Stage 3.1: Curve-on-Face Surface Projection Toggle (`O`) */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={editor.curveOnFace}
          data-sketch3d-curve-on-face="true"
          className={`h-8 gap-1.5 rounded-lg px-2 text-[12px] ${editor.curveOnFace ? ACTIVE_PILL : IDLE_PILL}`}
          title={t('sketch3d.curveOnFaceTip')}
          onMouseDown={preventDockPointerFocus}
          onClick={() => editor.setCurveOnFace(v => !v)}
        >
          <OnFace3DIcon />
          <span>{t('sketch3d.curveOnFace')}</span>
          <ShortcutKeys keys="O" className="ml-0.5 opacity-80" />
        </Button>

        <span className="mx-1 h-5 w-px bg-border/80" aria-hidden="true" />

        {/* Workplane (View 3D arbitrary camera plane, or Tab cycles XY / XZ / YZ) */}
        <div className="flex items-center gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label={t('sketch3d.workplane')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={editor.autoPlane}
            data-sketch3d-plane-auto="true"
            title={t('sketch3d.planeAutoTip')}
            className={`h-7 rounded-md px-2 text-[12px] ${editor.autoPlane ? ACTIVE_PILL : IDLE_PILL}`}
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.setAutoPlane(!editor.autoPlane)}
          >
            {t('sketch3d.planeAuto')}
          </Button>
          {PLANES.map(pl => {
            const active = !editor.autoPlane && editor.plane === pl;
            return (
              <Button
                key={pl}
                type="button"
                variant="ghost"
                size="xs"
                aria-pressed={active}
                data-sketch3d-plane={pl}
                className={`h-7 rounded-md px-2 text-[12px] uppercase ${active ? ACTIVE_PILL : IDLE_PILL}`}
                onMouseDown={preventDockPointerFocus}
                onClick={() => editor.setPlane(pl)}
              >
                {pl}
              </Button>
            );
          })}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            title={`${t('sketch3d.workplane')} (Tab)`}
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.setPlane(nextPlane())}
          >
            <ShortcutKeys keys="Tab" />
          </Button>
        </div>

        {/* Axis lock (X / Y / Z) */}
        <div className="flex items-center gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label={t('sketch3d.axis')}>
          {(['x', 'y', 'z'] as const).map(ax => {
            const active = editor.axis === ax;
            return (
              <Button
                key={ax}
                type="button"
                variant="ghost"
                size="xs"
                aria-pressed={active}
                data-sketch3d-axis={ax}
                className={`h-7 w-7 rounded-md p-0 text-[12px] font-semibold uppercase ${active ? ACTIVE_PILL : IDLE_PILL}`}
                onMouseDown={preventDockPointerFocus}
                onClick={() => editor.setAxis(active ? null : ax)}
              >
                {ax}
              </Button>
            );
          })}
        </div>

        {/* 3D Dimension (D) & 3D Axis Constraints (#1590) */}
        <div className="flex items-center gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label={t('sketch3d.constraints.group')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!canSweep}
            data-sketch3d-dim="true"
            title={`${t('sketch3d.constraints.lengthDim')} (D)`}
            className={`h-7 gap-1 rounded-md px-2 text-[12px] ${IDLE_PILL}`}
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.addQuickDimension3D()}
          >
            <span>{t('sketch3d.constraints.lengthDim')}</span>
            <ShortcutKeys keys="D" />
          </Button>
          {(['x', 'y', 'z'] as const).map(ax => (
            <Button
              key={`align-${ax}`}
              type="button"
              variant="ghost"
              size="xs"
              disabled={!canSweep}
              data-sketch3d-align-axis={ax}
              title={t('sketch3d.constraints.alignAxis', { axis: ax.toUpperCase() })}
              className={`h-7 rounded-md px-1.5 text-[11px] font-medium ${IDLE_PILL}`}
              onMouseDown={preventDockPointerFocus}
              onClick={() => editor.addQuickAxisConstraint3D(ax)}
            >
              ∥{ax.toUpperCase()}
            </Button>
          ))}
        </div>

        {editor.mode === 'bend' && (
          <>
            <span className="mx-1 h-5 w-px bg-border/80" aria-hidden="true" />
            <div className="flex items-center gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="radiogroup" aria-label={t('sketch3d.tool.bend')}>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                role="radio"
                aria-checked={editor.bendKind === 'arc'}
                data-sketch3d-bend-kind="arc"
                className={`h-7 rounded-md px-2 text-[12px] ${editor.bendKind === 'arc' ? ACTIVE_PILL : IDLE_PILL}`}
                onMouseDown={preventDockPointerFocus}
                onClick={() => editor.setBendKind('arc')}
              >
                {t('sketch3d.bendMode.arc')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                role="radio"
                aria-checked={editor.bendKind === 'cubic-bezier'}
                data-sketch3d-bend-kind="cubic-bezier"
                className={`h-7 rounded-md px-2 text-[12px] ${editor.bendKind === 'cubic-bezier' ? ACTIVE_PILL : IDLE_PILL}`}
                onMouseDown={preventDockPointerFocus}
                onClick={() => editor.setBendKind('cubic-bezier')}
              >
                {t('sketch3d.bendMode.bezier')}
              </Button>
            </div>
          </>
        )}

        {editor.mode === 'fillet' && (
          <>
            <span className="mx-1 h-5 w-px bg-border/80" aria-hidden="true" />
            <label className="flex h-8 items-center gap-1.5 rounded-lg border border-border/70 bg-background/80 px-2 text-[12px]">
              <span className="text-muted-foreground">{t('sketch3d.filletRadius')}</span>
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('sketch3d.filletRadius')}
                data-sketch3d-fillet-radius="true"
                value={filletDraft}
                className="h-6 w-12 border-0 bg-transparent px-0 text-right font-mono text-[12.5px] shadow-none focus-visible:ring-0"
                onChange={e => commitFilletRadius(e.target.value)}
                onKeyDown={e => e.stopPropagation()}
              />
              <span className="text-[11px] text-muted-foreground">mm</span>
            </label>
          </>
        )}

        {editor.typedLength && (
          <>
            <span className="mx-1 h-5 w-px bg-border/80" aria-hidden="true" />
            <span
              data-sketch3d-typed-length="true"
              className="inline-flex h-7 items-center rounded-md border border-primary/70 bg-primary/20 px-2 font-mono text-[12px] font-semibold text-[var(--studio-accent-text)]"
            >
              L = {editor.typedLength} mm ⏎
            </span>
          </>
        )}

        <span className="mx-1 h-5 w-px bg-border/80" aria-hidden="true" />

        {editingLinkedSweep ? (
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={!canApply}
            data-sketch3d-update-pipe="true"
            data-sketch3d-finish="true"
            className="h-8 gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold"
            onMouseDown={preventDockPointerFocus}
            onClick={editor.apply}
          >
            <Pipe3DIcon />
            <span>{t('sketch.sweepBridge.update')}{linkedSweepBadge ? ` (${linkedSweepBadge})` : ''}</span>
          </Button>
        ) : (
          <>
            {planarLoop && onExtrudePlanarLoop && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-sketch3d-extrude-loop="true"
                title={t('sketch3d.extrudeLoopTip')}
                className="h-8 gap-1.5 rounded-lg border border-primary/80 bg-primary/15 px-2.5 text-[12.5px] font-semibold text-[var(--studio-accent-text)]"
                onMouseDown={preventDockPointerFocus}
                onClick={() => onExtrudePlanarLoop(planarLoop)}
              >
                <span>{t('sketch3d.extrudeLoop')}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canSweep}
              data-sketch3d-create-pipe="true"
              className="h-8 gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium"
              onMouseDown={preventDockPointerFocus}
              onClick={() => editor.finishAsSweep({ profileKind: 'circle', diameterMm: 8, wallMm: 0 })}
            >
              <Pipe3DIcon />
              <span>{t('sketch3d.sweepPipe')}</span>
            </Button>

            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={!canApply}
              data-sketch3d-finish="true"
              className="h-8 rounded-lg px-3 text-[12.5px] font-semibold"
              onMouseDown={preventDockPointerFocus}
              onClick={editor.apply}
            >
              {t('sketch3d.finish')}
            </Button>
          </>
        )}
      </div>

      <div className="pointer-events-none rounded-full border border-border/60 bg-background/85 px-3 py-1 text-[12px] text-muted-foreground shadow-sm backdrop-blur-sm">
        {t(hintKey)}
      </div>
    </div>
  );
});
