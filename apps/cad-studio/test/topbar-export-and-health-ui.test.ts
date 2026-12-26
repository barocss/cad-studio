import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { emptyDoc } from '@barocss/cad-model/doc';
import { computeDesignHealth, type HealthCheckItem } from '../src/app/designHealth';
import { buildExportMenuItems, ExportMenu, type ExportMenuExchange } from '../src/ui/ExportMenu';
import { DesignHealthPill } from '../src/ui/DesignHealthPill';
import { sanitizeExportFileStem, validateExportFileStem } from '../src/files/exportFilename';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { formatDocumentTabTitle } from '../src/ui/DocumentTabStrip';
import { localizeStepLoss } from '../src/files/StepExportPanel';
import { readFileSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const shared = globalThis as typeof globalThis & { __ux931Hooks?: { state: boolean } };
const { build } = createRequire(join(process.cwd(), 'package.json'))('esbuild') as typeof import('esbuild');

async function buildInteractiveModule<T>(entry: string, exportName: string): Promise<T> {
  const temp = await mkdtemp(join(tmpdir(), 'cad-ux931-ui-'));
  try {
    const outfile = join(temp, 'mod.mjs');
    await build({
      entryPoints: [resolve(entry)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      jsx: 'automatic',
      logLevel: 'silent',
      plugins: [{
        name: 'ux931-hooks',
        setup(b) {
          b.onResolve({ filter: /^(react(?:\/jsx-runtime)?|@\/components\/ui\/.+|\.\/atoms)$/ }, args => ({ path: args.path, namespace: 'ux931' }));
          b.onLoad({ filter: /.*/, namespace: 'ux931' }, ({ path }) => {
            if (path === 'react') {
              return {
                contents: [
                  'export const useState = (init) => [globalThis.__ux931Hooks.state, (next) => { globalThis.__ux931Hooks.state = typeof next === "function" ? next(globalThis.__ux931Hooks.state) : next; }];',
                  'export const useRef = (init) => ({ current: init });',
                  'export const useEffect = () => {};',
                  'export const useLayoutEffect = () => {};',
                ].join('\n'),
              };
            }
            if (path === 'react/jsx-runtime') {
              return { contents: 'export const jsx = (type, props) => ({ type, props }), jsxs = jsx, Fragment = "fragment";' };
            }
            if (path.endsWith('/dropdown-menu')) {
              return { contents: 'export const DropdownMenuItem = "dropdown-menu-item";' };
            }
            if (path.endsWith('/tool-button')) {
              return { contents: 'export const ToolIconButton = "button";' };
            }
            if (path.endsWith('/button')) {
              return { contents: 'export const Button = "button";' };
            }
            return { contents: 'export const Icon = "icon";' };
          });
        },
      }],
    });
    const mod = await import(pathToFileURL(outfile).href);
    return mod[exportName] as T;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

const walk = (node: Loose): Loose[] => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children)];
const byLabel = (node: Loose, label: string) => walk(node).find(el => el.props?.['aria-label'] === label);

const InteractiveExportMenu = await buildInteractiveModule<(props: Loose) => Loose>('src/ui/ExportMenu.tsx', 'ExportMenu');
const InteractiveHealthPill = await buildInteractiveModule<(props: Loose) => Loose>('src/ui/DesignHealthPill.tsx', 'DesignHealthPill');

// StudioTopBar imports TemplatePicker -> samples.ts which uses Vite's import.meta.glob.
// Bundle StudioTopBar with samples stubbed and its own React SSR renderer so it runs cleanly under Node.
const renderStudioTopBar = await (async () => {
  const temp = await mkdtemp(join(tmpdir(), 'cad-ux931-topbar-'));
  try {
    const outfile = join(temp, 'topbar.mjs');
    await build({
      stdin: {
        contents: `
          import { createElement } from 'react';
          import { renderToStaticMarkup } from 'react-dom/server.edge';
          import { StudioTopBar } from './src/ui/StudioTopBar.tsx';
          export const render = (props) => renderToStaticMarkup(createElement(StudioTopBar, props));
        `,
        resolveDir: process.cwd(),
        loader: 'ts',
      },
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      jsx: 'automatic',
      logLevel: 'silent',
      plugins: [{
        name: 'stub-vite-glob',
        setup(b) {
          b.onResolve({ filter: /^\.\.\/app\/samples$/ }, args => ({ path: args.path, namespace: 'stub-samples' }));
          b.onLoad({ filter: /.*/, namespace: 'stub-samples' }, () => ({
            contents: 'export const ROBOT_SAMPLES = []; export const robotSampleFile = async () => null;',
          }));
        },
      }],
    });
    const mod = await import(pathToFileURL(outfile).href);
    return mod.render as (props: Loose) => string;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
})();

test('buildExportMenuItems builds CAD and optional robotics items with disabled states', () => {
  const base = buildExportMenuItems({
    stl() {},
    async threeMf() {},
    async step() {},
  });
  assert.deepEqual(base.map(i => i.label), ['Export STL', 'Export 3MF', 'Export STEP']);
  assert.ok(base.every(i => !i.disabled && i.description.length > 0 && i.icon.length > 0));

  const full = buildExportMenuItems({
    stl() {},
    async threeMf() {},
    async step() {},
    editableCopy: { async run() {}, disabled: true },
    async iges() {},
    urdf: { run() {}, disabled: false },
    mjcf: { run() {}, disabled: true },
  });
  assert.deepEqual(full.map(i => i.label), [
    'Export STL',
    'Export 3MF',
    'Export STEP',
    'Review editable STEP copy',
    'Export IGES',
    'Export URDF',
    'Export MJCF',
  ]);
  assert.equal(full.find(i => i.id === 'editable-step-copy')?.disabled, true);
  assert.equal(full.find(i => i.id === 'urdf')?.disabled, false);
  assert.equal(full.find(i => i.id === 'mjcf')?.disabled, true);
});

test('ExportMenu renders accessible trigger and dropdown items with disabled attributes', () => {
  const exchange: ExportMenuExchange = {
    stl() {},
    async threeMf() {},
    async step() {},
    editableCopy: { async run() {}, disabled: true },
    async iges() {},
    urdf: { run() {}, disabled: false },
    mjcf: { run() {}, disabled: true },
  };
  const closedHtml = renderToStaticMarkup(createElement(ExportMenu, { exchange }));
  assert.match(closedHtml, /aria-label="Export"/);
  assert.match(closedHtml, /aria-haspopup="menu"/);
  assert.match(closedHtml, /aria-expanded="false"/);
  assert.doesNotMatch(closedHtml, /role="menu"/);

  const openHtml = renderToStaticMarkup(createElement(ExportMenu, { exchange, defaultOpen: true }));
  assert.match(openHtml, /aria-expanded="true"/);
  assert.match(openHtml, /role="menu"[^>]*aria-label="Export"/);
  for (const label of [
    'Export STL',
    'Export 3MF',
    'Export STEP',
    'Review editable STEP copy',
    'Export IGES',
    'Export URDF',
    'Export MJCF',
  ]) {
    assert.match(openHtml, new RegExp(`role="menuitem"[^>]*aria-label="${label}"`), label);
  }
  assert.match(openHtml, /aria-label="Review editable STEP copy"[^>]*disabled=""/);
  assert.match(openHtml, /aria-label="Export MJCF"[^>]*disabled=""/);
  assert.match(openHtml, /ROBOTICS/);
  // #1829: ExportMenu exposes STL/OBJ/3MF mesh unit (mm/cm/in) and resolution (draft/standard/fine) controls
  assert.match(openHtml, /data-mesh-export-options="true"/);
  assert.match(openHtml, /data-export-mesh-unit="mm"/);
  assert.match(openHtml, /data-export-mesh-unit="cm"/);
  assert.match(openHtml, /data-export-mesh-unit="in"/);
  assert.match(openHtml, /data-export-mesh-resolution="draft"/);
  assert.match(openHtml, /data-export-mesh-resolution="standard"/);
  assert.match(openHtml, /data-export-mesh-resolution="fine"/);
});

test('ExportMenu interactive toggle, callbacks, disabled guards, and overflow close', () => {
  shared.__ux931Hooks = { state: false };
  const calls: string[] = [];
  let overflowClosed = 0;
  const exchange: ExportMenuExchange = {
    stl() { calls.push('stl'); },
    async threeMf() { calls.push('3mf'); },
    async step() { calls.push('step'); },
    editableCopy: { async run() { calls.push('editable'); }, disabled: true },
    async iges() { calls.push('iges'); },
    urdf: { run() { calls.push('urdf'); }, disabled: false },
    mjcf: { run() { calls.push('mjcf'); }, disabled: true },
  };
  const props = { exchange, inOverflow: true, onCloseOverflow: () => { overflowClosed++; } };

  // Closed initially; inOverflow wraps trigger in DropdownMenuItem.
  let tree = InteractiveExportMenu(props);
  assert.ok(walk(tree).some(el => el.type === 'dropdown-menu-item'));
  assert.equal(byLabel(tree, 'Export STL'), undefined);

  // Open via trigger click.
  byLabel(tree, 'Export').props.onClick({ detail: 1 });
  assert.equal(shared.__ux931Hooks.state, true);
  tree = InteractiveExportMenu(props);

  // Clicking disabled item does not run callback or close menu.
  byLabel(tree, 'Review editable STEP copy').props.onClick();
  byLabel(tree, 'Export MJCF').props.onClick();
  assert.deepEqual(calls, []);
  assert.equal(shared.__ux931Hooks.state, true);
  assert.equal(overflowClosed, 0);

  // Clicking enabled items invokes callback, closes menu, and closes overflow.
  for (const [label, expected] of [
    ['Export STL', 'stl'],
    ['Export 3MF', '3mf'],
    ['Export STEP', 'step'],
    ['Export IGES', 'iges'],
    ['Export URDF', 'urdf'],
  ] as const) {
    shared.__ux931Hooks.state = true;
    tree = InteractiveExportMenu(props);
    byLabel(tree, label).props.onClick();
    assert.equal(calls.at(-1), expected);
    assert.equal(shared.__ux931Hooks.state, false);
  }
  assert.equal(overflowClosed, 5);
});

test('DesignHealthPill renders compact status pill across idle, ok, warn, and fail states', () => {
  const idle = computeDesignHealth({});
  const ok = computeDesignHealth({
    spec: { summary: { pass: 3, fail: 0, unknown: 0 }, outcomes: {} },
  });
  const warn = computeDesignHealth({
    printWarnings: ['Open shell', 'Thin wall'],
  });
  const fail = computeDesignHealth({
    modelUnavailable: true,
  });

  for (const [report, expectedStatus, expectedBadge] of [
    [idle, 'idle', 'Checks'],
    [ok, 'ok', '✓ Spec 3/3'],
    [warn, 'warn', '⚠ 2 checks'],
    [fail, 'fail', '✗ 1 fail'],
  ] as const) {
    const html = renderToStaticMarkup(createElement(DesignHealthPill, { report }));
    assert.match(html, new RegExp(`data-health-status="${expectedStatus}"`));
    assert.ok(html.includes(expectedBadge), expectedBadge);
    assert.match(html, /aria-haspopup="dialog"/);
    assert.match(html, /aria-expanded="false"/);
  }

  const openOkHtml = renderToStaticMarkup(createElement(DesignHealthPill, { report: ok, defaultOpen: true }));
  assert.match(openOkHtml, /role="dialog"[^>]*aria-label="Design health checks"/);
  assert.match(openOkHtml, /All active design checks are passing/);
});

test('DesignHealthPill interactive popover toggle, entity highlight, and Fix with AI callbacks', () => {
  shared.__ux931Hooks = { state: false };
  const report = computeDesignHealth({
    spec: {
      summary: { pass: 1, fail: 1, unknown: 0 },
      outcomes: {
        R1: { status: 'fail', measured: 1.2, entities: ['n1.side0'], hint: 'Increase thickness' },
      },
    },
    printWarnings: ['Overhang warning'],
  });

  const selected: HealthCheckItem[] = [];
  const prompts: { prompt: string; item?: HealthCheckItem }[] = [];
  const props = {
    report,
    onSelectEntities: (item: HealthCheckItem) => selected.push(item),
    onFixWithAi: (prompt: string, item?: HealthCheckItem) => prompts.push({ prompt, item }),
  };

  let tree = InteractiveHealthPill(props);
  assert.equal(byLabel(tree, 'Design health checks'), undefined);

  // Open popover by clicking pill.
  byLabel(tree, `Design health: ${report.badgeText}`).props.onClick();
  assert.equal(shared.__ux931Hooks.state, true);
  tree = InteractiveHealthPill(props);
  assert.ok(byLabel(tree, 'Design health checks'));

  // Clicking highlightable spec item selects its entities.
  byLabel(tree, 'Highlight Requirement R1').props.onClick();
  assert.equal(selected.length, 1);
  assert.deepEqual(selected[0].entities, ['n1.side0']);

  // Non-entity warning item does not have a Locate button.
  assert.equal(byLabel(tree, 'Locate Print / DFM warning'), undefined);
  assert.ok(byLabel(tree, 'Locate Requirement R1'));

  // Clicking Fix with AI sends structured prompt and closes popover.
  byLabel(tree, 'Fix with AI: Requirement R1').props.onClick();
  assert.equal(prompts.length, 1);
  assert.match(prompts[0].prompt, /\[FAIL · SPEC\] Requirement R1/);
  assert.equal(prompts[0].item?.id, 'spec:R1');
  assert.equal(shared.__ux931Hooks.state, false);

  // Reopen and click Fix all with AI.
  shared.__ux931Hooks.state = true;
  tree = InteractiveHealthPill(props);
  byLabel(tree, 'Fix all with AI').props.onClick();
  assert.equal(prompts.length, 2);
  assert.match(prompts[1].prompt, /1\. \[FAIL · SPEC\]/);
  assert.match(prompts[1].prompt, /2\. \[WARN · DFM\]/);
  assert.equal(prompts[1].item, undefined);
  assert.equal(shared.__ux931Hooks.state, false);
});

test('StudioTopBar consolidates export actions into Export menu and renders DesignHealthPill', () => {
  const report = computeDesignHealth({
    spec: { summary: { pass: 2, fail: 0, unknown: 0 }, outcomes: {} },
  });
  const html = renderStudioTopBar({
    file: {
      name: 'Bracket-01',
      dirty: false,
      rename() {},
      newPart() {},
      async open() {},
      save() {},
      async insertPart() {},
    },
    workspace: {
      rendering: false,
      drawing: false,
      sketchButton: null,
      requestMode() {},
      requestSketch() {},
      finishSketch() {},
      finishBlocked: false,
      focus: { remember() {}, take: () => null, dialog: null },
    },
    history: {
      undo: { text: 'Undo', disabled: true },
      redo: { text: 'Redo', disabled: true },
      replay() {},
    },
    panels: {
      chat: { open: false, toggle() {} },
      library: { open: false, toggle() {} },
      parameters: { open: false, toggle() {} },
      versions: { open: false, toggle() {} },
    },
    template: {
      doc: emptyDoc(),
      onTemplate() {},
      onNotice() {},
    },
    exchange: {
      stl() {},
      async threeMf() {},
      async step() {},
      editableCopy: { async run() {}, disabled: false },
      async iges() {},
    },
    health: {
      report,
      onSelectEntities() {},
      onFixWithAi() {},
    },
  });

  // Unified Export trigger exists; individual topbar export buttons are consolidated.
  assert.match(html, /aria-label="Export"/);
  assert.doesNotMatch(html, /aria-label="Export STL"/);
  assert.doesNotMatch(html, /aria-label="Export 3MF"/);
  assert.doesNotMatch(html, /aria-label="Export STEP"/);
  assert.doesNotMatch(html, /aria-label="Export IGES"/);
  assert.doesNotMatch(html, /aria-label="Review editable STEP copy"/);

  // Design health pill is rendered in topbar.
  assert.match(html, /aria-label="Design health: ✓ Spec 2\/2"/);
  assert.match(html, /data-health-status="ok"/);

  // #1364: Topbar Projects breadcrumb & brand button are interactive menu triggers, and hidden model file input accepts STEP/STL/DXF.
  assert.match(html, /data-topbar-projects-menu="true"/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /data-topbar-brand-btn="true"/);
  assert.match(html, /data-studio-file-input="model"/);
  assert.match(html, /\.step,\.stp,\.stl/);
});

test('validateExportFileStem and ExportMenu block empty and OS reserved-character filenames (#1889)', () => {
  assert.deepEqual(validateExportFileStem(''), { ok: false, reason: 'empty', invalidChars: '' });
  assert.deepEqual(validateExportFileStem('   '), { ok: false, reason: 'empty', invalidChars: '' });
  assert.deepEqual(validateExportFileStem('...'), { ok: false, reason: 'empty', invalidChars: '' });
  const reserved = validateExportFileStem('test<>:"/\\|?*');
  assert.equal(reserved.ok, false);
  if (!reserved.ok) {
    assert.equal(reserved.reason, 'reserved-chars');
    assert.equal(reserved.invalidChars, '<>:"/\\|?*');
  }
  assert.deepEqual(validateExportFileStem('브래킷_01'), { ok: true, stem: '브래킷_01' });

  const makeExchange = (fileStem: string, calls: string[]): ExportMenuExchange => ({
    fileStem,
    onFileStemChange() {},
    stl() { calls.push('stl'); },
    async threeMf() { calls.push('3mf'); },
    async step() { calls.push('step'); },
  });

  // Empty filename: renders inline alert, marks input invalid, and disables all export menuitem buttons.
  const emptyHtml = renderToStaticMarkup(createElement(ExportMenu, { exchange: makeExchange('   ', []), defaultOpen: true }));
  assert.match(emptyHtml, /data-export-filename-error="empty"/);
  assert.match(emptyHtml, /aria-invalid="true"/);
  assert.match(emptyHtml, /aria-label="Export STL"[^>]*disabled=""/);
  assert.match(emptyHtml, /aria-label="Export STEP"[^>]*disabled=""/);
  assert.match(emptyHtml, /role="radiogroup"/);
  assert.match(emptyHtml, /role="radio"/);

  // OS reserved chars in KO: renders localized inline alert and disables all export menuitem buttons.
  const prevWindow = (globalThis as Loose).window;
  const prevStorage = globalThis.localStorage;
  try {
    const mockStorage = {
      getItem: (k: string) => (k === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null),
      setItem() {},
      removeItem() {},
    };
    (globalThis as Loose).localStorage = mockStorage;
    (globalThis as Loose).window = { ...(prevWindow ?? {}), localStorage: mockStorage, addEventListener() {}, removeEventListener() {} };
    const reservedHtml = renderToStaticMarkup(
      createElement(StudioLocaleProvider, null, createElement(ExportMenu, { exchange: makeExchange('test<>:"/\\|?*', []), defaultOpen: true })),
    );
    assert.match(reservedHtml, /data-export-filename-error="reserved-chars"/);
    assert.ok(reservedHtml.includes('문자를 사용할 수 없습니다'), `Expected KO reserved char error, got: ${reservedHtml}`);
    assert.match(reservedHtml, /aria-label="Export STEP"[^>]*disabled=""/);
  } finally {
    (globalThis as Loose).localStorage = prevStorage;
    (globalThis as Loose).window = prevWindow;
  }

  // Interactive guard: clicking menuitem while filename is invalid does not invoke export callback.
  const blockedCalls: string[] = [];
  shared.__ux931Hooks = { state: true };
  const blockedTree = InteractiveExportMenu({ exchange: makeExchange('', blockedCalls) });
  byLabel(blockedTree, 'Export STEP').props.onClick();
  assert.deepEqual(blockedCalls, []);
});

test('StudioTopBar title rename Escape cancels edit and restores previous tab title (#1889)', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'cad-topbar-escape-'));
  try {
    const outfile = join(temp, 'topbar-interactive.mjs');
    await build({
      entryPoints: [resolve('src/ui/StudioTopBar.tsx')],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      jsx: 'automatic',
      logLevel: 'silent',
      plugins: [{
        name: 'stub-topbar-interactive',
        setup(b) {
          b.onResolve({ filter: /^(react(?:\/jsx-runtime)?|react-dom|@\/components\/ui\/.+|\.\.\/app\/samples|\.\/atoms)$/ }, args => ({ path: args.path, namespace: 'stub' }));
          b.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => {
            if (path === 'react') {
              return {
                contents: `
                  export const useState = (init) => {
                    const h = globalThis.__topbarTestHooks;
                    const idx = h.stateCursor++;
                    if (!(idx in h.states)) h.states[idx] = typeof init === 'function' ? init() : init;
                    return [h.states[idx], (next) => { h.states[idx] = typeof next === 'function' ? next(h.states[idx]) : next; }];
                  };
                  export const useRef = (init) => {
                    const h = globalThis.__topbarTestHooks;
                    const idx = h.refCursor++;
                    if (!(idx in h.refs)) h.refs[idx] = { current: init };
                    return h.refs[idx];
                  };
                  export const useEffect = () => {};
                  export const useLayoutEffect = () => {};
                  export const useContext = (ctx) => ctx?._defaultValue ?? null;
                  export const createContext = (v) => ({ Provider: 'provider', _defaultValue: v });
                  export const useCallback = (fn) => fn;
                  export const useMemo = (fn) => fn();
                  export const Suspense = ({ children }) => children;
                  export const lazy = (fn) => fn;
                  export const cloneElement = (el) => el;
                  export const isValidElement = () => false;
                `,
              };
            }
            if (path === 'react/jsx-runtime') {
              return { contents: 'export const jsx = (type, props) => ({ type, props }), jsxs = jsx, Fragment = "fragment";' };
            }
            if (path === 'react-dom') {
              return { contents: 'export const createPortal = (c) => c;' };
            }
            if (path === '../app/samples') {
              return { contents: 'export const ROBOT_SAMPLES = []; export const robotSampleFile = async () => null;' };
            }
            if (path === './atoms') {
              return { contents: 'export const Icon = "icon"; export const ShortcutKeys = "kbd";' };
            }
            return {
              contents: `
                export const Button = 'button';
                export const Badge = 'span';
                export const Input = 'input';
                export const Kbd = 'kbd';
                export const ShortcutKeys = 'span';
                export const Checkbox = 'input';
                export const DropdownMenu = 'div';
                export const DropdownMenuContent = 'div';
                export const DropdownMenuItem = 'div';
                export const DropdownMenuSeparator = 'hr';
                export const DropdownMenuTrigger = 'div';
                export const ToolIconButton = 'button';
              `,
            };
          });
        },
      }],
    });
    const mod = await import(pathToFileURL(outfile).href);
    const InteractiveTopBar = mod.StudioTopBar as (props: Loose) => Loose;

    (globalThis as Loose).__topbarTestHooks = { states: [], refs: [], stateCursor: 0, refCursor: 0 };
    let currentName = 'Part Studio 56';
    const renameCalls: string[] = [];
    const renderTopBar = () => {
      (globalThis as Loose).__topbarTestHooks.stateCursor = 0;
      (globalThis as Loose).__topbarTestHooks.refCursor = 0;
      return InteractiveTopBar({
        file: {
          name: currentName,
          dirty: false,
          rename(next: string) {
            renameCalls.push(next);
            currentName = next;
          },
          newPart() {},
          async open() {},
          save() {},
          async insertPart() {},
        },
        workspace: {
          rendering: false,
          drawing: false,
          sketchButton: null,
          requestMode() {},
          requestSketch() {},
          finishSketch() {},
          finishBlocked: false,
          focus: { remember() {}, take: () => null, dialog: null },
        },
        history: { undo: { text: 'Undo', disabled: true }, redo: { text: 'Redo', disabled: true }, replay() {} },
        panels: { chat: { open: false, toggle() {} }, library: { open: false, toggle() {} }, parameters: { open: false, toggle() {} }, versions: { open: false, toggle() {} } },
        template: { doc: emptyDoc(), onTemplate() {}, onNotice() {} },
        exchange: { stl() {}, async threeMf() {}, async step() {} },
      });
    };

    const findTitleInput = (tree: Loose) => walk(tree).find(el => el.props?.['data-topbar-title-input'] === 'true');
    let blurred = false;
    let selected = false;

    // 1. Focus title input -> selects text and records original name.
    let tree = renderTopBar();
    let input = findTitleInput(tree);
    assert.ok(input, 'expected topbar title input');
    assert.equal(input.props.value, 'Part Studio 56');
    input.props.onFocus({ currentTarget: { select() { selected = true; } } });
    assert.equal(selected, true);

    // 2. Clear to empty string during editing (Ctrl+A + Backspace) -> allowed without leaking first char.
    tree = renderTopBar();
    input = findTitleInput(tree);
    input.props.onChange({ target: { value: '' } });
    tree = renderTopBar();
    input = findTitleInput(tree);
    assert.equal(input.props.value, '');
    assert.equal(currentName, 'Part Studio 56');

    // 3. Type replacement name -> live-renames document while editing.
    input.props.onChange({ target: { value: '테스트명' } });
    assert.equal(currentName, '테스트명');
    tree = renderTopBar();
    input = findTitleInput(tree);
    assert.equal(input.props.value, '테스트명');

    // 4. Press Escape -> restores original "Part Studio 56", blurs, and subsequent onBlur does NOT re-commit "테스트명".
    input.props.onKeyDown({
      key: 'Escape',
      keyCode: 27,
      nativeEvent: { isComposing: false },
      preventDefault() {},
      currentTarget: {
        blur() {
          blurred = true;
          input.props.onBlur();
        },
      },
    });
    assert.equal(blurred, true);
    assert.equal(currentName, 'Part Studio 56');
    tree = renderTopBar();
    input = findTitleInput(tree);
    assert.equal(input.props.value, 'Part Studio 56');
    assert.equal(renameCalls.at(-1), 'Part Studio 56');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('#2029: Active document tab title ("파트 56") syncs export filename stem, STEP/3MF messages localize 100% without raw paths/hashes, and ModelExportDialogs uses isolated Suspense', () => {
  // 1. Active Korean tab title "파트 56" formats & sanitizes cleanly without reverting to "Bracket-01".
  const localizedTabTitle = formatDocumentTabTitle({ title: 'Part Studio 56' }, 'ko');
  assert.equal(localizedTabTitle, '파트 56');
  assert.equal(sanitizeExportFileStem(localizedTabTitle), '파트 56');

  const menuHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ExportMenu, {
        defaultOpen: true,
        exchange: {
          fileStem: sanitizeExportFileStem(localizedTabTitle),
          onFileStemChange: () => {},
          stl() {},
          async threeMf() {},
          async step() {},
        },
      }),
    ),
  );
  assert.match(menuHtml, /aria-label="내보내기 파일 이름"[^>]*value="파트 56"/);
  assert.doesNotMatch(menuHtml, /Bracket-01/);

  // 2. STEP loss message "Native parameters and expressions are not included." localizes cleanly in KO and EN.
  assert.equal(
    localizeStepLoss('Native parameters and expressions are not included.', (k, v) => studioT('ko', k, v)),
    '네이티브 파라미터와 수식은 포함되지 않습니다.',
  );
  assert.equal(
    localizeStepLoss('Native parameters and expressions are not included.', (k, v) => studioT('en', k, v)),
    'Native parameters and expressions are not included.',
  );

  // 3. 3MF Korean toast strings contain zero English "1 body", zero "/Metadata/thumbnail.png" internal path,
  // and `exportThreeMf` omits raw 16-char sourceRevision hashes from user-facing toast hints.
  const koTitle = studioT('ko', 'toast.threeMfExportWritten', {
    count: studioT('ko', 'stlExport.bodyCountOne'),
    triangles: '12',
    size: '352 KB',
  });
  assert.equal(koTitle, '3MF 내보내기 완료: 바디 1개, 삼각형 12개 · 352 KB');
  const koThumb = studioT('ko', 'threeMf.toast.embeddedThumbnail');
  assert.equal(koThumb, 'PNG 썸네일이 포함되었습니다.');
  assert.doesNotMatch(koThumb, /Metadata\/thumbnail\.png/);

  const exportsSrc = readFileSync(resolve('src/files/useModelExports.ts'), 'utf8');
  assert.doesNotMatch(exportsSrc, /threeMf\.toast\.sourceRevision/, '3MF toast must not expose raw 16-char source revision hashes');

  // 4. ModelExportDialogs is wrapped in its own isolated <Suspense fallback={null}> so opening STL export never suspends ancestor UI.
  const portalsSrc = readFileSync(
    resolve('src/app/controllers/stageOverlays/StageModalPortals.tsx'),
    'utf8',
  );
  assert.match(portalsSrc, /<Suspense fallback=\{null\}>\s*<ModelExportDialogs controller=\{modelExports\} \/>\s*<\/Suspense>/);
});
