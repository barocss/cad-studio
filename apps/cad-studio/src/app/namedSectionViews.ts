// Pure helpers bridging Studio's interactive Section state and persisted `.bcad` Named Section Views.
import {
  allocateSectionViewId,
  fmt,
  MAX_SECTION_NAME_LENGTH,
  MAX_SECTION_VIEW_PLANES,
  MAX_SECTION_VIEWS,
  type SectionView,
  type SectionViewPlane,
} from '@barocss/cad-model/doc';
import type { Vec3 } from '@barocss/cad-model/engine';
import { axisPlane, flipPlane, middlePlane, planeAxis, type Section, type SectionPlane } from '../viewport/sectionView';

export type SectionBox = { min: Vec3; max: Vec3 };

const cleanZero = (n: number) => (n === 0 ? 0 : n);

export function toSavedSectionPlanes(section: Section): SectionViewPlane[] {
  return section.planes.slice(0, MAX_SECTION_VIEW_PLANES).map(p => ({
    normal: [cleanZero(p.normal[0]), cleanZero(p.normal[1]), cleanZero(p.normal[2])],
    offset: cleanZero(p.offset),
    ...(p.axis ? { axis: p.axis } : {}),
    ...(p.face ? { face: p.face } : {}),
  }));
}

export function savedPlaneToRuntime(plane: SectionViewPlane): SectionPlane {
  return {
    normal: [plane.normal[0], plane.normal[1], plane.normal[2]],
    offset: plane.offset,
    ...(plane.axis ? { axis: plane.axis } : {}),
    ...(plane.face ? { face: plane.face } : {}),
  };
}

export function savedViewToSection(view: SectionView): Section {
  return {
    mode: view.mode,
    planes: view.planes.map(savedPlaneToRuntime),
  };
}

/** Compose all currently toggled-on named section views into a live viewport Section (max 6 planes). */
export function composeActiveSectionViews(views: readonly SectionView[]): {
  section: Section | null;
  showHatch: boolean | undefined;
} {
  const activeViews = views.filter(v => v.active);
  if (!activeViews.length) return { section: null, showHatch: undefined };
  if (activeViews.length === 1) {
    return {
      section: savedViewToSection(activeViews[0]),
      showHatch: activeViews[0].showHatch,
    };
  }
  const planes: SectionPlane[] = [];
  for (const view of activeViews) {
    for (const p of view.planes) {
      if (planes.length >= MAX_SECTION_VIEW_PLANES) break;
      planes.push(savedPlaneToRuntime(p));
    }
    if (planes.length >= MAX_SECTION_VIEW_PLANES) break;
  }
  const anyHatchExplicit = activeViews.some(v => v.showHatch !== undefined);
  return {
    section: planes.length ? { mode: 'planes', planes } : null,
    showHatch: anyHatchExplicit ? activeViews.some(v => v.showHatch === true) : undefined,
  };
}

/** Concise human summary of a saved named section view (for Outliner / Inspector rows), synced with live viewport drag/axis changes (#418). */
export function formatSectionViewSummary(
  view: SectionView,
  liveSection?: Section | null,
  activeViewCount = 0,
): string {
  const effective: Pick<SectionView, 'mode' | 'planes'> =
    view.active && activeViewCount === 1 && liveSection && liveSection.planes.length > 0
      ? { mode: liveSection.mode, planes: toSavedSectionPlanes(liveSection) }
      : view;
  if (effective.mode === 'box') return `Box (${effective.planes.length})`;
  if (effective.planes.length === 1) {
    const p = effective.planes[0];
    const axis = planeAxis(savedPlaneToRuntime(p));
    if (axis) return `${'XYZ'[axis.k]} ${axis.keep === 'positive' ? '≥' : '≤'} ${fmt(axis.at)}`;
    return `Offset ${fmt(p.offset)}`;
  }
  return `${effective.mode === 'cutout' ? 'Cut-out' : 'Planes'} (${effective.planes.length})`;
}

/** Returns the active axis ('x' | 'y' | 'z') if the live section is a single axis-aligned plane, otherwise null. */
export function getActiveLiveSectionAxis(section: Section | null | undefined): 'x' | 'y' | 'z' | null {
  if (!section || section.mode !== 'plane' || section.planes.length !== 1) return null;
  const pa = planeAxis(section.planes[0]);
  return pa ? (['x', 'y', 'z'] as const)[pa.k] : null;
}

/**
 * Resolves a 1-click Quick Cut (X / Y / Z) into a live viewport Section without mutating saved section views.
 * Clicking the already-active axis flips its kept side; clicking another axis switches cleanly to that axis's mid-plane.
 */
export function resolveQuickCutSection(
  current: Section | null | undefined,
  axis: 'x' | 'y' | 'z',
  box: SectionBox,
): Section {
  if (current && current.mode === 'plane' && current.planes.length === 1) {
    const pa = planeAxis(current.planes[0]);
    if (pa && 'xyz'[pa.k] === axis) {
      return { mode: 'plane', planes: [flipPlane(current.planes[0])] };
    }
  }
  const mid = middlePlane(axis, box) ?? axisPlane(axis, 0, 'positive');
  return { mode: 'plane', planes: [mid] };
}

/**
 * Save a Named Section View, deduplicating cleanly by trimmed name (case-insensitive):
 * if a saved view with the exact same name already exists, update its plane/hatch/active state in place.
 */
export function upsertNamedSectionView(
  existing: readonly SectionView[],
  rawName: string,
  options: { section?: Section | null; box: SectionBox; axis?: 'x' | 'y' | 'z'; showHatch?: boolean; activate?: boolean },
): { views: SectionView[]; saved: SectionView } | null {
  const name = rawName.trim();
  if (!name || name.length > MAX_SECTION_NAME_LENGTH) return null;
  const matchIdx = existing.findIndex(v => v.name.trim().toLowerCase() === name.toLowerCase());
  if (matchIdx >= 0) {
    const prev = existing[matchIdx];
    let mode: SectionView['mode'] = 'plane';
    let planes: SectionViewPlane[];
    if (options.section && options.section.planes.length > 0) {
      mode = options.section.mode;
      planes = toSavedSectionPlanes(options.section);
    } else {
      const axis = options.axis ?? 'y';
      const mid = middlePlane(axis, options.box) ?? axisPlane(axis, 0, 'positive');
      planes = toSavedSectionPlanes({ mode: 'plane', planes: [mid] });
    }
    const updated: SectionView = {
      ...prev,
      name,
      mode,
      planes,
      ...(options.activate ? { active: true } : {}),
      ...(options.showHatch !== undefined ? { showHatch: options.showHatch } : {}),
    };
    if (!options.activate && prev.active) {
      delete updated.active;
    }
    const nextViews = existing.map((v, idx) => (idx === matchIdx ? updated : v));
    return { views: nextViews, saved: updated };
  }
  const created = createNamedSectionView(existing, name, options);
  if (!created) return null;
  return { views: [...existing, created], saved: created };
}

/** Create a new Named Section View from either a live section or a default axis plane through `box`. */
export function createNamedSectionView(
  existing: readonly SectionView[],
  rawName: string,
  options: { section?: Section | null; box: SectionBox; axis?: 'x' | 'y' | 'z'; showHatch?: boolean; activate?: boolean },
): SectionView | null {
  if (existing.length >= MAX_SECTION_VIEWS) return null;
  const name = rawName.trim();
  if (!name || name.length > MAX_SECTION_NAME_LENGTH) return null;
  let mode: SectionView['mode'] = 'plane';
  let planes: SectionViewPlane[];
  if (options.section && options.section.planes.length > 0) {
    mode = options.section.mode;
    planes = toSavedSectionPlanes(options.section);
  } else {
    const axis = options.axis ?? 'y';
    const mid = middlePlane(axis, options.box) ?? axisPlane(axis, 0, 'positive');
    planes = toSavedSectionPlanes({ mode: 'plane', planes: [mid] });
  }
  return {
    id: allocateSectionViewId(existing),
    name,
    mode,
    planes,
    ...(options.activate ? { active: true } : {}),
    ...(options.showHatch !== undefined ? { showHatch: options.showHatch } : {}),
  };
}

export function editSectionViewPlane(
  view: SectionView,
  patch: { axis?: 'x' | 'y' | 'z'; at?: number; flip?: boolean; showHatch?: boolean; name?: string },
  box?: SectionBox,
): SectionView | null {
  let nextName = view.name;
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed || trimmed.length > MAX_SECTION_NAME_LENGTH) return null;
    nextName = trimmed;
  } else if (patch.axis !== undefined) {
    const defaultAxisName = /^(Section|단면)\s+[XYZ]$/i.exec(view.name.trim());
    if (defaultAxisName) {
      nextName = `${defaultAxisName[1]} ${patch.axis.toUpperCase()}`;
    }
  }
  const firstRuntime = savedPlaneToRuntime(view.planes[0]);
  const curAxis = planeAxis(firstRuntime);
  let nextPlanes = view.planes;
  let nextMode = view.mode;
  if (patch.axis !== undefined && (patch.at === undefined)) {
    const keep = curAxis?.keep ?? 'positive';
    const center = box ? middlePlane(patch.axis, box) : null;
    const plane = center ? (keep === 'negative' ? flipPlane(center) : center) : axisPlane(patch.axis, 0, keep);
    nextPlanes = [
      ...toSavedSectionPlanes({ mode: 'plane', planes: [plane] }),
      ...view.planes.slice(1),
    ];
    if (view.planes.length === 1) nextMode = 'plane';
  } else if (patch.at !== undefined && Number.isFinite(patch.at)) {
    if (curAxis || patch.axis) {
      const axis = patch.axis ?? (['x', 'y', 'z'] as const)[curAxis!.k];
      const keep = curAxis?.keep ?? 'positive';
      const updated = axisPlane(axis, patch.at, keep);
      nextPlanes = [
        ...toSavedSectionPlanes({ mode: 'plane', planes: [updated] }),
        ...view.planes.slice(1),
      ];
    } else {
      nextPlanes = [
        { ...view.planes[0], offset: cleanZero(patch.at) },
        ...view.planes.slice(1),
      ];
    }
  }
  if (patch.flip) {
    const flipped = flipPlane(savedPlaneToRuntime(nextPlanes[0]));
    nextPlanes = [
      ...toSavedSectionPlanes({ mode: 'plane', planes: [flipped] }),
      ...nextPlanes.slice(1),
    ];
  }
  const showHatch = patch.showHatch !== undefined ? patch.showHatch : view.showHatch;
  return {
    ...view,
    name: nextName,
    mode: nextMode,
    planes: nextPlanes,
    ...(showHatch !== undefined ? { showHatch } : {}),
  };
}
