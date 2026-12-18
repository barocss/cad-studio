import { bodyTopologyLabel, nativeBoundaryLabel } from './bodyTopologyLabel';
import { Suspense, type Dispatch, type SetStateAction, type MouseEventHandler } from 'react';
import { SilentLazyBoundary } from '../app/resilientLazy';
import { fmt, type StudioDoc } from '@barocss/cad-model/engine/doc';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { Selection } from '@barocss/cad-model/app/commands';
import { BODY_COLOURS, bodyName, withLook } from '@barocss/cad-model/app/bodies';
import { formatBodyTopologyName } from './BodyBrowserRows';
import { inertiaGmm2ToKgM2, massGToKg } from '@barocss/cad-model/app';
import { inertiaAbout, sig3 } from '@barocss/cad-model/app/mass';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { fastenerName } from '@barocss/cad-model/app/fasteners';
import { emptySel } from '../app/studioConstants';
import { withBodyLocked } from '../app/multiBodyActions';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Slider } from '@/components/ui/slider';
import { PointTest } from './PointTest';
import { Icon } from './atoms';
import { InfoTip } from './InfoTip';
import { quantityText } from './quantityText';
import { translateMassSew } from '../i18n/surfaceMassI18n';
import { CotsPhysicalOverrideControls } from './SelectionInspector';
export interface SelectionSingleBodyCardProps {
  changes: { commit(next: StudioDoc): boolean; setSelection: Dispatch<SetStateAction<Selection>>; edgesToCurves(): void; edgePipe?(): void; edgeSweep?(): void; editEdgeSourceSketch?(): void; vertexStart3DSketch?(): void; vertexHole?(): void; vertex3DLine?(): void; vertex3DPipe?(): void; vertexThreePointPlaneSketch?(): void; onStartSketch?(): void; loadBendTable(body: BodyResult, file?: File): Promise<void>; setFlatView(key: string): void; setCutListView(open: boolean): void; separate(body: BodyResult): void; printFace?: { apply(body: BodyResult, faceIndex: number): void; reset(body: BodyResult): void; }; fitBounds?(bounds?: BodyResult["mesh"]["bounds"]): void; vertexExtrude?: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement>; }; matchBoxDimensions?: { width?: () => void; depth?: () => void; height?: () => void; }; deleteSelection?(): void; exportSelectedStep?(indices: readonly number[]): void; exportSelectedStl?(indices: readonly number[]): void; };
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  locale: import("../i18n/studioI18n").StudioLocale;
  setBodyDetailsOpen: Dispatch<SetStateAction<boolean>>;
  bodyAppearanceOpen: boolean;
  setBodyAppearanceOpen: Dispatch<SetStateAction<boolean>>;
  setMaterialMassOpen: Dispatch<SetStateAction<boolean>>;
  doc: StudioDoc;
  material: string;
  setMaterial: Dispatch<SetStateAction<string>>;
  showBox: boolean;
  setShowBox: Dispatch<SetStateAction<boolean>>;
  inertiaAt: "centre" | "origin";
  setInertiaAt: Dispatch<SetStateAction<"centre" | "origin">>;
  commit: (next: StudioDoc) => boolean;
  setSelection: Dispatch<SetStateAction<Selection>>;
  loadBendTable: (body: BodyResult, file?: File) => Promise<void>;
  setFlatView: (key: string) => void;
  setCutListView: (open: boolean) => void;
  separate: (body: BodyResult) => void;
  sel1: { kind: "face"; body: BodyResult; face: import("@barocss/cad-model/engine").DisplayFace; edge?: undefined; } | { kind: "edge"; body: BodyResult; edge: import("@barocss/cad-model/engine").DisplayEdge; face?: undefined; } | null;
  localizeBodyNoteText: (raw: string, translate: import("../i18n/StudioLocaleContext").StudioTranslateFn) => string;
  b: BodyResult;
  bb: import("@barocss/cad-model/doc").BoundsWithBasis;
  look: import("@barocss/cad-model/doc").BodyLook;
  locked: boolean;
  area: number;
  mat: { material: import("@barocss/cad-model/doc/materials").MaterialData | { id: string; label: string; density: number; }; assumed: boolean; unresolved: string | undefined; invalid: boolean; };
  own: import("@barocss/cad-model/doc/materials").MaterialData | { id: string; label: string; density: number; };
  unresolved: boolean;
  massState: import("./massSummary").BodyMassClassification;
  idProv: import("@barocss/cad-model/app").BodyIdentityProvenance;
  opacityPct: number;
  boundsStr: string;
  massVal: string;
  volVal: string;
  comVal: string;
  made: import("@barocss/cad-model/doc").Made | undefined;
  fastenerSizes: Readonly<Record<string, import("@barocss/cad-model/app").FastenerSize>>;
  threadInfo: { d: number; pitch: number; hand: "right"; length: number; internal: boolean; } | null;
  bodyPf: import("@barocss/cad-model/doc").PrintFaceRef | undefined;
  pfStatus: import("./selectionInspectorHelpers").PrintFaceUiStatus | null;
  showBodyDetails: boolean;
  showMaterialMass: boolean;
  massSummaryText: string;
}
export function SelectionSingleBodyCard(props: SelectionSingleBodyCardProps) {
  const { changes, t, locale, setBodyDetailsOpen, bodyAppearanceOpen, setBodyAppearanceOpen, setMaterialMassOpen, doc, material, setMaterial, showBox, setShowBox, inertiaAt, setInertiaAt, commit, setSelection, loadBendTable, setFlatView, setCutListView, separate, sel1, localizeBodyNoteText, b, bb, look, locked, area, mat, own, unresolved, massState, idProv, opacityPct, boundsStr, massVal, volVal, comVal, made, fastenerSizes, threadInfo, bodyPf, pfStatus, showBodyDetails, showMaterialMass, massSummaryText } = props;
  return (
    <>
              <div key={b.key} className="insp-body">
                {/* Identity & Quick Visibility (Collapsed by default when a Face/Edge is selected — #432) */}
                <div className="insp-group" data-body-details-disclosure="true">
                  {sel1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-6 w-full justify-between px-0 text-xs font-semibold text-muted-foreground hover:text-foreground"
                      aria-expanded={showBodyDetails}
                      data-body-details-toggle="true"
                      onClick={() => setBodyDetailsOpen(v => !v)}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Icon name={showBodyDetails ? 'expand_more' : 'chevron_right'} small />
                        <span className="truncate">{t('inspector.body.title')}</span>
                      </span>
                      <span className="max-w-[140px] truncate text-[11px] font-normal text-muted-foreground">{formatBodyTopologyName(bodyName(doc, b), b, t('common.surface'))}</span>
                    </Button>
                  ) : null}
                  <div className={sel1 ? 'space-y-1.5 pt-1' : 'space-y-1.5'} hidden={!showBodyDetails}>
                  <div className="insp-row-head">
                    <span className="insp-label">{t('inspector.body.name')}</span>
                    <span className="insp-pill" aria-label={t('inspector.body.topologyAria')}>{bodyTopologyLabel(b, t)}</span>
                  </div>
                  <Input
                    aria-label={t('inspector.body.nameAria')}
                    className="w-full"
                    key={b.key + formatBodyTopologyName(bodyName(doc, b), b, t('common.surface'))}
                    defaultValue={formatBodyTopologyName(bodyName(doc, b), b, t('common.surface'))}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }}
                    onBlur={e => { const v = e.currentTarget.value.trim(); const currentDisplay = formatBodyTopologyName(bodyName(doc, b), b, t('common.surface')); if (v !== currentDisplay) commit(withLook(doc, b, { name: v })); }}
                  />
                  <div className="insp-toggle-bar" role="group" aria-label="Body visibility toggles">
                    <label className={'insp-toggle-pill' + (!look.hidden ? ' on' : '')}>
                      <Checkbox
                        checked={!look.hidden}
                        aria-label="Visible"
                        onChange={e => { if (!commit(withLook(doc, b, { hidden: !e.target.checked }))) return; if (!e.target.checked) setSelection(emptySel); }}
                      />
                      <span>{t('inspector.body.visible')}</span>
                    </label>
                    <label className={'insp-toggle-pill' + (look.ghost ? ' on' : '')} title={t('inspector.body.ghostTip')}>
                      <Checkbox
                        aria-label="Ghost pass-through"
                        checked={!!look.ghost}
                        onChange={e => commit(withLook(doc, b, { ghost: e.target.checked }))}
                      />
                      <span>{t('inspector.body.ghost')}</span>
                    </label>
                    <Button
                      type="button"
                      size="xs"
                      variant={locked ? 'secondary' : 'outline'}
                      className="h-6 px-2 text-[11px]"
                      aria-label={locked ? 'Unlock body' : 'Lock body'}
                      aria-pressed={locked}
                      data-body-lock-toggle
                      onClick={() => commit(withBodyLocked(doc, b, !locked))}
                    >
                      <Icon name={locked ? 'lock' : 'lock_open'} small />
                      {locked ? t('inspector.body.locked') : t('inspector.body.lock')}
                    </Button>
                    <label className={'insp-toggle-pill whitespace-nowrap' + (showBox ? ' on' : '')} title={t('inspector.body.showBoxTip')}>
                      <Checkbox
                        aria-label={t('inspector.body.showBoxAria')}
                        checked={showBox}
                        onChange={e => setShowBox(e.target.checked)}
                      />
                      <span>{t('inspector.box')}</span>
                    </label>
                  </div>
                  </div>
                </div>

                {/* Appearance (Collapsed by default for calm progressive disclosure — UX Overhaul #4) */}
                <div className="insp-group" data-body-appearance-disclosure="true">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-6 w-full justify-between px-0 text-xs font-semibold text-muted-foreground hover:text-foreground"
                    aria-expanded={bodyAppearanceOpen}
                    data-body-appearance-toggle="true"
                    onClick={() => setBodyAppearanceOpen(v => !v)}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Icon name={bodyAppearanceOpen ? 'expand_more' : 'chevron_right'} small />
                      <span>{t('inspector.body.appearance')}</span>
                    </span>
                    <span className="font-mono text-[11px] font-normal text-muted-foreground">{opacityPct}%</span>
                  </Button>
                  <div className="space-y-1.5 pt-1" hidden={!bodyAppearanceOpen}>
                    <div className="insp-swatch-row">
                      <span className="insp-label">{t('inspector.body.colour')}</span>
                      <span className="swatches" role="group" aria-label="Colour">
                        <button className={'swatch none' + (look.color ? '' : ' on')} aria-label="No colour" data-tip={t('inspector.colour.defaultGrey')} onClick={() => commit(withLook(doc, b, { color: undefined }))} />
                        {BODY_COLOURS.map(c => <button key={c} className={'swatch' + (look.color === c ? ' on' : '')} style={{ background: c }} aria-label={'Colour ' + c} onClick={() => commit(withLook(doc, b, { color: c }))} />)}
                        <label className="swatch pick" data-tip={t('inspector.colour.anyColour')} style={look.color && !(BODY_COLOURS as readonly string[]).includes(look.color) ? { background: look.color } : undefined}>
                          <input type="color" aria-label="Any colour" value={look.color ?? '#bcc0c7'} onChange={e => commit(withLook(doc, b, { color: e.target.value }))} />
                        </label>
                      </span>
                    </div>
                    <label className="insp-slider-row">
                      <span className="insp-label">{t('inspector.body.opacity')}</span>
                      <span className="kv-opacity">
                        <Slider
                          aria-label="Body opacity"
                          min={10}
                          max={100}
                          step={1}
                          value={opacityPct}
                          onChange={e => { const pct = Number(e.target.value); commit(withLook(doc, b, { opacity: pct >= 100 ? undefined : pct / 100 })); }}
                        />
                        <span className="mono">{opacityPct}%</span>
                      </span>
                    </label>
                  </div>
                </div>

                {/* Material & Physical Properties (Collapsed by default when a Face/Edge is selected — #432) */}
                <div className="insp-group" data-material-mass-disclosure="true">
                  {sel1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-6 w-full justify-between px-0 text-xs font-semibold text-muted-foreground hover:text-foreground"
                      aria-expanded={showMaterialMass}
                      data-material-mass-toggle="true"
                      onClick={() => setMaterialMassOpen(v => !v)}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Icon name={showMaterialMass ? 'expand_more' : 'chevron_right'} small />
                        <span className="truncate">{t('inspector.body.materialAndMass')}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground">{massSummaryText}</span>
                    </Button>
                  ) : (
                    <div className="insp-row-head">
                      <span className="insp-group-title">{t('inspector.body.materialAndMass')}</span>
                      <span
                        className="insp-density-tag"
                        aria-label="Material density"
                        title={idProv.material.densitySource ? t('inspector.material.densitySource', { source: idProv.material.densitySource, estimate: idProv.material.estimate ? t('inspector.material.catalogEstimate') : '' }) : undefined}
                      >
                        {idProv.material.densityGPerCm3 !== null ? `${idProv.material.densityGPerCm3} g/cm³` : translateMassSew(locale, 'mass.status.unknown')}
                      </span>
                    </div>
                  )}
                  <div className={sel1 ? 'space-y-1.5 pt-1' : 'space-y-1.5'} hidden={!showMaterialMass}>
                  {sel1 && (
                    <div className="insp-row-head">
                      <span className="insp-label">{t('inspector.body.materialAndMass')}</span>
                      <span
                        className="insp-density-tag"
                        aria-label="Material density"
                        title={idProv.material.densitySource ? t('inspector.material.densitySource', { source: idProv.material.densitySource, estimate: idProv.material.estimate ? t('inspector.material.catalogEstimate') : '' }) : undefined}
                      >
                        {idProv.material.densityGPerCm3 !== null ? `${idProv.material.densityGPerCm3} g/cm³` : translateMassSew(locale, 'mass.status.unknown')}
                      </span>
                    </div>
                  )}
                  <div className="insp-material-row">
                    <NativeSelect
                      aria-label="Material"
                      value={unresolved ? mat.unresolved ?? '' : own.id}
                      onChange={e => {
                        const id = e.target.value;
                        commit(withLook(doc, b, { material: id }));
                      }}
                    >
                      {unresolved && <option disabled value={mat.unresolved ?? ''}>{t('inspector.material.unresolved', { id: mat.unresolved ?? 'Invalid ID' })}</option>}
                      {MATERIALS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </NativeSelect>
                    {!unresolved && own.id !== material && (
                      <Button type="button" size="xs" variant="secondary" onClick={() => setMaterial(own.id)} data-tip={t('inspector.material.defaultTip')} data-tip-desc={t('inspector.material.defaultDesc')}>
                        {t('inspector.material.defaultBtn')}
                      </Button>
                    )}
                  </div>

                  <div className="insp-metrics">
                    <div className="insp-metric" aria-label={t('inspector.body.massStatusAria')}>
                      <span className="insp-metric-label">{t('inspector.mass')}</span>
                      <b className="insp-metric-val" aria-label={massState.status === 'pending' && !doc.bodies?.[b.key]?.physicalOverride ? t('inspector.body.massPendingAria') : undefined}>
                        {doc.bodies?.[b.key]?.physicalOverride
                          ? `${fmt(Math.round(doc.bodies[b.key].physicalOverride!.massKg * 1000 * 10) / 10)} g`
                          : massVal}
                      </b>
                    </div>
                    <div className="insp-metric">
                      <span className="insp-metric-label">{t('inspector.volume')}</span>
                      <b className="insp-metric-val" aria-label={b.volume === null && b.massRef !== undefined ? t('inspector.body.massPendingAria') : undefined}>{volVal}</b>
                    </div>
                    <div className="insp-metric" title={b.areaBasis === 'display mesh' ? t('inspector.body.areaBasisMesh') : t('inspector.body.areaBasisExact')}>
                      <span className="insp-metric-label">{t('inspector.body.surface')}</span>
                      <b className="insp-metric-val">{quantityText(area, fmt(Math.round(area)))} mm²</b>
                    </div>
                    <div className="insp-metric insp-metric-wide">
                      <span className="insp-metric-label">{t('inspector.comMm')}</span>
                      <b className="insp-metric-val">
                        {doc.bodies?.[b.key]?.physicalOverride?.centerOfMassLocal
                          ? doc.bodies[b.key].physicalOverride!.centerOfMassLocal!.map(v => fmt(Math.round(v * 100) / 100)).join(', ')
                          : comVal}
                      </b>
                    </div>
                    <div className="insp-metric insp-metric-wide" title={bb.basis === 'native' ? t('inspector.bounds.basisNativeMm') : t('inspector.bounds.basisMeshMm')}>
                      <span className="insp-metric-label">{t('inspector.bounds')}</span>
                      <b className="insp-metric-val">{boundsStr}</b>
                    </div>
                  </div>
                  <SilentLazyBoundary>
                    <Suspense fallback={null}>
                      <CotsPhysicalOverrideControls
                        doc={doc}
                        target={{ kind: 'body', bodyKey: b.key }}
                        calculatedMassKg={massState.status === 'included' ? massGToKg(massState.properties.mass) : undefined}
                        calculatedComMm={massState.status === 'included' ? massState.properties.centroid : undefined}
                        onCommitDoc={next => { commit(next); }}
                      />
                    </Suspense>
                  </SilentLazyBoundary>

                  {b.volume !== null && b.volumeBasis && (
                    <div className="kv warn" aria-label={t('inspector.body.volumeBasisAria')} title={t('inspector.body.volumeBasisMeshTitle')}>
                      {t('inspector.body.fromMesh')} <b>± {b.volumeBasis.bound === null ? '?' : quantityText(b.volumeBasis.bound, fmt(Math.round(b.volumeBasis.bound * 10) / 10))} mm³</b>
                    </div>
                  )}
                  {b.sweepFit && <div className="kv" aria-label="Sweep sampled deviation">{t('inspector.body.sweepFit')} <b>{sig3(b.sweepFit.sampledDeviationMM)} / {sig3(b.sweepFit.fitTargetMM)} mm</b></div>}
                  {b.filletFit && <div className="kv" aria-label="Fillet setback G1 fit" title={t('inspector.body.filletG1Tip', { u: b.filletFit.poleGrid[0], v: b.filletFit.poleGrid[1], gap: sig3(b.filletFit.maxEdgeGapMM) })}>{t('inspector.body.filletG1')} <b>{sig3(b.filletFit.maxNormalDevDeg)}° / {sig3(b.filletFit.angularBoundDeg)}°</b></div>}
                  {threadInfo && (
                    <>
                      <div className="kv">Part <b>{fastenerName(made!.values, fastenerSizes)}</b></div>
                      <div className="kv">Thread <b>M{threadInfo.d}×{threadInfo.pitch} {threadInfo.hand} · {threadInfo.internal ? 'internal' : 'external'}</b></div>
                      <div className="kv muted cad-scope-row"><span>{t('inspector.body.cosmeticThread')}</span><InfoTip title={t('inspector.body.cosmeticThread')} desc={t('inspector.body.cosmeticThreadDesc')} auditId="cosmetic-thread-note" auditKind="disclaimer" /></div>
                    </>
                  )}
                  {bodyPf && pfStatus && (
                    <>
                      <div className="kv" aria-label="Body Print Face">
                        <span>{t('inspector.face.printFace')} <b className={pfStatus.seated ? undefined : 'warn'}>{pfStatus.bodySummary}</b></span>
                        {changes.printFace && (
                          <Button type="button" size="xs" variant="secondary" aria-label="Reset body Print Face" onClick={() => changes.printFace!.reset(b)}>{t('inspector.printFace.reset')}</Button>
                        )}
                      </div>
                      {pfStatus.warningDetail && <div className="hint warn" role="alert" aria-label="Body Print Face Warning">{pfStatus.warningDetail}</div>}
                    </>
                  )}
                  {b.notes && b.notes.length > 0 && (!b.sheet || b.notes.length <= 1) && b.notes.map((n, k) => <div key={k} className={'hint' + (n.warning ? ' warn' : ' muted')} aria-label="Generator note">{n.warning && <Icon name="warning" small />} {n.text}</div>)}
                  {b.sheet && <div className="kv"><span>K <b>{b.sheet.bendTable ? `bend table ${b.sheet.bendTable}` : b.sheet.kFactor}</b></span><label className="ghost small" data-tip={t('inspector.body.bendTable')} data-tip-desc={t('inspector.body.bendTableDesc')}>{t('inspector.body.bendTableBtn')}<input type="file" accept=".json,application/json" aria-label="Bend table file" style={{ display: 'none' }} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void loadBendTable(b, file); }} /></label></div>}
                  {b.flat && <div className="kv"><span>{t('inspector.body.flatPattern')} <b>{fmt(Math.round(b.flat.box.max[0] * 100) / 100)} × {fmt(Math.round(b.flat.box.max[1] * 100) / 100)}</b></span><Button type="button" size="xs" variant="secondary" aria-label="Show the flat pattern" data-tip={t('inspector.body.flatPattern')} data-tip-desc={t('inspector.body.flatPatternDesc')} onClick={() => setFlatView(b.key)}>{t('inspector.body.flatPatternBtn')}</Button></div>}
                  {b.cutPiece && <div className="kv"><span>{t('inspector.body.cutList')} <b>{fmt(Math.round(b.cutPiece.axisLength * 100) / 100)} mm</b></span><Button type="button" size="xs" variant="secondary" aria-label="Show the cut list" data-tip={t('inspector.body.cutList')} data-tip-desc={t('inspector.body.cutListDesc')} onClick={() => setCutListView(true)}>{t('inspector.body.cutList')}</Button></div>}
                  {b.pieces && <div className="kv"><span>{t('inspector.body.pieces')} <b>{b.pieces}</b></span><Button type="button" size="xs" variant="secondary" aria-label="Separate the pieces" data-tip={t('inspector.body.separate')} data-tip-desc={t('inspector.body.separateDesc')} onClick={() => separate(b)}>{t('inspector.body.separate')}</Button></div>}
                  </div>
                </div>

                {/* Advanced Engineering & Diagnostics Accordions */}
                <div className="insp-disclosures">
                  {massState.status === 'included' && (() => {
                    const mp = massState.properties;
                    const I = inertiaAt === 'origin' ? inertiaAbout(mp.inertia, mp.mass, mp.centroid, [0, 0, 0]) : mp.inertia;
                    const Isi = inertiaGmm2ToKgM2(I);
                    return (
                      <details className="insp-accordion body-inertia" onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
                        <summary>{t('inspector.body.inertiaDetails')}</summary>
                        <div className="insp-accordion-body">
                          {b.massMethod && <div className="kv" aria-label={t('inspector.body.massMethodAria')}>{t('inspector.diag.massMethod')} <b>{b.massMethod}</b></div>}
                          {idProv.material.densityKgPerM3 !== null && <div className="kv muted" aria-label={t('inspector.body.densitySiAria')}>{t('inspector.diag.densitySi')} <b>{idProv.material.densityKgPerM3} kg/m³</b></div>}
                          <label className="kv"><span>{t('inspector.diag.inertia')}</span><NativeSelect aria-label={t('inspector.body.inertiaAboutAria')} className="w-[150px]" value={inertiaAt} onChange={e => setInertiaAt(e.target.value as 'centre' | 'origin')}><option value="centre">{t('inspector.diag.aboutCom')}</option><option value="origin">{t('inspector.diag.aboutOrigin')}</option></NativeSelect></label>
                          <div className="kv inertia" aria-label={t('inspector.body.momentsOfInertiaAria')}>Ixx Iyy Izz <b>{[0, 1, 2].map(k => sig3(I[k][k])).join(' · ')} g·mm²</b></div>
                          <div className="kv inertia muted">Ixy Iyz Ixz <b>{[[0, 1], [1, 2], [0, 2]].map(([i, j]) => sig3(I[i][j], Math.max(I[0][0], I[1][1], I[2][2]))).join(' · ')}</b></div>
                          <div className="kv inertia muted" aria-label={t('inspector.body.massSiAria')}>{t('inspector.diag.massSi')} <b>{sig3(massGToKg(mp.mass))} kg</b></div>
                          <div className="kv inertia muted" aria-label={t('inspector.body.inertiaSiAria')}>Ixx..Izz SI <b>{[0, 1, 2].map(k => Isi[k][k].toExponential(2)).join(' · ')} kg·m²</b></div>
                        </div>
                      </details>
                    );
                  })()}
                  {b.sheet && b.notes && b.notes.length > 1 && (
                    <details className="insp-accordion body-inertia" data-sheet-notes onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
                      <summary>{t('inspector.body.sheetBendNotes', { count: b.notes.length })}</summary>
                      <div className="insp-accordion-body">
                        {b.notes.map((n, k) => <div key={k} className={'hint' + (n.warning ? ' warn' : ' muted')} aria-label="Generator note">{n.warning && <Icon name="warning" small />} {localizeBodyNoteText(n.text, t)}</div>)}
                      </div>
                    </details>
                  )}
                  <details className="insp-accordion body-inertia" onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
                    <summary>{t('inspector.body.diagnostics')}</summary>
                    <div className="insp-accordion-body">
                      <div className="kv" aria-label={t('inspector.body.identityAria')} title={t('inspector.diag.identityTip', { bodyKey: idProv.bodyKey, featureRef: idProv.featureRef, lookKey: idProv.lookKey })}>{t('inspector.diag.identity')} <b>{idProv.bodyKey} · {idProv.featureRef}</b></div>
                      <div className="kv" aria-label={t('inspector.body.unitsAria')} title={t('inspector.diag.unitsTip', { applied: idProv.units.appliedSystem, source: idProv.units.sourceUnit })}>{t('inspector.diag.units')} <b>{idProv.units.summary}</b></div>
                      <div className="kv muted" aria-label={t('inspector.body.nativeBoundariesAria')}>{nativeBoundaryLabel(b, (k, vars) => t(k, vars))}</div>
                      <div className="kv">{t('inspector.diag.meshFaces')} <b>{b.mesh.faces.length}</b></div>
                      <PointTest mesh={b.mesh} />
                    </div>
                  </details>
                </div>
              </div>
    </>
  );
}
