/**
 * Third-Party `.bcad` Plugin Auto-Resolve & Runtime Capability Enforcement (`barocss/cad-studio#197`).
 *
 * Security & correctness invariants:
 * 1. **Zero silent auto-execution**: Uninstalled third-party plugins referenced by `.bcad` nodes
 *    (by `pluginId` or `namespace:kind`) are looked up in the marketplace registry, checked for a
 *    mandatory `sha384-<64-base64>` SRI digest, and surfaced as a structured `PluginInstallProposal`.
 *    No remote bundle is fetched or executed until an explicit `confirmInstall(proposal)` returns `true`.
 * 2. **Mandatory SHA-384 SRI**: Remote marketplace bundles missing a valid SHA-384 SRI digest or
 *    failing digest verification are refused deterministically.
 * 3. **Real Runtime Capability Enforcement**: Every plugin's SDK bridge (`@barocss/cad` and
 *    `@barocss/cad/plugin`) and host execution entry points strictly enforce declared
 *    `brep:read`, `brep:write`, `catalog:read`, and `dfm:evaluate` capabilities at runtime,
 *    throwing `PluginCapabilityDeniedError` (`code: 'PLUGIN_CAPABILITY_DENIED'`) on unauthorized calls.
 */
import * as CadSdk from '@barocss/cad';
import * as CadPluginSdk from '@barocss/cad/plugin';
import {
  defineCadPluginV3,
  PLUGIN_SPI_V3_VERSION,
  type CadPluginV3,
  type FeatureNodeSpec,
  type PartOperationHandler,
} from '@barocss/cad/plugin';
import type {
  PluginNodeResolverRequest,
} from '@barocss/cad-model/doc';
import { isValidSha384Sri } from './pluginWorkerSandbox';

export type StudioPluginCapability =
  | 'brep:read'
  | 'brep:write'
  | 'catalog:read'
  | 'dfm:evaluate';

export interface StudioPluginCapabilityAuditEntry {
  readonly timestamp: string;
  readonly pluginId: string;
  readonly capability: StudioPluginCapability;
  readonly symbol: string;
  readonly allowed: boolean;
  readonly reason?: string;
}

export class PluginCapabilityDeniedError extends Error {
  readonly code = 'PLUGIN_CAPABILITY_DENIED' as const;
  readonly pluginId: string;
  readonly capability: StudioPluginCapability;
  readonly symbol: string;

  constructor(pluginId: string, capability: StudioPluginCapability, symbol: string, detail?: string) {
    super(
      `PLUGIN_CAPABILITY_DENIED: Plugin "${pluginId}" lacks required permission "${capability}" to call "${symbol}"${detail ? ` (${detail})` : ''}.`,
    );
    this.name = 'PluginCapabilityDeniedError';
    this.pluginId = pluginId;
    this.capability = capability;
    this.symbol = symbol;
  }
}

export interface StudioCapabilityEnforcer {
  readonly pluginId: string;
  readonly grantedPermissions: ReadonlySet<string>;
  readonly has: (capability: StudioPluginCapability) => boolean;
  readonly assert: (capability: StudioPluginCapability, symbol: string, detail?: string) => void;
  readonly getAuditLog: () => readonly StudioPluginCapabilityAuditEntry[];
}

/** Pure declarative metadata/error helpers that never read/mutate B-Rep, catalogs, or DFM state. */
const ALWAYS_ALLOWED_PLUGIN_SYMBOLS: ReadonlySet<string> = new Set([
  'defineCadPlugin',
  'defineCadPluginV3',
  'definePartOperation',
  'validatePluginParams',
  'pluginParamsToJsonSchema',
  'PLUGIN_SPI_VERSION',
  'PLUGIN_SPI_V3_VERSION',
  'PLUGIN_STATIC_SCAN_MODE',
  'PLUGIN_STATIC_SCAN_DISCLAIMER',
  'PLUGIN_WORKER_PROTOCOL_VERSION',
  'PLUGIN_WORKER_SHADOWED_GLOBALS',
  'BarocssError',
  'isKernelDiagnostic',
  'kernelDiagnosticOf',
  'parseSriSha384',
  'validateSriSha384',
  'extractAllowedFetchOrigins',
]);

const DFM_SYMBOLS: ReadonlySet<string> = new Set([
  'getDfmRulePack',
  'listDfmRulePacks',
  'registerDfmRulePack',
  'unregisterDfmRulePack',
]);

const CATALOG_SYMBOLS: ReadonlySet<string> = new Set([
  'getPartCatalogProvider',
  'listPartCatalogProviders',
  'registerPartCatalogProvider',
  'unregisterPartCatalogProvider',
  'getProfileCatalogProvider',
  'listProfileCatalogProviders',
  'registerProfileCatalogProvider',
  'unregisterProfileCatalogProvider',
  'getSheetBendTableProvider',
  'listSheetBendTableProviders',
  'registerSheetBendTableProvider',
  'unregisterSheetBendTableProvider',
]);

const BREP_READ_SYMBOLS: ReadonlySet<string> = new Set([
  'checkBrep',
  'checkOutput',
  'massPropertiesOf',
  'brepSurfaceArea',
  'brepEnclosingBounds',
  'outputOf',
  'queryBrepDisplayMetadata',
  'queryFaceEditCapabilities',
  'exportStep',
  'exportStepAssembly',
  'exportStl',
  'refusalCodeOf',
  'getPartOperation',
  'hasPartOperation',
  'listRegisteredPartOperations',
]);

/**
 * Classifies an SDK export symbol into its required runtime capability (`brep:read`, `brep:write`,
 * `catalog:read`, `dfm:evaluate`, or `null` for pure declarative/error helpers).
 * Unknown callable functions default-deny to `brep:write` so new kernel mutators are never exposed unchecked.
 */
export function requiredCapabilityForSdkSymbol(
  _specifier: '@barocss/cad' | '@barocss/cad/plugin',
  symbol: string,
): StudioPluginCapability | null {
  if (ALWAYS_ALLOWED_PLUGIN_SYMBOLS.has(symbol)) return null;
  if (DFM_SYMBOLS.has(symbol) || /dfm/i.test(symbol)) return 'dfm:evaluate';
  if (CATALOG_SYMBOLS.has(symbol) || /catalog|bendtable/i.test(symbol)) return 'catalog:read';
  if (
    BREP_READ_SYMBOLS.has(symbol) ||
    symbol.startsWith('query') ||
    symbol.startsWith('check') ||
    symbol.startsWith('measure') ||
    symbol.startsWith('inspect') ||
    symbol.startsWith('tessellate') ||
    symbol.startsWith('export')
  ) {
    return 'brep:read';
  }
  return 'brep:write';
}

/** Creates a strict runtime capability enforcer with an immutable audit trail for a plugin. */
export function createStudioCapabilityEnforcer(
  pluginId: string,
  permissions: readonly string[],
): StudioCapabilityEnforcer {
  const granted = new Set(permissions.map(p => p.trim()).filter(Boolean));
  const audit: StudioPluginCapabilityAuditEntry[] = [];

  const has = (capability: StudioPluginCapability): boolean => granted.has(capability);

  const assert = (capability: StudioPluginCapability, symbol: string, detail?: string): void => {
    const allowed = granted.has(capability);
    audit.push(
      Object.freeze({
        timestamp: new Date().toISOString(),
        pluginId,
        capability,
        symbol,
        allowed,
        ...(allowed ? {} : { reason: detail ?? `Missing required permission "${capability}"` }),
      }),
    );
    if (!allowed) {
      throw new PluginCapabilityDeniedError(pluginId, capability, symbol, detail);
    }
  };

  return Object.freeze({
    pluginId,
    grantedPermissions: granted,
    has,
    assert,
    getAuditLog: () => Object.freeze([...audit]),
  });
}

function wrapObjectMembersWithCapabilities(
  source: Readonly<Record<string, unknown>>,
  specifier: '@barocss/cad' | '@barocss/cad/plugin',
  enforcer: StudioCapabilityEnforcer,
): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'PartOperationRegistry' && value && typeof value === 'object') {
      const reg = value as typeof CadPluginSdk.PartOperationRegistry;
      out[key] = Object.freeze({
        define: reg.define,
        get: (kind: string) => {
          enforcer.assert('brep:read', 'PartOperationRegistry.get');
          return reg.get(kind);
        },
        has: (kind: string) => {
          enforcer.assert('brep:read', 'PartOperationRegistry.has');
          return reg.has(kind);
        },
        list: () => {
          enforcer.assert('brep:read', 'PartOperationRegistry.list');
          return reg.list();
        },
        register: (kind: string, handler: PartOperationHandler, options?: Parameters<typeof reg.register>[2]) => {
          enforcer.assert('brep:write', 'PartOperationRegistry.register');
          return reg.register(kind, handler, options);
        },
        unregister: (kind: string) => {
          enforcer.assert('brep:write', 'PartOperationRegistry.unregister');
          return reg.unregister(kind);
        },
      });
      continue;
    }

    if (typeof value === 'function') {
      const requiredCap = requiredCapabilityForSdkSymbol(specifier, key);
      if (requiredCap === null) {
        out[key] = value;
      } else {
        const fn = value as (...args: unknown[]) => unknown;
        out[key] = function gatedSdkCall(this: unknown, ...args: unknown[]) {
          enforcer.assert(requiredCap, `${specifier}:${key}`);
          return fn.apply(this, args);
        };
      }
    } else {
      out[key] = value;
    }
  }
  return Object.freeze(out);
}

export interface CapabilityGatedSdkBridgeHandle {
  readonly pluginId: string;
  readonly slotKey: string;
  readonly enforcer: StudioCapabilityEnforcer;
  readonly bridge: Readonly<{
    readonly '@barocss/cad': Readonly<Record<string, unknown>>;
    readonly '@barocss/cad/plugin': Readonly<Record<string, unknown>>;
  }>;
  readonly installOnGlobal: () => void;
  readonly dispose: () => void;
}

let bridgeSeq = 0;

/**
 * Builds a per-plugin frozen SDK bridge (`@barocss/cad` + `@barocss/cad/plugin`) that enforces
 * declared `brep:read`, `brep:write`, `catalog:read`, and `dfm:evaluate` capabilities on every call.
 */
export function createCapabilityGatedSdkBridge(
  pluginId: string,
  permissions: readonly string[],
  rawModules?: {
    readonly cad?: Readonly<Record<string, unknown>>;
    readonly plugin?: Readonly<Record<string, unknown>>;
  },
): CapabilityGatedSdkBridgeHandle {
  const enforcer = createStudioCapabilityEnforcer(pluginId, permissions);
  const slotKey = `${pluginId}::${++bridgeSeq}`;
  const cadSrc = rawModules?.cad ?? (CadSdk as unknown as Readonly<Record<string, unknown>>);
  const pluginSrc = rawModules?.plugin ?? (CadPluginSdk as unknown as Readonly<Record<string, unknown>>);

  const bridge = Object.freeze({
    '@barocss/cad': wrapObjectMembersWithCapabilities(cadSrc, '@barocss/cad', enforcer),
    '@barocss/cad/plugin': wrapObjectMembersWithCapabilities(pluginSrc, '@barocss/cad/plugin', enforcer),
  });

  const installOnGlobal = (): void => {
    const g = globalThis as Record<string, unknown>;
    if (!g.__BAROCSS_CAD_PLUGIN_BRIDGES__ || typeof g.__BAROCSS_CAD_PLUGIN_BRIDGES__ !== 'object') {
      g.__BAROCSS_CAD_PLUGIN_BRIDGES__ = Object.create(null);
    }
    (g.__BAROCSS_CAD_PLUGIN_BRIDGES__ as Record<string, unknown>)[slotKey] = bridge;
  };

  const dispose = (): void => {
    const g = globalThis as Record<string, unknown>;
    const table = g.__BAROCSS_CAD_PLUGIN_BRIDGES__ as Record<string, unknown> | undefined;
    if (table && slotKey in table) {
      delete table[slotKey];
    }
  };

  return Object.freeze({
    pluginId,
    slotKey,
    enforcer,
    bridge,
    installOnGlobal,
    dispose,
  });
}

// ---------------------------------------------------------------------------
// Third-Party Marketplace Lookup, Mandatory SRI Pre-Flight & User Proposals
// ---------------------------------------------------------------------------

export interface MarketplaceEntryLike {
  readonly id: string;
  readonly slug?: string;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly description: string;
  readonly kind?: string;
  readonly permissions: readonly string[];
  readonly sha384?: string;
  readonly verified?: boolean;
  readonly trust?: 'official' | 'community' | 'local-dev';
  readonly resolvedBundleUrl?: string;
  readonly cdnEntryUrl?: string;
  readonly entryUrl?: string;
}

export interface MarketplaceRegistryLike {
  readonly plugins: readonly MarketplaceEntryLike[];
}

export interface PluginInstallProposal {
  readonly pluginId: string;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly description: string;
  readonly trust: 'official' | 'community' | 'local-dev';
  readonly sha384: string;
  readonly bundleUrl: string;
  readonly permissions: readonly string[];
  readonly missingKinds: readonly string[];
  readonly nodeIndices: readonly number[];
  readonly createdAt: string;
  readonly entry: MarketplaceEntryLike;
}

export type PluginInstallConfirmationHandler = (
  proposal: PluginInstallProposal,
) => boolean | Promise<boolean>;

const pendingProposals = new Map<string, PluginInstallProposal>();
const proposalListeners = new Set<() => void>();

function notifyProposalListeners(): void {
  for (const fn of proposalListeners) fn();
}

export function listPendingPluginInstallProposals(): readonly PluginInstallProposal[] {
  return Object.freeze(Array.from(pendingProposals.values()));
}

export function getPendingPluginInstallProposal(pluginId: string): PluginInstallProposal | undefined {
  return pendingProposals.get(pluginId);
}

export function recordPendingPluginInstallProposal(proposal: PluginInstallProposal): void {
  pendingProposals.set(proposal.pluginId, Object.freeze(proposal));
  notifyProposalListeners();
}

export function dismissPendingPluginInstallProposal(pluginId: string): boolean {
  const removed = pendingProposals.delete(pluginId);
  if (removed) notifyProposalListeners();
  return removed;
}

export function clearPendingPluginInstallProposals(): void {
  if (pendingProposals.size === 0) return;
  pendingProposals.clear();
  notifyProposalListeners();
}

export function subscribePendingPluginInstallProposals(listener: () => void): () => void {
  proposalListeners.add(listener);
  return () => {
    proposalListeners.delete(listener);
  };
}

/**
 * Resolves a missing `.bcad` third-party plugin node request (`pluginId`, `namespace`, `kind`)
 * against a marketplace `registry.json` document.
 */
export function findMarketplaceEntryForNodeRequest(
  request: PluginNodeResolverRequest,
  registry: MarketplaceRegistryLike,
): MarketplaceEntryLike | null {
  const reqPluginId = request.pluginId?.trim().toLowerCase();
  const reqNamespace = request.namespace?.trim().toLowerCase();
  const reqKind = request.kind.trim().toLowerCase();

  // 1. Exact pluginId match
  if (reqPluginId) {
    const byId = registry.plugins.find(p => p.id.toLowerCase() === reqPluginId);
    if (byId) return byId;
  }

  // 2. Exact feature kind match
  const byKind = registry.plugins.find(p => p.kind && p.kind.toLowerCase() === reqKind);
  if (byKind) return byKind;

  // 3. Namespace match (matches entry.kind prefix, entry.slug, or dot-delimited segment of entry.id)
  if (reqNamespace) {
    const byNamespace = registry.plugins.find(p => {
      const kindPrefix = p.kind?.includes(':') ? p.kind.split(':')[0].toLowerCase() : null;
      if (kindPrefix && kindPrefix === reqNamespace) return true;
      if (p.slug && p.slug.toLowerCase() === reqNamespace) return true;
      const idParts = p.id.toLowerCase().split(/[.:/-]+/);
      return idParts.includes(reqNamespace);
    });
    if (byNamespace) return byNamespace;
  }

  return null;
}

/**
 * Validates that a marketplace entry satisfies mandatory pre-flight SRI & HTTPS requirements
 * before proposing installation to the user.
 */
export function validateMarketplaceProposalPreflight(
  entry: MarketplaceEntryLike,
): { readonly ok: true; readonly bundleUrl: string; readonly sha384: string } | { readonly ok: false; readonly reason: string } {
  const bundleUrl = entry.resolvedBundleUrl ?? entry.cdnEntryUrl ?? entry.entryUrl;
  if (!bundleUrl) {
    return { ok: false, reason: `Marketplace entry "${entry.id}" has no hosted ESM bundle URL.` };
  }
  let parsed: URL;
  try {
    parsed = new URL(bundleUrl);
  } catch {
    return { ok: false, reason: `Marketplace entry "${entry.id}" has an invalid bundle URL "${bundleUrl}".` };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: `Marketplace entry "${entry.id}" must be served over HTTPS (got "${parsed.protocol}").` };
  }
  if (!isValidSha384Sri(entry.sha384)) {
    return {
      ok: false,
      reason: `MISSING_SRI: Marketplace entry "${entry.id}" is missing a valid sha384-<64-base64> SRI digest and cannot be auto-resolved.`,
    };
  }
  return { ok: true, bundleUrl, sha384: entry.sha384.trim() };
}

/**
 * Adapts a verified loaded third-party plugin (v2 `DefinedCadPlugin` or v3 `CadPluginV3`) into a
 * capability-enforced `CadPluginV3` so `ensureNodePluginsLoaded` + `evaluateDoc` evaluate its
 * feature nodes through the unified `FeatureNodeRegistry` / `PartOperationRegistry` pipeline while
 * strictly enforcing `brep:write` at evaluation time.
 */
export function adaptLoadedThirdPartyPluginToV3(options: {
  readonly entry: MarketplaceEntryLike;
  readonly descriptor: unknown;
  readonly requestedKind: string;
  readonly enforcer: StudioCapabilityEnforcer;
}): CadPluginV3 {
  const { entry, descriptor, requestedKind, enforcer } = options;

  const wrapHandler = (kind: string, handler: PartOperationHandler): PartOperationHandler => {
    return (feature, ctx) => {
      enforcer.assert('brep:write', `node.evaluate(${kind})`, 'Evaluating constructive plugin feature requires brep:write');
      return handler(feature, ctx);
    };
  };

  // Case 1: Already a CadPluginV3 descriptor
  if (
    descriptor &&
    typeof descriptor === 'object' &&
    (descriptor as { apiVersion?: unknown }).apiVersion === PLUGIN_SPI_V3_VERSION &&
    'contributes' in descriptor
  ) {
    const v3 = descriptor as CadPluginV3;
    const wrappedNodes: FeatureNodeSpec[] = (v3.contributes.nodes ?? []).map(spec => ({
      ...spec,
      ...(spec.evaluate ? { evaluate: wrapHandler(spec.kind, spec.evaluate) } : {}),
    }));
    return defineCadPluginV3({
      ...v3,
      contributes: {
        ...v3.contributes,
        nodes: wrappedNodes,
      },
    });
  }

  // Case 2: v2 DefinedCadPlugin descriptor with `operations`
  const ops =
    descriptor && typeof descriptor === 'object' && Array.isArray((descriptor as { operations?: unknown }).operations)
      ? ((descriptor as { operations: ReadonlyArray<{ kind: string; handler: PartOperationHandler }> }).operations)
      : [];

  const nodes: FeatureNodeSpec[] = ops.map(op => ({
    kind: op.kind,
    category: 'solid',
    isBodyRoot: true,
    evaluate: wrapHandler(op.kind, op.handler),
  }));

  // Ensure requestedKind is also bound if the plugin exported an un-namespaced operation matching the tail
  if (!nodes.some(n => n.kind === requestedKind) && ops.length === 1) {
    nodes.push({
      kind: requestedKind,
      category: 'solid',
      isBodyRoot: true,
      evaluate: wrapHandler(requestedKind, ops[0].handler),
    });
  }

  return defineCadPluginV3({
    apiVersion: PLUGIN_SPI_V3_VERSION,
    id: entry.id,
    name: entry.name,
    version: entry.version,
    channel: 'stable',
    description: entry.description,
    author: entry.author,
    contributes: { nodes },
  });
}
