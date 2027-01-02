import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { Button } from '@/components/ui/button';
import {
  ChatConversation,
  ChatMarkdownText,
  ChatMessage,
  ChatMessageAvatar,
  ChatMessageBubble,
  ChatMessageMeta,
  ChatPromptInput,
  ChatPromptToolbar,
  ChatSuggestionBar,
  extractStreamingBarocadPreview,
} from '@/components/ui/chat';
import { Textarea } from '@/components/ui/textarea';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { BarocadParamUpdateHandler } from './paramSliderCoalescer';
import {
  MAX_BUILD_IMAGE_ATTACHMENTS,
  parseDataUrlToBuildImage,
  resolveSupportedBuildImageMime,
  type BuildBarocadEditResult,
  type BuildChatIntentMode,
  type BuildChatMessage,
  type BuildCritiqueItem,
  type BuildImageAttachment,
  type BuildPin,
  type BuildVariantCard,
  type BuildVersionSnapshot,
} from './buildModeTypes';
import type { BuildChatConnectionState } from './buildChatSseBridge';
import { BuildArchitectSpecCard, BuildChatCards } from './BuildChatCards';
import { FIVE_PROMPT_ENGINEERING_BENCHMARK } from './buildFivePromptBenchmark';
import { BuildVersionHistoryMenu } from './BuildPartsAndVersionsPopover';
import { BuildSampleGallery } from './BuildSampleGallery';
import type { BuildSampleId } from './buildSampleCatalog';

function readImageFileAsAttachment(file: File): Promise<BuildImageAttachment | null> {
  const mime = resolveSupportedBuildImageMime(file.type, file.name);
  if (!mime) return Promise.resolve(null);
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const id = `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      resolve(parseDataUrlToBuildImage(id, file.name || 'reference.png', result, mime));
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export interface BuildChatPaneProps {
  readonly fileName: string;
  readonly versionNumber: number;
  readonly versionSnapshots?: readonly BuildVersionSnapshot[];
  readonly activeVersionId?: string | null;
  readonly onRestoreVersion?: (snapshotId: string) => void;
  readonly featureCount: number;
  readonly canUndo: boolean;
  readonly connection: BuildChatConnectionState;
  readonly reconnecting?: boolean;
  readonly onReconnectChat?: () => void;
  readonly streaming: boolean;
  readonly onStopStreaming?: () => void;
  readonly autoRefineEnabled?: boolean;
  readonly onToggleAutoRefine?: () => void;
  readonly activeToolLabel: string | null;
  readonly streamingStageLabel?: string | null;
  readonly intentMode?: BuildChatIntentMode;
  readonly onIntentModeChange?: (mode: BuildChatIntentMode) => void;
  readonly streamingSculptLabel?: string | null;
  readonly samplesOpenRequestNonce?: number;
  readonly onOpenCodeTab?: () => void;
  readonly messages: readonly BuildChatMessage[];
  readonly activePin: BuildPin | null;
  readonly draftPrompt: string;
  readonly onDraftPromptChange: (value: string) => void;
  readonly onSendPrompt: (text: string, attachments?: readonly BuildImageAttachment[]) => void;
  readonly onNewBuild: () => void;
  readonly onUndo: () => void;
  readonly onClearActivePin: () => void;
  readonly onImportFile: (file: File) => void;
  readonly onNotify?: (title: string, hint: string) => void;
  readonly onSelectVariant: (messageId: string, variant: BuildVariantCard) => void;
  readonly onRefineVariant: (variant: BuildVariantCard) => void;
  readonly onToggleCritiqueItem: (messageId: string, itemId: string) => void;
  readonly onApplyCritique: (messageId: string, items: readonly BuildCritiqueItem[]) => void;
  readonly onUpdateBarocadParam?: BarocadParamUpdateHandler;
  readonly onEditBarocadSource?: (messageId: string, nextSource: string) => BuildBarocadEditResult;
  readonly onSelfImproveBarocad?: (messageId: string) => void;
  readonly onDecompileCurrentDoc?: () => void;
  readonly onDownloadBarocad?: (source: string) => void;
  readonly onLoadBarocadSample?: (sampleId: BuildSampleId) => void;
  readonly canReplay?: boolean;
  readonly onReplayBarocad?: () => void;
}

export function BuildChatPane({
  fileName,
  versionNumber,
  versionSnapshots = [],
  activeVersionId = null,
  onRestoreVersion,
  featureCount,
  canUndo,
  connection,
  reconnecting,
  onReconnectChat,
  streaming,
  onStopStreaming,
  autoRefineEnabled = true,
  onToggleAutoRefine,
  activeToolLabel,
  streamingStageLabel = null,
  intentMode = 'auto',
  onIntentModeChange,
  streamingSculptLabel = null,
  samplesOpenRequestNonce = 0,
  onOpenCodeTab,
  messages,
  activePin,
  draftPrompt,
  onDraftPromptChange,
  onSendPrompt,
  onNewBuild,
  onUndo,
  onClearActivePin,
  onImportFile,
  onNotify,
  onSelectVariant,
  onRefineVariant,
  onToggleCritiqueItem,
  onApplyCritique,
  onUpdateBarocadParam,
  onEditBarocadSource,
  onSelfImproveBarocad,
  onDecompileCurrentDoc,
  onDownloadBarocad,
  onLoadBarocadSample,
  canReplay,
  onReplayBarocad,
}: BuildChatPaneProps) {
  const t = useStudioT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [collapsedPills, setCollapsedPills] = useState<Readonly<Record<string, boolean>>>({});
  const [pendingImages, setPendingImages] = useState<readonly BuildImageAttachment[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [samplesDrawerOpen, setSamplesDrawerOpen] = useState(false);

  const handleSelectSamplePrompt = useCallback(
    (promptText: string) => {
      onDraftPromptChange(promptText);
      setSamplesDrawerOpen(false);
      window.requestAnimationFrame(() => {
        const el = composerInputRef.current;
        if (el) {
          el.focus();
          const end = promptText.length;
          el.setSelectionRange(end, end);
        }
      });
    },
    [onDraftPromptChange],
  );

  const handleInstantSampleLoad = useCallback(
    (sampleId: BuildSampleId) => {
      setSamplesDrawerOpen(false);
      onLoadBarocadSample?.(sampleId);
    },
    [onLoadBarocadSample],
  );

  const handleGenerateSampleAi = useCallback(
    (promptText: string) => {
      setSamplesDrawerOpen(false);
      onSendPrompt(promptText);
    },
    [onSendPrompt],
  );

  useEffect(() => {
    if (samplesOpenRequestNonce > 0) {
      setSamplesDrawerOpen(true);
    }
  }, [samplesOpenRequestNonce]);

  useEffect(() => {
    if (messages.length === 0) {
      setPendingImages([]);
      setSamplesDrawerOpen(false);
    }
  }, [messages.length]);

  useEffect(() => {
    if (!versionMenuOpen) return;
    const onDocClick = () => setVersionMenuOpen(false);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [versionMenuOpen]);

  const ingestIncomingFiles = useCallback(
    async (files: readonly File[]) => {
      if (files.length === 0) return;
      const imageFiles: File[] = [];
      const cadFiles: File[] = [];
      for (const f of files) {
        if (resolveSupportedBuildImageMime(f.type, f.name)) {
          imageFiles.push(f);
        } else {
          cadFiles.push(f);
        }
      }
      for (const cadFile of cadFiles) {
        onImportFile(cadFile);
      }
      if (imageFiles.length === 0) return;

      const parsed = (await Promise.all(imageFiles.map(readImageFileAsAttachment))).filter(
        (item): item is BuildImageAttachment => item !== null,
      );
      if (parsed.length === 0) return;

      setPendingImages(prev => {
        const remaining = MAX_BUILD_IMAGE_ATTACHMENTS - prev.length;
        if (remaining <= 0) {
          onNotify?.(
            t('buildMode.brandTitle'),
            t('buildMode.chat.imageLimitToast', { max: MAX_BUILD_IMAGE_ATTACHMENTS }),
          );
          return prev;
        }
        if (parsed.length > remaining) {
          onNotify?.(
            t('buildMode.brandTitle'),
            t('buildMode.chat.imageLimitToast', { max: MAX_BUILD_IMAGE_ATTACHMENTS }),
          );
        }
        return [...prev, ...parsed.slice(0, remaining)];
      });
    },
    [onImportFile, onNotify, t],
  );

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLElement>) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === 'file' && resolveSupportedBuildImageMime(item.type)) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        event.preventDefault();
        void ingestIncomingFiles(imageFiles);
      }
    },
    [ingestIncomingFiles],
  );

  const handleDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (event.dataTransfer?.types?.includes('Files')) {
      event.preventDefault();
      setDragActive(true);
    }
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragActive(false);
      const dropped = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
      if (dropped.length > 0) {
        void ingestIncomingFiles(dropped);
      }
    },
    [ingestIncomingFiles],
  );

  const handleSubmit = () => {
    const trimmed = draftPrompt.trim();
    if ((!trimmed && pendingImages.length === 0) || streaming) return;
    const attachmentsToSend = pendingImages;
    setPendingImages([]);
    onSendPrompt(trimmed, attachmentsToSend);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && streaming && onStopStreaming) {
      event.preventDefault();
      event.stopPropagation();
      onStopStreaming();
      return;
    }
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

  const chipsScrollRef = useRef<HTMLDivElement | null>(null);
  const [chipScrollState, setChipScrollState] = useState<{ left: boolean; right: boolean }>({ left: false, right: true });

  const syncChipScrollState = useCallback(() => {
    const el = chipsScrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setChipScrollState(prev => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    syncChipScrollState();
    const el = chipsScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncChipScrollState);
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncChipScrollState]);

  const scrollChipsBy = useCallback((deltaPx: number) => {
    const el = chipsScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: deltaPx, behavior: 'smooth' });
  }, []);

  const displayName = fileName === 'Untitled' ? t('file.untitled') : fileName;
  const canOpenVersionMenu = Boolean(onRestoreVersion && versionSnapshots.length > 0);
  const canSend = !streaming && (Boolean(draftPrompt.trim()) || pendingImages.length > 0);
  const connectionStatusLabel =
    connection.mode === 'gemini-live'
      ? connection.runtime === 'agy'
        ? t('buildMode.status.antigravityLive')
        : t('buildMode.status.geminiLive')
      : t('buildMode.status.localInstant');
  const connectionTooltip =
    connection.mode === 'gemini-live' && connection.model
      ? `${connectionStatusLabel} (${connection.model})`
      : connectionStatusLabel;

  return (
    <aside
      onPaste={handlePaste}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={
        dragActive
          ? 'relative flex h-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden border-r border-primary/70 bg-[#151821] text-[#e6eaf2] ring-2 ring-inset ring-primary/40'
          : 'relative flex h-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden border-r border-[#232836] bg-[#151821] text-[#e6eaf2]'
      }
      data-build-chat-pane="true"
    >
      {dragActive && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/70 bg-[#0f131d]/85 px-4 text-center text-[13px] font-semibold text-[#7db4ff] backdrop-blur-sm">
          {t('buildMode.chat.dropHint')}
        </div>
      )}

      {/* Minimal 2-Row Header (prevents filename & connection pill truncation in narrow sidebar) */}
      <header className="@container flex shrink-0 flex-col gap-1 border-b border-[#232836] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#3b82f6]/15 text-[#7db4ff]">
              <Icon name="deployed_code" small />
            </span>
            <span
              className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-[#f3f6fb]"
              title={displayName}
            >
              {displayName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onDecompileCurrentDoc && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-1.5 text-[12px] font-medium text-[#7db4ff] hover:border-[#3b82f6]/50 hover:text-white disabled:opacity-40"
                disabled={streaming || featureCount === 0}
                onClick={onDecompileCurrentDoc}
                data-build-decompile-btn="true"
                title={t('buildMode.barocad.decompileTip')}
              >
                <Icon name="wrap_text" small />
                <span className="@max-[430px]:hidden">{t('buildMode.barocad.decompileBtn')}</span>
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
              className="h-7 gap-1 border-[#2a3142] bg-[#1b202d] px-1.5 text-[12px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/50 hover:text-white"
              onClick={() => {
                setPendingImages([]);
                onNewBuild();
              }}
              data-build-new-btn="true"
            >
              <Icon name="add_box" small />
              <span>{t('buildMode.newBuild')}</span>
            </Button>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-1.5 pl-[30px]">
          <div className="relative shrink-0">
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-expanded={versionMenuOpen}
              onClick={event => {
                event.stopPropagation();
                if (canOpenVersionMenu) setVersionMenuOpen(prev => !prev);
              }}
              className={
                versionMenuOpen
                  ? 'h-5 gap-0.5 rounded-full border-primary bg-primary/20 px-1.5 font-mono text-[11px] font-semibold text-white'
                  : 'h-5 gap-0.5 rounded-full border-[#2a3142] bg-[#1c2130] px-1.5 font-mono text-[11px] font-medium text-[#cbd5e1] hover:border-primary/60 hover:text-white'
              }
              title={t('buildMode.versionTip', { count: featureCount })}
              data-build-version-pill="true"
            >
              <span>{t('buildMode.versionPill', { version: versionNumber })}</span>
              {canOpenVersionMenu && <Icon name="expand_more" small />}
            </Button>

            {versionMenuOpen && canOpenVersionMenu && onRestoreVersion && (
              <BuildVersionHistoryMenu
                snapshots={versionSnapshots}
                activeVersionId={activeVersionId}
                onRestoreVersion={onRestoreVersion}
                onClose={() => setVersionMenuOpen(false)}
              />
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={reconnecting}
            onClick={() => onReconnectChat?.()}
            className={
              connection.mode === 'gemini-live'
                ? 'h-5 min-w-0 shrink gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200'
                : 'h-5 min-w-0 shrink gap-1 rounded-full border border-[#2a3142] bg-[#1b202d] px-2 py-0 text-[11px] font-medium text-[#94a3b8] hover:border-primary/60 hover:bg-[#232a3b] hover:text-white'
            }
            data-build-connection-pill={connection.mode}
            title={`${connectionTooltip} — ${t('buildMode.offline.clickToReconnect')}`}
          >
            <span
              className={
                connection.mode === 'gemini-live'
                  ? 'size-1.5 shrink-0 rounded-full bg-emerald-400'
                  : reconnecting
                    ? 'size-1.5 shrink-0 animate-pulse rounded-full bg-amber-400'
                    : 'size-1.5 shrink-0 rounded-full bg-slate-500'
              }
            />
            <span className="truncate">
              {reconnecting ? t('buildMode.offline.reconnecting') : connectionStatusLabel}
            </span>
          </Button>
        </div>
      </header>

      {/* Scrollable Chat Stream (shadcn ScrollArea + Chat primitives) */}
      <ChatConversation
        autoScrollKey={`${messages.length}:${streaming ? 1 : 0}:${messages[messages.length - 1]?.text.length ?? 0}`}
        scrollToBottomLabel={t('buildMode.chat.scrollToBottom')}
      >
        {messages.length === 0 && (
          <>
            <div className="rounded-2xl border border-[#242b3c] bg-[#161b26]/90 p-4 shadow-sm">
              <h2 className="text-[14px] font-semibold text-[#f1f5f9]">
                {t('buildMode.chat.welcomeTitle')}
              </h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#94a3b8]">
                {t('buildMode.chat.welcomeBody')}
              </p>
              <div className="mt-3 space-y-1.5" data-build-five-prompt-benchmark="true">
                <span className="block text-[12px] font-medium text-[#7db4ff]">
                  {t('buildMode.benchmark.label')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {FIVE_PROMPT_ENGINEERING_BENCHMARK.map(entry => (
                    <Button
                      key={entry.id}
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={streaming}
                      onClick={() => handleSelectSamplePrompt(entry.prompt)}
                      title={entry.domainHint}
                      data-build-benchmark-chip={entry.id}
                      className="h-7 border-[#2a3142] bg-[#10141f] px-2.5 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white disabled:opacity-40"
                    >
                      {entry.prompt}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
            <BuildSampleGallery
              variant="welcome"
              streaming={streaming}
              onSelectPrompt={handleSelectSamplePrompt}
              onInstantLoad={handleInstantSampleLoad}
              onGenerateAi={handleGenerateSampleAi}
            />
          </>
        )}

        {messages.map((msg, msgIdx) => {
          const isUser = msg.role === 'user';
          const isStreamingAssistant =
            streaming && !isUser && msgIdx === messages.length - 1 && !msg.barocad;
          const streamingPreview =
            isStreamingAssistant && msg.text
              ? extractStreamingBarocadPreview(msg.text, 4)
              : null;
          const formatCodeBlockLabel = (count: number) =>
            t('buildMode.code.collapsedBlockLabel', { count });
          return (
            <ChatMessage key={msg.id} role={msg.role}>
              <ChatMessageAvatar role={msg.role} />
              {isUser ? (
                <ChatMessageBubble role="user">
                  {msg.pinRef && (
                    <div className="mb-1.5 inline-flex items-center gap-1 rounded-md border border-primary/45 bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-[#7db4ff]">
                      <span>{t('buildMode.chat.pinTag', { number: msg.pinRef.number, label: msg.pinRef.label })}</span>
                    </div>
                  )}
                  {msg.imageAttachments && msg.imageAttachments.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {msg.imageAttachments.map(img => (
                        <img
                          key={img.id}
                          src={img.previewUrl}
                          alt={img.name}
                          title={img.name}
                          className="size-12 rounded-lg border border-white/15 object-cover"
                        />
                      ))}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </ChatMessageBubble>
              ) : (
                <ChatMessageBubble role="assistant" isError={msg.isError}>
                  {msg.toolSteps && msg.toolSteps.length > 0 && (
                    <ChatMessageMeta className="flex-col items-start gap-1" data-build-tool-steps="true">
                      {msg.toolSteps.map((step, idx) => (
                        <div
                          key={`${step.name}-${idx}`}
                          className={
                            step.isError
                              ? 'inline-flex items-center gap-1.5 font-mono text-[11px] text-rose-300'
                              : 'inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300/90'
                          }
                        >
                          <span>{step.isError ? '✕' : '✓'}</span>
                          <span className="font-semibold">{step.name}</span>
                          {step.summary && (
                            <span className="truncate text-[#94a3b8]">{step.summary}</span>
                          )}
                        </div>
                      ))}
                    </ChatMessageMeta>
                  )}
                  {msg.resolvedIntent && (
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          msg.resolvedIntent === 'new_model'
                            ? 'inline-flex items-center rounded-md border border-primary/50 bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-[#7db4ff]'
                            : msg.resolvedIntent === 'chat_qa'
                              ? 'inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300'
                              : 'inline-flex items-center rounded-md border border-[#334155] bg-[#1f2636] px-1.5 py-0.5 text-[11px] font-medium text-[#cbd5e1]'
                        }
                        data-build-intent-badge={msg.resolvedIntent}
                      >
                        {t(
                          msg.resolvedIntent === 'new_model'
                            ? 'buildMode.intent.badgeNew'
                            : msg.resolvedIntent === 'chat_qa'
                              ? 'buildMode.intent.badgeQa'
                              : 'buildMode.intent.badgeEdit',
                        )}
                      </span>
                    </div>
                  )}
                  {msg.architectSpec && (
                    <BuildArchitectSpecCard
                      spec={msg.architectSpec}
                      streaming={Boolean(msg.architectStreaming)}
                      defaultExpanded={false}
                    />
                  )}
                  {streamingPreview ? (
                    <div className="space-y-2">
                      {streamingPreview.proseBefore && (
                        <ChatMarkdownText
                          text={streamingPreview.proseBefore}
                          codeBlockLabel={formatCodeBlockLabel}
                        />
                      )}
                      <div
                        className="w-full overflow-hidden rounded-xl border border-[#2a3142] bg-[#121622]"
                        data-build-streaming-code-card="true"
                        data-build-streaming-code-lines={String(streamingPreview.lineCount)}
                      >
                        <div className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] font-medium text-[#cbd5e1]">
                          <span
                            aria-hidden="true"
                            className="size-1.5 shrink-0 animate-pulse rounded-full bg-primary"
                          />
                          <span>
                            {t(
                              streamingPreview.isPatch
                                ? 'buildMode.code.streamingPatchHeader'
                                : 'buildMode.code.streamingCodeHeader',
                              { count: streamingPreview.lineCount },
                            )}
                          </span>
                        </div>
                        {streamingPreview.tailLines.length > 0 && (
                          <pre className="max-h-[76px] w-full max-w-full overflow-hidden whitespace-pre-wrap break-all border-t border-[#23293a] bg-[#0b0f18] px-2.5 py-1.5 font-mono text-[11.5px] leading-snug text-[#cbd5e1]/80">
                            <code>{streamingPreview.tailLines.join('\n')}</code>
                          </pre>
                        )}
                      </div>
                      {streamingPreview.proseAfter && (
                        <ChatMarkdownText
                          text={streamingPreview.proseAfter}
                          codeBlockLabel={formatCodeBlockLabel}
                        />
                      )}
                    </div>
                  ) : (
                    msg.text && (
                      <ChatMarkdownText
                        text={msg.text}
                        codeBlockLabel={formatCodeBlockLabel}
                      />
                    )
                  )}
                  <BuildChatCards
                    message={msg}
                    isPillsCollapsed={Boolean(collapsedPills[msg.id])}
                    canUndo={canUndo}
                    streaming={streaming}
                    reconnecting={reconnecting}
                    onReconnectChat={onReconnectChat}
                    onOpenSamples={() => setSamplesDrawerOpen(true)}
                    onOpenCodeTab={onOpenCodeTab}
                    onFixFailedBarocad={(src, err) =>
                      onSendPrompt(
                        `${t('buildMode.code.fixWithAiPrompt', { error: err })}\n\n\`\`\`barocad\n${src}\n\`\`\``,
                      )
                    }
                    onCopyServerCmd={() => {
                      try {
                        void navigator.clipboard?.writeText('pnpm chat');
                        onNotify?.(t('buildMode.offline.title'), t('buildMode.offline.copiedToast'));
                      } catch {
                        // Ignore clipboard failures
                      }
                    }}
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
                    canReplay={canReplay}
                    onReplayBarocad={onReplayBarocad}
                  />
                </ChatMessageBubble>
              )}
            </ChatMessage>
          );
        })}

        {streaming && (
          <div
            className="inline-flex items-center gap-2 self-start rounded-full border border-[#2a3142] bg-[#161b26] px-3 py-1.5 text-[12px] text-[#cbd5e1] shadow-sm"
            data-build-streaming-status="true"
          >
            <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />
            <span>
              {streamingSculptLabel
                ? streamingSculptLabel
                : activeToolLabel
                  ? t('buildMode.status.toolStep', { name: activeToolLabel })
                  : streamingStageLabel
                    ? streamingStageLabel
                    : connection.mode === 'gemini-live' && connection.runtime === 'agy'
                      ? t('buildMode.status.streamingAgy')
                      : t('buildMode.status.streaming')}
            </span>
          </div>
        )}
      </ChatConversation>

      {samplesDrawerOpen && (
        <BuildSampleGallery
          variant="drawer"
          streaming={streaming}
          onSelectPrompt={handleSelectSamplePrompt}
          onInstantLoad={handleInstantSampleLoad}
          onGenerateAi={handleGenerateSampleAi}
          onClose={() => setSamplesDrawerOpen(false)}
        />
      )}

      {/* Quick Suggestion Chips with Fade + Scroll Chevrons */}
      <div className="relative shrink-0" data-build-chip-strip="true">
        {chipScrollState.left && (
          <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-10 flex w-9 items-center justify-start bg-gradient-to-r from-[#151821] via-[#151821]/90 to-transparent pl-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('buildMode.chat.scrollChipsLeft')}
              onClick={() => scrollChipsBy(-160)}
              data-build-chip-scroll="left"
              className="pointer-events-auto size-6 rounded-full border border-[#2a3142] bg-[#1a1f2c]/95 p-0 text-[#cbd5e1] shadow-sm hover:border-primary/60 hover:text-white"
            >
              <Icon name="chevron_left" small />
            </Button>
          </div>
        )}
        <div
          ref={chipsScrollRef}
          onScroll={syncChipScrollState}
          className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <ChatSuggestionBar className="w-max flex-nowrap gap-1.5 px-2.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-expanded={samplesDrawerOpen}
              title={t('buildMode.samples.toggleTip')}
              className={
                samplesDrawerOpen
                  ? 'h-7 shrink-0 gap-1 whitespace-nowrap rounded-full border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white hover:bg-primary/25'
                  : 'h-7 shrink-0 gap-1 whitespace-nowrap rounded-full border-[#2e384e] bg-[#1a2233] px-2 text-[12px] font-medium text-[#7db4ff] hover:border-primary/70 hover:bg-primary/15 hover:text-white'
              }
              onClick={() => setSamplesDrawerOpen(prev => !prev)}
              data-build-samples-toggle="true"
            >
              <Icon name="lightbulb" small />
              <span>{t('buildMode.samples.toggleBtn')}</span>
            </Button>
            {suggestionChips.map(chip => (
              <Button
                key={chip.id}
                type="button"
                variant="outline"
                size="xs"
                className="h-7 shrink-0 whitespace-nowrap rounded-full border-[#2a3142] bg-[#1a1f2c] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:border-primary/60 hover:bg-[#20283b] hover:text-white"
                onClick={() => onSendPrompt(chip.label)}
                data-build-chip={chip.id}
              >
                {chip.label}
              </Button>
            ))}
          </ChatSuggestionBar>
        </div>
        {chipScrollState.right && (
          <div className="pointer-events-none absolute bottom-0 right-0 top-0 z-10 flex w-9 items-center justify-end bg-gradient-to-l from-[#151821] via-[#151821]/90 to-transparent pr-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('buildMode.chat.scrollChipsRight')}
              onClick={() => scrollChipsBy(160)}
              data-build-chip-scroll="right"
              className="pointer-events-auto size-6 rounded-full border border-[#2a3142] bg-[#1a1f2c]/95 p-0 text-[#cbd5e1] shadow-sm hover:border-primary/60 hover:text-white"
            >
              <Icon name="chevron_right" small />
            </Button>
          </div>
        )}
      </div>

      {/* Bottom Composer (shadcn ChatPromptInput) */}
      <div className="shrink-0 px-2.5 pb-2.5 pt-1.5">
        <ChatPromptInput>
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

          {pendingImages.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5" data-build-image-attachments-bar="true">
              {pendingImages.map(att => (
                <div
                  key={att.id}
                  className="inline-flex max-w-[180px] items-center gap-1.5 rounded-lg border border-[#2a3142] bg-[#181d29] p-1 pr-1.5 text-[12px] text-[#e2e8f0]"
                  data-build-image-attachment={att.id}
                >
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="size-8 shrink-0 rounded-md object-cover"
                  />
                  <span className="truncate text-[11px] font-medium text-[#cbd5e1]" title={att.name}>
                    {att.name}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="size-5 shrink-0 p-0 text-[#94a3b8] hover:bg-transparent hover:text-white"
                    onClick={() => setPendingImages(prev => prev.filter(item => item.id !== att.id))}
                    aria-label={t('buildMode.chat.removeAttachment', { name: att.name })}
                    data-build-remove-attachment={att.id}
                  >
                    <Icon name="close" small />
                  </Button>
                </div>
              ))}
            </div>
          )}

          {onIntentModeChange && (
            <div
              role="radiogroup"
              aria-label={t('buildMode.intent.groupAria')}
              className="mb-1.5 flex flex-wrap items-center gap-1 border-b border-[#1f2533] pb-1.5"
              data-build-intent-mode-toggle="true"
            >
              {(
                [
                  { id: 'auto', labelKey: 'buildMode.intent.modeAuto', tipKey: 'buildMode.intent.tipAuto' },
                  { id: 'new_model', labelKey: 'buildMode.intent.modeNew', tipKey: 'buildMode.intent.tipNew' },
                  { id: 'edit_model', labelKey: 'buildMode.intent.modeEdit', tipKey: 'buildMode.intent.tipEdit' },
                  { id: 'chat_qa', labelKey: 'buildMode.intent.modeQa', tipKey: 'buildMode.intent.tipQa' },
                ] as const satisfies readonly {
                  readonly id: BuildChatIntentMode;
                  readonly labelKey:
                    | 'buildMode.intent.modeAuto'
                    | 'buildMode.intent.modeNew'
                    | 'buildMode.intent.modeEdit'
                    | 'buildMode.intent.modeQa';
                  readonly tipKey:
                    | 'buildMode.intent.tipAuto'
                    | 'buildMode.intent.tipNew'
                    | 'buildMode.intent.tipEdit'
                    | 'buildMode.intent.tipQa';
                }[]
              ).map(opt => {
                const active = intentMode === opt.id;
                return (
                  <Button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    variant="outline"
                    size="xs"
                    disabled={streaming}
                    title={t(opt.tipKey)}
                    onClick={() => onIntentModeChange(opt.id)}
                    data-build-intent-option={opt.id}
                    className={
                      active
                        ? 'h-6 rounded-md border-primary bg-primary/20 px-2 text-[12px] font-semibold text-[#dbeafe] hover:bg-primary/25 hover:text-white disabled:opacity-60'
                        : 'h-6 rounded-md border-transparent bg-transparent px-2 text-[12px] font-medium text-[#94a3b8] hover:border-[#2a3142] hover:bg-[#181d29] hover:text-[#e2e8f0] disabled:opacity-45'
                    }
                  >
                    {t(opt.labelKey)}
                  </Button>
                );
              })}
            </div>
          )}

          <Textarea
            ref={composerInputRef}
            rows={2}
            value={draftPrompt}
            onChange={event => onDraftPromptChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('buildMode.chat.placeholder')}
            className="min-h-[44px] w-full resize-none border-0 bg-transparent px-1 py-0.5 text-[13px] leading-snug text-[#f1f5f9] shadow-none placeholder:text-[#64748b] focus-visible:ring-0"
            data-build-chat-input="true"
          />

          <ChatPromptToolbar className="flex-wrap gap-x-1.5 gap-y-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-7 shrink-0 gap-1 border-[#2a3142] bg-[#181d29] px-2 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white"
                onClick={() => fileInputRef.current?.click()}
                title={t('buildMode.chat.attachFile')}
                data-build-attach-btn="true"
              >
                <Icon name="image" small />
                <span>{t('buildMode.chat.attachLabel')}</span>
              </Button>
              {onToggleAutoRefine && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  aria-pressed={autoRefineEnabled}
                  aria-label={t('buildMode.autoRefine.ariaLabel')}
                  title={t('buildMode.autoRefine.tip')}
                  onClick={onToggleAutoRefine}
                  data-build-auto-refine-btn="true"
                  className={
                    autoRefineEnabled
                      ? 'h-7 shrink-0 gap-1 border-primary/70 bg-primary/20 px-2 text-[12px] font-medium text-[#dbeafe] hover:bg-primary/30 hover:text-white'
                      : 'h-7 shrink-0 gap-1 border-[#2a3142] bg-[#181d29] px-2 text-[12px] text-[#94a3b8] hover:border-primary/60 hover:text-white'
                  }
                >
                  <Icon name="lightbulb" small />
                  <span>{t('buildMode.autoRefine.label')}</span>
                </Button>
              )}
            </div>

            {streaming && onStopStreaming ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="ml-auto h-7 shrink-0 gap-1 border-rose-500/60 bg-rose-500/20 px-3 text-[12px] font-semibold text-rose-100 hover:bg-rose-500/30 hover:text-white"
                onClick={onStopStreaming}
                aria-label={t('buildMode.status.stopAria')}
                title={t('buildMode.status.stopAria')}
                data-build-stop-btn="true"
              >
                <span aria-hidden="true" className="inline-block size-2 rounded-[2px] bg-rose-300" />
                <span>{t('buildMode.status.stop')}</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="default"
                size="xs"
                className="ml-auto h-7 shrink-0 bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
                disabled={!canSend}
                onClick={handleSubmit}
                data-build-send-btn="true"
              >
                <span>{t('buildMode.chat.send')}</span>
              </Button>
            )}
          </ChatPromptToolbar>
        </ChatPromptInput>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          accept=".step,.stp,.iges,.igs,.stl,.obj,.3mf,.barocad,.bcad,.dxf,.json,image/png,image/jpeg,image/webp"
          onChange={event => {
            const files = event.target.files ? Array.from(event.target.files) : [];
            if (files.length > 0) {
              void ingestIncomingFiles(files);
            }
            event.target.value = '';
          }}
        />
      </div>
    </aside>
  );
}
