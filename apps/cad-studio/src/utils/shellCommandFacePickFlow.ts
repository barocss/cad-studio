export type ShellCommandEntry = 'ribbon' | 'inspector';

export type ShellCommandPhase = 'picking-open-faces' | 'previewing' | 'applied' | 'cancelled';

export interface ShellCommandSession {
  readonly active: boolean;
  readonly entry: ShellCommandEntry;
  readonly phase: ShellCommandPhase;
  readonly openFaceIds: readonly string[];
  readonly thicknessMm: number;
  readonly previewVisible: boolean;
}

export function startShellCommand(
  entry: ShellCommandEntry,
  initialThicknessMm = 2,
): ShellCommandSession {
  const safeThickness =
    Number.isFinite(initialThicknessMm) && initialThicknessMm > 0 ? initialThicknessMm : 2;
  return {
    active: true,
    entry,
    phase: 'picking-open-faces',
    openFaceIds: [],
    thicknessMm: safeThickness,
    previewVisible: false,
  };
}

export function registerShellOpenFacePick(
  session: ShellCommandSession,
  faceId: string,
): ShellCommandSession {
  if (!session.active) {
    return session;
  }
  const trimmed = faceId.trim();
  if (!trimmed) {
    return session;
  }
  const nextFaces = session.openFaceIds.includes(trimmed)
    ? session.openFaceIds.filter((id) => id !== trimmed)
    : [...session.openFaceIds, trimmed];

  return {
    ...session,
    active: true,
    phase: nextFaces.length > 0 ? 'previewing' : 'picking-open-faces',
    openFaceIds: nextFaces,
    previewVisible: nextFaces.length > 0,
  };
}

export function shouldKeepShellActiveOnFaceClick(
  session: ShellCommandSession,
): boolean {
  return session.active && (session.phase === 'picking-open-faces' || session.phase === 'previewing');
}

export function applyShellCommand(session: ShellCommandSession): ShellCommandSession {
  if (!session.active || session.openFaceIds.length === 0) {
    return session;
  }
  return {
    ...session,
    active: false,
    phase: 'applied',
    previewVisible: false,
  };
}

export function cancelShellCommand(session: ShellCommandSession): ShellCommandSession {
  return {
    ...session,
    active: false,
    phase: 'cancelled',
    previewVisible: false,
  };
}
