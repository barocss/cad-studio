export type ModelCommandLocale = 'en' | 'ko';

export interface RibbonCommandEntry {
  id: string;
  domain: 'surface' | 'solid' | 'parts' | 'sketch';
  labels: Record<ModelCommandLocale, string>;
}

export const ADDITIONAL_MODEL_COMMANDS: RibbonCommandEntry[] = [
  {
    id: 'rail-revolve',
    domain: 'surface',
    labels: { en: 'Rail Revolve', ko: '레일 회전' },
  },
  {
    id: 'direct-move-edge',
    domain: 'solid',
    labels: { en: 'Move Edge', ko: '모서리 이동' },
  },
  {
    id: 'worm-wheel',
    domain: 'parts',
    labels: { en: 'Worm Wheel', ko: '웜 휠' },
  },
  {
    id: 'fit-class',
    domain: 'sketch',
    labels: { en: 'Fit Class', ko: '끼워맞춤 등급' },
  },
  {
    id: 'fit-pair',
    domain: 'sketch',
    labels: { en: 'Fit Pair', ko: '끼워맞춤 쌍' },
  },
];

export function listAdditionalModelCommandsByDomain(
  domain: RibbonCommandEntry['domain'],
): RibbonCommandEntry[] {
  return ADDITIONAL_MODEL_COMMANDS.filter((entry) => entry.domain === domain);
}

export function getAdditionalModelCommandLabel(
  commandId: string,
  locale: ModelCommandLocale,
): string {
  const entry = ADDITIONAL_MODEL_COMMANDS.find((item) => item.id === commandId);
  return entry ? entry.labels[locale] : commandId;
}
