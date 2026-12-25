import type { SketchShape, SketchState } from '../viewport/Viewport';

export interface SketchPositiveDimensionValidation {
  readonly ok: boolean;
  readonly reasonKey?: 'sketch.validation.positiveMin';
  readonly minValue: number;
}

/**
 * Validates positive-only sketch numeric dimensions (such as Slot width/length)
 * so entering `0` or negative values (`-5`) is explicitly rejected instead of
 * silently clamping the geometry to `0.5 mm` (#609).
 */
export function validateSketchPositiveDimension(
  rawValue: number,
  minValue: number,
): SketchPositiveDimensionValidation {
  const effectiveMin = Number.isFinite(minValue) && minValue > 0 ? minValue : 0.5;
  if (!Number.isFinite(rawValue) || rawValue <= 0 || rawValue < effectiveMin) {
    return {
      ok: false,
      reasonKey: 'sketch.validation.positiveMin',
      minValue: effectiveMin,
    };
  }
  return { ok: true, minValue: effectiveMin };
}

/**
 * Returns true when exiting an active sketch would discard authored geometry,
 * requiring a Save / Discard / Keep Editing confirmation instead of silent loss (#612).
 */
export function shouldConfirmSketchExit(
  sketchOrCount: SketchState | number | null | undefined,
): boolean {
  if (typeof sketchOrCount === 'number') {
    return Number.isFinite(sketchOrCount) && sketchOrCount > 0;
  }
  if (!sketchOrCount) return false;
  if (sketchOrCount.shape) return true;
  if (Array.isArray(sketchOrCount.done) && sketchOrCount.done.length > 0) return true;
  const shapes = (sketchOrCount as { shapes?: readonly SketchShape[] }).shapes;
  return Array.isArray(shapes) && shapes.length > 0;
}

/**
 * Identifies plain sketch numeric inputs (`<input type="number">`) that do not
 * own text/expression entry so unmodified single-letter 2D Sketch shortcuts
 * (`O` Offset, `M` Mirror, `D` Dimension, `A` Arc, etc.) still work right after
 * drawing or inspecting a shape (#613).
 */
export function isSketchNumberBoxTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
    classList?: { contains?: (cls: string) => boolean };
    closest?: (selector: string) => unknown;
    getAttribute?: (name: string) => string | null;
  };
  if (el.isContentEditable) return false;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag !== 'INPUT') return false;
  const inputType = typeof el.type === 'string' ? el.type.toLowerCase() : '';
  const inputMode = typeof (el as { inputMode?: string }).inputMode === 'string'
    ? (el as { inputMode?: string }).inputMode!.toLowerCase()
    : (typeof el.getAttribute === 'function' ? (el.getAttribute('inputmode') ?? '').toLowerCase() : '');
  const isNumericInput = inputType === 'number' || (inputType === 'text' && (inputMode === 'decimal' || inputMode === 'numeric'));
  if (!isNumericInput) return false;
  if (el.classList?.contains?.('dim-edit')) return false;
  if (el.getAttribute?.('data-expression-input') === 'true') return false;
  if (
    typeof el.closest === 'function'
    && (el.closest('[data-expression-input]')
      || el.closest('[data-instant-size-hud]')
      || el.closest('[data-sketch-tool-dock]'))
  ) {
    return false;
  }
  return true;
}
