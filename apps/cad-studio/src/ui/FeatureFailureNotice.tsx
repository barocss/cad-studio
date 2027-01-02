import { useEffect, useRef } from 'react';
import { resolvePartsErrorCardLayout } from '../features/parts/partsOverlayAndDropdownGuards';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { humanizeFaceName, humanizeHudStepText } from '../app/humanizeEntityIds';
import type { FeatureFailure } from '../app/failedFeature';
import {
  formatDiagnosticValue,
  diagnosticMetricLabels,
  resolveFeatureDiagnostic,
  type ResolvedDiagnosticEntity,
  type ResolvedFeatureDiagnostic,
  type SafeLimitRepair,
} from '../app/featureDiagnostic';
import {
  formatTextReliefTargetDisplay,
  translateTextReliefKernelRefusal,
} from '../features/plastic/textReliefDiagnosticsAndI18n';
import { formatSafeRepairLabel } from '../modeling/draftRefusalAndI18n';
import { isImeSafeShortcutEvent } from './floatingOverlaySafety';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel, translateHudStepText, translateNoticeText } from '../i18n/fieldsRibbonI18n';
import { t as studioT, type StudioI18nKey, type StudioLocale } from '../i18n/studioI18n';
import { Button } from '@/components/ui/button';
import { Icon } from './atoms';

const VALIDATION_FIELD_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  radius: 'diagnostic.field.radius',
  'end radius': 'diagnostic.field.endRadius',
  distance: 'diagnostic.field.distance',
  'distance 2': 'diagnostic.field.distance2',
  diameter: 'diagnostic.field.diameter',
  length: 'diagnostic.field.length',
  thickness: 'diagnostic.field.thickness',
  'wall thickness': 'diagnostic.field.wallThickness',
  angle: 'diagnostic.field.angle',
  depth: 'diagnostic.field.depth',
  width: 'diagnostic.field.width',
  height: 'diagnostic.field.height',
  pitch: 'diagnostic.field.pitch',
  'scale factor': 'diagnostic.field.scaleFactor',
  factor: 'diagnostic.field.factor',
  'k-factor': 'hud.field.kFactor',
  'k-factor (0.5: estimate)': 'hud.field.kFactorEstimate',
  offset: 'diagnostic.field.offset',
  count: 'diagnostic.field.count',
  clearance: 'diagnostic.field.clearance',
  'draft angle': 'diagnostic.field.draftAngle',
  'bend radius': 'diagnostic.field.bendRadius',
  'leg size': 'diagnostic.field.legSize',
  'hole diameter': 'diagnostic.field.holeDiameter',
  'drill depth': 'diagnostic.field.drillDepth',
  name: 'hud.field.name',
});

function isTextReliefFeature(failedFeature: string | undefined): boolean {
  const feat = (failedFeature ?? '').toLowerCase();
  return (
    feat.includes('text-relief') ||
    feat.includes('text relief') ||
    feat.includes('profile-relief') ||
    feat.includes('profile relief') ||
    feat.includes('텍스트 양각') ||
    feat.includes('텍스트 음각')
  );
}


/** Returns true when `doc` contains a multi-section Ruled Loft and no Fillet/Chamfer features (#1623). */
export function isRuledLoftWithoutFinishDoc(doc?: StudioDoc): boolean {
  if (!doc?.nodes?.length) return false;
  let hasRuledMultiLoft = false;
  for (const node of doc.nodes) {
    if (node.suppressed) continue;
    if (node.kind === 'fillet' || node.kind === 'chamfer') return false;
    if (node.kind === 'loft' && !node.smooth && Array.isArray(node.sections) && node.sections.length >= 3) {
      hasRuledMultiLoft = true;
    }
  }
  return hasRuledMultiLoft;
}

export function localizeValidationFieldLabel(field: string, locale: StudioLocale): string {
  const trimmed = field.trim();
  const key = VALIDATION_FIELD_KEYS[trimmed.toLowerCase()];
  return key ? studioT(locale, key) : trimmed;
}

const RAW_UPPER_CODE_RE = /^[A-Z][A-Z0-9_]{2,}$/;

export function localizeFailureBadge(code: string | undefined, locale: StudioLocale): string | undefined {
  if (!code) return code;
  const upper = code.toUpperCase();
  if (upper === 'SELECTION') return studioT(locale, 'diagnostic.badge.selection');
  if (upper === 'GEOMETRY') return studioT(locale, 'diagnostic.badge.geometry');
  if (upper === 'CAPABILITY' || upper === 'UNSUPPORTED') return studioT(locale, 'diagnostic.badge.capability');
  if (upper === 'EDGE_NOT_SHEET' || upper === 'FACE_NOT_SHEET' || upper === 'NOT_SHEET') {
    return studioT(locale, 'diagnostic.edgeNotSheet.badge');
  }
  if (RAW_UPPER_CODE_RE.test(code.trim())) {
    return studioT(locale, 'diagnostic.badge.geometry');
  }
  return code;
}

/**
 * Sanitizes raw kernel diagnostic detail strings for user-facing display (#920, #964):
 * removes bracketed raw codes like `[EDGE_NOT_SHEET]`, replaces internal topology IDs
 * (`n3.leg0.a|n3.start`, `(b4)`, `b1`), and translates known sheet/surface refusal details.
 */
const MEMBER_LABEL_PREFIX: Readonly<Record<StudioLocale, string>> = Object.freeze({
  en: 'Member #',
  ko: '부재 #',
});

const BODY_LABEL_PREFIX: Readonly<Record<StudioLocale, string>> = Object.freeze({
  en: 'Body ',
  ko: '바디 ',
});

/** Replaces raw internal body/part keys such as `b0_part7`, `(b3)`, or bare `b3` with readable labels (#1398, #1495). */
export function replaceInternalBodyIds(text: string, locale: StudioLocale): string {
  const memberPrefix = MEMBER_LABEL_PREFIX[locale] ?? MEMBER_LABEL_PREFIX.en;
  const bodyPrefix = BODY_LABEL_PREFIX[locale] ?? BODY_LABEL_PREFIX.en;
  return text
    .replace(/\s*\(b\d+(?:_part\d+|_neg|_pos)?\)/g, '')
    .replace(/\bb\d+_part(\d+)\b/g, (_match, partIdx: string) => `${memberPrefix}${Number(partIdx) + 1}`)
    .replace(/\bb(\d+)(?:_(neg|pos))?\b/g, (_match, idxStr: string, side?: string) => {
      const n = Number(idxStr) + 1;
      return side ? `${bodyPrefix}${n} (${side === 'neg' ? '-' : '+'})` : `${bodyPrefix}${n}`;
    });
}

export function sanitizeKernelDetailText(
  detail: string | undefined,
  doc: StudioDoc | undefined,
  locale: StudioLocale,
): string {
  if (!detail) return '';
  const stripped = detail.replace(/^\s*\[[A-Z0-9_]+\]\s*/g, '').trim();
  if (!stripped) return '';

  const cornerMatch = /^(\S+)\s+is not a corner of the sheet:\s*the straight edge,\s*([0-9.]+)\s*mm long,\s*between two thickness faces\.?$/i.exec(stripped);
  if (cornerMatch) {
    const edge = translateHudStepText(locale, humanizeFaceName(cornerMatch[1], doc));
    return studioT(locale, 'diagnostic.edgeNotSheet.cornerDetail', { edge, thickness: cornerMatch[2] });
  }
  const skinThicknessMatch = /^(\S+)\s+is not an edge between the sheet['’]s skin and its\s*([0-9.]+)\s*mm thickness\.?$/i.exec(stripped);
  if (skinThicknessMatch) {
    const edge = translateHudStepText(locale, humanizeFaceName(skinThicknessMatch[1], doc));
    return studioT(locale, 'diagnostic.edgeNotSheet.skinThicknessDetail', { edge, thickness: skinThicknessMatch[2] });
  }
  const notStraightMatch = /^(\S+)\s+is not straight\b.*$/i.exec(stripped);
  if (notStraightMatch) {
    const edge = translateHudStepText(locale, humanizeFaceName(notStraightMatch[1], doc));
    return studioT(locale, 'diagnostic.edgeNotSheet.notStraightDetail', { edge });
  }
  const notBetweenThicknessMatch = /^(\S+)\s+is not between two thickness faces of the sheet\.?$/i.exec(stripped);
  if (notBetweenThicknessMatch) {
    const edge = translateHudStepText(locale, humanizeFaceName(notBetweenThicknessMatch[1], doc));
    return studioT(locale, 'diagnostic.edgeNotSheet.notBetweenThicknessDetail', { edge });
  }
  if (/is not a planar skin face|must be a planar skin face/i.test(stripped)) {
    return studioT(locale, 'diagnostic.edgeNotSheet.skinPlanarDetail');
  }
  if (/^The bearing['’]s seat does not match it\b/i.test(stripped)) {
    return studioT(locale, 'diagnostic.validation.bearingSeatMismatchTitle');
  }
  if (/^Model the seat at the bearing['’]s bore\b/i.test(stripped)) {
    return studioT(locale, 'diagnostic.validation.bearingSeatMismatchHint');
  }
  if (/gear:\s*module must be a number of mm above 0/i.test(stripped)) {
    return studioT(locale, 'diagnostic.validation.gearModuleRange');
  }
  if (/gear:\s*teeth must be an integer/i.test(stripped)) {
    return studioT(locale, 'diagnostic.validation.gearTeethRange');
  }
  const holeSplitsMatch = /^(?:hole:\s*)?the hole splits the solid into\s+(\d+)\s+disconnected pieces\.?$/i.exec(stripped);
  if (holeSplitsMatch) {
    return studioT(locale, 'diagnostic.hole.splitsSolidDetail', { count: holeSplitsMatch[1]! });
  }
  if (/^(?:hole:\s*)?the hole removes the entire solid\.?$/i.test(stripped)) {
    return studioT(locale, 'diagnostic.hole.removesEntireSolidDetail');
  }

  const withoutParenBodyKey = replaceInternalBodyIds(stripped, locale);
  const humanized = humanizeHudStepText(withoutParenBodyKey, doc);
  return translateNoticeText(locale, humanized);
}

/** Provide actionable, localized remediation hints when a feature fails with a generic kernel error (#673). */
export function localizeFeatureSpecificGenericHint(
  failedFeature: string | undefined,
  codeUpper: string,
  locale: StudioLocale,
): string | null {
  const feat = (failedFeature ?? '').toLowerCase();
  if (isTextReliefFeature(failedFeature)) {
    return studioT(locale, 'diagnostic.hint.textRelief');
  }
  if (feat.includes('louver') || feat.includes('루버')) {
    return studioT(locale, 'diagnostic.hint.louver');
  }
  if (codeUpper === 'CAPABILITY') {
    return studioT(locale, 'diagnostic.hint.capabilityGeneric');
  }
  return null;
}

export function localizeExtraValidationTitle(title: string, locale: StudioLocale): string | null {
  const trimmed = title.trim();
  const unknownParam = /^Unknown parameter:?\s*["']?([^"'.]+)["']?\.?$/i.exec(trimmed);
  if (unknownParam) return studioT(locale, 'diagnostic.validation.unknownParameter', { name: unknownParam[1].trim() });
  if (/^The hole misses the body\.?$/i.test(trimmed) || /^Hole\b.*\bmisses the body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.holeMissesBody');
  }
  const cbDiaMatch = /^Near-side counterbore diameter\s*\(([^)]+)\)\s*must exceed the hole diameter\s*\(([^)]+)\)\.?$/i.exec(trimmed);
  if (cbDiaMatch) {
    return studioT(locale, 'diagnostic.validation.cbDiaMustExceedHole', { cbDia: cbDiaMatch[1], holeDia: cbDiaMatch[2] });
  }
  if (/^Thread pitch does not fit the available material\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.threadPitchTooLarge');
  }
  if (/^Reduce Pitch or increase the thread length\.?/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.threadPitchTooLargeHint');
  }
  if (/^Invalid input\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.invalidInput');
  }
  if (/^The bearing['’]s seat does not match it\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.bearingSeatMismatchTitle');
  }
  if (/^Model the seat at the bearing['’]s bore\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.bearingSeatMismatchHint');
  }
  if (/gear:\s*module must be a number of mm above 0/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.gearModuleRange');
  }
  if (/gear:\s*teeth must be an integer/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.gearTeethRange');
  }
  if (/^(?:Pick|Select)\s+a\s+face\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.pickFace');
  }
  if (/zero-thickness tangent wall/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.zeroThicknessTangent.title');
  }
  if (/^Louver footprint exceeds sheet face\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.louverExceedsFace.title');
  }
  if (/^The chamfer or fillet is too large\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.radiusExceedsFace.title');
  }
  if (/^The (?:fillet|chamfer) is as large as the circle\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.radiusExceedsCircle.title');
  }
  if (/^The fillet is larger than the curve it sits in\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.radiusExceedsCurvature.title');
  }
  if (/^The fillet runs off its faces\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.contactLeavesFace.title');
  }
  if (/^The bead['’]s seam is not flat\.?$/i.test(trimmed)) {
    return studioT(locale, 'mesh.error.beadSeamNotPlanar');
  }
  if (/^That joint takes no fillet bead\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.frameWeld.noFilletBead');
  }
  if (/^These fillets meet at a corner\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.vertexBlendUnsupported.title');
  }
  if (/^There is no corner here\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.tangentFaces.title');
  }
  if (/^These edges meet at an inside corner\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletInsideCorner.title');
  }
  if (/^The fillet can[’']t end here yet\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletCannotEnd.title');
  }
  if (/^The edge branches\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletEdgeBranches.title');
  }
  if (/^This edge can[’']t be finished yet\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletUnsupportedEdge.title');
  }
  if (/^This needs an upright body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletNeedsUpright.title');
  }
  if (/^This fillet can[’']t be made accurately enough\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletApproxTolerance.title');
  }
  if (/^The chamfer angle cannot meet the adjacent face\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.chamferAngleCorner.title');
  }
  if (/^The Chamfer distance could not finish these edges\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.chamferIntermediate.title');
  }
  if (/^Too many edges in one finish\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.finishEdgesLimit.title');
  }
  if (/^The wall is too thick\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shellNoHollow.title');
  }
  if (/^Sizes must be greater than zero\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.sizesPositive.title');
  }
  if (/^Dome height must be a positive length\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.dome.positiveHeight');
  }
  if (/^Every width, depth, height and radius needs a positive value\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.positiveDimensions');
  }
  if (/^Shell can['’]t hollow this body yet\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shellUnsupported.title');
  }
  if (/^The wall thickness folds across a tight curve\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.thicken.foldsTitle');
  }
  if (/^A curved face bends tighter than this wall thickness\b/i.test(trimmed)) {
    return studioT(locale, 'surface.error.thickenFoldHint');
  }
  const disconnectedUnionTitle = /^The selected bodies do not form a single connected solid\s*\((\d+)\s+separate pieces?\)/i.exec(trimmed);
  if (disconnectedUnionTitle) {
    return studioT(locale, 'boolean.error.disconnectedUnionTitle');
  }
  if (/^Select one mesh body\b/i.test(trimmed)) {
    return studioT(locale, 'prereq.reason.meshBody');
  }
  if (/^Invalid keep percentage\.?$/i.test(trimmed)) {
    return studioT(locale, 'decimate.validation.keepTitle');
  }
  if (/^Keep between 1 and 99% of the triangles\.?$/i.test(trimmed)) {
    return studioT(locale, 'decimate.validation.keepRange');
  }
  if (/^Target triangle count must be at least 4\.?$/i.test(trimmed)) {
    return studioT(locale, 'decimate.validation.trianglesMin');
  }
  if (/^Replacement would collapse the solid\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.replaceFaceCollapse.title');
  }
  if (/^The end cap does not fit that end\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.capEnd.title');
  }
  if (/^The split plane misses the body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.splitMissesBody.title');
  }
  return null;
}

export function localizeExtraValidationHint(hint: string, locale: StudioLocale): string | null {
  const trimmed = hint.trim();
  const unknownParam = /^Unknown parameter:?\s*["']?([^"'.]+)["']?\.?$/i.exec(trimmed);
  if (unknownParam) return studioT(locale, 'diagnostic.validation.unknownParameter', { name: unknownParam[1].trim() });
  const holeAt = /^Hole\s+(\d+)\s+of\s+(\d+)\s+at\s+(.+?)\s*\(([^)]+)\)\s+misses the body\b/i.exec(trimmed);
  if (holeAt) {
    const rawAxis = holeAt[4].trim();
    const axis = studioT(locale, 'diagnostic.validation.axisDirection', {
      axis: rawAxis.replace(/^along\s+/i, '').trim(),
    });
    return studioT(locale, 'diagnostic.validation.holeMissesBodyAt', {
      index: holeAt[1],
      total: holeAt[2],
      coords: holeAt[3].trim(),
      axis,
    });
  }
  if (/^(?:Move|Place)\s+the\s+hole\b.*\b(?:face|body)\.?$/i.test(trimmed) || /^The hole misses the body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.holeMoveOntoFace');
  }
  if (/^Select edges, a face, or a single solid body to round\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.selectFilletTargets');
  }
  if (/^Select edges, a face, or a single solid body to chamfer\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.selectChamferTargets');
  }
  if (/^Could not build this feature with the current parameters\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.couldNotBuild');
  }
  if (/^(?:Enter a finite number|Value must be finite)\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.enterFiniteNumber');
  }
  if (/^Reduce louver length(?:\/width\/count|, width, or count), or (?:offset center X\/Y|move Center U\/V) away from /i.test(trimmed)) {
    return studioT(locale, 'diagnostic.louverExceedsFace.hint');
  }
  if (/grazes a face of the other at a zero-thickness contact/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.zeroThicknessTangent.hint');
  }
  if (/curved face grazes another at zero thickness/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.zeroThicknessCurvedGraze.hint');
  }
  if (/^(?:Sew:\s*)?tolerance must be between 0 and 1 mm\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.sew.toleranceRangeError');
  }
  if (/^Dome height must be a positive length\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.dome.positiveHeight');
  }
  if (/^Every width, depth, height and radius needs a positive value\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.positiveDimensions');
  }
  if (/^Shell can['’]t hollow this body yet\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shellUnsupported.title');
  }
  if (/^The wall thickness folds across a tight curve\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.thicken.foldsTitle');
  }
  if (/^A curved face bends tighter than this wall thickness\b/i.test(trimmed)) {
    return studioT(locale, 'surface.error.thickenFoldHint');
  }
  const disconnectedUnionHint = /^The selected bodies do not form a single connected solid\s*\((\d+)\s+separate pieces?\)/i.exec(trimmed);
  if (disconnectedUnionHint) {
    return studioT(locale, 'boolean.error.disconnectedUnion', { count: disconnectedUnionHint[1]! });
  }
  if (/^Select one mesh body\b/i.test(trimmed)) {
    return studioT(locale, 'prereq.reason.meshBody');
  }
  if (/^Keep between 1 and 99% of the triangles\.?$/i.test(trimmed)) {
    return studioT(locale, 'decimate.validation.keepRange');
  }
  if (/^Target triangle count must be at least 4\.?$/i.test(trimmed)) {
    return studioT(locale, 'decimate.validation.trianglesMin');
  }
  if (/^It must fit on both faces meeting at the edge/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.radiusExceedsFace.hint');
  }
  if (/^Use a (?:radius|Distance|fillet size|chamfer size) (?:a little |strictly )?smaller than the circle/i.test(trimmed)
    || /^Use a (?:fillet|chamfer) size strictly smaller than/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.radiusExceedsCircle.hint');
  }
  if (/^Shell supports flat\/cylindrical bodies;\s*shell before adding loft or blend faces\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shellUnsupported.hint');
  }
  if (/^Use a thinner wall: it must leave room inside the body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.shellNoHollow.hint');
  }
  const shellLessThan = /^Enter Wall less than (\d+(?:\.\d+)?) mm to keep the selected face open\.?$/i.exec(trimmed);
  if (shellLessThan) {
    return studioT(locale, 'diagnostic.shellWallLessThan.hint', { limit: shellLessThan[1] });
  }
  if (/^A fillet inside a curved face must be smaller than that face/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.radiusExceedsCurvature.hint');
  }
  if (/^At this radius the round would roll onto the next face/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.contactLeavesFace.hint');
  }
  if (/^At most 3 filleted edges can meet at a corner/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.vertexBlendUnsupported.hint');
  }
  if (/^The two faces at this edge already meet smoothly/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.tangentFaces.hint');
  }
  if (/^Chamfer inside-corner edges separately/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletInsideCorner.hint');
  }
  if (/^Extend the body past the edge end/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletCannotEnd.hint');
  }
  if (/^The edges joined to this one split into more than one path/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletEdgeBranches.hint');
  }
  if (/^Fillet straight, circular, or 2-face edges/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletUnsupportedEdge.hint');
  }
  if (/^Fillets work on bodies built along Z/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletNeedsUpright.hint');
  }
  if (/^Its surface could not be fitted to the faces within tolerance/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.filletApproxTolerance.hint');
  }
  if (/^Choose a smaller bevel angle so the chamfer intersects both faces/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.chamferAngleCorner.hint');
  }
  if (/^Reduce Distance or return to the last distance that gave a preview/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.chamferIntermediate.hint');
  }
  if (/^A fillet or chamfer takes up to 64 edges at once/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.finishEdgesLimit.hint');
  }
  if (/^Pick a plane that leaves space to the opposite face at every corner\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.replaceFaceCollapse.hint');
  }
  if (/^Use a fitted closed cubic rail, a midpoint twist between -180° and 180°, and a positive midpoint scale\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.sweepLawBounds.hint');
  }
  if (/^A cap sits on a square end\b/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.capEnd.hint');
  }
  if (/^A coped or envelope-trimmed end meets its member along a curve:\s*a fillet bead there is not modelled\.?$/i.test(trimmed)) {
    return studioT(locale, 'mesh.error.beadCopedCurveHint');
  }
  if (/^Use fillet on square-end\/gusset joints, groove on mitres, and corner on flush caps\.?$/i.test(trimmed)) {
    return studioT(locale, 'hud.frameWeld.beadTypeHint');
  }
  if (/^Choose a position between the body['’]s minimum and maximum along that axis\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.splitMissesBody.hint');
  }
  return null;
}

export function localizeDiagnosticEntityChip(label: string, locale: StudioLocale): string {
  if (locale !== 'ko') return label;
  const frameLbl = studioT(locale, 'diagnostic.chip.frame');
  const memberLbl = studioT(locale, 'diagnostic.chip.member');
  const endCapLbl = studioT(locale, 'diagnostic.chip.endCap');
  const gussetLbl = studioT(locale, 'diagnostic.chip.gusset');
  const weldBeadLbl = studioT(locale, 'diagnostic.chip.weldBead');
  const basePlateLbl = studioT(locale, 'diagnostic.chip.basePlate');
  return translateHudStepText(locale, label)
    .replace(/\bEdge\s*\(/gi, '모서리 (')
    .replace(/\bThin\s+(?:Extrude|돌출)\s+(\d+)\b/gi, '박판 돌출 $1')
    .replace(/\bBox\s+(\d+)\b/gi, '박스 $1')
    .replace(/\bCylinder\s+(\d+)\b/gi, '원기둥 $1')
    .replace(/\bSphere\s+(\d+)\b/gi, '구 $1')
    .replace(/\bExtrude\s+(\d+)\b/gi, '돌출 $1')
    .replace(/\bRevolve\s+(\d+)\b/gi, '회전 $1')
    .replace(/\bSweep\s+(\d+)\b/gi, '스윕 $1')
    .replace(/\bLoft\s+(\d+)\b/gi, '로프트 $1')
    .replace(/\bHole\s+(\d+)\b/gi, '구멍 $1')
    .replace(/\bFillet\s+(\d+)\b/gi, '필렛 $1')
    .replace(/\bChamfer\s+(\d+)\b/gi, '모따기 $1')
    .replace(/\bShell\s+(\d+)\b/gi, '쉘 $1')
    .replace(/\bFrame\s+(\d+)\b/g, `${frameLbl} $1`)
    .replace(/\bMember\s+(\d+)\b/g, `${memberLbl} $1`)
    .replace(/\bEnd\s+cap\s+(\d+)\b/gi, `${endCapLbl} $1`)
    .replace(/\bGusset\s+(\d+)\b/gi, `${gussetLbl} $1`)
    .replace(/\bWeld\s+bead\s+(\d+)\b/gi, `${weldBeadLbl} $1`)
    .replace(/\bBase\s+plate\s+(\d+)\b/gi, `${basePlateLbl} $1`)
    .replace(/\bMounting\s+boss\s+(\d+)\b/gi, '마운팅 보스 $1')
    .replace(/\bSnap-fit\s+(\d+)\b/gi, '스냅핏 $1')
    .replace(/\bVent\s+(\d+)\b/gi, '통풍구 $1')
    .replace(/\bPanel\s+cutout\s+(\d+)\b/gi, '패널 컷아웃 $1')
    .replace(/\bRib\s+(\d+)\b/gi, '리브 $1')
    .replace(/\bOffset\s+Surface\s+(\d+)\b/gi, '곡면 오프셋 $1')
    .replace(/\bCircular Pattern\s+(\d+)\b/gi, '원형 패턴 $1')
    .replace(/\bLinear Pattern\s+(\d+)\b/gi, '선형 패턴 $1')
    .replace(/\bBody\s*#?(\d+)\b/gi, '바디 $1')
    .replace(/\bSide\s+(\d+)\b/gi, '측면 $1')
    .replace(/\bTop face\b/gi, '윗면')
    .replace(/\bBottom face\b/gi, '아랫면')
    .replace(/\bFront face\b/gi, '앞면')
    .replace(/\bBack face\b/gi, '뒷면')
    .replace(/\bLeft face\b/gi, '왼쪽 면')
    .replace(/\bRight face\b/gi, '오른쪽 면')
    .replace(/\bFloor face\b/gi, '바닥면')
    .replace(/\bHole wall\b/gi, '구멍 내벽');
}

export function localizeDiagnosticFeatureName(name: string, locale: StudioLocale): string {
  const trimmed = name.trim();
  // Collapse redundant trailing feature token e.g. "Hole Ø8 (Hole 1) Hole 1" -> "Hole Ø8 (Hole 1)" (#1753).
  const deduped = trimmed.replace(/\(([^()]+)\)\s+\1$/i, '($1)');
  if (locale !== 'ko') return deduped;
  // Localize both outer feature label and parenthesized feature code/label e.g. "Hole Ø8 (Hole 1)" -> "구멍 Ø8 (구멍 1)".
  const localizedOuter = formatTreeFeatureLabel(deduped, locale);
  return localizedOuter
    .replace(/\(([^()]+)\)/g, (_m, inner: string) => `(${formatTreeFeatureLabel(inner.trim(), locale).replace(/^Feature$/i, '피처')})`)
    .replace(/\balong\s+Custom\s+Sweep\b/gi, '· 사용자 경로')
    .replace(/\balong\s+/gi, '· ');
}

export interface MechanicalKernelFailureCopy {
  readonly title: string;
  readonly hint: string;
  readonly badgeKey: StudioI18nKey;
}

/**
 * Translates `@barocss/cad-parts` gear and stepped-shaft kernel error payloads into specific,
 * range-aware localized titles and hints instead of collapsing them into generic build failure copy (#1532).
 */
export function resolveMechanicalKernelFailureCopy(
  codeUpper: string,
  rawCombined: string,
  t: (key: StudioI18nKey, vars?: Record<string, string | number>) => string,
): MechanicalKernelFailureCopy | null {
  const boreMatch = /a bore of\s+([0-9.]+)\s*mm\s+leaves less than.*root circle\s*\(Ø?([0-9.]+)\s*mm\):\s*at most\s*Ø?([0-9.]+)/i.exec(rawCombined);
  if (codeUpper === 'BORE_INTERSECTION' || boreMatch) {
    return {
      title: t('gear.err.boreTitle'),
      hint: t('gear.err.boreHint', {
        bore: boreMatch?.[1] ?? '—',
        root: boreMatch?.[2] ?? '—',
        maxBore: boreMatch?.[3] ?? '—',
      }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const helixMatch = /helix angle\s+([0-9.+-]+)°/i.exec(rawCombined);
  if (helixMatch) {
    return {
      title: t('gear.err.helixTitle'),
      hint: t('gear.err.helixHint', { angle: helixMatch[1]! }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const paMatch = /pressure angle\s+([0-9.+-]+)°/i.exec(rawCombined);
  if (paMatch && /12°.*35°/.test(rawCombined)) {
    return {
      title: t('gear.err.pressureAngleTitle'),
      hint: t('gear.err.pressureAngleHint', { angle: paMatch[1]! }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const minTeethMatch = /generated root takes at least\s+(\d+)\s+teeth/i.exec(rawCombined);
  if (minTeethMatch) {
    return {
      title: t('gear.err.teethMinTitle'),
      hint: t('gear.err.teethMinHint', { min: minTeethMatch[1]! }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  if (/teeth must be a whole number/i.test(rawCombined)) {
    return {
      title: t('gear.err.teethWholeTitle'),
      hint: t('gear.err.teethWholeHint'),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  if (/(?:normalModule|module)\s+must be a number of mm above 0,\s*at most\s*100/i.test(rawCombined)) {
    return {
      title: t('gear.err.moduleTitle'),
      hint: t('gear.err.moduleHint'),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  if (/faceWidth must be a number of mm above 0/i.test(rawCombined)) {
    return {
      title: t('gear.err.faceWidthTitle'),
      hint: t('gear.err.faceWidthHint'),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const undercutMatch = /(\d+)\s+teeth.*at\s+([0-9.]+)°.*undercut.*x\s*=\s*([0-9.+-]+)/i.exec(rawCombined);
  if (undercutMatch) {
    return {
      title: t('gear.err.undercutTitle'),
      hint: t('gear.err.undercutHint', {
        teeth: undercutMatch[1]!,
        angle: undercutMatch[2]!,
        shift: undercutMatch[3]!,
      }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const shiftRangeMatch = /profile shift\s+[0-9.+-]+:\s*from\s+([0-9.+-]+)\s+to\s+([0-9.+-]+)/i.exec(rawCombined);
  if (codeUpper === 'UNSUPPORTED_PROFILE_SHIFT' && shiftRangeMatch) {
    return {
      title: t('gear.err.shiftRangeTitle'),
      hint: t('gear.err.shiftRangeHint', { min: shiftRangeMatch[1]!, max: shiftRangeMatch[2]! }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  if (codeUpper === 'SELF_INTERSECTION' && /(?:tooth comes to a point|undercut fillet|undercut cuts|tool cuts through the tooth)/i.test(rawCombined)) {
    return {
      title: t('gear.err.selfIntersectTitle'),
      hint: t('gear.err.selfIntersectHint'),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const stepDiaMatch = /step\s+(\d+)'s\s+diameter must be a number of mm above 0/i.exec(rawCombined);
  if (stepDiaMatch) {
    return {
      title: t('shaft.err.stepDiaTitle', { step: stepDiaMatch[1]! }),
      hint: t('shaft.err.stepDiaHint', { step: stepDiaMatch[1]! }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  const stepLenMatch = /step\s+(\d+)'s\s+length must be a number of mm above 0/i.exec(rawCombined);
  if (stepLenMatch) {
    return {
      title: t('shaft.err.stepLenTitle', { step: stepLenMatch[1]! }),
      hint: t('shaft.err.stepLenHint', { step: stepLenMatch[1]! }),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  if (codeUpper === 'KEYSEAT_DIMENSIONS') {
    return {
      title: t('shaft.err.keyseatTitle'),
      hint: t('shaft.err.keyseatHint'),
      badgeKey: 'diagnostic.parameter.badge',
    };
  }
  return null;
}

export interface FeatureFailureNoticeProps {
  error: FeatureFailure;
  id?: string;
  /** Optional pre-resolved 3D diagnostic (computed automatically from `error` if omitted). */
  diagnostic?: ResolvedFeatureDiagnostic | null;
  /** Optional document for humanizing kernel entity IDs on diagnostic chips. */
  doc?: StudioDoc;
  /** 1-click deterministic safe-limit repair handler (zero LLM tokens). */
  onApplySafeRepair?(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic): void;
  /** 1-click Face Overflow (`Strict -> Auto consume`) switch when Fillet/Chamfer exceeds an adjacent wall. */
  onApplyOverflowRepair?(repair: { readonly fieldKey: string; readonly value: string }, resolved: ResolvedFeatureDiagnostic): void;
  /** 1-click AI Chat repair handoff with structured `KernelDiagnostic` context (#908). */
  onAskAi?(resolved: ResolvedFeatureDiagnostic): void;
  /** Focus/select an offending entity chip in the 3D viewport. */
  onFocusEntity?(entity: ResolvedDiagnosticEntity, resolved: ResolvedFeatureDiagnostic): void;
}

export function FeatureFailureNotice({
  error,
  id,
  diagnostic,
  doc,
  onApplySafeRepair,
  onApplyOverflowRepair,
  onAskAi,
  onFocusEntity,
}: FeatureFailureNoticeProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const resolved = diagnostic ?? resolveFeatureDiagnostic({ error, bodies: [] });
  const { diagnostic: kd, safeRepair, overflowRepair, entities } = resolved;
  const unit = kd.unit ?? (resolved.family === 'draft' ? 'deg' : 'mm');
  const replacedNegativeSentinel = Boolean(kd.context?.replacedNegativeSentinel);
  const hideNegativeSentinel = (resolved.family === 'fillet' || resolved.family === 'chamfer' || resolved.family === 'shell' || resolved.family === 'thicken')
    && kd.measured !== undefined
    && kd.measured < 0
    && kd.limit !== undefined
    && kd.limit > 0;
  const metricLabels = diagnosticMetricLabels(kd, replacedNegativeSentinel ? 'Requested' : 'Measured', locale);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const drawer = el.closest?.('[data-inspector-drawer="true"]');
    if (!drawer) return;
    // Keep the actively edited input visible instead of jumping the inspector drawer
    // to the bottom when a validation error appears mid-typing (#1387).
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (
      activeEl instanceof HTMLElement
      && drawer.contains(activeEl)
      && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')
    ) {
      if (typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    // Only scroll the inspector scroll container if the notice bottom actually overflows
    // below the unobstructed scroll fold above the sticky `.hud-actions` footer, so short forms
    // (like Hole) never clip their top subheader row beneath the 48px sticky header (#2028)
    // AND long forms (like Boss/Vent/Frame) never clip the bottom badge/Ask AI button (#1990, #1991, #1993).
    const scroller = el.closest?.('.dock-scroll') as HTMLElement | null;
    if (scroller && typeof scroller.getBoundingClientRect === 'function' && typeof el.getBoundingClientRect === 'function') {
      const scrollerRect = scroller.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const footer = drawer.querySelector?.('[data-inspector-drawer-footer="true"], .hud-actions') as HTMLElement | null;
      const footerHeight = footer && typeof footer.getBoundingClientRect === 'function'
        ? Math.max(0, footer.getBoundingClientRect().height)
        : 0;
      const safeBottom = scrollerRect.bottom - footerHeight - 12;
      if (scrollerRect.height > 0 && elRect.bottom <= safeBottom) {
        return;
      }
      if (scrollerRect.height > 0 && elRect.bottom > safeBottom) {
        scroller.scrollTop += Math.ceil(elRect.bottom - safeBottom);
        return;
      }
    }
    el.scrollIntoView({ block: 'nearest' });
  }, [kd.diagnosticCode, kd.measured, kd.limit, error.title, error.detail]);
  const hasActions = Boolean((safeRepair && onApplySafeRepair) || (overflowRepair && onApplyOverflowRepair) || onAskAi);

  const codeUpper = (kd.diagnosticCode ?? '').toUpperCase();
  const localizedCodeMap: Record<string, { titleKey?: StudioI18nKey; hintKey?: StudioI18nKey; badgeKey: StudioI18nKey }> = {
    BEAD_TOO_NARROW: { titleKey: 'diagnostic.beadTooNarrow.title', hintKey: 'diagnostic.beadTooNarrow.hint', badgeKey: 'diagnostic.beadTooNarrow.badge' },
    BEAD_TOO_DEEP: { titleKey: 'diagnostic.beadTooDeep.title', hintKey: 'diagnostic.beadTooDeep.hint', badgeKey: 'diagnostic.beadTooDeep.badge' },
    SHELL_NO_HOLLOW: { titleKey: 'diagnostic.shellNoHollow.title', hintKey: 'diagnostic.shellNoHollow.hint', badgeKey: 'diagnostic.shellNoHollow.badge' },
    OFFSET_FOLDS: { titleKey: 'diagnostic.thicken.foldsTitle', hintKey: 'surface.error.thickenFoldHint', badgeKey: 'diagnostic.parameter.badge' },
    SHELL_REGIONS_SHARP: { titleKey: 'diagnostic.shellRegionsSharp.title', hintKey: 'diagnostic.shellRegionsSharp.hint', badgeKey: 'diagnostic.shellRegionsSharp.badge' },
    SHELL_NOT_CLOSED: { titleKey: 'diagnostic.shellNotClosed.title', hintKey: 'diagnostic.shellNotClosed.hint', badgeKey: 'diagnostic.shellNotClosed.badge' },
    CORNER_SETBACK_EXCEEDS_EDGE: { titleKey: 'diagnostic.cornerSetbackExceedsEdge.title', hintKey: 'diagnostic.cornerSetbackExceedsEdge.hint', badgeKey: 'diagnostic.cornerSetbackExceedsEdge.badge' },
    HOLE_SIZE: { titleKey: 'diagnostic.holeSize.title', hintKey: 'diagnostic.holeSize.hint', badgeKey: 'diagnostic.holeSize.badge' },
    BEND_RADIUS: { titleKey: 'diagnostic.bendRadius.title', hintKey: 'diagnostic.bendRadius.hint', badgeKey: 'diagnostic.bendRadius.badge' },
    CAM_UNDERCUT: {
      titleKey: /flat[\s-]*face/i.test(`${error.title} ${error.detail}`) ? 'diagnostic.camUndercutFlat' : 'diagnostic.camUndercutRoller',
      badgeKey: 'diagnostic.genericRefusal.badge',
    },
    GENERIC_REFUSAL: { badgeKey: 'diagnostic.genericRefusal.badge' },
    PARAMETER: { badgeKey: 'diagnostic.parameter.badge' },
    BAD_VALUE: { badgeKey: 'diagnostic.parameter.badge' },
    INPUT: { badgeKey: 'diagnostic.genericRefusal.badge' },
    DRAFT_REFUSAL: {
      titleKey: 'diagnostic.draftRefusal.title',
      hintKey: 'diagnostic.draftRefusal.hint',
      badgeKey: 'diagnostic.draftRefusal.badge',
    },
    RADIUS_EXCEEDS_FACE: {
      titleKey: 'diagnostic.radiusExceedsFace.title',
      hintKey: 'diagnostic.radiusExceedsFace.hint',
      badgeKey: 'diagnostic.radiusExceedsFace.badge',
    },
    RADIUS_EXCEEDS_CIRCLE: {
      titleKey: 'diagnostic.radiusExceedsCircle.title',
      hintKey: 'diagnostic.radiusExceedsCircle.hint',
      badgeKey: 'diagnostic.radiusExceedsCircle.badge',
    },
    RADIUS_EXCEEDS_CURVATURE: {
      titleKey: 'diagnostic.radiusExceedsCurvature.title',
      hintKey: 'diagnostic.radiusExceedsCurvature.hint',
      badgeKey: 'diagnostic.radiusExceedsCurvature.badge',
    },
    CONTACT_LEAVES_FACE: {
      titleKey: 'diagnostic.contactLeavesFace.title',
      hintKey: 'diagnostic.contactLeavesFace.hint',
      badgeKey: 'diagnostic.contactLeavesFace.badge',
    },
    VERTEX_BLEND_UNSUPPORTED: {
      titleKey: 'diagnostic.vertexBlendUnsupported.title',
      hintKey: 'diagnostic.vertexBlendUnsupported.hint',
      badgeKey: 'diagnostic.vertexBlendUnsupported.badge',
    },
    TANGENT_FACES: {
      titleKey: 'diagnostic.tangentFaces.title',
      hintKey: 'diagnostic.tangentFaces.hint',
      badgeKey: 'diagnostic.tangentFaces.badge',
    },
    FILLET_REFUSAL: {
      badgeKey: 'diagnostic.radiusExceedsFace.badge',
    },
    CHAMFER_REFUSAL: {
      badgeKey: 'diagnostic.radiusExceedsFace.badge',
    },
    CHAMFER_ANGLE_EXCEEDS_CORNER: {
      titleKey: 'diagnostic.chamferAngleCorner.title',
      hintKey: 'diagnostic.chamferAngleCorner.hint',
      badgeKey: 'diagnostic.radiusExceedsFace.badge',
    },
    FINISH_EDGES_LIMIT: {
      titleKey: 'diagnostic.finishEdgesLimit.title',
      hintKey: 'diagnostic.finishEdgesLimit.hint',
      badgeKey: 'diagnostic.parameter.badge',
    },
    EDGE_NOT_SHEET: {
      titleKey: 'diagnostic.edgeNotSheet.title',
      hintKey: 'diagnostic.edgeNotSheet.hint',
      badgeKey: 'diagnostic.edgeNotSheet.badge',
    },
    FACE_NOT_SHEET: {
      titleKey: 'diagnostic.edgeNotSheet.title',
      hintKey: 'diagnostic.edgeNotSheet.hint',
      badgeKey: 'diagnostic.edgeNotSheet.badge',
    },
    NOT_SHEET: {
      titleKey: 'diagnostic.edgeNotSheet.title',
      hintKey: 'diagnostic.edgeNotSheet.hint',
      badgeKey: 'diagnostic.edgeNotSheet.badge',
    },
    SURFACE_CAP_FAILED: {
      titleKey: 'diagnostic.surfaceCapFailed.title',
      hintKey: 'diagnostic.surfaceCapFailed.hint',
      badgeKey: 'diagnostic.surfaceCapFailed.badge',
    },
    CAP_END: {
      titleKey: 'diagnostic.capEnd.title',
      hintKey: 'diagnostic.capEnd.hint',
      badgeKey: 'diagnostic.capEnd.badge',
    },
    BEAD_SEAM_NOT_PLANAR: {
      titleKey: 'mesh.error.beadSeamNotPlanar',
      hintKey: 'mesh.error.beadCopedCurveHint',
      badgeKey: 'diagnostic.badge.geometry',
    },
    BEAD_KIND: {
      titleKey: 'hud.frameWeld.noFilletBead',
      hintKey: 'hud.frameWeld.beadTypeHint',
      badgeKey: 'diagnostic.badge.geometry',
    },
    GUSSET_FIT: {
      titleKey: 'mesh.error.gussetFit',
      hintKey: 'mesh.error.gussetFit',
      badgeKey: 'diagnostic.badge.geometry',
    },
  };
  const mappedCode = localizedCodeMap[codeUpper];
  const rawTitle = error.title.trim();
  const rawHint = error.hint.trim();
  const rawCombined = `${rawTitle}\n${rawHint}\n${error.detail ?? ''}`;
  const isTextReliefRefusal =
    isTextReliefFeature(error.failedFeature) ||
    /profile relief requires|line-only upright slab|no glyph for unicode scalar|missing glyph/i.test(rawCombined);
  const textReliefRefusal = isTextReliefRefusal
    ? translateTextReliefKernelRefusal(rawCombined, locale)
    : null;
  const isGenericBuildFailure = /^The kernel could not build this$/i.test(rawTitle);
  const isGenericHint = /^Undo the last change, or adjust the values and try again\.?$/i.test(rawHint);

  const localizeValidationTitle = (title: string): string | null => {
    if (/^Enter a value$/i.test(title)) return t('diagnostic.validation.enterValue');
    if (/^The value is out of range$/i.test(title)) return t('diagnostic.validation.outOfRange');
    if (/^Draft needs a nonzero angle below 45°$/i.test(title)) return t('mesh.draft.below45Title');
    const validMatch = /^Enter a valid (.+)$/i.exec(title);
    if (validMatch) {
      return t('diagnostic.validation.enterValid', {
        field: localizeValidationFieldLabel(validMatch[1], locale),
      });
    }
    return localizeExtraValidationTitle(title, locale);
  };
  const localizeValidationHint = (hint: string): string | null => {
    if (/^Value must be greater than zero\.?$/i.test(hint)) return t('diagnostic.validation.valueGtZero');
    if (/^Value must be positive\.?$/i.test(hint)) return t('diagnostic.validation.valuePositive');
    if (/^Target length must be positive\.?$/i.test(hint)) return t('diagnostic.validation.targetLengthPositive');
    if (/^Target radius must be positive\.?$/i.test(hint)) return t('diagnostic.validation.targetRadiusPositive');
    if (/^Greater than 0 mm\.?$/i.test(hint)) return t('diagnostic.validation.gtZeroMm');
    if (/^Any number except 0 mm\.?$/i.test(hint)) return t('diagnostic.validation.nonZeroMm');
    if (/Enter a nonzero angle between [−-]45° and 45°/i.test(hint)) return t('mesh.draft.angleRangeError');
    const emptyMatch = /^(.+) is empty\.?$/i.exec(hint);
    if (emptyMatch) {
      return t('diagnostic.validation.fieldEmpty', {
        field: localizeValidationFieldLabel(emptyMatch[1], locale),
      });
    }
    const limitMatch = /^Lengths are limited to ±?([0-9.,]+)\s*mm\.?$/i.exec(hint);
    if (limitMatch) return t('diagnostic.validation.lengthLimit', { limit: limitMatch[1] });
    const exprSyntaxMatch = /^Invalid expression syntax:\s*"?([^"]+)"?\.?$/i.exec(hint);
    if (exprSyntaxMatch) return t('diagnostic.validation.invalidExpressionSyntax', { expr: exprSyntaxMatch[1]! });
    if (/a wall t > 0,\s*a voxel 0 < h/i.test(hint)) {
      return t('diagnostic.print.hollowParamsInvalid');
    }
    const hollowTooThick = /no point of the part is deeper than the wall\s*\(([\d.]+)\s*mm\):\s*it is thinner than\s*([\d.]+)\s*mm everywhere/i.exec(hint);
    if (hollowTooThick) {
      return t('diagnostic.print.hollowTooThick', { wall: hollowTooThick[1]!, twice: hollowTooThick[2]! });
    }
    const bedFits = /The part\s*\(([^)]+?)\s*mm\)\s*fits\s+(.+?)\s+as it is/i.exec(hint);
    if (bedFits) {
      return t('diagnostic.print.bedSplitFits', { dims: bedFits[1]!, printer: bedFits[2]! });
    }
    if (/^A connector needs d > 0\b/i.test(hint)) {
      return t('diagnostic.print.bedSplitConnectorInvalid');
    }
    return localizeExtraValidationHint(hint, locale);
  };

  const isOpeningShellLimit = codeUpper === 'SHELL_REGIONS_SHARP' && /^This opening reaches a Shell limit$/i.test(rawTitle);
  const isRawSharpRegionsFailure = codeUpper === 'SHELL_REGIONS_SHARP' && !isOpeningShellLimit
    && (isGenericBuildFailure
      || /SHELL_REGIONS_SHARP/i.test(rawTitle)
      || /SHELL_REGIONS_SHARP/i.test(rawHint)
      || /sharp edge|sharp regions/i.test(rawTitle)
      || /sharp regions/i.test(rawHint));
  const isShellNotClosedDefault = codeUpper === 'SHELL_NOT_CLOSED'
    && (isGenericBuildFailure || /SHELL_NOT_CLOSED/i.test(rawTitle) || /SHELL_NOT_CLOSED/i.test(rawHint) || /not closed|could not close/i.test(rawTitle));
  const isRadiusExceedsFace = codeUpper === 'RADIUS_EXCEEDS_FACE'
    && (isGenericBuildFailure || /chamfer or fillet is too large|RADIUS_EXCEEDS_FACE|too large/i.test(rawTitle));

  const isEdgeNotSheetFailure =
    codeUpper === 'EDGE_NOT_SHEET' ||
    /\[EDGE_NOT_SHEET\]|\bEDGE_NOT_SHEET\b|is not a corner of the sheet|not an edge between the sheet['’]s skin/i.test(rawCombined);
  const isCamUndercutFailure =
    codeUpper === 'CAM_UNDERCUT' || /\[CAM_UNDERCUT\]|\bCAM_UNDERCUT\b/i.test(rawCombined);

  const isBooleanJoinTitle = /^These bodies could not be joined into one solid\.?$/i.test(rawTitle);
  const booleanOpTitle = isBooleanJoinTitle
    ? (/(?:difference|subtract|빼기|차집합)/i.test(`${error.failedFeature ?? ''} ${error.detail ?? ''}`)
        ? t('diagnostic.booleanSubtractFailed.title')
        : /(?:intersect|교차)/i.test(`${error.failedFeature ?? ''} ${error.detail ?? ''}`)
          ? t('diagnostic.booleanIntersectFailed.title')
          : t('diagnostic.booleanJoinFailed.title'))
    : null;
  const isFastenerSizeRowMissing =
    codeUpper === 'FASTENER_SIZE_ROW'
    || /\[FASTENER_SIZE_ROW\]/i.test(rawCombined)
    || /samples\/rows\/fastener-sizes\.json/i.test(rawCombined);
  const isLoftSectionsMustClimb = /loft sections must climb|sections\[\d+\]\s+must lie above/i.test(rawCombined);
  const mechanicalCopy = resolveMechanicalKernelFailureCopy(codeUpper, rawCombined, t);
  const displayTitle = mechanicalCopy
    ? mechanicalCopy.title
    : isFastenerSizeRowMissing
    ? t('diagnostic.fastenerSizeRow.title')
    : isLoftSectionsMustClimb
    ? t('diagnostic.loftMustClimb.title')
    : textReliefRefusal?.code === 'MISSING_GLYPH'
    ? t('plastic.textRelief.refusal.missingGlyphTitle')
    : isOpeningShellLimit
    ? t('diagnostic.shellOpeningLimit.title')
    : isRawSharpRegionsFailure
      ? t('diagnostic.shellRegionsSharp.title')
      : isShellNotClosedDefault
        ? t('diagnostic.shellNotClosed.title')
        : isEdgeNotSheetFailure
          ? t('diagnostic.edgeNotSheet.title')
          : isCamUndercutFailure
            ? t(/flat[\s-]*face/i.test(rawCombined) ? 'diagnostic.camUndercutFlat' : 'diagnostic.camUndercutRoller')
            : isRadiusExceedsFace
              ? t('diagnostic.radiusExceedsFace.title')
              : booleanOpTitle
                ? booleanOpTitle
              : mappedCode?.titleKey && isGenericBuildFailure
                ? t(mappedCode.titleKey)
              : isGenericBuildFailure
                ? t('diagnostic.genericBuildFailed.title')
                : localizeValidationTitle(rawTitle) ?? translateNoticeText(locale, humanizeHudStepText(replaceInternalBodyIds(error.title, locale), doc));
  const isCapNonPlanar = /open boundary loops? (?:are|is) not planar|non-planar openings/i.test(rawCombined);
  const isBoundaryFillUnenclosed = /do not enclose any closed watertight volume|no closed watertight cell/i.test(rawCombined);
  const isTopologySolidFail = /could not make a solid/i.test(rawCombined);
  const displayHint = mechanicalCopy
    ? mechanicalCopy.hint
    : isCapNonPlanar
    ? t('surface.cap.nonPlanarHint')
    : isBoundaryFillUnenclosed
      ? t('surface.boundaryFill.notEnclosedHint')
      : isFastenerSizeRowMissing
    ? t('diagnostic.fastenerSizeRow.hint')
    : isLoftSectionsMustClimb
    ? t('diagnostic.loftMustClimb.hint')
    : textReliefRefusal && textReliefRefusal.code !== 'GENERIC_REFUSAL'
    ? textReliefRefusal.message
    : isOpeningShellLimit
      ? t('diagnostic.shellOpeningLimit.hint')
      : isRawSharpRegionsFailure
        ? t(isRuledLoftWithoutFinishDoc(doc) ? 'diagnostic.shellRegionsSharp.loftRuledHint' : 'diagnostic.shellRegionsSharp.hint')
        : isShellNotClosedDefault
          ? t('diagnostic.shellNotClosed.hint')
          : isEdgeNotSheetFailure
            ? t('diagnostic.edgeNotSheet.hint')
            : isRadiusExceedsFace && (isGenericHint || /chamfer|fillet|smaller|radius/i.test(rawHint))
              ? t('diagnostic.radiusExceedsFace.hint')
              : mappedCode?.hintKey && isGenericHint
                ? t(mappedCode.hintKey)
                : isGenericHint
                  ? (localizeFeatureSpecificGenericHint(error.failedFeature, codeUpper, locale) ?? t('diagnostic.genericBuildFailed.hint'))
                  : /Every width, depth, height and radius needs a positive value\.?/i.test(rawHint)
                    && /linear[\s-]*pattern|선형\s*패턴|pattern\s*spacing|패턴\s*간격/i.test(`${error.failedFeature ?? ''} ${error.title ?? ''}`)
                    ? t('diagnostic.validation.patternSpacingPositive')
                    : localizeValidationHint(rawHint) ?? translateNoticeText(locale, humanizeHudStepText(replaceInternalBodyIds(error.hint, locale), doc));
  const isNonPositiveValueRefusal =
    (kd.measured !== undefined && Number.isFinite(kd.measured) && kd.measured <= 0)
    || error.code === 'VALUE'
    || /greater than 0|must be positive|양수|0보다/i.test(rawCombined);
  const displayBadge = mechanicalCopy
    ? t(mechanicalCopy.badgeKey)
    : isEdgeNotSheetFailure
    ? t('diagnostic.edgeNotSheet.badge')
    : isNonPositiveValueRefusal && (codeUpper === 'CHAMFER_REFUSAL' || codeUpper === 'FILLET_REFUSAL' || codeUpper === 'RADIUS_EXCEEDS_FACE')
      ? t('diagnostic.parameter.badge')
      : mappedCode
        ? t(mappedCode.badgeKey)
        : localizeFailureBadge(kd.diagnosticCode, locale);
  const rawDisplayFailedFeature = error.failedFeature && !/no matching history step/i.test(error.failedFeature)
    ? humanizeHudStepText(replaceInternalBodyIds(error.failedFeature, locale), doc)
    : undefined;
  const displayFailedFeature = rawDisplayFailedFeature
    ? (isTextReliefRefusal
        ? formatTextReliefTargetDisplay(rawDisplayFailedFeature, locale)
        : localizeDiagnosticFeatureName(rawDisplayFailedFeature, locale))
    : undefined;
  const rawSanitizedDetail = sanitizeKernelDetailText(error.detail, doc, locale);
  const sanitizedDetail = rawSanitizedDetail
    ? (localizeExtraValidationHint(rawSanitizedDetail, locale) ?? rawSanitizedDetail)
    : rawSanitizedDetail;
  const viewportH = typeof window !== 'undefined' && window.innerHeight > 320 ? window.innerHeight : 760;
  const errorCardLayout = resolvePartsErrorCardLayout(viewportH, 52, 168);
  const showKernelDetails = Boolean(
    sanitizedDetail
    && !isFastenerSizeRowMissing
    && (!textReliefRefusal || textReliefRefusal.requiresKernelDetails),
  );

  return (
    <div ref={rootRef} id={id} className="hud-error" data-severity="danger" role="status" data-diagnostic-code={kd.diagnosticCode}>
      <div className="hud-error-head">
        <div className="hud-error-title">
          <Icon name="warning" small />
          <span>{displayTitle}</span>
        </div>
        {displayBadge && (
          <span className="hud-error-code mono">{displayBadge}</span>
        )}
      </div>
      <div className="hud-error-hint">{displayHint}</div>
      {displayFailedFeature && <div className="hud-error-feature">{t('hud.failedFeature', { name: displayFailedFeature })}</div>}

      {(() => {
        const displayLimit = safeRepair && safeRepair.unit === unit && Number.isFinite(safeRepair.value)
          ? safeRepair.value
          : kd.limit;
        const suppressZeroZeroMetrics = unit === 'mm' && kd.measured === 0 && kd.limit === 0;
        const suppressFullRoundOrientationMetrics =
          /A full round takes flat top faces|full.?round.*facing up|완전 라운드.*윗면/i.test(`${error.title} ${error.detail} ${error.hint ?? ''}`);
        const suppressEqualLimitMetrics = !/SEW_INDETERMINATE_CORNER/i.test(kd.diagnosticCode ?? '')
          && kd.measured !== undefined
          && displayLimit !== undefined
          && Math.abs(kd.measured - displayLimit) < 1e-6;
        const suppressRatioTopologyMetrics = unit === 'ratio' && (
          /no longer exists|edge.*not found|blend.*failed|could not find|missing|unresolved|tnp/i.test(`${error.title} ${error.detail} ${error.hint ?? ''}`)
          || /TNP|HEAL|SEMANTIC|EDGE|FILLET|BLEND/i.test(kd.diagnosticCode ?? '')
        );
        const suppressBogusMetrics = suppressZeroZeroMetrics || suppressFullRoundOrientationMetrics || suppressEqualLimitMetrics || isTopologySolidFail || suppressRatioTopologyMetrics;
        const showMeasured = kd.measured !== undefined && !suppressBogusMetrics && !hideNegativeSentinel;
        const showLimit = displayLimit !== undefined && !suppressBogusMetrics;
        if (!showMeasured && !showLimit && entities.length === 0) return null;
        const isKFactorDiagnostic =
          kd.context?.unitless === true
          || kd.context?.fieldKey === 'k'
          || kd.context?.fieldKey === 'kFactor'
          || /k-?factor|k-?팩터/i.test(rawCombined);
        const displayMetricUnit = unit === 'ratio' && isKFactorDiagnostic ? 'unitless' : unit;
        return (
          <div className="hud-error-meta mono">
            {showMeasured && (
              <span>{metricLabels.measured}: {formatDiagnosticValue(kd.measured!, displayMetricUnit)}</span>
            )}
            {showLimit && (
              <span>{metricLabels.limit}: {formatDiagnosticValue(displayLimit!, displayMetricUnit)}</span>
            )}
            {entities.slice(0, 3).map(entity => {
              const label = localizeDiagnosticEntityChip(humanizeFaceName(entity.id, doc), locale);
              return (
                <button
                  key={entity.id}
                  type="button"
                  className="error-diag-entity-chip mono"
                  title={label}
                  onClick={() => onFocusEntity?.(entity, resolved)}
                  disabled={!onFocusEntity}
                >
                  {label}
                </button>
              );
            })}
          </div>
        );
      })()}

      {hasActions && (
        <div className="hud-error-actions">
          {safeRepair && onApplySafeRepair && (
            <Button
              type="button"
              variant="default"
              size="xs"
              className="error-diag-apply"
              data-action="apply-safe-limit"
              onKeyDown={event => {
                if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
              }}
              onClick={() => onApplySafeRepair(safeRepair, resolved)}
            >
              {formatSafeRepairLabel(safeRepair.label, locale)}
            </Button>
          )}
          {overflowRepair && onApplyOverflowRepair && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="error-diag-overflow"
              data-action="apply-auto-consume"
              onKeyDown={event => {
                if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
              }}
              onClick={() => onApplyOverflowRepair(overflowRepair, resolved)}
            >
              {t('hud.diagnostic.autoConsumeBtn')}
            </Button>
          )}
          {onAskAi && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="error-diag-ai"
              data-action="ask-ai-fix"
              onKeyDown={event => {
                if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
              }}
              onClick={() => onAskAi(resolved)}
            >
              <Icon name="chat" small />
              {t('hud.askAiToFix')}
            </Button>
          )}
        </div>
      )}

      {showKernelDetails && (
        <details>
          <summary
            onKeyDown={event => {
              if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
            }}
          >
            {t('hud.kernelDetail')}
          </summary>
          <code>{sanitizedDetail}</code>
        </details>
      )}
    </div>
  );
}
