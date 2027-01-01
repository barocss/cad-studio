import { Profiler, useCallback, useMemo, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import type { Mate, Problem } from '@barocss/cad-model/assembly';
import { featureLabel } from '@barocss/cad-model/doc';
import { bodyName, selectedBodies } from '@barocss/cad-model/app';
import { constructionPlaneIndices } from '@barocss/cad-model/engine';
import { SearchInput } from '@/components/ui/search-input';
import { ToolIconButton } from '@/components/ui/tool-button';
import { TreeFolderHeader } from '@/components/ui/tree-row';
import { BODY_REVEAL_SCOPE } from '../app/bodyBrowserReveal';
import {
  applyBulkBodyLock,
  applyBulkBodyVisibility,
  summarizeMultiBodySelection,
} from '../app/multiBodyActions';
import { emptySel, NO_CUTS, NO_INSTANCES } from '../app/studioConstants';
import type { useBrowserActions } from '../app/useBrowserActions';
import { onBlockRender } from '../devRenders';
import { renderBodyTreeRow, useBodyRowRenderers, type BodyBrowserRows } from './BodyBrowserRows';
import { BodySelectionQuery } from './BodySelectionQuery';
import { SavedBodySelections } from './SavedBodySelections';
import { ConstructionPlaneRow, DirectRow, SkeletonRow, SketchRow, resolveTreeSketchMultiSelection, type DirectBrowserRows, type SkeletonBrowserRows, type SketchBrowserRows } from './BrowserGeometryRows';
import { CutRow, type OutlinerCuts } from './OutlinerCuts';
import { CanvasesHead, CanvasRow } from './OutlinerCanvases';
import { buildDisambiguatedInstanceNameMap } from '../assembly/instanceDisplayLabels';
import { renderInstanceTreeRow, useInstanceRowState, type OutlinerInstances } from './OutlinerInstances';
import { SectionViewAddRow, SectionViewRow, SectionViewsHead, useSectionViewsUi } from './OutlinerSectionViews';
import { ModelTree } from './modelTree/ModelTree';
import { flattenModelTree, type ModelTreeRow, type ModelTreeSection } from './modelTree/modelTreeModel';
import type { NamedSectionViewsController } from '../state/useNamedSectionViews';
import type { ReferenceCanvasesController } from '../state/useReferenceCanvases';
import type { PinnedMeasureDimension } from '../app/pinnedMeasureDimensions';
import { iconFor } from './featureIcon';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { Icon } from './atoms';
import { resolveBrowserBodyReadout } from './studioBodyReadout';
import { measureQuantityText } from './quantityText';

export interface BrowserPinnedMeasuresProps {
  readonly items: readonly PinnedMeasureDimension[];
  readonly onInspect: (id: string) => void;
  readonly onToggleHidden: (id: string) => void;
  readonly onDelete: (id: string) => void;
}

interface ModelBrowserProps {
  ref: Ref<HTMLElement>;
  embedded?: boolean;
  model: ComponentProps<typeof BodyBrowserRows>['model'] & {
    generation: number;
    renderedInstanceBodyCount?: number;
    instancesBusy?: boolean;
  };
  state: {
    open: boolean;
    toggle(): void;
    blocked: string | null;
    onCollapse(): void;
    selectedOriginPlane?: PlaneKind | null;
    onSelectOriginPlane?: (plane: PlaneKind | null) => void;
    hiddenOriginPlanes?: Readonly<Record<string, boolean>>;
    onToggleOriginPlaneVisibility?: (key: string) => void;
  };
  actions: Pick<ReturnType<typeof useBrowserActions>, 'reveal' | 'queryOwner' | 'selectQueryMatches' | 'isolationAction'>;
  geometry: {
    bodies: Pick<ComponentProps<typeof BodyBrowserRows>, 'selection' | 'rows' | 'changes'>;
    planes?: {
      readonly hidden?: ReadonlySet<number>;
      readonly onToggleHidden?: (index: number) => void;
    };
    sketches: ComponentProps<typeof SketchBrowserRows>;
    skeletons?: ComponentProps<typeof SkeletonBrowserRows>;
    instances: Pick<ComponentProps<typeof OutlinerInstances>, 'selection' | 'edit' | 'dofFreedom' | 'dofProblems' | 'dofMates' | 'onPick' | 'onEdit' | 'onEditInPlace' | 'onToggleHidden' | 'onToggleGhost' | 'onContextMenu'>;
    mates?: {
      readonly items: readonly Mate[];
      readonly selected: string | null;
      readonly problems?: readonly Problem[];
      readonly onSelect: (id: string | null) => void;
      readonly onDelete: (id: string) => void;
    };
    cuts: Pick<ComponentProps<typeof OutlinerCuts>, 'editing' | 'onEdit' | 'onDelete'>;
    direct: Omit<ComponentProps<typeof DirectBrowserRows>, 'doc'>;
    locked: boolean;
  };
  sectionViews?: NamedSectionViewsController;
  referenceCanvases?: ReferenceCanvasesController;
  pinnedMeasures?: BrowserPinnedMeasuresProps;
  children?: ReactNode;
}

const ORIGIN_PLANES: readonly { readonly key: 'tree.originPlaneXY' | 'tree.originPlaneXZ' | 'tree.originPlaneYZ'; readonly kind: PlaneKind }[] = [
  { key: 'tree.originPlaneXY', kind: 'xy' },
  { key: 'tree.originPlaneXZ', kind: 'xz' },
  { key: 'tree.originPlaneYZ', kind: 'yz' },
] as const;

export function ModelBrowser({ ref, embedded = false, model, state, actions, geometry, sectionViews, referenceCanvases, pinnedMeasures, children }: ModelBrowserProps) {
  const t = useStudioT();
  const [featureQuery, setFeatureQuery] = useState('');
  const [originOpen, setOriginOpen] = useState(true);
  const [measurementsOpen, setMeasurementsOpen] = useState(true);
  const [localHiddenOriginPlanes, setLocalHiddenOriginPlanes] = useState<Readonly<Record<string, boolean>>>({
    'tree.originPlaneXZ': true,
    'tree.originPlaneYZ': true,
  });
  const hiddenOriginPlanes = state.hiddenOriginPlanes ?? localHiddenOriginPlanes;
  const toggleOriginPlaneHidden = (key: string) => {
    if (state.onToggleOriginPlaneVisibility) {
      state.onToggleOriginPlaneVisibility(key);
    } else {
      setLocalHiddenOriginPlanes(prev => ({ ...prev, [key]: !prev[key] }));
    }
  };
  const { doc, bodies, generation, fresh, busy, renderedInstanceBodyCount, instancesBusy } = model;
  const { open, toggle, blocked, onCollapse } = state;
  const { reveal, queryOwner, selectQueryMatches, isolationAction } = actions;
  const readout = resolveBrowserBodyReadout({
    rootBodyCount: bodies.length,
    instanceCount: doc.instances?.length ?? 0,
    renderedInstanceBodyCount,
    fresh,
    busy,
    instancesBusy,
  });
  const count = readout.count;
  const selectedBodyIndices = selectedBodies(geometry.bodies.selection);
  const multiBodySummary = fresh && selectedBodyIndices.length > 1
    ? summarizeMultiBodySelection(doc, bodies, selectedBodyIndices, 'al6061')
    : null;

  const originTree = !featureQuery.trim() ? (
    <div className="browser-origin-group" data-browser-origin="true">
      <TreeFolderHeader
        className="browser-section-toggle"
        expanded={originOpen}
        onToggle={() => setOriginOpen(v => !v)}
        title={<span>{t('tree.origin')}</span>}
      />
      {originOpen && (
        <div className="browser-origin-items">
          {ORIGIN_PLANES.map(({ key, kind }) => {
            const isHidden = !!hiddenOriginPlanes[key];
            const isSelected = state.selectedOriginPlane === kind;
            return (
              <div
                key={key}
                role="treeitem"
                aria-selected={isSelected}
                data-origin-plane={kind}
                className={'browser-origin-row' + (isHidden ? ' is-hidden' : '') + (isSelected ? ' is-selected bg-primary/15 text-foreground' : '')}
                onClick={() => {
                  if (state.onSelectOriginPlane) {
                    state.onSelectOriginPlane(isSelected ? null : kind);
                  } else {
                    toggleOriginPlaneHidden(key);
                  }
                }}
              >
                <span className="tree-indent-dot" aria-hidden="true" />
                <Icon name="cad-plane" small className="browser-origin-plane-icon" />
                <span className="browser-origin-label">{t(key)}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={isHidden ? t('tree.row.showNamed', { name: t(key) }) : t('tree.row.hideNamed', { name: t(key) })}
                  title={isHidden ? t('tree.row.showNamed', { name: t(key) }) : t('tree.row.hideNamed', { name: t(key) })}
                  aria-pressed={!isHidden}
                  className="ml-auto inline-flex items-center"
                  onClick={e => {
                    e.stopPropagation();
                    toggleOriginPlaneHidden(key);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleOriginPlaneHidden(key);
                    }
                  }}
                >
                  <Icon name={isHidden ? 'visibility_off' : 'visibility'} small className="browser-origin-eye" />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  ) : null;

  const searchBar = (
    <div className="browser-search-wrap" data-browser-search="true">
      <SearchInput
        value={featureQuery}
        onChange={e => setFeatureQuery(e.target.value)}
        onClear={() => setFeatureQuery('')}
        placeholder={t('leftNav.searchFeaturesPlaceholder')}
        aria-label={t('leftNav.searchFeaturesPlaceholder')}
        wrapperClassName="browser-search-input h-7 rounded-[6px]"
      />
    </div>
  );

  const measurementsTree = !featureQuery.trim() && pinnedMeasures && pinnedMeasures.items.length > 0 ? (
    <div className="browser-origin-group" data-browser-measurements-section="true">
      <TreeFolderHeader
        className="browser-section-toggle"
        expanded={measurementsOpen}
        onToggle={() => setMeasurementsOpen(v => !v)}
        title={<span>{t('tree.measurements')}</span>}
        count={pinnedMeasures.items.length}
      />
      {measurementsOpen && (
        <div className="browser-origin-items">
          {pinnedMeasures.items.map(item => {
            const isHidden = Boolean(item.hidden);
            const kind = item.kind ?? 'distance';
            const typeLabel = kind === 'diameter'
              ? t('measure.typeDiameter')
              : kind === 'edge-length'
              ? t('measure.typeEdgeLength')
              : t('measure.typeDistance');
            const valueText = kind === 'diameter'
              ? `Ø ${measureQuantityText(item.valueMm, 2)} mm`
              : kind === 'edge-length'
              ? `L ${measureQuantityText(item.valueMm, 2)} mm`
              : `${item.approximate ? '≈' : ''}${measureQuantityText(item.valueMm, 2)} mm`;
            const rowLabel = item.expression
              ? `=${item.expression} · ${valueText}`
              : `${typeLabel} · ${valueText}`;
            return (
              <div
                key={item.id}
                className={'browser-origin-row' + (isHidden ? ' is-hidden' : '')}
                data-browser-measure-row={item.id}
                role="button"
                tabIndex={0}
                title={t('tree.measurementOpenAria')}
                onClick={() => pinnedMeasures.onInspect(item.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    pinnedMeasures.onInspect(item.id);
                  }
                }}
              >
                <span className="tree-indent-dot" aria-hidden="true" />
                <Icon name="straighten" small className="browser-origin-plane-icon" />
                <span className="browser-origin-label truncate">{rowLabel}</span>
                <span className="ml-auto inline-flex items-center gap-0.5 shrink-0">
                  <ToolIconButton
                    size="tiny"
                    data-browser-measure-eye={item.id}
                    aria-label={isHidden ? t('tree.measurementShowAria') : t('tree.measurementHideAria')}
                    title={isHidden ? t('tree.measurementShowAria') : t('tree.measurementHideAria')}
                    onClick={e => {
                      e.stopPropagation();
                      pinnedMeasures.onToggleHidden(item.id);
                    }}
                  >
                    <Icon name={isHidden ? 'visibility_off' : 'visibility'} small />
                  </ToolIconButton>
                  <ToolIconButton
                    size="tiny"
                    data-browser-measure-delete={item.id}
                    aria-label={t('tree.measurementDeleteAria')}
                    title={t('tree.measurementDeleteAria')}
                    onClick={e => {
                      e.stopPropagation();
                      pinnedMeasures.onDelete(item.id);
                    }}
                  >
                    <Icon name="close" small />
                  </ToolIconButton>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  ) : null;

  const bodyRows = (
    <>
      {searchBar}
      {originTree}
      {measurementsTree}
      {multiBodySummary && multiBodySummary.count > 1 && (
        <div
          className="mx-1.5 mb-1 flex items-center justify-between gap-1.5 rounded-[5px] border border-[var(--line-soft)] bg-[var(--bg-soft)]/70 px-2 py-0.5 text-[11px]"
          data-tree-multiselect-bar
          role="toolbar"
          aria-label={t('tree.bulkToolbarAria')}
        >
          <span className="font-semibold text-[var(--fg)] truncate">
            {t('tree.selectedCount', { count: multiBodySummary.count })}
          </span>
          <span className="inline-flex items-center gap-0.5 shrink-0">
            <ToolIconButton
              size="tiny"
              data-tree-bulk="visibility"
              aria-label={multiBodySummary.allHidden ? t('tree.bulkShowSelected') : t('tree.bulkHideSelected')}
              title={multiBodySummary.allHidden ? t('tree.bulkShowSelected') : t('tree.bulkHideSelected')}
              onClick={() => {
                const nextHidden = !multiBodySummary.allHidden;
                if (!geometry.bodies.changes.commitVisibility(applyBulkBodyVisibility(doc, bodies, multiBodySummary.indices, nextHidden))) return;
                if (nextHidden) geometry.bodies.changes.setSelection(emptySel);
              }}
            >
              <Icon name={multiBodySummary.allHidden ? 'visibility' : 'visibility_off'} small />
            </ToolIconButton>
            <ToolIconButton
              size="tiny"
              data-tree-bulk="lock"
              aria-label={multiBodySummary.allLocked ? t('tree.bulkUnlockSelected') : t('tree.bulkLockSelected')}
              title={multiBodySummary.allLocked ? t('tree.bulkUnlockSelected') : t('tree.bulkLockSelected')}
              onClick={() => {
                geometry.bodies.changes.commit(applyBulkBodyLock(doc, bodies, multiBodySummary.indices, !multiBodySummary.allLocked));
              }}
            >
              <Icon name={multiBodySummary.allLocked ? 'lock_open' : 'lock'} small />
            </ToolIconButton>
            {geometry.bodies.changes.deleteSelection && (
              <ToolIconButton
                size="tiny"
                data-tree-bulk="delete"
                disabled={multiBodySummary.anyLocked}
                aria-label={t('tree.bulkDeleteAria', { count: multiBodySummary.count })}
                title={multiBodySummary.anyLocked ? t('tree.bulkUnlockBeforeDelete') : t('tree.bulkDeleteSelected')}
                onClick={() => geometry.bodies.changes.deleteSelection?.()}
              >
                <Icon name="delete" small />
              </ToolIconButton>
            )}
          </span>
        </div>
      )}
      <ModelTreeRows
        key={`model-tree:${generation}`}
        model={model}
        reveal={reveal}
        isolationAction={isolationAction}
        geometry={geometry}
        sectionViews={sectionViews}
        referenceCanvases={referenceCanvases}
        label={embedded ? 'Model tree' : 'Browser'}
        hideBodiesHead={false}
        filterQuery={featureQuery}
      />
      <div className="ol-tools-footer">
        <BodySelectionQuery key={generation} doc={doc} bodies={bodies} owner={queryOwner} blocked={blocked} onSelect={selectQueryMatches} />
        <SavedBodySelections
          doc={doc}
          bodies={bodies}
          selectedBodyIndices={geometry.bodies.selection.bodies}
          owner={queryOwner}
          blocked={blocked}
          onSelect={selectQueryMatches}
          onCommit={geometry.bodies.changes.commit}
        />
      </div>
      {children}
    </>
  );

  if (embedded) {
    return (
      <Profiler id="outliner" onRender={onBlockRender}>
        <section ref={ref} className="left-tree-panel" aria-label={t('mb.treeAria')}>
          <div className="card-title">
            <span className="inline-flex items-center gap-1.5">
              <span>{t('tree.bodies')}</span>
              <span className="left-nav-badge" aria-busy={!readout.fresh}>{readout.fresh ? `${count}` : readout.busy ? '…' : t('tree.stale')}</span>
            </span>
            <ToolIconButton size="tiny" aria-label={t('mb.showSelTreeAria')} title={blocked ?? BODY_REVEAL_SCOPE}
              onPointerDown={reveal.pointerDown} onClick={reveal.reveal}><Icon name="search" small /></ToolIconButton>
          </div>
          {reveal.feedback && <div role="status" className="small muted" aria-label={t('mb.findSelTreeAria')}>{reveal.feedback}</div>}
          {bodyRows}
        </section>
      </Profiler>
    );
  }
  return <Profiler id="outliner" onRender={onBlockRender}>
    <aside ref={ref} className={'card outliner' + (open ? '' : ' closed')} aria-label={t('mb.browserAria')}>
      <div className="card-title">BROWSER <span className="muted" aria-busy={!readout.fresh}>{readout.scopeLabel} · {readout.fresh ? `${count} bod${count === 1 ? 'y' : 'ies'}` : readout.busy ? 'evaluating…' : 'not up to date'}</span>
        <ToolIconButton size="tiny" aria-label={t('mb.showSelBrowserAria')} title={blocked ?? BODY_REVEAL_SCOPE}
          onPointerDown={reveal.pointerDown} onClick={reveal.reveal}><Icon name="search" small /></ToolIconButton>
        <ToolIconButton data-reference-return size="tiny" aria-label={open ? 'Collapse the browser' : 'Expand the browser'} onClick={() => {
          if (open) onCollapse();
          toggle();
        }}><Icon name={open ? 'left_panel_close' : 'left_panel_open'} small /></ToolIconButton>
      </div>
      {reveal.feedback && <div role="status" className="small muted" aria-label={t('mb.findSelBrowserAria')}>{reveal.feedback}</div>}
      {open && bodyRows}
    </aside>
  </Profiler>;
}

const NO_SKELETONS: readonly never[] = [];
const NO_DIRECT: readonly never[] = [];
const NO_MATES: readonly Mate[] = [];
const HEAD_LABEL_KEYS: Record<Exclude<ModelTreeSection, 'sections' | 'canvases' | 'instances' | 'mates' | 'cuts'>, StudioMessageKey> = {
  bodies: 'tree.bodiesSection',
  planes: 'tree.planes',
  sketches: 'tree.sketches',
  curves: 'tree.curves',
  skeletons: 'tree.skeletons',
  direct: 'tree.direct',
};

function mateKindI18nKey(kind: Mate['kind']): StudioMessageKey {
  switch (kind) {
    case 'coincident': return 'mate.kind.coincident';
    case 'concentric': return 'mate.kind.concentric';
    case 'distance': return 'mate.kind.distance';
    case 'angle': return 'mate.kind.angle';
    case 'tangent': return 'mate.kind.tangent';
    case 'ball': return 'mate.kind.ball';
    case 'universal': return 'mate.kind.universal';
    case 'cylindrical': return 'mate.kind.cylindrical';
    case 'gear': return 'mate.kind.gear';
    case 'rack-pinion': return 'mate.kind.rack-pinion';
    case 'lock': return 'mate.kind.lock';
    default: return 'mate.kind.coincident';
  }
}

function sectionOfTreeRow(row: ModelTreeRow): ModelTreeSection | null {
  switch (row.data.kind) {
    case 'head': return null;
    case 'body-group':
    case 'body':
    case 'body-step': return 'bodies';
    case 'plane': return 'planes';
    case 'sketch': return 'sketches';
    case 'projected-curve': return 'curves';
    case 'skeleton': return 'skeletons';
    case 'instance':
    case 'instance-nested':
    case 'instance-bearing': return 'instances';
    case 'mate': return 'mates';
    case 'cut': return 'cuts';
    case 'direct': return 'direct';
    case 'section-add':
    case 'section-view': return 'sections';
    case 'canvas': return 'canvases';
  }
}

function ModelTreeRows({ model, reveal, isolationAction, geometry, sectionViews, referenceCanvases, label, hideBodiesHead = false, filterQuery = '' }: Pick<ModelBrowserProps, 'model' | 'geometry' | 'sectionViews' | 'referenceCanvases'> & {
  reveal: ModelBrowserProps['actions']['reveal'];
  isolationAction: ModelBrowserProps['actions']['isolationAction'];
  label: string;
  hideBodiesHead?: boolean;
  filterQuery?: string;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const { doc, bodies, fresh } = model;
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<ModelTreeSection>>(() => new Set());
  const toggleSection = useCallback((sec: ModelTreeSection) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(sec)) next.delete(sec);
      else next.add(sec);
      return next;
    });
  }, []);

  const body = useBodyRowRenderers({ model, registerBodyRow: reveal.register, ...geometry.bodies });
  const instances = doc.instances ?? NO_INSTANCES, cuts = doc.assemblyCuts ?? NO_CUTS;
  const mates = geometry.mates?.items ?? NO_MATES;
  const mateProblemIds = useMemo(() => new Set((geometry.mates?.problems ?? []).map(p => p.mate)), [geometry.mates?.problems]);
  const instanceNameById = useMemo(
    () => buildDisambiguatedInstanceNameMap(instances, t('assemble.instance.unnamedPart')),
    [instances, t],
  );
  const instanceSelection = geometry.instances.selection;
  const instanceState = useInstanceRowState(instanceSelection);
  const sectionUi = useSectionViewsUi(sectionViews);
  const planes = useMemo(() => constructionPlaneIndices(doc.nodes), [doc.nodes]);
  const projectedCurves = useMemo(
    () => doc.nodes.flatMap((n, idx) => (n.kind === 'project-curve' ? [idx] : [])),
    [doc.nodes],
  );
  const skeletons = geometry.skeletons?.items ?? NO_SKELETONS;
  const direct = doc.direct?.objects ?? NO_DIRECT;
  const sketchReaders = useMemo(() => new Set(geometry.sketches.highlightedIndices ?? []), [geometry.sketches.highlightedIndices]);
  const sketchAnchorRef = useRef<number | null>(null);
  const views = sectionViews?.views;
  const rows = useMemo(() => flattenModelTree({
    bodies, fresh, expandedBodies: body.expandedSet, bodySteps: body.stepsOf,
    bodyGroupOf: body.groupOf, collapsedBodyGroups: body.collapsedGroups,
    planes, sketches: geometry.sketches.indices, projectedCurves, skeletons,
    instances, openPaths: reveal.openPaths, singleSelectedInstance: instanceState.singleSelectedId,
    mates, cuts, direct, sectionViews: views && { views, adding: sectionUi.adding }, canvases: referenceCanvases?.canvases,
  }), [bodies, fresh, body.expandedSet, body.stepsOf, body.groupOf, body.collapsedGroups, planes, geometry.sketches.indices, projectedCurves, skeletons, instances, reveal.openPaths,
    instanceState.singleSelectedId, mates, cuts, direct, views, sectionUi.adding, referenceCanvases?.canvases]);

  const sectionCountOf = (sec: ModelTreeSection): number | undefined => {
    switch (sec) {
      case 'bodies': return bodies.length;
      case 'planes': return planes.length;
      case 'sketches': return geometry.sketches.indices.length;
      case 'curves': return projectedCurves.length;
      case 'skeletons': return skeletons.length;
      case 'direct': return direct.length;
      case 'instances': return instances.length;
      case 'mates': return mates.length;
      case 'cuts': return cuts.length;
      default: return undefined;
    }
  };

  const instanceProps = { instances, disambiguatedNames: instanceNameById, locked: geometry.locked, iconFor, open: reveal.openPaths, onToggle: reveal.togglePath, registerRow: reveal.registerInstance,
    isolationAction, ...geometry.instances };
  const renderRow = (row: ModelTreeRow): ReactNode => {
    const { data } = row;
    switch (data.kind) {
      case 'head': {
        const isExpanded = !collapsedSections.has(data.section);
        switch (data.section) {
          case 'bodies':
            return hideBodiesHead ? null : (
              <TreeFolderHeader
                className="browser-section-toggle"
                expanded={isExpanded}
                onToggle={() => toggleSection('bodies')}
                title={<div className="ol-head">{t(HEAD_LABEL_KEYS.bodies)}</div>}
                count={sectionCountOf('bodies')}
              />
            );
          case 'instances':
            return (
              <TreeFolderHeader
                className="browser-section-toggle"
                expanded={isExpanded}
                onToggle={() => toggleSection('instances')}
                title={<div className="ol-head">{t('tree.instances')}</div>}
                count={data.count}
              />
            );
          case 'mates':
            return (
              <TreeFolderHeader
                className="browser-section-toggle"
                expanded={isExpanded}
                onToggle={() => toggleSection('mates')}
                title={<div className="ol-head">{t('tree.mates')} <span className="muted sr-only">{data.count}</span></div>}
                count={data.count}
              />
            );
          case 'cuts':
            return (
              <TreeFolderHeader
                className="browser-section-toggle"
                expanded={isExpanded}
                onToggle={() => toggleSection('cuts')}
                title={<div className="ol-head">{t('tree.cuts')} <span className="muted sr-only">{data.count}</span></div>}
                count={data.count}
              />
            );
          case 'sections': return sectionViews && (sectionViews.views.length > 0 || sectionUi.adding) ? <SectionViewsHead sectionViews={sectionViews} locked={geometry.locked} ui={sectionUi} /> : null;
          case 'canvases': return referenceCanvases && referenceCanvases.canvases.length > 0 ? <CanvasesHead controller={referenceCanvases} locked={geometry.locked} /> : null;
          default:
            return (
              <TreeFolderHeader
                className="browser-section-toggle"
                expanded={isExpanded}
                onToggle={() => toggleSection(data.section)}
                title={<div className="ol-head">{t(HEAD_LABEL_KEYS[data.section])}</div>}
                count={sectionCountOf(data.section)}
              />
            );
        }
      }
      case 'body-group': case 'body': case 'body-step': return renderBodyTreeRow(body, row);
      case 'plane': return <ConstructionPlaneRow doc={doc} index={data.node} editNode={geometry.bodies.rows.editNode} locked={geometry.locked}
        hidden={Boolean(geometry.planes?.hidden?.has(data.node))}
        onToggleHidden={geometry.planes?.onToggleHidden}
        onEdit={(index, event) => geometry.bodies.changes.editFeature(index, -1, event)} onContextMenu={geometry.bodies.changes.openStepMenu} />;
      case 'sketch': return <SketchRow
        doc={doc}
        index={data.node}
        selected={geometry.sketches.selected}
        readers={sketchReaders}
        onPick={(index, additive) => {
          sketchAnchorRef.current = index;
          geometry.bodies.changes.clearEditNode?.();
          geometry.sketches.onPick(index, additive);
        }}
        onShiftRangePick={geometry.sketches.onSelectRange ? (index, toggleKey) => {
          const next = resolveTreeSketchMultiSelection(
            geometry.sketches.indices,
            geometry.sketches.selected ?? [],
            index,
            sketchAnchorRef.current,
            { shiftKey: true, toggleKey },
          );
          geometry.bodies.changes.clearEditNode?.();
          geometry.sketches.onSelectRange!(next);
        } : undefined}
        onEdit={geometry.sketches.onEdit}
        onToggleSuppress={geometry.sketches.onToggleSuppress}
        onContextMenu={geometry.sketches.onContextMenu}
        onDelete={geometry.sketches.onDelete}
      />;
      case 'projected-curve': {
        const curveNode = doc.nodes[data.node];
        if (!curveNode) return null;
        const rawLabel = featureLabel(curveNode, data.node, doc.nodes);
        const curveLabel = formatTreeFeatureLabel(rawLabel, locale);
        const projId = `proj:${curveNode.id}`;
        const isSelected = geometry.bodies.rows.editNode === data.node || geometry.direct.selected.includes(projId);
        return (
          <div
            className={'ol-row' + (isSelected ? ' sel' : '') + (curveNode.suppressed ? ' suppressed' : '')}
            data-projected-curve-node={data.node}
            onContextMenu={event => {
              if (!geometry.bodies.changes.openStepMenu) return;
              event.preventDefault();
              event.stopPropagation();
              geometry.bodies.changes.openStepMenu(event, data.node);
            }}
          >
            <button
              type="button"
              className="ol-main"
              onClick={event => {
                if (!geometry.locked) {
                  geometry.direct.actions.selectGeometry([projId]);
                }
                geometry.bodies.changes.editFeature(data.node, -1, event);
              }}
            >
              <Icon name="cad-project-curve" small />
              <span className="ol-label">{curveLabel}</span>
            </button>
          </div>
        );
      }
      case 'skeleton': return geometry.skeletons ? <SkeletonRow item={skeletons[data.itemIndex]} selected={geometry.skeletons.selected} onPick={geometry.skeletons.onPick}
        onToggleHidden={geometry.skeletons.onToggleHidden} onEdit={geometry.skeletons.onEdit} onContextMenu={geometry.skeletons.onContextMenu ?? geometry.bodies.changes.openStepMenu} onDelete={geometry.skeletons.onDelete} /> : null;
      case 'instance': case 'instance-nested': case 'instance-bearing': return renderInstanceTreeRow(instanceProps, instanceState, row);
      case 'mate': {
        const mate = mates[data.mateIndex];
        if (!mate || !geometry.mates) return null;
        const isSelected = geometry.mates.selected === mate.id;
        const hasProblem = mateProblemIds.has(mate.id);
        const hostA = mate.a.part.split('/')[0];
        const hostB = mate.b.part.split('/')[0];
        const nameA = instanceNameById.get(hostA) ?? hostA;
        const nameB = instanceNameById.get(hostB) ?? hostB;
        const kindLabel = t(mateKindI18nKey(mate.kind));
        const labelText = `${kindLabel} (${nameA} ↔ ${nameB})`;
        return (
          <div
            className={'ol-row' + (isSelected ? ' sel' : '')}
            data-browser-mate-id={mate.id}
            data-tree-status={hasProblem ? 'failed' : 'ok'}
          >
            <button
              type="button"
              className={'ol' + (isSelected ? ' sel' : '')}
              title={labelText}
              disabled={geometry.locked}
              onClick={() => geometry.mates!.onSelect(isSelected ? null : mate.id)}
            >
              <Icon name="link" small />
              <span className="ol-label">{labelText}</span>
            </button>
            {hasProblem && <span className="mr-1 shrink-0 text-[10px] font-semibold text-destructive" aria-label={t('mb.mateConflictAria')}>!</span>}
            {!geometry.locked && (
              <button
                type="button"
                className="ol-eye"
                aria-label={`${t('tree.ctx.delete')} ${labelText}`}
                title={t('tree.ctx.delete')}
                data-browser-mate-delete={mate.id}
                onClick={event => {
                  event.stopPropagation();
                  geometry.mates!.onDelete(mate.id);
                }}
              >
                <Icon name="delete" small />
              </button>
            )}
          </div>
        );
      }
      case 'cut': return <CutRow cut={cuts[data.cutIndex]} instances={instances} locked={geometry.locked} {...geometry.cuts} />;
      case 'direct': return <DirectRow doc={doc} object={direct[data.objectIndex]} {...geometry.direct} />;
      case 'section-add': return sectionViews ? <SectionViewAddRow sectionViews={sectionViews} locked={geometry.locked} ui={sectionUi} /> : null;
      case 'section-view': return sectionViews ? <SectionViewRow view={sectionViews.views[data.viewIndex]} sectionViews={sectionViews} locked={geometry.locked} ui={sectionUi} /> : null;
      case 'canvas': return referenceCanvases ? <CanvasRow canvas={referenceCanvases.canvases[data.canvasIndex]} controller={referenceCanvases} locked={geometry.locked} /> : null;
    }
  };

  const pinned = useMemo(() => [
    ...(body.renaming ? [`body:${body.renaming}`] : []),
    ...(sectionUi.adding ? ['section-add'] : []),
    ...(sectionUi.editingId ? [`section:${sectionUi.editingId}`] : []),
  ], [body.renaming, sectionUi.adding, sectionUi.editingId]);
  const { setOpen, setGroupOpen, expandable } = body, { togglePath } = reveal;
  const expandableOf = useCallback((row: ModelTreeRow) => (
    row.data.kind === 'body' ? expandable(row.data.bodyIndex)
      : row.data.kind === 'body-group' ? true
      : undefined
  ), [expandable]);
  const onExpand = useCallback((row: ModelTreeRow, expand: boolean) => {
    const { data } = row;
    if (data.kind === 'body-group') {
      setGroupOpen(data.group, expand);
      return true;
    }
    if (data.kind === 'body') {
      if (!expandable(data.bodyIndex)) return false;
      setOpen(data.bodyKey, expand);
      return true;
    }
    if ((data.kind === 'instance' || data.kind === 'instance-nested') && row.expandable && !!row.expanded !== expand) {
      togglePath(data.path);
      return true;
    }
    return false;
  }, [expandable, setGroupOpen, setOpen, togglePath]);

  const trimmedQuery = filterQuery.trim().toLowerCase();
  const visibleRows = useMemo(() => {
    if (!trimmedQuery) {
      if (collapsedSections.size === 0) return rows;
      return rows.filter(r => {
        const sec = sectionOfTreeRow(r);
        return !sec || !collapsedSections.has(sec);
      });
    }
    const matchesRow = (row: ModelTreeRow): boolean => {
      const { data } = row;
      switch (data.kind) {
        case 'head': return false;
        case 'body-group': return data.group.toLowerCase().includes(trimmedQuery);
        case 'body': {
          const b = bodies[data.bodyIndex];
          const bName = b ? bodyName(model.namesDoc, b) : '';
          return bName.toLowerCase().includes(trimmedQuery) || data.bodyKey.toLowerCase().includes(trimmedQuery);
        }
        case 'body-step': {
          const node = doc.nodes[data.node];
          const lbl = node ? featureLabel(node, data.node, doc.nodes) : '';
          return lbl.toLowerCase().includes(trimmedQuery);
        }
        case 'plane':
        case 'sketch':
        case 'projected-curve': {
          const node = doc.nodes[data.node];
          const lbl = node ? featureLabel(node, data.node, doc.nodes) : '';
          return lbl.toLowerCase().includes(trimmedQuery);
        }
        case 'skeleton': return (skeletons[data.itemIndex]?.name ?? '').toLowerCase().includes(trimmedQuery);
        case 'instance': return (instances[data.instIndex]?.name ?? '').toLowerCase().includes(trimmedQuery);
        case 'instance-nested': return data.nested.name.toLowerCase().includes(trimmedQuery);
        case 'instance-bearing': {
          const inst = instances[data.instIndex];
          const node = inst?.doc.nodes[data.node];
          return Boolean(node && featureLabel(node, data.node, inst.doc.nodes).toLowerCase().includes(trimmedQuery));
        }
        case 'mate': {
          const mate = mates[data.mateIndex];
          if (!mate) return false;
          const kindLabel = t(mateKindI18nKey(mate.kind)).toLowerCase();
          const nameA = (instanceNameById.get(mate.a.part.split('/')[0]) ?? mate.a.part).toLowerCase();
          const nameB = (instanceNameById.get(mate.b.part.split('/')[0]) ?? mate.b.part).toLowerCase();
          return kindLabel.includes(trimmedQuery) || mate.kind.toLowerCase().includes(trimmedQuery) || nameA.includes(trimmedQuery) || nameB.includes(trimmedQuery);
        }
        case 'cut': return (cuts[data.cutIndex]?.name ?? 'cut').toLowerCase().includes(trimmedQuery);
        case 'direct': return (direct[data.objectIndex]?.id ?? '').toLowerCase().includes(trimmedQuery);
        case 'section-view': return (sectionViews?.views[data.viewIndex]?.name ?? '').toLowerCase().includes(trimmedQuery);
        case 'canvas': return (referenceCanvases?.canvases[data.canvasIndex]?.name ?? '').toLowerCase().includes(trimmedQuery);
        default: return true;
      }
    };
    const matchedIndices = new Set<number>();
    let pendingHeadIndex = -1;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i]!.data.kind === 'head') {
        pendingHeadIndex = i;
        continue;
      }
      if (matchesRow(rows[i]!)) {
        if (pendingHeadIndex >= 0) matchedIndices.add(pendingHeadIndex);
        matchedIndices.add(i);
      }
    }
    return rows.filter((_, idx) => matchedIndices.has(idx));
  }, [trimmedQuery, collapsedSections, rows, bodies, model.namesDoc, doc.nodes, skeletons, instances, mates, instanceNameById, t, cuts, direct, sectionViews?.views, referenceCanvases?.canvases]);

  if (trimmedQuery && visibleRows.length === 0) {
    return <div className="px-3 py-4 text-center text-xs text-muted-foreground" role="status">{t('leftNav.searchEmpty')}</div>;
  }
  return <ModelTree label={label} rows={visibleRows} renderRow={renderRow} pinnedKeys={pinned} expandableOf={expandableOf} onExpand={onExpand} handleRef={reveal.registerTree} />;
}
