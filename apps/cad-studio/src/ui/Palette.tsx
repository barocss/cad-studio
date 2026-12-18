import { resolveWorkspacePaletteTarget, WORKSPACE_PALETTE_COMMAND_EVENT } from '../app/workspacePaletteCommands';
import { filletPaletteRows, filletType, FILLET_TYPES } from '../app/filletFamily';
import { withStudioCommands } from '../app/directFaceRevolve';
import { DOMAIN_PACKS, domainPackForCommand, type DomainPackId } from '../app/workspaceIa';
import { commandIconName } from './commandIcons';
import { useId, useMemo, useRef, useState } from 'react';
import { paletteCommandAvailable, paletteCommandBlocked, paletteExecutionReason, runPaletteSelection, type PaletteExecutionContext } from './paletteExecution';
import { commands, type Command as StudioCommand, type Ctx } from '@barocss/cad-model/app/commands';
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { paletteList } from './paletteList';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  getModelCommandShortcutLabel,
  type KeymapPreferences,
} from '../app/commands/keymap';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateUxPolish } from '../i18n/uxPolishI18n';
import { localizedCommandTooltipLabel } from './commandI18n';
import { getDefaultCommandPaletteItems } from '../utils/paletteAndLiveRoomI18n';
import { Icon, ShortcutKeys } from './atoms';

/** `extra`: the studio's own commands, after the model's (G17's 3D sketch). (G12f: shadcn's Command — cmdk's keyboard
 *  selection — in its Dialog; the list ranked by paletteList, not cmdk's filter. Typing changes only the palette's state.) */
export type PaletteRowAvailability = 'ready' | 'unavailable' | 'blocked';

/** Computes workspace-context and availability metadata for a Palette command row (#861). */
export function resolvePaletteRowAvailability(
  available: boolean,
  blocked: boolean,
): PaletteRowAvailability {
  if (blocked) return 'blocked';
  return available ? 'ready' : 'unavailable';
}

export function Palette({ ctx, onRun, onClose, extra, execution, activeDomainPacks, onActivateDomainPack, autoFinishSketch, keymap = DEFAULT_KEYMAP_PREFERENCES, workspace }: {
  ctx: Ctx; execution: PaletteExecutionContext; onRun(c: StudioCommand): void; onClose(): void; extra?: readonly StudioCommand[];
  activeDomainPacks?: ReadonlySet<DomainPackId>;
  onActivateDomainPack?(id: DomainPackId): void;
  autoFinishSketch?: { hasGeometry: boolean; hasText?: boolean };
  keymap?: KeymapPreferences;
  workspace?: string;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null), reasonId = useId();
  const reason = paletteExecutionReason(execution);
  const all = useMemo(() => {
    const base = withStudioCommands(commands);
    return extra?.length ? [...base, ...extra] : base;
  }, [extra]);
  const list = useMemo(() => filletPaletteRows(paletteList(q, ctx, all, autoFinishSketch, locale), q, ctx), [q, ctx, all, autoFinishSketch, locale]);
  const defaultRecommendations = useMemo(() => getDefaultCommandPaletteItems(locale), [locale]);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="card palette top-[18vh] translate-y-0" overlayClassName="palette-backdrop bg-black/25"
      aria-label={t('palette.title')} aria-describedby={undefined} onEscapeKeyDown={event => event.stopPropagation()}>
      <DialogTitle className="sr">{t('palette.title')}</DialogTitle>
      {/* (Enter is the palette's here: the window's — finish a sketch, apply — must not see it once the command starts.) */}
      <Command shouldFilter={false} loop onKeyDown={e => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.code === 'Enter') e.stopPropagation(); }}>
        <label className="palette-input"><Icon name="search" small /><span className="sr">{t('palette.searchLabel')}</span>
          <CommandInput ref={input} aria-describedby={reason ? reasonId : undefined} autoFocus value={q} onValueChange={setQ} placeholder={t('palette.placeholder')} /><ShortcutKeys keys="Esc" /></label>
        <CommandList className="palette-list">
          {workspace && (
            <div className="px-2 pt-1.5 pb-0.5 text-[10.5px] text-muted-foreground" data-palette-workspace-context={workspace}>
              {translateUxPolish(locale, 'palette.workspaceContext', { workspace })}
            </div>
          )}
          {reason && <div id={reasonId} className="px-2 py-2 text-xs text-muted-foreground" role="status">{reason}</div>}
          {list.length === 0 && q.trim() === '' ? (
            <div className="space-y-1 px-2 py-1.5" data-palette-default-recommendations="true">
              {defaultRecommendations.map(item => (
                <div key={item.id} className="rounded px-2 py-1 text-xs">
                  <span className="font-medium text-foreground">{item.title}</span>
                  <span className="ml-1.5 text-[10px] text-muted-foreground">{item.category}</span>
                  <div className="text-[11px] text-muted-foreground">{item.description}</div>
                </div>
              ))}
            </div>
          ) : list.length === 0 ? (
            <div className="px-2 py-2 text-xs text-muted-foreground" role="status">{t('palette.empty')}</div>
          ) : null}
          {list.map(({ c, a }) => {
            const blocked = paletteCommandBlocked(c, execution);
            const executable = paletteCommandAvailable(a.ok, Boolean(autoFinishSketch));
            const packId = domainPackForCommand(c.id);
            const packMeta = packId ? DOMAIN_PACKS.find(p => p.id === packId) : undefined;
            const displayLabel = filletType(c.id) ? t('cmd.fillet') : localizedCommandTooltipLabel(c, t);
            const availability = resolvePaletteRowAvailability(executable, blocked);
            const shortcut = getModelCommandShortcutLabel(c.id, c.shortcut, keymap);
            return (
            <CommandItem key={c.id} value={c.id} className={'pl-item' + (a.ok && !blocked ? '' : ' off')}
              data-palette-availability={availability}
              aria-disabled={availability !== 'ready' || undefined}
              aria-describedby={blocked ? reasonId : undefined}
              onMouseDown={event => { if (blocked || !executable) event.preventDefault(); }}
              onSelect={() => runPaletteSelection(blocked, executable, () => {
                const wsTarget = resolveWorkspacePaletteTarget(c.id);
                if (wsTarget) {
                  onClose();
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent(WORKSPACE_PALETTE_COMMAND_EVENT, { detail: wsTarget }));
                  }
                  return;
                }
                if (packId) onActivateDomainPack?.(packId);
                onRun(c);
              }, () => input.current?.focus())}>
              <Icon name={commandIconName(c.id, c.icon)} small /><span className="pl-label">{displayLabel}</span>{filletType(c.id) && <span className="muted">{FILLET_TYPES.find(ft => ft.value === filletType(c.id))!.label}</span>}
              {packMeta && (!activeDomainPacks || !activeDomainPacks.has(packMeta.id)) && (
                <span className="pack-pill">{packMeta.shortLabel}</span>
              )}
              {availability !== 'ready' && (
                <span className="rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground" data-palette-unavailable-badge="true">
                  {translateUxPolish(locale, availability === 'blocked' ? 'palette.blocked' : 'palette.unavailable')}
                </span>
              )}
              {!blocked && !a.ok && <span className="pl-reason">{a.reason}</span>}
              <span className="grow" />{shortcut ? <ShortcutKeys keys={shortcut} /> : null}
            </CommandItem>); })}
        </CommandList>
      </Command>
    </DialogContent>
  </Dialog>;
}
