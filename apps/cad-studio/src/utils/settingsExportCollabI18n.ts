export type SettingsLocale = 'en' | 'ko';

export type UnifiedSettingsTabId =
  | 'general'
  | 'appearance'
  | 'shortcuts-gestures'
  | 'developer';

export type SettingsModuleKey =
  | 'KeymapPreferencesPanel'
  | 'GlbExportSection'
  | 'DxfImportDialog'
  | 'LiveCollabRoomSection'
  | 'SpatialPinPrompt';

export interface SettingsDialogA11yProps {
  readonly role: 'dialog';
  readonly 'aria-modal': true;
  readonly 'aria-label': string;
}

export interface SettingsModuleCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly primaryAction: string;
  readonly cancelAction: string;
}

export const SETTINGS_TAB_LABELS: Readonly<
  Record<SettingsLocale, Readonly<Record<UnifiedSettingsTabId, string>>>
> = {
  en: {
    general: 'General',
    appearance: 'Appearance',
    'shortcuts-gestures': 'Shortcuts & Gestures',
    developer: 'Developer',
  },
  ko: {
    general: '일반',
    appearance: '화면 모양',
    'shortcuts-gestures': '단축키 및 제스처',
    developer: '개발자',
  },
};

export const SETTINGS_MODULE_COPY: Readonly<
  Record<SettingsLocale, Readonly<Record<SettingsModuleKey, SettingsModuleCopy>>>
> = {
  en: {
    KeymapPreferencesPanel: {
      title: 'Keymap Preferences',
      subtitle: 'Customize keyboard shortcuts and navigation presets.',
      primaryAction: 'Save Keymap',
      cancelAction: 'Cancel',
    },
    GlbExportSection: {
      title: 'GLB Export',
      subtitle: 'Configure mesh tessellation, units, and materials for GLB export.',
      primaryAction: 'Export GLB',
      cancelAction: 'Cancel',
    },
    DxfImportDialog: {
      title: 'Import DXF',
      subtitle: 'Select layer mapping and unit scaling for incoming DXF geometry.',
      primaryAction: 'Import DXF',
      cancelAction: 'Cancel',
    },
    LiveCollabRoomSection: {
      title: 'Live Collaboration Room',
      subtitle: 'Share your active studio session with teammates in real time.',
      primaryAction: 'Join Room',
      cancelAction: 'Leave',
    },
    SpatialPinPrompt: {
      title: 'Add Spatial Pin',
      subtitle: 'Attach a review note directly to a 3D point in the viewport.',
      primaryAction: 'Place Pin',
      cancelAction: 'Cancel',
    },
  },
  ko: {
    KeymapPreferencesPanel: {
      title: '키맵 설정',
      subtitle: '키보드 단축키와 내비게이션 프리셋을 사용자 지정합니다.',
      primaryAction: '키맵 저장',
      cancelAction: '취소',
    },
    GlbExportSection: {
      title: 'GLB 내보내기',
      subtitle: 'GLB 내보내기의 메시 분할, 단위 및 재질 옵션을 설정합니다.',
      primaryAction: 'GLB 내보내기',
      cancelAction: '취소',
    },
    DxfImportDialog: {
      title: 'DXF 가져오기',
      subtitle: '가져올 DXF 형상의 레이어 매핑과 단위 배율을 선택합니다.',
      primaryAction: 'DXF 가져오기',
      cancelAction: '취소',
    },
    LiveCollabRoomSection: {
      title: '실시간 협업 룸',
      subtitle: '현재 스튜디오 세션을 팀원과 실시간으로 공유합니다.',
      primaryAction: '룸 참여',
      cancelAction: '나가기',
    },
    SpatialPinPrompt: {
      title: '공간 핀 추가',
      subtitle: '뷰포트의 3D 위치에 검토 메모를 직접 남깁니다.',
      primaryAction: '핀 배치',
      cancelAction: '취소',
    },
  },
};

export const UNIFIED_SETTINGS_TABS: readonly UnifiedSettingsTabId[] = [
  'general',
  'appearance',
  'shortcuts-gestures',
  'developer',
];

export function getSettingsTabLabel(
  tab: UnifiedSettingsTabId,
  locale: SettingsLocale,
): string {
  return SETTINGS_TAB_LABELS[locale][tab];
}

export function getSettingsModuleCopy(
  moduleKey: SettingsModuleKey,
  locale: SettingsLocale,
): SettingsModuleCopy {
  return SETTINGS_MODULE_COPY[locale][moduleKey];
}

export function createSettingsDialogA11yProps(
  moduleKey: SettingsModuleKey,
  locale: SettingsLocale,
): SettingsDialogA11yProps {
  return {
    role: 'dialog',
    'aria-modal': true,
    'aria-label': SETTINGS_MODULE_COPY[locale][moduleKey].title,
  };
}

export function handleSettingsEscapeKey(
  key: string,
  onDismiss: () => void,
): boolean {
  if (key === 'Escape') {
    onDismiss();
    return true;
  }
  return false;
}
