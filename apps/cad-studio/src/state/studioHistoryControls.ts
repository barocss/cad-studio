import type { MouseEvent } from 'react';
import { describeChange } from '@barocss/cad-model/app';
import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { parseShortcutTokens } from '@barocss/studio-ui/kbd';
import { isFrozenHistoryBaseNode } from '../app/historyReorderAndFreeze';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { loadStudioLocale, t as studioT, type StudioI18nKey, type StudioLocale } from '../i18n/studioI18n';
import { resolveHollowFeatureLabel } from '../features/mesh/meshConversionAndHollowGuards';
import {
  isDrawingOnlyHistoryStep,
  isDrawingUndoIsolationActive,
  notifyDrawingUndoBlocked,
} from '../drawing/drawingUndoIsolation';
import { COMMAND_SPEC_REGISTRY } from '../app/commandSpecRegistry';

/** Format a keyboard shortcut string OS-aware (`⇧⌘Z`/`⌘Z` on macOS, `Ctrl+Shift+Z`/`Ctrl+Z` on Windows/Linux — #458). */
export function formatOsShortcut(spec: string, isMac?: boolean): string {
  const tokens = parseShortcutTokens(spec, isMac !== undefined ? { isMac } : undefined);
  if (tokens.length === 0) return spec;
  const macGlyph = tokens.some(tok => tok === '⌘' || tok === '⇧' || tok === '⌥' || tok === '⌃');
  return macGlyph ? tokens.join('') : tokens.join('+');
}

interface HistoryAvailability { undo: boolean; redo: boolean }
interface EditorHistory {
  availability: HistoryAvailability;
  undo(): void;
  redo(): void;
}
interface HistoryControlsOptions {
  document: {
    current: StudioDoc;
    undo: readonly { doc: StudioDoc; documentBoundary?: boolean }[];
    redo: readonly { doc: StudioDoc; documentBoundary?: boolean }[];
    currentUndo?: { readonly current: readonly { doc: StudioDoc; documentBoundary?: boolean }[] };
    currentRedo?: { readonly current: readonly { doc: StudioDoc; documentBoundary?: boolean }[] };
    replay(forward: boolean, event?: MouseEvent<HTMLButtonElement>): void;
  };
  sketch: { editing: boolean; availability: HistoryAvailability | null; replay(forward: boolean): void };
  cage: EditorHistory | null;
  skeleton: EditorHistory | null;
  /** Layered joint-pose preview undo/redo that reverts slider poses before touching document edits (#1624). */
  jointPose?: EditorHistory | null;
  /** Layered assembly explode-view undo/redo so ⌘Z / ⇧⌘Z undoes and redoes explode factor changes (#2062). */
  explodeView?: EditorHistory | null;
  /** Isolated inspection view undo/redo (Section View & Draft/Curvature/Zebra analysis) so Ctrl+Z never deletes 3D features (#1754). Pure display overlays (`zebra`, `curvature`) pass `guardWhenEmpty: false` so exhausted inspection history falls through to modeling Undo/Redo (#1962). */
  inspection?: (EditorHistory & { readonly active: boolean; readonly guardWhenEmpty?: boolean; onBlocked?: (direction: 'undo' | 'redo') => void }) | null;
  /** Dirty NodeEditor feature draft: Undo rolls back the draft before popping committed document history, and Redo restores it (#1623, #2053). When `isolated` is true, Ctrl+Z never pops the root document commit while the feature editor remains open (#1749). */
  featureDraft?: { dirty: boolean; canRedo?: boolean; isolated?: boolean; undo(): void; redo?(): void; onIsolatedBoundary?(): void } | null;
  /** True when the active document is an isolated `Labs Demo` sandbox session with 0 intra-demo edits, allowing 1-step Undo back to the user's preserved document (#1969). */
  labsSandboxActive?: boolean;
  /** Optional explicit override for 2D Drawing undo/redo isolation (#1606). Defaults to active DrawingWorkspace registration. */
  drawing?: boolean;
}

function stableJsonChanged(a: unknown, b: unknown): boolean {
  if (a === b) return false;
  try {
    return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  } catch {
    return true;
  }
}

const FEATURE_PREFIX_KEYS: readonly (readonly [RegExp, StudioI18nKey])[] = Object.freeze([
  [/^3D\s+Sketch\b/i, 'history.feature.sketch3d'],
  [/^Offset\s+Face\b/i, 'history.feature.offsetFace'],
  [/^Replace\s+Face\b/i, 'history.feature.replaceFace'],
  [/^Delete\s+Face\b/i, 'history.feature.deleteFace'],
  [/^Extend\s+surface\b/i, 'history.feature.extendSurface'],
  [/^Sheet\s+plate\b/i, 'history.feature.sheetPlate'],
  [/^Corner\s+relief\b/i, 'history.feature.cornerRelief'],
  [/^Flat\s+cut\b/i, 'history.feature.flatCut'],
  [/^Flange\b/i, 'history.feature.flange'],
  [/^Hem\b/i, 'history.feature.hem'],
  [/^Jog\b/i, 'history.feature.jog'],
  [/^Pivot\s+Face\b/i, 'history.feature.pivotFace'],
  [/^Split\s+Face\b/i, 'history.feature.splitFace'],
  [/^Reverse\s+normal\b/i, 'surface.reverseNormal.label'],
  [/^Rotate\s+(?:move\s+)?face\b/i, 'history.action.rotateFace'],
  [/^Transform\s+Face\b/i, 'history.feature.transformFace'],
  [/^Extrude\s+surface\b/i, 'cmd.surfaceExtrude'],
  [/^Revolve\s+surface\b/i, 'cmd.surfaceRevolve'],
  [/^Sweep\s+surface\b/i, 'cmd.surfaceSweep'],
  [/^Loft\s+surface\b/i, 'cmd.surfaceLoft'],
  [/^Thicken\b/i, 'cmd.thicken'],
  [/^Extrude\b/i, 'history.feature.extrude'],
  [/^Revolve\b/i, 'history.feature.revolve'],
  [/^Sweep\b/i, 'history.feature.sweep'],
  [/^Loft\b/i, 'history.feature.loft'],
  [/^Fillet\b/i, 'history.feature.fillet'],
  [/^Chamfer\b/i, 'history.feature.chamfer'],
  [/^Shell\b/i, 'history.feature.shell'],
  [/^Hole\b/i, 'history.feature.hole'],
  [/^Pipe\b/i, 'history.feature.pipe'],
  [/^Linear\s+feature\s+pattern\b/i, 'history.feature.linearFeaturePattern'],
  [/^Linear\s+cut\s+pattern\b/i, 'history.feature.linearCutPattern'],
  [/^Rectangular\s+cut\s+pattern\b/i, 'history.feature.rectCutPattern'],
  [/^Path\s+cut\s+pattern\b/i, 'history.feature.pathCutPattern'],
  [/^Fill\s+cut\s+pattern\b/i, 'history.feature.fillCutPattern'],
  [/^Linear\s+pattern\b/i, 'history.feature.linearPattern'],
  [/^Circular\s+pattern\b/i, 'history.feature.circularPattern'],
  [/^Curve\s+pattern\b/i, 'history.feature.curvePattern'],
  [/^Duplicate\b/i, 'history.feature.duplicate'],
  [/^Mirror\b/i, 'history.feature.mirror'],
  [/^Pattern\b/i, 'history.feature.pattern'],
  [/^Draft\b/i, 'history.feature.draft'],
  [/^Split\b/i, 'history.feature.split'],
  [/^Rib\b/i, 'history.feature.rib'],
  [/^Sketch\b/i, 'history.feature.sketch'],
  [/^Skeleton\b/i, 'history.feature.skeleton'],
  [/^Thread\b/i, 'history.feature.thread'],
  [/^Dome\b/i, 'history.feature.dome'],
  [/^Knurl\b/i, 'history.feature.knurl'],
  [/^Move\b/i, 'history.feature.move'],
  [/^Rotate\b/i, 'history.feature.rotate'],
  [/^Scale\b/i, 'history.feature.scale'],
  [/^Combine\b/i, 'history.feature.combine'],
  [/^Union\b/i, 'history.feature.union'],
  [/^Cut\b/i, 'history.feature.cut'],
  [/^Intersect\b/i, 'history.feature.intersect'],
  [/^Box\b/i, 'history.feature.box'],
  [/^Cylinder\b/i, 'history.feature.cylinder'],
  [/^Sphere\b/i, 'history.feature.sphere'],
  [/^Cone\b/i, 'history.feature.cone'],
  [/^Torus\b/i, 'history.feature.torus'],
  [/^Depth\b/i, 'history.feature.depth'],
]);

function localizeFeatureLabel(label: string, locale: StudioLocale): string {
  // Append unit `mm` for bare numeric Extrude / Shell / Chamfer / Depth dimensions like `Extrude 15`.
  const withUnit = label
    .replace(/\b(Extrude|Shell|Chamfer|Depth)\s+(-?\d+(?:\.\d+)?)$/, '$1 $2 mm')
    .replace(/\bExtrude\s+surface\b/gi, studioT(locale, 'cmd.surfaceExtrude'))
    .replace(/회전\s+이동\s+face\b/gi, studioT(locale, 'history.action.rotateFace'));
  for (const [pattern, key] of FEATURE_PREFIX_KEYS) {
    if (pattern.test(withUnit)) {
      const replaced = withUnit.replace(pattern, studioT(locale, key));
      return formatTreeFeatureLabel(replaced, locale);
    }
  }
  return formatTreeFeatureLabel(withUnit, locale);
}

function isBodyVisibilityOnly(
  beforeBodies: StudioDoc['bodies'],
  afterBodies: StudioDoc['bodies'],
): 'hide' | 'show' | 'toggle' | null {
  const prev = (beforeBodies ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const next = (afterBodies ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  let hidCount = 0;
  let shownCount = 0;
  for (const key of keys) {
    const a = prev[key];
    const b = next[key];
    if (!stableJsonChanged(a, b)) continue;
    const { hidden: prevHidden, ...prevRest } = a ?? {};
    const { hidden: nextHidden, ...nextRest } = b ?? {};
    if (stableJsonChanged(prevRest, nextRest)) return null;
    const wasHidden = Boolean(prevHidden);
    const nowHidden = Boolean(nextHidden);
    if (wasHidden !== nowHidden) {
      if (nowHidden) hidCount++;
      else shownCount++;
    }
  }
  if (hidCount === 0 && shownCount === 0) return null;
  if (hidCount > 0 && shownCount === 0) return 'hide';
  if (shownCount > 0 && hidCount === 0) return 'show';
  return 'toggle';
}

function isBodyRenameOnly(
  beforeBodies: StudioDoc['bodies'],
  afterBodies: StudioDoc['bodies'],
): boolean {
  const prev = (beforeBodies ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const next = (afterBodies ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  let renamed = false;
  for (const key of keys) {
    const a = prev[key];
    const b = next[key];
    if (!stableJsonChanged(a, b)) continue;
    const { name: prevName, ...prevRest } = a ?? {};
    const { name: nextName, ...nextRest } = b ?? {};
    if (stableJsonChanged(prevRest, nextRest)) return false;
    if (prevName !== nextName) renamed = true;
  }
  return renamed;
}

function isBodyMaterialOnly(
  beforeBodies: StudioDoc['bodies'],
  afterBodies: StudioDoc['bodies'],
): boolean {
  const prev = (beforeBodies ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const next = (afterBodies ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  let materialChanged = false;
  for (const key of keys) {
    const a = prev[key];
    const b = next[key];
    if (!stableJsonChanged(a, b)) continue;
    const { material: prevMat, customDensityGCm3: prevDens, ...prevRest } = a ?? {};
    const { material: nextMat, customDensityGCm3: nextDens, ...nextRest } = b ?? {};
    if (stableJsonChanged(prevRest, nextRest)) return false;
    if (prevMat !== nextMat || prevDens !== nextDens) materialChanged = true;
  }
  return materialChanged;
}

function sheetDimCount(entry: Record<string, unknown> | undefined): number {
  return Array.isArray(entry?.dimensions) ? entry.dimensions.length : 0;
}

function hasBomTableEntry(tables: unknown): boolean {
  return Array.isArray(tables) && tables.some(row => Boolean(row && typeof row === 'object' && (row as { from?: unknown }).from === 'bom'));
}

function describeDrawingEntryChange(
  prev: Record<string, unknown> | undefined,
  next: Record<string, unknown> | undefined,
  locale: StudioLocale,
): string | null {
  const sectionsChanged = stableJsonChanged(prev?.sections ?? [], next?.sections ?? []);
  const viewsChanged = stableJsonChanged(prev?.views, next?.views)
    || stableJsonChanged(prev?.viewOffsets, next?.viewOffsets);
  const dimsChanged = stableJsonChanged(prev?.dimensions ?? [], next?.dimensions ?? []);
  const bomChanged = hasBomTableEntry(prev?.tables) !== hasBomTableEntry(next?.tables)
    || Boolean(prev?.balloons) !== Boolean(next?.balloons);
  const annotationsChanged = stableJsonChanged(prev?.annotations ?? [], next?.annotations ?? []);
  const framesChanged = stableJsonChanged(prev?.frames ?? [], next?.frames ?? []);
  const datumTargetsChanged = stableJsonChanged(prev?.datumTargets ?? [], next?.datumTargets ?? []);
  const scaleChanged = stableJsonChanged(prev?.scale, next?.scale);
  const sheetMetaChanged = stableJsonChanged(prev?.sheet, next?.sheet)
    || stableJsonChanged(prev?.titleBlock, next?.titleBlock);

  if (bomChanged && !sectionsChanged && !dimsChanged && !scaleChanged) {
    return studioT(locale, 'history.action.drawingBom');
  }
  if (sectionsChanged && !scaleChanged) {
    return studioT(locale, 'history.action.drawingSection');
  }

  const addedDims = sheetDimCount(next) - sheetDimCount(prev);
  // Auto-Dimension (`autoLayout`) places dimensions in bulk and may also adjust views/offsets/scale (#1351).
  if (dimsChanged && (addedDims >= 2 || (addedDims >= 1 && (viewsChanged || scaleChanged)))) {
    return studioT(locale, 'history.action.drawingAutoDimension');
  }
  // Scale change (`fitDrawingScaleChange`) updates `scale` and relayouts existing dimensions (#1351).
  if (scaleChanged) {
    return studioT(locale, 'history.action.drawingScale');
  }
  // Sheet format/metadata changes (`A4 -> A3`) often relayout/clamp dimensions; report sheet change instead of dimension (#2002).
  if (sheetMetaChanged && !scaleChanged) {
    return studioT(locale, 'history.action.drawingSheet');
  }
  if (viewsChanged) {
    return studioT(locale, 'history.action.drawingViewMove');
  }
  if (dimsChanged) {
    return studioT(locale, 'history.action.drawingDimension');
  }
  if (datumTargetsChanged) {
    return studioT(locale, 'history.action.drawingDatumTarget');
  }
  if (framesChanged) {
    return studioT(locale, 'history.action.drawingGdtFrame');
  }
  if (annotationsChanged) {
    return studioT(locale, 'history.action.drawingAnnotation');
  }
  if (sheetMetaChanged) {
    return studioT(locale, 'history.action.drawingSheet');
  }
  return null;
}

function describeDrawingAction(
  before: StudioDoc['drawing'],
  after: StudioDoc['drawing'],
  locale: StudioLocale,
): string {
  const prev = before as Record<string, unknown> | undefined;
  const next = after as Record<string, unknown> | undefined;
  const prevUnits = prev?.units ?? 'mm';
  const nextUnits = next?.units ?? 'mm';
  if (prevUnits !== nextUnits) {
    return studioT(locale, 'history.action.switchUnits');
  }
  const topLevel = describeDrawingEntryChange(prev, next, locale);
  if (topLevel) return topLevel;

  // Multi-sheet drawings store per-sheet `scale`, `views`, `viewOffsets`, and `dimensions` inside `sheets[]`.
  if (stableJsonChanged(prev?.sheets, next?.sheets)) {
    const prevSheets = Array.isArray(prev?.sheets) ? (prev.sheets as Record<string, unknown>[]) : [];
    const nextSheets = Array.isArray(next?.sheets) ? (next.sheets as Record<string, unknown>[]) : [];
    if (prevSheets.length === nextSheets.length && prevSheets.length > 0) {
      for (let i = 0; i < nextSheets.length; i++) {
        if (!stableJsonChanged(prevSheets[i], nextSheets[i])) continue;
        const sheetChange = describeDrawingEntryChange(prevSheets[i], nextSheets[i], locale);
        if (sheetChange) return sheetChange;
      }
    }
    return studioT(locale, 'history.action.drawingSheet');
  }
  return studioT(locale, 'history.action.drawingEdit');
}

function classifyNodeBatch(
  nodes: readonly StudioDoc['nodes'][number][],
  locale: StudioLocale,
  allNodes?: readonly StudioDoc['nodes'][number][],
): string | null {
  if (nodes.length === 0) return null;
  if (allNodes && allNodes.length >= nodes.length) {
    const hollowLabel = resolveHollowFeatureLabel(allNodes, allNodes.length - 1, locale);
    if (hollowLabel) return hollowLabel;
  }
  // Split-to-bed macro emits split plane(s) + dowel/plug bore holes + circular sketch + pin extrude(s) (#1713).
  if (
    nodes.length >= 4
    && nodes.some(n => n.kind === 'split')
    && nodes.some(n => n.kind === 'hole')
    && nodes.some(n => n.kind === 'extrude')
    && nodes.some(n => n.kind === 'sketch' && 'profile' in n && n.profile === 'circle')
  ) {
    return studioT(locale, 'cmd.splitBed');
  }
  if (nodes.some(n => n.kind === 'mesh' && (n.role === 'infill' || n.name === 'lattice'))) {
    return studioT(locale, 'cmd.lattice');
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    const kind = n?.kind;
    const madeCmd = n && 'made' in n ? n.made?.command : undefined;
    if (madeCmd === 'pcb-auto-enclosure') return studioT(locale, 'history.feature.pcbAutoEnclosure');
    if (madeCmd === 'fastener') return studioT(locale, 'cmd.fastener');
    if (madeCmd === 'duplicate') return studioT(locale, 'history.feature.duplicate');
    if (kind === 'mirror' || madeCmd === 'mirror') return studioT(locale, 'history.feature.mirror');
    if (kind === 'offset-face' || madeCmd === 'offset-face') return studioT(locale, 'history.feature.offsetFace');
    if (madeCmd === 'pipe') return studioT(locale, 'history.feature.pipe');
    if (kind === 'linear-pattern' || kind === 'linear-span-pattern') return studioT(locale, 'history.feature.linearPattern');
    if (kind === 'circular-pattern') return studioT(locale, 'history.feature.circularPattern');
    if (kind === 'curve-body-pattern') return studioT(locale, 'history.feature.curvePattern');
    if (kind === 'linear-feature-pattern') {
      const targetIdx = ('source' in n && n.source ? n.source.node : undefined) ?? ('parent' in n && n.parent ? n.parent.node : undefined);
      const targetNode = typeof targetIdx === 'number' && allNodes ? allNodes[targetIdx] : undefined;
      const isAdditive = targetNode?.kind === 'union';
      return studioT(locale, isAdditive ? 'history.feature.linearFeaturePattern' : 'history.feature.linearCutPattern');
    }
    if (kind === 'rectangular-feature-pattern') return studioT(locale, 'history.feature.rectCutPattern');
    if (kind === 'circular-feature-pattern') return studioT(locale, 'history.feature.circularFeaturePattern');
    if (kind === 'curve-feature-pattern') return studioT(locale, 'history.feature.pathCutPattern');
    if (kind === 'fill-feature-pattern') return studioT(locale, 'history.feature.fillCutPattern');
  }
  // Separate-body patterns append N-1 duplicated feature chains each ending in `translate` (linear) or `rotate` (circular) (#458).
  if (nodes.length >= 2) {
    const last = nodes[nodes.length - 1];
    if (last?.kind === 'translate') {
      const translateCount = nodes.filter(n => n.kind === 'translate').length;
      if (translateCount >= 2) return studioT(locale, 'history.feature.linearPattern');
      // A single duplicated chain (>1 node appended ending in translate) came from Duplicate or 2-copy Separate Linear Pattern.
      const o = last.offset;
      const axisAligned = Array.isArray(o) && o.length === 3
        && ((o[0] !== 0 ? 1 : 0) + (o[1] !== 0 ? 1 : 0) + (o[2] !== 0 ? 1 : 0)) === 1;
      return studioT(locale, axisAligned ? 'history.feature.linearPattern' : 'history.feature.duplicate');
    }
    if (last?.kind === 'rotate') {
      const rotateCount = nodes.filter(n => n.kind === 'rotate').length;
      if (rotateCount >= 2) return studioT(locale, 'history.feature.circularPattern');
    }
  }
  return null;
}

const COMMAND_SPEC_UNDO_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.fromEntries(
  COMMAND_SPEC_REGISTRY.flatMap(spec => [
    [spec.commandId, spec.undoLabelKey] as const,
    ...(spec.commandAliases ?? []).map(alias => [alias, spec.undoLabelKey] as const),
    ...spec.historyNodeKinds.map(kind => [kind, spec.undoLabelKey] as const),
  ]),
);

const MADE_COMMAND_FEATURE_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  ...COMMAND_SPEC_UNDO_KEYS,
  box: 'history.feature.box',
  cylinder: 'history.feature.cylinder',
  sphere: 'history.feature.sphere',
  cone: 'history.feature.cone',
  torus: 'history.feature.torus',
  tube: 'cmd.tube',
  wedge: 'cmd.wedge',
  prism: 'cmd.prism',
  coil: 'cmd.coil',
  capsule: 'cmd.capsule',
  ellipsoid: 'cmd.ellipsoid',
  text: 'cmd.text',
  pipe: 'history.feature.pipe',
  'open-path-sweep': 'history.feature.sweep',
  mirror: 'history.feature.mirror',
  fastener: 'cmd.fastener',
  'pcb-auto-enclosure': 'history.feature.pcbAutoEnclosure',
});

function classifyEditedOwningFeature(
  beforeNodes: readonly StudioDoc['nodes'][number][],
  afterNodes: readonly StudioDoc['nodes'][number][],
  locale: StudioLocale,
): { readonly label: string; readonly alreadyAction?: boolean } | null {
  const changedIndices: number[] = [];
  for (let i = 0; i < afterNodes.length; i++) {
    if (beforeNodes[i] !== afterNodes[i] && stableJsonChanged(beforeNodes[i], afterNodes[i])) {
      changedIndices.push(i);
    }
  }
  if (changedIndices.length === 0) return null;
  // 3D Skeleton / 3D Pipe Path edit (#1572, #1678): editing a 3D path also updates the owned circle
  // section sketch plane and sweep-curve node. Prioritize the 3D path edit label so Undo/Redo
  // toasts never mislabel 3D pipe path edits as "Edit Sketch · Circle", and mark `alreadyAction`
  // so `describeHistoryAction` never double-suffixes ("3D 패스 편집 편집").
  const changedSkelIdx = changedIndices.find(idx => afterNodes[idx]?.kind === 'skeleton');
  if (changedSkelIdx !== undefined) {
    const beforeSkel = beforeNodes[changedSkelIdx];
    const afterSkel = afterNodes[changedSkelIdx];
    if (
      beforeSkel?.kind === 'skeleton'
      && afterSkel?.kind === 'skeleton'
      && afterSkel.points.length < beforeSkel.points.length
    ) {
      return { label: studioT(locale, 'history.feature.skeleton3dPathDeleteVertex'), alreadyAction: true };
    }
    return { label: studioT(locale, 'history.feature.skeleton3dPathEdit'), alreadyAction: true };
  }
  const maxChangedIdx = changedIndices[changedIndices.length - 1];
  for (let j = maxChangedIdx; j < afterNodes.length; j++) {
    const owner = afterNodes[j];
    const made = owner && 'made' in owner ? owner.made : undefined;
    if (made?.command) {
      const span = typeof made.nodes === 'number' && made.nodes > 0 ? made.nodes : 1;
      const spanStart = j - span + 1;
      const allOwned = changedIndices.every(idx => {
        const changed = afterNodes[idx];
        const inSpan = idx >= spanStart && idx <= j;
        const isOwnedSketch =
          changed?.kind === 'sketch' &&
          'sketch' in owner &&
          owner.sketch === idx &&
          (made.command === 'pipe' || made.command === 'box' || made.command === 'cylinder' || made.command === 'tube' || made.command === 'cone' || made.command === 'prism' || made.command === 'wedge' || made.command === 'capsule' || made.command === 'coil' || made.command === 'torus');
        return inSpan || isOwnedSketch;
      });
      if (allOwned) {
        const key = MADE_COMMAND_FEATURE_KEY[made.command];
        if (key) return { label: studioT(locale, key) };
      }
    }
    if (owner?.kind === 'offset-face' && changedIndices.length === 1 && j === changedIndices[0]) {
      return { label: studioT(locale, 'history.feature.offsetFace') };
    }
  }
  return null;
}

/**
 * Produces a concise, localized, human-readable label describing the action between `before` and `after`
 * for Undo/Redo tooltips and confirmation toasts (e.g. `Extrude 15 mm` / `돌출 15 mm`,
 * `parameter wall = 3` / `파라미터 wall = 3`, `drawing view move` / `도면 뷰 이동`).
 */
function findFirstDivergentNodeIndex(
  shorter: readonly StudioDoc['nodes'][number][],
  longer: readonly StudioDoc['nodes'][number][],
): number {
  for (let i = 0; i < shorter.length; i++) {
    if (shorter[i]?.kind !== longer[i]?.kind || stableJsonChanged(shorter[i], longer[i])) {
      return i;
    }
  }
  return shorter.length;
}

export function describeHistoryAction(
  before: StudioDoc,
  after: StudioDoc,
  locale: StudioLocale = loadStudioLocale(),
): string {
  const beforeHasFrozen = before.nodes.some(isFrozenHistoryBaseNode);
  const afterHasFrozen = after.nodes.some(isFrozenHistoryBaseNode);
  if (!beforeHasFrozen && afterHasFrozen) {
    return studioT(locale, 'directMain.freezeBtn');
  }
  if (beforeHasFrozen && !afterHasFrozen && after.nodes.length >= before.nodes.length) {
    return studioT(locale, 'history.action.unfreezeHistory');
  }
  const beforeDerivedCount = before.derivedLinks?.length ?? 0;
  const afterDerivedCount = after.derivedLinks?.length ?? 0;
  if (afterDerivedCount > beforeDerivedCount) {
    return studioT(locale, 'history.action.derivePart');
  }
  if (afterDerivedCount < beforeDerivedCount) {
    return studioT(locale, 'history.action.breakDerivedLink');
  }
  if (afterDerivedCount > 0 && before.derivedLinks !== after.derivedLinks && stableJsonChanged(before.derivedLinks, after.derivedLinks)) {
    return studioT(locale, 'history.action.syncDerivedLink');
  }
  if (before.assemblySteps !== after.assemblySteps && stableJsonChanged(before.assemblySteps, after.assemblySteps)) {
    return studioT(locale, 'history.action.editAssemblySteps');
  }
  const isPcbAutoEnclosureNode = (n: StudioDoc['nodes'][number] | undefined): boolean =>
    Boolean(
      n && (
        n.id === 'pcb_auto_enclosure_base'
        || (typeof n.id === 'string' && n.id.startsWith('pcb_enc_'))
        || ('made' in n && n.made?.command === 'pcb-auto-enclosure')
      ),
    );
  const beforeHasEnc = before.nodes.some(isPcbAutoEnclosureNode);
  const afterHasEnc = after.nodes.some(isPcbAutoEnclosureNode);
  if (beforeHasEnc || afterHasEnc) {
    if (!beforeHasEnc && afterHasEnc) {
      return studioT(locale, 'history.feature.pcbAutoEnclosure');
    }
    if (beforeHasEnc && !afterHasEnc) {
      return studioT(locale, 'history.action.pcbAutoEnclosureDelete');
    }
    const beforeEnc = before.nodes.filter(isPcbAutoEnclosureNode);
    const afterEnc = after.nodes.filter(isPcbAutoEnclosureNode);
    if (stableJsonChanged(beforeEnc, afterEnc)) {
      const beforeRest = before.nodes.filter(n => !isPcbAutoEnclosureNode(n));
      const afterRest = after.nodes.filter(n => !isPcbAutoEnclosureNode(n));
      if (!stableJsonChanged(beforeRest, afterRest)) {
        return studioT(locale, 'history.action.pcbAutoEnclosureEdit');
      }
    }
  }
  if (after.nodes.length > before.nodes.length) {
    const diffCount = after.nodes.length - before.nodes.length;
    const insertIdx = findFirstDivergentNodeIndex(before.nodes, after.nodes);
    const insertedSlice = after.nodes.slice(insertIdx, insertIdx + diffCount);
    // Switching a Fastener from Modelled (helix) back to Cosmetic grows `nodes.length` (e.g. 1 -> 5);
    // report "Edit Fastener" instead of "Delete Cylinder 20" / "Add Sketch" on Undo/Redo (#1531, #2058).
    const winStart = Math.max(0, insertIdx - 2);
    const beforeFastenerNear = before.nodes.slice(winStart, Math.min(before.nodes.length, insertIdx + 4))
      .some(n => n && 'made' in n && n.made?.command === 'fastener');
    const afterFastenerNear = after.nodes.slice(winStart, Math.min(after.nodes.length, insertIdx + diffCount + 4))
      .some(n => n && 'made' in n && n.made?.command === 'fastener');
    if (beforeFastenerNear && afterFastenerNear) {
      return studioT(locale, 'history.action.editFeature', { feature: studioT(locale, 'cmd.fastener') });
    }
    const batch = classifyNodeBatch(insertedSlice, locale, after.nodes);
    if (batch) return batch;
    // When inserting in the middle during Rollback (`insertIdx < before.nodes.length`),
    // describe the newly inserted feature rather than letting `describeChange` read the tail (#1574).
    if (insertIdx < before.nodes.length && insertedSlice.length > 0) {
      const inserted = insertedSlice[insertedSlice.length - 1]!;
      return localizeFeatureLabel(featureLabel(inserted, insertIdx + insertedSlice.length - 1, after.nodes), locale);
    }
  }
  if (after.nodes.length < before.nodes.length) {
    const diffCount = before.nodes.length - after.nodes.length;
    const removeIdx = findFirstDivergentNodeIndex(after.nodes, before.nodes);
    const removedSlice = before.nodes.slice(removeIdx, removeIdx + diffCount);
    // Editing a Fastener between Cosmetic (multi-node sketch/extrude chain) and Modelled (1 helix node)
    // shrinks `nodes.length` (e.g. 5 -> 1); report "Edit Fastener" instead of "Delete Sketch · Polygon" (#1531, #2058).
    const winStart = Math.max(0, removeIdx - 2);
    const beforeHasFastener = before.nodes.slice(winStart, Math.min(before.nodes.length, removeIdx + diffCount + 4))
      .some(n => n && 'made' in n && n.made?.command === 'fastener');
    const afterHasFastener = after.nodes.slice(winStart, Math.min(after.nodes.length, removeIdx + 4))
      .some(n => n && 'made' in n && n.made?.command === 'fastener');
    if (beforeHasFastener && afterHasFastener) {
      return studioT(locale, 'history.action.editFeature', { feature: studioT(locale, 'cmd.fastener') });
    }
    const removed = classifyNodeBatch(removedSlice, locale, before.nodes);
    if (removed) return studioT(locale, 'history.action.deleteFeature', { feature: removed });
    if ((removeIdx < after.nodes.length || removedSlice.length > 1) && removedSlice.length > 0) {
      const removedNode = removedSlice[removedSlice.length - 1]!;
      return studioT(locale, 'history.action.deleteFeature', {
        feature: localizeFeatureLabel(featureLabel(removedNode, removeIdx + removedSlice.length - 1, before.nodes), locale),
      });
    }
  }
  if (after.nodes.length === before.nodes.length) {
    const prevParams = before.parameters ?? {};
    const nextParams = after.parameters ?? {};
    const paramKeys = new Set([...Object.keys(prevParams), ...Object.keys(nextParams)]);
    const changedParamKeys = [...paramKeys].filter(k => prevParams[k] !== nextParams[k]);
    const nodesOnlyMadeValuesDiff = changedParamKeys.length > 0 && before.nodes.every((bn, idx) => {
      const an = after.nodes[idx];
      if (bn === an) return true;
      if (!an || bn.kind !== an.kind) return false;
      const bRest = { ...(bn as Record<string, unknown>) };
      const aRest = { ...(an as Record<string, unknown>) };
      delete bRest.made;
      delete aRest.made;
      return !stableJsonChanged(bRest, aRest);
    });
    if (nodesOnlyMadeValuesDiff) {
      if (changedParamKeys.length === 1) {
        const k = changedParamKeys[0]!;
        const v = nextParams[k];
        return typeof v === 'number'
          ? studioT(locale, 'history.action.paramValue', { name: k, value: v })
          : studioT(locale, 'history.action.param', { name: k });
      }
      return studioT(locale, 'history.action.paramsCount', { count: changedParamKeys.length });
    }
    const editedOwner = classifyEditedOwningFeature(before.nodes, after.nodes, locale);
    if (editedOwner) {
      return editedOwner.alreadyAction
        ? editedOwner.label
        : studioT(locale, 'history.action.editFeature', { feature: editedOwner.label });
    }
  }
  const base = describeChange(before, after);
  if (base !== 'change') {
    if (base === 'Remove History') return studioT(locale, 'history.action.removeHistory');
    if (base === 'body look') {
      if (isBodyRenameOnly(before.bodies, after.bodies)) {
        return studioT(locale, 'history.action.bodyRename');
      }
      if (isBodyMaterialOnly(before.bodies, after.bodies)) {
        return studioT(locale, 'history.action.bodyMaterial');
      }
      const vis = isBodyVisibilityOnly(before.bodies, after.bodies);
      if (vis === 'hide') return studioT(locale, 'history.action.bodyHide');
      if (vis === 'show') return studioT(locale, 'history.action.bodyShow');
      if (vis === 'toggle') return studioT(locale, 'history.action.bodyVisibility');
      return studioT(locale, 'history.action.bodyLook');
    }
    if (base.startsWith('delete ')) {
      return studioT(locale, 'history.action.deleteFeature', {
        feature: localizeFeatureLabel(base.slice('delete '.length), locale),
      });
    }
    if (base.startsWith('edit ')) {
      return studioT(locale, 'history.action.editFeature', {
        feature: localizeFeatureLabel(base.slice('edit '.length), locale),
      });
    }
    return localizeFeatureLabel(base, locale);
  }
  const prevParams = before.parameters ?? {};
  const nextParams = after.parameters ?? {};
  const changedParams: string[] = [];
  const allKeys = new Set([...Object.keys(prevParams), ...Object.keys(nextParams)]);
  for (const key of allKeys) {
    if (prevParams[key] !== nextParams[key]) changedParams.push(key);
  }
  if (changedParams.length === 1) {
    const k = changedParams[0];
    const v = nextParams[k];
    return typeof v === 'number'
      ? studioT(locale, 'history.action.paramValue', { name: k, value: v })
      : studioT(locale, 'history.action.param', { name: k });
  }
  if (changedParams.length > 1) {
    return studioT(locale, 'history.action.paramsCount', { count: changedParams.length });
  }
  if (before.drawing !== after.drawing && stableJsonChanged(before.drawing, after.drawing)) {
    return describeDrawingAction(before.drawing, after.drawing, locale);
  }
  if ((before.mates?.length ?? 0) !== (after.mates?.length ?? 0)) {
    return (after.mates?.length ?? 0) > (before.mates?.length ?? 0)
      ? studioT(locale, 'history.action.addMate')
      : studioT(locale, 'history.action.removeMate');
  }
  if (before.mates !== after.mates && stableJsonChanged(before.mates, after.mates)) {
    const prevMates = before.mates ?? [];
    const nextMates = after.mates ?? [];
    if (prevMates.length === nextMates.length) {
      const changed: number[] = [];
      for (let i = 0; i < nextMates.length; i++) {
        if (stableJsonChanged(prevMates[i], nextMates[i])) changed.push(i);
      }
      if (changed.length === 1) {
        const idx = changed[0];
        const prevM = prevMates[idx] as { name?: string; angle?: number };
        const nextM = nextMates[idx] as { name?: string; angle?: number };
        if (typeof prevM.angle === 'number' && typeof nextM.angle === 'number' && prevM.angle !== nextM.angle) {
          const fallbackName = `${studioT(locale, 'assemble.jointFallbackName')} ${idx + 1}`;
          return studioT(locale, 'history.action.jointAngleChange', {
            name: (nextM.name && nextM.name.trim()) || (prevM.name && prevM.name.trim()) || fallbackName,
            from: Number(prevM.angle.toFixed(1)),
            to: Number(nextM.angle.toFixed(1)),
          });
        }
      }
    }
    return studioT(locale, 'history.action.editMate');
  }
  if ((before.instances?.length ?? 0) !== (after.instances?.length ?? 0)) {
    return (after.instances?.length ?? 0) > (before.instances?.length ?? 0)
      ? studioT(locale, 'history.action.placeAssemblyPart')
      : studioT(locale, 'history.action.removeAssemblyPart');
  }
  if (before.instances !== after.instances && stableJsonChanged(before.instances, after.instances)) {
    return studioT(locale, 'history.action.editAssemblyPart');
  }
  if (before.bodies !== after.bodies && stableJsonChanged(before.bodies, after.bodies)) {
    return isBodyRenameOnly(before.bodies, after.bodies)
      ? studioT(locale, 'history.action.bodyRename')
      : studioT(locale, 'history.action.materialAssignment');
  }
  if (before.render !== after.render) {
    if (stableJsonChanged(before.render?.appearances, after.render?.appearances)) {
      return studioT(locale, 'history.action.materialAssignment');
    }
    return studioT(locale, 'history.action.renderSettings');
  }
  if (before.machining !== after.machining && stableJsonChanged(before.machining, after.machining)) {
    return studioT(locale, 'cam.history.editSetup');
  }
  if (before.process !== after.process) {
    return after.process
      ? studioT(locale, 'history.action.processNamed', { process: after.process })
      : studioT(locale, 'history.action.manufacturingProcess');
  }
  if (before.direct !== after.direct) return studioT(locale, 'history.action.directEdit');
  if (before.simulation !== after.simulation && stableJsonChanged(before.simulation, after.simulation)) {
    return studioT(locale, 'history.action.simulationStudy');
  }
  return studioT(locale, 'history.action.change');
}

export function createStudioHistoryControls({ document, sketch, cage, skeleton, jointPose, explodeView, inspection, featureDraft, labsSandboxActive, drawing }: HistoryControlsOptions) {
  const locale = loadStudioLocale();
  const available = sketch.availability ?? cage?.availability ?? skeleton?.availability;
  const hasFeatureDraft = Boolean(!available && featureDraft?.dirty);
  const featureDraftIsolated = Boolean(!available && !hasFeatureDraft && featureDraft?.isolated);
  const canRedoFeatureDraft = Boolean(!available && !hasFeatureDraft && featureDraft?.canRedo && featureDraft?.redo);
  const inspectionIsolated = !available && !hasFeatureDraft && !canRedoFeatureDraft && Boolean(inspection?.active);
  const inspectionGuardWhenEmpty = inspectionIsolated && inspection?.guardWhenEmpty !== false;
  const drawingIsolated = !available && !hasFeatureDraft && !canRedoFeatureDraft && !inspectionGuardWhenEmpty && (drawing ?? isDrawingUndoIsolationActive());
  const draftLabel = cage
    ? studioT(locale, 'history.draft.cage')
    : skeleton
      ? studioT(locale, 'history.draft.sketch3d')
      : sketch.editing
        ? studioT(locale, 'history.draft.sketch')
        : null;
  const undo = document.undo.at(-1), redo = document.redo.at(-1);
  const canUndoEntry = (entry: { doc: StudioDoc; documentBoundary?: boolean } | undefined): boolean => {
    if (!entry) return false;
    if (!drawingIsolated) return true;
    return !entry.documentBoundary && isDrawingOnlyHistoryStep(entry.doc, document.current);
  };
  const canRedoEntry = (entry: { doc: StudioDoc; documentBoundary?: boolean } | undefined): boolean => {
    if (!entry) return false;
    if (!drawingIsolated) return true;
    return !entry.documentBoundary && isDrawingOnlyHistoryStep(document.current, entry.doc);
  };
  const undoAllowed = canUndoEntry(undo);
  const redoAllowed = canRedoEntry(redo);
  const labsDemoUndoAvailable = !available && !hasFeatureDraft && !inspectionGuardWhenEmpty && !drawingIsolated && !undoAllowed && Boolean(labsSandboxActive);
  const labsDemoLabel = studioT(locale, 'history.action.loadLabsDemo');
  const inspectionUndoAvailable = inspectionIsolated && Boolean(inspection?.availability.undo);
  const inspectionRedoAvailable = inspectionIsolated && Boolean(inspection?.availability.redo);
  const inspectionLabel = studioT(locale, 'history.action.inspectionView');
  const explodeUndoAvailable = !available && !hasFeatureDraft && !inspectionGuardWhenEmpty && !drawingIsolated && Boolean(explodeView?.availability.undo);
  const explodeRedoAvailable = !available && !hasFeatureDraft && !inspectionGuardWhenEmpty && !drawingIsolated && Boolean(explodeView?.availability.redo);
  const explodeLabel = studioT(locale, 'history.action.explodeView');
  const jointPoseUndoAvailable = !available && !hasFeatureDraft && !inspectionGuardWhenEmpty && !drawingIsolated && !explodeUndoAvailable && Boolean(jointPose?.availability.undo);
  const jointPoseRedoAvailable = !available && !hasFeatureDraft && !inspectionGuardWhenEmpty && !drawingIsolated && !explodeRedoAvailable && Boolean(jointPose?.availability.redo);
  const jointPoseLabel = studioT(locale, 'history.action.jointPose');
  return {
    undo: {
      disabled: available
        ? !available.undo
        : hasFeatureDraft
          ? false
          : inspectionGuardWhenEmpty
            ? !inspectionUndoAvailable
            : inspectionUndoAvailable
              ? false
              : explodeUndoAvailable
              ? false
              : jointPoseUndoAvailable
                ? false
                : labsDemoUndoAvailable
                  ? false
                  : !undoAllowed,
      text: draftLabel
        ? studioT(locale, 'history.undoAction', { action: draftLabel })
        : hasFeatureDraft
          ? studioT(locale, 'history.undoAction', { action: studioT(locale, 'history.draft.feature') })
          : inspectionGuardWhenEmpty
            ? (inspectionUndoAvailable
                ? studioT(locale, 'history.undoAction', { action: inspectionLabel })
                : studioT(locale, 'history.inspection.nothingToUndo'))
            : inspectionUndoAvailable
              ? studioT(locale, 'history.undoAction', { action: inspectionLabel })
              : explodeUndoAvailable
              ? studioT(locale, 'history.undoAction', { action: explodeLabel })
              : jointPoseUndoAvailable
                ? studioT(locale, 'history.undoAction', { action: jointPoseLabel })
                : undoAllowed && undo
                  ? studioT(locale, 'history.undoAction', { action: describeHistoryAction(undo.doc, document.current, locale) })
                  : labsDemoUndoAvailable
                    ? studioT(locale, 'history.undoAction', { action: labsDemoLabel })
                    : drawingIsolated
                      ? studioT(locale, 'drawWs.undo.nothingToUndo')
                      : studioT(locale, 'history.nothingToUndo'),
    },
    redo: {
      disabled: available
        ? !available.redo
        : hasFeatureDraft
          ? true
          : canRedoFeatureDraft
            ? false
            : inspectionGuardWhenEmpty
              ? !inspectionRedoAvailable
              : inspectionRedoAvailable
                ? false
                : explodeRedoAvailable
                ? false
                : jointPoseRedoAvailable
                  ? false
                  : !redoAllowed,
      text: draftLabel
        ? studioT(locale, 'history.redoAction', { action: draftLabel })
        : hasFeatureDraft
          ? studioT(locale, 'history.nothingToRedo')
          : canRedoFeatureDraft
            ? studioT(locale, 'history.redoAction', { action: studioT(locale, 'history.draft.feature') })
            : inspectionGuardWhenEmpty
              ? (inspectionRedoAvailable
                  ? studioT(locale, 'history.redoAction', { action: inspectionLabel })
                  : studioT(locale, 'history.inspection.nothingToRedo'))
              : inspectionRedoAvailable
                ? studioT(locale, 'history.redoAction', { action: inspectionLabel })
                : explodeRedoAvailable
                ? studioT(locale, 'history.redoAction', { action: explodeLabel })
                : jointPoseRedoAvailable
                  ? studioT(locale, 'history.redoAction', { action: jointPoseLabel })
                  : redoAllowed && redo
                    ? studioT(locale, 'history.redoAction', { action: describeHistoryAction(document.current, redo.doc, locale) })
                    : drawingIsolated
                      ? studioT(locale, 'drawWs.redo.nothingToRedo')
                      : studioT(locale, 'history.nothingToRedo'),
    },
    replay(forward: boolean, event?: MouseEvent<HTMLButtonElement>) {
      const draft = cage ?? skeleton;
      const liveEntry = forward
        ? (document.currentRedo?.current.at(-1) ?? redo)
        : (document.currentUndo?.current.at(-1) ?? undo);
      if (draft) {
        if (forward) draft.redo(); else draft.undo();
      } else if (sketch.editing) {
        sketch.replay(forward);
      } else if (!forward && featureDraft?.dirty) {
        featureDraft.undo();
      } else if (!forward && featureDraftIsolated) {
        featureDraft?.onIsolatedBoundary?.();
      } else if (forward && canRedoFeatureDraft && featureDraft?.redo) {
        featureDraft.redo();
      } else if (inspectionGuardWhenEmpty) {
        const canStep = forward ? Boolean(inspection?.availability.redo) : Boolean(inspection?.availability.undo);
        if (canStep) {
          if (forward) inspection!.redo(); else inspection!.undo();
        } else {
          inspection?.onBlocked?.(forward ? 'redo' : 'undo');
        }
      } else if (inspectionIsolated && (forward ? Boolean(inspection?.availability.redo) : Boolean(inspection?.availability.undo))) {
        // Pure display/analysis overlays (`zebra`, `curvature`) undo local view transitions while available,
        // then fall straight through to the modeling document stack once exhausted (#1962).
        if (forward) inspection!.redo(); else inspection!.undo();
      } else if (!drawingIsolated && (forward ? explodeView?.availability.redo : explodeView?.availability.undo)) {
        if (forward) explodeView!.redo(); else explodeView!.undo();
      } else if (!drawingIsolated && (forward ? jointPose?.availability.redo : jointPose?.availability.undo)) {
        if (forward) jointPose!.redo(); else jointPose!.undo();
      } else if (liveEntry) {
        if (drawingIsolated) {
          const allowed = forward ? canRedoEntry(liveEntry) : canUndoEntry(liveEntry);
          if (!allowed) {
            notifyDrawingUndoBlocked(forward ? 'redo' : 'undo');
            return;
          }
        }
        document.replay(forward, event);
      } else if (!forward && labsDemoUndoAvailable) {
        document.replay(false, event);
      }
    },
  };
}
