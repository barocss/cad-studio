// #1638: Saved named body selections UI inside ModelBrowser.
import { useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  MAX_NAMED_SELECTIONS,
  MAX_NAMED_SELECTION_NAME_LENGTH,
  withNamedSelections,
  type NamedBodySelection,
} from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  allocateNamedSelectionId,
  formatNamedSelectionFeedback,
  resolveNamedBodySelection,
} from '../app/namedBodySelections';

export function SavedBodySelections({
  doc,
  bodies,
  selectedBodyIndices,
  owner,
  blocked,
  onSelect,
  onCommit,
}: {
  doc: StudioDoc;
  bodies: readonly BodyResult[];
  selectedBodyIndices: readonly number[];
  owner: object;
  blocked: string | null;
  onSelect(indices: number[], owner: object): boolean;
  onCommit(next: StudioDoc, capture?: boolean): boolean;
}) {
  const t = useStudioT();
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState('');
  const saved = doc.namedSelections ?? [];
  const selectedKeys = selectedBodyIndices
    .map(idx => bodies[idx]?.key)
    .filter((key): key is string => typeof key === 'string' && !key.includes('/'));
  const uniqueSelectedKeys = [...new Set(selectedKeys)];
  const canSave = !blocked && uniqueSelectedKeys.length > 0 && name.trim().length > 0 && saved.length < MAX_NAMED_SELECTIONS;

  const handleSave = () => {
    const trimmed = name.trim();
    if (!canSave || !trimmed) return;
    const entry: NamedBodySelection = {
      id: allocateNamedSelectionId(saved),
      name: trimmed,
      bodyKeys: uniqueSelectedKeys,
    };
    const nextDoc = withNamedSelections(doc, [...saved, entry]);
    if (onCommit(nextDoc, true)) {
      setName('');
      setFeedback(
        uniqueSelectedKeys.length === 1
          ? t('tree.saved.savedOne', { name: trimmed })
          : t('tree.saved.savedMany', { name: trimmed, count: uniqueSelectedKeys.length }),
      );
    }
  };

  const handleRecall = (entry: NamedBodySelection) => {
    if (blocked) return;
    const res = resolveNamedBodySelection(entry, doc, bodies);
    if (res.resolvedIndices.length > 0) {
      const ok = onSelect(res.resolvedIndices, owner);
      if (!ok) {
        setFeedback(t('tree.saved.staleRetry'));
        return;
      }
    }
    setFeedback(formatNamedSelectionFeedback(entry.name, res));
  };

  const handleDelete = (id: string, entryName: string) => {
    if (blocked) return;
    const nextDoc = withNamedSelections(doc, saved.filter(s => s.id !== id));
    if (onCommit(nextDoc, true)) {
      setFeedback(t('tree.saved.removed', { name: entryName }));
    }
  };

  return (
    <details
      className="small"
      onPointerDown={event => { if (blocked) event.preventDefault(); }}
      onKeyDown={event => event.stopPropagation()}
      onKeyUp={event => event.stopPropagation()}
    >
      <summary>{t('tree.savedSelections', { count: saved.length })}</summary>
      <label className="field">
        <span>{t('tree.selectionName')}</span>
        <input
          aria-label={t('tree.savedSelectionNameAria')}
          disabled={!!blocked}
          maxLength={MAX_NAMED_SELECTION_NAME_LENGTH}
          placeholder={t('tree.saved.placeholder')}
          value={name}
          onChange={event => { setName(event.target.value); setFeedback(''); }}
        />
      </label>
      <button
        type="button"
        aria-label={t('tree.saveCurrent', { count: uniqueSelectedKeys.length })}
        title={!canSave ? (blocked || t('tree.saveCurrentDisabled')) : t('tree.saveCurrent', { count: uniqueSelectedKeys.length })}
        disabled={!canSave}
        onClick={handleSave}
      >
        {t('tree.saveCurrent', { count: uniqueSelectedKeys.length })}
      </button>
      {saved.length === 0 ? (
        <p className="muted">{t('tree.saved.emptyHint')}</p>
      ) : (
        <ul aria-label="Saved body selections list">
          {saved.map(entry => {
            const res = resolveNamedBodySelection(entry, doc, bodies);
            return (
              <li key={entry.id}>
                <span>
                  {entry.name} ({res.resolvedKeys.length}/{entry.bodyKeys.length}
                  {res.hiddenKeys.length ? t('tree.saved.hiddenSuffix', { count: res.hiddenKeys.length }) : ''}
                  {res.missingKeys.length ? t('tree.saved.missingSuffix', { count: res.missingKeys.length }) : ''})
                </span>{' '}
                <button type="button" aria-label={`${t('tree.select')} ${entry.name}`} disabled={!!blocked} onClick={() => handleRecall(entry)}>
                  {t('tree.select')}
                </button>{' '}
                <button type="button" aria-label={`${t('tree.delete')} ${entry.name}`} disabled={!!blocked} onClick={() => handleDelete(entry.id, entry.name)}>
                  {t('tree.delete')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {feedback && <p role="status" aria-label="Saved selection status">{feedback}</p>}
    </details>
  );
}
