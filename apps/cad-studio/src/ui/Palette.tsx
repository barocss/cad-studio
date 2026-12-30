import { classifyCommandPrereq } from '../app/commandPrereq';
import { queuePendingDrawPaletteTarget, resolveWorkspacePaletteTarget, WORKSPACE_PALETTE_COMMAND_EVENT } from '../app/workspacePaletteCommands';
import { filletPaletteRows, filletType, type FilletType } from '../app/filletFamily';
import { withStudioCommands } from '../app/directFaceRevolve';
import { DOMAIN_PACKS, domainPackForCommand, type DomainPackId } from '../app/workspaceIa';
import { commandIconName } from './commandIcons';
import { useId, useMemo, useRef, useState } from 'react';
import { paletteCommandAvailable, paletteCommandBlocked, paletteExecutionReason, runPaletteSelection, type PaletteExecutionContext } from './paletteExecution';
import { commands, type Command as StudioCommand, type Ctx } from '@barocss/cad-model/app';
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
import { localizedCommandTooltipDesc, localizedCommandTooltipLabel } from './commandI18n';
import { Icon, ShortcutKeys } from './atoms';

/** `extra`: the studio's own commands, after the model's (G17's 3D sketch). (G12f: shadcn's Command — cmdk's keyboard
 *  selection — in its Dialog; the list ranked by paletteList, not cmdk's filter. Typing changes only the palette's state.) */
const FILLET_TYPE_LABEL_KEYS = {
  edge: 'tierA.fillet.typeEdge',
  face: 'tierA.fillet.typeFace',
  'full-round': 'tierA.fillet.typeFullRound',
} as const satisfies Record<FilletType, 'tierA.fillet.typeEdge' | 'tierA.fillet.typeFace' | 'tierA.fillet.typeFullRound'>;

export type PaletteRowAvailability = 'ready' | 'unavailable' | 'blocked';

/**
 * Decides whether a keydown event inside Command Palette should execute the highlighted command (#1980).
 * Supports both standard Enter/NumpadEnter and Korean IME composition-commit Enter (where trailing
 * Hangul syllables like `'3D 스케치'` fire `key: 'Process', code: 'Enter', isComposing: true`).
 */
export function shouldSubmitPaletteEnter(
  event: {
    readonly key?: string;
    readonly code?: string;
    readonly isComposing?: boolean;
    readonly keyCode?: number;
    readonly shiftKey?: boolean;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
    readonly altKey?: boolean;
  },
  hasQueryAndMatch: boolean,
): boolean {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
  const isEnterKey = event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter';
  if (!isEnterKey) return false;
  const composing = Boolean(event.isComposing) || event.keyCode === 229;
  if (!composing) return true;
  return hasQueryAndMatch && (event.code === 'Enter' || event.code === 'NumpadEnter');
}

/** Computes workspace-context and availability metadata for a Palette command row (#861). */
export function resolvePaletteRowAvailability(
  available: boolean,
  blocked: boolean,
): PaletteRowAvailability {
  if (blocked) return 'blocked';
  return available ? 'ready' : 'unavailable';
}

export function resolvePaletteCategoryTag(
  c: StudioCommand,
  t: ReturnType<typeof useStudioT>,
): string {
  if (
    c.id.startsWith('export-')
    || c.id.startsWith('file-')
    || c.id.includes('-export-')
    || c.id.includes('import')
  ) return t('palette.cat.file');
  if (c.id === 'workspace-open-draw' || c.id === 'workspace-open-drawing' || c.id.startsWith('drawing-')) return t('workspace.draw');
  if (c.id.includes('sketch')) return t('palette.cat.sketch');
  if (c.id.startsWith('render-') || c.id === 'workspace-open-render') return t('workspace.render');
  if (c.id === 'workspace-open-simulate' || c.id.startsWith('simulate-')) return t('workspace.simulate');
  if (c.id === 'workspace-open-manufacture' || c.id.startsWith('manufacture-')) return t('workspace.manufacture');
  if (c.id === 'workspace-open-assemble' || c.id.includes('assembly') || /(?:^|-)mate(?:$|-)/.test(c.id) || c.id === 'bom') {
    return t('palette.cat.assembly');
  }
  if (c.id === 'workspace-open-design') return t('palette.cat.design');
  if (c.group === 'inspect' || c.id === 'measure' || c.id === 'interference') return t('palette.cat.inspect');
  return t('palette.cat.design');
}

export function Palette({ ctx, onRun, onClose, extra, execution, activeDomainPacks, onActivateDomainPack, autoFinishSketch, keymap = DEFAULT_KEYMAP_PREFERENCES, workspace, inspecting }: {
  ctx: Ctx; execution: PaletteExecutionContext; onRun(c: StudioCommand): void; onClose(): void; extra?: readonly StudioCommand[];
  activeDomainPacks?: ReadonlySet<DomainPackId>;
  onActivateDomainPack?(id: DomainPackId): void;
  autoFinishSketch?: { hasGeometry: boolean; hasText?: boolean };
  keymap?: KeymapPreferences;
  workspace?: string;
  inspecting?: boolean;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const input = useRef<HTMLInputElement>(null), reasonId = useId();
  const submittedRef = useRef(false);
  const reason = paletteExecutionReason(execution);
  const all = useMemo(() => {
    const base = withStudioCommands(commands);
    return extra?.length ? [...base, ...extra] : base;
  }, [extra]);
  const list = useMemo(() => filletPaletteRows(paletteList(q, ctx, all, autoFinishSketch, locale, workspace), q, ctx), [q, ctx, all, autoFinishSketch, locale, workspace]);
  const activeValue = useMemo(() => {
    if (selectedId && list.some(row => row.c.id === selectedId)) return selectedId;
    const firstReady = list.find(row => {
      const blocked = paletteCommandBlocked(row.c, execution);
      const executable = paletteCommandAvailable(row.a.ok, Boolean(autoFinishSketch));
      return !blocked && executable;
    });
    return firstReady?.c.id ?? list[0]?.c.id ?? '';
  }, [autoFinishSketch, execution, list, selectedId]);
  const triggerPaletteRow = (c: StudioCommand) => {
    if (submittedRef.current) return;
    const blocked = paletteCommandBlocked(c, execution);
    const packId = domainPackForCommand(c.id);
    runPaletteSelection(blocked, true, () => {
      submittedRef.current = true;
      const wsTarget = resolveWorkspacePaletteTarget(c.id);
      if (wsTarget) {
        onClose();
        queuePendingDrawPaletteTarget(wsTarget);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(WORKSPACE_PALETTE_COMMAND_EVENT, { detail: wsTarget }));
        }
        return;
      }
      if (packId) onActivateDomainPack?.(packId);
      onRun(c);
    }, () => input.current?.focus());
  };
  const handlePaletteKeyDown = (e: React.KeyboardEvent) => {
    const targetRow = list.find(row => row.c.id === activeValue) ?? list[0];
    if (shouldSubmitPaletteEnter({
      key: e.key,
      code: e.code,
      isComposing: e.nativeEvent.isComposing,
      keyCode: e.keyCode,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
    }, q.trim().length > 0 && Boolean(targetRow))) {
      e.stopPropagation();
      if (targetRow) {
        e.preventDefault();
        triggerPaletteRow(targetRow.c);
      }
      return;
    }
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      if (list.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const curIdx = Math.max(0, list.findIndex(row => row.c.id === activeValue));
      const nextIdx = e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? list.length - 1
          : e.key === 'ArrowDown'
            ? (curIdx + 1) % list.length
            : (curIdx - 1 + list.length) % list.length;
      const nextId = list[nextIdx]?.c.id;
      if (nextId) {
        setSelectedId(nextId);
        if (typeof document !== 'undefined') {
          const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(nextId) : nextId;
          const el = document.querySelector(`[cmdk-item][data-value="${escaped}"]`);
          el?.scrollIntoView?.({ block: 'nearest' });
        }
      }
    }
  };
  const localizedWorkspaceLabel = workspace
    ? (() => {
        const wsLabel = t(('workspace.' + workspace.toLowerCase()) as Parameters<typeof t>[0]);
        return inspecting && (workspace === 'Design' || workspace === 'Assemble')
          ? `${wsLabel} · ${t('rail.inspect')}`
          : wsLabel;
      })()
    : null;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="card palette z-[var(--z-toast)] top-[16vh] w-[min(560px,calc(100vw-24px))] max-w-[560px] translate-y-0" overlayClassName="palette-backdrop z-[var(--z-modal)] bg-black/25"
      aria-label={t('palette.title')} aria-describedby={undefined} onEscapeKeyDown={event => event.stopPropagation()}>
      <DialogTitle className="sr">{t('palette.title')}</DialogTitle>
      {/* (Enter is the palette's here: the window's — finish a sketch, apply — must not see it once the command starts.) */}
      <Command
        shouldFilter={false}
        loop
        value={activeValue}
        onValueChange={setSelectedId}
        onKeyDown={handlePaletteKeyDown}
      >
        <label className="palette-input"><Icon name="search" small /><span className="sr">{t('palette.searchLabel')}</span>
          <CommandInput ref={input} aria-label={t('palette.searchLabel')} aria-describedby={reason ? reasonId : undefined} autoFocus value={q} onValueChange={nextQ => { setQ(nextQ); setSelectedId(''); }} onKeyDown={handlePaletteKeyDown} placeholder={t('palette.placeholder')} /><ShortcutKeys keys="Esc" /></label>
        <CommandList className="palette-list">
          {workspace && localizedWorkspaceLabel && (
            <div className="px-2 pt-1.5 pb-0.5 text-[10.5px] text-muted-foreground" data-palette-workspace-context={workspace}>
              {translateUxPolish(locale, 'palette.workspaceContext', { workspace: localizedWorkspaceLabel })}
            </div>
          )}
          {!q.trim() && list.length > 0 && (
            <div className="px-2 pt-1 pb-0.5 text-[11px] font-semibold text-muted-foreground" data-palette-recommended-header="true">
              {t('palette.recommendedTitle')}
            </div>
          )}
          {reason && <div id={reasonId} className="px-2 py-2 text-xs text-muted-foreground" role="status">{reason}</div>}
          {list.length === 0 && <div className="px-2 py-2 text-xs text-muted-foreground" role="status">{t('palette.empty')}</div>}
          {list.map(({ c, a }) => {
            const blocked = paletteCommandBlocked(c, execution);
            const executable = paletteCommandAvailable(a.ok, Boolean(autoFinishSketch));
            const packId = domainPackForCommand(c.id);
            const packMeta = packId ? DOMAIN_PACKS.find(p => p.id === packId) : undefined;
            const displayLabel = filletType(c.id) ? t('cmd.fillet') : localizedCommandTooltipLabel(c, t);
            const localizedDesc = localizedCommandTooltipDesc(c, t);
            const availability = resolvePaletteRowAvailability(executable, blocked);
            const shortcut = getModelCommandShortcutLabel(c.id, c.shortcut, keymap);
            const wsJumpTarget = resolveWorkspacePaletteTarget(c.id);
            const jumpWorkspaceLabel =
              wsJumpTarget && workspace && wsJumpTarget.workspace !== workspace
                ? t(('workspace.' + wsJumpTarget.workspace.toLowerCase()) as Parameters<typeof t>[0])
                : null;
            return (
            <CommandItem key={c.id} value={c.id} className={'pl-item' + (a.ok && !blocked ? '' : ' off')}
              title={localizedDesc}
              data-palette-availability={availability}
              data-palette-jump-workspace={jumpWorkspaceLabel ? wsJumpTarget?.workspace : undefined}
              aria-disabled={availability !== 'ready' || undefined}
              aria-describedby={blocked ? reasonId : undefined}
              onMouseDown={event => { if (blocked || !executable) event.preventDefault(); }}
              onSelect={() => triggerPaletteRow(c)}>
              <span className="palette-cat-tag whitespace-nowrap shrink-0">{resolvePaletteCategoryTag(c, t)}</span><Icon name={commandIconName(c.id, c.icon)} small /><span className="pl-label whitespace-nowrap shrink-0">{displayLabel}</span>{c.id.startsWith('subd-') && <span className="pack-pill whitespace-nowrap shrink-0" data-palette-subd-badge="true">{t('subd.badge')}</span>}{filletType(c.id) && <span className="muted whitespace-nowrap shrink-0">{t(FILLET_TYPE_LABEL_KEYS[filletType(c.id)!])}</span>}
              {localizedDesc && a.ok && !blocked && (
                <span className="hidden truncate text-[11px] text-muted-foreground sm:inline" data-palette-desc="true">{localizedDesc}</span>
              )}
              {jumpWorkspaceLabel && (
                <span className="shrink-0 whitespace-nowrap rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--studio-accent-text)]" data-palette-workspace-jump-badge="true">
                  {t('palette.jumpWorkspaceBadge', { workspace: jumpWorkspaceLabel })}
                </span>
              )}
              {packMeta && packMeta.id !== 'developer' && (!activeDomainPacks || !activeDomainPacks.has(packMeta.id)) && (
                <span className="pack-pill">{t(`pack.short.${packMeta.id}` as Parameters<typeof t>[0])}</span>
              )}
              {availability !== 'ready' && (
                <span className="rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground" data-palette-unavailable-badge="true">
                  {translateUxPolish(locale, availability === 'blocked' ? 'palette.blocked' : 'palette.unavailable')}
                </span>
              )}
              {!blocked && !a.ok && <span className="pl-reason">{classifyCommandPrereq(('prereq' in a && a.prereq) ? a.prereq : a.reason, locale)?.pill ?? a.reason}</span>}
              <span className="grow" />{shortcut ? <ShortcutKeys keys={shortcut} /> : null}
            </CommandItem>); })}
        </CommandList>
        <div className="palette-footer-hint" data-palette-footer="true">{t('palette.navHint')}</div>
      </Command>
    </DialogContent>
  </Dialog>;
}
