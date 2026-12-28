// Presentational sidebar sections for drawing auxiliary annotations (centerlines, hole rows, virtual sharps,
// center of mass, ordinate groups, hole tables, revision markers, inspection items, and edge conditions).
import type { Dispatch, SetStateAction } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { DrawingBodyMassSource } from '@barocss/cad-model/drawing/centerOfMass';
import { EDGE_CONDITION_DIRECTIONS, EDGE_CONDITION_SIGNS } from '@barocss/cad-model/drawing/edgeCondition';
import { diffInspectionBaseline, inspectionItemEligible, type resolveAllInspectionItems } from '@barocss/cad-model/drawing/inspectionItems';
import type { DrawingRevision } from '@barocss/cad-model/drawing';
import type { buildSheet } from '@barocss/cad-model/drawing';
import type { DrawingDimension, DrawingEdgeCondition, DrawingSettings, EdgeConditionDirection, EdgeConditionSign, SectionViewId } from '@barocss/cad-model/drawing';
import type { SheetAnnotationSelection } from '@barocss/cad-model/io/svg';
import { Icon } from '../atoms';
import { datumTargetTagSet } from './datumTargetIdentity';
import { FIELD, TICK, withTable } from './sheetShared';
import type { EdgeConditionDraft, Tool } from './workspaceTypes';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import { translateDrawingViewLabel } from '../../i18n/drawingPanelsI18n';

type BuiltSheet = ReturnType<typeof buildSheet>;
type ResolvedInspectionItem = ReturnType<typeof resolveAllInspectionItems>[number];

export interface AnnotationListsProps {
  settings: DrawingSettings;
  wholeSettings: DrawingSettings;
  sheet: BuiltSheet | null;
  tool: Tool;
  busy: boolean;
  current: number;
  selected: SheetAnnotationSelection | null;
  selDim: DrawingDimension | undefined;
  comBodyList: readonly DrawingBodyMassSource[];
  activeComBodyKey: string;
  setComBodyChoice(key: string): void;
  recordedRevisions: readonly DrawingRevision[];
  activeMarkerRevision: string;
  setRevMarkerChoice(rev: string): void;
  allInspectionResolved: readonly ResolvedInspectionItem[];
  ecDraft: EdgeConditionDraft;
  setEcDraft: Dispatch<SetStateAction<EdgeConditionDraft>>;
  onSelectAnnotation(selection: SheetAnnotationSelection, sheetIndex?: number): void;
  onRemoveAnnotation(selection: SheetAnnotationSelection): void;
  onToggleCenterMarkGroupLines(id: string): void;
  onToggleCenterOfMassHidden(id: string): void;
  onStartOrdinateMembers(view: SectionViewId, groupId: string): void;
  onMoveOrdinateBaseline(groupId: string, delta: number): void;
  onToggleOrdinateAutoSpace?(groupId: string): void;
  onToggleOrdinateMemberJog(groupId: string, memberId: string): void;
  onRemoveOrdinateMember(groupId: string, memberId: string): void;
  onStartBaselineMembers?(view: SectionViewId, groupId: string): void;
  onMoveBaselineLine?(groupId: string, delta: number): void;
  onRemoveBaselineMember?(groupId: string, memberId: string): void;
  onNudgeHoleTable(tableId: string, dx: number, dy: number): void;
  onRenameHoleTableTag(tableId: string, memberId: string, rawTag: string): void;
  onMoveHoleTableRow(tableId: string, memberId: string, delta: -1 | 1): void;
  onNudgeRevisionMarker(id: string, dx: number, dy: number): void;
  onToggleRevisionMarkerHidden(id: string): void;
  onCommitWhole(next: DrawingSettings): boolean;
  onAddInspectionItemForDim(dim: DrawingDimension): void;
  onRecordInspectionBaseline(): void;
  onRenumberInspectionItem(id: string, raw: string): void;
  onUpdateEdgeCondition(id: string, patch: Partial<Pick<DrawingEdgeCondition, 'sign' | 'direction' | 'upperMm' | 'lowerMm' | 'allAround' | 'place'>>): void;
}

export function AnnotationLists({
  settings, wholeSettings, sheet, tool, busy, current, selected, selDim,
  comBodyList, activeComBodyKey, setComBodyChoice,
  recordedRevisions, activeMarkerRevision, setRevMarkerChoice,
  allInspectionResolved, ecDraft, setEcDraft,
  onSelectAnnotation, onRemoveAnnotation,
  onToggleCenterMarkGroupLines, onToggleCenterOfMassHidden,
  onStartOrdinateMembers, onMoveOrdinateBaseline, onToggleOrdinateAutoSpace, onToggleOrdinateMemberJog, onRemoveOrdinateMember,
  onStartBaselineMembers, onMoveBaselineLine, onRemoveBaselineMember,
  onNudgeHoleTable, onRenameHoleTableTag, onMoveHoleTableRow,
  onNudgeRevisionMarker, onToggleRevisionMarkerHidden,
  onCommitWhole, onAddInspectionItemForDim, onRecordInspectionBaseline, onRenumberInspectionItem,
  onUpdateEdgeCondition,
}: AnnotationListsProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const localizeViewLabel = (view: string) => {
    if (view.startsWith('section:')) return t('drawWs.caption.section', { id: view.slice('section:'.length) });
    if (view.startsWith('detail:')) return t('drawWs.caption.detail', { id: view.slice('detail:'.length) });
    if (view === 'front' || view === 'top' || view === 'right' || view === 'iso' || view === 'dimetric' || view === 'trimetric') {
      return translateDrawingViewLabel(locale, view);
    }
    return view;
  };
  const lostLabel = t('drawAnnot.lost');
  const hiddenSuffix = ` · ${t('drawAnnot.hidden')}`;
  return <>
    {(settings.arcCenterlines?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.arcCl.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.arcCl.heading')} <span className="muted">{settings.arcCenterlines!.length}</span></div>
      <div className="dw-dims">
        {(sheet?.arcCenterlines ?? []).map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'arc-centerline' && selected.id === r.item.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? undefined : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.arcCl.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'arc-centerline' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'arc-centerline', id: r.item.id })}>
            <b>{r.ok ? `R${Math.round(r.geometry.midRadius * 100) / 100}` : lostLabel}</b>{' '}<span>{r.item.id} · {r.item.view}</span>
          </button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.arcCl.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'arc-centerline', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}

    {(settings.centerMarkGroups?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.holeRow.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.holeRow.heading')} <span className="muted">{settings.centerMarkGroups!.length}</span></div>
      <div className="dw-dims">
        {(sheet?.centerMarkGroups ?? []).map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'center-mark-group' && selected.id === r.item.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? undefined : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.holeRow.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'center-mark-group' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'center-mark-group', id: r.item.id })}>
            <b>{r.ok ? t('drawAnnot.holeRow.count', { count: r.item.members.length }) : lostLabel}</b>{' '}<span>{r.item.id} · {r.item.view}</span>
          </button>
          <Button variant={r.item.connectingLines ? 'default' : 'outline'} size="xs" aria-label={t('drawAnnot.holeRow.lineAria', { id: r.item.id })} aria-pressed={r.item.connectingLines} disabled={busy}
            onClick={e => { e.stopPropagation(); onToggleCenterMarkGroupLines(r.item.id); }}>{t('drawAnnot.holeRow.lineBtn')}</Button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.holeRow.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'center-mark-group', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}

    {(settings.bisectorCenterlines?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.cl.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.cl.heading')} <span className="muted">{settings.bisectorCenterlines!.length}</span></div>
      <div className="dw-dims">
        {(sheet?.bisectorCenterlines ?? []).map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'bisector-centerline' && selected.id === r.item.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? undefined : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.cl.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'bisector-centerline' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'bisector-centerline', id: r.item.id })}>
            <b>{r.ok ? `L${Math.round(r.geometry.length * 100) / 100}` : lostLabel}</b>{' '}<span>{r.item.id} · {r.item.view}</span>
          </button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.cl.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'bisector-centerline', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}

    {(settings.virtualSharps?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.vsharp.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.vsharp.heading')} <span className="muted">{settings.virtualSharps!.length}</span></div>
      <div className="dw-dims">
        {(sheet?.virtualSharps ?? []).map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'virtual-sharp' && selected.id === r.item.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? undefined : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.vsharp.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'virtual-sharp' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'virtual-sharp', id: r.item.id })}>
            <b>{r.ok ? `(${Math.round(r.geometry.point[0] * 100) / 100}, ${Math.round(r.geometry.point[1] * 100) / 100})` : lostLabel}</b>{' '}<span>{r.item.id} · {r.item.view}</span>
          </button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.vsharp.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'virtual-sharp', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}

    {((settings.centerOfMass?.length ?? 0) > 0 || (tool === 'center-of-mass' && comBodyList.length > 1)) && <div role="group" aria-label={t('drawAnnot.com.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.com.heading')} <span className="muted">{settings.centerOfMass?.length ?? 0}</span></div>
      {comBodyList.length > 1 && <label className="field"><span>{t('drawAnnot.com.bodyLabel')}</span><Select value={activeComBodyKey || '__none__'} onValueChange={v => setComBodyChoice(v === '__none__' ? '' : v)}>
        <SelectTrigger aria-label={t('drawAnnot.com.bodyAria')} size="sm" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">{t('drawAnnot.com.chooseBody')}</SelectItem>
          {comBodyList.map(b => <SelectItem key={b.key} value={b.key}>{b.name ? `${b.name} (${b.key})` : b.key}</SelectItem>)}
        </SelectContent>
      </Select></label>}
      <div className="dw-dims">
        {(sheet?.centerOfMass ?? []).map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'center-of-mass' && selected.id === r.item.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? `${r.item.bodyKey} · ${r.geometry.massMethod}` : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.com.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'center-of-mass' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'center-of-mass', id: r.item.id })}>
            <b>{r.ok ? `(${Math.round(r.geometry.point[0] * 100) / 100}, ${Math.round(r.geometry.point[1] * 100) / 100})` : lostLabel}</b>{' '}<span>{r.item.id} · {r.item.view}{r.item.hidden ? hiddenSuffix : ''}</span>
          </button>
          <Button variant="ghost" size="xs" aria-label={r.item.hidden ? t('drawAnnot.com.showAria', { id: r.item.id }) : t('drawAnnot.com.hideAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onToggleCenterOfMassHidden(r.item.id); }}>{r.item.hidden ? t('drawAnnot.show') : t('drawAnnot.hide')}</Button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.com.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'center-of-mass', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}

    {(settings.ordinateGroups?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.ord.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.ord.heading')} <span className="muted">{settings.ordinateGroups!.length}</span></div>
      <div className="dw-dims">
        {(sheet?.ordinateGroups ?? []).map(r => <div key={r.group.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div className={'dw-dim' + (selected?.kind === 'ordinate-group' && selected.id === r.group.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? t('drawAnnot.ord.title', { axis: r.group.axis, coord: r.group.lineCoord }) : r.reason}>
            <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.ord.selectAria', { id: r.group.id })} aria-pressed={selected?.kind === 'ordinate-group' && selected.id === r.group.id}
              onClick={() => onSelectAnnotation({ kind: 'ordinate-group', id: r.group.id })}>
              <b>{r.ok ? `${r.group.id} (${r.group.axis === 'horizontal' ? 'X' : 'Y'})` : lostLabel}</b>{' '}<span>{localizeViewLabel(r.group.view)} · {r.group.members.length}</span>
            </button>
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ord.addAria', { id: r.group.id })} onClick={e => { e.stopPropagation(); onStartOrdinateMembers(r.group.view, r.group.id); }}>+</Button>
            {onToggleOrdinateAutoSpace && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ord.autoSpaceAria', { id: r.group.id })} aria-pressed={r.group.autoSpace !== false} onClick={e => { e.stopPropagation(); onToggleOrdinateAutoSpace(r.group.id); }}>{r.group.autoSpace !== false ? t('drawAnnot.ord.auto') : t('drawAnnot.ord.manual')}</Button>}
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ord.moveAria', { id: r.group.id })} onClick={e => { e.stopPropagation(); onMoveOrdinateBaseline(r.group.id, 6); }}>{t('drawAnnot.move')}</Button>
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ord.removeAria', { id: r.group.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'ordinate-group', id: r.group.id }); }}><Icon name="close" small /></Button>
          </div>
          {r.ok && r.members.map(m => <div key={m.member.id} className={'dw-dim' + (m.ok ? '' : ' lost')} style={{ paddingLeft: 14 }} title={m.ok ? undefined : m.reason}>
            <b>{m.ok ? m.text : lostLabel}</b><span>{m.member.id}{m.ok && m.jog !== 0 ? ` · ${t('drawAnnot.ord.jogValue', { jog: m.jog })}` : ''}</span>
            <span className="muted" />
            {m.ok && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ord.jogAria', { id: m.member.id })} onClick={e => { e.stopPropagation(); onToggleOrdinateMemberJog(r.group.id, m.member.id); }}>{m.jog !== 0 ? t('drawAnnot.ord.unjog') : t('drawAnnot.ord.jog')}</Button>}
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ord.removeMemberAria', { id: m.member.id })} onClick={e => { e.stopPropagation(); onRemoveOrdinateMember(r.group.id, m.member.id); }}><Icon name="close" small /></Button>
          </div>)}
        </div>)}
      </div>
    </div>}

    {(settings.baselineGroups?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.base.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.base.heading')} <span className="muted">{settings.baselineGroups!.length}</span></div>
      <div className="dw-dims">
        {(sheet?.baselineGroups ?? []).map(r => <div key={r.group.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div className={'dw-dim' + (selected?.kind === 'baseline-group' && selected.id === r.group.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? t('drawAnnot.ord.title', { axis: r.group.axis, coord: r.group.lineCoord }) : r.reason}>
            <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.base.selectAria', { id: r.group.id })} aria-pressed={selected?.kind === 'baseline-group' && selected.id === r.group.id}
              onClick={() => onSelectAnnotation({ kind: 'baseline-group', id: r.group.id })}>
              <b>{r.ok ? `${r.group.id} (${r.group.axis === 'horizontal' ? 'X' : 'Y'})` : lostLabel}</b>{' '}<span>{localizeViewLabel(r.group.view)} · {r.group.members.length}</span>
            </button>
            {onStartBaselineMembers && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.base.addAria', { id: r.group.id })} onClick={e => { e.stopPropagation(); onStartBaselineMembers(r.group.view, r.group.id); }}>+</Button>}
            {onMoveBaselineLine && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.base.moveAria', { id: r.group.id })} onClick={e => { e.stopPropagation(); onMoveBaselineLine(r.group.id, 6); }}>{t('drawAnnot.move')}</Button>}
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.base.removeAria', { id: r.group.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'baseline-group', id: r.group.id }); }}><Icon name="close" small /></Button>
          </div>
          {r.ok && r.members.map(m => <div key={m.member.id} className={'dw-dim' + (m.ok ? '' : ' lost')} style={{ paddingLeft: 14 }} title={m.ok ? undefined : m.reason}>
            <b>{m.ok ? m.text : lostLabel}</b><span>{m.member.id}{m.ok ? ` · ${t('drawAnnot.base.tier', { tier: m.tier + 1 })}` : ''}</span>
            <span className="muted" />
            {onRemoveBaselineMember && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.base.removeMemberAria', { id: m.member.id })} onClick={e => { e.stopPropagation(); onRemoveBaselineMember(r.group.id, m.member.id); }}><Icon name="close" small /></Button>}
          </div>)}
        </div>)}
      </div>
    </div>}

    {(settings.holeTables?.length ?? 0) > 0 && <div role="group" aria-label={t('drawAnnot.ht.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.ht.heading')} <span className="muted">{settings.holeTables!.length}</span></div>
      <div className="dw-dims">
        {(() => {
          const reservedDatumTags = datumTargetTagSet(settings.datumTargets);
          const allHoleTags = (sheet?.holeTables ?? []).flatMap(r => r.ok ? r.members.map(m => m.member.tag) : []);
          const collides = allHoleTags.some(tag => reservedDatumTags.has(tag.trim().toUpperCase()));
          return collides ? <div className="empty whitespace-normal break-words leading-snug" style={{ color: 'var(--warn)' }} data-hole-tag-collision="true">{t('drawAnnot.ht.collisionWarn')}</div> : null;
        })()}
        {(sheet?.holeTables ?? []).map(r => <div key={r.table.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div className={'dw-dim' + (selected?.kind === 'hole-table' && selected.id === r.table.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? t('drawAnnot.ht.title', { view: r.table.view, count: r.table.members.length }) : r.reason}>
            <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.ht.selectAria', { id: r.table.id })} aria-pressed={selected?.kind === 'hole-table' && selected.id === r.table.id}
              onClick={() => onSelectAnnotation({ kind: 'hole-table', id: r.table.id })}>
              <b>{r.ok ? t('drawAnnot.ht.summary', { id: r.table.id, count: r.table.members.length }) : lostLabel}</b>{' '}<span>{r.table.view}</span>
            </button>
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ht.moveAria', { id: r.table.id })} onClick={e => { e.stopPropagation(); onNudgeHoleTable(r.table.id, 8, -4); }}>{t('drawAnnot.move')}</Button>
            <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ht.removeAria', { id: r.table.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'hole-table', id: r.table.id }); }}><Icon name="close" small /></Button>
          </div>
          {r.ok && r.members.map((m, idx) => <div key={m.member.id} className={'dw-dim' + (m.ok ? '' : ' lost')} style={{ paddingLeft: 12 }} title={m.ok ? `${m.member.owner} · X=${m.xText}, Y=${m.yText}, ${m.sizeText}` : m.reason}>
            <input
              aria-label={t('drawAnnot.ht.tagAria', { id: m.member.id })}
              defaultValue={m.member.tag}
              key={`${m.member.id}:${m.member.tag}`}
              style={{ width: 42, fontSize: 11, padding: '1px 3px' }}
              onBlur={e => { if (e.currentTarget.value.trim() !== m.member.tag) onRenameHoleTableTag(r.table.id, m.member.id, e.currentTarget.value); }}
              onKeyDown={e => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
            />
            <span>{m.ok ? `(${m.xText}, ${m.yText}) ${m.sizeText}` : t('drawAnnot.unresolved')}</span>
            <Button variant="ghost" size="xs" disabled={idx === 0} aria-label={t('drawAnnot.ht.moveUpAria', { id: m.member.id })} onClick={e => { e.stopPropagation(); onMoveHoleTableRow(r.table.id, m.member.id, -1); }}>↑</Button>
            <Button variant="ghost" size="xs" disabled={idx === r.members.length - 1} aria-label={t('drawAnnot.ht.moveDownAria', { id: m.member.id })} onClick={e => { e.stopPropagation(); onMoveHoleTableRow(r.table.id, m.member.id, 1); }}>↓</Button>
          </div>)}
        </div>)}
      </div>
    </div>}

    {((settings.revisionMarkers?.length ?? 0) > 0 || tool === 'revision-marker') && <div role="group" aria-label={t('drawAnnot.rev.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.rev.heading')} <span className="muted">{settings.revisionMarkers?.length ?? 0}</span></div>
      {tool === 'revision-marker' && (recordedRevisions.length > 0
        ? <label className="field"><span>{t('drawAnnot.rev.label')}</span><Select value={activeMarkerRevision} onValueChange={v => setRevMarkerChoice(v)}>
          <SelectTrigger aria-label={t('drawAnnot.rev.selectFieldAria')} size="sm" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {recordedRevisions.map(r => <SelectItem key={r.revision} value={r.revision}>{r.revision} — {r.description}</SelectItem>)}
          </SelectContent>
        </Select></label>
        : <div className="empty">{t('drawAnnot.rev.emptyNotice')}</div>)}
      <div className="dw-dims">
        {(sheet?.revisionMarkers ?? []).map(r => <div key={r.marker.id} className={'dw-dim' + (selected?.kind === 'revision-marker' && selected.id === r.marker.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? t('drawAnnot.rev.title', { sheet: r.sheetNumber, zone: r.zone }) : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.rev.selectAria', { id: r.marker.id })} aria-pressed={selected?.kind === 'revision-marker' && selected.id === r.marker.id}
            onClick={() => onSelectAnnotation({ kind: 'revision-marker', id: r.marker.id })}>
            <b>{r.ok ? `${r.marker.revision} · ${r.zone}` : `${r.marker.revision} · ${lostLabel}`}</b>{' '}<span>{r.marker.id}{r.marker.hidden ? hiddenSuffix : ''}</span>
          </button>
          {r.ok && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.rev.moveAria', { id: r.marker.id })} onClick={e => { e.stopPropagation(); onNudgeRevisionMarker(r.marker.id, 55, 0); }}>{t('drawAnnot.move')}</Button>}
          <Button variant="ghost" size="xs" aria-label={r.marker.hidden ? t('drawAnnot.rev.showAria', { id: r.marker.id }) : t('drawAnnot.rev.hideAria', { id: r.marker.id })} onClick={e => { e.stopPropagation(); onToggleRevisionMarkerHidden(r.marker.id); }}>{r.marker.hidden ? t('drawAnnot.show') : t('drawAnnot.hide')}</Button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.rev.removeAria', { id: r.marker.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'revision-marker', id: r.marker.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}

    {((wholeSettings.inspectionItems?.length ?? 0) > 0 || (selDim && (selDim.kind === 'linear' || selDim.kind === 'diameter'))) && <div role="group" aria-label={t('drawAnnot.insp.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.insp.heading')} <span className="muted">{wholeSettings.inspectionItems?.length ?? 0}</span></div>
      <label className={FIELD}><span>{t('drawAnnot.insp.tableLabel')}</span><Checkbox aria-label={t('drawAnnot.insp.tableAria')} checked={!!wholeSettings.tables?.some(t => t.from === 'inspection')}
        onCheckedChange={checked => onCommitWhole(withTable(wholeSettings, 'inspection', checked))} /></label>
      <div className="dw-actions">
        <Button variant="ghost" size="xs" aria-label={t('drawAnnot.insp.addAria')}
          disabled={!selDim || !inspectionItemEligible(selDim).ok || !!(wholeSettings.inspectionItems?.some(i => i.dim === selDim.id)) || busy}
          onClick={() => { if (selDim) onAddInspectionItemForDim(selDim); }}>{t('drawAnnot.insp.addBtn')}</Button>
        <Button variant="ghost" size="xs" aria-label={t('drawAnnot.insp.recordAria')}
          disabled={!wholeSettings.revision || !allInspectionResolved.length || !!(wholeSettings.inspectionBaselines?.some(b => b.revision === wholeSettings.revision)) || busy}
          onClick={onRecordInspectionBaseline}>{t('drawAnnot.insp.recordBtn', { rev: wholeSettings.revision || '—' })}</Button>
      </div>
      <div className="dw-dims">
        {allInspectionResolved.map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'inspection-item' && selected.id === r.item.id ? ' sel' : '') + (r.status !== 'ok' ? ' lost' : '')} title={r.reason ?? `${r.item.id} → ${r.item.dim}${r.reusedFromRevision ? ` · ${t('drawAnnot.insp.reusedFrom', { rev: r.reusedFromRevision })}` : ''}`}>
          <input
            aria-label={t('drawAnnot.insp.numAria', { id: r.item.id })}
            type="number"
            min={1}
            max={9999}
            defaultValue={r.item.number}
            key={`${r.item.id}:${r.item.number}`}
            style={{ width: 44, fontSize: 11, padding: '1px 3px' }}
            onBlur={e => { if (Number(e.currentTarget.value.trim()) !== r.item.number) onRenumberInspectionItem(r.item.id, e.currentTarget.value); }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.insp.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'inspection-item' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'inspection-item', id: r.item.id }, r.sheetNumber && r.sheetNumber - 1 !== current ? r.sheetNumber - 1 : undefined)}>
            <b>{r.status === 'ok' ? (r.displayText ?? r.item.dim) : r.status.toUpperCase()}</b>{' '}
            <span>{r.item.id}{r.sheetNumber ? ` · S${r.sheetNumber}` : ''}{r.reusedFromRevision ? ` · ${t('drawAnnot.insp.reusedTag', { rev: r.reusedFromRevision })}` : ''}</span>
          </button>
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.insp.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'inspection-item', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
      {(wholeSettings.inspectionBaselines?.length ?? 0) > 0 && (() => {
        const latest = wholeSettings.inspectionBaselines![wholeSettings.inspectionBaselines!.length - 1];
        const diff = diffInspectionBaseline(latest, allInspectionResolved);
        return <div className="empty" role="status" aria-label={t('drawAnnot.insp.diffAria')}>
          {t('drawAnnot.insp.baselineRev', { rev: latest.revision, items: diff.map(d => `#${d.number} ${d.kind}`).join(' · ') })}
        </div>;
      })()}
    </div>}

    {((settings.edgeConditions?.length ?? 0) > 0 || tool === 'edge-condition') && <div role="group" aria-label={t('drawAnnot.ec.groupAria')}>
      <div className="card-title" style={{ marginTop: 8 }}>{t('drawAnnot.ec.heading')} <span className="muted">{settings.edgeConditions?.length ?? 0}</span></div>
      {tool === 'edge-condition' && <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 4 }}>
        <label className={FIELD}><span>{t('drawAnnot.ec.signLabel')}</span><Select value={ecDraft.sign} onValueChange={v => setEcDraft(d => ({ ...d, sign: v as EdgeConditionSign }))}>
          <SelectTrigger aria-label={t('drawAnnot.ec.signAria')} size="sm" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {EDGE_CONDITION_SIGNS.map(s => <SelectItem key={s} value={s}>{s === '-' ? t('drawAnnot.ec.signRemoval') : s === '+' ? t('drawAnnot.ec.signBurr') : s === '±' ? t('drawAnnot.ec.signEither') : t('drawAnnot.ec.signUnspecified')}</SelectItem>)}
          </SelectContent>
        </Select></label>
        <label className={FIELD}><span>{t('drawAnnot.ec.dirLabel')}</span><Select value={ecDraft.direction} onValueChange={v => setEcDraft(d => ({ ...d, direction: v as EdgeConditionDirection }))}>
          <SelectTrigger aria-label={t('drawAnnot.ec.dirAria')} size="sm" className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {EDGE_CONDITION_DIRECTIONS.map(dir => <SelectItem key={dir} value={dir}>{dir}</SelectItem>)}
          </SelectContent>
        </Select></label>
        {ecDraft.sign !== 'unspecified' && <>
          <label className={FIELD}><span>{t('drawAnnot.ec.upperLabel')}</span><input aria-label={t('drawAnnot.ec.upperAria')} type="number" step="any" min="0" style={{ width: 64 }} value={ecDraft.upper} onChange={e => setEcDraft(d => ({ ...d, upper: e.target.value }))} /></label>
          <label className={FIELD}><span>{t('drawAnnot.ec.lowerLabel')}</span><input aria-label={t('drawAnnot.ec.lowerAria')} type="number" step="any" min="0" style={{ width: 64 }} value={ecDraft.lower} onChange={e => setEcDraft(d => ({ ...d, lower: e.target.value }))} /></label>
        </>}
        <label className={FIELD}><span>{t('drawAnnot.ec.allAroundLabel')}</span><Checkbox aria-label={t('drawAnnot.ec.allAroundAria')} checked={ecDraft.allAround} onCheckedChange={checked => setEcDraft(d => ({ ...d, allAround: checked }))} /></label>
        <div className="empty">{t('drawAnnot.ec.disclaimer')}</div>
      </div>}
      <div className="dw-dims">
        {(sheet?.edgeConditions ?? []).map(r => <div key={r.item.id} className={'dw-dim' + (selected?.kind === 'edge-condition' && selected.id === r.item.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? `${r.item.view} · ${r.summaryText}` : r.reason}>
          <button type="button" className="dw-annotation-select" aria-label={t('drawAnnot.ec.selectAria', { id: r.item.id })} aria-pressed={selected?.kind === 'edge-condition' && selected.id === r.item.id}
            onClick={() => onSelectAnnotation({ kind: 'edge-condition', id: r.item.id })}>
            <b>{r.ok ? r.summaryText : lostLabel}</b>{' '}<span>{r.item.id} · {r.item.view}</span>
          </button>
          {r.ok && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ec.moveAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onUpdateEdgeCondition(r.item.id, { place: [Math.round((r.item.place[0] + 6) * 100) / 100, Math.round((r.item.place[1] + 4) * 100) / 100] }); }}>{t('drawAnnot.move')}</Button>}
          {r.ok && <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ec.flipAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onUpdateEdgeCondition(r.item.id, { sign: r.item.sign === '-' ? '+' : '-' }); }}>{r.item.sign === '-' ? '+' : '−'}</Button>}
          <Button variant="ghost" size="xs" aria-label={t('drawAnnot.ec.removeAria', { id: r.item.id })} onClick={e => { e.stopPropagation(); onRemoveAnnotation({ kind: 'edge-condition', id: r.item.id }); }}><Icon name="close" small /></Button>
        </div>)}
      </div>
    </div>}
  </>;
}
