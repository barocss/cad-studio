import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, rectanglePart, withNode, type ModelNode } from '@barocss/cad-model/doc';
import { ELLIPSE_SIDE_EDGE_REFUSAL, ellipseShape } from '@barocss/cad-model/sketch/ellipse';
import { profileOf } from '@barocss/cad-model/sketch';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { FILLET_LAUNCHER, filletType, filletPaletteRows, filletSelection, newFilletActive, pickedFilletSelection, sourceFilletPick, prepareFilletPick, replaceFilletSelection, replaceFillet, nodeFilletType, filletApplyCurrent } from '../src/app/filletFamily';
import { GROUP_COMMANDS } from '../src/app/studioConstants';
import { paletteList } from '../src/ui/paletteList';
import { NodeEditor } from '../src/ui/NodeEditor';
import { useViewportPicking } from '../src/viewport/useViewportPicking';
import type { Active } from '../src/app/commandState';
import { createPreviewLifetime, ownedPreview } from '../src/state/previewLifetime';
import { createValueStore } from '../src/state/valueStore';
function context(): Ctx { const doc=rectanglePart(30,12,6),r=evaluateDoc(doc,0);assert.ok(r.ok);return {doc,bodies:r.bodies,selection:{faces:[],edges:[],bodies:[]}}; }
function deferred<T>() { let resolve!:(value:T)=>void,reject!:(error:Error)=>void;const promise=new Promise<T>((ok,no)=>{resolve=ok;reject=no;});return {promise,resolve,reject}; }
test('one primary Fillet family keeps Chamfer separate and all original model command IDs and labels intact',()=>{
 const ids=GROUP_COMMANDS.flat().filter(c=>filletType(c.id)).map(c=>c.id);assert.deepEqual(ids,['fillet']);assert.ok(GROUP_COMMANDS.flat().some(c=>c.id==='chamfer'));
 assert.deepEqual(commands.filter(c=>filletType(c.id)).map(c=>[c.id,c.label]).sort(),[['face-fillet','Face fillet'],['fillet','Fillet'],['full-round','Full round']]);
 const ctx=context();assert.equal(FILLET_LAUNCHER.available(ctx).ok,true);assert.equal(commands.find(c=>c.id==='fillet')!.available(ctx).ok,false);assert.throws(()=>newFilletActive('edge',ctx).cmd.build!(ctx,{radius:1}),/Select edges/);
});
test('palette collapses on empty query and shows all matching fillet variants during search (#1759)',()=>{
 const ctx=context();
 const emptyRows=filletPaletteRows(paletteList('',ctx),'',ctx).filter(r=>filletType(r.c.id));
 assert.equal(emptyRows.length,1);
 assert.equal(emptyRows[0].c.id,'fillet');
 for(const query of ['Face fillet','face-fillet','Full round','full-round','face fillet blend','round','fillet','완전 라운드','풀 라운드','불노즈','필렛']){
  const ranked=paletteList(query,ctx),rows=filletPaletteRows(ranked,query,ctx);
  const family=rows.filter(r=>filletType(r.c.id));
  const expected=ranked.filter(r=>filletType(r.c.id));
  assert.deepEqual(family.map(r=>r.c.id),expected.map(r=>r.c.id),query);
  assert.ok(family.length>=1,query);
  if(['Full round','full-round','완전 라운드','풀 라운드','불노즈','필렛'].includes(query)){
   assert.ok(family.some(r=>r.c.id==='full-round'),`expected full-round in results for "${query}"`);
  }
  assert.deepEqual(rows.filter(r=>!filletType(r.c.id)).map(r=>r.c.id),ranked.filter(r=>!filletType(r.c.id)).map(r=>r.c.id));
 }
});
test('family fields use original defaults/build payloads without UI state leaking into authored nodes',()=>{
 const ctx=context();ctx.selection.edges=[{body:0,edge:0}];const active=newFilletActive('edge',ctx,{radius:1});assert.equal(active.fillet?.radiusMode,'constant');const out=active.cmd.build!(active.ctx,active.values);const node=out.nodes.at(-1)!;assert.equal(node.kind,'fillet');assert.equal(node.id,'n2');assert.ok(!('fillet' in node)&&!('radiusMode' in node));
 assert.deepEqual(newFilletActive('face',ctx).values,{r:2});assert.deepEqual(newFilletActive('full-round',ctx).values,{along:'auto'});
});
test('type selection removes invalid indices, wrong pick kinds and foreign bodies; fresh face picks remain possible',()=>{
 const ctx=context();ctx.selection={edges:[{body:0,edge:0},{body:99,edge:0}],faces:[{body:0,face:0},{body:99,face:0}],bodies:[0]};
 const face=filletSelection('face',ctx);assert.deepEqual(face.edges,[]);assert.deepEqual(face.faces,[{body:0,face:0}]);assert.deepEqual(face.bodies,[]);
 const active=newFilletActive('face',{...ctx,selection:face}),picked=pickedFilletSelection(active,{edge:null,face:{body:0,face:1}},true)!;assert.equal(picked.faces.length,2);
 assert.equal(pickedFilletSelection(active,{edge:{body:0,edge:0},face:null},true),null);
 assert.ok(filletSelection('full-round',ctx).faces.every(f=>ctx.bodies[f.body].mesh.faces[f.face].kind==='plane'));
});
for(const result of ['success','refusal','throw'] as const)test(`switch retires a deferred ${result}, queued work and pending Apply before publishing another type`,async()=>{
 const ctx=context(),owner=createPreviewLifetime(),old=newFilletActive('edge',ctx);let current=old,pending:unknown=old.cmd,queued=true;const order:string[]=[],work=deferred<{ok:boolean}>();const reply=ownedPreview(owner,owner.capture(),()=>work.promise);
 replaceFillet({current:()=>current,context:()=>ctx,retire:()=>{order.push('retire');owner.retire();queued=false;},clearApply:()=>{order.push('clearApply');pending=null;},select:()=>order.push('select'),set:a=>{assert.equal(pending,null);assert.equal(queued,false);order.push('set');current=a;}},'face');
 assert.deepEqual(order,['retire','clearApply','select','set']);assert.equal(current.cmd.id,'face-fillet');assert.equal(current.preview,'busy');assert.equal(filletApplyCurrent(old,current),false);
 if(result==='throw')work.reject(new Error('old worker'));else work.resolve({ok:result==='success'});assert.deepEqual(await reply,{stale:true});assert.equal(current.preview,'busy');assert.equal(pending,null);
 let called=false;const stale=await ownedPreview(owner,0,async()=>{called=true;return 1;});assert.equal(stale.stale,true);assert.equal(called,false,'retired queued work never starts');
});
test('same-command radius-mode switch retires old ready button owner and retains original endpoint semantics',()=>{
 const ctx=context();ctx.selection.edges=[{body:0,edge:0}];let current=newFilletActive('edge',ctx,{radius:1,endRadius:2,shape:'conic',rho:0.4});current.preview='ok';const old=current;
 const options={current:()=>current,context:()=>ctx,retire:()=>{},clearApply:()=>{},select:()=>{},set:(a:typeof current)=>{current=a;}};
 replaceFillet(options,'edge','constant');assert.equal(current.values.endRadius,0);assert.equal(current.values.radius,1);assert.equal(current.values.rho,0.4);assert.equal(filletApplyCurrent(old,current),false);
 replaceFillet(options,'edge','varying');assert.equal(current.values.endRadius,2);current.values={...current.values,endRadius:2,shape:'circular'};const built=current.cmd.build!(current.ctx,current.values).nodes.at(-1)!;assert.equal(built.kind,'fillet');if(built.kind==='fillet')assert.deepEqual(built.radii?.map(r=>r.radius),[1,2]);
});
test('existing file feature type is read-only and rendering its editor cannot change identity, refs, bindings or payload',()=>{
 const doc=rectanglePart(30,12,6),nodes:ModelNode[]=[...doc.nodes,{id:'n2',kind:'fillet',parent:{node:1,side:'solid'},edges:['n1.side0|n1.top'],radius:{parameter:'R'},radii:[{at:[0,0,0],radius:1,atEnd:true},{at:[30,0,0],radius:2,atEnd:true}]}];const before=JSON.stringify(nodes);
 const html=renderToStaticMarkup(createElement(NodeEditor,{nodes,index:2,parameters:{R:1},onApply:()=>{},onClose:()=>{},onRefuse:()=>{}}));assert.match(html,/role="group" aria-label="Fillet type"><span>Type<\/span><span>Edge<\/span>/);assert.match(html,/aria-label="Fillet radius mode"><span>Radius mode<\/span><span>Varying<\/span>/);assert.doesNotMatch(html,/<select[^>]*aria-label="Fillet (?:type|radius mode)"/);assert.equal(JSON.stringify(nodes),before);
 assert.equal(nodeFilletType({id:'n3',kind:'full-round',parent:{node:1,side:'solid'},faces:['n1.top']}),'full-round');assert.equal(nodeFilletType({id:'n4',kind:'face-fillet',parent:{node:1,side:'solid'},faces:['n1.top','n1.side0'],radius:1}),'face');
});

test('live Face third pick retires old ready preview and pending Apply before original selection refusal',async()=>{
 const ctx=context();ctx.selection.faces=[{body:0,face:0},{body:0,face:1}];let active=newFilletActive('face',ctx);active.preview='ok';const old=active,owner=createPreviewLifetime(),work=deferred<number>();const reply=ownedPreview(owner,owner.capture(),()=>work.promise);let pending=true;
 const selection=pickedFilletSelection(active,{edge:null,face:{body:0,face:2}},true)!;assert.equal(selection.faces.length,3);
 replaceFilletSelection({current:()=>active,context:()=>ctx,retire:()=>owner.retire(),clearApply:()=>{pending=false;},select:()=>{},set:a=>{assert.equal(pending,false);active=a;}},selection);
 assert.equal(active.cmd.id,'face-fillet');assert.equal(active.preview,'busy');assert.equal(filletApplyCurrent(old,active),false);assert.equal(active.cmd.available(active.ctx).ok,false);work.resolve(1);assert.deepEqual(await reply,{stale:true});
});
test('live Edge body change retires old source ownership, and preview indices resolve only by unique native names',async()=>{
 const ctx=context(),second={...ctx.bodies[0],key:'other',mesh:{...ctx.bodies[0].mesh,faces:ctx.bodies[0].mesh.faces.map(f=>({...f,name:'other.'+f.name})),edges:ctx.bodies[0].mesh.edges.map(e=>({...e,names:e.names.map(n=>'other.'+n)}))}};ctx.bodies=[ctx.bodies[0],second];ctx.selection.edges=[{body:0,edge:0}];let active=newFilletActive('edge',ctx);const owner=createPreviewLifetime(),work=deferred<number>(),reply=ownedPreview(owner,owner.capture(),()=>work.promise);let pending=true;
 const pick=sourceFilletPick(active,[second,ctx.bodies[0]],{face:null,edge:{body:0,edge:0}});assert.deepEqual(pick.edge,{body:1,edge:0});const selection=pickedFilletSelection(active,pick,true)!;assert.deepEqual(selection.edges,[{body:1,edge:0}]);
 replaceFilletSelection({current:()=>active,context:()=>ctx,retire:()=>owner.retire(),clearApply:()=>{pending=false;},select:()=>{},set:a=>{assert.equal(pending,false);active=a;}},selection);assert.equal(active.ctx.selection.edges[0].body,1);work.resolve(1);assert.deepEqual(await reply,{stale:true});
 const generated={...second,mesh:{...second.mesh,faces:second.mesh.faces.map(f=>({...f,name:'generated-only'}))}};assert.deepEqual(sourceFilletPick(active,[generated],{face:{body:0,face:0},edge:null}),{face:null,edge:null});
});
test('preview picks require exact unique names inside a proven source body, never merged aliases or another body',()=>{
 const ctx=context(),first=ctx.bodies[0],second={...first,key:'other',ref:{node:99,side:'solid' as const}};ctx.bodies=[first,second];ctx.selection.edges=[{body:0,edge:0}];const active=newFilletActive('edge',ctx,{radius:1});
 const reordered={...first,mesh:{...first.mesh,faces:[...first.mesh.faces].reverse(),edges:[...first.mesh.edges].reverse()}};
 assert.deepEqual(sourceFilletPick(active,[second,reordered],{face:{body:1,face:0},edge:{body:1,edge:0}}),{face:{body:0,face:first.mesh.faces.length-1},edge:{body:0,edge:first.mesh.edges.length-1}});
 assert.deepEqual(sourceFilletPick(active,[second],{face:{body:0,face:0},edge:{body:0,edge:0}}),{face:{body:1,face:0},edge:{body:1,edge:0}},'identical names on another proven body remain on that body');
 const unknown={...reordered,key:'unproven',ref:undefined};assert.deepEqual(sourceFilletPick(active,[unknown],{face:{body:0,face:0},edge:{body:0,edge:0}}),{face:null,edge:null});
 const merged={...first,mesh:{...first.mesh,faces:[{...first.mesh.faces[0],name:first.mesh.faces[0].name+'+'+first.mesh.faces[1].name}],edges:[{...first.mesh.edges[0],names:[...first.mesh.edges[0].names,'generated']}]}};
 assert.deepEqual(sourceFilletPick(active,[merged],{face:{body:0,face:0},edge:{body:0,edge:0}}),{face:null,edge:null});
 const duplicate={...first,mesh:{...first.mesh,faces:[first.mesh.faces[0],first.mesh.faces[0]],edges:[first.mesh.edges[0],first.mesh.edges[0]]}};const ambiguous={...active,ctx:{...ctx,bodies:[duplicate,second]}};
 assert.deepEqual(sourceFilletPick(ambiguous,[first],{face:{body:0,face:0},edge:{body:0,edge:0}}),{face:null,edge:null});
 const candidate=active.cmd.build!(active.ctx,active.values),preview=evaluateDoc(candidate,1);assert.ok(preview.ok);const output=preview.bodies.find(b=>b.ref?.node===candidate.nodes.length-1)!;assert.ok(output);
 const unchanged=output.mesh.faces.findIndex(f=>first.mesh.faces.some(source=>source.name===f.name));assert.ok(unchanged>=0);const picked=sourceFilletPick(active,[output],{face:{body:0,face:unchanged},edge:null});assert.equal(picked.face?.body,0,'explicit appended output parent proves original body');
});

test('rejected live pick clears queued Apply while unchanged selection and deferred valid preview can recover',async()=>{
 const ctx=context();ctx.selection.edges=[{body:0,edge:0}];const active=newFilletActive('edge',ctx,{radius:1}),owner=createPreviewLifetime(),work=deferred<{ok:boolean}>();let pending=true,commits=0;
 const reply=ownedPreview(owner,owner.capture(),()=>work.promise).then(result=>{if(!result.stale&&pending)commits++;return result;});
 const shown={...ctx.bodies[0],key:'unproven',ref:undefined},before=JSON.stringify(active.ctx.selection);
 assert.equal(prepareFilletPick(active,[shown],{face:null,edge:{body:0,edge:0}},true,()=>{pending=false;}),null);
 assert.equal(pending,false);assert.equal(JSON.stringify(active.ctx.selection),before);work.resolve({ok:true});assert.deepEqual(await reply,{stale:false,result:{ok:true}});assert.equal(commits,0);
 active.preview='ok';assert.equal(filletApplyCurrent(active,active),true);assert.equal(active.cmd.build!(active.ctx,active.values).nodes.at(-1)?.kind,'fillet','explicit Apply remains valid after refusal');
 pending=true;assert.equal(prepareFilletPick(active,ctx.bodies,{face:null,edge:{body:0,edge:0},instance:'placed'},false,()=>{pending=false;}),null);assert.equal(pending,false);
});

test('viewport route clears pending family Apply before rejecting hidden or missing instance hits',async()=>{
 const ctx=context();ctx.selection.edges=[{body:0,edge:0}];ctx.doc={...ctx.doc,instances:[{id:'hidden',hidden:true} as NonNullable<Ctx['doc']['instances']>[number]]};const active=newFilletActive('edge',ctx,{radius:1}),owner=createPreviewLifetime(),work=deferred<{ok:boolean}>();let pending=true,commits=0,onPick!:ReturnType<typeof useViewportPicking>['onPick'];const sectionRef={current:null} as Parameters<typeof useViewportPicking>[0]['sectionRef'],sectionFacePickRef={current:null as number|null};
 const reply=ownedPreview(owner,owner.capture(),()=>work.promise).then(result=>{if(!result.stale&&pending)commits++;return result;});
 function Picker() {
   const inputs: Partial<Parameters<typeof useViewportPicking>[0]> = {
     doc: ctx.doc, modelUnavailable: false, activeRef: { current: active }, sectionRef, sectionFacePickRef, halvesShownRef: { current: false },
     sectionVertexPick: { current: { pick: () => false } },
     scene: { active, section: null, sketch: false, bodies: ctx.bodies, commandDoc: ctx.doc, selection: ctx.selection, setMenu() {} },
     onReferenceFacePick: () => false,
     onRevolveAxisPick: () => false,
     onTransformFacePick: () => false,
     retargetSweep: () => false,
     onFilletPick: (hit, additive) => {
       assert.equal(prepareFilletPick(active, ctx.bodies, hit, additive, () => { pending = false; }), null);
       return true;
     },
   };
   const activeStore = createValueStore<Active | null>(active);
   onPick = useViewportPicking({ ...inputs, activeStore } as Parameters<typeof useViewportPicking>[0]).onPick;
   return null;
 }
 renderToStaticMarkup(createElement(Picker));const before=JSON.stringify(active.ctx.selection);
 for(const instance of ['missing','hidden']){pending=true;onPick({face:null,edge:{body:0,edge:0},point:null,instance},false);assert.equal(pending,false,instance);assert.equal(JSON.stringify(active.ctx.selection),before);}
 pending=true;onPick({face:null,edge:null,point:null},false);assert.equal(pending,false,'empty genuine click clears queued Apply');
 sectionRef.current={} as NonNullable<typeof sectionRef.current>;sectionFacePickRef.current=0;pending=true;onPick({face:{body:99,face:0},edge:null,point:null},false);assert.equal(pending,false,'armed section-plane picker cannot bypass family rejection');assert.equal(JSON.stringify(active.ctx.selection),before);
 work.resolve({ok:true});await reply;assert.equal(commits,0);assert.equal(active.cmd.build!(active.ctx,active.values).nodes.at(-1)?.kind,'fillet');
 const withoutRefs={...ctx.bodies[0],ref:undefined};assert.deepEqual(sourceFilletPick({...active,ctx:{...ctx,bodies:[withoutRefs]}},[withoutRefs],{face:{body:0,face:0},edge:{body:0,edge:0}}),{face:null,edge:null},'same key with absent refs cannot prove body identity');
});

test('the selected ellipse rim reports the same launch refusal for edge Fillet and Chamfer', () => {
  const profile = profileOf([ellipseShape({ center: [10, 5], rx: 50, ry: 20, angle: 30 })]);
  assert.ok('node' in profile);
  const doc = withNode(withNode(emptyDoc(), profile.node), { kind: 'extrude', sketch: 0, height: 10 });
  const result = evaluateDoc(doc, 0);
  assert.ok(result.ok);
  const edge = result.bodies[0].mesh.edges.find(e => e.names.some(name => name.includes('n1.top') && name.includes('n1.side[')));
  assert.ok(edge);
  const ctx: Ctx = { doc, bodies: result.bodies, selection: { edges: [{ body: 0, edge: edge.index }], faces: [], bodies: [] } };
  const refused = { ok: false, reason: ELLIPSE_SIDE_EDGE_REFUSAL };
  assert.deepEqual(FILLET_LAUNCHER.available(ctx), refused);
  for (const query of ['Fillet', 'Chamfer']) {
    const row = filletPaletteRows(paletteList(query, ctx), query, ctx).find(item => item.c.label === query);
    assert.deepEqual(row?.a, refused);
  }
  for (const query of ['Face fillet', 'Full round']) {
    const row = filletPaletteRows(paletteList(query, ctx), query, ctx).find(item => item.c.label === query);
    assert.deepEqual(row?.a, { ok: true });
  }
});


test('varying draft survives repeated Constant roundtrips while Constant builds only its shared radius', () => {
 const ctx=context();ctx.selection.edges=[{body:0,edge:0}];
 let current=newFilletActive('edge',ctx,{radius:1,endRadius:3,stationMode:'two-interior',stationAt:25,stationRadius:2,station2At:75,station2Radius:2.5});
 const original=current, before=JSON.stringify(ctx.doc);
 const options={current:()=>current,context:()=>ctx,retire:()=>{},clearApply:()=>{},select:()=>{},set:(a:Active)=>{current=a;}};
 for(let i=0;i<3;i++){
  replaceFillet(options,'edge','constant');
  assert.equal(current.values.endRadius,0);assert.equal(current.values.stationMode,'ends');
  const node=current.cmd.build!(current.ctx,current.values).nodes.at(-1)!;
  assert.equal(node.kind,'fillet');if(node.kind==='fillet'){assert.equal(node.radius,1);assert.equal(node.radii,undefined);}
  replaceFillet(options,'edge','varying');
  for(const key of ['endRadius','stationMode','stationAt','stationRadius','station2At','station2Radius'])assert.equal(current.values[key],original.values[key]);
 }
 assert.equal(JSON.stringify(ctx.doc),before);
 assert.equal(original.fillet?.varyingDraft,undefined);
 assert.equal(newFilletActive('edge',ctx).fillet?.varyingDraft,undefined);
 replaceFillet(options,'face');assert.equal(current.fillet?.varyingDraft,undefined);
});
test('raw invalid and zero varying entries are preserved, not silently normalized by mode changes', () => {
 const ctx=context();ctx.selection.edges=[{body:0,edge:0}];
 for(const endRadius of ['',0,-2,'not-a-number']){
  let current=newFilletActive('edge',ctx,{radius:1,endRadius:3});
  current.values={...current.values,endRadius,stationMode:'interior',stationAt:'',stationRadius:-1};
  const options={current:()=>current,context:()=>ctx,retire:()=>{},clearApply:()=>{},select:()=>{},set:(a:Active)=>{current=a;}};
  replaceFillet(options,'edge','constant');replaceFillet(options,'edge','varying');
  assert.equal(current.values.endRadius,endRadius);assert.equal(current.values.stationAt,'');assert.equal(current.values.stationRadius,-1);
 }
});
test('first Varying uses current shared radius; Constant edits do not overwrite remembered varying endpoints', () => {
 const ctx=context();let current=newFilletActive('edge',ctx,{radius:2});
 const options={current:()=>current,context:()=>ctx,retire:()=>{},clearApply:()=>{},select:()=>{},set:(a:Active)=>{current=a;}};
 replaceFillet(options,'edge','varying');assert.equal(current.values.endRadius,2);
 current.values={...current.values,endRadius:3};
 replaceFillet(options,'edge','constant');current.values={...current.values,radius:1};
 replaceFillet(options,'edge','varying');assert.equal(current.values.radius,1);assert.equal(current.values.endRadius,3);
});

test('split through-hole cut-cap faces with shared base name are disambiguated and accepted by Fillet (#1329)', () => {
 const boxCmd = commands.find(c => c.id === 'box')!;
 const holeCmd = commands.find(c => c.id === 'hole')!;
 const splitCmd = commands.find(c => c.id === 'split')!;
 const empty: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
 let doc = boxCmd.build!(empty, { ...boxCmd.defaults!(empty), w: 64, d: 32, h: 8 });
 let res = evaluateDoc(doc, 0);
 assert.ok(res.ok);
 const topIdx = res.bodies[0].mesh.faces.findIndex(f => f.name.endsWith('top'));
 const ctxHole: Ctx = { doc, bodies: res.bodies, selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] } };
 doc = holeCmd.build!(ctxHole, { ...holeCmd.defaults!(ctxHole), diameter: 8, depth: 8, through: true, x: 32, y: 16 });
 res = evaluateDoc(doc, 0);
 assert.ok(res.ok);
 const ctxSplit: Ctx = { doc, bodies: res.bodies, selection: { faces: [], edges: [], bodies: [0] } };
 doc = splitCmd.build!(ctxSplit, { ...splitCmd.defaults!(ctxSplit), axis: 'x', at: 32 });
 res = evaluateDoc(doc, 0);
 assert.ok(res.ok);
 assert.equal(res.bodies.length, 2);

 const splitBody = res.bodies[0];
 const cutFaces = splitBody.mesh.faces
  .map((f, i) => ({ i, f }))
  .filter(({ f }) => f.name.includes('.cut.'));
 assert.equal(cutFaces.length, 2, 'through-hole splits cut plane into 2 coplanar patches sharing base name');
 assert.equal(cutFaces[0].f.name, cutFaces[1].f.name);

 const filletCtx: Ctx = { doc, bodies: res.bodies, selection: { faces: [], edges: [], bodies: [] } };
 const active = newFilletActive('edge', filletCtx, { radius: 1 });
 for (const { i } of cutFaces) {
  const resolved = sourceFilletPick(active, res.bodies, { face: { body: 0, face: i }, edge: null });
  assert.deepEqual(resolved.face, { body: 0, face: i }, `cut-cap face ${i} must resolve unambiguously`);
  const nextSel = prepareFilletPick(active, res.bodies, { face: { body: 0, face: i }, edge: null }, false, () => {});
  assert.ok(nextSel, `prepareFilletPick must accept cut-cap face ${i}`);
  assert.deepEqual(nextSel!.faces, [{ body: 0, face: i }]);
  const built = active.cmd.build!({ ...active.ctx, selection: nextSel! }, active.values);
  const ev = evaluateDoc(built, 0);
  assert.ok(ev.ok, `fillet on cut-cap face ${i} must evaluate cleanly`);
 }
});

test('#1523 Section View active interior edge pick resolves to source body edge during Fillet editing', async () => {
 const { createStudioFilletPicking } = await import('../src/app/studioFilletPicking');
 const ctx = context();
 const edgeIdx = ctx.bodies[0].mesh.edges.findIndex(e => !e.boundary);
 assert.ok(edgeIdx >= 0);
 const active = newFilletActive('edge', { ...ctx, selection: { faces: [], edges: [], bodies: [] } }, { radius: 1 });
 let selected: Selection | null = null;
 let noticed: unknown = null;
 // Simulate Section View showing a split/sectioned body whose key differs from ctx.bodies[0].key
 const sectionedBody = { ...ctx.bodies[0], key: 'section_cut_body_0' };
 const picking = createStudioFilletPicking({
  doc: ctx.doc,
  evaluated: ctx.doc,
  context: ctx,
  sourceIsCurrent: () => true,
  ownsEvaluatedSource: () => true,
  shownBodies: () => [sectionedBody],
  current: () => active,
  retire: () => {},
  clearApply: () => {},
  set: () => {},
  select: s => { selected = s; },
  notice: err => { noticed = err; },
  setRequest: () => {},
 });

 // Without sourceResolved (raw section mesh hit), pickFillet rejects the mismatched key
 picking.pickFillet({ face: null, edge: { body: 0, edge: edgeIdx } }, false);
 assert.ok(noticed, 'Raw unmapped section mesh hit should be rejected');
 assert.equal(selected, null);

 // With sourceResolved: true (mapped by sectionPickRef from retained original B-Rep edge), pickFillet succeeds cleanly!
 noticed = null;
 picking.pickFillet({ face: null, edge: { body: 0, edge: edgeIdx }, sourceResolved: true }, false);
 assert.equal(noticed, null, 'Retained original B-Rep edge resolved from Section View must not trigger pickFailure');
 assert.ok(selected && (selected as Selection).edges.length > 0, 'Fillet selection must include the picked interior edge');
});

test('Section View resolves curved & section-trimmed internal B-Rep edges while rejecting section cap edges (#1556)', async () => {
  const { resolveSectionSourceEdge } = await import('../src/viewport/sectionEdgePick');
  const { commandFieldLabel } = await import('../src/app/commandFieldLabel');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  const sourceMesh = {
    faces: [
      { index: 0, id: 'f0', name: 'n1.top', kind: 'plane', normal: [0, 0, 1], centroid: [0, 0, 50], area: 1000 },
      { index: 1, id: 'f1', name: 'n3.bore', kind: 'curved', normal: [1, 0, 0], centroid: [12, 0, 25], area: 800 },
    ],
    edges: [
      {
        index: 0,
        names: ['n1.top|n3.bore'],
        faces: [0, 1],
        a: [12, 0, 50],
        b: [12, 0, 50],
        points: [12, 0, 50, 0, 12, 50, -12, 0, 50, 0, -12, 50],
        nativeLine: false,
      },
    ],
  } as unknown as Parameters<typeof resolveSectionSourceEdge>[0];

  // Sectioned mesh has the bore edge clipped at Y=0 plus a synthesized cap face/edge
  const shownMesh = {
    faces: [
      { index: 0, id: 'f0', name: 'n1.top', kind: 'plane', normal: [0, 0, 1], centroid: [0, -20, 50], area: 500 },
      { index: 1, id: 'f1', name: 'n3.bore', kind: 'curved', normal: [1, 0, 0], centroid: [12, -5, 25], area: 400 },
      { index: 2, id: 'section-cap', name: 'n9.cut', kind: 'plane', normal: [0, 1, 0], centroid: [0, 0, 25], area: 900 },
    ],
    edges: [
      {
        index: 0,
        names: ['n1.top|n3.bore'],
        faces: [0, 1],
        a: [12, 0, 50],
        b: [-12, 0, 50],
        points: [12, 0, 50, 0, -12, 50, -12, 0, 50],
        nativeLine: false,
      },
      {
        index: 1,
        names: ['n9.cut|n3.bore'],
        faces: [1, 2],
        a: [12, 0, 0],
        b: [12, 0, 50],
        nativeLine: true,
      },
    ],
  } as unknown as Parameters<typeof resolveSectionSourceEdge>[1];

  const boreRes = resolveSectionSourceEdge(sourceMesh, shownMesh, 0, 5);
  assert.deepEqual(boreRes, { edge: 0, cap: false }, 'Curved internal bore edge clipped by Section View must resolve to source edge 0');

  const capRes = resolveSectionSourceEdge(sourceMesh, shownMesh, 1, 5);
  assert.deepEqual(capRes, { edge: null, cap: true }, 'Section cap edge must be flagged as cap and never selected');

  // Variable fillet 'Start radius' localized via JSON i18n
  assert.equal(commandFieldLabel('fillet', { type: 'edge', radiusMode: 'varying' }, 'radius', 'Radius', 'ko'), '시작 반지름');
  assert.equal(commandFieldLabel('fillet', { type: 'edge', radiusMode: 'varying' }, 'radius', 'Radius', 'en'), 'Start radius');

  // Deleting a multi-node subtracted solid body reports the terminal Subtract feature, not the first root sketch
  const beforeDoc = {
    format: 'barocss-cad-model' as const,
    schema: 4 as const,
    units: 'mm' as const,
    parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch' as const, profile: 'rectangle' as const, min: [-40, -45] as [number, number], max: [40, 45] as [number, number] },
      { id: 'n1', kind: 'extrude' as const, sketch: 0, height: 50 },
      { id: 'n2', kind: 'sketch' as const, profile: 'circle' as const, center: [0, 0] as [number, number], radius: 12 },
      { id: 'n3', kind: 'extrude' as const, sketch: 2, height: 90 },
      { id: 'n4', kind: 'difference' as const, target: { node: 1, side: 'solid' as const }, tool: { node: 3, side: 'solid' as const } },
    ],
  };
  const afterDoc = { ...beforeDoc, nodes: [] };
  const koLabel = describeHistoryAction(beforeDoc, afterDoc, 'ko');
  assert.ok(!koLabel.includes('직사각형'), `Undo toast must not mislabel deleted subtracted solid as root sketch: got "${koLabel}"`);
  assert.ok(koLabel.includes('차집합') || koLabel.includes('Subtract'), `Undo toast should name the deleted Subtract solid: got "${koLabel}"`);
});

test('#1759 rail-revolve smart order, multi-step curved section edge pick, full-round safeMax suppression & KO labels', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { resolveDefaultRailRevolveOrder } = await import('../src/app/useStudioCommandEntry.ts');
  const { resolveSectionSourceEdge } = await import('../src/viewport/sectionEdgePick.ts');
  const { translateNodeChoiceLabel, translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n.ts');
  const { translateNodeEditorFieldLabel } = await import('../src/i18n/sketchFeatureUxI18n.ts');

  // Closed circle/loop rail (index 0) + open curve profile (index 1) defaults to order='ba' (open profile around closed rail).
  const railDoc = {
    parameters: {},
    nodes: [
      { kind: 'sketch' as const, profile: 'circle' as const, center: [0, 0] as [number, number], radius: 25 },
      { kind: 'sketch' as const, profile: 'polygon' as const, closed: false, points: [[10, 0], [15, 20], [10, 40]] as [number, number][] },
    ],
  };
  assert.equal(resolveDefaultRailRevolveOrder(railDoc, [0, 1]), 'ba');
  assert.equal(resolveDefaultRailRevolveOrder(railDoc, [1, 0]), 'ab');

  // Section-trimmed curved multi-step boolean intersection edge disambiguates cleanly even when midpoint shifts > 0.32 mm.
  const mkFace = (name: string, kind: 'planar' | 'curved') => ({ id: name, name, kind, tris: [] as number[] });
  const sourceMesh = {
    bounds: { min: [-20, -20, 0] as [number, number, number], max: [20, 20, 40] as [number, number, number] },
    faces: [mkFace('fA', 'curved'), mkFace('fB', 'curved')],
    edges: [
      { index: 0, a: [0, 0, 0] as [number, number, number], b: [0, 0, 40] as [number, number, number], names: ['n2|n3'], faces: [0, 1] },
      { index: 1, a: [20, 0, 0] as [number, number, number], b: [20, 0, 40] as [number, number, number], names: ['n2|n3'], faces: [0, 1] },
    ],
  };
  const shownMesh = {
    ...sourceMesh,
    edges: [
      // Chord midpoint shifted by 2.5 mm from straight candidate segment due to curved trimming, but closer to edge 0 than edge 1.
      { index: 0, a: [0, 2.5, 5] as [number, number, number], b: [0, 2.5, 35] as [number, number, number], names: ['n2|n3'], faces: [0, 1] },
    ],
  };
  const picked = resolveSectionSourceEdge(sourceMesh as never, shownMesh as never, 0, 10);
  assert.deepEqual(picked, { edge: 0, cap: false });

  // FeatureFailureNotice suppresses safeMax on full-round orientation errors.
  const noticeSrc = readFileSync(resolve('src/ui/FeatureFailureNotice.tsx'), 'utf8');
  assert.match(noticeSrc, /suppressFullRoundOrientationMetrics/);

  // KO localization coverage for full-round, rail-revolve, and band-surface.
  assert.equal(translateNoticeText('ko', 'A full round takes flat top faces, facing up (+Z).'), '완전 라운드 필렛은 위쪽(+Z)을 향하는 평평한 윗면에서만 적용할 수 있습니다.');
  assert.equal(translateNodeChoiceLabel('ko', 'Longer side'), '긴 쪽 변');
  assert.equal(translateNodeChoiceLabel('ko', 'Radial proportional'), '반경 비례');
  assert.equal(translateNodeChoiceLabel('ko', 'Solid body'), '솔리드 바디');
  assert.equal(translateNodeChoiceLabel('ko', 'Sheet surface'), '시트 곡면');
  assert.equal(translateNodeEditorFieldLabel('Along', 'ko'), '방향');
  assert.equal(translateNodeEditorFieldLabel('Profile along rail', 'ko'), '레일 기준 프로파일');
  assert.equal(translateNodeEditorFieldLabel('Re-pick', 'ko'), '다시 선택');
  assert.match(translateNoticeText('ko', 'Pick the edges of the first chain (or a face for all its edges).'), /첫 번째 체인/);
  assert.match(translateNoticeText('ko', 'Edit Band surface'), /밴드 곡면 편집/);
});
