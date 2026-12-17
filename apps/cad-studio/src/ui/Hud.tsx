import { commandFieldLabel } from '../app/commandFieldLabel';
import { isThreadClearanceField, THREAD_CLEARANCE_PRESETS } from './threadClearancePresets';
import { humanizeFaceName, humanizeHudStepText } from '../app/humanizeEntityIds';
import { formatHudNumberValue } from './hudNumberFormat';
import type { FilletEndpoints } from '../app/filletEndpoints';
import { FilletEndpointNotice } from './FilletEndpointNotice';
import { extrudeDraftFeedback } from '../app/extrudeDraftFailure';
import { draftDependentHoleFeedback } from '../app/draftDependentHoleFeedback';
import { hasInlineFilletRadiusError } from '../app/filletRadiusNotice';
import { draftNeutralFeedback } from '../app/draftNeutralFeedback';
import { filletFaceSelectionFeedback } from '../app/filletFaceSelectionFeedback';
import { filletInteriorProblems, type FilletInteriorKey } from '../app/filletInteriorInput';
import { offsetCollapseFeedback } from '../app/offsetCollapseFeedback';
import { offsetPlanePickFeedback } from '../app/offsetPlanePickFeedback';
import { FilletTypeFields } from './FilletTypeFields';
import { FilletPickedEdges } from './FilletPickedEdges';
import type { FilletType, RadiusMode } from '../app/filletFamily';
import { commandIconName } from './commandIcons';
import { localizedCommandTooltipLabel } from './commandI18n';
import { shownFields } from '@barocss/cad-model/app';
import { bodyName } from '@barocss/cad-model/app';
import { isReferencePlaneEdit } from '@barocss/cad-model/app/offsetPlanePick';
import { isExtrudeToFace } from '@barocss/cad-model/app';
import { REVOLVE_AXIS_EDIT } from '@barocss/cad-model/app';
import { PLACE_ON_FACE } from '@barocss/cad-model/app';
import type { PlaceOnFaceHudActions } from '../app/usePlaceOnFaceController';
import { memo, useEffect, useRef, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { DimensionUnitKind } from '@barocss/cad-model/engine';
import {
  allocateNextDimensionSymbol,
  unitKindForFieldMeta,
  wouldReferenceCreateCycle,
} from '../app/inlineDimensionHelper';
import {
  registerActiveExpressionEditor,
  restoreInputCaret,
  spliceTokenAtSelection,
  type StagedDimensionPromotion,
} from '../app/expressionReferenceBridge';
import { evaluateExpressionDraft, activeHudExpressionDrafts, withHudExpressionDraft } from '../app/hudExpressionDraft';
import { isExpressionText, isFeatureExpressionTriggerKey } from '../app/mathExpression';
import { useStoreValue, type ValueStore } from '../state/valueStore';
import { heldAnswer, heldPreviewOf, pointerHeldOutsideHud, presentedActive } from '../state/heldPreview';
import type { Field, Values } from '@barocss/cad-model/app';
import { activeKey, awaitingMirrorPlane, currentIndependentExtrudePreview, extrudeJoinContext, selectedExtrudeJoin, type Active, type HudExpressionDraft } from '../app/commandState';
import { commandNumberRule, featureNumberBounds, featureNumberInvalid, featureNumberRange, filletSectionNumberProblem } from '../app/featureNumberInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Icon } from './atoms';
import { AuditDisclosure } from './AuditDisclosure';
import { cadContractAttrs } from './cadContract';
import { FillPatternHints } from './FillPatternHints';
import { FeatureFailureNotice } from './FeatureFailureNotice';
import type { ResolvedDiagnosticEntity, ResolvedFeatureDiagnostic, SafeLimitRepair } from '../app/featureDiagnostic';
import { HolePresets } from './HolePresets';
import { BoxPresets } from './BoxPresets';
import type { BoxDimensions } from '../app/boxPresets';
import { stepNativeSelect } from './stepNativeSelect';
import { cutPatternSourceLabel, isCutPattern, selectedCutPatternSource } from '../app/cutPatternSource';
import { LinearSpanSpacing } from './LinearSpanSpacing';
import { sweepPathFeedback } from '../app/sweepPathFeedback';
import { loftTwoGuideFeedback } from '../app/loftTwoGuideFeedback';
import { loftGuideFeedback } from '../app/loftGuideFeedback';
import { ContactStopHudRow } from './ContactStopControl';
import { awaitingSelectionGuidance } from '../app/useFeatureDiagnostic';
import { collectSharpBodyEdges, resolveActiveTargetBodyIndex } from '../app/bodySharpEdges';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateHudExtraGuidanceHint } from '../i18n/surfaceMassI18n';
import { translateHudFieldLabel, translateHudStepText, translateNodeChoiceLabel, translateNodeFieldLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioI18nKey } from '../i18n/studioI18n';

const HUD_FIELD_LABEL_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  Distance: 'hud.field.distance',
  Type: 'hud.field.type',
  Radius: 'hud.field.radius',
  'Radius (mm)': 'hud.field.radiusMm',
  Angle: 'hud.field.angle',
  Thickness: 'hud.field.thickness',
  Depth: 'hud.field.depth',
  Diameter: 'hud.field.diameter',
  Draft: 'hud.field.draft',
  Direction: 'hud.field.direction',
  Operation: 'hud.field.operation',
  Extent: 'hud.field.extent',
  'Tangent propagation': 'hud.field.tangentPropagation',
  'Variable radius': 'hud.field.variableRadius',
  Count: 'hud.field.count',
  Spacing: 'hud.field.spacing',
  'Distance mode': 'hud.field.distanceMode',
  'Total span': 'hud.field.totalSpan',
  Result: 'hud.field.result',
  'Count 2 (1: single row)': 'hud.field.count2',
  'Direction 2': 'hud.field.direction2',
  'Spacing 2': 'hud.field.spacing2',
  Side: 'hud.field.side',
  Normal: 'hud.field.normal',
  'Width X': 'hud.field.widthX',
  'Depth Y': 'hud.field.depthY',
  'Height Z': 'hud.field.heightZ',
  'At X': 'hud.field.atX',
  'At Y': 'hud.field.atY',
  'At Z': 'hud.field.atZ',
  'Wall thickness': 'hud.field.wallThickness',
  Wall: 'hud.field.wall',
  Section: 'hud.field.section',
  'Step roll-over': 'hud.field.stepRollOver',
  'Keep top edge': 'hud.field.keepTopEdge',
  'Face overflow': 'hud.field.faceOverflow',
  'Solid representation': 'hud.field.solidRepresentation',
  Start: 'hud.field.start',
  End: 'hud.field.end',
  Profile: 'hud.field.profile',
  Path: 'hud.field.path',
  'Start offset': 'hud.field.startOffset',
  'Quads along a side': 'hud.field.quadsAlongSide',
  'Spans per face': 'hud.field.spansPerFace',
  'Crease angle': 'hud.field.creaseAngle',
  Move: 'hud.field.move',
  Onto: 'hud.field.onto',
  Orientation: 'hud.field.orientation',
  'Line up': 'hud.field.lineUp',
  Spin: 'hud.field.spin',
  Gap: 'hud.field.gap',
  // Surface, Sheet Metal & Plastic command parameters (#558)
  Continuity: 'hud.field.continuity',
  Bulge: 'hud.field.bulge',
  Mode: 'hud.field.mode',
  'Boundary side (if no edges)': 'hud.field.boundarySide',
  'Bend radius (inner)': 'hud.field.bendRadiusInner',
  'K-factor (0.5: estimate)': 'hud.field.kFactorEstimate',
  Length: 'hud.field.length',
  Position: 'hud.field.position',
  'Length to': 'hud.field.lengthTo',
  'Bend radius (0: the sheet’s)': 'hud.field.bendRadiusSheet',
  'Offset at start': 'hud.field.offsetStart',
  'Offset at end': 'hud.field.offsetEnd',
  Relief: 'hud.field.relief',
  'Relief width (0: T, estimate)': 'hud.field.reliefWidth',
  'Relief depth (0: T, estimate)': 'hud.field.reliefDepth',
  'Corner overlap': 'hud.field.cornerOverlap',
  'Corner gap': 'hud.field.cornerGap',
  'Overlap ratio': 'hud.field.overlapRatio',
  'Insert preset': 'hud.field.insertPreset',
  'Outer Ø': 'hud.field.outerDia',
  Height: 'hud.field.height',
  'Pilot hole Ø': 'hud.field.pilotHoleDia',
  'Hole depth': 'hud.field.holeDepth',
  'Draft angle': 'hud.field.draftAngle',
  'Radial ribs': 'hud.field.radialRibs',
  'Rib thickness': 'hud.field.ribThickness',
  'Rib height': 'hud.field.ribHeight',
  'Rib length': 'hud.field.ribLength',
  'Rib angle': 'hud.field.ribAngle',
  'Centre U': 'hud.field.centreU',
  'Centre V': 'hud.field.centreV',
  'Beam length': 'hud.field.beamLength',
  Width: 'hud.field.width',
  'Base thickness': 'hud.field.baseThickness',
  'Tip thickness': 'hud.field.tipThickness',
  'Hook undercut': 'hud.field.hookUndercut',
  'Entry angle': 'hud.field.entryAngle',
  'Retention angle': 'hud.field.retentionAngle',
  'Hook direction': 'hud.field.hookDirection',
  'Position U': 'hud.field.positionU',
  'Position V': 'hud.field.positionV',
  Pattern: 'hud.field.pattern',
  Boundary: 'hud.field.boundary',
  'Rim width': 'hud.field.rimWidth',
  'Spar width': 'hud.field.sparWidth',
  'Slot width': 'hud.field.slotWidth',
  'Cut depth (0: through)': 'hud.field.cutDepthThrough',
  'Radial spars': 'hud.field.radialSpars',
  'Pattern angle': 'hud.field.patternAngle',
});

const HUD_CHOICE_LABEL_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  Spacing: 'hud.choice.spacing',
  'Total span': 'hud.choice.totalSpan',
  'One body': 'hud.choice.oneBody',
  'Separate bodies': 'hud.choice.separateBodies',
  'Join to plate': 'hud.choice.joinPlate',
  Normal: 'hud.choice.normal',
  'Both sides': 'hud.choice.bothSides',
  Reverse: 'hud.choice.reverse',
  Uniform: 'hud.choice.uniform',
  Circular: 'hud.choice.circular',
  Conic: 'hud.choice.conic',
  'G2 curvature': 'hud.choice.g2Curvature',
  Strict: 'hud.choice.strict',
  Off: 'hud.choice.off',
  On: 'hud.choice.on',
  Faceted: 'hud.choice.faceted',
  'Exact B-Rep': 'hud.choice.exactBrep',
  Union: 'hud.choice.union',
  Subtract: 'hud.choice.subtract',
  'Subtract (keep tool)': 'hud.choice.subtractKeepTool',
  Intersect: 'hud.choice.intersect',
  'One side': 'hud.choice.oneSide',
  Symmetric: 'hud.choice.symmetric',
  'New body': 'hud.choice.newBody',
  'Join to body': 'hud.choice.joinToBody',
  'Cut from body': 'hud.choice.cutFromBody',
  'Outward normal': 'hud.choice.outwardNormal',
  'Flipped (inward)': 'hud.choice.flippedInward',
  'C0 position': 'hud.choice.c0Position',
  'G1 tangent': 'hud.choice.g1Tangent',
  'Natural (G2 curved)': 'hud.choice.naturalG2',
  'Linear (G1 tangent)': 'hud.choice.linearG1',
  'Along the normal': 'hud.choice.alongNormal',
  'Against it': 'hud.choice.againstNormal',
  'Up (normal)': 'hud.choice.upNormal',
  'Down (reverse)': 'hud.choice.downReverse',
  'Material inside': 'hud.choice.materialInside',
  'Material outside': 'hud.choice.materialOutside',
  'Bend outside': 'hud.choice.bendOutside',
  'Outer sharp': 'hud.choice.outerSharp',
  'Inner sharp': 'hud.choice.innerSharp',
  'From the bend': 'hud.choice.fromBend',
  Rectangular: 'hud.choice.rectangular',
  Obround: 'hud.choice.obround',
  None: 'hud.choice.none',
  Butt: 'hud.choice.butt',
  'Partial overlap': 'hud.choice.partialOverlap',
  'Full overlap': 'hud.choice.fullOverlap',
});

const HUD_STEP_LABEL_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  'Target sheet': 'hud.field.targetSheet',
  Edges: 'hud.step.edges',
  Faces: 'hud.step.faces',
  Face: 'hud.step.face',
  Body: 'hud.step.body',
  Bodies: 'hud.step.bodies',
  Profile: 'hud.field.profile',
  Path: 'hud.field.path',
  Target: 'hud.step.target',
  Tool: 'hud.step.tool',
});

const HUD_STEP_TEXT_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  'pick edges, a face, or a body': 'hud.stepText.pickEdgesFaceBody',
  'pick edges': 'hud.guidance.badge.pickEdges',
  'pick bodies': 'hud.guidance.badge.pickBodies',
  'pick a face': 'hud.guidance.badge.pickFace',
  'pick faces': 'hud.guidance.badge.pickFaces',
  'the picked face': 'hud.stepText.pickedFace',
});

const HUD_GUIDANCE_BADGE_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  'pick edges': 'hud.guidance.badge.pickEdges',
  'pick faces': 'hud.guidance.badge.pickFaces',
  'pick face': 'hud.guidance.badge.pickFace',
  'pick profiles': 'hud.guidance.badge.pickProfiles',
  'pick profile': 'hud.guidance.badge.pickProfile',
  'pick path': 'hud.guidance.badge.pickPath',
  'pick bodies': 'hud.guidance.badge.pickBodies',
  'pick body': 'hud.guidance.badge.pickBody',
});

const HUD_GUIDANCE_HINT_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  'Select one or more edges or a face in the 3D viewport to fillet.': 'hud.guidance.hint.fillet',
  'Shift-click two faces in the 3D viewport to create a face fillet.': 'hud.guidance.hint.faceFillet',
  'Select the flat top face of a rib or wall to round side-to-side.': 'hud.guidance.hint.fullRound',
  'Select one or more edges or a face in the 3D viewport to chamfer.': 'hud.guidance.hint.chamfer',
  'Select one or more open faces on the solid to shell.': 'hud.guidance.hint.shell',
  'Select one or more side faces to taper along the pull direction.': 'hud.guidance.hint.draft',
  'Select a flat face (±X, ±Y, or ±Z) where the hole enters.': 'hud.guidance.hint.hole',
  'Shift-click two or more finished sketches or flat faces to loft.': 'hud.guidance.hint.loft',
  'Select a finished sketch profile and a 3D curve path to sweep.': 'hud.guidance.hint.sweepProfile',
  'Select a 3D curve (under Curves & Surfaces) as the sweep path.': 'hud.guidance.hint.sweepPath',
  'Select a finished closed sketch to sweep into a bent pipe.': 'hud.guidance.hint.pipe',
  'Select a flat face or finished closed sketch to revolve around an axis.': 'hud.guidance.hint.revolve',
  'Select the target body first, then Shift-click the cutting body.': 'hud.guidance.hint.subtract',
  'Shift-click two overlapping solid bodies to combine.': 'hud.guidance.hint.combine',
  'Select a solid body in the viewport or Browser tree to mirror.': 'hud.guidance.hint.mirror',
});
import type { ContactStopController } from '../viewport/useContactStopController';
import { resolveStudioDirectEditInverse } from '../app/directEditInverseBridge';
import { isCombineCommandId } from '../app/combineCommand';
import { DirectInverseHudChip } from './DirectInverseHudChip';

/** The HUD's field box: unified 28 px height, recessed studio field surface, crisp focus ring. */
const FIELD = 'h-7! w-full px-2! text-[12px]! font-medium bg-[var(--studio-field)] border-[var(--studio-border)] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35';

interface Props {
  filletEndpoints?: FilletEndpoints | null;
  extraParameters?: Readonly<Record<string, number>>;
  /** The running command (R1d): the HUD subscribes to it — its values, preview state and error — not the App. */
  store: ValueStore<Active | null>;
  onChange(
    key: string,
    value: number | string,
    owner?: Active,
    binding?: {
      expr?: string | null;
      assignment?: { name: string; value: number; expr: string | null };
      usedPromotions?: readonly StagedDimensionPromotion[];
    } | null,
  ): void; onApply(owner: Active): void; onCancel(): void;
  onExpressionDraft?(key: string, draft: HudExpressionDraft | null, owner: Active): void;
  onFilletType?(type: FilletType): void; onRadiusMode?(mode: RadiusMode): void;
  onRemoveFilletEdge?(owner: Active, edge: Active['ctx']['selection']['edges'][number]): void;
  onSelectAllBodyEdges?(owner: Active): void;
  onLocateFilletEdge?(owner: Active, edge: Active['ctx']['selection']['edges'][number] | null): void;
  onFramePreview?(owner: Active): void;
  onFile?(key: string, file: File): void;
  onBoxPreset(owner: Active, patch: BoxDimensions): boolean;
  onHoleOptions(owner: Active, patch: Values): boolean;
  onLoadFastenerSizes?(owner: Active): void;
  placeOnFaceActions?: PlaceOnFaceHudActions;
  errorDiagnostic?: ResolvedFeatureDiagnostic | null;
  onApplySafeRepair?(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic): void;
  onAskAiRepair?(resolved: ResolvedFeatureDiagnostic): void;
  onFocusDiagnosticEntity?(entity: ResolvedDiagnosticEntity, resolved: ResolvedFeatureDiagnostic): void;
  onSwapCombineBodies?(owner: Active): void;
  contactStop?: ContactStopController;
}

/** The floating command HUD: few fields, keyboard-first, with the kernel’s answer inline. (G12f: its fields, choices and
 * actions shadcn's Input, NativeSelect and Button, at the HUD's 26 px in the studio's mono type.) */
export const Hud = memo(function Hud({ filletEndpoints, extraParameters, store, onChange, onExpressionDraft, onApply, onCancel, onFile, onFilletType, onRadiusMode, onRemoveFilletEdge, onSelectAllBodyEdges, onLocateFilletEdge, onHoleOptions, onLoadFastenerSizes, onBoxPreset, placeOnFaceActions, onFramePreview, errorDiagnostic, onApplySafeRepair, onAskAiRepair, onFocusDiagnosticEntity, onSwapCombineBodies, contactStop }: Props) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const active = useStoreValue(store);
  // (Steady through a viewport handle drag: each move's brief 'busy' keeps showing the last answer, see holdHudPreview.)
  const hold = useStoreValue(heldPreviewOf(store));
  const first = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  // (A HUD opened by a viewport pointer drag — an idle handle — leaves focus where it is: the drag keeps the keyboard.)
  useEffect(() => { if (pointerHeldOutsideHud()) return; first.current?.focus(); if (first.current instanceof HTMLInputElement && first.current.type !== 'file') first.current.select(); }, [active?.cmd.id]);
  // (Ended before the App unmounts it.)
  if (!active) return null;
  // (The command as presented — the held preview and its answer's error — for what the HUD shows; handlers, owners and
  // guards keep `active`.)
  const view = presentedActive(active, hold), preview = view.preview;
  const exprDrafts = activeHudExpressionDrafts(active, extraParameters);
  const hasExprDraft = Object.keys(exprDrafts).length > 0;
  const hasVisibleExprError = Object.values(exprDrafts).some(entry => !!entry.error);
  const updateExprDraft = (key: string, draft: HudExpressionDraft | null) => {
    if (onExpressionDraft) {
      onExpressionDraft(key, draft, active);
    } else {
      store.set(current => current && current.cmd === active.cmd && current.ctx === active.ctx
        ? withHudExpressionDraft(current, key, draft)
        : current);
    }
  };
  const faceSelectionFeedback = filletFaceSelectionFeedback(view);
  const interiorProblems = filletInteriorProblems(active);
  const interiorInvalid = Object.keys(interiorProblems).length > 0;
  const sectionProblem = filletSectionNumberProblem(active);
  const draftAngleInvalid = commandNumberRule(active.cmd.id, 'deg') === 'draft-angle' && featureNumberInvalid(active.values.deg, 'draft-angle');
  const sectionRecovery = active.cmd.id === 'fillet' && preview === 'error' && view.error?.historyField === 'shape'
    && (active.values.shape === 'conic' || active.values.shape === 'g2') ? view.error : undefined;
  const guideFeedback = loftGuideFeedback(view);
  const twoGuideFeedback = loftTwoGuideFeedback(view);
  const pathFeedback = sweepPathFeedback(view);
  const planePickFeedback = offsetPlanePickFeedback(view);
  const collapseFeedback = offsetCollapseFeedback(view);
  const neutralFeedback = draftNeutralFeedback(view);
  const extrudeFeedback = extrudeDraftFeedback(view);
  const dependentHoleFeedback = draftDependentHoleFeedback(view);
  const shownAnswer = heldAnswer(active, hold) ?? active;
  const edgeScope = preview === 'ok' ? view.filletScope ?? view.chamferScope : undefined;
  const flangeFlatWarning = active.cmd.id === 'sheet-flange' && preview === 'ok'
    && view.flangeFlatWarning?.ctx === active.ctx
    && (view.flangeFlatWarning.values === active.values || view.flangeFlatWarning.values === shownAnswer.values)
    ? view.flangeFlatWarning : null;
  const shapedSourceScope = active.cmd.id === 'fillet' && active.fillet?.type === 'edge'
    && preview === 'ok' && !edgeScope && (active.values.shape === 'conic' || active.values.shape === 'g2');
  const replacingAxis = active.cmd.id === REVOLVE_AXIS_EDIT;
  const pickingMirrorPlane = awaitingMirrorPlane(active.cmd.id, active.values);
  const alignTargetBody = active.cmd.id === 'align' ? active.ctx.bodies[Number(active.values.targetBody)] : undefined;
  const alignTargetFace = active.cmd.id === 'align' ? active.values.tname : undefined;
  const alignTargetName = typeof alignTargetFace === 'string' && alignTargetFace
    ? alignTargetBody
      ? `${bodyName(active.ctx.doc, alignTargetBody)} · ${humanizeFaceName(alignTargetFace, active.ctx.doc)}`
      : humanizeFaceName(alignTargetFace, active.ctx.doc)
    : null;
  const cutSource = isCutPattern(active.cmd.id) ? cutPatternSourceLabel(active.ctx.doc.nodes,
    active.ctx.rectangularCutSource?.node ?? selectedCutPatternSource(active.ctx)) : null;
  const directInverse = (active.cmd.id === 'offset-face' || active.cmd.id === 'transform-face' || active.cmd.id === 'fillet')
    ? resolveStudioDirectEditInverse(active.cmd.id, active.ctx, active.values, { allowZeroProbe: true })
    : null;
  const fields = shownFields(active.cmd.fields?.(extrudeJoinContext(active), active.values) ?? [], active.values).filter(f =>
    !(active.fillet?.type === 'edge' && active.fillet.radiusMode === 'constant' && (f.key === 'endRadius' || f.key.startsWith('station'))));
  const applyFieldsBlocked = interiorInvalid || !!sectionProblem || draftAngleInvalid || hasExprDraft;
  const independent = !!active.independentExtrude || selectedExtrudeJoin(active);
  const applyBlocked = active.preview !== 'ok' || applyFieldsBlocked || (independent && !currentIndependentExtrudePreview(active));
  // (What the button shows; its click still checks applyBlocked. While a busy is held, the independent Extrude preview is
  // the held answer's: it matches that answer's values, not the ones the drag just published.)
  const applyShownBlocked = preview !== 'ok' || applyFieldsBlocked || (independent && !currentIndependentExtrudePreview(shownAnswer));
  const captureFirst = (element: HTMLInputElement | HTMLSelectElement | null) => { first.current = element; };
  const changeValue = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const input = event.currentTarget, key = input.dataset.key;
    if (!key) return;
    onChange(key, input.dataset.kind === 'text' || input.dataset.kind === 'choice' ? input.value : input.value === '' ? '' : Number(input.value), active);
  };
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget, key = input.dataset.key, file = input.files?.[0];
    input.value = '';
    if (file && key) onFile?.(key, file);
  };
  const renderField = (input: Field, index: number) => {
    const fieldBase = { ...input, label: commandFieldLabel(active.cmd.id, active.fillet, input.key, input.label) };
    const field = active.cmd.id === 'prism' && fieldBase.key === 'n' && fieldBase.kind === 'count'
      ? { ...fieldBase, max: 64 }
      : fieldBase;
    const value = active.values[field.key], ref = index === 0 ? captureFirst : undefined;
    const showCountRange = field.kind === 'count' && ((active.cmd.id === 'circular-pattern' && field.key === 'count') || (active.cmd.id === 'hole' && field.key === 'pn'));
    const invalidCount = showCountRange && (!Number.isInteger(Number(value)) || Number(value) < (field.min ?? -Infinity) || Number(value) > (field.max ?? Infinity));
    const numberRule = commandNumberRule(active.cmd.id, field.key, active.values.op);
    const bounds = featureNumberBounds(numberRule);
    const radiusField = active.cmd.id === 'fillet' && field.key === 'radius';
    const range = showCountRange ? `Whole number from ${field.min} to ${field.max}` : numberRule && featureNumberInvalid(value, numberRule) ? featureNumberRange(numberRule) : null;
    const rangeId = range ? `hud-number-range-${field.key}` : undefined;
    const collapseError = field.key === 'd' ? collapseFeedback : field.key === 'neutral' ? neutralFeedback : field.key === 'draft' ? extrudeFeedback : undefined;
    const collapseId = field.key === 'neutral' ? 'hud-draft-neutral' : 'hud-offset-collapse';
    const invalidNumber = numberRule && featureNumberInvalid(value, numberRule);
    const interiorProblem = interiorProblems[field.key as FilletInteriorKey];
    const interiorId = `hud-fillet-interior-${field.key}`;
    const loftGuide = active.cmd.id === 'loft' && (field.key === 'guide' || field.key === 'guideB');
    const guideError = twoGuideFeedback?.field === field.key ? twoGuideFeedback.text : field.key === 'guide' ? guideFeedback : undefined;
    const guideErrorId = `hud-loft-guide-error-${field.key}`;
    const shapeError = field.key === 'shape' ? sectionRecovery : undefined;
    const shapeErrorId = 'hud-fillet-section-recovery';
    const independentOperation = field.key === 'op' && !!active.independentExtrude;
    const suggestion = independentOperation && value === 'new' && field.kind === 'choice'
      ? field.options.find(option => option.value.startsWith('join:'))?.label : undefined;
    const suggestionId = suggestion ? 'hud-extrude-join-suggestion' : undefined;
    const pendingExprs: Record<string, string> = {};
    const pendingParamVals: Record<string, number> = {};
    for (const promo of active.pendingPromotions ?? []) pendingParamVals[promo.symbol] = promo.value;
    for (const [k, entry] of Object.entries(active.pendingParameters ?? {})) {
      pendingParamVals[k] = entry.value;
      if (entry.expr) pendingExprs[k] = entry.expr;
    }
    const mergedExtraParams = extraParameters || Object.keys(pendingParamVals).length
      ? { ...(extraParameters ?? {}), ...pendingParamVals }
      : undefined;
    const fieldExpr = exprDrafts[field.key];
    const exprError = fieldExpr?.error ?? null;
    const exprErrorId = exprError ? `hud-expr-error-${field.key}` : undefined;
    const exprUnit = field.kind === 'mm' ? ' mm' : field.kind === 'deg' ? '°' : '';
    const exprHint = fieldExpr && fieldExpr.ok && fieldExpr.value !== null
      ? fieldExpr.assignment
        ? `${fieldExpr.assignment.name} = ${field.kind === 'count' ? Math.round(fieldExpr.value) : fieldExpr.value}${exprUnit} · press Enter`
        : `= ${field.kind === 'count' ? Math.round(fieldExpr.value) : fieldExpr.value}${exprUnit} · press Enter`
      : null;
    const exprHintId = exprHint ? `hud-expr-hint-${field.key}` : undefined;
    let control: ReactNode;
    if (field.kind === 'choice') control = <NativeSelect className={FIELD} ref={ref} aria-label={field.label} data-key={field.key} data-kind="choice" value={String(value)} onChange={changeValue}
      title={loftGuide ? t('hud.loftGuideCopiesTip') : undefined}
      aria-invalid={guideError || shapeError ? true : undefined} aria-describedby={guideError ? guideErrorId : shapeError ? shapeErrorId : suggestionId}
      onKeyDown={independentOperation || (active.cmd.id === 'hole' && field.key === 'type') ? event => {
        if (independentOperation && (event.key === 'Enter' || event.key === ' ')) event.stopPropagation();
        stepNativeSelect(event, next => onChange(field.key, next, active));
      } : undefined}>
      {field.options.map(option => <option key={option.value} value={option.value}>
        {alignTargetName && field.key === 'target' && option.value === 'face'
          ? alignTargetName
          : HUD_CHOICE_LABEL_I18N[option.label]
            ? t(HUD_CHOICE_LABEL_I18N[option.label])
            : translateNodeChoiceLabel(locale, option.label)}
      </option>)}
    </NativeSelect>;
    else if (field.kind === 'text') control = <Input className={FIELD} ref={ref} type="text" aria-label={field.label} data-key={field.key} data-kind="text" maxLength={field.maxLength} value={String(value ?? '')} onChange={changeValue} />;
    else if (field.kind === 'file') control = <span className="min-w-0"><Input className={FIELD} ref={ref} type="file" aria-label={field.label} data-key={field.key} accept={field.accept} disabled={!onFile} onChange={chooseFile} /><span className="muted small">{field.filename(value ?? '') ?? (active.upload === 'busy' ? t('hud.loadingFont') : t('hud.noFilePrepared'))}</span></span>;
    else {
      const docParams = mergedExtraParams ? { ...active.ctx.doc.parameters, ...mergedExtraParams } : active.ctx.doc.parameters;
      const paramNames = Object.keys(docParams);
      const editingExpr = !!fieldExpr;
      const unitKind = unitKindForFieldMeta(field);
      const committedBinding = active.fieldExprBindings?.[field.key] ?? null;
      const commitExpression = (raw: string, draftPromotions?: readonly StagedDimensionPromotion[]) => {
        const evaluated = evaluateExpressionDraft(
          { text: raw, attempted: true, ...(draftPromotions ? { promotions: draftPromotions } : {}) },
          active.ctx.doc,
          { unitKind, extraParameters: mergedExtraParams, extraExpressions: pendingExprs },
        );
        if (!evaluated.ok || evaluated.value === null) {
          updateExprDraft(field.key, {
            text: raw,
            attempted: true,
            ...(draftPromotions ? { promotions: draftPromotions } : {}),
          });
          return;
        }
        const nextVal = field.kind === 'count' ? Math.round(evaluated.value) : evaluated.value;
        onChange(
          field.key,
          nextVal,
          active,
          evaluated.assignment
            ? { assignment: evaluated.assignment, expr: evaluated.assignment.name, usedPromotions: evaluated.usedPromotions }
            : evaluated.boundExpr
              ? { expr: evaluated.boundExpr, usedPromotions: evaluated.usedPromotions }
              : { expr: null },
        );
        if (store.get()?.exprDrafts?.[field.key]) updateExprDraft(field.key, null);
      };
      const onNumberKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const rawCur = formatHudNumberValue(value);
        if (isFeatureExpressionTriggerKey(event.key, rawCur, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)) {
          event.preventDefault();
          const base = event.key === '=' || /^[A-Za-z_]$/.test(event.key) ? '' : rawCur;
          updateExprDraft(field.key, { text: base + event.key });
        }
      };
      control = <span className="num"><span className="num-box">{editingExpr
        ? <HudExprInput
            inputRef={ref}
            field={field}
            doc={active.ctx.doc}
            unitKind={unitKind}
            draft={fieldExpr.draft}
            exprError={exprError}
            exprErrorId={exprErrorId}
            exprHintId={exprHintId}
            onUpdateDraft={next => updateExprDraft(field.key, next)}
            onCommit={(raw, promos) => commitExpression(raw, promos)}
          />
        : <Input className={FIELD + ' pr-7!'} ref={element => { if (ref) ref(element); element?.setCustomValidity(interiorProblem ?? ((radiusField || numberRule === 'scale-factor' || numberRule === 'open-unit' || numberRule === 'draft-angle' || numberRule === 'chamfer-angle' || active.cmd.id === 'chamfer' && numberRule === 'positive') && invalidNumber ? featureNumberRange(numberRule) + '.' : '')); }} type="number" aria-label={field.label} aria-invalid={invalidCount || invalidNumber || !!collapseError || !!interiorProblem || undefined} aria-describedby={[rangeId, interiorProblem ? interiorId : undefined, collapseError ? collapseId : undefined].filter(Boolean).join(' ') || undefined} data-key={field.key} data-kind={field.kind} step={field.kind === 'count' ? 1 : 'any'} min={numberRule === 'nonzero' ? undefined : bounds.min ?? field.min} max={bounds.max ?? field.max} value={formatHudNumberValue(value)} onChange={changeValue} onKeyDown={onNumberKeyDown}
            onPaste={e => {
              const pasted = e.clipboardData.getData('text');
              if (!isExpressionText(pasted)) return;
              e.preventDefault();
              commitExpression(pasted);
            }} />}
        {field.kind === 'mm' && <em>mm</em>}{field.kind === 'deg' && <em>°</em>}{field.kind === 'ratio' && numberRule !== 'open-unit' && <em>×</em>}</span>
        {!editingExpr && committedBinding && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-0.5 h-5 shrink-0 px-1 font-mono text-[10px] text-primary hover:underline"
            title={t('hud.editExprBindingTip', { expr: committedBinding })}
            onClick={() => updateExprDraft(field.key, { text: committedBinding })}
          >
            ={committedBinding}
          </Button>
        )}
        {!editingExpr && isThreadClearanceField(active.cmd.id, field.key) && (
          <div
            className="mt-1 flex flex-wrap items-center gap-1"
            role="group"
            aria-label="3D-Print thread radial clearance presets"
            data-thread-clearance-presets="true"
          >
            {THREAD_CLEARANCE_PRESETS.map(preset => {
              const currentNum = Number(value);
              const isCurrent = Number.isFinite(currentNum) && Math.abs(currentNum - preset.mm) < 1e-4;
              return (
                <Button
                  key={preset.id}
                  type="button"
                  size="xs"
                  variant={isCurrent ? 'default' : 'outline'}
                  className="h-5 px-1.5 font-mono text-[9.5px]"
                  title={preset.hint}
                  data-thread-clearance-preset={preset.id}
                  aria-pressed={isCurrent}
                  onClick={() => onChange(field.key, preset.mm, active)}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
        )}
        {paramNames.length > 0 && <NativeSelect className="param-bind" aria-label={`${field.label} parameter`} data-tip={t('hud.useParameter')} data-tip-desc={t('hud.useParameterDesc')} value=""
          onChange={e => {
            const name = e.target.value;
            if (!name || !Object.hasOwn(docParams, name)) return;
            const pv = docParams[name];
            if (Number.isFinite(pv)) onChange(field.key, field.kind === 'count' ? Math.round(pv) : pv, active, { expr: name });
          }}>
          <option value="">ƒ</option>{paramNames.map(n => <option key={n} value={n}>{n} ({docParams[n]})</option>)}
        </NativeSelect>}</span>;
    }
    const localizedFieldLabel = HUD_FIELD_LABEL_I18N[field.label]
      ? t(HUD_FIELD_LABEL_I18N[field.label])
      : translateHudFieldLabel(locale, field.label);
    return <label key={field.key} className="field"><span>{localizedFieldLabel}</span>
      <span className="min-w-0">{control}{range && <span id={rangeId} role={(radiusField || numberRule === 'scale-factor' || numberRule === 'open-unit' || numberRule === 'draft-angle' || numberRule === 'chamfer-angle' || active.cmd.id === 'chamfer' && numberRule === 'positive') && invalidNumber ? 'status' : undefined} className={(radiusField || numberRule === 'scale-factor' || numberRule === 'open-unit' || numberRule === 'draft-angle' || numberRule === 'chamfer-angle' || active.cmd.id === 'chamfer' && numberRule === 'positive') && invalidNumber ? 'hud-error small block' : 'muted small block'}>{range}</span>}</span>
      {exprError && <span className="hud-error col-span-2" id={exprErrorId} role="status">{exprError}</span>}
      {!exprError && exprHint && <span className="muted small col-span-2" id={exprHintId}>{exprHint}</span>}
      {interiorProblem && <span className="hud-error col-span-2" id={interiorId} role="status">{interiorProblem}</span>}
      {shapeError && <span className="col-span-2"><FeatureFailureNotice error={shapeError} id={shapeErrorId} /></span>}
      {collapseError && <span className="col-span-2"><FeatureFailureNotice error={collapseError} id={collapseId} /></span>}
      {guideError && <span className="hud-error col-span-2" id={guideErrorId} role="status">{guideError}</span>}
      {suggestion && <span className="muted small col-span-2" id={suggestionId}>{t('hud.suggestedPrefix', { text: suggestion })}</span>}
    </label>;
  };
  const selectionGuidance = awaitingSelectionGuidance(active.cmd.id, active.ctx.selection, active.ctx.direct?.length);
  const statusClass = hasVisibleExprError ? 'error' : hasExprDraft ? 'busy' : selectionGuidance ? 'input' : preview;
  const statusContract = hasVisibleExprError ? 'invalid' : hasExprDraft ? 'stale'
    : selectionGuidance ? 'empty' : preview === 'ok' ? 'ready' : preview === 'error' ? 'invalid' : preview === 'busy' ? 'busy' : 'empty';
  const statusLabel = hasVisibleExprError ? t('hud.status.invalid') : hasExprDraft ? t('hud.status.formula')
    : selectionGuidance ? (HUD_GUIDANCE_BADGE_I18N[selectionGuidance.badge] ? t(HUD_GUIDANCE_BADGE_I18N[selectionGuidance.badge]) : selectionGuidance.badge)
    : preview === 'busy' ? t('hud.status.evaluating') : preview === 'ok' ? t('hud.status.preview') : preview === 'input' ? (replacingAxis ? t('hud.status.pickEdge') : active.cmd.id === 'snap-move' ? t('hud.status.pickPointEdge') : t('hud.status.pickFace')) : t('hud.status.refused');
  const hudTitle = active.fillet ? t('cmd.fillet') : localizedCommandTooltipLabel(active.cmd, t);
  return (
    <div className="card hud" role="dialog" aria-label={active.fillet ? 'Fillet' : active.cmd.label}>
      <div className="hud-title"><Icon name={commandIconName(active.cmd.id, active.cmd.icon)} small className="accent" />{hudTitle}
        <span className="grow" /><span className={'status ' + statusClass} {...cadContractAttrs({ status: statusContract })}>{statusLabel}</span></div>
      {active.cmd.place && <div className="hud-steps"><div className={'hud-step' + (active.placing ? '' : ' done')}>
        <Icon name={active.placing ? 'radio_button_unchecked' : 'check_circle'} small /><b>{t('hud.placeStep')}</b><span>{active.placing ? t('hud.placeClickHint') : t('hud.placeDragHint')}</span></div></div>}
      {active.cmd.steps && <div className="hud-steps">
        {active.cmd.steps(active.ctx, active.values).filter(step => {
          if (edgeScope && step.label === 'Edges') return false;
          if (active.cmd.id !== 'loft') return true;
          if (step.label === 'Guide' && step.done && active.values.guide) return false;
          if (step.label === 'Guides' && (twoGuideFeedback || (step.done && preview === 'ok'))) return false;
          return true;
        }).map(step => {
          const endFace = step.label === 'End face' && isExtrudeToFace(active.cmd.id, active.values);
          const guideStep = active.cmd.id === 'loft' && step.label === 'Guides';
          const requiresPreview = guideStep || endFace || (step.label === 'Move' && (active.cmd.id === 'offset-face' || active.cmd.id === 'offset-face-edit')) || (step.label === 'Reference plane' && isReferencePlaneEdit(active.cmd.id, active.values))
            || (step.label === 'Axis' && replacingAxis);
          const pathError = step.label === 'Faces' ? faceSelectionFeedback?.text : step.label === 'Path' ? pathFeedback : step.label === 'Reference plane' ? planePickFeedback : undefined;
          const done = step.done && !(pathError && step.label !== 'Faces') && (!requiresPreview || preview === 'ok');
          const rawStepText = pathError ?? (guideStep && step.done && preview !== 'ok' ? preview === 'error' ? 'Guide geometry was not accepted. Review the error below.' : 'Validating guide geometry…' : step.text);
          const humanizedStepText = pathError ? rawStepText : humanizeHudStepText(rawStepText, active.ctx.doc);
          const displayStepText = HUD_STEP_TEXT_I18N[humanizedStepText]
            ? t(HUD_STEP_TEXT_I18N[humanizedStepText])
            : translateHudStepText(locale, humanizedStepText);
          const stepHeading = shapedSourceScope && step.label === 'Edges'
            ? 'Selected source edges'
            : HUD_STEP_LABEL_I18N[step.label]
              ? t(HUD_STEP_LABEL_I18N[step.label])
              : translateNodeFieldLabel(locale, step.label);
          return <div key={step.label} className={'hud-step' + (done ? ' done' : '')}>
            <Icon name={done ? 'check_circle' : 'radio_button_unchecked'} small /><b>{stepHeading}</b><span role={pathError ? 'status' : undefined} title={displayStepText !== rawStepText ? rawStepText : undefined}>{displayStepText}</span>
          </div>;
        })}
      </div>}
      {flangeFlatWarning && <div className="hud-error" role="status">{t('hud.flangeNoFlatWarning', { reason: flangeFlatWarning.reason })}</div>}
      {shapedSourceScope && (
        <AuditDisclosure auditId="hud-fillet-scope-note" kind="scope" summary={t('hud.tangentScopeUnavailable')}>
          <p className="cad-audit-item">{t('hud.tangentScopeNote')}</p>
        </AuditDisclosure>
      )}
      {active.fillet?.radiusMode === 'varying' && <FilletEndpointNotice locations={filletEndpoints ?? {reason:'Original endpoint locations are unavailable for the current source.'}} />}
      {edgeScope && <div className="hud-steps" role="group" aria-label={view.filletScope ? 'Fillet scope' : 'Chamfer scope'}>
        <div className="field"><span>{t('hud.pickedNativeEdges')}</span><span title={edgeScope.picked.join('\n')}>{edgeScope.picked.length}</span></div>
        {edgeScope.added
          ? <div className="field"><span>{t('hud.tangentEdgesAdded')}</span><span title={edgeScope.added.join('\n')}>{edgeScope.added.length}</span></div>
          : <p className="small muted">{t('hud.exactTangentUnavailable')}</p>}

      </div>}
      {(active.fillet?.type === 'edge' || active.cmd.id === 'chamfer') && (() => {
        const targetBodyIdx = resolveActiveTargetBodyIndex(active.ctx.bodies, active.ctx.selection);
        if (targetBodyIdx === null) return null;
        const body = active.ctx.bodies[targetBodyIdx];
        const sharpEdges = collectSharpBodyEdges(body, targetBodyIdx);
        if (sharpEdges.length === 0) return null;
        const pickedSet = new Set(
          active.ctx.selection.edges.filter(e => e.body === targetBodyIdx).map(e => e.edge),
        );
        const effectivePickedCount = pickedSet.size > 0
          ? pickedSet.size
          : (edgeScope?.picked.length ?? 0);
        const allSelected = (sharpEdges.every(e => pickedSet.has(e.edge)) && pickedSet.size >= sharpEdges.length)
          || effectivePickedCount >= sharpEdges.length;
        const countLabel = t('hud.allEdgesCount').replace('{count}', String(sharpEdges.length));
        return (
          <div className="hud-steps" role="group" aria-label={t('hud.allEdgesAction')}>
            <div className="flex items-center justify-between gap-2">
              {allSelected ? (
                <span
                  data-hud-all-edges-badge="true"
                  className="inline-flex items-center rounded border border-primary/50 bg-primary/15 px-2 py-0.5 text-[12px] font-medium text-[var(--studio-accent-text)]"
                >
                  {countLabel}
                </span>
              ) : (
                <span className="text-[12px] text-muted-foreground">
                  {t('hud.pickedEdgesHint')
                    .replace('{picked}', String(effectivePickedCount))
                    .replace('{total}', String(sharpEdges.length))}
                </span>
              )}
              {!allSelected && onSelectAllBodyEdges && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  className="h-7 px-2 text-[12px]"
                  data-hud-select-all-edges="true"
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
                  onClick={() => onSelectAllBodyEdges(active)}
                >
                  {countLabel}
                </Button>
              )}
            </div>
          </div>
        );
      })()}
      {active.fillet?.type === 'edge' && onRemoveFilletEdge && active.ctx.selection.edges.length > 0
        && <FilletPickedEdges active={active} onRemove={onRemoveFilletEdge} onLocate={onLocateFilletEdge} />}
      {preview === 'ok' && view.extrudeResult && <div className="hud-steps" aria-label="Extrude result">
        <div className="field"><span>{t('hud.extrudeTarget')}</span><span>{view.extrudeResult.target}</span></div>
        <div className="field"><span>{t('hud.extrudeResult')}</span><span>{view.extrudeResult.pieces}{view.extrudeResult.solid ? ' solid' : ''} piece{view.extrudeResult.pieces === 1 ? '' : 's'}</span></div>
      </div>}
      <div className="hud-fields">
        {cutSource && <div className="field"><span>{t('hud.cutSource')}</span><span>{cutSource}</span></div>}
        {active.fillet && <FilletTypeFields type={active.fillet.type} mode={active.fillet.radiusMode} onType={onFilletType} onMode={onRadiusMode} />}
        {fields.map(renderField)}
        {((active.cmd.id === 'linear-pattern' && active.values.result !== 'separate' && active.values.distanceMode === 'span')
          || (active.cmd.id === 'edit' && fields.some(field => field.key === 'span')))
          && <LinearSpanSpacing span={Number(active.values.span)} count={Number(active.values.count)} />}
      </div>
      {active.cmd.id === 'hole' && active.values.type === 'tapped' && onLoadFastenerSizes
        && fields.some(field => field.key === 'thread' && field.kind === 'choice' && field.options.length === 0) && (
        <div className="hud-steps" role="group" aria-label="Tapped hole fastener sizes">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="secondary" size="xs" type="button"
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => onLoadFastenerSizes(active)}>
              {t('hud.loadSampleFasteners')}
            </Button>
          </div>
        </div>
      )}
      {active.cmd.id === 'hole' ? <HolePresets key={activeKey(active, active.values)} values={active.values}
        onUse={options => onHoleOptions(active, options)} onReset={() => {
          const defaults = active.cmd.defaults?.(active.ctx);
          if (!defaults) return false;
          const { type, d, depth, cd, ch, csd } = defaults;
          return onHoleOptions(active, { type, d, depth, cd, ch, csd });
        }} /> : null}
      {active.cmd.id === 'box' ? <BoxPresets values={active.values} onUse={dimensions => onBoxPreset(active, dimensions)} /> : null}
      {directInverse && (
        <DirectInverseHudChip
          inverse={directInverse}
          onSelectMode={(key, mode) => onChange(key, mode, active)}
        />
      )}
      {active.cmd.id === 'move' && contactStop && <ContactStopHudRow controller={contactStop} />}
      {active.cmd.id === 'fill-feature-pattern' && <FillPatternHints />}
      {active.cmd.id === PLACE_ON_FACE && placeOnFaceActions && (
        <div className="hud-steps" role="group" aria-label="Place on face quick controls">
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="xs" type="button" aria-label="Spin -90 degrees"
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => placeOnFaceActions.spinBy(-90)}>-90°</Button>
            <Button variant="ghost" size="xs" type="button" aria-label="Spin +90 degrees"
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => placeOnFaceActions.spinBy(90)}>+90°</Button>
            <Button variant="ghost" size="xs" type="button" aria-pressed={active.values.flip === 'yes'}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => placeOnFaceActions.toggleFlip()}>{active.values.flip === 'yes' ? t('hud.placeOnFaceFlipped') : t('hud.placeOnFaceFlip')}</Button>
            <Button variant="ghost" size="xs" type="button" aria-pressed={!!active.placing}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => placeOnFaceActions.toggleTracking()}>{active.placing ? t('hud.placeOnFaceDragging') : t('hud.placeOnFacePick')}</Button>
          </div>
          <div className="small muted">{t('hud.placeOnFaceShortcuts')}</div>
        </div>
      )}
      {selectionGuidance ? (
        <div className="small muted" role="status" data-selection-guidance="true" data-selection-badge={selectionGuidance.badge} style={{ padding: '6px 8px', borderRadius: 6, background: 'rgba(255,255,255,0.035)', border: '1px solid var(--line-soft)' }}>
          {HUD_GUIDANCE_HINT_I18N[selectionGuidance.hint] ? t(HUD_GUIDANCE_HINT_I18N[selectionGuidance.hint]) : (translateHudExtraGuidanceHint(locale, selectionGuidance.hint) ?? selectionGuidance.hint)}
        </div>
      ) : (
        preview === 'error' && view.error && !faceSelectionFeedback?.hideError && !guideFeedback && !twoGuideFeedback && !pathFeedback && !collapseFeedback && !neutralFeedback && !extrudeFeedback && !sectionRecovery && !hasInlineFilletRadiusError(view) && !(active.cmd.id === 'scale' && featureNumberInvalid(active.values.factor, 'scale-factor') && view.error.title === 'Enter a valid Factor') && !(draftAngleInvalid && view.error.code === 'DRAFT_ANGLE') && !(view.error.historyField && (interiorProblems[view.error.historyField as FilletInteriorKey] || view.error.historyField === sectionProblem?.key)) && <FeatureFailureNotice error={dependentHoleFeedback ?? view.error} diagnostic={errorDiagnostic} doc={active.ctx.doc} onApplySafeRepair={onApplySafeRepair} onAskAi={errorDiagnostic?.safeRepair ? undefined : onAskAiRepair} onFocusEntity={onFocusDiagnosticEntity} />
      )}
      <div className="hud-actions">
        {active.cmd.id === 'align' && active.values.target === 'face' && (
          <>
            <Button variant="ghost" aria-label="Spin -90 degrees"
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={() => {
                const cur = Number(active.values.spinDeg ?? 0);
                const next = (((cur - 90) % 360) + 360) % 360;
                onChange('spinDeg', next, active);
              }}>−90°</Button>
            <Button variant="ghost" aria-label="Spin +90 degrees"
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={() => {
                const cur = Number(active.values.spinDeg ?? 0);
                const next = (((cur + 90) % 360) + 360) % 360;
                onChange('spinDeg', next, active);
              }}>+90°</Button>
            <Button variant="ghost" aria-label="Flip orientation"
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={() => {
                const next = active.values.orientation === 'coplanar' ? 'flush' : 'coplanar';
                onChange('orientation', next, active);
              }}>{t('hud.align.flip')}</Button>
          </>
        )}
        {active.cmd.id === 'mirror' && <Button variant="ghost" aria-pressed={pickingMirrorPlane}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
          onClick={() => onChange('pickPlane', pickingMirrorPlane ? '' : 'yes')}>{pickingMirrorPlane ? t('hud.mirror.cancelPlanePick') : t('hud.mirror.pickPlane')}</Button>}
        {isCombineCommandId(active.cmd.id) && onSwapCombineBodies && active.ctx.bodies.length >= 2 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-hud-combine-swap="true"
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            onClick={() => onSwapCombineBodies(active)}
          >
            {t('hud.combine.swapTargetTool')}
          </Button>
        )}
        <span className="grow" />
        {/* Keep native button activation from also reaching the window's Apply shortcut. */}
        {active.cmd.id === 'retaining-ring' && onFramePreview && <Button variant="ghost" disabled={preview !== 'ok'} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }} onClick={() => onFramePreview(active)}>{t('hud.retainingRing.viewPreview')}</Button>}
        <Button variant="secondary" onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }} onClick={onCancel}>{t('common.cancel')}</Button>
        <Button variant="default" disabled={applyShownBlocked} onClick={() => { if (!applyBlocked) onApply(active); }}>{t('common.apply')}</Button>
      </div>
    </div>
  );
});

interface HudExprInputProps {
  inputRef?: (el: HTMLInputElement | HTMLSelectElement | null) => void;
  field: Field;
  doc: StudioDoc;
  unitKind: DimensionUnitKind;
  draft: HudExpressionDraft;
  exprError: string | null;
  exprErrorId: string | undefined;
  exprHintId: string | undefined;
  onUpdateDraft: (next: HudExpressionDraft | null) => void;
  onCommit: (raw: string, promos?: readonly StagedDimensionPromotion[]) => void;
}

function HudExprInput({
  inputRef,
  field,
  doc,
  unitKind,
  draft,
  exprError,
  exprErrorId,
  exprHintId,
  onUpdateDraft,
  onCommit,
}: HudExprInputProps) {
  const localRef = useRef<HTMLInputElement | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    const editorId = `hud:${field.key}`;
    return registerActiveExpressionEditor({
      editorId,
      editingSourceId: null,
      targetParameterName: null,
      targetUnitKind: unitKind,
      getInput: () => localRef.current,
      isCycleDependency: (symbol, deps) => wouldReferenceCreateCycle(doc, null, symbol, deps),
      resolveOrAllocateSymbol: source => {
        const existing = draftRef.current.promotions?.find(p => p.sourceId === source.sourceId);
        if (existing) return existing.symbol;
        const map = new Map((draftRef.current.promotions ?? []).map(p => [p.symbol, p]));
        return allocateNextDimensionSymbol(doc, map);
      },
      insertReference: (token, promotion) => {
        const el = localRef.current;
        const currentText = draftRef.current.text;
        const { nextText, nextCaret } = spliceTokenAtSelection(
          currentText,
          el?.selectionStart ?? currentText.length,
          el?.selectionEnd ?? currentText.length,
          token,
        );
        const nextPromos = promotion
          ? [...(draftRef.current.promotions ?? []).filter(p => p.symbol !== promotion.symbol), promotion]
          : draftRef.current.promotions;
        onUpdateDraft({
          ...draftRef.current,
          text: nextText,
          ...(nextPromos?.length ? { promotions: nextPromos } : {}),
        });
        restoreInputCaret(el, nextCaret);
      },
      reportError: () => {
        onUpdateDraft({ ...draftRef.current, attempted: true });
      },
    });
  }, [field.key, unitKind, doc, onUpdateDraft]);

  return (
    <Input
      className={FIELD + ' pr-7!'}
      ref={el => {
        localRef.current = el;
        if (inputRef) inputRef(el);
      }}
      autoFocus
      type="text"
      inputMode="text"
      aria-label={field.label}
      aria-invalid={exprError ? true : undefined}
      aria-describedby={exprErrorId ?? exprHintId}
      data-key={field.key}
      data-kind={field.kind}
      data-expression-input="true"
      value={draft.text}
      onChange={e => onUpdateDraft({ ...draft, text: e.target.value })}
      onBlur={() => onCommit(draft.text, draft.promotions)}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          onCommit(draft.text, draft.promotions);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onUpdateDraft(null);
        }
      }}
    />
  );
}
