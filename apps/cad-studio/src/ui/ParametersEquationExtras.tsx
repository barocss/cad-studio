import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  SAMPLE_CSV_LOOKUP,
  bindCsvRowToParameters,
  buildParameterDependencyDag,
  inferParameterDimension,
  parseCsvLookupTable,
  typecheckDimensionalEquation,
  type PhysicalDimension,
} from '../app/unitDimensionalEquations';
import { sharedOpfsGeometryCache } from '../files/opfsBinaryGeometryCache';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface ParametersEquationExtrasProps {
  params: Readonly<Record<string, number>>;
  exprs: Readonly<Record<string, string>>;
  featureCounts: Readonly<Record<string, number>>;
  onSelectParameter?: (name: string) => void;
  onApplyCsvPatch: (patch: Record<string, number>) => void;
}

export const ParametersEquationExtras = memo(function ParametersEquationExtras({
  params,
  exprs,
  featureCounts,
  onSelectParameter,
  onApplyCsvPatch,
}: ParametersEquationExtrasProps) {
  const t = useStudioT();
  const [expanded, setExpanded] = useState(false);
  const [csvText, setCsvText] = useState<string>(SAMPLE_CSV_LOOKUP);
  const [cacheTick, setCacheTick] = useState(0);

  useEffect(() => sharedOpfsGeometryCache.subscribe(() => setCacheTick((t) => t + 1)), []);

  const paramDimensions = useMemo(() => {
    const map: Record<string, PhysicalDimension> = {};
    for (const key of Object.keys(params)) {
      map[key] = inferParameterDimension(key);
    }
    return map;
  }, [params]);

  const dimErrors = useMemo(() => {
    const errors: { name: string; error: string }[] = [];
    for (const [name, expr] of Object.entries(exprs)) {
      const check = typecheckDimensionalEquation(expr, paramDimensions);
      if (!check.ok) errors.push({ name, error: check.error });
    }
    return errors;
  }, [exprs, paramDimensions]);

  const dagPills = useMemo(
    () => buildParameterDependencyDag(params, exprs, featureCounts),
    [exprs, featureCounts, params],
  );

  const csvTable = useMemo(() => parseCsvLookupTable(csvText), [csvText]);
  const cacheStats = useMemo(() => {
    void cacheTick;
    return sharedOpfsGeometryCache.getStats();
  }, [cacheTick]);

  const handleClearCache = useCallback(async () => {
    await sharedOpfsGeometryCache.clear();
    setCacheTick((t) => t + 1);
  }, []);

  return (
    <section
      className="mt-2 flex flex-col gap-2 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-soft)]/70 p-2 text-xs"
      aria-label={t('params.extras.title')}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-[var(--fg)]">{t('params.extras.title')}</span>
          <Badge variant={dimErrors.length > 0 ? 'destructive' : 'secondary'} className="text-[10px]">
            {dimErrors.length > 0
              ? t('params.extras.unitErrors', { count: dimErrors.length })
              : t('params.extras.unitsOk')}
          </Badge>
        </div>
        <Button size="xs" variant="ghost" className="h-5 px-1.5 text-[10px]" onClick={() => setExpanded((v) => !v)}>
          {expanded ? t('params.extras.hide') : t('params.extras.expand')}
        </Button>
      </div>

      {dimErrors.length > 0 && (
        <div className="flex flex-col gap-1 rounded border border-destructive/40 bg-destructive/10 p-1.5 text-[10px]" role="alert">
          {dimErrors.map((e) => (
            <div key={e.name}>
              <strong className="font-mono">{e.name}</strong>: {e.error}
            </div>
          ))}
        </div>
      )}

      {dagPills.length > 0 && (
        <div className="flex flex-wrap gap-1" role="list" aria-label={t('params.extras.dagAria')}>
          {dagPills.map((pill) => (
            <Button
              key={pill.parameter}
              size="xs"
              variant={pill.hasCycle ? 'destructive' : 'outline'}
              className="h-5 gap-1 px-1.5 font-mono text-[10px]"
              title={t('params.extras.dagTip', {
                param: pill.parameter,
                unit: pill.unitLabel,
                upstream: pill.upstreamParams.length,
                features: pill.downstreamFeatureCount,
              })}
              onClick={() => onSelectParameter?.(pill.parameter)}
            >
              <span>{pill.parameter}</span>
              <span className="text-[var(--muted)]">{pill.unitLabel}</span>
              <span>→{t('params.extras.dagFeatureSuffix', { count: pill.downstreamFeatureCount })}</span>
            </Button>
          ))}
        </div>
      )}

      {expanded && (
        <div className="flex flex-col gap-2 border-t border-[var(--line-soft)] pt-2">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-medium text-[var(--muted)]">{t('params.extras.csvHeading')}</span>
            <Textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
              }}
              rows={4}
              spellCheck={false}
              wrap="off"
              className="font-mono text-[10px] whitespace-pre overflow-x-auto"
              aria-label="CSV lookup table input"
            />
            {csvTable.rows.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {csvTable.rows.map((row, idx) => {
                  const firstKey = csvTable.headers[0];
                  const label = firstKey ? String(row[firstKey] ?? `Row ${idx + 1}`) : `Row ${idx + 1}`;
                  return (
                    <Button
                      key={`${label}-${idx}`}
                      size="xs"
                      variant="secondary"
                      className="h-6 px-2 text-[10px]"
                      onClick={() => {
                        const patch = bindCsvRowToParameters(csvTable, idx, params);
                        if (Object.keys(patch).length > 0) onApplyCsvPatch(patch);
                      }}
                    >
                      {t('params.extras.bindRow', { label })}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[var(--line-soft)] pt-1.5 text-[10px] text-[var(--muted)]">
            <span className="font-mono" data-opfs-cache-stats="true">
              {t('params.extras.cacheLabel')}: {cacheStats.entryCount} ·{' '}
              {(cacheStats.totalBytes / (1024 * 1024)).toFixed(2)} MB
              {cacheStats.lastReadMs !== null ? ` · ${cacheStats.lastReadMs}ms` : ''}
            </span>
            <Button size="xs" variant="ghost" className="h-5 px-1.5 text-[10px]" onClick={() => { void handleClearCache(); }}>
              {t('params.extras.clearCache')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
});
