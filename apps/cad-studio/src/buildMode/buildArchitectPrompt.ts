import type { BarocadDiagnostic } from './barocadCompiler';
import type { BarocadFaceDirection, BarocadStudySpec } from './barocadCompiler';
import { BAROCAD_DESIGN_CRAFT_PROMPT } from './buildDesignCraftContract';
import type { BuildPin } from './buildModeTypes';

/** Formats active Pin spatial metadata into the prompt text for `/api/chat/turn`. */
export function formatPromptWithPinMetadata(prompt: string, pin: BuildPin | null | undefined): string {
  if (!pin) return prompt;
  const pinMeta = [
    `pin=#${pin.number}`,
    `region="${pin.label}"`,
    `screen=(${Math.round(pin.screenX * 100)}%, ${Math.round(pin.screenY * 100)}%)`,
    `hint="${pin.worldHint}"`,
  ].join(', ');
  return `[Spatial Pin Context: ${pinMeta}]\n${prompt}`;
}

/**
 * Pure gate for the 2-stage AI Architect -> Builder pipeline.
 * Runs Stage 1 only for brand-new models (no existing `.barocad` source);
 * follow-up edits stay fast 1-turn `barocad-patch` / edit requests.
 */
export function shouldUseTwoStageArchitectPipeline(
  currentSource: string | null | undefined,
): boolean {
  return !currentSource || !currentSource.trim();
}

export const BAROCAD_ARCHITECT_REFERENCE_HINT =
  'Reference photo/sketch attached: analyze its proportions, features, and dimensions carefully and synthesize an accurate parametric barocad model.';

export const BAROCAD_ARCHITECT_SYSTEM_PROMPT = [
  'You are the Stage 1 AI CAD Design Architect (thinking & planning phase).',
  'Analyze the user request carefully and output ONE concise, structured Engineering Design Blueprint in the same language as the user (about 18-28 lines).',
  'Do NOT write ```barocad``` code, do NOT emit code fences, and do NOT ask clarifying questions — make sound engineering decisions with concrete numbers.',
  'Follow this exact 5-section Engineering Design Blueprint contract:',
  '1) 기능 & 전체 치수 (Envelope & Constraints): functional purpose, overall L x W x H (mm) envelope, ground contact plane (z = 0), wall thickness, and moving clearance (>= 0.5 mm), plus an explicit **전체 비율표** (humanoid/mecha 7.5-8.0 heads tall & legs 55-58% of height, aircraft/rotorcraft fuselage-to-rotor/wingspan ratio, vehicle wheelbase/track/ground clearance). Explicitly separate **가정값(Assumptions)** (e.g., desk thickness, payload, ambient clearance you assumed so the user can correct them in one sentence) from **계산 근거(Calculations)**.',
  '2) 파트 & 서브어셈블리 분해 (Component Tree & DRY Instancing): list **시그니처 앵커 5개** (unmistakable silhouette anchors readable across ISO/FRONT/RIGHT/TOP), named physical parts and `subassembly` groups, and an explicit repeated-component instancing map (×2, ×4, ×N defined once as `part`/`subassembly` and instantiated via `place`/`repeat` to stay well under the 2,048 features-per-part limit), with exact contact/seating coordinates (no floating or interpenetrating parts). **No Boxy Bricks (Industrial Design Primary Silhouette)**: primary exterior bodies, housings, and chassis MUST use sculpted silhouettes (`loft ... smooth=true`, `surface_loft`+`thicken`, `revolve`, tapered/chamfered `extrude` from `polygon ... corner_r`, or `subd_box`); reserve plain `box` strictly for internal brackets, ribs, and flat plates.',
  '3) 기구학 & 하중 경로 (Kinematics, Mates & 3-Layer Detail Hierarchy): explicit **구동 `mate` 관절 목록** (`revolute`, `slider`, `cylindrical`), pivot axes, motion limits (min..max) with collision clearance, plus **3-layer craft detail**: (Primary) sculpted/tapered proportions with stance, chamfers & fillets; (Secondary) recessed bezels (`subtract`), parting-line seam grooves, cooling vents (`vent`), real `bolt`/`nut`/`bearing`/`gear` hardware, knurled grips (`pattern`+`subtract`), and crisp `emboss`/`engrave` markings; (Tertiary) `flex_pipe` cables, rubber pads/feet, and optical/tinted lens accents where fitting. For every `slider` carriage moving along a rail/rod, cut a clearance bore (>= 0.5 mm radial gap) or offset outside the rail, and chain compound axes (e.g., X carrying Z carrying spindle) via explicit parent→child `mate` hierarchy so axes never hit contact-limit stops at 0 mm. Place `vent` features only on planar faces (`face=top`/`front`/`back`/`left`/`right`/`floor`), never curved cylindrical side walls. Include 1-2 machine-readable load case lines (working load + any installation/clamping preload) formatted exactly as:\n   - load_case: "작업 하중 20N (수직 -Z)" | force_n=20 | axis=-z | kind=working\n   - load_case: "클램프 장착 예압 15N (+0.8mm 벌어짐)" | force_n=15 | axis=x | kind=preload',
  '4) 재질 & 스튜디오 룩 (PBR Palette): 3-4 cohesive matte/satin/metallic primary tones + 1-2 crisp high-saturation micro-accent colors (optics, sensors, vents, dampers, nav lights; `base` hex, `metalness`, `roughness`, `clearcoat`/`opacity`) plus `render:` lighting/camera look.',
  '5) 빌드 전 검증 체크리스트 (Pre-Build Validation Contract): 3-5 concrete geometric invariants Stage 2 must uphold (e.g., grounded on z = 0, sculpted non-boxy exterior, zero overlapping joints, DRY `part` instancing for repeated parts under 2,048 features, manifold watertight geometry).',
  BAROCAD_DESIGN_CRAFT_PROMPT,
  'Quality Hygiene Rules: (a) Every declared `param` MUST be wired into geometry/placement expressions (`let`-derived Z-stack & footprints) — zero unused/dead params. (b) Stacked/mating parts (curtains-to-rings, posts-to-cornices, legs-to-frame) MUST derive contact Z/XY coordinates via `let` with zero unintentional floating gaps (> 1 mm). (c) **Real-World Flow Graph & Shared-Port Continuity**: for any piped, ducted, or mechanical system (engines, HVAC, hydraulics, trusses), write an explicit end-to-end connected flow graph (e.g., `intake -> turbo_comp -> charge_pipe -> throttle -> plenum -> runners -> head -> exhaust_manifold -> turbine -> downpipe`) and derive BOTH start & end points of every connecting pipe/runner/arm from shared `let` port coordinates — ZERO stub pipes hanging in mid-air and ZERO unattached floor pads/mounts without connecting brackets. (d) Interactive/ergonomic features (drawer fronts, handles, buttons, switches, ports) MUST sit flush with or proud of the outer frame for reachability. (e) `study` structural material MUST match the model\'s primary load-bearing frame material.',
].join('\n');

export type BuildRecommendedLoadCaseAxis = 'x' | '-x' | 'y' | '-y' | 'z' | '-z';
export type BuildRecommendedLoadCaseKind = 'working' | 'preload';

export interface BuildRecommendedLoadCase {
  readonly id: string;
  readonly label: string;
  readonly forceN: number;
  readonly axis: BuildRecommendedLoadCaseAxis;
  readonly kind: BuildRecommendedLoadCaseKind;
}

export const MAX_ARCHITECT_LOAD_FORCE_N = 100_000;
const VALID_LOAD_AXES = new Set<BuildRecommendedLoadCaseAxis>(['x', '-x', 'y', '-y', 'z', '-z']);

/**
 * Safely extracts machine-readable `load_case:` working and preload recommendations
 * from a Stage 1 Engineering Design Blueprint. Rejects NaN/non-positive forces and
 * clamps oversized finite values to `MAX_ARCHITECT_LOAD_FORCE_N`.
 */
export function parseArchitectLoadCases(
  spec: string | null | undefined,
): BuildRecommendedLoadCase[] {
  if (!spec) return [];
  const results: BuildRecommendedLoadCase[] = [];
  const seen = new Set<string>();

  for (const rawLine of spec.split(/\r?\n/)) {
    const match = rawLine.match(/load_case\s*:\s*(.+)/i);
    if (!match) continue;
    const body = match[1]!.trim();
    if (!body) continue;

    const segments = body.split('|').map(s => s.trim()).filter(Boolean);
    if (segments.length === 0) continue;

    let label = segments[0]!;
    const quoted = label.match(/^["'](.+?)["']$/);
    if (quoted) label = quoted[1]!.trim();
    if (!label || /force_n\s*=/i.test(label)) continue;

    const forceMatch = body.match(/force_n\s*=\s*([^\s|]+)/i);
    if (!forceMatch) continue;
    const rawForce = Number(forceMatch[1]);
    if (!Number.isFinite(rawForce) || rawForce <= 0) continue;
    const forceN = Math.round(Math.min(MAX_ARCHITECT_LOAD_FORCE_N, rawForce) * 10) / 10;

    const axisMatch = body.match(/axis\s*=\s*([+-]?[xyz])/i);
    const normalizedAxis = axisMatch
      ? axisMatch[1]!.toLowerCase().replace(/^\+/, '')
      : '-z';
    const axis: BuildRecommendedLoadCaseAxis = VALID_LOAD_AXES.has(
      normalizedAxis as BuildRecommendedLoadCaseAxis,
    )
      ? (normalizedAxis as BuildRecommendedLoadCaseAxis)
      : '-z';

    const kindMatch = body.match(/kind\s*=\s*(working|preload)/i);
    const kind: BuildRecommendedLoadCaseKind =
      kindMatch?.[1]?.toLowerCase() === 'preload' ? 'preload' : 'working';

    const dedupeKey = `${label}|${forceN}|${axis}|${kind}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      id: `lc-${results.length + 1}-${kind}-${axis}`,
      label,
      forceN,
      axis,
      kind,
    });
    if (results.length >= 6) break;
  }

  return results;
}

const AXIS_TO_LOAD_VECTOR: Readonly<
  Record<BuildRecommendedLoadCaseAxis, readonly [number, number, number]>
> = {
  x: [1, 0, 0],
  '-x': [-1, 0, 0],
  y: [0, 1, 0],
  '-y': [0, -1, 0],
  z: [0, 0, 1],
  '-z': [0, 0, -1],
};

const AXIS_TO_FACE_ON: Readonly<Record<BuildRecommendedLoadCaseAxis, BarocadFaceDirection>> = {
  '-z': 'top',
  z: 'bottom',
  x: 'left',
  '-x': 'right',
  y: 'front',
  '-y': 'back',
};

/** Converts an AI-recommended working/preload case into a runnable `BarocadStudySpec`. */
export function buildStudySpecFromRecommendedLoadCase(
  loadCase: BuildRecommendedLoadCase,
  baseStudy?: BarocadStudySpec | null,
): BarocadStudySpec {
  const on = AXIS_TO_FACE_ON[loadCase.axis];
  const baseFixes: readonly BarocadFaceDirection[] =
    baseStudy?.fixes && baseStudy.fixes.length > 0 ? baseStudy.fixes : ['bottom'];
  const fixes: readonly BarocadFaceDirection[] = baseFixes.includes(on)
    ? on === 'bottom'
      ? ['left']
      : ['bottom']
    : baseFixes;
  return {
    name: loadCase.id,
    material: baseStudy?.material ?? 'aluminum',
    fixes,
    loads: [
      {
        forceN: loadCase.forceN,
        on,
        dir: AXIS_TO_LOAD_VECTOR[loadCase.axis],
      },
    ],
  };
}

/** Formats the domain-agnostic Stage 1 AI Architect blueprint prompt for a brand-new 3D model request. */
export function formatBarocadArchitectPrompt(
  prompt: string,
  pin?: BuildPin | null,
  referenceImageCount = 0,
): string {
  const userRequest = formatPromptWithPinMetadata(prompt, pin);
  const parts = [BAROCAD_ARCHITECT_SYSTEM_PROMPT];
  if (referenceImageCount > 0) {
    parts.push(BAROCAD_ARCHITECT_REFERENCE_HINT);
  }
  parts.push(`User request:\n${userRequest}`);
  return parts.join('\n\n');
}

export const MAX_COMPILE_HEAL_ATTEMPTS = 3;

const REPEATED_ERROR_ESCALATION_HINT =
  'Previous repair attempt produced the exact same compiler error — try a DIFFERENT fix that directly addresses the literal error requirement (e.g. add explicit `depth=`, adjust parameters, or move/remove the failing feature).';

/** Builds error-specific surgical repair hints so self-heal fixes exact compiler refusals in 1 pass. */
export function buildTargetedBarocadRepairRecipes(errors: readonly string[]): readonly string[] {
  const joined = errors.join('\n');
  const tips: string[] = [];
  if (/vent\b[\s\S]*?(rimWidth|opening area|rib_w|slot)/i.test(joined)) {
    tips.push(
      '`vent` opening error: ensure `w >= 14`, `h >= 6`, `rim_w <= 0.8`, `rib_w <= 1.2` (with fewer slots `count <= 6`), OR remove the `vent` from thin caps (`h < 8`) / small radii (`r < 25`).',
    );
  }
  if (/flex_pipe|min_bend_r|sag|curvature/i.test(joined)) {
    tips.push(
      '`flex_pipe` error: declare `flex_pipe` inside a `part` (never directly inside a `subassembly`), set `sag=0` (or remove `sag`) on near-vertical spans, omit oversized `min_bend_r`, or switch to a rigid `pipe ... r=... corner_r=...`.',
    );
  }
  if (/\bpipe\b[\s\S]*?(bend|radius|self[- ]?intersect|sweep|corner_r)|path bends too tightly|reduce profile size or increase the path bend radius/i.test(joined)) {
    tips.push(
      'Path bend-radius error (applies to BOTH `pipe` AND `flex_pipe` AND `sweep`!): inspect every `pipe` AND `flex_pipe` in the draft; for `flex_pipe`, set `sag=0` (or remove `sag`) and reduce `r` (or replace short/steep `flex_pipe` runs like oil feeds with straight `strut` + `sphere` elbow joints); for `pipe`, keep `bend_r` / `corner_r >= outer_r * 1.5` and space consecutive waypoints `>= 3 * outer_r` apart.',
    );
  }
  if (/\bmate\b[\s\S]*?(not found|unknown|subassembly|target|instance|part)/i.test(joined)) {
    tips.push(
      '`mate` target error: promote articulated linked instances out of nested `subassembly` blocks into top-level `place <template> as <alias>` declarations so `mate` can resolve both aliases directly.',
    );
  }
  if (/tessellation:.*does not lie on its surface|revolve\b[\s\S]*?(degenerate|seam|axis)/i.test(joined)) {
    tips.push(
      'B-Rep tessellation seam error: keep every `revolve` profile vertex at radial offset `>= 0.5 mm` from the spin axis (never exactly `x=0` or `r=0`), avoid `engrave`/`fillet`/`subtract` directly across a `revolve` seam line, or replace ALL failing `revolve` solids (bases, shades, yokes) with stacked analytic `cylinder`/`cone` solids.',
    );
  }
  if (/planar face could not be triangulated|could not be triangulat|earcut/i.test(joined)) {
    tips.push(
      'Planar triangulation error: replace concave multi-vertex `polygon` / U-groove profiles (8+ vertices, especially with `corner_r`) with stacked convex `cylinder`/`box`/`extrude` primitives (or keep `corner_r < minEdgeLen * 0.35` with zero self-touching edges), and ensure `loft` cross-sections match vertex count and stay simple/non-self-intersecting.',
    );
  }
  return tips;
}

export interface BarocadRepairPromptOptions {
  /** Machine-readable refusal diagnostics from `BarocadCompileFailure.diagnostic` or `BarocadVerificationReport.diagnostics`. */
  readonly diagnostics?: readonly BarocadDiagnostic[];
  /** Non-fatal warning diagnostics from `BarocadCompileSuccess.warningDiagnostics`. */
  readonly warningDiagnostics?: readonly BarocadDiagnostic[];
}

/** Formats a single `BarocadDiagnostic` with its `kind`, optional line, and structured `remediation` hint. */
export function formatBarocadDiagnosticLine(diag: BarocadDiagnostic): string {
  const location = diag.line !== undefined ? ` (line ${diag.line})` : '';
  const severitySuffix =
    diag.severity && diag.severity !== 'error' ? `/${diag.severity}` : '';
  const parts = [`[${diag.kind}${severitySuffix}]${location}: ${diag.message}`];
  if (diag.coplanarOverlap) {
    const { bodies, plane, areaMm2 } = diag.coplanarOverlap;
    parts.push(
      `coplanarOverlap(bodies=[${bodies[0]}, ${bodies[1]}], plane=${plane.axis}@${plane.offset}mm, area=${areaMm2}mm^2)`,
    );
  }
  const rem = diag.remediation;
  if (rem) {
    const details: string[] = [`action=${rem.action}`];
    if (rem.parameter) {
      details.push(`parameter=${rem.parameter}`);
    }
    if (rem.suggestedParameter) {
      details.push(`suggestedParameter=${rem.suggestedParameter}`);
    }
    if (rem.suggestedReference) {
      details.push(`suggestedReference=${rem.suggestedReference}`);
    }
    if (rem.suggestedValue !== undefined) {
      details.push(`suggestedValue=${rem.suggestedValue}`);
    }
    if (rem.candidates && rem.candidates.length > 0) {
      details.push(`candidates=[${rem.candidates.join(', ')}]`);
    }
    const hintText = rem.hint?.trim();
    parts.push(
      hintText
        ? `remediation(${details.join(', ')}): ${hintText}`
        : `remediation(${details.join(', ')})`,
    );
  }
  return `- ${parts.join(' | ')}`;
}

/** Builds the Stage 2 auto-repair prompt while preserving the Stage 1 Engineering Design Blueprint contract. */
export function formatBarocadRepairPrompt(
  errors: readonly string[],
  architectSpec?: string | null,
  failedSource?: string | null,
  escalateOnRepeat = false,
  options?: BarocadRepairPromptOptions,
): string {
  const sections = [
    'The previous BaroCAD script failed B-Rep compilation/evaluation with these exact errors:',
    errors.map(e => `- ${e}`).join('\n'),
  ];
  const isInfoDiag = (d: BarocadDiagnostic) => d.kind === 'info' || d.severity === 'info';
  const isNonBlockingWarning = (d: BarocadDiagnostic) =>
    !isInfoDiag(d) && (d.kind === 'coplanar_overlap' || d.severity === 'warning');
  const allDiagnostics = options?.diagnostics?.filter(Boolean) ?? [];
  const infoDiagnostics = allDiagnostics.filter(isInfoDiag);
  const promotedWarnings = allDiagnostics.filter(isNonBlockingWarning);
  const structuredDiagnostics = allDiagnostics.filter(
    d => !isInfoDiag(d) && !isNonBlockingWarning(d),
  );
  if (structuredDiagnostics.length > 0) {
    sections.push(
      `Structured Diagnostics & Remediation Hints:\n${structuredDiagnostics.map(formatBarocadDiagnosticLine).join('\n')}`,
    );
  }
  const allWarningDiagnostics = options?.warningDiagnostics?.filter(Boolean) ?? [];
  const infoWarnings = allWarningDiagnostics.filter(isInfoDiag);
  const warningDiagnostics = [
    ...promotedWarnings,
    ...allWarningDiagnostics.filter(d => !isInfoDiag(d)),
  ];
  if (warningDiagnostics.length > 0) {
    sections.push(
      `Structured Warning Diagnostics:\n${warningDiagnostics.map(formatBarocadDiagnosticLine).join('\n')}`,
    );
  }
  const allInfoNotes = [...infoDiagnostics, ...infoWarnings];
  if (allInfoNotes.length > 0) {
    sections.push(
      `Informational Notes (non-blocking — do not rewrite working geometry for these):\n${allInfoNotes.map(formatBarocadDiagnosticLine).join('\n')}`,
    );
  }
  const targetedRecipes = buildTargetedBarocadRepairRecipes(errors);
  if (targetedRecipes.length > 0) {
    sections.push(`Targeted Compiler Fix Rules:\n${targetedRecipes.map(r => `- ${r}`).join('\n')}`);
  }
  if (escalateOnRepeat) {
    sections.push(`ESCALATION: ${REPEATED_ERROR_ESCALATION_HINT}`);
  }
  const trimmedSource = failedSource?.trim();
  if (trimmedSource) {
    sections.push(`Latest failing BaroCAD draft:\n\`\`\`barocad\n${trimmedSource}\n\`\`\``);
  }
  const trimmedSpec = architectSpec?.trim();
  if (trimmedSpec) {
    sections.push(
      `Stage 1 Engineering Design Blueprint (preserve this planned architecture, part hierarchy, DRY instancing, materials, and mates while fixing the errors above):\n${trimmedSpec}`,
    );
  }
  sections.push(
    'Please fix the geometry/syntax errors (keep torus r < R*0.45, fillet radii safely small, planar `vent` strictly on roomy faces with `h >= 6` / `rim_w <= 0.8`, top-level `place` for articulated `mate` targets, `flex_pipe` inside a `part` with `sag=0` on near-vertical spans, and keep `pipe` bend radius > outer radius). STRONGLY prefer emitting ONE compact ```barocad-patch ... ``` block containing ONLY the failing `part`/`place`/`mate`/`vent`/`param` declarations (or `delete <kind> <id>`) instead of rewriting untouched parts; emit a full ```barocad ... ``` block only if almost every block must change.',
  );
  return sections.join('\n\n');
}

export type BoundedCompileVerifyShape =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
      readonly diagnostics?: readonly BarocadDiagnostic[];
      readonly warningDiagnostics?: readonly BarocadDiagnostic[];
    };

export interface BoundedCompileHealLoopOptions<
  TVerified extends BoundedCompileVerifyShape,
> {
  readonly initialCode: string;
  readonly initialText: string;
  readonly initialVerified: TVerified;
  readonly initialPatchWarnings?: readonly string[];
  readonly architectSpec?: string | null;
  readonly maxAttempts?: number;
  readonly signal?: AbortSignal;
  readonly onAttemptStart?: (attempt: number, maxAttempts: number, errors: readonly string[]) => void;
  readonly runRepairTurn: (
    repairPrompt: string,
    attempt: number,
    currentCode: string,
  ) => Promise<{ readonly ok: boolean; readonly text: string }>;
  readonly applyRepairResponse: (
    currentCode: string,
    responseText: string,
  ) => {
    readonly code: string;
    readonly verified: TVerified;
    readonly patchWarnings: readonly string[];
  } | null;
  readonly stripFences: (text: string) => string;
}

export interface BoundedCompileHealLoopResult<
  TVerified extends BoundedCompileVerifyShape,
> {
  readonly code: string;
  readonly text: string;
  readonly verified: TVerified;
  readonly patchWarnings: readonly string[];
  readonly attemptsUsed: number;
  readonly repeatedErrorStopped: boolean;
  readonly aborted: boolean;
}

/**
 * Runs up to `MAX_COMPILE_HEAL_ATTEMPTS` (default 3) targeted compile-repair attempts.
 * Respects `AbortSignal`, escalates the next attempt when the first repair repeats the
 * identical error, and stops early only if the same error repeats twice across repair attempts.
 */
export async function runBoundedCompileHealLoop<
  TVerified extends BoundedCompileVerifyShape,
>(
  options: BoundedCompileHealLoopOptions<TVerified>,
): Promise<BoundedCompileHealLoopResult<TVerified>> {
  const maxAttempts = options.maxAttempts ?? MAX_COMPILE_HEAL_ATTEMPTS;
  let code = options.initialCode;
  let text = options.initialText;
  let verified = options.initialVerified;
  let patchWarnings = options.initialPatchWarnings ?? [];
  let attemptsUsed = 0;
  let repeatedErrorStopped = false;
  let lastErrorKey = '';
  let consecutiveSameRepairError = 0;

  while (!verified.ok && attemptsUsed < maxAttempts) {
    if (options.signal?.aborted) {
      return {
        code,
        text,
        verified,
        patchWarnings,
        attemptsUsed,
        repeatedErrorStopped,
        aborted: true,
      };
    }

    const errorKey = verified.errors.map(e => e.trim()).filter(Boolean).join('\n');
    let escalateOnRepeat = false;
    if (errorKey && errorKey === lastErrorKey) {
      consecutiveSameRepairError += 1;
      if (consecutiveSameRepairError >= 2) {
        repeatedErrorStopped = true;
        break;
      }
      escalateOnRepeat = true;
    } else {
      consecutiveSameRepairError = 0;
    }
    lastErrorKey = errorKey;

    attemptsUsed += 1;
    options.onAttemptStart?.(attemptsUsed, maxAttempts, verified.errors);
    const promptOptions =
      verified.diagnostics || verified.warningDiagnostics
        ? {
            ...(verified.diagnostics ? { diagnostics: verified.diagnostics } : {}),
            ...(verified.warningDiagnostics
              ? { warningDiagnostics: verified.warningDiagnostics }
              : {}),
          }
        : undefined;
    const repairPrompt = formatBarocadRepairPrompt(
      verified.errors,
      options.architectSpec,
      code,
      escalateOnRepeat,
      promptOptions,
    );
    const healed = await options.runRepairTurn(repairPrompt, attemptsUsed, code);
    if (options.signal?.aborted) {
      return {
        code,
        text,
        verified,
        patchWarnings,
        attemptsUsed,
        repeatedErrorStopped,
        aborted: true,
      };
    }
    if (!healed.ok) break;

    text = mergeRepairProseWithSummary(
      options.stripFences(text),
      options.stripFences(healed.text),
    );
    const applied = options.applyRepairResponse(code, healed.text);
    if (!applied) break;
    code = applied.code;
    verified = applied.verified;
    patchWarnings = applied.patchWarnings;
  }

  return {
    code,
    text,
    verified,
    patchWarnings,
    attemptsUsed,
    repeatedErrorStopped,
    aborted: Boolean(options.signal?.aborted),
  };
}

export const MAX_PHYSICS_HEAL_ATTEMPTS = 2;

export interface PhysicsHealGateCounts {
  readonly gate2Passed: boolean;
  readonly gate3Passed: boolean;
  readonly failureCount: number;
}

export interface BoundedPhysicsHealLoopOptions<TState> {
  readonly initialState: TState;
  readonly getCounts: (state: TState) => PhysicsHealGateCounts;
  readonly formatDiagnostic: (state: TState) => string;
  readonly maxAttempts?: number;
  readonly signal?: AbortSignal;
  readonly onAttemptStart?: (attempt: number, maxAttempts: number) => void;
  readonly runRepairAttempt: (
    currentState: TState,
    diagnostic: string,
    attempt: number,
  ) => Promise<TState | null>;
}

export interface BoundedPhysicsHealLoopResult<TState> {
  readonly state: TState;
  readonly attemptsUsed: number;
  readonly noImprovementStopped: boolean;
  readonly aborted: boolean;
}

/**
 * Runs up to `MAX_PHYSICS_HEAL_ATTEMPTS` (default 2) bounded physics/kinematics self-heal passes.
 * Stops early as soon as Gate 2 + Gate 3 both pass, on `AbortSignal`, or if a subsequent pass
 * fails to reduce the failure count relative to the previous pass (retaining the better state).
 */
export async function runBoundedPhysicsHealLoop<TState>(
  options: BoundedPhysicsHealLoopOptions<TState>,
): Promise<BoundedPhysicsHealLoopResult<TState>> {
  const maxAttempts = options.maxAttempts ?? MAX_PHYSICS_HEAL_ATTEMPTS;
  let state = options.initialState;
  let counts = options.getCounts(state);
  let attemptsUsed = 0;
  let noImprovementStopped = false;

  while ((!counts.gate2Passed || !counts.gate3Passed) && attemptsUsed < maxAttempts) {
    if (options.signal?.aborted) {
      return { state, attemptsUsed, noImprovementStopped, aborted: true };
    }
    const prevFailureCount = counts.failureCount;
    attemptsUsed += 1;
    options.onAttemptStart?.(attemptsUsed, maxAttempts);
    const nextState = await options.runRepairAttempt(
      state,
      options.formatDiagnostic(state),
      attemptsUsed,
    );
    if (options.signal?.aborted) {
      return { state, attemptsUsed, noImprovementStopped, aborted: true };
    }
    if (!nextState) break;

    const nextCounts = options.getCounts(nextState);
    const improved =
      (nextCounts.gate2Passed && nextCounts.gate3Passed)
      || nextCounts.failureCount < prevFailureCount;
    if (improved) {
      state = nextState;
      counts = nextCounts;
    } else if (attemptsUsed >= 2) {
      noImprovementStopped = true;
      break;
    } else {
      state = nextState;
      counts = nextCounts;
    }
  }

  return {
    state,
    attemptsUsed,
    noImprovementStopped,
    aborted: Boolean(options.signal?.aborted),
  };
}

/** Preserves the original Stage 2 model summary and appends any distinct auto-repair note as a compact suffix. */
export function mergeRepairProseWithSummary(
  initialProse: string,
  healedProse: string,
): string {
  const base = initialProse.trim();
  const repair = healedProse.trim();
  if (!base) return repair;
  if (!repair || repair === base) return base;
  return `${base}\n\n${repair}`;
}

/** Builds a targeted physics/kinematics self-heal prompt using exact Gate 2/3 blocker diagnostics while preserving the Stage 1 blueprint. */
export function formatBarocadPhysicsHealPrompt(
  currentSource: string,
  diagnostic: string,
  architectSpec?: string | null,
): string {
  const sections = [
    'Automated physics & kinematics checks failed on the compiled BaroCAD model below:',
    `Current BaroCAD model:\n\`\`\`barocad\n${currentSource.trim()}\n\`\`\``,
    `Exact failure diagnostics:\n${diagnostic.trim()}`,
  ];
  const trimmedSpec = architectSpec?.trim();
  if (trimmedSpec) {
    sections.push(
      `Stage 1 Engineering Design Blueprint (preserve the intended design, materials, DRY instancing, and overall proportions while fixing clearances and mate chains):\n${trimmedSpec}`,
    );
  }
  sections.push(
    'Fix instructions:\n- For every blocked `slider` carriage moving along a rail/rod, cut a clearance bore (>= 0.5 mm radial gap) or offset the carriage cleanly outside the rail.\n- Chain compound axes (e.g. X carrying Z carrying spindle) via explicit parent→child `mate` hierarchy.\n- Eliminate static interpenetration between moving and stationary bodies without deleting functional parts.\n- STRONGLY prefer emitting ONE compact ```barocad-patch ... ``` block modifying ONLY the blocked/overlapping `part`/`place`/`mate`/`param` declarations (leaving untouched parts intact); emit a full ```barocad ... ``` block only if structural reorganization is required.\n- Include a 1-sentence note summarizing what clearance/mate changed.',
  );
  return sections.join('\n\n');
}
