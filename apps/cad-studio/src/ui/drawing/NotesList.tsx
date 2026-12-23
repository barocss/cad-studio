// The drawing's NOTES (O16: split from DrawingWorkspace, on shadcn's components): each note's first line and leader; the selected one's text.
import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { DrawingNote, DrawingSettings } from '@barocss/cad-model/drawing';
import { Icon } from '../atoms';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import { translateDrawingNote } from '../../i18n/drawingNoteI18n';

/** True when a note draft contains unsaved changes compared to the saved note text. */
export function hasUnsavedNoteDraft(savedText: string, draftText: string | null): boolean {
  if (draftText === null) return false;
  return draftText.replace(/\s+$/, '') !== savedText;
}

export function NotesList({ settings, selected, selNote, noteDraft, setNoteDraft, noteBox, onSelect, remove, onRemoveLeader, onDuplicate, onChange, onAttach, attachReady, attachmentStatus }: {
  settings: DrawingSettings; selected: string | null; selNote: DrawingNote | undefined; noteDraft: string | null; setNoteDraft: Dispatch<SetStateAction<string | null>>;
  noteBox: RefObject<HTMLTextAreaElement | null>; onSelect(note: DrawingNote): void; remove(id: string): void; onRemoveLeader(note: DrawingNote): void; onDuplicate(note: DrawingNote): void;
  onChange(next: DrawingSettings): void;
  onAttach(note: DrawingNote): void; attachReady: boolean; attachmentStatus(note: DrawingNote): string;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const selectedRow = useRef<HTMLButtonElement>(null);
  const cancelBlur = useRef(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const commitDraft = () => {
    if (!selNote) return;
    const text = (noteDraft ?? selNote.text).replace(/\s+$/, '');
    if (text && text !== selNote.text) onChange({ ...settings, notes: settings.notes!.map(note => note === selNote ? { ...note, text } : note) });
    setNoteDraft(null);
    setConfirmDiscard(false);
  };

  return <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('drawWs.notes.heading')} <span className="muted">{settings.notes?.length ?? 0}</span></div>
        <div className="dw-dims">
          {(settings.notes ?? []).map(n => <div key={n.id} className={'dw-dim' + (selected === n.id ? ' sel' : '')}>
            <button type="button" className="dw-annotation-select" aria-label={t('drawWs.notes.ariaSelectNote', { id: n.id })} ref={selected === n.id ? selectedRow : undefined} aria-pressed={selected === n.id} onClick={() => onSelect(n)}>
              <b className="dw-note-text">{n.text.split('\n')[0]}</b><span>{n.leader ? `→ ${n.leader.view} · ` : ''}{attachmentStatus(n)}</span>
            </button>
            <Button variant="ghost" size="xs" aria-label={t('drawWs.notes.ariaRemoveNote', { id: n.id })} onClick={e => { e.stopPropagation(); remove(n.id); }}><Icon name="close" small /></Button>
          </div>)}
          {selNote && <>
            <Textarea ref={noteBox} className="dw-note-edit" aria-label={t('drawWs.notes.ariaNoteText')} rows={3} value={noteDraft ?? selNote.text}
              onChange={e => { setNoteDraft(e.target.value); if (confirmDiscard) setConfirmDiscard(false); }}
              onBlur={() => {
                if (cancelBlur.current) return;
                commitDraft();
              }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  if (hasUnsavedNoteDraft(selNote.text, noteDraft)) {
                    setConfirmDiscard(true);
                    return;
                  }
                  setConfirmDiscard(false);
                  cancelBlur.current = true;
                  if (selectedRow.current) selectedRow.current.focus({ preventScroll: true });
                  else event.currentTarget.blur();
                  cancelBlur.current = false;
                } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.blur();
                }
              }} />
            <div className="text-[11px] text-muted-foreground leading-snug" data-note-edit-hint>
              {translateDrawingNote(locale, 'note.editHint')}
            </div>
            {confirmDiscard && hasUnsavedNoteDraft(selNote.text, noteDraft) && (
              <div role="alert" className="dw-actions" data-note-discard-confirm>
                <span className="text-[11px]">{translateDrawingNote(locale, 'note.discardPrompt')}</span>
                <Button variant="ghost" size="xs" onClick={() => { setConfirmDiscard(false); noteBox.current?.focus({ preventScroll: true }); }}>
                  {translateDrawingNote(locale, 'note.keepEditing')}
                </Button>
                <Button variant="ghost" size="xs" onClick={() => {
                  setConfirmDiscard(false);
                  setNoteDraft(null);
                  cancelBlur.current = true;
                  if (selectedRow.current) selectedRow.current.focus({ preventScroll: true });
                  else noteBox.current?.blur();
                  cancelBlur.current = false;
                }}>
                  {translateDrawingNote(locale, 'note.discardChanges')}
                </Button>
              </div>
            )}
            <div className="dw-actions">
              <Button variant="ghost" disabled={!attachReady} onClick={() => onAttach(selNote)}>{selNote.leader?.target ? t('drawWs.notes.reselectEndpoint') : t('drawWs.notes.attachToEndpoint')}</Button>
              <Button variant="ghost" onClick={() => onDuplicate(selNote)}>{t('drawWs.notes.duplicateNote')}</Button>
              {selNote.leader && <Button variant="ghost" onClick={() => onRemoveLeader(selNote)}>{t('drawWs.notes.removeLeader')}</Button>}
            </div>
          </>}
        </div>
  </>;
}
