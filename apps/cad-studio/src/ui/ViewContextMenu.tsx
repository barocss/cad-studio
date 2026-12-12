import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import { selectedBodies, type Command, type Ctx, type Selection, type Values } from '@barocss/cad-model/app/commands';
import { rotateCommand } from '@barocss/cad-model/app/rotateCommand';
import { readMeasureTarget, sameMeasureOccurrence, type MeasureTarget, type PlacedMeasureSource } from '../app/measureTargets';
import { lookOf, withLook } from '@barocss/cad-model/app/bodies';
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
import type { ViewportMenu } from '../viewport/useViewportPicking';
import type { ViewportHandle } from '../viewport/Viewport';
import type { SelectOtherCandidate } from '../viewport/selectOther';
import { ContextMenu } from './ContextMenu';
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
  onPrintFace?(): void;
  isolation?: { canIsolate: boolean; active: boolean; toggle(): void };
  changes: { commit(next: StudioDoc): boolean; start(command: Command, initial?: Values): void; deleteSelection(): void; exportSelectedStep?(indices: readonly number[]): void; exportSelectedStl?(indices: readonly number[]): void; setSelection: Dispatch<SetStateAction<Selection>>; setMeasure: Dispatch<SetStateAction<MeasureTarget[] | null>>; setEditNode(value: null): void };
}
export function ViewContextMenu({ model, menu, setMenu, viewport, onAskAi, onAttachSelectionToAi, onShowHiddenUnderCursor, onOpenSelectOther, onEditInPlace, onPrintFace, isolation, changes }: ViewContextMenuProps) {
  const { doc, bodies, ctx, placed } = model;
  const { commit, start, deleteSelection, exportSelectedStep, exportSelectedStl, setSelection, setMeasure, setEditNode } = changes;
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
  const startMeasure = (target: MeasureTarget) => {
    if (target.occurrence && !model.placedMeasureContextReady()) return;
    setMeasure([target]);
    setSelection(emptySel);
    setEditNode(null);
  };
  return <>      {menu && <ContextMenu at={menu.at} title={menu.title} commands={!menu.viewOnly} ctx={{ ...ctx, selection: menu.selection }} onClose={() => setMenu(null)}
        onRun={c => { setMenu(null); start(c); }}
        actions={[
          ...(menu.instanceId && onEditInPlace ? [{ label: 'Edit in place', icon: 'edit', run: () => {
            const id = menu.instanceId!;
            setMenu(null);
            onEditInPlace(id);
          } }] : []),
          ...(onAskAi ? [{ label: 'Ask AI here…', icon: 'chat', shortcut: '⌘K', run: () => {
            const current = menu;
            setMenu(null);
            onAskAi(current);
          } }] : []),
          ...(onAttachSelectionToAi ? [{ label: 'Attach to AI Chat', icon: 'chat', shortcut: '⇧⌘L', run: () => {
            const current = menu;
            setMenu(null);
            onAttachSelectionToAi(current);
          } }] : []),
          ...(onOpenSelectOther && menu.selectOtherCandidates?.length ? [{ label: 'Select Other…', icon: 'layers', shortcut: 'Hold', run: () => {
            const at = menu.at;
            const list = menu.selectOtherCandidates!;
            setMenu(null);
            onOpenSelectOther(at, list);
          } }] : []),
          ...(edgeRotation ? [{ label: 'Rotate about edge', icon: 'cad-rotate', run: () => {
            setMenu(null);
            if (model.canRotateAtEdge()) start(rotateCommand, edgeRotation);
          } }] : []),
          ...(canPrintFace ? [{ label: 'Print Face (Z=0)', icon: 'print', shortcut: 'Ctrl+B', run: () => {
            setMenu(null);
            onPrintFace!();
          } }] : []),
          { label: 'Frame all', icon: 'fit_screen', shortcut: 'F', run: () => viewport.current?.fit() },
          { label: 'Isometric view', icon: 'view_in_ar', run: () => viewport.current?.setView('iso') },
          { label: 'Top view', icon: 'crop_square', run: () => viewport.current?.setView('top') },
          ...(target ? [{ label: 'Measure from here', icon: 'cad-measure', shortcut: '⇧M', run: () => startMeasure(target) }] : []),
          ...(!menu.viewOnly && bodies.length > 0 ? (() => {
            const runSelector = (kind: FluentSelectorKind) => {
              setMenu(null);
              const res = resolveFluentTopologySelection(kind, doc, bodies, menu.selection);
              if (res.count > 0) setSelection(res.selection);
            };
            const selectorItems: { label: string; icon: string; run: () => void }[] = [
              { label: 'Select Convex Edges', icon: 'cad-chamfer', run: () => runSelector('select-convex-edges') },
              { label: 'Select Concave Edges', icon: 'cad-fillet', run: () => runSelector('select-concave-edges') },
              { label: 'Select Cylindrical Bores', icon: 'cad-hole', run: () => runSelector('select-cylindrical-bores') },
            ];
            if (menu.selection.edges.length > 0) {
              selectorItems.push({ label: 'Select Tangent Chain', icon: 'cad-edge', run: () => runSelector('select-tangent-chain') });
            }
            if (pickedFace?.kind === 'plane') {
              selectorItems.push({ label: 'Select Coplanar Faces', icon: 'cad-offset-face', run: () => runSelector('select-coplanar-faces') });
            }
            return selectorItems;
          })() : []),
          ...(!menu.viewOnly ? (() => {
            // On a body: show/hide, lock/unlock, ghost, isolate, export selected, delete; with something hidden: show everything again.
            const picked = selectedBodies(menu.selection).filter(i => bodies[i]), anyHidden = bodies.some(b => lookOf(doc, b).hidden), anyGhost = bodies.some(b => lookOf(doc, b).ghost);
            const allPickedHidden = picked.length > 0 && picked.every(i => Boolean(lookOf(doc, bodies[i]).hidden));
            const allPickedLocked = picked.length > 0 && picked.every(i => isBodyLocked(doc, bodies[i]));
            const hideAll = (keep: (i: number) => boolean) => commit(bodies.reduce((d, b, i) => withLook(d, b, { hidden: !keep(i) }), doc));
            const toggleGhostPicked = () => commit(picked.reduce((d, i) => withLook(d, bodies[i], { ghost: !lookOf(doc, bodies[i]).ghost }), doc));
            return [
              ...(picked.length ? [
                {
                  label: allPickedHidden
                    ? (picked.length > 1 ? `Show ${picked.length} bodies` : 'Show body')
                    : (picked.length > 1 ? `Hide ${picked.length} bodies` : 'Hide body'),
                  icon: allPickedHidden ? 'visibility' : 'visibility_off',
                  run: () => {
                    const nextHidden = !allPickedHidden;
                    if (!commit(applyBulkBodyVisibility(doc, bodies, picked, nextHidden))) return;
                    if (nextHidden) setSelection(emptySel);
                  },
                },
                {
                  label: allPickedLocked
                    ? (picked.length > 1 ? `Unlock ${picked.length} bodies` : 'Unlock body')
                    : (picked.length > 1 ? `Lock ${picked.length} bodies` : 'Lock body'),
                  icon: allPickedLocked ? 'lock_open' : 'lock',
                  run: () => { commit(applyBulkBodyLock(doc, bodies, picked, !allPickedLocked)); },
                },
                { label: picked.every(i => lookOf(doc, bodies[i]).ghost) ? 'Disable ghost' : 'Ghost pass-through', icon: 'ghost', run: toggleGhostPicked },
                ...(isolation && isolation.canIsolate ? [{ label: isolation.active ? 'Restore view' : 'Isolate selection', icon: 'filter_center_focus', run: isolation.toggle }] : []),
                { label: 'Show only this', icon: 'filter_center_focus', run: () => hideAll(i => picked.includes(i)) },
                ...(exportSelectedStep ? [{ label: picked.length > 1 ? `Export ${picked.length} bodies as STEP` : 'Export body as STEP', icon: 'download', run: () => exportSelectedStep(picked) }] : []),
                ...(exportSelectedStl ? [{ label: picked.length > 1 ? `Export ${picked.length} bodies as STL` : 'Export body as STL', icon: 'download', run: () => exportSelectedStl(picked) }] : []),
                { label: picked.length > 1 ? `Delete ${picked.length} bodies` : 'Delete', icon: 'delete', shortcut: 'Del', run: () => deleteSelection() },
              ] : []),
              ...((anyHidden || anyGhost) && onShowHiddenUnderCursor ? [{ label: 'Show hidden under cursor', icon: 'visibility', shortcut: 'Alt+H', run: onShowHiddenUnderCursor }] : []),
              ...(anyHidden ? [{ label: 'Show all bodies', icon: 'visibility', run: () => hideAll(() => true) }] : []),
            ];
          })() : []),
          { label: 'Clear selection', icon: 'deselect', shortcut: 'Esc', run: () => setSelection(emptySel) },
        ]} />}</>;
}
