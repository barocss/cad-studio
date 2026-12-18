import type { StudioLocale } from '../i18n/studioI18n';
import { designDomainT } from '../i18n/designDomainErrorsI18n';

/** Exact evaluation evidence belongs to one immutable session and document pair. */
export type CageBuildReceipt<S extends object, D extends object> = {
  readonly session: S;
  readonly doc: D;
  readonly status: 'pending' | 'success' | 'error';
  readonly reason?: string;
};

/** Commit gate only: native topology/evaluation checks remain with their existing owners. */
export function cageDoneReadiness<S extends object, D extends object>(
  session: S | null,
  doc: D,
  dragging: boolean,
  receipt: CageBuildReceipt<S, D> | null,
  locale: StudioLocale = 'en',
): { ok: boolean; reason: string } {
  if (!session) return { ok: false, reason: designDomainT(locale, 'cage.readiness.notEditing') };
  if (dragging) return { ok: false, reason: designDomainT(locale, 'cage.readiness.gizmoDragging') };
  if (!receipt || receipt.session !== session || receipt.doc !== doc || receipt.status === 'pending') {
    return { ok: false, reason: designDomainT(locale, 'cage.readiness.pendingEval') };
  }
  if (receipt.status === 'error') {
    return receipt.reason
      ? { ok: false, reason: receipt.reason }
      : { ok: false, reason: designDomainT(locale, 'cage.readiness.evalErrorFallback') };
  }
  return { ok: true, reason: designDomainT(locale, 'cage.readiness.ready') };
}
