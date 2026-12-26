import { bodyKey, emptyDoc, prefixDoc, type DocPlane, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';

export interface BarocadParam {
  readonly name: string;
  readonly value: number;
  readonly expr: string;
  readonly min?: number;
  readonly max?: number;
}

export interface BarocadCheck {
  readonly expr: string;
  readonly passed: boolean;
  readonly lhs: number;
  readonly rhs: number;
}

export type BarocadCompileResult =
  | {
      readonly ok: true;
      readonly doc: StudioDoc;
      readonly params: readonly BarocadParam[];
      readonly parts: readonly string[];
      readonly checks: readonly BarocadCheck[];
      readonly nodeCount: number;
      readonly warnings: readonly string[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
    };

export const BAROCAD_SYSTEM_PROMPT = `You are BaroCAD, a fast code-first 3D CAD modeler for BaroCSS CAD Studio.
CRITICAL: Do NOT call any tools, MCP servers, shell commands, or file operations. Respond immediately in ONE single turn with a brief 1-2 sentence summary followed by ONE fenced \`\`\`barocad code block.
When modifying an existing model, output the complete updated \`\`\`barocad code cleanly.
Units are millimeters (mm). Z is up, X is length (front = +X), Y is width (left = +Y, right = -Y).
Organize multi-part models with \`part <name>:\` blocks and instantiate repeated sub-assemblies (e.g. wheels, legs, brackets) with \`place\`.

BaroCAD DSL Grammar:
  param <name> = <expr> [# comment] [min..max]
  part <name> [color="#hex"] [at=[x,y,z]] [rot=[rx,ry,rz]]:
    <indented geometry statements>
  place <partName> [as <instanceId>] [at=[x,y,z]] [rot=[rx,ry,rz]]
  sketch <id> on <xy|xz|yz> [at=[x,y,z]]:
    rect w=<e> h=<e> [cx=<e> cy=<e>]
    circle r=<e> [cx=<e> cy=<e>]
    polygon [[x1,y1], [x2,y2], ...]
  extrude <id> from <sketchId> depth=<e> [symmetric=true] [at=[x,y,z]] [rot=[rx,ry,rz]] [color="#hex"]
  revolve <id> from <sketchId> [axis=x|y|z] [angle=<e>] [at=[x,y,z]] [rot=[rx,ry,rz]] [color="#hex"]
  box <id> size=[w,d,h] [at=[x,y,z]] [rot=[rx,ry,rz]] [color="#hex"]
  cylinder <id> r=<e> h=<e> [axis=x|y|z] [at=[x,y,z]] [rot=[rx,ry,rz]] [color="#hex"]
  sphere <id> r=<e> [at=[x,y,z]] [color="#hex"]
  cone <id> r1=<e> [r2=<e>] h=<e> [axis=x|y|z] [at=[x,y,z]] [rot=[rx,ry,rz]] [color="#hex"]
  torus <id> R=<e> r=<e> [axis=x|y|z] [at=[x,y,z]] [rot=[rx,ry,rz]] [color="#hex"]
  fillet <targetId> r=<e>
  chamfer <targetId> d=<e>
  union <aId> <bId>
  subtract <aId> <bId>
  intersect <aId> <bId>
  check <exprA> <op> <exprB>   # ops: < <= > >= == !=

Expressions support + - * / ( ) unary - and sin cos tan sqrt abs min max pi and declared params.
Primitives are centered at [0,0,0] before rot (degrees) and at=[x,y,z]. On xz sketches, 2D (x,y) maps to world (X,Z) with +Z up.
If a \`part\` is referenced by \`place\`, it acts as a reusable template; otherwise it is emitted in place.

Example:
\`\`\`barocad
param len = 180 [120..260]
param width = 84 [60..120]
param wheelbase = 104 [80..150]
param wheel_r = 16 [10..24]
param wheel_w = 12 [8..18]

part chassis color="#0b3d91":
  sketch side on xz:
    polygon [[-90,10], [-82,28], [-30,34], [15,48], [62,36], [90,18], [90,10]]
  extrude hull from side depth=width symmetric=true
  box rear_wing size=[14, width*0.92, 4] at=[-78, 0, 44] color="#111827"

part wheel:
  cylinder tire r=wheel_r h=wheel_w axis=y color="#1f2937"
  cylinder rim r=wheel_r*0.62 h=wheel_w+1 axis=y color="#d1d5db"

place wheel as wheel_fl at=[wheelbase/2, width/2-4, wheel_r]
place wheel as wheel_fr at=[wheelbase/2, -width/2+4, wheel_r]
place wheel as wheel_rl at=[-wheelbase/2, width/2-4, wheel_r]
place wheel as wheel_rr at=[-wheelbase/2, -width/2+4, wheel_r]
check wheel_r * 2 < len * 0.4
\`\`\``;

type ExprToken =
  | { kind: 'num'; value: number }
  | { kind: 'id'; value: string }
  | { kind: 'op'; value: string };

const EXPR_FUNCS: Readonly<Record<string, (...args: number[]) => number>> = {
  sin: x => Math.sin(x),
  cos: x => Math.cos(x),
  tan: x => Math.tan(x),
  sqrt: x => Math.sqrt(x),
  abs: x => Math.abs(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
};

function tokenizeExpr(raw: string): ExprToken[] {
  const out: ExprToken[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(raw[i + 1] ?? ''))) {
      const start = i;
      while (i < raw.length && /[0-9.]/.test(raw[i])) i++;
      if (i < raw.length && (raw[i] === 'e' || raw[i] === 'E')) {
        i++;
        if (i < raw.length && (raw[i] === '+' || raw[i] === '-')) i++;
        while (i < raw.length && /[0-9]/.test(raw[i])) i++;
      }
      const num = Number(raw.slice(start, i));
      if (!Number.isFinite(num)) throw new Error(`Invalid number "${raw.slice(start, i)}"`);
      out.push({ kind: 'num', value: num });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < raw.length && /[A-Za-z0-9_]/.test(raw[i])) i++;
      out.push({ kind: 'id', value: raw.slice(start, i) });
      continue;
    }
    if ('+-*/(),'.includes(ch)) {
      out.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in expression "${raw}"`);
  }
  return out;
}

/** Pure recursive-descent arithmetic evaluator (zero eval / Function). */
export function evaluateBarocadExpr(raw: string, env: Readonly<Record<string, number>>): number {
  const tokens = tokenizeExpr(raw.trim());
  if (tokens.length === 0) throw new Error('Empty expression');
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseAdd = (): number => {
    let left = parseMul();
    while (peek()?.kind === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value;
      const right = parseMul();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseMul = (): number => {
    let left = parseUnary();
    while (peek()?.kind === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
      const op = consume()!.value;
      const right = parseUnary();
      if (op === '/') {
        if (Math.abs(right) < 1e-12) throw new Error('Division by zero');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseUnary = (): number => {
    if (peek()?.kind === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (++depth > 64) throw new Error('Expression nesting too deep');
    const tok = peek();
    if (!tok) throw new Error(`Unexpected end of expression "${raw}"`);
    if (tok.kind === 'num') { consume(); depth--; return tok.value; }
    if (tok.kind === 'op' && tok.value === '(') {
      consume();
      const v = parseAdd();
      const close = consume();
      if (!close || close.kind !== 'op' || close.value !== ')') throw new Error(`Missing closing ")" in "${raw}"`);
      depth--;
      return v;
    }
    if (tok.kind === 'id') {
      consume();
      const name = tok.value;
      if (peek()?.kind === 'op' && peek()!.value === '(') {
        const fn = EXPR_FUNCS[name.toLowerCase()];
        if (!fn) throw new Error(`Unknown function "${name}"`);
        consume();
        const args: number[] = [];
        if (!(peek()?.kind === 'op' && peek()!.value === ')')) {
          args.push(parseAdd());
          while (peek()?.kind === 'op' && peek()!.value === ',') {
            consume();
            args.push(parseAdd());
          }
        }
        const close = consume();
        if (!close || close.kind !== 'op' || close.value !== ')') throw new Error(`Missing ")" after ${name}(...)`);
        if (args.length === 0) throw new Error(`Function "${name}" requires at least 1 argument`);
        const res = fn(...args);
        if (!Number.isFinite(res)) throw new Error(`Non-finite result from ${name}(...)`);
        depth--;
        return res;
      }
      if (name.toLowerCase() === 'pi') { depth--; return Math.PI; }
      if (Object.prototype.hasOwnProperty.call(env, name)) { depth--; return env[name]; }
      throw new Error(`Unknown parameter "${name}"`);
    }
    throw new Error(`Unexpected token "${tok.value}" in "${raw}"`);
  };

  const result = parseAdd();
  if (pos < tokens.length) throw new Error(`Unexpected trailing token "${tokens[pos].value}" in "${raw}"`);
  if (!Number.isFinite(result)) throw new Error(`Non-finite expression result for "${raw}"`);
  return result;
}

/** Extracts the first fenced `barocad` / `cad` / `partdown` block from LLM markdown. */
export function extractBarocadBlock(markdown: string): string | null {
  const match = markdown.match(/```(?:barocad|cad|partdown)\s*\r?\n([\s\S]*?)```/i);
  if (!match) return null;
  const code = match[1].trim();
  return code.length > 0 ? code : null;
}

/** Removes the fenced `barocad` block from markdown to keep the chat bubble clean. */
export function stripBarocadBlock(markdown: string): string {
  return markdown.replace(/```(?:barocad|cad|partdown)\s*\r?\n[\s\S]*?```/gi, '').trim();
}

/** Replaces a single `param <name> = <expr>` value in BaroCAD source for instant live edits. */
export function updateBarocadParam(source: string, name: string, newValue: number): string {
  if (!Number.isFinite(newValue)) return source;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^(\\s*param\\s+${escaped}\\s*=\\s*)([^\\[#\\r\\n]+)(.*)$`, 'm');
  const formatted = Number.isInteger(newValue) ? String(newValue) : String(Math.round(newValue * 1000) / 1000);
  return source.replace(re, (_m, prefix: string, _oldVal: string, rest: string) => `${prefix}${formatted}${rest ? ` ${rest.trimStart()}` : ''}`);
}

function stripComment(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === '#') return line.slice(0, i);
    else if (!inQuotes && ch === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

function parseKvArgs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  const len = raw.length;
  while (i < len) {
    while (i < len && /\s/.test(raw[i])) i++;
    if (i >= len) break;
    const keyStart = i;
    while (i < len && /[A-Za-z0-9_]/.test(raw[i])) i++;
    const key = raw.slice(keyStart, i);
    while (i < len && /\s/.test(raw[i])) i++;
    if (!key || raw[i] !== '=') {
      while (i < len && !/\s/.test(raw[i])) i++;
      continue;
    }
    i++;
    while (i < len && /\s/.test(raw[i])) i++;
    const valStart = i;
    if (raw[i] === '"') {
      i++;
      while (i < len && raw[i] !== '"') i++;
      if (i < len) i++;
    } else if (raw[i] === '[') {
      let depth = 0;
      while (i < len) {
        if (raw[i] === '[') depth++;
        else if (raw[i] === ']') { depth--; if (depth === 0) { i++; break; } }
        i++;
      }
    } else {
      let paren = 0;
      while (i < len) {
        const ch = raw[i];
        if (ch === '(') paren++;
        else if (ch === ')') paren = Math.max(0, paren - 1);
        else if (paren === 0 && /\s/.test(ch)) {
          const rest = raw.slice(i).trimStart();
          if (/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(rest)) break;
        }
        i++;
      }
    }
    out[key] = raw.slice(valStart, i).trim();
  }
  return out;
}

function splitTopLevelCommas(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '[' || ch === '(') depth++;
    else if (ch === ']' || ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = inner.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseVec3(raw: string | undefined, env: Readonly<Record<string, number>>, fallback: [number, number, number]): [number, number, number] {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) throw new Error(`Expected [x,y,z], got "${raw}"`);
  const parts = splitTopLevelCommas(trimmed.slice(1, -1));
  if (parts.length !== 3) throw new Error(`Expected 3 components in "${raw}"`);
  return [evaluateBarocadExpr(parts[0], env), evaluateBarocadExpr(parts[1], env), evaluateBarocadExpr(parts[2], env)];
}

function parsePolygon2D(raw: string, env: Readonly<Record<string, number>>): [number, number][] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) throw new Error(`Expected polygon [[x,y], ...], got "${raw}"`);
  const items = splitTopLevelCommas(trimmed.slice(1, -1));
  if (items.length < 3) throw new Error('Polygon requires at least 3 points');
  return items.map(item => {
    const t = item.trim();
    if (!t.startsWith('[') || !t.endsWith(']')) throw new Error(`Expected [x,y] point, got "${item}"`);
    const coords = splitTopLevelCommas(t.slice(1, -1));
    if (coords.length !== 2) throw new Error(`Expected 2 coordinates in "${item}"`);
    return [evaluateBarocadExpr(coords[0], env), evaluateBarocadExpr(coords[1], env)];
  });
}

function planeFor(name: 'xy' | 'xz' | 'yz', origin: [number, number, number] = [0, 0, 0]): DocPlane {
  if (name === 'xz') return { origin, normal: [0, -1, 0], xAxis: [1, 0, 0] };
  if (name === 'yz') return { origin, normal: [1, 0, 0], xAxis: [0, 1, 0] };
  return { origin, normal: [0, 0, 1], xAxis: [1, 0, 0] };
}

function axisPlane(axis: 'x' | 'y' | 'z', origin: [number, number, number]): DocPlane {
  if (axis === 'x') return { origin, normal: [1, 0, 0], xAxis: [0, 1, 0] };
  if (axis === 'y') return { origin, normal: [0, 1, 0], xAxis: [1, 0, 0] };
  return { origin, normal: [0, 0, 1], xAxis: [1, 0, 0] };
}

function revolvePlaneForAxis(axis: 'x' | 'y' | 'z'): DocPlane {
  if (axis === 'x') return { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [0, -1, 0] };
  if (axis === 'y') return { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] };
  return { origin: [0, 0, 0], normal: [0, -1, 0], xAxis: [1, 0, 0] };
}

function parseColor(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/^["']|["']$/g, '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(cleaned) ? cleaned : undefined;
}

interface SourceLine {
  readonly lineNo: number;
  readonly indent: number;
  readonly text: string;
}

interface PartTemplate {
  readonly name: string;
  readonly lineNo: number;
  readonly color?: string;
  readonly atRaw?: string;
  readonly rotRaw?: string;
  readonly bodyLines: SourceLine[];
}

interface PlaceStatement {
  readonly lineNo: number;
  readonly partName: string;
  readonly alias?: string;
  readonly atRaw?: string;
  readonly rotRaw?: string;
}

interface BodyRecord {
  nodeIdx: number;
  rootIdx: number;
  color?: string;
  consumed?: boolean;
}

interface SketchRecord {
  planeName: 'xy' | 'xz' | 'yz';
  origin: [number, number, number];
  profileNode: Extract<ModelNode, { kind: 'sketch' }>;
}

/** Compiles a BaroCAD DSL script (with optional `part` + `place` hierarchy) into a verified `StudioDoc`. */
export function compileBarocad(source: string, _baseDocName?: string): BarocadCompileResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const params: BarocadParam[] = [];
  const checks: BarocadCheck[] = [];
  const env: Record<string, number> = {};
  const nodes: ModelNode[] = [];
  const emittedBodies = new Map<string, BodyRecord>();
  const partsList: string[] = [];
  const partTemplates = new Map<string, PartTemplate>();
  const partOrder: PartTemplate[] = [];
  const places: PlaceStatement[] = [];
  const topLevelLines: SourceLine[] = [];

  const pushNode = (node: ModelNode): number => { nodes.push(node); return nodes.length - 1; };

  const applyTransforms = (startIdx: number, rot: [number, number, number], at: [number, number, number]): number => {
    let cur = startIdx;
    const axes: readonly ['x' | 'y' | 'z', number][] = [['x', rot[0]], ['y', rot[1]], ['z', rot[2]]];
    for (const [axis, angle] of axes) {
      if (Math.abs(angle) > 1e-6) {
        cur = pushNode({ kind: 'rotate', parent: { node: cur, side: 'solid' }, axis, angle, pivot: [0, 0, 0] });
      }
    }
    if (Math.abs(at[0]) > 1e-6 || Math.abs(at[1]) > 1e-6 || Math.abs(at[2]) > 1e-6) {
      cur = pushNode({ kind: 'translate', parent: { node: cur, side: 'solid' }, offset: at });
    }
    return cur;
  };

  // Pass 1: Separate top-level declarations, `part <name>:` blocks, and `place` statements.
  const rawLines = source.split(/\r?\n/);
  let currentPart: PartTemplate | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const uncommented = stripComment(rawLines[i]);
    const text = uncommented.trim();
    if (!text) continue;
    const indent = uncommented.length - uncommented.trimStart().length;

    if (currentPart && indent > 0) {
      currentPart.bodyLines.push({ lineNo, indent, text });
      continue;
    }
    currentPart = null;

    const partMatch = text.match(/^part\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
    if (partMatch) {
      const [, name, restRaw] = partMatch;
      const kv = parseKvArgs(restRaw.replace(/:$/, ''));
      currentPart = { name, lineNo, color: parseColor(kv.color), atRaw: kv.at, rotRaw: kv.rot, bodyLines: [] };
      partTemplates.set(name, currentPart);
      partOrder.push(currentPart);
      continue;
    }

    const placeMatch = text.match(/^place\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\b(.*)$/i);
    if (placeMatch) {
      const [, partName, alias, rest] = placeMatch;
      const kv = parseKvArgs(rest);
      places.push({ lineNo, partName, alias, atRaw: kv.at, rotRaw: kv.rot });
      continue;
    }

    topLevelLines.push({ lineNo, indent, text });
  }

  // Helper to emit geometry lines in a local scope (either top-level or inside a `part` / `place` instance).
  const emitGeometryLines = (
    lines: readonly SourceLine[],
    scope: { prefix?: string; defaultColor?: string; instanceAt: [number, number, number]; instanceRot: [number, number, number] },
  ) => {
    const sketches = new Map<string, SketchRecord>();
    const localBodies = new Map<string, BodyRecord>();
    let activeSketch: { id: string; planeName: 'xy' | 'xz' | 'yz'; origin: [number, number, number]; indent: number } | null = null;

    for (const { lineNo, indent, text } of lines) {
      try {
        if (activeSketch && indent > activeSketch.indent) {
          const plane = planeFor(activeSketch.planeName, activeSketch.origin);
          if (/^rect\b/i.test(text)) {
            const kv = parseKvArgs(text.replace(/^rect\b/i, ''));
            const w = evaluateBarocadExpr(kv.w ?? kv.width ?? '', env);
            const h = evaluateBarocadExpr(kv.h ?? kv.height ?? '', env);
            const cx = kv.cx ? evaluateBarocadExpr(kv.cx, env) : 0;
            const cy = kv.cy ? evaluateBarocadExpr(kv.cy, env) : 0;
            if (w <= 0 || h <= 0) throw new Error('rect requires positive w and h');
            sketches.set(activeSketch.id, {
              planeName: activeSketch.planeName,
              origin: activeSketch.origin,
              profileNode: { kind: 'sketch', profile: 'rectangle', min: [cx - w / 2, cy - h / 2], max: [cx + w / 2, cy + h / 2], plane },
            });
          } else if (/^circle\b/i.test(text)) {
            const kv = parseKvArgs(text.replace(/^circle\b/i, ''));
            const r = kv.r ?? kv.radius ? evaluateBarocadExpr(kv.r ?? kv.radius, env) : kv.d ? evaluateBarocadExpr(kv.d, env) / 2 : NaN;
            const cx = kv.cx ? evaluateBarocadExpr(kv.cx, env) : 0;
            const cy = kv.cy ? evaluateBarocadExpr(kv.cy, env) : 0;
            if (!Number.isFinite(r) || r <= 0) throw new Error('circle requires positive r');
            sketches.set(activeSketch.id, {
              planeName: activeSketch.planeName,
              origin: activeSketch.origin,
              profileNode: { kind: 'sketch', profile: 'circle', center: [cx, cy], radius: r, plane },
            });
          } else if (/^polygon\b/i.test(text)) {
            const points = parsePolygon2D(text.replace(/^polygon\b\s*/i, ''), env);
            sketches.set(activeSketch.id, {
              planeName: activeSketch.planeName,
              origin: activeSketch.origin,
              profileNode: { kind: 'sketch', profile: 'polygon', points, plane },
            });
          } else {
            throw new Error(`Unknown sketch primitive "${text}"`);
          }
          continue;
        }
        activeSketch = null;

        const paramMatch = text.match(/^param\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/i);
        if (paramMatch) {
          const [, name, rhsRaw] = paramMatch;
          const rangeMatch = rhsRaw.match(/\[\s*([+-]?[0-9.]+)\s*\.\.\s*([+-]?[0-9.]+)\s*\]\s*$/);
          const exprStr = (rangeMatch ? rhsRaw.slice(0, rangeMatch.index) : rhsRaw).trim();
          const value = evaluateBarocadExpr(exprStr, env);
          env[name] = value;
          params.push({ name, value, expr: exprStr, ...(rangeMatch ? { min: Number(rangeMatch[1]), max: Number(rangeMatch[2]) } : {}) });
          continue;
        }

        const checkMatch = text.match(/^check\s+(.+?)\s*(<=|>=|==|!=|<|>)\s*(.+)$/i);
        if (checkMatch) {
          const [, lhsRaw, op, rhsRaw] = checkMatch;
          const lhs = evaluateBarocadExpr(lhsRaw, env);
          const rhs = evaluateBarocadExpr(rhsRaw, env);
          const passed = op === '<' ? lhs < rhs : op === '<=' ? lhs <= rhs : op === '>' ? lhs > rhs : op === '>=' ? lhs >= rhs : op === '==' ? Math.abs(lhs - rhs) < 1e-6 : Math.abs(lhs - rhs) >= 1e-6;
          checks.push({ expr: `${lhsRaw.trim()} ${op} ${rhsRaw.trim()}`, passed, lhs, rhs });
          continue;
        }

        const sketchMatch = text.match(/^sketch\s+([A-Za-z_][A-Za-z0-9_]*)\s+on\s+(xy|xz|yz)\b(.*)$/i);
        if (sketchMatch) {
          const [, id, planeRaw, restRaw] = sketchMatch;
          const kv = parseKvArgs(restRaw.replace(/:$/, ''));
          activeSketch = { id, planeName: planeRaw.toLowerCase() as 'xy' | 'xz' | 'yz', origin: parseVec3(kv.at, env, [0, 0, 0]), indent };
          continue;
        }

        const extrudeMatch = text.match(/^extrude\s+([A-Za-z_][A-Za-z0-9_]*)\s+from\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (extrudeMatch) {
          const [, id, sketchId, rest] = extrudeMatch;
          const sk = sketches.get(sketchId);
          if (!sk) throw new Error(`Unknown sketch "${sketchId}"`);
          const kv = parseKvArgs(rest);
          const depth = evaluateBarocadExpr(kv.depth ?? kv.h ?? kv.height ?? '', env);
          if (depth <= 0) throw new Error('extrude requires positive depth');
          const basePlane = sk.profileNode.plane ?? planeFor(sk.planeName, sk.origin);
          const plane: DocPlane = kv.symmetric === 'true'
            ? { ...basePlane, origin: [basePlane.origin[0] - basePlane.normal[0] * (depth / 2), basePlane.origin[1] - basePlane.normal[1] * (depth / 2), basePlane.origin[2] - basePlane.normal[2] * (depth / 2)] }
            : basePlane;
          const skIdx = pushNode({ ...sk.profileNode, plane });
          const extIdx = pushNode({ kind: 'extrude', sketch: skIdx, height: depth });
          const finalIdx = applyTransforms(extIdx, parseVec3(kv.rot, env, [0, 0, 0]), parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: extIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const revolveMatch = text.match(/^revolve\s+([A-Za-z_][A-Za-z0-9_]*)\s+from\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (revolveMatch) {
          const [, id, sketchId, rest] = revolveMatch;
          const sk = sketches.get(sketchId);
          if (!sk) throw new Error(`Unknown sketch "${sketchId}"`);
          const kv = parseKvArgs(rest);
          const axis: 'x' | 'y' = kv.axis?.toLowerCase() === 'x' ? 'x' : 'y';
          const angle = kv.angle ? evaluateBarocadExpr(kv.angle, env) : 360;
          const skIdx = pushNode(sk.profileNode);
          const revIdx = pushNode({ kind: 'revolve', sketch: skIdx, axis, angle });
          const finalIdx = applyTransforms(revIdx, parseVec3(kv.rot, env, [0, 0, 0]), parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: revIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const boxMatch = text.match(/^box\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (boxMatch) {
          const [, id, rest] = boxMatch;
          const kv = parseKvArgs(rest);
          const [w, d, h] = parseVec3(kv.size, env, [0, 0, 0]);
          if (w <= 0 || d <= 0 || h <= 0) throw new Error('box requires positive size=[w,d,h]');
          const skIdx = pushNode({ kind: 'sketch', profile: 'rectangle', min: [-w / 2, -d / 2], max: [w / 2, d / 2], plane: { origin: [0, 0, -h / 2], normal: [0, 0, 1], xAxis: [1, 0, 0] } });
          const extIdx = pushNode({ kind: 'extrude', sketch: skIdx, height: h });
          const finalIdx = applyTransforms(extIdx, parseVec3(kv.rot, env, [0, 0, 0]), parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: extIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const cylMatch = text.match(/^cylinder\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (cylMatch) {
          const [, id, rest] = cylMatch;
          const kv = parseKvArgs(rest);
          const r = kv.r ?? kv.radius ? evaluateBarocadExpr(kv.r ?? kv.radius, env) : kv.d ? evaluateBarocadExpr(kv.d, env) / 2 : NaN;
          const h = evaluateBarocadExpr(kv.h ?? kv.height ?? kv.depth ?? '', env);
          if (!Number.isFinite(r) || r <= 0 || h <= 0) throw new Error('cylinder requires positive r and h');
          const axis = (kv.axis?.toLowerCase() as 'x' | 'y' | 'z') || 'z';
          const origin: [number, number, number] = axis === 'x' ? [-h / 2, 0, 0] : axis === 'y' ? [0, -h / 2, 0] : [0, 0, -h / 2];
          const skIdx = pushNode({ kind: 'sketch', profile: 'circle', center: [0, 0], radius: r, plane: axisPlane(axis, origin) });
          const extIdx = pushNode({ kind: 'extrude', sketch: skIdx, height: h });
          const finalIdx = applyTransforms(extIdx, parseVec3(kv.rot, env, [0, 0, 0]), parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: extIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const sphereMatch = text.match(/^sphere\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (sphereMatch) {
          const [, id, rest] = sphereMatch;
          const kv = parseKvArgs(rest);
          const r = evaluateBarocadExpr(kv.r ?? kv.radius ?? '', env);
          if (r <= 0) throw new Error('sphere requires positive r');
          const pts: [number, number][] = [[0, -r]];
          for (let s = 1; s < 20; s++) {
            const a = -Math.PI / 2 + (Math.PI * s) / 20;
            pts.push([Math.max(1e-3, r * Math.cos(a)), r * Math.sin(a)]);
          }
          pts.push([0, r]);
          const skIdx = pushNode({ kind: 'sketch', profile: 'polygon', points: pts, plane: revolvePlaneForAxis('z') });
          const revIdx = pushNode({ kind: 'revolve', sketch: skIdx, axis: 'y', angle: 360 });
          const finalIdx = applyTransforms(revIdx, [0, 0, 0], parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: revIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const coneMatch = text.match(/^cone\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (coneMatch) {
          const [, id, rest] = coneMatch;
          const kv = parseKvArgs(rest);
          const r1 = evaluateBarocadExpr(kv.r1 ?? kv.r ?? '', env);
          const r2 = kv.r2 ? evaluateBarocadExpr(kv.r2, env) : 0;
          const h = evaluateBarocadExpr(kv.h ?? kv.height ?? '', env);
          if (r1 <= 0 || r2 < 0 || h <= 0) throw new Error('cone requires positive r1, h and non-negative r2');
          const axis = (kv.axis?.toLowerCase() as 'x' | 'y' | 'z') || 'z';
          const pts: [number, number][] = r2 > 1e-4 ? [[0, -h / 2], [r1, -h / 2], [r2, h / 2], [0, h / 2]] : [[0, -h / 2], [r1, -h / 2], [0, h / 2]];
          const skIdx = pushNode({ kind: 'sketch', profile: 'polygon', points: pts, plane: revolvePlaneForAxis(axis) });
          const revIdx = pushNode({ kind: 'revolve', sketch: skIdx, axis: 'y', angle: 360 });
          const finalIdx = applyTransforms(revIdx, parseVec3(kv.rot, env, [0, 0, 0]), parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: revIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const torusMatch = text.match(/^torus\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (torusMatch) {
          const [, id, rest] = torusMatch;
          const kv = parseKvArgs(rest);
          const majorR = evaluateBarocadExpr(kv.R ?? kv.major ?? '', env);
          const minorR = evaluateBarocadExpr(kv.r ?? kv.minor ?? '', env);
          if (majorR <= 0 || minorR <= 0 || minorR >= majorR) throw new Error('torus requires 0 < r < R');
          const axis = (kv.axis?.toLowerCase() as 'x' | 'y' | 'z') || 'z';
          const skIdx = pushNode({ kind: 'sketch', profile: 'circle', center: [majorR, 0], radius: minorR, plane: revolvePlaneForAxis(axis) });
          const revIdx = pushNode({ kind: 'revolve', sketch: skIdx, axis: 'y', angle: 360 });
          const finalIdx = applyTransforms(revIdx, parseVec3(kv.rot, env, [0, 0, 0]), parseVec3(kv.at, env, [0, 0, 0]));
          localBodies.set(id, { nodeIdx: finalIdx, rootIdx: revIdx, color: parseColor(kv.color) ?? scope.defaultColor });
          continue;
        }

        const boolMatch = text.match(/^(union|subtract|intersect)\s+([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?$/i);
        if (boolMatch) {
          const [, opRaw, aId, bId, asId] = boolMatch;
          const a = localBodies.get(aId);
          const b = localBodies.get(bId);
          if (!a) throw new Error(`Unknown body "${aId}"`);
          if (!b) throw new Error(`Unknown body "${bId}"`);
          const op = opRaw.toLowerCase();
          const nodeIdx = op === 'subtract'
            ? pushNode({ kind: 'difference', parent: { node: a.nodeIdx, side: 'solid' }, tool: { node: b.nodeIdx, side: 'solid' } })
            : pushNode({ kind: op === 'union' ? 'union' : 'intersect', left: { node: a.nodeIdx, side: 'solid' }, right: { node: b.nodeIdx, side: 'solid' } });
          b.consumed = true;
          localBodies.set(asId ?? aId, { nodeIdx, rootIdx: a.rootIdx, color: a.color });
          continue;
        }

        const edgeOpMatch = text.match(/^(fillet|chamfer)\s+([A-Za-z_][A-Za-z0-9_]*)\b(.*)$/i);
        if (edgeOpMatch) {
          const [, opRaw, targetId, rest] = edgeOpMatch;
          const target = localBodies.get(targetId);
          if (!target) throw new Error(`Unknown body "${targetId}"`);
          const kv = parseKvArgs(rest);
          const op = opRaw.toLowerCase();
          const val = evaluateBarocadExpr(op === 'fillet' ? (kv.r ?? kv.radius ?? '') : (kv.d ?? kv.distance ?? ''), env);
          if (val <= 0) throw new Error(`${op} requires positive ${op === 'fillet' ? 'r' : 'd'}`);
          const probeDoc = prefixDoc({ ...emptyDoc(), parameters: { ...env }, nodes: [...nodes] }, nodes.length);
          const probeEval = evaluateDoc(probeDoc, 1);
          const targetKey = bodyKey({ node: target.nodeIdx, side: 'solid' }, probeDoc.nodes);
          const targetBody = probeEval.ok ? probeEval.bodies.find(b => b.key === targetKey) : undefined;
          const edgeNames = (targetBody?.mesh.edges ?? [])
            .map(e => e.names?.[0])
            .filter((n): n is string => Boolean(n));
          if (edgeNames.length === 0) {
            warnings.push(`Line ${lineNo}: skipped ${op} on "${targetId}" (no edges found)`);
          } else {
            const edgeNode: ModelNode = op === 'fillet'
              ? { kind: 'fillet', parent: { node: target.nodeIdx, side: 'solid' }, edges: edgeNames, radius: val }
              : { kind: 'chamfer', parent: { node: target.nodeIdx, side: 'solid' }, edges: edgeNames, distance: val };
            const tryDoc = prefixDoc({ ...emptyDoc(), parameters: { ...env }, nodes: [...nodes, edgeNode] }, nodes.length + 1);
            if (evaluateDoc(tryDoc, 1).ok) {
              localBodies.set(targetId, { ...target, nodeIdx: pushNode(edgeNode) });
            } else {
              warnings.push(`Line ${lineNo}: skipped ${op} on "${targetId}" (radius/distance ${val} mm too large)`);
            }
          }
          continue;
        }

        throw new Error(`Unrecognized statement "${text}"`);
      } catch (err) {
        errors.push(`Line ${lineNo}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    for (const [childId, rec] of localBodies) {
      if (rec.consumed) continue;
      const finalIdx = applyTransforms(rec.nodeIdx, scope.instanceRot, scope.instanceAt);
      const fullName = scope.prefix ? `${scope.prefix}.${childId}` : childId;
      emittedBodies.set(fullName, { nodeIdx: finalIdx, rootIdx: rec.rootIdx, color: rec.color });
    }
  };

  // Pass 2: Evaluate top-level params/checks/flat geometry first so params are available to all parts & places.
  emitGeometryLines(topLevelLines, { instanceAt: [0, 0, 0], instanceRot: [0, 0, 0] });

  const placedNames = new Set(places.map(p => p.partName));
  for (const part of partOrder) {
    if (placedNames.has(part.name)) continue;
    try {
      const partAt = parseVec3(part.atRaw, env, [0, 0, 0]);
      const partRot = parseVec3(part.rotRaw, env, [0, 0, 0]);
      partsList.push(part.name);
      emitGeometryLines(part.bodyLines, { prefix: part.name, defaultColor: part.color, instanceAt: partAt, instanceRot: partRot });
    } catch (err) {
      errors.push(`Line ${part.lineNo}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const placeCounts = new Map<string, number>();
  for (const pl of places) {
    const tpl = partTemplates.get(pl.partName);
    if (!tpl) {
      errors.push(`Line ${pl.lineNo}: Unknown part "${pl.partName}" in place statement`);
      continue;
    }
    try {
      const n = (placeCounts.get(pl.partName) ?? 0) + 1;
      placeCounts.set(pl.partName, n);
      const instanceId = pl.alias ?? `${pl.partName}_${n}`;
      const tplAt = parseVec3(tpl.atRaw, env, [0, 0, 0]);
      const tplRot = parseVec3(tpl.rotRaw, env, [0, 0, 0]);
      const plAt = parseVec3(pl.atRaw, env, [0, 0, 0]);
      const plRot = parseVec3(pl.rotRaw, env, [0, 0, 0]);
      partsList.push(instanceId);
      emitGeometryLines(tpl.bodyLines, {
        prefix: instanceId,
        defaultColor: tpl.color,
        instanceAt: [tplAt[0] + plAt[0], tplAt[1] + plAt[1], tplAt[2] + plAt[2]],
        instanceRot: [tplRot[0] + plRot[0], tplRot[1] + plRot[1], tplRot[2] + plRot[2]],
      });
    } catch (err) {
      errors.push(`Line ${pl.lineNo}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  if (nodes.length === 0) return { ok: false, errors: ['BaroCAD script produced no 3D geometry nodes.'] };

  const base = emptyDoc();
  base.parameters = { ...env };
  base.nodes = nodes;
  const doc = prefixDoc(base, nodes.length);
  const bodyLooks: Record<string, { name: string; color?: string }> = {};
  for (const [id, rec] of emittedBodies) {
    const key = bodyKey({ node: rec.rootIdx, side: 'solid' }, doc.nodes);
    bodyLooks[key] = { name: id, ...(rec.color ? { color: rec.color } : {}) };
  }
  if (Object.keys(bodyLooks).length > 0) doc.bodies = bodyLooks;

  const evalRes = evaluateDoc(doc, 1);
  if (!evalRes.ok || evalRes.bodies.length === 0) {
    const rawErr = !evalRes.ok ? evalRes.error : undefined;
    const evalErr = typeof rawErr === 'string'
      ? rawErr
      : rawErr && typeof rawErr === 'object' && 'message' in rawErr && typeof rawErr.message === 'string'
        ? rawErr.message
        : 'Script evaluated to 0 solid bodies';
    return { ok: false, errors: [evalErr] };
  }

  const finalParts = partsList.length > 0 ? partsList : [...emittedBodies.keys()];
  return { ok: true, doc, params, parts: finalParts, checks, nodeCount: doc.nodes.length, warnings };
}
