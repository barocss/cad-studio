import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Check, Copy, Pin, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONTROL, FIELD } from './panelStyles';
import { orderedInterference, type InterferenceOrder } from './interferenceOrder';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { DisplayMesh } from '@barocss/cad-model/engine';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Selection } from '@barocss/cad-model/app';
import { lastFeature, measureItem, type measureBetween, type MeasurePick } from '@barocss/cad-model/app';
import { lookOf } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Icon } from './atoms';
import { type MeasurePickFilter } from './measurePickHint';
import { measureQuantityText, quantityText } from './quantityText';
import { displayUnitToMm, mmToDisplayUnit, normalizeLengthUnit, type DisplayLengthUnit } from '../app/lengthUnitFormat';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { buildDisambiguatedInstanceNameMap, humanizeRawAssemblyEntityId, isRawInternalBodyId } from '../assembly/instanceDisplayLabels';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale, useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { DEFAULT_KEYMAP_PREFERENCES, getModelCommandShortcutLabel } from '../app/commands/keymap';

function localizeMeasureEntityLabel(raw: string, t: StudioTranslateFn): string {
  const trimmed = raw.trim();
  if (trimmed === 'Planar face') return t('measure.entity.planarFace');
  if (trimmed === 'Curved face') return t('measure.entity.curvedFace');
  if (trimmed === 'Line') return t('measure.entity.line');
  if (trimmed === 'Point') return t('measure.entity.point');
  if (trimmed.startsWith('Point ')) return `${t('measure.entity.point')} ${trimmed.slice('Point '.length)}`;
  return raw;
}
import { translateStudioCompanion } from '../i18n/interferenceI18n';
import { useSolvedAssemblyStateForDoc } from '../assembly/useSolvedAssemblyState';
import type { InterferenceBox3D } from '../assembly/liveJointInterference';

function computeOverlapBoxes(
  bodies: readonly BodyResult[],
  clashes: readonly { readonly a: string; readonly b: string }[],
  activePairKey: string | null,
): InterferenceBox3D[] {
  const boxes: InterferenceBox3D[] = [];
  for (const clash of clashes) {
    const key = JSON.stringify([clash.a, clash.b]);
    if (activePairKey !== null && key !== activePairKey) continue;
    const ba = bodies.find(body => body.key === clash.a);
    const bb = bodies.find(body => body.key === clash.b);
    if (!ba || !bb) continue;
    const aMin = ba.mesh.bounds.min, aMax = ba.mesh.bounds.max;
    const bMin = bb.mesh.bounds.min, bMax = bb.mesh.bounds.max;
    const min: [number, number, number] = [
      Math.max(aMin[0], bMin[0]),
      Math.max(aMin[1], bMin[1]),
      Math.max(aMin[2], bMin[2]),
    ];
    const max: [number, number, number] = [
      Math.min(aMax[0], bMax[0]),
      Math.min(aMax[1], bMax[1]),
      Math.min(aMax[2], bMax[2]),
    ];
    if (min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2]) {
      boxes.push({ min, max });
    }
  }
  return boxes;
}
import { measureSecondaryText, useMeasureSecondaryUnit } from './measureSecondaryUnits';
import {
  computeBoreCenterInfo,
  computeCylinderFaceMetrics,
  computeDihedralAngleInfo,
  computeWorldDeltas,
  copyMeasurementText,
  formatCopyableScalar,
} from './measurementPrecision';
import { measureAxesBasis } from '../app/measureProvenance';
import { resolveMeasureTargetBodyIndex, type MeasureTarget } from '../app/measureTargets';
import type { InterferenceReport } from '../app/checkInterference';
import { evaluateResultFreshnessUi } from '../app/resultFreshnessUi';
import {
  createDrivingDimension3dDraft,
  type DrivingDimension3dKind,
} from '../viewport/dimension3dDraft';
import { resolvePrimaryMeasuredDistance } from '../viewport/measureOverlayModel';
import { parseMeasureDistanceExpression } from '../app/applyMeasuredDrivingDistance';

function useCopyFeedback() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (timerRef.current !== null && typeof window !== 'undefined') window.clearTimeout(timerRef.current);
  }, []);
  const copy = (key: string, value: string) => {
    void copyMeasurementText(value).then(ok => {
      if (!ok) return;
      setCopiedKey(key);
      if (typeof window !== 'undefined') {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedKey(current => (current === key ? null : current)), 1400);
      }
    });
  };
  return { copiedKey, copy };
}

function CopyMeasureButton({
  id,
  label,
  value,
  copiedKey,
  onCopy,
}: {
  id: string;
  label: string;
  value: string;
  copiedKey: string | null;
  onCopy(key: string, text: string): void;
}) {
  const t = useStudioT();
  const copied = copiedKey === id;
  return (
    <ToolIconButton
      size="tiny"
      className="ml-1 shrink-0"
      aria-label={copied ? `Copied ${label}` : `Copy ${label} (${value})`}
      data-tip={copied ? t('measure.copiedValueTip', { value }) : t('measure.copyValueTip', { value })}
      data-measure-copy={id}
      data-measure-copy-value={value}
      data-measure-copied={copied ? 'true' : undefined}
      onClick={() => onCopy(id, value)}
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
    </ToolIconButton>
  );
}

export interface Dim3dDraftState {
  readonly kind: DrivingDimension3dKind;
  readonly valueText: string | null;
  readonly resetError: boolean;
}

export const DEFAULT_DIM3D_KIND: DrivingDimension3dKind = 'parallel-face-distance';
export const DEFAULT_DIM3D_VALUE_TEXT = '25';

export function resolveDim3dDraftForTargets(
  targetCount: number,
  firstMeasuredInfo: { readonly radius?: number; readonly length?: number } | null,
  displayUnit: DisplayLengthUnit,
): Dim3dDraftState {
  if (targetCount === 0) {
    return { kind: DEFAULT_DIM3D_KIND, valueText: DEFAULT_DIM3D_VALUE_TEXT, resetError: true };
  }
  if (targetCount === 2) {
    return { kind: 'parallel-face-distance', valueText: null, resetError: false };
  }
  if (targetCount === 1 && firstMeasuredInfo) {
    if (firstMeasuredInfo.radius !== undefined) {
      return {
        kind: 'circle-diameter',
        valueText: formatCopyableScalar(mmToDisplayUnit(firstMeasuredInfo.radius * 2, displayUnit), 3),
        resetError: true,
      };
    }
    if (firstMeasuredInfo.length !== undefined) {
      return {
        kind: 'edge-length',
        valueText: formatCopyableScalar(mmToDisplayUnit(firstMeasuredInfo.length, displayUnit), 3),
        resetError: true,
      };
    }
  }
  return { kind: DEFAULT_DIM3D_KIND, valueText: DEFAULT_DIM3D_VALUE_TEXT, resetError: true };
}

export function formatLocalizedBodyTreeName(
  doc: StudioDoc,
  body: BodyResult,
  bodies: readonly BodyResult[],
  locale: StudioLocale,
): string {
  const rawBase = formatStudioBodyName(doc, body, bodies, locale);
  const displayName = formatTreeFeatureLabel(rawBase, locale);
  const rawLast = lastFeature(doc, body);
  const last = rawLast ? formatTreeFeatureLabel(rawLast, locale) : null;
  if (last && last !== displayName) {
    return `${displayName} · ${last}`;
  }
  return displayName;
}

export function formatMeasureTargetBodyLabel(
  target: MeasureTarget,
  doc: StudioDoc | undefined,
  bodies: readonly BodyResult[] | undefined,
  locale: StudioLocale,
): string {
  if (target.occurrence) {
    return formatTreeFeatureLabel(target.occurrence.name, locale);
  }
  if (doc && bodies && bodies.length > 0) {
    const idx = resolveMeasureTargetBodyIndex(target, doc, bodies);
    const matched = idx >= 0 ? bodies[idx] : bodies.find(b => b.key === target.body);
    if (matched) {
      return formatLocalizedBodyTreeName(doc, matched, bodies, locale);
    }
  }
  return formatTreeFeatureLabel(target.label, locale);
}

interface MeasurementInspectorProps { pickFilter: MeasurePickFilter; targets: MeasureTarget[]; items: ({ pick: MeasurePick; mesh: DisplayMesh } | null)[]; measured: ReturnType<typeof measureBetween> | null; approximateDistance?: boolean; units?: 'mm' | 'inch'; doc?: StudioDoc; bodies?: readonly BodyResult[]; onClose(): void; onClearTargets?(): void; onPin?(): void; canPinCanvasDim?: boolean; pinnedCanvasDimCount?: number; onPinCanvasDim?(): void; onClearPinnedCanvasDims?(): void; onSendToAi?(): void; onMeshCircle?(): void; canSaveDriven?: boolean; onSaveDriven?(name: string): { ok: true } | { error: string }; onPromoteVariable?(name: string, value: number, label: string): { ok: true } | { error: string }; onApplyDrivingDistance?(targetInput: number | string): { ok: true } | { error: string }; onApplyDrivingSingle?(kind: 'circle-diameter' | 'edge-length', targetInput: number | string): { ok: true } | { error: string }; drivingDistanceSameBody?: boolean; parameters?: Readonly<Record<string, number>> }
export function MeasurementInspector({ pickFilter, targets, items, measured, approximateDistance, units, doc, bodies, onClose, onClearTargets, onPin, canPinCanvasDim, pinnedCanvasDimCount = 0, onPinCanvasDim, onClearPinnedCanvasDims, onSendToAi, onMeshCircle, canSaveDriven, onSaveDriven, onPromoteVariable, onApplyDrivingDistance, onApplyDrivingSingle, drivingDistanceSameBody, parameters }: MeasurementInspectorProps) {
  const locale = useStudioLocale();
  const displayUnit = normalizeLengthUnit(units);
  const isInch = displayUnit === 'in';
  const lenUnit = isInch ? 'in' : 'mm';
  const areaUnit = isInch ? 'in²' : 'mm²';
  const fmtLen = (mm: number, digits: 2 | 3) => `${measureQuantityText(mmToDisplayUnit(mm, displayUnit), digits)} ${lenUnit}`;
  const fmtArea = (mm2: number, digits: 2 | 3) => `${measureQuantityText(isInch ? mm2 / (25.4 * 25.4) : mm2, digits)} ${areaUnit}`;
  const [drivenName, setDrivenName] = useState('');
  const [drivenError, setDrivenError] = useState<string | null>(null);
  const [promoteName, setPromoteName] = useState('');
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [dim3dKind, setDim3dKind] = useState<DrivingDimension3dKind>(DEFAULT_DIM3D_KIND);
  const [dim3dValueText, setDim3dValueText] = useState(DEFAULT_DIM3D_VALUE_TEXT);
  const [dim3dApplyError, setDim3dApplyError] = useState<string | null>(null);
  const lastMeasuredDistRef = useRef<number | null>(null);
  const measuredItems = targets.map((target, k) => {
    const item = items[k];
    return item ? { target, item, info: measureItem(item.mesh, item.pick) } : { target, item: null, info: null };
  });
  const firstMeasuredInfo = measuredItems[0]?.info ?? null;
  const singleTargetSig = targets.length === 1
    ? `${targets[0]?.body ?? ''}:${firstMeasuredInfo?.radius ?? ''}:${firstMeasuredInfo?.length ?? ''}:${firstMeasuredInfo?.label ?? ''}`
    : '';
  useEffect(() => {
    const next = resolveDim3dDraftForTargets(targets.length, firstMeasuredInfo, displayUnit);
    setDim3dKind(next.kind);
    if (next.valueText !== null) {
      setDim3dValueText(next.valueText);
    }
    if (next.resetError) {
      setDim3dApplyError(null);
    }
    if (targets.length === 0) {
      lastMeasuredDistRef.current = null;
    }
  }, [targets.length, singleTargetSig, displayUnit]);
  const primaryMeasured = measured ? resolvePrimaryMeasuredDistance(measured) : null;
  useEffect(() => {
    if (!primaryMeasured) {
      lastMeasuredDistRef.current = null;
      return;
    }
    const displayedVal = mmToDisplayUnit(primaryMeasured.value, displayUnit);
    if (lastMeasuredDistRef.current === null || Math.abs(lastMeasuredDistRef.current - displayedVal) > 1e-6) {
      lastMeasuredDistRef.current = displayedVal;
      setDim3dValueText(formatCopyableScalar(displayedVal, 3));
      setDim3dApplyError(null);
    }
  }, [primaryMeasured?.value, displayUnit]);
  const parsedDim3dInput = parseMeasureDistanceExpression(dim3dValueText, parameters ?? {}, { allowZero: true });
  const parsedDim3dValueMm = parsedDim3dInput.ok
    ? (parsedDim3dInput.expression ? parsedDim3dInput.valueMm : displayUnitToMm(parsedDim3dInput.valueMm, displayUnit))
    : NaN;
  const dim3dValidation = createDrivingDimension3dDraft({
    id: 'dim3d_draft',
    kind: dim3dKind,
    targetIds: targets.map((_, idx) => `target_${idx + 1}`),
    valueMm: parsedDim3dValueMm,
  });
  const isSameBodyTargets = Boolean(
    drivingDistanceSameBody ||
      (targets.length === 2 &&
        targets[0] &&
        targets[1] &&
        targets[0].body === targets[1].body &&
        (targets[0].occurrence?.id ?? '') === (targets[1].occurrence?.id ?? '')),
  );
  const canApplyTwoTarget = Boolean(
    onApplyDrivingDistance &&
      dim3dKind === 'parallel-face-distance' &&
      parsedDim3dInput.ok &&
      dim3dValidation.ok &&
      !isSameBodyTargets &&
      measured &&
      targets.length === 2,
  );
  const canApplySingleTarget = Boolean(
    onApplyDrivingSingle &&
      (dim3dKind === 'circle-diameter' || dim3dKind === 'edge-length') &&
      parsedDim3dInput.ok &&
      dim3dValidation.ok &&
      targets.length === 1 &&
      ((dim3dKind === 'circle-diameter' && firstMeasuredInfo?.radius !== undefined) ||
        (dim3dKind === 'edge-length' && firstMeasuredInfo?.length !== undefined)),
  );
  const canApplyDrivingDistance = canApplyTwoTarget || canApplySingleTarget;
  const submitDrivingDistance = () => {
    if (!canApplyDrivingDistance) return;
    const payload = parsedDim3dInput.ok && parsedDim3dInput.expression ? dim3dValueText.trim() : parsedDim3dValueMm;
    const res = canApplySingleTarget && onApplyDrivingSingle && (dim3dKind === 'circle-diameter' || dim3dKind === 'edge-length')
      ? onApplyDrivingSingle(dim3dKind, payload)
      : onApplyDrivingDistance?.(payload);
    if (!res || !('ok' in res) || !res.ok) {
      setDim3dApplyError(res && 'error' in res ? res.error : '');
      return;
    }
    setDim3dApplyError(null);
  };
  const t = useStudioT();
  const shortcutAria = getModelCommandShortcutLabel('measure', 'Shift+M', DEFAULT_KEYMAP_PREFERENCES);
  const secondary = useMeasureSecondaryUnit();
  const { copiedKey, copy } = useCopyFeedback();
  const extra = (value: number, dimension: 'length' | 'area' = 'length') => {
    const text = secondary.unit === 'inch' ? measureSecondaryText(value, dimension) : null;
    return text ? ` (${text})` : '';
  };
  const localizedPickHint = (slot: 'from' | 'to') => {
    const target = pickFilter === 'all'
      ? t('measure.pickHintFaceEdgeVertex')
      : pickFilter === 'edge'
      ? t('measure.pickHintEdge')
      : pickFilter === 'vertex'
      ? t('measure.pickHintVertex')
      : t('measure.pickHintFace');
    const slotText = slot === 'from' ? t('measure.from') : t('measure.to');
    const base = t('measure.pickHintPrompt', { target, slot: slotText });
    return pickFilter === 'all' ? base : `${base}${t('measure.pickHintChangeFilter')}`;
  };
  const deltas = measured ? computeWorldDeltas(measured) : null;
  const boreCenter = measured ? computeBoreCenterInfo(items, measured) : null;
  const dihedral = measured ? computeDihedralAngleInfo(measured) : null;

  // Single primary hero metric so users see the key dimension immediately without hunting through 15 rows.
  const hero = (() => {
    if (measured) {
      if (measured.distance <= 1e-3 && measured.angle !== undefined && measured.angle > 1e-3) {
        return {
          kind: 'angle' as const,
          label: t('measure.angle'),
          valueText: `${measureQuantityText(measured.angle, 2)}°`,
          copyId: 'hero-angle',
          copyValue: formatCopyableScalar(measured.angle, 3),
          subtitle: dihedral?.relation === 'perpendicular'
            ? t('measure.perpendicularRight')
            : dihedral?.relation === 'angled'
            ? `${t('measure.dihedralObtuse')} ${measureQuantityText(dihedral.supplement, 2)}°`
            : undefined,
        };
      }
      const primary = resolvePrimaryMeasuredDistance(measured);
      const primaryDist = primary.value;
      return {
        kind: 'distance' as const,
        label: primary.kind === 'normal' ? t('measure.normalDistance') : t('measure.distance'),
        valueText: `${approximateDistance ? '≈' : ''}${fmtLen(primaryDist, 3)}${extra(primaryDist)}`,
        copyId: 'hero-distance',
        copyValue: formatCopyableScalar(primaryDist, 3),
        subtitle: measured.angle !== undefined && measured.angle <= 0.25 && primary.kind === 'normal'
          ? t('measure.parallelZero')
          : measured.angle !== undefined && measured.angle <= 0.25 && measured.normalDistance !== undefined
          ? `${t('measure.normalDistance')} ${fmtLen(measured.normalDistance, 3)} · ${t('measure.parallelZero')}`
          : measured.angle !== undefined && measured.angle > 0.25
          ? `${t('measure.angle')} ${measureQuantityText(measured.angle, 2)}°`
          : undefined,
      };
    }
    const first = measuredItems[0]?.info;
    if (!first) return null;
    if (first.radius !== undefined) {
      return {
        kind: 'diameter' as const,
        label: t('measure.diameter'),
        valueText: `Ø ${fmtLen(first.radius * 2, 3)}${extra(first.radius * 2)}`,
        copyId: 'hero-diameter',
        copyValue: formatCopyableScalar(first.radius * 2, 3),
        subtitle: `${t('measure.radius')} ${fmtLen(first.radius, 3)}`,
      };
    }
    if (first.length !== undefined) {
      return {
        kind: 'length' as const,
        label: t('measure.length'),
        valueText: `${fmtLen(first.length, 2)}${extra(first.length)}`,
        copyId: 'hero-length',
        copyValue: formatCopyableScalar(first.length, 3),
        subtitle: localizeMeasureEntityLabel(first.label, t),
      };
    }
    if (first.area !== undefined) {
      return {
        kind: 'area' as const,
        label: t('measure.area'),
        valueText: `${fmtArea(first.area, 2)}${extra(first.area, 'area')}`,
        copyId: 'hero-area',
        copyValue: formatCopyableScalar(first.area, 3),
        subtitle: localizeMeasureEntityLabel(first.label, t),
      };
    }
    return null;
  })();

  const heroScalar = hero ? Number(hero.copyValue) : NaN;
  const submitPromote = () => {
    if (!onPromoteVariable || !hero || !Number.isFinite(heroScalar)) return;
    const res = onPromoteVariable(promoteName, heroScalar, hero.label);
    if (!('ok' in res) || !res.ok) {
      setPromoteError('error' in res ? res.error : t('measure.invalidDriven'));
      return;
    }
    setPromoteError(null);
    setPromoteName('');
  };

  const submitDriven = () => {
    if (!onSaveDriven) return;
    const res = onSaveDriven(drivenName);
    if (!('ok' in res) || !res.ok) {
      setDrivenError('error' in res ? res.error : t('measure.invalidDriven'));
      return;
    }
    setDrivenError(null);
    setDrivenName('');
  };
  return <aside className="card props" aria-label={t('measure.aria')} tabIndex={-1} aria-keyshortcuts={shortcutAria} onKeyDown={e => {
    if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }}>
        <div className="card-title">
          <span>{t('inspector.measure')}</span>
          <div className="flex items-center gap-1">
            {canPinCanvasDim && onPinCanvasDim && (
              <Button
                size="sm"
                variant="secondary"
                type="button"
                data-measure-pin-btn="true"
                aria-label={t('measure.pinCanvasDimAria')}
                className="h-6 gap-1 px-2 text-xs"
                onClick={onPinCanvasDim}
              >
                <Pin className="size-3.5" aria-hidden="true" />
                <span>{t('measure.pinCanvasDim')}</span>
              </Button>
            )}
            {targets.length > 0 && onClearTargets && (
              <Button
                size="sm"
                variant="ghost"
                type="button"
                data-measure-clear-targets="true"
                aria-label={t('measure.clearSelection')}
                className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setDim3dKind(DEFAULT_DIM3D_KIND);
                  setDim3dValueText(DEFAULT_DIM3D_VALUE_TEXT);
                  setDim3dApplyError(null);
                  lastMeasuredDistRef.current = null;
                  onClearTargets();
                }}
              >
                {t('measure.clearSelection')}
              </Button>
            )}
            <ToolIconButton size="tiny" aria-label={t('measure.doneAria')} data-tip={t('measure.doneAria')} data-tip-key="Esc" data-tip-focus="" onClick={onClose}><Icon name="close" small /></ToolIconButton>
          </div>
        </div>
        {targets.length === 0 && (
          <div
            className="mt-1 flex flex-col gap-1.5 rounded-md border border-border/60 bg-background/40 px-3 py-3 text-xs text-muted-foreground"
            data-measure-empty-state="true"
            role="status"
          >
            <div className="font-medium text-foreground">{t('measure.emptyTitle')}</div>
            <div>{localizedPickHint('from')}</div>
          </div>
        )}
        {pinnedCanvasDimCount > 0 && onClearPinnedCanvasDims && (
          <div className="flex items-center justify-end pb-1">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              data-measure-clear-pins-btn="true"
              className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={onClearPinnedCanvasDims}
            >
              <X className="size-3.5" aria-hidden="true" />
              <span>{t('measure.clearAllPinnedDims', { count: pinnedCanvasDimCount })}</span>
            </Button>
          </div>
        )}
        {hero && (
          <div className="measure-hero" data-measure-hero="true" data-measure-hero-kind={hero.kind}>
            <div className="measure-hero-head">
              <span className="measure-hero-label">{hero.label}</span>
              <CopyMeasureButton id={hero.copyId} label={hero.label} value={hero.copyValue} copiedKey={copiedKey} onCopy={copy} />
            </div>
            <div className="measure-hero-value">{hero.valueText}</div>
            {hero.subtitle && <div className="measure-hero-sub">{hero.subtitle}</div>}
          </div>
        )}
        {measuredItems.some(m => !m.item) && measuredItems.map(({ target, item }, k) => {
          if (item) return null;
          const slot = k ? t('measure.to') : t('measure.from');
          const targetDesc = formatMeasureTargetBodyLabel(target, doc, bodies, locale);
          return (
            <div key={k} className="measure-item empty" role="status">
              {t('measure.targetUnavailable', { slot, target: targetDesc })} {localizedPickHint(k ? 'to' : 'from')}
            </div>
          );
        })}
        {(onPin || (onSendToAi && (measured || items.some(Boolean)))) && (
          <div className="flex flex-wrap items-center gap-1 py-1">
            {onSendToAi && (measured || items.some(Boolean)) && (
              <Button size="sm" variant="secondary" data-measure-send-ai="true" onClick={onSendToAi}>
                <Icon name="chat" small />{t('measure.sendToAi')}
              </Button>
            )}
            {onPin && <Button size="sm" variant="ghost" data-measure-focus onClick={onPin}>{t('measure.pinMeasurement')}</Button>}
          </div>
        )}
        {targets.length > 0 && <details className="measure-details" data-measure-details="true">
          <summary className="measure-details-summary">{t('measure.detailsToggle')}</summary>
          <div className="measure-details-body">
            <div className="muted small">{t('measure.focusHint')}</div>
            {onPromoteVariable && hero && Number.isFinite(heroScalar) && (
              <div className="flex flex-col gap-1 py-1" data-measure-promote-card="true">
                <div className="flex items-center gap-1">
                  <Input
                    className="min-w-0 flex-1 h-7 text-xs mono"
                    data-measure-promote-input="true"
                    aria-label={t('measure.promoteNameAria')}
                    placeholder={t('measure.promoteNamePlaceholder')}
                    value={promoteName}
                    onChange={e => { setPromoteError(null); setPromoteName(e.target.value); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitPromote(); } e.stopPropagation(); }}
                  />
                  <Button size="sm" variant="secondary" type="button" className="shrink-0 whitespace-nowrap" data-measure-promote-btn="true" onClick={submitPromote}>
                    {t('measure.promoteToParam')}
                  </Button>
                </div>
                {promoteError && <div className="warn small" role="status" data-measure-promote-error="true">{promoteError}</div>}
              </div>
            )}
            {canSaveDriven && onSaveDriven && (
              <div className="flex flex-col gap-1 py-1">
                <div className="flex items-center gap-1">
                  <Input
                    className="min-w-0 flex-1 h-7 text-xs mono"
                    aria-label={t('measure.drivenNameAria')}
                    placeholder={t('measure.drivenNamePlaceholder')}
                    value={drivenName}
                    onChange={e => { setDrivenError(null); setDrivenName(e.target.value); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitDriven(); } e.stopPropagation(); }}
                  />
                  <Button size="sm" variant="secondary" type="button" className="shrink-0 whitespace-nowrap" onClick={submitDriven}>{t('measure.saveDriven')}</Button>
                </div>
                {drivenError && <div className="warn small" role="status">{drivenError}</div>}
              </div>
            )}
            {onMeshCircle && <Button onClick={onMeshCircle}>{t('measure.referenceCircleMesh')}</Button>}
            <div className={FIELD}><span>{t('measure.secondaryUnits')}</span>
              <Select value={secondary.unit} onValueChange={v => secondary.set(v === 'inch' ? 'inch' : 'none')}>
                <SelectTrigger
                  size="sm"
                  aria-label={t('measure.secondaryUnitsAria')}
                  className={CONTROL}
                  onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}
                  onKeyUp={event => event.stopPropagation()}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('measure.secondaryUnitNone')}</SelectItem>
                  <SelectItem value="inch">{t('measure.secondaryUnitInch')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {!secondary.persistent && <div className="empty" role="status" aria-label="Measure unit preference">{t('measure.storageUnavailable')}</div>}
            {measuredItems.map(({ target, item, info: it }, k) => {
              const slot = k ? t('measure.to') : t('measure.from');
              if (!item || !it) return null;
              const slotKey = k ? 'to' : 'from';
              const cylMetrics = item.pick.face !== undefined
                ? computeCylinderFaceMetrics(item.mesh, item.pick.face)
                : null;
              const effectiveArea = cylMetrics ? cylMetrics.analyticArea : it.area;
              const areaIsMeshApprox = !cylMetrics && it.areaBasis === 'display mesh';
              const centerAxisText = cylMetrics
                ? `X ${measureQuantityText(mmToDisplayUnit(cylMetrics.centerAxisPoint[0], displayUnit), isInch ? 3 : 2)}, Y ${measureQuantityText(mmToDisplayUnit(cylMetrics.centerAxisPoint[1], displayUnit), isInch ? 3 : 2)}, Z ${measureQuantityText(mmToDisplayUnit(cylMetrics.centerAxisPoint[2], displayUnit), isInch ? 3 : 2)} ${lenUnit}`
                : null;
              const centerAxisCopy = cylMetrics
                ? `${formatCopyableScalar(cylMetrics.centerAxisPoint[0], 3)}, ${formatCopyableScalar(cylMetrics.centerAxisPoint[1], 3)}, ${formatCopyableScalar(cylMetrics.centerAxisPoint[2], 3)}`
                : '';
              return <div key={k} className="measure-item">
                <div className="kv">{slot} <b>{localizeMeasureEntityLabel(it.label, t)}</b></div>
                <div className="kv">{t('measure.body')} <b>{formatMeasureTargetBodyLabel(target, doc, bodies, locale)}</b></div>
                {it.length !== undefined && (
                  <div className="kv">{t('measure.length')} <b>{fmtLen(it.length, 2)}{it.lengthBasis === 'display mesh' ? ` ${t('measure.meshSuffix')}` : ''}{extra(it.length)}</b><CopyMeasureButton id={`${slotKey}-length`} label={`${slot} ${t('measure.length')}`} value={formatCopyableScalar(it.length, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
                )}
                {effectiveArea !== undefined && (
                  <div className="kv">{t('measure.area')} <b>{fmtArea(effectiveArea, 2)}{areaIsMeshApprox ? ` ${t('measure.meshSuffix')}` : ''}{extra(effectiveArea, 'area')}</b><CopyMeasureButton id={`${slotKey}-area`} label={`${slot} ${t('measure.area')}`} value={formatCopyableScalar(effectiveArea, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
                )}
                {it.radius !== undefined && <>
                  <div className="kv">{t('measure.radius')} <b>{fmtLen(it.radius, 3)}{extra(it.radius)}</b><CopyMeasureButton id={`${slotKey}-radius`} label={`${slot} ${t('measure.radius')}`} value={formatCopyableScalar(it.radius, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
                  <div className="kv">{t('measure.diameter')} <b>Ø {fmtLen(it.radius * 2, 3)}{extra(it.radius * 2)}</b><CopyMeasureButton id={`${slotKey}-diameter`} label={`${slot} ${t('measure.diameter')}`} value={formatCopyableScalar(it.radius * 2, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
                </>}
                {cylMetrics && <>
                  <div className="kv" data-measure-center-axis="true">{t('measure.centerAxis')} <b>{centerAxisText}</b><CopyMeasureButton id={`${slotKey}-center-axis`} label={`${slot} ${t('measure.centerAxis')}`} value={centerAxisCopy} copiedKey={copiedKey} onCopy={copy} /></div>
                  <div className="kv" data-measure-circumference="true">{t('measure.circumference')} <b>{fmtLen(cylMetrics.circumference, 2)}{extra(cylMetrics.circumference)}</b><CopyMeasureButton id={`${slotKey}-circumference`} label={`${slot} ${t('measure.circumference')}`} value={formatCopyableScalar(cylMetrics.circumference, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
                </>}
              </div>;
            })}
            {measured && deltas && <>
              <div className="card-title mt-2.5">{t('measure.between')}</div>
              <div className="kv">{t('measure.distance')} <b>{fmtLen(measured.distance, 3)}{approximateDistance ? ` ${t('measure.meshApproxSuffix')}` : ''}{extra(measured.distance)}</b><CopyMeasureButton id="distance" label={t('measure.distance')} value={formatCopyableScalar(measured.distance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
              <div className="kv">{t('measure.minClearance')} <b>{fmtLen(measured.distance, 3)}{extra(measured.distance)}</b><CopyMeasureButton id="min-clearance" label={t('measure.minClearance')} value={formatCopyableScalar(measured.distance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
              {boreCenter && (
                <div className="kv">
                  {boreCenter.kind === 'bore-to-bore' ? t('measure.centerToCenter') : t('measure.centerToTarget')}{' '}
                  <b>{fmtLen(boreCenter.centerDistance, 3)}{boreCenter.coaxial ? ` (${t('measure.coaxial')})` : ''}{extra(boreCenter.centerDistance)}</b>
                  <CopyMeasureButton id="center-to-center" label={t('measure.centerToCenter')} value={formatCopyableScalar(boreCenter.centerDistance, 3)} copiedKey={copiedKey} onCopy={copy} />
                </div>
              )}
              {measured.normalDistance !== undefined && (
                <div className="kv">{t('measure.normalDistance')} <b>{fmtLen(measured.normalDistance, 3)}{extra(measured.normalDistance)}</b><CopyMeasureButton id="normal-distance" label={t('measure.normalDistance')} value={formatCopyableScalar(measured.normalDistance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
              )}
              {measured.angle !== undefined && (
                <div className="kv">{t('measure.angle')} <b>{measureQuantityText(measured.angle, 2)}°</b><CopyMeasureButton id="angle" label={t('measure.angle')} value={formatCopyableScalar(measured.angle, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
              )}
              {dihedral && (
                <div className="kv">
                  {dihedral.relation === 'parallel' ? t('measure.parallelism') : dihedral.relation === 'perpendicular' ? t('measure.dihedral') : t('measure.dihedralObtuse')}{' '}
                  <b>{dihedral.relation === 'parallel' ? t('measure.parallelZero') : dihedral.relation === 'perpendicular' ? t('measure.perpendicularRight') : `${measureQuantityText(dihedral.supplement, 2)}°`}</b>
                  {dihedral.relation === 'angled' && (
                    <CopyMeasureButton id="dihedral-angle" label={t('measure.dihedral')} value={formatCopyableScalar(dihedral.supplement, 3)} copiedKey={copiedKey} onCopy={copy} />
                  )}
                </div>
              )}
              {measured.axes && (
                <div className="kv" aria-label={t('measure.axes')}>{t('measure.axes')} <b>{measured.axes.coaxial ? t('measure.coaxial') : `${t('measure.axesApartOff', { angle: measureQuantityText(measured.axes.angle, 3), offset: measureQuantityText(measured.axes.offset, 3) })}${extra(measured.axes.offset)}`} <span className="muted">({measureAxesBasis})</span></b>{!measured.axes.coaxial && <CopyMeasureButton id="axes-offset" label={t('measure.axes')} value={formatCopyableScalar(measured.axes.offset, 3)} copiedKey={copiedKey} onCopy={copy} />}</div>
              )}
              <div className="kv">ΔX ΔY ΔZ <b>{[deltas.dx, deltas.dy, deltas.dz].map((d) => measureQuantityText(mmToDisplayUnit(d, displayUnit), isInch ? 3 : 2)).join(', ')} {lenUnit}{secondary.unit === 'inch' && ` (${[deltas.dx, deltas.dy, deltas.dz].map((d) => measureSecondaryText(d) ?? t('measure.valueUnavailable')).join(', ')})`}</b><CopyMeasureButton id="delta-xyz" label="ΔX ΔY ΔZ" value={`${formatCopyableScalar(deltas.dx, 3)}, ${formatCopyableScalar(deltas.dy, 3)}, ${formatCopyableScalar(deltas.dz, 3)}`} copiedKey={copiedKey} onCopy={copy} /></div>
              <div className="kv">ΔX <b>{fmtLen(deltas.dx, 3)}{extra(deltas.dx)}</b><CopyMeasureButton id="delta-x" label="ΔX" value={formatCopyableScalar(deltas.dx, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
              <div className="kv">ΔY <b>{fmtLen(deltas.dy, 3)}{extra(deltas.dy)}</b><CopyMeasureButton id="delta-y" label="ΔY" value={formatCopyableScalar(deltas.dy, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
              <div className="kv">ΔZ <b>{fmtLen(deltas.dz, 3)}{extra(deltas.dz)}</b><CopyMeasureButton id="delta-z" label="ΔZ" value={formatCopyableScalar(deltas.dz, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
            </>}
          </div>
        </details>}
        {targets.length > 0 && <div className="mt-2 flex flex-col gap-1.5 rounded-md border border-border/60 bg-background/40 p-2" data-dim3d-draft-card="true">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.04em]">{t('dim3d.title')}</div>
          <div className="text-[10px] text-muted-foreground">{t('dim3d.roleHint')}</div>
          <div className={FIELD}>
            <span>{t('dim3d.kindLabel')}</span>
            <Select value={dim3dKind} onValueChange={v => setDim3dKind(v as DrivingDimension3dKind)}>
              <SelectTrigger size="sm" className={CONTROL} aria-label={t('dim3d.kindLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="parallel-face-distance">{t('dim3d.kind.parallel-face-distance')}</SelectItem>
                <SelectItem value="circle-diameter">{t('dim3d.kind.circle-diameter')}</SelectItem>
                <SelectItem value="edge-length">{t('dim3d.kind.edge-length')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className={FIELD}>
            <span>{t('dim3d.valueLabelUnit', { unit: lenUnit })}</span>
            <div className="flex items-center gap-1">
              <Input
                type="text"
                inputMode="text"
                aria-label={t('dim3d.valueLabelUnit', { unit: lenUnit })}
                placeholder={t('measure.expressionPlaceholder')}
                data-dim3d-value-input="true"
                value={dim3dValueText}
                onChange={(e) => { setDim3dApplyError(null); setDim3dValueText(e.target.value); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitDrivingDistance();
                  }
                  e.stopPropagation();
                }}
                className="h-6 w-28 text-right font-mono text-[11px]"
              />
              <Button
                size="sm"
                variant="default"
                type="button"
                data-dim3d-apply="true"
                disabled={!canApplyDrivingDistance}
                onClick={submitDrivingDistance}
              >
                {t('dim3d.apply')}
              </Button>
            </div>
          </label>
          {dim3dKind === 'parallel-face-distance' && parameters && Object.keys(parameters).length > 0 && (() => {
            const paramEntries = Object.entries(parameters).filter(([, v]) => typeof v === 'number' && Number.isFinite(v));
            if (paramEntries.length === 0) return null;
            const canClickChip = Boolean(onApplyDrivingDistance && !isSameBodyTargets && measured && targets.length === 2);
            return (
              <div className="flex flex-wrap items-center gap-1 pt-0.5" data-measure-param-chips="true" aria-label={t('measure.paramChipsLabel')}>
                {paramEntries.map(([name, val]) => (
                  <Button
                    key={name}
                    type="button"
                    size="sm"
                    variant="outline"
                    data-measure-param-chip={name}
                    disabled={!canClickChip}
                    className="h-6 px-2 font-mono text-[11px]"
                    onClick={() => {
                      const expr = `=${name}`;
                      setDim3dValueText(expr);
                      setDim3dApplyError(null);
                      if (!onApplyDrivingDistance || !canClickChip) return;
                      const res = onApplyDrivingDistance(expr);
                      if (!('ok' in res) || !res.ok) {
                        setDim3dApplyError('error' in res ? res.error : '');
                      }
                    }}
                  >
                    {`=${name} · ${measureQuantityText(val, 2)} mm`}
                  </Button>
                ))}
              </div>
            );
          })()}
          <div
            role="status"
            data-dim3d-validation={dim3dValidation.ok && !isSameBodyTargets ? 'ok' : 'invalid'}
            className={dim3dApplyError ? 'text-[10.5px] text-destructive' : dim3dValidation.ok && !isSameBodyTargets ? 'text-[10.5px] text-emerald-600 dark:text-emerald-400' : 'text-[10.5px] text-muted-foreground'}
          >
            {dim3dApplyError
              ? dim3dApplyError
              : isSameBodyTargets && dim3dKind === 'parallel-face-distance'
              ? t('dim3d.sameBodyDisabled')
              : dim3dValidation.ok && dim3dValidation.draft
              ? t('dim3d.statusReadyUnit', {
                  targets: dim3dValidation.draft.targetIds.length,
                  value: measureQuantityText(mmToDisplayUnit(dim3dValidation.draft.valueMm, displayUnit), isInch ? 3 : 2),
                  unit: lenUnit,
                })
              : !parsedDim3dInput.ok || !Number.isFinite(parsedDim3dValueMm)
              ? t('dim3d.err.invalidValue')
              : t('dim3d.err.requiresTargets', {
                  kind: t(`dim3d.kind.${dim3dKind}`),
                  count: dim3dKind === 'parallel-face-distance' ? 2 : 1,
                })}
          </div>
        </div>}
        {targets.length > 0 && !items.some(item => !item) && <div className="empty">{targets.length < 2 ? localizedPickHint('to') : t('measure.clickAgainStartOver')}</div>}
      </aside>;
}

export function PinnedMeasurement({ distance, onClear, onSendToAi }: { distance: number | null; onClear(): void; onSendToAi?(): void }) {
  const t = useStudioT();
  const shortcutAria = getModelCommandShortcutLabel('measure', 'Shift+M', DEFAULT_KEYMAP_PREFERENCES);
  const { copiedKey, copy } = useCopyFeedback();
  return <aside className="card props" aria-label={t('measure.pinnedAria')} tabIndex={-1} aria-keyshortcuts={shortcutAria} onKeyDown={e => {
    if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      onClear();
    }
  }}>
    <div className="card-title">{t('measure.pinnedTitle')} <ToolIconButton size="tiny" data-measure-focus aria-label={t('measure.clearPinnedAria')} onClick={onClear}><Icon name="close" small /></ToolIconButton></div>
    <div className="muted small">{t('measure.focusHint')}</div>
    {distance === null ? <div className="empty" role="status">{t('measure.unavailable')}</div>
      : <>
          <div className="kv">{t('measure.normalDistance')} <b>{measureQuantityText(distance, 3)} mm</b><CopyMeasureButton id="pinned-normal" label={t('measure.normalDistance')} value={formatCopyableScalar(distance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          {onSendToAi && (
            <Button size="sm" variant="secondary" data-measure-send-ai="true" onClick={onSendToAi}>
              <Icon name="chat" small />{t('measure.sendToAi')}
            </Button>
          )}
        </>}
  </aside>;
}

export type InterferenceResult = InterferenceReport | 'busy';
interface InterferenceInspectorProps { doc: StudioDoc; bodies: BodyResult[]; clashes: InterferenceResult; setClashes(value: null): void; setSelection: Dispatch<SetStateAction<Selection>>; poseOverride?: unknown; onHighlightInterference?: (boxes: readonly InterferenceBox3D[] | null) => void }
export function InterferenceInspector({ doc, bodies, clashes, setClashes, setSelection, poseOverride, onHighlightInterference }: InterferenceInspectorProps) {
  const locale = useStudioLocale();
  const solvedAssemblyState = useSolvedAssemblyStateForDoc(doc);
  const ti = (key: Parameters<typeof translateStudioCompanion>[1], vars?: Record<string, string | number>) =>
    translateStudioCompanion(locale, key, vars);
  const freshness = clashes !== 'busy'
    ? evaluateResultFreshnessUi(clashes.stampedResult, doc, 'freshness.interferenceStaleBanner', locale, poseOverride)
    : null;
  const isStale = freshness?.status === 'stale';
  return <aside className="card props" aria-label={ti('interference.ariaLabel')} data-interference-solved-status={solvedAssemblyState?.status} data-interference-solved-dof={solvedAssemblyState?.dof} data-interference-freshness={freshness?.status ?? 'current'}>
    <div className="card-title">
      <span>{ti('interference.title')}</span>
      {isStale && (
        <span className="warn small font-mono font-semibold" data-interference-freshness-badge="stale">
          {freshness.badgeText}
        </span>
      )}
      <ToolIconButton size="tiny" aria-label={ti('interference.close')} onClick={() => setClashes(null)}><Icon name="close" small /></ToolIconButton>
    </div>
    {isStale && (
      <div role="status" className="warn small mb-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1" data-interference-stale-banner="true">
        {freshness.bannerText}
      </div>
    )}
    {clashes === 'busy' ? <div className="empty">{ti('interference.checking')}</div>
      : <InterferenceResults doc={doc} bodies={bodies} clashes={clashes} setSelection={setSelection} onHighlightInterference={onHighlightInterference} />}
  </aside>;
}

/** Report display owns its transient ordering, not calculation or selection authority. */
function InterferenceResults({ doc, bodies, clashes, setSelection, onHighlightInterference }: Omit<InterferenceInspectorProps, 'clashes' | 'setClashes'> & { clashes: InterferenceReport }) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const ti = (key: Parameters<typeof translateStudioCompanion>[1], vars?: Record<string, string | number>) =>
    translateStudioCompanion(locale, key, vars);
  const [state, setState] = useState<{ report: InterferenceReport; order: InterferenceOrder }>({ report: clashes, order: 'original' });
  const [activePairKey, setActivePairKey] = useState<string | null>(null);
  const knownLabelsRef = useRef<Map<string, string>>(new Map());
  const order = state.report === clashes ? state.order : 'original';
  if (state.report !== clashes) {
    setState({ report: clashes, order: 'original' });
    if (activePairKey !== null) setActivePairKey(null);
  }
  useEffect(() => {
    if (!onHighlightInterference) return;
    const boxes = computeOverlapBoxes(bodies, clashes.clashes, activePairKey);
    onHighlightInterference(boxes.length > 0 ? boxes : null);
    return () => { onHighlightInterference(null); };
  }, [bodies, clashes, activePairKey, onHighlightInterference]);
  const fallbackPartWord = t('assemble.instance.unnamedPart');
  const removedSuffix = t('assemble.instance.removedSuffix');
  const disambiguatedInstances = buildDisambiguatedInstanceNameMap(doc.instances);
  const names = bodies.map(body => {
    const slashIdx = body.key.indexOf('/');
    if (slashIdx > 0) {
      const instId = body.key.slice(0, slashIdx);
      const suffix = body.key.slice(slashIdx + 1);
      const instLabel = disambiguatedInstances.get(instId)
        ?? doc.instances?.find(i => i.id === instId)?.name
        ?? humanizeRawAssemblyEntityId(instId, fallbackPartWord);
      return !suffix || isRawInternalBodyId(suffix) ? instLabel : `${instLabel} · ${suffix}`;
    }
    return formatLocalizedBodyTreeName(doc, body, bodies, locale);
  });
  const label = (index: number, key: string) => {
    const name = names[index];
    if (name === undefined) {
      const cached = knownLabelsRef.current.get(key);
      const base = cached ?? humanizeRawAssemblyEntityId(key, fallbackPartWord);
      return `${base} (${removedSuffix})`;
    }
    if (names.indexOf(name) === names.lastIndexOf(name)) {
      knownLabelsRef.current.set(key, name);
      return name;
    }
    let rank = 0;
    for (let i = 0; i <= index; i++) {
      if (names[i] === name) rank += 1;
    }
    const disambiguated = `${name} #${rank}`;
    knownLabelsRef.current.set(key, disambiguated);
    return disambiguated;
  };
  const pair = ({ a, b, volume }: { a: string; b: string; volume?: number }) => {
    const ia = bodies.findIndex(body => body.key === a), ib = bodies.findIndex(body => body.key === b);
    const pairKey = JSON.stringify([a, b]);
    const isActive = activePairKey === pairKey;
    const volumeText = volume === undefined ? undefined : fmt(Math.round(volume * 10) / 10);
    return <button type="button" key={pairKey} className={'ol clash' + (isActive ? ' sel' : '')} disabled={ia < 0 || ib < 0}
      aria-label={`${label(ia, a)} ${volume === undefined ? 'and' : '∩'} ${label(ib, b)}`}
      aria-pressed={isActive}
      data-clash-active={isActive ? 'true' : undefined}
      onClick={() => {
        if (isActive) {
          setActivePairKey(null);
          setSelection({ faces: [], edges: [], bodies: [] });
        } else {
          setActivePairKey(pairKey);
          setSelection({ faces: [], edges: [], bodies: [ia, ib] });
        }
      }}>
      <Icon name="warning" small />{label(ia, a)}{volume === undefined ? ' and ' : ' ∩ '}{label(ib, b)}
      {volume !== undefined && <span className="muted"> · {volumeText === '0' ? quantityText(volume) : volumeText} mm³</span>}
    </button>;
  };
  return <>
    <div className={FIELD}><span>{ti('interference.order')}</span>
      <Select value={order} onValueChange={val => setState({ report: clashes, order: val as InterferenceOrder })}>
        <SelectTrigger size="sm" className={CONTROL} aria-label={ti('interference.orderAria')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="original">{ti('interference.orderOriginal')}</SelectItem>
          <SelectItem value="largest">{ti('interference.orderLargest')}</SelectItem>
          <SelectItem value="smallest">{ti('interference.orderSmallest')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
          <div aria-label={ti('interference.scopeAria')} className="empty">
            <div>{ti(clashes.scope === 'all' ? 'interference.scopeAll' : 'interference.scopeSelected', { bodies: clashes.checked.length, pairs: clashes.pairs })}</div>
            <ul>{clashes.checked.filter(key => bodies.some(body => body.key === key)).map(key => {
              const index = bodies.findIndex(body => body.key === key);
              return <li key={key}>{label(index, key)}{index >= 0 && lookOf(doc, bodies[index]).hidden ? ` · ${ti('interference.hiddenIncluded')}` : ''}</li>;
            })}</ul>
            <div>{ti('interference.snapshotNote')}</div>
            {clashes.scope === 'all' && <div>{ti('interference.selectHint')}</div>}
          </div>
          {!clashes.failures.length && !clashes.clashes.length && <div className="empty">{ti('interference.noOverlap')}</div>}
          {!!clashes.failures.length && <div className="empty">
            {ti(clashes.failures.length === clashes.pairs ? 'interference.failed' : 'interference.incomplete', { count: clashes.failures.length })}
          </div>}
          {orderedInterference(
            clashes.clashes.filter(c => bodies.some(b => b.key === c.a) && bodies.some(b => b.key === c.b)),
            order,
          ).map(pair)}
          {clashes.failures.map(failure => <div key={JSON.stringify([failure.a, failure.b])}>
            {pair(failure)}
            <div className="empty">{failure.error.detail || failure.error.hint || failure.error.title}</div>
          </div>)}
  </>;
}
