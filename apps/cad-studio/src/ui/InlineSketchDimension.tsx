import { isUndoRedoKeyEvent } from '../app/commands/inputArbitrator';
import { inlineDimensionLayout } from './inlineDimensionLayout';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { expressionParameterNames } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { keepsDimensionDraft } from '../sketch/constraintInspection';
import {
  registerActiveExpressionEditor,
  restoreInputCaret,
  spliceTokenAtSelection,
  type StagedDimensionPromotion,
} from '../app/expressionReferenceBridge';
import {
  allocateNextDimensionSymbol,
  evaluateInlineFieldInput,
  wouldReferenceCreateCycle,
} from '../app/inlineDimensionHelper';
import type { ScreenBox } from './sketchConstraintMarkLayout';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

type ArcMode = 'radius' | 'diameter';
export type DimensionAxis = 'a' | 'h' | 'v';

export interface InlineSketchDimensionConfirmMeta {
  assignment?: { name: string; value: number; expr: string | null; isUpdate: boolean };
  expr?: string | null;
  usedPromotions?: readonly StagedDimensionPromotion[];
  driven?: boolean;
}

interface Props {
  at: readonly [number, number];
  area: ScreenBox;
  value: number;
  label: string;
  driving: boolean;
  arc: boolean;
  sourceId?: string;
  doc?: Pick<StudioDoc, 'parameters' | 'parameterExpressions' | 'drivenDimensions' | 'nodes'>;
  extraParameters?: Readonly<Record<string, number>>;
  extraExpressions?: Readonly<Record<string, string>>;
  initialExpr?: string | null;
  boundParameter?: string | null;
  onConfirm(value: number, meta?: InlineSketchDimensionConfirmMeta): void;
  onClose(): void;
  onAxis?(axis: DimensionAxis): void;
  onTabNext?(direction: 1 | -1): void;
}

const PURE_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Format initial numeric value for inline 2D sketch dimension inputs to at most 2 decimals (#1177). */
export function formatInlineSketchDimInitialValue(value: number, initialExpr?: string | null): string {
  if (initialExpr && initialExpr.trim().length > 0) return initialExpr;
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Localize standard kernel `dimensionLabel(...)` strings (`Distance point 1 to point 3`, `Distance point 1, point 4`, `Angle edge 3 – edge 4`, etc.) (#1177). */
export function localizeSketchDimensionLabel(rawLabel: string, locale: StudioLocale): string {
  const trimmed = rawLabel.trim();
  const distPts = /^Distance point (\d+)(?:\s+to\s+|,\s*|\s*[–-]\s*)point (\d+)$/i.exec(trimmed);
  if (distPts) return studioT(locale, 'sketch.dim.label.distancePoints', { a: distPts[1], b: distPts[2] });
  const hPts = /^Horizontal distance point (\d+)(?:\s+to\s+|,\s*|\s*[–-]\s*)point (\d+)$/i.exec(trimmed);
  if (hPts) return studioT(locale, 'sketch.dim.label.horizontalPoints', { a: hPts[1], b: hPts[2] });
  const vPts = /^Vertical distance point (\d+)(?:\s+to\s+|,\s*|\s*[–-]\s*)point (\d+)$/i.exec(trimmed);
  if (vPts) return studioT(locale, 'sketch.dim.label.verticalPoints', { a: vPts[1], b: vPts[2] });
  const angEdges = /^Angle edge (\d+)(?:\s+to\s+|,\s*|\s*[–-]\s*)edge (\d+)$/i.exec(trimmed);
  if (angEdges) return studioT(locale, 'sketch.dim.label.angleEdges', { a: angEdges[1], b: angEdges[2] });
  const lenEdge = /^Length of edge (\d+)$/i.exec(trimmed);
  if (lenEdge) return studioT(locale, 'sketch.dim.label.lengthEdge', { edge: lenEdge[1] });
  const radArc = /^Radius of arc (\d+)$/i.exec(trimmed);
  if (radArc) return studioT(locale, 'sketch.dim.label.radiusArc', { edge: radArc[1] });
  const diaArc = /^Diameter of arc (\d+)$/i.exec(trimmed);
  if (diaArc) return studioT(locale, 'sketch.dim.label.diameterArc', { edge: diaArc[1] });
  const diaCircle = /^Diameter of circle (\d+)$/i.exec(trimmed);
  if (diaCircle) return studioT(locale, 'sketch.dim.label.diameterCircle', { circle: diaCircle[1] });
  return rawLabel;
}

export function InlineSketchDimension({
  at,
  area,
  value,
  label,
  driving,
  arc,
  sourceId,
  doc,
  extraParameters,
  extraExpressions,
  initialExpr,
  boundParameter,
  onConfirm,
  onClose,
  onAxis,
  onTabNext,
}: Props) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const initialText = formatInlineSketchDimInitialValue(value, initialExpr);
  const initialTextRef = useRef(initialText);
  const tabbingRef = useRef(false);
  const [entry, setEntry] = useState<{ mode: ArcMode; text: string }>({ mode: 'radius', text: initialText });
  const [submittedError, setSubmittedError] = useState<string | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const stagedPromotionsRef = useRef<Map<string, StagedDimensionPromotion>>(new Map());
  const textRef = useRef(entry.text);
  textRef.current = entry.text;

  const localizedLabel = localizeSketchDimensionLabel(label, locale);
  const inputLabel = entry.mode === 'diameter' ? localizedLabel.replace(/^Radius/, 'Diameter').replace(/반지름/, '지름') : localizedLabel;
  const { inputWidth, width, height, left, top } = inlineDimensionLayout(entry.text, arc, at, area);
  const allowZero = /^(Distance|Horizontal|Vertical|Center distance|거리|ΔX 거리|ΔY 거리)/i.test(label);
  const effectiveDoc = doc ?? {
    parameters: {},
    parameterExpressions: undefined,
    drivenDimensions: undefined,
    nodes: [],
  };

  const evalText = useCallback((rawText: string) => evaluateInlineFieldInput({
    raw: rawText,
    doc: effectiveDoc,
    unitKind: 'linear',
    // A sketch dimension binding (`=W`, `W/2`) reads global parameters without redefining `boundParameter`.
    // Explicit assignments (`W = ...`) still validate self/indirect cycles against their LHS identifier (#1707).
    targetParameterName: null,
    extraParameters,
    extraExpressions,
    stagedPromotions: stagedPromotionsRef.current,
    allowZero,
    allowNegative: false,
  }), [effectiveDoc, extraParameters, extraExpressions, allowZero]);

  const liveEval = evalText(entry.text);
  const displayError = refError ?? submittedError;
  const previewHint = !displayError ? liveEval.previewText : null;

  useEffect(() => registerActiveExpressionEditor({
    editorId: sourceId ?? 'inline-sketch-dim',
    editingSourceId: sourceId ?? null,
    targetParameterName: null,
    targetUnitKind: 'linear',
    getInput: () => inputRef.current,
    isCycleDependency: (candidateSymbol, sourceDeps) =>
      wouldReferenceCreateCycle(effectiveDoc, null, candidateSymbol, sourceDeps, extraExpressions),
    resolveOrAllocateSymbol: source => {
      const existing = stagedPromotionsRef.current.get(source.sourceId);
      if (existing) return existing.symbol;
      const taken = new Set<string>(Object.keys(extraParameters ?? {}));
      for (const p of stagedPromotionsRef.current.values()) taken.add(p.symbol);
      return allocateNextDimensionSymbol(effectiveDoc, taken);
    },
    insertReference: (token, promotion) => {
      setRefError(null);
      setSubmittedError(null);
      if (promotion) {
        stagedPromotionsRef.current.set(promotion.sourceId, promotion);
      }
      const input = inputRef.current;
      const { nextText, nextCaret } = spliceTokenAtSelection(
        textRef.current,
        input?.selectionStart ?? null,
        input?.selectionEnd ?? null,
        token,
      );
      setEntry(current => ({ ...current, text: nextText }));
      restoreInputCaret(input, nextCaret);
    },
    reportError: msg => {
      setRefError(msg);
      setSubmittedError(msg);
    },
  }), [sourceId, boundParameter, effectiveDoc, extraParameters, extraExpressions]);

  function changeMode(mode: ArcMode) {
    setRefError(null);
    setSubmittedError(null);
    setEntry(current => {
      if (mode === current.mode) return current;
      const trimmed = current.text.trim();
      if (trimmed === '') return { mode, text: '' };
      if (PURE_NUMBER_RE.test(trimmed)) {
        const number = Number(trimmed);
        const converted = mode === 'diameter' ? number * 2 : number / 2;
        return { mode, text: Number.isFinite(converted) ? String(converted) : '' };
      }
      if (!trimmed.includes('=')) {
        const convertedExpr = mode === 'diameter' ? `(${trimmed}) * 2` : `(${trimmed}) * 0.5`;
        return { mode, text: convertedExpr };
      }
      return { mode, text: current.text };
    });
  }

  function commitCurrentInput(): boolean {
    const trimmed = entry.text.trim();
    const evaluation = evalText(entry.text);
    if (evaluation.error || evaluation.parsed.kind === 'empty' || evaluation.parsed.kind === 'error') {
      setSubmittedError(evaluation.error ?? 'Enter a numeric value or expression.');
      return false;
    }
    const { parsed, usedPromotions } = evaluation;
    if (parsed.kind === 'assign') {
      const numeric = entry.mode === 'diameter' ? parsed.value / 2 : parsed.value;
      const boundExpr = arc && entry.mode === 'diameter' ? `(${parsed.name}) * 0.5` : parsed.name;
      const extra = usedPromotions.filter(p => expressionParameterNames(boundExpr).includes(p.symbol) || (parsed.expr !== null && expressionParameterNames(parsed.expr).includes(p.symbol)));
      onConfirm(numeric, {
        assignment: { name: parsed.name, value: parsed.value, expr: parsed.expr, isUpdate: parsed.isUpdate },
        expr: boundExpr,
        usedPromotions: extra.length ? extra : usedPromotions,
      });
      return true;
    }
    if (parsed.kind === 'expr') {
      const numeric = entry.mode === 'diameter' ? parsed.value / 2 : parsed.value;
      const boundExpr = arc && entry.mode === 'diameter' ? `(${parsed.expr}) * 0.5` : parsed.expr;
      onConfirm(numeric, { expr: boundExpr, usedPromotions });
      return true;
    }
    // Preserve exact IEEE-754 numeric literals (e.g. high-precision decimals in tests).
    const rawNum = PURE_NUMBER_RE.test(trimmed) ? Number(trimmed) : parsed.value;
    const numeric = entry.mode === 'diameter' ? rawNum / 2 : rawNum;
    onConfirm(numeric, initialExpr ? { expr: null } : undefined);
    return true;
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isUndoRedoKeyEvent(event.nativeEvent)) {
      return;
    }
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (event.key === 'Tab' && onTabNext) {
      event.preventDefault();
      if (!commitCurrentInput()) return;
      tabbingRef.current = true;
      onTabNext(event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!commitCurrentInput()) return;
      input.blur();
    } else if (
      onAxis
      && /^[ahv]$/i.test(event.key)
      && !event.metaKey
      && !event.ctrlKey
      && !event.altKey
      && entry.text === initialTextRef.current
      && input.selectionStart === 0
      && input.selectionEnd === input.value.length
    ) {
      event.preventDefault();
      onAxis(event.key.toLowerCase() as DimensionAxis);
    }
  }

  return (
    <div
      className="dim-editor"
      data-sketch-dimension-focus
      style={{ left, top, width, height }}
      onKeyDown={onKeyDown}
      onBlur={event => {
        if (tabbingRef.current) {
          tabbingRef.current = false;
          return;
        }
        if (!keepsDimensionDraft(event.relatedTarget)) onClose();
      }}
    >
      <input
        ref={inputRef}
        className="dim-edit"
        data-sketch-action
        type="text"
        inputMode="decimal"
        step="any"
        autoFocus
        value={entry.text}
        style={{ width: inputWidth, flexBasis: inputWidth }}
        aria-label={inputLabel}
        title={
          (arc ? t('sketch.dim.titleArc')
            : (driving ? t('sketch.dim.titleDriving') : t('sketch.dim.titleDriven')))
          + (onTabNext ? t('sketch.dim.titleTabNext') : '')
          + (onAxis ? t('sketch.dim.titleAxisKeys') : '')
        }
        onFocus={event => {
          event.currentTarget.select();
          event.currentTarget.scrollLeft = 0;
        }}
        onChange={event => {
          const text = event.currentTarget.value;
          setRefError(null);
          setSubmittedError(null);
          setEntry(current => ({ ...current, text }));
        }}
      />
      {arc && (
        <span className="dim-mode" role="group" aria-label={t('sketch.dim.arcSizeModeAria')}>
          <button
            type="button"
            className={entry.mode === 'radius' ? 'active' : undefined}
            aria-pressed={entry.mode === 'radius'}
            aria-label={t('sketch.dim.radiusModeAria')}
            title={t('sketch.dim.editRadiusTip')}
            onMouseDown={e => e.preventDefault()}
            onClick={() => changeMode('radius')}
          >
            R
          </button>
          <button
            type="button"
            className={entry.mode === 'diameter' ? 'active' : undefined}
            aria-pressed={entry.mode === 'diameter'}
            aria-label={t('sketch.dim.diameterModeAria')}
            title={t('sketch.dim.editDiameterTip')}
            onMouseDown={e => e.preventDefault()}
            onClick={() => changeMode('diameter')}
          >
            Ø
          </button>
        </span>
      )}
      {(displayError || previewHint) && (
        <div
          className={displayError ? 'dim-inline-feedback error' : 'dim-inline-feedback'}
          role={displayError ? 'alert' : 'status'}
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            whiteSpace: 'nowrap',
            padding: '2px 7px',
            borderRadius: 4,
            fontSize: 11,
            fontWeight: 500,
            pointerEvents: 'none',
            zIndex: 30,
            background: displayError ? '#3b1518' : '#141a24',
            color: displayError ? '#fca5a5' : '#93c5fd',
            border: `1px solid ${displayError ? 'rgba(248,113,113,0.55)' : 'rgba(96,165,250,0.4)'}`,
            boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
          }}
        >
          {displayError ?? previewHint}
        </div>
      )}
    </div>
  );
}
