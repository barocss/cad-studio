// Coalesced live-drag preview scheduler for 60fps optimistic BaroCAD parameter sliders.
// Separates rapid intermediate drag ticks (trailing-debounced `{ preview: true }`) from final
// commits (`{ preview: false }`), guaranteeing no wasted intermediate compiles or dangling timers.

export const BAROCAD_SLIDER_PREVIEW_DEBOUNCE_MS = 90;

export interface BarocadParamUpdateOptions {
  readonly preview?: boolean;
}

export type BarocadParamUpdateHandler = (
  messageId: string,
  paramName: string,
  value: number,
  options?: BarocadParamUpdateOptions,
) => void;

interface PendingPreviewEntry {
  readonly messageId: string;
  readonly paramName: string;
  value: number;
  timer: ReturnType<typeof setTimeout>;
}

export interface BarocadSliderCoalescer {
  schedulePreview: (messageId: string, paramName: string, value: number) => void;
  commit: (messageId: string, paramName: string, value: number) => void;
  cancel: (messageId: string, paramName: string) => void;
  cancelAll: () => void;
}

export function createBarocadSliderCoalescer(
  onDispatch: BarocadParamUpdateHandler,
  delayMs: number = BAROCAD_SLIDER_PREVIEW_DEBOUNCE_MS,
): BarocadSliderCoalescer {
  const pending = new Map<string, PendingPreviewEntry>();
  const keyOf = (messageId: string, paramName: string) => `${messageId}\0${paramName}`;

  const cancel = (messageId: string, paramName: string) => {
    const key = keyOf(messageId, paramName);
    const entry = pending.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(key);
  };

  const schedulePreview = (messageId: string, paramName: string, value: number) => {
    if (!Number.isFinite(value)) return;
    const key = keyOf(messageId, paramName);
    const prev = pending.get(key);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => {
      const active = pending.get(key);
      if (!active) return;
      pending.delete(key);
      onDispatch(active.messageId, active.paramName, active.value, { preview: true });
    }, delayMs);
    pending.set(key, { messageId, paramName, value, timer });
  };

  const commit = (messageId: string, paramName: string, value: number) => {
    cancel(messageId, paramName);
    if (!Number.isFinite(value)) return;
    onDispatch(messageId, paramName, value, { preview: false });
  };

  const cancelAll = () => {
    for (const entry of pending.values()) clearTimeout(entry.timer);
    pending.clear();
  };

  return { schedulePreview, commit, cancel, cancelAll };
}

export interface RunBarocadParamUpdateInput<
  TCompiled extends { ok: boolean; kernelErrors: readonly string[] },
  TBody,
  TEval extends { readonly ok: true; readonly bodies: readonly TBody[] } | { readonly ok: false },
> {
  readonly baseSource: string;
  readonly paramName: string;
  readonly newValue: number;
  readonly preview: boolean;
  readonly updateParam: (source: string, paramName: string, value: number) => string;
  readonly compile: (nextSource: string) => TCompiled;
  readonly evaluatePreview: (compiled: Extract<TCompiled, { ok: true }>) => TEval;
  readonly verify: (compiled: TCompiled) =>
    | { readonly ok: true; readonly compiled: Extract<TCompiled, { ok: true }>; readonly verifiedBodies: readonly TBody[] }
    | { readonly ok: false; readonly errors: readonly string[] };
  readonly onPreviewCommit: (nextSource: string, compiled: Extract<TCompiled, { ok: true }>, evalRes: Extract<TEval, { ok: true }>) => void;
  readonly onFullCommit: (nextSource: string, compiled: Extract<TCompiled, { ok: true }>, verifiedBodies: readonly TBody[]) => void;
  readonly onInvalid: (errors: readonly string[]) => void;
}

/**
 * Shared execution branch for live-drag preview vs. final commit parameter updates.
 * Preview skips `verify()`, `onInvalid()` error toasts, and snapshot/pill updates inside `onFullCommit()`.
 */
export function runBarocadParamUpdate<
  TCompiled extends { ok: boolean; kernelErrors: readonly string[] },
  TBody,
  TEval extends { readonly ok: true; readonly bodies: readonly TBody[] } | { readonly ok: false },
>(input: RunBarocadParamUpdateInput<TCompiled, TBody, TEval>): 'preview-applied' | 'preview-skipped' | 'committed' | 'invalid' {
  if (!input.baseSource || !Number.isFinite(input.newValue)) return 'preview-skipped';
  const nextSource = input.updateParam(input.baseSource, input.paramName, input.newValue);
  const compiled = input.compile(nextSource);

  if (input.preview) {
    if (!compiled.ok || compiled.kernelErrors.length > 0) return 'preview-skipped';
    const okCompiled = compiled as Extract<TCompiled, { ok: true }>;
    const evalRes = input.evaluatePreview(okCompiled);
    if (!evalRes.ok || evalRes.bodies.length === 0) return 'preview-skipped';
    input.onPreviewCommit(nextSource, okCompiled, evalRes as Extract<TEval, { ok: true }>);
    return 'preview-applied';
  }

  const verified = input.verify(compiled);
  if (!verified.ok) {
    input.onInvalid(verified.errors);
    return 'invalid';
  }
  input.onFullCommit(nextSource, verified.compiled, verified.verifiedBodies);
  return 'committed';
}
