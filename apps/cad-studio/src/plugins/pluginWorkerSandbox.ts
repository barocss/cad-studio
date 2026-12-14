/**
 * Dedicated Web Worker Realm Isolation & Capability Bridge for Studio Plugins (`barocss/cad-studio#200`).
 *
 * Security boundary:
 * - Untrusted remote ESM plugins MUST NOT execute via `import(blobUrl)` in the main Studio window realm.
 * - Instead, remote plugins run inside a dedicated Web Worker (no `window`, no `document`, no
 *   `localStorage`, no access to main-thread `StudioDoc` state) hardened BEFORE module evaluation
 *   with non-configurable capability-denying traps on `fetch`, `XMLHttpRequest`, `WebSocket`,
 *   `EventSource`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel`, `Worker`, `SharedWorker`.
 * - Static regex scanning is strictly heuristic lint — never a trust boundary.
 */

export const STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION = 1 as const;

export const STUDIO_PLUGIN_STATIC_SCAN_MODE = 'heuristic-lint' as const;

export const STUDIO_PLUGIN_STATIC_SCAN_DISCLAIMER =
  'Static source checks are heuristic lint warnings only (NOT a security guarantee). Actual isolation is enforced by mandatory SHA-384 SRI and a dedicated isolated Web Worker realm.';

export const SHADOWED_WORKER_GLOBALS: readonly string[] = Object.freeze([
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'importScripts',
  'indexedDB',
  'caches',
  'localStorage',
  'sessionStorage',
  'window',
  'document',
  'BroadcastChannel',
  'Worker',
  'SharedWorker',
  'StorageManager',
  'LockManager',
  'FileSystemHandle',
  'FileSystemDirectoryHandle',
  'FileSystemFileHandle',
  'FileSystemWritableFileStream',
  'FileSystemSyncAccessHandle',
  'WebTransport',
  'RTCPeerConnection',
]);

export const BLOCKED_WORKER_NAVIGATOR_APIS: readonly string[] = Object.freeze([
  'storage',
  'locks',
  'serviceWorker',
  'usb',
  'serial',
  'hid',
  'bluetooth',
  'gpu',
  'credentials',
  'clipboard',
  'mediaDevices',
]);

export const BLOCKED_WORKER_MESSAGING_GLOBALS: readonly string[] = Object.freeze([
  'postMessage',
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'onmessage',
  'onmessageerror',
]);

const SRI_SHA384_RE = /^sha384-[A-Za-z0-9+/]{64}$/;
const HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export interface PluginWorkerCapabilitySummary {
  readonly pluginId: string;
  readonly grantedPermissions: readonly string[];
  readonly allowedFetchOrigins: readonly string[];
}

export interface PluginWorkerBootstrapOptions {
  readonly pluginId: string;
  readonly permissions: readonly string[];
  readonly allowedFetchOrigins?: readonly string[];
  /** Optional serializable parameter defaults or metadata exposed to the isolated realm. */
  readonly metadata?: Readonly<Record<string, unknown>>;
  /** Unpredictable per-worker session token authenticating host <-> bootstrap RPC frames (#297). */
  readonly sessionToken?: string;
}

function generateCryptoToken(prefix: string): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return `${prefix}_${c.randomUUID()}`;
  }
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i]!.toString(16).padStart(2, '0');
    }
    return `${prefix}_${hex}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export interface PluginWorkerInitOutcome {
  readonly ok: boolean;
  readonly pluginId: string;
  readonly isolation: 'dedicated-worker' | 'isolated-realm';
  readonly operationKinds: readonly string[];
  readonly mcpToolNames: readonly string[];
  readonly error?: string;
}

export interface IsolatedPluginWorkerHandle {
  readonly pluginId: string;
  readonly isolation: 'dedicated-worker' | 'isolated-realm';
  readonly operationKinds: readonly string[];
  readonly allowedFetchOrigins: readonly string[];
  readonly terminate: () => void;
  readonly invokeOperation: (
    operationKind: string,
    params: Readonly<Record<string, unknown>>,
    timeoutMs?: number,
  ) => Promise<{ readonly ok: boolean; readonly payload?: unknown; readonly error?: string }>;
}

const WORKER_SAFE_PLUGIN_DECLARATIVE_SYMBOLS: ReadonlySet<string> = new Set([
  'defineCadPlugin',
  'defineCadPluginV3',
  'definePartOperation',
  'PLUGIN_SPI_VERSION',
  'PLUGIN_SPI_V3_VERSION',
]);

/**
 * Rewrites pure declarative `@barocss/cad/plugin` bare imports onto the Worker-local frozen
 * declarative shim (`__barocssWorkerPluginSdk`) so browser Blob Workers never hit unresolved
 * bare specifiers. Fails closed with a structured error if a Worker plugin attempts to bare-import
 * `@barocss/cad` or unsupported host runtime symbols.
 */
export function rewriteBareSdkImportsForWorker(sourceText: string, pluginId: string): string {
  let rewritten = sourceText;

  // Reject any bare import from `@barocss/cad` (kernel B-Rep runtime is not exposed directly inside Blob Workers)
  if (/import\s+(?:[^'"]+)\s+from\s*["']@barocss\/cad["']/.test(rewritten)) {
    throw new Error(
      `PLUGIN_WORKER_UNSUPPORTED_BARE_IMPORT: Plugin "${pluginId}" imports "@barocss/cad" directly, which is not supported inside isolated Blob Web Workers.`,
    );
  }

  // Reject namespace imports from `@barocss/cad/plugin`
  if (/import\s*\*\s*as\s+[A-Za-z_$][\w$]*\s+from\s*["']@barocss\/cad\/plugin["']/.test(rewritten)) {
    throw new Error(
      `PLUGIN_WORKER_UNSUPPORTED_BARE_IMPORT: Plugin "${pluginId}" uses a namespace import from "@barocss/cad/plugin", which is not supported inside isolated Blob Web Workers.`,
    );
  }

  rewritten = rewritten.replace(
    /import\s*\{([^}]+)\}\s*from\s*["']@barocss\/cad\/plugin["']\s*;?/g,
    (_m, bindings: string) => {
      const specs = bindings
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      for (const spec of specs) {
        const importedName = spec.split(/\s+as\s+/)[0]?.trim() ?? '';
        if (!WORKER_SAFE_PLUGIN_DECLARATIVE_SYMBOLS.has(importedName)) {
          throw new Error(
            `PLUGIN_WORKER_UNSUPPORTED_BARE_IMPORT: Plugin "${pluginId}" imports unsupported symbol "${importedName}" from "@barocss/cad/plugin" inside isolated Blob Web Worker.`,
          );
        }
      }
      const mapped = bindings.replace(/\bas\b/g, ':');
      return `const {${mapped}} = globalThis.__barocssWorkerPluginSdk;`;
    },
  );

  return rewritten;
}

/** Validates a strict `sha384-<64-base64-chars>` SRI digest. */
export function isValidSha384Sri(value: string | undefined | null): value is string {
  return typeof value === 'string' && SRI_SHA384_RE.test(value.trim());
}

/** Extracts normalized exact public HTTPS origins from `catalog:fetch:*` permissions. */
export function extractStudioAllowedFetchOrigins(permissions: readonly string[]): readonly string[] {
  const origins = new Set<string>();
  for (const perm of permissions) {
    if (!perm.startsWith('catalog:fetch:')) continue;
    const rawTarget = perm.slice('catalog:fetch:'.length).trim();
    if (!rawTarget || rawTarget.includes('*')) continue;
    let parsed: URL;
    try {
      parsed = new URL(rawTarget.startsWith('https://') ? rawTarget : `https://${rawTarget}`);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'https:') continue;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost') ||
      IPV4_RE.test(host) ||
      host.includes(':') ||
      !HOSTNAME_RE.test(host)
    ) {
      continue;
    }
    origins.add(parsed.origin.toLowerCase());
  }
  return Object.freeze(Array.from(origins).sort());
}

/**
 * Generates the self-contained realm-hardening prelude executed inside the dedicated Web Worker
 * BEFORE any untrusted plugin code is evaluated.
 *
 * Defends against regex-evading payloads (`globalThis['local'+'Storage']`, `g['fe'+'tch']`,
 * `[].constructor.constructor(...)`, `XMLHttpRequest`, `WebSocket`, `indexedDB`, `importScripts`)
 * by defining non-configurable, non-writable capability-denying traps on `globalThis`.
 */
export function createStudioWorkerHardeningPrelude(options: PluginWorkerBootstrapOptions): string {
  const allowedOrigins = Array.from(
    new Set(
      (options.allowedFetchOrigins ?? extractStudioAllowedFetchOrigins(options.permissions)).map((o) =>
        o.toLowerCase(),
      ),
    ),
  );
  const blockedGlobals = SHADOWED_WORKER_GLOBALS.filter((name) => name !== 'fetch');

  return `(() => {
  const __pluginId = ${JSON.stringify(options.pluginId)};
  const __allowedOrigins = new Set(${JSON.stringify(allowedOrigins)});
  const __origFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;

  const __deny = (cap, detail) => {
    const err = new Error(\`[PLUGIN_CAPABILITY_DENIED] Plugin "\${__pluginId}" blocked from "\${cap}": \${detail}\`);
    err.code = 'PLUGIN_CAPABILITY_DENIED';
    throw err;
  };

  const __lock = (name, getter) => {
    try {
      Object.defineProperty(globalThis, name, {
        configurable: false,
        enumerable: false,
        get: getter,
        set() {
          __deny(name, 'cannot overwrite sandboxed host global');
        },
      });
    } catch {
      try {
        globalThis[name] = undefined;
      } catch {
        // ignore non-configurable host property
      }
    }
  };

  const __gatedFetch = function barocssStudioWorkerFetch(input, init) {
    if (__allowedOrigins.size === 0 || !__origFetch) {
      __deny('fetch', 'network access is disabled unless exact catalog:fetch:https://<domain> is declared');
    }
    const rawUrl = typeof input === 'string'
      ? input
      : (input && typeof input === 'object' && 'url' in input ? String(input.url) : String(input));
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      __deny('fetch', \`invalid URL "\${rawUrl}"\`);
    }
    if (parsed.protocol !== 'https:' || !__allowedOrigins.has(parsed.origin.toLowerCase())) {
      __deny('fetch', \`origin "\${parsed.origin}" is not declared in catalog:fetch:* permissions\`);
    }
    return __origFetch(rawUrl, { ...(init || {}), redirect: 'error', credentials: 'omit' });
  };
  Object.freeze(__gatedFetch);
  __lock('fetch', () => __gatedFetch);

  const __blockedNames = ${JSON.stringify(blockedGlobals)};
  for (const __name of __blockedNames) {
    __lock(__name, () => {
      __deny(__name, 'host/network/storage global is blocked inside isolated plugin Worker');
    });
  }

  if (typeof globalThis.navigator === 'object' && globalThis.navigator !== null) {
    const __navTargets = [];
    let __cursor = globalThis.navigator;
    while (__cursor && __cursor !== Object.prototype) {
      __navTargets.push(__cursor);
      __cursor = Object.getPrototypeOf(__cursor);
    }
    const __blockedSendBeacon = function barocssBlockedSendBeacon() {
      __deny('navigator.sendBeacon', 'network beacon exfiltration is blocked inside isolated plugin Worker');
    };
    Object.freeze(__blockedSendBeacon);
    for (const __target of __navTargets) {
      try {
        Object.defineProperty(__target, 'sendBeacon', {
          configurable: false,
          enumerable: false,
          get: () => __blockedSendBeacon,
          set() {
            __deny('navigator.sendBeacon', 'cannot overwrite sandboxed navigator.sendBeacon');
          },
        });
      } catch {
        // ignore non-configurable host navigator property
      }
    }

    const __blockedNavApis = ${JSON.stringify(BLOCKED_WORKER_NAVIGATOR_APIS)};
    for (const __navProp of __blockedNavApis) {
      for (const __target of __navTargets) {
        try {
          Object.defineProperty(__target, __navProp, {
            configurable: false,
            enumerable: false,
            get() {
              __deny(\`navigator.\${__navProp}\`, 'storage/locks/device Web API is blocked inside isolated plugin Worker');
            },
            set() {
              __deny(\`navigator.\${__navProp}\`, \`cannot overwrite sandboxed navigator.\${__navProp}\`);
            },
          });
        } catch {
          // ignore non-configurable host navigator property
        }
      }
    }
  }
})();`;
}

/**
 * Generates the dedicated module Web Worker bootstrap script wrapping an untrusted plugin ESM source.
 * Captures `postMessage` / `addEventListener` BEFORE locking down `globalThis`, then locks all
 * global messaging hooks (`postMessage`, `addEventListener`, `removeEventListener`, `dispatchEvent`,
 * `onmessage`, `onmessageerror`) and evaluates the plugin inside a Blob module strictly inside the
 * Worker realm (never the main window).
 */
export function buildPluginWorkerBootstrapScript(
  rewrittenPluginSource: string,
  options: PluginWorkerBootstrapOptions,
): string {
  const safePluginSource = rewriteBareSdkImportsForWorker(rewrittenPluginSource, options.pluginId);
  const hardening = createStudioWorkerHardeningPrelude(options);
  const grantedPermissions = Array.from(new Set(options.permissions));
  const sessionToken = options.sessionToken ?? '';

  return `
const __post = globalThis.postMessage.bind(globalThis);
const __listen = globalThis.addEventListener.bind(globalThis);
const __URL = globalThis.URL;
const __Blob = globalThis.Blob;
const __granted = new Set(${JSON.stringify(grantedPermissions)});
const __pluginId = ${JSON.stringify(options.pluginId)};
const __sessionToken = ${JSON.stringify(sessionToken)};
const __pluginSource = ${JSON.stringify(safePluginSource)};

Object.defineProperty(globalThis, '__barocssWorkerPluginSdk', {
  configurable: false,
  enumerable: false,
  writable: false,
  value: Object.freeze({
    PLUGIN_SPI_VERSION: 2,
    PLUGIN_SPI_V3_VERSION: 3,
    definePartOperation: (spec) => Object.freeze({ ...spec }),
    defineCadPlugin: (spec) => Object.freeze({ ...spec, operations: Object.freeze([...(spec?.operations ?? [])]) }),
    defineCadPluginV3: (spec) => Object.freeze({ ...spec }),
  }),
});

${hardening}

(() => {
  const __denyRpc = (prop, detail) => {
    const err = new Error(\`[PLUGIN_CAPABILITY_DENIED] Plugin "\${__pluginId}" blocked from "\${prop}": \${detail}\`);
    err.code = 'PLUGIN_CAPABILITY_DENIED';
    throw err;
  };
  const __blockedRpcGlobals = ${JSON.stringify(BLOCKED_WORKER_MESSAGING_GLOBALS)};
  const __rpcTargets = [];
  let __proto = globalThis;
  while (__proto && __proto !== Object.prototype) {
    __rpcTargets.push(__proto);
    __proto = Object.getPrototypeOf(__proto);
  }
  for (const __prop of __blockedRpcGlobals) {
    const __blockedFn = function barocssBlockedWorkerMessaging() {
      __denyRpc(__prop, 'direct host Worker RPC channel access is blocked inside isolated plugin Worker');
    };
    Object.freeze(__blockedFn);
    for (const __target of __rpcTargets) {
      try {
        Object.defineProperty(__target, __prop, {
          configurable: false,
          enumerable: false,
          get() {
            if (__prop === 'onmessage' || __prop === 'onmessageerror') {
              __denyRpc(__prop, 'direct host Worker RPC channel access is blocked inside isolated plugin Worker');
            }
            return __blockedFn;
          },
          set() {
            __denyRpc(__prop, \`cannot overwrite sandboxed Worker RPC global "\${__prop}"\`);
          },
        });
      } catch {
        // ignore non-configurable host global/prototype property
      }
    }
  }
})();

let __loadedPlugin = null;
let __loadedExports = null;

async function __boot() {
  const blob = new __Blob([__pluginSource], { type: 'text/javascript' });
  const url = __URL.createObjectURL(blob);
  try {
    __loadedExports = await import(url);
    __loadedPlugin = __loadedExports.default ?? __loadedExports.plugin ?? null;
  } finally {
    __URL.revokeObjectURL(url);
  }
  const ops = Array.isArray(__loadedPlugin?.operations) ? __loadedPlugin.operations : [];
  const opKinds = ops.map((o) => String(o.kind));
  const mcpToolNames = typeof __loadedPlugin?.toMcpToolSchemas === 'function'
    ? __loadedPlugin.toMcpToolSchemas().map((s) => String(s.name))
    : ops.filter((o) => o.mcp?.toolName).map((o) => String(o.mcp.toolName));
  __post({
    protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
    sessionToken: __sessionToken,
    type: 'ready',
    ok: true,
    pluginId: __pluginId,
    operationKinds: opKinds,
    mcpToolNames,
  });
}

__listen('message', async (event) => {
  const msg = event?.data;
  if (!msg || typeof msg !== 'object' || msg.protocolVersion !== ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION}) return;
  if (__sessionToken && msg.sessionToken !== __sessionToken) return;
  if (msg.type === 'dispose') {
    __loadedPlugin = null;
    __loadedExports = null;
    __post({ protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION}, sessionToken: __sessionToken, requestId: msg.requestId, type: 'disposed', ok: true });
    return;
  }
  if (msg.type === 'invoke-operation') {
    try {
      if (!__granted.has('brep:write')) {
        throw new Error(\`PLUGIN_CAPABILITY_DENIED: Plugin "\${__pluginId}" lacks required permission "brep:write" to execute B-Rep operations\`);
      }
      const ops = Array.isArray(__loadedPlugin?.operations) ? __loadedPlugin.operations : [];
      const op =
        typeof msg.operationKind === 'string' && msg.operationKind.length > 0
          ? ops.find((o) => o.kind === msg.operationKind)
          : undefined;
      if (!op || typeof op.handler !== 'function') {
        throw new Error(\`Operation "\${String(msg.operationKind)}" not found in isolated plugin\`);
      }
      const ctx = {
        dim: (raw, _field, positive) => {
          const n = Number(raw);
          if (!Number.isFinite(n) || (positive && n <= 0)) throw new Error(\`Invalid dimension: \${String(raw)}\`);
          return n;
        },
        number: (raw) => Number(raw),
        boolean: (raw) => Boolean(raw),
        string: (raw) => String(raw ?? ''),
      };
      const featurePayload = { id: 'worker_plugin_feature', kind: op.kind, ...(msg.params || {}) };
      const thunk = op.handler(featurePayload, ctx);
      const out = typeof thunk === 'function' ? await thunk() : await thunk;
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: true,
        payload: out,
      });
    } catch (err) {
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  if (msg.type === 'invoke-catalog') {
    try {
      if (!__granted.has('catalog:read')) {
        throw new Error(\`PLUGIN_CAPABILITY_DENIED: Plugin "\${__pluginId}" lacks required permission "catalog:read" to inspect catalogs\`);
      }
      const catalogs = Array.isArray(__loadedPlugin?.profileCatalogs) ? __loadedPlugin.profileCatalogs : [];
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: true,
        payload: catalogs.map((c) => ({ id: c.id, name: c.name })),
      });
    } catch (err) {
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  if (msg.type === 'invoke-dfm') {
    try {
      if (!__granted.has('dfm:evaluate')) {
        throw new Error(\`PLUGIN_CAPABILITY_DENIED: Plugin "\${__pluginId}" lacks required permission "dfm:evaluate" to run DFM rule packs\`);
      }
      const packs = Array.isArray(__loadedPlugin?.dfmRulePacks) ? __loadedPlugin.dfmRulePacks : [];
      const pack = packs[0];
      if (!pack || typeof pack.evaluate !== 'function') {
        throw new Error('No DFM rule pack exported by isolated plugin');
      }
      const findings = await pack.evaluate(msg.params || {});
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: true,
        payload: findings,
      });
    } catch (err) {
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
});

__boot().catch((err) => {
  __post({
    protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
    sessionToken: __sessionToken,
    type: 'ready',
    ok: false,
    pluginId: __pluginId,
    operationKinds: [],
    mcpToolNames: [],
    error: err instanceof Error ? err.message : String(err),
  });
});
`;
}

/**
 * Spawns a dedicated isolated Web Worker for a verified plugin bundle when `Worker` is available
 * in the browser host. Guarantees zero main-window realm execution and cleans up Blob URLs.
 */
export async function spawnDedicatedPluginWorker(
  rewrittenPluginSource: string,
  options: PluginWorkerBootstrapOptions,
  timeoutMs = 5_000,
): Promise<{ readonly handle: IsolatedPluginWorkerHandle; readonly init: PluginWorkerInitOutcome }> {
  if (typeof globalThis.Worker !== 'function' || typeof globalThis.Blob !== 'function' || typeof globalThis.URL?.createObjectURL !== 'function') {
    throw new Error('Dedicated Web Worker API is unavailable in this environment');
  }
  const allowedFetchOrigins = options.allowedFetchOrigins ?? extractStudioAllowedFetchOrigins(options.permissions);
  const sessionToken = options.sessionToken ?? generateCryptoToken('sess');
  const workerSource = buildPluginWorkerBootstrapScript(rewrittenPluginSource, {
    ...options,
    allowedFetchOrigins,
    sessionToken,
  });
  const workerBlob = new globalThis.Blob([workerSource], { type: 'text/javascript' });
  const workerUrl = globalThis.URL.createObjectURL(workerBlob);
  const worker = new globalThis.Worker(workerUrl, {
    type: 'module',
    name: `barocss-plugin-${options.pluginId}`,
  });

  let seq = 0;
  let readySettled = false;
  const pending = new Map<
    string,
    {
      readonly resolve: (v: { readonly ok: boolean; readonly payload?: unknown; readonly error?: string }) => void;
      readonly timer: ReturnType<typeof setTimeout>;
    }
  >();

  const init = await new Promise<PluginWorkerInitOutcome>((resolveInit) => {
    const timer = setTimeout(() => {
      if (readySettled) return;
      readySettled = true;
      worker.terminate();
      globalThis.URL.revokeObjectURL(workerUrl);
      resolveInit({
        ok: false,
        pluginId: options.pluginId,
        isolation: 'dedicated-worker',
        operationKinds: [],
        mcpToolNames: [],
        error: `Isolated plugin Worker timed out after ${timeoutMs} ms during boot`,
      });
    }, timeoutMs);

    const onMessage = (event: MessageEvent): void => {
      const msg = event.data as Record<string, unknown> | null;
      if (
        !msg ||
        msg.protocolVersion !== STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION ||
        msg.sessionToken !== sessionToken
      ) {
        return;
      }
      if (msg.type === 'ready') {
        if (readySettled) return;
        readySettled = true;
        clearTimeout(timer);
        globalThis.URL.revokeObjectURL(workerUrl);
        resolveInit({
          ok: Boolean(msg.ok),
          pluginId: options.pluginId,
          isolation: 'dedicated-worker',
          operationKinds: Array.isArray(msg.operationKinds) ? (msg.operationKinds as string[]) : [],
          mcpToolNames: Array.isArray(msg.mcpToolNames) ? (msg.mcpToolNames as string[]) : [],
          ...(typeof msg.error === 'string' ? { error: msg.error } : {}),
        });
        return;
      }
      if (msg.type === 'operation-result' && typeof msg.requestId === 'string') {
        const entry = pending.get(msg.requestId);
        if (entry) {
          clearTimeout(entry.timer);
          pending.delete(msg.requestId);
          entry.resolve({
            ok: Boolean(msg.ok),
            payload: msg.payload,
            ...(typeof msg.error === 'string' ? { error: msg.error } : {}),
          });
        }
      }
    };

    const onError = (event: ErrorEvent): void => {
      if (readySettled) return;
      readySettled = true;
      clearTimeout(timer);
      worker.terminate();
      globalThis.URL.revokeObjectURL(workerUrl);
      resolveInit({
        ok: false,
        pluginId: options.pluginId,
        isolation: 'dedicated-worker',
        operationKinds: [],
        mcpToolNames: [],
        error: event.message || 'Isolated plugin Worker crashed during execution',
      });
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
  });

  if (!init.ok) {
    worker.terminate();
    throw new Error(init.error || `Isolated plugin Worker failed to boot for "${options.pluginId}"`);
  }

  const terminate = (): void => {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.resolve({ ok: false, error: 'Plugin Worker terminated' });
      pending.delete(id);
    }
    worker.terminate();
  };

  const invokeOperation = (
    operationKind: string,
    params: Readonly<Record<string, unknown>>,
    callTimeoutMs = 5_000,
  ): Promise<{ readonly ok: boolean; readonly payload?: unknown; readonly error?: string }> =>
    new Promise((resolveCall) => {
      const requestId = generateCryptoToken(`req_${++seq}`);
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolveCall({ ok: false, error: `Plugin operation "${operationKind}" timed out after ${callTimeoutMs} ms` });
      }, callTimeoutMs);
      pending.set(requestId, { resolve: resolveCall, timer });
      worker.postMessage({
        protocolVersion: STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION,
        sessionToken,
        requestId,
        type: 'invoke-operation',
        operationKind,
        params,
      });
    });

  return {
    handle: Object.freeze({
      pluginId: options.pluginId,
      isolation: 'dedicated-worker',
      operationKinds: Object.freeze([...init.operationKinds]),
      allowedFetchOrigins,
      terminate,
      invokeOperation,
    }),
    init,
  };
}
