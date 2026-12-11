import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import type { VisibleBox } from './GizmoMarks';

// Roadmap 20 ④ ⑥: after a dimension handle is clicked or dragged, its value in a small labelled box beside the handle (as the reference
// CAD does): type a value, Enter sets it and applies the command (the App's Enter waits for its preview), Esc cancels the command.
// The box edits the same value as the HUD (one source of truth: `onType` patches the active command's values).

interface Props {
  label: string; value: number; unit: string;
  /** The handle's tip and the viewport's size, px: the box sits beside the tip, inside the viewport. */
  at: [number, number]; width: number; height: number;
  /** Visible canvas box not covered by docked panels; clamps the value box inside it when provided. */
  bounds?: VisibleBox | null;
  /** Auto-focus and select the box when opened via single-click on a handle. */
  autoFocus?: boolean;
  onType(value: number): void;
}

const BOX_W = 216;
const BOX_H = 56;
const EDGE_PAD = 12;

/** Clamp floating HandleValueBox inside the visible viewport container with safe edge padding. */
export function clampHandleValueBoxPosition(
  at: readonly [number, number],
  width: number,
  height: number,
  bounds?: VisibleBox | null,
): { readonly left: number; readonly top: number } {
  const visLeft = Math.max(0, bounds?.left ?? 0);
  const visRight = Math.min(width, bounds?.right ?? width);
  const visTop = Math.max(0, bounds?.top ?? 0);
  const visBottom = Math.min(height, bounds?.bottom ?? height);
  const minLeft = visLeft + EDGE_PAD;
  const maxLeft = Math.max(minLeft, visRight - BOX_W - EDGE_PAD);
  const minTop = visTop + EDGE_PAD;
  const maxTop = Math.max(minTop, visBottom - BOX_H - EDGE_PAD);
  const fitsRight = at[0] + 18 + BOX_W <= visRight - EDGE_PAD;
  const fitsBelow = at[1] + 14 + BOX_H <= visBottom - EDGE_PAD;
  const left = Math.min(maxLeft, Math.max(minLeft, fitsRight ? at[0] + 18 : at[0] - 18 - BOX_W));
  const top = Math.min(maxTop, Math.max(minTop, fitsBelow ? at[1] + 14 : at[1] - 14 - BOX_H));
  return { left, top };
}

export function HandleValueBox({ label, value, unit, at, width, height, bounds, autoFocus = false, onType }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [autoFocus]);
  const shown = draft ?? String(Math.round(value * 1e6) / 1e6);
  const { left, top } = clampHandleValueBoxPosition(at, width, height, bounds);
  const commit = () => { if (draft === null) return; const v = Number(draft); setDraft(null); if (draft.trim() !== '' && Number.isFinite(v) && v !== value) onType(v); };
  return (
    <div className="handle-value box-border absolute z-[9] flex w-[216px] flex-col gap-1 rounded-md border border-border bg-popover/95 px-2.5 py-1.5 text-popover-foreground shadow-md"
      style={{ left, top }} role="group" aria-label={`${label} value`}>
      <label className="flex min-w-0 items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Input ref={inputRef} className="h-6 w-[74px] shrink-0 px-1.5 text-right font-mono text-xs" type="number" step="any" aria-label={label} value={shown}
          onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.target.value)} onBlur={commit}
          // (Enter: the value first, then the App's Enter applies it once its preview is ready; Esc reaches the App, which cancels.)
          onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
        <span className="shrink-0 whitespace-nowrap text-muted-foreground">{unit}</span>
      </label>
      <span className="truncate text-[10px] leading-3 text-muted-foreground">Preview · Enter applies · Esc cancels</span>
    </div>
  );
}
