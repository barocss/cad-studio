export type CommonRenderLocale = 'en' | 'ko';

export interface ErrorBoundaryAndRenderCompareCopy {
  retryWorkspace: string;
  reloadPage: string;
  reloadViewport: string;
  compare: string;
  liveViewport: string;
  exit: string;
  shotsHistoryAria: string;
  captureShotAria: string;
  compareOverlayAria: string;
  compareSliderAria: string;
}

const COPY: Record<CommonRenderLocale, ErrorBoundaryAndRenderCompareCopy> = {
  en: {
    retryWorkspace: 'Retry workspace',
    reloadPage: 'Reload page',
    reloadViewport: 'Reload viewport',
    compare: 'Compare',
    liveViewport: 'Live viewport',
    exit: 'Exit',
    shotsHistoryAria: 'Render shots history',
    captureShotAria: 'Capture shot',
    compareOverlayAria: 'Render compare viewport overlay',
    compareSliderAria: 'Render compare wipe slider',
  },
  ko: {
    retryWorkspace: '작업 공간 재시도',
    reloadPage: '페이지 새로고침',
    reloadViewport: '뷰포트 새로고침',
    compare: '비교',
    liveViewport: '실시간 뷰포트',
    exit: '종료',
    shotsHistoryAria: '렌더 샷 기록',
    captureShotAria: '샷 캡처',
    compareOverlayAria: '렌더 비교 뷰포트 오버레이',
    compareSliderAria: '렌더 비교 와이프 슬라이더',
  },
};

export function getErrorBoundaryAndRenderCompareCopy(
  locale: CommonRenderLocale,
): ErrorBoundaryAndRenderCompareCopy {
  return COPY[locale];
}
