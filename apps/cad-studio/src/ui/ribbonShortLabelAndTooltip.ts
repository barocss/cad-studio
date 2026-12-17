const DEFAULT_RIBBON_SHORT_LABELS: Record<string, string> = {
  hollow: 'Hollow',
  'split-bed': 'Split Bed',
  'solid-to-mesh': 'To Mesh',
};

export function resolveRibbonTileLabel(options: {
  commandId: string;
  translatedLabel?: string;
  shortLabels?: Record<string, string>;
}): string {
  const map = options.shortLabels ?? DEFAULT_RIBBON_SHORT_LABELS;
  const shortLabel = map[options.commandId];
  if (shortLabel) {
    return shortLabel;
  }
  return options.translatedLabel ?? options.commandId;
}

export function resolveDisabledToolButtonTooltip(options: {
  disabled: boolean;
  prereqReason?: string;
  reason?: string;
  fallbackLabel?: string;
}): {
  dataTipOff: string | undefined;
  title: string | undefined;
} {
  if (!options.disabled) {
    return { dataTipOff: undefined, title: options.fallbackLabel };
  }
  const activeReason = options.prereqReason?.trim() || options.reason?.trim() || undefined;
  return {
    dataTipOff: activeReason,
    title: activeReason ?? options.fallbackLabel,
  };
}
