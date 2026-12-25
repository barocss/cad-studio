import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { OVERLAID_LINE_RESULT_LIMIT, OVERLAID_LINE_SCAN_LIMIT } from '../sketch/overlaidLines';
import type { useOverlaidLines } from '../sketch/useOverlaidLines';

const notices = {
  'scan-limit': `Scan stopped at the ${OVERLAID_LINE_SCAN_LIMIT}-item limit.`,
  'result-limit': `More than ${OVERLAID_LINE_RESULT_LIMIT} matching segments. Reduce the sketch before scanning again.`,
  unfinished: 'Finish the current stroke before scanning.',
};
const countOf = (count: number, label: string) => `${count} ${label}${count === 1 ? '' : 's'}`;

export function OverlaidLinesControls({ scan }: { scan: ReturnType<typeof useOverlaidLines> }) {
  const t = useStudioT();
  const restrictionId = useId();
  if (!scan.enabled) return null;
  const { report, selection } = scan;
  const selectedGroup = report?.status === 'complete' && selection ? report.groups[selection.group] : undefined;
  const skipped = report?.status === 'complete' ? [
    report.excludedShapes ? countOf(report.excludedShapes, 'shape') : '',
    report.excludedSegments ? countOf(report.excludedSegments, 'segment') : '',
  ].filter(Boolean).join(' and ') : '';
  return <section aria-label={t('sketch.overlaid.sectionAria')}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
    <div className="flex flex-col gap-1.5">
      <Button type="button" variant="outline" size="sm" className="w-full justify-start text-xs" disabled={scan.dragging} onClick={scan.start}>{t('sketch.overlaid.find')}</Button>
      {report ? <Button type="button" variant="ghost" size="sm" className="w-full justify-start text-xs" onClick={scan.close}>{t('sketch.overlaid.close')}</Button> : null}
    </div>
    {report?.status === 'complete' ? <>
      <p role="status" className="muted small mt-1">
        Checked {countOf(report.checked, 'straight segment')}. Found {countOf(report.groups.length, 'exact group')}.
        {skipped ? ` Skipped ${skipped}.` : ''}
      </p>
      <div className="grid max-h-28 gap-1 overflow-y-auto">
        {report.groups.map((group, index) => <Button key={index} type="button" variant="ghost" size="sm"
          aria-pressed={selection?.group === index} onClick={() => scan.choose(index)}>
          Group {index + 1} · {group.length} segments
        </Button>)}
      </div>
      {selectedGroup && selection ? <div className="grid max-h-40 gap-1 overflow-y-auto">
        {selectedGroup.map((line, index) => <Button key={line.shape + ':' + line.side} type="button" variant="ghost" size="sm"
          className="h-auto! flex-col items-start! whitespace-normal! py-1! text-left"
          aria-pressed={selection.occurrence === index} onClick={() => scan.choose(selection.group, index)}>
          <span>Shape {line.shape + 1} · segment {line.side + 1}{line.id ? ` · ID ${line.id}` : ''}</span>
          <span>({line.start.join(', ')}) → ({line.end.join(', ')})</span>
        </Button>)}
      </div> : null}
      {scan.canSelect ? <div className="flex flex-wrap gap-1.5">
        <Button type="button" variant="outline" size="sm" onClick={scan.selectEdge}>{t('sketch.overlaid.selectEdge')}</Button>
        <Button type="button" variant="outline" size="sm" className="aria-disabled:opacity-50 aria-disabled:cursor-not-allowed" aria-disabled={!!scan.trimRestriction}
          aria-describedby={scan.trimRestriction ? restrictionId : undefined}
          onClick={() => { if (!scan.trimRestriction) scan.trimEdge(); }}>{t('sketch.overlaid.trimEdge')}</Button>
        {scan.trimRestriction && <p id={restrictionId} className="muted small">{scan.trimRestriction} Select highlighted edge to edit its dimensions.</p>}
      </div> : null}
    </> : report ? <p role="status" className="muted small mt-1">{notices[report.status]}</p> : null}
  </section>;
}
