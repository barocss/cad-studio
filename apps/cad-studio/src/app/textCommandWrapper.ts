import {
  refOf,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import {
  withNode,
  type BodyRef,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  refusal,
  type BodyResult,
  type DisplayFace,
  type Vec3,
} from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { DEFAULT_HUD_TEXT } from './defaultSketchFont';
import { humanizeFaceName } from './humanizeEntityIds';
import {
  EPS,
  RAD2DEG,
  dot3,
  normalizeVec3,
  r1,
  r6,
  resolveHolePlaneFrame,
  type CommandHandle,
  type HolePlaneFrame,
} from './mcadCommands/axisMathHelpers';

export type TextPlacementMode = 'origin' | 'face';
export type TextFaceOperation = 'emboss' | 'engrave' | 'solid';

export interface PickedTextFace {
  readonly bodyIdx: number;
  readonly faceIdx: number;
  readonly body: BodyResult;
  readonly face: DisplayFace;
  readonly frame: HolePlaneFrame;
  readonly key: string;
}

function encodeFaceKey(bodyIdx: number, faceIdx: number): string {
  return `${bodyIdx}:${faceIdx}`;
}

function parseFaceKey(raw: unknown): { bodyIdx: number; faceIdx: number } | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d+):(\d+)$/.exec(raw.trim());
  if (!m) return null;
  return { bodyIdx: Number(m[1]), faceIdx: Number(m[2]) };
}

/**
 * Resolves the planar target face for 3D Text from either an explicit HUD `onPick` face key
 * or the active single-face viewport selection (#2030).
 */
export function resolveTextTargetFace(ctx: Ctx, values?: Values): PickedTextFace | null {
  const tryAt = (bodyIdx: number, faceIdx: number): PickedTextFace | null => {
    const body = ctx.bodies[bodyIdx];
    const face = body?.mesh.faces[faceIdx];
    if (!body || !face || face.kind !== 'plane') return null;
    if (body.topology?.kind === 'sheet') return null;
    const frame = resolveHolePlaneFrame(face);
    if (!frame) return null;
    return {
      bodyIdx,
      faceIdx,
      body,
      face,
      frame,
      key: encodeFaceKey(bodyIdx, faceIdx),
    };
  };

  const fromValue = parseFaceKey(values?.targetFaceKey);
  if (fromValue) {
    const hit = tryAt(fromValue.bodyIdx, fromValue.faceIdx);
    if (hit) return hit;
  }

  const selFace = ctx.selection.faces[0];
  if (selFace) {
    const hit = tryAt(selFace.body, selFace.face);
    if (hit) return hit;
  }
  return null;
}

/**
 * Computes an upright, readable orthonormal frame `(xAxis, yAxis, normal)` matching the exact
 * rotation applied by `orientTextToFaceFrame`, so handles and centering match 3D geometry.
 */
function readableFaceAxes(frame: HolePlaneFrame): { readonly xAxis: Vec3; readonly yAxis: Vec3; readonly normal: Vec3 } {
  const { cardinal, normal } = frame;
  if (cardinal) {
    if (cardinal.axis === 'z' && cardinal.side === 'max') {
      return { xAxis: [1, 0, 0], yAxis: [0, 1, 0], normal: [0, 0, 1] };
    }
    if (cardinal.axis === 'z' && cardinal.side === 'min') {
      return { xAxis: [1, 0, 0], yAxis: [0, -1, 0], normal: [0, 0, -1] };
    }
    if (cardinal.axis === 'y' && cardinal.side === 'min') {
      return { xAxis: [1, 0, 0], yAxis: [0, 0, 1], normal: [0, -1, 0] };
    }
    if (cardinal.axis === 'y' && cardinal.side === 'max') {
      return { xAxis: [-1, 0, 0], yAxis: [0, 0, 1], normal: [0, 1, 0] };
    }
    if (cardinal.axis === 'x' && cardinal.side === 'max') {
      return { xAxis: [0, 1, 0], yAxis: [0, 0, 1], normal: [1, 0, 0] };
    }
    if (cardinal.axis === 'x' && cardinal.side === 'min') {
      return { xAxis: [0, -1, 0], yAxis: [0, 0, 1], normal: [-1, 0, 0] };
    }
  }
  return { xAxis: frame.xAxis, yAxis: frame.yAxis, normal };
}

/**
 * Applies exact analytic rotations mapping the canonical XY text frame (`+Z` extrusion)
 * onto the target planar face's readable frame `(xAxis, yAxis, normal)`.
 */
function orientTextToFaceFrame(
  doc: StudioDoc,
  parent: BodyRef,
  frame: HolePlaneFrame,
): { doc: StudioDoc; top: BodyRef } {
  let curDoc = doc;
  let curRef = parent;
  const push = (node: ModelNode) => {
    curDoc = withNode(curDoc, node);
    curRef = { node: curDoc.nodes.length - 1, side: 'solid' };
  };

  const { cardinal, normal } = frame;
  if (cardinal) {
    if (cardinal.axis === 'z' && cardinal.side === 'max') {
      return { doc: curDoc, top: curRef };
    }
    if (cardinal.axis === 'z' && cardinal.side === 'min') {
      push({ kind: 'rotate', parent: curRef, axis: 'x', angle: 180 });
      return { doc: curDoc, top: curRef };
    }
    if (cardinal.axis === 'y' && cardinal.side === 'min') {
      push({ kind: 'rotate', parent: curRef, axis: 'x', angle: 90 });
      return { doc: curDoc, top: curRef };
    }
    if (cardinal.axis === 'y' && cardinal.side === 'max') {
      push({ kind: 'rotate', parent: curRef, axis: 'x', angle: 90 });
      push({ kind: 'rotate', parent: curRef, axis: 'z', angle: 180 });
      return { doc: curDoc, top: curRef };
    }
    if (cardinal.axis === 'x' && cardinal.side === 'max') {
      push({ kind: 'rotate', parent: curRef, axis: 'x', angle: 90 });
      push({ kind: 'rotate', parent: curRef, axis: 'z', angle: 90 });
      return { doc: curDoc, top: curRef };
    }
    if (cardinal.axis === 'x' && cardinal.side === 'min') {
      push({ kind: 'rotate', parent: curRef, axis: 'x', angle: 90 });
      push({ kind: 'rotate', parent: curRef, axis: 'z', angle: -90 });
      return { doc: curDoc, top: curRef };
    }
  }

  // General oblique planar face: Rz(+90°) then Ry(pitchDeg) then Rz(yawDeg) maps
  // local (+X, +Y, +Z) exactly onto (+frame.xAxis, +frame.yAxis, +frame.normal).
  const n = normalizeVec3(normal) ?? [0, 0, 1];
  const r = Math.hypot(n[0], n[1]);
  const pitchDeg = Math.atan2(r, n[2]) * RAD2DEG;
  const yawDeg = r > EPS ? Math.atan2(n[1], n[0]) * RAD2DEG : 0;
  push({ kind: 'rotate', parent: curRef, axis: 'z', angle: 90 });
  if (Math.abs(pitchDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'y', angle: r6(pitchDeg) });
  }
  if (Math.abs(yawDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'z', angle: r6(yawDeg) });
  }
  return { doc: curDoc, top: curRef };
}

function estimateLocalFaceCenterSpan(picked: PickedTextFace): { spanU: number; spanV: number; centerU: number; centerV: number } {
  const { body, faceIdx, frame } = picked;
  const axes = readableFaceAxes(frame);
  const { positions, faceOfVertex } = body.mesh;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let count = 0;
  for (let i = 0; i < faceOfVertex.length; i++) {
    if (faceOfVertex[i] !== faceIdx) continue;
    const dx = positions[3 * i] - frame.origin[0];
    const dy = positions[3 * i + 1] - frame.origin[1];
    const dz = positions[3 * i + 2] - frame.origin[2];
    const u = dot3([dx, dy, dz], axes.xAxis);
    const v = dot3([dx, dy, dz], axes.yAxis);
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    count++;
  }
  if (count < 3 || !Number.isFinite(minU) || !(maxU > minU) || !(maxV > minV)) {
    return { spanU: 40, spanV: 20, centerU: 0, centerV: 0 };
  }
  return {
    spanU: maxU - minU,
    spanV: maxV - minV,
    centerU: (minU + maxU) * 0.5,
    centerV: (minV + maxV) * 0.5,
  };
}

function formatPickedFaceLabel(ctx: Ctx, picked: PickedTextFace): string {
  if (picked.face.name) {
    return humanizeFaceName(picked.face.name, ctx.doc, { isPlanar: true });
  }
  const c = picked.frame.origin;
  return `Face (${r1(c[0])}, ${r1(c[1])}, ${r1(c[2])})`;
}

/**
 * Wraps the `text` (3D Text) command to add target planar face selection and Emboss / Engrave / Separate Solid
 * placement directly onto any selected top, bottom, side, or oblique planar face (#2030), while keeping
 * `placement: 'origin'` 100% backward-compatible with standalone XY plane 3D text.
 */
export function wrapTextCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const locale = loadStudioLocale();
      const baseFields = base.fields ? [...base.fields(ctx, values)] : [];
      const placementField: Field = {
        key: 'placement',
        label: studioT(locale, 'hud.text.placement'),
        kind: 'choice',
        options: [
          { value: 'origin', label: studioT(locale, 'hud.text.placementOrigin') },
          { value: 'face', label: studioT(locale, 'hud.text.placementFace') },
        ],
      };
      const modeField: Field = {
        key: 'mode',
        label: studioT(locale, 'hud.text.mode'),
        kind: 'choice',
        options: [
          { value: 'emboss', label: studioT(locale, 'hud.text.modeEmboss') },
          { value: 'engrave', label: studioT(locale, 'hud.text.modeEngrave') },
          { value: 'solid', label: studioT(locale, 'hud.text.modeSolid') },
        ],
        when: v => v.placement === 'face',
      };
      const offsetXField: Field = {
        key: 'offsetX',
        label: studioT(locale, 'hud.text.offsetX'),
        kind: 'mm',
        min: -10000,
        max: 10000,
        when: v => v.placement === 'face',
      };
      const offsetYField: Field = {
        key: 'offsetY',
        label: studioT(locale, 'hud.text.offsetY'),
        kind: 'mm',
        min: -10000,
        max: 10000,
        when: v => v.placement === 'face',
      };
      return [placementField, modeField, ...baseFields, offsetXField, offsetYField];
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      const picked = resolveTextTargetFace(ctx);
      return {
        ...baseDefaults,
        placement: picked ? 'face' : 'origin',
        mode: 'emboss',
        offsetX: 0,
        offsetY: 0,
        ...(picked ? { targetFaceKey: picked.key, targetFaceLabel: formatPickedFaceLabel(ctx, picked) } : {}),
      };
    },
    steps(ctx: Ctx, values: Values) {
      if (values.placement !== 'face') return [];
      const locale = loadStudioLocale();
      const picked = resolveTextTargetFace(ctx, values);
      if (!picked) {
        return [{
          label: studioT(locale, 'hud.text.targetFace'),
          text: studioT(locale, 'hud.text.pickPlanarFace'),
          done: false,
        }];
      }
      return [{
        label: studioT(locale, 'hud.text.targetFace'),
        text: typeof values.targetFaceLabel === 'string' && values.targetFaceLabel.trim()
          ? values.targetFaceLabel
          : formatPickedFaceLabel(ctx, picked),
        done: true,
      }];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      if (!hit.face) return null;
      const body = ctx.bodies[hit.face.body];
      const face = body?.mesh.faces[hit.face.face];
      if (!body || !face || face.kind !== 'plane' || body.topology?.kind === 'sheet') {
        return { error: studioT(loadStudioLocale(), 'hud.text.pickPlanarFace') };
      }
      const frame = resolveHolePlaneFrame(face);
      if (!frame) {
        return { error: studioT(loadStudioLocale(), 'hud.text.pickPlanarFace') };
      }
      const picked: PickedTextFace = {
        bodyIdx: hit.face.body,
        faceIdx: hit.face.face,
        body,
        face,
        frame,
        key: encodeFaceKey(hit.face.body, hit.face.face),
      };
      return {
        ...values,
        placement: 'face',
        targetFaceKey: picked.key,
        targetFaceLabel: formatPickedFaceLabel(ctx, picked),
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      if (values.placement !== 'face') {
        return base.handles ? [...base.handles(ctx, values)] : [];
      }
      const picked = resolveTextTargetFace(ctx, values);
      if (!picked) return [];
      const height = Number(values.height ?? 2);
      if (!Number.isFinite(height)) return [];
      const axes = readableFaceAxes(picked.frame);
      const sign = values.mode === 'engrave' ? -1 : 1;
      const ox = Number(values.offsetX ?? 0) || 0;
      const oy = Number(values.offsetY ?? 0) || 0;
      const anchor: Vec3 = [
        picked.frame.origin[0] + axes.xAxis[0] * ox + axes.yAxis[0] * oy + axes.normal[0] * sign * height,
        picked.frame.origin[1] + axes.xAxis[1] * ox + axes.yAxis[1] * oy + axes.normal[1] * sign * height,
        picked.frame.origin[2] + axes.xAxis[2] * ox + axes.yAxis[2] * oy + axes.normal[2] * sign * height,
      ];
      return [{
        key: 'height',
        at: anchor,
        dir: [axes.normal[0] * sign, axes.normal[1] * sign, axes.normal[2] * sign],
        min: 0.1,
        max: 10000,
        step: 0.5,
      }];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const placement: TextPlacementMode = values.placement === 'face' ? 'face' : 'origin';
      const forwardBaseValues: Values = {
        text: values.text,
        font: values.font,
        size: values.size,
        height: values.height,
        tolerance: values.tolerance,
        tracking: values.tracking,
      };
      if (placement !== 'face') {
        return base.build!(ctx, forwardBaseValues);
      }

      const picked = resolveTextTargetFace(ctx, values);
      if (!picked) {
        throw refusal('TEXT_RELIEF_PICK', studioT(loadStudioLocale(), 'hud.text.pickFaceRequired'));
      }

      const mode: TextFaceOperation =
        values.mode === 'engrave'
          ? 'engrave'
          : values.mode === 'solid'
            ? 'solid'
            : 'emboss';
      const height = Number(values.height);
      if (!Number.isFinite(height) || height <= 0) {
        throw refusal('VALUE', 'Height must be a positive number.');
      }
      const size = Number(values.size);
      if (!Number.isFinite(size) || size <= 0) {
        throw refusal('VALUE', 'Em size must be a positive number.');
      }
      const offsetX = Number(values.offsetX ?? 0);
      const offsetY = Number(values.offsetY ?? 0);
      if (!Number.isFinite(offsetX) || !Number.isFinite(offsetY)) {
        throw refusal('VALUE', 'Offset X and Offset Y must be finite numbers.');
      }

      // Add a tiny embed depth for boolean join/cut so the text solid never grazes the target plane coplanarly.
      const embed = mode === 'solid' ? 0 : Math.min(0.05, Math.max(0.01, height * 0.1));
      const textBuildHeight = r6(height + embed);
      let doc = base.build!(ctx, { ...forwardBaseValues, height: textBuildHeight });
      let textRef: BodyRef = { node: doc.nodes.length - 1, side: 'solid' };

      const textStr = typeof values.text === 'string' && values.text.length > 0 ? values.text : DEFAULT_HUD_TEXT;
      const tracking = Number(values.tracking ?? 0) || 0;
      const faceSpan = estimateLocalFaceCenterSpan(picked);
      const rawEstWidth = textStr.length * size * 0.56 + Math.max(0, textStr.length - 1) * tracking;
      const estWidth = Math.min(Math.max(size * 0.5, rawEstWidth), Math.max(size, faceSpan.spanU - 1));
      const localShiftX = r6(faceSpan.centerU - estWidth * 0.5 + offsetX);
      const localShiftY = r6(faceSpan.centerV - size * 0.35 + offsetY);
      const localShiftZ = mode === 'engrave'
        ? r6(-height)
        : mode === 'emboss'
          ? r6(-embed)
          : 0;

      if (Math.abs(localShiftX) > EPS || Math.abs(localShiftY) > EPS || Math.abs(localShiftZ) > EPS) {
        doc = withNode(doc, {
          kind: 'translate',
          parent: textRef,
          offset: [localShiftX, localShiftY, localShiftZ],
        });
        textRef = { node: doc.nodes.length - 1, side: 'solid' };
      }

      const oriented = orientTextToFaceFrame(doc, textRef, picked.frame);
      doc = oriented.doc;
      textRef = oriented.top;

      const ox = r6(picked.frame.origin[0]);
      const oy = r6(picked.frame.origin[1]);
      const oz = r6(picked.frame.origin[2]);
      if (Math.abs(ox) > EPS || Math.abs(oy) > EPS || Math.abs(oz) > EPS) {
        doc = withNode(doc, {
          kind: 'translate',
          parent: textRef,
          offset: [ox, oy, oz],
        });
        textRef = { node: doc.nodes.length - 1, side: 'solid' };
      }

      if (mode === 'emboss') {
        doc = withNode(doc, {
          kind: 'union',
          left: refOf(picked.body),
          right: textRef,
        });
      } else if (mode === 'engrave') {
        doc = withNode(doc, {
          kind: 'difference',
          parent: refOf(picked.body),
          tool: textRef,
        });
      }

      return doc;
    },
  };
}
