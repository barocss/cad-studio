export type PaletteLocale = 'en' | 'ko';

export type StudioWorkspaceId =
  | 'design'
  | 'drawing'
  | 'manufacture'
  | 'simulate'
  | 'render'
  | 'assembly';

export interface PaletteCommandEntry {
  readonly id: string;
  readonly workspace: StudioWorkspaceId;
  readonly labels: Readonly<Record<PaletteLocale, string>>;
  readonly keywords: Readonly<Record<PaletteLocale, readonly string[]>>;
  readonly shortcut?: string;
}

export interface PaletteSearchResult {
  readonly id: string;
  readonly workspace: StudioWorkspaceId;
  readonly label: string;
  readonly shortcut?: string;
  readonly score: number;
}

export const GLOBAL_COMMAND_PALETTE_SHORTCUT = 'Mod+K';

export const CROSS_WORKSPACE_PALETTE_COMMANDS: readonly PaletteCommandEntry[] = [
  {
    id: 'drawing.open-workspace',
    workspace: 'drawing',
    labels: { en: 'Open Drawing Workspace', ko: '도면 작업공간 열기' },
    keywords: {
      en: ['drawing', 'sheet', 'draft', '2d'],
      ko: ['도면', '시트', '2d', 'drawing'],
    },
  },
  {
    id: 'drawing.add-dimension',
    workspace: 'drawing',
    labels: { en: 'Add Drawing Dimension', ko: '도면 치수 추가' },
    keywords: {
      en: ['dimension', 'measure', 'drawing', 'linear'],
      ko: ['치수', '측정', '도면', 'dimension'],
    },
  },
  {
    id: 'manufacture.generate-toolpath',
    workspace: 'manufacture',
    labels: { en: 'Generate Toolpath', ko: '툴패스 생성' },
    keywords: {
      en: ['manufacture', 'cam', 'toolpath', 'cnc', 'machining'],
      ko: ['제조', '툴패스', '가공', 'cam', 'toolpath'],
    },
  },
  {
    id: 'simulate.run-stress',
    workspace: 'simulate',
    labels: { en: 'Run Stress Analysis', ko: '응력 해석 실행' },
    keywords: {
      en: ['simulate', 'simulation', 'stress', 'fea', 'load'],
      ko: ['해석', '응력', '하중', 'fea', 'simulation', 'stress'],
    },
  },
  {
    id: 'simulate.run-buckling',
    workspace: 'simulate',
    labels: { en: 'Run Buckling Analysis', ko: '좌굴 해석 실행' },
    keywords: {
      en: ['buckling', 'simulate', 'fea', 'stability'],
      ko: ['좌굴', '해석', 'fea', '안정성'],
    },
  },
  {
    id: 'simulate.run-modal',
    workspace: 'simulate',
    labels: { en: 'Run Modal Analysis', ko: '모달 해석 실행' },
    keywords: {
      en: ['modal', 'frequency', 'vibration', 'simulate'],
      ko: ['모달', '진동', '고유진동수', '해석'],
    },
  },
  {
    id: 'render.open-workspace',
    workspace: 'render',
    labels: { en: 'Open Render Studio', ko: '렌더 스튜디오 열기' },
    keywords: {
      en: ['render', 'material', 'lighting', 'studio', 'shot'],
      ko: ['렌더', '재질', '조명', '스튜디오', 'render'],
    },
  },
  {
    id: 'assembly.open-bom',
    workspace: 'assembly',
    labels: { en: 'Open Bill of Materials (BOM)', ko: '자재명세서 (BOM) 열기' },
    keywords: {
      en: ['bom', 'bill of materials', 'assembly', 'parts'],
      ko: ['bom', '자재명세서', '부품목록', '어셈블리'],
    },
  },
  {
    id: 'assembly.add-mate',
    workspace: 'assembly',
    labels: { en: 'Add Mate / Joint', ko: '메이트 / 조인트 추가' },
    keywords: {
      en: ['mate', 'joint', 'assembly', 'constraint'],
      ko: ['메이트', '조인트', '어셈블리', '구속'],
    },
  },
  {
    id: 'design.switch-units',
    workspace: 'design',
    labels: { en: 'Switch Units', ko: '단위 전환' },
    keywords: {
      en: ['units', 'mm', 'inch', 'metric'],
      ko: ['단위', 'mm', '인치', '전환'],
    },
  },
];

const WORKSPACE_PALETTE_AVAILABILITY: Readonly<Record<StudioWorkspaceId, boolean>> = {
  design: true,
  drawing: true,
  manufacture: true,
  simulate: true,
  render: true,
  assembly: true,
};

function normalizeQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function isPaletteAvailableInWorkspace(workspace: StudioWorkspaceId): boolean {
  return WORKSPACE_PALETTE_AVAILABILITY[workspace];
}

export function shouldOpenCommandPalette(event: {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}): boolean {
  const hasModifier = Boolean(event.ctrlKey || event.metaKey);
  return hasModifier && !event.shiftKey && event.key.toLowerCase() === 'k';
}

export function searchPaletteCommands(
  query: string,
  locale: PaletteLocale,
  commands: readonly PaletteCommandEntry[] = CROSS_WORKSPACE_PALETTE_COMMANDS,
): readonly PaletteSearchResult[] {
  const normalized = normalizeQuery(query);
  if (!normalized) {
    return commands.map((cmd) => ({
      id: cmd.id,
      workspace: cmd.workspace,
      label: cmd.labels[locale],
      shortcut: cmd.shortcut,
      score: 1,
    }));
  }

  const matches: PaletteSearchResult[] = [];
  for (const cmd of commands) {
    const labelEn = cmd.labels.en.toLowerCase();
    const labelKo = cmd.labels.ko.toLowerCase();
    const allKeywords = [...cmd.keywords.en, ...cmd.keywords.ko].map((kw) => kw.toLowerCase());

    let score = 0;
    if (allKeywords.some((kw) => kw === normalized)) {
      score = 100;
    } else if (labelEn === normalized || labelKo === normalized) {
      score = 95;
    } else if (labelEn.startsWith(normalized) || labelKo.startsWith(normalized)) {
      score = 80;
    } else if (allKeywords.some((kw) => kw.includes(normalized))) {
      score = 70;
    } else if (labelEn.includes(normalized) || labelKo.includes(normalized)) {
      score = 60;
    }

    if (score > 0) {
      matches.push({
        id: cmd.id,
        workspace: cmd.workspace,
        label: cmd.labels[locale],
        shortcut: cmd.shortcut,
        score,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
}
