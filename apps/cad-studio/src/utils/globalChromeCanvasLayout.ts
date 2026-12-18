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

const MIN_VIEWPORT_PX = 320;
const MIN_LEFT_TREE_PX = 200;
const MAX_LEFT_TREE_PX = 260;

function assertFiniteMin(value: number, min: number, name: string): number {
  if (!Number.isFinite(value) || value < min) {
    throw new RangeError(`${name} must be a finite number >= ${min}.`);
  }
  return Math.round(value);
}

export function computeInitialStudioCanvasLayout(
  input: InitialCanvasLayoutInput,
): InitialCanvasLayoutResult {
  const vw = assertFiniteMin(input.viewportWidthPx, MIN_VIEWPORT_PX, 'viewportWidthPx');
  const vh = assertFiniteMin(input.viewportHeightPx, MIN_VIEWPORT_PX, 'viewportHeightPx');
  const chromeHeight = assertFiniteMin(input.chromeHeightPx ?? 238, 0, 'chromeHeightPx');
  const requestedLeftWidth = assertFiniteMin(
    input.leftTreeDefaultWidthPx ?? 240,
    MIN_LEFT_TREE_PX,
    'leftTreeDefaultWidthPx',
  );
  const leftTreeWidthPx = requestedLeftWidth > MAX_LEFT_TREE_PX ? MAX_LEFT_TREE_PX : requestedLeftWidth;

  const compactDesktop = vw <= 1366;
  const aiPanelOpen = compactDesktop ? false : Boolean(input.aiPanelOpenByDefault);
  const rightDockOpen = compactDesktop ? false : Boolean(input.rightDockOpenByDefault);

  const rightOccupiedPx = (aiPanelOpen ? 360 : 0) + (rightDockOpen ? 300 : 0);
  const canvasWidthPx = vw - leftTreeWidthPx - rightOccupiedPx;
  const canvasHeightPx = vh - chromeHeight;
  if (canvasWidthPx < 0 || canvasHeightPx < 0) {
    throw new RangeError('Layout chrome and side panels exceed viewport dimensions.');
  }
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
  const safeCanvas = assertFiniteMin(canvasWidthPx, 0, 'canvasWidthPx');
  const safeStatus = assertFiniteMin(statusTextWidthPx, 0, 'statusTextWidthPx');
  const safeFullViewCard = assertFiniteMin(fullViewCardWidthPx, 1, 'fullViewCardWidthPx');
  const gapPx = 12;
  const remaining = safeCanvas - safeStatus - gapPx;
  const remainingForViewCard = remaining > 0 ? remaining : 0;
  const compactViewCard = remainingForViewCard < safeFullViewCard;
  const viewCardWidthPx = compactViewCard ? remainingForViewCard : safeFullViewCard;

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
  const safeStrip = assertFiniteMin(stripWidthPx, 0, 'stripWidthPx');
  const safeRight = assertFiniteMin(rightControlsWidthPx, 0, 'rightControlsWidthPx');
  const availableRaw = safeStrip - safeRight - 8;
  const availableTabsWidthPx = availableRaw > 0 ? availableRaw : 0;
  let usedWidth = 0;
  let visibleTabCount = 0;

  for (let i = 0; i < tabWidthsPx.length; i += 1) {
    const safeWidth = assertFiniteMin(tabWidthsPx[i]!, 0, `tabWidthsPx[${i}]`);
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
    overflowTabCount: tabWidthsPx.length - visibleTabCount,
    clipsUnderRightControls: false,
  };
}
