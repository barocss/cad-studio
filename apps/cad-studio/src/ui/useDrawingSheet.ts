// The drawing's sheet pipeline (moved out of DrawingWorkspace for G24, no behaviour change): the scope and its document,
// the bodies read, the views projected (with the sections cut), the layout, the callouts, fits, threads, BOM, sourced
// tables and weld joints, and the sheet built from them — and, when asked, the sheet's annotations lifted onto the
// model (model-annotations-v1). `active` false: nothing is asked of the engine and nothing is built.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { assertDrawingBodySettings, drawingDocument, drawingModelKey, drawingSource, drawingSourceRevision, drawingScopeOf, drawsMadeOnly, type DrawingScope } from '@barocss/cad-model/drawing';
import { followedStale, staleText } from '@barocss/cad-model/frames/skeleton';
import { elementsOfBodies, withElements } from '@barocss/cad-model/drawing/elementCallouts';
import { fitMiss, withFit } from '@barocss/cad-model/drawing/fits';
import { weldList } from '@barocss/cad-model/frames/welds';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Resolved } from '@barocss/cad-model/drawing';
import { tableContent } from '@barocss/cad-model/drawing/tables';
import { modelAnnotations, type ModelAnnotations } from '@barocss/cad-model/drawing/annotations3d';
import { bomPanelData, refOf, threadsOf } from '@barocss/cad-model/app';
import type { Bom } from '@barocss/cad-model/bom/core';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { buildSheet, resolveFlatPatternForDoc, sectionExtents, sheetSections, type SheetFlatPatternInput } from '@barocss/cad-model/drawing';
import { enrichResolvedFlatPatternWithForms } from '../sheet/expandFlatPatternForms';
import { qualifiedCenterOfMassSources } from '@barocss/cad-model/drawing/centerOfMass';
import { bodyFacesOf } from '@barocss/cad-model/drawing/balloons';
import { drawingHoleCallouts } from '@barocss/cad-model/drawing/callout';
import { fastenerSizesOf } from '@barocss/cad-model/engine/fastenerSizeRows';
import { layoutSheet } from '@barocss/cad-model/drawing';
import { readDrawing, sameSection, sectionsOf, type DrawingSection, type DrawingSettings, type DrawingTable, type DrawingViews } from '@barocss/cad-model/drawing';
import type { SectionCut } from '@barocss/cad-model/drawing/section';
import type { EngineClient } from '../engine/client';
import { Lanes } from '../engine/lanes';
import { drawingBodyChoices } from './drawing/bodyScopeChoices';
import { sectionGeometryInputs } from './drawing/sectionHatch';
import { sectionTextClearanceScope } from '@barocss/cad-model/drawing/sectionTextClearanceScope';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { formatWorkspaceError } from '../i18n/workspaceErrorI18n';
import { resolveDrawingEffectiveMaterialLabel } from './drawing/projectionSheetBridge';
import { localizeBendTableContent } from '../drawing/bendTableLocalization';

/**
 * Fill empty/missing BOM material cells with the sheet's resolved effective material
 * (matching the title block, e.g. `알루미늄 6061`) so the BOM table never shows `—`
 * while the title block displays a material (#1968).
 */
export function enrichBomLinesMaterial<T extends { readonly lines: readonly { readonly material: string | null }[] }>(
  bom: T,
  fallbackMaterial: string | undefined,
): T {
  const trimmed = fallbackMaterial?.trim();
  if (!trimmed) return bom;
  let changed = false;
  const nextLines = bom.lines.map(line => {
    const existing = typeof line.material === 'string' ? line.material.trim() : '';
    if (existing && existing !== '—') return line;
    changed = true;
    return { ...line, material: trimmed };
  });
  return changed ? { ...bom, lines: nextLines } : bom;
}

function localizeDrawingTableContent<T>(content: T, locale: StudioLocale): T {
  if (!content || typeof content !== 'object' || 'error' in (content as Record<string, unknown>)) {
    return content;
  }
  const bendLocalized = localizeBendTableContent(
    content as { title?: string; columns?: readonly { key: string; label: string }[]; rows?: readonly (readonly unknown[])[]; notes?: readonly string[] },
    locale,
  );
  const c = bendLocalized as { title?: string; columns?: readonly unknown[]; rows?: readonly (readonly unknown[])[] };
  const nextTitle = c.title === 'BILL OF MATERIALS' ? studioT(locale, 'bom.title') : c.title;
  const nextRows = Array.isArray(c.rows)
    ? c.rows.map(row =>
        Array.isArray(row)
          ? row.map(cell => {
              if (cell === 'bought (library part)') return studioT(locale, 'drawing.bom.boughtLibraryPart');
              if (cell === 'bought (set)') return studioT(locale, 'drawing.bom.boughtSet');
              if (cell === 'bought') return studioT(locale, 'drawing.bom.bought');
              if (cell === 'made') return studioT(locale, 'drawing.bom.made');
              return cell;
            })
          : row,
      )
    : c.rows;
  return { ...c, title: nextTitle, rows: nextRows } as T;
}

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function useDrawingSheet(active: boolean, { engine, doc: sourceDoc, bodies: sourceBodies, settings, fileName, modelInput, workerSession, annotations: wantAnnotations = false, allSections, drawingSetWantsBom = false, sourceCurrent = true }: {
  engine: EngineClient; doc: StudioDoc; bodies?: readonly BodyResult[]; settings: DrawingSettings; fileName: string; modelInput?: StudioDoc; workerSession?: number; annotations?: boolean;
  /** 11 ④: the whole drawing's sections, cut whichever sheet is shown (a detail on this sheet may enlarge a section on another). Absent: this settings' own. */ allSections?: readonly DrawingSection[];
  drawingSetWantsBom?: boolean; sourceCurrent?: boolean;
}) {
  const locale = useStudioLocale();
  const { scopeRead, scopeKey } = useMemo(() => {
    try {
      const read = { scope: drawingScopeOf(settings), error: null as string | null };
      return { scopeRead: read, scopeKey: JSON.stringify([read.scope, read.error]) };
    } catch (cause) {
      const read = { scope: null as DrawingScope | null, error: formatWorkspaceError(cause, 'drawing', locale) };
      return { scopeRead: read, scopeKey: JSON.stringify([read.scope, read.error]) };
    }
  }, [settings, locale]);
  // This placeholder is only for disabled controls; an invalid persisted scope never reaches the engine.
  const scope: DrawingScope = scopeRead.scope ?? { kind: 'part' };
  // (Inactive, the document is not canonicalised on every render: nothing is built from it then.)
  const sourceKey = useMemo(() => (active ? drawingModelKey(sourceDoc) : ''), [active, sourceDoc]);
  const bodySettingsError = useMemo(() => {
    try {
      assertDrawingBodySettings(readDrawing(sourceDoc.drawing));
      assertDrawingBodySettings(settings);
      return null;
    } catch (cause) {
      return formatWorkspaceError(cause, 'drawing', locale);
    }
  }, [sourceDoc.drawing, settings, locale]);
  const scoped = useMemo(() => {
    if (bodySettingsError) {
      return { doc: { ...sourceDoc, nodes: [], instances: [] } as StudioDoc, authored: null, error: bodySettingsError };
    }
    try { return { doc: drawingDocument(sourceDoc, settings), authored: drawingSource(sourceDoc, settings), error: null }; }
    catch (cause) { return { doc: { ...sourceDoc, nodes: [], instances: [] } as StudioDoc, authored: null, error: formatWorkspaceError(cause, 'drawing', locale) }; }
  }, [sourceKey, scopeKey, modelInput, bodySettingsError, locale]);
  const doc = scoped.doc, model = doc;
  const currentModel = useRef(model); currentModel.current = model;
  /** The sheet's reads on O9 lanes (R4b): its bodies, its views, its BOM — each a reply overtaken comes back stale. */
  const lanes = useMemo(() => new Lanes(), []);
  // A missing selected output must not disable explicit reselection of another current base output.
  // This separate read is never used as a projection fallback.
  const choiceModel = useMemo(() => {
    if (!scoped.error) return doc;
    if (scope.kind !== 'part' || scope.part !== undefined) return null;
    try { return drawingDocument(sourceDoc, { ...settings, scope: { kind: 'part' } }); }
    catch { return null; }
  }, [doc, scoped.error, sourceKey, scopeKey, modelInput]);
  const [bodyRead, setBodyRead] = useState<{ doc: StudioDoc; engine: EngineClient; workerSession: number | undefined; bodies: readonly BodyResult[] } | null>(null);
  const bodyRevision = useRef(1);
  const bodies = scope.kind === 'assembly' ? sourceBodies : bodyRead && bodyRead.doc === doc && bodyRead.engine === engine && bodyRead.workerSession === workerSession ? bodyRead.bodies : undefined;
  const choiceBodies = bodyRead?.doc === choiceModel && bodyRead.engine === engine && bodyRead.workerSession === workerSession ? bodyRead.bodies : undefined;
  useEffect(() => {
    if (!active || scope.kind !== 'part' || !choiceModel) return;
    // (R4b: the drawing's reads on their O9 lanes — a reply for a document since replaced comes back stale.)
    const at = bodyRevision.current++;
    void lanes.run('drawing-bodies', { revision: at, source: '' }, () => engine.part(choiceModel, at, 'read').then(r => r, () => null)).then(reply => { if (!reply.stale) setBodyRead(reply.result?.ok ? { doc: choiceModel, engine, workerSession, bodies: reply.result.bodies } : null); });
    return () => lanes.cancel('drawing-bodies');
  }, [active, engine, workerSession, choiceModel, scope.kind]);
  const bodyScope = useMemo(() => {
    const ready = active && sourceCurrent && scope.kind === 'part' && scope.part === undefined && !!choiceBodies;
    return { owner: {}, doc: sourceDoc, ready, choices: ready ? drawingBodyChoices(sourceDoc, choiceBodies!) : [] };
  }, [active, sourceCurrent, scopeKey, choiceBodies, sourceDoc, engine, workerSession, modelInput]);
  const selectedBody = scope.kind === 'part' ? scope.body : undefined;
  const includeOpenSheets = Boolean((settings as DrawingSettings & { includeOpenSheets?: boolean }).includeOpenSheets);
  const projectionModel = useMemo(() => {
    if (includeOpenSheets || scope.kind !== 'part' || selectedBody || !bodies?.length) return model;
    const hasSolid = bodies.some(b => !b.sheet);
    if (!hasSolid) return model;
    const openSheetNodes = new Set(bodies.filter(b => Boolean(b.sheet)).map(b => refOf(b).node));
    if (openSheetNodes.size === 0) return model;
    const nextOutputs = Object.fromEntries(
      Object.entries(model.outputs).filter(([, ref]) => !openSheetNodes.has(ref.node)),
    );
    return Object.keys(nextOutputs).length > 0 && Object.keys(nextOutputs).length !== Object.keys(model.outputs).length
      ? { ...model, outputs: nextOutputs }
      : model;
  }, [model, bodies, includeOpenSheets, scope.kind, selectedBody]);
  const { sectionList, sectionKey, cutList, cutKey, madeOnly, projectionKey } = useMemo(() => {
    const nextSectionList = sectionsOf(settings);
    const nextSectionKey = JSON.stringify(nextSectionList);
    const nextCutList = sectionGeometryInputs(allSections ?? nextSectionList);
    const nextCutKey = JSON.stringify(nextCutList);
    const nextMadeOnly = drawsMadeOnly(settings);
    const nextProjectionKey = JSON.stringify([workerSession, settings.orientation, !!settings.tangent, nextMadeOnly, nextCutKey, selectedBody, includeOpenSheets, Object.keys(projectionModel.outputs).length]);
    return {
      sectionList: nextSectionList,
      sectionKey: nextSectionKey,
      cutList: nextCutList,
      cutKey: nextCutKey,
      madeOnly: nextMadeOnly,
      projectionKey: nextProjectionKey,
    };
  }, [settings, allSections, workerSession, selectedBody, includeOpenSheets, projectionModel.outputs]);
  // The views as projected, with the front side they were projected for (R14.3b): only those of the drawing's side are used.
  const [projected, setProjected] = useState<{ views: DrawingViews; side: string; model: StudioDoc; inputKey: string; engine: EngineClient } | null>(null);
  const views = projected && projected.model === model && projected.engine === engine && projected.inputKey === projectionKey && projected.side === (settings.orientation ?? 'y-') ? projected.views : null;
  /** The sections as last cut (O148 X1; each with why it could not be cut). */
  const [rawCutsMade, setCutsMade] = useState<SectionCut[] | null>(null);
  // A section result belongs to the same complete request as its views, not just the model.
  // Cut/orientation edits and worker replacement must hide old results and errors while awaiting a reply.
  const cutsMade = views ? rawCutsMade : null;
  const projectionCurrent = !!views && !scoped.error && projected?.inputKey === projectionKey && projected.engine === engine;
  const [error, setError] = useState<string | null>(null);
  /** The part has no body yet: the panel says so, and nothing is raised as an error. */
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(true);
  // Project the part (and its shown instances) whenever they change; of the drawing settings only tangent edges change the views.
  useEffect(() => {
    if (!active) return;
    if (scoped.error) { setBusy(false); setEmpty(false); setError(scoped.error); setProjected(null); setCutsMade(null); return; }
    setBusy(true);
    const side = settings.orientation ?? 'y-';
    // (O174: a part's drawing documents what the part makes — its bought elements left out of the views and sections.)
    void lanes.run('drawing', { revision: 0, source: side }, () => engine.drawing(projectionModel, { tangentEdges: !!settings.tangent, ...(cutList.length ? { sections: [...cutList] } : {}), ...(settings.orientation ? { orientation: settings.orientation } : {}), made: madeOnly, ...(selectedBody ? { body: selectedBody } : {}) })).then(reply => {
      if (reply.stale) return;
      const r = reply.result;
      setBusy(false);
      setEmpty(!r.ok && !!r.empty);
      if (r.ok) { setProjected({ views: r.views, side, model, inputKey: projectionKey, engine }); setCutsMade(r.sections ?? null); setError(null); } else {
        setProjected(null);
        setCutsMade(null);
        setError(formatWorkspaceError(r.error, 'drawing', locale));
      }
    });
    return () => lanes.cancel('drawing');
  }, [active, engine, projectionModel, scoped.error, settings.tangent, cutKey, settings.orientation, madeOnly, projectionKey, locale]);

  const rawTitle = settings.title ?? fileName;
  const dwgTitleMatch = /^Drawing\s+(\d+)$/.exec(rawTitle.trim());
  const title = dwgTitleMatch ? studioT(locale, 'tabs.default.drawing', { n: dwgTitleMatch[1]! }) : rawTitle;
  // (The sections the settings list, as cut for them: one whose letter, view or place changed is cut again first.)
  const cuts = useMemo(() => sheetSections((cutsMade ?? []).filter(c => cutList.some(x => sameSection(x, c)))), [cutsMade, cutKey]);
  const sectionA = sectionList.find(x => x.id === 'A' && x.view === 'front');
  const cutA = sectionA ? cutsMade?.find(c => sameSection(c, sectionA)) : undefined;
  const layout = useMemo(() => views && layoutSheet(views, settings, sectionExtents(settings, cuts)), [views, settings, cuts]);
  // Diameter dimensions on a hole read as its callout (count, size or thread, depth, counterbore or countersink).
  // (D155: a diameter on a face with a fit class shows the class and its limits; a class with no row, an issue.)
  // (O145: and the machine elements' callouts — a bearing's seat, a ring's groove.)
  const elements = useMemo(() => elementsOfBodies(doc.nodes, bodies ?? []), [doc.nodes, bodies]);
  const calloutsFor = useCallback((projection?: DrawingViews) => {
    const holes = drawingHoleCallouts(doc, projection);
    return { callout: Object.assign(withElements(doc, withFit(doc, holes.callout), elements), {
      holeKind: holes.holeKind, patternQuantity: holes.patternQuantity, stalePatternSpacing: holes.stalePatternSpacing,
    }), locationOwner: holes.owner };
  }, [doc, elements]);
  const { callout, locationOwner } = useMemo(() => calloutsFor(views ?? undefined), [calloutsFor, views]);
  const fitMissOf = useMemo(() => fitMiss(doc), [doc.fits]);
  // (FRf2, O125: frames following a placed part's sketch that changed since linked.)
  const followedChanged = useMemo(() => scoped.authored ? followedStale(scoped.authored).map(staleText) : [], [scoped.authored]);
  const threads = useMemo(() => threadsOf(doc.nodes, fastenerSizesOf(doc)), [doc.nodes, doc.fastenerSizes]);
  // (O9: the source revision the sheet is drawn from, in its title block.)
  const source = useMemo(() => drawingSourceRevision(doc, scope), [doc, scope.kind]);
  // (O147 B2: the BOM, when the BOM table or the balloons read it — every document evaluated in the engine worker.)
  const wantsBom = (!!settings.balloons && settings.sheetContext?.balloonsHere !== false) || !!settings.tables?.some(x => x.from === 'bom');
  // #1783 / #1768: Always compute assembly BOM when scope is 'assembly' or the document holds
  // placed assembly instances so both standard & ISO 128 title blocks show total assembly mass (e.g. 108.0 g).
  const readBom = wantsBom || drawingSetWantsBom || ((doc.instances?.length ?? 0) > 0);
  const [bomRead, setBomRead] = useState<{ doc: StudioDoc; title: string; engine: EngineClient; workerSession: number | undefined; result: { bom: Bom } | { error: string } } | null>(null);
  const currentBom = readBom && bomRead?.doc === doc && bomRead.title === title && bomRead.engine === engine && bomRead.workerSession === workerSession ? bomRead.result : null;
  const rawBom = currentBom && 'bom' in currentBom ? currentBom.bom : null;
  const effectiveBomMaterial = useMemo(
    () => settings.titleBlock?.material?.trim() || resolveDrawingEffectiveMaterialLabel(sourceDoc, bodies, locale),
    [settings.titleBlock?.material, sourceDoc, bodies, locale],
  );
  const bom = useMemo(
    () => (rawBom ? enrichBomLinesMaterial(rawBom, effectiveBomMaterial) : null),
    [rawBom, effectiveBomMaterial],
  );
  const bomError = currentBom && 'error' in currentBom ? currentBom.error : null;
  const bomPending = active && readBom && !scoped.error && !currentBom;
  const bomRevision = useRef(1);
  useEffect(() => {
    if (!active || !readBom || scoped.error) { setBomRead(null); return; }
    void lanes.run('drawing-bom', { revision: 0, source: title }, async () => {
      try { return { bom: (await bomPanelData(doc, d => engine.part(d, bomRevision.current++, 'read'), title)).bom }; }
      catch (cause) { return { error: formatWorkspaceError(cause, 'drawing', locale) }; }
    }).then(reply => { if (!reply.stale) setBomRead({ doc, title, engine, workerSession, result: reply.result }); });
    return () => { lanes.cancel('drawing-bom'); };
  }, [active, readBom, doc, title, scoped.error, engine, workerSession, lanes, locale]);
  // (Each sourced table's content once a document (O49): the bend table from the bodies' flat patterns.)
  const sourced = useMemo(() => new Map((settings.tables ?? []).filter(x => x.from && x.from !== 'fits').map(x => [
    x.id,
    x.from === 'bom' && !bom && bomPending
      ? { title: x.title ?? studioT(locale, 'bom.title'), columns: [{ key: 'status', label: 'STATUS' }], rows: [[studioT(locale, 'drawing.bom.calculating')]] }
      : localizeDrawingTableContent(tableContent(x, { doc, locale, ...(bodies ? { bodies } : {}), ...(bom ? { bom } : {}) }), locale),
  ])), [settings.tables, doc, bodies, bom, bomPending, locale]);
  const tableContentOf = useCallback((x: DrawingTable, context?: { resolved: readonly Resolved[]; settings: DrawingSettings }) => {
    if (x.from === 'fits') {
      if (!projectionCurrent || !context) return { error: studioT(locale, 'drawing.table.fitsWaiting') };
      return tableContent(x, { doc: sourceDoc, locale, drawing: { ...context, wholeSettings: readDrawing(sourceDoc.drawing) } });
    }
    const cached = sourced.get(x.id);
    if (cached) return cached;
    if (x.from === 'bom') {
      return bom
        ? localizeDrawingTableContent(tableContent(x, { doc, locale, bom }), locale)
        : { error: studioT(locale, 'drawing.table.sourceNotRun') };
    }
    // #2008: Evaluate auto-injected bend/part tables (e.g. from `flatPatterns[].includeBendTable`) on demand
    // so 2D Drawing never shows `BENDS / NOT AVAILABLE / Its source was not run for this sheet`.
    if (x.from) {
      return localizeDrawingTableContent(
        tableContent(x, { doc, locale, ...(bodies ? { bodies } : {}), ...(bom ? { bom } : {}) }),
        locale,
      );
    }
    return { error: studioT(locale, 'drawing.table.sourceNotRun') };
  }, [sourced, doc, bodies, bom, sourceDoc, projectionCurrent, locale]);
  const { hasSheet, hasFrame, kinds, hasBought } = useMemo(() => {
    const list = bodies ?? [];
    const hasSheetBody = list.some(b => Boolean(b.flat || b.sheet));
    const hasSheetNode = doc.nodes.some(
      n => !n.suppressed && (n.kind === 'sheet-base' || n.kind === 'sheet-contour' || n.kind === 'sheet-convert'),
    );
    return {
      hasSheet: hasSheetBody || hasSheetNode,
      hasFrame: list.some(b => b.cutPiece),
      // (O144: machine elements' tables, offered when the part has such an element.)
      kinds: new Set(list.flatMap(b => b.element ? [b.element.kind] : [])),
      hasBought: list.some(b => b.ref && doc.nodes[b.ref.node]?.bought === true),
    };
  }, [bodies, doc.nodes]);
  const flatPatterns = useMemo<readonly SheetFlatPatternInput[] | undefined>(() => {
    if (!settings.flatPatterns?.length || !bodies) return undefined;
    return settings.flatPatterns.map(spec => ({
      spec,
      resolved: enrichResolvedFlatPatternWithForms(resolveFlatPatternForDoc(doc, spec, bodies), doc.nodes),
    }));
  }, [settings.flatPatterns, doc, bodies]);
  // (FRd2, O119: the frame's weld joints for the symbols, when they are shown.)
  const weldJoints = useMemo(() => settings.weldSymbols && bodies ? weldList(doc, bodies).joints : undefined, [settings.weldSymbols, doc, bodies]);
  // (O177: the base part's bodies' face names, for the balloons of its own BOM lines — members, made bodies.)
  const bodyFaces = useMemo(() => settings.balloons && bodies ? bodyFacesOf(bodies) : undefined, [settings.balloons, bodies]);
  const bodyMassSources = useMemo(() => active && sourceCurrent && !scoped.error && bodies ? qualifiedCenterOfMassSources(doc, bodies, scope) : undefined, [active, sourceCurrent, scoped.error, doc, bodies, scopeKey]);
  const svgSectionTextClearance = useMemo(
    () => active && sourceCurrent && projectionCurrent && !scoped.error
      && sectionTextClearanceScope(sourceDoc, doc, settings, bodies),
    [active, sourceCurrent, projectionCurrent, scoped.error, sourceDoc, doc, settings, bodies],
  );
  const sheet = useMemo(() => views && layout && buildSheet(views, layout, settings, { svgSectionTextClearance, title, date: today(), callout, threads, tableContent: tableContentOf, welds: weldJoints, bodyFaces, bodyMassSources, doc, ...(bom ? { bom } : {}), ...(flatPatterns?.length ? { flatPatterns } : {}) }, cuts), [views, layout, settings, title, cuts, callout, threads, tableContentOf, weldJoints, bodyFaces, bodyMassSources, doc, bom, flatPatterns, svgSectionTextClearance]);
  const annotations = useMemo<ModelAnnotations | null>(() => active && wantAnnotations && sheet && layout && views ? modelAnnotations({ views, layout, settings, sheet, ...(weldJoints ? { welds: weldJoints } : {}) }) : null,
    [active, wantAnnotations, sheet, layout, views, settings, weldJoints]);
  return { source, bodyScope, scopeRead, scope, scopeKey, scoped, doc, model, currentModel, bodies, projected, projectionCurrent, views, cutsMade, sectionList, sectionKey, error, empty, busy, title, cuts, sectionA, cutA, layout, elements, callout, locationOwner, calloutsFor, fitMissOf, followedChanged, threads, wantsBom, bom, bomError, sourced, tableContentOf, hasSheet, hasFrame, kinds, hasBought, weldJoints, bodyFaces, bodyMassSources, svgSectionTextClearance, sheet, annotations };
}
