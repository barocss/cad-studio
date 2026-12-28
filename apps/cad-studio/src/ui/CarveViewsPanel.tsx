import { Icon } from './atoms';
import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  autoAlignCarveSketches,
  buildCarvePresetDoc,
  buildCarveSolidDoc,
  CARVE_SLOT_META,
  CARVE_STARTER_PRESETS,
  checkCarveViewOverlap,
  findExistingCarveNodeIndex,
  listCarvableSketches,
  type CarvePresetId,
  type CarveSlotConfig,
  type CarveViewSlotId,
} from '../app/carveSolidModel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface CarveViewsPanelProps {
  readonly doc: StudioDoc;
  readonly slots: CarveSlotConfig;
  readonly onChangeSlots: (next: CarveSlotConfig) => void;
  readonly onStartSketchOnPlane: (slot: CarveViewSlotId) => void;
  readonly onEditSketchNode: (nodeIndex: number) => void;
  readonly onCommitDoc: (nextDoc: StudioDoc) => boolean;
  readonly onNotify: (title: string, hint?: string) => void;
  readonly onClose: () => void;
}

const SOFT_FILLET_CHIPS: readonly number[] = Object.freeze([0, 0.8, 1.5, 2.5]);
const SLOT_ORDER: readonly CarveViewSlotId[] = Object.freeze(['front-xz', 'side-yz', 'top-xy']);

const SLOT_I18N: Readonly<Record<CarveViewSlotId, { readonly label: StudioI18nKey; readonly short: StudioI18nKey }>> = Object.freeze({
  'front-xz': Object.freeze({ label: 'carve.slotFront', short: 'carve.shortFront' }),
  'side-yz': Object.freeze({ label: 'carve.slotSide', short: 'carve.shortSide' }),
  'top-xy': Object.freeze({ label: 'carve.slotTop', short: 'carve.shortTop' }),
});

const PRESET_I18N: Readonly<Record<CarvePresetId, {
  readonly title: StudioI18nKey;
  readonly badge: StudioI18nKey;
  readonly sub: StudioI18nKey;
}>> = Object.freeze({
  'concept-car': Object.freeze({ title: 'carve.presetCarTitle', badge: 'carve.presetCarBadge', sub: 'carve.presetCarSub' }),
  'ergonomic-mouse': Object.freeze({ title: 'carve.presetMouseTitle', badge: 'carve.presetMouseBadge', sub: 'carve.presetMouseSub' }),
  'sculpted-chess': Object.freeze({ title: 'carve.presetEmblemTitle', badge: 'carve.presetEmblemBadge', sub: 'carve.presetEmblemSub' }),
});

/**
 * Interactive Multi-View Silhouette Carving Panel (`Carve Solid / 다방향 조각`, Issues #115 & #173):
 * - 3 Directional Slots (`Front XZ`, `Side YZ`, optional `Top XY`) with 1-click `+ Sketch` & `Edit`
 * - In-place `2-View → 3-View` & Soft-Fillet upgrade (no duplicate `BODIES 2`) + optional `+ New Carve`
 * - Clean human-readable body names (`Carve 2-View` / `Carve 3-View`, localized)
 * - Honest Soft-Carve Edge Rounding feedback (decimal `R`, 0–5 mm)
 * - 100% EN/KO JSON i18n
 */
export function CarveViewsPanel({
  doc,
  slots,
  onChangeSlots,
  onStartSketchOnPlane,
  onEditSketchNode,
  onCommitDoc,
  onNotify,
  onClose,
}: CarveViewsPanelProps) {
  const t = useStudioT();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const carvableSketches = useMemo(() => listCarvableSketches(doc), [doc]);
  const overlapIssues = useMemo(() => checkCarveViewOverlap(doc, slots), [doc, slots]);

  const getSlotIndex = (slotId: CarveViewSlotId): number | null => {
    if (slotId === 'front-xz') return slots.frontSketchIndex;
    if (slotId === 'side-yz') return slots.sideSketchIndex;
    return slots.topSketchIndex;
  };

  const setSlotIndex = (slotId: CarveViewSlotId, value: number | null) => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (slotId === 'front-xz') {
      onChangeSlots({ ...slots, frontSketchIndex: value });
    } else if (slotId === 'side-yz') {
      onChangeSlots({ ...slots, sideSketchIndex: value });
    } else {
      onChangeSlots({ ...slots, topSketchIndex: value });
    }
  };

  const assignedIndices = useMemo(() => {
    const out: number[] = [];
    if (slots.frontSketchIndex !== null) out.push(slots.frontSketchIndex);
    if (slots.sideSketchIndex !== null && !out.includes(slots.sideSketchIndex)) out.push(slots.sideSketchIndex);
    if (slots.topSketchIndex !== null && !out.includes(slots.topSketchIndex)) out.push(slots.topSketchIndex);
    return out;
  }, [slots.frontSketchIndex, slots.sideSketchIndex, slots.topSketchIndex]);

  const assignedCount = assignedIndices.length;
  const existingCarveIdx = useMemo(
    () => (assignedCount >= 2 ? findExistingCarveNodeIndex(doc, assignedIndices) : -1),
    [doc, assignedCount, assignedIndices],
  );
  const willUpgradeInPlace = existingCarveIdx >= 0;

  const handleAutoAlign = () => {
    const res = autoAlignCarveSketches(doc, slots);
    if (res.alignedCount === 0) {
      setStatusMsg(t('carve.alreadyCentered'));
      return;
    }
    if (onCommitDoc(res.doc)) {
      setErrorMsg(null);
      setStatusMsg(t('carve.alignedStatus', { count: res.alignedCount }));
      onNotify(
        t('carve.alignedToastTitle'),
        t('carve.alignedToastHint', { count: res.alignedCount }),
      );
    }
  };

  const runCarveBuild = (createNew: boolean) => {
    setErrorMsg(null);
    const bodyName = assignedCount >= 3 ? t('carve.bodyName3') : t('carve.bodyName2');
    const res = buildCarveSolidDoc(doc, slots, { createNew, bodyName });
    if (!res.ok) {
      setErrorMsg(res.reason);
      return;
    }
    if (onCommitDoc(res.doc)) {
      onChangeSlots(res.updatedSlots);
      const volCm3 = ((res.body.volume ?? 0) / 1000).toFixed(2);
      const msg = res.filletStatus === 'applied'
        ? t('carve.statusFilletApplied', { r: res.appliedFilletRadius, vol: volCm3 })
        : res.filletStatus === 'fallback'
          ? t('carve.statusFilletFallback', { r: slots.softFilletRadius, vol: volCm3 })
          : res.upgradedInPlace
            ? t('carve.statusUpdatedCrisp', { name: bodyName, vol: volCm3 })
            : t('carve.statusCrisp', { vol: volCm3 });
      setStatusMsg(msg);
      onNotify(
        res.upgradedInPlace ? t('carve.toastUpdatedTitle') : t('carve.toastCarvedTitle'),
        msg,
      );
    }
  };

  const handleLoadPreset = (presetId: CarvePresetId) => {
    setErrorMsg(null);
    try {
      const preset = CARVE_STARTER_PRESETS.find(p => p.id === presetId);
      const built = buildCarvePresetDoc(presetId, slots.softFilletRadius || (preset?.defaultFilletRadius ?? 0));
      if (onCommitDoc(built.doc)) {
        onChangeSlots(built.config);
        const volCm3 = ((built.result.body.volume ?? 0) / 1000).toFixed(2);
        const pKeys = PRESET_I18N[presetId];
        const title = t(pKeys.title);
        const badge = t(pKeys.badge);
        const msg = t('carve.presetLoadedStatus', { title, vol: volCm3 });
        setStatusMsg(msg);
        onNotify(
          t('carve.presetLoadedTitle', { title }),
          t('carve.presetLoadedHint', { badge, vol: volCm3 }),
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('carve.presetError'));
    }
  };

  const primaryLabel = willUpgradeInPlace
    ? (assignedCount === 3 ? t('carve.update3View') : t('carve.update2View'))
    : (assignedCount === 3 ? t('carve.apply3View') : t('carve.apply2View'));

  return (
    <section
      className="flex flex-col gap-3 p-3 text-xs"
      aria-label={t('carve.panelAria')}
      data-carve-views-panel="true"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold tracking-wide text-foreground">
            {t('carve.panelTitle')}
          </span>
          <Badge variant="secondary" className="text-[10px]">
            {t('carve.badgeViews')}
          </Badge>
        </div>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-label={t('carve.closeAria')}
          onClick={onClose}
        >
          <Icon name="close" small />
        </Button>
      </div>

      <p className="text-[11px] leading-snug text-muted-foreground">
        <strong className="text-foreground">{t('carve.formula')}</strong> — {t('carve.description')}
      </p>

      {/* 3 Directional View Slots */}
      <div className="flex flex-col gap-2" role="group" aria-label={t('carve.slotsAria')}>
        {SLOT_ORDER.map(slotId => {
          const meta = CARVE_SLOT_META[slotId];
          const slotKeys = SLOT_I18N[slotId];
          const slotLabel = t(slotKeys.label);
          const slotShort = t(slotKeys.short);
          const selectedIdx = getSlotIndex(slotId);
          return (
            <div
              key={slotId}
              className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2"
              data-carve-slot={slotId}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-foreground">{slotLabel}</span>
                <div className="flex items-center gap-1">
                  {selectedIdx !== null && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px]"
                      data-carve-edit-slot={slotId}
                      onClick={() => onEditSketchNode(selectedIdx)}
                    >
                      {t('carve.editBtn')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 px-2 text-[10px]"
                    data-carve-new-sketch={slotId}
                    onClick={() => onStartSketchOnPlane(slotId)}
                  >
                    {t('carve.newSketchBtn', { plane: slotShort })}
                  </Button>
                </div>
              </div>
              <Select
                value={selectedIdx === null ? '__none__' : String(selectedIdx)}
                onValueChange={raw => setSlotIndex(slotId, raw === '__none__' ? null : Number(raw))}
              >
                <SelectTrigger size="sm" className="w-full" aria-label={slotLabel}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    {meta.optional ? t('carve.noneOptional') : t('carve.selectSketch')}
                  </SelectItem>
                  {carvableSketches.map(sk => (
                    <SelectItem key={sk.nodeIndex} value={String(sk.nodeIndex)}>
                      {sk.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>

      {/* Overlap Check & 1-Click Auto-Align */}
      {assignedCount >= 2 && overlapIssues.length > 0 ? (
        <div
          className="flex flex-col gap-1.5 rounded-md border border-amber-500/45 bg-amber-500/10 p-2 text-[11px]"
          role="alert"
          data-carve-overlap-warning="true"
        >
          <div className="font-medium text-amber-300">
            {t('carve.overlapTitle', { axis: overlapIssues[0].axis })}
          </div>
          <div className="text-muted-foreground">{overlapIssues[0].message}</div>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="w-full"
            data-carve-auto-align="true"
            onClick={handleAutoAlign}
          >
            {t('carve.autoAlignBtn')}
          </Button>
        </div>
      ) : assignedCount >= 2 ? (
        <div
          className="flex items-center justify-between rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300"
          data-carve-overlap-ok="true"
        >
          <span>{t('carve.alignedOk')}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5 px-1.5 text-[10px]"
            data-carve-auto-align="true"
            onClick={handleAutoAlign}
          >
            {t('carve.centerBtn')}
          </Button>
        </div>
      ) : null}

      {/* Soft-Carve Edge Rounding (Fillet R, 0–5 mm) */}
      <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-foreground">{t('carve.softFilletLabel')}</span>
          <Input
            type="number"
            min={0}
            max={5}
            step={0.1}
            aria-label={t('carve.softFilletAria')}
            className="h-6 w-20 text-right font-mono text-[11px]"
            value={String(slots.softFilletRadius)}
            onChange={e => {
              const v = Number(e.target.value);
              const clamped = Number.isFinite(v) ? Math.max(0, Math.min(5, Math.round(v * 10) / 10)) : 0;
              onChangeSlots({ ...slots, softFilletRadius: clamped });
            }}
          />
        </div>
        <div className="grid grid-cols-4 gap-1">
          {SOFT_FILLET_CHIPS.map(r => (
            <Button
              key={r}
              type="button"
              size="xs"
              variant={Math.abs(slots.softFilletRadius - r) < 0.05 ? 'default' : 'outline'}
              className="h-6 text-[10px]"
              onClick={() => onChangeSlots({ ...slots, softFilletRadius: r })}
            >
              {r === 0 ? t('carve.crispChip') : `R${r}`}
            </Button>
          ))}
        </div>
      </div>

      {/* Primary Action (+ optional New Carve when upgrading in-place) */}
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="default"
          className="flex-1 font-medium"
          disabled={assignedCount < 2}
          data-carve-apply="true"
          onClick={() => runCarveBuild(false)}
        >
          {primaryLabel}
        </Button>
        {willUpgradeInPlace && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0 text-[11px]"
            disabled={assignedCount < 2}
            data-carve-new-body="true"
            onClick={() => runCarveBuild(true)}
          >
            {t('carve.newCarveBtn')}
          </Button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-md border border-destructive/45 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive" role="alert">
          {errorMsg}
        </div>
      )}
      {statusMsg && !errorMsg && (
        <div className="rounded-md border border-sky-400/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200" data-carve-status="true">
          {statusMsg}
        </div>
      )}

      {/* 1-Click Starter Carve Presets */}
      <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t('carve.presetsHeading')}
        </div>
        <div className="flex flex-col gap-1.5">
          {CARVE_STARTER_PRESETS.map(preset => {
            const pKeys = PRESET_I18N[preset.id];
            return (
              <Button
                key={preset.id}
                type="button"
                size="sm"
                variant="outline"
                className="h-auto flex-col items-start gap-0.5 px-2.5 py-2 text-left"
                data-carve-preset={preset.id}
                onClick={() => handleLoadPreset(preset.id)}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">{t(pKeys.title)}</span>
                  <Badge variant="secondary" className="text-[9px]">
                    {t(pKeys.badge)}
                  </Badge>
                </div>
                <span className="text-[10px] font-normal text-muted-foreground">{t(pKeys.sub)}</span>
              </Button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
