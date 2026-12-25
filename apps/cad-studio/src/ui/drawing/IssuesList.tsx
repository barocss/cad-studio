// The drawing's ISSUES (R14.2; O16, split from DrawingWorkspace): what is wrong on the sheet, then what is missing; fixes.
import type { DrawingIssue } from '@barocss/cad-model/drawing';
import type { useDrawingSheet } from '../useDrawingSheet';
import { Icon } from '../atoms';
import { InfoTip } from '../InfoTip';
import { cadContractAttrs } from '../cadContract';
import { Button } from '@/components/ui/button';
import { useStudioT, type StudioTranslateFn } from '../../i18n/StudioLocaleContext';

function localizeViewSubject(subject: string, t: StudioTranslateFn): string {
  const s = subject.trim();
  if (/^The top view['’]s name$/i.test(s)) return t('drawWs.issues.viewNameTop');
  if (/^The front view['’]s name$/i.test(s)) return t('drawWs.issues.viewNameFront');
  if (/^The right view['’]s name$/i.test(s)) return t('drawWs.issues.viewNameRight');
  if (/^The isometric view['’]s name$/i.test(s)) return t('drawWs.issues.viewNameIso');
  if (/^The section view['’]s name$/i.test(s)) return t('drawWs.issues.viewNameSection');
  return s;
}

export function localizeDrawingIssueMessage(raw: string, t: StudioTranslateFn): string {
  const trimmed = raw.trim();
  const overlap = /^The text of dimension (.+?) lies over lines of the drawing\.?$/i.exec(trimmed);
  if (overlap) return t('drawWs.issues.dimTextOverlap', { dim: overlap[1]! });
  const textOverlap = /^The text of (.+?) overlaps (.+?)\.?$/i.exec(trimmed);
  if (textOverlap) return t('drawWs.issues.textOverlap', { a: textOverlap[1]!, b: textOverlap[2]! });
  const pushedOverLines = /^(.+?) lies over lines of the drawing:\s*the dimensions under its view push it there \(a larger sheet or a smaller scale gives room\)\.?$/i.exec(trimmed);
  if (pushedOverLines) {
    return t('drawWs.issues.viewNameOverLinesPushed', { subject: localizeViewSubject(pushedOverLines[1]!, t) });
  }
  const overLines = /^(.+?) lies over lines of the drawing\.?$/i.exec(trimmed);
  if (overLines) return t('drawWs.issues.textOverLines', { subject: localizeViewSubject(overLines[1]!, t) });
  const overView = /^(.+?) lies over a view of the drawing\.?$/i.exec(trimmed);
  if (overView) return t('drawWs.issues.textOverView', { subject: overView[1]! });
  const offSheet = /^(.+?) reaches past the frame or into the title block\.?$/i.exec(trimmed);
  if (offSheet) return t('drawWs.issues.offSheet', { subject: offSheet[1]! });
  const dontFit = /^The views do not fit the (.+?) sheet at the scale(?: set)?\.?$/i.exec(trimmed);
  if (dontFit) return t('drawWs.issues.viewsDontFit', { sheet: dontFit[1]! });
  const hole = /^(\d+) holes? (?:is|are) not located \(a position across or up is missing\)\.?$/i.exec(trimmed);
  if (hole) return t('drawWs.issues.holesUnlocated', { count: Number(hole[1]) });
  const steps = /^(\d+) steps? (?:is|are) not located \(an inner edge['’]s position is missing\)\.?$/i.exec(trimmed);
  if (steps) return t('drawWs.issues.stepsUnlocated', { count: Number(steps[1]) });
  const holeSize = /^(\d+) holes? (?:has|have) no size on the drawing\.?$/i.exec(trimmed);
  if (holeSize) return t('drawWs.issues.holesUnsized', { count: Number(holeSize[1]) });
  const overall = /^The part['’]s overall (.+?) (?:is|are) not given\.?$/i.exec(trimmed);
  if (overall) {
    const localizedDims = overall[1]!
      .replace(/\bwidth\b/gi, t('drawWs.issues.dimWidth'))
      .replace(/\bheight\b/gi, t('drawWs.issues.dimHeight'))
      .replace(/\bdepth\b/gi, t('drawWs.issues.dimDepth'));
    return t('drawWs.issues.overallMissing', { dims: localizedDims });
  }
  if (/^A general tolerance note\b/i.test(trimmed)) return t('drawWs.issues.generalTolerance');
  return raw;
}

type Sheet = ReturnType<typeof useDrawingSheet>;
export function IssuesList({ issues, scope, views, fixIssue, fixEvery, onSelectDimension, onSelectTarget, sheetLabel }: {
  /** 11 ④: the sheet these are on, when the drawing has several. */ sheetLabel?: string;
  issues: readonly DrawingIssue[]; scope: Sheet['scope']; views: Sheet['views']; fixIssue(x: DrawingIssue): void; fixEvery(): void; onSelectDimension(id: string): void; onSelectTarget(id: string): void;
}) {
  const t = useStudioT();
  return <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('drawWs.issues.heading')} <span className="muted" aria-label={t('drawWs.issues.ariaCount')}>{issues.length}</span>{sheetLabel && <span className="muted" aria-label={t('drawWs.issues.ariaSheet')}> · {sheetLabel}</span>}
          {issues.some(x => x.fix) && <Button variant="ghost" disabled={!issues.some(x => x.fix && (scope.kind !== 'assembly' || x.fix.kind !== 'auto-dimension'))} onClick={fixEvery} aria-label={t('drawWs.issues.ariaFixAll')} data-tip={t('drawWs.issues.fixAll')} data-tip-desc={t('drawWs.issues.fixAllDesc')}>{t('drawWs.issues.fixAll')}</Button>}</div>
        <div className="dw-issues" aria-label={t('drawWs.issues.ariaList')} {...cadContractAttrs({ status: issues.length ? 'invalid' : 'ready', count: issues.length })}>
          {issues.map((x, k) => <div key={k} className={'dw-issue ' + x.severity} role="button" tabIndex={0} title={x.code}
            {...cadContractAttrs({ errorCode: x.code, severity: x.severity })}
            onClick={() => { const targetId = x.datumTargets?.[0], d = x.dims?.[0]; if (targetId) onSelectTarget(targetId); else if (d) onSelectDimension(d); }}
            onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click(); } }}>
            <Icon name={x.severity === 'error' ? 'error' : 'warning'} small className="flex-none" />
            <span className="min-w-0 flex-1">{localizeDrawingIssueMessage(x.message, t)}</span>
            {x.code === 'DATUM_TARGET_OUTSIDE' && (
              <InfoTip
                title={t('drawWs.issues.repositionTargetTitle')}
                desc={t('drawWs.issues.repositionTargetDesc')}
                auditId="datum-target-outside-help"
              />
            )}
            {x.fix && <Button variant="ghost" size="xs" disabled={scope.kind === 'assembly' && x.fix.kind === 'auto-dimension'} aria-label={t('drawWs.issues.ariaFix', { message: x.message })} onClick={e => { e.stopPropagation(); fixIssue(x); }}>{x.fix.kind === 'auto-dimension' ? t('drawWs.issues.fixAuto') : x.fix.kind === 'add-section' ? t('drawWs.issues.fixAddSection', { id: x.fix.id }) : x.fix.kind === 'remove' ? t('drawWs.issues.fixRemove') : x.fix.kind === 'accept' ? t('drawWs.issues.fixAccept') : x.fix.kind === 'scale' ? (x.fix.sheet ? 'A3' : x.fix.scale !== undefined ? (x.fix.scale >= 1 ? `${x.fix.scale}:1` : `1:${Math.round(1 / x.fix.scale)}`) : t('drawWs.issues.fixAutoScale')) : t('drawWs.issues.fixMove')}</Button>}
          </div>)}
          {!issues.length && views && (
            <div className="empty cad-scope-row" {...cadContractAttrs({ status: 'ready' })}>
              <span>{t('drawWs.issues.allPassed')}</span>
              <InfoTip title={t('drawWs.issues.checksTitle')} desc={t('drawWs.issues.checksDesc')} auditId="drawing-issues-clean" />
            </div>
          )}
        </div>
  </>;
}
