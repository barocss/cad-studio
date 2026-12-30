import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

export interface BrowserActionConditions {
  readonly currentModel: boolean;
  readonly editing: boolean;
  readonly editingRevealOnly: boolean;
  readonly limitedModelView: boolean;
  readonly limitedRevealView: boolean;
  readonly limitedIsolationView: boolean;
  readonly showingVariant: boolean;
  readonly dragging: boolean;
  dialogPending(): boolean;
}

export type BrowserActionBlockCode =
  | 'WAIT_MODEL_REVEAL'
  | 'FINISH_EDIT_REVEAL'
  | 'RETURN_MODEL_REVEAL'
  | 'FINISH_DRAG_REVEAL'
  | 'FINISH_DIALOG_REVEAL'
  | 'WAIT_MODEL_ISOLATION'
  | 'FINISH_OP_ISOLATION'
  | 'FINISH_DRAG_ISOLATION';

export const BROWSER_ACTION_REASON_KEY_BY_CODE: Readonly<Record<BrowserActionBlockCode, StudioMessageKey>> = Object.freeze({
  WAIT_MODEL_REVEAL: 'browser.action.waitModelReveal',
  FINISH_EDIT_REVEAL: 'browser.action.finishEditReveal',
  RETURN_MODEL_REVEAL: 'browser.action.returnModelReveal',
  FINISH_DRAG_REVEAL: 'browser.action.finishDragReveal',
  FINISH_DIALOG_REVEAL: 'browser.action.finishDialogReveal',
  WAIT_MODEL_ISOLATION: 'browser.action.waitModelIsolation',
  FINISH_OP_ISOLATION: 'browser.action.finishOpIsolation',
  FINISH_DRAG_ISOLATION: 'browser.action.finishDragIsolation',
});

/** Structured typed block codes for Browser reveal/isolation actions (zero English string matching). */
export function browserActionAvailabilityCodes(state: BrowserActionConditions): {
  readonly reveal: BrowserActionBlockCode | null;
  readonly isolation: BrowserActionBlockCode | null;
} {
  const reveal: BrowserActionBlockCode | null = !state.currentModel
    ? 'WAIT_MODEL_REVEAL'
    : state.editing || state.editingRevealOnly
      ? 'FINISH_EDIT_REVEAL'
      : state.limitedModelView || state.limitedRevealView
        ? 'RETURN_MODEL_REVEAL'
        : state.dragging
          ? 'FINISH_DRAG_REVEAL'
          : state.dialogPending()
            ? 'FINISH_DIALOG_REVEAL'
            : null;
  const isolation: BrowserActionBlockCode | null = !state.currentModel || state.showingVariant
    ? 'WAIT_MODEL_ISOLATION'
    : state.editing || state.limitedModelView || state.limitedIsolationView
      ? 'FINISH_OP_ISOLATION'
      : state.dragging || state.dialogPending()
        ? 'FINISH_DRAG_ISOLATION'
        : null;
  return { reveal, isolation };
}

/** Each action reports its first blocking condition in the order the Browser presents it. */
export function browserActionAvailability(
  state: BrowserActionConditions,
  locale: StudioLocale = loadStudioLocale(),
) {
  const codes = browserActionAvailabilityCodes(state);
  return {
    reveal: codes.reveal ? studioT(locale, BROWSER_ACTION_REASON_KEY_BY_CODE[codes.reveal]) : null,
    isolation: codes.isolation ? studioT(locale, BROWSER_ACTION_REASON_KEY_BY_CODE[codes.isolation]) : null,
  };
}
