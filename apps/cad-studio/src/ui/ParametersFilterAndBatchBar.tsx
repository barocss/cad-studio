import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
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
  const { showEditDiff, onToggleEditDiff, batchMode, setBatchMode, showSliders, setShowSliders, filterQuery, setFilterQuery, batchError, pendingCount, modifiedParamNames, resetAllParameters, discardBatch, applyBatch } = props;
  return (
    <>
        <div className="param-controls">
          <div className="param-filter-row">
            <Input
              className="min-w-0 flex-1 param-filter-input"
              aria-label="Filter parameters"
              placeholder="Filter name or expression…"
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
              <Button variant="ghost" size="xs" aria-label="Clear parameter filter" onClick={() => setFilterQuery('')}>
                <Icon name="close" small />
              </Button>
            )}
          </div>
          <div className="param-controls-toggles">
            <label className="param-batch-toggle">
              <Checkbox
                aria-label="Apply all edits together"
                checked={batchMode}
                onChange={e => {
                  const next = e.currentTarget.checked;
                  setBatchMode(next);
                  if (!next) discardBatch();
                }}
              />
              <span>Batch</span>
            </label>
            <label className="param-batch-toggle">
              <Checkbox
                aria-label="Show inline sliders"
                checked={showSliders}
                onChange={e => setShowSliders(e.currentTarget.checked)}
              />
              <span>Sliders</span>
            </label>
            {onToggleEditDiff && (
              <label className="param-batch-toggle" title="Highlight added (green) and removed (red) 3D material after edits">
                <Checkbox
                  aria-label="Show 3D change diff"
                  checked={showEditDiff !== false}
                  onChange={e => onToggleEditDiff(e.currentTarget.checked)}
                />
                <span>3D Diff</span>
              </label>
            )}
            {modifiedParamNames.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="param-reset-all-btn"
                aria-label="Reset all parameters"
                title="Reset all modified parameters to initial values"
                onClick={resetAllParameters}
              >
                Reset
              </Button>
            )}
          </div>
          {batchMode && (
            <div className="param-batch-bar" role="region" aria-label="Batch parameter edits">
              <span className="muted small">
                {pendingCount > 0 ? `${pendingCount} pending edit${pendingCount === 1 ? '' : 's'}` : 'Edit values, then Apply'}
              </span>
              <div className="param-batch-actions">
                <Button variant="ghost" size="xs" aria-label="Discard parameter edits" disabled={pendingCount === 0} onClick={discardBatch}>
                  Discard
                </Button>
                <Button size="xs" aria-label="Apply all parameter edits" disabled={pendingCount === 0} onClick={applyBatch}>
                  Apply edits
                </Button>
              </div>
            </div>
          )}
          {batchError && <div className="param-expr-error" role="alert">{batchError}</div>}
        </div>
    </>
  );
}
