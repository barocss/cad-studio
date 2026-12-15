import type { FriendlyError } from '@barocss/cad-model/engine/errors';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { Active } from './commandState';

/** Call after the live active/source guard. This describes an existing list action,
 * not an association between the refused preview hit and any selected edge. */
export function filletPickFailure(active: Active): FriendlyError {
  const locale = loadStudioLocale();
  const removable = active.cmd.id === 'fillet' && active.fillet?.type === 'edge'
    && active.ctx.selection.edges.some(pick => Number.isInteger(pick.body) && Number.isInteger(pick.edge)
      && !!active.ctx.bodies[pick.body]?.mesh.edges[pick.edge]?.names.join(', '));
  return {
    title: studioT(locale, 'fillet.pickFailure.title'),
    hint: studioT(locale, 'fillet.pickFailure.hint')
      + (removable ? ` ${studioT(locale, 'fillet.pickFailure.removeHint')}` : ''),
    detail: studioT(locale, 'fillet.pickFailure.detail'),
  };
}
