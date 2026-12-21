/**
 * SOMA-Style Viewport Click / Selection / Measurement → AI Chat Handoff (`barocss/cad#3382`).
 *
 * Pure, immutable context chip model, deterministic deduplication, and compact
 * LLM prompt serialization for 3D selection, live measurement, and clicked surface points.
 */
import { bodyName, measureItem, type Selection, type measureBetween, type MeasurePick } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayEdge, DisplayFace, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import type { MeasureTarget } from '../app/measureTargets';
import type { SpatialPin } from '../app/spatialPins';
import { resolvePrimaryMeasuredDistance } from '../viewport/measureOverlayModel';

export const MAX_CHAT_ATTACHMENTS = 12;

export const CHAT_ATTACHMENT_KINDS = Object.freeze(['selection', 'measurement', 'point'] as const);
export type ChatAttachmentKind = (typeof CHAT_ATTACHMENT_KINDS)[number];

export type SelectionEntityKind = 'body' | 'face' | 'edge' | 'vertex';

export interface SelectionChatAttachment {
  readonly id: string;
  readonly kind: 'selection';
  readonly entityKind: SelectionEntityKind;
  readonly entityName: string;
  readonly bodyName?: string;
  readonly surfaceKind?: string;
  readonly edgeKind?: string;
  readonly dimensionsLabel?: string;
  readonly centroid?: readonly [number, number, number];
  readonly label: string;
  readonly detail: string;
}

export type MeasurementAttachmentKind =
  | 'distance'
  | 'angle'
  | 'radius'
  | 'diameter'
  | 'clearance'
  | 'length'
  | 'area';

export interface MeasurementChatAttachment {
  readonly id: string;
  readonly kind: 'measurement';
  readonly measureKind: MeasurementAttachmentKind;
  readonly value: number;
  readonly unit: 'mm' | 'deg' | 'mm2';
  readonly delta?: readonly [number, number, number];
  readonly normalDistance?: number;
  readonly angleDeg?: number;
  readonly entities: readonly string[];
  readonly approximate?: boolean;
  readonly label: string;
  readonly detail: string;
}

export interface PointChatAttachment {
  readonly id: string;
  readonly kind: 'point';
  readonly point: readonly [number, number, number];
  readonly normal?: readonly [number, number, number];
  readonly entityKind?: SelectionEntityKind;
  readonly entityName?: string;
  readonly bodyName?: string;
  readonly pinIndex?: number;
  readonly label: string;
  readonly detail: string;
}

export type ChatContextAttachment =
  | SelectionChatAttachment
  | MeasurementChatAttachment
  | PointChatAttachment;

export interface ChatMessageAttachmentBadge {
  readonly id: string;
  readonly kind: ChatAttachmentKind;
  readonly label: string;
  readonly detail: string;
}

function roundNum(value: number, digits = 2): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function fmtNum(value: number, digits = 2): string {
  const rounded = roundNum(value, digits);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits).replace(/\.?0+$/, '');
}

function fmtVec3(v: readonly [number, number, number], digits = 2): string {
  return `${fmtNum(v[0], digits)}, ${fmtNum(v[1], digits)}, ${fmtNum(v[2], digits)}`;
}

function canonicalFaceName(face: DisplayFace): string {
  return face.nativePlaneName ?? face.name.split('+')[0] ?? face.id;
}

function describeFaceSurface(face: DisplayFace): string {
  if (face.exact?.kind === 'plane' || face.kind === 'plane') return 'planar';
  if (face.exact?.kind === 'cylinder') return 'cylindrical';
  if (face.freeform?.length) return 'freeform';
  if (face.revolutionAxis) return 'conical/revolved';
  if (face.radius !== undefined) return 'cylindrical';
  return 'curved';
}

function describeFaceDimensions(face: DisplayFace): string | undefined {
  const radius = face.exact?.kind === 'cylinder' ? face.exact.r : face.radius;
  if (face.nativeBoreDiameter !== undefined && face.nativeBoreDiameter > 0) {
    return `Ø${fmtNum(face.nativeBoreDiameter, 2)} mm`;
  }
  if (radius !== undefined && radius > 0) {
    return `R=${fmtNum(radius, 2)} mm`;
  }
  const area = face.nativeArea ?? face.area;
  if (Number.isFinite(area) && area > 0) {
    return `${fmtNum(area, 1)} mm²`;
  }
  return undefined;
}

function describeEdgeKind(edge: DisplayEdge): string {
  if (edge.nativeCircle) return 'circle/arc';
  if (edge.straight) return 'line';
  return 'curve';
}

function describeEdgeDimensions(edge: DisplayEdge): string | undefined {
  if (edge.nativeCircle && edge.nativeCircle.radius > 0) {
    return `R=${fmtNum(edge.nativeCircle.radius, 2)} mm`;
  }
  const length = edge.nativeLength ?? Math.hypot(
    edge.b[0] - edge.a[0],
    edge.b[1] - edge.a[1],
    edge.b[2] - edge.a[2],
  );
  if (Number.isFinite(length) && length > 0) {
    return `L=${fmtNum(length, 2)} mm`;
  }
  return undefined;
}

function describeBodyBounds(mesh: DisplayMesh): string | undefined {
  const { min, max } = mesh.bounds;
  const dx = max[0] - min[0];
  const dy = max[1] - min[1];
  const dz = max[2] - min[2];
  if (![dx, dy, dz].every(v => Number.isFinite(v) && v >= 0)) return undefined;
  return `${fmtNum(dx, 1)}×${fmtNum(dy, 1)}×${fmtNum(dz, 1)} mm`;
}

/** Builds structured `selection` attachments from the active 3D viewport selection. */
export function buildSelectionAttachments(
  selection: Selection,
  doc: StudioDoc,
  bodies: readonly BodyResult[],
): readonly SelectionChatAttachment[] {
  const out: SelectionChatAttachment[] = [];

  for (const facePick of selection.faces) {
    const body = bodies[facePick.body];
    const face = body?.mesh.faces[facePick.face];
    if (!body || !face) continue;
    const entityName = canonicalFaceName(face);
    const resolvedBodyName = bodyName(doc, body);
    const surfaceKind = describeFaceSurface(face);
    const dimensionsLabel = describeFaceDimensions(face);
    const meta = [surfaceKind, dimensionsLabel].filter(Boolean).join(', ');
    const label = meta ? `Face: ${entityName} (${meta})` : `Face: ${entityName}`;
    const centroid: readonly [number, number, number] = [
      roundNum(face.centroid[0]),
      roundNum(face.centroid[1]),
      roundNum(face.centroid[2]),
    ];
    const detail = [
      `Face ${entityName} on ${resolvedBodyName}`,
      meta ? `Geometry: ${meta}` : null,
      `Centroid: (${fmtVec3(centroid)}) mm`,
      `Normal: (${fmtVec3(face.normal, 3)})`,
    ].filter(Boolean).join(' · ');
    out.push(Object.freeze({
      id: `selection:face:${entityName}`,
      kind: 'selection' as const,
      entityKind: 'face' as const,
      entityName,
      bodyName: resolvedBodyName,
      surfaceKind,
      ...(dimensionsLabel ? { dimensionsLabel } : {}),
      centroid,
      label,
      detail,
    }));
  }

  for (const edgePick of selection.edges) {
    const body = bodies[edgePick.body];
    const edge = body?.mesh.edges[edgePick.edge];
    if (!body || !edge) continue;
    const entityName = edge.names[0] ?? `e${edge.index}`;
    const resolvedBodyName = bodyName(doc, body);
    const edgeKind = describeEdgeKind(edge);
    const dimensionsLabel = describeEdgeDimensions(edge);
    const meta = [dimensionsLabel ?? edgeKind].filter(Boolean).join(', ');
    const midpoint: readonly [number, number, number] = [
      roundNum((edge.a[0] + edge.b[0]) / 2),
      roundNum((edge.a[1] + edge.b[1]) / 2),
      roundNum((edge.a[2] + edge.b[2]) / 2),
    ];
    const label = meta ? `Edge: ${entityName} (${meta})` : `Edge: ${entityName}`;
    const detail = [
      `Edge ${entityName} on ${resolvedBodyName}`,
      `Type: ${edgeKind}`,
      dimensionsLabel ? `Size: ${dimensionsLabel}` : null,
      `Midpoint: (${fmtVec3(midpoint)}) mm`,
    ].filter(Boolean).join(' · ');
    out.push(Object.freeze({
      id: `selection:edge:${entityName}`,
      kind: 'selection' as const,
      entityKind: 'edge' as const,
      entityName,
      bodyName: resolvedBodyName,
      edgeKind,
      ...(dimensionsLabel ? { dimensionsLabel } : {}),
      centroid: midpoint,
      label,
      detail,
    }));
  }

  for (const bodyIndex of selection.bodies) {
    const body = bodies[bodyIndex];
    if (!body) continue;
    const resolvedBodyName = bodyName(doc, body);
    const dimensionsLabel = describeBodyBounds(body.mesh);
    const { min, max } = body.mesh.bounds;
    const centroid: readonly [number, number, number] = [
      roundNum((min[0] + max[0]) / 2),
      roundNum((min[1] + max[1]) / 2),
      roundNum((min[2] + max[2]) / 2),
    ];
    const label = dimensionsLabel
      ? `Body: ${resolvedBodyName} (${dimensionsLabel})`
      : `Body: ${resolvedBodyName}`;
    const detail = [
      `Body ${resolvedBodyName} (${body.key})`,
      dimensionsLabel ? `Bounds: ${dimensionsLabel}` : null,
      `Center: (${fmtVec3(centroid)}) mm`,
      `${body.mesh.faces.length} faces`,
    ].filter(Boolean).join(' · ');
    out.push(Object.freeze({
      id: `selection:body:${body.key}`,
      kind: 'selection' as const,
      entityKind: 'body' as const,
      entityName: body.key,
      bodyName: resolvedBodyName,
      ...(dimensionsLabel ? { dimensionsLabel } : {}),
      centroid,
      label,
      detail,
    }));
  }

  for (const vertex of selection.vertices ?? []) {
    const body = bodies[vertex.body];
    const resolvedBodyName = body ? bodyName(doc, body) : `Body ${vertex.body + 1}`;
    const bodyKey = body?.key ?? `b${vertex.body + 1}`;
    const coords: readonly [number, number, number] = [
      roundNum(vertex.at[0]),
      roundNum(vertex.at[1]),
      roundNum(vertex.at[2]),
    ];
    const entityName = `${bodyKey}@(${fmtVec3(coords)})`;
    out.push(Object.freeze({
      id: `selection:vertex:${entityName}`,
      kind: 'selection' as const,
      entityKind: 'vertex' as const,
      entityName,
      bodyName: resolvedBodyName,
      centroid: coords,
      label: `Vertex: (${fmtVec3(coords)}) mm`,
      detail: `Vertex on ${resolvedBodyName} at (${fmtVec3(coords)}) mm`,
    }));
  }

  return Object.freeze(out.slice(0, MAX_CHAT_ATTACHMENTS));
}

export interface BuildMeasurementAttachmentInput {
  readonly targets: readonly MeasureTarget[];
  readonly items: ReadonlyArray<{ readonly pick: MeasurePick; readonly mesh: DisplayMesh } | null>;
  readonly measured: ReturnType<typeof measureBetween> | null;
  readonly approximateDistance?: boolean;
}

/** Builds a structured `measurement` context attachment from the active Measurement HUD. */
export function buildMeasurementAttachment(
  input: BuildMeasurementAttachmentInput,
): MeasurementChatAttachment | null {
  const { targets, items, measured, approximateDistance } = input;
  const resolvedItems = items.map((item, idx) => {
    if (!item) return null;
    const info = measureItem(item.mesh, item.pick);
    const target = targets[idx];
    const refName = info.label || target?.label || `T${idx + 1}`;
    return { info, refName, target };
  });
  const entityNames = resolvedItems
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .map(entry => entry.refName);

  if (measured) {
    const delta: readonly [number, number, number] = [
      roundNum(measured.b[0] - measured.a[0]),
      roundNum(measured.b[1] - measured.a[1]),
      roundNum(measured.b[2] - measured.a[2]),
    ];
    const primaryValue = roundNum(resolvePrimaryMeasuredDistance(measured).value, 3);
    const pairLabel = entityNames.length >= 2 ? `${entityNames[0]} ↔ ${entityNames[1]}` : entityNames[0] ?? '2 targets';
    const label = `Measure: ${fmtNum(primaryValue, 2)} mm (${pairLabel})`;
    const detailParts = [
      `Distance: ${fmtNum(measured.distance, 3)} mm${approximateDistance ? ' (approx)' : ''}`,
      measured.normalDistance !== undefined ? `Normal: ${fmtNum(measured.normalDistance, 3)} mm` : null,
      measured.angle !== undefined ? `Angle: ${fmtNum(measured.angle, 2)}°` : null,
      `ΔXYZ: (${fmtVec3(delta)}) mm`,
      `Between: ${pairLabel}`,
    ].filter(Boolean);
    return Object.freeze({
      id: `measurement:distance:${pairLabel}:${fmtNum(primaryValue, 3)}`,
      kind: 'measurement' as const,
      measureKind: 'distance' as const,
      value: primaryValue,
      unit: 'mm' as const,
      delta,
      ...(measured.normalDistance !== undefined ? { normalDistance: roundNum(measured.normalDistance, 3) } : {}),
      ...(measured.angle !== undefined ? { angleDeg: roundNum(measured.angle, 2) } : {}),
      entities: Object.freeze([...entityNames]),
      ...(approximateDistance ? { approximate: true } : {}),
      label,
      detail: detailParts.join(' · '),
    });
  }

  const single = resolvedItems[0];
  if (!single) return null;
  if (single.info.radius !== undefined) {
    const val = roundNum(single.info.radius, 3);
    return Object.freeze({
      id: `measurement:radius:${single.refName}:${fmtNum(val, 3)}`,
      kind: 'measurement' as const,
      measureKind: 'radius' as const,
      value: val,
      unit: 'mm' as const,
      entities: Object.freeze([single.refName]),
      label: `Measure: R=${fmtNum(val, 2)} mm (${single.refName})`,
      detail: `Radius: ${fmtNum(val, 3)} mm (Ø${fmtNum(val * 2, 3)} mm) on ${single.refName}`,
    });
  }
  if (single.info.length !== undefined) {
    const val = roundNum(single.info.length, 3);
    return Object.freeze({
      id: `measurement:length:${single.refName}:${fmtNum(val, 3)}`,
      kind: 'measurement' as const,
      measureKind: 'length' as const,
      value: val,
      unit: 'mm' as const,
      entities: Object.freeze([single.refName]),
      label: `Measure: L=${fmtNum(val, 2)} mm (${single.refName})`,
      detail: `Length: ${fmtNum(val, 3)} mm on ${single.refName}`,
    });
  }
  if (single.info.area !== undefined) {
    const val = roundNum(single.info.area, 2);
    return Object.freeze({
      id: `measurement:area:${single.refName}:${fmtNum(val, 2)}`,
      kind: 'measurement' as const,
      measureKind: 'area' as const,
      value: val,
      unit: 'mm2' as const,
      entities: Object.freeze([single.refName]),
      label: `Measure: ${fmtNum(val, 2)} mm² (${single.refName})`,
      detail: `Area: ${fmtNum(val, 2)} mm² on ${single.refName}`,
    });
  }
  return null;
}

export interface BuildPointAttachmentInput {
  readonly point: Vec3;
  readonly normal?: Vec3;
  readonly entityKind?: SelectionEntityKind;
  readonly entityName?: string;
  readonly bodyName?: string;
  readonly pinIndex?: number;
}

/** Builds a structured 3D surface `point` context attachment. */
export function buildPointAttachment(input: BuildPointAttachmentInput): PointChatAttachment {
  const pt: readonly [number, number, number] = [
    roundNum(input.point[0]),
    roundNum(input.point[1]),
    roundNum(input.point[2]),
  ];
  const normal: readonly [number, number, number] | undefined = input.normal
    ? [roundNum(input.normal[0], 3), roundNum(input.normal[1], 3), roundNum(input.normal[2], 3)]
    : undefined;
  const targetSuffix = input.entityName ? ` · ${input.entityName}` : '';
  const pinPrefix = input.pinIndex !== undefined ? `#${input.pinIndex} ` : '';
  const label = `${pinPrefix}Point: (${fmtVec3(pt)}) mm${targetSuffix}`;
  const detail = [
    `3D point (${fmtVec3(pt)}) mm`,
    input.entityName ? `Target: ${input.entityKind ?? 'entity'} ${input.entityName}` : null,
    input.bodyName ? `Body: ${input.bodyName}` : null,
    normal ? `Normal: (${fmtVec3(normal, 3)})` : null,
  ].filter(Boolean).join(' · ');

  return Object.freeze({
    id: `point:${fmtNum(pt[0])},${fmtNum(pt[1])},${fmtNum(pt[2])}:${input.entityName ?? 'world'}`,
    kind: 'point' as const,
    point: pt,
    ...(normal ? { normal } : {}),
    ...(input.entityKind ? { entityKind: input.entityKind } : {}),
    ...(input.entityName ? { entityName: input.entityName } : {}),
    ...(input.bodyName ? { bodyName: input.bodyName } : {}),
    ...(input.pinIndex !== undefined ? { pinIndex: input.pinIndex } : {}),
    label,
    detail,
  });
}

/** Converts Spatial Pins into unified `point` / `selection` chat context attachments. */
export function buildSpatialPinAttachments(
  pins: readonly SpatialPin[],
): readonly ChatContextAttachment[] {
  const out: ChatContextAttachment[] = [];
  for (const pin of pins) {
    const primary = pin.entities[0];
    if (pin.point) {
      out.push(buildPointAttachment({
        point: pin.point,
        entityKind: primary?.kind,
        entityName: pin.label,
        pinIndex: pin.index,
      }));
    } else if (primary) {
      out.push(Object.freeze({
        id: `selection:${primary.kind}:${primary.name}`,
        kind: 'selection' as const,
        entityKind: primary.kind,
        entityName: primary.name,
        label: `#${pin.index} ${primary.kind[0].toUpperCase()}${primary.kind.slice(1)}: ${pin.label}`,
        detail: `Spatial pin #${pin.index} referencing ${pin.entities.map(e => `${e.kind} ${e.name}`).join(', ')}`,
      }));
    }
  }
  return Object.freeze(out);
}

/** Deterministic upsert of one attachment by canonical `id` (updates metadata in place without duplicating). */
export function upsertChatAttachment(
  list: readonly ChatContextAttachment[],
  incoming: ChatContextAttachment,
): readonly ChatContextAttachment[] {
  const existingIndex = list.findIndex(item => item.id === incoming.id);
  if (existingIndex >= 0) {
    const copy = [...list];
    copy[existingIndex] = incoming;
    return Object.freeze(copy);
  }
  return Object.freeze([...list, incoming].slice(-MAX_CHAT_ATTACHMENTS));
}

/** Deterministic batch upsert preserving order and capping cleanly at `MAX_CHAT_ATTACHMENTS`. */
export function upsertChatAttachments(
  list: readonly ChatContextAttachment[],
  incoming: readonly ChatContextAttachment[],
): readonly ChatContextAttachment[] {
  let next = list;
  for (const item of incoming) {
    next = upsertChatAttachment(next, item);
  }
  return next;
}

/** Removes one attachment by canonical `id`. */
export function removeChatAttachment(
  list: readonly ChatContextAttachment[],
  id: string,
): readonly ChatContextAttachment[] {
  const filtered = list.filter(item => item.id !== id);
  return filtered.length === list.length ? list : Object.freeze(filtered);
}

/** Clears all composer context attachments. */
export function clearChatAttachments(): readonly ChatContextAttachment[] {
  return Object.freeze([]);
}

/** Compact, token-efficient semantic serialization for LLM turns. */
export function formatAttachmentsForPrompt(
  attachments: readonly ChatContextAttachment[],
): string {
  if (!attachments.length) return '';
  const lines = attachments.map(att => {
    if (att.kind === 'selection') {
      const attrs = [
        att.surfaceKind ?? att.edgeKind,
        att.dimensionsLabel,
        att.bodyName && att.entityKind !== 'body' ? `body=${att.bodyName}` : undefined,
        att.centroid ? `at=(${fmtVec3(att.centroid)})mm` : undefined,
      ].filter(Boolean);
      return `- selection ${att.entityKind} ${att.entityName}${attrs.length ? ` [${attrs.join(', ')}]` : ''}`;
    }
    if (att.kind === 'measurement') {
      const unitLabel = att.unit === 'deg' ? '°' : att.unit === 'mm2' ? ' mm²' : ' mm';
      const attrs = [
        att.normalDistance !== undefined ? `normal=${fmtNum(att.normalDistance, 3)}mm` : undefined,
        att.angleDeg !== undefined ? `angle=${fmtNum(att.angleDeg, 2)}°` : undefined,
        att.delta ? `delta=(${fmtVec3(att.delta)})mm` : undefined,
        att.entities.length ? `refs=${att.entities.join(' <-> ')}` : undefined,
        att.approximate ? 'approx' : undefined,
      ].filter(Boolean);
      return `- measurement ${att.measureKind} ${fmtNum(att.value, 3)}${unitLabel}${attrs.length ? ` [${attrs.join(', ')}]` : ''}`;
    }
    const attrs = [
      att.entityName ? `on=${att.entityKind ?? 'entity'}:${att.entityName}` : undefined,
      att.bodyName ? `body=${att.bodyName}` : undefined,
      att.normal ? `n=(${fmtVec3(att.normal, 3)})` : undefined,
      att.pinIndex !== undefined ? `pin=#${att.pinIndex}` : undefined,
    ].filter(Boolean);
    return `- point (${fmtVec3(att.point)})mm${attrs.length ? ` [${attrs.join(', ')}]` : ''}`;
  });
  return `[Viewport Context]\n${lines.join('\n')}`;
}

/** Combines a user prompt with compact structured viewport context when attachments are present. */
export function composePromptWithAttachments(
  userText: string,
  attachments: readonly ChatContextAttachment[],
): string {
  const trimmed = userText.trim();
  const block = formatAttachmentsForPrompt(attachments);
  if (!block) return trimmed;
  if (!trimmed) return block;
  return `${trimmed}\n\n${block}`;
}

/** Projects attachments into lightweight pill badges rendered on sent user message bubbles. */
export function extractAttachmentBadgesForMessage(
  attachments: readonly ChatContextAttachment[],
): readonly ChatMessageAttachmentBadge[] {
  return Object.freeze(attachments.map(att => Object.freeze({
    id: att.id,
    kind: att.kind,
    label: att.label,
    detail: att.detail,
  })));
}
