import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Textarea } from '@/components/ui/textarea';
import {
  BAROCAD_TOKEN_CLASS,
  tokenizeBarocadLine,
} from './barocadSyntaxTokenizer';

export interface BarocadHighlightedCodeProps {
  readonly source: string;
  readonly errorLines?: ReadonlySet<number>;
  readonly className?: string;
  readonly dataTestId?: string;
}

/** Read-only syntax-highlighted `.barocad` code viewer for chat cards. */
export function BarocadHighlightedCode({
  source,
  errorLines,
  className = 'max-h-56 w-full max-w-full overflow-auto rounded-lg border border-[#23293a] bg-[#0c0f17] p-2 font-mono text-[11px] leading-relaxed',
  dataTestId,
}: BarocadHighlightedCodeProps) {
  const lines = useMemo(() => source.split(/\r?\n/), [source]);

  return (
    <pre
      className={className}
      data-build-barocad-source={dataTestId === undefined ? 'true' : dataTestId}
    >
      <code>
        {lines.map((line, idx) => {
          const lineNum = idx + 1;
          const isError = Boolean(errorLines?.has(lineNum));
          const tokens = tokenizeBarocadLine(line);
          const rendered = tokens.map((tok, ti) => (
            <Fragment key={ti}>
              {tok.hexColor && (
                <span
                  aria-hidden="true"
                  className="mr-1 inline-block size-2 rounded-[2px] border border-white/25 align-middle"
                  style={{ backgroundColor: tok.hexColor }}
                />
              )}
              <span className={BAROCAD_TOKEN_CLASS[tok.kind]}>{tok.text}</span>
            </Fragment>
          ));
          return (
            <Fragment key={lineNum}>
              {isError ? (
                <span
                  className="inline-block min-w-full bg-rose-500/15 align-top"
                  data-barocad-error-line={lineNum}
                >
                  {rendered.length > 0 ? rendered : '\u200b'}
                </span>
              ) : (
                rendered
              )}
              {idx < lines.length - 1 ? '\n' : ''}
            </Fragment>
          );
        })}
      </code>
    </pre>
  );
}

interface IndentEditResult {
  readonly nextValue: string;
  readonly nextStart: number;
  readonly nextEnd: number;
}

function applyBarocadIndentEdit(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  outdent: boolean,
): IndentEditResult {
  const indent = '  ';
  const selected = value.slice(selectionStart, selectionEnd);

  // Single-cursor Tab inserts 2 spaces directly
  if (!outdent && (selectionStart === selectionEnd || !selected.includes('\n'))) {
    const nextValue = `${value.slice(0, selectionStart)}${indent}${value.slice(selectionEnd)}`;
    const nextPos = selectionStart + indent.length;
    return { nextValue, nextStart: nextPos, nextEnd: nextPos };
  }

  const blockStart = value.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
  const rawEnd = value.indexOf('\n', selectionEnd);
  const blockEnd = rawEnd === -1 ? value.length : rawEnd;
  const lines = value.slice(blockStart, blockEnd).split('\n');

  let firstDelta = 0;
  let totalDelta = 0;
  const nextLines = lines.map((line, idx) => {
    if (outdent) {
      const removed = line.startsWith(indent) ? 2 : line.startsWith(' ') ? 1 : 0;
      if (idx === 0) firstDelta = -removed;
      totalDelta -= removed;
      return line.slice(removed);
    }
    if (idx === 0) firstDelta = 2;
    totalDelta += 2;
    return `${indent}${line}`;
  });

  const nextValue = `${value.slice(0, blockStart)}${nextLines.join('\n')}${value.slice(blockEnd)}`;
  const nextStart = Math.max(blockStart, selectionStart + firstDelta);
  const nextEnd = Math.max(nextStart, selectionEnd + totalDelta);
  return { nextValue, nextStart, nextEnd };
}

export interface BarocadCodeEditorProps {
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly onCommit?: () => void;
  readonly onEscape?: () => void;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly onFormat?: () => void;
  readonly errorLines?: ReadonlySet<number>;
  readonly placeholder?: string;
  readonly ariaLabel?: string;
  readonly editorRole?: 'workbench' | 'card';
  readonly softWrap?: boolean;
  readonly className?: string;
}

/**
 * Zero-dependency synchronized `.barocad` syntax-highlighted overlay editor built on shadcn `<Textarea>`.
 * Enforces identical mono metrics and synced scroll across gutter, `<pre>`, and caret.
 * When `softWrap` is enabled, a `ResizeObserver` measures each logical line span so gutter numbers stay aligned 1:1.
 */
export function BarocadCodeEditor({
  value,
  onChange,
  onCommit,
  onEscape,
  onUndo,
  onRedo,
  onFormat,
  errorLines,
  placeholder,
  ariaLabel,
  editorRole = 'workbench',
  softWrap = false,
  className = '',
}: BarocadCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [lineHeights, setLineHeights] = useState<readonly number[] | null>(null);

  const lines = useMemo(() => (value.length === 0 ? [''] : value.split(/\r?\n/)), [value]);

  useEffect(() => {
    if (!softWrap) {
      setLineHeights(null);
      return;
    }
    const pre = highlightRef.current;
    if (!pre || typeof window === 'undefined') return;
    const measure = () => {
      const spans = pre.querySelectorAll<HTMLElement>('[data-barocad-line-span]');
      if (spans.length === 0) return;
      const measured: number[] = [];
      for (const span of spans) {
        measured.push(span.getBoundingClientRect().height);
      }
      setLineHeights(prev => {
        if (prev && prev.length === measured.length && prev.every((v, i) => Math.abs(v - measured[i]!) < 0.25)) {
          return prev;
        }
        return measured;
      });
    };
    const rafId = window.requestAnimationFrame(measure);
    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(pre);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [softWrap, value]);

  const handleScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = softWrap ? 0 : ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      const ta = event.currentTarget;
      const edit = applyBarocadIndentEdit(
        value,
        ta.selectionStart ?? 0,
        ta.selectionEnd ?? 0,
        event.shiftKey,
      );
      onChange(edit.nextValue);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.setSelectionRange(edit.nextStart, edit.nextEnd);
          handleScroll();
        }
      });
      return;
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const isZ = event.code === 'KeyZ' || event.key.toLowerCase() === 'z';
      const isY = event.code === 'KeyY' || event.key.toLowerCase() === 'y';
      if (isZ && !event.shiftKey && onUndo) {
        event.preventDefault();
        event.stopPropagation();
        onUndo();
        return;
      }
      if (((isZ && event.shiftKey) || (isY && !event.shiftKey)) && onRedo) {
        event.preventDefault();
        event.stopPropagation();
        onRedo();
        return;
      }
    }
    if (event.shiftKey && event.altKey && !event.metaKey && !event.ctrlKey && (event.code === 'KeyF' || event.key.toLowerCase() === 'f') && onFormat) {
      event.preventDefault();
      event.stopPropagation();
      onFormat();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && (event.code === 'KeyS' || event.key.toLowerCase() === 's')) {
      event.preventDefault();
      event.stopPropagation();
      onCommit?.();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onCommit?.();
      return;
    }
    if (event.key === 'Escape' && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };

  return (
    <div
      className={`relative flex min-h-0 flex-1 overflow-hidden rounded-lg border border-[#232836] bg-[#090c13] font-mono text-[12px] leading-[1.6] tracking-normal focus-within:ring-1 focus-within:ring-primary ${className}`}
      data-barocad-code-editor-shell="true"
    >
      {/* Synchronized Line-Number Gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        data-barocad-line-gutter="true"
        className="w-9 shrink-0 select-none overflow-hidden border-r border-[#1f2536] bg-[#0c101a] py-3 text-right font-mono text-[12px] leading-[1.6] text-slate-600"
      >
        {lines.map((_, idx) => {
          const lineNum = idx + 1;
          const isError = Boolean(errorLines?.has(lineNum));
          const measuredH = softWrap ? lineHeights?.[idx] : undefined;
          return (
            <div
              key={lineNum}
              data-barocad-gutter-line={lineNum}
              data-barocad-error-line={isError ? lineNum : undefined}
              style={measuredH && measuredH > 0 ? { height: `${measuredH}px` } : undefined}
              className={
                isError
                  ? 'bg-rose-500/20 pr-2 font-semibold text-rose-300'
                  : 'pr-2'
              }
            >
              {lineNum}
            </div>
          );
        })}
      </div>

      {/* Synchronized Syntax Overlay + Transparent Input */}
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <pre
          ref={highlightRef}
          aria-hidden="true"
          data-barocad-highlight-layer="true"
          data-barocad-soft-wrap={softWrap ? 'true' : 'false'}
          className={`pointer-events-none absolute inset-0 m-0 overflow-hidden p-3 font-mono text-[12px] leading-[1.6] tracking-normal text-[#e2e8f0] [tab-size:2] ${
            softWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
          }`}
        >
          <code>
            {lines.map((line, idx) => {
              const lineNum = idx + 1;
              const isError = Boolean(errorLines?.has(lineNum));
              const tokens = tokenizeBarocadLine(line);
              const rendered = tokens.map((tok, ti) => (
                <span key={ti} className={BAROCAD_TOKEN_CLASS[tok.kind]}>
                  {tok.text}
                </span>
              ));
              if (softWrap) {
                return (
                  <span
                    key={lineNum}
                    data-barocad-line-span={lineNum}
                    className={`block min-h-[1.6em] w-full ${isError ? 'bg-rose-500/15' : ''}`}
                  >
                    {rendered.length > 0 ? rendered : '\u200b'}
                  </span>
                );
              }
              return (
                <Fragment key={lineNum}>
                  {isError ? (
                    <span className="inline-block min-w-full bg-rose-500/15 align-top">
                      {rendered.length > 0 ? rendered : '\u200b'}
                    </span>
                  ) : (
                    rendered
                  )}
                  {idx < lines.length - 1 ? '\n' : ''}
                </Fragment>
              );
            })}
          </code>
        </pre>

        <Textarea
          ref={textareaRef}
          value={value}
          onChange={event => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          wrap={softWrap ? 'soft' : 'off'}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={placeholder}
          aria-label={ariaLabel}
          data-build-code-editor={editorRole === 'workbench' ? 'true' : undefined}
          data-build-barocad-editor={editorRole === 'card' ? 'true' : undefined}
          className={`relative z-10 h-full min-h-0 w-full resize-none overflow-y-auto rounded-none border-0 bg-transparent p-3 font-mono text-[12px] leading-[1.6] tracking-normal text-transparent caret-[#e2e8f0] shadow-none [tab-size:2] selection:bg-primary/35 selection:text-transparent placeholder:text-slate-600 focus-visible:ring-0 focus-visible:ring-offset-0 ${
            softWrap ? 'overflow-x-hidden whitespace-pre-wrap break-words' : 'overflow-x-auto whitespace-pre'
          }`}
        />
      </div>
    </div>
  );
}
