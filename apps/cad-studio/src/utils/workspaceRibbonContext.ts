export type RibbonContextLocale = 'en' | 'ko';

export type RibbonCommandTier = 'primary' | 'advanced';

export type ManufactureSubTabId = 'print' | 'cam' | 'sheet' | 'mold' | 'cost';

export type AssemblyActiveToolId =
  | 'select'
  | 'insert'
  | 'mate'
  | 'joint'
  | 'align'
  | 'bom'
  | 'interference'
  | 'explode';

export interface ContextualRibbonCommand {
  readonly id: string;
  readonly label: Readonly<Record<RibbonContextLocale, string>>;
  readonly tier: RibbonCommandTier;
  readonly active: boolean;
}

const MANUFACTURE_TAB_COMMANDS: Readonly<
  Record<ManufactureSubTabId, readonly Omit<ContextualRibbonCommand, 'active'>[]>
> = {
  print: [
    { id: 'print.slice', label: { en: 'Slice', ko: '슬라이스' }, tier: 'primary' },
    { id: 'print.supports', label: { en: 'Supports', ko: '서포트' }, tier: 'advanced' },
  ],
  cam: [
    { id: 'cam.setup', label: { en: 'CAM Setup', ko: 'CAM 설정' }, tier: 'primary' },
    { id: 'cam.toolpath', label: { en: 'Generate Toolpath', ko: '툴패스 생성' }, tier: 'primary' },
    { id: 'cam.simulate', label: { en: 'Simulate Cut', ko: '가공 시뮬레이션' }, tier: 'advanced' },
  ],
  sheet: [
    { id: 'sheet.nest', label: { en: 'Nesting', ko: '네스팅' }, tier: 'primary' },
    { id: 'sheet.export-dxf', label: { en: 'Export DXF', ko: 'DXF 내보내기' }, tier: 'primary' },
  ],
  mold: [
    { id: 'mold.parting', label: { en: 'Parting Line', ko: '파팅 라인' }, tier: 'primary' },
    { id: 'mold.cavity', label: { en: 'Core / Cavity', ko: '코어 / 캐비티' }, tier: 'advanced' },
  ],
  cost: [
    { id: 'cost.quote', label: { en: 'Instant Quote', ko: '즉시 견적' }, tier: 'primary' },
    { id: 'cost.dfm', label: { en: 'DFM Check', ko: 'DFM 검사' }, tier: 'primary' },
  ],
};

const SIMULATE_COMMANDS: readonly Omit<ContextualRibbonCommand, 'active'>[] = [
  { id: 'sim.study', label: { en: 'Study Type', ko: '해석 유형' }, tier: 'primary' },
  { id: 'sim.load', label: { en: 'Add Load', ko: '하중 추가' }, tier: 'primary' },
  { id: 'sim.constraint', label: { en: 'Add Constraint', ko: '구속 추가' }, tier: 'primary' },
  { id: 'sim.mesh', label: { en: 'Mesh Settings', ko: '메시 설정' }, tier: 'advanced' },
  { id: 'sim.solve', label: { en: 'Run Solve', ko: '해석 실행' }, tier: 'primary' },
];

const ASSEMBLY_COMMANDS: readonly (Omit<ContextualRibbonCommand, 'active'> & {
  readonly toolId: AssemblyActiveToolId;
})[] = [
  { id: 'asm.insert', toolId: 'insert', label: { en: 'Insert Part', ko: '부품 삽입' }, tier: 'primary' },
  { id: 'asm.mate', toolId: 'mate', label: { en: 'Mate', ko: '메이트' }, tier: 'primary' },
  { id: 'asm.joint', toolId: 'joint', label: { en: 'Joint', ko: '조인트' }, tier: 'primary' },
  { id: 'asm.align', toolId: 'align', label: { en: 'Align', ko: '정렬' }, tier: 'primary' },
  { id: 'asm.bom', toolId: 'bom', label: { en: 'BOM', ko: 'BOM' }, tier: 'advanced' },
  { id: 'asm.interference', toolId: 'interference', label: { en: 'Interference', ko: '간섭 검사' }, tier: 'advanced' },
  { id: 'asm.explode', toolId: 'explode', label: { en: 'Explode', ko: '분해 뷰' }, tier: 'advanced' },
];

export function resolveManufactureRibbonCommands(
  subTab: ManufactureSubTabId,
  activeCommandId: string | null = null,
): readonly ContextualRibbonCommand[] {
  return MANUFACTURE_TAB_COMMANDS[subTab].map((cmd) => ({
    ...cmd,
    active: cmd.id === activeCommandId,
  }));
}

export function resolveSimulateRibbonCommands(
  activeCommandId: string | null = null,
): readonly ContextualRibbonCommand[] {
  return SIMULATE_COMMANDS.map((cmd) => ({
    ...cmd,
    active: cmd.id === activeCommandId,
  }));
}

export function resolveAssemblyRibbonCommands(
  activeTool: AssemblyActiveToolId,
): readonly ContextualRibbonCommand[] {
  return ASSEMBLY_COMMANDS.map(({ toolId, ...cmd }) => ({
    ...cmd,
    active: toolId === activeTool,
  }));
}
