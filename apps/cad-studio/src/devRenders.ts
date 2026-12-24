/**
 * Render counts for R1's measurements (DEV only): `window.__studioRenders[name]` goes up each time the named component's
 * body runs. The bench reads them under each row (BENCH_TRACE); production builds drop the call.
 */
export function countRender(name: string): void {
  if (!import.meta.env?.DEV) return;
  const w = window as unknown as { __studioRenders?: Record<string, number> };
  const c = (w.__studioRenders ??= {});
  c[name] = (c[name] ?? 0) + 1;
}

export interface StudioLoafSample {
  readonly startTime: number;
  readonly duration: number;
  readonly blockingDuration: number;
  readonly topScript?: string;
}

export interface StudioPerfReport {
  readonly renders: Record<string, number>;
  readonly renderMs: Record<string, number>;
  readonly commitCounts: Record<string, number>;
  readonly maxCommitMs: Record<string, number>;
  readonly loafCount: number;
  readonly worstLoafMs: number;
  readonly topLoafs: readonly StudioLoafSample[];
}

interface StudioPerfWindow {
  __studioRenders?: Record<string, number>;
  __studioRenderMs?: Record<string, number>;
  __studioCommitCounts?: Record<string, number>;
  __studioMaxCommitMs?: Record<string, number>;
  __studioLoafs?: StudioLoafSample[];
  __studioPerf?: {
    reset: () => void;
    report: () => StudioPerfReport;
  };
}

/**
 * A block's render time (R1c, DEV only): React's Profiler reports each commit's time for its subtree, summed by id in
 * `window.__studioRenderMs` — which part of the App's render costs what, read by the bench under each row.
 */
export function onBlockRender(id: string, _phase: string, actualMs: number): void {
  if (!import.meta.env?.DEV) return;
  const w = window as unknown as StudioPerfWindow;
  const ms = (w.__studioRenderMs ??= {});
  ms[id] = (ms[id] ?? 0) + actualMs;
  const counts = (w.__studioCommitCounts ??= {});
  counts[id] = (counts[id] ?? 0) + 1;
  const maxMs = (w.__studioMaxCommitMs ??= {});
  if (actualMs > (maxMs[id] ?? 0)) maxMs[id] = actualMs;
}

/**
 * DEV-only Long Animation Frame (LoAF >= 50ms) observer + `window.__studioPerf` snapshot API.
 * Completely tree-shaken in production builds.
 */
export function installDevPerfTelemetry(): void {
  if (!import.meta.env?.DEV || typeof window === 'undefined') return;
  const w = window as unknown as StudioPerfWindow;
  if (w.__studioPerf) return;
  w.__studioLoafs = [];

  if (typeof PerformanceObserver !== 'undefined') {
    try {
      const obs = new PerformanceObserver((list) => {
        const bucket = (w.__studioLoafs ??= []);
        for (const entry of list.getEntries()) {
          const e = entry as PerformanceEntry & {
            blockingDuration?: number;
            scripts?: ReadonlyArray<{ invoker?: string; sourceURL?: string; duration?: number }>;
          };
          const sortedScripts = e.scripts ? [...e.scripts].sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0)) : [];
          const top = sortedScripts[0];
          const topScript = top
            ? `${top.invoker ?? 'script'} (${(top.sourceURL ?? '').split('/').pop() ?? ''}, ${Math.round(top.duration ?? 0)}ms)`
            : undefined;
          bucket.push({
            startTime: Math.round(e.startTime),
            duration: Math.round(e.duration * 10) / 10,
            blockingDuration: Math.round((e.blockingDuration ?? 0) * 10) / 10,
            ...(topScript ? { topScript } : {}),
          });
          if (bucket.length > 200) bucket.shift();
        }
      });
      obs.observe({ type: 'long-animation-frame', buffered: true });
    } catch {
      // Browser does not support long-animation-frame observer.
    }
  }

  w.__studioPerf = {
    reset() {
      w.__studioRenders = {};
      w.__studioRenderMs = {};
      w.__studioCommitCounts = {};
      w.__studioMaxCommitMs = {};
      w.__studioLoafs = [];
    },
    report(): StudioPerfReport {
      const loafs = w.__studioLoafs ?? [];
      const topLoafs = [...loafs].sort((a, b) => b.duration - a.duration).slice(0, 10);
      return {
        renders: { ...(w.__studioRenders ?? {}) },
        renderMs: Object.fromEntries(
          Object.entries(w.__studioRenderMs ?? {}).map(([k, v]) => [k, Math.round(v * 10) / 10]),
        ),
        commitCounts: { ...(w.__studioCommitCounts ?? {}) },
        maxCommitMs: Object.fromEntries(
          Object.entries(w.__studioMaxCommitMs ?? {}).map(([k, v]) => [k, Math.round(v * 10) / 10]),
        ),
        loafCount: loafs.length,
        worstLoafMs: topLoafs[0]?.duration ?? 0,
        topLoafs,
      };
    },
  };
}
