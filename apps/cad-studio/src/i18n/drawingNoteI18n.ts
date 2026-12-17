import type { StudioLocale } from './studioI18n';

const EN_DRAWING_NOTE = {
  'note.editHint': 'Ctrl/Cmd+Enter or click outside to apply · Esc to cancel',
  'note.discardPrompt': 'Discard unsaved note changes?',
  'note.keepEditing': 'Keep editing',
  'note.discardChanges': 'Discard',
} as const;

export type DrawingNoteI18nKey = keyof typeof EN_DRAWING_NOTE;

const KO_DRAWING_NOTE: Record<DrawingNoteI18nKey, string> = {
  'note.editHint': 'Ctrl/Cmd+Enter 또는 바깥 클릭으로 확정 · Esc 취소',
  'note.discardPrompt': '저장하지 않은 노트 변경 내용을 버릴까요?',
  'note.keepEditing': '계속 편집',
  'note.discardChanges': '버리기',
};

export function translateDrawingNote(locale: StudioLocale, key: DrawingNoteI18nKey): string {
  return locale === 'ko' ? KO_DRAWING_NOTE[key] : EN_DRAWING_NOTE[key];
}

export function checkDrawingNoteI18nParity(): { ok: boolean; missingInKo: string[]; extraInKo: string[] } {
  const enKeys = Object.keys(EN_DRAWING_NOTE);
  const koKeys = Object.keys(KO_DRAWING_NOTE);
  const missingInKo = enKeys.filter(k => !Object.hasOwn(KO_DRAWING_NOTE, k));
  const extraInKo = koKeys.filter(k => !Object.hasOwn(EN_DRAWING_NOTE, k));
  return { ok: missingInKo.length === 0 && extraInKo.length === 0, missingInKo, extraInKo };
}
