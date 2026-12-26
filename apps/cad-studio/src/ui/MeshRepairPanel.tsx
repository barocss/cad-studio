// The mesh repair gate (M3, D47): what is wrong with a mesh, the repair steps to take (on by default, each one
// turned off as wanted; holes by name, the fill's coarseness), the repair checked in the worker before it is applied
// (its numbers: fill triangles, area added, what is still open), then applied as a recorded step on the mesh node —
// or the mesh opened as it is when it is closed. O16: its ticks and actions on shadcn (TICK, Button); the box is the
// studio's.
import { useState } from 'react';
import type { MeshDiagnosis, MeshRepairReport, MeshRepairSteps } from '@barocss/cad';
import { Icon } from './atoms';
import { TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { checkMeshDiagnosisEligibility } from '../mesh/convergentMeshFlow';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { getMeshRepairStrings } from '../features/mesh/meshAndFramesOverlayI18n';
import { TO_BREP_PLANAR_ANGLE_MAX_DEG, TO_BREP_PLANAR_ANGLE_MIN_DEG, validateToBrepPlanarAngle } from '../features/mesh/meshConversionAndHollowGuards';
import {
  MESH_DEFECT_CATEGORIES,
  estimateRemainingMeshDefects,
  extractMeshDefectMarkers,
  type MeshDefectCategory,
} from './meshRepairDefectModel';

export interface MeshRepairPanelProps {
  title: string;
  diagnosis: MeshDiagnosis;
  steps: MeshRepairSteps;
  onSteps(steps: MeshRepairSteps): void;
  /** The checked repair's report (null until checked; stale once the steps change). */
  report: MeshRepairReport | null;
  busy: boolean;
  onCheck(): void;
  onApply(): void;
  /** Opening (or keeping) the mesh as it is; absent when it is not closed (it would not build). */
  onAsIs?: () => void;
  asIsLabel: string;
  onCancel(): void;
  /** Optional precomputed mesh surface area (mm²) shown in the repair summary (#1770). */
  surfaceAreaMm2?: number;
  /** Currently highlighted defect category on the 3D canvas (controlled when wired to Viewport). */
  highlightedCategory?: MeshDefectCategory | null;
  /** Currently highlighted individual hole index on the 3D canvas. */
  highlightedHoleIndex?: number | null;
  onToggleCategory?(category: MeshDefectCategory | null): void;
  onToggleHoleHighlight?(holeIndex: number | null): void;
}

const fmt = (x: number) => (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(1));
/** The holes listed by name (largest first), at most this many with ticks; the rest follow the "all holes" tick. */
const LISTED = 8;

const DEFECT_LABEL_KEY = {
  holes: 'mesh.repair.defect.holes',
  selfIntersections: 'mesh.repair.defect.selfIntersections',
  nonManifold: 'mesh.repair.defect.nonManifold',
  inconsistent: 'mesh.repair.defect.inconsistent',
  degenerate: 'mesh.repair.defect.degenerate',
  floaters: 'mesh.repair.defect.floaters',
} as const satisfies Record<MeshDefectCategory, string>;

const DEFECT_DOT_CLASS: Record<MeshDefectCategory, string> = {
  selfIntersections: 'bg-rose-500',
  holes: 'bg-amber-500',
  nonManifold: 'bg-violet-500',
  inconsistent: 'bg-violet-400',
  degenerate: 'bg-sky-400',
  floaters: 'bg-teal-400',
};

export function MeshRepairPanel(p: MeshRepairPanelProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const repairStrings = getMeshRepairStrings(locale);
  const [localCategory, setLocalCategory] = useState<MeshDefectCategory | null>(null);
  const [localHoleIndex, setLocalHoleIndex] = useState<number | null>(null);

  const activeCategory = p.highlightedCategory !== undefined ? p.highlightedCategory : localCategory;
  const activeHoleIndex = p.highlightedHoleIndex !== undefined ? p.highlightedHoleIndex : localHoleIndex;

  const toggleCategory = (category: MeshDefectCategory) => {
    const next = activeCategory === category && activeHoleIndex === null ? null : category;
    if (p.onToggleCategory) {
      p.onToggleCategory(next);
    } else {
      setLocalCategory(next);
      setLocalHoleIndex(null);
    }
  };

  const toggleHoleHighlight = (holeIndex: number) => {
    const next = activeHoleIndex === holeIndex ? null : holeIndex;
    if (p.onToggleHoleHighlight) {
      p.onToggleHoleHighlight(next);
    } else {
      setLocalHoleIndex(next);
      setLocalCategory(next !== null ? 'holes' : null);
    }
  };

  const d = p.diagnosis;
  const s = p.steps;
  const r = p.report;
  const fill = typeof s.fill === 'object' ? s.fill : s.fill === false ? null : {};
  const solidEligibility = checkMeshDiagnosisEligibility(p.title, d);
  const defaultPlanarGuard = validateToBrepPlanarAngle(2.5, locale);
  const skip = new Set(fill?.skip ?? []);
  const set = (patch: Partial<MeshRepairSteps>) => p.onSteps({ ...s, ...patch });

  const remaining = estimateRemainingMeshDefects(d, s, r);
  const detectedCategories = MESH_DEFECT_CATEGORIES.filter(cat => remaining.detectedByCategory[cat] > 0);
  const remainingCategories = MESH_DEFECT_CATEGORIES.filter(cat => remaining.byCategory[cat] > 0);
  const activeMarkers = extractMeshDefectMarkers(d, activeCategory, s, r, { holeIndex: activeHoleIndex });

  const holes = [...d.holes].sort((a, b) => b.perimeter - a.perimeter);
  const toggleHole = (i: number, on: boolean) => {
    const next = new Set(skip);
    if (on) next.delete(i);
    else next.add(i);
    set({ fill: { ...fill, skip: [...next].sort((a, b) => a - b) } });
  };

  const summaryParts = [
    t('mesh.repair.summaryHeader', { triangles: d.triangles.toLocaleString('en-US') }),
    d.pieces > 1 ? t('mesh.repair.summaryPieces', { count: d.pieces }) : '',
  ].filter(Boolean);

  const reportDetails = r
    ? [
        r.welded ? t('mesh.repair.reportWelded', { count: r.welded }) : '',
        r.degenerateRemoved + r.duplicatesRemoved
          ? t('mesh.repair.reportDegenerate', { count: r.degenerateRemoved + r.duplicatesRemoved })
          : '',
        r.finsRemoved
          ? t('mesh.repair.reportFins', { count: r.finsRemoved, triangles: r.finTriangles })
          : '',
        r.flipped ? t('mesh.repair.reportFlipped', { count: r.flipped }) : '',
        r.holesFilled
          ? t('mesh.repair.reportHolesFilled', {
              count: r.holesFilled,
              triangles: r.fillTriangles.toLocaleString('en-US'),
              area: fmt(r.filledArea),
              perimeter: fmt(r.largestFilledPerimeter),
            })
          : '',
        r.floatersRemoved
          ? t('mesh.repair.reportFloaters', { count: r.floatersRemoved, volume: fmt(r.floaterVolume) })
          : '',
      ].filter(Boolean)
    : [];

  return (
    <div
      className="toast card recovery mesh-repair fixed! left-1/2! top-1/2! bottom-auto! -translate-x-1/2! -translate-y-1/2! z-30! w-[min(540px,calc(100vw-48px))]! max-w-none! max-h-[calc(100vh-48px)]! overflow-y-auto! shadow-2xl!"
      role="dialog"
      aria-label={t('mesh.repair.dialogAria')}
      data-mesh-repair-dialog="true"
    >
      <Icon name="healing" className="text-primary" />
      <div className="min-w-0 flex-1">
        <div className="toast-title">{p.title}</div>
        <div className="toast-hint">
          {detectedCategories.length > 0
            ? `${summaryParts.join(', ')}. ${t('mesh.repair.summaryFound', {
                problems: detectedCategories
                  .map(cat => `${t(DEFECT_LABEL_KEY[cat])} (${remaining.detectedByCategory[cat]})`)
                  .join(', '),
              })}`
            : repairStrings.closedAndCleanSummary(d.triangles)}
          {typeof p.surfaceAreaMm2 === 'number' && Number.isFinite(p.surfaceAreaMm2) && p.surfaceAreaMm2 > 0 && (
            <span className="ml-1.5 font-mono text-muted-foreground" data-mesh-repair-surface-area="true">
              · {t('mesh.repair.surfaceArea', { area: fmt(p.surfaceAreaMm2) })}
            </span>
          )}
        </div>

        {/* Real-time remaining defect summary bar */}
        {detectedCategories.length > 0 && (
          <div
            className="my-2 rounded-md border border-border/70 bg-muted/40 p-2 text-[12px]"
            data-mesh-repair-remaining="true"
            data-mesh-repair-remaining-count={remaining.totalRemaining}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={
                  remaining.totalRemaining > 0
                    ? 'font-semibold text-amber-700 dark:text-amber-300'
                    : 'font-semibold text-emerald-700 dark:text-emerald-300'
                }
              >
                {t(r ? 'mesh.repair.remainingChecked' : 'mesh.repair.remainingEstimated', {
                  count: remaining.totalRemaining,
                })}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {activeCategory
                  ? activeMarkers.length > 0
                    ? t('mesh.repair.highlightActive', { count: activeMarkers.length })
                    : t('mesh.repair.noLocationData')
                  : remaining.totalRemaining === 0
                    ? t('mesh.repair.remainingNone')
                    : t('mesh.repair.highlightHint')}
              </span>
            </div>

            <div
              className="mt-2 flex flex-wrap gap-1.5"
              role="group"
              aria-label={t('mesh.repair.defectListAria')}
            >
              {detectedCategories.map(category => {
                const isActive = activeCategory === category && activeHoleIndex === null;
                const countLeft = remaining.byCategory[category];
                const locationCount = extractMeshDefectMarkers(d, category, s, r).length;
                return (
                  <Button
                    key={category}
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-pressed={isActive}
                    data-mesh-defect-category={category}
                    data-mesh-defect-remaining={countLeft}
                    data-mesh-defect-locations={locationCount}
                    className={`h-auto min-h-7 gap-1.5 px-2 py-1 text-[12px] ${
                      isActive
                        ? 'border-primary bg-primary/15 text-foreground ring-1 ring-primary'
                        : 'border-border/70 bg-background/60 text-foreground'
                    }`}
                    onClick={() => toggleCategory(category)}
                  >
                    <span className={`inline-block size-2 shrink-0 rounded-full ${DEFECT_DOT_CLASS[category]}`} />
                    <span>{t(DEFECT_LABEL_KEY[category])}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {countLeft > 0
                        ? t('mesh.repair.remainingBadge', { remaining: countLeft })
                        : t('mesh.repair.willRepairBadge')}
                    </span>
                  </Button>
                );
              })}
            </div>
            {d.selfIntersections > 0 && (
              <div className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-300">
                {t('mesh.repair.notAutoRepaired')}
              </div>
            )}
          </div>
        )}

        <div className="repair-steps" role="group" aria-label={t('mesh.repair.stepsAria')}>
          <label>
            <input
              type="checkbox"
              className={TICK}
              aria-label={t('mesh.repair.step.degenerate')}
              checked={s.degenerate !== false}
              onChange={e => set({ degenerate: e.currentTarget.checked })}
            />
            <span>{t('mesh.repair.step.degenerate')}</span>
          </label>
          <label>
            <input
              type="checkbox"
              className={TICK}
              aria-label={t('mesh.repair.step.fins')}
              checked={s.fins !== false}
              onChange={e => set({ fins: e.currentTarget.checked })}
            />
            <span>{t('mesh.repair.step.fins')}</span>
          </label>
          <label>
            <input
              type="checkbox"
              className={TICK}
              aria-label={t('mesh.repair.step.orient')}
              checked={s.orient !== false}
              onChange={e => set({ orient: e.currentTarget.checked })}
            />
            <span>{t('mesh.repair.step.orient')}</span>
          </label>
          <label>
            <input
              type="checkbox"
              className={TICK}
              aria-label={t('mesh.repair.step.fill')}
              checked={!!fill}
              onChange={e => set({ fill: e.currentTarget.checked ? {} : false })}
            />
            <span>
              {d.holes.length > 0
                ? t('mesh.repair.step.fillWithCount', { count: d.holes.length })
                : t('mesh.repair.step.fill')}
            </span>
          </label>
          {fill && d.holes.length > 0 && (
            <div className="repair-holes">
              {holes.slice(0, LISTED).map(h => {
                const isHoleActive = activeHoleIndex === h.index;
                return (
                  <div key={h.index} className="flex items-center justify-between gap-2">
                    <label className="min-w-0 flex-1">
                      <input
                        type="checkbox"
                        className={TICK}
                        aria-label={t('mesh.repair.step.holeRow', {
                          index: h.index + 1,
                          edges: h.edges,
                          perimeter: fmt(h.perimeter),
                        })}
                        checked={!skip.has(h.index)}
                        onChange={e => toggleHole(h.index, e.currentTarget.checked)}
                      />
                      <span className="truncate">
                        {t('mesh.repair.step.holeRow', {
                          index: h.index + 1,
                          edges: h.edges,
                          perimeter: fmt(h.perimeter),
                        })}
                      </span>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-pressed={isHoleActive}
                      data-mesh-defect-hole={h.index}
                      className={`h-6 shrink-0 px-2 text-[11px] ${
                        isHoleActive
                          ? 'border-primary bg-primary/15 text-foreground'
                          : 'border-border/60 text-muted-foreground'
                      }`}
                      onClick={() => toggleHoleHighlight(h.index)}
                    >
                      {isHoleActive ? t('mesh.repair.highlightingHole') : t('mesh.repair.highlightHole')}
                    </Button>
                  </div>
                );
              })}
              {holes.length > LISTED && (
                <span className="muted">
                  {t('mesh.repair.step.moreHoles', { count: holes.length - LISTED })}
                </span>
              )}
              <label>
                <input
                  type="checkbox"
                  className={TICK}
                  aria-label={t('mesh.repair.step.coarserFill')}
                  checked={(fill.coarseness ?? 1) > 1}
                  onChange={e => set({ fill: { ...fill, coarseness: e.currentTarget.checked ? 2 : 1 } })}
                />
                <span>{t('mesh.repair.step.coarserFill')}</span>
              </label>
            </div>
          )}
          <label>
            <input
              type="checkbox"
              className={TICK}
              aria-label={t('mesh.repair.step.floaters')}
              checked={s.floaters !== false}
              onChange={e => set({ floaters: e.currentTarget.checked ? { minFraction: 0.01 } : false })}
            />
            <span>
              {d.floaters > 0
                ? t('mesh.repair.step.floatersWithCount', { count: d.floaters })
                : t('mesh.repair.step.floaters')}
            </span>
          </label>
        </div>

        {r && (
          <div className="toast-hint repair-report" aria-label={t('mesh.repair.reportAria')}>
            <div>
              {t('mesh.repair.reportPrefix', {
                details: reportDetails.length > 0 ? reportDetails.join('; ') : t('mesh.repair.reportNothing'),
              })}{' '}
              {r.closed ? t('mesh.repair.reportClosed') : t('mesh.repair.reportOpen')}
            </div>
            {remainingCategories.length > 0 && (
              <div className="mt-1.5 flex flex-col gap-1" data-mesh-repair-post-remaining="true">
                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  {t('mesh.repair.remainingDefectsHeading')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {remainingCategories.map(cat => {
                    const isActive = activeCategory === cat && activeHoleIndex === null;
                    return (
                      <Button
                        key={`rem-${cat}`}
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-pressed={isActive}
                        data-mesh-defect-remaining-category={cat}
                        className={`h-6 gap-1 px-2 text-[11px] ${
                          isActive
                            ? 'border-primary bg-primary/15 text-foreground'
                            : 'border-border/70 text-foreground'
                        }`}
                        onClick={() => toggleCategory(cat)}
                      >
                        <span className={`inline-block size-2 rounded-full ${DEFECT_DOT_CLASS[cat]}`} />
                        <span>{t(DEFECT_LABEL_KEY[cat])}</span>
                        <span className="font-mono">({remaining.byCategory[cat]})</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <div
          className="my-1.5 rounded border border-border/60 bg-muted/30 p-2 text-[12px]"
          data-convergent-mesh-eligibility={solidEligibility.ok ? 'ready' : 'blocked'}
          data-planar-angle-bounds={`${TO_BREP_PLANAR_ANGLE_MIN_DEG}-${TO_BREP_PLANAR_ANGLE_MAX_DEG}`}
          data-planar-guard-ready={defaultPlanarGuard.valid ? 'true' : 'false'}
        >
          <div className="font-semibold text-foreground">{t('mesh.convert.title')}</div>
          {solidEligibility.ok ? (
            <div className="text-emerald-700 dark:text-emerald-300">
              {t('mesh.convert.eligible', { count: solidEligibility.triangleCount })}
            </div>
          ) : (
            <div className="flex flex-col gap-0.5 text-amber-700 dark:text-amber-300">
              <div>{t('mesh.convert.blocked')}</div>
              <ul className="list-disc pl-4">
                {solidEligibility.reasons.map(reason => (
                  <li key={reason.key}>{t(reason.key, reason.params ? { ...reason.params } : undefined)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {r ? (
            <Button variant="default" disabled={p.busy} onClick={p.onApply}>
              {r.closed || r.nonManifoldEdgesLeft === 0 ? repairStrings.applyRepair : t('mesh.repair.apply')}
            </Button>
          ) : (
            <Button variant="default" disabled={p.busy} onClick={p.onCheck}>
              {repairStrings.checkRepair}
            </Button>
          )}
          {r && (
            <Button variant="ghost" disabled={p.busy} onClick={p.onCheck}>
              {t('mesh.repair.checkAgain')}
            </Button>
          )}
          {p.onAsIs && (
            <Button variant="ghost" disabled={p.busy} onClick={p.onAsIs}>
              {p.asIsLabel}
            </Button>
          )}
          <Button variant="ghost" disabled={p.busy} onClick={p.onCancel}>
            {repairStrings.cancel}
          </Button>
        </div>
      </div>
    </div>
  );
}
