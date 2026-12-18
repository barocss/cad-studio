import { humanizeFaceName } from '../app/humanizeEntityIds';
import type { Dispatch, SetStateAction, MouseEventHandler } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/engine/doc';
import { bodyPrintFace, isPlanarPrintFaceCandidate, type PrintFaceGroupAssessment } from '@barocss/cad-model/mfg';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { Selection } from '@barocss/cad-model/app/commands';
import { BODY_COLOURS, bodyName, lookOf, withLook } from '@barocss/cad-model/app/bodies';
import { formatBodyTopologyName } from './BodyBrowserRows';
import { measureItem } from '@barocss/cad-model/app/measure';
import { Button } from '@/components/ui/button';
import { PointCloudInspector } from './PointCloudInspector';
import { Icon } from './atoms';
import { InfoTip } from './InfoTip';
import { quantityText } from './quantityText';
import { describePrintFaceStatus } from './selectionInspectorHelpers';
export interface SelectionTopologySectionProps {
  selection: Selection;
  changes: { commit(next: StudioDoc): boolean; setSelection: Dispatch<SetStateAction<Selection>>; edgesToCurves(): void; edgePipe?(): void; edgeSweep?(): void; editEdgeSourceSketch?(): void; vertexStart3DSketch?(): void; vertexHole?(): void; vertex3DLine?(): void; vertex3DPipe?(): void; vertexThreePointPlaneSketch?(): void; onStartSketch?(): void; loadBendTable(body: BodyResult, file?: File): Promise<void>; setFlatView(key: string): void; setCutListView(open: boolean): void; separate(body: BodyResult): void; printFace?: { apply(body: BodyResult, faceIndex: number): void; reset(body: BodyResult): void; }; fitBounds?(bounds?: BodyResult["mesh"]["bounds"]): void; vertexExtrude?: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement>; }; matchBoxDimensions?: { width?: () => void; depth?: () => void; height?: () => void; }; deleteSelection?(): void; exportSelectedStep?(indices: readonly number[]): void; exportSelectedStl?(indices: readonly number[]): void; };
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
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
  fitBounds: ((bounds?: BodyResult["mesh"]["bounds"]) => void) | undefined;
  vertexExtrude: { disabled: boolean; open: MouseEventHandler<HTMLButtonElement>; } | undefined;
  matchBoxDimensions: { width?: () => void; depth?: () => void; height?: () => void; } | undefined;
  sel1: { kind: "face"; body: BodyResult; face: import("@barocss/cad-model/engine").DisplayFace; edge?: undefined; } | { kind: "edge"; body: BodyResult; edge: import("@barocss/cad-model/engine").DisplayEdge; face?: undefined; } | null;
  localizeGeomLabel: (raw?: string) => string | undefined;
  faceGeometry: { label: string; normal: undefined; } | { label: string; normal: import("@barocss/cad-model/engine").Vec3; } | null;
  faces: number;
  edges: number;
  selBodies: BodyResult[];
  scanCloudBody: BodyResult | undefined;
}
export function SelectionTopologySection(props: SelectionTopologySectionProps) {
  const { selection, changes, t, faceScopeId, facePrintOpen, setFacePrintOpen, doc, bodies, fresh, busy, printPending, printFacePlacement, commit, edgesToCurves, fitBounds, vertexExtrude, matchBoxDimensions, sel1, localizeGeomLabel, faceGeometry, faces, edges, selBodies, scanCloudBody } = props;
  return (
    <>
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
    </>
  );
}
