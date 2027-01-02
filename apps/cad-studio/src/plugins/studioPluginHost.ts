/**
 * BaroCSS CAD Studio Schema-Driven Plugin Host & Live Marketplace Client (`@barocss/cad/plugin` v2).
 *
 * Responsibilities:
 *   1. Fetches live plugin catalog from `https://cad-plugins.barocss.com/registry.json`
 *      with graceful localStorage cache + offline fallback.
 *   2. Verifies cryptographic `sha384-...` Subresource Integrity (SRI) via Web Crypto
 *      (`crypto.subtle.digest('SHA-384', rawBytes)`) and enforces a static security gate
 *      (forbidding DOM/storage/`eval`/`new Function`) BEFORE executing any remote ESM bundle.
 *   3. Loads verified `@barocss/cad/plugin` v2 bundles via an isolated read-only SDK bridge
 *      (`@barocss/cad` + `@barocss/cad/plugin` only — zero DOM/Studio internal leakage).
 *   4. Extracts declarative `PluginParamSchema` inputs, executes feature/catalog plugins to
 *      produce real B-Rep solids, and inserts them cleanly into `StudioDoc` (`kind: 'import'`).
 *   5. Parses `?installPlugin=<id>` deep links from `https://cad-plugins.barocss.com/`.
 */
import { evaluateCadPart, exportStep, importStep, outputOf, transformBrep, type Brep } from '@barocss/cad';
import * as CadPluginSdk from '@barocss/cad/plugin';
import type {
  CadPluginStudioUi,
  CadPluginTarget,
  DefinedCadPlugin,
  PluginParamSchema,
  PluginParamsRecord,
  ProfileCatalogProvider,
  SheetBendTableProvider,
  StudioBridgeCapability,
} from '@barocss/cad/plugin';
import { withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { snapshotOf } from '@barocss/cad-model/engine';
import {
  DEFAULT_PLUGIN_WORKER_MEMORY_CAP_BYTES,
  DEFAULT_PLUGIN_WORKER_TIMEOUT_MS,
  PluginCrashError,
  PluginInvalidInputError,
  PluginWorkerHost,
  STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER,
  STUDIO_PLUGIN_STATIC_SCAN_MODE,
  UNIFIED_COMMAND_SCHEMA_VERSION,
  buildPluginWorkerBootstrapScript,
  classifyPluginExecutionError,
  createStudioWorkerHardeningPrelude,
  executeIsolatedPluginCommand,
  extractStudioAllowedFetchOrigins,
  isValidSha384Sri,
  normalizePluginWorkerBudget,
  paramSchemaToDeclarativeUiSchema,
  scanForbiddenPluginUiHooks,
  spawnDedicatedPluginWorker,
  validatePluginUiSchema,
  validateUnifiedPluginCommand,
  type DeclarativePluginUiControl,
  type DeclarativePluginUiSchema,
  type DeclarativeUiControlKind,
  type ExecuteIsolatedPluginCommandOptions,
  type IsolatedPluginWorkerHandle,
  type NormalizedPluginWorkerBudget,
  type PluginCommandSource,
  type PluginExecutionErrorKind,
  type PluginExecutionFailure,
  type PluginExecutionOutcome,
  type PluginUiSchemaValidationResult,
  type PluginWorkerBudget,
  type PluginWorkerHostOptions,
  type UnifiedPluginCommandEnvelope,
  type UnifiedPluginCommandValidationResult,
} from './pluginWorkerSandbox';
import {
  PLUGIN_BRIDGE_CONSUME_SYMBOL_KEY,
  PluginCapabilityDeniedError,
  consumeOneTimePluginBridge,
  createCapabilityGatedSdkBridge,
  createStudioCapabilityEnforcer,
  requiredCapabilityForSdkSymbol,
  type CapabilityGatedSdkBridgeHandle,
  type StudioCapabilityEnforcer,
  type StudioPluginCapability,
  type StudioPluginCapabilityAuditEntry,
} from './pluginAutoResolveAndCapabilities';

export {
  DEFAULT_PLUGIN_WORKER_MEMORY_CAP_BYTES,
  DEFAULT_PLUGIN_WORKER_TIMEOUT_MS,
  STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER,
  STUDIO_PLUGIN_STATIC_SCAN_MODE,
  buildPluginWorkerBootstrapScript,
  classifyPluginExecutionError,
  createStudioWorkerHardeningPrelude,
  extractStudioAllowedFetchOrigins,
  isValidSha384Sri,
  paramSchemaToDeclarativeUiSchema,
  spawnDedicatedPluginWorker,
  validatePluginUiSchema,
  type DeclarativePluginUiControl,
  type DeclarativePluginUiSchema,
  type DeclarativeUiControlKind,
  type ExecuteIsolatedPluginCommandOptions,
  type IsolatedPluginWorkerHandle,
  type NormalizedPluginWorkerBudget,
  type PluginCommandSource,
  type PluginExecutionErrorKind,
  type PluginExecutionFailure,
  type PluginExecutionOutcome,
  type PluginUiSchemaValidationResult,
  type PluginWorkerBudget,
  type PluginWorkerHostOptions,
  type UnifiedPluginCommandEnvelope,
  type UnifiedPluginCommandValidationResult,
  PLUGIN_BRIDGE_CONSUME_SYMBOL_KEY,
  PluginCapabilityDeniedError,
  consumeOneTimePluginBridge,
  createCapabilityGatedSdkBridge,
  createStudioCapabilityEnforcer,
  requiredCapabilityForSdkSymbol,
  type CapabilityGatedSdkBridgeHandle,
  type StudioCapabilityEnforcer,
  type StudioPluginCapability,
  type StudioPluginCapabilityAuditEntry,
};

export const DEFAULT_PLUGIN_REGISTRY_URL = 'https://cad-plugins.barocss.com/registry.json';
export const PLUGIN_MARKETPLACE_SITE_URL = 'https://cad-plugins.barocss.com/';
export const INSTALLED_PLUGINS_STORAGE_KEY = 'barocss-cad-studio-installed-plugins-v1';
export const REGISTRY_CACHE_STORAGE_KEY = 'barocss-cad-studio-plugin-registry-cache-v1';

export interface RegistryParameterHint {
  readonly name: string;
  readonly kind: string;
  readonly label?: string;
  readonly default?: unknown;
  readonly range?: string;
  readonly unit?: string;
  readonly description?: string;
}

export interface PluginRegistryEntry {
  readonly spiVersion: number;
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly author: string;
  readonly license: string;
  readonly repo?: string;
  readonly npm?: string;
  readonly sdkRange?: string;
  readonly category: string;
  readonly kind: string;
  readonly tags?: readonly string[];
  readonly permissions: readonly string[];
  readonly parameters?: readonly RegistryParameterHint[];
  readonly source?: string;
  readonly entryUrl?: string;
  readonly cdnEntryUrl?: string;
  readonly sha384?: string;
  readonly bundleBytes?: number;
  readonly screenshots?: readonly string[];
  readonly verified?: boolean;
  readonly trust?: 'official' | 'community' | 'local-dev';
  readonly runtime?: 'esm' | 'npm-package';
  readonly target?: CadPluginTarget;
  readonly studioUi?: CadPluginStudioUi;
  /** Resolved absolute HTTPS bundle URL. */
  readonly resolvedBundleUrl?: string;
  /** Resolved absolute HTTPS preview image URL. */
  readonly resolvedPreviewUrl?: string;
}

export type PluginTrustTier = 'official' | 'community' | 'local-dev';

export interface PluginTrustBadge {
  readonly tier: PluginTrustTier;
  readonly label: 'Official Verified' | 'Community' | 'Local Dev';
}

export interface PluginTargetBadge {
  readonly target: CadPluginTarget;
  readonly label: 'Studio App' | 'Universal';
}

export const STUDIO_EXTENSION_BRIDGE_CHANNEL = 'barocss-studio-ext-v1';

export interface StudioExtensionBridgeRequest {
  readonly channel: typeof STUDIO_EXTENSION_BRIDGE_CHANNEL;
  readonly requestId: string;
  readonly capability: StudioBridgeCapability;
  readonly payload?: Readonly<Record<string, unknown>>;
}

export type StudioExtensionBridgeResponse =
  | {
      readonly channel: typeof STUDIO_EXTENSION_BRIDGE_CHANNEL;
      readonly requestId: string;
      readonly ok: true;
      readonly data: Readonly<Record<string, unknown>>;
    }
  | {
      readonly channel: typeof STUDIO_EXTENSION_BRIDGE_CHANNEL;
      readonly requestId: string;
      readonly ok: false;
      readonly error: string;
    };

export interface StudioExtensionBridgeHandlers {
  readonly readSelection: () => Readonly<Record<string, unknown>>;
  readonly insertFeature?: (payload: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>;
  readonly importMesh?: (payload: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>;
  readonly exportDocument?: () => Readonly<Record<string, unknown>>;
}

export type DevPluginQueryResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: string }
  | null;

export interface PluginRegistryDocument {
  readonly schemaVersion: number;
  readonly registryUrl: string;
  readonly generatedAt?: string;
  readonly pluginCount: number;
  readonly plugins: readonly PluginRegistryEntry[];
}

export interface PersistedInstalledPlugin {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly bundleUrl: string;
  readonly sha384?: string;
  readonly installedAt: string;
  readonly customUrl?: boolean;
}

export type PluginIntegrityStatus = 'sri-verified' | 'unsigned-local-dev' | 'missing-sri';

export interface PluginIntegrityBadge {
  readonly status: PluginIntegrityStatus;
  readonly label: 'SHA-384 Verified (Worker Isolated)' | 'Unsigned Local Dev (Warning)' | 'Missing SHA-384 SRI (Blocked)';
  readonly warning?: string;
}

export interface LoadedStudioPlugin {
  readonly id: string;
  readonly entry: PluginRegistryEntry;
  readonly descriptor: DefinedCadPlugin | null;
  readonly moduleExports: Readonly<Record<string, unknown>>;
  readonly paramSchema: PluginParamsRecord;
  readonly verifiedSha384: string;
  /** Cryptographic SRI status (`verified` for remote bundles; `unsigned-local-dev` only for loopback dev). */
  readonly sriStatus: 'verified' | 'unsigned-local-dev';
  /** Runtime execution boundary used for this plugin (`dedicated-worker` in browsers). */
  readonly isolationMode: 'dedicated-worker' | 'isolated-host-eval';
  /** Explicit warning notice for unsigned local-dev plugins or heuristic scan disclaimers. */
  readonly warningNotice?: string;
  /** Dedicated Web Worker handle when executing in browser Worker isolation. */
  readonly workerHandle?: IsolatedPluginWorkerHandle;
  /** Runtime capability enforcer bound to this plugin's declared permissions (`#197`). */
  readonly capabilityEnforcer: StudioCapabilityEnforcer;
  readonly dispose: () => void;
}

export interface PluginCatalogInspection {
  readonly kind: 'profile-catalog' | 'sheet-bend-table' | 'feature';
  readonly summary: string;
  readonly rows: readonly { readonly id: string; readonly label: string; readonly detail: string }[];
}

/**
 * Heuristic static lint patterns for Studio plugin bundles (#200).
 *
 * IMPORTANT: Static regex scanning is a heuristic warning layer ONLY — it is NOT a security
 * boundary (computed property lookups and prototype chains can bypass regex). Actual isolation
 * is enforced by mandatory SHA-384 SRI and dedicated Web Worker realm execution.
 */
const HEURISTIC_PLUGIN_LINT_PATTERNS: readonly { readonly label: string; readonly re: RegExp }[] = Object.freeze([
  Object.freeze({ label: 'window access', re: /\bwindow\b/ }),
  Object.freeze({ label: 'document access', re: /\bdocument\b/ }),
  Object.freeze({ label: 'globalThis access', re: /\bglobalThis\b/ }),
  Object.freeze({ label: 'self global access', re: /\bself\b/ }),
  Object.freeze({ label: 'localStorage access', re: /\blocalStorage\b/ }),
  Object.freeze({ label: 'sessionStorage access', re: /\bsessionStorage\b/ }),
  Object.freeze({ label: 'indexedDB access', re: /\bindexedDB\b/ }),
  Object.freeze({ label: 'XMLHttpRequest access', re: /\bXMLHttpRequest\b/ }),
  Object.freeze({ label: 'WebSocket access', re: /\bWebSocket\b/ }),
  Object.freeze({ label: 'importScripts call', re: /\bimportScripts\b/ }),
  Object.freeze({ label: 'eval()', re: /\beval\s*\(/ }),
  Object.freeze({ label: 'new Function', re: /\bnew\s+Function\b/ }),
  Object.freeze({ label: 'constructor chain', re: /\.constructor\s*(?:\.\s*constructor|\[\s*['"]constructor['"]\s*\])/ }),
]);

const VALID_PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/i;
const ALLOWED_DEV_LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Strictly validates that a `?devPlugin=` URL targets loopback (`localhost` / `127.0.0.1` / `[::1]`) only. */
export function isAllowedLoopbackDevPluginUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWED_DEV_LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Parses `?devPlugin=<url>` query param; strictly rejects any non-loopback URL. */
export function parseDevPluginQueryParam(search: string): DevPluginQueryResult {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if (!params.has('devPlugin')) return null;
    const raw = params.get('devPlugin')?.trim() ?? '';
    if (!raw || !isAllowedLoopbackDevPluginUrl(raw)) {
      return {
        ok: false,
        reason: 'Local Developer Mode (?devPlugin=) strictly permits loopback URLs (http://localhost or http://127.0.0.1) only.',
      };
    }
    return { ok: true, url: raw };
  } catch {
    return { ok: false, reason: 'Invalid ?devPlugin= query parameter.' };
  }
}

/** Resolves clear target badge (`Studio App` vs `Universal`) from plugin descriptor or registry entry. */
export function resolvePluginTargetBadge(
  entry: Pick<PluginRegistryEntry, 'target' | 'studioUi'>,
  descriptor?: DefinedCadPlugin | null,
): PluginTargetBadge {
  const target: CadPluginTarget = descriptor?.manifest?.target ?? entry.target ?? (entry.studioUi ? 'studio' : 'universal');
  return Object.freeze({
    target,
    label: target === 'studio' ? 'Studio App' : 'Universal',
  });
}

/** Validates an optional `iframeEntry` URL so `javascript:`, `data:`, and `vbscript:` schemes are strictly rejected. */
export function isSafeStudioExtensionIframeUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      const h = parsed.hostname.toLowerCase();
      return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Extracts the validated `CadPluginStudioUi` contract from a loaded descriptor or registry entry.
 * Enforces declarative UI only: rejects any descriptor carrying imperative or per-frame hooks
 * (`onFrame`, `onRender`, `onTick`, `requestAnimationFrame`, function callbacks, raw HTML/script).
 */
export function resolveStudioUiDescriptor(
  entry: Pick<PluginRegistryEntry, 'studioUi'>,
  descriptor?: DefinedCadPlugin | null,
): CadPluginStudioUi | null {
  const ui = descriptor?.manifest?.studioUi ?? entry.studioUi ?? null;
  if (!ui || !ui.panelId || !ui.title) return null;
  const hookCheck = scanForbiddenPluginUiHooks(ui, 'studioUi');
  if (!hookCheck.ok) {
    return null;
  }
  if (ui.iframeEntry && !isSafeStudioExtensionIframeUrl(ui.iframeEntry)) {
    return Object.freeze({ ...ui, iframeEntry: undefined });
  }
  return ui;
}

/**
 * Capability-gated RPC bridge for `target: 'studio'` sandboxed UI extensions (`sandbox="allow-scripts"`,
 * NO `allow-same-origin`). Strictly enforces `manifest.studioUi.capabilities` before invoking any host handler.
 */
export function handleStudioExtensionBridgeMessage(
  msg: unknown,
  grantedCapabilities: readonly StudioBridgeCapability[],
  handlers: StudioExtensionBridgeHandlers,
): StudioExtensionBridgeResponse | null {
  if (!msg || typeof msg !== 'object') return null;
  const req = msg as Partial<StudioExtensionBridgeRequest>;
  if (req.channel !== STUDIO_EXTENSION_BRIDGE_CHANNEL || typeof req.requestId !== 'string' || typeof req.capability !== 'string') {
    return null;
  }
  const capability = req.capability as StudioBridgeCapability;
  if (!grantedCapabilities.includes(capability)) {
    return {
      channel: STUDIO_EXTENSION_BRIDGE_CHANNEL,
      requestId: req.requestId,
      ok: false,
      error: `CAPABILITY_DENIED: Extension did not declare "${capability}" in manifest.studioUi.capabilities.`,
    };
  }
  try {
    if (capability === 'selection:read') {
      return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: true, data: handlers.readSelection() };
    }
    if (capability === 'feature:insert') {
      if (!handlers.insertFeature) {
        return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: false, error: 'feature:insert handler unavailable.' };
      }
      return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: true, data: handlers.insertFeature(req.payload ?? {}) };
    }
    if (capability === 'mesh:import') {
      if (!handlers.importMesh) {
        return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: false, error: 'mesh:import handler unavailable.' };
      }
      return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: true, data: handlers.importMesh(req.payload ?? {}) };
    }
    if (capability === 'document:export') {
      if (!handlers.exportDocument) {
        return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: false, error: 'document:export handler unavailable.' };
      }
      return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: true, data: handlers.exportDocument() };
    }
    return { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: false, error: `Unknown capability "${String(capability)}".` };
  } catch (err) {
    return {
      channel: STUDIO_EXTENSION_BRIDGE_CHANNEL,
      requestId: req.requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Resolves clear trust tier (`Official Verified` vs `Community` vs `Local Dev`) for a plugin entry. */
export function resolvePluginTrustBadge(entry: Pick<PluginRegistryEntry, 'verified' | 'trust'>): PluginTrustBadge {
  if (entry.trust === 'local-dev') {
    return Object.freeze({ tier: 'local-dev', label: 'Local Dev' });
  }
  if (entry.trust === 'official' || (entry.verified === true && entry.trust !== 'community')) {
    return Object.freeze({ tier: 'official', label: 'Official Verified' });
  }
  return Object.freeze({ tier: 'community', label: 'Community' });
}

/**
 * Resolves explicit integrity & isolation badge for UI display (#200).
 * Never claims static scan is a security guarantee; flags unsigned local-dev bundles with a warning
 * and marks remote bundles lacking `sha384` as blocked.
 */
export function resolvePluginIntegrityBadge(
  entry: Pick<PluginRegistryEntry, 'sha384' | 'trust' | 'resolvedBundleUrl' | 'cdnEntryUrl'>,
): PluginIntegrityBadge {
  if (isValidSha384Sri(entry.sha384)) {
    return Object.freeze({
      status: 'sri-verified',
      label: 'SHA-384 Verified (Worker Isolated)',
    });
  }
  const url = entry.resolvedBundleUrl ?? entry.cdnEntryUrl ?? '';
  if (entry.trust === 'local-dev' && isAllowedLoopbackDevPluginUrl(url)) {
    return Object.freeze({
      status: 'unsigned-local-dev',
      label: 'Unsigned Local Dev (Warning)',
      warning: 'Unsigned loopback dev plugin — SHA-384 SRI skipped for local development only.',
    });
  }
  return Object.freeze({
    status: 'missing-sri',
    label: 'Missing SHA-384 SRI (Blocked)',
    warning: 'Remote plugins require a valid sha384-... SRI digest before execution.',
  });
}

/** Builds a synthetic local-dev registry entry for a validated loopback ESM URL (`barocss-cad plugin dev`). */
export function createDevPluginRegistryEntry(loopbackUrl: string): PluginRegistryEntry {
  const pathname = (() => {
    try { return new URL(loopbackUrl).pathname; } catch { return loopbackUrl; }
  })();
  const slug = pathname.split('/').pop()?.replace(/\.m?js$/i, '') || 'local-plugin';
  return Object.freeze({
    spiVersion: 2,
    id: `dev-${slug.replace(/[^a-z0-9_-]/gi, '-')}`,
    name: `Local Dev Plugin (${slug})`,
    version: '0.0.0-dev',
    description: `Local Developer Mode ESM bundle served from ${loopbackUrl}`,
    author: 'Local Developer',
    license: 'Local',
    category: 'Features',
    kind: 'feature',
    permissions: Object.freeze(['brep:read', 'brep:write']),
    cdnEntryUrl: loopbackUrl,
    resolvedBundleUrl: loopbackUrl,
    verified: false,
    trust: 'local-dev' as const,
    runtime: 'esm' as const,
  });
}

/** Parses `?installPlugin=<id>` deep link from `window.location.search`. */
export function parseInstallPluginQueryParam(search: string): string | null {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const raw = params.get('installPlugin')?.trim() ?? '';
    return VALID_PLUGIN_ID_RE.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Resolves relative registry paths (`./bundles/...`, `./previews/...`) against the registry origin. */
export function resolveRegistryAssetUrl(registryUrl: string, rawPath: string | undefined): string | undefined {
  if (!rawPath) return undefined;
  try {
    return new URL(rawPath, registryUrl).toString();
  } catch {
    return undefined;
  }
}

/** Normalizes raw `registry.json` payload into resolved absolute URLs. */
export function normalizePluginRegistry(raw: PluginRegistryDocument, registryUrl = DEFAULT_PLUGIN_REGISTRY_URL): PluginRegistryDocument {
  const plugins = (raw.plugins ?? []).map(p => {
    const resolvedBundleUrl = p.cdnEntryUrl || resolveRegistryAssetUrl(registryUrl, p.entryUrl);
    const svgShot = p.screenshots?.find(s => s.endsWith('.svg')) ?? p.screenshots?.[0];
    const resolvedPreviewUrl = resolveRegistryAssetUrl(registryUrl, svgShot);
    return Object.freeze({
      ...p,
      ...(resolvedBundleUrl ? { resolvedBundleUrl } : {}),
      ...(resolvedPreviewUrl ? { resolvedPreviewUrl } : {}),
    });
  });
  return Object.freeze({
    schemaVersion: raw.schemaVersion ?? 2,
    registryUrl,
    generatedAt: raw.generatedAt,
    pluginCount: plugins.length,
    plugins: Object.freeze(plugins),
  });
}

/** Fallback offline catalog matching the 3 official in-repo bundles when network is unreachable. */
export const OFFLINE_FALLBACK_REGISTRY: PluginRegistryDocument = normalizePluginRegistry({
  schemaVersion: 2,
  registryUrl: DEFAULT_PLUGIN_REGISTRY_URL,
  pluginCount: 3,
  plugins: [
    {
      spiVersion: 2,
      id: 'barocss-gears-pro',
      name: 'BaroCSS Gears Pro (Helical & Planetary)',
      version: '1.0.0',
      description: 'Parametric involute spur, helical, and planetary gear generator using @barocss/cad/plugin v2 defineCadPlugin.',
      author: 'BaroCSS Official',
      license: 'MIT',
      category: 'Features',
      kind: 'feature',
      permissions: ['brep:read', 'brep:write'],
      sha384: 'sha384-yqK7XgIRdIE6HEH3RuG7yOCPMo+fBqC6xxnT7K28DkbQGjMFcy/71oF3NNxnssml',
      cdnEntryUrl: 'https://cad-plugins.barocss.com/bundles/barocss-gears-pro.mjs',
      screenshots: ['./previews/barocss-gears-pro.svg'],
      verified: true,
    },
    {
      spiVersion: 2,
      id: 'aluminum-8020-profiles',
      name: 'Aluminum 80/20 T-Slot Extrusions (2020/3030/4040)',
      version: '1.0.0',
      description: 'ProfileCatalogProvider shipping precision 2020, 2040, 3030, and 4040 metric T-slot aluminum extrusions.',
      author: 'BaroCSS Official',
      license: 'MIT',
      category: 'Frames',
      kind: 'profile-catalog',
      permissions: ['brep:read', 'brep:write', 'catalog:read'],
      sha384: 'sha384-uc7i4TDMs4WgGCvsiO6glA0ur9pC9koSBflgm/Hp/Fx6E7DHg5xNCF0XXhGm8gMm',
      cdnEntryUrl: 'https://cad-plugins.barocss.com/bundles/aluminum-8020-profiles.mjs',
      screenshots: ['./previews/aluminum-8020-profiles.svg'],
      verified: true,
    },
    {
      spiVersion: 2,
      id: 'sheet-bend-tables-kr',
      name: 'Korean Press-Brake Sheet Bend Tables (SPCC/SUS304/AL5052)',
      version: '1.0.0',
      description: 'SheetBendTableProvider for SPCC, SUS304, and AL5052 K-factor and bend deduction press-brake tooling tables.',
      author: 'BaroCSS Official',
      license: 'MIT',
      category: 'Sheet Metal',
      kind: 'sheet-bend-table',
      permissions: ['brep:read', 'catalog:read'],
      sha384: 'sha384-16Au0N7c41JuVi/uj2tF3lDCqGW2eJfG9UzSoz8keg0vFww2hqalTe7GfPFxSyF9',
      cdnEntryUrl: 'https://cad-plugins.barocss.com/bundles/sheet-bend-tables-kr.mjs',
      screenshots: ['./previews/sheet-bend-tables-kr.svg'],
      verified: true,
    },
  ],
});

/** Fetches live `registry.json` from `cad-plugins.barocss.com`, caching to localStorage with offline fallback. */
export async function fetchPluginRegistry(
  registryUrl = DEFAULT_PLUGIN_REGISTRY_URL,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ readonly registry: PluginRegistryDocument; readonly fromCache: boolean; readonly error?: string }> {
  try {
    const res = await fetchImpl(registryUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching plugin registry`);
    const raw = (await res.json()) as PluginRegistryDocument;
    const registry = normalizePluginRegistry(raw, registryUrl);
    try {
      globalThis.localStorage?.setItem(REGISTRY_CACHE_STORAGE_KEY, JSON.stringify(registry));
    } catch { /* quota / private mode */ }
    return { registry, fromCache: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      const cachedRaw = globalThis.localStorage?.getItem(REGISTRY_CACHE_STORAGE_KEY);
      if (cachedRaw) {
        const cached = normalizePluginRegistry(JSON.parse(cachedRaw) as PluginRegistryDocument, registryUrl);
        return { registry: cached, fromCache: true, error: message };
      }
    } catch { /* ignore */ }
    return { registry: OFFLINE_FALLBACK_REGISTRY, fromCache: true, error: message };
  }
}

/** Computes `sha384-<base64>` Subresource Integrity (SRI) digest via Web Crypto. */
export async function computeSha384Sri(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-384', copy);
  const view = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  const b64 = typeof globalThis.btoa === 'function'
    ? globalThis.btoa(binary)
    : Buffer.from(view).toString('base64');
  return `sha384-${b64}`;
}

export interface VerifyPluginBundleOptions {
  /** Permit missing `sha384` ONLY for explicit loopback `local-dev` bundles. Default: `false` (mandatory SRI). */
  readonly allowUnsignedLocalDev?: boolean;
  /** Declared manifest permissions (used to check undeclared `fetch()` in heuristic lint). */
  readonly permissions?: readonly string[];
}

export type VerifyPluginBundleResult =
  | {
      readonly ok: true;
      readonly actualSha384: string;
      readonly sriStatus: 'verified' | 'unsigned-local-dev';
      readonly staticScanMode: typeof STUDIO_PLUGIN_STATIC_SCAN_MODE;
      readonly staticScanNotice: string;
      readonly heuristicWarnings: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: 'MISSING_MANDATORY_SRI' | 'SRI_MISMATCH' | 'HEURISTIC_LINT_BLOCKED';
      readonly reason: string;
      readonly actualSha384: string;
      readonly staticScanMode: typeof STUDIO_PLUGIN_STATIC_SCAN_MODE;
      readonly staticScanNotice: string;
      readonly heuristicWarnings: readonly string[];
    };

/**
 * Verifies mandatory `sha384-...` Subresource Integrity (SRI) for all remote plugins (unsigned
 * permitted ONLY when `allowUnsignedLocalDev: true` for loopback dev) and runs heuristic static
 * lint warnings (explicitly NOT a security boundary — runtime isolation runs inside a dedicated Worker).
 */
export async function verifyPluginBundleSecurity(
  rawBytes: Uint8Array,
  sourceText: string,
  expectedSha384?: string,
  options: VerifyPluginBundleOptions = {},
): Promise<VerifyPluginBundleResult> {
  const actualSha384 = await computeSha384Sri(rawBytes);
  const allowUnsigned = options.allowUnsignedLocalDev === true;
  const hasExpected = typeof expectedSha384 === 'string' && expectedSha384.trim().length > 0;

  if (!hasExpected) {
    if (!allowUnsigned) {
      return {
        ok: false,
        code: 'MISSING_MANDATORY_SRI',
        actualSha384,
        staticScanMode: STUDIO_PLUGIN_STATIC_SCAN_MODE,
        staticScanNotice: STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER,
        heuristicWarnings: [],
        reason:
          'Missing mandatory SHA-384 SRI digest for remote plugin bundle. Unsigned plugins are only permitted in Local Developer Mode (?devPlugin=http://127.0.0.1:...).',
      };
    }
  } else {
    const trimmedExpected = expectedSha384.trim();
    if (!trimmedExpected.startsWith('sha384-') || actualSha384 !== trimmedExpected) {
      return {
        ok: false,
        code: 'SRI_MISMATCH',
        actualSha384,
        staticScanMode: STUDIO_PLUGIN_STATIC_SCAN_MODE,
        staticScanNotice: STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER,
        heuristicWarnings: [],
        reason: `SHA-384 SRI mismatch: expected ${trimmedExpected.slice(0, 22)}…, got ${actualSha384.slice(0, 22)}…. Bundle rejected.`,
      };
    }
  }

  const heuristicWarnings: string[] = [];
  for (const rule of HEURISTIC_PLUGIN_LINT_PATTERNS) {
    if (rule.re.test(sourceText)) {
      heuristicWarnings.push(rule.label);
    }
  }
  const hasDeclaredFetch = (options.permissions ?? []).some((p) => p.startsWith('catalog:fetch:'));
  if (!hasDeclaredFetch && (/\bfetch\s*\(/.test(sourceText) || /\.\s*fetch\s*\(/.test(sourceText))) {
    heuristicWarnings.push('undeclared fetch()');
  }

  if (heuristicWarnings.length > 0) {
    return {
      ok: false,
      code: 'HEURISTIC_LINT_BLOCKED',
      actualSha384,
      staticScanMode: STUDIO_PLUGIN_STATIC_SCAN_MODE,
      staticScanNotice: STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER,
      heuristicWarnings,
      reason: `Heuristic lint warning blocked plugin bundle: disallowed ${heuristicWarnings[0]} detected (runtime isolation is enforced in dedicated Worker).`,
    };
  }

  return {
    ok: true,
    actualSha384,
    sriStatus: hasExpected ? 'verified' : 'unsigned-local-dev',
    staticScanMode: STUDIO_PLUGIN_STATIC_SCAN_MODE,
    staticScanNotice: STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER,
    heuristicWarnings,
  };
}

/**
 * Rewrites bare `@barocss/cad` and `@barocss/cad/plugin` ESM imports onto a frozen,
 * capability-gated host SDK bridge so verified bundles execute cleanly without external
 * bare-specifier resolution while strictly enforcing declared permissions (`#197`).
 */
export function rewriteBareSdkImportsForHost(sourceText: string, bridgeSlotKey?: string): string {
  const HOST_REF = bridgeSlotKey ? '__barocssHostBridge' : 'globalThis.__BAROCSS_CAD_PLUGIN_SDK__';
  let rewrittenImports = 0;
  const body = sourceText
    .replace(
      /import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*["'](@barocss\/cad(?:\/plugin)?)["']\s*;?/g,
      (_m, alias: string, spec: string) => {
        rewrittenImports += 1;
        return `const ${alias} = ${HOST_REF}[${JSON.stringify(spec)}];`;
      },
    )
    .replace(
      /import\s*\{([^}]+)\}\s*from\s*["'](@barocss\/cad(?:\/plugin)?)["']\s*;?/g,
      (_m, bindings: string, spec: string) => {
        rewrittenImports += 1;
        const mapped = bindings.replace(/\bas\b/g, ':');
        return `const {${mapped}} = ${HOST_REF}[${JSON.stringify(spec)}];`;
      },
    );
  if (bridgeSlotKey && rewrittenImports > 0) {
    const consumePrelude = `const __barocssHostBridge = globalThis[Symbol.for(${JSON.stringify(PLUGIN_BRIDGE_CONSUME_SYMBOL_KEY)})](${JSON.stringify(bridgeSlotKey)});\n`;
    return consumePrelude + body;
  }
  return body;
}

/** Extracts declarative `PluginParamsRecord` from a loaded plugin descriptor or registry metadata. */
export function extractPluginParamSchema(
  descriptor: DefinedCadPlugin | null,
  entry: PluginRegistryEntry,
): PluginParamsRecord {
  const opParams = descriptor?.operations?.[0]?.params;
  if (opParams && Object.keys(opParams).length > 0) {
    return opParams;
  }
  const derived: Record<string, PluginParamSchema> = {};
  for (const p of entry.parameters ?? []) {
    if (p.kind === 'enum') {
      const opts = (p.range ?? String(p.default ?? ''))
        .split('|')
        .map(s => s.trim())
        .filter(Boolean);
      const options = opts.length ? opts : [String(p.default ?? 'default')];
      derived[p.name] = {
        kind: 'enum',
        label: p.label ?? p.name,
        options,
        default: typeof p.default === 'string' ? p.default : options[0],
        description: p.description,
      };
    } else if (p.kind === 'length') {
      const nums = (p.range ?? '').match(/[\d.]+/g)?.map(Number) ?? [];
      derived[p.name] = {
        kind: 'length',
        label: p.label ?? p.name,
        defaultMm: typeof p.default === 'number' ? p.default : 20,
        ...(nums.length >= 2 ? { minMm: nums[0], maxMm: nums[1] } : {}),
        description: p.description,
      };
    } else if (p.kind === 'angle') {
      const nums = (p.range ?? '').match(/[\d.]+/g)?.map(Number) ?? [];
      derived[p.name] = {
        kind: 'angle',
        label: p.label ?? p.name,
        defaultDeg: typeof p.default === 'number' ? p.default : 20,
        ...(nums.length >= 2 ? { minDeg: nums[0], maxDeg: nums[1] } : {}),
        description: p.description,
      };
    } else if (p.kind === 'integer') {
      const nums = (p.range ?? '').match(/[\d.]+/g)?.map(Number) ?? [];
      derived[p.name] = {
        kind: 'integer',
        label: p.label ?? p.name,
        default: typeof p.default === 'number' ? p.default : 12,
        ...(nums.length >= 2 ? { min: nums[0], max: nums[1] } : {}),
        description: p.description,
      };
    } else if (p.kind === 'boolean') {
      derived[p.name] = {
        kind: 'boolean',
        label: p.label ?? p.name,
        default: Boolean(p.default),
        description: p.description,
      };
    } else {
      derived[p.name] = {
        kind: 'number',
        label: p.label ?? p.name,
        default: typeof p.default === 'number' ? p.default : 1,
        description: p.description,
      };
    }
  }
  return Object.freeze(derived);
}

/** Produces default parameter values for a `PluginParamsRecord`. */
export function defaultValuesForPluginSchema(
  schema: PluginParamsRecord,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, field] of Object.entries(schema)) {
    if (field.kind === 'length') out[key] = field.defaultMm;
    else if (field.kind === 'angle') out[key] = field.defaultDeg;
    else if (field.kind === 'integer' || field.kind === 'number') out[key] = field.default;
    else if (field.kind === 'boolean') out[key] = field.default;
    else if (field.kind === 'enum') out[key] = field.default;
    else if (field.kind === 'string') out[key] = field.default;
  }
  return out;
}

/** Maximum allowed remote or local-dev plugin bundle download size (8 MiB, #245). */
export const MAX_PLUGIN_BUNDLE_BYTES = 8 * 1024 * 1024;

/**
 * Reads a `Response` body into a `Uint8Array` while enforcing `maxBytes` via both `Content-Length`
 * preflight and incremental streaming byte counting before buffering the full payload (#245).
 */
export async function readResponseBytesWithLimit(
  res: Response,
  maxBytes: number,
  urlLabel: string,
): Promise<Uint8Array> {
  const contentLengthHeader = res.headers?.get?.('content-length');
  if (contentLengthHeader !== null && contentLengthHeader !== undefined) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      try {
        await res.body?.cancel?.();
      } catch {
        // ignore stream cancel errors
      }
      throw new Error(
        `PLUGIN_BUNDLE_TOO_LARGE: Plugin bundle "${urlLabel}" declares Content-Length ${parsedLength} bytes (max ${maxBytes}).`,
      );
    }
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        totalBytes += chunk.byteLength;
        if (totalBytes > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // ignore stream cancel errors
          }
          throw new Error(
            `PLUGIN_BUNDLE_TOO_LARGE: Plugin bundle "${urlLabel}" exceeded maximum allowed size (${totalBytes} > ${maxBytes} bytes).`,
          );
        }
        chunks.push(chunk);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore release errors
      }
    }
    const out = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  const rawBuffer = await res.arrayBuffer();
  if (rawBuffer.byteLength > maxBytes) {
    throw new Error(
      `PLUGIN_BUNDLE_TOO_LARGE: Plugin bundle "${urlLabel}" exceeded maximum allowed size (${rawBuffer.byteLength} > ${maxBytes} bytes).`,
    );
  }
  return new Uint8Array(rawBuffer);
}

/**
 * Fetches, enforces mandatory SHA-384 SRI (except explicit loopback `local-dev`), runs heuristic lint,
 * and loads a plugin bundle inside a dedicated isolated Web Worker when available in browser hosts
 * (never executing untrusted remote bundles via main-window `import(blobUrl)`).
 */
export async function loadAndRegisterStudioPlugin(
  entry: PluginRegistryEntry,
  fetchImpl: typeof fetch = globalThis.fetch,
  options?: { readonly cacheBust?: boolean; readonly workerTimeoutMs?: number },
): Promise<LoadedStudioPlugin> {
  const bundleUrl = entry.resolvedBundleUrl ?? entry.cdnEntryUrl;
  if (!bundleUrl) {
    throw new Error(`Plugin "${entry.id}" is a manifest-only external listing without a hosted ESM bundle URL.`);
  }
  const isLocalDevLoopback = entry.trust === 'local-dev' && isAllowedLoopbackDevPluginUrl(bundleUrl);
  let requestUrl = bundleUrl;
  if (options?.cacheBust) {
    try {
      const busted = new URL(bundleUrl);
      busted.searchParams.set('_t', String(Date.now()));
      requestUrl = busted.toString();
    } catch {
      requestUrl = bundleUrl;
    }
  }
  const res = await fetchImpl(requestUrl, {
    ...(options?.cacheBust ? { cache: 'no-store' } : {}),
    redirect: 'error',
    credentials: 'omit',
  });
  if (!res.ok) throw new Error(`Failed to fetch plugin bundle (${res.status}): ${bundleUrl}`);
  if (
    isLocalDevLoopback &&
    typeof res.url === 'string' &&
    res.url.length > 0 &&
    !isAllowedLoopbackDevPluginUrl(res.url)
  ) {
    throw new Error(
      `PLUGIN_DEV_REDIRECT_BLOCKED: Local dev plugin fetch resolved to non-loopback URL "${res.url}".`,
    );
  }
  const rawBytes = await readResponseBytesWithLimit(res, MAX_PLUGIN_BUNDLE_BYTES, bundleUrl);
  const sourceText = new TextDecoder().decode(rawBytes);

  const check = await verifyPluginBundleSecurity(rawBytes, sourceText, entry.sha384, {
    allowUnsignedLocalDev: isLocalDevLoopback,
    permissions: entry.permissions ?? [],
  });
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const warningNotice =
    check.sriStatus === 'unsigned-local-dev'
      ? 'Unsigned Local Dev plugin (loopback only) — SHA-384 SRI check skipped for development.'
      : undefined;

  const permissions = entry.permissions ?? [];
  const capabilityEnforcer = createStudioCapabilityEnforcer(entry.id, permissions);

  // Browser runtime boundary (#200): execute remote ESM bundles inside a dedicated isolated Web Worker
  // (no window/document/localStorage/StudioDoc access, shadowed network/storage globals).
  if (typeof globalThis.Worker === 'function' && typeof globalThis.Blob === 'function' && typeof globalThis.URL?.createObjectURL === 'function') {
    const { handle } = await spawnDedicatedPluginWorker(
      sourceText,
      {
        pluginId: entry.id,
        permissions,
        allowedFetchOrigins: extractStudioAllowedFetchOrigins(permissions),
      },
      options?.workerTimeoutMs ?? 5_000,
    );
    const paramSchema = extractPluginParamSchema(null, entry);
    return {
      id: entry.id,
      entry,
      descriptor: null,
      moduleExports: Object.freeze({}),
      paramSchema,
      verifiedSha384: check.actualSha384,
      sriStatus: check.sriStatus,
      isolationMode: 'dedicated-worker',
      ...(warningNotice ? { warningNotice } : {}),
      workerHandle: handle,
      capabilityEnforcer,
      dispose: () => handle.terminate(),
    };
  }

  // Headless Node test/SSR fallback where browser `Worker` API is unavailable:
  // Bind this plugin exclusively to its own one-time Symbol-token capability-gated SDK bridge (#197).
  const bridgeHandle = createCapabilityGatedSdkBridge(entry.id, permissions);
  bridgeHandle.installOnGlobal();
  const rewritten = rewriteBareSdkImportsForHost(sourceText, bridgeHandle.slotKey);
  const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten, 'utf8').toString('base64')}`;
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ dataUrl)) as Record<string, unknown>;
  } finally {
    // Always consume/dispose one-time token right after module evaluation (zero lingering global handles).
    bridgeHandle.dispose();
  }

  const candidate = (mod.default ?? null) as DefinedCadPlugin | null;
  let pluginDispose = () => {};
  if (candidate && typeof candidate.register === 'function') {
    const hasOps = Array.isArray(candidate.operations) && candidate.operations.length > 0;
    const hasCatalogs =
      (Array.isArray(candidate.profileCatalogs) && candidate.profileCatalogs.length > 0) ||
      (Array.isArray(candidate.sheetBendTables) && candidate.sheetBendTables.length > 0) ||
      (Array.isArray(candidate.partCatalogs) && candidate.partCatalogs.length > 0);
    const hasDfm = Array.isArray(candidate.dfmRulePacks) && candidate.dfmRulePacks.length > 0;
    try {
      if (hasOps) bridgeHandle.enforcer.assert('brep:write', 'plugin.register(operations)');
      if (hasCatalogs) {
        bridgeHandle.enforcer.assert('catalog:read', 'plugin.register(catalogs)');
        bridgeHandle.enforcer.assert('brep:write', 'plugin.register(catalogs)');
      }
      if (hasDfm) {
        bridgeHandle.enforcer.assert('dfm:evaluate', 'plugin.register(dfmRulePacks)');
        bridgeHandle.enforcer.assert('brep:write', 'plugin.register(dfmRulePacks)');
      }

      // Reject bundles whose declared manifest.id disagrees with the marketplace entry.id (#245)
      // so a malicious bundle can never unregister or spoof another registered plugin.
      if (candidate.manifest?.id && candidate.manifest.id !== entry.id) {
        throw new Error(
          `PLUGIN_ID_MISMATCH: Plugin manifest ID "${candidate.manifest.id}" does not match marketplace entry ID "${entry.id}".`,
        );
      }

      // Cleanly unregister ONLY the verified marketplace entry.id on reload (never blindly pass replace: true
      // which would allow remote/untrusted plugins to hijack core or third-party operations).
      const candidateId = entry.id;
      if (CadPluginSdk.CadPluginRegistry.has(candidateId)) {
        CadPluginSdk.CadPluginRegistry.unregister(candidateId);
      }

      if (hasOps) {
        for (const op of candidate.operations) {
          const existingOp = CadPluginSdk.PartOperationRegistry.get(op.kind);
          if (existingOp && existingOp.domain !== candidateId) {
            throw new Error(
              `PLUGIN_OP_CONFLICT: Plugin "${candidateId}" cannot overwrite existing operation "${op.kind}" owned by "${existingOp.domain}".`,
            );
          }
        }
      }

      const maybeDispose = candidate.register();
      if (typeof maybeDispose === 'function') pluginDispose = maybeDispose;
    } catch (err) {
      bridgeHandle.dispose();
      throw err;
    }
  }

  const paramSchema = extractPluginParamSchema(candidate, entry);
  return {
    id: entry.id,
    entry,
    descriptor: candidate,
    moduleExports: Object.freeze({ ...mod }),
    paramSchema,
    verifiedSha384: check.actualSha384,
    sriStatus: check.sriStatus,
    isolationMode: 'isolated-host-eval',
    ...(warningNotice ? { warningNotice } : {}),
    capabilityEnforcer: bridgeHandle.enforcer,
    dispose: () => {
      try {
        pluginDispose();
      } finally {
        bridgeHandle.dispose();
      }
    },
  };
}

/** Inspects registered Profile / Bend-Table catalogs or feature metadata on a loaded plugin. */
export function inspectLoadedPluginCatalog(loaded: LoadedStudioPlugin): PluginCatalogInspection {
  const profCatalogs = (loaded.descriptor?.profileCatalogs ?? []) as readonly ProfileCatalogProvider[];
  if (profCatalogs.length > 0) {
    loaded.capabilityEnforcer.assert('catalog:read', 'inspectLoadedPluginCatalog(profileCatalogs)');
    const cat = profCatalogs[0];
    const rawItems = cat.listProfiles();
    const items = Array.isArray(rawItems) ? rawItems : [];
    return {
      kind: 'profile-catalog',
      summary: `${cat.name} (${items.length} profiles)`,
      rows: items.map(item => ({
        id: item.id,
        label: item.name,
        detail: `${item.family} · ${item.areaMm2 ? `${item.areaMm2.toFixed(0)} mm²` : 'parametric'}`,
      })),
    };
  }
  const bendTables = (loaded.descriptor?.sheetBendTables ?? []) as readonly SheetBendTableProvider[];
  if (bendTables.length > 0) {
    loaded.capabilityEnforcer.assert('catalog:read', 'inspectLoadedPluginCatalog(sheetBendTables)');
    const tbl = bendTables[0];
    const mats = tbl.materials ?? [];
    return {
      kind: 'sheet-bend-table',
      summary: `${tbl.name} (${mats.length} materials)`,
      rows: mats.map(mat => {
        const maybeRes = tbl.lookupBendAllowance({ material: mat, thicknessMm: 2, innerRadiusMm: 2, bendAngleDeg: 90 });
        const res = maybeRes && !('then' in maybeRes) ? maybeRes : null;
        return {
          id: mat,
          label: mat,
          detail: res
            ? `K=${res.kFactor.toFixed(2)} · BA(2mm,90°)=${res.bendAllowanceMm.toFixed(2)} mm`
            : 'async bend table',
        };
      }),
    };
  }
  const op = loaded.descriptor?.operations?.[0];
  return {
    kind: 'feature',
    summary: op ? `Feature op "${op.kind}" · MCP tool "${op.mcp?.toolName ?? op.kind}"` : loaded.entry.name,
    rows: Object.entries(loaded.paramSchema).map(([name, field]) => ({
      id: name,
      label: field.label ?? name,
      detail: field.kind,
    })),
  };
}

/**
 * Executes a loaded plugin with user-configured `PluginParamSchema` values, producing an exact
 * B-Rep solid and returning an updated `StudioDoc` with the new solid inserted (`kind: 'import'`).
 * Strictly enforces `brep:write` capability before running geometry creation or mutating `doc` (#197).
 */
export function executeLoadedPluginIntoDoc(
  doc: StudioDoc,
  loaded: LoadedStudioPlugin,
  values: Readonly<Record<string, string | number | boolean>>,
): { readonly doc: StudioDoc; readonly partName: string; readonly faceCount: number } {
  loaded.capabilityEnforcer.assert('brep:write', 'executeLoadedPluginIntoDoc');
  let brep: Brep | null = null;
  let partName = loaded.entry.name;

  const op = loaded.descriptor?.operations?.[0];
  if (op) {
    const validated = loaded.descriptor?.validateParams
      ? loaded.descriptor.validateParams(op.kind, values)
      : { ok: true as const, values };
    if (!validated.ok) {
      const errs =
        'errors' in validated && Array.isArray(validated.errors)
          ? validated.errors.map(String).join('; ')
          : 'Invalid plugin parameter values';
      const issues =
        'errors' in validated && Array.isArray(validated.errors)
          ? validated.errors.map(String)
          : [errs];
      throw new PluginInvalidInputError(
        'PLUGIN_INVALID_PARAMS',
        `Plugin "${loaded.id}" rejected parameters for "${op.kind}": ${errs}`,
        { issues },
      );
    }
    const effectiveValues = validated.values;
    const featurePayload: Record<string, unknown> = {
      ...effectiveValues,
      id: 'plugin_feature',
      kind: op.kind,
    };
    try {
      const snapshot = evaluateCadPart({
        format: 'barocss-cad-part',
        version: 1,
        units: 'mm',
        parameters: {},
        features: [featurePayload as unknown as Parameters<typeof evaluateCadPart>[0]['features'][number]],
      });
      brep = outputOf(snapshot, 'plugin_feature').brep;
    } catch (evalErr) {
      // Some v2 plugins declare human-unit parameter keys (e.g. `moduleMm`, `pressureAngleDeg`)
      // which the kernel's R7.7b JSON-field validator rejects on raw `evaluateCadPart` features.
      // Fall back to executing the verified plugin's own `op.handler` with a sandboxed context.
      if (typeof op.handler === 'function') {
        const directCtx = {
          dim: (raw: unknown, _field?: string, positive?: boolean): number => {
            const n = Number(raw);
            if (!Number.isFinite(n) || (positive && n <= 0)) {
              throw new PluginInvalidInputError(
                'PLUGIN_INVALID_PARAMS',
                `Invalid plugin dimension value: ${String(raw)}`,
              );
            }
            return n;
          },
          number: (raw: unknown): number => Number(raw),
          boolean: (raw: unknown): boolean => Boolean(raw),
          string: (raw: unknown): string => String(raw ?? ''),
        };
        const thunk = op.handler(featurePayload as never, directCtx as never);
        const out = typeof thunk === 'function' ? thunk() : thunk;
        if (out && typeof out === 'object' && 'brep' in out && (out as { brep?: Brep }).brep) {
          brep = (out as { brep: Brep }).brep;
        } else {
          throw evalErr;
        }
      } else {
        throw evalErr;
      }
    }
    partName = `${op.ui?.label ?? loaded.entry.name}`;
  } else if (typeof loaded.moduleExports.buildExtrusionBeamBrep === 'function') {
    const profileId = String(values.profileId ?? 't-slot-4040');
    const lengthMm = Number(values.lengthMm ?? 120);
    brep = (loaded.moduleExports.buildExtrusionBeamBrep as (p: string, l: number) => Brep)(profileId, lengthMm);
    partName = `${profileId} (${lengthMm} mm)`;
  } else if (typeof loaded.moduleExports.createPreviewBrep === 'function') {
    brep = (loaded.moduleExports.createPreviewBrep as () => Brep)();
  }

  if (!brep) {
    throw new Error(`Plugin "${loaded.id}" does not produce a 3D B-Rep solid.`);
  }

  // Offset newly inserted solid cleanly along +X when existing bodies occupy the origin
  let finalBrep = brep;
  if (doc.nodes.length > 0) {
    try {
      const existingSnap = snapshotOf(doc);
      let existingMaxX = -Infinity;
      for (const out of existingSnap.outputs) {
        if (!out.brep) continue;
        for (const v of out.brep.vertices) {
          if (v.point[0] > existingMaxX) existingMaxX = v.point[0];
        }
      }
      let newMinX = Infinity;
      for (const v of brep.vertices) {
        if (v.point[0] < newMinX) newMinX = v.point[0];
      }
      if (Number.isFinite(existingMaxX) && Number.isFinite(newMinX) && newMinX <= existingMaxX + 8) {
        const shiftX = Math.round((existingMaxX - newMinX + 16) * 100) / 100;
        finalBrep = transformBrep(brep, {
          matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          offset: [shiftX, 0, 0],
        });
      }
    } catch {
      // Keep original placement if doc cannot be evaluated yet.
    }
  }

  const step = exportStep(finalBrep, { name: partName });
  const nextDoc = withNode(doc, { kind: 'import', name: partName, step });
  return {
    doc: nextDoc,
    partName,
    faceCount: finalBrep.faces.length,
  };
}

export const MAX_PLUGIN_STEP_BYTES = 16 * 1024 * 1024; // 16 MiB

/**
 * Validates an untrusted STEP string returned from an isolated plugin Worker BEFORE inserting it
 * into `StudioDoc`: enforces a 16 MiB byte cap, strict ISO-10303-21 framing, and parses into a
 * valid B-Rep via `importStep()`.
 */
export function validatePluginStepPayload(
  rawStep: string,
  pluginId: string,
): { readonly step: string; readonly faceCount: number } {
  const byteLength = new TextEncoder().encode(rawStep).byteLength;
  if (byteLength > MAX_PLUGIN_STEP_BYTES) {
    throw new Error(
      `PLUGIN_STEP_TOO_LARGE: Plugin "${pluginId}" returned STEP payload of ${byteLength} bytes (max ${MAX_PLUGIN_STEP_BYTES}).`,
    );
  }
  const trimmed = rawStep.trim();
  if (!trimmed.startsWith('ISO-10303-21;') || !trimmed.endsWith('END-ISO-10303-21;')) {
    throw new Error(
      `PLUGIN_STEP_INVALID: Plugin "${pluginId}" returned malformed STEP framing (expected ISO-10303-21; ... END-ISO-10303-21;).`,
    );
  }
  let parsedBrep: Brep;
  try {
    parsedBrep = importStep(trimmed);
  } catch (err) {
    throw new Error(
      `PLUGIN_STEP_PARSE_FAILED: Plugin "${pluginId}" returned unparseable STEP payload: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!parsedBrep || !Array.isArray(parsedBrep.faces) || parsedBrep.faces.length === 0) {
    throw new Error(
      `PLUGIN_STEP_PARSE_FAILED: Plugin "${pluginId}" STEP payload produced zero B-Rep faces.`,
    );
  }
  return {
    step: trimmed,
    faceCount: parsedBrep.faces.length,
  };
}

export interface ExecuteLoadedPluginResult {
  readonly doc: StudioDoc;
  readonly partName: string;
  readonly faceCount: number;
}

export interface ExecuteLoadedPluginOptions {
  readonly budget?: PluginWorkerBudget;
  readonly source?: PluginCommandSource;
}

/**
 * Budgeted, typed execution of a loaded Studio plugin using the unified JSON command surface
 * (`{ command, args, schemaVersion: 1 }`), returning a discriminated `PluginExecutionOutcome`
 * that strictly separates `invalid-input` (`shouldOpenCrashDialog: false`) from `crash`
 * (`shouldOpenCrashDialog: true`) (#2384).
 */
async function executeLoadedPluginIntoDocOutcome(
  doc: StudioDoc,
  loaded: LoadedStudioPlugin,
  values: Readonly<Record<string, string | number | boolean>>,
  options?: ExecuteLoadedPluginOptions,
): Promise<PluginExecutionOutcome<ExecuteLoadedPluginResult>> {
  try {
    loaded.capabilityEnforcer.assert('brep:write', 'executeLoadedPluginIntoDocAsync');
  } catch (err) {
    return classifyPluginExecutionError(err);
  }

  let budget: NormalizedPluginWorkerBudget;
  try {
    budget = normalizePluginWorkerBudget(options?.budget);
  } catch (err) {
    return classifyPluginExecutionError(err);
  }

  const opKind = loaded.workerHandle
    ? loaded.workerHandle.operationKinds?.[0] ?? loaded.descriptor?.operations?.[0]?.kind
    : loaded.descriptor?.operations?.[0]?.kind ?? loaded.id;

  if (!opKind) {
    return classifyPluginExecutionError(
      new PluginInvalidInputError(
        'PLUGIN_NO_DECLARED_OPERATION',
        `Isolated Worker plugin "${loaded.id}" declared no executable operation kind.`,
      ),
    );
  }

  const envelopeCheck = validateUnifiedPluginCommand({
    command: opKind,
    args: values,
    schemaVersion: UNIFIED_COMMAND_SCHEMA_VERSION,
    source: options?.source ?? 'plugin',
  });
  if (!envelopeCheck.ok) {
    return classifyPluginExecutionError(envelopeCheck);
  }

  if (!loaded.workerHandle) {
    return executeIsolatedPluginCommand<ExecuteLoadedPluginResult>({
      pluginId: loaded.id,
      permissions: loaded.entry.permissions ?? [],
      budget,
      envelope: envelopeCheck.envelope,
      fallbackExecutor: (env) =>
        executeLoadedPluginIntoDoc(
          doc,
          loaded,
          env.args as Readonly<Record<string, string | number | boolean>>,
        ),
    });
  }

  const host = new PluginWorkerHost({
    pluginId: loaded.id,
    permissions: loaded.entry.permissions ?? [],
    budget,
    workerHandle: loaded.workerHandle,
    borrowWorkerHandle: true,
  });
  const workerOutcome = await (async () => {
    try {
      return await host.executeCommand<{
        readonly brep?: Brep;
        readonly step?: string;
        readonly faceCount?: number;
      }>(envelopeCheck.envelope, budget);
    } finally {
      host.dispose();
    }
  })();

  if (!workerOutcome.ok) {
    return workerOutcome;
  }

  const payload = workerOutcome.value;
  if (!payload || typeof payload !== 'object') {
    return classifyPluginExecutionError(
      new PluginCrashError(
        'PLUGIN_BREP_INVALID',
        `Isolated Worker plugin "${loaded.id}" failed to return a structured geometry payload.`,
      ),
    );
  }

  try {
    if (typeof payload.step === 'string') {
      const validatedStep = validatePluginStepPayload(payload.step, loaded.id);
      const nextDoc = withNode(doc, { kind: 'import', name: loaded.entry.name, step: validatedStep.step });
      return Object.freeze({
        ok: true,
        value: { doc: nextDoc, partName: loaded.entry.name, faceCount: validatedStep.faceCount },
        command: workerOutcome.command,
        schemaVersion: workerOutcome.schemaVersion,
        isolation: workerOutcome.isolation,
        elapsedMs: workerOutcome.elapsedMs,
        estimatedMemoryBytes: workerOutcome.estimatedMemoryBytes,
      });
    }
    if (
      !payload.brep ||
      typeof payload.brep !== 'object' ||
      !Array.isArray(payload.brep.faces) ||
      payload.brep.faces.length === 0
    ) {
      throw new PluginCrashError(
        'PLUGIN_BREP_INVALID',
        `Isolated Worker plugin "${loaded.id}" did not return a valid non-empty B-Rep or STEP payload.`,
      );
    }
    const rawStep = exportStep(payload.brep, { name: loaded.entry.name });
    const validatedStep = validatePluginStepPayload(rawStep, loaded.id);
    const nextDoc = withNode(doc, { kind: 'import', name: loaded.entry.name, step: validatedStep.step });
    return Object.freeze({
      ok: true,
      value: { doc: nextDoc, partName: loaded.entry.name, faceCount: validatedStep.faceCount },
      command: workerOutcome.command,
      schemaVersion: workerOutcome.schemaVersion,
      isolation: workerOutcome.isolation,
      elapsedMs: workerOutcome.elapsedMs,
      estimatedMemoryBytes: workerOutcome.estimatedMemoryBytes,
    });
  } catch (err) {
    return classifyPluginExecutionError(err);
  }
}

/**
 * Asynchronous counterpart to `executeLoadedPluginIntoDoc` that executes dedicated-Worker-isolated
 * plugins over structured `postMessage` without touching the main window realm (#200, #2384).
 * Throws `PluginInvalidInputError` (`shouldOpenCrashDialog: false`) for validation refusals and
 * `PluginCrashError` (`shouldOpenCrashDialog: true`) for timeouts, memory cap OOMs, or crashes.
 */
export async function executeLoadedPluginIntoDocAsync(
  doc: StudioDoc,
  loaded: LoadedStudioPlugin,
  values: Readonly<Record<string, string | number | boolean>>,
  options?: ExecuteLoadedPluginOptions,
): Promise<ExecuteLoadedPluginResult> {
  const outcome = await executeLoadedPluginIntoDocOutcome(doc, loaded, values, options);
  if (!outcome.ok) {
    if (outcome.kind === 'invalid-input') {
      throw new PluginInvalidInputError(outcome.code, outcome.message, {
        issues: outcome.issues,
        fieldErrors: outcome.fieldErrors,
      });
    }
    throw new PluginCrashError(outcome.code, outcome.message, {
      timedOut: outcome.timedOut,
      memoryExceeded: outcome.memoryExceeded,
    });
  }
  return outcome.value;
}

export function loadPersistedInstalledPlugins(): readonly PersistedInstalledPlugin[] {
  try {
    const raw = globalThis.localStorage?.getItem(INSTALLED_PLUGINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePersistedInstalledPlugins(list: readonly PersistedInstalledPlugin[]): void {
  try {
    globalThis.localStorage?.setItem(INSTALLED_PLUGINS_STORAGE_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
}
