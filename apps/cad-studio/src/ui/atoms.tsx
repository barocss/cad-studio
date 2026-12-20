import { Kbd as StudioKbd, ShortcutKeys as StudioShortcutKeys, type ShortcutKeysProps } from '@/components/ui/kbd';
import { CAD_ICONS, CadIcon } from './cadIcons';
import { commandIconName } from './commandIcons';
import { UI_ICONS } from './uiIcons';
import type { ReactNode } from 'react';

/** A bundled generic SVG, or one of the CAD line icons (`cad-…`, ui/cadIcons.tsx). */
export function Icon({ name, small, className }: { name: string; small?: boolean; className?: string }) {
  const resolved = name.startsWith('cad-') ? commandIconName(name.slice(4), name) : name;
  if (resolved.startsWith('cad-') && CAD_ICONS[resolved]) {
    return <CadIcon name={resolved} small={small} className={className} />;
  }
  const Glyph = Object.hasOwn(UI_ICONS, resolved) ? UI_ICONS[resolved] : undefined;
  const classes = 'ui-icon' + (small ? ' sm' : '') + (className ? ' ' + className : '');
  if (!Glyph) return <span className={classes + ' ui-icon-missing'} data-ui-icon-missing={resolved} aria-hidden="true" />;
  const size = small ? 16 : 19;
  return (
    <Glyph
      className={classes}
      data-ui-icon={resolved}
      size={size}
      style={{ width: size, height: size }}
      strokeWidth={small ? 1.2 : 1.1}
      aria-hidden="true"
      focusable="false"
    />
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  const base = 'kbd h-[22px] min-w-[22px] px-[7px] font-sans text-[12px] font-semibold text-foreground bg-[var(--studio-surface-active)] border-[var(--studio-border-strong)]';
  return <StudioKbd className={className ? `${base} ${className}` : base}>{children}</StudioKbd>;
}

export function ShortcutKeys(props: ShortcutKeysProps) {
  return <StudioShortcutKeys {...props} />;
}
