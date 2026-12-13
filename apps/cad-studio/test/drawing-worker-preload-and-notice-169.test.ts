import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { StudioNoticeStack } from '../src/ui/StudioNoticeStack';
import type { StudioNotice } from '../src/app/studioNotice';

test('#169: StudioNoticeStack defensively coerces FriendlyError objects passed into title/hint/detail without React Error #31', () => {
  const malformedNotice = {
    title: 'Could not draw the part',
    hint: {
      title: 'Engine worker failed',
      hint: 'Your document is unchanged.',
      detail: 'Simulated worker failure',
    } as unknown as string,
    detail: {
      title: 'Nested detail object',
      hint: 'Must not throw React #31',
      detail: 'Safe string coercion',
    } as unknown as string,
  } satisfies StudioNotice;

  const html = renderToStaticMarkup(
    createElement(StudioNoticeStack, {
      recovery: null,
      notice: malformedNotice,
      restoreRecovery: () => {},
      discardRecovery: () => {},
      children: null,
    }),
  );

  assert.match(html, /Could not draw the part/);
  assert.match(html, /Engine worker failed/);
  assert.match(html, /Simulated worker failure/);
  assert.match(html, />Details<\/button>/);
});
