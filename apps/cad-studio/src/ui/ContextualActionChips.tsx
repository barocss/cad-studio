import type { MouseEvent } from 'react';
import { selectedBodies, type Command, type Ctx } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { getShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { contextualActionChips } from '../app/modelRail';
import { Icon, Kbd } from './atoms';
import { commandIconName } from './commandIcons';

export interface ContextualActionChipsProps {
  ctx: Ctx;
  current: boolean;
  onStart(command: Command, event?: MouseEvent<HTMLButtonElement>): void;
  onStartSketch?(event: MouseEvent<HTMLButtonElement>): void;
  onAskAi?(): void;
  isolation?: { canIsolate: boolean; active: boolean; toggle(): void };
  onHideBodies?(): void;
}

/**
 * Floating Contextual Action Chips centered above the Feature History Bar.
 * Surfaces immediate 1-click commands for the current face, edge, or body selection.
 */
export function ContextualActionChips({
  ctx,
  current,
  onStart,
  onStartSketch,
  onAskAi,
  isolation,
  onHideBodies,
}: ContextualActionChipsProps) {
  const activeKeymap = useActiveKeymap();
  const askAiShortcut = getShortcutLabel('chat.attachSelection', activeKeymap);
  const chips = contextualActionChips(ctx, current);
  const hasSelection = Boolean(
    ctx.selection.faces.length ||
    ctx.selection.edges.length ||
    ctx.selection.bodies.length ||
    (ctx.selection.vertices?.length ?? 0),
  );
  const singleBodySelected =
    current &&
    !ctx.direct?.length &&
    !ctx.selection.faces.length &&
    !ctx.selection.edges.length &&
    selectedBodies(ctx.selection).length === 1;
  const showIsolate = Boolean(singleBodySelected && isolation && (isolation.canIsolate || isolation.active));
  const showHide = Boolean(singleBodySelected && onHideBodies);
  const showAskAi = Boolean(current && hasSelection && onAskAi);

  if (!chips.length && !showIsolate && !showHide && !showAskAi) return null;

  return (
    <div className="context-chips" role="toolbar" aria-label="Selection actions" data-contextual-chips>
      {chips.map(({ command, label }) => (
        <button
          key={command.id}
          type="button"
          className="context-chip"
          data-chip-id={command.id}
          title={command.hint ?? command.label}
          onClick={event => {
            if (command.id === 'sketch' && onStartSketch) onStartSketch(event);
            else onStart(command, event);
          }}
        >
          <Icon name={commandIconName(command.id, command.icon)} small />
          <span>{label}</span>
          {command.shortcut && <Kbd>{command.shortcut}</Kbd>}
        </button>
      ))}
      {showIsolate && isolation && (
        <button
          type="button"
          className={'context-chip' + (isolation.active ? ' active' : '')}
          data-chip-id="isolate"
          title={isolation.active ? 'Restore hidden bodies' : 'Isolate selected body'}
          onClick={isolation.toggle}
        >
          <Icon name="filter_center_focus" small />
          <span>{isolation.active ? 'Restore' : 'Isolate'}</span>
        </button>
      )}
      {showHide && onHideBodies && (
        <button
          type="button"
          className="context-chip"
          data-chip-id="hide"
          title="Hide selected body"
          onClick={onHideBodies}
        >
          <Icon name="visibility_off" small />
          <span>Hide</span>
        </button>
      )}
      {showAskAi && onAskAi && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip"
          data-chip-id="ask-ai"
          title={`Attach selection to AI Copilot (${askAiShortcut || '⇧⌘L'})`}
          onClick={onAskAi}
        >
          <Icon name="chat" small />
          <span>Ask AI</span>
          {askAiShortcut && <Kbd>{askAiShortcut}</Kbd>}
        </Button>
      )}
    </div>
  );
}
