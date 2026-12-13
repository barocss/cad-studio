import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  autoAlignCarveSketches,
  buildCarvePresetDoc,
  buildCarveSolidDoc,
  CARVE_SLOT_META,
  CARVE_STARTER_PRESETS,
  checkCarveViewOverlap,
  listCarvableSketches,
  type CarvePresetId,
  type CarveSlotConfig,
  type CarveViewSlotId,
} from '../app/carveSolidModel';
import { useStudioT } from '../i18n/StudioLocaleContext';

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

/**
 * Interactive Multi-View Silhouette Carving Panel (`Carve Solid / 다방향 조각`, Issue #115):
 * - 3 Directional Slots (`Front XZ`, `Side YZ`, optional `Top XY`) with 1-click `+ Sketch` & `Edit`
 * - Automatic shared-axis overlap check & 1-click `Auto-Align Centers`
 * - Soft-Carve Edge Rounding (`Fillet R`, 0–5 mm)
 * - 1-Click Starter Presets (`Concept Car`, `Ergonomic Mouse`, `Sculpted Emblem`)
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

  const assignedCount =
    (slots.frontSketchIndex !== null ? 1 : 0) +
    (slots.sideSketchIndex !== null ? 1 : 0) +
    (slots.topSketchIndex !== null ? 1 : 0);

  const handleAutoAlign = () => {
    const res = autoAlignCarveSketches(doc, slots);
    if (res.alignedCount === 0) {
      setStatusMsg('Directional sketches are already centered.');
      return;
    }
    if (onCommitDoc(res.doc)) {
      setErrorMsg(null);
      setStatusMsg(`Aligned ${res.alignedCount} directional sketch center${res.alignedCount === 1 ? '' : 's'}.`);
      onNotify('Auto-Aligned Carve Views', `Centered ${res.alignedCount} sketch plane${res.alignedCount === 1 ? '' : 's'} on shared axes`);
    }
  };

  const handleCarveApply = () => {
    setErrorMsg(null);
    const res = buildCarveSolidDoc(doc, slots);
    if (!res.ok) {
      setErrorMsg(res.reason);
      return;
    }
    if (onCommitDoc(res.doc)) {
      const volCm3 = ((res.body.volume ?? 0) / 1000).toFixed(2);
      const msg = res.filletNote
        ? `Carved solid (${volCm3} cm³) · ${res.filletNote}`
        : `Carved parametric solid (${volCm3} cm³) — edit any source sketch to update live`;
      setStatusMsg(msg);
      onNotify('Carved 3D Solid', msg);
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
        const msg = `${preset?.title ?? presetId} carved (${volCm3} cm³) — click Edit on any view to sculpt live!`;
        setStatusMsg(msg);
        onNotify(`Loaded ${preset?.title ?? presetId}`, `${preset?.badge ?? ''} · ${volCm3} cm³ real B-Rep solid`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not build starter preset.');
    }
  };

  return (
    <section
      className="flex flex-col gap-3 p-3 text-xs"
      aria-label="Carve Solid multi-view sculpting"
      data-carve-views-panel="true"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold tracking-wide text-foreground">
            {t('cmd.carve').toUpperCase()} SOLID
          </span>
          <Badge variant="secondary" className="text-[10px]">
            2/3-View
          </Badge>
        </div>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-label="Close Carve Solid panel"
          onClick={onClose}
        >
          ×
        </Button>
      </div>

      <p className="text-[11px] leading-snug text-muted-foreground">
        Intersect 2 or 3 orthogonal 2D silhouettes (<strong className="text-foreground">Front XZ ∩ Side YZ ∩ Top XY</strong>) into a live parametric B-Rep solid.
      </p>

      {/* 3 Directional View Slots */}
      <div className="flex flex-col gap-2" role="group" aria-label="Directional sketch slots">
        {SLOT_ORDER.map(slotId => {
          const meta = CARVE_SLOT_META[slotId];
          const selectedIdx = getSlotIndex(slotId);
          return (
            <div
              key={slotId}
              className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2"
              data-carve-slot={slotId}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-foreground">{meta.label}</span>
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
                      Edit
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
                    + Sketch {meta.shortLabel}
                  </Button>
                </div>
              </div>
              <NativeSelect
                aria-label={`${meta.label} sketch`}
                value={selectedIdx === null ? '' : String(selectedIdx)}
                onChange={e => {
                  const raw = e.target.value;
                  setSlotIndex(slotId, raw === '' ? null : Number(raw));
                }}
              >
                <option value="">
                  {meta.optional ? 'None (2-View Carve)' : 'Select closed sketch…'}
                </option>
                {carvableSketches.map(sk => (
                  <option key={sk.nodeIndex} value={String(sk.nodeIndex)}>
                    {sk.name}
                  </option>
                ))}
              </NativeSelect>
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
          <div className="font-medium text-amber-300">Views do not overlap on {overlapIssues[0].axis}</div>
          <div className="text-muted-foreground">{overlapIssues[0].message}</div>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="w-full"
            data-carve-auto-align="true"
            onClick={handleAutoAlign}
          >
            Auto-Align View Centers
          </Button>
        </div>
      ) : assignedCount >= 2 ? (
        <div
          className="flex items-center justify-between rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300"
          data-carve-overlap-ok="true"
        >
          <span>✓ Directional silhouettes aligned</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5 px-1.5 text-[10px]"
            data-carve-auto-align="true"
            onClick={handleAutoAlign}
          >
            Center
          </Button>
        </div>
      ) : null}

      {/* Soft-Carve Edge Rounding (Fillet R, 0–5 mm) */}
      <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-foreground">Soft-Carve Fillet R (mm)</span>
          <Input
            type="number"
            min={0}
            max={5}
            step={0.2}
            aria-label="Soft-Carve Fillet Radius"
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
              {r === 0 ? 'Crisp' : `R${r}`}
            </Button>
          ))}
        </div>
      </div>

      {/* Primary Action */}
      <Button
        type="button"
        size="sm"
        variant="default"
        className="w-full font-medium"
        disabled={assignedCount < 2}
        data-carve-apply="true"
        onClick={handleCarveApply}
      >
        {assignedCount === 3 ? 'Carve 3-View Solid' : 'Carve 2-View Solid'}
      </Button>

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
          1-Click Starter Carve Presets
        </div>
        <div className="flex flex-col gap-1.5">
          {CARVE_STARTER_PRESETS.map(preset => (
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
                <span className="text-xs font-medium text-foreground">{preset.title}</span>
                <Badge variant="secondary" className="text-[9px]">
                  {preset.badge}
                </Badge>
              </div>
              <span className="text-[10px] font-normal text-muted-foreground">{preset.subtitle}</span>
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
