import type { StudioDoc } from '@barocss/cad-model/doc';

/** Match Model's active linked-housing scope without reading/repairing a possibly refused reference. */
export function bomHasLinkedHousing(doc: StudioDoc): boolean {
  return doc.nodes.some(node => node.kind === 'bearing' && !node.suppressed && node.housingRef !== undefined)
    || !!doc.instances?.some(instance => bomHasLinkedHousing(instance.doc));
}
