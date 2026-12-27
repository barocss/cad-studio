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
  '1) 기능 & 전체 치수 (Envelope & Constraints): functional purpose, overall L x W x H (mm) envelope, ground contact plane (z = 0), wall thickness, and moving clearance (>= 0.5 mm).',
  '2) 파트 & 서브어셈블리 분해 (Component Tree & DRY Instancing): named physical parts and `subassembly` groups; explicitly mark repeated components (×2, ×4, ×N) to be defined once as `part` and instantiated via `place`/`repeat`, with exact contact/seating coordinates (no floating or interpenetrating parts).',
  '3) 기구학 & 하중 경로 (Kinematics, Mates & Structural Craft): joint types (`revolute`, `slider`, `cylindrical`), pivot axes, motion limits (min..max) with collision clearance, plus load-bearing and surface details (fillets, chamfers, ribs, gussets, recesses, vents, text markings, sculpted lofts/SubD/frames where fitting).',
  '4) 재질 & 스튜디오 룩 (PBR Palette): at least 3 distinct PBR materials (`base` hex, `metalness`, `roughness`, `clearcoat`/`opacity`) plus `render:` lighting/camera look.',
  '5) 빌드 전 검증 체크리스트 (Pre-Build Validation Contract): 3-5 concrete geometric invariants Stage 2 must uphold (e.g., grounded on z = 0, zero overlapping joints, DRY `part` instancing for repeated parts, manifold watertight geometry).',
].join('\n');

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

/** Builds the Stage 2 auto-repair prompt while preserving the Stage 1 Engineering Design Blueprint contract. */
export function formatBarocadRepairPrompt(
  errors: readonly string[],
  architectSpec?: string | null,
): string {
  const sections = [
    'The previous BaroCAD script failed B-Rep compilation/evaluation with these exact errors:',
    errors.map(e => `- ${e}`).join('\n'),
  ];
  const trimmedSpec = architectSpec?.trim();
  if (trimmedSpec) {
    sections.push(
      `Stage 1 Engineering Design Blueprint (preserve this planned architecture, part hierarchy, DRY instancing, materials, and mates while fixing the errors above):\n${trimmedSpec}`,
    );
  }
  sections.push(
    'Please fix the geometry/syntax errors (keep torus r < R*0.45 and fillet radii safely small) and output ONE corrected ```barocad ... ``` block.',
  );
  return sections.join('\n\n');
}
