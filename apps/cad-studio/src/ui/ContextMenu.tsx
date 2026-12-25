import { commandIconName } from './commandIcons';
import { CMD_LABEL_I18N_KEY } from './commandI18n';
import { useMemo } from 'react';
import { commands, selectedBodies, type Command, type Ctx } from '@barocss/cad-model/app';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { contextualCommandPriority } from '../app/modelRail';
import { withStudioCommands } from '../app/directFaceRevolve';
import { STUDIO_I18N_DICTIONARY, type StudioI18nKey } from '../i18n/studioI18n';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { Icon, Kbd } from './atoms';

export interface MenuAction {
  readonly label: string;
  readonly icon: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  /** Controls whether the action appears at top level (`'primary'`) or inside the compact More submenu (`'secondary'`). */
  readonly tier?: 'primary' | 'secondary';
  run(): void;
}

export type ContextMenuEntity =
  | 'planar-face'
  | 'curved-face'
  | 'edge'
  | 'vertex'
  | 'one-body'
  | 'multi-body'
  | 'sketch'
  | 'empty';

/** Maximum clickable top-level items (commands + primary actions) shown before the compact More submenu (#300). */
export const MAX_CONTEXT_MENU_TOP_ITEMS = 8;

const EMPTY_ALLOWED_COMMAND_IDS = new Set<string>([
  'sketch',
  'offset-plane',
  'midplane',
  'plane-at-angle',
  'three-point-plane',
  'plane-along-path',
  'construct-point',
  'construct-axis',
  'text',
]);

const PLANAR_FACE_EXCLUDED_IDS = new Set<string>([
  'tangent-plane',
  'fillet',
  'chamfer',
  'full-round',
]);

const CURVED_FACE_EXCLUDED_IDS = new Set<string>([
  'sketch',
  'offset-plane',
]);

const CORE_COMMAND_IDS: Readonly<Record<ContextMenuEntity, readonly string[]>> = Object.freeze({
  'planar-face': ['sketch', 'extrude', 'hole', 'offset-face', 'shell', 'offset-plane'],
  'curved-face': ['offset-face', 'tangent-plane', 'shell', 'draft', 'delete-face', 'split'],
  edge: ['fillet', 'chamfer', 'direct-move-edge', 'select-edge-loop', 'thin-extrude', 'ruled-surface', 'plane-along-path', 'sweep-curve'],
  vertex: ['construct-point', 'three-point-plane', 'plane-along-path'],
  'one-body': ['move', 'rotate', 'mirror', 'shell', 'linear-pattern'],
  'multi-body': ['union', 'difference', 'intersect', 'align', 'interference'],
  sketch: ['extrude', 'revolve', 'sweep-curve', 'loft'],
  empty: ['sketch', 'offset-plane', 'midplane'],
});

/** Classify the picked 3D entity and surface geometry for strict context-menu filtering (#300). */
export function detectContextEntity(ctx: Ctx): ContextMenuEntity {
  const { faces, edges, bodies, sketches, vertices } = ctx.selection;
  if ((sketches?.length ?? 0) > 0) return 'sketch';
  if (faces.length >= 1 && edges.length === 0 && bodies.length === 0) {
    const faceRef = faces[0];
    const pickedFace = ctx.bodies[faceRef.body]?.mesh.faces[faceRef.face];
    if (pickedFace && pickedFace.kind !== 'plane') return 'curved-face';
    return 'planar-face';
  }
  if (edges.length >= 1 && faces.length === 0 && bodies.length === 0) return 'edge';
  if ((vertices?.length ?? 0) >= 1 && faces.length === 0 && edges.length === 0 && bodies.length === 0) return 'vertex';
  const pickedBodies = selectedBodies(ctx.selection);
  if (pickedBodies.length >= 2) return 'multi-body';
  if (pickedBodies.length === 1) return 'one-body';
  return 'empty';
}

/** Translate a command label using `ctxMenu.cmd.<id>` with fallback to `CMD_LABEL_I18N_KEY` (`cmd.*`). */
export function localizeContextCommandLabel(t: StudioTranslateFn, cmd: Pick<Command, 'id' | 'label'>): string {
  const key = `ctxMenu.cmd.${cmd.id}` as StudioI18nKey;
  if (Object.prototype.hasOwnProperty.call(STUDIO_I18N_DICTIONARY.en, key)) {
    return t(key);
  }
  const cmdKey = CMD_LABEL_I18N_KEY[cmd.id];
  if (cmdKey && Object.prototype.hasOwnProperty.call(STUDIO_I18N_DICTIONARY.en, cmdKey)) {
    return t(cmdKey);
  }
  return cmd.label;
}

/** The stage's room for a menu, as Radix's collision boundary and padding: below the top bar, left of the dock's edge. */
function stageRoom() {
  if (typeof document === 'undefined') return { boundary: undefined, padding: 8 };
  const stage = document.querySelector<HTMLElement>('.stage'), bar = document.querySelector<HTMLElement>('.topbar');
  if (!stage) return { boundary: undefined, padding: 8 };
  const s = stage.getBoundingClientRect(), top = bar ? Math.max(0, bar.getBoundingClientRect().bottom - s.top) : 0;
  const dock = parseFloat(getComputedStyle(stage.closest<HTMLElement>('.studio') ?? stage).getPropertyValue('--dock-strip-w')) || 0;
  return { boundary: stage, padding: { top: top + 6, right: dock + 8, bottom: 8, left: 8 } };
}

/** Return commands that genuinely apply to the clicked selection & surface geometry, excluding standalone generators. */
export function contextMenuCommands(ctx: Ctx): Command[] {
  const entity = detectContextEntity(ctx);
  const priority = contextualCommandPriority(ctx);
  const coreOrder = CORE_COMMAND_IDS[entity];
  const combinedPriority = [...coreOrder, ...priority.filter(id => !coreOrder.includes(id))];
  const prioritySet = new Set(combinedPriority);
  const hasSelection = entity !== 'empty' || (ctx.direct?.length ?? 0) > 0;
  const emptyCtx: Ctx = {
    ...ctx,
    selection: { faces: [], edges: [], bodies: [], sketches: [], vertices: [] },
    direct: [],
  };
  return withStudioCommands(commands)
    .filter(c => {
      if (c.id === 'measure' || c.place || !c.available(ctx).ok) return false;
      if (entity === 'planar-face' && PLANAR_FACE_EXCLUDED_IDS.has(c.id)) return false;
      if (entity === 'curved-face' && CURVED_FACE_EXCLUDED_IDS.has(c.id)) return false;
      if (entity === 'empty' && !EMPTY_ALLOWED_COMMAND_IDS.has(c.id)) return false;
      if (hasSelection && c.group === 'create' && !prioritySet.has(c.id) && c.available(emptyCtx).ok) return false;
      return true;
    })
    .sort((a, b) => {
      const ia = combinedPriority.indexOf(a.id);
      const ib = combinedPriority.indexOf(b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
}

export interface PartitionedContextMenu {
  readonly entity: ContextMenuEntity;
  readonly primaryCommands: readonly Command[];
  readonly moreCommands: readonly Command[];
  readonly primaryActions: readonly MenuAction[];
  readonly moreActions: readonly MenuAction[];
}

/**
 * Partition contextual commands and actions into <=8 crisp top-level items plus a compact `More actions` submenu (#300).
 * When `withCommands` is false (e.g. FeatureHistoryMenu), all supplied actions remain directly at top level.
 */
export function partitionContextMenu(
  ctx: Ctx,
  actions: readonly MenuAction[],
  withCommands: boolean,
): PartitionedContextMenu {
  const entity = detectContextEntity(ctx);
  if (!withCommands) {
    return {
      entity,
      primaryCommands: [],
      moreCommands: [],
      primaryActions: actions,
      moreActions: [],
    };
  }

  const usable = contextMenuCommands(ctx);
  const coreSet = new Set(CORE_COMMAND_IDS[entity]);
  const coreCandidates = usable.filter(c => coreSet.has(c.id));
  const extraCommands = usable.filter(c => !coreSet.has(c.id));

  const hasExplicitTiers = actions.some(a => a.tier !== undefined);
  const rawPrimaryActions = hasExplicitTiers ? actions.filter(a => a.tier === 'primary') : actions;
  const rawSecondaryActions = hasExplicitTiers ? actions.filter(a => a.tier !== 'primary') : [];

  const primaryActions = rawPrimaryActions.slice(0, MAX_CONTEXT_MENU_TOP_ITEMS);
  const overflowActions = rawPrimaryActions.slice(MAX_CONTEXT_MENU_TOP_ITEMS);

  const cmdBudget = Math.max(0, MAX_CONTEXT_MENU_TOP_ITEMS - primaryActions.length);
  const primaryCommands = coreCandidates.slice(0, cmdBudget);
  const overflowCoreCommands = coreCandidates.slice(cmdBudget);

  return {
    entity,
    primaryCommands,
    moreCommands: [...overflowCoreCommands, ...extraCommands],
    primaryActions,
    moreActions: [...overflowActions, ...rawSecondaryActions],
  };
}

/** Right-click menu: <=8 context-valid core actions at top level + compact Radix More submenu (#300). */
export function ContextMenu({ at, ctx, title, actions, onRun, onClose, commands: withCommands = true }: {
  at: { x: number; y: number }; ctx: Ctx; title: string; actions: MenuAction[]; onRun(c: Command): void; onClose(): void; commands?: boolean;
}) {
  const t = useStudioT();
  const partitioned = useMemo(
    () => partitionContextMenu(ctx, actions, withCommands),
    [ctx, actions, withCommands],
  );
  // (Measured as it opens, at each new click.)
  const room = useMemo(() => stageRoom(), [at]);
  const hasMore = partitioned.moreCommands.length > 0 || partitioned.moreActions.length > 0;

  const preferTop = typeof window !== 'undefined' && at.y > window.innerHeight * 0.65;

  return (
    <DropdownMenu open modal={false} onOpenChange={open => { if (!open) onClose(); }}>
      <DropdownMenuTrigger asChild><span className="menu-anchor" style={{ left: at.x, top: at.y }} /></DropdownMenuTrigger>
      <DropdownMenuContent
        className="ctx-menu"
        aria-label={title}
        data-ctx-entity={partitioned.entity}
        side={preferTop ? 'top' : 'bottom'}
        align="start"
        sideOffset={0}
        collisionBoundary={room.boundary}
        collisionPadding={room.padding}
        onCloseAutoFocus={e => e.preventDefault()}
        onContextMenu={e => e.preventDefault()}
      >
        <DropdownMenuLabel className="ctx-title">{title}</DropdownMenuLabel>
        {partitioned.primaryCommands.map(c => (
          <DropdownMenuItem key={c.id} className="ctx-item" data-ctx-top-item={c.id} onSelect={() => onRun(c)}>
            <Icon name={commandIconName(c.id, c.icon)} small />
            <span>{localizeContextCommandLabel(t, c)}</span>
            <span className="grow" />
            {c.shortcut && <Kbd>{c.shortcut}</Kbd>}
          </DropdownMenuItem>
        ))}
        {partitioned.primaryCommands.length > 0 && partitioned.primaryActions.length > 0 && (
          <DropdownMenuSeparator className="ctx-sep" />
        )}
        {partitioned.primaryActions.map(a => (
          <DropdownMenuItem key={a.label} className="ctx-item" data-ctx-top-item={a.label} disabled={a.disabled} onSelect={() => { if (!a.disabled) a.run(); }}>
            <Icon name={a.icon} small />
            <span>{a.label}</span>
            <span className="grow" />
            {a.shortcut && <Kbd>{a.shortcut}</Kbd>}
          </DropdownMenuItem>
        ))}
        {hasMore && (
          <>
            {(partitioned.primaryCommands.length > 0 || partitioned.primaryActions.length > 0) && (
              <DropdownMenuSeparator className="ctx-sep" />
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="ctx-item ctx-sub-trigger" data-ctx-more-submenu="true">
                <Icon name="more_horiz" small />
                <span>{t('ctxMenu.moreActions')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                className="ctx-menu ctx-submenu"
                collisionBoundary={room.boundary}
                collisionPadding={room.padding}
              >
                {partitioned.moreCommands.map(c => (
                  <DropdownMenuItem key={c.id} className="ctx-item" onSelect={() => onRun(c)}>
                    <Icon name={commandIconName(c.id, c.icon)} small />
                    <span>{localizeContextCommandLabel(t, c)}</span>
                    <span className="grow" />
                    {c.shortcut && <Kbd>{c.shortcut}</Kbd>}
                  </DropdownMenuItem>
                ))}
                {partitioned.moreCommands.length > 0 && partitioned.moreActions.length > 0 && (
                  <DropdownMenuSeparator className="ctx-sep" />
                )}
                {partitioned.moreActions.map(a => (
                  <DropdownMenuItem key={a.label} className="ctx-item" disabled={a.disabled} onSelect={() => { if (!a.disabled) a.run(); }}>
                    <Icon name={a.icon} small />
                    <span>{a.label}</span>
                    <span className="grow" />
                    {a.shortcut && <Kbd>{a.shortcut}</Kbd>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
