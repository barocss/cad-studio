import { meshBrepError } from '@barocss/cad';
import { readZipEntries } from './releaseEvidenceBundle';

export const MAX_3MF_COMPONENT_DEPTH = 32;
export const MAX_3MF_TRIANGLES = 1_000_000;
export const MAX_3MF_VERTICES = 2_000_000;
export const MAX_3MF_VISITS = 50_000;

export type ThreeMfMeshUnit = 'mm' | 'cm' | 'm' | 'in';

export interface ParsedThreeMfMesh {
  readonly positions: Float64Array;
  readonly indices: number[];
  readonly unit: ThreeMfMeshUnit;
  readonly objectCount: number;
  readonly triangleCount: number;
}

interface RawMeshObject {
  readonly id: string;
  readonly vertices: number[];
  readonly triangles: number[];
  readonly components: { readonly objectId: string; readonly transform: readonly number[] | null }[];
}

function parseXmlAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return attrs;
}

function parseThreeMfTransform(raw: string | undefined): readonly number[] | null {
  if (!raw) return null;
  const nums = raw.trim().split(/\s+/).map(Number);
  if (nums.length !== 12 || nums.some(v => !Number.isFinite(v))) return null;
  return nums;
}

function multiplyThreeMfTransform(a: readonly number[], b: readonly number[]): number[] {
  // 3MF 4x3 row-vector transform: [m00 m01 m02  m10 m11 m12  m20 m21 m22  m30 m31 m32]
  // v' = v * M, so (v * A) * B = v * (A * B)
  const out = new Array<number>(12);
  for (let row = 0; row < 3; row++) {
    const r0 = a[row * 3], r1 = a[row * 3 + 1], r2 = a[row * 3 + 2];
    out[row * 3] = r0 * b[0] + r1 * b[3] + r2 * b[6];
    out[row * 3 + 1] = r0 * b[1] + r1 * b[4] + r2 * b[7];
    out[row * 3 + 2] = r0 * b[2] + r1 * b[5] + r2 * b[8];
  }
  const t0 = a[9], t1 = a[10], t2 = a[11];
  out[9] = t0 * b[0] + t1 * b[3] + t2 * b[6] + b[9];
  out[10] = t0 * b[1] + t1 * b[4] + t2 * b[7] + b[10];
  out[11] = t0 * b[2] + t1 * b[5] + t2 * b[8] + b[11];
  return out;
}

function mapThreeMfUnit(rawUnit: string | undefined): { unit: ThreeMfMeshUnit; preScale: number } {
  const u = (rawUnit ?? 'millimeter').trim().toLowerCase();
  if (u === 'centimeter' || u === 'cm') return { unit: 'cm', preScale: 1 };
  if (u === 'meter' || u === 'metre' || u === 'm') return { unit: 'm', preScale: 1 };
  if (u === 'inch' || u === 'in') return { unit: 'in', preScale: 1 };
  if (u === 'foot' || u === 'ft') return { unit: 'in', preScale: 12 };
  if (u === 'micron') return { unit: 'mm', preScale: 0.001 };
  return { unit: 'mm', preScale: 1 };
}

/**
 * Parses a `.3mf` ZIP archive (`3D/3dmodel.model`) into triangles compatible with Studio's
 * mesh import pipeline (`MeshQuestion`). Supports `<mesh>`, `<components>`, and `<build>`
 * 3x4 affine transforms with ZIP-bomb-safe decompression.
 */
export async function readThreeMfMeshFile(bytes: Uint8Array): Promise<ParsedThreeMfMesh> {
  const entries = await readZipEntries(bytes);
  let modelBytes: Uint8Array | null = null;
  for (const [name, data] of entries) {
    const normalized = name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    if (normalized === '3d/3dmodel.model' || normalized.endsWith('/3dmodel.model') || normalized.endsWith('.model')) {
      modelBytes = data;
      if (normalized === '3d/3dmodel.model') break;
    }
  }
  if (!modelBytes) {
    throw meshBrepError('the 3MF archive does not contain a 3D/3dmodel.model mesh file');
  }

  const xml = new TextDecoder('utf-8').decode(modelBytes);
  const modelTag = /<model\b[^>]*>/i.exec(xml)?.[0] ?? '';
  const { unit, preScale } = mapThreeMfUnit(parseXmlAttrs(modelTag).unit);

  const objects = new Map<string, RawMeshObject>();
  const objectRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let objMatch: RegExpExecArray | null;
  while ((objMatch = objectRe.exec(xml)) !== null) {
    const attrs = parseXmlAttrs(objMatch[1]);
    const id = attrs.id;
    if (!id) continue;
    const body = objMatch[2];
    const vertices: number[] = [];
    const triangles: number[] = [];
    const components: { readonly objectId: string; readonly transform: readonly number[] | null }[] = [];

    const meshMatch = /<mesh\b[^>]*>([\s\S]*?)<\/mesh>/i.exec(body);
    if (meshMatch) {
      const meshXml = meshMatch[1];
      const vRe = /<vertex\b([^>]*)\/?\s*>/gi;
      let vm: RegExpExecArray | null;
      while ((vm = vRe.exec(meshXml)) !== null) {
        const va = parseXmlAttrs(vm[1]);
        if (
          va.x === undefined || va.x.trim() === ''
          || va.y === undefined || va.y.trim() === ''
          || va.z === undefined || va.z.trim() === ''
        ) {
          throw meshBrepError(`the 3MF object "${id}" contains a vertex with missing coordinates`);
        }
        const x = Number(va.x);
        const y = Number(va.y);
        const z = Number(va.z);
        const sx = x * preScale;
        const sy = y * preScale;
        const sz = z * preScale;
        if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz)) {
          throw meshBrepError(`the 3MF object "${id}" contains a non-finite vertex coordinate`);
        }
        if (vertices.length / 3 >= MAX_3MF_VERTICES) {
          throw meshBrepError(`the 3MF object "${id}" exceeds the maximum vertex limit (${MAX_3MF_VERTICES})`);
        }
        vertices.push(sx, sy, sz);
      }
      const vCount = Math.floor(vertices.length / 3);
      const tRe = /<triangle\b([^>]*)\/?\s*>/gi;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(meshXml)) !== null) {
        const ta = parseXmlAttrs(tm[1]);
        const v1 = Number(ta.v1);
        const v2 = Number(ta.v2);
        const v3 = Number(ta.v3);
        if (
          Number.isInteger(v1) && Number.isInteger(v2) && Number.isInteger(v3)
          && v1 >= 0 && v2 >= 0 && v3 >= 0
          && v1 < vCount && v2 < vCount && v3 < vCount
          && v1 !== v2 && v2 !== v3 && v1 !== v3
        ) {
          if (triangles.length / 3 >= MAX_3MF_TRIANGLES) {
            throw meshBrepError(`the 3MF object "${id}" exceeds the maximum triangle limit (${MAX_3MF_TRIANGLES})`);
          }
          triangles.push(v1, v2, v3);
        }
      }
    }

    const compRe = /<component\b([^>]*)\/?\s*>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = compRe.exec(body)) !== null) {
      const ca = parseXmlAttrs(cm[1]);
      if (ca.objectid) {
        components.push({ objectId: ca.objectid, transform: parseThreeMfTransform(ca.transform) });
      }
    }

    objects.set(id, { id, vertices, triangles, components });
  }

  const outPositions: number[] = [];
  const outIndices: number[] = [];
  const visiting = new Set<string>();
  let totalVisits = 0;
  let emittedVertices = 0;
  let emittedTriangles = 0;
  let emittedObjects = 0;

  const emitObject = (objectId: string, transform: readonly number[] | null, depth: number) => {
    if (visiting.has(objectId)) {
      throw meshBrepError(`the 3MF archive contains a cyclic <component> reference involving object "${objectId}"`);
    }
    if (depth > MAX_3MF_COMPONENT_DEPTH) {
      throw meshBrepError(`the 3MF <component> nesting depth exceeds the maximum limit (${MAX_3MF_COMPONENT_DEPTH})`);
    }
    totalVisits += 1;
    if (totalVisits > MAX_3MF_VISITS) {
      throw meshBrepError(`the 3MF <component> expansion exceeds the maximum visit limit (${MAX_3MF_VISITS})`);
    }
    const obj = objects.get(objectId);
    if (!obj) return;

    visiting.add(objectId);
    try {
      const vCount = Math.floor(obj.vertices.length / 3);
      const tCount = Math.floor(obj.triangles.length / 3);
      if (vCount >= 3 && tCount >= 1) {
        if (emittedVertices + vCount > MAX_3MF_VERTICES) {
          throw meshBrepError(`the 3MF mesh exceeds the maximum vertex limit (${MAX_3MF_VERTICES})`);
        }
        if (emittedTriangles + tCount > MAX_3MF_TRIANGLES) {
          throw meshBrepError(`the 3MF mesh exceeds the maximum triangle limit (${MAX_3MF_TRIANGLES})`);
        }
        const baseVertex = emittedVertices;
        for (let i = 0; i < vCount; i++) {
          const x = obj.vertices[i * 3];
          const y = obj.vertices[i * 3 + 1];
          const z = obj.vertices[i * 3 + 2];
          if (transform) {
            const tx = x * transform[0] + y * transform[3] + z * transform[6] + transform[9];
            const ty = x * transform[1] + y * transform[4] + z * transform[7] + transform[10];
            const tz = x * transform[2] + y * transform[5] + z * transform[8] + transform[11];
            if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) {
              throw meshBrepError(`the 3MF object "${objectId}" produced a non-finite transformed vertex`);
            }
            outPositions.push(tx, ty, tz);
          } else {
            outPositions.push(x, y, z);
          }
        }
        for (let i = 0; i < obj.triangles.length; i++) {
          outIndices.push(baseVertex + obj.triangles[i]);
        }
        emittedVertices += vCount;
        emittedTriangles += tCount;
        emittedObjects += 1;
      }
      for (const comp of obj.components) {
        const nextTransform = comp.transform && transform
          ? multiplyThreeMfTransform(comp.transform, transform)
          : comp.transform ?? transform;
        emitObject(comp.objectId, nextTransform, depth + 1);
      }
    } finally {
      visiting.delete(objectId);
    }
  };

  const buildMatch = /<build\b[^>]*>([\s\S]*?)<\/build>/i.exec(xml);
  const buildItems: { objectId: string; transform: readonly number[] | null }[] = [];
  if (buildMatch) {
    const itemRe = /<item\b([^>]*)\/?\s*>/gi;
    let im: RegExpExecArray | null;
    while ((im = itemRe.exec(buildMatch[1])) !== null) {
      const ia = parseXmlAttrs(im[1]);
      if (ia.objectid) {
        buildItems.push({ objectId: ia.objectid, transform: parseThreeMfTransform(ia.transform) });
      }
    }
  }

  if (buildItems.length > 0) {
    for (const item of buildItems) emitObject(item.objectId, item.transform, 0);
  } else {
    for (const obj of objects.values()) {
      if (obj.vertices.length >= 9 && obj.triangles.length >= 3) emitObject(obj.id, null, 0);
    }
  }

  if (outPositions.length < 9 || outIndices.length < 3) {
    throw meshBrepError('the 3MF file has no triangles');
  }

  return {
    positions: Float64Array.from(outPositions),
    indices: outIndices,
    unit,
    objectCount: emittedObjects,
    triangleCount: Math.floor(outIndices.length / 3),
  };
}
