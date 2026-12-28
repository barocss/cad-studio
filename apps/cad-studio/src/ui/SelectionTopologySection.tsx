import { humanizeFaceName } from '../app/humanizeEntityIds';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction, type MouseEventHandler } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import { bodyPrintFace, isPlanarPrintFaceCandidate, type PrintFaceGroupAssessment } from '@barocss/cad-model/mfg';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Selection } from '@barocss/cad-model/app';
import { BODY_COLOURS, bodyName, lookOf, withLook } from '@barocss/cad-model/app';
import { formatBodyTopologyName } from './BodyBrowserRows';
import { measureItem } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { CadPrefixUnitInput, InspectorDisclosure, InspectorFieldRow, InspectorSection, PickTargetChip } from '@/components/ui/inspector';
import { PointCloudInspector } from './PointCloudInspector';
import { InfoTip } from './InfoTip';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { getShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { translateHudStepText } from '../i18n/fieldsRibbonI18n';
import { quantityText } from './quantityText';
import { describePrintFaceStatus } from './selectionInspectorHelpers';
import {
  findAllPromotableDirectNodes,
  resolveOutputKeyForBody,
  runDirectPushPull,
  runFreezeHistory,
  runPromoteDirectNode,
} from './directHistoryBridgePanelModel';

export interface SelectionTopologySectionProps {
  selection: Selection;
  changes: {
    commit(next: StudioDoc): boolean;
    setSelection: Dispatch<SetStateAction<Selection>>;
    edgesToCurves(): void;
    edgePipe?(): void;
    edgeSweep?(): void;
    edgeMove?(): void;
    edgeRuledSurface?(): void;
    editEdgeSourceSketch?(): void;
    vertexStart3DSketch?(): void;
    vertexHole?(): void;
    vertex3DLine?(): void;
    vertex3DPipe?(): void;
    vertexThreePointPlaneSketch?(): void;
    onStartSketch?(): void;
    loadBendTable(body: BodyResult, file?: File): Promise<void>;
    setFlatView(key: string): void;
    setCutListView(open: boolean): void;
    separate(body: BodyResult): void;
    printFace?: { apply(body: BodyResult, faceIndex: number): void; reset(body: BodyResult): void };
    fitBounds?(bounds?: BodyResult['mesh']['bounds']): void;
    vertexExtrude?: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement> };
    matchBoxDimensions?: { width?: () => void; depth?: () => void; height?: () => void };
    deleteSelection?(): void;
    exportSelectedStep?(indices: readonly number[]): void;
    exportSelectedStl?(indices: readonly number[]): void;
  };
  t: import('../i18n/StudioLocaleContext').StudioTranslateFn;
  faceScopeId: string;
  facePrintOpen: boolean;
  setFacePrintOpen: Dispatch<SetStateAction<boolean>>;
  doc: StudioDoc;
  bodies: BodyResult[];
  fresh: boolean;
  busy: boolean;
  printPending: boolean;
  printFacePlacement: PrintFaceGroupAssessment | null;
  commit: (next: StudioDoc) => boolean;
  edgesToCurves: () => void;
  fitBounds: ((bounds?: BodyResult['mesh']['bounds']) => void) | undefined;
  vertexExtrude: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement> } | undefined;
  matchBoxDimensions: { width?: () => void; depth?: () => void; height?: () => void } | undefined;
  sel1:
    | { kind: 'face'; body: BodyResult; face: import('@barocss/cad-model/engine').DisplayFace; edge?: undefined }
    | { kind: 'edge'; body: BodyResult; edge: import('@barocss/cad-model/engine').DisplayEdge; face?: undefined }
    | null;
  localizeGeomLabel: (raw?: string) => string | undefined;
  faceGeometry:
    | { label: string; normal: undefined }
    | { label: string; normal: import('@barocss/cad-model/engine').Vec3 }
    | null;
  faces: number;
  edges: number;
  selBodies: BodyResult[];
  scanCloudBody: BodyResult | undefined;
}

export function SelectionTopologySection(props: SelectionTopologySectionProps) {
  const locale = useStudioLocale();
  const activeKeymap = useActiveKeymap();
  const printFaceShortcut = getShortcutLabel('model.printFace', activeKeymap) ?? '⌘B';
  const [pushPullDist, setPushPullDist] = useState('2');
  const [directStatus, setDirectStatus] = useState<string | null>(null);
  const [directError, setDirectError] = useState<string | null>(null);
  const lastDirectAppliedNodesLenRef = useRef<number | null>(null);
  const {
    selection,
    changes,
    t,
    faceScopeId,
    facePrintOpen,
    setFacePrintOpen,
    doc,
    bodies,
    fresh,
    busy,
    printPending,
    printFacePlacement,
    commit,
    edgesToCurves,
    fitBounds,
    vertexExtrude,
    matchBoxDimensions,
    sel1,
    localizeGeomLabel,
    faceGeometry,
    faces,
    edges,
    selBodies,
    scanCloudBody,
  } = props;
  useEffect(() => {
    if (lastDirectAppliedNodesLenRef.current !== null && doc.nodes.length === lastDirectAppliedNodesLenRef.current) {
      lastDirectAppliedNodesLenRef.current = null;
      return;
    }
    setDirectStatus(null);
    setDirectError(null);
  }, [doc]);

  if (selection.vertices?.length) {
    return (
      <InspectorSection
        className="mb-2"
        title={t('inspector.selection.vertexHeader', {
          label:
            selection.vertices.length === 1
              ? t('inspector.vertex.point')
              : t('inspector.vertex.points', { count: selection.vertices.length }),
        })}
      >
        {selection.vertices.slice(0, 12).map((v, k) => (
          <div key={k} className="kv">
            {selection.vertices!.length > 1 ? t('inspector.vertex.pointIndex', { index: k + 1 }) : 'X Y Z'}{' '}
            <b>{v.at.map(x => fmt(Math.round(x * 1000) / 1000)).join(', ')}</b>
          </div>
        ))}
        {selection.vertices.length > 12 && (
          <div className="muted small" data-vertex-overflow-summary="true">
            {t('inspector.vertex.moreHiddenIncluded', { count: selection.vertices.length - 12 })}
          </div>
        )}
        {vertexExtrude && (
          <Button variant="outline" size="xs" disabled={vertexExtrude.disabled} onClick={vertexExtrude.open}>
            {t('inspector.vertex.editExtrude')}
          </Button>
        )}
        {matchBoxDimensions?.width && (
          <Button variant="outline" size="xs" onClick={matchBoxDimensions.width}>
            {t('inspector.vertex.matchWidth')}
          </Button>
        )}
        {matchBoxDimensions?.depth && (
          <Button variant="outline" size="xs" onClick={matchBoxDimensions.depth}>
            {t('inspector.vertex.matchDepth')}
          </Button>
        )}
        {matchBoxDimensions?.height && (
          <Button variant="outline" size="xs" onClick={matchBoxDimensions.height}>
            {t('inspector.vertex.matchHeight')}
          </Button>
        )}
        {selection.vertices.length === 1 && (changes.vertexStart3DSketch || changes.vertexHole) && (
          <div className="kv">
            <span className="cad-scope-row flex flex-wrap gap-1.5">
              {changes.vertexStart3DSketch && (
                <Button variant="default" size="xs" onClick={() => changes.vertexStart3DSketch!()}>
                  {t('inspector.vertex.start3DSketch')}
                </Button>
              )}
              {changes.vertexHole && (
                <Button variant="secondary" size="xs" onClick={() => changes.vertexHole!()}>
                  {t('inspector.vertex.hole')}
                </Button>
              )}
            </span>
          </div>
        )}
        {selection.vertices.length === 2 &&
          (() => {
            const [a, b] = selection.vertices!.map(v => v.at);
            const d = [0, 1, 2].map(k => b[k] - a[k]);
            return (
              <>
                <div className="kv">
                  {t('inspector.vertex.distance')} <b>{fmt(Math.round(Math.hypot(d[0], d[1], d[2]) * 1000) / 1000)} mm</b>
                </div>
                <div className="kv">
                  ΔX ΔY ΔZ <b>{d.map(x => fmt(Math.round(x * 1000) / 1000)).join(', ')}</b>
                </div>
                {(changes.vertex3DLine || changes.vertex3DPipe) && (
                  <div className="kv">
                    <span className="cad-scope-row flex flex-wrap gap-1.5">
                      {changes.vertex3DLine && (
                        <Button variant="outline" size="xs" onClick={() => changes.vertex3DLine!()}>
                          {t('inspector.vertex.line3D')}
                        </Button>
                      )}
                      {changes.vertex3DPipe && (
                        <Button variant="default" size="xs" onClick={() => changes.vertex3DPipe!()}>
                          {t('inspector.vertex.pipe3D')}
                        </Button>
                      )}
                    </span>
                  </div>
                )}
              </>
            );
          })()}
        {selection.vertices.length === 3 && changes.vertexThreePointPlaneSketch && (
          <div className="kv">
            <Button variant="default" size="xs" onClick={() => changes.vertexThreePointPlaneSketch!()}>
              {t('inspector.vertex.threePointPlaneSketch')}
            </Button>
          </div>
        )}
        {scanCloudBody && !selBodies.length && (
          <PointCloudInspector doc={doc} body={scanCloudBody} commit={commit} onFit={fitBounds} />
        )}
      </InspectorSection>
    );
  }

  if (sel1?.kind === 'face' && sel1.face && sel1.body?.mesh) {
    const headerTitle = edges
      ? t('inspector.selection.mixedHeader', {
          faces: faces === 1 ? t('inspector.selection.faceCountOne') : t('inspector.selection.faceCountMany', { count: faces }),
          edges: edges === 1 ? t('inspector.selection.edgeCountOne') : t('inspector.selection.edgeCountMany', { count: edges }),
        })
      : faces === 1
        ? t('inspector.face.titleOne')
        : t('inspector.face.titleMany', { count: faces });

    const rawFace = sel1.face.nativePlaneName ?? sel1.face.name;
    const friendlyFace = humanizeFaceName(rawFace, doc, { isPlanar: faceGeometry?.label === 'Planar' });
    const bodyLabel = formatBodyTopologyName(bodyName(doc, sel1.body), sel1.body, t('common.surface'));
    const rawTarget = friendlyFace.startsWith(bodyLabel) ? friendlyFace : `${bodyLabel} · ${friendlyFace}`;
    const displayTarget = translateHudStepText(locale, rawTarget);
    const faceMeasured = measureItem(sel1.body.mesh, { body: selection.faces[0].body, face: selection.faces[0].face });
    const faceArea = faceMeasured.area ?? sel1.face.area;

    const faceBody = bodies[selection.faces[0]?.body];
    const faceName = sel1.face.name;
    const bodyFacesMap = faceBody ? lookOf(doc, faceBody).faces ?? {} : {};
    const curColour = bodyFacesMap[faceName];
    const setFaceColour = (c?: string) => {
      if (!faceBody) return;
      const next = { ...bodyFacesMap };
      if (c) next[faceName] = c;
      else delete next[faceName];
      commit(withLook(doc, faceBody, { faces: Object.keys(next).length ? next : undefined }));
    };

    return (
      <div className="flex flex-col gap-2">
        <InspectorSection title={headerTitle}>
          <PickTargetChip
            id={faceScopeId}
            aria-label={t('selTopo.facePropAria')}
            title={`${bodyLabel} (${sel1.body.key}) · ${rawFace}${faces > 1 ? t('inspector.face.firstSelectedOnly') : ''}`}
          >
            {t('inspector.face.targetPrefix', { target: displayTarget })}
            {faces > 1 ? t('inspector.face.firstSelectedOnly') : ''}
          </PickTargetChip>

          <div className="insp-kv-list flex flex-col gap-0.5 pt-0.5">
            <div className="kv">
              <span>{t('inspector.face.type')}</span>
              <b>{localizeGeomLabel(faceGeometry?.label)}</b>
            </div>
            {faceGeometry?.normal && (
              <div className="kv">
                <span>{t('inspector.face.normal')}</span>
                <b>{faceGeometry.normal.map(v => String(Math.round(v * 1000) / 1000)).join(', ')}</b>
              </div>
            )}
            <div
              className="kv"
              aria-label={t('selTopo.faceAreaAria')}
              title={
                faceMeasured.areaBasis === 'display mesh'
                  ? t('inspector.face.areaBasisMesh')
                  : faceMeasured.areaBasis === 'native'
                    ? t('inspector.face.areaBasisNative')
                    : undefined
              }
            >
              <span>{t('inspector.face.area')}</span>
              <b>
                {quantityText(faceArea, fmt(Math.round(faceArea * 100) / 100))} mm²
                {faceMeasured.areaBasis === 'display mesh' ? ` ${t('measure.meshSuffix')}` : ''}
              </b>
            </div>
            {sel1.face.radius !== undefined && (
              <div className="kv">
                <span>{t('inspector.face.radius')}</span>
                <b>{fmt(Math.round(sel1.face.radius * 1000) / 1000)} mm</b>
              </div>
            )}
            {faceBody ? (
              <div className="kv kv-swatch-row">
                <span>{t('inspector.face.colour')}</span>
                <span className="swatches" role="group" aria-label={t('selTopo.faceColourAria')} aria-describedby={faceScopeId}>
                  <button
                    className={'swatch none' + (curColour ? '' : ' on')}
                    aria-label={t('selTopo.noFaceColourAria')}
                    aria-describedby={faceScopeId}
                    data-tip={t('inspector.face.bodyColourTip')}
                    onClick={() => setFaceColour()}
                  />
                  {BODY_COLOURS.map(c => (
                    <button
                      key={c}
                      className={'swatch' + (curColour === c ? ' on' : '')}
                      style={{ background: c }}
                      aria-label={'Face colour ' + c}
                      aria-describedby={faceScopeId}
                      onClick={() => setFaceColour(c)}
                    />
                  ))}
                </span>
              </div>
            ) : null}
          </div>
        </InspectorSection>

        {sel1.body && (isPlanarPrintFaceCandidate(sel1.face) || faceGeometry?.label === 'Planar') && (() => {
          const outputKey = resolveOutputKeyForBody(doc, sel1.body);
          if (!outputKey) return null;
          const directFaceName = sel1.face.nativePlaneName ?? sel1.face.name.split('+')[0];
          const promotableList = findAllPromotableDirectNodes(doc);
          const latestPromotable = promotableList.length > 0 ? promotableList[promotableList.length - 1] : null;
          const outRef = doc.outputs[outputKey];
          const canFreeze = Boolean(outRef && doc.nodes[outRef.node]?.kind !== 'base-feature');

          const applyPushPull = (overrideMm?: number) => {
            setDirectError(null);
            setDirectStatus(null);
            const dist = overrideMm ?? Number(pushPullDist);
            if (!Number.isFinite(dist) || Math.abs(dist) < 1e-6) {
              setDirectError(t('directMain.errorNonzero'));
              return;
            }
            try {
              const res = runDirectPushPull(doc, {
                outputKey,
                faceName: directFaceName,
                distance: dist,
              });
              if (commit(res.doc)) {
                lastDirectAppliedNodesLenRef.current = res.doc.nodes.length;
                setDirectStatus(
                  res.outcome === 'coalesced'
                    ? t('directMain.statusCoalesced', { value: fmt(dist) })
                    : res.outcome === 'cancelled-noop'
                      ? t('directMain.statusCancelled')
                      : t('directMain.statusAppended', { value: fmt(dist) }),
                );
              }
            } catch {
              setDirectError(t('directMain.errorFailed'));
            }
          };

          return (
            <InspectorSection
              title={t('directMain.sectionTitle')}
              data-direct-push-pull-card="true"
            >
              <InspectorFieldRow label={t('directMain.distanceLabel')} error={directError}>
                <CadPrefixUnitInput
                  type="number"
                  step={0.5}
                  unit="mm"
                  disabled={!fresh || busy}
                  invalid={Boolean(directError)}
                  aria-label={`${t('directMain.distanceLabel')} (mm)`}
                  data-direct-push-pull-input="true"
                  value={pushPullDist}
                  onStep={delta => {
                    const base = Number.isFinite(Number(pushPullDist)) ? Number(pushPullDist) : 0;
                    const stepDelta = Math.round(delta * 0.5 * 1000) / 1000;
                    const nextVal = Math.round((base + stepDelta) * 1000) / 1000;
                    setPushPullDist(String(nextVal));
                    if (directError) setDirectError(null);
                    applyPushPull(stepDelta);
                  }}
                  onChange={e => {
                    setPushPullDist(e.target.value);
                    if (directError) setDirectError(null);
                  }}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyPushPull();
                    }
                  }}
                />
              </InspectorFieldRow>
              {(latestPromotable || canFreeze) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                  {latestPromotable && (
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      disabled={!fresh || busy}
                      data-direct-promote-btn="true"
                      onClick={() => {
                        setDirectError(null);
                        try {
                          const next = runPromoteDirectNode(doc, latestPromotable.index, latestPromotable.defaultParamName);
                          if (commit(next)) {
                            setDirectStatus(t('directMain.statusPromoted', { param: latestPromotable.defaultParamName }));
                          }
                        } catch {
                          setDirectError(t('directMain.errorFailed'));
                        }
                      }}
                    >
                      {t('directMain.promoteBtn', { param: latestPromotable.defaultParamName })}
                    </Button>
                  )}
                  {canFreeze && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={!fresh || busy}
                      data-direct-freeze-btn="true"
                      onClick={() => {
                        setDirectError(null);
                        try {
                          const frozen = runFreezeHistory(doc, outputKey);
                          if (commit(frozen.doc)) {
                            changes.setSelection({ faces: [], edges: [], bodies: [0] });
                            setDirectStatus(t('directMain.statusFrozen', { count: frozen.collapsedNodeCount }));
                          }
                        } catch {
                          setDirectError(t('directMain.errorFailed'));
                        }
                      }}
                    >
                      {t('directMain.freezeBtn')}
                    </Button>
                  )}
                </div>
              )}
              {directStatus && (
                <div
                  role="status"
                  data-direct-push-pull-status="true"
                  className="mt-1 text-[11.5px] text-[var(--studio-accent-text)]"
                >
                  {directStatus}
                </div>
              )}
            </InspectorSection>
          );
        })()}

        {changes.printFace &&
          sel1.body &&
          (() => {
            const planar = isPlanarPrintFaceCandidate(sel1.face);
            const activePf = bodyPrintFace(doc, sel1.body);
            const isCurrent = activePf?.face === sel1.face.name;
            const pfStatus = isCurrent
              ? describePrintFaceStatus(printFacePlacement, sel1.body.key, sel1.face.name, printPending, t)
              : null;
            const showPrintFace = facePrintOpen || isCurrent;
            return (
              <InspectorDisclosure
                data-face-print-disclosure="true"
                toggleDataAttr={{ 'data-face-print-disclosure-toggle': 'true' }}
                title={t('inspector.face.printFace')}
                summaryValue={
                  pfStatus ? (
                    <b className={pfStatus.seated ? 'text-[var(--studio-accent-text)]' : 'warn'}>{pfStatus.badgeText}</b>
                  ) : undefined
                }
                open={showPrintFace}
                onToggle={() => setFacePrintOpen(v => !v)}
              >
                <div className="kv">
                  <span>{t('inspector.face.printFace')}</span>
                  <span className="inline-flex gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      aria-label={t('printFace.setAria')}
                      disabled={!planar || !fresh || busy}
                      data-tip={t('printFace.tipTitleShortcut', { shortcut: printFaceShortcut })}
                      data-tip-desc={planar ? t('inspector.printFace.tipPlanar') : t('inspector.printFace.tipNonPlanar')}
                      onClick={() => changes.printFace!.apply(sel1.body!, selection.faces[0].face)}
                    >
                      {pfStatus ? pfStatus.buttonText : t('printFace.setZ0Shortcut', { shortcut: printFaceShortcut })}
                    </Button>
                    {activePf && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        aria-label={t('printFace.resetAria')}
                        disabled={!fresh || busy}
                        onClick={() => changes.printFace!.reset(sel1.body!)}
                      >
                        {t('inspector.printFace.reset')}
                      </Button>
                    )}
                  </span>
                </div>
                {pfStatus?.warningDetail && (
                  <div className="hint warn" role="alert" aria-label={t('selTopo.printFaceWarnAria')}>
                    {pfStatus.warningDetail}
                  </div>
                )}
              </InspectorDisclosure>
            );
          })()}
      </div>
    );
  }

  if (sel1?.kind === 'edge' && sel1.edge && sel1.body?.mesh) {
    const it = measureItem(sel1.body.mesh, { body: selection.edges[0].body, edge: selection.edges[0].edge });
    return (
      <InspectorSection className="mb-2" title={t('inspector.edge.title')}>
        <div className="insp-kv-list flex flex-col gap-0.5">
          <div className="kv">
            <span>{t('inspector.face.type')}</span>
            <b>{localizeGeomLabel(it.label)}</b>
          </div>
          {it.label === 'Arc' && <div className="hint">{t('inspector.edge.arcSegmentHint')}</div>}
          {it.length !== undefined && (
            <div
              className="kv"
              aria-label={t('selTopo.edgeLengthAria')}
              title={
                it.lengthBasis === 'display mesh'
                  ? t('inspector.edge.lengthBasisMesh')
                  : it.lengthBasis === 'native'
                    ? t('inspector.edge.lengthBasisNative')
                    : undefined
              }
            >
              <span>{t('inspector.edge.length')}</span>
              <b>
                {quantityText(it.length, fmt(Math.round(it.length * 100) / 100))} mm
                {it.lengthBasis === 'display mesh' ? ` ${t('measure.meshSuffix')}` : ''}
              </b>
            </div>
          )}
          {it.radius !== undefined && (
            <div className="kv">
              <span>{t('inspector.face.radius')}</span>
              <b>{quantityText(it.radius, fmt(Math.round(it.radius * 1000) / 1000))} mm</b>
            </div>
          )}
          {sel1.edge.axis && (
            <div className="kv">
              <span>{t('inspector.edge.direction')}</span>
              <b>{sel1.edge.axis.toUpperCase()}</b>
            </div>
          )}
        </div>
        <div className="cad-scope-row flex flex-wrap gap-1.5 pt-1">
          {changes.edgeMove && (
            <Button
              variant="outline"
              size="xs"
              disabled={!fresh || busy}
              data-inspector-edge-move="true"
              onClick={() => changes.edgeMove!()}
            >
              {t('inspector.edge.moveEdge')}
            </Button>
          )}
          {changes.edgeRuledSurface && (
            <Button
              variant="outline"
              size="xs"
              disabled={!fresh || busy}
              data-inspector-edge-ruled="true"
              onClick={() => changes.edgeRuledSurface!()}
            >
              {t('inspector.edge.extrudeSurface')}
            </Button>
          )}
          {changes.edgePipe && (
            <Button
              variant="default"
              size="xs"
              disabled={!fresh || busy}
              data-inspector-edge-pipe="true"
              onClick={() => changes.edgePipe!()}
            >
              {t('inspector.edge.pipe8')}
            </Button>
          )}
          {changes.edgeSweep && (
            <Button
              variant="secondary"
              size="xs"
              disabled={!fresh || busy}
              data-inspector-edge-sweep="true"
              onClick={() => changes.edgeSweep!()}
            >
              {t('inspector.edge.sweep')}
            </Button>
          )}
          {changes.editEdgeSourceSketch && (
            <Button
              variant="outline"
              size="xs"
              disabled={!fresh || busy}
              data-inspector-edit-source-sketch="true"
              onClick={() => changes.editEdgeSourceSketch!()}
            >
              {t('inspector.edge.editSourceSketch')}
            </Button>
          )}
          <Button
            variant="outline"
            size="xs"
            aria-label={t('selTopo.edgeCurveAria')}
            disabled={!fresh || busy || (!sel1.edge.nativeJoint && !sel1.edge.straight && !sel1.edge.nativeCircle)}
            data-tip={t('inspector.edge.asCurve')}
            data-tip-desc={t('inspector.edge.asCurveDesc')}
            onClick={() => edgesToCurves()}
          >
            {t('inspector.edge.asCurve')}
          </Button>
          <InfoTip
            title={t('inspector.edge.copyScopeTitle')}
            desc={
              !fresh || busy
                ? t('inspector.edge.copyScopeWait')
                : sel1.edge.nativeJoint
                  ? t('inspector.edge.copyScopeNative')
                  : sel1.edge.straight
                    ? t('inspector.edge.copyScopeStraight')
                    : sel1.edge.nativeCircle
                      ? t('inspector.edge.copyScopeCircle')
                      : t('inspector.edge.copyScopeUnavailable')
            }
            auditId="native-edge-copy-scope"
          />
        </div>
      </InspectorSection>
    );
  }

  return null;
}
