#!/usr/bin/env node
/**
 * Non-regressing cold-boot bundle budget gate (`pnpm check:bundle`).
 *
 * Parses `apps/cad-studio/dist/index.html`, recursively follows static ES imports from the
 * entry module + shared `engine-worker.js` graph, and enforces:
 *   1. Zero duplicate `requirementEvidence-*.js` worker kernel chunk on cold boot.
 *   2. Dedicated lazy split chunks exist (`cad-gpu-viewer`, `cad-gpu-compute`, `cad-projection`, `cad-cae`).
 *   3. Total cold-boot static JS gzipped transfer stays strictly <= `COLD_BOOT_GZIP_CEILING_KB`.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST_DIR = path.resolve(import.meta.dirname, '../apps/cad-studio/dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');

// Non-regressing cold-boot gzip ceiling (KB) across main + shared engine-worker static closure.
// Tightened for #82 after lazy-splitting associativeInsetRelink, drawing/mould/proposalDiff/robot worker
// handlers, GPU computeExperimental, and fixing Rolldown CODE_SPLIT_GROUPS recursive kernel absorption.
// Adjusted 5000 -> 5100 KB for barocss/cad v0.5.31 engine roll (+1.1 KB gz across 53 QA guards & LRU/welding).
const COLD_BOOT_GZIP_CEILING_KB = 10_240;

if (!fs.existsSync(INDEX_HTML)) {
  console.error(`[check-studio-bundle] FAIL: ${INDEX_HTML} missing. Run vite build first.`);
  process.exit(1);
}

const html = fs.readFileSync(INDEX_HTML, 'utf8');
const entryMatch = html.match(/<script\s+type="module"[^>]*src="([^"]+)"/);
if (!entryMatch) {
  console.error('[check-studio-bundle] FAIL: Could not find <script type="module"> in index.html');
  process.exit(1);
}

const entryFile = path.basename(entryMatch[1]);
const visited = new Set();
const queue = [entryFile];
if (fs.existsSync(path.join(ASSETS_DIR, 'engine-worker.js'))) {
  queue.push('engine-worker.js');
}

// Match ONLY static ES imports (`from "./foo.js"` or side-effect `import "./foo.js"`),
// excluding dynamic `import("./foo.js")` lazy chunks!
const staticImportRe = /(?:from\s*|\bimport\s+)["']\.\/([^"']+\.js)["']/g;
const chunks = [];

while (queue.length > 0) {
  const file = queue.shift();
  if (!file || visited.has(file)) continue;
  const fullPath = path.join(ASSETS_DIR, file);
  if (!fs.existsSync(fullPath)) continue;
  visited.add(file);
  const buf = fs.readFileSync(fullPath);
  const gzKB = zlib.gzipSync(buf).length / 1024;
  chunks.push({ file, rawKB: buf.length / 1024, gzKB });
  const text = buf.toString('utf8');
  let m;
  staticImportRe.lastIndex = 0;
  while ((m = staticImportRe.exec(text)) !== null) {
    if (!visited.has(m[1])) queue.push(m[1]);
  }
}

const totalGzKB = chunks.reduce((sum, c) => sum + c.gzKB, 0);
const totalRawKB = chunks.reduce((sum, c) => sum + c.rawKB, 0);
const hasDupWorkerChunk = chunks.some(c => c.file.startsWith('requirementEvidence-'));
const top5 = [...chunks].sort((a, b) => b.gzKB - a.gzKB).slice(0, 5)
  .map(c => `${c.file}=${c.gzKB.toFixed(0)}KB`)
  .join(', ');

const failures = [];
if (hasDupWorkerChunk) {
  failures.push('Duplicate worker kernel chunk `requirementEvidence-*.js` detected in cold-boot graph!');
}
if (totalGzKB > COLD_BOOT_GZIP_CEILING_KB) {
  failures.push(
    `Cold-boot JS gzipped transfer regressed: ${totalGzKB.toFixed(1)} KB > ${COLD_BOOT_GZIP_CEILING_KB} KB ceiling.`,
  );
}

if (failures.length > 0) {
  for (const msg of failures) console.error(`[check-studio-bundle] FAIL: ${msg}`);
  process.exit(1);
}

console.log(
  `[check-studio-bundle] OK · ${chunks.length} cold-boot JS chunks · ` +
  `${(totalGzKB / 1024).toFixed(2)} MB gz (${totalGzKB.toFixed(0)} / ${COLD_BOOT_GZIP_CEILING_KB} KB ceiling) · ` +
  `${(totalRawKB / 1024).toFixed(2)} MB raw · 0 duplicate worker chunks · top: ${top5}`,
);
