import type { VersionLog } from '@barocss/cad-model/versions';
import { getActiveProjectVersionLog } from '../storage/useProject';
import { emptyBodyExportHint } from '@barocss/cad-model/engine/emptyBodyExportHint';
import { hasExportTriangles, hasStlTriangles } from '@barocss/cad-model/engine/exportMeshAdmission';
import {
  getPrintToleranceProfile,
  loadPrintToleranceMode,
  printSourceScope,
  type PrintToleranceMode,
} from '../viewport/printSettings';
import {
  exportMeshResolutionPreset,
  exportMeshUnitToStlUnit,
  exportMeshUnitToThreeMfUnit,
  readExportMeshSettings,
} from './exportMeshSettings';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { getShortcutLabel, loadKeymapPreferences } from '../app/commands/keymap';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { bodyTopologyLabel, nativeBoundaryLabel } from '../ui/bodyTopologyLabel';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, StudioStepRootScope } from '@barocss/cad-model/engine';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { bodyName, lookOf } from '@barocss/cad-model/app';
import { draftWarning } from '@barocss/cad-model/chat/drafts';
import { sourceBytes, sourceRecord } from '@barocss/cad-model/team/source';
import { withCutNodes } from '@barocss/cad-model/assembly';
import {
  assessDocumentPrintFacePlacement,
  bodyPrintDirection,
  printBedTransformOf,
  type ThreeMfLengthUnit,
  type ThreeMfObjectsMode,
  type PrinterProfile,
  type write3mf as Write3mfFn,
} from '@barocss/cad-model/mfg';
import { looksOnFold } from '@barocss/cad-model/assembly';
import { revisionOf } from '@barocss/cad-model/engine';
import { placedLooksOf } from '../state/useInstanceLooks';
import type { EngineClient } from '../engine/client';
import { downloadBytes, lumpStls, meshToStl } from '../ui/files';
import { createStepPreparation, type StepPreview, type StepMeshes } from './stepExportPreparation';
import { createEditableStepPreparation, type EditableStepPreview } from './editableStepPreparation';
import {
  computeStlApproximation,
  rescaleBinaryStl,
  stlUnitScale,
  type StlExportFormat,
  type StlExportTargetScope,
  type StlExportUnit,
} from './stlApproximation';
import {
  buildSlicerHandoffUri,
  loadSlicerHandoffConfig,
  saveSlicerHandoffConfig,
  slicerPresetOf,
  triggerSlicerProtocolUri,
  type SlicerHandoffConfig,
  type SlicerHandoffRecord,
} from './slicerHandoff';
import { writeDocumentFile } from './documentFile';
import { formatByteSize, formatStepExportToast } from './exportToastFormat';
import { loadExportRuntime } from './exportRuntimeLoader';
import { buildSelectedBodiesStepDoc } from '../app/multiBodyActions';
import { buildUniqueBodyFileStems, sanitizeExportFileStem } from './exportFilename';
import type { DxfProjectionPlane } from '../sketch/cleanSketchDxf';

export interface ModelExportContext {
  doc: StudioDoc;
  evaluated: StudioDoc;
  shown: StudioDoc;
  bodies: BodyResult[];
  fresh: boolean;
  busy: boolean;
  massReady: boolean;
  instancesFresh: boolean;
  instanceBodies: ReadonlyMap<string, { bodies: BodyResult[] }>;
}

export interface ModelExportOptions {
  model: ModelExportContext;
  engine: EngineClient;
  fileName: string;
  /** App's synchronous accepted-document refs, not copies updated by an effect. */
  current: { doc: RefObject<StudioDoc>; evaluated: RefObject<StudioDoc>; shown: RefObject<StudioDoc>; name?: RefObject<string> };
  onNotice(notice: FriendlyError): void;
  /** Optional viewport capture returning PNG bytes for embedded 3MF thumbnails. */
  captureThumbnail?: () => Promise<Uint8Array | null>;
  /** Optional URI launcher override for tests (`triggerSlicerProtocolUri`). */
  slicerUriLauncher?: (uri: string) => void;
  /** Optional user-defined printers for bed centering in 3MF exports. */
  customPrinters?: readonly PrinterProfile[];
  /** Currently selected root body indices (for multi-select STL/STEP export). */
  selectedBodyIndices?: readonly number[];
  /** Optional active project version log for Pack & Go history export (#761). */
  versionLog?: VersionLog | null;
}

function currentStepOwner(s: { model: ModelExportContext; fileName: string; current: ModelExportOptions['current'] }) {
  const visible = (s.model.shown.instances ?? []).filter(i => !i.hidden);
  const placed = visible.flatMap(i => s.model.instanceBodies.get(i.id)?.bodies ?? []);
  const all = [...s.model.bodies, ...placed];
  const mesh = (body: BodyResult) => body.family === 'faceted' && body.role !== 'infill';
  const rootReady = s.model.fresh || (s.model.evaluated.nodes.length === 0 && visible.length > 0 && s.model.bodies.length === 0);
  return { doc: s.current.doc.current, shown: s.current.shown.current, evaluated: s.current.evaluated.current, name: s.current.name?.current ?? s.fileName,
    fresh: rootReady && s.model.instancesFresh && !s.model.busy && s.current.doc.current === s.model.doc && s.current.evaluated.current === s.model.evaluated && s.current.shown.current === s.model.shown,
    hasBody: all.some(b => b.role !== 'infill' && !b.band), hasMeshes: all.some(mesh),
    hasVisibleMeshes: placed.some(mesh) || s.model.bodies.some(b => mesh(b) && !lookOf(s.model.shown, b).hidden) };
}
const stlMeshLoss = (unit: StlExportUnit, format: StlExportFormat = 'binary') => {
  const locale = loadStudioLocale();
  const unitName = unit === 'm'
    ? studioT(locale, 'stlExport.unit.m')
    : unit === 'in'
      ? studioT(locale, 'stlExport.unit.in')
      : studioT(locale, 'stlExport.unit.mm');
  if (format === 'ascii-named-faces') {
    return studioT(locale, 'stlExport.loss.asciiNamedFaces', { unit: unitName });
  }
  return studioT(locale, 'stlExport.loss.trianglesOnly', { unit: unitName });
};
const stlPlacedLoss = (locale = loadStudioLocale()) =>
  studioT(locale, 'stlExport.loss.placedOmittedAuto');
const asciiHasFacets = (bytes: Uint8Array) => /\bfacet\s+normal\b/i.test(new TextDecoder().decode(bytes));

/** Strips raw internal body keys like `(b2_1)` from display labels in export summaries (#1983). */
export function sanitizeExportBodyLabel(rawName: string): string {
  return rawName.replace(/\s*\(\s*b\d+(?:[_\-.][A-Za-z0-9]+)*\s*\)/g, '').trim();
}

/** Deterministic lightweight DXF entity/byte-size estimate for the active projection plane (#1983). */
export function estimateDxfExportMetrics(
  nodes: readonly StudioDoc['nodes'][number][],
  bodies: readonly BodyResult[],
): { readonly entityCount: number; readonly estimatedBytes: number } {
  let edgeSegments = 0;
  for (const body of bodies) {
    const arr = body.mesh.edgeLines;
    if (arr && arr.length >= 6) {
      edgeSegments += Math.floor(arr.length / 6);
    }
  }
  if (edgeSegments > 0) {
    // Projected 2D silhouette typically deduplicates ~50% of 3D edge pairs; each DXF LINE entity is ~110 B.
    const entityCount = Math.max(1, Math.round(edgeSegments * 0.6));
    return { entityCount, estimatedBytes: 420 + entityCount * 110 };
  }
  let sketchEntities = 0;
  for (const node of nodes) {
    if (!node || node.suppressed) continue;
    if (node.kind === 'sketch') {
      sketchEntities += node.profile === 'circle' ? 1 : 4;
    }
  }
  if (sketchEntities > 0) {
    return { entityCount: sketchEntities, estimatedBytes: 420 + sketchEntities * 120 };
  }
  return { entityCount: 0, estimatedBytes: 0 };
}

function lastStepMeshes(): StepMeshes {
  try { const stored = localStorage.getItem('studio.stepMeshes'); if (stored === 'planar' || stored === 'tessellated') return stored; } catch { /* private mode */ }
  return 'auto';
}

/** STEP, STL, quote and 3MF actions for the current evaluated model. */
const STL_STOPPED_RESULT = { stopped: true } as const;
const THREE_MF_NOT_WRITTEN_ERROR: {
  readonly kind: 'error';
  readonly errorTitle: string;
  readonly errorHint: string;
  readonly current?: () => boolean;
} = {
  kind: 'error',
  errorTitle: 'Not written yet',
  errorHint: 'The part and every visible placed part must be up to date before 3MF export. Wait for evaluation, or fix a failed part.',
};
const THREE_MF_CANCELLED = { kind: 'cancelled' as const };

export function useModelExports({ model, engine, fileName, current, onNotice, captureThumbnail, slicerUriLauncher, customPrinters, selectedBodyIndices = [], versionLog = null }: ModelExportOptions) {
  const { doc, evaluated, bodies, fresh, busy, massReady, instanceBodies } = model;
  const customPrintersRef = useRef(customPrinters);
  customPrintersRef.current = customPrinters;
  const { doc: docNow, evaluated: evaluatedRef, shown: shownRef } = current;
  /** Asked how mesh bodies go out when the part has any (R3.5, D48): its answer kept in this browser. */
  const [stepPreview, setStepPreview] = useState<StepPreview | null>(null);
  const stepLatest = useRef<ModelExportOptions>({ model, engine, fileName, current, onNotice, captureThumbnail, slicerUriLauncher });
  stepLatest.current = { model, engine, fileName, current, onNotice, captureThumbnail, slicerUriLauncher };
  const [exportFileStem, setExportFileStem] = useState<string>(() => sanitizeExportFileStem(fileName));
  const exportFileStemRef = useRef(exportFileStem);
  exportFileStemRef.current = exportFileStem;
  useEffect(() => {
    const nextStem = sanitizeExportFileStem(fileName);
    setExportFileStem(nextStem);
    exportFileStemRef.current = nextStem;
  }, [fileName]);
  const changeExportFileStem = (value: string) => {
    setExportFileStem(value);
    exportFileStemRef.current = value;
  };
  const resolvedExportStem = (override?: string) =>
    sanitizeExportFileStem(override ?? exportFileStemRef.current, sanitizeExportFileStem(fileName));

  const stepControl = useRef<ReturnType<typeof createStepPreparation> | null>(null);
  if (!stepControl.current) stepControl.current = createStepPreparation({
    current: () => currentStepOwner(stepLatest.current),
    step: (d, name, meshes, rootScope) => stepLatest.current.engine.step(d, name, meshes, rootScope), changed: setStepPreview,
    notice: hint => stepLatest.current.onNotice({ title: studioT(loadStudioLocale(), 'stepExport.notPreparedTitle'), hint, detail: '' }),
    download: (bytes, name, captured, verification) => {
      const latest = stepLatest.current;
      const customStem = sanitizeExportFileStem(exportFileStemRef.current, sanitizeExportFileStem(name));
      const downloadName = `${customStem}.step`;
      downloadBytes(bytes, downloadName, 'model/step');
      const placedSolids = (latest.model.shown.instances ?? [])
        .filter(i => !i.hidden)
        .reduce((sum, i) => sum + (latest.model.instanceBodies.get(i.id)?.bodies.length ?? 0), 0);
      const solidCount = Math.max(latest.model.bodies.length + placedSolids, Object.keys(captured.outputs ?? {}).length);
      latest.onNotice(formatStepExportToast({
        fileName: downloadName,
        bytes: bytes.byteLength,
        solidCount,
        draftWarning: draftWarning(captured),
        verification,
      }));
    },
  });
  const [editablePreview, setEditablePreview] = useState<EditableStepPreview | null>(null);
  const copyControl = useRef<ReturnType<typeof createEditableStepPreparation> | null>(null);
  if (!copyControl.current) copyControl.current = createEditableStepPreparation({
    current: () => currentStepOwner(stepLatest.current),
    prepare: source => stepLatest.current.engine.editableStepCopy(source),
    changed: setEditablePreview,
    write: (candidate, name) => {
      const notice = stepLatest.current.onNotice;
      try {
        writeDocumentFile(candidate, name);
        notice({ title: 'Editable copy written', hint: 'Open the BCAD copy to edit its new features.', detail: '' });
      } catch (error) {
        notice({ title: 'Could not write the editable copy', hint: error instanceof Error ? error.message : String(error), detail: '' });
      }
    },
  });
  const clearStepAsk = () => { stepControl.current?.cancel(); copyControl.current?.cancel(); };
  useEffect(() => { stepControl.current?.reconcile(); copyControl.current?.reconcile(); },
    [doc, evaluated, model.shown, fileName, fresh, busy, instanceBodies, model.instancesFresh]);
  useEffect(() => () => { stepControl.current?.dispose(); copyControl.current?.dispose(); }, []);
  const reviewEditableCopy = () => { cancelStlExport(); stepControl.current?.cancel(); return copyControl.current!.prepare(); };
  const [stlAsk, setStlAsk] = useState(false), [stlQuality, setStlQuality] = useState<'automatic' | '8' | '16' | '32'>('automatic'), [stlBusy, setStlBusy] = useState(false);
  const [stlTarget, setStlTarget] = useState<StlExportTargetScope>('all');
  const [stlFormat, setStlFormat] = useState<StlExportFormat>('binary');
  const [stlUnit, setStlUnit] = useState<StlExportUnit>('mm');
  const [stlIncludeSourceSidecar, setStlIncludeSourceSidecar] = useState<boolean>(false);
  const [dxfAsk, setDxfAsk] = useState(false);
  const [dxfPlane, setDxfPlane] = useState<DxfProjectionPlane>('XY');
  const stlHasBedOrientation = Boolean(doc.print || bodies.some(b => !!lookOf(doc, b).printFace));
  const [stlOrientToBed, setStlOrientToBed] = useState<boolean>(() => stlHasBedOrientation);
  const [threeMfObjectsMode, setThreeMfObjectsMode] = useState<ThreeMfObjectsMode>('body');
  const [threeMfEmbedThumbnail, setThreeMfEmbedThumbnail] = useState<boolean>(true);
  const [slicerConfig, setSlicerConfig] = useState<SlicerHandoffConfig>(() => loadSlicerHandoffConfig());
  const [slicerBusy, setSlicerBusy] = useState(false);
  const [lastSlicerHandoff, setLastSlicerHandoff] = useState<SlicerHandoffRecord | null>(null);
  const updateSlicerConfig = (patch: Partial<SlicerHandoffConfig>) => {
    setSlicerConfig(prev => {
      const next: SlicerHandoffConfig = {
        ...prev,
        ...patch,
        ...(patch.slicer && !patch.format ? { format: slicerPresetOf(patch.slicer).recommendedFormat } : {}),
      };
      saveSlicerHandoffConfig(next);
      return next;
    });
  };
  const validSelectedIndices = selectedBodyIndices.filter(i => Number.isInteger(i) && i >= 0 && i < bodies.length);
  const selectedBodiesList = validSelectedIndices.map(i => bodies[i]);
  const visiblePlacedStlBodies = (model.shown.instances ?? [])
    .filter(i => !i.hidden)
    .flatMap(i => (model.instanceBodies.get(i.id)?.bodies ?? []).filter(b => b.role !== 'infill'));
  const visibleRootStlBodies = bodies.filter(body => !lookOf(doc, body).hidden);
  const stlAssemblyBodies = [...visibleRootStlBodies, ...visiblePlacedStlBodies];
  const stlHasPlacedParts = model.shown.instances?.some(i => !i.hidden) ?? false;
  const effectiveFresh = fresh || (evaluated.nodes.length === 0 && visiblePlacedStlBodies.length > 0 && model.instancesFresh && bodies.length === 0);
  const effectiveStlTarget: StlExportTargetScope = stlTarget === 'selected' && selectedBodiesList.length === 0
    ? (bodies.length === 0 && stlHasPlacedParts && stlAssemblyBodies.length > 0 ? 'assembly' : 'all')
    : stlTarget === 'assembly' && !stlHasPlacedParts
      ? 'all'
      : stlTarget.startsWith('body:') && !bodies.some(b => `body:${b.key}` === stlTarget)
        ? (bodies.length === 0 && stlHasPlacedParts && stlAssemblyBodies.length > 0 ? 'assembly' : 'all')
        : (bodies.length === 0 && stlHasPlacedParts && stlAssemblyBodies.length > 0 && (stlTarget === 'all' || stlTarget === 'visible'))
          ? 'assembly'
          : stlTarget;
  const stlLocale = loadStudioLocale();
  const stlTargetOptions: readonly { readonly value: StlExportTargetScope; readonly label: string }[] = [
    ...(selectedBodiesList.length > 0
      ? [{ value: 'selected' as const, label: studioT(stlLocale, 'stlExport.targetSelected', { count: selectedBodiesList.length }) }]
      : []),
    { value: 'all', label: studioT(stlLocale, 'stlExport.targetAll', { count: bodies.length }) },
    { value: 'visible', label: studioT(stlLocale, 'stlExport.targetVisible', { count: visibleRootStlBodies.length }) },
    ...(stlHasPlacedParts && stlAssemblyBodies.length > 0
      ? [{ value: 'assembly' as const, label: studioT(stlLocale, 'stlExport.targetAssembly', { count: stlAssemblyBodies.length }) }]
      : []),
    ...(bodies.length > 1
      ? bodies.map(body => {
          const cleanName = sanitizeExportBodyLabel(formatTreeFeatureLabel(formatStudioBodyName(doc, body, bodies, stlLocale), stlLocale));
          return {
            value: `body:${body.key}` as StlExportTargetScope,
            label: studioT(
              stlLocale,
              lookOf(doc, body).hidden ? 'stlExport.targetSingleBodyHidden' : 'stlExport.targetSingleBody',
              { name: cleanName },
            ),
          };
        })
      : []),
  ];
  const stlSelectedBodies = effectiveStlTarget === 'selected'
    ? selectedBodiesList
    : effectiveStlTarget === 'assembly'
      ? stlAssemblyBodies
      : effectiveStlTarget === 'visible'
        ? visibleRootStlBodies
        : effectiveStlTarget.startsWith('body:')
          ? bodies.filter(body => `body:${body.key}` === effectiveStlTarget)
          : bodies;
  const stlOmittedHiddenCount = effectiveStlTarget === 'visible' ? bodies.filter(body => !!lookOf(doc, body).hidden).length : 0;
  const stlOmittedUnselectedCount = (effectiveStlTarget === 'selected' || effectiveStlTarget.startsWith('body:'))
    ? Math.max(0, bodies.length - stlSelectedBodies.length)
    : 0;
  const stlTargetLabel = stlTargetOptions.find(opt => opt.value === effectiveStlTarget)?.label ?? studioT(stlLocale, 'stlExport.targetAllFallback');
  const stlOmitsPlacedParts = stlHasPlacedParts && effectiveStlTarget !== 'assembly';
  const stlPlacedHint = stlQuality === 'automatic'
    ? stlPlacedLoss(stlLocale)
    : studioT(stlLocale, 'stlExport.loss.placedOmittedExplicit');
  const stlTranslateTopo = (key: string, vars?: Record<string, string | number>) =>
    studioT(stlLocale, key as Parameters<typeof studioT>[1], vars);
  const stlTargets = stlSelectedBodies.map((body, idx) => ({
    key: `${body.key || 'body'}_${idx + 1}`,
    name: sanitizeExportBodyLabel(formatTreeFeatureLabel(formatStudioBodyName(doc, body, bodies, stlLocale), stlLocale)),
    type: bodyTopologyLabel(body, stlTranslateTopo),
    boundaries: nativeBoundaryLabel(body, stlTranslateTopo),
    open: !!body.topology?.openShells,
    hidden: effectiveStlTarget === 'assembly' ? false : !!lookOf(doc, body).hidden,
    triangleCount: Math.floor((body.mesh.indices?.length ?? 0) / 3),
  }));
  const dxfEstimate = dxfAsk ? estimateDxfExportMetrics(evaluated.nodes, stlAssemblyBodies) : null;
  const stlLossText = stlMeshLoss(stlUnit, stlFormat);
  const stlLossHint = stlOmitsPlacedParts ? `${stlPlacedHint} ${stlLossText}` : stlLossText;
  const stlApproximation = computeStlApproximation(stlSelectedBodies, stlQuality, stlOmitsPlacedParts, {
    unit: stlUnit,
    stlFormat,
    targetScope: effectiveStlTarget,
    targetLabel: stlTargetLabel,
    omittedHiddenCount: stlOmittedHiddenCount,
    omittedUnselectedCount: stlOmittedUnselectedCount,
    sourceRevision: revisionOf(doc),
  });
  const stlGeneration = useRef(0), stlPending = useRef(false), stlCancelButton = useRef<HTMLButtonElement>(null);
  const cancelStlExport = () => { stlGeneration.current++; stlPending.current = false; setStlBusy(false); setStlAsk(false); };
  const openStlExport = (initialTarget: StlExportTargetScope = 'all') => {
    clearStepAsk();
    setDxfAsk(false);
    stlGeneration.current++;
    stlPending.current = false;
    setStlBusy(false);
    const meshPrefs = readExportMeshSettings();
    setStlQuality(exportMeshResolutionPreset(meshPrefs.resolution).stlQuality);
    setStlFormat('binary');
    const resolvedTarget: StlExportTargetScope = initialTarget === 'all' && stlHasPlacedParts && stlAssemblyBodies.length > 0
      ? 'assembly'
      : initialTarget;
    setStlTarget(resolvedTarget);
    setStlUnit(exportMeshUnitToStlUnit(meshPrefs.unit));
    setStlIncludeSourceSidecar(false);
    setStlOrientToBed(Boolean(doc.print || bodies.some(b => !!lookOf(doc, b).printFace)));
    setStlAsk(true);
  };
  const askStlExport = () => openStlExport('all');
  const askSelectedStlExport = () => openStlExport('selected');
  const askDxfExport = () => {
    clearStepAsk();
    cancelStlExport();
    setDxfAsk(true);
  };
  const cancelDxfExport = () => setDxfAsk(false);
  const changeDxfPlane = (plane: string) => {
    if (plane === 'XY' || plane === 'XZ' || plane === 'YZ') setDxfPlane(plane);
  };
  const exportSelectedBodiesStep = async (indices: readonly number[]) => {
    const valid = indices.filter(i => Number.isInteger(i) && i >= 0 && i < bodies.length);
    if (!valid.length) return;
    if (!fresh || busy) {
      onNotice({ title: 'STEP not prepared', hint: 'Wait for the current design to finish evaluating.', detail: '' });
      return;
    }
    try {
      const scopedDoc = buildSelectedBodiesStepDoc(model.shown, evaluated, bodies, valid);
      const exportName = `${fileName}-selected`;
      const result = await engine.step(scopedDoc, exportName, lastStepMeshes(), 'visible');
      if ('error' in result) {
        onNotice({ title: studioT(loadStudioLocale(), 'stepExport.writeFailedTitle'), hint: result.error, detail: '' });
        return;
      }
      const bytes = new TextEncoder().encode(result.text);
      downloadBytes(bytes, `${exportName}.step`, 'model/step');
      onNotice(formatStepExportToast({
        fileName: `${exportName}.step`,
        bytes: bytes.byteLength,
        solidCount: valid.length,
        draftWarning: draftWarning(scopedDoc),
        verification: result.verification,
      }));
    } catch (error) {
      onNotice({ title: studioT(loadStudioLocale(), 'stepExport.writeFailedTitle'), hint: error instanceof Error ? error.message : String(error), detail: '' });
    }
  };
  const exportStepFile = async (choice?: StepMeshes, rootScope: StudioStepRootScope = 'all') => {
    try {
      cancelStlExport();
      copyControl.current?.cancel();
      const meshes = choice ?? lastStepMeshes();
      try { localStorage.setItem('studio.stepMeshes', meshes); } catch { /* private mode */ }
      await stepControl.current!.prepare(meshes, rootScope);
    } catch (error) {
      onNotice({
        title: studioT(loadStudioLocale(), 'stepExport.writeFailedTitle'),
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    }
  };
  const downloadStep = stepControl.current.download;
  const buildSingleBodyStl = async (
    captured: { doc: StudioDoc; evaluated: StudioDoc; unit: StlExportUnit; quality: 'automatic' | '8' | '16' | '32'; format: StlExportFormat; orientToBed: boolean },
    body: BodyResult,
    isCurrent: () => boolean,
  ): Promise<{ bytes: Uint8Array; fallback: boolean } | { stopped: true } | { error: string; detail?: string }> => {
    const unitScale = stlUnitScale(captured.unit);
    const direction = captured.orientToBed ? bodyPrintDirection(captured.doc, body) : undefined;
    const explicit = captured.quality !== 'automatic';
    const kernelOpts = {
      ...(explicit ? { segmentsPerQuarter: Number(captured.quality) } : {}),
      ...(captured.format === 'ascii-named-faces' ? { format: 'ascii-named-faces' as const, unitScale } : {}),
      ...(direction ? { orientToBed: true, direction } : {}),
    };
    const kernel = await engine.stl(captured.evaluated, body.key, Object.keys(kernelOpts).length ? kernelOpts : undefined);
    if (!isCurrent()) return STL_STOPPED_RESULT;
    if (kernel && 'error' in kernel) return { error: `STL export stopped for ${bodyName(captured.doc, body)}.`, detail: kernel.error };
    if (!kernel && explicit) return { error: `The kernel could not write ${bodyName(captured.doc, body)} at the selected STL quality. No files were downloaded.` };

    const transform = direction ? printBedTransformOf([body.mesh.positions], direction).affine12 : undefined;
    if (captured.format === 'ascii-named-faces') {
      const bytes: Uint8Array = kernel
        ? kernel
        : (await loadExportRuntime()).meshToNamedFaceAsciiStl(body.mesh, { unitScale, ...(transform ? { transform } : {}) });
      if (!asciiHasFacets(bytes)) return { error: emptyBodyExportHint(captured.doc, body) };
      return { bytes, fallback: !kernel };
    }
    let rawBytes: Uint8Array;
    if (kernel) {
      rawBytes = kernel;
    } else if (transform) {
      const { encodeBinaryStl, transformStlPositions } = await loadExportRuntime();
      rawBytes = encodeBinaryStl(transformStlPositions(body.mesh.positions, transform, 1), body.mesh.indices, `barocss studio mesh ${body.key}`);
    } else {
      rawBytes = meshToStl(body.mesh, body.key);
    }
    if (!hasStlTriangles(rawBytes)) return { error: emptyBodyExportHint(captured.doc, body) };
    const bytes = captured.unit === 'mm'
      ? rawBytes
      : rescaleBinaryStl(rawBytes, captured.unit, `barocss studio ${body.key} (${captured.unit})`);
    return { bytes, fallback: !kernel };
  };

  const exportStl = async () => {
    if (stlPending.current) return;
    if (!effectiveFresh) { setStlAsk(false); onNotice({ title: 'Not written yet', hint: busy ? 'The part is still evaluating: export once it is up to date.' : 'The part did not evaluate: fix it first.', detail: '' }); return; }
    const captured = {
      doc,
      shown: model.shown,
      evaluated,
      bodies: [...stlSelectedBodies],
      quality: stlQuality,
      format: stlFormat,
      orientToBed: stlOrientToBed,
      includeSourceSidecar: stlIncludeSourceSidecar,
      target: effectiveStlTarget,
      unit: stlUnit,
      name: resolvedExportStem(),
    }, explicit = captured.quality !== 'automatic';
    const refuse = (hint: string, detail = '') => { setStlAsk(false); onNotice({ title: 'Could not write STL', hint, detail }); };
    if (!captured.bodies.length) {
      refuse(captured.target === 'assembly' ? 'There are no visible assembly bodies to export.' : captured.target === 'visible' ? 'There are no visible root bodies to export.' : 'There are no root bodies to export.');
      return;
    }
    for (const body of captured.bodies) if (!hasExportTriangles(body.mesh.positions, body.mesh.indices)) { refuse(emptyBodyExportHint(captured.doc, body)); return; }
    if (explicit && stlHasPlacedParts) { refuse(captured.target === 'assembly' ? 'Assembly STL export uses Automatic screen-mesh quality. Switch Quality to Automatic to export all visible assembly parts.' : 'This STL quality cannot export a document with visible placed instances. Export the placed part from its own document.'); return; }
    if (explicit) for (const body of captured.bodies) {
      if (body.lumpTouch?.length) { refuse(`${bodyName(captured.doc, body)} needs a separate STL for each touching piece. That output uses the on-screen mesh; use Automatic.`); return; }
      if (body.family === 'faceted') { refuse(`${bodyName(captured.doc, body)} is a mesh body. The selected STL quality needs a BRep body; use Automatic.`); return; }
    }
    const generation = ++stlGeneration.current;
    stlPending.current = true; setStlBusy(true); stlCancelButton.current?.focus();
    const current = () => {
      if (stlGeneration.current !== generation) return false;
      if (docNow.current !== captured.doc || evaluatedRef.current !== captured.evaluated || shownRef.current !== captured.shown) { refuse('The design changed while the STL files were being prepared. Export the current design again.'); return false; }
      return true;
    };
    try {
      const fallback: string[] = [], prepared: { name: string; bytes: Uint8Array }[] = [];
      let split = 0;
      const scaleForUnit = (rawBytes: Uint8Array, label: string) =>
        captured.unit === 'mm' ? rawBytes : rescaleBinaryStl(rawBytes, captured.unit, `barocss studio ${label} (${captured.unit})`);
      if (captured.target === 'assembly') {
        const { mergeBodiesToBinaryStl, meshToNamedFaceAsciiStl } = await loadExportRuntime();
        const unitScale = stlUnitScale(captured.unit);
        let bytes: Uint8Array;
        if (captured.format === 'ascii-named-faces') {
          const asciiChunks = captured.bodies.map(b => new TextDecoder().decode(meshToNamedFaceAsciiStl(b.mesh, { unitScale })));
          bytes = new TextEncoder().encode(asciiChunks.join('\n'));
        } else {
          bytes = mergeBodiesToBinaryStl(captured.bodies, unitScale, `barocss studio assembly ${captured.name}`);
        }
        prepared.push({ name: `${captured.name}-assembly.stl`, bytes });
      } else {
        const bodyStems = buildUniqueBodyFileStems(captured.bodies.map(b => bodyName(captured.doc, b)));
        for (let bi = 0; bi < captured.bodies.length; bi++) {
          const body = captured.bodies[bi];
          const bodyStem = bodyStems[bi];
          // Automatic keeps the existing display-mesh split for touching pieces in binary mode.
          const lumps = !explicit && captured.format === 'binary' && body.lumpTouch?.length ? lumpStls(body.mesh, body.key) : null;
          if (lumps) {
            if (!lumps.length || lumps.some(f => !hasStlTriangles(f.bytes))) { refuse(emptyBodyExportHint(captured.doc, body)); return; }
            split++;
            for (const f of lumps) {
              const bytes = scaleForUnit(f.bytes, `${bodyStem} lump ${f.lump + 1}`);
              prepared.push({ name: `${captured.name}-${bodyStem}-lump${f.lump + 1}.stl`, bytes });
            }
            continue;
          }
          const built = await buildSingleBodyStl(captured, body, current);
          if ('stopped' in built) return;
          if ('error' in built) { refuse(built.error, built.detail ?? ''); return; }
          if (built.fallback) fallback.push(bodyName(captured.doc, body));
          prepared.push({
            name: captured.bodies.length === 1 ? `${captured.name}.stl` : `${captured.name}-${bodyStem}.stl`,
            bytes: built.bytes,
          });
        }
      }
      // Prepare the optional sidecar before any download: a failed body or stale request writes no files.
      const names = prepared.map(f => f.name);
      const source = { ...captured.shown, nodes: captured.evaluated.nodes, outputs: captured.evaluated.outputs };
      const sidecar = captured.includeSourceSidecar ? sourceBytes(sourceRecord(source, names)) : null;
      if (!current()) return;
      for (const file of prepared) downloadBytes(file.bytes, file.name, 'model/stl');
      if (sidecar) downloadBytes(sidecar, `${captured.name}.source.json`, 'application/json');
      setStlAsk(false);
      const locale = loadStudioLocale();
      const hiddenIncluded = captured.bodies.filter(body => lookOf(captured.doc, body).hidden).length;
      const scopeHint = captured.target === 'assembly'
        ? studioT(locale, 'stlExport.toastScopeAssembly', { count: captured.bodies.length })
        : captured.target === 'visible'
          ? studioT(locale, 'stlExport.toastScopeVisible', { count: captured.bodies.length, excluded: stlOmittedHiddenCount })
          : captured.target.startsWith('body:')
            ? studioT(locale, 'stlExport.toastScopeSingle', { name: bodyName(captured.doc, captured.bodies[0]), key: captured.bodies[0].key })
            : studioT(locale, 'stlExport.toastScopeAll', { count: captured.bodies.length, hidden: hiddenIncluded });
      const unitDisplay = captured.unit === 'mm'
        ? studioT(locale, 'stlExport.unit.mm')
        : captured.unit === 'm'
          ? studioT(locale, 'stlExport.unit.m')
          : studioT(locale, 'stlExport.unit.in');
      const localizedMeshLoss = studioT(
        locale,
        captured.format === 'ascii-named-faces' ? 'stlExport.toastMeshLossAscii' : 'stlExport.toastMeshLossBinary',
        { unit: unitDisplay },
      );
      const totalStlBytes = prepared.reduce((sum, file) => sum + file.bytes.byteLength, 0);
      const primaryStlName = prepared.length === 1 ? prepared[0].name : `${prepared[0].name} (+${prepared.length - 1})`;
      const hints = [
        `${primaryStlName} (${formatByteSize(totalStlBytes)}).`,
        scopeHint,
        draftWarning(captured.doc),
        captured.orientToBed ? studioT(locale, 'stlExport.toastOrientedToBed') : null,
        captured.bodies.some(body => !!body.topology?.openShells) ? studioT(locale, 'stlExport.toastOpenSurfaces') : null,
        (stlHasPlacedParts && captured.target !== 'assembly') ? stlPlacedLoss(locale) : null,
        localizedMeshLoss,
        fallback.length ? `${fallback.join(', ')} ${fallback.length === 1 ? 'was' : 'were'} written from the on-screen mesh (the kernel’s tessellation refused ${fallback.length === 1 ? 'it' : 'them'}).` : null,
        split ? 'A body whose pieces only touch along an edge or a point is written as one STL a piece; 3MF keeps them in one file as separate objects.' : null,
      ];
      onNotice({
        title: studioT(
          locale,
          captured.format === 'ascii-named-faces' ? 'toast.stlExportAsciiWritten' : 'toast.stlExportWritten',
          { count: String(prepared.length), size: formatByteSize(totalStlBytes) },
        ),
        hint: hints.filter(Boolean).join(' '),
        detail: '',
      });
    } catch (error) {
      if (current()) refuse('STL export could not finish.', error instanceof Error ? error.message : String(error));
    } finally {
      if (stlGeneration.current === generation) { stlPending.current = false; setStlBusy(false); }
    }
  };

  /** The quote package (IM6, O82): the part as STEP, its moulding report and the request, one zip; what is open said. */
  const exportQuote = async () => {
    if (!fresh) { onNotice({ title: 'Not written yet', hint: busy ? 'The part is still evaluating: export once it is up to date.' : 'The part did not evaluate: fix it first.', detail: '' }); return; }
    if (!massReady) { onNotice({ title: 'Not written yet', hint: 'The part\'s masses are still being worked out: export in a moment.', detail: '' }); return; }
    const owner = { doc, shown: model.shown, evaluated, name: fileName };
    const owns = () => {
      const next = stepLatest.current, refs = next.current;
      return next.model.fresh && !next.model.busy && next.model.massReady
        && refs.doc.current === owner.doc && refs.shown.current === owner.shown && refs.evaluated.current === owner.evaluated
        && next.model.doc === owner.doc && next.model.shown === owner.shown && next.model.evaluated === owner.evaluated
        && (refs.name?.current ?? next.fileName) === owner.name;
    };
    if (!owns()) return;
    // Match the shown decoration and evaluated feature prefix that own these bodies.
    const captured = { ...model.shown, nodes: evaluated.nodes, outputs: evaluated.outputs };
    try {
      const { quotePackage, evaluateDoc } = await loadExportRuntime();
      if (!owns()) return;
      const q = await quotePackage(captured, bodies, async d => evaluateDoc(d, 0), { name: owner.name });
      if (!owns()) return;
      if ('error' in q) { onNotice({ title: 'No quote package', hint: q.error, detail: '' }); return; }
      downloadBytes(q.zip, `${owner.name}-quote.zip`, 'application/zip');
      onNotice({ title: q.manifest.complete ? 'Quote package written' : `Quote package written: ${q.manifest.open.length} open`, hint: q.manifest.complete ? 'STEP, the moulding report and the request — no price: the moulder quotes it.' : q.manifest.open.join(' · '), detail: '' });
    } catch (error) {
      if (owns()) onNotice({ title: 'No quote package', hint: error instanceof Error ? error.message : String(error), detail: '' });
    }
  };

  /** 3MF (AM5, D76): every shown body and instance, its material and colours, turned the way it prints when chosen. */
  const buildThreeMfArtifact = async (options?: { unit?: ThreeMfLengthUnit; objects?: ThreeMfObjectsMode; thumbnail?: boolean }) => {
    const latest = stepLatest.current, owner = currentStepOwner(latest);
    const meshPrefs = readExportMeshSettings();
    const unit: ThreeMfLengthUnit = options?.unit ?? exportMeshUnitToThreeMfUnit(meshPrefs.unit);
    const objectsMode: ThreeMfObjectsMode = options?.objects ?? threeMfObjectsMode;
    const includeThumb = options?.thumbnail ?? threeMfEmbedThumbnail;
    const visible = (latest.model.shown.instances ?? []).filter(i => !i.hidden);
    const complete = (m: ModelExportContext) => (m.shown.instances ?? []).every(i => i.hidden || m.instanceBodies.has(i.id));
    if (!owner.fresh || !complete(latest.model)) {
      return THREE_MF_NOT_WRITTEN_ERROR;
    }
    const current = () => {
      const next = currentStepOwner(stepLatest.current);
      return next.fresh && complete(stepLatest.current.model) && owner.doc === next.doc && owner.shown === next.shown && owner.evaluated === next.evaluated && owner.name === next.name;
    };
    const captured = { ...latest.model.shown, nodes: latest.model.evaluated.nodes, outputs: latest.model.evaluated.outputs };
    const rootBodiesFor3mf = latest.model.bodies.filter(b => b.role !== 'infill');
    const placedParts = visible.map(i => {
      const instBodies = (latest.model.instanceBodies.get(i.id)?.bodies ?? []).filter(b => b.role !== 'infill');
      return { doc: withCutNodes(i.doc, i, captured), bodies: instBodies, name: i.name, looks: looksOnFold(i, placedLooksOf(i, captured, instBodies).targets) };
    });
    const parts = [{ doc: captured, bodies: rootBodiesFor3mf }, ...placedParts];
    const exportRuntime = await loadExportRuntime();
    const {
      assessPartBodiesPrintFacePlacement,
      isPngBytes,
      renderFallbackThreeMfThumbnail,
      threeMfModelOf,
      write3mf,
    } = exportRuntime;
    if (!current()) return THREE_MF_CANCELLED;
    let thumbnail: Uint8Array | undefined;
    if (includeThumb) {
      try {
        const capturedPng = await stepLatest.current.captureThumbnail?.().catch(() => null);
        if (capturedPng && isPngBytes(capturedPng)) thumbnail = capturedPng;
        else {
          const rootColors = rootBodiesFor3mf.map(b => lookOf(captured, b).color).filter((c): c is string => typeof c === 'string' && c.length > 0);
          const instColors = placedParts.flatMap(p => p.looks.map(l => l.color).filter((c): c is string => typeof c === 'string' && c.length > 0));
          thumbnail = await renderFallbackThreeMfThumbnail(rootColors.length ? rootColors : instColors);
        }
      } catch (e) {
        if (!current()) return THREE_MF_CANCELLED;
        return {
          kind: 'error' as const,
          errorTitle: 'Could not write 3MF',
          errorHint: e instanceof Error ? e.message : String(e),
          current,
        };
      }
      if (!current()) return THREE_MF_CANCELLED;
    }
    const model = threeMfModelOf(captured, parts, owner.name, {
      objects: objectsMode,
      ...(thumbnail ? { thumbnail } : {}),
      ...(customPrintersRef.current?.length ? { printers: customPrintersRef.current } : {}),
    });
    if (typeof model === 'string') {
      const errorTitle = model.startsWith('[PRINT_FACE_CONFLICT]')
        ? 'Print Faces conflict in grouped 3MF'
        : model.startsWith('[PRINT_FACE_OBSTRUCTED]')
          ? 'Print Face cannot contact Z=0 bed'
          : model.startsWith('[PRINT_FACE_INVALID]')
            ? 'Print Face could not be resolved'
            : model.startsWith('[PRINT_BED_LAYOUT_UNVERIFIED]')
              ? '3MF print bed layout could not be verified'
              : 'Could not write 3MF';
      return { kind: 'error' as const, errorTitle, errorHint: model, current };
    }
    let r: Awaited<ReturnType<typeof Write3mfFn>>;
    try {
      r = await write3mf(unit === 'mm' ? model : { ...model, unit });
    } catch (e) {
      if (!current()) return THREE_MF_CANCELLED;
      return {
        kind: 'error' as const,
        errorTitle: 'Could not write 3MF',
        errorHint: e instanceof Error ? e.message : String(e),
        current,
      };
    }
    if (!current()) return THREE_MF_CANCELLED;
    if ('error' in r) return { kind: 'error' as const, errorTitle: 'Could not write 3MF', errorHint: r.error, current };
    const placement = typeof assessPartBodiesPrintFacePlacement === 'function'
      ? assessPartBodiesPrintFacePlacement(captured, parts, { objects: objectsMode })
      : { status: 'none' as const };
    const bedOrientationMode: 'print-face' | 'group-direction' | 'none' = placement.status === 'seated'
      ? 'print-face'
      : captured.print
        ? 'group-direction'
        : 'none';
    const orientedToBed = bedOrientationMode !== 'none';
    return { kind: 'ok' as const, owner, captured, parts, model, result: r, unit, objectsMode, hasThumbnail: !!thumbnail, orientedToBed, bedOrientationMode };
  };

  const exportThreeMf = async (options?: { unit?: ThreeMfLengthUnit; objects?: ThreeMfObjectsMode; thumbnail?: boolean }) => {
    const latest = stepLatest.current;
    try {
      const built = await buildThreeMfArtifact(options);
      if (built.kind === 'cancelled') return;
      if (built.kind === 'error') {
        if (!built.current || built.current()) latest.onNotice({ title: built.errorTitle, hint: built.errorHint, detail: '' });
        return;
      }
      const { owner, captured, parts, model, result: r, unit, objectsMode, hasThumbnail, bedOrientationMode } = built;
      const locale = loadStudioLocale();
      const threeMfStem = sanitizeExportFileStem(exportFileStemRef.current, sanitizeExportFileStem(owner.name));
      const threeMfName = `${threeMfStem}.3mf`;
      downloadBytes(r.bytes, threeMfName, 'model/3mf');
      const s = r.stats, open = s.openEdges + s.repeatedEdges;
      const grouped = model.groupedSolids;
      const purchasedRoots = printSourceScope(captured, parts[0].bodies).excludedBought;
      const count = objectsMode === 'component'
        ? studioT(locale, s.items === 1 ? 'threeMf.toast.componentCountOne' : 'threeMf.toast.componentCountMany', {
            count: s.items,
            parts: s.objects - s.items,
          })
        : grouped
          ? studioT(locale, s.objects === 1 ? 'threeMf.toast.objectCountOne' : 'threeMf.toast.objectCountMany', { count: s.objects })
          : studioT(locale, s.objects === 1 ? 'stlExport.bodyCountOne' : 'stlExport.bodyCountMany', { count: s.objects });
      const assemblyLoss = captured.instances?.length && objectsMode !== 'component'
        ? studioT(locale, 'threeMf.toast.assemblyOmitted')
        : null;
      const unitLabel = unit === 'm' ? studioT(locale, 'stlExport.unit.m') : unit === 'in' ? studioT(locale, 'stlExport.unit.in') : studioT(locale, 'stlExport.unit.mm');
      const threeMfSize = formatByteSize(r.bytes.byteLength);
      const hints = [
        `${threeMfName} (${threeMfSize}).`,
        purchasedRoots.length
          ? studioT(locale, 'threeMf.toast.purchasedRootsIncluded', {
              names: purchasedRoots.map(body => body.name).join(', '),
            })
          : null,
        grouped
          ? studioT(locale, grouped.objects === 1 ? 'threeMf.toast.groupedPiecesOne' : 'threeMf.toast.groupedPiecesMany', {
              objects: grouped.objects,
              pieces: grouped.pieces,
            })
          : null,
        draftWarning(captured),
        bedOrientationMode === 'print-face'
          ? studioT(locale, 'slicer.toast.bedPrintFace')
          : bedOrientationMode === 'group-direction'
            ? studioT(locale, 'slicer.toast.bedGroupDir')
            : studioT(locale, 'slicer.toast.bedAsModelled', { shortcut: getShortcutLabel('model.printFace', loadKeymapPreferences()) ?? '⌘B' }),
        hasThumbnail ? studioT(locale, 'threeMf.toast.embeddedThumbnail') : null,
        studioT(locale, 'threeMf.toast.onScreenMesh', { unit: unitLabel }),
        studioT(locale, 'threeMf.toast.editableOmitted'),
        assemblyLoss,
        !assemblyLoss && captured.variability ? studioT(locale, 'threeMf.toast.variantsOmitted') : null,
        open ? studioT(locale, 'threeMf.toast.openEdges', { count: open }) : null,
      ];
      latest.onNotice({
        title: studioT(locale, 'toast.threeMfExportWritten', {
          count,
          triangles: s.triangles.toLocaleString(),
          size: threeMfSize,
        }),
        hint: hints.filter(Boolean).join(' '),
        detail: '',
      });
    } catch (e) {
      latest.onNotice({ title: studioT(loadStudioLocale(), 'threeMf.toast.writeFailedTitle'), hint: e instanceof Error ? e.message : String(e), detail: '' });
    }
  };

  /** Configurable Send to Slicer handoff: exports oriented component 3MF or STL + safe optional protocol URI launch. */
  const sendToSlicer = async (override?: Partial<SlicerHandoffConfig>): Promise<SlicerHandoffRecord | null> => {
    if (slicerBusy) return null;
    const cfg: SlicerHandoffConfig = override ? { ...slicerConfig, ...override } : slicerConfig;
    if (override) saveSlicerHandoffConfig(cfg);
    const preset = slicerPresetOf(cfg.slicer);
    const latest = stepLatest.current, owner = currentStepOwner(latest);
    if (!owner.fresh) {
      latest.onNotice({ title: 'Slicer handoff not ready', hint: latest.model.busy ? 'Wait for the design to finish evaluating.' : 'Fix evaluation errors before sending to the slicer.', detail: '' });
      return null;
    }
    setSlicerBusy(true);
    try {
      const slicerStem = sanitizeExportFileStem(exportFileStemRef.current, sanitizeExportFileStem(owner.name));
      let downloadName = `${slicerStem}.${cfg.format}`;
      let objectCount = 0;
      let orientedToBed = Boolean(owner.doc.print || latest.model.bodies.some(b => !lookOf(owner.shown, b).hidden && !!lookOf(owner.shown, b).printFace));
      let bedOrientationMode: 'print-face' | 'group-direction' | 'none' = owner.doc.print ? 'group-direction' : 'none';
      if (cfg.format === '3mf') {
        const built = await buildThreeMfArtifact({ unit: 'mm', objects: 'component', thumbnail: true });
        if (built.kind === 'cancelled') {
          latest.onNotice({
            title: 'Slicer handoff cancelled',
            hint: 'The document changed while preparing the 3MF package. Try Send to Slicer again.',
            detail: '',
          });
          return null;
        }
        if (built.kind === 'error') {
          latest.onNotice({
            title: built.errorTitle.startsWith('Print Face') ? built.errorTitle : 'Could not prepare slicer package',
            hint: built.errorHint,
            detail: '',
          });
          return null;
        }
        downloadBytes(built.result.bytes, downloadName, 'model/3mf');
        objectCount = built.result.stats.items;
        orientedToBed = built.orientedToBed;
        bedOrientationMode = built.bedOrientationMode;
      } else {
        const visibleBodies = latest.model.bodies.filter(b => !lookOf(owner.shown, b).hidden);
        const targets = visibleBodies.length ? visibleBodies : latest.model.bodies;
        if (!targets.length) {
          latest.onNotice({ title: 'Could not prepare slicer STL', hint: 'There are no root bodies to export.', detail: '' });
          return null;
        }
        const stlAssessment = assessDocumentPrintFacePlacement(owner.shown, targets, { objects: 'body' });
        bedOrientationMode = stlAssessment.status === 'seated' ? 'print-face' : owner.doc.print ? 'group-direction' : 'none';
        orientedToBed = bedOrientationMode !== 'none';
        const bodyStems = buildUniqueBodyFileStems(targets.map(b => bodyName(owner.shown, b)));
        for (let bi = 0; bi < targets.length; bi++) {
          const body = targets[bi];
          const single = await buildSingleBodyStl(
            { doc: owner.shown, evaluated: owner.evaluated, unit: 'mm', quality: 'automatic', format: 'binary', orientToBed: true },
            body,
            () => currentStepOwner(stepLatest.current).fresh && currentStepOwner(stepLatest.current).doc === owner.doc,
          );
          if ('stopped' in single) return null;
          if ('error' in single) {
            latest.onNotice({ title: 'Could not prepare slicer STL', hint: single.error, detail: single.detail ?? '' });
            return null;
          }
          const name = targets.length === 1 ? downloadName : `${slicerStem}-${bodyStems[bi]}.stl`;
          if (targets.length === 1) downloadName = name;
          downloadBytes(single.bytes, name, 'model/stl');
        }
        objectCount = targets.length;
      }
      const uri = buildSlicerHandoffUri(cfg, downloadName);
      const launchedUri = cfg.autoLaunchUri
        ? triggerSlicerProtocolUri(uri, latest.slicerUriLauncher)
        : false;
      const record: SlicerHandoffRecord = {
        slicer: cfg.slicer,
        slicerLabel: preset.label,
        format: cfg.format,
        fileName: downloadName,
        uri,
        orientedToBed,
        objectCount,
        launchedUri,
        timestamp: Date.now(),
      };
      setLastSlicerHandoff(record);
      const locale = loadStudioLocale();
      latest.onNotice({
        title: studioT(locale, 'slicer.toast.sentTitle', { slicer: preset.label, fileName: downloadName }),
        hint: [
          cfg.format === '3mf' ? studioT(locale, 'slicer.toast.hint3mf') : studioT(locale, 'slicer.toast.hintStl'),
          bedOrientationMode === 'print-face'
            ? studioT(locale, 'slicer.toast.bedPrintFace')
            : bedOrientationMode === 'group-direction'
              ? studioT(locale, 'slicer.toast.bedGroupDir')
              : studioT(locale, 'slicer.toast.bedAsModelled', { shortcut: getShortcutLabel('model.printFace', loadKeymapPreferences()) ?? '⌘B' }),
          launchedUri
            ? studioT(locale, 'slicer.toast.dispatchedUri', { uri })
            : studioT(locale, 'slicer.toast.downloadedUri', { fileName: downloadName, uri }),
        ].join(' '),
        detail: '',
      });
      return record;
    } catch (error) {
      latest.onNotice({
        title: 'Could not prepare slicer package',
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
      return null;
    } finally {
      setSlicerBusy(false);
    }
  };

  const [releaseBundleBusy, setReleaseBundleBusy] = useState(false);
  const exportReleaseBundle = async (context?: { branch?: string; versionId?: string; versionName?: string; baselineDoc?: StudioDoc }) => {
    if (releaseBundleBusy) return;
    if (!fresh) {
      onNotice({ title: 'Release pack not ready', hint: busy ? 'Wait for the current design to finish evaluating.' : 'Fix evaluation errors before exporting a Release Evidence Pack.', detail: '' });
      return;
    }
    setReleaseBundleBusy(true);
    try {
      const captured = { ...model.shown, nodes: evaluated.nodes, outputs: evaluated.outputs };
      const { buildReleaseEvidenceBundle } = await import('./releaseEvidenceBundle');
      const bundle = await buildReleaseEvidenceBundle({
        doc: captured,
        name: fileName,
        bodies,
        stepExporter: (d, name) => engine.step(d, name, 'auto', 'all'),
        branch: context?.branch,
        versionId: context?.versionId,
        versionName: context?.versionName,
        baselineDoc: context?.baselineDoc,
      });
      downloadBytes(bundle.zip, bundle.fileName, 'application/zip');
      const cert = bundle.certificate;
      const shaShort = cert.signature.certificateSha256.slice(0, 12);
      onNotice({
        title: `Release Evidence Pack written (${cert.artifacts.length} artifacts)`,
        hint: `SHA-256 ${shaShort}… · Hard Specs ${cert.hardSpecs.passed}/${cert.hardSpecs.total} · DFM ${cert.dfm.passed} pass${cert.issues.length ? ` · ${cert.issues.length} note(s)` : ''}`,
        detail: '',
      });
    } catch (error) {
      onNotice({ title: 'Could not build Release Evidence Pack', hint: error instanceof Error ? error.message : String(error), detail: '' });
    } finally {
      setReleaseBundleBusy(false);
    }
  };

  const [packAndGoBusy, setPackAndGoBusy] = useState(false);
  const [printPackageBusy, setPrintPackageBusy] = useState(false);
  const exportPrintPackage = async (options?: {
    toleranceMode?: PrintToleranceMode;
    include3mf?: boolean;
    includeStl?: boolean;
    supportsEnabled?: boolean;
    printerLabel?: string;
  }) => {
    if (printPackageBusy) return;
    const locale = loadStudioLocale();
    if (!effectiveFresh) {
      onNotice({
        title: studioT(locale, 'mfg.print.package.notReadyTitle'),
        hint: studioT(locale, busy ? 'mfg.print.package.notReadyBusyHint' : 'mfg.print.package.notReadyErrHint'),
        detail: '',
      });
      return;
    }
    const visibleRoots = bodies.filter(b => b.role !== 'infill' && !lookOf(model.shown, b).hidden && hasExportTriangles(b.mesh.positions, b.mesh.indices));
    const visibleInst = (model.shown.instances ?? [])
      .filter(i => !i.hidden)
      .flatMap(i => (model.instanceBodies.get(i.id)?.bodies ?? []).filter(b => b.role !== 'infill' && hasExportTriangles(b.mesh.positions, b.mesh.indices)));
    const targets = [...visibleRoots, ...visibleInst];
    if (!targets.length) {
      onNotice({
        title: studioT(locale, 'mfg.print.package.emptyTitle'),
        hint: studioT(locale, 'mfg.print.package.emptyHint'),
        detail: '',
      });
      return;
    }
    setPrintPackageBusy(true);
    try {
      const toleranceMode = options?.toleranceMode ?? loadPrintToleranceMode();
      const profile = getPrintToleranceProfile(toleranceMode);
      const captured = { ...model.shown, nodes: evaluated.nodes, outputs: evaluated.outputs };
      const include3mf = options?.include3mf !== false;
      const includeStl = options?.includeStl !== false;
      const stem = resolvedExportStem();

      let threeMfBytes: Uint8Array | null = null;
      let orientedToBed = Boolean(doc.print || visibleRoots.some(b => !!lookOf(doc, b).printFace));
      if (include3mf) {
        const built3mf = await buildThreeMfArtifact({
          unit: 'mm',
          objects: threeMfObjectsMode,
          thumbnail: threeMfEmbedThumbnail,
        });
        if (built3mf.kind === 'ok') {
          threeMfBytes = built3mf.result.bytes;
          orientedToBed = built3mf.orientedToBed;
        }
      }

      const stlFiles: Array<{ name: string; bytes: Uint8Array }> = [];
      if (includeStl) {
        if (visibleInst.length > 0) {
          const { mergeBodiesToBinaryStl } = await loadExportRuntime();
          stlFiles.push({
            name: `${stem}.stl`,
            bytes: mergeBodiesToBinaryStl(targets, 1, `barocss studio print package ${stem}`),
          });
        } else {
          const bodyStems = buildUniqueBodyFileStems(visibleRoots.map(b => bodyName(captured, b)));
          for (let i = 0; i < visibleRoots.length; i++) {
            const body = visibleRoots[i];
            const single = await buildSingleBodyStl(
              { doc: captured, evaluated, unit: 'mm', quality: 'automatic', format: 'binary', orientToBed: orientedToBed },
              body,
              () => true,
            );
            if ('bytes' in single) {
              stlFiles.push({
                name: visibleRoots.length === 1 ? `${stem}.stl` : `${stem}-${bodyStems[i]}.stl`,
                bytes: single.bytes,
              });
            }
          }
        }
      }

      const { buildPrintPackageArchive } = await import('./printPackageExport');
      const pkg = await buildPrintPackageArchive({
        doc: captured,
        name: stem,
        bodies: targets,
        toleranceMode,
        threeMfBytes,
        stlFiles: stlFiles.length > 0 ? stlFiles : undefined,
        includeStl,
        orientedToBed,
        supportsEnabled: options?.supportsEnabled ?? (doc.printPreview?.supports ?? true),
        printerLabel: options?.printerLabel,
      });

      downloadBytes(pkg.zip, pkg.fileName, 'application/zip');
      const formatLabels = [
        threeMfBytes ? '3MF' : null,
        includeStl ? 'STL' : null,
      ].filter(Boolean).join(' + ');
      const modeLabelKey = profile.id === 'precision-fit'
        ? 'mfg.print.tolerance.precisionLabel'
        : profile.id === 'kid-safe-durability'
          ? 'mfg.print.tolerance.durabilityLabel'
          : 'mfg.print.tolerance.standardLabel';
      onNotice({
        title: studioT(locale, 'mfg.print.package.writtenTitle', { fileName: pkg.fileName }),
        hint: studioT(locale, 'mfg.print.package.writtenHint', {
          formats: formatLabels || 'STL',
          mode: studioT(locale, modeLabelKey),
          xy: profile.xyClearanceMm.toFixed(2),
          size: formatByteSize(pkg.zip.byteLength),
        }),
        detail: '',
      });
    } catch (error) {
      onNotice({
        title: studioT(locale, 'mfg.print.package.failedTitle'),
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    } finally {
      setPrintPackageBusy(false);
    }
  };
  const exportPackAndGo = async (options?: { includeVersionHistory?: boolean }) => {
    if (packAndGoBusy) return;
    setPackAndGoBusy(true);
    try {
      const captured = { ...model.shown, nodes: evaluated.nodes, outputs: evaluated.outputs };
      const { buildPackAndGoArchive } = await import('./packAndGoArchive');
      const includeVersionHistory = options?.includeVersionHistory ?? true;
      const pkg = await buildPackAndGoArchive({
        doc: captured,
        name: fileName,
        versionLog: includeVersionHistory ? (versionLog ?? getActiveProjectVersionLog()) : null,
        includeVersionHistory,
      });
      downloadBytes(pkg.zip, pkg.fileName, 'application/zip');
      const s = pkg.manifest.summary;
      const extras = [
        s.subPartCount > 0 ? `${s.subPartCount} sub-part${s.subPartCount === 1 ? '' : 's'}` : null,
        s.hasDrawing ? '2D drawing' : null,
        s.canvasImageCount > 0 ? `${s.canvasImageCount} canvas image${s.canvasImageCount === 1 ? '' : 's'}` : null,
        s.customMaterialCount > 0 ? `${s.customMaterialCount} custom material${s.customMaterialCount === 1 ? '' : 's'}` : null,
        s.versionCount ? `${s.versionCount} version${s.versionCount === 1 ? '' : 's'} (${s.branchCount ?? 1} branch${(s.branchCount ?? 1) === 1 ? '' : 'es'})` : null,
        `${s.lockedPluginCount} locked plugin${s.lockedPluginCount === 1 ? '' : 's'}`,
      ].filter(Boolean);
      onNotice({
        title: `Pack & Go archive written (${pkg.fileName})`,
        hint: `Bundled active .bcad + ${extras.join(' · ')} (${formatByteSize(pkg.zip.byteLength)}, SHA-256 verified).`,
        detail: '',
      });
    } catch (error) {
      onNotice({
        title: 'Could not build Pack & Go archive',
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    } finally {
      setPackAndGoBusy(false);
    }
  };

  const exportGlb = async () => {
    const locale = loadStudioLocale();
    if (!effectiveFresh || busy) {
      onNotice({ title: studioT(locale, 'export.glbNotReadyTitle'), hint: studioT(locale, 'export.glbNotReadyHint'), detail: '' });
      return;
    }
    const visibleRoots = bodies.filter(b => b.role !== 'infill' && !lookOf(model.shown, b).hidden && hasExportTriangles(b.mesh.positions, b.mesh.indices));
    const visibleInst = (model.shown.instances ?? [])
      .filter(i => !i.hidden)
      .flatMap(i => (model.instanceBodies.get(i.id)?.bodies ?? []).filter(b => b.role !== 'infill' && hasExportTriangles(b.mesh.positions, b.mesh.indices)));
    const targets = [...visibleRoots, ...visibleInst];
    if (!targets.length) {
      onNotice({ title: studioT(locale, 'export.glbEmptyTitle'), hint: studioT(locale, 'export.glbEmptyHint'), detail: '' });
      return;
    }
    try {
      const { encodeBodiesToGlb } = await loadExportRuntime();
      const { bytes, triangles, bodyCount } = encodeBodiesToGlb(targets, 1);
      const outName = `${resolvedExportStem()}.glb`;
      downloadBytes(bytes, outName, 'model/gltf-binary');
      onNotice({
        title: studioT(locale, 'export.glbWrittenTitle', { fileName: outName }),
        hint: studioT(locale, 'export.glbWrittenHint', {
          bodies: bodyCount,
          triangles: triangles.toLocaleString(),
          size: formatByteSize(bytes.byteLength),
        }),
        detail: '',
      });
    } catch (error) {
      onNotice({
        title: studioT(locale, 'export.glbFailedTitle'),
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    }
  };

  const exportObj = async () => {
    const locale = loadStudioLocale();
    if (!effectiveFresh || busy) {
      onNotice({ title: studioT(locale, 'export.glbNotReadyTitle'), hint: studioT(locale, 'export.objNotReadyHint'), detail: '' });
      return;
    }
    const visibleRoots = bodies.filter(b => b.role !== 'infill' && !lookOf(model.shown, b).hidden && hasExportTriangles(b.mesh.positions, b.mesh.indices));
    const visibleInst = (model.shown.instances ?? [])
      .filter(i => !i.hidden)
      .flatMap(i => (model.instanceBodies.get(i.id)?.bodies ?? []).filter(b => b.role !== 'infill' && hasExportTriangles(b.mesh.positions, b.mesh.indices)));
    const targets = [...visibleRoots, ...visibleInst];
    if (!targets.length) {
      onNotice({ title: studioT(locale, 'export.objEmptyTitle'), hint: studioT(locale, 'export.objEmptyHint'), detail: '' });
      return;
    }
    try {
      const meshPrefs = readExportMeshSettings();
      const { encodeBodiesToObj } = await loadExportRuntime();
      const { bytes, triangles, bodyCount } = encodeBodiesToObj(targets, meshPrefs);
      const outName = `${resolvedExportStem()}.obj`;
      downloadBytes(bytes, outName, 'model/obj');
      onNotice({
        title: studioT(locale, 'export.glbWrittenTitle', { fileName: outName }),
        hint: `${studioT(locale, 'export.glbWrittenHint', {
          bodies: bodyCount,
          triangles: triangles.toLocaleString(),
          size: formatByteSize(bytes.byteLength),
        })} (${meshPrefs.unit} · ${meshPrefs.resolution})`,
        detail: '',
      });
    } catch (error) {
      onNotice({
        title: studioT(locale, 'export.objFailedTitle'),
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    }
  };

  const exportDxf = async (options?: { plane?: DxfProjectionPlane; fileStem?: string }) => {
    const locale = loadStudioLocale();
    if (!effectiveFresh || busy) {
      onNotice({ title: studioT(locale, 'export.glbNotReadyTitle'), hint: studioT(locale, 'export.dxfNotReadyHint'), detail: '' });
      return;
    }
    try {
      const { exportDocumentOrBodiesDxf } = await import('../sketch/cleanSketchDxf');
      const plane: DxfProjectionPlane = options?.plane ?? dxfPlane;
      const visibleRoots = bodies.filter(b => b.role !== 'infill' && !lookOf(model.shown, b).hidden);
      const visibleInst = (model.shown.instances ?? [])
        .filter(i => !i.hidden)
        .flatMap(i => (model.instanceBodies.get(i.id)?.bodies ?? []).filter(b => b.role !== 'infill'));
      const edgeLinesList = [...visibleRoots, ...visibleInst]
        .map(b => b.mesh.edgeLines)
        .filter((arr): arr is Float32Array => Boolean(arr && arr.length >= 6));
      const res = exportDocumentOrBodiesDxf(evaluated.nodes, evaluated.parameters ?? {}, edgeLinesList, { plane });
      if (!res.ok) {
        onNotice({ title: studioT(locale, 'export.dxfEmptyTitle'), hint: studioT(locale, 'export.dxfEmptyHint'), detail: '' });
        return;
      }
      const bytes = new TextEncoder().encode(res.dxf);
      const outName = `${resolvedExportStem(options?.fileStem)}.dxf`;
      downloadBytes(bytes, outName, 'application/dxf');
      setDxfAsk(false);
      onNotice({
        title: studioT(locale, 'export.glbWrittenTitle', { fileName: outName }),
        hint: studioT(locale, 'export.dxfWrittenHint', {
          entities: res.entityCount,
          size: formatByteSize(bytes.byteLength),
        }),
        detail: '',
      });
    } catch (error) {
      onNotice({
        title: studioT(locale, 'export.dxfFailedTitle'),
        hint: error instanceof Error ? error.message : String(error),
        detail: '',
      });
    }
  };

  const changeStlQuality = (value: string) => {
    if (value === 'automatic' || value === '8' || value === '16' || value === '32') { stlGeneration.current++; setStlQuality(value); }
  };
  const changeStlFormat = (value: string) => {
    if (value === 'binary' || value === 'ascii-named-faces') { stlGeneration.current++; setStlFormat(value); }
  };
  const changeStlOrientToBed = (orient: boolean) => {
    stlGeneration.current++;
    setStlOrientToBed(orient);
  };
  const changeStlTarget = (value: string) => {
    if (value === 'all' || value === 'visible' || value === 'assembly' || value === 'selected' || value.startsWith('body:')) { stlGeneration.current++; setStlTarget(value as StlExportTargetScope); }
  };
  const changeStlUnit = (value: string) => {
    if (value === 'mm' || value === 'm' || value === 'in') { stlGeneration.current++; setStlUnit(value); }
  };
  return { stepAsk: !!stepPreview || !!editablePreview, stepPreview, downloadStep, exportFileStem, changeExportFileStem, stlAsk, stlQuality, stlFormat, stlOrientToBed, stlHasBedOrientation, stlIncludeSourceSidecar, changeStlIncludeSourceSidecar: setStlIncludeSourceSidecar, stlTarget: effectiveStlTarget, stlTargetOptions, stlUnit, stlBusy, stlLossHint, stlApproximation, stlTargets, stlCancelButton, clearStepAsk, changeStlQuality, changeStlFormat, changeStlOrientToBed, changeStlTarget, changeStlUnit,
    dxfAsk, dxfPlane, dxfEstimate, askDxfExport, cancelDxfExport, changeDxfPlane,
    askStlExport, askSelectedStlExport, cancelStlExport, exportStepFile, exportSelectedBodiesStep, exportStl, exportObj, exportGlb, exportDxf, exportQuote, exportThreeMf, threeMfObjectsMode, setThreeMfObjectsMode, threeMfEmbedThumbnail, setThreeMfEmbedThumbnail, slicerConfig, updateSlicerConfig, slicerBusy, lastSlicerHandoff, sendToSlicer, exportReleaseBundle, releaseBundleBusy, exportPackAndGo, packAndGoBusy, exportPrintPackage, printPackageBusy,
    editablePreview, saveEditableCopy: copyControl.current.save,
    editableCopy: (doc.nodes.length === 1 && doc.nodes[0].kind === 'import') || hasEditableStepSourceShape(doc)
      ? { run: reviewEditableCopy, disabled: busy || !fresh || editablePreview?.stage === 'checking' } : undefined };
}

function hasEditableStepSourceShape(doc: StudioDoc): boolean {
  const [node, scale] = doc.nodes;
  if (node?.kind !== 'import' || node.suppressed || node.held || (node.solids ?? 1) !== 1 || doc.instances?.length) return false;
  if (doc.nodes.length === 1) return true;
  if (
    doc.nodes.length === 2
    && scale?.kind === 'scale'
    && !scale.suppressed
    && !scale.held
    && scale.parent.node === 0
    && scale.parent.side === 'solid'
    && scale.pivot?.length === 3
    && scale.pivot.every(value => value === 0)
  ) {
    return scale.factor === 10 || scale.factor === 25.4;
  }
  return false;
}

export type ModelExportController = ReturnType<typeof useModelExports>;
