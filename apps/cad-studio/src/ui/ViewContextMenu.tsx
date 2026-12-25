import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { refOf, selectedBodies, type Command, type Ctx, type Selection, type Values } from '@barocss/cad-model/app';
import { rotateCommand } from '@barocss/cad-model/app/rotateCommand';
import { readMeasureTarget, sameMeasureOccurrence, type MeasureTarget, type PlacedMeasureSource } from '../app/measureTargets';
import { lookOf, withLook } from '@barocss/cad-model/app';
import { isPlanarPrintFaceCandidate } from '@barocss/cad-model/mfg';
import { emptySel } from '../app/studioConstants';
import {
  applyBulkBodyLock,
  applyBulkBodyVisibility,
  isBodyLocked,
} from '../app/multiBodyActions';
import { edgeRotationValues } from '../app/edgeRotation';
import {
  resolveFluentTopologySelection,
  type FluentSelectorKind,
} from '../app/fluentTopologySelectors';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import type { ViewportMenu } from '../viewport/useViewportPicking';
import type { ViewportHandle } from '../viewport/Viewport';
import type { SelectOtherCandidate } from '../viewport/selectOther';
import { ContextMenu, detectContextEntity, type MenuAction } from './ContextMenu';

interface ViewContextMenuProps {
  model: { doc: StudioDoc; bodies: BodyResult[]; ctx: Ctx; placed?: ReadonlyMap<string, PlacedMeasureSource>; placedMeasureContextReady(): boolean; canRotateAtEdge(): boolean };
  menu: ViewportMenu | null;
  setMenu(value: null): void;
  viewport: RefObject<ViewportHandle | null>;
  onAskAi?(menu: ViewportMenu): void;
  onAttachSelectionToAi?(menu: ViewportMenu): void;
  onShowHiddenUnderCursor?(): void;
  onOpenSelectOther?(at: { x: number; y: number }, candidates: SelectOtherCandidate[]): void;
  onEditInPlace?(id: string): void;
  onRenameBody?(bodyKey: string): void;
  onPrintFace?(): void;
  isolation?: { canIsolate: boolean; active: boolean; toggle(): void };
  changes: { commit(next: StudioDoc): boolean; start(command: Command, initial?: Values): void; deleteSelection(): void; toggleSuppress?(nodeIndex: number): void; exportSelectedStep?(indices: readonly number[]): void; exportSelectedStl?(indices: readonly number[]): void; setSelection: Dispatch<SetStateAction<Selection>>; setMeasure: Dispatch<SetStateAction<MeasureTarget[] | null>>; setEditNode(value: number | null): void };
}

function localizeMenuTitle(t: StudioTranslateFn, rawTitle: string): string {
  switch (rawTitle.trim().toUpperCase()) {
    case 'FACE': return t('ctxMenu.title.face');
    case 'EDGE': return t('ctxMenu.title.edge');
    case 'VERTEX': return t('ctxMenu.title.vertex');
    case 'BODY': return t('ctxMenu.title.body');
    case 'BODIES': return t('ctxMenu.title.bodies');
    case 'SKETCH': return t('ctxMenu.title.sketch');
    case 'VIEW':
    case 'VIEWPORT': return t('ctxMenu.title.view');
    default: return rawTitle;
  }
}

export function ViewContextMenu({ model, menu, setMenu, viewport, onAskAi, onAttachSelectionToAi, onShowHiddenUnderCursor, onOpenSelectOther, onEditInPlace, onRenameBody, onPrintFace, isolation, changes }: ViewContextMenuProps) {
  const t = useStudioT();
  const { doc, bodies, ctx, placed } = model;
  const { commit, start, deleteSelection, toggleSuppress, exportSelectedStep, exportSelectedStl, setSelection, setMeasure, setEditNode } = changes;
  const source = menu?.measureSource;
  const picked = source?.doc === doc ? source.target : null;
  const occurrence = picked?.occurrence;
  const part = occurrence && placed?.get(occurrence.id);
  const measureBodies = occurrence ? part?.bodies : bodies;
  const target = picked && measureBodies && (!occurrence || (part && sameMeasureOccurrence(occurrence, part.inst) && !part.hidden.has(picked.body)))
    && measureBodies[picked.pick.body]?.mesh === picked.mesh && readMeasureTarget(picked, doc, measureBodies) ? picked : null;
  const pickedFace = !occurrence && menu?.selection.faces[0]
    ? bodies[menu.selection.faces[0].body]?.mesh.faces[menu.selection.faces[0].face]
    : undefined;
  const canPrintFace = Boolean(onPrintFace && !menu?.viewOnly && isPlanarPrintFaceCandidate(pickedFace));
  const edgeRotation = menu?.title === 'EDGE' && target && model.canRotateAtEdge() ? edgeRotationValues(ctx, target) : undefined;
  const startMeasure = (nextTarget: MeasureTarget) => {
    if (nextTarget.occurrence && !model.placedMeasureContextReady()) return;
    setMeasure([nextTarget]);
    setSelection(emptySel);
    setEditNode(null);
  };

  if (!menu) return null;

  const menuCtx: Ctx = { ...ctx, selection: menu.selection };
  const entity = detectContextEntity(menuCtx);
  const isEmptyContext = entity === 'empty';
  const isBodyContext = entity === 'one-body' || entity === 'multi-body';
  const isEdgeContext = entity === 'edge';
  const isVertexContext = entity === 'vertex';
  const isSketchContext = entity === 'sketch';
  const isFaceContext = entity === 'planar-face' || entity === 'curved-face';

  const actions: MenuAction[] = [
    ...(menu.instanceId && onEditInPlace ? [{
      label: t('ctxMenu.action.editInPlace'),
      icon: 'edit',
      tier: 'primary' as const,
      run: () => {
        const id = menu.instanceId!;
        setMenu(null);
        onEditInPlace(id);
      },
    }] : []),
    ...(edgeRotation ? [{
      label: t('ctxMenu.action.rotateAboutEdge'),
      icon: 'cad-rotate',
      tier: isEdgeContext ? 'primary' as const : 'secondary' as const,
      run: () => {
        setMenu(null);
        if (model.canRotateAtEdge()) start(rotateCommand, edgeRotation);
      },
    }] : []),
    ...(target ? [{
      label: t('ctxMenu.action.measureFromHere'),
      icon: 'cad-measure',
      shortcut: '⇧M',
      tier: (isFaceContext || isEdgeContext || isVertexContext) ? 'primary' as const : 'secondary' as const,
      run: () => startMeasure(target),
    }] : []),
    ...(onAskAi ? [{
      label: t('ctxMenu.action.askAiHere'),
      icon: 'chat',
      shortcut: '⌘K',
      tier: isEmptyContext ? 'primary' as const : 'secondary' as const,
      run: () => {
        const current = menu;
        setMenu(null);
        onAskAi(current);
      },
    }] : []),
    ...(onAttachSelectionToAi ? [{
      label: t('ctxMenu.action.attachToAiChat'),
      icon: 'chat',
      shortcut: '⇧⌘L',
      tier: 'secondary' as const,
      run: () => {
        const current = menu;
        setMenu(null);
        onAttachSelectionToAi(current);
      },
    }] : []),
    ...(onOpenSelectOther && menu.selectOtherCandidates?.length ? [{
      label: t('ctxMenu.action.selectOther'),
      icon: 'layers',
      shortcut: 'Hold',
      tier: 'secondary' as const,
      run: () => {
        const at = menu.at;
        const list = menu.selectOtherCandidates!;
        setMenu(null);
        onOpenSelectOther(at, list);
      },
    }] : []),
    ...(canPrintFace ? [{
      label: t('ctxMenu.action.printFace'),
      icon: 'print',
      shortcut: 'Ctrl+B',
      tier: 'secondary' as const,
      run: () => {
        setMenu(null);
        onPrintFace!();
      },
    }] : []),
    {
      label: t('ctxMenu.action.frameAll'),
      icon: 'fit_screen',
      shortcut: 'F',
      tier: (isEmptyContext || isVertexContext || isSketchContext) ? 'primary' as const : 'secondary' as const,
      run: () => viewport.current?.fit(),
    },
    {
      label: t('ctxMenu.action.isometricView'),
      icon: 'view_in_ar',
      tier: isEmptyContext ? 'primary' as const : 'secondary' as const,
      run: () => viewport.current?.setView('iso'),
    },
    {
      label: t('ctxMenu.action.topView'),
      icon: 'crop_square',
      tier: isEmptyContext ? 'primary' as const : 'secondary' as const,
      run: () => viewport.current?.setView('top'),
    },
    ...(!menu.viewOnly && bodies.length > 0 ? (() => {
      const runSelector = (kind: FluentSelectorKind) => {
        setMenu(null);
        const res = resolveFluentTopologySelection(kind, doc, bodies, menu.selection);
        if (res.count > 0) setSelection(res.selection);
      };
      const selectorItems: MenuAction[] = [];
      if (menu.selection.edges.length > 0) {
        selectorItems.push({
          label: t('ctxMenu.action.selectTangentChain'),
          icon: 'cad-edge',
          tier: isEdgeContext ? 'primary' : 'secondary',
          run: () => runSelector('select-tangent-chain'),
        });
      }
      if (pickedFace?.kind === 'plane') {
        selectorItems.push({
          label: t('ctxMenu.action.selectCoplanarFaces'),
          icon: 'cad-offset-face',
          tier: 'secondary',
          run: () => runSelector('select-coplanar-faces'),
        });
      }
      selectorItems.push(
        { label: t('ctxMenu.action.selectConvexEdges'), icon: 'cad-chamfer', tier: 'secondary', run: () => runSelector('select-convex-edges') },
        { label: t('ctxMenu.action.selectConcaveEdges'), icon: 'cad-fillet', tier: 'secondary', run: () => runSelector('select-concave-edges') },
        { label: t('ctxMenu.action.selectCylindricalBores'), icon: 'cad-hole', tier: 'secondary', run: () => runSelector('select-cylindrical-bores') },
      );
      return selectorItems;
    })() : []),
    ...(!menu.viewOnly ? (() => {
      const pickedIndices = selectedBodies(menu.selection).filter(i => bodies[i]);
      const anyHidden = bodies.some(b => lookOf(doc, b).hidden);
      const anyGhost = bodies.some(b => lookOf(doc, b).ghost);
      const allPickedHidden = pickedIndices.length > 0 && pickedIndices.every(i => Boolean(lookOf(doc, bodies[i]).hidden));
      const allPickedLocked = pickedIndices.length > 0 && pickedIndices.every(i => isBodyLocked(doc, bodies[i]));
      const hideAll = (keep: (i: number) => boolean) => commit(bodies.reduce((d, b, i) => withLook(d, b, { hidden: !keep(i) }), doc));
      const toggleGhostPicked = () => commit(pickedIndices.reduce((d, i) => withLook(d, bodies[i], { ghost: !lookOf(doc, bodies[i]).ghost }), doc));
      const count = pickedIndices.length;
      const bodyPrimary: 'primary' | 'secondary' = isBodyContext ? 'primary' : 'secondary';
      const hasIsolate = Boolean(isolation && isolation.canIsolate);
      const singleBodyNodeIdx = count === 1 && bodies[pickedIndices[0]] ? refOf(bodies[pickedIndices[0]]).node : -1;
      const singleBodyNode = singleBodyNodeIdx >= 0 ? doc.nodes[singleBodyNodeIdx] : undefined;
      const canEditSingleBodyFeature = Boolean(
        singleBodyNode
        && singleBodyNode.kind !== 'sketch'
        && singleBodyNode.kind !== 'driven-sketch',
      );
      return [
        ...(count > 0 ? [
          ...(canEditSingleBodyFeature ? [{
            label: t('inspector.hero.editFeature'),
            icon: 'edit',
            tier: bodyPrimary,
            run: () => {
              setMenu(null);
              setSelection({ faces: [], edges: [], bodies: [pickedIndices[0]] });
              setEditNode(singleBodyNodeIdx);
            },
          }] : []),
          ...(onRenameBody && count === 1 && bodies[pickedIndices[0]] ? [{
            label: t('ctxMenu.action.rename'),
            icon: 'edit',
            shortcut: 'F2',
            tier: bodyPrimary,
            run: () => {
              const targetKey = bodies[pickedIndices[0]]!.key;
              setMenu(null);
              setSelection({ faces: [], edges: [], bodies: [pickedIndices[0]] });
              onRenameBody(targetKey);
            },
          }] : []),
          {
            label: allPickedHidden
              ? (count > 1 ? t('ctxMenu.action.showBodies', { count }) : t('ctxMenu.action.showBody'))
              : (count > 1 ? t('ctxMenu.action.hideBodies', { count }) : t('ctxMenu.action.hideBody')),
            icon: allPickedHidden ? 'visibility' : 'visibility_off',
            tier: bodyPrimary,
            run: () => {
              const nextHidden = !allPickedHidden;
              if (!commit(applyBulkBodyVisibility(doc, bodies, pickedIndices, nextHidden))) return;
              if (nextHidden) setSelection(emptySel);
            },
          },
          ...(hasIsolate ? [{
            label: isolation!.active ? t('ctxMenu.action.restoreView') : t('ctxMenu.action.isolateSelection'),
            icon: 'filter_center_focus',
            tier: bodyPrimary,
            run: isolation!.toggle,
          }] : [{
            label: t('ctxMenu.action.showOnlyThis'),
            icon: 'filter_center_focus',
            tier: bodyPrimary,
            run: () => hideAll(i => pickedIndices.includes(i)),
          }]),
          ...(hasIsolate ? [{
            label: t('ctxMenu.action.showOnlyThis'),
            icon: 'filter_center_focus',
            tier: 'secondary' as const,
            run: () => hideAll(i => pickedIndices.includes(i)),
          }] : []),
          {
            label: count > 1 ? t('ctxMenu.action.deleteBodies', { count }) : t('ctxMenu.action.delete'),
            icon: 'delete',
            shortcut: 'Del',
            tier: (isBodyContext || isSketchContext) ? 'primary' as const : 'secondary' as const,
            run: () => deleteSelection(),
          },
          {
            label: allPickedLocked
              ? (count > 1 ? t('ctxMenu.action.unlockBodies', { count }) : t('ctxMenu.action.unlockBody'))
              : (count > 1 ? t('ctxMenu.action.lockBodies', { count }) : t('ctxMenu.action.lockBody')),
            icon: allPickedLocked ? 'lock_open' : 'lock',
            tier: 'secondary' as const,
            run: () => { commit(applyBulkBodyLock(doc, bodies, pickedIndices, !allPickedLocked)); },
          },
          {
            label: pickedIndices.every(i => lookOf(doc, bodies[i]).ghost) ? t('ctxMenu.action.disableGhost') : t('ctxMenu.action.ghostPassThrough'),
            icon: 'ghost',
            tier: 'secondary' as const,
            run: toggleGhostPicked,
          },
          ...(() => {
            if (!toggleSuppress || pickedIndices.length !== 1) return [];
            const b = bodies[pickedIndices[0]];
            const nodeIdx = b ? refOf(b).node : -1;
            const featureNode = nodeIdx >= 0 ? doc.nodes[nodeIdx] : undefined;
            if (!featureNode || featureNode.kind === 'sketch' || featureNode.kind === 'driven-sketch' || featureNode.kind === 'split' || featureNode.kind === 'separate') return [];
            return [{
              label: featureNode.suppressed ? t('history.unsuppressFeature') : t('history.suppressFeature'),
              icon: featureNode.suppressed ? 'visibility' : 'visibility_off',
              tier: bodyPrimary,
              run: () => { toggleSuppress(nodeIdx); },
            }];
          })(),
          ...(exportSelectedStep ? [{
            label: count > 1 ? t('ctxMenu.action.exportBodiesStep', { count }) : t('ctxMenu.action.exportBodyStep'),
            icon: 'download',
            tier: 'secondary' as const,
            run: () => exportSelectedStep(pickedIndices),
          }] : []),
          ...(exportSelectedStl ? [{
            label: count > 1 ? t('ctxMenu.action.exportBodiesStl', { count }) : t('ctxMenu.action.exportBodyStl'),
            icon: 'download',
            tier: 'secondary' as const,
            run: () => exportSelectedStl(pickedIndices),
          }] : []),
        ] : []),
        ...((anyHidden || anyGhost) && onShowHiddenUnderCursor ? [{
          label: t('ctxMenu.action.showHiddenUnderCursor'),
          icon: 'visibility',
          shortcut: 'Alt+H',
          tier: 'secondary' as const,
          run: onShowHiddenUnderCursor,
        }] : []),
        ...(anyHidden ? [{
          label: t('ctxMenu.action.showAllBodies'),
          icon: 'visibility',
          tier: isEmptyContext ? 'primary' as const : 'secondary' as const,
          run: () => hideAll(() => true),
        }] : []),
      ];
    })() : []),
    {
      label: t('ctxMenu.action.clearSelection'),
      icon: 'deselect',
      shortcut: 'Esc',
      tier: (isVertexContext || isSketchContext) ? 'primary' as const : 'secondary' as const,
      run: () => setSelection(emptySel),
    },
  ];

  return (
    <ContextMenu
      at={menu.at}
      title={localizeMenuTitle(t, menu.title)}
      commands={!menu.viewOnly}
      ctx={menuCtx}
      onClose={() => setMenu(null)}
      onRun={c => { setMenu(null); start(c); }}
      actions={actions}
    />
  );
}
