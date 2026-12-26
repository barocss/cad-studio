import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  filterVerificationLabs,
  getVerificationLabIndexInCategory,
  stepVerificationLabInCategory,
  VERIFICATION_LAB_CATEGORIES,
  VERIFICATION_LAB_ENTRIES,
} from '../src/ui/verificationLabsSearchModel';

describe('verificationLabsSearchModel', () => {
  it('scopes to the active category when query is empty and covers all 59 labs', () => {
    let total = 0;
    for (const cat of VERIFICATION_LAB_CATEGORIES) {
      const res = filterVerificationLabs('', cat.id);
      assert.equal(res.isGlobalSearch, false);
      assert.ok(res.entries.length > 0);
      assert.ok(res.entries.every((e) => e.category === cat.id));
      total += res.entries.length;
    }
    assert.equal(total, VERIFICATION_LAB_ENTRIES.length);
  });

  it('searches globally across all categories by label, id, and domain keywords', () => {
    const fdtd = filterVerificationLabs('fdtd', 'kernel');
    assert.equal(fdtd.isGlobalSearch, true);
    assert.ok(fdtd.entries.some((e) => e.id === 'ecad-mcad-harness'));

    const worm = filterVerificationLabs('worm', 'domain');
    assert.equal(worm.isGlobalSearch, true);
    assert.ok(worm.entries.some((e) => e.id === 'precision-drives'));

    const cfrpDxf = filterVerificationLabs('cfrp dxf', 'simulation');
    assert.equal(cfrpDxf.isGlobalSearch, true);
    assert.equal(cfrpDxf.entries[0]?.id, 'composite-ply-draping');

    const miss = filterVerificationLabs('zzzz-nonexistent-lab', 'domain');
    assert.equal(miss.entries.length, 0);
  });

  it('computes 1-based category index and wraps prev/next stepping cleanly', () => {
    const pos = getVerificationLabIndexInCategory('assembly-kinematics', 'domain');
    assert.equal(pos.index, 1);
    assert.ok(pos.total >= 10);

    const prev = stepVerificationLabInCategory('assembly-kinematics', 'domain', -1);
    assert.equal(prev.category, 'domain');
    assert.notEqual(prev.id, 'assembly-kinematics');

    const next = stepVerificationLabInCategory(prev.id, 'domain', 1);
    assert.equal(next.id, 'assembly-kinematics');
  });

  it('#1969 isolates all 14 Kernel QA demo loaders into Labs Demo sandbox (reset=true), verifies truthful Doc intact probes, renders Profile Similarity results, persists selected lab across tab switches, and localizes KO chrome', async () => {
    const { emptyDoc } = await import('@barocss/cad-model/doc');
    const { t: studioT } = await import('../src/i18n/studioI18n');
    const { classifyPartEmptyInspectorState } = await import('../src/ui/SelectionInspector');
    const {
      loadPersistedLabsSelection,
      resetPersistedLabsSelectionForTest,
      savePersistedLabsSelection,
      VerificationLabsDrawer,
    } = await import('../src/ui/VerificationLabsDrawer');
    const kernelDemos = await import('../../../packages/studio-plugin-labs-kernel-qa/src/kernelLabDemos');
    const { KERNEL_QA_LAB_VIEWS_V3 } = await import('../../../packages/studio-plugin-labs-kernel-qa/src/index');

    // All 14 fixed demo-loading Kernel QA labs (+ native-point-tangent = 15 demo-loading labs; step-healing has no demo loader).
    const demoViews = KERNEL_QA_LAB_VIEWS_V3.filter(v => v.id !== 'step-healing');
    assert.equal(demoViews.length, 15);
    const panelEntries = await Promise.all(
      demoViews.map(async v => {
        const mod = await v.load();
        assert.equal(typeof mod.default, 'function', `${v.id} lazy view must resolve a valid React component`);
        return { id: v.id, Panel: mod.default };
      }),
    );

    // Collect all primary (`variant === 'default'`) or general `onClick` handlers inside the rendered element tree.
    const collectButtonOnClicks = (node: unknown, out: Array<{ isPrimary: boolean; fn: () => void }> = []): Array<{ isPrimary: boolean; fn: () => void }> => {
      if (!node || typeof node !== 'object') return out;
      if (Array.isArray(node)) {
        for (const child of node) collectButtonOnClicks(child, out);
        return out;
      }
      const el = node as { type?: unknown; props?: Record<string, unknown> };
      if (el.props && typeof el.props.onClick === 'function') {
        out.push({
          isPrimary: el.props.variant === 'default',
          fn: el.props.onClick as () => void,
        });
      }
      if (typeof el.type === 'function') {
        const rendered = (el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {});
        return collectButtonOnClicks(rendered, out);
      }
      return collectButtonOnClicks(el.props?.children, out);
    };

    const translateKo = (key: string, params?: Record<string, string | number>) =>
      studioT('ko', key as never, params);

    // Also verify the 16th Kernel QA view (`step-healing`) renders localized Korean chrome cleanly.
    const stepHealingView = KERNEL_QA_LAB_VIEWS_V3.find(v => v.id === 'step-healing')!;
    const StepHealingPanel = (await stepHealingView.load()).default;
    const stepHealingKoHtml = renderToStaticMarkup(
      React.createElement(StepHealingPanel as unknown as React.ComponentType<Record<string, unknown>>, {
        doc: emptyDoc(),
        onCommit: () => true,
        t: translateKo,
      }),
    );
    assert.match(stepHealingKoHtml, /STEP 스트레스 및 자동 힐링 진단/);

    for (const { id, Panel } of panelEntries) {
      const commits: Array<{ doc: ReturnType<typeof emptyDoc>; reset?: boolean }> = [];
      const userDoc = emptyDoc();
      let capturedClicks: Array<{ isPrimary: boolean; fn: () => void }> = [];
      const panelProps = {
        doc: userDoc,
        bodies: [],
        evaluatedOk: true,
        onCommit: (next: ReturnType<typeof emptyDoc>, reset?: boolean) => {
          commits.push({ doc: next, reset });
          return true;
        },
        t: translateKo,
        sandboxIsolated: false,
        isOriginDocIntact: () => true,
      };
      const CaptureHarness = () => {
        const tree = (Panel as unknown as (p: Record<string, unknown>) => React.ReactElement)(panelProps);
        capturedClicks = collectButtonOnClicks(tree);
        return tree;
      };
      const koHtml = renderToStaticMarkup(React.createElement(CaptureHarness));
      assert.ok(koHtml.length > 40, `${id} must render non-empty markup`);
      // Verify KO title/button localization is active (contains Hangul, no raw kernelQa.* key leak).
      assert.doesNotMatch(koHtml, /designPlugins\.kernelQa\./, `${id} must not leak raw i18n keys`);
      assert.match(koHtml, /[가-힣]/, `${id} must render localized Korean chrome`);

      let invoked = false;
      for (const candidate of [...capturedClicks.filter(c => c.isPrimary), ...capturedClicks.filter(c => !c.isPrimary)]) {
        try {
          candidate.fn();
        } catch {
          // Ignore non-loader buttons expecting DOM event arguments.
        }
        if (commits.length > 0) {
          invoked = true;
          break;
        }
      }
      assert.equal(invoked, true, `${id} must expose a demo load button that commits a fixture doc`);
      assert.equal(commits.length, 1, `${id} demo loader must commit exactly once`);
      assert.equal(
        commits[0]!.reset,
        true,
        `${id} demo loader MUST pass reset=true so commitFromLabs isolates into Labs Demo sandbox instead of overwriting Bracket-01`,
      );
    }

    // Profile Similarity loaded demo doc must carry profileSimilarityDemo=1 and render verified match rows immediately!
    const { registerDefaultCadExtensions } = await import('@barocss/cad-worker');
    registerDefaultCadExtensions();
    const ProfileSimilarityPanel = panelEntries.find(p => p.id === 'profile-similarity')!.Panel;
    const simDemoDoc = kernelDemos.buildProfileSimilarityDemoDoc();
    assert.equal(simDemoDoc.parameters?.profileSimilarityDemo, 1);
    const simActiveHtml = renderToStaticMarkup(
      React.createElement(ProfileSimilarityPanel as unknown as React.ComponentType<Record<string, unknown>>, {
        doc: simDemoDoc,
        bodies: [],
        evaluatedOk: true,
        onCommit: () => {},
        t: translateKo,
        sandboxIsolated: true,
        isOriginDocIntact: () => true,
      }),
    );
    assert.match(simActiveHtml, /LIB-02 CNC L-Bracket[\s\S]*사본 삽입/, 'ProfileSimilarityPanel must render verified similarity matches once demo doc is loaded');

    // Assembly fixtures (Batch Fastener / Hinge Cable) have instances > 0 & bodies === 0 -> must classify as 'has-instances', not 'truly-empty'.
    const batchDoc = kernelDemos.buildBatchFastenerDemoDoc();
    const hingeDoc = kernelDemos.buildHingeCableDemoDoc();
    assert.equal(classifyPartEmptyInspectorState(batchDoc, 0).kind, 'has-instances');
    assert.equal(classifyPartEmptyInspectorState(hingeDoc, 0).kind, 'has-instances');

    // Truthful Doc intact verification: false when NOT sandbox-isolated or when origin doc was mutated; true only when isolated & unmutated.
    const docA = emptyDoc();
    const snapA = JSON.stringify(docA);
    assert.equal(
      kernelDemos.verifyKernelProbeDocIntact(snapA, docA, false, () => true),
      false,
      'probe must report Doc intact=NO if demo overwrote user doc without Labs Demo sandbox isolation',
    );
    assert.equal(
      kernelDemos.verifyKernelProbeDocIntact(snapA, simDemoDoc, true, () => true),
      false,
      'probe must report Doc intact=NO if probe mutated the active document',
    );
    assert.equal(
      kernelDemos.verifyKernelProbeDocIntact(snapA, docA, true, () => false),
      false,
      'probe must report Doc intact=NO if origin user document baseline drifted',
    );
    assert.equal(
      kernelDemos.verifyKernelProbeDocIntact(snapA, docA, true, () => true),
      true,
      'probe reports Doc intact=YES when sandbox-isolated and both probe + origin baseline remain untouched',
    );

    // VerificationLabsDrawer persists selected category + lab across unmount/remount (`속성 ↔ 실험실`) and never strips reset=true on step-named-ucs.
    resetPersistedLabsSelectionForTest();
    savePersistedLabsSelection({
      category: 'kernel',
      workbenchCategory: 'all',
      scopeFilter: 'all',
      activeLab: 'nurbs-surface-join',
    });
    const persisted = loadPersistedLabsSelection();
    assert.equal(persisted.category, 'kernel');
    assert.equal(persisted.activeLab, 'nurbs-surface-join');
    const remountHtml = renderToStaticMarkup(
      React.createElement(VerificationLabsDrawer, {
        doc: emptyDoc(),
        bodies: [],
        evaluatedOk: true,
        defaultOpen: true,
        onCommit: () => true,
      }),
    );
    assert.match(remountHtml, /NURBS Surface Join/, 'remounted VerificationLabsDrawer must restore NURBS Surface Join instead of resetting to Direct Modeling');
    resetPersistedLabsSelectionForTest();

    const drawerSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/VerificationLabsDrawer.tsx'), 'utf8');
    assert.doesNotMatch(drawerSrc, /onCommit\(next,\s*false\)/, 'VerificationLabsDrawer must never strip reset=true on step-named-ucs');

    // Right inspector .dock-body must not shrink-clip overflowing Kernel Labs content (`flex: 0 0 auto`).
    const layoutCss = readFileSync(resolve(import.meta.dirname, '../src/ui/viewport-hud-layout.css'), 'utf8');
    assert.match(layoutCss, /\.studio\.ia-3panel\s+\.dock\s*>\s*\.dock-scroll\s*>\s*\.dock-body[\s\S]{0,120}flex:\s*0\s+0\s+auto;/);
  });
});
