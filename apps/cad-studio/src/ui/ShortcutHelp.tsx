import { commandIconName } from './commandIcons';
import { localizedCommandTooltipLabel } from './commandI18n';
// The keyboard and mouse at a glance (? opens it): every command's key by group, the general keys, and
// how the mouse moves the view and picks.
import { useEffect } from 'react';
import { commands } from '@barocss/cad-model/app';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ShortcutKeys } from '@/components/ui/kbd';
import { ToolIconButton } from '@/components/ui/tool-button';
import { DEFAULT_REPEAT_SHORTCUT, formatShortcutKbd } from '../app/repeatCommand';
import { CANONICAL_SKETCH_SHORTCUTS } from '../sketch/sketchErgonomics';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  formatKeyChordLabel,
  getEffectiveChordsForCommand,
  getModelCommandShortcutLabel,
  getShortcutLabel,
  keymapPresetDefinitionOf,
  matchesKeyChord,
  type KeymapPreferences,
} from '../app/commands/keymap';
import { Icon, Kbd } from './atoms';

const GROUPS: readonly [string, StudioMessageKey][] = Object.freeze([
  ['create', 'help.group.create'],
  ['modify', 'help.group.modify'],
  ['pattern', 'help.group.pattern'],
  ['combine', 'help.group.combine'],
  ['inspect', 'help.group.inspect'],
]);

const WORKSPACE_SHORTCUT_DEFS: readonly [string, StudioMessageKey][] = Object.freeze([
  ['Design · Assemble · Draw', 'help.workspaces.designAssembleDraw'],
  ['Manufacture · Simulate · Render', 'help.workspaces.manufactureSimulateRender'],
  ['⌥V', 'help.workspaces.variants'],
  ['⌘L', 'help.workspaces.copilot'],
  ['⌘K / ⇧⌘K / Space', 'help.workspaces.palette'],
  ['⌥⌘K', 'help.workspaces.inlineAi'],
  ['Quick-Fit', 'help.workspaces.quickFit'],
]);

const GENERAL_SHORTCUT_DEFS: readonly [string, StudioMessageKey][] = Object.freeze([
  ['Space / ⌘K', 'help.general.findCommand'],
  ['⌥V', 'help.general.openVariants'],
  ['⌥⌘K', 'help.general.askAiInline'],
  ['⌘L', 'help.general.toggleCopilot'],
  ['Space / ⌘↵', 'help.general.acceptProposal'],
  ['Alt+M', 'help.general.focusMeasure'],
  ['Alt+H', 'help.general.restoreHidden'],
  ['⇧H', 'help.general.peekHidden'],
  ['Enter', 'help.general.apply'],
  ['⇧Enter', 'help.general.applyRepeat'],
  ['Esc', 'help.general.cancelClear'],
  ['Del', 'help.general.deletePicked'],
  ['⌘Z / ⇧⌘Z', 'help.general.undoRedo'],
  ['⌘D', 'help.general.duplicateBody'],
  ['Ctrl+B / ⌘B', 'help.general.printFace'],
  ['⌘C / ⌘V', 'help.general.copyPaste'],
  ['← → ↑ ↓', 'help.general.nudgeXY'],
  ['PgUp / PgDn', 'help.general.nudgeZ'],
  ['⌘S', 'help.general.save'],
  ['F', 'help.general.fitView'],
  ['?', 'help.general.thisList'],
]);

const MOUSE_SHORTCUT_DEFS: readonly [string, StudioMessageKey][] = Object.freeze([
  ['Click', 'help.mouse.click'],
  ['Shift-click', 'help.mouse.shiftClick'],
  ['Drag', 'help.mouse.drag'],
  ['Right-drag / Alt-drag', 'help.mouse.orbit'],
  ['Right-drag (gesture)', 'help.mouse.gestureRing'],
  ['Middle-drag / Shift-right-drag', 'help.mouse.pan'],
  ['Space-hold + Left-drag', 'help.mouse.spacePan'],
  ['Wheel', 'help.mouse.zoom'],
  ['Right-click', 'help.mouse.contextMenu'],
  ['Double-click a face', 'help.mouse.dblClickFace'],
  ['Double-click an edge', 'help.mouse.dblClickEdge'],
  ['Double-click a name', 'help.mouse.dblClickName'],
]);

export const WORKSPACE_SHORTCUTS: [string, string][] = WORKSPACE_SHORTCUT_DEFS.map(([k, key]) => [k, studioT('en', key)]);
export const MOUSE: [string, string][] = MOUSE_SHORTCUT_DEFS.map(([k, key]) => [k, studioT('en', key)]);

export function buildShortcutHelpEntries(
  repeatShortcut = DEFAULT_REPEAT_SHORTCUT,
  gestureTriggerLabel?: string,
  keymap: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
  locale: StudioLocale = loadStudioLocale(),
): {
  workspaces: [string, string][];
  general: [string, string][];
  mouse: [string, string][];
  sketch: readonly { readonly id: string; readonly keys: string; readonly labelKey: string }[];
} {
  const customRepeatKey = keymap.overrides['general.repeatLast']?.length
    ? getShortcutLabel('general.repeatLast', keymap)
    : null;
  const repeatKey = customRepeatKey ?? formatShortcutKbd(repeatShortcut);
  const fitKey = getShortcutLabel('view.fit', keymap) ?? 'F';
  const deleteKey = getShortcutLabel('model.deleteSelection', keymap) ?? 'Del';
  const paletteChords = getEffectiveChordsForCommand('general.openPalette', keymap).map(formatKeyChordLabel);
  const paletteKey = paletteChords.length ? paletteChords.join(' / ') : 'Space / ⇧⌘K';
  const duplicateKey = getShortcutLabel('model.duplicate', keymap) ?? '⌘D';
  const printFaceKey = getShortcutLabel('model.printFace', keymap) ?? 'Ctrl+B / ⌘B';
  const helpKey = getShortcutLabel('general.openHelp', keymap) ?? '?';
  const mappedGeneral = GENERAL_SHORTCUT_DEFS.map(([k, key]): [string, string] => {
    const label = studioT(locale, key);
    if (key === 'help.general.findCommand') return [paletteKey, label];
    if (key === 'help.general.fitView') return [fitKey, label];
    if (key === 'help.general.deletePicked') return [deleteKey, label];
    if (key === 'help.general.duplicateBody') return [duplicateKey, label];
    if (key === 'help.general.printFace') return [printFaceKey, label];
    if (key === 'help.general.thisList') return [helpKey, label];
    return [k, label];
  });
  const general: [string, string][] = [
    mappedGeneral[0],
    [repeatKey, studioT(locale, 'help.general.repeatLast')],
    ...mappedGeneral.slice(1),
  ];
  const workspaces: [string, string][] = WORKSPACE_SHORTCUT_DEFS.map(([k, key]) => [
    key === 'help.workspaces.palette' ? paletteKey : k,
    studioT(locale, key),
  ]);
  const mouse: [string, string][] = MOUSE_SHORTCUT_DEFS.map(([k, key]) => [
    gestureTriggerLabel && key === 'help.mouse.gestureRing' ? gestureTriggerLabel : k,
    studioT(locale, key),
  ]);
  const sketch = CANONICAL_SKETCH_SHORTCUTS.map(entry => ({
    id: entry.id,
    keys: entry.keys,
    labelKey: entry.labelKey,
  }));
  return { workspaces, general, mouse, sketch };
}

export function ShortcutHelp({
  onClose,
  drawingTools,
  returnFocus,
  repeatShortcut = DEFAULT_REPEAT_SHORTCUT,
  gestureTriggerLabel,
  keymap = DEFAULT_KEYMAP_PREFERENCES,
  onCustomizeKeymap,
  onOpenAgentMcpSetup,
  onOpenGuidedTutorial,
}: {
  onClose(): void;
  drawingTools?: readonly { label: string; key: string; hint: string }[];
  returnFocus?: HTMLElement | null;
  repeatShortcut?: string;
  gestureTriggerLabel?: string;
  keymap?: KeymapPreferences;
  onCustomizeKeymap?: () => void;
  onOpenAgentMcpSetup?: () => void;
  onOpenGuidedTutorial?: () => void;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const { workspaces: workspaceRows, general: generalRows, mouse: mouseRows, sketch: sketchRows } = buildShortcutHelpEntries(repeatShortcut, gestureTriggerLabel, keymap, locale);
  const activePreset = keymapPresetDefinitionOf(keymap.preset);
  const customCount = Object.keys(keymap.overrides).length;
  useEffect(() => {
    const helpChords = getEffectiveChordsForCommand('general.openHelp', keymap);
    const key = (e: KeyboardEvent) => { if (!e.isComposing && (e.key === 'Escape' || e.key === '?' || helpChords.some(c => matchesKeyChord(e, c)))) {
      e.preventDefault(); e.stopImmediatePropagation(); onClose();
    } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose, keymap]);
  return (
    // (G12f: shadcn's Dialog — its overlay, focus kept inside, a click outside closing it.)
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent role="dialog" aria-modal="true" className="card help" overlayClassName="help-scrim bg-black/35" aria-label={drawingTools ? t('help.drawingTitle') : t('help.title')} aria-describedby={undefined}
        onCloseAutoFocus={event => {
          if (!returnFocus?.isConnected) return;
          event.preventDefault();
          returnFocus.focus();
        }}>
        <div className="card-title">
          <div className="flex items-center gap-2">
            <DialogTitle>{drawingTools ? t('help.drawingTitle') : t('help.title')}</DialogTitle>
            {!drawingTools && (
              <span className="rounded border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground" data-help-keymap-preset={activePreset.id}>
                {activePreset.label}{customCount > 0 ? ` · ${t('help.customCount', { count: customCount })}` : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {!drawingTools && onOpenGuidedTutorial && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={t('help.tutorialBtn')}
                data-open-guided-tutorial="help-dialog"
                onClick={() => {
                  onClose();
                  onOpenGuidedTutorial();
                }}
              >
                {t('help.tutorialBtn')}
              </Button>
            )}
            {!drawingTools && onOpenAgentMcpSetup && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={t('help.mcpBtn')}
                data-open-agent-mcp-setup="help-dialog"
                onClick={onOpenAgentMcpSetup}
              >
                {t('help.mcpBtn')}
              </Button>
            )}
            {!drawingTools && onCustomizeKeymap && (
              <Button type="button" variant="outline" size="xs" aria-label={t('help.customizeBtn')} onClick={onCustomizeKeymap}>
                {t('help.customizeBtn')}
              </Button>
            )}
            <ToolIconButton size="tiny" aria-label={t('help.closeAria')} onClick={onClose}><Icon name="close" small /></ToolIconButton>
          </div>
        </div>
        {drawingTools ? <div className="help-cols"><section>
          {drawingTools.map(tool => <div key={tool.key} className="help-row" style={{ height: 'auto', minHeight: 24, alignItems: 'start', marginBlock: 6 }}><span>{tool.label}<small className="muted block">{tool.hint}</small></span><Kbd>{tool.key}</Kbd></div>)}
        </section><section><h4>{t('help.drawingSection')}</h4><div className="help-row"><span>{t('help.drawingCancel')}</span><Kbd>Esc</Kbd></div>
          <div className="help-row"><span>{t('help.drawingDelete')}</span><Kbd>{getShortcutLabel('drawing.deleteSelection', keymap) ?? 'Del'}</Kbd></div></section></div>
        : <div className="help-cols">
          <section>{GROUPS.map(([g, labelKey]) => {
            const list = commands
              .map(c => ({ cmd: c, label: getModelCommandShortcutLabel(c.id, c.shortcut, keymap) }))
              .filter(item => item.cmd.group === g && Boolean(item.label));
            return list.length ? <div key={g}><h4>{t(labelKey)}</h4>{list.map(({ cmd: c, label }) => <div key={c.id} className="help-row"><Icon name={commandIconName(c.id, c.icon)} small /><span>{localizedCommandTooltipLabel(c, t)}</span><Kbd>{label}</Kbd></div>)}</div> : null;
          })}</section>
          <section>
            <div data-sketch-shortcut-table="true">
              <h4>{t('help.sketch.sectionTitle')}</h4>
              {sketchRows.map(entry => (
                <div key={entry.id} className="help-row" data-sketch-shortcut-row={entry.id} style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}>
                  <span>{t(entry.labelKey as StudioMessageKey)}</span>
                  <ShortcutKeys keys={entry.keys} size="sm" />
                </div>
              ))}
            </div>
            <h4>{t('help.workspaces.sectionTitle')}</h4>
            {workspaceRows.map(([k, what]) => <div key={k} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><Kbd>{k}</Kbd></div>)}
            <h4>{t('help.general.sectionTitle')}</h4>{generalRows.map(([k, what]) => <div key={k} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><Kbd>{k}</Kbd></div>)}
            <h4>{t('help.mouse.sectionTitle')}</h4>{mouseRows.map(([k, what]) => <div key={k} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><span className="muted">{k}</span></div>)}</section>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
