import { useMemo, useState } from 'react';
import {
  COLLAB_REVISION_VIEWS,
  buildCollabStudioDoc,
  getCollabRevisionSummary,
  runMultiplayerCollabStressSuite,
  type CollabRevisionViewId,
  type MultiplayerCollabStressReport,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface MultiplayerCollabLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

const COLLAB_VIEW_LABEL_KEYS: Readonly<Record<CollabRevisionViewId, StudioI18nKey>> = {
  'rev-a-base': 'labPanel.collab.view.rev-a-base',
  'rev-b-alice-bob': 'labPanel.collab.view.rev-b-alice-bob',
  'rev-c-merged-3peer': 'labPanel.collab.view.rev-c-merged-3peer',
};

/**
 * Post-processes the upstream B-Rep revision diff SVG so TNP v3 pin labels (`PIN-1..PIN-6`)
 * never collide with each other or sit unbacked over wireframe lines, and localizes legend text (#1979).
 */
export function normalizeCollabDiffSvg(rawSvg: string, t: StudioTranslateFn): string {
  const pinRe = /<circle cx="([\d.]+)" cy="([\d.]+)" r="5"([^>]*)\/><text x="([\d.]+)" y="([\d.]+)"([^>]*)>(PIN-\d+\s*\([^<]+\))<\/text>/g;
  const pins: Array<{
    full: string;
    cx: number;
    cy: number;
    circleAttrs: string;
    tx: number;
    ty: number;
    textAttrs: string;
    label: string;
  }> = [];
  let match: RegExpExecArray | null;
  while ((match = pinRe.exec(rawSvg)) !== null) {
    pins.push({
      full: match[0],
      cx: Number(match[1]),
      cy: Number(match[2]),
      circleAttrs: match[3] ?? '',
      tx: Number(match[4]),
      ty: Number(match[5]),
      textAttrs: match[6] ?? '',
      label: match[7] ?? '',
    });
  }

  let nextSvg = rawSvg;
  if (pins.length > 1) {
    const placedBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    const candidateOffsets: ReadonlyArray<readonly [number, number]> = [
      [10, -10],
      [10, 14],
      [-86, -10],
      [-86, 14],
      [10, -24],
      [10, 28],
      [-86, -24],
      [-86, 28],
      [12, -38],
      [12, 42],
      [-88, -38],
      [-88, 42],
    ];
    for (const pin of pins) {
      const boxW = Math.max(66, Math.round(pin.label.length * 5.6 + 10));
      const boxH = 14;
      let bestX = Math.min(510 - boxW, Math.max(8, pin.cx + 10));
      let bestY = Math.min(232, Math.max(18, pin.cy + 3));
      for (const [dx, dy] of candidateOffsets) {
        const candX = Math.min(510 - boxW, Math.max(8, Math.round((pin.cx + dx) * 10) / 10));
        const candY = Math.min(232, Math.max(18, Math.round((pin.cy + dy) * 10) / 10));
        const rect = { x0: candX - 3, y0: candY - 10, x1: candX + boxW, y1: candY + 4 };
        const collides = placedBoxes.some(
          b => !(rect.x1 + 3 < b.x0 || rect.x0 - 3 > b.x1 || rect.y1 + 2 < b.y0 || rect.y0 - 2 > b.y1),
        );
        if (!collides) {
          bestX = candX;
          bestY = candY;
          break;
        }
      }
      placedBoxes.push({ x0: bestX - 3, y0: bestY - 10, x1: bestX + boxW, y1: bestY + 4 });
      const anchorX = bestX >= pin.cx ? bestX - 2 : bestX + boxW - 4;
      const anchorY = bestY - 3;
      const replacement =
        `<line x1="${pin.cx}" y1="${pin.cy}" x2="${anchorX.toFixed(1)}" y2="${anchorY.toFixed(1)}" stroke="#38bdf8" stroke-opacity="0.7" stroke-width="1"/>`
        + `<circle cx="${pin.cx}" cy="${pin.cy}" r="5"${pin.circleAttrs}/>`
        + `<rect x="${(bestX - 3).toFixed(1)}" y="${(bestY - 10).toFixed(1)}" width="${boxW}" height="${boxH}" rx="3" fill="#0f172a" fill-opacity="0.88" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="0.8"/>`
        + `<text x="${bestX.toFixed(1)}" y="${bestY.toFixed(1)}"${pin.textAttrs}>${pin.label}</text>`;
      nextSvg = nextSvg.replace(pin.full, replacement);
    }
  }

  nextSvg = nextSvg
    .replace(/■ Added \(/g, `■ ${t('labPanel.collab.svgAdded')} (`)
    .replace(/>■ Modified</g, `>■ ${t('labPanel.collab.svgModified')}<`)
    .replace(/■ Removed \(/g, `■ ${t('labPanel.collab.svgRemoved')} (`)
    .replace(/● TNP v3 Pins \(/g, `● ${t('labPanel.collab.svgPins')} (`);

  return nextSvg;
}

export function MultiplayerCollabLabPanel({ onCommit }: MultiplayerCollabLabPanelProps) {
  const t = useStudioT();
  const [viewId, setViewId] = useState<CollabRevisionViewId>('rev-c-merged-3peer');
  const [report, setReport] = useState<MultiplayerCollabStressReport | null>(null);

  const live = useMemo(() => getCollabRevisionSummary(viewId), [viewId]);
  const localizedSvg = useMemo(() => normalizeCollabDiffSvg(live.diffSvg, t), [live.diffSvg, t]);
  const svgDataUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(localizedSvg)}`,
    [localizedSvg],
  );

  const loadView = (nextId: CollabRevisionViewId) => {
    setViewId(nextId);
    onCommit(buildCollabStudioDoc(nextId), true);
  };

  const runSuite = () => {
    onCommit(buildCollabStudioDoc(viewId), true);
    setReport(runMultiplayerCollabStressSuite());
  };

  const viewLabel = (id: CollabRevisionViewId, fallback: string) => {
    const key = COLLAB_VIEW_LABEL_KEYS[id];
    return key ? t(key) : fallback;
  };

  const hasSplitWithoutFaceRemoval =
    live.diffFromBase.removedFaceIds.length === 0 && live.diffFromBase.removedVolumeMM3 > 0;

  return (
    <div className="block flex flex-col gap-1" data-collab-diff-lab-panel="true">
      <div className="block-title">{t('labPanel.collab.title')}</div>
      <div className="kv">
        <span>{t('labPanel.collab.sync')}</span>
        <span className="mono">
          {t('labPanel.collab.peers', { count: live.peerCount })} · {live.peerHashesMatch ? t('labPanel.collab.converged') : t('labPanel.collab.diverged')} · {live.brepHash.slice(0, 8)}
        </span>
      </div>
      <div className="kv">
        <span>{t('labPanel.collab.faceDiff')}</span>
        <span className="mono">
          {t('labPanel.collab.faceDiffValue', {
            added: live.diffFromBase.addedFaceIds.length,
            modified: live.diffFromBase.modifiedFaceIds.length,
            removed: live.diffFromBase.removedFaceIds.length,
          })}
        </span>
      </div>
      <div className="kv">
        <span>{t('labPanel.collab.volumeDelta')}</span>
        <span className="mono">
          Δ{live.diffFromBase.volumeDeltaMM3 >= 0 ? '+' : ''}{live.diffFromBase.volumeDeltaMM3} mm³ (+{live.diffFromBase.addedVolumeMM3} / -{live.diffFromBase.removedVolumeMM3})
        </span>
      </div>
      {hasSplitWithoutFaceRemoval && (
        <div className="text-[11px] leading-snug text-muted-foreground" data-collab-volume-topology-note="true">
          {t('labPanel.collab.volumeRemovedNote')}
        </div>
      )}
      <div className="kv">
        <span>{t('labPanel.collab.tnpPins')}</span>
        <span className="mono">
          {t('labPanel.collab.pinsAttached', {
            attached: live.reboundPins.filter(p => p.attached).length,
            total: live.reboundPins.length,
            pct: live.pinRetentionPct,
          })}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1">
        {COLLAB_REVISION_VIEWS.map(v => (
          <Button
            key={v.id}
            type="button"
            size="xs"
            variant={viewId === v.id ? 'secondary' : 'outline'}
            className={viewId === v.id ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : undefined}
            onClick={() => loadView(v.id)}
          >
            {viewLabel(v.id, v.label)}
          </Button>
        ))}
        <Button type="button" size="xs" variant="default" onClick={runSuite}>
          {t('labPanel.collab.runSuite')}
        </Button>
      </div>

      <div className="mt-2 rounded border border-white/15 bg-[#0f172a] p-1">
        <img
          src={svgDataUri}
          alt={t('labPanel.collab.svgAlt', { label: viewLabel(live.view.id, live.view.label) })}
          className="block h-auto w-full"
        />
      </div>

      {report && (
        <div className="kv mt-2" data-collab-diff-lab-report="true">
          <span>{t('labPanel.collab.audit')}</span>
          <span className="mono">
            {report.qualified ? t('labPanel.common.qualified') : t('labPanel.common.failed')} · {report.summary}
          </span>
        </div>
      )}
    </div>
  );
}
