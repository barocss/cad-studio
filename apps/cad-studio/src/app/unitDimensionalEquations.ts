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

export function inferParameterDimension(name: string): PhysicalDimension {
  const lower = name.toLowerCase();
  if (/(angle|deg|rad|tilt|pitch|yaw|roll|slope|draft|twist|azimuth|sweep)/.test(lower)) {
    return 'angle';
  }
  if (/(area|surface)/.test(lower)) {
    return 'area';
  }
  if (/(count|num|qty|copies|teeth|steps|ratio|factor|scale|index|n_|^n$)/.test(lower)) {
    return 'dimensionless';
  }
  return 'length';
}

type Token =
  | { kind: 'num'; value: number; unit: PhysicalDimension | null }
  | { kind: 'id'; name: string }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '(' | ')' | ',' };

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

  const combineAddSub = (left: PhysicalDimension, right: PhysicalDimension, op: '+' | '-'): PhysicalDimension => {
    if (left === right) return left;
    // Allow plain dimensionless numeric literal offsets only if both are dimensionless
    throw new Error(
      `Dimensional mismatch: cannot ${op === '+' ? 'add' : 'subtract'} ${left} (${unitLabelForDimension(left)}) and ${right} (${unitLabelForDimension(right)}).`,
    );
  };

  const combineMulDiv = (left: PhysicalDimension, right: PhysicalDimension, op: '*' | '/'): PhysicalDimension => {
    if (op === '*') {
      if (left === 'dimensionless') return right;
      if (right === 'dimensionless') return left;
      if (left === 'length' && right === 'length') return 'area';
      throw new Error(`Unsupported unit product: ${left} * ${right}.`);
    }
    // Division
    if (right === 'dimensionless') return left;
    if (left === right) return 'dimensionless';
    if (left === 'area' && right === 'length') return 'length';
    throw new Error(`Unsupported unit quotient: ${left} / ${right}.`);
  };

  const parseExpr = (): PhysicalDimension => {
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

  const parseTerm = (): PhysicalDimension => {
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

  const parseUnary = (): PhysicalDimension => {
    const next = peek();
    if (next && next.kind === 'op' && (next.op === '+' || next.op === '-')) {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): PhysicalDimension => {
    const tok = consume();
    if (!tok) throw new Error('Unexpected end of equation.');
    if (tok.kind === 'num') {
      return tok.unit ?? 'dimensionless';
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
        const args: PhysicalDimension[] = [];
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
          if (args[0] && args[0] !== 'angle' && args[0] !== 'dimensionless') {
            throw new Error(`${tok.name}() expects an angle (deg/rad), got ${args[0]}.`);
          }
          return 'dimensionless';
        }
        if (fn === 'sqrt') {
          if (args[0] === 'area') return 'length';
          if (args[0] === 'dimensionless') return 'dimensionless';
          throw new Error(`sqrt() expects area (mm²) or dimensionless, got ${args[0] ?? 'none'}.`);
        }
        if (fn === 'min' || fn === 'max' || fn === 'abs' || fn === 'round') {
          const first = args[0] ?? 'dimensionless';
          for (let i = 1; i < args.length; i++) {
            if (args[i] !== first) {
              throw new Error(`${tok.name}() arguments must share the same unit (${first} vs ${args[i]}).`);
            }
          }
          return first;
        }
        return args[0] ?? 'dimensionless';
      }

      if (tok.name.toUpperCase() === 'PI') return 'dimensionless';
      referenced.add(tok.name);
      return paramDimensions[tok.name] ?? inferParameterDimension(tok.name);
    }
    throw new Error('Invalid token in equation.');
  };

  try {
    const dim = parseExpr();
    if (pos < tokens.length) {
      return {
        ok: false,
        error: 'Unexpected trailing tokens in equation.',
        referencedParams: [...referenced],
      };
    }
    return {
      ok: true,
      dimension: dim,
      unitLabel: unitLabelForDimension(dim),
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
