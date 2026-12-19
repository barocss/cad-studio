export type MfgTransitionLocale = 'en' | 'ko';

export interface AssemblyBodyCandidate {
  readonly id: string;
  readonly isSolid: boolean;
  readonly hidden?: boolean;
}

export interface ManufactureEntryPlan {
  readonly canEnter: boolean;
  readonly targetBodyId: string | null;
  readonly preserveActiveDocument: true;
  readonly fallbackWorkspace: 'manufacture' | 'assemble';
  readonly notice: string | null;
}

export const MFG_TRANSITION_NOTICES: Record<
  MfgTransitionLocale,
  {
    readonly noSolidBody: string;
    readonly selectedPrimaryPart: string;
  }
> = {
  en: {
    noSolidBody: 'Select or create a solid body before opening Manufacture.',
    selectedPrimaryPart: 'Switched to Manufacture using the first visible solid part.',
  },
  ko: {
    noSolidBody: '제조 작업공간을 열려면 솔리드 바디를 먼저 선택하거나 생성하세요.',
    selectedPrimaryPart: '어셈블리의 첫 번째 표시 솔리드 파트를 기준으로 제조 작업공간을 열었습니다.',
  },
};

export function planAssemblyToManufactureEntry(
  instances: readonly AssemblyBodyCandidate[],
  activeInstanceId: string | null,
  locale: MfgTransitionLocale = 'en',
): ManufactureEntryPlan {
  const notices = MFG_TRANSITION_NOTICES[locale];
  const visibleSolids = instances.filter((inst) => inst.isSolid && !inst.hidden);

  if (visibleSolids.length === 0) {
    return {
      canEnter: false,
      targetBodyId: null,
      preserveActiveDocument: true,
      fallbackWorkspace: 'assemble',
      notice: notices.noSolidBody,
    };
  }

  const matchedActive = activeInstanceId
    ? visibleSolids.find((inst) => inst.id === activeInstanceId)
    : undefined;

  if (matchedActive) {
    return {
      canEnter: true,
      targetBodyId: matchedActive.id,
      preserveActiveDocument: true,
      fallbackWorkspace: 'manufacture',
      notice: null,
    };
  }

  return {
    canEnter: true,
    targetBodyId: visibleSolids[0].id,
    preserveActiveDocument: true,
    fallbackWorkspace: 'manufacture',
    notice: notices.selectedPrimaryPart,
  };
}
