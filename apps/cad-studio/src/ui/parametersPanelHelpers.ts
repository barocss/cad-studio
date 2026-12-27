import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  addParameters,
  applyParameterBatch,
  buildParameterUsedByIndex,
  filterParametersByQuery,
  findParameterUsages,
  removeDrivenDimension,
  removeParameter,
  renameDrivenDimension,
  renameParameter as renamedDoc,
  setParameterExpression,
  withParameters,
  type ParameterFilterMatch,
  type ParameterReader,
  type ParameterUsage,
  type ParameterUsageReport,
} from '@barocss/cad-model/engine';

export const without = <T,>(o: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

/** (The parameters' functions are cad-model's core, engine/parameters.ts, O21: the agent's features.parameters calls them too.) */
export { parameterUses, referencesRenamed as renameParameter } from '@barocss/cad-model/engine';

export interface HighlightedParameterReaders {
  readonly parameter: string;
  readonly nodeIndices: readonly number[];
  readonly instanceIds: readonly string[];
  readonly bodyKeys: readonly string[];
}

export type ParameterChangePatch = Pick<StudioDoc, 'parameters' | 'nodes' | 'configurations'> &
  Partial<Pick<StudioDoc, 'parameterExpressions' | 'designTable' | 'instances' | 'mates' | 'assemblyCuts' | 'instancePatterns' | 'robot'>>;

import { loadStudioLocale, resolveKoreanPostpositions } from '../i18n/studioI18n';
import { translateNoticeText } from '../i18n/fieldsRibbonI18n';

export function localizeKernelOrEquationError(message: string, locale: 'en' | 'ko' = 'en'): string {
  const cleaned = message.replace(/^\[\w+\] /, '').trim();
  if (locale !== 'ko' || !cleaned) return cleaned;
  const dimMatch = /^Dimensional mismatch: cannot (add|subtract) (\w+) \(([^)]+)\) and (\w+) \(([^)]+)\)\.?$/i.exec(cleaned);
  if (dimMatch) {
    const opKo = dimMatch[1]!.toLowerCase() === 'add' ? '더할' : '뺄';
    const dimLabel = (d: string) => d === 'length' ? '길이' : d === 'angle' ? '각도' : d === 'area' ? '면적' : '무차원';
    return resolveKoreanPostpositions(`단위 차원 불일치: ${dimLabel(dimMatch[2]!)} (${dimMatch[3]})와 ${dimLabel(dimMatch[4]!)} (${dimMatch[5]})은(는) ${opKo} 수 없습니다.`);
  }
  const prodMatch = /^Unsupported unit product:\s*(\w+)\s*\*\s*(\w+)\.?$/i.exec(cleaned);
  if (prodMatch) return `지원되지 않는 단위 곱셈입니다: ${prodMatch[1]} × ${prodMatch[2]}.`;
  const quotMatch = /^Unsupported unit quotient:\s*(\w+)\s*\/\s*(\w+)\.?$/i.exec(cleaned);
  if (quotMatch) return `지원되지 않는 단위 나눗셈입니다: ${quotMatch[1]} / ${quotMatch[2]}.`;
  const unexpectedChar = /^Unexpected character "(.+)" in equation\.?$/i.exec(cleaned);
  if (unexpectedChar) return resolveKoreanPostpositions(`수식에 허용되지 않는 문자 "${unexpectedChar[1]}"이(가) 있습니다.`);
  const unknownRef = /^parameter\s+(\S+)\s+references unknown parameter\s+(\S+)\.?$/i.exec(cleaned);
  if (unknownRef) return resolveKoreanPostpositions(`매개변수 ${unknownRef[1]}이(가) 알 수 없는 매개변수 ${unknownRef[2]}을(를) 참조합니다.`);
  const unknownParam = /^Unknown parameter\s+"?([^".]+)"?\.?$/i.exec(cleaned);
  if (unknownParam) return `알 수 없는 매개변수 "${unknownParam[1]}"입니다.`;
  const invalidParamExpr = /^Parameter\s+(\S+)\s+has invalid expression\s+"(.+)"\.?$/i.exec(cleaned);
  if (invalidParamExpr) return resolveKoreanPostpositions(`매개변수 ${invalidParamExpr[1]}의 수식 "${invalidParamExpr[2]}"이(가) 올바르지 않습니다.`);
  if (/^Division by zero\.?$/i.test(cleaned)) return '0으로 나눌 수 없습니다.';
  if (/^Invalid token in equation\.?$/i.test(cleaned)) return '수식에 올바르지 않은 토큰이 포함되어 있습니다.';
  if (/^Unexpected end of equation\.?$/i.test(cleaned)) return '수식이 완결되지 않았습니다.';
  if (/^Unexpected trailing tokens in equation\.?$/i.test(cleaned)) return '수식 뒤에 불필요한 문자가 남아 있습니다.';
  if (/^Missing closing parenthesis/i.test(cleaned)) return '닫는 괄호 ")"가 누락되었습니다.';
  if (/rectangle min must be below max on both axes/i.test(cleaned)) {
    return '직사각형의 가로·세로 크기는 양수여야 합니다(최솟값이 최댓값보다 작아야 함).';
  }
  if (/radius must be positive/i.test(cleaned)) {
    return '반지름은 0보다 큰 양수여야 합니다.';
  }
  if (/the hole removes the entire solid body/i.test(cleaned)) {
    return '구멍이 솔리드 바디 전체를 제거하여 형상을 유지할 수 없습니다.';
  }
  const connOpeningOffFace = /the opening runs off the face\s*\(it took\s*([0-9.]+)\s*mm[³3]\s*of the\s*([0-9.]+)\s*its full section and depth would\)/i.exec(cleaned);
  if (connOpeningOffFace) {
    const took = Number(connOpeningOffFace[1]);
    const full = Number(connOpeningOffFace[2]);
    const tookStr = Number.isFinite(took) ? took.toFixed(1) : connOpeningOffFace[1];
    const fullStr = Number.isFinite(full) ? full.toFixed(1) : connOpeningOffFace[2];
    return `커넥터 개구부가 면 경계를 벗어나거나 판 두께가 커넥터 깊이보다 얇습니다 (제거 체적 ${tookStr} mm³ / 전체 ${fullStr} mm³). 개구부를 면 안쪽으로 이동하거나 판 두께를 늘려 주세요.`;
  }
  if (/the opening runs off the face/i.test(cleaned)) {
    return '커넥터 개구부가 면 경계를 벗어나거나 판 두께가 커넥터 깊이보다 얇습니다. 개구부를 면 안쪽으로 이동하거나 판 두께를 늘려 주세요.';
  }
  return translateNoticeText(locale, cleaned);
}

export function cleanErrorMessage(error: unknown, locale?: 'en' | 'ko'): string {
  const effectiveLocale = locale ?? loadStudioLocale();
  const raw = error instanceof Error ? error.message.replace(/^\[\w+\] /, '') : String(error);
  return localizeKernelOrEquationError(raw, effectiveLocale);
}

export function normalizeFormulaInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '=') return null;
  return (trimmed.startsWith('=') ? trimmed.slice(1) : trimmed).trim() || null;
}

export function exprSyncFields(next: StudioDoc): Partial<ParameterChangePatch> {
  const patch: Partial<ParameterChangePatch> = {
    parameters: next.parameters,
    parameterExpressions: next.parameterExpressions,
  };
  if (next.instances !== undefined) patch.instances = next.instances;
  if (next.mates !== undefined) patch.mates = next.mates;
  if (next.assemblyCuts !== undefined) patch.assemblyCuts = next.assemblyCuts;
  if (next.instancePatterns !== undefined) patch.instancePatterns = next.instancePatterns;
  if (next.robot !== undefined) patch.robot = next.robot;
  return patch;
}

export function readerKindTagKey(kind: ParameterReader['kind']):
  | 'params.readerKind.parameter'
  | 'params.readerKind.sketch'
  | 'params.readerKind.feature'
  | 'params.readerKind.joint'
  | 'params.readerKind.assembly'
  | 'params.readerKind.frameSection'
  | 'params.readerKind.drivenDimension' {
  switch (kind) {
    case 'parameter': return 'params.readerKind.parameter';
    case 'sketch': return 'params.readerKind.sketch';
    case 'feature': return 'params.readerKind.feature';
    case 'joint': return 'params.readerKind.joint';
    case 'assembly': return 'params.readerKind.assembly';
    case 'frame-section': return 'params.readerKind.frameSection';
    case 'driven-dimension': return 'params.readerKind.drivenDimension';
  }
}

export function readerKindTag(kind: ParameterReader['kind']): string {
  switch (kind) {
    case 'parameter': return 'Param';
    case 'sketch': return 'Sketch';
    case 'feature': return 'Feature';
    case 'joint': return 'Joint';
    case 'assembly': return 'Assembly';
    case 'frame-section': return 'Section';
    case 'driven-dimension': return 'Driven';
  }
}

/** Returns true when deleting a parameter requires dependency confirmation (#711). */
export function shouldConfirmParameterDelete(totalUses: number): boolean {
  return Number.isFinite(totalUses) && totalUses > 0;
}

/** Returns localized inline confirmation copy before deleting a referenced parameter (#711). */
export function formatParameterDeleteConfirmCopy(
  name: string,
  totalUses: number,
  locale: 'en' | 'ko' = 'en',
): { readonly message: string; readonly confirmLabel: string; readonly cancelLabel: string } {
  if (locale === 'ko') {
    return {
      message: `"${name}" 매개변수가 현재 ${totalUses}곳에서 참조 중입니다. 삭제하면 의존 피처나 수식에 영향을 줄 수 있습니다. 그래도 삭제할까요?`,
      confirmLabel: '삭제',
      cancelLabel: '취소',
    };
  }
  const places = totalUses === 1 ? '1 place' : `${totalUses} places`;
  return {
    message: `"${name}" is referenced in ${places}. Deleting it may affect dependent features or expressions. Delete anyway?`,
    confirmLabel: 'Delete',
    cancelLabel: 'Cancel',
  };
}

