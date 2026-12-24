import type { SketchState } from '@barocss/cad-model/sketch';

export type SketchWorkPlanePreset = 'xy' | 'xz' | 'yz';

export function sketchWorkPlaneAxes(preset: SketchWorkPlanePreset): {
  xAxis: [number, number, number];
  normal: [number, number, number];
} {
  if (preset === 'xz') {
    return { xAxis: [1, 0, 0], normal: [0, -1, 0] };
  }
  if (preset === 'yz') {
    return { xAxis: [0, 1, 0], normal: [1, 0, 0] };
  }
  return { xAxis: [1, 0, 0], normal: [0, 0, 1] };
}

/**
 * Explicitly switching the sketch work plane preset (`XY | XZ | YZ`) resets
 * the plane origin back to `[0, 0, 0]` and syncs `anchor.kind` to the chosen
 * preset with zero offset instead of keeping a stale snapped face/offset.
 */
export function applySketchWorkPlanePreset(
  prev: SketchState,
  preset: SketchWorkPlanePreset,
): SketchState {
  const axes = sketchWorkPlaneAxes(preset);
  return {
    ...prev,
    plane: {
      origin: [0, 0, 0],
      ...axes,
    },
    anchor: {
      kind: preset,
      offset: 0,
    },
  };
}
