/**
 * Pure browser-safe Fetch client for BaroCSS Cloud CAD API (Phase 3.1).
 *
 * Zero `node:*` imports. Supports authenticated cloud projects, immutable
 * `.bcad` revisions, share-link minting, and public read-only share review
 * comments (`GET/POST /v1/shares/:token[/comments]`).
 */

export const DEFAULT_CLOUD_API_BASE_URL = 'https://api.barocss.com';
export const DEFAULT_STUDIO_ORIGIN = 'https://cad.barocss.com';
export const CLOUD_SETTINGS_STORAGE_KEY = 'barocss.cloudWorkspace.v1';
export const CLOUD_REVIEW_AUTHOR_STORAGE_KEY = 'barocss.cloudReviewAuthor.v1';

const SHARE_TOKEN_PREFIX = 'bcs_share_';
const ALLOWED_PROTOCOLS: ReadonlySet<string> = Object.freeze(new Set(['http:', 'https:']));

export type CloudFetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CloudWorkspaceSettings {
  readonly baseUrl: string;
  readonly apiKey: string;
}

export interface AnchorXYZ {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CloudProject {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly latestRevisionNumber: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CloudRevisionSummary {
  readonly id: string;
  readonly projectId: string;
  readonly revisionNumber: number;
  readonly message: string | null;
  readonly contentHash: string;
  readonly createdAt: string;
}

export interface ShareLinkMetadata {
  readonly id: string;
  readonly projectId: string;
  readonly revisionNumber: number | null;
  readonly tokenPrefix: string;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

export interface ReviewComment {
  readonly id: string;
  readonly shareLinkId: string;
  readonly projectId: string;
  readonly revisionNumber: number | null;
  readonly author: string;
  readonly body: string;
  readonly anchor: AnchorXYZ | null;
  readonly createdAt: string;
}

export interface PublicSharedProject {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly latestRevisionNumber: number;
  readonly updatedAt: string;
}

export interface PublicSharedRevision {
  readonly id: string;
  readonly revisionNumber: number;
  readonly message: string | null;
  readonly contentHash: string;
  readonly createdAt: string;
}

export interface ListProjectsResponse {
  readonly ok: true;
  readonly projects: readonly CloudProject[];
}

export interface CreateProjectInput {
  readonly name: string;
  readonly document: Readonly<Record<string, unknown>>;
  readonly description?: string;
  readonly message?: string;
}

export interface CreateProjectResponse {
  readonly ok: true;
  readonly project: CloudProject;
  readonly revision: CloudRevisionSummary;
}

export interface GetProjectResponse {
  readonly ok: true;
  readonly project: CloudProject;
  readonly revision: CloudRevisionSummary;
  readonly document: Readonly<Record<string, unknown>>;
}

export interface CreateRevisionInput {
  readonly document: Readonly<Record<string, unknown>>;
  readonly message?: string;
}

export interface CreateRevisionResponse {
  readonly ok: true;
  readonly project: CloudProject;
  readonly revision: CloudRevisionSummary;
}

export interface ListRevisionsResponse {
  readonly ok: true;
  readonly projectId: string;
  readonly revisions: readonly CloudRevisionSummary[];
}

export interface CreateShareLinkInput {
  readonly revisionNumber?: number;
  readonly expiresInHours?: number;
}

export interface CreateShareLinkResponse {
  readonly ok: true;
  readonly shareToken: string;
  readonly sharePath: string;
  readonly share: ShareLinkMetadata;
}

export interface GetPublicShareResponse {
  readonly ok: true;
  readonly share: ShareLinkMetadata;
  readonly project: PublicSharedProject;
  readonly revision: PublicSharedRevision;
  readonly document: Readonly<Record<string, unknown>>;
  readonly comments: readonly ReviewComment[];
}

export interface ListShareCommentsResponse {
  readonly ok: true;
  readonly projectId: string;
  readonly shareId: string;
  readonly comments: readonly ReviewComment[];
}

export interface PostShareCommentInput {
  readonly author: string;
  readonly body: string;
  readonly anchor?: AnchorXYZ;
}

export interface PostShareCommentResponse {
  readonly ok: true;
  readonly comment: ReviewComment;
}

export interface CloudClientOptions {
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly fetch?: CloudFetchFn;
}

export interface BuildReviewShareUrlOptions {
  readonly shareToken: string;
  readonly cloudBaseUrl?: string;
  readonly appOrigin?: string;
  readonly includeCloudParam?: boolean;
}

export interface ParsedReviewShareParams {
  readonly shareToken: string;
  readonly cloudBaseUrl: string;
  readonly hasCustomCloud: boolean;
}

export interface BarocssCloudClient {
  readonly baseUrl: string;
  listProjects(): Promise<ListProjectsResponse>;
  createProject(input: CreateProjectInput): Promise<CreateProjectResponse>;
  getProject(projectId: string): Promise<GetProjectResponse>;
  createRevision(projectId: string, input: CreateRevisionInput): Promise<CreateRevisionResponse>;
  listRevisions(projectId: string): Promise<ListRevisionsResponse>;
  createShareLink(projectId: string, input?: CreateShareLinkInput): Promise<CreateShareLinkResponse>;
  getPublicShare(shareToken: string): Promise<GetPublicShareResponse>;
  listShareComments(shareToken: string): Promise<ListShareCommentsResponse>;
  postShareComment(shareToken: string, input: PostShareCommentInput): Promise<PostShareCommentResponse>;
}

export class CloudApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'CloudApiError';
    this.status = status;
    this.code = code;
  }
}

function getBrowserStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted/private-browsing storage errors.
  }
  return null;
}

/**
 * Normalizes and validates a Cloud API base URL (`http://` or `https://`),
 * stripping any trailing slashes. Falls back to `DEFAULT_CLOUD_API_BASE_URL`
 * when empty. Throws `CloudApiError(400, ...)` if a non-empty URL is invalid.
 */
export function normalizeCloudBaseUrl(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_CLOUD_API_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CloudApiError(400, 'INVALID_CLOUD_URL', `Invalid cloud API URL: ${trimmed}`);
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new CloudApiError(400, 'INVALID_CLOUD_URL', `Cloud API URL must use http:// or https://: ${trimmed}`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function loadCloudWorkspaceSettings(
  envBaseUrl?: string,
  storage?: StorageLike | null,
): CloudWorkspaceSettings {
  const fallbackBase = (() => {
    try {
      return normalizeCloudBaseUrl(envBaseUrl);
    } catch {
      return DEFAULT_CLOUD_API_BASE_URL;
    }
  })();

  const store = getBrowserStorage(storage);
  if (!store) {
    return Object.freeze({ baseUrl: fallbackBase, apiKey: '' });
  }
  try {
    const raw = store.getItem(CLOUD_SETTINGS_STORAGE_KEY);
    if (!raw) return Object.freeze({ baseUrl: fallbackBase, apiKey: '' });
    const parsed = JSON.parse(raw) as { baseUrl?: unknown; apiKey?: unknown };
    const baseUrl = typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
      ? normalizeCloudBaseUrl(parsed.baseUrl)
      : fallbackBase;
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
    return Object.freeze({ baseUrl, apiKey });
  } catch {
    return Object.freeze({ baseUrl: fallbackBase, apiKey: '' });
  }
}

export function saveCloudWorkspaceSettings(
  settings: CloudWorkspaceSettings,
  storage?: StorageLike | null,
): CloudWorkspaceSettings {
  const normalized: CloudWorkspaceSettings = Object.freeze({
    baseUrl: normalizeCloudBaseUrl(settings.baseUrl),
    apiKey: settings.apiKey.trim(),
  });
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(CLOUD_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota / privacy mode failures.
    }
  }
  return normalized;
}

export function clearCloudWorkspaceSettings(storage?: StorageLike | null): void {
  const store = getBrowserStorage(storage);
  if (!store) return;
  try {
    store.removeItem(CLOUD_SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

export function loadSavedReviewAuthor(storage?: StorageLike | null): string {
  const store = getBrowserStorage(storage);
  if (!store) return '';
  try {
    return (store.getItem(CLOUD_REVIEW_AUTHOR_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveReviewAuthor(author: string, storage?: StorageLike | null): void {
  const store = getBrowserStorage(storage);
  if (!store) return;
  const trimmed = author.trim();
  try {
    if (trimmed) store.setItem(CLOUD_REVIEW_AUTHOR_STORAGE_KEY, trimmed);
    else store.removeItem(CLOUD_REVIEW_AUTHOR_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Builds a shareable BaroCSS Review link (`<origin>/review/?share=<token>`).
 * Automatically includes `&cloud=<baseUrl>` whenever targeting a non-default
 * cloud API endpoint (such as local dev or a self-hosted deployment).
 */
export function buildPublicReviewShareUrl(options: BuildReviewShareUrlOptions): string {
  const token = options.shareToken.trim();
  if (!token) {
    throw new CloudApiError(400, 'INVALID_SHARE_TOKEN', 'Share token must be non-empty');
  }
  const rawOrigin = options.appOrigin
    ?? (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : DEFAULT_STUDIO_ORIGIN);
  const origin = rawOrigin.replace(/\/+$/, '');
  const url = new URL(`${origin}/review/`);
  url.searchParams.set('share', token);
  if (options.cloudBaseUrl) {
    const normalizedCloud = normalizeCloudBaseUrl(options.cloudBaseUrl);
    if (options.includeCloudParam || normalizedCloud !== DEFAULT_CLOUD_API_BASE_URL) {
      url.searchParams.set('cloud', normalizedCloud);
    }
  }
  return url.toString();
}

/**
 * Parses `?share=<token>` (and optional `&cloud=<baseUrl>`) from either a query
 * string (`?share=...`) or full URL (`https://cad.barocss.com/review/?share=...`).
 */
export function parseReviewShareParams(searchOrUrl: string): ParsedReviewShareParams | null {
  const trimmed = searchOrUrl.trim();
  if (!trimmed) return null;

  let params: URLSearchParams;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      params = new URL(trimmed).searchParams;
    } catch {
      return null;
    }
  } else {
    const queryIndex = trimmed.indexOf('?');
    const query = queryIndex >= 0 ? trimmed.slice(queryIndex + 1) : trimmed;
    params = new URLSearchParams(query);
  }

  const shareToken = (params.get('share') ?? '').trim();
  if (!shareToken) return null;

  const rawCloud = (params.get('cloud') ?? '').trim();
  if (!rawCloud) {
    return Object.freeze({
      shareToken,
      cloudBaseUrl: DEFAULT_CLOUD_API_BASE_URL,
      hasCustomCloud: false,
    });
  }

  try {
    const cloudBaseUrl = normalizeCloudBaseUrl(rawCloud);
    return Object.freeze({
      shareToken,
      cloudBaseUrl,
      hasCustomCloud: cloudBaseUrl !== DEFAULT_CLOUD_API_BASE_URL,
    });
  } catch {
    return null;
  }
}

export function isValidShareToken(token: string): boolean {
  return token.trim().startsWith(SHARE_TOKEN_PREFIX) && token.trim().length > SHARE_TOKEN_PREFIX.length;
}

interface CloudErrorEnvelope {
  readonly ok?: false;
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

async function parseJsonResponse<T>(response: Response, context: string): Promise<T> {
  const text = await response.text().catch(() => '');
  let parsed: unknown = null;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!response.ok) {
        throw new CloudApiError(response.status, 'HTTP_ERROR', `${context} failed (${response.status}): ${text.slice(0, 200)}`);
      }
      throw new CloudApiError(response.status, 'INVALID_JSON', `Cloud server returned non-JSON response for ${context}`);
    }
  }

  if (!response.ok) {
    const errEnv = (parsed && typeof parsed === 'object' ? parsed : null) as CloudErrorEnvelope | null;
    const code = typeof errEnv?.error?.code === 'string' ? errEnv.error.code : 'HTTP_ERROR';
    const message = typeof errEnv?.error?.message === 'string'
      ? errEnv.error.message
      : `${context} failed with HTTP ${response.status}`;
    throw new CloudApiError(response.status, code, message);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new CloudApiError(response.status, 'INVALID_RESPONSE', `Empty response payload for ${context}`);
  }

  return parsed as T;
}

export function createCloudClient(options: CloudClientOptions = {}): BarocssCloudClient {
  const baseUrl = normalizeCloudBaseUrl(options.baseUrl);
  const apiKey = (options.apiKey ?? '').trim();

  const resolveFetch = (): CloudFetchFn => {
    if (options.fetch) return options.fetch;
    if (typeof globalThis.fetch === 'function') {
      return (input, init) => globalThis.fetch(input, init);
    }
    throw new CloudApiError(0, 'FETCH_UNAVAILABLE', 'Fetch API is unavailable in this environment');
  };

  const requestJson = async <T>(
    path: string,
    init: {
      readonly method: 'GET' | 'POST';
      readonly authenticated: boolean;
      readonly body?: unknown;
      readonly context: string;
    },
  ): Promise<T> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (init.authenticated && apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    let serializedBody: string | undefined;
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      serializedBody = JSON.stringify(init.body);
    }

    let response: Response;
    try {
      response = await resolveFetch()(`${baseUrl}${path}`, {
        method: init.method,
        headers,
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      });
    } catch (error) {
      if (error instanceof CloudApiError) throw error;
      const msg = error instanceof Error ? error.message : String(error);
      throw new CloudApiError(0, 'NETWORK_ERROR', `Network error during ${init.context}: ${msg}`);
    }
    return parseJsonResponse<T>(response, init.context);
  };

  return Object.freeze({
    baseUrl,

    listProjects(): Promise<ListProjectsResponse> {
      return requestJson<ListProjectsResponse>('/v1/projects', {
        method: 'GET',
        authenticated: true,
        context: 'listProjects',
      });
    },

    createProject(input: CreateProjectInput): Promise<CreateProjectResponse> {
      return requestJson<CreateProjectResponse>('/v1/projects', {
        method: 'POST',
        authenticated: true,
        body: {
          name: input.name,
          document: input.document,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.message !== undefined ? { message: input.message } : {}),
        },
        context: 'createProject',
      });
    },

    getProject(projectId: string): Promise<GetProjectResponse> {
      return requestJson<GetProjectResponse>(`/v1/projects/${encodeURIComponent(projectId)}`, {
        method: 'GET',
        authenticated: true,
        context: 'getProject',
      });
    },

    createRevision(projectId: string, input: CreateRevisionInput): Promise<CreateRevisionResponse> {
      return requestJson<CreateRevisionResponse>(`/v1/projects/${encodeURIComponent(projectId)}/revisions`, {
        method: 'POST',
        authenticated: true,
        body: {
          document: input.document,
          ...(input.message !== undefined ? { message: input.message } : {}),
        },
        context: 'createRevision',
      });
    },

    listRevisions(projectId: string): Promise<ListRevisionsResponse> {
      return requestJson<ListRevisionsResponse>(`/v1/projects/${encodeURIComponent(projectId)}/revisions`, {
        method: 'GET',
        authenticated: true,
        context: 'listRevisions',
      });
    },

    createShareLink(projectId: string, input: CreateShareLinkInput = {}): Promise<CreateShareLinkResponse> {
      const payload: Record<string, unknown> = {};
      if (input.revisionNumber !== undefined) payload.revisionNumber = input.revisionNumber;
      if (input.expiresInHours !== undefined) payload.expiresInHours = input.expiresInHours;
      return requestJson<CreateShareLinkResponse>(`/v1/projects/${encodeURIComponent(projectId)}/shares`, {
        method: 'POST',
        authenticated: true,
        body: payload,
        context: 'createShareLink',
      });
    },

    getPublicShare(shareToken: string): Promise<GetPublicShareResponse> {
      return requestJson<GetPublicShareResponse>(`/v1/shares/${encodeURIComponent(shareToken)}`, {
        method: 'GET',
        authenticated: false,
        context: 'getPublicShare',
      });
    },

    listShareComments(shareToken: string): Promise<ListShareCommentsResponse> {
      return requestJson<ListShareCommentsResponse>(`/v1/shares/${encodeURIComponent(shareToken)}/comments`, {
        method: 'GET',
        authenticated: false,
        context: 'listShareComments',
      });
    },

    postShareComment(shareToken: string, input: PostShareCommentInput): Promise<PostShareCommentResponse> {
      return requestJson<PostShareCommentResponse>(`/v1/shares/${encodeURIComponent(shareToken)}/comments`, {
        method: 'POST',
        authenticated: false,
        body: {
          author: input.author,
          body: input.body,
          ...(input.anchor !== undefined ? { anchor: input.anchor } : {}),
        },
        context: 'postShareComment',
      });
    },
  });
}
