import { memo } from 'react';
import type { Command, Ctx } from '@barocss/cad-model/app';
import { ShapesStrip } from './ShapesStrip';
import { ToolIconButton } from '@/components/ui/tool-button';
import { resolveCommandPrereq, type StructuredPrereq } from '../app/commandPrereq';
import { getModelCommandShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { studioCommandAvailability } from '../app/starterCatalogs';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { Icon, Kbd } from './atoms';
import { commandIconName } from './commandIcons';
import { localizedCommandTooltipDesc, localizedCommandTooltipLabel, localizedRibbonLabel } from './commandI18n';

/**
 * A command's button on the rail or the shapes strip (R1c: memoised — the App's render went through every button and its
 * icon, 20 ms on a pick, G8). `reason` is why it is off ('' when it is not); a placing command's button drags.
 */
const STRICT_DISABLED_RAIL_CMD_IDS: ReadonlySet<string> = new Set(['hollow', 'lattice', 'split-bed']);

export const ToolButton = memo(function ToolButton({ c, ok, reason, prereq: structuredPrereq, on, showLabel, stacked, unlocked, displayLabel, showShortcut, focusHelp, strictDisabled, helpText, onStart, onPointerDown, onDragStart, onDragEnd }: {
  c: Command; ok: boolean; reason: string; prereq?: StructuredPrereq; on: boolean;
  showLabel?: boolean;
  stacked?: boolean;
  unlocked?: boolean;
  displayLabel?: string;
  showShortcut?: boolean;
  focusHelp?: boolean;
  strictDisabled?: boolean;
  helpText?: string;
  onStart(c: Command, event: React.MouseEvent<HTMLButtonElement>): void;
  onPointerDown?(event: React.PointerEvent<HTMLButtonElement>): void;
  onDragStart(c: Command, e: React.DragEvent): void;
  onDragEnd(c: Command, e: React.DragEvent): void;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const activeKeymap = useActiveKeymap();
  const shortcutLabel = getModelCommandShortcutLabel(c.id, c.shortcut, activeKeymap);
  const showText = showLabel || stacked;
  const prereq = !ok && (structuredPrereq || reason) ? resolveCommandPrereq(structuredPrereq ?? reason, locale) : null;
  const tipLabel = localizedCommandTooltipLabel(c, t);
  const desc = localizedCommandTooltipDesc(c, t, helpText);
  const cta = prereq
    ? prereq.action === 'library'
      ? t('prereq.cta.library')
      : prereq.action === 'sketch'
        ? t('prereq.cta.sketch')
        : t('prereq.cta.pick')
    : '';
  const cls = stacked
    ? `model-command ribbon-tile${unlocked ? ' ribbon-tile-unlocked' : ''}`
    : showLabel
      ? 'model-command justify-start px-1.5'
      : undefined;
  const disabledReason = prereq ? prereq.reason : reason;
  const isStrictDisabled = Boolean(strictDisabled || (showLabel && !stacked && STRICT_DISABLED_RAIL_CMD_IDS.has(c.id)));
  const resolvedTitle = !ok && disabledReason
    ? disabledReason
    : (showLabel && !stacked ? tipLabel : undefined);
  return <ToolIconButton className={cls} state={on ? 'on' : ok ? 'idle' : 'off'} aria-label={tipLabel} data-cmd-id={c.id}
    data-tip={tipLabel} data-tip-key={shortcutLabel ?? ''} data-tip-off={disabledReason} data-tip-desc={desc}
    data-tip-prereq={prereq ? prereq.pill : undefined} data-tip-ready={ok ? '1' : undefined} data-tip-cta={cta || undefined}
    data-tip-focus={focusHelp || undefined}
    disabled={isStrictDisabled ? !ok : undefined}
    title={resolvedTitle}
    aria-disabled={isStrictDisabled ? !ok : undefined}
    onClick={event => {
      const blocked = isStrictDisabled && !ok;
      if (!blocked) onStart(c, event);
    }}
    onMouseDown={event => {
      if (!(c.place && ok)) event.preventDefault();
    }}
    onPointerDown={onPointerDown}
    {...(c.place && ok ? { draggable: true, onDragStart: (e: React.DragEvent) => onDragStart(c, e), onDragEnd: (e: React.DragEvent) => onDragEnd(c, e) } : {})}>
    <Icon name={commandIconName(c.id, c.icon)} />
    {showText && <span className="tool-btn-label">{displayLabel ?? (stacked ? localizedRibbonLabel(c, t) : tipLabel)}</span>}
    {stacked && prereq && <span className="ribbon-prereq-badge" aria-hidden="true">{prereq.badge}</span>}
    {showShortcut && shortcutLabel && <Kbd>{shortcutLabel}</Kbd>}
  </ToolIconButton>;
});

/** A command's availability as its button shows it ('' when it is on). */
export interface CommandState { ok: boolean; reason: string; prereq?: StructuredPrereq }
interface ListProps {
  list: readonly Command[];
  /** One for each of list; `sig` says when any changed. */
  states: readonly CommandState[];
  sig: string;
  activeId: string | null;
  showLabel?: boolean;
  showShortcut?: boolean;
  onStart(c: Command, event: React.MouseEvent<HTMLButtonElement>): void;
  onDragStart(c: Command, e: React.DragEvent): void;
  onDragEnd(c: Command, e: React.DragEvent): void;
}
/** Two button lists' props alike: the same commands, availability (by its signature), active command and handlers. */
const sameList = (a: ListProps, b: ListProps) =>
  a.list === b.list && a.sig === b.sig && a.activeId === b.activeId && a.showLabel === b.showLabel && a.showShortcut === b.showShortcut && a.onStart === b.onStart && a.onDragStart === b.onDragStart && a.onDragEnd === b.onDragEnd;
function buttonsOf(p: ListProps) {
  return p.list.map((c, i) => <ToolButton key={c.id} c={c} ok={p.states[i].ok} reason={p.states[i].reason} prereq={p.states[i].prereq} on={p.activeId === c.id} showLabel={p.showLabel} showShortcut={p.showShortcut} onStart={p.onStart} onDragStart={p.onDragStart} onDragEnd={p.onDragEnd} />);
}
/**
 * A group of command buttons (R1c (2)): made again only when a command's availability or the active command changes — the
 * App renders in every frame of a joint played, an explode or a section drag, and made every button again each time.
 */
export const CommandButtons = memo(function CommandButtons(p: ListProps) { return <>{buttonsOf(p)}</>; }, sameList);
/** The shapes strip's buttons, made as CommandButtons is. */
export const CommandStrip = memo(function CommandStrip(p: ListProps) { return <ShapesStrip buttons={buttonsOf(p)} />; }, sameList);

/** The availability of each of a list of commands in a context, and its signature. */
export function commandStates(list: readonly Command[], ctx: Ctx): { states: CommandState[]; sig: string } {
  const states = list.map(c => {
    const a = studioCommandAvailability(c, ctx);
    return { ok: a.ok, reason: a.ok ? '' : a.reason, prereq: a.ok ? undefined : a.prereq };
  });
  return { states, sig: states.map(s => (s.ok ? '1' : '0') + (s.prereq?.code ?? '') + s.reason).join('\u0001') };
}
