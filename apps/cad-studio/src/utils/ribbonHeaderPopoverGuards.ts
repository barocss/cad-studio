export type RibbonLocale = 'en' | 'ko';

export type HeaderPopoverId = 'pins' | 'more-tools' | 'live-room' | 'export' | 'settings' | null;

export type RibbonCommandId = string;

export type RibbonBadgeKind = 'prerequisite' | 'feature-type';

export interface RibbonBadgeSpec {
  readonly kind: RibbonBadgeKind;
  readonly slot: 'tooltip-or-subline' | 'pill';
  readonly text: string;
}

export interface PartitionedSolidRibbon {
  readonly domainCommands: readonly RibbonCommandId[];
  readonly utilityCommands: readonly RibbonCommandId[];
}

export const SHARED_RIBBON_UTILITY_IDS: readonly string[] = [
  'move',
  'pattern',
  'combine',
  'plane',
  'inspect',
];

export const RIBBON_UTILITY_LABELS: Record<RibbonLocale, Readonly<Record<string, string>>> = {
  en: {
    move: 'Move / Copy',
    pattern: 'Pattern',
    combine: 'Combine',
    plane: 'Construction plane',
    inspect: 'Inspect',
  },
  ko: {
    move: '이동 / 복사',
    pattern: '패턴',
    combine: '결합',
    plane: '작업 평면',
    inspect: '검사',
  },
};

export function toggleHeaderPopover(
  activePopover: HeaderPopoverId,
  targetPopover: Exclude<HeaderPopoverId, null>,
): HeaderPopoverId {
  return activePopover === targetPopover ? null : targetPopover;
}

export function partitionSolidRibbonCommands(
  commandIds: readonly RibbonCommandId[],
): PartitionedSolidRibbon {
  const utilitySet = new Set(SHARED_RIBBON_UTILITY_IDS);
  const domainCommands: RibbonCommandId[] = [];
  const utilityCommands: RibbonCommandId[] = [];

  for (const id of commandIds) {
    if (utilitySet.has(id)) {
      utilityCommands.push(id);
    } else {
      domainCommands.push(id);
    }
  }

  return {
    domainCommands,
    utilityCommands,
  };
}

export function classifyRibbonBadge(rawBadge: string): RibbonBadgeSpec {
  const trimmed = rawBadge.trim();
  const isLive = /^live$/i.test(trimmed) || trimmed === '라이브';
  if (isLive) {
    return {
      kind: 'feature-type',
      slot: 'pill',
      text: trimmed,
    };
  }
  return {
    kind: 'prerequisite',
    slot: 'tooltip-or-subline',
    text: trimmed,
  };
}

export function getRibbonUtilityLabel(commandId: string, locale: RibbonLocale): string {
  return RIBBON_UTILITY_LABELS[locale][commandId] ?? commandId;
}
