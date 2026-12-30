import type { PromotedMeasuredVariable } from '../app/measuredVariablePromotion';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { expressionParameterNames, findParameterUsages, type ParameterFilterMatch, type ParameterUsageReport } from '@barocss/cad-model/engine';
import { tryInsertDimensionReference } from '../app/expressionReferenceBridge';
import { isExpressionTriggerKey } from '../app/mathExpression';
import { formatParameterDelta } from '../app/editChangeDiffHelpers';
import { parameterUnit, sliderBoundsForParameter, type ParameterSliderBounds } from '../app/quickstartTemplates';
import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { without, normalizeFormulaInput, shouldConfirmParameterDelete, formatParameterDeleteConfirmCopy } from './parametersPanelHelpers';
export interface ParametersEntryListProps {
  doc: StudioDoc;
  promotedVariables: Readonly<Record<string, PromotedMeasuredVariable>> | undefined;
  exprs: Record<string, string>;
  activeExprEditorId: string | null;
  draft: Record<string, string>;
  setDraft: import("react").Dispatch<import("react").SetStateAction<Record<string, string>>>;
  exprDraft: Record<string, string | null>;
  setExprDraft: import("react").Dispatch<import("react").SetStateAction<Record<string, string | null>>>;
  editingExpr: Record<string, boolean>;
  setEditingExpr: import("react").Dispatch<import("react").SetStateAction<Record<string, boolean>>>;
  batchMode: boolean;
  showSliders: boolean;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  locale: import("../i18n/studioI18n").StudioLocale;
  pendingDeleteParam: string | null;
  setPendingDeleteParam: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  sliderDrafts: Record<string, number>;
  setSliderDrafts: import("react").Dispatch<import("react").SetStateAction<Record<string, number>>>;
  lockedBounds: Record<string, ParameterSliderBounds>;
  initialSnapshot: Record<string, number>;
  draggingNameRef: import("react").RefObject<string | null>;
  filterQuery: string;
  formulaErrors: Record<string, string>;
  setFormulaErrors: import("react").Dispatch<import("react").SetStateAction<Record<string, string>>>;
  batchError: string | null;
  setBatchError: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  expanded: Record<string, boolean>;
  setExpanded: import("react").Dispatch<import("react").SetStateAction<Record<string, boolean>>>;
  exprInputs: import("react").RefObject<Record<string, HTMLInputElement | null>>;
  usedBy: Readonly<Record<string, ParameterUsageReport>>;
  matchByName: Map<string, ParameterFilterMatch>;
  activeParam: string | null;
  setActiveParam: (name: string | null) => void;
  commitSingleValue: (name: string, text: string) => void;
  flushSliderCommit: (name: string, nextValue: number) => void;
  onSliderDragStart?: () => void;
  onSliderDragEnd?: (name: string, nextValue: number | null) => void;
  resetSingleParameter: (name: string) => void;
  commitSingleFormula: (name: string, rawText: string) => void;
  applyBatch: () => void;
  rename: (from: string, to: string) => boolean;
  remove: (name: string) => void;
  openFormulaEditor: (name: string, initialText?: string) => void;
  onHighlightAll: (paramName: string, report: ParameterUsageReport) => void;
  isAllHighlighted: (paramName: string, report: ParameterUsageReport) => boolean;
  row: "flex items-center gap-1 py-0.5";
  visibleParams: [string, number][];
}
export function ParametersEntryList(props: ParametersEntryListProps) {
  const { doc, promotedVariables, exprs, activeExprEditorId, draft, setDraft, exprDraft, setExprDraft, editingExpr, setEditingExpr, batchMode, showSliders, t, locale, pendingDeleteParam, setPendingDeleteParam, sliderDrafts, setSliderDrafts, lockedBounds, initialSnapshot, draggingNameRef, filterQuery, formulaErrors, setFormulaErrors, batchError, setBatchError, exprInputs, usedBy, matchByName, activeParam, setActiveParam, commitSingleValue, flushSliderCommit, onSliderDragStart, onSliderDragEnd, resetSingleParameter, commitSingleFormula, applyBatch, rename, remove, openFormulaEditor, onHighlightAll, isAllHighlighted, row, visibleParams } = props;
  return (
    <>
      {visibleParams.map(([name, value]) => {
        const report = usedBy[name] ?? findParameterUsages(doc, name);
        const totalUses = new Set(
          report.all.map(r => (r.nodeIndex !== undefined ? `node:${r.nodeIndex}` : r.id)),
        ).size;
        const isSelected = activeParam === name;
        const storedExpr = exprs[name];
        const stagedExpr = exprDraft[name];
        const effectiveExpr = stagedExpr !== undefined ? stagedExpr : storedExpr;
        const showExprInput = !!editingExpr[name];
        const matchInfo = filterQuery.trim() ? matchByName.get(name) : undefined;
        const isDirtyValue = batchMode && draft[name] !== undefined && draft[name] !== String(value);
        const isDirtyExpr = batchMode && stagedExpr !== undefined && normalizeFormulaInput(stagedExpr ?? '') !== (storedExpr ?? null);
        const unit = parameterUnit(name);
        const liveSliderValue = sliderDrafts[name] ?? (draft[name] !== undefined && Number.isFinite(Number(draft[name])) ? Number(draft[name]) : value);
        const bounds = lockedBounds[name] ?? sliderBoundsForParameter(name, value);
        const sliderMin = Math.min(bounds.min, liveSliderValue);
        const sliderMax = Math.max(bounds.max, liveSliderValue);
        const canSlide = showSliders && !effectiveExpr && !showExprInput && Number.isFinite(value);
        const deltaBadge = !effectiveExpr ? formatParameterDelta(liveSliderValue, initialSnapshot[name], unit) : null;

        return (
          <div key={name} className={'param-entry' + (isSelected ? ' is-selected' : '') + (isDirtyValue || isDirtyExpr ? ' is-pending' : '') + (promotedVariables?.[name]?.status === 'stale' ? ' is-stale' : '')} data-measured-status={promotedVariables?.[name]?.status}>
            <div className={row}>
              <Input
                className="min-w-0 flex-1 mono"
                aria-label={t('params.aria.nameOf', { name })}
                title={name}
                defaultValue={name}
                key={'n' + name}
                onFocus={() => setActiveParam(name)}
                onBlur={e => { if (!rename(name, e.currentTarget.value)) e.currentTarget.value = name; }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }}
              />
              {promotedVariables?.[name] && (
                <span
                  className={'param-driven-badge' + (promotedVariables[name].status === 'stale' ? ' is-stale' : '')}
                  data-measured-badge={promotedVariables[name].status}
                  title={promotedVariables[name].staleReason ?? (promotedVariables[name].source.kind === 'clearance-gap' ? `Clearance: ${promotedVariables[name].source.pairA} / ${promotedVariables[name].source.pairB}` : promotedVariables[name].source.label)}
                >
                  {promotedVariables[name].status === 'stale' ? t('params.drivenStaleBadge') : t('params.drivenFreshBadge')}
                </span>
              )}
              <div className="param-val-wrap">
                <Input
                  type="number"
                  step="any"
                  className="w-[72px] shrink-0 text-right tabular-nums"
                  aria-label={t('params.aria.valueOf', { name })}
                  value={sliderDrafts[name] !== undefined ? String(Number(sliderDrafts[name].toFixed(2))) : (draft[name] ?? (Number.isFinite(value) ? String(Number(value.toFixed(2))) : String(value)))}
                  onChange={e => setDraft(d => ({ ...d, [name]: e.target.value }))}
                  onFocus={() => setActiveParam(name)}
                  onBlur={() => {
                    if (batchMode) return;
                    if (draft[name] !== undefined) {
                      commitSingleValue(name, draft[name]);
                      setDraft(d => without(d, name));
                    }
                  }}
                  onKeyDown={e => {
                    if (isExpressionTriggerKey(e.key)) {
                      e.preventDefault();
                      const base = exprs[name] ?? (e.key === '=' ? '' : `${draft[name] ?? String(value)}${e.key}`);
                      openFormulaEditor(name, base);
                      e.stopPropagation();
                      return;
                    }
                    if (e.key === 'Enter') {
                      if (batchMode) applyBatch();
                      else e.currentTarget.blur();
                    }
                    e.stopPropagation();
                  }}
                />
                {unit && (
                  <span className="param-unit mono" aria-label={t('params.aria.unitFor', { name })}>{unit}</span>
                )}
              </div>
            </div>
            {canSlide && (
              <div className="param-inline-slider-row">
                <Slider
                  className="param-inline-slider"
                  aria-label={t('params.aria.slide', { name })}
                  min={sliderMin}
                  max={sliderMax}
                  step={bounds.step}
                  value={liveSliderValue}
                  onPointerDown={() => {
                    setActiveParam(name);
                    draggingNameRef.current = name;
                    onSliderDragStart?.();
                  }}
                  onMouseDown={() => {
                    setActiveParam(name);
                    draggingNameRef.current = name;
                    onSliderDragStart?.();
                  }}
                  onValueChange={nextVal => {
                    if (!Number.isFinite(nextVal)) return;
                    setSliderDrafts(d => ({ ...d, [name]: nextVal }));
                    if (draggingNameRef.current !== name) {
                      flushSliderCommit(name, nextVal);
                    }
                  }}
                  onValueCommit={nextVal => {
                    if (onSliderDragEnd) {
                      onSliderDragEnd(name, Number.isFinite(nextVal) ? nextVal : null);
                    } else {
                      draggingNameRef.current = null;
                      if (Number.isFinite(nextVal)) flushSliderCommit(name, nextVal);
                    }
                  }}
                  onPointerCancel={() => {
                    if (onSliderDragEnd) {
                      onSliderDragEnd(name, null);
                    } else {
                      draggingNameRef.current = null;
                    }
                  }}
                  onBlur={e => {
                    if (draggingNameRef.current === name) {
                      const rawAttr = e.currentTarget.getAttribute('aria-valuenow');
                      const nextVal = rawAttr !== null ? Number(rawAttr) : liveSliderValue;
                      if (onSliderDragEnd) {
                        onSliderDragEnd(name, Number.isFinite(nextVal) ? nextVal : null);
                      } else {
                        draggingNameRef.current = null;
                        if (Number.isFinite(nextVal)) flushSliderCommit(name, nextVal);
                      }
                    }
                  }}
                  onKeyDown={e => e.stopPropagation()}
                />
                <span className="param-inline-bounds mono">
                  {Number(sliderMin.toFixed(1))}–{Number(sliderMax.toFixed(1))}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-1 pb-0.5">
              <div className="param-delta-slot">
                {deltaBadge && (
                  <>
                    <span
                      className={'param-delta-badge mono ' + (deltaBadge.sign === 'add' ? 'is-add' : 'is-remove')}
                      aria-label={`Change for ${name}: ${deltaBadge.text}`}
                    >
                      {deltaBadge.text}
                    </span>
                    <button
                      type="button"
                      className="param-reset-btn"
                      aria-label={`Reset ${name}`}
                      title={`Reset ${name} to ${Number((initialSnapshot[name] ?? value).toFixed(2))}${unit ? ` ${unit}` : ''}`}
                      onClick={() => resetSingleParameter(name)}
                    >
                      <Icon name="undo" small />
                    </button>
                  </>
                )}
              </div>
              <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                className={'param-fx-btn' + (effectiveExpr || showExprInput ? ' has-expr' : '')}
                aria-label={`Edit formula for ${name}`}
                aria-pressed={showExprInput}
                title={effectiveExpr ? `Formula: = ${effectiveExpr}` : `Set formula for ${name}`}
                onClick={() => {
                  if (showExprInput) setEditingExpr(s => without(s, name));
                  else openFormulaEditor(name);
                }}
              >
                ƒ=
              </button>
              <button
                type="button"
                className={'param-uses-btn' + (isAllHighlighted(name, report) ? ' is-open' : '')}
                aria-label={`Used by references for ${name}`}
                aria-pressed={totalUses > 0 ? isAllHighlighted(name, report) : undefined}
                disabled={totalUses === 0}
                title={totalUses ? `${report.direct.length} direct, ${report.transitive.length} transitive reader${totalUses > 1 ? 's' : ''}` : 'No references'}
                onClick={() => {
                  setActiveParam(name);
                  onHighlightAll(name, report);
                }}
              >
                {totalUses}×
              </button>
              {activeExprEditorId && (
                <button
                  type="button"
                  className="chip param-ref-chip"
                  data-dim-ref-source={`param:${name}`}
                  aria-label={`Insert parameter ${name}`}
                  title={`Click to insert "${name}" at caret`}
                  onMouseDown={e => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    const deps = effectiveExpr ? [name, ...expressionParameterNames(effectiveExpr)] : [name];
                    tryInsertDimensionReference({
                      sourceId: `param:${name}`,
                      symbol: name,
                      value,
                      unitKind: 'neutral',
                      dependsOnParameters: deps,
                    });
                  }}
                >
                  +{name}
                </button>
              )}
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('params.deleteParamAria', { name })}
                data-tip={t('params.deleteTip')}
                data-tip-desc={t('params.deleteDesc')}
                onClick={() => {
                  if (shouldConfirmParameterDelete(totalUses) && pendingDeleteParam !== name) {
                    setPendingDeleteParam(name);
                    return;
                  }
                  setPendingDeleteParam(null);
                  remove(name);
                }}
              >
                <Icon name="close" small />
              </Button>
              </div>
            </div>

            {pendingDeleteParam === name && shouldConfirmParameterDelete(totalUses) && (() => {
              const copy = formatParameterDeleteConfirmCopy(name, totalUses, locale);
              return (
                <div className="param-expr-error break-keep" role="alert" data-param-delete-confirm={name} style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  <span>{copy.message}</span>
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button variant="ghost" size="xs" type="button" onClick={() => setPendingDeleteParam(null)}>
                      {copy.cancelLabel}
                    </Button>
                    <Button variant="destructive" size="xs" type="button" onClick={() => { setPendingDeleteParam(null); remove(name); }}>
                      {copy.confirmLabel}
                    </Button>
                  </div>
                </div>
              );
            })()}

            {(effectiveExpr || (matchInfo?.matchedByExpression && !matchInfo.matchedByName)) && !showExprInput && (
              <div className="param-meta-row">
                {effectiveExpr && (
                  <button
                    type="button"
                    className="param-expr-pill mono"
                    title="Click to edit expression"
                    onClick={() => openFormulaEditor(name)}
                  >
                    = {effectiveExpr}
                  </button>
                )}
                {matchInfo?.matchedByExpression && !matchInfo.matchedByName && (
                  <span className="param-match-via">
                    via {matchInfo.matchedVia.join(', ') || 'expr'}
                  </span>
                )}
              </div>
            )}

            {showExprInput && (
              <div className="param-expr-row">
                <span className="mono muted">=</span>
                <Input
                  ref={el => { exprInputs.current[name] = el; }}
                  className="min-w-0 flex-1 mono param-expr-input"
                  aria-label={`Expression for ${name}`}
                  placeholder={t('params.exprPlaceholder')}
                  value={stagedExpr !== undefined ? (stagedExpr ?? '') : (storedExpr ?? '')}
                  aria-invalid={formulaErrors[name] ? true : undefined}
                  onChange={e => {
                    setExprDraft(d => ({ ...d, [name]: e.target.value }));
                    if (formulaErrors[name]) setFormulaErrors(errs => without(errs, name));
                    if (batchError) setBatchError(null);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      if (batchMode) applyBatch();
                      else commitSingleFormula(name, e.currentTarget.value);
                    } else if (e.key === 'Escape') {
                      setEditingExpr(s => without(s, name));
                      setFormulaErrors(errs => without(errs, name));
                      if (!batchMode) setExprDraft(d => without(d, name));
                    }
                    e.stopPropagation();
                  }}
                />
                {!batchMode && (
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={`Save formula for ${name}`}
                    onClick={() => commitSingleFormula(name, exprDraft[name] ?? storedExpr ?? '')}
                  >
                    {t('params.setFormula')}
                  </Button>
                )}
                {(storedExpr || stagedExpr) && (
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={`Clear formula for ${name}`}
                    title="Convert to plain number"
                    onClick={() => {
                      if (batchMode) {
                        setExprDraft(d => ({ ...d, [name]: null }));
                        setEditingExpr(s => without(s, name));
                      } else {
                        commitSingleFormula(name, '');
                      }
                    }}
                  >
                    <Icon name="close" small />
                  </Button>
                )}
              </div>
            )}
            {showExprInput && formulaErrors[name] && (
              <div className="param-expr-error break-keep" role="alert">{formulaErrors[name]}</div>
            )}
          </div>
        );
      })}
    </>
  );
}
