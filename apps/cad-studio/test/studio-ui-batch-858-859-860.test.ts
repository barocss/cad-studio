import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import { starterDoc } from '@barocss/cad-model/doc';
import {
  detectDocumentDesignDomains,
  domainForCommandId,
  partitionDesignDomains,
  visibleDesignDomains,
} from '../src/app/designRibbonDomains';
import {
  computeProgressiveHeaderState,
  ProgressivePanel,
} from '../src/ui/ProgressivePanel';

describe('Studio UI batch regressions (#858, #859, #860)', () => {
  it('#858: UI design principles doc exists and covers all 7 principles plus PR checklist', () => {
    const docUrl = new URL('../../../docs/studio-ui-design-principles.md', import.meta.url);
    const content = readFileSync(docUrl, 'utf8');
    for (const heading of [
      '## 1. 맥락 선언',
      '## 2. 리본 2단 계층',
      '## 3. 다음 입력 문장 표시',
      '## 4. 고급 옵션 접기',
      '## 5. 매니퓰레이터 ↔ 수치 단일 컨트롤',
      '## 6. 명령 검색·단축키 일관성',
      '## 7. 빈 화면 첫 행동 · 오류는 피처에',
      '## PR 체크리스트',
    ]) {
      assert.ok(content.includes(heading), `missing section: ${heading}`);
    }
  });

  it('#859: partitionDesignDomains keeps Solid primary by default and promotes pack/doc/invoked domains', () => {
    // Existing visibleDesignDomains contract remains backward-compatible.
    assert.equal(visibleDesignDomains().length, 8);

    const empty = partitionDesignDomains();
    assert.deepEqual(empty.primary.map(d => d.id), ['solid']);
    assert.equal(empty.overflow.length, 7);

    const withPack = partitionDesignDomains({ activePacks: new Set(['frames']) });
    assert.deepEqual(withPack.primary.map(d => d.id), ['solid', 'frames']);

    const withInvoked = partitionDesignDomains({ invokedDomains: new Set(['plastic']) });
    assert.deepEqual(withInvoked.primary.map(d => d.id), ['solid', 'plastic']);

    assert.equal(domainForCommandId('gear'), 'parts');
    assert.equal(domainForCommandId('subd-box'), 'subd');
    assert.equal(domainForCommandId('extrude'), null);

    const baseDoc = starterDoc();
    assert.deepEqual(detectDocumentDesignDomains(baseDoc), ['solid']);
    const subdDoc = {
      ...baseDoc,
      nodes: [...baseDoc.nodes, { id: 'n-subd', kind: 'subd' as const, params: {} }],
    };
    assert.ok(detectDocumentDesignDomains(subdDoc as never).includes('subd'));
    assert.ok(
      partitionDesignDomains({ doc: subdDoc as never }).primary.some(d => d.id === 'subd'),
    );
  });

  it('#860: ProgressivePanel collapses advanced options by default and surfaces nextInput, disabledReason, and modified badge', () => {
    assert.deepEqual(computeProgressiveHeaderState({}), {
      hasModifiedAdvanced: false,
      modifiedBadgeLabel: null,
      hasDisabledReason: false,
    });
    assert.deepEqual(computeProgressiveHeaderState({ advancedModifiedCount: 2, disabledReason: 'Select a face' }), {
      hasModifiedAdvanced: true,
      modifiedBadgeLabel: '2 modified',
      hasDisabledReason: true,
    });

    const html = renderToStaticMarkup(
      createElement(ProgressivePanel, {
        panelId: 'section-panel',
        nextInput: 'Select a planar face to define the cut.',
        disabledReason: 'Choose a valid plane before applying.',
        advancedLabel: 'Advanced section options',
        advancedModifiedCount: 2,
        advanced: createElement('div', null, 'Offset controls'),
        children: createElement('div', null, 'Primary plane'),
      }),
    );
    assert.match(html, /data-progressive-panel="section-panel"/);
    assert.match(html, /data-progressive-next-input="true"/);
    assert.match(html, /data-progressive-disabled-reason="true"/);
    assert.match(html, /data-progressive-advanced="true"/);
    assert.match(html, /data-progressive-modified-badge="true"/);
    assert.match(html, /2 modified/);
    assert.match(html, /data-state="closed"/);
    assert.match(html, /aria-expanded="false"/);
    assert.doesNotMatch(html, /<details\b/);

    const openHtml = renderToStaticMarkup(
      createElement(ProgressivePanel, {
        defaultAdvancedOpen: true,
        advanced: createElement('div', null, 'Offset controls'),
        children: createElement('div', null, 'Primary plane'),
      }),
    );
    assert.match(openHtml, /data-state="open"/);
    assert.match(openHtml, /aria-expanded="true"/);
  });
});
