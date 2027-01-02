import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  applyDiagnosticSafeRepairToNode,
  buildDiagnosticAiHandoff,
  isKernelDiagnostic,
  resolveFeatureDiagnostic,
  diagnosticMetricLabels,
  selectionFromDiagnostic,
  type KernelDiagnostic,
} from '../src/app/featureDiagnostic';
import type { FeatureFailure } from '../src/app/failedFeature';
import {
  computeCalloutPosition,
  ErrorDiagnosticCallout,
  ErrorDiagnosticSvgOverlay,
} from '../src/viewport/ErrorDiagnosticOverlay';
import { FeatureFailureNotice, localizeExtraValidationHint, localizeExtraValidationTitle } from '../src/ui/FeatureFailureNotice';
import { isZeroDeltaCommandNeutral, isZeroDeltaNeutralField } from '../src/app/commandZeroNeutral';
import { computeThickenHistorySafeMaxMm } from '../src/app/gizmoSafeLimits';
import { withOffsetSurfaceEditHandles } from '../src/viewport/gizmos/historyEditGizmo';
import { commands, editCommand } from '@barocss/cad-model/app';
import { contextMenuCommands } from '../src/ui/ContextMenu';
import { resolveNodeEditorApplyDisabledReason } from '../src/ui/NodeEditor';
import { formatNodeEditorApplyDisabledReason } from '../src/i18n/sketchFeatureUxI18n';
import { humanizeFaceName } from '../src/app/humanizeEntityIds';
import { translateNodeChoiceLabel } from '../src/i18n/fieldsRibbonI18n';
import { paletteList } from '../src/ui/paletteList';
import { t as studioT } from '../src/i18n/studioI18n';
import fs from 'node:fs';
import path from 'node:path';
import { translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
import { resolveHudQuickSliderFallbackMax } from '../src/ui/hudDomainGuards';

test('consumes native #907 KernelDiagnostic for Shell wall collapse, locates 3D face, and repairs deterministically', () => {
  const plate = rectanglePart(20, 12, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  const native: KernelDiagnostic = {
    diagnosticCode: 'SHELL_WALL_COLLAPSE',
    entityIds: ['n1.side0'],
    measured: 6.5,
    limit: 2.8,
    unit: 'mm',
    recoveryHint: 'Reduce wall thickness below 2.8 mm to keep a valid inner cavity.',
  };
  assert.equal(isKernelDiagnostic(native), true);

  const error = {
    title: 'Shell wall collapses the cavity',
    hint: 'Enter a smaller wall thickness.',
    detail: '[SHELL_WALL_COLLAPSE] Shell 6.5 mm collapses cavity at n1.side0',
    code: 'SHELL_WALL_COLLAPSE',
    failedFeature: 'Shell (n2)',
    diagnostic: native,
  } as FeatureFailure;

  const resolved = resolveFeatureDiagnostic({
    error,
    bodies: ev.bodies,
    doc: plate,
    commandId: 'shell',
    values: { t: 6.5 },
  });

  assert.equal(resolved.family, 'shell');
  assert.equal(resolved.diagnostic.diagnosticCode, 'SHELL_WALL_COLLAPSE');
  assert.equal(resolved.entities.length, 1);
  assert.equal(resolved.entities[0].id, 'n1.side0');
  assert.equal(resolved.entities[0].kind, 'face');
  assert.ok(resolved.entities[0].faceRef, 'resolved exact faceRef on body');
  assert.ok((resolved.entities[0].segments?.length ?? 0) > 0, 'resolved face boundary edge segments for 3D highlight');
  assert.ok(resolved.anchorPoint, 'computed 3D anchor point from offending face centroid');
  assert.match(resolved.summary, /Shell 6\.5 mm.*(?:n1\.side0|Extrude 1 · Side 1).*safe max: 2\.8 mm/);

  assert.ok(resolved.safeRepair);
  assert.equal(resolved.safeRepair.fieldKey, 't');
  assert.equal(resolved.safeRepair.value, 2.8);
  assert.equal(resolved.safeRepair.label, 'Apply safe value (2.8 mm)');
  assert.equal(resolved.safeRepair.source, 'kernel-diagnostic');

  // Verify applying the deterministic safe-limit repair to a failing Shell node yields a valid evaluated B-Rep solid.
  const failingDoc: StudioDoc = withNode(plate, { kind: 'shell', parent: { node: 1, side: 'solid' }, open: ['n1.top'], thickness: 6.5 });
  const failingEval = evaluateDoc(failingDoc, 2);
  assert.equal(failingEval.ok, false, '6.5 mm shell on 12 mm wide plate collapses cavity');

  const repairedNode = applyDiagnosticSafeRepairToNode(failingDoc.nodes[2], resolved.safeRepair);
  assert.ok(repairedNode && repairedNode.kind === 'shell');
  assert.equal(repairedNode.thickness, 2.8);
  const repairedDoc: StudioDoc = { ...failingDoc, nodes: [...failingDoc.nodes.slice(0, 2), repairedNode] };
  const repairedEval = evaluateDoc(repairedDoc, 3);
  assert.equal(repairedEval.ok, true, 'repaired 2.8 mm shell evaluates to a valid solid');
});

test('covers top refusal families: Fillet radius overflow, Draft angle limit, Sew 3D gap location, and Frame butt-joint', () => {
  const plate = rectanglePart(20, 12, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  // 1. Fillet radius overflow -> resolves edge segment & safe max radius
  const filletRes = resolveFeatureDiagnostic({
    error: {
      title: 'Fillet radius exceeds adjacent face',
      hint: 'Use a smaller fillet radius.',
      detail: '[RADIUS_EXCEEDS_FACE] edge n1.side0|n1.top: 6 mm exceeds max 3.5 mm',
      code: 'RADIUS_EXCEEDS_FACE',
    },
    bodies: ev.bodies,
    commandId: 'fillet',
    values: { r: 6 },
  });
  assert.equal(filletRes.family, 'fillet');
  assert.equal(filletRes.entities[0]?.kind, 'edge');
  assert.ok(filletRes.entities[0]?.edgeRef);
  assert.equal(filletRes.safeRepair?.fieldKey, 'r');
  assert.equal(filletRes.safeRepair?.value, 3.5);

  const failingFillet = withNode(plate, { kind: 'fillet', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.top'], radius: 6 });
  const patchedFillet = applyDiagnosticSafeRepairToNode(failingFillet.nodes[2], filletRes.safeRepair!);
  assert.ok(patchedFillet && patchedFillet.kind === 'fillet' && patchedFillet.radius === 3.5);
  assert.equal(evaluateDoc({ ...failingFillet, nodes: [...failingFillet.nodes.slice(0, 2), patchedFillet] }, 4).ok, true);

  // 2. Draft angle crossing -> safe degree repair
  const draftRes = resolveFeatureDiagnostic({
    error: {
      title: 'Draft needs a nonzero angle below 45°',
      hint: 'Enter an angle below 45°.',
      detail: '[DRAFT_ANGLE] angle 48 deg exceeds limit on n1.side1',
      code: 'DRAFT_ANGLE',
    },
    bodies: ev.bodies,
    commandId: 'draft',
    values: { deg: 48 },
  });
  assert.equal(draftRes.family, 'draft');
  assert.equal(draftRes.safeRepair?.fieldKey, 'deg');
  assert.equal(draftRes.safeRepair?.unit, 'deg');
  assert.ok(draftRes.safeRepair && draftRes.safeRepair.value < 45 && draftRes.safeRepair.value > 0);

  // 3. Sew open gap -> parses exact 3D gap coordinate and anchors callout there (structural AI handoff)
  const sewRes = resolveFeatureDiagnostic({
    error: {
      title: 'Sew left an open gap',
      hint: 'Close the gap or increase sew tolerance.',
      detail: '[SEW_OPEN_GAP] Sew gap of 0.42 mm between faces at (10.5, 6.0, 8.0)',
      code: 'SEW_OPEN_GAP',
    },
    bodies: ev.bodies,
    commandId: 'sew',
  });
  assert.equal(sewRes.family, 'sew');
  assert.deepEqual(sewRes.anchorPoint, [10.5, 6.0, 8.0]);
  assert.equal(sewRes.diagnostic.measured, 0.42);
  assert.match(sewRes.summary, /Sew 0\.42 mm gap at \(10\.5, 6, 8\) mm/);

  // 4. Frame butt-joint / weld bead refusal -> structured diagnostic for AI handoff
  const frameRes = resolveFeatureDiagnostic({
    error: {
      title: 'The bead’s seam is not flat',
      hint: 'A coped or envelope-trimmed end meets its member along a curve.',
      detail: '[BEAD_SEAM_NOT_PLANAR] butt-joint seam on b1 is non-planar',
      code: 'BEAD_SEAM_NOT_PLANAR',
    },
    bodies: ev.bodies,
    commandId: 'frame',
  });
  assert.equal(frameRes.family, 'frame');
  assert.equal(frameRes.diagnostic.diagnosticCode, 'BEAD_SEAM_NOT_PLANAR');
  assert.equal(frameRes.entities[0]?.id, 'b1');
});

test('builds structured AI Chat handoff payload with KernelDiagnostic JSON, offending selection, and viewport snapshot', () => {
  const plate = rectanglePart(20, 12, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  const resolved = resolveFeatureDiagnostic({
    error: {
      title: 'Shell wall collapses the cavity',
      hint: 'Reduce thickness.',
      detail: '[SHELL_WALL_COLLAPSE] Shell 5 mm collapses at n1.side0',
      code: 'SHELL_WALL_COLLAPSE',
      failedFeature: 'Shell (n2)',
      diagnostic: {
        diagnosticCode: 'SHELL_WALL_COLLAPSE',
        entityIds: ['n1.side0'],
        measured: 5,
        limit: 2.8,
        unit: 'mm',
      },
    } as FeatureFailure,
    bodies: ev.bodies,
    commandId: 'shell',
    values: { t: 5 },
  });

  const sel = selectionFromDiagnostic(resolved);
  assert.ok(sel && sel.faces.length === 1);

  const outbox = buildDiagnosticAiHandoff(resolved);
  assert.equal(outbox.includeViewport, true);
  assert.deepEqual(outbox.chips, [{ kind: 'face', name: 'n1.side0' }]);
  assert.match(outbox.text, /\[KernelDiagnostic\]/);
  const jsonPart = outbox.text.split('[KernelDiagnostic]\n')[1];
  const parsed = JSON.parse(jsonPart);
  assert.equal(parsed.diagnosticCode, 'SHELL_WALL_COLLAPSE');
  assert.deepEqual(parsed.entityIds, ['n1.side0']);
  assert.equal(parsed.measured, 5);
  assert.equal(parsed.limit, 2.8);
});

test('ErrorDiagnosticSvgOverlay, ErrorDiagnosticCallout, and FeatureFailureNotice render structured diagnostics and 1-click repair controls', () => {
  const plate = rectanglePart(20, 12, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  const resolved = resolveFeatureDiagnostic({
    error: {
      title: 'Shell wall collapses the cavity',
      hint: 'Reduce wall thickness.',
      detail: '[SHELL_WALL_COLLAPSE] Shell 4.0 mm leaves 0 mm cavity at n1.side0',
      code: 'SHELL_WALL_COLLAPSE',
      failedFeature: 'Shell (n2)',
      diagnostic: {
        diagnosticCode: 'SHELL_WALL_COLLAPSE',
        entityIds: ['n1.side0'],
        measured: 4,
        limit: 2.8,
        unit: 'mm',
      },
    } as FeatureFailure,
    bodies: ev.bodies,
    commandId: 'shell',
    values: { t: 4 },
  });

  const pos = computeCalloutPosition([120, 140], 1000, 700);
  assert.ok(pos.left >= 16 && pos.left <= 1000 - 310 - 16);
  assert.ok(pos.top >= 56 && pos.top <= 700 - 148 - 16);

  const svgMarkup = renderToStaticMarkup(
    createElement(
      'svg',
      null,
      createElement(ErrorDiagnosticSvgOverlay, {
        resolved,
        projectSegment: (a, b) => [[a[0] * 10 + 100, a[1] * 10 + 100], [b[0] * 10 + 100, b[1] * 10 + 100]],
        projectPoint: p => [p[0] * 10 + 100, p[1] * 10 + 100],
        calloutAnchor: pos.leaderTarget,
      }),
    ),
  );
  assert.match(svgMarkup, /data-error-diagnostic-code="SHELL_WALL_COLLAPSE"/);
  assert.match(svgMarkup, /data-error-entity="n1\.side0"/);
  assert.match(svgMarkup, /error-diag-beacon-pulse/);
  assert.match(svgMarkup, /error-diag-edge-stroke/);

  const calloutMarkup = renderToStaticMarkup(
    createElement(ErrorDiagnosticCallout, {
      resolved,
      position: { left: pos.left, top: pos.top },
      onApplySafeRepair: () => {},
      onAskAi: () => {},
      onDismiss: () => {},
    }),
  );
  assert.match(calloutMarkup, /SHELL_WALL_COLLAPSE/);
  assert.match(calloutMarkup, /Apply safe value \(2\.8 mm\)/);
  assert.match(calloutMarkup, /Ask AI to fix/);
  assert.match(calloutMarkup, /n1\.side0/);
  assert.match(calloutMarkup, /Kernel detail/);

  const noticeMarkup = renderToStaticMarkup(
    createElement(FeatureFailureNotice, {
      error: resolved.failure,
      diagnostic: resolved,
      onApplySafeRepair: () => {},
      onAskAi: () => {},
    }),
  );
  assert.match(noticeMarkup, /data-diagnostic-code="SHELL_WALL_COLLAPSE"/);
  assert.match(noticeMarkup, /Apply safe value \(2\.8 mm\)/);
  assert.match(noticeMarkup, /Ask AI to fix/);
  assert.match(noticeMarkup, /Kernel detail/);
});

test('an indeterminate Sew boundary is not presented as a proven safe repair', () => {
  const diagnostic: KernelDiagnostic = {
    diagnosticCode: 'SEW_INDETERMINATE_CORNER',
    measured: 5 / 1024,
    limit: 5 / 1024,
    location: [10, 0, 10],
    unit: 'mm',
  };
  const error = {
    title: 'Sew cannot resolve a corner at this tolerance',
    code: 'GEOMETRY',
    hint: 'Check the source edges.',
    detail: 'the natural-line corner gap is numerically indeterminate at the sew tolerance',
    diagnostic,
  } as FeatureFailure;
  const resolved = resolveFeatureDiagnostic({ error, bodies: [], commandId: 'sew', values: { tolerance: 5 / 1024 } });
  assert.equal(resolved.safeRepair, null, 'the requested weld limit is not a computed safe value');
  assert.equal(resolved.summary, error.title);
  const panel = renderToStaticMarkup(createElement(FeatureFailureNotice, { error, diagnostic: resolved, onApplySafeRepair() {} }));
  const callout = renderToStaticMarkup(createElement(ErrorDiagnosticCallout, { resolved, onApplySafeRepair() {} }));
  for (const html of [panel, callout]) {
    assert.match(html, /Estimated gap:/);
    assert.match(html, /Weld tolerance:/);
    assert.doesNotMatch(html, /Safe max:|apply-safe-limit/);
  }
});

test('Sew unmatched topology uses count labels, not gap dimensions or a tolerance repair', () => {
  const error = { title: 'Sew left unmatched edges', hint: 'Repair the shell',
    code: 'SEW_UNMATCHED_EDGES', detail: '8 unmatched edges',
    diagnostic: { diagnosticCode: 'SEW_UNMATCHED_EDGES', measured: 8, limit: 0, unit: 'count' as const, entityIds: ['surface:2'] } };
  const resolved = resolveFeatureDiagnostic({ error, bodies: [], commandId: 'sew', values: { tolerance: 0 } });
  assert.equal(resolved.summary, 'Sew: 8 unmatched edges');
  assert.equal(resolved.safeRepair, null);
  const labels = { measured: 'Unmatched edges', limit: 'Required unmatched edges' };
  assert.deepEqual(diagnosticMetricLabels(resolved.diagnostic, 'Requested'), labels);
  assert.deepEqual(diagnosticMetricLabels(resolved.diagnostic, 'Measured'), labels);
  assert.equal(diagnosticMetricLabels({ diagnosticCode: 'SEW_OPEN_GAP', unit: 'mm' }, 'Requested').measured, 'Requested');
  assert.equal(diagnosticMetricLabels({ diagnosticCode: 'SEW_INDETERMINATE_CORNER', unit: 'mm' }, 'Measured').measured, 'Estimated gap');
});

test('Split and Draft errors mentioning "shell" never misclassify as Shell or emit bogus mm safe-repair CTAs', () => {
  const plate = rectanglePart(20, 12, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  // Split error whose prose mentions "shell" must stay generic with no Shell safeRepair
  const splitRes = resolveFeatureDiagnostic({
    error: {
      title: 'The bodies only touch along an edge or a point',
      hint: 'Check that the target is a closed shell.',
      detail: '[BOOLEAN_DEGENERATE] open shell touches plane along an edge',
      code: 'BOOLEAN_DEGENERATE',
    },
    bodies: ev.bodies,
    commandId: 'split',
    values: { axis: 'x', at: 10, outputSide: 'both' },
  });
  assert.equal(splitRes.family, 'generic');
  assert.equal(splitRes.safeRepair, null);

  // Draft error whose prose mentions "shell" must stay family='draft' and never emit a 'mm' safeRepair
  const draftRes = resolveFeatureDiagnostic({
    error: {
      title: 'The bodies only touch along an edge or a point',
      hint: 'Open shell cannot be drafted.',
      detail: 'target shell is open',
      code: 'BOOLEAN_DEGENERATE',
    },
    bodies: ev.bodies,
    commandId: 'draft',
    values: { deg: 5, pull: 'z', neutralMode: 'auto' },
  });
  assert.equal(draftRes.family, 'draft');
  assert.ok(!draftRes.safeRepair || draftRes.safeRepair.unit === 'deg', 'Draft must never propose a mm repair');

  // Open surface sheet body must never receive a geometry-bound safeRepair
  const sheetBody = { ...ev.bodies[0], topology: { kind: 'sheet' as const, openShells: 1, boundaryEdges: 4 } };
  const sheetDraftRes = resolveFeatureDiagnostic({
    error: {
      title: 'The kernel could not build this',
      hint: 'Check the geometry.',
      detail: 'open shell',
      code: 'GEOMETRY',
    },
    bodies: [sheetBody],
    commandId: 'draft',
    values: { deg: 5, pull: 'z', neutralMode: 'auto' },
  });
  assert.equal(sheetDraftRes.safeRepair, null);

  // #2124 Draft CAPABILITY refusal (pull axis perpendicular to face) must NOT invent a safe angle like 2.5°
  const draftCapRes = resolveFeatureDiagnostic({
    error: {
      title: 'The pull must run along the selected face',
      hint: 'Choose a pull axis parallel to the selected face.',
      detail: 'face n1.top is not parallel to pull axis',
      code: 'CAPABILITY',
    },
    bodies: ev.bodies,
    commandId: 'draft',
    values: { deg: 5, pull: 'x', neutralMode: 'auto' },
  });
  assert.equal(draftCapRes.family, 'draft');
  assert.equal(draftCapRes.safeRepair, null);
  assert.equal(draftCapRes.diagnostic.limit, undefined);
  assert.doesNotMatch(draftCapRes.summary, /safe angle/i);
});

test('#2124 right-click ContextMenu excludes standalone create generators on face selection while keeping contextual commands', () => {
  const plate = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);
  const topIdx = ev.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topIdx >= 0);

  const ids = contextMenuCommands({
    doc: plate,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] },
  }).map(c => c.id);

  // Contextual face commands remain at the top
  for (const expected of ['sketch', 'extrude', 'hole', 'shell', 'offset-face', 'draft']) {
    assert.ok(ids.includes(expected), `expected contextual face command "${expected}" in ContextMenu`);
  }
  // Unrelated standalone generators are excluded
  for (const unwanted of ['worm-pair', 'spring', 'cam', 'frame', 'sheet-profile', 'gear-mesh', 'gear-rack', 'sphere']) {
    assert.ok(!ids.includes(unwanted), `did not expect standalone generator "${unwanted}" in face ContextMenu`);
  }
});

test('#1313 Shell safe max caps kernel thickness bound (8 mm on 64x32x8 box) to 3.6 mm and localizes shell refusals in KO', () => {
  const plate = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);
  const res = resolveFeatureDiagnostic({
    error: {
      title: 'The wall is too thick',
      hint: 'Use a thinner wall: it must leave room inside the body.',
      detail: 'a wall of 20 mm leaves no hollow at n1.top; use a wall less than 8 mm',
      code: 'SHELL_NO_HOLLOW',
      diagnostic: {
        diagnosticCode: 'SHELL_NO_HOLLOW',
        measured: 20,
        limit: 8,
        unit: 'mm',
      },
    } as Parameters<typeof resolveFeatureDiagnostic>[0]['error'],
    bodies: ev.bodies,
    commandId: 'shell',
    values: { t: 20 },
  });
  assert.equal(res.family, 'shell');
  assert.equal(res.diagnostic.limit, 3.6, 'safe max must match 45% of minDim (3.6 mm), never full box height (8 mm)');
  assert.equal(res.safeRepair?.value, 3.6);
  assert.equal(localizeExtraValidationTitle('The wall is too thick', 'ko'), '벽 두께가 바디보다 두꺼워 내부 공간을 만들 수 없습니다');
  assert.equal(localizeExtraValidationTitle('Sizes must be greater than zero', 'ko'), '크기는 0보다 커야 합니다');
  assert.equal(localizeExtraValidationHint('Use a thinner wall: it must leave room inside the body.', 'ko'), '바디 내부 공간이 남도록 벽 두께를 줄이세요.');
});

test('Chamfer RADIUS_EXCEEDS_FACE classifies as chamfer and produces deterministic 20mm safeRepair; Offset Face -45mm produces negative safeRepair (#1333)', () => {
  const box = rectanglePart(40, 40, 30);
  const ev = evaluateDoc(box, 1);
  assert.ok(ev.ok);

  const chamferError: FeatureFailure = {
    title: 'The chamfer or fillet is too large',
    hint: 'Use a smaller size.',
    detail: '[RADIUS_EXCEEDS_FACE] chamfer 25 mm exceeds available face span (max distance 20 mm)',
    code: 'RADIUS_EXCEEDS_FACE',
    diagnostic: {
      diagnosticCode: 'RADIUS_EXCEEDS_FACE',
      entityIds: ['n1.top'],
      measured: 25,
      limit: 20,
      unit: 'mm',
      recoveryHint: 'Use a chamfer distance of at most 20 mm.',
    },
  };
  const chamferDiag = resolveFeatureDiagnostic({
    error: chamferError,
    doc: box,
    bodies: ev.bodies,
    commandId: 'chamfer',
    values: { profile: 'equal', distance: 25 },
    origin: 'hud',
  });
  assert.equal(chamferDiag.family, 'chamfer');
  assert.ok(chamferDiag.safeRepair, 'Chamfer must produce a deterministic safeRepair');
  assert.equal(chamferDiag.safeRepair!.fieldKey, 'distance');
  assert.equal(chamferDiag.safeRepair!.value, 20);

  const offsetError: FeatureFailure = {
    title: 'The kernel could not build this',
    hint: 'Undo the last change, or adjust the values and try again.',
    detail: 'B-rep: box cap offset: the offset would reach or cross the opposite cap',
    code: 'GEOMETRY',
  };
  const offsetDiag = resolveFeatureDiagnostic({
    error: offsetError,
    doc: box,
    bodies: ev.bodies,
    commandId: 'offset-face',
    values: { d: -45 },
    origin: 'hud',
  });
  assert.equal(offsetDiag.family, 'offset');
  assert.ok(offsetDiag.safeRepair, 'Offset Face must produce a deterministic negative safeRepair');
  assert.equal(offsetDiag.safeRepair!.fieldKey, 'd');
  assert.ok(offsetDiag.safeRepair!.value < 0 && offsetDiag.safeRepair!.value > -30, `expected negative safe value in (-30, 0), got ${offsetDiag.safeRepair!.value}`);
});

test('QA Wave 3B (#1344): Shell/Fillet negative input suggests 0.1 mm min recovery (never 8 mm max) & NodeEditor disables Apply on preview/eval error', () => {
  const plate = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  // Shell negative input (-2 mm) -> lower-bound recovery 0.1 mm, never 8 mm or 3.6 mm
  const negShell = resolveFeatureDiagnostic({
    error: {
      title: 'Sizes must be greater than zero',
      hint: 'Every width, depth, height and radius needs a positive value.',
      detail: 'thickness must be positive',
      code: 'PARAMETER',
    },
    doc: plate,
    bodies: ev.bodies,
    commandId: 'shell',
    values: { t: -2 },
    origin: 'hud',
  });
  assert.equal(negShell.family, 'shell');
  assert.equal(negShell.diagnostic.limit, 0.1);
  assert.equal(negShell.safeRepair?.fieldKey, 't');
  assert.equal(negShell.safeRepair?.value, 0.1);

  // Verify 0.1 mm shell evaluates cleanly on 64x32x8 open-top plate
  const repairedShellDoc = withNode(plate, {
    kind: 'shell',
    parent: { node: 1, side: 'solid' },
    open: ['n1.top'],
    thickness: negShell.safeRepair!.value,
  });
  assert.equal(evaluateDoc(repairedShellDoc, 2).ok, true);

  // Fillet negative input (-5 mm) -> lower-bound recovery 0.1 mm
  const negFillet = resolveFeatureDiagnostic({
    error: {
      title: 'Sizes must be greater than zero',
      hint: 'Enter a positive radius.',
      detail: 'radius must be positive',
      code: 'PARAMETER',
    },
    doc: plate,
    bodies: ev.bodies,
    commandId: 'fillet',
    values: { radius: -5 },
    origin: 'hud',
  });
  assert.equal(negFillet.family, 'fillet');
  assert.equal(negFillet.safeRepair?.value, 0.1);

  // NodeEditor Extrude error state (distance=-10, draft=89°) disables Apply button
  const reasonLive = resolveNodeEditorApplyDisabledReason({
    changed: true,
    ordinaryLocked: false,
    blockOppositeRadiusApply: false,
    incompleteInset: false,
    hasInvalidNumber: false,
    hasLengthProblem: false,
    hasActiveEvaluationPending: false,
    hasExtrudeDraftError: false,
    hasLivePreviewError: true,
    hasEvaluationError: false,
  });
  assert.equal(reasonLive, 'preview-error');
  assert.ok(formatNodeEditorApplyDisabledReason(reasonLive, 'en').length > 0);
  assert.ok(formatNodeEditorApplyDisabledReason(reasonLive, 'ko').includes('오류'));

  const reasonEval = resolveNodeEditorApplyDisabledReason({
    changed: true,
    ordinaryLocked: false,
    blockOppositeRadiusApply: false,
    incompleteInset: false,
    hasInvalidNumber: false,
    hasLengthProblem: false,
    hasActiveEvaluationPending: false,
    hasExtrudeDraftError: false,
    hasLivePreviewError: false,
    hasEvaluationError: true,
  });
  assert.equal(reasonEval, 'preview-error');
});

test('#1437 Shell failure highlights only target split body (never unrelated sibling body) and Extrude negative->Two-sided normalizes', async () => {
  const plate = rectanglePart(30, 20, 10);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok && ev.bodies.length === 1);
  // Simulate two split sibling bodies sharing identical face name "n1.top".
  const siblingBodies = [ev.bodies[0], { ...ev.bodies[0], key: 'b2' }];
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.name === 'n1.top');
  assert.ok(topFaceIdx >= 0);

  const resolved = resolveFeatureDiagnostic({
    error: {
      title: 'Shell could not form a closed wall',
      hint: 'Reduce thickness.',
      detail: '[SHELL_WALL_COLLAPSE] Shell 2 mm failed on n1.top',
      code: 'SHELL_WALL_COLLAPSE',
      diagnostic: {
        diagnosticCode: 'SHELL_WALL_COLLAPSE',
        entityIds: ['n1.top'],
        measured: 2,
        limit: 1,
        unit: 'mm',
      },
    } as FeatureFailure,
    bodies: siblingBodies,
    selection: { bodies: [], edges: [], faces: [{ body: 1, face: topFaceIdx }] },
    commandId: 'shell',
    values: { t: 2 },
  });
  assert.equal(resolved.entities[0]?.bodyIndex, 1, 'Shell diagnostic highlight must bind to selected body index 1, never sibling body 0');

  // Verify Extrude negative distance (-30 mm) -> Two-sided normalizes h to +30 mm.
  const { createCommandHudActions } = await import('../src/app/commandHudActions');
  const { createValueStore } = await import('../src/state/valueStore');
  const { commands } = await import('@barocss/cad-model/app');
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const activeStore = createValueStore({
    cmd: extrudeCmd,
    ctx: { doc: plate, bodies: ev.bodies, selection: { bodies: [], edges: [], faces: [], sketches: [0] } },
    values: { h: -30, direction: 'one-side', op: 'new' },
    preview: 'ok' as const,
  });
  const actions = createCommandHudActions({
    commandDoc: plate,
    activeStore,
    preview: { retire: () => {}, typed: () => {}, publishValues: () => {} },
    pending: { clearApply: () => {}, clearRepeat: () => {} },
    canChangeDocument: () => true,
    apply: () => {},
    onNotice: () => {},
  });
  actions.changeHudValue('direction', 'two-sided');
  const updated = activeStore.get()!;
  assert.equal(updated.values.direction, 'two-sided');
  assert.equal(updated.values.h, 30, 'Negative extrude distance must auto-normalize to +30 mm on Two-sided switch');
  assert.ok(Number(updated.values.h2) > 0, 'Distance 2 must be positive on Two-sided switch');
});

test('QA Wave 15D (#569): Chamfer oversized diagnostic reports selected edge count and caps safeMax to selected face geometry', async () => {
  const { commandBuildFailure } = await import('../src/state/commandBuildFailure');
  const { loadStudioLocale, saveStudioLocale } = await import('../src/i18n/studioI18n');
  const { refusal } = await import('@barocss/cad-model/engine');

  // 45x30x9 block (front face height = 9 mm). Select the front face (4 sharp edges) and request chamfer distance 50 mm.
  const block = rectanglePart(45, 30, 9);
  const ev = evaluateDoc(block);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const body = ev.bodies[0]!;
  // Find the front vertical face (normal [0, -1, 0], height 9 mm)
  const frontFaceIdx = body.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[1] < -0.9);
  assert.ok(frontFaceIdx >= 0, 'Expected front planar face on 45x30x9 block');
  const frontSelection = { bodies: [], edges: [], faces: [{ body: 0, face: frontFaceIdx }] };

  // Kernel emits body-wide 0/13 and oversized Safe maximum ≈ 45 mm; Studio must scope to selected face edges & <= 9 mm.
  const prevLocale = loadStudioLocale();
  try {
    saveStudioLocale('ko');
    const cause = refusal(
      'VALUE',
      '[VALUE] 0/13 edges chamferable at 50 mm. Safe maximum ≈ 45 mm. Reduce distance or deselect the failing edge(s).',
    );
    const friendly = commandBuildFailure('chamfer', cause, {
      doc: block,
      bodies: ev.bodies,
      selection: frontSelection,
    });
    assert.match(friendly.hint, /4개 중 0개/, 'Diagnostic must report selected face edge count (4), not body-wide 13');
    const safeMatch = friendly.hint.match(/안전 최대값\s*≈\s*([\d.]+)\s*mm/);
    assert.ok(safeMatch, `Expected localized safe maximum in hint, got: ${friendly.hint}`);
    assert.ok(Number(safeMatch[1]) < 9, `Safe maximum (${safeMatch[1]} mm) must be strictly below 9 mm face height, never 45 mm`);

    // resolveFeatureDiagnostic must also cap safeRepair.value strictly below 9 mm (never 45 mm).
    const resolved = resolveFeatureDiagnostic({
      error: friendly,
      bodies: ev.bodies,
      doc: block,
      selection: frontSelection,
      commandId: 'chamfer',
      values: { d: 50 },
    });
    assert.ok(resolved.safeRepair, 'Expected deterministic safeRepair for oversized chamfer');
    assert.ok(
      resolved.safeRepair!.value < 9,
      `safeRepair.value (${resolved.safeRepair!.value} mm) must be < 9 mm face height, never 45 mm`,
    );
  } finally {
    saveStudioLocale(prevLocale);
  }
});

test('Wave 21A localizes Replace Face solid-collapse and Sweep law bounds refusal notices in Korean', async () => {
  const { localizeExtraValidationHint, localizeExtraValidationTitle } = await import('../src/ui/FeatureFailureNotice');
  assert.equal(
    localizeExtraValidationTitle('Replacement would collapse the solid', 'ko'),
    '면 교체 시 솔리드가 붕괴됩니다',
  );
  assert.equal(
    localizeExtraValidationHint('Pick a plane that leaves space to the opposite face at every corner.', 'ko'),
    '모든 모서리에서 반대편 면과의 간격이 남는 평면을 선택하세요.',
  );
  assert.equal(
    localizeExtraValidationHint('Use a fitted closed cubic rail, a midpoint twist between -180° and 180°, and a positive midpoint scale.', 'ko'),
    '닫힌 3차 레일, -180°~180° 범위의 중앙 비틀림, 양수 중앙 배율을 입력하세요.',
  );
});

test('#1523 Fillet never fabricates fake 0.5x safe max on loose AABB or topological refusals, and localizes closed-perimeter & Auto consume', async () => {
  const { translateNodeChoiceLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { shouldDiagnoseFilletBottleneck, diagnoseFilletBottleneck } = await import('../src/app/filletTangentAndBottleneck');
  const block = rectanglePart(40, 40, 40);
  const ev = evaluateDoc(block, 1);
  assert.ok(ev.ok && ev.bodies.length === 1);
  const edgeIdx = ev.bodies[0].mesh.edges.findIndex(e => !e.boundary);
  assert.ok(edgeIdx >= 0);
  const sel = { bodies: [], faces: [], edges: [{ body: 0, edge: edgeIdx }] };

  // 1. Loose AABB (40x40x40) where kernel reports CONTACT_LEAVES_FACE at R=4, R=3, R=1.5, R=0.75 WITHOUT a verified limit:
  //    must NOT fabricate fake 0.5x halving (2, 1.5, 0.75, 0.375).
  for (const r of [4, 3, 1.5, 0.75]) {
    const resolved = resolveFeatureDiagnostic({
      error: {
        title: 'Fillet contact leaves adjacent face',
        hint: 'Reduce the radius.',
        detail: '[CONTACT_LEAVES_FACE] Fillet contact leaves adjacent face.',
        code: 'CONTACT_LEAVES_FACE',
      },
      bodies: ev.bodies,
      doc: block,
      selection: sel,
      commandId: 'fillet',
      values: { radius: r },
    });
    assert.equal(
      resolved.safeRepair,
      null,
      `Must not fabricate fake 0.5x safeRepair for R=${r} when AABB bound >= measured`,
    );
    assert.equal(
      resolved.diagnostic.limit,
      undefined,
      `Must not fabricate unverified diagnostic.limit for R=${r}`,
    );
    assert.equal(
      diagnoseFilletBottleneck(ev.bodies, sel.edges, r),
      null,
      `diagnoseFilletBottleneck must not fabricate 0.9x safe radius for R=${r} on 40mm block`,
    );
  }

  // 2. Topological non-radius refusals (TANGENT_FACES, FILLET_CHAIN closed perimeter, VERTEX_BLEND_UNSUPPORTED)
  //    must NEVER emit a safeRepair or bottleneck hint.
  for (const [code, title, detail] of [
    ['TANGENT_FACES', 'Faces meet smoothly', '[TANGENT_FACES] Selected edge lies on a smooth tangent seam.'],
    ['FILLET_CHAIN', 'The picked edges form a closed perimeter', '[FILLET_CHAIN] A varying radius needs the picked edges to form one open chain.'],
    ['VERTEX_BLEND_UNSUPPORTED', 'Corner blend unsupported', '[VERTEX_BLEND_UNSUPPORTED] Vertex blend is not supported at this corner.'],
  ] as const) {
    const err = { title, hint: 'Change selection.', detail, code };
    assert.equal(shouldDiagnoseFilletBottleneck(err), false, `shouldDiagnoseFilletBottleneck must be false for ${code}`);
    const resolved = resolveFeatureDiagnostic({
      error: err,
      bodies: ev.bodies,
      doc: block,
      selection: sel,
      commandId: 'fillet',
      values: { radius: 4 },
    });
    assert.equal(resolved.safeRepair, null, `Topological refusal ${code} must never emit safeRepair`);
  }

  // 3. Auto consume choice label & closed-perimeter error localization in KO.
  assert.equal(translateNodeChoiceLabel('ko', 'Auto consume'), '자동 소비');
  assert.equal(translateNodeChoiceLabel('en', 'Auto consume'), 'Auto consume');
});

test('Surface Offset / Thicken / Blend limits, safeMin labels, re-edit gizmos & dimensionless Bulge (#1554)', () => {
  // 1. Offset Surface distance = 0 mm is allowed as Copy Surface extraction (#1130, #1731).
  assert.equal(isZeroDeltaNeutralField('offset-surface', 'distance', { distance: 0 }), false);
  assert.equal(isZeroDeltaNeutralField('offset-surface', 'distance', { distance: 5 }), false);
  assert.equal(isZeroDeltaNeutralField('offset-surface', 'distance', { distance: -5 }), false);
  assert.equal(
    isZeroDeltaCommandNeutral({
      cmd: { id: 'offset-surface' } as never,
      values: { distance: 0 },
      ctx: { doc: { nodes: [], outputs: {}, parameters: {} }, bodies: [], selection: { bodies: [], faces: [], edges: [] } } as never,
    }),
    false,
  );

  // 2. Offset Surface inward self-intersection (-20 mm > R15) computes signed -13.8 mm safe repair (never 0 mm).
  const r15SheetBody = {
    key: 'b1',
    ref: { node: 1, side: 'solid' as const },
    topology: { kind: 'sheet' as const, openShells: 1, boundaryEdges: 4 },
    mesh: {
      bounds: { min: [-15, 0, 0] as const, max: [15, 15, 30] as const },
      faces: [{ name: 'n1.wall', kind: 'curved' as const, radius: 15, area: 1404, centroid: [0, 15, 15] as const, normal: [0, 1, 0] as const }],
      edges: [],
      positions: new Float32Array(),
      indices: new Uint32Array(),
    },
  };
  const offsetDiag = resolveFeatureDiagnostic({
    error: { title: 'Offset surface failed', detail: 'Inward offset -20 mm folds across tight curvature radius.', hint: 'Reduce distance.' },
    bodies: [r15SheetBody as never],
    doc: { nodes: [], outputs: {}, parameters: {} } as never,
    selection: { bodies: [0], faces: [], edges: [] },
    commandId: 'offset-surface',
    values: { distance: -20, flip: 'normal' },
  });
  assert.equal(offsetDiag.safeRepair?.fieldKey, 'distance');
  assert.equal(offsetDiag.safeRepair?.value, -13.8);

  // 3. Lower-bound violations show 'Safe min' / '안전 최소값', while upper-bound (positive or negative) show 'Safe max' / '안전 최대값'.
  const lowerKo = diagnosticMetricLabels({ measured: -3, limit: 0.1, unit: 'mm' }, 'Measured', 'ko');
  const lowerEn = diagnosticMetricLabels({ measured: -3, limit: 0.1, unit: 'mm' }, 'Measured', 'en');
  assert.equal(lowerKo.limit, '안전 최소값');
  assert.equal(lowerEn.limit, 'Safe min');
  const upperPosKo = diagnosticMetricLabels({ measured: 20, limit: 13.8, unit: 'mm' }, 'Measured', 'ko');
  const upperNegKo = diagnosticMetricLabels({ measured: -20, limit: -13.8, unit: 'mm' }, 'Measured', 'ko');
  assert.equal(upperPosKo.limit, '안전 최대값');
  assert.equal(upperNegKo.limit, '안전 최대값');

  // 4. Thicken history re-edit preserves curvature-based safe max (13.8 mm on R15 sheet; 27.6 mm for both sides).
  const thickenNodes = [
    { kind: 'sketch', profile: 'circle', radius: 15 },
    { kind: 'surface-extrude', sketch: 0, distance: 30 },
    { kind: 'thicken', parent: { node: 1, side: 'solid' }, thickness: 3, side: 'reverse' },
  ] as unknown as StudioDoc['nodes'];
  assert.equal(computeThickenHistorySafeMaxMm(thickenNodes, 2, 'reverse'), 13.8);
  assert.equal(computeThickenHistorySafeMaxMm(thickenNodes, 2, 'both'), 27.6);

  // 5. Offset Surface re-edit attaches 3D normal arrow handle with flip sign & unified KO labels.
  const offsetNodes = [
    { kind: 'sketch', profile: 'circle', radius: 15 },
    { kind: 'surface-extrude', sketch: 0, distance: 30 },
    { kind: 'offset-surface', parent: { node: 1, side: 'solid' }, distance: 5, flip: true },
  ] as unknown as StudioDoc['nodes'];
  const baseEdit = editCommand(2, offsetNodes, { nodes: offsetNodes, outputs: {}, parameters: {} } as never);
  assert.ok(baseEdit);
  const wrappedOffsetEdit = withOffsetSurfaceEditHandles(baseEdit!, 2, offsetNodes);
  const offsetHandles = wrappedOffsetEdit.handles?.(
    { doc: { nodes: offsetNodes, outputs: {}, parameters: {} }, bodies: [r15SheetBody], selection: { bodies: [0], faces: [], edges: [] } } as never,
    { distance: 5, flip: 'flip' },
  ) ?? [];
  assert.equal(offsetHandles.length, 1);
  assert.equal(offsetHandles[0]!.key, 'distance');
  assert.equal(offsetHandles[0]!.dir[1], -1);

  // 6. Blend surface Bulge A / Bulge B fields are dimensionless ('number'), never 'mm'.
  const blendCmd = commands.find(c => c.id === 'blend-surface');
  assert.ok(blendCmd);
  const blendFields = blendCmd!.fields?.({ doc: { nodes: [] }, bodies: [], selection: { bodies: [], faces: [], edges: [] } } as never, {}) ?? [];
  const bulge1Field = blendFields.find(f => f.key === 'bulge1');
  const bulge2Field = blendFields.find(f => f.key === 'bulge2');
  assert.equal(bulge1Field?.kind, 'number');
  assert.equal(bulge2Field?.kind, 'number');
});

test('Wave 28B (#1550): sheet-bead depth=0 refusal never misattributes trailing "draft angle under 85°" as safe max', () => {
  const block = rectanglePart(40, 40, 4);
  const ev = evaluateDoc(block, 1);
  assert.ok(ev.ok && ev.bodies.length === 1);
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);

  const resolved = resolveFeatureDiagnostic({
    error: {
      title: 'Bead value invalid',
      hint: 'Give positive bead width and depth, nonnegative fillet radius, and draft angle under 85°.',
      detail: '[SHEET_VALUE] Give positive bead width and depth, nonnegative fillet radius, and draft angle under 85°.',
      code: 'SHEET_VALUE',
    },
    bodies: ev.bodies,
    doc: block,
    selection: { bodies: [], edges: [], faces: [{ body: 0, face: topFaceIdx }] },
    commandId: 'sheet-bead',
    values: { width: 8, depth: 0, draftAngle: 0, filletRadius: 0 },
  });
  assert.equal(resolved.diagnostic.unit !== 'deg', true, 'depth=0 refusal must not emit degree unit');
  assert.equal(resolved.diagnostic.limit, undefined, 'depth=0 refusal must not fabricate 85° safe max');
  assert.equal(resolved.diagnostic.measured, 0);
});

test('Wave 35B (#1682): Torus refusal never leaks selected coil tag, single-edge Chamfer safe max avoids 8.1mm under-clamp, and Thicken direction flip clears stale normal fallback', async () => {
  const { diagnoseFilletBottleneck } = await import('../src/app/filletTangentAndBottleneck');
  const { shouldAllowClampedPreviewFallback } = await import('../src/state/useCommandPreview');

  // 1. Torus self-intersection (r=15 >= R=10) with an unrelated selected Coil body must NOT attach coil as entity chip.
  const block = rectanglePart(40, 40, 20);
  const ev = evaluateDoc(block, 1);
  assert.ok(ev.ok && ev.bodies.length === 1);
  const coilBody = { ...ev.bodies[0]!, key: 'b0' };
  const torusDiag = resolveFeatureDiagnostic({
    error: {
      title: 'Invalid dimensions',
      hint: 'The tube radius must be smaller than the ring radius.',
      detail: '[PRIMITIVE_SIZE] The tube radius must be smaller than the ring radius.',
      code: 'PRIMITIVE_SIZE',
    },
    bodies: [coilBody],
    doc: { ...block, nodes: [{ kind: 'sweep-curve', sketch: 0, name: 'coil', made: { command: 'coil', values: {} } } as never] },
    selection: { bodies: [0], faces: [], edges: [] },
    commandId: 'torus',
    values: { R: 10, r: 15 },
    origin: 'hud',
  });
  assert.equal(torusDiag.entities.length, 0, 'Standalone Torus PRIMITIVE_SIZE refusal must not attach unrelated selected coil body');

  // 2. Single top edge on 40x40x20 mm box with 50 mm chamfer must NOT under-clamp to <= 8.1 mm (< half of 20 mm face height).
  const topEdgeIdx = ev.bodies[0]!.mesh.edges.findIndex(
    e => !e.boundary && Math.abs(e.a[2] - 20) < 0.1 && Math.abs(e.b[2] - 20) < 0.1,
  );
  assert.ok(topEdgeIdx >= 0);
  const singleEdgeDiag = diagnoseFilletBottleneck(ev.bodies, [{ body: 0, edge: topEdgeIdx }], 50);
  assert.ok(singleEdgeDiag, 'Expected bottleneck diagnostic for 50 mm on 40x40x20 box');
  assert.ok(
    singleEdgeDiag!.maxSafeRadiusMm > 15 && singleEdgeDiag!.maxSafeRadiusMm < 20,
    `Single-edge chamfer safe max (${singleEdgeDiag!.maxSafeRadiusMm} mm) must exceed half of 20 mm face height (not 8.1 mm)`,
  );

  // 3. Thicken direction toggle (normal -> reverse) without probeVerifiedSafe must refuse clamped fallback (no stale outward preview, no "Apply valid value (normal)").
  assert.equal(
    shouldAllowClampedPreviewFallback({
      commandId: 'thicken',
      errorCode: 'THICKEN_FOLD',
      values: { t: 25, side: 'reverse' },
      fallbackValues: { t: 25, side: 'normal' },
      probeVerifiedSafe: false,
    }),
    false,
  );
  // Once kernel-verified numeric safe repair (9.1 mm) succeeds for the new direction, fallback is allowed.
  assert.equal(
    shouldAllowClampedPreviewFallback({
      commandId: 'thicken',
      errorCode: 'THICKEN_FOLD',
      values: { t: 25, side: 'reverse' },
      fallbackValues: { t: 9.1, side: 'reverse' },
      probeVerifiedSafe: true,
    }),
    true,
  );
});

test('#1896 localizes curved-face zero-thickness boolean tangent error in KO and suppresses nonsensical 0 mm / 0 mm metric pair', () => {
  const koHint = localizeExtraValidationHint(
    'A curved face grazes another at zero thickness. Offset one body slightly (±1–2 mm) to clear or cut through.',
    'ko',
  );
  assert.ok(koHint && /곡면.*두께 0/.test(koHint), `Expected localized KO tangent boolean hint, got: ${koHint}`);

  const resolved = resolveFeatureDiagnostic({
    error: {
      title: 'The cut leaves a zero-thickness tangent wall',
      hint: 'A curved face grazes another at zero thickness. Offset one body slightly (±1–2 mm) to clear or cut through.',
      detail: 'zero-thickness tangent',
      diagnostic: {
        diagnosticCode: 'BOOLEAN_ZERO_THICKNESS',
        measured: 0,
        limit: 0,
        unit: 'mm',
      },
    },
    bodies: [],
    commandId: 'difference',
    origin: 'hud',
  });
  const html = renderToStaticMarkup(
    createElement(FeatureFailureNotice, {
      error: {
        title: 'The cut leaves a zero-thickness tangent wall',
        hint: 'A curved face grazes another at zero thickness. Offset one body slightly (±1–2 mm) to clear or cut through.',
        detail: 'zero-thickness tangent',
      },
      resolved,
    }),
  );
  assert.doesNotMatch(html, /0 mm.*0 mm/, 'FeatureFailureNotice must not render nonsensical 0 mm / 0 mm metric pair');
});

test('#1895 humanizes pattern-instance face IDs (n6_p4.bottom), unifies fillet safeMax display, caps extreme slider range, and localizes notices', () => {
  const doc = rectanglePart(60, 40, 12);
  const label = humanizeFaceName('n6_p4.bottom', doc);
  assert.doesNotMatch(label, /n6_p4/i, 'raw internal n6_p4 token must never leak to UI');
  assert.match(label, /Bottom face/i);

  // Unified fillet safeMax: error card metric must match safeRepair.value (7.51 mm) rather than raw kd.limit (7.56 mm)
  const filletResolved = resolveFeatureDiagnostic({
    error: {
      title: 'Fillet radius too large',
      hint: 'Radius must be strictly smaller than that face.',
      detail: 'RADIUS_EXCEEDS_CURVATURE',
      diagnostic: {
        diagnosticCode: 'RADIUS_EXCEEDS_CURVATURE',
        measured: 50,
        limit: 7.56,
        unit: 'mm',
      },
    },
    bodies: [],
    commandId: 'fillet',
    values: { radius: 50 },
    origin: 'hud',
  });
  assert.equal(filletResolved.safeRepair?.value, 7.51);
  const filletHtml = renderToStaticMarkup(
    createElement(FeatureFailureNotice, {
      error: {
        title: 'Fillet radius too large',
        hint: 'Radius must be strictly smaller than that face.',
        detail: 'RADIUS_EXCEEDS_CURVATURE',
      },
      diagnostic: filletResolved,
      onApplySafeRepair: () => {},
    }),
  );
  assert.match(filletHtml, /7\.51 mm/);
  assert.doesNotMatch(filletHtml, /7\.56 mm/);

  // Extreme extrude distance (9999 mm) slider fallback max must stay capped at CadPartLimits.length (10000), not 24998
  assert.equal(
    resolveHudQuickSliderFallbackMax({
      cmdId: 'extrude',
      fieldKey: 'h',
      curNum: 9999,
      previewError: false,
    }),
    10000,
  );

  // Korean localization of kernel build failure toast & pattern refusal (#1853, #1895)
  assert.match(translateNoticeText('ko', 'The kernel could not build this'), /커널/);
  assert.match(translateNoticeText('ko', 'Undo the last change, or adjust the values and try again.'), /실행 취소/);
  assert.match(translateNoticeText('ko', 'Select one body to pattern.'), /바디 1개/);
});

test('#1795/#1794/#1792/#1790 regressions: standalone drivetrain diagnostics, cam/pulley re-edit schemas, palette entries & CAM localization', async () => {
  const { augmentCamEditFields, augmentPulleyEditFields } = await import('../src/app/mcadCommands/machineElementsCommands.ts');
  const { WORKSPACE_PALETTE_COMMANDS } = await import('../src/app/workspacePaletteCommands.ts');
  const { humanizeCamStatusMessage } = await import('../src/viewport/CamPanel.tsx');
  const { t: studioT } = await import('../src/i18n/studioI18n.ts');

  // #1795: Rack, Cam, Pulley are standalone primitives and must not leak previously selected body as offending entity.
  for (const cmdId of ['gear-rack', 'cam', 'pulley'] as const) {
    const resolved = resolveFeatureDiagnostic({
      error: { title: 'Invalid parameter', hint: 'Check bounds', detail: '[INVALID_INPUT] teeth must be >= 1', code: 'INVALID_INPUT' },
      bodies: [{ key: 'b0', ref: { node: 0, side: 'solid' }, mesh: { bounds: { min: [0, 0, 0], max: [10, 10, 10] }, faces: [{ name: 'n0.rim' }], edges: [] } } as never],
      selection: { bodies: [0], faces: [], edges: [] },
      commandId: cmdId,
      origin: 'hud',
    });
    assert.equal(resolved.entities.length, 0, `${cmdId} failure must not attach previously selected body`);
  }

  // #1795: Cam re-edit exposes withFollower toggle; Pulley re-edit exposes belt row selector.
  const camNode = { kind: 'cam', id: 'n0', follower: 'roller', motion: 'translating', base: 20, roller: 5, thickness: 10, segments: [] } as never;
  const camFields = augmentCamEditFields([camNode], 0, []);
  assert.ok(camFields.some(f => f.key === 'withFollower'), 'Cam re-edit must expose withFollower toggle');

  const pulleyNode = { kind: 'pulley', id: 'n0', row: 'spz', diameter: 80, grooves: 2 } as never;
  const pulleyDoc = {
    version: 1,
    parameters: {},
    nodes: [pulleyNode],
    drives: { rows: [{ id: 'spz', kind: 'v-belt', label: 'SPZ' }, { id: 'spa', kind: 'v-belt', label: 'SPA' }] },
  } as never;
  const pulleyFields = augmentPulleyEditFields([pulleyNode], 0, [], pulleyDoc);
  assert.ok(pulleyFields.some(f => f.key === 'row'), 'Pulley re-edit must expose belt row selector');

  // #1794 / #1792: Ctrl+K palette includes Pack & Go, Release Evidence Bundle, and Mould Core/Cavity Split.
  const ids = new Set(WORKSPACE_PALETTE_COMMANDS.map(c => c.id));
  assert.ok(ids.has('export-pack-and-go'));
  assert.ok(ids.has('export-release-bundle'));
  const mouldCmd = WORKSPACE_PALETTE_COMMANDS.find(c => c.id === 'manufacture-mould-split');
  assert.ok(mouldCmd && /코어/.test(mouldCmd.keywords ?? '') && /캐비티/.test(mouldCmd.keywords ?? ''));

  // #1790: CAM empty-solid status is localized in Korean.
  const koT = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as never;
  assert.equal(humanizeCamStatusMessage('No solid to preview.', koT), studioT('ko', 'cam.error.noSolid'));
});

test('#1772/#1771: thicken safe max over cylinder offset surface, Along-the-normal KO, safe-value unification, disconnected union KO, and Ctrl+K aliases', () => {
  // 1. Cylinder R10 -> Offset surface +5 mm -> Thicken inward/both safe max = 13.8 / 27.6 mm (#1772)
  const nodes = [
    { id: 'n0', kind: 'cylinder', radius: 10, height: 30 },
    { id: 'n1', kind: 'offset-surface', parent: { node: 0, side: 'solid' }, distance: 5, flip: false },
    { id: 'n2', kind: 'thicken', parent: { node: 1, side: 'sheet' }, thickness: 2, side: 'reverse' },
  ] as never;
  assert.equal(computeThickenHistorySafeMaxMm(nodes, 2, 'reverse'), 13.8);
  assert.equal(computeThickenHistorySafeMaxMm(nodes, 2, 'both'), 27.6);

  // 2. Along the normal / Against it / Both sides localized cleanly in KO (#1772)
  assert.equal(translateNodeChoiceLabel('ko', 'Along the normal'), '법선 방향');
  assert.equal(translateNodeChoiceLabel('ko', 'Against it'), '법선 반대 방향');
  assert.equal(translateNodeChoiceLabel('ko', 'Both sides'), '양방향');

  // 3. Safe-limit button text unified to `안전값 적용` across diagnostics & hud (#1772)
  assert.equal(studioT('ko', 'hud.applyValidValue', { value: '13.8 mm' }), '안전값 적용 (13.8 mm)');
  assert.equal(studioT('ko', 'hud.applyClamped'), '안전값 적용');
  assert.equal(studioT('ko', 'hud.applyClampedValue', { value: '13.8 mm' }), '안전값 적용 (13.8 mm)');

  // 4. Disconnected Union refusal localized in KO (#1771)
  const rawUnionErr = 'The selected bodies do not form a single connected solid (2 separate pieces): move them so their faces or volumes overlap before running Union.';
  assert.equal(localizeExtraValidationTitle(rawUnionErr, 'ko'), '선택한 바디가 서로 연결되지 않음');
  assert.match(localizeExtraValidationHint(rawUnionErr, 'ko') ?? '', /2개의 분리된 조각/);

  // 5. Ctrl+K palette matches Korean aliases `교집합` -> intersect and `스티치` -> sew (#1771)
  const emptyCtx = { doc: rectanglePart(10, 10, 5), bodies: [], curves: [], selection: { bodies: [], faces: [], edges: [] } } as never;
  const intersectHits = paletteList('교집합', emptyCtx, commands, undefined, 'ko');
  assert.ok(intersectHits.some(h => h.c.id === 'intersect'), 'Ctrl+K `교집합` must find intersect command');
  const sewHits = paletteList('스티치', emptyCtx, commands, undefined, 'ko');
  assert.ok(sewHits.some(h => h.c.id === 'sew'), 'Ctrl+K `스티치` must find sew command');

  // 6. NodeEditor exposes keepTool & swap button for union and places thicken flip beside side select (#1771, #1772)
  const nodeEditorSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /if \(node\.kind === 'union' \|\| node\.kind === 'difference' \|\| node\.kind === 'intersect'\)/);
  assert.match(nodeEditorSrc, /data-combine-swap-bodies="true"/);
  assert.match(nodeEditorSrc, /node\?\.kind === 'thicken' && f\.key === 'side'/);
});

test('arrives-with fillet safe max, palette aliases, and KO localization for mesh/fillet/cap/boundary-fill (#1713, #1703, #1698)', () => {
  // 1. Parse kernel `arrives with R10.4` bound into safeRepair (10.4 mm) (#1703)
  const doc = rectanglePart(30, 20, 10);
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok);
  const diag = resolveFeatureDiagnostic({
    error: {
      title: 'The kernel could not build this',
      hint: 'edge Edge (Side 1 / Face): a fillet of 20 mm runs off its faces near (14.713, -6.004, 7.85); rolling over the next face arrives with R10.4',
      detail: '',
      code: 'RADIUS_EXCEEDS_FACE',
    },
    bodies: res.bodies,
    doc,
    commandId: 'fillet',
    values: { radius: 20 },
  });
  assert.equal(diag.diagnostic.limit, 10.4);
  assert.equal(diag.safeRepair?.value, 10.4);

  // 2. Ctrl+K matches `구배`, `발구배`, `드래프트` -> draft; `필렛 면`, `면 필렛`, `페이스 필렛` -> face-fillet; `완전 라운드 필렛` -> full-round
  const emptyCtx = { doc, bodies: res.bodies, curves: [], selection: { bodies: [], faces: [], edges: [] } } as never;
  for (const q of ['구배', '발구배', '드래프트']) {
    const hits = paletteList(q, emptyCtx, commands, undefined, 'ko');
    assert.ok(hits.some(h => h.c.id === 'draft'), `Ctrl+K query "${q}" must match draft`);
  }
  for (const q of ['필렛 면', '면 필렛', '페이스 필렛']) {
    const hits = paletteList(q, emptyCtx, commands, undefined, 'ko');
    assert.ok(hits.some(h => h.c.id === 'face-fillet'), `Ctrl+K query "${q}" must match face-fillet`);
  }
  assert.ok(
    paletteList('완전 라운드 필렛', emptyCtx, commands, undefined, 'ko').some(h => h.c.id === 'full-round'),
    'Ctrl+K must match full-round',
  );

  // 3. Choice label localization for cap-surface, mesh-to-brep, and boundary-fill
  assert.equal(translateNodeChoiceLabel('ko', 'Surface'), '곡면 (열린 시트)');
  assert.equal(translateNodeChoiceLabel('ko', 'Solid (close volume)'), '솔리드 (체적 닫기)');
  assert.equal(translateNodeChoiceLabel('ko', 'Preserve facets'), '패싯 유지');
  assert.equal(translateNodeChoiceLabel('ko', 'Triangulate planar'), '평면 삼각 분할');
  assert.equal(translateNodeChoiceLabel('ko', 'Keep tools'), '도구 유지');
  assert.equal(translateNodeChoiceLabel('ko', 'Consume tools'), '도구 소모');

  // 4. NodeEditor preserves convert-mesh-to-cad unrecognized regions, 7 subd-box params (1..10), and lattice re-edit
  const nodeEditorSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /node\?\.kind === 'convert-mesh-to-cad' && !out\.some\(f => f\.key === 'keepUnrecognizedFacets'\)/);
  assert.match(nodeEditorSrc, /integerRange: \{ min: 1, max: 10 \}/);
  assert.match(nodeEditorSrc, /key: 'x', label: studioT\(uiLocale, 'subd\.field\.centerX'\)/);
  assert.match(nodeEditorSrc, /key: 'z', label: studioT\(uiLocale, 'subd\.field\.positionZ'\)/);
  assert.match(nodeEditorSrc, /made\?\.command === 'lattice'/);
  assert.match(nodeEditorSrc, /f\.key === 'draft' && node\?\.kind !== 'mounting-boss' && node\?\.kind !== 'plastic-rest'/);
});

test('#1536 guards negative internal fillet sentinel (-7 mm) and localizes Shell/Hole refusals in KO', () => {
  // 1. Fillet refusal carrying negative internal kernel sentinel (-7) alongside requested radius r=1 mm and limit=0.1 mm
  const resolvedWithReq = resolveFeatureDiagnostic({
    error: {
      title: 'Fillet surface failed tolerance',
      hint: 'Reduce the radius.',
      detail: 'RADIUS_EXCEEDS_FACE',
      diagnostic: {
        diagnosticCode: 'RADIUS_EXCEEDS_FACE',
        measured: -7,
        limit: 0.1,
        unit: 'mm',
      },
    },
    bodies: [],
    commandId: 'fillet',
    values: { r: 1 },
    origin: 'hud',
  });
  assert.equal(resolvedWithReq.diagnostic.measured, 1, 'must replace negative kernel sentinel -7 with requested positive radius 1 mm');
  assert.equal(resolvedWithReq.diagnostic.context?.replacedNegativeSentinel, true);
  assert.equal(resolvedWithReq.diagnostic.limit, 0.1);
  const htmlWithReq = renderToStaticMarkup(
    createElement(FeatureFailureNotice, {
      error: { title: 'Fillet surface failed tolerance', hint: 'Reduce the radius.', detail: 'RADIUS_EXCEEDS_FACE' },
      diagnostic: resolvedWithReq,
    }),
  );
  assert.doesNotMatch(htmlWithReq, /-7\s*mm/, 'rendered diagnostic card must never leak -7 mm');
  assert.match(htmlWithReq, /0\.1 mm/);

  // 2. Even without a requested value (or pre-built diagnostic with measured: -7), FeatureFailureNotice hides -7 mm
  const rawNegativeDiag = {
    failure: { title: 'Fillet failed', hint: 'Reduce radius', detail: '' },
    diagnostic: { diagnosticCode: 'RADIUS_EXCEEDS_FACE', measured: -7, limit: 0.1, unit: 'mm' as const },
    family: 'fillet' as const,
    severity: 'error' as const,
    summary: 'Fillet failed',
    entities: [],
    anchorPoint: null,
    safeRepair: null,
    aiChips: [],
    origin: 'hud' as const,
  };
  const htmlHidden = renderToStaticMarkup(
    createElement(FeatureFailureNotice, {
      error: rawNegativeDiag.failure,
      diagnostic: rawNegativeDiag,
    }),
  );
  assert.doesNotMatch(htmlHidden, /-7\s*mm/, 'pre-built negative sentinel must be suppressed from FeatureFailureNotice');
  assert.match(htmlHidden, /0\.1 mm/);

  // 3. Shell & Hole refusal messages localize cleanly in KO
  assert.equal(translateNoticeText('ko', 'Shell does not support this face'), studioT('ko', 'diagnostic.shell.unsupportedFaceTitle'));
  assert.match(
    translateNoticeText('ko', 'Fillet or chamfer blend face "n2.face" cannot be left open in Shell; select a flat or curved body face instead.'),
    /블렌드 면.*n2\.face/,
  );
  assert.match(
    translateNoticeText('ko', 'Two smooth regions meet at a sharp edge near 10, 20, 30 mm. Shell does not support this junction.'),
    /10, 20, 30 mm/,
  );
  assert.match(
    translateNoticeText('ko', 'Select flat or straight cylindrical faces to open: double-curved faces cannot be left open in Shell.'),
    /유효한 바디 면/,
  );
  assert.match(
    translateNoticeText('ko', 'The selected face is not flat.'),
    /접평면/,
  );
  // KO Hole prereq no longer claims ±X, ±Y, or ±Z only (v0.5.118 #5284)
  assert.doesNotMatch(studioT('ko', 'prereq.reason.holeNotFlat'), /±X/);
});

test('#2046/#2043/#2042/#2041 sheet/sketch/boolean/fillet KO localization, param humanization, and live repair parity', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { humanizePromotableParamLabel } = await import('../src/ui/directHistoryBridgePanelModel');
  const { translateNodeFieldLabel, translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n');
  const { applyInlineSegmentDimensionToShapes } = await import('../src/sketch/inlineSegmentDimension');
  const { importSketchToVectorNetwork } = await import('../src/sketch/canvasVectorNetwork');
  const { saveStudioLocale, loadStudioLocale } = await import('../src/i18n/studioI18n');

  const prevLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const mem = new Map<string, string>();
  const mockLs = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => { mem.clear(); },
  };
  (globalThis as { localStorage?: unknown }).localStorage = mockLs;
  const prevLocale = loadStudioLocale();
  try {
    saveStudioLocale('ko');
    // #2046: Thickness field label translates to KO, K-팩터 standardized, flat pattern shows mm unit
    assert.equal(translateNodeFieldLabel('ko', 'Thickness'), '두께');
    assert.doesNotMatch(studioT('ko', 'labsWorkbench.summary.sheet-metal-nesting'), /K-계수/);
    assert.match(studioT('ko', 'labsWorkbench.summary.sheet-metal-nesting'), /K-팩터/);
    const singleCardSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SelectionSingleBodyCard.tsx'), 'utf8');
    assert.match(singleCardSrc, /formatFlatPatternDimensionMm\(b\.flat\.box\.max\[1\][^\n}]*\)\} mm<\/b>/);

    // #2043: Fixed rectangle driving-dim refusal translates to KO; (REF) badge localized
    const fixedRect = { kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [50, 30] as [number, number], fixed: true };
    const net = importSketchToVectorNetwork({ plane: 'xy', offset: 0, tool: 'select', done: [fixedRect], shape: null, snap: true } as never);
    const res = applyInlineSegmentDimensionToShapes([fixedRect], net, net.segments[0]!.id, 80);
    assert.equal(res.handled, true);
    if (res.handled) {
      assert.equal(res.ok, false);
      if (!res.ok) assert.match(res.reason, /고정된 사각형/);
    }
    assert.equal(studioT('ko', 'sketch.dim.refBadge'), '(참조)');

    // #2042: C_CHF_1 / R_FIL_2 / PULL_1 humanized; Subtract standardized to 차집합
    assert.equal(humanizePromotableParamLabel('C_CHF_1', 'ko'), '모따기 거리 1');
    assert.equal(humanizePromotableParamLabel('R_FIL_2', 'ko'), '필렛 반경 2');
    assert.equal(humanizePromotableParamLabel('PULL_1', 'ko'), '면 이동 1');
    assert.equal(studioT('ko', 'combine.op.difference'), '차집합');
    assert.equal(studioT('ko', 'ctxMenu.cmd.difference'), '차집합');
    assert.equal(studioT('ko', 'hud.choice.subtract'), '차집합');
    assert.equal(studioT('ko', 'coil.op.cut'), '차집합');

    // #2041: Shell kernel details localized, live NodeEditor preview error wires onApplySafeRepair, .insp-group-title keeps mm lowercase
    assert.match(translateNoticeText('ko', 'thickness must be positive'), /0 mm보다 커야/);
    assert.match(translateNoticeText('ko', 'a wall of 15 mm leaves no hollow between the top and the bottom'), /15 mm/);
    const nodeEditorSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
    assert.match(nodeEditorSrc, /liveNodePreviewResult\?\.kind === 'error' && \(\s*<FeatureFailureNotice[\s\S]*?onApplySafeRepair=/);
    const stylesCss = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
    assert.doesNotMatch(stylesCss, /\.insp-group-title\s*\{[^}]*text-transform:\s*uppercase/);
    const hudSecSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/HudSecondaryControls.tsx'), 'utf8');
    assert.match(hudSecSrc, /whitespace-nowrap break-keep text-\[12px\] text-muted-foreground/);
  } finally {
    saveStudioLocale(prevLocale);
    (globalThis as { localStorage?: unknown }).localStorage = prevLocalStorage;
  }
});
