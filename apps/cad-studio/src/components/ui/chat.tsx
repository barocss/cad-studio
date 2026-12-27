import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { ArrowDown, Bot, ChevronDown, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';

const SCROLL_BOTTOM_THRESHOLD_PX = 80;

export interface ChatConversationProps {
  readonly children: ReactNode;
  readonly autoScrollKey?: string | number;
  readonly scrollToBottomLabel?: string;
  readonly className?: string;
  readonly contentClassName?: string;
}

/** Scrollable chat transcript built on shadcn ScrollArea with smart auto-scroll and floating jump-to-bottom control. */
export function ChatConversation({
  children,
  autoScrollKey,
  scrollToBottomLabel = 'Scroll to latest message',
  className,
  contentClassName,
}: ChatConversationProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const nearBottomRef = useRef(true);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const getViewport = useCallback((): HTMLElement | null => {
    return rootRef.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null;
  }, []);

  const syncScrollState = useCallback(() => {
    const vp = getViewport();
    if (!vp) {
      nearBottomRef.current = true;
      setShowScrollButton(false);
      return;
    }
    const distance = vp.scrollHeight - vp.scrollTop - vp.clientHeight;
    const isNear = distance <= SCROLL_BOTTOM_THRESHOLD_PX;
    nearBottomRef.current = isNear;
    setShowScrollButton(!isNear);
  }, [getViewport]);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      const vp = getViewport();
      if (!vp) return;
      if (typeof vp.scrollTo === 'function') {
        vp.scrollTo({ top: vp.scrollHeight, behavior });
      } else {
        vp.scrollTop = vp.scrollHeight;
      }
      nearBottomRef.current = true;
      setShowScrollButton(false);
    },
    [getViewport],
  );

  useEffect(() => {
    const vp = getViewport();
    if (!vp) return;
    syncScrollState();
    vp.addEventListener('scroll', syncScrollState, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncScrollState);
      observer.observe(vp);
      const stream = vp.querySelector<HTMLElement>('[data-build-chat-stream]');
      if (stream) observer.observe(stream);
    }
    return () => {
      vp.removeEventListener('scroll', syncScrollState);
      observer?.disconnect();
    };
  }, [getViewport, syncScrollState]);

  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom('auto');
    } else {
      syncScrollState();
    }
  }, [autoScrollKey, scrollToBottom, syncScrollState]);

  return (
    <div ref={rootRef} className={cn('relative flex min-h-0 min-w-0 max-w-full flex-1 flex-col', className)}>
      <ScrollArea className="min-h-0 min-w-0 max-w-full flex-1 [&_[data-slot=scroll-area-viewport]>div]:block! [&_[data-slot=scroll-area-viewport]>div]:w-full! [&_[data-slot=scroll-area-viewport]>div]:min-w-0! [&_[data-slot=scroll-area-viewport]>div]:max-w-full!">
        <div
          className={cn('flex w-full min-w-0 max-w-full flex-col gap-3.5 px-3.5 py-4', contentClassName)}
          data-build-chat-stream="true"
        >
          {children}
        </div>
      </ScrollArea>

      {showScrollButton && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => scrollToBottom('smooth')}
          aria-label={scrollToBottomLabel}
          title={scrollToBottomLabel}
          data-chat-scroll-bottom="true"
          className="absolute bottom-3 left-1/2 z-20 size-8 -translate-x-1/2 rounded-full border-[#2e384e] bg-[#161b26]/95 p-0 text-[#cbd5e1] shadow-lg backdrop-blur-sm hover:border-primary/70 hover:text-white"
        >
          <ArrowDown className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export interface ChatMessageProps extends ComponentProps<'div'> {
  readonly role: 'user' | 'assistant';
}

export function ChatMessage({ role, className, children, ...props }: ChatMessageProps) {
  const isUser = role === 'user';
  return (
    <div
      data-slot="chat-message"
      data-build-msg-role={role}
      className={cn(
        'flex w-full min-w-0 max-w-full gap-2',
        isUser ? 'flex-row-reverse items-end' : 'flex-row items-start',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface ChatMessageAvatarProps {
  readonly role: 'user' | 'assistant';
  readonly className?: string;
}

export function ChatMessageAvatar({ role, className }: ChatMessageAvatarProps) {
  const isUser = role === 'user';
  return (
    <span
      aria-hidden="true"
      data-slot="chat-avatar"
      className={cn(
        'mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full border',
        isUser
          ? 'border-[#33405a] bg-[#20293d] text-[#cbd5e1]'
          : 'border-primary/40 bg-primary/15 text-[#7db4ff]',
        className,
      )}
    >
      {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
    </span>
  );
}

export interface ChatMessageBubbleProps extends ComponentProps<'div'> {
  readonly role: 'user' | 'assistant';
  readonly isError?: boolean;
}

export function ChatMessageBubble({
  role,
  isError = false,
  className,
  children,
  ...props
}: ChatMessageBubbleProps) {
  const isUser = role === 'user';
  return (
    <div
      data-slot="chat-bubble"
      data-build-msg-error={isError ? 'true' : undefined}
      className={cn(
        'min-w-0 max-w-full overflow-hidden text-[13.5px] leading-relaxed shadow-sm',
        isUser
          ? 'max-w-[86%] rounded-2xl rounded-br-sm border border-primary/35 bg-[#1b2740] px-3.5 py-2.5 text-[#f1f5f9]'
          : isError
            ? 'flex-1 space-y-2.5 rounded-2xl rounded-tl-sm border border-rose-500/45 bg-rose-500/10 px-3.5 py-3 text-rose-100'
            : 'flex-1 space-y-2.5 rounded-2xl rounded-tl-sm border border-[#242b3c] bg-[#161b26] px-3.5 py-3 text-[#e2e8f0]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function ChatMessageMeta({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="chat-message-meta"
      className={cn('flex flex-wrap items-center gap-1.5 text-[11px] text-[#94a3b8]', className)}
      {...props}
    />
  );
}

export interface ChatCollapsibleSectionProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly icon?: ReactNode;
  readonly title: string;
  readonly badgeText?: string;
  readonly badgePulse?: boolean;
  readonly badgeTestId?: string;
  readonly tone?: 'info' | 'success' | 'neutral';
  readonly toggleAriaLabel?: string;
  readonly cardDataAttr?: Record<string, string>;
  readonly triggerDataAttr?: Record<string, string>;
  readonly contentDataAttr?: Record<string, string>;
  readonly className?: string;
  readonly contentClassName?: string;
  readonly children: ReactNode;
}

const COLLAPSIBLE_TONE_CLASSES = {
  info: {
    shell: 'border-indigo-400/30 bg-indigo-500/5',
    trigger: 'text-indigo-200 hover:bg-indigo-500/10 hover:text-white',
    badge: 'border-indigo-400/35 bg-indigo-500/15 text-indigo-100',
    divider: 'border-indigo-400/20',
  },
  success: {
    shell: 'border-emerald-500/30 bg-emerald-500/5',
    trigger: 'text-emerald-200 hover:bg-emerald-500/10 hover:text-white',
    badge: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-100',
    divider: 'border-emerald-500/20',
  },
  neutral: {
    shell: 'border-[#2a3142] bg-[#121622]',
    trigger: 'text-[#cbd5e1] hover:bg-[#1a2030] hover:text-white',
    badge: 'border-[#33405a] bg-[#1a2030] text-[#cbd5e1]',
    divider: 'border-[#23293a]',
  },
} as const;

/** Collapsible section built on shadcn Collapsible, Button, and Badge for AI blueprint & verification cards. */
export function ChatCollapsibleSection({
  open,
  onOpenChange,
  icon,
  title,
  badgeText,
  badgePulse = false,
  badgeTestId,
  tone = 'neutral',
  toggleAriaLabel,
  cardDataAttr,
  triggerDataAttr,
  contentDataAttr,
  className,
  contentClassName,
  children,
}: ChatCollapsibleSectionProps) {
  const palette = COLLAPSIBLE_TONE_CLASSES[tone];
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className={cn('w-full min-w-0 max-w-full overflow-hidden rounded-xl border', palette.shell, className)}
      {...cardDataAttr}
    >
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={open}
          aria-label={toggleAriaLabel}
          className={cn(
            'flex h-8 w-full items-center justify-between gap-2 rounded-none px-2.5 text-[12px] font-medium',
            palette.trigger,
          )}
          {...triggerDataAttr}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {icon}
            <span className="truncate">{title}</span>
            {badgeText && (
              <Badge
                variant="outline"
                className={cn('h-5 px-1.5 py-0 text-[10px] font-medium', palette.badge)}
                {...(badgeTestId ? { [badgeTestId]: 'true' } : {})}
              >
                {badgePulse && (
                  <span className="size-1.5 animate-pulse rounded-full bg-indigo-300" aria-hidden="true" />
                )}
                <span>{badgeText}</span>
              </Badge>
            )}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-180')}
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent
        className={cn('min-w-0 max-w-full border-t px-2.5 py-2', palette.divider, contentClassName)}
      >
        {open && <div className="min-w-0 max-w-full" {...contentDataAttr}>{children}</div>}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ChatSuggestionBar({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="chat-suggestion-bar"
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-1.5 border-t border-[#202636] px-3.5 pb-1.5 pt-2.5',
        className,
      )}
      {...props}
    />
  );
}

export function ChatPromptInput({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="chat-prompt-input"
      className={cn(
        'rounded-2xl border border-[#2a3245] bg-[#0f131d]/95 p-2.5 shadow-lg transition-colors focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/20',
        className,
      )}
      {...props}
    />
  );
}

export function ChatPromptToolbar({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="chat-prompt-toolbar"
      className={cn('mt-2 flex items-center justify-between gap-2', className)}
      {...props}
    />
  );
}

const INLINE_MD_TOKEN_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const UL_ITEM_RE = /^\s*[-*]\s+(.+)$/;
const OL_ITEM_RE = /^\s*\d+\.\s+(.+)$/;
const FENCE_RE = /^```([A-Za-z0-9_-]*)\s*$/;

function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let matchIdx = 0;
  INLINE_MD_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_MD_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${matchIdx++}`}
          className="break-words rounded bg-muted/70 px-1 py-0.5 font-mono text-[12px] text-[#e2e8f0]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${matchIdx++}`}
          className="font-semibold text-[#f8fafc]"
        >
          {token.slice(2, -2)}
        </strong>,
      );
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

export const CHAT_COLLAPSIBLE_CODE_THRESHOLD = 8;

export interface StreamingCodePreview {
  readonly isPatch: boolean;
  readonly isClosed: boolean;
  readonly proseBefore: string;
  readonly proseAfter: string;
  readonly lineCount: number;
  readonly tailLines: readonly string[];
}

const BAROCAD_OPEN_FENCE_RE = /```(barocad-patch|bcad-patch|barocad|bcad)[ \t]*\r?\n/i;

/**
 * Splits an in-progress streaming assistant response around a `barocad` / `barocad-patch` fence
 * so the chat pane renders only prose + a compact rolling tail preview (last 4 non-empty lines)
 * instead of dumping 100+ raw lines into the chat transcript.
 */
export function extractStreamingBarocadPreview(
  text: string,
  tailCount = 4,
): StreamingCodePreview | null {
  const openMatch = BAROCAD_OPEN_FENCE_RE.exec(text);
  if (!openMatch) return null;
  const lang = openMatch[1]!.toLowerCase();
  const isPatch = lang.includes('patch');
  const proseBefore = text.slice(0, openMatch.index).trim();
  const afterOpen = text.slice(openMatch.index + openMatch[0].length);
  const closeIdx = afterOpen.indexOf('```');
  const isClosed = closeIdx >= 0;
  const codeBody = isClosed ? afterOpen.slice(0, closeIdx) : afterOpen;
  const proseAfter = isClosed ? afterOpen.slice(closeIdx + 3).trim() : '';
  const nonEmptyLines = codeBody
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0);
  const tailLines = nonEmptyLines.slice(-Math.max(1, tailCount));
  return {
    isPatch,
    isClosed,
    proseBefore,
    proseAfter,
    lineCount: nonEmptyLines.length,
    tailLines,
  };
}

function CollapsibleCodeBlock({
  code,
  lineCount,
  lang,
  label,
}: {
  readonly code: string;
  readonly lineCount: number;
  readonly lang: string;
  readonly label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <ChatCollapsibleSection
      open={open}
      onOpenChange={setOpen}
      title={label}
      badgeText={lang || undefined}
      tone="neutral"
      cardDataAttr={{
        'data-chat-code-collapsible': 'true',
        'data-chat-code-lines': String(lineCount),
      }}
      contentClassName="p-0"
    >
      <pre className="w-full max-w-full overflow-x-auto bg-[#0d111a] px-3 py-2 font-mono text-[12px] leading-relaxed text-[#e2e8f0]">
        <code>{code}</code>
      </pre>
    </ChatCollapsibleSection>
  );
}

export interface ChatMarkdownTextProps {
  readonly text: string;
  readonly className?: string;
  readonly codeBlockLabel?: (lineCount: number, lang: string) => string;
}

/**
 * Lightweight, zero-dependency, XSS-safe React markdown renderer for assistant chat prose.
 * Supports headings (`#`–`######`), unordered/ordered lists, fenced code blocks
 * (auto-collapsing blocks longer than `CHAT_COLLAPSIBLE_CODE_THRESHOLD` lines),
 * inline `**bold**`, and `` `code` `` strictly via React elements (never `dangerouslySetInnerHTML`).
 */
export function ChatMarkdownText({
  text,
  className,
  codeBlockLabel,
}: ChatMarkdownTextProps) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Blank line separator
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block (```lang ... ```) — auto-collapse long blocks (> 8 lines)
    const fenceMatch = line.trim().match(FENCE_RE);
    if (fenceMatch) {
      const lang = (fenceMatch[1] ?? '').trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      const k = blockIdx++;
      const joinedCode = codeLines.join('\n');
      if (codeLines.length > CHAT_COLLAPSIBLE_CODE_THRESHOLD) {
        const label = codeBlockLabel
          ? codeBlockLabel(codeLines.length, lang)
          : lang
            ? `${lang} · ${codeLines.length} lines`
            : `Code block · ${codeLines.length} lines`;
        blocks.push(
          <CollapsibleCodeBlock
            key={`pre-col-${k}`}
            code={joinedCode}
            lineCount={codeLines.length}
            lang={lang}
            label={label}
          />,
        );
      } else {
        blocks.push(
          <pre
            key={`pre-${k}`}
            className="w-full max-w-full overflow-x-auto rounded-lg border border-[#2a3142] bg-[#0d111a] px-3 py-2 font-mono text-[12px] leading-relaxed text-[#e2e8f0]"
          >
            <code>{joinedCode}</code>
          </pre>,
        );
      }
      continue;
    }

    // Headings (# .. ######)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = renderInlineMarkdown(headingMatch[2]!.trim(), `h-${blockIdx}`);
      const k = blockIdx++;
      const headingClass =
        level <= 2
          ? 'pt-1.5 first:pt-0 text-[14px] font-semibold leading-snug text-[#f1f5f9]'
          : 'pt-1.5 first:pt-0 text-[13.5px] font-semibold leading-snug text-[#f1f5f9]';
      if (level === 1) blocks.push(<h1 key={`h-${k}`} className={headingClass}>{content}</h1>);
      else if (level === 2) blocks.push(<h2 key={`h-${k}`} className={headingClass}>{content}</h2>);
      else if (level === 3) blocks.push(<h3 key={`h-${k}`} className={headingClass}>{content}</h3>);
      else blocks.push(<h4 key={`h-${k}`} className={headingClass}>{content}</h4>);
      i += 1;
      continue;
    }

    // Unordered list (- / *)
    if (UL_ITEM_RE.test(line)) {
      const items: ReactNode[] = [];
      const k = blockIdx++;
      let itemIdx = 0;
      while (i < lines.length) {
        const ulMatch = lines[i]!.match(UL_ITEM_RE);
        if (!ulMatch) break;
        items.push(
          <li key={`ul-${k}-${itemIdx++}`} className="break-words leading-relaxed">
            {renderInlineMarkdown(ulMatch[1]!, `ul-${k}-${itemIdx}`)}
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${k}`} className="list-disc space-y-1 pl-5">
          {items}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. / 2. / ...)
    if (OL_ITEM_RE.test(line)) {
      const items: ReactNode[] = [];
      const k = blockIdx++;
      let itemIdx = 0;
      while (i < lines.length) {
        const olMatch = lines[i]!.match(OL_ITEM_RE);
        if (!olMatch) break;
        items.push(
          <li key={`ol-${k}-${itemIdx++}`} className="break-words leading-relaxed">
            {renderInlineMarkdown(olMatch[1]!, `ol-${k}-${itemIdx}`)}
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${k}`} className="list-decimal space-y-1 pl-5">
          {items}
        </ol>,
      );
      continue;
    }

    // Paragraph (join consecutive plain lines with <br />)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i]!;
      if (
        !cur.trim()
        || FENCE_RE.test(cur.trim())
        || HEADING_RE.test(cur)
        || UL_ITEM_RE.test(cur)
        || OL_ITEM_RE.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    const k = blockIdx++;
    blocks.push(
      <p key={`p-${k}`} className="whitespace-pre-wrap break-words leading-relaxed">
        {paraLines.map((pLine, pIdx) => (
          <span key={`pl-${k}-${pIdx}`}>
            {pIdx > 0 && <br />}
            {renderInlineMarkdown(pLine, `p-${k}-${pIdx}`)}
          </span>
        ))}
      </p>,
    );
  }

  return (
    <div data-slot="chat-markdown" className={cn('min-w-0 max-w-full space-y-1.5 break-words', className)}>
      {blocks}
    </div>
  );
}
