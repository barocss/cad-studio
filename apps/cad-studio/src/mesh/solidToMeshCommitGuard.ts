import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type MeshToastLocale = StudioLocale;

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
  if (!validateRenderMeshBuffer(options.mesh)) {
    return {
      toast: studioT(options.locale, 'toast.solidToMeshInvalid'),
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
      toast: studioT(options.locale, 'toast.solidToMeshKernelFailed'),
      committed: false,
      rolledBack: true,
      bodiesStale: false,
    };
  }
  return {
    toast: studioT(options.locale, 'toast.solidToMeshSuccess'),
    committed: true,
    rolledBack: false,
    bodiesStale: false,
  };
}
