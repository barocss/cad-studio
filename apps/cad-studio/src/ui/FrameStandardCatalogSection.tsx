/**
 * 56 EN/AISC Structural Frames Profile Picker & Weldment Cut-List CSV Export
 * (`@barocss/cad-frames` + `./sections` + `./cutlist` + `./weldment`).
 *
 * Strictly built on `@barocss/studio-ui` primitives (0 raw HTML controls, 0 inline styles).
 */
import { useMemo, useState } from 'react';
import {
  listStandardSectionCodes,
  lookupStandardSection,
  type StandardSectionCatalogId,
} from '@barocss/cad-frames';
import { frameSection } from '@barocss/cad-frames/sections';
import { cutList, exportCutListCsv, type CutPiece } from '@barocss/cad-frames/cutlist';
import { loopArea, loopPerimeter } from '@barocss/cad-frames/weldment';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { PanelCard, StatusBanner } from '@/components/ui/panel';

export const FRAME_CATALOG_OPTIONS = Object.freeze([
  Object.freeze({ id: 'en-ipe' as StandardSectionCatalogId, label: 'EN 10365 IPE I-Beam' }),
  Object.freeze({ id: 'en-hea' as StandardSectionCatalogId, label: 'EN 10365 HEA H-Beam' }),
  Object.freeze({ id: 'en-shs' as StandardSectionCatalogId, label: 'EN 10219 SHS Square Tube' }),
  Object.freeze({ id: 'en-rhs' as StandardSectionCatalogId, label: 'EN 10219 RHS Rect Tube' }),
  Object.freeze({ id: 'en-chs' as StandardSectionCatalogId, label: 'EN 10219 CHS Round Pipe' }),
  Object.freeze({ id: 'aisc-w' as StandardSectionCatalogId, label: 'AISC W Wide-Flange' }),
  Object.freeze({ id: 'aisc-hss-rect' as StandardSectionCatalogId, label: 'AISC HSS Rect/Square' }),
  Object.freeze({ id: 'aisc-hss-round' as StandardSectionCatalogId, label: 'AISC HSS Round' }),
] as const);

const STEEL_DENSITY_KG_PER_M3 = 7850;

export interface WeldmentCutListDraftRow {
  readonly id: string;
  readonly code: string;
  readonly lengthMm: number;
  readonly quantity: number;
  readonly endCut: 'square' | 'mitre-45';
}

export interface EvaluatedStandardProfile {
  readonly code: string;
  readonly source: string;
  readonly areaMm2: number;
  readonly perimeterMm: number;
  readonly linearMassKgPerM: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

/** Evaluates exact section area, perimeter, bounding box & steel linear mass for any EN/AISC code. */
export function evaluateStandardFrameProfile(code: string): EvaluatedStandardProfile | null {
  const hit = lookupStandardSection(code);
  if (!hit) return null;
  const sec = frameSection(hit.spec);
  const outerArea = Math.abs(loopArea(sec.outer));
  const holeArea = sec.holes.reduce((sum, hole) => sum + Math.abs(loopArea(hole)), 0);
  const areaMm2 = Math.max(0, outerArea - holeArea);
  const perimeterMm = loopPerimeter(sec.outer) + sec.holes.reduce((sum, h) => sum + loopPerimeter(h), 0);
  const linearMassKgPerM = (areaMm2 * 1e-6) * STEEL_DENSITY_KG_PER_M3;
  const widthMm = sec.box.max[0] - sec.box.min[0];
  const heightMm = sec.box.max[1] - sec.box.min[1];
  return Object.freeze({
    code: String(hit.row.code ?? code),
    source: hit.source,
    areaMm2,
    perimeterMm,
    linearMassKgPerM,
    widthMm,
    heightMm,
  });
}

/** Builds a deterministic weldment cut-list CSV string via `@barocss/cad-frames/cutlist`. */
export function buildStandardWeldmentCutListCsv(
  rows: readonly WeldmentCutListDraftRow[],
  material = 'Structural Steel S355 / A36',
): { readonly csv: string; readonly totalLengthMm: number; readonly totalMassKg: number; readonly itemCount: number } {
  const pieces: CutPiece[] = [];
  let totalLengthMm = 0;
  let totalMassKg = 0;

  for (const row of rows) {
    const profile = evaluateStandardFrameProfile(row.code);
    if (!profile) continue;
    const qty = Math.max(1, Math.round(row.quantity));
    const len = Math.max(10, row.lengthMm);
    const unitMassKg = profile.linearMassKgPerM * (len / 1000);
    totalLengthMm += len * qty;
    totalMassKg += unitMassKg * qty;
    const endKind = row.endCut === 'mitre-45' ? 'mitre' as const : 'square' as const;
    const mitreDeg = row.endCut === 'mitre-45' ? 45 : 0;
    for (let i = 0; i < qty; i++) {
      pieces.push({
        id: `${row.id}-${i + 1}`,
        section: profile.code,
        area: profile.areaMm2,
        mirrored: false,
        reversible: true,
        axisLength: len,
        fromVolume: false,
        longPoint: len,
        volume: profile.areaMm2 * len,
        ends: [
          { end: 'start', kind: endKind, point: 0, mitre: mitreDeg, bevel: 0 },
          { end: 'end', kind: endKind, point: len, mitre: mitreDeg, bevel: 0 },
        ],
        material,
        density: 7.85,
      });
    }
  }

  const list = cutList(pieces, { density: 7.85, material });
  const csv = exportCutListCsv(list);
  return {
    csv,
    totalLengthMm,
    totalMassKg,
    itemCount: pieces.length,
  };
}

const DEFAULT_CUTLIST_ROWS: readonly WeldmentCutListDraftRow[] = Object.freeze([
  Object.freeze({ id: 'm1', code: 'IPE120', lengthMm: 1200, quantity: 2, endCut: 'mitre-45' }),
  Object.freeze({ id: 'm2', code: 'SHS 50x50x4', lengthMm: 800, quantity: 4, endCut: 'square' }),
]);

export function FrameStandardCatalogSection() {
  const [catalog, setCatalog] = useState<StandardSectionCatalogId>('en-ipe');
  const codes = useMemo(() => listStandardSectionCodes(catalog), [catalog]);
  const [selectedCode, setSelectedCode] = useState<string>(() => listStandardSectionCodes('en-ipe')[0] ?? 'IPE120');
  const [memberLengthMm, setMemberLengthMm] = useState<number>(1000);
  const [memberQty, setMemberQty] = useState<number>(2);
  const [endCut, setEndCut] = useState<'square' | 'mitre-45'>('square');
  const [rows, setRows] = useState<readonly WeldmentCutListDraftRow[]>(DEFAULT_CUTLIST_ROWS);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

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
    setRows(prev => [
      ...prev,
      {
        id: `m${Date.now()}`,
        code: activeCode,
        lengthMm: Math.max(10, memberLengthMm),
        quantity: Math.max(1, Math.round(memberQty)),
        endCut,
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
          <NativeSelect
            aria-label="Structural frame standard series"
            data-frame-catalog-select="true"
            value={catalog}
            onChange={e => handleCatalogChange(e.target.value as StandardSectionCatalogId)}
          >
            {FRAME_CATALOG_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </NativeSelect>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="text-[10.5px] text-muted-foreground">Profile Designation</span>
          <NativeSelect
            aria-label="Structural frame profile designation"
            data-frame-profile-select="true"
            value={activeCode}
            onChange={e => setSelectedCode(e.target.value)}
          >
            {codes.map(code => (
              <option key={code} value={code}>{code}</option>
            ))}
          </NativeSelect>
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
            onChange={e => setMemberQty(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">End Cut</span>
          <NativeSelect
            aria-label="Cut-list end cut type"
            className="h-7 text-xs"
            value={endCut}
            onChange={e => setEndCut(e.target.value === 'mitre-45' ? 'mitre-45' : 'square')}
          >
            <option value="square">Square</option>
            <option value="mitre-45">Mitre 45°</option>
          </NativeSelect>
        </label>
      </div>

      <div className="flex items-center justify-between gap-1.5">
        <Button type="button" size="xs" variant="outline" data-frame-add-member="true" onClick={handleAddMember}>
          + Add to Cut-List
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

      <div className="flex flex-col gap-1 border-t border-border/50 pt-1.5 text-[10.5px]">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Weldment BOM ({summary.itemCount} pcs)</span>
          <span className="font-mono text-foreground">
            {(summary.totalLengthMm / 1000).toFixed(2)} m · {summary.totalMassKg.toFixed(1)} kg
          </span>
        </div>
        {rows.map(row => (
          <div key={row.id} className="flex items-center justify-between gap-1 rounded bg-muted/20 px-1.5 py-0.5 font-mono text-[10px]">
            <span>{row.quantity}× {row.code}</span>
            <span className="text-muted-foreground">{row.lengthMm} mm · {row.endCut}</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label={`Remove ${row.code}`}
              onClick={() => setRows(prev => prev.filter(r => r.id !== row.id))}
            >
              ×
            </Button>
          </div>
        ))}
      </div>

      {exportStatus && <StatusBanner tone="ok">{exportStatus}</StatusBanner>}
    </PanelCard>
  );
}
