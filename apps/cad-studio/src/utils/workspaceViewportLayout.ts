import {
  loadStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../i18n/studioI18n';

export type WorkspaceLayoutLocale = StudioLocale;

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
export const COMPACT_MAX_LEFT_TREE_WIDTH_PX = 260;
export const DEFAULT_RIGHT_PANEL_WIDTH_PX = 299;
export const DEFAULT_AI_CHAT_WIDTH_PX = 359;
export const MIN_CENTER_VIEWPORT_WIDTH_PX = 650;
export const MIN_SUPPORTED_VIEWPORT_WIDTH_PX = 320;

const WORKSPACE_ROLE_KEYS: Readonly<
  Record<StudioWorkspaceId, `workspace.tree.role.${StudioWorkspaceId}`>
> = {
  model: 'workspace.tree.role.model',
  assemble: 'workspace.tree.role.assemble',
  draw: 'workspace.tree.role.draw',
  simulate: 'workspace.tree.role.simulate',
  manufacture: 'workspace.tree.role.manufacture',
  render: 'workspace.tree.role.render',
};

function resolveLocale(localeInput?: string): StudioLocale {
  const normalized = localeInput?.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'ko') return normalized;
  return loadStudioLocale();
}

function assertPositiveFiniteWidth(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number (received ${String(value)}).`);
  }
  return Math.round(value);
}

export function getWorkspaceTreeRoleLabel(
  workspace: StudioWorkspaceId,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  return studioT(locale, WORKSPACE_ROLE_KEYS[workspace]);
}

export function resolveWorkspaceViewportLayout(
  input: WorkspaceLayoutInput,
  localeInput?: string,
): WorkspaceLayoutResult {
  const totalWidth = assertPositiveFiniteWidth(input.viewportWidthPx, 'viewportWidthPx');
  if (totalWidth < MIN_SUPPORTED_VIEWPORT_WIDTH_PX) {
    throw new RangeError(
      `viewportWidthPx must be at least ${MIN_SUPPORTED_VIEWPORT_WIDTH_PX}px (received ${totalWidth}px).`,
    );
  }

  const rawLeft = assertPositiveFiniteWidth(
    input.requestedLeftTreeWidthPx ?? DEFAULT_LEFT_TREE_WIDTH_PX,
    'requestedLeftTreeWidthPx',
  );
  const maxLeftForViewport =
    totalWidth <= 1280 ? COMPACT_MAX_LEFT_TREE_WIDTH_PX : MAX_LEFT_TREE_WIDTH_PX;
  const leftTreeWidthPx = Math.min(Math.max(rawLeft, MIN_LEFT_TREE_WIDTH_PX), maxLeftForViewport);

  const rightPanelWidthPx = input.rightPanelOpen
    ? assertPositiveFiniteWidth(
        input.rightPanelWidthPx ?? DEFAULT_RIGHT_PANEL_WIDTH_PX,
        'rightPanelWidthPx',
      )
    : 0;

  const requestedAiWidth = assertPositiveFiniteWidth(
    input.aiChatWidthPx ?? DEFAULT_AI_CHAT_WIDTH_PX,
    'aiChatWidthPx',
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
    leftTreeRoleLabel: getWorkspaceTreeRoleLabel(input.workspace, localeInput),
  };
}
