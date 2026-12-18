export type WorkspaceLayoutLocale = 'en' | 'ko';

export type StudioWorkspaceId =
  | 'model'
  | 'assemble'
  | 'draw'
  | 'simulate'
  | 'manufacture'
  | 'render';

export interface WorkspaceLayoutInput {
  readonly viewportWidthPx: number;
  readonly workspace: StudioWorkspaceId;
  readonly requestedLeftTreeWidthPx?: number;
  readonly rightPanelOpen: boolean;
  readonly rightPanelWidthPx?: number;
  readonly requestedAiChatOpen: boolean;
  readonly aiChatWidthPx?: number;
}

export interface WorkspaceLayoutResult {
  readonly leftTreeWidthPx: number;
  readonly rightPanelWidthPx: number;
  readonly aiChatDockedWidthPx: number;
  readonly aiChatAsOverlay: boolean;
  readonly centerViewportWidthPx: number;
  readonly meetsViewportFloor: boolean;
  readonly viewCubeVisible: boolean;
  readonly leftTreeRoleLabel: string;
}

export const DEFAULT_LEFT_TREE_WIDTH_PX = 240;
export const MIN_LEFT_TREE_WIDTH_PX = 220;
export const MAX_LEFT_TREE_WIDTH_PX = 360;
export const DEFAULT_RIGHT_PANEL_WIDTH_PX = 299;
export const DEFAULT_AI_CHAT_WIDTH_PX = 359;
export const MIN_CENTER_VIEWPORT_WIDTH_PX = 650;

export const WORKSPACE_TREE_ROLE_LABELS: Record<
  WorkspaceLayoutLocale,
  Record<StudioWorkspaceId, string>
> = {
  en: {
    model: 'Model tree',
    assemble: 'Assembly tree',
    draw: 'Sheet layers',
    simulate: 'Study setup',
    manufacture: 'Operations',
    render: 'Scene objects',
  },
  ko: {
    model: '모델 트리',
    assemble: '어셈블리 트리',
    draw: '시트 레이어',
    simulate: '해석 구성',
    manufacture: '제조 공정',
    render: '장면 오브젝트',
  },
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function resolveWorkspaceViewportLayout(
  input: WorkspaceLayoutInput,
  locale: WorkspaceLayoutLocale = 'en',
): WorkspaceLayoutResult {
  const totalWidth = Math.max(320, Math.round(input.viewportWidthPx));
  const leftTreeWidthPx = Math.round(
    clamp(
      input.requestedLeftTreeWidthPx ?? DEFAULT_LEFT_TREE_WIDTH_PX,
      MIN_LEFT_TREE_WIDTH_PX,
      totalWidth <= 1280 ? 260 : MAX_LEFT_TREE_WIDTH_PX,
    ),
  );
  const rightPanelWidthPx = input.rightPanelOpen
    ? Math.round(clamp(input.rightPanelWidthPx ?? DEFAULT_RIGHT_PANEL_WIDTH_PX, 240, 400))
    : 0;
  const requestedAiWidth = Math.round(
    clamp(input.aiChatWidthPx ?? DEFAULT_AI_CHAT_WIDTH_PX, 280, 420),
  );

  let aiChatDockedWidthPx = 0;
  let aiChatAsOverlay = false;

  if (input.requestedAiChatOpen) {
    const remainingIfDocked = totalWidth - leftTreeWidthPx - rightPanelWidthPx - requestedAiWidth;
    if (remainingIfDocked >= MIN_CENTER_VIEWPORT_WIDTH_PX) {
      aiChatDockedWidthPx = requestedAiWidth;
    } else {
      aiChatDockedWidthPx = 0;
      aiChatAsOverlay = true;
    }
  }

  const centerViewportWidthPx = Math.max(
    0,
    totalWidth - leftTreeWidthPx - rightPanelWidthPx - aiChatDockedWidthPx,
  );
  const meetsViewportFloor = centerViewportWidthPx >= MIN_CENTER_VIEWPORT_WIDTH_PX;

  return {
    leftTreeWidthPx,
    rightPanelWidthPx,
    aiChatDockedWidthPx,
    aiChatAsOverlay,
    centerViewportWidthPx,
    meetsViewportFloor,
    viewCubeVisible: centerViewportWidthPx >= 280,
    leftTreeRoleLabel: WORKSPACE_TREE_ROLE_LABELS[locale][input.workspace],
  };
}
