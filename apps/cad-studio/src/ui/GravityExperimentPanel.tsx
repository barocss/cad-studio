import { useEffect, useMemo, useRef, useState } from 'react';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { BASE } from '@barocss/cad-model/assembly';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { BarocssError, Robot } from '@barocss/cad-model/api';
import { GravityExperimentRecord, type GravityExperimentMaterialPreview } from '@barocss/cad-model/api/experimentRecord';
import { GravityExperimentDefinition } from '@barocss/cad-model/api/experimentDefinition';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AuditDisclosure } from './AuditDisclosure';
import { InfoTip } from './InfoTip';
import { CONTROL, FIELD } from './panelStyles';
import { downloadBytes } from './files';

type Options = Parameters<Robot['gravityExperiment']>[0];
type Inputs = { joint: string; angle: string; x: string; y: string; z: string };
type RecordEntry = { record: GravityExperimentRecord; historical: boolean; filename?: string };

/** Localizes common kernel static-gravity refusal messages (#1484). */
export function localizeGravityErrorMessage(raw: string, locale: StudioLocale): string {
  const cleaned = raw.replace(/^\[[A-Z_]+\]\s*/, '').trim();
  if (/A static gravity experiment requires one connected open revolute or continuous joint without couplings/i.test(cleaned)) {
    return studioT(locale, 'gravity.error.needsOpenRevolute');
  }
  return cleaned;
}

/**
 * Prepares a detached `StudioDoc` for single-joint static gravity holding-torque analysis (#1526):
 * - Auto-binds `robot.base` to the grounded mated instance when no mate touches root `BASE`.
 * - Promotes that grounded base instance into root `BASE` on the detached clone (remapping
 *   mate refs & joint keys `baseInst~child` -> `base~child`) so `treeOf(doc)` has strictly
 *   the 2 connected links and 1 revolute/continuous joint without a synthetic `base~i1` fixed joint.
 * - Supplies the default catalogue material (`MATERIALS[0].id`) on detached clones of instances with
 *   no explicit material set (matching `JointsPanel` assumed-material mass calculations).
 */
export function prepareStaticGravityDoc(doc: StudioDoc): {
  readonly doc: StudioDoc;
  readonly assumedDefaultMaterial: boolean;
  readonly promotedBaseId: string | null;
  readonly mapJointKey: (key: string) => string;
} {
  const instances = doc.instances ?? [];
  const mates = doc.mates ?? [];
  const baseUsedInMates = mates.some(m => m.a.part === BASE || m.b.part === BASE);

  let effectiveBase = doc.robot?.base;
  if ((!effectiveBase || !instances.some(i => i.id === effectiveBase)) && instances.length > 0 && !baseUsedInMates && mates.length > 0) {
    const matedIds = new Set<string>();
    for (const m of mates) {
      if (m.a.part !== BASE) matedIds.add(m.a.part);
      if (m.b.part !== BASE) matedIds.add(m.b.part);
    }
    const preferred = instances.find(i => i.grounded && !i.hidden && matedIds.has(i.id))
      ?? instances.find(i => i.grounded && !i.hidden)
      ?? instances.find(i => i.grounded)
      ?? instances.find(i => !i.hidden && matedIds.has(i.id))
      ?? instances[0];
    if (preferred) effectiveBase = preferred.id;
  }

  const defaultMaterialId = MATERIALS[0]?.id ?? 'al6061';
  let assumedDefaultMaterial = false;
  const ensureMaterial = (subDoc: StudioDoc): StudioDoc => {
    const hasExplicitMaterial = Boolean(subDoc.brief?.material?.value)
      || Object.values(subDoc.bodies ?? {}).some(b => Boolean(b?.material));
    if (hasExplicitMaterial) return subDoc;
    assumedDefaultMaterial = true;
    return {
      ...subDoc,
      brief: {
        version: 1 as const,
        ...subDoc.brief,
        material: { value: defaultMaterialId, basis: 'stated' as const },
      },
    };
  };

  const baseInst = effectiveBase && effectiveBase !== BASE && !baseUsedInMates
    ? instances.find(i => i.id === effectiveBase)
    : undefined;

  if (baseInst) {
    const promotedBaseId = baseInst.id;
    const rewritePart = (part: string) => (part === promotedBaseId ? BASE : part);
    const mapJointKey = (key: string): string => {
      if (!key) return key;
      const [lhs, rhs] = key.split('~');
      if (rhs === undefined) return key;
      const a = lhs === promotedBaseId ? BASE : lhs;
      const b = rhs === promotedBaseId ? BASE : rhs;
      return a < b ? `${a}~${b}` : `${b}~${a}`;
    };
    const [bx, by, bz] = baseInst.position ?? [0, 0, 0];
    const remainingInstances = instances
      .filter(i => i.id !== promotedBaseId)
      .map(inst => ({
        ...inst,
        grounded: false,
        position: [
          (inst.position?.[0] ?? 0) - bx,
          (inst.position?.[1] ?? 0) - by,
          (inst.position?.[2] ?? 0) - bz,
        ] as [number, number, number],
        doc: ensureMaterial(inst.doc),
      }));
    const remappedMates = mates.map(m => ({
      ...m,
      a: { ...m.a, part: rewritePart(m.a.part) },
      b: { ...m.b, part: rewritePart(m.b.part) },
    }));
    const remappedRobotJoints = doc.robot?.joints
      ? Object.fromEntries(
          Object.entries(doc.robot.joints).map(([k, v]) => [mapJointKey(k), v]),
        )
      : undefined;
    const promotedBaseDoc = ensureMaterial(baseInst.doc);
    const nextDoc: StudioDoc = {
      ...doc,
      nodes: promotedBaseDoc.nodes,
      bodies: promotedBaseDoc.bodies,
      brief: promotedBaseDoc.brief,
      instances: remainingInstances,
      mates: remappedMates,
      robot: doc.robot
        ? {
            ...doc.robot,
            base: BASE,
            ...(remappedRobotJoints ? { joints: remappedRobotJoints } : {}),
          }
        : undefined,
    };
    return { doc: nextDoc, assumedDefaultMaterial, promotedBaseId, mapJointKey };
  }

  const nextInstances = instances.map(inst => ({
    ...inst,
    doc: ensureMaterial(inst.doc),
  }));
  const nextDoc: StudioDoc = {
    ...doc,
    ...(instances.length ? { instances: nextInstances } : {}),
    ...(effectiveBase
      ? { robot: { version: 1 as const, ...doc.robot, base: effectiveBase } }
      : {}),
  };

  return {
    doc: nextDoc,
    assumedDefaultMaterial,
    promotedBaseId: null,
    mapJointKey: (key: string) => key,
  };
}

function optionsOf(input: Inputs, locale: StudioLocale, mapJointKey: (key: string) => string = k => k): Options {
  const joint = mapJointKey(input.joint.trim());
  if (!joint) throw new BarocssError('VALUE', studioT(locale, 'gravity.error.chooseJoint'));
  const number = (text: string, label: string) => {
    if (!text.trim() || !Number.isFinite(Number(text))) {
      throw new BarocssError('VALUE', studioT(locale, 'gravity.error.finiteNumber', { label }));
    }
    return Number(text);
  };
  return {
    values: { [joint]: number(input.angle, studioT(locale, 'gravity.angle')) },
    gravity: [
      number(input.x, studioT(locale, 'gravity.gravityAxis', { axis: 'X' })),
      number(input.y, studioT(locale, 'gravity.gravityAxis', { axis: 'Y' })),
      number(input.z, studioT(locale, 'gravity.gravityAxis', { axis: 'Z' })),
    ],
  };
}

/** A local, detached static calculation. It does not change the document or the viewport pose. */
export function GravityExperimentPanel({ doc, joints }: { doc: StudioDoc; joints: readonly { key: string; type: string }[] }) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const prepared = useMemo(() => prepareStaticGravityDoc(doc), [doc]);
  const gravityDoc = prepared.doc;
  const [panelOpen, setPanelOpen] = useState(false);
  const [input, setInput] = useState<Inputs>({ joint: '', angle: '', x: '', y: '', z: '' });
  const [entry, setEntry] = useState<RecordEntry | null>(null);
  const [pinned, setPinned] = useState<(RecordEntry & { preview: GravityExperimentRecord['preview'] }) | null>(null);
  const [prefilled, setPrefilled] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [readKind, setReadKind] = useState<'record' | 'setup'>('record');
  const [loadedSetup, setLoadedSetup] = useState<{ definition: GravityExperimentDefinition; filename: string; rebound: boolean } | null>(null);
  const [setupFailure, setSetupFailure] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);
  const [setupInputSource, setSetupInputSource] = useState<string | null>(null);
  const setupFileInput = useRef<HTMLInputElement>(null);
  const epoch = useRef(0), fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { epoch.current++; }, []);
  const [failure, setFailure] = useState<string | null>(null);
  const [failureKind, setFailureKind] = useState<'Refused' | 'Failed' | null>(null);
  let options: Options | null = null;
  try { options = optionsOf(input, locale, prepared.mapJointKey); } catch { /* Incomplete fields remain explicit, without defaults. */ }
  let current = false;
  if (entry && options) {
    try { current = entry.record.matches(gravityDoc, options); } catch { /* Unmatchable inputs leave the old result stale. */ }
  }
  const preview = entry?.record.preview;
  let setupOptions: Options | null = null;
  let setupMatch = 'No setup loaded.';
  if (loadedSetup) {
    try {
      setupOptions = loadedSetup.definition.options;
      setupMatch = loadedSetup.definition.matches(gravityDoc) ? 'Setup matches current design. Execution readiness is not established.' : 'Setup differs from current design. Bind explicitly before running.';
    } catch { setupMatch = 'Setup document match unavailable.'; }
  }
  const setupJoint = setupOptions ? Object.keys(setupOptions.values)[0] : null;
  const recordedDocumentMatch = (record: GravityExperimentRecord, value: GravityExperimentRecord['preview']) => {
    try {
      return record.matches(gravityDoc, { values: { [value.joint]: value.angle }, gravity: value.gravity })
        ? 'Matches current document at its recorded inputs.' : 'Different current document.';
    } catch { return 'Document match unavailable.'; }
  };
  const comparisonMismatch = pinned && preview ? [
    pinned.preview.joint !== preview.joint && 'joint',
    pinned.preview.occurrence !== preview.occurrence && 'occurrence',
    pinned.preview.coordinateFrame !== preview.coordinateFrame && 'coordinate frame',
    !pinned.preview.axis.point.every((value, index) => value === preview.axis.point[index]) && 'axis origin',
    !pinned.preview.axis.direction.every((value, index) => value === preview.axis.direction[index]) && 'axis direction',
  ].filter(Boolean).join(', ') : '';
  // Both typed previews use the record contract's degree/mm/mm/s²/N·mm units.
  const torqueDifference = pinned && preview && !comparisonMismatch ? preview.torque - pinned.preview.torque : null;
  let materialPreview: GravityExperimentMaterialPreview | null = null;
  let materialUnavailable = false;
  if (entry) {
    try { materialPreview = entry.record.materialPreview; } catch { materialUnavailable = true; }
  }
  const invalidateRead = () => { epoch.current++; setReading(false); };
  const fail = (error: unknown) => {
    const refused = error instanceof BarocssError && (error.code === 'VALUE' || error.code === 'ROBOT');
    setFailureKind(refused ? 'Refused' : 'Failed');
    const prefix = refused
      ? t('gravity.error.refusedPrefix', { code: error.code })
      : t('gravity.error.failedPrefix');
    const msg = localizeGravityErrorMessage(error instanceof Error ? error.message : String(error), locale);
    setFailure(`${prefix}: ${msg}`);
  };
  const change = (key: keyof Inputs, value: string) => {
    invalidateRead();
    setSetupInputSource(null);
    setPrefilled(null);
    setInput(previous => ({ ...previous, [key]: value }));
    setFailure(null);
    setFailureKind(null);
  };
  const runCalculationWith = (candidate: Inputs) => {
    invalidateRead();
    try {
      const next = new Robot(gravityDoc).gravityExperiment(optionsOf(candidate, locale, prepared.mapJointKey));
      setEntry({ record: next.record(), historical: false });
      setFailure(null);
      setFailureKind(null);
    } catch (error) {
      fail(error);
    }
  };
  const calculate = () => runCalculationWith(input);
  const open = async (file: File) => {
    const request = ++epoch.current;
    setReadKind('record');
    setReading(true);
    try {
      const text = await file.text();
      if (request !== epoch.current) return;
      const record = GravityExperimentRecord.parse(text);
      if (request !== epoch.current) return;
      const loaded = record.preview;
      setEntry({ record, historical: true, filename: file.name });
      setInput({ joint: loaded.joint, angle: String(loaded.angle), x: String(loaded.gravity[0]), y: String(loaded.gravity[1]), z: String(loaded.gravity[2]) });
      setPrefilled(file.name);
      setSetupInputSource(null);
      setFailure(null);
      setFailureKind(null);
    } catch (error) {
      if (request === epoch.current) fail(error);
    } finally {
      if (request === epoch.current) setReading(false);
    }
  };
  const download = () => {
    if (!entry) return;
    try {
      const filename = entry.historical ? 'static-gravity-historical-record.json' : current && !failure ? 'static-gravity-calculation-record.json' : 'static-gravity-previous-record.json';
      downloadBytes(new TextEncoder().encode(JSON.stringify(entry.record.toJSON(), null, 2)), filename, 'application/json');
    } catch (error) { fail(error); }
  };
  const setupFail = (error: unknown) => {
    setSetupNotice(null);
    const refused = error instanceof BarocssError && (error.code === 'VALUE' || error.code === 'ROBOT');
    setSetupFailure(`${refused ? `Refused (${error.code})` : 'Setup operation failed'}: ${error instanceof Error ? error.message : String(error)}`);
  };
  const inputFromSetup = (value: Options): Inputs => {
    const first = Object.entries(value.values)[0];
    if (!first) throw new BarocssError('VALUE', 'The setup requires one joint input.');
    const [joint, angle] = first;
    return { joint, angle: String(angle), x: String(value.gravity[0]), y: String(value.gravity[1]), z: String(value.gravity[2]) };
  };
  const saveSetup = () => {
    invalidateRead();
    try {
      const definition = GravityExperimentDefinition.create(gravityDoc, optionsOf(input, locale, prepared.mapJointKey));
      downloadBytes(new TextEncoder().encode(JSON.stringify(definition.toJSON(), null, 2)), 'static-gravity-setup.json', 'application/json');
      setSetupFailure(null);
      setSetupNotice('Setup download requested from current inputs. No calculation was run.');
    } catch (error) { setupFail(error); }
  };
  const openSetup = async (file: File) => {
    const request = ++epoch.current;
    setReadKind('setup');
    setReading(true);
    try {
      const text = await file.text();
      if (request !== epoch.current) return;
      const definition = GravityExperimentDefinition.parse(text);
      if (request !== epoch.current) return;
      setLoadedSetup({ definition, filename: file.name, rebound: false });
      setSetupFailure(null);
      setSetupNotice('Setup opened for preview only. Form inputs and results were preserved.');
    } catch (error) {
      if (request === epoch.current) setupFail(error);
    } finally {
      if (request === epoch.current) setReading(false);
    }
  };
  const useSetupInputs = () => {
    invalidateRead();
    if (!loadedSetup) return;
    try {
      const nextInput = inputFromSetup(loadedSetup.definition.options);
      setInput(nextInput);
      setPrefilled(null);
      setSetupInputSource(loadedSetup.filename);
      setSetupFailure(null);
      setSetupNotice('Setup inputs applied to the form. No calculation was run.');
    } catch (error) { setupFail(error); }
  };
  const runSetup = () => {
    invalidateRead();
    if (!loadedSetup) return;
    try {
      const value = loadedSetup.definition.options;
      const next = loadedSetup.definition.run(gravityDoc), record = next.record(), nextInput = inputFromSetup(value);
      setEntry({ record, historical: false });
      setInput(nextInput);
      setPrefilled(null);
      setSetupInputSource(loadedSetup.filename);
      setFailure(null);
      setFailureKind(null);
      setSetupFailure(null);
      setSetupNotice('Loaded setup was run explicitly.');
    } catch (error) { setupFail(error); }
  };
  const bindSetup = () => {
    invalidateRead();
    if (!loadedSetup) return;
    try {
      const definition = loadedSetup.definition.rebind(gravityDoc);
      setLoadedSetup({ ...loadedSetup, definition, rebound: true });
      setSetupFailure(null);
      setSetupNotice('Setup explicitly rebound to the current design. No calculation was run.');
    } catch (error) { setupFail(error); }
  };
  const status = failure
    ? (failureKind === 'Refused' ? t('gravity.statusLine.refused') : t('gravity.statusLine.failed'))
    : entry?.historical
      ? `Historical record; not recalculated. ${current ? 'Document and inputs match.' : 'Stale: document or inputs differ.'}`
      : preview
        ? (current ? t('gravity.statusLine.complete') : t('gravity.statusLine.stale'))
        : t('gravity.statusLine.none');
  const shortStatus = failureKind === 'Refused'
    ? t('gravity.status.refused')
    : failureKind === 'Failed'
      ? t('gravity.status.failed')
      : entry?.historical
        ? (current ? t('gravity.status.historicalMatch') : t('gravity.status.historicalStale'))
        : preview
          ? (current ? t('gravity.status.complete') : t('gravity.status.stale'))
          : t('gravity.status.notCalculated');
  const handleSummaryToggle = () => {
    const nextOpen = !panelOpen;
    setPanelOpen(nextOpen);
    if (nextOpen && !entry && !input.joint) {
      const defaultJoint = joints.find(j => j.type === 'revolute' || j.type === 'continuous') ?? joints[0];
      if (defaultJoint) {
        const nextInputs: Inputs = {
          joint: defaultJoint.key,
          angle: input.angle || '0',
          x: input.x || '0',
          y: input.y || '0',
          z: input.z || '-9806.65',
        };
        setInput(nextInputs);
        runCalculationWith(nextInputs);
      }
    }
  };
  return <aside className="card props min-w-0 break-words text-[11px]" aria-label="Static gravity experiment"
    onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}>
    <button
      type="button"
      className="card-title flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left"
      aria-expanded={panelOpen}
      data-gravity-panel-toggle="true"
      onClick={handleSummaryToggle}
    >
      <span>{t('gravity.title')} <span className="muted" aria-live="polite">{shortStatus}</span></span>
      <span className="muted text-[10px]" aria-hidden="true">{panelOpen ? '▾' : '▸'}</span>
    </button>
    {panelOpen && <div className="mt-1 space-y-1">
    <p className="muted">{t('gravity.guide')}</p>
    <label className={FIELD}><span>{t('gravity.jointId')}</span>
      <Select value={input.joint || '__none__'} onValueChange={v => change('joint', v === '__none__' ? '' : v)}>
        <SelectTrigger className={`${CONTROL} w-full`} aria-label="Gravity experiment joint ID">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__">{t('gravity.chooseJoint')}</SelectItem>
          {input.joint && !joints.some(joint => joint.key === input.joint) && <SelectItem value={input.joint}>{t('gravity.previousJoint', { id: input.joint })}</SelectItem>}
          {joints.map(joint => <SelectItem key={joint.key} value={joint.key}>{joint.key} ({joint.type})</SelectItem>)}
        </SelectContent>
      </Select></label>
    <label className={FIELD}><span>{t('gravity.angle')}</span>
      <Input className={CONTROL} type="number" step="any" aria-label="Gravity experiment angle (degree)" value={input.angle} onChange={event => change('angle', event.target.value)} /></label>
    {(['x', 'y', 'z'] as const).map(axis => <label className={FIELD} key={axis}><span>{t('gravity.gravityAxis', { axis: axis.toUpperCase() })}</span>
      <Input className={CONTROL} type="number" step="any" aria-label={`Gravity ${axis.toUpperCase()} (mm/s²)`} value={input[axis]} onChange={event => change(axis, event.target.value)} /></label>)}
    <details>
      <summary>{t('gravity.setupSummary')}</summary>
      <p className="muted">Setup stores explicit inputs separately from results. Loaded setup is local and is lost when this panel is removed. Use Save setup to download the current form inputs.</p>
      <p className="muted">Run saved setup uses the loaded setup inputs, even when the form differs. Use inputs changes only the form. Binding changes only the loaded setup; it does not save or calculate.</p>
      <Button type="button" variant="ghost" onClick={saveSetup}>{t('gravity.saveSetup')}</Button>
      <Button type="button" variant="ghost" onClick={() => { invalidateRead(); setupFileInput.current?.click(); }}>{t('gravity.openSetup')}</Button>
      <input ref={setupFileInput} type="file" accept=".json,application/json" className="hidden" aria-label="Gravity setup file" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void openSetup(file);
      }} />
      {loadedSetup && <div className="muted">Opened setup: {loadedSetup.filename}. {loadedSetup.rebound ? 'Explicitly rebound to a design after opening.' : 'Original saved design binding retained.'}</div>}
      <div className="muted">{setupMatch}</div>
      {setupOptions && typeof setupJoint === 'string' && <div className="muted">
        <div>Setup joint: {setupJoint}</div>
        <div>Setup angle: {setupOptions.values[setupJoint]} degree</div>
        <div>Setup gravity XYZ: [{setupOptions.gravity.join(', ')}] mm/s²</div>
      </div>}
      <Button type="button" variant="ghost" disabled={!loadedSetup} onClick={useSetupInputs}>{t('gravity.useInputs')}</Button>
      <Button type="button" variant="ghost" disabled={!loadedSetup} onClick={runSetup}>{t('gravity.runSetup')}</Button>
      <Button type="button" variant="ghost" disabled={!loadedSetup} onClick={bindSetup}>{t('gravity.bindSetup')}</Button>
      {setupFailure && <div className="hud-error" role="alert">{setupFailure}</div>}
      {setupNotice && <div className="muted" role="status">{setupNotice}</div>}
    </details>
    <Button type="button" variant="ghost" onClick={calculate}>{t('gravity.calculate')}</Button>
    <Button type="button" variant="ghost" disabled={!entry} onClick={download}>{entry?.historical ? t('gravity.downloadHistorical') : current && !failure ? t('gravity.downloadCurrent') : t('gravity.downloadPrevious')}</Button>
    <Button type="button" variant="ghost" onClick={() => { invalidateRead(); fileInput.current?.click(); }}>{t('gravity.openRecord')}</Button>
    <Button type="button" variant="ghost" disabled={!entry} onClick={() => {
      invalidateRead();
      if (entry) setPinned({ ...entry, preview: entry.record.preview });
    }}>{pinned ? t('gravity.replacePinned') : t('gravity.pinRecord')}</Button>
    <Button type="button" variant="ghost" disabled={!pinned} onClick={() => { invalidateRead(); setPinned(null); }}>{t('gravity.unpinRecord')}</Button>
    <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" aria-label="Gravity record file" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void open(file);
    }} />
    {reading && <div className="muted" role="status">{readKind === 'setup' ? 'Reading gravity setup…' : 'Reading gravity record…'}</div>}
    {setupInputSource && <div className="muted">Form inputs were applied from setup: {setupInputSource}.</div>}
    {prefilled && <div className="muted">Inputs were loaded from the opened record: {prefilled}.</div>}
    {failure && <div className="hud-error" role="alert">{failure}</div>}
    <div className="muted" role="status">{status}</div>
    {pinned && preview && entry && <details>
      <summary>Compare records</summary>
      <p className="muted">Pinned locally. Not saved in the document. Cleared when this panel is removed.</p>
      <div className="flex flex-wrap gap-2">
        {[
          { label: 'Pinned record', record: pinned.record, value: pinned.preview, historical: pinned.historical, filename: pinned.filename },
          { label: 'Current entry', record: entry.record, value: preview, historical: entry.historical, filename: entry.filename },
        ].map(({ label, record, value, historical, filename }) => <div key={label} className="min-w-0 flex-1 basis-48 break-words" aria-label={label}>
          <b>{label}</b>
          <div className="muted">{historical ? 'Historical record; not recalculated.' : 'Calculated record.'}</div>
          <div className="muted">{recordedDocumentMatch(record, value)}</div>
          {historical && <div className="muted">Opened record: {filename}</div>}
          <div className="kv muted">Joint: {value.joint}</div>
          <div className="kv muted">Occurrence: {value.occurrence}</div>
          <div className="kv muted">Angle: {value.angle} degree</div>
          <div className="kv muted">Gravity XYZ: [{value.gravity.join(', ')}] mm/s²</div>
          <div className="kv">Recorded torque: <b>{value.torque} N·mm</b></div>
          <div className="muted">Coordinate frame: {value.coordinateFrame}</div>
          <div className="muted">Axis origin XYZ: [{value.axis.point.join(', ')}] mm</div>
          <div className="muted">Axis direction XYZ: [{value.axis.direction.join(', ')}]</div>
        </div>)}
      </div>
      {comparisonMismatch ? <div className="muted">Torque difference not shown. Recorded {comparisonMismatch} differ.</div>
        : torqueDifference !== null && Number.isFinite(torqueDifference) ? <div className="kv muted cad-scope-row"><span>Recorded torque difference (current − pinned): {torqueDifference} N·mm</span><InfoTip title="Comparison scope" desc="Recorded values only; does not establish cause, accuracy, or compatibility." auditId="gravity-comparison-scope" auditKind="disclaimer" /></div>
        : <div className="muted">Torque difference not shown. The difference is outside the finite numeric range.</div>}
    </details>}
    {preview && <div aria-label="Static gravity calculation result">
      <div className="kv muted">{entry?.historical ? 'Historical record; not recalculated.' : failure || !current ? 'Previous calculation result.' : 'Current calculation result.'}</div>
      {entry?.historical && <div className="kv muted">Opened record: {entry.filename}</div>}
      <div className="kv">{t('gravity.resultTorque')} <b>{preview.torque} N·mm</b></div>
      <div className="kv muted">{t('gravity.resultJoint', { joint: preview.joint })}</div>
      <div className="kv muted">Recorded occurrence: {preview.occurrence}</div>
      <div className="kv muted">Axis origin XYZ: [{preview.axis.point.join(', ')}] mm</div>
      <div className="kv muted">Recorded angle: {preview.angle} degree</div>
      <div className="kv muted">Recorded gravity XYZ: [{preview.gravity.join(', ')}] mm/s²</div>
      <div className="kv muted">{preview.coordinateFrame}</div>
      <div className="kv muted">Positive angle follows the joint axis direction [{preview.axis.direction.join(', ')}] by the right-hand rule.</div>
      <ul className="muted">{preview.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul>
      <AuditDisclosure auditId="gravity-material-inputs" kind="provenance" summary="Recorded material inputs">
        <AuditDisclosure auditId="gravity-provenance-limits" kind="disclaimer" summary="Provenance scope">
          <p className="cad-audit-item">Recorded mass inputs and catalogue declarations. These do not establish agreement, authenticity, measured properties or native inertia provenance.</p>
        </AuditDisclosure>
        {materialUnavailable ? <div className="muted">Recorded material inputs cannot be displayed.</div>
          : materialPreview === null ? <div className="muted">Not recorded.</div>
          : materialPreview.bodies.length === 0 ? <div className="muted">No body entries recorded.</div>
          : materialPreview.bodies.map(({ link, body, materialSnapshot: snapshot, inertiaSource }, index) => <div key={index} className="min-w-0 break-words py-0.5">
            <div className="kv muted">Recorded body: {link} / {body}</div>
            {snapshot === null ? <div className="muted">Material snapshot: Not recorded.</div> : <>
              <div className="kv muted">Used mass density: {snapshot.densityGPerCm3} g/cm³</div>
              <div className="kv muted">Catalogue declaration density: {snapshot.catalogueDensityGPerCm3 === null ? 'Not recorded' : `${snapshot.catalogueDensityGPerCm3} g/cm³`}</div>
              <div className="kv muted">Body material ID: {snapshot.bodyMaterialId === null ? 'Unset' : snapshot.bodyMaterialId === '' ? 'Empty ID' : snapshot.bodyMaterialId}</div>
              <div className="kv muted">Input material ID: {snapshot.inputMaterialId === null ? 'Unset' : snapshot.inputMaterialId === '' ? 'Empty ID' : snapshot.inputMaterialId}</div>
              <div className="kv muted">Resolved material ID: {snapshot.resolvedMaterialId}</div>
              <div className="kv muted">Fallback: {snapshot.fallback}</div>
              <div className="kv muted">Density source ID: {snapshot.densitySourceId === null ? 'Not recorded' : snapshot.densitySourceId === '' ? 'Empty string' : snapshot.densitySourceId}</div>
              <div className="kv muted">Density source text: {snapshot.densitySourceText === null ? 'Not recorded' : snapshot.densitySourceText === '' ? 'Empty string' : snapshot.densitySourceText}</div>
              {snapshot.densityPage ? <div className="muted">
                <div>Source page URL: {snapshot.densityPage.url}</div>
                <div>Source page read: {snapshot.densityPage.read}</div>
                <div>Source page label: {snapshot.densityPage.label}</div>
                {snapshot.densityPage.note !== undefined && <div>Source page note: {snapshot.densityPage.note}</div>}
              </div> : <div className="muted">Source page: Not recorded.</div>}
              <div className="kv muted">Library version: {snapshot.libraryVersion === '' ? 'Empty string' : snapshot.libraryVersion}</div>
              <div className="kv muted">Catalogue row estimate: {snapshot.rowEstimate === null ? 'Not recorded' : String(snapshot.rowEstimate)}</div>
              <div className="kv muted">Basis: {snapshot.basis}</div>
            </>}
            <div className="kv muted cad-scope-row">
              <span>Inertia source: {inertiaSource ?? 'Not recorded'}</span>
              {inertiaSource === 'callback-override' && <InfoTip title="Callback inertia" desc="Density records mass input only; callback inertia provenance is external." auditId="gravity-callback-inertia-scope" auditKind="provenance" />}
            </div>
          </div>)}
      </AuditDisclosure>
    </div>}
    </div>}
  </aside>;
}
