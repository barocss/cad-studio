export interface SelectionFaceRef {
  readonly body: number;
  readonly face: number;
}

export interface SelectionEdgeRef {
  readonly body: number;
  readonly edge: number;
}

export interface NamedSelectionPayload {
  readonly faces: readonly SelectionFaceRef[];
  readonly edges: readonly SelectionEdgeRef[];
  readonly bodies: readonly number[];
  readonly instances: readonly string[];
}

export interface NamedSelectionSet {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly faces: readonly SelectionFaceRef[];
  readonly edges: readonly SelectionEdgeRef[];
  readonly bodies: readonly number[];
  readonly instances: readonly string[];
}

export type DisplayStateRenderMode =
  | 'shaded'
  | 'shaded-edges'
  | 'wireframe'
  | 'hidden-removed'
  | 'xray';

export interface DisplayStateBodyOverride {
  readonly bodyKey: string;
  readonly hidden?: boolean;
  readonly ghost?: boolean;
  readonly color?: string;
}

export interface DisplayStatePreset {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly renderMode: DisplayStateRenderMode;
  readonly showEdges: boolean;
  readonly showOrigin: boolean;
  readonly isolatedBodyKeys: readonly string[];
  readonly bodyOverrides: readonly DisplayStateBodyOverride[];
}

export const DISPLAY_STATE_MODE_LABELS: Record<DisplayStateRenderMode, string> = {
  shaded: 'Shaded',
  'shaded-edges': 'Shaded + Edges',
  wireframe: 'Wireframe',
  'hidden-removed': 'Hidden Lines Removed',
  xray: 'X-Ray / Ghost',
};

const SELECTION_SETS_KEY_PREFIX = 'barocss.studio.selectionSets.v1:';
const DISPLAY_STATES_KEY_PREFIX = 'barocss.studio.displayStates.v1:';

function normalizeDocKey(docKey: string): string {
  const cleaned = docKey.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_');
  return cleaned || 'untitled';
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function countSelectionSetEntities(set: Pick<NamedSelectionPayload, 'faces' | 'edges' | 'bodies' | 'instances'>): number {
  return set.faces.length + set.edges.length + set.bodies.length + set.instances.length;
}

export function summarizeSelectionSet(set: Pick<NamedSelectionPayload, 'faces' | 'edges' | 'bodies' | 'instances'>): string {
  const parts: string[] = [];
  if (set.edges.length > 0) parts.push(`${set.edges.length} ${set.edges.length === 1 ? 'edge' : 'edges'}`);
  if (set.faces.length > 0) parts.push(`${set.faces.length} ${set.faces.length === 1 ? 'face' : 'faces'}`);
  if (set.bodies.length > 0) parts.push(`${set.bodies.length} ${set.bodies.length === 1 ? 'body' : 'bodies'}`);
  if (set.instances.length > 0) parts.push(`${set.instances.length} ${set.instances.length === 1 ? 'instance' : 'instances'}`);
  return parts.length > 0 ? parts.join(' · ') : 'Empty';
}

export function createNamedSelectionSet(
  name: string,
  payload: NamedSelectionPayload,
  nowIso = new Date().toISOString(),
): NamedSelectionSet {
  const trimmed = name.trim() || `Selection Set (${summarizeSelectionSet(payload)})`;
  return {
    id: makeId('selset'),
    name: trimmed,
    createdAt: nowIso,
    updatedAt: nowIso,
    faces: payload.faces.map((f) => ({ body: f.body, face: f.face })),
    edges: payload.edges.map((e) => ({ body: e.body, edge: e.edge })),
    bodies: [...payload.bodies],
    instances: [...payload.instances],
  };
}

export function renameNamedSelectionSet(
  list: readonly NamedSelectionSet[],
  id: string,
  nextName: string,
  nowIso = new Date().toISOString(),
): NamedSelectionSet[] {
  const trimmed = nextName.trim();
  if (!trimmed) return [...list];
  return list.map((item) =>
    item.id === id ? { ...item, name: trimmed, updatedAt: nowIso } : item,
  );
}

export function updateNamedSelectionSet(
  list: readonly NamedSelectionSet[],
  id: string,
  payload: NamedSelectionPayload,
  nowIso = new Date().toISOString(),
): NamedSelectionSet[] {
  return list.map((item) =>
    item.id === id
      ? {
          ...item,
          faces: payload.faces.map((f) => ({ body: f.body, face: f.face })),
          edges: payload.edges.map((e) => ({ body: e.body, edge: e.edge })),
          bodies: [...payload.bodies],
          instances: [...payload.instances],
          updatedAt: nowIso,
        }
      : item,
  );
}

export function deleteNamedSelectionSet(
  list: readonly NamedSelectionSet[],
  id: string,
): NamedSelectionSet[] {
  return list.filter((item) => item.id !== id);
}

export interface CreateDisplayStateInput {
  readonly name: string;
  readonly renderMode: DisplayStateRenderMode;
  readonly showEdges?: boolean;
  readonly showOrigin?: boolean;
  readonly isolatedBodyKeys?: readonly string[];
  readonly bodyOverrides?: readonly DisplayStateBodyOverride[];
}

export function createDisplayState(
  input: CreateDisplayStateInput,
  nowIso = new Date().toISOString(),
): DisplayStatePreset {
  const trimmed = input.name.trim() || DISPLAY_STATE_MODE_LABELS[input.renderMode];
  return {
    id: makeId('disp'),
    name: trimmed,
    createdAt: nowIso,
    updatedAt: nowIso,
    renderMode: input.renderMode,
    showEdges: input.showEdges ?? input.renderMode !== 'shaded',
    showOrigin: input.showOrigin ?? true,
    isolatedBodyKeys: [...(input.isolatedBodyKeys ?? [])],
    bodyOverrides: (input.bodyOverrides ?? []).map((ov) => ({ ...ov })),
  };
}

export function updateDisplayState(
  list: readonly DisplayStatePreset[],
  id: string,
  patch: Partial<Omit<DisplayStatePreset, 'id' | 'createdAt'>>,
  nowIso = new Date().toISOString(),
): DisplayStatePreset[] {
  return list.map((item) =>
    item.id === id
      ? {
          ...item,
          ...patch,
          name: patch.name !== undefined ? (patch.name.trim() || item.name) : item.name,
          updatedAt: nowIso,
        }
      : item,
  );
}

export function deleteDisplayState(
  list: readonly DisplayStatePreset[],
  id: string,
): DisplayStatePreset[] {
  return list.filter((item) => item.id !== id);
}

export function summarizeDisplayState(state: DisplayStatePreset): string {
  const parts: string[] = [DISPLAY_STATE_MODE_LABELS[state.renderMode]];
  const hiddenCount = state.bodyOverrides.filter((b) => b.hidden).length;
  const ghostCount = state.bodyOverrides.filter((b) => b.ghost).length;
  const coloredCount = state.bodyOverrides.filter((b) => Boolean(b.color)).length;
  if (state.isolatedBodyKeys.length > 0) parts.push(`${state.isolatedBodyKeys.length} isolated`);
  if (hiddenCount > 0) parts.push(`${hiddenCount} hidden`);
  if (ghostCount > 0) parts.push(`${ghostCount} ghost`);
  if (coloredCount > 0) parts.push(`${coloredCount} colored`);
  return parts.join(' · ');
}

export function loadSelectionSets(docKey: string): NamedSelectionSet[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SELECTION_SETS_KEY_PREFIX + normalizeDocKey(docKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NamedSelectionSet[]) : [];
  } catch {
    return [];
  }
}

export function saveSelectionSets(docKey: string, sets: readonly NamedSelectionSet[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      SELECTION_SETS_KEY_PREFIX + normalizeDocKey(docKey),
      JSON.stringify(sets),
    );
  } catch {
    // ignore storage errors
  }
}

export function loadDisplayStates(docKey: string): DisplayStatePreset[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(DISPLAY_STATES_KEY_PREFIX + normalizeDocKey(docKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DisplayStatePreset[]) : [];
  } catch {
    return [];
  }
}

export function saveDisplayStates(docKey: string, states: readonly DisplayStatePreset[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      DISPLAY_STATES_KEY_PREFIX + normalizeDocKey(docKey),
      JSON.stringify(states),
    );
  } catch {
    // ignore storage errors
  }
}
