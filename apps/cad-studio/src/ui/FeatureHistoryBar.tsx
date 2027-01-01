import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type MouseEvent,
  type MouseEventHandler,
  type PointerEventHandler,
  type RefObject,
  type SetStateAction,
  type SyntheticEvent,
} from 'react';
import { featureLabel, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import {
  createHistoryDisplayGroup,
  expandGroupForNode,
  projectHistoryDisplayItems,
  renameHistoryDisplayGroup,
  stepHistoryKeyboardFocus,
  toggleHistoryDisplayGroupCollapsed,
  ungroupHistoryDisplayGroup,
  type HistoryDisplayGroup,
  type HistoryDisplayGroupItem,
  type Selection,
} from '@barocss/cad-model/app';
import { iconFor } from './featureIcon';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { Icon } from './atoms';
import { buildHistoryChipSummary } from './historyChipSummary';
import { isHollowOwnedShellNode } from '../features/mesh/meshConversionAndHollowGuards';
import { rollbackMarkerFromPointerX, type HistoryChipSpan } from './historyRollbackDrag';
import { HISTORY_CHIP_STRIDE_PX, useHorizontalVirtualWindow, VIRTUALIZATION_THRESHOLD } from './useVirtualWindow';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToolIconButton } from '@/components/ui/tool-button';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
export type HistoryMenuTarget = { at: { x: number; y: number }; index: number; focus?: HTMLElement | null; opener: HTMLButtonElement };

/**
 * Computes downstream feature indices that are implicitly inactive because an upstream parent
 * feature is explicitly (or transitively) suppressed (#1434).
 */
export function computeImplicitlySuppressedNodes(nodes: readonly ModelNode[]): ReadonlySet<number> {
  const effectiveSuppressed = new Set<number>();
  const implicit = new Set<number>();
  const refsOf = (node: ModelNode): number[] => {
    const out: number[] = [];
    const rec = node as unknown as Record<string, unknown>;
    const pushRef = (val: unknown) => {
      if (typeof val === 'number' && Number.isInteger(val) && val >= 0) {
        out.push(val);
      } else if (val && typeof val === 'object' && 'node' in val && typeof (val as { node: unknown }).node === 'number') {
        out.push((val as { node: number }).node);
      }
    };
    pushRef(rec.parent);
    pushRef(rec.left);
    pushRef(rec.right);
    pushRef(rec.tool);
    pushRef(rec.target);
    pushRef(rec.sketch);
    pushRef(rec.profile);
    pushRef(rec.path);
    pushRef(rec.on);
    pushRef(rec.source);
    pushRef(rec.base);
    pushRef(rec.plateA);
    pushRef(rec.plateB);
    if (Array.isArray(rec.sections)) {
      for (const sec of rec.sections) {
        if (typeof sec === 'number') pushRef(sec);
        else if (sec && typeof sec === 'object' && 'sketch' in sec) pushRef((sec as { sketch: unknown }).sketch);
      }
    }
    if (Array.isArray(rec.tools)) {
      for (const tool of rec.tools) pushRef(tool);
    }
    if (Array.isArray(rec.targets)) {
      for (const target of rec.targets) pushRef(target);
    }
    return out;
  };
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    if (node.suppressed) {
      effectiveSuppressed.add(i);
      continue;
    }
    const deps = refsOf(node);
    if (deps.some(depIdx => depIdx < i && effectiveSuppressed.has(depIdx))) {
      effectiveSuppressed.add(i);
      implicit.add(i);
    }
  }
  return implicit;
}

/** A busy bar's clicks stop at the bar, except the rollback 'Keep later' toggle which stays interactive during feature creation (#1434). */
function swallow(e: SyntheticEvent) {
  const target = e.target as Element | null;
  if (target && typeof target.closest === 'function' && target.closest('[data-keep-later-toggle="true"]')) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
}

interface FeatureHistoryBarProps {
  /** A command runs or a sketch is open: the bar is shown dimmed and takes no input (roadmap 21). */
  busy?: boolean;
  doc: StudioDoc;
  selection: Selection;
  editNode: number | null;
  highlightedNodeIndices?: readonly number[];
  marker: number | null;
  keepLater?: boolean;
  source: { innerSteps: ReadonlySet<number>; freeSketches: readonly number[] };
  layout: { historyBar: RefObject<HTMLDivElement | null>; historyRows: boolean; setHistoryRows: Dispatch<SetStateAction<boolean>>; historyLabels: boolean; setHistoryLabels: Dispatch<SetStateAction<boolean>>; historyHidden: number };
  actions: { pickProfile(index: number, additive: boolean): void; openHistorySketch(index: number, opener: HTMLButtonElement): void; setMarker(marker: number | null): void; setKeepLater?(keep: boolean): void; setHistoryMenu(target: HistoryMenuTarget): void; openHistoryFeature: MouseEventHandler<HTMLButtonElement>; rememberFocus: PointerEventHandler<HTMLButtonElement>; takeFocus(event: MouseEvent<HTMLButtonElement>): HTMLElement | null; onHoverNode?(index: number | null): void };
}

export function FeatureHistoryBar({ busy = false, doc, selection, editNode, highlightedNodeIndices, marker, keepLater = true, source, layout, actions }: FeatureHistoryBarProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const { innerSteps, freeSketches } = source;
  const { historyBar, historyRows, setHistoryRows, historyLabels, setHistoryLabels, historyHidden } = layout;
  const { pickProfile, openHistorySketch, setMarker, setKeepLater, setHistoryMenu, openHistoryFeature, rememberFocus, takeFocus, onHoverNode } = actions;
  const totalNodes = doc.nodes.length, markerAt = marker ?? totalNodes;
  const freeSketchSet = useMemo(() => new Set(freeSketches), [freeSketches]);
  const selectedSketchSet = useMemo(() => new Set(selection.sketches ?? []), [selection.sketches]);
  const readerNodeSet = useMemo(() => new Set(highlightedNodeIndices ?? []), [highlightedNodeIndices]);
  const implicitlySuppressedSet = useMemo(() => computeImplicitlySuppressedNodes(doc.nodes), [doc.nodes]);

  const visibleNodeIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < doc.nodes.length; i++) {
      if (innerSteps.has(i)) continue;
      if (isHollowOwnedShellNode(doc.nodes, i)) continue;
      const n = doc.nodes[i];
      if ((n.kind === 'sketch' || n.kind === 'driven-sketch') && !freeSketchSet.has(i)) continue;
      indices.push(i);
    }
    return indices;
  }, [doc.nodes, innerSteps, freeSketchSet]);

  const visiblePosByNodeIndex = useMemo(() => {
    const map = new Map<number, number>();
    visibleNodeIndices.forEach((nodeIdx, pos) => map.set(nodeIdx, pos));
    return map;
  }, [visibleNodeIndices]);

  // Session-only named display groups (#764): pure display metadata keyed by stable featureId,
  // never mutating doc.nodes, geometry, references, or document Undo/Redo history.
  const [groups, setGroups] = useState<readonly HistoryDisplayGroup[]>([]);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [rangeStart, setRangeStart] = useState<number>(visibleNodeIndices[0] ?? 0);
  const [rangeEnd, setRangeEnd] = useState<number>(visibleNodeIndices[Math.min(2, Math.max(0, visibleNodeIndices.length - 1))] ?? 0);
  const [filterQuery, setFilterQuery] = useState('');
  const [groupNotice, setGroupNotice] = useState<string | null>(null);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [pendingJumpNode, setPendingJumpNode] = useState<number | null>(null);
  const [draggingMarker, setDraggingMarker] = useState(false);
  const markerDragRef = useRef<{ startX: number; moved: boolean } | null>(null);
  const barRootRef = useRef<HTMLDivElement | null>(null);

  // Keep range dropdown defaults valid when visible steps change.
  useEffect(() => {
    if (visibleNodeIndices.length === 0) return;
    if (!visibleNodeIndices.includes(rangeStart)) setRangeStart(visibleNodeIndices[0]);
    if (!visibleNodeIndices.includes(rangeEnd)) setRangeEnd(visibleNodeIndices[visibleNodeIndices.length - 1]);
  }, [visibleNodeIndices, rangeStart, rangeEnd]);

  // When a jump target expands a collapsed group, focus and open the target chip on next frame.
  useEffect(() => {
    if (pendingJumpNode === null) return;
    const target = pendingJumpNode;
    setPendingJumpNode(null);
    const bar = historyBar.current;
    if (!bar) return;
    const btn = bar.querySelector<HTMLButtonElement>(`button[data-node-index="${target}"]`);
    if (btn) {
      btn.scrollIntoView({ block: 'nearest', inline: 'center' });
      btn.focus();
      btn.click();
    }
  }, [pendingJumpNode, groups, historyBar]);

  const projected = useMemo(
    () => projectHistoryDisplayItems(doc, visibleNodeIndices, groups, { marker, query: filterQuery }),
    [doc, visibleNodeIndices, groups, marker, filterQuery],
  );

  const hasGroupsOrFilter = projected.activeGroupCount > 0 || filterQuery.trim().length > 0;
  const virtualExpanded = !hasGroupsOrFilter && visibleNodeIndices.length > VIRTUALIZATION_THRESHOLD && historyRows && !historyLabels;
  const virtualCollapsed = !hasGroupsOrFilter && visibleNodeIndices.length > VIRTUALIZATION_THRESHOLD && !historyRows;
  const collapsedRenderLimit = VIRTUALIZATION_THRESHOLD;
  const hWindow = useHorizontalVirtualWindow(historyBar, virtualExpanded, visibleNodeIndices.length, HISTORY_CHIP_STRIDE_PX);

  const handleCreateGroup = () => {
    const res = createHistoryDisplayGroup(doc, visibleNodeIndices, groups, {
      name: groupNameInput,
      startIndex: rangeStart,
      endIndex: rangeEnd,
    });
    if (!res.ok) {
      setGroupNotice(res.reason);
      return;
    }
    setGroups(res.groups);
    setGroupNameInput('');
    setGroupNotice(`Created display group "${res.group.name}" (${res.group.featureIds.length} steps).`);
  };

  const commitRename = (groupId: string) => {
    const res = renameHistoryDisplayGroup(groups, groupId, renameDraft);
    if (!res.ok) {
      setGroupNotice(res.reason);
      return;
    }
    setGroups(res.groups);
    setRenamingGroupId(null);
    setRenameDraft('');
    setGroupNotice(`Renamed group to "${res.group.name}".`);
  };

  const jumpToFeature = (nodeIndex: number) => {
    setGroups(prev => expandGroupForNode(doc, prev, nodeIndex));
    setFilterQuery('');
    setPendingJumpNode(nodeIndex);
  };

  const handleHistoryKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
    const currentKey = target?.closest<HTMLElement>('[data-history-focus-key]')?.dataset.historyFocusKey ?? null;
    const nextKey = stepHistoryKeyboardFocus(projected.items, currentKey, e.key === 'ArrowRight' ? 1 : -1);
    if (!nextKey || !historyBar.current) return;
    const nextEl = historyBar.current.querySelector<HTMLElement>(`[data-history-focus-key="${CSS.escape(nextKey)}"]`);
    if (nextEl) {
      e.preventDefault();
      nextEl.focus();
      nextEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const renderChip = (i: number) => {
    const n = doc.nodes[i];
    const isReader = readerNodeSet.has(i);
    const visiblePos = visiblePosByNodeIndex.get(i);
    const summary = buildHistoryChipSummary(
      doc,
      i,
      markerAt,
      locale,
      visiblePos !== undefined ? { index: visiblePos, total: visibleNodeIndices.length } : undefined,
    );
    const hoverProps = onHoverNode
      ? { onMouseEnter: () => onHoverNode(i), onMouseLeave: () => onHoverNode(null) }
      : {};
    if (n.kind === 'rounded-rectangle-inset') {
      return (
        <button key={i} data-node-index={i} data-node-kind={n.kind} data-history-focus-key={`step:${i}`} data-param-reader={isReader ? 'true' : undefined} type="button" aria-label={summary.label} className={'hs sketch' + (i >= markerAt ? ' rolled' : '') + (isReader ? ' param-reader-highlight' : '')}
          title={summary.tooltip} data-tip={summary.label} data-tip-desc={summary.desc} {...hoverProps}
          onPointerDown={rememberFocus} onDoubleClick={() => setMarker(i + 1 >= totalNodes ? null : i + 1)}
          onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setHistoryMenu({ at: { x: e.clientX, y: e.clientY }, index: i, focus: takeFocus(e), opener: e.currentTarget }); }}>
          <span className="hs-node-badge"><Icon name="cad-sketch" small /></span>{historyLabels && <span className="hs-label">{summary.label}</span>}
        </button>
      );
    }
    if (n.kind === 'sketch' || n.kind === 'driven-sketch') {
      return (
        // A finished sketch no feature uses yet: click picks it as a profile (Shift adds) and opens its editor.
        <button key={i} data-node-index={i} data-node-kind={n.kind} data-history-focus-key={`step:${i}`} data-param-reader={isReader ? 'true' : undefined} aria-label={summary.label} className={'hs sketch' + (i >= markerAt ? ' rolled' : '') + (selectedSketchSet.has(i) ? ' picked' : '') + (editNode === i ? ' edit' : '') + (isReader ? ' param-reader-highlight' : '')} title={summary.tooltip} data-tip={summary.label} data-tip-desc={summary.desc} {...hoverProps}
          onPointerDown={rememberFocus} onClick={e => { pickProfile(i, e.shiftKey); openHistorySketch(i, e.currentTarget); }} onDoubleClick={() => setMarker(i + 1 >= totalNodes ? null : i + 1)}
          onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setHistoryMenu({ at: { x: e.clientX, y: e.clientY }, index: i, focus: takeFocus(e), opener: e.currentTarget }); }}>
          <span className="hs-node-badge"><Icon name="cad-sketch" small /></span>{historyLabels && <span className="hs-label">{summary.label}</span>}</button>
      );
    }
    const isImplicitlySuppressed = !n.suppressed && implicitlySuppressedSet.has(i);
    const chipTooltip = isImplicitlySuppressed
      ? `${summary.tooltip} · ${t('historyBar.implicitlySuppressedTooltip')}`
      : summary.tooltip;
    const chipDesc = isImplicitlySuppressed
      ? `${summary.desc ? `${summary.desc} · ` : ''}${t('historyBar.implicitlySuppressed')}`
      : summary.desc;
    return (
      <button key={i} type="button" data-node-index={i} data-node-kind={n.kind} data-history-focus-key={`step:${i}`} data-param-reader={isReader ? 'true' : undefined} data-implicitly-suppressed={isImplicitlySuppressed ? 'true' : undefined} aria-label={summary.label} className={'hs' + (i >= markerAt ? ' rolled' : '') + (editNode === i ? ' edit' : '') + (isReader ? ' param-reader-highlight' : '') + (n.suppressed ? ' suppressed' : '') + (isImplicitlySuppressed ? ' implicitly-suppressed' : '') + (n.rematched || n.held ? ' rematched' : '')} title={chipTooltip} data-tip={summary.label} data-tip-desc={chipDesc} {...hoverProps}
        onPointerDown={rememberFocus} onClick={openHistoryFeature} onDoubleClick={() => setMarker(i + 1 >= totalNodes ? null : i + 1)}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setHistoryMenu({ at: { x: e.clientX, y: e.clientY }, index: i, focus: takeFocus(e), opener: e.currentTarget }); }}>
        <span className={"hs-node-badge " + (n.held ? "is-failed" : n.suppressed || isImplicitlySuppressed ? "is-suppressed" : n.rematched ? "is-warn" : "is-ok")} data-suppressed-badge={(n.suppressed || isImplicitlySuppressed) ? "true" : undefined}><Icon name={iconFor(n)} small />{(n.suppressed || isImplicitlySuppressed) && <span className="hs-suppressed-mark" aria-hidden="true">⊘</span>}</span>{historyLabels && <span className="hs-label">{summary.label}</span>}</button>
    );
  };

  const renderGroupItem = (item: HistoryDisplayGroupItem) => {
    const { group, memberIndices, issueIndices } = item;
    const warningIndices = issueIndices.filter(idx => !doc.nodes[idx]?.suppressed);
    const isRenaming = renamingGroupId === group.id;
    return (
      <div
        key={`grp_${group.id}`}
        className={'hs-group' + (group.collapsed ? ' collapsed' : ' expanded') + (warningIndices.length > 0 ? ' has-issue' : '')}
        data-history-group-id={group.id}
        data-history-group-collapsed={group.collapsed ? 'true' : 'false'}
      >
        {isRenaming ? (
          <input
            type="text"
            className="hs-group-rename-input"
            aria-label={`Rename group ${group.name}`}
            value={renameDraft}
            autoFocus
            onChange={e => setRenameDraft(e.target.value)}
            onBlur={() => commitRename(group.id)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); commitRename(group.id); }
              if (e.key === 'Escape') { e.preventDefault(); setRenamingGroupId(null); }
            }}
          />
        ) : (
          <button
            type="button"
            className="hs-group-head"
            data-history-focus-key={`group:${group.id}`}
            aria-expanded={!group.collapsed}
            aria-label={`Display group ${group.name} (${memberIndices.length} steps)`}
            title={`${group.name} (${memberIndices.length} steps) · click to ${group.collapsed ? 'expand' : 'collapse'} · double-click to rename`}
            onClick={() => setGroups(prev => toggleHistoryDisplayGroupCollapsed(prev, group.id))}
            onDoubleClick={e => {
              e.stopPropagation();
              setRenamingGroupId(group.id);
              setRenameDraft(group.name);
            }}
          >
            <span className="hs-group-caret" aria-hidden="true">{group.collapsed ? '▸' : '▾'}</span>
            <span className="hs-group-name">{group.name}</span>
            <span className="hs-group-count">{memberIndices.length}</span>
            {warningIndices.length > 0 && (
              <span className="hs-group-issue-dot" title={`${warningIndices.length} held step(s) inside`} />
            )}
          </button>
        )}
        {!group.collapsed && (
          <div className="hs-group-members">
            {memberIndices.map(renderChip)}
          </div>
        )}
      </div>
    );
  };

  const readChipSpans = (): HistoryChipSpan[] => {
    const bar = historyBar.current;
    if (!bar) return [];
    const spans: HistoryChipSpan[] = [];
    bar.querySelectorAll<HTMLButtonElement>('button[data-node-index]').forEach(btn => {
      const nodeIndex = Number(btn.dataset.nodeIndex);
      if (!Number.isInteger(nodeIndex)) return;
      const rect = btn.getBoundingClientRect();
      spans.push({ nodeIndex, left: rect.left, right: rect.right });
    });
    return spans;
  };

  const handleMarkerPointerDown: PointerEventHandler<HTMLButtonElement> = e => {
    if (busy || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    markerDragRef.current = { startX: e.clientX, moved: false };
    setDraggingMarker(true);
  };

  const handleMarkerPointerMove: PointerEventHandler<HTMLButtonElement> = e => {
    const drag = markerDragRef.current;
    if (!drag || busy) return;
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < 4) return;
    drag.moved = true;
    const next = rollbackMarkerFromPointerX(readChipSpans(), e.clientX, totalNodes);
    if (next !== marker) setMarker(next);
  };

  const handleMarkerPointerEnd: PointerEventHandler<HTMLButtonElement> = e => {
    const drag = markerDragRef.current;
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasMoved = drag.moved;
    markerDragRef.current = null;
    setDraggingMarker(false);
    if (!wasMoved) setMarker(null);
  };

  const markerButton = (
    <button
      key="history-rollback-marker"
      type="button"
      className={'marker' + (marker !== null ? ' active' : '') + (draggingMarker ? ' dragging' : '')}
      aria-label={t('history.rollbackMarkerAria')}
      title={t('history.rollbackMarkerTitle')}
      onPointerDown={handleMarkerPointerDown}
      onPointerMove={handleMarkerPointerMove}
      onPointerUp={handleMarkerPointerEnd}
      onPointerCancel={handleMarkerPointerEnd}
      onClick={e => {
        if (e.detail === 0) setMarker(null);
      }}
    />
  );

  let chipElements;
  let inlineMarkerRendered = false;
  if (hasGroupsOrFilter) {
    chipElements = projected.items.map(item => (item.kind === 'group' ? renderGroupItem(item) : renderChip(item.index)));
  } else if (virtualExpanded) {
    chipElements = (
      <>
        {hWindow.leftSpacerPx > 0 && <span aria-hidden="true" style={{ flex: 'none', width: hWindow.leftSpacerPx }} />}
        {visibleNodeIndices.slice(hWindow.startIndex, hWindow.endIndex).map(renderChip)}
        {hWindow.rightSpacerPx > 0 && <span aria-hidden="true" style={{ flex: 'none', width: hWindow.rightSpacerPx }} />}
      </>
    );
  } else if (virtualCollapsed) {
    chipElements = visibleNodeIndices.slice(0, collapsedRenderLimit).map(renderChip);
  } else if (marker !== null) {
    const splitPos = visibleNodeIndices.findIndex(idx => idx >= markerAt);
    if (splitPos >= 0) {
      inlineMarkerRendered = true;
      chipElements = [
        ...visibleNodeIndices.slice(0, splitPos).map(renderChip),
        markerButton,
        ...visibleNodeIndices.slice(splitPos).map(renderChip),
      ];
    } else {
      chipElements = visibleNodeIndices.map(renderChip);
    }
  } else {
    chipElements = visibleNodeIndices.map(renderChip);
  }

  const displayedHidden = hasGroupsOrFilter
    ? 0
    : virtualCollapsed
      ? Math.max(historyHidden, Math.max(0, visibleNodeIndices.length - collapsedRenderLimit))
      : historyHidden;

  return (
    <div ref={barRootRef} className="history-shell">
      {groupPanelOpen && !busy && (
        <div className="card history-group-popover" role="dialog" aria-label={t('historyBar.groups.dialogAria')}>
          <div className="history-group-popover-head">
            <span>{t('historyBar.groups.heading')}</span>
            <Button type="button" variant="outline" size="xs" aria-label={t('historyBar.groups.closeAria')} onClick={() => setGroupPanelOpen(false)}>{t('historyBar.groups.close')}</Button>
          </div>
          <div className="history-group-row">
            <input
              type="text"
              className="history-group-input"
              aria-label={t('historyBar.groups.filterAria')}
              placeholder={t('historyBar.groups.filterPlaceholder')}
              value={filterQuery}
              onChange={e => setFilterQuery(e.target.value)}
            />
            {filterQuery && (
              <Button type="button" variant="outline" size="xs" onClick={() => setFilterQuery('')}>{t('historyBar.groups.clear')}</Button>
            )}
          </div>
          {visibleNodeIndices.length > 0 && (
            <div className="history-group-create">
              <input
                type="text"
                className="history-group-input"
                aria-label={t('historyBar.groups.nameAria')}
                placeholder={t('historyBar.groups.namePlaceholder')}
                value={groupNameInput}
                onChange={e => setGroupNameInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleCreateGroup(); } }}
              />
              <Select value={String(rangeStart)} onValueChange={val => setRangeStart(Number(val))}>
                <SelectTrigger aria-label={t('historyBar.groups.startStepAria')} className="history-group-select h-7 w-auto min-w-[116px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {visibleNodeIndices.map((idx, pos) => (
                    <SelectItem key={idx} value={String(idx)}>
                      {`${pos + 1}. ${formatTreeFeatureLabel(featureLabel(doc.nodes[idx], idx, doc.nodes), locale, doc.parameters)}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="muted">→</span>
              <Select value={String(rangeEnd)} onValueChange={val => setRangeEnd(Number(val))}>
                <SelectTrigger aria-label={t('historyBar.groups.endStepAria')} className="history-group-select h-7 w-auto min-w-[116px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {visibleNodeIndices.map((idx, pos) => (
                    <SelectItem key={idx} value={String(idx)}>
                      {`${pos + 1}. ${formatTreeFeatureLabel(featureLabel(doc.nodes[idx], idx, doc.nodes), locale, doc.parameters)}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" size="xs" onClick={handleCreateGroup}>{t('historyBar.groups.addGroup')}</Button>
            </div>
          )}
          {groups.length > 0 && (
            <div className="history-group-list">
              {groups.map(g => (
                <div key={g.id} className="history-group-list-row">
                  <span className="history-group-list-name">{g.name} ({g.featureIds.length})</span>
                  <div className="history-group-list-actions">
                    <Button
                      type="button"
                      variant="outline" size="xs"
                      onClick={() => setGroups(prev => toggleHistoryDisplayGroupCollapsed(prev, g.id))}
                    >
                      {g.collapsed ? t('historyBar.groups.expand') : t('historyBar.groups.collapse')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline" size="xs"
                      onClick={() => { setRenamingGroupId(g.id); setRenameDraft(g.name); }}
                    >
                      {t('historyBar.groups.rename')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline" size="xs"
                      onClick={() => {
                        setGroups(prev => ungroupHistoryDisplayGroup(prev, g.id));
                        setGroupNotice(t('historyBar.groups.ungroupedNotice', { name: g.name }));
                      }}
                    >
                      {t('historyBar.groups.ungroup')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {projected.issueTargets.length > 0 && (
            <div className="history-group-issues">
              <div className="muted">{t('historyBar.groups.issuesHeading')}</div>
              <div className="history-group-issue-pills">
                {projected.issueTargets.map(target => (
                  <Button
                    key={target.featureId}
                    type="button"
                    variant="outline" size="xs"
                    onClick={() => jumpToFeature(target.index)}
                  >
                    {`${target.label} (${target.reason}${target.groupName ? ` · ${target.groupName}` : ''})`}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {groupNotice && <div className="history-group-notice">{groupNotice}</div>}
        </div>
      )}
      <div
        className={'history' + (historyRows ? ' expanded' : '') + (historyLabels ? ' show-labels' : '') + (busy ? ' busy' : '')}
        role="group"
        aria-label={t('historyBar.aria')}
        ref={historyBar}
        data-virtual-chips-total={virtualCollapsed ? visibleNodeIndices.length : undefined}
        aria-disabled={busy || undefined}
        title={busy ? t('historyBar.busyTitle') : undefined}
        onKeyDown={handleHistoryKeyDown}
        onClickCapture={busy ? swallow : undefined}
        onDoubleClickCapture={busy ? swallow : undefined}
        onContextMenuCapture={busy ? swallow : undefined}
        onContextMenu={e => {
          if (busy) return;
          const chip = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-node-index]');
          if (!chip) return;
          const idx = Number(chip.dataset.nodeIndex);
          if (!Number.isInteger(idx) || idx < 0 || !doc.nodes[idx]) return;
          e.preventDefault();
          e.stopPropagation();
          setHistoryMenu({ at: { x: e.clientX, y: e.clientY }, index: idx, focus: null, opener: chip });
        }}
      >
        <div className="history-playback-controls" role="group" aria-label={t('historyBar.rollbackControlsAria')} data-history-playback="true">
          <ToolIconButton
            size="tiny"
            aria-label={t('historyBar.rollToStart')}
            title={t('historyBar.rollToStart')}
            disabled={busy || visibleNodeIndices.length <= 1 || markerAt <= (visibleNodeIndices[0] ?? 0) + 1}
            onClick={() => {
              const first = visibleNodeIndices[0];
              if (first !== undefined) setMarker(first + 1);
            }}
          >
            <Icon name="first_page" small />
          </ToolIconButton>
          <ToolIconButton
            size="tiny"
            aria-label={t('historyBar.stepBack')}
            title={t('historyBar.stepBack')}
            disabled={busy || visibleNodeIndices.length <= 1 || markerAt <= (visibleNodeIndices[0] ?? 0) + 1}
            onClick={() => {
              const prevCandidates = visibleNodeIndices.filter(idx => idx + 1 < markerAt);
              const prev = prevCandidates.at(-1);
              if (prev !== undefined) setMarker(prev + 1);
            }}
          >
            <Icon name="chevron_left" small />
          </ToolIconButton>
          <ToolIconButton
            size="tiny"
            aria-label={t('historyBar.stepForward')}
            title={t('historyBar.stepForward')}
            disabled={busy || marker === null}
            onClick={() => {
              const next = visibleNodeIndices.find(idx => idx >= markerAt);
              if (next === undefined || next === visibleNodeIndices.at(-1)) setMarker(null);
              else setMarker(next + 1);
            }}
          >
            <Icon name="chevron_right" small />
          </ToolIconButton>
          <ToolIconButton
            size="tiny"
            aria-label={t('historyBar.rollToEnd')}
            title={t('historyBar.rollToEnd')}
            disabled={busy || marker === null}
            onClick={() => setMarker(null)}
          >
            <Icon name="last_page" small />
          </ToolIconButton>
        </div>
        <button className="history-labels" aria-label={t('historyBar.showStepNamesAria')} aria-pressed={historyLabels} title={historyLabels ? t('historyBar.hideStepNames') : t('historyBar.showStepNames')} onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); }} onClick={() => setHistoryLabels(shown => !shown)}><Icon name="short_text" small /></button>
        <button
          type="button"
          className={'history-groups-btn' + (groupPanelOpen ? ' active' : '')}
          aria-label={t('historyBar.groupsAria')}
          aria-expanded={groupPanelOpen}
          title={t('historyBar.groupsTitle')}
          onClick={() => setGroupPanelOpen(o => !o)}
        >
          <span>{t('historyBar.groups')}{projected.activeGroupCount > 0 ? ` (${projected.activeGroupCount})` : ''}</span>
        </button>
        {(() => {
          // Intentionally suppressed features (e.g. via Configurations / Design Table) are NOT errors/warnings (#1465).
          const warningIssueTargets = projected.issueTargets.filter(target => target.reason !== 'suppressed');
          if (warningIssueTargets.length === 0) return null;
          return (
            <button
              type="button"
              className="history-jump-issue-btn"
              aria-label={t('historyBar.jumpToIssue', { label: warningIssueTargets[0].label, reason: warningIssueTargets[0].reason })}
              title={t('historyBar.jumpToIssue', { label: warningIssueTargets[0].label, reason: warningIssueTargets[0].reason })}
              onClick={() => jumpToFeature(warningIssueTargets[0].index)}
            >
              {`⚠ ${warningIssueTargets.length}`}
            </button>
          );
        })()}
        {chipElements}
        {(displayedHidden > 0 || historyRows) && <button className="hs-more" aria-label={historyRows ? t('historyBar.fewerSteps') : t('historyBar.moreSteps', { count: displayedHidden })} aria-expanded={historyRows}
          title={historyRows ? t('historyBar.showFewerSteps') : t('historyBar.showEveryStep')} onClick={() => setHistoryRows(o => !o)}>{historyRows ? t('historyBar.less') : '+' + displayedHidden}</button>}
        {!inlineMarkerRendered && markerButton}
        {marker !== null && (() => {
          const visibleTotal = visibleNodeIndices.length;
          const visibleCurrent = visibleNodeIndices.filter(idx => idx < markerAt).length;
          return (
          <div className="history-rollback-banner" role="status" aria-label={t('historyBar.rollbackStatusAria')}>
            <span>{t('historyBar.rolledBackTo', { current: visibleTotal > 0 ? visibleCurrent : markerAt, total: visibleTotal > 0 ? visibleTotal : totalNodes })}</span>
            {setKeepLater && (
              <label className="history-keep-later-toggle" data-keep-later-toggle="true" title={t('historyBar.keepLaterTitle')}>
                <Checkbox
                  checked={keepLater}
                  onCheckedChange={checked => setKeepLater(checked)}
                />
                <span>{t('historyBar.keepLater')}</span>
              </label>
            )}
            <button
              type="button"
              className="history-restore-end-btn"
              aria-label={t('a11y.history.restoreEnd')}
              title={t('a11y.history.restoreEnd')}
              onClick={() => setMarker(null)}
            >
              {t('historyBar.restoreEnd')}
            </button>
          </div>
          );
        })()}
      </div>
    </div>
  );
}
