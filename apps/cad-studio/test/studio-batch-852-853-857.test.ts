import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatToleranceValue } from '../src/ui/drawing/FrameEditor';
import { preserveViewsAfterAutoLayout } from '../src/ui/drawing/useDrawingExports';
import { hasUnsavedNoteDraft } from '../src/ui/drawing/NotesList';
import { checkDrawingNoteI18nParity, translateDrawingNote } from '../src/i18n/drawingNoteI18n';
import type { DrawingSettings } from '@barocss/cad-model/drawing/types';

describe('Studio Batch #852, #853, #857 regressions', () => {
  it('#852: formatToleranceValue strips IEEE-754 float residue and preserves real precision', () => {
    assert.equal(formatToleranceValue(0.10000000149011612), '0.1');
    assert.equal(formatToleranceValue(0.20000000298023224), '0.2');
    assert.equal(formatToleranceValue(0.025), '0.025');
    assert.equal(formatToleranceValue(0.000125), '0.000125');
    assert.equal(formatToleranceValue(0), '0');
    assert.equal(formatToleranceValue(1e-7), '1e-7');
    assert.equal(formatToleranceValue(NaN), '');

    const railSource = readFileSync(new URL('../src/ui/drawing/DrawingToolRail.tsx', import.meta.url), 'utf8');
    assert.match(railSource, /group\.id === 'gdt'/);
    assert.match(railSource, /data-action="add-standalone-frame"/);
    assert.match(railSource, /Feature control frame/);
  });

  it('#853: preserveViewsAfterAutoLayout keeps user-shown views instead of silently dropping them', () => {
    const prev = { sheet: 'A4', scale: 1 } as unknown as DrawingSettings;
    const droppedNext = { sheet: 'A4', scale: 1, views: ['front', 'top', 'iso'] } as unknown as DrawingSettings;
    const kept = preserveViewsAfterAutoLayout(prev, droppedNext, ['right']);
    assert.deepEqual(kept.preserved, ['right']);
    assert.deepEqual(kept.settings.views, ['front', 'top', 'iso', 'right']);
    assert.ok(kept.settings.views?.includes('right'));

    const explicitPrev = { sheet: 'A4', scale: 1, views: ['front', 'top', 'iso'] } as unknown as DrawingSettings;
    const unchanged = preserveViewsAfterAutoLayout(explicitPrev, droppedNext, ['right']);
    assert.deepEqual(unchanged.preserved, []);
    assert.deepEqual(unchanged.settings.views, ['front', 'top', 'iso']);
  });

  it('#857: note editing preserves unsaved draft on Esc and exposes localized confirmation hints', () => {
    assert.equal(hasUnsavedNoteDraft('Original', null), false);
    assert.equal(hasUnsavedNoteDraft('Original', 'Original  '), false);
    assert.equal(hasUnsavedNoteDraft('Original', 'Updated'), true);

    assert.equal(checkDrawingNoteI18nParity().ok, true);
    assert.match(translateDrawingNote('en', 'note.editHint'), /Ctrl\/Cmd\+Enter/);
    assert.match(translateDrawingNote('ko', 'note.editHint'), /Ctrl\/Cmd\+Enter/);
    assert.match(translateDrawingNote('ko', 'note.discardPrompt'), /노트/);

    const notesSource = readFileSync(new URL('../src/ui/drawing/NotesList.tsx', import.meta.url), 'utf8');
    assert.match(notesSource, /data-note-edit-hint/);
    assert.match(notesSource, /data-note-discard-confirm/);
    assert.match(notesSource, /hasUnsavedNoteDraft\(selNote\.text, noteDraft\)/);
  });
});
