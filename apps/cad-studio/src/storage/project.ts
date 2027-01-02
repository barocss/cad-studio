// CG6 S1 (DA-4): a project's files on a store (storage/store.ts). Plain files a person can read and copy:
//   <part>.bcad                        each document, exactly as Save writes it (engine/container.ts)
//   .barocss/versions/<part>.json      its version log without the documents (versions/log.ts)
//   .barocss/snapshots/<key>.bcad      each version's document by its content key: written once, never changed
//   .barocss/autosave/<part>.bcad      the work since the last save, a moment after each change
// A version log is written as recovery is (O9): its documents first, then the log naming them, so a log never names a
// document that was not kept.
import { sha256Hex } from '@barocss/cad-model/doc';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { encodeStudioFile, readStudioFileWithCache, encodeStudioSnapshot, readStudioSnapshot } from '@barocss/cad-model/doc';
import { decodeDisplayMeshSnapshot, encodeDisplayMeshSnapshot } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { checkVersions, type VersionLog } from '@barocss/cad-model/versions';
import { refusal, type ProjectStore, type StoreEntry, type StoreFile } from './store';

export const META = '.barocss';
export const versionsPath = (part: string) => `${META}/versions/${part}.json`;
export const snapshotPath = (key: string) => `${META}/snapshots/${key}.bcad`;
export const backupPath = (part: string) => `${META}/backups/${part}.bak`;
export const tempWritePath = (part: string, nonce: string) => `${META}/tmp/${part}.${nonce}.tmp`;
export const autosaveSaveBoundaryPath = (part: string) => `${META}/autosave-saved/${part}.json`;
export const autosavePath = (part: string) => `${META}/autosave/${part}`;
export const meshCachePath = (part: string) => `${META}/mesh-cache/${part}.bin`;
const isPart = (path: string) => /\.bcad$/i.test(path) && !path.startsWith(`${META}/`);

let tempWriteSerial = 0;

/** The project's documents: every .bcad outside .barocss, in path order. */
export async function partsOf(store: ProjectStore): Promise<StoreEntry[]> {
  return (await store.list()).filter(e => isPart(e.path));
}

export type ReadPart =
  | {
      doc: StudioDoc;
      notes: string[];
      tag: string;
      sha256?: string;
      cachedBodies?: BodyResult[];
      migrated?: boolean;
      fromSchema?: number;
      toSchema?: number;
      recoveredFromBackup?: boolean;
    }
  | { error: string };

async function decodePart(f: StoreFile): Promise<ReadPart> {
  const r = await readStudioFileWithCache(f.bytes);
  if ('error' in r) return r;
  return {
    doc: r.doc,
    notes: r.notes,
    tag: f.tag,
    ...(f.sha256 ? { sha256: f.sha256 } : {}),
    ...(r.cachedBodies ? { cachedBodies: r.cachedBodies } : {}),
    ...(r.migration?.migrated
      ? {
          migrated: true,
          fromSchema: r.migration.fromSchema,
          toSchema: r.migration.toSchema,
        }
      : {}),
  };
}

/** Checks whether raw bytes decode into a valid BaroCSS CAD document without mutating any store (#2383). */
export async function isValidStudioFileBytes(bytes: Uint8Array): Promise<boolean> {
  if (!bytes || bytes.byteLength === 0) return false;
  try {
    const decoded = await readStudioFileWithCache(bytes);
    return !('error' in decoded) && decoded.doc?.format === 'barocss-cad-model' && Array.isArray(decoded.doc.nodes);
  } catch {
    return false;
  }
}
/** Persist an optional instant-open display mesh cache sidecar alongside a project part. */
export async function writeCachedBodies(store: ProjectStore, part: string, doc: StudioDoc, bodies: readonly BodyResult[]): Promise<void> {
  if (!bodies.length) return;
  try {
    await store.write(meshCachePath(part), encodeDisplayMeshSnapshot(bodies, doc));
  } catch { /* Optional cache write must never fail a save or evaluation. */ }
}
/** Read an optional instant-open display mesh cache sidecar matching `doc`'s evaluation key. */
export async function readCachedBodies(store: ProjectStore, part: string, doc: StudioDoc): Promise<BodyResult[] | null> {
  try {
    const file = await store.read(meshCachePath(part));
    if (!file?.bytes.length) return null;
    return decodeDisplayMeshSnapshot(file.bytes, doc)?.bodies ?? null;
  } catch { return null; }
}
/** A document of the project, checked as Open checks a file. Refused, STORAGE_MISSING, when there is none. */
export async function readPart(store: ProjectStore, path: string) {
  const f = await store.read(path);
  if (!f) throw refusal('STORAGE_MISSING', `the project has no ${path}`);
  const part = await decodePart(f);
  return 'error' in part ? part : { ...part, bytes: f.bytes };
}

/** Reads the protected `.bak` copy of a project part, or null when none exists (#2383). */
export async function readPartBackup(store: ProjectStore, path: string) {
  const f = await store.read(backupPath(path));
  if (!f || f.bytes.byteLength === 0) return null;
  const part = await decodePart(f);
  return 'error' in part ? part : { ...part, bytes: f.bytes };
}

/**
 * Reads a project part and falls back to its protected healthy `.bak` backup if the primary file
 * is truncated or corrupted on disk (#2383). Throws `STORAGE_MISSING` if neither exists.
 */
export async function readPartWithBackupFallback(store: ProjectStore, path: string) {
  const primary = await store.read(path);
  if (primary) {
    const decoded = await decodePart(primary);
    if (!('error' in decoded)) return { ...decoded, bytes: primary.bytes };
    const bak = await readPartBackup(store, path);
    if (bak && !('error' in bak)) {
      return {
        ...bak,
        recoveredFromBackup: true,
        notes: [
          ...bak.notes,
          `Recovered from verified backup (${backupPath(path)}) after primary file failed validation.`,
        ],
      };
    }
    return decoded;
  }
  const bak = await readPartBackup(store, path);
  if (bak && !('error' in bak)) {
    return {
      ...bak,
      recoveredFromBackup: true,
      notes: [
        ...bak.notes,
        `Recovered from verified backup (${backupPath(path)}) because ${path} was missing.`,
      ],
    };
  }
  throw refusal('STORAGE_MISSING', `the project has no ${path}`);
}

/**
 * Atomically saves a document via `temp → validate → commit` with healthy `.bak` protection (#2383):
 * 1. Validates encoded bytes round-trip before touching target or `.bak`.
 * 2. Stages to `.barocss/tmp/<part>.<nonce>.tmp` and verifies read-back byte length + SHA-256.
 * 3. Promotes the existing primary file to `.barocss/backups/<part>.bak` ONLY when the existing file
 *    itself is non-empty and passes validation (never overwriting a healthy `.bak` with corrupt bytes).
 * 4. Commits target `path` with original optimistic-concurrency `expect`/`expectSha256` checks.
 */
export async function writePart(
  store: ProjectStore,
  path: string,
  doc: StudioDoc,
  o: { expect?: string | null; expectSha256?: string | null; stageTemp?: boolean } = {},
) {
  if (!isPart(path)) throw refusal('STORAGE_PATH', `a document's path ends in .bcad, outside ${META}/ (got ${path})`);
  const bytes = encodeStudioFile(doc);
  if (!(await isValidStudioFileBytes(bytes))) {
    throw refusal('STORAGE_PATH', `refused to save ${path}: encoded document failed round-trip validation`);
  }
  const expectedDigest = sha256Hex(bytes);

  // Optional explicit temp-file staging for stores without native `.crswap` swap commit (#2383).
  if (o.stageTemp) {
    const nonce = `${Date.now().toString(36)}-${++tempWriteSerial}`;
    const tmpPath = tempWritePath(path, nonce);
    try {
      await store.write(tmpPath, bytes);
      const staged = await store.read(tmpPath);
      if (!staged || staged.bytes.byteLength !== bytes.byteLength || sha256Hex(staged.bytes) !== expectedDigest) {
        throw refusal('STORAGE_UNAVAILABLE', `staged save verification failed for ${path}; original file unchanged`);
      }
    } finally {
      await store.remove(tmpPath).catch(() => {});
    }
  }

  // Rotate previous valid file into `.bak` only when overwriting an expected existing healthy file.
  if (o.expect !== null && o.expectSha256 !== null) {
    try {
      const existing = await store.read(path);
      const tagMatches = o.expect === undefined || (existing?.tag ?? null) === o.expect;
      const shaMatches =
        o.expectSha256 === undefined
        || (existing ? (existing.sha256 ?? sha256Hex(existing.bytes)) : null) === o.expectSha256;
      if (existing && existing.bytes.byteLength > 0 && tagMatches && shaMatches) {
        const existingValid = await isValidStudioFileBytes(existing.bytes);
        if (existingValid) {
          await store.write(backupPath(path), existing.bytes);
        }
      }
    } catch {
      // Backup rotation must never mask a primary compare-and-set error or lose a healthy prior `.bak`.
    }
  }

  const receipt = await store.write(path, bytes, o);
  return { ...receipt, bytes };
}

/**
 * Promotes a freshly migrated legacy `.bcad` document (`schema < current`) back to disk atomically
 * with optimistic locking so subsequent reloads read the migrated schema directly without repeated
 * migration/rebuild loops (#2383). Returns the updated receipt or null when no promotion was needed.
 */
export async function promoteMigratedSchema(
  store: ProjectStore,
  path: string,
  readResult: Extract<ReadPart, { doc: StudioDoc }> & { bytes: Uint8Array },
): Promise<{ tag: string; sha256?: string; bytes: Uint8Array } | null> {
  if (!readResult.migrated) return null;
  try {
    return await writePart(store, path, readResult.doc, {
      expect: readResult.tag,
      expectSha256: readResult.sha256 ?? sha256Hex(readResult.bytes),
    });
  } catch {
    // Non-fatal: e.g. read-only store or concurrent edit — caller still holds the in-memory migrated doc.
    return null;
  }
}

/** The log's file: everything but the documents, which are files of their own. */
type LogFile = Omit<VersionLog, 'snapshots'>;
/** A document's version log, its documents written first (those not kept yet), then the log; `expect` as writePart's. */
export async function writeVersions(store: ProjectStore, part: string, log: VersionLog, o: { expect?: string | null; expectSha256?: string | null } = {}): Promise<{ tag: string; sha256?: string }> {
  const kept = new Set((await store.list(`${META}/snapshots`)).map(e => e.path));
  for (const [key, doc] of Object.entries(log.snapshots)) if (!kept.has(snapshotPath(key))) await store.write(snapshotPath(key), encodeStudioSnapshot(doc, key));
  const file: LogFile = { format: log.format, schema: log.schema, versions: log.versions, branches: log.branches, current: log.current };
  return store.write(versionsPath(part), new TextEncoder().encode(JSON.stringify(file, null, 1)), o);
}
/** A document's version log with its documents, checked (versions/log.ts); null when it has none yet. */
export async function readVersions(store: ProjectStore, part: string): Promise<{ log: VersionLog; tag: string; sha256: string } | { error: string } | null> {
  const f = await store.read(versionsPath(part));
  if (!f) return null;
  let file: LogFile;
  try { file = JSON.parse(new TextDecoder().decode(f.bytes)) as LogFile; } catch { return { error: `${versionsPath(part)} is not JSON` }; }
  const snapshots: Record<string, StudioDoc> = {};
  for (const key of new Set((Array.isArray(file?.versions) ? file.versions : []).map(v => v?.snapshot).filter((k): k is string => typeof k === 'string'))) {
    const stored = await store.read(snapshotPath(key));
    if (!stored) continue;
    const r = await readStudioSnapshot(stored.bytes, key);
    if (r && 'doc' in r) snapshots[key] = r.doc;
    else if (r) return { error: `${snapshotPath(key)}: ${r.error}` };
  }
  const log = { ...file, snapshots } as VersionLog, problems = checkVersions(log);
  return problems.length ? { error: `${versionsPath(part)}: ${problems.slice(0, 3).map(p => `${p.message}${p.where ? ` (${p.where})` : ''}`).join('; ')}` }
    : { log, tag: f.tag, sha256: f.sha256 ?? sha256Hex(f.bytes) };
}

/** The work since the last save, kept in the project. */
export async function writeAutosave(store: ProjectStore, part: string, doc: StudioDoc, isCurrent?: () => boolean) {
  const bytes = encodeStudioFile(doc);
  return { ...await store.write(autosavePath(part), bytes, isCurrent ? { isCurrent } : undefined), bytes };
}
/** A checkpoint this tab completed before Save. Never remove or rewrite its recovery bytes. */
export async function rememberSavedCheckpoint(store: ProjectStore, part: string, saved: StoreFile, checkpoint: StoreFile): Promise<void> {
  const boundary = { format: 'barocss-autosave-save-boundary', savedTag: saved.tag, savedSHA256: sha256Hex(saved.bytes),
    checkpointTag: checkpoint.tag, checkpointSHA256: sha256Hex(checkpoint.bytes) };
  await store.write(autosaveSaveBoundaryPath(part), new TextEncoder().encode(JSON.stringify(boundary)));
}
async function predatesKnownSave(store: ProjectStore, part: string, saved: StoreFile, checkpoint: StoreFile): Promise<boolean> {
  try {
    const file = await store.read(autosaveSaveBoundaryPath(part));
    if (!file) return false;
    const b = JSON.parse(new TextDecoder().decode(file.bytes));
    return b?.format === 'barocss-autosave-save-boundary' && b.savedTag === saved.tag && b.checkpointTag === checkpoint.tag
      && b.savedSHA256 === sha256Hex(saved.bytes) && b.checkpointSHA256 === sha256Hex(checkpoint.bytes);
  } catch { return false; } // Missing, unreadable or malformed provenance must never suppress recovery.
}
/** The autosaved work, when there is some and it differs from the saved document. */
export async function readAutosave(store: ProjectStore, part: string): Promise<ReadPart | null> {
  const copy = await store.read(autosavePath(part));
  // A first native write can create an empty entry before its writable closes.
  if (!copy?.bytes.length) return null;
  const r = await decodePart(copy);
  if ('error' in r) return r;
  const saved = await store.read(part);
  // (Saved since: the same bytes as the document are nothing to offer.)
  if (saved && (sameBytes(saved.bytes, encodeStudioFile(r.doc)) || await predatesKnownSave(store, part, saved, copy))) return null;
  return r;
}
export const clearAutosave = (store: ProjectStore, part: string) => store.remove(autosavePath(part));
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
