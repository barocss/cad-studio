import type { Command } from '@barocss/cad-model/app';
import type { StudioWorkspace } from './workspaceIa';

const OK = { ok: true } as const;

export type WorkspacePaletteSubAction =
  | 'open-workspace'
  | 'open-parameters'
  | 'drawing-dimension'
  | 'drawing-bom'
  | 'manufacture-toolpath'
  | 'simulate-static'
  | 'simulate-modal'
  | 'simulate-buckling'
  | 'render-lighting'
  | 'assembly-bom'
  | 'assembly-motion'
  | 'file-import'
  | 'file-new-document'
  | 'file-project-versions';

export interface WorkspacePaletteTarget {
  readonly workspace: StudioWorkspace;
  readonly subAction: WorkspacePaletteSubAction;
}

export const WORKSPACE_PALETTE_COMMAND_EVENT = 'barocss:workspace-command';

export const WORKSPACE_PALETTE_COMMANDS: readonly Command[] = Object.freeze([
  {
    id: 'workspace-open-drawing',
    label: 'Open 2D Drawing',
    icon: 'drafting',
    group: 'inspect',
    keywords: 'drawing 2d sheet drafting blueprint view 도면 2d 도면 도면 열기 도면 시트 투상도',
    hint: 'Switch to the 2D Drawing workspace for orthographic views, dimensions, and title blocks',
    available: () => OK,
  },
  {
    id: 'drawing-add-dimension',
    label: 'Drawing Dimension',
    icon: 'measure',
    group: 'inspect',
    keywords: 'drawing dimension smart dimension linear radial diameter 도면 치수 치수 기입 도면 치수',
    hint: 'Open 2D Drawing and activate dimension annotations on projected views',
    available: () => OK,
  },
  {
    id: 'drawing-bom-table',
    label: 'Drawing BOM Table',
    icon: 'list',
    group: 'inspect',
    keywords: 'bom bill of materials parts list drawing table balloons 도면 부품표 자재명세서 도면 bom 파츠 리스트',
    hint: 'Open 2D Drawing to inspect or place a Bill of Materials (BOM) table and balloons',
    available: () => OK,
  },
  {
    id: 'workspace-open-manufacture',
    label: 'Open Manufacture (CAM)',
    icon: 'precision_manufacturing',
    group: 'inspect',
    keywords: 'manufacture cam cnc machining 3d print milling turning mold mould parting parting line 제조 가공 제조 작업공간 금형 파팅 파팅 라인 금형 분할',
    hint: 'Switch to Manufacture workspace for CNC toolpaths, 3D printing, and DFM cost estimation',
    available: () => OK,
  },
  {
    id: 'manufacture-toolpath',
    label: 'Generate CAM Toolpath',
    icon: 'precision_manufacturing',
    group: 'inspect',
    keywords: 'toolpath cam gcode g-code cnc mill milling pocket contour manufacture 툴패스 가공 경로 제조 g코드',
    hint: 'Open Manufacture CAM workspace to configure stock, setup, and generate CNC toolpaths',
    available: () => OK,
  },
  {
    id: 'workspace-open-simulate',
    label: 'Open Simulate (FEA)',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'simulate simulation fea stress load safety factor displacement 해석 시뮬레이션 구조 해석 응력 하중 안전계수',
    hint: 'Switch to Simulate workspace for structural FEA stress, displacement, and safety factor analysis',
    available: () => OK,
  },
  {
    id: 'simulate-static-stress',
    label: 'Static Stress Analysis (FEA)',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'stress von mises static fea load force safety factor simulation 응력 정적 해석 하중 폰 미세스 안전계수 해석',
    hint: 'Open Simulate workspace in Static Stress (Von Mises) FEA mode',
    available: () => OK,
  },
  {
    id: 'simulate-modal-analysis',
    label: 'Modal Frequency Analysis',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'modal natural frequency vibration resonance eigenvalue fea simulation 모달 고유진동수 진동 해석 공진 해석',
    hint: 'Open Simulate workspace in Modal natural frequency analysis mode',
    available: () => OK,
  },
  {
    id: 'simulate-buckling-analysis',
    label: 'Linear Buckling Analysis',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'buckling critical load lambda stability fea simulation 좌굴 선형 좌굴 임계 하중 좌굴 계수 해석',
    hint: 'Open Simulate workspace in Linear Buckling (λ_cr) analysis mode',
    available: () => OK,
  },
  {
    id: 'workspace-open-render',
    label: 'Open Render Studio',
    icon: 'photo_camera',
    group: 'inspect',
    keywords: 'render studio raytrace photoreal snapshot shot 렌더 렌더링 렌더 스튜디오 스냅샷',
    hint: 'Switch to Render Studio for studio lighting, PBR materials, and high-resolution renders',
    available: () => OK,
  },
  {
    id: 'render-material-lighting',
    label: 'Render Materials & Lighting',
    icon: 'photo_camera',
    group: 'inspect',
    keywords: 'render material lighting environment hdri appearance pbr studio 재질 조명 렌더 외관 환경광',
    hint: 'Open Render Studio to configure scene materials, HDRI environment, and studio lighting',
    available: () => OK,
  },
  {
    id: 'workspace-open-assemble',
    label: 'Open Assembly Workspace',
    icon: 'link',
    group: 'inspect',
    keywords: 'assembly assemble mate joint bom exploded interference 어셈블리 조립 메이트 조인트 분해도 간섭',
    hint: 'Switch to Assemble workspace for mates, joints, exploded views, and assembly BOM',
    available: () => OK,
  },
  {
    id: 'assembly-bom',
    label: 'Assembly BOM & Parts List',
    icon: 'list',
    group: 'inspect',
    keywords: 'bom bill of materials assembly parts list quantity 어셈블리 부품표 자재명세서 파츠 리스트',
    hint: 'Open the Assembly Bill of Materials (BOM) tab to inspect part quantities and properties',
    available: () => OK,
  },
  {
    id: 'assembly-joints-motion',
    label: 'Joints & Motion',
    icon: 'settings',
    group: 'inspect',
    keywords: 'motion joints kinematics robot mechanism animation play pose dof 어셈블리 조인트 모션 기구학 로봇 관절 구동 애니메이션 자유도',
    hint: 'Open Assemble workspace and activate the Joints & Motion simulation panel',
    available: () => OK,
  },
  {
    id: 'open-parameters',
    label: 'Parameters & Equations',
    icon: 'tune',
    group: 'inspect',
    keywords: 'parameters equations variables formulas sliders expressions driven dimensions 파라미터 변수 수식 슬라이더 치수 매개변수',
    hint: 'Open the Parameters & Equations panel to edit named variables, formulas, and sliders',
    available: () => OK,
  },
  {
    id: 'file-import',
    label: 'Import (STEP / STL / DXF / .bcad)',
    icon: 'folder_open',
    group: 'inspect',
    keywords: 'import open file step stp stl obj iges igs dxf dwg ply xyz csv pts e57 kicad pcb bcad 가져오기 임포트 파일 열기 불러오기 스텝',
    hint: 'Open or import STEP, STL, OBJ, IGES, DXF, DWG, KiCad PCB, or .bcad files',
    available: () => OK,
  },
  {
    id: 'file-new-document',
    label: 'New Document / Part',
    icon: 'add_box',
    group: 'inspect',
    keywords: 'new document part blank empty file create 새 문서 새 파트 빈 문서 새로 만들기',
    hint: 'Create a new blank Part Studio document',
    available: () => OK,
  },
  {
    id: 'file-project-versions',
    label: 'Project Documents & Versions',
    icon: 'history',
    group: 'inspect',
    keywords: 'project documents list versions history switcher 프로젝트 문서 목록 버전 문서 전환',
    hint: 'Browse saved documents, switch projects, and restore versions',
    available: () => OK,
  },
]);

const TARGET_BY_ID: Readonly<Record<string, WorkspacePaletteTarget>> = Object.freeze({
  'workspace-open-drawing': { workspace: 'Draw', subAction: 'open-workspace' },
  'drawing-add-dimension': { workspace: 'Draw', subAction: 'drawing-dimension' },
  'drawing-bom-table': { workspace: 'Draw', subAction: 'drawing-bom' },
  'workspace-open-manufacture': { workspace: 'Manufacture', subAction: 'open-workspace' },
  'manufacture-toolpath': { workspace: 'Manufacture', subAction: 'manufacture-toolpath' },
  'workspace-open-simulate': { workspace: 'Simulate', subAction: 'open-workspace' },
  'simulate-static-stress': { workspace: 'Simulate', subAction: 'simulate-static' },
  'simulate-modal-analysis': { workspace: 'Simulate', subAction: 'simulate-modal' },
  'simulate-buckling-analysis': { workspace: 'Simulate', subAction: 'simulate-buckling' },
  'workspace-open-render': { workspace: 'Render', subAction: 'open-workspace' },
  'render-material-lighting': { workspace: 'Render', subAction: 'render-lighting' },
  'workspace-open-assemble': { workspace: 'Assemble', subAction: 'open-workspace' },
  'assembly-bom': { workspace: 'Assemble', subAction: 'assembly-bom' },
  'assembly-joints-motion': { workspace: 'Assemble', subAction: 'assembly-motion' },
  'open-parameters': { workspace: 'Design', subAction: 'open-parameters' },
  'file-import': { workspace: 'Design', subAction: 'file-import' },
  'file-new-document': { workspace: 'Design', subAction: 'file-new-document' },
  'file-project-versions': { workspace: 'Design', subAction: 'file-project-versions' },
});

export function resolveWorkspacePaletteTarget(commandId: string): WorkspacePaletteTarget | null {
  return TARGET_BY_ID[commandId] ?? null;
}

export function isWorkspacePaletteCommandId(commandId: string): boolean {
  return Object.prototype.hasOwnProperty.call(TARGET_BY_ID, commandId);
}
