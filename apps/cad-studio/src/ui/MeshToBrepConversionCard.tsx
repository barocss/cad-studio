import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { Selection } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InspectorSection } from '@/components/ui/inspector';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { extractMeshWireframeLines } from '../viewport/meshWireframeGeometry';
import {
  assessMeshBodyBrepConversion,
  convertMeshBodyToEditableBrepDoc,
} from './meshToBrepFlowModel';

export type MeshQuickActionId = 'mesh-repair' | 'decimate' | 'fit-mesh-section' | 'hollow';

const MESH_QUICK_ACTIONS: readonly {
  readonly id: MeshQuickActionId;
  readonly labelKey: StudioMessageKey;
}[] = [
  { id: 'mesh-repair', labelKey: 'mesh.overlay.action.repair' },
  { id: 'decimate', labelKey: 'mesh.overlay.action.decimate' },
  { id: 'fit-mesh-section', labelKey: 'mesh.overlay.action.fitSection' },
  { id: 'hollow', labelKey: 'mesh.overlay.action.hollow' },
];

export interface MeshToBrepConversionCardProps {
  readonly doc: StudioDoc;
  readonly body: BodyResult;
  readonly disabled?: boolean;
  readonly commit: (next: StudioDoc) => boolean;
  readonly setSelection: Dispatch<SetStateAction<Selection>>;
  readonly onNotify?: (notice: { title: string; hint?: string }) => void;
  readonly showMeshWireframe?: boolean;
  readonly onToggleMeshWireframe?: () => void;
  readonly onRunMeshCommand?: (commandId: MeshQuickActionId, body?: BodyResult) => void;
}

export function computeMeshTriangleAreaMm2(
  positions: ArrayLike<number> | undefined,
  indices: ArrayLike<number> | undefined,
): number {
  if (!positions || !indices || indices.length < 3) return 0;
  let area = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]! * 3;
    const b = indices[i + 1]! * 3;
    const c = indices[i + 2]! * 3;
    const abx = positions[b]! - positions[a]!;
    const aby = positions[b + 1]! - positions[a + 1]!;
    const abz = positions[b + 2]! - positions[a + 2]!;
    const acx = positions[c]! - positions[a]!;
    const acy = positions[c + 1]! - positions[a + 1]!;
    const acz = positions[c + 2]! - positions[a + 2]!;
    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    const triArea = 0.5 * Math.hypot(cx, cy, cz);
    if (Number.isFinite(triArea)) area += triArea;
  }
  return area;
}

export function MeshToBrepConversionCard({
  doc,
  body,
  disabled = false,
  commit,
  setSelection,
  onNotify,
  showMeshWireframe = true,
  onToggleMeshWireframe,
  onRunMeshCommand,
}: MeshToBrepConversionCardProps) {
  const t = useStudioT();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const assessment = assessMeshBodyBrepConversion(doc, body);
  const wireStats = useMemo(
    () => extractMeshWireframeLines(body.mesh.positions, body.mesh.indices),
    [body.mesh.positions, body.mesh.indices],
  );
  const surfaceAreaMm2 = useMemo(
    () => (body.area && Number.isFinite(body.area) && body.area > 0
      ? body.area
      : computeMeshTriangleAreaMm2(body.mesh.positions, body.mesh.indices)),
    [body.area, body.mesh.positions, body.mesh.indices],
  );
  const displayTriangles = assessment.triangleCount || wireStats.triangleCount;
  const displayVertices = wireStats.uniqueVertexCount;
  // When wireframe extraction truncated a dense mesh (>120k tris), its partial edge count
  // produces artificial open boundaries at the truncation cut (#1869). Never show truncated
  // open-edge counts as real defects, and reconcile watertightness with real open edges.
  const openEdges = wireStats.truncated ? 0 : wireStats.openBoundaryEdgeCount;
  const effectiveWatertight = assessment.watertight && openEdges === 0;
  const effectiveFeasible = assessment.feasible && effectiveWatertight;
  const displayedOpenCount = openEdges > 0
    ? openEdges
    : (!effectiveWatertight && assessment.holeCount > 0 ? assessment.holeCount : 0);

  const handleConvert = () => {
    setErrorMsg(null);
    const outcome = convertMeshBodyToEditableBrepDoc(doc, body);
    if (!outcome.ok) {
      setErrorMsg(t(outcome.failureReasonKey, outcome.failureVars));
      return;
    }
    if (commit(outcome.doc)) {
      setSelection({ faces: [], edges: [], bodies: [outcome.convertedBodyIndex] });
      onNotify?.({
        title: t('meshFlow.convertedTitle'),
        hint: t('meshFlow.convertedHint', {
          analytic: outcome.assessment.analyticFaces,
          error: fmt(Math.round(outcome.assessment.maxFittingErrorMm * 1000) / 1000),
        }),
      });
    }
  };

  const blockedMessage = !effectiveFeasible
    ? (assessment.failureReasonKey
        ? t(assessment.failureReasonKey, assessment.failureVars)
        : openEdges > 0
          ? t('meshFlow.error.openSheet', { holes: Math.max(1, assessment.holeCount || 1) })
          : null)
    : null;

  return (
    <InspectorSection
      className="mb-2 rounded-md border border-primary/35 bg-primary/5 p-2"
      data-mesh-to-brep-card="true"
      data-mesh-to-brep-feasible={effectiveFeasible ? 'true' : 'false'}
      title={t('meshFlow.sectionTitle')}
      meta={
        <Badge
          variant={effectiveFeasible ? 'secondary' : 'outline'}
          className="font-mono text-[10.5px]"
          data-mesh-to-brep-badge={effectiveFeasible ? 'ready' : 'blocked'}
        >
          {t(effectiveFeasible ? 'meshFlow.readyBadge' : 'meshFlow.blockedBadge')}
        </Badge>
      }
    >
      <div
        className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11.5px] text-muted-foreground"
        data-mesh-wireframe-stats="true"
      >
        <span className="font-mono">
          {t('mesh.overlay.stats', {
            triangles: displayTriangles.toLocaleString(),
            vertices: displayVertices.toLocaleString(),
          })}
        </span>
        {displayedOpenCount > 0 && (
          <Badge
            variant="outline"
            className="border-amber-500/50 bg-amber-500/15 px-1.5 py-0 font-mono text-[10.5px] text-amber-500"
            data-mesh-open-boundary-badge="true"
          >
            {t('mesh.overlay.openBoundaryBadge', { count: displayedOpenCount })}
          </Badge>
        )}
      </div>

      {onToggleMeshWireframe && (
        <div className="mb-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className={`h-7 w-full justify-between px-2 text-[11.5px] ${
              showMeshWireframe
                ? 'border-primary/60 bg-primary/15 text-foreground hover:bg-primary/20'
                : 'border-border/70 bg-transparent text-muted-foreground hover:text-foreground'
            }`}
            aria-pressed={showMeshWireframe}
            data-mesh-wireframe-toggle="true"
            onClick={onToggleMeshWireframe}
          >
            <span>{t('mesh.overlay.wireframeToggle')}</span>
            <span className="font-mono text-[10.5px]">
              {t(showMeshWireframe ? 'mesh.overlay.wireframeToggleOn' : 'mesh.overlay.wireframeToggleOff')}
            </span>
          </Button>
        </div>
      )}

      <div className="insp-kv-list flex flex-col gap-0.5 text-[12px]">
        <div className="kv" data-mesh-watertight={effectiveWatertight ? 'true' : 'false'}>
          <span>{t('meshFlow.watertightLabel')}</span>
          <b className="break-keep text-right">{t(effectiveWatertight ? 'meshFlow.watertightYes' : 'meshFlow.watertightNo')}</b>
        </div>
        {surfaceAreaMm2 > 0 && (
          <div className="kv" data-mesh-surface-area-mm2={surfaceAreaMm2}>
            <span>{t('mesh.overlay.surfaceArea')}</span>
            <b className="font-mono">{fmt(Math.round(surfaceAreaMm2 * 10) / 10)} mm²</b>
          </div>
        )}
        {effectiveFeasible && (
          <>
            <div className="kv" data-mesh-analytic-faces={assessment.analyticFaces}>
              <span>{t('meshFlow.analyticFacesLabel')}</span>
              <b>
                {t('meshFlow.analyticFacesVal', {
                  analytic: assessment.analyticFaces,
                  facets: assessment.facetFaces,
                })}
              </b>
            </div>
            <div className="kv" data-mesh-fitting-error-mm={assessment.maxFittingErrorMm}>
              <span>{t('meshFlow.fitErrorLabel')}</span>
              <b>
                {assessment.estimatedOnly ? '≈ ' : ''}
                {fmt(Math.round(assessment.maxFittingErrorMm * 10000) / 10000)} mm
              </b>
            </div>
          </>
        )}
      </div>

      {(blockedMessage || errorMsg) && (
        <div
          role="alert"
          data-mesh-to-brep-error="true"
          className="mt-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
        >
          {errorMsg ?? blockedMessage}
        </div>
      )}

      {onRunMeshCommand && (
        <div
          className="grid grid-cols-2 gap-1 pt-1.5"
          role="group"
          aria-label={t('mesh.overlay.quickActionsAria')}
          data-mesh-quick-actions="true"
        >
          {MESH_QUICK_ACTIONS.map(action => {
            const solidOnlyBlocked = action.id === 'hollow';
            return (
              <Button
                key={action.id}
                type="button"
                size="xs"
                variant="outline"
                className="h-7 justify-center px-1.5 text-[11.5px]"
                disabled={disabled || solidOnlyBlocked}
                title={solidOnlyBlocked ? t('mesh.overlay.action.hollowSolidOnlyTip') : undefined}
                aria-label={solidOnlyBlocked ? `${t(action.labelKey)} — ${t('mesh.overlay.action.hollowSolidOnlyTip')}` : undefined}
                data-mesh-quick-action={action.id}
                onClick={() => onRunMeshCommand(action.id, body)}
              >
                {t(action.labelKey)}
              </Button>
            );
          })}
        </div>
      )}

      <div className="pt-1.5">
        <Button
          type="button"
          size="sm"
          variant={effectiveFeasible ? 'default' : 'outline'}
          className="w-full"
          disabled={disabled || !effectiveFeasible}
          data-mesh-to-brep-convert-btn="true"
          onClick={handleConvert}
        >
          {t('meshFlow.convertBtn')}
        </Button>
      </div>
    </InspectorSection>
  );
}
