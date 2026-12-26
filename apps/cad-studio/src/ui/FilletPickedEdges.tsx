import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { useEffect, useRef } from 'react';
import type { Active } from '../app/commandState';
import { CLEAR_ALL_FILLET_EDGES } from '../app/studioFilletPicking';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';

type Edge = Active['ctx']['selection']['edges'][number];

export function FilletPickedEdges({ active, onRemove, onLocate }: {
  active: Active; onRemove(owner: Active, edge: Edge): void; onLocate?(owner: Active, edge: Edge | null): void;
}) {
  const t = useStudioT();
  const hovered = useRef<Edge | null>(null), focused = useRef<Edge | null>(null);
  const publish = () => onLocate?.(active, hovered.current ?? focused.current);
  const clear = () => { hovered.current = null; focused.current = null; onLocate?.(active, null); };
  const clearAll = () => { clear(); onRemove(active, CLEAR_ALL_FILLET_EDGES); };
  const edgeCount = active.ctx.selection.edges.length;
  const rejected = active.preview === 'error';
  const rawRadius = active.values.radius ?? active.values.r;
  const radiusNum = rawRadius !== undefined && rawRadius !== '' ? Number(rawRadius) : NaN;
  const isNonPositiveRadius = rawRadius !== undefined && rawRadius !== '' && (!Number.isFinite(radiusNum) || radiusNum <= 0);
  useEffect(() => { hovered.current = null; focused.current = null; }, [active.cmd, active.ctx]);
  return (
    <div className="grid gap-1.5" data-fillet-picked-edges="true">
      {rejected && (
        <div
          data-fillet-rejected-edges="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--studio-danger)]/40 bg-[var(--studio-danger-soft)] px-2.5 py-1.5 text-[12px]"
        >
          <span className="text-foreground">
            {t(isNonPositiveRadius ? 'fillet.rejectedEdgesNonPositiveHint' : 'fillet.rejectedEdgesHint')}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-fillet-clear-edges="true"
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            onClick={clearAll}
          >
            {t('fillet.clearPickedEdges', { count: edgeCount })}
          </Button>
        </div>
      )}
      <details
        open={edgeCount <= 6}
        onToggle={event => { if (!event.currentTarget.open) clear(); }}
        onPointerLeave={() => { hovered.current = null; publish(); }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { focused.current = null; publish(); } }}
      >
        <summary
          className="cursor-pointer text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        >
          {t('hud.fillet.editPickedEdges')}
        </summary>
        <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
          {active.ctx.selection.edges.map((edge, idx) => {
            const names = active.ctx.bodies[edge.body]?.mesh.edges[edge.edge]?.names.join(', ');
            if (!names) return null;
            const chipLabel = t('fillet.edgeChipLabel', { index: idx + 1 });
            return (
              <li
                key={`${edge.body}:${edge.edge}`}
                className="pick-target-chip focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary"
                tabIndex={0}
                aria-label={t('hud.fillet.locateEdge', { names: chipLabel })}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
                onPointerEnter={() => { hovered.current = edge; publish(); }}
                onPointerLeave={() => { hovered.current = null; publish(); }}
                onFocus={() => { focused.current = edge; onLocate?.(active, edge); }}
                onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { focused.current = null; publish(); } }}
              >
                <span className="min-w-0 max-w-[196px] truncate" title={chipLabel}>{chipLabel}</span>
                <ToolIconButton
                  size="tiny"
                  aria-label={t('hud.fillet.removeEdge', { names: chipLabel })}
                  title={t('hud.fillet.remove')}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
                  onClick={() => onRemove(active, edge)}
                >
                  <Icon name="close" small />
                </ToolIconButton>
              </li>
            );
          })}
        </ul>
        {!rejected && edgeCount > 1 && (
          <div className="mt-1.5 flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-fillet-clear-edges="true"
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={clearAll}
            >
              {t('fillet.clearPickedEdges', { count: edgeCount })}
            </Button>
          </div>
        )}
      </details>
    </div>
  );
}
