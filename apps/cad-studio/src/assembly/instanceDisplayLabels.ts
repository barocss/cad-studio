import { BASE, resolveOccurrence } from '@barocss/cad-model/assembly';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';

const RAW_INTERNAL_INSTANCE_ID_RE = /^(?:inst|p)[_-]?(\d+)$/i;
const RAW_INTERNAL_BODY_ID_RE = /^(?:b|n|body_?)(\d+)$/i;
const EXPLICIT_ORDINAL_SUFFIX_RE = /\s+#\d+$/;
const INTERNAL_LABEL_SUFFIX_RE = /\s*\((?:dummy(?:\s+\d+)?|(?:inst|p|node|body)[_-]?\d+|n\d+(?:\.[a-z0-9_]+)?)\)\s*$/i;
const INTERNAL_COMPOSITE_JOINT_INDEX_RE = /~.+?#\d+$/;

export function isRawInternalInstanceId(value: string): boolean {
  return RAW_INTERNAL_INSTANCE_ID_RE.test(value.trim());
}

export function isRawInternalBodyId(value: string): boolean {
  return RAW_INTERNAL_BODY_ID_RE.test(value.trim());
}

/**
 * Strips internal solver/node suffixes (e.g. `(dummy 1)`, `(inst2)`, `(n1.top)`) from displayed
 * joint/mate part labels and humanizes raw internal IDs (`inst1`, `p2`, `b1`) without disturbing
 * user-facing disambiguation ordinals such as `Bracket #2` (#1798).
 */
export function stripInternalAssemblyLabelSuffix(
  rawLabel: string,
  fallbackPartWord = 'Part',
): string {
  let cleaned = rawLabel.trim();
  if (!cleaned) return fallbackPartWord;
  while (INTERNAL_LABEL_SUFFIX_RE.test(cleaned)) {
    cleaned = cleaned.replace(INTERNAL_LABEL_SUFFIX_RE, '').trim();
  }
  if (INTERNAL_COMPOSITE_JOINT_INDEX_RE.test(cleaned)) {
    cleaned = cleaned.replace(/#\d+$/, '').trim();
  }
  if (!cleaned) return fallbackPartWord;
  if (RAW_INTERNAL_INSTANCE_ID_RE.test(cleaned) || RAW_INTERNAL_BODY_ID_RE.test(cleaned)) {
    return humanizeRawAssemblyEntityId(cleaned, fallbackPartWord);
  }
  return cleaned;
}

/**
 * Converts a raw internal instance or body token (`inst1`, `inst2`, `b1`, `inst2/b1`, `inst2:b0`)
 * into a localized human-friendly fallback label (e.g. `Part #2` / `부품 #2`) so internal IDs
 * never surface directly in user-facing UI lists, banners, chips, or stale notices.
 */
export function humanizeRawAssemblyEntityId(
  rawId: string,
  fallbackPartWord = 'Part',
): string {
  const trimmed = rawId.trim();
  if (!trimmed) return fallbackPartWord;
  const primary = trimmed.split(/[/:]/)[0]?.trim() ?? trimmed;
  const instMatch = RAW_INTERNAL_INSTANCE_ID_RE.exec(primary);
  if (instMatch) {
    return `${fallbackPartWord} #${Number(instMatch[1])}`;
  }
  const bodyMatch = RAW_INTERNAL_BODY_ID_RE.exec(primary);
  if (bodyMatch) {
    const idx = Number(bodyMatch[1]);
    return idx > 0 ? `${fallbackPartWord} #${idx}` : fallbackPartWord;
  }
  return trimmed;
}

/**
 * Resolves an instance's clean base display name (stripping empty or raw `inst1` / `inst2` names
 * in favor of a localized human fallback).
 */
export function cleanInstanceBaseName(
  inst: Pick<PartInstance, 'id' | 'name'>,
  fallbackPartWord = 'Part',
): string {
  const rawName = (inst.name ?? '').trim();
  if (!rawName || RAW_INTERNAL_INSTANCE_ID_RE.test(rawName)) {
    return humanizeRawAssemblyEntityId(inst.id, fallbackPartWord);
  }
  return rawName;
}

/**
 * Builds a map `instanceId -> disambiguatedDisplayName` across sibling `PartInstance` entries.
 * When 2 or more instances share the same base name (e.g. two `Bracket-01` or `Part Studio 1`
 * instances), appends 1-based ordinal suffixes (`Bracket-01 #1`, `Bracket-01 #2`).
 * Unique instance names remain untouched without a redundant `#1`.
 */
export function buildDisambiguatedInstanceNameMap(
  instances: readonly PartInstance[] | undefined,
  fallbackPartWord = 'Part',
): Map<string, string> {
  const out = new Map<string, string>();
  if (!instances || instances.length === 0) return out;

  const baseNames = instances.map(inst => cleanInstanceBaseName(inst, fallbackPartWord));
  const counts = new Map<string, number>();
  for (const base of baseNames) {
    if (EXPLICIT_ORDINAL_SUFFIX_RE.test(base)) continue;
    const key = base.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const seen = new Map<string, number>();
  instances.forEach((inst, idx) => {
    const base = baseNames[idx]!;
    const key = base.toLowerCase();
    if (!EXPLICIT_ORDINAL_SUFFIX_RE.test(base) && (counts.get(key) ?? 0) > 1) {
      const ord = (seen.get(key) ?? 0) + 1;
      seen.set(key, ord);
      out.set(inst.id, `${base} #${ord}`);
    } else {
      out.set(inst.id, base);
    }
  });
  return out;
}

/**
 * Computes the 1-based placement ordinal (`#1`, `#2`, ...) for a newly placed instance
 * among instances sharing the same clean base part name (or overall placed count if unique/first).
 */
export function resolveInsertedInstanceOrdinal(
  allInstances: readonly PartInstance[] | undefined,
  inserted: Pick<PartInstance, 'id' | 'name'>,
  fallbackPartWord = 'Part',
): { readonly baseName: string; readonly ordinal: number } {
  const rawInsertedName = (inserted.name ?? '').trim();
  const isRawInserted = !rawInsertedName || RAW_INTERNAL_INSTANCE_ID_RE.test(rawInsertedName);
  const baseName = cleanInstanceBaseName(inserted, fallbackPartWord).replace(EXPLICIT_ORDINAL_SUFFIX_RE, '');
  if (!allInstances || allInstances.length === 0) {
    return { baseName, ordinal: 1 };
  }
  if (isRawInserted) {
    // Raw internal IDs (`inst1`, `inst2`, `p1`, `p2`) humanize to distinct `Part #N` strings;
    // count placement position across all raw-named siblings so the 2nd insert reads `#2`, not `#1` (#1967).
    const idx = allInstances.findIndex(inst => inst.id === inserted.id);
    return {
      baseName: cleanInstanceBaseName(inserted, fallbackPartWord),
      ordinal: idx >= 0 ? idx + 1 : allInstances.length,
    };
  }
  const targetKey = baseName.toLowerCase();
  let matching = 0;
  let foundTarget = false;
  for (const inst of allInstances) {
    const clean = cleanInstanceBaseName(inst, fallbackPartWord).replace(EXPLICIT_ORDINAL_SUFFIX_RE, '');
    if (clean.toLowerCase() === targetKey) {
      matching += 1;
      if (inst.id === inserted.id) {
        foundTarget = true;
        return { baseName, ordinal: matching };
      }
    }
  }
  if (!foundTarget && matching > 0) {
    return { baseName, ordinal: matching + 1 };
  }
  const idx = allInstances.findIndex(inst => inst.id === inserted.id);
  return { baseName, ordinal: idx >= 0 ? idx + 1 : allInstances.length };
}

/**
 * Resolves both a disambiguated user-visible label (`Carrier 1 › Lower`, `Part Studio 1 #2`)
 * and the raw chain label (`Part Studio 1`) for an assembly occurrence path (`base`, `inst1`, `sub1/b1`).
 * Unresolved raw top-level IDs like `inst2` are humanized (`Part #2` / `부품 #2`) while preserving
 * non-raw missing paths (e.g. `sub1/gone`) for diagnostics.
 */
export function resolveDisambiguatedOccurrenceLabel(
  doc: Pick<StudioDoc, 'instances'>,
  occurrencePath: string,
  options: { readonly baseLabel: string; readonly fallbackPartWord?: string },
): { readonly displayLabel: string; readonly rawLabel: string; readonly isPlaced: boolean } {
  const fallbackWord = options.fallbackPartWord ?? 'Part';
  if (occurrencePath === BASE) {
    return { displayLabel: options.baseLabel, rawLabel: options.baseLabel, isPlaced: true };
  }
  const resolved = resolveOccurrence(doc as StudioDoc, occurrencePath);
  if (resolved) {
    const rawLabel = resolved.chain.map(c => c.name).join(' › ');
    const segments = occurrencePath.split('/').filter(Boolean);
    const displayParts: string[] = [];
    let currentList: readonly PartInstance[] | undefined = doc.instances;
    for (let i = 0; i < segments.length; i++) {
      const segId = segments[i]!;
      const levelMap = buildDisambiguatedInstanceNameMap(currentList, fallbackWord);
      const matched = currentList?.find(item => item.id === segId);
      displayParts.push(levelMap.get(segId) ?? resolved.chain[i]?.name ?? humanizeRawAssemblyEntityId(segId, fallbackWord));
      currentList = matched?.doc.instances;
    }
    return {
      displayLabel: displayParts.length > 0 ? displayParts.join(' › ') : rawLabel,
      rawLabel,
      isPlaced: !resolved.nestedHidden,
    };
  }
  if (!occurrencePath.includes('/') && isRawInternalInstanceId(occurrencePath)) {
    const human = humanizeRawAssemblyEntityId(occurrencePath, fallbackWord);
    return { displayLabel: human, rawLabel: occurrencePath, isPlaced: false };
  }
  return { displayLabel: occurrencePath, rawLabel: occurrencePath, isPlaced: false };
}
