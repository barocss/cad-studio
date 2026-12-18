import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import {
  DOMAIN_INLINE_COMMAND_IDS,
  PARTS_DIRECT_IDS,
  PARTS_SPLITS,
  SOLID_CREATE_DIRECT_IDS,
  SOLID_EXTRUDE_SPLIT,
  SOLID_FACE_SPLIT,
  SOLID_FILLET_SPLIT,
  SOLID_MODIFY_DIRECT_IDS,
  SOLID_PRIMITIVE_IDS,
  SOLID_TRANSFORM_SPLIT,
  resolveCommandsById,
  visibleDesignDomains,
} from '../src/app/designRibbonDomains.ts';
import { ModelTools } from '../src/ui/ModelTools.tsx';

test('#1858/#999 Design ribbon domain switcher uses progressive disclosure via partitionDesignDomains()', () => {
  assert.deepEqual(
    visibleDesignDomains().map(d => d.id),
    ['solid'],
  );
  assert.deepEqual(
    visibleDesignDomains(new Set(['frames', 'subd'])).map(d => d.id),
    ['solid', 'subd', 'frames'],
  );

  // Every domain command ID resolves to a valid registered command
  for (const [domain, ids] of Object.entries(DOMAIN_INLINE_COMMAND_IDS)) {
    const resolved = resolveCommandsById(ids);
    assert.equal(resolved.length, ids.length, `all ${domain} commands must resolve`);
  }
  assert.equal(resolveCommandsById(SOLID_CREATE_DIRECT_IDS).length, SOLID_CREATE_DIRECT_IDS.length);
  assert.equal(resolveCommandsById(SOLID_MODIFY_DIRECT_IDS).length, SOLID_MODIFY_DIRECT_IDS.length);
  assert.equal(resolveCommandsById(SOLID_PRIMITIVE_IDS).length, SOLID_PRIMITIVE_IDS.length);
  assert.equal(resolveCommandsById(PARTS_DIRECT_IDS).length, PARTS_DIRECT_IDS.length);
  for (const split of [SOLID_EXTRUDE_SPLIT, SOLID_FILLET_SPLIT, SOLID_FACE_SPLIT, SOLID_TRANSFORM_SPLIT, ...PARTS_SPLITS]) {
    assert.equal(resolveCommandsById(split.menuIds).length, split.menuIds.length, `split ${split.id} commands must resolve`);
  }
});

test('#1858 Solid ribbon renders domain tabs and Onshape-style direct icon buttons for core Modify & Transform tools', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };

  const html = renderToStaticMarkup(
    createElement(ModelTools, {
      workspace: 'Design',
      sketch: null,
      setSketch: () => {},
      clearSketchProfile: () => {},
      sketchWorkspace: { request: () => {}, rememberFocus: () => {} },
      command: {
        ctx,
        current: true,
        activeId: null,
        startTool: () => {},
        toolDragStart: () => {},
        toolDragEnd: () => {},
      },
      panels: {
        bomOpen: false,
        setBomOpen: () => {},
        rebuildOpen: false,
        setRebuildOpen: () => {},
        variantsOpen: false,
        setVariantsOpen: () => {},
      },
    }),
  );

  // Domain switcher tabs rendered — Solid primary tab + More overflow trigger (#999)
  assert.match(html, /role="tablist" aria-label="Design domains"/);
  assert.match(html, /data-domain-tab="solid"/);
  assert.match(html, /data-domain-more-trigger="true"/);
  assert.doesNotMatch(html, /aria-label="Domain Packs"/);

  // Core Create, Modify, and Transform tools directly on the bar (no hidden scrolling Modify dropdown)
  for (const label of ['Sketch', 'Extrude', 'Revolve', 'Loft', 'Sweep', 'Hole', 'Fillet', 'Chamfer', 'Shell', 'Draft', 'Split', 'Offset face', 'Thread', 'Move']) {
    assert.match(html, new RegExp(`aria-label="${label}"`), `expected direct ribbon icon for ${label}`);
  }
  assert.doesNotMatch(html, /aria-label="Modify tools"/);
});
