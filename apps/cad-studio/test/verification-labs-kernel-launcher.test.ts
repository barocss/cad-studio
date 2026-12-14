import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { starterDoc } from '@barocss/cad-model/doc';
import { hasDocBatchFastenerScope, hasDocHingeCableRoute } from '@barocss/cad-model/assembly';
import { extractDocSleeveMating } from '@barocss/cad-model/mfg';
import { listDocRigidBlocks } from '@barocss/cad-model/sketch';
import {
  buildBatchFastenerDemoDoc,
  buildFitCouponDemoDoc,
  buildHingeCableDemoDoc,
  buildRigidBlockDemoDoc,
} from '@barocss/studio-plugin-labs-kernel-qa/kernelLabDemos';
import { BatchFastenerPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/BatchFastenerPanel';
import { BooleanContactPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/BooleanContactPanel';
import { CertifiedPredicatesPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/CertifiedPredicatesPanel';
import { DirectManipulationPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/DirectManipulationPanel';
import { ExactThickenPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/ExactThickenPanel';
import { FitCouponPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/FitCouponPanel';
import { HingeCablePanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/HingeCablePanel';
import { KernelThroughputPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/KernelThroughputPanel';
import { NonManifoldBooleanPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/NonManifoldBooleanPanel';
import { NurbsSurfaceJoinPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/NurbsSurfaceJoinPanel';
import { ProfileSimilarityPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/ProfileSimilarityPanel';
import { RigidBlockPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/RigidBlockPanel';
import { SmoothScrewPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/SmoothScrewPanel';
import { StepNamedUcsPanel } from '@barocss/studio-plugin-labs-kernel-qa/panels/StepNamedUcsPanel';

const FIXTURE_PANELS = [
  ['NurbsSurfaceJoinPanel', NurbsSurfaceJoinPanel],
  ['DirectManipulationPanel', DirectManipulationPanel],
  ['BooleanContactPanel', BooleanContactPanel],
  ['CertifiedPredicatesPanel', CertifiedPredicatesPanel],
  ['ExactThickenPanel', ExactThickenPanel],
  ['KernelThroughputPanel', KernelThroughputPanel],
  ['NonManifoldBooleanPanel', NonManifoldBooleanPanel],
  ['ProfileSimilarityPanel', ProfileSimilarityPanel],
  ['SmoothScrewPanel', SmoothScrewPanel],
  ['StepNamedUcsPanel', StepNamedUcsPanel],
  ['FitCouponPanel', FitCouponPanel],
  ['HingeCablePanel', HingeCablePanel],
  ['RigidBlockPanel', RigidBlockPanel],
  ['BatchFastenerPanel', BatchFastenerPanel],
] as const;

test('all 14 fixture-gated Kernel verification lab panels render a Load Demo launcher on a normal part', () => {
  const doc = starterDoc();
  const noop = () => {};
  for (const [name, Panel] of FIXTURE_PANELS) {
    const html = renderToStaticMarkup(createElement(Panel, { doc, onCommit: noop }));
    assert.ok(html.length > 0, `${name} should render a launcher card instead of returning null`);
    if (name === 'NurbsSurfaceJoinPanel') {
      assert.match(html, /class-a-seam-audit|Load .* demo/, `${name} should render live Class-A seam audit or demo launcher`);
    } else {
      assert.match(html, /Load .* demo/, `${name} should render a one-click Load demo button`);
    }
  }
});

test('#2247 kernelLabDemos fixtures satisfy each panel activation predicate', () => {
  assert.ok(extractDocSleeveMating(buildFitCouponDemoDoc()), 'FitCoupon demo must extract sleeve mating');
  assert.equal(hasDocHingeCableRoute(buildHingeCableDemoDoc()), true, 'HingeCable demo must satisfy route check');
  assert.equal(listDocRigidBlocks(buildRigidBlockDemoDoc()).length, 1, 'RigidBlock demo must include 1 rigid block');
  assert.equal(hasDocBatchFastenerScope(buildBatchFastenerDemoDoc()), true, 'BatchFastener demo must satisfy scope check');
});
