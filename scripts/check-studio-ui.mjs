#!/usr/bin/env node
/**
 * BaroCSS Studio UI Design System Guard & Strict Migration Ratchet (`Precision Graphite & Cobalt`).
 *
 * Enforces:
 *   1. All core `@barocss/studio-ui` primitives (including `checkbox.tsx`, `slider.tsx`, `switch.tsx`, `textarea.tsx`) exist.
 *   2. `apps/cad-studio/src/tailwind.css` & `apps/cad-viewer/tailwind.css` import `@barocss/studio-ui/tokens.css`.
 *   3. Zero legacy mustard-amber hex regressions in `apps/cad-studio/src/**\/*.css`.
 *   4. Strict non-regressing ratchet ceilings across `apps/cad-studio/src` and `apps/cad-viewer/src`:
 *      - `raw <select>` = 0
 *      - `raw <textarea>` = 0
 *      - `raw <button>`, `raw <input>`, `raw <details>`, and inline `style={{}}` never regress above baseline ceilings.
 *   5. Prints per-file telemetry (`--verbose` prints top raw-control offenders to guide incremental migration).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const errors = [];

const requiredFiles = Object.freeze([
  'packages/barocss-studio-ui/src/tokens.css',
  'packages/barocss-studio-ui/src/inspector.tsx',
  'packages/barocss-studio-ui/src/fields.tsx',
  'packages/barocss-studio-ui/src/panel.tsx',
  'packages/barocss-studio-ui/src/kpi.tsx',
  'packages/barocss-studio-ui/src/select.tsx',
  'packages/barocss-studio-ui/src/popover.tsx',
  'packages/barocss-studio-ui/src/textarea.tsx',
  'packages/barocss-studio-ui/src/checkbox.tsx',
  'packages/barocss-studio-ui/src/slider.tsx',
  'packages/barocss-studio-ui/src/switch.tsx',
  'packages/barocss-studio-ui/src/unit-input.tsx',
  'packages/barocss-studio-ui/src/kbd.tsx',
  'packages/barocss-studio-ui/src/search-input.tsx',
  'packages/barocss-studio-ui/src/empty-state.tsx',
  'packages/barocss-studio-ui/src/status-pill.tsx',
  'packages/barocss-studio-ui/src/vec3-input.tsx',
  'packages/barocss-studio-ui/src/tree-row.tsx',
  'packages/barocss-studio-ui/src/color-swatch-grid.tsx',
  'packages/barocss-studio-ui/src/floating-bar.tsx',
  'packages/barocss-studio-ui/DESIGN_SYSTEM.md',
  'apps/cad-studio/src/tailwind.css',
  'apps/cad-viewer/tailwind.css',
]);

for (const rel of requiredFiles) {
  if (!existsSync(join(root, rel))) {
    errors.push(`Missing required design-system file: ${rel}`);
  }
}

for (const rel of ['apps/cad-studio/src/tailwind.css', 'apps/cad-viewer/tailwind.css']) {
  const fullPath = join(root, rel);
  if (existsSync(fullPath)) {
    const css = readFileSync(fullPath, 'utf8');
    if (!css.includes('@barocss/studio-ui/tokens.css')) {
      errors.push(`${rel} must import "@barocss/studio-ui/tokens.css"`);
    }
  }
}

function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, exts, out);
    else if (exts.some(ext => entry.endsWith(ext))) out.push(full);
  }
  return out;
}

const FORBIDDEN_LEGACY_AMBER = Object.freeze([
  /#e8c25a\b/i,
  /#f3d98f\b/i,
  /#b9a57c\b/i,
  /rgba\(\s*232\s*,\s*194\s*,\s*90\b/i,
]);

const cssFiles = walk(join(root, 'apps/cad-studio/src'), ['.css']);
for (const file of cssFiles) {
  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    for (const pattern of FORBIDDEN_LEGACY_AMBER) {
      if (pattern.test(line)) {
        errors.push(`Legacy amber token regression in ${relative(root, file)}:${idx + 1}: ${line.trim()}`);
      }
    }
  });
}

function scanApp(relDir) {
  const files = walk(join(root, relDir), ['.tsx']).filter(f => !f.includes('/components/ui/'));
  const totals = { files: files.length, button: 0, input: 0, select: 0, textarea: 0, details: 0, style: 0 };
  const perFile = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const counts = {
      file: relative(root, file),
      button: (text.match(/<button\b/g) ?? []).length,
      input: (text.match(/<input\b/g) ?? []).length,
      select: (text.match(/<select\b/g) ?? []).length,
      textarea: (text.match(/<textarea\b/g) ?? []).length,
      details: (text.match(/<details\b/g) ?? []).length,
      style: (text.match(/style=\{\{/g) ?? []).length,
    };
    const rawTotal = counts.button + counts.input + counts.select + counts.textarea + counts.details;
    if (rawTotal > 0) perFile.push({ ...counts, rawTotal });
    totals.button += counts.button;
    totals.input += counts.input;
    totals.select += counts.select;
    totals.textarea += counts.textarea;
    totals.details += counts.details;
    totals.style += counts.style;
  }
  perFile.sort((a, b) => b.rawTotal - a.rawTotal);
  return { totals, perFile };
}

const STUDIO_CEILINGS = Object.freeze({
  select: 0,
  textarea: 0,
  button: 326,
  input: 225,
  details: 61,
  style: 736,
});

const VIEWER_CEILINGS = Object.freeze({
  select: 0,
  textarea: 0,
  button: 14,
  input: 4,
  details: 0,
});

const studio = scanApp('apps/cad-studio/src');
const viewer = scanApp('apps/cad-viewer/src');

function enforceCeilings(scope, totals, ceilings) {
  for (const [key, max] of Object.entries(ceilings)) {
    const actual = totals[key];
    if (actual > max) {
      errors.push(
        `[${scope}] Raw ${key === 'style' ? 'inline style={{}}' : `<${key}>`} count regressed (${actual} > ${max}). Use @barocss/studio-ui primitives (Button, Input, Checkbox, Slider, Switch, Textarea, NativeSelect, Select, Collapsible).`,
      );
    }
  }
}

enforceCeilings('cad-studio', studio.totals, STUDIO_CEILINGS);
enforceCeilings('cad-viewer', viewer.totals, VIEWER_CEILINGS);


// 6. Main-Thread Synchronous Kernel Call Guard (#1088, #1089):
// Forbids direct `snapshotOf(`, `evaluateDoc(`, or synchronous full `evaluateStudioSdkAssembly(`
// inside React `.tsx` UI components so heavy B-Rep/clash evaluations use cached models or analysis workers.
const FORBIDDEN_TSX_SYNC_KERNEL = Object.freeze([
  { pattern: /\bsnapshotOf\s*\(/, label: 'direct snapshotOf() on UI thread (use cachedSnapshotOf in PanelModel or engine worker)' },
  { pattern: /\bevaluateDoc\s*\(/, label: 'direct evaluateDoc() on UI thread (use engine worker or cachedEvaluateDoc)' },
  { pattern: /\bevaluateStudioSdkAssembly\s*\(/, label: 'synchronous O(N^2) evaluateStudioSdkAssembly() in UI component (use evaluateStudioSdkAssemblyFast + sdkClash worker)' },
]);

for (const relDir of ['apps/cad-studio/src/ui', 'apps/cad-viewer/src']) {
  for (const file of walk(join(root, relDir), ['.tsx'])) {
    const content = readFileSync(file, 'utf8');
    content.split('\n').forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      for (const rule of FORBIDDEN_TSX_SYNC_KERNEL) {
        if (rule.pattern.test(line)) {
          errors.push(`[main-thread-guard] ${relative(root, file)}:${idx + 1} calls ${rule.label}`);
        }
      }
    });
  }
}

if (errors.length > 0) {
  console.error('[check-studio-ui] FAILED:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `[check-studio-ui] OK · ${cssFiles.length} CSS files checked (0 legacy amber regressions) · ` +
  `cad-studio (${studio.totals.files} tsx): <button>=${studio.totals.button}/${STUDIO_CEILINGS.button}, ` +
  `<input>=${studio.totals.input}/${STUDIO_CEILINGS.input}, <select>=${studio.totals.select}/0, ` +
  `<textarea>=${studio.totals.textarea}/0, <details>=${studio.totals.details}/${STUDIO_CEILINGS.details}, ` +
  `style={{}}=${studio.totals.style}/${STUDIO_CEILINGS.style} · ` +
  `cad-viewer (${viewer.totals.files} tsx): <button>=${viewer.totals.button}/${VIEWER_CEILINGS.button}, ` +
  `<input>=${viewer.totals.input}/${VIEWER_CEILINGS.input}, <select>=0, <textarea>=0`,
);

if (process.argv.includes('--verbose')) {
  console.log('\nTop raw-control files (cad-studio):');
  for (const row of studio.perFile.slice(0, 15)) {
    console.log(
      `  ${String(row.rawTotal).padStart(3)}  ${row.file} (btn=${row.button}, inp=${row.input}, det=${row.details})`,
    );
  }
}
