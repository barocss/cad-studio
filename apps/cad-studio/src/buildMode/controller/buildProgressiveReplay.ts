import { lookKeyChain, rootOf } from '@barocss/cad-model/app';
import {
  featureLabel,
  isSolidNode,
  prefixDoc,
  withIds,
  type Appearance,
  type BodyLook,
  type BodyRef,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { formatTreeFeatureLabel } from '../../i18n/fieldsRibbonI18n';
import { t as studioT, type StudioLocale } from '../../i18n/studioI18n';
import {
  applyBarocadPatchWithDiagnostics,
  extractBarocadPatchFence,
} from '../barocadPatchApplier';

export const LIVE_SCULPT_THROTTLE_MS = 280;
export const BUILD_REPLAY_STEP_MS = 520;

export interface StreamingBarocadPrefix {
  readonly source: string;
  readonly latestFeatureLine: string;
  readonly closed: boolean;
}

export interface BuildReplayCheckpoint {
  readonly stepNumber: number;
  readonly nodeCount: number;
  readonly label: string;
}

const CLOSED_BAROCAD_FENCE_RE = /```(?:barocad|bcad|cad|partdown)[ \t]*\r?\n([\s\S]*?)```/i;
const OPEN_BAROCAD_FENCE_RE = /```(?:barocad|bcad|cad|partdown)[ \t]*\r?\n([\s\S]*)$/i;
const BLOCK_HEADER_LINE_RE =
  /^(?:part|subassembly|sketch|render|study)\b[^:\r\n]*:\s*(?:#.*|\/\/.*)?$/i;

function cleanStatementDisplayLine(rawLine: string): string {
  const withoutComment = rawLine
    .trim()
    .replace(/\s+(?:#|\/\/).*$/, '')
    .trim();
  return withoutComment.length > 44 ? `${withoutComment.slice(0, 43)}…` : withoutComment;
}

function trimTrailingIncompleteLines(rawLines: readonly string[], trimBlockHeaders: boolean): string[] {
  const lines = [...rawLines];
  while (lines.length > 0) {
    const trimmed = lines[lines.length - 1]!.trim();
    if (
      trimmed.length === 0
      || trimmed.startsWith('#')
      || trimmed.startsWith('//')
      || /^`{1,3}$/.test(trimmed)
    ) {
      lines.pop();
      continue;
    }
    if (trimBlockHeaders && BLOCK_HEADER_LINE_RE.test(trimmed)) {
      lines.pop();
      continue;
    }
    break;
  }
  return lines;
}

/**
 * Extracts a progressively compilable `.barocad` prefix from either a closed
 * ```` ```barocad ... ``` ```` fence or a still-streaming unclosed ```` ```barocad\n... ```` fence.
 * When `closed === false`, drops any trailing partial line after the last `\n` and removes
 * trailing empty block headers (`part`, `subassembly`, `sketch`, `render`, `study`) that do not
 * yet have at least one indented body line.
 */
export function extractStreamingBarocadPrefix(
  streamedText: string,
  baseSource?: string | null,
): StreamingBarocadPrefix | null {
  const closedMatch = CLOSED_BAROCAD_FENCE_RE.exec(streamedText);
  if (closedMatch) {
    const cleanedLines = trimTrailingIncompleteLines(closedMatch[1]!.split(/\r?\n/), false);
    const source = cleanedLines.join('\n').trim();
    if (!source) return null;
    const latestRaw = cleanedLines[cleanedLines.length - 1] ?? '';
    return {
      source,
      latestFeatureLine: cleanStatementDisplayLine(latestRaw),
      closed: true,
    };
  }

  if (baseSource?.trim()) {
    const patchBody = extractBarocadPatchFence(streamedText);
    if (patchBody) {
      const patchRes = applyBarocadPatchWithDiagnostics(baseSource, patchBody);
      const merged = patchRes.appliedCount > 0 ? patchRes.source.trim() : '';
      if (merged) {
        const patchLines = trimTrailingIncompleteLines(patchBody.split(/\r?\n/), false);
        const latestRaw = patchLines[patchLines.length - 1] ?? 'barocad-patch';
        return {
          source: merged,
          latestFeatureLine: cleanStatementDisplayLine(latestRaw),
          closed: true,
        };
      }
    }
  }

  const openMatch = OPEN_BAROCAD_FENCE_RE.exec(streamedText);
  if (!openMatch) return null;

  const rawBody = openMatch[1]!;
  const lastNewlineIdx = rawBody.lastIndexOf('\n');
  if (lastNewlineIdx < 0) return null;

  const completePortion = rawBody.slice(0, lastNewlineIdx);
  const cleanedLines = trimTrailingIncompleteLines(completePortion.split(/\r?\n/), true);
  if (cleanedLines.length === 0) return null;

  const source = cleanedLines.join('\n').trim();
  if (!source) return null;

  const latestRaw = cleanedLines[cleanedLines.length - 1] ?? '';
  return {
    source,
    latestFeatureLine: cleanStatementDisplayLine(latestRaw),
    closed: false,
  };
}

function isBodyCreationNodeKind(kind: ModelNode['kind']): boolean {
  return (
    kind === 'extrude'
    || kind === 'revolve'
    || kind === 'loft'
    || kind === 'sweep'
    || kind === 'sweep-curve'
    || kind === 'thread'
  );
}

function parentNodeOfTransform(node: ModelNode): number | null {
  if ((node.kind === 'translate' || node.kind === 'rotate') && 'parent' in node && node.parent) {
    return node.parent.node;
  }
  return null;
}

interface InternalReplayUnit {
  readonly start: number;
  readonly end: number;
  readonly primaryIdx: number;
  readonly labelIdx: number;
  readonly strokeKind: 'difference' | 'union' | null;
  readonly strokeHeight: number | null;
  readonly multiStrokeKind?: 'difference' | 'union';
}

function extrudeSketchIndex(node: ModelNode): number {
  if (node.kind !== 'extrude') return -1;
  const sk = node.sketch as number | { readonly node: number };
  return typeof sk === 'number' ? sk : sk.node;
}

function tryReadBatchedStrokeBooleanUnit(
  nodes: readonly ModelNode[],
  start: number,
): InternalReplayUnit | null {
  const n = nodes.length;
  if (start + 5 >= n) return null;
  const firstSketch = nodes[start];
  const firstExtrude = nodes[start + 1];
  if (
    firstSketch?.kind !== 'sketch'
    || !firstExtrude
    || firstExtrude.kind !== 'extrude'
    || typeof firstExtrude.height !== 'number'
    || !Number.isFinite(firstExtrude.height)
    || extrudeSketchIndex(firstExtrude) !== start
  ) {
    return null;
  }
  const h0 = firstExtrude.height;
  let k = 1;
  while (start + 2 * k + 1 < n) {
    const sk = nodes[start + 2 * k];
    const ex = nodes[start + 2 * k + 1];
    if (
      sk?.kind === 'sketch'
      && ex
      && ex.kind === 'extrude'
      && typeof ex.height === 'number'
      && Math.abs(ex.height - h0) < 1e-6
      && extrudeSketchIndex(ex) === start + 2 * k
    ) {
      k += 1;
    } else {
      break;
    }
  }
  if (k < 2) return null;

  const pairsEnd = start + 2 * k - 1;
  const unionStart = pairsEnd + 1;
  const unionEnd = pairsEnd + k - 1;
  const termIdx = unionEnd + 1;
  if (termIdx >= n) return null;

  for (let uIdx = unionStart; uIdx <= unionEnd; uIdx += 1) {
    const uNode = nodes[uIdx]!;
    if (
      uNode.kind !== 'union'
      || ('keepTool' in uNode && uNode.keepTool)
      || uNode.left.node < start
      || uNode.left.node >= uIdx
      || uNode.right.node < start
      || uNode.right.node >= uIdx
    ) {
      return null;
    }
  }

  const term = nodes[termIdx]!;
  if (
    term.kind === 'difference'
    && !term.keepTool
    && term.parent.node < start
    && term.tool.node === unionEnd
  ) {
    return {
      start,
      end: termIdx,
      primaryIdx: start + 1,
      labelIdx: termIdx,
      strokeKind: null,
      strokeHeight: null,
      multiStrokeKind: 'difference',
    };
  }
  if (
    term.kind === 'union'
    && !('keepTool' in term && term.keepTool)
    && term.left.node < start
    && term.right.node === unionEnd
  ) {
    return {
      start,
      end: termIdx,
      primaryIdx: start + 1,
      labelIdx: termIdx,
      strokeKind: null,
      strokeHeight: null,
      multiStrokeKind: 'union',
    };
  }
  return null;
}

function readAtomicSolidUnit(
  nodes: readonly ModelNode[],
  start: number,
): InternalReplayUnit | null {
  const batchedStrokeUnit = tryReadBatchedStrokeBooleanUnit(nodes, start);
  if (batchedStrokeUnit) return batchedStrokeUnit;

  const n = nodes.length;
  let idx = start;
  while (idx < n && !isSolidNode(nodes[idx]!)) {
    idx += 1;
  }
  if (idx >= n) return null;

  const primaryIdx = idx;
  const primary = nodes[primaryIdx]!;
  let end = primaryIdx;
  let labelIdx = primaryIdx;

  if (isBodyCreationNodeKind(primary.kind)) {
    while (end + 1 < n) {
      const nextParent = parentNodeOfTransform(nodes[end + 1]!);
      if (nextParent === end) {
        end += 1;
      } else {
        break;
      }
    }

    if (end + 1 < n) {
      const next = nodes[end + 1]!;
      const consumesAsDiffTool =
        next.kind === 'difference'
        && !next.keepTool
        && next.tool.node === end
        && next.parent.node < start;
      const consumesAsBoolRight =
        (next.kind === 'union' || next.kind === 'intersect')
        && !('keepTool' in next && next.keepTool)
        && next.right.node === end
        && next.left.node < start;
      if (consumesAsDiffTool || consumesAsBoolRight) {
        end += 1;
        labelIdx = primary.kind === 'thread' ? primaryIdx : end;
      }
    }
  }

  const startNode = nodes[start];
  const midNode = nodes[start + 1];
  const endNode = nodes[end];
  const strokeHeight =
    midNode && midNode.kind === 'extrude' && typeof midNode.height === 'number'
      ? midNode.height
      : null;
  const isStrokeTriple =
    end - start === 2
    && startNode?.kind === 'sketch'
    && strokeHeight !== null
    && (endNode?.kind === 'difference' || endNode?.kind === 'union');

  return {
    start,
    end,
    primaryIdx,
    labelIdx,
    strokeKind: isStrokeTriple && (endNode.kind === 'difference' || endNode.kind === 'union')
      ? endNode.kind
      : null,
    strokeHeight: isStrokeTriple ? strokeHeight : null,
  };
}

function buildRootPartNameMap(doc: StudioDoc): ReadonlyMap<number, string> {
  const map = new Map<number, string>();
  if (!doc.bodies || doc.nodes.length === 0) return map;
  for (const [key, look] of Object.entries(doc.bodies)) {
    const rawName = look?.name?.trim();
    if (!rawName) continue;
    const outRef = doc.outputs?.[key];
    let nodeIdx = outRef?.node ?? -1;
    if (nodeIdx < 0) {
      const m = /^b(\d+)(?:_.+)?$/.exec(key);
      if (m) nodeIdx = Number(m[1]);
    }
    if (nodeIdx >= 0 && nodeIdx < doc.nodes.length) {
      const rootIdx = rootOf(doc.nodes, nodeIdx);
      if (!map.has(rootIdx)) {
        const shortName = rawName.includes('.')
          ? rawName.split('.').slice(-1)[0] ?? rawName
          : rawName;
        map.set(rootIdx, shortName);
      }
    }
  }
  return map;
}

/**
 * Computes ordered 3D replay checkpoints `1..M` across `doc.nodes` (`1 <= nodeCount <= doc.nodes.length`),
 * coalescing 2D `sketch`/construction setup nodes, immediate body placement transforms, ephemeral boolean
 * tool bodies, and multi-stroke `engrave`/`emboss` runs so every checkpoint produces a visible 3D solid step.
 */
export function computeSolidReplayCheckpoints(
  doc: StudioDoc,
  locale: StudioLocale,
): readonly BuildReplayCheckpoint[] {
  const nodes = doc.nodes;
  const totalNodes = nodes.length;
  if (totalNodes === 0) return [];

  const units: InternalReplayUnit[] = [];
  let pos = 0;

  while (pos < totalNodes) {
    const unit = readAtomicSolidUnit(nodes, pos);
    if (!unit) {
      if (units.length > 0) {
        const last = units[units.length - 1]!;
        units[units.length - 1] = { ...last, end: totalNodes - 1 };
      }
      break;
    }

    // Coalesce consecutive stroke boolean triples (multi-stroke text engrave / emboss)
    if (unit.strokeKind && units.length > 0) {
      const prev = units[units.length - 1]!;
      if (
        prev.strokeKind === unit.strokeKind
        && prev.strokeHeight !== null
        && unit.strokeHeight !== null
        && Math.abs(prev.strokeHeight - unit.strokeHeight) < 1e-6
      ) {
        const endNode = nodes[unit.end]!;
        const targetNode =
          unit.strokeKind === 'difference' && endNode.kind === 'difference'
            ? endNode.parent.node
            : endNode.kind === 'union'
              ? endNode.left.node
              : -1;
        if (targetNode === prev.end) {
          units[units.length - 1] = {
            ...prev,
            end: unit.end,
            multiStrokeKind: unit.strokeKind,
          };
          pos = unit.end + 1;
          continue;
        }
      }
    }

    // Coalesce multi-body placement transform batches (e.g. subassembly / multi-body `place` transforms)
    const primaryTransformParent = parentNodeOfTransform(nodes[unit.primaryIdx]!);
    if (primaryTransformParent !== null && units.length > 0) {
      let batchEnd = unit.end;
      const transformedParents = new Set<number>([primaryTransformParent]);
      while (batchEnd + 1 < totalNodes) {
        const nextParent = parentNodeOfTransform(nodes[batchEnd + 1]!);
        if (nextParent === null) break;
        batchEnd += 1;
        transformedParents.add(nextParent);
      }

      if (transformedParents.size >= 2) {
        let mergedIntoPreceding = false;
        while (
          units.length > 1
          && transformedParents.has(units[units.length - 1]!.end)
          && units[units.length - 1]!.end === units[units.length - 1]!.primaryIdx
        ) {
          const popped = units.pop()!;
          if (units.length > 0 && transformedParents.has(units[units.length - 1]!.end)) {
            const target = units[units.length - 1]!;
            units[units.length - 1] = { ...target, end: batchEnd };
          } else {
            units.push({ ...popped, end: batchEnd });
          }
          mergedIntoPreceding = true;
          break;
        }
        if (!mergedIntoPreceding) {
          units.push({ ...unit, end: batchEnd });
        }
        pos = batchEnd + 1;
        continue;
      }
    }

    units.push(unit);
    pos = unit.end + 1;
  }

  if (units.length === 0) return [];

  const rootNames = buildRootPartNameMap(doc);

  return units.map((unit, idx) => {
    let featureText: string;
    if (unit.multiStrokeKind === 'difference') {
      featureText = studioT(locale, 'buildMode.replay.engraveFeature');
    } else if (unit.multiStrokeKind === 'union') {
      featureText = studioT(locale, 'buildMode.replay.embossFeature');
    } else {
      const labelNode = nodes[unit.labelIdx]!;
      featureText = formatTreeFeatureLabel(featureLabel(labelNode, unit.labelIdx, nodes), locale);
    }

    const rootIdx = rootOf(nodes, unit.end);
    const partShortName = rootNames.get(rootIdx);
    const label =
      partShortName && !featureText.includes(partShortName)
        ? `${partShortName} · ${featureText}`
        : featureText;

    return {
      stepNumber: idx + 1,
      nodeCount: unit.end + 1,
      label,
    };
  });
}

function makeBodyStub(key: string, ref?: BodyRef): Pick<BodyResult, 'key' | 'ref'> {
  return ref ? { key, ref } : { key };
}

/**
 * Builds a prefix `StudioDoc` at `nodeCount` (`prefixDoc(doc, nodeCount)`) while preserving
 * `doc.bodies` colors/names/materials and `doc.render.appearances` PBR materials across
 * intermediate prefix body keys that share the same root solid ancestry.
 */
export function buildReplayPrefixDoc(doc: StudioDoc, nodeCount: number): StudioDoc {
  if (doc.nodes.length === 0 || nodeCount >= doc.nodes.length) {
    return doc;
  }
  const normalizedFull = withIds(doc);
  let sub: StudioDoc;
  try {
    sub = prefixDoc(normalizedFull, Math.max(1, nodeCount));
  } catch {
    return doc;
  }

  const rootLooks = new Map<string, BodyLook>();
  if (normalizedFull.bodies) {
    for (const [termKey, look] of Object.entries(normalizedFull.bodies)) {
      if (!look) continue;
      const chain = lookKeyChain(
        normalizedFull.nodes,
        makeBodyStub(termKey, normalizedFull.outputs?.[termKey]) as BodyResult,
      );
      for (const ancestorKey of chain) {
        if (!rootLooks.has(ancestorKey)) {
          rootLooks.set(ancestorKey, look);
        }
      }
    }
  }

  const rootAppearances = new Map<string, Appearance>();
  const srcAppearances = normalizedFull.render?.appearances;
  if (srcAppearances) {
    for (const [termKey, app] of Object.entries(srcAppearances)) {
      if (!app || termKey.startsWith('face:')) continue;
      const chain = lookKeyChain(
        normalizedFull.nodes,
        makeBodyStub(termKey, normalizedFull.outputs?.[termKey]) as BodyResult,
      );
      for (const ancestorKey of chain) {
        if (!rootAppearances.has(ancestorKey)) {
          rootAppearances.set(ancestorKey, app);
        }
      }
    }
  }

  let nextBodies = sub.bodies ? { ...sub.bodies } : undefined;
  let nextAppearances = sub.render?.appearances ? { ...sub.render.appearances } : undefined;

  for (const [outKey, outRef] of Object.entries(sub.outputs ?? {})) {
    const subChain = lookKeyChain(sub.nodes, makeBodyStub(outKey, outRef) as BodyResult);
    const matchedLookKey = subChain.find(k => rootLooks.has(k));
    if (matchedLookKey) {
      const look = rootLooks.get(matchedLookKey)!;
      nextBodies ??= {};
      nextBodies[outKey] ??= look;
      nextBodies[subChain[subChain.length - 1]!] ??= look;
    }

    const matchedAppKey = subChain.find(k => rootAppearances.has(k));
    if (matchedAppKey && sub.render) {
      const app = rootAppearances.get(matchedAppKey)!;
      nextAppearances ??= {};
      nextAppearances[outKey] ??= app;
      nextAppearances[subChain[subChain.length - 1]!] ??= app;
    }
  }

  return {
    ...sub,
    ...(nextBodies ? { bodies: nextBodies } : {}),
    ...(sub.render && nextAppearances
      ? { render: { ...sub.render, appearances: nextAppearances } }
      : {}),
  };
}
