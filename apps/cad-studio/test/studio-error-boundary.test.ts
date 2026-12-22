import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { StudioErrorBoundary } from '../src/StudioErrorBoundary';
import { ViewportErrorBoundary } from '../src/viewport/ViewportErrorBoundary';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';

test('StudioErrorBoundary renders children normally and captures thrown errors cleanly (#2877)', () => {
  const okHtml = renderToStaticMarkup(
    React.createElement(StudioErrorBoundary, null, React.createElement('div', null, 'Studio Ready')),
  );
  assert.match(okHtml, /Studio Ready/);

  const errState = StudioErrorBoundary.getDerivedStateFromError(new Error('Unexpected Inspector state'));
  assert.equal(errState.error?.message, 'Unexpected Inspector state');

  let caughtMessage: string | null = null;
  let resetCalls = 0;
  const boundary = new StudioErrorBoundary({
    children: React.createElement('div', null, 'Recovered Studio'),
    onError: err => { caughtMessage = err.message; },
    onReset: () => { resetCalls += 1; },
  });
  boundary.componentDidCatch(errState.error!, { componentStack: '' });
  assert.equal(caughtMessage, 'Unexpected Inspector state');

  boundary.state = errState;
  const fallbackEl = boundary.render() as React.ReactElement<{ children: React.ReactElement[] }>;
  const fallbackHtml = renderToStaticMarkup(fallbackEl);
  assert.match(fallbackHtml, /role="alert"/);
  assert.match(fallbackHtml, /Unexpected Inspector state/);
  assert.match(fallbackHtml, /autosave recovery snapshot/);
  assert.match(fallbackHtml, /Retry workspace/);

  let nextState: { error: Error | null } | null = null;
  boundary.setState = (s => { nextState = s as { error: Error | null }; }) as typeof boundary.setState;
  const actionsRow = fallbackEl.props.children[3] as React.ReactElement<{ children: React.ReactElement<{ onClick: () => void }>[] }>;
  actionsRow.props.children[0].props.onClick();
  assert.equal(resetCalls, 1);
  assert.equal(nextState?.error, null);
});

test('#929: StudioErrorBoundary and ViewportErrorBoundary localize recovery UI in KO and survive broken storage', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => (k === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null),
      setItem: () => {},
      removeItem: () => {},
    },
  };
  try {
    const studioBoundary = new StudioErrorBoundary({
      children: React.createElement('div', null, 'OK'),
    });
    studioBoundary.state = StudioErrorBoundary.getDerivedStateFromError(new Error(''));
    const studioKoHtml = renderToStaticMarkup(studioBoundary.render() as React.ReactElement);
    assert.match(studioKoHtml, /예기치 않은 오류에서 복구되었습니다/);
    assert.match(studioKoHtml, /작업 공간 다시 시도/);
    assert.match(studioKoHtml, /페이지 새로고침/);

    const viewportBoundary = new ViewportErrorBoundary({
      children: React.createElement('div', null, 'OK'),
    });
    viewportBoundary.state = ViewportErrorBoundary.getDerivedStateFromError(new Error(''));
    const viewportKoHtml = renderToStaticMarkup(viewportBoundary.render() as React.ReactElement);
    assert.match(viewportKoHtml, /3D 뷰포트가 렌더링 오류에서 복구되었습니다/);
    assert.match(viewportKoHtml, /aria-label="3D 뷰포트 다시 불러오기"/);
    assert.match(viewportKoHtml, /뷰포트 다시 불러오기/);
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});
