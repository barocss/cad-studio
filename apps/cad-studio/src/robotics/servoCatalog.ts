export interface HobbyServoSpec {
  readonly id: string;
  readonly label: string;
  readonly category: 'micro' | 'standard' | 'high-torque';
  readonly bodyWidthMm: number;
  readonly bodyLengthMm: number;
  readonly bodyHeightMm: number;
  readonly mountingEarSpanMm: number;
  readonly shaftOffsetMm: number;
  readonly stallTorqueKgCm: number;
  readonly massG: number;
}

export interface ServoBracketDraft {
  readonly servoId: string;
  readonly partName: string;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly wallThicknessMm: number;
  readonly clearanceMm: number;
  readonly mateReady: true;
  readonly suggestedMountFace: 'bottom' | 'front';
}

export const HOBBY_SERVO_CATALOG: readonly HobbyServoSpec[] = Object.freeze([
  {
    id: 'micro-9g',
    label: 'Micro 9g Servo',
    category: 'micro',
    bodyWidthMm: 12.2,
    bodyLengthMm: 22.8,
    bodyHeightMm: 22.7,
    mountingEarSpanMm: 32.2,
    shaftOffsetMm: 6.1,
    stallTorqueKgCm: 1.8,
    massG: 9,
  },
  {
    id: 'metal-micro-13g',
    label: 'Metal-Gear Micro 13g Servo',
    category: 'micro',
    bodyWidthMm: 12.5,
    bodyLengthMm: 23.0,
    bodyHeightMm: 24.5,
    mountingEarSpanMm: 32.5,
    shaftOffsetMm: 6.2,
    stallTorqueKgCm: 3.5,
    massG: 13.4,
  },
  {
    id: 'standard-55g',
    label: 'Standard 55g Servo',
    category: 'standard',
    bodyWidthMm: 20.0,
    bodyLengthMm: 40.7,
    bodyHeightMm: 39.5,
    mountingEarSpanMm: 54.0,
    shaftOffsetMm: 10.0,
    stallTorqueKgCm: 11.0,
    massG: 55,
  },
  {
    id: 'high-torque-64g',
    label: 'High-Torque Metal 64g Servo',
    category: 'high-torque',
    bodyWidthMm: 20.2,
    bodyLengthMm: 40.8,
    bodyHeightMm: 40.5,
    mountingEarSpanMm: 55.0,
    shaftOffsetMm: 10.1,
    stallTorqueKgCm: 25.0,
    massG: 64,
  },
]);

/** Filters the built-in servo catalog by category and/or minimum stall torque. */
export function filterServoCatalog(filter: {
  readonly category?: HobbyServoSpec['category'];
  readonly minTorqueKgCm?: number;
  readonly query?: string;
} = {}): readonly HobbyServoSpec[] {
  const q = filter.query?.trim().toLowerCase() ?? '';
  return HOBBY_SERVO_CATALOG.filter(servo => {
    if (filter.category && servo.category !== filter.category) return false;
    if (filter.minTorqueKgCm !== undefined && servo.stallTorqueKgCm < filter.minTorqueKgCm) return false;
    if (q && !servo.label.toLowerCase().includes(q) && !servo.id.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Finds a servo specification by ID. */
export function findServoById(servoId: string): HobbyServoSpec | undefined {
  return HOBBY_SERVO_CATALOG.find(s => s.id === servoId);
}

/** Builds a mate-ready mounting bracket draft payload for a selected hobby servo. */
export function buildServoBracketDraft(
  servoId: string,
  options: { readonly wallThicknessMm?: number; readonly clearanceMm?: number; readonly mountFace?: 'bottom' | 'front' } = {},
): ServoBracketDraft | null {
  const servo = findServoById(servoId);
  if (!servo) return null;
  const wallThicknessMm = Math.max(1.2, options.wallThicknessMm ?? 2.5);
  const clearanceMm = Math.max(0.1, options.clearanceMm ?? 0.3);
  return {
    servoId: servo.id,
    partName: `${servo.label} Bracket`,
    widthMm: Math.round((servo.bodyWidthMm + clearanceMm * 2 + wallThicknessMm * 2) * 100) / 100,
    depthMm: Math.round((servo.mountingEarSpanMm + wallThicknessMm * 2) * 100) / 100,
    heightMm: Math.round((servo.bodyHeightMm + wallThicknessMm) * 100) / 100,
    wallThicknessMm,
    clearanceMm,
    mateReady: true,
    suggestedMountFace: options.mountFace ?? 'bottom',
  };
}
