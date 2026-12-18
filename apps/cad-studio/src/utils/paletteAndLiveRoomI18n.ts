export type PaletteLocale = 'en' | 'ko';

export interface CommandPaletteItem {
  readonly id: string;
  readonly category: string;
  readonly title: string;
  readonly description: string;
}

export interface LiveRoomSessionState {
  readonly status: 'idle' | 'confirming' | 'live';
  readonly roomId: string | null;
  readonly showExternalLeaveButton: boolean;
}

const DEFAULT_PALETTE_ITEMS: Record<PaletteLocale, readonly CommandPaletteItem[]> = {
  en: [
    { id: 'extrude', category: 'Solid', title: 'Extrude', description: 'Pull a closed profile into a solid body.' },
    { id: 'fillet', category: 'Modify', title: 'Fillet', description: 'Round selected model edges.' },
    { id: 'revolve', category: 'Solid', title: 'Revolve', description: 'Sweep a profile around an axis.' },
    { id: 'sketch', category: 'Sketch', title: 'New Sketch', description: 'Start sketching on a face or plane.' },
  ],
  ko: [
    { id: 'extrude', category: '솔리드', title: '돌출', description: '닫힌 프로파일을 솔리드 바디로 생성합니다.' },
    { id: 'fillet', category: '수정', title: '필렛', description: '선택한 모서리를 둥글게 처리합니다.' },
    { id: 'revolve', category: '솔리드', title: '회전', description: '축을 기준으로 프로파일을 회전시켜 생성합니다.' },
    { id: 'sketch', category: '스케치', title: '새 스케치', description: '면 또는 평면에서 스케치를 시작합니다.' },
  ],
};

const LIVE_ROOM_PUBLIC_REPLACEMENTS: Record<PaletteLocale, string> = {
  en: 'Live Collaboration',
  ko: '실시간 협업',
};

export function getDefaultCommandPaletteItems(
  locale: PaletteLocale = 'en',
): readonly CommandPaletteItem[] {
  return DEFAULT_PALETTE_ITEMS[locale];
}

export function createLiveRoomSessionState(): LiveRoomSessionState {
  return {
    status: 'idle',
    roomId: null,
    showExternalLeaveButton: false,
  };
}

export function requestLiveRoomJoin(state: LiveRoomSessionState): LiveRoomSessionState {
  if (state.status === 'live') {
    return state;
  }
  return {
    status: 'confirming',
    roomId: state.roomId,
    showExternalLeaveButton: false,
  };
}

export function confirmLiveRoomJoin(roomId: string): LiveRoomSessionState {
  return {
    status: 'live',
    roomId: roomId.trim() || 'default-room',
    showExternalLeaveButton: true,
  };
}

export function leaveLiveRoom(): LiveRoomSessionState {
  return createLiveRoomSessionState();
}

export function sanitizeLiveRoomPublicText(
  rawText: string,
  locale: PaletteLocale = 'en',
): string {
  return rawText.replace(/\bCRDT\b/gi, LIVE_ROOM_PUBLIC_REPLACEMENTS[locale]);
}
