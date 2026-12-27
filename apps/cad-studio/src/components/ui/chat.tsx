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
    const handleScroll = () => {
      const distance = vp.scrollHeight - vp.scrollTop - vp.clientHeight;
      const isNear = distance <= SCROLL_BOTTOM_THRESHOLD_PX;
      nearBottomRef.current = isNear;
      setShowScrollButton(!isNear);
    };
    vp.addEventListener('scroll', handleScroll, { passive: true });
    return () => vp.removeEventListener('scroll', handleScroll);
  }, [getViewport]);

  useEffect(() => {
    if (nearBottomRef.current) {
      scrollToBottom('auto');
    }
  }, [autoScrollKey, scrollToBottom]);

  return (
    <div ref={rootRef} className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
      <ScrollArea className="min-h-0 flex-1">
        <div
          className={cn('flex flex-col gap-3.5 px-3.5 py-4', contentClassName)}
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
        'flex w-full gap-2',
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
        'min-w-0 text-[13.5px] leading-relaxed shadow-sm',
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
      className={cn('w-full overflow-hidden rounded-xl border', palette.shell, className)}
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
        className={cn('border-t px-2.5 py-2', palette.divider, contentClassName)}
      >
        {open && <div {...contentDataAttr}>{children}</div>}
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
