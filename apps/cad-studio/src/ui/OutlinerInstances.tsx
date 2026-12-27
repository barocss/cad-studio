import { memo, useCallback, useMemo, type MouseEvent, type ReactNode } from 'react';
import { featureLabel, type ModelNode, type PartInstance } from '@barocss/cad-model/doc';
import { isFlexibleInstance, type Freedom, type Mate, type Problem } from '@barocss/cad-model/assembly';
import { buildDisambiguatedInstanceNameMap } from '../assembly/instanceDisplayLabels';
import { computeInstanceDofBadge, type InstanceDofBadge } from '../assembly/mateUx';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { hasNestedParts, type NestedRow } from '../assembly/nestedSelection';
import { ModelTree } from './modelTree/ModelTree';
import { flattenModelTree, type ModelTreeRow } from './modelTree/modelTreeModel';

// The outliner's placed parts (R1c): each row memoised, so a selection change renders the rows whose look it changes —
// the App's render on a pick went through all of them (63 ms over 120 rows, G8). A part, each of its open nested
// occurrences and each of its bearings are separate rows of the flattened Model tree (modelTree/modelTreeModel.ts).

interface HostRowProps {
  inst: PartInstance;
  displayName?: string;
  selected: boolean;
  /** Roadmap 10 ②c: the sub-assembly's parts open (by full path). */
  isOpen: boolean;
  dofBadge?: InstanceDofBadge;
  onToggle(path: string): void;
  registerRow?(path: string, row: HTMLButtonElement | null): void | (() => void);
  onPick(id: string, additive?: boolean): void;
  onEditInPlace?(id: string): void;
  onToggleHidden?(inst: PartInstance): void;
  onToggleGhost?(inst: PartInstance): void;
  onContextMenu?(event: MouseEvent<HTMLElement>, inst: PartInstance): void;
  isolationAction?(inst: PartInstance): ReactNode;
}

const DOF_BADGE_TONE: Record<InstanceDofBadge['kind'], string> = {
  grounded: 'border-border/70 bg-muted/60 text-muted-foreground',
  full: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  under: 'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300',
  conflict: 'border-destructive/50 bg-destructive/15 text-destructive font-semibold',
};

/** A top-level placed part's row. */
export const InstanceHostRow = memo(function InstanceHostRow({ inst, displayName, selected, isOpen, dofBadge, onToggle, onPick, onEditInPlace, onToggleHidden, onToggleGhost, onContextMenu, registerRow, isolationAction }: HostRowProps) {
  const t = useStudioT();
  const labelText = displayName ?? inst.name;
  const handleContextMenu = onContextMenu
    ? (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        onContextMenu(event, inst);
      }
    : undefined;
  const flexBadge = inst.doc.instances?.length && isFlexibleInstance(inst);
  const dofTitle = dofBadge
    ? dofBadge.kind === 'grounded'
      ? t('tree.dof.grounded')
      : dofBadge.kind === 'full'
        ? t('tree.dof.full')
        : dofBadge.kind === 'conflict'
          ? t('tree.dof.conflict')
          : t('tree.dof.under', { dof: dofBadge.dof, slides: dofBadge.slides, turns: dofBadge.turns })
    : undefined;
  const button = <button data-browser-instance-path={inst.id} ref={row => registerRow?.(inst.id, row)} className={'ol instance' + (selected ? ' sel' : '') + (inst.hidden ? ' hidden-obj' : '') + (inst.ghost ? ' ghost-obj' : '')} title={`${labelText} — Click to select; Ctrl/Cmd-click to toggle a part; double-click to edit in place`} onClick={e => onPick(inst.id, e.ctrlKey || e.metaKey)} onDoubleClick={e => { if (!onEditInPlace) return; e.stopPropagation(); onEditInPlace(inst.id); }} onContextMenu={handleContextMenu}>
    <Icon name={inst.hidden ? 'visibility_off' : inst.ghost ? 'ghost' : 'widgets'} small /><span className="ol-label" title={labelText}>{labelText}</span></button>;
  const expandable = hasNestedParts(inst);
  const opacityPct = inst.opacity !== undefined && inst.opacity < 1 ? Math.round(inst.opacity * 100) : null;
  const hasRowControls = expandable || flexBadge || !!dofBadge || !!isolationAction || !!onToggleHidden || !!onToggleGhost || opacityPct !== null;
  return hasRowControls ? <div className={'ol-row' + (selected ? ' sel' : '') + (inst.hidden ? ' hidden-obj' : '') + (inst.ghost ? ' ghost-obj' : '')} onContextMenu={handleContextMenu}>
    {expandable && <button className="ol-caret" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} the parts of ${labelText}`} onClick={() => onToggle(inst.id)}><Icon name={isOpen ? 'expand_more' : 'chevron_right'} small /></button>}
    {onToggleHidden && !inst.pattern && <button className="ol-eye" aria-label={inst.hidden ? `${t('tree.showBody')}: ${labelText}` : `${t('tree.hideBody')}: ${labelText}`} data-tip={inst.hidden ? t('tree.showBody') : t('tree.hideBody')} onClick={() => onToggleHidden(inst)}><Icon name={inst.hidden ? 'visibility_off' : 'visibility'} small /></button>}
    {onToggleGhost && !inst.pattern && <button className={'ol-eye' + (inst.ghost ? ' on' : '')} aria-label={inst.ghost ? `${t('tree.disableGhost')}: ${labelText}` : `${t('tree.ghostPassThrough')}: ${labelText}`} aria-pressed={!!inst.ghost} data-tip={inst.ghost ? t('tree.disableGhost') : t('tree.ghostPassThrough')} onClick={() => onToggleGhost(inst)}><Icon name="ghost" small /></button>}
    {button}{dofBadge && <span data-instance-dof={dofBadge.code} data-instance-dof-kind={dofBadge.kind} data-tree-status={dofBadge.kind === 'conflict' ? 'failed' : dofBadge.kind === 'under' ? 'warning' : 'ok'} title={dofTitle} className={`mr-1 shrink-0 rounded border px-1 py-px font-mono text-[10px] leading-tight ${DOF_BADGE_TONE[dofBadge.kind]}`}>{dofBadge.code}</span>}{flexBadge && <span className="ol-opacity" title="Flexible subassembly occurrence">Flex</span>}{opacityPct !== null && <span className="ol-opacity" title="Instance opacity">{opacityPct}%</span>}{isolationAction?.(inst)}</div> : button;
});

/** An open sub-assembly's nested occurrence row. */
export const InstanceNestedRow = memo(function InstanceNestedRow({ host, row, selected, onToggle, onPick, onEditInPlace, registerRow }: {
  host: string; row: NestedRow; selected: boolean; onToggle(path: string): void; onPick(id: string, additive?: boolean): void; onEditInPlace?(id: string): void;
  registerRow?(path: string, row: HTMLButtonElement | null): void | (() => void);
}) {
  return <div className={'ol-row nested' + (selected ? ' sel' : '')} data-path={row.path} style={{ marginLeft: 8 * row.depth }}>
    <button className="ol-caret" disabled={!row.expandable} aria-expanded={row.expandable ? row.open : undefined} aria-label={`${row.open ? 'Hide' : 'Show'} the parts of ${row.name}`} onClick={() => onToggle(row.path)}>
      <Icon name={row.open ? 'expand_more' : 'chevron_right'} small /></button>
    <button data-browser-instance-path={row.path} ref={element => registerRow?.(row.path, element)} className={'ol instance nested' + (selected ? ' sel' : '')} aria-label={row.label} data-path={row.path} title={row.path} onClick={() => onPick(row.path)} onDoubleClick={e => { if (!onEditInPlace) return; e.stopPropagation(); onEditInPlace(host); }}>
      <Icon name="widgets" small />{row.name}</button></div>;
});

/** The only selected part's bearing, to edit. */
export const InstanceBearingRow = memo(function InstanceBearingRow({ inst, index, selected, locked, onEdit, iconFor }: {
  inst: PartInstance; index: number; selected: boolean; locked: boolean; onEdit(id: string, index: number): void; iconFor(node: ModelNode): string;
}) {
  const node = inst.doc.nodes[index];
  return <button className={'ol ol-step' + (selected ? ' sel' : '')}
    aria-label={`Edit ${inst.name}: ${featureLabel(node, index, inst.doc.nodes)}`} disabled={locked} onClick={() => onEdit(inst.id, index)}>
    <Icon name={iconFor(node)} small />{featureLabel(node, index, inst.doc.nodes)}</button>;
});

export interface InstanceRowsProps {
  instances: readonly PartInstance[];
  disambiguatedNames?: ReadonlyMap<string, string>;
  open: ReadonlySet<string>;
  onToggle(path: string): void;
  registerRow?(path: string, row: HTMLButtonElement | null): void | (() => void);
  selection: readonly string[];
  edit: { owner: string; index: number } | null;
  locked: boolean;
  dofFreedom?: Readonly<Record<string, Freedom>>;
  dofProblems?: readonly Problem[];
  dofMates?: readonly Mate[];
  onPick(id: string, additive?: boolean): void;
  onEdit(id: string, index: number): void;
  onEditInPlace?(id: string): void;
  onToggleHidden?(inst: PartInstance): void;
  onToggleGhost?(inst: PartInstance): void;
  onContextMenu?(event: MouseEvent<HTMLElement>, inst: PartInstance): void;
  isolationAction?(inst: PartInstance): ReactNode;
  iconFor(node: ModelNode): string;
}

/** Selection read-outs shared by the instance rows. */
export function useInstanceRowState(selection: readonly string[]) {
  const selectedSet = useMemo(() => new Set(selection), [selection]);
  // (The nested part selected, as its host's row takes it: a path is only ever under its first id.)
  const nested = selection.length === 1 && selection[0].includes('/') ? selection[0] : null;
  const singleSelectedId = selection.length === 1 ? selection[0] : null;
  return { selectedSet, nested, singleSelectedId };
}

/** Render a flattened instance / nested / bearing row. */
export function renderInstanceTreeRow(props: InstanceRowsProps, state: ReturnType<typeof useInstanceRowState>, row: ModelTreeRow): ReactNode {
  const { data } = row;
  if (data.kind === 'instance') {
    const inst = props.instances[data.instIndex];
    const dofBadge = props.dofFreedom || props.dofProblems || props.dofMates
      ? computeInstanceDofBadge(inst, props.dofFreedom, props.dofProblems, props.dofMates)
      : undefined;
    return <InstanceHostRow inst={inst} displayName={props.disambiguatedNames?.get(inst.id)} selected={state.selectedSet.has(inst.id)} isOpen={!!row.expanded} dofBadge={dofBadge} onToggle={props.onToggle} registerRow={props.registerRow}
      onPick={props.onPick} onEditInPlace={props.onEditInPlace} onToggleHidden={props.onToggleHidden} onToggleGhost={props.onToggleGhost} onContextMenu={props.onContextMenu} isolationAction={props.isolationAction} />;
  }
  if (data.kind === 'instance-nested') {
    const host = props.instances[data.instIndex];
    return <InstanceNestedRow host={host.id} row={data.nested} selected={state.nested === data.path} onToggle={props.onToggle} onPick={props.onPick}
      onEditInPlace={props.onEditInPlace} registerRow={props.registerRow} />;
  }
  if (data.kind === 'instance-bearing') {
    const inst = props.instances[data.instIndex];
    return <InstanceBearingRow inst={inst} index={data.node} selected={props.edit?.owner === inst.id && props.edit.index === data.node} locked={props.locked}
      onEdit={props.onEdit} iconFor={props.iconFor} />;
  }
  return null;
}

const NONE: readonly never[] = [];
const NO_BODIES = new Set<string>();

/** The placed parts alone (their own virtualized tree); the Studio panel renders them inside the unified ModelBrowser tree. */
export const OutlinerInstances = memo(function OutlinerInstances(props: InstanceRowsProps) {
  const { instances, open, selection, onToggle } = props;
  const t = useStudioT();
  const disambiguatedNames = useMemo(
    () => props.disambiguatedNames ?? buildDisambiguatedInstanceNameMap(instances, t('assemble.instance.unnamedPart')),
    [props.disambiguatedNames, instances, t],
  );
  const effectiveProps = useMemo(() => ({ ...props, disambiguatedNames }), [props, disambiguatedNames]);
  const state = useInstanceRowState(selection);
  const rows = useMemo(() => flattenModelTree({
    bodies: NONE, fresh: true, expandedBodies: NO_BODIES, bodySteps: () => NONE, planes: NONE, sketches: NONE, skeletons: NONE,
    instances, openPaths: open, singleSelectedInstance: state.singleSelectedId, cuts: NONE, direct: NONE, omitHeads: true,
  }), [instances, open, state.singleSelectedId]);
  const onExpand = useCallback((row: ModelTreeRow, expand: boolean) => {
    if ((row.data.kind !== 'instance' && row.data.kind !== 'instance-nested') || !row.expandable || !!row.expanded === expand) return false;
    onToggle(row.data.path);
    return true;
  }, [onToggle]);
  return <ModelTree label="Instances" rows={rows} renderRow={row => renderInstanceTreeRow(effectiveProps, state, row)} onExpand={onExpand} />;
});
