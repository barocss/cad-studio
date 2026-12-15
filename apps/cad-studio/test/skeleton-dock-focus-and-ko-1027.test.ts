import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type tsType from 'typescript';
import { emptyDoc } from '@barocss/cad-model/doc';
import { solveSketch3D } from '@barocss/cad-model/frames/sketch3d';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import {
  parseTypedLength3D,
  reduceSkeletonTypedLengthKey,
  resolveTypedLengthTarget3D,
} from '../src/skeleton/skeletonDrawHud';
import {
  diagnoseDraft,
  NO_SELECTION,
  offers,
  statusText,
  type SkeletonDraft,
  type WorkPlane,
} from '../src/skeleton/skeletonTool';
import { constraintNumberError, type SkeletonEditor } from '../src/skeleton/useSkeletonEditor';
import { preventDockPointerFocus, SkeletonFloatingDock } from '../src/ui/SkeletonFloatingDock';
import { SkeletonPanel } from '../src/ui/SkeletonPanel';

function makeMockButtonTarget(): {
  readonly target: HTMLElement;
  blurred: () => boolean;
} {
  let didBlur = false;
  const target = {
    nodeType: 1,
    tagName: 'BUTTON',
    tabIndex: 0,
    isContentEditable: false,
    getAttribute: (name: string) => (name === 'data-sketch3d-plane' ? 'xz' : null),
    closest: () => null,
    blur: () => {
      didBlur = true;
    },
  } as unknown as HTMLElement;
  return { target, blurred: () => didBlur };
}

function makeMockTextInputTarget(): HTMLElement {
  return {
    nodeType: 1,
    tagName: 'INPUT',
    type: 'text',
    tabIndex: 0,
    isContentEditable: false,
    getAttribute: () => null,
    closest: (selector: string) => (selector.includes('input') ? {} : null),
    blur: () => {},
  } as unknown as HTMLElement;
}

function makeKeyEvent(
  key: string,
  target: EventTarget | null,
): {
  readonly event: KeyboardEvent;
  prevented: () => boolean;
  stopped: () => boolean;
} {
  let prevented = false;
  let stopped = false;
  const code =
    /^[0-9]$/.test(key) ? `Digit${key}` : key === 'Enter' || key === 'Backspace' || key === 'Escape' ? key : key;
  const event = {
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    defaultPrevented: false,
    isComposing: false,
    keyCode: key === 'Enter' ? 13 : 0,
    target,
    preventDefault: () => {
      prevented = true;
    },
    stopPropagation: () => {
      stopped = true;
    },
  } as unknown as KeyboardEvent;
  return { event, prevented: () => prevented, stopped: () => stopped };
}

function createSkeletonKeyboardBindings(
  skeletonKey: (event: KeyboardEvent) => boolean,
  hasSkeletonTypedLength: () => boolean,
): KeyboardBindings {
  const doc = emptyDoc();
  return {
    dialog: {
      blocked: false,
      paletteOpen: false,
      openPalette: () => {},
      closePalette: () => {},
      openHelp: () => {},
      dismissInspection: () => false,
    },
    model: {
      doc,
      evaluated: doc,
      bodiesFor: doc,
      bodies: [],
      marker: null,
      clipboard: { current: null },
      chatSelection: { current: null },
      selection: { faces: [], edges: [], bodies: [], sketches: [] },
      directSelection: [],
      canChange: () => true,
      commit: () => true,
      commitDirect: () => {},
      deleteSelection: () => {},
      clearSelection: () => {},
      fit: () => {},
      notice: () => {},
    },
    drawing: false,
    save: () => {},
    replayHistory: () => {},
    command: { active: null, start: () => {}, apply: () => {}, cancel: () => {}, repeat: () => {} },
    sketch: {
      current: null,
      update: () => {},
      finish: () => {},
      cancelAction: () => false,
      applyAction: () => false,
    },
    skeletonKey,
    hasSkeletonTypedLength,
    measurement: { active: false, canFocus: false, focus: () => {}, clear: () => {} },
    escape: {
      hasDirectCandidate: () => false,
      discardDirectCandidate: () => {},
      invalidateProjection: () => {},
      cancelSectionFacePick: () => false,
    },
  };
}

function createMockEditor(draft: SkeletonDraft, plane: WorkPlane = 'xz'): SkeletonEditor {
  const diagnosis = diagnoseDraft(draft, {});
  return {
    session: { node: null, draft, name: '3D Sketch 1' },
    begin: () => {},
    tool: null,
    historyAvailable: { undo: true, redo: false },
    diagnosis,
    selection: NO_SELECTION,
    select: () => {},
    mode: 'draw',
    setMode: () => {},
    bendKind: 'arc',
    setBendKind: () => {},
    filletRadiusMm: 6,
    setFilletRadiusMm: () => {},
    plane,
    setPlane: () => {},
    axis: null,
    setAxis: () => {},
    typedLength: '',
    hasTypedLength: () => false,
    linkedSweeps: [],
    addConstraint: () => {},
    constraintInputs: new Map(),
    invalidConstraintInput: false,
    setConstraintInput: () => {},
    commitConstraintInput: () => {},
    commitDeltaPoint: () => {},
    insertMidpoint: () => {},
    filletCorner: () => {},
    filletSelectedCorners: () => {},
    healDeleteSelected: () => {},
    straightenSelectedSegments: () => {},
    removeSelected: () => {},
    undo: () => {},
    redo: () => {},
    apply: () => {},
    finishAsSweep: () => {},
    cancel: () => {},
    onKey: () => false,
    lastDrag: null,
  };
}

describe('3D Sketch dock focus ergonomics & inline length Enter commit (#1027)', () => {
  it('preventDockPointerFocus calls preventDefault() so dock button pointer clicks do not steal canvas focus', () => {
    let prevented = false;
    preventDockPointerFocus({
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.equal(prevented, true);

    // Every JSX <Button> in SkeletonFloatingDock.tsx must wire onMouseDown={preventDockPointerFocus}
    const nodeRequire = createRequire(join(process.cwd(), 'package.json'));
    const ts = nodeRequire('typescript') as typeof tsType;
    const dockPath = resolve(
      process.cwd().endsWith('cad-studio') ? 'src/ui/SkeletonFloatingDock.tsx' : 'apps/cad-studio/src/ui/SkeletonFloatingDock.tsx',
    );
    const dockSource = readFileSync(dockPath, 'utf8');
    const sf = ts.createSourceFile(dockPath, dockSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let buttonCount = 0;
    const visit = (node: tsType.Node) => {
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        ts.isIdentifier(node.tagName) &&
        node.tagName.text === 'Button'
      ) {
        buttonCount += 1;
        const hasGuard = node.attributes.properties.some(
          attr =>
            ts.isJsxAttribute(attr) &&
            ts.isIdentifier(attr.name) &&
            attr.name.text === 'onMouseDown' &&
            attr.initializer &&
            ts.isJsxExpression(attr.initializer) &&
            attr.initializer.expression &&
            ts.isIdentifier(attr.initializer.expression) &&
            attr.initializer.expression.text === 'preventDockPointerFocus',
        );
        assert.ok(hasGuard, `SkeletonFloatingDock <Button> missing onMouseDown={preventDockPointerFocus}: ${node.getText(sf).slice(0, 120)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    assert.ok(buttonCount >= 9, `Expected >= 9 <Button>s in SkeletonFloatingDock, got ${buttonCount}`);

    // Smoke-render SkeletonFloatingDock cleanly
    const html = renderToStaticMarkup(
      createElement(SkeletonFloatingDock, { editor: createMockEditor({ points: [[0, 0, 0]], segments: [], constraints: [] }, 'xz') }),
    );
    assert.ok(html.includes('data-sketch3d-plane="xz"'));
  });

  it('clicking XZ plane then typing 30 + Enter commits 30 mm cleanly and resets typedLength even if a <button> had focus', () => {
    let plane: WorkPlane = 'xy';
    let typedLength = '';
    const committedLengths: number[] = [];
    let draft: SkeletonDraft = {
      points: [[0, 0, 0]],
      segments: [],
      constraints: [],
    };
    let chainFrom = 0;

    // 1. User clicks XZ plane button on the dock -> pointer mousedown prevents focus theft, plane switches to XZ
    let mouseDownPrevented = false;
    preventDockPointerFocus({ preventDefault: () => { mouseDownPrevented = true; } });
    assert.equal(mouseDownPrevented, true);
    plane = 'xz';

    // 2. Even if a <button> still had DOM focus (e.g. via keyboard Tab), typing "30" + Enter must commit 30 mm!
    const { target: xzButton } = makeMockButtonTarget();
    const skeletonKey = (e: KeyboardEvent): boolean => {
      const res = reduceSkeletonTypedLengthKey(typedLength, e);
      if (!res.handled) return false;
      e.preventDefault();
      e.stopPropagation();
      if (res.commit) {
        const lengthMm = parseTypedLength3D(res.next);
        if (lengthMm !== null) {
          const from = draft.points[chainFrom];
          const targetPt = resolveTypedLengthTarget3D({
            from,
            cursor: [from[0], from[1], from[2] + 50],
            lengthMm,
            plane,
            axis: null,
          });
          const nextIdx = draft.points.length;
          draft = {
            points: [...draft.points, targetPt],
            segments: [...draft.segments, [chainFrom, nextIdx]],
            constraints: [...draft.constraints, { kind: 'length', segment: draft.segments.length, value: lengthMm }],
          };
          chainFrom = nextIdx;
          committedLengths.push(lengthMm);
        }
        typedLength = '';
      } else {
        typedLength = res.next;
      }
      return true;
    };

    const bindings = createSkeletonKeyboardBindings(skeletonKey, () => typedLength.length > 0);

    for (const ch of ['3', '0']) {
      const k = makeKeyEvent(ch, xzButton);
      dispatchKey(k.event, bindings);
      assert.equal(k.prevented(), true);
      assert.equal(k.stopped(), true);
    }
    assert.equal(typedLength, '30');

    const enter1 = makeKeyEvent('Enter', xzButton);
    dispatchKey(enter1.event, bindings);
    assert.equal(enter1.prevented(), true, 'Enter must call preventDefault() before focused button can activate');
    assert.equal(enter1.stopped(), true, 'Enter must call stopPropagation()');
    assert.equal(typedLength, '', 'typedLength must clear after Enter commit');
    assert.deepEqual(committedLengths, [30]);
    assert.equal(draft.points.length, 2);
    assert.deepEqual(draft.points[1], [0, 0, 30]);

    // 3. Subsequent typing "35" + Enter commits 35 mm (NEVER "3035 mm"!)
    for (const ch of ['3', '5']) {
      dispatchKey(makeKeyEvent(ch, xzButton).event, bindings);
    }
    assert.equal(typedLength, '35');
    const enter2 = makeKeyEvent('Enter', xzButton);
    dispatchKey(enter2.event, bindings);
    assert.equal(typedLength, '');
    assert.deepEqual(committedLengths, [30, 35]);
    assert.deepEqual(draft.points[2], [0, 0, 65]);

    // 4. Backspace edits active typedLength even when a button has focus
    dispatchKey(makeKeyEvent('4', xzButton).event, bindings);
    dispatchKey(makeKeyEvent('2', xzButton).event, bindings);
    assert.equal(typedLength, '42');
    const bs = makeKeyEvent('Backspace', xzButton);
    dispatchKey(bs.event, bindings);
    assert.equal(bs.prevented(), true);
    assert.equal(typedLength, '4');

    // 5. Real text <input> must NOT be stolen by skeletonKey
    const inputEnter = makeKeyEvent('Enter', makeMockTextInputTarget());
    dispatchKey(inputEnter.event, bindings);
    assert.equal(inputEnter.prevented(), false, 'Text input Enter must stay native');
    assert.equal(typedLength, '4');
  });
});

describe('3D Sketch Inspector & Status KO localization (#1027)', () => {
  it('localizes statusText, offers, and constraintNumberError cleanly in KO while keeping exact EN defaults', () => {
    const draft: SkeletonDraft = {
      points: [[0, 0, 0], [30, 0, 0]],
      segments: [[0, 1]],
      constraints: [{ kind: 'length', segment: 0, value: 30 }],
    };
    const solve = solveSketch3D(draft.points, draft.segments, [{ kind: 'length', segment: 0, value: 30 }]);
    assert.equal(solve.status, 'under');

    assert.equal(statusText(solve), `Under-defined · ${solve.dof} free`);
    assert.equal(statusText(solve, 'en'), `Under-defined · ${solve.dof} free`);
    assert.equal(statusText(solve, 'ko'), `미구속 · 자유도 ${solve.dof}`);

    assert.equal(statusText({ ...solve, status: 'well', dof: 0 }, 'ko'), '완전 구속');
    assert.equal(statusText({ ...solve, status: 'over', redundant: [0] }, 'ko'), '과잉 구속 · 중복 1개');
    assert.equal(statusText({ ...solve, status: 'conflict', unmet: [{ constraint: 0, residual: 1 }] }, 'ko'), '구속 충돌 · 미충족 1개');

    assert.deepEqual(
      offers(draft, { points: [], segments: [0], constraints: [] }, 'xz', 'ko').map(o => o.label),
      ['길이', 'X축 방향', 'Y축 방향', 'Z축 방향'],
    );
    assert.deepEqual(
      offers(draft, { points: [0], segments: [], constraints: [] }, 'xz', 'ko').map(o => o.label),
      ['고정', 'XZ 평면 위', 'X축 위', 'Y축 위', 'Z축 위'],
    );
    assert.equal(constraintNumberError('length', '', 'en'), 'Enter a number.');
    assert.equal(constraintNumberError('length', '', 'ko'), '숫자를 입력하세요.');
    assert.equal(constraintNumberError('angle', '200', 'ko'), '0° 초과 180° 미만의 각도를 입력하세요.');
    assert.equal(constraintNumberError('length', '0', 'ko'), '0 mm보다 큰 값을 입력하세요.');
  });

  it('renders SkeletonPanel in KO without residual English status/picked/constraint/DOF text', () => {
    const draft: SkeletonDraft = {
      points: [[0, 0, 0], [30, 0, 0]],
      segments: [[0, 1]],
      constraints: [{ kind: 'length', segment: 0, value: 30 }],
    };
    const editor = createMockEditor(draft, 'xz');

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, 'ko']]);
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    };
    try {
      const koHtml = renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(SkeletonPanel, { editor, name: '3D 스케치 1' }),
        ),
      );
      assert.ok(koHtml.includes('미구속 · 자유도 5'), `Expected KO under-defined status in: ${koHtml}`);
      assert.ok(koHtml.includes('자유 점 파란색'), 'Expected KO free points blue hint');
      assert.ok(koHtml.includes('>선택<'), 'Expected KO Picked label');
      assert.ok(koHtml.includes('>없음<'), 'Expected KO nothing value');
      assert.ok(koHtml.includes('>길이<'), 'Expected KO Length constraint label');
      assert.ok(koHtml.includes('점 2개 · 선분 1개 · 자유도 5'), 'Expected KO DOF footer');
      assert.equal(koHtml.includes('Under-defined'), false);
      assert.equal(koHtml.includes('free points blue'), false);
      assert.equal(koHtml.includes('>Picked<'), false);
      assert.equal(koHtml.includes('>nothing<'), false);
      assert.equal(koHtml.includes('degrees of freedom'), false);

      // Verify EN remains intact
      store.set(STUDIO_LOCALE_STORAGE_KEY, 'en');
      const enHtml = renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(SkeletonPanel, { editor, name: '3D Sketch 1' }),
        ),
      );
      assert.ok(enHtml.includes('Under-defined · 5 free'));
      assert.ok(enHtml.includes('free points blue'));
      assert.ok(enHtml.includes('>Picked<'));
      assert.ok(enHtml.includes('>nothing<'));
      assert.ok(enHtml.includes('>Length<'));
      assert.ok(enHtml.includes('2 points · 1 segments · 5 degrees of freedom'));
    } finally {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
    }
  });
});
