export type MateGuardLocale = 'en' | 'ko';

export type CanonicalMateKind =
  | 'fastened'
  | 'revolute'
  | 'slider'
  | 'planar'
  | 'cylindrical'
  | 'pin-slot'
  | 'ball'
  | 'coincident'
  | 'concentric'
  | 'distance'
  | 'angle'
  | 'parallel'
  | 'perpendicular'
  | 'tangent'
  | 'symmetric'
  | 'cam';

export type MateGeometryKind = 'planar-face' | 'cylindrical-face' | 'axis' | 'point' | 'edge';

export const CANONICAL_MATE_KINDS: readonly CanonicalMateKind[] = [
  'fastened',
  'revolute',
  'slider',
  'planar',
  'cylindrical',
  'pin-slot',
  'ball',
  'coincident',
  'concentric',
  'distance',
  'angle',
  'parallel',
  'perpendicular',
  'tangent',
  'symmetric',
  'cam',
];

const ELIGIBLE_GEOMETRY_BY_KIND: Readonly<Record<CanonicalMateKind, readonly MateGeometryKind[]>> = {
  fastened: ['planar-face', 'cylindrical-face', 'point'],
  revolute: ['cylindrical-face', 'axis'],
  slider: ['planar-face', 'edge', 'axis'],
  planar: ['planar-face'],
  cylindrical: ['cylindrical-face', 'axis'],
  'pin-slot': ['cylindrical-face', 'edge', 'axis'],
  ball: ['point'],
  coincident: ['planar-face', 'point', 'edge'],
  concentric: ['cylindrical-face', 'axis'],
  distance: ['planar-face', 'edge', 'point', 'axis'],
  angle: ['planar-face', 'edge', 'axis'],
  parallel: ['planar-face', 'edge', 'axis'],
  perpendicular: ['planar-face', 'edge', 'axis'],
  tangent: ['planar-face', 'cylindrical-face', 'edge'],
  symmetric: ['planar-face', 'edge', 'point'],
  cam: ['cylindrical-face', 'edge'],
};

const WARNING_MESSAGES: Readonly<
  Record<MateGuardLocale, Readonly<Record<string, string>>>
> = {
  en: {
    NOT_CONNECTED: 'Selected components are not yet fully connected.',
    MASSLESS_BASE: 'Base component has no assigned mass; inertia uses default values.',
  },
  ko: {
    NOT_CONNECTED: '선택한 컴포넌트가 아직 완전히 연결되지 않았습니다.',
    MASSLESS_BASE: '기준 부품의 질량이 지정되지 않아 기본 관성값을 사용합니다.',
  },
};

export interface PendingMatePreview {
  readonly kind: CanonicalMateKind;
  readonly firstRefId: string;
  readonly secondRefId: string;
  readonly status: 'preview';
  readonly activePanel: 'mates';
  readonly requiresConfirmation: true;
  readonly canCommit: boolean;
}

export function listMateKindsForMode(_mode: 'create' | 'edit'): readonly CanonicalMateKind[] {
  return CANONICAL_MATE_KINDS;
}

export function isGeometryEligibleForMate(
  kind: CanonicalMateKind,
  geometry: MateGeometryKind,
): boolean {
  return ELIGIBLE_GEOMETRY_BY_KIND[kind].includes(geometry);
}

export function createPendingMatePreview(params: {
  readonly kind: CanonicalMateKind;
  readonly firstRefId: string;
  readonly firstGeometry: MateGeometryKind;
  readonly secondRefId: string;
  readonly secondGeometry: MateGeometryKind;
}): PendingMatePreview {
  const canCommit =
    params.firstRefId !== params.secondRefId &&
    isGeometryEligibleForMate(params.kind, params.firstGeometry) &&
    isGeometryEligibleForMate(params.kind, params.secondGeometry);

  return {
    kind: params.kind,
    firstRefId: params.firstRefId,
    secondRefId: params.secondRefId,
    status: 'preview',
    activePanel: 'mates',
    requiresConfirmation: true,
    canCommit,
  };
}

export function formatMateWarning(
  code: string,
  locale: MateGuardLocale = 'en',
): string {
  return WARNING_MESSAGES[locale][code] ?? code;
}
