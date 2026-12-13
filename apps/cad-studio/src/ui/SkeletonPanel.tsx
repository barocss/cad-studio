// G17 + #144: the 3D Spatial Path & Curve Studio right inspector panel (lazy code-split in StudioInspectorColumn).
// 100% shadcn <Button>/<Input> (zero raw <button>), 100% EN/KO i18n, 3D Curve ops (Bend, Corner Fillet R,
// Insert Midpoint, Heal Delete, Straighten), ΔX/ΔY/ΔZ precision point entry, 1-click 3D Pipe/Sweep, and 3D constraints.
import { useEffect, useId, useState } from 'react';
import type { BoundConstraint3D } from '@barocss/cad-model/frames/sketch3d';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { canFilletVertex3D } from '../skeleton/skeletonCurveBridge';
import { constraintText, offers, statusText } from '../skeleton/skeletonTool';
import { constraintNumberError, type SkeletonEditor, type SkeletonMode } from '../skeleton/useSkeletonEditor';
import { FIELD } from './panelStyles';

const KIND_NAME: Record<string, string> = {
  length: 'Length',
  distance: 'Distance',
  angle: 'Angle',
  parallel: 'Parallel',
  perpendicular: 'Perpendicular',
  along: 'Along',
  'on-axis': 'On axis',
  'on-plane': 'On plane',
  fixed: 'Fixed',
  coincident: 'Coincident',
};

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
  const hintId = useId();
  const draft = editor.constraintInputs.get(constraint) ?? String(value);
  const error = constraintNumberError(constraint.kind, draft);
  const range = constraint.kind === 'angle' ? '0° < angle < 180°' : '> 0 mm';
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
  const t = useStudioT();
  const s = editor.session;
  const [dx, setDx] = useState('40');
  const [dy, setDy] = useState('0');
  const [dz, setDz] = useState('0');
  const [filletDraft, setFilletDraft] = useState(String(editor.filletRadiusMm));
  useEffect(() => {
    setFilletDraft(String(editor.filletRadiusMm));
  }, [editor.filletRadiusMm]);
  if (!s) return null;

  const d = editor.diagnosis;
  const sel = editor.selection;
  const solve = d && !('error' in d) ? d.solve : null;
  const picked =
    [
      sel.points.length && `${sel.points.length} point${sel.points.length === 1 ? '' : 's'}`,
      sel.segments.length && `${sel.segments.length} segment${sel.segments.length === 1 ? '' : 's'}`,
      sel.constraints.length && `${sel.constraints.length} constraint${sel.constraints.length === 1 ? '' : 's'}`,
    ]
      .filter(Boolean)
      .join(', ') || 'nothing';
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
          {s.draft.points.length}pt · {s.draft.segments.length}seg{curveCount ? ` · ${curveCount}crv` : ''}
        </span>
      </div>

      {/* Tool modes */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label="Tool">
        {modes.map(m => (
          <Button
            key={m.id}
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={editor.mode === m.id}
            className={`h-7 rounded-md text-[12px] ${editor.mode === m.id ? SEG_ACTIVE : SEG_IDLE}`}
            onClick={() => editor.setMode(m.id)}
          >
            {m.label}
          </Button>
        ))}
      </div>

      {/* Work plane + Axis lock */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label="Work plane">
          {(['xy', 'xz', 'yz'] as const).map(p => (
            <Button
              key={p}
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={editor.plane === p}
              className={`h-7 rounded-md px-1 text-[11.5px] uppercase ${editor.plane === p ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => editor.setPlane(p)}
            >
              {p}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-border/70 bg-background/70 p-0.5" role="group" aria-label="Axis lock">
          {(['x', 'y', 'z'] as const).map(a => (
            <Button
              key={a}
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={editor.axis === a}
              className={`h-7 rounded-md px-1 text-[11.5px] uppercase ${editor.axis === a ? SEG_ACTIVE : SEG_IDLE}`}
              onClick={() => editor.setAxis(editor.axis === a ? null : a)}
            >
              {a}
            </Button>
          ))}
        </div>
      </div>

      {/* Precision ΔX/ΔY/ΔZ point entry */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/50 p-2">
        <span className="text-[11.5px] font-medium text-muted-foreground">{t('sketch3d.deltaPoint')}</span>
        <div className="grid grid-cols-4 gap-1">
          <Input
            type="text"
            inputMode="decimal"
            aria-label="Delta X mm"
            data-sketch3d-dx="true"
            value={dx}
            onChange={e => setDx(e.target.value)}
            onKeyDown={stopKeys}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
          />
          <Input
            type="text"
            inputMode="decimal"
            aria-label="Delta Y mm"
            data-sketch3d-dy="true"
            value={dy}
            onChange={e => setDy(e.target.value)}
            onKeyDown={stopKeys}
            className="h-7 px-1.5 text-right font-mono text-[12px]"
          />
          <Input
            type="text"
            inputMode="decimal"
            aria-label="Delta Z mm"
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
          <label className="flex h-7 flex-1 items-center justify-between gap-1 rounded-md border border-border/70 bg-background px-2 text-[12px]">
            <span className="text-muted-foreground">{t('sketch3d.filletRadius')}</span>
            <Input
              type="text"
              inputMode="decimal"
              aria-label={t('sketch3d.filletRadius')}
              value={filletDraft}
              className="h-6 w-12 border-0 bg-transparent px-0 text-right font-mono text-[12px] shadow-none focus-visible:ring-0"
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
            className="h-7 px-2.5 text-[12px]"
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

      <div className={'skeleton-status ' + (solve?.status ?? 'error')} aria-label="Sketch status" data-status={solve?.status ?? 'error'}>
        {d && 'error' in d ? d.error : solve ? statusText(solve) : '—'}
        {solve && solve.status === 'under' && <span className="muted small"> · free points blue</span>}
      </div>

      <div className={FIELD}>
        <span>Picked</span> <b aria-label="Picked">{picked}</b>
      </div>

      <div className="cage-ops" aria-label="Constraints offered">
        {offers(s.draft, sel, editor.plane).map(o => (
          <Button key={o.label} variant="ghost" aria-label={'Add ' + o.label} onClick={() => editor.addConstraint(o.constraint)}>
            {o.label}
          </Button>
        ))}
      </div>

      {!!s.draft.constraints.length && (
        <ul className="skeleton-constraints" aria-label="Constraints">
          {s.draft.constraints.map((c, k) => {
            const v = c.kind === 'angle' ? c.degrees : c.kind === 'length' || c.kind === 'distance' ? c.value : null;
            return (
              <li
                key={k}
                className={(unmet.has(k) ? 'bad ' : redundant.has(k) ? 'over ' : '') + (sel.constraints.includes(k) ? 'sel' : '')}
                aria-label={`Constraint ${k + 1}`}
              >
                <Button variant="ghost" onClick={() => editor.select({ points: [], segments: [], constraints: [k] })}>
                  {KIND_NAME[c.kind]}
                </Button>
                {typeof v === 'number' ? (
                  <ConstraintValueField index={k} constraint={c} value={v} editor={editor} />
                ) : (
                  <span className="mono">{constraintText(c)}</span>
                )}
                {unmet.has(k) && <span className="warn small">unmet</span>}
                {redundant.has(k) && <span className="muted small">redundant</span>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="muted small">
        {s.draft.points.length} points · {s.draft.segments.length} segments
        {solve ? ` · ${solve.dof} degrees of freedom` : ''}
      </div>

      <div className="flex items-center gap-1 pt-1">
        <Button variant="ghost" size="xs" aria-label="Undo 3D sketch step" disabled={!editor.historyAvailable.undo} onClick={editor.undo}>
          {t('sketch3d.undo')}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Delete picked"
          disabled={!sel.points.length && !sel.segments.length && !sel.constraints.length}
          onClick={editor.removeSelected}
        >
          {t('sketch3d.delete')}
        </Button>
        <span className="flex-1" />
        <Button variant="ghost" size="xs" aria-label="Cancel 3D sketch" onClick={editor.cancel}>
          {t('sketch3d.cancel')}
        </Button>
        <Button variant="default" size="xs" aria-label="Apply 3D sketch" disabled={!canApply} onClick={editor.apply}>
          {t('sketch3d.finish')}
        </Button>
      </div>
    </aside>
  );
}
