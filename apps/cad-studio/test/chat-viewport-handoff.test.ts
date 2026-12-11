import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayMesh } from '@barocss/cad-model/engine';
import {
  buildMeasurementAttachment,
  buildPointAttachment,
  buildSelectionAttachments,
  buildSpatialPinAttachments,
  clearChatAttachments,
  composePromptWithAttachments,
  extractAttachmentBadgesForMessage,
  formatAttachmentsForPrompt,
  MAX_CHAT_ATTACHMENTS,
  removeChatAttachment,
  upsertChatAttachment,
  upsertChatAttachments,
  type ChatContextAttachment,
} from '../src/chat/viewportHandoff';
import { getStudioCommand, type StudioCommandContext } from '../src/app/commands/commandRegistry';
import {
  detectKeybindingConflicts,
  KEYMAP_PRESETS,
  resolveKeyEventToCommand,
} from '../src/app/commands/keymap';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';

function makeMockMesh(): DisplayMesh {
  return {
    positions: new Float32Array([0, 0, 0, 64, 0, 0, 64, 32, 8]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    faceOfVertex: new Float32Array([0, 0, 0]),
    indices: new Uint32Array([0, 1, 2]),
    edgeLines: new Float32Array([0, 0, 8, 64, 0, 8]),
    edgeOfSegment: new Float32Array([0]),
    bounds: { min: [0, 0, 0], max: [64, 32, 8] },
    faces: [
      {
        index: 0,
        id: 'f0',
        name: 'n1.top',
        nativePlaneName: 'n1.top',
        kind: 'plane',
        normal: [0, 0, 1],
        centroid: [32, 16, 8],
        area: 1997.7,
        exact: { kind: 'plane', o: [0, 0, 8], n: [0, 0, 1] },
      },
      {
        index: 1,
        id: 'f1',
        name: 'n2.hole',
        kind: 'curved',
        normal: [1, 0, 0],
        centroid: [32, 16, 4],
        area: 201.06,
        radius: 4,
        nativeBoreDiameter: 8,
        exact: { kind: 'cylinder', c: [32, 16, 4], a: [0, 0, 1], r: 4 },
      },
    ],
    edges: [
      {
        index: 0,
        faces: [0, 1],
        a: [0, 0, 8],
        b: [64, 0, 8],
        straight: true,
        axis: 'x',
        names: ['n1.e0'],
        nativeLength: 64,
      },
      {
        index: 1,
        faces: [0, 1],
        a: [36, 16, 8],
        b: [28, 16, 8],
        straight: false,
        axis: null,
        names: ['n2.e1'],
        nativeCircle: {
          center: [32, 16, 8],
          normal: [0, 0, 1],
          radius: 4,
        } as unknown as NonNullable<DisplayMesh['edges'][number]['nativeCircle']>,
      },
    ],
  };
}

function makeMockBody(): BodyResult {
  return {
    key: 'b1',
    ref: { node: 0, solid: 0 },
    mesh: makeMockMesh(),
  } as unknown as BodyResult;
}

function makeKeyEvent(
  key: string,
  mods: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean } = {},
): KeyboardEvent {
  return {
    key,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
    ctrlKey: Boolean(mods.ctrlKey),
    metaKey: Boolean(mods.metaKey),
    altKey: Boolean(mods.altKey),
    shiftKey: Boolean(mods.shiftKey),
    repeat: false,
    defaultPrevented: false,
    target: null,
    preventDefault() {},
    stopPropagation() {},
  } as unknown as KeyboardEvent;
}

describe('SOMA-style Viewport -> AI Chat Handoff (barocss/cad#3382)', () => {
  it('builds rich structured selection attachments for face, cylindrical bore, straight/arc edge, body, and vertex', () => {
    const doc = emptyDoc();
    const body = makeMockBody();
    const attachments = buildSelectionAttachments(
      {
        faces: [{ body: 0, face: 0 }, { body: 0, face: 1 }],
        edges: [{ body: 0, edge: 0 }, { body: 0, edge: 1 }],
        bodies: [0],
        vertices: [{ body: 0, at: [64, 32, 8] }],
      },
      doc,
      [body],
    );

    assert.equal(attachments.length, 6);
    assert.equal(Object.isFrozen(attachments), true);

    const planarFace = attachments[0];
    assert.equal(planarFace.entityKind, 'face');
    assert.equal(planarFace.entityName, 'n1.top');
    assert.equal(planarFace.surfaceKind, 'planar');
    assert.match(planarFace.label, /Face: n1\.top \(planar/);
    assert.match(planarFace.detail, /Centroid: \(32, 16, 8\) mm/);

    const boreFace = attachments[1];
    assert.equal(boreFace.surfaceKind, 'cylindrical');
    assert.equal(boreFace.dimensionsLabel, 'Ø8 mm');

    const straightEdge = attachments[2];
    assert.equal(straightEdge.entityKind, 'edge');
    assert.equal(straightEdge.edgeKind, 'line');
    assert.equal(straightEdge.dimensionsLabel, 'L=64 mm');

    const arcEdge = attachments[3];
    assert.equal(arcEdge.edgeKind, 'circle/arc');
    assert.equal(arcEdge.dimensionsLabel, 'R=4 mm');

    const bodyAtt = attachments[4];
    assert.equal(bodyAtt.entityKind, 'body');
    assert.equal(bodyAtt.dimensionsLabel, '64×32×8 mm');

    const vertexAtt = attachments[5];
    assert.equal(vertexAtt.entityKind, 'vertex');
    assert.match(vertexAtt.label, /Vertex: \(64, 32, 8\) mm/);
  });

  it('builds structured measurement attachments for 2-target distances and 1-target radius/length', () => {
    const mesh = makeMockMesh();
    const distAtt = buildMeasurementAttachment({
      targets: [
        { body: 'b1', label: 'Bracket-01', pick: { body: 0, face: 0 }, mesh } as unknown as Parameters<typeof buildMeasurementAttachment>[0]['targets'][number],
        { body: 'b1', label: 'Bracket-01', pick: { body: 0, face: 1 }, mesh } as unknown as Parameters<typeof buildMeasurementAttachment>[0]['targets'][number],
      ],
      items: [
        { pick: { body: 0, face: 0 }, mesh },
        { pick: { body: 0, face: 1 }, mesh },
      ],
      measured: {
        a: [32, 16, 8],
        b: [32, 16, 0],
        distance: 8,
        normalDistance: 8,
        angle: 0,
      },
      approximateDistance: false,
    });

    assert.ok(distAtt);
    assert.equal(distAtt.kind, 'measurement');
    assert.equal(distAtt.measureKind, 'distance');
    assert.equal(distAtt.value, 8);
    assert.deepEqual(distAtt.delta, [0, 0, -8]);
    assert.match(distAtt.label, /Measure: 8 mm/);
    assert.match(distAtt.detail, /Normal: 8 mm/);

    const singleFaceAtt = buildMeasurementAttachment({
      targets: [
        { body: 'b1', label: 'Bracket-01', pick: { body: 0, face: 1 }, mesh } as unknown as Parameters<typeof buildMeasurementAttachment>[0]['targets'][number],
      ],
      items: [{ pick: { body: 0, face: 1 }, mesh }],
      measured: null,
    });
    assert.ok(singleFaceAtt);
    assert.equal(singleFaceAtt.measureKind, 'radius');
    assert.equal(singleFaceAtt.value, 4);
    assert.match(singleFaceAtt.label, /R=4 mm/);
  });

  it('unifies 3D surface points and spatial pins into point attachments with deterministic dedup and cap', () => {
    const pt = buildPointAttachment({
      point: [12.345, 5.5, 8],
      normal: [0, 0, 1],
      entityKind: 'face',
      entityName: 'n1.top',
      bodyName: 'Bracket-01',
    });
    assert.equal(pt.kind, 'point');
    assert.deepEqual(pt.point, [12.35, 5.5, 8]);
    assert.match(pt.label, /Point: \(12\.35, 5\.5, 8\) mm · n1\.top/);

    const pinAttachments = buildSpatialPinAttachments([
      {
        index: 1,
        key: 'face:n1.top',
        entities: [{ kind: 'face', name: 'n1.top' }],
        label: 'n1.top',
        point: [32, 16, 8],
      },
    ]);
    assert.equal(pinAttachments.length, 1);
    assert.equal(pinAttachments[0].kind, 'point');
    assert.match(pinAttachments[0].label, /#1 Point: \(32, 16, 8\) mm · n1\.top/);

    let list: readonly ChatContextAttachment[] = clearChatAttachments();
    list = upsertChatAttachment(list, pt);
    list = upsertChatAttachment(list, pt); // duplicate id must not duplicate
    assert.equal(list.length, 1);

    // Cap at MAX_CHAT_ATTACHMENTS
    const many = Array.from({ length: MAX_CHAT_ATTACHMENTS + 4 }, (_, i) =>
      buildPointAttachment({ point: [i, 0, 0] }),
    );
    const capped = upsertChatAttachments(clearChatAttachments(), many);
    assert.equal(capped.length, MAX_CHAT_ATTACHMENTS);

    const afterRemove = removeChatAttachment(list, pt.id);
    assert.equal(afterRemove.length, 0);
  });

  it('serializes compact structured [Viewport Context] prompts and message pill badges', () => {
    const doc = emptyDoc();
    const body = makeMockBody();
    const sel = buildSelectionAttachments({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }, doc, [body]);
    const pt = buildPointAttachment({ point: [32, 16, 8], normal: [0, 0, 1], entityKind: 'face', entityName: 'n1.top' });
    const list = upsertChatAttachments(sel, [pt]);

    const serialized = formatAttachmentsForPrompt(list);
    assert.match(serialized, /^\[Viewport Context\]\n/);
    assert.match(serialized, /- selection face n1\.top \[planar/);
    assert.match(serialized, /- point \(32, 16, 8\)mm \[on=face:n1\.top/);

    const composed = composePromptWithAttachments('Add a 2mm chamfer here', list);
    assert.ok(composed.startsWith('Add a 2mm chamfer here\n\n[Viewport Context]'));

    const badges = extractAttachmentBadgesForMessage(list);
    assert.equal(badges.length, 2);
    assert.equal(badges[0].kind, 'selection');
    assert.equal(badges[1].kind, 'point');
  });

  it('registers chat.attachSelection bound to Shift+Mod+L across all 4 presets without conflicts and preserves chat scope isolation', () => {
    const cmd = getStudioCommand('chat.attachSelection');
    assert.ok(cmd);
    assert.equal(cmd.rebindable, true);

    const ctx: StudioCommandContext = {
      mode: 'modeling',
      hasSelection: true,
      typing: false,
      numberBox: false,
      activeCommand: false,
      measurementActive: false,
      paletteOpen: false,
      dialogBlocked: false,
      drawing: false,
      focusScope: 'viewport',
      selectionKinds: ['face'],
    };

    for (const preset of KEYMAP_PRESETS) {
      const prefs = { preset: preset.id, overrides: {} };
      const match = resolveKeyEventToCommand(makeKeyEvent('l', { shiftKey: true, metaKey: true }), ctx, prefs);
      assert.equal(match, 'chat.attachSelection', `preset ${preset.id} should map Shift+Mod+L to chat.attachSelection`);

      const conflicts = detectKeybindingConflicts(prefs);
      assert.equal(
        conflicts.some(c => c.commands.includes('chat.attachSelection')),
        false,
        `preset ${preset.id} must have zero conflicts on chat.attachSelection`,
      );
    }

    // Verify StudioInputArbitrator isolates Delete/Backspace inside data-focus-scope="chat" and blurs on Escape
    const chatTextarea = {
      tagName: 'TEXTAREA',
      type: 'textarea',
      isContentEditable: false,
      closest(selector: string) {
        if (selector === '[data-focus-scope]') {
          return { getAttribute: (attr: string) => (attr === 'data-focus-scope' ? 'chat' : null) };
        }
        return null;
      },
      getAttribute: () => null,
    } as unknown as HTMLElement;

    const delDecision = arbitrateStudioKeyEvent(
      { ...makeKeyEvent('Delete'), target: chatTextarea } as unknown as KeyboardEvent,
      { mode: 'modeling', focusScope: 'chat', widgetKind: 'text-input', hasModalTrap: false, inSketchNumberBox: false },
    );
    assert.equal(delDecision.action, 'block-native');

    const escDecision = arbitrateStudioKeyEvent(
      { ...makeKeyEvent('Escape'), target: chatTextarea } as unknown as KeyboardEvent,
      { mode: 'modeling', focusScope: 'chat', widgetKind: 'text-input', hasModalTrap: false, inSketchNumberBox: false },
    );
    assert.equal(escDecision.action, 'blur-to-viewport');
  });
});
