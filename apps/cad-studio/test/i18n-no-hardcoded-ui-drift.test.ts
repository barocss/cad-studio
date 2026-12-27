import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import type tsType from 'typescript';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
const nodeRequire = createRequire(path.join(process.cwd(), 'package.json'));
const ts = nodeRequire('typescript') as typeof tsType;
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import { formatTreeFeatureLabel } from '../src/i18n/fieldsRibbonI18n';
import { formatSelectionContext } from '../src/app/commandPrereq';
import { bodySelectionQuery } from '../src/app/bodySelectionQuery';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { createStudioHistoryControls, describeHistoryAction } from '../src/state/studioHistoryControls';
import { CMD_HINT_I18N_KEY, CMD_LABEL_I18N_KEY } from '../src/ui/commandI18n';
import { FilletTypeFields } from '../src/ui/FilletTypeFields';
import { InstanceInspector } from '../src/ui/InstanceInspector';
import { InstancePanel } from '../src/ui/InstancePanel';
import { ModelTools } from '../src/ui/ModelTools';
import { NodeEditor } from '../src/ui/NodeEditor';
import { StudioNoticeStack } from '../src/ui/StudioNoticeStack';
import { NavigationPreferencesPanel } from '../src/ui/NavigationPreferencesDialog';
import { DEFAULT_NAVIGATION_PREFERENCES } from '../src/viewport/navigationPreferences';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { ViewportStatusBar } from '../src/ui/ViewportStatusBar';
import { SketchPlanePickerOverlay } from '../src/ui/SketchPlanePickerOverlay';
import { FeatureFailureNotice } from '../src/ui/FeatureFailureNotice';
import { Hud } from '../src/ui/Hud';
import { filletPickFailure } from '../src/app/filletPickFailure';
import { newFilletActive } from '../src/app/filletFamily';
import { formatSectionViewSummary } from '../src/app/namedSectionViews';
import { createValueStore } from '../src/state/valueStore';
import { DOMAIN_INLINE_COMMAND_IDS } from '../src/app/designRibbonDomains';
import { StepExportPanel } from '../src/files/StepExportPanel';
import { createStepPreparation } from '../src/files/stepExportPreparation';
import { createHistoryFeatureApply } from '../src/state/historyFeatureApply';
import type { ModelExportController } from '../src/files/useModelExports';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

/** Core interactive UI files locked to zero hardcoded English `data-tip` / `data-tip-desc`. */
const DATA_TIP_GUARDED_FILES = [
  'ui/Hud.tsx',
  'ui/SelectionInspector.tsx',
  'ui/SketchToolDock.tsx',
  'ui/sketchDock/SketchDockDrawTools.tsx',
  'ui/sketchDock/SketchDockModifyAndConstraintsMenu.tsx',
  'ui/sketchDock/SketchDockContextBars.tsx',
  'ui/sketchDock/SketchDockCornerAndTransformPills.tsx',
  'ui/sketchDock/SketchDockPatternAndAdvancePills.tsx',
  'ui/StudioTopBar.tsx',
  'ui/ModelTools.tsx',
  'ui/ViewDisplayControls.tsx',
  'ui/SectionBar.tsx',
  'ui/SketchOutlineTools.tsx',
  'ui/SketchPanel.tsx',
  'ui/BodyBrowserRows.tsx',
  'ui/BrowserGeometryRows.tsx',
  'ui/DesignHistory.tsx',
  'ui/ExportMenu.tsx',
  'ui/LeftNavigationPanel.tsx',
  'ui/MeasurementInspector.tsx',
  'ui/MultiBodyInspector.tsx',
  'ui/ExplodeButton.tsx',
  'ui/ContactStopControl.tsx',
  'ui/SketchTextSection.tsx',
  'ui/ParametersPanel.tsx',
  'ui/ToolsTray.tsx',
  'ui/TemplatePicker.tsx',
  'ui/ToolButton.tsx',
] as const;

/** Swept controllers/hooks/UI files locked to zero hardcoded English `setToast(...)`. */
const TOAST_GUARDED_FILES = [
  'app/commandReferencePicking.ts',
  'app/healthQuickFix.ts',
  'app/controllers/StudioInspectorColumn.tsx',
  'app/controllers/useStudioSessionController.ts',
  'app/controllers/session/useStudioCoreBootstrap.ts',
  'app/controllers/session/useStudioDocumentLifecycle.ts',
  'app/controllers/session/useStudioEvaluationAndCommits.ts',
  'app/controllers/session/useStudioTnpAndCommands.ts',
  'app/controllers/session/useStudioSketchAndGestures.ts',
  'app/controllers/session/useStudioPickingAndDocuments.ts',
  'app/controllers/session/useStudioWorkspaceAndExport.ts',
  'app/controllers/session/useStudioPrintAndKeyboard.ts',
  'app/controllers/session/useStudioSimulationAndHandles.ts',
  'app/controllers/session/useStudioViewportAndBrowser.ts',
  'app/controllers/session/useStudioSweepAndEdgeActions.ts',
  'app/controllers/session/useStudioVersionAndHud.ts',
  'app/controllers/session/useStudioTabsAndLabs.ts',
  'viewport/useViewportPicking.ts',
  'viewport/useRenderPlayback.ts',
  'viewport/usePlacedCandidatePreview.ts',
  'sketch/useSketchActions.ts',
  'ui/DirectInspector.tsx',
  'ui/HistoryFeatureEditor.tsx',
  'ui/InstanceInspector.tsx',
  'ui/TemplateGalleryModal.tsx',
] as const;

/** User-facing refusal helpers locked to zero hardcoded English `refuse(...)`. */
const REFUSE_GUARDED_FILES = [
  'app/bodySelectionQuery.ts',
  'app/launchDerivedSketch.ts',
  'app/useAlignHistoryPreview.ts',
  'sketch/insetSourceReview.ts',
] as const;

/** Core chrome files locked to zero hardcoded English `title="..."` attributes. */
const TITLE_GUARDED_FILES = [
  'ui/Hud.tsx',
  'ui/SelectionInspector.tsx',
  'ui/SketchToolDock.tsx',
  'ui/sketchDock/SketchDockDrawTools.tsx',
  'ui/sketchDock/SketchDockModifyAndConstraintsMenu.tsx',
  'ui/sketchDock/SketchDockContextBars.tsx',
  'ui/sketchDock/SketchDockCornerAndTransformPills.tsx',
  'ui/sketchDock/SketchDockPatternAndAdvancePills.tsx',
  'ui/StudioTopBar.tsx',
  'ui/SketchMarks.tsx',
] as const;

const HAS_ENGLISH_WORD = /[A-Za-z]{2,}/;
const TECHNICAL_OR_SHORTCUT_TOKEN = /^(?:[a-z0-9_.:/-]+|[A-Z0-9_]+|#?[0-9a-fA-F]{3,8}|(?:Ctrl|Alt|Shift|Cmd|Meta|Esc|Tab|Enter|Space|Del|Backspace|Home|End|F\d+|⌘|⇧|⌥|⌃|\+|\/|\s|-)+|mm|cm|m|deg|rad|kg|g|MPa|GPa|Hz|ms|fps|px|pt|%|°|Ø|R|X|Y|Z|XY|XZ|YZ|2D|3D|CAD|STEP|STL|OBJ|DXF|SVG|PDF|IGES|GLTF|GLB|JSON|CSV|BOM|URL|API|HTTP|HTTPS|OK|ID|N\/A|ON|OFF|AO|GPU|WebGPU|B-Rep|BREP|NURBS|G0|G1|G2)$/i;

function isHardcodedUserEnglish(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return false;
  if (!HAS_ENGLISH_WORD.test(trimmed)) return false;
  if (TECHNICAL_OR_SHORTCUT_TOKEN.test(trimmed)) return false;
  return true;
}

function parseSource(relPath: string): tsType.SourceFile {
  const fullPath = path.join(SRC_ROOT, relPath);
  const code = fs.readFileSync(fullPath, 'utf8');
  return ts.createSourceFile(
    fullPath,
    code,
    ts.ScriptTarget.Latest,
    true,
    relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function lineOf(sf: tsType.SourceFile, node: tsType.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function isLocalizedCall(node: tsType.Node, sf: tsType.SourceFile): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression.getText(sf);
  return /^(?:t|studioT|translate)$/.test(callee);
}

/** Collect any string/template literals inside an expression that are NOT arguments to a translator call (`t`/`studioT`/`translate`). */
function collectUntranslatedLiterals(node: tsType.Node, sf: tsType.SourceFile, out: string[] = []): string[] {
  if (isLocalizedCall(node, sf)) return out;
  // Ignore property keys (`{ title: ... }`) and `className`/`auditId`/discriminant comparisons (`x === 'foo'`)
  if (ts.isPropertyAssignment(node)) {
    // Only inspect user-visible toast/notice text keys when inside object literals
    const propName = node.name.getText(sf).replace(/^['"]|['"]$/g, '');
    if (propName === 'title' || propName === 'hint' || propName === 'label' || propName === 'desc') {
      collectUntranslatedLiterals(node.initializer, sf, out);
    }
    return out;
  }
  if (ts.isBinaryExpression(node) && (
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
    || node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
    || node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
    || node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
  )) {
    return out;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (isHardcodedUserEnglish(node.text)) out.push(node.text);
    return out;
  }
  if (ts.isTemplateExpression(node)) {
    const staticParts = [node.head.text, ...node.templateSpans.map(s => s.literal.text)]
      .join(' ')
      .replace(/\b(?:mm|cm|deg|rad|kg|MPa|GPa|Hz|ms|fps|px|pt)\b/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (isHardcodedUserEnglish(staticParts)) out.push(node.getText(sf));
    for (const span of node.templateSpans) collectUntranslatedLiterals(span.expression, sf, out);
    return out;
  }
  if (ts.isConditionalExpression(node)) {
    collectUntranslatedLiterals(node.whenTrue, sf, out);
    collectUntranslatedLiterals(node.whenFalse, sf, out);
    return out;
  }
  ts.forEachChild(node, child => collectUntranslatedLiterals(child, sf, out));
  return out;
}

function walkSrcFiles(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkSrcFiles(p, out);
    else if (/\.(ts|tsx)$/.test(ent.name) && !ent.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

function withMockLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

test('i18n guard [1]: zero hardcoded English data-tip / data-tip-desc in swept core UI files', () => {
  const violations: string[] = [];
  for (const rel of DATA_TIP_GUARDED_FILES) {
    const sf = parseSource(rel);
    const visit = (node: tsType.Node) => {
      if (ts.isJsxAttribute(node)) {
        const attr = node.name.getText(sf);
        if (attr === 'data-tip' || attr === 'data-tip-desc') {
          const init = node.initializer;
          if (init && ts.isStringLiteral(init) && isHardcodedUserEnglish(init.text)) {
            violations.push(`${rel}:${lineOf(sf, node)} ${attr}="${init.text}"`);
          } else if (init && ts.isJsxExpression(init) && init.expression) {
            const leaks = collectUntranslatedLiterals(init.expression, sf);
            for (const leak of leaks) {
              violations.push(`${rel}:${lineOf(sf, node)} ${attr}={... "${leak}" ...}`);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(violations, [], `Hardcoded English data-tip/data-tip-desc detected:\n${violations.join('\n')}`);
});

test('i18n guard [2]: zero hardcoded English setToast(...) in swept controllers, sketch, viewport & UI files', () => {
  const violations: string[] = [];
  for (const rel of TOAST_GUARDED_FILES) {
    const sf = parseSource(rel);
    const visit = (node: tsType.Node) => {
      if (ts.isCallExpression(node) && /(?:^|\.)setToast$/.test(node.expression.getText(sf)) && node.arguments.length > 0) {
        for (const arg of node.arguments) {
          const leaks = collectUntranslatedLiterals(arg, sf);
          for (const leak of leaks) {
            violations.push(`${rel}:${lineOf(sf, node)} setToast(... "${leak}" ...)`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(violations, [], `Hardcoded English setToast() detected:\n${violations.join('\n')}`);
});

test('i18n guard [3]: zero hardcoded English refuse(...) in user-facing refusal helpers', () => {
  const violations: string[] = [];
  for (const rel of REFUSE_GUARDED_FILES) {
    const sf = parseSource(rel);
    const visit = (node: tsType.Node) => {
      if (ts.isCallExpression(node) && /(?:^|\.)refuse$/.test(node.expression.getText(sf)) && node.arguments.length > 0) {
        // Inspect first argument (reason / notice object) — skip internal code enum second arg
        const leaks = collectUntranslatedLiterals(node.arguments[0], sf);
        for (const leak of leaks) {
          violations.push(`${rel}:${lineOf(sf, node)} refuse("${leak}")`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(violations, [], `Hardcoded English refuse() detected:\n${violations.join('\n')}`);
});

test('i18n guard [4]: zero hardcoded English title attributes in core interactive chrome', () => {
  const violations: string[] = [];
  for (const rel of TITLE_GUARDED_FILES) {
    const sf = parseSource(rel);
    const visit = (node: tsType.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'title') {
        const init = node.initializer;
        if (init && ts.isStringLiteral(init) && isHardcodedUserEnglish(init.text)) {
          violations.push(`${rel}:${lineOf(sf, node)} title="${init.text}"`);
        } else if (init && ts.isJsxExpression(init) && init.expression) {
          const leaks = collectUntranslatedLiterals(init.expression, sf);
          for (const leak of leaks) {
            violations.push(`${rel}:${lineOf(sf, node)} title={... "${leak}" ...}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(violations, [], `Hardcoded English title attribute detected:\n${violations.join('\n')}`);
});

test('i18n guard [5]: zero inline locale === "ko" UI string maps across apps/cad-studio/src', () => {
  const violations: string[] = [];
  const files = walkSrcFiles(SRC_ROOT);
  const inlineKoRe = /\blocale\s*===\s*['"]ko['"]\s*\?\s*['"`]/;
  for (const fullPath of files) {
    const rel = path.relative(SRC_ROOT, fullPath);
    if (rel === 'i18n/studioI18n.ts') continue;
    const lines = fs.readFileSync(fullPath, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (inlineKoRe.test(line)) {
        violations.push(`${rel}:${idx + 1} ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(violations, [], `Inline locale === 'ko' string maps are forbidden (use en.json/ko.json):\n${violations.join('\n')}`);
});

test('i18n guard [6]: 100% EN/KO key parity, placeholder parity & KO runtime behavior', () => {
  const enEntries = enLocale as Record<string, string>;
  const koEntries = koLocale as Record<string, string>;
  const enKeys = Object.keys(enEntries).sort();
  const koKeys = Object.keys(koEntries).sort();
  assert.deepEqual(enKeys, koKeys, 'en.json and ko.json must have 100% identical keys');

  const placeholderList = (s: string) => [...s.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m => m[1]).sort();
  const mismatches: string[] = [];
  for (const key of enKeys) {
    assert.ok(enEntries[key].trim().length > 0, `Empty EN string for key "${key}"`);
    assert.ok(koEntries[key].trim().length > 0, `Empty KO string for key "${key}"`);
    const enPh = placeholderList(enEntries[key]).join(',');
    const koPh = placeholderList(koEntries[key]).join(',');
    if (enPh !== koPh) mismatches.push(`${key}: EN={${enPh}} vs KO={${koPh}}`);
  }
  assert.deepEqual(mismatches, [], `Placeholder mismatch between en.json and ko.json:\n${mismatches.join('\n')}`);

  // Runtime KO verification for newly localized helpers
  const ctxKoEmpty = withMockLocale('ko', () => formatSelectionContext({ faces: [], edges: [], bodies: [] }, 4, 18));
  assert.equal(ctxKoEmpty.label, '선택 없음 · 4/18 사용 가능');
  const ctxKoPicked = withMockLocale('ko', () => formatSelectionContext(
    { faces: [{ body: 0, face: 0 }], edges: [{ body: 0, edge: 1 }, { body: 0, edge: 2 }], bodies: [] },
    11,
    18,
  ));
  assert.equal(ctxKoPicked.label, '면 1개, 모서리 2개 · 11/18 사용 가능');

  const queryKo = withMockLocale('ko', () => bodySelectionQuery(emptyDoc(), [], { name: '', material: { kind: 'any' } }));
  assert.equal(queryKo.reasonCode, 'empty-query');
  assert.equal(queryKo.reason, '이름 조건을 입력하거나 재질 조건을 선택하세요.');
});

test('i18n guard [7]: dynamic KO tooltips (Undo/Redo, Solid Ribbon, split carets) & Inspector Planar/Curved labels', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };

  withMockLocale('ko', () => {
    const emptyHist = createStudioHistoryControls({
      document: { current: doc, undo: [], redo: [], replay: () => {} },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
    });
    assert.equal(emptyHist.undo.text, '실행 취소할 항목 없음');
    assert.equal(emptyHist.redo.text, '다시 실행할 항목 없음');

    const ribbonHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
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
      ),
    );
    const tipMatches = [...ribbonHtml.matchAll(/data-tip="([^"]+)"/g)].map(m => m[1]);
    assert.ok(tipMatches.length >= 25, `expected >= 25 ribbon data-tips, got ${tipMatches.length}`);
    const nonKoTips = tipMatches.filter(tip => !/[가-힣]/.test(tip));
    assert.deepEqual(nonKoTips, [], `Non-Korean data-tip found in KO Design/Solid ribbon: ${nonKoTips.join(', ')}`);
    const descMatches = [...ribbonHtml.matchAll(/data-tip-desc="([^"]+)"/g)].map(m => m[1]);
    assert.ok(descMatches.length >= 25, `expected >= 25 ribbon data-tip-desc, got ${descMatches.length}`);
    const nonKoDescs = descMatches.filter(desc => !/[가-힣]/.test(desc));
    assert.deepEqual(nonKoDescs, [], `Non-Korean data-tip-desc found in KO Design/Solid ribbon: ${nonKoDescs.join(' | ')}`);
    assert.doesNotMatch(ribbonHtml, /data-tip="[^"]*options"/);
    assert.match(ribbonHtml, /data-tip="스케치 옵션"/);
    assert.match(ribbonHtml, /data-tip="돌출 옵션"/);
    assert.match(ribbonHtml, /data-tip="면 오프셋"/);

    // #356 permanent parity guard: every command in CMD_LABEL_I18N_KEY MUST have a KO hint in CMD_HINT_I18N_KEY
    const labelIds = Object.keys(CMD_LABEL_I18N_KEY).sort();
    const hintIds = Object.keys(CMD_HINT_I18N_KEY).sort();
    assert.deepEqual(hintIds, labelIds, 'CMD_HINT_I18N_KEY must cover 100% of CMD_LABEL_I18N_KEY');
    const koEntries = koLocale as Record<string, string>;
    for (const id of labelIds) {
      const hintKey = CMD_HINT_I18N_KEY[id];
      const koHint = koEntries[hintKey] ?? '';
      assert.ok(/[가-힣]/.test(koHint), `Command "${id}" -> "${hintKey}" must resolve to Korean hint, got "${koHint}"`);
    }

    // SelectionInspector planar face type renders '평면'
    const planarFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
    assert.ok(planarFaceIdx >= 0, 'expected planar face on starter body');
    const faceHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SelectionInspector, {
          model: { doc, evaluated: doc, bodies: ev.bodies, fresh: true, busy: false, massReady: true },
          selection: { faces: [{ body: 0, face: planarFaceIdx }], edges: [], bodies: [] },
          materialSettings: { material: 'steel', setMaterial: () => {} },
          display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
          changes: {
            commit: () => true,
            setSelection: () => {},
            edgesToCurves: () => {},
            loadBendTable: async () => {},
            setFlatView: () => {},
            setCutListView: () => {},
            separate: () => {},
          },
        }),
      ),
    );
    assert.match(faceHtml, /<b>평면<\/b>/);
    assert.doesNotMatch(faceHtml, /<b>Planar<\/b>/);
  });
});

test('i18n guard [8]: KO Undo/Redo history actions & tooltips localize every action kind without EN mixing (#355)', () => {
  const base = starterDoc();
  const extrudeAdded = {
    ...base,
    nodes: [...base.nodes, { kind: 'extrude', profile: 0, height: 15 }],
  } as unknown as typeof base;
  const extrudeEdited = {
    ...extrudeAdded,
    nodes: extrudeAdded.nodes.map((n, i) => (i === extrudeAdded.nodes.length - 1 ? { ...n, height: 22 } : n)),
  } as unknown as typeof base;
  const frozenBase = {
    ...base,
    nodes: [...base.nodes, { kind: 'base-feature', id: 'bf1', body: {} }],
  } as unknown as typeof base;
  const bodyLookDoc = { ...base, bodies: { b0: { color: '#ff0000' } } } as unknown as typeof base;
  const bodyRenameDoc = { ...bodyLookDoc, bodies: { b0: { color: '#ff0000', name: '테스트판금' } } } as unknown as typeof base;
  const paramOne = { ...base, parameters: { ...base.parameters, wall: 3 } };
  const paramTwo = { ...base, parameters: { ...base.parameters, wall: 3, height: 20 } };
  const drawView = { ...base, drawing: { views: [{ id: 'v1', x: 10, y: 20 }] } } as unknown as typeof base;
  const drawDim = { ...drawView, drawing: { ...drawView.drawing, dimensions: [{ id: 'd1' }] } } as unknown as typeof base;
  const drawScale = { ...drawDim, drawing: { ...drawDim.drawing, scale: '1:2' } } as unknown as typeof base;
  const drawSheet = { ...drawScale, drawing: { ...drawScale.drawing, sheet: 'A3' } } as unknown as typeof base;
  const drawOther = { ...drawSheet, drawing: { ...drawSheet.drawing, note: 'hi' } } as unknown as typeof base;
  const mateAdd = { ...base, mates: [{ id: 'm1', kind: 'fixed' }] } as unknown as typeof base;
  const mateEdit = { ...base, mates: [{ id: 'm1', kind: 'revolute' }] } as unknown as typeof base;
  const instAdd = { ...base, instances: [{ id: 'i1', x: 0 }] } as unknown as typeof base;
  const instEdit = { ...base, instances: [{ id: 'i1', x: 10 }] } as unknown as typeof base;
  const renderApp = { ...base, render: { appearances: { b0: 'gold' } } } as unknown as typeof base;
  const renderEnv = { ...base, render: { env: 'studio' } } as unknown as typeof base;
  const procNamed = { ...base, process: 'cnc' } as unknown as typeof base;
  const procCleared = { ...procNamed, process: undefined } as unknown as typeof base;
  const directEdit = { ...base, direct: { id: 'd1' } } as unknown as typeof base;

  withMockLocale('ko', () => {
    assert.equal(describeHistoryAction(base, extrudeAdded), '돌출 15 mm');
    assert.equal(describeHistoryAction(extrudeAdded, extrudeEdited), '돌출 22 mm 편집');
    assert.equal(describeHistoryAction(extrudeAdded, base), '돌출 15 mm 삭제');
    assert.equal(describeHistoryAction(base, frozenBase), '이력 제거');
    assert.equal(describeHistoryAction(base, bodyLookDoc), '바디 외관');
    assert.equal(describeHistoryAction(bodyLookDoc, bodyRenameDoc), '바디 이름 변경');
    assert.equal(describeHistoryAction(base, paramOne), '매개변수 wall = 3');
    assert.equal(describeHistoryAction(base, paramTwo), '매개변수 2개');
    assert.equal(describeHistoryAction(base, drawView), '도면 뷰 이동');
    assert.equal(describeHistoryAction(drawView, drawDim), '도면 치수');
    assert.equal(describeHistoryAction(drawDim, drawScale), '도면 축척 변경');
    assert.equal(describeHistoryAction(drawScale, drawSheet), '도면 시트');
    assert.equal(describeHistoryAction(drawSheet, drawOther), '도면 편집');
    assert.equal(describeHistoryAction(base, mateAdd), '메이트 추가');
    assert.equal(describeHistoryAction(mateAdd, mateEdit), '메이트 편집');
    assert.equal(describeHistoryAction(mateEdit, base), '메이트 제거');
    assert.equal(describeHistoryAction(base, instAdd), '어셈블리 부품 배치');
    assert.equal(describeHistoryAction(instAdd, instEdit), '어셈블리 부품 편집');
    assert.equal(describeHistoryAction(instEdit, base), '어셈블리 부품 제거');
    assert.equal(describeHistoryAction(base, renderApp), '재질 지정');
    assert.equal(describeHistoryAction(base, renderEnv), '렌더 설정');
    assert.equal(describeHistoryAction(base, procNamed), '제조 공정 (cnc)');
    assert.equal(describeHistoryAction(procNamed, procCleared), '제조 공정');
    assert.equal(describeHistoryAction(base, directEdit), '직접 편집');
    assert.equal(describeHistoryAction(base, base), '변경');

    const controls = createStudioHistoryControls({
      document: { current: renderApp, undo: [{ doc: base }], redo: [{ doc: paramTwo }], replay: () => {} },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
    });
    assert.equal(controls.undo.text, '실행 취소: 재질 지정');
    assert.equal(controls.redo.text, '다시 실행: 매개변수 2개');
  });

  // EN defaults stay byte-identical
  assert.equal(describeHistoryAction(base, extrudeAdded, 'en'), 'Extrude 15 mm');
  assert.equal(describeHistoryAction(base, paramOne, 'en'), 'parameter wall = 3');
  assert.equal(describeHistoryAction(base, paramTwo, 'en'), '2 parameters');
  assert.equal(describeHistoryAction(base, renderApp, 'en'), 'material assignment');
  assert.equal(describeHistoryAction(base, directEdit, 'en'), 'direct edit');
});

test('i18n guard [9]: KO PR #360/#361 chrome — statusBar repeat tooltip, StepExportPanel mesh InfoTip & FilletTypeFields (#362)', () => {
  const base = starterDoc();

  withMockLocale('ko', () => {
    // 1. ViewportStatusBar repeat button tooltip & aria-label
    const statusKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ViewportStatusBar, {
          doc: base,
          bodies: [],
          shownBodies: [],
          selection: { faces: [], edges: [], bodies: [] },
          ortho: false,
          modelUnavailable: false,
          busy: false,
          slow: false,
          fresh: true,
          lastMs: 8,
          hasInstances: false,
          viewportInstances: [],
          instanceEntries: new Map(),
          placedBusy: false,
          quickMeasurementEnabled: false,
          cursorSink: { current: null },
          compactNav: true,
          repeatCommand: {
            target: { kind: 'command', commandId: 'sketch3d', label: '3D sketch', icon: 'polyline' },
            shortcut: 'Shift+R',
            onRepeat: () => {},
          },
        }),
      ),
    );
    assert.ok(statusKo.includes('title="3D 스케치 반복 ('), `KO statusBar repeat title drifted: ${statusKo}`);
    assert.ok(statusKo.includes('aria-label="3D 스케치 반복 ('), `KO statusBar repeat aria-label drifted: ${statusKo}`);
    assert.equal(statusKo.includes('Repeat '), false, 'KO statusBar repeat must not contain English "Repeat " prefix');

    // 2. StepExportPanel mesh InfoTip
    const controller = {
      editablePreview: null,
      stepPreview: {
        stage: 'ready',
        name: 'MeshPart',
        profile: 'AP214',
        rootScope: 'all',
        meshes: 'auto',
        hasMeshes: true,
        losses: [],
      },
      clearStepAsk: () => {},
      exportStepFile: async () => {},
      downloadStep: () => {},
    } as unknown as ModelExportController;
    const stepKo = renderToStaticMarkup(
      createElement(StudioLocaleProvider, null, createElement(StepExportPanel, { controller })),
    );
    assert.ok(stepKo.includes('메시 내보내기'), `KO StepExportPanel mesh InfoTip title missing: ${stepKo}`);
    assert.equal(stepKo.includes('Mesh export'), false, 'KO StepExportPanel must not leak "Mesh export"');
    assert.equal(stepKo.includes('Auto uses planar faces'), false, 'KO StepExportPanel must not leak EN mesh tip desc');

    // 3. FilletTypeFields fixed & editable modes
    const fixedKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FilletTypeFields, { type: 'edge', mode: 'varying', continuity: 'g2', fixed: true }),
      ),
    );
    for (const expected of ['유형', '모서리', '반지름 모드', '가변', '단면', '곡률 (G2)']) {
      assert.ok(fixedKo.includes(expected), `KO FilletTypeFields (fixed) missing "${expected}": ${fixedKo}`);
    }
    for (const leaked of ['>Type<', '>Edge<', '>Radius mode<', '>Varying<', '>Section<', '>Curvature (G2)<']) {
      assert.equal(fixedKo.includes(leaked), false, `KO FilletTypeFields (fixed) leaked EN "${leaked}"`);
    }

    const conicKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FilletTypeFields, { type: 'edge', mode: 'constant', section: { kind: 'conic', rho: 0.4 }, fixed: true }),
      ),
    );
    assert.ok(conicKo.includes('일정') && conicKo.includes('원뿔 곡선'));

    const editKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FilletTypeFields, { type: 'full-round', mode: 'constant', onType: () => {}, onMode: () => {} }),
      ),
    );
    const editEdgeKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FilletTypeFields, { type: 'edge', mode: 'constant', onType: () => {}, onMode: () => {} }),
      ),
    );
    const editFaceKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FilletTypeFields, { type: 'face', mode: 'constant', onType: () => {}, onMode: () => {} }),
      ),
    );
    for (const expected of ['유형', '풀 라운드']) {
      assert.ok(editKo.includes(expected), `KO FilletTypeFields (editable) missing "${expected}": ${editKo}`);
    }
    assert.ok(editEdgeKo.includes('모서리'), `KO FilletTypeFields (edge) missing "모서리": ${editEdgeKo}`);
    assert.ok(editFaceKo.includes('면'), `KO FilletTypeFields (face) missing "면": ${editFaceKo}`);
  });
});

test('i18n guard [10]: KO NodeEditor buttons/labels & STEP stale error toast (#366)', async () => {
  const base = starterDoc();
  const holeIdx = base.nodes.findIndex(n => n.kind === 'hole');
  assert.ok(holeIdx >= 0);

  withMockLocale('ko', () => {
    const holeEditorKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: base.nodes,
          index: holeIdx,
          parameters: base.parameters,
          onApply: () => {},
          onClose: () => {},
          onEditSketch: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(holeEditorKo.includes('>적용<'), `KO NodeEditor missing 적용: ${holeEditorKo}`);
    assert.ok(holeEditorKo.includes('>재설정<'), `KO NodeEditor missing 재설정: ${holeEditorKo}`);
    assert.ok(holeEditorKo.includes('스케치 편집'), `KO NodeEditor missing 스케치 편집: ${holeEditorKo}`);
    assert.equal(holeEditorKo.includes('>Apply<'), false, 'KO NodeEditor must not leak >Apply<');
    assert.equal(holeEditorKo.includes('>Reset<'), false, 'KO NodeEditor must not leak >Reset<');
    assert.equal(holeEditorKo.includes('Edit sketch'), false, 'KO NodeEditor must not leak Edit sketch');

    // Through-all extrude cut Depth / Through all label
    const throughCutDoc = {
      ...base,
      nodes: [...base.nodes, { kind: 'extrude', sketch: 0, cut: true, cutDepth: 'through' }],
    } as unknown as typeof base;
    const throughKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: throughCutDoc.nodes,
          index: throughCutDoc.nodes.length - 1,
          parameters: throughCutDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(throughKo.includes('<span>깊이</span><span>전체 관통</span>'), `KO Through all missing: ${throughKo}`);
  });

  // Stale STEP download notice in KO
  let currentName = 'Bracket-01';
  let staleNotice = '';
  const prep = createStepPreparation({
    current: () => ({
      doc: base,
      shown: base,
      evaluated: base,
      name: currentName,
      fresh: true,
      hasBody: true,
      hasMeshes: false,
      hasVisibleMeshes: false,
    }),
    step: async () => ({ text: 'ISO-10303-21;', omitted: [] }),
    changed: () => {},
    notice: msg => { staleNotice = msg; },
    download: () => {},
  });
  await prep.prepare('auto', 'all');
  currentName = 'Bracket-02';
  withMockLocale('ko', () => { prep.download(); });
  assert.ok(staleNotice.includes('설계 또는 파일 이름이 변경되었습니다'), `Expected KO stale STEP notice, got: ${staleNotice}`);
});

test('i18n guard [11]: KO NodeEditor inset/pending, historyFeatureApply refusal & InstancePanel driven pattern (#370)', async () => {
  const base = starterDoc();

  // 1. NodeEditor default pendingLabel + linked inset labels in KO
  withMockLocale('ko', () => {
    const sketchIdx = base.nodes.length;
    const insetDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'sketch',
          profile: 'polygon',
          points: [[2, 2], [10, 2], [10, 10], [2, 10]],
          on: { node: 1, face: 'n1.top' },
          association: { kind: 'face-inset', face: 'n1.top', insetMM: 2 },
        },
        {
          kind: 'extrude',
          sketch: sketchIdx,
          height: 5,
        },
      ],
    } as unknown as typeof base;
    const htmlKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: insetDoc.nodes,
          index: insetDoc.nodes.length - 1,
          parameters: insetDoc.parameters,
          pending: true,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(htmlKo.includes('aria-label="연결된 인셋"'), `KO Linked inset aria missing: ${htmlKo}`);
    assert.ok(htmlKo.includes('<span>스케치 대상</span>'), `KO Sketch target missing: ${htmlKo}`);
    assert.ok(htmlKo.includes('현재 베어링 및 하우징 확인 중…'), `KO pendingLabel missing: ${htmlKo}`);
    assert.equal(htmlKo.includes('Sketch target'), false);
    assert.equal(htmlKo.includes('Applied inset distance'), false);
    assert.equal(htmlKo.includes('Checking the current bearing and housing'), false);

    // 1b. Read-only Applied inset distance row when linkedInsetMM field is absent
    const fallbackInsetDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'sketch',
          profile: 'polygon',
          points: [[2, 2], [10, 2], [10, 10], [2, 10]],
          on: { node: 1, face: 'n1.top' },
          association: { kind: 'face-inset', face: 'n1.top', insetMM: undefined },
        },
      ],
    } as unknown as typeof base;
    const htmlFallbackKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: fallbackInsetDoc.nodes,
          index: sketchIdx,
          parameters: fallbackInsetDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(htmlFallbackKo.includes('<span>적용된 인셋 거리</span>'), `KO Applied inset distance missing: ${htmlFallbackKo}`);
    assert.equal(htmlFallbackKo.includes('Applied inset distance'), false);

    // Source guard: zero hardcoded English regressions for #370
    const nodeEditorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NodeEditor.tsx'), 'utf8');
    const historyApplySrc = fs.readFileSync(path.join(SRC_ROOT, 'state/historyFeatureApply.ts'), 'utf8');
    const instancePanelSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/InstancePanel.tsx'), 'utf8');
    assert.equal(nodeEditorSrc.includes('aria-label="Linked inset"'), false);
    assert.equal(nodeEditorSrc.includes('>Sketch target<'), false);
    assert.equal(nodeEditorSrc.includes('>Applied inset distance<'), false);
    assert.equal(nodeEditorSrc.includes('Checking the current bearing and housing'), false);
    assert.equal(historyApplySrc.includes("'Parameter update refused'"), false);
    assert.equal(instancePanelSrc.includes('Placed by its pattern'), false);

    // 2. InstancePanel driven pattern notice in KO
    const drivenHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(InstancePanel, {
          inst: {
            id: 'p_copy',
            name: 'Bracket Copy',
            doc: base,
            position: [20, 0, 0],
            rotation: [0, 0, 0],
            pattern: { id: 'pat1', index: 1 },
          },
          bodies: [],
          onChange: () => {},
          onDuplicate: () => {},
          onRemove: () => {},
        }),
      ),
    );
    assert.ok(drivenHtml.includes('패턴으로 배치된 인스턴스입니다.'), `KO driven pattern notice missing: ${drivenHtml}`);
    assert.equal(drivenHtml.includes('Placed by its pattern'), false);
  });

  // 3. historyFeatureApply parameter refusal title in KO
  const applyFn = createHistoryFeatureApply({
    model: { doc: base, evaluated: base, editNode: 1, fresh: true, busy: false },
    owner: {
      document: () => base,
      evaluated: () => base,
      marker: () => null,
      variant: () => null,
      scope: () => ({}),
      worker: () => 1,
      open: () => ({}),
    },
    worker: {
      engine: { evaluate: async () => null, part: async () => null } as never,
      nextRevision: () => 1,
    },
    changes: {
      canChangeDocument: () => true,
      commit: () => true,
      applyRoundedInsetEdit: () => false,
      stageFeatureCandidate: () => {},
    },
  });
  let failure: Awaited<ReturnType<typeof applyFn>>;
  withMockLocale('ko', () => {
    failure = applyFn(base.nodes, () => true, undefined, {
      assignments: [{ name: '123invalid', value: 10, expr: null }],
      promotions: [],
    });
  });
  const resolved = await failure;
  assert.equal(resolved?.title, '파라미터 업데이트 거부됨');
});

test('i18n guard [12]: KO NodeEditor delete/preview/relink, InstancePanel position/rotation & InstanceInspector/historyApply (#372)', () => {
  const base = starterDoc();
  withMockLocale('ko', () => {
    // 1. NodeEditor delete button + tooltip + relink hint in KO
    const sketchIdx = base.nodes.length;
    const insetDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'sketch',
          profile: 'polygon',
          points: [[2, 2], [10, 2], [10, 10], [2, 10]],
          on: { node: 1, face: 'n1.top' },
          association: { kind: 'face-inset', face: 'n1.top', insetMM: 2 },
        },
        {
          kind: 'extrude',
          sketch: sketchIdx,
          height: 5,
        },
      ],
    } as unknown as typeof base;
    const nodeHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: insetDoc.nodes,
          index: insetDoc.nodes.length - 1,
          parameters: insetDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
          onDelete: () => {},
          onRelinkInset: { reviewing: false, start: () => {}, cancel: () => {} },
        }),
      ),
    );
    assert.ok(nodeHtml.includes('aria-label="피처 삭제"'), `KO Delete feature aria missing: ${nodeHtml}`);
    assert.ok(nodeHtml.includes('title="피처 삭제 (실행 취소로 복구 가능)"'), `KO Delete feature tip missing: ${nodeHtml}`);
    assert.ok(nodeHtml.includes('피처 삭제</button>'), `KO Delete feature label missing: ${nodeHtml}`);
    assert.ok(nodeHtml.includes('원본을 이전 평면으로 교체하세요.'), `KO relink inset hint missing: ${nodeHtml}`);
    assert.equal(nodeHtml.includes('Delete feature'), false);
    assert.equal(nodeHtml.includes('Replace the source with an earlier planar face'), false);

    // 2. InstancePanel POSITION / ROTATION headers in KO
    const instHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(InstancePanel, {
          inst: {
            id: 'p_free',
            name: 'Free Plate',
            doc: base,
            position: [10, 20, 30],
            rotation: [0, 0, 0],
          },
          bodies: [],
          onChange: () => {},
          onDuplicate: () => {},
          onRemove: () => {},
        }),
      ),
    );
    assert.ok(instHtml.includes('위치 · MM'), `KO POSITION header missing: ${instHtml}`);
    assert.ok(instHtml.includes('회전 · ° (X, Y, Z 순)'), `KO ROTATION header missing: ${instHtml}`);
    assert.equal(instHtml.includes('POSITION · MM'), false);
    assert.equal(instHtml.includes('ROTATION · ° (X, THEN Y, THEN Z)'), false);
  });

  // 3. Static source regression guards across all 4 #372 files
  const nodeEditorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NodeEditor.tsx'), 'utf8');
  const instancePanelSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/InstancePanel.tsx'), 'utf8');
  const instanceInspectorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/InstanceInspector.tsx'), 'utf8');
  const historyApplySrc = fs.readFileSync(path.join(SRC_ROOT, 'state/historyFeatureApply.ts'), 'utf8');

  assert.equal(nodeEditorSrc.includes('Delete feature'), false);
  assert.equal(nodeEditorSrc.includes('Checking bend radius preview'), false);
  assert.equal(nodeEditorSrc.includes('The bend radius preview is unavailable'), false);
  assert.equal(nodeEditorSrc.includes('Replace the source with an earlier planar face'), false);
  assert.equal(instancePanelSrc.includes('POSITION · MM'), false);
  assert.equal(instancePanelSrc.includes('ROTATION · ° (X, THEN Y, THEN Z)'), false);
  assert.equal(instanceInspectorSrc.includes("'Joints not changed'"), false);
  assert.equal(instanceInspectorSrc.includes("'Pattern not changed'"), false);
  assert.equal(instanceInspectorSrc.includes("'Look not changed'"), false);
  assert.equal(instanceInspectorSrc.includes("'Occurrence mode not changed'"), false);
  assert.equal(historyApplySrc.includes("'Invalid parameter expression.'"), false);
});

test('i18n guard [13]: KO InstanceInspector Rigid/Flexible, InstancePanel reset/actions & NodeEditor inset buttons (#374)', () => {
  const base = starterDoc();
  withMockLocale('ko', () => {
    // 1. InstanceInspector Rigid/Flexible sub-assembly controls in KO
    const subAsmDoc = {
      ...base,
      instances: [
        {
          id: 'child_1',
          name: 'Child Bracket',
          doc: base,
          position: [0, 0, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
        },
      ],
    };
    const rootDoc = {
      ...emptyDoc(),
      instances: [
        {
          id: 'sub_1',
          name: 'Subassembly 1',
          doc: subAsmDoc,
          position: [10, 20, 30] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
        },
      ],
    };
    const inspHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(InstanceInspector, {
          model: { doc: rootDoc, selectedId: 'sub_1', entry: { bodies: [] } },
          bearing: {
            selected: null,
            blocked: false,
            pending: false,
            close: () => {},
            apply: async () => {},
          },
          assembly: {
            ground: () => undefined,
            without: () => [],
          },
          changes: {
            commitInstances: () => true,
            commitParts: () => true,
            commitAssembly: () => true,
            patternEdit: () => undefined,
            startInPlace: () => {},
            clearSelection: () => {},
          },
          onNotice: () => {},
        }),
      ),
    );
    assert.ok(inspHtml.includes('aria-label="서브어셈블리 배치 모드"'), `KO occurrence mode aria missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('배치 모드'), `KO occurrence mode heading missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('>강체</button>'), `KO Rigid button missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('>유연</button>'), `KO Flexible button missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('강체: 내부 파트가 하나의 강체처럼 함께 움직입니다.'), `KO Rigid description missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('aria-label="인스턴스 배치 초기화"'), `KO Reset placement aria missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('어셈블리에서 이 인스턴스의 위치와 회전을 0으로 초기화합니다.'), `KO Reset placement tip missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('>배치 초기화</button>'), `KO Reset placement label missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('>복제</button>'), `KO Duplicate label missing: ${inspHtml}`);
    assert.ok(inspHtml.includes('>제거</button>'), `KO Remove label missing: ${inspHtml}`);
    assert.equal(inspHtml.includes('OCCURRENCE MODE'), false);
    assert.equal(inspHtml.includes('>Rigid</button>'), false);
    assert.equal(inspHtml.includes('>Flexible</button>'), false);
    assert.equal(inspHtml.includes('Reset instance placement'), false);
    assert.equal(inspHtml.includes('Reset placement'), false);

    // 2. NodeEditor Replace inset source / Detach inset / Source width in KO
    const sketchIdx = base.nodes.length;
    const insetDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'sketch',
          profile: 'polygon',
          points: [[2, 2], [10, 2], [10, 10], [2, 10]],
          on: { node: 1, face: 'n1.top' },
          association: { kind: 'face-inset', face: 'n1.top', insetMM: 2 },
        },
        {
          kind: 'extrude',
          sketch: sketchIdx,
          height: 5,
        },
      ],
    } as unknown as typeof base;
    const nodeHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: insetDoc.nodes,
          index: insetDoc.nodes.length - 1,
          parameters: insetDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
          onRelinkInset: { reviewing: false, start: () => {}, cancel: () => {} },
          onDetachInset: () => {},
          insetSourceWidth: 20,
        }),
      ),
    );
    assert.ok(nodeHtml.includes('>인셋 원본 교체</button>'), `KO Replace inset source missing: ${nodeHtml}`);
    assert.ok(nodeHtml.includes('>인셋 연결 해제</button>'), `KO Detach inset missing: ${nodeHtml}`);
    assert.ok(nodeHtml.includes('<span>원본 너비</span>'), `KO Source width missing: ${nodeHtml}`);
    assert.equal(nodeHtml.includes('Replace inset source'), false);
    assert.equal(nodeHtml.includes('Detach inset'), false);
    assert.equal(nodeHtml.includes('Source width'), false);
  });

  // 3. Static source regression guards across all 3 #374 files
  const instanceInspectorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/InstanceInspector.tsx'), 'utf8');
  const instancePanelSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/InstancePanel.tsx'), 'utf8');
  const nodeEditorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NodeEditor.tsx'), 'utf8');

  assert.equal(instanceInspectorSrc.includes('OCCURRENCE MODE'), false);
  assert.equal(instanceInspectorSrc.includes('>Rigid<'), false);
  assert.equal(instanceInspectorSrc.includes('>Flexible<'), false);
  assert.equal(instanceInspectorSrc.includes('Freeze internal child parts together'), false);
  assert.equal(instancePanelSrc.includes('Reset instance placement'), false);
  assert.equal(instancePanelSrc.includes('Set this instance’s position and rotation to zero'), false);
  assert.equal(nodeEditorSrc.includes('>Replace inset source<'), false);
  assert.equal(nodeEditorSrc.includes('>Detach inset<'), false);
});

test('i18n guard [14]: KO NodeEditor linear-pattern Distance mode & SelectionInspector aria-labels (#376)', () => {
  const base = starterDoc();
  const ev = evaluateDoc(base);
  withMockLocale('ko', () => {
    // 1. NodeEditor linear-pattern Distance mode + options in KO
    const patDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'linear-pattern',
          parent: { node: 1, side: 'solid' },
          count: 3,
          step: [15, 0, 0],
        },
      ],
    } as unknown as typeof base;
    const patHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: patDoc.nodes,
          index: patDoc.nodes.length - 1,
          parameters: patDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(patHtml.includes('<span>거리 모드</span>'), `KO Distance mode label missing: ${patHtml}`);
    assert.ok(patHtml.includes('aria-label="거리 모드"'), `KO Distance mode aria missing: ${patHtml}`);
    assert.ok(patHtml.includes('>간격<'), `KO Spacing option missing: ${patHtml}`);
    const spanPatDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'linear-span-pattern',
          parent: { node: 1, side: 'solid' },
          count: 3,
          span: 45,
          axis: 'x',
        },
      ],
    } as unknown as typeof base;
    const spanPatHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: spanPatDoc.nodes,
          index: spanPatDoc.nodes.length - 1,
          parameters: spanPatDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(spanPatHtml.includes('>전체 범위<'), `KO Total span option missing: ${spanPatHtml}`);
    assert.equal(patHtml.includes('Distance mode'), false);
    assert.equal(patHtml.includes('>Spacing<'), false);
    assert.equal(patHtml.includes('>Total span<'), false);

    // 2. SelectionInspector body & pending-mass KO aria-labels
    const pendingBodies = ev.bodies.map(b => ({ ...b, volume: null, massRef: 1, volumeBasis: { basis: 'display mesh' as const, bound: 0.5 } }));
    const bodyHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SelectionInspector, {
          model: { doc: base, evaluated: base, bodies: pendingBodies, fresh: true, busy: false, massReady: false },
          selection: { faces: [], edges: [], bodies: [0] },
          materialSettings: { material: 'steel', setMaterial: () => {} },
          display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
          changes: {
            commit: () => true,
            setSelection: () => {},
            edgesToCurves: () => {},
            loadBendTable: async () => {},
            setFlatView: () => {},
            setCutListView: () => {},
            separate: () => {},
          },
        }),
      ),
    );
    assert.ok(bodyHtml.includes('aria-label="바운딩 박스 표시"'), `KO showBox aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="바디 질량 상태"'), `KO massStatus aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="질량 계산 중"'), `KO massPending aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="바디 위상"'), `KO topology aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="바디 식별자"'), `KO identity aria missing: ${bodyHtml}`);
    assert.equal(bodyHtml.includes('Show the bounding box'), false);
    assert.equal(bodyHtml.includes('Body mass status'), false);
    assert.equal(bodyHtml.includes('Mass pending'), false);
    assert.equal(bodyHtml.includes('Volume basis'), false);
  });

  // 3. Static source regression guards across NodeEditor.tsx & SelectionInspector.tsx
  const nodeEditorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NodeEditor.tsx'), 'utf8');
  const selInspSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/SelectionInspector.tsx'), 'utf8');

  assert.equal(nodeEditorSrc.includes('Distance mode'), false);
  assert.equal(nodeEditorSrc.includes('>Spacing<'), false);
  assert.equal(nodeEditorSrc.includes('>Total span<'), false);
  assert.equal(selInspSrc.includes('Show the bounding box'), false);
  assert.equal(selInspSrc.includes('Body mass status'), false);
  assert.equal(selInspSrc.includes("'Mass pending'"), false);
  assert.equal(selInspSrc.includes('Volume basis'), false);
});

test('i18n guard [15]: KO NodeEditor Plane attachment & SelectionInspector remaining aria-labels (#378)', () => {
  const base = starterDoc();
  const ev = evaluateDoc(base);
  withMockLocale('ko', () => {
    // 1. NodeEditor plane-attached sketch in KO
    const planeIdx = base.nodes.length;
    const attachedDoc = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          kind: 'plane',
          id: 'p_ref',
          origin: [0, 0, 10],
          normal: [0, 0, 1],
        },
        {
          kind: 'sketch',
          profile: 'rectangle',
          min: [4, 4],
          max: [20, 20],
          planeRef: { node: planeIdx },
        },
      ],
    } as unknown as typeof base;
    const planeHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          doc: attachedDoc,
          nodes: attachedDoc.nodes,
          index: attachedDoc.nodes.length - 1,
          parameters: attachedDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(planeHtml.includes('aria-label="평면 부착"'), `KO Plane attachment aria missing: ${planeHtml}`);
    assert.ok(planeHtml.includes('<span>평면</span>'), `KO Plane label missing: ${planeHtml}`);
    assert.equal(planeHtml.includes('aria-label="Plane attachment"'), false);
    assert.equal(planeHtml.includes('<span>Plane</span>'), false);

    // 2. SelectionInspector body remaining KO aria-labels
    const bodyHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SelectionInspector, {
          model: { doc: base, evaluated: base, bodies: ev.bodies, fresh: true, busy: false, massReady: true },
          selection: { faces: [], edges: [], bodies: [0] },
          materialSettings: { material: 'steel', setMaterial: () => {} },
          display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
          changes: {
            commit: () => true,
            setSelection: () => {},
            edgesToCurves: () => {},
            loadBendTable: async () => {},
            setFlatView: () => {},
            setCutListView: () => {},
            separate: () => {},
          },
        }),
      ),
    );
    assert.ok(bodyHtml.includes('aria-label="이름"'), `KO Name aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="바디 단위"'), `KO Body units aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="네이티브 경계"'), `KO Native boundaries aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="질량 계산 방식"'), `KO Mass method aria missing: ${bodyHtml}`);
    assert.ok(bodyHtml.includes('aria-label="관성 기준점"'), `KO Inertia about aria missing: ${bodyHtml}`);
    assert.equal(bodyHtml.includes('aria-label="Name"'), false);
    assert.equal(bodyHtml.includes('aria-label="Body units"'), false);
    assert.equal(bodyHtml.includes('aria-label="Native boundaries"'), false);
    assert.equal(bodyHtml.includes('aria-label="Mass method"'), false);
    assert.equal(bodyHtml.includes('aria-label="Inertia about"'), false);
  });

  // 3. Static source regression guards across NodeEditor.tsx & SelectionInspector.tsx
  const nodeEditorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NodeEditor.tsx'), 'utf8');
  const selInspSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/SelectionInspector.tsx'), 'utf8');

  assert.equal(nodeEditorSrc.includes('aria-label="Plane attachment"'), false);
  assert.equal(nodeEditorSrc.includes('<span>Plane</span>'), false);
  assert.equal(selInspSrc.includes('aria-label="Name"'), false);
  assert.equal(selInspSrc.includes('aria-label="Body units"'), false);
  assert.equal(selInspSrc.includes('aria-label="Native boundaries"'), false);
  assert.equal(selInspSrc.includes('aria-label="Mass method"'), false);
  assert.equal(selInspSrc.includes('aria-label="Density SI"'), false);
  assert.equal(selInspSrc.includes('aria-label="Inertia about"'), false);
  assert.equal(selInspSrc.includes('aria-label="Moments of inertia"'), false);
  assert.equal(selInspSrc.includes('aria-label="Mass in SI"'), false);
  assert.equal(selInspSrc.includes('aria-label="Inertia in SI"'), false);
});

test('i18n guard [16]: KO v0.5.24 Step B + #1329 live-QA polish (NodeEditor header/fields, boundaries, construction planes, Exit sketch)', () => {
  const base = starterDoc();
  const ev = evaluateDoc(base);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  withMockLocale('ko', () => {
    // 1. NodeEditor EDIT FEATURE header, Close editor aria, and localized field labels (Width/Depth)
    const nodeHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: base.nodes,
          index: 0,
          doc: base,
          parameters: base.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(nodeHtml.includes('피처 편집'), `KO EDIT FEATURE missing: ${nodeHtml}`);
    assert.ok(nodeHtml.includes('aria-label="편집기 닫기"'), `KO Close editor aria missing: ${nodeHtml}`);
    assert.equal(nodeHtml.includes('EDIT FEATURE'), false);
    assert.equal(nodeHtml.includes('aria-label="Close editor"'), false);

    // 2. SelectionInspector native boundary edges in KO
    const bodyHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SelectionInspector, {
          model: { doc: base, evaluated: base, bodies: ev.bodies, fresh: true, busy: false, massReady: true },
          selection: { faces: [], edges: [], bodies: [0] },
          materialSettings: { material: 'steel', setMaterial: () => {} },
          display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
          changes: {
            commit: () => true,
            setSelection: () => {},
            edgesToCurves: () => {},
            loadBendTable: async () => {},
            setFlatView: () => {},
            setCutListView: () => {},
            separate: () => {},
          },
        }),
      ),
    );
    assert.ok(bodyHtml.includes('원본 경계 모서리'), `KO native boundary edges missing: ${bodyHtml}`);
    assert.equal(bodyHtml.includes('native boundary edges'), false);
  });

  // 3. Static source regression guards for Step B + #1329
  const nodeEditorSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NodeEditor.tsx'), 'utf8');
  const topBarSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/StudioTopBar.tsx'), 'utf8');
  const cmdI18nSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/commandI18n.ts'), 'utf8');
  assert.equal(nodeEditorSrc.includes('>EDIT FEATURE '), false);
  assert.equal(nodeEditorSrc.includes('aria-label="Close editor"'), false);
  assert.equal(topBarSrc.includes('aria-label="Exit sketch"'), false);
  for (const id of [
    'offset-plane',
    'plane-along-path',
    'tangent-plane',
    'plane-at-angle',
    'three-point-plane',
    'midplane',
    'construct-point',
    'construct-axis',
  ]) {
    assert.ok(cmdI18nSrc.includes(id), `commandI18n.ts must localize construction command "${id}"`);
  }
});

test('i18n guard [17]: KO recovery banner, inspection views reason & NavigationPreferencesDialog headers (#1354)', () => {
  withMockLocale('ko', () => {
    // 1. StudioNoticeStack recovery banner in KO
    const recoveryHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          StudioNoticeStack,
          {
            recovery: { savedAt: Date.UTC(2026, 11, 15, 9, 0, 0), fileName: 'Bracket-01.bcad' },
            notice: null,
            restoreRecovery: () => {},
            discardRecovery: () => {},
          },
          null,
        ),
      ),
    );
    assert.ok(recoveryHtml.includes('aria-label="저장되지 않은 작업 복구"'), `KO recovery aria missing: ${recoveryHtml}`);
    assert.ok(recoveryHtml.includes('>복원</button>'), `KO Restore button missing: ${recoveryHtml}`);
    assert.ok(recoveryHtml.includes('>삭제</button>'), `KO Discard button missing: ${recoveryHtml}`);
    assert.equal(recoveryHtml.includes('Recover unsaved work'), false);
    assert.equal(recoveryHtml.includes('>Restore</button>'), false);
    assert.equal(recoveryHtml.includes('>Discard</button>'), false);

    // 2. NavigationPreferencesPanel headers in KO
    const navHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NavigationPreferencesPanel, {
          navigation: {
            preferences: DEFAULT_NAVIGATION_PREFERENCES,
            persistent: true,
            setPreferences: () => {},
            setPreset: () => {},
            setFreeOrbit: () => {},
            setOrbitAround: () => {},
            setViewAngleLock: () => {},
            setSpaceToPan: () => {},
            setAutoLookAtSketch: () => {},
            setButtonOverride: () => {},
            clearButtonOverride: () => {},
            resetOverrides: () => {},
          },
          reverseWheelZoom: false,
          onReverseWheelZoomChange: () => {},
        }),
      ),
    );
    assert.ok(navHtml.includes('마우스 및 트랙패드 프리셋'), `KO preset header missing: ${navHtml}`);
    assert.ok(navHtml.includes('회전 스타일 및 화면 이동'), `KO orbit/pan header missing: ${navHtml}`);
    assert.ok(navHtml.includes('버튼 매핑 및 사용자 지정 재정의'), `KO mappings header missing: ${navHtml}`);
    assert.ok(navHtml.includes('회전 중심'), `KO orbit around header missing: ${navHtml}`);
    assert.ok(navHtml.includes('시점 각도 잠금'), `KO view angle lock header missing: ${navHtml}`);
    assert.equal(navHtml.includes('Mouse &amp; Trackpad Preset'), false);
    assert.equal(navHtml.includes('Orbit Style &amp; Pan'), false);
    assert.equal(navHtml.includes('Button Mappings &amp; Custom Overrides'), false);
  });

  // 3. Static source guards
  const inspSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/useStudioInspectionViews.ts'), 'utf8');
  const noticeSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/StudioNoticeStack.tsx'), 'utf8');
  const navSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NavigationPreferencesDialog.tsx'), 'utf8');
  assert.equal(inspSrc.includes('Inspection views require ordinary base solids in idle Model view.'), false);
  assert.equal(noticeSrc.includes('Recover unsaved work'), false);
  assert.equal(navSrc.includes('Mouse &amp; Trackpad Preset'), false);
  assert.equal(navSrc.includes('Orbit Style &amp; Pan'), false);
  assert.equal(navSrc.includes('Button Mappings &amp; Custom Overrides'), false);
});

test('i18n guard [18]: Step A KO coverage (#392, #393, #395, #397, #1401, #1420, #1424)', async () => {
  const { listClosedCellSketches } = await import('../src/ui/TierAKernelControls');
  const { MouseGesturePreferencesPanel } = await import('../src/ui/MouseGesturePreferencesPanel');
  const { DEFAULT_MOUSE_GESTURE_PREFERENCES } = await import('../src/viewport/mouseGestureRing');
  const { DEFAULT_NAVIGATION_PREFERENCES, NAVIGATION_PRESETS } = await import('../src/viewport/navigationPreferences');
  const { EdgeContinuity } = await import('../src/ui/EdgeContinuity');

  // #1401: Zero third-party trademarks in navigationPreferences & MouseGesturePreferencesPanel
  const navPrefSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/navigationPreferences.ts'), 'utf8');
  const gestureSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/MouseGesturePreferencesPanel.tsx'), 'utf8');
  assert.equal(/figma|solidworks|fusion360|shapr|plasticity/i.test(navPrefSrc), false, '#1401: navigationPreferences.ts must contain zero trademarks');
  assert.equal(/figma|solidworks|fusion360|shapr|plasticity/i.test(gestureSrc), false, '#1401: MouseGesturePreferencesPanel.tsx must contain zero trademarks');
  for (const p of NAVIGATION_PRESETS) {
    assert.equal(/solidworks|fusion|creo|alias|maya/i.test(p.label), false, `#1401: preset label must be neutral (${p.label})`);
  }

  // #392, #393, #1420, #1424 KO SSR checks
  withMockLocale('ko', () => {
    // #392: Cell-Grid unnamed sketch fallback
    const cellSketches = listClosedCellSketches(
      [{ kind: 'sketch', profile: 'rectangle', origin: [0, 0], width: 10, height: 10 } as unknown as ReturnType<typeof starterDoc>['nodes'][number]],
      undefined,
    );
    assert.equal(cellSketches[0]?.label, '스케치 1 (#1)', '#392: KO Cell-Grid fallback must be 스케치 1 (#1)');

    // #1420 / #1421: Mouse Gesture Ring KO + Mac Option/Alt + Left-drag trigger
    const gestureHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(MouseGesturePreferencesPanel, {
          navigation: {
            preferences: DEFAULT_NAVIGATION_PREFERENCES,
            persistent: true,
            setPreferences: () => {},
            setPreset: () => {},
            setFreeOrbit: () => {},
            setOrbitAround: () => {},
            setViewAngleLock: () => {},
            setSpaceToPan: () => {},
            setAutoLookAtSketch: () => {},
            setButtonOverride: () => {},
            clearButtonOverride: () => {},
            resetOverrides: () => {},
          },
          mouseGestures: {
            preferences: DEFAULT_MOUSE_GESTURE_PREFERENCES,
            persistent: true,
            setPreferences: () => {},
            setEnabled: () => {},
            setSectorCount: () => {},
            setTrigger: () => {},
            setSlot: () => {},
            resetDefaults: () => {},
          },
        }),
      ),
    );
    for (const expected of ['3D 모델링 링', '스케치 모드 링', '3D 모델링 섹터', '위 (12시)', '오른쪽 (3시)', 'Option / Alt + 좌클릭 드래그 (트랙패드)']) {
      assert.ok(gestureHtml.includes(expected), `#1420: KO MouseGesturePreferencesPanel missing "${expected}"`);
    }
    for (const leaked of ['>3D Modeling Ring<', '>Sketch Mode Ring<', '>Top (12h)<', '>Right (3h)<']) {
      assert.equal(gestureHtml.includes(leaked), false, `#1420: KO MouseGesturePreferencesPanel leaked EN "${leaked}"`);
    }

    // #1424: EdgeContinuity KO summary
    const ecHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(EdgeContinuity, {
          picked: null,
          read: async () => ({ edges: [] }),
        }),
      ),
    );
    assert.ok(ecHtml.includes('모서리 연속성'), '#1424: KO EdgeContinuity missing 모서리 연속성');

    // #393: NodeEditor Revolve Axis & Loft Mode KO
    const revDoc = {
      ...starterDoc(),
      nodes: [
        { kind: 'sketch', profile: 'rectangle', min: [10, 0], max: [20, 10] },
        { kind: 'revolve', sketch: 0, axis: 'y', angle: 360, dir: [0, 1, 0], point: [0, 0, 0] },
        { kind: 'loft', sections: [0, 0] },
      ],
    } as unknown as ReturnType<typeof starterDoc>;
    const revHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: revDoc.nodes,
          index: 1,
          parameters: revDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(revHtml.includes('<span>축</span><span>고정 모서리</span>'), `#393: KO Revolve axis missing: ${revHtml}`);
    const loftHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: revDoc.nodes,
          index: 2,
          parameters: revDoc.parameters,
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.ok(loftHtml.includes('<span>모드</span><span>직선 보간 · 2개 단면</span>'), `#393: KO Loft mode missing: ${loftHtml}`);
  });

  // Static source guards for #392, #393, #397
  const viewSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/ViewDisplayControls.tsx'), 'utf8');
  const navDlgSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/NavigationPreferencesDialog.tsx'), 'utf8');
  const topBarSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/StudioTopBar.tsx'), 'utf8');
  const sketchPanelSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/SketchPanel.tsx'), 'utf8');
  assert.equal(viewSrc.includes("'Grid off'"), false, '#392: ViewDisplayControls must not hardcode Grid off');
  assert.equal(navDlgSrc.includes('aria-label="Navigation presets"'), false, '#392: NavigationPreferencesDialog must localize presets aria-label');
  assert.equal(navDlgSrc.includes('aria-label="Override mouse button"'), false, '#392: NavigationPreferencesDialog must localize override button aria-label');
  assert.equal(topBarSrc.includes("'Peek Model Tree'"), false, '#393: StudioTopBar must localize Peek Model Tree');
  assert.equal(sketchPanelSrc.includes('Finish open path (Thin extrude)'), false, '#397: SketchPanel must localize Finish open path button');
});

test('i18n guard [19]: Step B P1/P2 sweep (#403, #404, #405, #406, #407, #408, #417, #418)', () => {
  // 1. #404: All 25 Sheet Metal ribbon commands registered in BOTH CMD_LABEL_I18N_KEY & CMD_HINT_I18N_KEY
  for (const id of DOMAIN_INLINE_COMMAND_IDS.sheet) {
    assert.ok(CMD_LABEL_I18N_KEY[id], `#404: Sheet command "${id}" missing from CMD_LABEL_I18N_KEY`);
    assert.ok(CMD_HINT_I18N_KEY[id], `#404: Sheet command "${id}" missing from CMD_HINT_I18N_KEY`);
  }

  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] } };

  withMockLocale('ko', () => {
    // 2. #403: filletPickFailure localized in KO
    const edgeActive = newFilletActive('edge', {
      doc,
      bodies: ev.bodies,
      selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
    });
    const koFail = filletPickFailure(edgeActive);
    assert.equal(koFail.title, '선택이 변경되지 않았습니다');
    assert.ok(koFail.hint.includes('원본 바디의 변경되지 않은 면 또는 모서리'));
    assert.ok(koFail.hint.includes('선택한 모서리 편집'));

    // 3. #404: Sheet Metal ribbon renders KO group footers and KO tile labels
    const sheetHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ModelTools, {
          workspace: 'Design',
          initialDomain: 'sheet',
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
      ),
    );
    for (const expected of ['베이스', '굽힘', '성형', '결합', '시트 플레이트', '시트 프로파일', '판금 변환', '플랜지']) {
      assert.ok(sheetHtml.includes(expected), `#404: Sheet ribbon KO missing "${expected}"`);
    }

    // 4. #405: SketchPlanePickerOverlay renders user-created Offset plane alongside XY/XZ/YZ
    const planePickerHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SketchPlanePickerOverlay, {
          open: true,
          onPickPlane: () => {},
          constructionPlanes: [{ nodeIndex: 3, label: 'Offset plane · 20 mm' }],
          onPickConstructionPlane: () => {},
          onCancel: () => {},
        }),
      ),
    );
    assert.ok(planePickerHtml.includes('Offset plane · 20 mm'), '#405: SketchPlanePickerOverlay must list construction planes');
    assert.ok(planePickerHtml.includes('data-sketch-construction-plane="3"'), '#405: construction plane button attribute missing');

    // 5. #406 + #407: Face-selected Fillet HUD shows consistent 4 / 14 edge count & KO status/title
    const faceFilletActive = newFilletActive('edge', ctx);
    faceFilletActive.preview = 'ok';
    faceFilletActive.filletScope = {
      picked: ['e0', 'e1', 'e2', 'e3'],
      added: [],
    };
    const hudHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(Hud, {
          store: createValueStore(faceFilletActive),
          onChange: () => {},
          onApply: () => {},
          onCancel: () => {},
          onFile: () => {},
          onFilletType: () => {},
          onRadiusMode: () => {},
        }),
      ),
    );
    assert.ok(hudHtml.includes('필렛'), '#407: Fillet HUD title must be localized in KO');
    assert.ok(hudHtml.includes('미리보기'), '#407: HUD preview status badge must be localized in KO');
    assert.ok(/4 \/ \d+개 날카로운 모서리 선택됨/.test(hudHtml), `#406: Fillet HUD must show 4 / total sharp edges on face selection: ${hudHtml}`);
    assert.equal(/0 \/ \d+개 날카로운 모서리 선택됨/.test(hudHtml), false, '#406: Conflicting 0 / total count must not appear');

    // 6. #407: FeatureFailureNotice KO labels
    const failHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FeatureFailureNotice, {
          error: { title: 'Test failure', hint: 'Fix radius', detail: 'kernel detail raw', failedFeature: 'Fillet 1' },
          onAskAi: () => {},
        }),
      ),
    );
    assert.ok(failHtml.includes('AI로 수정 요청'), '#407: Ask AI to fix must be localized in KO');
    assert.ok(failHtml.includes('커널 상세'), '#407: Kernel detail must be localized in KO');
    assert.ok(failHtml.includes('실패한 피처 · 필렛 1'), '#407/#1753: Failed feature label and name must be localized in KO');
  });

  // 7. #408: Compact 1024px CSS pushes .toast-stack below .smart-direct-pill
  const iaCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/workspace-ia.css'), 'utf8');
  assert.ok(iaCss.includes('.studio.ia-3panel:has([data-smart-direct-pill]:not([data-inactive="true"])) .toast-stack'), '#408: workspace-ia.css must offset toast-stack below smart-direct-pill at compact widths');
  assert.ok(iaCss.includes('.smart-direct-pill .smart-direct-pill-hint'), '#408: compact media query must hide long trailing hint');

  // 8. #417: StudioInspectorColumn checks refPlaneNode for planeRef before falling back to XY
  const inspSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.ok(inspSrc.includes('const refPlaneNode = skNode.planeRef !== undefined ? doc.nodes[skNode.planeRef] : undefined'), '#417: Inspector must show construction plane label for planeRef sketches');

  // 9. #418: formatSectionViewSummary reflects live viewport section drag & axis switch
  const savedSectionView = {
    id: 'sec-1',
    name: 'Section 1',
    mode: 'plane' as const,
    planes: [{ normal: [0, 1, 0] as [number, number, number], offset: 16 }],
    active: true,
  };
  assert.equal(formatSectionViewSummary(savedSectionView), 'Y ≥ 16');
  assert.equal(
    formatSectionViewSummary(
      savedSectionView,
      { mode: 'plane', planes: [{ normal: [0, 1, 0], offset: 0.5 }] },
      1,
    ),
    'Y ≥ 0.5',
    '#418: Section summary must sync with live Y drag',
  );
  assert.equal(
    formatSectionViewSummary(
      savedSectionView,
      { mode: 'plane', planes: [{ normal: [1, 0, 0], offset: 32 }] },
      1,
    ),
    'X ≥ 32',
    '#418: Section summary must sync with live X axis switch',
  );
});

test('i18n guard [20]: #432 anti-flicker stable dock + floating HUD + inspector density diet + #420 + #429', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');

  const baseInspectorProps = {
    model: { doc, evaluated: doc, bodies: ev.bodies, fresh: true, busy: false, massReady: true },
    materialSettings: { material: 'steel', setMaterial: () => {} },
    display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre' as const, setInertiaAt: () => {} },
    changes: {
      commit: () => true,
      setSelection: () => {},
      edgesToCurves: () => {},
      loadBendTable: async () => {},
      setFlatView: () => {},
      setCutListView: () => {},
      separate: () => {},
      fitBounds: () => {},
    },
  };

  // 1. #432-4: Face selection collapses Body details & Material/Mass/COTS accordions by default
  const faceHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
      }),
    ),
  );
  assert.ok(faceHtml.includes('data-body-details-toggle="true"'), '#432-4: face selection must show collapsible Body details toggle');
  assert.ok(faceHtml.includes('data-material-mass-toggle="true"'), '#432-4: face selection must show collapsible Material/Mass toggle');
  assert.ok(faceHtml.includes('aria-expanded="false"'), '#432-4: secondary Body & Material sections must default collapsed on face selection');

  // 2. #432-4: Direct body selection keeps Body & Material/Mass expanded
  const bodyHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: { faces: [], edges: [], bodies: [0] },
      }),
    ),
  );
  assert.equal(bodyHtml.includes('data-body-details-toggle="true"'), false, '#432-4: direct body selection keeps body details expanded');

  // 3. #429 Part B: Part Overview bounds card uses stacked vertical layout so bounds text never collides with Bounding Box toggle
  const partHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: { faces: [], edges: [], bodies: [] },
      }),
    ),
  );
  assert.ok(partHtml.includes('data-part-bounds-card="true"'), '#429: Part overview bounds card must render stacked bounds card');
  assert.ok(partHtml.includes('!flex-col'), '#429: Part overview bounds card must stack header+checkbox above value');

  // 4. #432-1, #432-2, #432-3, #420, #429 Part A static contract guards
  const appSrc = fs.readFileSync(path.join(SRC_ROOT, 'App.tsx'), 'utf8');
  const stageSrc = [
    'app/controllers/StudioStageOverlays.tsx',
    'app/controllers/stageOverlays/StageWorkspaceAndChromeOverlays.tsx',
    'app/controllers/stageOverlays/SmartDirectBanner.tsx',
  ].map(rel => fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8')).join('\n');
  const vpSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/view/useViewportOverlays.tsx'), 'utf8');
  const iaCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/workspace-ia.css'), 'utf8');

  assert.equal(appSrc.includes('(dockDocked && !layout.dockCollapsed && !!hud)'), false, '#432-1: active command HUD must NOT hide right dock tabs');
  assert.equal(appSrc.includes('dockDocked && !layout.dockCollapsed && hud ? hud :'), false, '#432-1: active command HUD must NOT replace right dock inspector');
  assert.ok(appSrc.includes('disabled: !!active'), '#432-3: variantsLauncher must stay mounted and disable in-place during active command');
  assert.ok(stageSrc.includes('className="ctx-chips-fade"'), '#432-3: ContextualActionChips must fade via CSS instead of unmounting on active command');
  assert.ok(stageSrc.includes('data-inactive={inactive ? \'true\' : \'false\'}'), '#432-3: SmartDirectBanner must fade via data-inactive instead of unmounting');
  assert.ok(vpSrc.includes('const hotForMarks = !g && !liveDragBox && boxed'), '#432-2: Viewport must suppress duplicate hover readout when HandleValueBox is open');
  assert.ok(iaCss.includes('.studio.ia-3panel .toast.flat-pattern') && iaCss.includes('z-index: var(--z-modal);'), '#420: Flat pattern modal must sit above 1-Up/2-Up/4-Up toolbar');
  assert.ok(/calc\(100% - (?:548|604)px\)/.test(iaCss), '#429/#453: corner-left must reserve space for corner-right Display bar');
});

test('i18n guard [21]: #1302/#1303/#1304/#1305 layout, Display IA, Labs custom Select, disabled titles & KO shell parity', () => {
  const directLabSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/DirectModelingLabPanel.tsx'), 'utf8');
  const displaySrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/ViewDisplayControls.tsx'), 'utf8');
  const tabStripSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/DocumentTabStrip.tsx'), 'utf8');
  const leftNavSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/LeftNavigationPanel.tsx'), 'utf8');
  const topBarSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/StudioTopBar.tsx'), 'utf8');
  const toolBtnSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/ToolButton.tsx'), 'utf8');
  const hudCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/viewport-hud-layout.css'), 'utf8');

  // #1304: DirectModelingLabPanel uses design-system Select, never NativeSelect
  assert.equal(directLabSrc.includes('NativeSelect'), false, '#1304: DirectModelingLabPanel must not use NativeSelect');
  assert.match(directLabSrc, /<Select value=\{faceName\}/, '#1304: Target Planar Face must use design-system Select');
  assert.match(directLabSrc, /if \(tab !== 'auto-reblend'\)/, 'DirectModelingLabPanel must defer stress-suite evaluation until auto-reblend tab is opened');
  assert.match(directLabSrc, /try \{\s*return \{ stage: getDirectModelingStageSummary\(stageId\)/, 'DirectModelingLabPanel must guard getDirectModelingStageSummary against kernel refusals');
  assert.match(directLabSrc, /data-direct-modeling-stage-error="true"/, 'DirectModelingLabPanel must render a non-fatal alert on stage evaluation failure');

  // #1302/#1303: Nested Esc guard & MatCap dropdown deduplication in ViewDisplayControls
  assert.match(displaySrc, /event\.defaultPrevented/, '#1302: Display popover Esc handler must respect nested dropdowns');
  assert.match(displaySrc, /!mode\.value\.startsWith\('matcap-'\)/, '#1303: Shading dropdown must not duplicate MatCap swatches');
  assert.match(hudCss, /word-break:\s*keep-all/, '#1302: Korean containers must use word-break: keep-all');
  assert.match(hudCss, /:has\(\.display-popover,\s*\.viewport-tools-popover/, '#1302: Recovery pill must hide when bottom popovers are open');
  assert.match(hudCss, /fill:\s*#0f172a/, '#1304: Light mode ViewCube labels must use high-contrast #0f172a');

  // #1302/#1304: DocumentTabStrip active tab centering & disabled button titles
  assert.match(tabStripSrc, /inline:\s*'center'/, '#1302: Active tab scrollIntoView must center to avoid right-edge clipping');
  assert.match(tabStripSrc, /tabs\.moveRightDisabled/, '#1304: Disabled Move Right tab button must explain why via title');
  assert.match(leftNavSrc, /aria-label=\{t\(LEFT_TAB_I18N_KEY\[item\.id\]\)\}/, '#1304: Left browser icon tabs must carry aria-label');
  assert.match(topBarSrc, /title=\{history\.undo\.text\}/, '#1304: Disabled Undo button must expose title');
  assert.match(toolBtnSrc, /aria-label=\{tipLabel\}/, '#1305: Ribbon ToolButton aria-label must be localized');

  // #1303/#1305: KO terminology unification, Display inspector tab rename, and prereq/tree KO localization
  assert.equal(koLocale['dock.openAria'], '도크 열기');
  assert.equal(koLocale['dock.closeAria'], '도크 닫기');
  assert.equal(koLocale['display.tabLabel'], '해석·주석');
  assert.equal(koLocale['topbar.quickFitTip'], '빠른 맞춤');
  assert.equal(koLocale['viewport.display.matcapStudio'], '매트캡 스튜디오');
  assert.equal(koLocale['viewport.display.tile.technical'], '테크니컬');
  assert.equal(koLocale['viewport.display.matcap.anodized'], '아노다이징');
  assert.equal(koLocale['contactStop.label'], '접촉 정지');
  assert.equal(koLocale['prereq.reason.holeFace'], '구멍을 뚫을 평면 면, 원통 측면 또는 기준 평면을 선택하세요.');
  assert.equal(formatTreeFeatureLabel('Sketch 1 · rectangle', 'ko'), '스케치 1 · 직사각형');
});

test('i18n & trademark guard [25]: #1640 zero third-party CAD trademarks in keymaps/UI/locales & #1643 browser locale auto-detect', async () => {
  const { KEYMAP_PRESETS, DEFAULT_KEYMAP_PREFERENCES, migrateKeymapPresetId } = await import('../src/app/commands/keymap');
  const { IMPORT_FORMAT_LABELS } = await import('../src/app/commands/keymapImportExport');
  const { KeymapPreferencesPanel } = await import('../src/ui/KeymapPreferencesPanel');
  const {
    detectBrowserStudioLocale,
    loadStudioLocale,
    resetStudioLocaleMemoryForTests,
    STUDIO_I18N_DICTIONARY,
    STUDIO_LOCALE_STORAGE_KEY,
  } = await import('../src/i18n/studioI18n');

  // #1640: Permanent trademark-hygiene regression check across keymap presets, import labels, files, and locales
  const TRADEMARK_RE = /\b(solidworks|fusion\s*360|fusion360|blender|freecad|autocad|onshape|catia|shapr3d|rhino3d|plasticity|siemens\s*nx|vs\s*code|vscode)\b/i;

  for (const preset of KEYMAP_PRESETS) {
    assert.equal(TRADEMARK_RE.test(preset.id), false, `#1640: preset id must be trademark-neutral (${preset.id})`);
    assert.equal(TRADEMARK_RE.test(preset.label), false, `#1640: preset label must be trademark-neutral (${preset.label})`);
    assert.equal(TRADEMARK_RE.test(preset.summary), false, `#1640: preset summary must be trademark-neutral (${preset.summary})`);
  }
  for (const [formatId, formatLabel] of Object.entries(IMPORT_FORMAT_LABELS)) {
    assert.equal(TRADEMARK_RE.test(formatId), false, `#1640: import format id must be trademark-neutral (${formatId})`);
    assert.equal(TRADEMARK_RE.test(formatLabel), false, `#1640: import format label must be trademark-neutral (${formatLabel})`);
  }

  // Legacy preset IDs migrate cleanly to neutral IDs
  assert.equal(migrateKeymapPresetId('fu' + 'sion360'), 'cad-standard-a');
  assert.equal(migrateKeymapPresetId('solid' + 'works'), 'cad-standard-b');
  assert.equal(migrateKeymapPresetId('blen' + 'der'), 'dcc-standard');

  // Keymap files on disk must have zero trademark filenames or contents
  const keymapDir = path.join(SRC_ROOT, 'app/commands/keymaps');
  const keymapFiles = [
    ...fs.readdirSync(keymapDir).filter(f => f.endsWith('.json')).map(f => path.join(keymapDir, f)),
    ...fs.readdirSync(path.join(keymapDir, 'aliases')).filter(f => f.endsWith('.json')).map(f => path.join(keymapDir, 'aliases', f)),
  ];
  for (const filePath of keymapFiles) {
    assert.equal(TRADEMARK_RE.test(path.basename(filePath)), false, `#1640: keymap filename must be trademark-neutral (${filePath})`);
  }
  for (const srcRel of [
    'app/commands/keymap.ts',
    'app/commands/keymapImportExport.ts',
    'ui/KeymapPreferencesPanel.tsx',
    'desktop/tauriBridge.ts',
  ]) {
    const content = fs.readFileSync(path.join(SRC_ROOT, srcRel), 'utf8');
    assert.equal(TRADEMARK_RE.test(content), false, `#1640: ${srcRel} must contain zero third-party CAD trademarks`);
  }

  // Rendered KeymapPreferencesPanel HTML in both EN and KO must contain zero trademarks
  const noopKeymap = {
    preferences: DEFAULT_KEYMAP_PREFERENCES,
    setPreset: () => {},
    setCommandBinding: () => {},
    resetCommandBinding: () => {},
    resetAllOverrides: () => {},
    applyPreferences: () => {},
  };
  for (const loc of ['en', 'ko'] as const) {
    const html = renderToStaticMarkup(
      createElement(StudioLocaleProvider, { initialLocale: loc }, createElement(KeymapPreferencesPanel, { keymap: noopKeymap })),
    );
    assert.equal(TRADEMARK_RE.test(html), false, `#1640: KeymapPreferencesPanel (${loc}) HTML must contain zero third-party trademarks`);
  }

  // Locale dictionaries must contain zero third-party CAD trademarks in values
  for (const loc of ['en', 'ko'] as const) {
    for (const [k, v] of Object.entries(STUDIO_I18N_DICTIONARY[loc])) {
      assert.equal(TRADEMARK_RE.test(v), false, `#1640: locale ${loc}[${k}] must not expose third-party trademark (${v})`);
    }
  }

  // #1643: Browser locale auto-detection on first visit when localStorage is empty
  assert.equal(detectBrowserStudioLocale({ language: 'ko-KR', languages: ['ko-KR'] }), 'ko');
  assert.equal(detectBrowserStudioLocale({ language: 'ko', languages: ['ko'] }), 'ko');
  assert.equal(detectBrowserStudioLocale({ language: 'en-US', languages: ['en-US', 'ko-KR'] }), 'en');
  assert.equal(detectBrowserStudioLocale({ language: 'ja-JP', languages: ['ja-JP', 'ko-KR'] }), 'ko');
  assert.equal(detectBrowserStudioLocale({ language: 'fr-FR', languages: ['fr-FR'] }), 'en');
  assert.equal(detectBrowserStudioLocale(undefined), 'en');

  const prevWindow = (globalThis as Record<string, unknown>).window;
  try {
    resetStudioLocaleMemoryForTests();
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
      },
      navigator: { language: 'ko-KR', languages: ['ko-KR'] },
    };
    assert.equal(loadStudioLocale(), 'ko', '#1643: first visit with ko-KR navigator must auto-detect ko');

    // Explicit stored preference overrides navigator.language
    store.set(STUDIO_LOCALE_STORAGE_KEY, 'en');
    assert.equal(loadStudioLocale(), 'en', '#1643: explicit saved en must override ko-KR navigator');
  } finally {
    resetStudioLocaleMemoryForTests();
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

test('#1913: Datum Axis/Point pre-populate non-empty Name, localize fields/options, and Offset Plane re-edit keeps Reference plane / face + localized viewport labels', async () => {
  const { commands, editCommand } = await import('@barocss/cad-model/app');
  const { withNode } = await import('@barocss/cad-model/doc');
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { translateHudFieldLabel, translateNodeChoiceLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { withOffsetPlaneEditHandles } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { formatConstructionPlaneLabel } = await import('../src/viewport/constructionPlanes');

  // 1. Datum Axis & Datum Point auto-increment non-empty default Name (Axis1 -> Axis2, Pt1 -> Pt2)
  const axisCmd = resolveStudioCommand(commands.find(c => c.id === 'construct-axis')!);
  const pointCmd = resolveStudioCommand(commands.find(c => c.id === 'construct-point')!);
  const emptyCtx: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  assert.equal(axisCmd.defaults!(emptyCtx).name, 'Axis1');
  assert.equal(pointCmd.defaults!(emptyCtx).name, 'Pt1');

  const docWithAxis1 = withNode(emptyDoc(), { kind: 'skeleton', name: 'Axis1', points: [[0, 0, 0], [0, 0, 20]], segments: [[0, 1]] });
  const docWithPt1 = withNode(docWithAxis1, { kind: 'skeleton', name: 'Pt1', points: [[1, 2, 3]], segments: [] });
  const secondCtx: Ctx = { doc: docWithPt1, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  assert.equal(axisCmd.defaults!(secondCtx).name, 'Axis2');
  assert.equal(pointCmd.defaults!(secondCtx).name, 'Pt2');

  // 2. Datum & Normal dropdown KO i18n
  assert.equal(translateHudFieldLabel('ko', 'Start point'), '시작점');
  assert.equal(translateHudFieldLabel('ko', 'End point'), '끝점');
  assert.equal(translateHudFieldLabel('ko', 'P1 X, Y, Z'), '시작점 (P1) X, Y, Z');
  assert.equal(translateHudFieldLabel('ko', 'P2 X, Y, Z'), '끝점 (P2) X, Y, Z');
  assert.equal(translateHudFieldLabel('ko', 'Point'), '기준점');
  assert.equal(translateHudFieldLabel('ko', 'Name'), '이름');
  assert.equal(translateNodeChoiceLabel('ko', 'Custom / Picked X, Y, Z'), '사용자 지정 / 선택 좌표 (X, Y, Z)');
  assert.equal(translateNodeChoiceLabel('ko', 'Default'), '기본');

  // 3. Offset Plane re-edit preserves Reference plane / face (`source`) field & localizes viewport labels
  const planeDoc = withNode(emptyDoc(), {
    kind: 'offset-plane',
    source: { kind: 'plane', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } },
    offset: 15,
  });
  const rawEdit = editCommand(0, planeDoc.nodes, planeDoc)!;
  const wrappedEdit = withOffsetPlaneEditHandles(rawEdit, 0, planeDoc.nodes);
  const editCtx: Ctx = { doc: planeDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const editDefaults = wrappedEdit.defaults!(editCtx);
  const editFields = wrappedEdit.fields!(editCtx, editDefaults);
  assert.equal(editDefaults.source, 'datum:xy');
  assert.ok(editFields.some(f => f.key === 'source' && f.label === 'Reference plane / face'), 'Offset plane re-edit must preserve Reference plane / face field');

  assert.equal(formatConstructionPlaneLabel('Offset plane · 15 mm', 'ko'), '오프셋 평면 · 15 mm');
  assert.equal(formatConstructionPlaneLabel('Preview · Offset plane · 25 mm', 'ko'), '미리보기 · 오프셋 평면 · 25 mm');
  assert.equal(formatConstructionPlaneLabel('Preview · Offset plane · 25 mm', 'en'), 'Preview · Offset plane · 25 mm');
});
