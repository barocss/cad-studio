// Resilient dynamic loader for `./exportRuntime` (#1349).
// Guards against Vite preload errors resolving `import()` to `undefined` while a stale-chunk
// reload is in flight or during a transient chunk hiccup, retrying once before throwing a
// descriptive error instead of crashing with `Cannot destructure property ... of undefined`.
export type ExportRuntimeModule = typeof import('./exportRuntime');

const REQUIRED_EXPORTS: readonly (keyof ExportRuntimeModule)[] = [
  'assessPartBodiesPrintFacePlacement',
  'isPngBytes',
  'renderFallbackThreeMfThumbnail',
  'threeMfModelOf',
  'write3mf',
];

function isValidExportRuntime(mod: unknown): mod is ExportRuntimeModule {
  if (!mod || typeof mod !== 'object') return false;
  const record = mod as Record<string, unknown>;
  return REQUIRED_EXPORTS.every(key => typeof record[key] === 'function');
}

export async function loadExportRuntime(
  loader: () => Promise<ExportRuntimeModule | undefined> = () => import('./exportRuntime'),
  retryDelayMs = 60,
): Promise<ExportRuntimeModule> {
  const attempt = async (): Promise<ExportRuntimeModule> => {
    const mod = await loader();
    if (!isValidExportRuntime(mod)) {
      throw new Error('ChunkLoadError: export runtime module was unavailable. Please retry or reload.');
    }
    return mod;
  };
  try {
    return await attempt();
  } catch {
    if (retryDelayMs > 0) {
      await new Promise<void>(resolve => { setTimeout(resolve, retryDelayMs); });
    }
    return attempt();
  }
}
