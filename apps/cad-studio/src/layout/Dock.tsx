import { useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from '../ui/atoms';
import { CHAT_STRIP, DOCK_MAX, DOCK_MIN } from './useLayout';

/**
 * The 300px Right Fixed Inspector Drawer (Hybrid 2+3 Phase 2):
 * Houses contextual selection inspectors, tabbed display/labs tools, and absorbed active command HUDs
 * in a single right-side slot with 48px sticky header, scrollable body, and optional 52px sticky footer.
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
  footer,
  surface,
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
  footer?: ReactNode;
  surface?: string;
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

  const body = (
    <>
      {resizeHandle}
      {header}
      <div className="dock-scroll"><div className="dock-body">{children}</div></div>
      {footer ? <div className="dock-footer" data-inspector-drawer-footer="true">{footer}</div> : null}
    </>
  );
  if (docked) {
    if (collapsed) return null;
    return (
      <aside
        className="dock"
        data-focus-scope="inspector"
        data-inspector-drawer="true"
        data-inspector-drawer-surface={surface}
        style={{ width }}
        aria-label="Dock"
      >
        {body}
      </aside>
    );
  }
  if (hideStrip) {
    return sheet ? (
      <aside
        className="dock sheet"
        data-focus-scope="inspector"
        data-inspector-drawer="true"
        data-inspector-drawer-surface={surface}
        style={{ width, right: sheetRightOffset }}
        aria-label="Dock"
      >
        {body}
      </aside>
    ) : null;
  }
  return (
    <>
      <div className="dock-strip" style={{ width: CHAT_STRIP }}>
        <button
          className={'tool' + (sheet ? ' on' : '')}
          aria-label={sheet ? t('dock.closeAria') : t('dock.openAria')}
          title={sheet ? t('dock.closeAria') : t('dock.openAria')}
          onClick={() => onSheet(!sheet)}
        >
          <Icon name={sheet ? 'right_panel_close' : 'right_panel_open'} />
        </button>
      </div>
      {sheet && (
        <aside
          className="dock sheet"
          data-focus-scope="inspector"
          data-inspector-drawer="true"
          data-inspector-drawer-surface={surface}
          style={{ width, right: CHAT_STRIP + sheetRightOffset }}
          aria-label="Dock"
        >
          {body}
        </aside>
      )}
    </>
  );
}
