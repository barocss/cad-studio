// React state bridge for 3D error entity highlight, anchored diagnostic callout,
// 1-click zero-token safe-limit repair, and 1-click AI Chat repair handoff (#930).
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { localizedCommandTooltipLabel } from '../ui/commandI18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Selection, Values } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Active } from './commandState';
import type { FeatureFailure } from './failedFeature';
import type { ValueStore } from '../state/valueStore';
import { heldAnswer, heldPreviewOf, presentedPreview } from '../state/heldPreview';
import type { ChatOutboxMessage } from '../ui/ChatPanel';
import {
  buildDiagnosticAiHandoff,
  formatDiagnosticValue,
  resolveFeatureDiagnostic,
  selectionFromDiagnostic,
  type ResolvedDiagnosticEntity,
  type ResolvedFeatureDiagnostic,
  type SafeLimitRepair,
} from './featureDiagnostic';
import {
  resolveNearestSafeHoleDiameter,
  resolveNearestSafePlanarCutDepth,
} from '../viewport/holeDragTangentGuard';

export interface UseFeatureDiagnosticOptions {
  activeStore: ValueStore<Active | null>;
  doc: StudioDoc;
  bodies: readonly BodyResult[];
  disabled: boolean;
  onChangeHudValue(key: string, value: number | string, owner?: Active): void;
  onSelect(selection: Selection): void;
  onOpenChat(): void;
  onSendOutbox(message: ChatOutboxMessage): void;
  onNotice(message: string): void;
}

interface CapturedHudError {
  readonly error: FeatureFailure;
  readonly commandId: string;
  readonly values: Values;
  readonly selection: Selection;
  readonly owner: Active;
}

export interface AwaitingSelectionGuidance {
  readonly badge: string;
  readonly hint: string;
}

const GUIDE_FILLET: AwaitingSelectionGuidance = { badge: 'pick edges', hint: 'Select one or more edges or a face in the 3D viewport to fillet.' };
const GUIDE_FACE_FILLET: AwaitingSelectionGuidance = { badge: 'pick faces', hint: 'Shift-click two faces in the 3D viewport to create a face fillet.' };
const GUIDE_FULL_ROUND: AwaitingSelectionGuidance = { badge: 'pick face', hint: 'Select the flat top face of a rib or wall to round side-to-side.' };
const GUIDE_CHAMFER: AwaitingSelectionGuidance = { badge: 'pick edges', hint: 'Select one or more edges or a face in the 3D viewport to chamfer.' };
const GUIDE_SHELL: AwaitingSelectionGuidance = { badge: 'pick face', hint: 'Select one or more open faces on the solid to shell.' };
const GUIDE_DRAFT: AwaitingSelectionGuidance = { badge: 'pick faces', hint: 'Select one or more side faces to taper along the pull direction.' };
const GUIDE_HOLE: AwaitingSelectionGuidance = { badge: 'pick face', hint: 'Select a flat face (±X, ±Y, or ±Z) where the hole enters.' };
const GUIDE_LOFT: AwaitingSelectionGuidance = { badge: 'pick profiles', hint: 'Shift-click two or more finished sketches or flat faces to loft.' };
const GUIDE_SWEEP_PROFILE: AwaitingSelectionGuidance = { badge: 'pick profile', hint: 'Select a finished sketch profile and a 3D curve path to sweep.' };
const GUIDE_SWEEP_PATH: AwaitingSelectionGuidance = { badge: 'pick path', hint: 'Select a 3D curve (under Curves & Surfaces) as the sweep path.' };
const GUIDE_PIPE: AwaitingSelectionGuidance = { badge: 'pick profile', hint: 'Select a finished closed sketch to sweep into a bent pipe.' };
const GUIDE_REVOLVE: AwaitingSelectionGuidance = { badge: 'pick profile', hint: 'Select a flat face or finished closed sketch to revolve around an axis.' };
const GUIDE_SUBTRACT: AwaitingSelectionGuidance = { badge: 'pick bodies', hint: 'Select the target body first, then Shift-click the cutting body.' };
const GUIDE_COMBINE: AwaitingSelectionGuidance = { badge: 'pick bodies', hint: 'Shift-click two overlapping solid bodies to combine.' };
const GUIDE_MIRROR: AwaitingSelectionGuidance = { badge: 'pick body', hint: 'Select a solid body in the viewport or Browser tree to mirror.' };

export function awaitingSelectionGuidance(
  commandId: string,
  selection: Selection,
  directCount?: number,
  commandAvailable = false,
  values?: Readonly<Record<string, unknown>>,
): AwaitingSelectionGuidance | null {
  const edgeCount = selection.edges.length;
  const faceCount = selection.faces.length;
  const bodyCount = selection.bodies.length;
  const sketchCount = selection.sketches?.length ?? 0;

  if (commandId === 'fillet') {
    return edgeCount === 0 && faceCount === 0 ? GUIDE_FILLET : null;
  }
  if (commandId === 'face-fillet') {
    return faceCount < 2 ? GUIDE_FACE_FILLET : null;
  }
  if (commandId === 'full-round' || commandId === 'full-round-fillet') {
    return faceCount === 0 ? GUIDE_FULL_ROUND : null;
  }
  if (commandId === 'chamfer') {
    return edgeCount === 0 && faceCount === 0 ? GUIDE_CHAMFER : null;
  }
  if (commandId === 'shell') {
    return faceCount === 0 && bodyCount === 0 ? GUIDE_SHELL : null;
  }
  if (commandId === 'draft') {
    return faceCount === 0 ? GUIDE_DRAFT : null;
  }
  if (commandId === 'hole') {
    return faceCount === 0 ? GUIDE_HOLE : null;
  }
  if (commandId === 'loft' || commandId === 'surface-loft') {
    return sketchCount + faceCount < 2 && !commandAvailable
      ? { badge: GUIDE_LOFT.badge, hint: studioT(loadStudioLocale(), 'loft.guidance.multiSelectHint') }
      : null;
  }
  if (commandId === 'sweep-curve' || commandId === 'sweep') {
    if (commandAvailable) return null;
    if (sketchCount === 0) return GUIDE_SWEEP_PROFILE;
    if (directCount === 0) return GUIDE_SWEEP_PATH;
    return null;
  }
  if (commandId === 'pipe') {
    return sketchCount === 0 && !commandAvailable ? GUIDE_PIPE : null;
  }
  if (commandId === 'revolve') {
    return sketchCount === 0 && faceCount === 0 && !commandAvailable ? GUIDE_REVOLVE : null;
  }
  if (commandId === 'subtract' || commandId === 'difference') {
    return bodyCount < 2 && !commandAvailable ? GUIDE_SUBTRACT : null;
  }
  if (commandId === 'union' || commandId === 'intersect' || commandId === 'boolean') {
    return bodyCount < 2 && !commandAvailable ? GUIDE_COMBINE : null;
  }
  if (commandId === 'mirror') {
    return bodyCount === 0 && faceCount === 0 && !commandAvailable ? GUIDE_MIRROR : null;
  }
  if (commandId === 'frame') {
    const skel = values?.skeleton;
    if (skel === 'edges' && edgeCount === 0 && sketchCount === 0) {
      return { badge: 'pick path', hint: studioT(loadStudioLocale(), 'hud.guidance.frameHint') };
    }
    if (skel === 'sketch' && !String(values?.sketchRef ?? '').trim()) {
      return { badge: 'pick path', hint: studioT(loadStudioLocale(), 'hud.guidance.frameHint') };
    }
  }
  return null;
}

/**
 * Decide whether the command HUD should display the neutral selection guidance prompt
 * instead of a red FeatureFailureNotice (e.g., opening Fillet/Chamfer with 0 selected edges
 * must show a neutral "Select edges" hint rather than a red "Invalid input" error, unless
 * the user has entered an invalid numeric value such as radius <= 0) (#1177).
 */
export function shouldShowSelectionGuidanceOverError(params: {
  readonly selectionGuidance: AwaitingSelectionGuidance | null;
  readonly commandId: string;
  readonly values: Readonly<Record<string, unknown>>;
  readonly hasInlineRadiusError?: boolean;
  readonly hasVisibleExprError?: boolean;
  readonly domainBlocked?: boolean;
}): boolean {
  const { selectionGuidance, commandId, values, hasInlineRadiusError, hasVisibleExprError, domainBlocked } = params;
  if (!selectionGuidance) return false;
  if (hasInlineRadiusError || hasVisibleExprError || domainBlocked) return false;
  if (commandId === 'fillet' || commandId === 'chamfer') {
    const rawR = values.radius;
    if (rawR !== undefined && rawR !== '' && Number(rawR) <= 0) {
      return false;
    }
  }
  if (commandId === 'revolve') {
    const rawDeg = Number(values.deg);
    const rawDeg2 = values.direction === 'two-sided' ? Number(values.deg2) : NaN;
    if (
      (values.deg !== undefined && values.deg !== '' && (!Number.isFinite(rawDeg) || rawDeg <= 0 || rawDeg > 360))
      || (values.direction === 'two-sided' && values.deg2 !== undefined && values.deg2 !== '' && (!Number.isFinite(rawDeg2) || rawDeg2 <= 0 || rawDeg2 > 360))
    ) {
      return false;
    }
  }
  return true;
}

export function awaitingSelectionHint(
  commandId: string,
  selection: Selection,
  directCount?: number,
  commandAvailable = false,
): string | null {
  return awaitingSelectionGuidance(commandId, selection, directCount, commandAvailable)?.hint ?? null;
}

export function useFeatureDiagnostic({
  activeStore,
  doc,
  bodies,
  disabled,
  onChangeHudValue,
  onSelect,
  onOpenChat,
  onSendOutbox,
  onNotice,
}: UseFeatureDiagnosticOptions) {
  const [hudError, setHudError] = useState<CapturedHudError | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  useEffect(() => {
    // (The presented preview, shared with the HUD: a handle drag's per-move busy keeps the refusal shown, not
    // mounting and unmounting the callout on every move.)
    const held = heldPreviewOf(activeStore);
    const sync = () => {
      const a = activeStore.get(), hold = held.get();
      const answer = a && presentedPreview(a, hold) === 'error' ? heldAnswer(a, hold) ?? a : null;
      const next: CapturedHudError | null = answer?.error
        ? { error: answer.error, commandId: answer.cmd.id, values: answer.values, selection: answer.ctx.selection, owner: answer }
        : null;
      setHudError(prev => {
        if (!prev && !next) return prev;
        if (prev && next && prev.error === next.error && prev.owner.cmd === next.owner.cmd && prev.owner.ctx === next.owner.ctx && prev.values === next.values) {
          return prev;
        }
        return next;
      });
    };
    sync();
    const offActive = activeStore.subscribe(sync), offHeld = held.subscribe(sync);
    return () => { offActive(); offHeld(); };
  }, [activeStore]);

  const errorKey = hudError
    ? `${hudError.commandId}:${hudError.error.code ?? ''}:${hudError.error.detail}:${hudError.error.title}`
    : null;

  useEffect(() => {
    if (!errorKey) setDismissedKey(null);
  }, [errorKey]);

  const inlineDiagnostic = useMemo<ResolvedFeatureDiagnostic | null>(() => {
    if (!hudError) return null;
    if (awaitingSelectionHint(hudError.commandId, hudError.selection, hudError.owner.ctx.direct?.length)) return null;
    const resolved = resolveFeatureDiagnostic({
      error: hudError.error,
      bodies,
      doc,
      selection: hudError.selection,
      commandId: hudError.commandId,
      values: hudError.values,
      origin: 'hud',
    });
    const msg = `${hudError.error.title} ${hudError.error.detail}`;
    const canOfferAutoConsume =
      (hudError.commandId === 'fillet' || hudError.commandId === 'chamfer') &&
      (hudError.values.overflow === 'none' || hudError.values.overflow === undefined) &&
      /RADIUS_EXCEEDS_FACE|exceeds the safe face limit|too large for walls/i.test(msg);
    const withOverflow: ResolvedFeatureDiagnostic = canOfferAutoConsume
      ? { ...resolved, overflowRepair: { fieldKey: 'overflow', value: 'auto' } }
      : resolved;
    const clampedVal = hudError.owner.clampedPreview?.value;
    const clampedKey = hudError.owner.clampedPreview?.key;
    const clampedNum = clampedVal !== undefined && clampedVal !== '' ? Number(clampedVal) : NaN;
    const alignedWithClamped: ResolvedFeatureDiagnostic =
      withOverflow.safeRepair && clampedKey && clampedKey === withOverflow.safeRepair.fieldKey
      && Number.isFinite(clampedNum) && clampedNum > 0
      && Math.abs(clampedNum - withOverflow.safeRepair.value) > 1e-6
        ? {
            ...withOverflow,
            safeRepair: {
              ...withOverflow.safeRepair,
              value: clampedNum,
              limit: clampedNum,
              label: studioT(loadStudioLocale(), 'diagnostic.applySafeValueUnit', {
                value: formatDiagnosticValue(clampedNum, withOverflow.safeRepair.unit),
              }),
            },
          }
        : withOverflow;
    if (!alignedWithClamped.safeRepair) {
      if (
        hudError.commandId === 'extrude' &&
        hudError.values.op === 'cut' &&
        /zero-thickness tangent wall|touches itself/i.test(msg)
      ) {
        const curH = Number(hudError.values.h);
        const safeDepth = resolveNearestSafePlanarCutDepth(hudError.owner.ctx, curH);
        if (safeDepth !== null && Math.abs(safeDepth - curH) > 1e-4) {
          return {
            ...alignedWithClamped,
            safeRepair: {
              fieldKey: 'h',
              label: studioT(loadStudioLocale(), 'diagnostic.applySafeValueUnit', {
                value: formatDiagnosticValue(safeDepth, 'mm'),
              }),
              value: safeDepth,
              unit: 'mm',
              measured: curH,
              limit: safeDepth,
              source: 'geometry-bound',
            },
          };
        }
      }
      if (
        (hudError.commandId === 'hole' || hudError.commandId.startsWith('edit')) &&
        /HOLE_SIZE|splits the solid into|removes the entire solid|exceeds|zero-thickness tangent wall|touches itself/i.test(msg)
      ) {
        const safeHole = resolveNearestSafeHoleDiameter(hudError.owner.cmd, hudError.owner.ctx, hudError.values);
        if (safeHole) {
          const curD = Number(hudError.values[safeHole.fieldKey]);
          const isOversizeRefusal = /removes the entire solid|exceeds|splits the solid into\s+(?:[3-9]|\d{2,})\b/i.test(msg);
          if (!isOversizeRefusal || !Number.isFinite(curD) || safeHole.value < curD) {
            return {
              ...alignedWithClamped,
              diagnostic: {
                ...alignedWithClamped.diagnostic,
                ...(Number.isFinite(curD) ? { measured: curD } : {}),
                limit: safeHole.value,
              },
              safeRepair: {
                fieldKey: safeHole.fieldKey,
                label: studioT(loadStudioLocale(), 'diagnostic.applySafeValueUnit', {
                  value: formatDiagnosticValue(safeHole.value, 'mm'),
                }),
                value: safeHole.value,
                unit: 'mm',
                ...(Number.isFinite(curD) ? { measured: curD } : {}),
                limit: safeHole.value,
                source: 'geometry-bound',
              },
            };
          }
        }
      }
    }
    return alignedWithClamped;
  }, [hudError, bodies, doc]);

  const viewportDiagnostic = useMemo<ResolvedFeatureDiagnostic | null>(() => {
    if (disabled || !inlineDiagnostic) return null;
    if (errorKey && dismissedKey === errorKey) return null;
    // When a clamped chamfer/fillet preview body is displayed, original unchamfered edge segments
    // protrude past the chamfered preview corners (#1904); suppress the stale edge overlay.
    if (hudError?.owner.clampedPreview) return null;
    return inlineDiagnostic;
  }, [disabled, inlineDiagnostic, errorKey, dismissedKey, hudError]);

  const dismiss = useCallback(() => {
    if (errorKey) setDismissedKey(errorKey);
  }, [errorKey]);

  const applySafeRepair = useCallback((repair: SafeLimitRepair) => {
    const owner = activeStore.get();
    const answered = hudError?.owner;
    if (!owner || !answered || owner.preview !== 'error' || owner.error !== answered.error
      || owner.cmd !== answered.cmd || owner.ctx !== answered.ctx || owner.values !== answered.values) return;
    onChangeHudValue(repair.fieldKey, repair.value, owner);
    const locale = loadStudioLocale();
    const tr = ((k: Parameters<typeof studioT>[1], v?: Record<string, string | number>) => studioT(locale, k, v)) as Parameters<typeof localizedCommandTooltipLabel>[1];
    const valueStr = `${repair.value}${repair.unit === 'deg' ? '°' : ` ${repair.unit}`}`;
    onNotice(studioT(locale, 'hud.safeValueApplied', { value: valueStr, cmd: localizedCommandTooltipLabel(owner.cmd, tr) }));
  }, [activeStore, hudError, onChangeHudValue, onNotice]);

  const applyOverflowRepair = useCallback((repair: { readonly fieldKey: string; readonly value: string }) => {
    const owner = activeStore.get();
    const answered = hudError?.owner;
    if (!owner || !answered || owner.preview !== 'error' || owner.error !== answered.error
      || owner.cmd !== answered.cmd || owner.ctx !== answered.ctx || owner.values !== answered.values) return;
    onChangeHudValue(repair.fieldKey, repair.value, owner);
    const locale = loadStudioLocale();
    const tr = ((k: Parameters<typeof studioT>[1], v?: Record<string, string | number>) => studioT(locale, k, v)) as Parameters<typeof localizedCommandTooltipLabel>[1];
    onNotice(studioT(locale, 'hud.diagnostic.autoConsumeApplied', { cmd: localizedCommandTooltipLabel(owner.cmd, tr) }));
  }, [activeStore, hudError, onChangeHudValue, onNotice]);

  const focusEntity = useCallback((entity: ResolvedDiagnosticEntity) => {
    if (entity.faceRef) {
      onSelect({ faces: [entity.faceRef], edges: [], bodies: [] });
    } else if (entity.edgeRef) {
      onSelect({ faces: [], edges: [entity.edgeRef], bodies: [] });
    } else if (entity.bodyIndex !== undefined) {
      onSelect({ faces: [], edges: [], bodies: [entity.bodyIndex] });
    }
  }, [onSelect]);

  const askAi = useCallback((resolved: ResolvedFeatureDiagnostic) => {
    const sel = selectionFromDiagnostic(resolved);
    if (sel) onSelect(sel);
    onOpenChat();
    onSendOutbox(buildDiagnosticAiHandoff(resolved));
  }, [onSelect, onOpenChat, onSendOutbox]);

  const viewportActions = useMemo(() => ({
    onApplySafeRepair: applySafeRepair,
    onAskAi: askAi,
    onFocusEntity: focusEntity,
    onDismiss: dismiss,
  }), [applySafeRepair, askAi, focusEntity, dismiss]);

  return {
    inlineDiagnostic,
    viewportDiagnostic,
    viewportActions,
    applySafeRepair,
    applyOverflowRepair,
    askAi,
    focusEntity,
    dismiss,
  };
}
