import { memo, useEffect, useState } from 'react';
import type {
  AssociativeSketchPatternPatch,
  SketchCircularPatternGroup,
  SketchLinearPatternGroup,
  SketchPatternGroup,
  SketchState,
} from '@barocss/cad-model/sketch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  deleteSketchAssociativePattern,
  explodeSketchAssociativePattern,
  updateSketchAssociativePattern,
} from '../sketch/sketchPattern2d';

interface Props {
  readonly sketch: SketchState;
  readonly onReplaceSketch?: (next: SketchState) => void;
}

function formatNum(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const r = Math.round(v * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}

function LinearPatternCard({
  pattern,
  onPatch,
  onExplode,
  onDelete,
  error,
}: {
  readonly pattern: SketchLinearPatternGroup;
  readonly onPatch: (patch: AssociativeSketchPatternPatch) => void;
  readonly onExplode: () => void;
  readonly onDelete: () => void;
  readonly error: string | null;
}) {
  const t = useStudioT();
  const [count1, setCount1] = useState(String(pattern.count1));
  const [spacing1, setSpacing1] = useState(formatNum(pattern.spacing1));
  const [angle1Deg, setAngle1Deg] = useState(formatNum(pattern.angle1Deg));
  const [count2, setCount2] = useState(String(pattern.count2));
  const [spacing2, setSpacing2] = useState(formatNum(pattern.spacing2));

  useEffect(() => {
    setCount1(String(pattern.count1));
    setSpacing1(formatNum(pattern.spacing1));
    setAngle1Deg(formatNum(pattern.angle1Deg));
    setCount2(String(pattern.count2));
    setSpacing2(formatNum(pattern.spacing2));
  }, [pattern.angle1Deg, pattern.count1, pattern.count2, pattern.id, pattern.spacing1, pattern.spacing2]);

  const commitField = (field: 'count1' | 'spacing1' | 'angle1Deg' | 'count2' | 'spacing2', raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    if (field === 'count1') {
      const next = Math.max(1, Math.min(64, Math.round(parsed)));
      if (next !== pattern.count1) onPatch({ count1: next });
    } else if (field === 'count2') {
      const next = Math.max(1, Math.min(64, Math.round(parsed)));
      if (next !== pattern.count2) onPatch({ count2: next });
    } else if (field === 'spacing1') {
      if (parsed !== pattern.spacing1) onPatch({ spacing1: parsed });
    } else if (field === 'spacing2') {
      if (parsed !== pattern.spacing2) onPatch({ spacing2: parsed });
    } else if (field === 'angle1Deg') {
      if (parsed !== pattern.angle1Deg) onPatch({ angle1Deg: parsed, angle2Deg: parsed + 90 });
    }
  };

  return (
    <div
      role="listitem"
      data-sketch-pattern-card={pattern.id}
      className="min-w-0 space-y-1.5 overflow-hidden rounded-md border border-border/60 bg-muted/20 p-2"
    >
      <div className="flex items-center justify-between gap-1.5">
        <Badge
          variant="secondary"
          className="h-5 px-1.5 font-mono text-[11px]"
          data-sketch-pattern-badge="linear"
        >
          {t('sketch.pattern.linearBadge', { count1: pattern.count1, count2: pattern.count2 })}
        </Badge>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 px-2 text-[11px]"
            title={t('sketch.pattern.explodeTip')}
            data-sketch-pattern-explode={pattern.id}
            onClick={onExplode}
          >
            {t('sketch.pattern.explode')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-2 text-[11px] text-destructive hover:text-destructive"
            title={t('sketch.pattern.deleteTip')}
            data-sketch-pattern-delete={pattern.id}
            onClick={onDelete}
          >
            {t('sketch.pattern.delete')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.countX')}</span>
          <Input
            type="number"
            min="1"
            max="64"
            step="1"
            value={count1}
            aria-label={`${pattern.id} ${t('sketch.pattern.countX')}`}
            data-sketch-pattern-field={`${pattern.id}:count1`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setCount1(e.target.value)}
            onBlur={() => commitField('count1', count1)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('count1', count1);
              }
            }}
          />
        </label>
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.spacingX')}</span>
          <Input
            type="number"
            step="any"
            value={spacing1}
            aria-label={`${pattern.id} ${t('sketch.pattern.spacingX')}`}
            data-sketch-pattern-field={`${pattern.id}:spacing1`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setSpacing1(e.target.value)}
            onBlur={() => commitField('spacing1', spacing1)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('spacing1', spacing1);
              }
            }}
          />
        </label>
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.angle1')}</span>
          <Input
            type="number"
            step="any"
            value={angle1Deg}
            aria-label={`${pattern.id} ${t('sketch.pattern.angle1')}`}
            data-sketch-pattern-field={`${pattern.id}:angle1Deg`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setAngle1Deg(e.target.value)}
            onBlur={() => commitField('angle1Deg', angle1Deg)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('angle1Deg', angle1Deg);
              }
            }}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.rowsY')}</span>
          <Input
            type="number"
            min="1"
            max="64"
            step="1"
            value={count2}
            aria-label={`${pattern.id} ${t('sketch.pattern.rowsY')}`}
            data-sketch-pattern-field={`${pattern.id}:count2`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setCount2(e.target.value)}
            onBlur={() => commitField('count2', count2)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('count2', count2);
              }
            }}
          />
        </label>
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.spacingY')}</span>
          <Input
            type="number"
            step="any"
            value={spacing2}
            aria-label={`${pattern.id} ${t('sketch.pattern.spacingY')}`}
            data-sketch-pattern-field={`${pattern.id}:spacing2`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setSpacing2(e.target.value)}
            onBlur={() => commitField('spacing2', spacing2)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('spacing2', spacing2);
              }
            }}
          />
        </label>
      </div>

      {error && (
        <div role="alert" className="text-[11px] leading-snug text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}

function CircularPatternCard({
  pattern,
  onPatch,
  onExplode,
  onDelete,
  error,
}: {
  readonly pattern: SketchCircularPatternGroup;
  readonly onPatch: (patch: AssociativeSketchPatternPatch) => void;
  readonly onExplode: () => void;
  readonly onDelete: () => void;
  readonly error: string | null;
}) {
  const t = useStudioT();
  const [count, setCount] = useState(String(pattern.count));
  const [totalAngleDeg, setTotalAngleDeg] = useState(formatNum(pattern.totalAngleDeg));
  const [centerX, setCenterX] = useState(formatNum(pattern.center[0]));
  const [centerY, setCenterY] = useState(formatNum(pattern.center[1]));

  useEffect(() => {
    setCount(String(pattern.count));
    setTotalAngleDeg(formatNum(pattern.totalAngleDeg));
    setCenterX(formatNum(pattern.center[0]));
    setCenterY(formatNum(pattern.center[1]));
  }, [pattern.center, pattern.count, pattern.id, pattern.totalAngleDeg]);

  const commitField = (field: 'count' | 'totalAngleDeg' | 'centerX' | 'centerY', raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    if (field === 'count') {
      const next = Math.max(2, Math.min(64, Math.round(parsed)));
      if (next !== pattern.count) onPatch({ count: next });
    } else if (field === 'totalAngleDeg') {
      if (parsed !== pattern.totalAngleDeg) onPatch({ totalAngleDeg: parsed });
    } else if (field === 'centerX') {
      if (parsed !== pattern.center[0]) onPatch({ center: [parsed, pattern.center[1]] });
    } else if (field === 'centerY') {
      if (parsed !== pattern.center[1]) onPatch({ center: [pattern.center[0], parsed] });
    }
  };

  return (
    <div
      role="listitem"
      data-sketch-pattern-card={pattern.id}
      className="min-w-0 space-y-1.5 overflow-hidden rounded-md border border-border/60 bg-muted/20 p-2"
    >
      <div className="flex items-center justify-between gap-1.5">
        <Badge
          variant="secondary"
          className="h-5 px-1.5 font-mono text-[11px]"
          data-sketch-pattern-badge="circular"
        >
          {t('sketch.pattern.circularBadge', {
            count: pattern.count,
            angle: formatNum(pattern.totalAngleDeg),
          })}
        </Badge>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 px-2 text-[11px]"
            title={t('sketch.pattern.explodeTip')}
            data-sketch-pattern-explode={pattern.id}
            onClick={onExplode}
          >
            {t('sketch.pattern.explode')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-2 text-[11px] text-destructive hover:text-destructive"
            title={t('sketch.pattern.deleteTip')}
            data-sketch-pattern-delete={pattern.id}
            onClick={onDelete}
          >
            {t('sketch.pattern.delete')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.instances')}</span>
          <Input
            type="number"
            min="2"
            max="64"
            step="1"
            value={count}
            aria-label={`${pattern.id} ${t('sketch.pattern.instances')}`}
            data-sketch-pattern-field={`${pattern.id}:count`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setCount(e.target.value)}
            onBlur={() => commitField('count', count)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('count', count);
              }
            }}
          />
        </label>
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.totalAngle')}</span>
          <Input
            type="number"
            step="any"
            value={totalAngleDeg}
            aria-label={`${pattern.id} ${t('sketch.pattern.totalAngle')}`}
            data-sketch-pattern-field={`${pattern.id}:totalAngleDeg`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setTotalAngleDeg(e.target.value)}
            onBlur={() => commitField('totalAngleDeg', totalAngleDeg)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('totalAngleDeg', totalAngleDeg);
              }
            }}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.centerXShort')}</span>
          <Input
            type="number"
            step="any"
            value={centerX}
            aria-label={`${pattern.id} ${t('sketch.pattern.centerXShort')}`}
            data-sketch-pattern-field={`${pattern.id}:centerX`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setCenterX(e.target.value)}
            onBlur={() => commitField('centerX', centerX)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('centerX', centerX);
              }
            }}
          />
        </label>
        <label className="min-w-0 space-y-0.5 text-[11px] text-muted-foreground">
          <span className="block truncate">{t('sketch.pattern.centerYShort')}</span>
          <Input
            type="number"
            step="any"
            value={centerY}
            aria-label={`${pattern.id} ${t('sketch.pattern.centerYShort')}`}
            data-sketch-pattern-field={`${pattern.id}:centerY`}
            className="h-7 w-full min-w-0 px-1.5 font-mono text-[12px]"
            onChange={e => setCenterY(e.target.value)}
            onBlur={() => commitField('centerY', centerY)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitField('centerY', centerY);
              }
            }}
          />
        </label>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11.5px] text-muted-foreground">
          {t('sketch.pattern.rotateInstances')}
        </span>
        <Switch
          checked={pattern.rotateInstances}
          aria-label={`${pattern.id} ${t('sketch.pattern.rotateInstances')}`}
          data-sketch-pattern-rotate={pattern.id}
          onCheckedChange={checked => onPatch({ rotateInstances: checked })}
        />
      </div>

      {error && (
        <div role="alert" className="text-[11px] leading-snug text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}

export const SketchAssociativePatternsSection = memo(function SketchAssociativePatternsSection({
  sketch,
  onReplaceSketch,
}: Props) {
  const t = useStudioT();
  const patterns: readonly SketchPatternGroup[] = sketch.patterns ?? [];
  const [errorsById, setErrorsById] = useState<Readonly<Record<string, string>>>({});

  if (patterns.length === 0) return null;

  const handlePatch = (patternId: string, patch: AssociativeSketchPatternPatch) => {
    const res = updateSketchAssociativePattern(sketch, patternId, patch);
    if (!res.ok) {
      setErrorsById(prev => ({ ...prev, [patternId]: res.reason }));
      return;
    }
    setErrorsById(prev => {
      if (!(patternId in prev)) return prev;
      const next = { ...prev };
      delete next[patternId];
      return next;
    });
    onReplaceSketch?.(res.sketch);
  };

  const handleExplode = (patternId: string) => {
    const res = explodeSketchAssociativePattern(sketch, patternId);
    if (res.ok) {
      onReplaceSketch?.(res.sketch);
    }
  };

  const handleDelete = (patternId: string) => {
    const res = deleteSketchAssociativePattern(sketch, patternId, true);
    if (res.ok) {
      onReplaceSketch?.(res.sketch);
    }
  };

  return (
    <div
      className="mt-2.5 border-t border-border/50 pt-2.5"
      data-sketch-associative-patterns="true"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[12px] font-medium text-foreground">
            {t('sketch.pattern.inspectorTitle', { count: patterns.length })}
          </span>
          <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
            {patterns.length}
          </Badge>
        </div>
      </div>
      <div role="list" aria-label={t('sketch.pattern.inspectorTitle', { count: patterns.length })} className="space-y-1.5">
        {patterns.map(pattern =>
          pattern.kind === 'linear' ? (
            <LinearPatternCard
              key={pattern.id}
              pattern={pattern}
              error={errorsById[pattern.id] ?? null}
              onPatch={patch => handlePatch(pattern.id, patch)}
              onExplode={() => handleExplode(pattern.id)}
              onDelete={() => handleDelete(pattern.id)}
            />
          ) : (
            <CircularPatternCard
              key={pattern.id}
              pattern={pattern}
              error={errorsById[pattern.id] ?? null}
              onPatch={patch => handlePatch(pattern.id, patch)}
              onExplode={() => handleExplode(pattern.id)}
              onDelete={() => handleDelete(pattern.id)}
            />
          ),
        )}
      </div>
    </div>
  );
});
