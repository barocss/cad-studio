import type { Selection } from '@barocss/cad-model/app';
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

export interface CommandPrereq {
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

/** Strip internal refusal tags like `[VALUE] Thicken: ` for cleaner user-facing tooltips and notices. */
export function cleanPrereqReason(raw: string): string {
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/^\[[A-Z0-9_]+\]\s*(?:[^:]{1,32}:\s*)?/, '').trim();
  if (!stripped) return trimmed;
  return stripped[0].toUpperCase() + stripped.slice(1);
}

interface PrereqRule {
  readonly pattern: RegExp;
  readonly meta: Omit<CommandPrereq, 'reason' | 'pill'> & { readonly pillKey: StudioMessageKey };
}

const PREREQ_RULES: readonly PrereqRule[] = [
  { pattern: /\blibrary panel\b|\bload (?:a |your )?.*(?:table|rows|sizes)\b|라이브러리\s*(?:패널|표)/, meta: { kind: 'library', badge: 'Lib', pillKey: 'prereq.pill.library', action: 'library' } },
  { pattern: /\bflat face or a finished sketch\b|\bsketch or .*face\b|\bface or .*sketch\b|평면\s*면\s*또는\s*완성된\s*스케치|스케치.*(?:또는|및).*면|면.*(?:또는|및).*스케치/, meta: { kind: 'sketch-or-face', badge: 'Sk/F', pillKey: 'prereq.pill.sketchOrFace', action: 'sketch' } },
  { pattern: /\bselect a face\b.*\bedge\b|\bface\b.*\bstraight edge\b|\bstraight edge\b.*\b(?:planar )?(?:mating )?face\b|\bedge\b.*\bmating face\b|회전할.*면.*모서리|모서리.*평면\s*면/, meta: { kind: 'multi', badge: 'F+E', pillKey: 'prereq.pill.faceAndEdge', action: 'pick' } },
  { pattern: /\bclosed loop\b|\b2 or more edges\b|닫힌\s*루프|모서리\s*루프/, meta: { kind: 'loop', badge: 'Loop', pillKey: 'prereq.pill.loop', action: 'pick' } },
  { pattern: /\bthree or more\b|3개\s*이상/, meta: { kind: 'multi', badge: '3+', pillKey: 'prereq.pill.multi3', action: 'pick' } },
  { pattern: /\bplaced parts?\b|배치된\s*파트/, meta: { kind: 'body', badge: 'Part', pillKey: 'prereq.pill.placedPart', action: 'pick' } },
  { pattern: /\bcylindrical wall of a supported through hole\b|관통\s*구멍\s*원통\s*내벽/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', action: 'pick' } },
  { pattern: /\btwo or more\b|\btwo crossing\b|\btwo sprockets\b|\btwo members\b|\btwo cylindrical\b|\bboth distinct\b|서로\s*다른.*2개|대상\s*2개\s*이상/, meta: { kind: 'multi', badge: '2+', pillKey: 'prereq.pill.multi2', action: 'pick' } },
  { pattern: /\btwo (?:solid )?bodies\b|\b2\+ bodies\b|\banother body\b|\bmultiple bodies\b|\btwo solids\b|솔리드\s*바디(?:가|를)?\s*2개|바디(?:가|를)?\s*2개\s*이상|유효한\s*바디\s*2개/, meta: { kind: 'bodies', badge: '2+B', pillKey: 'prereq.pill.bodies2', action: 'pick' } },
  { pattern: /\bframe member\b|\bgusset\b|프레임\s*부재|거셋/, meta: { kind: 'frame', badge: 'Frame', pillKey: 'prereq.pill.frame', action: 'pick' } },
  { pattern: /\bplanar face\b.*\bwall\b|\bouter wall\b.*\bthrough-bore\b/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', action: 'pick' } },
  { pattern: /\bplanar face\b.*\bsnap groove\b/, meta: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', action: 'pick' } },
  { pattern: /\bsupported extrusion face\b|\btarget face to replace\b|\bplanar face on a solid to replace\b|교체할\s*(?:대상\s*)?면/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.replaceFace', action: 'pick' } },
  { pattern: /\bselect one bore\b|\bhub['’]s? bore\b|허브\s*보어|구멍\s*내면/, meta: { kind: 'shaft', badge: 'Bore', pillKey: 'prereq.pill.hubBore', action: 'pick' } },
  { pattern: /\bshaft\b|\bkeyseat\b|\bgroove\b|\bbore\b|샤프트|축\s*또는\s*구멍|키홈/, meta: { kind: 'shaft', badge: 'Shaft', pillKey: 'prereq.pill.shaft', action: 'pick' } },
  { pattern: /\bplanar skin face\b|시트\s*면/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.sheetFace', action: 'pick' } },
  { pattern: /\bconnected edges\b.*\bsketch\b|모서리.*또는.*스케치/, meta: { kind: 'edge', badge: 'Ed/Sk', pillKey: 'prereq.pill.edgeOrSketch', action: 'pick' } },
  { pattern: /\bclosed sketch profile\b|닫힌\s*스케치\s*프로파일/, meta: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.closedSketch', action: 'pick' } },
  { pattern: /\bsketch(?:es)?\b|\bstandalone .*profile\b|\bclosed line-and-arc\b|스케치|프로파일/, meta: { kind: 'sketch', badge: 'Sk', pillKey: 'prereq.pill.sketch', action: 'sketch' } },
  { pattern: /\b1 or more edges\b|\bedge chain\b|모서리(?:를|가)?\s*1개\s*이상|연결된\s*모서리/, meta: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', action: 'pick' } },
  { pattern: /\bopen surfaces?\b.*\bcannot\b|\buse trim for open surfaces\b|솔리드\s*바디/, meta: { kind: 'body', badge: 'Solid', pillKey: 'prereq.pill.solidBody', action: 'pick' } },
  { pattern: /\bsurfaces?\b|\bopen sheets?\b|\bsheet bod(?:y|ies)\b|\bsheet boundar(?:y|ies)\b|열린\s*시트|시트\s*바디|곡면\s*바디|곡면(?:을|이)/, meta: { kind: 'surface', badge: 'Surf', pillKey: 'prereq.pill.surface', action: 'pick' } },
  { pattern: /\bedges?\b|\bcorners?\b|모서리|코너/, meta: { kind: 'edge', badge: 'Edge', pillKey: 'prereq.pill.edge', action: 'pick' } },
  { pattern: /\bplanar face,\s*cylindrical face,\s*or construction plane\b|평면\s*면,\s*원통\s*측면\s*또는\s*기준\s*평면/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.holeTarget', action: 'pick' } },
  { pattern: /\bflat faces?\b|\bplanar faces?\b|평면\s*면/, meta: { kind: 'flat-face', badge: 'Flat', pillKey: 'prereq.pill.flatFace', action: 'pick' } },
  { pattern: /\bfaces?\b|\bwalls?\b|\bcaps?\b|\bplanar\b|\bflat\b|평면|면(?:을|이)/, meta: { kind: 'face', badge: 'Face', pillKey: 'prereq.pill.face', action: 'pick' } },
  { pattern: /\bbod(?:y|ies)\b|\bsolids?\b|\bmesh(?:es)?\b|\bparts?\b|\btext feature\b|\bhistory\b|바디|솔리드|메시|파트/, meta: { kind: 'body', badge: 'Body', pillKey: 'prereq.pill.body', action: 'pick' } },
];

const FALLBACK_PREREQ_META: Omit<CommandPrereq, 'reason' | 'pill'> & { readonly pillKey: StudioMessageKey } = {
  kind: 'selection',
  badge: 'Sel',
  pillKey: 'prereq.pill.selection',
  action: 'pick',
};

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

/** Localize well-known English kernel prerequisite reasons so KO tooltips/notices never mix EN + KO (#546, #695). */
export function localizePrereqReason(cleaned: string, locale: StudioLocale): string {
  if (/^the selected face is not flat\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.holeNotFlat');
  }
  if (/^this sketch contains unexploded text\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.unexplodedTextSketch');
  }
  const unexplodedIndexed = cleaned.match(/^sketch\s+(\d+)\s+contains unexploded text\b/i);
  if (unexplodedIndexed) {
    return studioT(locale, 'prereq.reason.unexplodedTextSketchIndexed', { index: unexplodedIndexed[1] });
  }
  if (/^select one feature result to repeat\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.featurePatternSource');
  }
  if (/^select a face and shift-select its straight edge\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.pivotFace');
  }
  if (/^select one straight edge on plate a and one planar mating face on plate b\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.tabAndSlot');
  }
  if (/^select the cylindrical wall of a supported through hole\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.deleteFace');
  }
  if (/^select a (?:supported extrusion face|planar face on a solid to replace)\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.replaceFace');
  }
  if (/^finish a sketch first, or pick one sketch\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetPlateSketch');
  }
  if (/^pick one straight edge on the skin of a sheet-metal body\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetStraightEdge');
  }
  if (/^pick one finished sketch \(or one curve\) to project onto faces\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.projectCurveSource');
  }
  if (/^select the faces to open\b/i.test(cleaned)) {
    return studioT(locale, 'hud.stepText.shellOpenFaces');
  }
  if (/^select one mesh body\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.meshBody');
  }
  if (/^select a solid, surface, or mesh body to slice\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sliceBody');
  }
  if (/^select or create a solid body to convert to a mesh\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.solidToMesh');
  }
  if (/^(?:\[FASTENER_SIZE_ROW\]\s*)?no fastener sizes loaded\b/i.test(cleaned)) {
    const noun = studioT(locale, 'prereq.noun.fastener');
    const section = studioT(locale, 'parts.header.fastenersAndAnchors');
    return studioT(locale, 'prereq.reason.library', { section, noun });
  }
  const libraryMatch = cleaned.match(
    /^load your (bearing|fastener|mount|o-ring|drive|belt|chain|connector|retaining ring)s?\s+(?:rows|sizes) first \(library panel,\s*([^)]+)\): none is built in\.?$/i,
  );
  if (libraryMatch) {
    const nounKey = LIBRARY_CATALOG_NOUN_KEYS[libraryMatch[1].toLowerCase()];
    const noun = nounKey ? studioT(locale, nounKey) : libraryMatch[1];
    const rawSection = libraryMatch[2].trim();
    const sectionKey = LIBRARY_SECTION_HEADER_KEYS[rawSection.toLowerCase()];
    const section = sectionKey ? studioT(locale, sectionKey) : rawSection;
    return studioT(locale, 'prereq.reason.library', { section, noun });
  }
  if (/^pick two or more flat solid faces or finished sketches\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.loftSections');
  }
  if (/^the part has several bodies\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.partHasSeveralBodies');
  }
  if (/^hollow the part for printing first\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.hollowForPrintingFirst');
  }
  if (/^select one solid body\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.hollowSolidBody');
  }
  if (/^select an open surface or sheet body to thicken into a solid\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.thickenSurface');
  }
  if (/^select one solid or mesh body to mirror\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.mirrorBody');
  }
  if (/^select an open sheet body or its boundary edges\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.extendSurfaceTarget');
  }
  if (/^finish an open or closed sketch \(or pick a planar face\) first\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.surfaceExtrudeSource');
  }
  if (/^select a sheet body to trim \(optionally plus a cutting body\)\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.trimSurfaceBody');
  }
  if (/^pick one or more target faces on a solid body\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.surfaceEmbossFaces');
  }
  if (/^pick one cylindrical bend face(?:\s*\(inner or outer\))?\s+of a sheet-metal body\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetBendFace');
  }
  if (/^create a sheet-metal plate, profile, or converted sheet body first to unfold in 3d\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetUnfold3D');
  }
  if (/^create a sheet-metal plate, profile, or converted sheet body first to unfold its flat pattern\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetFlatPattern');
  }
  if (/^pick one planar skin face of a solid plate to convert to sheet metal\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.convertToSheet');
  }
  if (/^pick one planar skin face of a sheet-metal body \(and optionally one sketch path\)\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetFaceAndPath');
  }
  if (/^pick one planar skin face of a sheet-metal body\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetFace');
  }
  if (/^select one or more edges? of a sheet-metal body\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetEdges');
  }
  if (/^(?:pick|select) a sheet-metal body\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.sheetBody');
  }
  if (/^create a sheet-metal body first\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.createSheetFirst');
  }
  if (/^select one planar member end or column face to place the base plate on\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.basePlateFace');
  }
  if (/^select one planar member or frame face to place the mounting lug on\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.frameLugFace');
  }
  if (/^select one planar face on a member,\s*tube wall,\s*or mounting plate\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.frameClampFace');
  }
  if (/^select one planar member or frame face to place the bolted splice plate on\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.frameSpliceFace');
  }
  if (/^select two meeting frame members\b/i.test(cleaned)) {
    return studioT(locale, 'hud.frameMiter.selectTwoMembers');
  }
  if (/^pick (?:the )?two members of (?:a|the same) frame\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.gussetTwoMembers');
  }
  if (/^pick one frame member for the cap\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.endCapMember');
  }
  if (/^pick one frame member or gusset to weld\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.weldBeadTarget');
  }
  if (/^end caps sit flush and take a corner weld;?\s*pick a frame member or gusset\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.weldBeadEndCap');
  }
  if (/^select two frame members\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.twoFrameMembers');
  }
  if (/^select a frame member\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.frameMember');
  }
  if (/^select (?:two or more|2 to \d+) open surface(?:s|\s+bodies)\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.twoOpenSurfaces');
  }
  if (/^select an open surface\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.openSurface');
  }
  if (/^select a closed loop of 2 or more edges\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.surfacePatchClosedLoop');
  }
  if (/^select a closed loop of edges\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.closedEdgeLoop');
  }
  if (/^select one or more planar faces?\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.planarFaces');
  }
  if (/^select two solid bodies\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.twoSolidBodies');
  }
  if (/^select one body to pattern along a curve\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.curvePatternBody');
  }
  if (/^select a b-rep edge or curve, or create a sketch\/skeleton\/curve first\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.planeAlongPathSource');
  }
  if (/^select a solid body\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.solidBody');
  }
  if (/^select one or more edges?\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.edges');
  }
  if (/^create or select a shaft\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.createShaftFirst');
  }
  if (/^select a shaft \(from the shaft command\)\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.selectShaftCommand');
  }
  if (/^the shaft has no keyseat:/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.shaftNoKeyseat');
  }
  if (/^select one bore \(a cylindrical hole's face\) of the hub\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.hubBore');
  }
  if (/^the shaft has no ring groove:/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.shaftNoRingGroove');
  }
  if (/^the shaft has no cross hole:/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.shaftNoCrossHole');
  }
  if (/^create a subd body first\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.createSubdFirst');
  }
  if (/^select one b-rep body to convert to subd\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.selectBrepForSubd');
  }
  if (/^select one solid body to hollow for printing\.?$/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.hollowSolidBody');
  }
  if (/^hollow a solid body first\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.hollowFirst');
  }
  if (/^load a fit table first\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.fitTableFirst');
  }
  if (/^pick one cylindrical face \(a bore or a shaft\)/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.fitClassFace');
  }
  if (/^pick two cylindrical faces with fit classes/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.fitPairTwoFaces');
  }
  if (/^give both faces a fit class first/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.fitPairNeedClasses');
  }
  if (/^one face must carry a hole's class/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.fitPairOpposite');
  }
  if (/^pick a flat face or a finished sketch\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.extrudeFaceOrSketch');
  }
  if (/^select (?:the flat face|a planar face, cylindrical face, or construction plane) where the hole goes in\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.holeFace');
  }
  if (/^select edges, a face, or a single solid body to chamfer\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.chamferTarget');
  }
  if (/^select edges, a face, or a single solid body to round\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.filletTarget');
  }
  if (/^select a body, or pick a source vertex and shift-select a destination vertex\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.moveTarget');
  }
  if (/^pick two or more solid flat faces or finished sketches\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.loftProfiles');
  }
  if (/^select one original top or bottom face of a rectangular stock extrusion\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.ribFace');
  }
  if (/^select one horizontal planar face \(top, bottom, or shell floor\) on a solid body\.?$/i.test(cleaned)) {
    return studioT(locale, 'hud.rib.selectFaceGuide');
  }
  if (/^pick a supported planar face, cylinder wall or through-bore wall\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.offsetFace');
  }
  if (/^pick side faces of one body to draft\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.draftFaces');
  }
  if (/^select one solid or mesh body to split\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.splitBody');
  }
  if (/^pick one round face: a shaft, or a hole\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.threadFace');
  }
  if (/^pick one flat face on a solid body to raise a dome or dish\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.domeFace');
  }
  if (/^pick one external cylindrical face \(shaft, knob, or grip ring\) to knurl\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.knurlFace');
  }
  if (/^select one planar face to place the mounting boss on\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.mountingBossFace');
  }
  if (/^select one planar face to mount the snap-fit hook on\b/i.test(cleaned)) {
    return studioT(locale, 'prereq.reason.snapFitFace');
  }
  if (/^select the open rim face of a shelled enclosure body\b/i.test(cleaned)) {
    return studioT(locale, 'hud.lipGroove.pickFace');
  }
  if (/^select one planar face to cut the vent grill into\b/i.test(cleaned)) {
    return studioT(locale, 'hud.vent.pickFace');
  }
  if (/^select one planar face to cut the panel cutout into\b/i.test(cleaned)) {
    return studioT(locale, 'hud.panelCutout.pickFace');
  }
  if (/^pick one internal cylindrical bore face \(boss hole or bearing pocket\) for crush ribs\b/i.test(cleaned)) {
    return studioT(locale, 'hud.crushRib.pickFace');
  }
  if (/^select one planar face to place the snap groove on\b/i.test(cleaned)) {
    return studioT(locale, 'hud.snapGroove.pickFace');
  }
  if (/^select one planar face to cut the keyhole slot into\b/i.test(cleaned)) {
    return studioT(locale, 'hud.keyholeSlot.pickFace');
  }
  if (/^select one planar face to cut the captive nut trap into\b/i.test(cleaned)) {
    return studioT(locale, 'hud.captiveNutSlot.pickFace');
  }
  if (/^select one planar face to place the cable grommet on\b/i.test(cleaned)) {
    return studioT(locale, 'hud.cableGrommet.pickFace');
  }
  if (/^select one planar face \(e\.g\. an enclosure floor or plate face\) to build a stiffening rib web on\b/i.test(cleaned)) {
    return studioT(locale, 'hud.web.pickFace');
  }
  if (/^select one planar face to place the rest pad on\b/i.test(cleaned)) {
    return studioT(locale, 'hud.plasticRest.pickFace');
  }
  if (/^select one planar face to cut the living hinge on\b/i.test(cleaned)) {
    return studioT(locale, 'hud.livingHinge.pickFace');
  }
  if (/^pick one cylindrical wall face with a unique native surface\b/i.test(cleaned)) {
    return studioT(locale, 'hud.cylWrap.pickNativeFace');
  }
  if (/^pick one uniquely named cylindrical wall face\b/i.test(cleaned)) {
    return studioT(locale, 'hud.cylWrap.pickUniqueFace');
  }
  if (/^pick one cylindrical wall face\b/i.test(cleaned)) {
    return studioT(locale, 'hud.cylWrap.pickFace');
  }
  if (/^pick one flat top face facing \+z\b/i.test(cleaned)) {
    return studioT(locale, 'hud.textRelief.pickFace');
  }
  if (/^pick one uniquely named top face\b/i.test(cleaned)) {
    return studioT(locale, 'hud.textRelief.pickUniqueFace');
  }
  if (/^select one standalone rectangle, straight triangle or closed line-and-arc sketch\b/i.test(cleaned)) {
    return studioT(locale, 'hud.smoothTurn.prereq');
  }
  return translateNoticeText(locale, cleaned);
}

/** Classify any command's unavailable reason into structured prerequisite metadata. */
export function classifyCommandPrereq(rawReason: string, locale: StudioLocale = loadStudioLocale()): CommandPrereq {
  const cleaned = cleanPrereqReason(rawReason);
  const reason = localizePrereqReason(cleaned, locale);
  const lower = cleaned.toLowerCase();
  for (const rule of PREREQ_RULES) {
    if (rule.pattern.test(lower)) {
      const { pillKey, ...rest } = rule.meta;
      return { ...rest, badge: translatePrereqBadge(locale, rest.badge), pill: studioT(locale, pillKey), reason };
    }
  }
  const { pillKey, ...rest } = FALLBACK_PREREQ_META;
  return { ...rest, badge: translatePrereqBadge(locale, rest.badge), pill: studioT(locale, pillKey), reason };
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
