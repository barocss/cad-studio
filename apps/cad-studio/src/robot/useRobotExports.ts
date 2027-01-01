import { looksDocOf } from '@barocss/cad-model/assembly';
import { withCutNodes } from '@barocss/cad-model/assembly';
import { useCallback, useMemo, useState } from 'react';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { activeMatesOnly } from '../assembly/mateSuppression';
import { BASE } from '@barocss/cad-model/assembly';
import { jointTreeOf } from '@barocss/cad-model/robot';
import { treeInertia } from '@barocss/cad-model/robot';
import { linkMasses } from '@barocss/cad-model/robot';
import type { MjcfClosure, RobotCollisionMode } from '@barocss/cad-model/robot';
import { sourceBytes, sourceRecord } from '@barocss/cad-model/team/source';
import type { Assembly } from '../assembly/useAssembly';
import { instanceEvaluationCurrent, type InstanceEvaluationSource } from '../viewport/instanceEvaluation';
import { downloadBytes } from '../ui/files';
import { localizeMotionRefusalMessage } from '../ui/JointsPanel';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

/** Localizes common robot export refusal/note strings emitted by the kernel (#1484, #1705). */
export function localizeRobotExportMessage(raw: string, locale: StudioLocale = loadStudioLocale()): string {
  const trimmed = raw.trim();
  const massless = /^(.+?):\s*no body with a volume:\s*massless\.?$/i.exec(trimmed);
  if (massless) {
    return studioT(locale, 'robot.export.refusal.massless', { link: massless[1]! });
  }
  const effortVel = /^(.+?):\s*no effort or velocity rating yet\s*\(export needs both\)\.?$/i.exec(trimmed);
  if (effortVel) {
    return studioT(locale, 'robot.export.note.effortVelocityDefault', { joint: effortVel[1]! });
  }
  const prismaticLim = /^(.+?):\s*a prismatic joint needs lower and upper limits for export\.?$/i.exec(trimmed);
  if (prismaticLim) {
    return studioT(locale, 'robot.export.note.prismaticLimits', { joint: prismaticLim[1]! });
  }
  const alumAssumed = /^(.+?):\s*a body without a material,\s*alumini?um assumed for its mass\.?$/i.exec(trimmed);
  if (alumAssumed) {
    return studioT(locale, 'robot.export.note.aluminiumAssumed', { link: alumAssumed[1]! });
  }
  if (/UsdPhysics has no attribute for a gear coupling/i.test(trimmed)) {
    return studioT(locale, 'robot.export.note.usdPhysicsCustom');
  }
  return trimmed;
}

export interface RobotModelContext {
  doc: StudioDoc;
  bodies: BodyResult[];
  instanceBodies: ReadonlyMap<string, { inst: PartInstance; sourceKey: string; bodies: BodyResult[] }>;
  instanceSources: ReadonlyMap<string, InstanceEvaluationSource>;
  fresh: boolean;
  busy: boolean;
  massReady: boolean;
}

export interface RobotExportOptions {
  model: RobotModelContext;
  assembly: Pick<Assembly, 'problems' | 'tables'>;
  fileName: string;
  onNotice(notice: FriendlyError): void;
}

/**
 * When the base part has no solid geometry (or is not referenced by any assembly mate)
 * and no explicit `doc.robot.base` is set, auto-bind the kinematic base link to the first
 * `grounded` mated instance (falling back to grounded / visible / first instance)
 * so Assembly Joints & Static Gravity Analysis do not falsely treat an empty/unmated
 * root Part Studio as a disconnected base link (#1333, #1526).
 */
export function resolveEffectiveRobotDoc(doc: StudioDoc, bodies: readonly BodyResult[]): StudioDoc {
  if (!doc.instances?.length) return doc;
  const currentBase = doc.robot?.base;
  if (currentBase && doc.instances.some(i => i.id === currentBase)) return doc;
  const activeMates = activeMatesOnly(doc.mates);
  const baseUsedInMates = activeMates.some(m => m.a.part === BASE || m.b.part === BASE);
  if (bodies.length > 0 && (baseUsedInMates || !activeMates.length)) return doc;
  const matedIds = new Set<string>();
  for (const m of activeMates) {
    if (m.a.part !== BASE) matedIds.add(m.a.part);
    if (m.b.part !== BASE) matedIds.add(m.b.part);
  }
  const preferred = doc.instances.find(i => i.grounded && !i.hidden && matedIds.has(i.id))
    ?? doc.instances.find(i => i.grounded && !i.hidden)
    ?? doc.instances.find(i => i.grounded)
    ?? doc.instances.find(i => !i.hidden && matedIds.has(i.id))
    ?? doc.instances.find(i => !i.hidden)
    ?? doc.instances[0];
  if (!preferred) return doc;
  return { ...doc, robot: { version: 1 as const, ...doc.robot, base: preferred.id } };
}

/** Robot calculations and file exports of the solved, currently evaluated assembly. */
export function useRobotExports({ model, assembly, fileName, onNotice }: RobotExportOptions) {
  const [collisionMode, setCollisionMode] = useState<RobotCollisionMode>('convex_hull');
  const { doc, bodies, instanceBodies, instanceSources, fresh, busy, massReady } = model;
  const effectiveRobotDoc = useMemo(() => resolveEffectiveRobotDoc(doc, bodies), [doc, bodies]);
  // The assembly as a robot (RM1): its joint tree from the solved instances, the faces read, the parts' gears.
  const jointTree = useMemo(() => {
    const activeMates = activeMatesOnly(effectiveRobotDoc.mates);
    if (!activeMates.length || !effectiveRobotDoc.instances?.length) return null;
    const solverDoc = activeMates.length === effectiveRobotDoc.mates?.length
      ? effectiveRobotDoc
      : { ...effectiveRobotDoc, mates: activeMates };
    return jointTreeOf(solverDoc, { instances: effectiveRobotDoc.instances, problems: assembly.problems }, p => assembly.tables.get(p),
      p => (p === BASE ? bodies : instanceBodies.get(p)?.bodies ?? []).flatMap(b => (b.gear ? [b.gear] : [])));
  }, [effectiveRobotDoc, assembly.problems, assembly.tables, bodies, instanceBodies]);
  // (Every placed part evaluated with its bodies: until then the robot's masses, exports and sweeps wait, RM6 — a part
  // not yet evaluated is not massless.)
  const robotReady = fresh && !busy && massReady && (doc.instances ?? []).every(i => instanceEvaluationCurrent(instanceBodies.get(i.id), i, instanceSources.get(i.id)));
  // Each link's mass properties (RM3): the bodies as placed (world), so each part's placement is the identity here.
  const linkInertias = useMemo(() => !jointTree || !robotReady ? undefined : treeInertia(jointTree, p => {
    if (p === BASE) return { doc, bodies, position: [0, 0, 0], rotation: [0, 0, 0] };
    const i = doc.instances?.find(x => x.id === p), b = instanceBodies.get(p);
    return i && b
      ? {
          doc: withCutNodes(looksDocOf(i), i, doc),
          bodies: b.bodies,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          ...(i.physicalOverride ? { physicalOverride: i.physicalOverride } : {}),
        }
      : null;
  }), [jointTree, doc, bodies, instanceBodies, robotReady]);
  // What each joint holds against gravity at the pose shown (RD1): the masses as placed (world), identity placements.
  const jointMasses = useMemo(() => !jointTree || !robotReady ? null : linkMasses(jointTree, p => {
    if (p === BASE) return { doc, bodies, position: [0, 0, 0], rotation: [0, 0, 0] };
    const i = doc.instances?.find(x => x.id === p), b = instanceBodies.get(p);
    return i && b
      ? {
          doc: withCutNodes(looksDocOf(i), i, doc),
          bodies: b.bodies,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          ...(i.physicalOverride ? { physicalOverride: i.physicalOverride } : {}),
        }
      : null;
  }), [jointTree, robotReady, doc, bodies, instanceBodies]);
  const reportMotionError = useCallback((error: unknown) => {
    const locale = loadStudioLocale();
    const raw = error instanceof Error ? error.message : String(error);
    const linkNameOf = (id: string) =>
      id === BASE
        ? studioT(locale, 'jointsPanel.basePart')
        : (doc.instances?.find(x => x.id === id)?.name
          ?? jointTree?.links.find(l => l.id === id)?.name
          ?? id);
    const hint = jointTree
      ? localizeMotionRefusalMessage(
          raw,
          jointTree,
          linkNameOf,
          (k, v) => studioT(locale, k as Parameters<typeof studioT>[1], v as never),
        )
      : raw;
    onNotice({ title: studioT(locale, 'robot.motion.refusedTitle'), hint, detail: '' });
  }, [doc.instances, jointTree, onNotice]);
  /** A robot part for the exports (RM4–RM9c): the bodies as placed, so each part's placement is the identity here. */
  const robotPartOf = (p: string) => {
    if (p === BASE) return { doc, bodies, position: [0, 0, 0], rotation: [0, 0, 0] };
    const i = doc.instances?.find(x => x.id === p), b = instanceBodies.get(p);
    return i && b
      ? {
          doc: withCutNodes(looksDocOf(i), i, doc),
          bodies: b.bodies,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          ...(i.physicalOverride ? { physicalOverride: i.physicalOverride } : {}),
        }
      : null;
  };
  const exportUrdfFile = () => {
    if (!jointTree) return;
    const locale = loadStudioLocale();
    void Promise.all([
      import('@barocss/cad-model/robot/urdf'),
      import('@barocss/cad-model/io/zip'),
    ]).then(([{ exportUrdf }, { writeZip }]) => {
      const r = exportUrdf(jointTree, robotPartOf, fileName, { collisionMode });
      if (!r.ok) {
        onNotice({
          title: studioT(locale, 'robot.export.urdfRefused'),
          hint: r.refusals.map(x => localizeRobotExportMessage(x.message, locale)).join(' '),
          detail: r.refusals.map(x => x.code).join(', '),
        });
        return;
      }
      void writeZip([{ name: 'robot.urdf', data: new TextEncoder().encode(r.urdf), deflate: true }, ...r.files.map(f => ({ name: f.path, data: f.data, deflate: true })), { name: 'robot.source.json', data: sourceBytes(sourceRecord(doc, ['robot.urdf', ...r.files.map(f => f.path)], { robot: true })), deflate: true }]).then(z => downloadBytes(z, `${fileName}-urdf.zip`, 'application/zip'));
      if (r.notes.length) {
        onNotice({
          title: studioT(locale, 'robot.export.urdfWritten'),
          hint: r.notes.map(n => localizeRobotExportMessage(n, locale)).join(' '),
          detail: '',
        });
      }
    });
  };
  const exportMjcfFile = () => {
    if (!jointTree) return;
    const locale = loadStudioLocale();
    void Promise.all([
      import('@barocss/cad-model/robot/mjcf'),
      import('@barocss/cad-model/io/zip'),
    ]).then(([{ exportMjcf }, { writeZip }]) => {
      const r = exportMjcf(jointTree, robotPartOf, fileName, [], { collisionMode });
      if (!r.ok) {
        onNotice({
          title: studioT(locale, 'robot.export.mjcfRefused'),
          hint: r.refusals.map(x => localizeRobotExportMessage(x.message, locale)).join(' '),
          detail: r.refusals.map(x => x.code).join(', '),
        });
        return;
      }
      void writeZip([{ name: 'robot.xml', data: new TextEncoder().encode(r.xml), deflate: true }, ...r.files.map(f => ({ name: f.path, data: f.data, deflate: true })), { name: 'robot.source.json', data: sourceBytes(sourceRecord(doc, ['robot.xml', ...r.files.map(f => f.path)], { robot: true })), deflate: true }]).then(z => downloadBytes(z, `${fileName}-mjcf.zip`, 'application/zip'));
      onNotice({
        title: studioT(locale, 'robot.export.mjcfWritten'),
        hint: r.notes.length
          ? r.notes.map(n => localizeRobotExportMessage(n, locale)).join(' ')
          : studioT(locale, 'robot.export.mjcfWrittenHint', { file: `${fileName}-mjcf.zip` }),
        detail: '',
      });
    });
  };
  const exportSdfFile = () => {
    if (!jointTree) return;
    const locale = loadStudioLocale();
    void Promise.all([
      import('@barocss/cad-model/robot/sdf'),
      import('@barocss/cad-model/robot/loop'),
      import('@barocss/cad-model/io/zip'),
    ]).then(([{ exportSdf }, { closureOfDoc }, { writeZip }]) => {
      const closures: MjcfClosure[] = [];
      for (const l of jointTree.loops) { try { closures.push(closureOfDoc(doc, jointTree, l)); } catch { /* not planar: noted */ } }
      const r = exportSdf(jointTree, robotPartOf, fileName, closures, { collisionMode });
      if (!r.ok) {
        onNotice({
          title: studioT(locale, 'robot.export.sdfRefused'),
          hint: r.refusals.map(x => localizeRobotExportMessage(x.message, locale)).join(' '),
          detail: r.refusals.map(x => x.code).join(', '),
        });
        return;
      }
      void writeZip([{ name: 'robot.sdf', data: new TextEncoder().encode(r.sdf), deflate: true }, ...r.files.map(f => ({ name: f.path, data: f.data, deflate: true })), { name: 'robot.source.json', data: sourceBytes(sourceRecord(doc, ['robot.sdf', ...r.files.map(f => f.path)], { robot: true })), deflate: true }]).then(z => downloadBytes(z, `${fileName}-sdf.zip`, 'application/zip'));
      if (r.notes.length) {
        onNotice({
          title: studioT(locale, 'robot.export.sdfWritten'),
          hint: r.notes.map(n => localizeRobotExportMessage(n, locale)).join(' '),
          detail: '',
        });
      }
    });
  };
  const exportUsdFile = () => {
    if (!jointTree) return;
    const locale = loadStudioLocale();
    void Promise.all([
      import('@barocss/cad-model/robot/usd'),
      import('@barocss/cad-model/robot/loop'),
    ]).then(([{ exportUsd }, { closureOfDoc }]) => {
      const closures: MjcfClosure[] = [];
      for (const l of jointTree.loops) { try { closures.push(closureOfDoc(doc, jointTree, l)); } catch { /* not planar: noted */ } }
      const r = exportUsd(jointTree, robotPartOf, fileName, closures, { collisionMode });
      if (!r.ok) {
        onNotice({
          title: studioT(locale, 'robot.export.usdRefused'),
          hint: r.refusals.map(x => localizeRobotExportMessage(x.message, locale)).join(' '),
          detail: r.refusals.map(x => x.code).join(', '),
        });
        return;
      }
      downloadBytes(new TextEncoder().encode(r.usda), `${fileName}.usda`, 'model/vnd.usda');
      downloadBytes(sourceBytes(sourceRecord(doc, [`${fileName}.usda`], { robot: true })), `${fileName}.source.json`, 'application/json');
      if (r.notes.length) {
        onNotice({
          title: studioT(locale, 'robot.export.usdWritten'),
          hint: r.notes.map(n => localizeRobotExportMessage(n, locale)).join(' '),
          detail: '',
        });
      }
    });
  };
  return { model, effectiveRobotDoc, fileName, onNotice, jointTree, robotReady, linkInertias, jointMasses,
    collisionMode, setCollisionMode,
    reportMotionError, exportUrdfFile, exportMjcfFile, exportSdfFile, exportUsdFile };
}

export type RobotExportController = ReturnType<typeof useRobotExports>;
