import {
  encodeBinaryStl,
  encodeNamedFaceAsciiStl,
  exportIGES,
  importIGES,
  validateIGESImport,
  type IGESExportReport,
  type IGESImportReport,
} from '@barocss/cad';
import {
  baroCadSourceToGLB,
  parseBaroCadSource,
} from '@barocss/cad-interop/native';

export type InterchangeLengthUnit = 'mm' | 'm' | 'in';

export interface InterchangeComparisonRow {
  readonly format: 'iges' | 'glb' | 'stl';
  readonly fidelity: 'exact-nurbs-geometry' | 'approximated-mesh';
  readonly outputLengthUnit: InterchangeLengthUnit;
  readonly outputBytes: number;
}

export interface InterchangeComparisonMatrix {
  readonly rows: readonly InterchangeComparisonRow[];
}

const INTERCHANGE_UNIT_SCALE: Readonly<Record<InterchangeLengthUnit, number>> = Object.freeze({
  mm: 1,
  m: 0.001,
  in: 1 / 25.4,
});

const DEFAULT_NATIVE_PARSE_OPTIONS = Object.freeze({
  sourceVersion: 0 as const,
  countU: 8,
  countV: 8,
  unitsPerMillimeter: 0.001,
  curveDisplay: Object.freeze({ chordToleranceMM: 0.1, maxSegments: 128, maxDepth: 16 }),
});

export type IgesModelPresetId =
  | 'fairing-nurbs-assembly'
  | 'conic-flange-profile'
  | 'weighted-mold-patch';

export interface IgesModelPresetMeta {
  readonly id: IgesModelPresetId;
  readonly label: string;
  readonly documentId: string;
  readonly source: string;
  readonly bodies: readonly {
    readonly id: string;
    readonly name: string;
    readonly geometryId: string;
  }[];
}

export const IGES_MODEL_PRESETS: readonly IgesModelPresetMeta[] = [
  {
    id: 'fairing-nurbs-assembly',
    label: 'Aero Fairing (2 NURBS Surfs + Guide)',
    documentId: 'fairing_nurbs_doc',
    source: `@model fairing_nurbs_doc { version:0; length-unit:mm;
  @surface #fairing_skin_a { type:nurbs; degree-u:1; degree-v:1; knots-u:[0,0,1,1]; knots-v:[0,0,1,1]; control-points:[[[0,0,0],[0,40,0]],[[50.8,0,0],[50.8,40,12]]]; weights:[[1,1],[1,1]]; }
  @curve #leading_edge_arc { type:nurbs; degree:2; knots:[0,0,0,1,1,1]; control-points:[[0,0,0],[25.4,20,0],[50.8,0,0]]; weights:[1,0.7071067811865476,1]; }
  @surface #flange_seat_top { type:nurbs; degree-u:1; degree-v:1; knots-u:[2,2,5,5]; knots-v:[7,7,11,11]; control-points:[[[0,0,15],[0,25.4,15]],[[25.4,0,15],[25.4,25.4,20]]]; weights:[[1,2],[3,4]]; }
}`,
    bodies: [
      { id: 'body_skin_a', name: 'Fairing Skin', geometryId: 'fairing_skin_a' },
      { id: 'body_lead_arc', name: 'Leading Arc', geometryId: 'leading_edge_arc' },
      { id: 'body_flange_top', name: 'Flange Seat', geometryId: 'flange_seat_top' },
    ],
  },
  {
    id: 'conic-flange-profile',
    label: 'Rational Conic Rib & Flange',
    documentId: 'conic_flange_doc',
    source: `@model conic_flange_doc { version:0; length-unit:mm;
  @curve #quarter_circle_90 { type:nurbs; degree:2; knots:[0,0,0,1,1,1]; control-points:[[30,0,0],[30,30,0],[0,30,0]]; weights:[1,0.7071067811865476,1]; }
  @surface #rib_loft_web { type:nurbs; degree-u:1; degree-v:1; knots-u:[0,0,1,1]; knots-v:[0,0,1,1]; control-points:[[[0,0,0],[0,0,22]],[[45,0,0],[45,10,22]]]; weights:[[1,1],[1,1]]; }
}`,
    bodies: [
      { id: 'body_conic_arc', name: 'Quarter Conic', geometryId: 'quarter_circle_90' },
      { id: 'body_rib_web', name: 'Rib Loft Web', geometryId: 'rib_loft_web' },
    ],
  },
  {
    id: 'weighted-mold-patch',
    label: 'Weighted NURBS Cavity Patch',
    documentId: 'mold_patch_doc',
    source: `@model mold_patch_doc { version:0; length-unit:mm;
  @surface #cavity_crown { type:nurbs; degree-u:2; degree-v:2; knots-u:[0,0,0,1,1,1]; knots-v:[0,0,0,1,1,1]; control-points:[[[0,0,0],[0,20,4],[0,40,0]],[[20,0,4],[20,20,14],[20,40,4]],[[40,0,0],[40,20,4],[40,40,0]]]; weights:[[1,1,1],[1,1.35,1],[1,1,1]]; }
}`,
    bodies: [
      { id: 'body_cavity_crown', name: 'Cavity Crown', geometryId: 'cavity_crown' },
    ],
  },
];

export const INTERCHANGE_UNIT_OPTIONS: readonly {
  readonly value: InterchangeLengthUnit;
  readonly label: string;
}[] = [
  { value: 'mm', label: 'Millimetres (mm)' },
  { value: 'm', label: 'Metres (m)' },
  { value: 'in', label: 'Inches (in)' },
];

export const STL_VARIANT_OPTIONS: readonly {
  readonly value: 'binary' | 'ascii-named-faces';
  readonly label: string;
}[] = [
  { value: 'binary', label: 'Binary STL (Compact)' },
  { value: 'ascii-named-faces', label: 'ASCII STL (Named Faces)' },
];

export interface IgesInterchangeInput {
  readonly presetId: IgesModelPresetId;
  readonly stlUnit: InterchangeLengthUnit;
  readonly stlVariant: 'binary' | 'ascii-named-faces';
}

export const IGES_INTERCHANGE_DEFAULTS: IgesInterchangeInput = {
  presetId: 'fairing-nurbs-assembly',
  stlUnit: 'mm',
  stlVariant: 'binary',
};

export interface IgesInterchangeEvalResult {
  readonly valid: boolean;
  readonly error: string | null;
  readonly documentId: string;
  readonly igesText: string;
  readonly igesExportReport: IGESExportReport | null;
  readonly igesImportReport: IGESImportReport | null;
  readonly roundTripVerified: boolean;
  readonly matrix: InterchangeComparisonMatrix | null;
  readonly igesBytes: number;
  readonly glbBytes: number;
  readonly stlBytes: number;
}

export function getIgesModelPreset(id: IgesModelPresetId): IgesModelPresetMeta {
  return IGES_MODEL_PRESETS.find((p) => p.id === id) ?? IGES_MODEL_PRESETS[0];
}

export function runIgesInterchangeAudit(
  input: IgesInterchangeInput,
): IgesInterchangeEvalResult {
  const preset = getIgesModelPreset(input.presetId);
  try {
    const parsed = parseBaroCadSource(preset.source, DEFAULT_NATIVE_PARSE_OPTIONS);
    const { iges: igesText, report: igesReport } = exportIGES(
      parsed.model,
      preset.bodies.map((b) => b.geometryId),
    );
    const igesBytes = new TextEncoder().encode(igesText).byteLength;

    const glbBuffer = baroCadSourceToGLB(preset.source, DEFAULT_NATIVE_PARSE_OPTIONS, {
      includeSourceText: false,
    });
    const glbBytes = glbBuffer.byteLength;

    const unitScale = INTERCHANGE_UNIT_SCALE[input.stlUnit] * 1000;
    let totalVerts = 0;
    let totalIdx = 0;
    for (const surf of parsed.surfaces) {
      totalVerts += surf.mesh.positions.length;
      totalIdx += surf.mesh.indices.length;
    }
    const mergedPos = new Float64Array(totalVerts);
    const mergedIdx = new Uint32Array(totalIdx);
    const groups: { name: string; indices: Uint32Array }[] = [];
    let vOff = 0;
    let iOff = 0;
    for (const surf of parsed.surfaces) {
      const baseVertex = vOff / 3;
      const srcPos = surf.mesh.positions;
      for (let i = 0; i < srcPos.length; i++) mergedPos[vOff + i] = srcPos[i] * unitScale;
      const groupIdx = new Uint32Array(surf.mesh.indices.length);
      for (let k = 0; k < surf.mesh.indices.length; k++) {
        const shifted = surf.mesh.indices[k] + baseVertex;
        mergedIdx[iOff + k] = shifted;
        groupIdx[k] = shifted;
      }
      groups.push({ name: surf.surfaceId, indices: groupIdx });
      vOff += srcPos.length;
      iOff += surf.mesh.indices.length;
    }
    const stlBytes = input.stlVariant === 'ascii-named-faces'
      ? encodeNamedFaceAsciiStl(mergedPos, groups).byteLength
      : encodeBinaryStl(mergedPos, mergedIdx).byteLength;

    const imported = importIGES(igesText, {
      sourceId: `${preset.documentId}_rt`,
      modelName: `${preset.documentId}_reimport`,
      idPrefix: 'rt',
      maximumEntities: 16,
      maximumRecords: 8192,
    });
    const validatedReport = validateIGESImport(imported);
    const matrix: InterchangeComparisonMatrix = {
      rows: [
        { format: 'iges', fidelity: 'exact-nurbs-geometry', outputLengthUnit: 'mm', outputBytes: igesBytes },
        { format: 'glb', fidelity: 'approximated-mesh', outputLengthUnit: 'm', outputBytes: glbBytes },
        { format: 'stl', fidelity: 'approximated-mesh', outputLengthUnit: input.stlUnit, outputBytes: stlBytes },
      ],
    };

    return {
      valid: true,
      error: null,
      documentId: preset.documentId,
      igesText,
      igesExportReport: igesReport,
      igesImportReport: validatedReport,
      roundTripVerified:
        validatedReport.quality.nativeGeometryValidated &&
        validatedReport.entityCount === igesReport.objects.length,
      matrix,
      igesBytes,
      glbBytes,
      stlBytes,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      documentId: preset.documentId,
      igesText: '',
      igesExportReport: null,
      igesImportReport: null,
      roundTripVerified: false,
      matrix: null,
      igesBytes: 0,
      glbBytes: 0,
      stlBytes: 0,
    };
  }
}
