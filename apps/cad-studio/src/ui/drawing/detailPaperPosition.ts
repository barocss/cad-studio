import type { DrawingDetail } from '@barocss/cad-model/drawing';
import type { DrawingSettings } from '@barocss/cad-model/drawing';

/** Reset only an existing detail's sheet-space override, never its model-space crop or annotations. */
export function resetDetailPaperPosition(settings: DrawingSettings, detail: DrawingDetail): DrawingSettings {
  if (!detail.at || !settings.details?.includes(detail)) return settings;
  const { at: _at, ...automatic } = detail;
  void _at;
  return { ...settings, details: settings.details.map(d => d === detail ? automatic : d) };
}
