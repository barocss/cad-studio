import { InstanceRevisionNotes } from './InstanceRevisionNotes';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { InstanceBriefNotes } from './InstanceBriefNotes';
import { checkPartDelete } from '@barocss/cad-model/frames/skeleton';
import { firstProblem } from '@barocss/cad-model/engine/refusal';
import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { StudioDoc, PartInstance, ModelNode } from '@barocss/cad-model/engine/doc';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { Mate } from '@barocss/cad-model/assembly/mates';
import { nextInstanceId } from '@barocss/cad-model/assembly/takenIds';
import { readStudioFile } from '@barocss/cad-model/engine/container';
import { acceptRevision, dismissRevision, makeIndependent, offerRevision, sharing } from '@barocss/cad-model/assembly/definitions';
import { addInstancePattern, deleteInstancePattern, editInstancePattern, patternDeleteRefusal, skipOccurrence } from '@barocss/cad-model/assembly/patterns';
import { heldLooksForInstance, heldLooks, resetInstanceLook, setInstanceLook } from '@barocss/cad-model/assembly/looks';
import { setInstanceJoints } from '@barocss/cad-model/assembly/flexible';
import { instanceRigidity, setInstanceRigidity } from '@barocss/cad-model/assembly';
import type { Assembly } from '../assembly/useAssembly';
import type { LiveInstanceDrag } from '../assembly/liveInstanceDrag';
import type { BearingEditSession } from '../app/bearingEdit';
import type { StudioNotice } from '../app/studioNotice';
import { instanceLookRows } from '../state/useInstanceLooks';
import { InstancePanel } from './InstancePanel';
import { InstancePatternControls } from './InstancePattern';
import { InstanceLooksControls } from './InstanceLooks';
import { massGToKg } from '@barocss/cad-model/app';
import { summarizeGroupMass } from './massSummary';

const DEFAULT_BODY_DENSITY_G_CM3 = 2.7; // Aluminium 6061 default matching SelectionInspector
const DEG_TO_RAD = Math.PI / 180;

/**
 * Invert an instance's world placement (`world = Rz(rz)·Ry(ry)·Rx(rx)·local + position`)
 * so world-placed body centroids map back to local part coordinates (`centerOfMassLocal`).
 */
export function worldToInstanceLocal(
  world: readonly [number, number, number],
  position: readonly [number, number, number],
  rotation: readonly [number, number, number],
): [number, number, number] {
  let x = world[0] - position[0];
  let y = world[1] - position[1];
  let z = world[2] - position[2];
  const rz = -rotation[2] * DEG_TO_RAD;
  if (rz !== 0) {
    const c = Math.cos(rz), s = Math.sin(rz);
    [x, y] = [c * x - s * y, s * x + c * y];
  }
  const ry = -rotation[1] * DEG_TO_RAD;
  if (ry !== 0) {
    const c = Math.cos(ry), s = Math.sin(ry);
    [x, z] = [c * x + s * z, -s * x + c * z];
  }
  const rx = -rotation[0] * DEG_TO_RAD;
  if (rx !== 0) {
    const c = Math.cos(rx), s = Math.sin(rx);
    [y, z] = [c * y - s * z, s * y + c * z];
  }
  const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : Math.round(v * 1e6) / 1e6);
  return [clean(x), clean(y), clean(z)];
}
import { InstanceJointsControls } from './InstanceJoints';
import { CotsPhysicalOverrideControls } from './CotsPhysicalOverrideControls';
import { NodeEditor } from './NodeEditor';
import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';

interface Props {
  model: { doc: StudioDoc; selectedId: string; entry: { bodies: BodyResult[] } | undefined; liveDrag?: LiveInstanceDrag | null };
  bearing: { selected: { session: BearingEditSession | null; error: string | null } | null;
    blocked: boolean; pending: boolean; close(): void; apply(session: BearingEditSession, nodes: ModelNode[]): Promise<void> };
  assembly: Pick<Assembly, 'ground' | 'without'>;
  changes: {
    commitInstances(next: PartInstance[], select?: string[]): boolean;
    commitParts(next: Pick<StudioDoc, 'instances' | 'pendingParts'>): boolean;
    commitAssembly(instances: PartInstance[], mates: Mate[]): boolean;
    patternEdit(run: () => { doc: StudioDoc }, refused?: string, inline?: boolean): string | undefined;
    startInPlace(id: string): void; clearSelection(): void;
  };
  onNotice: Dispatch<SetStateAction<StudioNotice | null>>;
}
/** Composes placed-part controls. App retains selection and all accepted-document/undo ownership. */
export function InstanceInspector({ model, bearing, assembly, changes, onNotice: setToast }: Props) {
  const t = useStudioT();
  const { doc, selectedId, entry, liveDrag } = model;
  const { selected: selectedBearingEdit, blocked: bearingBlocked, pending: instanceEditPending,
    close: closeBearing, apply: applyInstanceBearing } = bearing;
  const { commitInstances, commitParts, commitAssembly, patternEdit, startInPlace, clearSelection } = changes;
  // A file chooser request belongs to this accepted document and selected inspector. A newer file
  // choice (including one that fails), selection change or unmount retires its delayed result.
  const revisionBlocked = !!selectedBearingEdit || bearingBlocked || instanceEditPending;
  const revisionRead = useRef(0), revisionOwner = useRef({ doc, selectedId, blocked: revisionBlocked });
  revisionOwner.current = { doc, selectedId, blocked: revisionBlocked };
  useLayoutEffect(() => { revisionRead.current++; return () => { revisionRead.current++; }; }, [doc, selectedId, revisionBlocked]);
  const inst = doc.instances?.find(i => i.id === selectedId);
  if (!inst) return null;
  const list = doc.instances!;
  if (selectedBearingEdit) {
    if (bearingBlocked) return null;
    const session = selectedBearingEdit.session;
    return <aside className="card props" aria-label="Part bearing properties">
      <div className="card-title">{inst.name} <ToolIconButton size="tiny" aria-label="Back to part properties" onClick={() => closeBearing()}><Icon name="arrow_back" small /></ToolIconButton></div>
      {session ? <NodeEditor key={`${session.owner}:${session.index}`} nodes={session.view.nodes} parameters={session.view.parameters} index={session.index}
        bearingAssembly={{ root: doc, owner: session.owner }} pending={instanceEditPending}
        onRefuse={hint => setToast({ title: studioT(loadStudioLocale(), 'toast.bearingNotChanged'), hint, detail: '' })}
        onApply={nodes => void applyInstanceBearing(session, nodes)} onClose={() => closeBearing()} />
        : <div className="empty warn" role="alert">{selectedBearingEdit.error}</div>}
    </aside>;
  }
  return <InstancePanel inst={inst} bodies={entry?.bodies} liveDrag={liveDrag}
    revisionNotes={<InstanceRevisionNotes doc={doc} id={inst.id} />}
    notes={<InstanceBriefNotes doc={doc} id={inst.id} blocked={bearingBlocked || instanceEditPending} commit={commitParts} onError={hint => setToast({ title: studioT(loadStudioLocale(), 'toast.notesNotChanged'), hint, detail: '' })} />}
    onChange={next => commitInstances(list.map(i => i.id === inst.id ? next : i))}
    onDuplicate={() => { const newId = nextInstanceId(doc, 'inst');
      // (A copy of an occurrence is a free part: not the pattern's, not fixed by it.)
      const copy: PartInstance = inst.pattern ? { ...inst, pattern: undefined, grounded: undefined } : inst;
      commitInstances([...list, { ...copy, id: newId, name: `${inst.name} copy`, position: [inst.position[0] + 20, inst.position[1] + 20, inst.position[2]] }], [newId]); }}
    onGround={on => { const why = assembly.ground(inst.id, on); if (why) setToast({ title: studioT(loadStudioLocale(), 'toast.cannotGroundPart'), hint: why, detail: '' }); }}
    shared={inst.part ? sharing(doc, inst.part.id).length : 0} pending={inst.part ? doc.pendingParts?.[inst.part.id] : undefined}
    onEditPart={() => startInPlace(inst.id)} onIndependent={() => commitParts(makeIndependent(doc, inst.id))}
    pattern={<InstancePatternControls key={inst.id} inst={inst} pattern={doc.instancePatterns?.find(p => p.seed === inst.id)} occurrenceOf={inst.pattern ? doc.instancePatterns?.find(p => p.id === inst.pattern!.id) : undefined}
      onAdd={o => patternEdit(() => addInstancePattern(doc, o), studioT(loadStudioLocale(), 'toast.patternNotChanged'), true)} onEdit={o => patternEdit(() => editInstancePattern(doc, o), studioT(loadStudioLocale(), 'toast.patternNotChanged'), true)}
      onDelete={id => patternEdit(() => deleteInstancePattern(doc, id))} onSkip={() => { patternEdit(() => skipOccurrence(doc, inst.id)); clearSelection(); }} />}
    looks={<InstanceLooksControls occurrence={inst.id} rows={instanceLookRows(inst, entry, doc)} readOnly={!!inst.pattern}
      held={heldLooksForInstance(doc, inst.id)}
      onSet={(key, patch) => patternEdit(() => setInstanceLook(doc, { part: inst.id, body: key, patch }), studioT(loadStudioLocale(), 'toast.lookNotChanged'))}
      onReset={(key, field) => patternEdit(() => resetInstanceLook(doc, { part: inst.id, body: key, field }), studioT(loadStudioLocale(), 'toast.lookNotChanged'))} />}
    rigidity={inst.doc.instances?.length ? (() => {
      const mode = instanceRigidity(inst);
      return (
        <div className="flex flex-col gap-1 rounded-md border border-border p-2" role="group" aria-label={t('instanceInspector.occurrenceModeAria')}>
          <div className="card-title">{t('instanceInspector.occurrenceMode')}</div>
          <div className="row-actions" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button variant={mode === 'rigid' ? 'secondary' : 'ghost'} size="sm" aria-pressed={mode === 'rigid'}
              disabled={!!inst.pattern}
              title={t('instanceInspector.rigidTip')}
              onClick={() => patternEdit(() => setInstanceRigidity(doc, { part: inst.id, rigidity: 'rigid' }), studioT(loadStudioLocale(), 'toast.occurrenceModeNotChanged'))}>{t('instanceInspector.rigid')}</Button>
            <Button variant={mode === 'flexible' ? 'secondary' : 'ghost'} size="sm" aria-pressed={mode === 'flexible'}
              disabled={!!inst.pattern}
              title={t('instanceInspector.flexibleTip')}
              onClick={() => patternEdit(() => setInstanceRigidity(doc, { part: inst.id, rigidity: 'flexible' }), studioT(loadStudioLocale(), 'toast.occurrenceModeNotChanged'))}>{t('instanceInspector.flexible')}</Button>
          </div>
          <div className="kv muted small">
            {mode === 'flexible' ? t('instanceInspector.flexibleDescription') : t('instanceInspector.rigidDescription')}
          </div>
        </div>
      );
    })() : undefined}
    joints={inst.doc.instances?.length || inst.joints ? <InstanceJointsControls inst={inst}
      onSet={values => patternEdit(() => setInstanceJoints(doc, { part: inst.id, joints: values }), studioT(loadStudioLocale(), 'toast.jointsNotChanged'))}
      onReset={() => patternEdit(() => setInstanceJoints(doc, { part: inst.id, joints: {}, replace: true }), studioT(loadStudioLocale(), 'toast.jointsNotChanged'))} /> : undefined}
    physical={(() => {
      const summary = entry?.bodies?.length
        ? summarizeGroupMass(inst.doc, entry.bodies, DEFAULT_BODY_DENSITY_G_CM3)
        : null;
      return (
        <CotsPhysicalOverrideControls
          doc={doc}
          target={{ kind: 'instance', instanceId: inst.id }}
          calculatedMassKg={summary?.properties ? massGToKg(summary.properties.mass) : undefined}
          calculatedComMm={summary?.properties ? worldToInstanceLocal(summary.properties.centroid, inst.position, inst.rotation) : undefined}
          onCommitDoc={next => { commitInstances(next.instances ?? list); }}
        />
      );
    })()}
    onRevision={async file => {
      const request = ++revisionRead.current;
      const current = () => request === revisionRead.current && revisionOwner.current.doc === doc && revisionOwner.current.selectedId === selectedId && !revisionOwner.current.blocked;
      if (!current()) return;
      try {
        const read = await readStudioFile(new Uint8Array(await file.arrayBuffer()));
        if (!current()) return;
        if ('error' in read) { setToast({ title: studioT(loadStudioLocale(), 'toast.cannotReadPart'), hint: read.error, detail: '' }); return; }
        const r = offerRevision(doc, inst.part!.id, read.doc, file.name);
        if ('error' in r) setToast({ title: studioT(loadStudioLocale(), 'toast.nothingToUpdate'), hint: r.error, detail: '' }); else if (commitParts(r.doc)) {
          // The occurrences' own looks stay; those whose body the revision lacks are held when accepted.
          if (r.held.length) {
            const locale = loadStudioLocale();
            setToast({ title: r.held.length === 1 ? studioT(locale, 'toast.looksWouldBeHeldOne') : studioT(locale, 'toast.looksWouldBeHeldMany', { count: r.held.length }), hint: r.held.map(h => h.problem).join(' '), detail: '' });
          }
        }
      } catch (error) {
        if (current()) setToast({ title: studioT(loadStudioLocale(), 'toast.cannotReadPart'), hint: error instanceof Error ? error.message : String(error), detail: '' });
      }
    }}
    onAccept={() => { let next: StudioDoc; try { next = acceptRevision(doc, inst.part!.id); } catch (e) { setToast({ title: studioT(loadStudioLocale(), 'toast.revisionNotAccepted'), hint: e instanceof Error ? e.message : String(e), detail: '' }); return; } const held = heldLooks(next); if (commitParts(next) && held.length) {
      const locale = loadStudioLocale();
      setToast({ title: held.length === 1 ? studioT(locale, 'toast.looksHeldOne') : studioT(locale, 'toast.looksHeldMany', { count: held.length }), hint: held.map(h => h.problem).join(' '), detail: '' }); } }} onDismiss={() => commitParts(dismissRevision(doc, inst.part!.id))}
    onRemove={() => {
      const held = patternDeleteRefusal(doc, inst.id); if (held) { setToast({ title: studioT(loadStudioLocale(), 'toast.cannotRemovePart'), hint: held.message, detail: '' }); return; }
      const followed = firstProblem(checkPartDelete(doc, inst.id)); if (followed) { setToast({ title: studioT(loadStudioLocale(), 'toast.cannotRemovePart'), hint: followed, detail: '' }); return; }
      if (!commitAssembly(list.filter(i => i.id !== inst.id), assembly.without(inst.id))) return; clearSelection(); }} />;
}
