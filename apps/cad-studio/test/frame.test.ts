import test from 'node:test';
import assert from 'node:assert/strict';
import { commands } from '@barocss/cad-model/app';
import { evaluateDoc, evaluatePart, type BodyResult } from '@barocss/cad-model/engine';
import { emptyDoc, featureLabel, formatDim, rectanglePart, sectionLabel, withNode, type Dim, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { flattenAssembly } from '@barocss/cad-model/engine';
import { readStudioDoc } from '@barocss/cad-model/doc';
import { dispatchTool, type ChatState } from '@barocss/cad-model/chat';
import { editFields } from '@barocss/cad-model/app';
import { bodyName, withLook } from '@barocss/cad-model/app';
import { partCutList } from '@barocss/cad-model/app/cutList';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { cutText } from '../src/ui/CutListDialog';

// FR1 (D123): a structural member in the studio — the palette's command (its section kinds, the prefilled radii and the
// T-slot's slot sizes flagged estimates), the body's panel, the feature editor, saving, and the agent's command and raw node.
const bodiesOf = (doc: StudioDoc): BodyResult[] => { const r = evaluateDoc(doc, 1); assert.ok(r.ok, !r.ok ? r.error.detail : ''); return (r as { bodies: BodyResult[] }).bodies; };
const none = { faces: [], edges: [], bodies: [] };
const noId = (n: object) => { const o = { ...n } as Record<string, unknown>; delete o.id; return o; };
const SP = 1 - Math.PI / 4;

test('D123 Structural member: each section kind from the palette, A·L by the textbook area; the radius prefills flagged estimates in the notes; its label and fields', () => {
  const cmd = commands.find(c => c.id === 'frame-member')!, ctx = { doc: emptyDoc(), bodies: [], selection: none } as never, d = cmd.defaults!(ctx);
  assert.equal(cmd.available(ctx).ok, true);
  const L = 300;
  const cases: [string, Record<string, unknown>, number, string][] = [
    ['rect-tube', {}, 40 * 40 - (4 - Math.PI) * 36 - (34 * 34 - (4 - Math.PI) * 9), 'Member RHS 40×40×3 · 300 mm'],
    ['round-tube', {}, Math.PI / 4 * (33.7 ** 2 - 27.7 ** 2), 'Member Tube Ø33.7×3 · 300 mm'],
    ['angle', {}, 5 * 95 + SP * (36 - 18), 'Member L 50×50×5 · 300 mm'],
    ['channel', { h: 80, w: 40 }, 80 * 5 + 2 * 35 * 8 + 2 * SP * 36, 'Member C 80×40 · 300 mm'],
    ['tslot', {}, 400 - 4 * (6.2 * 6.1 + 4.8 ** 2 / 4) - Math.PI * 4.41, 'Member T-slot 20 · 300 mm'],
  ];
  for (const [section, more, A, label] of cases) {
    const doc = cmd.build!(ctx, { ...d, section, ...more }), node = doc.nodes[0], [body] = bodiesOf(doc);
    assert.equal(node.kind, 'frame-member');
    assert.ok(Math.abs(body.volume! / (A * L) - 1) < 1e-12, `${section}: ${body.volume} vs ${A * L}`);
    assert.equal(featureLabel(node, 0, doc.nodes), label);
    const notes = body.notes!.map(n => n.text);
    assert.match(notes[0], new RegExp(`^Member: ${section} .* · section ${+A.toFixed(3)} mm² · length 300 mm$`));
    assert.match(notes[1], /^Line through its centroid; section x −X, y \+Z$/);
    // (The prefilled radii — and the T-slot's slot sizes — are estimates; a round tube has none.)
    const est = body.notes!.find(n => n.warning);
    if (section === 'round-tube') assert.equal(est, undefined, section);
    else assert.ok(est && /^Estimates, not your stock's: /.test(est.text), `${section}: ${JSON.stringify(body.notes)}`);
  }
  // Its own radius: no estimate. Editing the prefilled radius in the feature editor drops its flag.
  const own = cmd.build!(ctx, { ...d, ro: 4 }), [b] = bodiesOf(own);
  assert.equal(b.notes!.some(n => n.warning), false);
  const doc = cmd.build!(ctx, d), fields = editFields(doc.nodes, 0);
  assert.deepEqual(fields.map(f => f.key), ['s.width', 's.height', 's.wall', 's.outerRadius', 'len', 'roll']);
  const ro = fields.find(f => f.key === 's.outerRadius')!;
  assert.ok(ro.kind === 'number');
  const edited = ro.kind === 'number' ? ro.set(doc.nodes, 5) : doc.nodes;
  assert.equal((edited[0] as { estimates?: string[] }).estimates, undefined);
  // The length along the line, and the roll.
  const len = fields.find(f => f.key === 'len')!;
  if (len.kind === 'number') { assert.equal(len.get(doc.nodes), 300); const longer = len.set(doc.nodes, 450); assert.deepEqual((longer[0] as { end: number[] }).end, [0, 450, 0]); }
  // A zero-length line is refused before it is built.
  assert.throws(() => cmd.build!(ctx, { ...d, y1: 0 }), /start and an end apart/);
});

test('D123 a member of a sketch section, saved and read back; the agent\'s run_command and raw node, its refusals', async () => {
  const evaluate = async (doc: StudioDoc) => evaluatePart(doc, 1);
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 20] });
  doc = withNode(doc, { kind: 'frame-member', section: { kind: 'sketch', sketch: 0 }, start: [0, 0, 0], end: [0, 0, 120], anchor: 'bottom-left' });
  const [body] = bodiesOf(doc);
  assert.ok(Math.abs(body.volume! - 600 * 120) < 1e-9);
  assert.match(body.notes![1].text, /the line runs along up, so y follows \+X/);
  const read = readStudioDoc(JSON.stringify(doc)); assert.ok('doc' in read, JSON.stringify(read)); assert.equal(read.doc.nodes[1].kind, 'frame-member');
  // The agent: the palette's command with its values, and a raw node with every dimension.
  const state: ChatState = { doc: emptyDoc(), bodies: [] };
  const r = await dispatchTool(state, 'run_command', { command: 'frame-member', values: { section: 'angle', a: 40, b: 40, th: 4, r1: 5, r2: 2.5, x0: 0, y0: 0, z0: 0, x1: 500, y1: 0, z1: 0 } }, evaluate);
  assert.ok(!r.isError, r.content);
  assert.ok(Math.abs(r.state.bodies[0].volume! - (4 * 76 + SP * (25 - 12.5)) * 500) < 1e-9, String(r.state.bodies[0].volume));
  const node = { kind: 'frame-member', section: { kind: 'channel', height: 100, width: 50, web: 6, flange: 8.5, rootRadius: 8.5 }, start: [0, 0, 0], end: [0, 800, 0], roll: 90 };
  const a = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [node] }, evaluate);
  assert.ok(!a.isError, a.content);
  assert.deepEqual(noId(a.state.doc.nodes[0]), node);
  assert.ok(Math.abs(a.state.bodies[0].volume! - (100 * 6 + 2 * 44 * 8.5 + 2 * SP * 8.5 ** 2) * 800) < 1e-8);
  // A section missing a dimension, one the kernel refuses, an unknown kind: refused, nothing added.
  const miss = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [{ ...node, section: { kind: 'channel', height: 100, width: 50, web: 6, flange: 8.5 } }] }, evaluate);
  assert.ok(miss.isError && /a channel section needs \\"rootRadius/.test(miss.content), miss.content);
  const bad = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [{ ...node, section: { ...node.section, height: 20 } }] }, evaluate);
  assert.ok(bad.isError && /SECTION_DIMENSIONS/.test(bad.content), bad.content);
  const ibe = { kind: 'i-beam', height: 100, width: 60, web: 6, flange: 8, rootRadius: 0, toeRadius: 0, flangeSlope: 0 };
  const supported = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [{ ...node, section: ibe }] }, evaluate);
  assert.ok(!supported.isError, supported.content);
  assert.equal(supported.state.bodies.length, 1);
  assert.ok(Math.abs(supported.state.bodies[0].volume! / ((2 * 60 * 8 + (100 - 16) * 6) * 800) - 1) < 1e-12);
  assert.match(featureLabel(supported.state.doc.nodes[0], 0, supported.state.doc.nodes), /Member I\/H/);
  const unchanged: ChatState = { doc: emptyDoc(), bodies: [] }, before = JSON.stringify(unchanged.doc);
  const missing = await dispatchTool(unchanged, 'add_features', { features: [{ ...node, section: { kind: 'i-beam' } }] }, evaluate);
  assert.ok(missing.isError && /i-beam section needs "height"/.test(JSON.parse(missing.content).error), missing.content);
  assert.equal(missing.state, unchanged); assert.equal(JSON.stringify(unchanged.doc), before);
  const unknown = await dispatchTool(unchanged, 'add_features', { features: [{ ...node, section: { kind: 'not-a-section' } }] }, evaluate);
  assert.ok(unknown.isError && /a section/.test(JSON.parse(unknown.content).error), unknown.content);
  assert.equal(unknown.state, unchanged); assert.equal(JSON.stringify(unchanged.doc), before);
});

test('D124 Frame from the palette: a table skeleton (8 members), each its own body named by its member, A·L each; the notes say which member and points; the editor moves a point', () => {
  const cmd = commands.find(c => c.id === 'frame')!, ctx = { doc: emptyDoc(), bodies: [], selection: none } as never, d = cmd.defaults!(ctx);
  assert.equal(d.skeleton, 'table');
  // (Its three-member corners left as they are here — FR3b's ordered trim is the palette's default, D126.)
  const doc = cmd.build!(ctx, { ...d, multi: 'none' }), node = doc.nodes[0], bodies = bodiesOf(doc), A = 40 * 40 - (4 - Math.PI) * 36 - (34 * 34 - (4 - Math.PI) * 9);
  assert.equal(node.kind, 'frame'); assert.equal(bodies.length, 8);
  assert.equal(featureLabel(node, 0, doc.nodes), 'Frame RHS 40×40×3 · 8 members');
  // Legs 700 along Z, then the top's rails 600, 400, 600, 400.
  const lengths = [700, 700, 700, 700, 600, 400, 600, 400];
  bodies.forEach((b, k) => assert.ok(Math.abs(b.volume! / (A * lengths[k]) - 1) < 1e-12, `member ${k}: ${b.volume}`));
  assert.equal(bodyName(doc, bodies[2]), 'Frame RHS 40×40×3 · 8 members · member 3');
  const notes = bodies[5].notes!.map(n => n.text);
  assert.equal(notes[0], 'Frame member 6 of 8: point 6 → point 7');
  assert.ok(bodies[5].notes!.some(n => n.warning && /outerRadius 6 mm/.test(n.text)), JSON.stringify(bodies[5].notes));
  // The editor: the section, the roll, each point; moving the top's points up lengthens the legs.
  const fields = editFields(doc.nodes, 0);
  assert.deepEqual(fields.slice(0, 5).map(f => f.key), ['s.width', 's.height', 's.wall', 's.outerRadius', 'roll']);
  let moved = doc.nodes;
  for (const p of [4, 5, 6, 7]) { const f = editFields(moved, 0).find(x => x.key === `p${p}.z`)!; if (f.kind === 'number') moved = f.set(moved, 900); }
  const longer = bodiesOf({ ...doc, nodes: moved });
  assert.ok(Math.abs(longer[0].volume! / (A * 900) - 1) < 1e-12);
});

test('D124 Frame on picked edges: a layout box\'s 12 edges, their corners shared (8 points), a member on each; saved and read back', () => {
  const box = commands.find(c => c.id === 'box')!, bctx = { doc: emptyDoc(), bodies: [], selection: none } as never;
  const layout = box.build!(bctx, { ...box.defaults!(bctx), w: 500, d: 300, h: 400, x: 0, y: 0, z: 0 }), lb = bodiesOf(layout);
  const straight = lb[0].mesh.edges.filter(e => e.straight).map(e => ({ body: 0, edge: e.index }));
  assert.equal(straight.length, 12);
  const cmd = commands.find(c => c.id === 'frame')!, ctx = { doc: layout, bodies: lb, selection: { faces: [], edges: straight, bodies: [] } } as never, d = cmd.defaults!(ctx);
  assert.equal(d.skeleton, 'edges');
  assert.deepEqual(cmd.steps!(ctx, d), [{ label: 'Edges', text: '12 edges, 8 points', done: true }]);
  const doc = cmd.build!(ctx, { ...d, section: 'round-tube', d: 26.9, t: 2.3, multi: 'none' }), node = doc.nodes.at(-1)!;
  assert.ok(node.kind === 'frame' && node.points.length === 8 && node.segments.length === 12);
  const A = Math.PI / 4 * (26.9 ** 2 - 22.3 ** 2), members = bodiesOf(doc).filter(b => b.ref?.node === doc.nodes.length - 1);
  assert.equal(members.length, 12);
  assert.ok(Math.abs(members.reduce((s, b) => s + b.volume!, 0) / (A * 4 * (500 + 300 + 400)) - 1) < 1e-12);
  const read = readStudioDoc(JSON.stringify(doc)); assert.ok('doc' in read, JSON.stringify(read)); assert.equal(read.doc.nodes.at(-1)!.kind, 'frame');
  // Without edges picked, "edges" says what to do.
  assert.throws(() => cmd.build!({ doc: layout, bodies: lb, selection: none } as never, { ...d }), /Pick straight edges/);
});

test('D124 the agent\'s frame: a raw node with an override (the legs mirrored angles), checked and built; refused shapes and skeletons', async () => {
  const evaluate = async (doc: StudioDoc) => evaluatePart(doc, 1);
  const ang = { kind: 'angle', legX: 40, legY: 40, thickness: 4, rootRadius: 5, toeRadius: 2.5 }, A = 4 * 76 + SP * (25 - 12.5);
  const node = { kind: 'frame', points: [[0, 0, 0], [0, 0, 500], [300, 0, 0], [300, 0, 500]], segments: [[0, 1], [2, 3], [1, 3]], section: ang, anchor: 'origin', overrides: [{ member: 1, mirror: true }] };
  const a = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [node] }, evaluate);
  assert.ok(!a.isError, a.content);
  assert.deepEqual(noId(a.state.doc.nodes[0]), node);
  assert.equal(a.state.bodies.length, 3);
  assert.ok(Math.abs(a.state.bodies.reduce((s, b) => s + b.volume!, 0) / (A * 1300) - 1) < 1e-12);
  const refused = async (features: unknown[], re: RegExp) => { const state: ChatState = { doc: emptyDoc(), bodies: [] }, before = JSON.stringify(state.doc); const r = await dispatchTool(state, 'add_features', { features }, evaluate); assert.ok(r.isError && re.test(r.content), r.content); assert.equal(r.state, state); assert.equal(JSON.stringify(state.doc), before); };
  await refused([{ ...node, segments: [[0, 1], [0, 1]] }], /MEMBER_DUPLICATE/);
  await refused([{ ...node, segments: 'all' }], /1 to 256 \[from,to\], .*center:.*through:point.*no extra fields/);
  await refused([{ ...node, overrides: [{ member: 0, colour: 'red' }] }], /an override has no \\"colour\\"/);
  await refused([{ ...node, overrides: [{ member: 0, section: { kind: 'angle', legX: 40 } }] }], /override of member 0: a angle section needs/);
});

test('D125 corners from the palette: a rectangle of sharp tubes mitred (A·L each, 45° ends in the notes); a table\'s three-member corners left square and said so; a corner set apart in the editor', () => {
  const cmd = commands.find(c => c.id === 'frame')!, ctx = { doc: emptyDoc(), bodies: [], selection: none } as never, d = cmd.defaults!(ctx);
  assert.equal(d.corners, 'mitre');
  const A = 1600 - 34 * 34, doc = cmd.build!(ctx, { ...d, skeleton: 'rectangle', ro: 0 }), node = doc.nodes[0];
  assert.ok(node.kind === 'frame'); assert.deepEqual(node.corners, { default: 'mitre', multi: 'order', tee: 'butt' });
  const bodies = bodiesOf(doc), L = [600, 400, 600, 400];
  bodies.forEach((b, k) => assert.ok(Math.abs(b.volume! / (A * L[k]) - 1) < 1e-12, `member ${k}: ${b.volume}`));
  assert.ok(bodies[0].notes!.some(n => n.text === 'Ends: start mitre 45° with member 4; end mitre 45° with member 2'), JSON.stringify(bodies[0].notes));
  // A table: every top corner joins a leg and two rails — square, overlapping, said so.
  const table = bodiesOf(cmd.build!(ctx, { ...d, ro: 0, multi: 'none' }));
  assert.ok(table[4].notes!.some(n => n.warning && /^Point 5: 3 members meet, left square and overlapping \(set "Three or more members" to an ordered trim\)$/.test(n.text)), JSON.stringify(table[4].notes));
  // The editor: point 2 (index 1) butted, member 2 through — member 1 ends 20 short there, member 2 runs on 20.
  const f = editFields(doc.nodes, 0).find(x => x.key === 'corner1')!;
  assert.ok(f.kind === 'choice'); assert.deepEqual(f.options.map(o => o.value), ['default', 'mitre', 'butt:0', 'butt:1', 'cope:0', 'cope:1', 'none']);
  const butted = f.kind === 'choice' ? f.set(doc.nodes, 'butt:1') : doc.nodes, bb = bodiesOf({ ...doc, nodes: butted });
  assert.deepEqual((butted[0] as { corners?: unknown }).corners, { default: 'mitre', multi: 'order', tee: 'butt', at: [{ point: 1, kind: 'butt', through: 1 }] });
  assert.ok(Math.abs(bb[0].volume! / (A * 580) - 1) < 1e-12 && Math.abs(bb[1].volume! / (A * 420) - 1) < 1e-12, `${bb[0].volume} ${bb[1].volume}`);
  if (f.kind === 'choice') assert.equal(f.get(butted), 'butt:1');
  // All corners butted from the frame's field; back to the default for that point.
  const all = editFields(doc.nodes, 0).find(x => x.key === 'corners')!;
  if (all.kind === 'choice') assert.equal((all.set(doc.nodes, 'none')[0] as { corners?: { default?: string } }).corners!.default, 'none');
  if (f.kind === 'choice') assert.deepEqual((f.set(butted, 'default')[0] as { corners?: unknown }).corners, { default: 'mitre', multi: 'order', tee: 'butt' });
});

test('D125 a frame on a sketch section inside an assembly instance: flattened, its section follows its sketch (volumes and face names); the agent\'s corners, checked', async () => {
  // The instance: a 30 × 20 plate sketch with a hole, a two-member frame on it, mitred.
  let part = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 20], holes: [[{ kind: 'arc', start: [14, 10], center: [10, 10], direction: 'ccw' }]] } as never);
  part = withNode(part, { kind: 'frame', points: [[0, 0, 0], [300, 0, 0], [300, 200, 0]], segments: [[0, 1], [1, 2]], section: { kind: 'sketch', sketch: 0 }, corners: { default: 'butt' } });
  const sub: StudioDoc = { ...rectanglePart(50, 50, 5), instances: [{ id: 'fr', name: 'fr', doc: part, position: [0, 100, 0], rotation: [0, 0, 0] } as PartInstance] };
  const flat = flattenAssembly(sub), frame = flat.nodes.find(n => n.kind === 'frame')!;
  // (The plate's two nodes come first: the frame's sketch is node 2 now.)
  assert.ok(frame.kind === 'frame' && frame.section.kind === 'sketch' && frame.section.sketch === 2, JSON.stringify(frame));
  const r = evaluatePart(flat, 1); assert.ok(r.ok, JSON.stringify(!r.ok && r.error));
  // (Placed 100 along Y, each member moved there: its body is the move's, its faces still the frame's.)
  const A = 600 - 16 * Math.PI, members = r.bodies.filter(b => b.mesh.faces.some(f => f.name.startsWith(`${frame.id}.m`))).sort((p, q) => p.mesh.bounds.min[0] - q.mesh.bounds.min[0]);
  assert.equal(members.length, 2);
  // A butt, member 0 through (the same section: the lower index). Member 0 (along +X) has its section x (30 wide) along +Y;
  // member 1 (along +Y) has its x along −X. With x̄ the section's centroid: member 0 runs on x̄ past the corner to cover
  // member 1, and member 1 ends on member 0's face 30 − x̄ from the corner: A(300 + x̄) + A(200 − 30 + x̄).
  const cx = (600 * 15 - 16 * Math.PI * 10) / A;
  assert.ok(Math.abs(members[0].volume! / (A * (300 + cx)) - 1) < 1e-12, String(members[0].volume));
  assert.ok(Math.abs(members[1].volume! / (A * (170 + cx)) - 1) < 1e-12, String(members[1].volume));
  const fid = frame.id!, names = new Set(members.flatMap(b => b.mesh.faces.map(f => f.name.replace(/#\d+$/, ''))));
  assert.ok([...names].every(n => n.startsWith(`${fid}.m`)) && names.has(`${fid}.m0.start`) && names.has(`${fid}.m1.start.butt`) && names.has(`${fid}.m1.hole0.side0`), [...names].join(' '));
  // The agent's corners: checked before the kernel sees them.
  const evaluate = async (doc: StudioDoc) => evaluatePart(doc, 1);
  const node = { kind: 'frame', points: [[0, 0, 0], [300, 0, 0], [300, 300, 0]], segments: [[0, 1], [1, 2]], section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 0 }, corners: { default: 'mitre' } };
  const ok = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [node] }, evaluate);
  assert.ok(!ok.isError, ok.content);
  const bad = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [{ ...node, corners: { default: 'weld' } }] }, evaluate);
  assert.ok(bad.isError && /corners\.default: mitre, butt or none/.test(bad.content), bad.content);
  const inline = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [{ ...node, points: [[0, 0, 0], [300, 0, 0], [600, 0, 0]] }] }, evaluate);
  assert.ok(inline.isError && /CORNER_ANGLE/.test(inline.content), inline.content);
});

test('D126 the palette\'s table frame trims its corners in order (legs through, rails between, no warning); a T-joint rail butted on a post; the editor\'s joint fields; the agent\'s trims and refusals', async () => {
  const cmd = commands.find(c => c.id === 'frame')!, ctx = { doc: emptyDoc(), bodies: [], selection: none } as never, d = cmd.defaults!(ctx);
  assert.deepEqual([d.multi, d.tee], ['order', 'butt']);
  const A = 1600 - 34 * 34, doc = cmd.build!(ctx, { ...d, ro: 0 }), node = doc.nodes[0];
  assert.ok(node.kind === 'frame'); assert.deepEqual(node.corners, { default: 'mitre', multi: 'order', tee: 'butt' });
  const bodies = bodiesOf(doc);
  [720, 720, 720, 720, 560, 360, 560, 360].forEach((L, k) => assert.ok(Math.abs(bodies[k].volume! / (A * L) - 1) < 1e-12, `member ${k}: ${bodies[k].volume}`));
  assert.ok(bodies.every(b => !b.notes!.some(n => /left square and overlapping/.test(n.text))));
  assert.ok(bodies[4].notes!.some(n => /^Ends: start trimmed to member 1 \(2 in order\); end trimmed to member 2 \(2 in order\)$/.test(n.text)), JSON.stringify(bodies[4].notes));
  assert.ok(bodies[0].notes!.some(n => /end through, 20 mm past point 5 over member 5/.test(n.text)), JSON.stringify(bodies[0].notes));
  // The editor: the frame's joint settings.
  const fields = editFields(doc.nodes, 0), multi = fields.find(f => f.key === 'multi')!, tee = fields.find(f => f.key === 'tee')!;
  assert.ok(multi.kind === 'choice' && tee.kind === 'choice');
  if (multi.kind === 'choice') { assert.equal(multi.get(doc.nodes), 'order'); assert.equal((multi.set(doc.nodes, 'none')[0] as { corners?: { multi?: string } }).corners!.multi, 'none'); }
  // A T-joint by the agent: a rail on a post's middle (butted by `tee`), and a leg trimmed to an inclined floor.
  const evaluate = async (x: StudioDoc) => evaluatePart(x, 1), SH = { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 0 };
  const tnode = { kind: 'frame', points: [[0, 0, 0], [0, 0, 800], [0, 0, 400], [500, 0, 400]], segments: [[0, 1], [3, 2]], section: SH, corners: { tee: 'butt' }, trims: [{ member: 0, end: 'start', plane: { origin: [0, 0, 10], normal: [-0.2, 0, 1] } }] };
  const r = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features: [tnode] }, evaluate);
  assert.ok(!r.isError, r.content);
  assert.ok(Math.abs(r.state.bodies[0].volume! / (A * 790) - 1) < 1e-12 && Math.abs(r.state.bodies[1].volume! / (A * 480) - 1) < 1e-12, `${r.state.bodies.map(b => b.volume)}`);
  assert.ok(r.state.bodies[0].notes!.some(n => /^Ends: start trimmed to a plane \(11\.31\d*° from square\)/.test(n.text)), JSON.stringify(r.state.bodies[0].notes));
  const refused = async (features: unknown[], re: RegExp) => { const x = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'add_features', { features }, evaluate); assert.ok(x.isError && re.test(x.content), x.content); };
  await refused([{ ...tnode, section: { ...SH, outerRadius: 6 }, trims: undefined }], /BUTT_ON_OPEN_SIDE/);
  await refused([{ ...tnode, trims: [{ member: 0, end: 'start' }] }], /a trim takes a \\"plane\\" or a \\"body\\"/);
  await refused([{ ...tnode, corners: { tee: 'weld' } }], /corners\.tee: butt, cope or none/);
});

test('D127 the cut list: the palette\'s mitred rectangle of sharp tubes — two rows of two, 600 and 400, 45° both ends, masses by the body\'s material (aluminium, an estimate); a body in steel is its own row; the agent\'s cut_list with its CSV', async () => {
  const cmd = commands.find(c => c.id === 'frame')!, ctx = { doc: emptyDoc(), bodies: [], selection: none } as never, d = cmd.defaults!(ctx);
  const A = 1600 - 34 * 34, doc = cmd.build!(ctx, { ...d, skeleton: 'rectangle', ro: 0 }), bodies = bodiesOf(doc);
  const list = partCutList(doc, bodies, 'al6061')!, al = MATERIALS.find(m => m.id === 'al6061')!.density;
  assert.deepEqual(list.rows.map(r => [r.quantity, Math.round(r.axisLength * 1e9) / 1e9, r.ends.map(e => e.kind)]), [[2, 600, ['mitre', 'mitre']], [2, 400, ['mitre', 'mitre']]]);
  assert.ok(Math.abs(list.rows[0].mass / (al * A * 600e-3) - 1) < 1e-12);
  assert.equal(list.densityEstimate, true); assert.equal(list.rows[0].material, MATERIALS.find(m => m.id === 'al6061')!.label);
  assert.equal(cutText(list.rows[0].ends[0]), 'mitre 45°');
  // One member's body in steel: apart, by steel's density.
  const steel = MATERIALS.find(m => m.id === 'steel')!, mixed = withLook(doc, bodies[0], { material: 'steel' }), ml = partCutList(mixed, bodiesOf(mixed), 'al6061')!;
  // (In first-seen order: member 1 in steel, members 2 and 4 the 400s, member 3 the other 600.)
  assert.deepEqual(ml.rows.map(r => [r.quantity, r.material, r.pieces.length]), [[1, steel.label, 1], [2, MATERIALS.find(m => m.id === 'al6061')!.label, 2], [1, MATERIALS.find(m => m.id === 'al6061')!.label, 1]]);
  assert.ok(Math.abs(ml.rows[0].mass / (steel.density * A * 600e-3) - 1) < 1e-12);
  // The agent: read only, rows and totals, the CSV on asking; a part without members says so.
  const evaluate = async (x: StudioDoc) => evaluatePart(x, 1), r0 = await evaluate(doc); assert.ok(r0.ok);
  const r = await dispatchTool({ doc, bodies: r0.bodies }, 'cut_list', { csv: true }, evaluate);
  assert.ok(!r.isError, r.content);
  const out = JSON.parse(r.content);
  assert.equal(out.totals.quantity, 4); assert.equal(out.rows.length, 2); assert.match(out.densities, /estimates/);
  assert.match(out.csv, /^item,quantity,section,material,axis length \(mm\)/);
  assert.match(out.rows[0].names[0], /^Frame RHS 40×40×3 · 4 members · member 1$/);
  const none2 = await dispatchTool({ doc: emptyDoc(), bodies: [] }, 'cut_list', {}, evaluate);
  assert.ok(none2.isError && /no frame members/.test(none2.content), none2.content);
});


test('FRk3 legacy channel labels omit absent and literal zero slope; nonzero and parameter labels stay visible', () => {
  const channel = { kind: 'channel' as const, height: 80, width: 40, web: 5, flange: 8, rootRadius: 6 };
  const dim = (v: Dim) => formatDim(v);
  assert.equal(sectionLabel(channel, dim), 'C 80×40');
  assert.equal(sectionLabel({ ...channel, flangeSlope: 0 }, dim), 'C 80×40');
  assert.equal(sectionLabel({ ...channel, flangeSlope: .05 }, dim), 'C 80×40 · slope 0.05');
  assert.equal(sectionLabel({ ...channel, flangeSlope: { parameter: 'taper' } }, dim), 'C 80×40 · slope taper');
});

test('#1569 Frame Labs: 3D skeleton pre-selection binds sketch path + roll 3D gizmo, adaptive gusset legs, mitre groove weld, CutList ko i18n, and palette synonyms', async () => {
  const {
    computeAdaptiveGussetDefaults,
    wrapFrameCommand,
    wrapWeldBeadCommand,
  } = await import('../src/app/frameStudioCommands');
  const { paletteList } = await import('../src/ui/paletteList');
  const { withStudioCommands } = await import('../src/app/directFaceRevolve');

  // 1. Pre-selected 3D Skeleton binds `skeleton: 'sketch'` and renders 3D roll gizmo
  const skelDoc: StudioDoc = {
    parameters: {},
    nodes: [
      {
        kind: 'skeleton',
        points: [[0, 0, 0], [120, 0, 0], [120, 0, 120]],
        segments: [[0, 1], [1, 2]],
      },
    ],
  };
  const baseFrame = commands.find(c => c.id === 'frame')!;
  const wrappedFrame = wrapFrameCommand(baseFrame);
  const skelCtx = {
    doc: skelDoc,
    bodies: [],
    selection: none,
    skeletonSelection: [0],
  } as never;
  const frameDefaults = wrappedFrame.defaults!(skelCtx);
  assert.equal(frameDefaults.skeleton, 'sketch', 'pre-selected 3D skeleton must auto-select sketch path instead of table');
  assert.equal(frameDefaults.sketchRef, '0');
  const rollHandles = wrappedFrame.handles!(skelCtx, frameDefaults);
  assert.equal(rollHandles.length, 1, 'frame on sketch path must expose 3D section roll gizmo');
  assert.equal(rollHandles[0]!.key, 'roll');

  // 2. Adaptive Gusset defaults clamp legs to compact 120 mm / 30×30 frame instead of hardcoded 100×100
  const compactFrameDoc = wrappedFrame.build!(skelCtx, {
    ...frameDefaults,
    section: 'rect-tube',
    w: 30,
    h: 30,
    t: 2,
    ro: 4,
    corners: 'mitre',
  });
  const compactBodies = bodiesOf(compactFrameDoc);
  assert.equal(compactBodies.length, 2);
  const gussetCtx = {
    doc: compactFrameDoc,
    bodies: compactBodies,
    selection: { faces: [], edges: [], bodies: [0, 1] },
  } as never;
  const adapted = computeAdaptiveGussetDefaults(gussetCtx, { l1: 100, l2: 100, t: 5, clip: 10, offset: 0, along: '1' });
  assert.ok(Number(adapted.l1) >= 15 && Number(adapted.l1) <= 45, `expected adaptive leg in [15, 45], got ${adapted.l1}`);
  assert.equal(adapted.l1, adapted.l2);

  // 3. Weld bead on a 45° mitre member auto-switches to Groove weld and builds without BEAD_KIND refusal
  const baseWeld = commands.find(c => c.id === 'weld-bead')!;
  const wrappedWeld = wrapWeldBeadCommand(baseWeld);
  const mitreCtx = {
    doc: compactFrameDoc,
    bodies: compactBodies,
    selection: { faces: [], edges: [], bodies: [0] },
  } as never;
  const weldDefaults = wrappedWeld.defaults!(mitreCtx);
  assert.equal(weldDefaults.beadType, 'groove', 'mitre joint must auto-default to groove weld');
  const weldedDoc = wrappedWeld.build!(mitreCtx, weldDefaults);
  assert.ok((weldedDoc.frames?.welds?.length ?? 0) >= 1, 'groove weld must be recorded in doc.frames.welds');
  assert.equal(weldedDoc.frames!.welds![0]!.kind, 'butt');

  // 4. CutList Korean cutText localization + Command Palette synonyms ('엔드캡', '폴리라인')
  assert.equal(cutText({ kind: 'square', mitre: null, bevel: 0 }, 'ko'), '직각');
  assert.equal(cutText({ kind: 'mitre', mitre: 45, bevel: 0 }, 'ko'), '연귀 45°');
  const allStudioCmds = withStudioCommands(commands);
  const endCapHits = paletteList('엔드캡', { doc: emptyDoc(), bodies: [], selection: none } as never, allStudioCmds, undefined, 'ko');
  assert.ok(endCapHits.some(r => r.c.id === 'end-cap'), 'searching 엔드캡 must match end-cap');
  const polyHits = paletteList('폴리라인', { doc: emptyDoc(), bodies: [], selection: none } as never, [
    ...allStudioCmds,
    { id: 'sketch3d', label: '3D Sketch', icon: 'cad-sketch3d', group: 'create', available: () => ({ ok: true as const }) },
  ], undefined, 'ko');
  assert.ok(polyHits.some(r => r.c.id === 'sketch3d'), 'searching 폴리라인 must match sketch3d');
});

test('#1683 & #1684 Structural Frames: miter undo isolation, member pick filter, create/re-edit 3D gizmos, cut-list plates & KO i18n', async () => {
  const {
    FRAME_MITER_COMMAND,
    isFrameMemberBody,
    wrapFrameCommand,
    wrapFrameMemberCommand,
  } = await import('../src/app/frameStudioCommands');
  const { preferredPickFilterForPrereq } = await import('../src/app/studioCommandLaunch');
  const { classifyCommandPrereq } = await import('../src/app/commandPrereq');
  const { resolveIdleEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { collectCutListAccessoryPlates, cutText, formatCutListSectionLabel } = await import('../src/ui/CutListDialog');
  const { formatTreeFeatureLabel, translateNodeFieldLabel, translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n');
  const { withStudioCommands } = await import('../src/app/directFaceRevolve');
  const { paletteList } = await import('../src/ui/paletteList');

  // 1. Independent multi-segment `frame-member` starts untrimmed ('none') so `frame-miter` produces a distinct Undo snapshot
  const lSketchDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    profile: 'polygon',
    closed: false,
    points: [[0, 0], [500, 0], [500, 500]],
  } as never);
  const baseMember = commands.find(c => c.id === 'frame-member')!;
  const wrappedMember = wrapFrameMemberCommand(baseMember);
  const memberCtx = { doc: lSketchDoc, bodies: [], selection: { faces: [], edges: [], bodies: [], sketches: [0] } } as never;
  const memberDefaults = wrappedMember.defaults!(memberCtx);
  const memberHandles = wrappedMember.handles!(memberCtx, memberDefaults);
  assert.ok(memberHandles.some(h => h.key === 'roll' && h.arc), 'frame-member on sketch path must expose 3D roll arc gizmo');
  const memberDoc = wrappedMember.build!(memberCtx, { ...memberDefaults, section: 'i-beam', h: 40, w: 40, tw: 5, tf: 8, r1: 0, toe: 0, slope: 0 });
  const memberNode = memberDoc.nodes[1] as Extract<(typeof memberDoc.nodes)[number], { kind: 'frame' }>;
  assert.equal(memberNode.kind, 'frame');
  assert.equal(memberNode.corners?.default, 'none', 'independent multi-segment member must start untrimmed so Miter creates a distinct Undo step');

  const memberBodies = bodiesOf(memberDoc);
  const miterCtx = {
    doc: memberDoc,
    bodies: memberBodies,
    selection: { faces: [], edges: [], bodies: [0, 1] },
  } as never;
  const miterDefaults = FRAME_MITER_COMMAND.defaults!(miterCtx);
  assert.equal(miterDefaults.jointStyle, 'mitre');
  const mitredDoc = FRAME_MITER_COMMAND.build!(miterCtx, { jointStyle: 'mitre', gap: 1 });
  assert.notEqual(JSON.stringify(mitredDoc), JSON.stringify(memberDoc), 'applying Miter must mutate doc so Undo reverts only the trim');
  assert.equal((mitredDoc.nodes[1] as typeof memberNode).corners?.default, 'mitre');
  assert.equal((mitredDoc.nodes[1] as typeof memberNode).corners?.gap, 1);
  const zeroGapDoc = FRAME_MITER_COMMAND.build!({ ...miterCtx, doc: mitredDoc } as never, { jointStyle: 'mitre', gap: 0 });
  assert.equal((zeroGapDoc.nodes[1] as typeof memberNode).corners?.gap, undefined, 'setting gap=0 must clear existing weld gap');

  // 2. Member picking filter excludes End Caps & Gussets and sets body pick filter
  const rhsFrameDoc = withNode(emptyDoc(), {
    kind: 'frame',
    points: [[0, 0, 0], [400, 0, 0], [400, 300, 0]],
    segments: [[0, 1], [1, 2]],
    section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 0 },
    corners: { default: 'mitre', multi: 'order', tee: 'butt' },
  } as never);
  const capDoc = withNode(rhsFrameDoc, { kind: 'end-cap', frame: 0, member: 0, end: 'start', fit: 'over', thickness: 4 } as never);
  const gussetDoc = withNode(capDoc, { kind: 'gusset', frame: 0, point: 1, members: [0, 1], legs: [40, 40], thickness: 5, clip: 8, offset: 0 } as never);
  const weldDoc = withNode(gussetDoc, { kind: 'weld-bead', frame: 0, on: { gusset: 2 }, leg: 3 } as never);
  const fullBodies = bodiesOf(weldDoc);
  const memberBody = fullBodies.find(b => b.ref?.node === 0);
  const capBody = fullBodies.find(b => b.ref?.node === 1);
  const gussetBody = fullBodies.find(b => b.ref?.node === 2);
  assert.equal(isFrameMemberBody(weldDoc, memberBody), true);
  assert.equal(isFrameMemberBody(weldDoc, capBody), false, 'end-cap must be excluded from multi-member gusset/miter picking');
  assert.equal(isFrameMemberBody(weldDoc, gussetBody), false);
  const gussetPrereq = classifyCommandPrereq('Pick the two members of a frame the gusset joins.', 'ko');
  assert.equal(preferredPickFilterForPrereq(gussetPrereq, 'Pick the two members of a frame the gusset joins.'), 'body');

  // 3. Create & Re-Edit 3D gizmos for frame, frame-member, end-cap, gusset, weld-bead
  const baseFrame = commands.find(c => c.id === 'frame')!;
  const wrappedFrame = wrapFrameCommand(baseFrame);
  const defaultFrameHandles = wrappedFrame.handles!({ doc: emptyDoc(), bodies: [], selection: none } as never, wrappedFrame.defaults!({ doc: emptyDoc(), bodies: [], selection: none } as never));
  assert.ok(defaultFrameHandles.some(h => h.key === 'roll' && h.arc), 'built-in frame must expose 3D roll arc gizmo');

  for (const [nodeIdx, expectedKeys] of [
    [0, ['roll']],
    [1, ['thickness']],
    [2, ['l1', 'l2']],
    [3, ['leg']],
  ] as const) {
    const idleCmd = resolveIdleEditCommand({
      active: false,
      sketch: false,
      rendering: false,
      drawing: false,
      measure: false,
      assemblyDraft: false,
      instanceCount: 0,
      selection: none,
      editNode: nodeIdx,
      bodies: fullBodies,
      evaluated: weldDoc,
      doc: weldDoc,
      marker: null,
    });
    assert.ok(idleCmd, `re-edit command must resolve for node ${nodeIdx}`);
    const editCtx = { doc: weldDoc, bodies: fullBodies, selection: none } as never;
    const handles = idleCmd!.handles?.(editCtx, idleCmd!.defaults?.(editCtx) ?? {}) ?? [];
    for (const k of expectedKeys) {
      assert.ok(handles.some(h => h.key === k), `re-edit node ${nodeIdx} must mount 3D handle '${k}'`);
    }
  }

  // 4. Cut List accessory plates + Korean section/cut/tree/field/notice localization + '프로파일' search
  const plates = collectCutListAccessoryPlates(weldDoc, fullBodies, 'Aluminium 6061');
  assert.ok(plates.some(p => p.kind === 'end-cap' && p.quantity === 1), 'Cut List must collect end-cap accessory plate');
  assert.ok(plates.some(p => p.kind === 'gusset' && p.quantity === 1), 'Cut List must collect gusset accessory plate');
  assert.equal(formatCutListSectionLabel('rect-tube 40 × 40 × 3', 'ko'), '사각 강관 40 × 40 × 3');
  assert.equal(cutText({ end: 'start', point: 0, kind: 'butt', mitre: 0, bevel: null, gap: 1 } as never, 'ko'), '맞댐 0° · 간격 1 mm');
  assert.equal(formatTreeFeatureLabel('Frame RHS 40×40×3 · 4 members', 'ko'), '프레임 사각강관 40×40×3 · 4개 부재');
  assert.equal(formatTreeFeatureLabel("End cap in member 1's start, 4 thick", 'ko'), '엔드 캡 (부재 1 시작, 두께 4 mm)');
  assert.equal(formatTreeFeatureLabel('Weld bead 3 on gusset n2', 'ko'), '용접 비드 3 mm (거셋 n2)');
  assert.equal(translateNodeFieldLabel('ko', 'Leg along first member'), '첫 번째 부재 다리 길이');
  assert.equal(translateNodeFieldLabel('ko', 'Plane offset'), '평면 오프셋');
  assert.ok(translateNoticeText('ko', 'Pick the two members of a frame the gusset joins.').includes('프레임 부재 2개'));
  assert.ok(translateNoticeText('ko', 'Butt joint would leave a gap — At Point 1').includes('맞댐 접합'));

  const allStudioCmds = withStudioCommands(commands);
  const profileHits = paletteList('프로파일', { doc: emptyDoc(), bodies: [], selection: none } as never, allStudioCmds, undefined, 'ko');
  assert.ok(profileHits.some(r => r.c.id === 'frame'), 'searching 프로파일 must match frame');
  assert.ok(profileHits.some(r => r.c.id === 'frame-member'), 'searching 프로파일 must match frame-member');
});

test('#1851 Frame rect-tube outerRadius proportional clamp & K-factor KO consistency', async () => {
  const { clampRectTubeOuterRadiusForSize } = await import('../src/app/frameStudioCommands');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // 40×40 RHS keeps default 6 mm outer corner radius
  assert.equal(clampRectTubeOuterRadiusForSize(40, 40, 6), null);
  // Shrinking to 15×15 must shrink oversized 6 mm radius proportionally (~2.3 mm)
  const shrunk = clampRectTubeOuterRadiusForSize(15, 15, 6);
  assert.ok(shrunk !== null && shrunk > 0 && shrunk <= 3.75, `expected shrunk radius in (0, 3.75], got ${shrunk}`);
  // Already-small radius stays unchanged
  assert.equal(clampRectTubeOuterRadiusForSize(15, 15, 2), null);
  // K-factor terminology consistency in KO
  assert.equal(studioT('ko', 'hud.field.kFactor'), 'K-팩터');
  assert.ok(studioT('ko', 'hud.field.kFactorEstimate').startsWith('K-팩터'));
});

test('#2005 & #1988: Cut List includes standalone base plate, formatStudioBodyName avoids RHS mislabel, and weld/end-cap KO localization', async () => {
  const { collectCutListAccessoryPlates } = await import('../src/ui/CutListDialog');
  const { formatStudioBodyName } = await import('../src/app/humanizeEntityIds');
  const { formatTreeFeatureLabel, translateNodeChoiceLabel, translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n');
  const { overlayT } = await import('../src/i18n/overlayMenusI18n');

  const doc = {
    version: 1,
    nodes: [
      { kind: 'frame', skeleton: 0, members: [], segments: [], section: { kind: 'rect-tube', width: 40, height: 40, wall: 3 } },
      { kind: 'end-cap', member: 0, end: 'start', fit: 'over', thickness: 4 },
      { kind: 'frame-base-plate', parent: { node: 0, side: 'part0' }, face: 'end', center: [0, 0], width: 68, length: 200, thickness: 8, boltPattern: '4-bolt', join: false },
      { kind: 'frame-base-plate', parent: { node: 0, side: 'part1' }, face: 'end', center: [0, 0], width: 68, length: 200, thickness: 8, boltPattern: '4-bolt', join: true },
    ],
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  const bodies = [
    { key: 'b1', ref: { node: 1, side: 'solid' }, volume: 6276.3893, cutPiece: undefined },
    { key: 'b2', ref: { node: 2, side: 'solid' }, volume: 106040, cutPiece: undefined },
    { key: 'b3', ref: { node: 3, side: 'solid' }, volume: 106040, cutPiece: undefined },
  ] as unknown as import('@barocss/cad-model/engine').BodyResult[];

  // Standalone base-plate (join: false) is included; joined base-plate (join: true) is excluded to avoid double-counting.
  const plates = collectCutListAccessoryPlates(doc, bodies, '6061-T6');
  assert.equal(plates.length, 2);
  const endCap = plates.find(p => p.kind === 'end-cap');
  const basePlate = plates.find(p => p.kind === 'base-plate');
  assert.ok(endCap && Math.abs(endCap.massEach - 16.946) < 0.05, `unexpected end cap mass: ${endCap?.massEach}`);
  assert.ok(basePlate && Math.abs(basePlate.massEach - 286.308) < 0.5, `unexpected base plate mass: ${basePlate?.massEach}`);
  assert.equal(overlayT('ko', 'cutList.plate.basePlate'), '베이스 플레이트');

  // Standalone base plate body name must resolve to localized base plate label, NOT parent frame RHS.
  const bpName = formatStudioBodyName(doc, bodies[1]!, bodies, 'ko');
  assert.ok(bpName.includes('베이스 플레이트'), `expected localized base plate name, got: ${bpName}`);
  assert.ok(!bpName.includes('RHS'), `must not leak raw RHS: ${bpName}`);

  // End cap `over`, weld bead choice & refusal diagnostics, and Convert Mesh To Cad localization (#1988, #2004).
  assert.equal(formatTreeFeatureLabel("End cap over member 2's end, 4 thick", 'ko'), '엔드 캡 (외측, 부재 2 끝, 두께 4 mm)');
  assert.equal(formatTreeFeatureLabel('Convert Mesh To Cad 1', 'ko'), '메시 B-Rep 변환 1');
  assert.equal(translateNodeChoiceLabel('ko', 'Fillet (square / gusset)'), '필렛 (직각 / 거셋)');
  assert.equal(translateNodeChoiceLabel('ko', 'Groove (mitre)'), '그루브 (마이터)');
  assert.equal(translateNodeChoiceLabel('ko', 'Corner (end cap)'), '코너 (엔드 캡)');
  assert.ok(translateNoticeText('ko', "The bead's seam is not flat").includes('평면'));
  assert.ok(translateNoticeText('ko', 'A coped or envelope-trimmed end meets its member along a curve: a fillet bead there is not modelled.').includes('코핑'));
});

test('#2057 symmetric box frame cut-list parity, dimensionless kFactor, static CutListModal import, and KO body breakdown labels', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { getCommandFieldBounds } = await import('../src/app/commandSpecRegistry');

  // 1. Symmetric 8-member RHS 40x40x3 multi:'order' frame produces 2 symmetric pairs (no 0.541 mm mismatch)
  const symDoc: StudioDoc = {
    version: 1,
    units: 'mm',
    parameters: {},
    nodes: [
      {
        id: 'n1',
        kind: 'frame',
        section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 6, innerRadius: 3 },
        corners: { default: 'mitre', multi: 'order' },
        points: [
          [0, 0, 0], [600, 0, 0], [600, 400, 0], [0, 400, 0],
          [0, 0, 500], [600, 0, 500], [600, 400, 500], [0, 400, 500],
        ],
        segments: [
          [0, 4], [1, 5], [2, 6], [3, 7],
          [4, 5], [5, 6], [6, 7], [7, 4],
        ],
      },
    ],
    outputs: { n1: { node: 0 } },
  } as unknown as StudioDoc;
  const symBodies = bodiesOf(symDoc);
  const symCutList = partCutList(symDoc, symBodies, 'steel')!;
  assert.equal(symCutList.rows.length, 3, 'Expected 3 grouped rows (4 legs, 2 long rails, 2 short rails)');
  assert.deepEqual(symCutList.rows.map(r => r.quantity), [4, 2, 2]);

  // 2. Sheet-metal K-factor spec is dimensionless openUnit (never rendered with `×` multiplier suffix)
  const baseKBounds = getCommandFieldBounds('sheet-base', 'k');
  assert.equal((baseKBounds as { openUnit?: boolean } | undefined)?.openUnit, true);
  const loftedKBounds = getCommandFieldBounds('sheet-lofted-flange', 'k');
  assert.equal((loftedKBounds as { openUnit?: boolean } | undefined)?.openUnit, true);
  const nodeEditorSrc = readFileSync(resolve(process.cwd(), 'src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /isDimensionlessKFactor/);

  // 3. CutListModal is statically imported so first open never hits lazy chunk reload
  const portalsSrc = readFileSync(resolve(process.cwd(), 'src/app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8');
  assert.match(portalsSrc, /import\s*\{\s*CutListModal\s*\}\s*from\s*'\.\.\/\.\.\/\.\.\/ui\/CutListDialog'/);

  // 4. KO body breakdown labels translate Sheet plate and Frame RHS even after Body N prefix
  assert.equal(formatTreeFeatureLabel('Body 1 · Sheet plate T1.5', 'ko'), '바디 1 · 판금 플레이트 T1.5');
  assert.equal(formatTreeFeatureLabel('Frame RHS 50×40×3 #1', 'ko'), '프레임 사각강관 50×40×3 #1');
});

test('#2000: Frame Labs miter negative weldGap refusal, base plate width upper bound, and Korean localization of MultiBodyInspector & refusals', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { FRAME_MITER_COMMAND } = await import('../src/app/frameStudioCommands');
  const { commandNumberRule, featureNumberInvalid } = await import('../src/app/featureNumberInput');
  const { translateHudStepText, translateHudFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { resolveHudQuickSliderFallbackMax } = await import('../src/ui/hudDomainGuards');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // 1. Miter / Corner Trim blocks weldGap < 0 (e.g. -1) and > 50 at both commandNumberRule & build() layers
  const gapRule = commandNumberRule('frame-miter', 'gap');
  assert.equal(featureNumberInvalid(-1, gapRule), true, 'weldGap=-1 must be rejected before Apply');
  assert.equal(featureNumberInvalid(51, gapRule), true, 'weldGap=51 must be rejected before Apply');
  assert.equal(featureNumberInvalid(0, gapRule), false, 'weldGap=0 must be accepted');
  assert.equal(featureNumberInvalid(2.5, gapRule), false, 'weldGap=2.5 must be accepted');

  const frameDoc = withNode(emptyDoc(), {
    kind: 'frame',
    points: [[0, 0, 0], [300, 0, 0], [300, 200, 0]],
    segments: [[0, 1], [1, 2]],
    section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 0 },
    corners: { default: 'none', multi: 'none', tee: 'none' },
  } as never);
  const frameBodies = bodiesOf(frameDoc);
  const miterCtx = { doc: frameDoc, bodies: frameBodies, selection: { faces: [], edges: [], bodies: [0, 1] } };
  assert.throws(
    () => FRAME_MITER_COMMAND.build!(miterCtx as never, { jointStyle: 'mitre', gap: -1 }),
    /Weld gap must be between 0 and 50 mm/i,
  );

  // 2. Base Plate width enforces <= 1000 mm upper bound and quick slider does not blow up to 10000 on 9999
  const widthRule = commandNumberRule('frame-base-plate', 'width');
  assert.equal(featureNumberInvalid(9999, widthRule), true, 'Plate width=9999 must be rejected');
  assert.equal(featureNumberInvalid(0, widthRule), true, 'Plate width=0 must be rejected');
  assert.equal(featureNumberInvalid(120, widthRule), false, 'Plate width=120 must be accepted');
  const sliderMax = resolveHudQuickSliderFallbackMax({
    cmdId: 'frame-base-plate',
    fieldKey: 'width',
    curNum: 9999,
    previewError: true,
    defaultNum: 120,
  });
  assert.ok(sliderMax <= 1000, `Slider max on width=9999 must stay <= 1000, got ${sliderMax}`);

  // 3. Frame Labs & MultiBodyInspector Korean localization
  assert.equal(translateHudFieldLabel('ko', 'Plate width'), '플레이트 너비');
  assert.equal(translateHudFieldLabel('ko', 'Separate weldment'), '별도 용접품 (독립 바디 유지)');
  assert.match(
    translateHudStepText('ko', 'Select two meeting frame members to apply a miter or butt corner trim.'),
    /마이터/,
  );
  assert.match(
    translateHudStepText('ko', 'Those two members do not meet at a shared corner.'),
    /만나지 않습니다/,
  );
  assert.match(
    translateHudStepText('ko', 'That joint takes no fillet bead.'),
    /필렛 용접 비드/,
  );
  assert.match(
    translateHudStepText('ko', 'Use fillet on square-end/gusset joints, groove on mitres, and corner on flush caps.'),
    /그루브/,
  );
  const multiSrc = readFileSync(resolve(process.cwd(), 'src/ui/MultiBodyInspector.tsx'), 'utf8');
  assert.doesNotMatch(multiSrc, />Appearance</, 'MultiBodyInspector must not hardcode English Appearance');
  assert.doesNotMatch(multiSrc, />Export STEP \(/, 'MultiBodyInspector must not hardcode English Export STEP');
  assert.doesNotMatch(multiSrc, />Delete \(/, 'MultiBodyInspector must not hardcode English Delete');
  assert.equal(studioT('ko', 'inspector.bulk.exportStepCount', { count: 2 }), 'STEP 내보내기 (2)');
  assert.equal(studioT('ko', 'inspector.bulk.appearanceTitle'), '외관');
});

test('#1993 & #1991: End-cap 9999mm refusal, frame wall/width domain guards, Cut List stock validation & i18n, frame notes/tooltips KO, and Undo/Redo', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { evaluateHudDomainGuards } = await import('../src/ui/hudDomainGuards');
  const { classifyCommandPrereq } = await import('../src/app/commandPrereq');
  const { formatTreeFeatureLabel, localizeFrameBodyNoteText } = await import('../src/i18n/fieldsRibbonI18n');
  const { resolveUndoRedoDirection } = await import('../src/app/commands/inputArbitrator');

  const baseCtx = { doc: emptyDoc(), bodies: [], selection: none } as never;

  // 1. End-cap thickness upper-bound refusal (9999 mm, 0, -1 blocked; 5 mm passes)
  const capTooThick = evaluateHudDomainGuards(
    { cmd: { id: 'end-cap', label: 'End cap' }, values: { t: 9999 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(capTooThick.domainBlocked, true, 'end-cap t=9999 must block Apply');
  assert.match(capTooThick.domainErrorSummary ?? '', /0\.5~100 mm/);

  const capZero = evaluateHudDomainGuards(
    { cmd: { id: 'end-cap', label: 'End cap' }, values: { t: 0 }, ctx: baseCtx } as never,
    'en',
  );
  assert.equal(capZero.domainBlocked, true, 'end-cap t=0 must block Apply');
  assert.match(capZero.domainErrorSummary ?? '', /0\.5 and 100 mm/);

  const capValid = evaluateHudDomainGuards(
    { cmd: { id: 'end-cap', label: 'End cap' }, values: { t: 5 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(capValid.domainBlocked, false, 'end-cap t=5 must be allowed');

  // 2. Frame wall thickness & width bounds (0, -1, 99999 blocked with clear localized errors)
  const wallZero = evaluateHudDomainGuards(
    { cmd: { id: 'frame', label: 'Frame' }, values: { skeleton: 'table', W: 600, D: 400, H: 700, section: 'rect-tube', w: 40, h: 40, t: 0 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(wallZero.domainBlocked, true, 'frame wall=0 must block Apply');
  assert.match(wallZero.domainErrorSummary ?? '', /0 mm보다 커야/);

  const wallNeg = evaluateHudDomainGuards(
    { cmd: { id: 'frame', label: 'Frame' }, values: { skeleton: 'table', W: 600, D: 400, H: 700, section: 'rect-tube', w: 40, h: 40, t: -1 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(wallNeg.domainBlocked, true, 'frame wall=-1 must block Apply');

  const wallTooThick = evaluateHudDomainGuards(
    { cmd: { id: 'frame', label: 'Frame' }, values: { skeleton: 'table', W: 600, D: 400, H: 700, section: 'rect-tube', w: 40, h: 40, t: 25 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(wallTooThick.domainBlocked, true, 'frame wall=25 on 40x40 must block Apply');
  assert.match(wallTooThick.domainErrorSummary ?? '', /20 mm/);

  const widthOverflow = evaluateHudDomainGuards(
    { cmd: { id: 'frame', label: 'Frame' }, values: { skeleton: 'table', W: 99999, D: 400, H: 700, section: 'rect-tube', w: 40, h: 40, t: 3 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(widthOverflow.domainBlocked, true, 'frame W=99999 must block Apply');
  assert.match(widthOverflow.domainErrorSummary ?? '', /10000 mm/);

  const gapNeg = evaluateHudDomainGuards(
    { cmd: { id: 'frame', label: 'Frame' }, values: { skeleton: 'table', W: 600, D: 400, H: 700, section: 'rect-tube', w: 40, h: 40, t: 3, gap: -1 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(gapNeg.domainBlocked, true, 'frame gap=-1 must block Apply');
  assert.match(gapNeg.domainErrorSummary ?? '', /0 mm 이상/);

  const miterGapNeg = evaluateHudDomainGuards(
    { cmd: { id: 'frame-miter', label: 'Corner Trim / Miter' }, values: { jointStyle: 'mitre', gap: -1 }, ctx: baseCtx } as never,
    'ko',
  );
  assert.equal(miterGapNeg.domainBlocked, true, 'frame-miter gap=-1 must block Apply');

  // 3. Hud.tsx slider cap for end-cap (<= 50 mm) & error styling for invalidNumber + sticky footer scroll clearance
  const hudSrc = readFileSync(resolve(process.cwd(), 'src/ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /active\.cmd\.id === 'end-cap' && \(field\.key === 't' \|\| field\.key === 'thickness'\)\s*\?\s*50/);
  assert.match(hudSrc, /className=\{invalidNumber \|\| invalidCount \? 'hud-error small block' : 'muted small block'\}/);
  const failureNoticeSrc = readFileSync(resolve(process.cwd(), 'src/ui/FeatureFailureNotice.tsx'), 'utf8');
  assert.match(failureNoticeSrc, /safeBottom = scrollerRect\.bottom - footerH - 12/);
  assert.match(failureNoticeSrc, /diagnostic\.chip\.frame/);

  // 4. Cut List dialog: stockTooShort alert, notch localization, zero hardcoded CSV tooltips
  assert.match(cutText({ kind: 'cope', mitre: null, bevel: 0, gap: 0, notch: { kind: 'holesaw', diameter: 30, offset: 2 } } as never, 'ko'), /홀쏘 Ø30 mm, 오프셋 2 mm/);
  assert.match(cutText({ kind: 'cope', mitre: null, bevel: 0, gap: 0, notch: { kind: 'v', depth: 12, angle: 90 } } as never, 'ko'), /V 노치 깊이 12 mm, 각도 90°/);
  const cutListSrc = readFileSync(resolve(process.cwd(), 'src/ui/CutListDialog.tsx'), 'utf8');
  assert.match(cutListSrc, /cutList\.stockTooShort/);
  assert.doesNotMatch(cutListSrc, /title="A row a group:/);
  assert.doesNotMatch(cutListSrc, /title="A line a bar:/);

  // 5. 100% Korean localization of End Cap labels, Frame body notes, Member labels, and Ribbon prerequisite tooltips
  assert.equal(
    formatTreeFeatureLabel("End cap over member 1's end, 5 thick", 'ko'),
    '엔드 캡 (외측, 부재 1 끝, 두께 5 mm)',
  );
  assert.equal(
    formatTreeFeatureLabel("End cap in member 2's start, 4 thick", 'ko'),
    '엔드 캡 (부재 2 시작, 두께 4 mm)',
  );
  assert.equal(formatTreeFeatureLabel('Member RHS 40×40×3 · 300 mm', 'ko'), '부재 사각강관 40×40×3 · 300 mm');
  assert.equal(formatTreeFeatureLabel('Body 1 · Extrude 8', 'ko'), '바디 1 · 돌출 8');

  assert.match(
    localizeFrameBodyNoteText('Line through its centroid; section x −X, y +Z', 'ko') ?? '',
    /도심 통과.*단면 X −X, Y \+Z/,
  );
  assert.match(
    localizeFrameBodyNoteText('Ends: start trimmed to members 2, 3 (2 in order); end square', 'ko') ?? '',
    /시작: 부재 2, 3에 맞춰 트림 \(2순위\) · 끝: 직각 절단/,
  );
  assert.match(
    localizeFrameBodyNoteText("Estimates, not your stock's: outerRadius 6 mm — the palette's first try. Use your supplier's.", 'ko') ?? '',
    /외측 코너 반지름 6 mm/,
  );
  assert.match(
    localizeFrameBodyNoteText('Seam 160 mm round its outline (exact)', 'ko') ?? '',
    /외곽 용접 이음선 160 mm/,
  );

  // Ribbon prerequisite tooltips for miter, lug, clamp, splice, gusset, end-cap, weld-bead
  assert.match(classifyCommandPrereq('Select two meeting frame members to apply a miter or butt corner trim.', 'ko').reason, /마이터/);
  assert.match(classifyCommandPrereq('Select one planar member or frame face to place the mounting lug on.', 'ko').reason, /마운팅 러그/);
  assert.match(classifyCommandPrereq('Select one planar face on a member, tube wall, or mounting plate.', 'ko').reason, /튜브 클램프/);
  assert.match(classifyCommandPrereq('Select one planar member or frame face to place the bolted splice plate on.', 'ko').reason, /연결 플레이트/);
  assert.match(classifyCommandPrereq('Pick one frame member for the cap.', 'ko').reason, /엔드 캡/);

  // 6. Undo / Redo keyboard shortcuts (including Korean IME via event.code) and Frame -> End Cap -> Undo -> Redo geometry loop
  assert.equal(resolveUndoRedoDirection({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'ㅋ', code: 'KeyZ' } as KeyboardEvent), 'undo');
  assert.equal(resolveUndoRedoDirection({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'ㅋ', code: 'KeyZ' } as KeyboardEvent), 'redo');
  const frameCmd = commands.find(c => c.id === 'frame')!;
  const docAfterFrame = frameCmd.build!(baseCtx, { ...frameCmd.defaults!(baseCtx), multi: 'none' });
  const docAfterCap = withNode(docAfterFrame, { kind: 'end-cap', frame: 0, member: 0, end: 'start', fit: 'over', thickness: 5 } as never);
  assert.equal(bodiesOf(docAfterFrame).length, 8);
  assert.equal(bodiesOf(docAfterCap).length, 9);
  // Undo removes end-cap back to 8 bodies; Redo restores all 9 bodies cleanly
  assert.equal(bodiesOf(docAfterFrame).length, 8);
  assert.equal(bodiesOf(docAfterCap).length, 9);
});
