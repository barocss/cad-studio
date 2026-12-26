import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type {
  BuildBarocadCardData,
  BuildChatMessage,
  BuildCritiqueItem,
  BuildVariantCard,
} from './buildModeTypes';

function BarocadCodeCard({
  messageId,
  barocad,
  onUpdateParam,
}: {
  readonly messageId: string;
  readonly barocad: BuildBarocadCardData;
  readonly onUpdateParam?: (messageId: string, paramName: string, value: number) => void;
}) {
  const t = useStudioT();
  const [codeExpanded, setCodeExpanded] = useState(false);
  const passedCount = barocad.checks.filter(c => c.passed).length;

  return (
    <div
      className="space-y-2 rounded-xl border border-[#2a3142] bg-[#121622] p-2.5"
      data-build-barocad-card="true"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-md border border-[#3b82f6]/40 bg-[#3b82f6]/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#7db4ff]">
            {t('buildMode.barocad.title')}
          </span>
          {barocad.parts.length > 0 && (
            <span className="rounded-md border border-[#2a3142] bg-[#1a2030] px-1.5 py-0.5 font-mono text-[11px] text-[#cbd5e1]">
              {t('buildMode.barocad.partsCount', { count: barocad.parts.length })}
            </span>
          )}
          {barocad.params.length > 0 && (
            <span className="rounded-md border border-[#2a3142] bg-[#1a2030] px-1.5 py-0.5 font-mono text-[11px] text-[#cbd5e1]">
              {t('buildMode.barocad.paramsCount', { count: barocad.params.length })}
            </span>
          )}
          {barocad.checks.length > 0 && (
            <span
              className={
                passedCount === barocad.checks.length
                  ? 'rounded-md border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300'
                  : 'rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300'
              }
            >
              {t('buildMode.barocad.checksPassed', { passed: passedCount, total: barocad.checks.length })}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-6 px-1.5 text-[11px] font-medium text-[#7db4ff] hover:bg-[#1e2638] hover:text-white"
          onClick={() => setCodeExpanded(v => !v)}
          data-build-barocad-toggle="true"
        >
          {codeExpanded ? t('buildMode.barocad.hideCode') : t('buildMode.barocad.showCode')}
        </Button>
      </div>

      {barocad.params.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5" data-build-barocad-params="true">
          {barocad.params.map(p => (
            <div
              key={p.name}
              className="flex items-center justify-between gap-1.5 rounded-lg border border-[#23293a] bg-[#171c29] px-2 py-1"
            >
              <span className="truncate font-mono text-[11px] text-[#94a3b8]" title={p.name}>
                {p.name}
              </span>
              <Input
                type="number"
                value={Number.isInteger(p.value) ? String(p.value) : String(Math.round(p.value * 100) / 100)}
                min={p.min}
                max={p.max}
                step="any"
                className="h-6 w-16 border-[#2c3448] bg-[#0f131d] px-1.5 py-0 text-right font-mono text-[11px] text-[#f1f5f9]"
                onChange={event => {
                  const nextVal = Number(event.target.value);
                  if (Number.isFinite(nextVal) && nextVal > 0) {
                    onUpdateParam?.(messageId, p.name, nextVal);
                  }
                }}
              />
            </div>
          ))}
        </div>
      )}

      {barocad.checks.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {barocad.checks.map((c, idx) => (
            <span
              key={`${c.expr}-${idx}`}
              className={
                c.passed
                  ? 'inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300'
                  : 'inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300'
              }
            >
              <span>{c.passed ? '✓' : '!'}</span>
              <span>{c.expr}</span>
            </span>
          ))}
        </div>
      )}

      {codeExpanded && (
        <pre
          className="max-h-56 overflow-auto rounded-lg border border-[#23293a] bg-[#0c0f17] p-2 font-mono text-[11px] leading-relaxed text-[#cbd5e1]"
          data-build-barocad-source="true"
        >
          <code>{barocad.source}</code>
        </pre>
      )}
    </div>
  );
}

export interface BuildChatCardsProps {
  readonly message: BuildChatMessage;
  readonly isPillsCollapsed: boolean;
  readonly canUndo: boolean;
  readonly onTogglePills: () => void;
  readonly onUndo: () => void;
  readonly onSelectVariant: (messageId: string, variant: BuildVariantCard) => void;
  readonly onRefineVariant: (variant: BuildVariantCard) => void;
  readonly onToggleCritiqueItem: (messageId: string, itemId: string) => void;
  readonly onApplyCritique: (messageId: string, items: readonly BuildCritiqueItem[]) => void;
  readonly onUpdateBarocadParam?: (messageId: string, paramName: string, value: number) => void;
}

export function BuildChatCards({
  message,
  isPillsCollapsed,
  canUndo,
  onTogglePills,
  onUndo,
  onSelectVariant,
  onRefineVariant,
  onToggleCritiqueItem,
  onApplyCritique,
  onUpdateBarocadParam,
}: BuildChatCardsProps) {
  const t = useStudioT();

  return (
    <>
      {message.barocad && (
        <BarocadCodeCard
          messageId={message.id}
          barocad={message.barocad}
          onUpdateParam={onUpdateBarocadParam}
        />
      )}
      {message.verificationPills && message.verificationPills.length > 0 && (
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="flex h-auto w-full items-center justify-between p-0 text-left text-[12px] font-medium text-emerald-300 hover:bg-transparent hover:text-emerald-200"
            onClick={onTogglePills}
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon name="check" small />
              {t('buildMode.chat.verifiedHeader', { count: message.verificationPills.length })}
            </span>
            <span className="text-[11px] text-emerald-400/80">
              {isPillsCollapsed ? '+' : '−'}
            </span>
          </Button>
          {!isPillsCollapsed && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {message.verificationPills.map(pill => (
                <span
                  key={pill.id}
                  className={
                    pill.ok
                      ? 'inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-[#121a19] px-2 py-0.5 font-mono text-[11px] text-emerald-300'
                      : 'inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300'
                  }
                >
                  <span className="text-[#94a3b8]">{pill.label}:</span>
                  <span>{pill.value}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {message.specDiffs && message.specDiffs.length > 0 && (
        <div
          className="rounded-lg border border-[#2a3142] bg-[#131722] p-2.5"
          data-build-delta-card="true"
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
              {t('buildMode.chat.deltaTitle')}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-auto px-1 py-0 text-[12px] font-medium text-[#7db4ff] hover:bg-transparent hover:underline disabled:opacity-40"
              disabled={!canUndo}
              onClick={onUndo}
            >
              {t('buildMode.undo')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {message.specDiffs.map((diff, idx) => (
              <span
                key={`${diff.param}-${idx}`}
                className="inline-flex items-center gap-1 rounded-md border border-[#2c3448] bg-[#1a2030] px-2 py-0.5 font-mono text-[11px] text-[#e2e8f0]"
              >
                <span className="text-[#94a3b8]">{diff.param}:</span>
                <span className="text-[#94a3b8] line-through">{diff.from}</span>
                <span className="text-[#7db4ff]">→</span>
                <span className="font-semibold text-white">
                  {diff.to}
                  {diff.unit ? ` ${diff.unit}` : ''}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {message.variants && message.variants.length > 0 && (
        <div className="space-y-2" data-build-variants-card="true">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
            {t('buildMode.chat.variantsTitle')}
          </div>
          <div className="grid grid-cols-1 gap-2">
            {message.variants.map(variant => {
              const isActive = message.activeVariantId === variant.id;
              return (
                <div
                  key={variant.id}
                  className={
                    isActive
                      ? 'flex items-center gap-2.5 rounded-xl border-2 border-[#3b82f6] bg-[#1a2236] p-2.5 transition-colors'
                      : 'flex items-center gap-2.5 rounded-xl border border-[#2a3142] bg-[#131722] p-2.5 transition-colors hover:border-[#3b82f6]/50'
                  }
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2.5 p-0 text-left hover:bg-transparent"
                    onClick={() => onSelectVariant(message.id, variant)}
                    data-build-variant-card={variant.key}
                  >
                    <span
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/15 font-mono text-[12px] font-bold text-white shadow-inner"
                      style={{ background: variant.swatchGradient }}
                    >
                      {variant.key}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-[#f1f5f9]">
                        {variant.title}
                      </span>
                      <span className="block truncate text-[11px] text-[#94a3b8]">
                        {variant.subtitle}
                      </span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 shrink-0 border-[#3b82f6]/40 bg-[#3b82f6]/15 px-2 text-[11px] font-medium text-[#7db4ff] hover:bg-[#3b82f6]/25 hover:text-white"
                    onClick={() => onRefineVariant(variant)}
                  >
                    {t('buildMode.chat.refineThis')}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {message.critiqueItems && message.critiqueItems.length > 0 && (
        <div
          className="space-y-2 rounded-xl border border-[#2a3142] bg-[#131722] p-3"
          data-build-critique-card="true"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#f1f5f9]">
              {t('buildMode.chat.critiqueTitle')}
            </span>
            <div className="flex items-center gap-1.5">
              {message.critiqueApplied && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-6 border-[#2a3142] bg-transparent px-2 text-[11px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/50"
                  disabled={!canUndo}
                  onClick={onUndo}
                >
                  {t('buildMode.undo')}
                </Button>
              )}
              <Button
                type="button"
                variant="default"
                size="xs"
                className="h-7 bg-[#3b82f6] px-2.5 text-[12px] font-medium text-white hover:bg-[#2563eb] disabled:opacity-40"
                disabled={!message.critiqueItems.some(i => i.checked)}
                onClick={() => onApplyCritique(message.id, message.critiqueItems ?? [])}
                data-build-critique-apply="true"
              >
                {message.critiqueApplied ? t('buildMode.chat.applied') : t('buildMode.chat.applyAll')}
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            {message.critiqueItems.map(item => (
              <label
                key={item.id}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#232836] bg-[#181d2a] p-2 hover:border-[#3b82f6]/40"
              >
                <Checkbox
                  className="mt-0.5"
                  checked={item.checked}
                  onCheckedChange={() => onToggleCritiqueItem(message.id, item.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-medium text-[#e2e8f0]">
                    {item.title}
                  </span>
                  <span className="block text-[11px] text-[#94a3b8]">
                    {item.detail}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
