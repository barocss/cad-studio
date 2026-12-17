export type MeshToastLocale = 'en' | 'ko';

export interface RenderMeshBuffer {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

export interface SolidToMeshResult {
  toast: string | null;
  committed: boolean;
  rolledBack: boolean;
  bodiesStale: boolean;
}

const MESH_MESSAGES: Record<MeshToastLocale, { success: string; invalidMesh: string; kernelFailed: string }> = {
  en: {
    success: 'Converted solid body to mesh.',
    invalidMesh: 'Unable to convert: render mesh data is incomplete or invalid.',
    kernelFailed: 'Mesh conversion failed in the kernel. Changes were rolled back.',
  },
  ko: {
    success: '솔리드 바디를 메시로 변환했습니다.',
    invalidMesh: '변환할 수 없습니다: 렌더 메시 데이터가 불완전하거나 올바르지 않습니다.',
    kernelFailed: '커널 메시 변환에 실패하여 변경 사항을 되돌렸습니다.',
  },
};

export function validateRenderMeshBuffer(mesh: RenderMeshBuffer): boolean {
  if (mesh.positions.length === 0 || mesh.positions.length % 3 !== 0) {
    return false;
  }
  if (mesh.indices.length === 0 || mesh.indices.length % 3 !== 0) {
    return false;
  }
  const vertexCount = mesh.positions.length / 3;
  for (let i = 0; i < mesh.positions.length; i += 1) {
    if (!Number.isFinite(mesh.positions[i])) {
      return false;
    }
  }
  for (let i = 0; i < mesh.indices.length; i += 1) {
    const idx = mesh.indices[i];
    if (!Number.isInteger(idx) || idx < 0 || idx >= vertexCount) {
      return false;
    }
  }
  return true;
}

export function resolveSolidToMeshOutcome(options: {
  mesh: RenderMeshBuffer;
  kernelBuildStatus: 'pending' | 'success' | 'error';
  locale: MeshToastLocale;
}): SolidToMeshResult {
  const copy = MESH_MESSAGES[options.locale];
  if (!validateRenderMeshBuffer(options.mesh)) {
    return {
      toast: copy.invalidMesh,
      committed: false,
      rolledBack: true,
      bodiesStale: false,
    };
  }
  if (options.kernelBuildStatus === 'pending') {
    return {
      toast: null,
      committed: false,
      rolledBack: false,
      bodiesStale: false,
    };
  }
  if (options.kernelBuildStatus === 'error') {
    return {
      toast: copy.kernelFailed,
      committed: false,
      rolledBack: true,
      bodiesStale: false,
    };
  }
  return {
    toast: copy.success,
    committed: true,
    rolledBack: false,
    bodiesStale: false,
  };
}
