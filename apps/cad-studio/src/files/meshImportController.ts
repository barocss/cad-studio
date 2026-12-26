import type { Dispatch, SetStateAction } from 'react';
import type { ImportOwner } from './importedFile';
import { DEFAULT_REPAIR, isAbortError, type CadOperationProgress, type MeshDiagnosis, type MeshRepairResult, type MeshRepairSteps } from '@barocss/cad';
import { emptyDoc, withNode, type MeshRepairRecord, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { StudioNotice } from '../app/studioNotice';
import { getBlob, meshNodeBlobs, positionsArray, putBlob } from '@barocss/cad-model/doc';
import { FACET_EXPLODE_TRIANGLES, FACET_PREVIEW_TRIANGLES, MESH_UNITS, meshInMM, type readMeshFile, type MeshUnit } from '@barocss/cad-model/engine/meshImport';
import type { EngineClient } from '../engine/client';
import { rememberStlCornerSource } from './stlCornerProvenance';
import type { MeshDefectCategory } from '../ui/meshRepairDefectModel';
import { pinImportedAsGhostReference } from '../assembly/ghostReferenceWorkflow';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

/**
 * Collects all intermediate derived nodes along the `parent` chain from `sourceNodeIdx` back down to
 * `meshNodeIdx` (e.g. `decimate`, `shell`, `hole`, `difference`, plus any private `cavity` tool mesh
 * chain feeding a `difference` node in that span) whose evaluated geometry is already baked into
 * `repair` when repairing a post-Hollow / post-Simplify mesh (#1439, #2023).
 */
export function collectBakedDerivedMeshNodes(
  nodes: readonly ModelNode[],
  meshNodeIdx: number,
  sourceNodeIdx: number,
): ReadonlySet<number> {
  const out = new Set<number>();
  if (meshNodeIdx < 0 || sourceNodeIdx <= meshNodeIdx || sourceNodeIdx >= nodes.length) {
    return out;
  }
  const chain: number[] = [];
  let cur: number | undefined = sourceNodeIdx;
  let reachedMesh = false;
  const visited = new Set<number>();
  while (typeof cur === 'number' && cur >= 0 && cur < nodes.length && !visited.has(cur)) {
    visited.add(cur);
    if (cur === meshNodeIdx) {
      reachedMesh = true;
      break;
    }
    chain.push(cur);
    const node = nodes[cur];
    const parentRef: unknown =
      node && 'parent' in node && node.parent && typeof node.parent === 'object' && 'node' in node.parent
        ? (node.parent as { node?: number }).node
        : undefined;
    cur = typeof parentRef === 'number' ? parentRef : undefined;
  }
  if (!reachedMesh) return out;
  for (const idx of chain) {
    out.add(idx);
    const node = nodes[idx];
    if (node?.kind === 'difference' && node.tool && typeof node.tool.node === 'number') {
      let toolIdx: number | undefined = node.tool.node;
      const toolSeen = new Set<number>();
      while (typeof toolIdx === 'number' && toolIdx >= 0 && toolIdx < nodes.length && !toolSeen.has(toolIdx)) {
        toolSeen.add(toolIdx);
        const toolNode = nodes[toolIdx];
        if (toolNode?.kind === 'decimate' && toolNode.parent && typeof toolNode.parent.node === 'number') {
          const nextToolIdx = toolNode.parent.node;
          if (nodes[nextToolIdx]?.kind === 'mesh' && nodes[nextToolIdx]?.name === 'cavity') {
            out.add(toolIdx);
            out.add(nextToolIdx);
          }
          break;
        }
        if (toolNode?.kind === 'mesh' && toolNode.name === 'cavity') {
          out.add(toolIdx);
        }
        break;
      }
    }
  }
  return out;
}

export interface MeshQuestion {
  owner?: ImportOwner;
  name: string;
  format: 'STL' | 'OBJ' | '3MF';
  mesh: ReturnType<typeof readMeshFile>;
  unit: MeshUnit;
}

export interface MeshOpenInput {
  owner?: ImportOwner;
  name: string;
  format?: string;
  unit: string;
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
  diagnosis: MeshDiagnosis;
  repair?: { steps: MeshRepairSteps; result: MeshRepairResult };
}

export interface RepairQuestion {
  owner?: ImportOwner;
  mode: 'import' | 'edit';
  node?: number;
  /** Latest evaluated derived mesh node index (e.g. decimate) when repairing a simplified mesh (#1439). */
  sourceNodeIndex?: number;
  name: string;
  format?: string;
  unit: string;
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
  diagnosis: MeshDiagnosis;
  steps: MeshRepairSteps;
  result: MeshRepairResult | null;
}

export interface EvaluatedRepairMeshSource {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
  sourceNodeIndex?: number;
}

export interface MeshImportOptions {
  doc: StudioDoc;
  captureOwner(): ImportOwner;
  onStop(): void;
  engine: EngineClient;
  nextRevision(): number;
  onNotice(notice: StudioNotice): void;
  /** The existing App replacement/name/dirty/fit sequence, called before the import notice. */
  onOpened(doc: StudioDoc, name: string): boolean;
  onCommit(next: StudioDoc, live: false): boolean;
}

/** Import workflow state is synchronous; React subscribes to each change in useMeshImport. */
export function createMeshImportController(options: () => MeshImportOptions, onChange: () => void = () => {}) {
  const listeners = new Set<() => void>();
  let snapshot = {};
  const changed = () => { snapshot = {}; onChange(); for (const listener of listeners) listener(); };
  let meshQuestion: MeshQuestion | null = null, repairQuestion: RepairQuestion | null = null;
  let highlightedDefectCategoryValue: MeshDefectCategory | null = null;
  let highlightedHoleIndexValue: number | null = null;
  let stageValue: string | null = null, stageProgressValue: CadOperationProgress | null = null, stageOwner: ImportOwner | null = null;
  let stageAbort: AbortController | null = null;
  let task = 0;
  let cachedQuestion: MeshQuestion | null = null, cachedMesh: ReturnType<typeof meshInMM> | null = null;
  const current = (owner: ImportOwner | undefined) => !owner || owner.isCurrent();
  const question = () => meshQuestion && current(meshQuestion.owner) ? meshQuestion : null;
  const repairQuestionNow = () => repairQuestion && current(repairQuestion.owner) ? repairQuestion : null;
  const converted = () => {
    const value = question();
    if (value !== cachedQuestion) { cachedQuestion = value; cachedMesh = value ? meshInMM(value.mesh, value.unit) : null; }
    return cachedMesh;
  };
  const setMeshAsk: Dispatch<SetStateAction<MeshQuestion | null>> = update => {
    task++;
    const next = typeof update === 'function' ? update(question()) : update;
    if (next) {
      repairQuestion = null;
      highlightedDefectCategoryValue = null;
      highlightedHoleIndexValue = null;
    }
    meshQuestion = next ? { ...next, owner: next.owner ?? options().captureOwner() } : null;
    stageValue = null; changed();
  };
  const setRepairAsk: Dispatch<SetStateAction<RepairQuestion | null>> = update => {
    task++;
    const next = typeof update === 'function' ? update(repairQuestionNow()) : update;
    if (next) meshQuestion = null;
    if (!next) {
      highlightedDefectCategoryValue = null;
      highlightedHoleIndexValue = null;
    }
    repairQuestion = next ? { ...next, owner: next.owner ?? options().captureOwner() } : null;
    stageValue = null; changed();
  };
  const toggleDefectCategory = (category: MeshDefectCategory | null) => {
    highlightedDefectCategoryValue = category;
    highlightedHoleIndexValue = null;
    changed();
  };
  const toggleHoleHighlight = (holeIndex: number | null) => {
    highlightedHoleIndexValue = holeIndex;
    highlightedDefectCategoryValue = holeIndex !== null ? 'holes' : null;
    changed();
  };
  const setStage = (value: string | null, progress?: CadOperationProgress | null) => {
    stageValue = value;
    stageProgressValue = value === null ? null : progress ?? null;
    stageOwner = options().captureOwner();
    changed();
  };
  const beginStageAbort = (): AbortSignal => {
    stageAbort?.abort();
    stageAbort = new AbortController();
    return stageAbort.signal;
  };
  const begin = (owner: ImportOwner = options().captureOwner()) => {
    const token = ++task;
    return () => token === task && owner.isCurrent();
  };
  const wait = async <T,>(pending: Promise<T>, valid: () => boolean): Promise<T | null> => {
    try { return await pending; }
    catch (error) {
      if (isAbortError(error)) { if (valid()) setStage(null); return null; }
      if (valid()) { setStage(null); options().onNotice({ title: 'Could not complete this mesh operation', hint: error instanceof Error ? error.message : String(error), detail: '' }); }
      return null;
    }
  };
  const stopStage = () => {
    if (stageValue === null || !current(stageOwner ?? undefined)) return;
    task++; stageValue = null; stageProgressValue = null;
    stageAbort?.abort(); stageAbort = null;
    const mesh = question(), repair = repairQuestionNow();
    options().onStop();
    const owner = options().captureOwner();
    meshQuestion = mesh ? { ...mesh, owner } : null; repairQuestion = repair ? { ...repair, owner } : null;
    changed(); options().onNotice({ title: 'Stopped', hint: 'The mesh check or repair was stopped; nothing changed.', detail: '' });
  };
  const openMesh = async () => {
    const meshAsk = question(), meshInUnit = converted();
    if (!meshAsk || !meshInUnit) return;
    const { engine, onNotice } = options();
    const valid = begin(meshAsk.owner);
    const { name, format, unit } = meshAsk;
    setStage('checking the mesh');
    const d = await wait(engine.diagnose(meshInUnit.positions, meshInUnit.indices), valid);
    if (!d || !valid()) return;
    setStage(null);
    if ('error' in d) { if (d.error !== 'stopped') onNotice({ title: 'Could not read this mesh', hint: d.error, detail: '' }); return; }
    setMeshAsk(null);
    // (Anything a step would change, or crossings to say: the gate; else straight in.)
    if (!d.closed || d.degenerate || d.duplicates || d.floaters || d.selfIntersections) { setRepairAsk({ owner: meshAsk.owner, mode: 'import', name, format, unit, positions: meshInUnit.positions, indices: meshInUnit.indices, diagnosis: d, steps: DEFAULT_REPAIR, result: null }); return; }
    await openMeshNode({ owner: meshAsk.owner, name, format, unit, positions: meshInUnit.positions, indices: meshInUnit.indices, diagnosis: d }, format === 'STL' && meshAsk.mesh.indices === null);
  };
  /** Pins the imported mesh envelope directly onto the current document as a locked ghost reference (#1100). */
  const pinMeshAsGhostReference = async () => {
    const meshAsk = question(), meshInUnit = converted();
    if (!meshAsk || !meshInUnit) return;
    const { doc, onCommit, onNotice } = options();
    const valid = begin(meshAsk.owner);
    setStage('reading the mesh');
    const base = await wait(
      meshNodeBlobs(
        { kind: 'mesh' as const, name: meshAsk.name, unit: meshAsk.unit, representation: 'facets' as const },
        meshInUnit.positions,
        meshInUnit.indices,
      ),
      valid,
    );
    if (!base || !valid()) return;
    setStage(null);
    setMeshAsk(null);
    const pinned = pinImportedAsGhostReference(doc, withNode(emptyDoc(), base), meshAsk.name);
    if (!onCommit(pinned.doc, false)) return;
    const locale = loadStudioLocale();
    onNotice({
      title: studioT(locale, 'ghostRef.pinnedNoticeTitle'),
      hint: studioT(locale, 'ghostRef.pinnedNoticeHint', { name: pinned.instance.name }),
      detail: '',
    });
  };
  /** The mesh node made (its import's blobs, a repair's beside them) and opened as the part. */
  const openMeshNode = async (o: MeshOpenInput, fromRawStl = false) => {
    if (!current(o.owner)) return;
    const { engine, nextRevision, onNotice, onOpened } = options();
    const valid = begin(o.owner);
    setStage('reading the mesh');
    // (Its arrays as blobs, by their SHA-256: the document names them, M1.)
    const base = await wait(meshNodeBlobs({ kind: 'mesh' as const, name: o.name, unit: o.unit, representation: 'facets' as const }, o.positions, o.indices), valid);
    if (!base || !valid()) return;
    const repair = o.repair ? await wait(repairRecord(o.repair.steps, o.repair.result), valid) : undefined;
    if (!valid() || repair === null) return;
    const crossings = o.repair ? o.repair.result.report.selfIntersections : o.diagnosis.selfIntersections;
    const node = { ...base, ...(repair ? { repair } : {}), ...(crossings ? { crossings: { count: crossings, at: o.diagnosis.selfIntersectionAt.map(p => [...p] as [number, number, number]) } } : {}) };
    // Read before replacing the current part: a mesh that does not build keeps the part. Read piece by piece, so a
    // file of several closed pieces (a kit, separate eyes) opens as that many bodies (D42).
    const read = await wait(engine.part(withNode(emptyDoc(), { ...node, pieces: 2 }), nextRevision(), 'read'), valid);
    if (!read || !valid()) return;
    setStage(null);
    if (!read.ok) { onNotice({ title: 'Could not open this mesh', hint: `${read.error.detail || read.error.hint}. Your part is unchanged.`, detail: read.error.detail }); return; }
    const pieces = read.bodies.length, next = withNode(emptyDoc(), { ...node, ...(pieces > 1 ? { pieces } : {}) });
    if (!onOpened(next, o.name)) return;
    // The facet builder welds again. Its endpoints can only report file corners when that weld kept every vertex.
    if (fromRawStl && pieces === 1 && o.diagnosis.pieces === 1 && o.diagnosis.welded === 0
      && o.diagnosis.vertices * 3 === o.positions.length && o.diagnosis.triangles * 3 === o.indices.length
      && o.diagnosis.triangles <= FACET_PREVIEW_TRIANGLES) rememberStlCornerSource(next);
    setRepairAsk(null);
    const faces = read.bodies.reduce((n, b) => n + b.mesh.faces.length, 0), volume = read.bodies.reduce((v, b) => v + (b.volume ?? 0), 0);
    const r = repair?.report, sheet = r && !r.closed;
    // (Pieces under 1% of the largest one's volume, kept: floaters, likely — the repair drops them when asked.)
    const largest = Math.max(...read.bodies.map(b => b.volume ?? 0)), tiny = pieces > 1 ? read.bodies.filter(b => (b.volume ?? 0) < 0.01 * largest).length : 0;
    onNotice({ title: `${o.format ?? 'Mesh'} opened${repair ? ', repaired' : ''}`, hint: `${pieces > 1 ? `${pieces} pieces, each a body of its own (${faces.toLocaleString('en-US')} regions in all)` : `${sheet ? 'An open sheet' : 'A mesh solid'} of ${faces.toLocaleString('en-US')} region${faces === 1 ? '' : 's'}`} — ${(o.indices.length / 3).toLocaleString('en-US')} triangles read in ${MESH_UNITS.find(u => u.value === o.unit)?.label.toLowerCase() ?? o.unit}${sheet ? '' : `; ${Math.round(volume).toLocaleString('en-US')} mm³`}.${r?.holesFilled ? ` ${r.holesFilled} hole${r.holesFilled > 1 ? 's' : ''} filled (${Math.round(r.filledArea).toLocaleString('en-US')} mm² guessed: its badge shows where).` : ''}${sheet ? ' It is not closed: no volume, no Booleans.' : ''}${tiny ? ` ${tiny} of the pieces ${tiny === 1 ? 'is' : 'are'} tiny (under 1% of the largest): stray bits, likely — delete ${tiny === 1 ? 'it' : 'them'}, or open the mesh with its repair.` : ''}${crossings ? ` It crosses itself in ${crossings} place${crossings > 1 ? 's' : ''}: Booleans will refuse it.` : ''} Splits, sections, holes and Booleans with modelled bodies work at any size (up to ${FACET_EXPLODE_TRIANGLES.toLocaleString('en-US')} triangles near the tool; ${FACET_PREVIEW_TRIANGLES.toLocaleString('en-US')} in a preview); Booleans of two meshes up to ${FACET_EXPLODE_TRIANGLES.toLocaleString('en-US')} triangles; fillets, shells and drafts on mesh faces come later.`, detail: '', documentOpen: true });
  };
  /** A repair's arrays as blobs, and the record the node keeps. */
  const repairRecord = async (steps: MeshRepairSteps, r: MeshRepairResult): Promise<MeshRepairRecord> => {
    const [positions, indices, fill] = await Promise.all([putBlob(positionsArray(r.positions)), putBlob(r.indices), putBlob(r.fill)]);
    return { steps, result: { positions, indices, fill }, report: r.report };
  };
  /** The checked repair (in the worker, its stages shown, stoppable). */
  const checkRepair = async () => {
    const repairAsk = repairQuestionNow(); if (!repairAsk) return;
    const { engine, onNotice } = options();
    const valid = begin(repairAsk.owner);
    const signal = beginStageAbort();
    setStage('weld');
    const r = await wait(engine.repair(repairAsk.positions, repairAsk.indices, repairAsk.steps, st => { if (valid()) setStage(st); }, { signal, onProgress: p => { if (valid()) setStage(p.stage, p); } }), valid);
    if (!r || !valid()) return;
    setStage(null);
    if ('error' in r) { if (r.error !== 'stopped') onNotice({ title: 'Could not repair this mesh', hint: r.error, detail: '' }); return; }
    setRepairAsk(a => a && { ...a, result: r });
  };
  const applyRepair = async () => {
    const a = repairQuestionNow(); if (!a?.result) return;
    const { doc, onCommit, onNotice } = options();
    const valid = begin(a.owner);
    if (a.mode === 'import') { await openMeshNode({ ...a, repair: { steps: a.steps, result: a.result } }); return; }
    const n = doc.nodes[a.node!]; if (n?.kind !== 'mesh') return;
    setStage('saving the repair');
    const repair = await wait(repairRecord(a.steps, a.result), valid), crossings = a.result.report.selfIntersections;
    if (!repair || !valid()) return;
    setStage(null);
    const rest = { ...n }; delete rest.crossings;
    setRepairAsk(null);
    const derivedNodeIdx = a.sourceNodeIndex !== undefined && a.sourceNodeIndex !== a.node ? a.sourceNodeIndex : -1;
    const bakedDerivedNodes = derivedNodeIdx >= 0
      ? collectBakedDerivedMeshNodes(doc.nodes, a.node!, derivedNodeIdx)
      : new Set<number>();
    const committed = onCommit({
      ...doc,
      nodes: doc.nodes.map((x, i) => {
        if (i === a.node) {
          return {
            ...rest,
            repair,
            ...(crossings ? { crossings: { count: crossings, at: a.diagnosis.selfIntersectionAt.map(p => [...p] as [number, number, number]) } } : {}),
          };
        }
        // Suppress all intermediate derived mesh features (e.g. Hollow shell+drain hole or Simplify decimate)
        // whose evaluated triangles are now baked into `a.node.repair` so they are never double-applied (#1439, #2023).
        if (bakedDerivedNodes.has(i)) {
          return { ...x, suppressed: true };
        }
        return x;
      }),
    }, false);
    if (committed) {
      const locale = loadStudioLocale();
      const statusText = a.result.report.closed
        ? studioT(locale, 'mesh.repair.reportClosed')
        : studioT(locale, 'mesh.repair.reportOpen');
      onNotice({
        title: studioT(locale, 'mesh.repair.appliedToastTitle'),
        hint: studioT(locale, 'mesh.repair.appliedToastHint', { name: a.name, status: statusText.replace(/\.$/, '') }),
        detail: '',
        autoDismissMs: 3200,
      });
    }
  };
  /** A mesh node's repair opened again: diagnoses the latest evaluated mesh when present (e.g. post-Simplify), else the node's own blobs (#1439). */
  const editRepair = async (index: number, evaluatedMesh?: EvaluatedRepairMeshSource) => {
    const { doc, engine, captureOwner, onNotice } = options();
    const owner = captureOwner(), valid = begin(owner);
    const n = doc.nodes[index]; if (n?.kind !== 'mesh') return;
    const hasEvaluated = Boolean(evaluatedMesh && evaluatedMesh.positions.length > 0 && evaluatedMesh.indices.length > 0);
    const positions = hasEvaluated ? evaluatedMesh!.positions : (n.blob ? getBlob(n.blob.positions) : n.positions);
    const indices = hasEvaluated ? evaluatedMesh!.indices : (n.blob ? getBlob(n.blob.indices) : n.indices);
    if (!positions || !indices) {
      const locale = loadStudioLocale();
      onNotice({
        title: studioT(locale, 'mesh.repair.noMeshTargetTitle'),
        hint: studioT(locale, 'mesh.repair.noMeshTargetHint'),
        detail: '',
      });
      return;
    }
    setStage('checking the mesh');
    const d = await wait(engine.diagnose(positions, indices), valid);
    if (!d || !valid()) return;
    setStage(null);
    if ('error' in d) {
      const locale = loadStudioLocale();
      onNotice({
        title: studioT(locale, 'mesh.repair.diagnoseFailedTitle'),
        hint: typeof d.error === 'string' ? d.error : String(d.error ?? ''),
        detail: '',
      });
      return;
    }
    setRepairAsk({
      owner,
      mode: 'edit',
      node: index,
      ...(hasEvaluated && evaluatedMesh?.sourceNodeIndex !== undefined ? { sourceNodeIndex: evaluatedMesh.sourceNodeIndex } : {}),
      name: n.name,
      unit: n.unit,
      positions,
      indices,
      diagnosis: d,
      steps: n.repair?.steps ?? DEFAULT_REPAIR,
      result: null,
    });
  };
  const removeRepair = () => {
    const a = repairQuestionNow(); if (!a || a.mode !== 'edit') return;
    const { doc, onCommit } = options();
    const n = doc.nodes[a.node!]; if (n?.kind !== 'mesh') return;
    const rest = { ...n }; delete rest.repair;
    setRepairAsk(null);
    onCommit({ ...doc, nodes: doc.nodes.map((x, i) => i === a.node ? rest : x) }, false);
  };
  return { subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot,
    invalidate() {
      task++; stageValue = null; stageProgressValue = null; stageAbort?.abort(); stageAbort = null;
      highlightedDefectCategoryValue = null; highlightedHoleIndexValue = null;
    },
    get meshAsk() { return question(); }, setMeshAsk, get meshInUnit() { return converted(); },
    get stage() { return current(stageOwner ?? undefined) ? stageValue : null; }, setStage,
    get stageProgress() { return current(stageOwner ?? undefined) ? stageProgressValue : null; },
    beginStageAbort,
    get repairAsk() { return repairQuestionNow(); }, setRepairAsk,
    get highlightedDefectCategory() { return repairQuestionNow() ? highlightedDefectCategoryValue : null; },
    get highlightedHoleIndex() { return repairQuestionNow() ? highlightedHoleIndexValue : null; },
    toggleDefectCategory,
    toggleHoleHighlight,
    stopStage, openMesh, pinMeshAsGhostReference, openMeshNode: (input: MeshOpenInput) => openMeshNode(input), checkRepair, applyRepair, editRepair, removeRepair };
}

export type MeshImportController = ReturnType<typeof createMeshImportController>;
