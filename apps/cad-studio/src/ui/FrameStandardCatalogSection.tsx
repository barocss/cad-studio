import { useMemo, useState } from 'react';
import { listStandardSectionCodes, type StandardSectionCatalogId } from '@barocss/cad-frames';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PanelCard, StatusBanner } from '@/components/ui/panel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  buildStandardWeldmentCutListCsv,
  EMPTY_ROWS,
  evaluateStandardFrameProfile,
  extractSceneFrameMembers,
  FRAME_CATALOG_OPTIONS,
  type EvaluatedStandardProfile,
  type WeldmentCutListDraftRow,
} from './frameStandardCatalogHelpers';
export {
  buildStandardWeldmentCutListCsv,
  evaluateStandardFrameProfile,
  extractSceneFrameMembers,
  FRAME_CATALOG_OPTIONS,
  type EvaluatedStandardProfile,
  type WeldmentCutListDraftRow,
};

export interface FrameStandardCatalogSectionProps {
  readonly doc?: StudioDoc | null;
  readonly bodies?: readonly BodyResult[] | null;
  readonly onInsertStructuralMember?: () => void;
}

export function FrameStandardCatalogSection({
  doc,
  bodies,
  onInsertStructuralMember,
}: FrameStandardCatalogSectionProps = {}) {
  const t = useStudioT();
  const [catalog, setCatalog] = useState<StandardSectionCatalogId>('en-ipe');
  const codes = useMemo(() => listStandardSectionCodes(catalog), [catalog]);
  const [selectedCode, setSelectedCode] = useState<string>(() => listStandardSectionCodes('en-ipe')[0] ?? 'IPE120');
  const [memberLengthMm, setMemberLengthMm] = useState<number>(1000);
  const [memberQty, setMemberQty] = useState<number>(2);
  const [endCut, setEndCut] = useState<'square' | 'mitre-45'>('square');
  const [manualRows, setManualRows] = useState<readonly WeldmentCutListDraftRow[]>(EMPTY_ROWS);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const sceneRows = useMemo(() => extractSceneFrameMembers(doc, bodies), [doc, bodies]);
  const rows = useMemo<readonly WeldmentCutListDraftRow[]>(
    () => (sceneRows.length > 0 ? [...sceneRows, ...manualRows] : manualRows),
    [sceneRows, manualRows],
  );

  const totalCatalogCount = useMemo(() => listStandardSectionCodes().length, []);
  const activeCode = codes.includes(selectedCode) ? selectedCode : (codes[0] ?? '');
  const evaluated = useMemo(() => (activeCode ? evaluateStandardFrameProfile(activeCode) : null), [activeCode]);
  const summary = useMemo(() => buildStandardWeldmentCutListCsv(rows), [rows]);

  const handleCatalogChange = (next: StandardSectionCatalogId) => {
    setCatalog(next);
    const nextCodes = listStandardSectionCodes(next);
    if (nextCodes.length > 0) setSelectedCode(nextCodes[0]);
  };

  const handleAddMember = () => {
    if (!activeCode) return;
    setManualRows(prev => [
      ...prev,
      {
        id: `m${Date.now()}`,
        code: activeCode,
        lengthMm: Math.max(10, memberLengthMm),
        quantity: Math.max(1, Math.round(memberQty)),
        endCut,
        source: 'manual',
      },
    ]);
    setExportStatus(null);
  };

  const handleExportCsv = () => {
    const blob = new Blob([summary.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'barocss-weldment-cutlist.csv';
    link.click();
    URL.revokeObjectURL(url);
    setExportStatus(`Exported ${summary.itemCount} members (${(summary.totalLengthMm / 1000).toFixed(2)} m · ${summary.totalMassKg.toFixed(2)} kg)`);
  };

  return (
    <PanelCard
      className="mt-2 flex flex-col gap-2"
      data-frame-standard-catalog="true"
      aria-label="EN and AISC Structural Profile Catalog"
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-foreground">
          EN / AISC Structural Profiles
        </span>
        <Badge variant="secondary" className="font-mono text-[9.5px]" data-frame-profile-count={totalCatalogCount}>
          {totalCatalogCount} profiles
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-1.5 text-xs">
        <label className="flex flex-col gap-0.5">
          <span className="text-[10.5px] text-muted-foreground">Standard Series</span>
          <Select
            value={catalog}
            onValueChange={v => handleCatalogChange(v as StandardSectionCatalogId)}
          >
            <SelectTrigger aria-label="Structural frame standard series" data-frame-catalog-select="true" className="h-7 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FRAME_CATALOG_OPTIONS.map(opt => (
                <SelectItem key={opt.id} value={opt.id} className="text-xs">{opt.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[10.5px] text-muted-foreground">Profile Designation</span>
          <Select
            value={activeCode}
            onValueChange={v => setSelectedCode(v)}
          >
            <SelectTrigger aria-label="Structural frame profile designation" data-frame-profile-select="true" className="h-7 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {codes.map(code => (
                <SelectItem key={code} value={code} className="text-xs">{code}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      {evaluated && (
        <div
          className="grid grid-cols-2 gap-1 rounded border border-border/60 bg-background/60 p-2 font-mono text-[10.5px]"
          data-frame-profile-metrics="true"
        >
          <span className="text-muted-foreground">Bounds</span>
          <span className="text-right text-foreground">{evaluated.widthMm.toFixed(1)} × {evaluated.heightMm.toFixed(1)} mm</span>
          <span className="text-muted-foreground">Section Area</span>
          <span className="text-right text-foreground">{evaluated.areaMm2.toFixed(0)} mm²</span>
          <span className="text-muted-foreground">Perimeter</span>
          <span className="text-right text-foreground">{evaluated.perimeterMm.toFixed(1)} mm</span>
          <span className="text-muted-foreground">Linear Mass</span>
          <span className="text-right text-foreground">{evaluated.linearMassKgPerM.toFixed(2)} kg/m</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5 text-xs">
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">Length (mm)</span>
          <Input
            type="number"
            aria-label="Cut-list member length mm"
            min={10}
            step={50}
            className="h-7 text-xs"
            value={memberLengthMm}
            onChange={e => setMemberLengthMm(Math.max(10, Number(e.target.value) || 100))}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">Qty</span>
          <Input
            type="number"
            aria-label="Cut-list member quantity"
            min={1}
            step={1}
            className="h-7 text-xs"
            value={memberQty}
            onChange={e => setMemberQty(Math.max(1, Math.round(Number(e.target.value) || 1)))}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">End Cut</span>
          <Select
            value={endCut}
            onValueChange={v => setEndCut(v === 'mitre-45' ? 'mitre-45' : 'square')}
          >
            <SelectTrigger aria-label="Cut-list end cut type" className="h-7 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="square" className="text-xs">Square</SelectItem>
              <SelectItem value="mitre-45" className="text-xs">Mitre 45°</SelectItem>
            </SelectContent>
          </Select>
        </label>
      </div>

      <div className="flex items-center justify-between gap-1.5">
        <Button type="button" size="xs" variant="outline" data-frame-add-member="true" onClick={handleAddMember}>
          + Add Estimate
        </Button>
        <Button
          type="button"
          size="xs"
          variant="default"
          data-frame-export-csv="true"
          disabled={rows.length === 0}
          onClick={handleExportCsv}
        >
          Export Cut-List CSV
        </Button>
      </div>

      <div className="flex flex-col gap-1.5 border-t border-border/50 pt-1.5 text-[10.5px]" data-frame-bom-section="true">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span>{t('frame.bom.title', { count: summary.itemCount })}</span>
            {sceneRows.length > 0 && (
              <Badge variant="secondary" className="text-[9px]" data-frame-scene-bound="true">
                {t('frame.bom.liveScene')}
              </Badge>
            )}
          </span>
          <span className="font-mono text-foreground">
            {(summary.totalLengthMm / 1000).toFixed(2)} m · {summary.totalMassKg.toFixed(1)} kg
          </span>
        </div>

        {rows.length === 0 ? (
          <div
            className="flex flex-col gap-1.5 rounded border border-dashed border-border/70 bg-muted/15 p-2.5 text-center"
            data-frame-empty-state="true"
          >
            <span className="text-[11px] font-medium text-foreground">
              {t('frame.bom.emptyTitle')}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {t('frame.bom.emptyHint')}
            </span>
            {onInsertStructuralMember && (
              <Button
                type="button"
                size="xs"
                variant="default"
                className="mx-auto mt-0.5"
                data-frame-insert-member-cta="true"
                onClick={onInsertStructuralMember}
              >
                + Insert Structural Member
              </Button>
            )}
          </div>
        ) : (
          rows.map(row => (
            <div key={row.id} className="flex items-center justify-between gap-1 rounded bg-muted/20 px-1.5 py-0.5 font-mono text-[10px]">
              <span>
                {row.quantity}× {row.code}
                {row.source === 'scene' ? ' · 3D' : ''}
              </span>
              <span className="text-muted-foreground">{row.lengthMm} mm · {row.endCut}</span>
              {row.source !== 'scene' && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={`Remove ${row.code}`}
                  onClick={() => setManualRows(prev => prev.filter(r => r.id !== row.id))}
                >
                  ×
                </Button>
              )}
            </div>
          ))
        )}
      </div>

      {exportStatus && <StatusBanner tone="ok">{exportStatus}</StatusBanner>}
    </PanelCard>
  );
}
