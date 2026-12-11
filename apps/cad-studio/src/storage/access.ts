// CG6 S1 (DA-4): opening a project in the browser. A folder on disk where the browser offers the folder picker
// (showDirectoryPicker); otherwise a project in the browser's own private file system, which every current browser has.
// The last folder's handle is kept in IndexedDB, so Reopen finds it after a reload; the browser asks the person again
// for access (on a click) before it is read.
import { handleStore, type DirHandle, type HandleStoreScope } from './handleStore';
import type { ProjectStore } from './store';

type Permission = 'granted' | 'denied' | 'prompt';
interface PermissionHandle { queryPermission?(o: { mode: 'readwrite' }): Promise<Permission>; requestPermission?(o: { mode: 'readwrite' }): Promise<Permission> }
type PickerWindow = { showDirectoryPicker?(o?: { mode?: 'readwrite'; id?: string }): Promise<DirHandle> };
type StorageWithDir = { getDirectory?(): Promise<DirHandle>; persist?(): Promise<boolean> };

/** Whether the browser lets the person pick a folder on disk. */
export const canPickFolder = () => typeof window !== 'undefined' && typeof (window as unknown as PickerWindow).showDirectoryPicker === 'function';
/** Whether the browser keeps project files of its own (the origin-private file system). */
export const canKeepInBrowser = () => typeof navigator !== 'undefined' && typeof (navigator.storage as unknown as StorageWithDir | undefined)?.getDirectory === 'function';

/** A folder the person picks (null when they cancel); kept as the one Reopen offers. */
export async function pickFolder(): Promise<ProjectStore | null> {
  let dir: DirHandle;
  try { dir = await (window as unknown as PickerWindow).showDirectoryPicker!({ mode: 'readwrite', id: 'barocss-project' }); }
  catch (e) { if ((e as { name?: string })?.name === 'AbortError') return null; throw e; }
  await remember(dir);
  const scope = await resolveFolderScope(dir);
  return handleStore(dir, 'folder', scope);
}

const PROJECTS = 'projects';
const LAST_BROWSER_PROJECT_KEY = 'studio.lastBrowserProject';

/** The most recently opened browser project name, if remembered in localStorage. */
export function lastBrowserProject(): string | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_BROWSER_PROJECT_KEY) : null;
    const trimmed = raw?.trim() ?? '';
    return trimmed || null;
  } catch {
    return null;
  }
}

/** Remember (or clear with null) the most recently opened browser project name. */
export function rememberBrowserProject(name: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const trimmed = name?.trim() ?? '';
    if (trimmed) localStorage.setItem(LAST_BROWSER_PROJECT_KEY, trimmed);
    else localStorage.removeItem(LAST_BROWSER_PROJECT_KEY);
  } catch { /* ignore private-browsing quota/storage errors */ }
}

/** Sort browser project names with the most recently used project pinned first, then alphabetically. */
export function sortBrowserProjectsByRecent(names: readonly string[], recent: string | null): string[] {
  const unique = [...new Set(names)].sort((a, b) => a.localeCompare(b));
  if (!recent || !unique.includes(recent)) return unique;
  return [recent, ...unique.filter(name => name !== recent)];
}

const MAX_PROJECT_NAME_LENGTH = 100;
// Rejects path separators and reserved filesystem characters.
const INVALID_PROJECT_NAME_RE = /[<>:"/\\|?*]/;
const hasControlChar = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) < 32) return true;
  }
  return false;
};

export type ProjectNameValidation =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly error: string };

/**
 * Validates a browser project name against empty/reserved characters and
 * case-insensitive collisions with existing projects (SOMA #34).
 */
export function validateProjectName(
  rawName: string,
  existingNames: readonly string[],
  options?: { readonly allowSameAs?: string },
): ProjectNameValidation {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { ok: false, error: 'Project name cannot be empty.' };
  }
  if (trimmed === '.' || trimmed === '..' || INVALID_PROJECT_NAME_RE.test(trimmed) || hasControlChar(trimmed)) {
    return { ok: false, error: 'Project name cannot contain path separators or reserved characters.' };
  }
  if (trimmed.length > MAX_PROJECT_NAME_LENGTH) {
    return { ok: false, error: `Project name must be ${MAX_PROJECT_NAME_LENGTH} characters or fewer.` };
  }
  if (options?.allowSameAs !== undefined && trimmed.toLowerCase() === options.allowSameAs.toLowerCase()) {
    return { ok: false, error: 'Choose a different name to rename this project.' };
  }
  const lower = trimmed.toLowerCase();
  const collision = existingNames.find(existing => existing.toLowerCase() === lower);
  if (collision) {
    return { ok: false, error: `A project named "${collision}" already exists. Choose a different name.` };
  }
  return { ok: true, name: trimmed };
}

/** Suggests a non-colliding copy name (e.g. `"Bracket Copy"`, `"Bracket Copy 2"`). */
export function suggestCopyProjectName(sourceName: string, existingNames: readonly string[]): string {
  const taken = new Set(existingNames.map(n => n.toLowerCase()));
  const base = sourceName.trim() || 'Project';
  const first = `${base} Copy`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${base} Copy ${i}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} Copy ${Date.now()}`;
}

let inMemoryProjectLifecycleQueue: Promise<unknown> = Promise.resolve();

/**
 * Serializes browser project directory lifecycle mutations (copy / rename / delete)
 * across tabs via Web Locks and within a single tab/test environment via an in-memory queue.
 */
export async function withBrowserProjectMutationLock<T>(fn: () => Promise<T>): Promise<T> {
  const runQueued = (): Promise<T> => {
    const next = inMemoryProjectLifecycleQueue.then(fn, fn);
    inMemoryProjectLifecycleQueue = next.then(() => undefined, () => undefined);
    return next;
  };
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (locks?.request) {
    return locks.request('barocss:opfs:projects-lifecycle', runQueued);
  }
  return runQueued();
}

async function listDirNames(root: DirHandle): Promise<string[]> {
  const out: string[] = [];
  for await (const [name, h] of root.entries()) {
    if (h.kind === 'directory') out.push(name);
  }
  return out.sort();
}

/** Recursively copies all files and subdirectories (excluding `.crswap` temp files) from `src` to `dst`. */
export async function copyDirectoryRecursive(src: DirHandle, dst: DirHandle): Promise<void> {
  for await (const [name, entry] of src.entries()) {
    if (entry.kind === 'directory') {
      const childDst = await dst.getDirectoryHandle(name, { create: true });
      await copyDirectoryRecursive(entry, childDst);
    } else if (!name.endsWith('.crswap')) {
      const file = await entry.getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dstFile = await dst.getFileHandle(name, { create: true });
      if (!dstFile.createWritable) {
        throw new Error(`Browser storage cannot write copied file "${name}".`);
      }
      const writable = await dstFile.createWritable();
      try {
        await writable.write(bytes);
        await writable.close();
      } catch (err) {
        await writable.abort?.().catch(() => {});
        throw err;
      }
    }
  }
}

async function browserRoot(): Promise<DirHandle> {
  const storage = navigator.storage as unknown as StorageWithDir;
  // (Asked once, best effort: kept data is then not dropped when the browser runs short of space.)
  void storage.persist?.().catch(() => false);
  return (await storage.getDirectory!()).getDirectoryHandle(PROJECTS, { create: true });
}
/** A project kept in this browser, by name (made when new). */
export async function browserProject(name: string): Promise<ProjectStore> {
  const dir = await (await browserRoot()).getDirectoryHandle(name, { create: true });
  rememberBrowserProject(name);
  return handleStore(dir, 'browser', { browserProject: name });
}
/** The projects kept in this browser, by name. */
export async function browserProjects(): Promise<string[]> {
  return listDirNames(await browserRoot());
}
/**
 * Safely duplicates a browser-kept project into a brand-new project name (`SOMA #34`).
 * Leaves the source project completely untouched, refuses to overwrite existing projects,
 * and cleans up any partial target directory if copying fails midway.
 */
export async function duplicateBrowserProject(
  sourceName: string,
  targetName: string,
  rootOverride?: DirHandle,
): Promise<{ readonly name: string }> {
  return withBrowserProjectMutationLock(async () => {
    const root = rootOverride ?? await browserRoot();
    const existing = await listDirNames(root);
    if (!existing.includes(sourceName)) {
      throw new Error(`Project "${sourceName}" was not found.`);
    }
    const validation = validateProjectName(targetName, existing);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const srcDir = await root.getDirectoryHandle(sourceName, { create: false });
    const dstDir = await root.getDirectoryHandle(validation.name, { create: true });
    if (typeof srcDir.isSameEntry === 'function' && await srcDir.isSameEntry(dstDir)) {
      throw new Error('Target project refers to the same directory; choose a different name.');
    }
    try {
      await copyDirectoryRecursive(srcDir, dstDir);
    } catch (err) {
      await root.removeEntry(validation.name, { recursive: true }).catch(() => {});
      throw err;
    }
    return { name: validation.name };
  });
}
/**
 * Safely renames a browser-kept project (`SOMA #34`).
 * Refuses to overwrite existing projects (case-insensitively) and uses copy-then-remove
 * so the source project is never lost if copying fails midway.
 */
export async function renameBrowserProject(
  sourceName: string,
  targetName: string,
  rootOverride?: DirHandle,
): Promise<{ readonly from: string; readonly to: string }> {
  return withBrowserProjectMutationLock(async () => {
    const root = rootOverride ?? await browserRoot();
    const existing = await listDirNames(root);
    if (!existing.includes(sourceName)) {
      throw new Error(`Project "${sourceName}" was not found.`);
    }
    const validation = validateProjectName(targetName, existing, { allowSameAs: sourceName });
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const srcDir = await root.getDirectoryHandle(sourceName, { create: false });
    const dstDir = await root.getDirectoryHandle(validation.name, { create: true });
    if (typeof srcDir.isSameEntry === 'function' && await srcDir.isSameEntry(dstDir)) {
      throw new Error('Target project refers to the same directory; choose a different name.');
    }
    try {
      await copyDirectoryRecursive(srcDir, dstDir);
    } catch (err) {
      await root.removeEntry(validation.name, { recursive: true }).catch(() => {});
      throw err;
    }
    await root.removeEntry(sourceName, { recursive: true });
    if (lastBrowserProject() === sourceName) {
      rememberBrowserProject(validation.name);
    }
    return { from: sourceName, to: validation.name };
  });
}
/** Delete a browser-kept project and all of its stored files/versions. */
export async function deleteBrowserProject(name: string): Promise<void> {
  return withBrowserProjectMutationLock(async () => {
    try {
      await (await browserRoot()).removeEntry(name, { recursive: true });
    } catch (e) {
      if ((e as { name?: string })?.name !== 'NotFoundError') throw e;
    }
    if (lastBrowserProject() === name) rememberBrowserProject(null);
  });
}

// ——— the last folder, for Reopen
const DB = 'studio.projects', STORE = 'handles', RECENT = 'recent';
function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function remember(dir: DirHandle): Promise<void> {
  const db = await openDb(); if (!db) return;
  try { await new Promise<void>(resolve => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(dir, RECENT); t.oncomplete = t.onerror = t.onabort = () => resolve(); }); }
  catch { /* a handle the browser cannot keep: Reopen then not offered */ } finally { db.close(); }
}
/** The last folder picked, when the browser kept its handle (its name, to offer Reopen). */
export async function recentFolder(): Promise<DirHandle | null> {
  const db = await openDb(); if (!db) return null;
  try { return await new Promise<DirHandle | null>(resolve => { const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(RECENT); r.onsuccess = () => resolve((r.result as DirHandle) ?? null); r.onerror = () => resolve(null); }); }
  catch { return null; } finally { db.close(); }
}
/** The last folder reopened (call on a click: the browser may ask the person for access again); null when refused. */
export async function reopenFolder(dir: DirHandle): Promise<ProjectStore | null> {
  const h = dir as unknown as PermissionHandle, mode = { mode: 'readwrite' as const };
  let state = await h.queryPermission?.(mode) ?? 'granted';
  if (state === 'prompt') state = await h.requestPermission?.(mode) ?? 'denied';
  if (state !== 'granted') return null;
  const scope = await resolveFolderScope(dir);
  return handleStore(dir, 'folder', scope);
}

// ——— canonical same-origin native folder lock scopes (by FileSystemHandle.isSameEntry)
const SCOPE_DB = 'studio.folderScopes', SCOPE_STORE = 'scopes', MAX_FOLDER_SCOPES = 64;
interface StoredFolderScope { id: string; handle: DirHandle; usedAt: number }
const memoryFolderScopes: StoredFolderScope[] = [];

function openScopeDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const r = indexedDB.open(SCOPE_DB, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(SCOPE_STORE)) {
          r.result.createObjectStore(SCOPE_STORE, { keyPath: 'id' });
        }
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function readFolderScopes(db: IDBDatabase): Promise<StoredFolderScope[]> {
  try {
    return await new Promise<StoredFolderScope[]>(resolve => {
      const req = db.transaction(SCOPE_STORE, 'readonly').objectStore(SCOPE_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result as StoredFolderScope[] : []);
      req.onerror = () => resolve([]);
    });
  } catch { return []; }
}

async function writeFolderScopes(db: IDBDatabase, put: StoredFolderScope[], removeIds: readonly string[]): Promise<boolean> {
  try {
    return await new Promise<boolean>(resolve => {
      const tx = db.transaction(SCOPE_STORE, 'readwrite');
      const store = tx.objectStore(SCOPE_STORE);
      for (const entry of put) store.put(entry);
      for (const id of removeIds) store.delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => resolve(false);
    });
  } catch { return false; }
}

const freshFolderId = () => typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

async function resolveFolderScope(dir: DirHandle): Promise<HandleStoreScope | undefined> {
  if (typeof dir.isSameEntry !== 'function') return undefined;
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks?.request) return { folder: null };
  return locks.request('barocss:folder:scope-registry', async () => {
    const db = await openScopeDb();
    try {
      if (db) {
        const entries = (await readFolderScopes(db)).sort((a, b) => b.usedAt - a.usedAt);
        for (const entry of entries) {
          try {
            if (await dir.isSameEntry!(entry.handle)) {
              await writeFolderScopes(db, [{ id: entry.id, handle: dir, usedAt: Date.now() }], []);
              return { folder: entry.id };
            }
          } catch { /* Stale or revoked stored handle: skip and check remaining entries. */ }
        }
        const id = freshFolderId();
        const expiredIds = entries.slice(MAX_FOLDER_SCOPES - 1).map(entry => entry.id);
        if (await writeFolderScopes(db, [{ id, handle: dir, usedAt: Date.now() }], expiredIds)) {
          return { folder: id };
        }
      }
      for (const entry of memoryFolderScopes) {
        try {
          if (await dir.isSameEntry!(entry.handle)) {
            entry.usedAt = Date.now();
            return { folder: entry.id };
          }
        } catch { /* Ignore non-comparable mock handle. */ }
      }
      const id = freshFolderId();
      memoryFolderScopes.unshift({ id, handle: dir, usedAt: Date.now() });
      if (memoryFolderScopes.length > MAX_FOLDER_SCOPES) memoryFolderScopes.length = MAX_FOLDER_SCOPES;
      return { folder: id };
    } finally { db?.close(); }
  });
}
