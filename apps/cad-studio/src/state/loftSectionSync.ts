import { loftCommand } from '@barocss/cad-model/app';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';

/**
 * Synchronizes internal cloned `loft.sections[k].sketch` loop nodes whenever any upstream
 * source sketch in `loft.from` (or an upstream offset plane) is modified in History editing
 * so both live preview and Apply immediately rebuild the loft geometry (#1623).
 */
export function syncLoftSectionsFromSourceSketches(
  doc: Pick<StudioDoc, 'format' | 'schema' | 'nextId' | 'units' | 'parameters'>,
  beforeNodes: readonly ModelNode[],
  afterNodes: readonly ModelNode[],
): ModelNode[] {
  const out = [...afterNodes];
  let changed = false;

  for (let loftIdx = 0; loftIdx < out.length; loftIdx++) {
    const loft = out[loftIdx];
    if (!loft || loft.kind !== 'loft' || !Array.isArray(loft.from) || loft.from.length !== loft.sections.length) {
      continue;
    }
    if (loft.guide || loft.guides) continue;
    if (!loft.from.every(srcIdx => typeof srcIdx === 'number' && out[srcIdx]?.kind === 'sketch')) {
      continue;
    }

    const upstreamChanged = loft.from.some(srcIdx => beforeNodes[srcIdx] !== out[srcIdx])
      || out.slice(0, loftIdx).some((node, idx) =>
        (node.kind === 'offset-plane' || node.kind === 'plane-along-path' || node.kind === 'tangent-plane')
        && beforeNodes[idx] !== node,
      );
    if (!upstreamChanged || !loftCommand.build) continue;

    try {
      const rebuiltDoc = loftCommand.build(
        {
          doc: {
            format: doc.format,
            schema: doc.schema,
            nextId: doc.nextId,
            units: doc.units,
            parameters: doc.parameters,
            nodes: out.slice(0, loftIdx),
          } as StudioDoc,
          bodies: [],
          selection: { faces: [], edges: [], bodies: [], sketches: [...loft.from] },
        },
        { smooth: loft.smooth ? 'yes' : 'no', guide: '', guideB: '' },
      );
      const rebuiltLoft = rebuiltDoc.nodes.at(-1);
      if (!rebuiltLoft || rebuiltLoft.kind !== 'loft' || rebuiltLoft.sections.length !== loft.sections.length) {
        continue;
      }

      const nextSections = loft.sections.map((sec, k) => {
        const rebuiltSec = rebuiltLoft.sections[k];
        if (!rebuiltSec) return sec;
        const rebuiltSketch = rebuiltDoc.nodes[rebuiltSec.sketch];
        const existingSketch = out[sec.sketch];
        if (rebuiltSketch?.kind === 'sketch' && existingSketch?.kind === 'sketch') {
          out[sec.sketch] = {
            ...rebuiltSketch,
            ...(existingSketch.id ? { id: existingSketch.id } : {}),
          };
          changed = true;
        }
        if ('z' in rebuiltSec && rebuiltSec.z !== undefined && 'z' in sec && sec.z !== undefined && sec.z !== rebuiltSec.z) {
          changed = true;
          return { sketch: sec.sketch, z: rebuiltSec.z };
        }
        return sec;
      });
      if (changed) {
        out[loftIdx] = { ...loft, sections: nextSections };
      }
    } catch {
      // If the intermediate draft cannot form a valid loft yet, leave sections unchanged so preview/apply reports the error.
    }
  }

  return changed ? out : [...afterNodes];
}
