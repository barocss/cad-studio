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
  type CadPluginChannel,
  type CadPluginV3,
  type FeatureNodeSpec,
  type KernelOpSpec,
  type PartOperationHandler,
  type SelectionActionContext,
  type SelectionActionSpec,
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

const DFM_READ_SYMBOLS: ReadonlySet<string> = new Set([
  'getDfmRulePack',
  'listDfmRulePacks',
]);

const CATALOG_READ_SYMBOLS: ReadonlySet<string> = new Set([
  'getPartCatalogProvider',
  'listPartCatalogProviders',
  'getProfileCatalogProvider',
  'listProfileCatalogProviders',
  'getSheetBendTableProvider',
  'listSheetBendTableProviders',
]);

/**
 * Global catalog & DFM registry mutators MUST require write capability (`brep:write`)
 * so read/evaluate-only plugins (`catalog:read` / `dfm:evaluate`) cannot register or
 * unregister global providers or rule packs.
 */
const CATALOG_DFM_MUTATOR_SYMBOLS: ReadonlySet<string> = new Set([
  'registerPartCatalogProvider',
  'unregisterPartCatalogProvider',
  'registerProfileCatalogProvider',
  'unregisterProfileCatalogProvider',
  'registerSheetBendTableProvider',
  'unregisterSheetBendTableProvider',
  'registerDfmRulePack',
  'unregisterDfmRulePack',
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
  if (
    CATALOG_DFM_MUTATOR_SYMBOLS.has(symbol) ||
    /^(?:register|unregister)/i.test(symbol)
  ) {
    return 'brep:write';
  }
  if (DFM_READ_SYMBOLS.has(symbol) || /dfm/i.test(symbol)) return 'dfm:evaluate';
  if (CATALOG_READ_SYMBOLS.has(symbol) || /catalog|bendtable/i.test(symbol)) return 'catalog:read';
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

const SHADOW_HARNESS_READ_METHODS: ReadonlySet<string> = new Set([
  'listCandidates',
  'getActiveCandidate',
  'isCorpusCertified',
  'getReports',
  'exportReportsJson',
  'summarizeCandidate',
]);

const CAD_PLUGIN_REGISTRY_READ_METHODS: ReadonlySet<string> = new Set([
  'get',
  'has',
  'list',
  'listOperations',
  'listMcpToolSchemas',
]);

/** Tracks which plugin ID owns each bridge-registered part operation or CadPluginV2 ID. */
const registeredPartOpOwners = new Map<string, string>();
const registeredCadPluginOwners = new Map<string, string>();

function collectCallableMethodNames(target: object): string[] {
  const names = new Set<string>();
  for (const key of Object.getOwnPropertyNames(target)) {
    if (key === 'constructor') continue;
    try {
      if (typeof (target as Record<string, unknown>)[key] === 'function') {
        names.add(key);
      }
    } catch {
      // Ignore throwing getters when probing methods.
    }
  }
  let proto = Object.getPrototypeOf(target);
  while (proto && proto !== Object.prototype && proto !== Array.prototype) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (key === 'constructor') continue;
      try {
        if (typeof (target as Record<string, unknown>)[key] === 'function') {
          names.add(key);
        }
      } catch {
        // Ignore throwing prototype getters.
      }
    }
    proto = Object.getPrototypeOf(proto);
  }
  return [...names];
}

function assertPartOperationOwnership(
  kind: string,
  enforcer: StudioCapabilityEnforcer,
  symbol: string,
  hasOperation: (opKind: string) => boolean,
): void {
  if (!kind || !hasOperation(kind)) return;
  const owner = registeredPartOpOwners.get(kind);
  if (owner !== enforcer.pluginId) {
    throw new PluginCapabilityDeniedError(
      enforcer.pluginId,
      'brep:write',
      symbol,
      `Cannot overwrite or remove operation "${kind}" owned by "${owner ?? 'host'}"`,
    );
  }
}

function assertCanRegisterCadPlugin(
  pluginCandidate: unknown,
  enforcer: StudioCapabilityEnforcer,
  symbol: string,
  hasPlugin: (id: string) => boolean,
  hasOperation: (opKind: string) => boolean,
): void {
  enforcer.assert('brep:write', symbol);
  if (!pluginCandidate || typeof pluginCandidate !== 'object') return;
  const rec = pluginCandidate as Record<string, unknown>;
  const hasCatalogs =
    (Array.isArray(rec.partCatalogs) && rec.partCatalogs.length > 0) ||
    (Array.isArray(rec.profileCatalogs) && rec.profileCatalogs.length > 0) ||
    (Array.isArray(rec.sheetBendTables) && rec.sheetBendTables.length > 0);
  if (hasCatalogs) {
    enforcer.assert('catalog:read', symbol, 'Plugin declares catalog/bend-table providers');
  }
  if (Array.isArray(rec.dfmRulePacks) && rec.dfmRulePacks.length > 0) {
    enforcer.assert('dfm:evaluate', symbol, 'Plugin declares DFM rule packs');
  }

  const manifest = rec.manifest as Record<string, unknown> | undefined;
  const manifestId = typeof manifest?.id === 'string' ? manifest.id : '';
  if (manifestId && hasPlugin(manifestId)) {
    const owner = registeredCadPluginOwners.get(manifestId);
    if (owner !== enforcer.pluginId) {
      throw new PluginCapabilityDeniedError(
        enforcer.pluginId,
        'brep:write',
        symbol,
        `Cannot overwrite plugin "${manifestId}" owned by "${owner ?? 'host'}"`,
      );
    }
  }

  if (Array.isArray(rec.operations)) {
    for (const op of rec.operations) {
      const opKind = op && typeof op === 'object' && typeof (op as Record<string, unknown>).kind === 'string'
        ? ((op as Record<string, unknown>).kind as string)
        : '';
      if (opKind) {
        assertPartOperationOwnership(opKind, enforcer, symbol, hasOperation);
      }
    }
  }
}

function recordCadPluginOwnership(pluginCandidate: unknown, pluginId: string): void {
  if (!pluginCandidate || typeof pluginCandidate !== 'object') return;
  const rec = pluginCandidate as Record<string, unknown>;
  const manifest = rec.manifest as Record<string, unknown> | undefined;
  const manifestId = typeof manifest?.id === 'string' ? manifest.id : '';
  if (manifestId) {
    registeredCadPluginOwners.set(manifestId, pluginId);
  }
  if (Array.isArray(rec.operations)) {
    for (const op of rec.operations) {
      const opKind = op && typeof op === 'object' && typeof (op as Record<string, unknown>).kind === 'string'
        ? ((op as Record<string, unknown>).kind as string)
        : '';
      if (opKind) {
        registeredPartOpOwners.set(opKind, pluginId);
      }
    }
  }
}

function wrapDefinePartOperation(
  rawDefine: (...args: unknown[]) => unknown,
  enforcer: StudioCapabilityEnforcer,
  symbolName: string,
  hasOperation: (opKind: string) => boolean,
) {
  return function gatedDefinePartOperation(this: unknown, ...args: unknown[]) {
    const descriptor = rawDefine.apply(this, args);
    if (!descriptor || typeof descriptor !== 'object') return descriptor;
    const record = descriptor as Record<string, unknown>;
    const rawRegister = typeof record.register === 'function'
      ? (record.register as (...regArgs: unknown[]) => unknown)
      : null;
    if (!rawRegister) return descriptor;
    const opKind = typeof record.kind === 'string' ? record.kind : '';
    return Object.freeze({
      ...record,
      register: (options?: { replace?: boolean }) => {
        enforcer.assert('brep:write', `${symbolName}.register`);
        assertPartOperationOwnership(opKind, enforcer, `${symbolName}.register`, hasOperation);
        const result = rawRegister.call(descriptor, options);
        if (opKind) registeredPartOpOwners.set(opKind, enforcer.pluginId);
        return result;
      },
    });
  };
}

function wrapDefineCadPlugin(
  rawDefine: (...args: unknown[]) => unknown,
  enforcer: StudioCapabilityEnforcer,
  hasPlugin: (id: string) => boolean,
  hasOperation: (opKind: string) => boolean,
) {
  return function gatedDefineCadPlugin(this: unknown, ...args: unknown[]) {
    const plugin = rawDefine.apply(this, args);
    if (!plugin || typeof plugin !== 'object') return plugin;
    const record = plugin as Record<string, unknown>;
    const rawRegister = typeof record.register === 'function'
      ? (record.register as (...regArgs: unknown[]) => unknown)
      : null;
    if (!rawRegister) return plugin;
    return Object.freeze({
      ...record,
      register: (options?: { replace?: boolean }) => {
        assertCanRegisterCadPlugin(plugin, enforcer, 'defineCadPlugin.register', hasPlugin, hasOperation);
        const result = rawRegister.call(plugin, options);
        recordCadPluginOwnership(plugin, enforcer.pluginId);
        return result;
      },
    });
  };
}

function wrapObjectMembersWithCapabilities(
  source: Readonly<Record<string, unknown>>,
  specifier: '@barocss/cad' | '@barocss/cad/plugin',
  enforcer: StudioCapabilityEnforcer,
): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const partOpReg = (
    source.PartOperationRegistry && typeof source.PartOperationRegistry === 'object'
      ? source.PartOperationRegistry
      : CadPluginSdk.PartOperationRegistry
  ) as typeof CadPluginSdk.PartOperationRegistry;
  const cadPluginReg = (
    source.CadPluginRegistry && typeof source.CadPluginRegistry === 'object'
      ? source.CadPluginRegistry
      : CadPluginSdk.CadPluginRegistry
  ) as typeof CadPluginSdk.CadPluginRegistry;
  const hasPartOp = (kind: string): boolean =>
    typeof partOpReg?.has === 'function' ? Boolean(partOpReg.has(kind)) : false;
  const hasCadPlugin = (id: string): boolean =>
    typeof cadPluginReg?.has === 'function' ? Boolean(cadPluginReg.has(id)) : false;

  for (const [key, value] of Object.entries(source)) {
    if (key === 'PartOperationRegistry' && value && typeof value === 'object') {
      const reg = value as typeof CadPluginSdk.PartOperationRegistry;
      const wrappedReg: Record<string, unknown> = {
        define: wrapDefinePartOperation(
          reg.define as (...args: unknown[]) => unknown,
          enforcer,
          'PartOperationRegistry.define',
          hasPartOp,
        ),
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
          assertPartOperationOwnership(kind, enforcer, 'PartOperationRegistry.register', hasPartOp);
          const res = reg.register(kind, handler, options);
          if (kind) registeredPartOpOwners.set(kind, enforcer.pluginId);
          return res;
        },
        unregister: (kind: string) => {
          enforcer.assert('brep:write', 'PartOperationRegistry.unregister');
          assertPartOperationOwnership(kind, enforcer, 'PartOperationRegistry.unregister', hasPartOp);
          const removed = reg.unregister(kind);
          if (removed) registeredPartOpOwners.delete(kind);
          return removed;
        },
      };
      for (const extraMethod of collectCallableMethodNames(reg)) {
        if (extraMethod in wrappedReg) continue;
        const fn = (reg as unknown as Record<string, (...args: unknown[]) => unknown>)[extraMethod];
        wrappedReg[extraMethod] = (...args: unknown[]) => {
          enforcer.assert('brep:write', `PartOperationRegistry.${extraMethod}`);
          return fn.apply(reg, args);
        };
      }
      out[key] = Object.freeze(wrappedReg);
      continue;
    }

    if (key === 'CadPluginRegistry' && value && typeof value === 'object') {
      const reg = value as typeof CadPluginSdk.CadPluginRegistry;
      const wrappedReg: Record<string, unknown> = {};
      for (const methodName of collectCallableMethodNames(reg)) {
        if (methodName === 'register') {
          wrappedReg.register = (pluginCandidate: unknown, options?: unknown) => {
            assertCanRegisterCadPlugin(
              pluginCandidate,
              enforcer,
              'CadPluginRegistry.register',
              hasCadPlugin,
              hasPartOp,
            );
            const res = (reg.register as (p: unknown, o?: unknown) => unknown).call(reg, pluginCandidate, options);
            recordCadPluginOwnership(pluginCandidate, enforcer.pluginId);
            return res;
          };
        } else if (methodName === 'unregister') {
          wrappedReg.unregister = (id: string) => {
            enforcer.assert('brep:write', 'CadPluginRegistry.unregister');
            if (id && hasCadPlugin(id)) {
              const owner = registeredCadPluginOwners.get(id);
              if (owner !== enforcer.pluginId) {
                throw new PluginCapabilityDeniedError(
                  enforcer.pluginId,
                  'brep:write',
                  'CadPluginRegistry.unregister',
                  `Cannot unregister plugin "${id}" owned by "${owner ?? 'host'}"`,
                );
              }
            }
            const existing = typeof reg.get === 'function' ? reg.get(id) : undefined;
            const removed = reg.unregister(id);
            if (removed) {
              registeredCadPluginOwners.delete(id);
              if (existing && Array.isArray(existing.operations)) {
                for (const op of existing.operations) {
                  if (op?.kind && registeredPartOpOwners.get(op.kind) === enforcer.pluginId) {
                    registeredPartOpOwners.delete(op.kind);
                  }
                }
              }
            }
            return removed;
          };
        } else {
          const cap: StudioPluginCapability = CAD_PLUGIN_REGISTRY_READ_METHODS.has(methodName)
            ? 'brep:read'
            : 'brep:write';
          const fn = (reg as unknown as Record<string, (...args: unknown[]) => unknown>)[methodName];
          wrappedReg[methodName] = (...args: unknown[]) => {
            enforcer.assert(cap, `CadPluginRegistry.${methodName}`);
            return fn.apply(reg, args);
          };
        }
      }
      out[key] = Object.freeze(wrappedReg);
      continue;
    }

    if (key === 'GlobalKernelOpShadowHarness' && value && typeof value === 'object') {
      const harness = value as Record<string, unknown>;
      const wrappedHarness: Record<string, unknown> = {};
      for (const methodName of collectCallableMethodNames(harness)) {
        const cap: StudioPluginCapability = SHADOW_HARNESS_READ_METHODS.has(methodName)
          ? 'brep:read'
          : 'brep:write';
        const fn = harness[methodName] as (...args: unknown[]) => unknown;
        wrappedHarness[methodName] = (...args: unknown[]) => {
          enforcer.assert(cap, `GlobalKernelOpShadowHarness.${methodName}`);
          return fn.apply(harness, args);
        };
      }
      out[key] = Object.freeze(wrappedHarness);
      continue;
    }

    if (key === 'definePartOperation' && typeof value === 'function') {
      out[key] = wrapDefinePartOperation(
        value as (...args: unknown[]) => unknown,
        enforcer,
        'definePartOperation',
        hasPartOp,
      );
      continue;
    }

    if (key === 'defineCadPlugin' && typeof value === 'function') {
      out[key] = wrapDefineCadPlugin(
        value as (...args: unknown[]) => unknown,
        enforcer,
        hasCadPlugin,
        hasPartOp,
      );
      continue;
    }

    if (key === 'registerPartOperation' && typeof value === 'function') {
      const fn = value as (...args: unknown[]) => unknown;
      out[key] = function gatedRegisterPartOperation(this: unknown, ...args: unknown[]) {
        enforcer.assert('brep:write', `${specifier}:${key}`);
        const opKind = typeof args[0] === 'string' ? args[0] : '';
        assertPartOperationOwnership(opKind, enforcer, `${specifier}:${key}`, hasPartOp);
        const res = fn.apply(this, args);
        if (opKind) registeredPartOpOwners.set(opKind, enforcer.pluginId);
        return res;
      };
      continue;
    }

    if (key === 'unregisterPartOperation' && typeof value === 'function') {
      const fn = value as (...args: unknown[]) => unknown;
      out[key] = function gatedUnregisterPartOperation(this: unknown, ...args: unknown[]) {
        enforcer.assert('brep:write', `${specifier}:${key}`);
        const opKind = typeof args[0] === 'string' ? args[0] : '';
        assertPartOperationOwnership(opKind, enforcer, `${specifier}:${key}`, hasPartOp);
        const removed = fn.apply(this, args);
        if (removed && opKind) registeredPartOpOwners.delete(opKind);
        return removed;
      };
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
    } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const callableMethods = collectCallableMethodNames(value);
      if (callableMethods.length > 0) {
        // Fail-closed: wrap every callable own/prototype method on unknown object exports with `brep:write`.
        const rawObj = value as Record<string, unknown>;
        const wrappedObj: Record<string, unknown> = {};
        for (const methodName of callableMethods) {
          const fn = rawObj[methodName] as (...args: unknown[]) => unknown;
          wrappedObj[methodName] = (...args: unknown[]) => {
            enforcer.assert('brep:write', `${specifier}:${key}.${methodName}`);
            return fn.apply(rawObj, args);
          };
        }
        out[key] = Object.freeze(wrappedObj);
      } else {
        out[key] = value;
      }
    } else {
      out[key] = value;
    }
  }
  return Object.freeze(out);
}

export type CapabilityGatedSdkBridge = Readonly<{
  readonly '@barocss/cad': Readonly<Record<string, unknown>>;
  readonly '@barocss/cad/plugin': Readonly<Record<string, unknown>>;
}>;

export interface CapabilityGatedSdkBridgeHandle {
  readonly pluginId: string;
  readonly slotKey: string;
  readonly enforcer: StudioCapabilityEnforcer;
  readonly bridge: CapabilityGatedSdkBridge;
  readonly installOnGlobal: () => void;
  readonly dispose: () => void;
}

/**
 * Non-enumerable Symbol key installed on `globalThis` exposing ONLY a closed-over one-time
 * token consumer function (never an enumerable bridge table).
 */
export const PLUGIN_BRIDGE_CONSUME_SYMBOL_KEY = 'barocss.cad.plugin.bridge.consume.v1' as const;
export const PLUGIN_BRIDGE_CONSUME_SYMBOL = Symbol.for(PLUGIN_BRIDGE_CONSUME_SYMBOL_KEY);

const oneTimeBridgeTokens = new Map<string, CapabilityGatedSdkBridge>();

function generateOneTimeBridgeToken(): string {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('PLUGIN_BRIDGE_CRYPTO_UNAVAILABLE: crypto.getRandomValues is required for plugin bridge tokens.');
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Consumes a one-time cryptographic plugin bridge token and immediately deletes it from the
 * private registry so no sibling or lower-privilege plugin can enumerate or hijack the bridge.
 */
export function consumeOneTimePluginBridge(token: string): CapabilityGatedSdkBridge {
  if (typeof token !== 'string' || token.length < 32) {
    throw new Error('PLUGIN_BRIDGE_TOKEN_INVALID: Invalid or missing one-time plugin bridge token.');
  }
  const bridge = oneTimeBridgeTokens.get(token);
  if (!bridge) {
    throw new Error('PLUGIN_BRIDGE_TOKEN_EXPIRED: One-time plugin bridge token was already consumed or disposed.');
  }
  oneTimeBridgeTokens.delete(token);
  return bridge;
}

function ensureNonEnumerableBridgeConsumer(): void {
  const g = globalThis as Record<PropertyKey, unknown>;
  if (typeof g[PLUGIN_BRIDGE_CONSUME_SYMBOL] === 'function') return;
  Object.defineProperty(globalThis, PLUGIN_BRIDGE_CONSUME_SYMBOL, {
    value: Object.freeze(consumeOneTimePluginBridge),
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

/**
 * Builds a per-plugin frozen SDK bridge (`@barocss/cad` + `@barocss/cad/plugin`) that enforces
 * declared `brep:read`, `brep:write`, `catalog:read`, and `dfm:evaluate` capabilities on every call.
 * Backed by a cryptographic one-time consume-on-read token stored in a private closure Map.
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
  const slotKey = generateOneTimeBridgeToken();
  const cadSrc = rawModules?.cad ?? (CadSdk as unknown as Readonly<Record<string, unknown>>);
  const pluginSrc = rawModules?.plugin ?? (CadPluginSdk as unknown as Readonly<Record<string, unknown>>);

  const bridge: CapabilityGatedSdkBridge = Object.freeze({
    '@barocss/cad': wrapObjectMembersWithCapabilities(cadSrc, '@barocss/cad', enforcer),
    '@barocss/cad/plugin': wrapObjectMembersWithCapabilities(pluginSrc, '@barocss/cad/plugin', enforcer),
  });

  const installOnGlobal = (): void => {
    ensureNonEnumerableBridgeConsumer();
    oneTimeBridgeTokens.set(slotKey, bridge);
  };

  const dispose = (): void => {
    oneTimeBridgeTokens.delete(slotKey);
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
function resolveAdaptedPluginChannel(
  entry: MarketplaceEntryLike,
  manifestChannel: unknown,
): CadPluginChannel {
  if (entry.trust === 'official') return 'stable';
  // Non-official plugins (community, local-dev, or unspecified trust) may NEVER self-promote
  // to `stable`: cap at `lab` only if explicitly declared `lab`, otherwise default to `experimental`.
  if (manifestChannel === 'lab' || manifestChannel === 'experimental') {
    return manifestChannel;
  }
  return 'experimental';
}

const CHANNEL_STRICTNESS: Readonly<Record<CadPluginChannel, number>> = {
  stable: 0,
  lab: 1,
  experimental: 2,
};

function clampSubEntryChannel(
  rawChannel: unknown,
  maxAllowedChannel: CadPluginChannel,
): CadPluginChannel {
  if (rawChannel !== 'stable' && rawChannel !== 'lab' && rawChannel !== 'experimental') {
    return maxAllowedChannel;
  }
  return CHANNEL_STRICTNESS[rawChannel] >= CHANNEL_STRICTNESS[maxAllowedChannel]
    ? rawChannel
    : maxAllowedChannel;
}

/**
 * Caps the per-entry `channel` across all `CadPluginV3Contributions` slots
 * (`nodes`, `actions`, `views`, `kernelOps`) so non-official V3 plugins cannot declare
 * `channel: 'stable'` on sub-entries to bypass their top-level channel ceiling (`#307`).
 */
export function capContributionChannels(
  contributes: CadPluginV3['contributes'],
  maxAllowedChannel: CadPluginChannel,
): CadPluginV3['contributes'] {
  if (maxAllowedChannel === 'stable') return contributes;

  const clampEntry = <T extends { readonly channel?: CadPluginChannel }>(entry: T): T => {
    if (entry.channel === undefined) return entry;
    const clamped = clampSubEntryChannel(entry.channel, maxAllowedChannel);
    return clamped === entry.channel ? entry : { ...entry, channel: clamped };
  };

  return {
    ...contributes,
    ...(contributes.nodes
      ? {
          nodes: contributes.nodes.map(node => {
            const withChannel = node as FeatureNodeSpec & { readonly channel?: CadPluginChannel };
            if (withChannel.channel === undefined) return node;
            const clamped = clampSubEntryChannel(withChannel.channel, maxAllowedChannel);
            return clamped === withChannel.channel
              ? node
              : ({ ...withChannel, channel: clamped } as FeatureNodeSpec);
          }),
        }
      : {}),
    ...(contributes.actions
      ? { actions: contributes.actions.map(clampEntry) }
      : {}),
    ...(contributes.views
      ? { views: contributes.views.map(clampEntry) }
      : {}),
    ...(contributes.kernelOps
      ? { kernelOps: contributes.kernelOps.map(clampEntry) }
      : {}),
  };
}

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
    if (typeof v3.id === 'string' && v3.id.trim().length > 0 && v3.id !== entry.id) {
      throw new Error(
        `PLUGIN_ID_MISMATCH: Plugin V3 manifest ID "${v3.id}" does not match marketplace entry ID "${entry.id}".`,
      );
    }
    const wrappedNodes: FeatureNodeSpec[] = (v3.contributes.nodes ?? []).map(spec => ({
      ...spec,
      ...(spec.evaluate ? { evaluate: wrapHandler(spec.kind, spec.evaluate) } : {}),
      ...(typeof spec.inverseSolve === 'function'
        ? {
            inverseSolve: (context: Readonly<Record<string, unknown>>) => {
              enforcer.assert(
                'brep:write',
                `node.inverseSolve(${spec.kind})`,
                'Running third-party plugin inverseSolve requires brep:write',
              );
              return spec.inverseSolve!(context);
            },
          }
        : {}),
    }));
    if (requestedKind && !wrappedNodes.some(n => n.kind === requestedKind)) {
      throw new Error(
        `PLUGIN_OPERATION_NOT_DECLARED: Plugin "${entry.id}" does not explicitly declare requested operation "${requestedKind}".`,
      );
    }
    const wrappedActions: SelectionActionSpec[] | undefined = v3.contributes.actions?.map(action => ({
      ...action,
      ...(typeof action.execute === 'function'
        ? {
            execute: (ctx: SelectionActionContext) => {
              enforcer.assert(
                'brep:write',
                `action.execute(${action.id})`,
                'Executing third-party plugin action requires brep:write',
              );
              return action.execute!(ctx);
            },
          }
        : {}),
    }));
    const wrappedKernelOps: KernelOpSpec[] | undefined = v3.contributes.kernelOps?.map(op => ({
      ...op,
      ...(entry.trust !== 'official' ? { corpusCertified: false } : {}),
      execute: (input: unknown) => {
        enforcer.assert(
          'brep:write',
          `kernelOp.execute(${op.id})`,
          'Executing third-party plugin kernelOp requires brep:write',
        );
        return op.execute(input);
      },
    }));
    const resolvedChannel = resolveAdaptedPluginChannel(entry, v3.channel);
    const cappedContributes = capContributionChannels(
      {
        ...v3.contributes,
        nodes: wrappedNodes,
        ...(wrappedActions ? { actions: wrappedActions } : {}),
        ...(wrappedKernelOps ? { kernelOps: wrappedKernelOps } : {}),
      },
      resolvedChannel,
    );
    return defineCadPluginV3({
      ...v3,
      id: entry.id,
      channel: resolvedChannel,
      contributes: cappedContributes,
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

  if (requestedKind && !nodes.some(n => n.kind === requestedKind)) {
    throw new Error(
      `PLUGIN_OPERATION_NOT_DECLARED: Plugin "${entry.id}" does not explicitly declare requested operation "${requestedKind}".`,
    );
  }

  const rawManifestChannel =
    descriptor && typeof descriptor === 'object'
      ? ((descriptor as { channel?: unknown; manifest?: { channel?: unknown } }).channel ??
        (descriptor as { manifest?: { channel?: unknown } }).manifest?.channel)
      : undefined;

  return defineCadPluginV3({
    apiVersion: PLUGIN_SPI_V3_VERSION,
    id: entry.id,
    name: entry.name,
    version: entry.version,
    channel: resolveAdaptedPluginChannel(entry, rawManifestChannel),
    description: entry.description,
    author: entry.author,
    contributes: { nodes },
  });
}
