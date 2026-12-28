import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  REVERSE_SCAN_PRESETS,
  buildReverseEngineeringStudioDoc,
  evaluateReverseScanPresetLive,
  runReverseEngineeringStressSuite,
  type ReverseEngineeringStressReport,
  type ReverseScanPreset,
} from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { DockTab, DockTabs } from '@/components/ui/inspector';
import { HybridReverseEngSection } from './HybridReverseEngSection';
import { MeshRepairQemSection } from './MeshRepairQemSection';
import { PointCloudSectionFitSection } from './PointCloudSectionFitSection';
import { ProfileSimilaritySection } from './ProfileSimilaritySection';
import { RansacScanFitSection } from './RansacScanFitSection';
import { CmmInspectionSection } from './CmmInspectionSection';

export interface ReverseEngineeringLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

type ReverseEngTab = 'point-cloud' | 'hybrid-mesh' | 'similarity' | 'repair';

export function ReverseEngineeringLabPanel({
  doc,
  onCommit,
}: ReverseEngineeringLabPanelProps) {
  const t = useStudioT();
  const [tab, setTab] = useState<ReverseEngTab>('hybrid-mesh');
  const [scanSubMode, setScanSubMode] = useState<'scan-brep' | 'octree-section' | 'ransac-fit' | 'cmm-5axis'>('scan-brep');
  const [preset, setPreset] = useState<ReverseScanPreset>(REVERSE_SCAN_PRESETS[0]);
  const [audit, setAudit] = useState<ReverseEngineeringStressReport | null>(null);

  const live = useMemo(() => evaluateReverseScanPresetLive(preset), [preset]);
  const svgUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(live.heatmapSvg)}`,
    [live.heatmapSvg],
  );
  const r = live.reconstruction;

  const selectPreset = (next: ReverseScanPreset) => {
    setPreset(next);
    onCommit(buildReverseEngineeringStudioDoc(next), true);
  };

  const runSuite = () => {
    const res = runReverseEngineeringStressSuite();
    setAudit(res);
    onCommit(buildReverseEngineeringStudioDoc(preset), true);
  };

  return (
    <div className="flex flex-col gap-2.5" data-reverse-engineering-lab-panel="true">
      <DockTabs>
        <DockTab
          active={tab === 'hybrid-mesh'}
          onClick={() => setTab('hybrid-mesh')}
          cadTabId="reverse-hybrid-mesh"
        >
          {t('labPanel.reverse.tabMesh')}
        </DockTab>
        <DockTab
          active={tab === 'point-cloud'}
          onClick={() => setTab('point-cloud')}
          cadTabId="reverse-point-cloud"
        >
          {t('labPanel.reverse.tabScan')}
        </DockTab>
        <DockTab
          active={tab === 'similarity'}
          onClick={() => setTab('similarity')}
          cadTabId="reverse-similarity"
        >
          {t('labPanel.reverse.tabSim')}
        </DockTab>
        <DockTab
          active={tab === 'repair'}
          onClick={() => setTab('repair')}
          cadTabId="reverse-repair"
        >
          {t('labPanel.reverse.tabRepair')}
        </DockTab>
      </DockTabs>

      {tab === 'hybrid-mesh' ? (
        <HybridReverseEngSection doc={doc} onCommit={onCommit} />
      ) : tab === 'similarity' ? (
        <ProfileSimilaritySection />
      ) : tab === 'repair' ? (
        <MeshRepairQemSection doc={doc} onCommit={onCommit} />
      ) : (
        <div className="flex flex-col gap-1.5" data-reverse-point-cloud-panel="true">
          <div className="grid grid-cols-4 gap-1">
            <Button
              type="button"
              size="xs"
              variant={scanSubMode === 'scan-brep' ? 'secondary' : 'outline'}
              onClick={() => setScanSubMode('scan-brep')}
              data-cad-tab="scan-sub-brep"
            >
              B-Rep
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scanSubMode === 'octree-section' ? 'secondary' : 'outline'}
              onClick={() => setScanSubMode('octree-section')}
              data-cad-tab="scan-sub-octree"
            >
              Octree
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scanSubMode === 'ransac-fit' ? 'secondary' : 'outline'}
              onClick={() => setScanSubMode('ransac-fit')}
              data-cad-tab="scan-sub-ransac"
            >
              RANSAC
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scanSubMode === 'cmm-5axis' ? 'secondary' : 'outline'}
              onClick={() => setScanSubMode('cmm-5axis')}
              data-cad-tab="scan-sub-cmm"
            >
              CMM
            </Button>
          </div>
          {scanSubMode === 'octree-section' ? (
            <PointCloudSectionFitSection doc={doc} />
          ) : scanSubMode === 'ransac-fit' ? (
            <RansacScanFitSection />
          ) : scanSubMode === 'cmm-5axis' ? (
            <CmmInspectionSection />
          ) : (
          <>
          <div className="block-title mb-0">
            {t('labPanel.reverse.title')}
          </div>

          <div className="kv">
            <span className="k">{t('labPanel.reverse.scanCloud')}</span>
            <span className="v">
              {t('labPanel.reverse.scanCloudValue', {
                million: (r.pointCount / 1e6).toFixed(2),
                ms: r.elapsedMs,
                outliers: r.outlierCount.toLocaleString(),
              })}
            </span>
          </div>
          <div className="kv">
            <span className="k">{t('labPanel.reverse.fittedBrep')}</span>
            <span className="v">
              {t('labPanel.reverse.fittedBrepValue', {
                status: r.brepCheck.valid ? t('labPanel.common.valid') : t('labPanel.common.invalid'),
                outer: r.outerCylinder.radiusMM.toFixed(2),
                bore: r.innerBoreCylinder.radiusMM.toFixed(2),
                bolts: r.boltHoles.length,
              })}
            </span>
          </div>
          <div className="kv">
            <span className="k">{t('labPanel.reverse.deviation')}</span>
            <span className="v">
              {t('labPanel.reverse.deviationValue', {
                rms: r.rmsDeviationMM.toFixed(4),
                pct: (r.inToleranceRatio * 100).toFixed(1),
                tol: r.toleranceMM,
              })}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {REVERSE_SCAN_PRESETS.map(p => (
              <Button
                key={p.id}
                type="button"
                size="xs"
                variant={preset.id === p.id ? 'secondary' : 'outline'}
                onClick={() => selectPreset(p)}
              >
                {p.label}
              </Button>
            ))}
            <Button type="button" size="xs" variant="default" onClick={runSuite}>
              {t('labPanel.reverse.runSuite')}
            </Button>
          </div>

          <div className="overflow-hidden rounded-md border border-[var(--line-soft)] bg-[#0f172a]">
            <img
              src={svgUri}
              alt={t('labPanel.reverse.svgAlt', { label: preset.label })}
              className="block w-full"
            />
          </div>

          {audit && (
            <div className="kv">
              <span className="k">{t('labPanel.reverse.audit')}</span>
              <span className="v">
                {audit.qualified ? t('labPanel.common.qualified') : t('labPanel.common.failed')} · {audit.summary}
              </span>
            </div>
          )}
          </>
          )}
        </div>
      )}
    </div>
  );
}
