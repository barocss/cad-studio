import type { Dispatch, MouseEvent, SetStateAction } from 'react';
import type { Selection } from '@barocss/cad-model/app';
import { sweepPath } from '@barocss/cad-model/app';
import { featureLabel } from '@barocss/cad-model/doc';
import type { DirectGeometry } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { constructionPlaneIndices } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { collectVisibleDirectSurfaceIds } from '../app/directSurfaceSelection';
import { emptySel } from '../app/studioConstants';
import { inspectCommittedSketchProjectionHealth } from '../sketch/associativeProjection';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { Icon } from './atoms';

export interface ConstructionPlaneBrowserRowsProps {
  doc: StudioDoc;
  editNode: number | null;
  locked: boolean;
  hidden?: boolean;
  onToggleHidden?(index: number): void;
  onEdit(index: number, event: MouseEvent<HTMLButtonElement>): void;
  onContextMenu?(event: MouseEvent<HTMLElement>, index: number): void;
}

/** One construction plane row of the Model tree. */
export function ConstructionPlaneRow({ doc, index, editNode, locked, hidden = false, onToggleHidden, onEdit, onContextMenu }: Omit<ConstructionPlaneBrowserRowsProps, 'doc'> & { doc: StudioDoc; index: number }) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const label = formatTreeFeatureLabel(featureLabel(doc.nodes[index], index, doc.nodes), locale);
  const active = editNode === index ? ' sel' : '';
  const hiddenClass = hidden ? ' hidden-obj' : '';
  const handleContextMenu = onContextMenu ? (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event, index);
  } : undefined;
  return <div className={'ol-row' + active + hiddenClass} onContextMenu={handleContextMenu}>
    {onToggleHidden ? (
      <button
        type="button"
        className="ol-eye"
        data-plane-visibility-toggle={index}
        aria-label={hidden ? `${t('tree.row.show')} ${label}` : `${t('tree.row.hide')} ${label}`}
        aria-pressed={hidden}
        data-tip={hidden ? t('tree.row.show') : t('tree.row.hide')}
        onClick={event => {
          event.stopPropagation();
          onToggleHidden(index);
        }}
      >
        <Icon name={hidden ? 'visibility_off' : 'visibility'} small />
      </button>
    ) : (
      <span className="tree-leaf-dot" aria-hidden="true" />
    )}
    <button className={'ol' + active + hiddenClass} disabled={locked} title={label} onClick={event => onEdit(index, event)} onContextMenu={handleContextMenu}><Icon name="cad-plane" small /><span className="ol-label">{label}</span></button>
  </div>;
}

export function ConstructionPlaneBrowserRows({ doc, editNode, locked, onEdit, onContextMenu }: ConstructionPlaneBrowserRowsProps) {
  const indices = constructionPlaneIndices(doc.nodes);
  if (!indices.length) return null;
  return <>
    <div className="ol-head">Construction planes</div>
    {indices.map(index => <ConstructionPlaneRow key={'cp' + index} doc={doc} index={index} editNode={editNode} locked={locked} onEdit={onEdit} onContextMenu={onContextMenu} />)}
  </>;
}

export interface SkeletonBrowserRow {
  index: number;
  key: string;
  name: string;
  title?: string;
  hidden?: boolean;
}

export interface SkeletonBrowserRowsProps {
  items: readonly SkeletonBrowserRow[];
  selected?: readonly number[];
  onPick(index: number, additive: boolean): void;
  onToggleHidden(key: string): void;
  onEdit?(index: number): void;
  onContextMenu?(event: MouseEvent<HTMLElement>, index: number): void;
  onDelete?(index: number, opener: HTMLElement | null): void;
}

/** One skeleton row of the Model tree. */
export function SkeletonRow({ item, selected, onPick, onToggleHidden, onEdit, onContextMenu, onDelete }: Omit<SkeletonBrowserRowsProps, 'items'> & { item: SkeletonBrowserRow }) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const displayName = formatTreeFeatureLabel(item.name, locale);
  const displayTitle = formatTreeFeatureLabel(item.title ?? item.name, locale);
  const active = selected?.includes(item.index) ? ' sel' : '';
  const hiddenClass = item.hidden ? ' hidden-obj' : '';
  const handleContextMenu = onContextMenu ? (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event, item.index);
  } : undefined;
  return <div className={'ol-row' + active + hiddenClass} onContextMenu={handleContextMenu}>
    <button
      type="button"
      className="ol-eye"
      aria-label={item.hidden ? t('tree.row.showNamed', { name: displayName }) : t('tree.row.hideNamed', { name: displayName })}
      aria-pressed={!!item.hidden}
      data-tip={item.hidden ? t('tree.row.show') : t('tree.row.hide')}
      onClick={() => onToggleHidden(item.key)}
    >
      <Icon name={item.hidden ? 'visibility_off' : 'visibility'} small />
    </button>
    <button
      type="button"
      className={'ol' + active + hiddenClass}
      title={displayTitle}
      onClick={event => onPick(item.index, event.shiftKey || event.metaKey || event.ctrlKey)}
      onDoubleClick={onEdit ? () => onEdit(item.index) : undefined}
      onContextMenu={handleContextMenu}
    >
      <Icon name="cad-sketch3d" small />
      <span className="ol-label">{displayName}</span>
    </button>
    {onEdit && (
      <ToolIconButton
        size="tiny"
        className="ol-edit"
        data-tree-edit="skeleton"
        data-skeleton-edit={item.index}
        aria-label={t('tree.row.editNamed', { name: item.name })}
        data-tip={t('tree.row.editSketch3d')}
        title={t('tree.row.editSketch3d')}
        onClick={event => {
          event.stopPropagation();
          onEdit(item.index);
        }}
      >
        <Icon name="edit" small className="size-4" />
      </ToolIconButton>
    )}
    {onDelete && (
      <ToolIconButton
        size="tiny"
        className="ol-del"
        data-tree-delete="skeleton"
        data-skeleton-delete={item.index}
        aria-label={t('tree.row.deleteItem', { name: item.name })}
        data-tip={t('tree.row.deleteItem', { name: item.name })}
        title={t('tree.row.deleteItem', { name: item.name })}
        onClick={event => {
          event.stopPropagation();
          onDelete(item.index, event.currentTarget);
        }}
      >
        <Icon name="delete" small className="size-4" />
      </ToolIconButton>
    )}
  </div>;
}

export function SkeletonBrowserRows({ items, ...rest }: SkeletonBrowserRowsProps) {
  if (!items.length) return null;
  return <>
    <div className="ol-head">Skeletons</div>
    {items.map(item => <SkeletonRow key={'sk' + item.key} item={item} {...rest} />)}
  </>;
}

export interface SketchBrowserRowsProps {
  indices: readonly number[];
  selected?: readonly number[];
  highlightedIndices?: readonly number[];
  onPick(index: number, additive: boolean): void;
  /** Replaces `selection.sketches` with an explicit ordered list (used for Shift+Click range selection in the Browser tree, #1623). */
  onSelectRange?(indices: readonly number[]): void;
  onEdit?(index: number): void;
  onToggleSuppress?(index: number): void;
  onContextMenu?(event: MouseEvent<HTMLElement>, index: number): void;
  onDelete?(index: number, opener: HTMLElement | null): void;
}

/**
 * Resolves Browser-tree multi-sketch selection for plain click, Ctrl/Cmd+Click toggle,
 * and Shift+Click contiguous range selection across `allIndices` (#1623).
 */
export function resolveTreeSketchMultiSelection(
  allIndices: readonly number[],
  currentSelected: readonly number[],
  clickedIndex: number,
  anchorIndex: number | null,
  opts: { readonly shiftKey: boolean; readonly toggleKey: boolean },
): number[] {
  if (opts.shiftKey) {
    const anchor = anchorIndex ?? currentSelected.at(-1) ?? clickedIndex;
    const fromPos = allIndices.indexOf(anchor);
    const toPos = allIndices.indexOf(clickedIndex);
    if (fromPos >= 0 && toPos >= 0) {
      const start = Math.min(fromPos, toPos);
      const end = Math.max(fromPos, toPos);
      const range = allIndices.slice(start, end + 1);
      if (opts.toggleKey) {
        const merged = [...currentSelected];
        for (const idx of range) {
          if (!merged.includes(idx)) merged.push(idx);
        }
        return merged;
      }
      return range;
    }
  }
  if (opts.toggleKey) {
    return currentSelected.includes(clickedIndex)
      ? currentSelected.filter(idx => idx !== clickedIndex)
      : [...currentSelected, clickedIndex];
  }
  return [clickedIndex];
}

/** One free sketch row of the Model tree. */
export function SketchRow({ doc, index, selected, readers, onPick, onShiftRangePick, onEdit, onToggleSuppress, onContextMenu, onDelete }: {
  doc?: StudioDoc;
  index: number;
  selected?: readonly number[];
  readers: ReadonlySet<number>;
  onPick(index: number, additive: boolean): void;
  onShiftRangePick?(index: number, toggleKey: boolean): void;
  onEdit?(index: number): void;
  onToggleSuppress?(index: number): void;
  onContextMenu?(event: MouseEvent<HTMLElement>, index: number): void;
  onDelete?(index: number, opener: HTMLElement | null): void;
}) {
  const t = useStudioT();
  const sketchNode = doc?.nodes[index];
  const isSuppressed = Boolean(sketchNode?.suppressed);
  const customName = sketchNode && 'name' in sketchNode && typeof sketchNode.name === 'string' && sketchNode.name.trim()
    ? sketchNode.name.trim()
    : null;
  // Number sketches sequentially among sketch nodes rather than raw `doc.nodes` index so
  // intervening solids/fillets/planes never cause `Sketch 1 -> 5 -> 6 -> 10` skips (#2013).
  const sketchOrdinal = doc
    ? doc.nodes
        .slice(0, index + 1)
        .filter(n => n.kind === 'sketch' || n.kind === 'driven-sketch' || n.kind === 'rounded-rectangle-inset')
        .length || index + 1
    : index + 1;
  const displayLabel = customName ?? `${t('cmd.sketch')} ${sketchOrdinal}`;
  const active = selected?.includes(index) ? ' sel' : '';
  const isReader = readers.has(index);
  const cls = active + (isReader ? ' param-reader-highlight' : '') + (isSuppressed ? ' suppressed' : '');
  const projectionHealth = doc ? inspectCommittedSketchProjectionHealth(doc, index) : null;
  const brokenLinks = projectionHealth?.brokenCount ?? 0;
  const brokenTip = brokenLinks > 0 ? t('sketch.projectedLinks.brokenTreeTip', { count: brokenLinks }) : undefined;
  const handleContextMenu = onContextMenu ? (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event, index);
  } : undefined;
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    const toggleKey = event.metaKey || event.ctrlKey;
    if (event.shiftKey && onShiftRangePick) {
      onShiftRangePick(index, toggleKey);
      return;
    }
    onPick(index, event.shiftKey || toggleKey);
  };
  return <div className={'ol-row' + cls} onClick={event => { if (!(event.target as HTMLElement).closest('button, input, a')) handleClick(event); }} onContextMenu={handleContextMenu}>
    <span className="tree-leaf-dot" aria-hidden="true" />
    {onToggleSuppress && (
      <button
        type="button"
        className={'ol-eye' + (isSuppressed ? ' off' : '')}
        data-sketch-visibility={index}
        aria-label={isSuppressed ? t('tree.show') : t('tree.hide')}
        title={isSuppressed ? t('tree.show') : t('tree.hide')}
        data-tip={isSuppressed ? t('tree.show') : t('tree.hide')}
        onClick={event => {
          event.stopPropagation();
          onToggleSuppress(index);
        }}
      >
        <Icon name={isSuppressed ? 'visibility_off' : 'visibility'} small />
      </button>
    )}
    <button
      type="button"
      data-node-index={index}
      data-param-reader={isReader ? 'true' : undefined}
      data-sketch-broken-links={brokenLinks > 0 ? String(brokenLinks) : undefined}
      aria-label={t('a11y.tree.selectSketch', { index: sketchOrdinal })}
      title={brokenTip}
      data-tip={brokenTip}
      className={'ol' + cls}
      onClick={handleClick}
      onDoubleClick={onEdit ? () => onEdit(index) : undefined}
      onContextMenu={handleContextMenu}
    >
      <Icon name="cad-sketch" small />
      <span className="ol-label">{displayLabel}</span>
      {brokenLinks > 0 && (
        <span
          className="ml-auto shrink-0 text-[11px] font-medium text-amber-400"
          data-sketch-broken-indicator="true"
          title={brokenTip}
        >
          ⚠ {brokenLinks}
        </span>
      )}
    </button>
    {onDelete && (
      <ToolIconButton
        size="tiny"
        className="ol-del"
        data-tree-delete="sketch"
        data-sketch-delete={index}
        aria-label={`Delete Sketch ${sketchOrdinal}`}
        data-tip={t('tree.row.deleteSketch', { index: index + 1 })}
        title={t('tree.row.deleteSketch', { index: index + 1 })}
        onClick={event => {
          event.stopPropagation();
          onDelete(index, event.currentTarget);
        }}
      >
        <Icon name="delete" small className="size-4" />
      </ToolIconButton>
    )}
  </div>;
}

export function SketchBrowserRows({ indices, selected, highlightedIndices, onPick, onEdit, onToggleSuppress, onContextMenu, onDelete }: SketchBrowserRowsProps) {
  if (!indices.length) return null;
  const readerSet = new Set(highlightedIndices ?? []);
  return <>
    <div className="ol-head">Sketches</div>
    {indices.map(index => <SketchRow key={'s' + index} index={index} selected={selected} readers={readerSet} onPick={onPick} onEdit={onEdit} onToggleSuppress={onToggleSuppress} onContextMenu={onContextMenu} onDelete={onDelete} />)}
  </>;
}

export interface DirectBrowserRowsProps {
  doc: StudioDoc;
  selected: readonly string[];
  actions: {
    retarget(input: { path: string }): boolean;
    commit(next: DirectGeometry, selected: string[]): boolean;
    selectGeometry: Dispatch<SetStateAction<string[]>>;
    selectModel: Dispatch<SetStateAction<Selection>>;
  };
}

/** One direct curve / surface row of the Model tree. */
export function DirectRow({ doc, object, selected, actions }: DirectBrowserRowsProps & { object: DirectGeometry['objects'][number] }) {
  const t = useStudioT();
  const direct = doc.direct!;
  const isSel = selected.includes(object.id);
  const cls = (isSel ? ' sel' : '') + (object.hidden ? ' hidden-obj' : '');
  return <div className={'ol-row' + cls}>
    <button className={'ol direct' + cls}
      title={object.hidden ? 'Hidden: click to show' : object.name}
      onClick={event => {
        const { id } = object;
        if (actions.retarget({ path: id })) return;
        if (object.hidden) {
          actions.commit({ ...direct, objects: direct.objects.map(item => item.id === id ? { ...item, hidden: false } : item) }, [id]);
          return;
        }
        const additive = event.shiftKey || event.metaKey || event.ctrlKey;
        const keepProfile = !additive && typeof sweepPath(doc, [id]) !== 'string';
        actions.selectModel(previous => keepProfile && previous.sketches?.length === 1 && !previous.profileRegions?.indices.length
          ? { ...emptySel, sketches: previous.sketches } : emptySel);
        actions.selectGeometry(previous => additive ? (previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id]) : [id]);
      }}><Icon name={object.hidden ? 'visibility_off' : 'gesture'} small /><span className="ol-label">{object.name}</span></button>
    <ToolIconButton
      size="tiny"
      className="ol-del"
      data-tree-delete="direct"
      data-direct-delete={object.id}
      aria-label={t('tree.row.deleteItem', { name: object.name })}
      data-tip={t('tree.row.deleteItem', { name: object.name })}
      title={t('tree.row.deleteItem', { name: object.name })}
      onClick={event => {
        event.stopPropagation();
        actions.commit(
          { ...direct, objects: direct.objects.filter(item => item.id !== object.id) },
          selected.filter(id => id !== object.id),
        );
      }}
    >
      <Icon name="delete" small className="size-4" />
    </ToolIconButton>
  </div>;
}

export function DirectBrowserRows(props: DirectBrowserRowsProps) {
  const t = useStudioT();
  const { direct } = props.doc;
  if (!direct?.objects.length) return null;
  const visibleSurfaces = collectVisibleDirectSurfaceIds(direct);
  const allSurfacesSelected = visibleSurfaces.length >= 2
    && visibleSurfaces.length === props.selected.length
    && visibleSurfaces.every(id => props.selected.includes(id));
  return <>
    <div className="ol-head flex items-center justify-between gap-1">
      <span>Curves and surfaces</span>
      {visibleSurfaces.length >= 2 && (
        <Button
          type="button"
          variant={allSurfacesSelected ? 'secondary' : 'ghost'}
          size="xs"
          data-direct-select-all-surfaces="true"
          className="h-5 px-1.5 text-[11px]"
          onClick={() => {
            props.actions.selectModel(emptySel);
            props.actions.selectGeometry(visibleSurfaces);
          }}
        >
          {t('direct.selectAllSurfaces', { count: visibleSurfaces.length })}
        </Button>
      )}
    </div>
    {direct.objects.map(object => <DirectRow key={object.id} {...props} object={object} />)}
  </>;
}
