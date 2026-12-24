import type { Ctx, Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Active } from './commandState';
import { pickedFilletSelection, prepareFilletPick, replaceFillet, replaceFilletSelection, type FilletType, type RadiusMode } from './filletFamily';
import { collectSharpBodyEdges, computeSafeBodyEdgeRadius, resolveActiveTargetBodyIndex } from './bodySharpEdges';
import { filletPickFailure } from './filletPickFailure';
import type { FilletPickedEdgeRequest } from './filletPickedEdgeHighlight';

type Edge = Selection['edges'][number];
type Hit = Parameters<typeof prepareFilletPick>[2];
type Request = FilletPickedEdgeRequest | null;

/** Sentinel edge passed to `removeFilletEdge` to clear all picked fillet edges in one step (#782). */
export const CLEAR_ALL_FILLET_EDGES: Edge = Object.freeze({ body: -1, edge: -1 });

interface StudioFilletPicking {
  doc: StudioDoc;
  evaluated: StudioDoc;
  context: Ctx;
  sourceIsCurrent(): boolean;
  ownsEvaluatedSource(): boolean;
  shownBodies(): readonly BodyResult[];
  current(): Active | null;
  retire(): void;
  clearApply(): void;
  set(active: Active | null): void;
  select(selection: Selection): void;
  notice(error: FriendlyError): void;
  setRequest(request: Request | ((current: Request) => Request)): void;
}

export function createStudioFilletPicking(options: StudioFilletPicking) {
  const transition = {
    current: options.current, context: () => options.context, retire: options.retire,
    clearApply: options.clearApply, set: options.set, select: options.select,
  };
  const commandIsCurrent = (owner: Active | null) =>
    options.sourceIsCurrent() && owner?.ctx.doc === options.context.doc;
  const retireCommand = () => {
    options.retire();
    options.clearApply();
    options.set(null);
  };

  return {
    changeFillet(type: FilletType, mode?: RadiusMode) {
      if (!commandIsCurrent(options.current())) {
        retireCommand();
        return;
      }
      replaceFillet(transition, type, mode);
    },
    pickFillet(hit: Hit & { sourceResolved?: boolean }, additive: boolean) {
      const current = options.current();
      if (!current || (!current.fillet && current.cmd.id !== 'chamfer')) return false;
      if (!commandIsCurrent(current)) {
        retireCommand();
        return true;
      }
      const shown = hit.sourceResolved ? current.ctx.bodies : options.shownBodies();
      const selection = prepareFilletPick(current, shown, hit, additive, options.clearApply);
      if (selection) replaceFilletSelection(transition, selection);
      else if (hit.face || hit.edge || hit.instance) options.notice(filletPickFailure(current));
      return true;
    },
    removeFilletEdge(owner: Active, edge: Edge) {
      if (owner !== options.current() || owner.fillet?.type !== 'edge' || !commandIsCurrent(owner)) return;
      if (edge.body < 0 || edge.edge < 0) {
        if (owner.ctx.selection.edges.length === 0) return;
        replaceFilletSelection(transition, { faces: [], edges: [], bodies: [] });
        return;
      }
      const next = pickedFilletSelection(owner, { face: null, edge }, true);
      if (!next || next.edges.length !== owner.ctx.selection.edges.length - 1) return;
      replaceFilletSelection(transition, next);
    },
    selectAllBodyEdges(owner: Active) {
      if (owner !== options.current() || !commandIsCurrent(owner)) return;
      if (owner.fillet?.type !== 'edge' && owner.cmd.id !== 'chamfer') return;
      const bodyIndex = resolveActiveTargetBodyIndex(owner.ctx.bodies, owner.ctx.selection);
      if (bodyIndex === null) return;
      const body = owner.ctx.bodies[bodyIndex];
      const edges = collectSharpBodyEdges(body, bodyIndex);
      if (!edges.length) return;
      const nextSelection: Selection = { faces: [], edges: [...edges], bodies: [] };
      const nextValues = { ...owner.values };
      if (owner.fillet?.type === 'edge' && typeof nextValues.radius === 'number' && Number.isFinite(nextValues.radius)) {
        nextValues.radius = computeSafeBodyEdgeRadius(body, edges, nextValues.radius);
      } else if (owner.cmd.id === 'chamfer' && typeof nextValues.distance === 'number' && Number.isFinite(nextValues.distance)) {
        nextValues.distance = computeSafeBodyEdgeRadius(body, edges, nextValues.distance);
      }
      const nextActive: Active = {
        ...owner,
        ctx: { ...options.context, selection: nextSelection },
        values: nextValues,
        preview: 'busy',
        error: undefined,
      };
      options.retire();
      options.clearApply();
      options.select(nextSelection);
      options.set(nextActive);
    },
    toggleTangentPropagation(owner: Active, enabled: boolean) {
      if (owner !== options.current() || !commandIsCurrent(owner)) return;
      if (owner.fillet?.type !== 'edge' && owner.cmd.id !== 'chamfer') return;
      options.set({ ...owner, tangentPropagation: enabled });
    },
    locateFilletEdge(owner: Active, edge: Edge | null) {
      if (!edge) {
        options.setRequest(request => request?.owner.cmd === owner.cmd && request.owner.ctx === owner.ctx ? null : request);
        return;
      }
      if (owner !== options.current() || !options.sourceIsCurrent() || !options.ownsEvaluatedSource()) return;
      options.setRequest({ owner, doc: options.doc, evaluated: options.evaluated, edge });
    },
  };
}
