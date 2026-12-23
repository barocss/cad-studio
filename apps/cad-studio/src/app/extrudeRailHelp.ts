import type { Ctx } from '@barocss/cad-model/app';
import { extrudeCommand, extrudeProfile } from '@barocss/cad-model/app';
import { featureId } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { isBodySelectedExtrudeGuard } from './starterCatalogs';

/** Describe the same profile resolver used by Extrude, without selecting or building anything. */
export function extrudeRailHelp(
  ctx: Ctx,
  current: boolean,
  locale: StudioLocale = loadStudioLocale(),
): { ok: boolean; reason: string; description: string } {
  const guidance = studioT(locale, 'extrudeHelp.guidance');
  if (!current) {
    return {
      ok: false,
      reason: studioT(locale, 'extrudeHelp.notCurrent'),
      description: guidance,
    };
  }
  if (isBodySelectedExtrudeGuard('extrude', ctx.selection)) {
    return {
      ok: false,
      reason: studioT(locale, 'prereq.extrudePickFaceOrSketch'),
      description: guidance,
    };
  }
  const available = extrudeCommand.available(ctx);
  if (!available.ok) return { ok: false, reason: available.reason, description: guidance };
  if (ctx.selection.faces.length >= 2 && !ctx.selection.edges.length && !ctx.selection.sketches?.length) {
    return {
      ok: true,
      reason: '',
      description: guidance,
    };
  }
  const profile = extrudeProfile(ctx);
  if (!profile) {
    return {
      ok: false,
      reason: studioT(locale, 'extrudeHelp.noProfile'),
      description: guidance,
    };
  }
  if (profile.fresh) {
    const face = ctx.selection.faces[0];
    return {
      ok: true,
      reason: '',
      description: studioT(locale, 'extrudeHelp.targetFace', {
        face: face.face + 1,
        body: ctx.bodies[face.body].key,
        guidance,
      }),
    };
  }
  const selected = !!ctx.selection.sketches?.length;
  const hasRegion = (ctx.selection.profileRegions?.indices.length ?? 0) >= 1;
  const key = selected
    ? (hasRegion ? 'extrudeHelp.targetSketchRegionSelected' : 'extrudeHelp.targetSketchSelected')
    : (hasRegion ? 'extrudeHelp.targetSketchRegionDefault' : 'extrudeHelp.targetSketchDefault');
  return {
    ok: true,
    reason: '',
    description: studioT(locale, key, {
      index: profile.index + 1,
      id: featureId(ctx.doc.nodes, profile.index),
      guidance,
    }),
  };
}
