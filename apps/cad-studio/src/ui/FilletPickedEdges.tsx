import { Button } from '@/components/ui/button';
import { useEffect, useRef } from 'react';
import type { Active } from '../app/commandState';
import { CLEAR_ALL_FILLET_EDGES } from '../app/studioFilletPicking';
import { useStudioT } from '../i18n/StudioLocaleContext';

type Edge = Active['ctx']['selection']['edges'][number];

export function FilletPickedEdges({ active, onRemove, onLocate, bottleneckEdgeIds }: {
  active: Active;
  onRemove(owner: Active, edge: Edge): void;
  onLocate?(owner: Active, edge: Edge | null): void;
  bottleneckEdgeIds?: ReadonlySet<string>;
}) {
  const t = useStudioT();
  const hovered = useRef<Edge | null>(null), focused = useRef<Edge | null>(null);
  const publish = () => onLocate?.(active, hovered.current ?? focused.current);
  const clear = () => { hovered.current = null; focused.current = null; onLocate?.(active, null); };
  const clearAll = () => { clear(); onRemove(active, CLEAR_ALL_FILLET_EDGES); };
  const edgeCount = active.ctx.selection.edges.length;
  const rejected = active.preview === 'error';
  const hasBottlenecks = Boolean(rejected && bottleneckEdgeIds && bottleneckEdgeIds.size > 0);
  useEffect(() => { hovered.current = null; focused.current = null; }, [active.cmd, active.ctx]);
  return (
    <div className="grid gap-1.5">
      {rejected && (
        <div
          data-fillet-rejected-edges="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-[12px]"
        >
          <span className="text-muted-foreground">{t('fillet.rejectedEdgesHint')}</span>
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
      <details open={hasBottlenecks ? true : undefined}
        onToggle={event => { if (!event.currentTarget.open) clear(); }}
        onPointerLeave={() => { hovered.current = null; publish(); }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { focused.current = null; publish(); } }}>
        <summary className="cursor-pointer" onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>{t('hud.fillet.editPickedEdges')}</summary>
        <ul className="m-0 mt-1 grid list-none gap-1 p-0">
          {active.ctx.selection.edges.map(edge => {
            const edgeMeta = active.ctx.bodies[edge.body]?.mesh.edges[edge.edge];
            const names = edgeMeta?.names.join(', ');
            if (!names) return null;
            const isBottleneck = Boolean(
              hasBottlenecks && edgeMeta?.names.some(name => bottleneckEdgeIds?.has(name)),
            );
            return <li key={`${edge.body}:${edge.edge}`}
              data-bottleneck-edge={isBottleneck ? "true" : undefined}
              className={
                "flex items-center justify-between gap-1 rounded-sm px-1 focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary"
                + (isBottleneck ? " border border-destructive/40 bg-destructive/10 text-destructive" : "")
              }
              tabIndex={0} aria-label={t('hud.fillet.locateEdge', { names })}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onPointerEnter={() => { hovered.current = edge; publish(); }}
              onPointerLeave={() => { hovered.current = null; publish(); }}
              onFocus={() => { focused.current = edge; onLocate?.(active, edge); }}
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { focused.current = null; publish(); } }}>
              <span className="min-w-0 truncate" title={names}>{names}</span>
              <span className="flex shrink-0 items-center gap-1">
                {isBottleneck && (
                  <span className="rounded bg-destructive/20 px-1 py-0.5 text-[10px] font-semibold text-destructive">
                    {t('hud.fillet.bottleneckBadge')}
                  </span>
                )}
                <Button type="button" variant="ghost" size="xs" aria-label={t('hud.fillet.removeEdge', { names })}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
                  onClick={() => onRemove(active, edge)}>{t('hud.fillet.remove')}</Button>
              </span>
            </li>;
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
