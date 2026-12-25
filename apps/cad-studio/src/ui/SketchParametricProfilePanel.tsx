import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import {
  evaluateParametricProfileDraft,
  type ParametricProfileBuildResult,
  type ParametricProfileDraftState,
  type ParametricSketchProfileKind,
  type SelectedParametricProfileGroup,
} from '../sketch/sketchParametricProfiles';
import { SketchFlyoutIcon, type SketchFlyoutIconId } from './sketchFlyoutIcons';

export function parametricProfileKindLabelKey(kind: ParametricSketchProfileKind): StudioMessageKey {
  switch (kind) {
    case 'involute-gear':
      return 'sketch.parametricProfile.kind.involute-gear';
    case 'bolt-circle':
      return 'sketch.parametricProfile.kind.bolt-circle';
    case 'keyway-shaft':
      return 'sketch.parametricProfile.kind.keyway-shaft';
    case 'hex-nut':
      return 'sketch.parametricProfile.kind.hex-nut';
  }
}

export function parametricProfileIconId(kind: ParametricSketchProfileKind): SketchFlyoutIconId {
  switch (kind) {
    case 'involute-gear':
      return 'parametric-involute-gear';
    case 'bolt-circle':
      return 'parametric-bolt-circle';
    case 'keyway-shaft':
      return 'parametric-keyway-shaft';
    case 'hex-nut':
      return 'parametric-hex-nut';
  }
}

function fmtMetric(v: number): string {
  return String(Math.round(v * 100) / 100);
}

function formatSummaryLine(
  t: (key: StudioMessageKey, vars?: Record<string, string | number>) => string,
  result: ParametricProfileBuildResult,
): string {
  const s = result.summary;
  switch (s.kind) {
    case 'involute-gear':
      return t('sketch.parametricProfile.summary.gear', {
        pitch: fmtMetric(s.pitchDiameter),
        tip: fmtMetric(s.addendumDiameter),
        root: fmtMetric(s.rootDiameter),
      });
    case 'bolt-circle':
      return t('sketch.parametricProfile.summary.boltCircle', {
        count: s.activeHoleCount,
        hole: fmtMetric(s.holeDiameter),
        pcd: fmtMetric(s.pcd),
        chord: fmtMetric(s.chordSpacing),
      });
    case 'keyway-shaft':
      return t('sketch.parametricProfile.summary.keyway', {
        mode: t(
          s.mode === 'shaft'
            ? 'sketch.parametricProfile.field.modeShaft'
            : 'sketch.parametricProfile.field.modeHub',
        ),
        dia: fmtMetric(s.diameter),
        kw: fmtMetric(s.keyWidth),
        kd: fmtMetric(s.keyDepth),
      });
    case 'hex-nut':
      return t('sketch.parametricProfile.summary.hexNut', {
        af: fmtMetric(s.acrossFlats),
        ac: fmtMetric(s.acrossCorners),
      });
  }
}

export interface SketchParametricProfileEditCardProps {
  readonly group: SelectedParametricProfileGroup;
  readonly onEdit: () => void;
}

export function SketchParametricProfileEditCard({ group, onEdit }: SketchParametricProfileEditCardProps) {
  const t = useStudioT();
  const kindLabel = t(parametricProfileKindLabelKey(group.meta.kind));
  const iconId = parametricProfileIconId(group.meta.kind);

  return (
    <div
      className="mb-2 flex flex-col gap-1.5 rounded-md border border-primary/35 bg-primary/10 px-2.5 py-2"
      data-sketch-parametric-profile-card="true"
      data-sketch-parametric-profile-kind={group.meta.kind}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <SketchFlyoutIcon id={iconId} className="text-foreground" />
          <span className="truncate text-[12px] font-semibold text-foreground">{kindLabel}</span>
        </div>
        <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
          {t('sketch.parametricProfile.badge')}
        </Badge>
      </div>
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="h-7 w-full text-[12px]"
        data-sketch-edit-parametric-profile="true"
        onClick={onEdit}
      >
        {t('sketch.parametricProfile.editButton')}
      </Button>
    </div>
  );
}

export interface SketchParametricProfilePanelProps {
  readonly draft: ParametricProfileDraftState;
  readonly onChangeDraft: (next: ParametricProfileDraftState) => void;
  readonly onApply: (draft: ParametricProfileDraftState) => void;
  readonly onCancel: () => void;
}

export function SketchParametricProfilePanel({
  draft,
  onChangeDraft,
  onApply,
  onCancel,
}: SketchParametricProfilePanelProps) {
  const t = useStudioT();
  const evaluation = useMemo(() => evaluateParametricProfileDraft(draft), [draft]);
  const kindLabel = t(parametricProfileKindLabelKey(draft.kind));
  const iconId = parametricProfileIconId(draft.kind);

  const patch = (partial: Partial<ParametricProfileDraftState>) => {
    onChangeDraft({ ...draft, ...partial });
  };

  return (
    <div
      className="mb-2.5 flex flex-col gap-2 rounded-md border border-primary/40 bg-card/85 p-2.5 shadow-sm"
      data-sketch-parametric-profile-panel="true"
      data-sketch-parametric-profile-kind={draft.kind}
      data-sketch-parametric-profile-mode={draft.mode}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <SketchFlyoutIcon id={iconId} className="text-foreground" />
          <span className="truncate text-[13px] font-semibold text-foreground">{kindLabel}</span>
        </div>
        <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
          {t('sketch.parametricProfile.badge')}
        </Badge>
      </div>

      {draft.kind === 'involute-gear' && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.module')}</span>
            <Input
              type="number"
              step="0.25"
              value={draft.module}
              aria-label={t('sketch.parametricProfile.field.module')}
              data-parametric-field="module"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ module: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.teeth')}</span>
            <Input
              type="number"
              step="1"
              value={draft.teeth}
              aria-label={t('sketch.parametricProfile.field.teeth')}
              data-parametric-field="teeth"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ teeth: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.pressureAngleDeg')}</span>
            <Input
              type="number"
              step="0.5"
              value={draft.pressureAngleDeg}
              aria-label={t('sketch.parametricProfile.field.pressureAngleDeg')}
              data-parametric-field="pressureAngleDeg"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ pressureAngleDeg: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.boreDiameter')}</span>
            <Input
              type="number"
              step="1"
              value={draft.boreDiameter}
              aria-label={t('sketch.parametricProfile.field.boreDiameter')}
              data-parametric-field="boreDiameter"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ boreDiameter: e.target.value })}
            />
          </label>
          <div className="col-span-2 flex items-center justify-between gap-2 rounded border border-border/60 bg-muted/20 px-2 py-1">
            <span className="text-[12px] text-foreground">
              {t('sketch.parametricProfile.field.keyway')}
            </span>
            <Switch
              checked={draft.keyway}
              aria-label={t('sketch.parametricProfile.field.keyway')}
              data-parametric-field="keyway"
              onCheckedChange={checked => patch({ keyway: checked })}
            />
          </div>
        </div>
      )}

      {draft.kind === 'bolt-circle' && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.pcd')}</span>
            <Input
              type="number"
              step="1"
              value={draft.pcd}
              aria-label={t('sketch.parametricProfile.field.pcd')}
              data-parametric-field="pcd"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ pcd: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.holeDiameter')}</span>
            <Input
              type="number"
              step="0.5"
              value={draft.holeDiameter}
              aria-label={t('sketch.parametricProfile.field.holeDiameter')}
              data-parametric-field="holeDiameter"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ holeDiameter: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.count')}</span>
            <Input
              type="number"
              step="1"
              value={draft.count}
              aria-label={t('sketch.parametricProfile.field.count')}
              data-parametric-field="count"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ count: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.startAngleDeg')}</span>
            <Input
              type="number"
              step="5"
              value={draft.startAngleDeg}
              aria-label={t('sketch.parametricProfile.field.startAngleDeg')}
              data-parametric-field="startAngleDeg"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ startAngleDeg: e.target.value, rotationDeg: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.centerHoleDiameter')}</span>
            <Input
              type="number"
              step="1"
              value={draft.centerHoleDiameter}
              aria-label={t('sketch.parametricProfile.field.centerHoleDiameter')}
              data-parametric-field="centerHoleDiameter"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ centerHoleDiameter: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.outerDiameter')}</span>
            <Input
              type="number"
              step="1"
              value={draft.outerDiameter}
              aria-label={t('sketch.parametricProfile.field.outerDiameter')}
              data-parametric-field="outerDiameter"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ outerDiameter: e.target.value })}
            />
          </label>
        </div>
      )}

      {draft.kind === 'keyway-shaft' && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="col-span-2 flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.diameter')}</span>
            <Input
              type="number"
              step="1"
              value={draft.diameter}
              aria-label={t('sketch.parametricProfile.field.diameter')}
              data-parametric-field="diameter"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ diameter: e.target.value })}
            />
          </label>
          <div className="col-span-2 flex flex-col gap-1">
            <span className="text-[12px] text-muted-foreground">
              {t('sketch.parametricProfile.field.mode')}
            </span>
            <div className="grid grid-cols-2 gap-1">
              {(['shaft', 'hub'] as const).map(mode => {
                const active = draft.keywayMode === mode;
                return (
                  <Button
                    key={mode}
                    type="button"
                    size="xs"
                    variant="outline"
                    aria-pressed={active}
                    data-parametric-mode={mode}
                    className={
                      active
                        ? 'h-7 border-primary bg-primary/15 text-[12px] font-medium text-foreground'
                        : 'h-7 border-border/70 bg-transparent text-[12px] text-muted-foreground'
                    }
                    onClick={() => patch({ keywayMode: mode })}
                  >
                    {t(
                      mode === 'shaft'
                        ? 'sketch.parametricProfile.field.modeShaft'
                        : 'sketch.parametricProfile.field.modeHub',
                    )}
                  </Button>
                );
              })}
            </div>
          </div>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.keyWidth')}</span>
            <Input
              type="number"
              step="0.5"
              placeholder={t('sketch.parametricProfile.field.autoDin6885')}
              value={draft.keyWidth}
              aria-label={t('sketch.parametricProfile.field.keyWidth')}
              data-parametric-field="keyWidth"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ keyWidth: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.keyDepth')}</span>
            <Input
              type="number"
              step="0.5"
              placeholder={t('sketch.parametricProfile.field.autoDin6885')}
              value={draft.keyDepth}
              aria-label={t('sketch.parametricProfile.field.keyDepth')}
              data-parametric-field="keyDepth"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ keyDepth: e.target.value })}
            />
          </label>
        </div>
      )}

      {draft.kind === 'hex-nut' && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.acrossFlats')}</span>
            <Input
              type="number"
              step="1"
              value={draft.acrossFlats}
              aria-label={t('sketch.parametricProfile.field.acrossFlats')}
              data-parametric-field="acrossFlats"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ acrossFlats: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.boreDiameter')}</span>
            <Input
              type="number"
              step="0.5"
              value={draft.boreDiameter}
              aria-label={t('sketch.parametricProfile.field.boreDiameter')}
              data-parametric-field="boreDiameter"
              className="h-7 px-2 text-[12px]"
              onChange={e => patch({ boreDiameter: e.target.value })}
            />
          </label>
        </div>
      )}

      {/* Shared placement fields */}
      <div className="grid grid-cols-3 gap-1.5 border-t border-border/50 pt-2">
        <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
          <span>{t('sketch.parametricProfile.field.centerX')}</span>
          <Input
            type="number"
            step="1"
            value={draft.centerX}
            aria-label={t('sketch.parametricProfile.field.centerX')}
            data-parametric-field="centerX"
            className="h-7 px-1.5 text-[12px]"
            onChange={e => patch({ centerX: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
          <span>{t('sketch.parametricProfile.field.centerY')}</span>
          <Input
            type="number"
            step="1"
            value={draft.centerY}
            aria-label={t('sketch.parametricProfile.field.centerY')}
            data-parametric-field="centerY"
            className="h-7 px-1.5 text-[12px]"
            onChange={e => patch({ centerY: e.target.value })}
          />
        </label>
        {draft.kind !== 'bolt-circle' && (
          <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
            <span>{t('sketch.parametricProfile.field.rotationDeg')}</span>
            <Input
              type="number"
              step="5"
              value={draft.rotationDeg}
              aria-label={t('sketch.parametricProfile.field.rotationDeg')}
              data-parametric-field="rotationDeg"
              className="h-7 px-1.5 text-[12px]"
              onChange={e => patch({ rotationDeg: e.target.value })}
            />
          </label>
        )}
      </div>

      {/* Live summary or live validation error banner */}
      {evaluation.ok ? (
        <div
          className="rounded border border-border/60 bg-muted/25 px-2 py-1 font-mono text-[11px] text-foreground/90"
          data-sketch-parametric-summary="true"
        >
          {formatSummaryLine(t, evaluation.result)}
        </div>
      ) : (
        <div
          role="alert"
          className="rounded border border-destructive/50 bg-destructive/10 px-2 py-1.5 text-[12px] leading-snug text-destructive"
          data-sketch-parametric-error="true"
        >
          {evaluation.error}
        </div>
      )}

      <div className="flex items-center gap-1.5 pt-0.5">
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={!evaluation.ok}
          className="h-7 flex-1 text-[12px]"
          data-sketch-parametric-apply="true"
          onClick={() => onApply(draft)}
        >
          {draft.mode === 'edit'
            ? t('sketch.parametricProfile.applyUpdate')
            : t('sketch.parametricProfile.applyCreate')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-[12px]"
          data-sketch-parametric-cancel="true"
          onClick={onCancel}
        >
          {t('sketch.parametricProfile.cancel')}
        </Button>
      </div>
    </div>
  );
}
