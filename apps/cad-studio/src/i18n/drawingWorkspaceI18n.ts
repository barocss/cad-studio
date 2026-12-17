export type DrawLocale = 'en' | 'ko';

export interface DrawingWorkspaceCopy {
  fullSheet: string;
  standardSheet: string;
  drawingToolsAria: string;
  noteEndpointAria: string;
  featureControlFrame: string;
  curvedCenterlines: string;
  holeRows: string;
  vectorPdf: string;
  layeredDxf: string;
  breakViewTitle: string;
  stackUpPreset: string;
}

const DRAWING_COPY: Record<DrawLocale, DrawingWorkspaceCopy> = {
  en: {
    fullSheet: 'Full Sheet',
    standardSheet: 'Standard Sheet',
    drawingToolsAria: 'Drawing tools',
    noteEndpointAria: 'Note endpoint selection',
    featureControlFrame: 'Feature control frame',
    curvedCenterlines: 'CURVED CENTERLINES',
    holeRows: 'HOLE ROWS',
    vectorPdf: 'Vector PDF',
    layeredDxf: 'Layered DXF',
    breakViewTitle: 'Break View (ISO 128-24)',
    stackUpPreset: 'Assembly Stack-Up Preset',
  },
  ko: {
    fullSheet: '전체 시트',
    standardSheet: '표준 시트',
    drawingToolsAria: '도면 도구',
    noteEndpointAria: '주석 끝점 선택',
    featureControlFrame: '기하공차 프레임',
    curvedCenterlines: '곡선 중심선',
    holeRows: '구멍 행',
    vectorPdf: '벡터 PDF',
    layeredDxf: '레이어 DXF',
    breakViewTitle: '파단 뷰 (ISO 128-24)',
    stackUpPreset: '어셈블리 공차 누적 프리셋',
  },
};

export function getDrawingWorkspaceCopy(locale: DrawLocale): DrawingWorkspaceCopy {
  return DRAWING_COPY[locale];
}
