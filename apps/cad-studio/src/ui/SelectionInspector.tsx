import { selectedFaceGeometry } from './selectedFaceGeometry';
import { bodyTopologyLabel } from './bodyTopologyLabel';
import { Children, memo, useId, useState, type ReactNode, type Dispatch, type SetStateAction, type MouseEventHandler } from 'react';
import { lazyNamed } from '../app/resilientLazy';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import { assessDocumentPrintFacePlacement, bodyPrintFace } from '@barocss/cad-model/mfg';
import type { BodyResult } from '@barocss/cad-model/engine';
import { selectedBodies, refOf, lastFeature, type Selection } from '@barocss/cad-model/app';
import { bodyMaterialOf, bodyName, lookOf, withLook } from '@barocss/cad-model/app';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { formatBodyTopologyName, formatTreeBodyDisplayName } from './BodyBrowserRows';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { bodyIdentityProvenance, bodyUnitProvenance } from '@barocss/cad-model/app';
import { bodyBounds, nativeBoundsOf } from '@barocss/cad-model/engine';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { fastenerThread } from '@barocss/cad-model/app';
import { fastenerSizesOf } from '@barocss/cad-model/engine/fastenerSizeRows';
import { emptySel } from '../app/studioConstants';
import { isBodyLocked } from '../app/multiBodyActions';
import { MultiBodyInspector } from './MultiBodyInspector';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { PointCloudInspector } from './PointCloudInspector';
import { cadContractAttrs } from './cadContract';
import { classifyBodyMass, summarizeGroupMass } from './massSummary';
import { MassSummarySection, massSummaryBadge } from './MassSummarySection';
import { quantityText } from './quantityText';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatCutListSectionLabel } from './CutListDialog';
import { translateMassSew } from '../i18n/surfaceMassI18n';
import { FeatureHeroCard } from './FeatureHeroCard';
import { resolveContextPrimaryActions, resolveSelectedFeatureHero, type ContextPrimaryActionId } from './featureHeroModel';
import { applyUnfoldedSheet3DOverride, buildUnfoldedSheet3DBody } from '../sheet/sheetUnfold3d';

/**
 * Divergence-theorem closed-mesh signed volume (mm³) & centroid (mm) fallback for SubD / faceted solids
 * whose deferred worker `massRef` stays pending in CPU mode (#1604).
 */
function computeClosedMeshVolumeAndCentroid(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
): { volume: number; centroid: [number, number, number] } | null {
  if (!positions || !indices || indices.length < 12) return null;
  let vol6 = 0;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const x0 = positions[i0], y0 = positions[i0 + 1], z0 = positions[i0 + 2];
    const x1 = positions[i1], y1 = positions[i1 + 1], z1 = positions[i1 + 2];
    const x2 = positions[i2], y2 = positions[i2 + 1], z2 = positions[i2 + 2];
    const v6 = x0 * (y1 * z2 - z1 * y2) - y0 * (x1 * z2 - z1 * x2) + z0 * (x1 * y2 - y1 * x2);
    if (!Number.isFinite(v6)) return null;
    vol6 += v6;
    cx += v6 * (x0 + x1 + x2);
    cy += v6 * (y0 + y1 + y2);
    cz += v6 * (z0 + z1 + z2);
  }
  const volume = Math.abs(vol6) / 6;
  if (!(Number.isFinite(volume) && volume > 1e-6)) return null;
  const inv4v = 1 / (4 * vol6);
  const centroid: [number, number, number] = [cx * inv4v, cy * inv4v, cz * inv4v];
  if (!centroid.every(Number.isFinite)) return null;
  return { volume, centroid };
}

/**
 * Triangle-mesh surface area fallback (mm²) for bodies such as Pipe / open-path sweep whose
 * analytic `body.area` or `mesh.faces[].area` is omitted or zero (#1980).
 */
export function computeMeshSurfaceAreaMm2(
  positions: ArrayLike<number> | undefined,
  indices: ArrayLike<number> | undefined,
): number {
  if (!positions || !indices || indices.length < 3) return 0;
  let area = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    const triArea = 0.5 * Math.hypot(cx, cy, cz);
    if (Number.isFinite(triArea) && triArea > 0) area += triArea;
  }
  return Number.isFinite(area) ? area : 0;
}

/** Resolves positive finite surface area (mm²) from exact body area, display faces, or triangle mesh fallback (#1980). */
export function resolveBodySurfaceAreaMm2(body: Pick<BodyResult, 'area' | 'mesh'>): number {
  if (typeof body.area === 'number' && Number.isFinite(body.area) && body.area > 0) {
    return body.area;
  }
  const faceSum = (body.mesh?.faces ?? []).reduce(
    (acc, f) => (Number.isFinite(f.area) && f.area > 0 ? acc + f.area : acc),
    0,
  );
  if (faceSum > 0) return faceSum;
  return computeMeshSurfaceAreaMm2(body.mesh?.positions, body.mesh?.indices);
}

const PART_SKETCH_NODE_KINDS = new Set(['sketch', 'driven-sketch', 'rounded-rectangle-inset', 'skeleton']);
const PART_DATUM_NODE_KINDS = new Set([
  'offset-plane',
  'midplane',
  'three-point-plane',
  'plane-at-angle',
  'tangent-plane',
  'plane-along-path',
]);

export interface PartEmptyInspectorState {
  readonly kind: 'has-bodies' | 'has-instances' | 'empty' | 'sketches-only';
  readonly sketchCount: number;
  readonly datumCount: number;
  readonly instanceCount?: number;
}

/**
 * Classifies whether the Design inspector should show "Empty Part Studio" vs a
 * sketch/datum/instance summary card when `bodies.length === 0` (e.g. after undoing the first Extrude or viewing an assembly fixture, #1357, #1969).
 */
export function classifyPartEmptyInspectorState(
  doc: Pick<StudioDoc, 'nodes' | 'instances'>,
  bodyCount: number,
): PartEmptyInspectorState {
  let sketchCount = 0;
  let datumCount = 0;
  for (const node of doc.nodes) {
    if (!node || node.suppressed) continue;
    if (PART_SKETCH_NODE_KINDS.has(node.kind)) sketchCount += 1;
    else if (PART_DATUM_NODE_KINDS.has(node.kind)) datumCount += 1;
  }
  if (bodyCount > 0) {
    return { kind: 'has-bodies', sketchCount, datumCount };
  }
  const instanceCount = doc.instances?.length ?? 0;
  if (instanceCount > 0) {
    return { kind: 'has-instances', sketchCount, datumCount, instanceCount };
  }
  if (sketchCount > 0 || datumCount > 0) {
    return { kind: 'sketches-only', sketchCount, datumCount };
  }
  return { kind: 'empty', sketchCount: 0, datumCount: 0 };
}

export const CotsPhysicalOverrideControls = lazyNamed(
  () => import('./CotsPhysicalOverrideControls'),
  'CotsPhysicalOverrideControls',
);
interface SelectionInspectorProps {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; fresh: boolean; busy: boolean; massReady: boolean };
  selection: Selection;
  materialSettings: { material: string; setMaterial: Dispatch<SetStateAction<string>> };
  display: {
    showBox: boolean;
    setShowBox: Dispatch<SetStateAction<boolean>>;
    inertiaAt: 'centre' | 'origin';
    setInertiaAt: Dispatch<SetStateAction<'centre' | 'origin'>>;
    showMeshWireframe?: boolean;
    onToggleMeshWireframe?: () => void;
  };
  changes: { commit(next: StudioDoc): boolean; setSelection: Dispatch<SetStateAction<Selection>>; edgesToCurves(): void; edgePipe?(): void; edgeSweep?(): void; edgeMove?(): void; edgeRuledSurface?(): void; editEdgeSourceSketch?(): void; vertexStart3DSketch?(): void; vertexHole?(): void; vertex3DLine?(): void; vertex3DPipe?(): void; vertexThreePointPlaneSketch?(): void; onStartSketch?(): void; loadBendTable(body: BodyResult, file?: File): Promise<void>; setFlatView(key: string): void; unfoldedSheetKeys?: ReadonlySet<string>; toggleSheetUnfold3D?(key: string): void; setCutListView(open: boolean): void; separate(body: BodyResult): void; printFace?: { apply(body: BodyResult, faceIndex: number): void; reset(body: BodyResult): void }; fitBounds?(bounds?: BodyResult['mesh']['bounds']): void; vertexExtrude?: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement> }; matchBoxDimensions?: { width?: () => void; depth?: () => void; height?: () => void }; deleteSelection?(): void; exportSelectedStep?(indices: readonly number[]): void; exportSelectedStl?(indices: readonly number[]): void; onRunMeshCommand?(commandId: MeshQuickActionId, body?: BodyResult): void };
  /** 3MF / print placement grouping mode; defaults to component group when omitted. */
  printObjectsMode?: 'body' | 'component';
  /** Active Studio workspace so Assemble empty/overview states show assembly actions instead of Empty Part Studio (#1021, #1022). */
  workspace?: import('../app/workspaceIa').StudioWorkspace;
  assemblyActions?: {
    readonly onInsertPart?: () => void;
    readonly onAddMate?: () => void;
    readonly onOpenDesign?: () => void;
  };
  /** Direct <-> Parametric 1-Click Feature Hero Card & Context-Exact Primary Actions (UX Overhaul #4). */
  heroProps?: {
    readonly editNode: number | null;
    readonly hasOpenPathSweepCard?: boolean;
    readonly onOpenFeature?: (nodeIndex: number) => void;
    readonly onEditSketch?: (sketchIndex: number) => void;
    readonly onTriggerAction?: (actionId: ContextPrimaryActionId) => void;
    readonly onNotify?: (notice: { title: string; hint?: string }) => void;
  };
  children: ReactNode;
}
import { describePrintFaceStatus, formatMassBadgeLabel } from './selectionInspectorHelpers';
import { MeshToBrepConversionCard, type MeshQuickActionId } from './MeshToBrepConversionCard';
import { isMeshFacetedBody } from './meshToBrepFlowModel';
import { SelectionSingleBodyCard } from './SelectionSingleBodyCard';
import { SelectionTopologySection } from './SelectionTopologySection';
export { describePrintFaceStatus };

export const SelectionInspector = memo(function SelectionInspector({ model, selection, materialSettings, display, changes, printObjectsMode, workspace = 'Design', assemblyActions, heroProps, children }: SelectionInspectorProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const faceScopeId = useId();
  const [facePrintOpen, setFacePrintOpen] = useState(false);
  const [bodyDetailsOpen, setBodyDetailsOpen] = useState(false);
  const [bodyAppearanceOpen, setBodyAppearanceOpen] = useState(false);
  const [materialMassOpen, setMaterialMassOpen] = useState(false);
  const hasActiveChild = Children.toArray(children).some(Boolean);
  const { doc, evaluated, bodies, fresh, busy, massReady } = model;
  const printPending = !fresh || busy;
  const printFacePlacement = !printPending && bodies.some(b => bodyPrintFace(doc, b))
    ? assessDocumentPrintFacePlacement(doc, bodies, printObjectsMode ? { objects: printObjectsMode } : undefined)
    : null;
  const { material, setMaterial } = materialSettings;
  const { showBox, setShowBox, inertiaAt, setInertiaAt, showMeshWireframe, onToggleMeshWireframe } = display;
  const { commit, setSelection, edgesToCurves, loadBendTable, setFlatView, setCutListView, separate, fitBounds, vertexExtrude, matchBoxDimensions } = changes;
  const density = MATERIALS.find(m => m.id === material) ?? MATERIALS[0];
  const selectBodyIndex = (bodyIndex: number) => {
    setSelection({ faces: [], edges: [], bodies: [bodyIndex] });
  };
  const sel1 = selection.faces[0] ? { kind: 'face' as const, body: bodies[selection.faces[0].body], face: bodies[selection.faces[0].body]?.mesh.faces[selection.faces[0].face] }
    : selection.edges[0] ? { kind: 'edge' as const, body: bodies[selection.edges[0].body], edge: bodies[selection.edges[0].body]?.mesh.edges[selection.edges[0].edge] } : null;
  const localizeGeomLabel = (raw?: string): string | undefined => {
    if (!raw) return raw;
    const map: Readonly<Record<string, 'inspector.geom.planar' | 'inspector.geom.curved' | 'inspector.geom.unknown' | 'inspector.geom.line' | 'inspector.geom.straight' | 'inspector.geom.arc' | 'inspector.geom.circle' | 'inspector.geom.curve' | 'inspector.geom.spline'>> = {
      Planar: 'inspector.geom.planar',
      Curved: 'inspector.geom.curved',
      Unknown: 'inspector.geom.unknown',
      Line: 'inspector.geom.line',
      Straight: 'inspector.geom.straight',
      Arc: 'inspector.geom.arc',
      Circle: 'inspector.geom.circle',
      Curve: 'inspector.geom.curve',
      Spline: 'inspector.geom.spline',
    };
    const key = Object.hasOwn(map, raw) ? map[raw] : undefined;
    return key ? t(key) : raw;
  };
  const localizeBodyNoteText = (raw: string, translate: typeof t): string => {
    const disconnectedMatch = /^(?:Contains\s+)?(\d+)\s+(?:separate|disconnected)\s+solid\s+pieces?(?:\s+grouped\s+(?:as|under)\s+one\s+body)?\.?$/i.exec(raw.trim());
    if (disconnectedMatch) {
      return translate('inspector.note.disconnectedPieces', { count: disconnectedMatch[1] });
    }
    const frameMemberMatch = /^Frame member\s+(\d+)\s+(?:of\s+(\d+)|\((\d+)\s+output members?\)):\s*point\s+(\d+)\s*→\s*point\s+(\d+)(,\s*mirrored)?$/i.exec(raw);
    if (frameMemberMatch) {
      const member = frameMemberMatch[1];
      const ofTotal = frameMemberMatch[2];
      const outTotal = frameMemberMatch[3];
      const from = frameMemberMatch[4];
      const to = frameMemberMatch[5];
      const mirrored = Boolean(frameMemberMatch[6]);
      if (outTotal) {
        return translate('inspector.note.frameMemberOutput', { member, total: outTotal, from, to });
      }
      return translate(mirrored ? 'inspector.note.frameMemberMirrored' : 'inspector.note.frameMember', {
        member,
        total: ofTotal ?? '',
        from,
        to,
      });
    }
    const frameSectionMatch = /^Member:\s*(.+?)\s*·\s*section\s*([0-9.]+)\s*mm²\s*·\s*length\s*([0-9.]+)\s*mm$/i.exec(raw.trim());
    if (frameSectionMatch) {
      return translate('inspector.note.frameMemberSection', {
        section: formatCutListSectionLabel(frameSectionMatch[1]!, locale),
        area: frameSectionMatch[2]!,
        length: frameSectionMatch[3]!,
      });
    }
    const frameEndsMatch = /^Ends:\s*(.+)$/i.exec(raw.trim());
    if (frameEndsMatch) {
      return translate('inspector.note.frameEnds', { ends: frameEndsMatch[1]! });
    }
    const frameOuterEstMatch = /^Estimates,\s*not\s+your\s+stock's:\s*outerRadius\s*([0-9.]+)\s*mm\b.*$/i.exec(raw.trim());
    if (frameOuterEstMatch) {
      return translate('inspector.note.frameOuterRadiusEstimate', { radius: frameOuterEstMatch[1]! });
    }
    const sheetMatch = /^Sheet metal:\s*([0-9.]+ mm)\s+thick,\s*bends of inner radius\s*([0-9.]+ mm),\s*(?:K-factor\s*([0-9.]+)|K from bend table\s+(.+))$/i.exec(raw);
    if (sheetMatch) {
      return sheetMatch[3]
        ? translate('inspector.note.sheetRulesK', { t: sheetMatch[1], r: sheetMatch[2], k: sheetMatch[3] })
        : translate('inspector.note.sheetRulesTable', { t: sheetMatch[1], r: sheetMatch[2], table: sheetMatch[4] ?? '' });
    }
    if (/^K 0\.5 is an estimate/i.test(raw)) {
      return translate('inspector.note.kEstimateWarn');
    }
    const flatMatch = /^Flat pattern\s*([0-9.]+)\s*×\s*([0-9.]+)\s*mm,\s*(\d+)\s+bends?(?:,\s*(\d+)\s+forms?)?$/i.exec(raw);
    if (flatMatch) {
      return flatMatch[4]
        ? translate('inspector.note.flatSummaryForms', { w: flatMatch[1], h: flatMatch[2], bends: flatMatch[3], forms: flatMatch[4] })
        : translate('inspector.note.flatSummary', { w: flatMatch[1], h: flatMatch[2], bends: flatMatch[3] });
    }
    const noFlatMatch = /^No flat pattern:\s*(.+)$/i.exec(raw);
    if (noFlatMatch) {
      return translate('inspector.note.noFlatPattern', { reason: noFlatMatch[1] });
    }
    const convertedMeshMatch = /^Converted\s+([0-9,]+)\s+triangles\s*→\s*(\d+)\/(\d+)\s+analytic\s+faces\s*\(([^)]+)\)$/i.exec(raw);
    if (convertedMeshMatch) {
      const breakdown = convertedMeshMatch[4]
        .replace(/\bplanes?\b/gi, translate('inspector.sketch.plane'))
        .replace(/\bcylinders?\b/gi, translate('cmd.cylinder'))
        .replace(/\bcones?\b/gi, translate('cmd.cone'))
        .replace(/\bspheres?\b/gi, translate('cmd.sphere'));
      return translate('inspector.note.meshConverted', {
        triangles: convertedMeshMatch[1],
        analytic: convertedMeshMatch[2],
        total: convertedMeshMatch[3],
        breakdown,
      });
    }
    const fitDevMatch = /^Max\s+fit\s+deviation\s+([0-9.eE+-]+)\s*mm\s*·\s*watertight:\s*(yes|no)(?:\s*·\s*strict\s+B-rep:\s*(valid|invalid))?$/i.exec(raw);
    if (fitDevMatch) {
      const wt = fitDevMatch[2].toLowerCase() === 'yes' ? translate('meshFlow.watertightYes') : translate('meshFlow.watertightNo');
      if (fitDevMatch[3]) {
        const strictLabel = fitDevMatch[3].toLowerCase() === 'valid'
          ? translate('designPlugins.convergent.badge.strictValid')
          : translate('designPlugins.convergent.badge.needsReview');
        return translate('inspector.note.meshFitDeviationStrict', {
          err: fitDevMatch[1],
          watertight: wt,
          strict: strictLabel,
        });
      }
      return translate('inspector.note.meshFitDeviation', {
        err: fitDevMatch[1],
        watertight: wt,
      });
    }
    const subdCapsMatch = /^Caps:\s*G1\s+at\s+(\d+)\s+irregular\s+vert(?:ex|ices)\s*\((\d+)\s+caps?,\s*(\d+)\s+Catmull[–-]Clark\s+steps?\);\s*max\s+deviation\s+from\s+the\s+limit\s+surface\s+([0-9.eE+-]+)\s*mm\s*\(([^)]+)\)$/i.exec(raw);
    if (subdCapsMatch) {
      const rawPct = subdCapsMatch[5].trim();
      const pctOfSize = /^([0-9.eE+-]+%)\s+of\s+its\s+size$/i.exec(rawPct);
      const localizedPct = pctOfSize
        ? translate('inspector.note.pctOfSize', { pct: pctOfSize[1] })
        : rawPct;
      return translate('inspector.note.subdCapsG1', {
        vertices: subdCapsMatch[1],
        caps: subdCapsMatch[2],
        steps: subdCapsMatch[3],
        dev: subdCapsMatch[4],
        pct: localizedPct,
      });
    }
    const subdCreaseMatch = /^At crease, corner or boundary vertices the caps are\s+([0-9.eE+-]+)\s*mm from the limit\s*\(([^,)]+),\s*past 0\.2%\)/i.exec(raw);
    if (subdCreaseMatch) {
      const rawPct = subdCreaseMatch[2].trim();
      const pctOfSize = /^([0-9.eE+-]+%)\s+of\s+its\s+size$/i.exec(rawPct);
      const localizedPct = pctOfSize
        ? translate('inspector.note.pctOfSize', { pct: pctOfSize[1] })
        : rawPct;
      return translate('inspector.note.subdCreaseWarn', {
        dev: subdCreaseMatch[1],
        pct: localizedPct,
      });
    }
    const bendMatch = /^([^:]+):\s*([0-9.]+°),\s*allowance\s*([0-9.]+ mm),\s*setback\s*([0-9.]+ mm),\s*deduction\s*([0-9.-]+ mm)(.*)$/i.exec(raw);
    if (bendMatch) {
      const rawBendName = bendMatch[1].trim();
      const localizedBendName = /^bend(?:\s+\d+)?$/i.test(rawBendName)
        ? rawBendName.replace(/^bend/i, translate('inspector.note.bendLabel'))
        : rawBendName;
      return translate('inspector.note.bendDetail', {
        name: localizedBendName,
        angle: bendMatch[2],
        allowance: bendMatch[3],
        setback: bendMatch[4],
        deduction: bendMatch[5],
        extra: bendMatch[6] ?? '',
      });
    }
    const gearDimMatch = /^(?:Profile shift x\s*([^:]+):\s*)?Reference Ø([0-9.]+),\s*tip Ø([0-9.]+),\s*root Ø([0-9.]+),\s*base Ø([0-9.]+)\s*mm;\s*tooth\s*([0-9.]+)\s*mm at the reference circle$/i.exec(raw);
    if (gearDimMatch) {
      return gearDimMatch[1]
        ? translate('parts.note.gearDimensionsShifted', {
            shift: gearDimMatch[1].trim(),
            ref: gearDimMatch[2],
            tip: gearDimMatch[3],
            root: gearDimMatch[4],
            base: gearDimMatch[5],
            tooth: gearDimMatch[6],
          })
        : translate('parts.note.gearDimensions', {
            ref: gearDimMatch[2],
            tip: gearDimMatch[3],
            root: gearDimMatch[4],
            base: gearDimMatch[5],
            tooth: gearDimMatch[6],
          });
    }
    const gearRackMatch = /^Root cut by the basic rack \(tip radius\s*(-?[0-9.]+)\s*mm\):\s*the involute from Ø([0-9.]+)\s*\(the form circle\)(.*)$/i.exec(raw);
    if (gearRackMatch) {
      const tipNum = Number(gearRackMatch[1]);
      return translate('parts.note.gearRackRoot', {
        tipRadius: Number.isFinite(tipNum) && tipNum < 0 ? '—' : gearRackMatch[1],
        formDia: gearRackMatch[2],
        rest: gearRackMatch[3] ?? '',
      });
    }
    const gearSchematicMatch = /^Schematic root(.*)$/i.exec(raw);
    if (gearSchematicMatch) {
      return translate('parts.note.gearSchematicRoot', { rest: gearSchematicMatch[1] ?? '' });
    }
    const louverMatch = /^LOUVER\s+(.+)$/i.exec(raw);
    if (louverMatch) {
      return translate('parts.note.louverSpec', { dims: louverMatch[1].trim() });
    }
    const groupedPiecesMatch = /^Contains\s+(\d+)\s+(separate|disconnected)\s+solid\s+pieces\s+grouped\s+(?:as|under)\s+one\s+body(?:\s+[—-]\s+switch\s+Result\s+to\s+"Separate bodies"\s+to\s+keep\s+independent\s+solids)?\.?$/i.exec(raw);
    if (groupedPiecesMatch) {
      const key = groupedPiecesMatch[2].toLowerCase() === 'disconnected'
        ? 'inspector.note.disconnectedSolidPiecesGrouped'
        : 'inspector.note.separateSolidPiecesGrouped';
      return translate(key, { count: groupedPiecesMatch[1] });
    }
    const simplifiedMatch = /^Simplified:\s*([0-9,]+)\s*(?:→|->)\s*([0-9,]+)\s*triangles\s*\(stopped at (.+)\)\.?$/i.exec(raw);
    if (simplifiedMatch) {
      const stopReason = simplifiedMatch[3].trim().toLowerCase();
      const key = stopReason.includes('asked count')
        ? 'mesh.note.simplifiedTarget'
        : stopReason.includes('error bound')
          ? 'mesh.note.simplifiedError'
          : 'mesh.note.simplifiedBoundary';
      return translate(key, { before: simplifiedMatch[1], after: simplifiedMatch[2] });
    }
    const measuredDistMatch = /^Measured distance from the original:\s*at most\s*([0-9.eE+-]+\s*mm)\s*\(([0-9.eE+-]+\s*mm)\s*to it,\s*([0-9.eE+-]+\s*mm)\s*back;\s*RMS\s*([0-9.eE+-]+\s*mm),\s*over\s*([0-9,]+)\s*points\)\.?$/i.exec(raw);
    if (measuredDistMatch) {
      return translate('mesh.note.measuredDistance', {
        hausdorff: measuredDistMatch[1].trim(),
        toResult: measuredDistMatch[2].trim(),
        toOrig: measuredDistMatch[3].trim(),
        rms: measuredDistMatch[4].trim(),
        samples: measuredDistMatch[5].trim(),
      });
    }
    const endCapNoteMatch = /^End cap (over|inset in the bore of) member\s+(\d+)['’]s\s+(start|end):\s*([0-9.]+)\s+thick,\s*([0-9.]+)\s*mm²,\s*([0-9.]+)\s*mm³$/i.exec(raw.trim());
    if (endCapNoteMatch) {
      const fitKey = endCapNoteMatch[1].toLowerCase() === 'over'
        ? 'frame.note.endCapOver'
        : 'frame.note.endCapInset';
      const endLabel = endCapNoteMatch[3].toLowerCase() === 'start'
        ? translate('frame.note.endStart')
        : translate('frame.note.endEnd');
      return translate(fitKey, {
        member: endCapNoteMatch[2],
        end: endLabel,
        thickness: endCapNoteMatch[4],
        area: endCapNoteMatch[5],
        volume: endCapNoteMatch[6],
      });
    }
    const collapsesRefusedMatch = /^([0-9,]+)\s*collapses refused:\s*they would fold a triangle or break the surface\.?$/i.exec(raw);
    if (collapsesRefusedMatch) {
      return translate('mesh.note.collapsesRefused', { count: collapsesRefusedMatch[1].trim() });
    }
    return raw;
  };
  const faceGeometry = sel1?.kind === 'face' && sel1.face ? selectedFaceGeometry(sel1.face, fresh) : null;
  const { length: faces } = selection.faces;
  const { length: edges } = selection.edges;
  const selBodyIndices = selectedBodies(selection).filter(i => Boolean(bodies[i]));
  const selBodies = selBodyIndices.map(i => bodies[i]);
  const vertexBody = selection.vertices?.[0] ? bodies[selection.vertices[0].body] : undefined;
  const scanCloudBody = vertexBody?.family === 'point-cloud' ? vertexBody : undefined;
  const singlePointCloud = bodies.length === 1 && bodies[0].family === 'point-cloud' ? bodies[0] : undefined;
  const visiblePartBodies = (() => {
    const visible = bodies.filter(b => !lookOf(doc, b).hidden);
    const base = visible.length > 0 ? visible : bodies;
    return changes.unfoldedSheetKeys?.size
      ? applyUnfoldedSheet3DOverride(base as BodyResult[], changes.unfoldedSheetKeys)
      : base;
  })();
  const selMass = fresh && selBodies.length > 1 ? summarizeGroupMass(doc, selBodies, density.density) : null;
  const selBadge = selBodies.length > 1 ? massSummaryBadge(selMass, { fresh, busy }) : null;
  const partMass = !sel1 && !selBodies.length && visiblePartBodies.length > 0 && fresh
    ? summarizeGroupMass(doc, visiblePartBodies, density.density, { pending: !massReady })
    : null;
  const partBadge = !sel1 && !selBodies.length && visiblePartBodies.length > 0
    ? massSummaryBadge(partMass, { fresh, busy })
    : null;
  const featureHero = fresh && heroProps
    ? resolveSelectedFeatureHero({
        doc,
        bodies,
        selection,
        editNode: heroProps.editNode,
        hasOpenPathSweepCard: heroProps.hasOpenPathSweepCard,
      })
    : null;
  const contextPrimaryActions = fresh && heroProps?.onTriggerAction
    ? resolveContextPrimaryActions(selection, bodies)
    : [];
  return <aside className="card props" aria-label="Selection">
        {(featureHero || contextPrimaryActions.length > 0) && heroProps && (
          <FeatureHeroCard
            doc={doc}
            hero={featureHero}
            actions={contextPrimaryActions}
            disabled={!fresh || busy}
            onCommitDoc={commit}
            onOpenFeature={heroProps.onOpenFeature}
            onEditSketch={heroProps.onEditSketch}
            onTriggerAction={heroProps.onTriggerAction}
            onNotify={heroProps.onNotify}
          />
        )}
      <SelectionTopologySection selection={selection} changes={changes} t={t} faceScopeId={faceScopeId} facePrintOpen={facePrintOpen} setFacePrintOpen={setFacePrintOpen} doc={doc} bodies={bodies} fresh={fresh} busy={busy} printPending={printPending} printFacePlacement={printFacePlacement} commit={commit} edgesToCurves={edgesToCurves} fitBounds={fitBounds} vertexExtrude={vertexExtrude} matchBoxDimensions={matchBoxDimensions} sel1={sel1} localizeGeomLabel={localizeGeomLabel} faceGeometry={faceGeometry} faces={faces} edges={edges} selBodies={selBodies} scanCloudBody={scanCloudBody} />
        {selBodies.length > 0 && !fresh && <>
          <div className="card-title" style={{ marginTop: sel1 ? 10 : 0 }}>
            <span>{selBodies.length > 1 ? t('inspector.stale.bodyHeaderMany', { count: selBodies.length }) : t('inspector.stale.bodyHeader')}</span>
            <span className={`mass-badge ${busy ? 'muted' : 'warn'}`}>{busy ? t('inspector.stale.updatingBadge') : t('inspector.stale.staleBadge')}</span>
          </div>
          <div className="empty" aria-busy={busy || undefined} {...cadContractAttrs({ status: busy ? 'busy' : 'stale', scope: 'selection-mass' })}>{busy ? t('inspector.stale.updating') : t('inspector.stale.modelFailed')}</div>
        </>}
        {selBodies.length > 0 && fresh && <>
          {(!sel1 || selBodies.length > 1) && (
            <div className="card-title" style={{ marginTop: sel1 ? 10 : 0 }}>
              <span>{selBodies.length > 1 ? t('inspector.body.selectedCount', { count: selBodies.length }) : t('inspector.body.title')}</span>
              {selBadge && <span className={`mass-badge ${selBadge.tone}`}>{formatMassBadgeLabel(selBadge.label, t)}</span>}
            </div>
          )}
          {selMass && (() => {
            const box = nativeBoundsOf(selBodies);
            const selVolumeMm3 = selBodies.reduce(
              (sum, b) => (b.volume !== null && Number.isFinite(b.volume) && b.volume > 0 ? sum + b.volume : sum),
              0,
            );
            return <div className="selection-mass-summary">
              <MassSummarySection scope="selection" summary={selMass} bodies={bodies} onSelectBody={selectBodyIndex} />
              {selMass.kind !== 'pending' && selVolumeMm3 > 0 && (
                <div className="kv" data-selection-total-volume="true">
                  {t('inspector.volume')} <b>{quantityText(selVolumeMm3, fmt(Math.round(selVolumeMm3)))} mm³</b>
                </div>
              )}
              {selMass.kind !== 'pending' && <div className="kv" title={box.basis === 'native' ? t('inspector.bounds.basisNative') : t('inspector.bounds.basisMesh')}>{t('inspector.body.bounds')} <b>{[0, 1, 2].map(k => quantityText(box.max[k] - box.min[k], fmt(Math.round((box.max[k] - box.min[k]) * 100) / 100))).join(' × ')} mm{box.basis === 'display mesh' && selBodies.some(b => b.family === 'faceted') ? ` ${t('inspector.body.meshBasis')}` : ''}</b></div>}
            </div>;
          })()}
          {selBodies.length > 1 ? (
            <MultiBodyInspector
              doc={doc}
              bodies={bodies}
              selectedIndices={selBodyIndices}
              defaultMaterialId={material}
              materials={MATERIALS}
              commit={commit}
              setSelection={setSelection}
              onDeleteSelected={changes.deleteSelection}
              onExportSelectedStep={changes.exportSelectedStep}
              onExportSelectedStl={changes.exportSelectedStl}
            />
          ) : selBodies.slice(0, 1).map(rawBody => {
            const isUnfolded3D = Boolean(changes.unfoldedSheetKeys?.has(rawBody.key));
            const b = isUnfolded3D ? (buildUnfoldedSheet3DBody(rawBody) ?? rawBody) : rawBody;
            const bb = bodyBounds(b), { min, max } = bb, look = lookOf(doc, b), locked = isBodyLocked(doc, b), area = resolveBodySurfaceAreaMm2(b);
            if (b.family === 'point-cloud') {
              const opacityPct = Math.round((look.opacity ?? 1) * 100);
              const pcUnits = bodyUnitProvenance(doc, b), pcRef = b.ref ? `n${b.ref.node}.${b.ref.side}` : b.key;
              return <div key={b.key}>
                <label className="kv">{t('inspector.body.name')} <Input className="kv-input" aria-label={t('inspector.body.nameAria')} key={b.key + bodyName(doc, b)} defaultValue={bodyName(doc, b)}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }}
                  onBlur={e => {
                    const v = e.currentTarget.value.trim();
                    const prev = bodyName(doc, b);
                    if (!v) {
                      e.currentTarget.value = prev;
                      return;
                    }
                    if (v !== prev) commit(withLook(doc, b, { name: v }));
                  }} /></label>
                <label className="kv">{t('inspector.body.visible')} <Checkbox checked={!look.hidden} onChange={e => { if (!commit(withLook(doc, b, { hidden: !e.target.checked }))) return; if (!e.target.checked) setSelection(emptySel); }} /></label>
                <label className="kv" title={t('tree.ghostPassThrough')}>{t('inspector.body.ghost')} <Checkbox aria-label={t('tree.ghostPassThrough')} checked={!!look.ghost} onChange={e => commit(withLook(doc, b, { ghost: e.target.checked }))} /></label>
                <label className="kv">{t('inspector.body.opacity')} <span className="kv-opacity">
                  <Slider aria-label={t('inspector.body.opacity')} min={5} max={100} step={1} value={opacityPct}
                    onChange={e => { const pct = Math.max(5, Math.min(100, Number(e.currentTarget.value) || 100)); commit(withLook(doc, b, { opacity: pct >= 100 ? undefined : pct / 100 })); }} />
                  <span className="mono">{opacityPct}%</span>
                </span></label>
                <label className="kv"><span>{t('inspector.body.bounds')} <b>{quantityText(max[0] - min[0])} × {quantityText(max[1] - min[1])} × {quantityText(max[2] - min[2])} mm{bb.basis === 'display mesh' ? ` ${t('inspector.body.meshBasis')}` : ''}</b></span><span className="kv-check"><Checkbox aria-label={t('inspector.body.showBoxAria')} checked={showBox} onChange={e => setShowBox(e.target.checked)} /> {t('inspector.body.box')}</span></label>
                <div className="kv" aria-label={t('inspector.body.topologyAria')}>{t('inspector.body.type')} <b>{bodyTopologyLabel(b, t)}</b></div>
                <div className="kv" aria-label={t('inspector.body.identityAria')}>{t('inspector.diag.identity')} <b>{b.key} · {pcRef}</b></div>
                <div className="kv" aria-label={t('inspector.body.unitsAria')}>{t('inspector.diag.units')} <b>{pcUnits.summary}</b></div>
                <PointCloudInspector doc={doc} body={b} commit={commit} onFit={fitBounds} />
              </div>;
            }
            const topNode = evaluated?.nodes?.[refOf(b).node];
            const meshFallback = b.volume === null && b.topology?.kind !== 'sheet' && b.mesh?.indices?.length >= 12
              && (topNode?.kind?.startsWith('subd-') || b.family === 'faceted')
              ? computeClosedMeshVolumeAndCentroid(b.mesh.positions, b.mesh.indices)
              : null;
            const effectiveVolume = b.volume !== null ? b.volume : (meshFallback?.volume ?? null);
            const effectiveCentroid = b.centroid ?? meshFallback?.centroid ?? null;
            const mat = bodyMaterialOf(doc, b), own = mat.assumed ? density : mat.material;
            const unresolved = mat.unresolved !== undefined || mat.invalid;
            const massState = classifyBodyMass(doc, b, density.density);
            const idProv = bodyIdentityProvenance(doc, b, material);
            const opacityPct = Math.round((look.opacity ?? 1) * 100);
            const showMeshBasisSuffix = bb.basis === 'display mesh' && b.family === 'faceted';
            const boundsStr = `${quantityText(max[0] - min[0])} × ${quantityText(max[1] - min[1])} × ${quantityText(max[2] - min[2])} mm${showMeshBasisSuffix ? ` ${t('inspector.body.meshBasis')}` : ''}`;
            const fallbackMassG = effectiveVolume !== null && !unresolved && Number.isFinite(own.density)
              ? (effectiveVolume / 1000) * own.density
              : null;
            const massVal = massState.status === 'pending'
              ? (fallbackMassG !== null ? `${quantityText(fallbackMassG, fmt(Math.round(fallbackMassG * 10) / 10))} g` : '…')
              : massState.status === 'included'
                ? `${quantityText(massState.properties.mass, fmt(Math.round(massState.properties.mass * 10) / 10))} g`
                : massState.status === 'excluded'
                  ? translateMassSew(locale, 'mass.status.excluded')
                  : unresolved ? translateMassSew(locale, 'mass.status.unknown') : translateMassSew(locale, 'mass.status.unavailable');
            const volVal = effectiveVolume !== null
              ? `${quantityText(effectiveVolume, fmt(Math.round(effectiveVolume)))} mm³`
              : b.massRef !== undefined ? '…' : '—';
            const comVal = effectiveCentroid
              ? effectiveCentroid.map(v => fmt(Math.round(v * 100) / 100)).join(', ')
              : b.massRef !== undefined ? '…' : '—';
            const made = topNode && 'made' in topNode ? topNode.made : undefined;
            const fastenerSizes = fastenerSizesOf(doc);
            const threadInfo = made?.command === 'fastener' ? fastenerThread(made.values, fastenerSizes) : null;
            const bodyPf = bodyPrintFace(doc, b);
            const pfStatus = bodyPf ? describePrintFaceStatus(printFacePlacement, b.key, bodyPf.face, printPending, t) : null;
            const showBodyDetails = !sel1 || bodyDetailsOpen;
            const showMaterialMass = !sel1 || materialMassOpen;
            const massSummaryText = doc.bodies?.[b.key]?.physicalOverride
              ? `${fmt(Math.round(doc.bodies[b.key].physicalOverride!.massKg * 1000 * 10) / 10)} g`
              : massVal;

            return (
      <SelectionSingleBodyCard key={b.key} changes={changes} t={t} locale={locale} setBodyDetailsOpen={setBodyDetailsOpen} bodyAppearanceOpen={bodyAppearanceOpen} setBodyAppearanceOpen={setBodyAppearanceOpen} setMaterialMassOpen={setMaterialMassOpen} doc={doc} material={material} setMaterial={setMaterial} showBox={showBox} setShowBox={setShowBox} inertiaAt={inertiaAt} setInertiaAt={setInertiaAt} commit={commit} setSelection={setSelection} loadBendTable={loadBendTable} setFlatView={setFlatView} setCutListView={setCutListView} separate={separate} sel1={sel1} localizeBodyNoteText={localizeBodyNoteText} b={b} allBodies={bodies} bb={bb} look={look} locked={locked} area={area} mat={mat} own={own} unresolved={unresolved} massState={massState} idProv={idProv} opacityPct={opacityPct} boundsStr={boundsStr} massVal={massVal} volVal={volVal} comVal={comVal} made={made} fastenerSizes={fastenerSizes} threadInfo={threadInfo} bodyPf={bodyPf} pfStatus={pfStatus} showBodyDetails={showBodyDetails} showMaterialMass={showMaterialMass} massSummaryText={massSummaryText} showMeshWireframe={showMeshWireframe} onToggleMeshWireframe={onToggleMeshWireframe} />
            ); })}
        </>}
        {!sel1 && !selBodies.length && bodies.length > 0 && !fresh && (
          <div className="part-summary" {...cadContractAttrs({ status: busy ? 'busy' : 'stale', scope: 'part-mass' })}>
            <div className="card-title">
              <span>{bodies.length === 1 ? t('inspector.stale.partHeaderOne') : t('inspector.stale.partHeaderMany', { count: bodies.length })}</span>
              {partBadge && <span className={`mass-badge ${partBadge.tone}`}>{formatMassBadgeLabel(partBadge.label, t)}</span>}
            </div>
            <div className="empty" aria-busy={busy || undefined}>{busy ? t('inspector.stale.updating') : t('inspector.stale.modelFailed')}</div>
          </div>
        )}
        {!sel1 && !selBodies.length && !selection.vertices?.length && bodies.length > 0 && fresh && singlePointCloud && (
          <PointCloudInspector doc={doc} body={singlePointCloud} commit={commit} onFit={fitBounds} />
        )}
        {!sel1 && !selBodies.length && !selection.vertices?.length && bodies.length === 0 && !hasActiveChild && (
          workspace === 'Assemble' && (doc.instances?.length ?? 0) > 0 ? (
            <div className="insp-body part-summary" data-assembly-overview="true">
              <div className="insp-row-head">
                <span className="insp-group-title">{t('inspector.assemblyOverviewTitle')}</span>
                <span className="insp-pill">
                  {t('inspector.instanceCountMany', { count: doc.instances?.length ?? 0 })}
                </span>
              </div>
              <div className="insp-metrics">
                <div className="insp-metric">
                  <span className="insp-metric-label">{t('inspector.assemblyPartsLabel')}</span>
                  <b className="insp-metric-val">{doc.instances?.length ?? 0}</b>
                </div>
                <div className="insp-metric">
                  <span className="insp-metric-label">{t('inspector.assemblyMatesLabel')}</span>
                  <b className="insp-metric-val">{doc.mates?.length ?? 0}</b>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {assemblyActions?.onInsertPart && (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    data-assembly-overview-insert="true"
                    onClick={assemblyActions.onInsertPart}
                  >
                    {t('inspector.emptyAssemblyInsertCta')}
                  </Button>
                )}
                {assemblyActions?.onAddMate && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-assembly-overview-mate="true"
                    onClick={assemblyActions.onAddMate}
                  >
                    {t('assemble.toolbar.mate')}
                  </Button>
                )}
              </div>
            </div>
          ) : workspace === 'Assemble' ? (
            <div className="insp-body part-summary" data-empty-assembly-inspector="true">
              <div className="insp-row-head">
                <span className="insp-group-title">{t('inspector.emptyAssemblyTitle')}</span>
              </div>
              <div className="flex flex-col gap-1.5 pt-1">
                {assemblyActions?.onInsertPart && (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    className="w-full"
                    data-empty-assembly-insert-part="true"
                    onClick={assemblyActions.onInsertPart}
                  >
                    {t('inspector.emptyAssemblyInsertCta')}
                  </Button>
                )}
                {assemblyActions?.onOpenDesign && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    data-empty-assembly-create-part="true"
                    onClick={assemblyActions.onOpenDesign}
                  >
                    {t('inspector.emptyAssemblyDesignCta')}
                  </Button>
                )}
              </div>
            </div>
          ) : (() => {
            const emptyState = classifyPartEmptyInspectorState(doc, bodies.length);
            if (emptyState.kind === 'has-instances') {
              const count = emptyState.instanceCount ?? (doc.instances?.length ?? 0);
              return (
                <div className="insp-body part-summary" data-instances-only-part-inspector="true">
                  <div className="insp-row-head">
                    <span className="insp-group-title">{t('inspector.empty.hasInstancesTitle', { count })}</span>
                  </div>
                  <p className="m-0 text-[12px] leading-snug text-muted-foreground">
                    {t('inspector.empty.hasInstancesHint', { count })}
                  </p>
                </div>
              );
            }
            if (emptyState.kind === 'sketches-only') {
              const summaryBadge = emptyState.sketchCount > 0
                ? t('inspector.sketchOnlyNoBodies', { count: emptyState.sketchCount })
                : t('inspector.datumOnlyNoBodies', { count: emptyState.datumCount });
              return (
                <div className="insp-body part-summary" data-sketch-only-part-inspector="true">
                  <div className="insp-row-head">
                    <span className="insp-group-title">{t('inspector.partOverview')}</span>
                    <span className="insp-pill">{summaryBadge}</span>
                  </div>
                  <div className="flex flex-col gap-1.5 pt-1">
                    {emptyState.sketchCount > 0 && heroProps?.onTriggerAction && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          data-sketch-only-extrude="true"
                          onClick={() => heroProps.onTriggerAction?.('extrude')}
                        >
                          {t('cmd.extrude')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          data-sketch-only-revolve="true"
                          onClick={() => heroProps.onTriggerAction?.('revolve')}
                        >
                          {t('cmd.revolve')}
                        </Button>
                      </div>
                    )}
                    {changes.onStartSketch && (
                      <Button
                        type="button"
                        variant={emptyState.sketchCount > 0 && heroProps?.onTriggerAction ? 'outline' : 'default'}
                        size="sm"
                        className="w-full"
                        data-empty-doc-start-sketch="true"
                        onClick={() => changes.onStartSketch!()}
                      >
                        {t('inspector.startSketchCta')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            }
            return (
              <div className="insp-body part-summary" data-empty-doc-inspector="true">
                <div className="insp-row-head">
                  <span className="insp-group-title">{t('inspector.emptyDocTitle')}</span>
                </div>
                {changes.onStartSketch && (
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      className="w-full"
                      data-empty-doc-start-sketch="true"
                      onClick={() => changes.onStartSketch!()}
                    >
                      {t('inspector.startSketchCta')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })()
        )}
        {!sel1 && !selBodies.length && visiblePartBodies.length > 0 && fresh && partMass && !singlePointCloud && (() => {
          const box = nativeBoundsOf(visiblePartBodies);
          const hasFacetedBody = visiblePartBodies.some(b => b.family === 'faceted');
          const partBoundsStr = `${[0, 1, 2].map(k => quantityText(box.max[k] - box.min[k], fmt(Math.round((box.max[k] - box.min[k]) * 100) / 100))).join(' × ')} mm${box.basis === 'display mesh' && hasFacetedBody ? ` ${t('measure.meshSuffix')}` : ''}`;
          const totalVolumeMm3 = visiblePartBodies.reduce(
            (sum, b) => (b.volume !== null && Number.isFinite(b.volume) && b.volume > 0 ? sum + b.volume : sum),
            0,
          );
          const partVolumeStr = totalVolumeMm3 > 0
            ? `${quantityText(totalVolumeMm3, fmt(Math.round(totalVolumeMm3)))} mm³`
            : '—';
          const totalSurfaceAreaMm2 = visiblePartBodies.reduce((sum, b) => {
            const bodyArea = resolveBodySurfaceAreaMm2(b);
            return Number.isFinite(bodyArea) && bodyArea > 0 ? sum + bodyArea : sum;
          }, 0);
          const partSurfaceAreaStr = totalSurfaceAreaMm2 > 0
            ? `${quantityText(totalSurfaceAreaMm2, fmt(Math.round(totalSurfaceAreaMm2)))} mm²`
            : '—';
          const firstMeshBody = visiblePartBodies.find(b => isMeshFacetedBody(doc, b));
          const partBodyBreakdownCard = visiblePartBodies.length > 1 ? (
            <div className="insp-metric insp-metric-wide !flex-col !items-stretch gap-1" data-part-overview-breakdown="true">
              <span className="insp-metric-label">{t('inspector.partBodyBreakdown', { count: visiblePartBodies.length })}</span>
              <div className="flex flex-col gap-0.5">
                {(() => {
                  const breakdownRows = visiblePartBodies.map((b) => {
                    const bIdx = bodies.indexOf(b);
                    const rawBreakdownName = formatBodyTopologyName(formatStudioBodyName(doc, b, bodies, locale), b, t('common.surface'));
                    const localizedBreakdownName = formatTreeFeatureLabel(formatTreeBodyDisplayName(rawBreakdownName), locale);
                    const rawLastFeat = lastFeature(doc, b);
                    const terminalNode = doc.nodes[refOf(b).node];
                    const lastFeat = rawLastFeat
                      ? formatTreeFeatureLabel(rawLastFeat, locale)
                      : (terminalNode && 'made' in terminalNode && terminalNode.made?.command === 'mirror' ? t('cmd.mirror') : null);
                    const showLastFeat = Boolean(lastFeat && lastFeat !== localizedBreakdownName && formatTreeBodyDisplayName(lastFeat) !== localizedBreakdownName);
                    const baseDisplayName = showLastFeat ? `${localizedBreakdownName} · ${lastFeat}` : localizedBreakdownName;
                    return { b, bIdx, baseDisplayName };
                  });
                  const nameCounts = new Map<string, number>();
                  for (const row of breakdownRows) {
                    nameCounts.set(row.baseDisplayName, (nameCounts.get(row.baseDisplayName) ?? 0) + 1);
                  }
                  const nameSeen = new Map<string, number>();
                  return breakdownRows.map(({ b, bIdx, baseDisplayName }) => {
                    const totalSame = nameCounts.get(baseDisplayName) ?? 0;
                    const seq = (nameSeen.get(baseDisplayName) ?? 0) + 1;
                    nameSeen.set(baseDisplayName, seq);
                    const breakdownDisplayName = totalSame > 1 ? `${baseDisplayName} ${seq}` : baseDisplayName;
                    const bVol = b.volume !== null && Number.isFinite(b.volume) && b.volume > 0
                      ? `${quantityText(b.volume, fmt(Math.round(b.volume)))} mm³`
                      : '—';
                    const bClassified = classifyBodyMass(doc, b, density.density);
                    const bMass = bClassified.status === 'included'
                      ? `${quantityText(bClassified.properties.mass, fmt(Math.round(bClassified.properties.mass * 10) / 10))} g`
                      : null;
                    return (
                      <Button
                        key={b.key}
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('a11y.selection.selectBody', { name: breakdownDisplayName })}
                        data-part-breakdown-body={b.key}
                        onClick={() => selectBodyIndex(bIdx)}
                        title={breakdownDisplayName}
                        className="h-auto w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded px-2 py-1.5 text-left text-[11.5px] font-normal text-foreground/90 hover:bg-muted/70 border-0 bg-transparent"
                      >
                        <span className="min-w-0 break-words font-medium leading-snug">{breakdownDisplayName}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {bVol}{bMass ? ` · ${bMass}` : ''}
                        </span>
                      </Button>
                    );
                  });
                })()}
              </div>
            </div>
          ) : null;
          return (
            <div className="insp-body part-summary" data-part-overview="true">
              {firstMeshBody && (
                <MeshToBrepConversionCard
                  doc={doc}
                  body={firstMeshBody}
                  disabled={!fresh || busy}
                  commit={commit}
                  setSelection={setSelection}
                  onNotify={heroProps?.onNotify}
                  showMeshWireframe={showMeshWireframe}
                  onToggleMeshWireframe={onToggleMeshWireframe}
                  onRunMeshCommand={changes.onRunMeshCommand}
                />
              )}
              <div className="insp-row-head">
                <span className="insp-group-title">{t('inspector.partOverview')}</span>
                <span className="insp-pill" data-part-overview-body-count={bodies.length}>
                  {bodies.length === 1
                    ? t('inspector.bodyCountOne')
                    : t('inspector.bodyCountMany', { count: bodies.length })}
                </span>
              </div>
              {partBadge && <span className={`mass-badge ${partBadge.tone}`}>{formatMassBadgeLabel(partBadge.label, t)}</span>}
              {partMass.kind === 'complete' && partMass.properties ? (
                <div className="insp-metrics">
                  <div className="insp-metric">
                    <span className="insp-metric-label">{t('inspector.mass')}</span>
                    <b className="insp-metric-val">{quantityText(partMass.properties.mass, fmt(Math.round(partMass.properties.mass * 10) / 10))} g</b>
                  </div>
                  <div className="insp-metric" data-part-overview-volume="true">
                    <span className="insp-metric-label">{t('inspector.volume')}</span>
                    <b className="insp-metric-val">{partVolumeStr}</b>
                  </div>
                  <div className="insp-metric" data-part-overview-surface-area="true">
                    <span className="insp-metric-label">{t('inspector.body.surface')}</span>
                    <b className="insp-metric-val">{partSurfaceAreaStr}</b>
                  </div>
                  <div className="insp-metric insp-metric-wide !flex-col !items-stretch gap-0.5" data-part-com-card="true">
                    <span className="insp-metric-label">{t('inspector.comMm')}</span>
                    <b className="insp-metric-val block whitespace-normal break-words">{partMass.properties.centroid.map(v => fmt(Math.round(v * 100) / 100)).join(', ')}</b>
                  </div>
                  <div className="insp-metric insp-metric-wide !flex-col !items-stretch gap-1.5" data-part-bounds-card="true" title={box.basis === 'native' ? t('inspector.bounds.basisNative') : t('inspector.bounds.basisMesh')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="insp-metric-label">{t('inspector.bounds')}</span>
                      <label className={'insp-toggle-pill insp-toggle-pill-sm shrink-0 whitespace-nowrap' + (showBox ? ' on' : '')}>
                        <Checkbox aria-label={t('inspector.body.showBoxAria')} checked={showBox} onChange={e => setShowBox(e.target.checked)} />
                        <span>{t('inspector.box')}</span>
                      </label>
                    </div>
                    <b className="insp-metric-val block break-words">{partBoundsStr}</b>
                  </div>
                  {partBodyBreakdownCard}
                </div>
              ) : (
                <>
                  <MassSummarySection scope="part" summary={partMass} bodies={bodies} onSelectBody={selectBodyIndex} />
                  {partMass.kind !== 'pending' && totalVolumeMm3 > 0 && (
                    <div className="insp-metric" data-part-overview-volume="true">
                      <span className="insp-metric-label">{t('inspector.volume')}</span>
                      <b className="insp-metric-val">{partVolumeStr}</b>
                    </div>
                  )}
                  {partMass.kind !== 'pending' && totalSurfaceAreaMm2 > 0 && (
                    <div className="insp-metric" data-part-overview-surface-area="true">
                      <span className="insp-metric-label">{t('inspector.body.surface')}</span>
                      <b className="insp-metric-val">{partSurfaceAreaStr}</b>
                    </div>
                  )}
                  {partMass.kind !== 'pending' && (
                    <div className="insp-metric insp-metric-wide !flex-col !items-stretch gap-1.5" data-part-bounds-card="true" title={box.basis === 'native' ? t('inspector.bounds.basisNative') : t('inspector.bounds.basisMesh')}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="insp-metric-label">{t('inspector.bounds')}</span>
                        <label className={'insp-toggle-pill insp-toggle-pill-sm shrink-0 whitespace-nowrap' + (showBox ? ' on' : '')}>
                          <Checkbox aria-label={t('inspector.body.showBoxAria')} checked={showBox} onChange={e => setShowBox(e.target.checked)} />
                          <span>{t('inspector.box')}</span>
                        </label>
                      </div>
                      <b className="insp-metric-val block break-words">{partBoundsStr}</b>
                    </div>
                  )}
                  {partBodyBreakdownCard}
                </>
              )}
            </div>
          );
        })()}
        {children}
      </aside>;
});
