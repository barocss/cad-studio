import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateHudFieldLabel } from '../i18n/fieldsRibbonI18n';
import { HUD_FIELD_LABEL_I18N } from '../ui/hudLabelMaps';
import type { VisibleBox } from './GizmoMarks';
import { clampFloatingInputPosition, type Rect2D } from './floatingInputClamp';

// Cursor-anchored inline gizmo dimension input:
// Hidden while actively dragging (live drag readout pill near the arrow already shows the value; #160)
// and parked cleanly beside the handle on click/release so users can type an exact dimension
// (e.g. `12.5` + Enter) without moving their eyes to the HUD; Esc cancels cleanly.

interface Props {
  label: string; value: number; unit: string;
  /** The handle's tip or cursor position and the viewport's size, px: the box sits beside it, clamped inside the viewport. */
  at: [number, number]; width: number; height: number;
  /** Visible canvas box not covered by docked panels; clamps the value box inside it when provided. */
  bounds?: VisibleBox | null;
  /** Floating command HUD rect in canvas-local px to avoid overlapping (#467). */
  avoidRect?: VisibleBox | null;
  /** Optional top-left toolbar rect in canvas-local px to keep clear of (#641, #636). */
  topLeftToolbarRect?: Rect2D | null;
  /** Auto-focus and select the box when opened via click/release on a handle. */
  autoFocus?: boolean;
  /** True while the pointer is actively dragging the 3D gizmo handle. */
  dragging?: boolean;
  onType(value: number): void;
  /** Optional callback fired after Enter commits the inline value and blurs the input. */
  onConfirm?(): void;
}

const BOX_W = 224;
const BOX_H = 58;
const EDGE_PAD = 12;

/** Minimum overflow (px) past a viewport edge before HandleValueBox flips quadrants when not drag-locked. */
export const HANDLE_VALUE_BOX_HYSTERESIS_PX = 32;

export interface HandleValueBoxQuadrant {
  readonly sideX: 'right' | 'left';
  readonly sideY: 'below' | 'above';
}

export interface HandleValueBoxPlacement extends HandleValueBoxQuadrant {
  readonly left: number;
  readonly top: number;
}

/**
 * Clamp floating HandleValueBox inside the visible viewport container with safe edge padding,
 * 32 px quadrant hysteresis, and optional quadrant lock during active gizmo drags so the box
 * never ping-pongs left↔right or above↔below mid-drag.
 */
function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: VisibleBox,
  gap = 8,
): boolean {
  return a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
}

export function clampHandleValueBoxPosition(
  at: readonly [number, number],
  width: number,
  height: number,
  bounds?: VisibleBox | null,
  preferred?: HandleValueBoxQuadrant | null,
  lockQuadrant = false,
  avoidRect?: VisibleBox | null,
): HandleValueBoxPlacement {
  const visLeft = Math.max(0, bounds?.left ?? 0);
  const visRight = Math.min(width, bounds?.right ?? width);
  const visTop = Math.max(0, bounds?.top ?? 0);
  const visBottom = Math.min(height, bounds?.bottom ?? height);
  const minLeft = visLeft + EDGE_PAD;
  const maxLeft = Math.max(minLeft, visRight - BOX_W - EDGE_PAD);
  const minTop = visTop + EDGE_PAD;
  const maxTop = Math.max(minTop, visBottom - BOX_H - EDGE_PAD);
  const rightLimit = visRight - EDGE_PAD;
  const leftLimit = visLeft + EDGE_PAD;
  const bottomLimit = visBottom - EDGE_PAD;
  const topLimit = visTop + EDGE_PAD;

  let sideX: 'right' | 'left';
  if (preferred && lockQuadrant) {
    sideX = preferred.sideX;
  } else if (preferred?.sideX === 'right') {
    const overflowRight = at[0] + 18 + BOX_W - rightLimit;
    const fitsLeft = at[0] - 18 - BOX_W >= leftLimit;
    sideX = overflowRight > HANDLE_VALUE_BOX_HYSTERESIS_PX && fitsLeft ? 'left' : 'right';
  } else if (preferred?.sideX === 'left') {
    const overflowLeft = leftLimit - (at[0] - 18 - BOX_W);
    const fitsRight = at[0] + 18 + BOX_W <= rightLimit;
    sideX = overflowLeft > HANDLE_VALUE_BOX_HYSTERESIS_PX && fitsRight ? 'right' : 'left';
  } else {
    sideX = at[0] + 18 + BOX_W <= rightLimit ? 'right' : 'left';
  }

  let sideY: 'below' | 'above';
  if (preferred && lockQuadrant) {
    sideY = preferred.sideY;
  } else if (preferred?.sideY === 'below') {
    const overflowBelow = at[1] + 14 + BOX_H - bottomLimit;
    const fitsAbove = at[1] - 14 - BOX_H >= topLimit;
    sideY = overflowBelow > HANDLE_VALUE_BOX_HYSTERESIS_PX && fitsAbove ? 'above' : 'below';
  } else if (preferred?.sideY === 'above') {
    const overflowAbove = topLimit - (at[1] - 14 - BOX_H);
    const fitsBelow = at[1] + 14 + BOX_H <= bottomLimit;
    sideY = overflowAbove > HANDLE_VALUE_BOX_HYSTERESIS_PX && fitsBelow ? 'below' : 'above';
  } else {
    sideY = at[1] + 14 + BOX_H <= bottomLimit ? 'below' : 'above';
  }

  let left = Math.min(maxLeft, Math.max(minLeft, sideX === 'right' ? at[0] + 18 : at[0] - 18 - BOX_W));
  let top = Math.min(maxTop, Math.max(minTop, sideY === 'below' ? at[1] + 14 : at[1] - 14 - BOX_H));

  // Avoid overlapping an active floating command dialog (.hud) such as Revolve or Hole (#467).
  if (avoidRect && rectsOverlap({ left, top, right: left + BOX_W, bottom: top + BOX_H }, avoidRect)) {
    const gap = 12;
    const candidates: Array<{ left: number; top: number }> = [
      { left: Math.min(maxLeft, Math.max(minLeft, avoidRect.right + gap)), top },
      { left, top: Math.min(maxTop, Math.max(minTop, avoidRect.bottom + gap)) },
      { left, top: Math.min(maxTop, Math.max(minTop, avoidRect.top - BOX_H - gap)) },
      { left: Math.min(maxLeft, Math.max(minLeft, avoidRect.left - BOX_W - gap)), top },
      { left: Math.min(maxLeft, Math.max(minLeft, avoidRect.right + gap)), top: minTop },
    ];
    let best: { left: number; top: number; dist: number } | null = null;
    for (const cand of candidates) {
      if (rectsOverlap({ left: cand.left, top: cand.top, right: cand.left + BOX_W, bottom: cand.top + BOX_H }, avoidRect, 4)) {
        continue;
      }
      const dist = Math.hypot(cand.left + BOX_W / 2 - at[0], cand.top + BOX_H / 2 - at[1]);
      if (!best || dist < best.dist) best = { ...cand, dist };
    }
    if (best) {
      left = best.left;
      top = best.top;
      sideX = left >= at[0] ? 'right' : 'left';
      sideY = top >= at[1] ? 'below' : 'above';
    }
  }

  return { left, top, sideX, sideY };
}

/**
 * Pure helper: returns whether a keydown event should confirm the inline handle value box
 * (`Enter` / `NumpadEnter` via `key` or `code`) while safely ignoring active IME composition.
 */
export function shouldHandleValueBoxConfirmKey(e: {
  readonly key?: string;
  readonly code?: string;
  readonly keyCode?: number;
  readonly isComposing?: boolean;
  readonly nativeEvent?: { readonly isComposing?: boolean };
}): boolean {
  if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) return false;
  return e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';
}

/** Pure helper: returns whether a keystroke starts an inline numeric entry while dragging a gizmo. */
export function isInlineNumericTriggerKey(key: string): boolean {
  return key.length === 1 && ((key >= '0' && key <= '9') || key === '-' || key === '.');
}

/**
 * Pure helper (#651): parse a live typing draft from HandleValueBox so the floating input
 * and the Feature Dialog stay synchronized before Enter is pressed, while leaving incomplete
 * intermediate strings (e.g. `""`, `"-"`, `"1."`, `"1e-"`) untouched until completed.
 */
export function parseLiveHandleValueInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === '-' || trimmed === '+' || trimmed === '.' || trimmed === '-.' || trimmed === '+.') return null;
  if (/[.eE+-]$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Returns true only when the viewport handle value box may safely take focus without stealing focus
 * from an active HUD / Inspector / NodeEditor input control while the user is typing.
 */
export function shouldAutoFocusHandleValueBox(
  autoFocus: boolean,
  dragging: boolean,
  activeEl: {
    readonly tagName?: string;
    readonly isContentEditable?: boolean;
    readonly getAttribute?: (name: string) => string | null;
    readonly closest?: (selector: string) => unknown;
  } | null | undefined,
  ownInput: unknown,
): boolean {
  if (!autoFocus || dragging) return false;
  if (!activeEl || activeEl === ownInput) return true;
  const tag = (activeEl.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl.isContentEditable) {
    return false;
  }
  const role = activeEl.getAttribute?.('role');
  if (role === 'spinbutton' || role === 'textbox' || role === 'combobox' || role === 'searchbox') {
    return false;
  }
  if (activeEl.closest?.('.hud, [data-inspector-drawer-body], .node-editor')) {
    return false;
  }
  return true;
}

export function HandleValueBox({ label, value, unit, at, width, height, bounds, avoidRect, topLeftToolbarRect, autoFocus = false, dragging = false, onType, onConfirm }: Props) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const labelKey = HUD_FIELD_LABEL_I18N[label];
  const localizedLabel = labelKey ? t(labelKey) : translateHudFieldLabel(locale, label);
  const [draft, setDraft] = useState<string | null>(null);
  const editOriginValueRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastQuadrantRef = useRef<HandleValueBoxQuadrant | null>(null);
  const lockedQuadrantRef = useRef<HandleValueBoxQuadrant | null>(null);
  const suppressNextBlurCommitRef = useRef(false);

  useEffect(() => {
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (!shouldAutoFocusHandleValueBox(autoFocus, dragging, activeEl, inputRef.current)) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [autoFocus, dragging]);

  // Issue #160: While dragging === true, the live drag readout pill next to the arrow already shows
  // the real-time value — hide HandleValueBox cleanly so it never chases the cursor or blocks geometry.
  useEffect(() => {
    if (dragging) setDraft(null);
  }, [dragging]);

  // Keep HandleValueBox synchronized with live right-panel edits whenever this input is not focused (#1885).
  useEffect(() => {
    if (typeof document !== 'undefined' && document.activeElement !== inputRef.current) {
      setDraft(null);
    }
  }, [value]);

  const rounded = Math.round(value * 1e4) / 1e4;
  const shown = draft ?? String(rounded);
  if (!dragging) {
    lockedQuadrantRef.current = null;
  }
  const preferredQuadrant = dragging
    ? (lockedQuadrantRef.current ?? lastQuadrantRef.current)
    : lastQuadrantRef.current;
  const placement = clampHandleValueBoxPosition(at, width, height, bounds, preferredQuadrant, dragging && lockedQuadrantRef.current !== null, avoidRect);
  const effectiveTopLeftRect: Rect2D | null = topLeftToolbarRect !== undefined
    ? topLeftToolbarRect
    : (() => {
        if (typeof document !== 'undefined') {
          const bar = document.querySelector<HTMLElement>('[data-quad-viewport-toolbar]');
          const stage = bar?.closest<HTMLElement>('.stage');
          if (bar && stage) {
            const br = bar.getBoundingClientRect();
            const sr = stage.getBoundingClientRect();
            if (br.width > 0 && br.height > 0) {
              return { x: Math.max(0, br.left - sr.left), y: Math.max(0, br.top - sr.top), width: br.width, height: br.height };
            }
          }
        }
        return { x: 0, y: 0, width: 220, height: 48 };
      })();
  const activeNoticeRects: Rect2D[] = (() => {
    if (typeof document === 'undefined') return [];
    const stage = document.querySelector<HTMLElement>('.stage');
    if (!stage) return [];
    const sr = stage.getBoundingClientRect();
    if (sr.width <= 0 || sr.height <= 0) return [];
    const nodes = document.querySelectorAll<HTMLElement>(
      '[data-recovery-reopen="true"], .viewport-notice-slot > .toast-stack > *, .viewport-notice-slot > .hud-error',
    );
    const rects: Rect2D[] = [];
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        rects.push({
          x: r.left - sr.left,
          y: r.top - sr.top,
          width: r.width,
          height: r.height,
        });
      }
    }
    return rects;
  })();
  const toolbarClamped = effectiveTopLeftRect && width > 0 && height > 0
    ? clampFloatingInputPosition({
        preferredX: placement.left,
        preferredY: placement.top,
        inputWidth: BOX_W,
        inputHeight: BOX_H,
        viewportWidth: width,
        viewportHeight: height,
        topLeftToolbarRect: effectiveTopLeftRect,
        rightDialogRect: avoidRect ? { x: avoidRect.left, y: avoidRect.top, width: Math.max(0, avoidRect.right - avoidRect.left), height: Math.max(0, avoidRect.bottom - avoidRect.top) } : null,
        avoidNoticeRects: activeNoticeRects,
        marginPx: EDGE_PAD,
      })
    : null;
  const railMinLeft = typeof document !== 'undefined' && document.querySelector('[data-workbench-rail="true"]') ? 70 : EDGE_PAD;
  const left = Math.max(railMinLeft, toolbarClamped ? toolbarClamped.x : placement.left);
  const top = toolbarClamped ? toolbarClamped.y : placement.top;
  lastQuadrantRef.current = { sideX: placement.sideX, sideY: placement.sideY };
  if (dragging && lockedQuadrantRef.current === null) {
    lockedQuadrantRef.current = { sideX: placement.sideX, sideY: placement.sideY };
  }
  if (dragging) return null;
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    editOriginValueRef.current = null;
    if (draft.trim() !== '' && Number.isFinite(v) && v !== value) onType(v);
  };

  const handleDraftChange = (raw: string) => {
    if (draft === null) {
      editOriginValueRef.current = value;
    }
    setDraft(raw);
    const live = parseLiveHandleValueInput(raw);
    if (live !== null && live !== value) {
      onType(live);
    }
  };

  const cancelDraft = () => {
    const origin = editOriginValueRef.current;
    setDraft(null);
    editOriginValueRef.current = null;
    if (origin !== null && origin !== value) {
      onType(origin);
    }
  };

  return (
    <div
      className="handle-value box-border absolute z-[9] flex w-[224px] flex-col gap-1 rounded-md border border-border bg-popover/95 px-2.5 py-1.5 text-popover-foreground shadow-md backdrop-blur-sm"
      style={{ left, top }}
      role="group"
      aria-label={`${localizedLabel} value`}
      data-gizmo-inline-input="true"
      data-dragging={dragging ? 'true' : 'false'}
      data-quadrant={`${placement.sideX}-${placement.sideY}`}
    >
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-medium">{localizedLabel}</span>
        <Input
          ref={inputRef}
          className="h-6 w-[78px] shrink-0 px-1.5 text-right font-mono text-xs"
          type="number"
          step="any"
          aria-label={localizedLabel}
          data-gizmo-value-field="true"
          value={shown}
          onFocus={e => {
            suppressNextBlurCommitRef.current = false;
            editOriginValueRef.current = value;
            e.currentTarget.select();
          }}
          onChange={e => handleDraftChange(e.target.value)}
          onBlur={() => {
            if (suppressNextBlurCommitRef.current) {
              suppressNextBlurCommitRef.current = false;
              return;
            }
            commit();
          }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (shouldHandleValueBoxConfirmKey(e)) {
              e.preventDefault();
              e.stopPropagation();
              commit();
              suppressNextBlurCommitRef.current = true;
              e.currentTarget.blur();
              onConfirm?.();
              return;
            }
            if (e.code === 'Escape') cancelDraft();
          }}
        />
        <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted-foreground">{unit}</span>
      </label>
      <span className="truncate text-[10px] leading-3 text-muted-foreground">
        {dragging ? t('handleBox.hintDragging') : t('handleBox.hintIdle')}
      </span>
    </div>
  );
}
