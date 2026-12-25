import {
  refOf,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import {
  isConstructionPlaneNode,
  withNode,
  type Axis,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  evaluateConstructionPlaneNode,
  refusal,
  type Vec3,
} from '@barocss/cad-model/engine';
import { duplicateBody } from '@barocss/cad-model/chat/features';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import { brepsForDoc } from '../../viewport/constructionPlaneGeometry';
import {
  OK,
  appendArbitraryPlaneReflection,
  classifyCardinalAxis,
  formatVec3Value,
  normalizeVec3,
  oneSelectedBody,
  parseVec3Value,
  r1,
  r2,
  resolveHolePlaneFrame,
  type CommandHandle,
} from './axisMathHelpers';

export interface AssociativeConstructionPlaneOption {
  readonly nodeIndex: number;
  readonly value: string;
  readonly label: string;
  readonly origin: Vec3;
  readonly normal: Vec3;
}

/** Lists all evaluated Construction Planes in `doc` for associative Mirror selection (#1173). */
export function listAssociativeConstructionPlanes(doc: StudioDoc): AssociativeConstructionPlaneOption[] {
  const out: AssociativeConstructionPlaneOption[] = [];
  const brepMap = brepsForDoc(doc);
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!isConstructionPlaneNode(node)) continue;
    let evaluated;
    try {
      evaluated = evaluateConstructionPlaneNode(doc, i, undefined, brepMap);
    } catch {
      continue;
    }
    if (!evaluated) continue;
    const normal = normalizeVec3(evaluated.plane.normal);
    if (!normal) continue;
    const kindLabel = node.kind.replace(/-/g, ' ');
    const title = kindLabel[0].toUpperCase() + kindLabel.slice(1);
    out.push({
      nodeIndex: i,
      value: `planeRef:${i}`,
      label: `${title} #${i + 1}`,
      origin: [evaluated.plane.origin[0], evaluated.plane.origin[1], evaluated.plane.origin[2]],
      normal,
    });
  }
  return out;
}

/**
 * Wraps `mirror` to unlock:
 *   - Associative Construction Plane selection (`planeRef:N` for `plane-at-angle`, `midplane`, `offset-plane`, etc.)
 *   - Oblique / tilted planar face picking via `onPick` (no longer restricted to ±X/±Y/±Z)
 *   - Exact analytic reflection across any arbitrary 3D plane `(origin, normal)`
 */
export function wrapMirrorCommand(base: Command): Command {
  return {
    ...base,
    hint: 'A mirrored copy across a world plane, any flat or tilted face, or an associative Construction Plane',
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      const planes = listAssociativeConstructionPlanes(ctx.doc);
      const hasCustom = Boolean(parseVec3Value(values?.planeNormal));
      return baseFields.map(field => {
        if (field.key === 'plane' && field.kind === 'choice' && field.options) {
          return {
            ...field,
            options: [
              ...field.options,
              ...planes.map(p => ({ value: p.value, label: p.label })),
              ...(hasCustom ? [{ value: 'custom', label: String(values?.planeFace || 'Picked oblique plane') }] : []),
            ],
          };
        }
        if (field.key === 'at') {
          return {
            ...field,
            when: v => {
              const p = String(v.plane ?? 'yz');
              return p === 'yz' || p === 'xz' || p === 'xy';
            },
          };
        }
        return field;
      });
    },
    steps(ctx: Ctx, values: Values) {
      const p = String(values.plane ?? 'yz');
      if (p.startsWith('planeRef:')) {
        const idx = Number(p.slice('planeRef:'.length));
        const match = listAssociativeConstructionPlanes(ctx.doc).find(item => item.nodeIndex === idx);
        return [{
          label: 'Associative plane',
          text: match ? `Linked to ${match.label} — updates with upstream geometry` : `Linked to Construction Plane #${idx + 1}`,
          done: true,
        }];
      }
      if (p === 'custom' && values.planeFace) {
        return [{
          label: 'Associative plane',
          text: `Linked to oblique face ${String(values.planeFace)}`,
          done: true,
        }];
      }
      if (values.planeFace && values.associative === 'face') {
        return [{
          label: 'Associative plane',
          text: `Linked to face ${String(values.planeFace)}`,
          done: true,
        }];
      }
      return base.steps ? base.steps(ctx, values) : [];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      const face = hit.face ? ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face] : undefined;
      if (!face || face.kind !== 'plane') {
        return { error: 'Pick any flat or tilted planar face to set the mirror plane.' };
      }
      const normal = normalizeVec3(face.normal);
      if (!normal) return { error: 'Picked face has an invalid normal.' };
      const cardinal = classifyCardinalAxis(normal);
      const faceName = face.nativePlaneName ?? face.name;
      if (cardinal) {
        const planeMap: Record<Axis, 'yz' | 'xz' | 'xy'> = { x: 'yz', y: 'xz', z: 'xy' };
        const coordIdx = cardinal.axis === 'x' ? 0 : cardinal.axis === 'y' ? 1 : 2;
        const at = face.nativeAxisPlane ? face.nativeAxisPlane.at : r2(face.centroid[coordIdx]);
        return {
          ...values,
          plane: planeMap[cardinal.axis],
          at,
          planeFace: faceName,
          associative: 'face',
        };
      }
      return {
        ...values,
        plane: 'custom',
        planeOrigin: formatVec3Value(face.centroid),
        planeNormal: formatVec3Value(normal),
        planeFace: faceName,
        associative: 'face',
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const p = String(values.plane ?? 'yz');
      if (p === 'yz' || p === 'xz' || p === 'xy') {
        return base.handles ? base.handles(ctx, values) : [];
      }
      return [];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const p = String(values.plane ?? 'yz');
      if (p === 'yz' || p === 'xz' || p === 'xy') {
        if (String(values.result ?? 'combined') === 'separate') {
          const selected = oneSelectedBody(ctx);
          if (!selected) throw refusal('VALUE', 'Select one body to mirror.');
          if (selected.sheet) throw refusal('SHEET_PICK', 'Select a non-sheet body for Separate bodies.');
          const atNum = Number(values.at ?? 0);
          if (!Number.isFinite(atNum)) {
            throw refusal('VALUE', 'Mirror requires an XY, XZ or YZ plane and a finite Plane at coordinate.');
          }
          const axis = p === 'yz' ? 0 : p === 'xz' ? 1 : 2;
          const origin: Vec3 = [0, 0, 0];
          const normal: Vec3 = [0, 0, 0];
          origin[axis] = atNum;
          normal[axis] = 1;
          const startLen = ctx.doc.nodes.length;
          const selectedRef = refOf(selected);
          const dup = duplicateBody(ctx.doc, selectedRef, copy => ({
            kind: 'mirror',
            parent: copy,
            plane: atNum === 0 ? p : { origin, normal },
            keep: false,
          })).doc;
          const addedCount = dup.nodes.length - startLen;
          return {
            ...dup,
            nodes: dup.nodes.map((node, i) =>
              i === dup.nodes.length - 1
                ? {
                    ...node,
                    made: {
                      command: 'mirror',
                      values: { plane: p, at: atNum, result: 'separate', sourceNode: selectedRef.node },
                      nodes: addedCount,
                    },
                  }
                : node,
            ),
          };
        }
        return base.build!(ctx, values);
      }

      let origin: Vec3 | null = null;
      let normal: Vec3 | null = null;
      if (p.startsWith('planeRef:')) {
        const idx = Number(p.slice('planeRef:'.length));
        const evaluated = Number.isInteger(idx) ? evaluateConstructionPlaneNode(ctx.doc, idx, undefined, brepsForDoc(ctx.doc)) : null;
        if (!evaluated) {
          throw refusal('VALUE', `Construction Plane #${idx + 1} could not be resolved.`);
        }
        origin = [evaluated.plane.origin[0], evaluated.plane.origin[1], evaluated.plane.origin[2]];
        normal = normalizeVec3(evaluated.plane.normal);
      } else if (p === 'custom') {
        origin = parseVec3Value(values.planeOrigin);
        normal = parseVec3Value(values.planeNormal);
      }
      if (!origin || !normal) {
        throw refusal('VALUE', 'Select a valid Construction Plane or planar face for Mirror.');
      }

      const cardinal = classifyCardinalAxis(normal);
      if (cardinal && base.build) {
        const planeMap: Record<Axis, 'yz' | 'xz' | 'xy'> = { x: 'yz', y: 'xz', z: 'xy' };
        const coordIdx = cardinal.axis === 'x' ? 0 : cardinal.axis === 'y' ? 1 : 2;
        return base.build(ctx, { ...values, plane: planeMap[cardinal.axis], at: origin[coordIdx] });
      }

      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to mirror.');
      const bodyRef = refOf(selected);
      const result = String(values.result ?? 'combined');

      if (result === 'reflected') {
        return appendArbitraryPlaneReflection(ctx.doc, bodyRef, origin, normal).doc;
      }
      const dup = duplicateBody(ctx.doc, bodyRef, [0, 0, 0]);
      const reflected = appendArbitraryPlaneReflection(dup.doc, { node: dup.top, side: 'solid' }, origin, normal);
      if (result === 'separate') {
        return reflected.doc;
      }
      return withNode(reflected.doc, { kind: 'union', left: bodyRef, right: reflected.top });
    },
  };
}
