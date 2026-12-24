import type { ComponentProps } from 'react';
import { cn } from './utils';

export interface ParseShortcutOptions {
  /** Override platform detection (`true` = macOS symbols `⌃ ⌥ ⇧ ⌘`, `false` = Windows/Linux `Ctrl Alt Shift`). */
  readonly isMac?: boolean;
}

function detectIsMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } };
  const plat = nav.userAgentData?.platform ?? nav.platform ?? nav.userAgent ?? '';
  return /mac|iphone|ipad|ipod/i.test(plat);
}

type ModKey = 'ctrl' | 'alt' | 'shift' | 'meta';

const NAMED_KEY_MAP: Readonly<Record<string, { readonly mac: string; readonly win: string }>> = Object.freeze({
  enter: { mac: '⏎', win: 'Enter' },
  return: { mac: '⏎', win: 'Enter' },
  '⏎': { mac: '⏎', win: 'Enter' },
  '↵': { mac: '⏎', win: 'Enter' },
  esc: { mac: 'Esc', win: 'Esc' },
  escape: { mac: 'Esc', win: 'Esc' },
  space: { mac: 'Space', win: 'Space' },
  tab: { mac: '⇥', win: 'Tab' },
  '⇥': { mac: '⇥', win: 'Tab' },
  backspace: { mac: '⌫', win: 'Del' },
  delete: { mac: '⌫', win: 'Del' },
  del: { mac: 'Del', win: 'Del' },
  '⌫': { mac: '⌫', win: 'Del' },
  '⌦': { mac: '⌦', win: 'Del' },
  up: { mac: '↑', win: '↑' },
  down: { mac: '↓', win: '↓' },
  left: { mac: '←', win: '←' },
  right: { mac: '→', win: '→' },
});

/**
 * Pure parser that converts ANY shortcut string (`'⇧⌘O'`, `'⌘⇧K'`, `'Cmd+Shift+O'`, `'Shift+Mod+Z'`,
 * `'⌥⌘'`, `'Esc'`, `'R'`) into canonical ordered keycap tokens (#139):
 * - macOS: `⌃ → ⌥ → ⇧ → ⌘ → Key`
 * - Windows/Linux: `Ctrl → Alt → Shift → Key`
 */
export function parseShortcutTokens(shortcut: string, opts?: ParseShortcutOptions): readonly string[] {
  const trimmed = shortcut.trim();
  if (!trimmed) return [];
  const isMac = opts?.isMac ?? detectIsMacPlatform();

  const mods = new Set<ModKey>();
  const keys: string[] = [];

  const pushKey = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || clean === '⌃') {
      mods.add('ctrl');
      return;
    }
    if (lower === 'alt' || lower === 'option' || lower === 'opt' || clean === '⌥') {
      mods.add('alt');
      return;
    }
    if (lower === 'shift' || clean === '⇧') {
      mods.add('shift');
      return;
    }
    if (lower === 'cmd' || lower === 'command' || lower === 'meta' || lower === 'mod' || clean === '⌘') {
      mods.add(isMac ? 'meta' : 'ctrl');
      return;
    }
    const named = NAMED_KEY_MAP[lower] ?? NAMED_KEY_MAP[clean];
    if (named) {
      keys.push(isMac ? named.mac : named.win);
      return;
    }
    keys.push(clean.length === 1 ? clean.toUpperCase() : clean);
  };

  if (trimmed.includes('+')) {
    // Handle '+' delimited strings, preserving a literal '+' key if present (e.g. '⌘++')
    const parts = trimmed.split('+');
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p === '' && i > 0 && i === parts.length - 1) {
        keys.push('+');
      } else {
        pushKey(p);
      }
    }
  } else {
    // Parse compact glyph chords like '⇧⌘O', '⌘⇧K', '⌥⌘', '⇧⌫', '⌘⏎', 'Space', 'Esc', 'F1'
    let rest = trimmed;
    let consumedGlyph = true;
    while (consumedGlyph && rest.length > 0) {
      consumedGlyph = false;
      const ch = rest[0];
      if (ch === '⌃') { mods.add('ctrl'); rest = rest.slice(1); consumedGlyph = true; }
      else if (ch === '⌥') { mods.add('alt'); rest = rest.slice(1); consumedGlyph = true; }
      else if (ch === '⇧') { mods.add('shift'); rest = rest.slice(1); consumedGlyph = true; }
      else if (ch === '⌘') { mods.add(isMac ? 'meta' : 'ctrl'); rest = rest.slice(1); consumedGlyph = true; }
    }
    if (rest.length > 0) {
      pushKey(rest);
    }
  }

  const ordered: string[] = [];
  if (isMac) {
    if (mods.has('ctrl')) ordered.push('⌃');
    if (mods.has('alt')) ordered.push('⌥');
    if (mods.has('shift')) ordered.push('⇧');
    if (mods.has('meta')) ordered.push('⌘');
  } else {
    if (mods.has('ctrl') || mods.has('meta')) ordered.push('Ctrl');
    if (mods.has('alt')) ordered.push('Alt');
    if (mods.has('shift')) ordered.push('Shift');
  }
  ordered.push(...keys);
  return ordered;
}

/**
 * Compact keyboard shortcut keycap chip (`⌘`, `⇧`, `O`, `⏎`) shared across studio apps (#139).
 * Uses system `font-sans` so macOS modifier glyphs (`⌃ ⌥ ⇧ ⌘ ⌫ ⏎`) align optically and `O` never looks like `0`.
 */
function Kbd({ className, style, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      style={{
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Apple Symbols", "Segoe UI Symbol", sans-serif',
        ...style,
      }}
      className={cn(
        'inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-[4px] border border-[var(--studio-border-strong)]/80 bg-[var(--studio-surface-active)]/80 px-1.5 font-sans text-[11.5px] leading-none font-medium text-[var(--studio-ink-secondary)] select-none',
        className,
      )}
      {...props}
    />
  );
}

export interface ShortcutKeysProps {
  /** Raw shortcut chord (e.g. `'⇧⌘O'`, `'⌘⇧K'`, `'Cmd+J'`, `'Esc'`, `'T'`). */
  readonly keys: string;
  /** Visual size: `'sm'` (`20px` menus/toolbars) or `'md'` (`22px` dialogs/keymap). */
  readonly size?: 'sm' | 'md';
  /** Optional wrapper class name. */
  readonly className?: string;
  /** Optional individual keycap class name. */
  readonly chipClassName?: string;
  /** Optional platform override (`true` = macOS, `false` = Windows/Linux). */
  readonly isMac?: boolean;
}

/**
 * Standardized multi-keycap shortcut display (`[⇧] [⌘] [O]`, `[⌘] [J]`, `[Esc]`) with canonical
 * platform modifier order and optical system-sans alignment (#139).
 */
function ShortcutKeys({ keys, size = 'sm', className, chipClassName, isMac }: ShortcutKeysProps) {
  const tokens = parseShortcutTokens(keys, isMac !== undefined ? { isMac } : undefined);
  if (tokens.length === 0) return null;
  const sizeClass =
    size === 'md'
      ? 'h-[22px] min-w-[22px] px-[7px] text-[12px] font-semibold text-[var(--studio-ink)]'
      : '';
  return (
    <span
      data-slot="shortcut-keys"
      data-shortcut-keys={tokens.join('+')}
      className={cn('inline-flex shrink-0 items-center gap-[3px]', className)}
    >
      {tokens.map((tok, idx) => (
        <Kbd key={`${tok}-${idx}`} className={cn(sizeClass, chipClassName)}>
          {tok}
        </Kbd>
      ))}
    </span>
  );
}

export { Kbd, ShortcutKeys };
