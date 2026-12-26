import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  buildExactThickenDemoDoc,
  qualifyStudioExactThickenDoc,
  readExactThickenDemoConfig,
  runStudioOffsetFoldAudit,
  type StudioExactThickenConfig,
  type StudioExactThickenRefusalAudit,
} from '@barocss/cad-model/app';

import { Button } from '@barocss/studio-ui/button';
import type { KernelQaTranslateFn } from '../index';
import { formatProbeSummaryDocIntact, trKernelQa, verifyKernelProbeDocIntact } from '../kernelLabDemos';

interface ExactThickenPanelProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean | void;
  readonly t?: KernelQaTranslateFn;
  readonly sandboxIsolated?: boolean;
  readonly isOriginDocIntact?: () => boolean;
}

/**
 * Interactive Exact Thicken & Public `offsetSurface` Qualification Panel (#11).
 * Shown when `doc.parameters.exactThickenDemo === 1`; lets users inspect the exact 6-face
 * cylinder sector (`570π = 1790.71 mm³`), downstream box Boolean, exact planar tilted trapezoid,
 * analytic vs NURBS `offsetSurface` certification, and `OFFSET_FOLDS` refusal probes.
 */
export function ExactThickenPanel({
  doc,
  onCommit,
  t,
  sandboxIsolated,
  isOriginDocIntact,
}: ExactThickenPanelProps) {
  const config = useMemo(() => readExactThickenDemoConfig(doc), [doc]);
  const readout = useMemo(() => (config ? qualifyStudioExactThickenDoc(doc) : null), [config, doc]);
  const [foldAudit, setFoldAudit] = useState<(StudioExactThickenRefusalAudit & { readonly verifiedIntact: boolean }) | null>(null);

  if (!config || !readout) {
    return (
      <div className="part-summary" data-exact-thicken-panel="true">
        <div className="card-title"><span>{trKernelQa(t, 'kernelQa.exactThicken.title', 'EXACT THICKEN')}</span></div>
        <div className="muted small">{trKernelQa(t, 'kernelQa.exactThicken.desc', 'Load the Exact Thicken fixture to verify analytical offset-surface thickening and fold-refusal audits.')}</div>
        <div style={{ marginTop: 6 }}>
          <Button type="button" variant="outline" size="xs" onClick={() => onCommit(buildExactThickenDemoDoc(), true)}>
            {trKernelQa(t, 'kernelQa.common.loadDemo', 'Load Exact Thicken demo', { name: 'Exact Thicken' })}
          </Button>
        </div>
      </div>
    );
  }

  const apply = (next: StudioExactThickenConfig) => {
    setFoldAudit(null);
    onCommit(buildExactThickenDemoDoc(next), true);
  };

  const os = readout.offsetSurfaceSummary;

  return (
    <div className="part-summary" data-exact-thicken-panel="true">
      <div className="card-title">
        <span>{trKernelQa(t, 'kernelQa.exactThicken.title', 'EXACT THICKEN & OFFSET')}</span>
      </div>

      <div className="kv">{trKernelQa(t, 'kernelQa.common.scene', 'Scene')} <b>{readout.label}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.status', 'Status')} <b>{readout.qualified ? trKernelQa(t, 'kernelQa.common.qualified', 'QUALIFIED') : trKernelQa(t, 'kernelQa.common.check', 'CHECK')}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.strictBrep', 'Strict B-Rep / Faces')} <b>{`${readout.strictValid ? 'VALID' : 'ERR'} · ${readout.faceCount} faces`}</b></div>
      <div className="kv">
        {trKernelQa(t, 'kernelQa.common.volume', 'Volume')} <b>{`${readout.measuredVolumeMM3.toFixed(4)} mm³${readout.volumeRelError !== null ? ` (rel ${readout.volumeRelError.toExponential(1)})` : ''}`}</b>
      </div>
      <div className="kv">
        {trKernelQa(t, 'kernelQa.common.nativeArea', 'Native Area')} <b>{`${readout.measuredNativeAreaMM2.toFixed(2)} mm²`}</b>
      </div>
      <div className="kv">
        Analytic Offset <b>{`Plane:${os.planeExact ? 'EXACT' : 'ERR'} · Cyl:${os.cylinderExact ? 'EXACT' : 'ERR'} · Sph:${os.sphereExact ? 'EXACT' : 'ERR'} · Tor:${os.torusExact ? 'EXACT' : 'ERR'}`}</b>
      </div>
      <div className="kv">
        NURBS Offset <b>{`exact=${String(os.nurbsLabeledExact)} · dev≤${os.nurbsDeviationMM.toExponential(2)} mm`}</b>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'cylinder-r20-inward' && config.thicknessMM === 2 ? ' active' : '')}
          onClick={() => apply({ scene: 'cylinder-r20-inward', thicknessMM: 2 })}
        >
          Cyl R20 t=2
        </button>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'cylinder-r20-inward' && config.thicknessMM === 4 ? ' active' : '')}
          onClick={() => apply({ scene: 'cylinder-r20-inward', thicknessMM: 4 })}
        >
          Cyl R20 t=4
        </button>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'cylinder-box-boolean' ? ' active' : '')}
          onClick={() => apply({ scene: 'cylinder-box-boolean', thicknessMM: 2 })}
        >
          Cyl − Box Cut
        </button>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'planar-trapezoid' ? ' active' : '')}
          onClick={() => apply({ scene: 'planar-trapezoid', thicknessMM: 4 })}
        >
          Planar Trap t=4
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
        <Button
          type="button"
          variant="outline" size="xs"
          onClick={() => {
            const beforeJson = JSON.stringify(doc);
            const res = runStudioOffsetFoldAudit(doc);
            const verifiedIntact = res.docPreserved && verifyKernelProbeDocIntact(beforeJson, doc, sandboxIsolated, isOriginDocIntact);
            setFoldAudit({ ...res, verifiedIntact });
          }}
        >
          {trKernelQa(t, 'kernelQa.exactThicken.probeBtn', 'Test OFFSET_FOLDS Refusals')}
        </Button>
      </div>

      {foldAudit && (
        <div
          style={{ marginTop: 6, padding: '4px 6px', borderRadius: 4, background: 'rgba(245,158,11,0.12)', fontSize: 11 }}
          data-exact-thicken-fold-audit="true"
        >
          {formatProbeSummaryDocIntact(foldAudit.summary, foldAudit.verifiedIntact, t)}
        </div>
      )}
    </div>
  );
}
