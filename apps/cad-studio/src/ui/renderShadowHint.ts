import type { RenderLight } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export function pointShadowConflict(lights: readonly RenderLight[], index: number): string | null {
  const points = lights.map((light, i) => ({ light, i })).filter(({ light }) => light.kind === 'point').slice(0, 8);
  if (!points.some(({ i }) => i === index)) return null;
  const active = points.find(({ light, i }) => i !== index && light.castShadow);
  return active ? `Point ${active.i + 1} already casts shadows. Turn off Shadow on Point ${active.i + 1}, then enable Shadow on Point ${index + 1}.` : null;
}
export function shadowRadiusHint(light: Exclude<RenderLight, { kind: 'directional' }>): string {
  const locale = loadStudioLocale();
  if (light.castShadow) return studioT(locale, 'render.light.shadowRadiusOnHint');
  return light.shadowRadius === undefined
    ? studioT(locale, 'render.light.shadowRadiusDefaultHint')
    : studioT(locale, 'render.light.shadowRadiusSavedHint', { radius: light.shadowRadius });
}
