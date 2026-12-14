import { defineConfig, type Connect, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { connect } from 'node:net';
import { basename, dirname, join, relative, resolve } from 'node:path';
import type { ServerResponse } from 'node:http';
import { createWriteCoalescer, fileStampOf, isWatchedFileEvent, LIVE_WATCH_DEFAULTS, shouldEmitStamp, type WriteCoalescer } from './src/storage/liveFileWatch.ts';
import {
  isAllowedLoopbackMcpRequest,
  MCP_LIVE_MAX_DOC_BYTES,
  MCP_LIVE_MAX_SELECTION_BYTES,
  PayloadTooLargeError,
  readBoundedReqBody,
  writeAtomicFileSafeSync,
} from './src/app/mcpBridgeSecurity.ts';

const repo = resolve(import.meta.dirname, '../..');
// The chat server (`pnpm chat`, scripts/chat-server.mjs) runs the claude CLI for the chat panel.
// The Host is kept (no changeOrigin): the chat server accepts only requests whose Origin or Host is the studio's.
const chatPort = Number(process.env.CAD_STUDIO_CHAT_PORT ?? 52021);
const chat = { target: `http://127.0.0.1:${chatPort}`, changeOrigin: false };

// Without the chat server the proxy answers 502, which the browser logs as an error each time the chat
// panel asks: the dev server answers the status request itself when nothing listens there.
const listening = () => new Promise<boolean>(done => {
  const socket = connect(chatPort, '127.0.0.1'), end = (up: boolean) => { socket.destroy(); done(up); };
  socket.once('connect', () => end(true)); socket.once('error', () => end(false)); socket.setTimeout(500, () => end(false));
});
// (So too the team libraries' list, LIB4: none without the chat server.)
const chatOff: Connect.NextHandleFunction = (req, res, next) => {
  const path = req.url?.split('?')[0];
  if (path !== '/api/chat/status' && !(path === '/api/chat/libraries' && req.method === 'GET')) return next();
  void listening().then(up => {
    if (up) return next();
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(path === '/api/chat/status' ? { enabled: false } : { libraries: [], note: 'No chat server: no team libraries.' }));
  });
};
const chatStatusOff: Plugin = { name: 'cad-studio-chat-status-off', configureServer: s => { s.middlewares.use(chatOff); }, configurePreviewServer: s => { s.middlewares.use(chatOff); } };

// Bi-Directional Live MCP Document Bridge: when `CAD_STUDIO_MCP_DOC=<abs-path.bcad>` is set,
// streams atomic `.bcad` saves from `barocss-cad mcp --doc <path>` into CAD Studio over SSE (< 50 ms)
// AND accepts manual `.bcad` write-backs + 3D viewport selection sync (`/api/mcp-live-selection`).
const mcpDocPath = process.env.CAD_STUDIO_MCP_DOC ? resolve(process.env.CAD_STUDIO_MCP_DOC) : null;
const mcpSelectionSidecarPath = mcpDocPath ? join(dirname(mcpDocPath), '.barocss-selection.json') : null;
let mcpLatestSelection: Record<string, unknown> | null = (() => {
  if (!mcpSelectionSidecarPath || !existsSync(mcpSelectionSidecarPath)) return null;
  try { return JSON.parse(readFileSync(mcpSelectionSidecarPath, 'utf8')) as Record<string, unknown>; } catch { return null; }
})();
const mcpSseClients = new Set<ServerResponse>();
let mcpWatcher: FSWatcher | null = null;
let mcpLastBroadcastStamp: string | null = null;
let mcpWatchCoalescer: WriteCoalescer | null = null;
let mcpRearmTimer: ReturnType<typeof setTimeout> | null = null;
const MCP_WATCH_REARM_MS = 250;

function readMcpStatus() {
  if (!mcpDocPath) {
    return { active: false, ready: false, bidirectional: false, sse: false, fileName: null, stamp: null, selectionUpdatedAt: null };
  }
  const fileName = basename(mcpDocPath);
  let st: ReturnType<typeof statSync> | null = null;
  try { st = statSync(mcpDocPath); } catch { st = null; }
  const selectionUpdatedAt = typeof mcpLatestSelection?.updatedAt === 'string' ? mcpLatestSelection.updatedAt : null;
  if (!st) {
    return { active: true, ready: false, bidirectional: true, sse: true, fileName, stamp: null, selectionUpdatedAt };
  }
  return {
    active: true,
    ready: true,
    bidirectional: true,
    sse: true,
    fileName,
    mtimeMs: st.mtimeMs,
    sizeBytes: st.size,
    stamp: `${Math.round(st.mtimeMs)}:${st.size}`,
    selectionUpdatedAt,
  };
}

function broadcastMcpSse(event: string, payload: unknown): void {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of mcpSseClients) {
    if (client.destroyed || client.writableEnded) {
      mcpSseClients.delete(client);
      continue;
    }
    client.write(frame);
  }
}

function statMcpDocStamp(): string | null {
  if (!mcpDocPath) return null;
  try { return fileStampOf(statSync(mcpDocPath)); } catch { return null; }
}

// Parent-directory watch (survives atomic save-via-rename, which replaces the file inode) filtered to the
// exact document name, with bursts coalesced into one SSE `doc-updated` (trailing quiet window capped by a
// max wait) and de-duplicated by `mtime:size` stamp so metadata churn and Studio write-backs never echo.
function ensureMcpWatcher(): void {
  if (!mcpDocPath || mcpWatcher) return;
  const watchDir = dirname(mcpDocPath);
  const targetBase = basename(mcpDocPath);
  try {
    mkdirSync(watchDir, { recursive: true });
    if (mcpLastBroadcastStamp === null) mcpLastBroadcastStamp = readMcpStatus().stamp;
    mcpWatchCoalescer ??= createWriteCoalescer(() => {
      if (!shouldEmitStamp(statMcpDocStamp(), mcpLastBroadcastStamp)) return;
      const next = readMcpStatus();
      mcpLastBroadcastStamp = next.stamp;
      broadcastMcpSse('doc-updated', next);
    }, LIVE_WATCH_DEFAULTS);
    mcpWatcher = watch(watchDir, { persistent: false }, (_eventType, filename) => {
      if (!isWatchedFileEvent(targetBase, filename === null ? null : String(filename))) return;
      mcpWatchCoalescer?.notify();
    });
    // The folder itself can vanish or be replaced (git checkout, agent recreating the workspace): drop the
    // dead handle and re-arm instead of letting an unhandled 'error' event crash the dev server.
    mcpWatcher.on('error', () => {
      mcpWatcher?.close();
      mcpWatcher = null;
      if (mcpRearmTimer) clearTimeout(mcpRearmTimer);
      mcpRearmTimer = setTimeout(() => { mcpRearmTimer = null; ensureMcpWatcher(); mcpWatchCoalescer?.notify(); }, MCP_WATCH_REARM_MS);
    });
  } catch {
    mcpWatcher = null;
  }
}

const mcpLiveMiddleware: Connect.NextHandleFunction = (req, res, next) => {
  const path = req.url?.split('?')[0];
  if (
    path !== '/api/mcp-live-doc/status' &&
    path !== '/api/mcp-live-doc/stream' &&
    path !== '/api/mcp-live-doc' &&
    path !== '/api/mcp-live-selection'
  ) {
    return next();
  }
  if (!isAllowedLoopbackMcpRequest({ host: req.headers.host, origin: req.headers.origin })) {
    res.statusCode = 403;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'Forbidden: MCP live bridge requires loopback Host and Origin.' }));
    return;
  }
  const method = (req.method ?? 'GET').toUpperCase();
  res.setHeader('cache-control', 'no-store');

  if (path === '/api/mcp-live-doc/status' && method === 'GET') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(readMcpStatus()));
    return;
  }

  if (path === '/api/mcp-live-selection') {
    if (method === 'GET') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, active: Boolean(mcpDocPath), selection: mcpLatestSelection }));
      return;
    }
    if (method === 'POST') {
      void readBoundedReqBody(req, MCP_LIVE_MAX_SELECTION_BYTES).then(buf => {
        try {
          const parsed = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
          mcpLatestSelection = {
            fileName: typeof parsed.fileName === 'string' ? parsed.fileName : (mcpDocPath ? basename(mcpDocPath) : null),
            bodies: Array.isArray(parsed.bodies) ? parsed.bodies : [],
            faces: Array.isArray(parsed.faces) ? parsed.faces : [],
            edges: Array.isArray(parsed.edges) ? parsed.edges : [],
            instances: Array.isArray(parsed.instances) ? parsed.instances : [],
            direct: Array.isArray(parsed.direct) ? parsed.direct : [],
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          };
          if (mcpSelectionSidecarPath) {
            writeAtomicFileSafeSync(mcpSelectionSidecarPath, `${JSON.stringify(mcpLatestSelection, null, 2)}\n`);
          }
          broadcastMcpSse('selection-updated', mcpLatestSelection);
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ ok: true, selection: mcpLatestSelection }));
        } catch {
          res.statusCode = 400;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Invalid selection JSON.' }));
        }
      }).catch(err => {
        res.statusCode = err instanceof PayloadTooLargeError ? 413 : 400;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Request error.' }));
      });
      return;
    }
  }

  if (!mcpDocPath) {
    res.statusCode = 404;
    res.end('MCP live doc bridge is not configured.');
    return;
  }

  if (path === '/api/mcp-live-doc/stream' && method === 'GET') {
    ensureMcpWatcher();
    res.statusCode = 200;
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-store, must-revalidate');
    res.setHeader('connection', 'keep-alive');
    res.flushHeaders?.();
    mcpSseClients.add(res);
    res.write(`event: status\ndata: ${JSON.stringify(readMcpStatus())}\n\n`);
    if (mcpLatestSelection) {
      res.write(`event: selection-updated\ndata: ${JSON.stringify(mcpLatestSelection)}\n\n`);
    }
    req.on('close', () => { mcpSseClients.delete(res); });
    return;
  }

  if (path === '/api/mcp-live-doc' && method === 'POST') {
    void readBoundedReqBody(req, MCP_LIVE_MAX_DOC_BYTES).then(buf => {
      if (!buf.length) {
        res.statusCode = 400;
        res.end('Empty .bcad document payload.');
        return;
      }
      try {
        writeAtomicFileSafeSync(mcpDocPath, buf);
        const status = readMcpStatus();
        mcpLastBroadcastStamp = status.stamp;
        broadcastMcpSse('doc-updated', status);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ ok: true, ...status }));
      } catch {
        res.statusCode = 500;
        res.end('Failed to save MCP document.');
      }
    }).catch(err => {
      res.statusCode = err instanceof PayloadTooLargeError ? 413 : 400;
      res.end(err instanceof Error ? err.message : 'Request error.');
    });
    return;
  }

  const fileName = basename(mcpDocPath);
  let st: ReturnType<typeof statSync> | null = null;
  try { st = statSync(mcpDocPath); } catch { st = null; }
  if (!st) {
    res.statusCode = 404;
    res.end('Waiting for MCP document to be written.');
    return;
  }
  try {
    const bytes = readFileSync(mcpDocPath);
    res.setHeader('content-type', 'application/octet-stream');
    res.setHeader('x-mcp-filename', encodeURIComponent(fileName));
    res.setHeader('x-mcp-stamp', `${Math.round(st.mtimeMs)}:${st.size}`);
    res.end(bytes);
  } catch {
    res.statusCode = 500;
    res.end('Failed to read MCP document.');
  }
};
const mcpLiveBridge: Plugin = {
  name: 'cad-studio-mcp-live-bridge',
  configureServer: s => {
    ensureMcpWatcher();
    s.middlewares.use(mcpLiveMiddleware);
  },
  configurePreviewServer: s => {
    ensureMcpWatcher();
    s.middlewares.use(mcpLiveMiddleware);
  },
};

// Workspace CAD library packages declare `"sideEffects": false` in their package.json manifests,
// allowing Rolldown/Vite to tree-shake unused kernel, physics, drawing, and chat-tool exports out of
// both the main bundle and every worker bundle.
const workspaceTreeshake = true;

const CODE_SPLIT_GROUPS = [
  { name: 'vendor-react', test: /node_modules\/(?:react|react-dom|scheduler)\//, priority: 40, includeDependenciesRecursively: false },
  { name: 'vendor-radix', test: /node_modules\/(?:@radix-ui|cmdk|react-resizable-panels|react-remove-scroll|use-sidecar|aria-hidden|floating-ui)\//, priority: 35, includeDependenciesRecursively: false },
  // Do NOT force `ai`/`@ai-sdk`/`swr` into a separate `vendor-ai` split group with `includeDependenciesRecursively: false`:
  // Rolldown emits a circular CJS helper init (`TypeError: te is not a function`) when `ChatPanel` lazy-loads it (#191).
  // Letting `ChatPanel` own its lazy AI SDK chunk keeps 0 KB in cold-boot with zero circular chunk init.
  { name: 'cad-kernel', test: /(?:packages\/barocss-cad\/|node_modules\/@barocss\/cad\/)/, priority: 26, includeDependenciesRecursively: false },
  { name: 'vendor-icons', test: /node_modules\/lucide-react\//, priority: 25, includeDependenciesRecursively: false },
  { name: 'cad-projection', test: /(?:packages\/barocss-cad-projection\/|node_modules\/@barocss\/cad-projection\/)/, priority: 24, includeDependenciesRecursively: false },
  { name: 'cad-cae', test: /(?:packages\/barocss-cad-cae\/|node_modules\/@barocss\/cad-cae\/)/, priority: 23, includeDependenciesRecursively: false },
  { name: 'cad-domains', test: /(?:packages\/barocss-(?:cad-frames|cad-sheet|cad-parts|physics|cad-interop)\/|node_modules\/@barocss\/(?:cad-frames|cad-sheet|cad-parts|physics|cad-interop)\/)/, priority: 22, includeDependenciesRecursively: false },
  { name: 'vendor-zod', test: /node_modules\/zod\//, priority: 20, includeDependenciesRecursively: false },
  // Keep lightweight WebGPU viewport viewer separate from the multi-MB compute/multiphysics/render barrel
  // and from the core `@barocss/cad` B-Rep kernel chunk.
  { name: 'cad-gpu-viewer', test: /(?:packages\/barocss-gpu\/(?:src|dist)\/viewer\/|node_modules\/@barocss\/gpu\/dist\/viewer\/)/, priority: 19, includeDependenciesRecursively: false },
  { name: 'cad-gpu-compute', test: /(?:packages\/barocss-gpu\/|node_modules\/@barocss\/gpu\/)/, priority: 17, includeDependenciesRecursively: false },
];

const EAGER_PRELOAD_ALLOWLIST = /^(?:assets\/)?(?:main|index|vendor-react|vendor-radix|vendor-icons|cad-gpu-viewer|rolldown-runtime)-/;

// Share one unified Rolldown module graph between the main bundle and `engine.worker.ts` in production builds.
// Without this, Vite runs a second isolated worker build that bundles a duplicate 7.1 MB (2.2 MB gzipped)
// copy of `@barocss/cad` (`requirementEvidence-*.js`), doubling cold-boot JS transfer over the wire.
const ENGINE_WORKER_ENTRY = resolve(repo, 'packages/barocss-cad-worker/src/engine.worker.ts');
const guardVitePreloadForWorkers = (code: string): string => {
  if (!code.includes('modulepreload')) return code;
  let next = code;
  if (next.includes('getElementsByTagName')) {
    next = next.replace(
      /if\s*\(\s*([A-Za-z_$][\w$]*)\s*&&\s*\1\.length\s*>\s*0\s*\)\s*\{\s*(let|const|var)\s+([A-Za-z_$][\w$]*)\s*=\s*document\.getElementsByTagName\(/g,
      'if(typeof document!=="undefined"&&$1&&$1.length>0){$2 $3=document.getElementsByTagName(',
    );
  }
  if (next.includes('vite:preloadError') && next.includes('window.dispatchEvent(')) {
    next = next.replace(
      /window\.dispatchEvent\(/g,
      'typeof window!=="undefined"&&window.dispatchEvent(',
    );
  }
  return next;
};

const sharedEngineWorkerPlugin: Plugin = {
  name: 'cad-studio-shared-engine-worker',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('barocss-cad-worker') || !code.includes('./engine.worker.ts')) return null;
    const replaced = code.replace(
      /new\s+Worker\(\s*new\s+URL\(\s*['"]\.\/engine\.worker\.ts['"]\s*,\s*import\.meta\.url\s*\)\s*,\s*\{\s*type:\s*['"]module['"]\s*\}\s*\)/g,
      '(() => { const u = new URL(/* @vite-ignore */ "./engine-worker.js", import.meta.url); return new Worker(u, { type: "module" }); })()',
    );
    return replaced === code ? null : { code: replaced, map: null };
  },
  // Vite shares `__vitePreload` across main & `engine-worker` chunks; guard DOM `<link>` preloading
  // and `window.dispatchEvent` in `renderChunk` (so chunk content hashes always bust stale caches!)
  // plus `generateBundle` fallback so dynamic `import()` inside the Web Worker never throws
  // `document is not defined` (#169).
  renderChunk(code) {
    const next = guardVitePreloadForWorkers(code);
    return next === code ? null : { code: next, map: null };
  },
  generateBundle(_options, bundle) {
    for (const output of Object.values(bundle)) {
      if (output.type !== 'chunk') continue;
      output.code = guardVitePreloadForWorkers(output.code);
    }
  },
};

function collectDistPrecacheUrls(distDir: string): string[] {
  const urls: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const rel = relative(distDir, full).replace(/\\/g, '/');
      if (rel === 'sw.js' || rel === 'precache-manifest.json' || rel.endsWith('.map')) continue;
      urls.push(`./${rel}`);
    }
  };
  if (existsSync(distDir)) walk(distDir);
  urls.sort();
  return urls;
}

const offlinePwaPrecachePlugin: Plugin = {
  name: 'cad-studio-offline-pwa-precache',
  apply: 'build',
  closeBundle() {
    const distDir = resolve(import.meta.dirname, 'dist');
    if (!existsSync(distDir)) return;
    const urls = collectDistPrecacheUrls(distDir);
    const version = createHash('sha256').update(urls.join('\n')).digest('hex').slice(0, 12);
    const manifest = {
      version,
      urls,
    };
    writeFileSync(join(distDir, 'precache-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  },
};

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  // (G12b: Tailwind v4 for the shadcn/ui components; `@/` is src/, as components.json has it.)
  plugins: [sharedEngineWorkerPlugin, tailwindcss(), chatStatusOff, mcpLiveBridge, offlinePwaPrecachePlugin],
  // Linked workspace dependencies must share the app's React dispatcher.
  resolve: { alias: [{ find: /^@\//, replacement: resolve(import.meta.dirname, 'src') + '/' }], dedupe: ['react', 'react-dom'] },
  worker: { format: 'es', rolldownOptions: { treeshake: workspaceTreeshake } },
  server: { host: '127.0.0.1', port: 52020, strictPort: true, fs: { allow: [repo] }, proxy: { '/api/chat': chat } },
  preview: { proxy: { '/api/chat': chat } },
  build: {
    target: 'es2022', outDir: 'dist',
    chunkSizeWarningLimit: 1200,
    modulePreload: {
      polyfill: true,
      resolveDependencies: (filename, deps, { hostType }) => (
        hostType === 'html'
          ? deps.filter(dep => EAGER_PRELOAD_ALLOWLIST.test(dep))
          : filename.includes('engine-worker')
            ? []
            : deps
      ),
    },
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        'engine-worker': ENGINE_WORKER_ENTRY,
      },
      treeshake: workspaceTreeshake,
      output: {
        entryFileNames: chunk => (chunk.name === 'engine-worker' ? 'assets/engine-worker.js' : 'assets/[name]-[hash].js'),
        codeSplitting: {
          minSize: 24_000,
          groups: CODE_SPLIT_GROUPS,
        },
      },
      onwarn(warning, defaultHandler) {
        // Suppress harmless third-party React Server Components `"use client"` directives from Radix/SWR in client bundles.
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && /use client/i.test(warning.message)) return;
        defaultHandler(warning);
      },
    },
  },
});
