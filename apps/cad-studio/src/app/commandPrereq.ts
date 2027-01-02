import type { Ctx, Selection } from '@barocss/cad-model/app';
import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import { translateNoticeText, translatePrereqBadge } from '../i18n/fieldsRibbonI18n';

export type PrereqKind =
  | 'library'
  | 'sketch-or-face'
  | 'sketch'
  | 'loop'
  | 'multi'
  | 'bodies'
  | 'surface'
  | 'edge'
  | 'shaft'
  | 'frame'
  | 'flat-face'
  | 'face'
  | 'body'
  | 'selection';

export type PrereqAction = 'sketch' | 'library' | 'pick';

export type PrereqCode =
  | 'LIBRARY_CATALOG'
  | 'LIBRARY_FASTENER'
  | 'LIBRARY_MOUNT'
  | 'LIBRARY_BEARING'
  | 'LIBRARY_ORING'
  | 'LIBRARY_CHAIN'
  | 'LIBRARY_BELT'
  | 'LIBRARY_COUPLING'
  | 'LIBRARY_CONNECTOR'
  | 'FIT_TABLE_FIRST'
  | 'FIT_CLASS_FACE'
  | 'FIT_PAIR_TWO_FACES'
  | 'FIT_PAIR_NEED_CLASSES'
  | 'FIT_PAIR_OPPOSITE'
  | 'EXTRUDE_PICK_FACE_OR_SKETCH'
  | 'EXTRUDE_FACE_OR_SKETCH'
  | 'REVOLVE_FACE_OR_SKETCH'
  | 'DIRECT_MOVE_EDGE'
  | 'HOLE_FLAT_FACE'
  | 'HOLE_TARGET_FACE'
  | 'HOLE_NOT_FLAT'
  | 'CHAMFER_TARGET'
  | 'FILLET_TARGET'
  | 'FILLET_NEED_SOLID_BODY'
  | 'MOVE_TARGET'
  | 'LOFT_SECTIONS'
  | 'LOFT_PROFILES'
  | 'OFFSET_FACE'
  | 'DRAFT_FACES'
  | 'SPLIT_BODY'
  | 'THREAD_FACE'
  | 'DOME_FACE'
  | 'KNURL_FACE'
  | 'DELETE_FACE'
  | 'REPLACE_FACE'
  | 'PIVOT_FACE'
  | 'TAB_AND_SLOT'
  | 'SHELL_OPEN_FACES'
  | 'PROJECT_CURVE_SOURCE'
  | 'MIRROR_BODY'
  | 'TWO_SOLID_BODIES'
  | 'COMBINE_TWO_BODIES'
  | 'CURVE_PATTERN_BODY'
  | 'PATTERN_ONE_BODY'
  | 'PLANE_ALONG_PATH_SOURCE'
  | 'SOLID_BODY'
  | 'SOLID_FACE_REQUIRED'
  | 'EDGES'
  | 'PLANAR_FACES'
  | 'FEATURE_PATTERN_SOURCE'
  | 'SMOOTH_TURN_SKETCH'
  | 'UNEXPLODED_TEXT_SKETCH'
  | 'UNEXPLODED_TEXT_SKETCH_INDEXED'
  | 'SHEET_PLATE_SKETCH'
  | 'SHEET_PLATE_CLOSED_PROFILE'
  | 'SHEET_PLATE_SINGLE_REGION'
  | 'SHEET_STRAIGHT_EDGE'
  | 'SHEET_BEND_LINE_EDGE'
  | 'SHEET_BEND_FACE'
  | 'SHEET_FACE'
  | 'SHEET_FACE_AND_PATH'
  | 'SHEET_PATH_FLANGE'
  | 'SHEET_EDGES'
  | 'SHEET_BODY'
  | 'SHEET_CREATE_FIRST'
  | 'SHEET_UNFOLD_3D'
  | 'SHEET_FLAT_PATTERN'
  | 'SHEET_CONVERT_FACE'
  | 'SHEET_CARD_GUIDE_FACE'
  | 'SURFACE_PATCH_CLOSED_LOOP'
  | 'SURFACE_PATCH_SHEET_FACE'
  | 'SURFACE_CLOSED_EDGE_LOOP'
  | 'SURFACE_THICKEN'
  | 'SURFACE_EXTEND'
  | 'SURFACE_EXTRUDE_SOURCE'
  | 'SURFACE_TRIM'
  | 'SURFACE_EMBOSS_FACES'
  | 'SURFACE_TWO_OPEN'
  | 'SURFACE_OPEN'
  | 'SURFACE_RULED_EDGES'
  | 'FRAME_BASE_PLATE_FACE'
  | 'FRAME_LUG_FACE'
  | 'FRAME_CLAMP_FACE'
  | 'FRAME_SPLICE_FACE'
  | 'FRAME_MITER_TWO_MEMBERS'
  | 'FRAME_GUSSET_TWO_MEMBERS'
  | 'FRAME_END_CAP_MEMBER'
  | 'FRAME_WELD_BEAD_TARGET'
  | 'FRAME_WELD_BEAD_END_CAP'
  | 'FRAME_TWO_MEMBERS'
  | 'FRAME_MEMBER'
  | 'FRAME_CUT_LIST'
  | 'PLASTIC_MOUNTING_BOSS_FACE'
  | 'PLASTIC_SNAP_FIT_FACE'
  | 'PLASTIC_LIP_GROOVE_FACE'
  | 'PLASTIC_VENT_FACE'
  | 'PLASTIC_PANEL_CUTOUT_FACE'
  | 'PLASTIC_CRUSH_RIB_FACE'
  | 'PLASTIC_SNAP_GROOVE_FACE'
  | 'PLASTIC_KEYHOLE_SLOT_FACE'
  | 'PLASTIC_CAPTIVE_NUT_SLOT_FACE'
  | 'PLASTIC_CABLE_GROMMET_FACE'
  | 'PLASTIC_WEB_FACE'
  | 'PLASTIC_REST_FACE'
  | 'PLASTIC_LIVING_HINGE_FACE'
  | 'PLASTIC_RIB_FACE'
  | 'PLASTIC_RIB_HORIZONTAL_FACE'
  | 'PLASTIC_TEXT_RELIEF_FACE'
  | 'PLASTIC_TEXT_RELIEF_UNIQUE_FACE'
  | 'PLASTIC_CYL_WRAP_FACE'
  | 'PLASTIC_CYL_WRAP_NATIVE_FACE'
  | 'PLASTIC_CYL_WRAP_UNIQUE_FACE'
  | 'SHAFT_CREATE_FIRST'
  | 'SHAFT_SELECT_COMMAND'
  | 'SHAFT_NO_KEYSEAT'
  | 'SHAFT_HUB_BORE'
  | 'SHAFT_NO_RING_GROOVE'
  | 'SHAFT_NO_CROSS_HOLE'
  | 'SUBD_CREATE_FIRST'
  | 'SUBD_ALREADY_SUBD'
  | 'SUBD_SELECT_BREP'
  | 'MESH_BODY'
  | 'MESH_SLICE_BODY'
  | 'MESH_SOLID_TO_MESH'
  | 'MESH_HOLLOW_SOLID_BODY'
  | 'MESH_HOLLOW_FIRST'
  | 'MESH_HOLLOW_FOR_PRINTING_FIRST'
  | 'MESH_PART_HAS_SEVERAL_BODIES'
  | 'MESH_HOLLOW_SELECT_SINGLE'
  | 'SECTION_NEED_BODY'
  | 'ALIGN_TARGET'
  | 'ASSEMBLY_PLACED_PARTS'
  | 'GENERIC_SELECTION';

export interface StructuredPrereq {
  readonly code: PrereqCode;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly fallback?: string;
}

export interface PrereqCodeMeta {
  readonly kind: PrereqKind;
  readonly badge: string;
  readonly pillKey: StudioMessageKey;
  readonly reasonKey: StudioMessageKey;
  readonly action: PrereqAction;
  readonly libraryNounKey?: StudioMessageKey;
  readonly librarySectionKey?: StudioMessageKey;
}

export interface CommandPrereq {
  readonly code?: PrereqCode;
  readonly kind: PrereqKind;
  /** Compact micro-badge shown on dimmed ribbon tiles (e.g., Sk, Face, Edge, 2+, Lib). */
  readonly badge: string;
  /** Structured prerequisite pill shown in tooltips and notices (e.g., "Requires: Edge"). */
  readonly pill: string;
  /** Cleaned human-readable reason (strips internal `[TAG] Command:` prefixes). */
  readonly reason: string;
  /** Actionable click guidance mode when user clicks the dimmed command. */
  readonly action: PrereqAction;
}

const LIB_BASE = {
  kind: 'library' as const,
  badge: 'Lib',
  pillKey: 'prereq.pill.library' as const,
  reasonKey: 'prereq.reason.library' as const,
  action: 'library' as const,
};

/**
 * Exhaustive static prerequisite table: every built-in `PrereqCode` resolves its
 * `kind`, `badge`, `pillKey`, `reasonKey`, and `action` in O(1) without regex parsing.
 */
export const PREREQ_META_BY_CODE: Readonly<Record<PrereqCode, PrereqCodeMeta>> = Object.freeze({
  LIBRARY_CATALOG: { ...LIB_BASE },
  LIBRARY_FASTENER: { ...LIB_BASE, libraryNounKey: 'prereq.noun.fastener', librarySectionKey: 'parts.header.fastenersAndAnchors' },
  LIBRARY_MOUNT: { ...LIB_BASE, libraryNounKey: 'prereq.noun.mount', librarySectionKey: 'parts.header.mountsFlangesCollars' },
  LIBRARY_BEARING: { ...LIB_BASE, libraryNounKey: 'prereq.noun.bearing', librarySectionKey: 'parts.header.bearingsAndPins' },
  LIBRARY_ORING: { ...LIB_BASE, libraryNounKey: 'prereq.noun.oring', librarySectionKey: 'parts.header.orings' },
  LIBRARY_CHAIN: { ...LIB_BASE, libraryNounKey: 'prereq.noun.chain', librarySectionKey: 'parts.header.drives' },
  LIBRARY_BELT: { ...LIB_BASE, libraryNounKey: 'prereq.noun.belt', librarySectionKey: 'parts.header.drives' },
  LIBRARY_COUPLING: { ...LIB_BASE, libraryNounKey: 'prereq.noun.drive', librarySectionKey: 'parts.header.drives' },
  LIBRARY_CONNECTOR: { ...LIB_BASE, libraryNounKey: 'prereq.noun.connector', librarySectionKey: 'parts.header.connectors' },

  FIT_TABLE_FIRST: { kind: 'library', badge: 'Lib', pillKey: 'prereq.pill.library', reasonKey: 'prereq.reason.fitTableFirst', action: 'library' },
  FIT_CLASS_FACE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.fitClassFace', action: 'pick' },
  FIT_PAIR_TWO_FACES: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', reasonKey: 'prereq.reason.fitPairTwoFaces', action: 'pick' },
  FIT_PAIR_NEED_CLASSES: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.fitPairNeedClasses', action: 'pick' },
  FIT_PAIR_OPPOSITE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.fitPairOpposite', action: 'pick' },

  EXTRUDE_PICK_FACE_OR_SKETCH: { kind: 'sketch-or-face', badge: 'Sk/F', pillKey: 'prereq.pill.sketchOrFace', reasonKey: 'prereq.extrudePickFaceOrSketch', action: 'sketch' },
  EXTRUDE_FACE_OR_SKETCH: { kind: 'sketch-or-face', badge: 'Sk/F', pillKey: 'prereq.pill.sketchOrFace', reasonKey: 'prereq.reason.extrudeFaceOrSketch', action: 'sketch' },
  REVOLVE_FACE_OR_SKETCH: { kind: 'sketch-or-face', badge: 'Sk/F', pillKey: 'prereq.pill.sketchOrFace', reasonKey: 'prereq.reason.revolveFaceOrSketch', action: 'sketch' },
  DIRECT_MOVE_EDGE: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.directMoveEdge', action: 'pick' },
  HOLE_FLAT_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.holeFace', action: 'pick' },
  HOLE_TARGET_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.holeTarget', reasonKey: 'prereq.reason.holeFace', action: 'pick' },
  HOLE_NOT_FLAT: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.holeNotFlat', action: 'pick' },
  CHAMFER_TARGET: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.chamferTarget', action: 'pick' },
  FILLET_TARGET: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.filletTarget', action: 'pick' },
  FILLET_NEED_SOLID_BODY: { kind: 'body', badge: 'Solid', pillKey: 'prereq.pill.solidBody', reasonKey: 'solid.filletLaunch.needSolidBody', action: 'pick' },
  MOVE_TARGET: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.moveTarget', action: 'pick' },
  LOFT_SECTIONS: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', reasonKey: 'prereq.reason.loftSections', action: 'pick' },
  LOFT_PROFILES: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', reasonKey: 'prereq.reason.loftProfiles', action: 'pick' },
  OFFSET_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.offsetFace', action: 'pick' },
  DRAFT_FACES: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.draftFaces', action: 'pick' },
  SPLIT_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.splitBody', action: 'pick' },
  THREAD_FACE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.threadFace', action: 'pick' },
  DOME_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.domeFace', action: 'pick' },
  KNURL_FACE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.knurlFace', action: 'pick' },
  DELETE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.deleteFace', action: 'pick' },
  REPLACE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.replaceFace', reasonKey: 'prereq.reason.replaceFace', action: 'pick' },
  PIVOT_FACE: { kind: 'multi', badge: 'F+E', pillKey: 'prereq.pill.faceAndEdge', reasonKey: 'prereq.reason.pivotFace', action: 'pick' },
  TAB_AND_SLOT: { kind: 'multi', badge: 'F+E', pillKey: 'prereq.pill.faceAndEdge', reasonKey: 'prereq.reason.tabAndSlot', action: 'pick' },
  SHELL_OPEN_FACES: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.stepText.shellOpenFaces', action: 'pick' },
  PROJECT_CURVE_SOURCE: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'prereq.reason.projectCurveSource', action: 'sketch' },
  MIRROR_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.mirrorBody', action: 'pick' },
  TWO_SOLID_BODIES: { kind: 'bodies', badge: '2+B', pillKey: 'prereq.pill.bodies2', reasonKey: 'prereq.reason.twoSolidBodies', action: 'pick' },
  COMBINE_TWO_BODIES: { kind: 'bodies', badge: '2+B', pillKey: 'prereq.pill.bodies2', reasonKey: 'combine.err.needTwoBodies', action: 'pick' },
  CURVE_PATTERN_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.curvePatternBody', action: 'pick' },
  PATTERN_ONE_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.patternOneBody', action: 'pick' },
  PLANE_ALONG_PATH_SOURCE: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'prereq.reason.planeAlongPathSource', action: 'sketch' },
  SOLID_BODY: { kind: 'body', badge: 'Solid', pillKey: 'prereq.pill.solidBody', reasonKey: 'prereq.reason.solidBody', action: 'pick' },
  SOLID_FACE_REQUIRED: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.solidFaceRequired', action: 'pick' },
  EDGES: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.edges', action: 'pick' },
  PLANAR_FACES: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.planarFaces', action: 'pick' },
  FEATURE_PATTERN_SOURCE: { kind: 'selection', badge: 'Sel', pillKey: 'prereq.pill.selection', reasonKey: 'prereq.reason.featurePatternSource', action: 'pick' },
  SMOOTH_TURN_SKETCH: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'hud.smoothTurn.prereq', action: 'sketch' },
  UNEXPLODED_TEXT_SKETCH: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'prereq.reason.unexplodedTextSketch', action: 'sketch' },
  UNEXPLODED_TEXT_SKETCH_INDEXED: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'prereq.reason.unexplodedTextSketchIndexed', action: 'sketch' },

  SHEET_PLATE_SKETCH: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'prereq.reason.sheetPlateSketch', action: 'sketch' },
  SHEET_PLATE_CLOSED_PROFILE: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.closedSketch', reasonKey: 'prereq.sheetPlateClosedProfile', action: 'pick' },
  SHEET_PLATE_SINGLE_REGION: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', reasonKey: 'prereq.sheetPlateSingleRegion', action: 'sketch' },
  SHEET_STRAIGHT_EDGE: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.sheetStraightEdge', action: 'pick' },
  SHEET_BEND_LINE_EDGE: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.sheetBendLineEdge', action: 'pick' },
  SHEET_BEND_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.sheetBendFace', action: 'pick' },
  SHEET_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.sheetFace', reasonKey: 'prereq.reason.sheetFace', action: 'pick' },
  SHEET_FACE_AND_PATH: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.sheetFace', reasonKey: 'prereq.reason.sheetFaceAndPath', action: 'pick' },
  SHEET_PATH_FLANGE: { kind: 'edge', badge: 'Ed/Sk', pillKey: 'prereq.pill.edgeOrSketch', reasonKey: 'prereq.reason.sheetPathFlange', action: 'pick' },
  SHEET_EDGES: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.sheetEdges', action: 'pick' },
  SHEET_BODY: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.sheetBody', action: 'pick' },
  SHEET_CREATE_FIRST: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.createSheetFirst', action: 'pick' },
  SHEET_UNFOLD_3D: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.sheetUnfold3D', action: 'pick' },
  SHEET_FLAT_PATTERN: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.sheetFlatPattern', action: 'pick' },
  SHEET_CONVERT_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.sheetFace', reasonKey: 'prereq.reason.convertToSheet', action: 'pick' },
  SHEET_CARD_GUIDE_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.cardGuidePlanarFace', action: 'pick' },

  SURFACE_PATCH_CLOSED_LOOP: { kind: 'loop', badge: 'Loop', pillKey: 'prereq.pill.loop', reasonKey: 'prereq.surfacePatchClosedLoop', action: 'pick' },
  SURFACE_PATCH_SHEET_FACE: { kind: 'loop', badge: 'Loop', pillKey: 'prereq.pill.loop', reasonKey: 'prereq.surfacePatchSheetFace', action: 'pick' },
  SURFACE_CLOSED_EDGE_LOOP: { kind: 'loop', badge: 'Loop', pillKey: 'prereq.pill.loop', reasonKey: 'prereq.reason.closedEdgeLoop', action: 'pick' },
  SURFACE_THICKEN: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.thickenSurface', action: 'pick' },
  SURFACE_EXTEND: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.extendSurfaceTarget', action: 'pick' },
  SURFACE_EXTRUDE_SOURCE: { kind: 'sketch-or-face', badge: 'Sk/F', pillKey: 'prereq.pill.sketchOrFace', reasonKey: 'prereq.reason.surfaceExtrudeSource', action: 'sketch' },
  SURFACE_TRIM: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.trimSurfaceBody', action: 'pick' },
  SURFACE_EMBOSS_FACES: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.surfaceEmbossFaces', action: 'pick' },
  SURFACE_TWO_OPEN: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', reasonKey: 'prereq.reason.twoOpenSurfaces', action: 'pick' },
  SURFACE_OPEN: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', reasonKey: 'prereq.reason.openSurface', action: 'pick' },
  SURFACE_RULED_EDGES: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', reasonKey: 'prereq.reason.ruledSurfaceEdges', action: 'pick' },

  FRAME_BASE_PLATE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.basePlateFace', action: 'pick' },
  FRAME_LUG_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.frameLugFace', action: 'pick' },
  FRAME_CLAMP_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.frameClampFace', action: 'pick' },
  FRAME_SPLICE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.frameSpliceFace', action: 'pick' },
  FRAME_MITER_TWO_MEMBERS: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', reasonKey: 'hud.frameMiter.selectTwoMembers', action: 'pick' },
  FRAME_GUSSET_TWO_MEMBERS: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', reasonKey: 'prereq.reason.gussetTwoMembers', action: 'pick' },
  FRAME_END_CAP_MEMBER: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', reasonKey: 'prereq.reason.endCapMember', action: 'pick' },
  FRAME_WELD_BEAD_TARGET: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', reasonKey: 'prereq.reason.weldBeadTarget', action: 'pick' },
  FRAME_WELD_BEAD_END_CAP: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', reasonKey: 'prereq.reason.weldBeadEndCap', action: 'pick' },
  FRAME_TWO_MEMBERS: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', reasonKey: 'prereq.reason.twoFrameMembers', action: 'pick' },
  FRAME_MEMBER: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', reasonKey: 'prereq.reason.frameMember', action: 'pick' },
  FRAME_CUT_LIST: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', reasonKey: 'prereq.reason.frameCutList', action: 'pick' },

  PLASTIC_MOUNTING_BOSS_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.mountingBossFace', action: 'pick' },
  PLASTIC_SNAP_FIT_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'prereq.reason.snapFitFace', action: 'pick' },
  PLASTIC_LIP_GROOVE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.lipGroove.pickFace', action: 'pick' },
  PLASTIC_VENT_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.vent.pickFace', action: 'pick' },
  PLASTIC_PANEL_CUTOUT_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.panelCutout.pickFace', action: 'pick' },
  PLASTIC_CRUSH_RIB_FACE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'hud.crushRib.pickFace', action: 'pick' },
  PLASTIC_SNAP_GROOVE_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.snapGroove.pickFace', action: 'pick' },
  PLASTIC_KEYHOLE_SLOT_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.keyholeSlot.pickFace', action: 'pick' },
  PLASTIC_CAPTIVE_NUT_SLOT_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.captiveNutSlot.pickFace', action: 'pick' },
  PLASTIC_CABLE_GROMMET_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.cableGrommet.pickFace', action: 'pick' },
  PLASTIC_WEB_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.web.pickFace', action: 'pick' },
  PLASTIC_REST_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.plasticRest.pickFace', action: 'pick' },
  PLASTIC_LIVING_HINGE_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.livingHinge.pickFace', action: 'pick' },
  PLASTIC_RIB_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'prereq.reason.ribFace', action: 'pick' },
  PLASTIC_RIB_HORIZONTAL_FACE: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', reasonKey: 'hud.rib.selectFaceGuide', action: 'pick' },
  PLASTIC_TEXT_RELIEF_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.textRelief.pickFace', action: 'pick' },
  PLASTIC_TEXT_RELIEF_UNIQUE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.textRelief.pickUniqueFace', action: 'pick' },
  PLASTIC_CYL_WRAP_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.cylWrap.pickFace', action: 'pick' },
  PLASTIC_CYL_WRAP_NATIVE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.cylWrap.pickNativeFace', action: 'pick' },
  PLASTIC_CYL_WRAP_UNIQUE_FACE: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', reasonKey: 'hud.cylWrap.pickUniqueFace', action: 'pick' },

  SHAFT_CREATE_FIRST: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.createShaftFirst', action: 'pick' },
  SHAFT_SELECT_COMMAND: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.selectShaftCommand', action: 'pick' },
  SHAFT_NO_KEYSEAT: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.shaftNoKeyseat', action: 'pick' },
  SHAFT_HUB_BORE: { kind: 'shaft', badge: 'Bore', pillKey: 'prereq.pill.hubBore', reasonKey: 'prereq.reason.hubBore', action: 'pick' },
  SHAFT_NO_RING_GROOVE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.shaftNoRingGroove', action: 'pick' },
  SHAFT_NO_CROSS_HOLE: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', reasonKey: 'prereq.reason.shaftNoCrossHole', action: 'pick' },

  SUBD_CREATE_FIRST: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.createSubdFirst', action: 'pick' },
  SUBD_ALREADY_SUBD: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.alreadySubd', action: 'pick' },
  SUBD_SELECT_BREP: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.selectBrepForSubd', action: 'pick' },

  MESH_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.meshBody', action: 'pick' },
  MESH_SLICE_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.sliceBody', action: 'pick' },
  MESH_SOLID_TO_MESH: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.solidToMesh', action: 'pick' },
  MESH_HOLLOW_SOLID_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.hollowSolidBody', action: 'pick' },
  MESH_HOLLOW_FIRST: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.hollowFirst', action: 'pick' },
  MESH_HOLLOW_FOR_PRINTING_FIRST: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.hollowForPrintingFirst', action: 'pick' },
  MESH_PART_HAS_SEVERAL_BODIES: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.partHasSeveralBodies', action: 'pick' },
  MESH_HOLLOW_SELECT_SINGLE: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'mesh.hollow.selectSingleHint', action: 'pick' },

  SECTION_NEED_BODY: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', reasonKey: 'prereq.reason.sectionNeedBody', action: 'pick' },
  ALIGN_TARGET: { kind: 'bodies', badge: '2+B', pillKey: 'prereq.pill.bodies2', reasonKey: 'prereq.reason.alignTarget', action: 'pick' },
  ASSEMBLY_PLACED_PARTS: { kind: 'body', badge: 'Part', pillKey: 'prereq.pill.placedPart', reasonKey: 'prereq.reason.assemblyPlacedParts', action: 'pick' },
  GENERIC_SELECTION: { kind: 'selection', badge: 'Sel', pillKey: 'prereq.pill.selection', reasonKey: 'prereq.reason.genericSelection', action: 'pick' },
});

/** Direct O(1) mapping from SDK/Studio structured `available().code` values to `PrereqCode`. */
export const SDK_CODE_TO_PREREQ: Readonly<Record<string, PrereqCode>> = Object.freeze({
  CAP_PICK_MEMBER: 'FRAME_END_CAP_MEMBER',
  GUSSET_PICK_COUNT: 'FRAME_GUSSET_TWO_MEMBERS',
  GUSSET_PICK_MEMBER: 'FRAME_GUSSET_TWO_MEMBERS',
  GUSSET_PICK_SAME_FRAME: 'FRAME_GUSSET_TWO_MEMBERS',
  BEAD_PICK_TARGET: 'FRAME_WELD_BEAD_TARGET',
  BEAD_PICK_END_CAP: 'FRAME_WELD_BEAD_END_CAP',
  FASTENER_SIZE_ROW: 'LIBRARY_FASTENER',
});

/**
 * Direct O(1) default `PrereqCode` for built-in single-prerequisite commands.
 * Avoids English-sentence parsing for built-in Studio & SDK commands at `studioCommandAvailability`.
 */
export const DEFAULT_PREREQ_BY_COMMAND_ID: Readonly<Record<string, PrereqCode>> = Object.freeze({
  'mounting-boss': 'PLASTIC_MOUNTING_BOSS_FACE',
  'lip-groove': 'PLASTIC_LIP_GROOVE_FACE',
  'snap-fit': 'PLASTIC_SNAP_FIT_FACE',
  'snap-groove': 'PLASTIC_SNAP_GROOVE_FACE',
  'keyhole-slot': 'PLASTIC_KEYHOLE_SLOT_FACE',
  'captive-nut-slot': 'PLASTIC_CAPTIVE_NUT_SLOT_FACE',
  'panel-cutout': 'PLASTIC_PANEL_CUTOUT_FACE',
  'cable-grommet': 'PLASTIC_CABLE_GROMMET_FACE',
  vent: 'PLASTIC_VENT_FACE',
  web: 'PLASTIC_WEB_FACE',
  'plastic-rest': 'PLASTIC_REST_FACE',
  'living-hinge': 'PLASTIC_LIVING_HINGE_FACE',
  'crush-rib': 'PLASTIC_CRUSH_RIB_FACE',
  rib: 'PLASTIC_RIB_HORIZONTAL_FACE',
  'frame-base-plate': 'FRAME_BASE_PLATE_FACE',
  'frame-lug': 'FRAME_LUG_FACE',
  'frame-clamp': 'FRAME_CLAMP_FACE',
  'frame-splice': 'FRAME_SPLICE_FACE',
  'frame-miter': 'FRAME_MITER_TWO_MEMBERS',
  'frame-cut-list': 'FRAME_CUT_LIST',
  'end-cap': 'FRAME_END_CAP_MEMBER',
  gusset: 'FRAME_GUSSET_TWO_MEMBERS',
  'delete-face': 'DELETE_FACE',
  'replace-face': 'REPLACE_FACE',
  'pivot-face': 'PIVOT_FACE',
  'tab-and-slot': 'TAB_AND_SLOT',
  'project-curve': 'PROJECT_CURVE_SOURCE',
  'sheet-convert': 'SHEET_CONVERT_FACE',
  'sheet-flange': 'SHEET_STRAIGHT_EDGE',
  'sheet-path-flange': 'SHEET_PATH_FLANGE',
  'sheet-hem': 'SHEET_STRAIGHT_EDGE',
  'sheet-jog': 'SHEET_STRAIGHT_EDGE',
  'sheet-gusset': 'SHEET_BEND_FACE',
  'sheet-bead': 'SHEET_FACE_AND_PATH',
  'sheet-louver': 'SHEET_FACE',
  'sheet-bridge-lance': 'SHEET_FACE',
  'sheet-extruded-hole': 'SHEET_FACE',
  'sheet-knockout': 'SHEET_FACE',
  'sheet-half-shear': 'SHEET_FACE',
  'sheet-lance-tab': 'SHEET_FACE',
  'sheet-dimple': 'SHEET_FACE',
  'sheet-perforate': 'SHEET_FACE',
  'sheet-flat-cut': 'SHEET_BODY',
  'sheet-flat-pattern': 'SHEET_FLAT_PATTERN',
  'sheet-unfold-3d': 'SHEET_UNFOLD_3D',
  thicken: 'SURFACE_THICKEN',
  sew: 'SURFACE_TWO_OPEN',
  'trim-surface': 'SURFACE_TRIM',
  'extend-surface': 'SURFACE_EXTEND',
  'surface-emboss': 'SURFACE_EMBOSS_FACES',
  'surface-extrude': 'SURFACE_EXTRUDE_SOURCE',
  'surface-revolve': 'SURFACE_EXTRUDE_SOURCE',
  'ruled-surface': 'SURFACE_RULED_EDGES',
  revolve: 'REVOLVE_FACE_OR_SKETCH',
  'direct-move-edge': 'DIRECT_MOVE_EDGE',
  'subd-from-body': 'SUBD_SELECT_BREP',
  'subd-to-nurbs': 'SUBD_CREATE_FIRST',
  decimate: 'MESH_BODY',
  'convert-mesh-to-cad': 'MESH_BODY',
  'mesh-repair': 'MESH_BODY',
  'solid-to-mesh': 'MESH_SOLID_TO_MESH',
  'fit-mesh-section': 'MESH_SLICE_BODY',
  keyway: 'SHAFT_HUB_BORE',
  mirror: 'MIRROR_BODY',
  split: 'SPLIT_BODY',
  draft: 'DRAFT_FACES',
  shell: 'SHELL_OPEN_FACES',
  'face-thread': 'THREAD_FACE',
  'face-dome': 'DOME_FACE',
  'face-knurl': 'KNURL_FACE',
  'offset-face': 'OFFSET_FACE',
  'curve-body-pattern': 'CURVE_PATTERN_BODY',
  'linear-pattern': 'PATTERN_ONE_BODY',
  'circular-pattern': 'PATTERN_ONE_BODY',
  'linear-feature-pattern': 'FEATURE_PATTERN_SOURCE',
  'circular-feature-pattern': 'FEATURE_PATTERN_SOURCE',
  'fill-feature-pattern': 'FEATURE_PATTERN_SOURCE',
  'curve-feature-pattern': 'FEATURE_PATTERN_SOURCE',
  'rectangular-feature-pattern': 'FEATURE_PATTERN_SOURCE',
  'smooth-turn': 'SMOOTH_TURN_SKETCH',
  'assembly-cut': 'ASSEMBLY_PLACED_PARTS',
  steps: 'ASSEMBLY_PLACED_PARTS',
  section: 'SECTION_NEED_BODY',
});

/** Strip internal refusal tags like `[VALUE] Thicken: ` for cleaner user-facing tooltips and notices. */
export function cleanPrereqReason(raw: string): string {
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/^\[[A-Z0-9_]+\]\s*(?:[^:]{1,32}:\s*)?/, '').trim();
  if (!stripped) return trimmed;
  return stripped[0].toUpperCase() + stripped.slice(1);
}

/** Resolve a typed `StructuredPrereq` to full localized `CommandPrereq` metadata in O(1) without regexes. */
export function resolveStructuredPrereq(
  prereq: StructuredPrereq,
  locale: StudioLocale = loadStudioLocale(),
): CommandPrereq {
  const hasKnownCode = typeof prereq.code === 'string' && Object.hasOwn(PREREQ_META_BY_CODE, prereq.code);
  const resolvedCode: PrereqCode = hasKnownCode ? prereq.code : 'GENERIC_SELECTION';
  const meta = PREREQ_META_BY_CODE[resolvedCode];
  let vars: Record<string, string | number> | undefined = prereq.params ? { ...prereq.params } : undefined;
  if (meta.libraryNounKey || meta.librarySectionKey) {
    vars = {
      ...(vars ?? {}),
      ...(meta.libraryNounKey ? { noun: studioT(locale, meta.libraryNounKey) } : {}),
      ...(meta.librarySectionKey ? { section: studioT(locale, meta.librarySectionKey) } : {}),
    };
  }
  const reason = resolvedCode === 'GENERIC_SELECTION' && prereq.fallback
    ? translateNoticeText(locale, cleanPrereqReason(prereq.fallback))
    : studioT(locale, meta.reasonKey, vars);
  return {
    code: resolvedCode,
    kind: meta.kind,
    badge: translatePrereqBadge(locale, meta.badge),
    pill: studioT(locale, meta.pillKey),
    reason,
    action: meta.action,
  };
}

function normalizeLookupKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.]+$/, '');
}

/**
 * Exact O(1) lookup table mapping known external SDK sentences (normalized lowercase, no trailing dot)
 * to typed `PrereqCode` values. Eliminates per-sentence regex chains while keeping full backward
 * compatibility for raw SDK `cmd.available(ctx).reason` strings.
 */
const EXTERNAL_SDK_REASON_TO_CODE: ReadonlyMap<string, PrereqCode> = new Map<string, PrereqCode>([
  ['the selected face is not flat', 'HOLE_NOT_FLAT'],
  ['this sketch contains unexploded text', 'UNEXPLODED_TEXT_SKETCH'],
  ['select one feature result to repeat', 'FEATURE_PATTERN_SOURCE'],
  ['select a face and shift-select its straight edge on rectangular stock, or select an original convex polygon wall and its original cap edge', 'PIVOT_FACE'],
  ['select one straight edge on plate a and one planar mating face on plate b', 'TAB_AND_SLOT'],
  ['select the cylindrical wall of a supported through hole, both distinct bore walls of a flat two-hole plate, a supported cylindrical boss top, one full-span box chamfer or fillet, or one full-height chamfer or fillet of a straight l-bracket', 'DELETE_FACE'],
  ['select a supported extrusion face, through-bore cap, original exact semicylinder upper cap, or original five-span paired sweep inlet or outlet. one prior replacement of the opposite cap is supported', 'REPLACE_FACE'],
  ['select a planar face on a solid to replace with a tilted plane or an independent open surface sheet', 'REPLACE_FACE'],
  ['finish a sketch first, or pick one sketch (in the viewport or the history)', 'SHEET_PLATE_SKETCH'],
  ['finish a sketch first, or pick one sketch (in the viewport or history)', 'SHEET_PLATE_SKETCH'],
  ['pick one straight edge on the skin of a sheet-metal body', 'SHEET_STRAIGHT_EDGE'],
  ['pick one finished sketch (or one curve) to project onto faces', 'PROJECT_CURVE_SOURCE'],
  ['select the faces to open (shift-click for more), or a body to hollow closed', 'SHELL_OPEN_FACES'],
  ['select the faces to open', 'SHELL_OPEN_FACES'],
  ['select one mesh body (an imported stl, obj or scan)', 'MESH_BODY'],
  ['select one mesh body', 'MESH_BODY'],
  ['select a solid, surface, or mesh body to slice', 'MESH_SLICE_BODY'],
  ['select one mesh or solid body to slice', 'MESH_SLICE_BODY'],
  ['select or create a solid body to convert to a mesh', 'MESH_SOLID_TO_MESH'],
  ['pick two or more flat solid faces or finished sketches (shift-click to add sections)', 'LOFT_SECTIONS'],
  ['pick two or more flat solid faces or finished sketches', 'LOFT_SECTIONS'],
  ['the part has several bodies', 'MESH_PART_HAS_SEVERAL_BODIES'],
  ['hollow the part for printing first: the lattice fills its closed shell', 'MESH_HOLLOW_FOR_PRINTING_FIRST'],
  ['hollow the part for printing first', 'MESH_HOLLOW_FOR_PRINTING_FIRST'],
  ['select one solid body to hollow for printing', 'MESH_HOLLOW_SOLID_BODY'],
  ['select one solid body', 'MESH_HOLLOW_SOLID_BODY'],
  ['select an open surface or sheet body to thicken into a solid', 'SURFACE_THICKEN'],
  ['select one solid or mesh body to mirror', 'MIRROR_BODY'],
  ['select an open sheet body or its boundary edges', 'SURFACE_EXTEND'],
  ['finish an open or closed sketch (or pick a planar face) first', 'SURFACE_EXTRUDE_SOURCE'],
  ['select a sheet body to trim (optionally plus a cutting body)', 'SURFACE_TRIM'],
  ['pick one or more target faces on a solid body', 'SURFACE_EMBOSS_FACES'],
  ['pick one cylindrical bend face (inner or outer) of a sheet-metal body', 'SHEET_BEND_FACE'],
  ['pick one cylindrical bend face of a sheet-metal body', 'SHEET_BEND_FACE'],
  ['create a sheet-metal plate, profile, or converted sheet body first to unfold in 3d', 'SHEET_UNFOLD_3D'],
  ['create a sheet-metal plate, profile, or converted sheet body first to unfold its flat pattern', 'SHEET_FLAT_PATTERN'],
  ['pick one planar skin face of a solid plate to convert to sheet metal', 'SHEET_CONVERT_FACE'],
  ['pick one planar skin face of a sheet-metal body (and optionally one sketch path)', 'SHEET_FACE_AND_PATH'],
  ['pick one planar skin face of a sheet-metal body (and optionally one closed sketch boundary)', 'SHEET_FACE'],
  ['pick one planar skin face of a sheet-metal body', 'SHEET_FACE'],
  ['select one or more edges of a sheet-metal body', 'SHEET_EDGES'],
  ['select one edge of a sheet-metal body', 'SHEET_EDGES'],
  ['select a sheet-metal body or face to cut across its flat pattern and refold', 'SHEET_BODY'],
  ['select a sheet-metal body', 'SHEET_BODY'],
  ['pick a sheet-metal body', 'SHEET_BODY'],
  ['create a sheet-metal body first', 'SHEET_CREATE_FIRST'],
  ['select one planar member end or column face to place the base plate on', 'FRAME_BASE_PLATE_FACE'],
  ['select one planar member or frame face to place the mounting lug on', 'FRAME_LUG_FACE'],
  ['select one planar face on a member, tube wall, or mounting plate', 'FRAME_CLAMP_FACE'],
  ['select one planar member or frame face to place the bolted splice plate on', 'FRAME_SPLICE_FACE'],
  ['select two meeting frame members to apply a miter or butt corner trim', 'FRAME_MITER_TWO_MEMBERS'],
  ['pick the two members of a frame the gusset joins', 'FRAME_GUSSET_TWO_MEMBERS'],
  ['pick two members of a frame', 'FRAME_GUSSET_TWO_MEMBERS'],
  ['pick two members of the same frame', 'FRAME_GUSSET_TWO_MEMBERS'],
  ['pick one frame member for the cap', 'FRAME_END_CAP_MEMBER'],
  ['pick one frame member or gusset to weld', 'FRAME_WELD_BEAD_TARGET'],
  ['end caps sit flush and take a corner weld; pick a frame member or gusset', 'FRAME_WELD_BEAD_END_CAP'],
  ['select two frame members', 'FRAME_TWO_MEMBERS'],
  ['select a frame member', 'FRAME_MEMBER'],
  ['create a structural frame or frame member first to inspect its cut list', 'FRAME_CUT_LIST'],
  ['select 2 to 256 open surface bodies (shift-click to add) to sew into a closed solid', 'SURFACE_TWO_OPEN'],
  ['select two or more open surfaces', 'SURFACE_TWO_OPEN'],
  ['select an open surface', 'SURFACE_OPEN'],
  ['select a closed loop of 2 or more edges, a face loop, or a closed 2d sketch to patch', 'SURFACE_PATCH_CLOSED_LOOP'],
  ['select a closed loop of 2 or more edges (or a face loop) to patch', 'SURFACE_PATCH_CLOSED_LOOP'],
  ['select a closed loop of 2 or more edges', 'SURFACE_PATCH_CLOSED_LOOP'],
  ['select a closed loop of edges', 'SURFACE_CLOSED_EDGE_LOOP'],
  ['select one or more planar faces', 'PLANAR_FACES'],
  ['select two solid bodies', 'TWO_SOLID_BODIES'],
  ['select one body to pattern along a curve', 'CURVE_PATTERN_BODY'],
  ['select one body to pattern', 'PATTERN_ONE_BODY'],
  ['select a b-rep edge or curve, or create a sketch/skeleton/curve first', 'PLANE_ALONG_PATH_SOURCE'],
  ['select a solid body', 'SOLID_BODY'],
  ['select one or more edges', 'EDGES'],
  ['create or select a shaft', 'SHAFT_CREATE_FIRST'],
  ['select a shaft (from the shaft command)', 'SHAFT_SELECT_COMMAND'],
  ['select one bore (a cylindrical hole\'s face) of the hub', 'SHAFT_HUB_BORE'],
  ['create a subd body first to convert it to nurbs / b-rep', 'SUBD_CREATE_FIRST'],
  ['create a subd body first', 'SUBD_CREATE_FIRST'],
  ['select one b-rep or mesh body to convert to subd', 'SUBD_SELECT_BREP'],
  ['select one b-rep body to convert to subd', 'SUBD_SELECT_BREP'],
  ['hollow a solid body first', 'MESH_HOLLOW_FIRST'],
  ['load a fit table first (library panel, fits): none is built in', 'FIT_TABLE_FIRST'],
  ['load a fit table first', 'FIT_TABLE_FIRST'],
  ['pick one cylindrical face (a bore or a shaft), or a side of a key, its keyseat or its keyway', 'FIT_CLASS_FACE'],
  ['pick one cylindrical face (a bore or a shaft)', 'FIT_CLASS_FACE'],
  ['pick two cylindrical faces with fit classes: a bore and a shaft', 'FIT_PAIR_TWO_FACES'],
  ['pick two cylindrical faces with fit classes', 'FIT_PAIR_TWO_FACES'],
  ['give both faces a fit class first (fit class)', 'FIT_PAIR_NEED_CLASSES'],
  ['give both faces a fit class first', 'FIT_PAIR_NEED_CLASSES'],
  ['one face must carry a hole\'s class (h7) and the other a shaft\'s class (g6)', 'FIT_PAIR_OPPOSITE'],
  ['one face must carry a hole\'s class', 'FIT_PAIR_OPPOSITE'],
  ['pick a flat face or a finished sketch (in the viewport or the history)', 'EXTRUDE_FACE_OR_SKETCH'],
  ['pick a flat face or a finished sketch to revolve', 'REVOLVE_FACE_OR_SKETCH'],
  ['pick a flat face or a finished sketch first', 'EXTRUDE_FACE_OR_SKETCH'],
  ['pick a flat face or a finished sketch', 'EXTRUDE_FACE_OR_SKETCH'],
  ['select one or more edges on a solid body to move, slide, or tilt', 'DIRECT_MOVE_EDGE'],
  ['select 1 or more edges on a single body for the ruled surface', 'SURFACE_RULED_EDGES'],
  ['pick connected edges on a sheet body, or pick a finished sketch path', 'SHEET_PATH_FLANGE'],
  ['select the flat face where the hole goes in', 'HOLE_FLAT_FACE'],
  ['select a planar face, cylindrical face, or construction plane where the hole goes in', 'HOLE_TARGET_FACE'],
  ['select edges, a face, or a single solid body to chamfer (shift-click for more edges)', 'CHAMFER_TARGET'],
  ['select edges, a face, or a single solid body to chamfer', 'CHAMFER_TARGET'],
  ['select edges, a face, or a single solid body to round (shift-click for more edges)', 'FILLET_TARGET'],
  ['select edges, a face, or a single solid body to round', 'FILLET_TARGET'],
  ['select a body, or pick a source vertex and shift-select a destination vertex on a different body', 'MOVE_TARGET'],
  ['select a body, or pick a source vertex and shift-select a destination vertex', 'MOVE_TARGET'],
  ['pick two or more solid flat faces or finished sketches (shift-click)', 'LOFT_PROFILES'],
  ['pick two or more solid flat faces or finished sketches', 'LOFT_PROFILES'],
  ['select one original top or bottom face of a rectangular stock extrusion', 'PLASTIC_RIB_FACE'],
  ['select one horizontal planar face (top, bottom, or shell floor) on a solid body', 'PLASTIC_RIB_HORIZONTAL_FACE'],
  ['pick a supported planar face, cylinder wall or through-bore wall', 'OFFSET_FACE'],
  ['pick side faces of one body to draft (shift-click for more)', 'DRAFT_FACES'],
  ['pick side faces of one body to draft', 'DRAFT_FACES'],
  ['select one solid or mesh body to split', 'SPLIT_BODY'],
  ['pick one round face: a shaft, or a hole (its tap drill)', 'THREAD_FACE'],
  ['pick one round face: a shaft, or a hole', 'THREAD_FACE'],
  ['pick one flat face on a solid body to raise a dome or dish', 'DOME_FACE'],
  ['pick one external cylindrical face (shaft, knob, or grip ring) to knurl', 'KNURL_FACE'],
  ['select one planar face to place the mounting boss on', 'PLASTIC_MOUNTING_BOSS_FACE'],
  ['select one planar face to mount the snap-fit hook on', 'PLASTIC_SNAP_FIT_FACE'],
  ['select the open rim face of a shelled enclosure body', 'PLASTIC_LIP_GROOVE_FACE'],
  ['select one planar face to cut the vent grill into', 'PLASTIC_VENT_FACE'],
  ['select one planar face to cut the panel cutout into', 'PLASTIC_PANEL_CUTOUT_FACE'],
  ['pick one internal cylindrical bore face (boss hole or bearing pocket) for crush ribs', 'PLASTIC_CRUSH_RIB_FACE'],
  ['select one planar face to place the snap groove on', 'PLASTIC_SNAP_GROOVE_FACE'],
  ['select one planar face to cut the keyhole slot into', 'PLASTIC_KEYHOLE_SLOT_FACE'],
  ['select one planar face to cut the captive nut trap into', 'PLASTIC_CAPTIVE_NUT_SLOT_FACE'],
  ['select one planar face to place the cable grommet on', 'PLASTIC_CABLE_GROMMET_FACE'],
  ['select one planar face (e.g. an enclosure floor or plate face) to build a stiffening rib web on', 'PLASTIC_WEB_FACE'],
  ['select one planar face to place the rest pad on', 'PLASTIC_REST_FACE'],
  ['select one planar face to cut the living hinge on', 'PLASTIC_LIVING_HINGE_FACE'],
  ['pick one cylindrical wall face with a unique native surface', 'PLASTIC_CYL_WRAP_NATIVE_FACE'],
  ['pick one uniquely named cylindrical wall face', 'PLASTIC_CYL_WRAP_UNIQUE_FACE'],
  ['pick one cylindrical wall face', 'PLASTIC_CYL_WRAP_FACE'],
  ['pick one flat top face facing +z', 'PLASTIC_TEXT_RELIEF_FACE'],
  ['pick one uniquely named top face', 'PLASTIC_TEXT_RELIEF_UNIQUE_FACE'],
  ['select one standalone rectangle, straight triangle or closed line-and-arc sketch without holes or separate regions', 'SMOOTH_TURN_SKETCH'],
  ['assembly cut needs placed parts: add a part to the assembly first', 'ASSEMBLY_PLACED_PARTS'],
  ['assembly steps need placed parts: add a part to the assembly first', 'ASSEMBLY_PLACED_PARTS'],
  ['select two or more bodies/parts to align, pick a planar, cylindrical, or conical face to mate, or select one body to drop on the floor', 'ALIGN_TARGET'],
  ['create or insert at least one 3d body first', 'SECTION_NEED_BODY'],
  ['no fastener sizes loaded — load your fastener sizes (samples/rows/fastener-sizes.json is an example)', 'LIBRARY_FASTENER'],
  ['no fastener sizes loaded', 'LIBRARY_FASTENER'],
  ['load your bearing rows first (library panel, bearings): none is built in', 'LIBRARY_BEARING'],
  ['load your mount rows first (library panel, mounts): none is built in', 'LIBRARY_MOUNT'],
  ['load your o-ring rows first (library panel, o-rings): none is built in', 'LIBRARY_ORING'],
  ['load your chain rows first (library panel, drives): none is built in', 'LIBRARY_CHAIN'],
  ['load your belt rows first (library panel, drives): none is built in', 'LIBRARY_BELT'],
  ['load your coupling rows first (library panel, drives): none is built in', 'LIBRARY_COUPLING'],
  ['load your connector rows first (library panel, connectors): none is built in', 'LIBRARY_CONNECTOR'],
]);

const EXTERNAL_PREFIX_TO_CODE: readonly (readonly [string, PrereqCode])[] = Object.freeze([
  ['the shaft has no keyseat:', 'SHAFT_NO_KEYSEAT'],
  ['the shaft has no ring groove:', 'SHAFT_NO_RING_GROOVE'],
  ['the shaft has no cross hole:', 'SHAFT_NO_CROSS_HOLE'],
  ['no fastener sizes loaded', 'LIBRARY_FASTENER'],
  ['the selected face is not flat', 'HOLE_NOT_FLAT'],
  ['this sketch contains unexploded text', 'UNEXPLODED_TEXT_SKETCH'],
  ['select a planar face on a solid to replace', 'REPLACE_FACE'],
  ['select a supported extrusion face', 'REPLACE_FACE'],
  ['select the cylindrical wall of a supported through hole', 'DELETE_FACE'],
  ['select a face and shift-select its straight edge', 'PIVOT_FACE'],
  ['one face must carry a hole\'s class', 'FIT_PAIR_OPPOSITE'],
  ['give both faces a fit class first', 'FIT_PAIR_NEED_CLASSES'],
  ['pick two cylindrical faces with fit classes', 'FIT_PAIR_TWO_FACES'],
  ['pick one cylindrical face (a bore or a shaft)', 'FIT_CLASS_FACE'],
  ['load a fit table first', 'FIT_TABLE_FIRST'],
  ['select two meeting frame members', 'FRAME_MITER_TWO_MEMBERS'],
  ['hollow the part for printing first', 'MESH_HOLLOW_FOR_PRINTING_FIRST'],
  ['the part has several bodies', 'MESH_PART_HAS_SEVERAL_BODIES'],
  ['pick one cylindrical wall face with a unique native surface', 'PLASTIC_CYL_WRAP_NATIVE_FACE'],
  ['pick one uniquely named cylindrical wall face', 'PLASTIC_CYL_WRAP_UNIQUE_FACE'],
  ['pick one flat top face facing +z', 'PLASTIC_TEXT_RELIEF_FACE'],
  ['pick one uniquely named top face', 'PLASTIC_TEXT_RELIEF_UNIQUE_FACE'],
  ['select one standalone rectangle, straight triangle or closed line-and-arc sketch', 'SMOOTH_TURN_SKETCH'],
  ['select one horizontal planar face (top, bottom, or shell floor) on a solid body', 'PLASTIC_RIB_HORIZONTAL_FACE'],
]);

const LIBRARY_CATALOG_NOUN_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  bearing: 'prereq.noun.bearing',
  fastener: 'prereq.noun.fastener',
  mount: 'prereq.noun.mount',
  'o-ring': 'prereq.noun.oring',
  drive: 'prereq.noun.drive',
  belt: 'prereq.noun.belt',
  chain: 'prereq.noun.chain',
  connector: 'prereq.noun.connector',
  'retaining ring': 'prereq.noun.retainingRing',
});

const LIBRARY_SECTION_HEADER_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  bearings: 'parts.header.bearingsAndPins',
  'bearings & pins': 'parts.header.bearingsAndPins',
  drives: 'parts.header.drives',
  gears: 'parts.header.gears',
  'o-rings': 'parts.header.orings',
  orings: 'parts.header.orings',
  rings: 'parts.header.rings',
  'retaining rings': 'parts.header.rings',
  connectors: 'parts.header.connectors',
  mounts: 'parts.header.mountsFlangesCollars',
  'fastener sizes': 'parts.header.fastenersAndAnchors',
  'shop rows': 'parts.header.shopRows',
});

interface FallbackCategoryRule {
  readonly pattern: RegExp;
  readonly meta: Omit<CommandPrereq, 'reason' | 'pill'> & { readonly pillKey: StudioMessageKey };
}

/**
 * Compact generic fallback rules used ONLY when a third-party plugin or unrecognized external SDK
 * string has no structured `PrereqCode`. Built-in Studio commands resolve via `PREREQ_META_BY_CODE`
 * in O(1) without touching these rules.
 */
const FALLBACK_CATEGORY_RULES: readonly FallbackCategoryRule[] = [
  { pattern: /\blibrary panel\b|\bload (?:a |your )?.*(?:table|rows|sizes)\b|라이브러리\s*(?:패널|표)/, meta: { kind: 'library', badge: 'Lib', pillKey: 'prereq.pill.library', action: 'library' } },
  { pattern: /\b(?:flat |planar )?face\b.*\bsketch\b|\bsketch\b.*\bface\b|스케치.*(?:또는|및).*면|면.*(?:또는|및).*스케치/, meta: { kind: 'sketch-or-face', badge: 'Sk/F', pillKey: 'prereq.pill.sketchOrFace', action: 'sketch' } },
  { pattern: /\bclosed loop\b|\b2 or more edges\b|닫힌\s*루프|모서리\s*루프/, meta: { kind: 'loop', badge: 'Loop', pillKey: 'prereq.pill.loop', action: 'pick' } },
  { pattern: /\bthree or more\b|3개\s*이상/, meta: { kind: 'multi', badge: '3+', pillKey: 'prereq.pill.multi3', action: 'pick' } },
  { pattern: /\bplaced parts?\b|배치된\s*파트/, meta: { kind: 'body', badge: 'Part', pillKey: 'prereq.pill.placedPart', action: 'pick' } },
  { pattern: /\btwo (?:solid )?bodies\b|\b2\+ bodies\b|\banother body\b|\bmultiple bodies\b|\btwo or more bodies\b|바디(?:가|를)?\s*2개/, meta: { kind: 'bodies', badge: '2+B', pillKey: 'prereq.pill.bodies2', action: 'pick' } },
  { pattern: /\btwo or more\b|\btwo (?:crossing|sprockets|members|cylindrical)\b|2개\s*이상/, meta: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', action: 'pick' } },
  { pattern: /\bopen surfaces?\b.*\bcannot\b|\buse trim for open surfaces\b|솔리드\s*바디/, meta: { kind: 'body', badge: 'Solid', pillKey: 'prereq.pill.solidBody', action: 'pick' } },
  { pattern: /\b(?:frame member|gusset)\b|프레임\s*부재|거셋/, meta: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', action: 'pick' } },
  { pattern: /\b(?:shaft|keyseat|groove|bore)\b|샤프트|키홈/, meta: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', action: 'pick' } },
  { pattern: /\bsketch(?:es)?\b|\bprofile\b|스케치|프로파일/, meta: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', action: 'sketch' } },
  { pattern: /\b1 or more edges\b|\bedge chain\b|모서리(?:를|가)?\s*1개\s*이상|연결된\s*모서리/, meta: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', action: 'pick' } },
  { pattern: /\b(?:surfaces?|open sheets?|sheet bod(?:y|ies))\b|열린\s*시트|시트\s*바디|곡면/, meta: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', action: 'pick' } },
  { pattern: /\b(?:edges?|corners?)\b|모서리|코너/, meta: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', action: 'pick' } },
  { pattern: /\b(?:flat|planar) faces?\b|평면\s*면/, meta: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', action: 'pick' } },
  { pattern: /\b(?:faces?|walls?|caps?)\b|면(?:을|이)/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', action: 'pick' } },
  { pattern: /\b(?:bod(?:y|ies)|solids?|mesh(?:es)?|parts?)\b|바디|솔리드|메시|파트/, meta: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', action: 'pick' } },
];

const LIBRARY_TEMPLATE_RE = /^load your (bearing|fastener|mount|o-ring|drive|belt|chain|connector|retaining ring)s?\s+(?:rows|sizes) first \(library panel,\s*([^)]+)\)/i;
const UNEXPLODED_INDEXED_RE = /^sketch\s+(\d+)\s+contains unexploded text\b/i;

/**
 * Fallback parser for external SDK or third-party plugin raw prerequisite strings that do not
 * supply a structured `PrereqCode`. Prefers O(1) exact/prefix lookup over regex matching.
 */
export function parseFallbackPrereqString(rawReason: string): StructuredPrereq | null {
  const cleaned = cleanPrereqReason(rawReason);
  const norm = normalizeLookupKey(cleaned);

  const exact = EXTERNAL_SDK_REASON_TO_CODE.get(norm);
  if (exact) return { code: exact };

  const indexed = UNEXPLODED_INDEXED_RE.exec(cleaned);
  if (indexed) {
    return { code: 'UNEXPLODED_TEXT_SKETCH_INDEXED', params: { index: indexed[1]! } };
  }

  for (const [prefix, code] of EXTERNAL_PREFIX_TO_CODE) {
    if (norm.startsWith(prefix)) return { code };
  }

  const libMatch = LIBRARY_TEMPLATE_RE.exec(cleaned);
  if (libMatch) {
    const nounRaw = libMatch[1]!.toLowerCase();
    const secRaw = libMatch[2]!.trim().toLowerCase();
    return {
      code: 'LIBRARY_CATALOG',
      params: {
        nounKey: Object.hasOwn(LIBRARY_CATALOG_NOUN_KEYS, nounRaw) ? LIBRARY_CATALOG_NOUN_KEYS[nounRaw]! : libMatch[1]!,
        sectionKey: Object.hasOwn(LIBRARY_SECTION_HEADER_KEYS, secRaw) ? LIBRARY_SECTION_HEADER_KEYS[secRaw]! : libMatch[2]!.trim(),
      },
      fallback: cleaned,
    };
  }

  return null;
}

/**
 * Resolves a structured `PrereqCode` directly from command ID, SDK `code`, and live document state
 * (e.g. empty catalog tables) in O(1), falling back to `parseFallbackPrereqString` only for
 * multi-state or external SDK reasons.
 */
export function resolvePrereqForCommandAvailability(
  cmdId: string,
  avail: { readonly reason: string; readonly code?: string; readonly prereq?: StructuredPrereq },
  ctx?: Ctx,
): StructuredPrereq | undefined {
  if (avail.prereq) return avail.prereq;
  if (avail.code) {
    if (Object.hasOwn(PREREQ_META_BY_CODE, avail.code)) {
      return { code: avail.code as PrereqCode };
    }
    if (Object.hasOwn(SDK_CODE_TO_PREREQ, avail.code)) {
      return { code: SDK_CODE_TO_PREREQ[avail.code]! };
    }
  }
  if (ctx?.doc) {
    if (cmdId === 'fastener' && !(ctx.doc.fastenerSizes?.rows?.length)) return { code: 'LIBRARY_FASTENER' };
    if (cmdId === 'mount' && !(ctx.doc.mounts?.rows?.length)) return { code: 'LIBRARY_MOUNT' };
    if (cmdId === 'bearing' && !(ctx.doc.bearings?.rows?.length)) return { code: 'LIBRARY_BEARING' };
    if (cmdId === 'oring-gland' && !(ctx.doc.orings?.rows?.length)) return { code: 'LIBRARY_ORING' };
    if (cmdId === 'connector' && !(ctx.doc.connectors?.rows?.length)) return { code: 'LIBRARY_CONNECTOR' };
    if (cmdId === 'sprocket' && !(ctx.doc.drives?.rows?.length)) return { code: 'LIBRARY_CHAIN' };
    if (cmdId === 'pulley' && !(ctx.doc.drives?.rows?.length)) return { code: 'LIBRARY_BELT' };
    if (cmdId === 'coupling' && !(ctx.doc.drives?.rows?.length)) return { code: 'LIBRARY_COUPLING' };
    if (cmdId === 'fit-class' && !(ctx.doc.fits?.tables?.length)) return { code: 'FIT_TABLE_FIRST' };
  }
  if (Object.hasOwn(DEFAULT_PREREQ_BY_COMMAND_ID, cmdId)) {
    return { code: DEFAULT_PREREQ_BY_COMMAND_ID[cmdId]! };
  }
  return parseFallbackPrereqString(avail.reason) ?? undefined;
}

function resolveLibraryFallbackParams(
  prereq: StructuredPrereq,
  locale: StudioLocale,
): StructuredPrereq {
  if (prereq.code !== 'LIBRARY_CATALOG' || !prereq.params) return prereq;
  const rawNoun = String(prereq.params.nounKey ?? '');
  const rawSection = String(prereq.params.sectionKey ?? '');
  const noun = rawNoun.startsWith('prereq.noun.')
    ? studioT(locale, rawNoun as StudioMessageKey)
    : rawNoun;
  const section = rawSection.startsWith('parts.header.')
    ? studioT(locale, rawSection as StudioMessageKey)
    : rawSection;
  return { ...prereq, params: { noun, section } };
}

/** Localize a cleaned prerequisite reason string via structured fallback lookup and JSON i18n. */
export function localizePrereqReason(cleaned: string, locale: StudioLocale): string {
  const parsed = parseFallbackPrereqString(cleaned);
  if (parsed) {
    return resolveStructuredPrereq(resolveLibraryFallbackParams(parsed, locale), locale).reason;
  }
  return translateNoticeText(locale, cleaned);
}

/**
 * Primary entry point: resolves either a typed `StructuredPrereq` (O(1), zero regex) or a raw
 * fallback string from external SDKs / third-party plugins into localized `CommandPrereq` metadata.
 */
export function resolveCommandPrereq(
  input: StructuredPrereq | string,
  locale: StudioLocale = loadStudioLocale(),
): CommandPrereq {
  if (typeof input !== 'string') {
    return resolveStructuredPrereq(resolveLibraryFallbackParams(input, locale), locale);
  }
  const cleaned = cleanPrereqReason(input);
  const parsed = parseFallbackPrereqString(cleaned);
  if (parsed) {
    return resolveStructuredPrereq(resolveLibraryFallbackParams(parsed, locale), locale);
  }
  const reason = translateNoticeText(locale, cleaned);
  const lower = cleaned.toLowerCase();
  for (const rule of FALLBACK_CATEGORY_RULES) {
    if (rule.pattern.test(lower)) {
      const { pillKey, ...rest } = rule.meta;
      return { ...rest, badge: translatePrereqBadge(locale, rest.badge), pill: studioT(locale, pillKey), reason };
    }
  }
  return {
    kind: 'selection',
    badge: translatePrereqBadge(locale, 'Sel'),
    pill: studioT(locale, 'prereq.pill.selection'),
    reason,
    action: 'pick',
  };
}

/** Classify a command's structured prerequisite or raw unavailable reason into localized metadata. */
export function classifyCommandPrereq(
  input: StructuredPrereq | string,
  locale: StudioLocale = loadStudioLocale(),
): CommandPrereq {
  return resolveCommandPrereq(input, locale);
}

/** Extract a concise single-sentence description from a command's `hint` for rich tooltips. */
export function summarizeCommandHint(hint?: string): string | undefined {
  if (!hint) return undefined;
  const cleaned = hint.replace(/\.\s*Not validated for manufacturing\.?$/i, '').trim();
  if (!cleaned) return undefined;
  const firstSentence = cleaned.split(/\.\s+/)[0]?.trim() ?? cleaned;
  const normalized = firstSentence.endsWith('.') ? firstSentence : `${firstSentence}.`;
  return normalized.length <= 130 ? normalized : `${normalized.slice(0, 127).trimEnd()}…`;
}

export interface SelectionContextSummary {
  readonly label: string;
  readonly active: boolean;
}

/** Summarize the current viewport selection & domain readiness for the ribbon context chip. */
export function formatSelectionContext(
  selection: Selection,
  readyCount: number,
  totalCount: number,
  locale: StudioLocale = loadStudioLocale(),
): SelectionContextSummary {
  const parts: string[] = [];
  const faces = selection.faces.length;
  const edges = selection.edges.length;
  const bodies = selection.bodies.length;
  const sketches = selection.sketches?.length ?? 0;
  const vertices = selection.vertices?.length ?? 0;
  if (faces > 0) parts.push(faces === 1 ? studioT(locale, 'selCtx.faceOne') : studioT(locale, 'selCtx.faceMany', { count: faces }));
  if (edges > 0) parts.push(edges === 1 ? studioT(locale, 'selCtx.edgeOne') : studioT(locale, 'selCtx.edgeMany', { count: edges }));
  if (bodies > 0) parts.push(bodies === 1 ? studioT(locale, 'selCtx.bodyOne') : studioT(locale, 'selCtx.bodyMany', { count: bodies }));
  if (sketches > 0) parts.push(sketches === 1 ? studioT(locale, 'selCtx.sketchOne') : studioT(locale, 'selCtx.sketchMany', { count: sketches }));
  if (vertices > 0) parts.push(vertices === 1 ? studioT(locale, 'selCtx.vertexOne') : studioT(locale, 'selCtx.vertexMany', { count: vertices }));
  if (parts.length === 0) {
    return {
      label: studioT(locale, 'selCtx.noSelection', { ready: readyCount, total: totalCount }),
      active: false,
    };
  }
  return {
    label: studioT(locale, 'selCtx.selected', { parts: parts.join(', '), ready: readyCount, total: totalCount }),
    active: true,
  };
}
