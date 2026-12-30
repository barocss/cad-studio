/**
 * Starter sample shop catalogs & zero-dead-end domain launch helpers (#1947).
 *
 * Every starter row is explicitly flagged `estimate: true` with its reference standard
 * so documents stay honest and never claim vendor-certified dimensions without user review.
 * Loading happens only on an explicit user click (in the Library panel or a prerequisite notice).
 */
import { extrudeProfile, type Command, type Ctx, type Selection } from '@barocss/cad-model/app';
import { usesOf, type StudioDoc } from '@barocss/cad-model/doc';
import { resolveBodyWideEdgeSelection } from './bodySharpEdges';
import { resolveSolidPlanarFaceForCardGuide } from './solidCardGuideCommand';
import { probeClass1ParametricInverse } from './directEditInverseBridge';
import { resolveStudioGeneralizedDeleteFaceTargets } from './directFaceRevolve';
import { isOpenPathSketchNode, isUnexplodedTextSketchNode } from '../sketch/openPathSweepBridge';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import {
  resolvePrereqForCommandAvailability,
  type PrereqCode,
  type StructuredPrereq,
} from './commandPrereq';
import { editBearingRows } from '@barocss/cad-model/engine';
import { editConnectorRows } from '@barocss/cad-model/engine';
import { editDriveRows } from '@barocss/cad-model/engine';
import { editORingRows } from '@barocss/cad-model/engine';
import { editRingRows } from '@barocss/cad-model/engine';
import sizesSample from '@barocss/cad-model/samples/rows/fastener-sizes.json';
import mountsSample from '@barocss/cad-model/samples/rows/mounts.json';
import { loadShopFile, sampleFile } from './sizesFile';

export type StarterCatalogKind =
  | 'fastener-sizes'
  | 'mounts'
  | 'bearings'
  | 'orings'
  | 'drives'
  | 'connectors'
  | 'rings';

export const STARTER_BEARING_ROWS = [
  { id: '608', designation: '608', bore: 8, outside: 22, width: 7, chamfer: 0.3, daMin: 10, daMax: 12, raMax: 0.3, estimate: true },
  { id: '6000', designation: '6000', bore: 10, outside: 26, width: 8, chamfer: 0.3, daMin: 12, daMax: 13, raMax: 0.3, estimate: true },
  { id: '6001', designation: '6001', bore: 12, outside: 28, width: 8, chamfer: 0.3, daMin: 14, daMax: 15.5, raMax: 0.3, estimate: true },
  { id: '6002', designation: '6002', bore: 15, outside: 32, width: 9, chamfer: 0.3, daMin: 17, daMax: 19, raMax: 0.3, estimate: true },
  { id: '6003', designation: '6003', bore: 17, outside: 35, width: 10, chamfer: 0.3, daMin: 19, daMax: 21, raMax: 0.3, estimate: true },
  { id: '6204', designation: '6204', bore: 20, outside: 47, width: 14, chamfer: 1.0, daMin: 25, daMax: 26.5, raMax: 1.0, estimate: true },
  { id: '6205', designation: '6205', bore: 25, outside: 52, width: 15, chamfer: 1.0, daMin: 30, daMax: 32, raMax: 1.0, estimate: true },
] as const;

export const STARTER_ORING_ROWS = [
  { id: '012', dash: 'AS568-012', insideDiameter: 9.25, crossSection: 1.78, estimate: true },
  { id: '112', dash: 'AS568-112', insideDiameter: 12.37, crossSection: 2.62, estimate: true },
  { id: '214', dash: 'AS568-214', insideDiameter: 24.99, crossSection: 3.53, estimate: true },
] as const;

export const STARTER_DRIVE_ROWS = [
  { kind: 'chain', id: 'ansi-40', pitch: 12.7, rollerDiameter: 8.51, innerWidth: 7.75, plateHeight: 11.8, estimate: true },
  { kind: 'v-belt', id: 'spz', angle: 34, datumWidth: 8.5, aboveDatum: 2.0, belowDatum: 9.0, spacing: 12, edge: 8, thickness: 8, estimate: true },
  { kind: 'flat-belt', id: 'flat-40', width: 40, thickness: 3, estimate: true },
  {
    kind: 'timing-belt',
    id: 'gt2-2m',
    pitch: 2.0,
    pitchLineOffset: 0.254,
    groove: [[-0.65, 0], [-0.45, 0.55], [0, 0.76], [0.45, 0.55], [0.65, 0]],
    thickness: 1.38,
    estimate: true,
  },
  {
    kind: 'timing-belt',
    id: 'htd-5m',
    pitch: 5.0,
    pitchLineOffset: 0.57,
    groove: [[-1.55, 0], [-1.15, 1.45], [0, 2.06], [1.15, 1.45], [1.55, 0]],
    thickness: 3.8,
    estimate: true,
  },
  { kind: 'coupling', id: 'jaw-40', type: 'jaw coupling', bore: [12, 16], outside: 36, length: 44, estimate: true },
] as const;

export const STARTER_CONNECTOR_ROWS = [
  {
    id: 'usb-c',
    name: 'USB-C receptacle',
    opening: { shape: 'stadium', width: 8.34, height: 2.56, depth: 6.2 },
    body: { shape: 'stadium', width: 8.25, height: 2.4, length: 6.51 },
    keepOut: { margin: 1, depth: 15 },
    estimate: true,
  },
  {
    id: 'rj45',
    name: 'RJ45 modular jack',
    opening: { shape: 'rect', width: 16.2, height: 13.8, depth: 16.0 },
    body: { shape: 'rect', width: 15.8, height: 13.4, length: 16.5 },
    keepOut: { margin: 1.5, depth: 20 },
    estimate: true,
  },
] as const;

export const STARTER_RING_ROWS = [
  { id: 'din471-12', designation: 'DIN 471-12', shaftDiameter: 12, grooveDiameter: 11.5, grooveWidth: 1.1, estimate: true },
  { id: 'din471-20', designation: 'DIN 471-20', shaftDiameter: 20, grooveDiameter: 19.0, grooveWidth: 1.3, estimate: true },
  { id: 'din471-25', designation: 'DIN 471-25', shaftDiameter: 25, grooveDiameter: 23.9, grooveWidth: 1.3, estimate: true },
] as const;

export const STARTER_CATALOG_LABELS: Readonly<Record<StarterCatalogKind, string>> = {
  'fastener-sizes': 'sample fastener sizes',
  mounts: 'sample mounts',
  bearings: 'sample bearings',
  orings: 'sample O-rings',
  drives: 'sample drives',
  connectors: 'sample connectors',
  rings: 'sample retaining rings',
};

export const STARTER_CATALOG_LABELS_KO: Readonly<Record<StarterCatalogKind, string>> = {
  'fastener-sizes': '샘플 파스너 규격',
  mounts: '샘플 마운트',
  bearings: '샘플 베어링',
  orings: '샘플 O-링',
  drives: '샘플 구동부',
  connectors: '샘플 커넥터',
  rings: '샘플 리테이닝 링',
};

/** Return localized starter catalog display label for prerequisite actions (#695). */
export function localizedStarterCatalogLabel(
  kind: StarterCatalogKind,
  locale: StudioLocale = loadStudioLocale(),
): string {
  return studioT(locale, `prereq.catalog.${kind}`);
}

export function loadStarterCatalogKind(
  doc: StudioDoc,
  kind: StarterCatalogKind,
): { doc: StudioDoc } | { error: string } {
  switch (kind) {
    case 'fastener-sizes':
      return loadShopFile(doc, 'fastener-sizes', sampleFile('fastener-sizes'), JSON.stringify(sizesSample));
    case 'mounts':
      return loadShopFile(doc, 'mounts', sampleFile('mounts'), JSON.stringify(mountsSample));
    case 'bearings':
      return editBearingRows(doc, [...STARTER_BEARING_ROWS]);
    case 'orings':
      return editORingRows(doc, [...STARTER_ORING_ROWS]);
    case 'drives':
      return editDriveRows(doc, [...STARTER_DRIVE_ROWS]);
    case 'connectors':
      return editConnectorRows(doc, [...STARTER_CONNECTOR_ROWS]);
    case 'rings':
      return editRingRows(doc, [...STARTER_RING_ROWS]);
  }
}

export function missingStarterCatalogKinds(doc: StudioDoc): StarterCatalogKind[] {
  const missing: StarterCatalogKind[] = [];
  if (!(doc.fastenerSizes?.rows?.length)) missing.push('fastener-sizes');
  if (!(doc.mounts?.rows?.length)) missing.push('mounts');
  if (!(doc.bearings?.rows?.length)) missing.push('bearings');
  if (!(doc.orings?.rows?.length)) missing.push('orings');
  if (!(doc.drives?.rows?.length)) missing.push('drives');
  if (!(doc.connectors?.rows?.length)) missing.push('connectors');
  if (!(doc.rings?.rows?.length)) missing.push('rings');
  return missing;
}

export function loadAllStarterCatalogs(doc: StudioDoc): { doc: StudioDoc; loaded: StarterCatalogKind[] } | { error: string } {
  let next = doc;
  const loaded: StarterCatalogKind[] = [];
  for (const kind of missingStarterCatalogKinds(doc)) {
    const res = loadStarterCatalogKind(next, kind);
    if ('error' in res) return res;
    next = res.doc;
    loaded.push(kind);
  }
  return { doc: next, loaded };
}

/** Map a catalog-gated modeling command ID to the starter catalog it requires. */
export function catalogKindForCommand(commandId: string): StarterCatalogKind | null {
  switch (commandId) {
    case 'fastener': return 'fastener-sizes';
    case 'mount': return 'mounts';
    case 'bearing': return 'bearings';
    case 'oring-gland': return 'orings';
    case 'connector': return 'connectors';
    case 'pulley':
    case 'sprocket':
    case 'coupling':
    case 'belt-drive':
      return 'drives';
    case 'retaining-ring': return 'rings';
    default: return null;
  }
}

export interface DomainStarterAction {
  readonly commandId: string;
  readonly label: string;
}

export type StudioCommandAvailability =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly code?: string; readonly prereq?: StructuredPrereq };

const MOUNT_ROWS_REQUIRED: StudioCommandAvailability = {
  ok: false as const,
  code: 'LIBRARY_MOUNT',
  prereq: { code: 'LIBRARY_MOUNT' },
  reason: 'Load your mount rows first (Library panel, MOUNTS): none is built in.',
};
const STARTER_SHEET_PROFILE: DomainStarterAction = { commandId: 'sheet-profile', label: 'Create Sheet profile' };
const STARTER_SHEET_PROFILE_KO: DomainStarterAction = { commandId: 'sheet-profile', label: '시트 프로파일 생성' };
const STARTER_SUBD_BOX: DomainStarterAction = { commandId: 'subd-box', label: 'Create SubD box' };
const STARTER_SUBD_BOX_KO: DomainStarterAction = { commandId: 'subd-box', label: 'SubD 박스 생성' };
const STARTER_HOLLOW: DomainStarterAction = { commandId: 'hollow', label: 'Hollow part' };
const STARTER_HOLLOW_KO: DomainStarterAction = { commandId: 'hollow', label: '셸(속비우기) 적용' };
const STARTER_FRAME: DomainStarterAction = { commandId: 'frame', label: 'Create Frame' };
const STARTER_FRAME_KO: DomainStarterAction = { commandId: 'frame', label: '프레임 생성' };
const STARTER_SHAFT: DomainStarterAction = { commandId: 'shaft', label: 'Create Shaft' };
const STARTER_SHAFT_KO: DomainStarterAction = { commandId: 'shaft', label: '샤프트 생성' };

function targetSketchForSheetPlate(ctx: Ctx) {
  const { nodes } = ctx.doc;
  const sel = ctx.selection.sketches;
  if (sel?.length === 1) {
    const node = nodes[sel[0]];
    return node?.kind === 'sketch' && !node.suppressed ? node : null;
  }
  if (sel && sel.length > 1) return null;
  const used = new Set<number>();
  for (const node of nodes) {
    if (node.suppressed) continue;
    for (const ref of usesOf(node, nodes)) used.add(ref);
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node?.kind === 'sketch' && !node.suppressed && !used.has(i)) return node;
  }
  return null;
}

/**
 * Guards `extrude` against silently falling back to an unrelated earlier sketch when the user
 * explicitly has solid body selection (`bodies.length > 0`, `faces.length === 0`, `sketches.length === 0`).
 * Instead triggers Command-First pick mode so the user can pick the exact planar face or sketch.
 */
export function isBodySelectedExtrudeGuard(cmdId: string, selection: Selection): boolean {
  return (
    cmdId === 'extrude'
    && selection.bodies.length > 0
    && selection.faces.length === 0
    && (selection.sketches?.length ?? 0) === 0
  );
}

function isMultiRegionSketchNode(node: ReturnType<typeof targetSketchForSheetPlate>): boolean {
  if (!node || node.kind !== 'sketch') return false;
  return Array.isArray(node.regions) && node.regions.length > 0;
}

function attachStructuredPrereq(
  cmdId: string,
  avail: ReturnType<Command['available']>,
  ctx: Ctx,
): StudioCommandAvailability {
  if (avail.ok) return avail;
  const prereq = resolvePrereqForCommandAvailability(cmdId, avail, ctx);
  return prereq ? { ...avail, prereq } : avail;
}

/** Studio-level command availability, adding library gating for Mount, open-path & multi-region guards for Sheet plate (#473, #622), body-selected Extrude stale-sketch guard, and direct standalone entry for Sweep/Pipe (#153). */
export function studioCommandAvailability(cmd: Command, ctx: Ctx): StudioCommandAvailability {
  if (isBodySelectedExtrudeGuard(cmd.id, ctx.selection)) {
    return {
      ok: false,
      code: 'EXTRUDE_PICK_FACE_OR_SKETCH',
      prereq: { code: 'EXTRUDE_PICK_FACE_OR_SKETCH' },
      reason: studioT(loadStudioLocale(), 'prereq.extrudePickFaceOrSketch'),
    };
  }
  if (cmd.id === 'extrude' || cmd.id === 'revolve') {
    const profile = extrudeProfile(ctx);
    if (profile && isUnexplodedTextSketchNode(profile.node)) {
      return { ok: true };
    }
  }
  if (cmd.id === 'mount' && !(ctx.doc.mounts?.rows?.length)) {
    return MOUNT_ROWS_REQUIRED;
  }
  if (cmd.id === 'sheet-plate') {
    const targetSketch = targetSketchForSheetPlate(ctx);
    if (targetSketch && isOpenPathSketchNode(targetSketch)) {
      return {
        ok: false,
        code: 'SHEET_PLATE_CLOSED_PROFILE',
        prereq: { code: 'SHEET_PLATE_CLOSED_PROFILE' },
        reason: studioT(loadStudioLocale(), 'prereq.sheetPlateClosedProfile'),
      };
    }
    if (targetSketch && isMultiRegionSketchNode(targetSketch)) {
      return {
        ok: false,
        code: 'SHEET_PLATE_SINGLE_REGION',
        prereq: { code: 'SHEET_PLATE_SINGLE_REGION' },
        reason: studioT(loadStudioLocale(), 'prereq.sheetPlateSingleRegion'),
      };
    }
  }
  if (cmd.id === 'surface-patch' && ctx.selection.edges.length === 0 && ctx.selection.faces.length > 0) {
    // Selecting an existing open/sheet face (instead of boundary edges of a hole/loop) fails in the kernel (#480, #676).
    const hasUnsuitableFace = ctx.selection.faces.some(f => {
      const body = ctx.bodies[f.body];
      if (!body) return true;
      if (body.topology?.kind === 'sheet') return true;
      const face = body.mesh.faces[f.face];
      return face?.kind !== 'plane';
    });
    if (hasUnsuitableFace) {
      return {
        ok: false,
        code: 'SURFACE_PATCH_SHEET_FACE',
        prereq: { code: 'SURFACE_PATCH_SHEET_FACE' },
        reason: studioT(loadStudioLocale(), 'prereq.surfacePatchSheetFace'),
      };
    }
  }
  if (cmd.id === 'sweep-curve' || cmd.id === 'pipe') {
    return { ok: true };
  }
  if (cmd.id === 'surface-loft') {
    const sketchCount = ctx.doc.nodes.filter(n => n.kind === 'sketch' && !n.suppressed).length;
    if (sketchCount >= 2) return { ok: true };
  }
  if ((cmd.id === 'fillet' || cmd.id === 'chamfer') && resolveBodyWideEdgeSelection(ctx)) {
    return { ok: true };
  }
  // #1832: Match Fillet's command-first launch availability so clicking Chamfer right after Fillet
  // (or Undo/Redo with empty selection) immediately opens `Active Edit: Chamfer` for interactive edge picking.
  if (cmd.id === 'chamfer' && ctx.bodies.some(b => b.family !== 'faceted' && !b.band && b.role !== 'infill')) {
    return { ok: true };
  }
  if (cmd.id === 'offset-face' && probeClass1ParametricInverse(ctx)) {
    return { ok: true };
  }
  if (cmd.id === 'delete-face' && resolveStudioGeneralizedDeleteFaceTargets(ctx)) {
    return { ok: true };
  }
  if (cmd.id === 'replace-face' && ctx.selection.faces.length === 2) {
    const [f0, f1] = ctx.selection.faces;
    const try0 = cmd.available({ ...ctx, selection: { faces: [f0], edges: [], bodies: [] } });
    if (try0.ok) return { ok: true };
    const try1 = cmd.available({ ...ctx, selection: { faces: [f1], edges: [], bodies: [] } });
    if (try1.ok) return { ok: true };
  }
  if (cmd.id === 'sheet-card-guide') {
    const native = cmd.available(ctx);
    if (native.ok) return native;
    if (resolveSolidPlanarFaceForCardGuide(ctx)) return { ok: true };
    return {
      ok: false,
      code: 'SHEET_CARD_GUIDE_FACE',
      prereq: { code: 'SHEET_CARD_GUIDE_FACE' },
      reason: studioT(loadStudioLocale(), 'prereq.reason.cardGuidePlanarFace'),
    };
  }
  if (cmd.id === 'sheet-bend') {
    const native = cmd.available(ctx);
    if (!native.ok) {
      const nativePrereq = resolvePrereqForCommandAvailability(cmd.id, native, ctx);
      if (nativePrereq?.code === 'SHEET_STRAIGHT_EDGE') {
        return {
          ok: false,
          code: 'SHEET_BEND_LINE_EDGE',
          prereq: { code: 'SHEET_BEND_LINE_EDGE' },
          reason: studioT(loadStudioLocale(), 'prereq.reason.sheetBendLineEdge'),
        };
      }
      return attachStructuredPrereq(cmd.id, native, ctx);
    }
    return native;
  }
  return attachStructuredPrereq(cmd.id, cmd.available(ctx), ctx);
}

function hasActiveFrameNode(doc?: StudioDoc): boolean {
  return Boolean(doc?.nodes.some(n => (n.kind === 'frame' || n.kind === 'frame-member') && !n.suppressed));
}

function hasActiveSheetMetalNode(doc?: StudioDoc): boolean {
  if (!doc?.nodes?.length) return false;
  return doc.nodes.some(node => {
    if (node.suppressed) return false;
    const madeCmd = (node as { made?: { command?: string } }).made?.command;
    return node.kind.startsWith('sheet-') || Boolean(madeCmd?.startsWith('sheet-'));
  });
}

const SHEET_STARTER_CODES: ReadonlySet<PrereqCode> = new Set([
  'SHEET_STRAIGHT_EDGE',
  'SHEET_BEND_LINE_EDGE',
  'SHEET_BEND_FACE',
  'SHEET_FACE',
  'SHEET_FACE_AND_PATH',
  'SHEET_EDGES',
  'SHEET_BODY',
  'SHEET_CREATE_FIRST',
  'SHEET_UNFOLD_3D',
  'SHEET_FLAT_PATTERN',
]);

const FRAME_STARTER_CODES: ReadonlySet<PrereqCode> = new Set([
  'FRAME_GUSSET_TWO_MEMBERS',
  'FRAME_END_CAP_MEMBER',
  'FRAME_WELD_BEAD_TARGET',
  'FRAME_WELD_BEAD_END_CAP',
  'FRAME_TWO_MEMBERS',
  'FRAME_MEMBER',
]);

const HOLLOW_STARTER_CODES: ReadonlySet<PrereqCode> = new Set([
  'MESH_HOLLOW_FIRST',
  'MESH_HOLLOW_FOR_PRINTING_FIRST',
]);

const SHAFT_STARTER_CODES: ReadonlySet<PrereqCode> = new Set([
  'SHAFT_CREATE_FIRST',
  'SHAFT_SELECT_COMMAND',
]);

/** Map a blocked cross-domain command to a 1-click starter command that creates its required base body. */
export function starterCommandForPrereq(
  commandId: string,
  rawReason: string,
  doc?: StudioDoc,
  locale: StudioLocale = loadStudioLocale(),
  prereq?: StructuredPrereq,
): DomainStarterAction | null {
  const code = prereq?.code;
  const lower = rawReason.toLowerCase();
  if (
    (commandId === 'sheet-flange' || commandId === 'sheet-bend' || commandId === 'sheet-hem' || commandId === 'sheet-jog' || commandId === 'sheet-path-flange' || commandId === 'sheet-gusset' || commandId === 'sheet-corner-relief'
      || commandId === 'sheet-bead' || commandId === 'sheet-louver' || commandId === 'sheet-dimple' || commandId === 'sheet-perforate' || commandId === 'sheet-flat-pattern')
    && ((code && SHEET_STARTER_CODES.has(code)) || /\bsheet\b/.test(lower) || /판금|시트/.test(rawReason))
    && !hasActiveSheetMetalNode(doc)
  ) {
    return { commandId: 'sheet-profile', label: studioT(locale, 'prereq.starter.sheetProfile') };
  }
  if (commandId === 'subd-edit' && (code === 'SUBD_CREATE_FIRST' || /\bsubd\b/.test(lower))) {
    return { commandId: 'subd-box', label: studioT(locale, 'prereq.starter.subdBox') };
  }
  if (commandId === 'lattice' && ((code && HOLLOW_STARTER_CODES.has(code)) || /\bhollow\b/.test(lower) || /셸|속비우기/.test(rawReason))) {
    return { commandId: 'hollow', label: studioT(locale, 'prereq.starter.hollow') };
  }
  if (
    (commandId === 'gusset' || commandId === 'end-cap' || commandId === 'weld-bead')
    && ((code && FRAME_STARTER_CODES.has(code)) || /\bframe\b/.test(lower) || /프레임/.test(rawReason))
    && !hasActiveFrameNode(doc)
  ) {
    return { commandId: 'frame', label: studioT(locale, 'prereq.starter.frame') };
  }
  if (
    (commandId === 'key' || commandId === 'retaining-ring' || commandId === 'pin')
    && ((code && SHAFT_STARTER_CODES.has(code)) || (/\bshaft\b/.test(lower) || /샤프트/.test(rawReason)))
    && code !== 'SHAFT_NO_KEYSEAT'
    && code !== 'SHAFT_NO_RING_GROOVE'
    && code !== 'SHAFT_NO_CROSS_HOLE'
    && !/\bhas no\b/.test(lower)
    && !(doc?.nodes.some(n => n.kind === 'shaft' && !n.suppressed))
  ) {
    return { commandId: 'shaft', label: studioT(locale, 'prereq.starter.shaft') };
  }
  return null;
}
