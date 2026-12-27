import { evaluateNumericExpressionDetailed } from '../app/mathExpression';
import {
  inferParameterDimension,
  normalizeEquationForKernel,
  typecheckDimensionalEquation,
  type PhysicalDimension,
} from '../app/unitDimensionalEquations';
import { resolveKoreanPostpositions } from '../i18n/studioI18n';
import { localizeKernelOrEquationError } from './parametersPanelHelpers';

export type NewParameterInput =
  | { ok: true; name: string; value: number; expression?: string }
  | { ok: false; field: 'name' | 'value'; message: string };

const POSITIVE_LENGTH_PARAM_RE = /(?:^|_)(width|height|depth|length|thickness|radius|diameter|wall|fillet|chamfer|hole|bore|outer|inner|size|span|pitch)(?:$|_|\d)/i;

/** Returns true when a parameter name represents a strictly non-negative geometric size (e.g. `width`, `thickness`, `hole_d`). */
export function isPositiveLengthParameterName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (inferParameterDimension(trimmed) !== 'length') return false;
  return POSITIVE_LENGTH_PARAM_RE.test(trimmed) || /^(w|h|d|l|t|r|od|id)$/i.test(trimmed);
}

export function newParameterInput(
  nameText: string,
  valueText: string,
  parameters: Readonly<Record<string, number>>,
  locale: 'en' | 'ko' = 'en',
): NewParameterInput {
  const isKo = locale === 'ko';
  const name = nameText.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(name)) {
    return {
      ok: false,
      field: 'name',
      message: isKo
        ? '영문자 또는 밑줄(_)로 시작하고 영문자·숫자·밑줄만 사용하세요 (최대 32자).'
        : 'Start with a letter or underscore; use letters, digits and underscores (up to 32 characters).',
    };
  }
  if (name in parameters) {
    return {
      ok: false,
      field: 'name',
      message: isKo
        ? resolveKoreanPostpositions(`매개변수 "${name}"이(가) 이미 존재합니다.`)
        : `There is a parameter ${name} already.`,
    };
  }
  const raw = valueText.trim();
  if (!raw) {
    return {
      ok: false,
      field: 'value',
      message: isKo
        ? '숫자 또는 수식(예: width / 2)을 입력하세요. 0을 쓰려면 0을 직접 입력하세요.'
        : 'Enter a number. Use 0 for an explicit zero.',
    };
  }
  const directNum = Number(raw);
  if (Number.isFinite(directNum)) {
    if (directNum < 0 && isPositiveLengthParameterName(name)) {
      return {
        ok: false,
        field: 'value',
        message: isKo
          ? `길이 매개변수 "${name}"에는 음수를 입력할 수 없습니다.`
          : `Length parameter "${name}" cannot be negative.`,
      };
    }
    return { ok: true, name, value: directNum };
  }

  // Reject explicit non-finite literals cleanly
  if (/^[+-]?(?:NaN|Infinity)$/i.test(raw)) {
    return {
      ok: false,
      field: 'value',
      message: isKo
        ? '유한한 숫자 또는 수식을 입력하세요.'
        : 'Enter a number. Use 0 for an explicit zero.',
    };
  }

  // Support direct formula creation (e.g. `width / 2`, `= width + 5`, `width + 5 mm`) (#1463)
  const expr = raw.startsWith('=') ? raw.slice(1).trim() : raw;
  const dimMap: Record<string, PhysicalDimension> = {};
  for (const k of Object.keys(parameters)) dimMap[k] = inferParameterDimension(k);
  const dimCheck = typecheckDimensionalEquation(expr, dimMap);
  if (!dimCheck.ok) {
    return { ok: false, field: 'value', message: localizeKernelOrEquationError(dimCheck.error, locale) };
  }
  const kernelExpr = normalizeEquationForKernel(expr);
  const evalResult = evaluateNumericExpressionDetailed(kernelExpr, parameters);
  if (!evalResult.ok || !Number.isFinite(evalResult.value)) {
    return {
      ok: false,
      field: 'value',
      message: !evalResult.ok
        ? localizeKernelOrEquationError(evalResult.error, locale)
        : isKo
          ? '숫자 또는 유효한 수식(예: width / 2)을 입력하세요.'
          : 'Enter a number or valid equation (e.g. width / 2).',
    };
  }
  const evaluated = evalResult.value;
  if (evaluated < 0 && isPositiveLengthParameterName(name)) {
    return {
      ok: false,
      field: 'value',
      message: isKo
        ? `길이 매개변수 "${name}"의 계산 결과(${evaluated})가 음수일 수 없습니다.`
        : `Length parameter "${name}" cannot evaluate to a negative value (${evaluated}).`,
    };
  }
  return { ok: true, name, value: evaluated, expression: kernelExpr };
}
