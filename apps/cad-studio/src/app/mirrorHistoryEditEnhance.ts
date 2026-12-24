import type { Command, Ctx, Field, HandleSpec, Values } from '@barocss/cad-model/app';
import type { BodyRef, ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

export type MirrorPlaneKey = 'yz' | 'xz' | 'xy';
export type MirrorResultMode = 'combined' | 'separate' | 'reflected';

const MIRROR_AXIS: Readonly<Record<MirrorPlaneKey, 0 | 1 | 2>> = Object.freeze({
  yz: 0,
  xz: 1,
  xy: 2,
});

export interface MirrorHistorySpan {
  readonly kind: 'group3' | 'single';
  readonly preIdx: number | null;
  readonly mirrorIdx: number;
  readonly postIdx: number | null;
}

function mirrorShiftVector(plane: MirrorPlaneKey, distance: number): [number, number, number] {
  const v: [number, number, number] = [0, 0, 0];
  v[MIRROR_AXIS[plane]] = distance;
  return v;
}

function resolveMirrorPlaneKey(plane: unknown): MirrorPlaneKey {
  if (plane === 'yz' || plane === 'xz' || plane === 'xy') return plane;
  if (plane && typeof plane === 'object' && 'normal' in plane && Array.isArray((plane as { normal?: unknown }).normal)) {
    const n = (plane as { normal: number[] }).normal;
    const ax = Math.abs(Number(n[0] ?? 0));
    const ay = Math.abs(Number(n[1] ?? 0));
    const az = Math.abs(Number(n[2] ?? 0));
    if (ax >= ay && ax >= az) return 'yz';
    if (ay >= ax && ay >= az) return 'xz';
    return 'xy';
  }
  return 'yz';
}

export function findMirrorHistorySpan(nodes: readonly ModelNode[], editIndex: number): MirrorHistorySpan | null {
  if (!Number.isInteger(editIndex) || editIndex < 0 || editIndex >= nodes.length) return null;
  for (const postIdx of [editIndex, editIndex + 1, editIndex + 2]) {
    if (postIdx < 2 || postIdx >= nodes.length) continue;
    const post = nodes[postIdx];
    const mirror = nodes[postIdx - 1];
    const pre = nodes[postIdx - 2];
    if (
      post?.kind === 'translate'
      && 'made' in post
      && post.made?.command === 'mirror'
      && post.made.nodes === 3
      && mirror?.kind === 'mirror'
      && pre?.kind === 'translate'
      && editIndex >= postIdx - 2
      && editIndex <= postIdx
    ) {
      return { kind: 'group3', preIdx: postIdx - 2, mirrorIdx: postIdx - 1, postIdx };
    }
  }
  if (nodes[editIndex]?.kind === 'mirror') {
    return { kind: 'single', preIdx: null, mirrorIdx: editIndex, postIdx: null };
  }
  return null;
}

export function isMirrorHistoryNode(doc: StudioDoc, index: number): boolean {
  return findMirrorHistorySpan(doc.nodes, index) !== null;
}

function readMirrorAt(nodes: readonly ModelNode[], span: MirrorHistorySpan, plane: MirrorPlaneKey): number {
  const axis = MIRROR_AXIS[plane];
  const mirrorNode = nodes[span.mirrorIdx];
  if (span.kind === 'group3' && span.postIdx !== null) {
    const post = nodes[span.postIdx];
    if (post?.kind === 'translate') {
      const fromMade = post.made?.values?.at;
      if (typeof fromMade === 'number' && Number.isFinite(fromMade)) return fromMade;
      const coord = Number(post.offset?.[axis] ?? 0);
      if (Number.isFinite(coord)) return coord;
    }
  }
  if (mirrorNode?.kind === 'mirror') {
    const madeAt = 'made' in mirrorNode ? mirrorNode.made?.values?.at : undefined;
    if (typeof madeAt === 'number' && Number.isFinite(madeAt)) return madeAt;
    if (mirrorNode.plane && typeof mirrorNode.plane === 'object' && 'origin' in mirrorNode.plane) {
      const coord = Number(mirrorNode.plane.origin?.[axis] ?? 0);
      if (Number.isFinite(coord)) return coord;
    }
  }
  return 0;
}

function readMirrorResult(doc: StudioDoc, span: MirrorHistorySpan): MirrorResultMode {
  const mirrorNode = doc.nodes[span.mirrorIdx];
  if (mirrorNode?.kind === 'mirror') {
    const madeResult = 'made' in mirrorNode ? mirrorNode.made?.values?.result : undefined;
    if (madeResult === 'separate') return 'separate';
    if (mirrorNode.keep === false) {
      const parentIdx = mirrorNode.parent?.node;
      const parentAlsoOutput =
        typeof parentIdx === 'number'
        && Object.values(doc.outputs).some(ref => ref.node === parentIdx)
        && Object.values(doc.outputs).some(ref => ref.node === span.mirrorIdx);
      if (parentAlsoOutput) return 'separate';
      return 'reflected';
    }
  }
  return 'combined';
}

function buildMirrorPlaneHandles(ctx: Ctx, values: Values): HandleSpec[] {
  const planeKey = resolveMirrorPlaneKey(values.plane);
  const axisIdx = MIRROR_AXIS[planeKey];
  const atNum = Number(values.at);
  if (!Number.isFinite(atNum)) return [];
  const body = ctx.bodies.find(b => b.mesh?.bounds) ?? ctx.bodies[0];
  const anchor: [number, number, number] = body?.mesh?.bounds
    ? [
        (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
        (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
        (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
      ]
    : [0, 0, 0];
  anchor[axisIdx] = atNum;
  const dir: [number, number, number] = [0, 0, 0];
  dir[axisIdx] = 1;
  return [{ key: 'at', at: anchor, dir, step: 0.5 }];
}

const MIRROR_RESULT_OPTIONS = [
  { value: 'combined', label: 'Original and reflection' },
  { value: 'separate', label: 'New body' },
  { value: 'reflected', label: 'Reflected body only' },
] as const;

const MIRROR_PLANE_OPTIONS = [
  { value: 'yz', label: 'YZ (across X)' },
  { value: 'xz', label: 'XZ (across Y)' },
  { value: 'xy', label: 'XY (across Z)' },
] as const;

function customPlaneFor(plane: MirrorPlaneKey, at: number): MirrorPlaneKey | { origin: [number, number, number]; normal: [number, number, number] } {
  if (Math.abs(at) < 1e-9) return plane;
  const axis = MIRROR_AXIS[plane];
  const origin: [number, number, number] = [0, 0, 0];
  const normal: [number, number, number] = [0, 0, 0];
  origin[axis] = at;
  normal[axis] = 1;
  return { origin, normal };
}

function ensureSeparateBodyOutputs(
  doc: StudioDoc,
  parentRef: BodyRef,
  terminalNodeIdx: number,
  wantSeparate: boolean,
): StudioDoc['outputs'] {
  const entries = Object.entries(doc.outputs);
  const hasParentOut = entries.some(([, ref]) => ref.node === parentRef.node);
  if (wantSeparate) {
    if (hasParentOut) return doc.outputs;
    let nextKey = 'mirror_orig';
    let suffix = 2;
    while (nextKey in doc.outputs) {
      nextKey = `mirror_orig_${suffix++}`;
    }
    return {
      [nextKey]: parentRef,
      ...doc.outputs,
    };
  }
  if (!hasParentOut) return doc.outputs;
  const hasTerminalOut = entries.some(([, ref]) => ref.node === terminalNodeIdx);
  if (!hasTerminalOut) return doc.outputs;
  const filtered = entries.filter(([, ref]) => ref.node !== parentRef.node);
  return filtered.length > 0 ? Object.fromEntries(filtered) : doc.outputs;
}

function applyMirrorEditToDoc(doc: StudioDoc, editIndex: number, values: Values): StudioDoc {
  const span = findMirrorHistorySpan(doc.nodes, editIndex);
  if (!span) return doc;
  const nextPlane = resolveMirrorPlaneKey(values.plane);
  const rawAt = Number(values.at ?? 0);
  const nextAt = Number.isFinite(rawAt) ? rawAt : 0;
  const rawResult = String(values.result ?? 'combined');
  const nextResult: MirrorResultMode =
    rawResult === 'separate' ? 'separate' : rawResult === 'reflected' ? 'reflected' : 'combined';
  const keepOriginal = nextResult === 'combined';

  if (span.kind === 'group3' && span.preIdx !== null && span.postIdx !== null) {
    const preNode = doc.nodes[span.preIdx];
    const parentRef = preNode?.kind === 'translate' ? preNode.parent : { node: Math.max(0, span.preIdx - 1), side: 'solid' as const };
    const nextNodes = doc.nodes.map((node, idx): ModelNode => {
      if (idx === span.preIdx && node.kind === 'translate') {
        return { ...node, offset: mirrorShiftVector(nextPlane, -nextAt) };
      }
      if (idx === span.mirrorIdx && node.kind === 'mirror') {
        if (!keepOriginal) return { ...node, plane: nextPlane, keep: false as const };
        const copy = { ...node, plane: nextPlane };
        delete copy.keep;
        return copy;
      }
      if (idx === span.postIdx && node.kind === 'translate') {
        return {
          ...node,
          offset: mirrorShiftVector(nextPlane, nextAt),
          made: {
            command: 'mirror',
            values: { plane: nextPlane, at: nextAt, ...(nextResult === 'separate' ? { result: 'separate' } : {}) },
            nodes: 3,
          },
        };
      }
      return node;
    });
    const nextOutputs = ensureSeparateBodyOutputs(doc, parentRef, span.postIdx, nextResult === 'separate');
    return { ...doc, nodes: nextNodes, outputs: nextOutputs };
  }

  const mirrorNode = doc.nodes[span.mirrorIdx];
  if (!mirrorNode || mirrorNode.kind !== 'mirror') return doc;
  const parentRef = mirrorNode.parent;
  const nextPlaneDef = customPlaneFor(nextPlane, nextAt);
  const nextNodes = doc.nodes.map((node, idx): ModelNode => {
    if (idx !== span.mirrorIdx || node.kind !== 'mirror') return node;
    const baseNode = {
      ...node,
      plane: nextPlaneDef,
      made: {
        command: 'mirror',
        values: { plane: nextPlane, at: nextAt, ...(nextResult === 'separate' ? { result: 'separate' } : {}) },
        nodes: 1,
      },
    };
    if (!keepOriginal) {
      return { ...baseNode, keep: false as const };
    }
    const copy = { ...baseNode };
    delete copy.keep;
    return copy;
  });
  const nextOutputs = ensureSeparateBodyOutputs(doc, parentRef, span.mirrorIdx, nextResult === 'separate');
  return { ...doc, nodes: nextNodes, outputs: nextOutputs };
}

/**
 * Creates a dedicated Mirror Feature Editor command for ANY timeline/browser Mirror node
 * (1-node `mirror` or 3-node `translate -> mirror -> translate`, combined/separate/reflected) (#1435, #1521).
 */
export function createMirrorHistoryEditCommand(doc: StudioDoc, editIndex: number): Command | null {
  const span = findMirrorHistorySpan(doc.nodes, editIndex);
  if (!span) return null;
  const mirrorNode = doc.nodes[span.mirrorIdx];
  if (!mirrorNode || mirrorNode.kind !== 'mirror') return null;

  const initialPlane = resolveMirrorPlaneKey(
    ('made' in mirrorNode ? mirrorNode.made?.values?.plane : undefined)
    ?? (span.postIdx !== null && doc.nodes[span.postIdx]?.kind === 'translate'
      ? (doc.nodes[span.postIdx] as Extract<ModelNode, { kind: 'translate' }>).made?.values?.plane
      : undefined)
    ?? mirrorNode.plane,
  );
  const initialAt = readMirrorAt(doc.nodes, span, initialPlane);
  const initialResult = readMirrorResult(doc, span);
  const locale = loadStudioLocale();

  return {
    id: 'edit',
    label: studioT(locale, 'nodeEditor.editMirror'),
    icon: 'cad-mirror',
    group: 'modify',
    available: (ctx: Ctx) =>
      findMirrorHistorySpan(ctx.doc.nodes, editIndex) !== null
        ? { ok: true }
        : { ok: false, reason: 'Open the current Mirror in History again.' },
    defaults: (): Values => ({
      plane: initialPlane,
      at: initialAt,
      result: initialResult,
    }),
    fields: (): readonly Field[] => [
      { key: 'plane', label: 'Plane', kind: 'choice', options: [...MIRROR_PLANE_OPTIONS] },
      { key: 'at', label: 'Plane at', kind: 'mm' },
      { key: 'result', label: 'Result', kind: 'choice', options: [...MIRROR_RESULT_OPTIONS] },
    ],
    steps: () => {
      const curLocale = loadStudioLocale();
      return [
        {
          label: studioT(curLocale, 'mirror.edit.fixedPlaneLabel'),
          text: studioT(curLocale, 'mirror.edit.fixedPlaneText'),
          done: true,
        },
      ];
    },
    handles: (ctx: Ctx, values: Values): HandleSpec[] => buildMirrorPlaneHandles(ctx, values),
    build: (ctx: Ctx, values: Values): StudioDoc => applyMirrorEditToDoc(ctx.doc, editIndex, values),
  };
}

/**
 * Enhances `@barocss/cad-model`'s `mirrorHistoryEdit` saved command (#1435, #1521):
 * - Restores the `Result` dropdown (`Original and reflection` / `New body` / `Reflected body only`)
 * - Restores the 3D viewport mirror-plane offset arrow gizmo (`handles`)
 * - Localizes the active edit label and fixed-plane step text for EN/KO parity
 */
export function enhanceMirrorHistoryEditCommand(
  baseCmd: Command | null,
  doc: StudioDoc,
  editIndex: number,
): Command | null {
  if (!baseCmd || baseCmd.label !== 'Edit Mirror') return baseCmd;

  const span = findMirrorHistorySpan(doc.nodes, editIndex);
  const initialResult = span ? readMirrorResult(doc, span) : 'combined';
  const locale = loadStudioLocale();

  return {
    ...baseCmd,
    label: studioT(locale, 'nodeEditor.editMirror'),
    defaults: (ctx: Ctx): Values => ({
      ...(baseCmd.defaults?.(ctx) ?? {}),
      result: initialResult,
    }),
    fields: (ctx: Ctx, values: Values): readonly Field[] => {
      const baseFields = baseCmd.fields ? [...baseCmd.fields(ctx, values)] : [];
      if (baseFields.some(f => f.key === 'result')) return baseFields;
      return [
        ...baseFields,
        {
          key: 'result',
          label: 'Result',
          kind: 'choice',
          options: [...MIRROR_RESULT_OPTIONS],
        },
      ];
    },
    steps: () => {
      const curLocale = loadStudioLocale();
      return [
        {
          label: studioT(curLocale, 'mirror.edit.fixedPlaneLabel'),
          text: studioT(curLocale, 'mirror.edit.fixedPlaneText'),
          done: true,
        },
      ];
    },
    handles: (ctx: Ctx, values: Values): HandleSpec[] => buildMirrorPlaneHandles(ctx, values),
    build: (ctx: Ctx, values: Values): StudioDoc => {
      if (String(values.result ?? 'combined') === 'separate') {
        return applyMirrorEditToDoc(ctx.doc, editIndex, values);
      }
      if (!baseCmd.build) return applyMirrorEditToDoc(ctx.doc, editIndex, values);
      const { result, ...planeValues } = values;
      const built = baseCmd.build(ctx, planeValues);
      const keepOriginal = result !== 'reflected';
      const targetSpan = findMirrorHistorySpan(built.nodes, editIndex);
      if (!targetSpan) return built;
      const mirrorNode = built.nodes[targetSpan.mirrorIdx];
      if (!mirrorNode || mirrorNode.kind !== 'mirror') return built;
      const curKeep = mirrorNode.keep !== false;
      if (curKeep === keepOriginal) return built;
      const nextNodes = built.nodes.map((node, idx) => {
        if (idx !== targetSpan.mirrorIdx || node.kind !== 'mirror') return node;
        if (!keepOriginal) return { ...node, keep: false as const };
        const copy = { ...node };
        delete copy.keep;
        return copy;
      });
      return { ...built, nodes: nextNodes };
    },
  };
}
