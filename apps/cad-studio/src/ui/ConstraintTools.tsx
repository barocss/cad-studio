// The sketch panel's constraint section for a closed outline: what is picked, the constraints that can
// apply to it, and every constraint with a remove button. Refusals are shown with their reason.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { SolveReport } from '@barocss/cad-model/sketch';
import {
  addLinearPattern, addReferenceDimension, applyConstraint, axisDiameterGeometry, axisDiameterKey, circleDimensionKeys,
  circlePairKeys, constraintOptions, convertReferenceToDriving, dimensionKey, edgeCircleGapKey, findDerivedPatternCircle,
  isSettled, patternCopyDimensionKeys, pointDimensionKeys, redundancy, removeLinearPattern, removeReferenceDimension,
  renameReferenceDimension, resolveReferenceDimension, updateLinearPattern, type ConstraintKind, type EditRefusalClassification, type Polygon,
  type ReferenceDimensionKind, type SketchLinearPattern, type SketchPatternAxis, type SketchPick,
} from '@barocss/cad-model/sketch';
import { settleShape } from '@barocss/cad-model/sketch';
import type { SketchState } from '@barocss/cad-model/sketch';
import { clearConstraintInspection, inspectConstraint, keepsDimensionDraft, type ConstraintComparison, type ConstraintInspection, type ConstraintInspectionStore } from '../sketch/constraintInspection';
import { concentricVsDistanceConflict, equalRadiusApplyConflict, fixedEdgeAxisConflict, fixedEdgePairConflict, tangentPerpendicularJointConflict } from '../sketch/constraintList';
import { useStoreValue } from '../state/valueStore';
import { duplicatePointDistance, SketchRefusalDiagnostic } from './sketchPresentation';
import { ConstraintList } from './ConstraintList';
import { SketchCornerTools } from './SketchCornerTools';
import { selectedSavedCorners, sketchCornerTargets } from '../sketch/cornerDraft';
import './constraints.css';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

const TOOLS: { kind: ConstraintKind; sym: string; labelKey: StudioI18nKey; shortKey: StudioI18nKey }[] = [
  { kind: 'horizontal', sym: 'H', labelKey: 'ct.tool.horizontal', shortKey: 'ct.tool.horizontalShort' },
  { kind: 'vertical', sym: 'V', labelKey: 'ct.tool.vertical', shortKey: 'ct.tool.verticalShort' },
  { kind: 'parallel', sym: '∥', labelKey: 'ct.tool.parallel', shortKey: 'ct.tool.parallelShort' },
  { kind: 'perpendicular', sym: '⊥', labelKey: 'ct.tool.perpendicular', shortKey: 'ct.tool.perpendicularShort' },
  { kind: 'equal', sym: '=', labelKey: 'ct.tool.equal', shortKey: 'ct.tool.equalShort' },
  { kind: 'coincident', sym: '◎', labelKey: 'ct.tool.coincident', shortKey: 'ct.tool.coincidentShort' },
  { kind: 'tangent', sym: '⌒', labelKey: 'ct.tool.tangent', shortKey: 'ct.tool.tangentShort' },
  { kind: 'symmetric', sym: '⟷', labelKey: 'ct.tool.symmetric', shortKey: 'ct.tool.symmetricShort' },
  { kind: 'fix', sym: '⚓', labelKey: 'ct.tool.fix', shortKey: 'ct.tool.fixShort' },
];

const pickName = (s: Polygon, p: SketchPick) => p.kind === 'point'
  ? `point ${p.i + 1}`
  : p.kind === 'pattern-circle'
    ? `copy #${p.i} (${p.pattern ?? ''})`
    : p.kind === 'circle'
      ? `circle ${p.i + 1}`
      : `${s.bulges?.[p.i] ? 'arc' : 'edge'} ${p.i + 1}`;

interface PendingPatternRemoval {
  action: 'update' | 'remove';
  patternId: string;
  count?: number;
  spacing?: number;
  reason: string;
}

interface PatternDraft {
  axis: SketchPatternAxis;
  sign: -1 | 1;
  spacing: string;
  count: string;
}

export function ConstraintTools({ shape: s, owner, solved, conflictIds, documentScope, inspection, picked, onShape, onPicked, onEditDim }: {
  shape: Polygon; owner: SketchState; solved?: SolveReport; conflictIds?: readonly string[]; documentScope: StudioDoc; inspection: ConstraintInspectionStore; picked: readonly SketchPick[];
  onShape(shape: Polygon): void; onPicked(picks: SketchPick[]): void; onEditDim(key: string | null): void;
}) {
  const t = useStudioT();
  const [refusal, setRefused] = useState<string | { source: Polygon; picked: readonly SketchPick[]; reason: string; ids?: readonly string[]; classification?: EditRefusalClassification; redundantRows?: number } | null>(null);
  const scopedRefusal = typeof refusal === 'object' && refusal?.source === s && refusal.picked === picked ? refusal : null;
  const refused = typeof refusal === 'string' ? refusal : scopedRefusal?.reason;
  const refusalClassification = scopedRefusal?.classification;
  const [patternDraft, setPatternDraft] = useState<PatternDraft>({ axis: 'x', sign: 1, spacing: '10', count: '3' });
  const [patternEdits, setPatternEdits] = useState<Record<string, { count: string; spacing: string }>>({});
  const [pendingPatternConfirm, setPendingPatternConfirm] = useState<PendingPatternRemoval | null>(null);
  const current = useStoreValue(inspection);
  const active = current?.owner === owner ? current : null;
  const inspectedId = active?.target === 'row' ? active.entry.id : null;
  const comparison = active?.target === 'comparison' ? active : null;
  const comparisonReason = comparison && !comparison.result.ok ? comparison.result.reason : null;
  const cached = useRef<{ owner: SketchState; results: Map<ConstraintKind, ConstraintComparison> } | null>(null);
  useLayoutEffect(() => () => { clearConstraintInspection(inspection, owner); }, [inspection, owner, documentScope]);
  useEffect(() => { setRefused(null); setPendingPatternConfirm(null); }, [s, picked, documentScope]);
  const options = constraintOptions(s, picked), dim = dimensionKey(s, picked);
  const canCompare = !owner.association && !owner.done?.length && !s.construction && !s.circles?.length &&
    !s.bulges?.some(Boolean) && picked.length === 2 && picked.every(p => p.kind === 'edge');
  const compare = (kind: ConstraintKind, input: ConstraintInspection['input']) => {
    if (!canCompare || options[kind] || (kind !== 'parallel' && kind !== 'perpendicular' && kind !== 'equal')) return;
    const cache = cached.current?.owner === owner ? cached.current : { owner, results: new Map<ConstraintKind, ConstraintComparison>() };
    cached.current = cache;
    let result = cache.results.get(kind);
    if (!result) {
      const applied = applyConstraint(s, picked, kind);
      if (!applied.ok) result = applied;
      else {
        const settled = settleShape(applied.shape, s);
        result = settled.error || !isSettled(settled.shape)
          ? { ok: false, reason: settled.error ?? 'Could not settle the outline' }
          : { ok: true, shape: applied.shape, display: settled.shape };
      }
      cache.results.set(kind, result);
    }
    inspectConstraint(inspection, { owner, target: 'comparison', kind, input, result });
  };
  const stopComparing = (kind: ConstraintKind, input: ConstraintInspection['input']) => {
    const current = inspection.get();
    if (current?.owner === owner && current.target === 'comparison' && current.kind === kind && current.input === input) inspection.set(null);
  };
  const point = picked.find(p => p.kind === 'point'), edge = picked.find(p => p.kind === 'edge'), circle = picked.find(p => p.kind === 'circle');
  const patternCopy = picked.find(p => p.kind === 'pattern-circle' && p.pattern);
  const patternCopyDims = picked.length === 2 && point && patternCopy?.pattern && findDerivedPatternCircle(s, patternCopy.pattern, patternCopy.i)
    ? patternCopyDimensionKeys(point.i, patternCopy.pattern, patternCopy.i) : null;
  const singleAttachedCircle = picked.length === 1 && picked[0].kind === 'circle' && !picked[0].done ? picked[0].i : null;
  const canAddPatternForCircle = singleAttachedCircle !== null && !(s.patterns ?? []).some(p => p.seedCircle === singleAttachedCircle);
  const corners = sketchCornerTargets(s, picked);
  const savedCorners = selectedSavedCorners(owner, s, documentScope, picked);
  const twoOutlinePoints = picked.length === 2 && picked.every(p => p.kind === 'point');
  const twoPoints = twoOutlinePoints ? pointDimensionKeys(picked[0].i, picked[1].i)
    : picked.length === 2 && point && circle ? circleDimensionKeys(point.i, circle.i)
      : picked.length === 2 && picked.every(p => p.kind === 'circle') ? circlePairKeys(picked[0].i, picked[1].i) : null;
  const edgeCircleGap = picked.length === 2 && edge && circle && !circle.done ? edgeCircleGapKey(s, edge.i, circle.i) : null;
  const singlePoint = picked.length === 1 && picked[0].kind === 'point' ? picked[0].i : null;
  const axisDiaY = singlePoint !== null && axisDiameterGeometry(s, singlePoint, 'y') ? axisDiameterKey(singlePoint, 'y') : null;
  const axisDiaX = singlePoint !== null && axisDiameterGeometry(s, singlePoint, 'x') ? axisDiameterKey(singlePoint, 'x') : null;
  const addRef = (kind: ReferenceDimensionKind) => {
    if (!twoOutlinePoints) return;
    const r = addReferenceDimension(s, picked[0].i, picked[1].i, kind);
    if (!r.ok) { setRefused(r.reason); return; }
    onShape(r.shape);
    onPicked([]);
  };
  const makeRefDriving = (refId: string) => {
    const r = convertReferenceToDriving(s, refId);
    if (!r.ok) { setRefused(r.reason); return; }
    onShape(r.shape);
  };
  const addPattern = () => {
    if (singleAttachedCircle === null) return;
    const spacing = Number(patternDraft.spacing), count = Number(patternDraft.count);
    const r = addLinearPattern(s, {
      seedCircle: singleAttachedCircle,
      axis: patternDraft.axis,
      sign: patternDraft.sign,
      spacing,
      count,
    });
    if (!r.ok) { setRefused(r.reason); return; }
    setPendingPatternConfirm(null);
    onShape(r.shape);
    onPicked([]);
  };
  const applyPatternUpdate = (p: SketchLinearPattern, dropReferencedConstraints = false) => {
    const draft = patternEdits[p.id];
    const count = draft ? Number(draft.count) : p.count;
    const spacing = draft ? Number(draft.spacing) : p.spacing;
    const r = updateLinearPattern(s, p.id, { count, spacing }, { dropReferencedConstraints });
    if (!r.ok) {
      setRefused(r.reason);
      if (r.blockingRuleIndices?.length) {
        setPendingPatternConfirm({ action: 'update', patternId: p.id, count, spacing, reason: r.reason });
      }
      return;
    }
    setPendingPatternConfirm(null);
    onShape(r.shape);
    onPicked(picked.filter(item => item.kind !== 'pattern-circle' || item.pattern !== p.id || item.i < count));
    onEditDim(null);
  };
  const applyPatternRemove = (patternId: string, dropReferencedConstraints = false) => {
    const r = removeLinearPattern(s, patternId, { dropReferencedConstraints });
    if (!r.ok) {
      setRefused(r.reason);
      if (r.blockingRuleIndices?.length) {
        setPendingPatternConfirm({ action: 'remove', patternId, reason: r.reason });
      }
      return;
    }
    setPendingPatternConfirm(null);
    onShape(r.shape);
    onPicked(picked.filter(item => item.kind !== 'pattern-circle' || item.pattern !== patternId));
    onEditDim(null);
  };
  const resolvedRefs = (s.references ?? []).map(ref => resolveReferenceDimension(s, ref));
  const apply = (kind: ConstraintKind) => {
    const current = inspection.get();
    const r = current?.owner === owner && current.target === 'comparison' && current.kind === kind
      ? current.result : applyConstraint(s, picked, kind);
    clearConstraintInspection(inspection, owner);
    if (!r.ok) {
      const attributed = fixedEdgeAxisConflict(s, picked, kind)
        ?? fixedEdgePairConflict(s, picked, kind)
        ?? tangentPerpendicularJointConflict(s, picked, kind)
        ?? concentricVsDistanceConflict(s, picked, kind)
        ?? equalRadiusApplyConflict(s, picked, kind);
      if (attributed) {
        setRefused({ ...attributed, source: s, picked, classification: 'inconsistent' });
        return;
      }
      const editFailure = r as { classification?: EditRefusalClassification; solverReport?: SolveReport };
      const classification = editFailure.classification;
      const redundantRows = editFailure.solverReport ? redundancy(editFailure.solverReport) : undefined;
      setRefused(classification
        ? { reason: r.reason, source: s, picked, classification, redundantRows }
        : r.reason);
      return;
    }
    onShape(r.shape); onPicked([]);
  };
  // A matching ellipse lists its arc-direction rows (one per arc) as one summary row.
  return <>
    <div className="card-title" style={{ marginTop: 10 }}>ADD CONSTRAINT</div>
    <div className="cons-sel" aria-live="polite">{picked.length
      ? <>Picked <b>{picked.map(p => pickName(s, p)).join(', ')}</b></>
      : 'Pick edges to constrain, or a corner vertex to Fillet / Chamfer (Shift adds)'}</div>
    <div className="cons-tools" role="group" aria-label={t('ct.group.constraints')} data-sketch-dimension-focus
      onBlur={e => { if (owner.editDim && !keepsDimensionDraft(e.relatedTarget)) onEditDim(null); }}>
      {TOOLS.map(tool => {
        const lbl = t(tool.labelKey);
        return <button key={tool.kind} type="button" aria-label={lbl} disabled={!!options[tool.kind]}
          data-sketch-action className={comparison?.kind === tool.kind ? 'comparing' : undefined}
          onPointerEnter={() => compare(tool.kind, 'pointer')} onPointerLeave={() => stopComparing(tool.kind, 'pointer')}
          onFocus={() => compare(tool.kind, 'focus')} onBlur={() => stopComparing(tool.kind, 'focus')}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
          title={options[tool.kind] ?? `${lbl}: apply to the picked ${picked.length > 1 ? 'entities' : 'entity'}`} onClick={() => apply(tool.kind)}><b>{tool.sym}</b><span>{t(tool.shortKey)}</span></button>;
      })}
      <button type="button" aria-label={t('ct.dim.aria')} disabled={!dim} title={dim ? 'Add or edit this dimension in the viewport' : 'Select an edge or arc, two straight edges (angle), two points, or a circle with a point, a horizontal or vertical edge or another circle'}
        onClick={() => dim && onEditDim(dim)}><b>↔</b><span>{t('ct.dim.label')}</span></button>
    </div>
    {comparisonReason && comparisonReason !== refused && <div className="sk-status open" role="status" aria-label={t('ct2.constraintPreview')}><i />{comparisonReason}</div>}
    {twoPoints && <div className="cons-tools cons-dims" role="group" aria-label={t('ct.group.betweenPts')}>
      {!duplicatePointDistance(picked, dim) && <button type="button" aria-label={t('ct.dim.distAria')} title={t('ct.dim.distTip')} onClick={() => onEditDim(circle ? twoPoints.dist : dim ?? twoPoints.dist)}><b>⤢</b><span>{t('ct.dim.dist')}</span></button>}
      <button type="button" aria-label={t('ct.dim.horizAria')} title={t('ct.dim.horizTip')} onClick={() => onEditDim(twoPoints.dx)}><b>↔</b><span>{t('ct.dim.horiz')}</span></button>
      <button type="button" aria-label={t('ct.dim.vertAria')} title={t('ct.dim.vertTip')} onClick={() => onEditDim(twoPoints.dy)}><b>↕</b><span>{t('ct.dim.vert')}</span></button>
    </div>}
    {twoOutlinePoints && <div className="cons-tools cons-dims" role="group" aria-label={t('ct.group.refPts')}>
      <button type="button" aria-label={t('ct.dim.refDistAria')} title="Read-only aligned measurement (adds no constraint)" onClick={() => addRef('distance')}><b>(⤢)</b><span>{t('ct.dim.refDist')}</span></button>
      <button type="button" aria-label={t('ct.dim.refHorizAria')} title="Read-only X measurement (adds no constraint)" onClick={() => addRef('dx')}><b>(↔)</b><span>{t('ct.dim.refHoriz')}</span></button>
      <button type="button" aria-label={t('ct.dim.refVertAria')} title="Read-only Y measurement (adds no constraint)" onClick={() => addRef('dy')}><b>(↕)</b><span>{t('ct.dim.refVert')}</span></button>
    </div>}
    {edgeCircleGap && <div className="cons-tools cons-dims" role="group" aria-label={t('ct.group.edgeCircle')}>
      {dim && <button type="button" aria-label={t('ct.dim.centreAria')} title="Distance from the edge to the circle centre" onClick={() => onEditDim(dim)}><b>↔</b><span>{t('ct.dim.centre')}</span></button>}
      <button type="button" aria-label={t('ct.dim.gapAria')} title="Clearance gap from the edge to the circle circumference" onClick={() => onEditDim(edgeCircleGap)}><b>⇤</b><span>{t('ct.dim.gap')}</span></button>
    </div>}
    {patternCopyDims && <div className="cons-tools cons-dims" role="group" aria-label={t('ct.group.patternCopy')}>
      <button type="button" aria-label={t('ct.dim.copyXAria')} title="Horizontal X distance from outline point to derived pattern copy (drives seed)" onClick={() => onEditDim(patternCopyDims.dx)}><b>↔</b><span>{t('ct.dim.copyX')}</span></button>
      <button type="button" aria-label={t('ct.dim.copyYAria')} title="Vertical Y distance from outline point to derived pattern copy (drives seed)" onClick={() => onEditDim(patternCopyDims.dy)}><b>↕</b><span>{t('ct.dim.copyY')}</span></button>
    </div>}
    {(axisDiaY || axisDiaX) && <div className="cons-tools cons-dims" role="group" aria-label={t('ct.group.axisDia')}>
      {axisDiaY && <button type="button" aria-label={t('ct.dim.aboutYAria')} title="Revolve diameter about the sketch Y axis (radius = Ø/2)" onClick={() => onEditDim(axisDiaY)}><b>Ø</b><span>{t('ct.dim.aboutY')}</span></button>}
      {axisDiaX && <button type="button" aria-label={t('ct.dim.aboutXAria')} title="Revolve diameter about the sketch X axis (radius = Ø/2)" onClick={() => onEditDim(axisDiaX)}><b>Ø</b><span>{t('ct.dim.aboutX')}</span></button>}
    </div>}
    {(!!corners.length || savedCorners) && <SketchCornerTools owner={owner} source={s} doc={documentScope}
      corners={corners} resize={savedCorners}
      inspection={inspection} onApply={shape => { onShape(shape); if (!savedCorners) onPicked([]); }} />}
    {refused && <div className="sk-status open" role="alert" data-refusal-kind={refusalClassification}><i />{refused}</div>}
    {refused && refusalClassification && <SketchRefusalDiagnostic refusal={{
      classification: refusalClassification,
      reason: refused,
      ...(scopedRefusal?.ids?.length ? { conflictIds: scopedRefusal.ids } : {}),
      ...(scopedRefusal?.redundantRows ? { redundantRows: scopedRefusal.redundantRows } : {}),
    }} />}
    {pendingPatternConfirm && (
      <div className="cons-tools" role="group" aria-label={t('ct2.confirmPatRemoval')}>
        <button
          type="button"
          data-sketch-action
          aria-label={t('ct2.removeAndApply')}
          onClick={() => {
            if (pendingPatternConfirm.action === 'remove') applyPatternRemove(pendingPatternConfirm.patternId, true);
            else {
              const p = (s.patterns ?? []).find(item => item.id === pendingPatternConfirm.patternId);
              if (p) applyPatternUpdate(p, true);
            }
          }}
        >{t('ct.pat.removeApply')}</button>
        <button type="button" data-sketch-action aria-label={t('ct2.cancelPatRemoval')} onClick={() => { setPendingPatternConfirm(null); setRefused(null); }}>{t('ct.pat.cancel')}</button>
      </div>
    )}
    {(canAddPatternForCircle || (s.patterns?.length ?? 0) > 0) && <>
      <div className="card-title" style={{ marginTop: 10 }}>{t('ct.pat.title')} · {s.patterns?.length ?? 0}</div>
      {canAddPatternForCircle && (
        <div className="cons-tools" role="group" aria-label={t('ct2.addLinearCirclePat')} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
          <Select
            value={`${patternDraft.sign > 0 ? '+' : '-'}${patternDraft.axis}`}
            onValueChange={v => {
              setPatternDraft(d => ({ ...d, sign: v.startsWith('-') ? -1 : 1, axis: v.endsWith('y') ? 'y' : 'x' }));
            }}
          >
            <SelectTrigger size="sm" className="w-[68px]" aria-label={t('ct2.patDir')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="+x">+X</SelectItem>
              <SelectItem value="-x">−X</SelectItem>
              <SelectItem value="+y">+Y</SelectItem>
              <SelectItem value="-y">−Y</SelectItem>
            </SelectContent>
          </Select>
          <input
            aria-label={t('ct2.patSpacing')}
            type="number"
            step="any"
            style={{ width: 56 }}
            value={patternDraft.spacing}
            onChange={e => setPatternDraft(d => ({ ...d, spacing: e.target.value }))}
          />
          <input
            aria-label={t('ct2.patCount')}
            type="number"
            step="1"
            min="2"
            max="16"
            style={{ width: 44 }}
            value={patternDraft.count}
            onChange={e => setPatternDraft(d => ({ ...d, count: e.target.value }))}
          />
          <button type="button" data-sketch-action aria-label={t('ct2.addPat')} onClick={addPattern}>{t('ct.pat.addBtn')}</button>
        </div>
      )}
      {(s.patterns ?? []).length > 0 && (
        <div role="list" aria-label={t('ct2.linearPatterns')}>
          {(s.patterns ?? []).map(p => {
            const draft = patternEdits[p.id] ?? { count: String(p.count), spacing: String(p.spacing) };
            return (
              <div key={p.id} className="cons-row" role="listitem" data-pattern-id={p.id} style={{ flexWrap: 'wrap', gap: 4 }}>
                <div className="kv">
                  <span>{p.id} · circle {p.seedCircle + 1} · {p.sign > 0 ? '+' : '−'}{p.axis.toUpperCase()}</span>
                  <b>{p.spacing} mm × {p.count}</b>
                </div>
                <input
                  aria-label={`Pattern ${p.id} count`}
                  type="number"
                  step="1"
                  style={{ width: 44 }}
                  value={draft.count}
                  onChange={e => setPatternEdits(prev => ({ ...prev, [p.id]: { ...draft, count: e.target.value } }))}
                />
                <input
                  aria-label={`Pattern ${p.id} spacing`}
                  type="number"
                  step="any"
                  style={{ width: 54 }}
                  value={draft.spacing}
                  onChange={e => setPatternEdits(prev => ({ ...prev, [p.id]: { ...draft, spacing: e.target.value } }))}
                />
                <button type="button" data-sketch-action aria-label={`Update pattern ${p.id}`} onClick={() => applyPatternUpdate(p, false)}>{t('ct.pat.applyBtn')}</button>
                <button type="button" data-sketch-action className="x" aria-label={`Remove pattern ${p.id}`} onClick={() => applyPatternRemove(p.id, false)}>×</button>
              </div>
            );
          })}
        </div>
      )}
    </>}
    <ConstraintList shape={s} owner={owner} solved={solved} conflictIds={scopedRefusal?.ids ?? conflictIds} documentScope={documentScope} inspection={inspection}
      inspectedId={inspectedId} picked={picked} onShape={onShape} onEditDim={onEditDim} onRefuse={setRefused} />
    {resolvedRefs.length > 0 && <>
      <div className="card-title" style={{ marginTop: 10 }}>{t('ct.ref.title')} · {resolvedRefs.length}</div>
      <div role="list" aria-label={t('ct2.refDims')}>
        {resolvedRefs.map(item => (
          <div key={item.ref.id} className="cons-row" role="listitem" data-reference-id={item.ref.id} style={{ flexWrap: 'wrap', gap: 4 }}>
            <div className="kv">
              <span>{item.ref.name ? `${item.ref.name} · ${item.label}` : item.label}</span>
              <b>{item.ok ? `(${Math.round(item.value * 1e4) / 1e4}) REF` : 'Unresolved'}</b>
            </div>
            <input
              type="text"
              data-sketch-action
              className="mono"
              style={{ width: 92 }}
              aria-label={`Driven name for ${item.label}`}
              placeholder={t('ct.ref.namePlaceholder')}
              defaultValue={item.ref.name ?? ''}
              key={`refn-${item.ref.id}-${item.ref.name ?? ''}`}
              onBlur={e => {
                const trimmed = e.currentTarget.value.trim();
                if (trimmed === (item.ref.name ?? '')) return;
                if (trimmed && !/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(trimmed)) {
                  setRefused('Name must start with a letter or _ and contain only letters, digits and _.');
                  e.currentTarget.value = item.ref.name ?? '';
                  return;
                }
                if (trimmed && documentScope?.parameters && Object.hasOwn(documentScope.parameters, trimmed)) {
                  setRefused(`Parameter ${trimmed} already exists.`);
                  e.currentTarget.value = item.ref.name ?? '';
                  return;
                }
                setRefused(null);
                onShape(renameReferenceDimension(s, item.ref.id, trimmed || undefined));
              }}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } e.stopPropagation(); }}
            />
            {item.ok && (
              <button
                type="button"
                data-sketch-action
                className="ref-btn"
                aria-label={`Make ${item.label} driving`}
                title="Convert this reference measurement into a driving constraint"
                onClick={() => makeRefDriving(item.ref.id)}
              >Drive</button>
            )}
            <button
              type="button"
              data-sketch-action
              className="x"
              aria-label={`Remove ${item.label}`}
              title="Remove this reference dimension"
              onClick={() => onShape(removeReferenceDimension(s, item.ref.id))}
            >×</button>
          </div>
        ))}
      </div>
    </>}
  </>;
}
