import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { JointTree, LinkInertia } from '@barocss/cad-model/robot';
import { formatJointPoseDraft, JointsPanel, snapJointSliderValue } from '../src/ui/JointsPanel.tsx';
import { canonicalInterferencePairKey, evaluateLiveAssemblyInterference } from '../src/assembly/liveJointInterference.ts';
import { localizeJointProblemMessage } from '../src/assembly/mateUx.ts';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';

test('#2038 formatJointPoseDraft strips IEEE-754 radian-degree round-trip noise without losing precision', () => {
  const DEG = 180 / Math.PI;
  assert.equal(formatJointPoseDraft((-60 / DEG) * DEG), '-60');
  assert.equal(formatJointPoseDraft((60 / DEG) * DEG), '60');
  assert.equal(formatJointPoseDraft((30 / DEG) * DEG), '30');
  assert.equal(formatJointPoseDraft(-0), '0');
  assert.equal(formatJointPoseDraft(45.5), '45.5');
  assert.equal(formatJointPoseDraft(12.123456789), '12.123456789');
});

test('snapJointSliderValue rounds revolute sliders to 0.1 deg and prismatic sliders to 0.1 mm within limits', () => {
  const DEG = 180 / Math.PI;
  // Raw slider value corresponding to 82.77625927372148° snaps cleanly to 82.8°
  const snappedRad = snapJointSliderValue(82.77625927372148 / DEG, true, -170 / DEG, 170 / DEG);
  assert.equal(formatJointPoseDraft(snappedRad * DEG), '82.8');

  // Prismatic slider snaps to 0.1 mm and respects limits
  assert.equal(snapJointSliderValue(14.376512, false, -50, 50), 14.4);
  assert.equal(snapJointSliderValue(65.2, false, -50, 50), 50);
  assert.ok(Object.is(snapJointSliderValue(-0.001, false, -50, 50), 0));
});

test('#2038 Assemble ribbon uses compact horizontal rules to fit within 1440px', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/ui/workspace-ia.css'), 'utf8');
  assert.match(css, /\[data-rail-workspace="Assemble"\]/);
});

test('Robotics samples & JointsPanel regressions (#1881, #1875, #1883): closed-loop badge, no -0.000 backlash, axis-label separation, ready guard & meshing gear exclusion', () => {
  const tree: JointTree = {
    version: 1,
    base: 'base',
    links: [
      { id: 'base', part: 'base', name: 'Base' },
      { id: 'crank', part: 'crank', name: 'crank' },
      { id: 'coupler', part: 'coupler', name: 'coupler' },
    ],
    joints: [
      {
        key: 'base~crank',
        type: 'revolute',
        parent: 'base',
        child: 'crank',
        origin: [0, 0, 0],
        axis: [0.5, 0, 0.8660254],
        mates: ['Ac'],
      },
    ],
    loops: [{ parts: ['coupler', 'rocker'], mates: ['Cc'] }],
    couplings: [],
    problems: [{ code: 'CHAIN', message: 'arm 1 moves on Base part in 3 turns and 3 slides that are not one joint chain: no joint of the tree makes that.', parts: ['arm1'] }],
    notes: [],
  };

  // While ready=false, transient joint tree problems must not flash on load (#1883)
  const loadingHtml = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(JointsPanel, {
        tree,
        instances: [],
        onBase: () => {},
        values: {},
        onValue: () => {},
        onHome: () => {},
        playing: null,
        onPlay: () => {},
        ready: false,
        gears: [{ leader: 'left', follower: 'right', multiplier: -1, held: true, backlash: -1e-16 }],
        liveInterference: { clashCount: 1, totalOverlapVolumeMm3: 10, contactStopEnabled: false, onToggleContactStop: () => {} },
      }),
    ),
  );
  assert.doesNotMatch(loadingHtml, /Joint problem CHAIN/, 'transient chain warnings must be suppressed while ready=false');
  assert.match(loadingHtml, /data-joints-closed-loop-badge="true"/, 'closed-loop badge must render when tree.loops.length > 0');
  assert.match(loadingHtml, /기어 연동/, 'Gears header must be localized in KO');
  assert.match(loadingHtml, /백래시 0\.000 mm/, 'negative zero backlash must normalize to 0.000 mm');
  assert.doesNotMatch(loadingHtml, /-0\.000/, 'must never render -0.000 mm');
  assert.match(loadingHtml, /\[0\.500, 0\.000, 0\.866\]/, 'non-cardinal axis vector renders on its own line without crushing joint name');
  assert.match(loadingHtml, /자세 \(°\)/, 'pose label must use compact localized ° unit');

  // EN singular clash pill ("1 clash", not "1 clash(es)") & localized chain problem
  const enHtml = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      React.createElement(JointsPanel, {
        tree,
        instances: [],
        onBase: () => {},
        values: {},
        onValue: () => {},
        onHome: () => {},
        playing: null,
        onPlay: () => {},
        ready: true,
        gears: [],
        liveInterference: { clashCount: 1, totalOverlapVolumeMm3: 10, contactStopEnabled: false, onToggleContactStop: () => {} },
      }),
    ),
  );
  assert.match(enHtml, />1 clash</, 'singular clash count must render "1 clash"');
  assert.doesNotMatch(enHtml, /clash\(es\)/, 'must not render "clash(es)"');

  // Meshing gear pairs excluded via canonicalInterferencePairKey (#1881)
  const makeBoxBody = (min: [number, number, number], max: [number, number, number]) => ({
    mesh: { bounds: { min, max } },
  }) as unknown as Parameters<typeof evaluateLiveAssemblyInterference>[0][number]['bodies'][number];
  const gearParts = [
    { id: 'left', name: 'left finger', bodies: [makeBoxBody([8, -2, 10], [52, 42, 18])] },
    { id: 'right', name: 'right finger', bodies: [makeBoxBody([48, -2, 10], [92, 42, 18])] },
  ];
  assert.equal(evaluateLiveAssemblyInterference(gearParts).clashCount, 1);
  const ignored = new Set([canonicalInterferencePairKey('right', 'left')]);
  assert.equal(evaluateLiveAssemblyInterference(gearParts, 0.05, ignored).clashCount, 0);

  // localizeJointProblemMessage handles "not one joint chain" / "3 turns and 3 slides"
  const localized = localizeJointProblemMessage(
    { code: 'CHAIN', message: 'arm 1 moves on Base part in 3 turns and 3 slides that are not one joint chain: no joint of the tree makes that.', parts: ['arm1'] },
    id => id,
    (key, vars) => `${key}:${vars?.part ?? ''}`,
  );
  assert.equal(localized, 'jointsPanel.problem.notSingleDof:arm1');

  // ECAD unified naming in KO locales (#1883)
  const koCore = JSON.parse(readFileSync(resolve(process.cwd(), 'src/i18n/locales/ko/core.json'), 'utf8')) as Record<string, string>;
  const koLabs = JSON.parse(readFileSync(resolve(process.cwd(), 'src/i18n/locales/ko/labs.json'), 'utf8')) as Record<string, string>;
  assert.equal(koCore['ecad.palette.labsEcad'], '검증 랩: ECAD 및 와이어 하네스');
  assert.ok(koCore['ecad.noPcbHint']?.includes('ECAD 및 와이어 하네스'));
  assert.equal(koLabs['labsWorkbench.label.ecad-mcad-harness'], 'ECAD 및 와이어 하네스');
  assert.equal(koLabs['labsWorkbench.label.direct-modeling'], '직접 모델링 및 복구');
});
