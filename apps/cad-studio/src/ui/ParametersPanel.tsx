import type { PromotedMeasuredVariable } from '../app/measuredVariablePromotion';
// The part's named parameters (H1 = 20 …), derived expressions, reverse "Used by" lookup,
// expression-aware filter, optional batch Apply mode, and saved configurations.
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { isPositiveLengthParameterName, newParameterInput, type NewParameterInput } from './newParameterInput';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { getActiveExpressionEditorId, subscribeActiveExpressionEditor } from '../app/expressionReferenceBridge';
import { evaluateDrivenDimensionsFromBodies, type DrivenBodyInput, type DrivenDimensionEntry } from '@barocss/cad-model/engine';
import { addParameters, applyParameterBatch, buildParameterUsedByIndex, expressionParameterNames, filterParametersByQuery, removeDrivenDimension, removeParameter, renameDrivenDimension, renameParameter as renamedDoc, setParameterExpression, withParameters, type ParameterFilterMatch, type ParameterReader, type ParameterUsage, type ParameterUsageReport } from '@barocss/cad-model/engine';
import { resolveSketchDims, type SketchState } from '@barocss/cad-model/sketch';
import { getSketchShapes } from '../sketch/sketch2dTransform';
import { formatParameterDelta } from '../app/editChangeDiffHelpers';
import { sliderBoundsForParameter, type ParameterSliderBounds } from '../app/quickstartTemplates';
import { Icon } from './atoms';
import { InfoTip } from './InfoTip';
import { cadContractAttrs } from './cadContract';

import { ToolIconButton } from '@/components/ui/tool-button';
import { inferParameterDimension, normalizeEquationForKernel, typecheckDimensionalEquation, type PhysicalDimension } from '../app/unitDimensionalEquations';
import { without, cleanErrorMessage, normalizeFormulaInput, exprSyncFields, readerKindTagKey, shouldConfirmParameterDelete, formatParameterDeleteConfirmCopy, type HighlightedParameterReaders, type ParameterChangePatch } from './parametersPanelHelpers';
import { translateNoticeText } from '../i18n/fieldsRibbonI18n';
import { ParametersDrivenAndConfigsSection } from './ParametersDrivenAndConfigsSection';
import { ParametersEntryList } from './ParametersEntryList';
import { ParametersFilterAndBatchBar } from './ParametersFilterAndBatchBar';
export {
  shouldConfirmParameterDelete,
  formatParameterDeleteConfirmCopy,
  type HighlightedParameterReaders,
  type ParameterChangePatch,
};
export { parameterUses, referencesRenamed as renameParameter } from '@barocss/cad-model/engine';

export function ParametersPanel({
  doc,
  onChange,
  onError,
  onClose,
  bodies,
  busy = false,
  resetScopeKey = 0,
  showEditDiff,
  onToggleEditDiff,
  onSliderDragStart,
  onSliderDragEnd,
  drivenValues,
  selectedParameter,
  onSelectParameter,
  highlightedUsage,
  highlightedReaders,
  onSelectUsage,
  onSelectAllUsages,
  onDrivenChange,
  drivenStale,
  promotedVariables,
  activeSketch,
}: {
  doc: StudioDoc;
  onChange(next: ParameterChangePatch): void;
  onError(message: string): void;
  onClose(): void;
  activeSketch?: SketchState | null;
  bodies?: readonly DrivenBodyInput[];
  busy?: boolean;
  resetScopeKey?: number | string;
  showEditDiff?: boolean;
  onToggleEditDiff?(enabled: boolean): void;
  onSliderDragStart?(): void;
  onSliderDragEnd?(): void;
  drivenValues?: Readonly<Record<string, number>>;
  selectedParameter?: string | null;
  onSelectParameter?(name: string | null): void;
  highlightedUsage?: { parameter: string; nodeIndex: number } | null;
  highlightedReaders?: HighlightedParameterReaders | null;
  onSelectUsage?(usage: ParameterUsage | ParameterReader, parameterName: string): void;
  onSelectAllUsages?(report: ParameterUsageReport): void;
  onDrivenChange?(next: Pick<StudioDoc, 'drivenDimensions' | 'nodes'>): void;
  /** True when the model changed and driven measurements have not finished re-evaluating (#767). */
  drivenStale?: boolean;
  /** Promoted measured variables (e.g. clearance gaps) keyed by parameter name (#767). */
  promotedVariables?: Readonly<Record<string, PromotedMeasuredVariable>>;
}) {
  const params = doc.parameters;
  const exprs = doc.parameterExpressions ?? {};
  const configs = doc.configurations ?? {};
  const activeExprEditorId = useSyncExternalStore(
    subscribeActiveExpressionEditor,
    getActiveExpressionEditorId,
    () => null,
  );

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [exprDraft, setExprDraft] = useState<Record<string, string | null>>({});
  const [editingExpr, setEditingExpr] = useState<Record<string, boolean>>({});
  const [batchMode, setBatchMode] = useState(false);
  const [showSliders, setShowSliders] = useState(true);
  const t = useStudioT();
  const locale = useStudioLocale();
  const [pendingDeleteParam, setPendingDeleteParam] = useState<string | null>(null);
  const [sliderDrafts, setSliderDrafts] = useState<Record<string, number>>({});
  const [lockedBounds, setLockedBounds] = useState<Record<string, ParameterSliderBounds>>({});
  const [initialSnapshot, setInitialSnapshot] = useState<Record<string, number>>(() => ({ ...params }));
  const lastScopeKeyRef = useRef<number | string>(resetScopeKey);
  const draggingNameRef = useRef<string | null>(null);
  const sliderGestureActiveRef = useRef(false);
  const onSliderDragStartRef = useRef(onSliderDragStart);
  onSliderDragStartRef.current = onSliderDragStart;
  const onSliderDragEndRef = useRef(onSliderDragEnd);
  onSliderDragEndRef.current = onSliderDragEnd;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const pendingSliderCommitRef = useRef<{ name: string; value: number } | null>(null);

  const handleSliderDragStart = () => {
    if (sliderGestureActiveRef.current) return;
    sliderGestureActiveRef.current = true;
    onSliderDragStartRef.current?.();
  };

  const handleSliderDragEnd = () => {
    if (!sliderGestureActiveRef.current) return;
    sliderGestureActiveRef.current = false;
    onSliderDragEndRef.current?.();
  };

  // Window pointerup safety net so a drag released outside the slider always ends the 3D Diff baseline gesture.
  useEffect(() => {
    const onGlobalPointerUp = () => {
      if (!sliderGestureActiveRef.current) return;
      draggingNameRef.current = null;
      if (!pendingSliderCommitRef.current) {
        sliderGestureActiveRef.current = false;
        onSliderDragEndRef.current?.();
      }
    };
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
      if (sliderGestureActiveRef.current) {
        sliderGestureActiveRef.current = false;
        onSliderDragEndRef.current?.();
      }
    };
  }, []);
  const [filterQuery, setFilterQuery] = useState('');

  const [adding, setAdding] = useState({ name: '', value: '10' });
  const [configName, setConfigName] = useState('');
  const [addError, setAddError] = useState<Extract<NewParameterInput, { ok: false }> | null>(null);
  const [formulaErrors, setFormulaErrors] = useState<Record<string, string>>({});
  const [batchError, setBatchError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const [localHighlight, setLocalHighlight] = useState<{ parameter: string; nodeIndex: number } | null>(null);
  const [localReaders, setLocalReaders] = useState<HighlightedParameterReaders | null>(null);

  const addErrorId = useId();
  const nameInput = useRef<HTMLInputElement>(null);
  const valueInput = useRef<HTMLInputElement>(null);
  const exprInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const focusExprNext = useRef<string | null>(null);

  useEffect(() => {
    const target = focusExprNext.current;
    if (!target) return;
    const el = exprInputs.current[target];
    if (el) {
      el.focus();
      const end = el.value.length;
      el.setSelectionRange?.(end, end);
      focusExprNext.current = null;
    }
  });

  const set = (patch: Partial<ParameterChangePatch>) =>
    onChange({ parameters: params, nodes: doc.nodes, configurations: doc.configurations, ...patch });

  const evaluatedDriven = drivenValues
    ? { ...evaluateDrivenDimensionsFromBodies(doc, bodies ?? [], resolveSketchDims), values: drivenValues }
    : evaluateDrivenDimensionsFromBodies(doc, bodies ?? [], resolveSketchDims);
  const drivenEntries: readonly DrivenDimensionEntry[] = evaluatedDriven.entries;

  const usedBy = useMemo(() => {
    const base = buildParameterUsedByIndex(doc);
    if (!activeSketch) return base;
    const shapes = getSketchShapes(activeSketch);
    if (shapes.length === 0 && !activeSketch.offsets?.length) return base;
    const liveFieldsByParam = new Map<string, string[]>();
    const recordExpr = (rawExpr: string | undefined, fieldLabel: string) => {
      if (!rawExpr) return;
      const cleaned = rawExpr.trim().startsWith('=') ? rawExpr.trim().slice(1) : rawExpr.trim();
      if (!cleaned) return;
      for (const pName of expressionParameterNames(cleaned)) {
        if (!(pName in doc.parameters)) continue;
        const list = liveFieldsByParam.get(pName) ?? [];
        if (!list.includes(fieldLabel)) list.push(fieldLabel);
        liveFieldsByParam.set(pName, list);
      }
    };
    shapes.forEach((sh, idx) => {
      const exprMap = (sh as { expressions?: Record<string, string>; dimHints?: Record<string, string> });
      for (const [k, v] of Object.entries(exprMap.expressions ?? {})) recordExpr(v, `shape ${idx + 1} ${k}`);
      for (const [k, v] of Object.entries(exprMap.dimHints ?? {})) recordExpr(v, `shape ${idx + 1} ${k}`);
      if (sh.kind === 'equation-curve') {
        if (sh.mode === 'explicit') recordExpr(sh.yExpr, `equation ${idx + 1} y(x)`);
        else {
          recordExpr(sh.xExpr, `equation ${idx + 1} x(t)`);
          recordExpr(sh.yExpr, `equation ${idx + 1} y(t)`);
        }
      }
    });
    if (liveFieldsByParam.size === 0) return base;
    const next: Record<string, ParameterUsageReport> = { ...base };
    const editIdx = activeSketch.editNode;
    for (const [pName, fields] of liveFieldsByParam.entries()) {
      const existing = next[pName];
      if (!existing) continue;
      if (editIdx !== undefined && existing.affectedSketchIndices.includes(editIdx)) continue;
      const liveReader: ParameterReader = {
        id: 'sketch:active-draft',
        kind: 'sketch',
        direct: true,
        via: [],
        name: editIdx !== undefined ? `Sketch ${editIdx + 1}` : 'Active Sketch',
        label: editIdx !== undefined ? `Sketch ${editIdx + 1} (editing)` : 'Active Sketch (draft)',
        fields,
        ...(editIdx !== undefined ? { nodeIndex: editIdx } : {}),
      };
      next[pName] = {
        ...existing,
        direct: [...existing.direct, liveReader],
        all: [liveReader, ...existing.all],
      };
    }
    return next;
  }, [activeSketch, doc]);
  const filterMatches = useMemo(
    () => filterParametersByQuery(doc, filterQuery, drivenEntries.map(e => e.name)),
    [doc, filterQuery, drivenEntries],
  );
  const matchByName = useMemo(() => {
    const map = new Map<string, ParameterFilterMatch>();
    for (const m of filterMatches) map.set(m.name, m);
    return map;
  }, [filterMatches]);

  const activeParam = selectedParameter !== undefined ? selectedParameter : localSelected;
  const activeHighlight = highlightedUsage !== undefined ? highlightedUsage : localHighlight;
  const activeReaders = highlightedReaders !== undefined ? highlightedReaders : localReaders;

  const setActiveParam = (name: string | null) => {
    setLocalSelected(name);
    onSelectParameter?.(name);
  };

  const pendingValueNames = useMemo(
    () => Object.entries(draft).filter(([k, text]) => k in params && text !== String(params[k])).map(([k]) => k),
    [draft, params],
  );
  const pendingExprNames = useMemo(
    () => Object.entries(exprDraft).filter(([k, raw]) => {
      const prev = exprs[k] ?? null;
      const next = raw === null ? null : normalizeFormulaInput(raw);
      return next !== prev;
    }).map(([k]) => k),
    [exprDraft, exprs],
  );
  const pendingCount = new Set([...pendingValueNames, ...pendingExprNames]).size;

  const commitSingleValue = (name: string, text: string) => {
    const v = Number(text);
    if (text.trim() === '' || !Number.isFinite(v)) {
      onError(t('paramsNotChanged.takesNumber', { name }));
      return;
    }
    if (v < 0 && isPositiveLengthParameterName(name)) {
      onError(t('paramsNotChanged.lengthNegative', { name }));
      return;
    }
    if (v !== params[name] || exprs[name]) {
      try {
        const next = withParameters(doc, { [name]: v }, { drivenValues: evaluatedDriven.values });
        set(exprSyncFields(next));
      } catch (error) {
        onError(translateNoticeText(locale, cleanErrorMessage(error, locale)));
      }
    }
  };

  // Initialize stable locked slider bounds & baseline snapshot per document scope (resetScopeKey).
  const paramKeysSig = Object.keys(params).join('|');
  useEffect(() => {
    const scopeChanged = lastScopeKeyRef.current !== resetScopeKey;
    if (scopeChanged) lastScopeKeyRef.current = resetScopeKey;
    setInitialSnapshot(prev => {
      const next: Record<string, number> = scopeChanged ? {} : { ...prev };
      let changed = scopeChanged;
      for (const [name, val] of Object.entries(params)) {
        if (!Number.isFinite(val)) continue;
        if (!(name in next)) {
          next[name] = val;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (scopeChanged) {
      setLockedBounds({});
      setSliderDrafts({});
      pendingSliderCommitRef.current = null;
      setAdding({ name: '', value: '10' });
      setConfigName('');
      setFilterQuery('');
      setAddError(null);
      setDraft({});
      setExprDraft({});
      setEditingExpr({});
    }
  }, [resetScopeKey, paramKeysSig, params]);

  useEffect(() => {
    setLockedBounds(prev => {
      let changed = false;
      const next = { ...prev };
      for (const [name, val] of Object.entries(params)) {
        if (!Number.isFinite(val)) continue;
        const existing = next[name];
        if (!existing) {
          next[name] = sliderBoundsForParameter(name, val);
          changed = true;
        } else if (val < existing.min || val > existing.max) {
          next[name] = {
            ...existing,
            min: Math.min(existing.min, val),
            max: Math.max(existing.max, val),
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [params, paramKeysSig]);

  // Keep active drag / queued commit drafts alive across external doc updates so sliders never snap back.
  useEffect(() => {
    setSliderDrafts(prev => {
      const active = draggingNameRef.current;
      const pending = pendingSliderCommitRef.current?.name ?? null;
      if (!active && !pending) return {};
      const kept: Record<string, number> = {};
      if (active && active in prev) kept[active] = prev[active];
      if (pending && pending in prev) kept[pending] = prev[pending];
      return kept;
    });
  }, [params]);

  // Flush queued slider commit automatically when worker evaluation finishes (`busy: true -> false`).
  useEffect(() => {
    if (busy) return;
    const pending = pendingSliderCommitRef.current;
    if (!pending) return;
    if (draggingNameRef.current === pending.name) return;
    pendingSliderCommitRef.current = null;
    if (params[pending.name] !== pending.value) {
      commitSingleValue(pending.name, String(pending.value));
    } else {
      setSliderDrafts(prev => {
        if (!(pending.name in prev)) return prev;
        const copy = { ...prev };
        delete copy[pending.name];
        return copy;
      });
    }
    if (!draggingNameRef.current) {
      handleSliderDragEnd();
    }
  }, [busy, params]);

  const flushSliderCommit = (name: string, nextValue: number) => {
    if (batchMode) {
      setDraft(d => ({ ...d, [name]: String(nextValue) }));
      setSliderDrafts(prev => without(prev, name));
      return;
    }
    if (busyRef.current) {
      pendingSliderCommitRef.current = { name, value: nextValue };
      return;
    }
    pendingSliderCommitRef.current = null;
    if (params[name] !== nextValue) {
      commitSingleValue(name, String(nextValue));
    } else {
      setSliderDrafts(prev => without(prev, name));
    }
  };

  const finishSliderDrag = (name: string, nextValue: number | null) => {
    draggingNameRef.current = null;
    if (nextValue !== null && Number.isFinite(nextValue)) {
      flushSliderCommit(name, nextValue);
    }
    if (!pendingSliderCommitRef.current) {
      handleSliderDragEnd();
    }
  };

  const modifiedParamNames = useMemo(
    () => Object.entries(params)
      .filter(([name, value]) => !exprs[name] && formatParameterDelta(sliderDrafts[name] ?? value, initialSnapshot[name], '') !== null)
      .map(([name]) => name),
    [params, exprs, sliderDrafts, initialSnapshot],
  );

  const resetSingleParameter = (name: string) => {
    const initial = initialSnapshot[name];
    if (typeof initial !== 'number' || !Number.isFinite(initial)) return;
    setDraft(d => without(d, name));
    setSliderDrafts(d => without(d, name));
    if (params[name] !== initial) {
      commitSingleValue(name, String(initial));
    }
  };

  const resetAllParameters = () => {
    if (!modifiedParamNames.length) return;
    const patchValues: Record<string, number> = {};
    for (const name of modifiedParamNames) {
      const initial = initialSnapshot[name];
      if (typeof initial === 'number' && Number.isFinite(initial)) {
        patchValues[name] = initial;
      }
    }
    if (!Object.keys(patchValues).length) return;
    try {
      const next = withParameters(doc, patchValues, { drivenValues: evaluatedDriven.values });
      setDraft({});
      setSliderDrafts({});
      set(exprSyncFields(next));
    } catch (error) {
      onError(translateNoticeText(locale, cleanErrorMessage(error)));
    }
  };

  const commitSingleFormula = (name: string, rawText: string) => {
    const normalized = normalizeFormulaInput(rawText);
    const prev = exprs[name] ?? null;
    if (normalized === prev) {
      setEditingExpr(s => without(s, name));
      setExprDraft(d => without(d, name));
      setFormulaErrors(errs => without(errs, name));
      return;
    }
    let kernelFormula: string | null = normalized;
    if (normalized) {
      const dimMap: Record<string, PhysicalDimension> = {};
      for (const k of Object.keys(params)) dimMap[k] = inferParameterDimension(k);
      const dimCheck = typecheckDimensionalEquation(normalized, dimMap);
      if (!dimCheck.ok) {
        const msg = cleanErrorMessage(dimCheck.error, locale);
        setFormulaErrors(errs => ({ ...errs, [name]: msg }));
        onError(msg);
        return;
      }
      kernelFormula = normalizeEquationForKernel(normalized);
    }
    try {
      const next = setParameterExpression(doc, name, kernelFormula, { drivenValues: evaluatedDriven.values });
      set(exprSyncFields(next));
      setEditingExpr(s => without(s, name));
      setExprDraft(d => without(d, name));
      setDraft(d => without(d, name));
      setFormulaErrors(errs => without(errs, name));
    } catch (error) {
      const msg = translateNoticeText(locale, cleanErrorMessage(error, locale));
      setFormulaErrors(errs => ({ ...errs, [name]: msg }));
      onError(msg);
    }
  };

  const discardBatch = () => {
    setDraft({});
    setExprDraft({});
    setEditingExpr({});
    setFormulaErrors({});
    setBatchError(null);
  };

  const applyBatch = () => {
    const values: Record<string, number> = {};
    const expressions: Record<string, string | null> = {};

    for (const [k, raw] of Object.entries(draft)) {
      if (!(k in params)) continue;
      if (raw === String(params[k])) continue;
      const num = Number(raw);
      if (raw.trim() === '' || !Number.isFinite(num)) {
        const msg = `${k} takes a number.`;
        setBatchError(msg);
        onError(msg);
        return;
      }
      values[k] = num;
    }
    for (const [k, raw] of Object.entries(exprDraft)) {
      const normalized = raw === null ? null : normalizeFormulaInput(raw);
      const prev = exprs[k] ?? null;
      if (normalized === prev) continue;
      if (normalized) {
        const dimMap: Record<string, PhysicalDimension> = {};
        for (const pKey of Object.keys(params)) dimMap[pKey] = inferParameterDimension(pKey);
        const dimCheck = typecheckDimensionalEquation(normalized, dimMap);
        if (!dimCheck.ok) {
          const msg = cleanErrorMessage(dimCheck.error, locale);
          setBatchError(msg);
          onError(msg);
          return;
        }
        expressions[k] = normalizeEquationForKernel(normalized);
      } else {
        expressions[k] = null;
      }
    }
    if (!Object.keys(values).length && !Object.keys(expressions).length) return;

    try {
      const next = applyParameterBatch(doc, { values, expressions }, { drivenValues: evaluatedDriven.values });
      set(exprSyncFields(next));
      discardBatch();
    } catch (error) {
      const msg = translateNoticeText(locale, cleanErrorMessage(error));
      setBatchError(msg);
      onError(msg);
    }
  };

  const rename = (from: string, to: string) => {
    to = to.trim();
    if (to === from) return false;
    try {
      const next = renamedDoc(doc, from, to);
      set({
        ...exprSyncFields(next),
        nodes: next.nodes,
        configurations: next.configurations,
      });
      if (activeParam === from) setActiveParam(to);
      setFormulaErrors({});
      return true;
    } catch (error) {
      onError(cleanErrorMessage(error));
      return false;
    }
  };

  const remove = (name: string) => {
    try {
      const next = removeParameter(doc, name);
      set({
        ...exprSyncFields(next),
        nodes: next.nodes,
      });
      if (activeParam === name) setActiveParam(null);
      if (pendingDeleteParam === name) setPendingDeleteParam(null);
      setDraft(d => without(d, name));
      setExprDraft(d => without(d, name));
      setEditingExpr(s => without(s, name));
      setFormulaErrors({});
      // Release focus from the unmounting parameter row/confirm button so immediate Ctrl+Z / Cmd+Z
      // dispatches global document Undo cleanly (#1876).
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-cad-panel="parameters"]')) {
        document.activeElement.blur();
      }
    } catch (error) {
      onError(translateNoticeText(locale, cleanErrorMessage(error)));
    }
  };

  const renameDriven = (from: string, to: string) => {
    to = to.trim();
    if (to === from) return false;
    try {
      const next = renameDrivenDimension(doc, from, to);
      onDrivenChange?.({ drivenDimensions: next.drivenDimensions, nodes: next.nodes });
      if (activeParam === from) setActiveParam(to);
      setFormulaErrors({});
      return true;
    } catch (error) {
      onError(cleanErrorMessage(error));
      return false;
    }
  };

  const removeDriven = (name: string) => {
    try {
      const val = evaluatedDriven.values[name];
      const next = removeDrivenDimension(doc, name, val);
      onDrivenChange?.({ drivenDimensions: next.drivenDimensions, nodes: next.nodes });
      if (activeParam === name) setActiveParam(null);
    } catch (error) {
      onError(translateNoticeText(locale, cleanErrorMessage(error)));
    }
  };

  const add = () => {
    const checked = newParameterInput(adding.name, adding.value, params, locale);
    if (!checked.ok) {
      setAddError(checked);
      (checked.field === 'name' ? nameInput : valueInput).current?.focus();
      return;
    }
    try {
      let nextDoc = addParameters(doc, { [checked.name]: checked.value });
      if (checked.expression) {
        nextDoc = setParameterExpression(nextDoc, checked.name, checked.expression, { drivenValues: evaluatedDriven.values });
      }
      setAddError(null);
      set(exprSyncFields(nextDoc));
      setAdding({ name: '', value: '10' });
    } catch (error) {
      setAddError({ ok: false, field: 'name', message: cleanErrorMessage(error, locale) });
      nameInput.current?.focus();
    }
  };

  const openFormulaEditor = (name: string, initialText?: string) => {
    setActiveParam(name);
    focusExprNext.current = name;
    setEditingExpr(s => ({ ...s, [name]: true }));
    if (initialText !== undefined) {
      setExprDraft(d => ({ ...d, [name]: initialText }));
    } else if (exprDraft[name] === undefined) {
      setExprDraft(d => ({ ...d, [name]: exprs[name] ?? '' }));
    }
  };

  const isReaderHighlighted = (paramName: string, r: ParameterReader): boolean => {
    if (activeHighlight?.parameter === paramName && r.nodeIndex !== undefined && activeHighlight.nodeIndex === r.nodeIndex) {
      return true;
    }
    if (activeReaders?.parameter === paramName) {
      if (r.nodeIndex !== undefined && activeReaders.nodeIndices.includes(r.nodeIndex)) return true;
      if (r.instanceId && activeReaders.instanceIds.includes(r.instanceId)) return true;
      if (r.bodyKey && activeReaders.bodyKeys.includes(r.bodyKey)) return true;
    }
    return false;
  };

  const isAllHighlighted = (paramName: string, report: ParameterUsageReport): boolean => {
    if (activeReaders?.parameter !== paramName || !report.all.length) return false;
    const nodeMatch = report.affectedNodeIndices.every(i => activeReaders.nodeIndices.includes(i));
    const instMatch = report.affectedInstanceIds.every(id => activeReaders.instanceIds.includes(id));
    const hasTargets = report.affectedNodeIndices.length > 0 || report.affectedInstanceIds.length > 0;
    return hasTargets && nodeMatch && instMatch;
  };

  const triggerHighlightAll = (paramName: string, report: ParameterUsageReport) => {
    setActiveParam(paramName);
    const readersState: HighlightedParameterReaders = {
      parameter: paramName,
      nodeIndices: report.affectedNodeIndices,
      instanceIds: report.affectedInstanceIds,
      bodyKeys: report.affectedBodyKeys,
    };
    setLocalReaders(readersState);
    if (report.affectedNodeIndices.length) {
      setLocalHighlight({ parameter: paramName, nodeIndex: report.affectedNodeIndices[0] });
    }
    if (onSelectAllUsages) {
      onSelectAllUsages(report);
      return;
    }
    const firstSelectable = report.all.find(r => r.nodeIndex !== undefined || r.instanceId !== undefined || r.bodyKey !== undefined);
    if (firstSelectable) onSelectUsage?.(firstSelectable, paramName);
  };

  const triggerSelectReader = (paramName: string, r: ParameterReader) => {
    setActiveParam(paramName);
    if (r.kind === 'parameter') {
      setLocalReaders(null);
      setLocalHighlight(null);
      setActiveParam(r.name);
      setExpanded(e => ({ ...e, [r.name]: true }));
      return;
    }
    if (r.nodeIndex !== undefined) {
      setLocalHighlight({ parameter: paramName, nodeIndex: r.nodeIndex });
    }
    const bodyKeys = r.affectedBodyKeys?.length ? r.affectedBodyKeys : (r.bodyKey ? [r.bodyKey] : []);
    const instanceIds = r.affectedInstanceIds?.length ? r.affectedInstanceIds : (r.instanceId ? [r.instanceId] : []);
    setLocalReaders({
      parameter: paramName,
      nodeIndices: r.nodeIndex !== undefined ? [r.nodeIndex] : [],
      instanceIds,
      bodyKeys,
    });
    onSelectUsage?.(r, paramName);
  };

  const renderReaderChip = (paramName: string, r: ParameterReader) => {
    const highlighted = isReaderHighlighted(paramName, r);
    const detail = r.direct
      ? (r.expression ? `= ${r.expression}` : r.fields.join(', '))
      : `via ${r.via.join(' → ')} · ${r.expression ? `= ${r.expression}` : r.fields.join(', ')}`;
    return (
      <button
        key={`${paramName}:${r.id}`}
        type="button"
        aria-pressed={highlighted}
        data-reader-scope={r.direct ? 'direct' : 'transitive'}
        data-reader-kind={r.kind}
        className={'param-used-chip' + (highlighted ? ' is-highlighted' : '')}
        title={`Select & highlight ${r.label} (${detail})`}
        onClick={() => triggerSelectReader(paramName, r)}
      >
        <span className="param-used-chip-main">
          <span className={'param-scope-tag ' + (r.direct ? 'direct' : 'transitive')}>{r.direct ? t('params.direct') : t('params.transitive')}</span>
          <span className="param-kind-tag">{t(readerKindTagKey(r.kind))}</span>
          <span className="param-reader-label truncate">{r.label}</span>
        </span>
        <span className="param-used-chip-detail mono truncate">{detail}</span>
      </button>
    );
  };

  const renderUsedBy = (paramName: string, report: ParameterUsageReport, openByDefault: boolean) => {
    const isExpanded = expanded[paramName] ?? (openByDefault && report.all.length > 0);
    if (!isExpanded || !report.all.length) return null;
    const allSelected = isAllHighlighted(paramName, report);
    const hasTreeTargets = report.affectedNodeIndices.length > 0 || report.affectedInstanceIds.length > 0 || report.affectedBodyKeys.length > 0;
    return (
      <div className="param-used-by" role="group" aria-label={t('params.aria.usedBy', { name: paramName })}>
        <div className="param-used-by-header">
          <div className="param-used-by-title">
            {report.transitive.length > 0
              ? t('params.usedByDirectTransitive', { direct: report.direct.length, transitive: report.transitive.length })
              : t('params.usedByDirect', { direct: report.direct.length })}
            {report.hasCycle ? t('params.cycleTag') : ''}
          </div>
          {hasTreeTargets && (
            <button
              type="button"
              className={'param-select-all-btn' + (allSelected ? ' is-active' : '')}
              aria-label={t('params.aria.highlightAll', { name: paramName })}
              aria-pressed={allSelected}
              title={`Select and highlight all ${report.all.length} readers in Tree and Viewport`}
              onClick={() => triggerHighlightAll(paramName, report)}
            >
              {t('params.highlightAll')}
            </button>
          )}
        </div>
        <div className="param-used-by-list">
          {report.direct.map(r => renderReaderChip(paramName, r))}
          {report.transitive.map(r => renderReaderChip(paramName, r))}
        </div>
      </div>
    );
  };

  // The configuration the values match now, if any.
  const current = Object.entries(configs).find(
    ([, vs]) => Object.keys(params).every(k => vs[k] === params[k]) && Object.keys(vs).every(k => k in params),
  )?.[0];
  const row = 'flex items-center gap-1 py-0.5';
  const hasAny = Object.keys(params).length > 0 || drivenEntries.length > 0;

  const visibleParams = filterQuery.trim()
    ? Object.entries(params).filter(([name]) => matchByName.has(name))
    : Object.entries(params);
  const visibleDriven = filterQuery.trim()
    ? drivenEntries.filter(entry => matchByName.has(entry.name))
    : drivenEntries;

  return (
    <aside className="card props pb-3" aria-label="Parameters panel" data-cad-panel="parameters">
      <div className="card-title">
        <span className="cad-scope-row">
          {t('tree.parametersHead')} <InfoTip title={t('params.helpTitle')} desc={t('params.helpDesc')} auditId="parameters-usage-help" />
        </span>
        <ToolIconButton size="tiny" aria-label="Close parameters" onClick={onClose}>
          <Icon name="close" small />
        </ToolIconButton>
      </div>

      {hasAny && (
      <ParametersFilterAndBatchBar showEditDiff={showEditDiff} onToggleEditDiff={onToggleEditDiff} batchMode={batchMode} setBatchMode={setBatchMode} showSliders={showSliders} setShowSliders={setShowSliders} filterQuery={filterQuery} setFilterQuery={setFilterQuery} batchError={batchError} pendingCount={pendingCount} modifiedParamNames={modifiedParamNames} resetAllParameters={resetAllParameters} discardBatch={discardBatch} applyBatch={applyBatch} />
      )}
      {!hasAny && <div className="empty" {...cadContractAttrs({ status: 'empty' })}>{t('params.noParameters')}</div>}
      {hasAny && visibleParams.length === 0 && visibleDriven.length === 0 && (
        <div className="empty">{t('params.noMatchingParameters')}</div>
      )}

      <ParametersEntryList doc={doc} promotedVariables={promotedVariables} exprs={exprs} activeExprEditorId={activeExprEditorId} draft={draft} setDraft={setDraft} exprDraft={exprDraft} setExprDraft={setExprDraft} editingExpr={editingExpr} setEditingExpr={setEditingExpr} batchMode={batchMode} showSliders={showSliders} t={t} locale={locale} pendingDeleteParam={pendingDeleteParam} setPendingDeleteParam={setPendingDeleteParam} sliderDrafts={sliderDrafts} setSliderDrafts={setSliderDrafts} lockedBounds={lockedBounds} initialSnapshot={initialSnapshot} draggingNameRef={draggingNameRef} filterQuery={filterQuery} formulaErrors={formulaErrors} setFormulaErrors={setFormulaErrors} batchError={batchError} setBatchError={setBatchError} expanded={expanded} setExpanded={setExpanded} exprInputs={exprInputs} usedBy={usedBy} matchByName={matchByName} activeParam={activeParam} setActiveParam={setActiveParam} commitSingleValue={commitSingleValue} flushSliderCommit={flushSliderCommit} onSliderDragStart={handleSliderDragStart} onSliderDragEnd={finishSliderDrag} resetSingleParameter={resetSingleParameter} commitSingleFormula={commitSingleFormula} applyBatch={applyBatch} rename={rename} remove={remove} openFormulaEditor={openFormulaEditor} onHighlightAll={triggerHighlightAll} isAllHighlighted={isAllHighlighted} row={row} visibleParams={visibleParams} />

      <ParametersDrivenAndConfigsSection doc={doc} onError={onError} onDrivenChange={onDrivenChange} drivenStale={drivenStale} params={params} exprs={exprs} configs={configs} activeExprEditorId={activeExprEditorId} t={t} adding={adding} setAdding={setAdding} configName={configName} setConfigName={setConfigName} addError={addError} setAddError={setAddError} expanded={expanded} setExpanded={setExpanded} addErrorId={addErrorId} nameInput={nameInput} valueInput={valueInput} set={set} evaluatedDriven={evaluatedDriven} usedBy={usedBy} activeParam={activeParam} setActiveParam={setActiveParam} renameDriven={renameDriven} removeDriven={removeDriven} add={add} onHighlightAll={triggerHighlightAll} isAllHighlighted={isAllHighlighted} current={current} row={row} visibleDriven={visibleDriven} />
    </aside>
  );
}
