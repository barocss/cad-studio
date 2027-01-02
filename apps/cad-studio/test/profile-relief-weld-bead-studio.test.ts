import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commandById } from '@barocss/cad-model/app';
import { emptyDoc, featureLabel, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { detectDocumentDomainPacks, DOMAIN_PACKS, domainPackForCommand } from '../src/app/workspaceIa';
import { CAD_ICONS, CadIcon } from '../src/ui/cadIcons';
import { commandIconName } from '../src/ui/commandIcons';
import { iconFor } from '../src/ui/featureIcon';
import { NodeEditor } from '../src/ui/NodeEditor';
import { FeatureFailureNotice, localizeDiagnosticEntityChip } from '../src/ui/FeatureFailureNotice';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { translateHudFieldLabel, translateHudStepText, translateNodeChoiceLabel, translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
import { formatCutListSectionLabel } from '../src/ui/CutListDialog';
import { t as studioT } from '../src/i18n/studioI18n';
import { DOMAIN_I18N_KEY, RIBBON_GROUP_I18N_KEY } from '../src/ui/modelToolsRibbonPortal';

test('profile-relief and weld-bead register distinct CAD icons, commands, and Frames domain pack', () => {
  for (const [id, icon] of [['profile-relief', 'cad-profile-relief'], ['weld-bead', 'cad-weld-bead']] as const) {
    assert.ok(Object.hasOwn(CAD_ICONS, icon), `missing CAD_ICONS[${icon}]`);
    assert.equal(commandIconName(id, 'fallback'), icon);
    assert.equal(iconFor({ kind: id } as ModelNode), icon);
    const svg = renderToStaticMarkup(createElement(CadIcon, { name: icon }));
    assert.match(svg, /^<svg\b[^>]*class="cad-icon"/);
    assert.ok(commandById(id), `command ${id} must be registered`);
  }

  assert.equal(domainPackForCommand('weld-bead'), 'frames');
  const framesPack = DOMAIN_PACKS.find(p => p.id === 'frames')!;
  assert.ok(framesPack.commandIds.includes('weld-bead'));

  let weldDoc: StudioDoc = emptyDoc();
  weldDoc = withNode(weldDoc, {
    kind: 'frame',
    points: [[0, 0, 0], [300, 0, 0]],
    segments: [[0, 1]],
    section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 0 },
  });
  weldDoc = withNode(weldDoc, {
    kind: 'weld-bead',
    frame: 0,
    on: { member: 0, end: 'end' },
    leg: 3,
  });
  assert.ok(detectDocumentDomainPacks(weldDoc).includes('frames'));
  assert.equal(featureLabel(weldDoc.nodes[1], 1, weldDoc.nodes), "Weld bead 3 on member 1's end");
});

test('NodeEditor renders and updates editable inspector fields for profile-relief and weld-bead', () => {
  let reliefDoc: StudioDoc = emptyDoc();
  reliefDoc = withNode(reliefDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 30] });
  reliefDoc = withNode(reliefDoc, { kind: 'extrude', sketch: 0, height: 10 });
  reliefDoc = withNode(reliefDoc, { kind: 'sketch', profile: 'rectangle', min: [10, 10], max: [30, 20] });
  reliefDoc = withNode(reliefDoc, { kind: 'profile-relief', parent: { node: 1, side: 'solid' }, faces: ['n1.top'], sketches: [2], depth: 3, mode: 'emboss', clearance: 0.2 });

  const prHtml = renderToStaticMarkup(createElement(NodeEditor, {
    nodes: reliefDoc.nodes,
    index: 3,
    parameters: reliefDoc.parameters,
    doc: reliefDoc,
    onApply: () => {},
    onClose: () => {},
    onRefuse: () => {},
  }));
  assert.match(prHtml, /Operation/);
  assert.match(prHtml, /Depth/);
  assert.match(prHtml, /Clearance/);

  let weldDoc: StudioDoc = emptyDoc();
  weldDoc = withNode(weldDoc, {
    kind: 'frame',
    points: [[0, 0, 0], [300, 0, 0]],
    segments: [[0, 1]],
    section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 0 },
  });
  weldDoc = withNode(weldDoc, {
    kind: 'weld-bead',
    frame: 0,
    on: { member: 0, end: 'end' },
    leg: 3,
  });
  const wbHtml = renderToStaticMarkup(createElement(NodeEditor, {
    nodes: weldDoc.nodes,
    index: 1,
    parameters: weldDoc.parameters,
    doc: weldDoc,
    onApply: () => {},
    onClose: () => {},
    onRefuse: () => {},
  }));
  assert.match(wbHtml, /Leg size/);
  assert.match(wbHtml, /Member end/);
  assert.match(wbHtml, /Inner bore fillet/);
});

test('#1788 Weld bead refusal errors, target chips, ribbon groups, and frame/sheet panel labels localize cleanly in KO', () => {
  // 1. Both weld bead refusal titles & bodies translate cleanly across FeatureFailureNotice, translateNoticeText, and translateHudStepText
  const seamTitle = "The bead's seam is not flat";
  const seamHint = 'A coped or envelope-trimmed end meets its member along a curve: a fillet bead there is not modelled.';
  const noFilletTitle = 'That joint takes no fillet bead';
  const noFilletHint = 'Use fillet on square-end/gusset joints, groove on mitres, and corner on flush caps.';

  assert.equal(translateNoticeText('ko', seamTitle), studioT('ko', 'mesh.error.beadSeamNotPlanar'));
  assert.equal(translateNoticeText('ko', seamHint), studioT('ko', 'mesh.error.beadCopedCurveHint'));
  assert.equal(translateNoticeText('ko', noFilletTitle), studioT('ko', 'hud.frameWeld.noFilletBead'));
  assert.equal(translateNoticeText('ko', noFilletHint), studioT('ko', 'hud.frameWeld.beadTypeHint'));
  assert.equal(translateHudStepText('ko', seamTitle), studioT('ko', 'mesh.error.beadSeamNotPlanar'));
  assert.equal(translateHudStepText('ko', seamHint), studioT('ko', 'mesh.error.beadCopedCurveHint'));
  assert.equal(translateHudStepText('ko', noFilletTitle), studioT('ko', 'hud.frameWeld.noFilletBead'));
  assert.equal(translateHudStepText('ko', noFilletHint), studioT('ko', 'hud.frameWeld.beadTypeHint'));

  let frameDoc: StudioDoc = emptyDoc();
  frameDoc = withNode(frameDoc, {
    kind: 'frame',
    points: [[0, 0, 0], [300, 0, 0]],
    segments: [[0, 1]],
    section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 6 },
  });

  const seamHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(FeatureFailureNotice, {
        doc: frameDoc,
        error: {
          title: seamTitle,
          hint: seamHint,
          detail: '',
          diagnostic: { diagnosticCode: 'BEAD_SEAM_NOT_PLANAR', entityIds: ['b0_part7'] },
        },
      }),
    ),
  );
  assert.doesNotMatch(seamHtml, /The bead's seam is not flat|not modelled|Frame 1 #8/);
  assert.match(seamHtml, /평면 접합부/);
  assert.match(seamHtml, /코핑 또는 외피 트림/);
  assert.match(seamHtml, /프레임 1 #8/);

  const noFilletHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(FeatureFailureNotice, {
        doc: frameDoc,
        error: {
          title: noFilletTitle,
          hint: noFilletHint,
          detail: '',
          diagnostic: { diagnosticCode: 'BEAD_KIND', entityIds: ['b0_part0'] },
        },
      }),
    ),
  );
  assert.doesNotMatch(noFilletHtml, /That joint takes no fillet bead|Use fillet on square-end|Frame 1 #1/);
  assert.match(noFilletHtml, /필렛 용접 비드를 적용할 수 없습니다/);
  assert.match(noFilletHtml, /프레임 1 #1/);

  // 2. Target chips, dropdown labels, section labels, K-factor field label, and ribbon group aria labels
  assert.equal(localizeDiagnosticEntityChip('Frame 1 #8', 'ko'), '프레임 1 #8');
  assert.equal(localizeDiagnosticEntityChip('Frame 1 #1', 'ko'), '프레임 1 #1');
  assert.equal(translateNodeChoiceLabel('ko', 'Fillet (square / gusset)'), '필렛 (직각 / 거셋)');
  assert.equal(translateHudFieldLabel('ko', 'K-factor (0.5: estimate)'), 'K-팩터 (0.5: 추정값)');
  assert.equal(
    formatCutListSectionLabel('rect-tube 40 × 40 × 3, ro 6, ri 3 (concentric)', 'ko'),
    '사각 강관 40 × 40 × 3, 외측 R6, 내측 R3 (동심)',
  );

  const sheetGroupAria = studioT('ko', 'ribbon.groupAria.domainGroup', {
    domain: studioT('ko', DOMAIN_I18N_KEY.sheet!),
    group: studioT('ko', RIBBON_GROUP_I18N_KEY.Base!),
  });
  const framesGroupAria = studioT('ko', 'ribbon.groupAria.domainGroup', {
    domain: studioT('ko', DOMAIN_I18N_KEY.frames!),
    group: studioT('ko', RIBBON_GROUP_I18N_KEY.Members!),
  });
  assert.equal(sheetGroupAria, '판금 베이스 명령');
  assert.equal(framesGroupAria, '프레임 부재 명령');
  assert.doesNotMatch(`${sheetGroupAria} ${framesGroupAria}`, /\b(?:sheet|frames|commands)\b/i);
});
