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
  Partial<Pick<StudioDoc, 'parameterExpressions' | 'instances' | 'mates' | 'assemblyCuts' | 'instancePatterns' | 'robot'>>;

import { loadStudioLocale } from '../i18n/studioI18n';
import { translateNoticeText } from '../i18n/fieldsRibbonI18n';

export function cleanErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message.replace(/^\[\w+\] /, '') : String(error);
  return translateNoticeText(loadStudioLocale(), raw);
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

