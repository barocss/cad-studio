// Pure live file-watch primitives shared by the Vite MCP bridge (Node `fs.watch`), the Tauri v2 native
// watcher bridge, and the in-browser reload path (`useMcpLiveBridge`). Zero `node:*` imports so the same
// tested logic runs in the dev server, the desktop shell, and the browser.
//
// Why: an external AI coding agent (`barocss-cad mcp --doc part.bcad`) saves atomically (temp + rename),
// often several times per second. Watching the file itself drops the handle after the first rename, and
// reacting to every raw event triggers a rebuild storm. We watch the parent folder, filter by name, fold
// bursts into one flush (trailing quiet window capped by a max wait), and keep at most one reload in
// flight with a single trailing rerun that always carries the newest state.

/** Defaults tuned for agent save bursts: one reload per burst, never more than ~600 ms behind. */
export const LIVE_WATCH_DEFAULTS = Object.freeze({
  quietMs: 120,
  maxWaitMs: 600,
});

/** Sidecar / scratch names that live next to a watched document and must never trigger a reload. */
const IGNORED_SUFFIXES: readonly string[] = Object.freeze(['.tmp', '.swp', '.swx', '~', '.crswap', '.part']);
const IGNORED_PREFIXES: readonly string[] = Object.freeze(['.#', '.~lock.']);

/** Last path segment of a POSIX or Windows path. */
export function baseNameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

/**
 * Whether a parent-directory watch event concerns the watched document.
 * - `filename === null` means the platform did not report a name: treat as relevant (callers stat).
 * - Only the exact target name matches; temp files (`part.bcad.123.tmp`), editor swap files, lock files
 *   and sibling `.bcad` files in the same folder are ignored.
 */
export function isWatchedFileEvent(targetBase: string, filename: string | null | undefined): boolean {
  if (filename === null || filename === undefined || filename === '') return true;
  const name = baseNameOf(String(filename));
  if (IGNORED_PREFIXES.some(p => name.startsWith(p))) return false;
  if (name !== targetBase && IGNORED_SUFFIXES.some(s => name.endsWith(s))) return false;
  return name === targetBase;
}

export interface FileStatLike {
  readonly mtimeMs: number;
  readonly size: number;
}

/** `"<mtimeMs>:<size>"` change stamp shared by the web bridge and the Tauri watcher; `null` when missing. */
export function fileStampOf(stat: FileStatLike | null | undefined): string | null {
  if (!stat || !Number.isFinite(stat.mtimeMs) || !Number.isFinite(stat.size)) return null;
  return `${Math.round(stat.mtimeMs)}:${stat.size}`;
}

/**
 * Whether a coalesced flush should be broadcast: only when the file exists and its stamp differs from
 * the last broadcast (metadata churn, our own write-back, or a file missing mid-rename are skipped).
 */
export function shouldEmitStamp(sample: string | null, lastBroadcast: string | null): boolean {
  return sample !== null && sample !== lastBroadcast;
}

export interface CoalescerTimers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const DEFAULT_TIMERS: CoalescerTimers = Object.freeze({
  now: () => Date.now(),
  setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle: unknown) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
});

export interface WriteCoalescerOptions {
  readonly quietMs?: number;
  readonly maxWaitMs?: number;
  readonly timers?: CoalescerTimers;
}

export interface WriteCoalescer {
  /** Records one raw filesystem event; schedules (or postpones) the flush. */
  notify(): void;
  /** Flushes immediately if a burst is pending. */
  flushNow(): void;
  /** Drops any pending burst without flushing. */
  cancel(): void;
  readonly pending: boolean;
}

/**
 * Trailing-debounce coalescer with a max-wait cap: `onFlush(count)` runs once per burst at
 * `min(lastEvent + quietMs, firstEvent + maxWaitMs)`, so a continuous write stream still produces
 * live updates at most `maxWaitMs` apart.
 */
export function createWriteCoalescer(onFlush: (eventCount: number) => void, options: WriteCoalescerOptions = {}): WriteCoalescer {
  const timers = options.timers ?? DEFAULT_TIMERS;
  const quietMs = Math.max(0, options.quietMs ?? LIVE_WATCH_DEFAULTS.quietMs);
  const maxWaitMs = Math.max(quietMs, options.maxWaitMs ?? LIVE_WATCH_DEFAULTS.maxWaitMs);
  let first: number | null = null;
  let last = 0;
  let count = 0;
  let handle: unknown = null;

  const clear = () => {
    if (handle !== null) timers.clearTimeout(handle);
    handle = null;
  };
  const fire = () => {
    clear();
    if (first === null) return;
    const folded = count;
    first = null;
    count = 0;
    onFlush(folded);
  };
  const arm = () => {
    if (first === null) return;
    const due = Math.min(last + quietMs, first + maxWaitMs);
    clear();
    handle = timers.setTimeout(fire, Math.max(0, due - timers.now()));
  };

  return {
    notify() {
      const now = timers.now();
      if (first === null) first = now;
      last = now;
      count += 1;
      arm();
    },
    flushNow: fire,
    cancel() {
      clear();
      first = null;
      count = 0;
    },
    get pending() {
      return first !== null;
    },
  };
}

export interface SingleFlight<T> {
  /** Runs `task(arg)` now, or — if one is in flight — queues `arg` as the single trailing rerun. */
  run(arg: T): Promise<void>;
  readonly busy: boolean;
}

/**
 * At most one task in flight plus one trailing rerun that always carries the newest argument.
 * Updates arriving during a slow reload are never dropped, and N arrivals cost at most 2 reloads.
 */
export function createSingleFlight<T>(task: (arg: T) => Promise<unknown>): SingleFlight<T> {
  let running: Promise<void> | null = null;
  let queued: { arg: T } | null = null;

  const drain = async (arg: T): Promise<void> => {
    let next: { arg: T } | null = { arg };
    while (next) {
      const current: T = next.arg;
      queued = null;
      try {
        await task(current);
      } catch {
        // A failed reload must not wedge the queue; the next change retries.
      }
      next = queued;
    }
  };

  return {
    run(arg: T) {
      if (running) {
        queued = { arg };
        return running;
      }
      running = drain(arg).finally(() => {
        running = null;
      });
      return running;
    },
    get busy() {
      return running !== null;
    },
  };
}
