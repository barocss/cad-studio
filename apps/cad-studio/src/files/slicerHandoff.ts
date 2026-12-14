// Browser-safe 3D printing slicer handoff configuration & URI formatting (SolidCraft Print Face / Send to Slicer).

export type SlicerId = 'bambu-studio' | 'orca-slicer' | 'prusa-slicer' | 'cura';
export type SlicerHandoffFormat = '3mf' | 'stl';

export interface SlicerPreset {
  readonly id: SlicerId;
  readonly label: string;
  readonly scheme: string;
  readonly recommendedFormat: SlicerHandoffFormat;
  readonly note: string;
}

export const SLICER_PRESETS: readonly SlicerPreset[] = Object.freeze([
  Object.freeze({
    id: 'bambu-studio' as const,
    label: 'Bambu Studio',
    scheme: 'bambustudio://open',
    recommendedFormat: '3mf' as const,
    note: 'Supports multi-material component 3MF, filament colours, and thumbnail',
  }),
  Object.freeze({
    id: 'orca-slicer' as const,
    label: 'OrcaSlicer',
    scheme: 'orcaslicer://open',
    recommendedFormat: '3mf' as const,
    note: 'Supports multi-material component 3MF and Z=0 print-bed orientation',
  }),
  Object.freeze({
    id: 'prusa-slicer' as const,
    label: 'PrusaSlicer',
    scheme: 'prusaslicer://open',
    recommendedFormat: '3mf' as const,
    note: 'Supports 3MF component parts, materials, and print-bed orientation',
  }),
  Object.freeze({
    id: 'cura' as const,
    label: 'UltiMaker Cura',
    scheme: 'cura://open',
    recommendedFormat: 'stl' as const,
    note: 'Supports Z=0 oriented STL mesh or 3MF component import',
  }),
]);

export interface SlicerHandoffConfig {
  readonly slicer: SlicerId;
  readonly format: SlicerHandoffFormat;
  readonly autoLaunchUri: boolean;
  readonly customScheme?: string;
}

export interface SlicerHandoffRecord {
  readonly slicer: SlicerId;
  readonly slicerLabel: string;
  readonly format: SlicerHandoffFormat;
  readonly fileName: string;
  readonly uri: string;
  readonly orientedToBed: boolean;
  readonly objectCount: number;
  readonly launchedUri: boolean;
  readonly timestamp: number;
}

export const SLICER_HANDOFF_STORAGE_KEY = 'studio.slicerHandoff';

export const DEFAULT_SLICER_HANDOFF_CONFIG: SlicerHandoffConfig = Object.freeze({
  slicer: 'bambu-studio',
  format: '3mf',
  autoLaunchUri: false,
});

const VALID_CUSTOM_PROTOCOL = /^[a-z][a-z0-9+.-]*:\/\//i;
const VALID_PROTOCOL_SCHEME = /^[a-z][a-z0-9+.-]*:$/;

/**
 * Web, browser-internal, script, local-file, and dangerous OS handler protocols that must
 * never be allowed as slicer handoff URIs (prevents top-level tab navigation / unsaved-work loss
 * and OS handler abuse).
 */
export const BLOCKED_SLICER_PROTOCOLS: ReadonlySet<string> = Object.freeze(new Set([
  'http:',
  'https:',
  'ws:',
  'wss:',
  'ftp:',
  'ftps:',
  'blob:',
  'data:',
  'javascript:',
  'vbscript:',
  'file:',
  'filesystem:',
  'about:',
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'devtools:',
  'edge:',
  'moz-extension:',
  'safari-extension:',
  'safari-web-extension:',
  'view-source:',
  'jar:',
  'ms-msdt:',
  'ms-appinstaller:',
  'ms-officecmd:',
  'ms-word:',
  'ms-excel:',
  'ms-powerpoint:',
  'search-ms:',
  'smb:',
  'shell:',
  'cmd:',
  'powershell:',
  'mailto:',
  'tel:',
  'sms:',
]));

function hasUnsafeUriChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return /\s/.test(value);
}

/**
 * Strictly validate that a slicer handoff URI uses a non-web, non-dangerous custom desktop
 * protocol (`<scheme>://<authority>...`), contains zero whitespace or ASCII control characters,
 * parses cleanly via `new URL(...)`, and does not resolve to any blocked web/browser/OS scheme.
 */
export function isSafeSlicerProtocolUri(uri: string): boolean {
  if (typeof uri !== 'string' || uri.length === 0) return false;
  if (hasUnsafeUriChars(uri)) return false;
  if (!VALID_CUSTOM_PROTOCOL.test(uri)) return false;
  try {
    const parsed = new URL(uri);
    const protocol = parsed.protocol.toLowerCase();
    if (!VALID_PROTOCOL_SCHEME.test(protocol)) return false;
    if (BLOCKED_SLICER_PROTOCOLS.has(protocol)) return false;
    if (parsed.username !== '' || parsed.password !== '') return false;
    if (parsed.host.length === 0 && parsed.pathname.length === 0) return false;
    return true;
  } catch {
    return false;
  }
}

export function slicerPresetOf(id: string): SlicerPreset {
  return SLICER_PRESETS.find(p => p.id === id) ?? SLICER_PRESETS[0];
}

export function loadSlicerHandoffConfig(): SlicerHandoffConfig {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SLICER_HANDOFF_STORAGE_KEY) : null;
    if (!raw) return DEFAULT_SLICER_HANDOFF_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SlicerHandoffConfig>;
    const preset = slicerPresetOf(typeof parsed.slicer === 'string' ? parsed.slicer : '');
    const format: SlicerHandoffFormat = parsed.format === 'stl' || parsed.format === '3mf' ? parsed.format : preset.recommendedFormat;
    const autoLaunchUri = parsed.autoLaunchUri === true;
    const customScheme = typeof parsed.customScheme === 'string' && isSafeSlicerProtocolUri(parsed.customScheme)
      ? parsed.customScheme
      : undefined;
    return { slicer: preset.id, format, autoLaunchUri, ...(customScheme ? { customScheme } : {}) };
  } catch {
    return DEFAULT_SLICER_HANDOFF_CONFIG;
  }
}

export function saveSlicerHandoffConfig(config: SlicerHandoffConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const sanitized: SlicerHandoffConfig = {
      slicer: config.slicer,
      format: config.format,
      autoLaunchUri: config.autoLaunchUri === true,
      ...(typeof config.customScheme === 'string' && isSafeSlicerProtocolUri(config.customScheme)
        ? { customScheme: config.customScheme }
        : {}),
    };
    localStorage.setItem(SLICER_HANDOFF_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    /* private mode / quota */
  }
}

/** Build a safe custom-protocol handoff URI such as `bambustudio://open?file=bracket.3mf`. */
export function buildSlicerHandoffUri(config: Pick<SlicerHandoffConfig, 'slicer' | 'customScheme'>, fileName: string): string {
  const preset = slicerPresetOf(config.slicer);
  const rawBase = typeof config.customScheme === 'string' && config.customScheme.length > 0
    ? config.customScheme
    : preset.scheme;
  const base = isSafeSlicerProtocolUri(rawBase) ? rawBase : preset.scheme;
  const encodedFile = encodeURIComponent(fileName);
  const assembled = base.endsWith('file=')
    ? `${base}${encodedFile}`
    : `${base}${base.includes('?') ? '&' : '?'}file=${encodedFile}`;
  return isSafeSlicerProtocolUri(assembled) ? assembled : `${preset.scheme}?file=${encodedFile}`;
}

/**
 * Trigger an external slicer URI without navigating away or throwing on missing desktop handlers.
 * Only invoke when the user explicitly requests URI launch (`autoLaunchUri`), so passive downloads never trigger browser console protocol warnings.
 */
export function triggerSlicerProtocolUri(
  uri: string,
  launcher?: (uri: string) => void,
): boolean {
  if (!isSafeSlicerProtocolUri(uri)) return false;
  if (launcher) {
    launcher(uri);
    return true;
  }
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const a = document.createElement('a');
    a.href = uri;
    // Double-check the DOM-parsed protocol before triggering click so web/blocked schemes
    // can never cause top-level tab navigation and lose unsaved Studio edits.
    if (typeof a.protocol === 'string' && a.protocol.length > 0 && BLOCKED_SLICER_PROTOCOLS.has(a.protocol.toLowerCase())) {
      return false;
    }
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch {
    return false;
  }
}
