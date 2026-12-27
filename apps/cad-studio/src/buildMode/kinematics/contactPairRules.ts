const DRIVE_BELT_LABEL_RE = /(?:^|[._\s-])(belt|belt_loop|serpentine|timing_belt|v_belt|drive_belt)(?:$|[._\s-])/i;
const PULLEY_GROOVE_LABEL_RE = /(?:^|[._\s-])(pulley|sheave|idler|tensioner|groove|damper|crank_pulley|crank_damper|main_damper|harmonic)(?:$|[._\s-])/i;

/**
 * Returns true when two rigid bodies represent an intentional drive-belt wrapping
 * around a pulley/sheave/idler groove (shared across Gate 2 and Gate 3).
 */
export function isBeltPulleyContactPair(labelA: string, labelB: string): boolean {
  if (!labelA || !labelB || labelA === labelB) return false;
  return (
    (DRIVE_BELT_LABEL_RE.test(labelA) && PULLEY_GROOVE_LABEL_RE.test(labelB))
    || (DRIVE_BELT_LABEL_RE.test(labelB) && PULLEY_GROOVE_LABEL_RE.test(labelA))
  );
}
