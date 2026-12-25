import type { StudioDoc } from '@barocss/cad-model/doc';
import type { StudioStep } from '@barocss/cad-model/engine';
import type { StudioNotice } from '../app/studioNotice';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

/** Formats a byte count into a concise human-readable file size (`420 B`, `18.4 KB`, `2.35 MB`). */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : Number(kb.toFixed(1))} KB`;
  const mb = kb / 1024;
  return `${mb >= 100 ? Math.round(mb) : Number(mb.toFixed(2))} MB`;
}

export function formatSolidCount(count: number, locale?: StudioLocale): string {
  const n = Math.max(0, Math.round(count));
  const activeLocale = locale ?? loadStudioLocale();
  return n === 1
    ? studioT(activeLocale, 'statusBar.solidCount', { count: 1 })
    : studioT(activeLocale, 'statusBar.solidsCount', { count: n });
}

/**
 * Counts all active solids in a document including both base bodies and non-suppressed assembly instances (#754, #664).
 */
export function countDocumentSolids(
  doc: StudioDoc,
  baseBodies?: readonly { readonly key?: string }[],
  instanceBodies?: ReadonlyMap<string, { readonly bodies: readonly unknown[] }>,
): number {
  const outputCount = Object.keys(doc.outputs ?? {}).length;
  const baseCount = baseBodies && baseBodies.length > 0 ? baseBodies.length : outputCount;
  const instances = doc.instances ?? [];
  if (instances.length === 0) {
    if (baseCount === 0 && instanceBodies && instanceBodies.size > 0) {
      let cachedInstanceTotal = 0;
      for (const entry of instanceBodies.values()) cachedInstanceTotal += entry.bodies.length;
      return cachedInstanceTotal;
    }
    return baseCount;
  }
  let instanceCount = 0;
  for (const inst of instances) {
    if ((inst as { suppressed?: boolean }).suppressed) continue;
    const evaluated = instanceBodies?.get(inst.id);
    if (evaluated && evaluated.bodies.length > 0) {
      instanceCount += evaluated.bodies.length;
    } else {
      const instDoc = inst.doc;
      const partOutputs = Object.keys(instDoc?.outputs ?? {}).length;
      instanceCount += partOutputs > 0 ? partOutputs : (instDoc?.nodes?.length ? 1 : 0);
    }
  }
  return baseCount + instanceCount;
}

export function formatStepExportToast(params: {
  fileName: string;
  bytes: number;
  solidCount: number;
  draftWarning?: string | null;
  verification?: StudioStep['verification'];
  locale?: StudioLocale;
}): StudioNotice {
  const locale = params.locale ?? loadStudioLocale();
  const size = formatByteSize(params.bytes);
  const solids = formatSolidCount(params.solidCount, locale);
  if (params.draftWarning) {
    return {
      title: studioT(locale, 'stepExport.toastDraftTitle'),
      hint: studioT(locale, 'stepExport.toastDraftHint', {
        fileName: params.fileName,
        size,
        solids,
        draftWarning: params.draftWarning,
      }),
      detail: '',
    };
  }
  const verified = params.verification?.ok ? studioT(locale, 'stepExport.toastVerifiedSuffix') : '';
  return {
    title: studioT(locale, 'stepExport.toastTitle', { fileName: params.fileName }),
    hint: studioT(locale, 'stepExport.toastHint', { size, solids, verified }),
    detail: '',
  };
}

export function formatBcadSaveToast(params: {
  fileName: string;
  bytes: number;
  solidCount: number;
  locale?: StudioLocale;
}): StudioNotice {
  const locale = params.locale ?? loadStudioLocale();
  const displayName = params.fileName.endsWith('.bcad') ? params.fileName : `${params.fileName}.bcad`;
  const solids = params.solidCount === 1
    ? studioT(locale, 'statusBar.solidCount', { count: 1 })
    : studioT(locale, 'statusBar.solidsCount', { count: Math.max(0, Math.round(params.solidCount)) });
  return {
    title: studioT(locale, 'save.toastTitle', { fileName: displayName }),
    hint: studioT(locale, 'save.toastHint', { size: formatByteSize(params.bytes), solids }),
    detail: '',
    autoDismissMs: 4000,
  };
}

export function formatProjectSaveToast(params: {
  fileName: string;
  solidCount?: number;
  locale?: StudioLocale;
}): StudioNotice {
  const locale = params.locale ?? loadStudioLocale();
  const displayName = params.fileName.endsWith('.bcad') ? params.fileName : `${params.fileName}.bcad`;
  const baseHint = studioT(locale, 'save.projectToastHint');
  const solidsSuffix = typeof params.solidCount === 'number'
    ? ` · ${
        params.solidCount === 1
          ? studioT(locale, 'statusBar.solidCount', { count: 1 })
          : studioT(locale, 'statusBar.solidsCount', { count: Math.max(0, Math.round(params.solidCount)) })
      }`
    : '';
  return {
    title: studioT(locale, 'save.projectToastTitle', { fileName: displayName }),
    hint: `${baseHint}${solidsSuffix}`,
    detail: '',
    autoDismissMs: 4000,
  };
}
