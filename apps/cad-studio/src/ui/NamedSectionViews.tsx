import { useState } from 'react';
import { Scissors } from 'lucide-react';
import { MAX_SECTION_NAME_LENGTH, type SectionView } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { formatSectionViewSummary, getActiveLiveSectionAxis, savedPlaneToRuntime } from '../app/namedSectionViews';
import type { NamedSectionViewsController } from '../state/useNamedSectionViews';
import { planeAxis } from '../viewport/sectionView';
import { DockSection } from '../layout/DockSection';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';

const AXES = ['x', 'y', 'z'] as const;

function SectionViewEditorRow({
  view,
  sectionViews,
  onDone,
}: {
  view: SectionView;
  sectionViews: NamedSectionViewsController;
  onDone(): void;
}) {
  const t = useStudioT();
  const [nameDraft, setNameDraft] = useState(view.name);
  const firstPlane = savedPlaneToRuntime(view.planes[0]);
  const axisInfo = planeAxis(firstPlane);
  const initialPos = axisInfo ? axisInfo.at : firstPlane.offset;
  const [offsetDraft, setOffsetDraft] = useState(String(Math.round(initialPos * 1000) / 1000));

  const commitOffset = (raw: string) => {
    setOffsetDraft(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      sectionViews.editPlane(view.id, { at: parsed });
    }
  };

  return (
    <div className="mt-1.5 flex flex-col gap-1.5 rounded border border-border/70 bg-background/60 p-2" data-section-editor={view.id}>
      <div className="flex items-center gap-1">
        <Input
          aria-label={`Edit name of section ${view.name}`}
          className="h-[26px]! flex-1 px-1.5! text-xs!"
          value={nameDraft}
          maxLength={MAX_SECTION_NAME_LENGTH}
          onChange={e => setNameDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              if (sectionViews.editPlane(view.id, { name: nameDraft })) onDone();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onDone();
            }
          }}
        />
        <Button
          size="xs"
          variant="ghost"
          type="button"
          aria-label={`Save edits for ${view.name}`}
          disabled={!nameDraft.trim()}
          onClick={() => {
            if (sectionViews.editPlane(view.id, { name: nameDraft })) onDone();
          }}
        >
          {t('display.sectionSave')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {AXES.map(axis => {
          const on = axisInfo ? 'xyz'[axisInfo.k] === axis : false;
          return (
            <Button
              key={axis}
              size="xs"
              variant={on ? 'default' : 'outline'}
              type="button"
              aria-label={`Set ${view.name} axis ${axis.toUpperCase()}`}
              onClick={() => {
                sectionViews.editPlane(view.id, { axis });
              }}
            >
              {axis.toUpperCase()}
            </Button>
          );
        })}
        <Input
          aria-label={`Offset mm for ${view.name}`}
          type="number"
          step="any"
          className="h-[24px]! w-20 px-1.5! text-xs! [font-family:var(--mono)]"
          value={offsetDraft}
          onChange={e => commitOffset(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              commitOffset(e.currentTarget.value);
            }
          }}
        />
        <span className="text-xs text-muted-foreground">mm</span>
        <Button
          size="xs"
          variant="ghost"
          type="button"
          aria-label={`Flip ${view.name}`}
          title={t('display.sectionFlipTip')}
          onClick={() => sectionViews.editPlane(view.id, { flip: true })}
        >
          <Icon name="swap_horiz" small />
        </Button>
        <Button
          size="xs"
          variant={view.showHatch ? 'default' : 'ghost'}
          type="button"
          aria-label={`Hatch ${view.name}`}
          aria-pressed={!!view.showHatch}
          title={t('display.sectionHatchTip')}
          onClick={() => sectionViews.editPlane(view.id, { showHatch: !view.showHatch })}
        >
          <Icon name="texture" small />
        </Button>
      </div>
      {sectionViews.hasLiveSection && (
        <Button
          size="xs"
          variant="ghost"
          type="button"
          aria-label={`Update ${view.name} from current section`}
          onClick={() => sectionViews.updateFromCurrent(view.id)}
        >
          <Icon name="refresh" small />
          <span>{t('display.sectionUpdateFromLive')}</span>
        </Button>
      )}
    </div>
  );
}

/**
 * Flush collapsible Display Inspector section for Named Section Views (#180):
 * Matches `PreviewSection` (`DockSection` border-b flush layout), exposes 1-click X/Y/Z quick cuts,
 * custom name save, inline empty/disabled guidance, and 100% EN/KO i18n.
 */
export function NamedSectionViews({
  sectionViews,
}: {
  sectionViews: NamedSectionViewsController;
}) {
  const t = useStudioT();
  const [name, setName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const activeLiveAxis = sectionViews.hasLiveSection
    ? (sectionViews.activeLiveAxis ?? getActiveLiveSectionAxis(sectionViews.liveSection))
    : null;

  const handleSave = () => {
    const label = name.trim();
    if (!label) {
      setProblem(t('display.sectionNeedName'));
      return;
    }
    if (sectionViews.save(label, { activate: true })) {
      setName('');
      setProblem(null);
    } else {
      setProblem(t('display.sectionSaveError'));
    }
  };

  const handleQuickCut = (axis: 'x' | 'y' | 'z') => {
    if (sectionViews.quickCut) {
      if (sectionViews.quickCut(axis)) {
        setProblem(null);
      } else {
        setProblem(t('display.sectionSaveError'));
      }
      return;
    }
    // Fallback for lightweight mocks that omit quickCut
    setProblem(null);
  };

  const clearAction = (sectionViews.activeIds.length > 0 || sectionViews.hasLiveSection) ? (
    <Button
      size="xs"
      variant="ghost"
      type="button"
      aria-label={t('display.sectionClearAria')}
      onClick={() => {
        sectionViews.deactivateAll();
        setProblem(null);
      }}
    >
      {t('display.sectionClear')}
    </Button>
  ) : undefined;

  return (
    <DockSection
      id="section-views"
      title={t('display.sectionViewsTitle')}
      summary={sectionViews.views.length > 0 ? String(sectionViews.views.length) : undefined}
      actions={clearAction}
    >
      <div className="flex flex-col gap-2" data-display-section-views="true">
        {/* 1-Click Quick Axis Cuts (X / Y / Z) — activates live cut without duplicating saved entries */}
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground shrink-0">
            <Scissors className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('display.sectionQuickCut')}</span>
          </span>
          <div className="grid flex-1 grid-cols-3 gap-1">
            {AXES.map(axis => {
              const isActive = activeLiveAxis === axis;
              return (
                <Button
                  key={axis}
                  size="xs"
                  variant={isActive ? 'default' : 'outline'}
                  type="button"
                  className="h-7 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  disabled={!!sectionViews.disabledReason}
                  aria-pressed={isActive}
                  data-section-quick-axis={axis}
                  data-section-quick-active={isActive ? 'true' : 'false'}
                  aria-label={t('display.sectionQuickCutAria', { axis: axis.toUpperCase() })}
                  onClick={e => {
                    e.currentTarget.blur();
                    handleQuickCut(axis);
                  }}
                >
                  {axis.toUpperCase()}
                </Button>
              );
            })}
          </div>
        </div>

        {/* Custom Named Section View Input + Add / Save Cut */}
        <div className="flex items-center gap-1.5">
          <Input
            aria-label={t('display.sectionNameAria')}
            placeholder={t('display.sectionNamePlaceholder')}
            className="h-7! flex-1 text-xs!"
            value={name}
            maxLength={MAX_SECTION_NAME_LENGTH}
            disabled={!sectionViews.canCreate}
            onChange={e => {
              setName(e.target.value);
              setProblem(null);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                handleSave();
              }
            }}
          />
          <Button
            size="xs"
            variant="default"
            type="button"
            className="h-7 px-2.5 text-xs"
            aria-label={sectionViews.hasLiveSection ? t('display.sectionSaveCut') : t('display.sectionAdd')}
            disabled={!sectionViews.canCreate || !name.trim()}
            onClick={() => handleSave()}
          >
            {sectionViews.hasLiveSection ? t('display.sectionSaveCut') : t('display.sectionAdd')}
          </Button>
        </div>

        {sectionViews.views.length > 0 ? (
          <div className="flex flex-col gap-1" role="list" aria-label={t('display.sectionViewsTitle')}>
            {sectionViews.views.map(view => {
              const summary = formatSectionViewSummary(view, sectionViews.liveSection, sectionViews.activeIds.length);
              const isEditing = editingId === view.id;
              return (
                <div key={view.id} role="listitem" className="rounded-md border border-border/60 bg-muted/20 px-1.5 py-1">
                  <div className="flex items-center gap-1.5">
                    <Checkbox
                      checked={!!view.active}
                      disabled={!!sectionViews.disabledReason}
                      aria-label={`Toggle inspector section view ${view.name}`}
                      onCheckedChange={() => {
                        sectionViews.toggle(view.id);
                        setProblem(null);
                      }}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-auto min-w-0 flex-1 justify-between gap-1 px-1 py-0.5 text-left text-xs font-normal"
                      disabled={!!sectionViews.disabledReason}
                      aria-label={`Activate inspector section view ${view.name}`}
                      onClick={() => {
                        sectionViews.activate(view.id);
                        setProblem(null);
                      }}
                    >
                      <span className={'truncate ' + (view.active ? 'font-semibold text-[var(--studio-accent-text)]' : 'text-foreground')}>
                        {view.name}
                      </span>
                      <span className="shrink-0 text-[11px] text-muted-foreground [font-family:var(--mono)]">{summary}</span>
                    </Button>
                    <Button
                      size="xs"
                      variant={isEditing ? 'default' : 'ghost'}
                      type="button"
                      aria-label={`Edit section view ${view.name}`}
                      title={t('display.sectionEditTip')}
                      disabled={!!sectionViews.disabledReason}
                      onClick={() => setEditingId(isEditing ? null : view.id)}
                    >
                      <Icon name="edit" small />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      type="button"
                      aria-label={`Delete inspector section view ${view.name}`}
                      title={t('display.sectionDeleteTip')}
                      disabled={!!sectionViews.disabledReason}
                      onClick={() => {
                        if (isEditing) setEditingId(null);
                        sectionViews.remove(view.id);
                        setProblem(null);
                      }}
                    >
                      <Icon name="close" small />
                    </Button>
                  </div>
                  {isEditing && (
                    <SectionViewEditorRow
                      key={view.id}
                      view={view}
                      sectionViews={sectionViews}
                      onDone={() => setEditingId(null)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="m-0 text-xs leading-snug text-muted-foreground" data-section-views-hint="true">
            {sectionViews.disabledReason
              ? sectionViews.disabledReason
              : sectionViews.canCreate
                ? t('display.sectionEmptyHint')
                : t('display.sectionNoBodyHint')}
          </p>
        )}

        {sectionViews.views.length > 0 && sectionViews.disabledReason && (
          <p className="m-0 text-xs text-muted-foreground">{sectionViews.disabledReason}</p>
        )}
        {problem && (
          <p role="status" className="m-0 text-xs text-amber-400">{problem}</p>
        )}
      </div>
    </DockSection>
  );
}
