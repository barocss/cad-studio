import { stripBarocadBlock } from './barocadCompiler';

const CLOSED_BAROCAD_PATCH_FENCE_RE = /```(?:barocad-patch|bcad-patch)[ \t]*\r?\n([\s\S]*?)```/i;
const STRIP_BAROCAD_PATCH_FENCE_RE = /```(?:barocad-patch|bcad-patch)[ \t]*\r?\n[\s\S]*?```/gi;
const ANY_OUTER_FENCE_RE = /^```(?:barocad-patch|bcad-patch|barocad|bcad|cad|partdown)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i;

type EntryKind =
  | 'comment'
  | 'param'
  | 'let'
  | 'material'
  | 'render'
  | 'part'
  | 'subassembly'
  | 'place'
  | 'repeat'
  | 'mate'
  | 'study'
  | 'check'
  | 'other';

type CheckOpGroup = 'lt' | 'gt' | 'eq';

interface TopLevelEntry {
  readonly kind: EntryKind;
  readonly id: string | null;
  readonly raw: string;
  readonly isBlock: boolean;
  readonly checkLhs?: string;
  readonly checkOp?: string;
  readonly checkOpGroup?: CheckOpGroup;
}

type DeleteTargetKind =
  | 'part'
  | 'subassembly'
  | 'mate'
  | 'param'
  | 'let'
  | 'material'
  | 'study'
  | 'place'
  | 'render';

type PatchOperation =
  | {
      readonly type: 'delete';
      readonly targetKind: DeleteTargetKind;
      readonly targetId: string | null;
    }
  | {
      readonly type: 'upsert';
      readonly entry: TopLevelEntry;
    };

/**
 * Extracts the first closed ```` ```barocad-patch ... ``` ```` fence from AI markdown.
 */
export function extractBarocadPatchFence(markdown: string): string | null {
  const match = CLOSED_BAROCAD_PATCH_FENCE_RE.exec(markdown);
  if (!match) return null;
  const body = match[1]!.trim();
  return body.length > 0 ? body : null;
}

/**
 * Strips both full ```` ```barocad ```` and incremental ```` ```barocad-patch ```` fences from chat prose.
 */
export function stripBarocadAndPatchBlocks(markdown: string): string {
  return stripBarocadBlock(markdown).replace(STRIP_BAROCAD_PATCH_FENCE_RE, '').trim();
}

function stripTrailingLineComment(line: string): string {
  let inQuote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === '#') return line.slice(0, i).trimEnd();
    if (ch === '/' && line[i + 1] === '/') return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

function parseCheckMetadata(lineWithoutComment: string): {
  readonly checkLhs?: string;
  readonly checkOp?: string;
  readonly checkOpGroup?: CheckOpGroup;
} {
  const rest = lineWithoutComment.replace(/^check\s+/i, '').trim();
  const opMatch = /(<=|>=|==|!=|<|>)/.exec(rest);
  if (!opMatch || opMatch.index <= 0) return {};
  const checkOp = opMatch[1]!;
  const checkLhs = rest.slice(0, opMatch.index).replace(/\s+/g, '');
  if (!checkLhs) return {};
  const checkOpGroup: CheckOpGroup =
    checkOp === '<' || checkOp === '<='
      ? 'lt'
      : checkOp === '>' || checkOp === '>='
        ? 'gt'
        : 'eq';
  return { checkLhs, checkOp, checkOpGroup };
}

function classifyBlockHeader(
  headerNoComment: string,
  rawBlock: string,
): TopLevelEntry | null {
  if (/^render\s*:$/i.test(headerNoComment)) {
    return { kind: 'render', id: 'default', raw: rawBlock, isBlock: true };
  }
  const partMatch = /^part\s+([A-Za-z_]\w*)\b[\s\S]*:$/i.exec(headerNoComment);
  if (partMatch) {
    return { kind: 'part', id: partMatch[1]!, raw: rawBlock, isBlock: true };
  }
  const subMatch = /^subassembly\s+([A-Za-z_]\w*)\b[\s\S]*:$/i.exec(headerNoComment);
  if (subMatch) {
    return { kind: 'subassembly', id: subMatch[1]!, raw: rawBlock, isBlock: true };
  }
  const studyMatch = /^study\s+([A-Za-z_]\w*)\s*:$/i.exec(headerNoComment);
  if (studyMatch) {
    return { kind: 'study', id: studyMatch[1]!, raw: rawBlock, isBlock: true };
  }
  if (/^repeat\b[\s\S]*:$/i.test(headerNoComment)) {
    const aliasMatches = [...rawBlock.matchAll(/^\s+place\s+[A-Za-z_]\w*\s+as\s+([A-Za-z_]\w*)\b/gm)];
    const repeatId = aliasMatches.length === 1 ? aliasMatches[0]![1]! : null;
    return { kind: 'repeat', id: repeatId, raw: rawBlock, isBlock: true };
  }
  return null;
}

function classifySingleLine(line: string, lineNoComment: string): TopLevelEntry | null {
  const paramMatch = /^param\s+([A-Za-z_]\w*)\s*=/i.exec(lineNoComment);
  if (paramMatch) {
    return { kind: 'param', id: paramMatch[1]!, raw: line, isBlock: false };
  }
  const letMatch = /^let\s+([A-Za-z_]\w*)\s*=/i.exec(lineNoComment);
  if (letMatch) {
    return { kind: 'let', id: letMatch[1]!, raw: line, isBlock: false };
  }
  const matMatch = /^material\s+([A-Za-z_]\w*)\b/i.exec(lineNoComment);
  if (matMatch) {
    return { kind: 'material', id: matMatch[1]!, raw: line, isBlock: false };
  }
  const mateMatch = /^mate\s+([A-Za-z_]\w*)\b/i.exec(lineNoComment);
  if (mateMatch) {
    return { kind: 'mate', id: mateMatch[1]!, raw: line, isBlock: false };
  }
  const placeMatch = /^place\s+[A-Za-z_]\w*(?:\s+as\s+([A-Za-z_]\w*))?\b/i.exec(lineNoComment);
  if (placeMatch) {
    return { kind: 'place', id: placeMatch[1] ?? null, raw: line, isBlock: false };
  }
  if (/^check\s+\S+/i.test(lineNoComment)) {
    return {
      kind: 'check',
      id: null,
      raw: line,
      isBlock: false,
      ...parseCheckMetadata(lineNoComment),
    };
  }
  return null;
}

function collectBlockEndIndex(lines: readonly string[], startIdx: number): number {
  let endIdx = startIdx;
  let cursor = startIdx + 1;
  while (cursor < lines.length) {
    const raw = lines[cursor]!;
    if (raw.trim().length === 0) {
      let lookahead = cursor + 1;
      while (lookahead < lines.length && lines[lookahead]!.trim().length === 0) {
        lookahead++;
      }
      if (lookahead < lines.length && /^\s+/.test(lines[lookahead]!)) {
        cursor++;
        continue;
      }
      break;
    }
    if (/^\s+/.test(raw)) {
      endIdx = cursor;
      cursor++;
      continue;
    }
    break;
  }
  return endIdx;
}

function blockHasActionableBody(rawBlock: string): boolean {
  const lines = rawBlock.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (trimmed.length > 0 && !trimmed.startsWith('#') && !trimmed.startsWith('//')) {
      return true;
    }
  }
  return false;
}

function parseBaseSourceEntries(source: string): TopLevelEntry[] {
  const normalized = source.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const entries: TopLevelEntry[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      i++;
      continue;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      entries.push({ kind: 'comment', id: null, raw: line, isBlock: false });
      i++;
      continue;
    }

    const noComment = stripTrailingLineComment(trimmed);
    if (noComment.endsWith(':')) {
      const endIdx = collectBlockEndIndex(lines, i);
      const rawBlock = lines.slice(i, endIdx + 1).join('\n');
      const classified = classifyBlockHeader(noComment, rawBlock);
      entries.push(
        classified ?? { kind: 'other', id: null, raw: rawBlock, isBlock: true },
      );
      i = endIdx + 1;
      continue;
    }

    const single = classifySingleLine(trimmed, noComment);
    entries.push(single ?? { kind: 'other', id: null, raw: line, isBlock: false });
    i++;
  }

  return entries;
}

function parsePatchOperations(rawPatch: string): PatchOperation[] {
  let cleaned = rawPatch.trim();
  const outerFence = ANY_OUTER_FENCE_RE.exec(cleaned);
  if (outerFence) {
    cleaned = outerFence[1]!.trim();
  }
  if (!cleaned) return [];

  const lines = cleaned.replace(/\r\n/g, '\n').split('\n');
  const ops: PatchOperation[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (
      trimmed.length === 0
      || trimmed.startsWith('#')
      || trimmed.startsWith('//')
      || /^`{3}/.test(trimmed)
    ) {
      i++;
      continue;
    }

    const noComment = stripTrailingLineComment(trimmed);

    const deleteRender = /^delete\s+render$/i.exec(noComment);
    if (deleteRender) {
      ops.push({ type: 'delete', targetKind: 'render', targetId: null });
      i++;
      continue;
    }

    const deleteNamed =
      /^delete\s+(part|subassembly|mate|param|let|material|study|place)\s+([A-Za-z_]\w*)$/i.exec(
        noComment,
      );
    if (deleteNamed) {
      ops.push({
        type: 'delete',
        targetKind: deleteNamed[1]!.toLowerCase() as DeleteTargetKind,
        targetId: deleteNamed[2]!,
      });
      i++;
      continue;
    }

    if (noComment.endsWith(':')) {
      const endIdx = collectBlockEndIndex(lines, i);
      const rawBlock = lines.slice(i, endIdx + 1).join('\n');
      const classified = classifyBlockHeader(noComment, rawBlock);
      if (classified && blockHasActionableBody(rawBlock)) {
        ops.push({ type: 'upsert', entry: classified });
      }
      i = endIdx + 1;
      continue;
    }

    const single = classifySingleLine(trimmed, noComment);
    if (single) {
      ops.push({ type: 'upsert', entry: single });
    }
    i++;
  }

  return ops;
}

function sectionRank(kind: EntryKind): number {
  switch (kind) {
    case 'param':
      return 1;
    case 'let':
      return 2;
    case 'material':
      return 3;
    case 'render':
      return 4;
    case 'part':
    case 'subassembly':
      return 5;
    case 'place':
    case 'repeat':
      return 6;
    case 'mate':
      return 7;
    case 'study':
      return 8;
    case 'check':
      return 9;
    default:
      return 0;
  }
}

function findInsertionIndex(entries: readonly TopLevelEntry[], newKind: EntryKind): number {
  const targetRank = sectionRank(newKind);
  if (targetRank === 0) return entries.length;

  for (let i = entries.length - 1; i >= 0; i--) {
    if (sectionRank(entries[i]!.kind) === targetRank) {
      return i + 1;
    }
  }

  for (let i = entries.length - 1; i >= 0; i--) {
    const r = sectionRank(entries[i]!.kind);
    if (r > 0 && r < targetRank) {
      return i + 1;
    }
  }

  for (let i = 0; i < entries.length; i++) {
    const r = sectionRank(entries[i]!.kind);
    if (r > targetRank) {
      return i;
    }
  }

  return entries.length;
}

function normalizeCheckLine(raw: string): string {
  return stripTrailingLineComment(raw.trim()).replace(/\s+/g, ' ');
}

function findMatchingCheckIndex(
  entries: readonly TopLevelEntry[],
  incoming: TopLevelEntry,
): number {
  const normIncoming = normalizeCheckLine(incoming.raw);
  const exactIdx = entries.findIndex(
    e => e.kind === 'check' && normalizeCheckLine(e.raw) === normIncoming,
  );
  if (exactIdx >= 0) return exactIdx;

  if (!incoming.checkLhs) return -1;

  const sameOpIndices: number[] = [];
  const sameGroupIndices: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.kind !== 'check' || e.checkLhs !== incoming.checkLhs) continue;
    if (e.checkOp === incoming.checkOp) sameOpIndices.push(i);
    if (e.checkOpGroup === incoming.checkOpGroup) sameGroupIndices.push(i);
  }
  if (sameOpIndices.length === 1) return sameOpIndices[0]!;
  if (sameGroupIndices.length === 1) return sameGroupIndices[0]!;
  return -1;
}

function serializeEntries(entries: readonly TopLevelEntry[]): string {
  if (entries.length === 0) return '';
  const chunks: string[] = [entries[0]!.raw];
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1]!;
    const curr = entries[i]!;
    const compactJoin =
      prev.kind === 'comment'
      || (!prev.isBlock && !curr.isBlock && prev.kind === curr.kind);
    chunks.push(compactJoin ? '\n' : '\n\n', curr.raw);
  }
  return chunks.join('');
}

/**
 * Surgically applies a ```` ```barocad-patch ```` delta block onto `baseSource`, replacing
 * modified declarations/blocks in-place, inserting new declarations in their canonical
 * sections (e.g. new `part`/`subassembly` blocks before placements), executing optional
 * `delete part <name>` / `delete mate <id>` directives, and preserving all untouched
 * `part`s, `subassembly`s, `repeat`s, `mate`s, `study`s, and declaration ordering.
 */
export function applyBarocadPatch(baseSource: string, patchBlock: string): string {
  const ops = parsePatchOperations(patchBlock);
  if (ops.length === 0) {
    return baseSource;
  }

  const entries = parseBaseSourceEntries(baseSource);

  for (const op of ops) {
    if (op.type === 'delete') {
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if (op.targetKind === 'render' && e.kind === 'render') {
          entries.splice(i, 1);
        } else if (e.kind === op.targetKind && e.id === op.targetId) {
          entries.splice(i, 1);
        }
      }
      continue;
    }

    const incoming = op.entry;
    if (incoming.kind === 'check') {
      const checkIdx = findMatchingCheckIndex(entries, incoming);
      if (checkIdx >= 0) {
        entries[checkIdx] = incoming;
      } else {
        entries.splice(findInsertionIndex(entries, 'check'), 0, incoming);
      }
      continue;
    }

    if (incoming.id !== null) {
      const isTemplate = incoming.kind === 'part' || incoming.kind === 'subassembly';
      const existingIdx = entries.findIndex(e => {
        if (e.id !== incoming.id) return false;
        if (isTemplate) return e.kind === 'part' || e.kind === 'subassembly';
        return e.kind === incoming.kind;
      });
      if (existingIdx >= 0) {
        entries[existingIdx] = incoming;
        continue;
      }
    }

    const insertAt = findInsertionIndex(entries, incoming.kind);
    entries.splice(insertAt, 0, incoming);
  }

  return serializeEntries(entries);
}
