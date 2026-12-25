import { useMemo } from 'react';
import type { Selection } from '@barocss/cad-model/app';
import { unusedSketches } from '@barocss/cad-model/app/profiles';
import { offsetFaceGroup, type StudioDoc } from '@barocss/cad-model/doc';
import { readOpenPathSweepMeta } from '../sketch/openPathSweepBridge';
import type { SketchState } from '../viewport/Viewport';
import { freeSketchProfile } from './freeSketchProfile';

export function useStudioProfilePresentation(
  authoredNodes: StudioDoc['nodes'],
  evaluated: StudioDoc,
  parameters: StudioDoc['parameters'],
  { sketches, profileRegions }: Pick<Selection, 'sketches' | 'profileRegions'>,
  sketch: SketchState | null,
) {
  const internalSweepSections = useMemo(() => {
    const hidden = new Set<number>();
    for (const node of evaluated.nodes) {
      const meta = readOpenPathSweepMeta(node);
      if (meta?.internalSectionSketch !== undefined && meta.internalSectionSketch !== null) {
        hidden.add(meta.internalSectionSketch);
      }
    }
    return hidden;
  }, [evaluated.nodes]);
  const freeSketches = useMemo(
    () => unusedSketches(evaluated.nodes, true).filter(idx => !internalSweepSections.has(idx)),
    [evaluated.nodes, internalSweepSections],
  );
  const innerSteps = useMemo(() => new Set([
    ...internalSweepSections,
    ...authoredNodes.flatMap((node, index) => {
    if (node.kind === 'linear-pattern' && index > 0) {
      const prev = authoredNodes[index - 1];
      if (prev?.kind === 'linear-pattern' && node.parent.side === 'solid' && node.parent.node === index - 1) {
        return [index - 1];
      }
    }
    const group = 'made' in node ? node.made : undefined;
    if (!group?.nodes) return [];
    if (group.command === 'offset-face' && !offsetFaceGroup(authoredNodes, index)) return [];
    const first = index - group.nodes + 1;
    return Array.from({ length: group.nodes - 1 }, (_, step) => first + step);
  }),
  ]), [authoredNodes, internalSweepSections]);
  const retainedProfiles = useMemo(() => new Set(evaluated.nodes.flatMap(node =>
    node.kind === 'region-extrude' ? [node.sketch] : [])), [evaluated.nodes]);
  const profiles = useMemo(() => sketch ? [] : freeSketches.map(index => {
    const { rings, outerCount, canPickRegion, ringClosed } = freeSketchProfile(evaluated, index, parameters);
    const pickedRegions = canPickRegion && profileRegions?.sketch === index ? profileRegions.indices : undefined;
    return { id: index, rings, ringClosed, picked: !!sketches?.includes(index), outerCount, canPickRegion, pickedRegions, retained: retainedProfiles.has(index) };
  }), [freeSketches, evaluated, parameters, sketches, profileRegions, retainedProfiles, sketch]);
  return { freeSketches, innerSteps, profiles };
}
