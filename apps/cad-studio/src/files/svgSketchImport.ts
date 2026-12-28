import { svgToSketchCurves, type SvgSketchSegment } from '@barocss/cad';
import type { SketchNode } from '@barocss/cad-model/doc';

type LoopSeg = Extract<SketchNode, { profile: 'loop' }>['segments'][number];

export interface ImportedSvgSketchResult {
  readonly node: SketchNode;
  readonly openPathNodes: readonly SketchNode[];
  readonly profileCount: number;
  readonly holeCount: number;
  readonly openPathCount: number;
  readonly curveCount: number;
  readonly warningCount: number;
}

function convertSvgSegmentsToLoopSegments(segments: readonly SvgSketchSegment[]): LoopSeg[] {
  const out: LoopSeg[] = [];
  for (const seg of segments) {
    if (seg.kind === 'line') {
      out.push({ kind: 'line', start: [seg.start[0], seg.start[1]] });
    } else if (seg.kind === 'arc') {
      out.push({
        kind: 'arc',
        start: [seg.start[0], seg.start[1]],
        center: [seg.center[0], seg.center[1]],
        direction: seg.direction,
      });
    } else if (seg.kind === 'nurbs') {
      out.push({
        kind: 'nurbs',
        start: [seg.start[0], seg.start[1]],
        degree: seg.degree,
        knots: [...seg.knots],
        controlPoints: seg.controlPoints.map(p => [p[0], p[1]] as [number, number]),
        ...(seg.weights ? { weights: [...seg.weights] } : {}),
      });
    }
  }
  return out;
}

/**
 * Converts a vector `.svg` document into a BaroCSS CAD `SketchNode` (`profile: 'loop'`)
 * using `@barocss/cad`'s analytic `svgToSketchCurves` importer.
 */
export function importSvgToSketchNode(svgText: string, name?: string): ImportedSvgSketchResult {
  const parsed = svgToSketchCurves(svgText);
  const outerLoops: LoopSeg[][] = [];
  const holeLoops: LoopSeg[][] = [];

  for (const profile of parsed.profiles) {
    const outer = convertSvgSegmentsToLoopSegments(profile.outer);
    if (outer.length >= 2) outerLoops.push(outer);
    for (const hole of profile.holes) {
      const holeSegs = convertSvgSegmentsToLoopSegments(hole);
      if (holeSegs.length >= 2) holeLoops.push(holeSegs);
    }
  }

  const openPathLoops: LoopSeg[][] = [];
  for (const openPath of parsed.openPaths) {
    const segs = convertSvgSegmentsToLoopSegments(openPath.segments);
    if (segs.length >= 1) {
      const last = openPath.segments[openPath.segments.length - 1];
      segs.push({ kind: 'line', start: [last.end[0], last.end[1]] });
      openPathLoops.push(segs);
    }
  }

  let closed = true;
  let openPathNodes: SketchNode[] = [];
  if (outerLoops.length === 0 && openPathLoops.length > 0) {
    closed = false;
    outerLoops.push(...openPathLoops);
  } else if (openPathLoops.length > 0) {
    // Preserve open paths alongside closed profiles as separate open SketchNodes (#1619).
    openPathNodes = openPathLoops.map((segments, idx) => ({
      kind: 'sketch',
      profile: 'loop',
      segments,
      closed: false,
      ...(name ? { name: `${name} open ${idx + 1}` } : {}),
    }));
  }

  if (outerLoops.length === 0) {
    throw new Error('SVG contains no importable vector paths, circles, or polygons.');
  }

  const [first, ...restRegions] = outerLoops;
  const node: SketchNode = {
    kind: 'sketch',
    profile: 'loop',
    segments: first,
    ...(closed ? {} : { closed: false }),
    ...(restRegions.length > 0 ? { regions: restRegions } : {}),
    ...(holeLoops.length > 0 ? { holes: holeLoops } : {}),
    ...(name ? { name } : {}),
  };

  return {
    node,
    openPathNodes,
    profileCount: parsed.profiles.length,
    holeCount: holeLoops.length,
    openPathCount: parsed.openPaths.length,
    curveCount: parsed.curves.length,
    warningCount: parsed.warnings.length,
  };
}
