export type ViewportCaptureLocale = 'en' | 'ko';

export type ViewportCaptureFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export type ViewportCapturePrivacyMode = 'minimal' | 'workspace' | 'full';

export type SelectionTargetKind = 'entity' | 'face' | 'edge' | 'vertex' | 'part' | 'sketch';

export interface ViewportCameraState {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly projection: 'perspective' | 'orthographic';
  readonly fovDeg?: number;
}

export interface ViewportSectionPlane {
  readonly enabled: boolean;
  readonly origin: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
}

export interface ViewportSelectionRef {
  readonly kind: SelectionTargetKind;
  readonly rawId: string;
  readonly canonicalRef: string;
}

export interface ViewportCaptureRequest {
  readonly format?: ViewportCaptureFormat;
  readonly width?: number;
  readonly height?: number;
  readonly privacyMode?: ViewportCapturePrivacyMode;
  readonly includeSectionPlane?: boolean;
  readonly oauthScopes: readonly string[];
}

export interface ViewportCaptureNormalizedRequest {
  readonly format: ViewportCaptureFormat;
  readonly width: number;
  readonly height: number;
  readonly privacyMode: ViewportCapturePrivacyMode;
  readonly includeSectionPlane: boolean;
}

export type ViewportCaptureValidationResult =
  | { readonly ok: true; readonly request: ViewportCaptureNormalizedRequest }
  | {
      readonly ok: false;
      readonly code: 'missing-scope' | 'invalid-format' | 'invalid-dimensions';
      readonly message: string;
    };

export interface ViewportCaptureContextInput {
  readonly imageBase64: string;
  readonly mimeType: ViewportCaptureFormat;
  readonly width: number;
  readonly height: number;
  readonly camera: ViewportCameraState;
  readonly workspaceId: string;
  readonly documentId: string;
  readonly documentRevision: number;
  readonly documentTitle?: string;
  readonly ownerHandle?: string;
  readonly sectionPlane?: ViewportSectionPlane | null;
  readonly selections: readonly { readonly kind: SelectionTargetKind; readonly rawId: string }[];
  readonly privacyMode: ViewportCapturePrivacyMode;
}

export interface ViewportCaptureContextPayload {
  readonly tool: 'studio_viewport_capture';
  readonly image: {
    readonly mimeType: ViewportCaptureFormat;
    readonly width: number;
    readonly height: number;
    readonly base64: string;
  };
  readonly camera: ViewportCameraState;
  readonly sectionPlane: ViewportSectionPlane | null;
  readonly context: {
    readonly workspaceId: string;
    readonly documentRevision: number;
    readonly documentId?: string;
    readonly documentTitle?: string;
    readonly ownerHandle?: string;
    readonly privacyMode: ViewportCapturePrivacyMode;
  };
  readonly selectionRefs: readonly ViewportSelectionRef[];
}

export const VIEWPORT_CAPTURE_LABELS: Record<
  ViewportCaptureLocale,
  {
    readonly missingScope: string;
    readonly invalidFormat: string;
    readonly invalidDimensions: string;
  }
> = {
  en: {
    missingScope: 'OAuth session lacks studio:capture or studio:read scope',
    invalidFormat: 'Unsupported capture image format',
    invalidDimensions: 'Capture dimensions must be between 128 and 2560 pixels',
  },
  ko: {
    missingScope: 'OAuth 세션에 studio:capture 또는 studio:read 권한이 없습니다',
    invalidFormat: '지원하지 않는 캡처 이미지 포맷입니다',
    invalidDimensions: '캡처 해상도는 128px 이상 2560px 이하이어야 합니다',
  },
};

const ALLOWED_FORMATS: readonly ViewportCaptureFormat[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
];
const MIN_CAPTURE_PX = 128;
const MAX_CAPTURE_PX = 2560;
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 720;

export function hasCaptureScope(oauthScopes: readonly string[]): boolean {
  return oauthScopes.includes('studio:capture') || oauthScopes.includes('studio:read');
}

export function formatCanonicalSelectionRef(
  kind: SelectionTargetKind,
  rawId: string,
): ViewportSelectionRef {
  const cleaned = rawId.trim();
  const prefix = `${kind}:`;
  const canonicalRef = cleaned.startsWith(prefix) ? cleaned : `${prefix}${cleaned}`;
  const normalizedRaw = cleaned.startsWith(prefix) ? cleaned.slice(prefix.length) : cleaned;
  return {
    kind,
    rawId: normalizedRaw,
    canonicalRef,
  };
}

export function validateViewportCaptureRequest(
  request: ViewportCaptureRequest,
  locale: ViewportCaptureLocale = 'en',
): ViewportCaptureValidationResult {
  const labels = VIEWPORT_CAPTURE_LABELS[locale];
  if (!hasCaptureScope(request.oauthScopes)) {
    return {
      ok: false,
      code: 'missing-scope',
      message: labels.missingScope,
    };
  }

  const format = request.format ?? 'image/png';
  if (!ALLOWED_FORMATS.includes(format)) {
    return {
      ok: false,
      code: 'invalid-format',
      message: labels.invalidFormat,
    };
  }

  const width = request.width ?? DEFAULT_WIDTH;
  const height = request.height ?? DEFAULT_HEIGHT;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < MIN_CAPTURE_PX ||
    width > MAX_CAPTURE_PX ||
    height < MIN_CAPTURE_PX ||
    height > MAX_CAPTURE_PX
  ) {
    return {
      ok: false,
      code: 'invalid-dimensions',
      message: labels.invalidDimensions,
    };
  }

  return {
    ok: true,
    request: {
      format,
      width,
      height,
      privacyMode: request.privacyMode ?? 'minimal',
      includeSectionPlane: request.includeSectionPlane ?? true,
    },
  };
}

export function buildViewportCapturePayload(
  input: ViewportCaptureContextInput,
): ViewportCaptureContextPayload {
  const selectionRefs = input.selections
    .filter((item) => item.rawId.trim().length > 0)
    .map((item) => formatCanonicalSelectionRef(item.kind, item.rawId));

  const context: {
    workspaceId: string;
    documentRevision: number;
    documentId?: string;
    documentTitle?: string;
    ownerHandle?: string;
    privacyMode: ViewportCapturePrivacyMode;
  } = {
    workspaceId: input.workspaceId,
    documentRevision: input.documentRevision,
    privacyMode: input.privacyMode,
  };

  if (input.privacyMode === 'workspace' || input.privacyMode === 'full') {
    context.documentId = input.documentId;
  }
  if (input.privacyMode === 'full') {
    if (input.documentTitle) {
      context.documentTitle = input.documentTitle;
    }
    if (input.ownerHandle) {
      context.ownerHandle = input.ownerHandle;
    }
  }

  return {
    tool: 'studio_viewport_capture',
    image: {
      mimeType: input.mimeType,
      width: input.width,
      height: input.height,
      base64: input.imageBase64,
    },
    camera: input.camera,
    sectionPlane: input.sectionPlane ?? null,
    context,
    selectionRefs,
  };
}
