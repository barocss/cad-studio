import { analyzeRemoveHistory, findBodyForFeatureNode } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { refOf, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptySel } from '../app/studioConstants';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { overlayT } from '../i18n/overlayMenusI18n';
import { exportCleanSketchNodeDxf } from '../sketch/cleanSketchDxf';
import { ContextMenu } from './ContextMenu';
import { downloadBytes } from './files';
import type { HistoryMenuTarget } from './FeatureHistoryBar';
import { buildHistoryChipSummary } from './historyChipSummary';
import {
  canReorderFeatureSmart,
  canUnfreezeHistoryNode,
  freezeHistoryAtNode,
  unfreezeHistoryNode,
} from '../app/historyReorderAndFreeze';
import {
  canPromoteDirectNode,
  humanizePromotableParamLabel,
  resolveOutputKeyForBody,
  runFreezeHistory,
  runPromoteDirectNode,
} from './directHistoryBridgePanelModel';
interface FeatureHistoryMenuProps {
  doc: StudioDoc;
  ctx: Ctx;
  marker: number | null;
  historyMenu: HistoryMenuTarget | null;
  close(): void;
  beforeEdit(action: () => void): void;
  editors: { setEditNode(index: number | null): void; setInstanceSel(ids: string[]): void; setDirectSel(ids: string[]): void; editSketch(index: number): void; exportSketchDxf(index: number): void; explodeText?(index: number): void; cancel(): void; beginSkeleton(index: number): void; setSelection(selection: Selection): void };
  history: { toggleSuppress(index: number): void; reorder(index: number, direction: -1 | 1): void; setMarker(marker: number | null): void; deleteNode(index: number, opener: HTMLElement | null): void; removeHistory?(index: number): void; commit?(next: StudioDoc): boolean; onNotify?(notice: { title: string; hint?: string }): void; inspectDependencies?(index: number): void };
}
export function FeatureHistoryMenu({ doc, ctx, marker, historyMenu, close, beforeEdit, editors, history }: FeatureHistoryMenuProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const { setEditNode, setInstanceSel, setDirectSel, editSketch, exportSketchDxf, explodeText, cancel, beginSkeleton, setSelection } = editors;
  const { toggleSuppress, reorder, setMarker, deleteNode, removeHistory, commit, onNotify, inspectDependencies } = history;
  const totalNodes = doc.nodes.length;
  return <>      {historyMenu && doc.nodes[historyMenu.index] && (() => {
        const i = historyMenu.index, n = doc.nodes[i], sk = n.kind === 'sketch' || n.kind === 'driven-sketch' ? i : 'sketch' in n && typeof n.sketch === 'number' && (doc.nodes[n.sketch]?.kind === 'sketch' || doc.nodes[n.sketch]?.kind === 'driven-sketch') ? n.sketch : null;
        const canExplodeText = n.kind === 'text' || (n.kind === 'sketch' && (n.profile === 'text' || (n.texts?.length ?? 0) > 0));
        const has3DBodies = ctx.bodies.length > 0 && n.kind !== 'sketch' && n.kind !== 'driven-sketch' && n.kind !== 'skeleton';
        let bodyTarget: ReturnType<typeof findBodyForFeatureNode> | null = null;
        let removeAnalysis: ReturnType<typeof analyzeRemoveHistory> | null = null;
        try {
          bodyTarget = (removeHistory || commit) && has3DBodies ? findBodyForFeatureNode(doc, ctx.bodies, i) : null;
          removeAnalysis = removeHistory && bodyTarget?.ok ? analyzeRemoveHistory(doc, refOf(bodyTarget.body), bodyTarget.body.family) : null;
        } catch {
          bodyTarget = null;
          removeAnalysis = null;
        }
        const canOfferRemoveHistory = Boolean(removeHistory && bodyTarget?.ok && removeAnalysis && (removeAnalysis.ok || removeAnalysis.code !== 'REMOVE_HISTORY_ALREADY_BASE'));
        let promotableDirect: ReturnType<typeof canPromoteDirectNode> = null;
        try {
          promotableDirect = commit && marker === null ? canPromoteDirectNode(doc, i) : null;
        } catch {
          promotableDirect = null;
        }
        const resolvedBodyOutputKey = bodyTarget?.ok ? resolveOutputKeyForBody(doc, bodyTarget.body) : null;
        const canUnfreeze = Boolean(commit && marker === null && canUnfreezeHistoryNode(doc, i));
        const freezeOutputKey = commit && marker === null && resolvedBodyOutputKey && n.kind !== 'base-feature'
          ? resolvedBodyOutputKey
          : null;
        const canMoveEarlier = marker === null && canReorderFeatureSmart(doc, i, -1);
        const canMoveLater = marker === null && canReorderFeatureSmart(doc, i, 1);
        const menuTitle = buildHistoryChipSummary(doc, i, doc.nodes.length, locale).label.toUpperCase();
        return <ContextMenu at={historyMenu.at} title={menuTitle} ctx={ctx} commands={false} onClose={() => close()} onRun={() => {}}
          actions={[
            { label: t('history.menu.edit'), icon: 'cad-edit', run: () => beforeEdit(() => { setEditNode(i); setInstanceSel([]); setDirectSel([]); }) },
            ...(promotableDirect ? [{
              label: t('directMain.menuPromote', { param: humanizePromotableParamLabel(promotableDirect.defaultParamName, locale) }),
              icon: 'tune',
              run: () => {
                const next = runPromoteDirectNode(doc, i, promotableDirect.defaultParamName);
                if (commit!(next)) {
                  onNotify?.({ title: t('directMain.statusPromoted', { param: humanizePromotableParamLabel(promotableDirect.defaultParamName, locale) }) });
                }
              },
            }] : []),
            ...(canUnfreeze ? [{
              label: overlayT(locale, 'history.menu.unfreezeHistory'),
              icon: 'lock_open',
              run: () => {
                const restored = unfreezeHistoryNode(doc, i);
                if ('error' in restored) {
                  onNotify?.({ title: restored.error });
                  return;
                }
                if (commit!(restored.doc)) {
                  setEditNode(null);
                  setSelection({ faces: [], edges: [], bodies: [0] });
                  onNotify?.({ title: overlayT(locale, 'history.status.unfrozen', { count: restored.restoredCount }) });
                }
              },
            }] : []),
            ...(freezeOutputKey ? [{
              label: t('directMain.menuFreeze'),
              icon: 'cad-remove-history',
              run: () => {
                const partial = freezeHistoryAtNode(doc, i);
                if ('doc' in partial) {
                  if (commit!(partial.doc)) {
                    setEditNode(null);
                    setSelection({ faces: [], edges: [], bodies: [0] });
                    onNotify?.({ title: t('directMain.statusFrozen', { count: partial.frozenCount }) });
                  }
                  return;
                }
                const frozen = runFreezeHistory(doc, freezeOutputKey);
                if (commit!(frozen.doc)) {
                  setEditNode(null);
                  setSelection({ faces: [], edges: [], bodies: [0] });
                  onNotify?.({ title: t('directMain.statusFrozen', { count: frozen.collapsedNodeCount }) });
                }
              },
            }] : []),
            ...(inspectDependencies ? [{ label: overlayT(locale, 'history.menu.dependencies'), icon: 'account_tree', run: () => inspectDependencies(i) }] : []),
            ...(sk !== null ? [
              { label: t('history.menu.editSketch'), icon: 'cad-sketch', run: () => beforeEdit(() => editSketch(sk)) },
              { label: overlayT(locale, 'history.menu.exportSketchDxf'), icon: 'download', run: () => exportSketchDxf(sk) },
              ...(doc.nodes[sk]?.kind === 'sketch' ? [{
                label: t('sketch.modify.exportCleanDxf'),
                icon: 'download',
                run: () => {
                  const skNode = doc.nodes[sk];
                  if (skNode?.kind === 'sketch') {
                    const clean = exportCleanSketchNodeDxf(skNode, doc.parameters);
                    if (clean.ok) {
                      downloadBytes(new TextEncoder().encode(clean.dxf), `sketch-${sk + 1}-clean-1to1.dxf`, 'application/dxf');
                    }
                  }
                },
              }] : []),
            ] : []),
            ...(canExplodeText && explodeText ? [{ label: overlayT(locale, 'history.menu.explodeText'), icon: 'cad-explode-text', run: () => beforeEdit(() => explodeText(i)) }] : []),
            ...(n.kind === 'skeleton' ? [{ label: overlayT(locale, 'history.menu.edit3dSketch'), icon: 'cad-sketch3d', run: () => beforeEdit(() => { cancel(); beginSkeleton(i); setSelection(emptySel); setEditNode(null); }) }] : []),
            ...(commit ? [{
              label: t('history.menu.rename'),
              icon: 'edit',
              run: () => {
                const currentName = ('name' in n && typeof n.name === 'string' && n.name.trim())
                  ? n.name.trim()
                  : buildHistoryChipSummary(doc, i, doc.nodes.length, locale).label;
                if (typeof window === 'undefined' || typeof window.prompt !== 'function') return;
                const nextName = window.prompt(t('history.menu.renamePrompt'), currentName);
                if (nextName === null) return;
                const trimmed = nextName.trim();
                const updatedNodes = doc.nodes.map((nodeItem, idx) => {
                  if (idx !== i) return nodeItem;
                  if (!trimmed) {
                    const copy = { ...(nodeItem as Record<string, unknown>) };
                    delete copy.name;
                    return copy as typeof nodeItem;
                  }
                  return { ...nodeItem, name: trimmed } as typeof nodeItem;
                });
                commit({ ...doc, nodes: updatedNodes });
              },
            }] : []),
            // (A split's halves are separate bodies the model refers to: it stays.)
            ...(n.kind !== 'split' && n.kind !== 'separate' ? [{ label: n.suppressed ? t('history.unsuppress') : t('history.suppress'), icon: n.suppressed ? 'visibility' : 'visibility_off', run: () => toggleSuppress(i) }] : []),
            ...(canOfferRemoveHistory ? [{
              label: overlayT(locale, 'history.menu.removeHistory'),
              icon: 'cad-remove-history',
              run: () => {
                if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
                  if (!window.confirm(overlayT(locale, 'history.confirm.removeHistory'))) return;
                }
                removeHistory!(i);
              },
            }] : []),
            { label: overlayT(locale, 'history.menu.moveEarlier'), icon: 'arrow_back', disabled: !canMoveEarlier, run: () => reorder(i, -1) },
            { label: overlayT(locale, 'history.menu.moveLater'), icon: 'arrow_forward', disabled: !canMoveLater, run: () => reorder(i, 1) },
            { label: overlayT(locale, 'history.menu.rollbackHere'), icon: 'undo', run: () => setMarker(i + 1 >= totalNodes ? null : i + 1) },
            ...(marker !== null ? [{ label: overlayT(locale, 'history.menu.rollToEnd'), icon: 'redo', run: () => setMarker(null) }] : []),
            { label: t('history.menu.delete'), icon: 'delete', shortcut: 'Del', run: () => deleteNode(i, historyMenu.opener) },
          ]} />;
      })()}
</>;
}
