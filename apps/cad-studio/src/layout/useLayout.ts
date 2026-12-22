import { useCallback, useEffect, useRef, useState } from 'react';

/** The chat column's width range and default (CSS px), and its collapsed strip's. */
export const CHAT_MIN = 320, CHAT_MAX = 520, CHAT_DEFAULT = 360, CHAT_STRIP = 44;
/** The left navigation panel's resizable width range, default, and collapsed strip width (CSS px). */
export const LEFT_RAIL_WIDTH = 52, NARROW_VIEWPORT_BREAKPOINT = 1280, COMPACT_DESKTOP_BREAKPOINT = 1400;
export const LEFT_PANEL_MIN = 200, LEFT_PANEL_MAX = 440, LEFT_PANEL_WIDTH = 240, LEFT_STRIP = 32;
/** The right dock's resizable width range and defaults (CSS px), and the centre's least width. */
export const DOCK_MIN = 260, DOCK_MAX = 760, DOCK_DEFAULT = 300, DOCK_LABS_DEFAULT = 460;
export const DOCK_WIDTH = DOCK_DEFAULT, DOCK_NARROW = 280, CENTRE_MIN = 520, DOCK_STAGE_MIN = 320;

/**
 * Workspaces whose primary controls live in the right inspector drawer (`Simulate`, `Render`,
 * `Manufacture`, `Draw`). Auto-closing docked AI Chat on switch (unless open proposals require it)
 * keeps the workspace inspector visible and prevents crushing the 3D viewport at <=1400px (#976).
 */
export function shouldAutoCloseChatOnWorkspaceChange(
  workspace: string,
  windowWidth: number,
  openProposals = 0,
): boolean {
  if (openProposals > 0) return false;
  if (workspace === 'Simulate' || workspace === 'Render' || workspace === 'Draw') return true;
  return workspace === 'Manufacture' && windowWidth <= COMPACT_DESKTOP_BREAKPOINT;
}

export const DOCK_WIDTH_STORAGE_KEY = 'studio.dockWidth.v2';
export const LABS_DOCK_WIDTH_STORAGE_KEY = 'studio.labsDockWidth';
export const LEFT_PANEL_WIDTH_STORAGE_KEY = 'studio.leftPanelWidth.v2';

const WIDTH_KEY = 'studio.chatWidth', OPEN_KEY = 'studio.chatOpen';
const read = (key: string, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string | null => {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
};
const write = (key: string, value: string, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) => {
  try { storage?.setItem(key, value); } catch { /* private mode */ }
};

export const clampChatWidth = (w: number) => Math.min(CHAT_MAX, Math.max(CHAT_MIN, Math.round(w)));
export const clampDockWidth = (w: number) => Math.min(DOCK_MAX, Math.max(DOCK_MIN, Math.round(w)));
export const clampLeftPanelWidth = (w: number) => Math.min(LEFT_PANEL_MAX, Math.max(LEFT_PANEL_MIN, Math.round(w)));

export function loadPersistedWidth(
  key: string,
  fallback: number,
  clamp: (w: number) => number,
  storage?: Pick<Storage, 'getItem'>,
): number {
  const raw = read(key, storage);
  if (raw === null) return clamp(fallback);
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? clamp(parsed) : clamp(fallback);
}

export function savePersistedWidth(
  key: string,
  width: number,
  clamp: (w: number) => number,
  storage?: Pick<Storage, 'setItem'>,
): number {
  const next = clamp(width);
  write(key, String(next), storage);
  return next;
}

/** Whether the right dock can sit docked beside the center viewport without squeezing it past DOCK_STAGE_MIN. */
export function canDockFit(windowWidth: number, chatColumnWidth: number, leftPanelShownWidth = 0): boolean {
  return windowWidth - chatColumnWidth - leftPanelShownWidth >= DOCK_MIN + DOCK_STAGE_MIN;
}

/** Computes the maximum allowed Right Inspector Dock width for the current viewport and sibling columns. */
export function computeMaxDockWidth(opts: {
  readonly windowWidth: number;
  readonly leftPanelShownWidth: number;
  readonly chatShownWidth: number;
  readonly docked: boolean;
}): number {
  if (opts.docked) {
    const maxForStage = Math.floor(opts.windowWidth - opts.leftPanelShownWidth - opts.chatShownWidth - DOCK_STAGE_MIN);
    return Math.max(DOCK_MIN, Math.min(DOCK_MAX, maxForStage));
  }
  const sheetMargin = 16;
  const maxForSheet = Math.floor(opts.windowWidth - opts.chatShownWidth - sheetMargin);
  return Math.max(Math.min(DOCK_MIN, Math.max(200, maxForSheet)), Math.min(DOCK_MAX, maxForSheet));
}

/**
 * Computes the effective Right Inspector Dock width (CSS px), always clamped inside
 * `[DOCK_MIN, DOCK_MAX]` AND bounded by the available viewport width so the dock
 * never overflows or clips off the right edge (`dockRect.right <= window.innerWidth`).
 */
export function computeEffectiveDockWidth(opts: {
  readonly desiredWidth: number;
  readonly windowWidth: number;
  readonly leftPanelShownWidth: number;
  readonly chatShownWidth: number;
  readonly docked: boolean;
}): number {
  const desired = clampDockWidth(opts.desiredWidth);
  const hardMax = computeMaxDockWidth(opts);
  return Math.min(desired, hardMax);
}

/**
 * Computes the maximum allowed expanded Left Navigation Panel width, reserving at least
 * `DOCK_STAGE_MIN` (320px) for the central 3D viewport alongside any open AI Copilot column (#244).
 */
export function computeMaxLeftPanelWidth(opts: {
  readonly windowWidth: number;
  readonly chatShownWidth?: number;
}): number {
  const chatWidth = Math.max(0, opts.chatShownWidth ?? 0);
  const maxForStage = Math.floor(opts.windowWidth - chatWidth - DOCK_STAGE_MIN);
  const maxForWindow = Math.floor(opts.windowWidth - 420);
  return Math.max(LEFT_PANEL_MIN, Math.min(LEFT_PANEL_MAX, maxForWindow, maxForStage));
}

/** Computes the effective expanded Left Navigation Panel width, clamped so the stage stays usable (#244). */
export function computeEffectiveLeftPanelWidth(opts: {
  readonly desiredWidth: number;
  readonly windowWidth: number;
  readonly chatShownWidth?: number;
}): number {
  const desired = clampLeftPanelWidth(opts.desiredWidth);
  const maxAllowed = computeMaxLeftPanelWidth(opts);
  return Math.min(desired, maxAllowed);
}

/** Whether the chat column and the dock both fit beside the centre's least width. */
export const chatFits = (windowWidth: number, chatWidth: number) =>
  windowWidth >= chatWidth + (windowWidth >= 1280 ? DOCK_WIDTH : DOCK_NARROW) + CENTRE_MIN;

/**
 * The three columns' layout state (G12a): the chat column, left navigator, and right inspector dock
 * widths — each drag-resizable and persisted per viewer in localStorage.
 */
export function useLayout() {
  const [chatOpen, setChatOpenState] = useState(() => read(OPEN_KEY) === '1');
  const [chatWidth, setChatWidthState] = useState(() => loadPersistedWidth(WIDTH_KEY, CHAT_DEFAULT, clampChatWidth));
  const [dockWidth, setDockWidthState] = useState(() =>
    loadPersistedWidth(DOCK_WIDTH_STORAGE_KEY, DOCK_DEFAULT, clampDockWidth),
  );
  const [labsDockWidth, setLabsDockWidthState] = useState(() =>
    loadPersistedWidth(LABS_DOCK_WIDTH_STORAGE_KEY, DOCK_LABS_DEFAULT, clampDockWidth),
  );
  const [leftPanelWidth, setLeftPanelWidthState] = useState(() =>
    loadPersistedWidth(LEFT_PANEL_WIDTH_STORAGE_KEY, LEFT_PANEL_WIDTH, clampLeftPanelWidth),
  );

  const setChatOpen = useCallback((next: boolean | ((open: boolean) => boolean)) => setChatOpenState(open => {
    const v = typeof next === 'function' ? next(open) : next; write(OPEN_KEY, v ? '1' : '0'); return v;
  }), []);
  const setChatWidth = useCallback((w: number) => {
    setChatWidthState(savePersistedWidth(WIDTH_KEY, w, clampChatWidth));
  }, []);
  const setDockWidth = useCallback((w: number) => {
    setDockWidthState(savePersistedWidth(DOCK_WIDTH_STORAGE_KEY, w, clampDockWidth));
  }, []);
  const resetDockWidth = useCallback(() => {
    setDockWidthState(savePersistedWidth(DOCK_WIDTH_STORAGE_KEY, DOCK_DEFAULT, clampDockWidth));
  }, []);
  const setLabsDockWidth = useCallback((w: number) => {
    setLabsDockWidthState(savePersistedWidth(LABS_DOCK_WIDTH_STORAGE_KEY, w, clampDockWidth));
  }, []);
  const resetLabsDockWidth = useCallback(() => {
    setLabsDockWidthState(savePersistedWidth(LABS_DOCK_WIDTH_STORAGE_KEY, DOCK_LABS_DEFAULT, clampDockWidth));
  }, []);
  const setLeftPanelWidth = useCallback((w: number) => {
    setLeftPanelWidthState(savePersistedWidth(LEFT_PANEL_WIDTH_STORAGE_KEY, w, clampLeftPanelWidth));
  }, []);
  const resetLeftPanelWidth = useCallback(() => {
    setLeftPanelWidthState(savePersistedWidth(LEFT_PANEL_WIDTH_STORAGE_KEY, LEFT_PANEL_WIDTH, clampLeftPanelWidth));
  }, []);

  // (Collapsed when the window narrows past what fits: on the crossing only, so an open made after it holds.)
  const fitted = useRef<boolean | null>(null);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const check = () => {
      const fits = chatFits(window.innerWidth, chatWidth);
      if (fitted.current !== false && !fits) setChatOpenState(false);
      fitted.current = fits; setWindowWidth(window.innerWidth);
    };
    check(); window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [chatWidth]);

  // (The width shown: what was dragged, less what the centre needs — never under the column's least width.)
  const chatShown = Math.min(chatWidth, Math.max(CHAT_MIN, windowWidth - CENTRE_MIN));
  const leftPanelShown = computeEffectiveLeftPanelWidth({
    desiredWidth: leftPanelWidth,
    windowWidth,
    chatShownWidth: chatOpen ? chatShown : 0,
  });
  const [dockSheet, setDockSheet] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const dockDocked = (chatColumnWidth: number, leftShownWidth = 0) =>
    canDockFit(windowWidth, chatColumnWidth, leftShownWidth);

  return {
    chatOpen, setChatOpen, chatWidth, chatShown, setChatWidth,
    windowWidth,
    dockWidth, setDockWidth, resetDockWidth,
    labsDockWidth, setLabsDockWidth, resetLabsDockWidth,
    leftPanelWidth, leftPanelShown, setLeftPanelWidth, resetLeftPanelWidth,
    dockDocked, dockSheet, setDockSheet, dockCollapsed, setDockCollapsed,
  };
}
