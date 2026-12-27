import type { RenderCamera } from '@barocss/cad-model/doc';
import {
  VIEWPORT_SNAPSHOT_MAX_BASE64,
  type ViewportSnapshot,
} from '../chat/viewportSnapshot';
import { BAROCAD_SYSTEM_PROMPT } from './barocadCompiler';
import {
  BAROCAD_DESIGN_CRAFT_PROMPT,
  type BarocadVisualCriticDefect,
  type BarocadVisualCriticResult,
  type BarocadVisualCriticSeverity,
  type BarocadVisualCriticView,
} from './buildDesignCraftContract';

export const FOUR_VIEW_ORDER: readonly BarocadVisualCriticView[] = ['iso', 'front', 'right', 'top'];

export const FOUR_VIEW_LABELS: Readonly<Record<BarocadVisualCriticView, string>> = {
  iso: 'ISO',
  front: 'FRONT',
  right: 'RIGHT',
  top: 'TOP',
};

export interface FourViewViewportSource {
  getCamera(): RenderCamera;
  setCamera(camera: RenderCamera): void;
  setView(name: BarocadVisualCriticView): void;
  fit(): void;
  capture(): Promise<Blob | null>;
}

export interface FourViewContactSheetOptions {
  readonly width?: number;
  readonly height?: number;
  readonly maxBase64?: number;
  readonly settleFrames?: number;
}

const VALID_VIEWS = new Set<BarocadVisualCriticView>(FOUR_VIEW_ORDER);
const VALID_SEVERITIES = new Set<BarocadVisualCriticSeverity>(['critical', 'major', 'minor']);

const SEVERITY_RANK: Readonly<Record<BarocadVisualCriticSeverity, number>> = {
  critical: 0,
  major: 1,
  minor: 2,
};

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function waitAnimationFrames(count: number): Promise<void> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  for (let i = 0; i < count; i++) {
    await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
  }
}

interface CompositorSurface {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
}

function createCompositorSurface(width: number, height: number): CompositorSurface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

async function encodeSurfacePngBase64(surface: CompositorSurface): Promise<string | null> {
  if (typeof OffscreenCanvas !== 'undefined' && surface.canvas instanceof OffscreenCanvas) {
    const out = await surface.canvas.convertToBlob({ type: 'image/png' });
    return bytesToBase64(new Uint8Array(await out.arrayBuffer()));
  }
  const url = (surface.canvas as HTMLCanvasElement).toDataURL('image/png');
  const comma = url.indexOf(',');
  return comma >= 0 ? url.slice(comma + 1) : null;
}

function drawTileCover(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  label: string,
): void {
  // Fit entire silhouette inside each tile (contain) so limbs/rotors/tires are never cropped.
  ctx.fillStyle = '#0e131f';
  ctx.fillRect(dx, dy, dw, dh);
  const srcRatio = bitmap.width / Math.max(1, bitmap.height);
  const dstRatio = dw / Math.max(1, dh);
  let rw = dw;
  let rh = dh;
  if (srcRatio > dstRatio) {
    rh = dw / srcRatio;
  } else {
    rw = dh * srcRatio;
  }
  const ox = dx + (dw - rw) * 0.5;
  const oy = dy + (dh - rh) * 0.5;
  ctx.drawImage(bitmap, ox, oy, rw, rh);

  // Subtle corner pill label for unambiguous view attribution by the Vision Critic.
  ctx.fillStyle = 'rgba(10, 14, 23, 0.82)';
  const pillW = Math.max(48, label.length * 9 + 18);
  const pillH = 22;
  ctx.fillRect(dx + 8, dy + 8, pillW, pillH);
  ctx.strokeStyle = 'rgba(125, 180, 255, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(dx + 8.5, dy + 8.5, pillW - 1, pillH - 1);
  ctx.fillStyle = '#dbeafe';
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, dx + 17, dy + 19);
}

/**
 * Captures `ISO / FRONT / RIGHT / TOP` from the live Studio viewport into a single
 * `2×2` contact sheet PNG (`1024×768` by default) and restores the exact prior camera pose.
 * Returns `null` if viewport capture or 2D canvas compositing is unavailable.
 */
export async function captureFourViewContactSheet(
  viewport: FourViewViewportSource | null | undefined,
  options: FourViewContactSheetOptions = {},
): Promise<ViewportSnapshot | null> {
  if (!viewport || typeof createImageBitmap !== 'function') return null;
  const width = Math.max(512, Math.min(1280, Math.round(options.width ?? 1024)));
  const height = Math.max(384, Math.min(960, Math.round(options.height ?? 768)));
  const maxBase64 = Math.max(1024, Math.min(VIEWPORT_SNAPSHOT_MAX_BASE64, Math.round(options.maxBase64 ?? VIEWPORT_SNAPSHOT_MAX_BASE64)));
  const settleFrames = Math.max(1, Math.min(6, Math.round(options.settleFrames ?? 2)));

  let savedCamera: RenderCamera | null = null;
  try {
    savedCamera = viewport.getCamera();
  } catch {
    return null;
  }

  const bitmaps: Array<{ view: BarocadVisualCriticView; bitmap: ImageBitmap }> = [];
  try {
    for (const view of FOUR_VIEW_ORDER) {
      viewport.setView(view);
      viewport.fit();
      await waitAnimationFrames(settleFrames);
      const blob = await viewport.capture();
      if (!blob || blob.size === 0) return null;
      const bitmap = await createImageBitmap(blob);
      bitmaps.push({ view, bitmap });
    }

    const surface = createCompositorSurface(width, height);
    if (!surface) return null;
    const { ctx } = surface;
    const tileW = Math.floor(width / 2);
    const tileH = Math.floor(height / 2);

    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, width, height);

    for (let i = 0; i < bitmaps.length; i++) {
      const { view, bitmap } = bitmaps[i]!;
      const col = i % 2;
      const row = Math.floor(i / 2);
      drawTileCover(ctx, bitmap, col * tileW, row * tileH, tileW, tileH, FOUR_VIEW_LABELS[view]);
    }

    // Crisp hairline crosshair dividers between the 4 quadrants.
    ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.fillRect(tileW - 1, 0, 2, height);
    ctx.fillRect(0, tileH - 1, width, 2);

    const data = await encodeSurfacePngBase64(surface);
    if (!data || data.length > maxBase64) return null;
    return {
      media_type: 'image/png',
      data,
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    for (const entry of bitmaps) {
      entry.bitmap.close();
    }
    if (savedCamera) {
      try {
        viewport.setCamera(savedCamera);
      } catch {
        // Ignore camera restore errors during teardown
      }
    }
  }
}

function extractJsonObjectCandidate(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

/**
 * Strictly parses the JSON payload returned by the 4-view Vision Critic.
 * Enforces the rubric pass contract: `pass === true` ONLY when `score >= 80`
 * and zero `critical`/`major` defects remain.
 */
export function parseVisualCriticResult(rawText: string): BarocadVisualCriticResult | null {
  const jsonStr = extractJsonObjectCandidate(rawText);
  if (!jsonStr) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.pass !== 'boolean') return null;
  const rawScore = Number(record.score);
  if (!Number.isFinite(rawScore)) return null;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const rawDefects = Array.isArray(record.defects) ? record.defects : [];

  const defects: BarocadVisualCriticDefect[] = [];
  for (const item of rawDefects) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const rawView = typeof d.view === 'string' ? d.view.trim().toLowerCase() : 'iso';
    const view: BarocadVisualCriticView = VALID_VIEWS.has(rawView as BarocadVisualCriticView)
      ? (rawView as BarocadVisualCriticView)
      : 'iso';
    const rawSeverity = typeof d.severity === 'string' ? d.severity.trim().toLowerCase() : 'minor';
    const severity: BarocadVisualCriticSeverity = VALID_SEVERITIES.has(rawSeverity as BarocadVisualCriticSeverity)
      ? (rawSeverity as BarocadVisualCriticSeverity)
      : 'minor';
    const issue = typeof d.issue === 'string' ? d.issue.trim() : '';
    const fixHint = typeof d.fixHint === 'string' ? d.fixHint.trim() : '';
    if (!issue || !fixHint) continue;
    defects.push({ view, severity, issue, fixHint });
  }

  const hasBlocking = defects.some(d => d.severity === 'critical' || d.severity === 'major');
  return {
    pass: record.pass && score >= 80 && !hasBlocking,
    score,
    defects,
  };
}

/** Selects the highest-severity defects (critical → major → minor) capped to `maxCount` (default 3). */
export function selectTopCriticDefects(
  result: BarocadVisualCriticResult,
  maxCount = 3,
): BarocadVisualCriticDefect[] {
  return [...result.defects]
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
    .slice(0, Math.max(1, maxCount));
}

/** Returns true iff the 4-view critic failed AND reported at least one critical or major defect. */
export function shouldRunCriticPatchPass(result: BarocadVisualCriticResult): boolean {
  return !result.pass && result.defects.some(d => d.severity === 'critical' || d.severity === 'major');
}

/**
 * Formats the targeted Pass 2 Edit-Patch prompt using ONLY the selected 2–3 `fixHint`s
 * from the 4-view Vision Critic alongside the current `.barocad` source and metrics.
 */
export function formatBarocadCriticPatchPrompt(
  currentSource: string,
  userRequest: string,
  defects: readonly BarocadVisualCriticDefect[],
  metricsSummary: string,
  partTelemetry?: string,
): string {
  const defectLines = defects.map(
    (d, i) =>
      `${i + 1}. [${d.view.toUpperCase()} · ${d.severity}] ${d.issue}\n   fixHint: ${d.fixHint}`,
  );
  const sections = [
    BAROCAD_SYSTEM_PROMPT,
    BAROCAD_DESIGN_CRAFT_PROMPT,
    `Original User Request:\n${userRequest.trim()}`,
    `Current Pass 1 BaroCAD model:\n\`\`\`barocad\n${currentSource.trim()}\n\`\`\``,
    `Live B-Rep metrics:\n${metricsSummary}`,
  ];
  const trimmedTelemetry = partTelemetry?.trim();
  if (trimmedTelemetry) {
    sections.push(`Per-part numeric telemetry:\n${trimmedTelemetry}`);
  }
  sections.push(
    `Selected 4-View Visual Critic Defects (fix ONLY these ${defects.length} targeted items):\n${defectLines.join('\n')}`,
    'Pass 2 Edit-Patch Request:\nApply ONLY the targeted `fixHint` corrections above using ONE compact ```barocad-patch ... ``` block updating only the affected `param`/`let`/`material`/`part`/`subassembly`/`place`/`repeat`/`mate`/`render:` declarations. Keep all unaffected parts intact and preserve all 4 Gates (manifold, 0 mm³ interference, >= 80% stroke, z = 0 grounding, zero floating/orphan mounts, and ZERO disconnected/mid-air pipe endpoints — anchor every pipe/runner start and end to real flanges via shared `let` coordinates or delete decorative dead stubs). Briefly summarize what you fixed in the same language as the user.',
  );
  return sections.join('\n\n');
}
