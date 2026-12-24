import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { ModelExportDialogs } from '../src/files/ModelExportDialogs';
import type { ModelExportController } from '../src/files/useModelExports';

describe('Solid DXF export dialog mounting', () => {
  it('mounts ModelExportDialogs in StageModalPortals when modelExports.dxfAsk is true without stlAsk', () => {
    const portalSource = readFileSync(
      resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/StageModalPortals.tsx'),
      'utf8',
    );
    assert.ok(
      portalSource.includes('(meshAsk || repairAsk || stlAsk || modelExports.dxfAsk)'),
      'StageModalPortals must open the dialog portal when modelExports.dxfAsk is true',
    );
    assert.ok(
      portalSource.includes('{stlAsk || modelExports.dxfAsk ? <ModelExportDialogs controller={modelExports} /> : null}'),
      'StageModalPortals must render ModelExportDialogs when modelExports.dxfAsk is true',
    );
  });

  it('renders DXF projection plane dialog (XY/XZ/YZ) when dxfAsk is true and stlAsk is false', () => {
    const stubController = {
      stepAsk: null,
      stlAsk: false,
      stlTargets: [],
      dxfAsk: true,
      dxfPlane: 'XY',
      cancelDxfExport: () => {},
      changeDxfPlane: () => {},
      exportDxf: async () => {},
      exportFileStem: 'box-32',
      changeExportFileStem: () => {},
    } as unknown as ModelExportController;

    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ModelExportDialogs, { controller: stubController }),
      ),
    );
    assert.ok(html.includes('data-dxf-export-dialog="true"'), 'DXF export dialog must render');
    assert.ok(html.includes('data-dxf-projection-plane="true"'), 'DXF projection plane selector must render');
    assert.ok(html.includes('value="XY"') && html.includes('value="XZ"') && html.includes('value="YZ"'));
  });
});
