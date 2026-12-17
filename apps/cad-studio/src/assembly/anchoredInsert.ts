export interface PartAnchorPoint {
  readonly id: string;
  readonly label: string;
  readonly position: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
}

export interface AnchoredInsertRequest {
  readonly partId: string;
  readonly partName: string;
  readonly anchor: PartAnchorPoint;
  readonly targetPartId: string;
  readonly targetFaceId: string;
  readonly targetPosition: readonly [number, number, number];
  readonly targetNormal: readonly [number, number, number];
}

export interface AnchoredInsertPlan {
  readonly partId: string;
  readonly partName: string;
  readonly placementTranslation: readonly [number, number, number];
  readonly suggestedMateKind: 'fastened' | 'coincident';
  readonly followUpPrompt: string;
  readonly targetPartId: string;
  readonly targetFaceId: string;
  readonly anchorId: string;
}

/**
 * Computes the placement translation that snaps a part's selected anchor directly onto the target
 * point on another part/face, and returns the suggested follow-up mate prompt.
 */
export function planAnchoredInsert(req: AnchoredInsertRequest): AnchoredInsertPlan {
  const [tx, ty, tz] = req.targetPosition;
  const [ax, ay, az] = req.anchor.position;
  const dot =
    req.anchor.normal[0] * req.targetNormal[0] +
    req.anchor.normal[1] * req.targetNormal[1] +
    req.anchor.normal[2] * req.targetNormal[2];
  const oppositeAligned = dot <= -0.95;

  return {
    partId: req.partId,
    partName: req.partName,
    placementTranslation: [
      Math.round((tx - ax) * 1e6) / 1e6,
      Math.round((ty - ay) * 1e6) / 1e6,
      Math.round((tz - az) * 1e6) / 1e6,
    ],
    suggestedMateKind: oppositeAligned ? 'fastened' : 'coincident',
    followUpPrompt: `Add ${oppositeAligned ? 'fastened' : 'coincident'} mate between ${req.partName} (${req.anchor.label}) and ${req.targetPartId}?`,
    targetPartId: req.targetPartId,
    targetFaceId: req.targetFaceId,
    anchorId: req.anchor.id,
  };
}
