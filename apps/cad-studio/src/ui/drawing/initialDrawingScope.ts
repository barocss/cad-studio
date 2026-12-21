import type { StudioDoc } from '@barocss/cad-model/doc';
import { defaultDrawing, type DrawingSettings } from '@barocss/cad-model/drawing';
import type { BodyResult } from '@barocss/cad-model/engine';
import { madeBodies } from '@barocss/cad-model/engine/elements';
import type { StudioLocale } from '../../i18n/studioI18n';
import { translateDrawing } from '../../i18n/drawingPanelsI18n';
import { drawingBodyChoices } from './bodyScopeChoices';

/**
 * Determine initial drawing settings when a document enters the Drawing workspace without an explicit saved `scope`:
 * 1. `#660`: If the base part has zero `made` bodies (e.g. pure placed-instance assembly or bought machine-element collection)
 *    while placed instances or bought element bodies exist, default `scope` to `{ kind: 'assembly' }` instead of showing
 *    `"There is no body to draw."`.
 * 2. `#618`: If the base part has multiple bodies mixing exactly 1 native parametric solid (`extrude` / `revolve`) with
 *    non-native `mesh` / `subd` bodies, default `scope` to `{ kind: 'part', body: nativeChoice }` so SubD/mesh cages do not
 *    contaminate the part's projected views and `Auto-Dim` dimensions.
 * 3. Truly empty documents (`0` outputs, `0` instances, `0` bodies) and explicit saved `scope` values remain untouched.
 */
export function resolveInitialDrawingSettings(
  rawWholeSettings: DrawingSettings | undefined,
  sourceDoc: StudioDoc,
  sourceBodies: readonly BodyResult[] | undefined,
): DrawingSettings {
  if (rawWholeSettings?.scope !== undefined) return rawWholeSettings;
  const base = rawWholeSettings ?? defaultDrawing();
  if (base.balloons || base.tables?.some(table => table.from === 'bom')) return base;

  const hasDirectObjects = (sourceDoc.direct?.objects.length ?? 0) > 0;
  const hasBaseOutputs = Object.keys(sourceDoc.outputs ?? {}).length > 0 || hasDirectObjects;
  const madeCount = sourceBodies
    ? madeBodies(sourceDoc.nodes, sourceBodies).length
    : (hasBaseOutputs ? 1 : 0);

  if (!hasDirectObjects && madeCount === 0 && ((sourceDoc.instances?.length ?? 0) > 0 || (sourceBodies?.length ?? 0) > 0)) {
    return { ...base, scope: { kind: 'assembly' } };
  }

  if ((sourceBodies?.length ?? 0) > 1) {
    const nativeChoices = drawingBodyChoices(sourceDoc, sourceBodies!);
    const hasMeshOrSubd = sourceBodies!.some(body => {
      if (body.family === 'mesh') return true;
      const nodeKind = body.ref ? sourceDoc.nodes[body.ref.node]?.kind : undefined;
      return typeof nodeKind === 'string' && nodeKind.startsWith('subd');
    });
    if (nativeChoices.length === 1 && hasMeshOrSubd) {
      return { ...base, scope: { kind: 'part', body: nativeChoices[0] } };
    }
  }

  return base;
}

/** Localize Drawing canvas empty/busy messages while preserving exact English contract strings (#660). */
export function translateDrawingCanvasMessage(locale: StudioLocale, raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  if (!text || /^Nothing to draw\.?$/i.test(text)) {
    return translateDrawing(locale, 'canvas.nothingToDraw');
  }
  if (/^There is no body to draw(?:\s+yet)?\.?$/i.test(text)) {
    return translateDrawing(locale, 'canvas.noBodyToDraw');
  }
  if (/^Projecting views…$/i.test(text) || /^Projecting views\.\.\.$/i.test(text)) {
    return translateDrawing(locale, 'canvas.projectingViews');
  }
  return raw!;
}
