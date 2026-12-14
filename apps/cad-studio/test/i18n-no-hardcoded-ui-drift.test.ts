import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import type tsType from 'typescript';
import enLocale from '../src/i18n/locales/en.json';

const nodeRequire = createRequire(path.join(process.cwd(), 'package.json'));
const ts = nodeRequire('typescript') as typeof tsType;
import koLocale from '../src/i18n/locales/ko.json';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import { formatSelectionContext } from '../src/app/commandPrereq';
import { bodySelectionQuery } from '../src/app/bodySelectionQuery';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { createStudioHistoryControls } from '../src/state/studioHistoryControls';
import { ModelTools } from '../src/ui/ModelTools';
import { SelectionInspector } from '../src/ui/SelectionInspector';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

/** Core interactive UI files locked to zero hardcoded English `data-tip` / `data-tip-desc`. */
const DATA_TIP_GUARDED_FILES = [
  'ui/Hud.tsx',
  'ui/SelectionInspector.tsx',
  'ui/SketchToolDock.tsx',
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
    assert.doesNotMatch(ribbonHtml, /data-tip="[^"]*options"/);
    assert.match(ribbonHtml, /data-tip="스케치 옵션"/);
    assert.match(ribbonHtml, /data-tip="돌출 옵션"/);
    assert.match(ribbonHtml, /data-tip="면 오프셋"/);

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
