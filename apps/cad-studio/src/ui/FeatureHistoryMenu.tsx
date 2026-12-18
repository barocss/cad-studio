import { analyzeRemoveHistory, findBodyForFeatureNode } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import { featureLabel } from '@barocss/cad-model/engine/doc';
import { refOf, type Ctx, type Selection } from '@barocss/cad-model/app/commands';
import { emptySel } from '../app/studioConstants';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { overlayT } from '../i18n/overlayMenusI18n';
import { ContextMenu } from './ContextMenu';
import type { HistoryMenuTarget } from './FeatureHistoryBar';
interface FeatureHistoryMenuProps {
  doc: StudioDoc;
  ctx: Ctx;
  marker: number | null;
  historyMenu: HistoryMenuTarget | null;
  close(): void;
  beforeEdit(action: () => void): void;
  editors: { setEditNode(index: number | null): void; setInstanceSel(ids: string[]): void; setDirectSel(ids: string[]): void; editSketch(index: number): void; exportSketchDxf(index: number): void; explodeText?(index: number): void; cancel(): void; beginSkeleton(index: number): void; setSelection(selection: Selection): void };
  history: { toggleSuppress(index: number): void; reorder(index: number, direction: -1 | 1): void; setMarker(marker: number | null): void; deleteNode(index: number, opener: HTMLElement | null): void; removeHistory?(index: number): void; inspectDependencies?(index: number): void };
}
export function FeatureHistoryMenu({ doc, ctx, marker, historyMenu, close, beforeEdit, editors, history }: FeatureHistoryMenuProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const { setEditNode, setInstanceSel, setDirectSel, editSketch, exportSketchDxf, explodeText, cancel, beginSkeleton, setSelection } = editors;
  const { toggleSuppress, reorder, setMarker, deleteNode, removeHistory, inspectDependencies } = history;
  const totalNodes = doc.nodes.length;
  return <>      {historyMenu && doc.nodes[historyMenu.index] && (() => {
        const i = historyMenu.index, n = doc.nodes[i], sk = n.kind === 'sketch' || n.kind === 'driven-sketch' ? i : 'sketch' in n && typeof n.sketch === 'number' && (doc.nodes[n.sketch]?.kind === 'sketch' || doc.nodes[n.sketch]?.kind === 'driven-sketch') ? n.sketch : null;
        const canExplodeText = n.kind === 'text' || (n.kind === 'sketch' && (n.profile === 'text' || (n.texts?.length ?? 0) > 0));
        const bodyTarget = removeHistory ? findBodyForFeatureNode(doc, ctx.bodies, i) : null;
        const removeAnalysis = bodyTarget?.ok ? analyzeRemoveHistory(doc, refOf(bodyTarget.body), bodyTarget.body.family) : null;
        const canOfferRemoveHistory = Boolean(bodyTarget?.ok && removeAnalysis && (removeAnalysis.ok || removeAnalysis.code !== 'REMOVE_HISTORY_ALREADY_BASE'));
        return <ContextMenu at={historyMenu.at} title={featureLabel(n, i, doc.nodes).toUpperCase()} ctx={ctx} commands={false} onClose={() => close()} onRun={() => {}}
          actions={[
            { label: t('history.menu.edit'), icon: 'cad-edit', run: () => beforeEdit(() => { setEditNode(i); setInstanceSel([]); setDirectSel([]); }) },
            ...(inspectDependencies ? [{ label: overlayT(locale, 'history.menu.dependencies'), icon: 'account_tree', run: () => inspectDependencies(i) }] : []),
            ...(sk !== null ? [{ label: t('history.menu.editSketch'), icon: 'cad-sketch', run: () => beforeEdit(() => editSketch(sk)) }, { label: overlayT(locale, 'history.menu.exportSketchDxf'), icon: 'download', run: () => exportSketchDxf(sk) }] : []),
            ...(canExplodeText && explodeText ? [{ label: overlayT(locale, 'history.menu.explodeText'), icon: 'cad-explode-text', run: () => beforeEdit(() => explodeText(i)) }] : []),
            ...(n.kind === 'skeleton' ? [{ label: overlayT(locale, 'history.menu.edit3dSketch'), icon: 'cad-sketch3d', run: () => beforeEdit(() => { cancel(); beginSkeleton(i); setSelection(emptySel); setEditNode(null); }) }] : []),
            // (A split's halves are separate bodies the model refers to: it stays.)
            ...(n.kind !== 'sketch' && n.kind !== 'driven-sketch' && n.kind !== 'split' && n.kind !== 'separate' ? [{ label: n.suppressed ? t('history.unsuppress') : t('history.suppress'), icon: n.suppressed ? 'visibility' : 'visibility_off', run: () => toggleSuppress(i) }] : []),
            ...(canOfferRemoveHistory ? [{ label: overlayT(locale, 'history.menu.removeHistory'), icon: 'cad-remove-history', run: () => removeHistory!(i) }] : []),
            { label: overlayT(locale, 'history.menu.moveEarlier'), icon: 'arrow_back', run: () => reorder(i, -1) },
            { label: overlayT(locale, 'history.menu.moveLater'), icon: 'arrow_forward', run: () => reorder(i, 1) },
            { label: overlayT(locale, 'history.menu.rollbackHere'), icon: 'undo', run: () => setMarker(i + 1 >= totalNodes ? null : i + 1) },
            ...(marker !== null ? [{ label: overlayT(locale, 'history.menu.rollToEnd'), icon: 'redo', run: () => setMarker(null) }] : []),
            { label: t('history.menu.delete'), icon: 'delete', shortcut: 'Del', run: () => deleteNode(i, historyMenu.opener) },
          ]} />;
      })()}
</>;
}
