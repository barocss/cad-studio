import { CadPartLimits } from '@barocss/cad';
import type { HeldFinishEdgeEditor } from '../state/useHeldFinishEdge';
import type { HeldDraftFaceEditor } from '../state/heldDraftFaceSession';
import type { HeldShellFaceEditor } from '../state/useHeldShellFace';
import { blindDrillPointHeight } from '../utils/blindDrillPointHeight';
import { oppositeFlangeOwnRadiusField } from '../state/oppositeFlangeRadiusHistory';
import type { useOppositeFlangeRadiusPreview } from '../app/useOppositeFlangeRadiusPreview';
import { heldFinishRadiusText } from '../state/heldFinishReplacement';
import { SewSourceList } from './SewSourceList';
import { splitPlaneProblem } from '@barocss/cad-model/app/splitPlaneInput';
import type { FilletEndpoints, FilletStationDraft } from '../app/filletEndpoints';
import { FilletEndpointNotice } from './FilletEndpointNotice';
import { sharedHoleLayoutPair } from '../app/sharedHoleLayout';
import { extrudeDraftFailure, extrudeDraftDependentFilletFailure } from '../app/extrudeDraftFailure';
import { varyingFilletFailure } from '../app/varyingFilletFailure';
import { historyFilletInteriorProblems, type FilletInteriorKey } from '../app/filletInteriorInput';
import { humanizeFaceName, humanizePlaneAttachmentLabel, resolveAncestralNamedPartLabel } from '../app/humanizeEntityIds';
import { countersinkHistoryProblem } from '../app/countersinkHistoryInput';
import { nodeFilletType } from '../app/filletFamily';
import { applyMirrorEditToDoc, MIRROR_PLANE_OPTIONS, MIRROR_RESULT_OPTIONS } from '../app/mirrorHistoryEditEnhance';
import { FilletTypeFields } from './FilletTypeFields';
import { inspectCommittedSketchProjectionHealth } from '../sketch/associativeProjection';
import { TierAKernelControls } from './TierAKernelControls';
import {
  augmentRailRevolveEditFields,
  filterCellGridDuplicateEditFields,
  validateCellGridNodeWallWidth,
} from '../app/detailToolsGuards';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { dimNumber, featureLabel, nodeIndexOf, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { featureId } from '@barocss/cad-model/doc';
import { detachFaceEndExtrude } from '@barocss/cad-model/engine/faceEndExtrude';
import type { FaceEndDistanceReply } from '../engine/client';
import { convertLinearPatternDistance, type LinearPatternDistanceMode } from '@barocss/cad-model/engine/linearSpanPattern';
import { isJoinedBossPatternSource } from '@barocss/cad-model/engine/joinedBossPattern';
import type { BearingAssemblyInput } from '@barocss/cad-model/engine/bearingContext';
import { commandById, editFields, isSketchAnchoredCut, type BindableField, type EditField } from '@barocss/cad-model/app';
import { sweepFixedAxes } from '@barocss/cad-model/app';
import { pairedRacetrackCavityDepthField, rectangularSweepCavityWidthField } from '@barocss/cad-model/app/rectangularSweepCavityEdit';
import { smoothLoftHeightKey } from '@barocss/cad-model/app/smoothLoftHeight';
import { smoothScrewAngleField, smoothScrewAngleKey, smoothScrewPitchField } from '@barocss/cad-model/app/smoothLoftTurn';
import { ToolIconButton } from '@/components/ui/tool-button';
import {
  bevelMateTeethForPitchConeAngle,
  bevelPitchConeAngleDeg,
} from '../app/mcadCommands/machineElementsCommands';
import { Icon } from './atoms';
import { AuditDisclosure } from './AuditDisclosure';
import { InfoTip } from './InfoTip';
import { splitFieldLabel } from './fieldLabel';
import { collectNodeEditorNotes } from './nodeEditorNotes';
import { FillPatternHints } from './FillPatternHints';
import { buildLoftHistoryGuideFields } from '../app/loftGuideCurves';
import type { NodeEditorDraftController } from '../state/useHistoryEditorSession';
import { FeatureFailureNotice } from './FeatureFailureNotice';
import { applyDiagnosticSafeRepairToNodes, type ResolvedFeatureDiagnostic, type SafeLimitRepair } from '../app/featureDiagnostic';
import { computeThickenHistorySafeMaxMm } from '../app/gizmoSafeLimits';
import { featurePatternSourceFieldKey, savedCutPatternSource, savedCutPatternSourceIndex } from '../app/cutPatternSource';
import { AlignHistoryTarget, type AlignTargetOption } from './AlignHistoryTarget';
import type { useAlignHistoryPreview } from '../app/useAlignHistoryPreview';
import { shouldEvaluateNodeEditorPreview, type useNodeEditorHistoryPreview } from '../app/useNodeEditorHistoryPreview';
import { LinearSpanSpacing } from './LinearSpanSpacing';
import { SweepHistoryInputs } from './SweepHistoryInputs';
import { HoleHistoryInputs } from './HoleHistoryInputs';
import { applyCylindricalHoleAngle, extractCylindricalHoleAngle } from '../app/holePlaneAngleEdit';
import { editExtrudeTriangleLength, type FeatureTriangleRecoveries } from '../sketch/fixedTriangleEditor';
import { inspectHistoryOpposingLength } from '../sketch/historyOpposingLength';
import type { FeatureFailure } from '../app/failedFeature';
import { featureNumberBounds, featureNumberInvalid, featureNumberRange, historyNumberRule } from '../app/featureNumberInput';
import { getCommandFieldBounds, getCommandFieldUnit } from '../app/commandSpecRegistry';
import { isExpressionText, isFeatureExpressionTriggerKey, shouldPromoteNumericInputToExpression } from '../app/mathExpression';
import { evaluateExpressionDraft } from '../app/hudExpressionDraft';
import { augmentCamEditFields, augmentPulleyEditFields, inspectMachineElementSafeLimit } from '../app/mcadCommands/machineElementsCommands';
import type { HudExpressionDraft } from '../app/commandState';
import {
  allocateNextDimensionSymbol,
  applyInlineParamToFeatureField,
  evaluateInlineFieldInput,
  splitInlineParamAssignment,
  unitKindForFieldMeta,
  wouldReferenceCreateCycle,
} from '../app/inlineDimensionHelper';
import {
  registerActiveExpressionEditor,
  restoreInputCaret,
  spliceTokenAtSelection,
  type StagedDimensionPromotion,
} from '../app/expressionReferenceBridge';
import type { DimensionUnitKind } from '@barocss/cad-model/engine';
import { detachNodeToFixedPlane, inspectPlaneAttachment } from '@barocss/cad-model/engine';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SliderWithReadout } from '@/components/ui/inspector';
import { clampRectTubeOuterRadiusForSize } from '../app/frameStudioCommands';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel, translateFieldChoiceLabel, translateHudStepText, translateNodeFieldHint, translateNodeFieldLabel, translateNoticeText } from '../i18n/fieldsRibbonI18n';
import { syncParametricMadeValues } from '../app/studioParameterActions';
import {
  formatNodeEditorApplyDisabledReason,
  translateNodeEditorFieldLabel,
  type NodeEditorApplyDisabledReason,
} from '../i18n/sketchFeatureUxI18n';
import { loadStudioLocale, t as studioT, type StudioI18nKey } from '../i18n/studioI18n';

const NODE_FIELD_LABEL_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  Width: 'nodeEditor.field.width',
  Depth: 'nodeEditor.field.depth',
  'Corner X': 'nodeEditor.field.cornerX',
  'Corner Y': 'nodeEditor.field.cornerY',
  'Midpoint twist': 'nodeEditor.field.midpointTwist',
  'Midpoint scale': 'nodeEditor.field.midpointScale',
  'End scale': 'nodeEditor.field.endScale',
  Height: 'nodeEditor.field.height',
  Radius: 'nodeEditor.field.radius',
  Diameter: 'nodeEditor.field.diameter',
  Angle: 'nodeEditor.field.angle',
  Thickness: 'nodeEditor.field.thickness',
  Continuity: 'hud.field.continuity',
  Bulge: 'hud.field.bulge',
  Louvers: 'hud.field.louvers',
  Gussets: 'hud.field.gussets',
  'Planar angle': 'mesh.convert.planarAngle',
  'Smooth angle': 'mesh.convert.smoothAngle',
  'Unrecognized regions': 'mesh.convert.unrecognizedRegions',
});
export interface InlineParameterBatchItem {
  assignments: { name: string; value: number; expr: string | null }[];
  promotions: StagedDimensionPromotion[];
  renames?: readonly { readonly from: string; readonly to: string }[];
}
function invalidInteger(value: number, range: { min: number; max: number }): boolean {
  return !Number.isInteger(value) || value < range.min || value > range.max;
}

const NODE_EDITOR_SLIDER_KEYS = new Set([
  'r', 'r1', 'radius', 'd', 'd2', 't', 'wallThickness', 'angle', 'angle2', 'deg', 'deg2', 'draft',
  'w', 'h', 'h2', 'depth', 'distance', 'offset', 'spacing', 'span', 'k', 'kFactor', 'kx', 'ky', 'kz',
  'length', 'width', 'height', 'twistAngle', 'endScale', 'lipHeight', 'lipThickness',
]);

type MirrorPlaneKey = 'yz' | 'xz' | 'xy';

interface MirrorRecipeSpan {
  readonly kind: 'group3' | 'single';
  readonly preIdx: number | null;
  readonly mirrorIdx: number;
  readonly postIdx: number | null;
}

const MIRROR_PLANE_AXIS: Readonly<Record<MirrorPlaneKey, 0 | 1 | 2>> = { yz: 0, xz: 1, xy: 2 };

function mirrorShiftVector(plane: MirrorPlaneKey, distance: number): [number, number, number] {
  const vec: [number, number, number] = [0, 0, 0];
  vec[MIRROR_PLANE_AXIS[plane]] = distance;
  return vec;
}

/**
 * Locates the 3-node Mirror recipe (`translate(-at) → mirror → translate(+at, made: mirror)`)
 * or standalone 1-node `mirror` containing `index` (#1361).
 */
export function findMirrorRecipeSpan(nodes: readonly ModelNode[], index: number): MirrorRecipeSpan | null {
  if (!Number.isInteger(index) || index < 0 || index >= nodes.length) return null;
  for (let postIdx = Math.max(2, index); postIdx <= Math.min(nodes.length - 1, index + 2); postIdx++) {
    const post = nodes[postIdx];
    const mirror = nodes[postIdx - 1];
    const pre = nodes[postIdx - 2];
    if (
      post?.kind === 'translate'
      && post.made?.command === 'mirror'
      && post.made.nodes === 3
      && mirror?.kind === 'mirror'
      && pre?.kind === 'translate'
      && index >= postIdx - 2
      && index <= postIdx
    ) {
      return { kind: 'group3', preIdx: postIdx - 2, mirrorIdx: postIdx - 1, postIdx };
    }
  }
  if (nodes[index]?.kind === 'mirror') {
    return { kind: 'single', preIdx: null, mirrorIdx: index, postIdx: null };
  }
  return null;
}

function resolveMirrorPlaneKey(plane: unknown): MirrorPlaneKey {
  return plane === 'yz' || plane === 'xy' || plane === 'xz' ? plane : 'xz';
}

function readMirrorPlaneAt(nodes: readonly ModelNode[], span: MirrorRecipeSpan): number {
  if (span.kind !== 'group3' || span.postIdx === null) return 0;
  const post = nodes[span.postIdx];
  const mirror = nodes[span.mirrorIdx];
  if (post?.kind === 'translate') {
    const madeAt = (post.made?.values as { at?: unknown } | undefined)?.at;
    if (typeof madeAt === 'number' && Number.isFinite(madeAt)) return madeAt;
    const plane = resolveMirrorPlaneKey(mirror?.kind === 'mirror' ? mirror.plane : undefined);
    const raw = post.offset[MIRROR_PLANE_AXIS[plane]];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  }
  return 0;
}

function isUpstreamBodyCandidate(node: ModelNode | undefined): boolean {
  if (!node || node.suppressed) return false;
  const kind: string = node.kind;
  return (
    kind !== 'sketch'
    && kind !== 'driven-sketch'
    && kind !== 'skeleton'
    && !kind.includes('plane')
    && !kind.includes('axis')
    && !kind.includes('point')
    && !kind.includes('csys')
    && !kind.includes('datum')
  );
}

/**
 * Pure helper unifying History `NodeEditor` field schemas with creation HUD parity (#1314, #1330, #1361, #1362):
 * - Mirror (3-node recipe & 1-node) edits Plane, Plane at (both paired translates atomically), and Keep original in-place
 * - Combine/Boolean (`union` / `difference` / `intersect`) edits Operation, Target/Tool bodies, Keep tool, and Clearance offset in-place
 * - Two-sided Draft exposes `deg2` (`Angle 2`) alongside `deg`
 * - Circular Pattern `count` uses `{ min: 2, max: 64 }` (matching creation)
 * - Linear Pattern `count` enforces `{ min: 2, max: 24 }`
 * - Scale exposes `Scale type` (`Uniform` / `Non-uniform`) with `k` vs `kx/ky/kz` fields
 */
/**
 * Disambiguates duplicate `EditField.key` collisions from `@barocss/cad-model` `editFields` (#1773):
 * - Gear & bevel-gear `editFields` emit `key: 'z'` for both `Teeth` and `At Z`, which aliased
 *   `typed['z']`, `exprDrafts['z']`, and React keys so editing `Teeth` simultaneously corrupted `At Z`.
 *   Remap `Teeth` to `key: 'teeth'` (matching create HUD parity & dimensionless count equations) with
 *   `integerRange: { min: 6, max: 200 }`, keeping `At Z` at `key: 'z'`.
 * - As a defensive invariant, disambiguate any remaining duplicate keys deterministically.
 */
export function normalizeNodeEditorEditFields(
  node: ModelNode | undefined,
  rawFields: readonly EditField[],
): EditField[] {
  const seen = new Map<string, number>();
  return rawFields.map(field => {
    let next: EditField = field;
    if (
      (node?.kind === 'gear' || node?.kind === 'bevel-gear')
      && field.kind === 'number'
      && field.key === 'z'
      && field.label === 'Teeth'
    ) {
      next = {
        ...field,
        key: 'teeth',
        integerRange: field.integerRange ?? { min: 6, max: 200 },
      };
    } else if (node?.kind === 'worm-wheel') {
      if (field.key === 'starts' && field.label === 'Worm starts') {
        next = { ...field, label: 'Mating worm starts' };
      } else if (field.key === 'd1' && field.label === 'Worm reference Ø') {
        next = { ...field, label: 'Mating worm Ø' };
      } else if (field.key === 'ds' && field.label === 'Spaces wider by') {
        next = { ...field, label: 'Backlash (thinner by)' };
      } else if (field.kind === 'number' && field.key === 'z' && field.label === 'Teeth') {
        next = { ...field, key: 'teeth', integerRange: field.integerRange ?? { min: 6, max: 200 } };
      }
    } else if (
      (node?.kind === 'difference' || node?.kind === 'union' || node?.kind === 'intersect')
      && field.key === 'keepTool'
      && field.label === 'Tool body'
    ) {
      // #2014: Disambiguate cad-model's `keepTool` field label (`Tool body`) from the `combineTool` body selector
      // so the Combine inspector never renders two consecutive `도구 바디` / `Tool body` rows.
      next = { ...field, label: studioT(loadStudioLocale(), 'combine.field.keepTool') };
    }
    const count = seen.get(next.key) ?? 0;
    seen.set(next.key, count + 1);
    if (count > 0) {
      return { ...next, key: `${next.key}__${count + 1}` };
    }
    return next;
  });
}

export function augmentNodeEditorFields(
  editable: readonly EditField[],
  draft: readonly ModelNode[],
  index: number,
  screwPitch: EditField | null | undefined,
  doc?: StudioDoc,
): EditField[] {
  const node = draft[index];
  editable = normalizeNodeEditorEditFields(node, editable);
  const out: EditField[] = [];
  const twoSidedExtrude =
    node?.kind === 'extrude'
    && node.made?.command === 'extrude'
    && node.made.values?.direction === 'two-sided';
  if (twoSidedExtrude) {
    const readTwoSided = (ns: readonly ModelNode[]) => {
      const cur = ns[index];
      if (!cur || cur.kind !== 'extrude') return { h1: NaN, h2: NaN, baseFrom: 0 };
      const vals = cur.made?.command === 'extrude' ? cur.made.values : undefined;
      const savedH2 = Number(vals?.h2);
      const savedFrom = Number(vals?.from);
      const totalH = typeof cur.height === 'number' ? cur.height : Number(cur.height);
      const rawFrom = typeof cur.from === 'number' ? cur.from : Number(cur.from ?? 0);
      const h2 = Number.isFinite(savedH2) && savedH2 > 0
        ? savedH2
        : Number.isFinite(rawFrom) && rawFrom < 0 ? Math.abs(rawFrom) : 4;
      const baseFrom = Number.isFinite(savedFrom) ? savedFrom : (Number.isFinite(rawFrom) ? rawFrom + h2 : 0);
      const h1 = Number.isFinite(totalH) ? Math.max(0.1, Math.round((totalH - h2) * 1e6) / 1e6) : Number(vals?.h ?? 10);
      return { h1, h2, baseFrom };
    };
    out.push({
      kind: 'choice',
      key: 'direction',
      label: 'Direction',
      options: [
        { value: 'one-side', label: 'One side' },
        { value: 'two-sided', label: 'Two-sided' },
      ],
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'extrude' && cur.made?.command === 'extrude' && cur.made.values?.direction === 'two-sided'
          ? 'two-sided'
          : 'one-side';
      },
      set: (ns, value) => ns.map((item, k) => {
        if (k !== index || item.kind !== 'extrude') return item;
        if (value === 'one-side') {
          const next = { ...item };
          delete next.made;
          return next;
        }
        const { h1, h2, baseFrom } = readTwoSided(ns);
        return {
          ...item,
          height: Math.round((h1 + h2) * 1e6) / 1e6,
          from: Math.round((baseFrom - h2) * 1e6) / 1e6,
          made: { command: 'extrude', values: { direction: 'two-sided', h: h1, h2, from: baseFrom } },
        };
      }),
    });
    out.push({
      kind: 'number',
      key: 'h1',
      label: 'Distance 1',
      unit: 'mm',
      get: ns => readTwoSided(ns).h1,
      set: (ns, v) => ns.map((item, k) => {
        if (k !== index || item.kind !== 'extrude') return item;
        const { h2, baseFrom } = readTwoSided(ns);
        const nextH1 = Math.max(0.1, v);
        return {
          ...item,
          height: Math.round((nextH1 + h2) * 1e6) / 1e6,
          from: Math.round((baseFrom - h2) * 1e6) / 1e6,
          made: { command: 'extrude', values: { direction: 'two-sided', h: nextH1, h2, from: baseFrom } },
        };
      }),
    });
    out.push({
      kind: 'number',
      key: 'h2',
      label: 'Distance 2',
      unit: 'mm',
      get: ns => readTwoSided(ns).h2,
      set: (ns, v) => ns.map((item, k) => {
        if (k !== index || item.kind !== 'extrude') return item;
        const { h1, baseFrom } = readTwoSided(ns);
        const nextH2 = Math.max(0.1, v);
        return {
          ...item,
          height: Math.round((h1 + nextH2) * 1e6) / 1e6,
          from: Math.round((baseFrom - nextH2) * 1e6) / 1e6,
          made: { command: 'extrude', values: { direction: 'two-sided', h: h1, h2: nextH2, from: baseFrom } },
        };
      }),
    });
  }
  const isCardinalMirrorSeparate =
    node?.kind === 'mirror'
    && 'made' in node
    && node.made?.command === 'mirror'
    && node.made.values?.result === 'separate';
  const mirrorSpan = isCardinalMirrorSeparate ? null : findMirrorRecipeSpan(draft, index);
  if (mirrorSpan) {
    const planeOptions = [
      { value: 'yz', label: 'YZ (across X)' },
      { value: 'xz', label: 'XZ (across Y)' },
      { value: 'xy', label: 'XY (across Z)' },
    ];
    out.push({
      kind: 'choice',
      key: 'mirrorPlane',
      label: 'Plane',
      options: planeOptions,
      get: ns => {
        const m = ns[mirrorSpan.mirrorIdx];
        return resolveMirrorPlaneKey(m?.kind === 'mirror' ? m.plane : undefined);
      },
      set: (ns, value) => {
        const nextPlane: MirrorPlaneKey = value === 'yz' || value === 'xy' ? value : 'xz';
        const at = readMirrorPlaneAt(ns, mirrorSpan);
        return ns.map((item, k) => {
          if (k === mirrorSpan.mirrorIdx && item.kind === 'mirror') {
            return { ...item, plane: nextPlane };
          }
          if (mirrorSpan.kind === 'group3' && k === mirrorSpan.preIdx && item.kind === 'translate') {
            return { ...item, offset: mirrorShiftVector(nextPlane, -at) };
          }
          if (mirrorSpan.kind === 'group3' && k === mirrorSpan.postIdx && item.kind === 'translate') {
            return {
              ...item,
              offset: mirrorShiftVector(nextPlane, at),
              ...(item.made ? { made: { ...item.made, values: { ...(item.made.values ?? {}), plane: nextPlane, at } } } : {}),
            };
          }
          return item;
        });
      },
    });
    if (mirrorSpan.kind === 'group3' && mirrorSpan.preIdx !== null && mirrorSpan.postIdx !== null) {
      out.push({
        kind: 'number',
        key: 'mirrorAt',
        label: 'Plane at',
        unit: 'mm',
        get: ns => readMirrorPlaneAt(ns, mirrorSpan),
        set: (ns, nextAt) => {
          const m = ns[mirrorSpan.mirrorIdx];
          const plane = resolveMirrorPlaneKey(m?.kind === 'mirror' ? m.plane : undefined);
          return ns.map((item, k) => {
            if (k === mirrorSpan.preIdx && item.kind === 'translate') {
              return { ...item, offset: mirrorShiftVector(plane, -nextAt) };
            }
            if (k === mirrorSpan.postIdx && item.kind === 'translate') {
              return {
                ...item,
                offset: mirrorShiftVector(plane, nextAt),
                ...(item.made ? { made: { ...item.made, values: { ...(item.made.values ?? {}), plane, at: nextAt } } } : {}),
              };
            }
            return item;
          });
        },
      });
    }
    out.push({
      kind: 'choice',
      key: 'mirrorKeep',
      label: 'Result',
      options: [...MIRROR_RESULT_OPTIONS],
      get: ns => {
        const m = ns[mirrorSpan.mirrorIdx];
        if (m?.kind === 'mirror' && 'made' in m && m.made?.values?.result === 'separate') return 'separate';
        return m?.kind === 'mirror' && m.keep === false ? 'reflected' : 'combined';
      },
      set: (ns, value) => {
        const nextResult = value === 'separate' ? 'separate' : value === 'reflected' ? 'reflected' : 'combined';
        if (nextResult === 'separate' && doc) {
          const m = ns[mirrorSpan.mirrorIdx];
          const plane = resolveMirrorPlaneKey(m?.kind === 'mirror' ? m.plane : undefined);
          const at = readMirrorPlaneAt(ns, mirrorSpan);
          return applyMirrorEditToDoc({ ...doc, nodes: [...ns] }, index, { plane, at, result: 'separate' }).nodes;
        }
        return ns.map((item, k) => {
          if (k !== mirrorSpan.mirrorIdx || item.kind !== 'mirror') return item;
          if (nextResult === 'reflected') return { ...item, keep: false };
          const next = { ...item };
          delete next.keep;
          return next;
        });
      },
    });
    return out;
  }
  if (node?.kind === 'union' || node?.kind === 'intersect' || node?.kind === 'difference') {
    const readPair = (cur: ModelNode | undefined) => {
      if (cur?.kind === 'difference') return { target: cur.parent, tool: cur.tool };
      if (cur?.kind === 'union' || cur?.kind === 'intersect') return { target: cur.left, tool: cur.right };
      return null;
    };
    const buildCandidateOptions = (ns: readonly ModelNode[], currentNodeIdx: number) => {
      const pair = readPair(ns[currentNodeIdx]);
      const mustInclude = new Set<number>();
      if (pair) {
        mustInclude.add(pair.target.node);
        mustInclude.add(pair.tool.node);
      }
      const opts: { value: string; label: string }[] = [];
      for (let i = 0; i < currentNodeIdx; i++) {
        const cand = ns[i];
        if (!cand) continue;
        if (!mustInclude.has(i) && !isUpstreamBodyCandidate(cand)) continue;
        const docForName: StudioDoc | undefined = doc ? { ...doc, nodes: [...ns] } : undefined;
        let lbl: string = resolveAncestralNamedPartLabel(docForName, i) ?? cand.kind;
        if (lbl === cand.kind) {
          try { lbl = featureLabel(cand, i, ns); } catch { /* fallback to kind */ }
        }
        opts.push({ value: String(i), label: formatTreeFeatureLabel(lbl, loadStudioLocale()) });
      }
      return opts;
    };
    const bodyOptions = buildCandidateOptions(draft, index);
    const combineLocale = loadStudioLocale();
    out.push({
      kind: 'choice',
      key: 'combineOp',
      label: studioT(combineLocale, 'combine.field.op'),
      options: [
        { value: 'union', label: studioT(combineLocale, 'combine.op.union') },
        { value: 'difference', label: studioT(combineLocale, 'combine.op.difference') },
        { value: 'intersect', label: studioT(combineLocale, 'combine.op.intersect') },
      ],
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'difference' || cur?.kind === 'intersect' || cur?.kind === 'union' ? cur.kind : 'union';
      },
      set: (ns, nextOp) => ns.map((item, k) => {
        if (k !== index) return item;
        const pair = readPair(item);
        if (!pair) return item;
        const prevKeepTool = Boolean(
          (item.kind === 'difference' || item.kind === 'intersect') && item.keepTool,
        ) || Boolean((item as { _preservedKeepTool?: boolean })._preservedKeepTool);
        const base: Record<string, unknown> = { ...item };
        delete base.left;
        delete base.right;
        delete base.parent;
        delete base.tool;
        delete base.keepTool;
        delete base.offset;
        delete base._preservedKeepTool;
        if (nextOp === 'difference') {
          const prevKeep = prevKeepTool ? { keepTool: true as const } : {};
          const prevOffset = item.kind === 'difference' && item.offset !== undefined ? { offset: item.offset } : {};
          return { ...base, kind: 'difference', parent: pair.target, tool: pair.tool, ...prevKeep, ...prevOffset } as ModelNode;
        }
        if (nextOp === 'intersect') {
          const prevKeep = prevKeepTool ? { keepTool: true as const } : {};
          return { ...base, kind: 'intersect', left: pair.target, right: pair.tool, ...prevKeep } as ModelNode;
        }
        return {
          ...base,
          kind: 'union',
          left: pair.target,
          right: pair.tool,
          ...(prevKeepTool ? { _preservedKeepTool: true } : {}),
        } as ModelNode;
      }),
    });
    if (bodyOptions.length >= 2) {
      out.push({
        kind: 'choice',
        key: 'combineTarget',
        label: studioT(combineLocale, 'combine.field.target'),
        options: bodyOptions,
        get: ns => {
          const pair = readPair(ns[index]);
          return pair ? String(pair.target.node) : '';
        },
        set: (ns, rawVal) => {
          const nextIdx = Number(rawVal);
          if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= index) return [...ns];
          return ns.map((item, k) => {
            if (k !== index) return item;
            const pair = readPair(item);
            if (!pair || pair.target.node === nextIdx) return item;
            const swapped = pair.tool.node === nextIdx;
            const nextTarget = swapped ? pair.tool : { ...pair.target, node: nextIdx };
            const nextTool = swapped ? pair.target : pair.tool;
            if (item.kind === 'difference') return { ...item, parent: nextTarget, tool: nextTool };
            if (item.kind === 'union' || item.kind === 'intersect') return { ...item, left: nextTarget, right: nextTool };
            return item;
          });
        },
      });
      out.push({
        kind: 'choice',
        key: 'combineTool',
        label: studioT(combineLocale, 'combine.field.tool'),
        options: bodyOptions,
        get: ns => {
          const pair = readPair(ns[index]);
          return pair ? String(pair.tool.node) : '';
        },
        set: (ns, rawVal) => {
          const nextIdx = Number(rawVal);
          if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= index) return [...ns];
          return ns.map((item, k) => {
            if (k !== index) return item;
            const pair = readPair(item);
            if (!pair || pair.tool.node === nextIdx) return item;
            const swapped = pair.target.node === nextIdx;
            const nextTarget = swapped ? pair.tool : pair.target;
            const nextTool = swapped ? pair.target : { ...pair.tool, node: nextIdx };
            if (item.kind === 'difference') return { ...item, parent: nextTarget, tool: nextTool };
            if (item.kind === 'union' || item.kind === 'intersect') return { ...item, left: nextTarget, right: nextTool };
            return item;
          });
        },
      });
    }
    if (node.kind === 'union' || node.kind === 'difference' || node.kind === 'intersect') {
      if (!editable.some(f => f.key === 'keepTool')) {
        const uiLocale = loadStudioLocale();
        out.push({
          kind: 'choice',
          key: 'combineKeepTool',
          label: studioT(uiLocale, 'combine.field.keepTool'),
          options: [
            { value: 'no', label: studioT(uiLocale, 'combine.keepTool.no') },
            { value: 'yes', label: studioT(uiLocale, 'combine.keepTool.yes') },
          ],
          get: ns => {
            const cur = ns[index];
            return cur && (cur.kind === 'union' || cur.kind === 'difference' || cur.kind === 'intersect') && (cur as { keepTool?: boolean }).keepTool ? 'yes' : 'no';
          },
          set: (ns, value) => ns.map((item, k) => {
            if (k !== index || (item.kind !== 'union' && item.kind !== 'difference' && item.kind !== 'intersect')) return item;
            if (value === 'yes') return { ...item, keepTool: true } as ModelNode;
            const next = { ...item } as Record<string, unknown>;
            delete next.keepTool;
            return next as ModelNode;
          }),
        });
      }
      if (node.kind === 'difference' && !editable.some(f => f.key === 'offset')) {
        out.push({
          kind: 'number',
          key: 'offset',
          label: studioT(combineLocale, 'combine.field.clearanceOffset'),
          unit: 'mm',
          get: ns => {
            const cur = ns[index];
            if (cur?.kind !== 'difference') return NaN;
            return cur.offset !== undefined ? dimNumber(cur.offset, undefined) : 0;
          },
          set: (ns, v) => ns.map((item, k) => {
            if (k !== index || item.kind !== 'difference') return item;
            if (Number.isFinite(v) && v > 0) return { ...item, offset: v };
            const next = { ...item };
            delete next.offset;
            return next;
          }),
        });
      }
    }
  }
  if (node?.kind === 'scale') {
    const isNonUniform = node.scaleX !== undefined || node.scaleY !== undefined || node.scaleZ !== undefined;
    out.push({
      kind: 'choice',
      key: 'scaleMode',
      label: 'Scale type',
      options: [
        { value: 'uniform', label: 'Uniform' },
        { value: 'non-uniform', label: 'Non-uniform (X / Y / Z)' },
      ],
      get: ns => {
        const cur = ns[index];
        if (cur?.kind !== 'scale') return 'uniform';
        return cur.scaleX !== undefined || cur.scaleY !== undefined || cur.scaleZ !== undefined ? 'non-uniform' : 'uniform';
      },
      set: (ns, value) => ns.map((item, k) => {
        if (k !== index || item.kind !== 'scale') return item;
        if (value === 'non-uniform') {
          const base = Number.isFinite(item.factor) && item.factor > 0 ? item.factor : 1;
          return {
            ...item,
            scaleX: item.scaleX ?? base,
            scaleY: item.scaleY ?? base,
            scaleZ: item.scaleZ ?? base,
          };
        }
        const next = { ...item, factor: item.scaleX ?? item.factor ?? 1 };
        delete next.scaleX;
        delete next.scaleY;
        delete next.scaleZ;
        return next;
      }),
    });
    if (isNonUniform) {
      const axisDefs: readonly { key: 'sx' | 'sy' | 'sz'; label: string; prop: 'scaleX' | 'scaleY' | 'scaleZ' }[] = [
        { key: 'sx', label: 'Scale X', prop: 'scaleX' },
        { key: 'sy', label: 'Scale Y', prop: 'scaleY' },
        { key: 'sz', label: 'Scale Z', prop: 'scaleZ' },
      ];
      for (const axisDef of axisDefs) {
        if (!editable.some(f => f.key === axisDef.key)) {
          out.push({
            kind: 'number',
            key: axisDef.key,
            label: axisDef.label,
            get: ns => {
              const cur = ns[index];
              return cur?.kind === 'scale' ? (cur[axisDef.prop] ?? cur.factor ?? 1) : NaN;
            },
            set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'scale' ? { ...item, [axisDef.prop]: v } : item)),
          });
        }
      }
    }
  }
  if (node?.kind === 'surface-loft' && Array.isArray(node.sections) && node.sections.length >= 2) {
    const locale = loadStudioLocale();
    const sketchOptions: { value: string; label: string }[] = [];
    for (let i = 0; i < index; i++) {
      const cand = draft[i];
      if (cand?.kind !== 'sketch' && cand?.kind !== 'driven-sketch') continue;
      let lbl = `Sketch ${i + 1}`;
      try { lbl = featureLabel(cand, i, draft); } catch { /* fallback */ }
      sketchOptions.push({ value: String(i), label: `#${i + 1} ${formatTreeFeatureLabel(lbl, locale)}` });
    }
    if (sketchOptions.length >= 2) {
      node.sections.forEach((_, secPos) => {
        out.push({
          kind: 'choice',
          key: `surfaceLoftSection${secPos}`,
          label: studioT(locale, 'nodeEditor.surfaceLoftSection', { index: secPos + 1 }),
          options: sketchOptions,
          get: ns => {
            const cur = ns[index];
            return cur?.kind === 'surface-loft' && Number.isInteger(cur.sections[secPos])
              ? String(cur.sections[secPos])
              : '';
          },
          set: (ns, rawVal) => {
            const nextIdx = Number(rawVal);
            if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= index) return [...ns];
            return ns.map((item, k) => {
              if (k !== index || item.kind !== 'surface-loft') return item;
              const prev = item.sections[secPos];
              if (prev === nextIdx) return item;
              const nextSections = [...item.sections];
              const existingPos = nextSections.indexOf(nextIdx);
              if (existingPos >= 0 && existingPos !== secPos) {
                nextSections[existingPos] = prev;
              }
              nextSections[secPos] = nextIdx;
              return { ...item, sections: nextSections };
            });
          },
        });
      });
    }
    out.push({
      kind: 'choice',
      key: 'surfaceLoftOrder',
      label: studioT(locale, 'nodeEditor.surfaceLoftOrder'),
      options: [
        { value: 'forward', label: studioT(locale, 'nodeEditor.surfaceLoftOrderForward') },
        { value: 'reverse', label: studioT(locale, 'nodeEditor.surfaceLoftOrderReverse') },
      ],
      get: () => 'forward',
      set: (ns, val) => {
        if (val !== 'reverse') return [...ns];
        return ns.map((item, k) =>
          k === index && item.kind === 'surface-loft'
            ? { ...item, sections: [...item.sections].reverse() }
            : item,
        );
      },
    });
    for (const f of editable) {
      if (!out.some(existing => existing.key === f.key)) out.push(f);
    }
    return out;
  }
  if (node?.kind === 'rib') {
    const RIB_ENGAGEMENT = 1;
    const readRib = (ns: readonly ModelNode[]) => {
      const cur = ns[index];
      if (!cur || cur.kind !== 'rib') return null;
      const min = cur.min.map(Number) as [number, number, number];
      const max = cur.max.map(Number) as [number, number, number];
      if (![...min, ...max].every(Number.isFinite)) return null;
      const sigEntry = 'sigs' in cur && cur.sigs && typeof cur.sigs === 'object'
        ? Object.values(cur.sigs as Record<string, { p?: readonly number[]; d?: readonly number[] }>)[0]
        : undefined;
      const sigSign = sigEntry?.d && typeof sigEntry.d[2] === 'number' && sigEntry.d[2] < 0 ? -1 : 1;
      const z = sigEntry?.p && typeof sigEntry.p[2] === 'number' && Number.isFinite(sigEntry.p[2])
        ? sigEntry.p[2]
        : (sigSign > 0 ? min[2] + RIB_ENGAGEMENT : max[2] - RIB_ENGAGEMENT);
      const length = Math.max(0.1, Math.round((max[0] - min[0]) * 1e4) / 1e4);
      const width = Math.max(0.1, Math.round((max[1] - min[1]) * 1e4) / 1e4);
      const height = Math.max(0.1, Math.round((sigSign > 0 ? max[2] - z : z - min[2]) * 1e4) / 1e4);
      const x = Math.round(((min[0] + max[0]) / 2) * 1e4) / 1e4;
      const y = Math.round(((min[1] + max[1]) / 2) * 1e4) / 1e4;
      return { length, width, height, x, y, z, sign: sigSign as 1 | -1 };
    };
    const updateRib = (
      ns: readonly ModelNode[],
      patch: Partial<{ length: number; width: number; height: number; x: number; y: number; sign: 1 | -1 }>,
    ): ModelNode[] => {
      const state = readRib(ns);
      if (!state) return [...ns];
      const length = Math.max(0.1, patch.length ?? state.length);
      const width = Math.max(0.1, patch.width ?? state.width);
      const height = Math.max(0.1, patch.height ?? state.height);
      const x = patch.x ?? state.x;
      const y = patch.y ?? state.y;
      const s = patch.sign ?? state.sign;
      const z = state.z;
      const nextMin: [number, number, number] = [
        Math.round((x - length / 2) * 1e4) / 1e4,
        Math.round((y - width / 2) * 1e4) / 1e4,
        Math.round((z - (s > 0 ? RIB_ENGAGEMENT : height)) * 1e4) / 1e4,
      ];
      const nextMax: [number, number, number] = [
        Math.round((x + length / 2) * 1e4) / 1e4,
        Math.round((y + width / 2) * 1e4) / 1e4,
        Math.round((z + (s > 0 ? height : RIB_ENGAGEMENT)) * 1e4) / 1e4,
      ];
      return ns.map((item, k) => {
        if (k !== index || item.kind !== 'rib') return item;
        const next = { ...item, min: nextMin, max: nextMax } as Record<string, unknown>;
        if (patch.sign !== undefined && patch.sign !== state.sign) {
          delete next.sigs;
        }
        return next as unknown as ModelNode;
      });
    };
    out.push(
      { kind: 'number', key: 'length', label: 'Length', unit: 'mm', get: ns => readRib(ns)?.length ?? NaN, set: (ns, v) => updateRib(ns, { length: v }) },
      { kind: 'number', key: 'width', label: 'Width', unit: 'mm', get: ns => readRib(ns)?.width ?? NaN, set: (ns, v) => updateRib(ns, { width: v }) },
      { kind: 'number', key: 'height', label: 'Protrusion', unit: 'mm', get: ns => readRib(ns)?.height ?? NaN, set: (ns, v) => updateRib(ns, { height: v }) },
      { kind: 'number', key: 'x', label: 'Centre X', unit: 'mm', get: ns => readRib(ns)?.x ?? NaN, set: (ns, v) => updateRib(ns, { x: v }) },
      { kind: 'number', key: 'y', label: 'Centre Y', unit: 'mm', get: ns => readRib(ns)?.y ?? NaN, set: (ns, v) => updateRib(ns, { y: v }) },
      {
        kind: 'choice',
        key: 'flip',
        label: 'Direction',
        options: [
          { value: 'top', label: 'Top · +Z' },
          { value: 'bottom', label: 'Bottom · −Z' },
        ],
        get: ns => (readRib(ns)?.sign === -1 ? 'bottom' : 'top'),
        set: (ns, v) => updateRib(ns, { sign: v === 'bottom' ? -1 : 1 }),
      },
    );
  }
  const cardinalMirrorSeparate =
    node?.kind === 'mirror'
    && 'made' in node
    && node.made?.command === 'mirror'
    && node.made.values?.result === 'separate';
  if (cardinalMirrorSeparate) {
    const readMirrorSep = (ns: readonly ModelNode[]) => {
      const cur = ns[index];
      if (!cur || cur.kind !== 'mirror') return { plane: 'yz' as 'yz' | 'xz' | 'xy', at: 0 };
      const madeVals = 'made' in cur ? cur.made?.values : undefined;
      const pRaw = String(madeVals?.plane ?? (typeof cur.plane === 'string' ? cur.plane : 'yz'));
      const plane = (pRaw === 'xz' || pRaw === 'xy' ? pRaw : 'yz') as 'yz' | 'xz' | 'xy';
      const axis = plane === 'yz' ? 0 : plane === 'xz' ? 1 : 2;
      const atFromPlane = cur.plane && typeof cur.plane === 'object' ? Number(cur.plane.origin?.[axis]) : 0;
      const atRaw = Number(madeVals?.at ?? atFromPlane);
      return { plane, at: Number.isFinite(atRaw) ? atRaw : 0 };
    };
    const writeMirrorSep = (ns: readonly ModelNode[], nextPlane: 'yz' | 'xz' | 'xy', nextAt: number): ModelNode[] => {
      const axis = nextPlane === 'yz' ? 0 : nextPlane === 'xz' ? 1 : 2;
      const origin: [number, number, number] = [0, 0, 0];
      const normal: [number, number, number] = [0, 0, 0];
      origin[axis] = nextAt;
      normal[axis] = 1;
      return ns.map((item, k) => {
        if (k !== index || item.kind !== 'mirror') return item;
        const prevMade = 'made' in item ? item.made : undefined;
        return {
          ...item,
          plane: nextAt === 0 ? nextPlane : { origin, normal },
          ...(prevMade ? { made: { ...prevMade, values: { ...prevMade.values, plane: nextPlane, at: nextAt, result: 'separate' } } } : {}),
        };
      });
    };
    out.push(
      {
        kind: 'choice',
        key: 'plane',
        label: 'Plane',
        options: [...MIRROR_PLANE_OPTIONS],
        get: ns => readMirrorSep(ns).plane,
        set: (ns, v) => {
          const nextPlane = (v === 'xz' || v === 'xy' ? v : 'yz') as 'yz' | 'xz' | 'xy';
          return writeMirrorSep(ns, nextPlane, readMirrorSep(ns).at);
        },
      },
      {
        kind: 'number',
        key: 'at',
        label: 'Plane at',
        unit: 'mm',
        get: ns => readMirrorSep(ns).at,
        set: (ns, v) => writeMirrorSep(ns, readMirrorSep(ns).plane, v),
      },
      {
        kind: 'choice',
        key: 'result',
        label: 'Result',
        options: [...MIRROR_RESULT_OPTIONS],
        get: ns => {
          const cur = ns[index];
          if (cur?.kind === 'mirror') {
            if ('made' in cur && cur.made?.values?.result === 'separate') return 'separate';
            return cur.keep === false ? 'reflected' : 'combined';
          }
          return 'separate';
        },
        set: (ns, v) => {
          const nextResult = v === 'combined' ? 'combined' : v === 'reflected' ? 'reflected' : 'separate';
          const { plane, at } = readMirrorSep(ns);
          if (doc) {
            return applyMirrorEditToDoc({ ...doc, nodes: [...ns] }, index, { plane, at, result: nextResult }).nodes;
          }
          return writeMirrorSep(ns, plane, at);
        },
      },
    );
  }
  const loftGuideFields = node?.kind === 'loft' ? buildLoftHistoryGuideFields(draft, index, doc) : [];
  for (const field of editable) {
    if (loftGuideFields.length > 0 && field.key === 'loftGuide') {
      continue;
    }
    if (cardinalMirrorSeparate && (field.key === 'plane' || field.key === 'n0' || field.key === 'n1' || field.key === 'n2')) {
      continue;
    }
    if (twoSidedExtrude && (field.key === 'h' || field.key === 'from')) {
      continue;
    }
    if (node?.kind === 'scale') {
      const isNonUniform = node.scaleX !== undefined || node.scaleY !== undefined || node.scaleZ !== undefined;
      if (isNonUniform && field.key === 'k') continue;
      if (!isNonUniform && (field.key === 'kx' || field.key === 'ky' || field.key === 'kz' || field.key === 'sx' || field.key === 'sy' || field.key === 'sz')) continue;
    }
    if (node?.kind === 'carve-views' && field.kind === 'number' && field.key === 'softFilletRadius') {
      out.push({ ...field, integerRange: undefined });
      continue;
    }
    // #1540: `surface-sweep` endScale is a continuous ratio in [0.05, 20], not an integer range.
    if (node?.kind === 'surface-sweep' && field.kind === 'number' && field.key === 'endScale') {
      out.push({ ...field, integerRange: undefined });
      continue;
    }
    if (node?.kind === 'circular-pattern' && field.kind === 'number' && field.key === 'count') {
      out.push({ ...field, integerRange: { min: 2, max: 64 } });
      continue;
    }
    if ((node?.kind === 'linear-pattern' || node?.kind === 'linear-span-pattern') && field.kind === 'number' && field.key === 'count') {
      out.push({ ...field, integerRange: { min: 2, max: 24 } });
      continue;
    }
    // Unify Box primitive Z-axis height label across creation, inspector, and re-edit (#1604).
    if (node?.kind === 'extrude' && node.made?.command === 'box' && field.key === 'h') {
      out.push({ ...field, label: 'Height Z' });
      continue;
    }
    // Unify Thicken side/direction label and choice text between creation ('Direction' / 'Along the normal') and re-edit (#1563, #1884).
    if (node?.kind === 'thicken' && field.key === 'side') {
      if (field.kind === 'choice') {
        const normalizedOptions = field.options.map(opt => (opt.value === 'normal' && opt.label === 'Normal' ? { ...opt, label: 'Along the normal' } : opt));
        out.push({ ...field, label: 'Direction', options: normalizedOptions });
      } else {
        out.push({ ...field, label: 'Direction' });
      }
      continue;
    }
    out.push(screwPitch && field.key === smoothLoftHeightKey ? screwPitch : field);
    if (node?.kind === 'draft' && node.angle2 !== undefined && field.key === 'deg' && !editable.some(f => f.key === 'deg2')) {
      out.push({
        kind: 'number',
        key: 'deg2',
        label: 'Angle 2',
        unit: '°',
        get: ns => (ns[index]?.kind === 'draft' ? (ns[index].angle2 ?? 0) : NaN),
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'draft' ? { ...item, angle2: v } : item)),
      });
    }
  }
  if (loftGuideFields.length > 0) {
    out.push(...loftGuideFields);
  }
  // #1884: Expose Extend Surface boundary side ('u-max' | 'u-min' | 'v-max' | 'v-min') during re-edit when no explicit edges were picked.
  if (node?.kind === 'extend-surface' && !node.edges?.length && !out.some(f => f.key === 'side')) {
    out.push({
      kind: 'choice',
      key: 'side',
      label: 'Boundary side (if no edges)',
      options: [
        { value: 'u-max', label: 'U max' },
        { value: 'u-min', label: 'U min' },
        { value: 'v-max', label: 'V max' },
        { value: 'v-min', label: 'V min' },
      ],
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'extend-surface' ? (cur.side ?? 'u-max') : 'u-max';
      },
      set: (ns, val) => ns.map((item, k) => (
        k === index && item.kind === 'extend-surface'
          ? { ...item, side: (val === 'u-min' || val === 'v-max' || val === 'v-min' ? val : 'u-max') }
          : item
      )),
    });
  }
  // #1600: Allow re-editing the pull direction on `split-face` features (syncing paired cylinder half-splits).
  if (node?.kind === 'split-face' && Array.isArray(node.pull) && !out.some(f => f.key === 'pullAxis')) {
    const readAxis = (pull: readonly number[] | undefined): string => {
      if (!pull || pull.length < 3) return 'z';
      const [px, py, pz] = pull;
      const ax = Math.abs(px), ay = Math.abs(py), az = Math.abs(pz);
      if (ax >= ay && ax >= az) return px < 0 ? '-x' : 'x';
      if (ay >= ax && ay >= az) return py < 0 ? '-y' : 'y';
      return pz < 0 ? '-z' : 'z';
    };
    const axisToVec = (axis: string): [number, number, number] => (
      axis === 'x' ? [1, 0, 0]
      : axis === '-x' ? [-1, 0, 0]
      : axis === 'y' ? [0, 1, 0]
      : axis === '-y' ? [0, -1, 0]
      : axis === '-z' ? [0, 0, -1]
      : [0, 0, 1]
    );
    out.push({
      kind: 'choice',
      key: 'pullAxis',
      label: 'Pull direction',
      options: [
        { value: 'z', label: '+Z' },
        { value: '-z', label: '-Z' },
        { value: 'x', label: '+X' },
        { value: '-x', label: '-X' },
        { value: 'y', label: '+Y' },
        { value: '-y', label: '-Y' },
      ],
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'split-face' ? readAxis(cur.pull) : 'z';
      },
      set: (ns, val) => {
        const vec = axisToVec(val);
        const siblingIndices = new Set<number>([index]);
        const cur = ns[index];
        if (cur?.kind === 'split-face') {
          const prev = ns[index - 1];
          const nextNode = ns[index + 1];
          if (prev?.kind === 'split-face' && cur.parent?.node === index - 1) siblingIndices.add(index - 1);
          if (nextNode?.kind === 'split-face' && nextNode.parent?.node === index) siblingIndices.add(index + 1);
        }
        return ns.map((item, k) => (siblingIndices.has(k) && item.kind === 'split-face' ? { ...item, pull: vec } : item));
      },
    });
  }
  // #1393: Expose UV position fields on Snap-Fit and Mounting Boss history re-edit to match creation HUD.
  if (node?.kind === 'snap-fit' && !out.some(f => f.key === 'x')) {
    out.push(
      {
        kind: 'number',
        key: 'x',
        label: 'Position U',
        unit: 'mm',
        get: ns => (ns[index]?.kind === 'snap-fit' ? Number(ns[index].position?.[0] ?? 0) : NaN),
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'snap-fit'
          ? { ...item, position: [v, Number(item.position?.[1] ?? 0)] as [number, number] }
          : item)),
      },
      {
        kind: 'number',
        key: 'y',
        label: 'Position V',
        unit: 'mm',
        get: ns => (ns[index]?.kind === 'snap-fit' ? Number(ns[index].position?.[1] ?? 0) : NaN),
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'snap-fit'
          ? { ...item, position: [Number(item.position?.[0] ?? 0), v] as [number, number] }
          : item)),
      },
    );
  }
  if (node?.kind === 'mounting-boss' && !out.some(f => f.key === 'x')) {
    out.push(
      {
        kind: 'number',
        key: 'x',
        label: 'Centre U',
        unit: 'mm',
        get: ns => (ns[index]?.kind === 'mounting-boss' ? Number(ns[index].center?.[0] ?? 0) : NaN),
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'mounting-boss'
          ? { ...item, center: [v, Number(item.center?.[1] ?? 0)] as [number, number] }
          : item)),
      },
      {
        kind: 'number',
        key: 'y',
        label: 'Centre V',
        unit: 'mm',
        get: ns => (ns[index]?.kind === 'mounting-boss' ? Number(ns[index].center?.[1] ?? 0) : NaN),
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'mounting-boss'
          ? { ...item, center: [Number(item.center?.[0] ?? 0), v] as [number, number] }
          : item)),
      },
    );
  }
  // #1982: Expose Vent boundary shape and UV center fields during history re-edit to match creation HUD.
  if (node?.kind === 'vent') {
    if (!out.some(f => f.key === 'boundary')) {
      out.push({
        kind: 'choice',
        key: 'boundary',
        label: 'Boundary shape',
        options: [
          { value: 'rectangle', label: 'Rectangle' },
          { value: 'circle', label: 'Circle' },
        ],
        get: ns => (ns[index]?.kind === 'vent' ? (ns[index].boundary ?? 'rectangle') : 'rectangle'),
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'vent'
          ? { ...item, boundary: v === 'circle' ? 'circle' : 'rectangle' }
          : item)),
      });
    }
    if (!out.some(f => f.key === 'x')) {
      out.push(
        {
          kind: 'number',
          key: 'x',
          label: 'Centre U',
          unit: 'mm',
          get: ns => (ns[index]?.kind === 'vent' ? Number(ns[index].center?.[0] ?? 0) : NaN),
          set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'vent'
            ? { ...item, center: [v, Number(item.center?.[1] ?? 0)] as [number, number] }
            : item)),
        },
        {
          kind: 'number',
          key: 'y',
          label: 'Centre V',
          unit: 'mm',
          get: ns => (ns[index]?.kind === 'vent' ? Number(ns[index].center?.[1] ?? 0) : NaN),
          set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'vent'
            ? { ...item, center: [Number(item.center?.[0] ?? 0), v] as [number, number] }
            : item)),
        },
      );
    }
  }
  // #1698: Expose TPMS type, cell size, band k, and voxel size when re-editing a lattice infill mesh node.
  if (node?.kind === 'mesh' && (node.role === 'infill' || node.name === 'lattice')) {
    const made = (node as { made?: { command?: string; values?: Record<string, unknown> } }).made;
    if (made?.command === 'lattice' && made.values && !out.some(f => f.key === 'cell')) {
      const uiLocale = loadStudioLocale();
      const latticeCmd = commandById('lattice');
      const rebuildLattice = (ns: readonly ModelNode[], patch: Record<string, string | number>): ModelNode[] => {
        const cur = ns[index];
        if (!cur || cur.kind !== 'mesh' || !latticeCmd?.build) return [...ns];
        const curMade = (cur as { made?: { command?: string; values?: Record<string, unknown> } }).made;
        const baseVals = (curMade?.values ?? {}) as Record<string, unknown>;
        const nextVals = {
          kind: String(baseVals.kind ?? 'gyroid'),
          cell: Number(baseVals.cell ?? 8),
          thickness: Number(baseVals.thickness ?? 0.6),
          h: Number(baseVals.h ?? 0.5),
          ...patch,
        };
        if (!(nextVals.cell >= 2 && nextVals.thickness > 0 && nextVals.thickness < 1.5 && nextVals.h > 0)) return [...ns];
        try {
          const priorNodes = ns.slice(0, index);
          const parentDoc: StudioDoc = {
            format: 'barocss-cad-model',
            schema: 3,
            units: 'mm',
            nodes: priorNodes,
            parameters: {},
            outputs: {},
          };
          const built = latticeCmd.build(
            { doc: parentDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
            nextVals,
          );
          const rebuilt = built.nodes[built.nodes.length - 1];
          if (!rebuilt || rebuilt.kind !== 'mesh') return [...ns];
          return ns.map((item, k) => (k === index
            ? ({
                ...cur,
                blob: rebuilt.blob,
                ...(rebuilt.pieces !== undefined ? { pieces: rebuilt.pieces } : {}),
                made: { command: 'lattice', values: nextVals },
              } as ModelNode)
            : item));
        } catch {
          return [...ns];
        }
      };
      const readLatticeStr = (ns: readonly ModelNode[], key: string, fallback: string): string => {
        const cur = ns[index];
        const curMade = cur && (cur as { made?: { values?: Record<string, unknown> } }).made;
        return curMade?.values && typeof curMade.values[key] === 'string' ? String(curMade.values[key]) : fallback;
      };
      const readLatticeNum = (ns: readonly ModelNode[], key: string, fallback: number): number => {
        const cur = ns[index];
        const curMade = cur && (cur as { made?: { values?: Record<string, unknown> } }).made;
        const raw = Number(curMade?.values?.[key]);
        return Number.isFinite(raw) ? raw : fallback;
      };
      out.push(
        {
          kind: 'choice',
          key: 'kind',
          label: studioT(uiLocale, 'mesh.lattice.kind'),
          options: [
            { value: 'gyroid', label: studioT(uiLocale, 'mesh.lattice.kind.gyroid') },
            { value: 'schwarz-p', label: studioT(uiLocale, 'mesh.lattice.kind.schwarz-p') },
            { value: 'schwarz-d', label: studioT(uiLocale, 'mesh.lattice.kind.schwarz-d') },
            { value: 'lidinoid', label: studioT(uiLocale, 'mesh.lattice.kind.lidinoid') },
          ],
          get: ns => readLatticeStr(ns, 'kind', 'gyroid'),
          set: (ns, v) => rebuildLattice(ns, { kind: v }),
        },
        { kind: 'number', key: 'cell', label: studioT(uiLocale, 'mesh.lattice.cell'), unit: 'mm', get: ns => readLatticeNum(ns, 'cell', 8), set: (ns, v) => rebuildLattice(ns, { cell: v }) },
        { kind: 'number', key: 'thickness', label: studioT(uiLocale, 'mesh.lattice.bandK'), get: ns => readLatticeNum(ns, 'thickness', 0.6), set: (ns, v) => rebuildLattice(ns, { thickness: v }) },
        { kind: 'number', key: 'h', label: studioT(uiLocale, 'mesh.lattice.voxel'), unit: 'mm', get: ns => readLatticeNum(ns, 'h', 0.5), set: (ns, v) => rebuildLattice(ns, { h: v }) },
      );
    }
  }
  // #1713: Preserve Unrecognized regions (Preserve facets / Triangulate planar) during convert-mesh-to-cad re-edit.
  if (node?.kind === 'convert-mesh-to-cad' && !out.some(f => f.key === 'keepUnrecognizedFacets')) {
    const uiLocale = loadStudioLocale();
    out.push({
      kind: 'choice',
      key: 'keepUnrecognizedFacets',
      label: studioT(uiLocale, 'mesh.convert.unrecognizedRegions'),
      options: [
        { value: 'keep', label: studioT(uiLocale, 'mesh.convert.preserveFacets') },
        { value: 'planar', label: studioT(uiLocale, 'mesh.convert.triangulatePlanar') },
      ],
      get: ns => {
        const cur = ns[index];
        return cur?.kind === 'convert-mesh-to-cad' && cur.keepUnrecognizedFacets === false ? 'planar' : 'keep';
      },
      set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'convert-mesh-to-cad'
        ? { ...item, keepUnrecognizedFacets: v !== 'planar' }
        : item)),
    });
  }
  // #1395, #1698: Expose ALL 7 SubD Box creation parameters (W/D/H, divisions 1..10, center X/Y, position Z) during history re-edit.
  if (node?.kind === 'subd' && node.made?.command === 'subd-box' && node.made.values && !out.some(f => f.key === 'w')) {
    const subdBoxCmd = commandById('subd-box');
    const uiLocale = loadStudioLocale();
    const rebuildSubdBox = (ns: readonly ModelNode[], patch: Record<string, number>): ModelNode[] => {
      const cur = ns[index];
      if (!cur || cur.kind !== 'subd' || cur.made?.command !== 'subd-box' || !subdBoxCmd?.build) return [...ns];
      const baseVals = (cur.made.values && typeof cur.made.values === 'object' ? cur.made.values : {}) as Record<string, unknown>;
      const nextVals = {
        w: Number(baseVals.w ?? 30),
        d: Number(baseVals.d ?? 20),
        h: Number(baseVals.h ?? 16),
        n: Math.max(1, Math.min(10, Math.round(Number(baseVals.n ?? 3)))),
        x: Number(baseVals.x ?? 0),
        y: Number(baseVals.y ?? 0),
        z: Number(baseVals.z ?? 0),
        ...patch,
      };
      if (!(nextVals.w > 0 && nextVals.d > 0 && nextVals.h > 0 && nextVals.n >= 1 && nextVals.n <= 10)) return [...ns];
      try {
        const stubDoc: StudioDoc = {
          format: 'barocss-cad-model',
          schema: 3,
          units: 'mm',
          nodes: ns.slice(0, index),
          parameters: {},
          outputs: {},
        };
        const built = subdBoxCmd.build(
          { doc: stubDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
          nextVals,
        );
        const rebuilt = built.nodes[index];
        if (!rebuilt || rebuilt.kind !== 'subd') return [...ns];
        return ns.map((item, k) => (k === index
          ? {
              ...cur,
              cage: rebuilt.cage,
              made: { ...cur.made!, values: nextVals },
            }
          : item));
      } catch {
        return [...ns];
      }
    };
    const readSubdBoxVal = (ns: readonly ModelNode[], key: string, fallback: number): number => {
      const cur = ns[index];
      if (!cur || cur.kind !== 'subd' || !cur.made?.values || typeof cur.made.values !== 'object') return fallback;
      const raw = Number((cur.made.values as Record<string, unknown>)[key]);
      return Number.isFinite(raw) ? raw : fallback;
    };
    out.push(
      { kind: 'number', key: 'w', label: 'Width', unit: 'mm', get: ns => readSubdBoxVal(ns, 'w', 30), set: (ns, v) => rebuildSubdBox(ns, { w: v }) },
      { kind: 'number', key: 'd', label: 'Depth', unit: 'mm', get: ns => readSubdBoxVal(ns, 'd', 20), set: (ns, v) => rebuildSubdBox(ns, { d: v }) },
      { kind: 'number', key: 'h', label: 'Height', unit: 'mm', get: ns => readSubdBoxVal(ns, 'h', 16), set: (ns, v) => rebuildSubdBox(ns, { h: v }) },
      { kind: 'number', key: 'n', label: 'Divisions', integerRange: { min: 1, max: 10 }, get: ns => readSubdBoxVal(ns, 'n', 3), set: (ns, v) => rebuildSubdBox(ns, { n: Math.round(v) }) },
      { kind: 'number', key: 'x', label: studioT(uiLocale, 'subd.field.centerX'), unit: 'mm', get: ns => readSubdBoxVal(ns, 'x', 0), set: (ns, v) => rebuildSubdBox(ns, { x: v }) },
      { kind: 'number', key: 'y', label: studioT(uiLocale, 'subd.field.centerY'), unit: 'mm', get: ns => readSubdBoxVal(ns, 'y', 0), set: (ns, v) => rebuildSubdBox(ns, { y: v }) },
      { kind: 'number', key: 'z', label: studioT(uiLocale, 'subd.field.positionZ'), unit: 'mm', get: ns => readSubdBoxVal(ns, 'z', 0), set: (ns, v) => rebuildSubdBox(ns, { z: v }) },
    );
  }
  if (node?.kind === 'bevel-gear') {
    if (!editable.some(f => f.key === 'coneAngle')) {
      out.push({
        kind: 'number',
        key: 'coneAngle',
        label: 'Pitch cone angle δ',
        unit: '°',
        get: ns => {
          const cur = ns[index];
          return cur?.kind === 'bevel-gear'
            ? bevelPitchConeAngleDeg(cur.teeth, cur.mateTeeth, cur.shaftAngle ?? 90)
            : NaN;
        },
        set: (ns, v) => ns.map((item, k) => {
          if (k !== index || item.kind !== 'bevel-gear') return item;
          const nextMate = bevelMateTeethForPitchConeAngle(item.teeth, v, item.shaftAngle ?? 90);
          return { ...item, mateTeeth: nextMate };
        }),
      });
    }
  }
  if (node?.kind === 'worm-wheel') {
    if (!editable.some(f => f.key === 'x')) {
      out.push({
        kind: 'number',
        key: 'x',
        label: 'Centre X',
        unit: 'mm',
        get: ns => {
          const cur = ns[index];
          return cur?.kind === 'worm-wheel' ? (cur.center?.[0] ?? 0) : NaN;
        },
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'worm-wheel'
          ? { ...item, center: [v, item.center?.[1] ?? 0] }
          : item)),
      });
    }
    if (!editable.some(f => f.key === 'y')) {
      out.push({
        kind: 'number',
        key: 'y',
        label: 'Centre Y',
        unit: 'mm',
        get: ns => {
          const cur = ns[index];
          return cur?.kind === 'worm-wheel' ? (cur.center?.[1] ?? 0) : NaN;
        },
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'worm-wheel'
          ? { ...item, center: [item.center?.[0] ?? 0, v] }
          : item)),
      });
    }
    if (!editable.some(f => f.key === 'z')) {
      out.push({
        kind: 'number',
        key: 'z',
        label: 'At Z',
        unit: 'mm',
        get: ns => {
          const cur = ns[index];
          return cur?.kind === 'worm-wheel' ? (cur.from ?? 0) : NaN;
        },
        set: (ns, v) => ns.map((item, k) => {
          if (k !== index || item.kind !== 'worm-wheel') return item;
          if (Math.abs(v) < 1e-9) {
            const next = { ...item };
            delete next.from;
            return next;
          }
          return { ...item, from: v };
        }),
      });
    }
  }
  if (node?.kind === 'worm' && node.mesh) {
    const wheelIdx = node.mesh.gear;
    const readWormPair = (ns: readonly ModelNode[]) => {
      const curWorm = ns[index];
      const curWheel = ns[wheelIdx];
      if (!curWorm || curWorm.kind !== 'worm' || !curWheel) return null;
      const z1 = Math.max(1, Math.round(curWorm.starts || 1));
      if (curWheel.kind === 'worm-wheel') {
        const m = dimNumber(curWheel.module, doc?.parameters);
        const d1 = dimNumber(curWheel.diameter, doc?.parameters);
        const b = dimNumber(curWheel.faceWidth, doc?.parameters);
        const bore2 = curWheel.bore !== undefined ? dimNumber(curWheel.bore, doc?.parameters) : 0;
        return {
          wheelKind: 'throated' as const,
          m: Number.isFinite(m) ? m : 3,
          d1: Number.isFinite(d1) ? d1 : 44,
          hand: curWheel.hand,
          z2: curWheel.teeth,
          b: Number.isFinite(b) ? b : 20,
          bore2: Number.isFinite(bore2) ? bore2 : 0,
          x: curWheel.center?.[0] ?? 0,
          y: curWheel.center?.[1] ?? 0,
          z: curWheel.from ?? 0,
          z1,
        };
      }
      if (curWheel.kind === 'gear') {
        const mn = dimNumber(curWheel.module, doc?.parameters);
        const betaDeg = curWheel.helixAngle ?? 0;
        const betaRad = (betaDeg * Math.PI) / 180;
        const cosB = Math.cos(betaRad);
        const tanB = Math.tan(betaRad);
        const m = Number.isFinite(mn) && Math.abs(cosB) > 1e-6 ? Math.round((mn / cosB) * 1e4) / 1e4 : 3;
        const d1 = Math.abs(tanB) > 1e-6 ? Math.round(((m * z1) / tanB) * 1e4) / 1e4 : 44;
        const b = dimNumber(curWheel.faceWidth, doc?.parameters);
        const bore2 = curWheel.bore !== undefined ? dimNumber(curWheel.bore, doc?.parameters) : 0;
        return {
          wheelKind: 'cylindrical' as const,
          m,
          d1,
          hand: curWheel.hand ?? 'right',
          z2: curWheel.teeth,
          b: Number.isFinite(b) ? b : 20,
          bore2: Number.isFinite(bore2) ? bore2 : 0,
          x: curWheel.center?.[0] ?? 0,
          y: curWheel.center?.[1] ?? 0,
          z: curWheel.from ?? 0,
          z1,
        };
      }
      return null;
    };
    const updateWormWheel = (
      ns: readonly ModelNode[],
      patch: Partial<{ m: number; d1: number; hand: 'right' | 'left'; z2: number; b: number; bore2: number; x: number; y: number; z: number }>,
    ): ModelNode[] => {
      const state = readWormPair(ns);
      const curWheel = ns[wheelIdx];
      if (!state || !curWheel) return [...ns];
      const nextM = Math.max(0.2, patch.m ?? state.m);
      const nextD1 = Math.max(1, patch.d1 ?? state.d1);
      const nextHand = patch.hand ?? state.hand;
      const nextZ2 = Math.max(6, Math.round(patch.z2 ?? state.z2));
      const nextB = Math.max(0.5, patch.b ?? state.b);
      const nextBore2 = Math.max(0, patch.bore2 ?? state.bore2);
      const nextX = patch.x ?? state.x;
      const nextY = patch.y ?? state.y;
      const nextZ = patch.z ?? state.z;
      return ns.map((item, k) => {
        if (k !== wheelIdx) return item;
        if (item.kind === 'worm-wheel') {
          const next = {
            ...item,
            module: nextM,
            diameter: nextD1,
            hand: nextHand,
            teeth: nextZ2,
            faceWidth: nextB,
            center: [nextX, nextY] as [number, number],
          };
          if (nextBore2 > 0) next.bore = nextBore2;
          else delete next.bore;
          if (Math.abs(nextZ) < 1e-9) delete next.from;
          else next.from = nextZ;
          return next;
        }
        if (item.kind === 'gear') {
          const gammaRad = Math.atan((nextM * state.z1) / nextD1);
          const gammaDeg = Math.round(((gammaRad * 180) / Math.PI) * 1e6) / 1e6;
          const mn = Math.round(nextM * Math.cos(gammaRad) * 1e6) / 1e6;
          const next = {
            ...item,
            module: mn,
            teeth: nextZ2,
            faceWidth: nextB,
            helixAngle: gammaDeg,
            hand: nextHand,
            center: [nextX, nextY] as [number, number],
          };
          if (nextBore2 > 0) next.bore = nextBore2;
          else delete next.bore;
          if (Math.abs(nextZ) < 1e-9) delete next.from;
          else next.from = nextZ;
          return next;
        }
        return item;
      });
    };
    if (readWormPair(draft)) {
      out.push(
        { kind: 'number', key: 'm', label: 'Axial module', unit: 'mm', get: ns => readWormPair(ns)?.m ?? NaN, set: (ns, v) => updateWormWheel(ns, { m: v }) },
        { kind: 'number', key: 'd1', label: 'Worm reference Ø', unit: 'mm', get: ns => readWormPair(ns)?.d1 ?? NaN, set: (ns, v) => updateWormWheel(ns, { d1: v }) },
        {
          kind: 'choice',
          key: 'hand',
          label: 'Hand',
          options: [
            { value: 'right', label: 'Right' },
            { value: 'left', label: 'Left' },
          ],
          get: ns => readWormPair(ns)?.hand ?? 'right',
          set: (ns, v) => updateWormWheel(ns, { hand: v === 'left' ? 'left' : 'right' }),
        },
        { kind: 'number', key: 'z2', label: 'Wheel teeth', integerRange: { min: 6, max: 200 }, get: ns => readWormPair(ns)?.z2 ?? NaN, set: (ns, v) => updateWormWheel(ns, { z2: v }) },
        { kind: 'number', key: 'b', label: 'Wheel face width', unit: 'mm', get: ns => readWormPair(ns)?.b ?? NaN, set: (ns, v) => updateWormWheel(ns, { b: v }) },
        { kind: 'number', key: 'bore2', label: 'Wheel bore', unit: 'mm', get: ns => readWormPair(ns)?.bore2 ?? 0, set: (ns, v) => updateWormWheel(ns, { bore2: v }) },
        { kind: 'number', key: 'x', label: 'Centre X', unit: 'mm', get: ns => readWormPair(ns)?.x ?? 0, set: (ns, v) => updateWormWheel(ns, { x: v }) },
        { kind: 'number', key: 'y', label: 'Centre Y', unit: 'mm', get: ns => readWormPair(ns)?.y ?? 0, set: (ns, v) => updateWormWheel(ns, { y: v }) },
        { kind: 'number', key: 'z', label: 'At Z', unit: 'mm', get: ns => readWormPair(ns)?.z ?? 0, set: (ns, v) => updateWormWheel(ns, { z: v }) },
      );
    }
  }
  if (node?.kind === 'belt' && out.length === 0) {
    const beltWheels = node.wheels;
    const wheelA = draft[beltWheels[0]];
    const wheelB = draft[beltWheels[1]];
    const readCenterDist = (ns: ModelNode[]): number => {
      const cur = ns[index];
      if (cur?.kind !== 'belt') return NaN;
      const a = ns[cur.wheels[0]] as { center?: [number, number] } | undefined;
      const b = ns[cur.wheels[1]] as { center?: [number, number] } | undefined;
      if (!a?.center || !b?.center) return NaN;
      return Math.round(Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]) * 1000) / 1000;
    };
    const updateCenterDist = (ns: ModelNode[], nextDist: number): ModelNode[] => {
      const cur = ns[index];
      if (cur?.kind !== 'belt' || !Number.isFinite(nextDist) || nextDist <= 0) return ns;
      const a = ns[cur.wheels[0]] as { center?: [number, number] } | undefined;
      const b = ns[cur.wheels[1]] as { center?: [number, number] } | undefined;
      if (!a?.center || !b?.center) return ns;
      const dx = b.center[0] - a.center[0];
      const dy = b.center[1] - a.center[1];
      const curDist = Math.hypot(dx, dy);
      const ux = curDist > 1e-9 ? dx / curDist : 1;
      const uy = curDist > 1e-9 ? dy / curDist : 0;
      const nextCenter: [number, number] = [
        Math.round((a.center[0] + ux * nextDist) * 1000) / 1000,
        Math.round((a.center[1] + uy * nextDist) * 1000) / 1000,
      ];
      return ns.map((item, k) => (k === cur.wheels[1] ? ({ ...item, center: nextCenter } as ModelNode) : item));
    };
    if (wheelA && wheelB && 'center' in wheelA && 'center' in wheelB) {
      out.push({
        kind: 'number',
        key: 'centerDistance',
        label: 'Centre distance',
        unit: 'mm',
        get: readCenterDist,
        set: updateCenterDist,
      });
    }
    if (node.rounding !== undefined || (doc?.drives?.rows.find(r => r.id === node.row)?.kind === 'chain')) {
      out.push({
        kind: 'choice',
        key: 'rounding',
        label: 'Chain links',
        options: [
          { value: 'whole', label: 'Whole links' },
          { value: 'even', label: 'Even links' },
        ],
        get: ns => (ns[index]?.kind === 'belt' ? (ns[index].rounding ?? 'whole') : 'whole'),
        set: (ns, v) => ns.map((item, k) => {
          if (k !== index || item.kind !== 'belt') return item;
          const next = { ...item };
          if (v === 'even') next.rounding = 'even';
          else delete next.rounding;
          return next;
        }),
      });
    }
  }
  // #1764: Preserve target face reference when re-editing Dome / Dish.
  if (node?.kind === 'face-dome' && !editable.some(f => f.key === 'face')) {
    const rawFace = typeof node.face === 'string' ? node.face : '';
    if (rawFace) {
      const label = formatTreeFeatureLabel(humanizeFaceName(rawFace, doc), loadStudioLocale());
      out.push({
        kind: 'choice',
        key: 'faceRef',
        label: 'Face',
        options: [{ value: rawFace, label }],
        get: ns => {
          const cur = ns[index];
          return cur?.kind === 'face-dome' && typeof cur.face === 'string' ? cur.face : rawFace;
        },
        set: ns => [...ns],
      });
    }
  }
  // #1763: Restore creation-parity reference fields for advanced construction planes in NodeEditor.
  if (node?.kind === 'tangent-plane') {
    const tp = node as { source?: { kind?: string; face?: string }; referencePoint?: unknown; parallelPlane?: unknown; angleDeg?: number; elevationDeg?: number };
    const rawFace = tp.source && typeof tp.source === 'object' && 'face' in tp.source && typeof tp.source.face === 'string'
      ? tp.source.face
      : '';
    const faceLabel = rawFace ? formatTreeFeatureLabel(humanizeFaceName(rawFace, doc), loadStudioLocale()) : 'Curved face';
    const curLocale = loadStudioLocale();
    out.push({
      kind: 'choice',
      key: 'tangentFaceRef',
      label: 'Curved face',
      options: [{ value: rawFace || 'face', label: faceLabel }],
      get: () => rawFace || 'face',
      set: ns => [...ns],
    });
    const modeVal = tp.referencePoint ? 'point' : tp.parallelPlane ? 'parallel' : 'angle';
    out.push({
      kind: 'choice',
      key: 'tangentMode',
      label: 'Define by',
      options: [
        { value: 'angle', label: studioT(curLocale, 'plane.ref.byAngle') },
        { value: 'point', label: studioT(curLocale, 'plane.ref.byPoint') },
        { value: 'parallel', label: studioT(curLocale, 'plane.ref.byParallel') },
      ],
      get: () => modeVal,
      set: ns => [...ns],
    });
    if (!editable.some(f => f.key === 'elevationDeg')) {
      out.push({
        kind: 'number',
        key: 'elevationDeg',
        label: 'Elevation',
        unit: '°',
        get: ns => {
          const cur = ns[index];
          return cur?.kind === 'tangent-plane' ? Number((cur as { elevationDeg?: number }).elevationDeg ?? 0) : 0;
        },
        set: (ns, v) => ns.map((item, k) => (k === index && item.kind === 'tangent-plane' ? { ...item, elevationDeg: v } : item)),
      });
    }
  }
  if (node?.kind === 'midplane') {
    const mp = node as { a?: unknown; b?: unknown };
    const fmtRef = (ref: unknown): { value: string; label: string } => {
      if (ref && typeof ref === 'object') {
        const obj = ref as { kind?: string; plane?: string; face?: string };
        if (obj.kind === 'datum' && obj.plane) {
          return { value: `datum:${obj.plane}`, label: `${obj.plane.toUpperCase()} plane` };
        }
        if (typeof obj.face === 'string') {
          return { value: `face:${obj.face}`, label: formatTreeFeatureLabel(humanizeFaceName(obj.face, doc), loadStudioLocale()) };
        }
      }
      return { value: 'ref:current', label: 'Planar face' };
    };
    const datumChoices = [
      { value: 'datum:xy', label: 'XY' },
      { value: 'datum:xz', label: 'XZ' },
      { value: 'datum:yz', label: 'YZ' },
    ];
    const refA = fmtRef(mp.a);
    const refB = fmtRef(mp.b);
    const optsFor = (cur: { value: string; label: string }) =>
      datumChoices.some(c => c.value === cur.value) ? datumChoices : [cur, ...datumChoices];
    const applyPlaneRef = (ns: readonly ModelNode[], key: 'a' | 'b', val: string): ModelNode[] => {
      if (!val.startsWith('datum:')) return [...ns];
      const plane = val.slice(6) as 'xy' | 'xz' | 'yz';
      return ns.map((item, k) => (k === index && item.kind === 'midplane' ? { ...item, [key]: { kind: 'datum', plane } } : item));
    };
    out.push(
      {
        kind: 'choice',
        key: 'midplaneA',
        label: 'First plane / face',
        options: optsFor(refA),
        get: ns => fmtRef((ns[index] as { a?: unknown } | undefined)?.a).value,
        set: (ns, v) => applyPlaneRef(ns, 'a', v),
      },
      {
        kind: 'choice',
        key: 'midplaneB',
        label: 'Second plane / face',
        options: optsFor(refB),
        get: ns => fmtRef((ns[index] as { b?: unknown } | undefined)?.b).value,
        set: (ns, v) => applyPlaneRef(ns, 'b', v),
      },
    );
  }
  if (node?.kind === 'three-point-plane') {
    const tpp = node as { points?: readonly unknown[] };
    const pts = Array.isArray(tpp.points) ? tpp.points : [];
    const describePt = (pt: unknown): string => {
      if (!pt || typeof pt !== 'object') return '—';
      const obj = pt as { kind?: string; point?: readonly number[]; edge?: string; end?: string };
      if (obj.kind === 'point' && Array.isArray(obj.point)) {
        return obj.point.map(v => Math.round(Number(v) * 100) / 100).join(', ');
      }
      if (obj.kind === 'edge-end' && typeof obj.edge === 'string') {
        const edgeLbl = formatTreeFeatureLabel(humanizeFaceName(obj.edge, doc), loadStudioLocale());
        const endLbl = studioT(loadStudioLocale(), obj.end === 'end' ? 'plane.ref.edgeEnd' : 'plane.ref.edgeStart');
        return `${edgeLbl} (${endLbl})`;
      }
      return 'Point';
    };
    for (let pi = 0; pi < 3; pi++) {
      const labelText = describePt(pts[pi]);
      out.push({
        kind: 'choice',
        key: `tppPoint${pi + 1}`,
        label: `Point ${pi + 1}`,
        options: [{ value: `pt:${pi}`, label: labelText }],
        get: () => `pt:${pi}`,
        set: ns => [...ns],
      });
    }
  }
  if (node?.kind === 'plane-at-angle') {
    const paa = node as { axis?: unknown; referencePlane?: unknown };
    const axisLabel = (() => {
      const ax = paa.axis as { kind?: string; axis?: string; edge?: string } | undefined;
      if (ax?.kind === 'datum' && ax.axis) return `${ax.axis.toUpperCase()} axis`;
      if (ax?.kind === 'edge' && typeof ax.edge === 'string') {
        return formatTreeFeatureLabel(humanizeFaceName(ax.edge, doc), loadStudioLocale());
      }
      return 'Axis';
    })();
    const refPlaneLabel = (() => {
      const rp = paa.referencePlane as { kind?: string; plane?: string; face?: string } | undefined;
      if (!rp) return studioT(loadStudioLocale(), 'plane.ref.defaultRef');
      if (rp.kind === 'datum' && rp.plane) return rp.plane.toUpperCase();
      if (typeof rp.face === 'string') return formatTreeFeatureLabel(humanizeFaceName(rp.face, doc), loadStudioLocale());
      return studioT(loadStudioLocale(), 'plane.ref.defaultRef');
    })();
    out.push(
      {
        kind: 'choice',
        key: 'angleAxisRef',
        label: 'Edge / Axis',
        options: [{ value: 'axis:current', label: axisLabel }],
        get: () => 'axis:current',
        set: ns => [...ns],
      },
      {
        kind: 'choice',
        key: 'angleRefPlane',
        label: 'From plane',
        options: [{ value: 'plane:current', label: refPlaneLabel }],
        get: () => 'plane:current',
        set: ns => [...ns],
      },
    );
  }
  return out;
}

export function resolveNodeEditorApplyDisabledReason(state: {
  readonly changed: boolean;
  readonly ordinaryLocked: boolean;
  readonly blockOppositeRadiusApply: boolean;
  readonly incompleteInset: boolean;
  readonly hasInvalidNumber: boolean;
  readonly hasLengthProblem: boolean;
  readonly hasActiveEvaluationPending: boolean;
  readonly hasExtrudeDraftError: boolean;
  readonly hasLivePreviewError?: boolean;
  readonly hasEvaluationError?: boolean;
}): NodeEditorApplyDisabledReason | null {
  if (state.ordinaryLocked) return 'locked';
  if (state.hasActiveEvaluationPending || state.blockOppositeRadiusApply) return 'preview-pending';
  if (state.hasExtrudeDraftError) return 'draft-error';
  if (state.hasLivePreviewError || state.hasEvaluationError) return 'preview-error';
  if (state.incompleteInset) return 'incomplete';
  if (state.hasInvalidNumber || state.hasLengthProblem) return 'invalid';
  if (!state.changed) return 'unchanged';
  return null;
}

export function NodeEditor({ onFilletStations, filletEndpoints, nodes, index, onApply, onClose, onEditSketch, onEditGuideSketch, onEditGuideSkeleton, onCreateGuideSketch, onCreate3DGuideSketch, onRelinkInset, insetRelinkProblem, onDetachInset, insetSourceWidth, onDelete, onToggleSuppress, readFaceEndDistance, onPickEndFace, onReplaceAxis, onEditOffset, onEditDraft, onEditSharedHoleLayout, savedFeatureEdit, savedPathEdit, savedReliefShapeEdit, savedPartialRadiusSourceEdit, readAlignTargets, alignPreview, nodeEditorPreview, oppositeRadiusPreview, edgeReplacement, draftFaceReplacement, shellFaceReplacement, parameters, onRefuse, bearingAssembly, doc, onDraft, onAskAiRepair, onDiagnosticError, pending = false, pendingLabel }: { onFilletStations?(draft: FilletStationDraft): () => void; filletEndpoints?: FilletEndpoints | null; nodes: ModelNode[]; index: number; onApply(nodes: ModelNode[], ownsDraft: () => boolean, sourceWidth?: number, inlineParams?: InlineParameterBatchItem): void | Promise<FeatureFailure | undefined>; onClose(): void; onEditSketch?(): void; onEditGuideSketch?(index: number): void; onEditGuideSkeleton?(index: number): void; onCreateGuideSketch?(): void; onCreate3DGuideSketch?(): void; onRelinkInset?: { start(opener: HTMLButtonElement): void; cancel(): void; reviewing: boolean }; insetRelinkProblem?: string; onDetachInset?(): void; insetSourceWidth?: number; onDelete?(opener: HTMLElement): void; onToggleSuppress?(): void; readFaceEndDistance?(): Promise<FaceEndDistanceReply>; onPickEndFace?(): void; onReplaceAxis?(): void; onEditOffset?(): void; onEditDraft?(): void; onEditSharedHoleLayout?(): void; savedFeatureEdit?: { label: string; start(): void }; savedPathEdit?: { label: string; start(): void }; savedReliefShapeEdit?: { label: string; start(): void }; savedPartialRadiusSourceEdit?: { label: string; start(): void }; readAlignTargets?(): Promise<AlignTargetOption[]>; alignPreview?: ReturnType<typeof useAlignHistoryPreview>; nodeEditorPreview?: ReturnType<typeof useNodeEditorHistoryPreview>; oppositeRadiusPreview?: ReturnType<typeof useOppositeFlangeRadiusPreview>; edgeReplacement?: HeldFinishEdgeEditor; draftFaceReplacement?: HeldDraftFaceEditor; shellFaceReplacement?: HeldShellFaceEditor; parameters: Record<string, number>; onRefuse(message: string): void; bearingAssembly?: BearingAssemblyInput; doc?: StudioDoc; onDraft?(owner: NodeEditorDraftController | null): void; onAskAiRepair?(resolved: ResolvedFeatureDiagnostic): void; onDiagnosticError?(failure: FeatureFailure | null, node?: ModelNode, featureIndex?: number): void; pending?: boolean; pendingLabel?: string }) {
  // The draft is the whole node list: a sketch dimension changes the sketch the feature is made from.
  const t = useStudioT();
  const locale = useStudioLocale();
  const [draft, setDraft] = useState<ModelNode[]>(nodes);
  const [stationDraftOrigin, setStationDraftOrigin] = useState({nodes,index});
  // What is typed in a number box until it reads as a number (so a box can be cleared and retyped).
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [exprDrafts, setExprDrafts] = useState<Record<string, HudExpressionDraft>>({});
  const [pendingParams, setPendingParams] = useState<Record<string, { value: number; expr: string | null }>>({});
  const [pendingPromos, setPendingPromos] = useState<StagedDimensionPromotion[]>([]);
  const [pendingRenames, setPendingRenames] = useState<{ from: string; to: string }[]>([]);
  const [lengthProblem, setLengthProblem] = useState<string | null>(null);
  const recoveredLengths = useRef<FeatureTriangleRecoveries>(new WeakMap());
  const [modeProblem, setModeProblem] = useState<string | null>(null);
  const [loftGuideChoice, setLoftGuideChoice] = useState<string | null>(null);
  const historyErrorId = useId();
  const guideDescriptionId = useId();
  const countersinkErrorId = useId();
  const opposedLengthErrorId = useId();
  const [readingEnd, setReadingEnd] = useState(false);
  const ordinaryLocked = pending || !!edgeReplacement?.draft || !!draftFaceReplacement?.view || !!shellFaceReplacement?.draft;
  const request = useRef<object | null>(null);
  const applyButton = useRef<HTMLButtonElement>(null), resetButton = useRef<HTMLButtonElement>(null);
  const failureArea = useRef<HTMLDivElement>(null);
  const draftScope = useRef({ nodes, index });
  const sameDraftScope = draftScope.current.nodes === nodes && draftScope.current.index === index;
  const sameOpposedLengthScope = sameDraftScope && stationDraftOrigin.nodes === nodes && stationDraftOrigin.index === index;
  const [evaluation, setEvaluation] = useState<{ nodes: ModelNode[]; index: number; error?: FeatureFailure; opener?: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    draftScope.current = { nodes, index };
    recoveredLengths.current = new WeakMap();
    return () => { request.current = null; };
  }, [nodes, index]);
  useLayoutEffect(() => { setStationDraftOrigin({nodes,index}); setDraft(nodes); setTyped({}); setExprDrafts({}); setPendingParams({}); setPendingPromos([]); setPendingRenames([]); setRedoDraftSnapshot(null); setEvaluation(null); setModeProblem(null); setLengthProblem(null); setReadingEnd(false); setLoftGuideChoice(null); }, [nodes, index]);
  const current = evaluation?.nodes === nodes && evaluation.index === index ? evaluation : null;
  useLayoutEffect(() => {
    const opener = current?.opener, error = current?.error;
    if (!opener?.isConnected || !error?.linkedInsetFeature) return;
    const focused = document.activeElement;
    if (focused !== opener && !(focused === document.body && opener === applyButton.current)) return;
    if (opener === applyButton.current) resetButton.current?.focus({ preventScroll: true });
    failureArea.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  const retireEvaluation = () => {
    onRelinkInset?.cancel();
    request.current = null;
    setReadingEnd(false);
    setEvaluation(null);
    setModeProblem(null);
  };
  const original = nodes[index], originalLoft = original?.kind === 'loft' ? original : undefined;
  const sharedHolePair = onEditSharedHoleLayout ? sharedHoleLayoutPair(nodes, index) : null;
  const ownRadiusField = oppositeRadiusPreview?.enabled && sameDraftScope ? oppositeFlangeOwnRadiusField(doc, draft, index) : null;
  const effectiveParameters: Record<string, number> = { ...parameters };
  for (const promo of pendingPromos) effectiveParameters[promo.symbol] = promo.value;
  for (const [k, entry] of Object.entries(pendingParams)) effectiveParameters[k] = entry.value;
  const effectiveExpressions: Record<string, string> = { ...(doc?.parameterExpressions ?? {}) };
  for (const [k, entry] of Object.entries(pendingParams)) {
    if (entry.expr) effectiveExpressions[k] = entry.expr;
    else delete effectiveExpressions[k];
  }
  const effectiveDoc = {
    parameters: effectiveParameters,
    parameterExpressions: Object.keys(effectiveExpressions).length ? effectiveExpressions : undefined,
    drivenDimensions: doc?.drivenDimensions,
    nodes: draft,
  };
  const screwPitch = smoothScrewPitchField(draft, index), screwAngle = smoothScrewAngleField(draft, index);
  const rawEditable = normalizeNodeEditorEditFields(
    draft[index],
    editFields(draft, index, effectiveParameters, bearingAssembly, { doc: doc ?? (effectiveDoc as StudioDoc), originalLoft }),
  );
  const isSheetRuleNodeKind = draft[index]?.kind === 'sheet-base' || draft[index]?.kind === 'sheet-contour' || draft[index]?.kind === 'sheet-convert';
  // `<SheetUnfoldControls>` already renders K-factor / Bend Deduction / Bend Allowance for sheet rule nodes (#1760).
  const deduplicatedEditable = filterCellGridDuplicateEditFields(
    draft[index],
    isSheetRuleNodeKind ? rawEditable.filter(f => f.key !== 'k') : rawEditable,
  ).map(f => {
    if (draft[index]?.kind === 'spring' && f.key === 'ends') {
      return { ...f, label: 'Spring ends' };
    }
    if (draft[index]?.kind === 'sheet-corner-relief' && f.key === 'size') {
      return { ...f, label: 'Size (default R + T)' };
    }
    if (draft[index]?.kind === 'lip-groove' && f.kind === 'choice') {
      if (f.key === 'mode') {
        return {
          ...f,
          options: [
            { value: 'lip', label: t('hud.lipGroove.lipRaised') },
            { value: 'groove', label: t('hud.lipGroove.grooveRecessed') },
          ],
        };
      }
      if (f.key === 'side') {
        return {
          ...f,
          options: [
            { value: 'inner', label: t('hud.lipGroove.innerWall') },
            { value: 'outer', label: t('hud.lipGroove.outerWall') },
          ],
        };
      }
    }
    if (draft[index]?.kind === 'mounting-boss') {
      if (f.key === 'outerDiameter') return { ...f, label: t('plastic.boss.outerDiaLabel') };
      if (f.key === 'ribCount') return { ...f, label: t('plastic.boss.ribCountLabel') };
    }
    if (draft[index]?.kind === 'snap-fit') {
      if (f.key === 'baseThickness') return { ...f, label: t('plastic.snapFit.baseThicknessLabel') };
      if (f.key === 'retentionAngle') return { ...f, label: t('plastic.snapFit.retentionAngleLabel') };
    }
    return f;
  });
  const baseAugmentedEditable = augmentPulleyEditFields(
    draft,
    index,
    augmentCamEditFields(draft, index, augmentRailRevolveEditFields(draft, index, deduplicatedEditable)),
    doc ?? (effectiveDoc as StudioDoc),
  );
  // Preserve `Bearing row` (spec) & `On step` controls during Bearing timeline re-edit (#1774).
  const activeNodeForMech = draft[index];
  const mechAugmentedEditable: EditField[] = activeNodeForMech?.kind === 'bearing'
    ? (() => {
        const nextFields = [...baseAugmentedEditable];
        const bearingRows = doc?.bearings?.rows ?? [];
        const hasRow = nextFields.some(f => f.key === 'row');
        const hasStep = nextFields.some(f => f.key === 'step');
        const injected: EditField[] = [];
        if (!hasRow && bearingRows.length > 0) {
          injected.push({
            kind: 'choice',
            key: 'row',
            label: studioT(locale, 'bearing.field.row'),
            options: bearingRows.map(r => ({
              value: r.id,
              label: `${r.designation ?? r.id} · Ø${r.bore} × Ø${r.outside} × ${r.width}`,
            })),
            get: ns => (ns[index]?.kind === 'bearing' ? ns[index].row : ''),
            set: (ns, value) => ns.map((item, k) => (k === index && item.kind === 'bearing' ? { ...item, row: value } : item)),
          });
        }
        if (!hasStep) {
          const shaftNode = draft[activeNodeForMech.shaft];
          const maxSteps = shaftNode && shaftNode.kind === 'shaft' ? Math.max(1, shaftNode.steps.length) : 12;
          injected.push({
            kind: 'number',
            key: 'step',
            label: studioT(locale, 'bearing.field.step'),
            integerRange: { min: 1, max: maxSteps },
            get: ns => (ns[index]?.kind === 'bearing' ? ns[index].step + 1 : 1),
            set: (ns, value) => ns.map((item, k) => {
              if (k !== index || item.kind !== 'bearing') return item;
              const clamped = Math.max(1, Math.min(maxSteps, Math.round(value)));
              return { ...item, step: clamped - 1 };
            }),
          });
        }
        return injected.length > 0 ? [...injected, ...nextFields] : nextFields;
      })()
    : baseAugmentedEditable;
  // Suppress negative derived Tool tip radius (`rho`) when gear module <= 0 (#1774).
  const sanitizedAugmentedEditable: EditField[] = (activeNodeForMech?.kind === 'gear' || activeNodeForMech?.kind === 'bevel-gear')
    ? (() => {
        const modVal = dimNumber((activeNodeForMech as { module?: unknown }).module as number, effectiveParameters);
        if (Number.isFinite(modVal) && modVal <= 0) {
          return mechAugmentedEditable.filter(f => f.key !== 'rho');
        }
        return mechAugmentedEditable;
      })()
    : mechAugmentedEditable;
  // Ensure `fillet` re-edit always exposes Section (Circular / Conic / G2) + rho/tension
  // so users can switch fillet cross-section in History edit just like during creation (#1760).
  const augmentedEditable: typeof rawEditable = (() => {
    const curFillet = draft[index];
    if (curFillet?.kind === 'fillet' && !sanitizedAugmentedEditable.some(f => f.key === 'filletSection')) {
      const uiLocale = loadStudioLocale();
      const extra: typeof rawEditable = [
      {
        kind: 'choice' as const,
        key: 'filletSection',
        label: studioT(uiLocale, 'fillet.section.label'),
        options: [
          { value: 'circular', label: studioT(uiLocale, 'fillet.section.circular') },
          { value: 'conic', label: studioT(uiLocale, 'fillet.section.conic') },
          { value: 'g2', label: studioT(uiLocale, 'fillet.section.g2') },
        ],
        get: (ns: ModelNode[]) => {
          const cur = ns[index];
          if (cur?.kind !== 'fillet') return 'circular';
          if (cur.section?.kind === 'conic') return 'conic';
          if (cur.section?.kind === 'g2' || cur.continuity === 'g2' || cur.continuity === 'curvature') return 'g2';
          return 'circular';
        },
        set: (ns: ModelNode[], v: string) =>
          ns.map((n, k) => {
            if (k !== index || n.kind !== 'fillet') return n;
            const next = { ...n };
            if (v === 'conic') {
              next.section = { kind: 'conic', rho: n.section?.kind === 'conic' ? n.section.rho : 0.5 };
              delete next.continuity;
            } else if (v === 'g2') {
              next.section = { kind: 'g2', tension: n.section?.kind === 'g2' ? n.section.tension : 0.5 };
              next.continuity = 'g2';
            } else {
              delete next.section;
              delete next.continuity;
            }
            return next;
          }),
      },
    ];
    if (curFillet.section?.kind === 'conic' && !sanitizedAugmentedEditable.some(f => f.key === 'rho')) {
      extra.push({
        kind: 'number' as const,
        key: 'rho',
        label: 'Conic rho',
        get: (ns: ModelNode[]) => {
          const cur = ns[index];
          return cur?.kind === 'fillet' && cur.section?.kind === 'conic' ? cur.section.rho : 0.5;
        },
        set: (ns: ModelNode[], v: number) =>
          ns.map((n, k) =>
            k === index && n.kind === 'fillet'
              ? { ...n, section: { kind: 'conic' as const, rho: v } }
              : n,
          ),
      });
    } else if (curFillet.section?.kind === 'g2' && !sanitizedAugmentedEditable.some(f => f.key === 'tension')) {
      extra.push({
        kind: 'number' as const,
        key: 'tension',
        label: 'G2 tension',
        get: (ns: ModelNode[]) => {
          const cur = ns[index];
          return cur?.kind === 'fillet' && cur.section?.kind === 'g2' ? (cur.section.tension ?? 0.5) : 0.5;
        },
        set: (ns: ModelNode[], v: number) =>
          ns.map((n, k) =>
            k === index && n.kind === 'fillet'
              ? { ...n, section: { kind: 'g2' as const, tension: v } }
              : n,
          ),
      });
      }
      return [...sanitizedAugmentedEditable, ...extra];
    }
    if (curFillet?.kind === 'boundary-fill') {
      const bfFields: EditField[] = [...sanitizedAugmentedEditable];
      if (!bfFields.some(f => f.key === 'cell')) {
        bfFields.push({
          kind: 'choice',
          key: 'cell',
          label: studioT(locale, 'boundaryFill.field.cell'),
          options: [
            { value: 'largest', label: studioT(locale, 'boundaryFill.cell.largest') },
            { value: 'outer-added', label: studioT(locale, 'boundaryFill.cell.outerAdded') },
            { value: 'all', label: studioT(locale, 'boundaryFill.cell.all') },
          ],
          get: ns => {
            const cur = ns[index];
            if (cur?.kind !== 'boundary-fill') return 'largest';
            return cur.select === 'outer-added' || cur.select === 'all' ? cur.select : 'largest';
          },
          set: (ns, value) => ns.map((n, k) => (k === index && n.kind === 'boundary-fill'
            ? { ...n, select: (value === 'outer-added' || value === 'all' ? value : 'largest') }
            : n)),
        });
      }
      if (!bfFields.some(f => f.key === 'capPlane')) {
        bfFields.push({
          kind: 'choice',
          key: 'capPlane',
          label: studioT(locale, 'boundaryFill.field.capPlane'),
          options: [
            { value: 'none', label: studioT(locale, 'boundaryFill.cap.none') },
            { value: 'z', label: studioT(locale, 'boundaryFill.cap.z') },
            { value: 'x', label: studioT(locale, 'boundaryFill.cap.x') },
            { value: 'y', label: studioT(locale, 'boundaryFill.cap.y') },
          ],
          get: ns => {
            const cur = ns[index];
            if (cur?.kind !== 'boundary-fill') return 'none';
            const plane = cur.tools.find(tool => tool.kind === 'plane');
            if (!plane || plane.kind !== 'plane') return 'none';
            const ax = Math.abs(plane.normal[0]);
            const ay = Math.abs(plane.normal[1]);
            const az = Math.abs(plane.normal[2]);
            if (ax >= ay && ax >= az) return 'x';
            if (ay >= ax && ay >= az) return 'y';
            return 'z';
          },
          set: (ns, value) => ns.map((n, k) => {
            if (k !== index || n.kind !== 'boundary-fill') return n;
            const nonPlanes = n.tools.filter(tool => tool.kind !== 'plane');
            if (value === 'none') return { ...n, tools: nonPlanes };
            const existingPlane = n.tools.find(tool => tool.kind === 'plane');
            const prevOffset = existingPlane && existingPlane.kind === 'plane'
              ? (Math.abs(existingPlane.normal[0]) > 0.5 ? existingPlane.origin[0] : Math.abs(existingPlane.normal[1]) > 0.5 ? existingPlane.origin[1] : existingPlane.origin[2])
              : 0;
            const normal: [number, number, number] = value === 'x' ? [1, 0, 0] : value === 'y' ? [0, 1, 0] : [0, 0, 1];
            const origin: [number, number, number] = value === 'x' ? [prevOffset, 0, 0] : value === 'y' ? [0, prevOffset, 0] : [0, 0, prevOffset];
            return { ...n, tools: [...nonPlanes, { kind: 'plane' as const, origin, normal }] };
          }),
        });
      }
      const curPlane = curFillet.tools.find(tool => tool.kind === 'plane');
      if (curPlane && !bfFields.some(f => f.key === 'planeOffset')) {
        bfFields.push({
          kind: 'number',
          key: 'planeOffset',
          label: studioT(locale, 'boundaryFill.field.planeOffset'),
          get: ns => {
            const cur = ns[index];
            if (cur?.kind !== 'boundary-fill') return 0;
            const plane = cur.tools.find(tool => tool.kind === 'plane');
            if (!plane || plane.kind !== 'plane') return 0;
            if (Math.abs(plane.normal[0]) >= Math.abs(plane.normal[1]) && Math.abs(plane.normal[0]) >= Math.abs(plane.normal[2])) return plane.origin[0];
            if (Math.abs(plane.normal[1]) >= Math.abs(plane.normal[0]) && Math.abs(plane.normal[1]) >= Math.abs(plane.normal[2])) return plane.origin[1];
            return plane.origin[2];
          },
          set: (ns, value) => ns.map((n, k) => {
            if (k !== index || n.kind !== 'boundary-fill') return n;
            return {
              ...n,
              tools: n.tools.map(tool => {
                if (tool.kind !== 'plane') return tool;
                if (Math.abs(tool.normal[0]) >= Math.abs(tool.normal[1]) && Math.abs(tool.normal[0]) >= Math.abs(tool.normal[2])) {
                  return { ...tool, origin: [value, tool.origin[1], tool.origin[2]] as [number, number, number] };
                }
                if (Math.abs(tool.normal[1]) >= Math.abs(tool.normal[0]) && Math.abs(tool.normal[1]) >= Math.abs(tool.normal[2])) {
                  return { ...tool, origin: [tool.origin[0], value, tool.origin[2]] as [number, number, number] };
                }
                return { ...tool, origin: [tool.origin[0], tool.origin[1], value] as [number, number, number] };
              }),
            };
          }),
        });
      }
      if (!bfFields.some(f => f.key === 'consume')) {
        bfFields.push({
          kind: 'choice',
          key: 'consume',
          label: studioT(locale, 'boundaryFill.field.consume'),
          options: [
            { value: 'no', label: studioT(locale, 'boundaryFill.consume.no') },
            { value: 'yes', label: studioT(locale, 'boundaryFill.consume.yes') },
          ],
          get: ns => {
            const cur = ns[index];
            return cur?.kind === 'boundary-fill' && cur.consume ? 'yes' : 'no';
          },
          set: (ns, value) => ns.map((n, k) => (k === index && n.kind === 'boundary-fill'
            ? { ...n, consume: value === 'yes' }
            : n)),
        });
      }
      return bfFields;
    }
    if (curFillet?.kind === 'defeature') {
      const dfFields = sanitizedAugmentedEditable.map(f =>
        f.key === 'chamferMaxWidth'
          ? { ...f, label: studioT(locale, 'defeature.field.chamferMaxWidthHint') }
          : f,
      );
      if (!dfFields.some(f => f.key === 'keepSelectedFaces')) {
        dfFields.push({
          kind: 'choice',
          key: 'keepSelectedFaces',
          label: studioT(locale, 'defeature.field.keepSelectedFaces'),
          options: [
            { value: 'no', label: studioT(locale, 'defeature.keep.no') },
            { value: 'yes', label: studioT(locale, 'defeature.keep.yes') },
          ],
          get: ns => {
            const cur = ns[index];
            return cur?.kind === 'defeature' && Array.isArray(cur.keepFaces) && cur.keepFaces.length > 0 ? 'yes' : 'no';
          },
          set: (ns, value) => ns.map((n, k) => {
            if (k !== index || n.kind !== 'defeature') return n;
            if (value === 'yes') {
              const savedKeep = (n as { keepFaces?: string[] }).keepFaces;
              const fallback = (nodes[index]?.kind === 'defeature' ? (nodes[index] as { keepFaces?: string[] }).keepFaces : undefined) ?? [];
              return { ...n, keepFaces: savedKeep?.length ? savedKeep : fallback };
            }
            const next = { ...n };
            delete next.keepFaces;
            return next;
          }),
        });
      }
      return dfFields;
    }
    if (curFillet?.kind === 'transform-face' && curFillet.mode === 'rotate') {
      const rfFields: EditField[] = [...sanitizedAugmentedEditable];
      const readPivot = (ns: readonly ModelNode[], axisIdx: 0 | 1 | 2) => {
        const cur = ns[index];
        if (cur?.kind !== 'transform-face' || !Array.isArray(cur.pivot)) return 0;
        const val = dimNumber(cur.pivot[axisIdx], effectiveParameters);
        return Number.isFinite(val) ? val : 0;
      };
      const setPivot = (ns: readonly ModelNode[], axisIdx: 0 | 1 | 2, v: number) =>
        ns.map((n, k) => {
          if (k !== index || n.kind !== 'transform-face') return n;
          const prev: [number, number, number] = Array.isArray(n.pivot)
            ? [
                Number(dimNumber(n.pivot[0], effectiveParameters)) || 0,
                Number(dimNumber(n.pivot[1], effectiveParameters)) || 0,
                Number(dimNumber(n.pivot[2], effectiveParameters)) || 0,
              ]
            : [0, 0, 0];
          prev[axisIdx] = v;
          return { ...n, pivot: prev };
        });
      const readAxis = (ns: readonly ModelNode[], axisIdx: 0 | 1 | 2) => {
        const cur = ns[index];
        if (cur?.kind !== 'transform-face') return axisIdx === 2 ? 1 : 0;
        if (cur.axis === 'x') return axisIdx === 0 ? 1 : 0;
        if (cur.axis === 'y') return axisIdx === 1 ? 1 : 0;
        if (cur.axis === 'z') return axisIdx === 2 ? 1 : 0;
        if (Array.isArray(cur.axis)) {
          const val = dimNumber(cur.axis[axisIdx], effectiveParameters);
          return Number.isFinite(val) ? val : (axisIdx === 2 ? 1 : 0);
        }
        return axisIdx === 2 ? 1 : 0;
      };
      const setAxis = (ns: readonly ModelNode[], axisIdx: 0 | 1 | 2, v: number) =>
        ns.map((n, k) => {
          if (k !== index || n.kind !== 'transform-face') return n;
          const prev: [number, number, number] = Array.isArray(n.axis)
            ? [
                Number(dimNumber(n.axis[0], effectiveParameters)) || 0,
                Number(dimNumber(n.axis[1], effectiveParameters)) || 0,
                Number(dimNumber(n.axis[2], effectiveParameters)) || 0,
              ]
            : n.axis === 'x' ? [1, 0, 0] : n.axis === 'y' ? [0, 1, 0] : [0, 0, 1];
          prev[axisIdx] = v;
          return { ...n, axis: prev };
        });
      if (!rfFields.some(f => f.key === 'px')) {
        rfFields.push(
          { kind: 'number', key: 'px', label: studioT(locale, 'transformFace.field.pivotX'), get: ns => readPivot(ns, 0), set: (ns, v) => setPivot(ns, 0, v) },
          { kind: 'number', key: 'py', label: studioT(locale, 'transformFace.field.pivotY'), get: ns => readPivot(ns, 1), set: (ns, v) => setPivot(ns, 1, v) },
          { kind: 'number', key: 'pz', label: studioT(locale, 'transformFace.field.pivotZ'), get: ns => readPivot(ns, 2), set: (ns, v) => setPivot(ns, 2, v) },
          { kind: 'number', key: 'ax', label: studioT(locale, 'transformFace.field.axisX'), get: ns => readAxis(ns, 0), set: (ns, v) => setAxis(ns, 0, v) },
          { kind: 'number', key: 'ay', label: studioT(locale, 'transformFace.field.axisY'), get: ns => readAxis(ns, 1), set: (ns, v) => setAxis(ns, 1, v) },
          { kind: 'number', key: 'az', label: studioT(locale, 'transformFace.field.axisZ'), get: ns => readAxis(ns, 2), set: (ns, v) => setAxis(ns, 2, v) },
        );
      }
      return rfFields;
    }
    return sanitizedAugmentedEditable;
  })();
  // Ensure `sheet-corner-relief` re-edit always exposes Shape (Square/Round) (#1397),
  // and `sheet-hem` re-edit always exposes Start/End offsets (`o0`/`o1`) (#1651).
  const editable: typeof rawEditable =
    draft[index]?.kind === 'sheet-corner-relief' && !augmentedEditable.some(f => f.key === 'shape')
      ? [
          {
            kind: 'choice' as const,
            key: 'shape',
            label: 'Shape',
            options: [
              { value: 'square', label: 'Square' },
              { value: 'round', label: 'Round' },
            ],
            get: (ns: ModelNode[]) => {
              const cur = ns[index];
              return cur?.kind === 'sheet-corner-relief' && cur.shape === 'round' ? 'round' : 'square';
            },
            set: (ns: ModelNode[], v: string) =>
              ns.map((n, k) =>
                k === index && n.kind === 'sheet-corner-relief'
                  ? { ...n, shape: (v === 'round' ? 'round' : 'square') as 'square' | 'round' }
                  : n,
              ),
          },
          ...augmentedEditable,
        ]
      : draft[index]?.kind === 'sheet-hem' && (!augmentedEditable.some(f => f.key === 'o0') || !augmentedEditable.some(f => f.key === 'o1'))
        ? [
            ...augmentedEditable,
            ...(augmentedEditable.some(f => f.key === 'o0') ? [] : [{
              kind: 'number' as const,
              key: 'o0',
              label: 'Offset at start',
              unit: 'mm' as const,
              get: (ns: ModelNode[]) => {
                const cur = ns[index];
                if (cur?.kind !== 'sheet-hem' || !cur.offsets) return 0;
                return dimNumber(cur.offsets[0], effectiveParameters);
              },
              set: (ns: ModelNode[], v: number) =>
                ns.map((n, k) => {
                  if (k !== index || n.kind !== 'sheet-hem') return n;
                  const o0 = Math.max(0, v);
                  const o1 = n.offsets ? dimNumber(n.offsets[1], effectiveParameters) : 0;
                  if (o0 > 0 || o1 > 0) return { ...n, offsets: [o0, o1] as [number, number] };
                  const next = { ...n };
                  delete next.offsets;
                  return next;
                }),
            }]),
            ...(augmentedEditable.some(f => f.key === 'o1') ? [] : [{
              kind: 'number' as const,
              key: 'o1',
              label: 'Offset at end',
              unit: 'mm' as const,
              get: (ns: ModelNode[]) => {
                const cur = ns[index];
                if (cur?.kind !== 'sheet-hem' || !cur.offsets) return 0;
                return dimNumber(cur.offsets[1], effectiveParameters);
              },
              set: (ns: ModelNode[], v: number) =>
                ns.map((n, k) => {
                  if (k !== index || n.kind !== 'sheet-hem') return n;
                  const o0 = n.offsets ? dimNumber(n.offsets[0], effectiveParameters) : 0;
                  const o1 = Math.max(0, v);
                  if (o0 > 0 || o1 > 0) return { ...n, offsets: [o0, o1] as [number, number] };
                  const next = { ...n };
                  delete next.offsets;
                  return next;
                }),
            }]),
          ]
        : augmentedEditable;
  const cavityDimension = rectangularSweepCavityWidthField(nodes, index) ?? pairedRacetrackCavityDepthField(nodes, index);
  const formatCleanNum = (v: number): number => {
    if (!Number.isFinite(v)) return v;
    const r = Math.round(v * 1e4) / 1e4;
    return Object.is(r, -0) ? 0 : r;
  };
  const pairedCounterboreFields: typeof editable = sharedHolePair
    ? index === sharedHolePair.counterbore
      ? [{
          key: 'pairedThroughDia',
          label: 'Through-hole Ø',
          kind: 'number' as const,
          unit: 'mm',
          get: (ns: ModelNode[]) => {
            const h = ns[sharedHolePair.through];
            return h?.kind === 'hole' ? formatCleanNum(Number(h.radius) * 2) : NaN;
          },
          set: (ns: ModelNode[], v: number) =>
            ns.map((n, k) => k === sharedHolePair.through && n.kind === 'hole' ? { ...n, radius: formatCleanNum(v / 2) } : n),
        }]
      : [{
          key: 'pairedCbDia',
          label: 'Counterbore Ø',
          kind: 'number' as const,
          unit: 'mm',
          get: (ns: ModelNode[]) => {
            const h = ns[sharedHolePair.counterbore];
            return h?.kind === 'hole' ? formatCleanNum(Number(h.radius) * 2) : NaN;
          },
          set: (ns: ModelNode[], v: number) =>
            ns.map((n, k) => k === sharedHolePair.counterbore && n.kind === 'hole' ? { ...n, radius: formatCleanNum(v / 2) } : n),
        }, {
          key: 'pairedCbDepth',
          label: 'Counterbore depth',
          kind: 'number' as const,
          unit: 'mm',
          get: (ns: ModelNode[]) => {
            const h = ns[sharedHolePair.counterbore];
            return h?.kind === 'hole' && h.depth !== undefined ? formatCleanNum(Number(h.depth)) : NaN;
          },
          set: (ns: ModelNode[], v: number) =>
            ns.map((n, k) => k === sharedHolePair.counterbore && n.kind === 'hole' ? { ...n, depth: formatCleanNum(v) } : n),
        }]
    : [];
  const rotatePivotFields: typeof editable =
    draft[index]?.kind === 'rotate' && !editable.some(f => f.key === 'p0')
      ? ([0, 1, 2] as const).map(k => ({
          key: `p${k}`,
          label: `Pivot ${'XYZ'[k]}`,
          kind: 'number' as const,
          unit: 'mm',
          get: (ns: ModelNode[]) => {
            const cur = ns[index];
            return cur?.kind === 'rotate' ? formatCleanNum(dimNumber(cur.pivot?.[k] ?? 0, effectiveParameters)) : NaN;
          },
          set: (ns: ModelNode[], v: number) =>
            ns.map((n, idx) => {
              if (idx !== index || n.kind !== 'rotate') return n;
              const basePivot: [number, number, number] = [
                dimNumber(n.pivot?.[0] ?? 0, effectiveParameters),
                dimNumber(n.pivot?.[1] ?? 0, effectiveParameters),
                dimNumber(n.pivot?.[2] ?? 0, effectiveParameters),
              ];
              basePivot[k] = formatCleanNum(v);
              return { ...n, pivot: basePivot };
            }),
        }))
      : [];
  const fields = [
    ...augmentNodeEditorFields(editable, draft, index, screwPitch, doc),
    ...rotatePivotFields,
    ...pairedCounterboreFields,
    ...(screwAngle ? [screwAngle] : []),
    ...(ownRadiusField ? [ownRadiusField] : []),
    ...(cavityDimension ? [cavityDimension] : []),
  ].filter(f => f.kind !== 'number' || !Number.isNaN(f.get(draft)));
  const changeNumber = (field: Extract<(typeof fields)[number], { kind: 'number' }>, text: string) => {
    retireEvaluation();
    setTyped(values => ({ ...values, [field.key]: text }));
    const value = text.trim() ? Number(text) : NaN;
    if (field.key === 'olen2') {
      const edit = editExtrudeTriangleLength(nodes, draft, index, value, parameters, recoveredLengths.current);
      if (edit) {
        if ('reason' in edit) setLengthProblem(edit.reason);
        else { setLengthProblem(null); setDraft(edit.nodes); }
        return;
      }
    }
    if (sameOpposedLengthScope && inspectHistoryOpposingLength(nodes, draft, index, field.key, value)) return;
    const rule = historyNumberRule(draft, index, field.key);
    if (Number.isFinite(value) && (!rule || !featureNumberInvalid(value, rule)) && (!field.integerRange || !invalidInteger(value, field.integerRange))) {
      const anchored = isSketchAnchoredCut(draft, index);
      const clear = anchored && (field.key === 'h' || field.key === 'draft') ? 'from'
        : field.key === 'from' && anchored !== isSketchAnchoredCut(field.set(draft, value), index) ? 'h' : null;
      if (clear) setTyped(values => {
        const next = { ...values };
        delete next[clear];
        return next;
      });
      const skipUnchanged = field.key === smoothScrewAngleKey || field === cavityDimension;
      setDraft(current => {
        if (skipUnchanged && value === field.get(current)) return current;
        const nextNodes = field.set(current, value);
        const updatedNode = nextNodes[index];
        if (
          (updatedNode?.kind === 'frame' || updatedNode?.kind === 'frame-member')
          && updatedNode.section?.kind === 'rect-tube'
          && (field.key === 's.width' || field.key === 's.height')
        ) {
          const sec = updatedNode.section;
          const nextRo = clampRectTubeOuterRadiusForSize(Number(sec.width), Number(sec.height), Number(sec.outerRadius ?? 0));
          if (nextRo !== null) {
            setTyped(prev => {
              if (!('s.outerRadius' in prev)) return prev;
              const copy = { ...prev };
              delete copy['s.outerRadius'];
              return copy;
            });
            return nextNodes.map((n, k) => (
              k === index && (n.kind === 'frame' || n.kind === 'frame-member') && n.section?.kind === 'rect-tube'
                ? { ...n, section: { ...n.section, outerRadius: nextRo } }
                : n
            ));
          }
        }
        return nextNodes;
      });
    }
  };
  const node = draft[index];
  const drillTotalDepth = node?.kind === 'blind-drill-hole' ? (() => {
    const radius = dimNumber(node.radius, parameters);
    const depth = dimNumber(node.depth, parameters);
    return radius > 0 && depth > 0 ? depth + blindDrillPointHeight(radius) : null;
  })() : null;
  const loftGuides = originalLoft?.guides;
  const guideGapError = current?.error?.feature === originalLoft?.id
    && current?.error?.detail.includes('loft: two guides require guide 2 to stay to the right');
  const cutSourceIdx = node ? savedCutPatternSourceIndex(node) : null;
  const cutSource = node ? savedCutPatternSource(node, draft) : null;
  const cutSourceFieldKey = cutSource
    ? featurePatternSourceFieldKey(draft, cutSourceIdx, 'nodeEditor')
    : 'nodeEditor.cutSource';
  const linearPattern = (node?.kind === 'linear-pattern' || node?.kind === 'linear-span-pattern') &&
    !isJoinedBossPatternSource(draft, index) ? node : null;
  const changeDistanceMode = (mode: LinearPatternDistanceMode) => {
    if (!linearPattern) return;
    retireEvaluation();
    const conversion = convertLinearPatternDistance(linearPattern, mode, index);
    if ('message' in conversion) { setModeProblem(conversion.message); return; }
    if (conversion.node === linearPattern) return;
    setDraft(draft.map((node, i) => i === index ? conversion.node : node));
    setTyped(values => {
      const next = { ...values };
      delete next.spacing;
      delete next.span;
      return next;
    });
  };
  const planeAttachment = doc ? inspectPlaneAttachment({ ...doc, nodes: draft }, index) : null;
  const applyFixedPlane = (explicitPlane?: { origin: [number, number, number]; normal: [number, number, number]; xAxis: [number, number, number] }) => {
    if (!doc || pending || request.current) return;
    retireEvaluation();
    const res = detachNodeToFixedPlane({ ...doc, nodes: draft }, index, explicitPlane);
    if ('error' in res) { setModeProblem(res.error); return; }
    setDraft(res.doc.nodes);
    const ticket = {};
    request.current = ticket;
    const ownsDraft = () => request.current === ticket;
    const result = onApply(res.doc.nodes, ownsDraft);
    if (!result) { retireEvaluation(); return; }
    setEvaluation({ nodes, index });
    void result.then(error => {
      if (!ownsDraft()) return;
      request.current = null;
      setEvaluation(error ? { nodes, index, error } : null);
    });
  };
  const detach = async () => {
    if (node?.kind !== 'face-end-extrude' || !readFaceEndDistance || pending || request.current) return;
    retireEvaluation();
    const ticket = {};
    request.current = ticket;
    setReadingEnd(true);
    try {
      const reply = await readFaceEndDistance();
      if (request.current !== ticket) return;
      if ('error' in reply) { setModeProblem(reply.error); return; }
      const replacement = detachFaceEndExtrude(node, reply.distance);
      setDraft(draft.map((item, i) => i === index ? replacement : item));
    } catch (error) {
      if (request.current === ticket) setModeProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (request.current === ticket) { request.current = null; setReadingEnd(false); }
    }
  };
  const names = Object.keys(effectiveParameters), filletType = nodeFilletType(draft[index]);
  const sourceWidth = typed.sourceWidth === undefined ? insetSourceWidth : Number(typed.sourceWidth);
  const changed = draft !== nodes || sourceWidth !== insetSourceWidth || Object.keys(pendingParams).length > 0 || pendingPromos.length > 0 || pendingRenames.length > 0;
  const hasInsetDraft = !!onRelinkInset && Object.keys(typed).length > 0;
  const insetSketch = original?.kind === 'extrude' ? nodes[original.sketch] : original;
  const insetBinding = insetSketch?.kind === 'sketch' ? insetSketch.association : undefined;
  const insetField = fields.find(field => field.key === 'linkedInsetMM');
  const typedInset = typed.linkedInsetMM;
  const draftingInsetDistance = typedInset !== undefined && (!typedInset.trim() || Number(typedInset) !== insetBinding?.insetMM);
  const insetTarget = insetSketch?.kind === 'sketch' ? insetSketch.on?.node : undefined;
  const insetTargetNode = insetTarget === undefined ? undefined : nodes[insetTarget];
  const incompleteInset = typed.insetMM === '' || typed.sourceWidth === '';
  const interiorProblems = historyFilletInteriorProblems(node, typed);
  const missingNumbers = fields.flatMap(field => field.kind === 'number' && typed[field.key]?.trim() === '' && historyNumberRule(draft, index, field.key) !== 'open-unit' && !interiorProblems[field.key as FilletInteriorKey] ? [field] : []);
  const hasMissingNumber = missingNumbers.length > 0;
  const invalidCounts = fields.flatMap(field => field.kind === 'number' && field.integerRange && typed[field.key]?.trim()
    && invalidInteger(Number(typed[field.key]), field.integerRange) ? [field] : []);
  const invalidDimensions = fields.flatMap(field => {
    const value = typed[field.key], rule = historyNumberRule(draft, index, field.key);
    if (field.kind !== 'number' || !rule) return [];
    const invalid = rule === 'open-unit' ? featureNumberInvalid(value ?? field.get(draft), rule) : value?.trim() && featureNumberInvalid(value, rule);
    return invalid ? [{ field, rule }] : [];
  });
  const diameterField = fields.find(field => field.kind === 'number' && field.key === 'dia');
  const countersinkField = fields.find(field => field.kind === 'number' && field.key === 'csk');
  const depthField = fields.find(field => field.kind === 'number' && field.key === 'depth');
  const countersinkProblem = node?.kind === 'hole' && diameterField?.kind === 'number' && countersinkField?.kind === 'number'
    ? countersinkHistoryProblem(
      typed.dia ?? diameterField.get(draft),
      typed.csk ?? countersinkField.get(draft),
      depthField?.kind === 'number' ? (typed.depth ?? depthField.get(draft)) : undefined,
    ) : null;
  const opposedLengths = new Map(sameOpposedLengthScope ? fields.flatMap(field => {
    const raw = typed[field.key];
    const problem = raw?.trim() ? inspectHistoryOpposingLength(nodes, draft, index, field.key, Number(raw)) : undefined;
    if (problem?.kind !== 'conflict') return [];
    return [[field.key, `${field.label} conflicts with the locked length of edge ${problem.opposite + 1} (${problem.locked} mm). ${onEditSketch ? 'Use Edit sketch to review the opposite lock, or correct this value.' : 'Correct this value.'}`] as const];
  }) : []);
  // The passive reset clears typed and draft together. Until it runs, do not let a
  // previously proven opposed-length draft apply under the newly selected owner.
  const staleOpposedLength = !sameOpposedLengthScope && Object.entries(typed).some(([field, raw]) => raw.trim()
    && inspectHistoryOpposingLength(stationDraftOrigin.nodes, draft, stationDraftOrigin.index, field, Number(raw))?.kind === 'conflict');
  const splitProblem = splitPlaneProblem(node);
  const visibleExprDrafts = Object.fromEntries(
    fields.flatMap(field => {
      const entry = exprDrafts[field.key];
      return entry ? [[field.key, evaluateExpressionDraft(entry, effectiveDoc, { unitKind: field.kind === 'number' ? unitKindForFieldMeta({ ...field, integerRange: field.integerRange }) : 'linear' })] as const] : [];
    }),
  );
  const hasExprDraft = Object.keys(visibleExprDrafts).length > 0;
  const machineSafeLimit = inspectMachineElementSafeLimit(effectiveDoc as StudioDoc, draft, index);
  const hasInvalidNumber = staleOpposedLength || opposedLengths.size > 0 || !!splitProblem || hasMissingNumber || invalidCounts.length > 0 || invalidDimensions.length > 0 || !!countersinkProblem || Object.keys(interiorProblems).length > 0 || hasExprDraft || machineSafeLimit?.severity === 'block';
  const [redoDraftSnapshot, setRedoDraftSnapshot] = useState<{
    readonly nodes: ModelNode[];
    readonly index: number;
    readonly draft: ModelNode[];
    readonly typed: Record<string, string>;
    readonly exprDrafts: Record<string, HudExpressionDraft>;
    readonly pendingParams: Record<string, { value: number; expr: string | null }>;
    readonly pendingPromos: StagedDimensionPromotion[];
    readonly pendingRenames: { from: string; to: string }[];
  } | null>(null);
  const hasDirtyDraft = changed || Object.keys(typed).length > 0 || hasExprDraft;
  const resetDraft = (recordRedo = false) => {
    if (recordRedo && hasDirtyDraft) {
      setRedoDraftSnapshot({
        nodes,
        index,
        draft,
        typed,
        exprDrafts,
        pendingParams,
        pendingPromos,
        pendingRenames,
      });
    } else if (!recordRedo) {
      setRedoDraftSnapshot(null);
    }
    retireEvaluation();
    setDraft(nodes);
    setTyped({});
    setExprDrafts({});
    setPendingParams({});
    setPendingPromos([]);
    setPendingRenames([]);
    setLengthProblem(null);
    setLoftGuideChoice(null);
  };
  const redoDraft = () => {
    if (!redoDraftSnapshot || redoDraftSnapshot.nodes !== nodes || redoDraftSnapshot.index !== index) return;
    const snap = redoDraftSnapshot;
    setRedoDraftSnapshot(null);
    retireEvaluation();
    setDraft(snap.draft);
    setTyped(snap.typed);
    setExprDrafts(snap.exprDrafts);
    setPendingParams(snap.pendingParams);
    setPendingPromos(snap.pendingPromos);
    setPendingRenames(snap.pendingRenames);
    setLengthProblem(null);
    setLoftGuideChoice(null);
  };
  const resetDraftRef = useRef(resetDraft);
  resetDraftRef.current = resetDraft;
  const redoDraftRef = useRef(redoDraft);
  redoDraftRef.current = redoDraft;
  const hasActiveApplyPending = Boolean(current !== null && !current.error);
  const canRedoDraft = Boolean(
    !hasDirtyDraft
    && !hasActiveApplyPending
    && redoDraftSnapshot
    && redoDraftSnapshot.nodes === nodes
    && redoDraftSnapshot.index === index,
  );
  useLayoutEffect(() => {
    if (!onDraft || (!hasDirtyDraft && !hasActiveApplyPending && !canRedoDraft)) return;
    onDraft({
      dirty: hasDirtyDraft || hasActiveApplyPending,
      canRedo: canRedoDraft,
      reset: () => resetDraftRef.current(true),
      redo: () => redoDraftRef.current(),
    });
    return () => onDraft(null);
  }, [onDraft, hasDirtyDraft, hasActiveApplyPending, canRedoDraft, draft, typed, hasExprDraft, nodes, index]);
  useLayoutEffect(() => {
    if(!onFilletStations || !sameDraftScope || stationDraftOrigin.nodes !== nodes || stationDraftOrigin.index !== index || node?.kind !== 'fillet' || !node.radii)return;
    const fractions=node.radii.slice(1,-1).map((point,i)=>{
      const raw=typed[i===0?'stationAt':'station2At'];
      return raw===undefined ? point.fraction ?? NaN : raw.trim() ? Number(raw)/100 : NaN;
    });
    return onFilletStations({nodes,index,original:nodes[index],fractions});
  }, [onFilletStations, sameDraftScope, stationDraftOrigin, node, typed, nodes, index]);
  const readAlignPreview = alignPreview?.read;
  const previewAlignDraft = sameDraftScope && node?.kind === 'align' && !node.suppressed && nodes !== draft && !ordinaryLocked && !hasInvalidNumber;
  useLayoutEffect(() => {
    if (previewAlignDraft && draft[index]?.kind === 'align' && nodes[index]?.kind === 'align') return readAlignPreview?.(draft);
  }, [readAlignPreview, previewAlignDraft, draft, nodes, index]);
  const alignResult = previewAlignDraft ? alignPreview?.result : null;
  const readNodeEditorPreview = nodeEditorPreview?.read;
  const previewNodeDraft = shouldEvaluateNodeEditorPreview({
    sameDraftScope,
    nodeKind: node?.kind,
    suppressed: Boolean(node?.suppressed),
    changed,
    ordinaryLocked,
    hasInvalidNumber,
    hasLengthProblem: Boolean(lengthProblem),
    hasExprDraft,
  });
  useLayoutEffect(() => {
    if (previewNodeDraft && draft[index] && nodes[index]) return readNodeEditorPreview?.(draft);
  }, [readNodeEditorPreview, previewNodeDraft, draft, nodes, index]);
  const liveNodePreviewResult = previewNodeDraft ? nodeEditorPreview?.result : null;
  const oppositeRadiusChanged = index === 3 && nodes.length === 4 && original?.kind === 'sheet-flange'
    && node?.kind === 'sheet-flange' && original.bendRadius !== node.bendRadius;
  const readOppositeRadius = oppositeRadiusPreview?.read;
  const canPreviewOppositeRadius = oppositeRadiusChanged && !!ownRadiusField && !ordinaryLocked && !hasInvalidNumber;
  useLayoutEffect(() => {
    if (canPreviewOppositeRadius) return readOppositeRadius?.(draft);
  }, [readOppositeRadius, canPreviewOppositeRadius, draft]);
  const oppositeRadiusResult = canPreviewOppositeRadius && oppositeRadiusPreview?.result?.nodes === draft
    ? oppositeRadiusPreview.result.result : null;
  const blockOppositeRadiusApply = oppositeRadiusChanged && oppositeRadiusResult?.kind !== 'ready';

  const isDownstreamChildFailure = (err: FeatureFailure | undefined): boolean => {
    if (!err?.feature) return false;
    const failIdx = nodeIndexOf(draft, err.feature);
    return Number.isInteger(failIdx) && failIdx > index;
  };
  const hasLivePreviewError = Boolean(
    !current
    && liveNodePreviewResult?.kind === 'error'
    && !isDownstreamChildFailure(liveNodePreviewResult.error),
  );
  const hasEvaluationError = Boolean(
    current?.error
    && !isDownstreamChildFailure(current.error),
  );

  const bossHoleDepthProblem = (() => {
    if (node?.kind !== 'mounting-boss') return null;
    const holeDia = node.holeDiameter !== undefined ? dimNumber(node.holeDiameter, effectiveParameters) : 0;
    const holeDepth = node.holeDepth !== undefined ? dimNumber(node.holeDepth, effectiveParameters) : 0;
    const height = dimNumber(node.height, effectiveParameters);
    if (Number.isFinite(holeDia) && holeDia > 0 && Number.isFinite(holeDepth) && Number.isFinite(height) && height > 0 && holeDepth > height + 1e-6) {
      return t('plastic.boss.holeDepthExceedsHeight', {
        holeDepth: Math.round(holeDepth * 100) / 100,
        height: Math.round(height * 100) / 100,
      });
    }
    return null;
  })();
  const linearPatternSpacingProblem = (() => {
    if (node?.kind !== 'linear-pattern') return null;
    const spacing = dimNumber(node.spacing, effectiveParameters);
    if (!Number.isFinite(spacing) || spacing <= 0) {
      return t('hud.pattern.validation.spacingPositive');
    }
    return null;
  })();
  const apply = (opener?: HTMLElement, overrideDraft?: ModelNode[]) => {
    const nextNodes = overrideDraft ?? draft;
    const hasChanges = overrideDraft ? nextNodes !== nodes : changed;
    if (!hasChanges || ordinaryLocked || blockOppositeRadiusApply || incompleteInset || hasInvalidNumber || gearModuleProblem || lengthProblem || bossHoleDepthProblem || linearPatternSpacingProblem || frameWallProblem || request.current
      || (!overrideDraft && (hasLivePreviewError || hasEvaluationError))
      || node?.kind === 'extrude' && current?.error?.historyField === 'draft') return;
    setRedoDraftSnapshot(null);
    setModeProblem(null);
    const ticket = {};
    request.current = ticket;
    const ownsDraft = () => request.current === ticket;
    const inlineBatch: InlineParameterBatchItem | undefined =
      Object.keys(pendingParams).length > 0 || pendingPromos.length > 0 || pendingRenames.length > 0
        ? {
            assignments: Object.entries(pendingParams).map(([name, e]) => ({ name, value: e.value, expr: e.expr })),
            promotions: pendingPromos,
            ...(pendingRenames.length > 0 ? { renames: pendingRenames } : {}),
          }
        : undefined;
    const cleanNodes = nextNodes.map(n => {
      if (n && '_preservedKeepTool' in (n as unknown as Record<string, unknown>)) {
        const copy = { ...(n as unknown as Record<string, unknown>) };
        delete copy._preservedKeepTool;
        return copy as unknown as ModelNode;
      }
      return n;
    });
    const result = onApply(cleanNodes, ownsDraft, sourceWidth, inlineBatch);
    if (!result) { retireEvaluation(); return; }
    setEvaluation({ nodes, index });
    void result.then(
      error => {
        if (!ownsDraft()) return;
        request.current = null;
        setEvaluation(error ? { nodes, index, error: extrudeDraftDependentFilletFailure(error, nodes, draft, index) ?? extrudeDraftFailure(error, draft, index) ?? varyingFilletFailure(error, draft, index), opener } : null);
      },
      () => {
        if (!ownsDraft()) return;
        request.current = null;
        setEvaluation(null);
      },
    );
  };
  const close = () => { retireEvaluation(); onClose(); };
  const remove = (opener: HTMLElement) => { retireEvaluation(); onDelete?.(opener); };
  const fieldKeySet = new Set(fields.map(field => field.key));
  const editorNotes = collectNodeEditorNotes(node, fieldKeySet, index, nodes.length);
  const syncedDraftNodes = syncParametricMadeValues({
    format: 'barocss-cad-model',
    schema: 4,
    units: 'mm',
    parameters: effectiveParameters,
    outputs: {},
    nodes: draft,
  } as unknown as StudioDoc).nodes;
  const gearModuleProblem = (() => {
    if (node?.kind !== 'gear') return null;
    const mod = dimNumber(node.module, effectiveParameters);
    const fw = dimNumber(node.faceWidth, effectiveParameters);
    if (!Number.isFinite(mod) || mod <= 0 || !Number.isFinite(fw) || fw <= 0) {
      return t('diagnostic.gear.invalidModule');
    }
    return null;
  })();
  const headerNode = (hasInvalidNumber || Boolean(gearModuleProblem) || hasLivePreviewError || hasEvaluationError) && original
    ? original
    : (syncedDraftNodes[index] ?? node);
  const rawActiveFeatureTitle = headerNode ? formatTreeFeatureLabel(featureLabel(headerNode, index, syncedDraftNodes), locale) : '';
  const activeFeatureTitle = headerNode?.kind === 'subd' && rawActiveFeatureTitle && !/\bSubD\b/i.test(rawActiveFeatureTitle)
    ? `${t('subd.badge')} ${rawActiveFeatureTitle}`
    : rawActiveFeatureTitle;
  const activeFeatureCode = node ? featureId(nodes, index) : '';
  const cellGridWallCheck = validateCellGridNodeWallWidth(node, effectiveParameters);
  const cellGridWallInvalid = !cellGridWallCheck.valid;
  const frameWallProblem = (() => {
    if (node?.kind !== 'frame' && node?.kind !== 'frame-member') return null;
    const sec = node.section;
    if (sec?.kind !== 'rect-tube' && sec?.kind !== 'round-tube') return null;
    const rawWall = typed['s.wall'] !== undefined ? Number(typed['s.wall']) : Number(sec.wall);
    if (!Number.isFinite(rawWall) || rawWall <= 0) return null;
    const minSpan = sec.kind === 'round-tube'
      ? (typed['s.diameter'] !== undefined ? Number(typed['s.diameter']) : Number(sec.diameter))
      : Math.min(
          typed['s.width'] !== undefined ? Number(typed['s.width']) : Number(sec.width),
          typed['s.height'] !== undefined ? Number(typed['s.height']) : Number(sec.height),
        );
    if (!Number.isFinite(minSpan) || minSpan <= 0) return null;
    if (rawWall >= minSpan / 2) {
      return t('hud.frame.wallExceedsSection', { max: String(Math.round((minSpan / 2) * 100) / 100) });
    }
    return null;
  })();
  const applyDisabledReason = resolveNodeEditorApplyDisabledReason({
    changed,
    ordinaryLocked,
    blockOppositeRadiusApply,
    incompleteInset,
    hasInvalidNumber: hasInvalidNumber || cellGridWallInvalid || Boolean(bossHoleDepthProblem) || Boolean(linearPatternSpacingProblem) || Boolean(frameWallProblem),
    hasLengthProblem: Boolean(lengthProblem),
    hasActiveEvaluationPending: current !== null && !current.error,
    hasExtrudeDraftError: Boolean(current !== null && node?.kind === 'extrude' && current.error?.historyField === 'draft'),
    hasLivePreviewError,
    hasEvaluationError,
  });
  const applyDisabled = applyDisabledReason !== null;
  const applyDisabledReasonText = cellGridWallInvalid
    ? t('cellGrid.validation.wallExceedsCell', { wall: cellGridWallCheck.wallWidth, cell: cellGridWallCheck.cellSize })
    : frameWallProblem
      ?? bossHoleDepthProblem
      ?? linearPatternSpacingProblem
      ?? (applyDisabledReason
        ? formatNodeEditorApplyDisabledReason(applyDisabledReason, locale)
        : null);
  return (
    <div className="node-editor" onKeyDown={event => {
      if (
        (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')
        && !event.nativeEvent.isComposing
        && event.keyCode !== 229
        && event.target instanceof HTMLElement
        && !event.target.closest('button')
        && !(event.target instanceof HTMLTextAreaElement)
      ) {
        const isInputField = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
        if (event.metaKey || event.ctrlKey || !isInputField || ((changed || hasDirtyDraft) && !applyDisabledReason)) {
          event.preventDefault();
          event.stopPropagation();
          apply(event.target);
        } else {
          event.preventDefault();
          event.stopPropagation();
          const container = event.currentTarget;
          const inputs = Array.from(container.querySelectorAll<HTMLElement>('input:not([disabled]):not([type="range"])'));
          const curIdx = inputs.indexOf(event.target);
          const nextInput = curIdx >= 0 ? inputs[curIdx + 1] : undefined;
          // Never auto-focus a select dropdown on Enter, which can open its popup unexpectedly (#2019).
          if (nextInput instanceof HTMLInputElement && nextInput.type !== 'range') {
            nextInput.focus();
            nextInput.select();
          } else {
            event.target.blur();
          }
        }
      }
      else if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && (event.code === 'KeyZ' || event.key.toLowerCase() === 'z') && (hasDirtyDraft || hasActiveApplyPending)) {
        event.preventDefault();
        event.stopPropagation();
        resetDraft(true);
      }
      else if (
        (event.metaKey || event.ctrlKey)
        && !event.altKey
        && ((event.shiftKey && (event.code === 'KeyZ' || event.key.toLowerCase() === 'z'))
          || (!event.shiftKey && (event.code === 'KeyY' || event.key.toLowerCase() === 'y')))
        && canRedoDraft
      ) {
        event.preventDefault();
        event.stopPropagation();
        redoDraft();
      }
      else if (event.key === 'Escape' && draftFaceReplacement?.view) {
        event.preventDefault(); event.stopPropagation(); draftFaceReplacement.cancel();
      } else if (event.key === 'Escape' && shellFaceReplacement?.draft) {
        event.preventDefault(); event.stopPropagation(); shellFaceReplacement.cancel();
      } else if (event.key === 'Escape') close();
      else if (event.key === 'Delete' && onDelete && !ordinaryLocked && event.target instanceof HTMLElement
        && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) {
        event.preventDefault();
        event.stopPropagation();
        remove(event.target);
      }
    }}>
      <div className="card-title" style={{ marginTop: 10 }}>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="shrink-0">{t('nodeEditor.editFeature')}</span>
          {activeFeatureTitle && (
            <span
              className="max-w-full whitespace-normal break-words rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground/90"
              data-node-editor-target-name={activeFeatureTitle}
              data-node-editor-target-id={activeFeatureCode}
              title={activeFeatureCode ? `${activeFeatureTitle} (${activeFeatureCode})` : activeFeatureTitle}
            >
              {activeFeatureTitle}
            </span>
          )}
        </span>
        <ToolIconButton size="tiny" aria-label={t('nodeEditor.closeEditor')} onClick={close}><Icon name="close" small /></ToolIconButton>
      </div>
      {node?.kind === 'revolve' && !fieldKeySet.has('sketchAxis') && <div className="field"><span>{t('nodeEditor.axisLabel')}</span><span>{node.axisRef
        ? t('nodeEditor.linkedEdge', { edge: node.axisRef.edge }) : node.dir ? t('nodeEditor.fixedEdge') : t('nodeEditor.sketchAxis', { axis: node.axis.toUpperCase() })}</span></div>}
      {node?.kind === 'loft' && node.sections.length === 2 && !node.guide && <div className="field"><span>{t('nodeEditor.modeLabel')}</span><span>{node.guides ? t('nodeEditor.loftTwoGuides') : t('nodeEditor.loftRuledTwoSections')}</span></div>}
      {node?.kind === 'sweep-curve' && <SweepHistoryInputs sweep={node} profile={draft[node.sketch]} parameters={parameters} />}
      {sharedHolePair && <div role="group" aria-label={t('nodeEditor.sharedHole.groupAria')}>
        <div className="small">{t('nodeEditor.sharedHole.summary', {
          throughDia: formatCleanNum(Number(sharedHolePair.first.radius) * 2),
          cbDia: formatCleanNum(Number(sharedHolePair.second.radius) * 2),
          cbDepth: formatCleanNum(Number(sharedHolePair.second.depth)),
        })}</div>
        <div className="small">{sharedHolePair.first.pattern
          ? ('step' in sharedHolePair.first.pattern
              ? t('nodeEditor.sharedHole.centreCopiesStep', {
                  cx: formatCleanNum(Number(sharedHolePair.first.center[0])),
                  cy: formatCleanNum(Number(sharedHolePair.first.center[1])),
                  count: sharedHolePair.first.pattern.count,
                  sx: formatCleanNum(Number(sharedHolePair.first.pattern.step[0])),
                  sy: formatCleanNum(Number(sharedHolePair.first.pattern.step[1])),
                })
              : t('nodeEditor.sharedHole.centreCopiesCircle', {
                  cx: formatCleanNum(Number(sharedHolePair.first.center[0])),
                  cy: formatCleanNum(Number(sharedHolePair.first.center[1])),
                  count: sharedHolePair.first.pattern.count,
                  ax: formatCleanNum(Number(sharedHolePair.first.pattern.about[0])),
                  ay: formatCleanNum(Number(sharedHolePair.first.pattern.about[1])),
                }))
          : t('nodeEditor.sharedHole.centreOne', {
              cx: formatCleanNum(Number(sharedHolePair.first.center[0])),
              cy: formatCleanNum(Number(sharedHolePair.first.center[1])),
            })}</div>
        <div className="cad-scope-row">
          <Button type="button" variant="outline" size="sm" disabled={ordinaryLocked || changed || hasInvalidNumber || Object.keys(typed).length > 0 || !sameDraftScope}
            onClick={onEditSharedHoleLayout}>{t('nodeEditor.sharedHole.editButton')}</Button>
          <InfoTip title={t('nodeEditor.sharedHole.tipTitle')} desc={t('nodeEditor.sharedHole.tipDesc')} auditId="shared-hole-layout-help" />
        </div>
      </div>}
      {node?.kind === 'hole' && <HoleHistoryInputs hole={node} doc={doc} index={index} editableEnds={fieldKeySet.has('end')}
        drillDiameter={typed.dia ?? (diameterField?.kind === 'number' ? diameterField.get(draft) : undefined)} />}
      {node?.kind === 'hole' && (() => {
        const angleInfo = extractCylindricalHoleAngle(node, doc);
        if (!angleInfo) return null;
        return (
          <label className="field" data-hole-reedit-angle="true">
            <span>{t('viewport.gizmo.holeAngle')} (°)</span>
            <input
              type="number"
              step={1}
              min={-360}
              max={360}
              aria-label={`${t('viewport.gizmo.holeAngle')} (°)`}
              disabled={ordinaryLocked || !!node.suppressed}
              value={angleInfo.angleDeg}
              onChange={e => {
                const nextDeg = Number(e.target.value);
                if (!Number.isFinite(nextDeg)) return;
                retireEvaluation();
                setDraft(current => current.map((item, k) => (
                  k === index && item.kind === 'hole'
                    ? applyCylindricalHoleAngle(item, nextDeg, angleInfo)
                    : item
                )));
              }}
            />
          </label>
        );
      })()}
      {node?.kind === 'shaft' && (() => {
        const cx = Number(node.center?.[0] ?? 0);
        const cy = Number(node.center?.[1] ?? 0);
        const cz = Number(node.from ?? 0);
        const updateShaftPlacement = (nextX: number, nextY: number, nextZ: number) => {
          if (![nextX, nextY, nextZ].every(Number.isFinite)) return;
          retireEvaluation();
          setDraft(current => current.map((item, k) => (
            k === index && item.kind === 'shaft'
              ? { ...item, center: [nextX, nextY], ...(Math.abs(nextZ) > 1e-9 ? { from: nextZ } : { from: 0 }) }
              : item
          )));
        };
        return (
          <div className="contents" data-shaft-reedit-placement="true">
            <label className="field">
              <span>Axis X (mm)</span>
              <input
                type="number"
                step={1}
                aria-label={t('ne.axisXAria')}
                disabled={ordinaryLocked || !!node.suppressed}
                value={Number.isFinite(cx) ? cx : 0}
                onChange={e => updateShaftPlacement(Number(e.target.value), cy, cz)}
              />
            </label>
            <label className="field">
              <span>Axis Y (mm)</span>
              <input
                type="number"
                step={1}
                aria-label={t('ne.axisYAria')}
                disabled={ordinaryLocked || !!node.suppressed}
                value={Number.isFinite(cy) ? cy : 0}
                onChange={e => updateShaftPlacement(cx, Number(e.target.value), cz)}
              />
            </label>
            <label className="field">
              <span>Position Z (mm)</span>
              <input
                type="number"
                step={1}
                aria-label={t('ne.posZAria')}
                disabled={ordinaryLocked || !!node.suppressed}
                value={Number.isFinite(cz) ? cz : 0}
                onChange={e => updateShaftPlacement(cx, cy, Number(e.target.value))}
              />
            </label>
          </div>
        );
      })()}
      {node?.kind === 'extrude' && node.cutDepth === 'through' && !fieldKeySet.has('cutDepthMode') && <div className="field"><span>{t('nodeEditor.depth')}</span><span>{t('nodeEditor.throughAll')}</span></div>}
      {node?.kind === 'fillet' && node.radii && <FilletEndpointNotice locations={filletEndpoints ?? { reason: t('nodeEditor.filletEndpointsUnavailable') }} />}
      {filletType && <FilletTypeFields type={filletType} mode={draft[index]?.kind === 'fillet' && draft[index].radii ? 'varying' : 'constant'} section={node?.kind === 'fillet' ? node.section : undefined} continuity={node?.kind === 'fillet' ? node.continuity : undefined} hideSection={fieldKeySet.has('filletSection')} hideMode={fieldKeySet.has('filletRadiusMode')} fixed />}
      <TierAKernelControls
        node={node}
        nodes={draft}
        nodeIndex={index}
        parameters={effectiveParameters}
        disabled={ordinaryLocked || !!node?.suppressed}
        onPatch={patched => {
          retireEvaluation();
          setDraft(current => current.map((item, k) => (k === index ? patched : item)));
        }}
        onSubmitPatch={(patched, opener) => {
          const nextDraft = draft.map((item, k) => (k === index ? patched : item));
          setDraft(nextDraft);
          apply(opener ?? undefined, nextDraft);
        }}
      />
      {doc && node?.kind === 'sketch' && node.projectedRefs && node.projectedRefs.length > 0 && (() => {
        const health = inspectCommittedSketchProjectionHealth(doc, index);
        if (health.brokenCount > 0) {
          return (
            <div
              className="mt-2 border-t border-border/50 pt-2 text-[12px] text-amber-300"
              role="alert"
              data-node-broken-projections={String(health.brokenCount)}
            >
              ⚠ {t('sketch.projectedLinks.brokenNodeNotice', { count: health.brokenCount })}
            </div>
          );
        }
        return (
          <div
            className="mt-2 border-t border-border/50 pt-2 text-[12px] text-muted-foreground"
            data-node-linked-projections={String(health.total)}
          >
            {t('sketch.projectedLinks.linkedSummary', { count: health.total })}
          </div>
        );
      })()}
      {onEditSketch && <Button variant="outline" size="sm" aria-label={t('nodeEditor.editSketch')} title={t('nodeEditor.reopenSketchTip')} onClick={() => { retireEvaluation(); onEditSketch(); }}><Icon name="draw" small /> {t('nodeEditor.editSketch')}</Button>}
      {insetBinding && insetTarget !== undefined && insetTargetNode && <div role="group" aria-label={t('nodeEditor.linkedInsetAria')}>
        <div className="field"><span>{t('nodeEditor.insetSourceFace')}</span><span className="break-all">{insetBinding.face}</span></div>
        <div className="field"><span>{t('nodeEditor.sketchTarget')}</span><span>{formatTreeFeatureLabel(featureLabel(insetTargetNode, insetTarget, nodes), locale)} ({featureId(nodes, insetTarget)})</span></div>
        {(!insetField || draftingInsetDistance) && <div className="field"><span>{t('nodeEditor.appliedInsetDistance')}</span><span>{insetBinding.insetMM} mm</span></div>}
        {insetRelinkProblem && !draftingInsetDistance && <p className="small muted">{insetRelinkProblem}</p>}
        {onRelinkInset && <p className="small muted">{t('nodeEditor.relinkInsetHint')}</p>}
      </div>}
      {onRelinkInset && <Button variant="outline" size="sm" type="button" disabled={pending || changed || hasInsetDraft || onRelinkInset.reviewing}
        onClick={event => { retireEvaluation(); onRelinkInset.start(event.currentTarget); }}>{t('nodeEditor.replaceInsetSource')}</Button>}
      {onDetachInset && <Button variant="outline" size="sm" type="button" disabled={pending || changed || incompleteInset}
        onClick={() => { retireEvaluation(); onDetachInset(); }}>{t('nodeEditor.detachInset')}</Button>}
      {insetSourceWidth !== undefined && <div className="field"><span>{t('nodeEditor.sourceWidth')}</span><span className="num">
        <input type="number" step="any" aria-label={t('nodeEditor.sourceWidth')} value={typed.sourceWidth ?? insetSourceWidth} disabled={pending}
          onChange={event => { retireEvaluation(); setTyped(values => ({ ...values, sourceWidth: event.target.value })); }} /><em>mm</em>
      </span></div>}
      {linearPattern && <div className="field"><span>{t('nodeEditor.distanceMode')}</span>
        <span className="flex min-w-0 items-center gap-1">
          <Select
            value={linearPattern.kind === 'linear-pattern' ? 'spacing' : 'span'}
            disabled={pending}
            onValueChange={v => changeDistanceMode(v as LinearPatternDistanceMode)}
          >
            <SelectTrigger size="sm" aria-label={t('nodeEditor.distanceMode')} className="h-7 flex-1 text-[12px]">
              <SelectValue>
                {linearPattern.kind === 'linear-pattern' ? t('nodeEditor.distanceModeSpacing') : t('nodeEditor.distanceModeSpan')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="spacing">{t('nodeEditor.distanceModeSpacing')}</SelectItem>
              <SelectItem value="span">{t('nodeEditor.distanceModeSpan')}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-7 shrink-0 px-1.5 text-[11px]"
            data-linear-pattern-flip="true"
            disabled={ordinaryLocked}
            aria-label={t('hud.flipLinearPatternDirection')}
            title={t('hud.flipLinearPatternDirection')}
            onClick={() => {
              retireEvaluation();
              setDraft(current => current.map((item, k) => {
                if (k !== index || (item.kind !== 'linear-pattern' && item.kind !== 'linear-span-pattern')) return item;
                const baseDir: [number, number, number] = item.direction
                  ? [item.direction[0], item.direction[1], item.direction[2]]
                  : item.axis === 'x'
                    ? [1, 0, 0]
                    : item.axis === 'y'
                      ? [0, 1, 0]
                      : [0, 0, 1];
                return {
                  ...item,
                  direction: [-baseDir[0] || 0, -baseDir[1] || 0, -baseDir[2] || 0] as [number, number, number],
                };
              }));
            }}
          >
            ⇄
          </Button>
        </span>
      </div>}
      {node?.kind === 'sew' && <SewSourceList names={node.names} />}
      {splitProblem && <p role="status" className="hud-error">{splitProblem}</p>}
      {node?.kind === 'face-end-extrude' && <div className="field">
        <span>{t('nodeEditor.endFace')}</span><span>{node.target.face}</span>
      </div>}
      {node?.kind === 'face-end-extrude' && readFaceEndDistance && <Button variant="outline" size="sm" type="button" disabled={pending || readingEnd || !!node.suppressed}
        onClick={() => void detach()}>{t('nodeEditor.detachToDistance')}</Button>}
      {planeAttachment && <div role="group" aria-label={t('nodeEditor.planeAttachmentAria')} data-plane-attachment-status={planeAttachment.status}>
        <div className="field"><span>{t('nodeEditor.plane')}</span><span>{humanizePlaneAttachmentLabel(planeAttachment.sourceLabel, locale)}</span></div>
        {planeAttachment.status !== 'ok' && <div className="hud-error" role="status">{planeAttachment.reason}</div>}
        <div className="row-actions">
          {planeAttachment.canFreezeFixedPlane && <Button variant="outline" size="sm" type="button" data-action="use-fixed-plane" disabled={ordinaryLocked || changed}
            onClick={() => applyFixedPlane()}>{t('nodeEditor.useFixedPlane')}</Button>}
          {planeAttachment.status !== 'ok' && !planeAttachment.canFreezeFixedPlane && <Button variant="outline" size="sm" type="button" data-action="rebind-xy-plane" disabled={ordinaryLocked || changed}
            onClick={() => applyFixedPlane({ origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] })}>{t('nodeEditor.useXyFixedPlane')}</Button>}
        </div>
      </div>}
      {savedFeatureEdit && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); savedFeatureEdit.start(); }}>{savedFeatureEdit.label}</Button>}
      {savedPathEdit && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); savedPathEdit.start(); }}>{savedPathEdit.label}</Button>}
      {savedPartialRadiusSourceEdit && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); savedPartialRadiusSourceEdit.start(); }}>{savedPartialRadiusSourceEdit.label}</Button>}
      {savedReliefShapeEdit && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); savedReliefShapeEdit.start(); }}>{savedReliefShapeEdit.label}</Button>}
      {onEditDraft && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); onEditDraft(); }}>{node?.kind === 'draft' && node.hingeEdge !== undefined ? t('nodeEditor.editPivotFace') : t('nodeEditor.editDraft')}</Button>}
      {onEditOffset && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); onEditOffset(); }}>{t('nodeEditor.editOffset')}</Button>}
      {onReplaceAxis && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); onReplaceAxis(); }}>{t('nodeEditor.replaceAxis')}</Button>}
      {onPickEndFace && <Button variant="outline" size="sm" type="button" disabled={pending || changed}
        onClick={() => { retireEvaluation(); onPickEndFace(); }}>{nodes[index]?.kind === 'face-end-extrude' ? 'Change end face' : 'Set end face'}</Button>}
      {draftFaceReplacement && (draftFaceReplacement.view ? <>
        <div role="status" className="small break-all">{draftFaceReplacement.view.kind === 'picking'
          ? draftFaceReplacement.view.error ?? 'Select the cut face on the held Draft body. If it is hidden behind the other half, cancel, hide that half, and restart.'
          : draftFaceReplacement.view.kind === 'pending' ? 'Checking the replacement Draft preview…'
          : `Draft replacement preview: ${draftFaceReplacement.view.name}`}</div>
        <div className="row-actions">
          <Button type="button" variant="default" size="sm" className="primary" disabled={draftFaceReplacement.view.kind !== 'ready'}
            onClick={() => draftFaceReplacement.apply()}>{t('nodeEditor.applyFaceReplacement')}</Button>
          <Button type="button" variant="outline" size="sm" onClick={draftFaceReplacement.repick}>{t('nodeEditor.chooseFaceAgain')}</Button>
          <Button type="button" variant="outline" size="sm" onClick={draftFaceReplacement.cancel}>{t('nodeEditor.cancelFaceReplacement')}</Button>
        </div>
      </> : <Button type="button" variant="outline" size="sm" disabled={ordinaryLocked || changed || hasInvalidNumber || Object.keys(typed).length > 0 || !sameDraftScope}
        onClick={() => { retireEvaluation(); draftFaceReplacement.start(); }}>{t('nodeEditor.replaceFace')}</Button>)}
      {shellFaceReplacement && (shellFaceReplacement.draft ? <>
        <div role="status" className="small break-all">
          {shellFaceReplacement.draft.error
            ?? (shellFaceReplacement.draft.name
              ? `Selected opening face: ${shellFaceReplacement.draft.name}`
              : 'Select the verified planar candidate opening face on this feature’s body.')}
        </div>
        <div className="row-actions">
          <Button type="button" variant="default" size="sm" className="primary" aria-label={t('ne.applyFaceReplaceAria')}
            disabled={changed || shellFaceReplacement.draft.pending || !shellFaceReplacement.draft.name}
            onClick={shellFaceReplacement.apply}>{t('nodeEditor.applyFace')}</Button>
          <Button type="button" variant="outline" size="sm" aria-label={t('ne.cancelFaceReplaceAria')}
            onClick={shellFaceReplacement.cancel}>{t('nodeEditor.cancel')}</Button>
        </div>
      </> : <Button type="button" variant="outline" size="sm" disabled={ordinaryLocked || changed || hasInvalidNumber || !sameDraftScope}
        onClick={() => { retireEvaluation(); shellFaceReplacement.start(); }}>{t('nodeEditor.replaceFace')}</Button>)}
      {edgeReplacement && (edgeReplacement.draft ? <>
        {edgeReplacement.group ? <div role="group" aria-label={node?.kind === 'chamfer' ? 'Chamfer edge replacements' : 'Fillet edge replacements'}>
          {edgeReplacement.group.references.map((name, slot) => <div className="row-actions" key={name}>
            <Button variant="outline" size="sm" type="button" aria-pressed={edgeReplacement.group?.slot === slot}
              disabled={edgeReplacement.draft?.pending} onClick={() => edgeReplacement.selectSlot?.(slot)}>
              {['Pick first edge', 'Pick second edge', 'Pick third edge'][slot]}
            </Button>
            <span className="small break-all" role="status">{edgeReplacement.group?.picks[slot] ?? name}</span>
          </div>)}
        </div> : <span className="small break-all" role="status">{edgeReplacement.draft.name ?? 'Select an edge on the feature body.'}</span>}
        {edgeReplacement.draft.endpoints && node?.kind === 'fillet' && node.radii && <div className="small" role="status">
          <div>This choice assigns the saved Start/End radii to the new edge in the displayed direction. Interior positions keep their saved fractions.</div>
          <div>Start R{heldFinishRadiusText(node.radii[0].radius,parameters)} → ({edgeReplacement.draft.endpoints.start.join(', ')})</div>
          {edgeReplacement.draft.endpoints.stations?.map((station,i)=><div key={station.label}>{station.label} {station.fraction*100}% R{heldFinishRadiusText(node.radii![i+1].radius,parameters)} → ({station.at.join(', ')})</div>)}
          <div>End R{heldFinishRadiusText(node.radii.at(-1)!.radius,parameters)} → ({edgeReplacement.draft.endpoints.end.join(', ')})</div>
        </div>}
        <div className="row-actions">
          <Button variant="default" size="sm" className="primary" type="button" aria-label={edgeReplacement.grouped ? 'Apply edge replacements' : 'Apply edge replacement'}
            disabled={changed || edgeReplacement.draft.pending || (edgeReplacement.group
              ? !edgeReplacement.group.picks.every(Boolean) : !edgeReplacement.draft.name)}
            onClick={edgeReplacement.apply}>{edgeReplacement.grouped ? 'Apply edges' : 'Apply edge'}</Button>
          <Button variant="outline" size="sm" type="button" aria-label={t('ne.cancelEdgeReplaceAria')} onClick={edgeReplacement.cancel}>{t('common.cancel')}</Button>
        </div>
      </> : <Button variant="outline" size="sm" type="button" disabled={pending || changed || hasInvalidNumber || !sameDraftScope} onClick={() => { retireEvaluation(); edgeReplacement.start(); }}>{edgeReplacement.grouped ? 'Replace edges' : 'Replace edge'}</Button>)}
      {readingEnd && <div className="empty" role="status">Reading exact distance…</div>}
      {node?.kind === 'shaft' && node.steps.some(step => (step.grooves?.length ?? 0) > 1) && <p className="empty" role="status">Groove positions are editable only on steps with one groove. Moving multiple grooves past one another can change named references.</p>}
      {node?.kind === 'lip-groove' && (
        <div className="field" data-lip-groove-rim-face="true">
          <span>{t('hud.lipGroove.rimFace')}</span>
          <span className="truncate font-mono text-xs">{humanizeFaceName(node.face, doc)}</span>
        </div>
      )}
      {(node?.kind === 'mounting-boss' || node?.kind === 'snap-fit' || node?.kind === 'vent') && node.face && (
        <div className="field" data-plastic-target-face={node.kind}>
          <span>{t('nodeEditor.sourceFace')}</span>
          <span className="truncate font-mono text-xs">{humanizeFaceName(node.face, doc)}</span>
        </div>
      )}
      {node?.kind === 'align' && <>
        <div className="field"><span>{t('nodeEditor.sourceFace')}</span><span>{humanizeFaceName(node.source.face, doc)}</span></div>
        {readAlignTargets ? <AlignHistoryTarget key={index} value={node.target} disabled={ordinaryLocked || !!node.suppressed} read={readAlignTargets}
          onChange={target => {
            retireEvaluation();
            setDraft(current => current.map((item, k) => k === index && item.kind === 'align' ? { ...item, target } : item));
          }} /> : <div className="field"><span>{t('plane' in node.target ? 'nodeEditor.targetPlane' : 'nodeEditor.targetFace')}</span><span>{'plane' in node.target ? t('nodeEditor.planeIndex', { n: node.target.plane + 1 }) : humanizeFaceName(node.target.face, doc)}</span></div>}
      </>}
      {drillTotalDepth !== null && Number.isFinite(drillTotalDepth) && <div className="field"><span>{t('nodeEditor.totalDepth')}</span><span>{drillTotalDepth.toFixed(3)} mm · 118° point</span></div>}
      {cutSource && (
        <div className="field">
          <span>{t(cutSourceFieldKey)}</span>
          <span>{formatTreeFeatureLabel(cutSource.replace(/\s*\(n\d+\)\s*$/i, ''), locale)}</span>
        </div>
      )}
      {node?.kind === 'curve-body-pattern' && (() => {
        const pathObj = (node.path && typeof node.path === 'object' ? node.path : null) as { sketch?: unknown; skeleton?: unknown } | null;
        const activeSketchIdx = typeof pathObj?.sketch === 'number' && Number.isInteger(pathObj.sketch) ? pathObj.sketch : null;
        const activeSkeletonIdx = typeof pathObj?.skeleton === 'number' && Number.isInteger(pathObj.skeleton) ? pathObj.skeleton : null;
        const guideValue = activeSketchIdx !== null
          ? `sketch:${activeSketchIdx}`
          : activeSkeletonIdx !== null
            ? `skeleton:${activeSkeletonIdx}`
            : '';
        const guideCandidates: { value: string; label: string }[] = [];
        for (let i = 0; i < Math.min(index, draft.length); i++) {
          const cand = draft[i];
          if (!cand || cand.suppressed) continue;
          if (cand.kind === 'sketch' || cand.kind === 'driven-sketch') {
            let lbl: string = cand.kind;
            try { lbl = featureLabel(cand, i, draft); } catch { /* fallback to kind */ }
            guideCandidates.push({ value: `sketch:${i}`, label: `#${i + 1} ${formatTreeFeatureLabel(lbl, locale)}` });
          } else if (cand.kind === 'skeleton') {
            let lbl: string = cand.kind;
            try { lbl = featureLabel(cand, i, draft); } catch { /* fallback to kind */ }
            guideCandidates.push({ value: `skeleton:${i}`, label: `#${i + 1} ${formatTreeFeatureLabel(lbl, locale)}` });
          }
        }
        const selectedCandidate = guideCandidates.find(opt => opt.value === guideValue);
        return (
          <div
            className="mb-1.5 flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 p-2"
            data-node-editor-curve-guide="true"
          >
            <div className="text-[12px] font-medium text-foreground">{t('hud.pattern.guideCurve')}</div>
            <Select
              value={guideValue}
              disabled={ordinaryLocked || !!node.suppressed || guideCandidates.length === 0}
              onValueChange={next => {
                if (next.startsWith('sketch:')) {
                  const skIdx = Number(next.slice('sketch:'.length));
                  if (Number.isInteger(skIdx)) {
                    retireEvaluation();
                    setDraft(current => current.map((item, k) => k === index && item.kind === 'curve-body-pattern' ? { ...item, path: { sketch: skIdx } } : item));
                  }
                } else if (next.startsWith('skeleton:')) {
                  const skIdx = Number(next.slice('skeleton:'.length));
                  if (Number.isInteger(skIdx)) {
                    retireEvaluation();
                    setDraft(current => current.map((item, k) => k === index && item.kind === 'curve-body-pattern' ? { ...item, path: { skeleton: skIdx } } : item));
                  }
                }
              }}
            >
              <SelectTrigger className="h-7 w-full text-[12px]" aria-label={t('hud.pattern.guideCurve')} data-node-editor-curve-guide-select="true">
                <SelectValue>
                  {selectedCandidate ? selectedCandidate.label : (guideValue || '—')}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {guideCandidates.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {activeSketchIdx !== null && onEditGuideSketch && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="h-7 w-full whitespace-nowrap text-[12px]"
                data-node-editor-edit-guide-sketch="true"
                onClick={() => onEditGuideSketch(activeSketchIdx)}
              >
                {t('hud.pattern.editGuideSketch')}
              </Button>
            )}
            {activeSkeletonIdx !== null && onEditGuideSkeleton && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="h-7 w-full whitespace-nowrap text-[12px]"
                data-node-editor-edit-guide-skeleton="true"
                onClick={() => onEditGuideSkeleton(activeSkeletonIdx)}
              >
                {t('hud.pattern.editGuideSketch')}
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
                    data-node-editor-new-guide-sketch="true"
                    onClick={onCreateGuideSketch}
                  >
                    {t('hud.pattern.add2dSketch')}
                  </Button>
                )}
                {onCreate3DGuideSketch && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 whitespace-nowrap px-1.5 text-[11px]"
                    data-node-editor-new-guide-3d-sketch="true"
                    onClick={onCreate3DGuideSketch}
                  >
                    {t('hud.pattern.add3dSketch')}
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })()}
      {(node?.kind === 'fillet' || node?.kind === 'chamfer') && node.edges.length > 0 && (
        <div className="field" data-node-editor-target-edges={node.edges.length}>
          <span>{t('nodeEditor.targetEdges')}</span>
          <span className="truncate text-[12px] text-muted-foreground" title={node.edges.join(', ')}>
            {t('nodeEditor.edgeCount', { count: node.edges.length })}
          </span>
        </div>
      )}
      {(node?.kind === 'thicken' || node?.kind === 'reverse-surface') && (() => {
        const parentIdx = node.parent?.node;
        const parentNode = typeof parentIdx === 'number' ? draft[parentIdx] : undefined;
        const parentLabel = parentNode
          ? formatTreeFeatureLabel(featureLabel(parentNode, parentIdx!, draft), locale)
          : (typeof parentIdx === 'number' ? `#${parentIdx + 1}` : '—');
        return (
          <div className="field" data-node-editor-thicken-target="true">
            <span>{t('nodeEditor.targetSurface')}</span>
            <span className="truncate text-[12px] text-muted-foreground" title={parentLabel}>{parentLabel}</span>
          </div>
        );
      })()}
      {node?.kind === 'defeature' && (() => {
        const detectedChamfers = draft.slice(0, index).flatMap(item => {
          if (item.kind !== 'chamfer' || item.suppressed) return [];
          const leg = dimNumber(item.distance, effectiveParameters);
          if (!Number.isFinite(leg) || leg <= 0) return [];
          const hyp = Math.round(leg * Math.SQRT2 * 100) / 100;
          return [`W=${hyp} mm (D=${Math.round(leg * 100) / 100} mm)`];
        });
        if (detectedChamfers.length === 0) return null;
        return (
          <div
            className="rounded border border-border/70 bg-muted/40 px-2 py-1 text-[11.5px] text-muted-foreground"
            data-defeature-detected-chamfers="true"
          >
            {t('defeature.detectedChamfers', { summary: detectedChamfers.join(', ') })}
          </div>
        );
      })()}
      {node?.kind === 'transform-face' && node.mode === 'rotate' && (
        <div className="flex items-center gap-1" data-transform-face-axis-presets="true">
          {([
            ['x', 'transformFace.preset.xAxis'],
            ['y', 'transformFace.preset.yAxis'],
            ['z', 'transformFace.preset.zAxis'],
          ] as const).map(([axisKey, labelKey]) => (
            <Button
              key={axisKey}
              type="button"
              variant="outline"
              size="xs"
              className="h-6 flex-1 text-[11px]"
              onClick={() => {
                setDraft(prev => prev.map((n, k) => (k === index && n.kind === 'transform-face' ? { ...n, axis: axisKey } : n)));
              }}
            >
              {t(labelKey)}
            </Button>
          ))}
        </div>
      )}
      {node?.kind === 'mesh' && fields.length === 0 && (
        <div
          className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[12px] leading-snug text-muted-foreground"
          role="note"
          data-node-editor-mesh-readonly="true"
        >
          {t('designPlugins.mold.meshReadOnlyNotice')}
        </div>
      )}
      {fields.length ? fields.map(f => {
        const rule = f.kind === 'number' ? historyNumberRule(draft, index, f.key) : undefined;
        const numberBounds = featureNumberBounds(rule);
        const invalidDimension = invalidDimensions.some(item => item.field === f);
        const range = rule === 'open-unit' || (typeof rule === 'object' && 'rangeMin' in rule && (rule.unit === 'ratio' || rule.unit === 'unitless'))
          ? featureNumberRange(rule)
          : f.kind === 'number' && f.integerRange
            ? t('hud.validation.wholeNumberRange', { min: f.integerRange.min, max: f.integerRange.max })
            : rule && invalidDimension
              ? featureNumberRange(rule)
              : null;
        const rangeId = invalidDimension && rule !== 'open-unit' ? `history-invalid-${f.key}` : range ? `history-range-${f.key}` : undefined;
        const guideField = loftGuides && /^loftGuideControl([01])([01])$/.exec(f.key);
        const guide = guideField && loftGuides?.[guideField[1] === '0' ? 0 : 1];
        const guideId = guideField ? `${guideDescriptionId}-${guideField[1]}` : undefined;
        const guideX = guideField?.[2] === '0';
        const failedGuideX = !!guideGapError && guideX;
        const interiorProblem = interiorProblems[f.key as FilletInteriorKey];
        const interiorId = `history-fillet-interior-${f.key}`;
        const opposedLength = opposedLengths.get(f.key);
        const opposedId = `${opposedLengthErrorId}-${f.key}`;
        const countersinkFieldInvalid = (f.key === 'csk' && !!countersinkProblem) || (f.key === 'depth' && !!countersinkProblem?.startsWith('Depth'));
        const description = [opposedLength && opposedId, rangeId, guideId, interiorProblem && interiorId, countersinkFieldInvalid && countersinkErrorId, failedGuideX && `${guideDescriptionId}-gap`].filter(Boolean).join(' ') || undefined;
        const selectedGuide = f.kind === 'choice' && f.key === 'loftGuide' && sameDraftScope
          ? f.options.find(option => option.value === loftGuideChoice)?.value : undefined;
        const refusedHistoryField = current?.error?.historyField === f.key;
        const extrudeFailure = node?.kind === 'extrude' && f.key === 'draft' && refusedHistoryField ? current?.error : undefined;
        const parsedLabel = splitFieldLabel(f.label);
        const isCylinderHeightField = node?.kind === 'extrude' && (node.made?.command === 'cylinder' || node.made?.command === 'box') && parsedLabel.displayLabel === 'Depth';
        const isSnapFitDirectionField = node?.kind === 'snap-fit' && f.key === 'direction';
        const isVentAngleField = node?.kind === 'vent' && f.key === 'angle';
        const isSurfaceExtrudeSymDistance =
          node?.kind === 'surface-extrude'
          && f.key === 'distance'
          && Boolean((node as { symmetric?: boolean; extent?: string }).symmetric || (node as { extent?: string }).extent === 'symmetric' || (node as { extent?: string }).extent === 'sym');
        const labelKey = isCylinderHeightField
          ? 'nodeEditor.field.height'
          : isSurfaceExtrudeSymDistance
            ? 'surface.extrude.totalDistance'
            : isSnapFitDirectionField
              ? 'hud.field.hookDirection'
              : isVentAngleField
                ? 'hud.field.patternAngle'
                : NODE_FIELD_LABEL_I18N[parsedLabel.displayLabel];
        const localizedDisplayLabel = labelKey
          ? t(labelKey)
          : (translateNodeEditorFieldLabel(parsedLabel.displayLabel, locale) ?? translateNodeFieldLabel(locale, parsedLabel.displayLabel));
        const currentNumeric = f.kind === 'number' ? Number(typed[f.key] ?? f.get(draft)) : NaN;
        const isZeroAuto = f.kind === 'number' && !!parsedLabel.zeroMeaning && currentNumeric === 0;
        const cbDepthExceedsWarning = (() => {
          if (node?.kind !== 'hole') return null;
          const isCbDepthField = f.key === 'cbDepth' || f.key === 'ch' || f.key === 'pairedCbDepth' || f.key === 'nearDepth' || (f.key === 'depth' && sharedHolePair && index === sharedHolePair.counterbore);
          if (!isCbDepthField) return null;
          const cbDepth = Number.isFinite(currentNumeric) ? currentNumeric : NaN;
          if (!(cbDepth > 0)) return null;
          const cbDia = node.counterbore
            ? dimNumber(node.counterbore.diameter, effectiveParameters)
            : (sharedHolePair ? dimNumber((draft[sharedHolePair.counterbore] as Extract<ModelNode, { kind: 'hole' }> | undefined)?.radius ?? 0, effectiveParameters) * 2 : NaN);
          let hostThickness: number | null = (!sharedHolePair && node.depth !== undefined)
            ? dimNumber(node.depth, effectiveParameters)
            : null;
          if (hostThickness === null && node.parent) {
            const pNode = draft[node.parent.node];
            if (pNode?.kind === 'extrude' && pNode.height !== undefined) {
              const h = dimNumber(pNode.height, effectiveParameters);
              if (Number.isFinite(h)) hostThickness = Math.abs(h);
            } else if (pNode?.kind === 'hole' && pNode.parent) {
              const grandParent = draft[pNode.parent.node];
              if (grandParent?.kind === 'extrude' && grandParent.height !== undefined) {
                const h = dimNumber(grandParent.height, effectiveParameters);
                if (Number.isFinite(h)) hostThickness = Math.abs(h);
              }
            }
          }
          if (hostThickness !== null && Number.isFinite(hostThickness) && hostThickness > 0 && cbDepth >= hostThickness - 1e-6) {
            return t('nodeEditor.hole.cbDepthExceedsThickness', {
              depth: String(Math.round(cbDepth * 100) / 100),
              thickness: String(Math.round(hostThickness * 100) / 100),
              cbDia: Number.isFinite(cbDia) && cbDia > 0 ? String(Math.round(cbDia * 100) / 100) : '—',
            });
          }
          return null;
        })();
        return (
        <div key={`${index}:${f.key}`} className="field">
          {cbDepthExceedsWarning && (
            <div role="alert" data-hole-cb-depth-warning="true" className="col-span-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-amber-700 dark:text-amber-300">
              {cbDepthExceedsWarning}
            </div>
          )}
          {f.key === 'csk' && countersinkProblem && <div id={countersinkErrorId} role="status" className="col-span-2 hud-error">{countersinkProblem}</div>}
          {guideX && guide && <div id={guideId} className="col-span-2 small mono break-words">
            Guide {Number(guideField[1]) + 1} · ({guide.controlPoints[0].join(', ')}) → ({guide.controlPoints[2].join(', ')}) mm
          </div>}
          {opposedLength && <div id={opposedId} role="status" className="col-span-2 hud-error">{opposedLength}</div>}
          {extrudeFailure && <span className="col-span-2"><FeatureFailureNotice id={historyErrorId} error={extrudeFailure} /></span>}
          <span className="cad-scope-row">
            <span>{localizedDisplayLabel}</span>
            {(parsedLabel.zeroMeaning || parsedLabel.hint) && (
              <InfoTip
                title={localizedDisplayLabel}
                desc={parsedLabel.zeroMeaning ? `0 = ${translateNodeFieldHint(locale, parsedLabel.zeroMeaning)}` : translateNodeFieldHint(locale, parsedLabel.hint!)}
                auditId={`field-hint-${f.key}`}
              />
            )}
          </span>
          {f.kind === 'number' ? (() => {
            const specUnit = node ? getCommandFieldUnit(node.kind, f.key) : undefined;
            const specBounds = node ? getCommandFieldBounds(node.kind, f.key) : undefined;
            const isCountField = specUnit === 'count' || Boolean(f.integerRange) || f.key === 'count' || f.key === 'count2';
            const isDimensionlessKFactor =
              f.key === 'kFactor'
              || (f.key === 'k' && node?.kind !== 'scale' && (
                Boolean(node?.kind?.startsWith('sheet-'))
                || Boolean(specBounds?.openUnit)
                || (typeof rule === 'object' && 'rangeMin' in rule && (rule.unit === 'unitless' || (rule.unit === 'ratio' && rule.rangeMin === 0 && rule.rangeMax === 1)))
              ));
            const displayUnit = isCountField || isDimensionlessKFactor
              ? undefined
              : specUnit === 'deg'
                ? '°'
                : specUnit === 'ratio'
                  ? (rule === 'open-unit' ? undefined : '×')
                  : specUnit === 'mm'
                    ? 'mm'
                    : (node?.kind === 'sweep-curve' && /scale/i.test(`${f.key} ${f.label}`))
                      ? '×'
                      : (node?.kind === 'circular-pattern' && (f.key === 'span' || f.key === 'step' || f.key === 'spacing'))
                        ? '°'
                        : (node?.kind === 'fill-feature-pattern' && f.key === 'margin')
                          ? 'mm'
                          : f.unit;
            const fieldExpr = visibleExprDrafts[f.key];
            const exprError = fieldExpr?.error ?? null;
            const exprErrorId = exprError ? `history-expr-error-${f.key}` : undefined;
            const exprHint = fieldExpr && fieldExpr.ok && fieldExpr.value !== null
              ? fieldExpr.assignment
                ? `${fieldExpr.assignment.name} = ${f.integerRange ? Math.round(fieldExpr.value) : fieldExpr.value}${displayUnit ? ` ${displayUnit}` : ''} · press Enter`
                : `= ${f.integerRange ? Math.round(fieldExpr.value) : fieldExpr.value}${displayUnit ? ` ${displayUnit}` : ''} · press Enter`
              : null;
            const exprHintId = exprHint ? `history-expr-hint-${f.key}` : undefined;
            const unitKind = unitKindForFieldMeta({ key: f.key, kind: f.kind, unit: f.unit, integerRange: f.integerRange });
            const boundParamName = (f as BindableField).param?.(draft) ?? null;
            const boundExprText = f.expr?.(draft) ?? null;
            const setFieldExpr = (next: HudExpressionDraft | null) => {
              setExprDrafts(prev => {
                if (!next) {
                  if (!(f.key in prev)) return prev;
                  const copy = { ...prev };
                  delete copy[f.key];
                  return copy;
                }
                return { ...prev, [f.key]: next };
              });
            };
            const commitFieldExpr = (raw: string, draftPromos?: readonly StagedDimensionPromotion[]) => {
              // #3889: Delegate pure `name = expr` feature-field assignments to `@barocss/cad-model`'s
              // `applyInlineParamToFeatureField` so exclusive `dN` auto-dims rename cleanly and units resolve.
              if (doc && !(draftPromos && draftPromos.length > 0) && splitInlineParamAssignment(raw)) {
                const candidateDoc: StudioDoc = {
                  ...doc,
                  nodes: draft,
                  parameters: effectiveParameters,
                  parameterExpressions: effectiveDoc.parameterExpressions,
                };
                const applied = applyInlineParamToFeatureField(
                  candidateDoc,
                  { feature: index, field: f.key },
                  raw,
                  {
                    unitKind,
                    ownedParameterName: boundParamName,
                    allowZero: true,
                    allowNegative: true,
                  },
                );
                if (applied.ok && applied.parameterName) {
                  const nextPending = { ...pendingParams };
                  const val = applied.doc.parameters[applied.parameterName];
                  const expr = applied.doc.parameterExpressions?.[applied.parameterName] ?? null;
                  if (applied.action === 'rename' && applied.renamedFrom) {
                    delete nextPending[applied.renamedFrom];
                    setPendingRenames(prev => [...prev, { from: applied.renamedFrom!, to: applied.parameterName! }]);
                  }
                  if (typeof val === 'number' && Number.isFinite(val)) {
                    nextPending[applied.parameterName] = { value: val, expr };
                  }
                  retireEvaluation();
                  setPendingParams(nextPending);
                  setDraft(applied.doc.nodes);
                  setTyped(m => Object.fromEntries(Object.entries(m).filter(([k]) => k !== f.key)));
                  setFieldExpr(null);
                  return;
                }
              }
              const promoMap = new Map<string, StagedDimensionPromotion>();
              for (const p of draftPromos ?? []) promoMap.set(p.symbol, p);
              const evalDraft = evaluateInlineFieldInput({
                raw,
                doc: effectiveDoc,
                unitKind,
                targetParameterName: boundParamName,
                stagedPromotions: promoMap,
                allowZero: true,
                allowNegative: true,
              });
              if (evalDraft.parsed.kind === 'empty' || evalDraft.parsed.kind === 'error') {
                setFieldExpr({ text: raw, attempted: true, ...(draftPromos?.length ? { promotions: draftPromos } : {}) });
                return;
              }
              const parsed = evalDraft.parsed;
              const numVal = f.integerRange ? Math.round(parsed.value) : parsed.value;
              const nextPending = { ...pendingParams };
              const nextPromos = [...pendingPromos];
              const nextParamsScope = { ...effectiveParameters };
              for (const promo of evalDraft.usedPromotions) {
                if (!nextPromos.some(x => x.symbol === promo.symbol)) nextPromos.push(promo);
                nextParamsScope[promo.symbol] = promo.value;
              }
              if (parsed.kind === 'assign') {
                nextPending[parsed.name] = { value: parsed.value, expr: parsed.expr };
                nextParamsScope[parsed.name] = parsed.value;
              }
              if (parsed.kind === 'assign' || parsed.kind === 'expr') {
                const targetExpr = parsed.kind === 'assign' ? parsed.name : parsed.expr;
                const freshField = normalizeNodeEditorEditFields(
                  draft[index],
                  editFields(draft, index, nextParamsScope, bearingAssembly, { doc: doc ?? (effectiveDoc as StudioDoc), originalLoft }),
                ).find(x => x.key === f.key);
                let boundNodes: ModelNode[] | null = null;
                if (freshField?.kind === 'number') {
                  if (freshField.bindExpr) {
                    boundNodes = freshField.bindExpr(draft, targetExpr);
                  } else if (parsed.kind === 'assign' && 'bind' in freshField) {
                    boundNodes = (freshField as BindableField).bind(draft, parsed.name);
                  } else if (parsed.kind === 'expr' && 'bind' in freshField) {
                    const trimmedExpr = targetExpr.trim();
                    if (trimmedExpr in nextParamsScope) {
                      boundNodes = (freshField as BindableField).bind(draft, trimmedExpr);
                    }
                  }
                }
                if (!boundNodes) {
                  onRefuse(`${f.label} cannot take a parameter expression.`);
                  setFieldExpr({ text: raw, attempted: true, ...(draftPromos?.length ? { promotions: draftPromos } : {}) });
                  return;
                }
                retireEvaluation();
                setPendingParams(nextPending);
                setPendingPromos(nextPromos);
                setDraft(boundNodes);
                setTyped(m => Object.fromEntries(Object.entries(m).filter(([k]) => k !== f.key)));
                setFieldExpr(null);
                return;
              }
              setFieldExpr(null);
              if (f.bindExpr) {
                const unbound = f.bindExpr(draft, null);
                if (unbound) {
                  setDraft(unbound);
                  changeNumber({ ...f, get: () => numVal } as typeof f, String(numVal));
                  return;
                }
              }
              changeNumber(f, String(numVal));
            };
            const showQuickSlider =
              !fieldExpr
              && !ordinaryLocked
              && !boundParamName
              && !f.integerRange
              && NODE_EDITOR_SLIDER_KEYS.has(f.key)
              && Number.isFinite(currentNumeric);
            const sliderStep = isDimensionlessKFactor
              ? 0.01
              : f.unit === '°'
              ? 1
              : f.key === 'endScale'
                ? 0.05
                : (f.key === 'k' || f.key === 'kx' || f.key === 'ky' || f.key === 'kz')
                  ? 0.1
                  : (f.key === 'r' || f.key === 'r1' || f.key === 'd' || f.key === 'd2' || f.key === 't' || f.key === 'wallThickness')
                    ? 0.25
                    : 0.5;
            const isSignedSurfaceOffset =
              (node?.kind === 'trim-surface' && f.key === 'offset')
              || (node?.kind === 'fit-mesh-section' && f.key === 'offset')
              || (node?.kind === 'offset-plane' && f.key === 'distance')
              || (node?.kind === 'offset-surface' && f.key === 'distance')
              || (node?.kind === 'offset-face' && (f.key === 'd' || f.key === 'distance'))
              || (node?.kind === 'sheet-gusset' && f.key === 'offset')
              || (node?.kind === 'gusset' && f.key === 'offset');
            const frameWallSafeMax = (node?.kind === 'frame' || node?.kind === 'frame-member') && f.key === 's.wall'
              ? (() => {
                  const sec = node.section;
                  if (sec?.kind === 'rect-tube') {
                    const span = Math.min(Number(sec.width) || 40, Number(sec.height) || 40);
                    return Math.max(0.5, Math.floor((span / 2 - 0.5) * 10) / 10);
                  }
                  if (sec?.kind === 'round-tube') {
                    const d = Number(sec.diameter) || 40;
                    return Math.max(0.5, Math.floor((d / 2 - 0.5) * 10) / 10);
                  }
                  return null;
                })()
              : null;
            const frameWallExceedsSection = frameWallSafeMax !== null && Number.isFinite(currentNumeric) && currentNumeric > frameWallSafeMax;
            const isEndCapThickness = node?.kind === 'end-cap' && f.key === 'thickness';
            const thickenSafeMax = node?.kind === 'thicken' && (f.key === 't' || f.key === 'thickness')
              ? computeThickenHistorySafeMaxMm(draft, index, 'side' in node ? node.side : undefined)
              : null;
            const isKnurlDepth = node?.kind === 'face-knurl' && f.key === 'depth';
            const isSheetBeadDepth = node?.kind === 'sheet-bead' && f.key === 'depth';
            const isZeroAllowedMm = Boolean(parsedLabel.zeroMeaning) || rule === 'nonnegative-mm' || rule === 'nonnegative';
            const isDraftAngleField =
              node?.kind !== 'mounting-boss'
              && node?.kind !== 'plastic-rest'
              && (
                rule === 'draft-angle'
                || node?.kind === 'draft'
                || (f.key === 'draft' && specBounds?.min === undefined)
              );
            const isPositiveFullAngleDeg =
              displayUnit === '°' && (
                node?.kind === 'revolve'
                || node?.kind === 'surface-revolve'
                || node?.kind === 'circular-pattern'
                || node?.kind === 'circular-feature-pattern'
                || f.key === 'span'
              );
            const isSheetFlangeAngle = node?.kind === 'sheet-flange' && f.key === 'angle';
            const isSheetHemAngle = node?.kind === 'sheet-hem' && f.key === 'angle';
            const isSheetHemRadius = node?.kind === 'sheet-hem' && f.key === 'radius';
            const sheetHemAngleMax = node?.kind === 'sheet-hem' && node.hemType === 'teardrop' ? 250 : 270;
            const sliderMin = isDimensionlessKFactor
              ? 0
              : specBounds?.min !== undefined && displayUnit === '°'
              ? specBounds.min
              : isSheetFlangeAngle
                ? 1
                : isSheetHemAngle
                  ? 185
                  : isSheetHemRadius
                    ? 0.5
                    : isDraftAngleField
                      ? -44
                      : (node?.kind === 'mounting-boss' || node?.kind === 'plastic-rest') && f.key === 'draft'
                        ? 0
                        : isPositiveFullAngleDeg
                        ? (numberBounds.min ?? 1)
                        : displayUnit === '°'
                          ? (numberBounds.min ?? -360)
                          : f.key === 'endScale'
                            ? (numberBounds.min ?? 0.05)
                            : (f.key === 'k' || f.key === 'kx' || f.key === 'ky' || f.key === 'kz' || f.key === 'sx' || f.key === 'sy' || f.key === 'sz')
                              ? 0.1
                              : isKnurlDepth
                                ? 0.15
                                : isSheetBeadDepth
                                  ? 0.2
                                  : (isSignedSurfaceOffset || rule === 'nonzero')
                                    ? -(Math.abs(currentNumeric) <= 25 ? 25 : Math.min(1000, Math.ceil((Math.abs(currentNumeric) * 1.2) / 10) * 10))
                                    : (isZeroAllowedMm
                                        || (node?.kind === 'fill-feature-pattern' && (f.key === 'spacingX' || f.key === 'spacingY' || f.key === 'margin'))
                                        || (node?.kind === 'curve-feature-pattern' && f.key === 'spacing'))
                                      ? 0
                                      : node?.kind === 'extend-surface' && f.key === 'distance'
                                        ? 0.1
                                        : (node?.kind === 'linear-pattern' && f.key === 'spacing')
                                          ? 0
                                          : (specBounds?.min ?? numberBounds.min ?? 0.1);
            const sliderMax = isDimensionlessKFactor
              ? 1
              : specBounds?.max !== undefined && displayUnit === '°'
              ? specBounds.max
              : isSheetFlangeAngle
                ? 179
                : isSheetHemAngle
                  ? sheetHemAngleMax
                  : isSheetHemRadius
                    ? Math.max(13, Math.ceil(currentNumeric * 1.5))
                    : isDraftAngleField
                      ? 44
                      : (node?.kind === 'mounting-boss' || node?.kind === 'plastic-rest') && f.key === 'draft'
                        ? 25
                        : isPositiveFullAngleDeg
                        ? (numberBounds.max ?? 360)
                        : displayUnit === '°'
                          ? (numberBounds.max ?? 360)
                          : f.key === 'endScale'
                            ? Math.min(numberBounds.max ?? 20, Math.max(5, Math.ceil(currentNumeric * 2)))
                            : (f.key === 'k' || f.key === 'kx' || f.key === 'ky' || f.key === 'kz' || f.key === 'sx' || f.key === 'sy' || f.key === 'sz')
                              ? Math.min(100, Math.max(5, Math.ceil(currentNumeric * 2)))
                              : isKnurlDepth
                                ? 3
                                : frameWallSafeMax !== null
                                  ? frameWallSafeMax
                                  : isEndCapThickness
                                    ? 50
                                    : thickenSafeMax !== null
                                      ? thickenSafeMax
                                      : node?.kind === 'thicken' && (f.key === 't' || f.key === 'thickness')
                                        ? ((extrudeFailure || invalidDimension) ? 25 : Math.min(200, Math.max(25, Math.ceil(Math.abs(currentNumeric) * 2.5))))
                                        : node?.kind === 'shell' && (f.key === 't' || f.key === 'thickness')
                                          ? (() => {
                                              const parentNode = draft[node.parent.node];
                                              const pExtrude = parentNode?.kind === 'extrude' ? parentNode : null;
                                              const pHeight = pExtrude ? Math.abs(dimNumber(pExtrude.height, effectiveParameters)) : NaN;
                                              if (Number.isFinite(pHeight) && pHeight > 1) {
                                                return Math.max(0.5, Math.floor((pHeight / 2 - 0.5) * 10) / 10);
                                              }
                                              return (extrudeFailure || invalidDimension) ? 25 : Math.min(CadPartLimits.length, Math.max(4.5, Math.ceil(Math.abs(currentNumeric) * 2.5)));
                                            })()
                                          : node?.kind === 'thin-extrude' && f.key === 'wallThickness'
                                        ? Math.min(25, Math.max(10, Math.ceil(Math.abs(currentNumeric))))
                                        : node?.kind === 'sheet-flange' && (f.key === 'bendRadius' || f.key === 'r')
                                          ? (() => {
                                              const flangeLen = dimNumber(node.length, effectiveParameters);
                                              const geoCap = Number.isFinite(flangeLen) && flangeLen > 0 ? Math.max(25, Math.floor(flangeLen)) : 25;
                                              return (extrudeFailure || invalidDimension) ? geoCap : Math.min(geoCap, Math.max(25, Math.ceil(Math.abs(currentNumeric) * 2.5)));
                                            })()
                                          : isSignedSurfaceOffset
                                            ? (Math.abs(currentNumeric) <= 25 ? 25 : Math.min(1000, Math.ceil((Math.abs(currentNumeric) * 1.2) / 10) * 10))
                                            : (extrudeFailure || invalidDimension)
                                              ? 25
                                              : Math.min(
                                                  Number.isFinite(numberBounds.max) ? (numberBounds.max as number) : CadPartLimits.length,
                                                  Math.max(25, Math.ceil(Math.abs(currentNumeric) * 2.5)),
                                                );
            const stepNumber = (delta: number) => {
              if (ordinaryLocked || !!boundParamName || !Number.isFinite(currentNumeric)) return;
              const rawNext = Math.round((currentNumeric + delta) * 1000) / 1000;
              const minBound = f.integerRange?.min ?? (rule === 'positive' ? sliderStep : numberBounds.min ?? -Infinity);
              const maxBound = f.integerRange?.max ?? (numberBounds.max ?? Infinity);
              let clamped = Math.min(maxBound, Math.max(minBound, rawNext));
              if (rule === 'draft-angle' && clamped === 0) clamped = delta >= 0 ? 1 : -1;
              if (rule === 'nonzero' && Math.abs(clamped) < 1e-6) clamped = delta >= 0 ? sliderStep : -sliderStep;
              changeNumber(f, String(clamped));
            };
            return <><span className="num" data-cad-zero-mode={parsedLabel.zeroMeaning ? (isZeroAuto ? 'auto' : 'explicit') : undefined}><span className="num-box">{fieldExpr
            ? <HistoryExprInput
                fieldKey={f.key}
                label={f.label}
                doc={effectiveDoc}
                unitKind={unitKind}
                targetParameterName={boundParamName}
                draft={fieldExpr.draft}
                exprError={exprError}
                exprErrorId={exprErrorId}
                exprHintId={exprHintId}
                onUpdateDraft={setFieldExpr}
                onCommit={(raw, promos) => commitFieldExpr(raw, promos)}
              />
            : <input ref={element => element?.setCustomValidity(interiorProblem ?? ((rule === 'scale-factor' || rule === 'open-unit' || rule === 'chamfer-angle' || node?.kind === 'chamfer' && rule === 'positive') && invalidDimension ? featureNumberRange(rule) + '.' : ''))} type="text" inputMode="decimal" aria-label={f.label} aria-describedby={extrudeFailure ? historyErrorId : description} aria-invalid={!!extrudeFailure || !!opposedLength || typed[f.key]?.trim() === '' || invalidCounts.includes(f) || invalidDimension || frameWallExceedsSection || !!interiorProblem || failedGuideX || countersinkFieldInvalid || (f.key === 'olen2' && !!lengthProblem) || undefined} data-loft-guide-gap={failedGuideX || undefined} value={typed[f.key] ?? formatCleanNum(f.get(draft))} disabled={ordinaryLocked || !!boundParamName} onChange={e => {
                const nextText = e.target.value;
                if (redoDraftSnapshot) setRedoDraftSnapshot(null);
                if (shouldPromoteNumericInputToExpression(nextText)) {
                  setFieldExpr({ text: nextText });
                  return;
                }
                changeNumber(f, nextText);
              }}
                onKeyDown={e => {
                  if (
                    (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
                    && !e.nativeEvent.isComposing
                    && e.keyCode !== 229
                  ) {
                    // Let Enter / Cmd+Enter reach NodeEditor's container handler so editing Teeth / dimensions commits on Enter (#2053).
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    close();
                    return;
                  }
                  if (e.key === 'Backspace' || e.key === 'Delete') {
                    e.stopPropagation();
                    return;
                  }
                  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.metaKey && !e.ctrlKey && !e.altKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    stepNumber((e.key === 'ArrowUp' ? 1 : -1) * (f.integerRange ? 1 : sliderStep));
                    return;
                  }
                  if (e.metaKey || e.ctrlKey || e.altKey) return;
                  // Keep single-letter parameter keys (e.g. 'W') inside the input instead of firing global shortcuts (#1872).
                  e.stopPropagation();
                  const curVal = String(typed[f.key] ?? f.get(draft));
                  if (isFeatureExpressionTriggerKey(e.key, curVal, e.currentTarget.selectionStart, e.currentTarget.selectionEnd)) {
                    e.preventDefault();
                    const base = e.key === '=' || /^[A-Za-z_]$/.test(e.key) ? '' : curVal;
                    setFieldExpr({ text: base + e.key });
                  }
                }}
                onPaste={e => {
                  const pasted = e.clipboardData.getData('text');
                  if (!isExpressionText(pasted)) return;
                  e.preventDefault();
                  commitFieldExpr(pasted);
                }} />}
            {displayUnit && <em>{displayUnit}</em>}</span>
            {!fieldExpr && !ordinaryLocked && !boundParamName && (
              <span className="inline-flex flex-col ml-0.5 shrink-0" data-node-editor-spinbox={f.key}>
                <button
                  type="button"
                  className="h-3.5 w-4 flex items-center justify-center rounded-t border border-border/60 bg-muted/40 text-[8px] leading-none text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={t('nodeEditor.stepUp', { label: localizedDisplayLabel })}
                  onClick={() => stepNumber(f.integerRange ? 1 : sliderStep)}
                >
                  ▲
                </button>
                <button
                  type="button"
                  className="h-3.5 w-4 flex items-center justify-center rounded-b border border-t-0 border-border/60 bg-muted/40 text-[8px] leading-none text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={t('nodeEditor.stepDown', { label: localizedDisplayLabel })}
                  onClick={() => stepNumber(-(f.integerRange ? 1 : sliderStep))}
                >
                  ▼
                </button>
              </span>
            )}
            {parsedLabel.zeroMeaning && !ordinaryLocked && !boundParamName && !isZeroAuto && (
              <Button
                type="button"
                variant="outline" size="xs"
                title={`Reset to 0 (${parsedLabel.zeroMeaning})`}
                aria-label={`Reset ${parsedLabel.displayLabel} to ${parsedLabel.zeroMeaning}`}
                onClick={() => { setFieldExpr(null); changeNumber(f, '0'); }}
              >
                {t(parsedLabel.zeroMeaning === 'none' ? 'nodeEditor.zero.none' : 'nodeEditor.zero.auto')}
              </Button>
            )}
            {names.length > 0 && 'bind' in f && <Select
              disabled={ordinaryLocked}
              value={boundParamName || '__unbound__'}
              onValueChange={raw => {
                retireEvaluation();
                setFieldExpr(null);
                const b = f as BindableField;
                const name = raw === '__unbound__' ? '' : raw;
                try {
                  const next = name ? b.bind(draft, name) : b.set(draft, b.get(draft));
                  if (next) {
                    setDraft(next);
                    setTyped(m => Object.fromEntries(Object.entries(m).filter(([k]) => k !== f.key)));
                    if (f.key === 'olen2') setLengthProblem(null);
                  } else {
                    onRefuse(`${f.label} is not stored as it is shown, so it cannot take a parameter.`);
                  }
                } catch (error) {
                  onRefuse(error instanceof Error ? error.message.replace(/^\[\w+\] /, '') : String(error));
                }
              }}
            >
              <SelectTrigger
                size="sm"
                className="param-bind h-7 min-w-[58px] w-auto shrink-0 px-2 text-[11.5px]"
                aria-label={`${f.label} parameter`}
                data-tip="Parameter"
                data-tip-desc="Bind this value to a named parameter (Parameters panel)"
              >
                <SelectValue>{boundParamName || 'ƒ'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__unbound__">ƒ</SelectItem>
                {names.map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}
              </SelectContent>
            </Select>}</span>
            {!fieldExpr && boundExprText && !ordinaryLocked && (
              <span className="col-span-2 flex min-w-0 items-center justify-end gap-1" data-bound-expr-layout="stacked">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-bound-expr-chip="true"
                  className="h-5 max-w-full truncate rounded border border-primary/50 bg-primary/15 px-1.5 font-mono text-[11px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25"
                  title={t('hud.editExprBindingTip', { expr: boundExprText })}
                  onClick={() => setFieldExpr({ text: boundExprText })}
                >
                  ={boundExprText}
                </Button>
              </span>
            )}
            {showQuickSlider && sliderMax > sliderMin && (
              <span className="hud-slider-row col-span-2" data-node-editor-slider={f.key}>
                <SliderWithReadout
                  ariaLabel={t('hud.sliderQuickAdjust', { label: localizedDisplayLabel })}
                  min={sliderMin}
                  max={sliderMax}
                  step={sliderStep}
                  value={currentNumeric}
                  unit={displayUnit ?? ''}
                  onValueChange={next => {
                    let rounded = Math.round(next * 100) / 100;
                    if (rule === 'draft-angle' && rounded === 0) rounded = next >= 0 ? 1 : -1;
                    if (rule === 'nonzero' && Math.abs(rounded) < 1e-6) rounded = next >= 0 ? sliderStep : -sliderStep;
                    changeNumber(f, String(rounded));
                  }}
                />
              </span>
            )}
            {exprError && <div id={exprErrorId} role="status" className="col-span-2 hud-error">{exprError}</div>}
            {!exprError && exprHint && <span id={exprHintId} className="muted small col-span-2">{exprHint}</span>}
            </>;
          })()
            : f.kind === 'choice' ? (
              <div className="flex min-w-0 items-center gap-1">
              <Select
                disabled={ordinaryLocked}
                value={(selectedGuide ?? f.get(draft)) || '__empty__'}
                onValueChange={rawVal => {
                const chosen = rawVal === '__empty__' ? '' : rawVal;
                retireEvaluation();
                try {
                  const next = f.set(draft, chosen);
                  if (f.key === 'sweepFrame' && next[index] !== draft[index]) {
                    setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => !sweepFixedAxes.some(axis => axis.key === key))));
                  }
                  if (f.key === 'patternAxis' && next[index] !== draft[index]) setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'span' && key !== 'axisAt0' && key !== 'axisAt1')));
                  if (f.key === 'filletRadiusMode' && next[index] !== draft[index]) setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'r' && key !== 'r1')));
                  if (f.key === 'filletSection' && next[index] !== draft[index]) setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'rho' && key !== 'tension')));
                  if (f.key === 'chamferProfile' && next[index] !== draft[index]) setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'd' && key !== 'd2' && key !== 'angle')));
                  if (f.key === 'end' && node?.kind === 'hole' && next[index] !== draft[index]) {
                    setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'depth')));
                  }
                  if (f.key === 'cutDepthMode' && node?.kind === 'extrude' && next[index] !== draft[index]) {
                    setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'h' && key !== 'from' && key !== 'draft')));
                  }
                  if (f.key === 'thread') {
                    if (next[index] === draft[index]) return;
                    setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'dia')));
                  }
                  if (f.key === 'loftGuide') {
                    setLoftGuideChoice(chosen);
                    if (next[index] === draft[index]) return;
                  }
                  if (f.key.startsWith('loftSource')) {
                    const section = 'Section ' + (Number(f.key.slice('loftSource'.length)) + 1) + ' · ';
                    const keys = new Set(fields.filter(field => field.label.startsWith(section)).map(field => field.key));
                    setTyped(values => Object.fromEntries(Object.entries(values).filter(([key]) => !keys.has(key))));
                  }
                  setDraft(next);
                } catch (error) {
                  onRefuse(error instanceof Error ? error.message.replace(/^\[\w+\] /, '') : String(error));
                }
              }}>
                <SelectTrigger
                  size="sm"
                  aria-label={f.label}
                  aria-invalid={refusedHistoryField || undefined}
                  aria-describedby={refusedHistoryField ? historyErrorId : undefined}
                  className="h-7 min-w-0 flex-1 text-[12px]"
                >
                  <SelectValue>
                    {(() => {
                      const activeVal = selectedGuide ?? f.get(draft);
                      const matched = f.options.find(o => o.value === activeVal);
                      return matched ? translateFieldChoiceLabel(locale, f.key, matched.label) : activeVal;
                    })()}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {f.options.map(o => (
                    <SelectItem key={o.value || '__empty__'} value={o.value || '__empty__'}>
                      {translateFieldChoiceLabel(locale, f.key, o.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {node?.kind === 'thicken' && f.key === 'side' && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 shrink-0 px-2 text-[11px]"
                  data-thicken-flip-direction="true"
                  title={t('hud.thicken.flipDirectionTip')}
                  onClick={() => {
                    retireEvaluation();
                    setDraft(current => current.map((item, k) => {
                      if (k !== index || item.kind !== 'thicken') return item;
                      const nextSide = item.side === 'reverse' ? 'normal' : item.side === 'normal' || !item.side ? 'reverse' : 'normal';
                      return { ...item, side: nextSide };
                    }));
                  }}
                >
                  ⇄
                </Button>
              )}
              {f.key === 'combineTool' && (node?.kind === 'union' || node?.kind === 'difference' || node?.kind === 'intersect') && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 shrink-0 px-2 text-[11px]"
                  data-combine-swap-bodies="true"
                  title={t('combine.swapTargetTool')}
                  aria-label={t('combine.swapTargetTool')}
                  onClick={() => {
                    retireEvaluation();
                    setDraft(current => current.map((item, k) => {
                      if (k !== index) return item;
                      if (item.kind === 'difference') return { ...item, parent: item.tool, tool: item.parent };
                      if (item.kind === 'union' || item.kind === 'intersect') return { ...item, left: item.right, right: item.left };
                      return item;
                    }));
                  }}
                >
                  ⇄
                </Button>
              )}
              </div>
            )
            : <Checkbox disabled={ordinaryLocked} aria-label={f.label} checked={f.get(draft)} onCheckedChange={checked => { retireEvaluation(); setDraft(d => f.set(d, checked)); }} />}
          {interiorProblem && <div id={interiorId} role="status" className="col-span-2 hud-error">{interiorProblem}</div>}
          {range && <span id={rangeId} role={(rule === 'scale-factor' || rule === 'open-unit' || rule === 'chamfer-angle' || node?.kind === 'chamfer' && rule === 'positive') && invalidDimension ? 'status' : undefined} className={(rule === 'scale-factor' || rule === 'open-unit' || rule === 'chamfer-angle' || node?.kind === 'chamfer' && rule === 'positive') && invalidDimension ? 'hud-error small col-span-2' : 'muted small col-span-2'}>{range}</span>}
        </div>
      ); }) : node?.kind === 'delete-face' ? (() => {
        const targetFaces = Array.isArray(node.faces) ? node.faces : [];
        const hasChamferHint = targetFaces.some(name => /chamfer|chf/i.test(name));
        const hasFilletHint = targetFaces.some(name => /fillet|fil/i.test(name));
        const healModeLabel = hasChamferHint
          ? t('deleteFace.healChamfer')
          : hasFilletHint
            ? t('deleteFace.healFillet')
            : t('deleteFace.healPlane');
        return (
          <div className="mb-2 flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2" data-node-editor-delete-face="true">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-foreground">{t('deleteFace.reeditTargetFaces')}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{targetFaces.length}</span>
            </div>
            {targetFaces.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {targetFaces.map((faceName, faceIdx) => {
                  const rawName = humanizeFaceName(faceName, doc ?? (effectiveDoc as StudioDoc));
                  const displayName = translateNoticeText(locale, translateHudStepText(locale, rawName));
                  return (
                    <span
                      key={`${faceName}:${faceIdx}`}
                      className="inline-flex items-center rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11.5px] text-foreground"
                    >
                      {displayName}
                    </span>
                  );
                })}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span className="text-muted-foreground">{t('deleteFace.reeditHealMode')}</span>
              <span className="font-medium text-foreground">{healModeLabel}</span>
            </div>
            <p className="text-[11.5px] text-muted-foreground">{t('deleteFace.reeditHint')}</p>
          </div>
        );
      })() : (node?.kind === 'gear' || node?.kind === 'bevel-gear') && Number.isFinite(dimNumber((node as { module?: unknown }).module as number, effectiveParameters)) && dimNumber((node as { module?: unknown }).module as number, effectiveParameters) <= 0 ? (
        <div className="muted small" role="status" data-gear-derived-unavailable="true">{t('gear.derivedUnavailable')}</div>
      ) : node?.kind !== 'face-end-extrude' && node?.kind !== 'surface-emboss' && <div className="empty">{node?.kind === 'sweep-curve' && onEditSketch ? t('nodeEditor.editProfileWithSketch') : savedFeatureEdit ? t('nodeEditor.editSavedGroup', { label: savedFeatureEdit.label }) : onEditOffset ? t('nodeEditor.editSavedGroup', { label: t('nodeEditor.editOffset') }) : t('nodeEditor.noEditableDimensions')}</div>}
      {draft[index]?.kind === 'shell' && (() => {
        const shellNode = draft[index];
        const openFaces = shellNode.kind === 'shell' && Array.isArray(shellNode.open) ? shellNode.open : [];
        return (
          <div className="mb-2 flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2" data-node-editor-shell-open-faces="true">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-foreground">{t('hud.shell.openFacesLabel')}</span>
              <span className="font-mono text-[11px] text-muted-foreground" data-shell-open-faces-count={openFaces.length}>
                {openFaces.length}
              </span>
            </div>
            {openFaces.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {openFaces.map((faceName, faceIdx) => {
                  const rawName = humanizeFaceName(faceName, doc ?? (effectiveDoc as StudioDoc));
                  const displayName = translateHudStepText(locale, rawName);
                  return (
                    <span
                      key={`${faceName}:${faceIdx}`}
                      className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11.5px] text-foreground"
                      data-node-editor-shell-open-face={faceIdx}
                    >
                      <span className="max-w-[160px] truncate" title={displayName}>{displayName}</span>
                      {!ordinaryLocked && (
                        <button
                          type="button"
                          className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={t('hud.shell.removeOpenFace', { face: displayName })}
                          onClick={() => {
                            retireEvaluation();
                            setDraft(prev => prev.map((n, k) => (
                              k === index && n.kind === 'shell' && Array.isArray(n.open)
                                ? { ...n, open: n.open.filter((_, idx) => idx !== faceIdx) }
                                : n
                            )));
                          }}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            ) : (
              <span className="text-[11.5px] text-muted-foreground">
                {t('hud.shell.openFacesClosedHint')} {t('hud.shell.openFacesEmptyHint')}
              </span>
            )}
          </div>
        );
      })()}
      {node?.kind === 'linear-span-pattern' && <LinearSpanSpacing span={node.span} count={node.count} />}
      {draft[index]?.kind === 'fill-feature-pattern' && <FillPatternHints />}
      {hasMissingNumber && (
        <div className="hud-error" role="status">
          Enter a number for {missingNumbers.map(field => {
            const parsed = splitFieldLabel(field.label);
            const key = NODE_FIELD_LABEL_I18N[parsed.displayLabel];
            return key
              ? t(key)
              : (translateNodeEditorFieldLabel(parsed.displayLabel, locale) ?? translateNodeFieldLabel(locale, parsed.displayLabel));
          }).join(', ')}.
        </div>
      )}
      {invalidCounts.map(field => {
        const parsedCountLabel = splitFieldLabel(field.label);
        const countLabelKey = NODE_FIELD_LABEL_I18N[parsedCountLabel.displayLabel];
        const localizedCountLabel = countLabelKey
          ? t(countLabelKey)
          : (translateNodeEditorFieldLabel(parsedCountLabel.displayLabel, locale) ?? translateNodeFieldLabel(locale, parsedCountLabel.displayLabel));
        return (
          <div key={field.key} className="hud-error" role="status">
            {t('hud.validation.mustBeWholeNumberRange', {
              label: localizedCountLabel,
              min: field.integerRange!.min,
              max: field.integerRange!.max,
            })}
          </div>
        );
      })}
      {invalidDimensions.filter(({ rule }) => rule !== 'open-unit').map(({ field, rule }) => {
        const parsedDimLabel = splitFieldLabel(field.label);
        const dimLabelKey = NODE_FIELD_LABEL_I18N[parsedDimLabel.displayLabel];
        const localizedDimLabel = dimLabelKey
          ? t(dimLabelKey)
          : (translateNodeEditorFieldLabel(parsedDimLabel.displayLabel, locale) ?? translateNodeFieldLabel(locale, parsedDimLabel.displayLabel));
        return (
          <div key={field.key} id={`history-invalid-${field.key}`} className="hud-error" role="status">
            {localizedDimLabel} · {featureNumberRange(rule, locale)}.
          </div>
        );
      })}
      {node?.kind === 'offset-plane' && (() => {
        const rawDist = typed.offset !== undefined
          ? Number(typed.offset)
          : typed.distance !== undefined
            ? Number(typed.distance)
            : dimNumber(node.offset, effectiveParameters);
        return Number.isFinite(rawDist) && Math.abs(rawDist) < 1e-6 ? (
          <div className="hud-error" role="status" data-offset-plane-zero-warning="true">
            {t('hud.offsetPlane.zeroDistanceWarning')}
          </div>
        ) : null;
      })()}
      {lengthProblem && <div className="hud-error" role="status">{lengthProblem}</div>}
      {modeProblem && <div className="hud-error" role="status">{modeProblem}</div>}
      {editorNotes.length > 0 && (
        <AuditDisclosure
          auditId="node-editor-notes"
          kind="scope"
          summary={t('nodeEditor.editingRules')}
          count={editorNotes.length}
          compatIds={editorNotes.map(note => note.id)}
          ariaLabel="Feature editing rules"
        >
          {editorNotes.map(note => (
            <div key={note.id} className="cad-audit-item" role="note" aria-label={note.ariaLabel}>
              <strong>{note.label}:</strong>
              <span>{note.detail}</span>
            </div>
          ))}
        </AuditDisclosure>
      )}
      {(onToggleSuppress || onDelete) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleSuppress && node && node.kind !== 'sketch' && node.kind !== 'driven-sketch' && node.kind !== 'split' && node.kind !== 'separate' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              disabled={ordinaryLocked}
              data-feature-suppress="true"
              aria-pressed={Boolean(node.suppressed)}
              aria-label={node.suppressed ? t('history.unsuppressFeature') : t('history.suppressFeature')}
              title={node.suppressed ? t('history.unsuppressFeature') : t('history.suppressFeature')}
              onClick={() => onToggleSuppress()}
            >
              <Icon name={node.suppressed ? 'visibility' : 'visibility_off'} small /> {node.suppressed ? t('history.unsuppress') : t('history.suppress')}
            </Button>
          )}
          {onDelete && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={ordinaryLocked}
              aria-label={t('nodeEditor.deleteFeature')}
              title={t('nodeEditor.deleteFeatureTip')}
              onClick={event => remove(event.currentTarget)}
            >
              <Icon name="delete" small /> {t('nodeEditor.deleteFeature')}
            </Button>
          )}
        </div>
      )}
      {pending && <div className="empty" role="status">{pendingLabel ?? t('nodeEditor.pendingBearing')}</div>}
      {!current && oppositeRadiusResult?.kind === 'pending' && <div role="status">{t('nodeEditor.checkingBendRadiusPreview')}</div>}
      {!current && oppositeRadiusResult?.kind === 'ready' && <div role="status">{t('nodeEditor.bendRadiusPreview')}</div>}
      {!current && oppositeRadiusChanged && (!canPreviewOppositeRadius || oppositeRadiusResult?.kind === 'refused') && <div role="status">{canPreviewOppositeRadius ? t('nodeEditor.bendRadiusPreviewUnavailableCheck') : t('nodeEditor.bendRadiusPreviewUnavailableSecondOnly')}</div>}
      {!current && alignResult?.kind === 'pending' && <div className="empty" role="status">{t('nodeEditor.checkingAlignPreview')}</div>}
      {!current && alignResult?.kind === 'ready' && <div className="small" role="status">{t('nodeEditor.alignPreview')}</div>}
      {!current && alignResult?.kind === 'error' && <FeatureFailureNotice error={alignResult.error} onAskAi={onAskAiRepair} />}
      {!current && liveNodePreviewResult?.kind === 'error' && (
        <FeatureFailureNotice
          error={liveNodePreviewResult.error}
          onAskAi={onAskAiRepair}
          onApplySafeRepair={(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic) => {
            const applied = applyDiagnosticSafeRepairToNodes(draft, index, liveNodePreviewResult.error, repair, resolved);
            if (!applied) return;
            retireEvaluation();
            setDraft(applied.nodes);
            setTyped({});
            onDiagnosticError?.(null);
            apply(undefined, applied.nodes);
          }}
        />
      )}
      {cellGridWallInvalid && (
        <div
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
          role="alert"
          data-cell-grid-wall-error="true"
        >
          {t('cellGrid.validation.wallExceedsCell', { wall: cellGridWallCheck.wallWidth, cell: cellGridWallCheck.cellSize })}
        </div>
      )}
      {frameWallProblem && (
        <div
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
          role="alert"
          data-frame-wall-error="true"
        >
          {frameWallProblem}
        </div>
      )}
      {bossHoleDepthProblem && (
        <div
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
          role="alert"
          data-boss-hole-depth-error="true"
        >
          {bossHoleDepthProblem}
        </div>
      )}
      {linearPatternSpacingProblem && (
        <div
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
          role="alert"
          data-linear-pattern-spacing-error="true"
        >
          {linearPatternSpacingProblem}
        </div>
      )}
      {machineSafeLimit && (
        <div
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive"
          role="alert"
          data-machine-safe-limit={machineSafeLimit.code}
        >
          {machineSafeLimit.message}
        </div>
      )}
      <div ref={failureArea} className={current?.error?.linkedInsetFeature ? 'scroll-mb-2' : undefined}>
        {current?.error && !(node?.kind === 'extrude' && current.error.historyField === 'draft') && <FeatureFailureNotice id={guideGapError ? `${guideDescriptionId}-gap` : current.error.historyField ? historyErrorId : undefined} error={current.error} onAskAi={onAskAiRepair} onApplySafeRepair={(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic) => {
          const applied = applyDiagnosticSafeRepairToNodes(draft, index, current.error!, repair, resolved);
          if (!applied) return;
          retireEvaluation();
          setDraft(applied.nodes);
          setTyped({});
          onDiagnosticError?.(null);
          apply(undefined, applied.nodes);
        }} />}
        {(fields.length > 0 || node?.kind === 'surface-emboss') && (
          <>
            <div className="row-actions flex items-center gap-1.5">
              <Button
                ref={applyButton}
                variant="default"
                size="sm"
                className="primary h-8! flex-1 text-xs"
                disabled={applyDisabled}
                title={applyDisabledReasonText ?? undefined}
                onClick={event => apply(event.currentTarget)}
              >
                {t('nodeEditor.apply')}
              </Button>
              <Button
                ref={resetButton}
                variant="outline"
                size="sm"
                className="h-8 flex-1 text-xs"
                disabled={(!changed && !hasActiveApplyPending && !hasInsetDraft && !incompleteInset && !hasInvalidNumber && !lengthProblem && !loftGuideChoice) || ordinaryLocked}
                onClick={() => resetDraft()}
              >
                {t('nodeEditor.reset')}
              </Button>
            </div>
            {applyDisabledReason && applyDisabledReason !== 'unchanged' && applyDisabledReasonText && (
              <div className="small muted" role="status" data-node-editor-apply-reason={applyDisabledReason}>
                {applyDisabledReasonText}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function HistoryExprInput({
  fieldKey,
  label,
  doc,
  unitKind,
  targetParameterName,
  draft,
  exprError,
  exprErrorId,
  exprHintId,
  onUpdateDraft,
  onCommit,
}: {
  fieldKey: string;
  label: string;
  doc: Pick<StudioDoc, 'parameters' | 'parameterExpressions' | 'drivenDimensions' | 'nodes'>;
  unitKind: DimensionUnitKind;
  targetParameterName: string | null;
  draft: HudExpressionDraft;
  exprError: string | null;
  exprErrorId: string | undefined;
  exprHintId: string | undefined;
  onUpdateDraft: (next: HudExpressionDraft | null) => void;
  onCommit: (raw: string, promos?: readonly StagedDimensionPromotion[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    const editorId = `history:${fieldKey}`;
    return registerActiveExpressionEditor({
      editorId,
      editingSourceId: null,
      targetParameterName,
      targetUnitKind: unitKind,
      getInput: () => inputRef.current,
      isCycleDependency: (symbol, deps) => wouldReferenceCreateCycle(doc, targetParameterName, symbol, deps),
      resolveOrAllocateSymbol: source => {
        const existing = draftRef.current.promotions?.find(p => p.sourceId === source.sourceId);
        if (existing) return existing.symbol;
        const map = new Map((draftRef.current.promotions ?? []).map(p => [p.symbol, p]));
        return allocateNextDimensionSymbol(doc, map);
      },
      insertReference: (token, promotion) => {
        const el = inputRef.current;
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
  }, [fieldKey, unitKind, targetParameterName, doc, onUpdateDraft]);

  return (
    <input
      ref={inputRef}
      autoFocus
      type="text"
      inputMode="text"
      aria-label={label}
      aria-invalid={exprError ? true : undefined}
      aria-describedby={exprErrorId ?? exprHintId}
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
