import { activeMatesOnly } from './mateSuppression';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { alignMove, gizmoAxes, movedInstance, previewMatrix, turnedInstance, type InstanceDrag } from '@barocss/cad-model/assembly';
import { BASE, projectInstanceOnPathOrSlot, solveAssembly, solveMechanicalLinkDrag, type FaceTable, type Freedom, type FreedomAxes, type Mate } from '@barocss/cad-model/assembly';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { TransformGizmo } from '../viewport/gizmo';
import type { ContactStopController } from '../viewport/useContactStopController';
import { resolveInstanceDragContactScope } from './contactSetsDrag';
import { resolveDirectInstanceDragTarget, type DirectInstanceDragTarget } from './directInstanceDrag';

type Gesture = { owner: string; pointerId: number };
type Preview = { id: string; key: string; drag: InstanceDrag; coupledTransforms?: ReadonlyMap<string, Float64Array> | null } & (
  { settling: false; gesture: Gesture } | { settling: true; documentSession: object; accepted: PartInstance }
);

interface Options {
  doc: StudioDoc;
  selectedId: string | undefined | null;
  enabled: boolean;
  bodies: readonly BodyResult[];
  instanceBodies: ReadonlyMap<string, { key: string; bodies: readonly BodyResult[] }>;
  freedom: Readonly<Record<string, Freedom>>;
  freedomAxes?: Readonly<Record<string, FreedomAxes>>;
  tableFor?: (part: string) => FaceTable | undefined;
  documentSession: object;
  open: object;
  sourceCurrent(): boolean;
  commit(instances: PartInstance[]): boolean;
  commitAssembly?: (instances: PartInstance[], mates: Mate[]) => boolean;
  onSelectInstance?: (id: string) => void;
  contactStop?: ContactStopController;
}

let instanceGizmoSession = 0;

/**
 * Anchors an assembly instance gizmo to the union bounding-box center of its evaluated bodies,
 * falling back to the instance's placement position if no finite mesh bounds are available.
 */
export function resolveInstanceGizmoOrigin(
  bodies: readonly BodyResult[],
  fallbackPosition: readonly [number, number, number],
  delta: readonly [number, number, number] = [0, 0, 0],
): Vec3 {
  const validBounds = bodies
    .map(body => body.mesh.bounds)
    .filter(box =>
      Number.isFinite(box.min[0]) && Number.isFinite(box.min[1]) && Number.isFinite(box.min[2])
      && Number.isFinite(box.max[0]) && Number.isFinite(box.max[1]) && Number.isFinite(box.max[2]),
    );
  const dx = Number.isFinite(delta[0]) ? delta[0] : 0;
  const dy = Number.isFinite(delta[1]) ? delta[1] : 0;
  const dz = Number.isFinite(delta[2]) ? delta[2] : 0;
  if (validBounds.length === 0) {
    const fx = Number.isFinite(fallbackPosition[0]) ? fallbackPosition[0] : 0;
    const fy = Number.isFinite(fallbackPosition[1]) ? fallbackPosition[1] : 0;
    const fz = Number.isFinite(fallbackPosition[2]) ? fallbackPosition[2] : 0;
    return [fx + dx, fy + dy, fz + dz];
  }
  const minX = Math.min(...validBounds.map(box => box.min[0]));
  const minY = Math.min(...validBounds.map(box => box.min[1]));
  const minZ = Math.min(...validBounds.map(box => box.min[2]));
  const maxX = Math.max(...validBounds.map(box => box.max[0]));
  const maxY = Math.max(...validBounds.map(box => box.max[1]));
  const maxZ = Math.max(...validBounds.map(box => box.max[2]));
  return [(minX + maxX) / 2 + dx, (minY + maxY) / 2 + dy, (minZ + maxZ) / 2 + dz];
}

// Preview a selected occurrence in world axes (or smoothly along its Path/Slot mate). A release commits through the normal assembly edit.
export function useInstanceGizmo({
  doc, selectedId, enabled, bodies, instanceBodies, freedom, freedomAxes, tableFor, documentSession, open, sourceCurrent, commit, commitAssembly, onSelectInstance, contactStop,
}: Options) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const gestureNow = useRef<Gesture | null>(null);

  const selected = enabled && selectedId ? doc.instances?.find(instance => instance.id === selectedId) : undefined;
  // A generated occurrence follows its pattern seed.
  const axes = selected && !selected.pattern ? gizmoAxes(selected, freedom[selected.id], freedomAxes?.[selected.id]) : null;
  const entry = selected && instanceBodies.get(selected.id);
  const key = entry?.bodies.length ? entry.key : undefined;
  const canMove = !!axes?.move.length;
  const canTurn = !!axes?.turn.length;
  const owner = useMemo(() => selected && key !== undefined && (canMove || canTurn)
    ? `instance-placement:${++instanceGizmoSession}` : null,
  [doc, selected, key, canMove, canTurn, documentSession, open]);
  const ownerNow = useRef<string | null>(null);

  const instDrag = preview && (preview.settling
    ? preview.documentSession === documentSession && doc.instances?.includes(preview.accepted) && instanceBodies.get(preview.id)?.key === preview.key
    : preview.gesture.owner === owner || preview.gesture.owner.startsWith('direct-instance:')) ? preview : null;

  useLayoutEffect(() => {
    ownerNow.current = owner;
    if (gestureNow.current?.owner !== owner) gestureNow.current = null;
    return () => { ownerNow.current = null; };
  }, [owner]);

  useEffect(() => {
    if (preview && !instDrag) {
      setPreview(current => current === preview ? null : current);
      return;
    }
    if (!instDrag?.settling) return;
    // The mates can put the part back without producing a different mesh key.
    const timer = setTimeout(() => setPreview(current => current === instDrag ? null : current), 3000);
    return () => clearTimeout(timer);
  }, [preview, instDrag]);

  const instancePreview = useMemo(() => instDrag
    ? { id: instDrag.id, matrix: previewMatrix(instDrag.drag) } : null, [instDrag]);

  const directInstanceDrag = useMemo(() => {
    if (!enabled || !(doc.instances?.length)) return null;
    const resolveTarget = (instanceId: string): DirectInstanceDragTarget | null => {
      const inst = doc.instances?.find(item => item.id === instanceId);
      const partEntry = instanceBodies.get(instanceId);
      if (!inst || !partEntry?.bodies.length) return null;
      const origin = resolveInstanceGizmoOrigin(partEntry.bodies, inst.position);
      return resolveDirectInstanceDragTarget(inst, origin, freedom[instanceId], freedomAxes?.[instanceId]);
    };
    return {
      resolveTarget,
      onStart: (instanceId: string, pointerId: number) => {
        if (!sourceCurrent()) return;
        const directOwner = `direct-instance:${instanceId}:${pointerId}`;
        gestureNow.current = { owner: directOwner, pointerId };
        contactStop?.clearFeedback();
        setPreview(null);
        if (selectedId !== instanceId) onSelectInstance?.(instanceId);
      },
      onCancel: (instanceId: string, pointerId: number) => {
        const directOwner = `direct-instance:${instanceId}:${pointerId}`;
        if (gestureNow.current?.owner === directOwner) {
          gestureNow.current = null;
          contactStop?.clearFeedback();
          setPreview(current => current && !current.settling && current.gesture.owner === directOwner ? null : current);
        }
      },
      onDrag: (instanceId: string, rawDrag: InstanceDrag, done: boolean, pointerId: number) => {
        const directOwner = `direct-instance:${instanceId}:${pointerId}`;
        const gesture = gestureNow.current;
        if (!gesture || gesture.owner !== directOwner || !sourceCurrent()) return;
        const inst = doc.instances?.find(item => item.id === instanceId);
        const partEntry = instanceBodies.get(instanceId);
        if (!inst || !partEntry?.bodies.length) return;
        let drag: InstanceDrag = rawDrag;
        if (drag.kind === 'move' && contactStop) {
          const contactScope = resolveInstanceDragContactScope({
            doc,
            movingInstanceId: inst.id,
            baseBodies: bodies,
            instanceBodies,
            toolbarSettings: contactStop.settings,
          });
          const clamped = contactStop.resolveMove({
            moving: partEntry.bodies,
            obstacles: contactScope.obstacles,
            startOffset: [0, 0, 0],
            targetOffset: drag.delta,
            settingsOverride: {
              enabled: contactScope.active,
              clearanceMm: contactScope.clearanceMm,
            },
            movingInstanceName: contactScope.movingInstanceName,
            hitInstanceNames: contactScope.bodyKeyToInstanceName,
            contactSetMode: contactScope.source === 'contact-sets' && contactScope.mode !== 'none'
              ? contactScope.mode
              : undefined,
          });
          drag = { kind: 'move', delta: clamped };
        }
        const placement = { id: inst.id, key: partEntry.key, drag };
        if (!done) {
          setPreview({ ...placement, settling: false, gesture });
          return;
        }
        gestureNow.current = null;
        contactStop?.clearFeedback();
        setPreview(null);
        if (drag.kind === 'move' ? drag.delta.every(v => v === 0) : drag.kind === 'turn' ? drag.degrees === 0 : false) return;
        const next = drag.kind === 'move'
          ? movedInstance(inst, drag.delta)
          : drag.kind === 'turn'
            ? turnedInstance(inst, drag.axis, drag.degrees, drag.centre)
            : { ...inst, position: drag.to.position, rotation: drag.to.rotation };
        if (commit((doc.instances ?? []).map(item => item.id === inst.id ? next : item))) {
          setPreview({ ...placement, settling: true, documentSession, accepted: next });
        }
      },
    };
  }, [enabled, doc, instanceBodies, freedom, freedomAxes, bodies, contactStop, selectedId, onSelectInstance, sourceCurrent, commit, documentSession]);

  if (!owner || !selected || !axes || !entry) return { instDrag, instancePreview, coupledTransforms: null, gizmo: null, directInstanceDrag };

  const bounds = entry.bodies.map(body => body.mesh.bounds);
  const min = [0, 1, 2].map(axis => Math.min(...bounds.map(box => box.min[axis])));
  const max = [0, 1, 2].map(axis => Math.max(...bounds.map(box => box.max[axis])));
  const centre = resolveInstanceGizmoOrigin(entry.bodies, selected.position);
  const delta: Vec3 = instDrag?.id === selected.id
    ? instDrag.drag.kind === 'move'
      ? instDrag.drag.delta
      : instDrag.drag.kind === 'pose'
        ? [instDrag.drag.to.position[0] - instDrag.drag.from.position[0], instDrag.drag.to.position[1] - instDrag.drag.from.position[1], instDrag.drag.to.position[2] - instDrag.drag.from.position[2]]
        : [0, 0, 0]
    : [0, 0, 0];

  const hostPart = (p: string) => p.split('/')[0];
  const pathSlotMates = activeMatesOnly(doc.mates).filter(m => (m.kind === 'path' || m.kind === 'slot') && hostPart(m.b.part) === selected.id);
  const solvePathSlotDrag = (candidate: PartInstance): { instances: PartInstance[]; mates: Mate[]; solved: PartInstance } | null => {
    if (!pathSlotMates.length || !tableFor) return null;
    const mates = doc.mates ?? [];
    const freeMates = activeMatesOnly(mates).map(m => pathSlotMates.includes(m)
      ? { ...m, pathDistance: undefined, pathRatio: undefined }
      : m);
    const list = (doc.instances ?? []).map(i => i.id === selected.id ? candidate : i);
    const r = solveAssembly(list, freeMates, tableFor);
    if (r.pending) return null;
    const solved = r.instances.find(i => i.id === selected.id);
    if (!solved) return null;
    const syncedMates = mates.map(m => {
      if (!pathSlotMates.includes(m)) return m;
      if (m.pathDistance === undefined && m.pathRatio === undefined) return m;
      const fa = tableFor(m.a.part)?.[m.a.face], fb = tableFor(m.b.part)?.[m.b.face];
      if (!fa || !fb) return m;
      const hostA = hostPart(m.a.part);
      const instA = hostA === BASE ? null : r.instances.find(i => i.id === hostA);
      const proj = projectInstanceOnPathOrSlot(solved, m, fa, fb, instA);
      if (!proj) return m;
      if (m.pathDistance !== undefined) return { ...m, pathDistance: Math.round(proj.s * 1000) / 1000 };
      return { ...m, pathRatio: Math.round(proj.u * 10000) / 10000 };
    });
    return { instances: r.instances, mates: syncedMates, solved };
  };

  const cancel = (gesture: Gesture) => {
    gestureNow.current = null;
    contactStop?.clearFeedback();
    setPreview(current => current && !current.settling && current.gesture === gesture ? null : current);
  };
  const held = (pointerId?: number) => {
    const gesture = gestureNow.current;
    if (!gesture || gesture.owner !== owner || (pointerId !== undefined && pointerId !== gesture.pointerId)) return null;
    if (ownerNow.current !== owner || !sourceCurrent()) {
      cancel(gesture);
      return null;
    }
    return gesture;
  };
  const place = (gesture: Gesture, drag: InstanceDrag, done: boolean) => {
    if (drag.kind === 'move' && pathSlotMates.length && tableFor) {
      const candidate = movedInstance(selected, drag.delta);
      const constrained = solvePathSlotDrag(candidate);
      if (constrained) {
        const poseDrag: InstanceDrag = {
          kind: 'pose',
          from: { position: [...selected.position] as Vec3, rotation: [...selected.rotation] as Vec3 },
          to: { position: [...constrained.solved.position] as Vec3, rotation: [...constrained.solved.rotation] as Vec3 },
        };
        if (!done) {
          setPreview({ id: selected.id, key: entry.key, drag: poseDrag, settling: false, gesture });
          return;
        }
        cancel(gesture);
        if (drag.delta.every(value => value === 0)) return;
        const ok = commitAssembly ? commitAssembly(constrained.instances, constrained.mates) : commit(constrained.instances);
        if (ok) {
          setPreview({ id: selected.id, key: entry.key, drag: poseDrag, settling: true, documentSession, accepted: constrained.solved });
        }
        return;
      }
    }
    const hasLinkMates = activeMatesOnly(doc.mates).some(
      m => (m.kind === 'gear' || m.kind === 'rack-pinion' || m.kind === 'screw')
        && (hostPart(m.a.part) === selected.id || hostPart(m.b.part) === selected.id),
    );
    if (hasLinkMates && tableFor && (drag.kind === 'move' || drag.kind === 'turn')) {
      const candidate = drag.kind === 'move' ? movedInstance(selected, drag.delta) : turnedInstance(selected, drag.axis, drag.degrees, drag.centre);
      const constrained = solveMechanicalLinkDrag({
        instances: doc.instances ?? [],
        mates: activeMatesOnly(doc.mates),
        draggedId: selected.id,
        candidatePose: { position: candidate.position, rotation: candidate.rotation },
        tables: tableFor,
      });
      if (constrained) {
        const solvedSel = constrained.instances.find(i => i.id === selected.id) ?? candidate;
        const poseDrag: InstanceDrag = {
          kind: 'pose',
          from: { position: [...selected.position] as Vec3, rotation: [...selected.rotation] as Vec3 },
          to: { position: [...solvedSel.position] as Vec3, rotation: [...solvedSel.rotation] as Vec3 },
        };
        const coupled = new Map<string, Float64Array>();
        for (const other of constrained.instances) {
          if (other.id === selected.id) continue;
          const orig = (doc.instances ?? []).find(i => i.id === other.id);
          if (!orig) continue;
          if (orig.position.some((v, k) => v !== other.position[k]) || orig.rotation.some((v, k) => v !== other.rotation[k])) {
            coupled.set(other.id, previewMatrix({
              kind: 'pose',
              from: { position: [...orig.position] as Vec3, rotation: [...orig.rotation] as Vec3 },
              to: { position: [...other.position] as Vec3, rotation: [...other.rotation] as Vec3 },
            }));
          }
        }
        const coupledTransforms = coupled.size ? coupled : null;
        if (!done) {
          setPreview({ id: selected.id, key: entry.key, drag: poseDrag, coupledTransforms, settling: false, gesture });
          return;
        }
        cancel(gesture);
        if (drag.kind === 'move' ? drag.delta.every(value => value === 0) : drag.degrees === 0) return;
        const ok = commitAssembly ? commitAssembly(constrained.instances, constrained.mates) : commit(constrained.instances);
        if (ok) {
          setPreview({ id: selected.id, key: entry.key, drag: poseDrag, coupledTransforms, settling: true, documentSession, accepted: solvedSel });
        }
        return;
      }
    }
    const placement = { id: selected.id, key: entry.key, drag };
    if (!done) {
      setPreview({ ...placement, settling: false, gesture });
      return;
    }
    cancel(gesture);
    if (drag.kind === 'move' ? drag.delta.every(value => value === 0) : drag.kind === 'turn' ? drag.degrees === 0 : false) return;
    const next = drag.kind === 'move' ? movedInstance(selected, drag.delta)
      : drag.kind === 'turn' ? turnedInstance(selected, drag.axis, drag.degrees, drag.centre)
        : { ...selected, position: drag.to.position, rotation: drag.to.rotation };
    if (commit((doc.instances ?? []).map(instance => instance.id === selected.id ? next : instance))) {
      setPreview({ ...placement, settling: true, documentSession, accepted: next });
    }
  };
  const gizmo: TransformGizmo = {
    sessionKey: owner,
    origin: resolveInstanceGizmoOrigin(entry.bodies, selected.position, delta),
    move: axes.move,
    turn: axes.turn,
    onStart: pointerId => {
      if (ownerNow.current !== owner || !sourceCurrent()) return;
      gestureNow.current = { owner, pointerId };
      contactStop?.clearFeedback();
      setPreview(null);
    },
    onCancel: pointerId => {
      const gesture = gestureNow.current;
      if (gesture?.owner === owner && gesture.pointerId === pointerId) cancel(gesture);
    },
    onMove: (raw, done, pointerId) => {
      const gesture = held(pointerId);
      if (!gesture) return;
      const otherBodies = [
        ...bodies,
        ...[...instanceBodies].filter(([id]) => id !== selected.id).flatMap(([, part]) => part.bodies),
      ];
      const others = otherBodies.map(body => body.mesh.bounds);
      const tolerance = Math.max(1, Math.max(...max.map((value, axis) => value - min[axis])) * 0.02);
      const aligned = alignMove({ min, max }, others, raw, raw.map(value => value !== 0), tolerance).move;
      let delta = aligned;
      if (contactStop) {
        const contactScope = resolveInstanceDragContactScope({
          doc,
          movingInstanceId: selected.id,
          baseBodies: bodies,
          instanceBodies,
          toolbarSettings: contactStop.settings,
        });
        delta = contactStop.resolveMove({
          moving: entry.bodies,
          obstacles: contactScope.obstacles,
          startOffset: [0, 0, 0],
          targetOffset: aligned,
          settingsOverride: {
            enabled: contactScope.active,
            clearanceMm: contactScope.clearanceMm,
          },
          movingInstanceName: contactScope.movingInstanceName,
          hitInstanceNames: contactScope.bodyKeyToInstanceName,
          contactSetMode: contactScope.source === 'contact-sets' && contactScope.mode !== 'none'
            ? contactScope.mode
            : undefined,
        });
      }
      place(gesture, { kind: 'move', delta }, done);
      return delta;
    },
    onTurn: (axis, degrees, done) => {
      const gesture = held();
      if (!gesture) return;
      place(gesture, { kind: 'turn', axis, degrees, centre }, done);
    },
  };
  return { instDrag, instancePreview, coupledTransforms: instDrag?.coupledTransforms ?? null, gizmo, directInstanceDrag };
}
