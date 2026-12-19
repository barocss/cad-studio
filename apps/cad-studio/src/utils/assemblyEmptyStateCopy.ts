export type EmptyStateLocale = 'en' | 'ko';

export type EmptyWorkspaceKind = 'design' | 'assembly';

export interface WorkspaceEmptyStateCopy {
  readonly workspace: EmptyWorkspaceKind;
  readonly title: string;
  readonly description: string;
  readonly primaryActionLabel: string;
  readonly primaryActionCommandId: string;
  readonly secondaryActionLabel: string;
  readonly secondaryActionCommandId: string;
  readonly canvasHint: string;
}

const EMPTY_STATE_BY_WORKSPACE: Readonly<
  Record<EmptyWorkspaceKind, Readonly<Record<EmptyStateLocale, Omit<WorkspaceEmptyStateCopy, 'workspace'>>>>
> = {
  design: {
    en: {
      title: 'Empty Part Studio',
      description: 'Start a new sketch or add a primitive solid to begin modeling.',
      primaryActionLabel: 'Start Sketch',
      primaryActionCommandId: 'sketch.create',
      secondaryActionLabel: 'Import CAD',
      secondaryActionCommandId: 'file.import',
      canvasHint: 'Select a plane or click Start Sketch.',
    },
    ko: {
      title: '빈 파트 스튜디오',
      description: '새 스케치를 시작하거나 기본 솔리드를 추가해 모델링을 시작하세요.',
      primaryActionLabel: '새 스케치 시작',
      primaryActionCommandId: 'sketch.create',
      secondaryActionLabel: 'CAD 가져오기',
      secondaryActionCommandId: 'file.import',
      canvasHint: '평면을 선택하거나 새 스케치 시작을 누르세요.',
    },
  },
  assembly: {
    en: {
      title: 'Empty Assembly',
      description: 'Insert or place your first part to start building mates and constraints.',
      primaryActionLabel: 'Insert Part',
      primaryActionCommandId: 'assembly.insert-part',
      secondaryActionLabel: 'Open Library',
      secondaryActionCommandId: 'library.open',
      canvasHint: 'Click Insert Part to place the first component.',
    },
    ko: {
      title: '빈 어셈블리',
      description: '부품을 삽입하거나 배치해 메이트와 조인트 조립을 시작하세요.',
      primaryActionLabel: '부품 삽입',
      primaryActionCommandId: 'assembly.insert-part',
      secondaryActionLabel: '라이브러리 열기',
      secondaryActionCommandId: 'library.open',
      canvasHint: '부품 삽입을 눌러 첫 번째 컴포넌트를 배치하세요.',
    },
  },
};

export function resolveWorkspaceEmptyStateCopy(
  workspace: EmptyWorkspaceKind,
  locale: EmptyStateLocale = 'en',
): WorkspaceEmptyStateCopy {
  return {
    workspace,
    ...EMPTY_STATE_BY_WORKSPACE[workspace][locale],
  };
}
