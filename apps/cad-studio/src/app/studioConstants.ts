import { WORKSPACE_PALETTE_COMMANDS } from './workspacePaletteCommands';
import { FILLET_LAUNCHER } from './filletFamily';
import { withStudioCommands } from './directFaceRevolve';
import { commands, type Command, type Selection } from '@barocss/cad-model/app';
import type { PartInstance } from '@barocss/cad-model/doc';
import { SKETCH3D_COMMAND } from '../skeleton/useSkeletonEditor';
import { FRAME_MITER_COMMAND } from './frameStudioCommands';
import type { DisplayMode } from '../viewport/renderer';
import { STEPS_COMMAND } from './assemblySteps';
import { SKETCH_AT_MIDPOINT } from './midpointSketch';
import { PROJECT_TO_SKETCH } from './materialFootprint';
import { LINKED_INSET_EXTRUDE } from './roundedInsetCommand';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
export const emptySel: Selection = { faces: [], edges: [], bodies: [] };
export const NO_INSTANCES: PartInstance[] = [];
/** No assembly cuts (a stable empty list for the Browser's rows). */
export const NO_CUTS: readonly import('@barocss/cad-model/engine/doc').AssemblyCut[] = [];
// (The rail's groups and the shapes strip's commands, made once: the button lists compare them by identity.)
export const TOOL_GROUPS = ['create', 'modify', 'pattern', 'combine', 'inspect'] as const;
const modelCommands = [...withStudioCommands(commands), PROJECT_TO_SKETCH, LINKED_INSET_EXTRUDE];
export const GROUP_COMMANDS = TOOL_GROUPS.map(g => modelCommands
  .filter(c => c.group === g && !c.place && c.id !== 'face-fillet' && c.id !== 'full-round')
  .map(c => c.id === 'fillet' ? FILLET_LAUNCHER : c));
export const PLACE_COMMANDS = commands.filter(c => c.place);
/** What a command is about to add, in its preview. */
export const PREVIEW_TINT = '#7fb2f0';
/** A history entry's time, local and short (as stored, if not a time). */
export const whenOf = (at: string) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? at : d.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }); };

const OK = { ok: true as const };

/** Where the Browser mounts (G12b): the dock's top section, or the stage's left as before. */
export const BROWSER_PLACEMENT = 'dock' as 'dock' | 'left';

export const SHOW_HIDDEN_UNDER_CURSOR_COMMAND: Command = {
  id: 'show-hidden-under-cursor',
  label: 'Show hidden body under cursor',
  icon: 'visibility',
  shortcut: 'Alt+H',
  group: 'inspect',
  keywords: 'show hidden ghost restore reveal unhide under cursor',
  hint: 'Restore the hidden or ghosted body or instance under the viewport cursor',
  available: () => OK,
};

export const PEEK_HIDDEN_UNDER_CURSOR_COMMAND: Command = {
  id: 'peek-hidden-under-cursor',
  label: 'Peek hidden body under cursor',
  icon: 'ghost',
  shortcut: 'Shift+H',
  group: 'inspect',
  keywords: 'peek preview hidden ghost body under cursor',
  hint: 'Toggle cursor hover preview and click-to-restore for hidden or ghosted parts',
  available: () => OK,
};

export const ISOLATE_SELECTION_COMMAND: Command = {
  id: 'isolate-selection',
  label: 'Isolate selection / Restore view',
  icon: 'filter_center_focus',
  group: 'inspect',
  keywords: 'isolate focus hide ghost wireframe context restore view',
  hint: 'Isolate the selected bodies or instances, or restore all parts',
  available: () => OK,
};

export const SHEET_FLAT_PATTERN_COMMAND: Command = {
  id: 'sheet-flat-pattern',
  label: '2D Flat pattern / DXF',
  icon: 'cad-sheet-plate',
  group: 'inspect',
  keywords: 'unfold flat pattern flatten sheet metal develop dxf 2d 전개 전개도 펼치기 판금',
  hint: 'Open the 2D flat pattern modal with bend lines, bend allowance/deduction, and DXF export',
  available: (ctx) => ctx.bodies.some(b => Boolean(b.flat))
    ? OK
    : { ok: false, code: 'SHEET_FLAT_PATTERN', reason: 'Create a sheet-metal plate, profile, or converted sheet body first to unfold its flat pattern.' },
};

export const SHEET_UNFOLD_3D_COMMAND: Command = {
  id: 'sheet-unfold-3d',
  label: '3D Unfold / Refold',
  icon: 'cad-sheet-bend',
  group: 'inspect',
  keywords: 'unfold refold 3d flatten sheet metal bend viewport 3d 펼치기 다시 접기 전개 판금',
  hint: 'Toggle in-place 3D unfolded preview directly in the 3D viewport',
  available: (ctx) => ctx.bodies.some(b => Boolean(b.flat))
    ? OK
    : { ok: false, code: 'SHEET_UNFOLD_3D', reason: 'Create a sheet-metal plate, profile, or converted sheet body first to unfold in 3D.' },
};

export const FRAME_CUT_LIST_COMMAND: Command = {
  id: 'frame-cut-list',
  label: 'Cut list',
  icon: 'list',
  group: 'inspect',
  keywords: 'frame cut list weldment members length miter csv nesting 프레임 절단 목록 컷리스트 부재 길이',
  hint: 'Open the grouped frame cut list with member lengths, miter cuts, and CSV / nesting export',
  available: (ctx) => (
    ctx.bodies.some(b => Boolean(b.cutPiece))
    || ctx.doc.nodes.some(n => (n.kind === 'frame' || n.kind === 'frame-member') && !n.suppressed)
  )
    ? OK
    : { ok: false, code: 'FRAME_CUT_LIST', reason: 'Create a structural frame or frame member first to inspect its cut list.' },
};

export const OPEN_VERIFICATION_LABS_COMMAND: Command = {
  id: 'open-verification-labs',
  label: 'Open Verification & CAE Labs (59)',
  icon: 'science',
  group: 'inspect',
  keywords: 'labs verification cae calculators robotics optics acoustics plugin v3 랩 검증',
  hint: 'Enable the lab plugin channel and open the 59 lazy-loaded Verification & CAE Lab panels',
  available: () => OK,
};

export const DERIVED_PART_COMMAND: Command = {
  id: 'derived-part',
  label: 'Derived Part',
  icon: 'cad-solid',
  group: 'create',
  keywords: 'derived part mirror scale offset copy linked master child 파생 파트 대칭 복사 링크',
  hint: 'Create a linked mirror, scaled, or offset copy of the active part',
  available: () => OK,
};

export const TOGGLE_DOC_UNITS_COMMAND: Command = {
  id: 'toggle-doc-units',
  label: 'Switch Units (mm ↔ in)',
  icon: 'straighten',
  group: 'inspect',
  keywords: 'unit units mm inch in 단위 밀리미터 인치 치수',
  hint: 'Toggle active document display and measurement units between millimetres (mm) and inches (in)',
  available: () => OK,
};

export const ADD_ASSEMBLY_MATE_COMMAND: Command = {
  id: 'add-assembly-mate',
  label: 'Add Mate / Joint',
  icon: 'link',
  group: 'inspect',
  keywords: 'mate joint assembly constrain coincident concentric distance revolute 메이트 조인트 어셈블리 구속',
  hint: 'Open Assembly Joints & Mate tools to constrain parts with Coincident, Concentric, or Distance mates',
  available: () => OK,
};

export const SOLID_TO_MESH_COMMAND: Command = {
  id: 'solid-to-mesh',
  label: 'Convert to Mesh',
  icon: 'cad-decimate',
  group: 'modify',
  keywords: 'mesh convert solid faceted tessellate stl obj 메시 솔리드 변환 복구 스무딩',
  hint: 'Convert the active solid body into an editable faceted mesh body for Simplify, Repair, or B-Rep reverse engineering',
  available: ctx => {
    const picked = ctx.selection.bodies.map(i => ctx.bodies[i]).find(b => b && b.family !== 'faceted' && b.mesh.indices.length > 0);
    const fallback = ctx.bodies.find(b => b.family !== 'faceted' && b.mesh.indices.length > 0);
    return picked || fallback ? OK : { ok: false, code: 'MESH_SOLID_TO_MESH', reason: studioT(loadStudioLocale(), 'prereq.reason.solidToMesh') };
  },
};

export const MESH_REPAIR_COMMAND: Command = {
  id: 'mesh-repair',
  label: 'Repair Mesh',
  icon: 'build',
  group: 'modify',
  keywords: 'mesh repair heal diagnose weld smooth stl obj 메시 복구 진단 스무딩',
  hint: 'Diagnose and repair a mesh body (weld vertices, remove degenerates, fill holes, and remove floaters)',
  available: ctx => (
    ctx.doc.nodes.some(n => n.kind === 'mesh')
      ? OK
      : { ok: false, code: 'MESH_BODY', reason: studioT(loadStudioLocale(), 'prereq.reason.meshBody') }
  ),
};

export const TOGGLE_SECTION_VIEW_COMMAND: Command = {
  id: 'section',
  label: 'Section View',
  icon: 'cad-split',
  group: 'inspect',
  keywords: 'section view plane analysis cut slice hatch clip 단면 단면뷰 단면보기 단면해석 절단 해치',
  hint: 'Toggle interactive section-cut plane, offset slider, and cross-section hatch',
  available: ctx => (
    ctx.bodies.length > 0 || (ctx.doc.instances?.length ?? 0) > 0
      ? OK
      : { ok: false, code: 'SECTION_NEED_BODY', reason: 'Create or insert at least one 3D body first.' }
  ),
};

export const CONVERGENT_MESH_COMMAND: Command = {
  id: 'convergent-mesh',
  label: 'Convergent Mesh',
  icon: 'cad-solid',
  group: 'modify',
  keywords: 'convergent mesh brep scan reverse engineer hole boss datum cut 컨버전트 메시 역설계 솔리드 변환',
  hint: 'Open the Convergent Mesh panel to reverse-engineer scan meshes to B-Rep or apply analytic holes, bosses, and datum cuts',
  available: () => OK,
};

export const MOLD_SPLIT_COMMAND: Command = {
  id: 'mold-split',
  label: 'Mold Split',
  icon: 'cad-solid',
  group: 'modify',
  keywords: 'mold mould split parting core cavity draft tooling 금형 금형 분할 파팅 코어 캐비티 사출',
  hint: 'Classify mold faces, extract parting lines, and split core & cavity solids',
  available: () => OK,
};

export const SUBD_TO_NURBS_COMMAND: Command = {
  id: 'subd-to-nurbs',
  label: 'Convert SubD to NURBS / B-Rep',
  icon: 'cad-solid',
  group: 'modify',
  keywords: 'subd nurbs brep convert solid freeze subdivision 서브디비전 변환 솔리드 넙스 유기적 세분화 스컬프트 자유곡면',
  hint: 'Switch a SubD body into the Solid workbench as an exact B-Rep solid ready for Hole, Fillet, Shell, and Boolean operations',
  available: ctx => (
    ctx.doc.nodes.some(n => n.kind === 'subd' && !n.suppressed)
      ? OK
      : { ok: false, code: 'SUBD_CREATE_FIRST', reason: 'Create a SubD body first to convert it to NURBS / B-Rep.' }
  ),
};

/** The studio's own commands in the palette, after the model's (G17's 3D sketch). */
export const PALETTE_EXTRA = [
  SKETCH3D_COMMAND,
  STEPS_COMMAND,
  PROJECT_TO_SKETCH,
  SKETCH_AT_MIDPOINT,
  LINKED_INSET_EXTRUDE,
  SHOW_HIDDEN_UNDER_CURSOR_COMMAND,
  PEEK_HIDDEN_UNDER_CURSOR_COMMAND,
  ISOLATE_SELECTION_COMMAND,
  TOGGLE_SECTION_VIEW_COMMAND,
  SHEET_UNFOLD_3D_COMMAND,
  SHEET_FLAT_PATTERN_COMMAND,
  FRAME_CUT_LIST_COMMAND,
  FRAME_MITER_COMMAND,
  SOLID_TO_MESH_COMMAND,
  MESH_REPAIR_COMMAND,
  CONVERGENT_MESH_COMMAND,
  MOLD_SPLIT_COMMAND,
  SUBD_TO_NURBS_COMMAND,
  DERIVED_PART_COMMAND,
  TOGGLE_DOC_UNITS_COMMAND,
  ADD_ASSEMBLY_MATE_COMMAND,
  OPEN_VERIFICATION_LABS_COMMAND,
  ...WORKSPACE_PALETTE_COMMANDS,
];
export const CAD_DISPLAY_MODES: readonly { readonly value: DisplayMode; readonly label: string }[] = [
  { value: 'shaded-with-edges', label: 'Shaded with edges' },
  { value: 'technical', label: 'Technical (Gooch)' },
  { value: 'matcap-clay', label: 'MatCap · Studio Clay' },
  { value: 'matcap-steel', label: 'MatCap · Brushed Steel' },
  { value: 'matcap-ceramic', label: 'MatCap · Ceramic White' },
  { value: 'matcap-anodized', label: 'MatCap · Anodized Aluminum' },
  { value: 'hidden-lines-removed', label: 'Hidden lines removed' },
  { value: 'hidden-lines-dashed', label: 'Hidden lines dashed' },
  { value: 'wireframe', label: 'Wireframe' },
  { value: 'x-ray', label: 'X-ray' },
];
