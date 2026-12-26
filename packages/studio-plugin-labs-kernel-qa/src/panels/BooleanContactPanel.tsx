import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  buildBooleanContactDemoDoc,
  qualifyStudioBooleanContactDoc,
  readBooleanContactDemoConfig,
  runShellTangentRefusalProbe,
  type BooleanContactSceneKind,
  type StudioTangentRefusalCheck,
} from '@barocss/cad-model/app';

import { Button } from '@barocss/studio-ui/button';
import type { KernelQaTranslateFn } from '../index';
import { formatDocIntactLabel, trKernelQa, verifyKernelProbeDocIntact } from '../kernelLabDemos';

interface BooleanContactPanelProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean | void;
  readonly t?: KernelQaTranslateFn;
  readonly sandboxIsolated?: boolean;
  readonly isOriginDocIntact?: () => boolean;
}

/**
 * Interactive Boolean Contact, Commutativity & Mixed-Facet Qualification Panel (#798).
 * Shown when `doc.parameters.booleanContactDemo === 1`; lets users inspect mixed faceted/exact
 * cavities, closed-shell tangent controls & typed `#9` refusal preservation, operand-order
 * commutativity (`A op B` vs `B op A` fingerprint parity), and the 4-seed 800-case audit ledger.
 */
export function BooleanContactPanel({
  doc,
  onCommit,
  t,
  sandboxIsolated,
  isOriginDocIntact,
}: BooleanContactPanelProps) {
  const config = useMemo(() => readBooleanContactDemoConfig(doc), [doc]);
  const readout = useMemo(() => (config ? qualifyStudioBooleanContactDoc(doc) : null), [config, doc]);
  const [refusalProbe, setRefusalProbe] = useState<(StudioTangentRefusalCheck & { readonly verifiedIntact: boolean }) | null>(null);

  if (!config || !readout) {
    return (
      <div className="part-summary" data-boolean-contact-panel="true">
        <div className="card-title"><span>{trKernelQa(t, 'kernelQa.booleanContact.title', 'BOOLEAN CONTACT')}</span></div>
        <div className="muted small">{trKernelQa(t, 'kernelQa.booleanContact.desc', 'Load the Boolean Contact qualification fixture to inspect tangent/coplanar contact scenes and refusal probes.')}</div>
        <div style={{ marginTop: 6 }}>
          <Button type="button" variant="outline" size="xs" onClick={() => onCommit(buildBooleanContactDemoDoc(), true)}>
            {trKernelQa(t, 'kernelQa.common.loadDemo', 'Load Boolean Contact demo', { name: 'Boolean Contact' })}
          </Button>
        </div>
      </div>
    );
  }

  const switchScene = (scene: BooleanContactSceneKind, swapped = false) => {
    setRefusalProbe(null);
    onCommit(buildBooleanContactDemoDoc({ scene, swapped }), true);
  };

  const canSwap =
    config.scene === 'box-edge-sphere-tangent' || config.scene === 'mixed-contained-intersect';

  const L = readout.ledgerSummary;

  return (
    <div className="part-summary" data-boolean-contact-panel="true">
      <div className="card-title">
        <span>{trKernelQa(t, 'kernelQa.booleanContact.title', 'BOOLEAN CONTACT')}</span>
      </div>

      <div className="kv">{trKernelQa(t, 'kernelQa.common.scene', 'Scene')} <b>{readout.label}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.status', 'Status')} <b>{readout.qualified ? trKernelQa(t, 'kernelQa.common.qualified', 'QUALIFIED') : trKernelQa(t, 'kernelQa.common.check', 'CHECK')}</b></div>
      <div className="kv">Representation <b>{`${readout.representation} (expect ${readout.expectedRepresentation})`}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.volume', 'Measured Volume')} <b>{`${readout.measuredVolumeMM3.toFixed(4)} mm³`}</b></div>
      <div className="kv">{trKernelQa(t, 'kernelQa.common.oracle', 'Analytic Oracle')} <b>{`${readout.expectedVolumeMM3.toFixed(4)} mm³ (err ${readout.volumeErrorMM3.toExponential(1)})`}</b></div>
      <div className="kv">Fingerprint <b>{readout.fingerprint}</b></div>
      <div className="kv">4-Seed Fuzz (800) <b>{`${L.totalOk}/${L.totalCases} OK · ${L.totalRefused} routed · ${L.totalWrong} WRONG`}</b></div>
      <div className="kv">Commutativity <b>{`${L.commutativitySame}/${L.commutativityPairs} SAME · ${L.commutativityOneSided} ONE-SIDED`}</b></div>
      <div className="kv">
        Refusal Routing <b>Non-Manifold:32 · Solver:2 · Predicate:3</b>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
        {([
          ['mixed-faceted-cavity', 'Mixed Cavity'],
          ['shell-tangent-control', 'Shell Cut 0.99'],
          ['box-edge-sphere-tangent', 'Box-Edge Sphere'],
          ['mixed-contained-intersect', 'Mixed Intersect'],
        ] as readonly [BooleanContactSceneKind, string][]).map(([kind, title]) => (
          <button
            key={kind}
            type="button"
            className={'ghost small' + (config.scene === kind ? ' active' : '')}
            onClick={() => switchScene(kind, false)}
          >
            {title}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
        {canSwap && (
          <button
            type="button"
            className={'ghost small' + (config.swapped ? ' active' : '')}
            onClick={() => switchScene(config.scene, !config.swapped)}
          >
            {config.swapped ? 'Order: B op A' : 'Swap A ↔ B'}
          </button>
        )}
        <Button
          type="button"
          variant="outline" size="xs"
          onClick={() => {
            const beforeJson = JSON.stringify(doc);
            const res = runShellTangentRefusalProbe(doc);
            const verifiedIntact = res.docPreserved && verifyKernelProbeDocIntact(beforeJson, doc, sandboxIsolated, isOriginDocIntact);
            setRefusalProbe({ ...res, verifiedIntact });
          }}
        >
          {trKernelQa(t, 'kernelQa.booleanContact.probeBtn', 'Test Tangent Refusal (r=1.0)')}
        </Button>
      </div>

      {refusalProbe && (
        <div
          style={{ marginTop: 6, padding: '4px 6px', borderRadius: 4, background: 'rgba(245,158,11,0.12)', fontSize: 11 }}
          data-boolean-refusal-probe="true"
        >
          <div>
            <b>{refusalProbe.refused ? `Refused (${refusalProbe.disposition?.code})` : 'Unexpected pass'}</b>
            {' · '}
            {`Route ${refusalProbe.disposition?.ownerIssue ?? '?'} · ${formatDocIntactLabel(refusalProbe.verifiedIntact, t)}`}
          </div>
          {refusalProbe.disposition?.message && (
            <div style={{ opacity: 0.85, marginTop: 2 }}>{refusalProbe.disposition.message.slice(0, 120)}</div>
          )}
        </div>
      )}
    </div>
  );
}
