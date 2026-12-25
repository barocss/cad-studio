import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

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

/** Each action reports its first blocking condition in the order the Browser presents it. */
export function browserActionAvailability(state: BrowserActionConditions) {
  const locale = loadStudioLocale();
  const reveal = !state.currentModel
    ? studioT(locale, 'browser.action.waitModelReveal')
    : state.editing || state.editingRevealOnly
      ? studioT(locale, 'browser.action.finishEditReveal')
      : state.limitedModelView || state.limitedRevealView
        ? studioT(locale, 'browser.action.returnModelReveal')
        : state.dragging
          ? studioT(locale, 'browser.action.finishDragReveal')
          : state.dialogPending()
            ? studioT(locale, 'browser.action.finishDialogReveal') : null;
  const isolation = !state.currentModel || state.showingVariant
    ? studioT(locale, 'browser.action.waitModelIsolation')
    : state.editing || state.limitedModelView || state.limitedIsolationView
      ? studioT(locale, 'browser.action.finishOpIsolation')
      : state.dragging || state.dialogPending()
        ? studioT(locale, 'browser.action.finishDragIsolation') : null;
  return { reveal, isolation };
}
