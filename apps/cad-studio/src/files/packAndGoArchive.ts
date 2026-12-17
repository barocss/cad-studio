// Pack & Go Self-Contained Project Archive (`.bcad-pkg.zip`, barocss/cad-studio#58):
// Bundles the active `.bcad` document, referenced sub-assemblies/parts (`doc.instances`),
// 2D drawing sheets (`doc.drawing`), embedded reference canvas images (`doc.canvases`),
// custom PBR materials (`doc.render.materials`), and `plugins.lock.json` (with SRI hashes)
// into one portable offline ZIP archive, and restores the full project cleanly offline.
import {
  canonical,
  digestOf,
  encodeStudioFile,
  encodeStudioSnapshot,
  readStudioSnapshot,
  getBlob,
  putBlob,
  readRender,
  readStudioFile,
  revisionContent,
  sha256Hex,
  sha256Text,
  writeZip,
  type StudioDoc,
  type ZipEntry,
} from '@barocss/cad-model/doc';
import { readDrawing } from '@barocss/cad-model/drawing';
import { checkVersions, type Version, type VersionLog } from '@barocss/cad-model/versions/log';
import { readVersions, writeVersions } from '../storage/project';
import type { ProjectStore } from '../storage/store';
import { readZipEntries } from './releaseEvidenceBundle';
import {
  loadPersistedInstalledPlugins,
  type PersistedInstalledPlugin,
} from '../plugins/studioPluginHost';

export const PACK_AND_GO_EXT = '.bcad-pkg.zip' as const;
export const PACK_AND_GO_FORMAT = 'barocss-pack-and-go' as const;
export const PACK_AND_GO_VERSION = 1 as const;
export const PACK_AND_GO_MANIFEST_PATH = 'manifest.json' as const;
export const PLUGINS_LOCK_PATH = 'plugins.lock.json' as const;
export const VERSION_LOG_PATH = 'versions/log.json' as const;
export const VERSION_SNAPSHOTS_PREFIX = 'versions/snapshots/' as const;

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

export function isPackAndGoArchive(fileName: string): boolean {
  return /\.bcad-pkg\.zip$/i.test(fileName.trim());
}

export function stripPackAndGoExtension(fileName: string): string {
  return fileName.trim().replace(/\.bcad-pkg\.zip$/i, '') || 'project';
}

function safeSegment(name: string, fallback: string): string {
  const cleaned = name
    .trim()
    .replace(/\.bcad-pkg\.zip$/i, '')
    .replace(/\.bcad$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function extForMimeType(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower === 'image/png') return 'png';
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'jpg';
  if (lower === 'image/webp') return 'webp';
  if (lower === 'image/svg+xml') return 'svg';
  return 'bin';
}

export type PackAndGoEntryRole =
  | 'primary-bcad'
  | 'sub-assembly-part'
  | 'drawing-sheets'
  | 'canvas-index'
  | 'canvas-image'
  | 'custom-materials'
  | 'plugins-lock'
  | 'version-log'
  | 'version-snapshot';

export interface PackAndGoEntryDigest {
  readonly path: string;
  readonly role: PackAndGoEntryRole;
  readonly mediaType: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface PackAndGoPluginLockEntry {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly bundleUrl: string;
  readonly integrity?: string;
  readonly customUrl?: boolean;
}

export interface PackAndGoPluginsLock {
  readonly format: 'barocss-plugins-lock';
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly plugins: readonly PackAndGoPluginLockEntry[];
}

export interface PackAndGoCanvasAssetRecord {
  readonly id: string;
  readonly blob: string;
  readonly path: string;
  readonly mimeType: string;
}

export interface PackAndGoManifest {
  readonly format: typeof PACK_AND_GO_FORMAT;
  readonly version: typeof PACK_AND_GO_VERSION;
  readonly name: string;
  readonly createdAt: string;
  readonly primaryDocPath: string;
  readonly documentRevision: string;
  readonly summary: {
    readonly subPartCount: number;
    readonly hasDrawing: boolean;
    readonly canvasImageCount: number;
    readonly customMaterialCount: number;
    readonly lockedPluginCount: number;
    readonly versionCount?: number;
    readonly branchCount?: number;
    readonly snapshotCount?: number;
  };
  readonly entries: readonly PackAndGoEntryDigest[];
  readonly integrity: {
    readonly algorithm: 'SHA-256';
    readonly entriesMerkleSha256: string;
  };
}

export interface PackAndGoBuildInput {
  readonly doc: StudioDoc;
  readonly name: string;
  readonly installedPlugins?: readonly PersistedInstalledPlugin[];
  readonly timestamp?: string;
  /** Optional project VersionLog (branches + snapshots) to bundle into the archive (#761). */
  readonly versionLog?: VersionLog | null;
  /** Whether to include `versionLog` when supplied (defaults to `true`). */
  readonly includeVersionHistory?: boolean;
}

export interface PackAndGoBuildResult {
  readonly fileName: string;
  readonly zip: Uint8Array;
  readonly files: Map<string, Uint8Array>;
  readonly manifest: PackAndGoManifest;
  readonly pluginsLock: PackAndGoPluginsLock;
}

export type PackAndGoReadResult =
  | {
      readonly ok: true;
      readonly name: string;
      readonly doc: StudioDoc;
      readonly manifest: PackAndGoManifest;
      readonly pluginsLock: PackAndGoPluginsLock | null;
      readonly missingPlugins: readonly PackAndGoPluginLockEntry[];
      readonly restoredCanvases: number;
      readonly restoredMaterials: number;
      readonly verifiedEntries: number;
      readonly versionLog: VersionLog | null;
      readonly restoredVersionCount: number;
      readonly restoredBranchCount: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Packages the active Studio project into a self-contained `.bcad-pkg.zip` archive.
 */
export async function buildPackAndGoArchive(input: PackAndGoBuildInput): Promise<PackAndGoBuildResult> {
  const baseName = safeSegment(input.name, 'project');
  const createdAt = input.timestamp ?? new Date().toISOString();
  const doc = input.doc;
  const installedPlugins = input.installedPlugins ?? loadPersistedInstalledPlugins();

  const files = new Map<string, Uint8Array>();
  const entryMeta: Array<{ path: string; role: PackAndGoEntryRole; mediaType: string }> = [];

  const addFile = (path: string, role: PackAndGoEntryRole, mediaType: string, data: Uint8Array) => {
    files.set(path, data);
    entryMeta.push({ path, role, mediaType });
  };

  // 1. Primary `.bcad` project document
  const primaryDocPath = `project/${baseName}.bcad`;
  const primaryDocBytes = encodeStudioFile(doc);
  addFile(primaryDocPath, 'primary-bcad', 'application/vnd.barocss.cad+bcad', primaryDocBytes);
  const decodedPrimary = await readStudioFile(primaryDocBytes);
  const canonicalPrimaryDoc = 'error' in decodedPrimary ? doc : decodedPrimary.doc;

  // 2. Referenced sub-assemblies / placed parts (`doc.instances`) as standalone `.bcad` files
  const instances = doc.instances ?? [];
  instances.forEach((inst, idx) => {
    const partSlug = safeSegment(inst.name || inst.id, `part-${idx + 1}`);
    const partPath = `parts/${String(idx + 1).padStart(2, '0')}-${partSlug}.bcad`;
    addFile(partPath, 'sub-assembly-part', 'application/vnd.barocss.cad+bcad', encodeStudioFile(inst.doc));
  });

  // 3. 2D drawing sheets (`doc.drawing`)
  const hasDrawing = Boolean(doc.drawing);
  if (doc.drawing) {
    addFile(
      'drawing/sheets.json',
      'drawing-sheets',
      'application/json',
      enc.encode(JSON.stringify(doc.drawing, null, 2) + '\n'),
    );
  }

  // 4. Embedded reference canvas images (`doc.canvases` via blob store)
  const canvasRecords: PackAndGoCanvasAssetRecord[] = [];
  const rawCanvases = Array.isArray(doc.canvases) ? doc.canvases : [];
  rawCanvases.forEach((canvas, idx) => {
    if (!canvas || typeof canvas !== 'object') return;
    const id = typeof canvas.id === 'string' && canvas.id.trim() ? canvas.id.trim() : `canvas-${idx + 1}`;
    const rawBytes = typeof canvas.blob === 'string' ? getBlob(canvas.blob) : undefined;
    if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength === 0) return;
    const mimeType = typeof canvas.mimeType === 'string' && canvas.mimeType ? canvas.mimeType : 'image/png';
    const path = `assets/canvases/${safeSegment(id, `canvas-${idx + 1}`)}.${extForMimeType(mimeType)}`;
    addFile(path, 'canvas-image', mimeType, rawBytes.slice());
    canvasRecords.push({ id, blob: canvas.blob, path, mimeType });
  });
  if (canvasRecords.length > 0) {
    addFile(
      'assets/canvases/index.json',
      'canvas-index',
      'application/json',
      enc.encode(JSON.stringify({ canvases: canvasRecords }, null, 2) + '\n'),
    );
  }

  // 5. Custom materials (`doc.render.materials`)
  const customMaterials = doc.render?.materials;
  const customMaterialKeys = customMaterials ? Object.keys(customMaterials) : [];
  if (customMaterials && customMaterialKeys.length > 0) {
    addFile(
      'materials/custom-materials.json',
      'custom-materials',
      'application/json',
      enc.encode(JSON.stringify(customMaterials, null, 2) + '\n'),
    );
  }

  // 6. Plugin version lockfile (`plugins.lock.json` with SRI hashes)
  const pluginsLock: PackAndGoPluginsLock = {
    format: 'barocss-plugins-lock',
    schemaVersion: 1,
    generatedAt: createdAt,
    plugins: [...installedPlugins]
      .map(p => ({
        id: p.id,
        name: p.name,
        version: p.version,
        bundleUrl: p.bundleUrl,
        ...(p.sha384 ? { integrity: p.sha384 } : {}),
        ...(p.customUrl ? { customUrl: true } : {}),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
  addFile(
    PLUGINS_LOCK_PATH,
    'plugins-lock',
    'application/json',
    enc.encode(JSON.stringify(pluginsLock, null, 2) + '\n'),
  );

  // 6b. Optional version history (branches + snapshots, #761)
  let bundledVersionCount = 0;
  let bundledBranchCount = 0;
  let bundledSnapshotCount = 0;
  const includeHistory = input.includeVersionHistory !== false;
  if (includeHistory && input.versionLog) {
    const problems = checkVersions(input.versionLog);
    if (problems.length > 0) {
      throw new Error(`Cannot bundle invalid version history: ${problems[0].message}`);
    }
    const logMeta = {
      format: input.versionLog.format,
      schema: input.versionLog.schema,
      versions: input.versionLog.versions,
      branches: input.versionLog.branches,
      current: input.versionLog.current,
    };
    addFile(
      VERSION_LOG_PATH,
      'version-log',
      'application/json',
      enc.encode(JSON.stringify(logMeta, null, 2) + '\n'),
    );
    const snapshotKeys = Object.keys(input.versionLog.snapshots).sort();
    for (const key of snapshotKeys) {
      const snapDoc = input.versionLog.snapshots[key];
      if (!snapDoc) continue;
      addFile(
        `${VERSION_SNAPSHOTS_PREFIX}${key}.bcad`,
        'version-snapshot',
        'application/vnd.barocss.cad+bcad',
        encodeStudioSnapshot(snapDoc, key),
      );
      bundledSnapshotCount++;
    }
    bundledVersionCount = input.versionLog.versions.length;
    bundledBranchCount = input.versionLog.branches.length;
  }

  // 7. Compute deterministic per-entry SHA-256 digests and `manifest.json`
  const entries: PackAndGoEntryDigest[] = entryMeta
    .map(meta => {
      const data = files.get(meta.path)!;
      return {
        path: meta.path,
        role: meta.role,
        mediaType: meta.mediaType,
        bytes: data.byteLength,
        sha256: sha256Hex(data),
      };
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const manifest: PackAndGoManifest = {
    format: PACK_AND_GO_FORMAT,
    version: PACK_AND_GO_VERSION,
    name: baseName,
    createdAt,
    primaryDocPath,
    documentRevision: digestOf(revisionContent(canonicalPrimaryDoc)),
    summary: {
      subPartCount: instances.length,
      hasDrawing,
      canvasImageCount: canvasRecords.length,
      customMaterialCount: customMaterialKeys.length,
      lockedPluginCount: pluginsLock.plugins.length,
      ...(bundledVersionCount > 0 || bundledBranchCount > 0 ? { versionCount: bundledVersionCount, branchCount: bundledBranchCount, snapshotCount: bundledSnapshotCount } : {}),
    },
    entries,
    integrity: {
      algorithm: 'SHA-256',
      entriesMerkleSha256: sha256Text(canonical(entries)),
    },
  };
  files.set(PACK_AND_GO_MANIFEST_PATH, enc.encode(JSON.stringify(manifest, null, 2) + '\n'));

  // 8. Package deterministic ZIP archive
  const zipDate = new Date(createdAt);
  const zipEntries: ZipEntry[] = [...files.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, data]) => ({
      name: path,
      data,
      deflate: !path.endsWith('.bcad') && !path.endsWith('.png') && !path.endsWith('.jpg') && !path.endsWith('.webp'),
    }));
  const zip = await writeZip(zipEntries, Number.isNaN(zipDate.getTime()) ? new Date() : zipDate);

  return {
    fileName: `${baseName}${PACK_AND_GO_EXT}`,
    zip,
    files,
    manifest,
    pluginsLock,
  };
}

/**
 * Reads, verifies SHA-256 integrity, and restores a `.bcad-pkg.zip` Pack & Go archive completely offline.
 */
export async function readPackAndGoArchive(
  zipBytes: Uint8Array,
  installedPlugins?: readonly PersistedInstalledPlugin[],
): Promise<PackAndGoReadResult> {
  let files: Map<string, Uint8Array>;
  try {
    files = await readZipEntries(zipBytes);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid Pack & Go archive: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const manifestBytes = files.get(PACK_AND_GO_MANIFEST_PATH);
  if (!manifestBytes) {
    return { ok: false, error: `Pack & Go archive is missing ${PACK_AND_GO_MANIFEST_PATH}.` };
  }

  let manifest: PackAndGoManifest;
  try {
    manifest = JSON.parse(dec.decode(manifestBytes)) as PackAndGoManifest;
  } catch {
    return { ok: false, error: `${PACK_AND_GO_MANIFEST_PATH} is not valid JSON.` };
  }

  if (manifest.format !== PACK_AND_GO_FORMAT || manifest.version !== PACK_AND_GO_VERSION) {
    return {
      ok: false,
      error: `Unsupported Pack & Go format/version: ${String(manifest.format)} v${String(manifest.version)}.`,
    };
  }

  if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    return { ok: false, error: 'Pack & Go manifest entries list is empty or invalid.' };
  }

  // Verify entry Merkle root and every entry's exact byte size & SHA-256 digest
  const expectedMerkle = sha256Text(canonical(manifest.entries));
  if (manifest.integrity?.entriesMerkleSha256 !== expectedMerkle) {
    return { ok: false, error: 'Pack & Go manifest integrity check failed (Merkle root mismatch).' };
  }

  const verifiedPaths = new Set<string>();
  for (const entry of manifest.entries) {
    if (!entry || typeof entry.path !== 'string' || !entry.path || entry.path === PACK_AND_GO_MANIFEST_PATH) {
      return { ok: false, error: `Pack & Go manifest contains invalid entry path: ${String(entry?.path)}` };
    }
    if (verifiedPaths.has(entry.path)) {
      return { ok: false, error: `Pack & Go manifest contains duplicate entry: ${entry.path}` };
    }
    const data = files.get(entry.path);
    if (!data) {
      return { ok: false, error: `Pack & Go archive is missing entry: ${entry.path}` };
    }
    if (data.byteLength !== entry.bytes || sha256Hex(data) !== entry.sha256) {
      return { ok: false, error: `Pack & Go entry failed SHA-256 integrity check: ${entry.path}` };
    }
    verifiedPaths.add(entry.path);
  }

  if (typeof manifest.primaryDocPath !== 'string' || !verifiedPaths.has(manifest.primaryDocPath)) {
    return {
      ok: false,
      error: `Pack & Go manifest is missing verified primary document entry: ${String(manifest.primaryDocPath)}`,
    };
  }

  for (const filePath of files.keys()) {
    if (filePath === PACK_AND_GO_MANIFEST_PATH) continue;
    if (!verifiedPaths.has(filePath)) {
      return { ok: false, error: `Pack & Go archive contains unlisted file: ${filePath}` };
    }
  }

  // Decode primary `.bcad` document & verify `documentRevision`
  const primaryBytes = files.get(manifest.primaryDocPath);
  if (!primaryBytes) {
    return { ok: false, error: `Missing primary project file: ${manifest.primaryDocPath}` };
  }
  const decoded = await readStudioFile(primaryBytes);
  if ('error' in decoded) {
    return { ok: false, error: `Could not decode ${manifest.primaryDocPath}: ${decoded.error}` };
  }
  const actualRevision = digestOf(revisionContent(decoded.doc));
  if (typeof manifest.documentRevision !== 'string' || !manifest.documentRevision || actualRevision !== manifest.documentRevision) {
    return {
      ok: false,
      error: `Pack & Go primary document revision mismatch: expected ${String(manifest.documentRevision)}, got ${actualRevision}.`,
    };
  }

  let doc: StudioDoc = decoded.doc;

  // Restore 2D drawing sheets if verified in manifest and missing in primary doc
  const drawingBytes = verifiedPaths.has('drawing/sheets.json') ? files.get('drawing/sheets.json') : undefined;
  if (drawingBytes && !doc.drawing) {
    try {
      const parsedDrawing = JSON.parse(dec.decode(drawingBytes));
      doc = { ...doc, drawing: readDrawing(parsedDrawing) };
    } catch {
      // Keep primary doc state if drawing JSON is malformed
    }
  }

  // Restore custom materials if verified in manifest and missing in primary doc
  let restoredMaterials = 0;
  const materialsBytes = verifiedPaths.has('materials/custom-materials.json')
    ? files.get('materials/custom-materials.json')
    : undefined;
  if (materialsBytes) {
    try {
      const parsedMaterials = JSON.parse(dec.decode(materialsBytes)) as Record<string, unknown>;
      const existing = doc.render?.materials ?? {};
      const merged = { ...parsedMaterials, ...existing };
      restoredMaterials = Object.keys(parsedMaterials).length;
      if (Object.keys(merged).length > Object.keys(existing).length) {
        const baseRender = doc.render ? readRender(doc.render) : readRender({});
        doc = { ...doc, render: readRender({ ...baseRender, materials: merged }) };
      }
    } catch {
      // Keep primary doc state
    }
  }

  // Re-hydrate reference canvas image blobs into the local blob store (verified paths only)
  let restoredCanvases = 0;
  const canvasIndexBytes = verifiedPaths.has('assets/canvases/index.json')
    ? files.get('assets/canvases/index.json')
    : undefined;
  if (canvasIndexBytes) {
    try {
      const parsed = JSON.parse(dec.decode(canvasIndexBytes)) as { canvases?: PackAndGoCanvasAssetRecord[] };
      for (const asset of parsed.canvases ?? []) {
        if (typeof asset?.path !== 'string' || !verifiedPaths.has(asset.path)) continue;
        const imgBytes = files.get(asset.path);
        if (!imgBytes) continue;
        await putBlob(imgBytes);
        restoredCanvases++;
      }
    } catch {
      // Keep primary doc state
    }
  }

  // Read `plugins.lock.json` (verified path only) and check against locally installed plugins
  let pluginsLock: PackAndGoPluginsLock | null = null;
  const missingPlugins: PackAndGoPluginLockEntry[] = [];
  const lockBytes = verifiedPaths.has(PLUGINS_LOCK_PATH) ? files.get(PLUGINS_LOCK_PATH) : undefined;
  if (lockBytes) {
    try {
      pluginsLock = JSON.parse(dec.decode(lockBytes)) as PackAndGoPluginsLock;
      const local = installedPlugins ?? loadPersistedInstalledPlugins();
      const localById = new Map(local.map(p => [p.id, p]));
      for (const locked of pluginsLock.plugins ?? []) {
        const installed = localById.get(locked.id);
        if (!installed || (locked.integrity && installed.sha384 !== locked.integrity)) {
          missingPlugins.push(locked);
        }
      }
    } catch {
      pluginsLock = null;
    }
  }

  // Restore embedded version history (branches + snapshots, #761)
  let versionLog: VersionLog | null = null;
  const versionLogBytes = verifiedPaths.has(VERSION_LOG_PATH) ? files.get(VERSION_LOG_PATH) : undefined;
  if (versionLogBytes) {
    let logMeta: Omit<VersionLog, 'snapshots'>;
    try {
      logMeta = JSON.parse(dec.decode(versionLogBytes)) as Omit<VersionLog, 'snapshots'>;
    } catch {
      return { ok: false, error: `Pack & Go ${VERSION_LOG_PATH} is not valid JSON.` };
    }
    const snapshots: Record<string, StudioDoc> = {};
    const neededKeys = new Set(
      (Array.isArray(logMeta?.versions) ? logMeta.versions : [])
        .map(v => v?.snapshot)
        .filter((k): k is string => typeof k === 'string' && k.length > 0),
    );
    for (const key of neededKeys) {
      const snapPath = `${VERSION_SNAPSHOTS_PREFIX}${key}.bcad`;
      if (!verifiedPaths.has(snapPath)) {
        return { ok: false, error: `Pack & Go version history is missing snapshot: ${snapPath}` };
      }
      const snapBytes = files.get(snapPath);
      if (!snapBytes) {
        return { ok: false, error: `Pack & Go version history is missing snapshot bytes: ${snapPath}` };
      }
      const decodedSnap = await readStudioSnapshot(snapBytes, key);
      if (!decodedSnap || 'error' in decodedSnap) {
        return {
          ok: false,
          error: `Pack & Go snapshot ${snapPath} could not be decoded: ${decodedSnap && 'error' in decodedSnap ? decodedSnap.error : 'invalid snapshot'}`,
        };
      }
      snapshots[key] = decodedSnap.doc;
    }
    const assembled = { ...logMeta, snapshots } as VersionLog;
    const problems = checkVersions(assembled);
    if (problems.length > 0) {
      return {
        ok: false,
        error: `Pack & Go version history is invalid: ${problems.slice(0, 3).map(p => p.message).join('; ')}`,
      };
    }
    versionLog = assembled;
  }

  return {
    ok: true,
    name: manifest.name || 'project',
    doc,
    manifest,
    pluginsLock,
    missingPlugins,
    restoredCanvases,
    restoredMaterials,
    verifiedEntries: manifest.entries.length,
    versionLog,
    restoredVersionCount: versionLog ? versionLog.versions.length : 0,
    restoredBranchCount: versionLog ? versionLog.branches.length : 0,
  };
}

function isAncestorOf(versionsById: ReadonlyMap<string, Version>, ancestorId: string, descendantId: string): boolean {
  if (ancestorId === descendantId) return true;
  const visited = new Set<string>();
  const stack: string[] = [descendantId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const v = versionsById.get(id);
    if (!v) continue;
    for (const parentId of v.parents ?? []) {
      if (parentId === ancestorId) return true;
      stack.push(parentId);
    }
  }
  return false;
}

/**
 * Union-merges an incoming Pack & Go `VersionLog` into an existing `VersionLog` (#761).
 * - Preserves all versions and content-addressed snapshots from both logs without duplication.
 * - Preserves all local branches; fast-forwards a branch when the incoming head strictly descends from it,
 *   or adds a non-colliding `<name>-imported` branch if heads diverged so no imported tip is lost.
 */
export function mergeVersionLogsUnion(existing: VersionLog | null | undefined, incoming: VersionLog): VersionLog {
  if (!existing) {
    return {
      format: incoming.format,
      schema: incoming.schema,
      versions: [...incoming.versions],
      branches: [...incoming.branches],
      current: incoming.current,
      snapshots: { ...incoming.snapshots },
    };
  }

  const versionsById = new Map<string, Version>();
  for (const v of existing.versions) versionsById.set(v.id, v);
  for (const v of incoming.versions) {
    if (!versionsById.has(v.id)) versionsById.set(v.id, v);
  }

  const snapshots: Record<string, StudioDoc> = {
    ...incoming.snapshots,
    ...existing.snapshots,
  };

  const branchesByName = new Map(existing.branches.map(b => [b.name, b]));
  const allocateBranchName = (base: string): string => {
    let candidate = `${base}-imported`;
    let n = 2;
    while (branchesByName.has(candidate)) {
      candidate = `${base}-imported-${n++}`;
    }
    return candidate;
  };

  for (const incBranch of incoming.branches) {
    const localBranch = branchesByName.get(incBranch.name);
    if (!localBranch) {
      branchesByName.set(incBranch.name, incBranch);
      continue;
    }
    if (localBranch.head === incBranch.head) continue;
    if (isAncestorOf(versionsById, localBranch.head, incBranch.head)) {
      // Fast-forward: incoming branch strictly advances local branch
      branchesByName.set(incBranch.name, { ...localBranch, head: incBranch.head });
    } else if (!isAncestorOf(versionsById, incBranch.head, localBranch.head)) {
      // Divergent heads: keep local branch untouched and preserve incoming tip under a unique imported branch name
      const importedName = allocateBranchName(incBranch.name);
      branchesByName.set(importedName, { ...incBranch, name: importedName });
    }
  }

  return {
    format: existing.format,
    schema: existing.schema,
    versions: [...versionsById.values()],
    branches: [...branchesByName.values()],
    current: branchesByName.has(existing.current) ? existing.current : incoming.current,
    snapshots,
  };
}

/**
 * Restores an imported Pack & Go `VersionLog` into a `ProjectStore`, union-merging with any existing
 * sidecar log at `.barocss/versions/<part>.json` (#761).
 */
export async function restorePackAndGoVersionHistory(
  store: ProjectStore,
  part: string,
  incoming: VersionLog,
): Promise<{ log: VersionLog; mergedWithExisting: boolean; versionCount: number; branchCount: number }> {
  const existingRes = await readVersions(store, part);
  const existingLog = existingRes && 'log' in existingRes ? existingRes.log : null;
  const existingTag = existingRes && 'tag' in existingRes ? existingRes.tag : undefined;
  const existingSha256 = existingRes && 'sha256' in existingRes ? existingRes.sha256 : undefined;
  const merged = mergeVersionLogsUnion(existingLog, incoming);
  await writeVersions(store, part, merged, existingTag !== undefined ? { expect: existingTag, expectSha256: existingSha256 } : {});
  return {
    log: merged,
    mergedWithExisting: existingLog !== null,
    versionCount: merged.versions.length,
    branchCount: merged.branches.length,
  };
}
