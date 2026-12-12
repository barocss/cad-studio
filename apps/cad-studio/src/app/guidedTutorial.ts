export type GuidedTutorialStepId =
  | 'sketch'
  | 'constrain'
  | 'extrude'
  | 'fillet'
  | 'shell'
  | 'export';

export interface GuidedTutorialStepDef {
  id: GuidedTutorialStepId;
  order: number;
  title: string;
  shortTitle: string;
  estSeconds: number;
  shortcut?: string;
  instruction: string;
  hint: string;
  actionLabel: string;
}

export interface GuidedTutorialSnapshot {
  /** Number of 2D sketch entities (lines, arcs, circles, rectangles, splines) across document or active sketch */
  sketchEntityCount: number;
  /** Number of applied 2D sketch constraints or driving dimensions */
  sketchConstraintCount: number;
  /** Whether a sketch session is currently open */
  sketchActive: boolean;
  /** Feature node kinds present in the current document (e.g. 'extrude', 'fillet', 'shell') */
  featureKinds: readonly string[];
  /** Number of STEP / DXF exports completed during the session */
  exportCount: number;
}

export interface GuidedTutorialStepStatus {
  step: GuidedTutorialStepDef;
  completed: boolean;
  autoCompleted: boolean;
  active: boolean;
}

export interface GuidedTutorialProgress {
  steps: GuidedTutorialStepStatus[];
  completedCount: number;
  totalCount: number;
  percent: number;
  remainingSeconds: number;
  allCompleted: boolean;
  activeStepId: GuidedTutorialStepId | null;
}

export const GUIDED_TUTORIAL_STORAGE_KEY = 'barocss.studio.guidedTutorial.dismissed.v1';

export const GUIDED_TUTORIAL_STEPS: readonly GuidedTutorialStepDef[] = [
  {
    id: 'sketch',
    order: 1,
    title: 'Draw a 2D Sketch',
    shortTitle: 'Sketch',
    estSeconds: 35,
    shortcut: 'S',
    instruction: 'Start a sketch on any plane and draw a closed rectangle or circle.',
    hint: 'Click Sketch (or press S), pick the Top plane, and drag a Rectangle.',
    actionLabel: 'Start Sketch',
  },
  {
    id: 'constrain',
    order: 2,
    title: 'Add a Dimension or Constraint',
    shortTitle: 'Constrain',
    estSeconds: 30,
    shortcut: 'D',
    instruction: 'Lock at least one edge length, radius, or geometric relation.',
    hint: 'Press D (Dimension), click a sketch segment, and type an exact size (e.g. 60 mm).',
    actionLabel: 'Add Dimension',
  },
  {
    id: 'extrude',
    order: 3,
    title: 'Extrude into 3D Solid',
    shortTitle: 'Extrude',
    estSeconds: 30,
    shortcut: 'E',
    instruction: 'Turn your closed profile into a 3D solid body.',
    hint: 'Finish the sketch, press E, and drag the depth arrow or enter 30 mm.',
    actionLabel: 'Extrude',
  },
  {
    id: 'fillet',
    order: 4,
    title: 'Round Edges with Fillet',
    shortTitle: 'Fillet',
    estSeconds: 30,
    shortcut: 'F',
    instruction: 'Select one or more sharp edges and apply a smooth fillet radius.',
    hint: 'Click Fillet (F), pick top or vertical edges, and set radius (e.g. 4 mm).',
    actionLabel: 'Apply Fillet',
  },
  {
    id: 'shell',
    order: 5,
    title: 'Hollow Out with Shell',
    shortTitle: 'Shell',
    estSeconds: 30,
    instruction: 'Remove the top face and create uniform wall thickness.',
    hint: 'Click Shell, select the top planar face to open, and set wall thickness to 2 mm.',
    actionLabel: 'Apply Shell',
  },
  {
    id: 'export',
    order: 6,
    title: 'Export STEP or DXF',
    shortTitle: 'Export',
    estSeconds: 25,
    shortcut: '⌘E',
    instruction: 'Export your finished part for manufacturing, 3D printing, or laser cutting.',
    hint: 'Open Export and download a STEP (.step) 3D solid or DXF (.dxf) 2D drawing.',
    actionLabel: 'Export STEP/DXF',
  },
];

function normalizeKind(kind: string): string {
  return kind.trim().toLowerCase();
}

export function isStepAutoCompleted(
  stepId: GuidedTutorialStepId,
  snapshot: GuidedTutorialSnapshot,
): boolean {
  const kinds = new Set(snapshot.featureKinds.map(normalizeKind));
  const hasSketchFeature =
    kinds.has('sketch') ||
    kinds.has('sketch2d') ||
    snapshot.sketchEntityCount > 0;
  const hasExtrude =
    kinds.has('extrude') ||
    kinds.has('revolve') ||
    kinds.has('box') ||
    kinds.has('cylinder') ||
    kinds.has('sweep') ||
    kinds.has('loft');
  const hasFillet = kinds.has('fillet') || kinds.has('chamfer');
  const hasShell = kinds.has('shell') || kinds.has('thicken');

  switch (stepId) {
    case 'sketch':
      return hasSketchFeature;
    case 'constrain':
      return snapshot.sketchConstraintCount > 0;
    case 'extrude':
      return hasExtrude;
    case 'fillet':
      return hasFillet;
    case 'shell':
      return hasShell;
    case 'export':
      return snapshot.exportCount > 0;
    default:
      return false;
  }
}

export function evaluateGuidedTutorialProgress(
  snapshot: GuidedTutorialSnapshot,
  manualCompleted?: ReadonlySet<GuidedTutorialStepId>,
  selectedStepId?: GuidedTutorialStepId | null,
): GuidedTutorialProgress {
  const preliminary = GUIDED_TUTORIAL_STEPS.map((step) => {
    const autoCompleted = isStepAutoCompleted(step.id, snapshot);
    const completed = autoCompleted || Boolean(manualCompleted?.has(step.id));
    return { step, completed, autoCompleted };
  });

  const firstIncomplete = preliminary.find((item) => !item.completed)?.step.id ?? null;
  const activeStepId =
    selectedStepId && GUIDED_TUTORIAL_STEPS.some((s) => s.id === selectedStepId)
      ? selectedStepId
      : firstIncomplete;

  const steps: GuidedTutorialStepStatus[] = preliminary.map((item) => ({
    ...item,
    active: item.step.id === activeStepId,
  }));

  const completedCount = steps.filter((s) => s.completed).length;
  const totalCount = steps.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const remainingSeconds = steps.reduce(
    (acc, item) => (item.completed ? acc : acc + item.step.estSeconds),
    0,
  );

  return {
    steps,
    completedCount,
    totalCount,
    percent,
    remainingSeconds,
    allCompleted: completedCount === totalCount,
    activeStepId,
  };
}

export function formatRemainingMinutes(seconds: number): string {
  if (seconds <= 0) return 'Done';
  const mins = Math.ceil(seconds / 60);
  return `~${mins} min left`;
}

export function loadGuidedTutorialDismissed(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(GUIDED_TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveGuidedTutorialDismissed(dismissed: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (dismissed) {
      window.localStorage.setItem(GUIDED_TUTORIAL_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(GUIDED_TUTORIAL_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}
