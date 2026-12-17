export type ManufactureLocale = 'en' | 'ko';

export interface ManufactureCamMcpCopy {
  mill: string;
  lathe: string;
  edmNdt: string;
  rtcpPostAria: string;
  nest: string;
  peckDrill: string;
  machiningOperation: string;
  stockSheetBlank: string;
  connectMcpTitle: string;
  approvalStatusAria: string;
}

const MANUFACTURE_COPY: Record<ManufactureLocale, ManufactureCamMcpCopy> = {
  en: {
    mill: 'Mill',
    lathe: 'Lathe',
    edmNdt: 'EDM/NDT',
    rtcpPostAria: '5-axis RTCP post dialect',
    nest: 'Nest',
    peckDrill: 'Peck Drill',
    machiningOperation: 'Machining Operation',
    stockSheetBlank: 'Stock Sheet Blank',
    connectMcpTitle: 'Connect External AI Agent (MCP)',
    approvalStatusAria: 'Saved approval record status',
  },
  ko: {
    mill: '밀링',
    lathe: '선반',
    edmNdt: '방전/비파괴',
    rtcpPostAria: '5축 RTCP 포스트 방언',
    nest: '네스팅',
    peckDrill: '펙 드릴',
    machiningOperation: '가공 연산',
    stockSheetBlank: '원소재 판재 블랭크',
    connectMcpTitle: '외부 AI 에이전트 연결 (MCP)',
    approvalStatusAria: '저장된 승인 기록 상태',
  },
};

export function getManufactureCamMcpCopy(locale: ManufactureLocale): ManufactureCamMcpCopy {
  return MANUFACTURE_COPY[locale];
}
