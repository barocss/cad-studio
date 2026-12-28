import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
export interface ParametersFilterAndBatchBarProps {
  showEditDiff: boolean | undefined;
  onToggleEditDiff: ((enabled: boolean) => void) | undefined;
  batchMode: boolean;
  setBatchMode: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  showSliders: boolean;
  setShowSliders: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  filterQuery: string;
  setFilterQuery: import("react").Dispatch<import("react").SetStateAction<string>>;
  batchError: string | null;
  pendingCount: number;
  modifiedParamNames: string[];
  resetAllParameters: () => void;
  discardBatch: () => void;
  applyBatch: () => void;
}
export function ParametersFilterAndBatchBar(props: ParametersFilterAndBatchBarProps) {
  const t = useStudioT();
  const { showEditDiff, onToggleEditDiff, batchMode, setBatchMode, showSliders, setShowSliders, filterQuery, setFilterQuery, batchError, pendingCount, modifiedParamNames, resetAllParameters, discardBatch, applyBatch } = props;
  return (
    <>
        <div className="param-controls">
          <div className="param-filter-row">
            <Input
              className="min-w-0 flex-1 param-filter-input"
              aria-label={t('pf.aria.filter')}
              placeholder={t('params.filterPlaceholder')}
              value={filterQuery}
              onChange={e => setFilterQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && filterQuery) {
                  setFilterQuery('');
                  e.preventDefault();
                }
                e.stopPropagation();
              }}
            />
            {filterQuery && (
              <Button variant="ghost" size="xs" aria-label={t('pf.aria.clearFilter')} onClick={() => setFilterQuery('')}>
                <Icon name="close" small />
              </Button>
            )}
          </div>
          <div className="param-controls-toggles">
            <label className="param-batch-toggle">
              <Checkbox
                aria-label={t('pf.aria.batch')}
                checked={batchMode}
                onChange={e => {
                  const next = e.currentTarget.checked;
                  setBatchMode(next);
                  if (!next) discardBatch();
                }}
              />
              <span>{t('params.batch')}</span>
            </label>
            <label className="param-batch-toggle">
              <Checkbox
                aria-label={t('pf.aria.sliders')}
                checked={showSliders}
                onChange={e => setShowSliders(e.currentTarget.checked)}
              />
              <span>{t('params.sliders')}</span>
            </label>
            {onToggleEditDiff && (
              <label className="param-batch-toggle" title={t('params.diff3dTip')}>
                <Checkbox
                  aria-label={t('pf.aria.diff')}
                  checked={showEditDiff !== false}
                  onChange={e => onToggleEditDiff(e.currentTarget.checked)}
                />
                <span>{t('params.diff3d')}</span>
              </label>
            )}
            {modifiedParamNames.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="param-reset-all-btn"
                aria-label={t('pf.aria.resetAll')}
                title={t('pf.tip.resetAll')}
                onClick={resetAllParameters}
              >
                {t('params.reset')}
              </Button>
            )}
          </div>
          {batchMode && (
            <div className="param-batch-bar" role="region" aria-label={t('pf.aria.batchBar')}>
              <span className="muted small">
                {pendingCount > 0
                  ? (pendingCount === 1 ? t('params.pendingEditsOne') : t('params.pendingEditsMany', { count: pendingCount }))
                  : t('params.editThenApply')}
              </span>
              <div className="param-batch-actions">
                <Button variant="ghost" size="xs" aria-label={t('pf.aria.discard')} disabled={pendingCount === 0} onClick={discardBatch}>
                  {t('params.discard')}
                </Button>
                <Button size="xs" aria-label={t('pf.aria.applyAll')} disabled={pendingCount === 0} onClick={applyBatch}>
                  {t('params.applyEdits')}
                </Button>
              </div>
            </div>
          )}
          {batchError && <div className="param-expr-error" role="alert">{batchError}</div>}
        </div>
    </>
  );
}
