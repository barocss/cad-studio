import type { MouseEvent } from 'react';
import { selectedBodies, type Command, type Ctx } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { getModelCommandShortcutLabel, getShortcutLabel, type KeymapPreferences } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { contextualActionChips } from '../app/modelRail';
import { isOpenPathSketchNode } from '../sketch/openPathSweepBridge';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { Icon, ShortcutKeys } from './atoms';
import { commandIconName } from './commandIcons';

export type SelectionPillEntityState = 'vertex' | 'edge' | 'face' | 'body' | 'curve';

export interface ContextualActionChipsProps {
  ctx: Ctx;
  current: boolean;
  skeletonSelection?: readonly number[];
  onStart(command: Command, event?: MouseEvent<HTMLButtonElement>): void;
  onStartSketch?(event: MouseEvent<HTMLButtonElement>): void;
  onQuickDrawOnFace?(): void;
  canQuickDrawOnFace?: boolean;
  onAskAi?(): void;
  onEdgePipe?(): void;
  onEdgeSweep?(): void;
  onEditSourceEdgeSketch?(): void;
  canEditSourceEdgeSketch?: boolean;
  onCopyEdgeCurve?(): void;
  canCopyEdgeCurve?: boolean;
  onCurvePipe?(target: { readonly kind: 'sketch' | 'skeleton'; readonly index: number }): void;
  onCurveSweep?(target: { readonly kind: 'sketch' | 'skeleton'; readonly index: number }): void;
  onEditCurvePath?(target: { readonly kind: 'sketch' | 'skeleton'; readonly index: number }): void;
  onVertexStart3DSketch?(): void;
  onVertexHole?(): void;
  canVertexHole?: boolean;
  onVertex3DLine?(): void;
  onVertex3DPipe?(): void;
  onVertexMeasureDistance?(): void;
  onVertexThreePointPlaneSketch?(): void;
  isolation?: { canIsolate: boolean; active: boolean; toggle(): void };
  onHideBodies?(): void;
}

const CHIP_LABEL_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  Fillet: 'pill.action.fillet',
  Chamfer: 'pill.action.chamfer',
  'Fillet All': 'pill.action.filletAll',
  'Chamfer All': 'pill.action.chamferAll',
  Extrude: 'pill.action.extrude',
  Revolve: 'pill.action.revolve',
  Loft: 'pill.action.loft',
  'Offset Face': 'pill.action.offsetFace',
  Shell: 'pill.action.shell',
  Hole: 'pill.action.hole',
  'Sketch on Face': 'pill.action.sketchOnFace',
  'Offset plane': 'pill.action.offsetPlane',
  'Tangent plane': 'pill.action.tangentPlane',
  Move: 'pill.action.move',
  Mirror: 'pill.action.mirror',
  Pattern: 'pill.action.pattern',
  Duplicate: 'pill.action.duplicate',
  Union: 'pill.action.union',
  Subtract: 'pill.action.subtract',
  Intersect: 'pill.action.intersect',
  Align: 'pill.action.align',
  Distribute: 'pill.action.distribute',
  Clash: 'pill.action.clash',
  'Snap Move': 'pill.action.snapMove',
  'Snap Copy': 'pill.action.snapCopy',
  'Center Between Faces': 'pill.action.centerBetweenFaces',
  Midplane: 'pill.action.midplane',
  'Convert to B-Rep': 'pill.action.convertBrep',
  'Fit Section': 'pill.action.fitSection',
  'Delete Face': 'pill.action.deleteFace',
  'Split by Face': 'pill.action.splitByFace',
});

const ENTITY_LABEL_I18N: Readonly<Record<SelectionPillEntityState, StudioI18nKey>> = Object.freeze({
  vertex: 'pill.entity.vertex',
  edge: 'pill.entity.edge',
  face: 'pill.entity.face',
  body: 'pill.entity.body',
  curve: 'pill.entity.curve',
});

/** Resolve the live shortcut label for a quickbar action chip from the active keymap (#730). */
export function resolveChipShortcut(
  command: Pick<Command, 'id' | 'shortcut'>,
  keymap: KeymapPreferences,
): string | undefined {
  return getModelCommandShortcutLabel(command.id, command.shortcut, keymap);
}

/** Determine whether a contextual chip is a high-frequency primary action whose label stays permanently visible (#1167). */
export function isPrimaryContextualChip(
  entity: SelectionPillEntityState | null,
  chipId: string,
): boolean {
  switch (entity) {
    case 'face':
      return chipId === 'extrude' || chipId === 'sketch' || chipId === 'hole';
    case 'edge':
      return chipId === 'fillet' || chipId === 'chamfer';
    case 'body':
      return chipId === 'move' || chipId === 'fillet' || chipId === 'chamfer' || chipId === 'union' || chipId === 'difference';
    case 'curve':
      return chipId === 'curve-edit-path' || chipId === 'curve-pipe';
    case 'vertex':
      return chipId === 'vertex-3d-sketch' || chipId === 'vertex-3d-line' || chipId === 'vertex-3pt-plane-sketch';
    default:
      return false;
  }
}

/** Determine the active 5-state selection pill entity category (`Vertex | Edge | Face | Body | Curve`). */
export function resolveSelectionPillEntity(
  ctx: Ctx,
  skeletonSelection?: readonly number[],
): SelectionPillEntityState | null {
  const { vertices, edges, faces, sketches } = ctx.selection;
  if (vertices?.length) return 'vertex';
  if (edges.length && !faces.length) return 'edge';
  if (faces.length) return 'face';
  if (sketches?.length || (skeletonSelection && skeletonSelection.length > 0)) return 'curve';
  if (selectedBodies(ctx.selection).length > 0) return 'body';
  return null;
}

/**
 * Unified 5-State Floating Selection Action Pill (`Vertex`, `Edge`, `Face`, `Body`, `2D·3D Curve`, #174):
 * Centered above the Feature History Bar with 12–13px typography, shared `<ShortcutKeys>`,
 * and 100% EN/KO `en.json`/`ko.json` parity.
 */
export function ContextualActionChips({
  ctx,
  current,
  skeletonSelection,
  onStart,
  onStartSketch,
  onQuickDrawOnFace,
  canQuickDrawOnFace,
  onAskAi,
  onEdgePipe,
  onEdgeSweep,
  onEditSourceEdgeSketch,
  canEditSourceEdgeSketch,
  onCopyEdgeCurve,
  canCopyEdgeCurve,
  onCurvePipe,
  onCurveSweep,
  onEditCurvePath,
  onVertexStart3DSketch,
  onVertexHole,
  canVertexHole,
  onVertex3DLine,
  onVertex3DPipe,
  onVertexMeasureDistance,
  onVertexThreePointPlaneSketch,
  isolation,
  onHideBodies,
}: ContextualActionChipsProps) {
  const t = useStudioT();
  const activeKeymap = useActiveKeymap();
  const askAiShortcut = getShortcutLabel('chat.attachSelection', activeKeymap);
  const chips = contextualActionChips(ctx, current);
  const entityState = resolveSelectionPillEntity(ctx, skeletonSelection);

  const singleEdgeSelection =
    current &&
    !ctx.direct?.length &&
    !ctx.selection.faces.length &&
    !ctx.selection.bodies.length &&
    ctx.selection.edges.length > 0;

  const singleBodySelected =
    current &&
    !ctx.direct?.length &&
    !ctx.selection.faces.length &&
    !ctx.selection.edges.length &&
    selectedBodies(ctx.selection).length === 1;

  const singleOpenSketchIdx =
    current &&
    ctx.selection.sketches?.length === 1 &&
    !ctx.selection.faces.length &&
    !ctx.selection.edges.length &&
    isOpenPathSketchNode(ctx.doc.nodes[ctx.selection.sketches[0]])
      ? ctx.selection.sketches[0]
      : null;

  const singleSkeletonIdx =
    current &&
    skeletonSelection?.length === 1 &&
    !ctx.selection.faces.length &&
    !ctx.selection.edges.length &&
    !ctx.selection.bodies.length &&
    !ctx.selection.vertices?.length
      ? skeletonSelection[0]
      : null;

  const activeCurveTarget: { readonly kind: 'sketch' | 'skeleton'; readonly index: number } | null =
    singleOpenSketchIdx !== null
      ? { kind: 'sketch', index: singleOpenSketchIdx }
      : singleSkeletonIdx !== null
        ? { kind: 'skeleton', index: singleSkeletonIdx }
        : null;

  const vertexCount = current && !ctx.direct?.length && !ctx.selection.faces.length && !ctx.selection.edges.length && !ctx.selection.bodies.length
    ? (ctx.selection.vertices?.length ?? 0)
    : 0;
  const showVertex1Actions = vertexCount === 1 && Boolean(onVertexStart3DSketch || (canVertexHole && onVertexHole));
  const showVertex2Actions = vertexCount === 2 && Boolean(onVertex3DLine || onVertex3DPipe || onVertexMeasureDistance);
  const showVertex3Actions = vertexCount === 3 && Boolean(onVertexThreePointPlaneSketch);

  const hasSelection = Boolean(entityState);
  const showEdgePipe = Boolean(singleEdgeSelection && onEdgePipe);
  const showEdgeSweep = Boolean(singleEdgeSelection && onEdgeSweep);
  const showEditSourceSketch = Boolean(singleEdgeSelection && canEditSourceEdgeSketch && onEditSourceEdgeSketch);
  const showCopyEdgeCurve = Boolean(singleEdgeSelection && canCopyEdgeCurve && onCopyEdgeCurve);
  const showCurveActions = Boolean(activeCurveTarget);
  const showIsolate = Boolean(singleBodySelected && isolation && (isolation.canIsolate || isolation.active));
  const showHide = Boolean(singleBodySelected && onHideBodies);
  const showAskAi = Boolean(current && hasSelection && onAskAi);

  if (
    !chips.length &&
    !showEdgePipe &&
    !showEdgeSweep &&
    !showEditSourceSketch &&
    !showCopyEdgeCurve &&
    !showCurveActions &&
    !showVertex1Actions &&
    !showVertex2Actions &&
    !showVertex3Actions &&
    !showIsolate &&
    !showHide &&
    !showAskAi
  ) {
    return null;
  }

  return (
    <div
      className="context-chips"
      role="toolbar"
      aria-label={t('pill.aria')}
      data-contextual-chips
      data-selection-pill-entity={entityState ?? undefined}
      onPointerDown={event => event.stopPropagation()}
    >
      {entityState && (
        <span className="context-pill-entity" data-selection-pill-badge={entityState}>
          {t(ENTITY_LABEL_I18N[entityState])}
        </span>
      )}

      {/* Wave 4 S3 (#186): Modeless On-Plane Ephemeral Sketch on selected planar 3D face */}
      {entityState === 'face' && canQuickDrawOnFace && onQuickDrawOnFace && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="quick-draw-on-face"
          data-chip-primary="false"
          data-quick-draw-trigger="true"
          aria-label={t('pill.action.quickDraw')}
          title={`${t('pill.action.quickDraw')} (R)`}
          onClick={onQuickDrawOnFace}
        >
          <Icon name="cad-sketch" small />
        </Button>
      )}

      {chips.map(({ command, label }) => {
        const key = CHIP_LABEL_I18N[label];
        const localizedLabel = key ? t(key) : label;
        const shortcut = resolveChipShortcut(command, activeKeymap);
        const primary = isPrimaryContextualChip(entityState, command.id);
        return (
          <Button
            key={`${command.id}:${label}`}
            type="button"
            size="xs"
            variant="ghost"
            className={primary ? 'context-chip context-chip-primary' : 'context-chip context-chip-icon'}
            data-chip-id={command.id}
            data-chip-primary={primary ? 'true' : 'false'}
            aria-label={localizedLabel}
            title={shortcut ? `${localizedLabel} (${shortcut})` : localizedLabel}
            onClick={event => {
              if (command.id === 'sketch' && onStartSketch) onStartSketch(event);
              else onStart(command, event);
            }}
          >
            <Icon name={commandIconName(command.id, command.icon)} small />
            {primary && (
              <span className="context-chip-label">
                <span>{localizedLabel}</span>
                {shortcut && <ShortcutKeys keys={shortcut} />}
              </span>
            )}
          </Button>
        );
      })}

      {/* Wave A (#174): Direct 3D Edge actions (Pipe Ø8, Sweep, Edit Source Sketch, Copy Curve) */}
      {showEdgePipe && onEdgePipe && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="edge-pipe"
          data-chip-primary="false"
          aria-label={t('pill.action.pipe')}
          title={t('pill.action.pipe')}
          onClick={onEdgePipe}
        >
          <Icon name="cad-pipe" small />
        </Button>
      )}
      {showEdgeSweep && onEdgeSweep && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="edge-sweep"
          data-chip-primary="false"
          aria-label={t('pill.action.sweep')}
          title={t('pill.action.sweep')}
          onClick={onEdgeSweep}
        >
          <Icon name="cad-sweep" small />
        </Button>
      )}
      {showEditSourceSketch && onEditSourceEdgeSketch && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="edit-source-sketch"
          data-chip-primary="false"
          aria-label={t('pill.action.editSourceSketch')}
          title={t('pill.action.editSourceSketch')}
          onClick={onEditSourceEdgeSketch}
        >
          <Icon name="edit" small />
        </Button>
      )}
      {showCopyEdgeCurve && onCopyEdgeCurve && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="copy-edge-curve"
          data-chip-primary="false"
          aria-label={t('pill.action.copyCurve')}
          title={t('pill.action.copyCurve')}
          onClick={onCopyEdgeCurve}
        >
          <Icon name="content_copy" small />
        </Button>
      )}

      {/* 2D/3D Curve quick actions */}
      {showCurveActions && activeCurveTarget && (
        <>
          {onEditCurvePath && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-primary"
              data-chip-id="curve-edit-path"
              data-chip-primary="true"
              aria-label={activeCurveTarget.kind === 'skeleton' ? t('pill.action.edit3DPath') : t('pill.action.editPath')}
              title={activeCurveTarget.kind === 'skeleton' ? t('pill.action.edit3DPath') : t('pill.action.editPath')}
              onClick={() => onEditCurvePath(activeCurveTarget)}
            >
              <Icon name="edit" small />
              <span className="context-chip-label">
                <span>{activeCurveTarget.kind === 'skeleton' ? t('pill.action.edit3DPath') : t('pill.action.editPath')}</span>
              </span>
            </Button>
          )}
          {onCurvePipe && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-primary"
              data-chip-id="curve-pipe"
              data-chip-primary="true"
              aria-label={t('pill.action.pipe')}
              title={t('pill.action.pipe')}
              onClick={() => onCurvePipe(activeCurveTarget)}
            >
              <Icon name="cad-pipe" small />
              <span className="context-chip-label"><span>{t('pill.action.pipe')}</span></span>
            </Button>
          )}
          {onCurveSweep && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-icon"
              data-chip-id="curve-sweep"
              data-chip-primary="false"
              aria-label={t('pill.action.sweep')}
              title={t('pill.action.sweep')}
              onClick={() => onCurveSweep(activeCurveTarget)}
            >
              <Icon name="cad-sweep" small />
            </Button>
          )}
        </>
      )}

      {/* Wave B (#175): Direct 1 / 2 / 3 Vertex spatial actions */}
      {showVertex1Actions && (
        <>
          {onVertexStart3DSketch && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-primary"
              data-chip-id="vertex-3d-sketch"
              data-chip-primary="true"
              aria-label={t('pill.action.start3DSketch')}
              title={t('pill.action.start3DSketch')}
              onClick={onVertexStart3DSketch}
            >
              <Icon name="polyline" small />
              <span className="context-chip-label"><span>{t('pill.action.start3DSketch')}</span></span>
            </Button>
          )}
          {canVertexHole && onVertexHole && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-icon"
              data-chip-id="vertex-hole"
              data-chip-primary="false"
              aria-label={t('pill.action.vertexHole')}
              title={t('pill.action.vertexHole')}
              onClick={onVertexHole}
            >
              <Icon name="cad-hole" small />
            </Button>
          )}
        </>
      )}
      {showVertex2Actions && (
        <>
          {onVertex3DLine && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-primary"
              data-chip-id="vertex-3d-line"
              data-chip-primary="true"
              aria-label={t('pill.action.vertex3DLine')}
              title={t('pill.action.vertex3DLine')}
              onClick={onVertex3DLine}
            >
              <Icon name="polyline" small />
              <span className="context-chip-label"><span>{t('pill.action.vertex3DLine')}</span></span>
            </Button>
          )}
          {onVertex3DPipe && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-icon"
              data-chip-id="vertex-3d-pipe"
              data-chip-primary="false"
              aria-label={t('pill.action.vertex3DPipe')}
              title={t('pill.action.vertex3DPipe')}
              onClick={onVertex3DPipe}
            >
              <Icon name="cad-pipe" small />
            </Button>
          )}
          {onVertexMeasureDistance && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="context-chip context-chip-icon"
              data-chip-id="vertex-measure"
              data-chip-primary="false"
              aria-label={t('pill.action.measureDistance')}
              title={t('pill.action.measureDistance')}
              onClick={onVertexMeasureDistance}
            >
              <Icon name="straighten" small />
            </Button>
          )}
        </>
      )}
      {showVertex3Actions && onVertexThreePointPlaneSketch && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-primary"
          data-chip-id="vertex-3pt-plane-sketch"
          data-chip-primary="true"
          aria-label={t('pill.action.threePointPlaneSketch')}
          title={t('pill.action.threePointPlaneSketch')}
          onClick={onVertexThreePointPlaneSketch}
        >
          <Icon name="layers" small />
          <span className="context-chip-label"><span>{t('pill.action.threePointPlaneSketch')}</span></span>
        </Button>
      )}

      {showIsolate && isolation && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className={'context-chip context-chip-icon' + (isolation.active ? ' active' : '')}
          data-chip-id="isolate"
          data-chip-primary="false"
          aria-label={isolation.active ? t('pill.action.restore') : t('pill.action.isolate')}
          title={isolation.active ? t('pill.action.restore') : t('pill.action.isolate')}
          onClick={isolation.toggle}
        >
          <Icon name="filter_center_focus" small />
        </Button>
      )}
      {showHide && onHideBodies && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="hide"
          data-chip-primary="false"
          aria-label={t('pill.action.hide')}
          title={t('pill.action.hide')}
          onClick={onHideBodies}
        >
          <Icon name="visibility_off" small />
        </Button>
      )}
      {showAskAi && onAskAi && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="context-chip context-chip-icon"
          data-chip-id="ask-ai"
          data-chip-primary="false"
          aria-label={t('pill.action.askAi')}
          title={askAiShortcut ? `${t('pill.action.askAi')} (${askAiShortcut})` : t('pill.action.askAi')}
          onClick={onAskAi}
        >
          <Icon name="chat" small />
        </Button>
      )}
    </div>
  );
}
