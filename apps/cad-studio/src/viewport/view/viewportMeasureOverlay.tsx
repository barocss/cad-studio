import type React from 'react';
import type { Vec3 } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Info, Pencil, Pin, X } from 'lucide-react';
import type { OrbitCamera } from '../camera';
import {
  projectMeasureAngleGeometry,
  projectMeasureDistanceGeometry,
  projectMeasureEdgeLengthGeometry,
  type MeasureOverlay,
} from '../measureOverlayModel';
import {
  computeMeasure3dPullOutOffset,
  projectMeasure3dPulledGeometry,
} from '../dimension3dPullOut';
import type { useStudioT } from '../../i18n/StudioLocaleContext';
import type { useViewportPointerInput } from '../viewportPointerInput';
import type { MeasureDriveEditState, MeasurePullState, ViewportProps } from './viewportTypes';

type Direct3dPullOutRef = ReturnType<typeof useViewportPointerInput>['overlay']['direct3dPullOut'];

export interface BuildMeasureOverlaysArgs {
  props: ViewportProps;
  cam: OrbitCamera;
  w: number;
  h: number;
  studioT: ReturnType<typeof useStudioT>;
  activeMeasureOverlay: MeasureOverlay | null;
  measureOverlayKey: string;
  direct3dPullOut: Direct3dPullOutRef;
  measureDriveEdit: MeasureDriveEditState | null;
  setMeasureDriveEdit: React.Dispatch<React.SetStateAction<MeasureDriveEditState | null>>;
  measureDriveInputRef: React.MutableRefObject<HTMLInputElement | null>;
  activeMeasurePull: { key: string; offsetVec: Vec3 } | null;
  setActiveMeasurePull: React.Dispatch<React.SetStateAction<{ key: string; offsetVec: Vec3 } | null>>;
  activeMeasurePullRef: React.MutableRefObject<MeasurePullState | null>;
  redrawOverlay: () => void;
  items: React.ReactNode[];
}

export interface BuildMeasureOverlaysResult {
  measureDriveControl: React.ReactNode;
  pinnedMeasureControls: React.ReactNode[];
}

/**
 * Clamps 3D measurement pill/editor X coordinates clear of the left floating Browser panel
 * (`--left-floating-end`) and right Inspector drawer (`--inspector-open-w`) so badges like
 * `[20 mm] | 핀 고정` or `90°` are never occluded behind side chrome (#1986, #1798).
 */
export function clampMeasureOverlayPillLeft(pillX: number, halfWidthPx = 96): string {
  const safeX = Number.isFinite(pillX) ? Math.round(pillX) : 0;
  const safeHalf = Number.isFinite(halfWidthPx) && halfWidthPx > 0 ? Math.round(halfWidthPx) : 96;
  return `clamp(calc(var(--left-floating-end, 64px) + ${safeHalf}px), ${safeX}px, calc(100% - var(--inspector-open-w, 16px) - ${safeHalf}px))`;
}

function clampMeasureOverlayPillTop(pillY: number): string {
  const safeY = Number.isFinite(pillY) ? Math.round(pillY) : 48;
  return `clamp(48px, ${safeY}px, calc(100% - 48px))`;
}

export function buildMeasureOverlays({
  props,
  cam,
  w,
  h,
  studioT,
  activeMeasureOverlay,
  measureOverlayKey,
  direct3dPullOut,
  measureDriveEdit,
  setMeasureDriveEdit,
  measureDriveInputRef,
  activeMeasurePull,
  setActiveMeasurePull,
  activeMeasurePullRef,
  redrawOverlay,
  items,
}: BuildMeasureOverlaysArgs): BuildMeasureOverlaysResult {
  const sk = props.sketch;

  const startMeasure3dPullDrag = (
    e: React.PointerEvent<HTMLElement>,
    opts: {
      key: string;
      a: Vec3;
      b: Vec3;
      defaultOffsetDir?: Vec3;
      initialOffsetVec?: Vec3;
      pinnedId?: string;
      onCleanClick?: () => void;
    },
  ) => {
    e.stopPropagation();
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const initial: Vec3 = opts.initialOffsetVec
      ? [opts.initialOffsetVec[0], opts.initialOffsetVec[1], opts.initialOffsetVec[2]]
      : [0, 0, 0];
    activeMeasurePullRef.current = {
      pointerId: e.pointerId,
      key: opts.key,
      a: opts.a,
      b: opts.b,
      defaultOffsetDir: opts.defaultOffsetDir,
      startClient: [e.clientX, e.clientY],
      initialOffsetVec: initial,
      lastOffsetVec: initial,
      moved: false,
      pinnedId: opts.pinnedId,
      onCleanClick: opts.onCleanClick,
    };
  };

  const moveMeasure3dPullDrag = (e: React.PointerEvent<HTMLElement>) => {
    const pull = activeMeasurePullRef.current;
    if (!pull || pull.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const res = computeMeasure3dPullOutOffset({
      a: pull.a,
      b: pull.b,
      defaultOffsetDir: pull.defaultOffsetDir,
      startClient: pull.startClient,
      currentClient: [e.clientX, e.clientY],
      initialOffsetVec: pull.initialOffsetVec,
      project: pt => cam.project(pt, w, h),
    });
    if (!res.moved) return;
    pull.moved = true;
    pull.lastOffsetVec = res.offsetVec;
    if (pull.pinnedId) {
      props.onUpdatePinnedMeasureOffset?.(pull.pinnedId, res.offsetVec);
    }
    setActiveMeasurePull({ key: pull.key, offsetVec: res.offsetVec });
    redrawOverlay();
  };

  const endMeasure3dPullDrag = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const pull = activeMeasurePullRef.current;
    if (!pull || pull.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    activeMeasurePullRef.current = null;
    if (cancelled) {
      setActiveMeasurePull(null);
      return;
    }
    if (pull.moved) {
      if (pull.pinnedId) {
        props.onUpdatePinnedMeasureOffset?.(pull.pinnedId, pull.lastOffsetVec);
        setActiveMeasurePull(null);
        redrawOverlay();
      } else {
        const pinned = props.onPinActiveMeasureWithOffset?.(pull.lastOffsetVec) ?? null;
        setActiveMeasurePull(null);
        redrawOverlay();
        if (pinned && pinned.canDriveDistance && props.onDrivePinnedMeasure) {
          const initial = pinned.expression
            ? `=${pinned.expression}`
            : String(Math.round(pinned.valueMm * 1000) / 1000);
          setMeasureDriveEdit({ key: `pinned:${pinned.id}`, draft: initial, error: null });
        }
      }
      return;
    }
    setActiveMeasurePull(null);
    redrawOverlay();
    pull.onCleanClick?.();
  };

  let measureDriveControl: React.ReactNode = null;
  const pinnedMeasureControls: React.ReactNode[] = [];
  const liveDirectPull = !sk && direct3dPullOut.current?.moved ? direct3dPullOut.current : null;
  if (liveDirectPull) {
    const ov = liveDirectPull.overlay;
    const vec = liveDirectPull.offsetVec;
    const a2 = cam.project(ov.a, w, h);
    const b2 = cam.project(ov.b, w, h);
    const da2 = cam.project([ov.a[0] + vec[0], ov.a[1] + vec[1], ov.a[2] + vec[2]], w, h);
    const db2 = cam.project([ov.b[0] + vec[0], ov.b[1] + vec[1], ov.b[2] + vec[2]], w, h);
    const directGeom = projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
    if (directGeom) {
      const pillW = Math.max(66, ov.label.length * 7.6 + 18);
      const center2 = ov.kind === 'diameter' ? cam.project(ov.center, w, h) : null;
      items.push(
        <g
          key="direct-3d-pullout-preview"
          className="measure"
          data-direct-3d-edge-pullout="true"
          data-measure-overlay-kind={ov.kind}
          data-measure-label={ov.label}
          data-measure-pullout-active="true"
        >
          <line x1={directGeom.extA[0]} y1={directGeom.extA[1]} x2={directGeom.extA[2]} y2={directGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
          <line x1={directGeom.extB[0]} y1={directGeom.extB[1]} x2={directGeom.extB[2]} y2={directGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
          <line x1={directGeom.dimA[0]} y1={directGeom.dimA[1]} x2={directGeom.dimB[0]} y2={directGeom.dimB[1]} className="measure-line" />
          <polygon points={directGeom.arrowA} className="measure-arrow" />
          <polygon points={directGeom.arrowB} className="measure-arrow" />
          <circle cx={directGeom.edgeA[0]} cy={directGeom.edgeA[1]} r={3} className="measure-point" />
          <circle cx={directGeom.edgeB[0]} cy={directGeom.edgeB[1]} r={3} className="measure-point" />
          {center2 && center2.every(Number.isFinite) && (
            <g data-measure-diameter-center="true">
              <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
              <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
              <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
            </g>
          )}
          <g data-measure-pill="true">
            <rect
              x={directGeom.pillX - pillW / 2}
              y={directGeom.pillY - 12}
              width={pillW}
              height={24}
              rx={6}
              className="measure-pill-bg"
            />
            <text x={directGeom.pillX} y={directGeom.pillY + 4} textAnchor="middle" className="measure-pill-text">
              {ov.label}
            </text>
          </g>
        </g>,
      );
    }
  }

  const activePinnedVisible = Boolean(
    props.activeMeasurePinId
    && props.pinnedMeasureDimensions?.some(item => !item.hidden && item.id === props.activeMeasurePinId),
  );
  if (activeMeasureOverlay && !sk && !liveDirectPull && !activePinnedVisible) {
    const livePullVec = activeMeasurePullRef.current?.moved && activeMeasurePullRef.current.key === measureOverlayKey
      ? activeMeasurePullRef.current.lastOffsetVec
      : activeMeasurePull && activeMeasurePull.key === measureOverlayKey
        ? activeMeasurePull.offsetVec
        : undefined;
    if (activeMeasureOverlay.kind === 'distance' || activeMeasureOverlay.kind === 'diameter') {
      const a2 = cam.project(activeMeasureOverlay.a, w, h);
      const b2 = cam.project(activeMeasureOverlay.b, w, h);
      const pulledGeom = livePullVec
        ? (() => {
            const da2 = cam.project([activeMeasureOverlay.a[0] + livePullVec[0], activeMeasureOverlay.a[1] + livePullVec[1], activeMeasureOverlay.a[2] + livePullVec[2]], w, h);
            const db2 = cam.project([activeMeasureOverlay.b[0] + livePullVec[0], activeMeasureOverlay.b[1] + livePullVec[1], activeMeasureOverlay.b[2] + livePullVec[2]], w, h);
            return projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
          })()
        : null;
      const geom = projectMeasureDistanceGeometry([a2[0], a2[1]], [b2[0], b2[1]], w, h);
      if (geom) {
        const pillX = pulledGeom ? pulledGeom.pillX : geom.pillX;
        const pillY = pulledGeom ? pulledGeom.pillY : geom.pillY;
        const isDrivable = activeMeasureOverlay.kind === 'distance'
          && Boolean(activeMeasureOverlay.drivable)
          && Boolean(props.onDriveMeasureDistance);
        const canPinActive = (activeMeasureOverlay.kind === 'distance' || activeMeasureOverlay.kind === 'diameter')
          && Boolean(props.canPinActiveMeasure)
          && Boolean(props.onPinActiveMeasure);
        const useHtmlPill = isDrivable || canPinActive;
        const center2 = activeMeasureOverlay.kind === 'diameter'
          ? cam.project(activeMeasureOverlay.center, w, h)
          : null;
        items.push(
          <g
            key="measure"
            className="measure"
            data-measure-overlay-kind={activeMeasureOverlay.kind}
            data-measure-label={activeMeasureOverlay.label}
            data-measure-pullout-active={pulledGeom ? 'true' : undefined}
          >
            {pulledGeom ? (
              <>
                <line x1={pulledGeom.extA[0]} y1={pulledGeom.extA[1]} x2={pulledGeom.extA[2]} y2={pulledGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
                <line x1={pulledGeom.extB[0]} y1={pulledGeom.extB[1]} x2={pulledGeom.extB[2]} y2={pulledGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
                <line x1={pulledGeom.dimA[0]} y1={pulledGeom.dimA[1]} x2={pulledGeom.dimB[0]} y2={pulledGeom.dimB[1]} className="measure-line" />
                <polygon points={pulledGeom.arrowA} className="measure-arrow" />
                <polygon points={pulledGeom.arrowB} className="measure-arrow" />
                <circle cx={pulledGeom.edgeA[0]} cy={pulledGeom.edgeA[1]} r={3} className="measure-point" />
                <circle cx={pulledGeom.edgeB[0]} cy={pulledGeom.edgeB[1]} r={3} className="measure-point" />
              </>
            ) : (
              <>
                <line x1={geom.tickA[0]} y1={geom.tickA[1]} x2={geom.tickA[2]} y2={geom.tickA[3]} className="measure-witness" />
                <line x1={geom.tickB[0]} y1={geom.tickB[1]} x2={geom.tickB[2]} y2={geom.tickB[3]} className="measure-witness" />
                <line x1={geom.ax} y1={geom.ay} x2={geom.bx} y2={geom.by} className="measure-line" />
                <polygon points={geom.arrowA} className="measure-arrow" />
                <polygon points={geom.arrowB} className="measure-arrow" />
                <circle cx={geom.ax} cy={geom.ay} r={3} className="measure-point" />
                <circle cx={geom.bx} cy={geom.by} r={3} className="measure-point" />
              </>
            )}
            {center2 && center2.every(Number.isFinite) && (
              <g data-measure-diameter-center="true">
                <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
              </g>
            )}
          </g>,
        );
        let secondaryAngleControl: React.ReactNode = null;
        if (activeMeasureOverlay.kind === 'distance' && activeMeasureOverlay.secondaryAngle) {
          const sec = activeMeasureOverlay.secondaryAngle;
          const sv3 = sec.vertex;
          const sarm = sec.armLen;
          const sEndA3: Vec3 = [
            sv3[0] + sec.dirA[0] * sarm,
            sv3[1] + sec.dirA[1] * sarm,
            sv3[2] + sec.dirA[2] * sarm,
          ];
          const sEndB3: Vec3 = [
            sv3[0] + sec.dirB[0] * sarm,
            sv3[1] + sec.dirB[1] * sarm,
            sv3[2] + sec.dirB[2] * sarm,
          ];
          const sv2 = cam.project(sv3, w, h);
          const sa2 = cam.project(sEndA3, w, h);
          const sb2 = cam.project(sEndB3, w, h);
          const sag = projectMeasureAngleGeometry([sv2[0], sv2[1]], [sa2[0], sa2[1]], [sb2[0], sb2[1]], w, h);
          if (sag) {
            items.push(
              <g
                key="measure-secondary-angle"
                className="measure"
                data-measure-secondary-angle="true"
                data-measure-label={sec.label}
              >
                <line x1={sag.vx} y1={sag.vy} x2={sag.rayAEnd[0]} y2={sag.rayAEnd[1]} className="measure-witness" />
                <line x1={sag.vx} y1={sag.vy} x2={sag.rayBEnd[0]} y2={sag.rayBEnd[1]} className="measure-witness" />
                <path d={sag.arcPath} className="measure-arc" fill="none" />
                <polygon points={sag.arrowA} className="measure-arrow" />
                <polygon points={sag.arrowB} className="measure-arrow" />
                <circle cx={sag.vx} cy={sag.vy} r={2.5} className="measure-point" />
              </g>,
            );
            secondaryAngleControl = (
              <div
                key="measure-secondary-angle-pill"
                className="measure-badge-group"
                data-measure-secondary-angle-pill="true"
                data-measure-angle-pill="true"
                style={{
                  left: clampMeasureOverlayPillLeft(sag.pillX, 56),
                  top: clampMeasureOverlayPillTop(sag.pillY),
                }}
              >
                <span className="measure-static-pill" data-measure-pill="true">
                  {sec.label}
                </span>
              </div>
            );
          }
        }
        let primaryDistanceControl: React.ReactNode = null;
        if (useHtmlPill) {
          const drivableInfo = activeMeasureOverlay.kind === 'distance' ? activeMeasureOverlay.drivable : undefined;
          const driveHandler = props.onDriveMeasureDistance;
          const allowZero = drivableInfo?.mode === 'body-translate';
          const editing = isDrivable && measureDriveEdit && measureDriveEdit.key === measureOverlayKey ? measureDriveEdit : null;
          const commitDrive = (rawDraft: string) => {
            if (!driveHandler) return;
            const trimmed = rawDraft.trim();
            if (!trimmed) {
              setMeasureDriveEdit({
                key: measureOverlayKey,
                draft: rawDraft,
                error: studioT(allowZero ? 'measure.driveErrorNonNegative' : 'measure.driveErrorPositive'),
              });
              return;
            }
            const parsedNum = Number(trimmed);
            const isPlainNumber = Number.isFinite(parsedNum) && !trimmed.startsWith('=');
            if (isPlainNumber && (allowZero ? parsedNum < 0 : parsedNum <= 1e-3)) {
              setMeasureDriveEdit({
                key: measureOverlayKey,
                draft: rawDraft,
                error: studioT(allowZero ? 'measure.driveErrorNonNegative' : 'measure.driveErrorPositive'),
              });
              return;
            }
            const res = driveHandler(isPlainNumber ? parsedNum : trimmed);
            if ('ok' in res && res.ok) {
              setMeasureDriveEdit(null);
            } else {
              setMeasureDriveEdit({ key: measureOverlayKey, draft: rawDraft, error: 'error' in res ? res.error : studioT('measure.driveErrorFailed') });
            }
          };
          primaryDistanceControl = editing ? (
            <div
              className="measure-drive-editor"
              data-measure-drive-editor="true"
              style={{ left: clampMeasureOverlayPillLeft(geom.pillX), top: clampMeasureOverlayPillTop(geom.pillY) }}
              onPointerDown={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
              onClick={e => e.stopPropagation()}
            >
              <Input
                ref={measureDriveInputRef}
                autoFocus
                type="text"
                inputMode="text"
                className="measure-drive-input"
                data-measure-inline-input="true"
                aria-label={studioT('measure.driveInputAria')}
                placeholder={studioT('measure.expressionPlaceholder')}
                value={editing.draft}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setMeasureDriveEdit({ key: measureOverlayKey, draft: e.target.value, error: null })}
                onKeyDown={e => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitDrive(editing.draft);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setMeasureDriveEdit(null);
                  }
                }}
                onKeyUp={e => e.stopPropagation()}
                onBlur={() => setMeasureDriveEdit(null)}
              />
              <span className="measure-drive-unit">mm</span>
              {editing.error && <div className="measure-drive-error" role="alert">{editing.error}</div>}
            </div>
          ) : (
            <div
              className="measure-badge-group"
              style={{ left: clampMeasureOverlayPillLeft(pillX), top: clampMeasureOverlayPillTop(pillY) }}
              onPointerDown={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
              onClick={e => e.stopPropagation()}
            >
              {isDrivable && drivableInfo ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-drive-pill"
                  data-measure-badge-edit="true"
                  data-measure-drive-pill="true"
                  data-measure-pill="true"
                  title={studioT('measure.pullOutOrEditHint')}
                  onPointerDown={e => startMeasure3dPullDrag(e, {
                    key: measureOverlayKey,
                    a: activeMeasureOverlay.a,
                    b: activeMeasureOverlay.b,
                    onCleanClick: () => {
                      const initial = String(Math.round(drivableInfo.currentMm * 1000) / 1000);
                      setMeasureDriveEdit({ key: measureOverlayKey, draft: initial, error: null });
                    },
                  })}
                  onPointerMove={moveMeasure3dPullDrag}
                  onPointerUp={e => endMeasure3dPullDrag(e, false)}
                  onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                  onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                >
                  <span>{activeMeasureOverlay.label}</span>
                  <Pencil className="measure-drive-pencil size-3 shrink-0 opacity-80" aria-hidden="true" />
                </Button>
              ) : (
                <span
                  className="measure-static-pill"
                  data-measure-pill="true"
                  title={studioT('measure.pullOutPinHint')}
                  style={{ cursor: 'grab' }}
                  onPointerDown={e => startMeasure3dPullDrag(e, {
                    key: measureOverlayKey,
                    a: activeMeasureOverlay.a,
                    b: activeMeasureOverlay.b,
                  })}
                  onPointerMove={moveMeasure3dPullDrag}
                  onPointerUp={e => endMeasure3dPullDrag(e, false)}
                  onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                  onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
                >
                  {activeMeasureOverlay.label}
                </span>
              )}
              {canPinActive && props.onPinActiveMeasure && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="measure-pin-btn"
                  data-measure-pin-btn="true"
                  title={studioT('measure.pinCanvasDimAria')}
                  aria-label={studioT('measure.pinCanvasDimAria')}
                  onClick={e => {
                    e.stopPropagation();
                    e.preventDefault();
                    props.onPinActiveMeasure?.();
                  }}
                >
                  <Pin className="size-3.5" aria-hidden="true" />
                  <span>{studioT('measure.pinCanvasDim')}</span>
                </Button>
              )}
            </div>
          );
        } else {
          primaryDistanceControl = (
            <div
              className="measure-badge-group"
              style={{ left: clampMeasureOverlayPillLeft(pillX, 64), top: clampMeasureOverlayPillTop(pillY) }}
            >
              <span className="measure-static-pill" data-measure-pill="true">
                {activeMeasureOverlay.label}
              </span>
            </div>
          );
        }
        measureDriveControl = secondaryAngleControl ? (
          <>
            {primaryDistanceControl}
            {secondaryAngleControl}
          </>
        ) : primaryDistanceControl;
      }
    } else if (activeMeasureOverlay.kind === 'edge-length') {
      const a2 = cam.project(activeMeasureOverlay.a, w, h);
      const b2 = cam.project(activeMeasureOverlay.b, w, h);
      const mid3: Vec3 = [
        (activeMeasureOverlay.a[0] + activeMeasureOverlay.b[0]) * 0.5,
        (activeMeasureOverlay.a[1] + activeMeasureOverlay.b[1]) * 0.5,
        (activeMeasureOverlay.a[2] + activeMeasureOverlay.b[2]) * 0.5,
      ];
      const hintStep = Math.max(1, activeMeasureOverlay.lengthMm * 0.25);
      const hint3: Vec3 = [
        mid3[0] + activeMeasureOverlay.offsetDir[0] * hintStep,
        mid3[1] + activeMeasureOverlay.offsetDir[1] * hintStep,
        mid3[2] + activeMeasureOverlay.offsetDir[2] * hintStep,
      ];
      const hint2 = cam.project(hint3, w, h);
      const pulledElGeom = livePullVec
        ? (() => {
            const da2 = cam.project([activeMeasureOverlay.a[0] + livePullVec[0], activeMeasureOverlay.a[1] + livePullVec[1], activeMeasureOverlay.a[2] + livePullVec[2]], w, h);
            const db2 = cam.project([activeMeasureOverlay.b[0] + livePullVec[0], activeMeasureOverlay.b[1] + livePullVec[1], activeMeasureOverlay.b[2] + livePullVec[2]], w, h);
            return projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
          })()
        : null;
      const elGeom = pulledElGeom ?? projectMeasureEdgeLengthGeometry(
        [a2[0], a2[1]],
        [b2[0], b2[1]],
        [hint2[0], hint2[1]],
        w,
        h,
      );
      if (elGeom) {
        const canPinActive = Boolean(props.canPinActiveMeasure) && Boolean(props.onPinActiveMeasure);
        items.push(
          <g
            key="measure"
            className="measure"
            data-measure-overlay-kind="edge-length"
            data-measure-label={activeMeasureOverlay.label}
            data-measure-pullout-active={pulledElGeom ? 'true' : undefined}
          >
            <line x1={elGeom.extA[0]} y1={elGeom.extA[1]} x2={elGeom.extA[2]} y2={elGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={elGeom.extB[0]} y1={elGeom.extB[1]} x2={elGeom.extB[2]} y2={elGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={elGeom.dimA[0]} y1={elGeom.dimA[1]} x2={elGeom.dimB[0]} y2={elGeom.dimB[1]} className="measure-line" />
            <polygon points={elGeom.arrowA} className="measure-arrow" />
            <polygon points={elGeom.arrowB} className="measure-arrow" />
            <circle cx={elGeom.edgeA[0]} cy={elGeom.edgeA[1]} r={3} className="measure-point" />
            <circle cx={elGeom.edgeB[0]} cy={elGeom.edgeB[1]} r={3} className="measure-point" />
          </g>,
        );
        if (canPinActive && props.onPinActiveMeasure) {
          measureDriveControl = (
            <div
              className="measure-badge-group"
              style={{ left: clampMeasureOverlayPillLeft(elGeom.pillX), top: clampMeasureOverlayPillTop(elGeom.pillY) }}
              onPointerDown={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
              onClick={e => e.stopPropagation()}
            >
              <span
                className="measure-static-pill"
                data-measure-pill="true"
                title={studioT('measure.pullOutPinHint')}
                style={{ cursor: 'grab' }}
                onPointerDown={e => startMeasure3dPullDrag(e, {
                  key: measureOverlayKey,
                  a: activeMeasureOverlay.a,
                  b: activeMeasureOverlay.b,
                  defaultOffsetDir: activeMeasureOverlay.offsetDir,
                })}
                onPointerMove={moveMeasure3dPullDrag}
                onPointerUp={e => endMeasure3dPullDrag(e, false)}
                onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
              >
                {activeMeasureOverlay.label}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="measure-pin-btn"
                data-measure-pin-btn="true"
                title={studioT('measure.pinCanvasDimAria')}
                aria-label={studioT('measure.pinCanvasDimAria')}
                onClick={e => {
                  e.stopPropagation();
                  e.preventDefault();
                  props.onPinActiveMeasure?.();
                }}
              >
                <Pin className="size-3.5" aria-hidden="true" />
                <span>{studioT('measure.pinCanvasDim')}</span>
              </Button>
            </div>
          );
        } else {
          measureDriveControl = (
            <div
              className="measure-badge-group"
              style={{ left: clampMeasureOverlayPillLeft(elGeom.pillX, 64), top: clampMeasureOverlayPillTop(elGeom.pillY) }}
            >
              <span className="measure-static-pill" data-measure-pill="true">
                {activeMeasureOverlay.label}
              </span>
            </div>
          );
        }
      }
    } else if (activeMeasureOverlay.kind === 'angle') {
      const v3 = activeMeasureOverlay.vertex;
      const arm = activeMeasureOverlay.armLen;
      const endA3: Vec3 = [
        v3[0] + activeMeasureOverlay.dirA[0] * arm,
        v3[1] + activeMeasureOverlay.dirA[1] * arm,
        v3[2] + activeMeasureOverlay.dirA[2] * arm,
      ];
      const endB3: Vec3 = [
        v3[0] + activeMeasureOverlay.dirB[0] * arm,
        v3[1] + activeMeasureOverlay.dirB[1] * arm,
        v3[2] + activeMeasureOverlay.dirB[2] * arm,
      ];
      const v2 = cam.project(v3, w, h);
      const a2 = cam.project(endA3, w, h);
      const b2 = cam.project(endB3, w, h);
      const ag = projectMeasureAngleGeometry([v2[0], v2[1]], [a2[0], a2[1]], [b2[0], b2[1]], w, h);
      if (ag) {
        items.push(
          <g
            key="measure"
            className="measure"
            data-measure-overlay-kind="angle"
            data-measure-label={activeMeasureOverlay.label}
          >
            <line x1={ag.vx} y1={ag.vy} x2={ag.rayAEnd[0]} y2={ag.rayAEnd[1]} className="measure-witness" />
            <line x1={ag.vx} y1={ag.vy} x2={ag.rayBEnd[0]} y2={ag.rayBEnd[1]} className="measure-witness" />
            <path d={ag.arcPath} className="measure-arc" fill="none" />
            <polygon points={ag.arrowA} className="measure-arrow" />
            <polygon points={ag.arrowB} className="measure-arrow" />
            <circle cx={ag.vx} cy={ag.vy} r={3} className="measure-point" />
          </g>,
        );
        measureDriveControl = (
          <div
            className="measure-badge-group"
            data-measure-overlay-kind="angle"
            data-measure-angle-pill="true"
            style={{
              left: clampMeasureOverlayPillLeft(ag.pillX, 56),
              top: clampMeasureOverlayPillTop(ag.pillY),
            }}
          >
            <span className="measure-static-pill" data-measure-pill="true">
              {activeMeasureOverlay.label}
            </span>
          </div>
        );
      }
    }
  }

  if (!sk && props.pinnedMeasureDimensions?.length) {
    const samePt3 = (p: Vec3, q: Vec3) =>
      Math.abs(p[0] - q[0]) < 1e-3 && Math.abs(p[1] - q[1]) < 1e-3 && Math.abs(p[2] - q[2]) < 1e-3;
    const sameSegment3 = (a1: Vec3, b1: Vec3, a2: Vec3, b2: Vec3) =>
      (samePt3(a1, a2) && samePt3(b1, b2)) || (samePt3(a1, b2) && samePt3(b1, a2));
    for (const pinned of props.pinnedMeasureDimensions) {
      if (pinned.hidden) continue;
      // Hide the old pinned copy of the exact segment currently being re-pulled directly from a 3D edge.
      if (liveDirectPull && sameSegment3(pinned.points[0], pinned.points[1], liveDirectPull.overlay.a, liveDirectPull.overlay.b)) {
        continue;
      }
      // Avoid overlapping duplicate pills (`4040 mmmm`) while an unpinned activeMeasureOverlay inspects the same segment.
      if (activeMeasureOverlay && !liveDirectPull && !activePinnedVisible) {
        if (props.activeMeasurePinId && pinned.id === props.activeMeasurePinId) continue;
        if (
          activeMeasureOverlay.kind !== 'angle'
          && sameSegment3(pinned.points[0], pinned.points[1], activeMeasureOverlay.a, activeMeasureOverlay.b)
        ) {
          continue;
        }
      }
      const pinnedKind = pinned.kind ?? 'distance';
      const a2 = cam.project(pinned.points[0], w, h);
      const b2 = cam.project(pinned.points[1], w, h);
      const effectivePinnedOffset = activeMeasurePullRef.current?.moved && activeMeasurePullRef.current.pinnedId === pinned.id
        ? activeMeasurePullRef.current.lastOffsetVec
        : activeMeasurePull && activeMeasurePull.key === `pinned:${pinned.id}`
          ? activeMeasurePull.offsetVec
          : pinned.offsetVec;
      const pinnedPulledGeom = effectivePinnedOffset
        ? (() => {
            const ov = effectivePinnedOffset;
            const da2 = cam.project([pinned.points[0][0] + ov[0], pinned.points[0][1] + ov[1], pinned.points[0][2] + ov[2]], w, h);
            const db2 = cam.project([pinned.points[1][0] + ov[0], pinned.points[1][1] + ov[1], pinned.points[1][2] + ov[2]], w, h);
            return projectMeasure3dPulledGeometry([a2[0], a2[1]], [b2[0], b2[1]], [da2[0], da2[1]], [db2[0], db2[1]], w, h);
          })()
        : null;
      let pillX = 0;
      let pillY = 0;
      if (pinnedPulledGeom) {
        pillX = pinnedPulledGeom.pillX;
        pillY = pinnedPulledGeom.pillY;
        const center2 = pinnedKind === 'diameter' && pinned.center
          ? cam.project(pinned.center, w, h)
          : null;
        items.push(
          <g
            key={`pinned-measure-${pinned.id}`}
            className="measure measure-pinned"
            data-pinned-measure-id={pinned.id}
            data-measure-overlay-kind={pinnedKind}
            data-measure-label={pinned.label}
            data-measure-pulled="true"
          >
            <line x1={pinnedPulledGeom.extA[0]} y1={pinnedPulledGeom.extA[1]} x2={pinnedPulledGeom.extA[2]} y2={pinnedPulledGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={pinnedPulledGeom.extB[0]} y1={pinnedPulledGeom.extB[1]} x2={pinnedPulledGeom.extB[2]} y2={pinnedPulledGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={pinnedPulledGeom.dimA[0]} y1={pinnedPulledGeom.dimA[1]} x2={pinnedPulledGeom.dimB[0]} y2={pinnedPulledGeom.dimB[1]} className="measure-line" />
            <polygon points={pinnedPulledGeom.arrowA} className="measure-arrow" />
            <polygon points={pinnedPulledGeom.arrowB} className="measure-arrow" />
            <circle cx={pinnedPulledGeom.edgeA[0]} cy={pinnedPulledGeom.edgeA[1]} r={3} className="measure-point" />
            <circle cx={pinnedPulledGeom.edgeB[0]} cy={pinnedPulledGeom.edgeB[1]} r={3} className="measure-point" />
            {center2 && center2.every(Number.isFinite) && (
              <g data-measure-diameter-center="true">
                <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
              </g>
            )}
          </g>,
        );
      } else if (pinnedKind === 'edge-length') {
        const mid3: Vec3 = [
          (pinned.points[0][0] + pinned.points[1][0]) * 0.5,
          (pinned.points[0][1] + pinned.points[1][1]) * 0.5,
          (pinned.points[0][2] + pinned.points[1][2]) * 0.5,
        ];
        const od = pinned.offsetDir;
        const hintStep = Math.max(1, pinned.valueMm * 0.25);
        const hint2 = od
          ? cam.project([mid3[0] + od[0] * hintStep, mid3[1] + od[1] * hintStep, mid3[2] + od[2] * hintStep], w, h)
          : null;
        const elGeom = projectMeasureEdgeLengthGeometry(
          [a2[0], a2[1]],
          [b2[0], b2[1]],
          hint2 ? [hint2[0], hint2[1]] : null,
          w,
          h,
        );
        if (!elGeom) continue;
        pillX = elGeom.pillX;
        pillY = elGeom.pillY;
        items.push(
          <g
            key={`pinned-measure-${pinned.id}`}
            className="measure measure-pinned"
            data-pinned-measure-id={pinned.id}
            data-measure-overlay-kind="edge-length"
            data-measure-label={pinned.label}
          >
            <line x1={elGeom.extA[0]} y1={elGeom.extA[1]} x2={elGeom.extA[2]} y2={elGeom.extA[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={elGeom.extB[0]} y1={elGeom.extB[1]} x2={elGeom.extB[2]} y2={elGeom.extB[3]} className="measure-witness" data-measure-extension-line="true" />
            <line x1={elGeom.dimA[0]} y1={elGeom.dimA[1]} x2={elGeom.dimB[0]} y2={elGeom.dimB[1]} className="measure-line" />
            <polygon points={elGeom.arrowA} className="measure-arrow" />
            <polygon points={elGeom.arrowB} className="measure-arrow" />
            <circle cx={elGeom.edgeA[0]} cy={elGeom.edgeA[1]} r={3} className="measure-point" />
            <circle cx={elGeom.edgeB[0]} cy={elGeom.edgeB[1]} r={3} className="measure-point" />
          </g>,
        );
      } else {
        const geom = projectMeasureDistanceGeometry([a2[0], a2[1]], [b2[0], b2[1]], w, h);
        if (!geom) continue;
        pillX = geom.pillX;
        pillY = geom.pillY;
        const center2 = pinnedKind === 'diameter' && pinned.center
          ? cam.project(pinned.center, w, h)
          : null;
        items.push(
          <g
            key={`pinned-measure-${pinned.id}`}
            className="measure measure-pinned"
            data-pinned-measure-id={pinned.id}
            data-measure-overlay-kind={pinnedKind}
            data-measure-label={pinned.label}
          >
            <line x1={geom.tickA[0]} y1={geom.tickA[1]} x2={geom.tickA[2]} y2={geom.tickA[3]} className="measure-witness" />
            <line x1={geom.tickB[0]} y1={geom.tickB[1]} x2={geom.tickB[2]} y2={geom.tickB[3]} className="measure-witness" />
            <line x1={geom.ax} y1={geom.ay} x2={geom.bx} y2={geom.by} className="measure-line" />
            <polygon points={geom.arrowA} className="measure-arrow" />
            <polygon points={geom.arrowB} className="measure-arrow" />
            <circle cx={geom.ax} cy={geom.ay} r={3} className="measure-point" />
            <circle cx={geom.bx} cy={geom.by} r={3} className="measure-point" />
            {center2 && center2.every(Number.isFinite) && (
              <g data-measure-diameter-center="true">
                <line x1={center2[0] - 7} y1={center2[1]} x2={center2[0] + 7} y2={center2[1]} className="measure-witness" />
                <line x1={center2[0]} y1={center2[1] - 7} x2={center2[0]} y2={center2[1] + 7} className="measure-witness" />
                <circle cx={center2[0]} cy={center2[1]} r={2.5} className="measure-point" />
              </g>
            )}
          </g>,
        );
      }
      const editKey = `pinned:${pinned.id}`;
      const editing = measureDriveEdit && measureDriveEdit.key === editKey ? measureDriveEdit : null;
      const canDrivePinned = pinned.canDriveDistance && Boolean(props.onDrivePinnedMeasure);
      const commitPinnedDrive = (rawDraft: string) => {
        if (!props.onDrivePinnedMeasure) return;
        const trimmed = rawDraft.trim();
        if (!trimmed) {
          setMeasureDriveEdit({ key: editKey, draft: rawDraft, error: studioT('measure.driveErrorNonNegative') });
          return;
        }
        const parsedNum = Number(trimmed);
        const isPlainNumber = Number.isFinite(parsedNum) && !trimmed.startsWith('=');
        if (isPlainNumber && parsedNum < 0) {
          setMeasureDriveEdit({ key: editKey, draft: rawDraft, error: studioT('measure.driveErrorNonNegative') });
          return;
        }
        const res = props.onDrivePinnedMeasure(pinned.id, isPlainNumber ? parsedNum : trimmed);
        if ('ok' in res && res.ok) {
          setMeasureDriveEdit(null);
        } else {
          setMeasureDriveEdit({ key: editKey, draft: rawDraft, error: 'error' in res ? res.error : studioT('measure.driveErrorFailed') });
        }
      };
      pinnedMeasureControls.push(
        editing ? (
          <div
            key={editKey}
            className="measure-drive-editor"
            data-measure-drive-editor="true"
            data-pinned-measure-id={pinned.id}
            style={{ left: clampMeasureOverlayPillLeft(pillX), top: clampMeasureOverlayPillTop(pillY) }}
            onPointerDown={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            onWheel={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
          >
            <Input
              autoFocus
              type="text"
              inputMode="text"
              className="measure-drive-input"
              data-measure-inline-input="true"
              aria-label={studioT('measure.driveInputAria')}
              placeholder={studioT('measure.expressionPlaceholder')}
              value={editing.draft}
              onFocus={e => e.currentTarget.select()}
              onChange={e => setMeasureDriveEdit({ key: editKey, draft: e.target.value, error: null })}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPinnedDrive(editing.draft);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setMeasureDriveEdit(null);
                }
              }}
              onKeyUp={e => e.stopPropagation()}
              onBlur={() => setMeasureDriveEdit(null)}
            />
            <span className="measure-drive-unit">mm</span>
            {editing.error && <div className="measure-drive-error" role="alert">{editing.error}</div>}
          </div>
        ) : (
          <div
            key={editKey}
            className="measure-badge-group measure-pinned-group"
            data-pinned-measure-id={pinned.id}
            style={{ left: clampMeasureOverlayPillLeft(pillX), top: clampMeasureOverlayPillTop(pillY) }}
            onPointerDown={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            onWheel={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
          >
            {canDrivePinned ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="measure-drive-pill measure-pinned-pill"
                data-measure-badge-edit="true"
                data-measure-pill="true"
                title={studioT('measure.pullOutOrEditHint')}
                onPointerDown={e => startMeasure3dPullDrag(e, {
                  key: editKey,
                  a: pinned.points[0],
                  b: pinned.points[1],
                  defaultOffsetDir: pinned.offsetDir,
                  initialOffsetVec: pinned.offsetVec,
                  pinnedId: pinned.id,
                  onCleanClick: () => {
                    const initial = pinned.expression
                      ? `=${pinned.expression}`
                      : String(Math.round(pinned.valueMm * 1000) / 1000);
                    setMeasureDriveEdit({ key: editKey, draft: initial, error: null });
                  },
                })}
                onPointerMove={moveMeasure3dPullDrag}
                onPointerUp={e => endMeasure3dPullDrag(e, false)}
                onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
              >
                <span>{pinned.label}</span>
                <Pencil className="measure-drive-pencil size-3 shrink-0 opacity-80" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="measure-static-pill measure-pinned-pill"
                data-measure-pill="true"
                title={studioT('measure.pullOutRepositionHint')}
                onPointerDown={e => startMeasure3dPullDrag(e, {
                  key: editKey,
                  a: pinned.points[0],
                  b: pinned.points[1],
                  defaultOffsetDir: pinned.offsetDir,
                  initialOffsetVec: pinned.offsetVec,
                  pinnedId: pinned.id,
                  onCleanClick: () => {
                    props.onInspectPinnedMeasure?.(pinned.id);
                  },
                })}
                onPointerMove={moveMeasure3dPullDrag}
                onPointerUp={e => endMeasure3dPullDrag(e, false)}
                onPointerCancel={e => endMeasure3dPullDrag(e, true)}
                onLostPointerCapture={e => endMeasure3dPullDrag(e, false)}
              >
                <span>{pinned.label}</span>
              </Button>
            )}
            {props.onInspectPinnedMeasure && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="measure-pinned-remove"
                data-pinned-measure-inspect={pinned.id}
                aria-label={studioT('measure.inspectPinnedDimAria')}
                title={studioT('measure.inspectPinnedDimAria')}
                onClick={e => {
                  e.stopPropagation();
                  e.preventDefault();
                  props.onInspectPinnedMeasure?.(pinned.id);
                }}
              >
                <Info className="size-3" aria-hidden="true" />
              </Button>
            )}
            {props.onRemovePinnedMeasure && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="measure-pinned-remove"
                data-pinned-measure-remove={pinned.id}
                aria-label={studioT('measure.removePinnedDimAria')}
                onClick={e => {
                  e.stopPropagation();
                  e.preventDefault();
                  if (measureDriveEdit?.key === editKey) setMeasureDriveEdit(null);
                  props.onRemovePinnedMeasure?.(pinned.id);
                }}
              >
                <X className="size-3" aria-hidden="true" />
              </Button>
            )}
          </div>
        ),
      );
    }
  }

  return { measureDriveControl, pinnedMeasureControls };
}
