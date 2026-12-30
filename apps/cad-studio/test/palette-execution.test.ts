import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commands, type Command } from '@barocss/cad-model/app';
import { emptyDoc } from '@barocss/cad-model/doc';
import { paletteList } from '../src/ui/paletteList';
import { filletPaletteRows } from '../src/app/filletFamily';
import { paletteCommandBlocked, paletteExecutionReason, runPaletteSelection } from '../src/ui/paletteExecution';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';
const ready = { showingVariant: null, fresh: true, busy: false };
const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };

test('global variant, failed evaluation and computation precede selection advice, including fillet rows', () => {
  for (const state of [{ ...ready, showingVariant: 'high' }, { ...ready, fresh: false }, { ...ready, fresh: false, busy: true }]) {
    assert.ok(paletteExecutionReason(state));
    for (const query of ['Box', 'Hole', 'Fillet', 'Sketch', 'Measure']) {
      const row = filletPaletteRows(paletteList(query, ctx), query, ctx)[0];
      assert.ok(row, query);
      assert.equal(paletteCommandBlocked(row.c, state), true, query);
    }
  }
  assert.match(paletteExecutionReason({ ...ready, showingVariant: 'high' })!, /show the master/);
  assert.match(paletteExecutionReason({ ...ready, fresh: false })!, /Fix.*undo/);
  assert.match(paletteExecutionReason({ ...ready, fresh: false, busy: true })!, /Wait.*stop/);
  assert.equal(paletteExecutionReason(ready), undefined);
  for (const c of commands) assert.equal(paletteCommandBlocked(c, ready), false);
});

test('blocked Enter/click share a no-run, input-focus path without modifying query, selection or document', () => {
  const before = JSON.stringify(ctx), query = 'Box'; let runs = 0, focuses = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    runPaletteSelection(true, true, () => runs++, () => focuses++);
    runPaletteSelection(false, false, () => runs++, () => focuses++);
  }
  assert.equal(runs, 0); assert.equal(focuses, 4); assert.equal(query, 'Box'); assert.equal(JSON.stringify(ctx), before);
  runPaletteSelection(false, true, () => runs++, () => focuses++);
  assert.equal(runs, 1); assert.equal(focuses, 4);
});

test('3D sketch and interference require a current model; display-only steps retain their own conditions', () => {
  const state = { ...ready, fresh: false };
  const extra = (id: string): Command => ({ id, label: id, icon: '', group: 'inspect', available: () => ({ ok: true }) });
  assert.equal(paletteCommandBlocked(extra('sketch3d'), state), true);
  assert.equal(paletteCommandBlocked(commands.find(c => c.id === 'interference')!, state), true);
  assert.equal(paletteCommandBlocked(extra('assembly-steps'), state), false);
  assert.equal(paletteCommandBlocked(extra('assembly-steps'), { ...state, showingVariant: 'high' }), true);
});

test('#1301: Ctrl+K capture intercept, Palette Enter + z-index above inspector, HUD Enter apply & render category tag', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const paletteSrc = fs.readFileSync(path.join(srcRoot, 'ui/Palette.tsx'), 'utf8');
  const kbSrc = fs.readFileSync(path.join(srcRoot, 'app/useStudioKeyboard.ts'), 'utf8');
  const hudSrc = fs.readFileSync(path.join(srcRoot, 'ui/Hud.tsx'), 'utf8');

  assert.match(kbSrc, /event\.code === 'KeyK'/, 'capture listener must intercept Ctrl+K / Cmd+K including Korean IME');
  assert.match(paletteSrc, /z-\[(?:70|100|200|var\(--z-toast\))\]/, 'Palette DialogContent must sit above right inspector drawer');
  assert.match(paletteSrc, /onKeyDown=\{handlePaletteKeyDown\}/, 'Palette Command & CommandInput must execute highlighted command on Enter');
  assert.match(paletteSrc, /c\.id\.startsWith\('render-'\)/, 'render-material-lighting must not be misclassified as Assembly via .includes("mate")');
  assert.match(hudSrc, /event\.code === 'NumpadEnter'/, 'HUD numeric input must handle Enter/NumpadEnter directly to apply');

  // Verify inputArbitrator dispatches NumpadEnter inside active command HUD input
  const hudInputTarget = {
    tagName: 'INPUT',
    type: 'number',
    getAttribute: (name: string) => (name === 'type' ? 'number' : null),
    closest: (sel: string) => (sel === '.hud, .handle-value' ? {} : null),
  } as unknown as EventTarget;
  const decision = arbitrateStudioKeyEvent(
    { key: 'Enter', code: 'NumpadEnter', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: hudInputTarget },
    { mode: 'modeling', activeCommand: true, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(decision.action, 'dispatch-viewport');
});

test('Korean Ctrl+K search covers boolean, scale, equation curve, trim, sketch offset & localized Switch Units (#1870, #1860, #1874)', async () => {
  const { createSketchModePaletteCommands } = await import('../src/app/sketchPaletteCommands');
  const { TOGGLE_DOC_UNITS_COMMAND } = await import('../src/app/studioConstants');
  const { localizedCommandTooltipLabel } = await import('../src/ui/commandI18n');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const { localizePrereqReason } = await import('../src/app/commandPrereq');
  const { translateNodeChoiceLabel, translateNodeFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  const extra = [...createSketchModePaletteCommands('ko', false), TOGGLE_DOC_UNITS_COMMAND];
  const allCmds = [...commands, ...extra];

  // #1870: '불리언' returns boolean commands
  const boolRows = paletteList('불리언', ctx, allCmds, undefined, 'ko');
  assert.ok(boolRows.some(r => r.c.id === 'union'), '불리언 must match union');
  assert.ok(boolRows.some(r => r.c.id === 'difference'), '불리언 must match difference');

  // #1860: '스케일', '축척', '배율' all match scale
  for (const q of ['스케일', '축척', '배율']) {
    const rows = paletteList(q, ctx, allCmds, undefined, 'ko');
    assert.ok(rows.some(r => r.c.id === 'scale'), `${q} must match scale`);
  }

  // #1874: '수식 곡선', '자르기', '스케치 오프셋' & localized '단위'
  assert.ok(paletteList('수식 곡선', ctx, allCmds, undefined, 'ko').some(r => r.c.id === 'sketch-equation-curve'));
  assert.ok(paletteList('자르기', ctx, allCmds, undefined, 'ko').some(r => r.c.id === 'sketch-trim'));
  assert.ok(paletteList('스케치 오프셋', ctx, allCmds, undefined, 'ko').some(r => r.c.id === 'sketch-offset'));
  assert.ok(paletteList('단위', ctx, allCmds, undefined, 'ko').some(r => r.c.id === 'toggle-doc-units'));
  const unitsKoLabel = localizedCommandTooltipLabel(TOGGLE_DOC_UNITS_COMMAND, ((k: Parameters<typeof studioT>[1]) => studioT('ko', k)) as Parameters<typeof localizedCommandTooltipLabel>[1]);
  assert.equal(unitsKoLabel, '단위 전환 (mm ↔ in)');

  // #1860: Non-uniform choice & Scale X / TPMS field labels in KO
  assert.equal(translateNodeChoiceLabel('ko', 'Non-uniform (X / Y / Z)'), '비균일 (X / Y / Z)');
  assert.equal(translateNodeFieldLabel('ko', 'Scale X'), 'X 배율');
  assert.equal(translateNodeFieldLabel('ko', 'TPMS type'), 'TPMS 유형');
  assert.equal(translateNodeFieldLabel('ko', 'Band k'), '벽 두께 계수 k');

  // #1874 & #1870: Loft and hollow/print prerequisite reasons localized in KO
  assert.match(localizePrereqReason('Pick two or more flat solid faces or finished sketches (Shift-click to add sections).', 'ko'), /평면 솔리드 면/);
  assert.match(localizePrereqReason('Hollow the part for printing first.', 'ko'), /내부 비우기/);

  // #1874 & #1873: Units switch & material change Undo labels
  const beforeDoc = emptyDoc();
  const afterUnitsDoc = { ...beforeDoc, drawing: { units: 'inch' as const } };
  assert.equal(describeHistoryAction(beforeDoc, afterUnitsDoc, 'ko'), '문서 단위 전환');
  const afterMatDoc = { ...beforeDoc, bodies: { b0: { material: 'steel' } } };
  assert.equal(describeHistoryAction(beforeDoc, afterMatDoc, 'ko'), '재질 변경');
});

test('#1980: Ctrl+K Enter executes 3D Sketch (including Korean IME), SKELETON/open-path-sweep labels are localized, and Pipe computes surface area', async () => {
  const { shouldSubmitPaletteEnter } = await import('../src/ui/Palette');
  const { SKETCH3D_COMMAND } = await import('../src/skeleton/useSkeletonEditor');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { computeMeshSurfaceAreaMm2, resolveBodySurfaceAreaMm2 } = await import('../src/ui/SelectionInspector');

  // 1. '3D 스케치' ranks sketch3d #1 in KO paletteList
  const allWith3d = [...commands, SKETCH3D_COMMAND];
  const rows = paletteList('3D 스케치', ctx, allWith3d, undefined, 'ko');
  assert.equal(rows[0]?.c.id, 'sketch3d');

  // 2. Enter executes normally AND during Korean IME composition commit (key='Process', code='Enter', isComposing=true)
  assert.equal(shouldSubmitPaletteEnter({ key: 'Enter', code: 'Enter', isComposing: false }, true), true);
  assert.equal(shouldSubmitPaletteEnter({ key: 'Process', code: 'Enter', isComposing: true, keyCode: 229 }, true), true);
  assert.equal(shouldSubmitPaletteEnter({ key: 'Process', code: 'NumpadEnter', isComposing: true, keyCode: 229 }, true), true);
  assert.equal(shouldSubmitPaletteEnter({ key: 'Process', code: 'Enter', isComposing: true, keyCode: 229 }, false), false);
  assert.equal(shouldSubmitPaletteEnter({ key: 'Enter', code: 'Enter', shiftKey: true }, true), false);

  // 3. 'Skeleton 1' and 'open-path-sweep' are localized cleanly in both KO and EN
  assert.equal(formatTreeFeatureLabel('Skeleton 1', 'ko'), '3D 패스 1');
  assert.equal(formatTreeFeatureLabel('Skeleton 1', 'en'), '3D Path 1');
  assert.equal(formatTreeFeatureLabel('open-path-sweep', 'ko'), '스윕');
  assert.equal(formatTreeFeatureLabel('open-path-sweep', 'en'), 'Sweep');

  // 4. Pipe / sweep surface area fallback computes exact area from triangle mesh when body.area & face.area are absent
  // Unit 10x10 square made of 2 right triangles -> exact area = 100 mm²
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  assert.equal(computeMeshSurfaceAreaMm2(positions, indices), 100);
  const pipeBody = {
    area: undefined,
    mesh: { positions, indices, faces: [{ area: 0 }] },
  } as unknown as Parameters<typeof resolveBodySurfaceAreaMm2>[0];
  assert.equal(resolveBodySurfaceAreaMm2(pipeBody), 100);
});
