import { CadPartLimits } from '@barocss/cad';
import type { ContactStopController } from '../viewport/useContactStopController';
import { avoidPlanarCutCylinderTangencyOnDrag } from '../viewport/holeDragTangentGuard';
import { resolveStudioDirectEditInverse } from '../app/directEditInverseBridge';
import { isCombineHudCommandId, resolveCombineOperationTitleKey } from '../app/combineCommand';
import { DirectInverseHudChip } from './DirectInverseHudChip';
import { commandFieldLabel } from '../app/commandFieldLabel';
import { clampRectTubeOuterRadiusForSize } from '../app/frameStudioCommands';
import { splitFieldLabel } from './fieldLabel';
import { validateCellGridWallWidth } from '../app/detailToolsGuards';
import { isThreadClearanceField } from './threadClearancePresets';
import { evaluateHudDomainGuards, resolveHudFieldDomainMeta, resolveHudQuickSliderFallbackMax, resolveHudStepPlasticLabel } from './hudDomainGuards';
import { collectSharpBodyEdges, resolveActiveTargetBodyIndex } from '../app/bodySharpEdges';
import { HudAlignSpinControls, HudAllEdgesScopeBar, HudPlaceOnFaceControls, HudThreadClearancePresets } from './HudSecondaryControls';
import { HudFaceThreadControls } from './sheetAndThreadControls';
import { humanizeFaceName, humanizeHudStepText } from '../app/humanizeEntityIds';
import { formatHudNumberValue } from './hudNumberFormat';
import type { FilletEndpoints } from '../app/filletEndpoints';
import { FilletEndpointNotice } from './FilletEndpointNotice';
import { extrudeDraftFeedback } from '../app/extrudeDraftFailure';
import { resolveProactiveFieldMax } from '../app/gizmoSafeLimits';
import { draftDependentHoleFeedback } from '../app/draftDependentHoleFeedback';
import { hasInlineFilletRadiusError } from '../app/filletRadiusNotice';
import { diagnoseFilletBottleneck, shouldDiagnoseFilletBottleneck } from '../app/filletTangentAndBottleneck';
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
import { isSplitSketchInfinitelyExtended, listSplitSketchOptions, listSplitSurfaceOptions } from '../app/splitToolPicker';
import { bodyName, extrudeProfile, oneBody } from '@barocss/cad-model/app';
import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { toLocal, xyPlane } from '@barocss/cad-model/sketch';
import { isReferencePlaneEdit } from '@barocss/cad-model/app';
import { isExtrudeToFace } from '@barocss/cad-model/app';
import { REVOLVE_AXIS_EDIT } from '@barocss/cad-model/app';
import { PLACE_ON_FACE } from '@barocss/cad-model/app';
import type { PlaceOnFaceHudActions } from '../app/usePlaceOnFaceController';
import { memo, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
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
import { isExpressionText, isFeatureExpressionTriggerKey, shouldPromoteNumericInputToExpression } from '../app/mathExpression';
import { useStoreValue, type ValueStore } from '../state/valueStore';
import { heldAnswer, heldPreviewOf, markHudInteraction, pointerHeldOutsideHud, presentedActive } from '../state/heldPreview';
import type { Field, Values } from '@barocss/cad-model/app';
import { activeKey, awaitingMirrorPlane, awaitingStudioRevolveAxis, currentIndependentExtrudePreview, extrudeJoinContext, missingCommandField, selectedExtrudeJoin, type Active, type HudExpressionDraft } from '../app/commandState';
import { commandNumberRule, featureNumberBounds, featureNumberInvalid, featureNumberRange, filletSectionNumberProblem } from '../app/featureNumberInput';
import { getCommandFieldBounds, getCommandFieldUnit } from '../app/commandSpecRegistry';
import { compactHudSteps, isZeroDeltaCommandNeutral, isZeroDeltaNeutralField, zeroDeltaBlockedMessageKey } from '../app/commandZeroNeutral';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { InspectorCallout, SliderWithReadout } from '@/components/ui/inspector';
import { Switch } from '@/components/ui/switch';
import { Icon } from './atoms';
import { AuditDisclosure } from './AuditDisclosure';
import { cadContractAttrs } from './cadContract';
import { FillPatternHints } from './FillPatternHints';
import { FeatureFailureNotice } from './FeatureFailureNotice';
import type { ResolvedDiagnosticEntity, ResolvedFeatureDiagnostic, SafeLimitRepair } from '../app/featureDiagnostic';
import { HolePresets } from './HolePresets';
import { BoxPresets } from './BoxPresets';
import type { BoxDimensions } from '../app/boxPresets';
import { cutPatternSourceLabel, featurePatternSourceFieldKey, isCutPattern, selectedCutPatternSource } from '../app/cutPatternSource';
import { LinearSpanSpacing } from './LinearSpanSpacing';
import { sweepPathFeedback } from '../app/sweepPathFeedback';
import { loftTwoGuideFeedback } from '../app/loftTwoGuideFeedback';
import { loftGuideFeedback } from '../app/loftGuideFeedback';
import { ContactStopHudRow } from './ContactStopControl';
import { awaitingSelectionGuidance, shouldShowSelectionGuidanceOverError } from '../app/useFeatureDiagnostic';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateHudExtraGuidanceHint } from '../i18n/surfaceMassI18n';
import { translateFieldChoiceLabel, translateHudFieldLabel, translateHudStepText, translateNodeChoiceLabel, translateNodeFieldLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioI18nKey } from '../i18n/studioI18n';

import {
  HUD_FIELD_LABEL_I18N,
  HUD_CHOICE_LABEL_I18N,
  HUD_STEP_LABEL_I18N,
  HUD_STEP_TEXT_I18N,
  HUD_GUIDANCE_BADGE_I18N,
  HUD_GUIDANCE_HINT_I18N,
} from './hudLabelMaps';

/**
 * Selects the localized clamped-preview banner message key so lower-bound violations (e.g. `Module = 0`),
 * upper-bound violations, and non-bound mismatch fallbacks (e.g. bearing `On step = 2` seat mismatch)
 * never misreport a lower bound or mismatch as "exceeds maximum valid value" (#1532).
 */
export function resolveClampedPreviewBannerKey(options: {
  readonly commandId?: string;
  readonly key?: string;
  readonly heldValue: unknown;
  readonly requestedValue: unknown;
  readonly errorCode?: string;
  readonly errorDetail?: string;
  readonly fieldKind?: string;
}): 'hud.clampedPreviewHoldingValue' | 'hud.clampedPreviewHoldingMinValue' | 'hud.clampedPreviewHoldingLastValid' {
  const { commandId, key, heldValue, requestedValue, errorCode, errorDetail, fieldKind } = options;
  const code = (errorCode ?? '').toUpperCase();
  const detail = errorDetail ?? '';
  if (
    fieldKind === 'choice'
    || code === 'SEAT_FIT'
    || (commandId === 'bearing' && key === 'step')
    || /seat.*(?:does not match|mismatch)|diameter mismatch/i.test(detail)
  ) {
    return 'hud.clampedPreviewHoldingLastValid';
  }
  const heldNum = Number(heldValue);
  const reqNum = Number(requestedValue);
  if (Number.isFinite(heldNum) && Number.isFinite(reqNum) && heldNum !== reqNum) {
    return reqNum < heldNum ? 'hud.clampedPreviewHoldingMinValue' : 'hud.clampedPreviewHoldingValue';
  }
  return 'hud.clampedPreviewHoldingLastValid';
}

const FIELD = 'h-7! w-full px-2! text-[12px]! font-medium bg-[var(--studio-field)] border-[var(--studio-border)] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35';
const EMPTY_SELECT_VALUE = '__empty__';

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
  ): void;
  onPatchValues?(patch: Values, owner?: Active): void;
  onSliderDrag?(key: string, value: number, step: number, done: boolean, owner?: Active): void;
  onApply(owner: Active): void; onCancel(): void;
  onExpressionDraft?(key: string, draft: HudExpressionDraft | null, owner: Active): void;
  onFilletType?(type: FilletType): void; onRadiusMode?(mode: RadiusMode): void;
  onRemoveFilletEdge?(owner: Active, edge: Active['ctx']['selection']['edges'][number]): void;
  onRemovePathFlangeEdge?(owner: Active, edge: Active['ctx']['selection']['edges'][number]): void;
  onRepickStepEdge?(owner: Active): void;
  onSelectAllBodyEdges?(owner: Active): void;
  onToggleTangentPropagation?(owner: Active, enabled: boolean): void;
  onLocateFilletEdge?(owner: Active, edge: Active['ctx']['selection']['edges'][number] | null): void;
  onFramePreview?(owner: Active): void;
  onFile?(key: string, file: File): void;
  onBoxPreset(owner: Active, patch: BoxDimensions): boolean;
  onHoleOptions(owner: Active, patch: Values): boolean;
  onLoadFastenerSizes?(owner: Active): void;
  placeOnFaceActions?: PlaceOnFaceHudActions;
  errorDiagnostic?: ResolvedFeatureDiagnostic | null;
  onApplySafeRepair?(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic): void;
  onApplyOverflowRepair?(repair: { readonly fieldKey: string; readonly value: string }, resolved: ResolvedFeatureDiagnostic): void;
  onAskAiRepair?(resolved: ResolvedFeatureDiagnostic): void;
  onFocusDiagnosticEntity?(entity: ResolvedDiagnosticEntity, resolved: ResolvedFeatureDiagnostic): void;
  onSwapCombineBodies?(owner: Active): void;
  onRemoveShellOpenFace?(owner: Active, faceIndex: number): void;
  onSwitchTransformMode?(mode: 'move' | 'rotate' | 'scale'): void;
  onEditGuideSketch?(sketchIndex: number): void;
  onEditGuideSkeleton?(skeletonIndex: number): void;
  onCreateGuideSketch?(): void;
  onCreate3DGuideSketch?(): void;
  contactStop?: ContactStopController;
  onHelp?(): void;
}

const TRANSFORM_HUD_MODES: readonly {
  readonly id: 'move' | 'rotate' | 'scale';
  readonly icon: string;
  readonly labelKey: 'cmd.move' | 'cmd.rotate' | 'cmd.scale';
}[] = [
  { id: 'move', icon: 'cad-move', labelKey: 'cmd.move' },
  { id: 'rotate', icon: 'cad-rotate', labelKey: 'cmd.rotate' },
  { id: 'scale', icon: 'cad-scale', labelKey: 'cmd.scale' },
];

const FINE_WALL_OR_EDGE_KEYS = new Set([
  'r',
  'radius',
  'endRadius',
  'r1',
  'r2',
  't',
  'thickness',
  'wallThickness',
  'ribThickness',
  'clearance',
  'inset',
  'wallInset',
  'tol',
  'tolerance',
]);

const FINE_WALL_OR_EDGE_COMMANDS = new Set([
  'fillet',
  'face-fillet',
  'chamfer',
  'shell',
  'rib',
  'web',
  'thicken',
  'offset-surface',
]);

export function resolveHudNumericStep(opts: {
  readonly cmdId: string;
  readonly field: Field;
  readonly cur: number;
  readonly numberRule: ReturnType<typeof commandNumberRule>;
  readonly shiftKey?: boolean;
}): number {
  const { cmdId, field, cur, numberRule, shiftKey = false } = opts;
  if (field.kind === 'count') return 1;
  const micro = shiftKey ? 0.2 : 1;
  if (field.kind === 'ratio') {
    const isKFactor =
      (field.key === 'k' || field.key === 'kFactor')
      && cmdId !== 'scale'
      && (cmdId.startsWith('sheet-') || (typeof numberRule === 'object' && 'rangeMin' in numberRule && numberRule.unit === 'unitless'));
    if (isKFactor) return shiftKey ? 0.005 : 0.01;
    return Math.max(0.01, Math.round(0.05 * micro * 1000) / 1000);
  }
  const absCur = Number.isFinite(cur) ? Math.abs(cur) : 0;
  if (field.kind === 'deg') {
    const isDraftField =
      numberRule === 'draft-angle' ||
      cmdId === 'draft' ||
      field.key === 'draft' ||
      field.key === 'draftAngle' ||
      field.key === 'taper';
    if (isDraftField) {
      return shiftKey ? 0.1 : absCur < 10 ? 0.5 : 1;
    }
    if (numberRule === 'chamfer-angle') {
      return shiftKey ? 0.5 : 1;
    }
    return shiftKey ? 0.5 : absCur < 30 ? 1 : 2;
  }
  const isFineWallOrEdge =
    FINE_WALL_OR_EDGE_KEYS.has(field.key) ||
    (FINE_WALL_OR_EDGE_COMMANDS.has(cmdId) && field.key !== 'h' && field.key !== 'height');
  if (isFineWallOrEdge) {
    const base = absCur < 3 ? 0.1 : absCur < 12 ? 0.25 : 0.5;
    return shiftKey ? Math.max(0.05, Math.round(base * 0.5 * 1000) / 1000) : base;
  }
  const base = absCur < 2 ? 0.1 : absCur < 10 ? 0.25 : 0.5;
  return shiftKey ? 0.1 : base;
}

/**
 * Ensures the HTML range slider step divides `(curNum - sMin)` cleanly so initial values
 * (e.g., Fillet `3 mm` with `min = 0.1`) never snap to a mismatched step like `3.1 mm` (#1753).
 */
export function alignHudSliderStep(sMin: number, sMax: number, sStep: number, curNum: number): number {
  if (!(sStep > 0) || !Number.isFinite(sMin) || !Number.isFinite(sMax) || !Number.isFinite(curNum)) {
    return sStep;
  }
  const isAligned = (step: number) => {
    const q = (curNum - sMin) / step;
    return Math.abs(q - Math.round(q)) <= 1e-6;
  };
  if (isAligned(sStep)) return sStep;
  for (const candidate of [0.1, 0.05, 0.01]) {
    if (candidate < sStep && isAligned(candidate)) return candidate;
  }
  return sStep;
}

/**
 * Resolves the HUD header status pill (`statusClass`, `statusContract`, `statusLabelKey`)
 * so client/domain validation refusals (e.g. Hole `d <= 0`, Boss `outerDiameter > faceSpan`)
 * immediately show `'refused'` / `'invalid'` instead of staying stuck on `'evaluating…'` (#1912, #1890).
 */
export function resolveHudStatusBadgeState(input: {
  readonly hasVisibleExprError: boolean;
  readonly revolveAngleInvalid: boolean;
  readonly draftAngleInvalid: boolean;
  readonly domainRefused: boolean;
  readonly hasExprDraft: boolean;
  readonly hasSelectionGuidance: boolean;
  readonly awaitingPlacement?: boolean;
  readonly preview: Active['preview'];
}): {
  readonly statusClass: 'error' | 'busy' | 'input' | 'ok';
  readonly statusContract: 'invalid' | 'stale' | 'empty' | 'ready' | 'busy';
  readonly labelKind: 'invalid' | 'refused' | 'formula' | 'guidance' | 'evaluating' | 'preview' | 'input';
} {
  if (input.hasVisibleExprError || input.revolveAngleInvalid || input.draftAngleInvalid) {
    return { statusClass: 'error', statusContract: 'invalid', labelKind: 'invalid' };
  }
  if (input.domainRefused) {
    return { statusClass: 'error', statusContract: 'invalid', labelKind: 'refused' };
  }
  if (input.hasExprDraft) {
    return { statusClass: 'busy', statusContract: 'stale', labelKind: 'formula' };
  }
  if (input.hasSelectionGuidance) {
    return { statusClass: 'input', statusContract: 'empty', labelKind: 'guidance' };
  }
  if (input.awaitingPlacement) {
    return { statusClass: 'input', statusContract: 'empty', labelKind: 'input' };
  }
  if (input.preview === 'busy') {
    return { statusClass: 'busy', statusContract: 'busy', labelKind: 'evaluating' };
  }
  if (input.preview === 'ok') {
    return { statusClass: 'ok', statusContract: 'ready', labelKind: 'preview' };
  }
  if (input.preview === 'input') {
    return { statusClass: 'input', statusContract: 'empty', labelKind: 'input' };
  }
  return { statusClass: 'error', statusContract: 'invalid', labelKind: 'refused' };
}

/** Returns the number of simultaneously selected closed regions (> 1) for active Extrude / Revolve HUD readout (#1191). */
export function resolveHudMultiRegionCount(active: Pick<Active, 'cmd' | 'ctx' | 'values'>): number {
  if (active.cmd.id !== 'extrude' && active.cmd.id !== 'revolve') return 0;
  const regionVal = active.values.region;
  if (typeof regionVal === 'string' && regionVal.trim() !== '') {
    if (!regionVal.includes(',')) return 0;
    const parts = regionVal
      .split(',')
      .map(s => s.trim())
      .filter(s => s !== '' && Number.isSafeInteger(Number(s)) && Number(s) >= 0);
    const uniqueCount = new Set(parts.map(Number)).size;
    return uniqueCount > 1 ? uniqueCount : 0;
  }
  const indices = active.ctx.selection.profileRegions?.indices ?? [];
  const uniqueCount = new Set(indices.filter(i => Number.isSafeInteger(i) && i >= 0)).size;
  return uniqueCount > 1 ? uniqueCount : 0;
}

/** The floating command HUD: few fields, keyboard-first, with the kernel’s answer inline. (G12f: its fields, choices and
 * actions studio-ui's Input, Select and Button, at the HUD's 26 px in the studio's mono type.) */
export const Hud = memo(function Hud({ filletEndpoints, extraParameters, store, onChange, onPatchValues, onSliderDrag, onExpressionDraft, onApply, onCancel, onFile, onFilletType, onRadiusMode, onRemoveFilletEdge, onRemovePathFlangeEdge, onRepickStepEdge, onSelectAllBodyEdges, onToggleTangentPropagation, onLocateFilletEdge, onHoleOptions, onLoadFastenerSizes, onBoxPreset, placeOnFaceActions, onFramePreview, errorDiagnostic, onApplySafeRepair, onApplyOverflowRepair, onAskAiRepair, onFocusDiagnosticEntity, onSwapCombineBodies, onRemoveShellOpenFace, onSwitchTransformMode, onEditGuideSketch, onEditGuideSkeleton, onCreateGuideSketch, onCreate3DGuideSketch, contactStop, onHelp }: Props) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const active = useStoreValue(store);
  // (Steady through a viewport handle drag: each move's brief 'busy' keeps showing the last answer, see holdHudPreview.)
  const hold = useStoreValue(heldPreviewOf(store));
  const first = useRef<HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null>(null);
  const [numDraft, setNumDraft] = useState<{ readonly cmd: Active['cmd']; readonly key: string; readonly raw: string; readonly num: number } | null>(null);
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
  const zeroNeutral = isZeroDeltaCommandNeutral(active);
  const draftAngleInvalid =
    (commandNumberRule(active.cmd.id, 'deg') === 'draft-angle' &&
      !isZeroDeltaNeutralField(active.cmd.id, 'deg', active.values, active.ctx, active.fillet) &&
      featureNumberInvalid(active.values.deg, 'draft-angle')) ||
    (active.values.sides === 'two' &&
      commandNumberRule(active.cmd.id, 'deg2') === 'draft-angle' &&
      !isZeroDeltaNeutralField(active.cmd.id, 'deg2', active.values, active.ctx, active.fillet) &&
      featureNumberInvalid(active.values.deg2, 'draft-angle'));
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
  const edgeScope = (preview === 'ok' || preview === 'busy')
    ? (view.filletScope ?? view.chamferScope ?? shownAnswer.filletScope ?? shownAnswer.chamferScope)
    : undefined;
  const shownExtrudeResult = (preview === 'ok' || preview === 'busy')
    ? (view.extrudeResult ?? shownAnswer.extrudeResult)
    : undefined;
  const flangeFlatWarning = active.cmd.id === 'sheet-flange' && preview === 'ok'
    && view.flangeFlatWarning?.ctx === active.ctx
    && (view.flangeFlatWarning.values === active.values || view.flangeFlatWarning.values === shownAnswer.values)
    ? view.flangeFlatWarning : null;
  const shapedSourceScope = active.cmd.id === 'fillet' && active.fillet?.type === 'edge'
    && preview === 'ok' && !edgeScope && (active.values.shape === 'conic' || active.values.shape === 'g2');
  const replacingAxis = active.cmd.id === REVOLVE_AXIS_EDIT;
  const pickingRevolveAxis = awaitingStudioRevolveAxis(active.cmd.id, active.values);
  const pickingMirrorPlane = awaitingMirrorPlane(active.cmd.id, active.values);
  const alignTargetBody = active.cmd.id === 'align' ? active.ctx.bodies[Number(active.values.targetBody)] : undefined;
  const alignTargetFace = active.cmd.id === 'align' ? active.values.tname : undefined;
  const alignTargetName = typeof alignTargetFace === 'string' && alignTargetFace
    ? alignTargetBody
      ? `${bodyName(active.ctx.doc, alignTargetBody)} · ${humanizeFaceName(alignTargetFace, active.ctx.doc)}`
      : humanizeFaceName(alignTargetFace, active.ctx.doc)
    : null;
  const cutSourceIdx = isCutPattern(active.cmd.id)
    ? (active.ctx.rectangularCutSource?.node ?? selectedCutPatternSource(active.ctx))
    : null;
  const cutSource = cutSourceIdx !== null ? cutPatternSourceLabel(active.ctx.doc.nodes, cutSourceIdx) : null;
  const cutSourceFieldKey = cutSource
    ? featurePatternSourceFieldKey(active.ctx.doc.nodes, cutSourceIdx, 'hud')
    : 'hud.cutSource';
  const directInverse = (active.cmd.id === 'offset-face' || active.cmd.id === 'transform-face' || active.cmd.id === 'fillet')
    ? resolveStudioDirectEditInverse(active.cmd.id, active.ctx, active.values, { allowZeroProbe: true })
    : null;
  const multiRegionCount = resolveHudMultiRegionCount(active);
  const trimSurfaceBodyTool = active.cmd.id === 'trim-surface' && active.ctx.selection.bodies.length >= 2;
  const fields = shownFields(active.cmd.fields?.(extrudeJoinContext(active), active.values) ?? [], active.values).filter(f =>
    !(active.fillet?.type === 'edge' && active.fillet.radiusMode === 'constant' && (f.key === 'endRadius' || f.key.startsWith('station')))
    && !((active.cmd.id === 'fillet' || active.cmd.id === 'chamfer') && f.key === 'tangentPropagation')
    && !(trimSurfaceBodyTool && (f.key === 'axis' || f.key === 'offset' || f.key === 'nx' || f.key === 'ny' || f.key === 'nz')));
  const revolveAngleInvalid = active.cmd.id === 'revolve' && fields.some(f => {
    if (f.key !== 'deg' && f.key !== 'deg2') return false;
    const rule = commandNumberRule('revolve', f.key, active.values.op, f);
    return Boolean(rule && !isZeroDeltaNeutralField('revolve', f.key, active.values, active.ctx, active.fillet) && featureNumberInvalid(active.values[f.key], rule));
  });
  const hasInvalidPatternCount = fields.some(f => {
    if (f.kind !== 'count') return false;
    const isRangeCount =
      ((active.cmd.id === 'circular-pattern' || active.cmd.id === 'circular-feature-pattern' || active.cmd.id === 'linear-pattern' || active.cmd.id === 'linear-feature-pattern' || active.cmd.id === 'curve-body-pattern') && (f.key === 'count' || f.key === 'count2'))
      || (active.cmd.id === 'hole' && f.key === 'pn');
    if (!isRangeCount) return false;
    const num = Number(active.values[f.key]);
    const minVal = f.min ?? (f.key === 'count2' ? 1 : 2);
    const maxVal = Math.min(f.max ?? 64, 64);
    return !Number.isInteger(num) || num < minVal || num > maxVal;
  });
  const domainGuards = evaluateHudDomainGuards(active, locale);
  const cellGridHudCheck = active.cmd.id === 'cell-grid'
    ? validateCellGridWallWidth(active.values.cellSize, active.values.wallWidth ?? active.values.ribWidth ?? active.values.web)
    : ({ valid: true } as const);
  const cellGridHudError = !cellGridHudCheck.valid
    ? t('cellGrid.validation.wallExceedsCell', { wall: cellGridHudCheck.wallWidth, cell: cellGridHudCheck.cellSize })
    : null;
  const networkTwistNum = active.cmd.id === 'network-surface' || (active.cmd.id === 'edit' && fields.some(f => f.key === 'twist'))
    ? Number(active.values.twist)
    : NaN;
  const networkTwistError = Number.isFinite(networkTwistNum) && Math.abs(networkTwistNum) > 45
    ? t('networkSurface.twistRangeError')
    : null;
  const cmdCurrentlyAvailable = active.cmd.available(active.ctx).ok;
  const selectionGuidance = awaitingSelectionGuidance(active.cmd.id, active.ctx.selection, active.ctx.direct?.length, cmdCurrentlyAvailable, active.values);
  const shellMissingSelection = active.cmd.id === 'shell' && Boolean(selectionGuidance);
  const applyFieldsBlocked = interiorInvalid || !!sectionProblem || draftAngleInvalid || revolveAngleInvalid || hasExprDraft || hasInvalidPatternCount || domainGuards.domainBlocked || shellMissingSelection || Boolean(cellGridHudError) || Boolean(networkTwistError);
  const independent = !!active.independentExtrude || selectedExtrudeJoin(active);
  const applyBlocked = active.preview !== 'ok' || applyFieldsBlocked || (independent && !currentIndependentExtrudePreview(active));
  // (What the button shows; its click still checks applyBlocked. While a busy is held, the independent Extrude preview is
  // the held answer's: it matches that answer's values, not the ones the drag just published.)
  const applyShownBlocked = preview !== 'ok' || applyFieldsBlocked || (independent && !currentIndependentExtrudePreview(shownAnswer));
  const clampedPreview = preview === 'error' && !applyFieldsBlocked && !independent ? view.clampedPreview : undefined;
  const clampedDisplayValue = (() => {
    if (!clampedPreview || clampedPreview.value === undefined || clampedPreview.value === '') return null;
    const matchedField = clampedPreview.key ? fields.find(f => f.key === clampedPreview.key) : undefined;
    if (matchedField?.kind === 'choice') {
      const opt = matchedField.options?.find(o => o.value === String(clampedPreview.value));
      return opt ? translateNodeChoiceLabel(locale, opt.label) : null;
    }
    const unitSuffix = matchedField?.kind === 'mm' ? ' mm' : matchedField?.kind === 'deg' ? '°' : '';
    const rawNum = Number(clampedPreview.value);
    if (!Number.isFinite(rawNum)) return null;
    const formatted = String(Math.round(rawNum * 1000) / 1000);
    return `${formatted}${unitSuffix}`;
  })();
  const captureFirst = (element: HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null) => { first.current = element; };
  const changeValue = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const input = event.currentTarget, key = input.dataset.key;
    if (!key) return;
    markHudInteraction();
    if (input.dataset.kind === 'text' || input.dataset.kind === 'choice') {
      onChange(key, input.value, active);
      return;
    }
    const raw = input.value;
    if (raw === '') {
      // Preserve in-flight sign/decimal browser buffer (`"-"` / `"."` reports `badInput: true` with `value === ""`)
      if (input instanceof HTMLInputElement && input.validity?.badInput) return;
      setNumDraft(null);
      onChange(key, '', active);
      return;
    }
    if (shouldPromoteNumericInputToExpression(raw)) {
      setNumDraft(null);
      updateExprDraft(key, { text: raw });
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      setNumDraft({ cmd: active.cmd, key, raw, num: parsed });
      if (
        (active.cmd.id === 'frame' || active.cmd.id === 'frame-member')
        && active.values.section === 'rect-tube'
        && (key === 'w' || key === 'h')
      ) {
        const nextW = key === 'w' ? parsed : Number(active.values.w);
        const nextH = key === 'h' ? parsed : Number(active.values.h);
        const curRo = Number(active.values.ro);
        const nextRo = clampRectTubeOuterRadiusForSize(nextW, nextH, curRo);
        if (nextRo !== null && onPatchValues) {
          onPatchValues({ [key]: parsed, ro: nextRo }, active);
          return;
        }
      }
      onChange(key, parsed, active);
    } else {
      setNumDraft({
        cmd: active.cmd,
        key,
        raw,
        num: typeof active.values[key] === 'number' ? active.values[key] : Number.NaN,
      });
    }
  };
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget, key = input.dataset.key, file = input.files?.[0];
    input.value = '';
    if (file && key) onFile?.(key, file);
  };
  const renderField = (input: Field, index: number) => {
    const fieldBase = { ...input, label: commandFieldLabel(active.cmd.id, active.fillet, input.key, input.label, locale) };
    const isBoundedPatternCount =
      fieldBase.kind === 'count'
      && (active.cmd.id === 'linear-pattern'
        || active.cmd.id === 'linear-feature-pattern'
        || active.cmd.id === 'curve-body-pattern')
      && (fieldBase.key === 'count' || fieldBase.key === 'count2');
    const field = active.cmd.id === 'prism' && fieldBase.key === 'n' && fieldBase.kind === 'count'
      ? { ...fieldBase, max: 64 }
      : isBoundedPatternCount
        ? { ...fieldBase, min: fieldBase.min ?? (fieldBase.key === 'count2' ? 1 : 2), max: Math.min(fieldBase.max ?? 64, 64) }
        : fieldBase;
    const value = active.values[field.key], ref = index === 0 ? captureFirst : undefined;
    const showCountRange = field.kind === 'count' && (
      ((active.cmd.id === 'circular-pattern' || active.cmd.id === 'circular-feature-pattern') && field.key === 'count')
      || isBoundedPatternCount
      || (active.cmd.id === 'hole' && field.key === 'pn')
    );
    const invalidCount = showCountRange && (!Number.isInteger(Number(value)) || Number(value) < (field.min ?? -Infinity) || Number(value) > (field.max ?? Infinity));
    const numberRule = commandNumberRule(active.cmd.id, field.key, active.values.op, field);
    const fieldZeroNeutral = isZeroDeltaNeutralField(active.cmd.id, field.key, active.values, active.ctx, active.fillet);
    const domainFieldMeta = resolveHudFieldDomainMeta(active.cmd.id, field.key, locale, domainGuards.ribMaxAllowedMm);
    const specUnit = getCommandFieldUnit(active.cmd.id, field.key);
    const specBounds = getCommandFieldBounds(active.cmd.id, field.key);
    const isEmbossDirectionComponent =
      (active.cmd.id === 'surface-emboss' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-surface-emboss'))
      && (field.key === 'dx' || field.key === 'dy' || field.key === 'dz');
    const resolvedUnit = isEmbossDirectionComponent
      ? undefined
      : (specUnit ?? (
          field.kind === 'mm' || field.kind === 'deg' || field.kind === 'count' || field.kind === 'ratio'
            ? field.kind
            : undefined
        ));
    const bounds = {
      ...featureNumberBounds(numberRule),
      ...(specBounds?.min !== undefined ? { min: specBounds.min } : {}),
      ...(specBounds?.max !== undefined ? { max: specBounds.max } : {}),
    };
    const radiusField = active.cmd.id === 'fillet' && field.key === 'radius';
    const invalidNumber = Boolean(numberRule && !fieldZeroNeutral && featureNumberInvalid(value, numberRule));
    const range = showCountRange
      ? t('hud.validation.wholeNumberRange', { min: field.min ?? '', max: field.max ?? '' })
      : invalidNumber && numberRule ? featureNumberRange(numberRule) : null;
    const rangeId = range ? `hud-number-range-${field.key}` : undefined;
    const collapseError = field.key === 'd' ? collapseFeedback : field.key === 'neutral' ? neutralFeedback : field.key === 'draft' ? extrudeFeedback : undefined;
    const proactiveMax = resolveProactiveFieldMax(active, field.key, active.ctx.bodies);
    const collapseId = field.key === 'neutral' ? 'hud-draft-neutral' : 'hud-offset-collapse';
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
    const isDimensionlessRatioField =
      numberRule === 'open-unit'
      || (typeof numberRule === 'object' && 'rangeMin' in numberRule && numberRule.unit === 'unitless')
      || ((field.key === 'k' || field.key === 'kFactor') && active.cmd.id !== 'scale' && (active.cmd.id.startsWith('sheet-') || Boolean(specBounds?.openUnit)));
    const exprUnit = resolvedUnit === 'mm' ? ' mm' : resolvedUnit === 'deg' ? '°' : resolvedUnit === 'ratio' && !isDimensionlessRatioField ? ' ×' : '';
    const exprHint = fieldExpr && fieldExpr.ok && fieldExpr.value !== null
      ? fieldExpr.assignment
        ? `${fieldExpr.assignment.name} = ${field.kind === 'count' ? Math.round(fieldExpr.value) : fieldExpr.value}${exprUnit} · press Enter`
        : `= ${field.kind === 'count' ? Math.round(fieldExpr.value) : fieldExpr.value}${exprUnit} · press Enter`
      : null;
    const exprHintId = exprHint ? `hud-expr-hint-${field.key}` : undefined;
    const isSurfaceExtrudeSymDistance =
      active.cmd.id === 'surface-extrude'
      && field.key === 'distance'
      && (String(active.values.extent ?? '') === 'symmetric' || String(active.values.extent ?? '') === 'sym');
    const localizedFieldLabel = isSurfaceExtrudeSymDistance
      ? t('surface.extrude.totalDistance')
      : HUD_FIELD_LABEL_I18N[field.label]
        ? t(HUD_FIELD_LABEL_I18N[field.label])
        : translateHudFieldLabel(locale, field.label);
    let control: ReactNode;
    const isBinarySwitchChoice =
      field.kind === 'choice'
      && !loftGuide
      && field.options.length === 2
      && (
        (field.options[0]?.value === 'no' && field.options[1]?.value === 'yes')
        || (field.options[0]?.value === 'false' && field.options[1]?.value === 'true')
      );
    if (active.cmd.id === 'split' && field.key === 'toolSketch') {
      const sketchOptions = listSplitSketchOptions(active.ctx.doc, locale);
      const currentVal = value === undefined || value === null || value === '' ? '' : String(value);
      const matched = sketchOptions.find(o => o.value === currentVal);
      control = (
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Select
            value={matched ? matched.value : EMPTY_SELECT_VALUE}
            disabled={sketchOptions.length === 0}
            onValueChange={next => {
              if (next === EMPTY_SELECT_VALUE) return;
              const idx = Number(next);
              if (Number.isInteger(idx)) onChange(field.key, idx, active);
            }}
          >
            <SelectTrigger
              className={FIELD}
              ref={ref}
              aria-label={localizedFieldLabel}
              data-key={field.key}
              data-kind="choice"
              data-split-sketch-picker="true"
            >
              <SelectValue>
                {matched
                  ? matched.label
                  : sketchOptions.length === 0
                    ? t('split.picker.noSketches')
                    : t('split.picker.selectSketch')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent collisionPadding={{ top: 12, bottom: 72, left: 8, right: 8 }}>
              {sketchOptions.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1.5">
            {matched && onEditGuideSketch && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="h-7 flex-1 text-[12px]"
                data-edit-split-sketch="true"
                onClick={() => onEditGuideSketch(matched.index)}
              >
                {t('split.picker.editSketch')}
              </Button>
            )}
            {onCreateGuideSketch && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-7 flex-1 text-[12px]"
                data-new-split-sketch="true"
                onClick={onCreateGuideSketch}
              >
                {t('split.picker.newSketch')}
              </Button>
            )}
          </div>
          <span className="text-[11px] leading-tight text-muted-foreground">
            {t('split.picker.sketchClickHint')}
          </span>
          {matched && isSplitSketchInfinitelyExtended(active.ctx.doc, matched.index, oneBody(active.ctx)?.mesh?.bounds) && (
            <span className="text-[11px] font-medium leading-tight text-[var(--studio-accent-text)]" data-split-infinite-extension-hint="true">
              {t('split.sketch.infiniteExtensionHint')}
            </span>
          )}
        </div>
      );
    } else if (active.cmd.id === 'split' && field.key === 'toolSurface') {
      const surfaceOptions = listSplitSurfaceOptions(active.ctx, locale);
      const currentVal = typeof value === 'string' ? value.trim() : '';
      const matched = surfaceOptions.find(o => o.value === currentVal);
      control = (
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Select
            value={matched ? matched.value : EMPTY_SELECT_VALUE}
            disabled={surfaceOptions.length === 0}
            onValueChange={next => {
              if (next === EMPTY_SELECT_VALUE) return;
              onChange(field.key, next, active);
            }}
          >
            <SelectTrigger
              className={FIELD}
              ref={ref}
              aria-label={localizedFieldLabel}
              data-key={field.key}
              data-kind="choice"
              data-split-surface-picker="true"
            >
              <SelectValue>
                {matched
                  ? matched.label
                  : surfaceOptions.length === 0
                    ? t('split.picker.noSurfaces')
                    : t('split.picker.selectSurface')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent collisionPadding={{ top: 12, bottom: 72, left: 8, right: 8 }}>
              {surfaceOptions.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[11px] leading-tight text-muted-foreground">
            {t('split.picker.surfaceClickHint')}
          </span>
        </div>
      );
    } else if (isBinarySwitchChoice && field.kind === 'choice') {
      const onVal = field.options[1]!.value;
      const offVal = field.options[0]!.value;
      const checked = String(value) === onVal;
      const isCombineKeepTool = isCombineHudCommandId(active.cmd.id) && field.key === 'keepTool';
      control = (
        <span className="inline-flex w-full items-center justify-end gap-2">
          {isCombineKeepTool ? (
            <Checkbox
              aria-label={localizedFieldLabel}
              data-key={field.key}
              data-kind="choice"
              data-combine-keep-tool="true"
              checked={checked}
              onCheckedChange={next => onChange(field.key, next ? onVal : offVal, active)}
            />
          ) : (
            <Switch
              aria-label={localizedFieldLabel}
              data-key={field.key}
              data-kind="choice"
              checked={checked}
              onCheckedChange={next => onChange(field.key, next ? onVal : offVal, active)}
            />
          )}
        </span>
      );
    } else if (field.kind === 'choice') {
      const encodedValue = String(value) === '' ? EMPTY_SELECT_VALUE : String(value);
      const formatOptionLabel = (option: (typeof field.options)[number]) =>
        alignTargetName && field.key === 'target' && option.value === 'face'
          ? alignTargetName
          : HUD_CHOICE_LABEL_I18N[option.label]
            ? t(HUD_CHOICE_LABEL_I18N[option.label])
            : translateFieldChoiceLabel(locale, field.key, option.label);
      const matchedChoice = field.options.find(o => o.value === String(value));
      const curveGuideSketchIdx =
        active.cmd.id === 'curve-body-pattern' && field.key === 'guide' && typeof value === 'string' && value.startsWith('sketch:')
          ? Number(value.slice('sketch:'.length))
          : null;
      const curveGuideSkeletonIdx =
        active.cmd.id === 'curve-body-pattern' && field.key === 'guide' && typeof value === 'string' && value.startsWith('skeleton:')
          ? Number(value.slice('skeleton:'.length))
          : null;
      const visibleOptions = active.cmd.id === 'transform-face' && field.key === 'mode'
        ? field.options.filter(option => {
            if (option.value !== 'resize-cylinder') return true;
            return active.ctx.selection.faces.some(pick => {
              const f = active.ctx.bodies[pick.body]?.mesh.faces[pick.face];
              return Boolean(f && f.kind === 'curved' && typeof f.radius === 'number' && f.radius > 0);
            });
          })
        : field.options;
      const isEmptyChoices = visibleOptions.length === 0;
      const selectEl = (
        <Select
          value={isEmptyChoices ? EMPTY_SELECT_VALUE : encodedValue}
          disabled={isEmptyChoices}
          onValueChange={next => onChange(field.key, next === EMPTY_SELECT_VALUE ? '' : next, active)}
        >
          <SelectTrigger
            className={FIELD}
            ref={ref}
            aria-label={localizedFieldLabel}
            data-key={field.key}
            data-kind="choice"
            title={loftGuide ? t('hud.loftGuideCopiesTip') : isEmptyChoices ? t('hud.fastenerSizesRequired') : undefined}
            aria-invalid={guideError || shapeError ? true : undefined}
            aria-describedby={guideError ? guideErrorId : shapeError ? shapeErrorId : suggestionId}
            onKeyDown={independentOperation ? event => {
              if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
            } : undefined}
          >
            <SelectValue>
              {isEmptyChoices
                ? t('hud.fastenerSizesRequired')
                : matchedChoice
                  ? formatOptionLabel(matchedChoice)
                  : String(value)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent collisionPadding={{ top: 12, bottom: 72, left: 8, right: 8 }}>
            {visibleOptions.map(option => {
              const optionValue = option.value === '' ? EMPTY_SELECT_VALUE : option.value;
              return (
                <SelectItem key={optionValue} value={optionValue}>
                  {formatOptionLabel(option)}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      );
      control = active.cmd.id === 'thicken' && field.key === 'side' ? (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <div className="min-w-0 flex-1">{selectEl}</div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-7 shrink-0 px-1.5 text-[11px]"
            data-thicken-flip-direction="true"
            title={t('hud.thicken.flipDirectionTip')}
            onClick={() => onChange('side', value === 'reverse' ? 'normal' : 'reverse', active)}
          >
            ⇄
          </Button>
        </div>
      ) : active.cmd.id === 'curve-body-pattern' && field.key === 'guide' ? (
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {selectEl}
          {curveGuideSketchIdx !== null && Number.isInteger(curveGuideSketchIdx) && onEditGuideSketch && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="h-7 w-full whitespace-nowrap text-[12px]"
              data-edit-guide-sketch="true"
              onClick={() => onEditGuideSketch(curveGuideSketchIdx)}
            >
              {t('curvePattern.editGuideSketch')}
            </Button>
          )}
          {curveGuideSkeletonIdx !== null && Number.isInteger(curveGuideSkeletonIdx) && onEditGuideSkeleton && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="h-7 w-full whitespace-nowrap text-[12px]"
              data-edit-guide-skeleton="true"
              onClick={() => onEditGuideSkeleton(curveGuideSkeletonIdx)}
            >
              {t('curvePattern.editGuide3DSketch')}
            </Button>
          )}
          {(onCreateGuideSketch || onCreate3DGuideSketch) && (
            <div className="grid grid-cols-2 gap-1.5">
              {onCreateGuideSketch && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 whitespace-nowrap px-1.5 text-[11px]"
                  data-new-guide-sketch="true"
                  onClick={onCreateGuideSketch}
                >
                  {t('curvePattern.new2DSketch')}
                </Button>
              )}
              {onCreate3DGuideSketch && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 whitespace-nowrap px-1.5 text-[11px]"
                  data-new-guide-3d-sketch="true"
                  onClick={onCreate3DGuideSketch}
                >
                  {t('curvePattern.new3DSketch')}
                </Button>
              )}
            </div>
          )}
          <span className="text-[11px] leading-tight text-muted-foreground">
            {t('curvePattern.guideClickHint')}
          </span>
        </div>
      ) : (active.cmd.id === 'draft' || active.cmd.id === 'draft-edit') && field.key === 'pull' && ['x', '-x', 'y', '-y', 'z', '-z'].includes(String(value ?? 'z')) ? (
        <div className="flex w-full items-center gap-1">
          <div className="min-w-0 flex-1">{selectEl}</div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-7 shrink-0 px-1.5 text-[12px] font-medium"
            data-draft-flip-pull="true"
            aria-label={t('hud.flipDraftPull')}
            title={t('hud.flipDraftPull')}
            onClick={() => {
              const cur = String(value ?? 'z');
              onChange('pull', cur.startsWith('-') ? cur.slice(1) : `-${cur}`, active);
            }}
          >
            ⇄
          </Button>
        </div>
      ) : selectEl;
    }
    else if (field.kind === 'text') control = <Input className={FIELD} ref={ref} type="text" aria-label={localizedFieldLabel} data-key={field.key} data-kind="text" maxLength={field.maxLength} value={String(value ?? '')} onChange={changeValue} />;
    else if (field.kind === 'file') {
      const fileInputId = `hud-file-${active.cmd.id}-${field.key}`;
      const chosenName = field.filename(value ?? '');
      control = (
        <span className="flex min-w-0 w-full items-center gap-1.5" data-hud-file-control={field.key}>
          <input
            id={fileInputId}
            className="sr-only"
            ref={ref as Ref<HTMLInputElement>}
            type="file"
            aria-label={localizedFieldLabel}
            data-key={field.key}
            accept={field.accept}
            disabled={!onFile}
            onChange={chooseFile}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-7 shrink-0 px-2 text-[12px]"
            disabled={!onFile}
            data-hud-file-trigger={field.key}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            onClick={() => {
              const el = document.getElementById(fileInputId) as HTMLInputElement | null;
              el?.click();
            }}
          >
            {t('hud.chooseFile')}
          </Button>
          <span
            className="muted small min-w-0 flex-1 truncate"
            title={chosenName ?? (active.upload === 'busy' ? t('hud.loadingFont') : t('hud.noFilePrepared'))}
            data-hud-file-status={field.key}
          >
            {chosenName ?? (active.upload === 'busy' ? t('hud.loadingFont') : t('hud.noFilePrepared'))}
          </span>
        </span>
      );
    }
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
      const effectiveMinBound =
        domainFieldMeta.minOverride !== undefined
          ? domainFieldMeta.minOverride
          : bounds.min === 0 && typeof field.min === 'number' && Number.isFinite(field.min) && field.min > 0
            ? field.min
            : (bounds.min ?? field.min);
      const baseMinB =
        numberRule === 'open-unit'
          ? 0.05
          : numberRule === 'nonzero'
            ? -Infinity
            : Number(effectiveMinBound ?? -Infinity);
      const baseMaxB =
        numberRule === 'open-unit'
          ? 0.95
          : Number(domainFieldMeta.maxOverride ?? bounds.max ?? field.max ?? Infinity);
      const resolvedMaxB = proactiveMax !== null ? Math.min(baseMaxB, proactiveMax) : baseMaxB;
      const resolvedMinB =
        numberRule === 'draft-angle' && proactiveMax !== null && Number.isFinite(proactiveMax)
          ? Math.max(baseMinB, -proactiveMax)
          : baseMinB;
      const applySteppedDelta = (dir: 1 | -1, shiftKey = false) => {
        const cur = Number(value);
        if (!Number.isFinite(cur)) return;
        const st = resolveHudNumericStep({
          cmdId: active.cmd.id,
          field,
          cur: dir < 0 && cur > 0 ? Math.max(0, cur - 1e-6) : cur,
          numberRule,
          shiftKey,
        });
        const rawNext =
          field.kind === 'count'
            ? Math.round(cur + dir * st)
            : Math.round((cur + dir * st) * 1000) / 1000;
        let clamped = Number.isFinite(resolvedMinB) ? Math.max(resolvedMinB, rawNext) : rawNext;
        if (Number.isFinite(resolvedMaxB)) clamped = Math.min(resolvedMaxB, clamped);
        const next =
          active.cmd.id === 'extrude' && active.values.op === 'cut' && field.key === 'h'
            ? avoidPlanarCutCylinderTangencyOnDrag({ cmd: active.cmd, ctx: active.ctx, prevDepth: cur, nextDepth: clamped }).depth
            : clamped;
        setNumDraft(null);
        onChange(field.key, next, active);
      };
      const onNumberKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (
          (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')
          && !event.metaKey
          && !event.ctrlKey
          && !event.altKey
          && !event.shiftKey
          && !event.nativeEvent.isComposing
          && event.keyCode !== 229
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!applyBlocked) {
            onApply(active);
          } else if (clampedPreview) {
            if (onPatchValues) {
              onPatchValues(clampedPreview.values, active);
            } else {
              for (const [k, v] of Object.entries(clampedPreview.values)) {
                if (typeof v === 'string' || typeof v === 'number') onChange(k, v, active);
              }
            }
            const patched = store.get();
            if (patched) onApply(patched);
          }
          return;
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          if (!event.metaKey && !event.ctrlKey && !event.altKey && Number.isFinite(Number(value))) {
            event.preventDefault();
            applySteppedDelta(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey);
            return;
          }
        }
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const rawCur = formatHudNumberValue(value);
        if (isFeatureExpressionTriggerKey(event.key, rawCur, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)) {
          event.preventDefault();
          const base = event.key === '=' || /^[A-Za-z_]$/.test(event.key) ? '' : rawCur;
          updateExprDraft(field.key, { text: base + event.key });
        }
      };
      const displayNumValue =
        numDraft &&
        numDraft.cmd === active.cmd &&
        numDraft.key === field.key &&
        ((typeof value === 'number' && Object.is(numDraft.num, value)) || Number.isNaN(numDraft.num))
          ? numDraft.raw
          : formatHudNumberValue(value);
      const nativeInputStep =
        field.kind === 'count'
          ? 1
          : resolveHudNumericStep({
              cmdId: active.cmd.id,
              field,
              cur: Number.isFinite(Number(value)) ? Number(value) : 1,
              numberRule,
            });
      const frameWallExceedsSection = (active.cmd.id === 'frame' || active.cmd.id === 'frame-member') && field.key === 't' && (() => {
        const curWall = Number(value);
        if (!Number.isFinite(curWall)) return false;
        if (active.values.section === 'round-tube') {
          const d = Number(active.values.d) || 40;
          return curWall >= d / 2;
        }
        const w = Number(active.values.w) || 40;
        const h = Number(active.values.h) || 40;
        return curWall >= Math.min(w, h) / 2;
      })();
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
        : <Input className={FIELD + ' pr-7!'} ref={element => { if (ref) ref(element); element?.setCustomValidity(interiorProblem ?? ((radiusField || numberRule === 'scale-factor' || numberRule === 'open-unit' || numberRule === 'draft-angle' || numberRule === 'chamfer-angle' || active.cmd.id === 'chamfer' && numberRule === 'positive') && invalidNumber && numberRule ? featureNumberRange(numberRule) + '.' : '')); }} type="text" inputMode="decimal" aria-label={localizedFieldLabel} aria-invalid={invalidCount || invalidNumber || frameWallExceedsSection || !!collapseError || !!interiorProblem || undefined} aria-describedby={[rangeId, interiorProblem ? interiorId : undefined, collapseError ? collapseId : undefined].filter(Boolean).join(' ') || undefined} data-key={field.key} data-kind={field.kind} value={displayNumValue} onChange={changeValue} onKeyDown={onNumberKeyDown} onBlur={() => { if (numDraft?.key === field.key) setNumDraft(null); }}
            onPaste={e => {
              const pasted = e.clipboardData.getData('text');
              if (!isExpressionText(pasted)) return;
              e.preventDefault();
              commitExpression(pasted);
            }} />}
        {resolvedUnit === 'mm' && <em>mm</em>}{resolvedUnit === 'deg' && <em>°</em>}{resolvedUnit === 'ratio' && !isDimensionlessRatioField && <em>×</em>}</span>
        {!editingExpr && Number.isFinite(Number(value)) && (
          <span className="inline-flex flex-col ml-0.5 shrink-0" data-hud-spinbox={field.key}>
            <button
              type="button"
              className="h-3.5 w-4 flex items-center justify-center rounded-t border border-border/60 bg-muted/40 text-[8px] leading-none text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t('a11y.hud.increment', { label: localizedFieldLabel })}
              title={t('a11y.hud.increment', { label: localizedFieldLabel })}
              onClick={e => applySteppedDelta(1, e.shiftKey)}
            >▲</button>
            <button
              type="button"
              className="h-3.5 w-4 flex items-center justify-center rounded-b border border-t-0 border-border/60 bg-muted/40 text-[8px] leading-none text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t('a11y.hud.decrement', { label: localizedFieldLabel })}
              title={t('a11y.hud.decrement', { label: localizedFieldLabel })}
              onClick={e => applySteppedDelta(-1, e.shiftKey)}
            >▼</button>
          </span>
        )}
        {!editingExpr && active.cmd.id === 'extrude' && field.key === 'h' && (!active.values.direction || active.values.direction === 'one-side') && active.values.depth !== 'to-face' && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="ml-1 h-7 shrink-0 px-1.5 text-[12px] font-medium"
            data-extrude-flip="true"
            aria-label={t('hud.flipExtrudeDirection')}
            title={t('hud.flipExtrudeDirection')}
            onClick={() => {
              if (active.values.op === 'join') {
                onChange('op', 'cut', active);
              } else if (active.values.op === 'cut') {
                onChange('op', 'join', active);
              } else {
                const cur = Number(value);
                onChange('h', Number.isFinite(cur) && Math.abs(cur) > 1e-6 ? -cur : -8, active);
              }
            }}
          >
            ⇄
          </Button>
        )}
        {!editingExpr && (active.cmd.id === 'linear-pattern' || active.cmd.id === 'linear-feature-pattern') && field.key === 'spacing' && (() => {
          const isReversed = active.values.reverseDir === 'yes' || (Number.isFinite(Number(value)) && Number(value) < 0);
          const axisTag = String(active.values.axis ?? 'x').toUpperCase();
          return (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className={
                'ml-1 h-7 shrink-0 px-1.5 text-[12px] font-medium '
                + (isReversed ? 'border-primary bg-primary/15 text-primary' : '')
              }
              data-linear-pattern-flip="true"
              data-linear-pattern-reversed={isReversed ? 'true' : 'false'}
              aria-pressed={isReversed}
              aria-label={t('hud.flipLinearPatternDirection')}
              title={`${t('hud.flipLinearPatternDirection')} (${isReversed ? `-${axisTag}` : `+${axisTag}`})`}
              onClick={() => {
                const cur = Number(value);
                const positiveSpacing = Number.isFinite(cur) && Math.abs(cur) > 1e-6 ? Math.abs(cur) : 20;
                const nextReversed = isReversed ? 'no' : 'yes';
                if (onPatchValues) {
                  onPatchValues({ reverseDir: nextReversed, spacing: positiveSpacing }, active);
                } else {
                  onChange('reverseDir', nextReversed, active);
                  if (Number.isFinite(cur) && cur < 0) onChange('spacing', positiveSpacing, active);
                }
              }}
            >
              ⇄
            </Button>
          );
        })()}
        {!editingExpr && active.cmd.id === 'revolve' && (field.key === 'deg' || field.key === 'angle') && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="ml-1 h-7 shrink-0 px-1.5 text-[12px] font-medium"
            data-revolve-flip="true"
            aria-label={t('hud.flipRevolveDirection')}
            title={t('hud.flipRevolveDirection')}
            onClick={() => {
              const cur = Number(value);
              onChange(field.key, Number.isFinite(cur) && Math.abs(cur) > 1e-6 ? -cur : -90, active);
            }}
          >
            ⇄
          </Button>
        )}
        {!editingExpr && active.cmd.id === 'rib' && field.key === 'height' && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className={
              'ml-1 h-7 shrink-0 px-1.5 text-[12px] font-medium '
              + (active.values.flip === 'yes' ? 'border-primary bg-primary/15 text-[var(--studio-accent-text)]' : '')
            }
            data-rib-flip="true"
            aria-pressed={active.values.flip === 'yes'}
            aria-label={t('hud.flipRibDirection')}
            title={t('hud.flipRibDirection')}
            onClick={() => {
              onChange('flip', active.values.flip === 'yes' ? 'no' : 'yes', active);
            }}
          >
            ⇄
          </Button>
        )}
        {paramNames.length > 0 && (
          <Select
            value=""
            onValueChange={name => {
              if (!name || !Object.hasOwn(docParams, name)) return;
              const pv = docParams[name];
              if (Number.isFinite(pv)) onChange(field.key, field.kind === 'count' ? Math.round(pv) : pv, active, { expr: name });
            }}
          >
            <SelectTrigger
              className="param-bind h-7! w-auto! min-w-[28px]! px-1.5!"
              aria-label={`${localizedFieldLabel} · ${t('hud.useParameter')}`}
              data-tip={t('hud.useParameter')}
              data-tip-desc={t('hud.useParameterDesc')}
            >
              <SelectValue placeholder="ƒ" />
            </SelectTrigger>
            <SelectContent collisionPadding={{ top: 12, bottom: 72, left: 8, right: 8 }}>
              {paramNames.map(n => (
                <SelectItem key={n} value={n}>
                  {n} ({docParams[n]})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}</span>;
      if (!editingExpr && committedBinding) {
        control = (
          <span className="flex w-full min-w-0 flex-col gap-1" data-bound-expr-layout="stacked">
            {control}
            <span className="flex min-w-0 items-center justify-between gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-bound-expr-chip="true"
                className="h-5 max-w-full truncate rounded border border-primary/50 bg-primary/15 px-1.5 font-mono text-[11px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25"
                title={t('hud.editExprBindingTip', { expr: committedBinding })}
                onClick={() => updateExprDraft(field.key, { text: committedBinding })}
              >
                ={committedBinding}
              </Button>
            </span>
          </span>
        );
      }
      if (!editingExpr && isThreadClearanceField(active.cmd.id, field.key)) {
        control = (
          <span className="flex w-full flex-col gap-1" data-hud-num-stack={field.key} data-hud-thread-clearance-stack="true">
            {control}
            <HudThreadClearancePresets value={value} fieldKey={field.key} active={active} onChange={onChange} />
          </span>
        );
      }
      const isKFactorSliderField =
        isDimensionlessRatioField
        && (field.key === 'k' || field.key === 'kFactor');
      const isQuickSliderField =
        isKFactorSliderField
        || (
          (resolvedUnit === 'mm' || resolvedUnit === 'deg')
          && ['radius', 'r', 'distance', 'distance2', 'endRadius', 't', 'wallThickness', 'spacing', 'span', 'angle', 'deg', 'deg2', 'draft', 'offset', 'w', 'width', 'h', 'h2', 'd', 'depth', 'cd', 'ch'].includes(field.key)
        );
      const showQuickSlider =
        !editingExpr
        && isQuickSliderField
        && (!invalidNumber || isKFactorSliderField)
        && value !== ''
        && Number.isFinite(Number(value));
      if (isQuickSliderField) {
        let sliderRow: ReactNode = null;
        if (showQuickSlider) {
          const curNum = Number(value);
          const rawMax = proactiveMax !== null
            ? Math.min(Number(domainFieldMeta.maxOverride ?? bounds.max ?? field.max ?? Infinity), proactiveMax)
            : (domainFieldMeta.maxOverride ?? bounds.max ?? field.max);
          const diagSafeMax =
            errorDiagnostic?.safeRepair?.fieldKey === field.key
            && Number.isFinite(errorDiagnostic.safeRepair.value)
            && errorDiagnostic.safeRepair.value > 0
              ? errorDiagnostic.safeRepair.value
              : null;
          const isSignedSurfaceOffset =
            (active.cmd.id === 'trim-surface' && field.key === 'offset')
            || (active.cmd.id === 'edit' && field.key === 'offset')
            || (active.cmd.id === 'offset-plane' && field.key === 'distance')
            || (active.cmd.id === 'offset-surface' && field.key === 'distance')
            || (active.cmd.id === 'edit' && (field.key === 'distance' || field.key === 'd') && (
              active.cmd.label.toLowerCase().includes('offset surface')
              || active.cmd.label.toLowerCase().includes('offset plane')
              || active.cmd.label.toLowerCase().includes('offset face')
            ))
            || ((active.cmd.id === 'offset-face' || active.cmd.id === 'offset-face-edit') && (field.key === 'd' || field.key === 'distance'))
            || (active.cmd.id === 'gusset' && field.key === 'offset')
            || (active.cmd.id === 'sheet-gusset' && field.key === 'offset')
            || (active.cmd.id === 'fit-mesh-section' && field.key === 'offset');
          const isDraftAngleHudField =
            active.cmd.id !== 'mounting-boss'
            && active.cmd.id !== 'boss'
            && active.cmd.id !== 'plastic-rest'
            && (
              numberRule === 'draft-angle'
              || field.key === 'draft'
              || active.cmd.id === 'draft'
              || active.cmd.id === 'draft-edit'
            );
          const isBossOrRestDraftHudField =
            (active.cmd.id === 'mounting-boss' || active.cmd.id === 'boss' || active.cmd.id === 'plastic-rest')
            && field.key === 'draft';
          const isPositiveFullAngleDeg =
            resolvedUnit === 'deg' && (
              field.key === 'span'
              || active.cmd.id === 'revolve'
              || active.cmd.id === 'surface-revolve'
              || active.cmd.id === 'circular-pattern'
              || active.cmd.id === 'circular-feature-pattern'
            );
          const fallbackQuickMax = resolveHudQuickSliderFallbackMax({
            cmdId: active.cmd.id,
            fieldKey: field.key,
            curNum,
            previewError: preview === 'error' || domainGuards.domainBlocked,
            values: active.values,
            defaultNum: Number(active.cmd.defaults?.(active.ctx)?.[field.key]),
          });
          const sMax = isKFactorSliderField
            ? 1
            : isSignedSurfaceOffset
            ? (Math.abs(curNum) <= 25 ? 25 : Math.min(1000, Math.ceil((Math.abs(curNum) * 1.2) / 10) * 10))
            : active.cmd.id === 'spring' && field.key === 'd' && proactiveMax !== null
              ? proactiveMax
              : active.cmd.id === 'end-cap' && (field.key === 't' || field.key === 'thickness')
                ? 50
                : specBounds?.max !== undefined && resolvedUnit === 'deg'
                  ? specBounds.max
                  : isBossOrRestDraftHudField
                    ? 25
                    : Number.isFinite(rawMax) && Number(rawMax) <= 360
                      ? Number(rawMax)
                      : resolvedUnit === 'deg'
                        ? (isDraftAngleHudField ? 44 : 360)
                        : (active.cmd.id === 'frame' || active.cmd.id === 'frame-member') && field.key === 't'
                          ? (() => {
                              if (active.values.section === 'round-tube') {
                                const d = Number(active.values.d) || 40;
                                return Math.max(0.5, Math.floor((d / 2 - 0.5) * 10) / 10);
                              }
                              const w = Number(active.values.w) || 40;
                              const h = Number(active.values.h) || 40;
                              return Math.max(0.5, Math.floor((Math.min(w, h) / 2 - 0.5) * 10) / 10);
                            })()
                          : active.cmd.id === 'frame'
                            ? (
                                preview === 'error' || domainGuards.domainBlocked || !Number.isFinite(curNum) || curNum <= 0 || curNum > CadPartLimits.length
                                  ? (['W', 'D', 'H'].includes(field.key) ? 1500 : 200)
                                  : Math.min(
                                      ['W', 'D', 'H'].includes(field.key) ? CadPartLimits.length : 1000,
                                      Math.max(['W', 'D', 'H'].includes(field.key) ? 1000 : 200, Math.ceil(Math.abs(curNum) * 2.5)),
                                    )
                              )
                            : diagSafeMax !== null
                              ? Math.min(fallbackQuickMax, diagSafeMax)
                              : fallbackQuickMax;
          const isZeroAllowedHudMm =
            fieldZeroNeutral
            || Boolean(splitFieldLabel(field.label).zeroMeaning)
            || numberRule === 'nonnegative-mm'
            || numberRule === 'nonnegative'
            || Boolean(specBounds?.zeroNeutral);
          const sMin = isKFactorSliderField
            ? 0
            : isSignedSurfaceOffset || numberRule === 'nonzero'
            ? -sMax
            : specBounds?.min !== undefined && resolvedUnit === 'deg'
              ? specBounds.min
              : isBossOrRestDraftHudField
                ? 0
                : Number.isFinite(resolvedMinB)
                  ? resolvedMinB
                  : isZeroAllowedHudMm
                    ? 0
                    : resolvedUnit === 'deg'
                      ? (isDraftAngleHudField ? -44 : isPositiveFullAngleDeg ? 1 : -360)
                      : (active.cmd.id === 'linear-pattern' || active.cmd.id === 'linear-feature-pattern') && field.key === 'spacing'
                        ? 0
                        : 0.1;
          const rawStep = resolveHudNumericStep({
            cmdId: active.cmd.id,
            field,
            cur: curNum,
            numberRule,
          });
          const baseStep = isKFactorSliderField
            ? 0.01
            : resolvedUnit === 'deg' && sMax === 360 && sMin === 1 && rawStep > 1
              ? 1
              : rawStep;
          const sStep = isKFactorSliderField ? 0.01 : alignHudSliderStep(sMin, sMax, baseStep, curNum);
          if (sMax > sMin) {
            sliderRow = (
              <span className="hud-slider-row" data-hud-slider={field.key}>
                <SliderWithReadout
                  ariaLabel={t('hud.sliderQuickAdjust', { label: localizedFieldLabel })}
                  min={sMin}
                  max={sMax}
                  step={sStep}
                  value={curNum}
                  unit={resolvedUnit === 'deg' ? '°' : resolvedUnit === 'mm' ? 'mm' : ''}
                  onValueChange={next => {
                    let rounded = Math.round(next * 100) / 100;
                    if (numberRule === 'nonzero' && Math.abs(rounded) < 1e-6) {
                      rounded = curNum >= 0 ? -Math.max(0.1, sStep) : Math.max(0.1, sStep);
                    }
                    const sanitized =
                      active.cmd.id === 'extrude' && active.values.op === 'cut' && field.key === 'h'
                        ? avoidPlanarCutCylinderTangencyOnDrag({ cmd: active.cmd, ctx: active.ctx, prevDepth: curNum, nextDepth: rounded }).depth
                        : rounded;
                    if (onSliderDrag) {
                      onSliderDrag(field.key, sanitized, sStep, false, active);
                    } else {
                      onChange(field.key, sanitized, active);
                    }
                  }}
                  onDragEnd={() => {
                    if (onSliderDrag) {
                      const latest = Number(store.get()?.values[field.key]);
                      onSliderDrag(field.key, Number.isFinite(latest) ? latest : curNum, sStep, true, active);
                    }
                  }}
                />
              </span>
            );
          }
        }
        control = (
          <span className="flex w-full flex-col gap-1.5" data-hud-num-stack={field.key}>
            {control}
            {sliderRow}
          </span>
        );
      }
    }
    return <label key={field.key} className="field" title={domainFieldMeta.floatingHint}><span>{localizedFieldLabel}</span>
      <span className="min-w-0">{control}{range && <span id={rangeId} role={invalidNumber || invalidCount ? 'status' : undefined} className={invalidNumber || invalidCount ? 'hud-error small block' : 'muted small block'}>{range}</span>}</span>
      {exprError && <span className="hud-error col-span-2" id={exprErrorId} role="status">{exprError}</span>}
      {!exprError && exprHint && <span className="muted small col-span-2" id={exprHintId}>{exprHint}</span>}
      {interiorProblem && <span className="hud-error col-span-2" id={interiorId} role="status">{interiorProblem}</span>}
      {shapeError && <span className="col-span-2"><FeatureFailureNotice error={shapeError} id={shapeErrorId} /></span>}
      {collapseError && (
        active.cmd.id === 'extrude'
        && field.key === 'draft'
        && proactiveMax !== null
        && proactiveMax >= 1
        && Math.abs(Number(value)) > proactiveMax ? (
          <span className="col-span-2">
            <InspectorCallout tone="warning" data-hud-extrude-max-draft="true">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px]">{t('hud.extrude.maxDraftHint', { max: String(proactiveMax) })}</span>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  className="h-6 px-2 text-[11px]"
                  data-hud-apply-max-draft="true"
                  onClick={() => onChange('draft', Number(value) < 0 ? -proactiveMax : proactiveMax, active)}
                >
                  {t('hud.extrude.applyMaxDraft', { max: String(proactiveMax) })}
                </Button>
              </div>
            </InspectorCallout>
          </span>
        ) : (
          <span className="col-span-2"><FeatureFailureNotice error={collapseError} id={collapseId} /></span>
        )
      )}
      {guideError && <span className="hud-error col-span-2" id={guideErrorId} role="status">{guideError}</span>}
      {suggestion && <span className="muted small col-span-2" id={suggestionId}>{t('hud.suggestedPrefix', { text: suggestion })}</span>}
    </label>;
  };
  const domainRefused =
    domainGuards.domainBlocked
    || Boolean(domainGuards.bossOversizeWarning)
    || Boolean(cellGridHudError)
    || hasInvalidPatternCount
    || interiorInvalid
    || Boolean(sectionProblem);
  const statusBadge = resolveHudStatusBadgeState({
    hasVisibleExprError,
    revolveAngleInvalid,
    draftAngleInvalid,
    domainRefused,
    hasExprDraft,
    hasSelectionGuidance: Boolean(selectionGuidance),
    awaitingPlacement: Boolean(active.cmd.place && active.placing),
    preview,
  });
  const statusClass = statusBadge.statusClass;
  const statusContract = statusBadge.statusContract;
  const statusLabel = statusBadge.labelKind === 'invalid'
    ? t('hud.status.invalid')
    : statusBadge.labelKind === 'refused'
      ? t('hud.status.refused')
      : statusBadge.labelKind === 'formula'
        ? t('hud.status.formula')
        : statusBadge.labelKind === 'guidance'
          ? (HUD_GUIDANCE_BADGE_I18N[selectionGuidance!.badge] ? t(HUD_GUIDANCE_BADGE_I18N[selectionGuidance!.badge]) : selectionGuidance!.badge)
          : statusBadge.labelKind === 'evaluating'
            ? t('hud.status.evaluating')
            : statusBadge.labelKind === 'preview'
              ? t('hud.status.preview')
              : (replacingAxis || pickingRevolveAxis ? t('hud.status.pickEdge') : active.cmd.id === 'snap-move' ? t('hud.status.pickPointEdge') : zeroNeutral ? t('hud.status.unchanged') : t('hud.status.pickFace'));
  const combineTitleKey = resolveCombineOperationTitleKey(active.cmd.id, active.values.op);
  const liveEditCmd =
    active.cmd.id === 'edit' && /^Edit Fillet R[\d.]+$/i.test(active.cmd.label) && active.values.r !== undefined && Number.isFinite(Number(active.values.r)) && Number(active.values.r) > 0
      ? { ...active.cmd, label: `Edit Fillet R${Math.round(Number(active.values.r) * 1000) / 1000}` }
      : active.cmd;
  const hudTitle = active.fillet ? t('cmd.fillet') : combineTitleKey ? t(combineTitleKey) : localizedCommandTooltipLabel(liveEditCmd, t, locale);
  return (
    <div className="card hud" role="dialog" aria-label={hudTitle} data-cmd-id={active.cmd.id} data-undo-toast={domainGuards.plasticUndoToast ?? undefined}>
      <div className="hud-title" data-inspector-drawer-header="true">
        <Icon name={commandIconName(active.cmd.id, active.cmd.icon)} small className="text-primary shrink-0" />
        <span className="inspector-drawer-title-stack">
          <span className="inspector-drawer-title">{t('hud.activeEditPrefix', { title: hudTitle })}</span>
          <span className="inspector-drawer-subtitle">{t('hud.categoryGeometry')}</span>
        </span>
        <span className="grow" />
        <span className={'status ' + statusClass} {...cadContractAttrs({ status: statusContract })}>{statusLabel}</span>
        {onHelp && (
          <ToolIconButton
            size="tiny"
            aria-label={t('hud.helpAria')}
            title={t('hud.helpAria')}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            onClick={onHelp}
          >
            <Icon name="help" small />
          </ToolIconButton>
        )}
        <ToolIconButton
          size="tiny"
          aria-label={t('hud.closeAria')}
          title={t('hud.closeAria')}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
          onClick={onCancel}
        >
          <Icon name="close" small />
        </ToolIconButton>
      </div>
      <div className="hud-body" data-inspector-drawer-body="true">
      {onSwitchTransformMode && (active.cmd.id === 'move' || active.cmd.id === 'rotate' || active.cmd.id === 'scale') && (
        <div
          role="tablist"
          aria-label={t('ribbon.splitSection.moveAlign')}
          data-hud-transform-switcher="true"
          className="mb-2 grid grid-cols-3 gap-1 rounded-lg border border-border/80 bg-[var(--studio-field)] p-1"
        >
          {TRANSFORM_HUD_MODES.map(mode => {
            const isModeActive = active.cmd.id === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-label={t(mode.labelKey)}
                aria-selected={isModeActive}
                data-transform-mode={mode.id}
                className={
                  'inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-[12px] transition-colors '
                  + (isModeActive
                    ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)] shadow-xs'
                    : 'border border-transparent bg-transparent font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground')
                }
                onClick={() => {
                  if (!isModeActive) onSwitchTransformMode(mode.id);
                }}
              >
                <Icon name={mode.icon} small />
                <span className="truncate">{t(mode.labelKey)}</span>
              </button>
            );
          })}
        </div>
      )}
      {active.cmd.place && !(active.cmd.id === 'frame' && (active.values.skeleton === 'sketch' || active.values.skeleton === 'edges')) && <div className="hud-steps"><div className={'hud-step' + (active.placing ? '' : ' done')}>
        <Icon name={active.placing ? 'radio_button_unchecked' : 'check_circle'} small /><b>{t('hud.placeStep')}</b><span className="whitespace-normal break-words">{active.placing ? t('hud.placeClickHint') : t('hud.placeDragHint')}</span></div></div>}
      {active.cmd.steps && <div className="hud-steps break-keep">
        {compactHudSteps(active.cmd.id, active.cmd.steps(active.ctx, active.values), active.values).filter(step => {
          if (active.cmd.id !== 'loft') return true;
          if (step.label === 'Guide' && step.done && active.values.guide) return false;
          if (step.label === 'Guides' && (twoGuideFeedback || (step.done && preview === 'ok'))) return false;
          return true;
        }).map(step => {
          const endFace = step.label === 'End face' && isExtrudeToFace(active.cmd.id, active.values);
          const guideStep = active.cmd.id === 'loft' && step.label === 'Guides';
          const isAxisStep = step.label === 'Axis' || step.label === t('revolve.step.axis');
          const requiresPreview = guideStep || endFace || (step.label === 'Move' && (active.cmd.id === 'offset-face' || active.cmd.id === 'offset-face-edit')) || (step.label === 'Reference plane' && isReferencePlaneEdit(active.cmd.id, active.values))
            || (isAxisStep && (replacingAxis || pickingRevolveAxis));
          const pathError = step.label === 'Faces' ? faceSelectionFeedback?.text : step.label === 'Path' ? pathFeedback : step.label === 'Reference plane' ? planePickFeedback : undefined;
          const holeSummaryBlocked = active.cmd.id === 'hole'
            && (step.label === 'Counterbore' || step.label === 'Countersink' || step.label === 'Hole')
            && (domainGuards.domainBlocked || preview === 'error');
          const done = step.done && !holeSummaryBlocked && !(pathError && step.label !== 'Faces') && (!requiresPreview || preview === 'ok');
          const rawStepText = pathError ?? (guideStep && step.done && preview !== 'ok' ? preview === 'error' ? 'Guide geometry was not accepted. Review the error below.' : 'Validating guide geometry…' : step.text);
          const resolvedStepText = (() => {
            if (pathError) return rawStepText;
            // Unify Chamfer/Fillet face-perimeter header count with HudAllEdgesScopeBar's canonical sharp-edge count (#1711).
            if (
              (active.cmd.id === 'chamfer' || active.fillet?.type === 'edge')
              && step.label === 'Edges'
              && active.ctx.selection.edges.length === 0
              && active.ctx.selection.faces.length > 0
            ) {
              const targetIdx = resolveActiveTargetBodyIndex(active.ctx.bodies, active.ctx.selection);
              const targetBody = targetIdx !== null ? active.ctx.bodies[targetIdx] : undefined;
              if (targetIdx !== null && targetBody?.mesh) {
                const faceSet = new Set(active.ctx.selection.faces.filter(f => f.body === targetIdx).map(f => f.face));
                const sharpCount = collectSharpBodyEdges(targetBody, targetIdx).filter(se => {
                  const me = targetBody.mesh?.edges[se.edge];
                  return me && (faceSet.has(me.faces[0]) || faceSet.has(me.faces[1]));
                }).length;
                if (sharpCount > 0) {
                  return t('hud.stepText.edgesRoundPickedFace', { count: sharpCount });
                }
              }
            }
            if (active.cmd.id === 'split' && step.label === 'Sketch curve') {
              const skIdx = Number(active.values.toolSketch);
              const skNode = Number.isInteger(skIdx) ? active.ctx.doc.nodes[skIdx] : undefined;
              if (skNode) {
                return translateNodeChoiceLabel(locale, featureLabel(skNode, skIdx, active.ctx.doc.nodes));
              }
            }
            if (active.cmd.id === 'split' && step.label === 'Surface') {
              const surfKey = typeof active.values.toolSurface === 'string' ? active.values.toolSurface.trim() : '';
              if (surfKey) {
                const surfBody = active.ctx.bodies.find(b => b.key === surfKey);
                if (surfBody) {
                  return surfBody.topology?.kind === 'sheet'
                    ? translateNodeChoiceLabel(locale, bodyName(active.ctx.doc, surfBody))
                    : t('split.surface.openSheetOnly');
                }
              }
            }
            if (active.cmd.id === 'split' && step.label === 'Output side' && /^Negative and Positive follow/i.test(rawStepText)) {
              return t('split.step.outputSideHint');
            }
            return resolveHudStepPlasticLabel(active.cmd.id, humanizeHudStepText(rawStepText, active.ctx.doc), locale);
          })();
          const displayStepText = HUD_STEP_TEXT_I18N[resolvedStepText]
            ? t(HUD_STEP_TEXT_I18N[resolvedStepText])
            : translateHudStepText(locale, resolvedStepText);
          const stepHeading = shapedSourceScope && step.label === 'Edges'
            ? t('hud.selectedSourceEdges')
            : HUD_STEP_LABEL_I18N[step.label]
              ? t(HUD_STEP_LABEL_I18N[step.label])
              : translateNodeFieldLabel(locale, step.label);
          const canRepickCorner = active.cmd.id === 'sheet-corner-relief' && step.label === 'Corner' && Boolean(onRepickStepEdge) && active.ctx.selection.edges.length > 0;
          if (canRepickCorner) {
            return <Button
              key={step.label}
              type="button"
              variant="ghost"
              size="xs"
              data-hud-step-repick="sheet-corner-relief"
              className={'hud-step h-auto w-full justify-start px-1.5 py-1 text-left font-normal hover:bg-muted/60' + (done ? ' done' : '')}
              title={t('hud.repickCornerEdge')}
              onClick={() => onRepickStepEdge?.(active)}
            >
              <Icon name={done ? 'check_circle' : 'radio_button_unchecked'} small /><b>{stepHeading}</b><span role={pathError || !done ? 'status' : undefined} className={!done ? 'whitespace-normal break-words overflow-visible' : undefined}>{displayStepText}</span>
            </Button>;
          }
          return <div key={step.label} className={'hud-step' + (done ? ' done' : '')}>
            <Icon name={done ? 'check_circle' : 'radio_button_unchecked'} small /><b>{stepHeading}</b><span role={pathError || !done ? 'status' : undefined} className={!done ? 'whitespace-normal break-words overflow-visible' : undefined} title={displayStepText !== rawStepText ? rawStepText : displayStepText}>{displayStepText}</span>
          </div>;
        })}
      </div>}
      {active.fillet?.radiusMode === 'varying' && <FilletEndpointNotice locations={filletEndpoints ?? { reason: t('nodeEditor.filletEndpointsUnavailable') }} />}
      {(active.fillet?.type === 'edge' || active.cmd.id === 'chamfer') && (
        <HudAllEdgesScopeBar
          active={active}
          pickedEdgeNames={edgeScope?.picked}
          onSelectAllBodyEdges={onSelectAllBodyEdges}
          onToggleTangentPropagation={onToggleTangentPropagation}
        />
      )}
      {active.fillet?.type === 'edge' && onRemoveFilletEdge && active.ctx.selection.edges.length > 0
        && <FilletPickedEdges active={active} onRemove={onRemoveFilletEdge} onLocate={onLocateFilletEdge} />}
      {active.fillet?.type === 'face' && (() => {
        const picked = active.ctx.selection.faces;
        const slotLabel = (idx: number) => {
          const ref = picked[idx];
          if (!ref) return '—';
          const rawName = active.ctx.bodies[ref.body]?.mesh.faces[ref.face]?.name;
          return rawName ? translateHudStepText(locale, humanizeFaceName(rawName, active.ctx.doc)) : `#${ref.face + 1}`;
        };
        return (
          <div className="mb-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label={t('cmd.faceFillet')} data-face-fillet-slots="true">
            {[0, 1].map(idx => {
              const filled = Boolean(picked[idx]);
              const isNext = (idx === 0 && picked.length === 0) || (idx === 1 && picked.length === 1);
              return (
                <div
                  key={idx}
                  data-face-fillet-slot={idx === 0 ? 'A' : 'B'}
                  data-slot-active={isNext ? 'true' : 'false'}
                  className={
                    'flex min-w-0 flex-col gap-0.5 rounded border px-2 py-1 text-[11.5px] '
                    + (isNext
                      ? 'border-primary bg-primary/10 text-foreground'
                      : filled
                        ? 'border-border bg-muted/40 text-foreground'
                        : 'border-border/60 bg-background/40 text-muted-foreground')
                  }
                >
                  <span className="text-[10.5px] font-semibold text-muted-foreground">
                    {t(idx === 0 ? 'fillet.face.slotA' : 'fillet.face.slotB')}
                  </span>
                  <span className="truncate font-medium" title={slotLabel(idx)}>
                    {slotLabel(idx)}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })()}
      {active.cmd.id === 'sheet-path-flange' && (
        <div
          className="mb-1.5 flex flex-col gap-1 rounded-md border border-border/70 bg-background/50 p-1.5"
          data-path-flange-edges="true"
        >
          <div className="flex items-center justify-between gap-1 text-[11.5px] text-muted-foreground">
            <span>{t('hud.pathFlangeEdgesHint')}</span>
            <span className="font-mono font-medium text-foreground">
              {active.ctx.selection.edges.length}
            </span>
          </div>
          {active.ctx.selection.edges.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {active.ctx.selection.edges.map((edge, idx) => {
                const edgeName = active.ctx.bodies[edge.body]?.mesh.edges[edge.edge]?.names?.[0] ?? `Edge ${idx + 1}`;
                return (
                  <span
                    key={`${edge.body}:${edge.edge}`}
                    className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px]"
                  >
                    <span>{humanizeHudStepText(edgeName, active.ctx.doc)}</span>
                    {onRemovePathFlangeEdge && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-4 w-4 p-0"
                        aria-label={t('hud.pathFlangeRemoveEdge')}
                        onClick={() => onRemovePathFlangeEdge(active, edge)}
                      >
                        <Icon name="close" small />
                      </Button>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
      {multiRegionCount > 1 && (
        <div
          className="mb-1.5 flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-[12px] font-medium text-[var(--studio-accent-text)]"
          data-hud-multi-region-count={multiRegionCount}
          role="status"
        >
          <Icon name="layers" small />
          <span>{t('hud.multiRegionSelected', { count: multiRegionCount })}</span>
        </div>
      )}
      {domainGuards.bossOversizeWarning && (
        <InspectorCallout tone="warning" data-hud-boss-oversize-warning="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px]">{domainGuards.bossOversizeWarning.message}</span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-6 px-2 text-[11px]"
              data-hud-apply-safe-boss-diameter="true"
              onClick={() => onChange('outerDiameter', domainGuards.bossOversizeWarning!.suggestedMaxMm, active)}
            >
              {t('boss.validation.applySafeDiameter', { max: String(domainGuards.bossOversizeWarning.suggestedMaxMm) })}
            </Button>
          </div>
        </InspectorCallout>
      )}
      <div className="hud-fields">
        {cutSource && <div className="field"><span>{t(cutSourceFieldKey)}</span><span>{cutSource}</span></div>}
        {active.fillet && <FilletTypeFields type={active.fillet.type} mode={active.fillet.radiusMode} onType={onFilletType} onMode={onRadiusMode} />}
        {active.cmd.id === 'revolve' && (
          <HudRevolveAxisEdgeControls
            active={active}
            pickingRevolveAxis={pickingRevolveAxis}
            onChange={onChange}
            onPatchValues={onPatchValues}
          />
        )}
        {active.cmd.id === 'face-thread' && (
          <HudFaceThreadControls
            ctx={active.ctx}
            values={active.values}
            onChange={onChange}
            onPatchValues={onPatchValues}
          />
        )}
        {trimSurfaceBodyTool && (
          <div className="rounded-md border border-border/70 bg-muted/30 px-2 py-1 text-[11.5px] text-muted-foreground" data-trim-surface-mode="sheet-to-sheet">
            {t('trimSurface.sheetToSheetHint')}
          </div>
        )}
        {fields.map(renderField)}
        {((active.cmd.id === 'linear-pattern' && active.values.result !== 'separate' && active.values.distanceMode === 'span')
          || (active.cmd.id === 'edit' && fields.some(field => field.key === 'span')))
          && active.values.span !== '' && active.values.count !== ''
          && Number.isFinite(Number(active.values.span)) && Number.isFinite(Number(active.values.count))
          && <LinearSpanSpacing span={Number(active.values.span)} count={Number(active.values.count)} />}
      </div>
      {flangeFlatWarning && <div className="hud-error" role="status">{t('hud.flangeNoFlatWarning', { reason: flangeFlatWarning.reason })}</div>}
      {shapedSourceScope && (
        <AuditDisclosure auditId="hud-fillet-scope-note" kind="scope" summary={t('hud.tangentScopeUnavailable')}>
          <p className="cad-audit-item">{t('hud.tangentScopeNote')}</p>
        </AuditDisclosure>
      )}
      {edgeScope && (() => {
        const hasPrimaryEdgeCounter = active.fillet?.type === 'edge' || active.cmd.id === 'chamfer';
        const showPickedNativeRow = !hasPrimaryEdgeCounter;
        const showTangentRow = Boolean(edgeScope.added ? edgeScope.added.length > 0 || showPickedNativeRow : true);
        if (!showPickedNativeRow && !showTangentRow) return null;
        return (
          <div className="hud-steps" role="group" aria-label={view.filletScope ? 'Fillet scope' : 'Chamfer scope'}>
            {showPickedNativeRow && (
              <div className="field"><span title={t('hud.pickedNativeEdgesHint')}>{t('hud.pickedNativeEdges')}</span><span title={edgeScope.picked.join('\n')}>{edgeScope.picked.length}</span></div>
            )}
            {edgeScope.added
              ? (edgeScope.added.length > 0 || showPickedNativeRow) && (
                <div className="field"><span>{t('hud.tangentEdgesAdded')}</span><span title={edgeScope.added.join('\n')}>{edgeScope.added.length}</span></div>
              )
              : <p className="small muted">{t('hud.exactTangentUnavailable')}</p>}
          </div>
        );
      })()}
      {shownExtrudeResult && <div className="hud-steps" aria-label="Extrude result">
        <div className="field"><span>{t('hud.extrudeTarget')}</span><span>{shownExtrudeResult.target}</span></div>
        <div className="field"><span>{t('hud.extrudeResult')}</span><span>{t(shownExtrudeResult.solid ? 'hud.extrudePiecesSolid' : 'hud.extrudePiecesSurface', { count: shownExtrudeResult.pieces })}</span></div>
      </div>}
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
      {active.cmd.id === PLACE_ON_FACE && placeOnFaceActions && <HudPlaceOnFaceControls active={active} actions={placeOnFaceActions} />}
      {domainGuards.bossAutoStart && <div className="small muted" data-hud-boss-guidance={domainGuards.bossAutoStart.phase} data-bore-clear-x={domainGuards.boreOverlayClearRect?.x}>{domainGuards.bossAutoStart.guidance}</div>}
      {active.cmd.id === 'delete-face' && (() => {
        const pickedFaces = active.ctx.selection.faces;
        const faceItems = pickedFaces.map((fSel, idx) => {
          const body = active.ctx.bodies[fSel.body];
          const face = body?.mesh.faces[fSel.face];
          const rawName = face?.name ? humanizeFaceName(face.name, active.ctx.doc) : `Face #${fSel.face + 1}`;
          const displayName = translateHudStepText(locale, rawName);
          const isCurved = face?.kind === 'curved';
          return { key: `${fSel.body}:${fSel.face}:${idx}`, displayName, isCurved };
        });
        const healModeKey = faceItems.some(f => f.isCurved)
          ? 'hud.deleteFace.healModeCurved'
          : 'hud.deleteFace.healModePlanar';
        return (
          <div className="mb-2 flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2" data-hud-delete-face-summary="true">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-foreground">{t('hud.deleteFace.selectedFacesLabel')}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{faceItems.length}</span>
            </div>
            {faceItems.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {faceItems.map(item => (
                  <span
                    key={item.key}
                    className="inline-flex items-center rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11.5px] text-foreground"
                  >
                    {item.displayName}
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span className="text-muted-foreground">{t('hud.deleteFace.healModeLabel')}</span>
              <span className="font-medium text-foreground">{t(healModeKey)}</span>
            </div>
            <p className="text-[11.5px] text-muted-foreground">{t('hud.deleteFace.applyHint')}</p>
          </div>
        );
      })()}
      {active.cmd.id === 'transform-face' && active.values.mode === 'rotate' && (() => {
        const firstPick = active.ctx.selection.faces[0];
        const ownerBody = firstPick ? active.ctx.bodies[firstPick.body] : undefined;
        const ownerFace = firstPick && ownerBody ? ownerBody.mesh.faces[firstPick.face] : undefined;
        const adjacentEdges = ownerBody && firstPick
          ? ownerBody.mesh.edges
              .filter(e => e.faces.includes(firstPick.face) && Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]) > 1e-4)
              .slice(0, 4)
          : [];
        if (!ownerFace && adjacentEdges.length === 0) return null;
        return (
          <div className="mb-2 flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2" data-hud-transform-face-axis-presets="true">
            <span className="text-[12px] font-medium text-foreground">{t('hud.transformFace.pivotAxisPresetLabel')}</span>
            <div className="flex flex-wrap gap-1">
              {ownerFace && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => {
                    onChange('px', Math.round(ownerFace.centroid[0] * 1000) / 1000, active);
                    onChange('py', Math.round(ownerFace.centroid[1] * 1000) / 1000, active);
                    onChange('pz', Math.round(ownerFace.centroid[2] * 1000) / 1000, active);
                  }}
                >
                  {t('hud.transformFace.faceCenterBtn')}
                </Button>
              )}
              {adjacentEdges.map((edge, ei) => {
                const mx = Math.round(((edge.a[0] + edge.b[0]) * 0.5) * 1000) / 1000;
                const my = Math.round(((edge.a[1] + edge.b[1]) * 0.5) * 1000) / 1000;
                const mz = Math.round(((edge.a[2] + edge.b[2]) * 0.5) * 1000) / 1000;
                const dx = edge.b[0] - edge.a[0];
                const dy = edge.b[1] - edge.a[1];
                const dz = edge.b[2] - edge.a[2];
                const len = Math.hypot(dx, dy, dz) || 1;
                return (
                  <Button
                    key={`tf-edge-${ei}`}
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => {
                      onChange('px', mx, active);
                      onChange('py', my, active);
                      onChange('pz', mz, active);
                      onChange('ax', Math.round((dx / len) * 1000) / 1000, active);
                      onChange('ay', Math.round((dy / len) * 1000) / 1000, active);
                      onChange('az', Math.round((dz / len) * 1000) / 1000, active);
                    }}
                  >
                    {t('hud.transformFace.edgeAxisBtn', { index: ei + 1 })}
                  </Button>
                );
              })}
            </div>
          </div>
        );
      })()}
      {domainGuards.moveEdgeViolation && (
        <InspectorCallout tone="error" data-hud-move-edge-safe-limit="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px]">{domainGuards.domainErrorSummary}</span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-6 px-2 text-[11px]"
              data-hud-apply-safe-move-edge="true"
              onClick={() => onChange(domainGuards.moveEdgeViolation!.fieldKey, domainGuards.moveEdgeViolation!.safeValue, active)}
            >
              {t('hud.directMoveEdge.applySafeValue', {
                value: String(domainGuards.moveEdgeViolation.safeValue),
                unit: domainGuards.moveEdgeViolation.unit,
              })}
            </Button>
          </div>
        </InspectorCallout>
      )}
      {active.cmd.id === 'shell' && (
        <div className="mb-2 flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2" data-hud-shell-open-faces="true">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-foreground">{t('hud.shell.openFacesLabel')}</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {active.ctx.selection.faces.length}
            </span>
          </div>
          {active.ctx.selection.faces.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {active.ctx.selection.faces.map((fSel, idx) => {
                const face = active.ctx.bodies[fSel.body]?.mesh.faces[fSel.face];
                const rawName = face?.name ? humanizeFaceName(face.name, active.ctx.doc) : `Face #${fSel.face + 1}`;
                const displayName = translateHudStepText(locale, rawName);
                return (
                  <span
                    key={`${fSel.body}:${fSel.face}:${idx}`}
                    className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11.5px] text-foreground"
                    data-hud-shell-open-face={fSel.face}
                  >
                    <span className="max-w-[140px] truncate" title={displayName}>{displayName}</span>
                    {onRemoveShellOpenFace && (
                      <button
                        type="button"
                        className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label={t('hud.shell.removeOpenFace', { face: displayName })}
                        onClick={() => onRemoveShellOpenFace(active, idx)}
                      >
                        ×
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          ) : (
            <span className="text-[11.5px] text-muted-foreground">{t('hud.shell.openFacesEmptyHint')}</span>
          )}
        </div>
      )}
      {domainGuards.knurlOutOfRange ? (
        <InspectorCallout tone="error" data-hud-domain-guard-error="true" data-hud-knurl-out-of-range={domainGuards.knurlOutOfRange.fieldKey}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px]">{domainGuards.knurlOutOfRange.message}</span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-6 px-2 text-[11px]"
              data-hud-apply-valid-value="true"
              onClick={() => onChange(domainGuards.knurlOutOfRange!.fieldKey, domainGuards.knurlOutOfRange!.clamped, active)}
            >
              {t('hud.applyValidValue', { value: String(domainGuards.knurlOutOfRange.clamped) })}
            </Button>
          </div>
        </InspectorCallout>
      ) : (
        !domainGuards.moveEdgeViolation && domainGuards.domainErrorSummary && (
          <div className="hud-error" role="status" data-hud-domain-guard-error="true">{domainGuards.domainErrorSummary}</div>
        )
      )}
      {(() => {
        const isEdgeRound = active.fillet?.type === 'edge' || active.cmd.id === 'chamfer';
        if (!isEdgeRound || preview !== 'error' || !active.ctx.selection.edges.length) return null;
        if (!shouldDiagnoseFilletBottleneck(view.error, Boolean(missingCommandField(fields, active.values)))) return null;
        const fieldKey = active.cmd.id === 'chamfer' ? 'distance' : 'radius';
        // Single Source of Truth (#1344): when FeatureFailureNotice already presents a unified
        // safeRepair for this exact field, do not render a second duplicate/conflicting limit card.
        if (errorDiagnostic?.safeRepair && errorDiagnostic.safeRepair.fieldKey === fieldKey) return null;
        const requested = Number(active.values[fieldKey]);
        if (!Number.isFinite(requested) || requested <= 0) return null;
        const bottleneck = diagnoseFilletBottleneck(active.ctx.bodies, active.ctx.selection.edges, requested);
        if (!bottleneck) return null;
        const readableEdgeName = bottleneck.edgeName
          .split('|')
          .map(part => translateHudStepText(locale, humanizeFaceName(part.trim(), active.ctx.doc)))
          .join(' / ');
        return (
          <InspectorCallout tone="warning" data-hud-bottleneck-hint="true" data-bottleneck-max-radius={String(bottleneck.maxSafeRadiusMm)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px]">
                {t(
                  active.cmd.id === 'chamfer' ? 'hud.chamfer.bottleneckHint' : 'hud.fillet.bottleneckHint',
                  { edge: readableEdgeName, max: String(bottleneck.maxSafeRadiusMm) },
                )}
              </span>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                className="h-6 px-2 text-[11px]"
                data-hud-apply-bottleneck-radius="true"
                onClick={() => onChange(fieldKey, bottleneck.maxSafeRadiusMm, active)}
              >
                {t(
                  active.cmd.id === 'chamfer' ? 'hud.chamfer.applyMaxDistance' : 'hud.fillet.applyMaxRadius',
                  { max: String(bottleneck.maxSafeRadiusMm) },
                )}
              </Button>
            </div>
          </InspectorCallout>
        );
      })()}
      {(active.cmd.id === 'union' || active.cmd.id === 'difference' || active.cmd.id === 'intersect' || active.cmd.id === 'subtract-keep-tool')
        && active.ctx.selection.bodies.some(i => active.ctx.bodies[i]?.family === 'faceted') && (
        <InspectorCallout tone="info" data-hud-mesh-boolean-notice="true">
          {t('hud.boolean.meshConvertsToSolidHint')}
        </InspectorCallout>
      )}
      {!selectionGuidance && clampedPreview && (
        <InspectorCallout tone="warning" data-hud-clamped-preview="true">
          {clampedDisplayValue
            ? t(
                resolveClampedPreviewBannerKey({
                  commandId: active.cmd.id,
                  key: clampedPreview.key,
                  heldValue: clampedPreview.value,
                  requestedValue: clampedPreview.key ? active.values[clampedPreview.key] : undefined,
                  errorCode: view.error?.code,
                  errorDetail: `${view.error?.title ?? ''} ${view.error?.detail ?? ''}`,
                  fieldKind: clampedPreview.key ? fields.find(f => f.key === clampedPreview.key)?.kind : undefined,
                }),
                { value: clampedDisplayValue },
              )
            : t('hud.clampedPreviewHolding')}
        </InspectorCallout>
      )}
      <div
        className="hud-feedback-slot pb-2"
        data-hud-feedback-slot="true"
        data-stable-feedback={active.cmd.id === 'sheet-perforate' ? 'true' : undefined}
      >
      {active.cmd.id === 'offset-plane' && Math.abs(Number(active.values.offset ?? active.values.distance ?? 0)) < 1e-6 && (
        <InspectorCallout tone="warning" data-offset-plane-zero-warning="true">
          {t('hud.offsetPlane.zeroDistanceWarning')}
        </InspectorCallout>
      )}
      {shouldShowSelectionGuidanceOverError({
        selectionGuidance,
        commandId: active.cmd.id,
        values: active.values,
        hasInlineRadiusError: hasInlineFilletRadiusError(view),
        hasVisibleExprError,
        domainBlocked: domainGuards.domainBlocked,
      }) ? (
        <InspectorCallout tone="info" data-selection-guidance="true" data-selection-badge={selectionGuidance!.badge}>
          {HUD_GUIDANCE_HINT_I18N[selectionGuidance!.hint] ? t(HUD_GUIDANCE_HINT_I18N[selectionGuidance!.hint]) : (translateHudExtraGuidanceHint(locale, selectionGuidance!.hint) ?? selectionGuidance!.hint)}
        </InspectorCallout>
      ) : (
        preview === 'error' && view.error && !domainGuards.domainErrorSummary && !domainGuards.bossOversizeWarning && !faceSelectionFeedback?.hideError && !guideFeedback && !twoGuideFeedback && !pathFeedback && !collapseFeedback && !neutralFeedback && !extrudeFeedback && !sectionRecovery && !hasInlineFilletRadiusError(view) && !(active.cmd.id === 'scale' && featureNumberInvalid(active.values.factor, 'scale-factor') && view.error.title === 'Enter a valid Factor') && !(draftAngleInvalid && view.error.code === 'DRAFT_ANGLE') && !(view.error.historyField && (interiorProblems[view.error.historyField as FilletInteriorKey] || view.error.historyField === sectionProblem?.key)) ? (
          <FeatureFailureNotice error={dependentHoleFeedback ?? view.error} diagnostic={errorDiagnostic} doc={active.ctx.doc} onApplySafeRepair={onApplySafeRepair} onApplyOverflowRepair={onApplyOverflowRepair} onAskAi={errorDiagnostic?.safeRepair ? undefined : onAskAiRepair} onFocusEntity={onFocusDiagnosticEntity} />
        ) : applyShownBlocked && !extrudeFeedback && !sectionRecovery && !clampedPreview && !domainGuards.domainErrorSummary && !domainGuards.bossOversizeWarning && !(preview === 'busy' && !pickingRevolveAxis && !replacingAxis && !pickingMirrorPlane && !zeroNeutral && !hasVisibleExprError && !hasExprDraft) ? (
          <InspectorCallout
            tone={preview === 'error' || revolveAngleInvalid || draftAngleInvalid ? 'warning' : 'info'}
            data-hud-apply-blocked-reason={
              revolveAngleInvalid
                ? 'revolve-angle-range'
                : pickingRevolveAxis || replacingAxis
                  ? 'pick-axis'
                  : pickingMirrorPlane
                    ? 'pick-plane'
                    : zeroNeutral
                      ? 'zero-delta'
                      : hasVisibleExprError || hasExprDraft
                        ? 'expr-draft'
                        : preview === 'input'
                          ? 'awaiting-input'
                          : 'blocked'
            }
          >
            {revolveAngleInvalid
              ? `${featureNumberRange({ rangeMin: 1, rangeMax: 360, unit: 'deg' }, locale)}.`
              : pickingRevolveAxis || replacingAxis
                ? t('hud.revolve.pickingHint')
                : pickingMirrorPlane
                  ? t('hud.mirror.pickPlane')
                  : zeroNeutral
                    ? t(zeroDeltaBlockedMessageKey(active))
                    : hasVisibleExprError || hasExprDraft
                      ? t('hud.applyBlockedExprDraft')
                      : preview === 'input'
                        ? t('hud.applyBlockedAwaitingInput')
                        : (view.error?.hint || t('hud.applyBlockedCheckInputs'))}
          </InspectorCallout>
        ) : null
      )}
      </div>
      </div>
      <div className="hud-actions" data-inspector-drawer-footer="true">
        {active.cmd.id === 'align' && active.values.target === 'face' && <HudAlignSpinControls active={active} onChange={onChange} />}
        {active.cmd.id === 'mirror' && <Button variant="ghost" aria-pressed={pickingMirrorPlane}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
          onClick={() => onChange('pickPlane', pickingMirrorPlane ? '' : 'yes')}>{pickingMirrorPlane ? t('hud.mirror.cancelPlanePick') : t('hud.mirror.pickPlane')}</Button>}
        {isCombineHudCommandId(active.cmd.id) && onSwapCombineBodies && active.ctx.bodies.length >= 2 && (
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
        {cellGridHudError && (
          <div
            className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
            role="alert"
            data-cell-grid-hud-wall-error="true"
          >
            {cellGridHudError}
          </div>
        )}
        {networkTwistError && (
          <div
            className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
            role="alert"
            data-network-twist-error="true"
          >
            {networkTwistError}
          </div>
        )}
        {active.cmd.id === 'retaining-ring' && onFramePreview && <Button variant="ghost" disabled={preview !== 'ok'} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }} onClick={() => onFramePreview(active)}>{t('hud.retainingRing.viewPreview')}</Button>}
        <Button variant="secondary" onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }} onClick={onCancel}>{t('common.cancel')}</Button>
        <Button
          variant="default"
          disabled={applyShownBlocked && !clampedPreview}
          data-hud-clamped-apply={clampedPreview ? 'true' : undefined}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          onClick={() => {
            if (!applyBlocked) {
              onApply(active);
              return;
            }
            if (clampedPreview) {
              if (onPatchValues) {
                onPatchValues(clampedPreview.values, active);
              } else {
                for (const [k, v] of Object.entries(clampedPreview.values)) {
                  if (typeof v === 'string' || typeof v === 'number') onChange(k, v, active);
                }
              }
              const patched = store.get();
              if (patched) onApply(patched);
            }
          }}
        >
          {clampedPreview
            ? (clampedDisplayValue ? t('hud.applyClampedValue', { value: clampedDisplayValue }) : t('hud.applyClamped'))
            : t('common.apply')}
        </Button>
      </div>
    </div>
  );
});

interface HudExprInputProps {
  inputRef?: (el: HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null) => void;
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

  const t = useStudioT();
  const locale = useStudioLocale();
  const localizedExprLabel = HUD_FIELD_LABEL_I18N[field.label]
    ? t(HUD_FIELD_LABEL_I18N[field.label])
    : translateHudFieldLabel(locale, field.label);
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
      aria-label={localizedExprLabel}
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

function HudRevolveAxisEdgeControls({
  active,
  pickingRevolveAxis,
  onChange,
  onPatchValues,
}: {
  readonly active: Active;
  readonly pickingRevolveAxis: boolean;
  readonly onChange: Props['onChange'];
  readonly onPatchValues?: Props['onPatchValues'];
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const faceSel = active.ctx.selection.faces.length === 1 ? active.ctx.selection.faces[0] : null;
  const targetBody = faceSel ? active.ctx.bodies[faceSel.body] : active.ctx.bodies.length === 1 ? active.ctx.bodies[0] : null;
  const targetBodyIdx = faceSel ? faceSel.body : active.ctx.bodies.length === 1 ? 0 : -1;

  const quickEdges: {
    readonly edgeIndex: number;
    readonly edgeName: string;
    readonly label: string;
    readonly patch: Values;
  }[] = [];

  if (targetBody && targetBodyIdx >= 0 && active.cmd.onPick) {
    const mesh = targetBody.mesh;
    const candidateIndices: number[] = [];
    if (faceSel) {
      mesh.edges.forEach((e, ei) => {
        if (e.straight && e.faces.includes(faceSel.face)) candidateIndices.push(ei);
      });
    }
    mesh.edges.forEach((e, ei) => {
      if (e.straight && !candidateIndices.includes(ei)) candidateIndices.push(ei);
    });
    const probeBase: Values = { ...active.values, pickAxis: '' };
    for (const ei of candidateIndices) {
      if (quickEdges.length >= 6) break;
      const picked = active.cmd.onPick(active.ctx, probeBase, {
        face: null,
        edge: { body: targetBodyIdx, edge: ei },
      });
      if (!picked || ('error' in picked && typeof picked.error === 'string')) continue;
      const pickedValues = picked as Values;
      if (pickedValues.axis !== 'edge') continue;
      const edge = mesh.edges[ei];
      const otherFaceIdx = faceSel ? edge.faces.find(fi => fi !== faceSel.face) : edge.faces[0];
      const otherFaceName = otherFaceIdx !== undefined ? mesh.faces[otherFaceIdx]?.name : undefined;
      const rawFriendly = otherFaceName
        ? humanizeFaceName(otherFaceName, active.ctx.doc)
        : humanizeFaceName(edge.names[0] ?? `Edge ${ei + 1}`, active.ctx.doc);
      const bodyPrefix = `${bodyName(active.ctx.doc, targetBody)} · `;
      const stripped = rawFriendly.startsWith(bodyPrefix) ? rawFriendly.slice(bodyPrefix.length) : rawFriendly;
      const label = translateHudStepText(locale, stripped);
      quickEdges.push({
        edgeIndex: ei,
        edgeName: String(pickedValues.edgeName ?? edge.names[0] ?? `edge-${ei}`),
        label,
        patch: { ...pickedValues, pickAxis: '' },
      });
    }
  }

  const isCandidateSelected = (cand: (typeof quickEdges)[number]): boolean => {
    if (active.values.axis !== 'edge') return false;
    if (cand.edgeName && active.values.edgeName === cand.edgeName) return true;
    const ox = Number(active.values.ox), oy = Number(active.values.oy);
    const dx = Number(active.values.dx), dy = Number(active.values.dy);
    const cox = Number(cand.patch.ox), coy = Number(cand.patch.oy);
    const cdx = Number(cand.patch.dx), cdy = Number(cand.patch.dy);
    if (![ox, oy, dx, dy, cox, coy, cdx, cdy].every(Number.isFinite)) return false;
    const sameForward = Math.hypot(ox - cox, oy - coy) < 1e-3 && Math.hypot(dx - cdx, dy - cdy) < 1e-3;
    const sameReverse = Math.hypot(ox - (cox + cdx), oy - (coy + cdy)) < 1e-3 && Math.hypot(dx + cdx, dy + cdy) < 1e-3;
    return sameForward || sameReverse;
  };

  const applyAxisPatch = (patch: Values) => {
    if (onPatchValues) {
      onPatchValues(patch, active);
    } else {
      for (const [k, v] of Object.entries(patch)) {
        if (typeof v === 'string' || typeof v === 'number') onChange(k, v, active);
      }
    }
  };

  const profileInfo = extrudeProfile(active.ctx);
  const rawPlane = profileInfo?.node.plane;
  const profilePlane = rawPlane
    ? {
        origin: [rawPlane.origin[0], rawPlane.origin[1], rawPlane.origin[2]] as [number, number, number],
        normal: [rawPlane.normal[0], rawPlane.normal[1], rawPlane.normal[2]] as [number, number, number],
        xAxis: [rawPlane.xAxis[0], rawPlane.xAxis[1], rawPlane.xAxis[2]] as [number, number, number],
      }
    : xyPlane();

  const currentAxisLine = (() => {
    if (active.values.axis === 'edge') {
      const dx = Number(active.values.dx), dy = Number(active.values.dy);
      const len = Math.hypot(dx, dy);
      if (len > 1e-6 && Number.isFinite(Number(active.values.ox)) && Number.isFinite(Number(active.values.oy))) {
        return { ox: Number(active.values.ox), oy: Number(active.values.oy), dx: dx / len, dy: dy / len };
      }
      return null;
    }
    const off = Number(active.values.axisOffset) || 0;
    return active.values.axis === 'x'
      ? { ox: 0, oy: off, dx: 1, dy: 0 }
      : { ox: off, oy: 0, dx: 0, dy: 1 };
  })();

  const worldAxes = (
    [
      { id: 'x', label: 'X', vec: [1, 0, 0] as [number, number, number], dotClass: 'bg-[#e5534b]' },
      { id: 'y', label: 'Y', vec: [0, 1, 0] as [number, number, number], dotClass: 'bg-[#57b26b]' },
      { id: 'z', label: 'Z', vec: [0, 0, 1] as [number, number, number], dotClass: 'bg-[#4f8ff7]' },
    ] as const
  ).map(item => {
    const dotN =
      item.vec[0] * profilePlane.normal[0] +
      item.vec[1] * profilePlane.normal[1] +
      item.vec[2] * profilePlane.normal[2];
    const valid = Math.abs(dotN) < 1e-4;
    if (!valid) {
      return { ...item, valid: false, active: false, patch: null as Values | null };
    }
    const a = toLocal(profilePlane, [0, 0, 0]);
    const b = toLocal(profilePlane, item.vec);
    const rawDx = b[0] - a[0], rawDy = b[1] - a[1];
    const len = Math.hypot(rawDx, rawDy) || 1;
    const dx = Math.round((rawDx / len) * 1e6) / 1e6;
    const dy = Math.round((rawDy / len) * 1e6) / 1e6;
    const ox = Math.round(a[0] * 1e6) / 1e6;
    const oy = Math.round(a[1] * 1e6) / 1e6;
    const patch: Values =
      Math.abs(dy) < 1e-4
        ? { axis: 'x', axisOffset: oy, pickAxis: '' }
        : Math.abs(dx) < 1e-4
          ? { axis: 'y', axisOffset: ox, pickAxis: '' }
          : { axis: 'edge', ox, oy, dx, dy, edgeName: item.label, pickAxis: '' };
    const isSelected = Boolean(
      currentAxisLine &&
        Math.abs(currentAxisLine.dx * dy - currentAxisLine.dy * dx) < 1e-3 &&
        Math.abs((currentAxisLine.ox - ox) * dy - (currentAxisLine.oy - oy) * dx) < 1e-3,
    );
    return { ...item, valid: true, active: isSelected, patch };
  });

  return (
    <div className="col-span-2 flex flex-col gap-1.5 rounded-lg border border-border/70 bg-[var(--studio-field)]/60 p-2" data-revolve-axis-controls="true">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-foreground">{t('hud.revolve.axisEdgeLabel')}</span>
        <Button
          type="button"
          size="xs"
          variant={pickingRevolveAxis ? 'default' : 'outline'}
          aria-pressed={pickingRevolveAxis}
          data-revolve-pick-axis="true"
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          onClick={() => onChange('pickAxis', pickingRevolveAxis ? '' : 'yes', active)}
        >
          {pickingRevolveAxis ? t('hud.revolve.cancelPickBtn') : t('hud.revolve.pickEdgeBtn')}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11.5px] font-medium text-muted-foreground">{t('hud.revolve.originAxesLabel')}</span>
        <div className="flex items-center gap-1" role="group" aria-label={t('hud.revolve.originAxesLabel')}>
          {worldAxes.map(item => (
            <Button
              key={item.id}
              type="button"
              size="xs"
              variant="outline"
              disabled={!item.valid}
              aria-label={t('hud.revolve.worldAxisAria', { axis: item.label })}
              aria-pressed={item.active}
              data-revolve-world-axis={item.id}
              title={item.valid ? t('hud.revolve.worldAxisAria', { axis: item.label }) : t('hud.revolve.worldAxisPerpendicular', { axis: item.label })}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => { if (item.patch) applyAxisPatch(item.patch); }}
              className={
                item.active
                  ? 'h-6 gap-1 border-primary bg-primary/15 px-2 text-[11.5px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/20'
                  : 'h-6 gap-1 border-border/80 bg-background/60 px-2 text-[11.5px] font-medium text-muted-foreground hover:border-[var(--studio-border-strong)] hover:text-foreground'
              }
            >
              <span className={`inline-block size-1.5 rounded-full ${item.dotClass}`} aria-hidden="true" />
              {item.label}
            </Button>
          ))}
        </div>
      </div>
      {pickingRevolveAxis && (
        <span className="text-[11.5px] font-medium text-[var(--studio-accent-text)]" role="status">
          {t('hud.revolve.pickingHint')}
        </span>
      )}
      {quickEdges.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5" role="group" aria-label={t('hud.revolve.quickEdgesLabel')}>
          {quickEdges.map(cand => {
            const activeChip = isCandidateSelected(cand);
            return (
              <Button
                key={`${cand.edgeIndex}:${cand.edgeName}`}
                type="button"
                size="xs"
                variant="outline"
                aria-label={t('a11y.hud.revolveEdge', { label: cand.label })}
                data-revolve-edge-chip={cand.edgeIndex}
                aria-pressed={activeChip}
                onClick={() => applyAxisPatch(cand.patch)}
                className={
                  activeChip
                    ? 'h-6 border-primary bg-primary/15 px-2 text-[11.5px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/20'
                    : 'h-6 border-border/80 bg-background/60 px-2 text-[11.5px] font-medium text-muted-foreground hover:border-[var(--studio-border-strong)] hover:text-foreground'
                }
              >
                {cand.label}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
