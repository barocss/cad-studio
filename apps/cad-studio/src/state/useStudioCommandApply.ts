import { useCallback, useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { carrySelection, lookOf, patchValues, refOf, type Command, type Selection, type Values } from '@barocss/cad-model/app';
import { bodyKey, prefixDoc, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Active } from '../app/commandState';
import type { FontUpload } from '../app/fontUpload';
import { LINKED_INSET_EXTRUDE } from '../app/roundedInsetCommand';
import { SHARED_HOLE_LAYOUT_EDIT } from '../app/sharedHoleLayout';
import { emptySel } from '../app/studioConstants';
import { shouldClearSelectionAfterApply } from './postApplySelection';
import type { StudioNotice } from '../app/studioNotice';
import { focusViewportScope } from '../app/commands/inputArbitrator';
import { commandApplyReadiness, type createCommandApplyQueue } from './commandApply';
import type { useCommandPreview } from './useCommandPreview';
import type { ValueStore } from './valueStore';
import { buildCommandDocWithInlineBindings } from './commandExprBindings';
import { buildStudioCommandDoc, type StudioDirectInverseState } from '../app/directEditInverseBridge';
import { isBodyLocked } from '../app/multiBodyActions';
import { checkBodyMutationAllowed, type BodyMutationCommand } from '../modeling/lockedBodyEditGuard';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { localizedCommandTooltipLabel } from '../ui/commandI18n';

export const SUBD_PRIMITIVE_CREATE_IDS: ReadonlySet<string> = new Set([
  'subd-box', 'subd-sphere', 'subd-cylinder', 'subd-cone', 'subd-torus', 'subd-tube', 'subd-plane',
]);

export interface PendingAddedBodyPostApply {
  readonly doc: StudioDoc;
  readonly prevKeys: ReadonlySet<string>;
  readonly selectAdded: boolean;
  readonly fitAdded: boolean;
  /** Fit camera if the newly created body lies outside the current camera frustum (#574). */
  readonly fitIfOffscreen?: boolean;
}

/**
 * Resolve the newly added body index when a command (such as Standard Part / Spur gear)
 * appends a body to `nextBodies` (#652, #654).
 */
export function resolveAddedBodyIndex(
  prevKeys: ReadonlySet<string>,
  nextBodies: readonly Pick<BodyResult, 'key'>[],
): number | null {
  let lastAdded: number | null = null;
  for (let i = 0; i < nextBodies.length; i++) {
    if (!prevKeys.has(nextBodies[i]!.key)) lastAdded = i;
  }
  return lastAdded;
}

interface StudioCommandApplyOptions {
  command: {
    activeStore: ValueStore<Active | null>;
    activeCommand?: Command;
    commandApply: ReturnType<typeof createCommandApplyQueue>;
    bearingRootCurrent: boolean;
    commandDoc: StudioDoc;
  };
  model: {
    doc: StudioDoc;
    evaluated: StudioDoc;
    docNow: RefObject<StudioDoc>;
    evaluatedRef: RefObject<StudioDoc>;
    markerNow: RefObject<number | null>;
    acceptanceScope: object;
    fresh: boolean;
    busy: boolean;
    massReady: boolean;
    canChangeDocument(): boolean;
    commitApply(commandId: string, next: StudioDoc): boolean;
    onDirectInverseApplied?(inverse: StudioDirectInverseState, prevDoc: StudioDoc): void;
    stageFeatureCandidate(candidate: { next: StudioDoc; input: StudioDoc; failureTitle: string; roundedInset: 'create' }): void;
  };
  view: {
    commandPreview: Pick<ReturnType<typeof useCommandPreview>, 'retire' | 'lastTyped' | 'handleDrag'>;
    bodies: BodyResult[];
    previewBodies: BodyResult[] | null;
    claimBodies: RefObject<boolean>;
    setBodies(bodies: BodyResult[]): void;
    setPreviewBodies(bodies: BodyResult[] | null): void;
    setPreviewInstances?(instances: readonly PartInstance[] | null): void;
    setSelection: Dispatch<SetStateAction<Selection>>;
    setDirectSel(selection: string[]): void;
    setSketch(sketch: null): void;
    setToast: Dispatch<SetStateAction<StudioNotice | null>>;
    holeCloseFocus(active: Active): void;
    onFirstBodyCreated?(): void;
    onFitBodyIfOffscreen?(box?: { min: [number, number, number]; max: [number, number, number] }): void;
    pendingAddedBodyRef?: RefObject<PendingAddedBodyPostApply | null>;
  };
  draft: {
    fontUpload: FontUpload;
    hudValues: RefObject<Values | null>;
    setRestart(command: null): void;
  };
}

/** Apply the current Studio command and manage its pending preview and file inputs. */
/** True when applying a command introduces a new output body key (e.g. Sweep/Extrude/Revolve) (#687). */
export function hasAddedOutputBody(
  prevOutputs: Readonly<Record<string, unknown>> | undefined,
  nextOutputs: Readonly<Record<string, unknown>> | undefined,
): boolean {
  if (!nextOutputs) return false;
  const nextKeys = Object.keys(nextOutputs);
  if (nextKeys.length === 0) return false;
  if (!prevOutputs) return true;
  const prevKeys = Object.keys(prevOutputs);
  if (prevKeys.length === 0) return true;
  const prevSet = new Set(prevKeys);
  return nextKeys.some(key => !prevSet.has(key));
}

export function useStudioCommandApply({ command, model, view, draft }: StudioCommandApplyOptions) {
  const { activeStore, activeCommand, commandApply, bearingRootCurrent, commandDoc } = command;
  const { doc, evaluated, docNow, evaluatedRef, acceptanceScope, markerNow, fresh, busy, massReady,
    canChangeDocument, commitApply, onDirectInverseApplied, stageFeatureCandidate } = model;
  const { commandPreview, bodies, previewBodies, claimBodies, setBodies, setPreviewBodies, setPreviewInstances, setSelection,
    setDirectSel, setSketch, setToast, holeCloseFocus, onFirstBodyCreated, onFitBodyIfOffscreen, pendingAddedBodyRef } = view;
  const { fontUpload, hudValues, setRestart } = draft;
  const { lastTyped, handleDrag } = commandPreview;
  const setActive = activeStore.set;
  const discardFeatureDraft = useCallback(() => {
    if (!activeStore.get()) return;
    commandApply.clear();
    setRestart(null);
    commandPreview.retire();
    activeStore.set(null);
  }, [activeStore, commandApply, commandPreview.retire]);
  const apply = useCallback(() => {
    // Read the current command and preview from the store at the time of Apply.
    const active = activeStore.get();
    if (!active?.cmd.build) return;
    const readiness = commandApplyReadiness(active, { commandDoc, bearingRootCurrent, canChangeDocument,
      modelCurrent: docNow.current === doc && evaluatedRef.current === evaluated });
    if (readiness.kind === 'skip') return;
    if (readiness.kind === 'wait') { commandApply.requestApply(active); return; }
    commandApply.clearApply();
    if (readiness.kind === 'blocked' || readiness.kind === 'retire') {
      if (readiness.clearRepeat) commandApply.clearRepeat();
      if (readiness.kind === 'retire') { commandPreview.retire(); setActive(null); }
      return;
    }
    if (readiness.kind === 'source-changed') { setToast({ title: 'Source changed', hint: readiness.hint, detail: '' }); return; }
    const independentPreview = readiness.preview;
    // Keep the accepted preview visible while the committed document evaluates.
    let built: ReturnType<typeof buildStudioCommandDoc>;
    try {
      built = independentPreview?.doc
        ? { doc: independentPreview.doc, inverse: null }
        : buildStudioCommandDoc(active);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setActive(a => (a === active ? { ...a, preview: 'error', error: { title: active.cmd.label, hint: '', detail } } : a));
      setToast({ title: active.cmd.label, hint: detail, detail });
      return;
    }
    let next = built.doc;
    const withBindings = buildCommandDocWithInlineBindings(active, next);
    if (!withBindings.ok) {
      setToast({ title: 'Invalid parameter expression', hint: withBindings.error, detail: '' });
      return;
    }
    next = withBindings.doc;
    // When sewing parametric open sheet bodies (not direct surfaces), auto-hide consumed source open sheets
    // in `next.bodies` so the resulting sewn body/solid does not overlap its consumed inputs (undoable via ⌘Z).
    if (active.cmd.id === 'sew' && !active.ctx.direct?.length && !active.ctx.sewSnapshot) {
      const consumedIndices = new Set<number>([
        ...active.ctx.selection.bodies,
        ...active.ctx.selection.faces.map(f => f.body),
      ]);
      const consumedKeys: string[] = [];
      for (const bi of consumedIndices) {
        const b = active.ctx.bodies[bi];
        if (b && b.family === 'sheet') consumedKeys.push(b.key);
      }
      if (consumedKeys.length > 0) {
        const nextBodies: NonNullable<StudioDoc['bodies']> = { ...(next.bodies ?? {}) };
        for (const key of consumedKeys) {
          nextBodies[key] = { ...(nextBodies[key] ?? {}), hidden: true };
        }
        next = { ...next, bodies: nextBodies };
      }
    }
    // When replacing a solid face with an independent open surface sheet, auto-hide the consumed
    // reference sheet so it does not visually occlude the resulting solid (undoable via ⌘Z) (#1713).
    if (active.cmd.id === 'replace-face' && active.values.keepSheet !== 'yes' && next.nodes.length > doc.nodes.length) {
      const added = next.nodes[next.nodes.length - 1];
      const sheetRefNode = added && added.kind === 'replace-face' && added.sheet ? added.sheet.node : undefined;
      if (typeof sheetRefNode === 'number') {
        const sheetBody = active.ctx.bodies.find(b => refOf(b).node === sheetRefNode && b.family === 'sheet');
        if (sheetBody) {
          next = {
            ...next,
            bodies: {
              ...(next.bodies ?? {}),
              [sheetBody.key]: { ...(next.bodies?.[sheetBody.key] ?? {}), hidden: true },
            },
          };
        }
      }
    }
    if (active.cmd.id === SHARED_HOLE_LAYOUT_EDIT && next === doc) {
      commandApply.clear(); setActive(null); setPreviewBodies(null); return;
    }
    if (active.cmd === LINKED_INSET_EXTRUDE) {
      if (active.ctx.doc !== doc || markerNow.current !== null || !fresh || busy || !massReady) {
        setToast({ title: 'Linked inset not created', hint: 'Show the latest History and wait for the current sketch.', detail: '' });
        return;
      }
      stageFeatureCandidate({ next, input: prefixDoc(next, next.nodes.length), failureTitle: 'Linked inset not created', roundedInset: 'create' });
      setActive(null); setPreviewBodies(null);
      return;
    }
    const BODY_MUTATION_COMMANDS = new Set<BodyMutationCommand>([
      'delete', 'hole', 'extrude', 'fillet', 'chamfer', 'draft', 'move', 'scale', 'rotate',
    ]);
    if (BODY_MUTATION_COMMANDS.has(active.cmd.id as BodyMutationCommand)) {
      const targetBodyIndices = new Set<number>([
        ...active.ctx.selection.bodies,
        ...active.ctx.selection.faces.map(f => f.body),
        ...active.ctx.selection.edges.map(e => e.body),
      ]);
      const targetBodyIds = Array.from(targetBodyIndices)
        .map(idx => active.ctx.bodies[idx]?.key)
        .filter((key): key is string => Boolean(key));
      const lockedBodyIds = new Set<string>(
        active.ctx.bodies.filter(body => isBodyLocked(doc, body)).map(body => body.key),
      );
      const lockCheck = checkBodyMutationAllowed(active.cmd.id as BodyMutationCommand, targetBodyIds, lockedBodyIds);
      if (!lockCheck.allowed) {
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, lockCheck.hintKey),
          hint: lockCheck.blockedBodyIds.join(', '),
          detail: '',
        });
        return;
      }
    }
    if (!commitApply(active.cmd.id, next)) return;
    if (built.inverse) {
      // Clear any stale prerequisite inputPick or transient history replay toast (#427, #440).
      setToast(current => (current?.inputPick || current?.autoDismissMs ? null : current));
      onDirectInverseApplied?.(built.inverse, doc);
    } else {
      const locale = loadStudioLocale();
      const prevWeldsLen = doc.frames?.welds?.length ?? 0;
      const nextWelds = next.frames?.welds ?? [];
      const isWeldCalloutCommit = active.cmd.id === 'weld-bead'
        && next.nodes.length === doc.nodes.length
        && (nextWelds.length >= prevWeldsLen)
        && nextWelds.length > 0;
      if (isWeldCalloutCommit) {
        const latestWeld = nextWelds[nextWelds.length - 1]!;
        const kindKey = latestWeld.notes === 'corner' ? 'weld.calloutKind.corner' : 'weld.calloutKind.groove';
        setToast({
          title: studioT(locale, 'weld.calloutAppliedTitle', { kind: studioT(locale, kindKey) }),
          hint: studioT(locale, 'weld.calloutAppliedHint', { leg: String(latestWeld.size ?? active.values.leg ?? 3) }),
          detail: '',
          autoDismissMs: 3600,
        });
      } else {
        const cmdLabel = localizedCommandTooltipLabel(active.cmd, (k, vars) => studioT(locale, k, vars));
        let appliedHint = '';
        let appliedDismissMs = 2200;
        const PLASTIC_FEATURE_TOAST_CMD_IDS = new Set([
          'mounting-boss',
          'vent',
          'snap-fit',
          'lip-groove',
          'panel-cutout',
          'rib',
          'plastic-rest',
          'living-hinge',
          'crush-rib',
          'keyhole-slot',
          'captive-nut-slot',
          'cable-grommet',
          'web',
          'snap-groove',
          'text-relief',
          'profile-relief',
          'cylindrical-wrap',
        ]);
        if (PLASTIC_FEATURE_TOAST_CMD_IDS.has(active.cmd.id)) {
          appliedHint = studioT(locale, 'hud.commandAppliedUndoHint');
          appliedDismissMs = 3200;
        }
        if (active.cmd.id === 'decimate') {
          const pickedIdx = active.ctx.selection.bodies[0];
          const sourceMeshBody =
            (pickedIdx !== undefined ? active.ctx.bodies[pickedIdx] : undefined)
            ?? active.ctx.bodies.find(b => b.family === 'faceted' && !lookOf(active.ctx.doc, b).hidden);
          const beforeTris = sourceMeshBody ? Math.floor(sourceMeshBody.mesh.indices.length / 3) : 0;
          const previewList = independentPreview?.bodies ?? previewBodies ?? [];
          const resultMeshBody =
            [...previewList].reverse().find(b => b.family === 'faceted')
            ?? previewList[previewList.length - 1];
          const afterTris = resultMeshBody ? Math.floor(resultMeshBody.mesh.indices.length / 3) : 0;
          if (beforeTris > 0 && afterTris > 0) {
            appliedHint = beforeTris === afterTris
              ? studioT(locale, 'mesh.decimate.appliedMinBoundaryHint', { count: afterTris.toLocaleString() })
              : studioT(locale, 'mesh.decimate.appliedToastHint', {
                  before: beforeTris.toLocaleString(),
                  after: afterTris.toLocaleString(),
                });
            appliedDismissMs = 3200;
          }
        }
        setToast({
          title: studioT(locale, 'hud.commandAppliedToast', { label: cmdLabel }),
          hint: appliedHint,
          detail: '',
          autoDismissMs: appliedDismissMs,
        });
      }
    }
    const clearSelection = shouldClearSelectionAfterApply(active.cmd.id);
    if (clearSelection) setSelection(emptySel);
    if (active.cmd.id === 'thicken' || active.cmd.id === 'sew') setDirectSel([]);
    // A placed instance supplies its own bodies after evaluation.
    const addedOutputBody = hasAddedOutputBody(active.ctx.doc.outputs, next.outputs);
    let fittedNewBody = false;
    const acceptedPreview = independentPreview?.bodies ?? previewBodies;
    if (acceptedPreview && Object.keys(next.outputs).length && (next.instances?.length ?? 0) === (active.ctx.doc.instances?.length ?? 0)) {
      // Resolve the picks against the accepted topology before installing the preview's new indices.
      const acceptedBodies = bodies;
      if (!clearSelection) {
        if ((active.cmd.id === 'move' || active.cmd.id === 'rotate' || active.cmd.id === 'align' || active.cmd.id === 'distribute' || active.cmd.id === 'center-between-faces' || active.cmd.id === 'snap-move') && next.nodes.length > active.ctx.doc.nodes.length) {
          const translatedKeys = new Map<string, string>();
          const resolveOrigin = (key: string) => {
            for (const [origin, current] of translatedKeys) {
              if (current === key) return origin;
            }
            return key;
          };
          for (let index = active.ctx.doc.nodes.length; index < next.nodes.length; index++) {
            const node = next.nodes[index];
            if (node?.kind === 'translate' || node?.kind === 'rotate' || node?.kind === 'align') {
              const parentKey = bodyKey(node.parent, next.nodes);
              translatedKeys.set(resolveOrigin(parentKey), bodyKey({ node: index, side: 'solid' }, next.nodes));
            }
          }
          const previewIndex = new Map(acceptedPreview.map((body, index) => [body.key, index]));
          setSelection(sel => {
            if (!sel.bodies.length || sel.faces.length || sel.edges.length) return carrySelection(sel, acceptedBodies, acceptedPreview);
            const mapped = sel.bodies.flatMap(k => {
              const oldKey = acceptedBodies[k]?.key;
              if (!oldKey) return [];
              const nextIndex = previewIndex.get(translatedKeys.get(oldKey) ?? oldKey);
              return nextIndex === undefined ? [] : [nextIndex];
            });
            return { ...sel, bodies: mapped };
          });
        } else {
          const existingKeys = new Set(acceptedBodies.map(b => b.key));
          const addedIndices = acceptedPreview.flatMap((b, idx) => (existingKeys.has(b.key) ? [] : [idx]));
          if (addedIndices.length > 0) {
            setSelection({ faces: [], edges: [], bodies: [addedIndices[addedIndices.length - 1]] });
          } else {
            setSelection(sel => carrySelection(sel, acceptedBodies, acceptedPreview));
          }
        }
      }
      const existingBodyKeys = new Set(acceptedBodies.map(b => b.key));
      const addedBodyCreated = acceptedPreview.some(b => !existingBodyKeys.has(b.key));
      const wasEmpty = acceptedBodies.length === 0 && acceptedPreview.length > 0;
      const rigidOriginByNewKey = new Map<string, { readonly origin: BodyResult; readonly translateOffset?: readonly [number, number, number] }>();
      if (next.nodes.length > active.ctx.doc.nodes.length) {
        const oldByKey = new Map(acceptedBodies.map(b => [b.key, b]));
        for (let index = active.ctx.doc.nodes.length; index < next.nodes.length; index++) {
          const node = next.nodes[index];
          if (node?.kind === 'translate' || node?.kind === 'rotate' || node?.kind === 'align') {
            const parentKey = bodyKey(node.parent, next.nodes);
            const prior = rigidOriginByNewKey.get(parentKey)?.origin ?? oldByKey.get(parentKey);
            if (prior && prior.volume !== null && prior.mass !== null) {
              const nextKey = bodyKey({ node: index, side: 'solid' }, next.nodes);
              const rawOffset = node.kind === 'translate' ? node.offset : undefined;
              const numericOffset: readonly [number, number, number] | undefined =
                rawOffset && typeof rawOffset[0] === 'number' && typeof rawOffset[1] === 'number' && typeof rawOffset[2] === 'number'
                  ? [rawOffset[0], rawOffset[1], rawOffset[2]]
                  : undefined;
              rigidOriginByNewKey.set(nextKey, {
                origin: prior,
                translateOffset: numericOffset,
              });
            }
          }
        }
      }
      const seededPreview = acceptedPreview.map(b => {
        if (b.volume !== null || b.massRef !== undefined) return b;
        const rigid = rigidOriginByNewKey.get(b.key);
        if (rigid) {
          const nextCentroid =
            rigid.origin.centroid && rigid.translateOffset
              ? ([
                  rigid.origin.centroid[0] + rigid.translateOffset[0],
                  rigid.origin.centroid[1] + rigid.translateOffset[1],
                  rigid.origin.centroid[2] + rigid.translateOffset[2],
                ] as [number, number, number])
              : undefined;
          return {
            ...b,
            volume: rigid.origin.volume,
            mass: rigid.origin.mass,
            ...(rigid.origin.area !== undefined ? { area: rigid.origin.area, areaBasis: rigid.origin.areaBasis } : {}),
            ...(rigid.origin.massMethod !== undefined ? { massMethod: rigid.origin.massMethod } : {}),
            ...(rigid.origin.volumeBasis !== undefined ? { volumeBasis: rigid.origin.volumeBasis } : {}),
            ...(nextCentroid ? { centroid: nextCentroid } : {}),
          };
        }
        return { ...b, massRef: -1 };
      });
      setBodies(seededPreview); claimBodies.current = true;
      // Only auto-fit the camera when creating the very first body in an empty document,
      // or when a newly created SubD primitive lies outside the current camera frustum (#574).
      const isSubdCreate = SUBD_PRIMITIVE_CREATE_IDS.has(active.cmd.id);
      if (wasEmpty && onFirstBodyCreated) {
        fittedNewBody = true;
        requestAnimationFrame(() => requestAnimationFrame(() => onFirstBodyCreated()));
      } else if (isSubdCreate && addedBodyCreated && onFitBodyIfOffscreen) {
        const addedBody = seededPreview.find(b => !existingBodyKeys.has(b.key));
        const addedBounds = addedBody?.mesh.bounds;
        fittedNewBody = true;
        requestAnimationFrame(() => requestAnimationFrame(() => onFitBodyIfOffscreen(addedBounds)));
      }
    }
    if (!fittedNewBody && addedOutputBody) {
      const docWasEmpty = bodies.length === 0;
      const isSubdCreate = SUBD_PRIMITIVE_CREATE_IDS.has(active.cmd.id);
      if (pendingAddedBodyRef) {
        pendingAddedBodyRef.current = {
          doc: next,
          prevKeys: new Set(bodies.map(b => b.key)),
          selectAdded: !clearSelection,
          fitAdded: docWasEmpty,
          ...(isSubdCreate ? { fitIfOffscreen: true } : {}),
        };
      }
      if (docWasEmpty && onFirstBodyCreated) {
        requestAnimationFrame(() => requestAnimationFrame(() => onFirstBodyCreated()));
      }
    }
    holeCloseFocus(active);
    setActive(null); setPreviewBodies(null); setPreviewInstances?.(null); setSketch(null);
    // Return keyboard focus to the viewport after command apply so Ctrl+Z / Ctrl+Shift+Z
    // work immediately without requiring a viewport click (#1869).
    if (typeof document !== 'undefined') {
      focusViewportScope(document);
    }
  }, [activeStore, commandApply, holeCloseFocus, onFirstBodyCreated, onFitBodyIfOffscreen, pendingAddedBodyRef, commitApply, previewBodies, bodies, bearingRootCurrent, commandDoc, setSketch, acceptanceScope, doc, evaluated, commandPreview.retire, stageFeatureCandidate, fresh, busy, massReady]);
  const uploadFont = useCallback(async (key: string, file: File) => {
    const captured = activeStore.get();
    if (!captured || key !== 'font') return;
    const { cmd, ctx } = captured;
    commandApply.clearApply();
    lastTyped.current = Date.now(); handleDrag.current = null;
    setPreviewBodies(null);
    setActive(a => {
      if (!a || a.cmd !== cmd || a.ctx !== ctx) return a;
      const values = { ...a.values, [key]: '' }; hudValues.current = values;
      return { ...a, values, upload: 'busy', preview: 'busy', error: undefined };
    });
    try {
      const source = await fontUpload.load(ctx, file);
      if (!source) return;
      setActive(a => {
        if (!a || a.cmd !== cmd || a.ctx !== ctx) return a;
        const values = patchValues(a.cmd, a.ctx, a.values, { [key]: JSON.stringify(source) }); hudValues.current = values;
        return { ...a, values, upload: undefined, preview: 'busy', error: undefined };
      });
    } catch (error) {
      setActive(a => a && a.cmd === cmd && a.ctx === ctx ? { ...a, upload: 'error', preview: 'error', error: {
        title: 'Could not read the font', hint: error instanceof Error ? error.message : String(error), detail: '',
      } } : a);
    }
  }, [activeStore, commandApply, fontUpload]);
  useEffect(() => commandApply.watch(activeStore, apply), [commandApply, previewBodies, activeCommand, apply, activeStore]);

  return { discardFeatureDraft, apply, uploadFont };
}
