import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BomPanelData } from '@barocss/cad-model/bom/bom';
import { resolveBomPanelOutcome } from '../src/ui/BomPanel';
import { isDimensionCsvReady } from '../src/ui/drawing/useDrawingExports';
import { DrawingAiCopilotBar } from '../src/ui/drawing/DrawingAiCopilotBar';
import { StepExportPanel } from '../src/files/StepExportPanel';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

describe('Studio Batch #659, #665, #669 regressions', () => {
  it('#659: empty/aborted BOM evaluation resolves to explicit error instead of leaving working banner stuck', () => {
    const emptyOutcome = resolveBomPanelOutcome(null, 'Unable to compute BOM');
    assert.equal(emptyOutcome.data, null);
    assert.equal(emptyOutcome.error, 'Unable to compute BOM');

    const validData = { bom: { lines: [], totalQty: 2, totalMass: 10 }, made: [], view: { parts: [], elements: [] } } as unknown as BomPanelData;
    const okOutcome = resolveBomPanelOutcome(validData, 'Unable to compute BOM');
    assert.equal(okOutcome.data, validData);
    assert.equal(okOutcome.error, null);
  });

  it('#665: Dimension CSV is enabled for part-scoped drawings and sheets with placed dimensions', () => {
    assert.equal(
      isDimensionCsvReady({
        hasSheet: true,
        hasLayout: true,
        busy: false,
        projectionCurrent: true,
        sourceCurrent: true,
        hasScope: true,
        scopeKind: 'part',
        dimensionCount: 1,
      }),
      true,
    );

    assert.equal(
      isDimensionCsvReady({
        hasSheet: true,
        hasLayout: true,
        busy: false,
        projectionCurrent: true,
        sourceCurrent: true,
        hasScope: true,
        scopeKind: 'assembly',
        dimensionCount: 1,
      }),
      true,
    );

    assert.equal(
      isDimensionCsvReady({
        hasSheet: true,
        hasLayout: true,
        busy: false,
        projectionCurrent: true,
        sourceCurrent: true,
        hasScope: true,
        scopeKind: 'assembly',
        dimensionCount: 0,
      }),
      false,
    );
  });

  it('#665: Auto-Dim primary button stays disabled when canAutoDimension=false instead of hijacking to AI chat', () => {
    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(DrawingAiCopilotBar, {
          context: { sheetName: 'Sheet 1', dimensionCount: 1, issueCodes: [], scopeKind: 'assembly' },
          canAutoDimension: false,
          canFixIssues: false,
          issueCount: 0,
          onAutoDimension: () => {},
          onFixIssues: () => {},
          onAskDrawingAi: () => {},
        }),
      ),
    );
    assert.match(html, /data-ai-action="auto-dim"[^>]*disabled/);
    assert.match(html, /data-ai-action="auto-dim-ai"/);
  });

  it('#669: StepExportPanel clamps container and select widths so filename and Close button do not clip', () => {
    const controller = {
      editablePreview: null,
      stepPreview: {
        stage: 'ready',
        name: 'very-long-bracket-assembly-model-filename-2026',
        profile: 'AP214 / ISO 10303-21',
        rootScope: 'all',
        meshes: 'auto',
        hasMeshes: false,
        losses: [],
        scope: { rootBodies: 1, hiddenRootBodies: 0, excludedHiddenRootBodies: 0, placedBodies: 0, occurrences: 0 },
      },
      clearStepAsk: () => {},
      exportStepFile: () => Promise.resolve(),
      downloadStep: () => {},
    } as unknown as Parameters<typeof StepExportPanel>[0]['controller'];

    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(StepExportPanel, { controller }),
      ),
    );
    assert.match(html, /aria-label="STEP export"/);
    assert.match(html, /overflow-x-hidden/);
    assert.match(html, /max-w-\[160px\]/);
    assert.match(html, /aria-label="Close STEP export"/);
  });
});
