import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server.edge';
import {hasInlineFilletRadiusError} from '../src/app/filletRadiusNotice';
import type {Active} from '../src/app/commandState';
test('only the owned invalid Radius duplicate is hidden',()=>{
 const active={cmd:{id:'fillet',label:'Fillet',icon:'cad-fillet',group:'modify',available:()=>({ok:true})},values:{radius:0},error:{title:'Enter a valid Radius',hint:'Greater than 0 mm.',detail:''}} as Pick<Active,'cmd'|'values'|'error'>;
 assert.equal(hasInlineFilletRadiusError(active),true);
 for(const radius of [-1,-.01])assert.equal(hasInlineFilletRadiusError({...active,values:{radius}}),true);
 for(const radius of [1.5,''])assert.equal(hasInlineFilletRadiusError({...active,values:{radius}}),false);
 assert.equal(hasInlineFilletRadiusError({...active,error:{...active.error!,detail:'geometry failure'}}),false);
 assert.equal(hasInlineFilletRadiusError({...active,error:{...active.error!,title:'Cannot build fillet'}}),false);
 assert.equal(hasInlineFilletRadiusError({...active,cmd:{...active.cmd,id:'chamfer'}}),false);
});

test('#1753/#1745/#1760: alignHudSliderStep prevents 3->3.1 snap, negative fillet banner branches, and Edit titles localize', async () => {
  const { alignHudSliderStep } = await import('../src/ui/Hud');
  const { FilletPickedEdges } = await import('../src/ui/FilletPickedEdges');
  const { localizedCommandTooltipLabel } = await import('../src/ui/commandI18n');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // #1753: Fillet initial 3 mm with min=0.1 and raw step=0.25 must align step to 0.1 so slider stays at 3.0 (not 3.1)
  const aligned = alignHudSliderStep(0.1, 25, 0.25, 3);
  assert.equal(aligned, 0.1);
  assert.ok(Math.abs((Math.round((3 - 0.1) / aligned) * aligned + 0.1) - 3) < 1e-9);
  // Already aligned step stays unchanged
  assert.equal(alignHudSliderStep(0, 25, 0.25, 3), 0.25);

  // #1745: FilletPickedEdges shows positive-value hint for radius <= 0, and lower-radius hint for oversized radius
  const baseActive = {
    cmd: { id: 'fillet', label: 'Fillet', icon: 'cad-fillet', group: 'modify', available: () => ({ ok: true }) },
    ctx: { doc: { nodes: [] }, bodies: [{ mesh: { edges: [{ names: ['e0'] }] } }], selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } },
    preview: 'error' as const,
  };
  const negHtml = renderToString(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      createElement(FilletPickedEdges, { active: { ...baseActive, values: { radius: -5 } } as unknown as Active, onRemove() {} }),
    ),
  );
  assert.ok(negHtml.includes('0보다 큰 양수 반지름'), `expected positive-radius hint for R-5, got: ${negHtml}`);
  assert.ok(!negHtml.includes('반지름을 낮춰'), 'must NOT tell user to lower radius when radius is negative');

  const bigHtml = renderToString(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      createElement(FilletPickedEdges, { active: { ...baseActive, values: { radius: 50 } } as unknown as Active, onRemove() {} }),
    ),
  );
  assert.ok(bigHtml.includes('반지름을 낮춰'), `expected lower-radius hint for R50, got: ${bigHtml}`);

  // #1760: Edit Sheet plate T1.5 and Edit Fillet R2 localize cleanly in KO
  const koT = ((key: Parameters<typeof studioT>[1], vars?: Parameters<typeof studioT>[2]) => studioT('ko', key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1];
  const sheetEditCmd = { id: 'edit', label: 'Edit Sheet plate T1.5', icon: 'cad-sheet-plate', group: 'modify', available: () => ({ ok: true }) };
  const filletEditCmd = { id: 'edit', label: 'Edit Fillet R2', icon: 'cad-fillet', group: 'modify', available: () => ({ ok: true }) };
  assert.equal(localizedCommandTooltipLabel(sheetEditCmd, koT, 'ko'), '판금 플레이트 T1.5 편집');
  assert.equal(localizedCommandTooltipLabel(filletEditCmd, koT, 'ko'), '필렛 R2 편집');
});
