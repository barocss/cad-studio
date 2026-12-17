import { humanizeFaceName } from '../app/humanizeEntityIds';
import { selectedFaceGeometry } from './selectedFaceGeometry';
import { bodyTopologyLabel, nativeBoundaryLabel } from './bodyTopologyLabel';
import { Children, Suspense, memo, useId, useState, type ReactNode, type Dispatch, type SetStateAction, type MouseEventHandler } from 'react';
import { SilentLazyBoundary, lazyNamed } from '../app/resilientLazy';
import { fmt, type StudioDoc } from '@barocss/cad-model/engine/doc';
import {
  assessDocumentPrintFacePlacement,
  bodyPrintFace,
  formatPrintMm,
  isPlanarPrintFaceCandidate,
  type PrintFaceGroupAssessment,
} from '@barocss/cad-model/mfg';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import { selectedBodies, refOf, type Selection } from '@barocss/cad-model/app/commands';
import { BODY_COLOURS, bodyMaterialOf, bodyName, lookOf, withLook } from '@barocss/cad-model/app/bodies';
import { formatBodyTopologyName } from './BodyBrowserRows';
import { bodyIdentityProvenance, bodyUnitProvenance, inertiaGmm2ToKgM2, massGToKg } from '@barocss/cad-model/app';
import { inertiaAbout, sig3 } from '@barocss/cad-model/app/mass';
import { measureItem } from '@barocss/cad-model/app/measure';
import { bodyBounds, nativeBoundsOf } from '@barocss/cad-model/engine/bounds';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { fastenerName, fastenerThread } from '@barocss/cad-model/app/fasteners';
import { fastenerSizesOf } from '@barocss/cad-model/engine/fastenerSizeRows';
import { emptySel } from '../app/studioConstants';
import { isBodyLocked, withBodyLocked } from '../app/multiBodyActions';
import { MultiBodyInspector } from './MultiBodyInspector';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Slider } from '@/components/ui/slider';
import { PointCloudInspector } from './PointCloudInspector';
import { PointTest } from './PointTest';
import { Icon } from './atoms';
import { InfoTip } from './InfoTip';
import { cadContractAttrs } from './cadContract';
import { classifyBodyMass, summarizeGroupMass } from './massSummary';
import { MassSummarySection, massSummaryBadge } from './MassSummarySection';
import { quantityText } from './quantityText';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateMassSew } from '../i18n/surfaceMassI18n';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { FeatureHeroCard } from './FeatureHeroCard';
import {
  resolveContextPrimaryActions,
  resolveSelectedFeatureHero,
  type ContextPrimaryActionId,
} from './featureHeroModel';

const CotsPhysicalOverrideControls = lazyNamed(
  () => import('./CotsPhysicalOverrideControls'),
  'CotsPhysicalOverrideControls',
);
interface SelectionInspectorProps {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; fresh: boolean; busy: boolean; massReady: boolean };
  selection: Selection;
  materialSettings: { material: string; setMaterial: Dispatch<SetStateAction<string>> };
  display: { showBox: boolean; setShowBox: Dispatch<SetStateAction<boolean>>; inertiaAt: 'centre' | 'origin'; setInertiaAt: Dispatch<SetStateAction<'centre' | 'origin'>> };
  changes: { commit(next: StudioDoc): boolean; setSelection: Dispatch<SetStateAction<Selection>>; edgesToCurves(): void; edgePipe?(): void; edgeSweep?(): void; editEdgeSourceSketch?(): void; vertexStart3DSketch?(): void; vertexHole?(): void; vertex3DLine?(): void; vertex3DPipe?(): void; vertexThreePointPlaneSketch?(): void; onStartSketch?(): void; loadBendTable(body: BodyResult, file?: File): Promise<void>; setFlatView(key: string): void; setCutListView(open: boolean): void; separate(body: BodyResult): void; printFace?: { apply(body: BodyResult, faceIndex: number): void; reset(body: BodyResult): void }; fitBounds?(bounds?: BodyResult['mesh']['bounds']): void; vertexExtrude?: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement> }; matchBoxDimensions?: { width?: () => void; depth?: () => void; height?: () => void }; deleteSelection?(): void; exportSelectedStep?(indices: readonly number[]): void; exportSelectedStl?(indices: readonly number[]): void };
  /** 3MF / print placement grouping mode; defaults to component group when omitted. */
  printObjectsMode?: 'body' | 'component';
  /** Direct <-> Parametric 1-Click Feature Hero Card & Context-Exact Primary Actions (UX Overhaul #4). */
  heroProps?: {
    readonly editNode: number | null;
    readonly hasOpenPathSweepCard?: boolean;
    readonly onOpenFeature?: (nodeIndex: number) => void;
    readonly onEditSketch?: (sketchIndex: number) => void;
    readonly onTriggerAction?: (actionId: ContextPrimaryActionId) => void;
    readonly onNotify?: (notice: { title: string; hint?: string }) => void;
  };
  children: ReactNode;
}
interface PrintFaceUiStatus {
  readonly seated: boolean;
  readonly conflict: boolean;
  readonly badgeText: string;
  readonly buttonText: string;
  readonly bodySummary: string;
  readonly warningDetail?: string;
}

const MASS_BADGE_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  UPDATING: 'massBadge.UPDATING',
  STALE: 'massBadge.STALE',
  PENDING: 'massBadge.PENDING',
  PARTIAL: 'massBadge.PARTIAL',
  INCOMPLETE: 'massBadge.INCOMPLETE',
  UNAVAILABLE: 'massBadge.UNAVAILABLE',
  'NO SOLIDS': 'massBadge.NO SOLIDS',
});
function formatMassBadgeLabel(label: string, t: ReturnType<typeof useStudioT>): string {
  const key = MASS_BADGE_I18N[label];
  return key ? t(key) : label;
}

export function describePrintFaceStatus(
  placement: PrintFaceGroupAssessment | null,
  bodyKey: string,
  faceName: string,
  pending = false,
  t?: ReturnType<typeof useStudioT>,
): PrintFaceUiStatus {
  const tr = (key: Parameters<ReturnType<typeof useStudioT>>[0], fallback: string, params?: Record<string, string | number>) =>
    (t ? t(key, params) : fallback);
  if (pending) {
    const pendingText = tr('inspector.printFace.pending', 'Pending…');
    return {
      seated: false,
      conflict: false,
      badgeText: pendingText,
      buttonText: pendingText,
      bodySummary: tr('inspector.printFace.summaryPending', `${faceName} (pending recalculation)`, { face: faceName }),
    };
  }
  if (!placement || placement.status === 'seated' || placement.status === 'none') {
    return {
      seated: true,
      conflict: false,
      badgeText: tr('inspector.printFace.badgeZ0Bed', 'Z=0 bed'),
      buttonText: tr('inspector.printFace.bedZ0', 'Bed Z=0'),
      bodySummary: `${faceName} (Z=0)`,
    };
  }
  const entry = placement.faces.find(f => f.bodyKey === bodyKey);
  if (placement.status === 'conflict') {
    return {
      seated: false,
      conflict: true,
      badgeText: tr('inspector.printFace.groupConflict', 'Group conflict'),
      buttonText: tr('inspector.printFace.conflict', 'Conflict'),
      bodySummary: tr('inspector.printFace.summaryConflict', `${faceName} (conflict — not seated)`, { face: faceName }),
      warningDetail: placement.message,
    };
  }
  if (placement.status === 'invalid') {
    const invalidText = tr('inspector.printFace.invalid', 'Invalid');
    return {
      seated: false,
      conflict: false,
      badgeText: invalidText,
      buttonText: invalidText,
      bodySummary: tr('inspector.printFace.summaryInvalid', `${faceName} (invalid — not seated)`, { face: faceName }),
      warningDetail: placement.message,
    };
  }
  if (entry && !entry.seated) {
    const gap = formatPrintMm(entry.faceBedZ);
    const blockers = entry.obstructions
      .map(o => `${o.selfObstruction ? tr('inspector.printFace.selfObstruction', `${o.bodyName} (self)`, { body: o.bodyName }) : o.bodyName} (${formatPrintMm(o.protrusionMm)} mm)`)
      .join(', ');
    return {
      seated: false,
      conflict: false,
      badgeText: tr('inspector.printFace.obstructedGap', `Obstructed (+${gap} mm)`, { gap }),
      buttonText: tr('inspector.printFace.obstructed', 'Obstructed'),
      bodySummary: tr('inspector.printFace.summaryObstructed', `${faceName} (group dir only; +${gap} mm above Z=0)`, { face: faceName, gap }),
      warningDetail: tr(
        'inspector.printFace.warningObstructed',
        `Group oriented, but ${faceName} cannot contact Z=0 bed: obstructed by ${blockers}.`,
        { face: faceName, blockers },
      ),
    };
  }
  return {
    seated: true,
    conflict: false,
    badgeText: tr('inspector.printFace.badgeZ0Bed', 'Z=0 bed'),
    buttonText: tr('inspector.printFace.bedZ0', 'Bed Z=0'),
    bodySummary: `${faceName} (Z=0)`,
  };
}

/** Properties of the accepted selection; document adoption and feature editing stay in App. */
export const SelectionInspector = memo(function SelectionInspector({ model, selection, materialSettings, display, changes, printObjectsMode, heroProps, children }: SelectionInspectorProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const faceScopeId = useId();
  const [facePrintOpen, setFacePrintOpen] = useState(false);
  const [bodyDetailsOpen, setBodyDetailsOpen] = useState(false);
  const [bodyAppearanceOpen, setBodyAppearanceOpen] = useState(false);
  const [materialMassOpen, setMaterialMassOpen] = useState(false);
  const hasActiveChild = Children.toArray(children).some(Boolean);
  const { doc, evaluated, bodies, fresh, busy, massReady } = model;
  const printPending = !fresh || busy;
  const printFacePlacement = !printPending && bodies.some(b => bodyPrintFace(doc, b))
    ? assessDocumentPrintFacePlacement(doc, bodies, printObjectsMode ? { objects: printObjectsMode } : undefined)
    : null;
  const { material, setMaterial } = materialSettings;
  const { showBox, setShowBox, inertiaAt, setInertiaAt } = display;
  const { commit, setSelection, edgesToCurves, loadBendTable, setFlatView, setCutListView, separate, fitBounds, vertexExtrude, matchBoxDimensions } = changes;
  const density = MATERIALS.find(m => m.id === material) ?? MATERIALS[0];
  const selectBodyIndex = (bodyIndex: number) => {
    setSelection({ faces: [], edges: [], bodies: [bodyIndex] });
  };
  const sel1 = selection.faces[0] ? { kind: 'face' as const, body: bodies[selection.faces[0].body], face: bodies[selection.faces[0].body]?.mesh.faces[selection.faces[0].face] }
    : selection.edges[0] ? { kind: 'edge' as const, body: bodies[selection.edges[0].body], edge: bodies[selection.edges[0].body]?.mesh.edges[selection.edges[0].edge] } : null;
  const localizeGeomLabel = (raw?: string): string | undefined => {
    if (!raw) return raw;
    const map: Readonly<Record<string, 'inspector.geom.planar' | 'inspector.geom.curved' | 'inspector.geom.unknown' | 'inspector.geom.line' | 'inspector.geom.straight' | 'inspector.geom.arc' | 'inspector.geom.circle' | 'inspector.geom.curve' | 'inspector.geom.spline'>> = {
      Planar: 'inspector.geom.planar',
      Curved: 'inspector.geom.curved',
      Unknown: 'inspector.geom.unknown',
      Line: 'inspector.geom.line',
      Straight: 'inspector.geom.straight',
      Arc: 'inspector.geom.arc',
      Circle: 'inspector.geom.circle',
      Curve: 'inspector.geom.curve',
      Spline: 'inspector.geom.spline',
    };
    const key = Object.hasOwn(map, raw) ? map[raw] : undefined;
    return key ? t(key) : raw;
  };
  const localizeBodyNoteText = (raw: string, translate: typeof t): string => {
    const sheetMatch = /^Sheet metal:\s*([0-9.]+ mm)\s+thick,\s*bends of inner radius\s*([0-9.]+ mm),\s*(?:K-factor\s*([0-9.]+)|K from bend table\s+(.+))$/i.exec(raw);
    if (sheetMatch) {
      return sheetMatch[3]
        ? translate('inspector.note.sheetRulesK', { t: sheetMatch[1], r: sheetMatch[2], k: sheetMatch[3] })
        : translate('inspector.note.sheetRulesTable', { t: sheetMatch[1], r: sheetMatch[2], table: sheetMatch[4] ?? '' });
    }
    if (/^K 0\.5 is an estimate/i.test(raw)) {
      return translate('inspector.note.kEstimateWarn');
    }
    const flatMatch = /^Flat pattern\s*([0-9.]+)\s*×\s*([0-9.]+)\s*mm,\s*(\d+)\s+bends?(?:,\s*(\d+)\s+forms?)?$/i.exec(raw);
    if (flatMatch) {
      return flatMatch[4]
        ? translate('inspector.note.flatSummaryForms', { w: flatMatch[1], h: flatMatch[2], bends: flatMatch[3], forms: flatMatch[4] })
        : translate('inspector.note.flatSummary', { w: flatMatch[1], h: flatMatch[2], bends: flatMatch[3] });
    }
    const noFlatMatch = /^No flat pattern:\s*(.+)$/i.exec(raw);
    if (noFlatMatch) {
      return translate('inspector.note.noFlatPattern', { reason: noFlatMatch[1] });
    }
    const bendMatch = /^([^:]+):\s*([0-9.]+°),\s*allowance\s*([0-9.]+ mm),\s*setback\s*([0-9.]+ mm),\s*deduction\s*([0-9.-]+ mm)(.*)$/i.exec(raw);
    if (bendMatch) {
      return translate('inspector.note.bendDetail', {
        name: bendMatch[1],
        angle: bendMatch[2],
        allowance: bendMatch[3],
        setback: bendMatch[4],
        deduction: bendMatch[5],
        extra: bendMatch[6] ?? '',
      });
    }
    return raw;
  };
  const faceGeometry = sel1?.kind === 'face' && sel1.face ? selectedFaceGeometry(sel1.face, fresh) : null;
  const { length: faces } = selection.faces;
  const { length: edges } = selection.edges;
  const selBodyIndices = selectedBodies(selection).filter(i => Boolean(bodies[i]));
  const selBodies = selBodyIndices.map(i => bodies[i]);
  const vertexBody = selection.vertices?.[0] ? bodies[selection.vertices[0].body] : undefined;
  const scanCloudBody = vertexBody?.family === 'point-cloud' ? vertexBody : undefined;
  const singlePointCloud = bodies.length === 1 && bodies[0].family === 'point-cloud' ? bodies[0] : undefined;
  const selMass = fresh && selBodies.length > 1 ? summarizeGroupMass(doc, selBodies, density.density) : null;
  const selBadge = selBodies.length > 1 ? massSummaryBadge(selMass, { fresh, busy }) : null;
  const partMass = !sel1 && !selBodies.length && bodies.length > 0 && fresh
    ? summarizeGroupMass(doc, bodies, density.density, { pending: !massReady })
    : null;
  const partBadge = !sel1 && !selBodies.length && bodies.length > 0
    ? massSummaryBadge(partMass, { fresh, busy })
    : null;
  const featureHero = fresh && heroProps
    ? resolveSelectedFeatureHero({
        doc,
        bodies,
        selection,
        editNode: heroProps.editNode,
        hasOpenPathSweepCard: heroProps.hasOpenPathSweepCard,
      })
    : null;
  const contextPrimaryActions = fresh && heroProps?.onTriggerAction
    ? resolveContextPrimaryActions(selection, bodies)
    : [];
  return <aside className="card props" aria-label="Selection">
        {(featureHero || contextPrimaryActions.length > 0) && heroProps && (
          <FeatureHeroCard
            doc={doc}
            hero={featureHero}
            actions={contextPrimaryActions}
            disabled={!fresh || busy}
            onCommitDoc={commit}
            onOpenFeature={heroProps.onOpenFeature}
            onEditSketch={heroProps.onEditSketch}
            onTriggerAction={heroProps.onTriggerAction}
            onNotify={heroProps.onNotify}
          />
        )}
        {selection.vertices?.length ? (<>
          <div className="card-title">{t('inspector.selection.vertexHeader', { label: selection.vertices.length === 1 ? t('inspector.vertex.point') : t('inspector.vertex.points', { count: selection.vertices.length }) })}</div>
          {selection.vertices.map((v, k) => <div key={k} className="kv">{selection.vertices!.length > 1 ? t('inspector.vertex.pointIndex', { index: k + 1 }) : 'X Y Z'} <b>{v.at.map(x => fmt(Math.round(x * 1000) / 1000)).join(', ')}</b></div>)}
          {vertexExtrude && <Button variant="outline" size="xs" disabled={vertexExtrude.disabled} onClick={vertexExtrude.open}>{t('inspector.vertex.editExtrude')}</Button>}
          {matchBoxDimensions?.width && <Button variant="outline" size="xs" onClick={matchBoxDimensions.width}>{t('inspector.vertex.matchWidth')}</Button>}
          {matchBoxDimensions?.depth && <Button variant="outline" size="xs" onClick={matchBoxDimensions.depth}>{t('inspector.vertex.matchDepth')}</Button>}
          {matchBoxDimensions?.height && <Button variant="outline" size="xs" onClick={matchBoxDimensions.height}>{t('inspector.vertex.matchHeight')}</Button>}
          {selection.vertices.length === 1 && (changes.vertexStart3DSketch || changes.vertexHole) && (
            <div className="kv">
              <span className="cad-scope-row flex flex-wrap gap-1.5">
                {changes.vertexStart3DSketch && <Button variant="default" size="xs" onClick={() => changes.vertexStart3DSketch!()}>{t('inspector.vertex.start3DSketch')}</Button>}
                {changes.vertexHole && <Button variant="secondary" size="xs" onClick={() => changes.vertexHole!()}>{t('inspector.vertex.hole')}</Button>}
              </span>
            </div>
          )}
          {selection.vertices.length === 2 && (() => { const [a, b] = selection.vertices!.map(v => v.at), d = [0, 1, 2].map(k => b[k] - a[k]); return <>
            <div className="kv">{t('inspector.vertex.distance')} <b>{fmt(Math.round(Math.hypot(d[0], d[1], d[2]) * 1000) / 1000)} mm</b></div>
            <div className="kv">ΔX ΔY ΔZ <b>{d.map(x => fmt(Math.round(x * 1000) / 1000)).join(', ')}</b></div>
            {(changes.vertex3DLine || changes.vertex3DPipe) && (
              <div className="kv">
                <span className="cad-scope-row flex flex-wrap gap-1.5">
                  {changes.vertex3DLine && <Button variant="outline" size="xs" onClick={() => changes.vertex3DLine!()}>{t('inspector.vertex.line3D')}</Button>}
                  {changes.vertex3DPipe && <Button variant="default" size="xs" onClick={() => changes.vertex3DPipe!()}>{t('inspector.vertex.pipe3D')}</Button>}
                </span>
              </div>
            )}
          </>; })()}
          {selection.vertices.length === 3 && changes.vertexThreePointPlaneSketch && (
            <div className="kv">
              <Button variant="default" size="xs" onClick={() => changes.vertexThreePointPlaneSketch!()}>{t('inspector.vertex.threePointPlaneSketch')}</Button>
            </div>
          )}
          {scanCloudBody && !selBodies.length && <PointCloudInspector doc={doc} body={scanCloudBody} commit={commit} onFit={fitBounds} />}
        </>) : sel1?.kind === 'face' && sel1.face ? (<>
          <div className="card-title">
            {edges
              ? t('inspector.selection.mixedHeader', {
                  faces: faces === 1 ? t('inspector.selection.faceCountOne') : t('inspector.selection.faceCountMany', { count: faces }),
                  edges: edges === 1 ? t('inspector.selection.edgeCountOne') : t('inspector.selection.edgeCountMany', { count: edges }),
                })
              : faces === 1
                ? t('inspector.face.titleOne')
                : t('inspector.face.titleMany', { count: faces })}
          </div>
          {(() => {
            const rawFace = sel1.face.nativePlaneName ?? sel1.face.name;
            const friendlyFace = humanizeFaceName(rawFace, doc, { isPlanar: faceGeometry?.label === 'Planar' });
            const bodyLabel = formatBodyTopologyName(bodyName(doc, sel1.body), sel1.body, t('common.surface'));
            const displayTarget = friendlyFace.startsWith(bodyLabel) ? friendlyFace : `${bodyLabel} · ${friendlyFace}`;
            return (
              <div id={faceScopeId} className="muted small" style={{ overflowWrap: 'anywhere' }} aria-label="Face property and colour target" title={`${bodyLabel} (${sel1.body.key}) · ${rawFace}`}>
                {t('inspector.face.targetPrefix', { target: displayTarget })}{faces > 1 ? t('inspector.face.firstSelectedOnly') : ''}
              </div>
            );
          })()}
          <div className="kv">{t('inspector.face.type')} <b>{localizeGeomLabel(faceGeometry?.label)}</b></div>
          {faceGeometry?.normal && <div className="kv">{t('inspector.face.normal')} <b>{faceGeometry.normal.map(v => String(Math.round(v * 1000) / 1000)).join(', ')}</b></div>}
          {(() => {
            const faceMeasured = measureItem(sel1.body.mesh, { body: selection.faces[0].body, face: selection.faces[0].face });
            const faceArea = faceMeasured.area ?? sel1.face.area;
            return <div className="kv" aria-label="Face area" title={faceMeasured.areaBasis === 'display mesh' ? t('inspector.face.areaBasisMesh') : faceMeasured.areaBasis === 'native' ? t('inspector.face.areaBasisNative') : undefined}>{t('inspector.face.area')} <b>{quantityText(faceArea, fmt(Math.round(faceArea * 100) / 100))} mm²{faceMeasured.areaBasis === 'display mesh' ? ` ${t('measure.meshSuffix')}` : ''}</b></div>;
          })()}
          {sel1.face.radius !== undefined && <div className="kv">{t('inspector.face.radius')} <b>{fmt(Math.round(sel1.face.radius * 1000) / 1000)} mm</b></div>}
          {(() => { const b = bodies[selection.faces[0]?.body], name = sel1.face.name, faces = b ? lookOf(doc, b).faces ?? {} : {}, cur = faces[name];
            const set = (c?: string) => { if (!b) return; const next = { ...faces }; if (c) next[name] = c; else delete next[name]; commit(withLook(doc, b, { faces: Object.keys(next).length ? next : undefined })); };
            return b ? <div className="kv">{t('inspector.face.colour')} <span className="swatches" role="group" aria-label="Face colour" aria-describedby={faceScopeId}>
              <button className={'swatch none' + (cur ? '' : ' on')} aria-label="No face colour" aria-describedby={faceScopeId} data-tip={t('inspector.face.bodyColourTip')} onClick={() => set()} />
              {BODY_COLOURS.map(c => <button key={c} className={'swatch' + (cur === c ? ' on' : '')} style={{ background: c }} aria-label={'Face colour ' + c} aria-describedby={faceScopeId} onClick={() => set(c)} />)}
            </span></div> : null; })()}
          {changes.printFace && sel1.body && (() => {
            const planar = isPlanarPrintFaceCandidate(sel1.face);
            const activePf = bodyPrintFace(doc, sel1.body);
            const isCurrent = activePf?.face === sel1.face.name;
            const pfStatus = isCurrent ? describePrintFaceStatus(printFacePlacement, sel1.body.key, sel1.face.name, printPending, t) : null;
            const showPrintFace = facePrintOpen || isCurrent;
            return (
              <div className="mt-1.5 rounded-md border border-border/60 bg-background/40" data-face-print-disclosure="true">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-7 w-full justify-between px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                  aria-expanded={showPrintFace}
                  data-face-print-disclosure-toggle="true"
                  onClick={() => setFacePrintOpen(v => !v)}
                >
                  <span className="inline-flex items-center gap-1">
                    <Icon name={showPrintFace ? 'expand_more' : 'chevron_right'} small />
                    <span>{t('inspector.face.printFace')}</span>
                  </span>
                  {pfStatus && <b className={pfStatus.seated ? 'text-[var(--studio-accent-text)]' : 'warn'}>{pfStatus.badgeText}</b>}
                </Button>
                <div className="px-2 pb-2" hidden={!showPrintFace}>
                  <div className="kv">
                    <span>{t('inspector.face.printFace')}</span>
                    <span style={{ display: 'inline-flex', gap: 4 }}>
                      <Button
                        type="button"
                        variant="outline" size="xs"
                        aria-label="Set face as Print Face"
                        disabled={!planar || !fresh || busy}
                        data-tip={t('inspector.printFace.tipTitle')}
                        data-tip-desc={planar ? t('inspector.printFace.tipPlanar') : t('inspector.printFace.tipNonPlanar')}
                        onClick={() => changes.printFace!.apply(sel1.body!, selection.faces[0].face)}
                      >
                        {pfStatus ? pfStatus.buttonText : t('inspector.printFace.setZ0')}
                      </Button>
                      {activePf && (
                        <Button
                          type="button"
                          variant="outline" size="xs"
                          aria-label="Reset body Print Face"
                          disabled={!fresh || busy}
                          onClick={() => changes.printFace!.reset(sel1.body!)}
                        >
                          {t('inspector.printFace.reset')}
                        </Button>
                      )}
                    </span>
                  </div>
                  {pfStatus?.warningDetail && (
                    <div className="hint warn" role="alert" aria-label="Print Face Placement Warning">{pfStatus.warningDetail}</div>
                  )}
                </div>
              </div>
            );
          })()}
        </>) : sel1?.kind === 'edge' && sel1.edge ? (<>
          <div className="card-title">{t('inspector.edge.title')}</div>
          {(() => { const it = measureItem(sel1.body.mesh, { body: selection.edges[0].body, edge: selection.edges[0].edge }); return <>
            <div className="kv">{t('inspector.face.type')} <b>{localizeGeomLabel(it.label)}</b></div>
            {it.label === 'Arc' && <div className="hint">{t('inspector.edge.arcSegmentHint')}</div>}
            {it.length !== undefined && <div className="kv" aria-label="Edge length" title={it.lengthBasis === 'display mesh' ? t('inspector.edge.lengthBasisMesh') : it.lengthBasis === 'native' ? t('inspector.edge.lengthBasisNative') : undefined}>{t('inspector.edge.length')} <b>{quantityText(it.length, fmt(Math.round(it.length * 100) / 100))} mm{it.lengthBasis === 'display mesh' ? ` ${t('measure.meshSuffix')}` : ''}</b></div>}
            {it.radius !== undefined && <div className="kv">{t('inspector.face.radius')} <b>{quantityText(it.radius, fmt(Math.round(it.radius * 1000) / 1000))} mm</b></div>}
          </>; })()}
          {sel1.edge.axis && <div className="kv">{t('inspector.edge.direction')} <b>{sel1.edge.axis.toUpperCase()}</b></div>}
          <div className="kv">
            <span className="cad-scope-row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {changes.edgePipe && (
                <Button variant="default" size="xs" disabled={!fresh || busy} data-inspector-edge-pipe="true" onClick={() => changes.edgePipe!()}>{t('inspector.edge.pipe8')}</Button>
              )}
              {changes.edgeSweep && (
                <Button variant="secondary" size="xs" disabled={!fresh || busy} data-inspector-edge-sweep="true" onClick={() => changes.edgeSweep!()}>{t('inspector.edge.sweep')}</Button>
              )}
              {changes.editEdgeSourceSketch && (
                <Button variant="outline" size="xs" disabled={!fresh || busy} data-inspector-edit-source-sketch="true" onClick={() => changes.editEdgeSourceSketch!()}>{t('inspector.edge.editSourceSketch')}</Button>
              )}
              <Button variant="outline" size="xs" aria-label="Edge as a curve" disabled={!fresh || busy || (!sel1.edge.nativeJoint && !sel1.edge.straight && !sel1.edge.nativeCircle)} data-tip={t('inspector.edge.asCurve')} data-tip-desc={t('inspector.edge.asCurveDesc')} onClick={() => edgesToCurves()}>{t('inspector.edge.asCurve')}</Button>
              <InfoTip
                title={t('inspector.edge.copyScopeTitle')}
                desc={!fresh || busy
                  ? t('inspector.edge.copyScopeWait')
                  : sel1.edge.nativeJoint
                    ? t('inspector.edge.copyScopeNative')
                    : sel1.edge.straight
                      ? t('inspector.edge.copyScopeStraight')
                      : sel1.edge.nativeCircle
                        ? t('inspector.edge.copyScopeCircle')
                        : t('inspector.edge.copyScopeUnavailable')}
                auditId="native-edge-copy-scope"
              />
            </span>
          </div>
        </>) : null}
        {selBodies.length > 0 && !fresh && <>
          <div className="card-title" style={{ marginTop: sel1 ? 10 : 0 }}>
            <span>{selBodies.length > 1 ? t('inspector.stale.bodyHeaderMany', { count: selBodies.length }) : t('inspector.stale.bodyHeader')}</span>
            <span className={`mass-badge ${busy ? 'muted' : 'warn'}`}>{busy ? t('inspector.stale.updatingBadge') : t('inspector.stale.staleBadge')}</span>
          </div>
          <div className="empty" aria-busy={busy || undefined} {...cadContractAttrs({ status: busy ? 'busy' : 'stale', scope: 'selection-mass' })}>{busy ? t('inspector.stale.updating') : t('inspector.stale.modelFailed')}</div>
        </>}
        {selBodies.length > 0 && fresh && <>
          {(!sel1 || selBodies.length > 1) && (
            <div className="card-title" style={{ marginTop: sel1 ? 10 : 0 }}>
              <span>{selBodies.length > 1 ? t('inspector.body.selectedCount', { count: selBodies.length }) : t('inspector.body.title')}</span>
              {selBadge && <span className={`mass-badge ${selBadge.tone}`}>{formatMassBadgeLabel(selBadge.label, t)}</span>}
            </div>
          )}
          {selMass && (() => {
            const box = nativeBoundsOf(selBodies);
            return <div className="selection-mass-summary">
              <MassSummarySection scope="selection" summary={selMass} bodies={bodies} onSelectBody={selectBodyIndex} />
              {selMass.kind !== 'pending' && <div className="kv" title={box.basis === 'native' ? t('inspector.bounds.basisNative') : t('inspector.bounds.basisMesh')}>{t('inspector.body.bounds')} <b>{[0, 1, 2].map(k => quantityText(box.max[k] - box.min[k], fmt(Math.round((box.max[k] - box.min[k]) * 100) / 100))).join(' × ')} mm{box.basis === 'display mesh' ? ` ${t('inspector.body.meshBasis')}` : ''}</b></div>}
            </div>;
          })()}
          {selBodies.length > 1 ? (
            <MultiBodyInspector
              doc={doc}
              bodies={bodies}
              selectedIndices={selBodyIndices}
              defaultMaterialId={material}
              materials={MATERIALS}
              commit={commit}
              setSelection={setSelection}
              onDeleteSelected={changes.deleteSelection}
              onExportSelectedStep={changes.exportSelectedStep}
              onExportSelectedStl={changes.exportSelectedStl}
            />
          ) : selBodies.slice(0, 1).map(b => {
            const bb = bodyBounds(b), { min, max } = bb, look = lookOf(doc, b), locked = isBodyLocked(doc, b), area = b.area ?? b.mesh.faces.reduce((t, f) => t + f.area, 0);
            if (b.family === 'point-cloud') {
              const opacityPct = Math.round((look.opacity ?? 1) * 100);
              const pcUnits = bodyUnitProvenance(doc, b), pcRef = b.ref ? `n${b.ref.node}.${b.ref.side}` : b.key;
              return <div key={b.key}>
                <label className="kv">{t('inspector.body.name')} <Input className="kv-input" aria-label={t('inspector.body.nameAria')} key={b.key + bodyName(doc, b)} defaultValue={bodyName(doc, b)}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }}
                  onBlur={e => { const v = e.currentTarget.value.trim(); if (v !== bodyName(doc, b)) commit(withLook(doc, b, { name: v })); }} /></label>
                <label className="kv">{t('inspector.body.visible')} <Checkbox checked={!look.hidden} onChange={e => { if (!commit(withLook(doc, b, { hidden: !e.target.checked }))) return; if (!e.target.checked) setSelection(emptySel); }} /></label>
                <label className="kv" title={t('tree.ghostPassThrough')}>{t('inspector.body.ghost')} <Checkbox aria-label="Ghost pass-through" checked={!!look.ghost} onChange={e => commit(withLook(doc, b, { ghost: e.target.checked }))} /></label>
                <label className="kv">{t('inspector.body.opacity')} <span className="kv-opacity">
                  <Slider aria-label="Body opacity" min={10} max={100} step={1} value={opacityPct}
                    onChange={e => { const pct = Number(e.currentTarget.value); commit(withLook(doc, b, { opacity: pct >= 100 ? undefined : pct / 100 })); }} />
                  <span className="mono">{opacityPct}%</span>
                </span></label>
                <label className="kv"><span>{t('inspector.body.bounds')} <b>{quantityText(max[0] - min[0])} × {quantityText(max[1] - min[1])} × {quantityText(max[2] - min[2])} mm{bb.basis === 'display mesh' ? ` ${t('inspector.body.meshBasis')}` : ''}</b></span><span className="kv-check"><Checkbox aria-label={t('inspector.body.showBoxAria')} checked={showBox} onChange={e => setShowBox(e.target.checked)} /> {t('inspector.body.box')}</span></label>
                <div className="kv" aria-label={t('inspector.body.topologyAria')}>{t('inspector.body.type')} <b>{bodyTopologyLabel(b, t)}</b></div>
                <div className="kv" aria-label={t('inspector.body.identityAria')}>{t('inspector.diag.identity')} <b>{b.key} · {pcRef}</b></div>
                <div className="kv" aria-label={t('inspector.body.unitsAria')}>{t('inspector.diag.units')} <b>{pcUnits.summary}</b></div>
                <PointCloudInspector doc={doc} body={b} commit={commit} onFit={fitBounds} />
              </div>;
            }
            const mat = bodyMaterialOf(doc, b), own = mat.assumed ? density : mat.material;
            const unresolved = mat.unresolved !== undefined || mat.invalid;
            const massState = classifyBodyMass(doc, b, density.density);
            const idProv = bodyIdentityProvenance(doc, b, material);
            const opacityPct = Math.round((look.opacity ?? 1) * 100);
            const boundsStr = `${quantityText(max[0] - min[0])} × ${quantityText(max[1] - min[1])} × ${quantityText(max[2] - min[2])} mm${bb.basis === 'display mesh' ? ` ${t('inspector.body.meshBasis')}` : ''}`;
            const massVal = massState.status === 'pending'
              ? '…'
              : massState.status === 'included'
                ? `${quantityText(massState.properties.mass, fmt(Math.round(massState.properties.mass * 10) / 10))} g`
                : massState.status === 'excluded'
                  ? translateMassSew(locale, 'mass.status.excluded')
                  : unresolved ? translateMassSew(locale, 'mass.status.unknown') : translateMassSew(locale, 'mass.status.unavailable');
            const volVal = b.volume !== null
              ? `${quantityText(b.volume, fmt(Math.round(b.volume)))} mm³`
              : b.massRef !== undefined ? '…' : '—';
            const comVal = b.centroid
              ? b.centroid.map(v => fmt(Math.round(v * 100) / 100)).join(', ')
              : b.massRef !== undefined ? '…' : '—';
            const topNode = evaluated.nodes[refOf(b).node];
            const made = topNode && 'made' in topNode ? topNode.made : undefined;
            const fastenerSizes = fastenerSizesOf(doc);
            const threadInfo = made?.command === 'fastener' ? fastenerThread(made.values, fastenerSizes) : null;
            const bodyPf = bodyPrintFace(doc, b);
            const pfStatus = bodyPf ? describePrintFaceStatus(printFacePlacement, b.key, bodyPf.face, printPending, t) : null;
            const showBodyDetails = !sel1 || bodyDetailsOpen;
            const showMaterialMass = !sel1 || materialMassOpen;
            const massSummaryText = doc.bodies?.[b.key]?.physicalOverride
              ? `${fmt(Math.round(doc.bodies[b.key].physicalOverride!.massKg * 1000 * 10) / 10)} g`
              : massVal;

            return (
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
            ); })}
        </>}
        {!sel1 && !selBodies.length && bodies.length > 0 && !fresh && (
          <div className="part-summary" {...cadContractAttrs({ status: busy ? 'busy' : 'stale', scope: 'part-mass' })}>
            <div className="card-title">
              <span>{bodies.length === 1 ? t('inspector.stale.partHeaderOne') : t('inspector.stale.partHeaderMany', { count: bodies.length })}</span>
              {partBadge && <span className={`mass-badge ${partBadge.tone}`}>{formatMassBadgeLabel(partBadge.label, t)}</span>}
            </div>
            <div className="empty" aria-busy={busy || undefined}>{busy ? t('inspector.stale.updating') : t('inspector.stale.modelFailed')}</div>
          </div>
        )}
        {!sel1 && !selBodies.length && !selection.vertices?.length && bodies.length > 0 && fresh && singlePointCloud && (
          <PointCloudInspector doc={doc} body={singlePointCloud} commit={commit} onFit={fitBounds} />
        )}
        {!sel1 && !selBodies.length && !selection.vertices?.length && bodies.length === 0 && !hasActiveChild && (
          <div className="insp-body part-summary" data-empty-doc-inspector="true">
            <div className="insp-row-head">
              <span className="insp-group-title">{t('inspector.emptyDocTitle')}</span>
            </div>
            <EmptyState
              compact
              description={t('inspector.emptyDocDesc')}
            />
            {changes.onStartSketch && (
              <div className="pt-1">
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="w-full"
                  data-empty-doc-start-sketch="true"
                  onClick={() => changes.onStartSketch!()}
                >
                  {t('inspector.startSketchCta')}
                </Button>
              </div>
            )}
          </div>
        )}
        {!sel1 && !selBodies.length && bodies.length > 0 && fresh && partMass && !singlePointCloud && (() => {
          const box = nativeBoundsOf(bodies);
          const partBoundsStr = `${[0, 1, 2].map(k => quantityText(box.max[k] - box.min[k], fmt(Math.round((box.max[k] - box.min[k]) * 100) / 100))).join(' × ')} mm${box.basis === 'display mesh' ? ` ${t('measure.meshSuffix')}` : ''}`;
          const totalVolumeMm3 = bodies.reduce(
            (sum, b) => (b.volume !== null && Number.isFinite(b.volume) && b.volume > 0 ? sum + b.volume : sum),
            0,
          );
          const partVolumeStr = totalVolumeMm3 > 0
            ? `${quantityText(totalVolumeMm3, fmt(Math.round(totalVolumeMm3)))} mm³`
            : '—';
          return (
            <div className="insp-body part-summary" data-part-overview="true">
              <div className="insp-row-head">
                <span className="insp-group-title">{t('inspector.partOverview')}</span>
                <span className="insp-pill">
                  {bodies.length === 1
                    ? t('inspector.bodyCountOne')
                    : t('inspector.bodyCountMany', { count: bodies.length })}
                </span>
              </div>
              {partBadge && <span className={`mass-badge ${partBadge.tone}`}>{formatMassBadgeLabel(partBadge.label, t)}</span>}
              {partMass.kind === 'complete' && partMass.properties ? (
                <div className="insp-metrics">
                  <div className="insp-metric">
                    <span className="insp-metric-label">{t('inspector.mass')}</span>
                    <b className="insp-metric-val">{quantityText(partMass.properties.mass, fmt(Math.round(partMass.properties.mass * 10) / 10))} g</b>
                  </div>
                  <div className="insp-metric" data-part-overview-volume="true">
                    <span className="insp-metric-label">{t('inspector.volume')}</span>
                    <b className="insp-metric-val">{partVolumeStr}</b>
                  </div>
                  <div className="insp-metric insp-metric-wide">
                    <span className="insp-metric-label">{t('inspector.comMm')}</span>
                    <b className="insp-metric-val">{partMass.properties.centroid.map(v => fmt(Math.round(v * 100) / 100)).join(', ')}</b>
                  </div>
                  <div className="insp-metric insp-metric-wide !flex-col !items-stretch gap-1.5" data-part-bounds-card="true" title={box.basis === 'native' ? t('inspector.bounds.basisNative') : t('inspector.bounds.basisMesh')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="insp-metric-label">{t('inspector.bounds')}</span>
                      <label className={'insp-toggle-pill insp-toggle-pill-sm shrink-0 whitespace-nowrap' + (showBox ? ' on' : '')}>
                        <Checkbox aria-label={t('inspector.body.showBoxAria')} checked={showBox} onChange={e => setShowBox(e.target.checked)} />
                        <span>{t('inspector.box')}</span>
                      </label>
                    </div>
                    <b className="insp-metric-val block break-words">{partBoundsStr}</b>
                  </div>
                </div>
              ) : (
                <>
                  <MassSummarySection scope="part" summary={partMass} bodies={bodies} onSelectBody={selectBodyIndex} />
                  {partMass.kind !== 'pending' && (
                    <div className="insp-metric insp-metric-wide !flex-col !items-stretch gap-1.5" data-part-bounds-card="true" title={box.basis === 'native' ? t('inspector.bounds.basisNative') : t('inspector.bounds.basisMesh')}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="insp-metric-label">{t('inspector.bounds')}</span>
                        <label className={'insp-toggle-pill insp-toggle-pill-sm shrink-0 whitespace-nowrap' + (showBox ? ' on' : '')}>
                          <Checkbox aria-label={t('inspector.body.showBoxAria')} checked={showBox} onChange={e => setShowBox(e.target.checked)} />
                          <span>{t('inspector.box')}</span>
                        </label>
                      </div>
                      <b className="insp-metric-val block break-words">{partBoundsStr}</b>
                    </div>
                  )}
                </>
              )}
              {!hasActiveChild && (
                <EmptyState
                  compact
                  description={t('inspector.emptySelectionDesc')}
                />
              )}
            </div>
          );
        })()}
        {children}
      </aside>;
});
