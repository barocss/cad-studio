import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { keepsDimensionDraft } from './constraintInspection';
import { OBJECT_SNAP_KINDS, type ObjectSnapKind, type ObjectSnapKinds } from './objectSnapKinds';
import { TwoPointSnapControls } from './TwoPointSnapControls';
import type { useArcExtensionSnap } from './useArcExtensionSnap';
import type { useTwoPointSnap } from './useTwoPointSnap';

interface Props {
  twoPoint: ReturnType<typeof useTwoPointSnap>;
  extension: ReturnType<typeof useArcExtensionSnap>;
  objectKinds: ObjectSnapKinds;
  alignmentGuides?: { enabled: boolean; persistent: boolean; set(enabled: boolean): void };
  crossingToolSupported: boolean;
  placedRotationLimited?: boolean;
  onToggleObjectKind(kind: ObjectSnapKind): void;
  onExitObjectKinds?(): void;
}

const ACTIVE_TOGGLE_CLASS = 'border-primary/70 bg-primary/15 text-foreground font-medium';

export function SketchSnapControls({ twoPoint, extension, objectKinds, alignmentGuides, crossingToolSupported, placedRotationLimited, onToggleObjectKind, onExitObjectKinds }: Props) {
  const t = useStudioT();
  const alignmentLabel = t('viewport.display.alignmentGuides');
  return <div className="flex flex-col gap-1.5">
    <details className="sk-object-snaps w-full" data-sketch-dimension-focus
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        const details = event.currentTarget;
        details.open = false;
        details.querySelector('summary')?.focus();
      }}
      onBlur={event => { if (!keepsDimensionDraft(event.relatedTarget)) onExitObjectKinds?.(); }}>
      <summary className="cursor-pointer select-none rounded px-1 py-1 text-xs font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground">
        {t('sketch.snaps.summary', { active: objectKinds.size, total: OBJECT_SNAP_KINDS.length })}
      </summary>
      <div className="sk-object-snap-kinds mt-1.5 flex flex-wrap gap-1" role="group" aria-label={t('sketch.snaps.kindsAria')}>
        {OBJECT_SNAP_KINDS.map(({ kind, label }) => {
          const enabled = objectKinds.has(kind);
          return <Button key={kind} type="button" size="xs" variant="outline"
            className={enabled ? ACTIVE_TOGGLE_CLASS : 'text-muted-foreground'}
            aria-pressed={enabled}
            onClick={() => onToggleObjectKind(kind)}>{label}</Button>;
        })}
      </div>
      {!crossingToolSupported && objectKinds.has('crossing') && <p className="mt-1 text-xs text-muted-foreground">{t('sketch.snaps.crossingUnavailable')}</p>}
      {placedRotationLimited && <p className="mt-1 text-xs text-muted-foreground">{t('sketch.snaps.placedRotationLimited')}</p>}
    </details>
    {alignmentGuides && <Button type="button" size="sm" variant="outline"
      className={`w-full justify-start text-xs ${alignmentGuides.enabled ? ACTIVE_TOGGLE_CLASS : 'text-muted-foreground'}`}
      aria-pressed={alignmentGuides.enabled} aria-label={alignmentLabel}
      data-sketch-preference="sketchAlignmentGuides"
      title={t('sketch.snaps.alignmentGuidesTitle')}
      onKeyDown={event => { if (event.key === 'Enter') event.stopPropagation(); }}
      onClick={() => alignmentGuides.set(!alignmentGuides.enabled)}>{alignmentLabel}</Button>}
    <TwoPointSnapControls snap={{ ...twoPoint, begin: () => { extension.cancel(); twoPoint.begin(); } }} />
    {extension.available && <Button variant="outline" size="sm" className={`w-full justify-start text-xs ${extension.stage ? ACTIVE_TOGGLE_CLASS : 'text-muted-foreground'}`} aria-pressed={!!extension.stage}
      onKeyDown={event => { if (event.key === 'Enter') event.stopPropagation(); }}
      onClick={() => { twoPoint.cancel(); extension.toggle(); }}>{t('sketch.snaps.arcExtension')}</Button>}
    {extension.stage === 'end' && <p role="status" className="text-xs text-muted-foreground">{t('sketch.snaps.pickArcEnd')}</p>}
  </div>;
}
