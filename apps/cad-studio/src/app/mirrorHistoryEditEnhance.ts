import type { Command, Ctx, Field, HandleSpec, Values } from '@barocss/cad-model/app';
import { prefixDoc, usesOf, type BodyRef, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { duplicateBody } from '@barocss/cad-model/chat/features';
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

export const MIRROR_RESULT_OPTIONS = [
  { value: 'combined', label: 'Original and reflection' },
  { value: 'separate', label: 'Separate bodies' },
  { value: 'reflected', label: 'Reflected body only' },
] as const;

export const MIRROR_PLANE_OPTIONS = [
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

function remapNodeIndexRefs(value: unknown, fromIdx: number, delta: number): unknown {
  if (delta === 0 || value === null || value === undefined || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => remapNodeIndexRefs(item, fromIdx, delta));
  const rec = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if ((k === 'node' || k === 'sketch' || k === 'path') && typeof v === 'number' && Number.isInteger(v) && v >= fromIdx) {
      out[k] = v + delta;
    } else if (k === 'sections' && Array.isArray(v)) {
      out[k] = v.map(item => (typeof item === 'number' && Number.isInteger(item) && item >= fromIdx ? item + delta : remapNodeIndexRefs(item, fromIdx, delta)));
    } else {
      out[k] = remapNodeIndexRefs(v, fromIdx, delta);
    }
  }
  return out;
}

function spliceMirrorRange(
  doc: StudioDoc,
  start: number,
  oldCount: number,
  replacementNodes: readonly ModelNode[],
  extraOutputs?: StudioDoc['outputs'],
): StudioDoc {
  const oldEnd = start + oldCount - 1;
  const delta = replacementNodes.length - oldCount;
  const newEnd = start + replacementNodes.length - 1;
  const prefix = doc.nodes.slice(0, start);
  const suffix = doc.nodes.slice(oldEnd + 1).map(n => remapNodeIndexRefs(n, oldEnd, delta) as ModelNode);
  const nextNodes = [...prefix, ...replacementNodes, ...suffix];

  const nextOutputs: Record<string, BodyRef> = {};
  for (const [key, ref] of Object.entries(doc.outputs)) {
    if (ref.node < start) {
      nextOutputs[key] = ref;
    } else if (ref.node === oldEnd) {
      nextOutputs[key] = { ...ref, node: newEnd };
    } else if (ref.node > oldEnd) {
      nextOutputs[key] = { ...ref, node: ref.node + delta };
    }
  }
  if (extraOutputs) {
    for (const [key, ref] of Object.entries(extraOutputs)) {
      const alreadyPresent = Object.values(nextOutputs).some(existing => existing.node === ref.node && existing.side === ref.side);
      if (!alreadyPresent) {
        let outKey = key;
        let n = 2;
        while (outKey in nextOutputs) outKey = `${key}_${n++}`;
        nextOutputs[outKey] = ref;
      }
    }
  }
  return { ...doc, nodes: nextNodes, outputs: nextOutputs };
}

function findSeparateMirrorSourceRef(doc: StudioDoc, dupStart: number, mirrorNode: Extract<ModelNode, { kind: 'mirror' }>): BodyRef | null {
  const madeVals = 'made' in mirrorNode ? mirrorNode.made?.values : undefined;
  const explicitSource = madeVals && typeof madeVals === 'object' ? Number((madeVals as Record<string, unknown>).sourceNode) : NaN;
  if (Number.isInteger(explicitSource) && explicitSource >= 0 && explicitSource < dupStart) {
    return { node: explicitSource, side: mirrorNode.parent.side };
  }
  const consumed = new Set<number>();
  for (let i = 0; i < dupStart; i++) {
    for (const u of usesOf(doc.nodes[i]!, doc.nodes)) consumed.add(u);
  }
  const dupParentKind = doc.nodes[mirrorNode.parent.node]?.kind;
  let fallback: number | null = null;
  for (let i = dupStart - 1; i >= 0; i--) {
    const n = doc.nodes[i];
    if (!n || n.suppressed || consumed.has(i)) continue;
    if (n.kind === 'sketch' || n.kind === 'driven-sketch' || n.kind === 'skeleton') continue;
    if (dupParentKind && n.kind === dupParentKind) return { node: i, side: mirrorNode.parent.side };
    if (fallback === null) fallback = i;
  }
  return fallback !== null ? { node: fallback, side: mirrorNode.parent.side } : null;
}

export function applyMirrorEditToDoc(doc: StudioDoc, editIndex: number, values: Values): StudioDoc {
  const span = findMirrorHistorySpan(doc.nodes, editIndex);
  if (!span) return doc;
  const nextPlane = resolveMirrorPlaneKey(values.plane);
  const rawAt = Number(values.at ?? 0);
  const nextAt = Number.isFinite(rawAt) ? rawAt : 0;
  const rawResult = String(values.result ?? 'combined');
  const nextResult: MirrorResultMode =
    rawResult === 'separate' ? 'separate' : rawResult === 'reflected' ? 'reflected' : 'combined';
  const keepOriginal = nextResult === 'combined';
  const curResult = readMirrorResult(doc, span);

  const mirrorNode = doc.nodes[span.mirrorIdx];
  if (!mirrorNode || mirrorNode.kind !== 'mirror') return doc;

  // Case 1: Currently a separate-body mirror (duplicated branch ending at span.mirrorIdx).
  if (curResult === 'separate') {
    const made = 'made' in mirrorNode ? mirrorNode.made : undefined;
    const dupCount = typeof made?.nodes === 'number' && made.nodes >= 1 ? made.nodes : 1;
    const dupStart = span.mirrorIdx - dupCount + 1;
    const existingSourceNode = made?.values && typeof made.values === 'object'
      ? (made.values as Record<string, unknown>).sourceNode
      : undefined;

    if (nextResult === 'separate') {
      const nextNodes = doc.nodes.map((node, idx): ModelNode => {
        if (idx !== span.mirrorIdx || node.kind !== 'mirror') return node;
        return {
          ...node,
          plane: customPlaneFor(nextPlane, nextAt),
          keep: false as const,
          made: {
            command: 'mirror',
            values: {
              plane: nextPlane,
              at: nextAt,
              result: 'separate',
              ...(typeof existingSourceNode === 'number' ? { sourceNode: existingSourceNode } : {}),
            },
            nodes: dupCount,
          },
        };
      });
      return { ...doc, nodes: nextNodes };
    }

    // Switching FROM separate TO combined or reflected: collapse duplicated branch back into a 1-node mirror on the original body.
    const sourceRef = dupStart >= 0 ? findSeparateMirrorSourceRef(doc, dupStart, mirrorNode) : null;
    if (sourceRef && dupCount >= 2 && dupStart >= 0) {
      const collapsedMirror: ModelNode = {
        ...mirrorNode,
        parent: sourceRef,
        plane: customPlaneFor(nextPlane, nextAt),
        made: {
          command: 'mirror',
          values: { plane: nextPlane, at: nextAt },
          nodes: 1,
        },
        ...(keepOriginal ? {} : { keep: false as const }),
      };
      if (keepOriginal && 'keep' in collapsedMirror) {
        delete (collapsedMirror as { keep?: boolean }).keep;
      }
      const spliced = spliceMirrorRange(doc, dupStart, dupCount, [collapsedMirror]);
      // Remove stale output pointing to the now-consumed sourceRef so only the combined/reflected body is output.
      const terminalIdx = dupStart;
      const cleanedOutputs = Object.fromEntries(
        Object.entries(spliced.outputs).filter(([, ref]) => ref.node !== sourceRef.node),
      );
      if (!Object.values(cleanedOutputs).some(ref => ref.node === terminalIdx)) {
        cleanedOutputs[mirrorNode.id ?? `b${terminalIdx}`] = { node: terminalIdx, side: sourceRef.side };
      }
      return { ...spliced, outputs: cleanedOutputs };
    }
  }

  // Case 2: Currently combined or reflected, switching TO separate -> duplicate the original body so BOTH original + mirrored remain live!
  if (nextResult === 'separate') {
    const spanStart = span.kind === 'group3' && span.preIdx !== null ? span.preIdx : span.mirrorIdx;
    const spanEnd = span.kind === 'group3' && span.postIdx !== null ? span.postIdx : span.mirrorIdx;
    const oldCount = spanEnd - spanStart + 1;
    const preNode = span.kind === 'group3' && span.preIdx !== null ? doc.nodes[span.preIdx] : null;
    const parentRef: BodyRef =
      preNode?.kind === 'translate'
        ? preNode.parent
        : mirrorNode.parent;

    const prefix = prefixDoc(doc, spanStart);
    const dup = duplicateBody(prefix, parentRef, copy => ({
      kind: 'mirror',
      parent: copy,
      plane: customPlaneFor(nextPlane, nextAt),
      keep: false,
    })).doc;
    const addedNodes = dup.nodes.slice(spanStart).map((node, i, arr) =>
      i === arr.length - 1
        ? {
            ...node,
            made: {
              command: 'mirror',
              values: { plane: nextPlane, at: nextAt, result: 'separate', sourceNode: parentRef.node },
              nodes: arr.length,
            },
          }
        : node,
    );
    const newTerminalIdx = spanStart + addedNodes.length - 1;
    return spliceMirrorRange(doc, spanStart, oldCount, addedNodes, {
      mirror_orig: parentRef,
      [`b${newTerminalIdx}`]: { node: newTerminalIdx, side: parentRef.side },
    });
  }

  // Case 3: Combined <-> Reflected (1-body result)
  if (span.kind === 'group3' && span.preIdx !== null && span.postIdx !== null) {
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
            values: { plane: nextPlane, at: nextAt },
            nodes: 3,
          },
        };
      }
      return node;
    });
    return { ...doc, nodes: nextNodes };
  }

  const nextPlaneDef = customPlaneFor(nextPlane, nextAt);
  const nextNodes = doc.nodes.map((node, idx): ModelNode => {
    if (idx !== span.mirrorIdx || node.kind !== 'mirror') return node;
    const baseNode = {
      ...node,
      plane: nextPlaneDef,
      made: {
        command: 'mirror',
        values: { plane: nextPlane, at: nextAt },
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
  return { ...doc, nodes: nextNodes };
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
      const curSpan = findMirrorHistorySpan(ctx.doc.nodes, editIndex);
      const curMode = curSpan ? readMirrorResult(ctx.doc, curSpan) : 'combined';
      if (String(values.result ?? 'combined') === 'separate' || curMode === 'separate') {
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
