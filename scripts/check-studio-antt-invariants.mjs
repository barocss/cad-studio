#!/usr/bin/env node
/**
 * Continuous `AnTT` Formal Spec & Differential Runtime Conformance Gate for @barocss/cad-studio
 * (`pnpm check:antt-invariants`).
 *
 * Layer 1 — Static `.antt` Spec Integrity & Zero-Hole Audit (+ optional native `antt check`):
 *   - Verifies `apps/cad-studio/specs/antt/antt-project.json` and root `src/Lib.antt` module graph.
 *   - Rejects any incomplete proof hole (`?`, `{! ... !}`), unverified escape (`axiom`, `postulate`,
 *     `sorry`, `admit`, `unproved`), or disabled proof flag (`proved = False`).
 *   - Verifies all mandatory `pub` theorems are present with proof bodies.
 *   - Automatically runs `<ANTT_BIN> check --no-cache <src>` whenever `ANTT_BIN` is set or `antt` is on `PATH`,
 *     asserting `admittedDeclarations > 0 && rejectedDeclarations === 0` (skips cleanly when `antt` is absent).
 *
 * Layer 2 — Differential Runtime Conformance against Real Studio TypeScript Modules:
 *   - Runs `node apps/cad-studio/scripts/test.mjs studio-antt-invariants` verifying `draftHistory`,
 *     `holdHudPreview`, `resolveBooleanTargetIndices`, `meshAssemblyBatches`, `EngineClient` LRU
 *     cache, `computeBottomRowLayout` hysteresis, `computeSketchDofReport`,
 *     `capAndClampAutoDimensions`, `hasCrossedPullOutDeadzone`, `resolveSketchPullOutOrientation`,
 *     `computeMeasure3dPullOutOffset`, and `updatePinnedMeasureOffset`.
 *
 * Usage:
 *   node scripts/check-studio-antt-invariants.mjs [--json] [--skip-runtime]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SPEC_DIR = join(ROOT, 'apps/cad-studio/specs/antt');

export const REQUIRED_STUDIO_ANTT_THEOREMS = Object.freeze({
  StudioCoreInvariants: Object.freeze([
    'push_increments_past',
    'push_clears_future',
    'undo_preserves_total',
    'redo_preserves_total',
    'undo_redo_roundtrip_past',
    'undo_redo_roundtrip_future',
    'select_preserves_past',
    'select_preserves_future',
    'hud_busy_never_retains_error',
    'hud_error_to_busy_clears_immediately',
    'hud_ok_to_busy_holds_within_delay',
    'hud_ok_to_busy_after_delay_shows_busy',
    'boolean_unselected_conserved',
    'boolean_replace_exact',
    'boolean_untouched_lower_bound',
    'boolean_noop_conserves_total',
    'add_opaque_preserves_partition',
    'add_transparent_preserves_partition',
    'trace_batch_partition_conserved',
    'batch_transform_buffer_exact',
    'batch_color_buffer_exact',
  ]),
  StudioCacheDofAndDrawing: Object.freeze([
    'lru_init_bounded',
    'lru_hit_preserves_size',
    'lru_hit_bounded',
    'lru_insert_bounded',
    'lru_insert_grows_below_cap',
    'lru_insert_evicts_at_cap',
    'lru_retire_empties',
    'lru_retire_bounded',
    'hysteresis_deadband_preserves_state',
    'hysteresis_below_threshold_stacks',
    'hysteresis_above_unstack_unstacks',
    'dof_constraint_non_increasing',
    'dof_constraint_saturates_zero',
    'dof_constraint_strict_decrease',
    'dof_constraint_exact_conservation',
    'auto_dim_cap_le_max',
    'auto_dim_cap_le_raw',
    'auto_dim_cap_preserves_within_limit',
    'sheet_clamp_ge_lo',
    'sheet_clamp_le_hi',
    'sheet_clamp_preserves_in_bounds',
  ]),
  StudioPullOutDimensions: Object.freeze([
    'deadzone_zero_dist_stays_click',
    'deadzone_below_threshold_stays_click',
    'deadzone_at_or_above_threshold_drags',
    'deadzone_monotonic',
    'orient_disabled_switch_stays_aligned',
    'orient_horizontal_edge_stays_aligned',
    'orient_vertical_edge_stays_aligned',
    'orient_diagonal_dominant_x_is_vertical',
    'orient_diagonal_dominant_y_is_horizontal',
    'orient_diagonal_band_is_aligned',
    'pullout_3d_offset_clamped_within_cap',
    'pullout_3d_zero_drag_zero_offset',
    'pullout_3d_offset_preserves_within_cap',
    'driving_dim_target_positive',
    'driving_dim_target_preserves_positive',
    'pinned_offset_roundtrip_preserves_id',
    'pinned_offset_update_preserves_count',
  ]),
  StudioSketchUxInvariants: Object.freeze([
    'dim_driven_always_visible',
    'dim_uncommitted_idle_hidden',
    'dim_uncommitted_drawing_visible',
    'dim_uncommitted_tool_visible',
    'bfs_component_at_least_anchor',
    'bfs_component_bounded_by_total',
    'bfs_expansion_monotonic',
    'outer_extract_preserves_construction',
    'outer_extract_produces_solid',
    'outer_extract_increases_total',
    'corner_radius_clamped_le_max',
    'corner_target_alt_is_single',
    'corner_target_empty_sel_is_all',
    'corner_target_multi_sel_is_sel',
  ]),
  StudioFeaPersistence: Object.freeze([
    'roundtrip_preserves_modal_buckling',
    'mutation_marks_stale_not_silent_wipe',
    'mutation_modal_only_marks_stale',
    'mutation_buckling_only_marks_stale',
    'doc_reset_clears_all_results',
  ]),
  StudioPlaybackTimeScale: Object.freeze([
    'timescale_unit_identity',
    'timescale_slowmo_shows_badge',
    'timescale_slowmo_strictly_slower',
    'timescale_fast_shows_badge',
    'timescale_fast_strictly_faster',
    'timescale_pose_invariance',
    'metric_in_range_is_ok',
    'metric_below_min_is_warning',
    'metric_above_max_is_warning',
    'cam_time_conservation',
    'cam_rapid_zero_load',
    'cam_overload_triggers_warning',
    'timeline_scrub_clamped_bounds',
    'timeline_roundtrip_preserves_tracks',
    'timeline_explode_unit_bounds',
    'ghost_ref_excluded_from_bom_export',
    'ghost_ref_protected_from_accidental_edit',
    'clearance_below_target_warns',
    'dynamics_cursor_clamped',
    'dynamics_contact_interval_containment',
    'dynamics_event_jump_valid',
    'dynamics_event_jump_exact_time',
    'cam_op_segment_bounds',
    'cam_stock_monotonic_after_op',
    'cam_disabled_op_zero_removal',
    'seesaw_stroke_clamped',
    'seesaw_rocker_symmetry',
    'seesaw_springback_reduces_angle',
  ]),
});

function stripAnttLineComments(source) {
  return source
    .split(/\r?\n/)
    .map(line => {
      const idx = line.indexOf('--');
      return idx >= 0 ? line.slice(0, idx) : line;
    })
    .join('\n');
}

function resolveNativeAnttBinary() {
  const envBin = process.env.ANTT_BIN?.trim();
  if (envBin) return envBin;
  const probe = spawnSync('antt', ['--version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return 'antt';
  return null;
}

export function auditStudioAnttSpecDirectory(specDir = DEFAULT_SPEC_DIR, options = {}) {
  const issues = [];
  const manifestPath = join(specDir, 'antt-project.json');
  if (!existsSync(manifestPath)) {
    return {
      ok: false,
      specDir,
      modulesChecked: [],
      theoremsVerified: 0,
      nativeChecker: { ran: false, binary: null, admittedDeclarations: 0, rejectedDeclarations: 0 },
      issues: [`Missing antt-project.json at ${manifestPath}`],
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      specDir,
      modulesChecked: [],
      theoremsVerified: 0,
      nativeChecker: { ran: false, binary: null, admittedDeclarations: 0, rejectedDeclarations: 0 },
      issues: [`Invalid JSON in ${manifestPath}: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  const srcRel = typeof manifest.src === 'string' && manifest.src.trim() ? manifest.src.trim() : 'src';
  const rootMod = typeof manifest.root === 'string' && manifest.root.trim() ? manifest.root.trim() : 'Lib';
  const srcDir = join(specDir, srcRel);
  const rootFile = join(srcDir, `${rootMod}.antt`);

  if (!existsSync(rootFile)) {
    issues.push(`Root AnTT module "${rootMod}.antt" not found at ${rootFile}`);
    return {
      ok: false,
      specDir,
      modulesChecked: [],
      theoremsVerified: 0,
      nativeChecker: { ran: false, binary: null, admittedDeclarations: 0, rejectedDeclarations: 0 },
      issues,
    };
  }

  const rootContent = stripAnttLineComments(readFileSync(rootFile, 'utf8'));
  const declaredMods = [];
  for (const match of rootContent.matchAll(/^\s*pub\s+mod\s+([A-Za-z0-9_]+)\s*$/gm)) {
    declaredMods.push(match[1]);
  }
  for (const modName of declaredMods) {
    const modPath = join(srcDir, `${modName}.antt`);
    if (!existsSync(modPath)) {
      issues.push(`Module "${modName}" declared in ${rootMod}.antt is missing file ${modPath}`);
    }
  }

  const requiredMods = options.requiredTheorems ?? REQUIRED_STUDIO_ANTT_THEOREMS;
  for (const reqMod of Object.keys(requiredMods)) {
    if (!declaredMods.includes(reqMod)) {
      issues.push(`Required module "${reqMod}" is not exported via "pub mod ${reqMod}" in ${rootMod}.antt`);
    }
  }

  const anttFiles = existsSync(srcDir)
    ? readdirSync(srcDir).filter(f => f.endsWith('.antt')).sort()
    : [];

  const ESCAPE_PATTERNS = [
    { label: 'AnTT shed hole `{! ... !}`', re: /\{![\s\S]*?!\}/ },
    { label: 'Incomplete proof hole `?`', re: /(?:^|[=\s(])\?(?:$|[\s),;])/m },
    { label: 'Unverified `axiom` / `postulate` / `sorry` / `admit` escape', re: /\b(?:axiom|axioms|postulate|sorry|admit|unproved)\b/ },
    { label: 'Disabled proof check `proved = False`', re: /\bproved\s*=\s*False\b/ },
  ];

  let theoremsVerified = 0;

  for (const fileName of anttFiles) {
    const fullPath = join(srcDir, fileName);
    const raw = readFileSync(fullPath, 'utf8');
    const stripped = stripAnttLineComments(raw);

    for (const pat of ESCAPE_PATTERNS) {
      if (pat.re.test(stripped)) {
        issues.push(`${fileName}: contains forbidden ${pat.label}`);
      }
    }

    const modName = fileName.slice(0, -'.antt'.length);
    const expectedTheorems = requiredMods[modName] ?? [];
    for (const thm of expectedTheorems) {
      const sigRe = new RegExp(`^\\s*pub\\s+${thm}\\s*:`, 'm');
      const bodyRe = new RegExp(`^\\s*${thm}(?:\\s+[^=\\n]+)?\\s*=`, 'm');
      if (!sigRe.test(stripped)) {
        issues.push(`${fileName}: missing public theorem signature "pub ${thm} :"`);
      } else if (!bodyRe.test(stripped)) {
        issues.push(`${fileName}: missing proof definition "${thm} ... ="`);
      } else {
        theoremsVerified++;
      }
    }
  }

  let nativeChecker = { ran: false, binary: null, admittedDeclarations: 0, rejectedDeclarations: 0 };
  if (options.skipNative !== true) {
    const bin = resolveNativeAnttBinary();
    if (bin) {
      const res = spawnSync(bin, ['check', '--no-cache', srcRel], {
        cwd: specDir,
        encoding: 'utf8',
      });
      const combinedOutput = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
      const summaryMatches = [...combinedOutput.matchAll(/(\d+)\s+declaration\(s\)\s+admitted,\s+(\d+)\s+not/g)];
      const lastSummary = summaryMatches.length > 0 ? summaryMatches[summaryMatches.length - 1] : null;
      const admittedDeclarations = lastSummary ? Number(lastSummary[1]) : 0;
      const rejectedDeclarations = lastSummary ? Number(lastSummary[2]) : 0;
      nativeChecker = {
        ran: true,
        binary: bin,
        exitCode: res.status ?? 1,
        admittedDeclarations,
        rejectedDeclarations,
      };
      if (res.error || res.status !== 0) {
        issues.push(
          `Native AnTT proof checker (${bin}) failed: ${(res.stderr || res.stdout || String(res.error ?? res.status)).trim()}`,
        );
      } else if (admittedDeclarations <= 0 || rejectedDeclarations > 0) {
        issues.push(
          `Native AnTT proof checker (${bin}) did not admit declarations cleanly: admitted=${admittedDeclarations}, rejected=${rejectedDeclarations}`,
        );
      }
    }
  }

  return {
    ok: issues.length === 0,
    specDir,
    modulesChecked: anttFiles.map(f => f.slice(0, -'.antt'.length)),
    theoremsVerified,
    nativeChecker,
    issues,
  };
}

export function runStudioAnttConformanceSuite(options = {}) {
  const t0 = performance.now();
  const specDir = options.specDir ?? DEFAULT_SPEC_DIR;
  const specAudit = auditStudioAnttSpecDirectory(specDir, options);
  const violations = [...specAudit.issues];

  let runtimeCheck = { ran: false, ok: true, output: '' };
  if (options.skipRuntime !== true) {
    const testRunner = join(ROOT, 'apps/cad-studio/scripts/test.mjs');
    const res = spawnSync(process.execPath, [testRunner, 'studio-antt-invariants'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const combined = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
    runtimeCheck = {
      ran: true,
      ok: !res.error && res.status === 0,
      exitCode: res.status ?? 1,
      output: combined,
    };
    if (!runtimeCheck.ok) {
      violations.push(`Layer 2 differential runtime suite failed:\n${combined}`);
    }
  }

  const elapsedMs = Math.round(performance.now() - t0);
  return {
    ok: violations.length === 0,
    elapsedMs,
    specAudit,
    runtimeCheck,
    violations,
  };
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = new Set(process.argv.slice(2));
  const report = runStudioAnttConformanceSuite({
    skipRuntime: args.has('--skip-runtime'),
  });

  if (args.has('--json')) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const nc = report.specAudit.nativeChecker;
    const nativeSummary = nc.ran
      ? `native antt (${nc.binary}): ${nc.admittedDeclarations} admitted, ${nc.rejectedDeclarations} rejected`
      : 'native antt: skipped (binary not on PATH / ANTT_BIN unset)';
    process.stdout.write(
      `Studio AnTT Invariants Gate (${report.elapsedMs}ms): ${report.ok ? 'PASS' : 'FAIL'}\n` +
      `  Layer 1 (Spec Audit): ${report.specAudit.modulesChecked.length} modules, ${report.specAudit.theoremsVerified} required theorems verified, ${nativeSummary}\n` +
      `  Layer 2 (Runtime):    ${report.runtimeCheck.ran ? (report.runtimeCheck.ok ? 'PASS (studio-antt-invariants.test.ts)' : 'FAIL') : 'skipped'}\n`,
    );
    if (report.violations.length > 0) {
      for (const v of report.violations) {
        process.stderr.write(`  [VIOLATION] ${v}\n`);
      }
    }
  }
  process.exit(report.ok ? 0 : 1);
}
