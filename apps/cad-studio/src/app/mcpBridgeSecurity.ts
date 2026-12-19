/**
 * Security hardening primitives for Vite dev/preview `mcpLiveMiddleware` (#492):
 * - Loopback `Host` & `Origin` enforcement (rejects DNS rebinding & cross-origin browser requests with 403)
 * - Bounded request body reader (`413 Payload Too Large` on oversized POSTs)
 * - Symlink-safe atomic file writer using `lstatSync` + `randomUUID()` + `openSync(..., 'wx', 0o600)`
 */
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { IncomingMessage } from 'node:http';

export const MCP_LIVE_MAX_DOC_BYTES = 16 * 1024 * 1024;
export const MCP_LIVE_MAX_SELECTION_BYTES = 256 * 1024;

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = Object.freeze(
  new Set(['localhost', '127.0.0.1', '::1', '[::1]']),
);

export class PayloadTooLargeError extends Error {
  readonly statusCode = 413;
  readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`Payload exceeds maximum allowed size of ${maxBytes} bytes.`);
    this.name = 'PayloadTooLargeError';
    this.maxBytes = maxBytes;
  }
}

/** True only when an HTTP `Host` header targets localhost / 127.0.0.1 / [::1] (optional `:port`). */
export function isLoopbackHostHeader(host: string | undefined): boolean {
  if (!host || typeof host !== 'string') return false;
  const trimmed = host.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx < 0) return false;
    const bracketed = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return false;
    return LOOPBACK_HOSTNAMES.has(bracketed);
  }
  const colonIdx = trimmed.indexOf(':');
  const hostname = colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed;
  const portPart = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : '';
  if (portPart && !/^\d{1,5}$/.test(portPart)) return false;
  return LOOPBACK_HOSTNAMES.has(hostname);
}

/** True when `Origin` is omitted (same-origin/CLI) OR parses to a loopback `http:`/`https:` origin. */
export function isLoopbackOriginHeader(origin: string | undefined): boolean {
  if (origin === undefined || origin === '') return true;
  if (typeof origin !== 'string') return false;
  try {
    const parsed = new URL(origin.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Enforces loopback `Host` and (if present) loopback `Origin` on MCP live bridge HTTP endpoints. */
export function isAllowedLoopbackMcpRequest(headers: {
  readonly host?: string;
  readonly origin?: string;
}): boolean {
  return isLoopbackHostHeader(headers.host) && isLoopbackOriginHeader(headers.origin);
}

/** Reads an HTTP request body up to `maxBytes`, rejecting immediately with `PayloadTooLargeError` if exceeded. */
export function readBoundedReqBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      rejectBody(err);
    };

    const onData = (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.pause();
        fail(new PayloadTooLargeError(maxBytes));
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      resolveBody(Buffer.concat(chunks));
    };

    const onError = (err: Error) => {
      fail(err);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

function assertNotSymlinkIfExists(filePath: string): void {
  try {
    const st = lstatSync(filePath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to write through symbolic link: ${filePath}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return;
    throw err;
  }
}

/**
 * Symlink-safe atomic file write:
 * 1. Refuses if `targetPath` or its parent directory is a symbolic link (`lstatSync`).
 * 2. Creates an unpredictable temp file exclusively (`openSync(tmp, 'wx', 0o600)`), writes, closes, and renames.
 */
export function writeAtomicFileSafeSync(targetPath: string, data: Buffer | string): void {
  const parentDir = dirname(targetPath);
  mkdirSync(parentDir, { recursive: true });
  assertNotSymlinkIfExists(parentDir);
  assertNotSymlinkIfExists(targetPath);

  const tmp = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
  let fd: number | null = null;
  try {
    fd = openSync(tmp, 'wx', 0o600);
    writeFileSync(fd, data);
    closeSync(fd);
    fd = null;
    renameSync(tmp, targetPath);
  } catch (err) {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
    try { unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

export {
  buildMcpHealthPayload,
  createRemoteMcpConfig,
  evaluateMcpRequestAuth,
  type McpAuthEvaluation,
  type McpDeploymentMode,
  type McpHealthPayload,
  type McpToolScope,
  type RemoteMcpGatewayConfig,
} from '../utils/remoteMcpDeploymentConfig';
