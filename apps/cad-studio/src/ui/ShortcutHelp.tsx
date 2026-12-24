import { commandIconName } from './commandIcons';
import { localizedCommandTooltipLabel } from './commandI18n';
// The keyboard and mouse at a glance (? opens it): every command's key by group, the general keys, and
// how the mouse moves the view and picks.
import { Fragment, useEffect } from 'react';
import { commands } from '@barocss/cad-model/app';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ShortcutKeys } from '@/components/ui/kbd';
import { ToolIconButton } from '@/components/ui/tool-button';
import { DEFAULT_REPEAT_SHORTCUT } from '../app/repeatCommand';
import { CANONICAL_SKETCH_SHORTCUTS } from '../sketch/sketchErgonomics';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  formatKeyChordLabelForPlatform,
  getEffectiveChordsForCommand,
  getModelCommandShortcutLabel,
  getShortcutLabel,
  isApplePlatform,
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
  ['__WORKSPACE_PRIMARY__', 'help.workspaces.designAssembleDraw'],
  ['__WORKSPACE_SECONDARY__', 'help.workspaces.manufactureSimulateRender'],
  ['Alt+V', 'help.workspaces.variants'],
  ['Mod+L', 'help.workspaces.copilot'],
  ['Mod+K / Shift+Mod+K / Space', 'help.workspaces.palette'],
  ['Alt+Mod+K', 'help.workspaces.inlineAi'],
  ['__QUICK_FIT__', 'help.workspaces.quickFit'],
]);

const GENERAL_SHORTCUT_DEFS: readonly [string, StudioMessageKey][] = Object.freeze([
  ['Space / Mod+K', 'help.general.findCommand'],
  ['Alt+V', 'help.general.openVariants'],
  ['Alt+Mod+K', 'help.general.askAiInline'],
  ['Mod+L', 'help.general.toggleCopilot'],
  ['Space / Mod+Enter', 'help.general.acceptProposal'],
  ['Alt+M', 'help.general.focusMeasure'],
  ['Alt+H', 'help.general.restoreHidden'],
  ['Shift+H', 'help.general.peekHidden'],
  ['Enter', 'help.general.apply'],
  ['Shift+Enter', 'help.general.applyRepeat'],
  ['Esc', 'help.general.cancelClear'],
  ['Del', 'help.general.deletePicked'],
  ['Mod+Z / Shift+Mod+Z', 'help.general.undoRedo'],
  ['Mod+D', 'help.general.duplicateBody'],
  ['Mod+B', 'help.general.printFace'],
  ['Mod+C / Mod+V', 'help.general.copyPaste'],
  ['← → ↑ ↓', 'help.general.nudgeXY'],
  ['PgUp / PgDn', 'help.general.nudgeZ'],
  ['Mod+S', 'help.general.save'],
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

/** Formats a single or `' / '`-delimited chord spec uniformly for the active OS (`mac` vs non-Mac, #1459). */
export function formatHelpChordSpec(spec: string, mac: boolean): string {
  if (!spec) return spec;
  if (spec.includes(' / ')) {
    return spec.split(' / ').map(part => formatHelpChordSpec(part.trim(), mac)).join(' / ');
  }
  if (/^(?:Mod|Ctrl|Alt|Shift|Meta)\+/i.test(spec)) {
    return formatKeyChordLabelForPlatform(spec, mac);
  }
  return spec;
}

function isPlainShortcutChord(spec: string): boolean {
  if (!spec || spec.includes('·') || spec.includes('→')) return false;
  return true;
}

function HelpShortcutCell({ spec, isMac }: { readonly spec: string; readonly isMac: boolean }) {
  if (!isPlainShortcutChord(spec)) {
    return <span className="rounded border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[11px] font-medium text-foreground/90 whitespace-nowrap">{spec}</span>;
  }
  const parts = spec.split(' / ').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1" data-help-shortcut-group={spec}>
        {parts.map((part, idx) => (
          <Fragment key={`${part}-${idx}`}>
            {idx > 0 && <span className="text-[10.5px] text-muted-foreground">/</span>}
            <ShortcutKeys keys={part} size="sm" isMac={isMac} />
          </Fragment>
        ))}
      </span>
    );
  }
  return <ShortcutKeys keys={spec} size="sm" isMac={isMac} />;
}

export const WORKSPACE_SHORTCUTS: [string, string][] = WORKSPACE_SHORTCUT_DEFS.map(([k, key]) => [
  k === '__WORKSPACE_PRIMARY__'
    ? studioT('en', 'help.workspaces.primaryRow')
    : k === '__WORKSPACE_SECONDARY__'
      ? studioT('en', 'help.workspaces.secondaryRow')
      : k === '__QUICK_FIT__'
        ? studioT('en', 'help.workspaces.quickFitBadge')
        : k,
  studioT('en', key),
]);
export const MOUSE: [string, string][] = MOUSE_SHORTCUT_DEFS.map(([k, key]) => [k, studioT('en', key)]);

export function buildShortcutHelpEntries(
  repeatShortcut = DEFAULT_REPEAT_SHORTCUT,
  gestureTriggerLabel?: string,
  keymap: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
  locale: StudioLocale = loadStudioLocale(),
  mac: boolean = isApplePlatform(),
): {
  workspaces: [string, string][];
  general: [string, string][];
  mouse: [string, string][];
  sketch: readonly { readonly id: string; readonly keys: string; readonly labelKey: string }[];
} {
  const customRepeatChords = keymap.overrides['general.repeatLast'];
  const repeatKey = customRepeatChords?.length
    ? formatKeyChordLabelForPlatform(customRepeatChords[0], mac)
    : formatHelpChordSpec(repeatShortcut, mac);
  const firstChordFor = (id: Parameters<typeof getEffectiveChordsForCommand>[0], fallback: string) => {
    const chords = getEffectiveChordsForCommand(id, keymap);
    return chords.length ? formatKeyChordLabelForPlatform(chords[0], mac) : formatHelpChordSpec(fallback, mac);
  };
  const fitKey = firstChordFor('view.fit', 'F');
  const deleteKey = firstChordFor('model.deleteSelection', 'Del');
  const paletteChords = getEffectiveChordsForCommand('general.openPalette', keymap).map(c => formatKeyChordLabelForPlatform(c, mac));
  const paletteKey = paletteChords.length ? paletteChords.join(' / ') : formatHelpChordSpec('Space / Shift+Mod+K', mac);
  const duplicateKey = firstChordFor('model.duplicate', 'Mod+D');
  const printFaceKey = firstChordFor('model.printFace', 'Mod+B');
  const helpKey = firstChordFor('general.openHelp', '?');
  const mappedGeneral = GENERAL_SHORTCUT_DEFS.map(([k, key]): [string, string] => {
    const label = studioT(locale, key);
    if (key === 'help.general.findCommand') return [paletteKey, label];
    if (key === 'help.general.fitView') return [fitKey, label];
    if (key === 'help.general.deletePicked') return [deleteKey, label];
    if (key === 'help.general.duplicateBody') return [duplicateKey, label];
    if (key === 'help.general.printFace') return [printFaceKey, label];
    if (key === 'help.general.thisList') return [helpKey, label];
    return [formatHelpChordSpec(k, mac), label];
  });
  const general: [string, string][] = [
    mappedGeneral[0],
    [repeatKey, studioT(locale, 'help.general.repeatLast')],
    ...mappedGeneral.slice(1),
  ];
  const workspaces: [string, string][] = WORKSPACE_SHORTCUT_DEFS.map(([k, key]) => {
    const displayKey =
      key === 'help.workspaces.palette'
        ? paletteKey
        : k === '__WORKSPACE_PRIMARY__'
          ? studioT(locale, 'help.workspaces.primaryRow')
          : k === '__WORKSPACE_SECONDARY__'
            ? studioT(locale, 'help.workspaces.secondaryRow')
            : k === '__QUICK_FIT__'
              ? studioT(locale, 'help.workspaces.quickFitBadge')
              : formatHelpChordSpec(k, mac);
    return [displayKey, studioT(locale, key)];
  });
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
  const isMac = isApplePlatform();
  const { workspaces: workspaceRows, general: generalRows, mouse: mouseRows, sketch: sketchRows } = buildShortcutHelpEntries(repeatShortcut, gestureTriggerLabel, keymap, locale, isMac);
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
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{drawingTools ? t('help.drawingTitle') : t('help.title')}</DialogTitle>
            {!drawingTools && (
              <span className="rounded border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground" data-help-keymap-preset={activePreset.id}>
                {activePreset.label}{customCount > 0 ? ` · ${t('help.customCount', { count: customCount })}` : ''}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5" data-help-header-actions="true">
            {!drawingTools && onOpenGuidedTutorial && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="shrink-0 whitespace-nowrap"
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
                className="shrink-0 whitespace-nowrap"
                aria-label={t('help.mcpBtn')}
                data-open-agent-mcp-setup="help-dialog"
                onClick={onOpenAgentMcpSetup}
              >
                {t('help.mcpBtn')}
              </Button>
            )}
            {!drawingTools && onCustomizeKeymap && (
              <Button type="button" variant="outline" size="xs" className="shrink-0 whitespace-nowrap" aria-label={t('help.customizeBtn')} onClick={onCustomizeKeymap}>
                {t('help.customizeBtn')}
              </Button>
            )}
            <ToolIconButton size="tiny" aria-label={t('help.closeAria')} onClick={onClose}><Icon name="close" small /></ToolIconButton>
          </div>
        </div>
        {drawingTools ? <div className="help-cols"><section>
          {drawingTools.map(tool => <div key={tool.key} className="help-row" style={{ height: 'auto', minHeight: 24, alignItems: 'start', marginBlock: 6 }}><span>{tool.label}<small className="muted block">{tool.hint}</small></span><ShortcutKeys keys={tool.key} size="sm" isMac={isMac} /></div>)}
        </section><section><h4>{t('help.drawingSection')}</h4><div className="help-row"><span>{t('help.drawingCancel')}</span><ShortcutKeys keys="Esc" size="sm" isMac={isMac} /></div>
          <div className="help-row"><span>{t('help.drawingDelete')}</span><ShortcutKeys keys={getShortcutLabel('drawing.deleteSelection', keymap) ?? 'Del'} size="sm" isMac={isMac} /></div></section></div>
        : <div className="help-cols">
          <section>{GROUPS.map(([g, labelKey]) => {
            const list = commands
              .map(c => ({ cmd: c, label: getModelCommandShortcutLabel(c.id, c.shortcut, keymap) }))
              .filter(item => item.cmd.group === g && Boolean(item.label));
            return list.length ? <div key={g}><h4>{t(labelKey)}</h4>{list.map(({ cmd: c, label }) => <div key={c.id} className="help-row"><Icon name={commandIconName(c.id, c.icon)} small /><span>{localizedCommandTooltipLabel(c, t)}</span>{label ? <ShortcutKeys keys={label} size="sm" isMac={isMac} /> : <Kbd>{label}</Kbd>}</div>)}</div> : null;
          })}</section>
          <section>
            <div data-sketch-shortcut-table="true">
              <h4>{t('help.sketch.sectionTitle')}</h4>
              {sketchRows.map(entry => (
                <div key={entry.id} className="help-row" data-sketch-shortcut-row={entry.id} style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}>
                  <span>{t(entry.labelKey as StudioMessageKey)}</span>
                  <ShortcutKeys keys={entry.keys} size="sm" isMac={isMac} />
                </div>
              ))}
            </div>
            <h4>{t('help.workspaces.sectionTitle')}</h4>
            {workspaceRows.map(([k, what]) => <div key={`${k}:${what}`} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><HelpShortcutCell spec={k} isMac={isMac} /></div>)}
            <h4>{t('help.general.sectionTitle')}</h4>{generalRows.map(([k, what]) => <div key={`${k}:${what}`} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><HelpShortcutCell spec={k} isMac={isMac} /></div>)}
            <h4>{t('help.mouse.sectionTitle')}</h4>{mouseRows.map(([k, what]) => <div key={`${k}:${what}`} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><span className="muted">{k}</span></div>)}</section>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
