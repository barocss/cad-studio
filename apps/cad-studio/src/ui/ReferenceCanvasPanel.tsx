import { useRef } from 'react';
import type { CanvasTraceChannelSummary, ReferenceCanvasesController } from '../state/useReferenceCanvases';
import { Icon } from './atoms';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { useStudioT } from '../i18n/StudioLocaleContext';
function traceChannelLabel(channel: 'alpha' | 'luminance'): string {
  return channel === 'alpha' ? 'Transparency' : 'Brightness';
}

function formatTraceLoops(outerCount: number, holeCount: number): string {
  return `${outerCount} outer, ${holeCount} hole${holeCount === 1 ? '' : 's'}`;
}

export function ReferenceCanvasPanel({
  controller,
  inSketch = false,
}: {
  controller: ReferenceCanvasesController;
  inSketch?: boolean;
}) {
  const t = useStudioT();
  const fileInput = useRef<HTMLInputElement>(null);
  const {
    canvases, selected, setSelectedId, isLocked, toggleLocked, planeChoices, planeKeyFor,
    calibrating, traceSession, addFromFile, previewPatch, commitPatch, commitDraftIfAny,
    setHidden, remove, setPlaneChoice, detachPlane, startCalibration, cancelCalibration,
    setCalibrationTargetText, applyCalibration, openTrace, closeTrace,
    updateTraceOptions, commitTraceToSketch,
  } = controller;

  const activeCanvas = selected ?? (inSketch ? canvases[0] ?? null : null);
  if (!activeCanvas) return null;
  const canvasLocked = isLocked(activeCanvas.id);

  const isCalibratingThis = calibrating?.canvasId === activeCanvas.id;
  const isTracingThis = traceSession?.canvasId === activeCanvas.id;
  const widthMm = activeCanvas.widthPx * activeCanvas.scale;
  const heightMm = activeCanvas.heightPx * activeCanvas.scale;
  const currentPlaneKey = planeKeyFor(activeCanvas);

  return (
    <aside className="card props" aria-label={t('refCanvas.aria.panel')}>
      <div className="card-title flex items-center justify-between gap-2">
        <span>{t('sketch.ref.canvasTitle')}</span>
        <div className="flex items-center gap-1">
          <input
            ref={fileInput}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
            className="sr-only"
            aria-label={t('refCanvas.aria.replaceImage')}
            onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void addFromFile(file);
            }}
          />
          <Button type="button" variant="outline" size="sm" aria-label={t('refCanvas.aria.addImage')} onClick={() => fileInput.current?.click()}>
            {t('sketch.ref.addImage')}
          </Button>
          {!inSketch && (
            <Button type="button" variant="outline" size="sm" aria-label={t('refCanvas.aria.close')} onClick={() => {
              cancelCalibration();
              closeTrace();
              setSelectedId(null);
            }}>
              <Icon name="close" small />
            </Button>
          )}
        </div>
      </div>

      {canvases.length > 1 && (
        <label className="text-xs">
          {t('refCanvas.canvas')}
          <Select value={activeCanvas.id} onValueChange={setSelectedId}>
            <SelectTrigger aria-label={t('refCanvas.aria.active')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {canvases.map(c => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}

      <div className="kv">
        <strong className="truncate">{activeCanvas.name}</strong>
        <span className="muted small">{widthMm.toFixed(1)} × {heightMm.toFixed(1)} mm ({activeCanvas.widthPx}×{activeCanvas.heightPx} px)</span>
      </div>

      {!inSketch && (
        <label className="flex flex-col gap-1 text-xs">
          <span>{t('refCanvas.plane')}</span>
          <Select value={currentPlaneKey} onValueChange={v => setPlaneChoice(activeCanvas.id, v)}>
            <SelectTrigger aria-label={t('refCanvas.aria.plane')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {planeChoices.map(choice => (
                <SelectItem key={choice.key} value={choice.key}>{choice.label}</SelectItem>
              ))}
              {currentPlaneKey === 'detached-construction' && (
                <SelectItem value="detached-construction">{t('refCanvas.planeDetached')}</SelectItem>
              )}
              {currentPlaneKey === 'custom-face' && (
                <SelectItem value="custom-face">{t('refCanvas.planeSavedFace')}</SelectItem>
              )}
            </SelectContent>
          </Select>
          {activeCanvas.planeRef !== undefined && (
            <Button
              type="button"
              variant="outline" size="sm"
              aria-label={t('refCanvas.aria.detachPlane')}
              onClick={() => detachPlane(activeCanvas.id)}
            >
              {t('refCanvas.detachPlane')}
            </Button>
          )}
        </label>
      )}

      <label className="flex flex-col gap-1 text-xs">
        <span className="flex justify-between">
          <span>{t('sketch.ref.opacity')}</span>
          <span className="muted">{Math.round(activeCanvas.opacity * 100)}%</span>
        </span>
        <Slider
          aria-label={t('refCanvas.aria.opacity')}
          min={0.05}
          max={1}
          step={0.05}
          value={activeCanvas.opacity}
          onChange={e => {
            const val = Number(e.target.value);
            if (Number.isFinite(val)) previewPatch(activeCanvas.id, { opacity: val });
          }}
          onPointerUp={() => commitDraftIfAny(activeCanvas.id)}
          onBlur={() => commitDraftIfAny(activeCanvas.id)}
          onKeyUp={() => commitDraftIfAny(activeCanvas.id)}
        />
      </label>

      {!inSketch && (
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          <label>
            {t('refCanvas.offsetX')}
            <Input
              type="number"
              aria-label={t('refCanvas.aria.offsetX')}
              step={1}
              value={Number(activeCanvas.offsetX.toFixed(3))}
              onChange={e => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) commitPatch(activeCanvas.id, { offsetX: v });
              }}
            />
          </label>
          <label>
            {t('refCanvas.offsetY')}
            <Input
              type="number"
              aria-label={t('refCanvas.aria.offsetY')}
              step={1}
              value={Number(activeCanvas.offsetY.toFixed(3))}
              onChange={e => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) commitPatch(activeCanvas.id, { offsetY: v });
              }}
            />
          </label>
          <label>
            {t('refCanvas.rotation')}
            <Input
              type="number"
              aria-label={t('refCanvas.aria.rotation')}
              step={5}
              value={Number(activeCanvas.rotationDeg.toFixed(2))}
              onChange={e => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) commitPatch(activeCanvas.id, { rotationDeg: v });
              }}
            />
          </label>
          <label>
            {t('refCanvas.scale')}
            <Input
              type="number"
              aria-label={t('refCanvas.aria.scale')}
              step={0.05}
              min={0.0001}
              value={Number(activeCanvas.scale.toFixed(5))}
              onChange={e => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) commitPatch(activeCanvas.id, { scale: v });
              }}
            />
          </label>
        </div>
      )}

      {inSketch && (
        <div className="flex items-end gap-1.5 text-xs">
          <label className="flex flex-1 flex-col gap-0.5">
            <span className="text-[10.5px] text-muted-foreground">{t('sketch.ref.widthMm')}</span>
            <Input
              type="number"
              aria-label={t('refCanvas.aria.widthMm')}
              data-canvas-sketch-width="true"
              className="h-7 font-mono text-xs"
              step={1}
              min={1}
              value={Number(widthMm.toFixed(1))}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
              }}
              onChange={e => {
                const nextW = Number(e.target.value);
                if (Number.isFinite(nextW) && nextW > 0 && activeCanvas.widthPx > 0) {
                  commitPatch(activeCanvas.id, { scale: nextW / activeCanvas.widthPx });
                }
              }}
            />
          </label>
          <Button
            type="button"
            size="sm"
            variant={canvasLocked ? 'secondary' : 'outline'}
            className="h-7 px-2 text-xs"
            aria-pressed={canvasLocked}
            aria-label={canvasLocked ? t('refCanvas.aria.unlock') : t('refCanvas.aria.lock')}
            data-canvas-lock-toggle="true"
            title={canvasLocked ? t('refCanvas.tip.locked') : t('refCanvas.tip.unlocked')}
            onClick={() => toggleLocked(activeCanvas.id)}
          >
            <Icon name={canvasLocked ? 'lock' : 'lock_open'} small />
            {canvasLocked ? t('sketch.ref.locked') : t('sketch.ref.unlocked')}
          </Button>
        </div>
      )}

      <div className="row-actions flex-wrap">
        <Button
          type="button"
          size="sm"
          variant={activeCanvas.flipX ? 'secondary' : 'outline'}
          aria-pressed={!!activeCanvas.flipX}
          aria-label={t('refCanvas.aria.flipH')}
          onClick={() => commitPatch(activeCanvas.id, { flipX: !activeCanvas.flipX })}
        >
          {t('sketch.transform.flipH')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeCanvas.flipY ? 'secondary' : 'outline'}
          aria-pressed={!!activeCanvas.flipY}
          aria-label={t('refCanvas.aria.flipV')}
          onClick={() => commitPatch(activeCanvas.id, { flipY: !activeCanvas.flipY })}
        >
          {t('sketch.transform.flipV')}
        </Button>
        <Button
          type="button"
          variant="outline" size="sm"
          aria-label={activeCanvas.hidden ? t('refCanvas.aria.show') : t('refCanvas.aria.hide')}
          onClick={() => setHidden(activeCanvas.id, !activeCanvas.hidden)}
        >
          {activeCanvas.hidden ? t('sketch.ref.show') : t('sketch.ref.hide')}
        </Button>
        {!inSketch && (
          <Button
            type="button"
            variant="outline" size="sm"
            aria-label={t('refCanvas.aria.remove')}
            onClick={() => remove(activeCanvas.id)}
          >
            {t('refCanvas.delete')}
          </Button>
        )}
      </div>

      {!inSketch && (
        <div className="border-t border-[var(--line)] pt-2">
          <div className="row-actions">
            <button
              type="button"
              className={'ghost' + (isCalibratingThis ? ' sel' : '')}
              aria-label={t('refCanvas.aria.calibrate')}
              onClick={() => (isCalibratingThis ? cancelCalibration() : startCalibration(activeCanvas.id))}
            >
              <Icon name="straighten" small />
              <span>{isCalibratingThis ? t('refCanvas.cancelCalibrate') : t('refCanvas.calibrate2Pts')}</span>
            </button>
            <button
              type="button"
              className={'ghost' + (isTracingThis ? ' sel' : '')}
              aria-label={t('refCanvas.aria.canvasToSketch')}
              onClick={() => (isTracingThis ? closeTrace() : openTrace(activeCanvas.id))}
            >
              <Icon name="gesture" small />
              <span>{isTracingThis ? t('refCanvas.closeTrace') : t('refCanvas.canvasToSketch')}</span>
            </button>
          </div>
        </div>
      )}

      {inSketch && (
        <div className="border-t border-[var(--line)] pt-2">
          <button
            type="button"
            className={'ghost w-full justify-center' + (isTracingThis ? ' sel' : '')}
            aria-label={t('refCanvas.aria.traceActive')}
            onClick={() => (isTracingThis ? closeTrace() : openTrace(activeCanvas.id))}
          >
            <Icon name="gesture" small />
            <span>{isTracingThis ? t('sketch.ref.closeTrace') : t('sketch.ref.canvasToSketch')}</span>
          </button>
        </div>
      )}

      {isCalibratingThis && (
        <div className="mt-2 rounded border border-[var(--line)] bg-[var(--bg)] p-2 text-xs" aria-label={t('refCanvas.aria.calibrateControls')}>
          <p className="muted small mb-1.5">
            {!calibrating.pointA
              ? t('refCanvas.calStep1')
              : !calibrating.pointB
                ? t('refCanvas.calStep2')
                : t('refCanvas.calStep3', { mm: calibrating.currentDistanceMm?.toFixed(2) ?? '0.00' })}
          </p>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              aria-label={t('refCanvas.aria.calDist')}
              min={0.001}
              step={1}
              disabled={!calibrating.pointA || !calibrating.pointB}
              value={calibrating.targetDistanceText}
              onChange={e => setCalibrationTargetText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyCalibration();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelCalibration();
                }
              }}
            />
            <button
              type="button"
              className="primary shrink-0"
              aria-label={t('refCanvas.aria.applyCal')}
              disabled={!calibrating.pointA || !calibrating.pointB || !(Number(calibrating.targetDistanceText) > 0)}
              onClick={() => applyCalibration()}
            >
              {t('refCanvas.apply')}
            </button>
          </div>
        </div>
      )}

      {isTracingThis && traceSession && (
        <div className="mt-2 rounded border border-[var(--line)] bg-[var(--bg)] p-2 text-xs" aria-label={t('refCanvas.aria.traceControls')}>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="col-span-2 flex flex-col gap-0.5">
              <span>{t('refCanvas.channel')}</span>
              <Select
                value={traceSession.options.channel}
                onValueChange={val => {
                  const channel = val === 'alpha' || val === 'luminance' ? val : 'auto';
                  updateTraceOptions({ channel });
                }}
              >
                <SelectTrigger aria-label={t('refCanvas.aria.channel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{t('refCanvas.channelAuto')}</SelectItem>
                  <SelectItem value="alpha">{t('refCanvas.channelAlpha')}</SelectItem>
                  <SelectItem value="luminance">{t('refCanvas.channelLum')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label>
              {t('refCanvas.curveMode')}
              <Select
                value={traceSession.options.curveMode}
                onValueChange={val => updateTraceOptions({ curveMode: val === 'spline' ? 'spline' : 'polyline' })}
              >
                <SelectTrigger aria-label={t('refCanvas.aria.curveMode')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="polyline">{t('refCanvas.curvePoly')}</SelectItem>
                  <SelectItem value="spline">{t('refCanvas.curveSpline')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label>
              {t('refCanvas.simplifyPx')}
              <input
                type="number"
                aria-label={t('refCanvas.aria.simplify')}
                min={0.25}
                max={12}
                step={0.25}
                value={traceSession.options.simplifyPx}
                onChange={e => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0.1) updateTraceOptions({ simplifyPx: v });
                }}
              />
            </label>
            <label className="col-span-2">
              <span className="flex justify-between">
                <span>{t('refCanvas.threshold')}</span>
                <span className="muted">{traceSession.options.threshold}</span>
              </span>
              <Slider
                aria-label={t('refCanvas.aria.threshold')}
                min={8}
                max={248}
                step={1}
                value={traceSession.options.threshold}
                onValueChange={threshold => updateTraceOptions({ threshold })}
              />
            </label>
            <label>
              {t('refCanvas.smoothing')}
              <input
                type="number"
                aria-label={t('refCanvas.aria.smoothing')}
                min={0}
                max={3}
                step={1}
                value={traceSession.options.smoothing}
                onChange={e => updateTraceOptions({ smoothing: Math.max(0, Math.min(3, Math.round(Number(e.target.value)))) })}
              />
            </label>
            <label>
              {t('refCanvas.minArea')}
              <input
                type="number"
                aria-label={t('refCanvas.aria.minArea')}
                min={4}
                max={5000}
                step={4}
                value={traceSession.options.minAreaPx}
                onChange={e => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 1) updateTraceOptions({ minAreaPx: v });
                }}
              />
            </label>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-1.5">
              <Checkbox
                aria-label={t('refCanvas.aria.invert')}
                checked={traceSession.options.invert}
                onCheckedChange={checked => updateTraceOptions({ invert: checked })}
              />
              <span>{t('refCanvas.invert')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <Checkbox
                aria-label={t('refCanvas.aria.includeHoles')}
                checked={traceSession.options.includeHoles}
                onCheckedChange={checked => updateTraceOptions({ includeHoles: checked })}
              />
              <span>{t('refCanvas.includeHoles')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <Checkbox
                aria-label={t('refCanvas.aria.fitCircles')}
                data-trace-fit-circles="true"
                checked={traceSession.options.fitCircles}
                onCheckedChange={checked => updateTraceOptions({ fitCircles: checked })}
              />
              <span>{t('refCanvas.fitCircles')}</span>
            </label>
          </div>

          <div className="mt-2 space-y-1.5">
            {traceSession.running && <p className="muted small">{t('refCanvas.tracing')}</p>}
            {traceSession.error && (
              <div className="rounded border border-[var(--warn)] bg-[var(--warn-soft)] p-1.5 text-[11px] leading-snug" role="status">
                <p>{traceSession.error}</p>
                {traceSession.options.channel === 'luminance'
                  && traceSession.alphaSummary
                  && traceSession.alphaSummary.contourCount > 0 && (
                    <button
                      type="button"
                      className="ghost tiny mt-1"
                      aria-label={t('refCanvas.aria.useAlpha')}
                      onClick={() => updateTraceOptions({ channel: 'alpha' })}
                    >
                      {t('refCanvas.channelAlpha')} ({formatTraceLoops(traceSession.alphaSummary.outerCount, traceSession.alphaSummary.holeCount)})
                    </button>
                  )}
              </div>
            )}
            {traceSession.preview && !traceSession.error && (
              <p className="muted small" role="status">
                Preview ({traceSession.options.channel === 'auto'
                  ? `Auto · ${traceChannelLabel(traceSession.preview.channelUsed)}`
                  : traceChannelLabel(traceSession.preview.channelUsed)}): {traceSession.preview.outerCount} outer, {traceSession.preview.holeCount} hole loop{traceSession.preview.holeCount === 1 ? '' : 's'} ({traceSession.preview.shapes.length} total).
              </p>
            )}
            {!traceSession.running && traceSession.disagreement && (() => {
              const d = traceSession.disagreement;
              const holeDiff = d.alpha.holeCount !== d.luminance.holeCount;
              const badgeCount = (summary: CanvasTraceChannelSummary) =>
                holeDiff
                  ? `${summary.holeCount} hole${summary.holeCount === 1 ? '' : 's'}`
                  : `${summary.outerCount} outer`;
              return (
                <div
                  className={traceSession.options.channel === 'alpha'
                    ? 'rounded border border-[var(--line)] bg-[var(--panel-solid)] p-1.5 text-[11px] leading-snug'
                    : 'rounded border border-[var(--warn)] bg-[var(--warn-soft)] p-1.5 text-[11px] leading-snug'}
                  aria-label="Trace channel choice notice"
                >
                  <p>
                    {traceSession.options.channel === 'auto'
                      ? `Transparent artwork has light/dark regions: Transparency keeps ${formatTraceLoops(d.alpha.outerCount, d.alpha.holeCount)} (opaque art solid); Brightness cuts ${formatTraceLoops(d.luminance.outerCount, d.luminance.holeCount)}.`
                      : traceSession.options.channel === 'luminance'
                        ? `Brightness cuts ${formatTraceLoops(d.luminance.outerCount, d.luminance.holeCount)} (treats opaque light areas as openings). Transparency keeps ${formatTraceLoops(d.alpha.outerCount, d.alpha.holeCount)}.`
                        : `Tracing Transparency (${formatTraceLoops(d.alpha.outerCount, d.alpha.holeCount)}). Brightness cuts ${formatTraceLoops(d.luminance.outerCount, d.luminance.holeCount)}.`}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <button
                      type="button"
                      className={'ghost tiny' + (traceSession.preview?.channelUsed === 'alpha' ? ' sel border-primary! text-primary!' : '')}
                      aria-label={t('refCanvas.aria.useAlpha')}
                      aria-pressed={traceSession.options.channel === 'alpha'}
                      onClick={() => updateTraceOptions({ channel: 'alpha' })}
                    >
                      {t('refCanvas.channelAlpha')} ({badgeCount(d.alpha)})
                    </button>
                    <button
                      type="button"
                      className={'ghost tiny' + (traceSession.preview?.channelUsed === 'luminance' ? ' sel border-primary! text-primary!' : '')}
                      aria-label={t('refCanvas.aria.useLum')}
                      aria-pressed={traceSession.options.channel === 'luminance'}
                      onClick={() => updateTraceOptions({ channel: 'luminance' })}
                    >
                      {t('refCanvas.channelLum')} ({badgeCount(d.luminance)})
                    </button>
                  </div>
                </div>
              );
            })()}
            {!traceSession.running && !traceSession.error && traceSession.options.channel === 'alpha' && !traceSession.hasTransparency && (
              <div className="rounded border border-[var(--line)] bg-[var(--panel-solid)] p-1.5 text-[11px] leading-snug" aria-label="Opaque image channel hint">
                <p className="muted">Image has no transparent pixels; Transparency traces its outer boundary.</p>
                <button
                  type="button"
                  className="ghost tiny mt-1"
                  aria-label={t('refCanvas.aria.useLum')}
                  onClick={() => updateTraceOptions({ channel: 'luminance' })}
                >
                  {t('refCanvas.useLum')}
                </button>
              </div>
            )}
          </div>

          <div className="row-actions mt-2 flex-wrap">
            {inSketch ? (
              <Button
                type="button"
                variant="default" size="sm" className="primary"
                aria-label={t('refCanvas.aria.insertActive')}
                disabled={!traceSession.preview?.shapes.length}
                onClick={() => commitTraceToSketch('active')}
              >
                {t('refCanvas.insertActive')}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="default" size="sm" className="primary"
                  aria-label={t('refCanvas.aria.createSketch')}
                  disabled={!traceSession.preview?.shapes.length}
                  onClick={() => commitTraceToSketch('new')}
                >
                  {t('refCanvas.createSketch')}
                </Button>
                <Button
                  type="button"
                  variant="outline" size="sm"
                  aria-label={t('refCanvas.aria.createEdit')}
                  disabled={!traceSession.preview?.shapes.length}
                  onClick={() => commitTraceToSketch('new-and-edit')}
                >
                  {t('refCanvas.createEdit')}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
