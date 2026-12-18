export interface InitialCanvasLayoutInput {
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly chromeHeightPx?: number;
  readonly leftTreeDefaultWidthPx?: number;
  readonly aiPanelOpenByDefault?: boolean;
  readonly rightDockOpenByDefault?: boolean;
}

export interface InitialCanvasLayoutResult {
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly canvasAreaRatio: number;
  readonly meetsFiftyPercentTarget: boolean;
  readonly leftTreeWidthPx: number;
  readonly aiPanelOpen: boolean;
  readonly rightDockOpen: boolean;
}

export interface CornerBarLayoutResult {
  readonly statusWidthPx: number;
  readonly viewCardWidthPx: number;
  readonly compactViewCard: boolean;
  readonly overlapWidthPx: number;
}

export interface DocumentTabStripLayoutResult {
  readonly availableTabsWidthPx: number;
  readonly visibleTabCount: number;
  readonly overflowTabCount: number;
  readonly clipsUnderRightControls: false;
}

export function computeInitialStudioCanvasLayout(
  input: InitialCanvasLayoutInput,
): InitialCanvasLayoutResult {
  const vw = Math.max(320, Math.round(input.viewportWidthPx));
  const vh = Math.max(320, Math.round(input.viewportHeightPx));
  const chromeHeight = Math.max(0, Math.round(input.chromeHeightPx ?? 238));
  const leftTreeWidthPx = Math.min(260, Math.max(200, Math.round(input.leftTreeDefaultWidthPx ?? 240)));

  const compactDesktop = vw <= 1366;
  const aiPanelOpen = compactDesktop ? false : Boolean(input.aiPanelOpenByDefault);
  const rightDockOpen = compactDesktop ? false : Boolean(input.rightDockOpenByDefault);

  const rightOccupiedPx = (aiPanelOpen ? 360 : 0) + (rightDockOpen ? 300 : 0);
  const canvasWidthPx = Math.max(0, vw - leftTreeWidthPx - rightOccupiedPx);
  const canvasHeightPx = Math.max(0, vh - chromeHeight);
  const canvasAreaRatio = (canvasWidthPx * canvasHeightPx) / (vw * vh);

  return {
    canvasWidthPx,
    canvasHeightPx,
    canvasAreaRatio: Math.round(canvasAreaRatio * 1000) / 1000,
    meetsFiftyPercentTarget: canvasAreaRatio >= 0.5,
    leftTreeWidthPx,
    aiPanelOpen,
    rightDockOpen,
  };
}

export function resolveCornerBarLayout(
  canvasWidthPx: number,
  statusTextWidthPx = 140,
  fullViewCardWidthPx = 340,
): CornerBarLayoutResult {
  const safeCanvas = Math.max(0, Math.round(canvasWidthPx));
  const safeStatus = Math.max(0, Math.round(statusTextWidthPx));
  const gapPx = 12;
  const remainingForViewCard = Math.max(0, safeCanvas - safeStatus - gapPx);
  const compactViewCard = remainingForViewCard < fullViewCardWidthPx;
  const viewCardWidthPx = compactViewCard
    ? Math.max(0, remainingForViewCard)
    : fullViewCardWidthPx;

  return {
    statusWidthPx: safeStatus,
    viewCardWidthPx,
    compactViewCard,
    overlapWidthPx: 0,
  };
}

export function computeDocumentTabStripLayout(
  stripWidthPx: number,
  rightControlsWidthPx: number,
  tabWidthsPx: readonly number[],
): DocumentTabStripLayoutResult {
  const availableTabsWidthPx = Math.max(0, Math.round(stripWidthPx - rightControlsWidthPx - 8));
  let usedWidth = 0;
  let visibleTabCount = 0;

  for (const tabWidth of tabWidthsPx) {
    const safeWidth = Math.max(0, Math.round(tabWidth));
    if (usedWidth + safeWidth <= availableTabsWidthPx) {
      usedWidth += safeWidth;
      visibleTabCount += 1;
    } else {
      break;
    }
  }

  return {
    availableTabsWidthPx,
    visibleTabCount,
    overflowTabCount: Math.max(0, tabWidthsPx.length - visibleTabCount),
    clipsUnderRightControls: false,
  };
}
