import { useId, useState } from 'react';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

/** Physical FDM nozzle/layer height upper bound in mm (#1458). */
export const MAX_FDM_LAYER_HEIGHT_MM = 2.0;

/** A Print-only draft: the saved preview stays in force until Enter or blur. */
export function PrintLayerHeight({
  value,
  onCommit,
  resetKey,
  partHeightMm,
}: {
  value?: number;
  onCommit(value: number): void;
  resetKey?: unknown;
  /** Optional active part Z height (mm); layer height cannot exceed the part's own height. */
  partHeightMm?: number;
}) {
  const saved = value ?? 0.2, enabled = value !== undefined, statusId = useId();
  const [draft, setDraft] = useState({ owner: resetKey, value, text: String(saved) });
  const owned = draft.owner === resetKey && draft.value === value;
  if (!owned) setDraft({ owner: resetKey, value, text: String(saved) });
  const text = owned ? draft.text : String(saved), number = Number(text);
  const hasPartHeight = typeof partHeightMm === 'number' && Number.isFinite(partHeightMm) && partHeightMm > 0;
  const nonPositiveOrNaN = !text.trim() || !Number.isFinite(number) || number <= 0;
  const exceedsPart = !nonPositiveOrNaN && hasPartHeight && number > partHeightMm;
  const exceedsFdmMax = !nonPositiveOrNaN && number > MAX_FDM_LAYER_HEIGHT_MM;
  const invalid = nonPositiveOrNaN || exceedsPart || exceedsFdmMax;
  const changed = invalid || number !== saved;

  const locale = loadStudioLocale();
  const effectiveMaxMm = hasPartHeight
    ? Math.round(Math.min(MAX_FDM_LAYER_HEIGHT_MM, partHeightMm) * 100) / 100
    : MAX_FDM_LAYER_HEIGHT_MM;

  let reason = '';
  if (enabled && changed) {
    if (nonPositiveOrNaN) {
      reason = studioT(locale, 'mfg.print.layerHeight.invalidPositive');
    } else if (exceedsPart) {
      reason = studioT(locale, 'mfg.print.layerHeight.exceedsPart', {
        partHeight: Math.round(partHeightMm * 100) / 100,
        max: effectiveMaxMm,
      });
    } else if (exceedsFdmMax) {
      reason = studioT(locale, 'mfg.print.layerHeight.exceedsFdmMax', {
        max: MAX_FDM_LAYER_HEIGHT_MM,
      });
    } else {
      reason = studioT(locale, 'mfg.print.layerHeight.notApplied');
    }
  }
  const message = enabled && changed
    ? `${reason} ${studioT(locale, 'mfg.print.layerHeight.previewUses', { mm: saved })}`
    : undefined;

  const cancel = () => setDraft({ owner: resetKey, value, text: String(saved) });
  const apply = () => {
    if (!enabled || invalid) return;
    if (number !== saved) onCommit(number);
    else cancel();
  };
  return <>
    <input
      aria-label="Print layer height (mm)"
      type="number"
      min={Number.MIN_VALUE}
      max={effectiveMaxMm}
      step="any"
      disabled={!enabled}
      value={text}
      style={{ width: 64 }}
      aria-invalid={enabled && invalid || undefined}
      aria-describedby={message ? statusId : undefined}
      onChange={event => setDraft({ owner: resetKey, value, text: event.target.value })}
      onBlur={apply}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); apply(); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
      }}
    /> mm
    {message && (
      <>
        <span id={statusId} role="status" className={invalid ? 'warn small block' : 'muted small block'}>
          {message}
        </span>
        {invalid && (
          <div className="flex flex-wrap items-center gap-2">
            {text.trim() !== '' && Number.isFinite(number) && (
              <button
                type="button"
                data-print-layer-clamp="true"
                className="text-[11px] font-medium underline underline-offset-2 text-primary hover:opacity-90"
                onClick={() => {
                  const clamped = number <= 0 ? 0.05 : effectiveMaxMm;
                  setDraft({ owner: resetKey, value: clamped, text: String(clamped) });
                  onCommit(clamped);
                }}
              >
                {studioT(locale, 'mfg.print.layerHeight.clampBtn', {
                  mm: number <= 0 ? 0.05 : effectiveMaxMm,
                })}
              </button>
            )}
            <button
              type="button"
              data-print-layer-reset="true"
              className="text-[11px] underline underline-offset-2 text-foreground hover:text-primary"
              onClick={cancel}
            >
              {studioT(locale, 'mfg.print.layerHeight.resetBtn', { mm: saved })}
            </button>
          </div>
        )}
      </>
    )}
  </>;
}
