import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type PaletteLocale = StudioLocale;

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

const DEFAULT_PALETTE_ITEM_SPECS = [
  {
    id: 'extrude',
    categoryKey: 'palette.default.extrude.category',
    titleKey: 'palette.default.extrude.title',
    descriptionKey: 'palette.default.extrude.description',
  },
  {
    id: 'fillet',
    categoryKey: 'palette.default.fillet.category',
    titleKey: 'palette.default.fillet.title',
    descriptionKey: 'palette.default.fillet.description',
  },
  {
    id: 'revolve',
    categoryKey: 'palette.default.revolve.category',
    titleKey: 'palette.default.revolve.title',
    descriptionKey: 'palette.default.revolve.description',
  },
  {
    id: 'sketch',
    categoryKey: 'palette.default.sketch.category',
    titleKey: 'palette.default.sketch.title',
    descriptionKey: 'palette.default.sketch.description',
  },
] as const;

export function getDefaultCommandPaletteItems(
  locale: PaletteLocale = 'en',
): readonly CommandPaletteItem[] {
  return DEFAULT_PALETTE_ITEM_SPECS.map((spec) => ({
    id: spec.id,
    category: studioT(locale, spec.categoryKey),
    title: studioT(locale, spec.titleKey),
    description: studioT(locale, spec.descriptionKey),
  }));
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
  const trimmed = roomId.trim();
  if (!trimmed) {
    throw new RangeError('roomId must be a non-empty string.');
  }
  return {
    status: 'live',
    roomId: trimmed,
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
  return rawText.replace(/\bCRDT\b/gi, studioT(locale, 'collab.publicLabel'));
}
