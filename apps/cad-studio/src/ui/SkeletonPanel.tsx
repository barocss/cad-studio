// G17 + #144: the 3D Spatial Path & Curve Studio right inspector panel (lazy code-split in StudioInspectorColumn).
// 100% shadcn <Button>/<Input> (zero raw <button>), 100% EN/KO i18n, 3D Curve ops (Bend, Corner Fillet R,
// Insert Midpoint, Heal Delete, Straighten), ΔX/ΔY/ΔZ precision point entry, 1-click 3D Pipe/Sweep, and 3D constraints.
import { useEffect, useId, useState } from 'react';
import type { BoundConstraint3D } from '@barocss/cad-model/frames/sketch3d';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { canFilletVertex3D } from '../skeleton/skeletonCurveBridge';
import { constraintText, offers, statusText } from '../skeleton/skeletonTool';
import { constraintNumberError, type SkeletonEditor, type SkeletonMode } from '../skeleton/useSkeletonEditor';
import { preventDockPointerFocus } from './SkeletonFloatingDock';
import { FIELD } from './panelStyles';

const KIND_NAME_KEY: Readonly<Record<BoundConstraint3D['kind'], StudioI18nKey>> = Object.freeze({
  length: 'sketch3d.constraint.length',
  distance: 'sketch3d.constraint.distance',
  angle: 'sketch3d.constraint.angle',
  parallel: 'sketch3d.constraint.parallel',
  perpendicular: 'sketch3d.constraint.perpendicular',
  along: 'sketch3d.constraint.along',
  'on-axis': 'sketch3d.constraint.onAxis',
  'on-plane': 'sketch3d.constraint.onPlane',
  fixed: 'sketch3d.constraint.fixed',
  coincident: 'sketch3d.constraint.coincident',
});

const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

function ConstraintValueField({
  index,
  constraint,
  value,
  editor,
}: {
  index: number;
  constraint: BoundConstraint3D;
  value: number;
  editor: SkeletonEditor;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const hintId = useId();
  const draft = editor.constraintInputs.get(constraint) ?? String(value);
  const error = constraintNumberError(constraint.kind, draft, locale);
  const range = constraint.kind === 'angle' ? t('sketch3d.constraint.rangeAngle') : t('sketch3d.constraint.rangeLength');
  const commit = () => editor.commitConstraintInput(constraint);
  return (
    <div className="min-w-0">
      <Input
        type="number"
        aria-label={`Constraint ${index + 1} value`}
        aria-invalid={!!error}
        aria-describedby={hintId}
        value={draft}
        step="any"
        onChange={event => editor.setConstraintInput(constraint, event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          commit();
        }}
      />
      <span id={hintId} className={error ? 'warn small block' : 'muted small block'}>
        {error ?? range}
      </span>
    </div>
  );
}

export function SkeletonPanel({ editor, name }: { editor: SkeletonEditor; name: string }) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const s = editor.session;
  const [dx, setDx] = useState('40');
  const [dy, setDy] = useState('0');
  const [dz, setDz] = useState('0');
  const [absX, setAbsX] = useState('0');
  const [absY, setAbsY] = useState('0');
  const [absZ, setAbsZ] = useState('0');
  const [filletDraft, setFilletDraft] = useState(String(editor.filletRadiusMm));
  useEffect(() => {
    setFilletDraft(String(editor.filletRadiusMm));
  }, [editor.filletRadiusMm]);
  const singleSelectedPtIdx = s && editor.selection.points.length === 1 ? editor.selection.points[0] : null;
  const singleSelectedPt = singleSelectedPtIdx !== null ? s?.draft.points[singleSelectedPtIdx] ?? null : null;
  useEffect(() => {
    if (!singleSelectedPt) return;
    const fmtCoord = (v: number) => (Math.abs(v) < 1e-6 ? '0' : Number(v.toFixed(3)).toString());
    setAbsX(fmtCoord(singleSelectedPt[0]));
    setAbsY(fmtCoord(singleSelectedPt[1]));
    setAbsZ(fmtCoord(singleSelectedPt[2]));
  }, [singleSelectedPtIdx, singleSelectedPt?.[0], singleSelectedPt?.[1], singleSelectedPt?.[2]]);
  if (!s) return null;

  const d = editor.diagnosis;
  const sel = editor.selection;
  const solve = d && !('error' in d) ? d.solve : null;
  const picked =
    [
      sel.points.length
        ? t(sel.points.length === 1 ? 'sketch3d.pickedPointOne' : 'sketch3d.pickedPointMany', { count: sel.points.length })
        : '',
      sel.segments.length
        ? t(sel.segments.length === 1 ? 'sketch3d.pickedSegmentOne' : 'sketch3d.pickedSegmentMany', { count: sel.segments.length })
        : '',
      sel.constraints.length
        ? t(sel.constraints.length === 1 ? 'sketch3d.pickedConstraintOne' : 'sketch3d.pickedConstraintMany', { count: sel.constraints.length })
        : '',
    ]
      .filter(Boolean)
      .join(', ') || t('sketch3d.pickedNothing');
  const unmet = new Set(solve?.unmet.map(u => u.constraint) ?? []);
  const redundant = new Set(solve?.redundant ?? []);
  const curveCount = s.draft.curves?.filter(Boolean).length ?? 0;

  const hasEligibleCorner = sel.points.some(vi => canFilletVertex3D(s.draft, vi));
  const hasSelectedCurve = sel.segments.some(si => !!s.draft.curves?.[si]);
  const canApply = !editor.invalidConstraintInput && solve?.status !== 'conflict' && !(d && 'error' in d);

  const handleAddDelta = () => {
    const x = Number(dx) || 0;
    const y = Number(dy) || 0;
    const z = Number(dz) || 0;
    editor.commitDeltaPoint(x, y, z);
  };

  const stopKeys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      handleAddDelta();
      return;
    }
    e.stopPropagation();
  };

  const modes: readonly { readonly id: SkeletonMode; readonly label: string }[] = [
    { id: 'draw', label: t('sketch3d.tool.pen') },
    { id: 'select', label: t('sketch3d.tool.select') },
    { id: 'bend', label: t('sketch3d.tool.bend') },
    { id: 'fillet', label: t('sketch3d.tool.fillet') },
  ];

  return (
    <aside className="card props skeleton-panel flex flex-col gap-2.5" aria-label="3D sketch">
      <div className="card-title flex items-center justify-between">
        <span>
          {t('sketch3d.title').toUpperCase()} · {name}
        </span>
        <span className="text-[11px] font-medium text-muted-foreground">
          {curveCount
            ? t('sketch3d.summaryBriefCurves', {
                points: s.draft.points.length,
                segments: s.draft.segments.length,
                curves: curveCount,
              })
            : t('sketch3d.summaryBrief', {
                points: s.draft.points.length,
                segments: s.draft.segments.length,
              })}
        </span>
      </div>

      {/* Tool modes */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label={t('skel.aria.tool')}>
        {modes.map(m => (
          <Button
            key={m.id}
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={editor.mode === m.id}
            className={`h-7 rounded-md text-[12px] ${editor.mode === m.id ? SEG_ACTIVE : SEG_IDLE}`}
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.setMode(m.id)}
          >
            {m.label}
          </Button>
        ))}
      </div>

      {/* Work plane + Axis lock */}
      <div className="grid grid-cols-1 gap-1.5">
        <div className="grid grid-cols-4 gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label={t('skel.aria.workPlane')}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={editor.autoPlane}
            className={`h-7 rounded-md px-1 text-[11px] ${editor.autoPlane ? SEG_ACTIVE : SEG_IDLE}`}
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.setAutoPlane(true)}
          >
            {t('sketch3d.planeAuto')}
          </Button>
          {(['xy', 'xz', 'yz'] as const).map(p => (
            <Button
              key={p}
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={!editor.autoPlane && editor.plane === p}
              className={`h-7 rounded-md px-1 text-[11.5px] uppercase ${!editor.autoPlane && editor.plane === p ? SEG_ACTIVE : SEG_IDLE}`}
              onMouseDown={preventDockPointerFocus}
              onClick={() => editor.setPlane(p)}
            >
              {p}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label={t('skel.aria.axisLock')}>
          {(['x', 'y', 'z'] as const).map(a => (
            <Button
              key={a}
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={editor.axis === a}
              className={`h-7 rounded-md px-1 text-[11.5px] uppercase ${editor.axis === a ? SEG_ACTIVE : SEG_IDLE}`}
              onMouseDown={preventDockPointerFocus}
              onClick={() => editor.setAxis(editor.axis === a ? null : a)}
            >
              {a}
            </Button>
          ))}
        </div>
      </div>

      {/* Selected 3D point absolute world (X, Y, Z) editor (#1477) */}
      {singleSelectedPtIdx !== null && singleSelectedPt && (
        <div
          className="flex flex-col gap-1.5 rounded-lg border border-primary/40 bg-primary/5 p-2"
          data-sketch3d-abs-editor="true"
        >
          <span className="text-[12px] font-semibold text-foreground">
            {t('sketch3d.selectedPointCoords', { index: singleSelectedPtIdx + 1 })}
          </span>
          <div className="grid grid-cols-4 gap-1">
            {([
              { axis: 'X', val: absX, set: setAbsX, attr: 'data-sketch3d-abs-x' },
              { axis: 'Y', val: absY, set: setAbsY, attr: 'data-sketch3d-abs-y' },
              { axis: 'Z', val: absZ, set: setAbsZ, attr: 'data-sketch3d-abs-z' },
            ] as const).map(item => (
              <label key={item.axis} className="flex flex-col gap-0.5">
                <span className="text-[10.5px] font-medium text-muted-foreground">{item.axis}</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={`Point ${singleSelectedPtIdx + 1} ${item.axis} mm`}
                  {...{ [item.attr]: 'true' }}
                  value={item.val}
                  onChange={e => item.set(e.target.value)}
                  onBlur={() => {
                    const nx = Number(absX);
                    const ny = Number(absY);
                    const nz = Number(absZ);
                    if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
                      editor.setPointPosition(singleSelectedPtIdx, [nx, ny, nz]);
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.stopPropagation();
                      const nx = Number(absX);
                      const ny = Number(absY);
                      const nz = Number(absZ);
                      if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
                        editor.setPointPosition(singleSelectedPtIdx, [nx, ny, nz]);
                      }
                      return;
                    }
                    e.stopPropagation();
                  }}
                  className="h-7 px-1.5 text-right font-mono text-[12px]"
                />
              </label>
            ))}
            <div className="flex items-end">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-sketch3d-abs-apply="true"
                className="h-7 w-full text-[12px] font-medium"
                onMouseDown={preventDockPointerFocus}
                onClick={() => {
                  const nx = Number(absX);
                  const ny = Number(absY);
                  const nz = Number(absZ);
                  if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
                    editor.setPointPosition(singleSelectedPtIdx, [nx, ny, nz]);
                  }
                }}
              >
                {t('sketch3d.applyCoords')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Precision ΔX/ΔY/ΔZ point entry */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/50 p-2">
        <span className="text-[11.5px] font-medium text-muted-foreground">{t('sketch3d.deltaPoint')}</span>
        <div className="grid grid-cols-4 gap-1">
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t('skel.aria.deltaX')}
            data-sketch3d-dx="true"
            value={dx}
            onChange={e => setDx(e.target.value)}
            onKeyDown={stopKeys}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
          />
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t('skel.aria.deltaY')}
            data-sketch3d-dy="true"
            value={dy}
            onChange={e => setDy(e.target.value)}
            onKeyDown={stopKeys}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
          />
          <Input
            type="text"
            inputMode="decimal"
            aria-label={t('skel.aria.deltaZ')}
            data-sketch3d-dz="true"
            value={dz}
            onChange={e => setDz(e.target.value)}
            onKeyDown={stopKeys}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
          />
          <Button
            type="button"
            variant="secondary"
            size="xs"
            data-sketch3d-add-delta="true"
            className="h-7 text-[12px] font-medium"
            onClick={handleAddDelta}
          >
            {t('sketch3d.addPoint')}
          </Button>
        </div>
      </div>

      {/* 3D Curve & Corner Fillet actions */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/50 p-2">
        <div className="flex items-center gap-1.5">
          <label className="flex h-7 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md border border-border/70 bg-background px-2 text-[12px]">
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">{t('sketch3d.filletRadius')}</span>
            <Input
              type="text"
              inputMode="decimal"
              aria-label={t('sketch3d.filletRadius')}
              value={filletDraft}
              className="h-6 w-14 min-w-[3.25rem] border-0 bg-transparent px-0 text-right font-mono text-[12px] shadow-none focus-visible:ring-0"
              onChange={e => {
                setFilletDraft(e.target.value);
                const r = Number(e.target.value);
                if (Number.isFinite(r) && r > 0.1) editor.setFilletRadiusMm(r);
              }}
              onKeyDown={e => e.stopPropagation()}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={!hasEligibleCorner}
            data-sketch3d-fillet-apply="true"
            className="h-7 shrink-0 px-2.5 text-[12px]"
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.filletSelectedCorners(Number(filletDraft) || editor.filletRadiusMm)}
          >
            {t('sketch3d.applyFillet')}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={sel.segments.length !== 1}
            data-sketch3d-insert-mid="true"
            className="h-7 text-[12px]"
            onMouseDown={preventDockPointerFocus}
            onClick={() => {
              if (sel.segments.length === 1) editor.insertMidpoint(sel.segments[0], 0.5);
            }}
          >
            {t('sketch3d.insertMidpoint')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={sel.points.length !== 1}
            data-sketch3d-heal-delete="true"
            className="h-7 text-[12px]"
            onMouseDown={preventDockPointerFocus}
            onClick={editor.healDeleteSelected}
          >
            {t('sketch3d.healDelete')}
          </Button>
        </div>
        {hasSelectedCurve && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 w-full text-[12px] text-muted-foreground hover:text-foreground"
            onMouseDown={preventDockPointerFocus}
            onClick={editor.straightenSelectedSegments}
          >
            {t('sketch3d.straighten')}
          </Button>
        )}
      </div>

      {/* 1-Click 3D Pipe / Sweep */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-primary/30 bg-primary/5 p-2">
        <span className="text-[11.5px] font-semibold text-[var(--studio-accent-text)]">{t('sketch3d.sweepSection')}</span>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={!canApply || s.draft.segments.length === 0}
            data-sketch3d-panel-pipe="true"
            className="h-8 text-[12px] font-medium"
            onClick={() => editor.finishAsSweep({ profileKind: 'circle', diameterMm: 8, wallMm: 0 })}
          >
            {t('sketch3d.sweepPipe')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={!canApply || s.draft.segments.length === 0}
            data-sketch3d-panel-rect-sweep="true"
            className="h-8 text-[12px] font-medium"
            onClick={() => editor.finishAsSweep({ profileKind: 'rectangle', widthMm: 8, heightMm: 6 })}
          >
            {t('sketch3d.sweepRect')}
          </Button>
        </div>
      </div>

      <div className={'skeleton-status ' + (solve?.status ?? 'error')} aria-label={t('skel.aria.status')} data-status={solve?.status ?? 'error'}>
        {d && 'error' in d ? d.error : solve ? statusText(solve, locale) : '—'}
        {solve && solve.status === 'under' && <span className="muted small"> · {t('sketch3d.status.freePointsBlue')}</span>}
      </div>

      <div className={FIELD}>
        <span>{t('sketch3d.pickedLabel')}</span> <b aria-label={t('skel.aria.picked')}>{picked}</b>
      </div>

      <div className="cage-ops" aria-label={t('skel.aria.constraintsOffered')}>
        {offers(s.draft, sel, editor.plane, locale).map(o => (
          <Button
            key={o.label}
            variant="ghost"
            aria-label={t('skel.aria.addConstraint', { label: o.label })}
            onMouseDown={preventDockPointerFocus}
            onClick={() => editor.addConstraint(o.constraint)}
          >
            {o.label}
          </Button>
        ))}
      </div>

      {!!s.draft.constraints.length && (
        <ul className="skeleton-constraints" aria-label={t('skel.aria.constraints')}>
          {s.draft.constraints.map((c, k) => {
            const v = c.kind === 'angle' ? c.degrees : c.kind === 'length' || c.kind === 'distance' ? c.value : null;
            return (
              <li
                key={k}
                className={(unmet.has(k) ? 'bad ' : redundant.has(k) ? 'over ' : '') + (sel.constraints.includes(k) ? 'sel' : '')}
                aria-label={t('skel.aria.constraintItem', { num: k + 1 })}
              >
                <Button
                  variant="ghost"
                  onMouseDown={preventDockPointerFocus}
                  onClick={() => editor.select({ points: [], segments: [], constraints: [k] })}
                >
                  {t(KIND_NAME_KEY[c.kind])}
                </Button>
                {typeof v === 'number' ? (
                  <ConstraintValueField index={k} constraint={c} value={v} editor={editor} />
                ) : (
                  <span className="mono">{constraintText(c)}</span>
                )}
                {unmet.has(k) && <span className="warn small">{t('sketch3d.constraint.unmet')}</span>}
                {redundant.has(k) && <span className="muted small">{t('sketch3d.constraint.redundant')}</span>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="muted small">
        {solve
          ? t('sketch3d.footerStatsDof', {
              points: s.draft.points.length,
              segments: s.draft.segments.length,
              dof: solve.dof,
            })
          : t('sketch3d.footerStats', {
              points: s.draft.points.length,
              segments: s.draft.segments.length,
            })}
      </div>

      <div className="flex items-center gap-1 pt-1">
        <Button variant="ghost" size="xs" aria-label={t('skel.aria.undo')} disabled={!editor.historyAvailable.undo} onMouseDown={preventDockPointerFocus} onClick={editor.undo}>
          {t('sketch3d.undo')}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label={t('skel.aria.delete')}
          disabled={!sel.points.length && !sel.segments.length && !sel.constraints.length}
          onMouseDown={preventDockPointerFocus}
          onClick={editor.removeSelected}
        >
          {t('sketch3d.delete')}
        </Button>
        <span className="flex-1" />
        <Button variant="ghost" size="xs" aria-label={t('skel.aria.cancel')} onMouseDown={preventDockPointerFocus} onClick={editor.cancel}>
          {t('sketch3d.cancel')}
        </Button>
        <Button variant="default" size="xs" aria-label={t('skel.aria.apply')} disabled={!canApply} onMouseDown={preventDockPointerFocus} onClick={editor.apply}>
          {t('sketch3d.finish')}
        </Button>
      </div>
    </aside>
  );
}
