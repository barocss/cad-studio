import type { Command, Ctx } from '@barocss/cad-model/app';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export function footprintBody(ctx: Ctx) {
  const { bodies, faces, edges, vertices, sketches } = ctx.selection;
  if (sketches?.length || ctx.direct?.length || ctx.doc.instances?.length) return null;
  const candidateIndices = new Set<number>([
    ...bodies,
    ...faces.map(f => f.body),
    ...edges.map(e => e.body),
    ...(vertices ?? []).map(v => v.body),
  ]);
  if (candidateIndices.size !== 1) return null;
  const [bodyIndex] = candidateIndices;
  const body = ctx.bodies[bodyIndex];
  if (!body || body.topology?.kind === 'sheet') return null;
  const output = ctx.doc.outputs[body.key];
  return body.ref && output && output.node === body.ref.node && output.side === body.ref.side ? body.key : null;
}

export const PROJECT_TO_SKETCH: Command = {
  id: 'project-to-sketch', label: 'Project to sketch', icon: 'cad-sketch', group: 'create',
  hint: 'Copy the selected solid’s XY material footprint into an editable sketch',
  keywords: 'projection footprint silhouette body sketch',
  available: ctx => footprintBody(ctx)
    ? { ok: true }
    : { ok: false, reason: studioT(loadStudioLocale(), 'derivedSketch.selectOneSolid') },
};
