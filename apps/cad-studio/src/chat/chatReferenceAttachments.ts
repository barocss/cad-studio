/**
 * Chat Reference Attachment Parser & Prompt Context Serializer (`barocss/cad-studio#1131`).
 *
 * Parses 3D CAD models (.step/.stp, .stl, .iges/.igs, .obj), 2D CAD drawings (.dxf),
 * and drawing PDFs (.pdf) into deterministic, lightweight measurement summaries that
 * travel in chat messages and agent prompt context. Unsupported or malformed files are
 * explicitly rejected with structured error codes — never silently ignored.
 */
import {
  brepEnclosingBounds,
  brepMassProperties,
  dxfToSketchCurves,
  importGeneralIGESAsBrep,
  importStep,
  parseDxf,
  readObj,
  readStl,
  stepMeshes,
  type Brep,
  type DxfUnits,
} from '@barocss/cad';
import { ACCEPT } from './images';

export const MAX_CHAT_REFERENCE_ATTACHMENTS = 8;
export const MAX_CHAT_REFERENCE_BYTES = 64 * 1024 * 1024; // 64 MiB

export const CHAT_MODEL_EXTENSIONS = Object.freeze([
  '.step',
  '.stp',
  '.stl',
  '.iges',
  '.igs',
  '.obj',
  '.dxf',
] as const);

export const CHAT_DRAWING_EXTENSIONS = Object.freeze(['.pdf'] as const);

export const CHAT_REFERENCE_EXTENSIONS = Object.freeze([
  ...CHAT_MODEL_EXTENSIONS,
  ...CHAT_DRAWING_EXTENSIONS,
] as const);

export const CHAT_IMAGE_EXTENSIONS = Object.freeze([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
] as const);

export const CHAT_DATA_EXTENSIONS = Object.freeze(['.json', '.bcad'] as const);

export const CHAT_SUPPORTED_FORMATS = Object.freeze([
  ...CHAT_MODEL_EXTENSIONS,
  ...CHAT_DRAWING_EXTENSIONS,
  ...CHAT_IMAGE_EXTENSIONS,
  ...CHAT_DATA_EXTENSIONS,
] as const);

export const CHAT_FILE_INPUT_ACCEPT = [
  ACCEPT,
  'application/json',
  '.json',
  '.bcad',
  ...CHAT_MODEL_EXTENSIONS,
  '.pdf',
  'application/pdf',
].join(',');

export type ChatReferenceModelFormat = 'step' | 'stl' | 'iges' | 'obj' | 'dxf';
export type ChatReferenceFormat = ChatReferenceModelFormat | 'pdf';

export interface ChatReferenceBboxMm {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export interface ChatModelReferenceAttachment {
  readonly id: string;
  readonly kind: 'model';
  readonly format: ChatReferenceModelFormat;
  readonly fileName: string;
  readonly byteLength: number;
  readonly bboxMm: ChatReferenceBboxMm;
  readonly volumeMm3: number;
  readonly bodyCount: number;
  readonly faceOrTriangleCount: number;
}

export interface ChatPdfReferenceAttachment {
  readonly id: string;
  readonly kind: 'drawing-pdf';
  readonly format: 'pdf';
  readonly fileName: string;
  readonly byteLength: number;
  readonly pageCount: number;
}

export type ChatReferenceAttachment =
  | ChatModelReferenceAttachment
  | ChatPdfReferenceAttachment;

export type ChatReferenceParseResult =
  | {
      readonly ok: true;
      readonly attachment: ChatReferenceAttachment;
    }
  | {
      readonly ok: false;
      readonly code: 'UNSUPPORTED_FORMAT';
      readonly reasonKey: 'chat.refAttachment.errorUnsupported';
      readonly fileName: string;
      readonly extension: string;
      readonly supportedFormats: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: 'PARSE_FAILED';
      readonly reasonKey: 'chat.refAttachment.errorParseFailed';
      readonly fileName: string;
      readonly format: ChatReferenceFormat;
      readonly detail: string;
    };

export type ChatAttachmentFileClass = 'json' | 'image' | 'reference' | 'unsupported';

const DXF_UNIT_TO_MM: Readonly<Record<string, number>> = {
  mm: 1,
  millimeters: 1,
  cm: 10,
  centimeters: 10,
  m: 1000,
  meters: 1000,
  in: 25.4,
  inches: 25.4,
  ft: 304.8,
  feet: 304.8,
  unitless: 1,
};

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: false });

export function extractFileExtension(fileName: string): string {
  const base = fileName.trim().split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot).toLowerCase();
}

export function classifyChatAttachmentFile(file: {
  name: string;
  mimeType?: string;
}): ChatAttachmentFileClass {
  const ext = extractFileExtension(file.name);
  if (ext === '.json' || ext === '.bcad') return 'json';
  if (
    (file.mimeType && file.mimeType.toLowerCase().startsWith('image/')) ||
    (CHAT_IMAGE_EXTENSIONS as readonly string[]).includes(ext)
  ) {
    return 'image';
  }
  if (
    (CHAT_REFERENCE_EXTENSIONS as readonly string[]).includes(ext) ||
    file.mimeType?.toLowerCase() === 'application/pdf'
  ) {
    return 'reference';
  }
  return 'unsupported';
}

function resolveReferenceFormat(
  fileName: string,
  mimeType?: string,
): ChatReferenceFormat | null {
  const ext = extractFileExtension(fileName);
  switch (ext) {
    case '.step':
    case '.stp':
      return 'step';
    case '.stl':
      return 'stl';
    case '.iges':
    case '.igs':
      return 'iges';
    case '.obj':
      return 'obj';
    case '.dxf':
      return 'dxf';
    case '.pdf':
      return 'pdf';
    default:
      if (mimeType?.toLowerCase() === 'application/pdf') return 'pdf';
      return null;
  }
}

function roundNum(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatMeasurementNumber(value: number, digits = 2): string {
  const rounded = roundNum(value, digits);
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(digits).replace(/\.?0+$/, '');
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${formatMeasurementNumber(bytes / 1024, 1)} KB`;
  return `${formatMeasurementNumber(bytes / (1024 * 1024), 2)} MB`;
}

function makeAttachmentId(format: ChatReferenceFormat, fileName: string, byteLength: number): string {
  // Deterministic content-free key safe for deduplication & persistence
  const clean = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 48);
  return `ref:${format}:${clean}:${byteLength}`;
}

function computeTriangleMeshMetrics(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null,
): { bboxMm: ChatReferenceBboxMm; volumeMm3: number; triangleCount: number } | null {
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
  if (triCount <= 0) return null;
  if (indices && indices.length % 3 !== 0) return null;
  if (!indices && positions.length % 9 !== 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let signedVolume6 = 0;

  for (let t = 0; t < triCount; t++) {
    let i0: number;
    let i1: number;
    let i2: number;
    if (indices) {
      i0 = indices[t * 3] * 3;
      i1 = indices[t * 3 + 1] * 3;
      i2 = indices[t * 3 + 2] * 3;
    } else {
      i0 = t * 9;
      i1 = i0 + 3;
      i2 = i0 + 6;
    }
    if (
      i0 < 0 || i1 < 0 || i2 < 0 ||
      i0 + 2 >= positions.length ||
      i1 + 2 >= positions.length ||
      i2 + 2 >= positions.length
    ) {
      return null;
    }

    const x0 = positions[i0];
    const y0 = positions[i0 + 1];
    const z0 = positions[i0 + 2];
    const x1 = positions[i1];
    const y1 = positions[i1 + 1];
    const z1 = positions[i1 + 2];
    const x2 = positions[i2];
    const y2 = positions[i2 + 1];
    const z2 = positions[i2 + 2];

    if (
      !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(z0) ||
      !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(z1) ||
      !Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(z2)
    ) {
      return null;
    }

    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (z0 < minZ) minZ = z0;
    if (x0 > maxX) maxX = x0;
    if (y0 > maxY) maxY = y0;
    if (z0 > maxZ) maxZ = z0;

    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (z1 < minZ) minZ = z1;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
    if (z1 > maxZ) maxZ = z1;

    if (x2 < minX) minX = x2;
    if (y2 < minY) minY = y2;
    if (z2 < minZ) minZ = z2;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
    if (z2 > maxZ) maxZ = z2;

    // 6 * signed tetrahedron volume = v0 · (v1 × v2)
    const cx = y1 * z2 - z1 * y2;
    const cy = z1 * x2 - x1 * z2;
    const cz = x1 * y2 - y1 * x2;
    signedVolume6 += x0 * cx + y0 * cy + z0 * cz;
  }

  if (
    !Number.isFinite(minX) || !Number.isFinite(maxX) ||
    !Number.isFinite(minY) || !Number.isFinite(maxY) ||
    !Number.isFinite(minZ) || !Number.isFinite(maxZ)
  ) {
    return null;
  }

  return {
    bboxMm: {
      width: roundNum(Math.max(0, maxX - minX)),
      depth: roundNum(Math.max(0, maxY - minY)),
      height: roundNum(Math.max(0, maxZ - minZ)),
    },
    volumeMm3: roundNum(Math.abs(signedVolume6) / 6),
    triangleCount: triCount,
  };
}

function summarizeBrep(
  brep: Brep,
  overrideBodyCount?: number,
  overrideFaceCount?: number,
): { bboxMm: ChatReferenceBboxMm; volumeMm3: number; bodyCount: number; faceCount: number } | null {
  const faceCount = overrideFaceCount ?? brep.faces.length;
  if (faceCount <= 0) return null;

  const bounds = brepEnclosingBounds(brep);
  const dx = bounds.max[0] - bounds.min[0];
  const dy = bounds.max[1] - bounds.min[1];
  const dz = bounds.max[2] - bounds.min[2];
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) {
    return null;
  }

  let volumeMm3 = 0;
  try {
    const mass = brepMassProperties(brep, 1);
    if (Number.isFinite(mass.volume) && mass.volume > 0) {
      volumeMm3 = roundNum(mass.volume);
    }
  } catch {
    // Open sheets or non-watertight shells still produce valid bounding boxes & face counts.
    volumeMm3 = 0;
  }

  const bodyCount = Math.max(
    1,
    overrideBodyCount ?? (brep.bodies?.length || brep.shells?.length || 1),
  );

  return {
    bboxMm: {
      width: roundNum(Math.max(0, dx)),
      depth: roundNum(Math.max(0, dy)),
      height: roundNum(Math.max(0, dz)),
    },
    volumeMm3,
    bodyCount,
    faceCount,
  };
}

function parseStepReference(
  fileName: string,
  bytes: Uint8Array,
): ChatReferenceParseResult {
  const text = TEXT_DECODER.decode(bytes);
  let primaryError: string | null = null;
  try {
    const brep = importStep(text);
    const summary = summarizeBrep(brep);
    if (summary) {
      return {
        ok: true,
        attachment: Object.freeze({
          id: makeAttachmentId('step', fileName, bytes.byteLength),
          kind: 'model',
          format: 'step',
          fileName,
          byteLength: bytes.byteLength,
          bboxMm: summary.bboxMm,
          volumeMm3: summary.volumeMm3,
          bodyCount: summary.bodyCount,
          faceOrTriangleCount: summary.faceCount,
        }),
      };
    }
    primaryError = 'STEP file contains no geometric faces.';
  } catch (err) {
    primaryError = err instanceof Error ? err.message : String(err);
  }

  // Fallback for tessellated-only STEP files (no analytic B-rep solid).
  try {
    const meshes = stepMeshes(text);
    if (meshes && meshes.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;
      let totalVol = 0;
      let totalTris = 0;
      for (const mesh of meshes) {
        const m = computeTriangleMeshMetrics(mesh.positions, mesh.indices);
        if (!m) continue;
        totalVol += m.volumeMm3;
        totalTris += m.triangleCount;
        for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
          const x = mesh.positions[i];
          const y = mesh.positions[i + 1];
          const z = mesh.positions[i + 2];
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (z < minZ) minZ = z;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          if (z > maxZ) maxZ = z;
        }
      }
      if (totalTris > 0 && Number.isFinite(minX) && Number.isFinite(maxX)) {
        return {
          ok: true,
          attachment: Object.freeze({
            id: makeAttachmentId('step', fileName, bytes.byteLength),
            kind: 'model',
            format: 'step',
            fileName,
            byteLength: bytes.byteLength,
            bboxMm: {
              width: roundNum(Math.max(0, maxX - minX)),
              depth: roundNum(Math.max(0, maxY - minY)),
              height: roundNum(Math.max(0, maxZ - minZ)),
            },
            volumeMm3: roundNum(totalVol),
            bodyCount: meshes.length,
            faceOrTriangleCount: totalTris,
          }),
        };
      }
    }
  } catch {
    // Keep primary error detail.
  }

  return {
    ok: false,
    code: 'PARSE_FAILED',
    reasonKey: 'chat.refAttachment.errorParseFailed',
    fileName,
    format: 'step',
    detail: primaryError || 'Unable to parse STEP geometry.',
  };
}

function parseStlReference(
  fileName: string,
  bytes: Uint8Array,
): ChatReferenceParseResult {
  try {
    const positions = readStl(bytes);
    const metrics = computeTriangleMeshMetrics(positions, null);
    if (!metrics) {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        reasonKey: 'chat.refAttachment.errorParseFailed',
        fileName,
        format: 'stl',
        detail: 'STL file contains no valid triangles.',
      };
    }
    return {
      ok: true,
      attachment: Object.freeze({
        id: makeAttachmentId('stl', fileName, bytes.byteLength),
        kind: 'model',
        format: 'stl',
        fileName,
        byteLength: bytes.byteLength,
        bboxMm: metrics.bboxMm,
        volumeMm3: metrics.volumeMm3,
        bodyCount: 1,
        faceOrTriangleCount: metrics.triangleCount,
      }),
    };
  } catch (err) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format: 'stl',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function parseObjReference(
  fileName: string,
  bytes: Uint8Array,
): ChatReferenceParseResult {
  try {
    const text = TEXT_DECODER.decode(bytes);
    const mesh = readObj(text);
    const metrics = computeTriangleMeshMetrics(mesh.positions, mesh.indices);
    if (!metrics) {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        reasonKey: 'chat.refAttachment.errorParseFailed',
        fileName,
        format: 'obj',
        detail: 'OBJ file contains no valid faces.',
      };
    }
    return {
      ok: true,
      attachment: Object.freeze({
        id: makeAttachmentId('obj', fileName, bytes.byteLength),
        kind: 'model',
        format: 'obj',
        fileName,
        byteLength: bytes.byteLength,
        bboxMm: metrics.bboxMm,
        volumeMm3: metrics.volumeMm3,
        bodyCount: 1,
        faceOrTriangleCount: metrics.triangleCount,
      }),
    };
  } catch (err) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format: 'obj',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function parseIgesReference(
  fileName: string,
  bytes: Uint8Array,
): ChatReferenceParseResult {
  try {
    const text = TEXT_DECODER.decode(bytes);
    const imported = importGeneralIGESAsBrep(text);
    const summary = summarizeBrep(
      imported.brep,
      Math.max(1, imported.iges.solids.length || imported.brep.shells?.length || 1),
      imported.faceCount || imported.brep.faces.length,
    );
    if (!summary) {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        reasonKey: 'chat.refAttachment.errorParseFailed',
        fileName,
        format: 'iges',
        detail: 'IGES file contains no valid surfaces or solids.',
      };
    }
    return {
      ok: true,
      attachment: Object.freeze({
        id: makeAttachmentId('iges', fileName, bytes.byteLength),
        kind: 'model',
        format: 'iges',
        fileName,
        byteLength: bytes.byteLength,
        bboxMm: summary.bboxMm,
        volumeMm3: summary.volumeMm3,
        bodyCount: summary.bodyCount,
        faceOrTriangleCount: summary.faceCount,
      }),
    };
  } catch (err) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format: 'iges',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function dxfUnitScaleToMm(units: DxfUnits): number {
  return DXF_UNIT_TO_MM[String(units).toLowerCase()] ?? 1;
}

function parseDxfReference(
  fileName: string,
  bytes: Uint8Array,
): ChatReferenceParseResult {
  try {
    const parsed = parseDxf(bytes);
    const entityCount = Object.values(parsed.report.modelSpace).reduce(
      (sum, count) => sum + (Number.isFinite(count) ? count : 0),
      0,
    );
    if (entityCount <= 0) {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        reasonKey: 'chat.refAttachment.errorParseFailed',
        fileName,
        format: 'dxf',
        detail: 'DXF file contains no model-space entities.',
      };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const includePoint = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };

    const sketch = dxfToSketchCurves(parsed, { targetUnits: 'mm' });
    for (const curve of sketch.curves) {
      if (curve.kind === 'line') {
        includePoint(curve.start[0], curve.start[1]);
        includePoint(curve.end[0], curve.end[1]);
      } else if (curve.kind === 'circle') {
        includePoint(curve.center[0] - curve.radius, curve.center[1] - curve.radius);
        includePoint(curve.center[0] + curve.radius, curve.center[1] + curve.radius);
      } else if (curve.kind === 'arc') {
        includePoint(curve.start[0], curve.start[1]);
        includePoint(curve.end[0], curve.end[1]);
        // Include cardinal points along arc sweep if covered
        const sweep = curve.direction === 'ccw'
          ? ((curve.endAngle - curve.startAngle) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
          : ((curve.startAngle - curve.endAngle) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
        const dir = curve.direction === 'ccw' ? 1 : -1;
        for (const cardinal of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
          const delta = dir > 0
            ? ((cardinal - curve.startAngle) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
            : ((curve.startAngle - cardinal) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
          if (delta <= sweep + 1e-9) {
            includePoint(
              curve.center[0] + curve.radius * Math.cos(cardinal),
              curve.center[1] + curve.radius * Math.sin(cardinal),
            );
          }
        }
      } else if (curve.kind === 'nurbs') {
        for (const pt of curve.controlPoints) {
          includePoint(pt[0], pt[1]);
        }
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
      const extents = parsed.report.extents;
      if (extents) {
        const scale = dxfUnitScaleToMm(parsed.report.units);
        includePoint(extents.min[0] * scale, extents.min[1] * scale);
        includePoint(extents.max[0] * scale, extents.max[1] * scale);
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
      return {
        ok: false,
        code: 'PARSE_FAILED',
        reasonKey: 'chat.refAttachment.errorParseFailed',
        fileName,
        format: 'dxf',
        detail: 'DXF file has no measurable 2D extents.',
      };
    }

    const width = maxX - minX;
    const depth = maxY - minY;
    return {
      ok: true,
      attachment: Object.freeze({
        id: makeAttachmentId('dxf', fileName, bytes.byteLength),
        kind: 'model',
        format: 'dxf',
        fileName,
        byteLength: bytes.byteLength,
        bboxMm: {
          width: roundNum(Math.max(0, width)),
          depth: roundNum(Math.max(0, depth)),
          height: 0,
        },
        volumeMm3: 0,
        bodyCount: 1,
        faceOrTriangleCount: entityCount,
      }),
    };
  } catch (err) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format: 'dxf',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function decodeAsciiBytes(bytes: Uint8Array, maxLen?: number): string {
  const len = maxLen !== undefined ? Math.min(bytes.byteLength, maxLen) : bytes.byteLength;
  const chunks: string[] = [];
  const step = 32_768;
  for (let i = 0; i < len; i += step) {
    const slice = bytes.subarray(i, Math.min(len, i + step));
    chunks.push(String.fromCharCode(...slice));
  }
  return chunks.join('');
}

function parsePdfReference(
  fileName: string,
  bytes: Uint8Array,
): ChatReferenceParseResult {
  const header = decodeAsciiBytes(bytes, 1024);
  if (!/%PDF-\d+\.\d+/.test(header)) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format: 'pdf',
      detail: 'Missing valid %PDF- header.',
    };
  }

  const content = decodeAsciiBytes(bytes);
  // Count leaf page objects (`/Type /Page` without matching `/Type /Pages`).
  const pageMatches = content.match(/\/Type\s*\/Page\b/g);
  let pageCount = pageMatches ? pageMatches.length : 0;

  if (pageCount === 0) {
    const pagesCountMatch = /\/Type\s*\/Pages\b[\s\S]{0,256}?\/Count\s+(\d+)/.exec(content);
    if (pagesCountMatch) {
      const parsedCount = Number.parseInt(pagesCountMatch[1], 10);
      if (Number.isFinite(parsedCount) && parsedCount > 0) {
        pageCount = parsedCount;
      }
    }
  }

  if (pageCount <= 0) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format: 'pdf',
      detail: 'PDF document has no readable pages.',
    };
  }

  return {
    ok: true,
    attachment: Object.freeze({
      id: makeAttachmentId('pdf', fileName, bytes.byteLength),
      kind: 'drawing-pdf',
      format: 'pdf',
      fileName,
      byteLength: bytes.byteLength,
      pageCount,
    }),
  };
}

/**
 * Parse a user-attached 3D model, 2D DXF, or PDF drawing into a compact, deterministic
 * measurement summary. Unsupported extensions and malformed/empty files are always
 * rejected explicitly with structured error codes.
 */
export function parseChatReferenceFile(file: {
  name: string;
  bytes: Uint8Array;
  mimeType?: string;
}): ChatReferenceParseResult {
  const fileName = file.name.trim() || 'unnamed';
  const format = resolveReferenceFormat(fileName, file.mimeType);
  if (!format) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      reasonKey: 'chat.refAttachment.errorUnsupported',
      fileName,
      extension: extractFileExtension(fileName) || '(none)',
      supportedFormats: CHAT_SUPPORTED_FORMATS,
    };
  }

  if (!file.bytes || file.bytes.byteLength === 0) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format,
      detail: 'File is empty.',
    };
  }

  if (file.bytes.byteLength > MAX_CHAT_REFERENCE_BYTES) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      reasonKey: 'chat.refAttachment.errorParseFailed',
      fileName,
      format,
      detail: `File exceeds ${Math.round(MAX_CHAT_REFERENCE_BYTES / (1024 * 1024))} MiB limit.`,
    };
  }

  switch (format) {
    case 'step':
      return parseStepReference(fileName, file.bytes);
    case 'stl':
      return parseStlReference(fileName, file.bytes);
    case 'obj':
      return parseObjReference(fileName, file.bytes);
    case 'iges':
      return parseIgesReference(fileName, file.bytes);
    case 'dxf':
      return parseDxfReference(fileName, file.bytes);
    case 'pdf':
      return parsePdfReference(fileName, file.bytes);
  }
}

/** Compact single-line dimension/page summary shown on a reference chip. */
export function formatChatReferenceChipMetrics(attachment: ChatReferenceAttachment): string {
  if (attachment.kind === 'drawing-pdf') {
    return `${attachment.pageCount} ${attachment.pageCount === 1 ? 'page' : 'pages'}`;
  }
  const { width, depth, height } = attachment.bboxMm;
  if (attachment.format === 'dxf') {
    return `${formatMeasurementNumber(width)} × ${formatMeasurementNumber(depth)} mm`;
  }
  return `${formatMeasurementNumber(width)} × ${formatMeasurementNumber(depth)} × ${formatMeasurementNumber(height)} mm`;
}

/**
 * Formats attached model/PDF reference summaries into a deterministic structured prompt
 * block injected into the AI agent's turn context.
 */
export function formatChatReferencePromptContext(
  attachments: readonly ChatReferenceAttachment[],
): string {
  if (!attachments.length) return '';
  const lines = attachments.map(att => {
    const size = formatByteSize(att.byteLength);
    if (att.kind === 'drawing-pdf') {
      const pageLabel = att.pageCount === 1 ? '1 page' : `${att.pageCount} pages`;
      return `- Drawing "${att.fileName}" (PDF, ${size}): ${pageLabel}`;
    }
    const { width, depth, height } = att.bboxMm;
    const dims = `${formatMeasurementNumber(width)} × ${formatMeasurementNumber(depth)} × ${formatMeasurementNumber(height)} mm`;
    const bodyLabel = att.bodyCount === 1 ? '1 body' : `${att.bodyCount} bodies`;
    const unitLabel =
      att.format === 'stl' || att.format === 'obj'
        ? att.faceOrTriangleCount === 1
          ? '1 triangle'
          : `${att.faceOrTriangleCount} triangles`
        : att.format === 'dxf'
          ? att.faceOrTriangleCount === 1
            ? '1 entity'
            : `${att.faceOrTriangleCount} entities`
          : att.faceOrTriangleCount === 1
            ? '1 face'
            : `${att.faceOrTriangleCount} faces`;
    const volSegment =
      att.volumeMm3 > 0 ? `, volume ${formatMeasurementNumber(att.volumeMm3)} mm³` : '';
    return `- Model "${att.fileName}" (${att.format.toUpperCase()}, ${size}): bbox ${dims}${volSegment}, ${bodyLabel}, ${unitLabel}`;
  });
  return `[Attached reference files:\n${lines.join('\n')}]`;
}

/** Validates and extracts persisted reference attachments from a deserialized message part array. */
export function extractReferenceAttachmentsFromParts(
  parts: readonly { type: string; data?: unknown }[],
): ChatReferenceAttachment[] {
  const out: ChatReferenceAttachment[] = [];
  for (const part of parts) {
    if (part.type !== 'data-references' || !part.data || typeof part.data !== 'object') continue;
    const list = (part.data as { referenceAttachments?: unknown }).referenceAttachments;
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (
        rec.kind === 'drawing-pdf' &&
        rec.format === 'pdf' &&
        typeof rec.id === 'string' &&
        typeof rec.fileName === 'string' &&
        typeof rec.byteLength === 'number' &&
        typeof rec.pageCount === 'number'
      ) {
        out.push({
          id: rec.id,
          kind: 'drawing-pdf',
          format: 'pdf',
          fileName: rec.fileName,
          byteLength: rec.byteLength,
          pageCount: rec.pageCount,
        });
      } else if (
        rec.kind === 'model' &&
        (rec.format === 'step' ||
          rec.format === 'stl' ||
          rec.format === 'iges' ||
          rec.format === 'obj' ||
          rec.format === 'dxf') &&
        typeof rec.id === 'string' &&
        typeof rec.fileName === 'string' &&
        typeof rec.byteLength === 'number' &&
        typeof rec.volumeMm3 === 'number' &&
        typeof rec.bodyCount === 'number' &&
        typeof rec.faceOrTriangleCount === 'number' &&
        rec.bboxMm &&
        typeof rec.bboxMm === 'object'
      ) {
        const bbox = rec.bboxMm as Record<string, unknown>;
        if (
          typeof bbox.width === 'number' &&
          typeof bbox.depth === 'number' &&
          typeof bbox.height === 'number'
        ) {
          out.push({
            id: rec.id,
            kind: 'model',
            format: rec.format,
            fileName: rec.fileName,
            byteLength: rec.byteLength,
            bboxMm: {
              width: bbox.width,
              depth: bbox.depth,
              height: bbox.height,
            },
            volumeMm3: rec.volumeMm3,
            bodyCount: rec.bodyCount,
            faceOrTriangleCount: rec.faceOrTriangleCount,
          });
        }
      }
    }
  }
  return out;
}
