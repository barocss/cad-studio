// Unified 3D Print Package Exporter (STL/3MF + Assembly & Print Guide PDF + Manifest, #2380).
// Pure clean-room TypeScript (Zero WASM, MIT): bundles printable mesh artifacts (.3mf and/or .stl),
// a real standards-compliant %PDF-1.4 Print & Assembly Guide PDF, and print-manifest.json into one ZIP.
import { bodyName, lookOf } from '@barocss/cad-model/app';
import { sha256Hex, writeZip, type StudioDoc, type ZipEntry } from '@barocss/cad-model/doc';
import { meshToStl, type BodyResult } from '@barocss/cad-model/engine';
import {
  SINGLE_PLA_DEFAULT_PRESET,
  computeToleranceCompensation,
  estimatePlaPrintMetrics,
  getPrintToleranceProfile,
  type PlaPrintMetricsEstimate,
  type PrintToleranceMode,
  type PrintToleranceProfile,
  type ToleranceCompensationResult,
} from '../viewport/printSettings';
import { buildUniqueBodyFileStems, sanitizeExportFileStem } from './exportFilename';

export const PRINT_PACKAGE_FORMAT = 'barocss-print-package' as const;
export const PRINT_PACKAGE_VERSION = 1 as const;
export const PRINT_PACKAGE_MANIFEST_PATH = 'print-manifest.json' as const;

export interface PrintPackageBomPart {
  readonly key: string;
  readonly name: string;
  readonly boundsMm: readonly [number, number, number];
  readonly triangles: number;
  readonly watertight: boolean;
}

export interface PrintPackageFileDigest {
  readonly path: string;
  readonly role: 'model-3mf' | 'model-stl' | 'assembly-guide-pdf';
  readonly mediaType: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface PrintPackageManifest {
  readonly format: typeof PRINT_PACKAGE_FORMAT;
  readonly version: typeof PRINT_PACKAGE_VERSION;
  readonly generatedAt: string;
  readonly modelName: string;
  readonly defaultPresetId: typeof SINGLE_PLA_DEFAULT_PRESET.id;
  readonly toleranceMode: PrintToleranceMode;
  readonly profile: PrintToleranceProfile;
  readonly compensation: ToleranceCompensationResult;
  readonly summary: {
    readonly boundsMm: readonly [number, number, number];
    readonly partCount: number;
    readonly totalTriangles: number;
    readonly watertight: boolean;
    readonly orientedToBed: boolean;
    readonly supportsEnabled: boolean;
    readonly printerLabel?: string;
    readonly estimate: PlaPrintMetricsEstimate;
  };
  readonly bom: readonly PrintPackageBomPart[];
  readonly files: readonly PrintPackageFileDigest[];
}

export interface PrintAssemblyGuideData {
  readonly modelName: string;
  readonly generatedAt: string;
  readonly profile: PrintToleranceProfile;
  readonly compensation: ToleranceCompensationResult;
  readonly boundsMm: readonly [number, number, number];
  readonly totalTriangles: number;
  readonly watertight: boolean;
  readonly orientedToBed: boolean;
  readonly supportsEnabled: boolean;
  readonly printerLabel?: string;
  readonly estimate: PlaPrintMetricsEstimate;
  readonly bom: readonly PrintPackageBomPart[];
  readonly includedMeshFiles: readonly string[];
}

export interface PrintPackageBuildInput {
  readonly doc: StudioDoc;
  readonly name: string;
  readonly bodies: readonly BodyResult[];
  readonly toleranceMode?: PrintToleranceMode;
  /** Optional pre-built 3MF bytes (e.g. from `buildThreeMfArtifact`). */
  readonly threeMfBytes?: Uint8Array | null;
  /** Optional pre-built STL files; when omitted and `includeStl !== false`, binary STL is generated per visible body. */
  readonly stlFiles?: readonly { readonly name: string; readonly bytes: Uint8Array }[];
  readonly includeStl?: boolean;
  readonly orientedToBed?: boolean;
  readonly supportsEnabled?: boolean;
  readonly printerLabel?: string;
  readonly timestamp?: string;
}

export interface PrintPackageBuildResult {
  readonly fileName: string;
  readonly zip: Uint8Array;
  readonly files: Map<string, Uint8Array>;
  readonly manifest: PrintPackageManifest;
  readonly pdfBytes: Uint8Array;
}

const enc = new TextEncoder();

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function bodyBoundsMm(body: BodyResult): readonly [number, number, number] {
  const b = body.mesh.bounds;
  if (b && b.min.length >= 3 && b.max.length >= 3) {
    const dx = Math.abs(b.max[0] - b.min[0]);
    const dy = Math.abs(b.max[1] - b.min[1]);
    const dz = Math.abs(b.max[2] - b.min[2]);
    if (Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz) && (dx > 0 || dy > 0 || dz > 0)) {
      return [round2(dx), round2(dy), round2(dz)];
    }
  }
  const pos = body.mesh.positions;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) return [0, 0, 0];
  return [round2(maxX - minX), round2(maxY - minY), round2(maxZ - minZ)];
}

function overallBoundsMm(bodies: readonly BodyResult[]): readonly [number, number, number] {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const body of bodies) {
    const b = body.mesh.bounds;
    if (b && b.min.length >= 3 && b.max.length >= 3 && b.min.every(Number.isFinite) && b.max.every(Number.isFinite)) {
      minX = Math.min(minX, b.min[0]);
      minY = Math.min(minY, b.min[1]);
      minZ = Math.min(minZ, b.min[2]);
      maxX = Math.max(maxX, b.max[0]);
      maxY = Math.max(maxY, b.max[1]);
      maxZ = Math.max(maxZ, b.max[2]);
    } else {
      const pos = body.mesh.positions;
      for (let i = 0; i + 2 < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }
    }
  }
  if (!Number.isFinite(minX)) return [0, 0, 0];
  return [round2(maxX - minX), round2(maxY - minY), round2(maxZ - minZ)];
}

/** Sanitizes strings for PDF Type1 Helvetica encoding (printable ASCII 0x20-0x7E) and escapes PDF string delimiters. */
function pdfAsciiText(raw: string): string {
  const normalized = raw
    .replace(/×/g, 'x')
    .replace(/°/g, ' deg ')
    .replace(/±/g, '+/-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/Ø/g, 'Dia ')
    .replace(/·/g, '|')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      const ch = normalized[i];
      if (ch === '\\' || ch === '(' || ch === ')') out += `\\${ch}`;
      else out += ch;
    } else {
      out += '?';
    }
  }
  return out;
}

function toleranceModeTitle(mode: PrintToleranceMode): string {
  if (mode === 'precision-fit') return 'Precision Fit (Adapter / Mating Parts)';
  if (mode === 'kid-safe-durability') return 'Kid-Safe Durability (Thick Walls & Smooth Edges)';
  return 'Single PLA Standard (Default Beginner Preset)';
}

function formatChecklistForMode(guide: PrintAssemblyGuideData): readonly string[] {
  const { profile, compensation } = guide;
  const baseSteps = [
    `1. Prepare Printer: Clean PEI/glass bed, level Z-offset, and load 1.75 mm PLA filament (${profile.nozzleTempC} C nozzle / ${profile.bedTempC} C bed).`,
    `2. Import Mesh: Open ${guide.includedMeshFiles.join(' or ') || 'the bundled STL/3MF'} in your slicer (${guide.orientedToBed ? 'Z=0 print face already oriented' : 'verify flattest face rests on Z=0 bed'}).`,
    `3. Apply Slicer Profile: ${profile.nozzleDiameterMm.toFixed(2)} mm nozzle, ${profile.layerHeightMm.toFixed(2)} mm layer height, ${profile.perimeters} perimeters, ${profile.infillPct}% ${profile.infillPattern} infill.`,
    `4. Check Supports & Adhesion: ${guide.supportsEnabled ? 'Enable tree/normal supports for overhangs > 45 deg and use a 5 mm brim if contact area is narrow.' : 'Supports disabled; inspect bridges and overhangs before slicing.'}`,
  ];
  if (profile.id === 'precision-fit') {
    baseSteps.push(
      `5. Verify Precision Fit Clearance: Confirm XY clearance (+${compensation.xyClearanceMm.toFixed(2)} mm/side, +${compensation.diametralClearanceMm.toFixed(2)} mm on bores) using a test fit before final assembly.`,
      '6. Post-Print Assembly: Deburr first-layer elephant-foot edge lightly, dry-fit mating adapters, and tighten fasteners evenly.',
    );
  } else if (profile.id === 'kid-safe-durability') {
    baseSteps.push(
      `5. Inspect Durability & Smooth Corners: Confirm ${profile.perimeters} outer walls (${compensation.effectiveWallThicknessMm.toFixed(2)} mm) and smooth outer corners (target >= ${compensation.recommendedOuterFilletMm.toFixed(1)} mm fillet).`,
      `6. Safety & Snap-Fit Check: Remove any stringing or sharp burrs, verify generous +${compensation.snapJointClearanceMm.toFixed(2)} mm snap clearance, and test joint strength before use.`,
    );
  } else {
    baseSteps.push(
      `5. Verify General Clearance: Expect +${compensation.xyClearanceMm.toFixed(2)} mm per-side PLA clearance for sliding or press-fit features.`,
      '6. Finish & Inspect: Let bed cool below 35 C before removing part, inspect dimensional accuracy against bounding box, and assemble.',
    );
  }
  return baseSteps;
}

function wrapAsciiLine(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

/**
 * Generates a pure clean-room, standards-compliant `%PDF-1.4` Print & Assembly Guide PDF
 * using PDF base Type1 Helvetica / Helvetica-Bold fonts (Zero WASM, zero external dependencies).
 */
export function buildAssemblyGuidePdf(guide: PrintAssemblyGuideData): Uint8Array {
  const pageWidth = 595.28; // A4 portrait width (pt)
  const pageHeight = 841.89; // A4 portrait height (pt)
  const marginX = 44;
  const contentRight = pageWidth - marginX;
  const ops: string[] = [];

  let cursorY = pageHeight - 46;

  const drawText = (x: number, y: number, text: string, size = 10, bold = false, rgb: readonly [number, number, number] = [0.11, 0.14, 0.19]) => {
    ops.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`,
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${pdfAsciiText(text)}) Tj ET`,
    );
  };

  const drawRule = (y: number, stroke = 0.75, rgb: readonly [number, number, number] = [0.78, 0.82, 0.88]) => {
    ops.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${stroke.toFixed(2)} w`,
      `${marginX.toFixed(2)} ${y.toFixed(2)} m ${contentRight.toFixed(2)} ${y.toFixed(2)} l S`,
    );
  };

  const drawBox = (x: number, yBottom: number, w: number, h: number, fillRgb: readonly [number, number, number], strokeRgb: readonly [number, number, number]) => {
    ops.push(
      `${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`,
      `${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG 0.8 w`,
      `${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`,
    );
  };

  // Top Header Banner
  drawBox(marginX, cursorY - 38, contentRight - marginX, 46, [0.09, 0.13, 0.21], [0.15, 0.24, 0.38]);
  drawText(marginX + 14, cursorY - 12, 'BaroCSS CAD Studio - 3D Print & Assembly Guide', 15, true, [0.96, 0.98, 1.0]);
  drawText(
    marginX + 14,
    cursorY - 28,
    `Model: ${guide.modelName} | Preset: ${guide.profile.material} (${guide.profile.id}) | Generated: ${guide.generatedAt.slice(0, 19).replace('T', ' ')} UTC`,
    9,
    false,
    [0.74, 0.84, 0.98],
  );
  cursorY -= 58;

  // Section 1: Single PLA Default Preset & Active Tolerance Compensation Mode
  drawText(marginX, cursorY, '1. PLA Default Preset & Tolerance Compensation Mode', 12, true, [0.09, 0.23, 0.45]);
  cursorY -= 8;
  drawRule(cursorY);
  cursorY -= 16;

  drawText(marginX, cursorY, `Active Mode: ${toleranceModeTitle(guide.profile.id)}`, 10.5, true);
  cursorY -= 15;

  const specRows: ReadonlyArray<readonly [string, string, string, string]> = [
    ['Material / Nozzle', `${guide.profile.material} (${guide.profile.filamentDiameterMm.toFixed(2)} mm) | ${guide.profile.nozzleDiameterMm.toFixed(2)} mm nozzle`, 'Nozzle / Bed Temp', `${guide.profile.nozzleTempC} deg C / ${guide.profile.bedTempC} deg C`],
    ['Layer Height', `${guide.profile.layerHeightMm.toFixed(2)} mm`, 'Wall Perimeters', `${guide.profile.perimeters} walls (${guide.compensation.effectiveWallThicknessMm.toFixed(2)} mm)`],
    ['Infill Density', `${guide.profile.infillPct}% (${guide.profile.infillPattern})`, 'Min Wall Target', `>= ${guide.compensation.recommendedMinWallMm.toFixed(2)} mm`],
    ['XY Clearance', `+${guide.compensation.xyClearanceMm.toFixed(2)} mm per side`, 'Bore / Hole Comp.', `+${guide.compensation.diametralClearanceMm.toFixed(2)} mm diametral`],
    ['Snap / Joint Gap', `+${guide.compensation.snapJointClearanceMm.toFixed(2)} mm`, 'Outer Corner Fillet', `>= ${guide.compensation.recommendedOuterFilletMm.toFixed(1)} mm`],
  ];

  const col1X = marginX;
  const col2X = marginX + 102;
  const col3X = marginX + 276;
  const col4X = marginX + 384;

  for (const [k1, v1, k2, v2] of specRows) {
    drawText(col1X, cursorY, k1, 9.2, true, [0.27, 0.33, 0.41]);
    drawText(col2X, cursorY, v1, 9.2, false);
    drawText(col3X, cursorY, k2, 9.2, true, [0.27, 0.33, 0.41]);
    drawText(col4X, cursorY, v2, 9.2, false);
    cursorY -= 14;
  }
  cursorY -= 6;

  // Section 2: Model Dimensions, Readiness & Filament Estimate
  drawText(marginX, cursorY, '2. Model Dimensions & Print Readiness Summary', 12, true, [0.09, 0.23, 0.45]);
  cursorY -= 8;
  drawRule(cursorY);
  cursorY -= 16;

  const [bx, by, bz] = guide.boundsMm;
  const summaryRows: ReadonlyArray<readonly [string, string, string, string]> = [
    ['Bounding Box', `${bx.toFixed(2)} x ${by.toFixed(2)} x ${bz.toFixed(2)} mm`, 'Total Parts / Mesh', `${guide.bom.length} part(s) | ${guide.totalTriangles.toLocaleString()} tris`],
    ['Est. Filament', `${guide.estimate.filamentMassG.toFixed(1)} g (${guide.estimate.filamentLengthM.toFixed(2)} m)`, 'Est. Print Time', `${guide.estimate.estimatedTimeLabel} (${guide.estimate.layerCount} layers)`],
    ['Mesh Integrity', guide.watertight ? 'Watertight / Manifold OK' : 'Open surface warning - inspect in slicer', 'Bed Orientation', guide.orientedToBed ? 'Z=0 Print Face Oriented' : 'As-modeled (+Z)'],
    ['Supports', guide.supportsEnabled ? 'Enabled (check overhangs > 45 deg)' : 'Disabled', 'Target Printer', guide.printerLabel ?? 'Standard FDM (0.4 mm PLA)'],
  ];

  for (const [k1, v1, k2, v2] of summaryRows) {
    drawText(col1X, cursorY, k1, 9.2, true, [0.27, 0.33, 0.41]);
    drawText(col2X, cursorY, v1, 9.2, false);
    drawText(col3X, cursorY, k2, 9.2, true, [0.27, 0.33, 0.41]);
    drawText(col4X, cursorY, v2, 9.2, false);
    cursorY -= 14;
  }
  cursorY -= 8;

  // Section 3: Part List / BOM
  drawText(marginX, cursorY, '3. Part List & Print Package Contents', 12, true, [0.09, 0.23, 0.45]);
  cursorY -= 8;
  drawRule(cursorY);
  cursorY -= 15;

  drawText(marginX, cursorY, '#', 9, true, [0.27, 0.33, 0.41]);
  drawText(marginX + 24, cursorY, 'Part Name', 9, true, [0.27, 0.33, 0.41]);
  drawText(marginX + 218, cursorY, 'Dimensions (mm)', 9, true, [0.27, 0.33, 0.41]);
  drawText(marginX + 356, cursorY, 'Triangles', 9, true, [0.27, 0.33, 0.41]);
  drawText(marginX + 432, cursorY, 'Status', 9, true, [0.27, 0.33, 0.41]);
  cursorY -= 13;

  const maxBomRows = 10;
  const shownBom = guide.bom.slice(0, maxBomRows);
  shownBom.forEach((part, idx) => {
    const dimText = `${part.boundsMm[0].toFixed(1)} x ${part.boundsMm[1].toFixed(1)} x ${part.boundsMm[2].toFixed(1)}`;
    drawText(marginX, cursorY, String(idx + 1), 9, false);
    drawText(marginX + 24, cursorY, part.name.slice(0, 32), 9, false);
    drawText(marginX + 218, cursorY, dimText, 9, false);
    drawText(marginX + 356, cursorY, part.triangles.toLocaleString(), 9, false);
    drawText(marginX + 432, cursorY, part.watertight ? 'Watertight' : 'Check', 9, false);
    cursorY -= 13;
  });
  if (guide.bom.length > maxBomRows) {
    drawText(marginX + 24, cursorY, `... and ${guide.bom.length - maxBomRows} additional part(s) listed in print-manifest.json`, 8.8, false, [0.35, 0.4, 0.48]);
    cursorY -= 13;
  }
  drawText(
    marginX,
    cursorY - 2,
    `Bundled Files: ${[...guide.includedMeshFiles, 'print-manifest.json', 'assembly-guide.pdf'].join(', ')}`,
    8.8,
    false,
    [0.27, 0.33, 0.41],
  );
  cursorY -= 22;

  // Section 4: Step-by-Step Print & Assembly Checklist
  drawText(marginX, cursorY, '4. Step-by-Step Print & Assembly Checklist', 12, true, [0.09, 0.23, 0.45]);
  cursorY -= 8;
  drawRule(cursorY);
  cursorY -= 16;

  const checklist = formatChecklistForMode(guide);
  for (const step of checklist) {
    const wrapped = wrapAsciiLine(step, 92);
    for (let li = 0; li < wrapped.length; li++) {
      drawText(marginX + (li === 0 ? 0 : 12), cursorY, wrapped[li], 9.2, false);
      cursorY -= 13;
    }
    cursorY -= 3;
  }

  // Footer
  drawRule(42, 0.5);
  drawText(
    marginX,
    28,
    'Generated by BaroCSS CAD Studio (Pure TypeScript, Zero WASM) - Estimates are advisory; verify slicer preview before printing.',
    8,
    false,
    [0.42, 0.47, 0.55],
  );

  const streamContent = ops.join('\n') + '\n';
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream`,
    `<< /Title (${pdfAsciiText(`${guide.modelName} - 3D Print & Assembly Guide`)}) /Producer (BaroCSS CAD Studio) >>`,
  ];

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((obj, idx) => {
    offsets.push(out.length);
    out += `${idx + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefOffset = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map(off => `${String(off).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Uint8Array.from(out, ch => ch.charCodeAt(0) & 0xff);
}

function hasMeshTriangles(body: BodyResult): boolean {
  const positions = body.mesh.positions;
  const indices = body.mesh.indices;
  return Boolean(positions && positions.length >= 9 && indices && indices.length >= 3);
}

/**
 * Packages STL/3MF printable meshes, a real `%PDF-1.4` Print & Assembly Guide PDF,
 * and `print-manifest.json` into a single downloadable ZIP archive.
 */
export async function buildPrintPackageArchive(input: PrintPackageBuildInput): Promise<PrintPackageBuildResult> {
  const stem = sanitizeExportFileStem(input.name, 'part');
  const generatedAt = input.timestamp ?? new Date().toISOString();
  const profile = getPrintToleranceProfile(input.toleranceMode);
  const compensation = computeToleranceCompensation(profile.id);

  const printableBodies = input.bodies.filter(
    body => body.role !== 'infill' && !lookOf(input.doc, body).hidden && hasMeshTriangles(body),
  );
  const activeBodies = printableBodies.length > 0
    ? printableBodies
    : input.bodies.filter(body => body.role !== 'infill' && hasMeshTriangles(body));

  const hasSuppliedMeshes = Boolean(input.threeMfBytes && input.threeMfBytes.byteLength > 0)
    || Boolean(input.stlFiles && input.stlFiles.length > 0);
  if (activeBodies.length === 0 && !hasSuppliedMeshes) {
    throw new Error('[PRINT_PACKAGE_EMPTY] No visible solid meshes available to package.');
  }

  const bom: PrintPackageBomPart[] = activeBodies.map((body, idx) => {
    const triangles = Math.floor((body.mesh.indices?.length ?? 0) / 3);
    const openShells = body.topology?.openShells ?? 0;
    const boundaryEdges = body.topology?.boundaryEdges ?? 0;
    return {
      key: body.key || `body_${idx + 1}`,
      name: bodyName(input.doc, body) || `Part ${idx + 1}`,
      boundsMm: bodyBoundsMm(body),
      triangles,
      watertight: openShells === 0 && (boundaryEdges === 0 || boundaryEdges === null),
    };
  });

  const boundsMm = overallBoundsMm(activeBodies);
  const totalTriangles = bom.reduce((sum, part) => sum + part.triangles, 0);
  const solidVolumeMm3 = activeBodies.reduce((sum, body) => {
    const vol = body.volume;
    return sum + (typeof vol === 'number' && Number.isFinite(vol) && vol > 0 ? vol : 0);
  }, 0);
  const watertight = bom.every(part => part.watertight);
  const supportsEnabled = Boolean(input.supportsEnabled);
  const orientedToBed = Boolean(input.orientedToBed);
  const estimate = estimatePlaPrintMetrics({
    boundsMm,
    solidVolumeMm3: solidVolumeMm3 > 0 ? solidVolumeMm3 : undefined,
    profile,
    supports: supportsEnabled,
  });

  const files = new Map<string, Uint8Array>();
  const fileMeta: Array<{ path: string; role: PrintPackageFileDigest['role']; mediaType: string }> = [];
  const includedMeshFiles: string[] = [];

  const addFile = (path: string, role: PrintPackageFileDigest['role'], mediaType: string, bytes: Uint8Array) => {
    files.set(path, bytes);
    fileMeta.push({ path, role, mediaType });
  };

  if (input.threeMfBytes && input.threeMfBytes.byteLength > 0) {
    const path = `model/${stem}.3mf`;
    addFile(path, 'model-3mf', 'model/3mf', input.threeMfBytes);
    includedMeshFiles.push(path);
  }

  const includeStl = input.includeStl !== false;
  if (input.stlFiles && input.stlFiles.length > 0) {
    for (const stl of input.stlFiles) {
      const safeFile = stl.name.endsWith('.stl') ? stl.name : `${sanitizeExportFileStem(stl.name)}.stl`;
      const path = safeFile.startsWith('model/') ? safeFile : `model/${safeFile}`;
      addFile(path, 'model-stl', 'model/stl', stl.bytes);
      includedMeshFiles.push(path);
    }
  } else if (includeStl && activeBodies.length > 0) {
    const bodyStems = buildUniqueBodyFileStems(activeBodies.map(b => bodyName(input.doc, b)));
    for (let i = 0; i < activeBodies.length; i++) {
      const body = activeBodies[i];
      const stlName = activeBodies.length === 1 ? `${stem}.stl` : `${stem}-${bodyStems[i]}.stl`;
      const stlBytes = meshToStl(body.mesh, body.key || `body_${i + 1}`);
      const path = `model/${stlName}`;
      addFile(path, 'model-stl', 'model/stl', stlBytes);
      includedMeshFiles.push(path);
    }
  }

  const pdfBytes = buildAssemblyGuidePdf({
    modelName: stem,
    generatedAt,
    profile,
    compensation,
    boundsMm,
    totalTriangles,
    watertight,
    orientedToBed,
    supportsEnabled,
    printerLabel: input.printerLabel,
    estimate,
    bom,
    includedMeshFiles,
  });
  const pdfPath = `guide/${stem}-assembly-guide.pdf`;
  addFile(pdfPath, 'assembly-guide-pdf', 'application/pdf', pdfBytes);

  const fileDigests: PrintPackageFileDigest[] = [];
  for (const entry of fileMeta) {
    const bytes = files.get(entry.path)!;
    fileDigests.push({
      path: entry.path,
      role: entry.role,
      mediaType: entry.mediaType,
      bytes: bytes.byteLength,
      sha256: await sha256Hex(bytes),
    });
  }

  const manifest: PrintPackageManifest = {
    format: PRINT_PACKAGE_FORMAT,
    version: PRINT_PACKAGE_VERSION,
    generatedAt,
    modelName: stem,
    defaultPresetId: SINGLE_PLA_DEFAULT_PRESET.id,
    toleranceMode: profile.id,
    profile,
    compensation,
    summary: {
      boundsMm,
      partCount: bom.length,
      totalTriangles,
      watertight,
      orientedToBed,
      supportsEnabled,
      ...(input.printerLabel ? { printerLabel: input.printerLabel } : {}),
      estimate,
    },
    bom,
    files: fileDigests,
  };

  const manifestBytes = enc.encode(JSON.stringify(manifest, null, 2) + '\n');
  files.set(PRINT_PACKAGE_MANIFEST_PATH, manifestBytes);

  const zipEntries: ZipEntry[] = [];
  for (const [path, data] of files.entries()) {
    zipEntries.push({ name: path, data, deflate: !path.endsWith('.3mf') });
  }
  const zipDate = new Date(generatedAt);
  const zip = await writeZip(zipEntries, Number.isNaN(zipDate.getTime()) ? new Date() : zipDate);

  return {
    fileName: `${stem}-print-package.zip`,
    zip,
    files,
    manifest,
    pdfBytes,
  };
}
