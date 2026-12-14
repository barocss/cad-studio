import { commandIconName } from './commandIcons';
// The keyboard and mouse at a glance (? opens it): every command's key by group, the general keys, and
// how the mouse moves the view and picks.
import { useEffect } from 'react';
import { commands } from '@barocss/cad-model/app/commands';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ShortcutKeys } from '@/components/ui/kbd';
import { ToolIconButton } from '@/components/ui/tool-button';
import { DEFAULT_REPEAT_SHORTCUT, formatShortcutKbd } from '../app/repeatCommand';
import { CANONICAL_SKETCH_SHORTCUTS } from '../sketch/sketchErgonomics';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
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

const GROUPS: [string, string][] = [['create', 'Create'], ['modify', 'Modify'], ['pattern', 'Pattern'], ['combine', 'Combine'], ['inspect', 'Inspect']];
export const WORKSPACE_SHORTCUTS: [string, string][] = [
  ['Design · Assemble · Draw', '3D modeling, mates & 2D drawings'],
  ['Manufacture · Simulate · Render', 'DFM/CAM, FEA & photoreal render'],
  ['⌥V', 'Generative Variants (design trade-offs)'],
  ['⌘L', 'Toggle AI Copilot (Instant CAD)'],
  ['⇧⌘K / Space', 'Command Palette'],
  ['⌘K', 'Ask AI inline (pins selection)'],
  ['Quick-Fit', 'Fit-to-dimensions configurator'],
];
const GENERAL: [string, string][] = [
  ['Space / ⇧⌘K', 'Find a command (Command Palette)'],
  ['⌥V', 'Open Generative Variants explorer'],
  ['⌘K', 'Ask AI inline (pins selected geometry)'],
  ['⌘L', 'Toggle AI Copilot pane (Instant CAD)'],
  ['Space / ⌘↵', 'Before/After · Accept previewed proposal'],
  ['Alt+M', 'Focus current measurement / pin (opens the dock)'],
  ['Alt+H', 'Restore hidden or ghost body under cursor'],
  ['⇧H', 'Hold to peek hidden or ghost body under cursor'],
  ['Enter', 'Apply'], ['⇧Enter', 'Apply, then the same command again'],
  ['Esc', 'Cancel, or clear the selection'], ['Del', 'Delete what is picked'],
  ['⌘Z / ⇧⌘Z', 'Undo / redo (shows undone/redone action)'], ['⌘D', 'Duplicate a body'], ['Ctrl+B / ⌘B', 'Set Print Face (orient planar face flat on Z=0 bed)'], ['⌘C / ⌘V', 'Copy a body / paste a copy beside it'],
  ['← → ↑ ↓', 'Nudge the picked body 1 mm in X / Y (Shift: 10 mm)'], ['PgUp / PgDn', 'Nudge it in Z'], ['⌘S', 'Save (.bcad)'], ['F', 'Fit the view (to what is picked)'], ['?', 'This list'],
];
export const MOUSE: [string, string][] = [['Click', 'Pick a face or an edge'], ['Shift-click', 'Add to the pick'], ['Drag', 'Window select (left to right: inside; right to left: touching)'],
  ['Right-drag / Alt-drag', 'Orbit (configurable preset)'], ['Right-drag (gesture)', 'Open customizable Mouse Gesture Ring'], ['Middle-drag / Shift-right-drag', 'Pan'], ['Space-hold + Left-drag', 'Pan viewport'], ['Wheel', 'Zoom'], ['Right-click', 'What can be done here'], ['Double-click a face', 'Pick the whole body'], ['Double-click an edge', 'Pick its tangent chain'], ['Double-click a name', 'Rename a body']];

export function buildShortcutHelpEntries(
  repeatShortcut = DEFAULT_REPEAT_SHORTCUT,
  gestureTriggerLabel?: string,
  keymap: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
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
  const mappedGeneral = GENERAL.map(([k, what]): [string, string] => {
    if (what.startsWith('Find a command')) return [paletteKey, what];
    if (what.startsWith('Fit the view')) return [fitKey, what];
    if (what === 'Delete what is picked') return [deleteKey, 'Delete what is picked (3D & Sketch)'];
    if (what === 'Duplicate a body') return [duplicateKey, what];
    if (what.startsWith('Set Print Face')) return [printFaceKey, what];
    if (what === 'This list') return [helpKey, what];
    return [k, what];
  });
  const general: [string, string][] = [
    mappedGeneral[0],
    [repeatKey, 'Repeat the last modeling or sketch command'],
    ...mappedGeneral.slice(1),
  ];
  const workspaces: [string, string][] = WORKSPACE_SHORTCUTS.map(([k, what]) =>
    what === 'Command Palette' ? [paletteKey, what] : [k, what],
  );
  const mouse: [string, string][] = gestureTriggerLabel
    ? MOUSE.map(([k, what]) => (k === 'Right-drag (gesture)' ? [gestureTriggerLabel, what] : [k, what]))
    : [...MOUSE];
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
  const t = useStudioT();
  const { workspaces: workspaceRows, general: generalRows, mouse: mouseRows, sketch: sketchRows } = buildShortcutHelpEntries(repeatShortcut, gestureTriggerLabel, keymap);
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
      <DialogContent className="card help" overlayClassName="help-scrim bg-black/35" aria-label={drawingTools ? 'Drawing keyboard shortcuts' : 'Keyboard and mouse'} aria-describedby={undefined}
        onCloseAutoFocus={event => {
          if (!returnFocus?.isConnected) return;
          event.preventDefault();
          returnFocus.focus();
        }}>
        <div className="card-title">
          <div className="flex items-center gap-2">
            <DialogTitle>{drawingTools ? 'Drawing keyboard shortcuts' : 'Keyboard and mouse'}</DialogTitle>
            {!drawingTools && (
              <span className="rounded border border-[var(--line)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground" data-help-keymap-preset={activePreset.id}>
                {activePreset.label}{customCount > 0 ? ` · ${customCount} custom` : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {!drawingTools && onOpenGuidedTutorial && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Open 3-Minute Guided Tutorial"
                data-open-guided-tutorial="help-dialog"
                onClick={() => {
                  onClose();
                  onOpenGuidedTutorial();
                }}
              >
                3-Min Tutorial…
              </Button>
            )}
            {!drawingTools && onOpenAgentMcpSetup && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Connect External AI Agent (MCP)"
                data-open-agent-mcp-setup="help-dialog"
                onClick={onOpenAgentMcpSetup}
              >
                External AI Agent (MCP)…
              </Button>
            )}
            {!drawingTools && onCustomizeKeymap && (
              <Button type="button" variant="outline" size="xs" aria-label="Customize keymap" onClick={onCustomizeKeymap}>
                Customize Keymap…
              </Button>
            )}
            <ToolIconButton size="tiny" aria-label="Close" onClick={onClose}><Icon name="close" small /></ToolIconButton>
          </div>
        </div>
        {drawingTools ? <div className="help-cols"><section>
          {drawingTools.map(tool => <div key={tool.key} className="help-row" style={{ height: 'auto', minHeight: 24, alignItems: 'start', marginBlock: 6 }}><span>{tool.label}<small className="muted block">{tool.hint}</small></span><Kbd>{tool.key}</Kbd></div>)}
        </section><section><h4>Drawing</h4><div className="help-row"><span>Cancel a placement or return to Select</span><Kbd>Esc</Kbd></div>
          <div className="help-row"><span>Remove the selected annotation</span><Kbd>{getShortcutLabel('drawing.deleteSelection', keymap) ?? 'Del'}</Kbd></div></section></div>
        : <div className="help-cols">
          <section>{GROUPS.map(([g, name]) => {
            const list = commands
              .map(c => ({ cmd: c, label: getModelCommandShortcutLabel(c.id, c.shortcut, keymap) }))
              .filter(item => item.cmd.group === g && Boolean(item.label));
            return list.length ? <div key={g}><h4>{name}</h4>{list.map(({ cmd: c, label }) => <div key={c.id} className="help-row"><Icon name={commandIconName(c.id, c.icon)} small /><span>{c.label}</span><Kbd>{label}</Kbd></div>)}</div> : null;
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
            <h4>Workspaces &amp; AI</h4>
            {workspaceRows.map(([k, what]) => <div key={k} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><Kbd>{k}</Kbd></div>)}
            <h4>General</h4>{generalRows.map(([k, what]) => <div key={k} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><Kbd>{k}</Kbd></div>)}
            <h4>Mouse</h4>{mouseRows.map(([k, what]) => <div key={k} className="help-row" style={{ height: 'auto', minHeight: 24, paddingBlock: 2 }}><span>{what}</span><span className="muted">{k}</span></div>)}</section>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
