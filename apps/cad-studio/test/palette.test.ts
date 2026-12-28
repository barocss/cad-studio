import test from 'node:test';
import assert from 'node:assert/strict';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, rectanglePart } from '@barocss/cad-model/doc';
import { paletteList, RECOMMENDED_PALETTE_COMMAND_IDS } from '../src/ui/paletteList';

// D157's fix: a command's keywords must not take another command's label. The Shaft's "fillet chamfer key groove …"
// made "fillet" + Enter open Shaft (Fillet unavailable with nothing picked sorts after it), failing 21 flow steps.
// Typing each command's own label, with nothing picked, gives that command first — over every command.
// (The six collisions older than R12c — pipe, sweep-curve, sheet-flange, frame, tube, move — cleared by the outer
// lane's ranking of a label first, O134: none waits.)
const WAITING = new Set<string>([]);

test('the palette: each command\'s label typed gives that command first (empty part, and a plate with nothing picked)', () => {
  for (const doc of [emptyDoc(), rectanglePart(64, 32, 8)]) {
    const ctx = { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, wrong: string[] = [];
    for (const c of commands) {
      const first = paletteList(c.label, ctx)[0]?.c;
      if (first?.id !== c.id && !WAITING.has(c.id)) wrong.push(`"${c.label}" opens ${first?.label ?? 'nothing'} (${first?.id})`);
    }
    assert.deepEqual(wrong, []);
  }
  // The flow's own palette words.
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  for (const [q, id] of [['fillet', 'fillet'], ['chamfer', 'chamfer'], ['hole', 'hole'], ['interference', 'interference'], ['spring', 'spring'], ['cam', 'cam'], ['sprocket', 'sprocket'], ['pulley', 'pulley'], ['coupling', 'coupling'], ['belt', 'belt-drive'], ['chain', 'belt-drive'], ['connector', 'connector'], ['shaft', 'shaft'], ['worm gear pair', 'worm-pair'], ['meshing gear', 'gear-mesh']] as const)
    assert.equal(paletteList(q, ctx)[0]?.c.id, id, q);
});

test('the palette: no word the browser flow types opens a drive or connector command it did not mean (R12c.6b, D161; R12c.7, D162)', async () => {
  // (Every `.palette input').fill('…')` in the flow, typed into an empty part and a plate: the first command found is never a
  // sprocket, pulley, belt or coupling unless the word names it.)
  const { readFileSync } = await import('node:fs'), { join } = await import('node:path');
  const flow = readFileSync(join(process.cwd(), 'test/browser-flow.mjs'), 'utf8'), words = [...new Set([...flow.matchAll(/\.palette input'\)\.fill\('([^']+)'\)/g)].map(m => m[1]))];
  const drives = new Set(['sprocket', 'pulley', 'belt-drive', 'coupling', 'connector']), wrong: string[] = [];
  for (const doc of [emptyDoc(), rectanglePart(64, 32, 8)]) {
    const ctx = { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
    for (const q of words) { const first = paletteList(q, ctx)[0]?.c; if (first && drives.has(first.id) && !/sprocket|pulley|belt|chain|coupling|connector/.test(q)) wrong.push(`"${q}" opens ${first.label}`); }
  }
  assert.ok(words.length > 30, String(words.length)); assert.deepEqual(wrong, []);
});

test('#982 Command Palette empty query returns curated recommended commands first (never blank)', () => {
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const rows = paletteList('', ctx, commands, undefined, 'ko');
  assert.ok(rows.length > 0, 'Empty query must return curated commands');
  assert.equal(rows[0]?.c.id, 'sketch');
  const topIds = rows.slice(0, 8).map(r => r.c.id);
  for (const expected of ['sketch', 'extrude', 'fillet', 'chamfer', 'hole']) {
    assert.ok(topIds.includes(expected), `Expected "${expected}" in top recommended commands: ${topIds.join(', ')}`);
  }
  assert.ok(RECOMMENDED_PALETTE_COMMAND_IDS.includes('workspace-open-assemble'));
  assert.ok(RECOMMENDED_PALETTE_COMMAND_IDS.includes('workspace-open-drawing'));
});

test('#1364 Command Palette exposes Import, New Document, and Project Documents & Versions in EN and KO', async () => {
  const { WORKSPACE_PALETTE_COMMANDS, resolveWorkspacePaletteTarget } = await import('../src/app/workspacePaletteCommands');
  const all = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };

  for (const [query, expectedId, locale] of [
    ['import', 'file-import', 'en'],
    ['가져오기', 'file-import', 'ko'],
    ['step', 'file-import', 'en'],
    ['new document', 'file-new-document', 'en'],
    ['새 문서', 'file-new-document', 'ko'],
    ['문서 목록', 'file-project-versions', 'ko'],
  ] as const) {
    const rows = paletteList(query, ctx, all, undefined, locale);
    assert.ok(
      rows.some(r => r.c.id === expectedId),
      `Expected "${expectedId}" for query "${query}" (${locale}), got: ${rows.slice(0, 5).map(r => r.c.id).join(', ')}`,
    );
  }
  assert.equal(resolveWorkspacePaletteTarget('file-import')?.subAction, 'file-import');
  assert.equal(resolveWorkspacePaletteTarget('file-new-document')?.subAction, 'file-new-document');
  assert.equal(resolveWorkspacePaletteTarget('file-project-versions')?.subAction, 'file-project-versions');
});

test('#1449 Command Palette matches Korean mold & parting aliases (금형, 파팅, 파팅 라인, 금형 분할)', async () => {
  const { WORKSPACE_PALETTE_COMMANDS } = await import('../src/app/workspacePaletteCommands');
  const all = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };

  for (const query of ['금형', '파팅', '파팅 라인', '금형 분할'] as const) {
    const rows = paletteList(query, ctx, all, undefined, 'ko');
    assert.ok(rows.length > 0, `Expected non-empty matches for KO query "${query}"`);
    assert.ok(
      rows.some(r => r.c.id === 'split-line' || r.c.id === 'split-face' || r.c.id === 'draft' || r.c.id === 'workspace-open-manufacture'),
      `Expected mold/parting command for "${query}", got: ${rows.slice(0, 5).map(r => r.c.id).join(', ')}`,
    );
  }
});

test('#1456 Command Palette lists and resolves all Export commands for both "내보내기" and "export"', async () => {
  const { WORKSPACE_PALETTE_COMMANDS, resolveWorkspacePaletteTarget } = await import('../src/app/workspacePaletteCommands');
  const all = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const expectedIds = [
    'export-step',
    'export-stl',
    'export-3mf',
    'export-dxf',
    'export-obj',
    'export-glb',
    'export-drawing-pdf',
    'export-drawing-svg',
    'export-send-to-slicer',
  ] as const;

  for (const [query, locale] of [['내보내기', 'ko'], ['export', 'en']] as const) {
    const rows = paletteList(query, ctx, all, undefined, locale);
    for (const id of expectedIds) {
      assert.ok(
        rows.some(r => r.c.id === id),
        `Expected "${id}" in palette results for "${query}" (${locale}), got: ${rows.slice(0, 12).map(r => r.c.id).join(', ')}`,
      );
    }
  }
  for (const id of expectedIds) {
    assert.equal(resolveWorkspacePaletteTarget(id)?.subAction, id);
  }
});

test('#1465 Command Palette exposes Configurations & Design Table for 구성 / 설계 테이블 / design table', async () => {
  const { WORKSPACE_PALETTE_COMMANDS, resolveWorkspacePaletteTarget } = await import('../src/app/workspacePaletteCommands');
  const all = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };

  for (const [query, locale] of [
    ['구성', 'ko'],
    ['설계 테이블', 'ko'],
    ['design table', 'en'],
    ['configuration', 'en'],
  ] as const) {
    const rows = paletteList(query, ctx, all, undefined, locale);
    assert.ok(
      rows.some(r => r.c.id === 'open-design-table'),
      `Expected open-design-table for "${query}" (${locale}), got: ${rows.slice(0, 5).map(r => r.c.id).join(', ')}`,
    );
  }
  assert.equal(resolveWorkspacePaletteTarget('open-design-table')?.subAction, 'open-design-table');
});

test('#1481 Command Palette matches Korean/English aliases for offset-face and replace-face', () => {
  const ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  for (const [query, locale] of [
    ['면 이동', 'ko'],
    ['move face', 'en'],
    ['push pull', 'en'],
  ] as const) {
    const rows = paletteList(query, ctx, commands, undefined, locale);
    assert.ok(
      rows.some(r => r.c.id === 'offset-face'),
      `Expected offset-face for "${query}" (${locale}), got: ${rows.slice(0, 6).map(r => r.c.id).join(', ')}`,
    );
  }
  for (const [query, locale] of [
    ['면 대체', 'ko'],
    ['replace face', 'en'],
  ] as const) {
    const rows = paletteList(query, ctx, commands, undefined, locale);
    assert.ok(
      rows.some(r => r.c.id === 'replace-face'),
      `Expected replace-face for "${query}" (${locale}), got: ${rows.slice(0, 6).map(r => r.c.id).join(', ')}`,
    );
  }
});

test('Wave 19B (#1500, #1502): Command Palette matches ECAD, IDF, PCB, KiCad, 기판, 인클로저, 스탠드오프, 킵아웃', async () => {
  const { WORKSPACE_PALETTE_COMMANDS } = await import('../src/app/workspacePaletteCommands');
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const allCmds = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  for (const query of ['ECAD', 'IDF', '기판', '인클로저', '스탠드오프', '킵아웃', 'PCB', 'KiCad']) {
    const res = paletteList(query, ctx, allCmds, undefined, 'ko');
    assert.ok(res.length > 0, `expected Command Palette results for "${query}", got 0`);
  }
  const autoEnc = paletteList('자동 인클로저', ctx, allCmds, undefined, 'ko');
  assert.ok(autoEnc.some(r => r.c.id === 'ecad-auto-enclosure'), 'expected ecad-auto-enclosure for "자동 인클로저"');
  const fitCheck = paletteList('정합 검사', ctx, allCmds, undefined, 'ko');
  assert.ok(fitCheck.some(r => r.c.id === 'ecad-fit-check'), 'expected ecad-fit-check for "정합 검사"');
});

test('Wave 26A (#1572): exact Korean query "면 회전" ranks pivot-face #1 ahead of "곡면 회전"', () => {
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const res = paletteList('면 회전', ctx, commands, undefined, 'ko', 'Design');
  assert.ok(res.length >= 1, 'expected results for "면 회전"');
  assert.equal(res[0]!.c.id, 'pivot-face', `expected pivot-face as #1 for exact query "면 회전", got "${res[0]!.c.id}"`);
});

test('#1913: Command Palette Korean aliases match 기준 평면, 채우기 패턴, and 나선', () => {
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const datumRows = paletteList('기준 평면', ctx, commands, undefined, 'ko', 'Design');
  assert.ok(
    datumRows.some(r => r.c.id === 'offset-plane'),
    `Expected offset-plane for "기준 평면", got: ${datumRows.slice(0, 6).map(r => r.c.id).join(', ')}`,
  );

  const fillRows = paletteList('채우기 패턴', ctx, commands, undefined, 'ko', 'Design');
  assert.ok(
    fillRows.some(r => r.c.id === 'fill-feature-pattern'),
    `Expected fill-feature-pattern for "채우기 패턴", got: ${fillRows.slice(0, 6).map(r => r.c.id).join(', ')}`,
  );

  const helixRows = paletteList('나선', ctx, commands, undefined, 'ko', 'Design');
  assert.ok(
    helixRows.some(r => r.c.id === 'coil' || r.c.id === 'smooth-screw'),
    `Expected coil or smooth-screw for "나선", got: ${helixRows.slice(0, 6).map(r => r.c.id).join(', ')}`,
  );
});

test('#1876: Command Palette matches Korean draft synonym 구배 and categorizes workspace/export commands accurately', async () => {
  const { resolvePaletteCategoryTag } = await import('../src/ui/Palette');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const draftRows = paletteList('구배', ctx, commands, undefined, 'ko', 'Design');
  assert.ok(
    draftRows.some(r => r.c.id === 'draft'),
    `Expected draft for "구배", got: ${draftRows.slice(0, 6).map(r => r.c.id).join(', ')}`,
  );

  const trKo = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof resolvePaletteCategoryTag>[1];
  assert.equal(resolvePaletteCategoryTag({ id: 'export-step', group: 'inspect' } as Command, trKo), studioT('ko', 'palette.cat.file'));
  assert.equal(resolvePaletteCategoryTag({ id: 'file-import', group: 'inspect' } as Command, trKo), studioT('ko', 'palette.cat.file'));
  assert.equal(resolvePaletteCategoryTag({ id: 'robot-export-urdf-mjcf', group: 'inspect' } as Command, trKo), studioT('ko', 'palette.cat.file'));
  assert.equal(resolvePaletteCategoryTag({ id: 'workspace-open-assemble', group: 'inspect' } as Command, trKo), studioT('ko', 'palette.cat.assembly'));
  assert.equal(resolvePaletteCategoryTag({ id: 'workspace-open-drawing', group: 'inspect' } as Command, trKo), studioT('ko', 'workspace.draw'));
  assert.equal(resolvePaletteCategoryTag({ id: 'workspace-open-simulate', group: 'inspect' } as Command, trKo), studioT('ko', 'workspace.simulate'));
  assert.equal(resolvePaletteCategoryTag({ id: 'workspace-open-manufacture', group: 'inspect' } as Command, trKo), studioT('ko', 'workspace.manufacture'));

  const { localizedCommandTooltipLabel } = await import('../src/ui/commandI18n');
  assert.equal(localizedCommandTooltipLabel({ id: 'assembly-steps', label: 'Assembly steps' } as Command, trKo), '어셈블리 단계');
});

test('#1770: Korean "메시" matches key mesh commands identically to English "mesh"', () => {
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const koIds = new Set(paletteList('메시', ctx, commands, undefined, 'ko', 'Design').map(r => r.c.id));
  const enIds = new Set(paletteList('mesh', ctx, commands, undefined, 'en', 'Design').map(r => r.c.id));
  for (const id of ['decimate', 'fit-mesh-section', 'hollow', 'lattice', 'split-bed', 'convert-mesh-to-cad']) {
    if (enIds.has(id)) {
      assert.ok(koIds.has(id), `Expected Korean "메시" palette query to include "${id}" (got: ${[...koIds].join(', ')})`);
    }
  }
});

test('#1734: Command Palette indexes DFM/제조성/구배/언더컷/두께 and ranks Simulate (FEA) ahead of defeature', async () => {
  const { WORKSPACE_PALETTE_COMMANDS } = await import('../src/app/workspacePaletteCommands');
  const all = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };

  for (const q of ['DFM', '제조성', '구배', '언더컷', '벽 두께']) {
    const res = paletteList(q, ctx, all, undefined, 'ko', 'Design');
    assert.ok(res.length > 0, `expected non-empty palette matches for "${q}"`);
  }
  const feaRows = paletteList('FEA', ctx, all, undefined, 'ko', 'Design');
  assert.equal(feaRows[0]?.c.id, 'workspace-open-simulate', `expected FEA to rank workspace-open-simulate #1, got: ${feaRows.slice(0, 5).map(r => r.c.id).join(', ')}`);
});

test('#1749 & #1736: Korean "레스트" finds plastic-rest and "서피스"/"곡면" match surface commands including replace-face', () => {
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const restIds = new Set(paletteList('레스트', ctx, commands, undefined, 'ko', 'Design').map(r => r.c.id));
  assert.ok(restIds.has('plastic-rest'), `Expected "레스트" to match plastic-rest, got: ${[...restIds].join(', ')}`);

  const surfaceKoIds = new Set(paletteList('서피스', ctx, commands, undefined, 'ko', 'Design').map(r => r.c.id));
  const curvedKoIds = new Set(paletteList('곡면', ctx, commands, undefined, 'ko', 'Design').map(r => r.c.id));
  for (const id of ['thicken', 'sew', 'surface-patch', 'ruled-surface', 'offset-surface', 'extend-surface', 'replace-face', 'reverse-surface', 'cap-surface']) {
    assert.ok(surfaceKoIds.has(id), `Expected "서피스" to include "${id}", got: ${[...surfaceKoIds].join(', ')}`);
    assert.ok(curvedKoIds.has(id), `Expected "곡면" to include "${id}", got: ${[...curvedKoIds].join(', ')}`);
  }
});

test('#1752 & #1984/#1985: Korean "셸"/"직사각형 패턴"/"사각형 패턴" palette aliases, thicken slider cap <= 200', async () => {
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const shellIds = new Set(paletteList('셸', ctx, commands, undefined, 'ko', 'Design').map(r => r.c.id));
  assert.ok(shellIds.has('shell'), `Expected "셸" to match shell, got: ${[...shellIds].join(', ')}`);

  for (const q of ['직사각형 패턴', '사각형 패턴']) {
    const ids = new Set(paletteList(q, ctx, commands, undefined, 'ko', 'Design').map(r => r.c.id));
    assert.ok(ids.has('linear-pattern'), `Expected "${q}" to match linear-pattern, got: ${[...ids].join(', ')}`);
  }

  const { resolveHudQuickSliderFallbackMax } = await import('../src/ui/hudDomainGuards');
  assert.equal(resolveHudQuickSliderFallbackMax({ cmdId: 'thicken', fieldKey: 'thickness', curNum: 999999, previewError: false }), 200);
  assert.equal(resolveHudQuickSliderFallbackMax({ cmdId: 'thicken', fieldKey: 't', curNum: 9999, previewError: false }), 200);
  assert.equal(resolveHudQuickSliderFallbackMax({ cmdId: 'thicken', fieldKey: 'thickness', curNum: 999999, previewError: true }), 25);
});

test('#1775 & #1728: Korean "패스너"/"파스너" find fasteners and "공구"/"포스트"/"절삭 시뮬레이션" find CAM commands', async () => {
  const { WORKSPACE_PALETTE_COMMANDS } = await import('../src/app/workspacePaletteCommands');
  const all = [...commands, ...WORKSPACE_PALETTE_COMMANDS];
  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };

  for (const q of ['패스너', '파스너']) {
    const ids = new Set(paletteList(q, ctx, all, undefined, 'ko', 'Design').map(r => r.c.id));
    assert.ok(ids.has('fastener') || ids.has('eye-bolt') || ids.has('wing-nut') || ids.has('face-thread'),
      `Expected "${q}" to match fastener commands, got: ${[...ids].join(', ')}`);
  }

  for (const q of ['공구', '포스트', '절삭 시뮬레이션']) {
    const ids = new Set(paletteList(q, ctx, all, undefined, 'ko', 'Design').map(r => r.c.id));
    assert.ok(ids.has('manufacture-toolpath'),
      `Expected "${q}" to match manufacture-toolpath, got: ${[...ids].join(', ')}`);
  }
});
