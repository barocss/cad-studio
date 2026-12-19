export type AiCopilotLocale = 'en' | 'ko';

export type RightSlotMode = 'none' | 'dock' | 'ai-copilot';

export interface RightSlotResolution {
  readonly activeSlot: RightSlotMode;
  readonly dockWidthPx: number;
  readonly aiWidthPx: number;
  readonly canvasWidthPx: number;
  readonly stackedInParallel: false;
  readonly closeButtonMinPx: number;
}

export interface AiStarterPartCard {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
}

export const MIN_AI_CLOSE_BUTTON_PX = 32;

const DEVELOPER_ONLY_AI_FEATURES = new Set(['mcp', 'byok', 'local-cad', 'offline-cad']);

export const AI_STARTER_PARTS: Record<AiCopilotLocale, readonly AiStarterPartCard[]> = {
  en: [
    { id: 'l-bracket', title: 'L-Bracket', prompt: 'Create an L-bracket with M5 mounting holes.' },
    { id: 'enclosure', title: 'Electronics Enclosure', prompt: 'Create a 100x60x30 mm hollow enclosure.' },
    { id: 'spur-gear', title: 'Spur Gear', prompt: 'Create a 24-tooth spur gear.' },
  ],
  ko: [
    { id: 'l-bracket', title: 'L형 브래킷', prompt: 'M5 장착 구멍이 있는 L형 브래킷을 만들어줘.' },
    { id: 'enclosure', title: '전자 케이스', prompt: '100x60x30 mm 중공 케이스를 만들어줘.' },
    { id: 'spur-gear', title: '평기어', prompt: '잇수 24개의 평기어를 만들어줘.' },
  ],
};

export function resolveRightSlotPolicy(
  viewportWidthPx: number,
  leftRailWidthPx: number,
  requestedDockOpen: boolean,
  requestedAiOpen: boolean,
): RightSlotResolution {
  const safeViewport = Math.max(320, Math.round(viewportWidthPx));
  const safeLeft = Math.max(0, Math.round(leftRailWidthPx));

  if (requestedAiOpen) {
    const aiWidthPx = Math.min(360, Math.max(280, safeViewport - safeLeft - 520));
    return {
      activeSlot: 'ai-copilot',
      dockWidthPx: 0,
      aiWidthPx,
      canvasWidthPx: Math.max(0, safeViewport - safeLeft - aiWidthPx),
      stackedInParallel: false,
      closeButtonMinPx: MIN_AI_CLOSE_BUTTON_PX,
    };
  }

  if (requestedDockOpen) {
    const dockWidthPx = 300;
    return {
      activeSlot: 'dock',
      dockWidthPx,
      aiWidthPx: 0,
      canvasWidthPx: Math.max(0, safeViewport - safeLeft - dockWidthPx),
      stackedInParallel: false,
      closeButtonMinPx: MIN_AI_CLOSE_BUTTON_PX,
    };
  }

  return {
    activeSlot: 'none',
    dockWidthPx: 0,
    aiWidthPx: 0,
    canvasWidthPx: Math.max(0, safeViewport - safeLeft),
    stackedInParallel: false,
    closeButtonMinPx: MIN_AI_CLOSE_BUTTON_PX,
  };
}

export function isAiDeveloperOptionVisible(
  optionId: string,
  developerModeEnabled: boolean,
): boolean {
  if (!DEVELOPER_ONLY_AI_FEATURES.has(optionId.toLowerCase())) {
    return true;
  }
  return developerModeEnabled;
}

export function getAiStarterParts(locale: AiCopilotLocale = 'en'): readonly AiStarterPartCard[] {
  return AI_STARTER_PARTS[locale];
}
