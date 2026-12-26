import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { collectSharpBodyEdges, resolveActiveTargetBodyIndex } from '../app/bodySharpEdges';
import type { Active } from '../app/commandState';
import type { PlaceOnFaceHudActions } from '../app/usePlaceOnFaceController';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { THREAD_CLEARANCE_PRESETS } from './threadClearancePresets';

export function HudThreadClearancePresets({
  value,
  fieldKey,
  active,
  onChange,
}: {
  value: number | string | undefined;
  fieldKey: string;
  active: Active;
  onChange: (key: string, nextValue: number, owner: Active) => void;
}) {
  const t = useStudioT();
  return (
    <div
      className="mt-1 flex flex-wrap items-center gap-1"
      role="group"
      aria-label={t('hud.threadClearancePresetsAria')}
      data-thread-clearance-presets="true"
    >
      {THREAD_CLEARANCE_PRESETS.map(preset => {
        const currentNum = Number(value);
        const isCurrent = Number.isFinite(currentNum) && Math.abs(currentNum - preset.mm) < 1e-4;
        return (
          <Button
            key={preset.id}
            type="button"
            size="xs"
            variant={isCurrent ? 'default' : 'outline'}
            className="h-5 px-1.5 font-mono text-[9.5px]"
            title={t(preset.hintKey)}
            data-thread-clearance-preset={preset.id}
            aria-pressed={isCurrent}
            onClick={() => onChange(fieldKey, preset.mm, active)}
          >
            {t(preset.labelKey)}
          </Button>
        );
      })}
    </div>
  );
}

export function HudAllEdgesScopeBar({
  active,
  pickedEdgeNames,
  onSelectAllBodyEdges,
  onToggleTangentPropagation,
}: {
  active: Active;
  pickedEdgeNames?: readonly string[];
  onSelectAllBodyEdges?: (owner: Active) => void;
  onToggleTangentPropagation?: (owner: Active, enabled: boolean) => void;
}) {
  const t = useStudioT();
  const tangentEnabled = active.tangentPropagation !== false;
  const targetBodyIdx = resolveActiveTargetBodyIndex(active.ctx.bodies, active.ctx.selection);
  const body = targetBodyIdx !== null ? active.ctx.bodies[targetBodyIdx] : undefined;
  const sharpEdges = targetBodyIdx !== null && body ? collectSharpBodyEdges(body, targetBodyIdx) : [];
  if (sharpEdges.length === 0 && !onToggleTangentPropagation) return null;
  const pickedSet = new Set(
    targetBodyIdx !== null
      ? active.ctx.selection.edges.filter(e => e.body === targetBodyIdx).map(e => e.edge)
      : [],
  );
  // When Fillet/Chamfer targets selected face(s) directly (selection.edges empty), derive sharp
  // boundary edges of those faces so zero-neutral preview (radius = 0) never drops to "0 / N" (#1317).
  if (pickedSet.size === 0 && targetBodyIdx !== null && body?.mesh) {
    const faceSet = new Set(
      active.ctx.selection.faces.filter(f => f.body === targetBodyIdx).map(f => f.face),
    );
    if (faceSet.size > 0) {
      for (const se of sharpEdges) {
        const meshEdge = body.mesh?.edges[se.edge];
        if (meshEdge && (faceSet.has(meshEdge.faces[0]) || faceSet.has(meshEdge.faces[1]))) {
          pickedSet.add(se.edge);
        }
      }
    }
  }
  const totalNativeNames = new Set(
    body ? sharpEdges.flatMap(e => body.mesh?.edges[e.edge]?.names ?? []) : [],
  );
  const totalSharpCount = totalNativeNames.size > 0 ? totalNativeNames.size : sharpEdges.length;
  const pickedNativeNamesFromSet = new Set(
    body
      ? sharpEdges
          .filter(e => pickedSet.has(e.edge))
          .flatMap(e => body.mesh?.edges[e.edge]?.names ?? [])
      : [],
  );
  const pickedSharpCount = pickedEdgeNames && pickedEdgeNames.length > 0
    ? Math.min(pickedEdgeNames.length, totalSharpCount)
    : pickedSet.size > 0
      ? (pickedNativeNamesFromSet.size > 0 ? pickedNativeNamesFromSet.size : sharpEdges.filter(e => pickedSet.has(e.edge)).length)
      : 0;
  const allSelected = sharpEdges.length > 0 && (pickedSet.size > 0
    ? sharpEdges.every(e => pickedSet.has(e.edge))
    : (pickedEdgeNames?.length ?? 0) >= totalSharpCount);
  const countLabel = t('hud.allEdgesCount').replace('{count}', String(totalSharpCount));

  return (
    <div className="hud-steps flex flex-col gap-1.5" role="group" aria-label={t('hud.allEdgesAction')}>
      {sharpEdges.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          {allSelected ? (
            <span
              data-hud-all-edges-badge="true"
              className="inline-flex items-center rounded border border-primary/50 bg-primary/15 px-2 py-0.5 text-[12px] font-medium text-[var(--studio-accent-text)]"
            >
              {countLabel}
            </span>
          ) : (
            <span className="text-[12px] text-muted-foreground">
              {t('hud.pickedEdgesHint')
                .replace('{picked}', String(pickedSharpCount))
                .replace('{total}', String(totalSharpCount))}
            </span>
          )}
          {!allSelected && onSelectAllBodyEdges && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-7 px-2 text-[12px]"
              data-hud-select-all-edges="true"
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
              onClick={() => onSelectAllBodyEdges(active)}
            >
              {countLabel}
            </Button>
          )}
        </div>
      )}
      {onToggleTangentPropagation && (
        <div
          className="flex items-center justify-between gap-2"
          title={t('hud.fillet.tangentPropagationHint')}
          data-hud-tangent-propagation="true"
          data-tangent-propagation-enabled={tangentEnabled ? 'true' : 'false'}
        >
          <span className="text-[12px] text-foreground">{t('hud.field.tangentPropagation')}</span>
          <Switch
            aria-label={t('hud.field.tangentPropagation')}
            checked={tangentEnabled}
            onCheckedChange={checked => onToggleTangentPropagation(active, checked)}
          />
        </div>
      )}
    </div>
  );
}

export function HudPlaceOnFaceControls({
  active,
  actions,
}: {
  active: Active;
  actions: PlaceOnFaceHudActions;
}) {
  const t = useStudioT();
  return (
    <div className="hud-steps" role="group" aria-label="Place on face quick controls">
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="xs" type="button" aria-label="Spin -90 degrees"
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          onClick={() => actions.spinBy(-90)}>-90°</Button>
        <Button variant="ghost" size="xs" type="button" aria-label="Spin +90 degrees"
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          onClick={() => actions.spinBy(90)}>+90°</Button>
        <Button variant="ghost" size="xs" type="button" aria-pressed={active.values.flip === 'yes'}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          onClick={() => actions.toggleFlip()}>{active.values.flip === 'yes' ? t('hud.placeOnFaceFlipped') : t('hud.placeOnFaceFlip')}</Button>
        <Button variant="ghost" size="xs" type="button" aria-pressed={!!active.placing}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          onClick={() => actions.toggleTracking()}>{active.placing ? t('hud.placeOnFaceDragging') : t('hud.placeOnFacePick')}</Button>
      </div>
      <div className="small muted">{t('hud.placeOnFaceShortcuts')}</div>
    </div>
  );
}

export function HudAlignSpinControls({
  active,
  onChange,
}: {
  active: Active;
  onChange: (key: string, value: number | string, owner: Active) => void;
}) {
  const t = useStudioT();
  return (
    <>
      <Button variant="ghost" aria-label="Spin -90 degrees"
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        onClick={() => {
          const cur = Number(active.values.spinDeg ?? 0);
          const next = (((cur - 90) % 360) + 360) % 360;
          onChange('spinDeg', next, active);
        }}>−90°</Button>
      <Button variant="ghost" aria-label="Spin +90 degrees"
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        onClick={() => {
          const cur = Number(active.values.spinDeg ?? 0);
          const next = (((cur + 90) % 360) + 360) % 360;
          onChange('spinDeg', next, active);
        }}>+90°</Button>
      <Button variant="ghost" aria-label="Flip orientation"
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        onClick={() => {
          const next = active.values.orientation === 'coplanar' ? 'flush' : 'coplanar';
          onChange('orientation', next, active);
        }}>{t('hud.align.flip')}</Button>
    </>
  );
}
