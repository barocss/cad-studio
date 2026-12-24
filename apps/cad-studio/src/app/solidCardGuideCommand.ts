/**
 * Solid / Shelled Enclosure Card Guide support (#1501).
 *
 * Allows `sheet-card-guide` ("Card Guide" / "카드 가이드") to start and build
 * twin parallel raised PCB guide rails directly on planar faces of regular solid
 * or shelled enclosures, while delegating sheet-metal faces to the native
 * `@barocss/cad-model` `sheet-card-guide` command.
 */
import { refOf, type Command, type Ctx, type Values } from '@barocss/cad-model/app';
import { withNode, type StudioDoc } from '@barocss/cad-model/doc';

type V3 = readonly [number, number, number];

function dot3(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: V3, b: V3): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function norm3(a: V3): V3 {
  const m = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / m, a[1] / m, a[2] / m];
}

function solidFaceUVBasis(normal: V3): { uAxis: V3; vAxis: V3; nAxis: V3 } {
  const nAxis = norm3(normal);
  const ref: V3 = Math.abs(nAxis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const uAxis = norm3(cross3(ref, nAxis));
  const vAxis = norm3(cross3(nAxis, uAxis));
  return { uAxis, vAxis, nAxis };
}

export interface SolidPlanarFacePick {
  readonly body: Ctx['bodies'][number];
  readonly face: Ctx['bodies'][number]['mesh']['faces'][number];
  readonly faceName: string;
}

/**
 * Returns the selected planar face on a solid body when exactly 1 planar face is selected.
 */
export function resolveSolidPlanarFaceForCardGuide(ctx: Ctx): SolidPlanarFacePick | null {
  if (ctx.selection.faces.length !== 1) return null;
  const sel = ctx.selection.faces[0];
  const body = ctx.bodies[sel.body];
  const face = body?.mesh?.faces[sel.face];
  if (!body || !face || face.kind !== 'plane') return null;
  if (body.topology?.kind === 'sheet') return null;
  return { body, face, faceName: face.name };
}

function buildSolidCardGuideDoc(ctx: Ctx, v: Values): StudioDoc {
  const pick = resolveSolidPlanarFaceForCardGuide(ctx);
  if (!pick) {
    throw new Error('Pick a planar face of a solid or sheet-metal body.');
  }
  const length = Number(v.length ?? 36);
  const slotWidth = Number(v.slotWidth ?? 2.2);
  const railHeight = Number(v.railHeight ?? 5);
  const railWidth = Number(v.railWidth ?? 3.5);
  const angleDeg = Number(v.angle ?? 0);
  const u = Number(v.u ?? 0);
  const vv = Number(v.v ?? 0);
  if (!(length > 0 && slotWidth > 0 && railHeight > 0 && railWidth > 0)) {
    throw new Error('Give positive card guide length, slot width, rail height, and rail width.');
  }
  const { uAxis, vAxis, nAxis } = solidFaceUVBasis(pick.face.normal);
  const planeDist = dot3(pick.face.centroid, nAxis);
  const rad = (angleDeg * Math.PI) / 180;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  const rotU: V3 = [
    uAxis[0] * cs + vAxis[0] * sn,
    uAxis[1] * cs + vAxis[1] * sn,
    uAxis[2] * cs + vAxis[2] * sn,
  ];
  const origin: [number, number, number] = [
    u * uAxis[0] + vv * vAxis[0] + planeDist * nAxis[0],
    u * uAxis[1] + vv * vAxis[1] + planeDist * nAxis[1],
    u * uAxis[2] + vv * vAxis[2] + planeDist * nAxis[2],
  ];
  const plane = {
    origin,
    normal: [nAxis[0], nAxis[1], nAxis[2]] as [number, number, number],
    xAxis: [rotU[0], rotU[1], rotU[2]] as [number, number, number],
  };

  const halfLen = length / 2;
  const halfSlot = slotWidth / 2;
  const parentRef = refOf(pick.body);

  let next = ctx.doc;
  const s1Idx = next.nodes.length;
  next = withNode(next, {
    kind: 'sketch',
    profile: 'rectangle',
    plane,
    min: [-halfLen, halfSlot],
    max: [halfLen, halfSlot + railWidth],
  });
  const e1Idx = next.nodes.length;
  next = withNode(next, {
    kind: 'extrude',
    sketch: s1Idx,
    height: railHeight,
  });
  const u1Idx = next.nodes.length;
  next = withNode(next, {
    kind: 'union',
    left: parentRef,
    right: { node: e1Idx, side: 'solid' },
  });

  const s2Idx = next.nodes.length;
  next = withNode(next, {
    kind: 'sketch',
    profile: 'rectangle',
    plane,
    min: [-halfLen, -(halfSlot + railWidth)],
    max: [halfLen, -halfSlot],
  });
  const e2Idx = next.nodes.length;
  next = withNode(next, {
    kind: 'extrude',
    sketch: s2Idx,
    height: railHeight,
  });
  next = withNode(next, {
    kind: 'union',
    left: { node: u1Idx, side: 'solid' },
    right: { node: e2Idx, side: 'solid' },
  });

  return next;
}

/**
 * Wraps the native `sheet-card-guide` command so it transparently supports
 * planar faces of regular solid / shelled enclosures in addition to sheet-metal faces.
 */
export function wrapCardGuideCommandForSolid(baseCmd: Command): Command {
  if (baseCmd.id !== 'sheet-card-guide') return baseCmd;
  return {
    ...baseCmd,
    available: (ctx) => {
      const native = baseCmd.available(ctx);
      if (native.ok) return native;
      if (resolveSolidPlanarFaceForCardGuide(ctx)) return { ok: true };
      return {
        ok: false,
        reason: 'Pick a planar face on a solid enclosure or sheet-metal body.',
      };
    },
    defaults: (ctx) => {
      if (baseCmd.available(ctx).ok && baseCmd.defaults) {
        return baseCmd.defaults(ctx);
      }
      const p = resolveSolidPlanarFaceForCardGuide(ctx);
      if (!p) return baseCmd.defaults ? baseCmd.defaults(ctx) : {};
      const { uAxis, vAxis } = solidFaceUVBasis(p.face.normal);
      const pt = ctx.pick ?? p.face.centroid;
      const u = Math.round(dot3(pt, uAxis) * 2) / 2;
      const v = Math.round(dot3(pt, vAxis) * 2) / 2;
      return {
        style: 'lanced',
        length: 36,
        slotWidth: 2.2,
        railHeight: 5,
        railWidth: 3.5,
        leadIn: 4,
        angle: 0,
        u,
        v,
      };
    },
    steps: (ctx, v) => {
      if (baseCmd.available(ctx).ok && baseCmd.steps) {
        return baseCmd.steps(ctx, v);
      }
      const p = resolveSolidPlanarFaceForCardGuide(ctx);
      return [{ label: 'Face', text: p ? p.faceName : 'pick a planar face of a solid or sheet body', done: !!p }];
    },
    build: (ctx, v) => {
      if (baseCmd.available(ctx).ok && baseCmd.build) {
        return baseCmd.build(ctx, v);
      }
      return buildSolidCardGuideDoc(ctx, v);
    },
  };
}
