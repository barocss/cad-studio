import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commands, editFields, type Command, type Ctx, type Field, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import {
  COMMAND_SPEC_REGISTRY,
  getCommandFieldBounds,
  getCommandFieldUnit,
  getCommandSpec,
  getRequiredReEditHandles,
  type CommandFieldUnit,
  type CoreModelingCommandId,
} from '../src/app/commandSpecRegistry';
import { commandNumberRule, featureNumberBounds, historyNumberRule } from '../src/app/featureNumberInput';
import { resolveIdleEditCommand } from '../src/viewport/gizmos/historyEditGizmo';
import { enMessages, koMessages } from '../src/i18n/locales/index';
import { t as studioT } from '../src/i18n/studioI18n';

const CORE_12_COMMAND_IDS: readonly CoreModelingCommandId[] = [
  'extrude',
  'hole',
  'fillet',
  'chamfer',
  'shell',
  'draft',
  'revolve',
  'sweep',
  'loft',
  'linear-pattern',
  'circular-pattern',
  'offset-face',
];

const EMPTY_SELECTION: Selection = { faces: [], edges: [], vertices: [], bodies: [] };

function mkCtx(doc: StudioDoc, bodies: readonly BodyResult[], selection: Partial<Selection> = {}): Ctx {
  return {
    doc,
    bodies: [...bodies],
    selection: { ...EMPTY_SELECTION, ...selection },
  };
}

function makeBaseBox(): { doc: StudioDoc; bodies: BodyResult[]; topFaceIdx: number; sideFaceIdx: number } {
  const boxCmd = commands.find(c => c.id === 'box')!;
  const emptyCtx = mkCtx(emptyDoc(), []);
  const doc = boxCmd.build!(emptyCtx, boxCmd.defaults!(emptyCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 1, 'canonical base box must evaluate cleanly');
  const faces = ev.bodies[0]!.mesh.faces;
  const topFaceIdx = faces.findIndex(f => f.normal[2] > 0.9);
  const sideFaceIdx = faces.findIndex(f => Math.abs(f.normal[2]) < 0.1);
  assert.ok(topFaceIdx >= 0 && sideFaceIdx >= 0, 'canonical box must have top and side faces');
  return { doc, bodies: ev.bodies, topFaceIdx, sideFaceIdx };
}

interface CanonicalFixture {
  readonly commandId: CoreModelingCommandId;
  readonly createCmd: Command | undefined;
  readonly createCtx: Ctx;
  readonly doc: StudioDoc;
  readonly bodies: BodyResult[];
  readonly targetNodeIndex: number;
}

function buildCanonicalFixture(commandId: CoreModelingCommandId): CanonicalFixture {
  const xy = xyPlane();
  const xz = { origin: [0, 0, 0] as [number, number, number], normal: [0, -1, 0] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };
  const xy20 = { origin: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };

  if (commandId === 'extrude') {
    const skDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-10, -10], max: [10, 10], plane: xy });
    const createCmd = commands.find(c => c.id === 'extrude')!;
    const createCtx = mkCtx(skDoc, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'extrude canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  if (commandId === 'revolve') {
    const skDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [10, 0], max: [20, 10], plane: xz });
    const createCmd = commands.find(c => c.id === 'revolve')!;
    const createCtx = mkCtx(skDoc, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'revolve canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  if (commandId === 'sweep') {
    let swDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 3, plane: xy });
    swDoc = withNode(swDoc, {
      kind: 'sweep-curve',
      sketch: 0,
      name: 'Canonical rail',
      mode: 'exact-straight',
      path: {
        degree: 1,
        knots: [0, 0, 1, 1],
        controlPoints: [[0, 0, 0], [0, 0, 25]],
        weights: [1, 1],
      },
      sectionLaw: { twist: 15, scale: 1.2 },
    } as never);
    const ev = evaluateDoc(swDoc, 1, 4, false);
    const swBodies = ev.ok ? ev.bodies : [];
    const createCmd = commands.find(c => c.id === 'sweep-curve');
    const createCtx = mkCtx(swDoc, swBodies, { sketches: [0] });
    return { commandId, createCmd, createCtx, doc: swDoc, bodies: swBodies, targetNodeIndex: 1 };
  }

  if (commandId === 'loft') {
    let lDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-10, -10], max: [10, 10], plane: xy });
    lDoc = withNode(lDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 6, plane: xy20 });
    const createCmd = commands.find(c => c.id === 'loft')!;
    const createCtx = mkCtx(lDoc, [], { sketches: [0, 1] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'loft canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  const box = makeBaseBox();
  const selMap: Record<string, Partial<Selection>> = {
    hole: { faces: [{ body: 0, face: box.topFaceIdx }] },
    fillet: { edges: [{ body: 0, edge: 0 }] },
    chamfer: { edges: [{ body: 0, edge: 0 }] },
    shell: { faces: [{ body: 0, face: box.topFaceIdx }] },
    draft: { faces: [{ body: 0, face: box.sideFaceIdx }] },
    'linear-pattern': { bodies: [0] },
    'circular-pattern': { bodies: [0] },
    'offset-face': { faces: [{ body: 0, face: box.topFaceIdx }] },
  };
  const createCmd = commands.find(c => c.id === commandId)!;
  const createCtx = mkCtx(box.doc, box.bodies, selMap[commandId] ?? {});
  const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok, `${commandId} canonical doc must evaluate`);
  return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
}

function fieldKindToSemanticUnit(kind: Field['kind']): CommandFieldUnit | undefined {
  if (kind === 'mm' || kind === 'deg' || kind === 'count' || kind === 'ratio') return kind;
  if (kind === 'choice') return 'enum';
  return undefined;
}

describe('Command SSOT Registry Phase 1 — Core 12 Modeling Commands Parity Gate', () => {
  it('registers all 12 core modeling commands with unique IDs and resolvable node kinds', () => {
    const ids = COMMAND_SPEC_REGISTRY.map(s => s.commandId);
    assert.deepEqual(ids, CORE_12_COMMAND_IDS);

    for (const spec of COMMAND_SPEC_REGISTRY) {
      assert.equal(getCommandSpec(spec.commandId), spec);
      for (const alias of spec.commandAliases ?? []) {
        assert.equal(getCommandSpec(alias), spec, `alias ${alias} must resolve to ${spec.commandId}`);
      }
      for (const kind of spec.historyNodeKinds) {
        assert.equal(getCommandSpec(kind), spec, `node kind ${kind} must resolve to ${spec.commandId}`);
      }
    }
  });

  it('enforces create ↔ re-edit field unit parity (zero count→mm drift, zero polluted angle bounds)', () => {
    for (const spec of COMMAND_SPEC_REGISTRY) {
      const fixture = buildCanonicalFixture(spec.commandId);
      const targetNode = fixture.doc.nodes[fixture.targetNodeIndex]!;
      assert.ok(
        spec.historyNodeKinds.includes(targetNode.kind),
        `${spec.commandId}: built node kind "${targetNode.kind}" must be in historyNodeKinds`,
      );

      const createFields = fixture.createCmd?.fields?.(fixture.createCtx, fixture.createCmd.defaults!(fixture.createCtx)) ?? [];
      const reEditFields = editFields(fixture.doc.nodes, fixture.targetNodeIndex, fixture.doc.parameters, undefined, { doc: fixture.doc });

      for (const fieldSpec of spec.fields) {
        // Registry lookup must resolve for canonical key and all reEditKeys
        assert.equal(getCommandFieldUnit(spec.commandId, fieldSpec.key), fieldSpec.unit);
        assert.equal(getCommandFieldUnit(targetNode.kind, fieldSpec.key), fieldSpec.unit);
        for (const alias of fieldSpec.reEditKeys ?? []) {
          assert.equal(getCommandFieldUnit(targetNode.kind, alias), fieldSpec.unit);
        }

        // Verify create field unit matches SSOT (never count→mm drift)
        const matchedCreate = createFields.find(f => f.key === fieldSpec.key);
        if (matchedCreate) {
          const createUnit = fieldKindToSemanticUnit(matchedCreate.kind);
          if (createUnit) {
            assert.equal(
              createUnit,
              fieldSpec.unit,
              `${spec.commandId}.${fieldSpec.key} create field kind "${matchedCreate.kind}" must match SSOT unit "${fieldSpec.unit}"`,
            );
          }
          if (fieldSpec.unit === 'count') {
            assert.notEqual(matchedCreate.kind, 'mm', `${spec.commandId}.${fieldSpec.key} count field must NEVER use mm`);
          }
        }

        // Verify re-edit field unit matches SSOT (never count→mm drift)
        const candidateKeys = [fieldSpec.key, ...(fieldSpec.reEditKeys ?? [])];
        const matchedReEdit = reEditFields.find(f => candidateKeys.includes(f.key));
        if (matchedReEdit && matchedReEdit.kind === 'number') {
          if (fieldSpec.unit === 'count') {
            assert.notEqual(
              matchedReEdit.unit,
              'mm',
              `${spec.commandId}.${matchedReEdit.key} re-edit count field must NEVER render as mm`,
            );
          } else if (fieldSpec.unit === 'deg') {
            assert.equal(
              matchedReEdit.unit,
              '°',
              `${spec.commandId}.${matchedReEdit.key} re-edit angle field must use °`,
            );
          } else if (fieldSpec.unit === 'mm') {
            assert.equal(
              matchedReEdit.unit,
              'mm',
              `${spec.commandId}.${matchedReEdit.key} re-edit length field must use mm`,
            );
          }
        }
      }

      // Check angle bounds are never polluted to draft's -44..44° on non-draft full-angle commands
      if (spec.commandId === 'revolve') {
        const bounds = getCommandFieldBounds('revolve', 'deg');
        assert.deepEqual(bounds, { min: 1, max: 360 });
        const ruleBounds = featureNumberBounds(commandNumberRule('revolve', 'deg'));
        assert.equal(ruleBounds.min, 1);
        assert.equal(ruleBounds.max, 360);
        const histBounds = featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'deg'));
        assert.equal(histBounds.min, 1);
        assert.equal(histBounds.max, 360);
      }
      if (spec.commandId === 'circular-pattern') {
        const bounds = getCommandFieldBounds('circular-pattern', 'span');
        assert.deepEqual(bounds, { min: 1, max: 360 });
        const histBounds = featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'span'));
        assert.equal(histBounds.min, 1);
        assert.equal(histBounds.max, 360);
        assert.equal(getCommandFieldUnit('circular-pattern', 'count'), 'count');
      }
      if (spec.commandId === 'draft') {
        const bounds = getCommandFieldBounds('draft', 'deg');
        assert.equal(bounds?.min, -44);
        assert.equal(bounds?.max, 44);
      }
      if (spec.commandId === 'hole') {
        const angleBounds = getCommandFieldBounds('hole', 'angleDeg');
        assert.deepEqual(angleBounds, { min: -360, max: 360 });
      }
    }
  });

  it('enforces create ↔ re-edit handle parity on canonical documents via resolveIdleEditCommand', () => {
    for (const spec of COMMAND_SPEC_REGISTRY) {
      // Every primary create handle must either appear in requiredReEditHandles (or a mapped re-edit key)
      // or be explicitly justified in createOnlyHandles.
      const createOnlySet = new Set((spec.createOnlyHandles ?? []).map(h => h.key));
      for (const h of spec.createOnlyHandles ?? []) {
        assert.ok(h.reason.trim().length >= 10, `${spec.commandId}: createOnlyHandle "${h.key}" must provide a clear reason`);
      }
      assert.ok(
        spec.requiredReEditHandles.length > 0 || spec.requiredCreateHandles.every(h => createOnlySet.has(h)),
        `${spec.commandId}: must declare requiredReEditHandles for primary driving handles`,
      );

      const fixture = buildCanonicalFixture(spec.commandId);
      const idleEdit = resolveIdleEditCommand({
        active: null,
        sketch: null,
        rendering: false,
        drawing: false,
        measure: null,
        assemblyDraft: null,
        instanceCount: 0,
        selection: EMPTY_SELECTION,
        editNode: fixture.targetNodeIndex,
        bodies: fixture.bodies,
        evaluated: fixture.doc,
        doc: fixture.doc,
        marker: null,
      });

      assert.ok(idleEdit, `${spec.commandId}: resolveIdleEditCommand must return an edit command on canonical re-edit`);
      const editCtx = mkCtx(fixture.doc, fixture.bodies);
      const editDefaults = idleEdit.defaults?.(editCtx) ?? {};
      const actualHandles = idleEdit.handles?.(editCtx, editDefaults) ?? [];
      const actualKeys = new Set(actualHandles.map(h => h.key));

      const requiredKeys = getRequiredReEditHandles(spec.commandId);
      for (const reqKey of requiredKeys) {
        assert.ok(
          actualKeys.has(reqKey),
          `${spec.commandId}: re-edit handles [${[...actualKeys].join(', ')}] missing required handle "${reqKey}"`,
        );
      }
    }
  });

  it('verifies every registered undoLabelKey exists in BOTH en and ko locale JSON files', () => {
    const enDict = enMessages as Record<string, string>;
    const koDict = koMessages as Record<string, string>;

    for (const spec of COMMAND_SPEC_REGISTRY) {
      const key = spec.undoLabelKey;
      assert.ok(
        Object.hasOwn(enDict, key) && enDict[key]!.trim().length > 0,
        `${spec.commandId}: undoLabelKey "${key}" missing or empty in EN locale JSON`,
      );
      assert.ok(
        Object.hasOwn(koDict, key) && koDict[key]!.trim().length > 0,
        `${spec.commandId}: undoLabelKey "${key}" missing or empty in KO locale JSON`,
      );
      assert.equal(studioT('en', key), enDict[key]);
      assert.equal(studioT('ko', key), koDict[key]);
    }
  });
});
