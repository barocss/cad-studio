import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { buildActiveBracketSimilarityDoc } from '@barocss/cad-model/app';
import { circleHoleLoop, groupSketchCirclesAsRigidBlock } from '@barocss/cad-model/sketch';
import type { KernelQaTranslateFn } from './index';
export type { KernelQaTranslateFn };

/** Translates a `kernelQa.*` i18n key when Studio `t` is provided, falling back to `fallback` when omitted or unresolved. */
export function trKernelQa(
  t: KernelQaTranslateFn | undefined,
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
): string {
  if (!t) return fallback;
  const out = t(key, vars);
  return out && out !== key ? out : fallback;
}

/**
 * Verifies truthful document integrity for Refusal / Collapse / Policy probes (#1969):
 * 1. Pre-probe serialized `doc` baseline must equal post-probe `doc` (the probe itself never mutates `doc`).
 * 2. When mounted in Studio (`sandboxIsolated !== undefined`), the lab fixture MUST be isolated inside the
 *    `Labs Demo` sandbox (`sandboxIsolated === true`) AND the user's preserved origin document baseline
 *    (`isOriginDocIntact`) must remain 100% untouched — preventing false `Doc intact: YES` on an overwritten user doc.
 */
export function verifyKernelProbeDocIntact(
  beforeProbeJson: string,
  afterProbeDoc: StudioDoc,
  sandboxIsolated?: boolean,
  isOriginDocIntact?: () => boolean,
): boolean {
  if (JSON.stringify(afterProbeDoc) !== beforeProbeJson) return false;
  if (sandboxIsolated === false) return false;
  if (isOriginDocIntact && !isOriginDocIntact()) return false;
  return true;
}

export function formatDocIntactLabel(intact: boolean, t?: KernelQaTranslateFn): string {
  return intact
    ? trKernelQa(t, 'kernelQa.common.docIntactYes', 'Doc intact: YES')
    : trKernelQa(t, 'kernelQa.common.docIntactNo', 'Doc intact: NO');
}

export function formatProbeSummaryDocIntact(
  rawSummary: string,
  intact: boolean,
  t?: KernelQaTranslateFn,
): string {
  const label = formatDocIntactLabel(intact, t);
  if (/Doc intact:\s*(?:YES|NO)/i.test(rawSummary)) {
    return rawSummary.replace(/Doc intact:\s*(?:YES|NO)/i, label);
  }
  return `${rawSummary} · ${label}`;
}

/** Builds the active bracket similarity fixture stamped with `profileSimilarityDemo: 1` (#1969). */
export function buildProfileSimilarityDemoDoc(): StudioDoc {
  const base = buildActiveBracketSimilarityDoc();
  return {
    ...base,
    parameters: {
      ...base.parameters,
      profileSimilarityDemo: 1,
    },
  };
}

function boxPart(min: [number, number], max: [number, number], height: number): StudioDoc {
  let doc = emptyDoc();
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    min,
    max,
  });
  return withNode(doc, { kind: 'extrude', sketch: 0, height });
}

function plateWithHolesDoc(circles: { c: [number, number]; r: number }[], width: number, depth: number, height: number): StudioDoc {
  let doc = emptyDoc();
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'polygon',
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    points: [[0, 0], [width, 0], [width, depth], [0, depth]],
    holes: circles.map(c => circleHoleLoop(c.c[0], c.c[1], c.r)),
    outline: {
      points: [[0, 0], [width, 0], [width, depth], [0, depth]],
      circles,
    },
  });
  return withNode(doc, { kind: 'extrude', sketch: 0, height });
}

/** Builds a revolved sleeve housing fixture for FitCouponPanel. */
export function buildFitCouponDemoDoc(boreDia = 57.4): StudioDoc {
  const rIn = boreDia * 0.5;
  const rOut = rIn + 4.0;
  const fullHeight = 45.0;
  const chamfer = 1.0;
  let doc = emptyDoc();
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'polygon',
    plane: { origin: [0, 0, 0], normal: [0, -1, 0], xAxis: [1, 0, 0] },
    points: [
      [rIn, 0],
      [rOut, 0],
      [rOut, fullHeight],
      [rIn + chamfer, fullHeight],
      [rIn, fullHeight - chamfer],
    ],
  });
  doc = withNode(doc, {
    kind: 'revolve',
    sketch: 0,
    axis: 'y',
    origin: [0, 0],
    angle: 360,
  });
  return {
    ...doc,
    parameters: {
      sleeveRefDiameterMM: 57.4,
      sleeveBoreDiameterMM: boreDia,
      sleeveEngagementMM: 10.0,
      sleeveWallMM: 4.0,
      sleeveEntryChamferMM: 1.0,
    },
  };
}

/** Builds a hinged enclosure with cable route fixture for HingeCablePanel. */
export function buildHingeCableDemoDoc(): StudioDoc {
  return {
    ...emptyDoc(),
    parameters: {
      hingeCableCutLengthMM: 32,
      hingeCableRadiusMM: 1,
      hingeCableMinClearanceMM: 0.5,
      hingeCableMinDeg: -90,
      hingeCableMaxDeg: 90,
      hingeCableSampleCount: 19,
      hingeCableGuideRadiusMM: 12,
      hingeCableMinBendRadiusMM: 10,
      hingeFixedAnchorX: 30,
      hingeFixedAnchorY: 0,
      hingeFixedAnchorZ: 0,
      hingeMovingAnchorX: 10,
      hingeMovingAnchorY: 0,
      hingeMovingAnchorZ: 0,
      hingeActivePoseDeg: 0,
    },
    instances: [
      {
        id: 'housing',
        name: 'Stationary Housing',
        position: [24, -15, -4],
        rotation: [0, 0, 0],
        doc: boxPart([0, 0], [32, 30], 8),
      },
      {
        id: 'lid',
        name: 'Hinged Lid',
        position: [0, 0, -3],
        rotation: [0, 0, 0],
        doc: boxPart([-14, -4], [12, 4], 6),
      },
      {
        id: 'pinch_tab',
        name: 'Mid-Stroke Pinch Tab',
        position: [19.5, -0.25, -3],
        rotation: [0, 0, 0],
        doc: boxPart([0, 0], [1.0, 0.5], 6),
      },
    ],
  };
}

/** Builds a 60x40 plate with a grouped 3-hole rigid sketch block for RigidBlockPanel. */
export function buildRigidBlockDemoDoc(): StudioDoc {
  const baseDoc = plateWithHolesDoc(
    [
      { c: [10, 10], r: 2 },
      { c: [28, 10], r: 2 },
      { c: [10, 20], r: 2 },
    ],
    60,
    40,
    8,
  );
  const grouped = groupSketchCirclesAsRigidBlock(baseDoc, 0, [0, 1, 2], {
    blockId: 'bolt-triad',
    circleIds: ['A', 'B', 'C'],
  });
  return grouped.ok ? grouped.doc : baseDoc;
}

/** Builds a 5-hole two-plate assembly fixture for BatchFastenerPanel. */
export function buildBatchFastenerDemoDoc(): StudioDoc {
  const topCircles = [
    { c: [15, 15] as [number, number], r: 2.75 },
    { c: [45, 15] as [number, number], r: 2.75 },
    { c: [75, 15] as [number, number], r: 2.75 },
    { c: [15, 40] as [number, number], r: 2.75 },
    { c: [45, 40] as [number, number], r: 3.65 },
  ];
  const botCircles = [
    { c: [15, 15] as [number, number], r: 2.75 },
    { c: [45, 15] as [number, number], r: 2.75 },
    { c: [75, 15] as [number, number], r: 2.75 },
    { c: [15.6, 40] as [number, number], r: 2.75 },
    { c: [45, 40] as [number, number], r: 3.65 },
  ];
  let boltDoc = emptyDoc();
  boltDoc = withNode(boltDoc, {
    kind: 'sketch',
    profile: 'circle',
    plane: { origin: [0, 0, -18], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    center: [0, 0],
    radius: 2.5,
  });
  boltDoc = withNode(boltDoc, { kind: 'extrude', sketch: 0, height: 21 });

  return {
    ...emptyDoc(),
    parameters: { batchFastenerScope: 1 },
    instances: [
      { id: 'plate_bottom', name: 'Bottom Plate (5 holes)', position: [0, 0, 0], rotation: [0, 0, 0], doc: plateWithHolesDoc(botCircles, 90, 55, 6) },
      { id: 'plate_top', name: 'Top Plate (5 holes)', position: [0, 0, 6], rotation: [0, 0, 0], doc: plateWithHolesDoc(topCircles, 90, 55, 6) },
      {
        id: 'fastener_existing_h3',
        name: 'M5x18 (Bolt+Washer+Nut) @ h3',
        position: [75, 15, 12],
        rotation: [0, 0, 0],
        part: { id: 'fastener:M5x18 (Bolt+Washer+Nut)', rev: 'existing-h3', source: 'plate_top/h3::plate_bottom/h3' },
        doc: boltDoc,
      },
    ],
  };
}
