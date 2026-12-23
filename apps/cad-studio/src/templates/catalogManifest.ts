/**
 * Deterministic Template & Robot Sample Catalog Manifest, Versioning,
 * Mechanism Coverage Summary, Removed-Item Guidance, and Session Consistency (#1096).
 */
import {
  ASSEMBLY_TEMPLATES,
  BUILT_IN,
  PARAMETRIC_TEMPLATES,
  type StudioTemplateEntry,
} from '../app/templates';
import { ROBOT_SAMPLES, type RobotSample } from '../app/samples';
import type { StudioMessageKey } from '../i18n/studioI18n';

export const CATALOG_SCHEMA_VERSION = 'v1' as const;
export const CATALOG_MANIFEST_VERSION_STORAGE_KEY = 'studio.catalog.lastSeenVersion';

export type CatalogEntryKind = 'parametric' | 'assemblies' | 'robots' | 'starters';

export type RobotMechanismCategoryId =
  | 'serial'
  | 'cartesian'
  | 'gripper'
  | 'closed-loop'
  | 'geared'
  | 'parallel'
  | 'cam-follower'
  | 'mobile-wheeled';

export interface RobotMechanismCategoryDef {
  readonly id: RobotMechanismCategoryId;
  readonly labelKey: StudioMessageKey;
}

/** Ordered list of mechanism/kinematic categories tracked for robot sample coverage. */
export const ROBOT_MECHANISM_CATEGORIES: readonly RobotMechanismCategoryDef[] = [
  { id: 'serial', labelKey: 'templates.catalog.mech.serial' },
  { id: 'cartesian', labelKey: 'templates.catalog.mech.cartesian' },
  { id: 'gripper', labelKey: 'templates.catalog.mech.gripper' },
  { id: 'closed-loop', labelKey: 'templates.catalog.mech.closed-loop' },
  { id: 'geared', labelKey: 'templates.catalog.mech.geared' },
  { id: 'parallel', labelKey: 'templates.catalog.mech.parallel' },
  { id: 'cam-follower', labelKey: 'templates.catalog.mech.cam-follower' },
  { id: 'mobile-wheeled', labelKey: 'templates.catalog.mech.mobile-wheeled' },
];

/** Canonical 1:1 mapping from each robot sample ID to its primary mechanism category. */
export const ROBOT_MECHANISM_CATEGORY_BY_SAMPLE_ID: Readonly<Record<string, RobotMechanismCategoryId>> = {
  'arm-2r': 'serial',
  'scara': 'serial',
  'arm-6r': 'serial',
  'pan-tilt': 'serial',
  'gantry-ppp': 'cartesian',
  'gripper': 'gripper',
  'four-bar': 'closed-loop',
  'gear-joint': 'geared',
};

export interface RobotCoverageSummary {
  readonly id: RobotMechanismCategoryId;
  readonly labelKey: StudioMessageKey;
  readonly count: number;
  readonly covered: boolean;
  readonly sampleIds: readonly string[];
}

export interface CatalogManifestEntry {
  readonly id: string;
  readonly kind: CatalogEntryKind;
  readonly title: string;
  readonly sourceFile?: string;
  readonly mechanismCategory?: RobotMechanismCategoryId;
}

export interface CatalogManifest {
  readonly schemaVersion: typeof CATALOG_SCHEMA_VERSION;
  readonly hash: string;
  readonly version: string;
  readonly entries: readonly CatalogManifestEntry[];
  readonly templateIds: readonly string[];
  readonly robotSampleIds: readonly string[];
  readonly robotCoverage: readonly RobotCoverageSummary[];
}

export interface RemovedCatalogItem {
  readonly legacyId: string;
  readonly legacyName: string;
  readonly aliases: readonly string[];
  readonly status: 'renamed' | 'removed' | 'not-included';
  readonly reasonKey: StudioMessageKey;
  readonly replacementId?: string;
  readonly replacementName?: string;
  readonly replacementSearchQuery?: string;
}

/**
 * Registry of previously removed, renamed, or explicitly not-yet-included catalog items.
 * Searching for these terms surfaces actionable localized guidance instead of an empty dead end.
 */
export const REMOVED_OR_REPLACED_CATALOG_ITEMS: readonly RemovedCatalogItem[] = [
  {
    legacyId: 'legacy-articulated-arm',
    legacyName: '6-Axis Articulated Arm (Legacy)',
    aliases: ['articulated arm', '6-axis arm', '6dof arm legacy', 'robot arm legacy', '구형 로봇암'],
    status: 'renamed',
    reasonKey: 'templates.catalog.removedReason.renamedArticulated',
    replacementId: 'assemblies:6-DOF Industrial Robot Arm',
    replacementName: '6-DOF Industrial Robot Arm',
    replacementSearchQuery: '6-DOF Industrial Robot Arm',
  },
  {
    legacyId: 'legacy-simple-bracket',
    legacyName: 'Simple Mounting Bracket',
    aliases: ['simple bracket', 'simple mounting bracket', 'l-bracket', 'legacy bracket', '구형 브래킷'],
    status: 'renamed',
    reasonKey: 'templates.catalog.removedReason.renamedBracket',
    replacementId: 'starters:Plate with a hole',
    replacementName: 'Plate with a hole',
    replacementSearchQuery: 'Plate with a hole',
  },
  {
    legacyId: 'sample-delta-parallel',
    legacyName: 'Delta Parallel Robot',
    aliases: ['delta', 'delta robot', 'parallel', 'parallel robot', 'stewart', 'hexapod', '델타', '병렬 로봇'],
    status: 'not-included',
    reasonKey: 'templates.catalog.removedReason.notIncludedParallel',
    replacementId: 'robot:four-bar',
    replacementName: 'Four-bar linkage',
    replacementSearchQuery: 'Four-bar linkage',
  },
  {
    legacyId: 'sample-cam-follower',
    legacyName: 'Cam-Follower Mechanism',
    aliases: ['cam-follower', 'cam follower', 'cam mechanism', '캠 팔로워', '캠-팔로워'],
    status: 'not-included',
    reasonKey: 'templates.catalog.removedReason.notIncludedCam',
    replacementId: 'robot:gear-joint',
    replacementName: 'Gear-driven joint',
    replacementSearchQuery: 'Gear-driven joint',
  },
  {
    legacyId: 'sample-mobile-wheeled',
    legacyName: 'Wheeled Mobile Robot',
    aliases: ['mobile-wheeled', 'mobile robot', 'wheeled robot', 'rover', 'agv', 'amr', 'diff drive', '모바일 로봇', '바퀴 로봇'],
    status: 'not-included',
    reasonKey: 'templates.catalog.removedReason.notIncludedMobile',
    replacementId: 'robot:gantry-ppp',
    replacementName: 'Cartesian gantry',
    replacementSearchQuery: 'Cartesian gantry',
  },
];

/**
 * Deterministic 32-bit FNV-1a short hash (8 lowercase hex chars) over ordered catalog IDs.
 * Independent of JS runtime/platform so manifest versions stay reproducible across SSR, browser, and CI.
 */
export function computeCatalogHash(orderedIds: readonly string[]): string {
  let hash = 0x811c9dc5;
  const payload = orderedIds.join('\n');
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Computes coverage summary for every tracked robot mechanism category against `samples`. */
export function computeRobotMechanismCoverage(
  samples: readonly RobotSample[],
): readonly RobotCoverageSummary[] {
  const grouped = new Map<RobotMechanismCategoryId, string[]>();
  for (const def of ROBOT_MECHANISM_CATEGORIES) {
    grouped.set(def.id, []);
  }
  for (const sample of samples) {
    const category = ROBOT_MECHANISM_CATEGORY_BY_SAMPLE_ID[sample.id];
    if (category) {
      grouped.get(category)?.push(sample.id);
    }
  }
  return ROBOT_MECHANISM_CATEGORIES.map(def => {
    const sampleIds = grouped.get(def.id) ?? [];
    return {
      id: def.id,
      labelKey: def.labelKey,
      count: sampleIds.length,
      covered: sampleIds.length > 0,
      sampleIds,
    };
  });
}

export interface BuildCatalogManifestInput {
  readonly parametric?: readonly StudioTemplateEntry[];
  readonly assemblies?: readonly StudioTemplateEntry[];
  readonly robots?: readonly RobotSample[];
  readonly starters?: readonly StudioTemplateEntry[];
}

/** Builds a deterministic catalog manifest from the active template and robot sample registries. */
export function buildCatalogManifest(input?: BuildCatalogManifestInput): CatalogManifest {
  const parametric = input?.parametric ?? PARAMETRIC_TEMPLATES;
  const assemblies = input?.assemblies ?? ASSEMBLY_TEMPLATES;
  const robots = input?.robots ?? ROBOT_SAMPLES;
  const starters = input?.starters ?? BUILT_IN;

  const entries: CatalogManifestEntry[] = [
    ...parametric.map(entry => ({
      id: `parametric:${entry.name}`,
      kind: 'parametric' as const,
      title: entry.name,
    })),
    ...assemblies.map(entry => ({
      id: `assemblies:${entry.name}`,
      kind: 'assemblies' as const,
      title: entry.name,
    })),
    ...robots.map(sample => ({
      id: `robot:${sample.id}`,
      kind: 'robots' as const,
      title: sample.title,
      sourceFile: sample.file,
      mechanismCategory: ROBOT_MECHANISM_CATEGORY_BY_SAMPLE_ID[sample.id],
    })),
    ...starters.map(entry => ({
      id: `starters:${entry.name}`,
      kind: 'starters' as const,
      title: entry.name,
    })),
  ];

  const orderedIds = entries.map(entry => entry.id);
  const hash = computeCatalogHash(orderedIds);
  const templateIds = entries.filter(entry => entry.kind !== 'robots').map(entry => entry.id);
  const robotSampleIds = entries.filter(entry => entry.kind === 'robots').map(entry => entry.id);

  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    hash,
    version: `${CATALOG_SCHEMA_VERSION}-${hash}`,
    entries,
    templateIds,
    robotSampleIds,
    robotCoverage: computeRobotMechanismCoverage(robots),
  };
}

/** Canonical built-in catalog manifest for the current Studio build. */
export const CATALOG_MANIFEST: CatalogManifest = buildCatalogManifest();

/** Deterministic catalog manifest version string (`v1-<shortHash>`). */
export const CATALOG_MANIFEST_VERSION: string = CATALOG_MANIFEST.version;

/** Finds removed, renamed, or not-yet-included catalog items matching a user search query. */
export function findRemovedCatalogMatches(query: string): readonly RemovedCatalogItem[] {
  const trimmed = query.trim().toLowerCase();
  if (trimmed.length < 2) return [];
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  return REMOVED_OR_REPLACED_CATALOG_ITEMS.filter(item => {
    const terms = [item.legacyId, item.legacyName, ...item.aliases].map(s => s.toLowerCase());
    if (terms.some(term => term.includes(trimmed) || (term.length >= 3 && trimmed.includes(term)))) {
      return true;
    }
    const combined = terms.join(' ');
    return tokens.length > 1 && tokens.every(tok => combined.includes(tok));
  });
}

export interface CatalogVersionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CatalogVersionChangeResult {
  readonly changed: boolean;
  readonly previousVersion: string | null;
  readonly currentVersion: string;
}

function resolveDefaultStorage(): CatalogVersionStorage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore SSR / restricted storage environments.
  }
  return null;
}

/**
 * Compares `currentVersion` against `lastSeenCatalogVersion` stored in `localStorage` (SSR-safe).
 * On first visit (no stored version), records `currentVersion` and reports `changed: false`.
 * When a different previous version is stored, reports `changed: true` with `previousVersion`.
 */
export function detectCatalogVersionChange(
  currentVersion: string = CATALOG_MANIFEST_VERSION,
  storage: CatalogVersionStorage | null = resolveDefaultStorage(),
): CatalogVersionChangeResult {
  if (!storage) {
    return { changed: false, previousVersion: null, currentVersion };
  }
  try {
    const previousVersion = storage.getItem(CATALOG_MANIFEST_VERSION_STORAGE_KEY);
    if (!previousVersion) {
      storage.setItem(CATALOG_MANIFEST_VERSION_STORAGE_KEY, currentVersion);
      return { changed: false, previousVersion: null, currentVersion };
    }
    if (previousVersion === currentVersion) {
      return { changed: false, previousVersion, currentVersion };
    }
    return { changed: true, previousVersion, currentVersion };
  } catch {
    return { changed: false, previousVersion: null, currentVersion };
  }
}

/** Persists `currentVersion` as the acknowledged catalog version in `localStorage` (SSR-safe). */
export function acknowledgeCatalogVersion(
  currentVersion: string = CATALOG_MANIFEST_VERSION,
  storage: CatalogVersionStorage | null = resolveDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CATALOG_MANIFEST_VERSION_STORAGE_KEY, currentVersion);
    return true;
  } catch {
    return false;
  }
}

export interface CatalogIntegrityReport {
  readonly ok: boolean;
  readonly duplicateIds: readonly string[];
  readonly missingBuilders: readonly string[];
  readonly uncategorizedRobots: readonly string[];
  readonly hashMatches: boolean;
  readonly coverageCountMatches: boolean;
}

/** Validates 1:1 correspondence, uniqueness, deterministic hash, and robot coverage accounting. */
export function verifyCatalogManifestIntegrity(
  manifest: CatalogManifest = CATALOG_MANIFEST,
  input?: BuildCatalogManifestInput,
): CatalogIntegrityReport {
  const parametric = input?.parametric ?? PARAMETRIC_TEMPLATES;
  const assemblies = input?.assemblies ?? ASSEMBLY_TEMPLATES;
  const robots = input?.robots ?? ROBOT_SAMPLES;
  const starters = input?.starters ?? BUILT_IN;

  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  for (const entry of manifest.entries) {
    if (seen.has(entry.id)) duplicateIds.push(entry.id);
    seen.add(entry.id);
  }

  const builderById = new Map<string, () => unknown>();
  for (const entry of parametric) builderById.set(`parametric:${entry.name}`, entry.doc);
  for (const entry of assemblies) builderById.set(`assemblies:${entry.name}`, entry.doc);
  for (const entry of starters) builderById.set(`starters:${entry.name}`, entry.doc);

  const robotById = new Map<string, RobotSample>();
  for (const sample of robots) robotById.set(`robot:${sample.id}`, sample);

  const missingBuilders: string[] = [];
  const uncategorizedRobots: string[] = [];

  for (const entry of manifest.entries) {
    if (entry.kind === 'robots') {
      const sample = robotById.get(entry.id);
      if (!sample || !sample.file || !sample.file.endsWith('.bcad')) {
        missingBuilders.push(entry.id);
      }
      if (!entry.mechanismCategory) {
        uncategorizedRobots.push(entry.id);
      }
    } else {
      const builder = builderById.get(entry.id);
      if (typeof builder !== 'function') {
        missingBuilders.push(entry.id);
      }
    }
  }

  const expectedHash = computeCatalogHash(manifest.entries.map(e => e.id));
  const hashMatches = expectedHash === manifest.hash && manifest.version === `${manifest.schemaVersion}-${expectedHash}`;
  const coverageTotal = manifest.robotCoverage.reduce((acc, item) => acc + item.count, 0);
  const coverageCountMatches = coverageTotal === manifest.robotSampleIds.length;

  return {
    ok: duplicateIds.length === 0 && missingBuilders.length === 0 && uncategorizedRobots.length === 0 && hashMatches && coverageCountMatches,
    duplicateIds,
    missingBuilders,
    uncategorizedRobots,
    hashMatches,
    coverageCountMatches,
  };
}
