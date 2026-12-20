import type { CameraFitArea } from './camera';

const PADDING = 12;

/** Read the current space between Studio's persistent controls when a model frame is requested. */
export function modelFitArea(canvas: HTMLCanvasElement): CameraFitArea | undefined {
  const studio = canvas.closest('.studio');
  if (!studio) return undefined;
  const box = canvas.getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0)) return undefined;
  const toolbar = studio.querySelector('nav.toolbar');
  const toolbarBox = toolbar && !toolbar.hasAttribute('hidden') && toolbar.getClientRects().length
    ? toolbar.getBoundingClientRect()
    : null;
  const isHorizontalRibbon = Boolean(toolbarBox && toolbarBox.width > toolbarBox.height * 2);
  const panels = (selector: string) => Array.from(studio.querySelectorAll(selector), element => element.getBoundingClientRect())
    .filter(rect => rect.width > 0 && rect.height > 0 && rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top);
  const left = Math.max(
    box.left,
    ...(!isHorizontalRibbon && toolbarBox ? [toolbarBox.right] : []),
    ...panels('.workbench-icon-rail, .left-nav-strip, .left-nav').map(rect => rect.right),
  ) + PADDING;
  const right = Math.min(box.right, ...panels('.dock, .dock-strip').map(rect => rect.left)) - PADDING;
  const top = Math.max(
    box.top,
    ...(isHorizontalRibbon && toolbarBox ? [toolbarBox.bottom] : []),
    ...panels('.topbar, .view-cube, [data-floating-pill-toolbar]').map(rect => rect.bottom),
  ) + PADDING;
  const bottom = Math.min(
    box.bottom,
    ...panels('.corner-right, .corner-right .previews, .history, .viewport-status-bar').map(rect => rect.top),
  ) - PADDING;
  if (right <= left || bottom <= top) return undefined;
  return {
    left: (left - box.left) / box.width,
    right: (right - box.left) / box.width,
    top: (top - box.top) / box.height,
    bottom: (bottom - box.top) / box.height,
  };
}

/** The canvas-pixel box not covered by docked panels or persistent top/bottom chrome, inset by `inset`: where on-canvas chips stay readable (#460). */
export function stageVisibleBox(canvas: HTMLCanvasElement, inset = 4): { left: number; top: number; right: number; bottom: number } {
  const box = canvas.getBoundingClientRect(), w = canvas.clientWidth, h = canvas.clientHeight;
  const studio = canvas.closest('.studio');
  let top = 0, right = w, bottom = h;
  if (studio) {
    for (const element of studio.querySelectorAll('.dock, .dock-strip')) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.left > box.left && rect.left < box.right && rect.top < box.bottom && rect.bottom > box.top) {
        right = Math.min(right, rect.left - box.left);
      }
    }
    const toolbar = studio.querySelector('nav.toolbar');
    const toolbarRect = toolbar?.getClientRects().length ? toolbar.getBoundingClientRect() : null;
    const isHorizontalRibbon = !!toolbarRect && toolbarRect.width > toolbarRect.height * 2;
    for (const element of studio.querySelectorAll('.topbar')) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom > box.top && rect.bottom < box.bottom && rect.left < box.right && rect.right > box.left) {
        top = Math.max(top, rect.bottom - box.top);
      }
    }
    if (isHorizontalRibbon && toolbarRect && toolbarRect.bottom > box.top && toolbarRect.bottom < box.bottom) {
      top = Math.max(top, toolbarRect.bottom - box.top);
    }
    for (const element of studio.querySelectorAll('.corner-right, .corner-left, .history, .document-tab-strip')) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.top > box.top && rect.top < box.bottom && rect.left < box.right && rect.right > box.left) {
        bottom = Math.min(bottom, rect.top - box.top);
      }
    }
  }
  if (bottom - inset <= top + inset + 64) {
    top = 0;
    bottom = h;
  }
  return { left: inset, top: top + inset, right: right - inset, bottom: bottom - inset };
}
