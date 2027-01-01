import { useMemo, useState } from 'react';
import {
  backplotGCodeProgram,
  buildSoftJawSetupPackage,
  type BackplotResult,
} from '@barocss/cad-cae';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MetricCard, MetricGrid } from '@/components/ui/inspector';
import { Slider } from '@/components/ui/slider';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { downloadBytes } from './files';

export interface CamBackplotAndSoftJawProps {
  readonly gcode: string;
  readonly programName: string;
  readonly toolDiaMM: number;
}

function backplotToSvgPoints(result: BackplotResult): {
  viewBox: string;
  rapidLines: string[];
  cutLines: string[];
  violationPts: readonly { x: number; y: number; code: string }[];
  moveCoords: readonly { x: number; y: number; z: number; rapid: boolean }[];
} {
  const b = result.boundsMM;
  const minX = b ? b.min[0] : 0;
  const maxX = b ? b.max[0] : 100;
  const minY = b ? b.min[1] : 0;
  const maxY = b ? b.max[1] : 100;
  const pad = Math.max(4, Math.max(maxX - minX, maxY - minY) * 0.12);
  const w = Math.max(10, maxX - minX + pad * 2);
  const h = Math.max(10, maxY - minY + pad * 2);
  const sx = (x: number) => x - minX + pad;
  const sy = (y: number) => h - (y - minY + pad);

  const rapidLines: string[] = [];
  const cutLines: string[] = [];
  const moveCoords: { x: number; y: number; z: number; rapid: boolean }[] = [];
  for (const m of result.moves) {
    const x1 = sx(m.from[0]);
    const y1 = sy(m.from[1]);
    const x2 = sx(m.to[0]);
    const y2 = sy(m.to[1]);
    const seg = `${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}`;
    if (m.motion === 'rapid') rapidLines.push(seg);
    else cutLines.push(seg);
    moveCoords.push({ x: x2, y: y2, z: m.to[2], rapid: m.motion === 'rapid' });
  }
  const violationPts = result.violations.map(v => ({
    x: sx(v.positionMM[0]),
    y: sy(v.positionMM[1]),
    code: v.code,
  }));
  return {
    viewBox: `0 0 ${w.toFixed(2)} ${h.toFixed(2)}`,
    rapidLines,
    cutLines,
    violationPts,
    moveCoords,
  };
}

/**
 * Interactive G-code Backplot toolhead-gizmo preview and parametric Soft-Jaw setup-sheet generator
 * backed by `@barocss/cad-cae`'s `backplotGCodeProgram` and `buildSoftJawSetupPackage`.
 */
export function CamBackplotAndSoftJawSection({
  gcode,
  programName,
  toolDiaMM,
}: CamBackplotAndSoftJawProps) {
  const t = useStudioT();
  const [scrubIdx, setScrubIdx] = useState(0);

  const backplot = useMemo(() => {
    if (!gcode || !gcode.trim()) return null;
    try {
      return backplotGCodeProgram(gcode, { stockTopZMM: 0 });
    } catch {
      return null;
    }
  }, [gcode]);

  const svgData = useMemo(
    () => (backplot ? backplotToSvgPoints(backplot) : null),
    [backplot],
  );

  const safeIdx = svgData && svgData.moveCoords.length > 0
    ? Math.min(svgData.moveCoords.length - 1, Math.max(0, scrubIdx))
    : 0;
  const activeMove = svgData?.moveCoords[safeIdx] ?? null;

  const softJawPkg = useMemo(() => {
    const b = backplot?.boundsMM;
    const minX = b ? b.min[0] : -30;
    const maxX = b ? b.max[0] : 30;
    const minY = b ? b.min[1] : -20;
    const maxY = b ? b.max[1] : 20;
    const w = Math.max(12, Math.min(140, maxX - minX));
    const d = Math.max(10, Math.min(80, maxY - minY));
    try {
      return buildSoftJawSetupPackage({
        partName: programName || 'Part',
        workpieceContourMM: [
          [-w / 2, -d / 2],
          [w / 2, -d / 2],
          [w / 2, d / 2],
          [-w / 2, d / 2],
        ],
        cornerReliefRadiusMM: Math.max(1.5, toolDiaMM * 0.5),
      });
    } catch {
      return null;
    }
  }, [backplot, programName, toolDiaMM]);

  if (!backplot || !svgData) return null;
  const hasViolations = backplot.violations.length > 0;
  const activeRaw = backplot.moves[safeIdx];

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-border/60 pt-2" data-cam-backplot-softjaw="true">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-foreground">{t('cam25d.backplot.title')}</span>
        <Badge variant={hasViolations ? 'destructive' : 'secondary'} className="text-[10px]">
          {hasViolations
            ? t('cam25d.backplot.violations', { count: backplot.violations.length })
            : t('cam25d.backplot.clean')}
        </Badge>
      </div>

      {/* Interactive SVG Backplot & Toolhead Crosshair Gizmo */}
      <div className="relative rounded border border-border/60 bg-background/80 p-1.5" data-cam-backplot-gizmo="true">
        <svg viewBox={svgData.viewBox} className="h-28 w-full" role="img" aria-label={t('cam25d.backplot.svgAria')}>
          {svgData.rapidLines.map((pts, i) => (
            <polyline
              key={`r${i}`}
              points={pts}
              fill="none"
              stroke="var(--muted-foreground)"
              strokeWidth="0.6"
              strokeDasharray="2,1.5"
              opacity={0.55}
            />
          ))}
          {svgData.cutLines.map((pts, i) => (
            <polyline
              key={`c${i}`}
              points={pts}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="1"
              opacity={0.9}
            />
          ))}
          {svgData.violationPts.map((pt, i) => (
            <circle key={`v${i}`} cx={pt.x} cy={pt.y} r="2.2" fill="none" stroke="var(--destructive)" strokeWidth="1.2" />
          ))}
          {activeMove && (
            <g data-cam-toolhead-marker="true">
              <circle
                cx={activeMove.x}
                cy={activeMove.y}
                r="2.4"
                fill={activeMove.rapid ? 'var(--muted-foreground)' : 'var(--primary)'}
                fillOpacity={0.3}
                stroke={activeMove.rapid ? 'var(--muted-foreground)' : 'var(--primary)'}
                strokeWidth="1.1"
              />
              <circle cx={activeMove.x} cy={activeMove.y} r="0.8" fill="var(--foreground)" />
            </g>
          )}
        </svg>
        {svgData.moveCoords.length > 1 && (
          <div className="mt-1 flex items-center gap-2">
            <Slider
              min={0}
              max={svgData.moveCoords.length - 1}
              step={1}
              value={safeIdx}
              aria-label={t('cam25d.backplot.scrubAria')}
              data-cam-backplot-scrub="true"
              className="flex-1"
              onValueChange={v => setScrubIdx(v)}
            />
            {activeRaw && (
              <span className="mono text-[10px] text-muted-foreground tabular-nums whitespace-nowrap" data-cam-backplot-xyz="true">
                {activeRaw.to[0].toFixed(1)}, {activeRaw.to[1].toFixed(1)}, {activeRaw.to[2].toFixed(1)}
              </span>
            )}
          </div>
        )}
      </div>

      <MetricGrid>
        <MetricCard label={t('cam25d.backplot.moves')} value={String(backplot.moveCount)} />
        <MetricCard label={t('cam25d.backplot.gouges')} value={String(backplot.rapidGougeCount)} />
        <MetricCard label={t('cam25d.backplot.collisions')} value={String(backplot.fixtureCollisionCount)} />
        <MetricCard label={t('cam25d.backplot.cycleTime')} value={`${backplot.estimatedCycleTimeSec.toFixed(1)} s`} />
      </MetricGrid>

      {softJawPkg && (
        <div className="flex flex-col gap-1.5 rounded border border-border/60 bg-secondary/20 p-2" data-cam-soft-jaw="true">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-foreground">{t('cam25d.softJaw.title')}</span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-cam-soft-jaw-download="true"
              onClick={() => {
                const bytes = new TextEncoder().encode(softJawPkg.setupSheetHtml);
                downloadBytes(bytes, `${(programName || 'part').toLowerCase()}-soft-jaw-setup.html`, 'text/html');
              }}
            >
              {t('cam25d.softJaw.download')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
            <span>{t('cam25d.softJaw.depth', { mm: softJawPkg.setupSheet.pocketStepDepthMM.toFixed(1) })}</span>
            <span>{t('cam25d.softJaw.clamp', { n: softJawPkg.setupSheet.clampingForceN.toFixed(0) })}</span>
            <span>{t('cam25d.softJaw.reliefs', { count: softJawPkg.setupSheet.dogboneReliefs.length })}</span>
          </div>
        </div>
      )}
    </div>
  );
}
