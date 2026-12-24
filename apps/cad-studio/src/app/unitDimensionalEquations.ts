/**
 * Unit-Dimensional Equation Typechecker, Parameter->Feature DAG, and CSV Lookup Table (#49).
 *
 * Catches physical dimensional mismatches (e.g. `mm + deg`) before CAD kernel rebuild,
 * computes parameter->feature dependency DAG pills, and binds CSV lookup table rows
 * directly to document parameters.
 */

export type PhysicalDimension = 'length' | 'angle' | 'area' | 'dimensionless';

export interface DimensionalCheckOk {
  readonly ok: true;
  readonly dimension: PhysicalDimension;
  readonly unitLabel: string;
  readonly referencedParams: readonly string[];
}

export interface DimensionalCheckFail {
  readonly ok: false;
  readonly error: string;
  readonly referencedParams: readonly string[];
}

export type DimensionalCheckResult = DimensionalCheckOk | DimensionalCheckFail;

export interface ParameterDagPill {
  readonly parameter: string;
  readonly dimension: PhysicalDimension;
  readonly unitLabel: string;
  readonly upstreamParams: readonly string[];
  readonly downstreamParams: readonly string[];
  readonly downstreamFeatureCount: number;
  readonly hasCycle: boolean;
}

export interface CsvLookupTable {
  readonly headers: readonly string[];
  readonly rows: readonly Readonly<Record<string, string | number>>[];
}

export const SAMPLE_CSV_LOOKUP = [
  'Variant,Width,Height,Thickness,FilletRadius,DraftAngle',
  'Compact,60,40,8,2,3',
  'Standard,80,48,12,2.5,5',
  'HeavyDuty,120,72,18,4,7.5',
].join('\n');

export function unitLabelForDimension(dim: PhysicalDimension): string {
  switch (dim) {
    case 'length': return 'mm';
    case 'angle': return 'deg';
    case 'area': return 'mm²';
    case 'dimensionless': return '#';
  }
}

const ANGLE_PARAM_TOKENS: ReadonlySet<string> = new Set([
  'angle', 'deg', 'degs', 'degree', 'degrees', 'rad', 'rads', 'radian', 'radians',
  'tilt', 'yaw', 'roll', 'slope', 'draft', 'twist', 'azimuth', 'taper',
]);
const AREA_PARAM_TOKENS: ReadonlySet<string> = new Set(['area', 'surface']);
const DIMENSIONLESS_PARAM_TOKENS: ReadonlySet<string> = new Set([
  'count', 'num', 'qty', 'copies', 'teeth', 'steps', 'ratio', 'factor', 'scale', 'index', 'n',
  'holes', 'bolts', 'ribs', 'fins', 'blades', 'slots', 'rows', 'cols', 'segments', 'sides', 'turns',
]);

export function inferParameterDimension(name: string): PhysicalDimension {
  // Split on camelCase, underscores, hyphens, and digits so `rad` matches only whole tokens
  // (never `flange_radius` / `bore_radius`, #571) and linear `pitch` stays `length`.
  const tokens = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (tokens.some(tok => ANGLE_PARAM_TOKENS.has(tok))) {
    return 'angle';
  }
  if (tokens.some(tok => AREA_PARAM_TOKENS.has(tok))) {
    return 'area';
  }
  if (tokens.some(tok => DIMENSIONLESS_PARAM_TOKENS.has(tok))) {
    return 'dimensionless';
  }
  return 'length';
}

type Token =
  | { kind: 'num'; value: number; unit: PhysicalDimension | null }
  | { kind: 'id'; name: string }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '(' | ')' | ',' };

interface ExprDimInfo {
  readonly dim: PhysicalDimension;
  /** True when this sub-expression is composed purely of un-suffixed numeric literals (e.g. `5`, `-2.5`, `5 * 2`). */
  readonly bareLiteral: boolean;
}

const UNIT_SCALE_TO_BASE: Readonly<Record<string, number>> = {
  mm: 1,
  cm: 10,
  m: 1000,
  in: 25.4,
  inch: 25.4,
  ft: 304.8,
  deg: 1,
  '°': 1,
  rad: 180 / Math.PI,
};

/**
 * Strips/normalizes inline length and angle unit suffixes (e.g. `width + 5 mm` -> `width + 5`,
 * `width + 1 in` -> `width + (1 * 25.4)`) so `@barocss/cad-model`'s numeric expression parser
 * evaluates unit-annotated equations cleanly without syntax errors (#1463).
 */
export function normalizeEquationForKernel(expr: string): string {
  const trimmed = expr.trim().replace(/^=/, '').trim();
  if (!trimmed) return trimmed;
  return trimmed.replace(
    /(\d+(?:\.\d+)?|\.\d+)\s*(mm²|mm2|cm2|in2|inch|mm|cm|m|in|ft|deg|rad|°)(?![a-zA-Z0-9_$])/gi,
    (_full, numStr: string, rawUnit: string) => {
      const key = rawUnit.toLowerCase();
      const scale = UNIT_SCALE_TO_BASE[key];
      if (scale === undefined || scale === 1) return numStr;
      return `(${numStr} * ${Number(scale.toFixed(6))})`;
    },
  );
}

function unitSuffixToDimension(suffix: string): PhysicalDimension | null {
  switch (suffix.toLowerCase()) {
    case 'mm':
    case 'cm':
    case 'm':
    case 'in':
    case 'inch':
    case 'ft':
      return 'length';
    case 'deg':
    case 'rad':
    case '°':
      return 'angle';
    case 'mm2':
    case 'mm²':
    case 'cm2':
    case 'in2':
      return 'area';
    default:
      return null;
  }
}

function tokenizeEquation(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '(' || ch === ')' || ch === ',') {
      tokens.push({ kind: 'op', op: ch });
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let end = i;
      while (end < expr.length && /[0-9.]/.test(expr[end])) end += 1;
      const num = Number(expr.slice(i, end));
      let uEnd = end;
      while (uEnd < expr.length && /[a-zA-Z0-9°²³]/.test(expr[uEnd])) uEnd += 1;
      const immediateSuffix = expr.slice(end, uEnd);
      let unit: PhysicalDimension | null = immediateSuffix ? unitSuffixToDimension(immediateSuffix) : null;
      if (!immediateSuffix) {
        // Support space-separated units like `10 mm + 5 deg` (#87)
        let ws = end;
        while (ws < expr.length && (expr[ws] === ' ' || expr[ws] === '\t')) ws += 1;
        if (ws > end && ws < expr.length && /[a-zA-Z°]/.test(expr[ws])) {
          let suEnd = ws;
          while (suEnd < expr.length && /[a-zA-Z0-9°²³]/.test(expr[suEnd])) suEnd += 1;
          const spacedUnit = unitSuffixToDimension(expr.slice(ws, suEnd));
          if (spacedUnit) {
            unit = spacedUnit;
            uEnd = suEnd;
          }
        }
      }
      tokens.push({ kind: 'num', value: num, unit });
      i = uEnd;
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      let end = i;
      while (end < expr.length && /[a-zA-Z0-9_$]/.test(expr[end])) end += 1;
      tokens.push({ kind: 'id', name: expr.slice(i, end) });
      i = end;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in equation.`);
  }
  return tokens;
}

/**
 * Statically typecheck physical dimensions (`mm`, `deg`, `mm²`, dimensionless)
 * of a parameter formula before kernel rebuild.
 */
export function typecheckDimensionalEquation(
  expr: string,
  paramDimensions: Readonly<Record<string, PhysicalDimension>>,
): DimensionalCheckResult {
  const trimmed = expr.trim().replace(/^=/, '').trim();
  const referenced = new Set<string>();
  if (!trimmed) {
    return { ok: true, dimension: 'dimensionless', unitLabel: '#', referencedParams: [] };
  }

  let tokens: Token[];
  try {
    tokens = tokenizeEquation(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      referencedParams: [],
    };
  }

  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  const combineAddSub = (left: ExprDimInfo, right: ExprDimInfo, op: '+' | '-'): ExprDimInfo => {
    if (left.dim === right.dim) {
      return { dim: left.dim, bareLiteral: left.bareLiteral && right.bareLiteral };
    }
    // Promote bare numeric constants (e.g. `width + 5`, `angle - 15`) to the companion length/angle unit (#1463)
    if (left.bareLiteral && (right.dim === 'length' || right.dim === 'angle')) {
      return { dim: right.dim, bareLiteral: false };
    }
    if (right.bareLiteral && (left.dim === 'length' || left.dim === 'angle')) {
      return { dim: left.dim, bareLiteral: false };
    }
    throw new Error(
      `Dimensional mismatch: cannot ${op === '+' ? 'add' : 'subtract'} ${left.dim} (${unitLabelForDimension(left.dim)}) and ${right.dim} (${unitLabelForDimension(right.dim)}).`,
    );
  };

  const combineMulDiv = (left: ExprDimInfo, right: ExprDimInfo, op: '*' | '/'): ExprDimInfo => {
    const bareLiteral = left.bareLiteral && right.bareLiteral;
    if (op === '*') {
      if (left.dim === 'dimensionless') return { dim: right.dim, bareLiteral };
      if (right.dim === 'dimensionless') return { dim: left.dim, bareLiteral };
      if (left.dim === 'length' && right.dim === 'length') return { dim: 'area', bareLiteral: false };
      throw new Error(`Unsupported unit product: ${left.dim} * ${right.dim}.`);
    }
    // Division
    if (right.dim === 'dimensionless') return { dim: left.dim, bareLiteral };
    if (left.dim === right.dim) return { dim: 'dimensionless', bareLiteral: false };
    if (left.dim === 'area' && right.dim === 'length') return { dim: 'length', bareLiteral: false };
    throw new Error(`Unsupported unit quotient: ${left.dim} / ${right.dim}.`);
  };

  const parseExpr = (): ExprDimInfo => {
    let left = parseTerm();
    while (true) {
      const next = peek();
      if (next && next.kind === 'op' && (next.op === '+' || next.op === '-')) {
        consume();
        const right = parseTerm();
        left = combineAddSub(left, right, next.op);
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): ExprDimInfo => {
    let left = parseUnary();
    while (true) {
      const next = peek();
      if (next && next.kind === 'op' && (next.op === '*' || next.op === '/')) {
        consume();
        const right = parseUnary();
        left = combineMulDiv(left, right, next.op);
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): ExprDimInfo => {
    const next = peek();
    if (next && next.kind === 'op' && (next.op === '+' || next.op === '-')) {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): ExprDimInfo => {
    const tok = consume();
    if (!tok) throw new Error('Unexpected end of equation.');
    if (tok.kind === 'num') {
      return { dim: tok.unit ?? 'dimensionless', bareLiteral: tok.unit === null };
    }
    if (tok.kind === 'op' && tok.op === '(') {
      const inner = parseExpr();
      const close = consume();
      if (!close || close.kind !== 'op' || close.op !== ')') {
        throw new Error('Missing closing parenthesis ")".');
      }
      return inner;
    }
    if (tok.kind === 'id') {
      const next = peek();
      if (next && next.kind === 'op' && next.op === '(') {
        consume(); // '('
        const args: ExprDimInfo[] = [];
        while (peek() && !(peek()!.kind === 'op' && (peek() as { kind: 'op'; op: string }).op === ')')) {
          args.push(parseExpr());
          if (peek() && peek()!.kind === 'op' && (peek() as { kind: 'op'; op: string }).op === ',') {
            consume();
          }
        }
        const close = consume();
        if (!close || close.kind !== 'op' || close.op !== ')') {
          throw new Error(`Missing closing parenthesis in ${tok.name}().`);
        }
        const fn = tok.name.toLowerCase();
        if (fn === 'sin' || fn === 'cos' || fn === 'tan') {
          if (args[0] && args[0].dim !== 'angle' && args[0].dim !== 'dimensionless') {
            throw new Error(`${tok.name}() expects an angle (deg/rad), got ${args[0].dim}.`);
          }
          return { dim: 'dimensionless', bareLiteral: false };
        }
        if (fn === 'sqrt') {
          if (args[0]?.dim === 'area') return { dim: 'length', bareLiteral: false };
          if (args[0]?.dim === 'dimensionless') return { dim: 'dimensionless', bareLiteral: false };
          throw new Error(`sqrt() expects area (mm²) or dimensionless, got ${args[0]?.dim ?? 'none'}.`);
        }
        if (fn === 'min' || fn === 'max' || fn === 'abs' || fn === 'round') {
          let resolved = args[0] ?? { dim: 'dimensionless' as PhysicalDimension, bareLiteral: false };
          for (let i = 1; i < args.length; i++) {
            const cur = args[i]!;
            if (cur.dim === resolved.dim) continue;
            if (cur.bareLiteral && (resolved.dim === 'length' || resolved.dim === 'angle')) continue;
            if (resolved.bareLiteral && (cur.dim === 'length' || cur.dim === 'angle')) {
              resolved = { dim: cur.dim, bareLiteral: false };
              continue;
            }
            throw new Error(`${tok.name}() arguments must share the same unit (${resolved.dim} vs ${cur.dim}).`);
          }
          return { dim: resolved.dim, bareLiteral: false };
        }
        return args[0] ?? { dim: 'dimensionless', bareLiteral: false };
      }

      if (tok.name.toUpperCase() === 'PI') return { dim: 'dimensionless', bareLiteral: true };
      referenced.add(tok.name);
      return { dim: paramDimensions[tok.name] ?? inferParameterDimension(tok.name), bareLiteral: false };
    }
    throw new Error('Invalid token in equation.');
  };

  try {
    const result = parseExpr();
    if (pos < tokens.length) {
      return {
        ok: false,
        error: 'Unexpected trailing tokens in equation.',
        referencedParams: [...referenced],
      };
    }
    return {
      ok: true,
      dimension: result.dim,
      unitLabel: unitLabelForDimension(result.dim),
      referencedParams: [...referenced],
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      referencedParams: [...referenced],
    };
  }
}

/**
 * Build interactive Parameter -> Feature dependency DAG pills and detect cyclic references.
 */
export function buildParameterDependencyDag(
  params: Readonly<Record<string, number>>,
  exprs: Readonly<Record<string, string>>,
  featureCounts: Readonly<Record<string, number>> = {},
): readonly ParameterDagPill[] {
  const names = Object.keys(params);
  const dims: Record<string, PhysicalDimension> = {};
  for (const name of names) dims[name] = inferParameterDimension(name);

  const upstreamMap = new Map<string, string[]>();
  const downstreamMap = new Map<string, string[]>();
  for (const name of names) {
    upstreamMap.set(name, []);
    downstreamMap.set(name, []);
  }

  for (const name of names) {
    const expr = exprs[name];
    if (!expr) continue;
    const check = typecheckDimensionalEquation(expr, dims);
    const deps = check.referencedParams.filter((p) => p in params);
    upstreamMap.set(name, deps);
    for (const dep of deps) {
      downstreamMap.get(dep)?.push(name);
    }
  }

  const hasCycleFrom = (start: string): boolean => {
    const visited = new Set<string>();
    const stack = [...(upstreamMap.get(start) ?? [])];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === start) return true;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const next of upstreamMap.get(cur) ?? []) {
        stack.push(next);
      }
    }
    return false;
  };

  return names.map((name) => {
    const dim = dims[name];
    return {
      parameter: name,
      dimension: dim,
      unitLabel: unitLabelForDimension(dim),
      upstreamParams: upstreamMap.get(name) ?? [],
      downstreamParams: downstreamMap.get(name) ?? [],
      downstreamFeatureCount: featureCounts[name] ?? 0,
      hasCycle: hasCycleFrom(name),
    };
  });
}

/**
 * Parse a CSV engineering lookup table into typed headers and rows.
 */
export function parseCsvLookupTable(csvText: string): CsvLookupTable {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const headers = lines[0].split(',').map((h) => h.trim()).filter(Boolean);
  const rows: Record<string, string | number>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const row: Record<string, string | number> = {};
    for (let j = 0; j < headers.length; j++) {
      const raw = cols[j] ?? '';
      const num = Number(raw);
      row[headers[j]] = raw !== '' && Number.isFinite(num) ? num : raw;
    }
    rows.push(row);
  }
  return { headers, rows };
}

/**
 * Produce a parameter value patch by binding numeric columns from a CSV lookup row
 * to matching (or new) document parameters.
 */
export function bindCsvRowToParameters(
  table: CsvLookupTable,
  rowIndex: number,
  existingParams: Readonly<Record<string, number>>,
): Record<string, number> {
  const row = table.rows[rowIndex];
  if (!row) return {};
  const patch: Record<string, number> = {};
  const existingKeys = Object.keys(existingParams);

  for (const [col, val] of Object.entries(row)) {
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const exactOrCaseMatch = existingKeys.find((k) => k.toLowerCase() === col.toLowerCase());
    patch[exactOrCaseMatch ?? col] = val;
  }
  return patch;
}
