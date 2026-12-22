import { collectRetainedRegionMasterSketches } from './commandFirstProfile';
import { useMemo } from 'react';
import type { Selection } from '@barocss/cad-model/app';
import { unusedSketches } from '@barocss/cad-model/app/profiles';
import { offsetFaceGroup, type StudioDoc } from '@barocss/cad-model/doc';
import type { SketchState } from '../viewport/Viewport';
import { freeSketchProfile } from './freeSketchProfile';

export function useStudioProfilePresentation(
  authoredNodes: StudioDoc['nodes'],
  evaluated: StudioDoc,
  parameters: StudioDoc['parameters'],
  { sketches, profileRegions }: Pick<Selection, 'sketches' | 'profileRegions'>,
  sketch: SketchState | null,
) {
  const retainedProfiles = useMemo(() => new Set(collectRetainedRegionMasterSketches(evaluated.nodes)), [evaluated.nodes]);
  const freeSketches = useMemo(() => {
    const base = unusedSketches(evaluated.nodes, true);
    if (retainedProfiles.size === 0) return base;
    const merged = new Set(base);
    for (const idx of retainedProfiles) {
      const target = evaluated.nodes[idx];
      if (target && (target.kind === 'sketch' || target.kind === 'driven-sketch' || target.kind === 'fit-mesh-section')) {
        merged.add(idx);
      }
    }
    return [...merged].sort((a, b) => a - b);
  }, [evaluated.nodes, retainedProfiles]);
  const innerSteps = useMemo(() => new Set(authoredNodes.flatMap((node, index) => {
    const group = 'made' in node ? node.made : undefined;
    if (!group?.nodes) return [];
    if (group.command === 'offset-face' && !offsetFaceGroup(authoredNodes, index)) return [];
    const first = index - group.nodes + 1;
    return Array.from({ length: group.nodes - 1 }, (_, step) => first + step);
  })), [authoredNodes]);
  const profiles = useMemo(() => sketch ? [] : freeSketches.map(index => {
    const { rings, outerCount, canPickRegion, ringClosed } = freeSketchProfile(evaluated, index, parameters);
    const pickedRegions = canPickRegion && profileRegions?.sketch === index ? profileRegions.indices : undefined;
    return { id: index, rings, ringClosed, picked: !!sketches?.includes(index), outerCount, canPickRegion, pickedRegions, retained: retainedProfiles.has(index) };
  }), [freeSketches, evaluated, parameters, sketches, profileRegions, retainedProfiles, sketch]);
  return { freeSketches, innerSteps, profiles };
}
