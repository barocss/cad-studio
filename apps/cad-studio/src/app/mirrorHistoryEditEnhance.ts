import type { Command, Ctx, Field, HandleSpec, Values } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

const MIRROR_AXIS: Readonly<Record<string, 0 | 1 | 2>> = Object.freeze({
  yz: 0,
  xz: 1,
  xy: 2,
});

function findMirrorNodeIndex(doc: StudioDoc, editIndex: number): number | null {
  const cur = doc.nodes[editIndex];
  if (cur?.kind === 'mirror') return editIndex;
  const end = doc.nodes.length - 1;
  for (let i = Math.max(0, end - 2); i <= end; i++) {
    if (doc.nodes[i]?.kind === 'mirror') return i;
  }
  return null;
}

/**
 * Enhances `@barocss/cad-model`'s `mirrorHistoryEdit` saved command (#1435):
 * - Restores the `Result` dropdown (`Original and reflection` vs `Reflected body only`)
 * - Restores the 3D viewport mirror-plane offset arrow gizmo (`handles`)
 * - Localizes the active edit label and fixed-plane step text for EN/KO parity
 */
export function enhanceMirrorHistoryEditCommand(
  baseCmd: Command | null,
  doc: StudioDoc,
  editIndex: number,
): Command | null {
  if (!baseCmd || baseCmd.label !== 'Edit Mirror') return baseCmd;

  const mirrorNodeIdx = findMirrorNodeIndex(doc, editIndex);
  const initialMirrorNode = mirrorNodeIdx !== null ? doc.nodes[mirrorNodeIdx] : undefined;
  const initialResult =
    initialMirrorNode?.kind === 'mirror' && initialMirrorNode.keep === false
      ? 'reflected'
      : 'combined';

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
          options: [
            { value: 'combined', label: 'Original and reflection' },
            { value: 'reflected', label: 'Reflected body only' },
          ],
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
    handles: (ctx: Ctx, values: Values): HandleSpec[] => {
      const axisIdx = MIRROR_AXIS[String(values.plane ?? 'yz')];
      if (axisIdx === undefined) return [];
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
    },
    build: (ctx: Ctx, values: Values): StudioDoc => {
      if (!baseCmd.build) return ctx.doc;
      const { result, ...planeValues } = values;
      const built = baseCmd.build(ctx, planeValues);
      const keepOriginal = result !== 'reflected';
      const targetIdx = findMirrorNodeIndex(built, editIndex);
      if (targetIdx === null) return built;
      const mirrorNode = built.nodes[targetIdx];
      if (!mirrorNode || mirrorNode.kind !== 'mirror') return built;
      const curKeep = mirrorNode.keep !== false;
      if (curKeep === keepOriginal) return built;
      const nextNodes = built.nodes.map((node, idx) => {
        if (idx !== targetIdx || node.kind !== 'mirror') return node;
        if (!keepOriginal) return { ...node, keep: false as const };
        const copy = { ...node };
        delete copy.keep;
        return copy;
      });
      return { ...built, nodes: nextNodes };
    },
  };
}
