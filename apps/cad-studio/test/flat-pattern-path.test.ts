import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { FlatSegment } from '@barocss/cad';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { flatLoopPath } from '../src/ui/flatPatternPath';

type P = [number, number];
const near = (a: P, b: P) => a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-8, `${a} != ${b}`));

// Decode the SVG endpoint-form circular arcs independently: find both geometric
// centers, then use the SVG large/sweep flags to choose one center and midpoint.
function svgArcs(d: string) {
  let from: P = [NaN,NaN];
  const arcs = [];
  for (const [,cmd,raw] of d.matchAll(/([MLAZ])([^MLAZ]*)/g)) {
    const args = raw.trim().split(/\s+/).map(Number);
    if (cmd === 'M' || cmd === 'L') { from = [args[0],args[1]]; continue; }
    if (cmd !== 'A') continue;
    const [r,ry,rotation,large,sweep,x,y] = args;
    assert.equal(r,ry); assert.equal(rotation,0);
    const to: P = [x,y], dx = x-from[0], dy = y-from[1];
    const chord = Math.hypot(dx,dy);
    assert.ok(chord>0 && chord<=2*r+1e-9);
    const hh = Math.sqrt(Math.max(0,r*r-chord*chord/4));
    const sx = (from[0]+x)/2, sy = (from[1]+y)/2;
    const centers: P[] = [[sx-dy/chord*hh,sy+dx/chord*hh],[sx+dy/chord*hh,sy-dx/chord*hh]];
    const alternatives = centers.map(center => {
      const a = Math.atan2(from[1]-center[1],from[0]-center[0]);
      const b = Math.atan2(y-center[1],x-center[0]);
      const inc = (b-a+2*Math.PI)%(2*Math.PI);
      const delta = sweep ? inc : inc-2*Math.PI;
      return { center, mid: [center[0]+r*Math.cos(a+delta/2),center[1]+r*Math.sin(a+delta/2)] as P, delta };
    });
    const chosen = alternatives.find(c => hh === 0 || Number(Math.abs(c.delta)>Math.PI)===large);
    assert.ok(chosen);
    arcs.push({ from, to, ...chosen });
    from = to;
  }
  return arcs;
}
const arc = (start: P, end: P, ccw:boolean): FlatSegment =>
  ({ kind:'arc', start, end, ccw, radius:10, center:[10,10] });

test('short and major circular arcs preserve endpoints, center and signed direction after Y reflection',()=>{
  const cases = [
    {ccw:true, end:[10,20], delta:-Math.PI/2, mid:[10+Math.SQRT1_2*10,10-Math.SQRT1_2*10]},
    {ccw:false, end:[10,0], delta:Math.PI/2, mid:[10+Math.SQRT1_2*10,10+Math.SQRT1_2*10]},
    {ccw:true, end:[10,0], delta:-3*Math.PI/2, mid:[10-Math.SQRT1_2*10,10-Math.SQRT1_2*10]},
    {ccw:false, end:[10,20], delta:3*Math.PI/2, mid:[10-Math.SQRT1_2*10,10+Math.SQRT1_2*10]},
  ];
  for (const {ccw,end,delta,mid} of cases) {
    const [a] = svgArcs(flatLoopPath([arc([20,10],end as P,ccw)],20));
    near(a.from,[20,10]); near(a.to,[end[0],20-end[1]]); near(a.center,[10,10]); near(a.mid,mid as P);
    assert.ok(Math.abs(a.delta-delta)<1e-8);
  }
});

test('full-circle paths preserve orientation across both semicircles',()=>{
  for (const ccw of [true,false]) {
    const [first,second] = svgArcs(flatLoopPath([arc([20,10],[20,10],ccw)],20));
    near(first.mid,[10,ccw?0:20]); near(second.mid,[10,ccw?20:0]);
    near(first.to,second.from); near(second.to, first.from);
  }
});

test('row1427 native 55 × 20 flat SVG reaches both outward R10 extremes',()=>{
  const sketch = withNode(emptyDoc(),{kind:'sketch',profile:'loop',segments:[
    {kind:'line',start:[10,5]},{kind:'arc',start:[45,5],center:[45,15],direction:'ccw'},
    {kind:'line',start:[45,25]},{kind:'arc',start:[10,25],center:[10,15],direction:'ccw'},
  ]});
  const doc = withNode(sketch,{kind:'sheet-base',sketch:0,thickness:1.5,bendRadius:1.5,kFactor:.44});
  const r = evaluateDoc(doc,1); assert.ok(r.ok);
  const flat = r.bodies[0].flat; assert.ok(flat);
  assert.deepEqual(flat.box,{min:[0,0],max:[55,20]});
  const [left,right] = flat.loops.flatMap(loop=>svgArcs(flatLoopPath(loop.segments,20))).sort((a,b)=>a.center[0]-b.center[0]);
  assert.ok(left && right);
  near(left.center,[10,10]); near(left.mid,[0,10]);
  near(right.center,[45,10]); near(right.mid,[55,10]);
});

test('#2008: sheet-louver preserves louver label (not 랜스 비드), renders louver geometry in 3D Unfold & 2D Drawing FLAT PATTERN, and suppresses unrequested BENDS NOT AVAILABLE', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { resolveFlatPatternForDoc } = await import('@barocss/cad-model/drawing');
  const { expandFlatPatternForms, enrichResolvedFlatPatternWithForms } = await import('../src/sheet/expandFlatPatternForms');
  const { buildUnfoldedSheet3DBody } = await import('../src/sheet/sheetUnfold3d');
  const { FlatPatternDialog } = await import('../src/ui/FlatPatternDialog');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');

  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 40] });
  doc = withNode(doc, { kind: 'sheet-base', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.4 });
  const baseEv = evaluateDoc(doc, 0);
  assert.equal(baseEv.ok, true);
  const topFace = baseEv.bodies[0]!.mesh.faces.find(f => f.kind === 'plane' && f.normal[2] > 0.99);
  assert.ok(topFace?.name);

  doc = withNode(doc, {
    id: 'n3',
    kind: 'sheet-louver',
    parent: { node: 1, side: 'solid' },
    face: topFace.name,
    center: [30, 20],
    length: 24,
    width: 8,
    height: 4,
    count: 3,
    spacing: 10,
    direction: 'up',
  });
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  const body = ev.bodies[0]!;
  assert.ok(body.flat?.forms?.length, 'evaluated sheet-louver must emit flat.forms');

  // 1. expandFlatPatternForms must NOT triple-duplicate a louver whose single entry already contains 3 outlines
  const expanded = expandFlatPatternForms(body.flat!, doc.nodes);
  assert.equal(expanded.forms?.length, 1);
  assert.equal(expanded.forms?.[0]?.outline.length, 3);

  // 2. FlatPatternDialog in KO must label louver as 루버 (never 랜스 비드)
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(FlatPatternDialog, { flat: expanded, name: 'Chassis', onClose: () => {} }),
    ),
  );
  assert.match(html, /루버/, 'FlatPatternDialog KO must render 루버 for sheet-louver');
  assert.doesNotMatch(html, /랜스\s*비드/, 'FlatPatternDialog KO must never mislabel louver as 랜스 비드');

  // 3. 3D Unfold (`3D 펼치기`) must include louver outline & centerline edges on the unfolded blank
  const unfoldedNoForms = buildUnfoldedSheet3DBody({ ...body, flat: { ...expanded, forms: [] } }, doc.nodes);
  const unfoldedWithForms = buildUnfoldedSheet3DBody(body, doc.nodes);
  assert.ok(unfoldedNoForms && unfoldedWithForms);
  assert.ok(
    unfoldedWithForms.mesh.edges.length >= unfoldedNoForms.mesh.edges.length + 15,
    `3D unfold must include all 3 louver outlines (12 edges) + 3 centerlines (3 edges): got +${unfoldedWithForms.mesh.edges.length - unfoldedNoForms.mesh.edges.length}`,
  );

  // 4. 2D Drawing FLAT PATTERN must include all 3 louver outlines + centerlines as projected edges
  const rawResolved = resolveFlatPatternForDoc(doc, { id: 'FP1', showBendLines: true, showBendNotes: true, includeBendTable: false }, ev.bodies);
  assert.equal(rawResolved.ok, true);
  const enriched = enrichResolvedFlatPatternWithForms(rawResolved, doc.nodes);
  assert.equal(enriched.ok, true);
  const formEdges = enriched.projected.projection.edges.filter(e => e.name.startsWith('flat.form.'));
  assert.equal(formEdges.length, 15, '2D Drawing FLAT PATTERN must include 12 outline + 3 centerline edges for 3 louvers');

  // 5. SheetSettings defaults includeBendTable: false and useDrawingSheet evaluates bends on demand (no BENDS NOT AVAILABLE)
  const settingsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/drawing/SheetSettings.tsx'), 'utf8');
  assert.match(settingsSrc, /includeBendTable:\s*false/);
  const drawingHookSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/useDrawingSheet.ts'), 'utf8');
  assert.match(drawingHookSrc, /enrichResolvedFlatPatternWithForms/);
  assert.match(drawingHookSrc, /if \(x\.from\)\s*\{\s*return localizeDrawingTableContent/);
});
