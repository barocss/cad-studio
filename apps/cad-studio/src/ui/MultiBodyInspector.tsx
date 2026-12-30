import type { Dispatch, SetStateAction } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { BODY_COLOURS, type Selection } from '@barocss/cad-model/app';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { formatBodyTopologyName, formatTreeBodyDisplayName } from './BodyBrowserRows';
import { formatTreeFeatureLabel, translateNodeChoiceLabel } from '../i18n/fieldsRibbonI18n';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  applyBulkBodyColor,
  applyBulkBodyGhost,
  applyBulkBodyLock,
  applyBulkBodyMaterial,
  applyBulkBodyOpacity,
  applyBulkBodyVisibility,
  isBodyLocked,
  summarizeMultiBodySelection,
} from '../app/multiBodyActions';
import { emptySel } from '../app/studioConstants';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';

export interface MultiBodyInspectorProps {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly selectedIndices: readonly number[];
  readonly defaultMaterialId: string;
  readonly materials: readonly { readonly id: string; readonly label: string }[];
  readonly commit: (next: StudioDoc) => boolean;
  readonly setSelection: Dispatch<SetStateAction<Selection>>;
  readonly onDeleteSelected?: () => void;
  readonly onExportSelectedStep?: (indices: readonly number[]) => void;
  readonly onExportSelectedStl?: (indices: readonly number[]) => void;
}

const OPACITY_PRESETS: readonly number[] = Object.freeze([25, 50, 75, 100]);
const MIXED_MATERIAL_SENTINEL = '__mixed__';

/** Bulk inspector rendered when 2+ bodies are selected across the Model Tree or Viewport. */
export function MultiBodyInspector({
  doc,
  bodies,
  selectedIndices,
  defaultMaterialId,
  materials,
  commit,
  setSelection,
  onDeleteSelected,
  onExportSelectedStep,
  onExportSelectedStl,
}: MultiBodyInspectorProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const summary = summarizeMultiBodySelection(doc, bodies, selectedIndices, defaultMaterialId);
  if (summary.count < 2) return null;

  const {
    indices,
    count,
    allHidden,
    allLocked,
    anyLocked,
    allGhost,
    sharedMaterialId,
    mixedMaterial,
    sharedColor,
    mixedColor,
    sharedOpacityPct,
    mixedOpacity,
  } = summary;

  const nextHidden = !allHidden;
  const nextLocked = !allLocked;
  const nextGhost = !allGhost;

  return (
    <div className="insp-body space-y-2.5" data-multi-body-inspector data-selected-body-count={String(count)}>
      {/* Bulk Visibility, Lock & Ghost Controls */}
      <div className="insp-group">
        <div className="insp-row-head">
          <span className="insp-group-title">{t('inspector.bulk.title')}</span>
          <span className="insp-pill" data-multi-body-badge>
            {t('inspector.bulk.bodyCount', { count })}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('inspector.bulk.title')}>
          <Button
            type="button"
            size="xs"
            variant={allHidden ? 'secondary' : 'outline'}
            data-bulk-action="visibility"
            onClick={() => {
              if (!commit(applyBulkBodyVisibility(doc, bodies, indices, nextHidden))) return;
              if (nextHidden) setSelection(emptySel);
            }}
          >
            <Icon name={allHidden ? 'visibility' : 'visibility_off'} small />
            {allHidden ? t('inspector.bulk.showAll') : t('inspector.bulk.hideAll')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={allLocked ? 'secondary' : 'outline'}
            data-bulk-action="lock"
            aria-pressed={allLocked}
            onClick={() => {
              commit(applyBulkBodyLock(doc, bodies, indices, nextLocked));
            }}
          >
            <Icon name={allLocked ? 'lock_open' : 'lock'} small />
            {allLocked ? t('inspector.bulk.unlockAll') : t('inspector.bulk.lockAll')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={allGhost ? 'secondary' : 'outline'}
            data-bulk-action="ghost"
            aria-pressed={allGhost}
            onClick={() => {
              commit(applyBulkBodyGhost(doc, bodies, indices, nextGhost));
            }}
          >
            <Icon name="ghost" small />
            {allGhost ? t('inspector.bulk.disableGhost') : t('inspector.bulk.ghostAll')}
          </Button>
        </div>
        {anyLocked && (
          <div className="text-[11px] text-[var(--muted)]" role="status">
            {allLocked
              ? t('inspector.bulk.allLockedNotice', { count })
              : t('inspector.bulk.someLockedNotice')}
          </div>
        )}
      </div>

      {/* Bulk Physical Material */}
      <div className="insp-group">
        <div className="insp-row-head">
          <span className="insp-group-title">{t('inspector.bulk.physicalMaterial')}</span>
          <span className="insp-density-tag">
            {mixedMaterial ? t('inspector.bulk.mixed') : t('inspector.bulk.allCount', { count })}
          </span>
        </div>
        <div className="insp-material-row">
          <Select
            value={mixedMaterial || !sharedMaterialId ? MIXED_MATERIAL_SENTINEL : sharedMaterialId}
            onValueChange={materialId => {
              if (!materialId || materialId === MIXED_MATERIAL_SENTINEL) return;
              commit(applyBulkBodyMaterial(doc, bodies, indices, materialId));
            }}
          >
            <SelectTrigger size="sm" className="w-full" aria-label={t('inspector.bulk.materialAria')} data-bulk-material-select>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(mixedMaterial || !sharedMaterialId) && (
                <SelectItem value={MIXED_MATERIAL_SENTINEL} disabled>
                  {t('inspector.bulk.mixedMaterialOption', { count })}
                </SelectItem>
              )}
              {materials.map(m => (
                <SelectItem key={m.id} value={m.id}>{translateNodeChoiceLabel(locale, m.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Bulk Appearance */}
      <div className="insp-group">
        <div className="insp-row-head">
          <span className="insp-group-title">{t('inspector.bulk.appearanceTitle')}</span>
          <span className="insp-density-tag">
            {mixedColor ? t('inspector.bulk.mixedColour') : sharedColor ?? t('inspector.bulk.defaultColour')}
          </span>
        </div>
        <div className="insp-swatch-row">
          <span className="insp-label">{t('inspector.bulk.colourLabel')}</span>
          <span className="swatches" role="group" aria-label={t('inspector.bulk.colourGroupAria')}>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className={'swatch none p-0 h-4 w-4 min-w-0' + (!mixedColor && !sharedColor ? ' on' : '')}
              aria-label={t('inspector.bulk.resetColourAria')}
              data-tip={t('inspector.colour.defaultGrey')}
              onClick={() => commit(applyBulkBodyColor(doc, bodies, indices, undefined))}
            />
            {BODY_COLOURS.map(c => (
              <Button
                key={c}
                type="button"
                variant="ghost"
                size="xs"
                className={'swatch p-0 h-4 w-4 min-w-0' + (!mixedColor && sharedColor === c ? ' on' : '')}
                style={{ background: c }}
                aria-label={t('inspector.bulk.setColourAria', { color: c })}
                onClick={() => commit(applyBulkBodyColor(doc, bodies, indices, c))}
              />
            ))}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="insp-label">
            {t('inspector.bulk.opacityLabel')}{' '}
            {mixedOpacity ? t('inspector.bulk.opacityMixed') : `${sharedOpacityPct}%`}
          </span>
          <span className="inline-flex gap-1" role="group" aria-label={t('inspector.bulk.opacityGroupAria')}>
            {OPACITY_PRESETS.map(pct => (
              <Button
                key={pct}
                type="button"
                size="xs"
                variant={!mixedOpacity && sharedOpacityPct === pct ? 'secondary' : 'outline'}
                className="px-1.5"
                onClick={() => commit(applyBulkBodyOpacity(doc, bodies, indices, pct))}
              >
                {pct}%
              </Button>
            ))}
          </span>
        </div>
      </div>

      {/* Bulk Export & Delete */}
      <div className="insp-group">
        <span className="insp-group-title">{t('inspector.bulk.exportManageTitle')}</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('inspector.bulk.exportGroupAria')}>
          {onExportSelectedStep && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-bulk-action="export-step"
              onClick={() => onExportSelectedStep(indices)}
            >
              <Icon name="download" small />
              {t('inspector.bulk.exportStepCount', { count })}
            </Button>
          )}
          {onExportSelectedStl && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-bulk-action="export-stl"
              onClick={() => onExportSelectedStl(indices)}
            >
              <Icon name="download" small />
              {t('inspector.bulk.exportStlCount', { count })}
            </Button>
          )}
          {onDeleteSelected && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              data-bulk-action="delete"
              disabled={anyLocked}
              title={anyLocked ? t('inspector.bulk.unlockBeforeDelete') : t('inspector.bulk.deleteAllTitle', { count })}
              onClick={onDeleteSelected}
            >
              <Icon name="delete" small />
              {t('inspector.bulk.deleteCount', { count })}
            </Button>
          )}
        </div>
      </div>

      {/* Selected Bodies List */}
      <details
        className="insp-accordion"
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        }}
      >
        <summary>{t('inspector.bulk.selectedBodiesCount', { count })}</summary>
        <div className="insp-accordion-body space-y-1">
          {indices.map(idx => {
            const body = bodies[idx];
            if (!body) return null;
            const locked = isBodyLocked(doc, body);
            const rawBodyLabel = formatBodyTopologyName(formatStudioBodyName(doc, body, bodies, locale), body, t('common.surface'));
            const localizedBodyLabel = formatTreeFeatureLabel(formatTreeBodyDisplayName(rawBodyLabel), locale);
            return (
              <Button
                key={body.key}
                type="button"
                variant="ghost"
                size="xs"
                className="w-full justify-between px-1.5 text-[11px]"
                onClick={() => setSelection({ faces: [], edges: [], bodies: [idx] })}
              >
                <span className="truncate">{localizedBodyLabel}</span>
                {locked && <Icon name="lock" small />}
              </Button>
            );
          })}
        </div>
      </details>
    </div>
  );
}
