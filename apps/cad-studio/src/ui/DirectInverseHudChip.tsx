import { memo } from 'react';
import { Layers, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DIRECT_INVERSE_MODE_KEY,
  type DirectInverseMode,
  type StudioDirectInverseState,
} from '../app/directEditInverseBridge';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

interface DirectInverseHudChipProps {
  readonly inverse: StudioDirectInverseState;
  readonly onSelectMode: (key: typeof DIRECT_INVERSE_MODE_KEY, mode: DirectInverseMode) => void;
}

const INVERSE_NODE_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  extrude: 'directEdit.inverse.node.extrude',
  sketch: 'directEdit.inverse.node.sketch',
  hole: 'directEdit.inverse.node.hole',
  fillet: 'directEdit.inverse.node.fillet',
  chamfer: 'directEdit.inverse.node.chamfer',
  revolve: 'directEdit.inverse.node.revolve',
  shell: 'directEdit.inverse.node.shell',
  sweep: 'directEdit.inverse.node.sweep',
  'offset face': 'directEdit.inverse.node.offsetFace',
});

const INVERSE_PARAM_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  height: 'directEdit.inverse.param.height',
  depth: 'directEdit.inverse.param.depth',
  distance: 'directEdit.inverse.param.distance',
  radius: 'directEdit.inverse.param.radius',
  diameter: 'directEdit.inverse.param.diameter',
  angle: 'directEdit.inverse.param.angle',
  thickness: 'directEdit.inverse.param.thickness',
  width: 'directEdit.inverse.param.width',
  size: 'directEdit.inverse.param.size',
  'min.x': 'directEdit.inverse.param.minX',
  'max.x': 'directEdit.inverse.param.maxX',
  'min.y': 'directEdit.inverse.param.minY',
  'max.y': 'directEdit.inverse.param.maxY',
  'min.z': 'directEdit.inverse.param.minZ',
  'max.z': 'directEdit.inverse.param.maxZ',
});

export function localizeInverseTargetLabel(rawTarget: string, t: StudioTranslateFn): string {
  const trimmed = rawTarget.trim();
  if (!trimmed) return rawTarget;
  const dot = trimmed.indexOf('.');
  if (dot <= 0) {
    const nodeKey = INVERSE_NODE_KEY[trimmed.toLowerCase()];
    return nodeKey ? t(nodeKey) : trimmed;
  }
  const nodePart = trimmed.slice(0, dot).trim();
  const paramPart = trimmed.slice(dot + 1).trim();
  const nodeKey = INVERSE_NODE_KEY[nodePart.toLowerCase()];
  const paramKey = INVERSE_PARAM_KEY[paramPart.toLowerCase()];
  const localizedNode = nodeKey ? t(nodeKey) : nodePart;
  const localizedParam = paramKey ? t(paramKey) : paramPart;
  return `${localizedNode} · ${localizedParam}`;
}

const KNOWN_REASON_KEYS = new Set([
  'directEdit.inverse.reason.exactParametric',
  'directEdit.inverse.reason.sharedSketch',
  'directEdit.inverse.reason.multiFeatureEdge',
  'directEdit.inverse.reason.dualIntent',
  'directEdit.inverse.reason.directFallback',
]);

/**
 * Non-intrusive HUD badge & 1-click toggle chip for Wave 2 S1 (#183) & #196:
 * Shows the resolved Class 1/2 upstream parametric target (`Extrude.height`, `Sketch.max.x`,
 * `Hole.radius`, `Fillet.radius`, `Revolve.angle`, `Sweep.radius`, `+0` nodes) and consistent
 * Class 2/3 fallback explanations, letting the user toggle to `Direct Offset (+1)` in one click.
 */
export const DirectInverseHudChip = memo(function DirectInverseHudChip({
  inverse,
  onSelectMode,
}: DirectInverseHudChipProps) {
  const t = useStudioT();
  const isParametric = inverse.activeMode === 'parametric';
  const isClass3Fallback = inverse.classification === 'DIRECT_DELTA_FALLBACK';
  const displayTarget = localizeInverseTargetLabel(inverse.targetLabel, t);
  const badgeText = isParametric
    ? t('directEdit.inverse.badgeParametric', { target: displayTarget })
    : t('directEdit.inverse.badgeDirect');

  const reasonKey = inverse.resolution.reasonKey;
  const fallbackNote = !isParametric && !inverse.canToggle
    ? (KNOWN_REASON_KEYS.has(reasonKey)
        ? t(reasonKey as Parameters<typeof t>[0])
        : (isClass3Fallback ? t('directEdit.inverse.reason.directFallback') : inverse.resolution.reason))
    : null;

  return (
    <div
      className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/25 px-2.5 py-2"
      data-direct-inverse-chip="true"
      data-direct-inverse-active={inverse.activeMode}
      data-direct-inverse-class={inverse.classification}
      data-direct-inverse-target={inverse.targetLabel}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={
            'inline-flex min-w-0 items-center gap-1.5 text-[12px] font-medium ' +
            (isParametric
              ? 'text-[var(--studio-accent-text)]'
              : isClass3Fallback
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-foreground')
          }
        >
          {isParametric ? (
            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{badgeText}</span>
        </span>
        <span className="shrink-0 rounded border border-border/70 bg-background/60 px-1.5 py-0.5 text-[11px] font-semibold [font-family:var(--mono)] text-muted-foreground">
          {isParametric ? '+0' : '+1'}
        </span>
      </div>

      {fallbackNote && (
        <p
          className="m-0 text-[11.5px] leading-snug text-muted-foreground"
          data-direct-inverse-reason={reasonKey}
        >
          {fallbackNote}
        </p>
      )}

      {inverse.canToggle && (
        <div
          className="grid grid-cols-2 gap-1"
          role="group"
          aria-label={badgeText}
        >
          <Button
            type="button"
            size="xs"
            variant={isParametric ? 'secondary' : 'outline'}
            className={
              'h-6 justify-center px-2 text-[12px] font-medium ' +
              (isParametric
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            aria-pressed={isParametric}
            data-direct-inverse-mode="parametric"
            onMouseDown={e => e.preventDefault()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onSelectMode(DIRECT_INVERSE_MODE_KEY, 'parametric');
            }}
          >
            {t('directEdit.inverse.modeParametric')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={!isParametric ? 'secondary' : 'outline'}
            className={
              'h-6 justify-center px-2 text-[12px] font-medium ' +
              (!isParametric
                ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            aria-pressed={!isParametric}
            data-direct-inverse-mode="direct-offset"
            onMouseDown={e => e.preventDefault()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onSelectMode(DIRECT_INVERSE_MODE_KEY, 'direct-offset');
            }}
          >
            {t('directEdit.inverse.modeDirect')}
          </Button>
        </div>
      )}
    </div>
  );
});
