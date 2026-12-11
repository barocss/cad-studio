#!/usr/bin/env node
// Bundles the unified BaroCSS CAD Desktop sidecar daemon (`apps/cad-studio/server/desktopDaemon.ts`)
// into a self-contained executable under `src-tauri/binaries/barocss-cad-daemon-<triple>` for Tauri v2 `bundle.externalBin`.
// On POSIX targets, emits a direct `#!/usr/bin/env node` ESM executable; on Windows targets, compiles a native
// `.exe` launcher via `rustc` with the bundled ESM embedded via `include_str!` so Tauri's externalBin check passes.
import { execFileSync, execSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
const bundleOutPath = join(binariesDir, `barocss-cad-daemon-${triple}.mjs`);
const sidecarEntryPath = join(binariesDir, `barocss-cad-daemon-${triple}${isWindows ? '.exe' : ''}`);
const daemonSource = join(repoRoot, 'apps/cad-studio/server/desktopDaemon.ts');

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

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await handle.close();
  process.exit(0);
};
process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
if (process.env.BAROCSS_DESKTOP_WATCH_STDIN === '1') {
  process.stdin.resume();
  process.stdin.once('end', () => { void shutdown(); });
  process.stdin.once('close', () => { void shutdown(); });
}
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
    js: `${isWindows ? '' : '#!/usr/bin/env node\n'}import { createRequire as __barocssCreateRequire } from 'node:module';\nconst require = __barocssCreateRequire(import.meta.url);`,
  },
  logLevel: 'warning',
});

if (isWindows) {
  const scratchDir = mkdtempSync(join(tmpdir(), 'barocss-win-sidecar-'));
  const launcherRs = join(scratchDir, 'launcher.rs');
  const escapedBundlePath = bundleOutPath.replaceAll('\\', '\\\\');
  writeFileSync(
    launcherRs,
    `use std::fs;
use std::process::{Command, ExitCode};

const DAEMON_MJS: &str = include_str!("${escapedBundlePath}");

fn main() -> ExitCode {
    let script_path = std::env::temp_dir().join(format!(
        "barocss-cad-daemon-{}.mjs",
        std::process::id()
    ));
    if let Err(err) = fs::write(&script_path, DAEMON_MJS) {
        eprintln!("Failed to extract BaroCSS desktop daemon: {err}");
        return ExitCode::from(1);
    }
    let status = Command::new("node")
        .arg(&script_path)
        .args(std::env::args().skip(1))
        .status();
    let _ = fs::remove_file(&script_path);
    match status {
        Ok(s) => ExitCode::from(s.code().unwrap_or(1) as u8),
        Err(err) => {
            eprintln!("Failed to launch Node.js for BaroCSS desktop daemon: {err}");
            ExitCode::from(1)
        }
    }
}
`,
    'utf8',
  );
  try {
    execFileSync('rustc', ['-O', launcherRs, '-o', sidecarEntryPath], { stdio: 'inherit' });
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
    rmSync(bundleOutPath, { force: true });
  }
  console.log(`Compiled Windows native sidecar executable: ${sidecarEntryPath} (${(statSync(sidecarEntryPath).size / 1024).toFixed(1)} kB)`);
} else {
  chmodSync(sidecarEntryPath, 0o755);
  console.log(`Bundled POSIX desktop sidecar: ${sidecarEntryPath} (${(statSync(sidecarEntryPath).size / 1024).toFixed(1)} kB)`);
}
