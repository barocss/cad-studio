import type { DirectCurveEdit } from '../app/directCurveCandidate';
import type { PoleControls } from './DirectPoleEditor';
import { Suspense } from 'react';
import { lazyNamed } from '../app/resilientLazy';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { DirectGeometry } from '@barocss/cad-model/engine';
import type { FriendlyError } from '@barocss/cad-model/engine';
import type { CurvatureCombControls } from '../app/useEdgeCurvature';
import { EdgeCurvature } from './EdgeCurvature';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
const DirectPanel = lazyNamed(() => import('./DirectPanel'), 'DirectPanel');
interface DirectInspectorProps {
  doc: StudioDoc;
  poleControls: PoleControls;
  directSel: string[];
  onSelect(ids: string[]): void;
  curveCurvature?: CurvatureCombControls;
  changes: { commitDirect(next: DirectGeometry, selection?: string[], edit?: DirectCurveEdit): boolean };
  onSew(ids: string[], tolerance: number): void;
  onThicken(id: string, thickness: number, side: 'normal' | 'reverse' | 'both'): void;
  onNotice(notice: FriendlyError): void;
}
/** Direct surface actions keep the existing geometry checks and central commit. */
export function DirectInspector({ doc, directSel, poleControls, onSelect, curveCurvature, changes, onThicken, onSew, onNotice: setToast }: DirectInspectorProps) {
  const { commitDirect } = changes;
  if (!doc.direct) return null;
  return <Suspense fallback={null}><DirectPanel direct={doc.direct} selected={directSel} poleControls={poleControls}
        onChange={commitDirect} onSelect={onSelect} onError={m => setToast({ title: studioT(loadStudioLocale(), 'toast.operationRefused'), hint: m, detail: '' })}
        onHide={ids => { commitDirect({ ...doc.direct!, objects: doc.direct!.objects.map(o => ids.includes(o.id) ? { ...o, hidden: true } : o) }, []); }}
        onThicken={onThicken}
        onSew={onSew}>{curveCurvature && <EdgeCurvature {...curveCurvature} kind="curve" />}</DirectPanel></Suspense>;
}
