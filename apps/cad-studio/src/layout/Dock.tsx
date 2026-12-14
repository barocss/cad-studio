import { useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from '../ui/atoms';
import { CHAT_STRIP, DOCK_MAX, DOCK_MIN } from './useLayout';

/**
 * The right dock (G12b): contextual inspector and tabbed inspection tools (`Properties`, `Display`, `Labs`).
 * Supports left-edge drag-to-resize (plus double-click reset & keyboard Left/Right arrows) in both
 * docked and sheet modes.
 */
export function Dock({
  width,
  minWidth = DOCK_MIN,
  maxWidth = DOCK_MAX,
  onWidth,
  onResetWidth,
  docked,
  collapsed = false,
  sheet,
  sheetRightOffset = 0,
  hideStrip = false,
  onSheet,
  header,
  children,
}: {
  width: number;
  minWidth?: number;
  maxWidth?: number;
  onWidth?(width: number): void;
  onResetWidth?(): void;
  docked: boolean;
  collapsed?: boolean;
  sheet: boolean;
  sheetRightOffset?: number;
  hideStrip?: boolean;
  onSheet(open: boolean): void;
  header?: ReactNode;
  children: ReactNode;
}) {
  const t = useStudioT();
  const [resizing, setResizing] = useState(false);

  const clampToAllowed = (raw: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(raw)));

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!onWidth || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const x0 = e.clientX;
    const w0 = width;
    setResizing(true);
    try { handle.setPointerCapture(e.pointerId); } catch { /* synthetic tests */ }
    const onMove = (m: PointerEvent) => {
      onWidth(clampToAllowed(w0 - (m.clientX - x0)));
    };
    const cleanup = () => {
      setResizing(false);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', cleanup);
      handle.removeEventListener('pointercancel', cleanup);
      handle.removeEventListener('lostpointercapture', cleanup);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', cleanup);
    handle.addEventListener('pointercancel', cleanup);
    handle.addEventListener('lostpointercapture', cleanup);
  };

  const handleResizeKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!onWidth) return;
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onWidth(clampToAllowed(width + step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onWidth(clampToAllowed(width - step));
    } else if (e.key === 'Home' && onResetWidth) {
      e.preventDefault();
      onResetWidth();
    }
  };

  const resizeHandle = onWidth ? (
    <div
      className="dock-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('layout.resizeRightDock')}
      aria-valuenow={Math.round(width)}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      title={t('layout.resizeRightDockTip')}
      tabIndex={0}
      data-dock-resize="true"
      data-resizing={resizing ? 'true' : undefined}
      onPointerDown={handleResizePointerDown}
      onDoubleClick={() => onResetWidth?.()}
      onKeyDown={handleResizeKeyDown}
    />
  ) : null;

  // (A plain scroll column: Radix's ScrollArea lets wide content grow past it, and the panels are as wide as they are.)
  const body = (
    <>
      {resizeHandle}
      {header}
      <div className="dock-scroll"><div className="dock-body">{children}</div></div>
    </>
  );
  if (docked) {
    if (collapsed) return null;
    return <aside className="dock" data-focus-scope="inspector" style={{ width }} aria-label="Dock">{body}</aside>;
  }
  if (hideStrip) {
    return sheet ? <aside className="dock sheet" data-focus-scope="inspector" style={{ width, right: sheetRightOffset }} aria-label="Dock">{body}</aside> : null;
  }
  return <>
    <div className="dock-strip" style={{ width: CHAT_STRIP }}>
      <button className={'tool' + (sheet ? ' on' : '')} aria-label={sheet ? 'Close the dock' : 'Open the dock'} title={sheet ? 'Close the dock' : 'The Browser, the inspector and the panels'} onClick={() => onSheet(!sheet)}>
        <Icon name={sheet ? 'right_panel_close' : 'right_panel_open'} /></button>
    </div>
    {sheet && <aside className="dock sheet" data-focus-scope="inspector" style={{ width, right: CHAT_STRIP + sheetRightOffset }} aria-label="Dock">{body}</aside>}
  </>;
}
