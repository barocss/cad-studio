export interface PlanarFaceCandidate {
  id: string;
  nativeToken?: string | null;
  isPlanar: boolean;
  isAmbiguous?: boolean;
  normal: [number, number, number];
  origin: [number, number, number];
  areaMm2: number;
  sourceFeatureId?: string | null;
}

export type FaceRefResolution =
  | {
      ok: true;
      mode: 'native-token' | 'planar-fallback';
      faceId: string;
      nativeToken: string | null;
      plane: {
        normal: [number, number, number];
        origin: [number, number, number];
      };
    }
  | {
      ok: false;
      code: 'BAD_REFERENCE';
      reason: 'missing' | 'non-planar' | 'zero-area';
    };

function isFiniteVec3(v: [number, number, number]): boolean {
  return (
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Number.isFinite(v[2])
  );
}

function vecLength(v: [number, number, number]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

export function resolveExtrudeJoinFaceRef(
  candidate: PlanarFaceCandidate | null | undefined,
  nativeLookupValid: boolean,
): FaceRefResolution {
  if (!candidate) {
    return { ok: false, code: 'BAD_REFERENCE', reason: 'missing' };
  }
  if (!candidate.isPlanar || !isFiniteVec3(candidate.normal) || !isFiniteVec3(candidate.origin)) {
    return { ok: false, code: 'BAD_REFERENCE', reason: 'non-planar' };
  }
  const len = vecLength(candidate.normal);
  if (len <= 1e-6 || !Number.isFinite(candidate.areaMm2) || candidate.areaMm2 <= 0) {
    return { ok: false, code: 'BAD_REFERENCE', reason: 'zero-area' };
  }

  const normalizedNormal: [number, number, number] = [
    candidate.normal[0] / len,
    candidate.normal[1] / len,
    candidate.normal[2] / len,
  ];

  const hasValidNative =
    nativeLookupValid &&
    !candidate.isAmbiguous &&
    typeof candidate.nativeToken === 'string' &&
    candidate.nativeToken.trim().length > 0;

  if (hasValidNative) {
    return {
      ok: true,
      mode: 'native-token',
      faceId: candidate.id,
      nativeToken: candidate.nativeToken!.trim(),
      plane: {
        normal: normalizedNormal,
        origin: [...candidate.origin],
      },
    };
  }

  return {
    ok: true,
    mode: 'planar-fallback',
    faceId: candidate.id,
    nativeToken: null,
    plane: {
      normal: normalizedNormal,
      origin: [...candidate.origin],
    },
  };
}
