import { useCallback, useMemo, useRef, useState, type Dispatch, type SetStateAction, type MouseEvent, type PointerEventHandler } from 'react';
import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { bodySteps, lastFeature, lookOf, refOf, selectedBodies, withLook, type Selection } from '@barocss/cad-model/app';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { parentsOf, type ModelNode } from '@barocss/cad-model/doc';
import { ToolIconButton } from '@/components/ui/tool-button';
import {
  applyBulkBodyLock,
  applyBulkBodyVisibility,
  isBodyLocked,
  resolveTreeBodyClickSelection,
  resolveTreeBodyContextSelection,
  withBodyLocked,
} from '../app/multiBodyActions';
import { emptySel } from '../app/studioConstants';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel, translateOpenSheetBadge } from '../i18n/fieldsRibbonI18n';
import { resolveHollowFeatureLabel } from '../features/mesh/meshConversionAndHollowGuards';
import { useOptionalSelectionSelector } from '../state/store';
import { iconFor } from './featureIcon';
import { Icon } from './atoms';
import { ModelTree } from './modelTree/ModelTree';
import { flattenModelTree, type ModelTreeRow } from './modelTree/modelTreeModel';
export interface BodyBrowserRowsProps {
  model: { doc: StudioDoc; evaluated: StudioDoc; namesDoc: StudioDoc; bodies: BodyResult[]; fresh: boolean; busy: boolean };
  selection: Selection;
  registerBodyRow?(key: string, row: HTMLButtonElement | null): void | (() => void);
  rows: { expanded: string[]; setExpanded: Dispatch<SetStateAction<string[]>>; renaming: string | null; setRenaming: Dispatch<SetStateAction<string | null>>; editNode: number | null; setRowHover: Dispatch<SetStateAction<number | null>>; highlightedNodes?: readonly number[]; multiPickActive?: boolean };
  changes: { commit(next: StudioDoc): boolean; commitVisibility(next: StudioDoc): boolean; setSelection: Dispatch<SetStateAction<Selection>>; setDirectSel: Dispatch<SetStateAction<string[]>>; setInstanceSel: Dispatch<SetStateAction<string[]>>;
    clearEditNode?(): void;
    editFeature(index: number, body: number, event: MouseEvent<HTMLButtonElement>): void;
    openBodyMenu?(event: MouseEvent<HTMLElement>, bodyIndices: readonly number[], title: string): void;
    openStepMenu?(event: MouseEvent<HTMLElement>, nodeIndex: number): void;
    toggleSuppress?(nodeIndex: number): void;
    deleteSelection?(): void;
    deleteBody?(bodyIndex: number): void;
    rememberFocus: PointerEventHandler<HTMLButtonElement>; editRepair(index: number): Promise<void> };
}
/**
 * The body rows' renderers, one call per flattened tree row (modelTree/modelTreeModel.ts): a body row and a feature-step
 * row are separate rows so a body with many steps virtualizes like any other list. Row state survives Browser
 * visibility changes in App.
 */
/**
 * Unwraps verbose `Base feature (<Inner Name>)` labels (e.g. `Base feature (Cavity Block (A-Side))`)
 * for compact left-tree readability while preserving the full raw string in `title`.
 */
export function formatTreeBodyDisplayName(rawName: string): string {
  const trimmed = rawName.trim();
  const match = /^base\s+feature\s*\((.+)\)$/i.exec(trimmed);
  if (match && match[1]) {
    const inner = match[1].trim();
    if (inner.length > 0) return inner;
  }
  // Compact structural frame member names (`Frame RHS 40×40×3 · 8 members · member 3` -> `Frame RHS 40×40×3 #3`)
  // so every member's number stays clearly visible in the browser tree (#1398).
  const frameMemberMatch = /^(.*?)\s*·\s*\d+\s+members?\s*·\s*member\s+(\d+)$/i.exec(trimmed);
  if (frameMemberMatch && frameMemberMatch[1].trim()) {
    return `${frameMemberMatch[1].trim()} #${frameMemberMatch[2]}`;
  }
  return rawName;
}

/**
 * Formats an auto-generated multi-piece body name so open sheet/surface bodies (e.g. from Unstitch)
 * display `surface N` / `곡면 N` instead of misleading `solid N` (#513).
 */
export function formatBodyTopologyName(rawName: string, body: BodyResult, surfaceLabel: string): string {
  const isSheet = body.topology?.kind === 'sheet' || (body.topology?.openShells ?? 0) > 0;
  if (!isSheet) return rawName;
  return rawName.replace(/\s·\ssolid\s(\d+)$/, ` · ${surfaceLabel} $1`);
}

/**
 * Resolve body feature steps including any direct parent Sketch node(s) so single-extrude
 * bodies (`Sketch 1 -> Extrude 10`) can cleanly expand `Show its features` in the Browser tree (#1177).
 */
export function resolveBodyTreeSteps(
  nodes: readonly ModelNode[],
  top: number,
  refSide?: string,
): number[] {
  const rawSolidSteps = bodySteps(nodes, top);
  // Secondary split half (`side === 'positive'`) starts its tree branch at the `split` node
  // so shared pre-split features (e.g. sketch/extrude/hole) are NOT duplicated under both split bodies.
  let solidSteps = rawSolidSteps;
  if (refSide === 'positive') {
    let splitPos = -1;
    for (let idx = rawSolidSteps.length - 1; idx >= 0; idx--) {
      if (nodes[rawSolidSteps[idx]]?.kind === 'split') {
        splitPos = idx;
        break;
      }
    }
    if (splitPos >= 0) {
      solidSteps = rawSolidSteps.slice(splitPos);
    }
  }
  const out: number[] = [];
  const seen = new Set<number>();
  for (const stepIdx of solidSteps) {
    const node = nodes[stepIdx];
    if (node) {
      // For Lofts built from user source sketches (`loft.from`), hide internal cloned `sections[k].sketch`
      // loop copies so the tree lists only the real editable source sketches (#1623).
      const hiddenLoftClones = node.kind === 'loft' && Array.isArray(node.from) && node.from.length > 0
        ? new Set(
            node.sections
              .map(sec => sec.sketch)
              .filter(skIdx => !node.from!.includes(skIdx)),
          )
        : null;
      for (const p of parentsOf(node)) {
        if (hiddenLoftClones?.has(p)) continue;
        const parent = nodes[p];
        if (parent && parent.kind === 'sketch' && !seen.has(p)) {
          seen.add(p);
          out.push(p);
        }
      }
    }
    if (!seen.has(stepIdx)) {
      seen.add(stepIdx);
      out.push(stepIdx);
    }
  }
  return out;
}

/**
 * Decide whether a feature step row under `bodyIndex` should show the active `.sel` highlight.
 * Split/separate sibling bodies share the same feature node index `stepIndex`; scoping by
 * `selectedBodies` prevents both split halves from highlighting simultaneously in the tree.
 */
export function isBodyStepRowSelected(
  editNode: number | null,
  stepIndex: number,
  bodyIndex: number,
  selectedBodies: readonly number[],
): boolean {
  if (editNode !== stepIndex) return false;
  return selectedBodies.length === 0 || selectedBodies.includes(bodyIndex);
}

export function useBodyRowRenderers({ model, selection, rows, changes, registerBodyRow }: BodyBrowserRowsProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const { doc, evaluated, namesDoc, bodies, fresh, busy } = model;
  const { expanded: expandedProp, setExpanded, renaming, setRenaming, editNode, setRowHover, highlightedNodes, multiPickActive } = rows;
  const expanded = useOptionalSelectionSelector(s => s.expanded, expandedProp);
  const { commit, commitVisibility, setSelection, setDirectSel, setInstanceSel, clearEditNode, editFeature, openBodyMenu, openStepMenu, toggleSuppress, deleteBody, rememberFocus, editRepair } = changes;
  const meshBadges = (bodyIndex: number, body: BodyResult, steps: readonly number[]) => {
    if (body.family !== 'faceted') return null;
    const ownerKind = evaluated.nodes[refOf(body).node]?.kind;
    if (ownerKind === 'convert-mesh-to-cad') return null;
    const index = [refOf(body).node, ...steps].find(step => evaluated.nodes[step]?.kind === 'mesh');
    if (index === undefined) return null;
    const node = evaluated.nodes[index];
    if (node?.kind !== 'mesh' || (!node.repair && !node.crossings)) return null;
    const repair = node.repair?.report, crossings = node.crossings;
    const fills = body.mesh.faces.flatMap((face, index) => /\.fill\d+\.region\d+/.test(face.name) ? [{ body: bodyIndex, face: index }] : []);
    return <span className="ol-badges">
      {repair && <button className="ol-badge" aria-label="Mesh repair" title={`Repaired: ${repair.holesFilled} hole${repair.holesFilled === 1 ? '' : 's'} filled (${Math.round(repair.filledArea)} mm² guessed), ${repair.flipped} turned, ${repair.degenerateRemoved + repair.duplicatesRemoved} degenerate, ${repair.finsRemoved} fins, ${repair.floatersRemoved} tiny pieces dropped. Click: show the filled faces and change the repair.`}
        onClick={() => { if (fills.length) setSelection({ faces: fills, edges: [], bodies: [] }); void editRepair(index); }}>repaired{repair.holesFilled ? ` · ${Math.round(repair.filledArea)} mm² filled` : ''}</button>}
      {repair && !repair.closed && <span className="ol-badge warn" title="Not closed after repair: an open sheet — no volume, no Booleans">{translateOpenSheetBadge(locale)}</span>}
      {crossings && <button className="ol-badge warn" aria-label="Mesh crossings" title={`It crosses itself in ${crossings.count} place${crossings.count > 1 ? 's' : ''}: Booleans refuse it (repair does not fix that). Click: mark where.`}
        onClick={() => setSelection({ faces: [], edges: [], bodies: [], vertices: crossings.at.map(at => ({ body: bodyIndex, at })) })}>crosses itself · {crossings.count}</button>}
    </span>;
  };
  const expandedSet = useMemo(() => new Set(expanded), [expanded]);
  const selectedList = useMemo(() => selectedBodies(selection), [selection]);
  const selectedSet = useMemo(() => new Set(selectedList), [selectedList]);
  const anchorIndexRef = useRef<number | null>(null);
  const highlightedNodeSet = useMemo(() => new Set(highlightedNodes ?? []), [highlightedNodes]);
  const stepsOf = useCallback((i: number) => {
    const body = bodies[i];
    if (!body) return [];
    const r = refOf(body);
    return resolveBodyTreeSteps(evaluated.nodes, r.node, r.side);
  }, [evaluated.nodes, bodies]);
  const setOpen = useCallback((key: string, open: boolean) => setExpanded(x => open ? (x.includes(key) ? x : [...x, key]) : x.filter(k => k !== key)), [setExpanded]);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const setGroupOpen = useCallback((group: string, open: boolean) => {
    setCollapsedGroups(prev => {
      const has = prev.has(group);
      if (open && !has) return prev;
      if (!open && has) return prev;
      const next = new Set(prev);
      if (open) next.delete(group); else next.add(group);
      return next;
    });
  }, []);
  const groupOf = useCallback((i: number) => {
    const b = bodies[i];
    return b ? lookOf(doc, b).group : undefined;
  }, [bodies, doc]);

  const renderBodyRow = (b: BodyResult, i: number) => {
    if (!fresh) {
      const bNodeIdx = refOf(b).node;
      // #2030: During Undo recalculation (`!fresh`), `doc.nodes` may already have dropped `bNodeIdx`
      // while stale `bodies` still references it; fall back to `evaluated` / `namesDoc` so raw `b2` never flashes.
      const liveDoc = doc.nodes[bNodeIdx]
        ? doc
        : evaluated.nodes[bNodeIdx]
          ? evaluated
          : namesDoc.nodes[bNodeIdx]
            ? namesDoc
            : (doc.nodes.length ? doc : namesDoc);
      const rawStaleName = formatBodyTopologyName(formatStudioBodyName(liveDoc, b, bodies, locale), b, t('common.surface'));
      const staleName = formatTreeFeatureLabel(rawStaleName, locale, liveDoc.parameters);
      const staleDisplay = formatTreeFeatureLabel(formatTreeBodyDisplayName(rawStaleName), locale, liveDoc.parameters);
      const staleHollowLast = resolveHollowFeatureLabel(liveDoc.nodes, bNodeIdx, locale);
      const rawStaleLast = staleHollowLast ?? lastFeature(liveDoc, b);
      const staleLast = staleHollowLast ?? (rawStaleLast ? formatTreeFeatureLabel(rawStaleLast, locale, liveDoc.parameters) : null);
      const showStaleLast = Boolean(staleLast && staleLast !== staleName && staleLast !== staleDisplay && formatTreeBodyDisplayName(staleLast) !== staleDisplay);
      return <div key={b.key} className="ol-row stale" aria-busy="true" title={busy ? t('hud.tree.evaluatingBodyTip', { name: staleName }) : t('hud.tree.failedBodyTip', { name: staleName })}>
        <span className="ol-eye" /><span className="ol-swatch" /><span className="ol">{renderPreservedBodyLabel(staleDisplay, staleLast, showStaleLast)}</span></div>;
    }
    const sel = selectedSet.has(i), look = lookOf(doc, b), locked = isBodyLocked(doc, b);
    const pick = (e: React.MouseEvent) => {
      clearEditNode?.();
      setDirectSel([]);
      setInstanceSel([]);
      const nextBodies = resolveTreeBodyClickSelection(
        selectedBodies(selection),
        i,
        bodies.length,
        { shiftKey: e.shiftKey, metaKey: e.metaKey || Boolean(multiPickActive), ctrlKey: e.ctrlKey },
        anchorIndexRef.current,
      );
      if (!e.shiftKey) anchorIndexRef.current = i;
      setSelection({ faces: [], edges: [], bodies: [...nextBodies] });
    };
    const bodyRef = refOf(b);
    const steps = resolveBodyTreeSteps(evaluated.nodes, bodyRef.node, bodyRef.side), open = expandedSet.has(b.key);
    const hasHighlightedStep = steps.some(k => highlightedNodeSet.has(k));
    const hollowLast = resolveHollowFeatureLabel(doc.nodes, refOf(b).node, locale);
    const rawLast = hollowLast ?? lastFeature(doc, b);
    const terminalNode = doc.nodes[refOf(b).node];
    const last = hollowLast
      ?? (rawLast
        ? formatTreeFeatureLabel(rawLast, locale, doc.parameters)
        : (terminalNode && 'made' in terminalNode && terminalNode.made?.command === 'mirror' ? t('cmd.mirror') : null));
    const rawName = formatBodyTopologyName(formatStudioBodyName(doc, b, bodies, locale), b, t('common.surface'));
    const name = formatTreeFeatureLabel(rawName, locale, doc.parameters);
    const displayName = formatTreeFeatureLabel(formatTreeBodyDisplayName(rawName), locale, doc.parameters);
    const showLast = Boolean(last && last !== name && last !== displayName && formatTreeBodyDisplayName(last) !== displayName);
    const fullLabel = last ? `${name} · ${last}` : name;
    const opacityPct = look.opacity !== undefined && look.opacity < 1 ? Math.round(look.opacity * 100) : null;
    const toggleVisibility = () => {
      const nextHidden = !look.hidden;
      const targets = sel && selectedList.length > 1 ? selectedList : [i];
      const nextDoc = targets.length > 1
        ? applyBulkBodyVisibility(doc, bodies, targets, nextHidden)
        : withLook(doc, b, { hidden: nextHidden });
      if (!commitVisibility(nextDoc)) return;
      if (nextHidden) setSelection(emptySel);
    };
    const toggleLock = () => {
      const nextLocked = !locked;
      const targets = sel && selectedList.length > 1 ? selectedList : [i];
      const nextDoc = targets.length > 1
        ? applyBulkBodyLock(doc, bodies, targets, nextLocked)
        : withBodyLocked(doc, b, nextLocked);
      commit(nextDoc);
    };
    const handleBodyContextMenu = openBodyMenu ? (e: MouseEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setDirectSel([]);
      setInstanceSel([]);
      const targetBodies = resolveTreeBodyContextSelection(selectedBodies(selection), i);
      setSelection({ faces: [], edges: [], bodies: [...targetBodies] });
      const menuTitle = targetBodies.length > 1 ? t('tree.bodiesMenuTitle', { count: targetBodies.length }) : name.toUpperCase();
      openBodyMenu(e, targetBodies, menuTitle);
    } : undefined;
    return <div className={'ol-row' + (sel ? ' sel' : '') + (hasHighlightedStep ? ' has-param-reader' : '') + (look.hidden ? ' hidden-obj' : '') + (look.ghost ? ' ghost-obj' : '') + (locked ? ' locked-obj' : '')} data-body-locked={locked ? 'true' : undefined} data-body-selected={sel ? 'true' : undefined} onClick={e => { if (!(e.target as HTMLElement).closest('button, input, a')) pick(e); }} onContextMenu={handleBodyContextMenu} onMouseEnter={() => setRowHover(i)} onMouseLeave={() => setRowHover(h => h === i ? null : h)}>
      <button className="ol-caret" aria-label={open ? t('tree.hideFeatures') : t('tree.showFeatures')} disabled={steps.length < 2} onClick={() => setOpen(b.key, !open)}><Icon name={open ? 'expand_more' : 'chevron_right'} small /></button>
      <button className="ol-eye ol-eye-vis" aria-label={look.hidden ? t('tree.showBody') : t('tree.hideBody')} data-tip={look.hidden ? t('tree.show') : t('tree.hide')}
        onClick={toggleVisibility}><Icon name={look.hidden ? 'visibility_off' : 'visibility'} small /></button>
      <button className={'ol-eye ol-eye-ghost' + (look.ghost ? ' on' : '')} aria-label={look.ghost ? t('tree.disableGhostNamed', { name }) : t('tree.ghostPassThroughNamed', { name })} aria-pressed={!!look.ghost} data-tip={look.ghost ? t('tree.disableGhost') : t('tree.ghostPassThrough')}
        onClick={() => commitVisibility(withLook(doc, b, { ghost: !look.ghost }))}><Icon name="ghost" small /></button>
      <ToolIconButton
        size="tiny"
        className={'ol-eye ol-eye-lock' + (locked ? ' on' : '')}
        aria-label={locked ? t('tree.unlockNamed', { name }) : t('tree.lockNamed', { name })}
        aria-pressed={locked}
        data-tip={locked ? t('tree.unlockBody') : t('tree.lockBody')}
        onClick={toggleLock}
      >
        <Icon name={locked ? 'lock' : 'lock_open'} small />
      </ToolIconButton>
      <span className="ol-swatch" style={look.color ? { background: look.color } : undefined} />
      {renaming === b.key
        ? <input className="ol-name-edit" autoFocus defaultValue={name} aria-label={t('inspector.body.nameAria')}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              const trimmed = e.currentTarget.value.trim();
              if (trimmed && trimmed !== name) commit(withLook(doc, b, { name: trimmed }));
              setRenaming(null);
            } else if (e.key === 'Escape') {
              setRenaming(null);
            }
            e.stopPropagation();
          }}
          onBlur={e => {
            const trimmed = e.currentTarget.value.trim();
            if (trimmed && trimmed !== name) commit(withLook(doc, b, { name: trimmed }));
            setRenaming(null);
          }} />
        : <button
          data-browser-body-key={b.key}
          ref={row => registerBodyRow?.(b.key, row)}
          className={'ol' + (sel ? ' sel' : '')}
          onClick={pick}
          onDoubleClick={() => setRenaming(b.key)}
          onKeyDown={e => {
            if (e.key === 'F2') {
              e.preventDefault();
              e.stopPropagation();
              setRenaming(b.key);
            }
          }}
          onContextMenu={handleBodyContextMenu}
          title={t('tree.bodyRowTip', { label: fullLabel, locked: locked ? t('tree.bodyRowLocked') : '' })}
        >
          <Icon name="cad-body-cube" small className="ol-body-cube" />{renderPreservedBodyLabel(displayName, last, showLast)}</button>}
      {opacityPct !== null && <span className="ol-opacity" title={t('tree.bodyOpacity')}>{opacityPct}%</span>}
      {meshBadges(i, b, steps)}
      {deleteBody && renaming !== b.key && (
        <ToolIconButton
          size="tiny"
          className="ol-del"
          data-tree-delete="body"
          data-body-delete={b.key}
          disabled={locked}
          aria-label={t('tree.deleteBodyTip', { name })}
          data-tip={locked ? t('tree.unlockBeforeDeleteTip', { name }) : t('tree.deleteBodyTip', { name })}
          title={locked ? t('tree.unlockBeforeDeleteTip', { name }) : t('tree.deleteBodyTip', { name })}
          onClick={event => {
            event.stopPropagation();
            if (!locked) deleteBody(i);
          }}
        >
          <Icon name="delete" small className="size-4" />
        </ToolIconButton>
      )}
    </div>;
  };

  const renderStep = (i: number, k: number) => {
    const stepNodes = doc.nodes.length ? doc.nodes : evaluated.nodes;
    const stepNode = stepNodes[k] ?? evaluated.nodes[k];
    const rawStepLabel = featureLabel(stepNode, k, stepNodes);
    const enrichedStepLabel =
      stepNode?.kind === 'chamfer'
      && typeof stepNode.distance === 'number'
      && typeof stepNode.distance2 === 'number'
      && Math.abs(stepNode.distance2 - stepNode.distance) > 1e-6
      && !rawStepLabel.includes('×')
        ? `${rawStepLabel} × ${Math.round(stepNode.distance2 * 100) / 100}`
        : rawStepLabel;
    const stepLabel = resolveHollowFeatureLabel(stepNodes, k, locale)
      ?? formatTreeFeatureLabel(enrichedStepLabel, locale, doc.parameters);
    const isReader = highlightedNodeSet.has(k);
    const canSuppressStep = Boolean(
      toggleSuppress
      && stepNode
      && stepNode.kind !== 'sketch'
      && stepNode.kind !== 'driven-sketch'
      && stepNode.kind !== 'split'
      && stepNode.kind !== 'separate',
    );
    const isSuppressed = Boolean(stepNode?.suppressed);
    const isStepSelected = isBodyStepRowSelected(editNode, k, i, selection.bodies);
    const handleStepContextMenu = openStepMenu ? (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      openStepMenu(event, k);
    } : undefined;
    return <div className={'ol-row ol-step-row' + (isStepSelected ? ' sel' : '') + (isSuppressed ? ' hidden-obj' : '')} onContextMenu={handleStepContextMenu}>
      <button
        data-node-index={k}
        data-param-reader={isReader ? 'true' : undefined}
        className={'ol ol-step' + (isStepSelected ? ' sel' : '') + (isReader ? ' param-reader-highlight' : '')}
        onPointerDown={rememberFocus}
        onClick={event => { event.stopPropagation(); editFeature(k, i, event); }}
        onContextMenu={handleStepContextMenu}
        title={stepLabel}
      >
        <span className={'tree-status-dot ' + (isSuppressed ? 'tree-status-suppressed' : 'tree-status-ok')} data-tree-status={isSuppressed ? 'suppressed' : 'ok'} aria-hidden="true" /><Icon name={iconFor(stepNode)} small />{renderPreservedStepLabel(stepLabel)}{isSuppressed && <span className="tree-status-pill tree-status-suppressed">{t('tree.status.suppressed')}</span>}
      </button>
      {canSuppressStep && (
        <ToolIconButton
          size="tiny"
          className={'ol-eye' + (isSuppressed ? ' on' : '')}
          data-step-suppress={k}
          aria-pressed={isSuppressed}
          aria-label={isSuppressed ? `${t('history.unsuppress')} ${stepLabel}` : `${t('history.suppress')} ${stepLabel}`}
          data-tip={isSuppressed ? t('history.unsuppress') : t('history.suppress')}
          onClick={event => {
            event.stopPropagation();
            toggleSuppress?.(k);
          }}
        >
          <Icon name={isSuppressed ? 'visibility_off' : 'visibility'} small />
        </ToolIconButton>
      )}
    </div>;
  };

  const renderGroupRow = (group: string, bodyIndices: readonly number[], isExpanded: boolean) => {
    const allHidden = bodyIndices.length > 0 && bodyIndices.every(i => bodies[i] && lookOf(doc, bodies[i]).hidden);
    const anySelected = bodyIndices.some(i => selectedSet.has(i));
    const toggleGroupHidden = () => {
      const nextHidden = !allHidden;
      const nextDoc = bodyIndices.reduce((d, i) => (bodies[i] ? withLook(d, bodies[i], { hidden: nextHidden }) : d), doc);
      if (!commitVisibility(nextDoc)) return;
      if (nextHidden && anySelected) setSelection(emptySel);
    };
    const pickGroup = (e: React.MouseEvent) => {
      const visible = bodyIndices.filter(i => bodies[i] && !lookOf(doc, bodies[i]).hidden);
      if (!visible.length) return;
      clearEditNode?.();
      setDirectSel([]); setInstanceSel([]);
      setSelection(prev => e.shiftKey
        ? { faces: [], edges: [], bodies: [...new Set([...selectedBodies(prev), ...visible])] }
        : { faces: [], edges: [], bodies: visible });
    };
    return <div className={'ol-row ol-group' + (anySelected ? ' sel' : '') + (allHidden ? ' hidden-obj' : '')} data-body-group={group}>
      <button className="ol-caret" aria-label={isExpanded ? t('tree.group.collapseAria', { group }) : t('tree.group.expandAria', { group })} aria-expanded={isExpanded} onClick={() => setGroupOpen(group, !isExpanded)}>
        <Icon name={isExpanded ? 'expand_more' : 'chevron_right'} small />
      </button>
      <button className="ol-eye" aria-label={allHidden ? t('tree.group.showAria', { group }) : t('tree.group.hideAria', { group })} data-tip={allHidden ? t('tree.group.showTip') : t('tree.group.hideTip')} onClick={toggleGroupHidden}>
        <Icon name={allHidden ? 'visibility_off' : 'visibility'} small />
      </button>
      <button className={'ol ol-group-btn' + (anySelected ? ' sel' : '')} onClick={pickGroup} onDoubleClick={() => setGroupOpen(group, !isExpanded)} title={t('tree.group.rowTitle', { group, count: bodyIndices.length })}>
        <Icon name="folder_open" small />
        <span className="ol-label">{group}</span>
        <span className="ol-group-count">{bodyIndices.length}</span>
      </button>
    </div>;
  };

  return {
    bodiesHeadLabel: t('tree.bodiesSection'),
    renderGroup: renderGroupRow,
    renderBody: (i: number) => renderBodyRow(bodies[i], i),
    renderStep,
    stepsOf,
    groupOf,
    collapsedGroups,
    setGroupOpen,
    /** The caret's rule: a body with fewer than two steps does not open. */
    expandable: (i: number) => fresh && stepsOf(i).length >= 2,
    setOpen,
    expandedSet,
    renaming,
  };
}

export type BodyRowRenderers = ReturnType<typeof useBodyRowRenderers>;

/** Render a flattened body / body-group / body-step / bodies-head row. */
export function renderBodyTreeRow(r: BodyRowRenderers, row: ModelTreeRow) {
  const { data } = row;
  if (data.kind === 'head') return <div className="ol-head">{r.bodiesHeadLabel}</div>;
  if (data.kind === 'body-group') return r.renderGroup(data.group, data.bodyIndices, !!row.expanded);
  if (data.kind === 'body') return r.renderBody(data.bodyIndex);
  if (data.kind === 'body-step') return r.renderStep(data.bodyIndex, data.node);
  return null;
}

const NONE: readonly never[] = [];
const NO_PATHS: ReadonlySet<string> = new Set();

/** The body rows alone (as their own virtualized tree); the Studio panel renders them inside the unified ModelBrowser tree. */
const DIMENSION_TOKEN_SOURCE = '(?:[Ø∅R]\\s*\\d+(?:\\.\\d+)?(?:\\s*[×x]\\s*\\d+(?:\\.\\d+)?)*(?:\\s*(?:mm|in|°|deg))?|\\d+(?:\\.\\d+)?(?:\\s*[×x]\\s*\\d+(?:\\.\\d+)?)+(?:\\s*(?:mm|in|°|deg))?|\\d+(?:\\.\\d+)?\\s*(?:mm|in|°|deg))';
const TRAILING_DIMENSION_RE = new RegExp(`^(.*?)(?:\\s+)(${DIMENSION_TOKEN_SOURCE})$`);
const MID_DOT_DIMENSION_RE = new RegExp(`^(.*?)(?:\\s+)(${DIMENSION_TOKEN_SOURCE})(?:\\s*·\\s*.+)$`);

/**
 * Split a tree feature label into its truncatable prefix and a non-truncatable key
 * dimension/spec token (e.g. `"Mounting boss Ø10 × 18 · 4 ribs"` -> `{ prefix: "Mounting boss", dimension: "Ø10 × 18" }`)
 * so narrow model-tree rows ellipsize the name rather than clipping key dimensions (#597, #703).
 */
export function splitTrailingFeatureDimension(label: string): { prefix: string; dimension: string | null } {
  const trimmed = label.trim();
  const trailing = TRAILING_DIMENSION_RE.exec(trimmed);
  if (trailing && trailing[1].trim()) {
    return { prefix: trailing[1].trimEnd(), dimension: trailing[2] };
  }
  const midDot = MID_DOT_DIMENSION_RE.exec(trimmed);
  if (midDot && midDot[1].trim()) {
    return { prefix: midDot[1].trimEnd(), dimension: midDot[2] };
  }
  return { prefix: label, dimension: null };
}

const OL_LABEL_FLEX_STYLE = { display: 'inline-flex', alignItems: 'center', minWidth: 0, maxWidth: '100%' } as const;
const OL_LABEL_TRUNCATE_STYLE = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } as const;
const OL_LABEL_DIM_STYLE = { flexShrink: 0, whiteSpace: 'nowrap', marginLeft: 4 } as const;
const TRAILING_MEMBER_NUM_RE = /^(.+?)\s+(#\d+)$/;

export function renderPreservedBodyLabel(displayName: string, last: string | null, showLast: boolean) {
  // Always keep compact frame member index (`#1`..`#8`) visible at the right edge (#1398).
  const memberNumMatch = TRAILING_MEMBER_NUM_RE.exec(displayName);
  if (memberNumMatch) {
    return (
      <span className="ol-label" style={OL_LABEL_FLEX_STYLE}>
        <span style={OL_LABEL_TRUNCATE_STYLE}>{memberNumMatch[1]}</span>
        <span className="muted font-mono" style={OL_LABEL_DIM_STYLE}>{memberNumMatch[2]}</span>
      </span>
    );
  }
  if (showLast && last) {
    const split = splitTrailingFeatureDimension(last);
    // Avoid splitting parenthesized qualifiers (e.g. `통풍구 (직선 슬롯) 3 mm`) or short prefixes
    // into 3 flex segments that break mid-parenthesis (`돌출 8 · 통풍구 (... 3 mm`, #1990/#1992).
    if (split.dimension && split.dimension.length <= 6 && split.prefix.length >= 6 && !split.prefix.includes('(')) {
      return (
        <span className="ol-label" style={OL_LABEL_FLEX_STYLE}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '0 1 auto', minWidth: 0 }}>
            {displayName}
          </span>
          <span className="muted" style={{ ...OL_LABEL_TRUNCATE_STYLE, marginLeft: 4 }}>· {split.prefix}</span>
          <span className="muted" style={OL_LABEL_DIM_STYLE}>{split.dimension}</span>
        </span>
      );
    }
    return <span className="ol-label">{displayName}<span className="muted"> · {last}</span></span>;
  }
  const split = splitTrailingFeatureDimension(displayName);
  // Avoid squeezing short Korean/English sheet-metal prefixes down to 1 char (`판... 90°`, `J... 10 × 15`, #1401).
  if (split.dimension && split.dimension.length <= 6 && split.prefix.length >= 6 && !split.prefix.includes('(')) {
    return (
      <span className="ol-label" style={OL_LABEL_FLEX_STYLE}>
        <span style={{ ...OL_LABEL_TRUNCATE_STYLE, minWidth: '58%' }}>{split.prefix}</span>
        <span style={OL_LABEL_DIM_STYLE}>{split.dimension}</span>
      </span>
    );
  }
  return <span className="ol-label">{displayName}</span>;
}

export function renderPreservedStepLabel(stepLabel: string) {
  const split = splitTrailingFeatureDimension(stepLabel);
  // Keep parenthesized qualifiers (`통풍구 (직선 슬롯) 3 mm`) and compact Korean feature names with
  // wide dual dimensions (`마운팅 보스 Ø10 × 14`) on a single clean ellipsis span instead of crushing
  // the feature name into `마운팅 ... Ø10 × 14` or `통풍구 (직... 3 mm` (#1990/#1992).
  if (
    !split.dimension
    || split.prefix.length < 6
    || split.dimension.length > 8
    || split.prefix.includes('(')
    || (split.dimension.length > 6 && split.prefix.length <= 8)
  ) {
    return <span className="ol-label">{stepLabel}</span>;
  }
  return (
    <span className="ol-label" style={OL_LABEL_FLEX_STYLE}>
      <span style={OL_LABEL_TRUNCATE_STYLE}>{split.prefix}</span>
      <span style={OL_LABEL_DIM_STYLE}>{split.dimension}</span>
    </span>
  );
}

export function BodyBrowserRows(props: BodyBrowserRowsProps) {
  const r = useBodyRowRenderers(props);
  const { bodies, fresh } = props.model;
  const rows = useMemo(() => flattenModelTree({
    bodies, fresh, expandedBodies: r.expandedSet, bodySteps: r.stepsOf,
    bodyGroupOf: r.groupOf, collapsedBodyGroups: r.collapsedGroups,
    planes: NONE, sketches: NONE, skeletons: NONE, instances: NONE, openPaths: NO_PATHS, singleSelectedInstance: null, cuts: NONE, direct: NONE,
  }), [bodies, fresh, r.expandedSet, r.stepsOf, r.groupOf, r.collapsedGroups]);
  const pinned = useMemo(() => (props.rows.renaming ? [`body:${props.rows.renaming}`] : []), [props.rows.renaming]);
  return <ModelTree label="Bodies" rows={rows} pinnedKeys={pinned} renderRow={row => renderBodyTreeRow(r, row)}
    expandableOf={row => (row.data.kind === 'body' ? r.expandable(row.data.bodyIndex) : row.data.kind === 'body-group' ? true : undefined)}
    onExpand={(row, expand) => {
      if (row.data.kind === 'body-group') { r.setGroupOpen(row.data.group, expand); return true; }
      if (row.data.kind !== 'body' || !r.expandable(row.data.bodyIndex)) return false;
      r.setOpen(row.data.bodyKey, expand);
      return true;
    }} />;
}
