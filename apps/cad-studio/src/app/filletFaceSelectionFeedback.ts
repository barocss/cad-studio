import type { Active } from './commandState';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

/** Presentation only: suppress only the exact build error for an incomplete face pick. */
export function filletFaceSelectionFeedback(active: Active): { text: string; hideError: boolean } | undefined {
  const type = active.fillet?.type;
  if (!type || type === 'edge' || active.cmd.id !== (type === 'face' ? 'face-fillet' : 'full-round')) return;
  const picks = active.ctx.selection.faces;
  if (picks.some(p => !active.ctx.bodies[p.body]?.mesh.faces[p.face])) return;
  const waiting = type === 'face' ? picks.length < 2 : picks.length === 0;
  const available = active.cmd.available(active.ctx);
  if (waiting) {
    const locale = loadStudioLocale();
    const text = type === 'full-round' ? studioT(locale, 'fillet.face.pickFullRound')
      : picks.length === 0 ? studioT(locale, 'fillet.face.pickFirst') : studioT(locale, 'fillet.face.pickSecond');
    const error = active.error;
    const hideError = !available.ok && active.preview === 'error' && error?.title === 'Invalid input'
      && error.hint === `Error: ${available.reason}` && error.detail === '';
    return { text, hideError };
  }
  if (!available.ok) return;
  return { text: picks.map(p => active.ctx.bodies[p.body]?.mesh?.faces[p.face]?.name).filter(Boolean).join(' · '), hideError: false };
}
