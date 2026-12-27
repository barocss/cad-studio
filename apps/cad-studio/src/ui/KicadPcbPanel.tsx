import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { KicadDrillSelectionOptions } from '@barocss/cad-interop/kicad-pcb';
import {
  reloadKicadPcbDocumentAsync,
  reloadKicadPcbInstance,
  setKicadPcbLayerVisibility,
  setKicadPcbXRay,
  updateKicadPcbDrills,
  type PcbEnclosureFitReport,
} from '@barocss/cad-model/assembly';
import type { KicadPcbDocState, StudioDoc } from '@barocss/cad-model/doc';
import {
  DEFAULT_AUTO_ENCLOSURE_PARAMS,
  attachKicadKeepoutsAndGroundInstances,
  buildAutoEnclosureDocForPcb,
  buildAutoEnclosureFromPcb,
  hasAutoEnclosureSolid,
  readAutoEnclosureParamsFromDoc,
  runPcbEnclosureFitCheckForDoc,
  summarizeFitReportClearanceMM,
  updatePcbComponentHeight,
} from '../app/pcbEnclosureActions';
import type { StudioNotice } from '../app/studioNotice';
import { useStudioT } from '../i18n/StudioLocaleContext';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
interface Props {
  doc: StudioDoc;
  selectedInstanceIds?: readonly string[];
  onVisualChange(next: StudioDoc): void;
  onModelCommit(next: StudioDoc): boolean | void;
  onNotice(notice: StudioNotice): void;
}

function rgbCss(rgb: readonly [number, number, number]): string {
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

/**
 * Inspector card for linked KiCad PCB documents & placed PCB sub-assemblies:
 * layer stackup visibility, Inner Copper X-Ray, selective drills, and linked `.kicad_pcb` reload.
 */
export function KicadPcbPanel({ doc, selectedInstanceIds, onVisualChange, onModelCommit, onNotice }: Props) {
  const t = useStudioT();
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedPcbInst = (doc.instances ?? []).find(
    inst => inst.doc.pcb && (!selectedInstanceIds?.length || selectedInstanceIds.includes(inst.id)),
  );
  const targetInst = !doc.pcb ? selectedPcbInst : undefined;
  const pcb: KicadPcbDocState | undefined = doc.pcb ?? targetInst?.doc.pcb;
  const targetDoc = targetInst ? targetInst.doc : doc;
  const savedEncParams = readAutoEnclosureParamsFromDoc(targetDoc);

  const [busy, setBusy] = useState(false);
  const [reloadSummary, setReloadSummary] = useState<string | null>(null);
  const [wallMM, setWallMM] = useState(savedEncParams?.wallThicknessMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.wallThicknessMM);
  const [boardClearanceMM, setBoardClearanceMM] = useState(savedEncParams?.boardClearanceMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.boardClearanceMM);
  const [standoffMM, setStandoffMM] = useState(savedEncParams?.standoffHeightMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.standoffHeightMM);
  const [lidClearanceMM, setLidClearanceMM] = useState(savedEncParams?.lidClearanceMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.lidClearanceMM);
  const [fitReport, setFitReport] = useState<PcbEnclosureFitReport | null>(null);

  const savedWall = savedEncParams?.wallThicknessMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.wallThicknessMM;
  const savedBoardClr = savedEncParams?.boardClearanceMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.boardClearanceMM;
  const savedStandoff = savedEncParams?.standoffHeightMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.standoffHeightMM;
  const savedLidClr = savedEncParams?.lidClearanceMM ?? DEFAULT_AUTO_ENCLOSURE_PARAMS.lidClearanceMM;
  const pcbBoardKey = pcb ? `${pcb.titleBlock.title || pcb.fileName}` : '';
  // Re-sync enclosure parameter inputs whenever Undo/Redo or doc switch changes saved node values (#2056).
  useEffect(() => {
    setWallMM(savedWall);
    setBoardClearanceMM(savedBoardClr);
    setStandoffMM(savedStandoff);
    setLidClearanceMM(savedLidClr);
  }, [savedWall, savedBoardClr, savedStandoff, savedLidClr, pcbBoardKey]);

  if (!pcb) return null;

  const hasEnclosure = hasAutoEnclosureSolid(targetDoc);
  const keepoutCount = targetDoc.references?.keepouts.length ?? 0;
  const castCount = pcb.holes.filter(h => h.castellated).length;
  const activeHoleCount = pcb.holes.filter(h => h.selected).length;
  const sizeX = Math.round((pcb.boardBoundsMM.max[0] - pcb.boardBoundsMM.min[0]) * 10) / 10;
  const sizeY = Math.round((pcb.boardBoundsMM.max[1] - pcb.boardBoundsMM.min[1]) * 10) / 10;

  const applyTargetUpdate = (nextTarget: StudioDoc, structural: boolean): boolean => {
    if (targetInst) {
      const nextInstances = (doc.instances ?? []).map(i =>
        i.id === targetInst.id ? { ...i, doc: nextTarget } : i,
      );
      const nextOuter: StudioDoc = { ...doc, instances: nextInstances };
      if (structural) return onModelCommit(nextOuter) !== false;
      onVisualChange(nextOuter);
      return true;
    } else {
      if (structural) return onModelCommit(nextTarget) !== false;
      onVisualChange(nextTarget);
      return true;
    }
  };

  const handleToggleLayer = (layerName: string, visible: boolean) => {
    applyTargetUpdate(setKicadPcbLayerVisibility(targetDoc, layerName, visible), false);
  };

  const handleToggleXRay = () => {
    applyTargetUpdate(setKicadPcbXRay(targetDoc, !pcb.xRaySubstrate), false);
  };

  const handleToggleDrill = (patch: Partial<KicadDrillSelectionOptions>) => {
    try {
      const nextDrills: KicadDrillSelectionOptions = { ...pcb.drills, ...patch };
      const report = updateKicadPcbDrills(targetDoc, nextDrills);
      applyTargetUpdate(report.doc, true);
      onNotice({
        title: 'PCB drills updated',
        hint: `${report.doc.pcb?.holes.filter(h => h.selected).length ?? 0} active holes/cutouts in board solid.`,
        detail: '',
      });
    } catch (err) {
      onNotice({
        title: 'Could not update PCB drills',
        hint: err instanceof Error ? err.message : String(err),
        detail: '',
      });
    }
  };

  const handleReloadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const updatedSource = await file.text();
      if (targetInst) {
        const report = reloadKicadPcbInstance(doc, targetInst.id, updatedSource, { fileName: file.name });
        onModelCommit(report.assemblyDoc);
        const msg = `${file.name}: +${report.holes.added.length} / ~${report.holes.moved.length} moved holes, ${report.preservedReferences.length} refs preserved`;
        setReloadSummary(msg);
        onNotice({ title: 'Linked KiCad PCB reloaded', hint: msg, detail: '' });
      } else {
        const report = await reloadKicadPcbDocumentAsync(doc, updatedSource, { fileName: file.name });
        onModelCommit(attachKicadKeepoutsAndGroundInstances(report.doc, updatedSource));
        const revMsg = report.revisionTo && report.revisionTo !== report.revisionFrom
          ? `Rev ${report.revisionFrom ?? '?'} → ${report.revisionTo} · `
          : '';
        const msg = `${revMsg}+${report.holes.added.length} / ~${report.holes.moved.length} moved holes · ${report.preservedReferences.length} refs preserved`;
        setReloadSummary(msg);
        onNotice({ title: `Reloaded ${file.name}`, hint: msg, detail: '' });
      }
    } catch (err) {
      onNotice({
        title: 'PCB linked reload failed',
        hint: err instanceof Error ? err.message : String(err),
        detail: '',
      });
    } finally {
      setBusy(false);
    }
  };

  const copperLayers = pcb.layers.filter(l => l.kind === 'copper');
  const otherLayers = pcb.layers.filter(l => l.kind !== 'copper');

  const handleGenerateAutoEnclosure = () => {
    try {
      const draft = buildAutoEnclosureDocForPcb(targetDoc, {
        wallThicknessMM: wallMM,
        boardClearanceMM,
        standoffHeightMM: standoffMM,
        lidClearanceMM,
      });
      const report = runPcbEnclosureFitCheckForDoc(draft.doc, draft.fitSpec);
      setFitReport(report);
      if (!applyTargetUpdate(draft.doc, true)) return;
      const minClr = summarizeFitReportClearanceMM(report);
      const clrText = minClr !== null ? ` · min ${minClr.toFixed(2)} mm` : '';
      onNotice({
        title: t('ecad.enclosure.generatedTitle'),
        hint: t('ecad.enclosure.generatedHint', {
          standoffs: draft.standoffs.length,
          cutouts: draft.cutouts.length,
          status: `${report.fitStatus.toUpperCase()}${clrText}`,
        }),
        detail: '',
      });
    } catch (err) {
      onNotice({
        title: t('ecad.enclosure.failedTitle'),
        hint: err instanceof Error ? err.message : String(err),
        detail: '',
      });
    }
  };

  const handleRunFitCheck = () => {
    try {
      const spec = buildAutoEnclosureFromPcb(pcb, {
        wallThicknessMM: wallMM,
        boardClearanceMM,
        standoffHeightMM: standoffMM,
        lidClearanceMM,
      }).fitSpec;
      const report = runPcbEnclosureFitCheckForDoc(targetDoc, spec);
      setFitReport(report);
      const minClr = summarizeFitReportClearanceMM(report);
      const clrText = minClr !== null ? ` · min ${minClr.toFixed(2)} mm` : '';
      onNotice({
        title: t('ecad.fitCheck.title'),
        hint: t('ecad.fitCheck.summaryHint', {
          status: `${report.fitStatus.toUpperCase()}${clrText}`,
          holes: report.mountingHoles.length,
          ports: report.connectorPorts.length,
        }),
        detail: '',
      });
    } catch (err) {
      onNotice({
        title: t('ecad.fitCheck.failedTitle'),
        hint: err instanceof Error ? err.message : String(err),
        detail: '',
      });
    }
  };

  const handleComponentHeightChange = (refdes: string, nextH: number) => {
    if (!Number.isFinite(nextH) || nextH <= 0.1) return;
    const updated = updatePcbComponentHeight(targetDoc, refdes, nextH);
    applyTargetUpdate(updated, true);
  };

  return (
    <section className="card" data-testid="kicad-pcb-panel" data-focus-scope="inspector" style={{ display: 'grid', gap: 8 }}>
      <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>KiCad PCB · {pcb.titleBlock.title || pcb.fileName}</span>
        {pcb.titleBlock.revision && (
          <span className="pill" data-testid="pcb-revision-badge">REV {pcb.titleBlock.revision}</span>
        )}
      </div>

      <div className="kv"><span>Board</span><b>{sizeX} × {sizeY} × {pcb.thicknessMM} mm</b></div>
      <div className="kv"><span>Drills / Cutouts</span><b>{activeHoleCount} active · {castCount} castellated</b></div>
      <div className="kv"><span>Components</span><b>{pcb.components.length} placed</b></div>
      {keepoutCount > 0 && (
        <div className="kv" data-testid="pcb-keepout-summary">
          <span>{t('ecad.enclosure.keepoutsLabel')}</span>
          <b>{t('ecad.enclosure.keepoutsCount', { count: keepoutCount })}</b>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={pcb.xRaySubstrate ? 'primary small' : 'ghost small'}
          data-testid="pcb-xray-toggle"
          aria-label="Toggle inner copper X-ray substrate"
          aria-pressed={!!pcb.xRaySubstrate}
          onClick={handleToggleXRay}
        >
          {pcb.xRaySubstrate ? 'X-Ray Inner Cu: On' : 'X-Ray Inner Cu'}
        </button>
        <Button
          type="button"
          variant="outline" size="xs"
          data-testid="pcb-reload-button"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          {busy ? 'Reloading…' : 'Reload .kicad_pcb…'}
        </Button>
        <input
          ref={fileInput}
          data-testid="pcb-reload-input"
          type="file"
          accept=".kicad_pcb"
          hidden
          onChange={e => { void handleReloadFile(e); }}
        />
      </div>

      {reloadSummary && (
        <div className="muted" data-testid="pcb-reload-summary" style={{ fontSize: 11 }}>
          {reloadSummary}
        </div>
      )}

      <div style={{ display: 'grid', gap: 4 }}>
        <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Copper Stackup Layers</div>
        {copperLayers.map(layer => (
          <label
            key={layer.name}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 12, cursor: 'pointer' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                data-testid={`pcb-layer-${layer.name}`}
                checked={layer.visible}
                onChange={e => handleToggleLayer(layer.name, e.target.checked)}
              />
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  backgroundColor: rgbCss(layer.color),
                  border: '1px solid rgba(255,255,255,0.28)',
                  display: 'inline-block',
                }}
              />
              <span>{layer.name}</span>
            </span>
            <span className="muted" style={{ fontSize: 11 }}>z {layer.zMM.toFixed(2)}mm</span>
          </label>
        ))}

        {otherLayers.length > 0 && (
          <>
            <div className="muted" style={{ fontSize: 11, fontWeight: 600, marginTop: 4 }}>Technical & Outline Layers</div>
            {otherLayers.map(layer => (
              <label
                key={layer.name}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 12, cursor: 'pointer' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    data-testid={`pcb-layer-${layer.name}`}
                    checked={layer.visible}
                    onChange={e => handleToggleLayer(layer.name, e.target.checked)}
                  />
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 2,
                      backgroundColor: rgbCss(layer.color),
                      border: '1px solid rgba(255,255,255,0.28)',
                      display: 'inline-block',
                    }}
                  />
                  <span>{layer.name}</span>
                </span>
                <span className="muted" style={{ fontSize: 11 }}>{layer.kind}</span>
              </label>
            ))}
          </>
        )}
      </div>

      <div style={{ display: 'grid', gap: 4 }}>
        <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Selectable 3D Drills</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
          <input
            type="checkbox"
            data-testid="pcb-drill-thru"
            checked={pcb.drills.includeThruHoles !== false}
            onChange={e => handleToggleDrill({ includeThruHoles: e.target.checked })}
          />
          <span>Plated Thru-Hole Pads</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
          <input
            type="checkbox"
            data-testid="pcb-drill-npth"
            checked={pcb.drills.includeNpThruHoles !== false}
            onChange={e => handleToggleDrill({ includeNpThruHoles: e.target.checked })}
          />
          <span>Mounting Holes (NPTH)</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
          <input
            type="checkbox"
            data-testid="pcb-drill-cast"
            checked={pcb.drills.includeCastellations !== false}
            onChange={e => handleToggleDrill({ includeCastellations: e.target.checked })}
          />
          <span>Castellated Edge Half-Holes</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
          <input
            type="checkbox"
            data-testid="pcb-drill-vias"
            checked={pcb.drills.includeVias === true}
            onChange={e => handleToggleDrill({ includeVias: e.target.checked })}
          />
          <span>Stitching Vias</span>
        </label>
      </div>

      {pcb.components.length > 0 && (
        <div style={{ display: 'grid', gap: 4 }} data-testid="pcb-components-height-section">
          <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>{t('ecad.pcb.componentsHeightTitle')}</div>
          {pcb.components.slice(0, 12).map(comp => (
            <label
              key={comp.id}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 12 }}
            >
              <span className="truncate font-mono" title={`${comp.refdes} ${comp.value || comp.footprint}`}>
                {comp.refdes} {comp.value || comp.footprint}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="number"
                  min={0.2}
                  max={200}
                  step={0.2}
                  aria-label={`${comp.refdes} ${t('ecad.pcb.heightMm')}`}
                  data-testid={`pcb-comp-height-${comp.refdes}`}
                  value={comp.heightMM}
                  onChange={e => handleComponentHeightChange(comp.refdes, Number(e.target.value))}
                  style={{ width: 58, fontSize: 11, textAlign: 'right' }}
                />
                <span className="muted" style={{ fontSize: 11 }}>mm</span>
              </span>
            </label>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gap: 6, borderTop: '1px solid var(--line-soft, rgba(255,255,255,0.1))', paddingTop: 8 }} data-testid="pcb-auto-enclosure-section">
        <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>{t('ecad.enclosure.sectionTitle')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
          <label style={{ display: 'grid', gap: 2, fontSize: 11 }}>
            <span className="muted">{t('ecad.enclosure.wallMm')}</span>
            <Input
              type="number"
              min={1}
              max={10}
              step={0.2}
              value={wallMM}
              onChange={e => setWallMM(Math.max(1, Number(e.target.value) || 2.4))}
              className="h-7 px-2 text-[11px]"
            />
          </label>
          <label style={{ display: 'grid', gap: 2, fontSize: 11 }}>
            <span className="muted">{t('ecad.enclosure.boardClearanceMm')}</span>
            <Input
              type="number"
              min={0.2}
              max={20}
              step={0.2}
              value={boardClearanceMM}
              onChange={e => setBoardClearanceMM(Math.max(0.2, Number(e.target.value) || 1.5))}
              className="h-7 px-2 text-[11px]"
            />
          </label>
          <label style={{ display: 'grid', gap: 2, fontSize: 11 }}>
            <span className="muted">{t('ecad.enclosure.standoffMm')}</span>
            <Input
              type="number"
              min={1}
              max={30}
              step={0.5}
              value={standoffMM}
              onChange={e => setStandoffMM(Math.max(1, Number(e.target.value) || 5))}
              className="h-7 px-2 text-[11px]"
            />
          </label>
          <label style={{ display: 'grid', gap: 2, fontSize: 11 }}>
            <span className="muted">{t('ecad.enclosure.lidClearanceMm')}</span>
            <Input
              type="number"
              min={0.5}
              max={30}
              step={0.5}
              value={lidClearanceMM}
              onChange={e => setLidClearanceMM(Math.max(0.5, Number(e.target.value) || 3))}
              className="h-7 px-2 text-[11px]"
            />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="default"
            size="xs"
            data-testid="pcb-auto-enclosure-btn"
            onClick={handleGenerateAutoEnclosure}
          >
            {hasEnclosure ? t('ecad.enclosure.updateCta') : t('ecad.enclosure.generateCta')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            data-testid="pcb-fit-check-btn"
            onClick={handleRunFitCheck}
          >
            {t('ecad.fitCheck.runCta')}
          </Button>
        </div>
        {fitReport && (
          <div className="muted" data-testid="pcb-fit-check-summary" style={{ fontSize: 11 }}>
            {t('ecad.fitCheck.resultBadge', {
              status: fitReport.fitStatus.toUpperCase(),
              holes: fitReport.mountingHoles.length,
              ports: fitReport.connectorPorts.length,
              interferences: fitReport.summary.clashes,
            })}
          </div>
        )}
      </div>
    </section>
  );
}
