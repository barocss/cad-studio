import { revisionOf } from '@barocss/cad-model/assembly';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import { materializeDesignRow, seedDesignTableRows } from '../ui/designTablePanelModel';

export interface WorkspacePartTabDocSnapshot {
  readonly tabId: string;
  readonly title: string;
  readonly doc: StudioDoc;
}

export interface WorkspacePartSyncResult {
  readonly changed: boolean;
  readonly doc: StudioDoc;
  readonly updatedInstanceIds: readonly string[];
}

interface ParsedWorkspaceSource {
  readonly tabId: string | null;
  readonly title: string;
  readonly pinnedConfig: string | null;
}

const WORKSPACE_PREFIX = 'workspace:';

export function formatWorkspacePartSource(
  partTitle: string,
  options?: { readonly tabId?: string; readonly pinnedConfig?: string },
): string {
  const cleanTitle = partTitle.trim() || 'Part 1';
  const base = options?.tabId
    ? `${WORKSPACE_PREFIX}tab:${options.tabId}:${cleanTitle}`
    : `${WORKSPACE_PREFIX}${cleanTitle}`;
  if (options?.pinnedConfig && options.pinnedConfig.trim()) {
    return `${base}?config=${encodeURIComponent(options.pinnedConfig.trim())}`;
  }
  return base;
}

export function parseWorkspacePartSource(source: string | undefined): ParsedWorkspaceSource | null {
  if (!source || !source.startsWith(WORKSPACE_PREFIX)) return null;
  const raw = source.slice(WORKSPACE_PREFIX.length);
  const queryIdx = raw.indexOf('?config=');
  const main = queryIdx >= 0 ? raw.slice(0, queryIdx) : raw;
  const pinnedConfig = queryIdx >= 0
    ? decodeURIComponent(raw.slice(queryIdx + '?config='.length)).trim() || null
    : null;
  if (main.startsWith('tab:')) {
    const rest = main.slice('tab:'.length);
    const sep = rest.indexOf(':');
    if (sep > 0) {
      return {
        tabId: rest.slice(0, sep),
        title: rest.slice(sep + 1).trim(),
        pinnedConfig,
      };
    }
  }
  return {
    tabId: null,
    title: main.trim(),
    pinnedConfig,
  };
}

function stripAssemblyDocEnvelope(doc: StudioDoc): StudioDoc {
  return {
    ...doc,
    instances: undefined,
    mates: undefined,
    assemblyCuts: undefined,
    instancePatterns: undefined,
    render: undefined,
    direct: undefined,
  };
}

function matchWorkspacePartTab(
  parsed: ParsedWorkspaceSource,
  partTabs: readonly WorkspacePartTabDocSnapshot[],
): WorkspacePartTabDocSnapshot | undefined {
  if (parsed.tabId) {
    const byId = partTabs.find((t) => t.tabId === parsed.tabId);
    if (byId) return byId;
  }
  const byTitle = partTabs.find((t) => t.title.trim() === parsed.title);
  if (byTitle) return byTitle;
  // Single Part Studio fallback when a part tab was renamed after insertion
  if (partTabs.length === 1) return partTabs[0];
  return undefined;
}

function docsEffectivelyDiffer(a: StudioDoc, b: StudioDoc): boolean {
  if (a === b) return false;
  try {
    return JSON.stringify({
      nodes: a.nodes,
      parameters: a.parameters,
      parameterExpressions: a.parameterExpressions,
      designTable: a.designTable,
      configurations: a.configurations,
      bodies: a.bodies,
    }) !== JSON.stringify({
      nodes: b.nodes,
      parameters: b.parameters,
      parameterExpressions: b.parameterExpressions,
      designTable: b.designTable,
      configurations: b.configurations,
      bodies: b.bodies,
    });
  } catch {
    return true;
  }
}

/**
 * Synchronizes all workspace-linked `PartInstance` snapshots inside an Assembly document
 * against the latest Part Studio tab documents (including active configuration switches,
 * parameter edits, and feature suppression toggles — #1707).
 */
export function syncAssemblyInstancesWithWorkspaceParts(
  assemblyDoc: StudioDoc,
  partTabs: readonly WorkspacePartTabDocSnapshot[],
): WorkspacePartSyncResult {
  const instances = assemblyDoc.instances;
  if (!instances || instances.length === 0 || partTabs.length === 0) {
    return { changed: false, doc: assemblyDoc, updatedInstanceIds: [] };
  }
  let changed = false;
  const updatedInstanceIds: string[] = [];
  const nextInstances: PartInstance[] = instances.map((inst) => {
    const parsed = parseWorkspacePartSource(inst.part?.source);
    if (!parsed) return inst;
    const matched = matchWorkspacePartTab(parsed, partTabs);
    if (!matched || !matched.doc.nodes || matched.doc.nodes.length === 0) return inst;
    let nextPartDoc = stripAssemblyDocEnvelope(matched.doc);
    if (parsed.pinnedConfig) {
      const rows = seedDesignTableRows(matched.doc);
      const row = rows.find((r) => r.name === parsed.pinnedConfig);
      if (row) {
        nextPartDoc = materializeDesignRow(nextPartDoc, row);
      }
    }
    const nextRev = revisionOf(nextPartDoc);
    if (inst.part?.rev === nextRev && !docsEffectivelyDiffer(inst.doc, nextPartDoc)) {
      return inst;
    }
    changed = true;
    updatedInstanceIds.push(inst.id);
    return {
      ...inst,
      doc: nextPartDoc,
      part: inst.part ? { ...inst.part, rev: nextRev } : undefined,
    };
  });
  if (!changed) {
    return { changed: false, doc: assemblyDoc, updatedInstanceIds: [] };
  }
  return {
    changed: true,
    doc: { ...assemblyDoc, instances: nextInstances },
    updatedInstanceIds,
  };
}
