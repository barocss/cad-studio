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
  event?: TauriEventApi;
}

interface TauriEventApi {
  listen<T>(event: string, handler: (event: { payload: T }) => void): Promise<() => void>;
}

/** Payload of the Rust `cad-file-changed` event (one per coalesced external change burst). */
export interface CadFileChangedPayload {
  watchId: string;
  path: string;
  fileName: string;
  exists: boolean;
  stamp: string | null;
  sizeBytes: number;
  mtimeMs: number;
  coalescedEvents: number;
}

export const CAD_FILE_CHANGED_EVENT = 'cad-file-changed';
export const CAD_FILE_OPEN_REQUESTED_EVENT = 'cad-file-open-requested';
export const DESKTOP_MENU_ACTION_EVENT = 'cad-desktop-menu-action';

export type DesktopMenuAction =
  | 'file.new'
  | 'file.open'
  | 'file.save'
  | 'file.save_as'
  | 'file.export_step'
  | 'file.export_stl'
  | 'edit.undo'
  | 'edit.redo'
  | 'view.fit'
  | 'view.command_palette'
  | 'view.toggle_inspector'
  | 'view.toggle_chat'
  | 'help.plugins'
  | 'help.mcp_setup';

export interface CadFileOpenRequestedPayload {
  paths: string[];
}

export interface DesktopMenuActionPayload {
  action: DesktopMenuAction;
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

/**
 * Watch a local CAD file natively (Rust `notify`, parent-directory watch so atomic save-via-rename never
 * drops the handle; bursts coalesced and own saves suppressed in Rust). Resolves to an async `stop()`,
 * or `null` on the web / when the event API is unavailable.
 */
export async function watchLocalCadFileViaTauri(
  path: string,
  onChange: (change: CadFileChangedPayload) => void,
): Promise<(() => Promise<void>) | null> {
  const api = tauriGlobal();
  if (!api?.core || typeof api.event?.listen !== 'function') return null;
  // Subscribe before starting the watch so the first coalesced change cannot be missed.
  let watchId: string | null = null;
  const early: CadFileChangedPayload[] = [];
  const unlisten = await api.event.listen<CadFileChangedPayload>(CAD_FILE_CHANGED_EVENT, ev => {
    if (watchId === null) { early.push(ev.payload); return; }
    if (ev.payload.watchId === watchId) onChange(ev.payload);
  });
  try {
    watchId = await api.core.invoke<string>('watch_local_cad_file', { path });
  } catch (error) {
    unlisten();
    throw error;
  }
  for (const payload of early) if (payload.watchId === watchId) onChange(payload);
  let stopped = false;
  return async () => {
    if (stopped) return;
    stopped = true;
    unlisten();
    await api.core!.invoke<boolean>('unwatch_local_cad_file', { watchId });
  };
}

/** Pick a local `.bcad` path with the native Open dialog (desktop only). */
export async function pickLocalCadPathViaTauri(): Promise<string | null> {
  const api = tauriGlobal();
  if (!api?.core || typeof api.dialog?.open !== 'function') return null;
  const picked = await api.dialog.open({
    title: 'Live-link a .bcad document',
    multiple: false,
    directory: false,
    filters: DEFAULT_SAVE_FILTERS.bcad,
  });
  return typeof picked === 'string' ? picked : null;
}

const ALL_CAD_OPEN_FILTERS: readonly TauriDialogFilter[] = Object.freeze([
  Object.freeze({
    name: 'CAD Files',
    extensions: ['bcad', 'step', 'stp', 'iges', 'igs', 'stl', '3mf', 'obj', 'glb', 'dxf', 'svg'],
  }),
  ...DEFAULT_SAVE_FILTERS.bcad,
  ...DEFAULT_SAVE_FILTERS.step,
]);

/** Open a native OS file picker for any supported CAD document and return it as a browser `File`. */
export async function pickOpenableCadFileViaTauri(): Promise<File | null> {
  const api = tauriGlobal();
  if (!api?.core || typeof api.dialog?.open !== 'function') return null;
  const picked = await api.dialog.open({
    title: 'Open CAD Document',
    multiple: false,
    directory: false,
    filters: ALL_CAD_OPEN_FILTERS,
  });
  const chosenPath = Array.isArray(picked) ? picked[0] : picked;
  if (typeof chosenPath !== 'string' || !chosenPath) return null;
  return readLocalCadFileViaTauri(chosenPath);
}

/** Drain any OS file-open paths queued before WebView hydration and mark frontend ready for live events. */
export async function takePendingOpenFilesViaTauri(): Promise<string[]> {
  const api = tauriGlobal();
  if (!api?.core) return [];
  const paths = await api.core.invoke<string[]>('take_pending_open_files');
  return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string' && p.length > 0) : [];
}

/** Subscribe to OS file-open requests (Finder double-click, Open With, argv). Returns `unlisten` or `null` on web. */
export async function listenDesktopFileOpenViaTauri(
  onPaths: (paths: string[]) => void,
): Promise<(() => void) | null> {
  const api = tauriGlobal();
  if (!api?.core || typeof api.event?.listen !== 'function') return null;
  return api.event.listen<CadFileOpenRequestedPayload>(CAD_FILE_OPEN_REQUESTED_EVENT, ev => {
    const paths = ev.payload?.paths;
    if (Array.isArray(paths) && paths.length > 0) onPaths(paths);
  });
}

/** Subscribe to native OS Menu Bar actions (`File / Edit / View / Help`). Returns `unlisten` or `null` on web. */
export async function listenDesktopMenuActionViaTauri(
  onAction: (action: DesktopMenuAction) => void,
): Promise<(() => void) | null> {
  const api = tauriGlobal();
  if (!api?.core || typeof api.event?.listen !== 'function') return null;
  return api.event.listen<DesktopMenuActionPayload>(DESKTOP_MENU_ACTION_EVENT, ev => {
    if (typeof ev.payload?.action === 'string') onAction(ev.payload.action);
  });
}

/** Sync the active document's unsaved dirty flag and file name to the native Tauri close-guard & window title. */
export async function setDocumentDirtyViaTauri(dirty: boolean, fileName: string): Promise<boolean> {
  const api = tauriGlobal();
  if (!api?.core) return false;
  await api.core.invoke('set_document_dirty', { dirty, fileName });
  return true;
}
