import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  STUDIO_COMMANDS,
  type StudioCommandCategory,
  type StudioCommandId,
} from '../app/commands/commandRegistry';
import {
  captureKeyChordFromEvent,
  detectKeybindingConflicts,
  formatKeyChordLabel,
  getEffectiveChordsForCommand,
  KEYMAP_PRESETS,
  keymapPresetDefinitionOf,
  type KeybindingConflict,
} from '../app/commands/keymap';
import {
  applyKeymapImport,
  exportKeymapJson,
  IMPORT_FORMAT_LABELS,
  previewKeymapImport,
  type KeymapImportFormat,
  type KeymapImportMode,
} from '../app/commands/keymapImportExport';
import type { KeymapPresetId } from '../app/commands/keymap';
import type { KeymapPreferencesState } from '../app/commands/useKeymapPreferences';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { ShortcutKeys } from './atoms';

const CATEGORY_OPTIONS: readonly { readonly value: '' | StudioCommandCategory; readonly labelKey: StudioI18nKey }[] = Object.freeze([
  Object.freeze({ value: '', labelKey: 'keymap.cat.all' }),
  Object.freeze({ value: 'sketch', labelKey: 'keymap.cat.sketch' }),
  Object.freeze({ value: 'modeling', labelKey: 'keymap.cat.modeling' }),
  Object.freeze({ value: 'view', labelKey: 'keymap.cat.view' }),
  Object.freeze({ value: 'subd', labelKey: 'keymap.cat.subd' }),
  Object.freeze({ value: 'drawing', labelKey: 'keymap.cat.drawing' }),
  Object.freeze({ value: 'skeleton', labelKey: 'keymap.cat.skeleton' }),
  Object.freeze({ value: 'general', labelKey: 'keymap.cat.general' }),
] as const);

const CATEGORY_BADGE_KEY: Readonly<Record<StudioCommandCategory, StudioI18nKey>> = Object.freeze({
  general: 'keymap.cat.general',
  modeling: 'keymap.badge.modeling',
  sketch: 'keymap.cat.sketch',
  view: 'keymap.cat.view',
  drawing: 'keymap.badge.drawing',
  subd: 'keymap.cat.subd',
  skeleton: 'keymap.cat.skeleton',
});

const PRESET_LABEL_KEY: Readonly<Record<KeymapPresetId, StudioI18nKey>> = Object.freeze({
  barocss: 'keymap.preset.barocss.label',
  'cad-standard-a': 'keymap.preset.cad-standard-a.label',
  'cad-standard-b': 'keymap.preset.cad-standard-b.label',
  'dcc-standard': 'keymap.preset.dcc-standard.label',
});

const PRESET_SUMMARY_KEY: Readonly<Record<KeymapPresetId, StudioI18nKey>> = Object.freeze({
  barocss: 'keymap.preset.barocss.summary',
  'cad-standard-a': 'keymap.preset.cad-standard-a.summary',
  'cad-standard-b': 'keymap.preset.cad-standard-b.summary',
  'dcc-standard': 'keymap.preset.dcc-standard.summary',
});

const IMPORT_FORMAT_LABEL_KEY: Readonly<Record<KeymapImportFormat, StudioI18nKey>> = Object.freeze({
  'barocss-json': 'keymap.importFormat.barocss-json',
  'dcc-py': 'keymap.importFormat.dcc-py',
  'external-cfg': 'keymap.importFormat.external-cfg',
  'external-xml': 'keymap.importFormat.external-xml',
  'generic-json': 'keymap.importFormat.generic-json',
  unknown: 'keymap.importFormat.unknown',
});

export interface KeymapPreferencesPanelProps {
  readonly keymap: KeymapPreferencesState;
}

export function KeymapPreferencesPanel({ keymap }: KeymapPreferencesPanelProps) {
  const t = useStudioT();
  const { preferences } = keymap;
  const [categoryFilter, setCategoryFilter] = useState<'' | StudioCommandCategory>('');
  const [query, setQuery] = useState('');
  const [capturingId, setCapturingId] = useState<StudioCommandId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    readonly commandId: StudioCommandId;
    readonly chord: string;
    readonly conflicts: readonly KeybindingConflict[];
  } | null>(null);
  const [importDraft, setImportDraft] = useState<{
    readonly fileName: string;
    readonly content: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<KeymapImportMode>('merge');
  const [dragActive, setDragActive] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const presetDef = keymapPresetDefinitionOf(preferences.preset);
  const customCount = Object.keys(preferences.overrides).length;

  const importPreview = useMemo(() => {
    if (!importDraft) return null;
    return previewKeymapImport(importDraft.content, preferences, {
      fileName: importDraft.fileName,
      mode: importMode,
    });
  }, [importDraft, importMode, preferences]);

  const loadImportFile = async (file: File) => {
    setImportStatus(null);
    setPendingConflict(null);
    setCapturingId(null);
    const content = await file.text();
    setImportDraft({ fileName: file.name, content });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void loadImportFile(file);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void loadImportFile(file);
    }
  };

  const handleExport = () => {
    const json = exportKeymapJson(preferences);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const fileName = `barocss-keymap-${preferences.preset}.json`;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setImportStatus(t('keymap.exportedStatus', { fileName }));
  };

  const handleApplyImport = () => {
    if (!importPreview || importPreview.error || importPreview.mapped.length === 0) return;
    const next = applyKeymapImport(importPreview, preferences, importMode);
    keymap.applyPreferences(next);
    setImportStatus(
      t('keymap.appliedStatus', {
        count: importPreview.mapped.length,
        fileName: importDraft?.fileName ?? 'import',
        mode: importMode === 'merge' ? t('keymap.modeMerge') : t('keymap.modeReplace'),
      }),
    );
    setImportDraft(null);
  };

  useEffect(() => {
    if (!capturingId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCapturingId(null);
        return;
      }
      const captured = captureKeyChordFromEvent(event);
      if (!captured) return;
      const conflicts = detectKeybindingConflicts(capturingId, captured, preferences);
      if (conflicts.length > 0) {
        setPendingConflict({ commandId: capturingId, chord: captured, conflicts });
      } else {
        setPendingConflict(null);
        keymap.setCommandBinding(capturingId, captured);
      }
      setCapturingId(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingId, keymap, preferences]);

  const rows = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    return STUDIO_COMMANDS.filter(cmd => {
      if (!cmd.rebindable) return false;
      if (categoryFilter && cmd.category !== categoryFilter) return false;
      if (!cleanQuery) return true;
      const chords = getEffectiveChordsForCommand(cmd.id, preferences).join(' ').toLowerCase();
      return (
        cmd.label.toLowerCase().includes(cleanQuery)
        || cmd.id.toLowerCase().includes(cleanQuery)
        || cmd.category.toLowerCase().includes(cleanQuery)
        || chords.includes(cleanQuery)
      );
    });
  }, [categoryFilter, preferences, query]);

  return (
    <div
      className={`nav-prefs-body ${dragActive ? 'rounded-md ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-transparent' : ''}`}
      role="tabpanel"
      aria-label={t('navPrefs.tabKeymap')}
      data-keymap-panel="active"
      data-keymap-preset={preferences.preset}
      onDragOver={event => { event.preventDefault(); if (!dragActive) setDragActive(true); }}
      onDragLeave={event => {
        if (event.currentTarget === event.target) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      <section className="nav-prefs-section" aria-label={t('keymap.sectionAria')}>
        <div className="nav-prefs-head">
          <h4>{t('keymap.presetTitle')}</h4>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="muted small">
              {t(PRESET_LABEL_KEY[presetDef.id])}{customCount > 0 ? ` (${t('keymap.customCount', { count: customCount })})` : ''}
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-[28px] px-2.5 text-[12.5px]"
              aria-label={t('keymap.exportAria')}
              onClick={handleExport}
            >
              {t('keymap.exportBtn')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-[28px] px-2.5 text-[12.5px]"
              aria-label={t('keymap.importAria')}
              onClick={() => fileInputRef.current?.click()}
            >
              {t('keymap.importBtn')}
            </Button>
            <TextInput
              ref={fileInputRef}
              type="file"
              accept=".json,.py,.cfg,.xml,.txt"
              aria-label={t('keymap.importFileAria')}
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        </div>
        {importStatus && (
          <div className="rounded border border-[var(--line)] bg-[var(--panel-2)]/60 px-2 py-1 text-[11px] text-muted-foreground" role="status" data-keymap-import-status="true">
            {importStatus}
          </div>
        )}
        <div className="nav-preset-grid" role="radiogroup" aria-label={t('keymap.presetsAria')}>
          {KEYMAP_PRESETS.map(preset => {
            const active = preferences.preset === preset.id;
            return (
              <Button
                key={preset.id}
                type="button"
                variant={active ? 'secondary' : 'outline'}
                size="sm"
                role="radio"
                aria-checked={active}
                data-keymap-preset-card={preset.id}
                className={`h-auto flex-col items-start gap-0.5 p-2.5 text-left whitespace-normal ${active ? 'border-primary bg-primary/15' : ''}`}
                onClick={() => {
                  setPendingConflict(null);
                  setCapturingId(null);
                  keymap.setPreset(preset.id);
                }}
              >
                <span className="text-[13px] font-semibold text-foreground">{t(PRESET_LABEL_KEY[preset.id])}</span>
                <span className="text-[12.5px] font-normal leading-snug text-[var(--text-2)]">{t(PRESET_SUMMARY_KEY[preset.id])}</span>
              </Button>
            );
          })}
        </div>
      </section>

      {importPreview && (
        <section
          className="space-y-2 rounded-md border border-primary/60 bg-[var(--panel-2)]/70 p-2.5 text-xs"
          aria-label={t('keymap.importPreviewAria')}
          data-keymap-import-preview="true"
          data-import-format={importPreview.detectedFormat}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold">{t('keymap.importPreviewTitle')}</span>
              <span className="rounded border border-[var(--line)] bg-[var(--panel)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {t(IMPORT_FORMAT_LABEL_KEY[importPreview.detectedFormat]) || IMPORT_FORMAT_LABELS[importPreview.detectedFormat]}
              </span>
              {importDraft?.fileName && (
                <span className="text-[11px] text-muted-foreground">{importDraft.fileName}</span>
              )}
            </div>
            <div className="flex items-center gap-1 text-[10px]">
              <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-300" data-import-count="mapped">
                {t('keymap.mappedCount', { count: importPreview.mapped.length })}
              </span>
              <span className={`rounded border px-1.5 py-0.5 font-medium ${importPreview.conflicts.length > 0 ? 'border-amber-500/50 bg-amber-500/15 text-amber-300' : 'border-[var(--line)] text-muted-foreground'}`} data-import-count="conflicts">
                {t('keymap.conflictsCount', { count: importPreview.conflicts.length })}
              </span>
              <span className="rounded border border-[var(--line)] px-1.5 py-0.5 text-muted-foreground" data-import-count="unmapped">
                {t('keymap.unmappedCount', { count: importPreview.unmapped.length })}
              </span>
            </div>
          </div>

          {importPreview.error ? (
            <div className="rounded border border-destructive/50 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive" role="alert">
              {importPreview.error}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1" role="radiogroup" aria-label={t('keymap.importModeAria')}>
                  <Button
                    type="button"
                    size="xs"
                    variant={importMode === 'merge' ? 'secondary' : 'ghost'}
                    role="radio"
                    aria-checked={importMode === 'merge'}
                    className={importMode === 'merge' ? 'border border-primary/50 bg-primary/15 text-foreground' : 'text-muted-foreground'}
                    onClick={() => setImportMode('merge')}
                  >
                    {t('keymap.modeMerge')}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={importMode === 'replace' ? 'secondary' : 'ghost'}
                    role="radio"
                    aria-checked={importMode === 'replace'}
                    className={importMode === 'replace' ? 'border border-primary/50 bg-primary/15 text-foreground' : 'text-muted-foreground'}
                    onClick={() => setImportMode('replace')}
                  >
                    {t('keymap.modeReplace')}
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    disabled={importPreview.mapped.length === 0}
                    aria-label={t('keymap.applyImportAria')}
                    onClick={handleApplyImport}
                  >
                    {t('keymap.applyBtn', { count: importPreview.mapped.length })}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t('keymap.cancelImportAria')}
                    onClick={() => setImportDraft(null)}
                  >
                    {t('keymap.cancel')}
                  </Button>
                </div>
              </div>

              {importPreview.mapped.length > 0 && (
                <div className="max-h-[150px] space-y-1 overflow-y-auto pr-1" role="list" aria-label={t('keymap.mappedListAria')}>
                  {importPreview.mapped.map(item => {
                    const hasConflict = importPreview.conflicts.some(c => c.commandId === item.commandId);
                    return (
                      <div
                        key={item.commandId}
                        role="listitem"
                        data-import-mapped-row={item.commandId}
                        className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-[11px] ${hasConflict ? 'border-amber-500/50 bg-amber-500/10' : 'border-[var(--line)] bg-[var(--panel)]/60'}`}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium">{item.label}</span>
                          <span className="ml-1.5 text-[10px] text-muted-foreground">{item.sourceCommand}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {item.previousChords.length > 0 ? (
                            item.previousChords.map(c => <ShortcutKeys key={`prev-${c}`} keys={formatKeyChordLabel(c)} size="sm" />)
                          ) : (
                            <span className="text-[10px] text-muted-foreground">—</span>
                          )}
                          <span className="text-muted-foreground">→</span>
                          {item.nextChords.map(c => <ShortcutKeys key={`next-${c}`} keys={formatKeyChordLabel(c)} size="sm" />)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {importPreview.conflicts.length > 0 && (
                <div className="rounded border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200" role="alert">
                  {t('keymap.conflictsDetected', { count: importPreview.conflicts.length })}{' '}
                  {importPreview.conflicts.slice(0, 3).map(c => `${c.label} (${formatKeyChordLabel(c.chord)}) vs ${c.conflictsWith.map(h => h.label).join(', ')}`).join(' · ')}
                </div>
              )}

              {importPreview.unmapped.length > 0 && (
                <details className="text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer select-none">
                    {t('keymap.unmappedEntries', { count: importPreview.unmapped.length })}
                  </summary>
                  <div className="mt-1 max-h-[96px] space-y-0.5 overflow-y-auto pl-2">
                    {importPreview.unmapped.map((item, idx) => (
                      <div key={`${item.sourceCommand}-${idx}`} className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[10px]">{item.sourceCommand} ({item.rawChord || '—'})</span>
                        <span className="shrink-0 text-[10px]">{item.reason}</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </section>
      )}

      {pendingConflict && (
        <div
          className="space-y-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-xs"
          role="alert"
          aria-label={t('keymap.conflictWarningAria')}
          data-keymap-conflict="true"
        >
          <div className="font-medium text-amber-300">
            {t('keymap.shortcutConflictFor')} <ShortcutKeys keys={formatKeyChordLabel(pendingConflict.chord)} size="sm" />
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t('keymap.alreadyBoundIn', { modes: pendingConflict.conflicts[0].sharedModes.join(', ') })}{' '}
            <b>{pendingConflict.conflicts.map(c => c.label).join(', ')}</b>.
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="default"
              size="xs"
              aria-label={t('keymap.assignAnywayAria')}
              onClick={() => {
                keymap.setCommandBinding(pendingConflict.commandId, pendingConflict.chord);
                setPendingConflict(null);
              }}
            >
              {t('keymap.assignAnyway')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setPendingConflict(null)}
            >
              {t('keymap.cancel')}
            </Button>
          </div>
        </div>
      )}

      <section className="nav-prefs-section" aria-label={t('keymap.commandsSectionAria')}>
        <div className="flex flex-wrap items-center gap-2">
          <TextInput
            aria-label={t('keymap.filterCommandsAria')}
            placeholder={t('keymap.searchPlaceholder')}
            className="h-[34px] min-w-[180px] flex-1 text-[13px]"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <Select
            value={categoryFilter || '__all__'}
            onValueChange={v => setCategoryFilter((v === '__all__' ? '' : v) as '' | StudioCommandCategory)}
          >
            <SelectTrigger aria-label={t('keymap.filterModeAria')} className="h-[34px] w-[132px] px-2.5 text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORY_OPTIONS.map(opt => (
                <SelectItem key={opt.value || 'all'} value={opt.value || '__all__'}>{t(opt.labelKey)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {customCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('keymap.resetAllAria')}
              onClick={() => {
                setPendingConflict(null);
                keymap.resetAll();
              }}
            >
              {t('keymap.resetAll', { count: customCount })}
            </Button>
          )}
        </div>

        <div className="max-h-[260px] space-y-1 overflow-y-auto pr-1" role="list" aria-label={t('keymap.rebindableListAria')}>
          {rows.map(cmd => {
            const chords = getEffectiveChordsForCommand(cmd.id, preferences);
            const isCustom = Boolean(preferences.overrides[cmd.id]?.length);
            const isCapturing = capturingId === cmd.id;
            return (
              <div
                key={cmd.id}
                role="listitem"
                data-command-row={cmd.id}
                className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-[13px] ${isCapturing ? 'border-primary bg-primary/15' : 'border-[var(--line)] bg-[var(--panel-2)]/40'}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-foreground">{cmd.label}</span>
                    <span className="shrink-0 rounded border border-[var(--line)] bg-[var(--ui-secondary)] px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-2)]">
                      {t(CATEGORY_BADGE_KEY[cmd.category])}
                    </span>
                    {isCustom && (
                      <span className="shrink-0 text-[11px] font-semibold uppercase text-[var(--studio-accent-text)]">
                        {t('keymap.customBadge')}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="flex items-center gap-1">
                    {isCapturing ? (
                      <span className="text-[12px] font-medium text-[var(--studio-accent-text)]">
                        {t('keymap.pressKeyPrompt')}
                      </span>
                    ) : chords.length > 0 ? (
                      chords.map(chord => <ShortcutKeys key={chord} keys={formatKeyChordLabel(chord)} size="md" />)
                    ) : (
                      <span className="text-[12px] text-[var(--text-2)]">{t('keymap.unbound')}</span>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant={isCapturing ? 'default' : 'ghost'}
                    size="xs"
                    className="h-[28px] px-2.5 text-[12.5px] text-[var(--text-2)] hover:text-foreground"
                    aria-label={t('keymap.rebindAria', { label: cmd.label })}
                    onClick={() => {
                      setPendingConflict(null);
                      setCapturingId(isCapturing ? null : cmd.id);
                    }}
                  >
                    {isCapturing ? t('keymap.cancel') : t('keymap.rebind')}
                  </Button>
                  {isCustom && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-[28px] px-2.5 text-[12.5px]"
                      aria-label={t('keymap.resetAria', { label: cmd.label })}
                      onClick={() => {
                        setPendingConflict(null);
                        keymap.resetCommandBinding(cmd.id);
                      }}
                    >
                      {t('keymap.reset')}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {rows.length === 0 && (
            <div className="py-4 text-center text-xs text-muted-foreground">{t('keymap.noMatching')}</div>
          )}
        </div>
        {!keymap.persistent && (
          <p className="muted small">{t('keymap.sessionOnly')}</p>
        )}
      </section>
    </div>
  );
}
