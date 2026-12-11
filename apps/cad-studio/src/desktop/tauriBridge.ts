// Tauri v2 Native Desktop Bridge (`window.__TAURI__`, enabled via `withGlobalTauri: true` in `apps/cad-desktop`).
// Provides zero-bundle-overhead native OS save dialogs, atomic local CAD file I/O, desktop daemon discovery,
// and provider secret storage when running inside BaroCSS CAD Desktop, while returning null/false cleanly on the web.

export interface DesktopRuntimeInfo {
  appName: string;
  version: string;
  os: string;
  arch: string;
  daemonUrl: string;
  mcpDiscoveryPath: string;
  supportedExtensions: string[];
}

export interface LocalCadFilePayload {
  path: string;
  fileName: string;
  bytes: number[];
}

export interface TauriDialogFilter {
  name: string;
  extensions: string[];
}

interface TauriCoreApi {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

interface TauriDialogApi {
  save?(options?: {
    title?: string;
    defaultPath?: string;
    filters?: readonly TauriDialogFilter[];
  }): Promise<string | null>;
  open?(options?: {
    title?: string;
    multiple?: boolean;
    directory?: boolean;
    filters?: readonly TauriDialogFilter[];
  }): Promise<string | string[] | null>;
}

export interface TauriGlobalApi {
  core?: TauriCoreApi;
  dialog?: TauriDialogApi;
}

function tauriGlobal(): TauriGlobalApi | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { __TAURI__?: TauriGlobalApi }).__TAURI__;
  return candidate && typeof candidate.core?.invoke === 'function' ? candidate : null;
}

/** True when BaroCSS CAD Studio is running inside the Tauri v2 Desktop shell. */
export function isTauriDesktop(): boolean {
  return tauriGlobal() !== null;
}

/** Query desktop OS/arch, sidecar daemon URL, and allowed CAD file extensions from Rust. */
export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeInfo | null> {
  const api = tauriGlobal();
  if (!api?.core) return null;
  return api.core.invoke<DesktopRuntimeInfo>('get_desktop_runtime_info');
}

/** Read a local CAD file through the Rust extension-validated command as a browser `File`. */
export async function readLocalCadFileViaTauri(path: string): Promise<File | null> {
  const api = tauriGlobal();
  if (!api?.core) return null;
  const payload = await api.core.invoke<LocalCadFilePayload>('read_local_cad_file', { path });
  return new File([new Uint8Array(payload.bytes)], payload.fileName, { type: 'application/octet-stream' });
}

const DEFAULT_SAVE_FILTERS: Readonly<Record<string, readonly TauriDialogFilter[]>> = Object.freeze({
  bcad: Object.freeze([{ name: 'BaroCSS CAD Model', extensions: ['bcad'] }]),
  step: Object.freeze([{ name: 'STEP B-Rep Solid', extensions: ['step', 'stp'] }]),
  stp: Object.freeze([{ name: 'STEP B-Rep Solid', extensions: ['step', 'stp'] }]),
  igs: Object.freeze([{ name: 'IGES Geometry', extensions: ['igs', 'iges'] }]),
  iges: Object.freeze([{ name: 'IGES Geometry', extensions: ['igs', 'iges'] }]),
  stl: Object.freeze([{ name: 'STL 3D Mesh', extensions: ['stl'] }]),
  '3mf': Object.freeze([{ name: '3MF Manufacturing Mesh', extensions: ['3mf'] }]),
  obj: Object.freeze([{ name: 'Wavefront OBJ Mesh', extensions: ['obj'] }]),
  glb: Object.freeze([{ name: 'glTF Binary 3D', extensions: ['glb'] }]),
  dxf: Object.freeze([{ name: 'AutoCAD DXF', extensions: ['dxf'] }]),
  svg: Object.freeze([{ name: 'SVG Drawing', extensions: ['svg'] }]),
  pdf: Object.freeze([{ name: 'PDF Engineering Drawing', extensions: ['pdf'] }]),
});

export function filtersForFileName(suggestedName: string): readonly TauriDialogFilter[] | undefined {
  const ext = suggestedName.split('.').pop()?.toLowerCase() ?? '';
  return DEFAULT_SAVE_FILTERS[ext];
}

/**
 * Save bytes using the native Tauri v2 OS Save dialog + atomic Rust `write_local_cad_file`.
 * Returns `null` when not running inside Tauri Desktop so callers fall back to web save APIs.
 */
export async function saveBytesViaTauri(
  bytes: Uint8Array,
  suggestedName: string,
  filters?: readonly TauriDialogFilter[],
): Promise<'saved' | 'cancelled' | null> {
  const api = tauriGlobal();
  if (!api?.core || typeof api.dialog?.save !== 'function') return null;
  const chosenPath = await api.dialog.save({
    defaultPath: suggestedName,
    filters: filters ?? filtersForFileName(suggestedName),
  });
  if (!chosenPath) return 'cancelled';
  await api.core.invoke<number>('write_local_cad_file', {
    path: chosenPath,
    bytes: Array.from(bytes),
  });
  return 'saved';
}

export async function storeProviderSecretViaTauri(provider: string, apiKey: string): Promise<boolean> {
  const api = tauriGlobal();
  if (!api?.core) return false;
  return api.core.invoke<boolean>('store_provider_secret', { provider, apiKey });
}

export async function loadProviderSecretViaTauri(provider: string): Promise<string | null> {
  const api = tauriGlobal();
  if (!api?.core) return null;
  return api.core.invoke<string | null>('load_provider_secret', { provider });
}
