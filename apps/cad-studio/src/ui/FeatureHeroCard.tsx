import { useRef, useState } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  applyFeatureHeroParamEdit,
  type ContextPrimaryAction,
  type ContextPrimaryActionId,
  type FeatureHeroParam,
  type FeatureHeroSummary,
} from './featureHeroModel';

export interface HeroParamKeyEventLike {
  readonly key: string;
  readonly currentTarget: { readonly value: string; blur(): void };
  stopPropagation(): void;
  preventDefault(): void;
}

export interface HeroParamBlurEventLike {
  readonly currentTarget: { readonly value: string };
}

/**
 * Coordinates keyboard commit/cancel (`Enter` / `Escape`) with synchronous `blur()`
 * so `onBlur` never fires a duplicate commit on `Enter` or an accidental commit on `Escape` (#321).
 */
export function createHeroParamBlurHandlers({
  skipNextBlurRef,
  commitDraft,
  cancelDraft,
}: {
  readonly skipNextBlurRef: { current: boolean };
  readonly commitDraft: (raw: string) => void;
  readonly cancelDraft: () => void;
}) {
  return {
    resetSkip() {
      skipNextBlurRef.current = false;
    },
    onKeyDown(e: HeroParamKeyEventLike) {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        skipNextBlurRef.current = true;
        commitDraft(e.currentTarget.value);
        e.currentTarget.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        skipNextBlurRef.current = true;
        cancelDraft();
        e.currentTarget.blur();
      }
    },
    onBlur(e: HeroParamBlurEventLike) {
      if (skipNextBlurRef.current) {
        skipNextBlurRef.current = false;
        return;
      }
      commitDraft(e.currentTarget.value);
    },
  };
}

export interface FeatureHeroCardProps {
  readonly doc: StudioDoc;
  readonly hero: FeatureHeroSummary | null;
  readonly actions: readonly ContextPrimaryAction[];
  readonly disabled?: boolean;
  readonly onCommitDoc: (next: StudioDoc) => boolean;
  readonly onOpenFeature?: (nodeIndex: number) => void;
  readonly onEditSketch?: (sketchIndex: number) => void;
  readonly onTriggerAction?: (actionId: ContextPrimaryActionId) => void;
  readonly onNotify?: (notice: { title: string; hint?: string }) => void;
}

function HeroParamInput({
  doc,
  hero,
  param,
  disabled,
  onCommitDoc,
  onOpenFeature,
  onNotify,
}: {
  readonly doc: StudioDoc;
  readonly hero: FeatureHeroSummary;
  readonly param: FeatureHeroParam;
  readonly disabled?: boolean;
  readonly onCommitDoc: (next: StudioDoc) => boolean;
  readonly onOpenFeature?: (nodeIndex: number) => void;
  readonly onNotify?: (notice: { title: string; hint?: string }) => void;
}) {
  const t = useStudioT();
  const formatted = fmt(param.value);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const skipNextBlurRef = useRef(false);
  const label = t(param.labelKey);

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setDraft(null);
      setError(null);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || Math.abs(parsed - param.value) < 1e-9) {
      setDraft(null);
      setError(null);
      return;
    }
    const res = applyFeatureHeroParamEdit(doc, hero.nodeIndex, param.key, parsed);
    if (!res.ok) {
      setError(t(res.errorKey));
      return;
    }
    if (onCommitDoc(res.nextDoc)) {
      setDraft(null);
      setError(null);
      onNotify?.({
        title: t('inspector.hero.updatedToast', {
          feature: hero.label,
          label,
          value: fmt(parsed),
          unit: param.unit === '°' || param.unit === '×' ? param.unit : ` ${param.unit}`,
        }),
        hint: t('inspector.hero.updatedHint'),
      });
    }
  };

  const handlers = createHeroParamBlurHandlers({
    skipNextBlurRef,
    commitDraft,
    cancelDraft: () => {
      setDraft(null);
      setError(null);
    },
  });

  if (!param.editable) {
    return (
      <div className="insp-metric" data-hero-param={param.key}>
        <span className="insp-metric-label">{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-6 justify-start px-0 font-mono text-xs font-semibold text-foreground hover:text-primary"
          disabled={disabled || !onOpenFeature}
          onClick={() => onOpenFeature?.(hero.nodeIndex)}
        >
          {formatted} {param.unit}
        </Button>
      </div>
    );
  }

  return (
    <div className="insp-metric" data-hero-param={param.key}>
      <label className="insp-metric-label" htmlFor={`hero-param-${hero.nodeIndex}-${param.key}`}>
        {label} ({param.unit})
      </label>
      <Input
        id={`hero-param-${hero.nodeIndex}-${param.key}`}
        type="number"
        step={param.step}
        min={param.min}
        max={param.max}
        disabled={disabled}
        aria-label={`${label} (${param.unit})`}
        aria-invalid={error ? true : undefined}
        data-hero-param-input={param.key}
        className="h-7 px-2 font-mono text-xs"
        value={draft ?? formatted}
        onFocus={() => handlers.resetSkip()}
        onChange={e => {
          handlers.resetSkip();
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={e => handlers.onKeyDown(e)}
        onBlur={e => handlers.onBlur(e)}
      />
      {error && (
        <span className="text-[11px] text-destructive" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * Direct ↔ Parametric 1-Click Feature Hero Card + Context-Exact Primary Action Strip (UX Overhaul #4).
 */
export function FeatureHeroCard({
  doc,
  hero,
  actions,
  disabled = false,
  onCommitDoc,
  onOpenFeature,
  onEditSketch,
  onTriggerAction,
  onNotify,
}: FeatureHeroCardProps) {
  const t = useStudioT();
  if (!hero && actions.length === 0) return null;

  return (
    <div className="insp-body mb-2.5" data-feature-hero-card="true">
      {hero && (
        <div className="insp-group" data-feature-hero-node={hero.nodeIndex}>
          <div className="insp-row-head gap-1.5">
            <span className="insp-group-title min-w-0 truncate">{hero.label}</span>
            <div className="flex shrink-0 items-center gap-1">
              {hero.sketchIndex !== undefined && onEditSketch && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="shrink-0 whitespace-nowrap"
                  disabled={disabled}
                  data-feature-hero-edit-sketch="true"
                  onClick={() => onEditSketch(hero.sketchIndex!)}
                >
                  {t('inspector.hero.editSketch')}
                </Button>
              )}
              {onOpenFeature && (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  className="shrink-0 whitespace-nowrap"
                  disabled={disabled}
                  data-feature-hero-edit="true"
                  onClick={() => onOpenFeature(hero.nodeIndex)}
                >
                  {t('inspector.hero.editFeature')}
                </Button>
              )}
            </div>
          </div>
          {hero.params.length > 0 && (
            <div className={hero.params.length === 1 ? 'grid grid-cols-1 gap-1.5' : 'insp-metrics'}>
              {hero.params.map(param => (
                <HeroParamInput
                  key={`${hero.nodeIndex}:${param.key}:${param.value}`}
                  doc={doc}
                  hero={hero}
                  param={param}
                  disabled={disabled}
                  onCommitDoc={onCommitDoc}
                  onOpenFeature={onOpenFeature}
                  onNotify={onNotify}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {actions.length > 0 && onTriggerAction && (
        <div className="insp-group" data-context-primary-actions="true">
          <div className="grid grid-cols-2 gap-1.5">
            {actions.slice(0, 4).map(action => (
              <Button
                key={action.id}
                type="button"
                variant={action.primary ? 'default' : 'outline'}
                size="xs"
                disabled={disabled}
                data-context-action={action.id}
                onClick={() => onTriggerAction(action.id)}
              >
                {t(action.labelKey)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
