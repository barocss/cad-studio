import { t, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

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
  readonly followUpPromptKey: StudioMessageKey;
  readonly followUpPromptParams: Readonly<Record<string, string>>;
  readonly followUpPrompt: string;
  readonly targetPartId: string;
  readonly targetFaceId: string;
  readonly anchorId: string;
}

function isFiniteVec3(v: readonly [number, number, number]): boolean {
  return Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
}

/**
 * Computes the placement translation that snaps a part's selected anchor directly onto the target
 * point on another part/face, and returns the localized follow-up mate prompt.
 */
export function planAnchoredInsert(
  req: AnchoredInsertRequest,
  locale: StudioLocale = 'en',
): AnchoredInsertPlan {
  if (!req.partId.trim() || !req.partName.trim()) {
    throw new RangeError(t(locale, 'anchoredInsert.error.partIdRequired'));
  }
  if (!req.targetPartId.trim() || !req.targetFaceId.trim()) {
    throw new RangeError(t(locale, 'anchoredInsert.error.targetRequired'));
  }
  if (
    !isFiniteVec3(req.anchor.position) ||
    !isFiniteVec3(req.anchor.normal) ||
    !isFiniteVec3(req.targetPosition) ||
    !isFiniteVec3(req.targetNormal)
  ) {
    throw new RangeError(t(locale, 'anchoredInsert.error.invalidVector'));
  }

  const [tx, ty, tz] = req.targetPosition;
  const [ax, ay, az] = req.anchor.position;
  const dot =
    req.anchor.normal[0] * req.targetNormal[0] +
    req.anchor.normal[1] * req.targetNormal[1] +
    req.anchor.normal[2] * req.targetNormal[2];
  const oppositeAligned = dot <= -0.95;

  const followUpPromptKey: StudioMessageKey = oppositeAligned
    ? 'anchoredInsert.prompt.fastened'
    : 'anchoredInsert.prompt.coincident';
  const followUpPromptParams: Readonly<Record<string, string>> = Object.freeze({
    partName: req.partName,
    anchorLabel: req.anchor.label,
    targetPartId: req.targetPartId,
  });

  return {
    partId: req.partId,
    partName: req.partName,
    placementTranslation: [
      Math.round((tx - ax) * 1e6) / 1e6,
      Math.round((ty - ay) * 1e6) / 1e6,
      Math.round((tz - az) * 1e6) / 1e6,
    ],
    suggestedMateKind: oppositeAligned ? 'fastened' : 'coincident',
    followUpPromptKey,
    followUpPromptParams,
    followUpPrompt: t(locale, followUpPromptKey, followUpPromptParams),
    targetPartId: req.targetPartId,
    targetFaceId: req.targetFaceId,
    anchorId: req.anchor.id,
  };
}
