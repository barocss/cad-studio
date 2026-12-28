import type { Command } from '@barocss/cad-model/app';
import type { StudioWorkspace } from './workspaceIa';

const OK = { ok: true } as const;

export type WorkspacePaletteSubAction =
  | 'open-workspace'
  | 'open-parameters'
  | 'open-design-table'
  | 'open-bom-tab'
  | 'drawing-dimension'
  | 'drawing-bom'
  | 'drawing-note'
  | 'drawing-gdt-frame'
  | 'drawing-datum-target'
  | 'drawing-surface-roughness'
  | 'manufacture-toolpath'
  | 'manufacture-mould-split'
  | 'simulate-static'
  | 'simulate-modal'
  | 'simulate-buckling'
  | 'simulate-thermal'
  | 'render-lighting'
  | 'assembly-bom'
  | 'assembly-motion'
  | 'robot-tcp-ik'
  | 'robot-export-urdf'
  | 'robot-workspace'
  | 'robot-sensor-frames'
  | 'robot-actuator-inertia'
  | 'robot-open-samples'
  | 'labs-robotics'
  | 'labs-ecad-harness'
  | 'ecad-auto-enclosure'
  | 'ecad-fit-check'
  | 'file-import'
  | 'file-new-document'
  | 'file-project-versions'
  | 'export-step'
  | 'export-stl'
  | 'export-3mf'
  | 'export-dxf'
  | 'export-obj'
  | 'export-glb'
  | 'export-drawing-pdf'
  | 'export-drawing-svg'
  | 'export-send-to-slicer'
  | 'export-pack-and-go'
  | 'export-release-bundle';

export interface WorkspacePaletteTarget {
  readonly workspace: StudioWorkspace;
  readonly subAction: WorkspacePaletteSubAction;
}

export const WORKSPACE_PALETTE_COMMAND_EVENT = 'barocss:workspace-command';

let pendingDrawPaletteTarget: WorkspacePaletteTarget | null = null;

export function queuePendingDrawPaletteTarget(target: WorkspacePaletteTarget): void {
  pendingDrawPaletteTarget = target.workspace === 'Draw' ? target : null;
}

export function consumePendingDrawPaletteTarget(): WorkspacePaletteTarget | null {
  const next = pendingDrawPaletteTarget;
  pendingDrawPaletteTarget = null;
  return next;
}

export const WORKSPACE_PALETTE_COMMANDS: readonly Command[] = Object.freeze([
  {
    id: 'workspace-open-drawing',
    label: 'Open 2D Drawing',
    icon: 'drafting',
    group: 'inspect',
    keywords: 'drawing 2d sheet drafting blueprint view gdt datum surface finish roughness note 도면 2d 도면 도면 열기 도면 시트 투상도 기하공차 데이텀 거칠기 표면 거칠기 노트 주석',
    hint: 'Switch to the 2D Drawing workspace for orthographic views, dimensions, and title blocks',
    available: () => OK,
  },
  {
    id: 'drawing-add-dimension',
    label: 'Drawing Dimension',
    icon: 'measure',
    group: 'inspect',
    keywords: 'drawing dimension smart dimension linear radial diameter gdt gd&t tolerance datum surface finish roughness note callout 도면 치수 치수 기입 도면 치수 기하공차 공차 데이텀 거칠기 표면 거칠기 노트 주석',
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
    id: 'drawing-add-note',
    label: 'Drawing Note',
    icon: 'notes',
    group: 'inspect',
    keywords: 'drawing note text callout leader annotation 도면 노트 주석 텍스트 지시선',
    hint: 'Open 2D Drawing and activate the Note tool to place annotations or leaders',
    available: () => OK,
  },
  {
    id: 'drawing-gdt-frame',
    label: 'GD&T Control Frame',
    icon: 'straighten',
    group: 'inspect',
    keywords: 'gdt gd&t geometric tolerance control frame fcf position flatness perpendicularity 기하공차 프레임 공차 위치도 평면도 직각도',
    hint: 'Open 2D Drawing Checks tab to place or inspect GD&T feature control frames',
    available: () => OK,
  },
  {
    id: 'drawing-datum-target',
    label: 'Datum Target',
    icon: 'adjust',
    group: 'inspect',
    keywords: 'datum target a1 point line area symbol 데이텀 타깃 기준점 기준선 기호',
    hint: 'Open 2D Drawing and activate the Datum Target tool on orthographic views',
    available: () => OK,
  },
  {
    id: 'drawing-surface-roughness',
    label: 'Surface Roughness',
    icon: 'texture',
    group: 'inspect',
    keywords: 'surface finish roughness ra rz texture machining symbol 표면 거칠기 거칠기 조도 가공 기호',
    hint: 'Open 2D Drawing Sheet tab and expand the Surface Roughness callout panel',
    available: () => OK,
  },
  {
    id: 'workspace-open-manufacture',
    label: 'Open Manufacture (CAM)',
    icon: 'precision_manufacturing',
    group: 'inspect',
    keywords: 'manufacture cam cnc machining 3d print milling turning mold mould parting parting line tool post simulation 제조 가공 제조 작업공간 금형 파팅 파팅 라인 금형 분할 공구 포스트 절삭 시뮬레이션 시뮬레이션',
    hint: 'Switch to Manufacture workspace for CNC toolpaths, 3D printing, and DFM cost estimation',
    available: () => OK,
  },
  {
    id: 'manufacture-toolpath',
    label: 'Generate CAM Toolpath',
    icon: 'precision_manufacturing',
    group: 'inspect',
    keywords: 'toolpath cam gcode g-code cnc mill milling pocket contour manufacture tool post simulation 툴패스 가공 경로 제조 g코드 공구 포스트 절삭 시뮬레이션 시뮬레이션',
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
    id: 'simulate-thermal-conduction',
    label: '3D Thermal Conduction Analysis',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'thermal heat conduction temperature steady convection fea simulation 열 열전달 온도 전도 대류 열해석 해석',
    hint: 'Open Simulate workspace in 3D Thermal Conduction analysis mode',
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
    keywords: 'motion joints kinematics robot mechanism animation play pose dof urdf mjcf sdf usd ik revolute slider hinge 어셈블리 조인트 회전 조인트 미끄럼 슬라이더 힌지 모션 기구학 로봇 관절 구동 애니메이션 자유도',
    hint: 'Open Assemble workspace and activate the Joints & Motion simulation panel',
    available: () => OK,
  },
  {
    id: 'robot-tcp-ik',
    label: 'TCP Inverse Kinematics (IK)',
    icon: 'settings',
    group: 'inspect',
    keywords: 'ik inverse kinematics tcp robot joint target pose dh 역기구학 로봇 조인트 목표 자세',
    hint: 'Open Assembly Joints & TCP Inverse Kinematics (IK) target solver',
    available: () => OK,
  },
  {
    id: 'robot-export-urdf-mjcf',
    label: 'Export URDF / MJCF',
    icon: 'download',
    group: 'inspect',
    keywords: 'urdf mjcf sdf usd mujoco gazebo robot export kinematics inertia 내보내기 로봇 시뮬레이션',
    hint: 'Open Assembly Joints to export URDF, MJCF, SDF, or USD robot descriptions',
    available: () => OK,
  },
  {
    id: 'robot-workspace-analysis',
    label: 'Robot Workspace Analysis',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'workspace reach manipulability voxel robot kinematics 작업공간 도달범위 조작도 로봇 해석',
    hint: 'Open Assembly Joints & Workspace reach/manipulability analysis',
    available: () => OK,
  },
  {
    id: 'robot-sensor-frames',
    label: 'Sensor & Tool Frames (TCP)',
    icon: 'settings',
    group: 'inspect',
    keywords: 'sensor camera lidar imu tcp tool frame robot link 센서 카메라 라이다 도구 프레임 로봇',
    hint: 'Attach and inspect Camera, LiDAR, IMU, and TCP frames on assembly links',
    available: () => OK,
  },
  {
    id: 'robot-actuator-inertia',
    label: 'Actuator & SI Inertia Tensor',
    icon: 'tune',
    group: 'inspect',
    keywords: 'actuator gear ratio damping friction estop inertia tensor com robot 액추에이터 기어비 감쇠 마찰 관성 관성 텐서 로봇',
    hint: 'Configure joint actuator dynamics (gear ratio, damping, control mode) and 6-component SI inertia',
    available: () => OK,
  },
  {
    id: 'robot-open-samples',
    label: 'Built-in Robot Samples',
    icon: 'folder_open',
    group: 'inspect',
    keywords: 'robot sample arm-6r scara pan-tilt gripper gantry four-bar urdf mjcf 로봇 샘플 예제',
    hint: 'Open built-in robot assemblies (6R arm, SCARA, Pan-Tilt, Gripper, Gantry)',
    available: () => OK,
  },
  {
    id: 'labs-robotics-urdf-ik',
    label: 'Validation Labs: Robotics URDF & IK',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'labs robotics urdf mjcf ik validation demo 검증 랩 로보틱스 역기구학',
    hint: 'Open Validation Labs for Robotics URDF, MJCF, and IK verification',
    available: () => OK,
  },
  {
    id: 'labs-ecad-harness',
    label: 'Validation Labs: ECAD & Wire Harness',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'ecad pcb kicad idf emn emp harness nailboard standoff keepout enclosure 기판 인클로저 하네스 스탠드오프 킵아웃 검증 랩',
    hint: 'Open Validation Labs for KiCad PCB, IDF, panel connector cutouts, and wire harness nailboards',
    available: () => OK,
  },
  {
    id: 'ecad-auto-enclosure',
    label: 'Auto-Generate PCB Enclosure (Standoffs & Cutouts)',
    icon: 'cad-shell',
    group: 'inspect',
    keywords: 'ecad pcb kicad idf auto enclosure tray standoff mounting cutout keepout 기판 인클로저 자동 인클로저 스탠드오프 컷아웃 킵아웃',
    hint: 'Generate a parametric enclosure tray with mounting standoffs and connector cutouts from the loaded PCB',
    available: () => OK,
  },
  {
    id: 'ecad-fit-check',
    label: 'PCB–Enclosure Fit Check',
    icon: 'analytics',
    group: 'inspect',
    keywords: 'ecad pcb kicad idf enclosure fit check clearance interference keepout mounting hole 기판 인클로저 정합 검사 간섭 클리어런스 킵아웃',
    hint: 'Run mechanical fit check between the loaded PCB, mounting standoffs, lid clearance, and connector cutouts',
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
    id: 'open-design-table',
    label: 'Configurations & Design Table',
    icon: 'table_chart',
    group: 'inspect',
    keywords: 'configurations config design table variants family part configuration suppress 구성 파트 구성 설계 테이블 변형 패밀리 억제',
    hint: 'Open Configurations & Design Table to manage part variants, parameter sets, and feature suppression',
    available: () => OK,
  },
  {
    id: 'open-bom-tab',
    label: 'Variables & BOM Tab',
    icon: 'list',
    group: 'inspect',
    keywords: 'variables bom tab b 변수 bom 탭 자재명세서 변수·bom',
    hint: 'Switch to or open the Variables & BOM document tab',
    available: () => OK,
  },
  {
    id: 'file-import',
    label: 'Import (STEP / STL / DXF / KiCad PCB / IDF / .bcad)',
    icon: 'folder_open',
    group: 'inspect',
    keywords: 'import open file step stp stl 3mf obj svg iges igs dxf dwg ply xyz csv pts e57 kicad pcb ecad idf emn emp bcad urdf mjcf xml robot 기판 가져오기 임포트 파일 열기 불러오기 스텝 로봇',
    hint: 'Open STEP, STL, 3MF, DXF, KiCad PCB (.kicad_pcb), IDF (.emn/.idf), or .bcad files',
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
  {
    id: 'export-step',
    label: 'Export STEP',
    icon: 'deployed_code_update',
    group: 'inspect',
    keywords: 'export step stp ap214 ap242 brep solid cad download 내보내기 스텝 솔리드 다운로드',
    hint: 'Export exact B-Rep solid and assembly geometry as STEP (.step)',
    available: () => OK,
  },
  {
    id: 'export-stl',
    label: 'Export STL',
    icon: 'download',
    group: 'inspect',
    keywords: 'export stl mesh 3d print binary ascii cfd download 내보내기 메시 메쉬 3d 프린트 다운로드',
    hint: 'Export triangle mesh as Binary or ASCII STL (.stl)',
    available: () => OK,
  },
  {
    id: 'export-3mf',
    label: 'Export 3MF',
    icon: 'print',
    group: 'inspect',
    keywords: 'export 3mf slicer color material 3d print download 내보내기 슬라이서 컬러 재질 3d 프린트',
    hint: 'Export multi-material 3MF package with colours and thumbnail (.3mf)',
    available: () => OK,
  },
  {
    id: 'export-dxf',
    label: 'Export DXF',
    icon: 'polyline',
    group: 'inspect',
    keywords: 'export dxf 2d laser cut profile projection xy xz yz 내보내기 2d 레이저 커팅 프로파일 투영',
    hint: 'Export 1:1 mm 2D CAD profiles or projected solid loops as DXF (.dxf)',
    available: () => OK,
  },
  {
    id: 'export-obj',
    label: 'Export OBJ',
    icon: 'deployed_code',
    group: 'inspect',
    keywords: 'export obj wavefront mesh 3d download 내보내기 메시 웨이브프론트',
    hint: 'Export visible bodies as Wavefront OBJ mesh (.obj)',
    available: () => OK,
  },
  {
    id: 'export-glb',
    label: 'Export GLB',
    icon: 'view_in_ar',
    group: 'inspect',
    keywords: 'export glb gltf 3d mesh web viewer download 내보내기 3d 메시 글TF',
    hint: 'Export visible bodies as binary glTF 2.0 (.glb)',
    available: () => OK,
  },
  {
    id: 'export-drawing-pdf',
    label: 'Export Drawing PDF',
    icon: 'download',
    group: 'inspect',
    keywords: 'export pdf drawing sheet print 2d blueprint 내보내기 도면 pdf 출력 시트',
    hint: 'Export the 2D Drawing sheet as vector PDF (.pdf)',
    available: () => OK,
  },
  {
    id: 'export-drawing-svg',
    label: 'Export Drawing SVG',
    icon: 'download',
    group: 'inspect',
    keywords: 'export svg drawing vector sheet 2d blueprint 내보내기 도면 svg 벡터 시트',
    hint: 'Export the 2D Drawing sheet as 1:1 vector SVG (.svg)',
    available: () => OK,
  },
  {
    id: 'export-send-to-slicer',
    label: 'Send to Slicer',
    icon: 'print',
    group: 'inspect',
    keywords: 'export send slicer 3mf stl 3d print handoff 슬라이서로 보내기 슬라이서 전송 내보내기 3d 프린트',
    hint: 'Export bed-oriented 3MF or STL and hand off to your configured 3D printer slicer',
    available: () => OK,
  },
  {
    id: 'export-pack-and-go',
    label: 'Pack & Go (.bcad-pkg.zip)',
    icon: 'inventory_2',
    group: 'inspect',
    keywords: 'export pack and go zip archive project bundle 내보내기 패키지 프로젝트 아카이브',
    hint: 'Self-contained project archive (parts, drawings, canvases, materials & plugins.lock)',
    available: () => OK,
  },
  {
    id: 'export-release-bundle',
    label: 'Release Evidence Bundle',
    icon: 'verified',
    group: 'inspect',
    keywords: 'export release evidence bundle audit zip 내보내기 릴리즈 증적 패키지',
    hint: 'Export signed release evidence bundle with STEP, BOM, and verification artifacts',
    available: () => OK,
  },
  {
    id: 'manufacture-mould-split',
    label: 'Mould Core / Cavity Split',
    icon: 'mould',
    group: 'modify',
    keywords: 'mould mold core cavity parting line halves split 금형 코어 캐비티 파팅 파팅 라인 상하형 금형 분할',
    hint: 'Open Manufacture Mould analysis to compute parting line and core/cavity halves',
    available: () => OK,
  },
]);

const TARGET_BY_ID: Readonly<Record<string, WorkspacePaletteTarget>> = Object.freeze({
  'workspace-open-drawing': { workspace: 'Draw', subAction: 'open-workspace' },
  'drawing-add-dimension': { workspace: 'Draw', subAction: 'drawing-dimension' },
  'drawing-bom-table': { workspace: 'Draw', subAction: 'drawing-bom' },
  'drawing-add-note': { workspace: 'Draw', subAction: 'drawing-note' },
  'drawing-gdt-frame': { workspace: 'Draw', subAction: 'drawing-gdt-frame' },
  'drawing-datum-target': { workspace: 'Draw', subAction: 'drawing-datum-target' },
  'drawing-surface-roughness': { workspace: 'Draw', subAction: 'drawing-surface-roughness' },
  'workspace-open-manufacture': { workspace: 'Manufacture', subAction: 'open-workspace' },
  'manufacture-toolpath': { workspace: 'Manufacture', subAction: 'manufacture-toolpath' },
  'manufacture-mould-split': { workspace: 'Manufacture', subAction: 'manufacture-mould-split' },
  'workspace-open-simulate': { workspace: 'Simulate', subAction: 'open-workspace' },
  'simulate-static-stress': { workspace: 'Simulate', subAction: 'simulate-static' },
  'simulate-modal-analysis': { workspace: 'Simulate', subAction: 'simulate-modal' },
  'simulate-buckling-analysis': { workspace: 'Simulate', subAction: 'simulate-buckling' },
  'simulate-thermal-conduction': { workspace: 'Simulate', subAction: 'simulate-thermal' },
  'workspace-open-render': { workspace: 'Render', subAction: 'open-workspace' },
  'render-material-lighting': { workspace: 'Render', subAction: 'render-lighting' },
  'workspace-open-assemble': { workspace: 'Assemble', subAction: 'open-workspace' },
  'assembly-bom': { workspace: 'Assemble', subAction: 'assembly-bom' },
  'assembly-joints-motion': { workspace: 'Assemble', subAction: 'assembly-motion' },
  'robot-tcp-ik': { workspace: 'Assemble', subAction: 'robot-tcp-ik' },
  'robot-export-urdf-mjcf': { workspace: 'Assemble', subAction: 'robot-export-urdf' },
  'robot-workspace-analysis': { workspace: 'Assemble', subAction: 'robot-workspace' },
  'robot-sensor-frames': { workspace: 'Assemble', subAction: 'robot-sensor-frames' },
  'robot-actuator-inertia': { workspace: 'Assemble', subAction: 'robot-actuator-inertia' },
  'robot-open-samples': { workspace: 'Assemble', subAction: 'robot-open-samples' },
  'labs-robotics-urdf-ik': { workspace: 'Assemble', subAction: 'labs-robotics' },
  'labs-ecad-harness': { workspace: 'Design', subAction: 'labs-ecad-harness' },
  'ecad-auto-enclosure': { workspace: 'Design', subAction: 'ecad-auto-enclosure' },
  'ecad-fit-check': { workspace: 'Design', subAction: 'ecad-fit-check' },
  'open-parameters': { workspace: 'Design', subAction: 'open-parameters' },
  'open-design-table': { workspace: 'Design', subAction: 'open-design-table' },
  'open-bom-tab': { workspace: 'Design', subAction: 'open-bom-tab' },
  'file-import': { workspace: 'Design', subAction: 'file-import' },
  'file-new-document': { workspace: 'Design', subAction: 'file-new-document' },
  'file-project-versions': { workspace: 'Design', subAction: 'file-project-versions' },
  'export-step': { workspace: 'Design', subAction: 'export-step' },
  'export-stl': { workspace: 'Design', subAction: 'export-stl' },
  'export-3mf': { workspace: 'Design', subAction: 'export-3mf' },
  'export-dxf': { workspace: 'Design', subAction: 'export-dxf' },
  'export-obj': { workspace: 'Design', subAction: 'export-obj' },
  'export-glb': { workspace: 'Design', subAction: 'export-glb' },
  'export-drawing-pdf': { workspace: 'Draw', subAction: 'export-drawing-pdf' },
  'export-drawing-svg': { workspace: 'Draw', subAction: 'export-drawing-svg' },
  'export-send-to-slicer': { workspace: 'Design', subAction: 'export-send-to-slicer' },
  'export-pack-and-go': { workspace: 'Design', subAction: 'export-pack-and-go' },
  'export-release-bundle': { workspace: 'Design', subAction: 'export-release-bundle' },
});

export function resolveWorkspacePaletteTarget(commandId: string): WorkspacePaletteTarget | null {
  return TARGET_BY_ID[commandId] ?? null;
}

export function isWorkspacePaletteCommandId(commandId: string): boolean {
  return Object.prototype.hasOwnProperty.call(TARGET_BY_ID, commandId);
}
