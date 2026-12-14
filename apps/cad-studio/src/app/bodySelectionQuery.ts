import { bodyName, lookOf, materialIdOf } from '@barocss/cad-model/app';
import { bodyKeyFor, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export const BODY_SELECTION_QUERY_MAX = 256;
export type BodySelectionMaterial = { kind: 'any' } | { kind: 'unspecified' } | { kind: 'id'; id: string };
export interface BodySelectionQuery { name: string; material: BodySelectionMaterial }
export interface BodySelectionMatch { index: number; key: string; name: string; materialId: string | undefined }
export type BodySelectionReasonCode = 'too-long' | 'choose-material' | 'empty-query' | 'no-matches';
export interface BodySelectionQueryResult {
  matches: BodySelectionMatch[];
  reason: string | null;
  reasonCode?: BodySelectionReasonCode;
}

/** Read-only preview. Callers must revalidate document/evaluation ownership before explicit selection. */
export function bodySelectionQuery(doc: StudioDoc, bodies: readonly BodyResult[], query: BodySelectionQuery): BodySelectionQueryResult {
  const locale = loadStudioLocale();
  const refuse = (reason: string, reasonCode: BodySelectionReasonCode): BodySelectionQueryResult => ({ matches: [], reason, reasonCode });
  if (query.name.length > BODY_SELECTION_QUERY_MAX) return refuse(studioT(locale, 'query.err.tooLong', { max: BODY_SELECTION_QUERY_MAX }), 'too-long');
  const needle = query.name.trim().toLowerCase(), material = query.material;
  if (material.kind === 'id' && !material.id) return refuse(studioT(locale, 'query.err.chooseMaterial'), 'choose-material');
  if (!needle && material.kind === 'any') return refuse(studioT(locale, 'query.err.empty'), 'empty-query');
  const matches: BodySelectionMatch[] = [];
  const counts = new Map<string, number>();
  for (const body of bodies) counts.set(body.key, (counts.get(body.key) ?? 0) + 1);
  bodies.forEach((body, index) => {
    const ref = body.ref, output = doc.outputs[body.key];
    if (!ref || !Number.isInteger(ref.node) || ref.node < 0 || !doc.nodes[ref.node]
      || body.key.includes('/') || counts.get(body.key) !== 1 || !output || output.node !== ref.node || output.side !== ref.side
      || bodyKeyFor(doc.nodes, ref.node, ref.side) !== body.key || lookOf(doc, body).hidden) return;
    const name = bodyName(doc, body), materialId = materialIdOf(doc, body);
    if (!name.toLowerCase().includes(needle)) return;
    if (material.kind === 'unspecified' && materialId !== undefined || material.kind === 'id' && materialId !== material.id) return;
    matches.push({ index, key: body.key, name, materialId });
  });
  return matches.length
    ? { matches, reason: null }
    : { matches, reason: studioT(locale, 'query.err.noMatches'), reasonCode: 'no-matches' };
}
