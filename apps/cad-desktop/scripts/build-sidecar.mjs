#!/usr/bin/env node
// Bundles the unified BaroCSS CAD Desktop sidecar daemon (`apps/cad-studio/server/desktopDaemon.ts`)
// into a self-contained ESM bundle + Tauri v2 `bundle.externalBin` launcher under `src-tauri/binaries/`.
import { execSync } from 'node:child_process';
import { chmodSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const desktopRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(desktopRoot, '../..');
const binariesDir = join(desktopRoot, 'src-tauri/binaries');
mkdirSync(binariesDir, { recursive: true });

function detectTargetTriple() {
  if (process.env.TAURI_ENV_TARGET_TRIPLE) return process.env.TAURI_ENV_TARGET_TRIPLE;
  try {
    const out = execSync('rustc -vV', { encoding: 'utf8' });
    const match = out.match(/^host:\s*(.+)$/m);
    if (match?.[1]) return match[1].trim();
  } catch {
    // Fallback when rustc is not installed on CI web-only builders.
  }
  const archMap = { arm64: 'aarch64', x64: 'x86_64' };
  const arch = archMap[process.arch] ?? process.arch;
  if (process.platform === 'darwin') return `${arch}-apple-darwin`;
  if (process.platform === 'win32') return `${arch}-pc-windows-msvc`;
  return `${arch}-unknown-linux-gnu`;
}

const triple = detectTargetTriple();
const isWindows = triple.includes('windows') || process.platform === 'win32';
const bundleFileName = `barocss-cad-daemon-${triple}.mjs`;
const bundleOutPath = join(binariesDir, bundleFileName);
const sidecarEntryPath = join(binariesDir, `barocss-cad-daemon-${triple}${isWindows ? '.exe' : ''}`);
const daemonSource = join(repoRoot, 'apps/cad-studio/server/desktopDaemon.ts');

const entryBanner = `#!/usr/bin/env node\n`;
const virtualEntry = `
import { startDesktopDaemon } from ${JSON.stringify(daemonSource)};

const port = Number(process.env.BAROCSS_DESKTOP_DAEMON_PORT ?? 52023);
const host = process.env.BAROCSS_DESKTOP_DAEMON_HOST ?? '127.0.0.1';
const dataDir = process.env.BAROCSS_DESKTOP_DATA_DIR || undefined;

const handle = await startDesktopDaemon({ host, port, dataDir });
console.log(JSON.stringify({
  ok: true,
  url: handle.url,
  mcpUrl: \`\${handle.url}/mcp\`,
  cloudApiUrl: \`\${handle.url}/api/v1\`,
  discoveryPath: handle.discoveryPath,
}));

const shutdown = async () => {
  await handle.close();
  process.exit(0);
};
process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
`;

await build({
  stdin: {
    contents: virtualEntry,
    resolveDir: join(repoRoot, 'apps/cad-studio'),
    sourcefile: 'desktop-sidecar-entry.ts',
    loader: 'ts',
  },
  outfile: isWindows ? bundleOutPath : sidecarEntryPath,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  banner: {
    js: `${entryBanner}import { createRequire as __barocssCreateRequire } from 'node:module';\nconst require = __barocssCreateRequire(import.meta.url);`,
  },
  logLevel: 'warning',
});

if (isWindows) {
  writeFileSync(
    `${sidecarEntryPath}.cmd`,
    `@echo off\r\nnode "%~dp0${bundleFileName}" %*\r\n`,
    'utf8',
  );
  console.log(`Bundled Windows desktop sidecar: ${bundleOutPath} (${(statSync(bundleOutPath).size / 1024).toFixed(1)} kB)`);
} else {
  chmodSync(sidecarEntryPath, 0o755);
  console.log(`Bundled POSIX desktop sidecar: ${sidecarEntryPath} (${(statSync(sidecarEntryPath).size / 1024).toFixed(1)} kB)`);
}
