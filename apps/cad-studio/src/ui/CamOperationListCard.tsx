import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect } from '@/components/ui/native-select';
import { PanelCard, PanelHeader } from '@/components/ui/panel';
import {
  assignCamOperationTool,
  buildCamTimelineSegments,
  reorderCamOperation,
  toggleCamOperation,
  type CamOperationEntry,
  type CamOperationKind,
} from '../cam/camOperationList';
import { useStudioT } from '../i18n/StudioLocaleContext';

const TOOL_LIBRARY: readonly { readonly id: string; readonly label: string }[] = [
  { id: 't_end6', label: 'Flat Endmill Ø6' },
  { id: 't_end8', label: 'Flat Endmill Ø8' },
  { id: 't_drill4', label: 'Twist Drill Ø4' },
  { id: 't_ball3', label: 'Ball Nose Ø3' },
  { id: 't_chamfer6', label: 'Chamfer Mill Ø6' },
];

const DEFAULT_OPERATIONS: readonly CamOperationEntry[] = [
  { id: 'op_rough', kind: 'roughing', name: 'Roughing', toolId: 't_end6', stepdownMm: 2, stepoverMm: 3, enabled: true, estimatedSeconds: 60 },
  { id: 'op_drill', kind: 'drill', name: 'Drill', toolId: 't_drill4', stepdownMm: 5, stepoverMm: 0, enabled: true, estimatedSeconds: 20 },
  { id: 'op_finish', kind: 'finishing', name: 'Finishing', toolId: 't_ball3', stepdownMm: 0.5, stepoverMm: 0.5, enabled: true, estimatedSeconds: 25 },
];

const KIND_I18N_KEY = {
  roughing: 'cam.ops.kind.roughing',
  finishing: 'cam.ops.kind.finishing',
  pocket: 'cam.ops.kind.pocket',
  contour: 'cam.ops.kind.contour',
  drill: 'cam.ops.kind.drill',
} as const satisfies Record<CamOperationKind, string>;

export interface CamOperationListCardProps {
  readonly initialOperations?: readonly CamOperationEntry[];
  readonly onSelectTimelineRatio?: (ratio: number, operationId: string) => void;
}

/**
 * Multi-operation CAM Beta list card:
 * toggle, reorder, assign tools from the tool library, and jump across
 * normalized in-process stock timeline segments.
 */
export function CamOperationListCard({
  initialOperations = DEFAULT_OPERATIONS,
  onSelectTimelineRatio,
}: CamOperationListCardProps) {
  const t = useStudioT();
  const [operations, setOperations] = useState<CamOperationEntry[]>(() => [...initialOperations]);
  const [activeOpId, setActiveOpId] = useState<string>(initialOperations[0]?.id ?? '');

  const segments = useMemo(() => buildCamTimelineSegments(operations), [operations]);
  const activeSegment = segments.find(seg => seg.operationId === activeOpId) ?? segments[0] ?? null;
  const enabledCount = operations.filter(op => op.enabled).length;

  const handleJump = (operationId: string, endRatio: number) => {
    setActiveOpId(operationId);
    onSelectTimelineRatio?.(endRatio, operationId);
  };

  return (
    <PanelCard data-cam-operation-list="true" aria-label={t('cam.ops.title')}>
      <PanelHeader title={t('cam.ops.title')}>
        <Badge variant="secondary" className="font-mono text-[9.5px]" data-cam-ops-enabled={enabledCount}>
          {t('cam.ops.enabledCount', { enabled: enabledCount, total: operations.length })}
        </Badge>
      </PanelHeader>

      <div className="flex flex-col gap-1.5">
        {operations.map((op, index) => {
          const seg = segments.find(s => s.operationId === op.id);
          return (
            <div
              key={op.id}
              data-cam-op-row={op.id}
              data-cam-op-enabled={op.enabled ? 'true' : 'false'}
              className="flex flex-col gap-1 rounded border border-border/60 bg-muted/20 p-1.5 text-[11px]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <label className="flex min-w-0 items-center gap-1.5">
                  <Checkbox
                    aria-label={t('cam.ops.toggleAria', { name: op.name })}
                    checked={op.enabled}
                    onCheckedChange={() => setOperations(prev => toggleCamOperation(prev, op.id))}
                  />
                  <span className="truncate font-medium">{t(KIND_I18N_KEY[op.kind])}</span>
                </label>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t('cam.ops.moveUp')}
                    disabled={index === 0}
                    onClick={() => setOperations(prev => reorderCamOperation(prev, index, index - 1))}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t('cam.ops.moveDown')}
                    disabled={index === operations.length - 1}
                    onClick={() => setOperations(prev => reorderCamOperation(prev, index, index + 1))}
                  >
                    ↓
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
                <NativeSelect
                  aria-label={t('cam.ops.toolAria', { name: op.name })}
                  className="h-6 flex-1 text-[10.5px]"
                  value={op.toolId}
                  onChange={e => setOperations(prev => assignCamOperationTool(prev, op.id, e.target.value))}
                >
                  {TOOL_LIBRARY.map(tool => (
                    <option key={tool.id} value={tool.id}>{tool.label}</option>
                  ))}
                </NativeSelect>
                <span className="shrink-0 font-mono">
                  {op.stepdownMm} mm / {op.estimatedSeconds}s
                </span>
              </div>

              {seg && (
                <div className="flex items-center justify-between text-[9.5px] text-muted-foreground">
                  <span>
                    {t('cam.ops.segmentRange', {
                      start: Math.round(seg.startRatio * 100),
                      end: Math.round(seg.endRatio * 100),
                    })}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant={activeSegment?.operationId === op.id ? 'secondary' : 'ghost'}
                    data-cam-op-jump={op.id}
                    onClick={() => handleJump(op.id, seg.endRatio)}
                  >
                    {t('cam.ops.jumpStock')}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {segments.length > 0 && (
        <div className="mt-2 flex flex-col gap-1 border-t border-border/60 pt-1.5" data-cam-timeline-segments={segments.length}>
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span>{t('cam.ops.timelineLabel')}</span>
            {activeSegment && (
              <span className="font-mono" data-cam-active-stock={activeSegment.operationId}>
                {t('cam.ops.inProcessStock', {
                  kind: t(KIND_I18N_KEY[activeSegment.kind]),
                  pct: Math.round(activeSegment.endRatio * 100),
                })}
              </span>
            )}
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded bg-muted">
            {segments.map(seg => {
              const isSelected = activeSegment?.operationId === seg.operationId;
              return (
                <Button
                  key={seg.operationId}
                  type="button"
                  size="xs"
                  variant={isSelected ? 'default' : 'secondary'}
                  aria-label={t(KIND_I18N_KEY[seg.kind])}
                  onClick={() => handleJump(seg.operationId, seg.endRatio)}
                  className="h-2 min-w-0 flex-1 rounded-none border-r border-background p-0"
                />
              );
            })}
          </div>
        </div>
      )}
    </PanelCard>
  );
}
