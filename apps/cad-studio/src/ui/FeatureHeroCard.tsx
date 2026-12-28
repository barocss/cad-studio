import { useRef, useState } from 'react';
import { featureLabel, fmt, type StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import {
  CadPrefixUnitInput,
  ContextActionGrid,
  ContextActionTile,
  InspectorFieldRow,
  InspectorSection,
} from '@/components/ui/inspector';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { Icon } from './atoms';
import { commandIconName } from './commandIcons';
import {
  applyFeatureHeroParamEdit,
  type ContextPrimaryAction,
  type ContextPrimaryActionId,
  type FeatureHeroParam,
  type FeatureHeroSummary,
} from './featureHeroModel';

function resolveContextActionCommandId(id: ContextPrimaryActionId): string {
  if (id === 'edge-pipe') return 'sweep';
  if (id === 'select-edge-loop') return 'edit';
  return id;
}

export interface HeroParamKeyEventLike {
  readonly key: string;
  readonly currentTarget: { readonly value: string; blur(): void };
  stopPropagation(): void;
  preventDefault(): void;
}

export interface HeroParamBlurEventLike {
  readonly currentTarget: { readonly value: string };
}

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

/**
 * Preserves at least 1e-4 precision for small positive values (e.g. `Scale ×0.001`) so the
 * Inspector input field never rounds `0.001` down to invalid `0` (#1355).
 */
export function formatHeroParamValue(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (value !== 0 && Math.abs(value) < 0.01) {
    const cleaned = Number(value.toPrecision(4));
    return String(Object.is(cleaned, -0) ? 0 : cleaned);
  }
  return fmt(value);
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
  const locale = useStudioLocale();
  const formatted = formatHeroParamValue(param.value);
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
      const updatedNode = res.nextDoc.nodes[hero.nodeIndex];
      const nextLabel = updatedNode
        ? featureLabel(updatedNode, hero.nodeIndex, res.nextDoc.nodes)
        : hero.label;
      onNotify?.({
        title: t('inspector.hero.updatedToast', {
          feature: formatTreeFeatureLabel(nextLabel, locale),
          label,
          value: formatHeroParamValue(parsed),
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

  const inputId = `hero-param-${hero.nodeIndex}-${param.key}`;

  if (!param.editable) {
    return (
      <InspectorFieldRow label={label} data-hero-param={param.key}>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-8 w-full justify-between px-2.5 text-[12px] font-medium tabular-nums text-foreground hover:text-primary"
          disabled={disabled || !onOpenFeature}
          onClick={() => onOpenFeature?.(hero.nodeIndex)}
        >
          <span>{formatted}</span>
          <span className="text-[11px] font-normal text-muted-foreground">{param.unit}</span>
        </Button>
      </InspectorFieldRow>
    );
  }

  return (
    <InspectorFieldRow label={label} htmlFor={inputId} error={error} data-hero-param={param.key}>
      <CadPrefixUnitInput
        id={inputId}
        type="number"
        step={param.step}
        min={param.min}
        max={param.max}
        unit={param.unit}
        invalid={Boolean(error)}
        disabled={disabled}
        aria-label={`${label} (${param.unit})`}
        data-hero-param-input={param.key}
        value={draft ?? formatted}
        onStep={delta => {
          const stepAmt = Number(param.step) || 1;
          const baseVal = draft !== null && Number.isFinite(Number(draft)) ? Number(draft) : param.value;
          const next = Math.round((baseVal + delta * stepAmt) * 1000) / 1000;
          if (param.min !== undefined && next < param.min) return;
          if (param.max !== undefined && next > param.max) return;
          commitDraft(String(next));
        }}
        onFocus={() => handlers.resetSkip()}
        onChange={e => {
          handlers.resetSkip();
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={e => handlers.onKeyDown(e)}
        onBlur={e => handlers.onBlur(e)}
      />
    </InspectorFieldRow>
  );
}

/**
 * Direct ↔ Parametric 1-Click Feature Hero Section + Unified Topology Context Action Grid (Mockup #15).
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
  const locale = useStudioLocale();
  if (!hero && actions.length === 0) return null;
  const heroTitle = hero ? formatTreeFeatureLabel(hero.label, locale) : '';

  return (
    <div className="insp-hero-stack flex flex-col gap-2.5 pb-2.5 border-b border-border/70 mb-2.5" data-feature-hero-card="true">
      {hero && (
        <InspectorSection
          data-feature-hero-node={hero.nodeIndex}
          title={<span className="normal-case">{heroTitle}</span>}
          meta={
            <>
              {hero.sketchIndex !== undefined && onEditSketch && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="insp-chip-btn h-6 shrink-0 whitespace-nowrap rounded-md px-2 text-[11px] font-medium"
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
                  variant="outline"
                  size="xs"
                  className="insp-chip-btn h-6 shrink-0 whitespace-nowrap rounded-md px-2 text-[11px] font-medium"
                  disabled={disabled}
                  data-feature-hero-edit="true"
                  onClick={() => onOpenFeature(hero.nodeIndex)}
                >
                  {t('inspector.hero.editFeature')}
                </Button>
              )}
            </>
          }
        >
          {hero.params.length > 0 && (
            <div className="flex flex-col gap-1.5">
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
        </InspectorSection>
      )}

      {actions.length > 0 && onTriggerAction && (
        <div data-context-primary-actions="true">
          <ContextActionGrid>
            {actions.slice(0, 6).map(action => (
              <ContextActionTile
                key={action.id}
                primary={Boolean(action.primary)}
                disabled={disabled}
                data-context-action={action.id}
                data-primary-action={action.primary ? 'true' : undefined}
                icon={<Icon name={commandIconName(resolveContextActionCommandId(action.id), 'cad-' + resolveContextActionCommandId(action.id))} small />}
                onClick={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  onTriggerAction(action.id);
                }}
              >
                {t(action.labelKey)}
              </ContextActionTile>
            ))}
          </ContextActionGrid>
        </div>
      )}
    </div>
  );
}
