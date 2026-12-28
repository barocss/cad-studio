import { useEffect, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { CageInsetControls } from './CageInsetControls';
import { CageBevelControls } from './CageBevelControls';
import { CageThickenControls } from './CageThickenControls';
import { CageFlattenControls } from './CageFlattenControls';
import { CageTransformControls } from './CageTransformControls';
// R8.2 (D81): the cage editor's panel — mode, Box/Smooth, the operations on the selection, the mirror, what the
// validation flags, the session's undo, and Done / Cancel. O16: its operations, fields and actions on shadcn (Button,
// NativeSelect, FIELD); the Pick and Show toggles stay the studio's segmented buttons.
import { canBridgeTwoSelectedFaces, countCageWeldNearPairs, type CageEditor } from '../subd/useCageEditor';
import { cageBoundaryReadiness, fullCage, selectedCageEdges, selectedVertices, selectionCentre, validationOf, type CageMode, type CageOp } from '@barocss/cad-model/subd/cageEdit';
import { CONTROL, FIELD } from './panelStyles';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioI18nKey } from '../i18n/studioI18n';

const activeStyle = { background: 'var(--accent)', color: 'var(--accent-ink)' };
const focusClass = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]';
const focusSlideRatio = (input: HTMLInputElement | null) => { input?.focus(); };
const EDGE_DRAG_FRAMES = [{ value: 'edge', labelKey: 'cage.dragFrame.edge' }] as const;
const FACE_DRAG_FRAMES = [
  { value: 'face', labelKey: 'cage.dragFrame.face' },
  { value: 'face-u', labelKey: 'cage.dragFrame.faceU' },
  { value: 'face-v', labelKey: 'cage.dragFrame.faceV' },
] as const;
const ROTATE_DRAG_FRAMES = [...EDGE_DRAG_FRAMES, ...FACE_DRAG_FRAMES];
const CAGE_SUBDIVIDE_CORNER_CAP = 2048;
const CAGE_SUBDIVIDE_MAX_QUADS = CAGE_SUBDIVIDE_CORNER_CAP / 4;

const OPS: { op: CageOp; labelKey: StudioI18nKey; key?: string; tipKey: StudioI18nKey }[] = [
  { op: 'extrude', labelKey: 'cage.op.extrude', key: 'E', tipKey: 'cage.tip.extrude' },
  { op: 'insert-loop', labelKey: 'cage.op.insertLoop', key: 'L', tipKey: 'cage.tip.insertLoop' },
  { op: 'select-loop', labelKey: 'cage.op.loop', tipKey: 'cage.tip.loop' },
  { op: 'select-grow', labelKey: 'cage.op.grow', tipKey: 'cage.tip.grow' },
  { op: 'select-shrink', labelKey: 'cage.op.shrink', tipKey: 'cage.tip.shrink' },
  { op: 'select-linked', labelKey: 'cage.op.linked', tipKey: 'cage.tip.linked' },
  { op: 'select-linked-within-creases', labelKey: 'cage.op.linkedCreases', tipKey: 'cage.tip.linkedCreases' },
  { op: 'select-path', labelKey: 'cage.op.shortestPath', tipKey: 'cage.tip.shortestPath' },
  { op: 'select-ring', labelKey: 'cage.op.ring', tipKey: 'cage.tip.ring' },
  { op: 'bridge', labelKey: 'cage.op.bridge', key: 'B', tipKey: 'cage.tip.bridge' },
  { op: 'fill', labelKey: 'cage.op.fill', key: 'F', tipKey: 'cage.tip.fill' },
  { op: 'weld', labelKey: 'cage.op.weld', key: 'W', tipKey: 'cage.tip.weld' },
  { op: 'weld-near', labelKey: 'cage.op.weldNear', tipKey: 'cage.tip.weldNear' },
  { op: 'crease', labelKey: 'cage.op.crease', key: 'C', tipKey: 'cage.tip.crease' },
  { op: 'uncrease', labelKey: 'cage.op.uncrease', tipKey: 'cage.tip.uncrease' },
  { op: 'delete', labelKey: 'cage.op.delete', key: '⌫', tipKey: 'cage.tip.delete' },
];

export function CagePanel({ editor, name }: { editor: CageEditor; name: string }) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const s = editor.session; if (!s) return null;
  const v = validationOf(s), n = s.sel.vertices.length + s.sel.edges.length + s.sel.faces.length;
  const centre = selectionCentre(s);
  const { previewActive, loopDraft, dragging, dragSettings } = editor;
  const slide = loopDraft?.kind === 'slide' ? loopDraft : null;
  const ratioLabel = slide ? t('cage.loop.slideRatioLabel') : t('cage.loop.ratioLabel');
  const insetLabel = s.sel.faces.length > 1 ? t('cage.op.insetRegion') : t('cage.op.insetFace');
  const pickedEdges = selectedCageEdges(s), sharpCount = pickedEdges.filter(edge => edge.sharp).length, semiSharpCount = pickedEdges.filter(edge => !edge.sharp && edge.weight > 0).length;
  const avgCreaseWeight = pickedEdges.length ? Math.round(pickedEdges.reduce((sum, edge) => sum + edge.weight, 0) / pickedEdges.length) : 0;
  const [creaseDraft, setCreaseDraft] = useState<string>(String(avgCreaseWeight));
  const [creaseOutOfRange, setCreaseOutOfRange] = useState(false);
  const [blockedOpHint, setBlockedOpHint] = useState<string | null>(null);
  const [weldToleranceDraft, setWeldToleranceDraft] = useState<string>('0.5');
  const [showWeldNearPanel, setShowWeldNearPanel] = useState(false);
  const weldToleranceNum = Number(weldToleranceDraft);
  const weldToleranceValid = Number.isFinite(weldToleranceNum) && weldToleranceNum > 0;
  const weldPairCount = weldToleranceValid ? countCageWeldNearPairs(s, weldToleranceNum) : 0;
  useEffect(() => {
    setCreaseDraft(String(avgCreaseWeight));
    setCreaseOutOfRange(false);
  }, [avgCreaseWeight]);
  useEffect(() => {
    setBlockedOpHint(null);
  }, [s.sel.vertices, s.sel.edges, s.sel.faces]);

  const localizeBoundaryReason = (op: 'fill' | 'bridge', reason: string): string => {
    const low = reason.toLowerCase();
    if (op === 'bridge') {
      if (low.includes('two separate boundary loops')) return t('cage.reason.bridgeEmpty');
      if (low.includes('interior edges')) return t('cage.reason.bridgeInterior');
      if (low.includes('not one of each')) return t('cage.reason.bridgeMixedKind');
      if (low.includes('matching edge counts')) return t('cage.reason.bridgeCountMismatch');
      if (low.includes('share vertices')) return t('cage.reason.bridgeSharedVertex');
      if (low.includes('bridge will attempt')) return t('cage.reason.bridgeReady');
      return t('cage.reason.bridgeTwoNeeded');
    }
    if (low.includes('one complete hole boundary')) return t('cage.reason.fillEmpty');
    if (low.includes('open chain cannot')) return t('cage.reason.fillOpenChain');
    if (low.includes('interior edges')) return t('cage.reason.bridgeInterior');
    if (low.includes('fill will attempt')) return t('cage.reason.fillReady');
    return reason;
  };
  const localFrames = s.mode === 'edge' ? EDGE_DRAG_FRAMES : FACE_DRAG_FRAMES;
  const chosenFrame = localFrames.find(frame => frame.value === dragSettings.dragFrame);
  const pivot = dragSettings.pivot;
  const pivotTool = dragSettings.tool === 'rotate' ? 'Rotate' : 'Scale';
  const rotation = dragSettings.rotation;
  const what = s.sel.faces.length ? `${s.sel.faces.length} ${t('cage.mode.face')}` : s.sel.edges.length ? `${s.sel.edges.length} ${t('cage.mode.edge')}` : s.sel.vertices.length ? `${s.sel.vertices.length} ${t('cage.mode.vertex')}` : t('cage.pickedNothing');
  const liveFaceCount = s.cage.faces.length;
  const totalMirroredFaces = s.mirror ? fullCage(s).faces.length : liveFaceCount;
  const liveFaceUnit = s.cage.faces.every(f => f.length === 4) ? 'quads' : 'faces';
  const rawLiveName = s.mirror
    ? name.replace(/\(\d+\s+(?:quads|faces)\)$/i, `(${totalMirroredFaces} ${liveFaceUnit})`)
    : name.replace(/\(\d+\s+(?:quads|faces)\)$/i, `(${liveFaceCount} ${liveFaceUnit})`);
  const liveName = s.mirror
    ? `${formatTreeFeatureLabel(rawLiveName, locale)} · ${t('cage.mirror.quadSummary', { total: totalMirroredFaces, half: liveFaceCount })}`
    : formatTreeFeatureLabel(rawLiveName, locale);
  const pickedVertexCount = selectedVertices(s).length;
  return <aside className="card props cage-panel" aria-label={t('cage.aria.editor')}>
    <div className="card-title">{t('cage.header', { name: liveName })}</div>
    <fieldset disabled={previewActive} className="contents">
    <div className="seg" role="group" aria-label={t('cage.aria.pick')}>{(['vertex', 'edge', 'face'] as CageMode[]).map((m, i) =>
      <button key={m} className={focusClass} style={s.mode === m ? activeStyle : undefined} aria-label={t(`cage.mode.${m}`)} aria-pressed={s.mode === m} data-tip={t(`cage.mode.${m}`)} data-tip-desc={t('cage.tip.keyDesc', { key: String(i + 1) })} onClick={() => editor.setMode(m)}>{t(`cage.mode.${m}`)}</button>)}</div>
    <div className="seg" role="group" aria-label={t('cage2.nextPickAria')}>{(['front', 'back'] as const).map(depth =>
      <button key={depth} className={focusClass} aria-label={depth === 'front' ? t('cage.pick.front') : t('cage.pick.back')} aria-pressed={editor.pickDepth === depth} style={editor.pickDepth === depth ? activeStyle : undefined} onClick={() => editor.setPickDepth(depth)}>{depth === 'front' ? t('cage.pick.front') : t('cage.pick.back')}</button>)}</div>
    <div className="flex flex-wrap gap-1" data-cage-selection-helpers="true">
      <Button
        type="button"
        variant="outline"
        size="xs"
        aria-pressed={editor.multiSelect}
        data-cage-multi-select-toggle="true"
        data-tip={t('cage.multiSelect')}
        data-tip-desc={t('cage.multiSelectTip')}
        className={editor.multiSelect ? 'border-primary bg-primary/15 text-foreground font-semibold' : undefined}
        onClick={() => editor.toggleMultiSelect()}
      >
        {t('cage.multiSelect')}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="xs"
        data-cage-select-boundary-btn="true"
        data-tip={`${t('cage.op.selectBoundaryEdges')} (Shift+B)`}
        data-tip-desc={v.boundaryEdges.length > 0 ? t('cage.op.selectBoundaryEdgesTip') : t('cage.op.selectBoundaryEdgesNone')}
        aria-disabled={v.boundaryEdges.length === 0 || undefined}
        className={v.boundaryEdges.length === 0 ? 'opacity-50 cursor-not-allowed' : undefined}
        onClick={() => {
          if (v.boundaryEdges.length === 0) {
            const msg = t('cage.op.selectBoundaryEdgesNone');
            setBlockedOpHint(msg);
            editor.notifyHint(t('cage.op.selectBoundaryEdges'), msg);
            return;
          }
          setBlockedOpHint(null);
          editor.selectBoundaryEdges();
        }}
      >
        {t('cage.op.selectBoundaryEdges')}
      </Button>
    </div>
    <div className="muted small">{t('cage.pick.hint')}</div>
    <div className="seg" role="group" aria-label={t('cage.aria.show')}>
      <button className={focusClass} style={!s.smooth ? activeStyle : undefined} aria-label={t('cage.show.box')} aria-pressed={!s.smooth} data-tip={t('cage.tip.box')} data-tip-desc={t('cage.tip.boxDesc')} onClick={() => s.smooth && editor.toggleSmooth()}>{t('cage.show.box')}</button>
      <button className={focusClass} style={s.smooth ? activeStyle : undefined} aria-label={t('cage.show.smooth')} aria-pressed={s.smooth} data-tip={t('cage.tip.smooth')} data-tip-desc={t('cage.tip.smoothDesc')} onClick={() => !s.smooth && editor.toggleSmooth()}>{t('cage.show.smooth')}</button></div>
    {!!n && <label className={FIELD}><span>{t('cage.dragTool')}</span><NativeSelect className={CONTROL} aria-label={t('cage.aria.dragTool')} value={dragSettings.tool} disabled={dragging}
      onChange={event => dragSettings.setTool(event.target.value === 'scale' ? 'scale' : event.target.value === 'rotate' ? 'rotate' : 'move')}>
      <option value="move">{t('cage.drag.move')}</option><option value="rotate">{t('cage.drag.rotate')}</option><option value="scale">{t('cage.drag.scale')}</option>
    </NativeSelect></label>}
    {!!n && dragSettings.tool === 'rotate' && <>
      <label className={FIELD}><span>{t('cage.rotateFrame')}</span><NativeSelect className={CONTROL} aria-label={t('cage.aria.rotateFrame')} value={rotation.frame} disabled={dragging}
        onChange={event => rotation.setFrame(ROTATE_DRAG_FRAMES.find(frame => frame.value === event.target.value)?.value ?? 'world')}>
        <option value="world">{t('cage.worldAxes')}</option>
        {ROTATE_DRAG_FRAMES.map(frame => <option key={frame.value} value={frame.value}>{t(frame.labelKey)}</option>)}
      </NativeSelect></label>
      {rotation.reason && <div className="warn" role="status">{rotation.reason}.</div>}
    </>}
    {!!n && dragSettings.tool !== 'move' && <>
      <label className={FIELD}><span>{t('cage.pivot')}</span><NativeSelect className={CONTROL} aria-label={`${pivotTool} drag pivot`} value={pivot.mode} disabled={dragging}
        onChange={event => pivot.setMode(event.target.value === 'vertex' ? 'vertex' : 'centre')}>
        <option value="centre">{t('cage.pivotCentre')}</option><option value="vertex">{t('cage.pivotVertex')}</option>
      </NativeSelect></label>
      {pivot.mode === 'vertex' && <label className={FIELD}><span>{t('cage.subd.vertexId')}</span><input className={CONTROL} type="number" min="0" step="1"
        aria-label={`${pivotTool} drag vertex ID`} aria-invalid={!!pivot.reason} value={pivot.vertex} disabled={dragging}
        onChange={event => pivot.setVertex(event.target.value)} /></label>}
      {pivot.reason && <div className="warn" role="status">{pivot.reason}</div>}
    </>}
    {dragSettings.tool === 'move' && s.mode === 'vertex' && <div className="space-y-1">
      <label className="flex items-center gap-2"><Checkbox checked={dragSettings.enabled} disabled={dragging} onCheckedChange={checked => dragSettings.setEnabled(checked)} />{t('cage.proportionalDrag')}</label>
      {dragSettings.enabled && <label className={FIELD}><span>{t('cage.dragRadius')}</span><input className={CONTROL} type="number" min="0" step="1" value={dragSettings.radius} disabled={dragging} aria-invalid={!dragSettings.radiusValid} onChange={e => dragSettings.setRadius(e.target.value)} /></label>}
      {dragSettings.enabled && !dragSettings.radiusValid && <div className="warn" role="status">{t('cage.subd.radiusGtZero')}</div>}
    </div>}
    {dragSettings.tool === 'move' && s.mode !== 'vertex' && <>
      <label className={FIELD}><span>{t('cage.dragFrame')}</span><NativeSelect className={CONTROL} aria-label={t('cage.aria.dragFrame')} value={dragSettings.dragFrame} disabled={dragging}
        onChange={event => dragSettings.setDragFrame(localFrames.find(frame => frame.value === event.target.value)?.value ?? 'world')}>
        <option value="world">{t('cage.worldAxes')}</option>
        {localFrames.map(frame => <option key={frame.value} value={frame.value}>{t(frame.labelKey)}</option>)}
      </NativeSelect></label>
      {chosenFrame && dragSettings.frameReason && <div className="warn" role="status">{t(chosenFrame.labelKey)}: {dragSettings.frameReason}.</div>}
    </>}
    <div className={FIELD}><span>{t('cage.picked')}</span> <b aria-label={t('cage2.pickedAria')}>{what}</b></div>
    {centre && <div className="muted small" aria-label={t('cage2.pickedCentreAria')}>{t('cage.pickedCentre')}: ({centre.map(value => Number(value.toFixed(3))).join(', ')}) mm</div>}
    {pickedEdges.length > 0 && <details className="small" aria-label={t('cage2.pickedCreasesAria')}>
      <summary className={focusClass}>{t('cage.pickedEdges')}: {sharpCount} {t('cage.sharp')}{semiSharpCount ? ` · ${semiSharpCount} ${t('cage.semiSharp')}` : ''} · {pickedEdges.length - sharpCount - semiSharpCount} {t('cage.smooth')}</summary>
      <ul className="max-h-24 overflow-y-auto" aria-label={t('cage2.individualEdgesAria')}>{pickedEdges.map(({ edge, centre: midpoint, sharp, weight }) =>
        <li key={edge.join(':')}>Edge {edge.join('–')}: <b>{sharp ? t('cage.sharp') : weight > 0 ? `${t('cage.semiSharp')} (${weight}%)` : t('cage.smooth')}</b> · ({midpoint.map(value => Number(value.toFixed(3))).join(', ')}) mm</li>)}</ul>
    </details>}
    {pickedEdges.length > 0 && <div className="space-y-1" role="group" aria-label={t('cage2.creaseWeightAria')}>
      <div className={FIELD}>
        <span>{t('cage.creaseWeight')}</span>
        <span className="inline-flex items-center gap-1">
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            className={`${CONTROL} w-16 text-right font-mono`}
            aria-label={t('cage.creaseWeightInputAria')}
            aria-invalid={creaseOutOfRange || undefined}
            data-cage-crease-input="true"
            value={creaseDraft}
            disabled={dragging}
            onChange={e => {
              const raw = e.target.value;
              setCreaseDraft(raw);
              if (raw.trim() === '') {
                setCreaseOutOfRange(true);
                return;
              }
              const parsed = Number(raw);
              if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
                setCreaseOutOfRange(true);
                return;
              }
              setCreaseOutOfRange(false);
              editor.setCreaseWeight(Math.round(parsed));
            }}
            onBlur={() => {
              if (creaseOutOfRange) {
                setCreaseDraft(String(avgCreaseWeight));
                setCreaseOutOfRange(false);
              }
            }}
          />
          <span className="muted small">%</span>
        </span>
      </div>
      {creaseOutOfRange && <div className="warn small" role="status">{t('cage.creaseWeightRangeHint')}</div>}
      <Slider min={0} max={100} step={5} aria-label={t('cage.creaseWeightRangeAria')} value={avgCreaseWeight} disabled={dragging}
        onValueChange={v => editor.setCreaseWeight(v)} className="w-full" />
      <div className="flex flex-wrap gap-1">{([0, 25, 50, 75, 100] as const).map(pct =>
        <Button key={pct} variant="ghost" aria-label={t('cage.setCreaseWeightPctAria', { pct })} disabled={dragging}
          style={avgCreaseWeight === pct ? activeStyle : undefined}
          onClick={() => editor.setCreaseWeight(pct)}>{pct === 0 ? '0%' : pct === 100 ? '100%' : `${pct}%`}</Button>)}</div>
    </div>}
    <div className="cage-ops">{OPS.map(o => {
      if (o.op === 'select-linked-within-creases' && s.mode !== 'face') return null;
      const localizedLabel = t(o.labelKey);
      const localizedTip = t(o.tipKey);
      const readiness = o.op === 'select-path'
        ? { ok: s.mode === 'vertex' && s.sel.vertices.length === 2, reason: t('cage.reason.selectPath') }
        : o.op === 'bridge'
          ? (canBridgeTwoSelectedFaces(s)
              ? { ok: true, reason: t('cage.reason.bridgeReady') }
              : (() => {
                  const r = cageBoundaryReadiness(s, 'bridge');
                  return { ok: r.ok, reason: localizeBoundaryReason('bridge', r.reason) };
                })())
          : o.op === 'fill'
            ? (() => {
                const r = cageBoundaryReadiness(s, 'fill');
                return { ok: r.ok, reason: localizeBoundaryReason('fill', r.reason) };
              })()
            : o.op === 'weld-near'
              ? {
                  ok: selectedVertices(s).length >= 2,
                  reason: selectedVertices(s).length < 2
                    ? t('cage.reason.weldNearNeeded')
                    : t('cage.reason.weldNearReadyTol', { tol: weldToleranceValid ? weldToleranceDraft : '0.5' }),
                }
              : null;
      const blocked = readiness ? !readiness.ok : !n && o.op !== 'weld-near';
      return <Button key={o.op} variant="ghost" aria-label={localizedLabel} title={readiness && !readiness.ok ? readiness.reason : localizedTip} data-tip={localizedLabel + (o.key ? ` (${o.key})` : '')} data-tip-desc={localizedTip}
        data-tip-off={readiness && !readiness.ok ? readiness.reason : undefined} data-tip-focus={readiness ? true : undefined}
        aria-description={readiness?.reason} aria-disabled={readiness ? blocked : undefined} className={readiness && blocked ? 'opacity-50 cursor-not-allowed' : undefined}
        onClick={() => {
          if (blocked) {
            if (readiness) {
              setBlockedOpHint(readiness.reason);
              editor.notifyHint(localizedLabel, readiness.reason);
            }
            return;
          }
          if (o.op === 'weld-near') {
            setShowWeldNearPanel(prev => !prev);
            setBlockedOpHint(null);
            return;
          }
          setBlockedOpHint(null);
          editor.op(o.op);
        }} disabled={!readiness && blocked}>{localizedLabel}</Button>;
    })}</div>
    {(showWeldNearPanel && pickedVertexCount >= 2) && (
      <div className="space-y-1.5 rounded border border-border/70 bg-muted/20 p-2" role="group" aria-label={t('cage.weldNear.title')} data-cage-weld-near-panel="true">
        <label className={FIELD}>
          <span>{t('cage.weldNear.toleranceLabel')}</span>
          <input
            className={`${CONTROL} w-20 text-right font-mono`}
            type="number"
            min="0.001"
            step="0.1"
            aria-label={t('cage.weldNear.toleranceLabel')}
            data-cage-weld-near-tolerance="true"
            value={weldToleranceDraft}
            onChange={e => setWeldToleranceDraft(e.target.value)}
          />
        </label>
        <div className="muted small" role="status" data-cage-weld-near-count={weldPairCount}>
          {weldToleranceValid
            ? (weldPairCount > 0
                ? t('cage.weldNear.pairCount', { count: weldPairCount, tol: weldToleranceDraft })
                : t('cage.weldNear.pairCountZero', { tol: weldToleranceDraft }))
            : t('cage.subd.radiusGtZero')}
        </div>
        <div className="flex gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setShowWeldNearPanel(false)}
          >
            {t('cage.cancel')}
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={!weldToleranceValid || weldPairCount === 0}
            data-cage-weld-near-apply="true"
            onClick={() => {
              if (!weldToleranceValid || weldPairCount === 0) {
                const msg = t('cage.weldNear.noPairs', { tol: weldToleranceDraft });
                setBlockedOpHint(msg);
                editor.notifyHint(t('cage.op.weldNear'), msg);
                return;
              }
              setShowWeldNearPanel(false);
              editor.op('weld-near', weldToleranceNum);
            }}
          >
            {t('cage.weldNear.applyBtn', { count: weldPairCount })}
          </Button>
        </div>
      </div>
    )}
    {blockedOpHint && (
      <div className="warn small rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 break-keep" role="status" data-cage-op-hint="true">
        {blockedOpHint}
      </div>
    )}
    {loopDraft && (
      <div className="space-y-2 rounded border border-primary/40 bg-primary/5 p-2" role="group" aria-label={slide ? t('cage.loop.slideTitle') : t('cage.loop.insertTitle')} data-cage-loop-preview="true">
        <div className="text-[12px] font-semibold text-foreground">{slide ? t('cage.loop.slideTitle') : t('cage.loop.insertTitle')}</div>
        {slide
          ? <div className="muted small" aria-label={t('cage.loop.slideDirAria')}>{t('cage.loop.slideDirText', { anchor: slide.directions.anchor.join('–'), pos: slide.directions.positive.join('–'), neg: slide.directions.negative.join('–') })}</div>
          : <div className="muted small">{t('cage.loop.seedHint', { edge: loopDraft.base.sel.edges[0]?.join(' → ') ?? '' })}</div>}
        <label className={FIELD}><span>{ratioLabel}</span><input ref={slide ? focusSlideRatio : undefined} className={CONTROL} aria-label={ratioLabel} type="number" step="0.05" min={slide ? '-1' : '0'} max="1" value={loopDraft.value} onChange={e => editor.previewLoop(e.target.value)} /></label>
        {!slide && <div className="muted small">{t('cage.loop.previewHint')}</div>}
        {loopDraft.error ? <div role="status" className="warn">{loopDraft.error}</div> : !editor.loopReady && <div role="status" className="muted small">{editor.loopStatus}</div>}
        <div className="flex gap-1"><Button variant="ghost" onClick={editor.cancelLoop}>{slide ? t('cage.loop.cancelSlide') : t('cage.loop.cancelInsert')}</Button><Button disabled={!editor.loopReady} onClick={editor.applyLoop}>{slide ? t('cage.loop.applySlide') : t('cage.loop.applyInsert')}</Button></div>
      </div>
    )}
    {(() => {
      const totalCageCorners = s.cage.faces.reduce((sum, f) => sum + f.length, 0);
      const subdivideAtCap = totalCageCorners > CAGE_SUBDIVIDE_CORNER_CAP;
      const subdivideCapReason = subdivideAtCap
        ? t('cage.op.subdivideCapReason', { faces: s.cage.faces.length, max: CAGE_SUBDIVIDE_MAX_QUADS })
        : undefined;
      return <>
        <div className="flex flex-wrap gap-1">
          <Button
            variant="ghost"
            disabled={subdivideAtCap}
            title={subdivideCapReason}
            aria-label={subdivideCapReason ? `${t('cage.op.subdivide')} — ${subdivideCapReason}` : t('cage.op.subdivide')}
            data-tip={t('cage.op.subdivide')}
            data-tip-desc={t('cage.tip.subdivide')}
            data-tip-off={subdivideCapReason}
            data-cage-subdivide-btn="true"
            onClick={() => editor.op('subdivide')}
          >
            {t('cage.op.subdivide')}
          </Button>
          <Button variant="ghost" disabled={v.boundaryEdges.length === 0} data-tip={t('cage.op.thicken')} data-tip-desc={t('cage.tip.thicken')} onClick={() => editor.previewThicken({ thickness: '2', direction: 'outward', creaseRim: false })}>{t('cage.op.thicken')}</Button>
          <Button variant="ghost" disabled={s.cage.positions.length === 0} data-tip={t('cage.op.relax')} data-tip-desc={t('cage.tip.relax')} onClick={() => editor.op('relax')}>{t('cage.op.relax')}</Button>
          <Button variant="ghost" disabled={pickedVertexCount < 4} data-tip={t('cage.op.planarize')} data-tip-desc={t('cage.tip.planarize')} onClick={() => editor.op('planarize')}>{t('cage.op.planarize')}</Button>
          <Button variant="ghost" disabled={pickedVertexCount < 1} data-tip={t('cage.op.flatten')} data-tip-desc={t('cage.tip.flatten')} onClick={() => editor.previewFlatten({ axis: 'z', mode: pickedVertexCount >= 2 ? 'average' : 'zero', coordinate: '0' })}>{t('cage.op.flatten')}</Button>
          <Button variant="ghost" disabled={s.mode !== 'edge' || !s.sel.edges.length} data-tip={t('cage.op.slideLoop')} data-tip-desc={t('cage.tip.slideLoop')} onClick={editor.beginSlide}>{t('cage.op.slideLoop')}</Button>
          <Button variant="ghost" disabled={s.mode !== 'edge' || !s.sel.edges.length} data-tip={t('cage.op.bevelEdge')} data-tip-desc={t('cage.tip.bevelEdge')} onClick={() => editor.previewBevel('0.25')}>{s.sel.edges.length > 1 ? t('cage.op.bevelEdges') : t('cage.op.bevelEdge')}</Button>
          <Button variant="ghost" disabled={s.mode !== 'face' || !s.sel.faces.length} data-tip={insetLabel} data-tip-desc={t('cage.tip.inset')} onClick={() => editor.previewInset('1')}>{insetLabel}</Button>
          <Button variant="ghost" disabled={!n} onClick={() => editor.previewTransform({ kind: 'move', axis: 2, value: '0', pivot: 'centre', vertex: '' })}>{t('cage.op.moveSel')}</Button>
          <Button variant="ghost" disabled={!n} onClick={() => editor.previewTransform({ kind: 'rotate', axis: 2, value: '0', pivot: 'centre', vertex: '' })}>{t('cage.op.rotateSel')}</Button>
          <Button variant="ghost" disabled={!n} onClick={() => editor.previewTransform({ kind: 'scale', axis: 2, value: '1', pivot: 'centre', vertex: '' })}>{t('cage.op.scaleSel')}</Button>
        </div>
        {subdivideCapReason && (
          <div className="muted small" role="status" data-cage-subdivide-cap-hint="true">
            {subdivideCapReason}
          </div>
        )}
      </>;
    })()}
    <label className={FIELD}><span>{t('cage.mirror')}</span><NativeSelect className={CONTROL} aria-label={t('cage.aria.mirror')} value={s.mirror ?? ''} onChange={e => editor.op(e.target.value ? `mirror-${e.target.value}` as CageOp : 'mirror-off')}>
      <option value="">{t('cage.mirror.none')}</option><option value="x">{t('cage.mirror.x')}</option><option value="y">{t('cage.mirror.y')}</option><option value="z">{t('cage.mirror.z')}</option></NativeSelect></label>
    <div className="muted small" aria-label={t('cage2.mirrorHelpAria')}>{t('cage.mirror.help')}</div>
    </fieldset>
    <CageInsetControls editor={editor} />
    <CageBevelControls editor={editor} />
    <CageThickenControls editor={editor} />
    <CageFlattenControls editor={editor} />
    <CageTransformControls editor={editor} />
    <CageChecks validation={v} faces={s.cage.faces.length} previewMs={editor.previewMs} />
    <div className="cage-panel-footer sticky bottom-0 z-10 mt-2 flex flex-col gap-1.5 border-t border-border/70 pb-1 pt-2" style={{ background: 'var(--panel)' }}>
      {!editor.doneReadiness.ok && !previewActive && (
        <div
          className="flex min-h-[28px] items-center"
          data-cage-status-slot="true"
          data-cage-self-intersection-count={editor.selfIntersectionCount}
        >
          <div
            className="warn small w-full break-keep"
            role="status"
            aria-label={t('cage2.applyStatusAria')}
            data-cage-self-intersection-warning={editor.selfIntersectionCount > 0 ? 'true' : undefined}
          >
            {editor.doneReadiness.reason}
          </div>
        </div>
      )}
      <div className="flex items-center gap-1">
        <Button variant="ghost" aria-label={t('cage.aria.undo')} disabled={previewActive || !s.undo.length} onClick={editor.undo}>{t('cage.undo')}</Button>
        <Button variant="ghost" aria-label={t('cage.aria.redo')} disabled={previewActive || !s.redo.length} onClick={editor.redo}>{t('cage.redo')}</Button>
        <span className="flex-1" />
        <Button variant="ghost" aria-label={t('cage.aria.cancel')} onClick={editor.cancel}>{t('cage.cancel')}</Button>
        <Button variant="default" aria-label={t('cage.aria.done')} data-tip={t('cage.done')} data-tip-desc={t('cage.done')} data-tip-off={!editor.doneReadiness.ok ? editor.doneReadiness.reason : undefined} data-tip-focus aria-description={editor.doneReadiness.reason} aria-disabled={!editor.doneReadiness.ok} disabled={!!slide || dragging} className={!editor.doneReadiness.ok ? 'opacity-50' : undefined} onClick={() => editor.done()}>{t('cage.done')}</Button>
      </div>
    </div>
  </aside>;
}


export function CageChecks({ validation: v, faces, previewMs }: {
  validation: ReturnType<typeof validationOf>; faces: number; previewMs: number | null;
}) {
  const t = useStudioT();
  const active = [
    v.ngons.length ? t('cage.checks.ngons', { count: v.ngons.length }) : '',
    v.boundaryEdges.length ? t('cage.checks.openEdges', { count: v.boundaryEdges.length }) : '',
    v.darts.length ? t('cage.checks.darts', { count: v.darts.length }) : '',
  ].filter(Boolean).join(' · ');
  const dartsSegment = v.darts.length ? t('cage.details.darts', { count: v.darts.length }) : '';
  return <div className="cage-checks" aria-label={t('cage.aria.checks')}>
    {!v.valid && <div className="warn" role="status">{t('cage.checks.nonManifold', { edges: v.nonManifoldEdges.length, vertices: v.nonManifoldVertices.length })}</div>}
    {active && <div className="muted small" role="status">{active}</div>}
    <details>
      <summary className={focusClass}>{t('cage.details.summary')}</summary>
      <div className="muted small">{t('cage.details.stats', { poles: v.poles.length, ngons: v.ngons.length, openEdges: v.boundaryEdges.length, darts: dartsSegment, faces })}</div>
      {previewMs !== null && <div className="muted small" aria-label={t('cage.aria.previewTime')}>{t('cage.details.previewMs', { ms: previewMs.toFixed(1) })}</div>}
    </details>
  </div>;
}
