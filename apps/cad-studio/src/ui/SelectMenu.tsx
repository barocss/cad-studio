import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Command, Ctx, Selection } from '@barocss/cad-model/app';
import { emptySel } from '../app/studioConstants';
import type { PickFilter } from '../app/useStudioPreferences';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import type { DragSelectMode } from '../viewport/lassoSelection';
import { Icon, Kbd } from './atoms';
import { localizedCommandTooltipDesc, localizedCommandTooltipLabel } from './commandI18n';

export interface SelectMenuProps {
  open: boolean;
  onClose(): void;
  dragSelectMode: DragSelectMode;
  onChangeDragSelectMode(mode: DragSelectMode): void;
  pickFilter: PickFilter;
  onChangePickFilter(filter: PickFilter): void;
  sharpEdgeAngle: number;
  onChangeSharpEdgeAngle(angle: number): void;
  onSelectSharpEdges(angle: number): void;
  sharpEdgesAvailable: boolean;
  sharpEdgesReason?: string;
  selectionCommands: readonly Command[];
  ctx: Ctx;
  onRunSelectCommand(command: Command): void;
  hasSelection: boolean;
  onClearSelection(selection: Selection): void;
}

const PICK_FILTER_CHOICES: readonly { value: PickFilter; labelKey: StudioI18nKey }[] = [
  { value: 'all', labelKey: 'selectMenu.filter.all' },
  { value: 'face', labelKey: 'selectMenu.filter.faces' },
  { value: 'edge', labelKey: 'selectMenu.filter.edges' },
  { value: 'vertex', labelKey: 'selectMenu.filter.vertices' },
  { value: 'body', labelKey: 'selectMenu.filter.bodies' },
];

export function SelectMenu({
  open,
  onClose,
  dragSelectMode,
  onChangeDragSelectMode,
  pickFilter,
  onChangePickFilter,
  sharpEdgeAngle,
  onChangeSharpEdgeAngle,
  onSelectSharpEdges,
  sharpEdgesAvailable,
  sharpEdgesReason,
  selectionCommands,
  ctx,
  onRunSelectCommand,
  hasSelection,
  onClearSelection,
}: SelectMenuProps) {
  const t = useStudioT();
  const rootRef = useRef<HTMLDivElement>(null);
  const [angleDraft, setAngleDraft] = useState(() => String(sharpEdgeAngle));
  useEffect(() => { setAngleDraft(String(sharpEdgeAngle)); }, [sharpEdgeAngle]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-select-menu-trigger]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const commitAngle = (raw: string): number => {
    const parsed = Number(raw);
    const clamped = Number.isFinite(parsed) ? Math.max(0, Math.min(180, parsed)) : sharpEdgeAngle;
    onChangeSharpEdgeAngle(clamped);
    setAngleDraft(String(clamped));
    return clamped;
  };

  return (
    <div ref={rootRef} className="card select-menu" role="dialog" aria-label={t('selectMenu.aria')}>
      <div className="select-menu-section">
        <div className="cap">{t('selectMenu.dragSelection')}</div>
        <div className="select-menu-row">
          <Button
            size="sm"
            variant={dragSelectMode === 'box' ? 'default' : 'ghost'}
            className={dragSelectMode === 'box' ? 'on' : ''}
            aria-label={t('selectMenu.boxAria')}
            aria-pressed={dragSelectMode === 'box'}
            onClick={() => onChangeDragSelectMode('box')}
          >
            <Icon name="select_box" small />{t('selectMenu.box')}
          </Button>
          <Button
            size="sm"
            variant={dragSelectMode === 'lasso' ? 'default' : 'ghost'}
            className={dragSelectMode === 'lasso' ? 'on' : ''}
            aria-label={t('selectMenu.lassoAria')}
            aria-pressed={dragSelectMode === 'lasso'}
            onClick={() => onChangeDragSelectMode('lasso')}
          >
            <Icon name="lasso_select" small />{t('selectMenu.lasso')}
          </Button>
        </div>
        <div className="muted small">
          {dragSelectMode === 'lasso'
            ? t('selectMenu.lassoHint')
            : t('selectMenu.boxHint')}
        </div>
      </div>

      <div className="select-menu-section">
        <div className="cap">{t('selectMenu.pickFilter')}</div>
        <div className="select-menu-pills">
          {PICK_FILTER_CHOICES.map(item => (
            <Button
              key={item.value}
              size="sm"
              variant={pickFilter === item.value ? 'default' : 'ghost'}
              className={pickFilter === item.value ? 'on' : ''}
              aria-pressed={pickFilter === item.value}
              onClick={() => onChangePickFilter(item.value)}
            >
              {t(item.labelKey)}
            </Button>
          ))}
        </div>
      </div>

      <div className="select-menu-section">
        <div className="cap">{t('selectMenu.sharpEdges')}</div>
        <div className="select-menu-sharp">
          <label className="select-angle-field">
            <span className="muted small">{t('selectMenu.angleGt')}</span>
            <input
              type="number"
              aria-label={t('selectMenu.angleAria')}
              min={0}
              max={180}
              step={5}
              value={angleDraft}
              onChange={event => {
                const next = event.target.value;
                setAngleDraft(next);
                const parsed = Number(next);
                if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 180) {
                  onChangeSharpEdgeAngle(parsed);
                }
              }}
              onBlur={() => { commitAngle(angleDraft); }}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  const threshold = commitAngle(angleDraft);
                  if (sharpEdgesAvailable) onSelectSharpEdges(threshold);
                }
              }}
            />
            <span className="muted small">°</span>
          </label>
          <Button
            size="sm"
            variant="secondary"
            aria-label={t('selectMenu.selectSharpEdges')}
            disabled={!sharpEdgesAvailable}
            title={sharpEdgesAvailable ? t('selectMenu.selectSharpEdgesTip') : sharpEdgesReason}
            onClick={() => onSelectSharpEdges(commitAngle(angleDraft))}
          >
            <Icon name="cad-sharp-edges" small />{t('selectMenu.selectSharpEdges')}
          </Button>
        </div>
      </div>

      <div className="select-menu-section">
        <div className="cap">{t('selectMenu.topologySelection')}</div>
        <div className="select-menu-actions">
          {selectionCommands.map(cmd => {
            const avail = cmd.available(ctx);
            return (
              <button
                key={cmd.id}
                type="button"
                className="ctx-item select-menu-cmd"
                disabled={!avail.ok}
                title={avail.ok ? localizedCommandTooltipDesc(cmd, t) : avail.reason}
                onClick={() => onRunSelectCommand(cmd)}
              >
                <Icon name={cmd.icon} small />
                <span>{localizedCommandTooltipLabel(cmd, t)}</span>
                <span className="grow" />
                {cmd.shortcut && <Kbd>{cmd.shortcut}</Kbd>}
              </button>
            );
          })}
          <button
            type="button"
            className="ctx-item select-menu-cmd"
            aria-label={t('selectMenu.clearSelection')}
            disabled={!hasSelection}
            onClick={() => onClearSelection(emptySel)}
          >
            <Icon name="deselect" small />
            <span>{t('selectMenu.clearSelection')}</span>
            <span className="grow" />
            <Kbd>Esc</Kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
