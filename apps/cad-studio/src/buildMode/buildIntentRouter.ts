import { formatBarocadPartTelemetryForAi, runTwoStageBarocadPipeline, type RunTwoStageBarocadPipelineResult, type StreamBuildChatTurnResult } from './buildChatSseBridge';
import { formatPromptWithPinMetadata } from './buildArchitectPrompt';
import type {
  BuildChatIntentMode,
  BuildFailedBarocadDraft,
  BuildPin,
  BuildResolvedIntent,
} from './buildModeTypes';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BarocadCheckResult } from './barocadCompiler';

const VALID_INTENTS: ReadonlySet<BuildResolvedIntent> = new Set([
  'new_model',
  'edit_model',
  'chat_qa',
]);

export const BUILD_INTENT_ROUTER_SYSTEM_PROMPT = [
  'You are a fast 3-way intent classifier for BaroCSS CAD Studio Build Mode.',
  'Classify the user message into exactly ONE intent and reply with ONLY strict JSON (no markdown fences, no prose):',
  '{"intent":"new_model"|"edit_model"|"chat_qa","reason":"<brief 3-8 word phrase>"}',
  'Definitions:',
  '- "new_model": user wants to build/design/generate a brand-new 3D object, OR switches topic to a completely different product/model unrelated to the current model, OR asks to start over from scratch with a new design.',
  '- "edit_model": user wants to modify, resize, refine, add/remove features, adjust materials/lighting/mates, fix errors, or optimize performance on the CURRENT 3D model.',
  '- "chat_qa": user asks a general CAD/engineering/material/manufacturing question, asks for explanation/review/critique/advice about the current model without asking to generate or modify geometry, or sends a greeting / asks what the app can do.',
].join('\n');

export const BUILD_CHAT_QA_SYSTEM_PROMPT = [
  'You are a knowledgeable mechanical & CAD engineering advisor inside BaroCSS CAD Studio.',
  'Respond concisely and helpfully in the same language as the user.',
  'IMPORTANT: This is a read-only Q&A / design consultation turn. Do NOT output ```barocad``` or ```barocad-patch``` code blocks, do NOT claim to have modified the 3D viewport, and do NOT emit tool calls.',
  'When a current model summary is provided below, reference its real dimensions, parts, materials, or trade-offs accurately. If the user later wants to apply a change, briefly suggest switching to Edit or asking directly.',
].join('\n');

export interface ParsedIntentRouterResult {
  readonly intent: BuildResolvedIntent;
  readonly reason: string;
  readonly fallback: boolean;
}

export interface ResolveBuildChatIntentOptions {
  readonly intentMode: BuildChatIntentMode;
  readonly prompt: string;
  readonly currentSource: string | null | undefined;
  readonly fileName?: string;
  readonly signal?: AbortSignal;
  readonly runClassifierTurn: (classifierPrompt: string) => Promise<StreamBuildChatTurnResult>;
}

export interface ResolveBuildChatIntentResult {
  readonly intent: BuildResolvedIntent;
  readonly reason: string;
  readonly usedClassifier: boolean;
  readonly fallback: boolean;
  readonly aborted: boolean;
}

/**
 * Extracts a compact read-only summary (declared part/subassembly/frame names + line count)
 * from the active `.barocad` source so the intent classifier and Q&A advisor understand what
 * is currently loaded without resending huge scripts during classification.
 */
export function summarizeCurrentModelForRouter(
  currentSource: string | null | undefined,
  fileName?: string,
): string | null {
  const trimmed = currentSource?.trim();
  if (!trimmed) return null;
  const lines = trimmed.split(/\r?\n/);
  const declared: string[] = [];
  const seen = new Set<string>();
  for (const raw of lines) {
    const m = raw.match(/^\s*(?:part|subassembly|frame)\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (m && !seen.has(m[1]!)) {
      seen.add(m[1]!);
      declared.push(m[1]!);
      if (declared.length >= 12) break;
    }
  }
  const titlePart = fileName?.trim() ? `file="${fileName.trim()}", ` : '';
  const namesPart = declared.length > 0 ? `parts=[${declared.join(', ')}], ` : '';
  return `Active model: ${titlePart}${namesPart}${lines.length} lines`;
}

/** Builds the tiny fast LLM classifier prompt (`auto` mode only). */
export function formatIntentRouterPrompt(
  userPrompt: string,
  currentSource: string | null | undefined,
  fileName?: string,
): string {
  const summary = summarizeCurrentModelForRouter(currentSource, fileName);
  const parts = [BUILD_INTENT_ROUTER_SYSTEM_PROMPT];
  if (summary) {
    parts.push(`${summary}\nChoose one of: "new_model", "edit_model", "chat_qa".`);
  } else {
    parts.push('No active 3D model is loaded yet (empty editor).\nChoose one of: "new_model", "chat_qa".');
  }
  parts.push(`User message:\n${userPrompt.trim()}`);
  return parts.join('\n\n');
}

export interface FormatChatQaAdvisorPromptOptions {
  readonly pin?: BuildPin | null;
  readonly bodies?: readonly BodyResult[];
  readonly checks?: readonly Pick<BarocadCheckResult, 'expr' | 'passed' | 'lhs' | 'rhs'>[];
  readonly doc?: StudioDoc;
  readonly fileName?: string;
  readonly failedBarocad?: BuildFailedBarocadDraft | null;
}

/** Builds a read-only CAD engineering advisor prompt for `chat_qa` turns. */
export function formatChatQaAdvisorPrompt(
  userPrompt: string,
  currentSource: string | null | undefined,
  options: FormatChatQaAdvisorPromptOptions = {},
): string {
  const sections = [BUILD_CHAT_QA_SYSTEM_PROMPT];
  const failedDraft = options.failedBarocad;
  if (failedDraft?.source?.trim()) {
    sections.push(
      [
        'Most recent generation attempt FAILED to compile (NOT active in viewport).',
        'IMPORTANT: If the user asks to see, inspect, explain, or debug the failed/error code, reference THIS failed draft and error — NOT the older active model below.',
        `Compile error: ${failedDraft.error}`,
        `Failed .barocad draft (read-only):\n${failedDraft.source.trim()}`,
      ].join('\n'),
    );
  }
  const trimmedSource = currentSource?.trim();
  const summary = summarizeCurrentModelForRouter(trimmedSource, options.fileName);
  if (summary) {
    sections.push(`Current model context (read-only):\n${summary}`);
  }
  if (trimmedSource) {
    sections.push(`Active .barocad source (read-only reference):\n${trimmedSource}`);
  }
  if (options.bodies && options.bodies.length > 0) {
    const telemetry = formatBarocadPartTelemetryForAi(
      options.bodies,
      options.checks ?? [],
      options.doc,
    );
    sections.push(`Evaluated part telemetry (read-only):\n${telemetry}`);
  }
  sections.push(`User question:\n${formatPromptWithPinMetadata(userPrompt, options.pin)}`);
  return sections.join('\n\n');
}

function extractJsonObjectCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1]!.trim() : trimmed;
  if (body.startsWith('{') && body.endsWith('}')) return body;
  const firstBrace = body.indexOf('{');
  const lastBrace = body.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return body.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

/**
 * Safely parses the LLM classifier's JSON response.
 * Falls back to `edit_model` when a model is already loaded (otherwise `new_model`)
 * on any malformed, empty, or out-of-enum response.
 */
export function parseIntentRouterResponse(
  rawText: string | null | undefined,
  hasCurrentModel: boolean,
): ParsedIntentRouterResult {
  const fallbackIntent: BuildResolvedIntent = hasCurrentModel ? 'edit_model' : 'new_model';
  const candidate = rawText ? extractJsonObjectCandidate(rawText) : null;
  if (!candidate) {
    return { intent: fallbackIntent, reason: 'fallback-no-json', fallback: true };
  }
  try {
    const parsed = JSON.parse(candidate) as { intent?: unknown; reason?: unknown };
    const rawIntent = typeof parsed?.intent === 'string' ? parsed.intent.trim() : '';
    if (!VALID_INTENTS.has(rawIntent as BuildResolvedIntent)) {
      return { intent: fallbackIntent, reason: 'fallback-invalid-intent', fallback: true };
    }
    const resolved: BuildResolvedIntent =
      rawIntent === 'edit_model' && !hasCurrentModel
        ? 'new_model'
        : (rawIntent as BuildResolvedIntent);
    const reason =
      typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
        ? parsed.reason.trim()
        : resolved === rawIntent
          ? 'classified'
          : 'empty-editor-fallback';
    return { intent: resolved, reason, fallback: false };
  } catch {
    return { intent: fallbackIntent, reason: 'fallback-parse-error', fallback: true };
  }
}

/**
 * Resolves the effective 3-way intent:
 * - Explicit user selection (`new_model` / `edit_model` / `chat_qa`) skips the classifier completely.
 * - `auto` mode invokes the fast LLM classifier with zero keyword/regex branching.
 */
export async function resolveBuildChatIntent(
  options: ResolveBuildChatIntentOptions,
): Promise<ResolveBuildChatIntentResult> {
  const { intentMode, prompt, currentSource, fileName, signal, runClassifierTurn } = options;
  const hasCurrentModel = Boolean(currentSource && currentSource.trim().length > 0);

  if (intentMode !== 'auto') {
    if (intentMode === 'edit_model' && !hasCurrentModel) {
      return {
        intent: 'new_model',
        reason: 'empty-editor-fallback',
        usedClassifier: false,
        fallback: false,
        aborted: false,
      };
    }
    return {
      intent: intentMode,
      reason: 'explicit-mode',
      usedClassifier: false,
      fallback: false,
      aborted: false,
    };
  }

  const classifierPrompt = formatIntentRouterPrompt(prompt, currentSource, fileName);
  const res = await runClassifierTurn(classifierPrompt);
  if (signal?.aborted) {
    return {
      intent: hasCurrentModel ? 'edit_model' : 'new_model',
      reason: 'aborted',
      usedClassifier: true,
      fallback: true,
      aborted: true,
    };
  }
  if (!res.ok) {
    return {
      intent: hasCurrentModel ? 'edit_model' : 'new_model',
      reason: 'fallback-classifier-error',
      usedClassifier: true,
      fallback: true,
      aborted: false,
    };
  }
  const parsed = parseIntentRouterResponse(res.text, hasCurrentModel);
  return {
    intent: parsed.intent,
    reason: parsed.reason,
    usedClassifier: true,
    fallback: parsed.fallback,
    aborted: false,
  };
}

export interface RunThreeWayBuildPipelineOptions {
  readonly intentMode: BuildChatIntentMode;
  readonly prompt: string;
  readonly currentSource: string | null | undefined;
  readonly fileName?: string;
  readonly pin?: BuildPin | null;
  readonly referenceImageCount?: number;
  readonly bodies?: readonly BodyResult[];
  readonly checks?: readonly Pick<BarocadCheckResult, 'expr' | 'passed' | 'lhs' | 'rhs'>[];
  readonly doc?: StudioDoc;
  readonly failedBarocad?: BuildFailedBarocadDraft | null;
  readonly signal?: AbortSignal;
  readonly runClassifierTurn: (classifierPrompt: string) => Promise<StreamBuildChatTurnResult>;
  readonly runQaTurn: (qaPrompt: string) => Promise<StreamBuildChatTurnResult>;
  readonly runArchitectTurn: (architectPrompt: string) => Promise<StreamBuildChatTurnResult>;
  readonly runBuilderTurn: (
    builderPrompt: string,
    architectSpec: string | null,
    architectSession?: string,
  ) => Promise<StreamBuildChatTurnResult>;
  readonly onClassifying?: () => void;
  readonly onIntentResolved?: (resolved: ResolveBuildChatIntentResult) => void;
  readonly onStageChange?: (stage: 'architect' | 'builder' | 'qa') => void;
  readonly onArchitectComplete?: (spec: string) => void;
  readonly onArchitectFallback?: () => void;
}

export type RunThreeWayBuildPipelineResult =
  | {
      readonly resolvedIntent: BuildResolvedIntent;
      readonly usedClassifier: boolean;
      readonly aborted: true;
    }
  | {
      readonly resolvedIntent: 'chat_qa';
      readonly usedClassifier: boolean;
      readonly aborted: false;
      readonly qaResult: StreamBuildChatTurnResult;
    }
  | {
      readonly resolvedIntent: 'new_model' | 'edit_model';
      readonly usedClassifier: boolean;
      readonly aborted: false;
      readonly effectiveSource: string | null;
      readonly pipeline: RunTwoStageBarocadPipelineResult;
    };

/**
 * Executes the complete 3-way AI Intent Router pipeline:
 * - `chat_qa`: read-only prose advisor (preserves the active model untouched)
 * - `new_model`: drops any prior `currentSource` and runs Stage 1 Architect -> Stage 2 Builder
 * - `edit_model`: keeps `currentSource` and runs Stage 2 incremental edit directly
 */
export async function runThreeWayBuildPipeline(
  options: RunThreeWayBuildPipelineOptions,
): Promise<RunThreeWayBuildPipelineResult> {
  const {
    intentMode,
    prompt,
    currentSource,
    fileName,
    pin,
    referenceImageCount = 0,
    bodies,
    checks,
    doc,
    failedBarocad,
    signal,
    runClassifierTurn,
    runQaTurn,
    runArchitectTurn,
    runBuilderTurn,
    onClassifying,
    onIntentResolved,
    onStageChange,
    onArchitectComplete,
    onArchitectFallback,
  } = options;

  if (intentMode === 'auto') {
    onClassifying?.();
  }

  const resolved = await resolveBuildChatIntent({
    intentMode,
    prompt,
    currentSource,
    fileName,
    signal,
    runClassifierTurn,
  });

  if (resolved.aborted || signal?.aborted) {
    return {
      resolvedIntent: resolved.intent,
      usedClassifier: resolved.usedClassifier,
      aborted: true,
    };
  }

  onIntentResolved?.(resolved);

  if (resolved.intent === 'chat_qa') {
    onStageChange?.('qa');
    const qaPrompt = formatChatQaAdvisorPrompt(prompt, currentSource, {
      pin,
      bodies,
      checks,
      doc,
      fileName,
      failedBarocad,
    });
    const qaResult = await runQaTurn(qaPrompt);
    if (signal?.aborted) {
      return {
        resolvedIntent: 'chat_qa',
        usedClassifier: resolved.usedClassifier,
        aborted: true,
      };
    }
    return {
      resolvedIntent: 'chat_qa',
      usedClassifier: resolved.usedClassifier,
      aborted: false,
      qaResult,
    };
  }

  const effectiveSource =
    resolved.intent === 'new_model'
      ? null
      : (currentSource && currentSource.trim().length > 0 ? currentSource : null);

  const pipeline = await runTwoStageBarocadPipeline({
    prompt,
    currentSource: effectiveSource,
    pin,
    referenceImageCount,
    failedBarocad: resolved.intent === 'edit_model' ? failedBarocad : null,
    signal,
    runArchitectTurn,
    runBuilderTurn,
    onStageChange: stage => onStageChange?.(stage),
    onArchitectComplete,
    onArchitectFallback,
  });

  if (pipeline.aborted || signal?.aborted) {
    return {
      resolvedIntent: resolved.intent,
      usedClassifier: resolved.usedClassifier,
      aborted: true,
    };
  }

  return {
    resolvedIntent: resolved.intent,
    usedClassifier: resolved.usedClassifier,
    aborted: false,
    effectiveSource,
    pipeline,
  };
}
