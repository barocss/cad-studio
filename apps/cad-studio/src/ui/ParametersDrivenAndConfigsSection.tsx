import type { StudioDoc } from '@barocss/cad-model/doc';
import { tryInsertDimensionReference } from '../app/expressionReferenceBridge';
import { addParameters, findParameterUsages, withParameters, type DrivenDimensionEntry, type ParameterUsageReport } from '@barocss/cad-model/engine';
import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ParametersEquationExtras } from './ParametersEquationExtras';
import {
  captureCurrentSuppressedFeatures,
  materializeDesignRow,
  readUnifiedConfigurationRows,
  syncRowsToDocDesignTable,
} from './designTablePanelModel';
import { without, cleanErrorMessage, exprSyncFields, type ParameterChangePatch } from './parametersPanelHelpers';
export interface ParametersDrivenAndConfigsSectionProps {
  doc: StudioDoc;
  onError: (message: string) => void;
  onDrivenChange: ((next: Pick<StudioDoc, "drivenDimensions" | "nodes">) => void) | undefined;
  drivenStale: boolean | undefined;
  params: Record<string, number>;
  exprs: Record<string, string>;
  configs: Record<string, Record<string, number>>;
  activeExprEditorId: string | null;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  adding: { name: string; value: string; };
  setAdding: import("react").Dispatch<import("react").SetStateAction<{ name: string; value: string; }>>;
  configName: string;
  setConfigName: import("react").Dispatch<import("react").SetStateAction<string>>;
  addError: { ok: false; field: "name" | "value"; message: string; } | null;
  setAddError: import("react").Dispatch<import("react").SetStateAction<{ ok: false; field: "name" | "value"; message: string; } | null>>;
  expanded: Record<string, boolean>;
  setExpanded: import("react").Dispatch<import("react").SetStateAction<Record<string, boolean>>>;
  addErrorId: string;
  nameInput: import("react").RefObject<HTMLInputElement | null>;
  valueInput: import("react").RefObject<HTMLInputElement | null>;
  set: (patch: Partial<ParameterChangePatch>) => void;
  evaluatedDriven: { entries: readonly DrivenDimensionEntry[]; values: Readonly<Record<string, number>>; unresolved: Readonly<Record<string, string>>; error?: string; };
  usedBy: Readonly<Record<string, ParameterUsageReport>>;
  activeParam: string | null;
  setActiveParam: (name: string | null) => void;
  renameDriven: (from: string, to: string) => boolean;
  removeDriven: (name: string) => void;
  add: () => void;
  onHighlightAll: (paramName: string, report: ParameterUsageReport) => void;
  isAllHighlighted: (paramName: string, report: ParameterUsageReport) => boolean;
  current: string | undefined;
  row: "flex items-center gap-1 py-0.5";
  visibleDriven: readonly DrivenDimensionEntry[];
}
export function ParametersDrivenAndConfigsSection(props: ParametersDrivenAndConfigsSectionProps) {
  const { doc, onError, onDrivenChange, drivenStale, params, exprs, configs, activeExprEditorId, t, adding, setAdding, configName, setConfigName, addError, setAddError, addErrorId, nameInput, valueInput, set, evaluatedDriven, usedBy, activeParam, setActiveParam, renameDriven, removeDriven, add, onHighlightAll, isAllHighlighted, current, row, visibleDriven } = props;
  return (
    <>
      {visibleDriven.length > 0 && (
        <>
          <div className="card-title" style={{ marginTop: 10 }}>{t('params.drivenDimensions')}</div>
          {visibleDriven.map(entry => {
            const val = evaluatedDriven.values[entry.name];
            const err = evaluatedDriven.unresolved[entry.name];
            const report = usedBy[entry.name] ?? findParameterUsages(doc, entry.name);
            const totalUses = new Set(
              report.all.map(r => (r.nodeIndex !== undefined ? `node:${r.nodeIndex}` : r.id)),
            ).size;
            const isSelected = activeParam === entry.name;
            const isStale = Boolean(err) || Boolean(drivenStale) || val === undefined;
            const staleTitle = err ?? (drivenStale ? t('params.drivenStalePendingHint') : entry.sourceSummary);
            return (
              <div key={`driven:${entry.name}`} className={'param-entry is-driven' + (isSelected ? ' is-selected' : '') + (isStale ? ' is-stale' : '')} data-driven-status={isStale ? 'stale' : 'fresh'}>
                <div className={row}>
                  <Input
                    className="min-w-0 flex-1 mono"
                    aria-label={t('params.aria.nameOf', { name: entry.name })}
                    defaultValue={entry.name}
                    key={'dn' + entry.name}
                    disabled={!onDrivenChange}
                    onFocus={() => setActiveParam(entry.name)}
                    onBlur={e => { if (!renameDriven(entry.name, e.currentTarget.value)) e.currentTarget.value = entry.name; }}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }}
                  />
                  <span className="param-driven-val mono" aria-label={t('params.aria.valueOf', { name: entry.name })} title={staleTitle}>
                    {val !== undefined ? `${Number(val.toFixed(3))}` : '—'}
                  </span>
                  <span className={'param-driven-badge' + (isStale ? ' is-stale' : '')} data-driven-badge={isStale ? 'stale' : 'fresh'} title={staleTitle}>
                    {isStale ? t('params.drivenStaleBadge') : t('params.drivenFreshBadge')}
                  </span>
                  {activeExprEditorId && val !== undefined && Number.isFinite(val) && (
                    <button
                      type="button"
                      className="chip param-ref-chip"
                      data-dim-ref-source={`param:${entry.name}`}
                      aria-label={t('params.aria.insert', { name: entry.name })}
                      title={`Click to insert driven dimension "${entry.name}" at caret`}
                      onMouseDown={e => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        tryInsertDimensionReference({
                          sourceId: `param:${entry.name}`,
                          symbol: entry.name,
                          value: val,
                          unitKind: 'neutral',
                          dependsOnParameters: [entry.name],
                        });
                      }}
                    >
                      +{entry.name}
                    </button>
                  )}
                  <button
                    type="button"
                    className={'param-uses-btn' + (isAllHighlighted(entry.name, report) ? ' is-open' : '')}
                    aria-label={t('params.aria.usedBy', { name: entry.name })}
                    aria-pressed={totalUses > 0 ? isAllHighlighted(entry.name, report) : undefined}
                    disabled={totalUses === 0}
                    title={totalUses ? `${report.direct.length} direct, ${report.transitive.length} transitive reader${totalUses > 1 ? 's' : ''}` : 'No features using it'}
                    onClick={() => {
                      setActiveParam(entry.name);
                      onHighlightAll(entry.name, report);
                    }}
                  >
                    {totalUses}×
                  </button>
                  {onDrivenChange && (
                    <Button variant="ghost" size="xs" aria-label={t('params.aria.delete', { name: entry.name })} data-tip={t('params.deleteTip')} data-tip-desc={t('params.deleteDrivenDesc')} onClick={() => removeDriven(entry.name)}>
                      <Icon name="close" small />
                    </Button>
                  )}
                </div>
                <div className="muted small truncate" title={entry.sourceSummary}>{entry.sourceSummary}{err ? ` · ${err}` : ''}</div>
              </div>
            );
          })}
        </>
      )}

      <div className={row}>
        <Input
          className="min-w-0 flex-1"
          ref={nameInput}
          aria-invalid={addError?.field === 'name'}
          aria-describedby={addError?.field === 'name' ? addErrorId : undefined}
          aria-label={t('params.aria.newName')}
          placeholder={t('params.namePlaceholder')}
          value={adding.name}
          onChange={e => { setAddError(null); setAdding(a => ({ ...a, name: e.target.value })); }}
          onKeyDown={e => { if (e.key === 'Enter') add(); e.stopPropagation(); }}
        />
        <Input
          type="text"
          inputMode="decimal"
          className="w-24 text-right font-mono"
          ref={valueInput}
          aria-invalid={addError?.field === 'value'}
          aria-describedby={addError?.field === 'value' ? addErrorId : undefined}
          aria-label={t('params.aria.newValue')}
          placeholder="10, w / 2"
          value={adding.value}
          onChange={e => { setAddError(null); setAdding(a => ({ ...a, value: e.target.value })); }}
          onKeyDown={e => { if (e.key === 'Enter') add(); e.stopPropagation(); }}
        />
        <Button aria-label={t('params.aria.add')} onClick={add}>{t('params.add')}</Button>
      </div>
      {addError && (
        <p id={addErrorId} role="alert" className="param-expr-error break-keep mt-1 flex items-start gap-1.5">
          <Icon name="warning" small />
          <span>{addError.message}</span>
        </p>
      )}

      {Object.keys(params).length > 0 && (() => {
        const hasPersistedConfigs = Boolean(doc.designTable?.rows?.length || Object.keys(configs).length > 0);
        const unifiedRows = hasPersistedConfigs ? readUnifiedConfigurationRows(doc) : [];
        const activeConfigId = doc.designTable?.activeConfigurationId;
        const activeRowById = activeConfigId
          ? doc.designTable?.rows?.find(r => r.rowId === activeConfigId || r.id === activeConfigId)?.name
          : undefined;
        const activeName = activeRowById ?? current;
        return (
        <>
          <div className="card-title" style={{ marginTop: 10 }}>{t('params.configurations')}</div>
          {unifiedRows.map(cfgRow => {
            const c = cfgRow.name;
            const isCurrent = c === activeName;
            return (
            <div key={c} className={row}>
              <span className={'min-w-0 flex-1 truncate' + (isCurrent ? ' accent' : '')} title={c}>
                {c === 'Baseline' ? t('designTable.baselineName') : c}{isCurrent ? t('params.nowSuffix') : ''}
              </span>
              <Button
                variant="ghost"
                aria-label={`Apply ${c}`}
                disabled={isCurrent}
                onClick={() => {
                  try {
                    const materialized = materializeDesignRow(doc, cfgRow);
                    const synced = syncRowsToDocDesignTable(materialized, unifiedRows, c);
                    set({
                      parameters: synced.parameters,
                      nodes: synced.nodes,
                      configurations: synced.configurations,
                      designTable: synced.designTable,
                    });
                  } catch (error) {
                    onError(cleanErrorMessage(error));
                  }
                }}
              >
                {t('params.apply')}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={`Delete configuration ${c}`}
                onClick={() => {
                  const remaining = unifiedRows.filter(r => r.name !== c);
                  const synced = syncRowsToDocDesignTable(doc, remaining, activeName === c ? undefined : activeName);
                  set({
                    configurations: synced.configurations,
                    designTable: synced.designTable,
                  });
                }}
              >
                <Icon name="close" small />
              </Button>
            </div>
            );
          })}
          <div className={row}>
            <Input className="min-w-0 flex-1" aria-label={t('params.configNameAria')} placeholder={t('params.saveAsPlaceholder')} value={configName} onChange={e => setConfigName(e.target.value)} onKeyDown={e => e.stopPropagation()} />
            <Button
              aria-label="Save configuration"
              disabled={!configName.trim()}
              onClick={() => {
                const trimmed = configName.trim();
                const baseRows = hasPersistedConfigs ? readUnifiedConfigurationRows(doc) : [];
                const suppressed = captureCurrentSuppressedFeatures(doc);
                const nextRow = {
                  name: trimmed,
                  parameters: { ...params },
                  ...(suppressed ? { suppressed } : {}),
                };
                const idx = baseRows.findIndex(r => r.name === trimmed);
                const nextRows = idx >= 0
                  ? baseRows.map((r, i) => (i === idx
                      ? {
                          ...r,
                          parameters: { ...params },
                          suppressed,
                        }
                      : r))
                  : [...baseRows, nextRow];
                const synced = syncRowsToDocDesignTable(doc, nextRows, trimmed);
                set({
                  configurations: synced.configurations,
                  designTable: synced.designTable,
                });
                setConfigName('');
              }}
            >
              {t('params.save')}
            </Button>
          </div>
        </>
        );
      })()}
      <ParametersEquationExtras
        params={params}
        exprs={exprs}
        featureCounts={Object.fromEntries(Object.entries(usedBy).map(([k, report]) => [k, report.all.length]))}
        onSelectParameter={(paramName) => setActiveParam(paramName)}
        onApplyCsvPatch={(patch) => {
          try {
            const existingPatch: Record<string, number> = {};
            const newPatch: Record<string, number> = {};
            for (const [k, v] of Object.entries(patch)) {
              if (k in params) existingPatch[k] = v;
              else newPatch[k] = v;
            }
            let nextDoc = doc;
            if (Object.keys(newPatch).length > 0) {
              nextDoc = addParameters(nextDoc, newPatch);
            }
            if (Object.keys(existingPatch).length > 0) {
              nextDoc = withParameters(nextDoc, existingPatch, { drivenValues: evaluatedDriven.values });
            }
            set(exprSyncFields(nextDoc));
          } catch (error) {
            onError(cleanErrorMessage(error));
          }
        }}
      />
    </>
  );
}
