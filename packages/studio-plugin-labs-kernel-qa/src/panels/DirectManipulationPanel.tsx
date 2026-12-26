import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  buildDirectManipDemoDoc,
  qualifyStudioDirectManipDoc,
  readDirectManipDemoConfig,
  runStudioDirectManipAudit,
  type StudioDirectManipAuditResult,
  type StudioDirectManipConfig,
} from '@barocss/cad-model/app';

import { Button } from '@barocss/studio-ui/button';
import type { KernelQaTranslateFn } from '../index';
import { formatProbeSummaryDocIntact, trKernelQa, verifyKernelProbeDocIntact } from '../kernelLabDemos';

interface DirectManipulationPanelProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean | void;
  readonly t?: KernelQaTranslateFn;
  readonly sandboxIsolated?: boolean;
  readonly isOriginDocIntact?: () => boolean;
}

/**
 * Interactive B-Rep Direct Manipulation & Target Admission Qualification Panel (#797).
 * Shown when `doc.parameters.directManipDemo === 1`; lets users inspect topology-changing
 * multi-face signed normal offsets vs rigid body placement, oblique-prism adjacent-face
 * re-extension, strict B-Rep pcurve/lineage checks, and non-mutating collapse/hold probes.
 */
export function DirectManipulationPanel({
  doc,
  onCommit,
  t,
  sandboxIsolated,
  isOriginDocIntact,
}: DirectManipulationPanelProps) {
  const config = useMemo(() => readDirectManipDemoConfig(doc), [doc]);
  const readout = useMemo(() => (config ? qualifyStudioDirectManipDoc(doc) : null), [config, doc]);
  const [audit, setAudit] = useState<(StudioDirectManipAuditResult & { readonly verifiedIntact: boolean }) | null>(null);

  if (!config || !readout) {
    return (
      <div className="part-summary" data-direct-manip-panel="true">
        <div className="card-title"><span>{trKernelQa(t, 'kernelQa.directManip.title', 'DIRECT MANIPULATION')}</span></div>
        <div className="muted small">{trKernelQa(t, 'kernelQa.directManip.desc', 'Load the B-Rep Direct Manipulation fixture to test oblique-prism face offsets, adjacent-face re-extension, and pcurve/lineage audits.')}</div>
        <div style={{ marginTop: 6 }}>
          <Button type="button" variant="outline" size="xs" onClick={() => onCommit(buildDirectManipDemoDoc(), true)}>
            {trKernelQa(t, 'kernelQa.common.loadDemo', 'Load Direct Manipulation demo', { name: 'Direct Manipulation' })}
          </Button>
        </div>
      </div>
    );
  }

  const apply = (next: StudioDirectManipConfig) => {
    setAudit(null);
    onCommit(buildDirectManipDemoDoc(next), true);
  };

  return (
    <div className="part-summary" data-direct-manip-panel="true">
      <div className="card-title">
        <span>{trKernelQa(t, 'kernelQa.directManip.title', 'DIRECT MANIPULATION')}</span>
      </div>

      <div className="kv">{trKernelQa(t, 'kernelQa.common.scene', 'Scene')} <b>{readout.label}</b></div>
      <div className="kv">Classification <b>{readout.classification}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.status', 'Status')} <b>{readout.qualified ? trKernelQa(t, 'kernelQa.common.qualified', 'QUALIFIED') : trKernelQa(t, 'kernelQa.common.check', 'CHECK')}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.volume', 'Measured Volume')} <b>{`${readout.measuredVolumeMM3.toFixed(3)} mm³`}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.oracle', 'Analytic Oracle')} <b>{`${readout.expectedVolumeMM3.toFixed(3)} mm³ (err ${readout.volumeErrorMM3.toExponential(1)})`}</b></div>
      {readout.sharedCornerXY && (
        <div className="kv">
          Shared XY Corner <b>{`(${readout.sharedCornerXY[0].toFixed(2)}, ${readout.sharedCornerXY[1].toFixed(2)}) mm`}</b>
        </div>
      )}
      <div className="kv">
        Strict / Pcurves / Lineage <b>{`${readout.strictValid ? 'VALID' : 'ERR'} · ${readout.allCoedgesHavePcurves ? 'OK' : 'MISS'} · ${readout.hasLineage ? 'OK' : 'MISS'}`}</b>
      </div>
      <div className="kv">
        Kernel Battery <b>{`${readout.kernelReport.cases.filter(c => c.passed).length}/${readout.kernelReport.cases.length} PASS · 4 Holds Active`}</b>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'oblique-prism-reextend' && config.mode === 'normal-offset' && config.distanceMM === 1 ? ' active' : '')}
          onClick={() => apply({ scene: 'oblique-prism-reextend', mode: 'normal-offset', distanceMM: 1 })}
        >
          Prism +1 mm
        </button>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'oblique-prism-reextend' && config.mode === 'normal-offset' && config.distanceMM === -1 ? ' active' : '')}
          onClick={() => apply({ scene: 'oblique-prism-reextend', mode: 'normal-offset', distanceMM: -1 })}
        >
          Prism −1 mm
        </button>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'oblique-prism-reextend' && config.mode === 'rigid-move' ? ' active' : '')}
          onClick={() => apply({ scene: 'oblique-prism-reextend', mode: 'rigid-move', distanceMM: 0 })}
        >
          Prism Rigid
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'block-adjacent-offset' && config.mode === 'normal-offset' && config.distanceMM === 2 ? ' active' : '')}
          onClick={() => apply({ scene: 'block-adjacent-offset', mode: 'normal-offset', distanceMM: 2 })}
        >
          Block +2 mm
        </button>
        <button
          type="button"
          className={'ghost small' + (config.scene === 'block-adjacent-offset' && config.mode === 'rigid-move' ? ' active' : '')}
          onClick={() => apply({ scene: 'block-adjacent-offset', mode: 'rigid-move', distanceMM: 0 })}
        >
          Block Rigid
        </button>
        <Button
          type="button"
          variant="outline" size="xs"
          onClick={() => {
            const beforeJson = JSON.stringify(doc);
            const res = runStudioDirectManipAudit(doc);
            const verifiedIntact = res.docPreserved && verifyKernelProbeDocIntact(beforeJson, doc, sandboxIsolated, isOriginDocIntact);
            setAudit({ ...res, verifiedIntact });
          }}
        >
          {trKernelQa(t, 'kernelQa.directManip.probeBtn', 'Test Collapse & Holds')}
        </Button>
      </div>

      {audit && (
        <div
          style={{ marginTop: 6, padding: '4px 6px', borderRadius: 4, background: 'rgba(245,158,11,0.12)', fontSize: 11 }}
          data-direct-manip-audit="true"
        >
          {formatProbeSummaryDocIntact(audit.summary, audit.verifiedIntact, t)}
        </div>
      )}
    </div>
  );
}
