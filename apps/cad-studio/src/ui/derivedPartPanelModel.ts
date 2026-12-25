import type { DerivedPartLink, DerivedTransform, StudioDoc } from '@barocss/cad-model/doc';
import {
  breakDerivedLink,
  derivePartFromMaster,
  inspectDerivedLinks,
  syncDerivedPart,
  type DerivePartResult,
  type DerivedLinkStatus,
  type DesignConfigurationRow,
} from '@barocss/cad-model/engine';
import { materializeDesignRow, readUnifiedConfigurationRows, syncRowsToDocDesignTable } from './designTablePanelModel';

export type DerivedMirrorOptionValue = 'none' | 'yz' | 'xz' | 'xy';

export interface DerivedMirrorOption {
  readonly value: DerivedMirrorOptionValue;
  readonly label: string;
}

export const DERIVED_MIRROR_OPTIONS: readonly DerivedMirrorOption[] = [
  { value: 'none', label: 'None (exact copy)' },
  { value: 'yz', label: 'YZ plane (Left ↔ Right)' },
  { value: 'xz', label: 'XZ plane (Front ↔ Back)' },
  { value: 'xy', label: 'XY plane (Top ↔ Bottom)' },
] as const;

export const DERIVED_SCALE_PRESETS: readonly number[] = [0.5, 1, 1.02, 1.5] as const;

export interface DeriveFromCurrentInput {
  readonly masterId: string;
  readonly masterLabel: string;
  readonly mirror: DerivedMirrorOptionValue;
  readonly scale: number;
  readonly translateX: number;
  readonly includeParameters: boolean;
  readonly insertIntoCurrent: boolean;
}

/** Build a clean DerivedTransform object (undefined when identity). */
export function buildDerivedTransformInput(
  mirror: DerivedMirrorOptionValue,
  scale: number,
  translateX: number,
): DerivedTransform | undefined {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('Scale factor must be a positive number.');
  }
  if (!Number.isFinite(translateX)) {
    throw new Error('Offset X must be a finite number.');
  }
  const t: DerivedTransform = {};
  if (mirror !== 'none') t.mirror = mirror;
  if (Math.abs(scale - 1) > 1e-6) t.scale = scale;
  if (Math.abs(translateX) > 1e-6) t.translate = [translateX, 0, 0];
  return Object.keys(t).length > 0 ? t : undefined;
}

/** Derive a linked child document (or insert derived body into current doc) from the active master. */
export function runDeriveFromMaster(
  masterDoc: StudioDoc,
  input: DeriveFromCurrentInput,
): DerivePartResult {
  const outputKeys = Object.keys(masterDoc.outputs);
  if (outputKeys.length === 0) {
    throw new Error('Current document has no solid output body to derive.');
  }
  const transform = buildDerivedTransformInput(input.mirror, input.scale, input.translateX);
  const bodies = outputKeys.map((key) => ({
    masterOutputKey: key,
    ...(input.insertIntoCurrent ? { localOutputKey: `${key}_derived` } : {}),
  }));
  const result = derivePartFromMaster({
    masterId: input.masterId,
    masterLabel: input.masterLabel,
    masterDoc,
    ...(input.insertIntoCurrent ? { targetDoc: masterDoc } : {}),
    bodies,
    ...(input.includeParameters ? { parameters: 'all' as const } : {}),
    ...(transform ? { transform } : {}),
  });
  // Preserve master configurations & design table rows on derived child parts so multi-config
  // families (e.g. Config A / Config B) do not collapse to a single Baseline row (#1675).
  if (
    !input.insertIntoCurrent &&
    input.includeParameters &&
    (masterDoc.designTable?.rows?.length || Object.keys(masterDoc.configurations ?? {}).length > 0)
  ) {
    const masterRows = readUnifiedConfigurationRows(masterDoc);
    const activeId = masterDoc.designTable?.activeConfigurationId;
    const activeName = activeId
      ? masterDoc.designTable?.rows?.find((r) => r.rowId === activeId || r.id === activeId)?.name
      : undefined;
    const withTable = syncRowsToDocDesignTable(result.doc, masterRows, activeName);
    return { ...result, doc: withTable };
  }
  return result;
}

/**
 * Switches a derived child document to a specific master configuration row by materializing
 * that configuration on the master snapshot, re-syncing the derived B-Rep & parameters, and
 * updating `designTable.activeConfigurationId` on separate derived child documents (#1675).
 *
 * On same-document (`selfMaster`) links, ONLY the derived base-feature body is updated so the
 * host master document's own parameters, suppression state, and active configuration remain intact (#1780).
 */
export function applyMasterConfigToDerivedDoc(
  childDoc: StudioDoc,
  masterDoc: StudioDoc,
  linkId: string,
  row: DesignConfigurationRow,
): { readonly doc: StudioDoc; readonly nextMasterDoc: StudioDoc; readonly changed: boolean } {
  const masterRows = readUnifiedConfigurationRows(masterDoc);
  const materializedMaster = syncRowsToDocDesignTable(
    materializeDesignRow(masterDoc, row),
    masterRows,
    row.name,
  );
  const targetLink = (childDoc.derivedLinks ?? []).find((l) => l.id === linkId);
  const isSelfMaster = targetLink?.selfMaster === true || childDoc === masterDoc;
  const synced = syncDerivedPart(childDoc, materializedMaster, { linkId });
  const changed = synced.reports.some((r) => r.changed);
  if (isSelfMaster) {
    return { doc: synced.doc, nextMasterDoc: materializedMaster, changed };
  }
  const nextChild = syncRowsToDocDesignTable(synced.doc, masterRows, row.name);
  return { doc: nextChild, nextMasterDoc: materializedMaster, changed };
}

export interface WorkspacePartTabLike {
  readonly tabId: string;
  readonly title: string;
  readonly doc: StudioDoc;
  readonly isActive?: boolean;
}

/**
 * Resolves the live master StudioDoc for every derived link on `doc`:
 * - Same-document (`selfMaster`) links dynamically reference the live `doc` so editing master
 *   parameters immediately marks the link out-of-date and Sync updates the derived body (#1780).
 * - Cross-tab child links dynamically reference the matching Part Studio tab doc when present,
 *   falling back to any recorded session snapshot.
 */
export function resolveMasterDocsForDerivedLinks(
  doc: StudioDoc,
  storedMasters: Readonly<Record<string, StudioDoc>>,
  workspacePartTabs?: readonly WorkspacePartTabLike[],
): Record<string, StudioDoc> {
  const resolved: Record<string, StudioDoc> = { ...storedMasters };
  const tabById = new Map((workspacePartTabs ?? []).map((t) => [t.tabId, t.doc]));
  for (const link of doc.derivedLinks ?? []) {
    if (link.selfMaster) {
      resolved[link.masterId] = doc;
      continue;
    }
    const liveTabDoc = tabById.get(link.masterId);
    if (liveTabDoc) {
      resolved[link.masterId] = liveTabDoc;
    }
  }
  return resolved;
}

/** Inspect status of all derived links on a document against known master snapshots. */
export function readDerivedLinkStatuses(
  doc: StudioDoc,
  mastersById: Readonly<Record<string, StudioDoc>>,
): readonly DerivedLinkStatus[] {
  return inspectDerivedLinks(doc, mastersById);
}

/** Synchronize a derived link from its recorded master snapshot. */
export function runSyncDerivedLink(
  childDoc: StudioDoc,
  masterDoc: StudioDoc,
  linkId: string,
): { readonly doc: StudioDoc; readonly changed: boolean } {
  const res = syncDerivedPart(childDoc, masterDoc, { linkId });
  const changed = res.reports.some((r) => r.changed);
  return { doc: res.doc, changed };
}

/** Break a derived link so the derived base-feature becomes an independent solid. */
export function runBreakDerivedLink(doc: StudioDoc, linkId: string): StudioDoc {
  return breakDerivedLink(doc, linkId);
}

export type DerivedPartTranslateFn = (
  key:
    | 'derivedPart.error.positiveScale'
    | 'derivedPart.error.finiteOffset'
    | 'derivedPart.error.noSolidBody'
    | 'derivedPart.transform.mirror'
    | 'derivedPart.transform.offsetX'
    | 'derivedPart.transform.identity',
  vars?: Readonly<Record<string, string | number>>,
) => string;

/** Format a derived-part validation or sync error using Studio i18n when available. */
export function formatDerivedPartError(err: unknown, t?: DerivedPartTranslateFn): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (!t) return raw;
  if (raw === 'Scale factor must be a positive number.') return t('derivedPart.error.positiveScale');
  if (raw === 'Offset X must be a finite number.') return t('derivedPart.error.finiteOffset');
  if (raw === 'Current document has no solid output body to derive.') return t('derivedPart.error.noSolidBody');
  return raw;
}

/** Format a compact human-readable transform summary for a derived link row. */
export function summarizeDerivedLinkTransform(
  link: DerivedPartLink,
  t?: DerivedPartTranslateFn,
): string {
  const parts: string[] = [];
  if (link.transform?.mirror) {
    const plane = link.transform.mirror.toUpperCase();
    parts.push(t ? t('derivedPart.transform.mirror', { plane }) : `Mirror ${plane}`);
  }
  if (link.transform?.scale !== undefined && Math.abs(link.transform.scale - 1) > 1e-6) {
    parts.push(`${link.transform.scale}×`);
  }
  if (link.transform?.translate && link.transform.translate.some((v) => Math.abs(v) > 1e-6)) {
    const mm = link.transform.translate[0];
    parts.push(t ? t('derivedPart.transform.offsetX', { mm }) : `ΔX ${mm} mm`);
  }
  if (parts.length > 0) return parts.join(' · ');
  return t ? t('derivedPart.transform.identity') : '1:1 linked copy';
}
