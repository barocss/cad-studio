import { useMemo, useState } from 'react';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { Active } from '../app/commandState';
import type { useScenePoses } from '../state/useScenePoses';
import type { useSectionState } from './useSectionState';
import type { SketchState } from './Viewport';
import { DEFAULT_SECTION_OUTLINE_COLOR, DEFAULT_SECTION_OUTLINE_WIDTH } from './viewportSceneShared';
import { hatchSpacing, sectionPlanes, sectionHatch, type Section } from './sectionView';
import { sectionHandles } from '../ui/SectionBar';
import { placedSectionHandleBox } from './sectionSpan';
export function useSectionDisplay({ bodies, instancesPlaced, placedHandleBounds, section, sketch, gpuSection, shownBodies, sectionBodies, sectionExactShown, sectionLive, active, dragSection, placedDragSection, excludedInstances, units, hiddenBodies, isolatedBodies, isolatedInstances, instanceLooks }: {
  bodies: BodyResult[]; instancesPlaced: ReturnType<typeof useScenePoses>['instancesPlaced']; section: Section | null;
  placedHandleBounds: Parameters<typeof placedSectionHandleBox>[1];
  sketch: SketchState | null; gpuSection: boolean; shownBodies: BodyResult[]; sectionBodies: BodyResult[] | null;
  sectionExactShown: boolean; sectionLive: ReturnType<typeof useSectionState>['sectionLive']; active: Active | null;
  dragSection: ReturnType<typeof useSectionState>['dragSection']; placedDragSection: ReturnType<typeof useSectionState>['dragSection']; excludedInstances?: readonly string[];
  units?: string | null;
  hiddenBodies?: ReadonlySet<number>;
  isolatedBodies?: ReadonlySet<number>;
  isolatedInstances?: readonly string[];
  instanceLooks?: ReadonlyMap<string, ReadonlyMap<string, { hidden?: boolean }>>;
}) {
  // The part's and its placed parts' box: visible bodies only (#2045) so hidden bodies never push the initial cut
  // plane off-model; falls back to all bodies when everything is hidden so section handles stay well-defined.
  const sectionBox = useMemo(() => {
    const visibleBodies = bodies.filter((_, idx) => {
      if (hiddenBodies?.has(idx)) return false;
      if (isolatedBodies && isolatedBodies.size > 0 && !isolatedBodies.has(idx)) return false;
      return true;
    });
    const visiblePlaced = instancesPlaced
      .filter(inst => !isolatedInstances || isolatedInstances.length === 0 || isolatedInstances.includes(inst.id))
      .flatMap(inst => inst.bodies.filter(body => !instanceLooks?.get(inst.id)?.get(body.key)?.hidden));
    const visible = [...visibleBodies, ...visiblePlaced];
    const all = visible.length ? visible : [...bodies, ...instancesPlaced.flatMap(i => i.bodies)];
    if (!all.length) return { min: [0, 0, 0] as Vec3, max: [0, 0, 0] as Vec3 };
    return { min: [0, 1, 2].map(i => Math.min(...all.map(b => b.mesh.bounds.min[i]))) as Vec3, max: [0, 1, 2].map(i => Math.max(...all.map(b => b.mesh.bounds.max[i]))) as Vec3 };
  }, [bodies, instancesPlaced, hiddenBodies, isolatedBodies, isolatedInstances, instanceLooks]);
  // The hatch on the cut (G19.3; on by default): on the GPU in the caps' shader while the planes move; as lines on
  // WebGL2's clipped caps and on the exact section's cut faces (either renderer).
  const [sectionHatchOn, setSectionHatchOn] = useState(true);
  const [sectionOutlineOn, setSectionOutlineOn] = useState(false);
  const [sectionOutlineColor, setSectionOutlineColor] = useState(DEFAULT_SECTION_OUTLINE_COLOR);
  const [sectionOutlineWidth, setSectionOutlineWidth] = useState(DEFAULT_SECTION_OUTLINE_WIDTH);
  const hatchStep = useMemo(() => hatchSpacing(sectionBox), [sectionBox]);
  const outlineProps = useMemo(
    () => (sectionOutlineOn ? { outline: sectionOutlineColor, outlineWidth: sectionOutlineWidth } : {}),
    [sectionOutlineOn, sectionOutlineColor, sectionOutlineWidth],
  );
  const sectionClip = useMemo(() => section && !sketch ? { planes: sectionPlanes(section), excludedInstances: section.planes.length === 1 ? excludedInstances : undefined, bodies: gpuSection ? (shownBodies === sectionBodies && !sectionExactShown) : true, hatch: sectionHatchOn ? hatchStep : null, cutout: section.mode === 'cutout', ...outlineProps } : null, [section, sketch, gpuSection, shownBodies, sectionBodies, sectionExactShown, sectionHatchOn, hatchStep, excludedInstances, outlineProps]);
  const handles = (s: Section) => {
    if (active || sketch) return [];
    const box = bodies.length ? sectionBox : placedSectionHandleBox(s, placedHandleBounds);
    return box ? sectionHandles(s, box, bodies.length ? dragSection : placedDragSection, units) : [];
  };
  const sectionDrag = section ? handles(section) : [];
  // (R1c (3c): a dragged plane's clip and handles, made as the App's are — SceneViewport draws them in each frame of the
  // drag on WebGPU, the App not rendering. On WebGL2 the App does, so there is none.)
  const sectionLiveView = gpuSection && !sketch ? {
    store: sectionLive,
    clip: (s: Section) => ({ planes: sectionPlanes(s), excludedInstances: s.planes.length === 1 ? excludedInstances : undefined, bodies: shownBodies === sectionBodies && !sectionExactShown, hatch: sectionHatchOn ? hatchStep : null, cutout: s.mode === 'cutout', ...outlineProps }),
    handles,
  } : null;
  const sectionHatchLines = useMemo(() => section && !sketch && sectionHatchOn && shownBodies === sectionBodies && (!gpuSection || sectionExactShown) ? sectionHatch(shownBodies, sectionPlanes(section), hatchStep) : null,
    [section, sketch, sectionHatchOn, shownBodies, sectionBodies, gpuSection, sectionExactShown, hatchStep]);

  return { sectionBox, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth, hatchStep, sectionClip, sectionLiveView, sectionHatchLines, sectionDrag };
}
