// A section's kind (CG5, DR-3): Full, Half (cut on one side of a centreline, the view's exterior on the other) or Offset
// (stepped: from each step's place on, the plane at another depth). Only for a principal section; its centreline and
// steps are in the section view's coordinates (model mm), their defaults through the middle of the view.
// DR-4: Removed (only the cut face, apart from the views at its own scale; dragged on the sheet to move it) and Revolved
// (the cut face turned onto the view that sees its plane edge-on); an aligned section may be Full or Removed.
import { useState } from 'react';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import type { DrawingSection, DrawingViews, SectionStep } from '@barocss/cad-model/drawing';
import { SheetScaleControl } from './SheetScaleControl';
import { resetRemovedSectionPaperPosition } from './sectionPaperPosition';
import { Icon } from '../atoms';
import { CONTROL, FIELD, TICK } from './sheetShared';
import { sectionHatchSupported, withSectionHatch } from './sectionHatch';
import type { SectionPresentationEntry } from './sectionPresentation';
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

const round = (v: number) => Math.round(v * 100) / 100 + 0;
/** A row of several controls: wraps inside the panel rather than widening it. */
const WRAP = `${FIELD} flex-wrap justify-start`;

export function SectionKind({ section: x, views, onSet, hatchPartScope = false, hatchDraftPending = false, presentation, onPresentationChange }: {
  section: DrawingSection;
  hatchPartScope?: boolean;
  hatchDraftPending?: boolean;
  views: DrawingViews | null;
  onSet(next: DrawingSection): void;
  presentation?: SectionPresentationEntry;
  onPresentationChange?(next: SectionPresentationEntry | undefined): void;
}) {
  const t = useStudioT();
  const [draft, setDraft] = useState<{ key: string; text: string } | null>(null);
  const brokenOutActive = !!presentation?.brokenOut?.enabled && !x.half && !x.steps && !x.removed && !x.revolved;
  const kind = brokenOutActive ? 'broken-out' : x.half ? 'half' : x.steps ? 'offset' : x.removed ? 'removed' : x.revolved ? 'revolved' : 'full', pr = views?.[x.view];
  const mid = (axis: 0 | 1) => pr ? round((pr.min[axis] + pr.max[axis]) / 2) : 0;
  const defaultRadius = () => pr ? Math.max(4, round(Math.min(pr.max[0] - pr.min[0], pr.max[1] - pr.min[1]) * 0.25)) : 12;
  const plain = (): DrawingSection => { const rest = { ...x }; delete rest.half; delete rest.steps; delete rest.along; delete rest.removed; delete rest.revolved; return rest; };
  const num = (key: string, value: number, label: string, set: (v: number) => void) => <Input key={key} type="number" className="w-16 text-right" step="any" aria-label={label} value={draft?.key === key ? draft.text : value}
    onChange={e => setDraft({ key, text: e.target.value })}
    onBlur={() => { const v = Number(draft?.text); if (draft?.key === key && draft.text.trim() !== '' && Number.isFinite(v)) set(v); setDraft(null); }}
    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(null); } else if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
  const setSteps = (steps: SectionStep[]) => { const sorted = [...steps].sort((a, b) => a.past - b.past); if (sorted.some((s, k) => k && s.past === sorted[k - 1].past)) return; onSet({ ...x, steps: sorted }); };
  const hatchPending = hatchDraftPending;
  const nativeHatch = hatchPartScope && sectionHatchSupported(x);
  const overlayHatchSupported = !x.dir && (!!x.steps || brokenOutActive || !!x.half || !!x.removed || !!x.revolved) && !!onPresentationChange;
  const hatchStyleSupported = (nativeHatch || overlayHatchSupported) && !hatchPending;
  const hatchEnabled = hatchStyleSupported && draft === null;
  const hatchShown = nativeHatch ? !x.hideHatch : !presentation?.hatch?.hidden;
  const hatchSpacing = presentation?.hatch?.spacingMm ?? 2.5;
  const hatchAngle = presentation?.hatch?.angleDeg ?? 45;
  const hatchSpacingDraft = draft?.key === `hs${x.id}` ? Number(draft.text) : hatchSpacing;
  const hatchSpacingInvalid = draft?.key === `hs${x.id}` && (draft.text.trim() === '' || !Number.isFinite(hatchSpacingDraft) || hatchSpacingDraft < 0.5 || hatchSpacingDraft > 50);
  const hatchAngleDraft = draft?.key === `ha${x.id}` ? Number(draft.text) : hatchAngle;
  const hatchAngleInvalid = draft?.key === `ha${x.id}` && (draft.text.trim() === '' || !Number.isFinite(hatchAngleDraft) || hatchAngleDraft < -180 || hatchAngleDraft > 180);
  const updatePresentation = (patch: Partial<SectionPresentationEntry>) => {
    if (!onPresentationChange) return;
    const merged: SectionPresentationEntry = { ...presentation, ...patch };
    onPresentationChange(merged);
  };
  return <>
    <label className={FIELD} onPointerDown={e => { if (hatchPending) e.preventDefault(); }}><span>{t('drawing.section.hatchLabel', { id: x.id })}</span><Checkbox aria-label={t('drawing.section.hatchAria', { id: x.id })} checked={hatchShown} disabled={!hatchStyleSupported}
      title={hatchPending ? t('drawing.section.hatchPendingNotice') : hatchEnabled ? t('drawing.section.hatchToggleTitle') : t('drawing.section.hatchOnlyPrincipal')}
      onChange={e => {
        if (!hatchStyleSupported) return;
        setDraft(null);
        if (nativeHatch) {
          const next = withSectionHatch(x, e.target.checked, hatchPartScope);
          if (next !== x) onSet(next);
          if (presentation?.hatch?.hidden !== undefined) {
            updatePresentation({ hatch: { ...presentation.hatch, hidden: undefined } });
          }
        } else {
          updatePresentation({ hatch: { ...presentation?.hatch, hidden: !e.target.checked } });
        }
      }} /></label>
    {/* Keep hatch spacing/angle inputs mounted while editing so entering 0 never unmounts & locks the UI (#1968). */}
    {hatchShown && hatchStyleSupported && onPresentationChange && (
      <div className={WRAP} aria-label={t('drawing.section.hatchStyleAria', { id: x.id })}>
        <span>{t('drawWs.section.hatchSpacing')}</span>
        {num(`hs${x.id}`, hatchSpacing, t('drawing.section.hatchSpacingAria', { id: x.id }), v => {
          if (v >= 0.5 && v <= 50) updatePresentation({ hatch: { ...presentation?.hatch, spacingMm: round(v) } });
        })}
        <span>{t('drawWs.section.hatchAngle')}</span>
        {num(`ha${x.id}`, hatchAngle, t('drawing.section.hatchAngleAria', { id: x.id }), v => {
          if (v >= -180 && v <= 180) updatePresentation({ hatch: { ...presentation?.hatch, angleDeg: round(v) } });
        })}
      </div>
    )}
    {hatchSpacingInvalid && (
      <div role="alert" data-section-hatch-spacing-error="true" className="text-[11px] leading-snug text-destructive">
        {t('drawing.section.hatchSpacingRange', { min: 0.5, max: 50 })}
      </div>
    )}
    {hatchAngleInvalid && (
      <div role="alert" data-section-hatch-angle-error="true" className="text-[11px] leading-snug text-destructive">
        {t('drawing.section.hatchAngleRange', { min: -180, max: 180 })}
      </div>
    )}
    {hatchPending && <div className="muted">{t('drawing.section.hatchPendingNotice')}</div>}
    {x.hideHatch && <div className="muted">{t('drawing.section.showHatchFirst')}</div>}
    <label className={FIELD}><span>{t('drawing.section.kindLabel', { id: x.id })}</span><Select disabled={!!x.hideHatch} value={kind} onValueChange={k => {
      if (x.hideHatch) return;
      if (k === 'broken-out') {
        onSet(plain());
        updatePresentation({
          brokenOut: {
            enabled: true,
            centerU: presentation?.brokenOut?.centerU ?? mid(0),
            centerV: presentation?.brokenOut?.centerV ?? mid(1),
            radiusMm: presentation?.brokenOut?.radiusMm ?? defaultRadius(),
          },
        });
        return;
      }
      if (presentation?.brokenOut?.enabled) {
        updatePresentation({ brokenOut: { ...presentation.brokenOut, enabled: false } });
      }
      onSet(k === 'half' ? { ...plain(), half: { line: 'vertical', at: mid(0), cut: 'after' } } : k === 'offset' ? { ...plain(), steps: [{ past: mid(0), at: x.at }] } : k === 'removed' ? { ...plain(), removed: {} } : k === 'revolved' ? { ...plain(), revolved: true } : plain());
    }}><SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawing.section.kindAria', { id: x.id })}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="full">{t('drawing.section.kindFull')}</SelectItem>{!x.dir && <><SelectItem value="half">{t('drawing.section.kindHalf')}</SelectItem><SelectItem value="offset">{t('drawing.section.kindOffset')}</SelectItem><SelectItem value="broken-out">{t('drawWs.section.kindBrokenOut')}</SelectItem></>}<SelectItem value="removed">{t('drawing.section.kindRemoved')}</SelectItem>{!x.dir && <SelectItem value="revolved">{t('drawing.section.kindRevolved')}</SelectItem>}</SelectContent></Select></label>
    {brokenOutActive && presentation?.brokenOut && onPresentationChange && (
      <div className={WRAP} aria-label={t('drawing.section.brokenOutAria', { id: x.id })}>
        <span>{t('drawWs.section.brokenOutCenterX')}</span>
        {num(`bx${x.id}`, presentation.brokenOut.centerU, `Section ${x.id} broken-out center X`, v => updatePresentation({ brokenOut: { ...presentation.brokenOut!, centerU: round(v) } }))}
        <span>{t('drawWs.section.brokenOutCenterY')}</span>
        {num(`by${x.id}`, presentation.brokenOut.centerV, `Section ${x.id} broken-out center Y`, v => updatePresentation({ brokenOut: { ...presentation.brokenOut!, centerV: round(v) } }))}
        <span>{t('drawWs.section.brokenOutRadius')}</span>
        {num(`br${x.id}`, presentation.brokenOut.radiusMm, `Section ${x.id} broken-out radius`, v => {
          if (v >= 1) updatePresentation({ brokenOut: { ...presentation.brokenOut!, radiusMm: round(v) } });
        })}
      </div>
    )}
    {x.removed && <SheetScaleControl owner={x} label={`Section ${x.id} scale`} target={`section ${x.id}`}
      value={x.removed.scale} automaticValue="sheet" automaticLabel="The sheet’s" onChange={scale => {
        const removed = { ...x.removed! }; delete removed.scale;
        onSet({ ...x, removed: scale === undefined ? removed : { ...removed, scale } }); return true;
      }} />}
    {x.removed && <Button variant="ghost" size="xs" aria-label={t('drawing.section.resetPosAria', { id: x.id })} disabled={!x.removed.at || hatchPending}
      title={hatchPending ? t('drawing.section.removedPendingTitle') : 'Automatically place this removed section on its assigned sheet. Keeps its cut, scale and annotations; does not shrink it if there is no room.'}
      onClick={() => onSet(resetRemovedSectionPaperPosition(x))}>{t('drawing.section.autoPlace')}</Button>}
    {x.half && <div className={WRAP} aria-label={`Section ${x.id} centreline`}>
      <Select value={x.half.line} onValueChange={val => { const line = val as 'vertical'; onSet({ ...x, half: { ...x.half!, line, at: mid(line === 'vertical' ? 0 : 1) } }); }}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-[96px]`} aria-label={`Section ${x.id} centreline direction`}><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="vertical">{t('drawing.section.verticalAt')}</SelectItem><SelectItem value="horizontal">{t('drawing.section.horizontalAt')}</SelectItem></SelectContent>
      </Select>
      {num(`h${x.id}`, x.half.at, `Section ${x.id} centreline at`, v => onSet({ ...x, half: { ...x.half!, at: v } }))}
      <Select value={x.half.cut} onValueChange={val => onSet({ ...x, half: { ...x.half!, cut: val as 'after' } })}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-[96px]`} aria-label={`Section ${x.id} cut side`}><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="after">{x.half.line === 'vertical' ? t('drawing.section.cutRight') : t('drawing.section.cutAbove')}</SelectItem><SelectItem value="before">{x.half.line === 'vertical' ? t('drawing.section.cutLeft') : t('drawing.section.cutBelow')}</SelectItem></SelectContent>
      </Select>
    </div>}
    {x.steps && <>
      <label className={FIELD}><span>{t('drawing.section.stepsAlong')}</span><Select value={x.along ?? 'horizontal'} onValueChange={val => { const along = val as 'vertical'; const rest = { ...x }; delete rest.along; onSet(along === 'vertical' ? { ...rest, along, steps: x.steps!.map(s => ({ ...s, past: mid(1) })).slice(0, 1) } : { ...rest, steps: x.steps!.map(s => ({ ...s, past: mid(0) })).slice(0, 1) }); }}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={`Section ${x.id} steps along`}><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="horizontal">{t('drawing.section.stepsAcross')}</SelectItem><SelectItem value="vertical">{t('drawing.section.stepsUp')}</SelectItem></SelectContent>
      </Select></label>
      {x.steps.map((st, k) => <div key={k} className={WRAP} aria-label={`Section ${x.id} step ${k + 1}`}>
        <span>{t('drawing.section.stepFrom')}</span>{num(`p${x.id}${k}`, st.past, `Section ${x.id} step ${k + 1} from`, v => setSteps(x.steps!.map((s, i) => i === k ? { ...s, past: v } : s)))}
        <span>{t('drawing.section.stepDepth')}</span>{num(`a${x.id}${k}`, st.at, `Section ${x.id} step ${k + 1} depth`, v => setSteps(x.steps!.map((s, i) => i === k ? { ...s, at: v } : s)))}
        <Button variant="ghost" size="xs" aria-label={`Remove section ${x.id} step ${k + 1}`} disabled={x.steps!.length === 1} onClick={() => setSteps(x.steps!.filter((_, i) => i !== k))}><Icon name="close" small /></Button>
      </div>)}
      <Button variant="ghost" className="self-start" aria-label={`Add section ${x.id} step`} onClick={() => { const last = x.steps!.at(-1)!, end = pr ? pr.max[x.along === 'vertical' ? 1 : 0] : last.past + 10; setSteps([...x.steps!, { past: round((last.past + end) / 2), at: last.at }]); }}>{t('drawing.section.addStep')}</Button>
    </>}
  </>;
}
