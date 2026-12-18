import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type RibbonLocale = StudioLocale;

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

const UTILITY_I18N_KEYS: Readonly<Record<string, 'ribbon.utility.move' | 'ribbon.utility.pattern' | 'ribbon.utility.combine' | 'ribbon.utility.plane' | 'ribbon.utility.inspect'>> = {
  move: 'ribbon.utility.move',
  pattern: 'ribbon.utility.pattern',
  combine: 'ribbon.utility.combine',
  plane: 'ribbon.utility.plane',
  inspect: 'ribbon.utility.inspect',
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
  if (!trimmed) {
    throw new RangeError('rawBadge must be a non-empty string.');
  }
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
  const key = UTILITY_I18N_KEYS[commandId];
  return key ? studioT(locale, key) : commandId;
}
