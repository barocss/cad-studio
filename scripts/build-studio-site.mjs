#!/usr/bin/env node
/**
 * Standalone static hosting builder for `barocss/cad-studio`.
 *
 * Assembles a single static deployment directory (`dist-site/`) suitable for GitHub Pages,
 * Cloudflare Pages, or Vercel:
 *   /         -> apps/cad-studio   (Flagship CAD Studio + Quick-Fit ?embed=1)
 *   /review/  -> apps/cad-viewer   (BaroCSS Review static bundle)
 *   /casual/  -> apps/casual-studio (Guided parametric studio)
 *
 * Usage:
 *   node scripts/build-studio-site.mjs [--out dist-site] [--base /] [--cname studio.barocss.com] [--skip-build]
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const STATIC_HEADERS = `# Static hosting security & caching headers (Cloudflare Pages / Netlify)
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: frame-ancestors 'self' https://barocss.dev https://*.barocss.dev https://barocss.com https://*.barocss.com https://*.pages.dev https://*.vercel.app http://127.0.0.1:* http://localhost:*
  Cross-Origin-Resource-Policy: cross-origin

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/casual/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;

function normalizeSiteBase(rawBase) {
  if (!rawBase || rawBase.trim() === '/') return '/';
  return `/${rawBase.trim().replace(/^\/+|\/+$/g, '')}/`;
}

function runCommand(repoRoot, cmd, args, env = {}) {
  const res = spawnSync(cmd, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

export function buildStudioSite({
  rootDir = ROOT,
  outDir = 'dist-site',
  base = process.env.SITE_BASE || '/',
  cname = process.env.SITE_CNAME || '',
  skipBuild = false,
} = {}) {
  const absOut = resolve(rootDir, outDir);
  const siteBase = normalizeSiteBase(base);
  const cleanCname = cname.trim();

  if (!skipBuild) {
    runCommand(rootDir, 'pnpm', ['--filter', '@barocss/cad-studio-app', 'exec', 'vite', 'build'], {
      VITE_BASE: siteBase,
    });
    runCommand(rootDir, 'pnpm', ['--filter', '@barocss/cad-viewer-app', 'build']);
    runCommand(rootDir, 'pnpm', ['--filter', '@barocss/casual-studio-app', 'exec', 'vite', 'build', '--base', `${siteBase}casual/`]);
  }

  const studioDist = resolve(rootDir, 'apps/cad-studio/dist');
  const viewerDist = resolve(rootDir, 'apps/cad-viewer/dist');
  const casualDist = resolve(rootDir, 'apps/casual-studio/dist');

  for (const [label, dir] of [
    ['cad-studio', studioDist],
    ['cad-viewer', viewerDist],
    ['casual-studio', casualDist],
  ]) {
    if (!existsSync(dir)) {
      throw new Error(`Missing ${label} build output at ${dir}`);
    }
  }

  rmSync(absOut, { recursive: true, force: true });
  mkdirSync(absOut, { recursive: true });

  cpSync(studioDist, absOut, { recursive: true });
  cpSync(viewerDist, resolve(absOut, 'review'), { recursive: true });
  cpSync(casualDist, resolve(absOut, 'casual'), { recursive: true });

  writeFileSync(resolve(absOut, '_headers'), STATIC_HEADERS, 'utf8');
  writeFileSync(resolve(absOut, '.nojekyll'), '', 'utf8');
  if (cleanCname) {
    writeFileSync(resolve(absOut, 'CNAME'), `${cleanCname}\n`, 'utf8');
  }

  return {
    outDir: absOut,
    siteBase,
    cname: cleanCname || null,
    routes: {
      studio: siteBase,
      review: `${siteBase}review/`,
      casual: `${siteBase}casual/`,
    },
  };
}

function main() {
  const args = process.argv.slice(2);
  const readFlag = (flag) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : undefined;
  };
  const receipt = buildStudioSite({
    rootDir: ROOT,
    outDir: readFlag('--out') ?? 'dist-site',
    base: readFlag('--base') ?? (process.env.SITE_BASE || '/'),
    cname: readFlag('--cname') ?? (process.env.SITE_CNAME || ''),
    skipBuild: args.includes('--skip-build'),
  });
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ status: 'OK', ...receipt }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
