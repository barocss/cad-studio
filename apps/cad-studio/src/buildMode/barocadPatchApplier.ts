import { stripBarocadBlock } from './barocadCompiler';

const CLOSED_BAROCAD_PATCH_FENCE_RE = /```(?:barocad-patch|bcad-patch)[ \t]*\r?\n([\s\S]*?)```/i;
const STRIP_BAROCAD_PATCH_FENCE_RE = /```(?:barocad-patch|bcad-patch)[ \t]*\r?\n[\s\S]*?```/gi;
const ANY_OUTER_FENCE_RE =
  /^```(?:barocad-patch|bcad-patch|barocad|bcad|cad|partdown)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i;

const TOP_LEVEL_GEOMETRY_RE =
  /^(box|cylinder|sphere|cone|torus|gear|rack|strut|pipe|dome|helix|thread|extrude|revolve|loft|sweep|mirror|pattern|bearing|shaft|bevel_gear|worm_wheel|worm|cam|bolt|nut|flex_pipe|sheet|surface_extrude|surface_revolve|surface_loft|surface_sweep|surface_patch|subd_box|frame|gusset|end_cap)\s+([A-Za-z_]\w*)\b/i;
const TOP_LEVEL_BOOL_AS_RE =
  /^(union|subtract|intersect)\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s+as\s+([A-Za-z_]\w*)$/i;
const TOP_LEVEL_BOOL_INPLACE_RE =
  /^(union|subtract|intersect)\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)$/i;
const TOP_LEVEL_MODIFIER_RE =
  /^(fillet|chamfer|shell|draft|hole|emboss|engrave|transform|move|rib|boss|snap_fit|lip_groove|vent|sheet_convert|flange|hem|louver|corner_relief|thicken|cap)\s+([A-Za-z_]\w*)\b(.*)$/i;

const DELETE_GEOMETRY_KINDS = new Set([
  'feature',
  'geometry',
  'box',
  'cylinder',
  'sphere',
  'cone',
  'torus',
  'gear',
  'rack',
  'strut',
  'pipe',
  'dome',
  'helix',
  'thread',
  'extrude',
  'revolve',
  'loft',
  'sweep',
  'mirror',
  'pattern',
  'bearing',
  'shaft',
  'bevel_gear',
  'worm_wheel',
  'worm',
  'cam',
  'bolt',
  'nut',
  'flex_pipe',
  'sheet',
  'surface_extrude',
  'surface_revolve',
  'surface_loft',
  'surface_sweep',
  'surface_patch',
  'subd_box',
  'frame',
  'gusset',
  'end_cap',
]);

const DELETE_MODIFIER_KINDS = new Set([
  'fillet',
  'chamfer',
  'shell',
  'draft',
  'hole',
  'emboss',
  'engrave',
  'transform',
  'move',
  'rib',
  'boss',
  'snap_fit',
  'lip_groove',
  'vent',
  'sheet_convert',
  'flange',
  'hem',
  'louver',
  'corner_relief',
  'thicken',
  'cap',
]);

type EntryKind =
  | 'comment'
  | 'param'
  | 'let'
  | 'fn'
  | 'material'
  | 'render'
  | 'sketch'
  | 'geometry'
  | 'modifier'
  | 'part'
  | 'subassembly'
  | 'place'
  | 'repeat'
  | 'mate'
  | 'study'
  | 'check'
  | 'other';

type CheckComparisonOp = '==' | '!=' | '<' | '<=' | '>' | '>=';

interface TopLevelEntry {
  readonly kind: EntryKind;
  readonly id: string | null;
  readonly raw: string;
  readonly isBlock: boolean;
  readonly checkLhs?: string;
  readonly checkOp?: CheckComparisonOp;
  readonly checkRhs?: string;
  readonly placeTarget?: string;
  readonly placeAlias?: string | null;
  readonly repeatAliases?: readonly string[];
  readonly repeatAliasKey?: string | null;
  readonly repeatTargets?: readonly string[];
  readonly repeatHeaderNorm?: string;
  readonly repeatSignature?: string;
  readonly modifierOp?: string;
  readonly modifierTarget?: string;
  readonly modifierAlias?: string;
}

type DeleteOperation =
  | { readonly kind: 'render'; readonly rawDirective: string }
  | { readonly kind: 'check'; readonly query: string; readonly rawDirective: string }
  | { readonly kind: 'repeat'; readonly query: string; readonly rawDirective: string }
  | { readonly kind: 'place'; readonly targetOrAlias: string; readonly rawDirective: string }
  | {
      readonly kind: 'named';
      readonly targetKind: string;
      readonly targetId: string;
      readonly rawDirective: string;
    };

type PatchOperation =
  | { readonly type: 'delete'; readonly del: DeleteOperation }
  | { readonly type: 'upsert'; readonly entry: TopLevelEntry };

export interface BarocadPatchResult {
  readonly source: string;
  readonly appliedCount: number;
  readonly warnings: readonly string[];
  readonly skippedLines: readonly string[];
}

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
  readonly checkOp?: CheckComparisonOp;
  readonly checkRhs?: string;
} {
  const rest = lineWithoutComment.replace(/^check\s+/i, '').trim();
  const opMatch = /(<=|>=|==|!=|<|>)/.exec(rest);
  if (!opMatch || opMatch.index <= 0) return {};
  const checkOp = opMatch[1]! as CheckComparisonOp;
  const checkLhs = rest.slice(0, opMatch.index).replace(/\s+/g, '');
  const checkRhs = rest.slice(opMatch.index + checkOp.length).replace(/\s+/g, '');
  if (!checkLhs) return {};
  return {
    checkLhs,
    checkOp,
    ...(checkRhs ? { checkRhs } : {}),
  };
}

function normalizeRepeatHeader(headerNoComment: string): string {
  return headerNoComment
    .replace(/:$/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function inferRepeatMode(headerNoComment: string): string {
  const rangeMatch = /^repeat\s+([A-Za-z_]\w*)\s+in\b/i.exec(headerNoComment);
  if (rangeMatch) {
    return `range:${rangeMatch[1]!.toLowerCase()}`;
  }
  if (/\blinear\b/i.test(headerNoComment)) {
    return 'linear';
  }
  if (/\bcircular\b/i.test(headerNoComment)) {
    const axisMatch = /\baxis\s*=\s*["']?([xyz])["']?\b/i.exec(headerNoComment);
    return `circular:${(axisMatch?.[1] ?? 'z').toLowerCase()}`;
  }
  return 'generic';
}

function classifyRepeatBlock(headerNoComment: string, rawBlock: string): TopLevelEntry {
  const repeatAliases: string[] = [];
  const repeatTargets: string[] = [];
  for (const rawLine of rawBlock.split('\n').slice(1)) {
    const cleaned = stripTrailingLineComment(rawLine.trim());
    const pm = /^place\s+([A-Za-z_][\w.-]*)(?:\s+as\s+([A-Za-z_][\w.-]*))?\b/i.exec(cleaned);
    if (!pm) continue;
    repeatTargets.push(pm[1]!);
    if (pm[2]) repeatAliases.push(pm[2]);
  }
  const repeatAliasKey = repeatAliases.length > 0 ? repeatAliases.join(',') : null;
  const repeatHeaderNorm = normalizeRepeatHeader(headerNoComment);
  const repeatMode = inferRepeatMode(headerNoComment);
  const repeatSignature = `${repeatMode}|targets:${repeatTargets.join(',')}`;
  return {
    kind: 'repeat',
    id: repeatAliasKey,
    raw: rawBlock,
    isBlock: true,
    repeatAliases,
    repeatAliasKey,
    repeatTargets,
    repeatHeaderNorm,
    repeatSignature,
  };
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
  const sketchMatch = /^sketch\s+([A-Za-z_]\w*)\b[\s\S]*:$/i.exec(headerNoComment);
  if (sketchMatch) {
    return { kind: 'sketch', id: sketchMatch[1]!, raw: rawBlock, isBlock: true };
  }
  const studyMatch = /^study\s+([A-Za-z_][\w-]*)\s*:$/i.exec(headerNoComment);
  if (studyMatch) {
    return { kind: 'study', id: studyMatch[1]!, raw: rawBlock, isBlock: true };
  }
  if (/^repeat\b[\s\S]*:$/i.test(headerNoComment)) {
    return classifyRepeatBlock(headerNoComment, rawBlock);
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
  const fnMatch = /^fn\s+([A-Za-z_]\w*)\s*\([^)]*\)\s*=/i.exec(lineNoComment);
  if (fnMatch) {
    return { kind: 'fn', id: fnMatch[1]!, raw: line, isBlock: false };
  }
  const matMatch = /^material\s+([A-Za-z_][\w-]*)\b/i.exec(lineNoComment);
  if (matMatch) {
    return { kind: 'material', id: matMatch[1]!, raw: line, isBlock: false };
  }
  const mateMatch = /^mate\s+([A-Za-z_][\w-]*)\b/i.exec(lineNoComment);
  if (mateMatch) {
    return { kind: 'mate', id: mateMatch[1]!, raw: line, isBlock: false };
  }
  const placeMatch = /^place\s+([A-Za-z_][\w.-]*)(?:\s+as\s+([A-Za-z_][\w.-]*))?\b/i.exec(
    lineNoComment,
  );
  if (placeMatch) {
    const placeTarget = placeMatch[1]!;
    const placeAlias = placeMatch[2] ?? null;
    return {
      kind: 'place',
      id: placeAlias,
      placeTarget,
      placeAlias,
      raw: line,
      isBlock: false,
    };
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
  const boolAsMatch = TOP_LEVEL_BOOL_AS_RE.exec(lineNoComment);
  if (boolAsMatch) {
    return {
      kind: 'geometry',
      id: boolAsMatch[4]!,
      raw: line,
      isBlock: false,
    };
  }
  const boolInPlaceMatch = TOP_LEVEL_BOOL_INPLACE_RE.exec(lineNoComment);
  if (boolInPlaceMatch) {
    const op = boolInPlaceMatch[1]!.toLowerCase();
    const targetA = boolInPlaceMatch[2]!;
    const targetB = boolInPlaceMatch[3]!;
    return {
      kind: 'modifier',
      id: `${op}:${targetA}:${targetB}`,
      modifierOp: op,
      modifierTarget: targetA,
      raw: line,
      isBlock: false,
    };
  }
  const geomMatch = TOP_LEVEL_GEOMETRY_RE.exec(lineNoComment);
  if (geomMatch) {
    return {
      kind: 'geometry',
      id: geomMatch[2]!,
      raw: line,
      isBlock: false,
    };
  }
  const modMatch = TOP_LEVEL_MODIFIER_RE.exec(lineNoComment);
  if (modMatch) {
    const op = modMatch[1]!.toLowerCase();
    const target = modMatch[2]!;
    const rest = modMatch[3] ?? '';
    const edgesMatch = /\bedges\s*=\s*([^\s#]+)/i.exec(rest);
    const asMatch = /\bas\s+([A-Za-z_]\w*)\b/i.exec(rest);
    const modifierAlias = asMatch ? asMatch[1]! : undefined;
    const modifierId = modifierAlias
      ? `${op}:${target}:as=${modifierAlias}`
      : edgesMatch
        ? `${op}:${target}:edges=${edgesMatch[1]!.toLowerCase()}`
        : `${op}:${target}`;
    return {
      kind: 'modifier',
      id: modifierId,
      modifierOp: op,
      modifierTarget: target,
      ...(modifierAlias ? { modifierAlias } : {}),
      raw: line,
      isBlock: false,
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

function parseDeleteDirective(noComment: string): DeleteOperation | null {
  if (/^delete\s+render$/i.test(noComment)) {
    return { kind: 'render', rawDirective: noComment };
  }
  const delCheck = /^delete\s+check\s+(.+)$/i.exec(noComment);
  if (delCheck) {
    return { kind: 'check', query: delCheck[1]!.trim(), rawDirective: noComment };
  }
  const delRepeat = /^delete\s+repeat(?:\s+(.+))?$/i.exec(noComment);
  if (delRepeat) {
    return { kind: 'repeat', query: (delRepeat[1] ?? '').trim(), rawDirective: noComment };
  }
  const delPlace = /^delete\s+place\s+([A-Za-z_][\w.-]*)$/i.exec(noComment);
  if (delPlace) {
    return { kind: 'place', targetOrAlias: delPlace[1]!, rawDirective: noComment };
  }
  const delNamed = /^delete\s+([A-Za-z_]\w*)\s+([A-Za-z_][\w.-]*)$/i.exec(noComment);
  if (delNamed) {
    const targetKind = delNamed[1]!.toLowerCase();
    const targetId = delNamed[2]!;
    if (
      targetKind === 'part'
      || targetKind === 'subassembly'
      || targetKind === 'mate'
      || targetKind === 'param'
      || targetKind === 'let'
      || targetKind === 'fn'
      || targetKind === 'material'
      || targetKind === 'study'
      || targetKind === 'sketch'
      || DELETE_GEOMETRY_KINDS.has(targetKind)
      || DELETE_MODIFIER_KINDS.has(targetKind)
    ) {
      return { kind: 'named', targetKind, targetId, rawDirective: noComment };
    }
  }
  return null;
}

interface ParsedPatchStream {
  readonly ops: readonly PatchOperation[];
  readonly warnings: readonly string[];
  readonly skippedLines: readonly string[];
}

function parsePatchOperations(rawPatch: string): ParsedPatchStream {
  let cleaned = rawPatch.trim();
  const outerFence = ANY_OUTER_FENCE_RE.exec(cleaned);
  if (outerFence) {
    cleaned = outerFence[1]!.trim();
  }
  if (!cleaned) {
    return { ops: [], warnings: [], skippedLines: [] };
  }

  const lines = cleaned.replace(/\r\n/g, '\n').split('\n');
  const ops: PatchOperation[] = [];
  const warnings: string[] = [];
  const skippedLines: string[] = [];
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

    if (/^\s+/.test(line)) {
      const orphanClean = stripTrailingLineComment(trimmed);
      skippedLines.push(trimmed);
      warnings.push(
        `Line ${i + 1}: Ignored orphan indented line "${orphanClean}" outside any block.`,
      );
      i++;
      continue;
    }

    const noComment = stripTrailingLineComment(trimmed);
    if (!noComment) {
      i++;
      continue;
    }

    if (/^delete\b/i.test(noComment)) {
      const del = parseDeleteDirective(noComment);
      if (del) {
        ops.push({ type: 'delete', del });
      } else {
        skippedLines.push(trimmed);
        warnings.push(`Line ${i + 1}: Invalid delete directive "${noComment}".`);
      }
      i++;
      continue;
    }

    if (noComment.endsWith(':')) {
      const endIdx = collectBlockEndIndex(lines, i);
      const rawBlock = lines.slice(i, endIdx + 1).join('\n');
      const classified = classifyBlockHeader(noComment, rawBlock);
      if (!classified) {
        skippedLines.push(trimmed);
        warnings.push(`Line ${i + 1}: Unrecognized block header "${noComment}".`);
      } else if (!blockHasActionableBody(rawBlock)) {
        skippedLines.push(trimmed);
        warnings.push(
          `Line ${i + 1}: Ignored empty block "${noComment}" with no actionable body statements.`,
        );
      } else {
        ops.push({ type: 'upsert', entry: classified });
      }
      i = endIdx + 1;
      continue;
    }

    const single = classifySingleLine(trimmed, noComment);
    if (single) {
      ops.push({ type: 'upsert', entry: single });
    } else {
      skippedLines.push(trimmed);
      warnings.push(`Line ${i + 1}: Ignored unrecognized patch statement "${noComment}".`);
    }
    i++;
  }

  return { ops, warnings, skippedLines };
}

function sectionRank(kind: EntryKind): number {
  switch (kind) {
    case 'param':
      return 1;
    case 'let':
    case 'fn':
      return 2;
    case 'material':
      return 3;
    case 'render':
      return 4;
    case 'sketch':
    case 'geometry':
    case 'modifier':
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

function findModifierInsertionIndex(
  entries: readonly TopLevelEntry[],
  modifierTarget: string | undefined,
): number {
  if (modifierTarget) {
    let anchorIdx = -1;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      if (
        (e.kind === 'geometry' && e.id === modifierTarget)
        || (e.kind === 'modifier' && e.modifierTarget === modifierTarget)
      ) {
        anchorIdx = i;
      }
    }
    if (anchorIdx >= 0) {
      return anchorIdx + 1;
    }
  }
  return findInsertionIndex(entries, 'modifier');
}

function normalizeSingleStatement(raw: string): string {
  return stripTrailingLineComment(raw.trim()).replace(/\s+/g, ' ');
}

function normalizeBlockStatement(raw: string): string {
  return raw
    .split('\n')
    .map(l => stripTrailingLineComment(l).trim())
    .filter(l => l.length > 0)
    .join('\n');
}

function findMatchingCheckIndex(
  entries: readonly TopLevelEntry[],
  incoming: TopLevelEntry,
): number {
  const normIncoming = normalizeSingleStatement(incoming.raw);
  const exactIdx = entries.findIndex(
    e => e.kind === 'check' && normalizeSingleStatement(e.raw) === normIncoming,
  );
  if (exactIdx >= 0) return exactIdx;

  if (incoming.checkLhs && incoming.checkOp && incoming.checkRhs) {
    const astExactIdx = entries.findIndex(
      e =>
        e.kind === 'check'
        && e.checkLhs === incoming.checkLhs
        && e.checkOp === incoming.checkOp
        && e.checkRhs === incoming.checkRhs,
    );
    if (astExactIdx >= 0) return astExactIdx;
  }

  if (!incoming.checkLhs || !incoming.checkOp) return -1;

  const sameOpIndices: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.kind !== 'check') continue;
    if (e.checkLhs === incoming.checkLhs && e.checkOp === incoming.checkOp) {
      sameOpIndices.push(i);
    }
  }
  if (sameOpIndices.length === 1) return sameOpIndices[0]!;
  return -1;
}

function executeDeleteOperation(
  entries: TopLevelEntry[],
  del: DeleteOperation,
  warnings: string[],
): number {
  let removed = 0;

  if (del.kind === 'render') {
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i]!.kind === 'render') {
        entries.splice(i, 1);
        removed++;
      }
    }
  } else if (del.kind === 'check') {
    const q = del.query.trim();
    if (q.toLowerCase() === 'all' || q === '*') {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i]!.kind === 'check') {
          entries.splice(i, 1);
          removed++;
        }
      }
    } else {
      const checkExpr = q.replace(/^check\s+/i, '');
      const normTarget = normalizeSingleStatement(`check ${checkExpr}`);
      const meta = parseCheckMetadata(`check ${checkExpr}`);
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if (e.kind !== 'check') continue;
        const normEntry = normalizeSingleStatement(e.raw);
        const exactText = normEntry === normTarget;
        const exactAst =
          Boolean(meta.checkLhs && meta.checkOp && meta.checkRhs)
          && e.checkLhs === meta.checkLhs
          && e.checkOp === meta.checkOp
          && e.checkRhs === meta.checkRhs;
        const lhsAndOpOnly =
          Boolean(meta.checkLhs && meta.checkOp && !meta.checkRhs)
          && e.checkLhs === meta.checkLhs
          && e.checkOp === meta.checkOp;
        if (exactText || exactAst || lhsAndOpOnly) {
          entries.splice(i, 1);
          removed++;
        }
      }
    }
  } else if (del.kind === 'repeat') {
    const q = del.query.replace(/:$/, '').trim();
    if (q.toLowerCase() === 'all' || q === '*') {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i]!.kind === 'repeat') {
          entries.splice(i, 1);
          removed++;
        }
      }
    } else if (!q) {
      const repeatIndices = entries
        .map((e, idx) => (e.kind === 'repeat' ? idx : -1))
        .filter(idx => idx >= 0);
      if (repeatIndices.length === 1) {
        entries.splice(repeatIndices[0]!, 1);
        removed++;
      } else if (repeatIndices.length > 1) {
        warnings.push(
          `Ambiguous "${del.rawDirective}" (${repeatIndices.length} repeat blocks exist); specify target, alias, or header.`,
        );
        return 0;
      }
    } else {
      const normHeaderQuery = normalizeRepeatHeader(
        /^repeat\b/i.test(q) ? q : `repeat ${q}`,
      );
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if (e.kind !== 'repeat') continue;
        if (
          e.repeatAliases?.includes(q)
          || e.repeatTargets?.includes(q)
          || e.repeatHeaderNorm === normHeaderQuery
        ) {
          entries.splice(i, 1);
          removed++;
        }
      }
    }
  } else if (del.kind === 'place') {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]!;
      if (e.kind !== 'place') continue;
      if (
        e.placeAlias === del.targetOrAlias
        || (e.placeAlias === null && e.placeTarget === del.targetOrAlias)
      ) {
        entries.splice(i, 1);
        removed++;
      }
    }
  } else {
    const { targetKind, targetId } = del;
    if (targetKind === 'part' || targetKind === 'subassembly') {
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if ((e.kind === 'part' || e.kind === 'subassembly') && e.id === targetId) {
          entries.splice(i, 1);
          removed++;
        }
      }
    } else if (targetKind === 'param' || targetKind === 'let' || targetKind === 'fn') {
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if ((e.kind === 'param' || e.kind === 'let' || e.kind === 'fn') && e.id === targetId) {
          if (e.kind !== targetKind) {
            warnings.push(
              `Deleted "${e.kind} ${targetId}" matching "${del.rawDirective}" (shared scalar identifier namespace).`,
            );
          }
          entries.splice(i, 1);
          removed++;
        }
      }
    } else if (DELETE_GEOMETRY_KINDS.has(targetKind)) {
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if (
          (e.kind === 'geometry' && e.id === targetId)
          || (e.kind === 'modifier' && e.modifierTarget === targetId)
        ) {
          entries.splice(i, 1);
          removed++;
        }
      }
    } else if (DELETE_MODIFIER_KINDS.has(targetKind)) {
      const prefix = `${targetKind}:${targetId}`;
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if (
          e.kind === 'modifier'
          && (
            e.id === prefix
            || e.id?.startsWith(`${prefix}:`)
            || (e.modifierOp === targetKind && e.modifierAlias === targetId)
          )
        ) {
          entries.splice(i, 1);
          removed++;
        }
      }
    } else {
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i]!;
        if (e.kind === targetKind && e.id === targetId) {
          entries.splice(i, 1);
          removed++;
        }
      }
    }
  }

  if (removed === 0) {
    warnings.push(`Delete target not found for "${del.rawDirective}".`);
  }
  return removed;
}

function serializeEntries(entries: readonly TopLevelEntry[]): string {
  if (entries.length === 0) return '';
  const isInlineGeometryOrMod = (e: TopLevelEntry): boolean =>
    !e.isBlock && (e.kind === 'geometry' || e.kind === 'modifier');
  const chunks: string[] = [entries[0]!.raw];
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1]!;
    const curr = entries[i]!;
    const compactJoin =
      prev.kind === 'comment'
      || (!prev.isBlock && !curr.isBlock && prev.kind === curr.kind)
      || (isInlineGeometryOrMod(prev) && isInlineGeometryOrMod(curr));
    chunks.push(compactJoin ? '\n' : '\n\n', curr.raw);
  }
  return chunks.join('');
}

interface ParsedParamDeclSpec {
  readonly name: string;
  readonly exprStr: string;
  readonly rangeRaw?: readonly [string, string];
  readonly kvMap: ReadonlyMap<string, string>;
}

const PARAM_LENGTH_UNIT_TO_MM: Readonly<Record<string, number>> = {
  mm: 1,
  cm: 10,
  m: 1000,
  in: 25.4,
};

const PARAM_ANGLE_UNIT_TO_DEG: Readonly<Record<string, number>> = {
  deg: 1,
  rad: 180 / Math.PI,
};

function parseSimpleParamScalarAtom(
  rawExpr: string,
): { readonly value: number; readonly dim: 'length' | 'angle' | 'scalar' } | null {
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(mm|cm|m|in|deg|rad)?$/i.exec(
    rawExpr.trim(),
  );
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const unit = m[2]?.toLowerCase();
  if (!unit) return { value: num, dim: 'scalar' };
  if (unit in PARAM_LENGTH_UNIT_TO_MM) {
    return { value: num * PARAM_LENGTH_UNIT_TO_MM[unit]!, dim: 'length' };
  }
  if (unit in PARAM_ANGLE_UNIT_TO_DEG) {
    return { value: num * PARAM_ANGLE_UNIT_TO_DEG[unit]!, dim: 'angle' };
  }
  return null;
}

function trySplitTrailingParamRange(
  segment: string,
): { readonly rest: string; readonly rangeRaw?: readonly [string, string] } {
  const trimmed = segment.trim();
  if (!trimmed.endsWith(']')) {
    return { rest: trimmed };
  }
  let depth = 0;
  let quote: string | null = null;
  let openIdx = -1;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (quote !== null) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[') {
      if (depth === 0) openIdx = i;
      depth++;
    } else if (ch === ']') {
      depth--;
    }
  }
  if (depth !== 0 || openIdx <= 0) {
    return { rest: trimmed };
  }
  const inner = trimmed.slice(openIdx + 1, -1);
  const dotsIdx = inner.indexOf('..');
  if (dotsIdx < 0) {
    return { rest: trimmed };
  }
  const prefix = trimmed.slice(0, openIdx);
  if (prefix.trimEnd().endsWith('=')) {
    return { rest: trimmed };
  }
  return {
    rest: prefix.trim(),
    rangeRaw: [inner.slice(0, dotsIdx).trim(), inner.slice(dotsIdx + 2).trim()],
  };
}

function tokenizeParamKvPairs(kvRaw: string): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  const s = kvRaw.trim();
  if (!s) return map;
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i]!)) i++;
    if (i >= s.length) break;
    const keyMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*/.exec(s.slice(i));
    if (!keyMatch) break;
    const key = keyMatch[1]!.toLowerCase();
    const tokenStart = i;
    i += keyMatch[0].length;
    if (i < s.length && (s[i] === '"' || s[i] === "'")) {
      const q = s[i]!;
      i++;
      while (i < s.length) {
        if (s[i] === '\\') {
          i += 2;
          continue;
        }
        if (s[i] === q) {
          i++;
          break;
        }
        i++;
      }
    } else {
      while (i < s.length && !/\s/.test(s[i]!)) i++;
    }
    map.set(key, s.slice(tokenStart, i).trim());
  }
  return map;
}

function parseParamDeclarationLine(rawLine: string): ParsedParamDeclSpec | null {
  const clean = stripTrailingLineComment(rawLine.trim());
  const m = /^param\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/i.exec(clean);
  if (!m) return null;
  const name = m[1]!;
  const rhsRaw = m[2]!;
  let quote: string | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  let kvStart = -1;
  for (let i = 0; i < rhsRaw.length; i++) {
    const ch = rhsRaw[i]!;
    if (quote !== null) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (parenDepth === 0 && bracketDepth === 0 && i > 0 && /\s/.test(rhsRaw[i - 1]!)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*\s*=(?!=)/.test(rhsRaw.slice(i))) {
        kvStart = i;
        break;
      }
    }
  }
  let preKv = (kvStart >= 0 ? rhsRaw.slice(0, kvStart) : rhsRaw).trim();
  let kvRaw = kvStart >= 0 ? rhsRaw.slice(kvStart).trim() : '';
  let rangeRaw: readonly [string, string] | undefined;
  const fromPre = trySplitTrailingParamRange(preKv);
  if (fromPre.rangeRaw) {
    preKv = fromPre.rest;
    rangeRaw = fromPre.rangeRaw;
  } else if (kvRaw) {
    const fromKv = trySplitTrailingParamRange(kvRaw);
    if (fromKv.rangeRaw) {
      kvRaw = fromKv.rest;
      rangeRaw = fromKv.rangeRaw;
    }
  }
  return {
    name,
    exprStr: preKv,
    ...(rangeRaw ? { rangeRaw } : {}),
    kvMap: tokenizeParamKvPairs(kvRaw),
  };
}

function isDimCompatible(
  incomingDim: 'length' | 'angle' | 'scalar' | undefined,
  candidateDim: 'length' | 'angle' | 'scalar' | undefined,
): boolean {
  if (!incomingDim || !candidateDim || incomingDim === 'scalar' || candidateDim === 'scalar') {
    return true;
  }
  return incomingDim === candidateDim;
}

function dimOfParamTypeToken(rawKvToken: string): 'length' | 'angle' | 'scalar' | undefined {
  const eqIdx = rawKvToken.indexOf('=');
  if (eqIdx < 0) return undefined;
  const val = rawKvToken.slice(eqIdx + 1).replace(/^["']|["']$/g, '').trim().toLowerCase();
  if (val === 'length') return 'length';
  if (val === 'angle') return 'angle';
  if (val === 'count' || val === 'ratio') return 'scalar';
  return undefined;
}

function dimOfParamUnitToken(rawKvToken: string): 'length' | 'angle' | undefined {
  const eqIdx = rawKvToken.indexOf('=');
  if (eqIdx < 0) return undefined;
  const val = rawKvToken.slice(eqIdx + 1).replace(/^["']|["']$/g, '').trim().toLowerCase();
  if (val in PARAM_LENGTH_UNIT_TO_MM) return 'length';
  if (val in PARAM_ANGLE_UNIT_TO_DEG) return 'angle';
  return undefined;
}

function mergeExistingParamMetadata(
  existingEntry: TopLevelEntry,
  incomingEntry: TopLevelEntry,
): TopLevelEntry {
  const prevSpec = parseParamDeclarationLine(existingEntry.raw);
  const nextSpec = parseParamDeclarationLine(incomingEntry.raw);
  if (!prevSpec || !nextSpec) return incomingEntry;

  const nextAtom = parseSimpleParamScalarAtom(nextSpec.exprStr);
  let mergedRange = nextSpec.rangeRaw;
  if (!mergedRange && prevSpec.rangeRaw) {
    const minAtom = parseSimpleParamScalarAtom(prevSpec.rangeRaw[0]);
    const maxAtom = parseSimpleParamScalarAtom(prevSpec.rangeRaw[1]);
    const dimsOk =
      isDimCompatible(nextAtom?.dim, minAtom?.dim)
      && isDimCompatible(nextAtom?.dim, maxAtom?.dim);
    const inBounds =
      !nextAtom
      || !minAtom
      || !maxAtom
      || (nextAtom.value >= minAtom.value - 1e-9 && nextAtom.value <= maxAtom.value + 1e-9);
    if (dimsOk && inBounds) {
      mergedRange = prevSpec.rangeRaw;
    }
  }

  const mergedKvTokens: string[] = [];
  for (const key of ['type', 'unit', 'label'] as const) {
    const incomingToken = nextSpec.kvMap.get(key);
    if (incomingToken) {
      mergedKvTokens.push(incomingToken);
      continue;
    }
    const prevToken = prevSpec.kvMap.get(key);
    if (!prevToken) continue;
    if (key === 'type') {
      const prevTypeDim = dimOfParamTypeToken(prevToken);
      if (nextAtom && nextAtom.dim !== 'scalar' && prevTypeDim && prevTypeDim !== nextAtom.dim) {
        continue;
      }
    } else if (key === 'unit') {
      const prevUnitDim = dimOfParamUnitToken(prevToken);
      if (!isDimCompatible(nextAtom?.dim, prevUnitDim)) {
        continue;
      }
    }
    mergedKvTokens.push(prevToken);
  }
  for (const [key, tok] of nextSpec.kvMap.entries()) {
    if (key !== 'type' && key !== 'unit' && key !== 'label') {
      mergedKvTokens.push(tok);
    }
  }

  const parts = [`param ${nextSpec.name} = ${nextSpec.exprStr}`];
  if (mergedRange) {
    parts.push(`[${mergedRange[0]}..${mergedRange[1]}]`);
  }
  if (mergedKvTokens.length > 0) {
    parts.push(...mergedKvTokens);
  }
  return {
    ...incomingEntry,
    raw: parts.join(' '),
  };
}

/**
 * Surgically applies a ```` ```barocad-patch ```` delta block onto `baseSource` and returns
 * structured diagnostics (`source`, `appliedCount`, `warnings`, `skippedLines`) so unrecognized
 * statements, typos, empty blocks, scalar `param`/`let` collisions, or ambiguous unaliased
 * placements are never silently dropped without diagnostics.
 */
export function applyBarocadPatchWithDiagnostics(
  baseSource: string,
  patchBlock: string,
): BarocadPatchResult {
  const parsed = parsePatchOperations(patchBlock);
  const warnings = [...parsed.warnings];
  const skippedLines = [...parsed.skippedLines];

  if (parsed.ops.length === 0) {
    return {
      source: baseSource,
      appliedCount: 0,
      warnings,
      skippedLines,
    };
  }

  const entries = parseBaseSourceEntries(baseSource);
  const newlyInsertedEntries = new WeakSet<TopLevelEntry>();
  let appliedCount = 0;

  for (const op of parsed.ops) {
    if (op.type === 'delete') {
      const removed = executeDeleteOperation(entries, op.del, warnings);
      if (removed > 0) {
        appliedCount++;
      }
      continue;
    }

    const incoming = op.entry;

    if (incoming.kind === 'check') {
      const checkIdx = findMatchingCheckIndex(entries, incoming);
      if (checkIdx >= 0) {
        entries[checkIdx] = incoming;
      } else {
        const idx = findInsertionIndex(entries, 'check');
        entries.splice(idx, 0, incoming);
        newlyInsertedEntries.add(incoming);
      }
      appliedCount++;
      continue;
    }

    if (incoming.kind === 'param' || incoming.kind === 'let' || incoming.kind === 'fn') {
      const scalarIdx = entries.findIndex(
        e =>
          (e.kind === 'param' || e.kind === 'let' || e.kind === 'fn')
          && e.id === incoming.id,
      );
      if (scalarIdx >= 0) {
        const existingEntry = entries[scalarIdx]!;
        const prevKind = existingEntry.kind;
        entries[scalarIdx] =
          prevKind === 'param' && incoming.kind === 'param'
            ? mergeExistingParamMetadata(existingEntry, incoming)
            : incoming;
        if (prevKind !== incoming.kind) {
          warnings.push(
            `Replaced existing "${prevKind} ${incoming.id}" with "${incoming.kind} ${incoming.id}" (shared scalar identifier namespace).`,
          );
        }
      } else {
        const idx = findInsertionIndex(entries, incoming.kind);
        entries.splice(idx, 0, incoming);
        newlyInsertedEntries.add(incoming);
      }
      appliedCount++;
      continue;
    }

    if (incoming.kind === 'place') {
      const normIncoming = normalizeSingleStatement(incoming.raw);
      const exactIdx = entries.findIndex(
        e => e.kind === 'place' && normalizeSingleStatement(e.raw) === normIncoming,
      );
      if (exactIdx >= 0) {
        entries[exactIdx] = incoming;
        appliedCount++;
        continue;
      }
      if (incoming.placeAlias !== null && incoming.placeAlias !== undefined) {
        const aliasIdx = entries.findIndex(
          e => e.kind === 'place' && e.placeAlias === incoming.placeAlias,
        );
        if (aliasIdx >= 0) {
          entries[aliasIdx] = incoming;
        } else {
          const idx = findInsertionIndex(entries, 'place');
          entries.splice(idx, 0, incoming);
          newlyInsertedEntries.add(incoming);
        }
        appliedCount++;
        continue;
      }
      const unaliasedBaseMatches: number[] = [];
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        if (
          e.kind === 'place'
          && e.placeAlias === null
          && e.placeTarget === incoming.placeTarget
          && !newlyInsertedEntries.has(e)
        ) {
          unaliasedBaseMatches.push(i);
        }
      }
      if (unaliasedBaseMatches.length === 1) {
        entries[unaliasedBaseMatches[0]!] = incoming;
        appliedCount++;
      } else if (unaliasedBaseMatches.length > 1) {
        skippedLines.push(incoming.raw.trim());
        warnings.push(
          `Ambiguous unaliased "place ${incoming.placeTarget}" (${unaliasedBaseMatches.length} existing unaliased placements); skipped to prevent duplicate accumulation — use "place ${incoming.placeTarget} as <alias>".`,
        );
      } else {
        const idx = findInsertionIndex(entries, 'place');
        entries.splice(idx, 0, incoming);
        newlyInsertedEntries.add(incoming);
        appliedCount++;
      }
      continue;
    }

    if (incoming.kind === 'repeat') {
      const normIncomingBlock = normalizeBlockStatement(incoming.raw);
      const exactBlockIdx = entries.findIndex(
        e => e.kind === 'repeat' && normalizeBlockStatement(e.raw) === normIncomingBlock,
      );
      if (exactBlockIdx >= 0) {
        entries[exactBlockIdx] = incoming;
        appliedCount++;
        continue;
      }
      if (incoming.repeatAliasKey) {
        const aliasIdx = entries.findIndex(
          e => e.kind === 'repeat' && e.repeatAliasKey === incoming.repeatAliasKey,
        );
        if (aliasIdx >= 0) {
          entries[aliasIdx] = incoming;
        } else {
          const idx = findInsertionIndex(entries, 'repeat');
          entries.splice(idx, 0, incoming);
          newlyInsertedEntries.add(incoming);
        }
        appliedCount++;
        continue;
      }

      const incomingTargetsKey = (incoming.repeatTargets ?? []).join(',');
      const baseUnaliasedRepeats: number[] = [];
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        if (e.kind === 'repeat' && !e.repeatAliasKey && !newlyInsertedEntries.has(e)) {
          baseUnaliasedRepeats.push(i);
        }
      }
      const exactHeaderMatches = baseUnaliasedRepeats.filter(idx => {
        const e = entries[idx]!;
        const sameHeader = e.repeatHeaderNorm === incoming.repeatHeaderNorm;
        const sameTargets =
          incomingTargetsKey.length === 0
          || (e.repeatTargets ?? []).join(',') === incomingTargetsKey;
        return sameHeader && sameTargets;
      });
      const sameSigMatches =
        incomingTargetsKey.length > 0
          ? baseUnaliasedRepeats.filter(
              idx => entries[idx]!.repeatSignature === incoming.repeatSignature,
            )
          : [];
      const sameTargetMatches =
        incomingTargetsKey.length > 0
          ? baseUnaliasedRepeats.filter(
              idx => (entries[idx]!.repeatTargets ?? []).join(',') === incomingTargetsKey,
            )
          : [];

      if (exactHeaderMatches.length === 1) {
        entries[exactHeaderMatches[0]!] = incoming;
        appliedCount++;
      } else if (exactHeaderMatches.length === 0 && sameSigMatches.length === 1) {
        entries[sameSigMatches[0]!] = incoming;
        appliedCount++;
      } else if (
        exactHeaderMatches.length === 0
        && sameSigMatches.length === 0
        && sameTargetMatches.length === 1
      ) {
        entries[sameTargetMatches[0]!] = incoming;
        appliedCount++;
      } else if (
        exactHeaderMatches.length > 1
        || sameSigMatches.length > 1
        || sameTargetMatches.length > 1
      ) {
        const headerLine = incoming.raw.split('\n')[0]!.trim();
        skippedLines.push(headerLine);
        warnings.push(
          `Ambiguous unaliased "repeat" block targeting "${incomingTargetsKey || incoming.repeatHeaderNorm}" (multiple matching repeat blocks exist); skipped to prevent duplicate accumulation — add "as <alias>" to inner place.`,
        );
      } else {
        const idx = findInsertionIndex(entries, 'repeat');
        entries.splice(idx, 0, incoming);
        newlyInsertedEntries.add(incoming);
        appliedCount++;
      }
      continue;
    }

    if (incoming.kind === 'modifier') {
      const normIncoming = normalizeSingleStatement(incoming.raw);
      const exactModIdx = entries.findIndex(
        e => e.kind === 'modifier' && normalizeSingleStatement(e.raw) === normIncoming,
      );
      if (exactModIdx >= 0) {
        entries[exactModIdx] = incoming;
        appliedCount++;
        continue;
      }
      const sameModIndices: number[] = [];
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        if (e.kind === 'modifier' && e.id === incoming.id && !newlyInsertedEntries.has(e)) {
          sameModIndices.push(i);
        }
      }
      if (sameModIndices.length === 1) {
        entries[sameModIndices[0]!] = incoming;
      } else {
        const idx = findModifierInsertionIndex(entries, incoming.modifierTarget);
        entries.splice(idx, 0, incoming);
        newlyInsertedEntries.add(incoming);
      }
      appliedCount++;
      continue;
    }

    if (incoming.id !== null) {
      const isNamedObject =
        incoming.kind === 'part'
        || incoming.kind === 'subassembly'
        || incoming.kind === 'geometry';
      const existingIdx = entries.findIndex(e => {
        if (e.id !== incoming.id) return false;
        if (isNamedObject) {
          return e.kind === 'part' || e.kind === 'subassembly' || e.kind === 'geometry';
        }
        return e.kind === incoming.kind;
      });
      if (existingIdx >= 0) {
        entries[existingIdx] = incoming;
        appliedCount++;
        continue;
      }
    }

    const insertAt = findInsertionIndex(entries, incoming.kind);
    entries.splice(insertAt, 0, incoming);
    newlyInsertedEntries.add(incoming);
    appliedCount++;
  }

  return {
    source: appliedCount > 0 ? serializeEntries(entries) : baseSource,
    appliedCount,
    warnings,
    skippedLines,
  };
}

/**
 * Summarizes applied incremental patch operations (updated/added vs delete declarations)
 * for compact display on assistant BaroCAD cards.
 */
export function summarizeBarocadPatchOperations(
  patchBlock: string,
  result: Pick<BarocadPatchResult, 'appliedCount' | 'warnings'>,
): {
  readonly appliedCount: number;
  readonly addedOrUpdatedCount: number;
  readonly removedCount: number;
  readonly warningCount: number;
  readonly changedNames: readonly string[];
} {
  const { ops } = parsePatchOperations(patchBlock);
  let removedCount = 0;
  let addedOrUpdatedCount = 0;
  const changedNames: string[] = [];
  const seen = new Set<string>();
  const pushName = (raw: string | null | undefined) => {
    const clean = raw?.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    changedNames.push(clean);
  };
  for (const op of ops) {
    if (op.type === 'delete') {
      removedCount += 1;
      if (op.del.kind === 'named') pushName(op.del.targetId);
      else if (op.del.kind === 'place') pushName(op.del.targetOrAlias);
      else if (op.del.kind === 'render') pushName('render');
      else if (op.del.kind === 'repeat') pushName(op.del.query || 'repeat');
    } else {
      addedOrUpdatedCount += 1;
      pushName(op.entry.modifierAlias ?? op.entry.modifierTarget ?? op.entry.id ?? op.entry.kind);
    }
  }
  return {
    appliedCount: result.appliedCount,
    addedOrUpdatedCount,
    removedCount,
    warningCount: result.warnings.length,
    changedNames,
  };
}

/**
 * Surgically applies a ```` ```barocad-patch ```` delta block onto `baseSource` and returns
 * the updated `.barocad` source string (preserving `baseSource` when `appliedCount === 0`).
 * Use {@link applyBarocadPatchWithDiagnostics} when caller needs `warnings` and `skippedLines`.
 */
export function applyBarocadPatch(baseSource: string, patchBlock: string): string {
  return applyBarocadPatchWithDiagnostics(baseSource, patchBlock).source;
}
