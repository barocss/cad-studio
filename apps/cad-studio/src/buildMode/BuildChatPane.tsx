import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type {
  BuildBarocadEditResult,
  BuildChatMessage,
  BuildCritiqueItem,
  BuildPin,
  BuildVariantCard,
} from './buildModeTypes';
import type { BuildChatConnectionState } from './buildChatSseBridge';
import { BuildChatCards } from './BuildChatCards';

export interface BuildChatPaneProps {
  readonly fileName: string;
  readonly versionNumber: number;
  readonly featureCount: number;
  readonly canUndo: boolean;
  readonly connection: BuildChatConnectionState;
  readonly streaming: boolean;
  readonly activeToolLabel: string | null;
  readonly messages: readonly BuildChatMessage[];
  readonly activePin: BuildPin | null;
  readonly draftPrompt: string;
  readonly onDraftPromptChange: (value: string) => void;
  readonly onSendPrompt: (text: string) => void;
  readonly onNewBuild: () => void;
  readonly onUndo: () => void;
  readonly onClearActivePin: () => void;
  readonly onImportFile: (file: File) => void;
  readonly onSelectVariant: (messageId: string, variant: BuildVariantCard) => void;
  readonly onRefineVariant: (variant: BuildVariantCard) => void;
  readonly onToggleCritiqueItem: (messageId: string, itemId: string) => void;
  readonly onApplyCritique: (messageId: string, items: readonly BuildCritiqueItem[]) => void;
  readonly onUpdateBarocadParam?: (messageId: string, paramName: string, value: number) => void;
  readonly onEditBarocadSource?: (messageId: string, nextSource: string) => BuildBarocadEditResult;
  readonly onSelfImproveBarocad?: (messageId: string) => void;
  readonly onDecompileCurrentDoc?: () => void;
  readonly onDownloadBarocad?: (source: string) => void;
}

export function BuildChatPane({
  fileName,
  versionNumber,
  featureCount,
  canUndo,
  connection,
  streaming,
  activeToolLabel,
  messages,
  activePin,
  draftPrompt,
  onDraftPromptChange,
  onSendPrompt,
  onNewBuild,
  onUndo,
  onClearActivePin,
  onImportFile,
  onSelectVariant,
  onRefineVariant,
  onToggleCritiqueItem,
  onApplyCritique,
  onUpdateBarocadParam,
  onEditBarocadSource,
  onSelfImproveBarocad,
  onDecompileCurrentDoc,
  onDownloadBarocad,
}: BuildChatPaneProps) {
  const t = useStudioT();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [collapsedPills, setCollapsedPills] = useState<Readonly<Record<string, boolean>>>({});

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, streaming]);

  const handleSubmit = () => {
    const trimmed = draftPrompt.trim();
    if (!trimmed || streaming) return;
    onSendPrompt(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const suggestionChips: readonly { readonly id: string; readonly label: string }[] = [
    { id: 'variants', label: t('buildMode.chip.variants') },
    { id: 'critique', label: t('buildMode.chip.critique') },
    { id: 'physics', label: t('buildMode.chip.physics') },
    { id: 'stress', label: t('buildMode.chip.stress') },
    { id: 'export', label: t('buildMode.chip.export') },
  ];

  const displayName = fileName === 'Untitled' ? t('file.untitled') : fileName;

  return (
    <aside
      className="flex h-full min-h-0 flex-col border-r border-[#232836] bg-[#151821] text-[#e6eaf2]"
      data-build-chat-pane="true"
    >
      {/* Minimal Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[#232836] px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#3b82f6]/15 text-[#7db4ff]">
            <Icon name="deployed_code" small />
          </span>
          <span
            className="min-w-[64px] truncate text-[13px] font-semibold tracking-tight text-[#f3f6fb]"
            title={displayName}
          >
            {displayName}
          </span>
          <span
            className="shrink-0 rounded-full border border-[#2a3142] bg-[#1c2130] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#94a3b8]"
            title={t('buildMode.versionTip', { count: featureCount })}
            data-build-version-pill="true"
          >
            {t('buildMode.versionPill', { version: versionNumber })}
          </span>
          <span
            className={
              connection.mode === 'gemini-live'
                ? 'inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300'
                : 'inline-flex shrink-0 items-center gap-1 rounded-full border border-[#2a3142] bg-[#1b202d] px-1.5 py-0.5 text-[11px] font-medium text-[#94a3b8]'
            }
            data-build-connection-pill={connection.mode}
            title={connection.mode === 'gemini-live' && connection.model ? connection.model : undefined}
          >
            <span
              className={
                connection.mode === 'gemini-live'
                  ? 'size-1.5 rounded-full bg-emerald-400'
                  : 'size-1.5 rounded-full bg-slate-500'
              }
            />
            <span>
              {connection.mode === 'gemini-live'
                ? connection.runtime === 'agy'
                  ? t('buildMode.status.antigravityLive')
                  : t('buildMode.status.geminiLive')
                : t('buildMode.status.localInstant')}
            </span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onDecompileCurrentDoc && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#7db4ff] hover:border-[#3b82f6]/50 hover:text-white disabled:opacity-40"
              disabled={streaming || featureCount === 0}
              onClick={onDecompileCurrentDoc}
              data-build-decompile-btn="true"
              title={t('buildMode.barocad.decompileTip')}
            >
              <Icon name="wrap_text" small />
              <span>{t('buildMode.barocad.decompileBtn')}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="size-7 border-[#2a3142] bg-[#1b202d] p-0 text-[#cbd5e1] hover:border-[#3b82f6]/50 hover:text-white disabled:opacity-40"
            disabled={!canUndo}
            onClick={onUndo}
            data-build-undo-btn="true"
            title={t('buildMode.undo')}
            aria-label={t('buildMode.undo')}
          >
            <Icon name="undo" small />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-2 text-[12px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/50 hover:text-white"
            onClick={onNewBuild}
            data-build-new-btn="true"
          >
            <Icon name="add_box" small />
            <span>{t('buildMode.newBuild')}</span>
          </Button>
        </div>
      </header>

      {/* Scrollable Chat Stream */}
      <div
        ref={scrollRef}
        className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 py-4"
        data-build-chat-stream="true"
      >
        {messages.length === 0 && (
          <div className="rounded-xl border border-[#232836] bg-[#1a1f2c]/70 p-4">
            <h2 className="text-[14px] font-semibold text-[#f1f5f9]">
              {t('buildMode.chat.welcomeTitle')}
            </h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#94a3b8]">
              {t('buildMode.chat.welcomeBody')}
            </p>
          </div>
        )}

        {messages.map(msg => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={isUser ? 'flex flex-col items-end gap-1.5' : 'flex flex-col items-start gap-2'}
              data-build-msg-role={msg.role}
            >
              {isUser ? (
                <div className="max-w-[90%] rounded-2xl rounded-br-sm border border-[#3b82f6]/35 bg-[#1e2a42] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#f1f5f9]">
                  {msg.pinRef && (
                    <div className="mb-1.5 inline-flex items-center gap-1 rounded-md border border-[#3b82f6]/45 bg-[#3b82f6]/15 px-2 py-0.5 text-[11px] font-medium text-[#7db4ff]">
                      <span>{t('buildMode.chat.pinTag', { number: msg.pinRef.number, label: msg.pinRef.label })}</span>
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </div>
              ) : (
                <div
                  className={
                    msg.isError
                      ? 'w-full space-y-2.5 rounded-2xl rounded-bl-sm border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-[13px] leading-relaxed text-rose-200'
                      : 'w-full space-y-2.5 rounded-2xl rounded-bl-sm border border-[#232836] bg-[#191d28] px-3.5 py-3 text-[13px] leading-relaxed text-[#e2e8f0]'
                  }
                  data-build-msg-error={msg.isError ? 'true' : undefined}
                >
                  {msg.toolSteps && msg.toolSteps.length > 0 && (
                    <div className="flex flex-col gap-1" data-build-tool-steps="true">
                      {msg.toolSteps.map((step, idx) => (
                        <div
                          key={`${step.name}-${idx}`}
                          className={
                            step.isError
                              ? 'inline-flex items-center gap-1.5 text-[11px] font-mono text-rose-300'
                              : 'inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300/90'
                          }
                        >
                          <span>{step.isError ? '✕' : '✓'}</span>
                          <span className="font-semibold">{step.name}</span>
                          {step.summary && (
                            <span className="truncate text-[#94a3b8]">{step.summary}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                  <BuildChatCards
                    message={msg}
                    isPillsCollapsed={Boolean(collapsedPills[msg.id])}
                    canUndo={canUndo}
                    streaming={streaming}
                    onTogglePills={() =>
                      setCollapsedPills(prev => ({ ...prev, [msg.id]: !prev[msg.id] }))
                    }
                    onUndo={onUndo}
                    onSelectVariant={onSelectVariant}
                    onRefineVariant={onRefineVariant}
                    onToggleCritiqueItem={onToggleCritiqueItem}
                    onApplyCritique={onApplyCritique}
                    onUpdateBarocadParam={onUpdateBarocadParam}
                    onEditBarocadSource={onEditBarocadSource}
                    onSelfImproveBarocad={onSelfImproveBarocad}
                    onDownloadBarocad={onDownloadBarocad}
                  />
                </div>
              )}
            </div>
          );
        })}

        {streaming && (
          <div
            className="inline-flex items-center gap-2 self-start rounded-xl border border-[#2a3142] bg-[#191d28] px-3 py-2 text-[12px] text-[#94a3b8]"
            data-build-streaming-status="true"
          >
            <span className="size-2 animate-pulse rounded-full bg-[#3b82f6]" />
            <span>
              {activeToolLabel
                ? t('buildMode.status.toolStep', { name: activeToolLabel })
                : connection.mode === 'gemini-live' && connection.runtime === 'agy'
                  ? t('buildMode.status.streamingAgy')
                  : t('buildMode.status.streaming')}
            </span>
          </div>
        )}
      </div>

      {/* Quick Suggestion Chips */}
      <div className="flex shrink-0 flex-wrap gap-1.5 border-t border-[#232836] px-3.5 pt-2.5 pb-1.5">
        {suggestionChips.map(chip => (
          <Button
            key={chip.id}
            type="button"
            variant="outline"
            size="xs"
            className="h-7 rounded-full border-[#2a3142] bg-[#1a1f2c] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/60 hover:bg-[#20283b] hover:text-white"
            onClick={() => onSendPrompt(chip.label)}
            data-build-chip={chip.id}
          >
            {chip.label}
          </Button>
        ))}
      </div>

      {/* Bottom Composer */}
      <div className="shrink-0 p-3 pt-1.5">
        <div className="rounded-xl border border-[#2a3142] bg-[#10131b] p-2 focus-within:border-[#3b82f6]/70">
          {activePin && (
            <div
              className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#3b82f6]/45 bg-[#3b82f6]/15 px-2.5 py-1 text-[12px] text-[#7db4ff]"
              data-build-active-pin-badge="true"
            >
              <span className="truncate font-medium">
                {t('buildMode.chat.pinTag', { number: activePin.number, label: activePin.label })}
                {' '}
                <span className="font-mono text-[11px] opacity-80">({activePin.worldHint})</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-5 w-5 shrink-0 p-0 text-[#cbd5e1] hover:bg-transparent hover:text-white"
                onClick={onClearActivePin}
                aria-label={t('buildMode.chat.removePin')}
              >
                <Icon name="close" small />
              </Button>
            </div>
          )}

          <Textarea
            rows={2}
            value={draftPrompt}
            onChange={event => onDraftPromptChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('buildMode.chat.placeholder')}
            className="min-h-[44px] w-full resize-none border-0 bg-transparent px-1 py-0.5 text-[13px] leading-snug text-[#f1f5f9] shadow-none placeholder:text-[#64748b] focus-visible:ring-0"
            data-build-chat-input="true"
          />

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-7 gap-1 border-[#2a3142] bg-[#181d29] px-2 text-[12px] text-[#cbd5e1] hover:border-[#3b82f6]/50 hover:text-white"
              onClick={() => fileInputRef.current?.click()}
              title={t('buildMode.chat.attachFile')}
              data-build-attach-btn="true"
            >
              <Icon name="folder_open" small />
              <span>STEP / CAD</span>
            </Button>

            <Button
              type="button"
              variant="default"
              size="xs"
              className="h-7 bg-[#3b82f6] px-3 text-[12px] font-semibold text-white hover:bg-[#2563eb] disabled:opacity-40"
              disabled={streaming || !draftPrompt.trim()}
              onClick={handleSubmit}
              data-build-send-btn="true"
            >
              <span>{t('buildMode.chat.send')}</span>
            </Button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          hidden
          accept=".barocad,.bcad,.step,.stp,.stl,.3mf,.obj,.igs,.iges,.dxf,.json"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) onImportFile(file);
            event.target.value = '';
          }}
        />
      </div>
    </aside>
  );
}
