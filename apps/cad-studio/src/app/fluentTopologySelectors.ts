/**
 * Fluent Topology Selector Commands for BaroCSS CAD Studio (`@barocss/cad` `selectFaces` / `selectEdges`).
 *
 * Exposes 5 Pro-CAD selection commands into both the Viewport Context Menu and Command Palette (`⌘⇧K`):
 *   - Select Convex Edges (`selectEdges(brep).convex()`)
 *   - Select Concave Edges (`selectEdges(brep).concave()`)
 *   - Select Cylindrical Bores (`selectFaces(brep).bores()`)
 *   - Select Tangent Chain (`selectEdges(brep).tangentChain(15)`)
 *   - Select Coplanar Faces (`selectFaces(brep).planar().parallelTo(...)` + plane offset filter)
 */
import type { Brep } from '@barocss/cad';
import { selectEdges, selectFaces } from '@barocss/cad/api';
import type { Command, Ctx, Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { snapshotOf, type BodyResult } from '@barocss/cad-model/engine';
import type { PickFilter } from './useStudioPreferences';
import { t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

export type FluentSelectorKind =
  | 'select-convex-edges'
  | 'select-concave-edges'
  | 'select-cylindrical-bores'
  | 'select-tangent-chain'
  | 'select-coplanar-faces';

export interface FluentSelectorSpec {
  readonly id: FluentSelectorKind;
  readonly label: string;
  readonly icon: string;
  readonly hint: string;
  readonly keywords: string;
  readonly targetKind: 'edge' | 'face';
}

export const FLUENT_SELECTOR_SPECS: readonly FluentSelectorSpec[] = Object.freeze([
  Object.freeze({
    id: 'select-convex-edges',
    label: 'Select Convex Edges',
    icon: 'cad-chamfer',
    hint: 'Select all sharp external convex edges on the active solid (ideal for chamfers & exterior fillets)',
    keywords: 'select convex edges sharp external chamfer fillet fluent topology',
    targetKind: 'edge',
  }),
  Object.freeze({
    id: 'select-concave-edges',
    label: 'Select Concave Edges',
    icon: 'cad-fillet',
    hint: 'Select all internal re-entrant concave edges on the active solid (ideal for pocket & boss-base fillets)',
    keywords: 'select concave edges internal pocket boss fillet fluent topology',
    targetKind: 'edge',
  }),
  Object.freeze({
    id: 'select-cylindrical-bores',
    label: 'Select Cylindrical Bores',
    icon: 'cad-hole',
    hint: 'Select all internal concave cylindrical bore faces (holes) on the active solid',
    keywords: 'select cylindrical bores holes internal cylinder faces fluent topology',
    targetKind: 'face',
  }),
  Object.freeze({
    id: 'select-tangent-chain',
    label: 'Select Tangent Chain',
    icon: 'cad-edge',
    hint: 'Expand edge selection across shared vertices along tangent-continuous chains (15° tolerance)',
    keywords: 'select tangent chain smooth loop edges propagate fluent topology',
    targetKind: 'edge',
  }),
  Object.freeze({
    id: 'select-coplanar-faces',
    label: 'Select Coplanar Faces',
    icon: 'cad-offset-face',
    hint: 'Select all planar faces coplanar with the picked face (same normal and plane offset)',
    keywords: 'select coplanar faces planar parallel same plane fluent topology',
    targetKind: 'face',
  }),
]);

const FLUENT_SELECTOR_ID_SET = new Set<string>(FLUENT_SELECTOR_SPECS.map(s => s.id));

export function isFluentSelectorCommandId(id: string): id is FluentSelectorKind {
  return FLUENT_SELECTOR_ID_SET.has(id);
}

export interface FluentTopologySelectionResult {
  readonly kind: FluentSelectorKind;
  readonly selection: Selection;
  readonly count: number;
  readonly label: string;
}

function resolveTargetBodyIndices(bodies: readonly BodyResult[], current: Selection): readonly number[] {
  const picked = new Set<number>();
  for (const b of current.bodies) if (bodies[b]) picked.add(b);
  for (const f of current.faces) if (bodies[f.body]) picked.add(f.body);
  for (const e of current.edges) if (bodies[e.body]) picked.add(e.body);
  if (picked.size > 0) return [...picked];
  return bodies.map((_, idx) => idx);
}

function brepsForDoc(doc: StudioDoc): readonly Brep[] {
  try {
    const snap = snapshotOf(doc);
    return snap.outputs.flatMap(o => (o.brep ? [o.brep] : []));
  } catch {
    return [];
  }
}

const stripChartSuffix = (name: string): string => name.replace(/#\d+/g, '');

function matchFaceIndices(body: BodyResult, bodyIndex: number, names: readonly string[]): { body: number; face: number }[] {
  const exact = new Set(names);
  const normalized = new Set(names.map(stripChartSuffix));
  if (exact.size === 0) return [];
  const out: { body: number; face: number }[] = [];
  for (let fi = 0; fi < body.mesh.faces.length; fi++) {
    const name = body.mesh.faces[fi].name;
    if (!name) continue;
    const norm = stripChartSuffix(name);
    if (
      exact.has(name)
      || normalized.has(norm)
      || [...normalized].some(n => norm.endsWith(`/${n}`) || n.endsWith(`/${norm}`))
    ) {
      out.push({ body: bodyIndex, face: fi });
    }
  }
  return out;
}

function matchEdgeIndices(body: BodyResult, bodyIndex: number, names: readonly string[]): { body: number; edge: number }[] {
  const exact = new Set(names);
  const normalized = new Set(names.map(stripChartSuffix));
  if (exact.size === 0) return [];
  const out: { body: number; edge: number }[] = [];
  for (let ei = 0; ei < body.mesh.edges.length; ei++) {
    const edgeNames = body.mesh.edges[ei].names ?? [];
    if (edgeNames.some(en => {
      const norm = stripChartSuffix(en);
      return exact.has(en)
        || normalized.has(norm)
        || [...normalized].some(n => norm.endsWith(`/${n}`) || n.endsWith(`/${norm}`));
    })) {
      out.push({ body: bodyIndex, edge: ei });
    }
  }
  return out;
}

const COPLANAR_OFFSET_TOL_MM = 0.05;

/**
 * Evaluates a Fluent Topology Selector query against the live `StudioDoc` B-Rep(s)
 * and maps the matched persistent face/edge names onto Studio's `Selection`.
 */
export function resolveFluentTopologySelection(
  kind: FluentSelectorKind,
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  currentSelection: Selection,
): FluentTopologySelectionResult {
  const spec = FLUENT_SELECTOR_SPECS.find(s => s.id === kind)!;
  const breps = brepsForDoc(doc);
  const targetIndices = resolveTargetBodyIndices(bodies, currentSelection);
  const faces: { body: number; face: number }[] = [];
  const edges: { body: number; edge: number }[] = [];

  for (const bi of targetIndices) {
    const body = bodies[bi];
    const brep = breps[bi] ?? (targetIndices.length === 1 ? breps[0] : undefined);
    if (!body || !brep) continue;

    if (kind === 'select-convex-edges') {
      const names = selectEdges(brep).convex().names();
      edges.push(...matchEdgeIndices(body, bi, names));
    } else if (kind === 'select-concave-edges') {
      const names = selectEdges(brep).concave().names();
      edges.push(...matchEdgeIndices(body, bi, names));
    } else if (kind === 'select-cylindrical-bores') {
      const names = selectFaces(brep).bores().names();
      faces.push(...matchFaceIndices(body, bi, names));
    } else if (kind === 'select-tangent-chain') {
      const seedEdgeIndices = currentSelection.edges.filter(e => e.body === bi).map(e => e.edge);
      const seedNames = new Set<string>();
      for (const ei of seedEdgeIndices) {
        for (const n of body.mesh.edges[ei]?.names ?? []) seedNames.add(n);
      }
      const query = seedNames.size > 0
        ? selectEdges(brep).where(info => info.names.some(n => seedNames.has(n) || [...seedNames].some(s => s.endsWith(`/${n}`) || n.endsWith(`/${s}`)))).tangentChain(15)
        : selectEdges(brep).smooth().tangentChain(15);
      const names = query.names();
      edges.push(...matchEdgeIndices(body, bi, names));
    } else if (kind === 'select-coplanar-faces') {
      const seedPick = currentSelection.faces.find(f => f.body === bi);
      const seedMeshFace = seedPick ? body.mesh.faces[seedPick.face] : body.mesh.faces.find(f => f.kind === 'plane');
      if (seedMeshFace && seedMeshFace.kind === 'plane') {
        const sn = seedMeshFace.normal;
        const sc = seedMeshFace.centroid;
        const seedPlaneD = sn[0] * sc[0] + sn[1] * sc[1] + sn[2] * sc[2];
        const names = selectFaces(brep)
          .planar()
          .parallelTo(sn, 1)
          .where(info => {
            const dot = info.normal[0] * sn[0] + info.normal[1] * sn[1] + info.normal[2] * sn[2];
            if (dot < 0.99) return false;
            const d = sn[0] * info.centroid[0] + sn[1] * info.centroid[1] + sn[2] * info.centroid[2];
            return Math.abs(d - seedPlaneD) <= COPLANAR_OFFSET_TOL_MM;
          })
          .names();
        faces.push(...matchFaceIndices(body, bi, names));
      }
    }
  }

  const count = spec.targetKind === 'edge' ? edges.length : faces.length;
  return {
    kind,
    selection: { faces, edges, bodies: [] },
    count,
    label: spec.label,
  };
}

/**
 * Builds Command Palette (`⌘⇧K`) `Command` entries for all 5 Fluent Topology Selectors
 * so users can invoke them via keyboard search alongside native modeling commands.
 */
export function createFluentSelectorPaletteCommands(): readonly Command[] {
  return FLUENT_SELECTOR_SPECS.map(spec => ({
    id: spec.id,
    label: spec.label,
    icon: spec.icon,
    hint: spec.hint,
    group: 'modify' as const,
    keywords: spec.keywords,
    available: (ctx: Ctx) => {
      if (!ctx.bodies.length) return { ok: false, reason: 'Model a solid body first.' };
      if (spec.id === 'select-coplanar-faces') {
        const pickedFace = ctx.selection.faces[0];
        if (pickedFace && ctx.bodies[pickedFace.body]?.mesh.faces[pickedFace.face]?.kind !== 'plane') {
          return { ok: false, reason: 'Pick a planar face to find coplanar faces.' };
        }
      }
      return { ok: true };
    },
    fields: () => [],
    defaults: () => ({}),
    handles: () => [],
    build: (ctx: Ctx) => ctx.doc,
  }));
}

export type SelectionFilterCommandId =
  | 'select-filter-all'
  | 'select-filter-faces'
  | 'select-filter-edges'
  | 'select-filter-vertices'
  | 'select-filter-bodies';

const SELECTION_FILTER_PALETTE_SPECS: readonly {
  readonly id: SelectionFilterCommandId;
  readonly filter: PickFilter;
  readonly labelKey: StudioMessageKey;
  readonly filterNameKey: StudioMessageKey;
  readonly icon: string;
  readonly keywords: string;
}[] = Object.freeze([
  {
    id: 'select-filter-all',
    filter: 'all',
    labelKey: 'selectFilter.palette.all',
    filterNameKey: 'selectMenu.filter.all',
    icon: 'ads_click',
    keywords: 'selection filter pick all 전체 선택 필터 모두',
  },
  {
    id: 'select-filter-faces',
    filter: 'face',
    labelKey: 'selectFilter.palette.faces',
    filterNameKey: 'selectMenu.filter.faces',
    icon: 'ads_click',
    keywords: 'selection filter pick faces only 면 선택 필터 서피스',
  },
  {
    id: 'select-filter-edges',
    filter: 'edge',
    labelKey: 'selectFilter.palette.edges',
    filterNameKey: 'selectMenu.filter.edges',
    icon: 'cad-edge',
    keywords: 'selection filter pick edges only 모서리 선택 필터 엣지 선',
  },
  {
    id: 'select-filter-vertices',
    filter: 'vertex',
    labelKey: 'selectFilter.palette.vertices',
    filterNameKey: 'selectMenu.filter.vertices',
    icon: 'ads_click',
    keywords: 'selection filter pick vertices vertex corners points 꼭짓점 정점 코너 점 선택 필터',
  },
  {
    id: 'select-filter-bodies',
    filter: 'body',
    labelKey: 'selectFilter.palette.bodies',
    filterNameKey: 'selectMenu.filter.bodies',
    icon: 'ads_click',
    keywords: 'selection filter pick bodies only 바디 솔리드 선택 필터',
  },
]);

export function selectionFilterForCommandId(id: string): PickFilter | null {
  const found = SELECTION_FILTER_PALETTE_SPECS.find(s => s.id === id);
  return found ? found.filter : null;
}

export function createSelectionFilterPaletteCommands(locale: StudioLocale = 'en'): readonly Command[] {
  return SELECTION_FILTER_PALETTE_SPECS.map(spec => {
    const label = studioT(locale, spec.labelKey);
    const filterName = studioT(locale, spec.filterNameKey);
    const hint = spec.filter === 'vertex'
      ? studioT(locale, 'selectFilter.switchedVerticesHint')
      : studioT(locale, 'selectFilter.switchedGenericHint', { filter: filterName });
    return {
      id: spec.id,
      label,
      icon: spec.icon,
      hint,
      group: 'modify' as const,
      keywords: `${spec.keywords} ${studioT('en', spec.labelKey)} ${studioT('ko', spec.labelKey)}`,
      available: () => ({ ok: true as const }),
      fields: () => [],
      defaults: () => ({}),
      handles: () => [],
      build: (ctx: Ctx) => ctx.doc,
    };
  });
}
