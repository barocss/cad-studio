import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from './studioI18n';

export type WorkspaceErrorDomain =
  | 'cam-drill'
  | 'cam-25d'
  | 'cam-five-axis'
  | 'fea'
  | 'render'
  | 'drawing'
  | 'general';

export type WorkspaceErrorCategory =
  | 'invalid-geometry'
  | 'invalid-input'
  | 'unsupported-renderer'
  | 'timeout-cancelled'
  | 'operation-failed';

export interface StructuredWorkspaceError {
  readonly category: WorkspaceErrorCategory;
  readonly title: string;
  readonly hint: string;
  readonly message: string;
}

const DOMAIN_FALLBACK_KEYS: Readonly<
  Record<WorkspaceErrorDomain, { readonly title: StudioMessageKey; readonly hint: StudioMessageKey }>
> = Object.freeze({
  'cam-drill': {
    title: 'workspaceError.domain.camDrill.title',
    hint: 'workspaceError.domain.camDrill.hint',
  },
  'cam-25d': {
    title: 'workspaceError.domain.cam25d.title',
    hint: 'workspaceError.domain.cam25d.hint',
  },
  'cam-five-axis': {
    title: 'workspaceError.domain.camFiveAxis.title',
    hint: 'workspaceError.domain.camFiveAxis.hint',
  },
  fea: {
    title: 'workspaceError.domain.fea.title',
    hint: 'workspaceError.domain.fea.hint',
  },
  render: {
    title: 'workspaceError.domain.render.title',
    hint: 'workspaceError.domain.render.hint',
  },
  drawing: {
    title: 'workspaceError.domain.drawing.title',
    hint: 'workspaceError.domain.drawing.hint',
  },
  general: {
    title: 'workspaceError.domain.general.title',
    hint: 'workspaceError.domain.general.hint',
  },
});

const CATEGORY_KEYS: Readonly<
  Record<Exclude<WorkspaceErrorCategory, 'operation-failed'>, { readonly title: StudioMessageKey; readonly hint: StudioMessageKey }>
> = Object.freeze({
  'invalid-geometry': {
    title: 'workspaceError.invalidGeometry.title',
    hint: 'workspaceError.invalidGeometry.hint',
  },
  'invalid-input': {
    title: 'workspaceError.invalidInput.title',
    hint: 'workspaceError.invalidInput.hint',
  },
  'unsupported-renderer': {
    title: 'workspaceError.unsupportedRenderer.title',
    hint: 'workspaceError.unsupportedRenderer.hint',
  },
  'timeout-cancelled': {
    title: 'workspaceError.timeoutCancelled.title',
    hint: 'workspaceError.timeoutCancelled.hint',
  },
});

const INVALID_GEOMETRY_RE =
  /\b(empty\s+(solid|mesh|body|brep|geometry|contour|boundary|holes?)|no\s+(solid|faces?|mesh|geometry|body|bodies)|non[- ]?manifold|self[- ]?intersect|zero[- ]?(thickness|area|volume)|degenerate|clamped\/loaded\s+faces|open\s+shell|invalid\s+geometry|missing\s+reference)\b/i;

const INVALID_INPUT_RE =
  /\b(nan|infinity|non[- ]?finite|must\s+be\s+(finite|positive|greater|less|between|non[- ]?negative)|negative|out\s+of\s+range|invalid\s+(input|parameter|value|diameter|depth|feed|stepdown|stepover|scope|setting|settings|body|dialect|preset)|rangeerror)\b/i;

const UNSUPPORTED_RENDERER_RE =
  /\b(webgpu|gpu\s*(adapter|device|context)|device\s+lost|context\s+lost|unsupported\s+renderer|path[- ]?trac(?:e|ing)\s+(?:is\s+)?unavailable|not\s+an\s+image|canvas\s+context|adapter\s+unavailable)\b/i;

const TIMEOUT_CANCELLED_RE =
  /\b(timed?\s*out|timeout|cancell?ed|aborted|abort\s*error|stale\s+request)\b/i;

/**
 * Extracts and sanitizes a raw thrown value without leaking stack traces or internal sentinel codes.
 */
function extractSanitizedRawText(err: unknown): string {
  let raw = '';
  if (typeof err === 'string') {
    raw = err;
  } else if (err instanceof Error) {
    raw = err.message || err.name;
  } else if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const parts = [obj.title, obj.hint, obj.detail, obj.message]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0);
    raw = parts.join(': ');
  } else if (err !== null && err !== undefined) {
    raw = String(err);
  }

  return raw
    .split(/\r?\n/)
    .filter((line) => !/^\s*at\s+/.test(line))
    .join(' ')
    .replace(/\b(?:CAM_ERR|ERR_[A-Z0-9_]+)\b/g, '')
    .replace(/^(?:(?:Type|Range|Reference|Syntax|Eval|URI)?Error:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyWorkspaceError(err: unknown): WorkspaceErrorCategory {
  const raw = extractSanitizedRawText(err);
  if (err instanceof RangeError) return 'invalid-input';
  if (!raw) return 'operation-failed';
  if (UNSUPPORTED_RENDERER_RE.test(raw)) return 'unsupported-renderer';
  if (TIMEOUT_CANCELLED_RE.test(raw)) return 'timeout-cancelled';
  if (INVALID_INPUT_RE.test(raw)) return 'invalid-input';
  if (INVALID_GEOMETRY_RE.test(raw)) return 'invalid-geometry';
  return 'operation-failed';
}

export function formatWorkspaceErrorStructured(
  err: unknown,
  domain: WorkspaceErrorDomain = 'general',
  locale: StudioLocale = loadStudioLocale(),
): StructuredWorkspaceError {
  const category = classifyWorkspaceError(err);
  const keys =
    category === 'operation-failed'
      ? DOMAIN_FALLBACK_KEYS[domain]
      : CATEGORY_KEYS[category];
  const title = studioT(locale, keys.title);
  const hint = studioT(locale, keys.hint);
  return {
    category,
    title,
    hint,
    message: `${title} — ${hint}`,
  };
}

export function formatWorkspaceError(
  err: unknown,
  domain: WorkspaceErrorDomain = 'general',
  locale: StudioLocale = loadStudioLocale(),
): string {
  return formatWorkspaceErrorStructured(err, domain, locale).message;
}
