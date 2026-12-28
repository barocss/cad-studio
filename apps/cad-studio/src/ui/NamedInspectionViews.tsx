import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { useNamedInspection } from '../state/useNamedInspection';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { InfoTip } from './InfoTip';

export function NamedInspectionViews({ inspection, selectedKeys }: {
  inspection: ReturnType<typeof useNamedInspection>; selectedKeys: readonly string[];
}) {
  const t = useStudioT();
  const [name, setName] = useState(''), [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; draft: string; scope: object; reason: string | undefined } | null>(null);
  // Draft authority stays separate from row labels/IDs so resets or Open never leak stale edits.
  const edit = editing && editing.scope === inspection.renameScope && editing.reason === inspection.reason
    && !inspection.reason && inspection.rows.some(row => row.id === editing.id) ? editing : null;
  if (editing && !edit) setEditing(null);
  const cancelRename = () => { setEditing(null); setProblem(null); };
  const saveRename = () => {
    if (!edit || edit.scope !== inspection.renameScope || edit.reason !== inspection.reason) return;
    // Use this render's guarded callback only within the captured scope.
    // A delayed old-render handler still fails the hook's live current() check.
    if (inspection.rename(edit.id, edit.draft)) { setEditing(null); setProblem(null); }
    else setProblem(t('viewport.inspection.errRename'));
  };
  const capture = (keys?: readonly string[]) => {
    if (inspection.capture(name, keys)) { setName(''); setProblem(null); }
    else setProblem(t('viewport.inspection.errCapture'));
  };
  return <aside className="inspection-views-panel" aria-label={t('inspection.aria.panel')}>
    <div className="display-section-head">
      <span className="display-section-title">{t('viewport.inspection.title')}</span>
      <span className="inspection-views-meta">
        <span className="display-section-badge">{inspection.rows.length}/2</span>
        <InfoTip
          title={t('viewport.inspection.title')}
          desc={t('viewport.inspection.desc')}
          auditId="inspection-views-help"
        />
      </span>
    </div>
    <div className="inspection-views-input-row">
      <input
        className="inspection-views-input"
        aria-label={t('inspection.aria.nameInput')}
        placeholder={t('viewport.inspection.placeholder')}
        value={name}
        maxLength={80}
        onChange={e => { setName(e.target.value); setProblem(null); }}
      />
    </div>
    <div className="inspection-views-actions">
      <Button type="button" size="sm" variant="outline" className="display-action-btn" aria-label={t('inspection.aria.captureAll')} disabled={!inspection.canCapture || !name.trim()} onClick={() => capture()}>{t('viewport.inspection.captureAll')}</Button>
      <Button type="button" size="sm" variant="outline" className="display-action-btn" aria-label={t('inspection.aria.captureSelected')} disabled={!inspection.canCapture || !name.trim() || !selectedKeys.length} onClick={() => capture(selectedKeys)}>{t('viewport.inspection.selected')}</Button>
      <Button type="button" size="sm" variant="outline" className="display-action-btn" aria-label={t('inspection.aria.restore')} disabled={!inspection.canRestore} onClick={() => { if (!inspection.restore()) setProblem(t('viewport.inspection.errRestore')); else setProblem(null); }}>{t('viewport.inspection.restore')}</Button>
    </div>
    {inspection.rows.map(row => <div key={row.id} className="inspection-views-row">
      {edit?.id === row.id ? <>
        <input className="inspection-views-input" aria-label={t('inspection.aria.renameInput', { name: row.name })} value={edit.draft} maxLength={80} autoFocus
          onChange={e => { setEditing({ ...edit, draft: e.target.value }); setProblem(null); }}
          onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); cancelRename(); } }} />
        <button type="button" className="display-chip-btn" aria-label={t('inspection.aria.save', { name: row.name })} disabled={!edit.draft.trim() || !!inspection.reason} onClick={saveRename}>{t('viewport.inspection.save')}</button>
        <button type="button" className="display-chip-btn" aria-label={t('inspection.aria.cancel', { name: row.name })} onClick={cancelRename}>{t('viewport.inspection.cancel')}</button>
      </> : <>
        <span className="inspection-views-name">{row.name}{row.active ? t('viewport.inspection.activeSuffix') : row.stale ? t('viewport.inspection.staleSuffix') : ''}</span>
        <span className="inspection-views-row-btns">
          <button type="button" className="display-chip-btn" aria-label={t('inspection.aria.apply', { name: row.name })} title={row.staleReason} disabled={!!inspection.reason || row.stale}
            onClick={() => { if (!inspection.apply(row.id)) setProblem(row.staleReason ?? t('viewport.inspection.errApply')); else setProblem(null); }}>{t('viewport.inspection.apply')}</button>
          <button type="button" className="display-chip-btn" aria-label={t('inspection.aria.update', { name: row.name })} title={t('viewport.inspection.updateTip')} disabled={!!inspection.reason}
            onClick={() => { if (!inspection.update(row.id)) setProblem(t('viewport.inspection.errUpdate')); else setProblem(null); }}>{t('viewport.inspection.update')}</button>
          <button type="button" className="display-chip-btn" aria-label={t('inspection.aria.rename', { name: row.name })} disabled={!!inspection.reason}
            onClick={() => { setEditing({ id: row.id, draft: row.name, scope: inspection.renameScope, reason: inspection.reason }); setProblem(null); }}>{t('viewport.inspection.rename')}</button>
          <button type="button" className="display-chip-btn" aria-label={t('inspection.aria.delete', { name: row.name })} disabled={!!inspection.reason} onClick={() => { inspection.remove(row.id); setProblem(null); }}>{t('viewport.inspection.delete')}</button>
        </span>
      </>}
      {row.staleReason && <span role="status" className="warn small" style={{ flexBasis: '100%' }}>{row.staleReason}</span>}
    </div>)}
    {inspection.reason && <p role="status" className="muted small">{inspection.reason}</p>}
    {problem && <p role="status" className="warn small">{problem}</p>}
  </aside>;
}
