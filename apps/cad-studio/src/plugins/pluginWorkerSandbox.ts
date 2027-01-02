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

export const UNIFIED_COMMAND_SCHEMA_VERSION = 1 as const;

export const DEFAULT_PLUGIN_WORKER_TIMEOUT_MS = 5_000;
const MIN_PLUGIN_WORKER_TIMEOUT_MS = 1;
const MAX_PLUGIN_WORKER_TIMEOUT_MS = 60_000;

export const DEFAULT_PLUGIN_WORKER_MEMORY_CAP_BYTES = 64 * 1024 * 1024; // 64 MiB
const MIN_PLUGIN_WORKER_MEMORY_CAP_BYTES = 256;
const MAX_PLUGIN_WORKER_MEMORY_CAP_BYTES = 512 * 1024 * 1024; // 512 MiB

const MAX_UNIFIED_COMMAND_DEPTH = 16;
const MAX_DECLARATIVE_UI_CONTROLS = 128;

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
const UNIFIED_COMMAND_ID_RE = /^[a-z0-9][a-z0-9._:/-]{0,127}$/i;
const UI_IDENTIFIER_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const PROTOTYPE_POLLUTION_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export type PluginCommandSource = 'cli' | 'mcp' | 'plugin';

export type PluginExecutionErrorKind = 'invalid-input' | 'crash';

export interface PluginWorkerBudget {
  readonly timeoutMs?: number;
  readonly memoryCapBytes?: number;
  readonly maxPayloadBytes?: number;
}

export interface NormalizedPluginWorkerBudget {
  readonly timeoutMs: number;
  readonly memoryCapBytes: number;
  readonly maxPayloadBytes: number;
}

export interface UnifiedPluginCommandEnvelope {
  readonly command: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly schemaVersion: typeof UNIFIED_COMMAND_SCHEMA_VERSION;
  readonly source?: PluginCommandSource;
}

export type UnifiedPluginCommandValidationResult =
  | {
      readonly ok: true;
      readonly envelope: UnifiedPluginCommandEnvelope;
      readonly byteLength: number;
    }
  | {
      readonly ok: false;
      readonly kind: 'invalid-input';
      readonly code: 'PLUGIN_INVALID_COMMAND';
      readonly reason: string;
      readonly issues: readonly string[];
      readonly shouldOpenCrashDialog: false;
    };

export type DeclarativeUiControlKind =
  | 'input'
  | 'number'
  | 'toggle'
  | 'select'
  | 'slider'
  | 'action'
  | 'readout';

const ALLOWED_DECLARATIVE_UI_CONTROL_KINDS: readonly DeclarativeUiControlKind[] = Object.freeze([
  'input',
  'number',
  'toggle',
  'select',
  'slider',
  'action',
  'readout',
]);

const FORBIDDEN_PLUGIN_UI_HOOK_KEYS: readonly string[] = Object.freeze([
  'onFrame',
  'onRender',
  'onTick',
  'onAnimationFrame',
  'onUpdate',
  'onViewportFrame',
  'onBeforeRender',
  'onAfterRender',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'setInterval',
  'setTimeout',
  'frameHook',
  'perFrameHook',
  'renderHook',
  'tickHook',
  'render',
  'tick',
  'html',
  'innerHTML',
  'outerHTML',
  'dangerouslySetInnerHTML',
  'script',
  'srcdoc',
  'javascript',
  'callback',
  'handler',
]);

const FORBIDDEN_UI_HOOK_KEYS_LOWER: ReadonlySet<string> = new Set(
  FORBIDDEN_PLUGIN_UI_HOOK_KEYS.map((k) => k.toLowerCase()),
);

const ALLOWED_UI_CONTROL_KINDS_SET: ReadonlySet<string> = new Set(ALLOWED_DECLARATIVE_UI_CONTROL_KINDS);
const ALLOWED_UI_SLOTS_SET: ReadonlySet<string> = new Set(['right-drawer', 'bottom-panel', 'modal', 'inspector']);
const ALLOWED_COMMAND_SOURCES_SET: ReadonlySet<string> = new Set(['cli', 'mcp', 'plugin']);

const FORBIDDEN_HTML_OR_SCRIPT_PATTERNS: readonly { readonly label: string; readonly re: RegExp; readonly isFrameHook?: boolean }[] = Object.freeze([
  Object.freeze({ label: 'requestAnimationFrame() per-frame loop', re: /\brequestAnimationFrame\s*\(/i, isFrameHook: true }),
  Object.freeze({ label: 'raw <script> payload', re: /<\s*script\b/i }),
  Object.freeze({ label: 'raw <iframe> payload', re: /<\s*iframe\b/i }),
  Object.freeze({ label: 'raw <svg> payload', re: /<\s*svg\b/i }),
  Object.freeze({ label: 'inline HTML event handler', re: /<\s*[a-z][^>]*\bon[a-z]+\s*=/i }),
  Object.freeze({ label: 'javascript: URI payload', re: /\bjavascript\s*:/i }),
  Object.freeze({ label: 'data:text/html payload', re: /\bdata\s*:\s*text\/html/i }),
]);

export interface DeclarativePluginUiControl {
  readonly id: string;
  readonly kind: DeclarativeUiControlKind;
  readonly label: string;
  readonly paramKey?: string;
  readonly command?: string;
  readonly args?: Readonly<Record<string, unknown>>;
  readonly options?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly defaultValue?: string | number | boolean;
  readonly readoutValue?: string | number;
  readonly description?: string;
}

export interface DeclarativePluginUiSchema {
  readonly schemaVersion: typeof UNIFIED_COMMAND_SCHEMA_VERSION;
  readonly panelId: string;
  readonly title: string;
  readonly slot?: 'right-drawer' | 'bottom-panel' | 'modal' | 'inspector';
  readonly controls: readonly DeclarativePluginUiControl[];
}

export type PluginUiSchemaValidationResult =
  | { readonly ok: true; readonly schema: DeclarativePluginUiSchema }
  | {
      readonly ok: false;
      readonly kind: 'invalid-input';
      readonly code: 'PLUGIN_INVALID_UI_SCHEMA' | 'PLUGIN_PER_FRAME_HOOK_FORBIDDEN';
      readonly reason: string;
      readonly issues: readonly string[];
      readonly shouldOpenCrashDialog: false;
    };

export class PluginInvalidInputError extends Error {
  readonly kind = 'invalid-input' as const;
  readonly code: string;
  readonly shouldOpenCrashDialog = false as const;
  readonly issues: readonly string[];
  readonly fieldErrors?: Readonly<Record<string, string>>;

  constructor(
    code: string,
    message: string,
    options?: {
      readonly issues?: readonly string[];
      readonly fieldErrors?: Readonly<Record<string, string>>;
    },
  ) {
    const formatted = message.startsWith(`${code}:`) ? message : `${code}: ${message}`;
    super(formatted);
    this.name = 'PluginInvalidInputError';
    this.code = code;
    this.issues = Object.freeze([...(options?.issues ?? [])]);
    this.fieldErrors = options?.fieldErrors ? Object.freeze({ ...options.fieldErrors }) : undefined;
  }
}

export class PluginCrashError extends Error {
  readonly kind = 'crash' as const;
  readonly code: string;
  readonly shouldOpenCrashDialog = true as const;
  readonly timedOut: boolean;
  readonly memoryExceeded: boolean;

  constructor(
    code: string,
    message: string,
    options?: {
      readonly timedOut?: boolean;
      readonly memoryExceeded?: boolean;
    },
  ) {
    const formatted = message.startsWith(`${code}:`) ? message : `${code}: ${message}`;
    super(formatted);
    this.name = 'PluginCrashError';
    this.code = code;
    this.timedOut = options?.timedOut === true;
    this.memoryExceeded = options?.memoryExceeded === true;
  }
}

export interface PluginExecutionFailure {
  readonly ok: false;
  readonly kind: PluginExecutionErrorKind;
  readonly code: string;
  readonly message: string;
  readonly shouldOpenCrashDialog: boolean;
  readonly issues?: readonly string[];
  readonly fieldErrors?: Readonly<Record<string, string>>;
  readonly timedOut?: boolean;
  readonly memoryExceeded?: boolean;
}

export type PluginExecutionOutcome<T = unknown> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly command: string;
      readonly schemaVersion: typeof UNIFIED_COMMAND_SCHEMA_VERSION;
      readonly isolation: 'dedicated-worker' | 'isolated-fallback';
      readonly elapsedMs: number;
      readonly estimatedMemoryBytes: number;
    }
  | PluginExecutionFailure;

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
  /** Execution time & memory caps enforced by the isolated Worker boundary (#2384). */
  readonly budget?: PluginWorkerBudget;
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

export interface IsolatedPluginWorkerCallResult {
  readonly ok: boolean;
  readonly payload?: unknown;
  readonly error?: string;
  readonly errorKind?: PluginExecutionErrorKind;
  readonly errorCode?: string;
  readonly timedOut?: boolean;
  readonly memoryExceeded?: boolean;
  readonly estimatedMemoryBytes?: number;
}

export interface IsolatedPluginWorkerHandle {
  readonly pluginId: string;
  readonly isolation: 'dedicated-worker' | 'isolated-realm';
  readonly operationKinds: readonly string[];
  readonly allowedFetchOrigins: readonly string[];
  readonly budget?: NormalizedPluginWorkerBudget;
  readonly isTerminated?: () => boolean;
  readonly terminate: () => void;
  readonly invokeOperation: (
    operationKind: string,
    params: Readonly<Record<string, unknown>>,
    timeoutMs?: number,
  ) => Promise<IsolatedPluginWorkerCallResult>;
  readonly invokeCommand?: (
    envelope: UnifiedPluginCommandEnvelope,
    budget?: PluginWorkerBudget,
  ) => Promise<IsolatedPluginWorkerCallResult>;
}

const INVALID_INPUT_CODE_PREFIXES: readonly string[] = Object.freeze([
  'PLUGIN_INVALID_PARAMS',
  'PLUGIN_INVALID_INPUT',
  'PLUGIN_INVALID_COMMAND',
  'PLUGIN_INVALID_UI_SCHEMA',
  'PLUGIN_INVALID_BUDGET',
  'PLUGIN_PER_FRAME_HOOK_FORBIDDEN',
  'PLUGIN_VALIDATION_REFUSED',
  'PLUGIN_NO_DECLARED_OPERATION',
]);

const CRASH_CODE_PREFIXES: readonly string[] = Object.freeze([
  'PLUGIN_WORKER_TIMEOUT',
  'PLUGIN_MEMORY_BUDGET_EXCEEDED',
  'PLUGIN_WORKER_CRASH',
  'PLUGIN_WORKER_TERMINATED',
  'PLUGIN_WORKER_UNAVAILABLE',
  'PLUGIN_CAPABILITY_DENIED',
  'PLUGIN_STEP_TOO_LARGE',
  'PLUGIN_STEP_INVALID',
  'PLUGIN_STEP_PARSE_FAILED',
  'PLUGIN_BREP_INVALID',
  'PLUGIN_RUNTIME_EXCEPTION',
]);

function extractLeadingErrorCode(message: string): string | null {
  const m = message.match(/^\s*\[?([A-Z][A-Z0-9_]{2,63})\]?\s*:/);
  return m ? m[1]! : null;
}

/**
 * Classifies any plugin execution error strictly into either:
 *   - `invalid-input` (`shouldOpenCrashDialog: false`): normal input/command/schema validation refusals
 *   - `crash` (`shouldOpenCrashDialog: true`): timeouts, memory cap OOMs, worker crashes, runtime exceptions
 */
export function classifyPluginExecutionError(error: unknown): PluginExecutionFailure {
  if (error instanceof PluginInvalidInputError) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: error.code,
      message: error.message,
      shouldOpenCrashDialog: false,
      ...(error.issues.length > 0 ? { issues: error.issues } : {}),
      ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
    });
  }

  if (error instanceof PluginCrashError) {
    return Object.freeze({
      ok: false,
      kind: 'crash',
      code: error.code,
      message: error.message,
      shouldOpenCrashDialog: true,
      ...(error.timedOut ? { timedOut: true } : {}),
      ...(error.memoryExceeded ? { memoryExceeded: true } : {}),
    });
  }

  if (error && typeof error === 'object') {
    const rec = error as Record<string, unknown>;
    if (rec.kind === 'invalid-input') {
      const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : 'PLUGIN_INVALID_INPUT';
      const msg =
        typeof rec.message === 'string' && rec.message.trim()
          ? rec.message
          : typeof rec.reason === 'string' && rec.reason.trim()
            ? `${code}: ${rec.reason}`
            : `${code}: Invalid plugin input`;
      const issues = Array.isArray(rec.issues) ? rec.issues.map(String) : undefined;
      return Object.freeze({
        ok: false,
        kind: 'invalid-input',
        code,
        message: msg,
        shouldOpenCrashDialog: false,
        ...(issues && issues.length > 0 ? { issues: Object.freeze(issues) } : {}),
      });
    }
    if (rec.kind === 'crash') {
      const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : 'PLUGIN_RUNTIME_EXCEPTION';
      const msg =
        typeof rec.message === 'string' && rec.message.trim()
          ? rec.message
          : `${code}: Plugin execution crashed`;
      return Object.freeze({
        ok: false,
        kind: 'crash',
        code,
        message: msg,
        shouldOpenCrashDialog: true,
        ...(rec.timedOut === true ? { timedOut: true } : {}),
        ...(rec.memoryExceeded === true ? { memoryExceeded: true } : {}),
      });
    }
  }

  const rawMessage = error instanceof Error ? error.message : String(error ?? 'Unknown plugin error');
  const explicitCode =
    (error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? String((error as { code: string }).code)
      : null) ?? extractLeadingErrorCode(rawMessage);

  if (
    explicitCode === 'PLUGIN_WORKER_TIMEOUT' ||
    /\btimed out after \d+/i.test(rawMessage)
  ) {
    return Object.freeze({
      ok: false,
      kind: 'crash',
      code: 'PLUGIN_WORKER_TIMEOUT',
      message: rawMessage,
      shouldOpenCrashDialog: true,
      timedOut: true,
    });
  }

  if (
    explicitCode === 'PLUGIN_MEMORY_BUDGET_EXCEEDED' ||
    /\b(?:memory (?:cap|budget|limit)|out of memory|allocation failed)\b/i.test(rawMessage)
  ) {
    return Object.freeze({
      ok: false,
      kind: 'crash',
      code: 'PLUGIN_MEMORY_BUDGET_EXCEEDED',
      message: rawMessage,
      shouldOpenCrashDialog: true,
      memoryExceeded: true,
    });
  }

  if (explicitCode && CRASH_CODE_PREFIXES.includes(explicitCode)) {
    return Object.freeze({
      ok: false,
      kind: 'crash',
      code: explicitCode,
      message: rawMessage,
      shouldOpenCrashDialog: true,
    });
  }

  if (
    (explicitCode && INVALID_INPUT_CODE_PREFIXES.includes(explicitCode)) ||
    /^Invalid (?:plugin )?dimension\b/i.test(rawMessage) ||
    /^Validation failed:/i.test(rawMessage)
  ) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: explicitCode ?? 'PLUGIN_INVALID_INPUT',
      message: rawMessage,
      shouldOpenCrashDialog: false,
    });
  }

  return Object.freeze({
    ok: false,
    kind: 'crash',
    code: explicitCode ?? 'PLUGIN_RUNTIME_EXCEPTION',
    message: rawMessage,
    shouldOpenCrashDialog: true,
  });
}

/**
 * Validates and normalizes execution time & memory budgets for isolated plugin Workers (#2384).
 * Rejects non-finite or non-positive explicit values as `PLUGIN_INVALID_BUDGET` (`invalid-input`).
 */
export function normalizePluginWorkerBudget(budget?: PluginWorkerBudget): NormalizedPluginWorkerBudget {
  let timeoutMs = DEFAULT_PLUGIN_WORKER_TIMEOUT_MS;
  if (budget?.timeoutMs !== undefined) {
    if (typeof budget.timeoutMs !== 'number' || !Number.isFinite(budget.timeoutMs) || budget.timeoutMs <= 0) {
      throw new PluginInvalidInputError(
        'PLUGIN_INVALID_BUDGET',
        `Worker timeoutMs must be a positive finite number, got ${String(budget.timeoutMs)}.`,
      );
    }
    timeoutMs = Math.min(MAX_PLUGIN_WORKER_TIMEOUT_MS, Math.max(MIN_PLUGIN_WORKER_TIMEOUT_MS, Math.floor(budget.timeoutMs)));
  }

  let memoryCapBytes = DEFAULT_PLUGIN_WORKER_MEMORY_CAP_BYTES;
  if (budget?.memoryCapBytes !== undefined) {
    if (typeof budget.memoryCapBytes !== 'number' || !Number.isFinite(budget.memoryCapBytes) || budget.memoryCapBytes <= 0) {
      throw new PluginInvalidInputError(
        'PLUGIN_INVALID_BUDGET',
        `Worker memoryCapBytes must be a positive finite number, got ${String(budget.memoryCapBytes)}.`,
      );
    }
    memoryCapBytes = Math.min(
      MAX_PLUGIN_WORKER_MEMORY_CAP_BYTES,
      Math.max(MIN_PLUGIN_WORKER_MEMORY_CAP_BYTES, Math.floor(budget.memoryCapBytes)),
    );
  }

  let maxPayloadBytes = Math.min(16 * 1024 * 1024, memoryCapBytes);
  if (budget?.maxPayloadBytes !== undefined) {
    if (typeof budget.maxPayloadBytes !== 'number' || !Number.isFinite(budget.maxPayloadBytes) || budget.maxPayloadBytes <= 0) {
      throw new PluginInvalidInputError(
        'PLUGIN_INVALID_BUDGET',
        `Worker maxPayloadBytes must be a positive finite number, got ${String(budget.maxPayloadBytes)}.`,
      );
    }
    maxPayloadBytes = Math.min(memoryCapBytes, Math.max(MIN_PLUGIN_WORKER_MEMORY_CAP_BYTES, Math.floor(budget.maxPayloadBytes)));
  }

  return Object.freeze({ timeoutMs, memoryCapBytes, maxPayloadBytes });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Deterministic bounded memory estimator (in bytes) for command inputs & outputs.
 * Cycle-safe and short-circuits immediately once `limitBytes` is exceeded.
 */
function estimatePayloadMemoryBytes(value: unknown, limitBytes = Number.POSITIVE_INFINITY): number {
  let total = 0;
  const seen = new WeakSet<object>();

  const visit = (node: unknown, depth: number): void => {
    if (total > limitBytes || depth > 64) return;
    if (node === null || node === undefined) {
      total += 4;
      return;
    }
    const t = typeof node;
    if (t === 'boolean') {
      total += 4;
      return;
    }
    if (t === 'number') {
      total += 8;
      return;
    }
    if (t === 'string') {
      total += (node as string).length * 2;
      return;
    }
    if (t !== 'object') {
      total += 16;
      return;
    }
    const obj = node as object;
    if (seen.has(obj)) return;
    seen.add(obj);

    if (obj instanceof ArrayBuffer) {
      total += obj.byteLength;
      return;
    }
    if (ArrayBuffer.isView(obj)) {
      total += obj.byteLength;
      return;
    }
    if (Array.isArray(obj)) {
      total += 16;
      for (let i = 0; i < obj.length; i++) {
        visit(obj[i], depth + 1);
        if (total > limitBytes) return;
      }
      return;
    }
    total += 16;
    for (const [k, v] of Object.entries(obj)) {
      total += k.length * 2 + 8;
      visit(v, depth + 1);
      if (total > limitBytes) return;
    }
  };

  visit(value, 0);
  return total;
}

function validateJsonValueStrict(
  value: unknown,
  pathLabel: string,
  depth: number,
  ancestors: WeakSet<object>,
  issues: string[],
): unknown {
  if (depth > MAX_UNIFIED_COMMAND_DEPTH) {
    issues.push(`${pathLabel}: exceeds max JSON nesting depth (${MAX_UNIFIED_COMMAND_DEPTH}).`);
    return null;
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      issues.push(`${pathLabel}: non-finite number (${String(value)}) is not valid JSON.`);
      return 0;
    }
    return value;
  }
  if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint' || value === undefined) {
    issues.push(`${pathLabel}: unsupported non-JSON value type "${typeof value}".`);
    return null;
  }
  if (typeof value === 'object') {
    if (ancestors.has(value)) {
      issues.push(`${pathLabel}: circular reference is not valid JSON.`);
      return null;
    }
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        const out = value.map((item, idx) =>
          validateJsonValueStrict(item, `${pathLabel}[${idx}]`, depth + 1, ancestors, issues),
        );
        return Object.freeze(out);
      }
      if (!isPlainRecord(value)) {
        issues.push(`${pathLabel}: non-plain object instance is not allowed in JSON command args.`);
        return null;
      }
      const clean: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const key of Object.getOwnPropertyNames(value)) {
        if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
          issues.push(`${pathLabel}: forbidden prototype key "${key}".`);
          continue;
        }
        clean[key] = validateJsonValueStrict(value[key], `${pathLabel}.${key}`, depth + 1, ancestors, issues);
      }
      return Object.freeze(clean);
    } finally {
      ancestors.delete(value);
    }
  }
  issues.push(`${pathLabel}: invalid value.`);
  return null;
}

/**
 * Validates the unified JSON command envelope shared across CLI, MCP, and Plugin invocations (#2384):
 * `{ command, args, schemaVersion: 1, source? }`.
 */
export function validateUnifiedPluginCommand(input: unknown): UnifiedPluginCommandValidationResult {
  const issues: string[] = [];
  if (!isPlainRecord(input)) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: 'PLUGIN_INVALID_COMMAND',
      reason: 'Unified plugin command envelope must be a plain JSON object.',
      issues: Object.freeze(['Envelope must be a plain JSON object.']),
      shouldOpenCrashDialog: false,
    });
  }

  for (const key of Object.getOwnPropertyNames(input)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
      issues.push(`Envelope contains forbidden prototype key "${key}".`);
    }
  }

  if (input.schemaVersion !== UNIFIED_COMMAND_SCHEMA_VERSION) {
    issues.push(
      `schemaVersion must be ${UNIFIED_COMMAND_SCHEMA_VERSION}, got ${String(input.schemaVersion)}.`,
    );
  }

  const rawCommand = typeof input.command === 'string' ? input.command.trim() : '';
  if (!rawCommand || !UNIFIED_COMMAND_ID_RE.test(rawCommand)) {
    issues.push(
      `command must be a non-empty identifier matching ${UNIFIED_COMMAND_ID_RE.source}.`,
    );
  }

  if (!isPlainRecord(input.args)) {
    issues.push('args must be a plain JSON object.');
  }

  let normalizedSource: PluginCommandSource | undefined;
  if (input.source !== undefined) {
    if (typeof input.source !== 'string' || !ALLOWED_COMMAND_SOURCES_SET.has(input.source)) {
      issues.push(`source must be one of "cli", "mcp", or "plugin", got ${String(input.source)}.`);
    } else {
      normalizedSource = input.source as PluginCommandSource;
    }
  }

  const cleanArgs = isPlainRecord(input.args)
    ? (validateJsonValueStrict(input.args, 'args', 0, new WeakSet<object>(), issues) as Readonly<Record<string, unknown>>)
    : Object.freeze({});

  if (issues.length > 0) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: 'PLUGIN_INVALID_COMMAND',
      reason: issues[0]!,
      issues: Object.freeze(issues),
      shouldOpenCrashDialog: false,
    });
  }

  const envelope: UnifiedPluginCommandEnvelope = Object.freeze({
    command: rawCommand,
    args: cleanArgs,
    schemaVersion: UNIFIED_COMMAND_SCHEMA_VERSION,
    ...(normalizedSource ? { source: normalizedSource } : {}),
  });
  const byteLength = new TextEncoder().encode(JSON.stringify(envelope)).byteLength;

  return Object.freeze({
    ok: true,
    envelope,
    byteLength,
  });
}

/**
 * Recursively scans any UI schema or descriptor object for forbidden per-frame hooks,
 * imperative function callbacks, prototype pollution keys, or raw HTML/script payloads (#2384).
 */
export function scanForbiddenPluginUiHooks(
  input: unknown,
  rootLabel = 'uiSchema',
): { readonly ok: true } | { readonly ok: false; readonly isFrameHook: boolean; readonly issues: readonly string[] } {
  const issues: string[] = [];
  let isFrameHook = false;
  const ancestors = new WeakSet<object>();

  const walk = (node: unknown, pathLabel: string, depth: number): void => {
    if (depth > 12) {
      issues.push(`${pathLabel}: exceeds maximum declarative UI schema depth (12).`);
      return;
    }
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (typeof node === 'number') {
      if (!Number.isFinite(node)) {
        issues.push(`${pathLabel}: non-finite number (${String(node)}) is not permitted in declarative UI schema.`);
      }
      return;
    }
    if (typeof node === 'function') {
      isFrameHook = true;
      issues.push(`${pathLabel}: function callbacks are forbidden in declarative plugin UI schemas.`);
      return;
    }
    if (typeof node === 'symbol' || typeof node === 'bigint') {
      issues.push(`${pathLabel}: non-JSON value type "${typeof node}" is forbidden in declarative UI schema.`);
      return;
    }
    if (typeof node === 'string') {
      for (const pat of FORBIDDEN_HTML_OR_SCRIPT_PATTERNS) {
        if (pat.re.test(node)) {
          if (pat.isFrameHook) isFrameHook = true;
          issues.push(`${pathLabel}: forbidden ${pat.label} detected.`);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      if (ancestors.has(node)) {
        issues.push(`${pathLabel}: circular reference in UI schema.`);
        return;
      }
      ancestors.add(node);
      try {
        if (Array.isArray(node)) {
          for (let i = 0; i < node.length; i++) {
            walk(node[i], `${pathLabel}[${i}]`, depth + 1);
          }
          return;
        }
        const rec = node as Record<string, unknown>;
        for (const key of Object.getOwnPropertyNames(rec)) {
          if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
            issues.push(`${pathLabel}: forbidden prototype key "${key}".`);
            continue;
          }
          const lower = key.toLowerCase();
          if (
            FORBIDDEN_UI_HOOK_KEYS_LOWER.has(lower) ||
            /^on[A-Z]/.test(key) ||
            lower.includes('perframe') ||
            lower.includes('framehook') ||
            lower.includes('requestanimationframe')
          ) {
            isFrameHook = true;
            issues.push(
              `${pathLabel}.${key}: imperative/per-frame hook or raw HTML property "${key}" is forbidden in declarative UI schemas.`,
            );
            continue;
          }
          walk(rec[key], `${pathLabel}.${key}`, depth + 1);
        }
      } finally {
        ancestors.delete(node);
      }
    }
  };

  walk(input, rootLabel, 0);
  if (issues.length > 0) {
    return Object.freeze({ ok: false, isFrameHook, issues: Object.freeze(issues) });
  }
  return Object.freeze({ ok: true });
}

/**
 * Validates a plugin's declarative UI schema (`#2384`):
 *   - Accepts strictly declarative controls (`input`, `number`, `toggle`, `select`, `slider`, `action`, `readout`).
 *   - Explicitly rejects per-frame hooks (`onFrame`, `onRender`, `onTick`, `requestAnimationFrame`),
 *     imperative function callbacks, and raw HTML/script payloads.
 *   - Returns `kind: 'invalid-input'` with `shouldOpenCrashDialog: false` on rejection.
 */
export function validatePluginUiSchema(input: unknown): PluginUiSchemaValidationResult {
  if (!isPlainRecord(input)) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: 'PLUGIN_INVALID_UI_SCHEMA',
      reason: 'Declarative plugin UI schema must be a plain JSON object.',
      issues: Object.freeze(['UI schema must be a plain JSON object.']),
      shouldOpenCrashDialog: false,
    });
  }

  const hookScan = scanForbiddenPluginUiHooks(input, 'uiSchema');
  if (!hookScan.ok) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: hookScan.isFrameHook ? 'PLUGIN_PER_FRAME_HOOK_FORBIDDEN' : 'PLUGIN_INVALID_UI_SCHEMA',
      reason: hookScan.issues[0]!,
      issues: hookScan.issues,
      shouldOpenCrashDialog: false,
    });
  }

  const issues: string[] = [];

  if (input.schemaVersion !== UNIFIED_COMMAND_SCHEMA_VERSION) {
    issues.push(`uiSchema.schemaVersion must be ${UNIFIED_COMMAND_SCHEMA_VERSION}, got ${String(input.schemaVersion)}.`);
  }

  const panelId = typeof input.panelId === 'string' ? input.panelId.trim() : '';
  if (!panelId || !UI_IDENTIFIER_RE.test(panelId)) {
    issues.push('uiSchema.panelId must be a non-empty identifier.');
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 160) {
    issues.push('uiSchema.title must be a non-empty string (<= 160 chars).');
  }

  let slot: DeclarativePluginUiSchema['slot'];
  if (input.slot !== undefined) {
    if (typeof input.slot !== 'string' || !ALLOWED_UI_SLOTS_SET.has(input.slot)) {
      issues.push(`uiSchema.slot must be one of right-drawer, bottom-panel, modal, or inspector.`);
    } else {
      slot = input.slot as DeclarativePluginUiSchema['slot'];
    }
  }

  if (!Array.isArray(input.controls)) {
    issues.push('uiSchema.controls must be an array of declarative controls.');
  } else if (input.controls.length > MAX_DECLARATIVE_UI_CONTROLS) {
    issues.push(`uiSchema.controls exceeds max count (${MAX_DECLARATIVE_UI_CONTROLS}).`);
  }

  const seenIds = new Set<string>();
  const normalizedControls: DeclarativePluginUiControl[] = [];

  if (Array.isArray(input.controls)) {
    for (let i = 0; i < input.controls.length; i++) {
      const rawCtrl = input.controls[i];
      const prefix = `uiSchema.controls[${i}]`;
      if (!isPlainRecord(rawCtrl)) {
        issues.push(`${prefix} must be a plain object.`);
        continue;
      }
      const id = typeof rawCtrl.id === 'string' ? rawCtrl.id.trim() : '';
      if (!id || !UI_IDENTIFIER_RE.test(id)) {
        issues.push(`${prefix}.id must be a non-empty identifier.`);
        continue;
      }
      if (seenIds.has(id)) {
        issues.push(`${prefix}.id "${id}" is duplicated.`);
        continue;
      }
      seenIds.add(id);

      const kind = typeof rawCtrl.kind === 'string' ? rawCtrl.kind : '';
      if (!ALLOWED_UI_CONTROL_KINDS_SET.has(kind)) {
        issues.push(
          `${prefix}.kind "${kind}" is not a supported declarative control (${ALLOWED_DECLARATIVE_UI_CONTROL_KINDS.join(', ')}).`,
        );
        continue;
      }

      const label = typeof rawCtrl.label === 'string' ? rawCtrl.label.trim() : '';
      if (!label || label.length > 120) {
        issues.push(`${prefix}.label must be a non-empty string (<= 120 chars).`);
        continue;
      }

      const ctrlKind = kind as DeclarativeUiControlKind;

      if (ctrlKind === 'select') {
        if (
          !Array.isArray(rawCtrl.options) ||
          rawCtrl.options.length === 0 ||
          rawCtrl.options.some((o) => typeof o !== 'string' || o.trim().length === 0)
        ) {
          issues.push(`${prefix}.options must be a non-empty array of strings for select controls.`);
          continue;
        }
      }

      if (ctrlKind === 'number' || ctrlKind === 'slider') {
        const min = rawCtrl.min;
        const max = rawCtrl.max;
        const step = rawCtrl.step;
        if (min !== undefined && (typeof min !== 'number' || !Number.isFinite(min))) {
          issues.push(`${prefix}.min must be a finite number.`);
        }
        if (max !== undefined && (typeof max !== 'number' || !Number.isFinite(max))) {
          issues.push(`${prefix}.max must be a finite number.`);
        }
        if (typeof min === 'number' && typeof max === 'number' && min > max) {
          issues.push(`${prefix}.min (${min}) cannot exceed max (${max}).`);
        }
        if (step !== undefined && (typeof step !== 'number' || !Number.isFinite(step) || step <= 0)) {
          issues.push(`${prefix}.step must be a positive finite number.`);
        }
      }

      if (ctrlKind === 'toggle' && rawCtrl.defaultValue !== undefined && typeof rawCtrl.defaultValue !== 'boolean') {
        issues.push(`${prefix}.defaultValue must be a boolean for toggle controls.`);
      }

      if (ctrlKind === 'input' && rawCtrl.defaultValue !== undefined && typeof rawCtrl.defaultValue !== 'string') {
        issues.push(`${prefix}.defaultValue must be a string for input controls.`);
      }

      if (ctrlKind === 'action') {
        const cmd = typeof rawCtrl.command === 'string' ? rawCtrl.command.trim() : '';
        if (!cmd || !UNIFIED_COMMAND_ID_RE.test(cmd)) {
          issues.push(`${prefix}.command must be a valid command identifier for action controls.`);
        }
      }

      if (ctrlKind === 'readout' && rawCtrl.readoutValue !== undefined) {
        const rv = rawCtrl.readoutValue;
        if (typeof rv !== 'string' && (typeof rv !== 'number' || !Number.isFinite(rv))) {
          issues.push(`${prefix}.readoutValue must be a string or finite number.`);
        }
      }

      normalizedControls.push(
        Object.freeze({
          id,
          kind: ctrlKind,
          label,
          ...(typeof rawCtrl.paramKey === 'string' ? { paramKey: rawCtrl.paramKey } : {}),
          ...(typeof rawCtrl.command === 'string' ? { command: rawCtrl.command.trim() } : {}),
          ...(isPlainRecord(rawCtrl.args) ? { args: Object.freeze({ ...rawCtrl.args }) } : {}),
          ...(Array.isArray(rawCtrl.options) ? { options: Object.freeze([...(rawCtrl.options as string[])]) } : {}),
          ...(typeof rawCtrl.min === 'number' ? { min: rawCtrl.min } : {}),
          ...(typeof rawCtrl.max === 'number' ? { max: rawCtrl.max } : {}),
          ...(typeof rawCtrl.step === 'number' ? { step: rawCtrl.step } : {}),
          ...(typeof rawCtrl.unit === 'string' ? { unit: rawCtrl.unit } : {}),
          ...(rawCtrl.defaultValue !== undefined
            ? { defaultValue: rawCtrl.defaultValue as string | number | boolean }
            : {}),
          ...(rawCtrl.readoutValue !== undefined ? { readoutValue: rawCtrl.readoutValue as string | number } : {}),
          ...(typeof rawCtrl.description === 'string' ? { description: rawCtrl.description } : {}),
        }),
      );
    }
  }

  if (issues.length > 0) {
    return Object.freeze({
      ok: false,
      kind: 'invalid-input',
      code: 'PLUGIN_INVALID_UI_SCHEMA',
      reason: issues[0]!,
      issues: Object.freeze(issues),
      shouldOpenCrashDialog: false,
    });
  }

  return Object.freeze({
    ok: true,
    schema: Object.freeze({
      schemaVersion: UNIFIED_COMMAND_SCHEMA_VERSION,
      panelId,
      title,
      ...(slot ? { slot } : {}),
      controls: Object.freeze(normalizedControls),
    }),
  });
}

/**
 * Adapts a plugin's declarative `PluginParamSchema` record into a v1 `DeclarativePluginUiSchema`
 * so Studio plugin dialogs validate every parameter surface through `validatePluginUiSchema` (#2384).
 */
export function paramSchemaToDeclarativeUiSchema(
  pluginId: string,
  title: string,
  paramSchema: Readonly<Record<string, object>>,
  actionCommand?: string,
): DeclarativePluginUiSchema {
  const safePanelId = pluginId.replace(/[^a-z0-9._-]/gi, '-').replace(/^[^a-z0-9]+/i, '') || 'plugin-panel';
  const safeTitle = (title.trim() || safePanelId).slice(0, 120);
  const controls: DeclarativePluginUiControl[] = [];

  for (const [key, rawField] of Object.entries(paramSchema ?? {})) {
    const field = rawField as Readonly<Record<string, unknown>>;
    const safeId = key.replace(/[^a-z0-9._-]/gi, '_') || `param_${controls.length}`;
    const label = (typeof field.label === 'string' && field.label.trim() ? field.label.trim() : key).slice(0, 120);
    const fieldKind = String(field.kind ?? 'number');

    if (fieldKind === 'selection') continue;
    if (fieldKind === 'enum') {
      const options = Array.isArray(field.options)
        ? field.options.map((o) => String(o)).filter((o) => o.trim().length > 0)
        : [];
      controls.push(
        Object.freeze({
          id: safeId,
          kind: 'select',
          label,
          paramKey: key,
          options: Object.freeze(options.length > 0 ? options : ['default']),
          ...(typeof field.default === 'string' ? { defaultValue: field.default } : {}),
        }),
      );
      continue;
    }
    if (fieldKind === 'boolean') {
      controls.push(
        Object.freeze({
          id: safeId,
          kind: 'toggle',
          label,
          paramKey: key,
          defaultValue: Boolean(field.default),
        }),
      );
      continue;
    }
    if (fieldKind === 'string') {
      controls.push(
        Object.freeze({
          id: safeId,
          kind: 'input',
          label,
          paramKey: key,
          defaultValue: typeof field.default === 'string' ? field.default : '',
        }),
      );
      continue;
    }

    const min =
      fieldKind === 'length'
        ? (field.minMm as number | undefined)
        : fieldKind === 'angle'
          ? (field.minDeg as number | undefined)
          : (field.min as number | undefined);
    const max =
      fieldKind === 'length'
        ? (field.maxMm as number | undefined)
        : fieldKind === 'angle'
          ? (field.maxDeg as number | undefined)
          : (field.max as number | undefined);
    const step =
      fieldKind === 'length'
        ? (field.stepMm as number | undefined)
        : fieldKind === 'angle'
          ? (field.stepDeg as number | undefined)
          : (field.step as number | undefined);
    const defVal =
      fieldKind === 'length'
        ? (field.defaultMm as number | undefined)
        : fieldKind === 'angle'
          ? (field.defaultDeg as number | undefined)
          : (field.default as number | undefined);
    const unit = fieldKind === 'length' ? 'mm' : fieldKind === 'angle' ? 'deg' : undefined;

    controls.push(
      Object.freeze({
        id: safeId,
        kind: typeof min === 'number' && typeof max === 'number' ? 'slider' : 'number',
        label,
        paramKey: key,
        ...(typeof min === 'number' ? { min } : {}),
        ...(typeof max === 'number' ? { max } : {}),
        ...(typeof step === 'number' ? { step } : {}),
        ...(unit ? { unit } : {}),
        ...(typeof defVal === 'number' ? { defaultValue: defVal } : {}),
      }),
    );
  }

  if (actionCommand && UNIFIED_COMMAND_ID_RE.test(actionCommand.trim())) {
    controls.push(
      Object.freeze({
        id: 'run_plugin_command',
        kind: 'action',
        label: 'Run Plugin Command',
        command: actionCommand.trim(),
      }),
    );
  }

  return Object.freeze({
    schemaVersion: UNIFIED_COMMAND_SCHEMA_VERSION,
    panelId: safePanelId.slice(0, 64),
    title: safeTitle,
    slot: 'modal',
    controls: Object.freeze(controls),
  });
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
  const budget = normalizePluginWorkerBudget(options.budget);

  return `
const __post = globalThis.postMessage.bind(globalThis);
const __listen = globalThis.addEventListener.bind(globalThis);
const __URL = globalThis.URL;
const __Blob = globalThis.Blob;
const __granted = new Set(${JSON.stringify(grantedPermissions)});
const __pluginId = ${JSON.stringify(options.pluginId)};
const __sessionToken = ${JSON.stringify(sessionToken)};
const __memoryCapBytes = ${JSON.stringify(budget.memoryCapBytes)};
const __pluginSource = ${JSON.stringify(safePluginSource)};

function __makeWorkerError(code, kind, message) {
  const err = new Error(\`\${code}: \${message}\`);
  err.code = code;
  err.kind = kind;
  return err;
}

function __checkWorkerMemoryBudget(phase, payload, overrideCap) {
  const cap = typeof overrideCap === 'number' && Number.isFinite(overrideCap) && overrideCap > 0
    ? Math.min(overrideCap, __memoryCapBytes)
    : __memoryCapBytes;
  const usedHeap = globalThis.performance && globalThis.performance.memory
    ? Number(globalThis.performance.memory.usedJSHeapSize)
    : 0;
  if (Number.isFinite(usedHeap) && usedHeap > cap) {
    throw __makeWorkerError(
      'PLUGIN_MEMORY_BUDGET_EXCEEDED',
      'crash',
      \`Plugin "\${__pluginId}" exceeded Worker heap memory cap (\${usedHeap} > \${cap} bytes) during \${phase}\`,
    );
  }
  if (payload !== undefined) {
    let payloadBytes = 0;
    try {
      const serialized = JSON.stringify(payload);
      payloadBytes = typeof serialized === 'string' ? serialized.length * 2 : 0;
    } catch {
      payloadBytes = 0;
    }
    if (payloadBytes > cap) {
      throw __makeWorkerError(
        'PLUGIN_MEMORY_BUDGET_EXCEEDED',
        'crash',
        \`Plugin "\${__pluginId}" exceeded Worker payload memory cap (\${payloadBytes} > \${cap} bytes) during \${phase}\`,
      );
    }
  }
}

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
    err.kind = 'crash';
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

async function __runOperationOrCommand(commandName, rawParams, memoryCapOverride) {
  if (!__granted.has('brep:write')) {
    throw __makeWorkerError(
      'PLUGIN_CAPABILITY_DENIED',
      'crash',
      \`Plugin "\${__pluginId}" lacks required permission "brep:write" to execute B-Rep operations\`,
    );
  }
  __checkWorkerMemoryBudget('pre-exec', rawParams, memoryCapOverride);
  const ops = Array.isArray(__loadedPlugin?.operations) ? __loadedPlugin.operations : [];
  const op =
    typeof commandName === 'string' && commandName.length > 0
      ? ops.find((o) => o.kind === commandName || (o.mcp && o.mcp.toolName === commandName))
      : undefined;
  if (!op || typeof op.handler !== 'function') {
    throw __makeWorkerError(
      'PLUGIN_INVALID_COMMAND',
      'invalid-input',
      \`Operation "\${String(commandName)}" not found in isolated plugin "\${__pluginId}"\`,
    );
  }
  let effectiveParams = rawParams || {};
  if (typeof __loadedPlugin?.validateParams === 'function') {
    const validated = __loadedPlugin.validateParams(op.kind, effectiveParams);
    if (!validated || !validated.ok) {
      const errs = Array.isArray(validated?.errors) ? validated.errors.map(String).join('; ') : 'Invalid parameters';
      throw __makeWorkerError(
        'PLUGIN_INVALID_PARAMS',
        'invalid-input',
        \`Plugin "\${__pluginId}" rejected parameters for "\${op.kind}": \${errs}\`,
      );
    }
    effectiveParams = validated.values || effectiveParams;
  }
  const ctx = {
    dim: (raw, _field, positive) => {
      const n = Number(raw);
      if (!Number.isFinite(n) || (positive && n <= 0)) {
        throw __makeWorkerError('PLUGIN_INVALID_PARAMS', 'invalid-input', \`Invalid dimension: \${String(raw)}\`);
      }
      return n;
    },
    number: (raw) => Number(raw),
    boolean: (raw) => Boolean(raw),
    string: (raw) => String(raw ?? ''),
  };
  const featurePayload = { ...effectiveParams, id: 'worker_plugin_feature', kind: op.kind };
  const thunk = op.handler(featurePayload, ctx);
  const out = typeof thunk === 'function' ? await thunk() : await thunk;
  __checkWorkerMemoryBudget('post-exec', out, memoryCapOverride);
  return out;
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
  if (msg.type === 'invoke-operation' || msg.type === 'invoke-command') {
    try {
      const isUnified = msg.type === 'invoke-command';
      if (isUnified && msg.schemaVersion !== ${UNIFIED_COMMAND_SCHEMA_VERSION}) {
        throw __makeWorkerError(
          'PLUGIN_INVALID_COMMAND',
          'invalid-input',
          \`Unsupported command schemaVersion "\${String(msg.schemaVersion)}"\`,
        );
      }
      const cmdName = isUnified ? msg.command : msg.operationKind;
      const cmdArgs = isUnified ? msg.args : msg.params;
      const out = await __runOperationOrCommand(cmdName, cmdArgs, msg.memoryCapBytes);
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: true,
        payload: out,
      });
    } catch (err) {
      const errKind = err && typeof err === 'object' && err.kind === 'invalid-input' ? 'invalid-input' : 'crash';
      const errCode = err && typeof err === 'object' && typeof err.code === 'string' ? err.code : undefined;
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: false,
        errorKind: errKind,
        ...(errCode ? { errorCode: errCode } : {}),
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  if (msg.type === 'invoke-catalog') {
    try {
      if (!__granted.has('catalog:read')) {
        throw __makeWorkerError(
          'PLUGIN_CAPABILITY_DENIED',
          'crash',
          \`Plugin "\${__pluginId}" lacks required permission "catalog:read" to inspect catalogs\`,
        );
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
        errorKind: 'crash',
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  if (msg.type === 'invoke-dfm') {
    try {
      if (!__granted.has('dfm:evaluate')) {
        throw __makeWorkerError(
          'PLUGIN_CAPABILITY_DENIED',
          'crash',
          \`Plugin "\${__pluginId}" lacks required permission "dfm:evaluate" to run DFM rule packs\`,
        );
      }
      const packs = Array.isArray(__loadedPlugin?.dfmRulePacks) ? __loadedPlugin.dfmRulePacks : [];
      const pack = packs[0];
      if (!pack || typeof pack.evaluate !== 'function') {
        throw __makeWorkerError('PLUGIN_INVALID_COMMAND', 'invalid-input', 'No DFM rule pack exported by isolated plugin');
      }
      const findings = await pack.evaluate(msg.params || {});
      __checkWorkerMemoryBudget('post-dfm', findings, msg.memoryCapBytes);
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: true,
        payload: findings,
      });
    } catch (err) {
      const errKind = err && typeof err === 'object' && err.kind === 'invalid-input' ? 'invalid-input' : 'crash';
      const errCode = err && typeof err === 'object' && typeof err.code === 'string' ? err.code : undefined;
      __post({
        protocolVersion: ${STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION},
        sessionToken: __sessionToken,
        requestId: msg.requestId,
        type: 'operation-result',
        ok: false,
        errorKind: errKind,
        ...(errCode ? { errorCode: errCode } : {}),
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
 * in the browser host. Guarantees zero main-window realm execution, enforces time & memory budgets
 * with deterministic Worker termination on timeout/OOM, and cleans up Blob URLs.
 */
export async function spawnDedicatedPluginWorker(
  rewrittenPluginSource: string,
  options: PluginWorkerBootstrapOptions,
  timeoutMs?: number,
): Promise<{ readonly handle: IsolatedPluginWorkerHandle; readonly init: PluginWorkerInitOutcome }> {
  if (typeof globalThis.Worker !== 'function' || typeof globalThis.Blob !== 'function' || typeof globalThis.URL?.createObjectURL !== 'function') {
    throw new Error('Dedicated Web Worker API is unavailable in this environment');
  }
  const budget = normalizePluginWorkerBudget({
    ...options.budget,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  });
  const allowedFetchOrigins = options.allowedFetchOrigins ?? extractStudioAllowedFetchOrigins(options.permissions);
  const sessionToken = options.sessionToken ?? generateCryptoToken('sess');
  const workerSource = buildPluginWorkerBootstrapScript(rewrittenPluginSource, {
    ...options,
    allowedFetchOrigins,
    sessionToken,
    budget,
  });
  const workerBlob = new globalThis.Blob([workerSource], { type: 'text/javascript' });
  const workerUrl = globalThis.URL.createObjectURL(workerBlob);
  const worker = new globalThis.Worker(workerUrl, {
    type: 'module',
    name: `barocss-plugin-${options.pluginId}`,
  });

  let seq = 0;
  let readySettled = false;
  let terminated = false;
  const pending = new Map<
    string,
    {
      readonly resolve: (v: IsolatedPluginWorkerCallResult) => void;
      readonly timer: ReturnType<typeof setTimeout>;
      readonly memoryCapBytes: number;
    }
  >();

  const terminateWithReason = (
    reason = 'Plugin Worker terminated',
    errorCode = 'PLUGIN_WORKER_TERMINATED',
    extra?: { readonly timedOut?: boolean; readonly memoryExceeded?: boolean },
  ): void => {
    if (terminated) return;
    terminated = true;
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      pending.delete(id);
      entry.resolve({
        ok: false,
        error: `${errorCode}: ${reason}`,
        errorKind: 'crash',
        errorCode,
        ...(extra?.timedOut ? { timedOut: true } : {}),
        ...(extra?.memoryExceeded ? { memoryExceeded: true } : {}),
      });
    }
    worker.terminate();
  };

  const init = await new Promise<PluginWorkerInitOutcome>((resolveInit) => {
    const timer = setTimeout(() => {
      if (readySettled) return;
      readySettled = true;
      terminated = true;
      worker.terminate();
      globalThis.URL.revokeObjectURL(workerUrl);
      resolveInit({
        ok: false,
        pluginId: options.pluginId,
        isolation: 'dedicated-worker',
        operationKinds: [],
        mcpToolNames: [],
        error: `PLUGIN_WORKER_TIMEOUT: Isolated plugin Worker timed out after ${budget.timeoutMs} ms during boot`,
      });
    }, budget.timeoutMs);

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
          if (msg.ok) {
            const payloadBytes = estimatePayloadMemoryBytes(msg.payload, entry.memoryCapBytes + 1);
            if (payloadBytes > entry.memoryCapBytes) {
              terminateWithReason(
                `Plugin "${options.pluginId}" response exceeded memory cap (${payloadBytes} > ${entry.memoryCapBytes} bytes)`,
                'PLUGIN_MEMORY_BUDGET_EXCEEDED',
                { memoryExceeded: true },
              );
              entry.resolve({
                ok: false,
                error: `PLUGIN_MEMORY_BUDGET_EXCEEDED: Plugin "${options.pluginId}" response exceeded memory cap (${payloadBytes} > ${entry.memoryCapBytes} bytes)`,
                errorKind: 'crash',
                errorCode: 'PLUGIN_MEMORY_BUDGET_EXCEEDED',
                memoryExceeded: true,
                estimatedMemoryBytes: payloadBytes,
              });
              return;
            }
            entry.resolve({
              ok: true,
              payload: msg.payload,
              estimatedMemoryBytes: payloadBytes,
            });
            return;
          }
          const errKind: PluginExecutionErrorKind =
            msg.errorKind === 'invalid-input' ? 'invalid-input' : 'crash';
          const errCode = typeof msg.errorCode === 'string' ? msg.errorCode : undefined;
          const memoryExceeded = errCode === 'PLUGIN_MEMORY_BUDGET_EXCEEDED';
          if (memoryExceeded) {
            terminateWithReason(
              typeof msg.error === 'string' ? msg.error : 'Worker memory budget exceeded',
              'PLUGIN_MEMORY_BUDGET_EXCEEDED',
              { memoryExceeded: true },
            );
          }
          entry.resolve({
            ok: false,
            errorKind: errKind,
            ...(errCode ? { errorCode: errCode } : {}),
            ...(memoryExceeded ? { memoryExceeded: true } : {}),
            ...(typeof msg.error === 'string' ? { error: msg.error } : {}),
          });
        }
      }
    };

    const onError = (event: ErrorEvent): void => {
      const crashMessage = event?.message || 'Isolated plugin Worker crashed during execution';
      if (!readySettled) {
        readySettled = true;
        clearTimeout(timer);
        terminated = true;
        worker.terminate();
        globalThis.URL.revokeObjectURL(workerUrl);
        resolveInit({
          ok: false,
          pluginId: options.pluginId,
          isolation: 'dedicated-worker',
          operationKinds: [],
          mcpToolNames: [],
          error: `PLUGIN_WORKER_CRASH: ${crashMessage}`,
        });
        return;
      }
      terminateWithReason(crashMessage, 'PLUGIN_WORKER_CRASH');
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
  });

  if (!init.ok) {
    terminated = true;
    worker.terminate();
    throw new PluginCrashError(
      init.error?.startsWith('PLUGIN_WORKER_TIMEOUT') ? 'PLUGIN_WORKER_TIMEOUT' : 'PLUGIN_WORKER_CRASH',
      init.error || `Isolated plugin Worker failed to boot for "${options.pluginId}"`,
      { timedOut: init.error?.startsWith('PLUGIN_WORKER_TIMEOUT') },
    );
  }

  const terminate = (): void => {
    terminateWithReason('Plugin Worker terminated by host', 'PLUGIN_WORKER_TERMINATED');
  };

  const dispatchWorkerCall = (
    payloadMsg: Record<string, unknown>,
    label: string,
    callBudget?: PluginWorkerBudget,
  ): Promise<IsolatedPluginWorkerCallResult> => {
    let effectiveBudget: NormalizedPluginWorkerBudget;
    try {
      effectiveBudget = normalizePluginWorkerBudget({
        timeoutMs: callBudget?.timeoutMs ?? budget.timeoutMs,
        memoryCapBytes: callBudget?.memoryCapBytes ?? budget.memoryCapBytes,
        maxPayloadBytes: callBudget?.maxPayloadBytes ?? budget.maxPayloadBytes,
      });
    } catch (err) {
      const failure = classifyPluginExecutionError(err);
      return Promise.resolve({
        ok: false,
        error: failure.message,
        errorKind: failure.kind,
        errorCode: failure.code,
      });
    }

    if (terminated) {
      return Promise.resolve({
        ok: false,
        error: `PLUGIN_WORKER_TERMINATED: Plugin "${options.pluginId}" Worker was already terminated`,
        errorKind: 'crash',
        errorCode: 'PLUGIN_WORKER_TERMINATED',
      });
    }

    const inputBytes = estimatePayloadMemoryBytes(payloadMsg, effectiveBudget.memoryCapBytes + 1);
    if (inputBytes > effectiveBudget.memoryCapBytes) {
      terminateWithReason(
        `Plugin "${options.pluginId}" input payload exceeded memory cap (${inputBytes} > ${effectiveBudget.memoryCapBytes} bytes)`,
        'PLUGIN_MEMORY_BUDGET_EXCEEDED',
        { memoryExceeded: true },
      );
      return Promise.resolve({
        ok: false,
        error: `PLUGIN_MEMORY_BUDGET_EXCEEDED: Plugin "${options.pluginId}" input payload exceeded memory cap (${inputBytes} > ${effectiveBudget.memoryCapBytes} bytes)`,
        errorKind: 'crash',
        errorCode: 'PLUGIN_MEMORY_BUDGET_EXCEEDED',
        memoryExceeded: true,
        estimatedMemoryBytes: inputBytes,
      });
    }

    return new Promise((resolveCall) => {
      const requestId = generateCryptoToken(`req_${++seq}`);
      const timer = setTimeout(() => {
        pending.delete(requestId);
        const msg = `PLUGIN_WORKER_TIMEOUT: Plugin "${options.pluginId}" command "${label}" timed out after ${effectiveBudget.timeoutMs} ms and Worker was terminated`;
        terminateWithReason(msg, 'PLUGIN_WORKER_TIMEOUT', { timedOut: true });
        resolveCall({
          ok: false,
          error: msg,
          errorKind: 'crash',
          errorCode: 'PLUGIN_WORKER_TIMEOUT',
          timedOut: true,
        });
      }, effectiveBudget.timeoutMs);

      pending.set(requestId, {
        resolve: resolveCall,
        timer,
        memoryCapBytes: effectiveBudget.memoryCapBytes,
      });

      worker.postMessage({
        ...payloadMsg,
        protocolVersion: STUDIO_PLUGIN_WORKER_PROTOCOL_VERSION,
        sessionToken,
        requestId,
        memoryCapBytes: effectiveBudget.memoryCapBytes,
      });
    });
  };

  const invokeOperation = (
    operationKind: string,
    params: Readonly<Record<string, unknown>>,
    callTimeoutMs = budget.timeoutMs,
  ): Promise<IsolatedPluginWorkerCallResult> =>
    dispatchWorkerCall(
      {
        type: 'invoke-operation',
        operationKind,
        params,
      },
      operationKind,
      { timeoutMs: callTimeoutMs, memoryCapBytes: budget.memoryCapBytes },
    );

  const invokeCommand = (
    envelope: UnifiedPluginCommandEnvelope,
    callBudget?: PluginWorkerBudget,
  ): Promise<IsolatedPluginWorkerCallResult> =>
    dispatchWorkerCall(
      {
        type: 'invoke-command',
        command: envelope.command,
        args: envelope.args,
        schemaVersion: envelope.schemaVersion,
        ...(envelope.source ? { source: envelope.source } : {}),
      },
      envelope.command,
      callBudget,
    );

  return {
    handle: Object.freeze({
      pluginId: options.pluginId,
      isolation: 'dedicated-worker',
      operationKinds: Object.freeze([...init.operationKinds]),
      allowedFetchOrigins,
      budget,
      isTerminated: () => terminated,
      terminate,
      invokeOperation,
      invokeCommand,
    }),
    init,
  };
}

export interface PluginWorkerHostOptions {
  readonly pluginId: string;
  readonly permissions: readonly string[];
  readonly budget?: PluginWorkerBudget;
  /** Optional pre-spawned dedicated Web Worker handle. */
  readonly workerHandle?: IsolatedPluginWorkerHandle;
  /** Optional verified plugin ESM source for browser Worker execution. */
  readonly pluginSource?: string;
  /** Optional declarative UI schema validated before execution (forbids per-frame hooks). */
  readonly uiSchema?: unknown;
  /**
   * Clean Node/headless isolated fallback executor used when browser `Worker` is unavailable
   * or when no dedicated Worker handle is bound.
   */
  readonly fallbackExecutor?: (
    envelope: UnifiedPluginCommandEnvelope,
    ctx: { readonly signal: AbortSignal; readonly budget: NormalizedPluginWorkerBudget },
  ) => unknown | Promise<unknown>;
  /** Optional deterministic memory estimator (bytes) for budget telemetry & enforcement. */
  readonly estimateMemoryBytes?: (envelope: UnifiedPluginCommandEnvelope, result?: unknown) => number;
  /** When true, `dispose()` will NOT terminate a caller-owned `workerHandle`. Default: `false`. */
  readonly borrowWorkerHandle?: boolean;
}

/**
 * Budgeted Web Worker Plugin Execution Host (`#2384`):
 *   - Executes unified JSON commands `{ command, args, schemaVersion }` inside a time- &
 *     memory-budgeted dedicated Web Worker when available, with deterministic termination on
 *     timeout or memory cap violation.
 *   - Falls back cleanly to a time- & memory-budgeted headless executor in Node/SSR/test
 *     environments where `Worker` is unavailable.
 *   - Strictly separates `invalid-input` (`shouldOpenCrashDialog: false`) from `crash`
 *     (`shouldOpenCrashDialog: true`).
 */
export class PluginWorkerHost {
  readonly pluginId: string;
  private readonly permissions: readonly string[];
  private readonly baseBudget: NormalizedPluginWorkerBudget;
  private workerHandle: IsolatedPluginWorkerHandle | null;
  private readonly pluginSource?: string;
  private readonly uiSchema?: unknown;
  private readonly fallbackExecutor?: PluginWorkerHostOptions['fallbackExecutor'];
  private readonly estimateMemoryBytesFn?: PluginWorkerHostOptions['estimateMemoryBytes'];
  private readonly borrowWorkerHandle: boolean;
  private disposed = false;

  constructor(options: PluginWorkerHostOptions) {
    this.pluginId = options.pluginId;
    this.permissions = Object.freeze([...options.permissions]);
    this.baseBudget = normalizePluginWorkerBudget(options.budget);
    this.workerHandle = options.workerHandle ?? null;
    this.pluginSource = options.pluginSource;
    this.uiSchema = options.uiSchema;
    this.fallbackExecutor = options.fallbackExecutor;
    this.estimateMemoryBytesFn = options.estimateMemoryBytes;
    this.borrowWorkerHandle = options.borrowWorkerHandle === true;
  }

  getBudget(): NormalizedPluginWorkerBudget {
    return this.baseBudget;
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.workerHandle && !this.borrowWorkerHandle) {
      this.workerHandle.terminate();
    }
    this.workerHandle = null;
  }

  async executeCommand<T = unknown>(
    rawEnvelope: unknown,
    callBudget?: PluginWorkerBudget,
  ): Promise<PluginExecutionOutcome<T>> {
    const startMs = Date.now();

    if (this.disposed) {
      return classifyPluginExecutionError(
        new PluginCrashError(
          'PLUGIN_WORKER_TERMINATED',
          `PluginWorkerHost for "${this.pluginId}" has been disposed.`,
        ),
      );
    }

    let effectiveBudget: NormalizedPluginWorkerBudget;
    try {
      effectiveBudget = normalizePluginWorkerBudget({
        timeoutMs: callBudget?.timeoutMs ?? this.baseBudget.timeoutMs,
        memoryCapBytes: callBudget?.memoryCapBytes ?? this.baseBudget.memoryCapBytes,
        maxPayloadBytes: callBudget?.maxPayloadBytes ?? this.baseBudget.maxPayloadBytes,
      });
    } catch (err) {
      return classifyPluginExecutionError(err);
    }

    if (this.uiSchema !== undefined) {
      const uiValidation = validatePluginUiSchema(this.uiSchema);
      if (!uiValidation.ok) {
        return classifyPluginExecutionError(uiValidation);
      }
    }

    const validatedCmd = validateUnifiedPluginCommand(rawEnvelope);
    if (!validatedCmd.ok) {
      return classifyPluginExecutionError(validatedCmd);
    }
    const { envelope } = validatedCmd;

    const inputMemBytes = this.estimateMemoryBytesFn
      ? this.estimateMemoryBytesFn(envelope)
      : Math.max(validatedCmd.byteLength, estimatePayloadMemoryBytes(envelope.args, effectiveBudget.memoryCapBytes + 1));

    if (inputMemBytes > effectiveBudget.memoryCapBytes) {
      if (this.workerHandle) this.workerHandle.terminate();
      return classifyPluginExecutionError(
        new PluginCrashError(
          'PLUGIN_MEMORY_BUDGET_EXCEEDED',
          `Plugin "${this.pluginId}" command "${envelope.command}" input exceeded memory cap (${inputMemBytes} > ${effectiveBudget.memoryCapBytes} bytes).`,
          { memoryExceeded: true },
        ),
      );
    }

    // Lazily spawn a dedicated browser Web Worker if pluginSource is provided and Worker API exists
    if (
      !this.workerHandle &&
      this.pluginSource &&
      typeof globalThis.Worker === 'function' &&
      typeof globalThis.Blob === 'function' &&
      typeof globalThis.URL?.createObjectURL === 'function'
    ) {
      try {
        const spawned = await spawnDedicatedPluginWorker(this.pluginSource, {
          pluginId: this.pluginId,
          permissions: this.permissions,
          budget: effectiveBudget,
        });
        this.workerHandle = spawned.handle;
      } catch (err) {
        return classifyPluginExecutionError(err);
      }
    }

    // Dedicated Web Worker execution path
    if (this.workerHandle) {
      const activeHandle = this.workerHandle;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const callPromise =
          typeof activeHandle.invokeCommand === 'function'
            ? activeHandle.invokeCommand(envelope, effectiveBudget)
            : activeHandle.invokeOperation(envelope.command, envelope.args, effectiveBudget.timeoutMs);

        const callResult = await Promise.race<IsolatedPluginWorkerCallResult>([
          callPromise,
          new Promise<IsolatedPluginWorkerCallResult>((resolveTimeout) => {
            timer = setTimeout(() => {
              activeHandle.terminate();
              resolveTimeout({
                ok: false,
                errorKind: 'crash',
                errorCode: 'PLUGIN_WORKER_TIMEOUT',
                timedOut: true,
                error: `PLUGIN_WORKER_TIMEOUT: Plugin "${this.pluginId}" command "${envelope.command}" timed out after ${effectiveBudget.timeoutMs} ms and Worker was terminated.`,
              });
            }, effectiveBudget.timeoutMs);
          }),
        ]);

        if (!callResult.ok) {
          if (callResult.timedOut || callResult.memoryExceeded) {
            activeHandle.terminate();
          }
          return classifyPluginExecutionError({
            kind: callResult.errorKind ?? (callResult.timedOut || callResult.memoryExceeded ? 'crash' : undefined),
            code: callResult.errorCode,
            message: callResult.error || `Plugin "${this.pluginId}" failed to execute "${envelope.command}".`,
            timedOut: callResult.timedOut,
            memoryExceeded: callResult.memoryExceeded,
          });
        }

        const totalMemBytes = this.estimateMemoryBytesFn
          ? this.estimateMemoryBytesFn(envelope, callResult.payload)
          : inputMemBytes +
            (callResult.estimatedMemoryBytes ??
              estimatePayloadMemoryBytes(callResult.payload, effectiveBudget.memoryCapBytes + 1));

        if (totalMemBytes > effectiveBudget.memoryCapBytes) {
          activeHandle.terminate();
          return classifyPluginExecutionError(
            new PluginCrashError(
              'PLUGIN_MEMORY_BUDGET_EXCEEDED',
              `Plugin "${this.pluginId}" command "${envelope.command}" exceeded memory cap (${totalMemBytes} > ${effectiveBudget.memoryCapBytes} bytes).`,
              { memoryExceeded: true },
            ),
          );
        }

        return Object.freeze({
          ok: true,
          value: callResult.payload as T,
          command: envelope.command,
          schemaVersion: envelope.schemaVersion,
          isolation: 'dedicated-worker' as const,
          elapsedMs: Math.max(0, Date.now() - startMs),
          estimatedMemoryBytes: totalMemBytes,
        });
      } catch (err) {
        return classifyPluginExecutionError(err);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }

    // Clean Node / headless fallback path when browser Worker API is unavailable
    if (!this.fallbackExecutor) {
      return classifyPluginExecutionError(
        new PluginCrashError(
          'PLUGIN_WORKER_UNAVAILABLE',
          `Dedicated Web Worker is unavailable for plugin "${this.pluginId}" and no headless fallback executor was configured.`,
        ),
      );
    }

    const abortController = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race<unknown>([
        Promise.resolve().then(() =>
          this.fallbackExecutor!(envelope, {
            signal: abortController.signal,
            budget: effectiveBudget,
          }),
        ),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            abortController.abort();
            reject(
              new PluginCrashError(
                'PLUGIN_WORKER_TIMEOUT',
                `Plugin "${this.pluginId}" command "${envelope.command}" timed out after ${effectiveBudget.timeoutMs} ms.`,
                { timedOut: true },
              ),
            );
          }, effectiveBudget.timeoutMs);
        }),
      ]);

      const totalMemBytes = this.estimateMemoryBytesFn
        ? this.estimateMemoryBytesFn(envelope, result)
        : inputMemBytes + estimatePayloadMemoryBytes(result, effectiveBudget.memoryCapBytes + 1);

      if (totalMemBytes > effectiveBudget.memoryCapBytes) {
        return classifyPluginExecutionError(
          new PluginCrashError(
            'PLUGIN_MEMORY_BUDGET_EXCEEDED',
            `Plugin "${this.pluginId}" command "${envelope.command}" exceeded memory cap (${totalMemBytes} > ${effectiveBudget.memoryCapBytes} bytes).`,
            { memoryExceeded: true },
          ),
        );
      }

      return Object.freeze({
        ok: true,
        value: result as T,
        command: envelope.command,
        schemaVersion: envelope.schemaVersion,
        isolation: 'isolated-fallback' as const,
        elapsedMs: Math.max(0, Date.now() - startMs),
        estimatedMemoryBytes: totalMemBytes,
      });
    } catch (err) {
      return classifyPluginExecutionError(err);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}

export interface ExecuteIsolatedPluginCommandOptions extends PluginWorkerHostOptions {
  /** Unified JSON command envelope `{ command, args, schemaVersion, source? }`. */
  readonly envelope: unknown;
}

/**
 * One-shot helper executing a unified JSON plugin command under time & memory budgets via
 * `PluginWorkerHost` (dedicated Web Worker in browsers, budgeted fallback in Node/headless tests).
 */
export async function executeIsolatedPluginCommand<T = unknown>(
  options: ExecuteIsolatedPluginCommandOptions,
): Promise<PluginExecutionOutcome<T>> {
  let host: PluginWorkerHost;
  try {
    host = new PluginWorkerHost({
      ...options,
      borrowWorkerHandle: options.borrowWorkerHandle ?? Boolean(options.workerHandle),
    });
  } catch (err) {
    return classifyPluginExecutionError(err);
  }
  try {
    return await host.executeCommand<T>(options.envelope, options.budget);
  } finally {
    host.dispose();
  }
}
