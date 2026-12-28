import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  chatStatus,
  newChatBlobs,
  runServerTurn,
  type ChatBlobs,
  type ChatStatus,
  type TurnEvent,
} from '../chat/client';
import type { ViewportSnapshot } from '../chat/viewportSnapshot';
import { BAROCAD_SYSTEM_PROMPT, classifyBarocadError, type BarocadCheckResult } from './barocadCompiler';
import { BAROCAD_DESIGN_CRAFT_PROMPT } from './buildDesignCraftContract';
import {
  BAROCAD_ARCHITECT_REFERENCE_HINT,
  BAROCAD_ARCHITECT_SYSTEM_PROMPT,
  formatBarocadArchitectPrompt,
  formatBarocadStructuredDiagnostics,
  formatPromptWithPinMetadata,
  shouldUseTwoStageArchitectPipeline,
} from './buildArchitectPrompt';
import type { BuildFailedBarocadDraft, BuildPin } from './buildModeTypes';
import { computeBodyVolumeMm3, measureBarocadGrammarUtilization } from './buildTelemetry';

export {
  BAROCAD_ARCHITECT_SYSTEM_PROMPT,
  formatBarocadArchitectPrompt,
  formatBarocadStructuredDiagnostics,
  formatPromptWithPinMetadata,
  shouldUseTwoStageArchitectPipeline,
};

export type BuildChatConnectionState =
  | { readonly mode: 'gemini-live'; readonly runtime: 'agy' | 'direct'; readonly model?: string }
  | { readonly mode: 'local-instant' };

const MODELING_OR_CREATION_INTENT_RE =
  /(만들어|모델링|생성|설계|제작해|그려|짜줘|추가해|수정해|바꿔|변경해|만들고|포함해서|배경으로|재질로)|\b(build(?!\s+plate\b)|create|model|design|generate|make|add|modify|change|render\s+with|barocad)\b/i;

/**
 * Returns true when the prompt expresses 3D modeling, creation, or geometry/material
 * modification intent that must be forwarded to the live AI backend rather than
 * intercepted by a local tab-switch shortcut.
 */
export function hasModelingOrCreationIntent(prompt: string): boolean {
  return MODELING_OR_CREATION_INTENT_RE.test(prompt.trim());
}

/**
 * Returns true when the prompt is a local instant UI/analysis shortcut
 * (3 Look Variants, Render Critique, Physics/FEA tab triggers, or Export)
 * that should resolve deterministically in 0 ms without a network roundtrip.
 */
export function isLocalInstantShortcutPrompt(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  if (!lower) return true;
  if (hasModelingOrCreationIntent(lower)) return false;
  if (/(export\s*(3mf|step|stl|dxf)|(3mf|step|stl|dxf)\s*(내보내기|저장)|step\s*\/\s*3mf)/i.test(lower)) return true;
  if (/(test\s*physics|physics|gravity|stability|drop\s*test|drop\s*settle|물리|중력|안정성|낙하)/i.test(lower)) return true;
  if (/(stress\s*test|fea|응력|구조\s*해석)/i.test(lower)) return true;
  if (/(build\s*plate|빌드\s*플레이트)/i.test(lower)) return true;
  if (/(3\s*variant|3\s*look|3가지|룩\s*시안|explore\s*look)/i.test(lower)) return true;
  if (/(check\s*render|critique|렌더\s*점검|조명\s*점검)/i.test(lower)) return true;
  return false;
}

/** Probes `/api/chat/status` silently and returns the normalized connection state. */
export async function probeBuildChatConnection(
  probeFn: () => Promise<ChatStatus> = () => chatStatus('/api/chat'),
): Promise<BuildChatConnectionState> {
  try {
    const status = await probeFn();
    if (status?.enabled) {
      const rawRuntime = (status as { runtime?: string; via?: string }).runtime;
      const rawVia = (status as { via?: string }).via;
      const isAgy = rawRuntime === 'agy' || (typeof rawVia === 'string' && /agy|antigravity/i.test(rawVia));
      return {
        mode: 'gemini-live',
        runtime: isAgy ? 'agy' : 'direct',
        model: status.model,
      };
    }
  } catch {
    // Offline or unreachable — fall back cleanly to Local Instant
  }
  return { mode: 'local-instant' };
}

export const BAROCAD_REFERENCE_IMAGE_HINT = BAROCAD_ARCHITECT_REFERENCE_HINT;

const BAROCAD_PATCH_MIN_LINES = 1;

const BAROCAD_INCREMENTAL_PATCH_INSTRUCTION = [
  'Incremental Partial Edit Mode (DEFAULT for `edit_model` — do NOT rewrite untouched declarations):',
  '- ALWAYS prefer emitting ONE compact ```barocad-patch ... ``` block containing ONLY changed, added, or deleted declarations so untouched parts stay byte-identical and edits run fast.',
  '- Single-line updates/additions: `param`, `let`, `fn`, `material`, `mate`, `place`, `check`, plus all Wave 1–5B geometry/modifiers (`bearing`, `shaft`, `bevel_gear`, `worm_wheel`, `worm`, `cam`, `bolt`, `nut`, `flex_pipe`, `rib`, `boss`, `snap_fit`, `lip_groove`, `vent`, `sheet`, `sheet_convert`, `flange`, `hem`, `louver`, `corner_relief`, `surface_*`, `thicken`, `cap`, `subd_box`, `frame`, `gusset`, `end_cap`).',
  '- Block updates/additions (emit the complete indented block for ONLY modified blocks): `part <name> ...:`, `subassembly <name> ...:`, `sketch <id> ...:`, `repeat ...:`, `render:`, `study <name>:`.',
  '- Removals: `delete part <name>`, `delete mate <id>`, `delete repeat <target>`, `delete place <alias>`, `delete <kind> <id>`, or `delete check <expr>`. All untouched declarations are preserved automatically.',
  '- Emit a full ```barocad ... ``` block ONLY if the user explicitly asks to redesign the whole model from scratch or reorganize almost every block.',
].join('\n');

const BAROCAD_EDIT_TRADEOFF_GUIDANCE = [
  'Constraint-Preserving Engineering Trade-off Guidance (for follow-up performance or functional edits):',
  '- When the user asks to improve performance or function (e.g., speed +25%, 2× load capacity, longer stroke, tighter clearance), prefer constraint-preserving solutions that keep existing shaft center distances, mounting footprints, bolt patterns, and enclosure clearances intact (e.g., adjusting tooth pair ratio 24T:96T on the same center distance instead of shifting shafts, or thickening ribs/fillets instead of expanding outer dimensions).',
  '- Briefly explain the engineering trade-off in your summary (what stayed fixed, what changed, and any mass/stiffness/torque/clearance side-effect).',
].join('\n');

const BAROCAD_DRY_INSTANCING_RULE = [
  'DRY Instancing Rule (MANDATORY for repeated parts — wheels, tires, hubs, bolts, legs, arms, brackets, jets, panels):',
  '- NEVER copy-paste identical repeated components as separate top-level geometry blocks (`wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`).',
  '- Define each reusable `part <name>:` ONCE, compose multi-component modules inside `subassembly <name>:`, and instantiate with `place` or `repeat` so CAD trees stay compact and edits propagate everywhere.',
  '- 2-level nested `part -> subassembly -> place` pattern:',
  '```barocad',
  'part wheel:',
  '  cylinder tire r=18 h=12 axis=y material=rubber',
  '  cylinder hub r=11 h=13 axis=y material=alloy',
  'subassembly rocker_bogie:',
  '  place wheel as wheel_front at=[38, 0, 0]',
  '  place wheel as wheel_rear at=[-38, 0, 0]',
  'place rocker_bogie as bogie_left at=[0, 48, 18]',
  'place rocker_bogie as bogie_right at=[0, -48, 18]',
  'mate rocker_l revolute chassis bogie_left axis=y at=[0, 44, 18] limits=[-18, 18]',
  '```',
].join('\n');

const BAROCAD_SCULPTED_FEW_SHOT_SNIPPETS = [
  'Verified Sculpted Idioms (prefer these native curved & sheet-metal idioms over bare boxes, manual cylinder stacks, and sharp 90-deg elbows):',
  '```barocad',
  '# 1) Tapered smooth loft housing/plenum/fuselage (split at inflection points)',
  'sketch nose_s0 on yz at=[0, 0, 0]:',
  '  ellipse rx=28 ry=16',
  'sketch nose_s1 on yz at=[65, 0, 0]:',
  '  ellipse rx=20 ry=11',
  'loft cowl from [nose_s0, nose_s1] smooth=true material=painted_shell',
  '# 2) Mandrel-bent curved pipe (auto corner filleting via bend_r, zero sharp elbows)',
  'pipe charge_l path=[[0,40,18],[45,40,18],[68,26,48]] r=7 bend_r=16 material=brushed_alloy',
  '# 3) Revolve dome/drum/nozzle/bellows (radial coord >= 0; r=0 for closed solid domes, r>0 for hollow sleeves; never cross spin axis r<0)',
  'sketch nozzle_prof on xz:',
  '  polygon [[8,0],[12,16],[15,34],[13.5,34],[10.5,16],[6.5,0]]',
  'revolve nozzle from nozzle_prof axis=z material=titanium',
  '# 4) Repeat circular fasteners/spokes anchored on the actual hub origin',
  'part bolt_m4:',
  '  cylinder head r=3.5 h=3 axis=z material=steel',
  'repeat 6 circular axis=z center=[0, 0, 24]:',
  '  place bolt_m4 as bolt at=[18, 0, 0]',
  '# 5) Sheet-metal L/U bracket (sheet + flange + hole; edge axes: front=+X, back=-X, left=+Y, right=-Y)',
  'sketch bracket_sk on xy at=[0, 0, 0]:',
  '  rect w=120 h=80',
  'sheet mount_bracket from bracket_sk t=4 r=3 material=steel',
  'flange mount_bracket edge=right len=70 angle=90 r=3 dir=up position=outside',
  'hole mount_bracket d=24 through=true at=[0, -40, 38] axis=y',
  '# 6) Hollow optical-glass tank + zero-interference inner fluid (shell open=top + inner fillet)',
  'material res_glass base="#e2f1ff" metalness=0.05 roughness=0.08 transmission=0.82 ior=1.49',
  'box res_tank size=[58, 98, 56] at=[0, 91, 194] material=res_glass',
  'fillet res_tank r=8',
  'shell res_tank t=3.5 open=top',
  'box res_fluid size=[48, 86, 24] at=[0, 91, 182] color="#d8cfa8"',
  'fillet res_fluid r=4',
  '```',
].join('\n');

const BAROCAD_HIGH_CRAFT_DISCIPLINE = [
  'High-Craft Industrial Design Discipline (apply to all exterior bodies, vehicles, robots, mechanisms, watches, drones, and enclosures):',
  '- Native Shape Selection Rules: (1) L/U sheet-metal brackets & bent plates -> `sheet` + `flange` (world-axis edge mapping: `front=+X`, `back=-X`, `left=+Y`, `right=-Y`) + `hole` instead of stacked `box` + `subtract`; (2) domes, stepped drums, bellows, nozzles & axisymmetric housings -> `revolve` (`r >= 0`, never cross spin axis `r < 0`; `r = 0` is valid for closed solid domes/drums, `r > 0` for hollow sleeves/bellows); (3) hollow/transparent tanks or enclosures holding internal parts/fluid -> `shell ... open=top` with matching inner `fillet` clearance instead of overlapping solid boxes; (4) bent tubes/hoses -> `pipe ... bend_r=` / `flex_pipe`.',
  '- Primary Silhouette (No Boxy Bricks): primary exterior bodies/housings/chassis MUST use sculpted silhouettes (`loft ... smooth=true` with optional `guide=`/`guides=`, `sweep` with `twist`/`scale`, `surface_loft`/`surface_sweep`+`thicken`, `revolve`, tapered/chamfered `extrude` from `polygon ... corner_r`, or `subd_box`) with crisp chamfers/fillets. Reserve plain `box` strictly for internal brackets, ribs, and flat plates.',
  '- 3-Layer Detail Hierarchy: (1) Primary — sculpted tapered proportions & stance; (2) Secondary — recessed bezels (`subtract`), parting-line seam grooves, cooling vents (`vent`), real `bolt`/`nut`/`bearing`/`gear` hardware, knurled grips (`pattern`+`subtract`), crisp `emboss`/`engrave` markings; (3) Tertiary — `>= 3` contrasting PBR materials (matte body + anodized metal + brass/titanium accent + tinted lens/glass + rubber pads/feet) and `flex_pipe` cables where fitting.',
  '- Engineer real clearances: carve wheel arches, vents, and pockets with overhanging `subtract` tools and share exact `let`-derived pivot coordinates across `mate` joints. For every `slider` carriage moving along a rail/rod, cut a clearance bore (>= 0.5 mm radial gap) or offset outside the rail, and chain compound axes (e.g. X carrying Z carrying spindle) via explicit parent→child `mate` hierarchy so axes never hit contact-limit stops at 0 mm.',
  '- Apply `vent` features only to roomy planar faces (`face=top`/`front`/`back`/`left`/`right`/`floor`, with `w >= 14`, `h >= 6`, `rim_w <= 0.8`, `rib_w <= 1.2`; skip `vent` on thin caps `h < 8` or small radii `r < 25`), never curved cylindrical side walls.',
  '- Place articulated parts referenced by top-level `mate` declarations using top-level `place <template> as <alias>` (do not bury mated links inside a nested `subassembly`), and set `sag=0` (or use rigid `strut` + `sphere` elbows) for short or near-vertical `flex_pipe` hoses/oil feeds.',
  '- Keep `revolve` profile radial coordinates `>= 0` (never cross the spin axis `r < 0`; closed domes/drums may touch `r = 0`, hollow tubes/bellows keep `r > 0`) and avoid `engrave` directly across a `revolve` seam line.',
  '- Keep `polygon ... corner_r` profiles simple and convex (or `corner_r < minEdgeLen * 0.35`); build grooved pulleys/U-channels by stacking convex `cylinder`/`box` primitives or subtracting rings instead of concave 8+ vertex polygons that fail planar triangulation.',
  '- Separate PBR materials cleanly: low `metalness` (0.06..0.18) with `clearcoat` (0.30..0.55) for painted/ceramic/glass surfaces vs high `metalness` (0.82..0.96, `clearcoat=0`) for bare alloys and matte rubber/carbon.',
  '- Verify proportions with `check` assertions and include a realistic `study:` load case when structural integrity matters.',
  '- Wire every declared `param` into geometry/placement expressions (`let`-derived Z-stack & footprints) — zero unused/dead params.',
  '- Seat stacked/mating parts (curtains-to-rings, posts-to-cornices, legs-to-frame) via `let`-derived contact Z/XY coordinates with zero unintentional floating gaps (> 1 mm).',
  '- Start exhaust/intake/charge `pipe` waypoints at outer port flanges (`>= 2 mm` clear of `cyl_head`, `valve_cover`, and adjacent housings) AND derive BOTH start and end waypoints from shared `let` flange/port coordinates (`[sx,sy,sz]` -> `[ex,ey,ez]`) so zero pipes ever terminate in mid-air, break apart, or leave disconnected stub ends. Every floor mount/pad MUST connect to the main frame via a continuous bracket/arm.',
  '- Place interactive/ergonomic features (drawer fronts, handles, buttons, switches, ports) flush with or proud of the outer frame for real-world reachability.',
  '- Match `study` structural material to the model\'s primary load-bearing frame material (e.g., never use `abs`/`pla` on a wood or steel structural frame).',
  BAROCAD_DRY_INSTANCING_RULE,
  BAROCAD_SCULPTED_FEW_SHOT_SNIPPETS,
].join('\n');

const BAROCAD_DEFAULT_CRAFT_FLOOR_BRIEF = [
  'Default Craft Floor (for brand-new models):',
  '- Never settle for 1-2 bare boxes/cylinders; sculpt primary exterior silhouettes (no boxy bricks — use `loft`, `surface_loft`+`thicken`, `revolve`, `polygon ... corner_r`, or `subd_box`), layer secondary product details (recessed bezels, seams, `vent`, `bolt`, `emboss`), assign `>= 3` contrasting PBR materials with a `render:` block, and use DRY `part`/`subassembly` + `place`/`repeat` for repeated items.',
  '- Immediately emit ONE complete ```barocad ... ``` block — do NOT stop at prose or ask clarifying questions.',
].join('\n');

const BAROCAD_MAX_TELEMETRY_BODIES = 24;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Computes a compact per-body numeric AABB, size, centroid, volume, manifold status,
 * and failed `check` assertion summary for visual + geometric AI self-improvement.
 */
export function formatBarocadPartTelemetryForAi(
  bodies: readonly BodyResult[],
  checks: readonly Pick<BarocadCheckResult, 'expr' | 'passed' | 'lhs' | 'rhs'>[] = [],
  doc?: StudioDoc,
): string {
  const solids = bodies.filter(b => b.role !== 'infill' && !b.band);
  const lines: string[] = [];

  if (solids.length === 0) {
    lines.push('No solid bodies evaluated.');
  } else {
    const ranked = [...solids].sort((a, b) => computeBodyVolumeMm3(b) - computeBodyVolumeMm3(a));
    const shown = ranked.slice(0, BAROCAD_MAX_TELEMETRY_BODIES);
    lines.push(
      `Per-part geometry table (showing ${shown.length}/${solids.length} solid bodies, sorted by volume):`,
      'name | X[min..max] | Y[min..max] | Z[min..max] | WxDxH mm | centroid | vol mm3 | status',
    );
    for (let i = 0; i < shown.length; i++) {
      const body = shown[i]!;
      const docName = doc?.bodies?.[body.key]?.name?.trim();
      const rawName = (body as { readonly name?: string }).name?.trim();
      const label = docName || rawName || body.key || `body_${i + 1}`;
      const bounds = body.mesh?.bounds;
      const hasBounds =
        bounds
        && Number.isFinite(bounds.min[0]) && Number.isFinite(bounds.max[0])
        && Number.isFinite(bounds.min[1]) && Number.isFinite(bounds.max[1])
        && Number.isFinite(bounds.min[2]) && Number.isFinite(bounds.max[2]);
      const vol = Math.round(computeBodyVolumeMm3(body));
      const openShells = body.topology?.openShells ?? 0;
      const manifoldOk =
        vol > 0
        && (body.mesh?.indices?.length ?? 0) >= 12
        && openShells === 0
        && body.topology?.kind !== 'sheet';
      const status = manifoldOk ? 'MANIFOLD' : vol <= 0 ? 'ZERO_VOL' : 'CHECK_TOPO';
      if (hasBounds) {
        const { min, max } = bounds;
        const w = round1(Math.max(0, max[0] - min[0]));
        const d = round1(Math.max(0, max[1] - min[1]));
        const h = round1(Math.max(0, max[2] - min[2]));
        const cx = round1((min[0] + max[0]) * 0.5);
        const cy = round1((min[1] + max[1]) * 0.5);
        const cz = round1((min[2] + max[2]) * 0.5);
        lines.push(
          `${label} | X[${round1(min[0])}..${round1(max[0])}] | Y[${round1(min[1])}..${round1(max[1])}] | Z[${round1(min[2])}..${round1(max[2])}] | ${w}x${d}x${h} | [${cx},${cy},${cz}] | ${vol} | ${status}`,
        );
      } else {
        lines.push(`${label} | n/a | n/a | n/a | n/a | n/a | ${vol} | ${status}`);
      }
    }
    if (solids.length > shown.length) {
      lines.push(`... (+${solids.length - shown.length} smaller bodies omitted)`);
    }
  }

  const failedChecks = checks.filter(c => !c.passed);
  if (failedChecks.length > 0) {
    lines.push('Failed check assertions:');
    for (const c of failedChecks) {
      lines.push(`- FAIL: ${c.expr} (lhs=${round1(c.lhs)}, rhs=${round1(c.rhs)})`);
    }
  } else if (checks.length > 0) {
    lines.push(`Check assertions: ${checks.length}/${checks.length} passed.`);
  }

  return lines.join('\n');
}

/** Wraps a user modeling request with the BaroCAD DSL prompt, prior source (if any), optional Stage 1 AI Architect spec, active Pin, and reference photo/sketch hint. */
export function formatBarocadCodeFirstPrompt(
  prompt: string,
  currentSource: string | null | undefined,
  pin?: BuildPin | null,
  referenceImageCount = 0,
  architectSpec?: string | null,
  failedBarocad?: BuildFailedBarocadDraft | null,
): string {
  const userRequest = formatPromptWithPinMetadata(prompt, pin);
  const parts = [BAROCAD_SYSTEM_PROMPT, BAROCAD_DESIGN_CRAFT_PROMPT, BAROCAD_HIGH_CRAFT_DISCIPLINE];
  const trimmedSource = currentSource?.trim();
  const trimmedFailed = failedBarocad?.source?.trim();
  if (trimmedSource) {
    parts.push(`Current BaroCAD model:\n\`\`\`barocad\n${trimmedSource}\n\`\`\``);
    parts.push(BAROCAD_EDIT_TRADEOFF_GUIDANCE);
    if (!trimmedFailed && trimmedSource.split(/\r?\n/).length >= BAROCAD_PATCH_MIN_LINES) {
      parts.push(BAROCAD_INCREMENTAL_PATCH_INSTRUCTION);
    }
  } else if (!trimmedFailed) {
    parts.push(BAROCAD_DEFAULT_CRAFT_FLOOR_BRIEF);
    const trimmedSpec = architectSpec?.trim();
    if (trimmedSpec) {
      parts.push(
        `Stage 1 Engineering Design Blueprint (authoritative build contract — implement all 5 sections faithfully as ONE complete \`\`\`barocad\`\`\` block):\n${trimmedSpec}`,
      );
    }
  }
  if (trimmedFailed) {
    const failedDiag = classifyBarocadError(failedBarocad!.error, { source: trimmedFailed });
    const structuredHints = formatBarocadStructuredDiagnostics([failedDiag]);
    parts.push(
      [
        'Most recent FAILED .barocad draft (did NOT compile yet; if the user asks to fix that error or line, repair THIS draft and emit ONE complete ```barocad``` block instead of patching the older active model):',
        `Error: ${failedBarocad!.error}`,
        ...(structuredHints.length > 0 ? [`Remediation Hint:\n${structuredHints.map(h => `- ${h}`).join('\n')}`] : []),
        `\`\`\`barocad\n${trimmedFailed}\n\`\`\``,
      ].join('\n'),
    );
  }
  if (referenceImageCount > 0) {
    parts.push(BAROCAD_REFERENCE_IMAGE_HINT);
  }
  parts.push(`User request:\n${userRequest}`);
  return parts.join('\n\n');
}

const BAROCAD_SELF_IMPROVE_RUBRIC = [
  '2-Tier Priority Visual Critique — 5-Point Visual & Geometric Critique Rubric (Industrial Design Visual Critic -> `barocad-patch`):',
  'Priority 1 — Macro Form & Assembly Defects FIRST (MUST fix before micro tweaks):',
  '1. Sculpted silhouette (No Boxy Bricks): break up flat boxy slabs with stepped/finned/sculpted secondary geometry (`loft ... smooth=true`, `surface_loft`+`thicken`, `revolve`, cylinder banks, cooling fins, mounting flanges, timing covers, ribbed housings, tapered `polygon ... corner_r`, `subd_box`, `fillet`, `chamfer`).',
  '2. Clearances & alignment (Detached/Orphan & Hose Seating): inspect the numeric table and rendered image to bolt/seat every detached island, orphan bracket, or floating part flush to the main chassis/block via `let`-derived coordinates (zero > 2.5 mm orphan gaps). Seat `pipe`/`flex_pipe`/hose ends cleanly at outer port flanges (zero housing penetration) while keeping all `mate` clearances (>= 0.5 mm), `check` assertions, and `0 mm³` static interference intact.',
  'Priority 2 — Micro Craft & Contrast (apply AFTER Priority 1 defects are resolved):',
  '3. Functional surface detail: add `bolt`/`nut`/`bearing`/`gear` fasteners, lightening holes, recessed bezels (`subtract`), parting-line seam grooves, planar `vent` slots, knurled grips, chamfers, spokes via `repeat circular`, and crisp `emboss`/`engrave` badges.',
  '4. Multi-material PBR contrast: ensure `>= 3` distinct PBR materials across cast/brushed/anodized metal (`clearcoat=0`), matte painted body, rubber/gasket, and tinted glass.',
  '5. Studio lighting: tune `render:` exposure, rim separation, roughness, and camera framing for crisp depth.',
  BAROCAD_DRY_INSTANCING_RULE,
  BAROCAD_SCULPTED_FEW_SHOT_SNIPPETS,
].join('\n');

/** Builds a multimodal macro-first Industrial Design visual-critic prompt emitting a compact `barocad-patch` block. */
export function formatBarocadSelfImprovePrompt(
  currentSource: string,
  telemetrySummary: string,
  partTelemetry?: string,
): string {
  const grammarStats = measureBarocadGrammarUtilization(currentSource);
  const sections = [
    BAROCAD_SYSTEM_PROMPT,
    `Current BaroCAD model:\n\`\`\`barocad\n${currentSource.trim()}\n\`\`\``,
    `Live B-Rep diagnostics:\n${telemetrySummary}`,
    `Grammar utilization: ${grammarStats.nativeKeywords.length} native ops (${Math.round(grammarStats.nativeShareRatio * 100)}% of geometry statements; used=[${grammarStats.nativeKeywords.join(', ') || 'none'}], fallbacks=[${grammarStats.primitiveFallbacks.join(', ') || 'none'}]).`,
  ];
  const trimmedPartTable = partTelemetry?.trim();
  if (trimmedPartTable) {
    sections.push(`Per-part numeric telemetry:\n${trimmedPartTable}`);
  }
  sections.push(
    BAROCAD_SELF_IMPROVE_RUBRIC,
    'Visual Self-Improve Request (Macro-First Critique -> Patch):\nInspect the attached rendered 3D viewport screenshot critically alongside the per-part geometry table above.\nAddress Priority 1 (Macro Form & Assembly Defects) FIRST — do NOT spend the entire pass on minor holes or badge chamfers while a detached mount or boxy main block remains unfixed — then apply Priority 2 (Micro Craft & Contrast).\nSTRONGLY prefer emitting ONE compact ```barocad-patch ... ``` block updating ONLY the targeted `let`/`material`/`part`/`place`/`render:` blocks while preserving all 4 Gates (`manifold`, `0 mm³` interference, `>= 80%` stroke, and zero orphan/floating parts). Emit a full ```barocad``` block only if the primary exterior silhouette requires a complete rebuild.',
  );
  return sections.join('\n\n');
}

export interface StreamBuildChatTurnOptions {
  readonly prompt: string;
  readonly doc: StudioDoc;
  readonly turns: readonly string[];
  readonly activePin?: BuildPin | null;
  readonly codeFirst?: boolean;
  readonly images?: readonly { readonly media_type: string; readonly data: string }[];
  readonly includeViewportSnapshot?: boolean;
  readonly session?: string;
  readonly blobs?: ChatBlobs;
  readonly captureViewportSnapshot?: () => Promise<ViewportSnapshot | null>;
  readonly signal?: AbortSignal;
  readonly onTextDelta: (fullText: string) => void;
  readonly onToolStep: (toolName: string, summary: string, isError?: boolean) => void;
  readonly onDocUpdate?: (doc: StudioDoc) => void;
  readonly runTurnFn?: typeof runServerTurn;
}

export interface StreamBuildChatTurnResult {
  readonly ok: boolean;
  readonly text: string;
  readonly nextDoc?: StudioDoc;
  readonly session?: string;
  readonly error?: string;
}

/**
 * Streams one turn against Studio's local `/api/chat/turn` SSE server (Direct Gemini),
 * attaching a live viewport PNG snapshot + active Pin metadata + current `StudioDoc`.
 * Returns `ok: false` on error/offline so callers can fall back to deterministic `buildChatEngine`.
 */
export async function streamBuildChatTurn(
  options: StreamBuildChatTurnOptions,
): Promise<StreamBuildChatTurnResult> {
  const {
    prompt,
    doc,
    turns,
    activePin,
    codeFirst,
    images,
    includeViewportSnapshot,
    session,
    blobs = newChatBlobs(),
    captureViewportSnapshot,
    signal,
    onTextDelta,
    onToolStep,
    onDocUpdate,
    runTurnFn = runServerTurn,
  } = options;

  let viewportSnapshot: ViewportSnapshot | undefined;
  if ((!codeFirst || includeViewportSnapshot) && captureViewportSnapshot) {
    try {
      const snap = await captureViewportSnapshot();
      if (snap) viewportSnapshot = snap;
    } catch {
      // Snapshot is best-effort
    }
  }

  let accText = '';
  let latestDoc: StudioDoc | undefined;

  const safeTurns = turns
    .filter((entry): entry is string => typeof entry === 'string')
    .slice(-500)
    .map(entry => (entry.length > 19_500 ? entry.slice(0, 19_500) : entry));

  const done = await runTurnFn({
    text: codeFirst ? prompt : formatPromptWithPinMetadata(prompt, activePin),
    doc,
    turns: safeTurns,
    session,
    ...(codeFirst ? { codeFirst: true } : {}),
    ...(images && images.length > 0
      ? { images: images.map(img => ({ media_type: img.media_type, data: img.data })) }
      : {}),
    blobs,
    viewportSnapshot,
    signal,
    onEvent: (event: TurnEvent) => {
      if (event.type === 'text') {
        accText += event.delta;
        onTextDelta(accText);
      } else if (event.type === 'tool') {
        onToolStep(event.name, event.summary, event.isError);
      } else if (event.type === 'state' && event.doc) {
        latestDoc = event.doc;
        onDocUpdate?.(event.doc);
      }
    },
  });

  if (done.end !== 'done') {
    return {
      ok: false,
      text: accText,
      nextDoc: latestDoc,
      session: done.session ?? session,
      error: done.error,
    };
  }

  return {
    ok: true,
    text: accText,
    nextDoc: done.doc ?? latestDoc,
    session: done.session ?? session,
  };
}

export interface RunTwoStageBarocadPipelineOptions {
  readonly prompt: string;
  readonly currentSource: string | null | undefined;
  readonly pin?: BuildPin | null;
  readonly referenceImageCount?: number;
  readonly failedBarocad?: BuildFailedBarocadDraft | null;
  readonly signal?: AbortSignal;
  readonly runArchitectTurn: (architectPrompt: string) => Promise<StreamBuildChatTurnResult>;
  readonly runBuilderTurn: (
    builderPrompt: string,
    architectSpec: string | null,
    architectSession?: string,
  ) => Promise<StreamBuildChatTurnResult>;
  readonly onStageChange?: (stage: 'architect' | 'builder') => void;
  readonly onArchitectComplete?: (spec: string) => void;
  readonly onArchitectFallback?: () => void;
}

export interface RunTwoStageBarocadPipelineResult {
  readonly usedArchitect: boolean;
  readonly architectSpec: string | null;
  readonly builderResult: StreamBuildChatTurnResult;
  readonly aborted: boolean;
}

/**
 * Executes the true 2-stage AI Architect -> BaroCAD Builder pipeline for brand-new models.
 * - Follow-up edits (`currentSource` non-empty) skip Stage 1 and stay fast 1-turn.
 * - Stage 1 abort cancels Stage 2 cleanly; Stage 1 error stops cleanly; Stage 1 empty output
 *   falls back directly to Stage 2 with the raw user prompt so generation never hangs.
 */
export async function runTwoStageBarocadPipeline(
  options: RunTwoStageBarocadPipelineOptions,
): Promise<RunTwoStageBarocadPipelineResult> {
  const {
    prompt,
    currentSource,
    pin,
    referenceImageCount = 0,
    failedBarocad,
    signal,
    runArchitectTurn,
    runBuilderTurn,
    onStageChange,
    onArchitectComplete,
    onArchitectFallback,
  } = options;

  if (!shouldUseTwoStageArchitectPipeline(currentSource)) {
    onStageChange?.('builder');
    const builderPrompt = formatBarocadCodeFirstPrompt(
      prompt,
      currentSource,
      pin,
      referenceImageCount,
      null,
      failedBarocad,
    );
    const builderResult = await runBuilderTurn(builderPrompt, null);
    return {
      usedArchitect: false,
      architectSpec: null,
      builderResult,
      aborted: Boolean(signal?.aborted),
    };
  }

  onStageChange?.('architect');
  const architectPrompt = formatBarocadArchitectPrompt(prompt, pin, referenceImageCount);
  const archRes = await runArchitectTurn(architectPrompt);

  if (signal?.aborted) {
    return {
      usedArchitect: true,
      architectSpec: archRes.text.trim() || null,
      builderResult: archRes,
      aborted: true,
    };
  }

  if (!archRes.ok) {
    return {
      usedArchitect: true,
      architectSpec: null,
      builderResult: archRes,
      aborted: false,
    };
  }

  const trimmedSpec = archRes.text.trim();
  const architectSpec = trimmedSpec.length > 0 ? trimmedSpec : null;
  if (architectSpec) {
    onArchitectComplete?.(architectSpec);
  } else {
    onArchitectFallback?.();
  }

  if (signal?.aborted) {
    return {
      usedArchitect: true,
      architectSpec,
      builderResult: archRes,
      aborted: true,
    };
  }

  onStageChange?.('builder');
  const builderPrompt = formatBarocadCodeFirstPrompt(
    prompt,
    null,
    pin,
    referenceImageCount,
    architectSpec,
  );
  const builderResult = await runBuilderTurn(builderPrompt, architectSpec, archRes.session);
  return {
    usedArchitect: true,
    architectSpec,
    builderResult,
    aborted: Boolean(signal?.aborted),
  };
}
