import { useEffect, useRef } from 'react';
import type { SketchShape } from '@barocss/cad-model/sketch';
import { applyInstantPostDrawSize } from '../sketch/sketchUxV2';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { type InlineDimEditorState } from './CanvasVectorNetworkOverlay';

function isWrappedDrivenDraft(raw: string): boolean {
  const trimmed = raw.trim();
  return (trimmed.startsWith('(') && trimmed.endsWith(')')) || /^ref\s*:/i.test(trimmed);
}

function toggleDrivenDraftString(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '()';
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return trimmed.slice(1, -1).trim();
  }
  if (/^ref\s*:/i.test(trimmed)) {
    return trimmed.replace(/^ref\s*:\s*/i, '').trim();
  }
  return `(${trimmed})`;
}

export interface CanvasVnInlinePopoversProps {
  onClearInstantSizing: (() => void) | undefined;
  onNotify?: (title: string, hint?: string) => void;
  inlineDim: InlineDimEditorState | null;
  setInlineDim: import("react").Dispatch<import("react").SetStateAction<InlineDimEditorState | null>>;
  instantSizeDraft: { readonly shapeIndex: number; readonly kind: "rectangle" | "circle" | "slot"; readonly primary: string; readonly secondary: string; readonly activeField: "primary" | "secondary"; } | null;
  setInstantSizeDraft: import("react").Dispatch<import("react").SetStateAction<{ readonly shapeIndex: number; readonly kind: "rectangle" | "circle" | "slot"; readonly primary: string; readonly secondary: string; readonly activeField: "primary" | "secondary"; } | null>>;
  instantPrimaryRef: import("react").RefObject<HTMLInputElement | null>;
  instantSecondaryRef: import("react").RefObject<HTMLInputElement | null>;
  shapes: readonly SketchShape[];
  applyShapesUpdate: (nextShapes: readonly SketchShape[], opts?: { readonly transient?: boolean; readonly activeIndex?: number; }) => void;
  handleCommitInlineDim: () => void;
  inlineDimScreen: readonly [number, number] | null;
}
export function CanvasVnInlinePopovers(props: CanvasVnInlinePopoversProps) {
  const { onClearInstantSizing, onNotify, inlineDim, setInlineDim, instantSizeDraft, setInstantSizeDraft, instantPrimaryRef, instantSecondaryRef, shapes, applyShapesUpdate, handleCommitInlineDim, inlineDimScreen } = props;
  const t = useStudioT();
  const isDriven = inlineDim ? isWrappedDrivenDraft(inlineDim.value) : false;
  const inlineDimInputRef = useRef<HTMLInputElement | null>(null);
  const inlineDimTargetKey = inlineDim
    ? `${inlineDim.kind}:${inlineDim.kind === 'segment' || inlineDim.kind === 'arc-radius' ? inlineDim.segmentId : inlineDim.shapeIndex}`
    : null;
  useEffect(() => {
    if (!inlineDimTargetKey) return;
    const focusAndSelect = () => {
      const el = inlineDimInputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    };
    focusAndSelect();
    const rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(focusAndSelect) : null;
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [inlineDimTargetKey]);
  return (
    <>
      {inlineDim && inlineDimScreen && inlineDimScreen.every(Number.isFinite) && (() => {
        const { minClearLeft, maxClearRight } = typeof document !== 'undefined'
          ? (() => {
              const vpEl = document.querySelector<HTMLElement>('.viewport');
              if (!vpEl) return { minClearLeft: 120, maxClearRight: Number.POSITIVE_INFINITY };
              const vr = vpEl.getBoundingClientRect();
              let leftBound = 120;
              const browserEl = document.querySelector<HTMLElement>('.left-panel, .browser, [data-left-panel="true"]');
              if (browserEl) {
                const br = browserEl.getBoundingClientRect();
                if (br.width > 0 && br.right > vr.left) {
                  leftBound = Math.max(120, Math.round(br.right - vr.left) + 128);
                }
              }
              let rightBound = vr.width > 0 ? Math.max(leftBound, Math.round(vr.width) - 128) : Number.POSITIVE_INFINITY;
              const dockEl = document.querySelector<HTMLElement>('.dock, .right-col, [data-inspector-drawer="true"]');
              if (dockEl) {
                const dr = dockEl.getBoundingClientRect();
                if (dr.width > 0 && dr.left < vr.right && dr.left > vr.left + 120) {
                  rightBound = Math.min(rightBound, Math.max(leftBound, Math.round(dr.left - vr.left) - 132));
                }
              }
              return { minClearLeft: leftBound, maxClearRight: rightBound };
            })()
          : { minClearLeft: 120, maxClearRight: Number.POSITIVE_INFINITY };
        const clampedLeft = Math.min(maxClearRight, Math.max(minClearLeft, inlineDimScreen[0]));
        const safeTop = Math.max(64, inlineDimScreen[1] - 32);
        return (
        <div
          className="inline-canvas-dim-popover pointer-events-auto z-[60] max-w-[260px] rounded-lg border border-sky-400/70 bg-popover/95 p-1.5 shadow-xl backdrop-blur-md"
          style={{ left: `${clampedLeft}px`, top: `${safeTop}px` }}
          data-inline-canvas-dim-popover="true"
        >
          <div className="flex items-center gap-1">
            {(inlineDim.kind === 'arc-radius' || inlineDim.kind === 'slot-radius' || inlineDim.kind === 'circle-diameter') && (
              <span
                className="font-mono text-[11px] font-semibold text-[var(--studio-accent-text)]"
                data-inline-canvas-dim-prefix={inlineDim.kind === 'circle-diameter' ? 'Ø' : 'R'}
              >
                {inlineDim.kind === 'circle-diameter' ? 'Ø' : 'R'}
              </span>
            )}
            <Input
              ref={inlineDimInputRef}
              autoFocus
              value={inlineDim.value}
              aria-label={t('sketch.dim.inlineAriaLabel')}
              placeholder="40, w=40, (40)"
              className="h-7 w-32 font-mono text-xs"
              data-inline-canvas-dim-input="true"
              onChange={e => setInlineDim(prev => (prev ? { ...prev, value: e.target.value, error: null } : null))}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitInlineDim();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setInlineDim(null);
                }
              }}
            />
            <span className="text-[10.5px] text-muted-foreground">mm</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-pressed={isDriven}
              title={t('sketch.dim.toggleDrivenTip')}
              data-inline-canvas-dim-driven="true"
              className={`h-7 rounded px-1.5 font-mono text-[10.5px] ${
                isDriven
                  ? 'border border-primary bg-primary/18 font-semibold text-[var(--studio-accent-text)]'
                  : 'border border-border/60 text-muted-foreground hover:text-foreground'
              }`}
              onMouseDown={e => e.preventDefault()}
              onClick={() =>
                setInlineDim(prev =>
                  prev ? { ...prev, value: toggleDrivenDraftString(prev.value), error: null } : null,
                )
              }
            >
              {t('sketch.dim.refBadge')}
            </Button>
          </div>
          {inlineDim.error && (
            <div className="mt-1 break-words text-[11px] leading-snug text-destructive" role="alert">
              {inlineDim.error}
            </div>
          )}
        </div>
        );
      })()}

      {/* Instant Post-Draw Numeric Size Entry HUD (`60 Tab 40 Enter` / `32 Enter` — #117, #587) */}
      {instantSizeDraft && (
        <div
          className="pointer-events-auto absolute bottom-24 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-sky-400/75 bg-popover/95 px-3 py-1.5 text-xs shadow-2xl backdrop-blur-md"
          data-instant-size-hud="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-mono text-[10.5px] font-medium text-muted-foreground">
            {instantSizeDraft.kind === 'circle' ? 'Ø' : instantSizeDraft.kind === 'slot' ? 'L' : 'W'}
          </span>
          <Input
            ref={instantPrimaryRef}
            autoFocus
            type="number"
            step="any"
            aria-label={
              instantSizeDraft.kind === 'circle'
                ? 'Instant circle diameter mm'
                : instantSizeDraft.kind === 'slot'
                  ? 'Instant slot length mm'
                  : 'Instant rectangle width mm'
            }
            className="h-6 w-16 px-1.5 font-mono text-xs"
            value={instantSizeDraft.primary}
            onChange={e => setInstantSizeDraft(prev => (prev ? { ...prev, primary: e.target.value } : null))}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.stopPropagation();
              const hasSecondary = instantSizeDraft.kind === 'rectangle' || instantSizeDraft.kind === 'slot';
              if (e.key === 'Tab' && hasSecondary) {
                e.preventDefault();
                setInstantSizeDraft(prev => (prev ? { ...prev, activeField: 'secondary' } : null));
                instantSecondaryRef.current?.focus();
                instantSecondaryRef.current?.select();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const pVal = Number(instantSizeDraft.primary);
                const sVal = hasSecondary ? Number(instantSizeDraft.secondary) : undefined;
                if (!Number.isFinite(pVal) || pVal <= 0 || (hasSecondary && sVal !== undefined && (!Number.isFinite(sVal) || sVal <= 0))) {
                  onNotify?.(t('sketch.validation.dimensionPositive'));
                  return;
                }
                const target = shapes[instantSizeDraft.shapeIndex];
                const resized = target ? applyInstantPostDrawSize(target, pVal, sVal) : null;
                if (resized) {
                  const nextShapes = shapes.map((sh, i) => (i === instantSizeDraft.shapeIndex ? resized : sh));
                  applyShapesUpdate(nextShapes, { activeIndex: instantSizeDraft.shapeIndex });
                }
                setInstantSizeDraft(null);
                onClearInstantSizing?.();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInstantSizeDraft(null);
                onClearInstantSizing?.();
              }
            }}
          />
          {(instantSizeDraft.kind === 'rectangle' || instantSizeDraft.kind === 'slot') && (
            <>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                {instantSizeDraft.kind === 'slot' ? '× W' : '× H'}
              </span>
              <Input
                ref={instantSecondaryRef}
                type="number"
                step="any"
                aria-label={instantSizeDraft.kind === 'slot' ? 'Instant slot width mm' : 'Instant rectangle height mm'}
                className="h-6 w-16 px-1.5 font-mono text-xs"
                value={instantSizeDraft.secondary}
                onChange={e => setInstantSizeDraft(prev => (prev ? { ...prev, secondary: e.target.value } : null))}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const pVal = Number(instantSizeDraft.primary);
                    const sVal = Number(instantSizeDraft.secondary);
                    if (!Number.isFinite(pVal) || pVal <= 0 || !Number.isFinite(sVal) || sVal <= 0) {
                      onNotify?.(t('sketch.validation.dimensionPositive'));
                      return;
                    }
                    const target = shapes[instantSizeDraft.shapeIndex];
                    const resized = target ? applyInstantPostDrawSize(target, pVal, sVal) : null;
                    if (resized) {
                      const nextShapes = shapes.map((sh, i) => (i === instantSizeDraft.shapeIndex ? resized : sh));
                      applyShapesUpdate(nextShapes, { activeIndex: instantSizeDraft.shapeIndex });
                    }
                    setInstantSizeDraft(null);
                    onClearInstantSizing?.();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setInstantSizeDraft(null);
                    onClearInstantSizing?.();
                  }
                }}
              />
            </>
          )}
          <span className="text-[10px] text-muted-foreground">mm · Enter</span>
        </div>
      )}
    </>
  );
}
