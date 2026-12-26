import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  chatStatus,
  newChatBlobs,
  runServerTurn,
  type ChatBlobs,
  type ChatStatus,
  type TurnEvent,
} from '../chat/client';
import type { ViewportSnapshot } from '../chat/viewportSnapshot';
import { BAROCAD_SYSTEM_PROMPT } from './barocadCompiler';
import type { BuildPin } from './buildModeTypes';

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

export const BAROCAD_REFERENCE_IMAGE_HINT =
  'Reference photo/sketch attached: analyze its proportions, features, and dimensions carefully and synthesize an accurate parametric barocad model.';

const BAROCAD_PATCH_MIN_LINES = 35;

const BAROCAD_INCREMENTAL_PATCH_INSTRUCTION = [
  'Fast Incremental Patch Mode (optional for small follow-up edits on this >= 35-line model):',
  '- You MAY emit ONE compact ```barocad-patch ... ``` block containing ONLY changed or added declarations instead of rewriting the full script.',
  '- Single-line updates/additions: `param <name> = ...`, `let <name> = ...`, `material <name> ...`, `mate <id> ...`, `check ...`.',
  '- Block updates/additions (emit the complete indented block for any modified block): `part <name> ...:`, `subassembly <name> ...:`, `render:`, `study <name>:`.',
  '- Removals: `delete part <name>`, `delete mate <id>`, `delete repeat <target>`, or `delete check <expr>`. All untouched parts, subassemblies, repeats, mates, and studies are preserved automatically.',
  '- For full redesigns or structural re-organization, emit a complete ```barocad ... ``` block instead.',
].join('\n');

/** Wraps a user modeling request with the BaroCAD DSL prompt, prior source (if any), active Pin, and reference photo/sketch hint. */
export function formatBarocadCodeFirstPrompt(
  prompt: string,
  currentSource: string | null | undefined,
  pin?: BuildPin | null,
  referenceImageCount = 0,
): string {
  const userRequest = formatPromptWithPinMetadata(prompt, pin);
  const parts = [BAROCAD_SYSTEM_PROMPT];
  const trimmedSource = currentSource?.trim();
  if (trimmedSource) {
    parts.push(`Current BaroCAD model:\n\`\`\`barocad\n${trimmedSource}\n\`\`\``);
    if (trimmedSource.split(/\r?\n/).length >= BAROCAD_PATCH_MIN_LINES) {
      parts.push(BAROCAD_INCREMENTAL_PATCH_INSTRUCTION);
    }
  }
  if (referenceImageCount > 0) {
    parts.push(BAROCAD_REFERENCE_IMAGE_HINT);
  }
  parts.push(`User request:\n${userRequest}`);
  return parts.join('\n\n');
}

/** Builds a visual self-critique prompt with the current BaroCAD source and B-Rep telemetry. */
export function formatBarocadSelfImprovePrompt(
  currentSource: string,
  telemetrySummary: string,
): string {
  return [
    BAROCAD_SYSTEM_PROMPT,
    `Current BaroCAD model:\n\`\`\`barocad\n${currentSource.trim()}\n\`\`\``,
    `Live B-Rep diagnostics:\n${telemetrySummary}`,
    'Visual Self-Improve Request:\nInspect the attached live 3D render screenshot of your BaroCAD model. Identify visual or geometric defects (e.g. missing/tiny wheels, blocky silhouette, intersecting parts, flat lighting, harsh exposure) and output ONE improved ```barocad``` block with better proportions, smoother curves (`loft`/`fillet`/`mirror`), and tuned `material` and `render:` settings.',
  ].join('\n\n');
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

  const done = await runTurnFn({
    text: codeFirst ? prompt : formatPromptWithPinMetadata(prompt, activePin),
    doc,
    turns,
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
