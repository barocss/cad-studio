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
import { localizedCommandTooltipLabel } from './commandI18n';
import { Icon, ShortcutKeys } from './atoms';

/** `extra`: the studio's own commands, after the model's (G17's 3D sketch). (G12f: shadcn's Command — cmdk's keyboard
 *  selection — in its Dialog; the list ranked by paletteList, not cmdk's filter. Typing changes only the palette's state.) */
export function Palette({ ctx, onRun, onClose, extra, execution, activeDomainPacks, onActivateDomainPack, autoFinishSketch, keymap = DEFAULT_KEYMAP_PREFERENCES }: {
  ctx: Ctx; execution: PaletteExecutionContext; onRun(c: StudioCommand): void; onClose(): void; extra?: readonly StudioCommand[];
  activeDomainPacks?: ReadonlySet<DomainPackId>;
  onActivateDomainPack?(id: DomainPackId): void;
  autoFinishSketch?: { hasGeometry: boolean; hasText?: boolean };
  keymap?: KeymapPreferences;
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
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="card palette top-[18vh] translate-y-0" overlayClassName="palette-backdrop bg-black/25"
      aria-label={t('palette.title')} aria-describedby={undefined} onEscapeKeyDown={event => event.stopPropagation()}>
      <DialogTitle className="sr">{t('palette.title')}</DialogTitle>
      {/* (Enter is the palette's here: the window's — finish a sketch, apply — must not see it once the command starts.) */}
      <Command shouldFilter={false} loop onKeyDown={e => { if (e.key === 'Enter') e.stopPropagation(); }}>
        <label className="palette-input"><Icon name="search" small /><span className="sr">{t('palette.searchLabel')}</span>
          <CommandInput ref={input} aria-describedby={reason ? reasonId : undefined} autoFocus value={q} onValueChange={setQ} placeholder={t('palette.placeholder')} /><ShortcutKeys keys="Esc" /></label>
        <CommandList className="palette-list">
          {reason && <div id={reasonId} className="px-2 py-2 text-xs text-muted-foreground" role="status">{reason}</div>}
          {list.length === 0 && <div className="px-2 py-2 text-xs text-muted-foreground" role="status">{t('palette.empty')}</div>}
          {list.map(({ c, a }) => {
            const blocked = paletteCommandBlocked(c, execution);
            const executable = paletteCommandAvailable(a.ok, Boolean(autoFinishSketch));
            const packId = domainPackForCommand(c.id);
            const packMeta = packId ? DOMAIN_PACKS.find(p => p.id === packId) : undefined;
            const displayLabel = filletType(c.id) ? t('cmd.fillet') : localizedCommandTooltipLabel(c, t);
            return (
            <CommandItem key={c.id} value={c.id} className={'pl-item' + (a.ok && !blocked ? '' : ' off')} aria-describedby={blocked ? reasonId : undefined}
              onMouseDown={event => { if (blocked || !executable) event.preventDefault(); }}
              onSelect={() => runPaletteSelection(blocked, executable, () => {
                if (packId) onActivateDomainPack?.(packId);
                onRun(c);
              }, () => input.current?.focus())}>
              <Icon name={commandIconName(c.id, c.icon)} small /><span className="pl-label">{displayLabel}</span>{filletType(c.id) && <span className="muted">{FILLET_TYPES.find(ft => ft.value === filletType(c.id))!.label}</span>}
              {packMeta && (!activeDomainPacks || !activeDomainPacks.has(packMeta.id)) && (
                <span className="pack-pill">{packMeta.shortLabel}</span>
              )}
              {!blocked && !a.ok && <span className="pl-reason">{a.reason}</span>}
              <span className="grow" />{(() => { const sc = getModelCommandShortcutLabel(c.id, c.shortcut, keymap); return sc ? <ShortcutKeys keys={sc} /> : null; })()}
            </CommandItem>); })}
        </CommandList>
      </Command>
    </DialogContent>
  </Dialog>;
}
