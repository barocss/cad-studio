import { bodyTopologyLabel, nativeBoundaryLabel } from './bodyTopologyLabel';
import { Suspense, useState, type Dispatch, type SetStateAction } from 'react';
import { readCustomBodyDensity } from './massSummary';
import { SilentLazyBoundary } from '../app/resilientLazy';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Selection } from '@barocss/cad-model/app';
import { BODY_COLOURS, withLook } from '@barocss/cad-model/app';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { formatBodyTopologyName } from './BodyBrowserRows';
import { inertiaGmm2ToKgM2, massGToKg, inertiaAbout, sig3, fastenerName } from '@barocss/cad-model/app';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { emptySel } from '../app/studioConstants';
import { withBodyLocked } from '../app/multiBodyActions';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  InspectorAccordion,
  InspectorDisclosure,
  InspectorFieldRow,
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatTreeFeatureLabel, translateNodeChoiceLabel } from '../i18n/fieldsRibbonI18n';
import { formatFlatPatternDimensionMm } from '../sheet/flatPatternModalI18n';
import { Slider } from '@/components/ui/slider';
import { PointTest } from './PointTest';
import { Icon } from './atoms';
import { InfoTip } from './InfoTip';
import { quantityText } from './quantityText';
import { translateMassSew } from '../i18n/surfaceMassI18n';
import { CotsPhysicalOverrideControls } from './SelectionInspector';
import { MeshToBrepConversionCard, type MeshQuickActionId } from './MeshToBrepConversionCard';
import { isMeshFacetedBody } from './meshToBrepFlowModel';
import {
  findAllPromotableDirectNodes,
  resolveOutputKeyForBody,
  runFreezeHistory,
  runPromoteDirectNode,
} from './directHistoryBridgePanelModel';

export interface SelectionSingleBodyCardProps {
  changes: {
    commit(next: StudioDoc): boolean;
    setSelection: Dispatch<SetStateAction<Selection>>;
    edgesToCurves(): void;
    loadBendTable(body: BodyResult, file?: File): Promise<void>;
    setFlatView(key: string): void;
    unfoldedSheetKeys?: ReadonlySet<string>;
    toggleSheetUnfold3D?(key: string): void;
    setCutListView(open: boolean): void;
    separate(body: BodyResult): void;
    printFace?: { apply(body: BodyResult, faceIndex: number): void; reset(body: BodyResult): void };
    onRunMeshCommand?(commandId: MeshQuickActionId, body?: BodyResult): void;
  };
  showMeshWireframe?: boolean;
  onToggleMeshWireframe?: () => void;
  t: import('../i18n/StudioLocaleContext').StudioTranslateFn;
  locale: import('../i18n/studioI18n').StudioLocale;
  setBodyDetailsOpen: Dispatch<SetStateAction<boolean>>;
  bodyAppearanceOpen: boolean;
  setBodyAppearanceOpen: Dispatch<SetStateAction<boolean>>;
  setMaterialMassOpen: Dispatch<SetStateAction<boolean>>;
  doc: StudioDoc;
  material: string;
  setMaterial: Dispatch<SetStateAction<string>>;
  showBox: boolean;
  setShowBox: Dispatch<SetStateAction<boolean>>;
  inertiaAt: 'centre' | 'origin';
  setInertiaAt: Dispatch<SetStateAction<'centre' | 'origin'>>;
  commit: (next: StudioDoc) => boolean;
  setSelection: Dispatch<SetStateAction<Selection>>;
  loadBendTable: (body: BodyResult, file?: File) => Promise<void>;
  setFlatView: (key: string) => void;
  setCutListView: (open: boolean) => void;
  separate: (body: BodyResult) => void;
  sel1:
    | { kind: 'face'; body: BodyResult; face: import('@barocss/cad-model/engine').DisplayFace; edge?: undefined }
    | { kind: 'edge'; body: BodyResult; edge: import('@barocss/cad-model/engine').DisplayEdge; face?: undefined }
    | null;
  localizeBodyNoteText: (raw: string, translate: import('../i18n/StudioLocaleContext').StudioTranslateFn) => string;
  b: BodyResult;
  allBodies?: readonly BodyResult[];
  bb: import('@barocss/cad-model/doc').BoundsWithBasis;
  look: import('@barocss/cad-model/doc').BodyLook;
  locked: boolean;
  area: number;
  mat: {
    material: import('@barocss/cad-model/doc/materials').MaterialData | { id: string; label: string; density: number };
    assumed: boolean;
    unresolved: string | undefined;
    invalid: boolean;
  };
  own: import('@barocss/cad-model/doc/materials').MaterialData | { id: string; label: string; density: number };
  unresolved: boolean;
  massState: import('./massSummary').BodyMassClassification;
  idProv: import('@barocss/cad-model/app').BodyIdentityProvenance;
  opacityPct: number;
  boundsStr: string;
  massVal: string;
  volVal: string;
  comVal: string;
  made: import('@barocss/cad-model/doc').Made | undefined;
  fastenerSizes: Readonly<Record<string, import('@barocss/cad-model/app').FastenerSize>>;
  threadInfo: { d: number; pitch: number; hand: 'right'; length: number; internal: boolean } | null;
  bodyPf: import('@barocss/cad-model/doc').PrintFaceRef | undefined;
  pfStatus: import('./selectionInspectorHelpers').PrintFaceUiStatus | null;
  showBodyDetails: boolean;
  showMaterialMass: boolean;
  massSummaryText: string;
}

function formatSentenceTitle(raw: string): string {
  return raw === 'BODY' ? 'Body' : raw;
}

export function SelectionSingleBodyCard(props: SelectionSingleBodyCardProps) {
  const {
    changes,
    t,
    locale,
    setBodyDetailsOpen,
    bodyAppearanceOpen,
    setBodyAppearanceOpen,
    setMaterialMassOpen,
    doc,
    material,
    setMaterial,
    showBox,
    setShowBox,
    inertiaAt,
    setInertiaAt,
    commit,
    setSelection,
    loadBendTable,
    setFlatView,
    setCutListView,
    separate,
    sel1,
    localizeBodyNoteText,
    b,
    allBodies,
    bb,
    look,
    locked,
    area,
    mat,
    own,
    unresolved,
    massState,
    idProv,
    opacityPct,
    boundsStr,
    massVal,
    volVal,
    comVal,
    made,
    fastenerSizes,
    threadInfo,
    bodyPf,
    pfStatus,
    showBodyDetails,
    showMaterialMass,
    massSummaryText,
    showMeshWireframe,
    onToggleMeshWireframe,
  } = props;

  const displayBodyName = formatTreeFeatureLabel(
    formatBodyTopologyName(formatStudioBodyName(doc, b, allBodies, locale), b, t('common.surface')),
    locale,
  );

  const bodyDetailsContent = (
    <div className="flex flex-col gap-2">
      <InspectorFieldRow
        label={t('inspector.body.name')}
      >
        <div className="flex items-center gap-1.5">
          <Input
            aria-label={t('inspector.body.nameAria')}
            className="h-8 flex-1 text-[12px]"
            key={b.key + displayBodyName}
            defaultValue={displayBodyName}
            onKeyDown={e => {
              if (e.key === 'Enter') e.currentTarget.blur();
              e.stopPropagation();
            }}
            onBlur={e => {
              const v = e.currentTarget.value.trim();
              if (!v) {
                e.currentTarget.value = displayBodyName;
                return;
              }
              if (v !== displayBodyName) commit(withLook(doc, b, { name: v }));
            }}
          />
          <span className="insp-pill shrink-0" aria-label={t('inspector.body.topologyAria')}>
            {bodyTopologyLabel(b, t)}
          </span>
        </div>
      </InspectorFieldRow>
      <div className="insp-toggle-bar" role="group" aria-label={t('inspector.body.visibilityTogglesAria')}>
        <label className={'insp-toggle-pill' + (!look.hidden ? ' on' : '')}>
          <Checkbox
            checked={!look.hidden}
            aria-label={t('inspector.body.visible')}
            onChange={e => {
              if (!commit(withLook(doc, b, { hidden: !e.target.checked }))) return;
              if (!e.target.checked) setSelection(emptySel);
            }}
          />
          <span>{t('inspector.body.visible')}</span>
        </label>
        <label className={'insp-toggle-pill' + (look.ghost ? ' on' : '')} title={t('inspector.body.ghostTip')}>
          <Checkbox
            aria-label={t('tree.ghostPassThrough')}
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
          aria-label={locked ? t('tree.unlockBody') : t('tree.lockBody')}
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
  );

  const customDensity = readCustomBodyDensity(doc, b);
  const [customDensityDraft, setCustomDensityDraft] = useState<string | null>(null);
  const [customDensityError, setCustomDensityError] = useState<string | null>(null);
  const effectiveDensityDisplay = customDensity ?? idProv.material.densityGPerCm3;

  const commitCustomDensity = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setCustomDensityDraft(null);
      setCustomDensityError(null);
      if (customDensity !== undefined) {
        commit(withLook(doc, b, { customDensityGCm3: undefined } as Parameters<typeof withLook>[2]));
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 30) {
      setCustomDensityError(t('inspector.material.customDensityRangeErr'));
      return;
    }
    setCustomDensityError(null);
    setCustomDensityDraft(null);
    commit(withLook(doc, b, { customDensityGCm3: Math.round(parsed * 1000) / 1000 } as Parameters<typeof withLook>[2]));
  };

  const densityBadge = (
    <span
      className="insp-density-tag"
      aria-label={t('sbc.aria.materialDensity')}
      title={
        customDensity !== undefined
          ? t('inspector.material.customDensityTitle', { density: customDensity })
          : idProv.material.densitySource
          ? t('inspector.material.densitySource', {
              source: idProv.material.densitySource,
              estimate: idProv.material.estimate ? t('inspector.material.catalogEstimate') : '',
            })
          : undefined
      }
    >
      {effectiveDensityDisplay !== null
        ? `${effectiveDensityDisplay} g/cm³`
        : translateMassSew(locale, 'mass.status.unknown')}
    </span>
  );

  const materialMassContent = (
    <div className="flex flex-col gap-2">
      {sel1 && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted-foreground">{t('inspector.material.densityLabel')}</span>
          {densityBadge}
        </div>
      )}
      <div className="insp-material-row flex items-center gap-1.5">
        <Select
          value={unresolved ? `unresolved:${mat.unresolved ?? 'invalid'}` : own.id}
          onValueChange={id => {
            if (id.startsWith('unresolved:')) return;
            setCustomDensityDraft(null);
            setCustomDensityError(null);
            commit(withLook(doc, b, { material: id, customDensityGCm3: undefined } as Parameters<typeof withLook>[2]));
          }}
        >
          <SelectTrigger aria-label={t('inspector.material.selectAria')} className="h-8 flex-1 min-w-0 text-[12px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {unresolved && (
              <SelectItem disabled value={`unresolved:${mat.unresolved ?? 'invalid'}`}>
                {t('inspector.material.unresolved', { id: mat.unresolved ?? 'Invalid ID' })}
              </SelectItem>
            )}
            {MATERIALS.map(m => (
              <SelectItem key={m.id} value={m.id}>
                {translateNodeChoiceLabel(locale, m.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!unresolved && (own.id !== material || customDensity !== undefined || customDensityError !== null) && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => {
              setCustomDensityDraft(null);
              setCustomDensityError(null);
              commit(withLook(doc, b, { material: undefined, customDensityGCm3: undefined } as Parameters<typeof withLook>[2]));
            }}
            data-tip={t('inspector.material.defaultTip')}
            data-tip-desc={t('inspector.material.defaultDesc')}
          >
            {t('inspector.material.defaultBtn')}
          </Button>
        )}
      </div>
      <div className="flex items-center gap-1.5" data-custom-density-row="true">
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {t('inspector.material.customDensity')}
        </span>
        <Input
          type="text"
          inputMode="decimal"
          aria-label={t('inspector.material.customDensityAria')}
          data-custom-density-input="true"
          className="h-7 min-w-0 flex-1 text-right font-mono text-[12px]"
          placeholder={idProv.material.densityGPerCm3 !== null ? String(idProv.material.densityGPerCm3) : '2.7'}
          value={customDensityDraft ?? (customDensity !== undefined ? String(customDensity) : '')}
          onChange={e => {
            setCustomDensityDraft(e.target.value);
            if (customDensityError) setCustomDensityError(null);
          }}
          onBlur={() => {
            if (customDensityDraft !== null) commitCustomDensity(customDensityDraft);
          }}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commitCustomDensity(e.currentTarget.value);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setCustomDensityDraft(null);
              setCustomDensityError(null);
            }
          }}
        />
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">g/cm³</span>
        {customDensity !== undefined && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('inspector.material.resetDensityAria')}
            onClick={() => commitCustomDensity('')}
          >
            <Icon name="undo" small />
          </Button>
        )}
      </div>
      {customDensityError && (
        <div className="text-[11px] text-destructive" role="alert">
          {customDensityError}
        </div>
      )}

      <MetricGrid>
        <MetricCard
          aria-label={t('inspector.body.massStatusAria')}
          label={t('inspector.mass')}
          value={
            <span
              aria-label={
                massState.status === 'pending' && !doc.bodies?.[b.key]?.physicalOverride
                  ? t('inspector.body.massPendingAria')
                  : undefined
              }
            >
              {doc.bodies?.[b.key]?.physicalOverride
                ? `${fmt(Math.round(doc.bodies[b.key].physicalOverride!.massKg * 1000 * 10) / 10)} g`
                : massVal}
            </span>
          }
        />
        <MetricCard
          label={t('inspector.volume')}
          value={
            <span aria-label={b.volume === null && b.massRef !== undefined ? t('inspector.body.massPendingAria') : undefined}>
              {volVal}
            </span>
          }
        />
        <MetricCard
          title={b.areaBasis === 'display mesh' ? t('inspector.body.areaBasisMesh') : t('inspector.body.areaBasisExact')}
          label={t('inspector.body.surface')}
          value={`${quantityText(area, fmt(Math.round(area)))} mm²`}
        />
        <MetricCard
          label={t('inspector.comMm')}
          value={
            doc.bodies?.[b.key]?.physicalOverride?.centerOfMassLocal
              ? doc.bodies[b.key].physicalOverride!.centerOfMassLocal!.map(v => fmt(Math.round(v * 100) / 100)).join(', ')
              : comVal
          }
        />
        <MetricCard
          wide
          title={bb.basis === 'native' ? t('inspector.bounds.basisNativeMm') : t('inspector.bounds.basisMeshMm')}
          label={t('inspector.bounds')}
          value={boundsStr}
        />
      </MetricGrid>

      <SilentLazyBoundary>
        <Suspense fallback={null}>
          <CotsPhysicalOverrideControls
            doc={doc}
            target={{ kind: 'body', bodyKey: b.key }}
            calculatedMassKg={massState.status === 'included' ? massGToKg(massState.properties.mass) : undefined}
            calculatedComMm={massState.status === 'included' ? massState.properties.centroid : undefined}
            onCommitDoc={next => {
              commit(next);
            }}
          />
        </Suspense>
      </SilentLazyBoundary>

      {b.volume !== null && b.volumeBasis && (
        <div className="kv warn" aria-label={t('inspector.body.volumeBasisAria')} title={t('inspector.body.volumeBasisMeshTitle')}>
          {t('inspector.body.fromMesh')}{' '}
          <b>± {b.volumeBasis.bound === null ? '?' : quantityText(b.volumeBasis.bound, fmt(Math.round(b.volumeBasis.bound * 10) / 10))} mm³</b>
        </div>
      )}
      {b.sweepFit && (
        <div className="kv" aria-label={t('sbc.aria.sweepFit')}>
          {t('inspector.body.sweepFit')} <b>{sig3(b.sweepFit.sampledDeviationMM)} / {sig3(b.sweepFit.fitTargetMM)} mm</b>
        </div>
      )}
      {b.filletFit && (
        <div
          className="kv"
          aria-label={t('sbc.aria.filletFit')}
          title={t('inspector.body.filletG1Tip', {
            u: b.filletFit.poleGrid[0],
            v: b.filletFit.poleGrid[1],
            gap: sig3(b.filletFit.maxEdgeGapMM),
          })}
        >
          {t('inspector.body.filletG1')} <b>{sig3(b.filletFit.maxNormalDevDeg)}° / {sig3(b.filletFit.angularBoundDeg)}°</b>
        </div>
      )}
      {threadInfo && (
        <>
          <div className="kv">
            {t('sbc.label.part')} <b>{fastenerName(made!.values, fastenerSizes)}</b>
          </div>
          <div className="kv">
            {t('sbc.label.thread')} <b>M{threadInfo.d}×{threadInfo.pitch} {threadInfo.hand} · {threadInfo.internal ? t('sbc.thread.internal') : t('sbc.thread.external')}</b>
          </div>
          <div className="kv muted cad-scope-row">
            <span>{t('inspector.body.cosmeticThread')}</span>
            <InfoTip
              title={t('inspector.body.cosmeticThread')}
              desc={t('inspector.body.cosmeticThreadDesc')}
              auditId="cosmetic-thread-note"
              auditKind="disclaimer"
            />
          </div>
        </>
      )}
      {bodyPf && pfStatus && (
        <>
          <div className="kv" aria-label={t('sbc.aria.bodyPrintFace')}>
            <span>
              {t('inspector.face.printFace')} <b className={pfStatus.seated ? undefined : 'warn'}>{pfStatus.bodySummary}</b>
            </span>
            {changes.printFace && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                aria-label={t('sbc.aria.resetBodyPrintFace')}
                onClick={() => changes.printFace!.reset(b)}
              >
                {t('inspector.printFace.reset')}
              </Button>
            )}
          </div>
          {pfStatus.warningDetail && (
            <div className="hint warn" role="alert" aria-label={t('sbc.aria.bodyPrintFaceWarning')}>
              {pfStatus.warningDetail}
            </div>
          )}
        </>
      )}
      {b.notes &&
        b.notes.length > 0 &&
        (!b.sheet || b.notes.length <= 1) &&
        b.notes.map((n, k) => (
          <div key={k} className={'hint' + (n.warning ? ' warn' : ' muted')} aria-label={t('sbc.aria.generatorNote')}>
            {n.warning && <Icon name="warning" small />} {localizeBodyNoteText(n.text, t)}
          </div>
        ))}
      {b.sheet && (
        <div className="kv">
          <span>
            K <b>{b.sheet.bendTable ? t('inspector.body.bendTableRef', { name: b.sheet.bendTable }) : b.sheet.kFactor}</b>
          </span>
          <label className="ghost small inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap px-1.5" data-tip={t('inspector.body.bendTable')} data-tip-desc={t('inspector.body.bendTableDesc')}>
            {t('inspector.body.bendTableBtn')}
            <input
              type="file"
              accept=".json,application/json"
              aria-label={t('sbc.aria.bendTableFile')}
              style={{ display: 'none' }}
              onChange={e => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                void loadBendTable(b, file);
              }}
            />
          </label>
        </div>
      )}
      {b.flat && (
        <div className="kv flex-wrap gap-1.5">
          <span>
            {t('inspector.body.flatPattern')} <b>{formatFlatPatternDimensionMm(b.flat.box.max[0] - (b.flat.box.min?.[0] ?? 0))} × {formatFlatPatternDimensionMm(b.flat.box.max[1] - (b.flat.box.min?.[1] ?? 0))} mm</b>
          </span>
          <div className="flex items-center gap-1">
            {changes.toggleSheetUnfold3D && (() => {
              const isUnfolded3D = Boolean(changes.unfoldedSheetKeys?.has(b.key));
              return (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  aria-pressed={isUnfolded3D}
                  data-sheet-unfold-3d-toggle={b.key}
                  data-tip={isUnfolded3D ? t('inspector.body.refold3dBtn') : t('inspector.body.unfold3dBtn')}
                  data-tip-desc={t('inspector.body.unfold3dDesc')}
                  className={isUnfolded3D ? 'border-primary bg-primary/15 text-primary' : ''}
                  onClick={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    changes.toggleSheetUnfold3D?.(b.key);
                  }}
                >
                  {isUnfolded3D ? t('inspector.body.refold3dBtn') : t('inspector.body.unfold3dBtn')}
                </Button>
              );
            })()}
            <Button
              type="button"
              size="xs"
              variant="secondary"
              aria-label={t('sbc.aria.showFlatPattern')}
              data-tip={t('inspector.body.flatPattern')}
              data-tip-desc={t('inspector.body.flatPatternDesc')}
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                setFlatView(b.key);
              }}
            >
              {t('inspector.body.flatPatternBtn')}
            </Button>
          </div>
        </div>
      )}
      {b.cutPiece && (
        <div className="kv">
          <span>
            {t('inspector.body.cutList')} <b>{fmt(Math.round(b.cutPiece.axisLength * 100) / 100)} mm</b>
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            aria-label={t('sbc.aria.showCutList')}
            data-tip={t('inspector.body.cutList')}
            data-tip-desc={t('inspector.body.cutListDesc')}
            onClick={() => setCutListView(true)}
          >
            {t('inspector.body.cutList')}
          </Button>
        </div>
      )}
      {b.pieces && (
        <div className="kv">
          <span>
            {t('inspector.body.pieces')} <b>{b.pieces}</b>
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            aria-label={t('sbc.aria.separatePieces')}
            data-tip={t('inspector.body.separate')}
            data-tip-desc={t('inspector.body.separateDesc')}
            onClick={() => separate(b)}
          >
            {t('inspector.body.separate')}
          </Button>
        </div>
      )}
    </div>
  );

  const promotableList = findAllPromotableDirectNodes(doc);
  const latestPromotable = promotableList.length > 0 ? promotableList[promotableList.length - 1] : null;
  const resolvedOutputKey = resolveOutputKeyForBody(doc, b);
  const outRef = resolvedOutputKey ? doc.outputs[resolvedOutputKey] : undefined;
  // Only offer top-of-inspector Freeze History alongside active Direct Modeling promotable edits (#1396);
  // parametric solid/boolean bodies remain live-regenerated and expose Freeze History via context menu.
  const canFreezeBodyHistory = Boolean(
    latestPromotable
    && resolvedOutputKey
    && outRef
    && doc.nodes[outRef.node]?.kind !== 'base-feature'
    && !isMeshFacetedBody(doc, b),
  );

  return (
    <div key={b.key} className="insp-single-body flex flex-col">
      {/* 0. Imported Faceted Mesh -> Editable B-Rep Conversion Proposal (#1062) */}
      {isMeshFacetedBody(doc, b) && (
        <MeshToBrepConversionCard
          doc={doc}
          body={b}
          commit={commit}
          setSelection={setSelection}
          showMeshWireframe={showMeshWireframe}
          onToggleMeshWireframe={onToggleMeshWireframe}
          onRunMeshCommand={changes.onRunMeshCommand}
        />
      )}

      {/* 0b. Main-Workspace Direct History Actions: Promote & Freeze (#1061) */}
      {!sel1 && (latestPromotable || canFreezeBodyHistory) && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5" data-body-direct-history-actions="true">
          {latestPromotable && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-direct-promote-btn="true"
              onClick={() => {
                const next = runPromoteDirectNode(doc, latestPromotable.index, latestPromotable.defaultParamName);
                commit(next);
              }}
            >
              {t('directMain.promoteBtn', { param: latestPromotable.defaultParamName })}
            </Button>
          )}
          {canFreezeBodyHistory && resolvedOutputKey && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-direct-freeze-btn="true"
              onClick={() => {
                const frozen = runFreezeHistory(doc, resolvedOutputKey);
                if (commit(frozen.doc)) {
                  setSelection({ faces: [], edges: [], bodies: [0] });
                }
              }}
            >
              {t('directMain.freezeBtn')}
            </Button>
          )}
        </div>
      )}

      {/* 1. Body Identity & Visibility */}
      {sel1 ? (
        <InspectorDisclosure
          data-body-details-disclosure="true"
          toggleDataAttr={{ 'data-body-details-toggle': 'true' }}
          title={formatSentenceTitle(t('inspector.body.title'))}
          summaryValue={displayBodyName}
          open={showBodyDetails}
          onToggle={() => setBodyDetailsOpen(v => !v)}
        >
          {bodyDetailsContent}
        </InspectorDisclosure>
      ) : (
        <div className="pb-2.5" data-body-details-disclosure="true">
          {bodyDetailsContent}
        </div>
      )}

      {/* 2. Appearance */}
      <InspectorDisclosure
        data-body-appearance-disclosure="true"
        toggleDataAttr={{ 'data-body-appearance-toggle': 'true' }}
        title={t('inspector.body.appearance')}
        summaryValue={`${opacityPct}%`}
        open={bodyAppearanceOpen}
        onToggle={() => setBodyAppearanceOpen(v => !v)}
      >
        <div className="kv kv-swatch-row">
          <span>{t('inspector.body.colour')}</span>
          <span className="swatches" role="group" aria-label={t('sbc.aria.colourGroup')}>
            <button
              className={'swatch none' + (look.color ? '' : ' on')}
              aria-label={t('sbc.aria.noColour')}
              data-tip={t('inspector.colour.defaultGrey')}
              onClick={() => commit(withLook(doc, b, { color: undefined }))}
            />
            {BODY_COLOURS.map(c => (
              <button
                key={c}
                className={'swatch' + (look.color === c ? ' on' : '')}
                style={{ background: c }}
                aria-label={t('sbc.aria.colourSwatch', { color: c })}
                onClick={() => commit(withLook(doc, b, { color: c }))}
              />
            ))}
            <label
              className="swatch pick"
              data-tip={t('inspector.colour.anyColour')}
              style={
                look.color && !(BODY_COLOURS as readonly string[]).includes(look.color) ? { background: look.color } : undefined
              }
            >
              <input
                type="color"
                aria-label={t('sbc.aria.anyColour')}
                value={look.color ?? '#bcc0c7'}
                onChange={e => commit(withLook(doc, b, { color: e.target.value }))}
              />
            </label>
          </span>
        </div>
        <label className="insp-slider-row">
          <span className="insp-label">{t('inspector.body.opacity')}</span>
          <span className="kv-opacity">
            <Slider
              aria-label={t('inspector.body.opacity')}
              min={5}
              max={100}
              step={1}
              value={opacityPct}
              onChange={e => {
                const pct = Math.max(5, Math.min(100, Number(e.target.value) || 100));
                commit(withLook(doc, b, { opacity: pct >= 100 ? undefined : pct / 100 }));
              }}
            />
            <span className="mono">{opacityPct}%</span>
          </span>
        </label>
      </InspectorDisclosure>

      {/* 3. Material & Mass */}
      {sel1 ? (
        <InspectorDisclosure
          data-material-mass-disclosure="true"
          toggleDataAttr={{ 'data-material-mass-toggle': 'true' }}
          title={t('inspector.body.materialAndMass')}
          summaryValue={massSummaryText}
          open={showMaterialMass}
          onToggle={() => setMaterialMassOpen(v => !v)}
        >
          {materialMassContent}
        </InspectorDisclosure>
      ) : (
        <InspectorSection
          className="border-t border-border/70 pt-2.5 pb-2.5"
          data-material-mass-disclosure="true"
          title={t('inspector.body.materialAndMass')}
          meta={densityBadge}
        >
          {materialMassContent}
        </InspectorSection>
      )}

      {/* 4. Unified Hairline Accordions: Inertia details, Sheet notes, Diagnostics */}
      {massState.status === 'included' &&
        (() => {
          const mp = massState.properties;
          const I = inertiaAt === 'origin' ? inertiaAbout(mp.inertia, mp.mass, mp.centroid, [0, 0, 0]) : mp.inertia;
          const Isi = inertiaGmm2ToKgM2(I);
          return (
            <InspectorAccordion
              className="body-inertia"
              summary={t('inspector.body.inertiaDetails')}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
              }}
            >
              {b.massMethod && (
                <div className="kv" aria-label={t('inspector.body.massMethodAria')}>
                  {t('inspector.diag.massMethod')} <b>{b.massMethod}</b>
                </div>
              )}
              {idProv.material.densityKgPerM3 !== null && (
                <div className="kv muted" aria-label={t('inspector.body.densitySiAria')}>
                  {t('inspector.diag.densitySi')} <b>{idProv.material.densityKgPerM3} kg/m³</b>
                </div>
              )}
              <div className="kv">
                <span>{t('inspector.diag.inertia')}</span>
                <Select
                  value={inertiaAt}
                  onValueChange={v => setInertiaAt(v as 'centre' | 'origin')}
                >
                  <SelectTrigger size="sm" aria-label={t('inspector.body.inertiaAboutAria')} className="h-7 w-[144px] text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="centre">{t('inspector.diag.aboutCom')}</SelectItem>
                    <SelectItem value="origin">{t('inspector.diag.aboutOrigin')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="kv inertia" aria-label={t('inspector.body.momentsOfInertiaAria')}>
                Ixx Iyy Izz <b>{[0, 1, 2].map(k => sig3(I[k][k])).join(' · ')} g·mm²</b>
              </div>
              <div className="kv inertia muted">
                Ixy Iyz Ixz{' '}
                <b>{[[0, 1], [1, 2], [0, 2]].map(([i, j]) => sig3(I[i][j], Math.max(I[0][0], I[1][1], I[2][2]))).join(' · ')}</b>
              </div>
              <div className="kv inertia muted" aria-label={t('inspector.body.massSiAria')}>
                {t('inspector.diag.massSi')} <b>{sig3(massGToKg(mp.mass))} kg</b>
              </div>
              <div className="kv inertia muted" aria-label={t('inspector.body.inertiaSiAria')}>
                Ixx..Izz SI <b>{[0, 1, 2].map(k => Isi[k][k].toExponential(2)).join(' · ')} kg·m²</b>
              </div>
            </InspectorAccordion>
          );
        })()}

      {b.sheet && b.notes && b.notes.length > 1 && (
        <InspectorAccordion
          className="body-inertia"
          data-sheet-notes
          summary={t('inspector.body.sheetBendNotes', { count: b.notes.length })}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
          }}
        >
          {b.notes.map((n, k) => (
            <div key={k} className={'hint' + (n.warning ? ' warn' : ' muted')} aria-label={t('sbc.aria.generatorNote')}>
              {n.warning && <Icon name="warning" small />} {localizeBodyNoteText(n.text, t)}
            </div>
          ))}
        </InspectorAccordion>
      )}

      <InspectorAccordion
        className="body-inertia"
        summary={t('inspector.body.diagnostics')}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        }}
      >
        <div
          className="kv"
          aria-label={t('inspector.body.identityAria')}
          title={t('inspector.diag.identityTip', {
            bodyKey: idProv.bodyKey,
            featureRef: idProv.featureRef,
            lookKey: idProv.lookKey,
          })}
        >
          {t('inspector.diag.identity')} <b>{idProv.bodyKey} · {idProv.featureRef}</b>
        </div>
        <div
          className="kv"
          aria-label={t('inspector.body.unitsAria')}
          title={t('inspector.diag.unitsTip', {
            applied: idProv.units.appliedSystem,
            source: idProv.units.sourceUnit,
          })}
        >
          {t('inspector.diag.units')} <b>{idProv.units.summary}</b>
        </div>
        <div className="kv muted" aria-label={t('inspector.body.nativeBoundariesAria')}>
          {nativeBoundaryLabel(b, (k, vars) => t(k, vars))}
        </div>
        <div className="kv">
          {t('inspector.diag.meshFaces')} <b>{b.mesh.faces.length}</b>
        </div>
        <PointTest mesh={b.mesh} />
      </InspectorAccordion>
    </div>
  );
}
