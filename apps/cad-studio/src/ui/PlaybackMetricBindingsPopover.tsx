import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { StatusPill } from '@/components/ui/status-pill';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  clampMetricDecimals,
  type PlaybackMetricBinding,
  type PlaybackMetricSource,
  type PlaybackMetricSourceCatalog,
} from '../viewport/playbackMetricOverlay';

export interface PlaybackMetricBindingsPopoverProps {
  surface: 'render' | 'motion';
  bindings: readonly PlaybackMetricBinding[];
  onChange(next: PlaybackMetricBinding[]): void;
  sources: PlaybackMetricSourceCatalog;
}

type SourceKind = PlaybackMetricSource['kind'];

function parseOptionalFinite(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function defaultKindForSources(sources: PlaybackMetricSourceCatalog): SourceKind {
  if (sources.joints.length > 0) return 'joint';
  if (sources.parameters.length > 0) return 'parameter';
  if (sources.measurements.length > 0) return 'measurement';
  return 'parameter';
}

/**
 * Popover manager for adding, toggling, and removing playback derived metric overlays (`#1082`).
 * Uses `@barocss/studio-ui` primitives exclusively.
 */
export function PlaybackMetricBindingsPopover({
  surface,
  bindings,
  onChange,
  sources,
}: PlaybackMetricBindingsPopoverProps) {
  const t = useStudioT();
  const [kind, setKind] = useState<SourceKind>(() => defaultKindForSources(sources));

  const itemsForKind = useMemo(() => {
    if (kind === 'joint') {
      return sources.joints.map(j => ({
        id: j.jointId,
        label: j.label,
        unit: j.unit,
        min: j.min,
        max: j.max,
      }));
    }
    if (kind === 'measurement') {
      return sources.measurements.map(m => ({
        id: m.measurementId,
        label: m.label,
        unit: m.unit,
        min: undefined,
        max: undefined,
      }));
    }
    return sources.parameters.map(p => ({
      id: p.name,
      label: p.label,
      unit: p.unit,
      min: undefined,
      max: undefined,
    }));
  }, [kind, sources]);

  const [selectedId, setSelectedId] = useState<string>(() => itemsForKind[0]?.id ?? '');
  const activeItem = itemsForKind.find(item => item.id === selectedId) ?? itemsForKind[0] ?? null;

  const [label, setLabel] = useState<string>('');
  const [unit, setUnit] = useState<string>('');
  const [decimals, setDecimals] = useState<string>('1');
  const [minText, setMinText] = useState<string>('');
  const [maxText, setMaxText] = useState<string>('');

  const enabledCount = bindings.filter(b => b.enabled).length;

  const handleKindChange = (nextKind: SourceKind) => {
    setKind(nextKind);
    const nextList = nextKind === 'joint'
      ? sources.joints.map(j => j.jointId)
      : nextKind === 'measurement'
        ? sources.measurements.map(m => m.measurementId)
        : sources.parameters.map(p => p.name);
    setSelectedId(nextList[0] ?? '');
    setLabel('');
    setUnit('');
    setMinText('');
    setMaxText('');
  };

  const handleAdd = () => {
    if (!activeItem) return;
    const source: PlaybackMetricSource =
      kind === 'joint'
        ? { kind: 'joint', jointId: activeItem.id }
        : kind === 'measurement'
          ? { kind: 'measurement', measurementId: activeItem.id }
          : { kind: 'parameter', name: activeItem.id };

    const nextBinding: PlaybackMetricBinding = {
      id: `${kind}:${activeItem.id}:${Date.now().toString(36)}`,
      label: label.trim() || activeItem.label,
      source,
      unit: unit.trim() || activeItem.unit,
      decimals: clampMetricDecimals(Number(decimals)),
      min: parseOptionalFinite(minText),
      max: parseOptionalFinite(maxText),
      enabled: true,
    };
    onChange([...bindings, nextBinding]);
    setLabel('');
    setUnit('');
    setMinText('');
    setMaxText('');
  };

  const handleToggle = (id: string, checked: boolean) => {
    onChange(bindings.map(b => (b.id === id ? { ...b, enabled: checked } : b)));
  };

  const handleRemove = (id: string) => {
    onChange(bindings.filter(b => b.id !== id));
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={enabledCount > 0 ? 'secondary' : 'outline'}
          size="xs"
          aria-label={t('playback.metrics.buttonAria')}
          title={t('playback.metrics.buttonTitle')}
          data-playback-metrics-trigger={surface}
        >
          {enabledCount > 0
            ? t('playback.metrics.buttonCount', { count: enabledCount })
            : t('playback.metrics.button')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[296px] space-y-2.5 p-3 text-[12px]"
        data-playback-metrics-popover={surface}
        onKeyDown={event => event.stopPropagation()}
        onKeyUp={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-foreground">{t('playback.metrics.popoverTitle')}</span>
          {enabledCount > 0 && (
            <StatusPill tone="accent" dot>
              {enabledCount}
            </StatusPill>
          )}
        </div>

        {bindings.length > 0 ? (
          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
            {bindings.map(binding => (
              <div
                key={binding.id}
                className="flex items-center justify-between gap-1.5 rounded-md border border-border/70 bg-secondary/25 px-2 py-1"
                data-playback-metric-binding-row={binding.id}
              >
                <label className="flex min-w-0 flex-1 items-center gap-1.5">
                  <Checkbox
                    aria-label={t('playback.metrics.toggleAria', { label: binding.label })}
                    checked={binding.enabled}
                    onCheckedChange={checked => handleToggle(binding.id, checked)}
                  />
                  <span className="truncate font-medium text-foreground">{binding.label}</span>
                  {binding.unit && (
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      ({binding.unit})
                    </span>
                  )}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-5 px-1.5 text-[11px]"
                  aria-label={t('playback.metrics.removeAria', { label: binding.label })}
                  onClick={() => handleRemove(binding.id)}
                >
                  ×
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11.5px] text-muted-foreground">{t('playback.metrics.empty')}</p>
        )}

        <div className="space-y-1.5 border-t border-border/60 pt-2">
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.sourceKind')}</span>
              <Select
                value={kind}
                onValueChange={v => handleKindChange(v as SourceKind)}
              >
                <SelectTrigger
                  aria-label={t('playback.metrics.sourceKind')}
                  data-playback-metrics-kind={surface}
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="joint">{t('playback.metrics.sourceKind.joint')}</SelectItem>
                  <SelectItem value="parameter">{t('playback.metrics.sourceKind.parameter')}</SelectItem>
                  <SelectItem value="measurement">{t('playback.metrics.sourceKind.measurement')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.sourceItem')}</span>
              <Select
                value={activeItem?.id || '__none__'}
                disabled={itemsForKind.length === 0}
                onValueChange={v => { if (v !== '__none__') setSelectedId(v); }}
              >
                <SelectTrigger
                  aria-label={t('playback.metrics.sourceItem')}
                  data-playback-metrics-target={surface}
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {itemsForKind.length === 0 ? (
                    <SelectItem value="__none__">{t('playback.metrics.noSources')}</SelectItem>
                  ) : (
                    itemsForKind.map(item => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.label}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="col-span-2 flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.label')}</span>
              <Input
                className="h-7 px-2 text-[12px]"
                aria-label={t('playback.metrics.label')}
                placeholder={activeItem?.label ?? t('playback.metrics.labelPlaceholder')}
                value={label}
                onChange={e => setLabel(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.unit')}</span>
              <Input
                className="h-7 px-2 font-mono text-[12px]"
                aria-label={t('playback.metrics.unit')}
                placeholder={activeItem?.unit ?? 'mm'}
                value={unit}
                onChange={e => setUnit(e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.decimals')}</span>
              <Input
                type="number"
                min={0}
                max={6}
                step={1}
                className="h-7 px-2 font-mono text-[12px]"
                aria-label={t('playback.metrics.decimals')}
                value={decimals}
                onChange={e => setDecimals(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.min')}</span>
              <Input
                type="number"
                step="any"
                className="h-7 px-2 font-mono text-[12px]"
                aria-label={t('playback.metrics.min')}
                placeholder={activeItem?.min !== undefined ? String(activeItem.min) : '—'}
                value={minText}
                onChange={e => setMinText(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[11px] text-muted-foreground">{t('playback.metrics.max')}</span>
              <Input
                type="number"
                step="any"
                className="h-7 px-2 font-mono text-[12px]"
                aria-label={t('playback.metrics.max')}
                placeholder={activeItem?.max !== undefined ? String(activeItem.max) : '—'}
                value={maxText}
                onChange={e => setMaxText(e.target.value)}
              />
            </label>
          </div>

          <Button
            type="button"
            variant="default"
            size="xs"
            className="w-full"
            disabled={!activeItem}
            data-playback-metrics-add={surface}
            onClick={handleAdd}
          >
            {t('playback.metrics.add')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
