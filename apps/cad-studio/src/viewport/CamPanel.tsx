import { useEffect, useMemo, useRef, useState } from 'react';
import type { CamLibraryToolKind, CamToolLibraryEntry } from '@barocss/cad-cae/cam';
import type { ToolShape } from '@barocss/cad-model/mfg';
import type { StockRow } from '@barocss/cad-model/doc';
import {
  CAM_OP_PARAM_LIMITS,
  CAM_STOCK_DIM_LIMITS,
  validateCamStockBlockDraft,
} from '../cam/camCutParamValidation';
import {
  CAM_PLAYBACK_SPEEDS,
  createCamPlaybackSnapshot,
  jumpCamPlayback,
  stepCamPlayback,
  tickCamPlayback,
  type CamPlaybackSpeed,
} from '../cam/camPlayback';
import {
  buildCamTelemetryScheduleFromPackage,
  evaluateCamTelemetryAtProgress,
} from '../cam/camPlaybackTelemetry';
import { CamPlaybackTelemetryBar } from './CamPlaybackTelemetryBar';
import { CamBoundedNumberInput } from '../ui/CamBoundedNumberInput';
import type { CamOptions } from './camDisplay';
import { camOmissionsOf, camStatusOmissionSuffix, formatCamRefusal } from './camOmissions';
import type { CamState } from './camPreview';
import {
  computeCamPlaybackReadout,
  formatCamCode,
  formatCamCoord,
  formatCamSignedDelta,
} from './camReadout';
import { CAM_TOOL_NOSE_RINGS, CAM_TOOL_SECTORS } from './camToolGeometry';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CAM_OPERATION_KINDS,
  addCamOperation,
  createCustomCamToolEntry,
  createDefaultCamOperations,
  evaluateCamPipelineAtProgress,
  findActiveOperationSegment,
  getCamOperationTools,
  moveCamOperation,
  nextFreeCamToolNumber,
  parseDefaultCamOperationName,
  removeCamOperation,
  resolveOperationJumpMoveIndex,
  runCamOperationPipeline,
  toggleCamOperation,
  updateCamOperation,
  upsertCustomCamTool,
  validateCustomCamToolDraft,
  type CamOperationConfig,
  type CamOperationKind,
  type CustomCamToolValidationCode,
} from '../ui/camOperationsModel';

const CUSTOM_TOOL_KINDS: readonly CamLibraryToolKind[] = [
  'flat-endmill',
  'ball-nose',
  'bull-nose',
  'drill',
  'chamfer',
  'v-bit',
];

const OP_KIND_COLOR: Readonly<Record<CamOperationKind, { dot: string; segment: string }>> = {
  roughing: { dot: 'bg-amber-400', segment: 'bg-amber-500/80 hover:bg-amber-400' },
  pocket: { dot: 'bg-sky-400', segment: 'bg-sky-500/80 hover:bg-sky-400' },
  contour: { dot: 'bg-violet-400', segment: 'bg-violet-500/80 hover:bg-violet-400' },
  drill: { dot: 'bg-rose-400', segment: 'bg-rose-500/80 hover:bg-rose-400' },
  finishing: { dot: 'bg-emerald-400', segment: 'bg-emerald-500/80 hover:bg-emerald-400' },
};
// G23 CNC (G-R3): the material-removal preview's controls. Session only: nothing here is saved; the program comes from
// the document's machining stock and geometry, so Save and Open give the same preview. NOT FOR PRODUCTION stays shown.

const KINDS: ToolShape['kind'][] = ['flat', 'ball', 'bull'];
const MAX_INLINE_OMISSIONS = 3;
const mm = (v: number, d = 3) => `${+v.toFixed(d)} mm`;

export interface CamStockControls {
  readonly rows: readonly StockRow[];
  readonly allowance?: number;
  readonly partSize: readonly [number, number, number] | null;
  onAutoSet(paddingMm?: number): void;
  onSetBlock(size: [number, number, number], allowanceMm?: number): void;
  onClear(): void;
}

/** Humanizes raw kernel CAM refusal codes (e.g. STOCK_NONE_LOADED / set_stock, CAM_BURIED) for UI display. */
export function humanizeCamStatusMessage(raw: string | undefined, t: StudioTranslateFn): string | undefined {
  if (!raw) return raw;
  const trimmed = raw.trim();
  if (/^No solid to preview\.?$/i.test(trimmed)) {
    return t('cam.error.noSolid');
  }
  if (/The CNC preview supports the root part\. Placed assemblies are not supported\./i.test(trimmed)) {
    return t('cam.error.rootPartOnly');
  }
  if (/^The CNC preview is available in Model view\.?$/i.test(trimmed)) {
    return t('cam.error.modelViewOnly');
  }
  if (/^Hide reference parts and keep-outs to preview CNC removal/i.test(trimmed)) {
    return t('cam.error.hideReferenceParts');
  }
  if (/^Finish the current edit to preview CNC removal\.?$/i.test(trimmed)) {
    return t('cam.error.finishEdit');
  }
  if (/^Close Section view to preview CNC removal\.?$/i.test(trimmed)) {
    return t('cam.error.closeSection');
  }
  if (/^Close the current analysis or direct-geometry display to preview CNC removal\.?$/i.test(trimmed)) {
    return t('cam.error.closeAnalysis');
  }
  if (/^Pending\s*·\s*waiting for current geometry\.?$/i.test(trimmed)) {
    return t('cam.pending');
  }
  if (/^No machinable CNC features found for this part\.?$/i.test(trimmed)) {
    return t('cam.error.noMachinableFeatures');
  }
  const bothOmitted = /^No CNC moves:\s*(\d+)\s+features?\s+refused\s+and\s+(\d+)\s+operations?\s+skipped\b/i.exec(trimmed);
  if (bothOmitted) {
    return t('cam.error.noMovesRefusedAndSkipped', { refused: bothOmitted[1]!, skipped: bothOmitted[2]! });
  }
  const refusedOnly = /^No CNC moves:\s*(\d+)\s+features?\s+refused\b/i.exec(trimmed);
  if (refusedOnly) {
    return t('cam.error.noMovesRefused', { refused: refusedOnly[1]! });
  }
  const skippedOnly = /^No CNC moves:\s*(\d+)\s+operations?\s+skipped\b/i.exec(trimmed);
  if (skippedOnly) {
    return t('cam.error.noMovesSkipped', { skipped: skippedOnly[1]! });
  }
  if (/STOCK_NONE_LOADED|\bset_stock\b/i.test(raw)) {
    return t('cam.error.noStock');
  }
  if (/CAM_BURIED|\bsealed void\b/i.test(raw)) {
    return t('cam.warn.buriedGeneric');
  }
  return raw;
}

/** Returns true when CNC material-removal playback must be blocked (e.g. missing stock or worker refusal, #1072). */
export function isCamPlaybackBlocked(state: CamState, reason?: string): boolean {
  const count = state.count ?? 0;
  const pkg = reason ? undefined : state.package;
  const hasValidStock = Boolean(pkg && !('refused' in pkg.stock));
  return count <= 0 || Boolean(reason) || Boolean(state.error) || !hasValidStock;
}

export function CamPanel({
  options,
  onOptions,
  state,
  reason,
  stock,
  operations: controlledOperations,
  onOperationsChange,
  customTools: controlledCustomTools,
  onCustomToolsChange,
  onSaveCustomToolAndAssign,
  detectedHoleDiametersMm,
  hasGeneratedGcode = false,
  hideProductionNote = false,
  cpuRenderer = false,
}: {
  options: CamOptions;
  onOptions(patch: Partial<CamOptions>): void;
  state: CamState;
  reason?: string;
  stock?: CamStockControls;
  operations?: readonly CamOperationConfig[];
  onOperationsChange?(next: CamOperationConfig[]): void;
  customTools?: readonly CamToolLibraryEntry[];
  onCustomToolsChange?(next: CamToolLibraryEntry[]): void;
  /** Atomic commit saving a new custom tool and assigning it to an operation in one doc update (#1740). */
  onSaveCustomToolAndAssign?(nextTools: CamToolLibraryEntry[], nextOps: CamOperationConfig[]): void;
  /** Detected cylindrical hole diameters (mm) from active doc for drill-overcut warnings (#1740). */
  detectedHoleDiametersMm?: readonly number[];
  /** True when the embedded 2.5D G-code panel has generated G-code lines (#1734). */
  hasGeneratedGcode?: boolean;
  /** Hide the standalone production warning chip when the host panel already renders a consolidated banner. */
  hideProductionNote?: boolean;
  /** True when Studio is running under CPU/WebGL2 fallback so CNC shading limits are stated upfront (#1965). */
  cpuRenderer?: boolean;
}) {
  const t = useStudioT();
  const pkg = reason ? undefined : state.package, d = reason ? null : state.display, count = state.count ?? 0, setups = pkg?.setups ?? [];
  const hasValidStock = Boolean(pkg && !('refused' in pkg.stock));
  const stockRefusalRaw = !reason && pkg && 'refused' in pkg.stock
    ? `${pkg.stock.refused.code}: ${pkg.stock.refused.message}`
    : undefined;
  const playbackBlocked = isCamPlaybackBlocked(state, reason);
  const activeSetup = d?.setup ?? (setups.length > 0 ? setups[Math.min(options.setup, setups.length - 1)] : undefined);
  const omissions = camOmissionsOf(pkg, activeSetup);
  const statusSuffix = camStatusOmissionSuffix(omissions, activeSetup?.setup);
  const move = d && d.setup.moves[Math.min(Math.floor(d.progress), d.setup.moves.length - 1)];
  const tool = options.tool;
  const setTool = (patch: Partial<NonNullable<CamOptions['tool']>> | null) => {
    onOptions({ tool: patch ? { ...(tool ?? {}), ...patch } : undefined });
  };
  const statusMessage = humanizeCamStatusMessage(reason ?? state.error ?? stockRefusalRaw, t);
  const firstBlock = stock?.rows.find((row): row is Extract<StockRow, { kind: 'block' }> => row.kind === 'block');
  const defaultBlock: [number, number, number] = firstBlock
    ? [...firstBlock.size]
    : stock?.partSize
      ? [Math.ceil(stock.partSize[0] + 10), Math.ceil(stock.partSize[1] + 10), Math.ceil(stock.partSize[2] + 6)]
      : [80, 48, 16];
  const [blockDimDrafts, setBlockDimDrafts] = useState<[string, string, string]>(() => [
    String(defaultBlock[0]),
    String(defaultBlock[1]),
    String(defaultBlock[2]),
  ]);
  const stockValidation = useMemo(
    () => validateCamStockBlockDraft(blockDimDrafts),
    [blockDimDrafts],
  );
  const blockDims: [number, number, number] = stockValidation.parsed ?? defaultBlock;
  const [localOperations, setLocalOperations] = useState<CamOperationConfig[]>(() => createDefaultCamOperations());
  const [localCustomTools, setLocalCustomTools] = useState<CamToolLibraryEntry[]>([]);
  const operations = controlledOperations ?? localOperations;
  const customTools = controlledCustomTools ?? localCustomTools;
  const commitOperations = (updater: CamOperationConfig[] | ((prev: readonly CamOperationConfig[]) => CamOperationConfig[])) => {
    const next = typeof updater === 'function' ? updater(operations) : updater;
    if (onOperationsChange) {
      onOperationsChange(next);
    } else {
      setLocalOperations(next);
    }
  };
  const commitCustomTools = (next: CamToolLibraryEntry[]) => {
    if (onCustomToolsChange) {
      onCustomToolsChange(next);
    } else {
      setLocalCustomTools(next);
    }
  };
  const [newOpKind, setNewOpKind] = useState<CamOperationKind>('pocket');
  const [selectedOpId, setSelectedOpId] = useState<string | null>('op-1');
  const [toolEditorOpen, setToolEditorOpen] = useState(false);
  const [toolDraftName, setToolDraftName] = useState('Ø8 Custom Endmill');
  const [toolDraftNumber, setToolDraftNumber] = useState(5);
  const [toolDraftKind, setToolDraftKind] = useState<CamLibraryToolKind>('flat-endmill');
  const [toolDraftDiaText, setToolDraftDiaText] = useState('8');
  const [toolDraftFlutesText, setToolDraftFlutesText] = useState('3');
  const [toolDraftFluteLenText, setToolDraftFluteLenText] = useState('24');
  const [toolDraftOverhangText, setToolDraftOverhangText] = useState('42');
  const [toolDraftShankDiaText, setToolDraftShankDiaText] = useState('8');
  const [toolDraftHolderDiaText, setToolDraftHolderDiaText] = useState('32');
  const [toolDraftHolderLenText, setToolDraftHolderLenText] = useState('45');
  const [toolDraftError, setToolDraftError] = useState<string | null>(null);
  const [toolDraftNumberText, setToolDraftNumberText] = useState('5');
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<CamPlaybackSpeed>(1);
  const [loop, setLoop] = useState(false);
  const progressRef = useRef(options.progress);
  progressRef.current = options.progress;
  const onOptionsRef = useRef(onOptions);
  onOptionsRef.current = onOptions;
  const playingRef = useRef(false);
  const rafIdRef = useRef(0);

  const stopPlayback = () => {
    playingRef.current = false;
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = 0;
    }
    setPlaying(false);
  };

  useEffect(() => {
    stopPlayback();
  }, [options.setup, count, reason, playbackBlocked]);

  useEffect(() => {
    if (!playing || playbackBlocked) {
      playingRef.current = false;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      return;
    }
    playingRef.current = true;
    let lastTs = 0;
    const frame = (ts: number) => {
      if (!playingRef.current) return;
      const dtMs = lastTs === 0 ? 16.67 : Math.min(100, Math.max(0, ts - lastTs));
      lastTs = ts;
      const next = tickCamPlayback(
        { totalMoves: count, currentIndex: progressRef.current, playing: true, speed, loop },
        dtMs,
      );
      if (!playingRef.current) return;
      progressRef.current = next.currentIndex;
      onOptionsRef.current({ progress: next.currentIndex });
      if (!next.playing) {
        playingRef.current = false;
        rafIdRef.current = 0;
        setPlaying(false);
        return;
      }
      rafIdRef.current = requestAnimationFrame(frame);
    };
    rafIdRef.current = requestAnimationFrame(frame);
    return () => {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, [playing, count, playbackBlocked, speed, loop]);

  const playbackState = { totalMoves: count, currentIndex: options.progress, playing: playing && !playbackBlocked, speed, loop };
  const playbackSnapshot = createCamPlaybackSnapshot(playbackState);
  const pkgForReadout = !d && pkg && activeSetup && pkg.setups[0] !== activeSetup
    ? { ...pkg, setups: [activeSetup] }
    : pkg;
  const readout = computeCamPlaybackReadout(pkgForReadout, d, d ? undefined : options.progress);
  const telemetrySchedule = useMemo(
    () => buildCamTelemetryScheduleFromPackage(pkg, activeSetup, tool?.diameter ? { toolDiameterMM: tool.diameter } : undefined),
    [pkg, activeSetup, tool?.diameter],
  );
  const telemetryProgress01 = count > 0
    ? Math.max(0, Math.min(1, (d ? d.progress : options.progress) / count))
    : 0;
  const rawTelemetry = telemetrySchedule
    ? evaluateCamTelemetryAtProgress(telemetrySchedule, telemetryProgress01)
    : null;
  const libraryTools = useMemo(() => getCamOperationTools(customTools), [customTools]);
  const opPipeline = useMemo(
    () =>
      runCamOperationPipeline(
        operations,
        {
          widthMm: blockDims[0],
          lengthMm: blockDims[1],
          heightMm: blockDims[2],
        },
        customTools,
      ),
    [operations, blockDims[0], blockDims[1], blockDims[2], customTools],
  );
  const pipelineMetrics = useMemo(
    () => evaluateCamPipelineAtProgress(opPipeline, telemetryProgress01),
    [opPipeline, telemetryProgress01],
  );
  const removedVolume = opPipeline.enabledCount > 0
    ? (telemetryProgress01 >= 0.999 ? opPipeline.totalRemovedVolumeMm3 : pipelineMetrics.removedVolumeMm3)
    : (d?.removal.removedVolume ?? 0);
  const cutPct = opPipeline.enabledCount > 0
    ? (telemetryProgress01 >= 0.999 && opPipeline.initialStockVolumeMm3 > 0
        ? Math.min(100, Math.max(0, (opPipeline.totalRemovedVolumeMm3 / opPipeline.initialStockVolumeMm3) * 100))
        : pipelineMetrics.cutPct)
    : ((d?.removal.totalStockVolume ?? 0) > 0
      ? Math.min(100, Math.max(0, ((d?.removal.removedVolume ?? 0) / (d?.removal.totalStockVolume ?? 1)) * 100))
      : 0);
  const stockGeometryStale = Boolean(
    firstBlock && stock?.partSize && (
      firstBlock.size[0] + 0.5 < stock.partSize[0]
      || firstBlock.size[1] + 0.5 < stock.partSize[1]
      || firstBlock.size[2] + 0.5 < stock.partSize[2]
    ),
  );
  const drillOvercutWarning = useMemo(() => {
    const holes = (detectedHoleDiametersMm ?? []).filter(dia => Number.isFinite(dia) && dia > 0);
    if (holes.length === 0) return null;
    for (const entry of opPipeline.operations) {
      if (!entry.op.enabled || entry.op.kind !== 'drill') continue;
      const toolDia = entry.tool?.diameterMM ?? 0;
      if (toolDia <= 0) continue;
      const tooSmall = holes.filter(dia => toolDia > dia + 0.05);
      if (tooSmall.length > 0) {
        return {
          toolDia,
          count: tooSmall.length,
          minHole: Math.min(...tooSmall),
        };
      }
    }
    return null;
  }, [detectedHoleDiametersMm, opPipeline.operations]);
  const remainingPct = Math.max(0, 100 - cutPct);
  const telemetry = useMemo(() => {
    if (!rawTelemetry) return null;
    if (opPipeline.enabledCount === 0) return rawTelemetry;
    return {
      ...rawTelemetry,
      elapsedTimeS: pipelineMetrics.elapsedTimeS,
      remainingTimeS: pipelineMetrics.remainingTimeS,
      totalEstimatedTimeS: pipelineMetrics.totalEstimatedTimeS,
    };
  }, [rawTelemetry, opPipeline.enabledCount, pipelineMetrics]);
  const displayOpName = (op: Pick<CamOperationConfig, 'kind' | 'name'>): string => {
    const parsed = parseDefaultCamOperationName(op);
    if (!parsed.isDefault) return op.name;
    return `${t(`cam.ops.kind.${op.kind}`)}${parsed.suffix}`;
  };
  const activeOpSegment = useMemo(
    () => findActiveOperationSegment(opPipeline.segments, telemetryProgress01),
    [opPipeline.segments, telemetryProgress01],
  );
  const inspectedOpEval = useMemo(() => {
    if (selectedOpId) {
      const bySel = opPipeline.operations.find((entry) => entry.op.id === selectedOpId);
      if (bySel) return bySel;
    }
    if (activeOpSegment) {
      const bySeg = opPipeline.operations.find((entry) => entry.op.id === activeOpSegment.opId);
      if (bySeg) return bySeg;
    }
    return opPipeline.operations[0] ?? null;
  }, [opPipeline.operations, selectedOpId, activeOpSegment]);

  const jumpToOperation = (opId: string) => {
    setSelectedOpId(opId);
    const seg = opPipeline.segments.find((s) => s.opId === opId);
    if (!seg || playbackBlocked) return;
    stopPlayback();
    const targetMove = resolveOperationJumpMoveIndex(seg, count);
    progressRef.current = targetMove;
    onOptions({ progress: targetMove });
  };
  const hCode = readout ? formatCamCode('H', readout.machine.lengthOffsetNumber) : null;
  const dCode = readout ? formatCamCode('D', readout.machine.diameterOffsetNumber) : null;
  const offsetLabel = hCode && dCode ? `${hCode} / ${dCode}` : (hCode ?? dCode);
  const toolCode = readout ? formatCamCode('T', readout.machine.toolNumber) : null;

  useEffect(() => {
    if (firstBlock) setBlockDimDrafts([String(firstBlock.size[0]), String(firstBlock.size[1]), String(firstBlock.size[2])]);
    else if (stock?.partSize) {
      setBlockDimDrafts([
        String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[0] + 10))),
        String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[1] + 10))),
        String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[2] + 6))),
      ]);
    }
  }, [firstBlock?.size[0], firstBlock?.size[1], firstBlock?.size[2], stock?.partSize?.[0], stock?.partSize?.[1], stock?.partSize?.[2]]);

  const validHoles = (detectedHoleDiametersMm ?? []).filter(dia => Number.isFinite(dia) && dia > 0);
  const minHoleDia = validHoles.length > 0 ? Math.min(...validHoles) : null;
  const partDimsLabel = stock?.partSize
    ? `${Math.round(stock.partSize[0] * 10) / 10} × ${Math.round(stock.partSize[1] * 10) / 10} × ${Math.round(stock.partSize[2] * 10) / 10}`
    : null;

  return <div className="flex flex-col gap-2.5 break-keep" aria-label={t('cam.aria.preview')} data-cam-preview-panel="true">
    {/* (G12d / #63: state the production limit and material legend once; keep metrics, path colors, omissions, and additional limits in Details.) */}
    {!hideProductionNote && <div role="note" className="flex flex-col items-start gap-1 text-[11.5px] leading-snug"><span className="nfp-chip">{t('cam.notForProduction')}</span><span className="text-muted-foreground">{t(hasGeneratedGcode ? 'cam.displayEstimateWithGcode' : 'cam.displayEstimate')}</span></div>}
    {cpuRenderer && (
      <div
        role="status"
        data-cam-cpu-renderer-notice="true"
        className="rounded border border-border/70 bg-muted/40 px-2 py-1.5 text-[11.5px] leading-snug text-muted-foreground"
      >
        {t('cam.cpuRendererNotice')}
      </div>
    )}
    {partDimsLabel && (
      <div
        data-cam-dfm-summary="true"
        className="flex flex-col gap-0.5 rounded border border-border/60 bg-background/50 px-2 py-1.5 text-[11.5px] leading-snug"
      >
        <span className="font-semibold text-foreground">{t('cam.dfmSummaryTitle')}</span>
        <span className="font-mono text-[11px] text-muted-foreground">
          {t('cam.dfmSummaryMetrics', {
            dims: partDimsLabel,
            holes: validHoles.length,
            minTool: minHoleDia !== null ? `Ø${(Math.round(minHoleDia * 10) / 10)} mm` : t('cam.dfmNoHoles'),
          })}
        </span>
      </div>
    )}
    {stockGeometryStale && (
      <div role="status" data-cam-stale-geometry="true" className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-foreground">
        <span>{t('cam.staleGeometryBanner')}</span>
        {stock?.partSize && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-cam-refresh-stale-stock="true"
            onClick={() => {
              if (!stock.partSize) return;
              setBlockDimDrafts([
                String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[0] + 10))),
                String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[1] + 10))),
                String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[2] + 6))),
              ]);
              stock.onAutoSet(5);
            }}
          >
            {t('cam.staleRefreshStockBtn')}
          </Button>
        )}
      </div>
    )}
    {drillOvercutWarning && (
      <div role="alert" data-cam-drill-overcut-warning="true" className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground">
        {t('cam.ops.skipDrillWarning', {
          toolDia: drillOvercutWarning.toolDia,
          count: drillOvercutWarning.count,
          minHole: drillOvercutWarning.minHole,
        })}
      </div>
    )}
    <div role="status" className="text-[12px] leading-snug" data-cam-status-stage={statusMessage ? 'blocked' : state.stage}>{statusMessage ?? (state.stage !== 'ready' || !d ? t('cam.pending') : t('cam.status.moveProgress', { current: Math.min(count, Math.floor(d.progress) + 1), total: count, kind: move?.kind && ['rapid', 'cut', 'arc', 'plunge', 'retract', 'dwell'].includes(move.kind) ? t(`cam.readout.kind.${move.kind}` as Parameters<typeof t>[0]) : (move?.kind ?? ''), suffix: statusSuffix }))}</div>
    {stock && (
      <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5" data-cam-stock-card="true">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px] font-semibold">
          <span className="shrink-0 whitespace-nowrap">{t('cam.stock.title')}</span>
          {firstBlock && (
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-normal text-muted-foreground">
              {firstBlock.size[0]} × {firstBlock.size[1]} × {firstBlock.size[2]} mm
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={firstBlock ? 'outline' : 'default'}
            size="xs"
            className="min-w-0 flex-1"
            data-cam-auto-stock="true"
            disabled={!stock.partSize}
            onClick={() => {
              if (stock.partSize) {
                setBlockDimDrafts([
                  String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[0] + 10))),
                  String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[1] + 10))),
                  String(Math.min(CAM_STOCK_DIM_LIMITS.maxMm, Math.ceil(stock.partSize[2] + 6))),
                ]);
              }
              stock.onAutoSet(5);
            }}
          >
            {t('cam.stock.autoSet')}
          </Button>
          {firstBlock && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-cam-clear-stock="true"
              onClick={() => stock.onClear()}
            >
              {t('cam.stock.clear')}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          {(['X', 'Y', 'Z'] as const).map((axis, idx) => {
            const invalid = stockValidation.invalidAxes.includes(axis);
            return (
              <label key={axis} className="flex flex-col gap-0.5 text-muted-foreground">
                <span>{axis} (mm)</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('cam.aria.stockAxis', { axis })}
                  aria-invalid={invalid || undefined}
                  className={`h-7 w-full px-1.5 font-mono text-[12px] ${invalid ? 'border-destructive' : ''}`}
                  value={blockDimDrafts[idx]}
                  onFocus={e => e.currentTarget.select()}
                  onKeyDown={e => e.stopPropagation()}
                  onChange={e => {
                    const nextRaw = e.target.value;
                    setBlockDimDrafts(prev => {
                      const next: [string, string, string] = [...prev];
                      next[idx] = nextRaw;
                      return next;
                    });
                  }}
                />
              </label>
            );
          })}
        </div>
        {!stockValidation.valid && (
          <p
            role="alert"
            data-cam-stock-error="true"
            className="m-0 rounded border border-destructive/50 bg-destructive/10 px-2 py-1 text-[11px] leading-snug text-destructive"
          >
            {t('cam.stock.invalidRange', {
              axes: stockValidation.invalidAxes.join(', '),
              min: CAM_STOCK_DIM_LIMITS.minMm,
              max: CAM_STOCK_DIM_LIMITS.maxMm,
            })}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-cam-apply-stock="true"
          disabled={!stock.partSize || !stockValidation.valid || !stockValidation.parsed}
          onClick={() => {
            if (!stockValidation.parsed) return;
            stock.onSetBlock(stockValidation.parsed, stock.allowance ?? 2);
          }}
        >
          {t('cam.stock.applyBlock')}
        </Button>
      </div>
    )}
    {omissions.hasActiveOmissions && <div className="cam-omissions" role="alert" data-cam-omissions>
      {omissions.activeRefusals.length > 0 && <>
        <div className="cam-omissions-title">
          {omissions.activeRefusals.length} operation{omissions.activeRefusals.length === 1 ? '' : 's'}{' '}
          {activeSetup ? `skipped in ${activeSetup.setup}` : 'refused'}
        </div>
        <ul className="cam-omissions-list">
          {omissions.activeRefusals.slice(0, MAX_INLINE_OMISSIONS).map((r, i) => (
            <li key={`${r.setup}:${r.feature}:${r.code}:${i}`}>{formatCamRefusal(r)}</li>
          ))}
        </ul>
        {omissions.activeRefusals.length > MAX_INLINE_OMISSIONS && (
          <div className="cam-omissions-more">+{omissions.activeRefusals.length - MAX_INLINE_OMISSIONS} more in Details</div>
        )}
      </>}
      {omissions.skipped.length > 0 && <>
        <div className="cam-omissions-title">
          {omissions.skipped.length} feature{omissions.skipped.length === 1 ? '' : 's'} not machined
        </div>
        <ul className="cam-omissions-list">
          {omissions.skipped.slice(0, MAX_INLINE_OMISSIONS).map((s, i) => (
            <li key={`${s.feature}:${i}`}>{s.feature}: {s.why}</li>
          ))}
        </ul>
        {omissions.skipped.length > MAX_INLINE_OMISSIONS && (
          <div className="cam-omissions-more">+{omissions.skipped.length - MAX_INLINE_OMISSIONS} more in Details</div>
        )}
      </>}
    </div>}
    {setups.length > 0 && <label className="flex items-center gap-2">{t('cam.setup')} <Select value={String(Math.min(options.setup, setups.length - 1))} onValueChange={v => onOptions({ setup: Number(v), progress: 0 })}>
      <SelectTrigger className="min-w-0 flex-1" aria-label={t('cam.aria.setup')}><SelectValue /></SelectTrigger>
      <SelectContent>
        {setups.map((s, i) => <SelectItem key={s.setup} value={String(i)}>{t('mfg.cam.setupMoves', { setup: s.setup, count: s.moves.length })}</SelectItem>)}
      </SelectContent>
    </Select></label>}
    <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5" data-cam-operations-list="true">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-foreground">{t('cam.ops.title')}</span>
        <Badge variant="secondary" className="font-mono text-[10px]" data-cam-ops-summary="true">
          {t('cam.ops.summaryBadge', {
            enabled: opPipeline.enabledCount,
            total: operations.length,
            time: opPipeline.totalEstimatedTimeS.toFixed(0),
          })}
        </Badge>
      </div>
      <div className="flex items-center gap-1.5">
        <Select value={newOpKind} onValueChange={(val) => setNewOpKind(val as CamOperationKind)}>
          <SelectTrigger
            size="sm"
            aria-label={t('cam.ops.addKindAria')}
            className="h-7 flex-1 text-[11px]"
            data-cam-op-add-kind="true"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CAM_OPERATION_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind} className="text-[11px]">
                {t(`cam.ops.kind.${kind}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-cam-op-add-btn="true"
          onClick={() => {
            const next = addCamOperation(operations, newOpKind);
            commitOperations(next);
            const added = next[next.length - 1];
            if (added) setSelectedOpId(added.id);
          }}
        >
          + {t('cam.ops.addButton')}
        </Button>
      </div>
      {opPipeline.throughCutViolations.length > 0 && (
        <div
          role="alert"
          data-cam-through-cut-warning="true"
          className="flex flex-col gap-0.5 rounded border border-destructive/50 bg-destructive/10 px-2 py-1.5 text-[10.5px] leading-snug text-destructive"
        >
          {opPipeline.throughCutViolations.map((v) => {
            const matched = operations.find((o) => o.id === v.opId);
            return (
              <span key={v.opId}>
                {t('cam.limit.throughCutWarning', {
                  op: matched ? displayOpName(matched) : v.opName,
                  depth: v.depthMm.toFixed(1),
                  stock: v.stockHeightMm.toFixed(1),
                  excess: v.excessMm.toFixed(1),
                })}
              </span>
            );
          })}
        </div>
      )}
      {opPipeline.operations.length === 0 ? (
        <div className="rounded border border-dashed border-border/60 px-2 py-2 text-[11px] text-muted-foreground">
          {t('cam.ops.empty')}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {opPipeline.operations.map((entry, idx) => {
            const isSelected = inspectedOpEval?.op.id === entry.op.id;
            const isActiveAtPlayhead = activeOpSegment?.opId === entry.op.id;
            const color = OP_KIND_COLOR[entry.op.kind];
            const opLabel = displayOpName(entry.op);
            const hasDepthViolation = entry.op.enabled && entry.op.depthMm > blockDims[2] + 1e-6;
            return (
              <div
                key={entry.op.id}
                data-cam-op-row={entry.op.id}
                data-cam-op-kind={entry.op.kind}
                data-cam-op-enabled={entry.op.enabled ? 'true' : 'false'}
                className={`flex flex-col gap-1.5 rounded border px-1.5 py-1 text-[11px] transition-colors ${
                  hasDepthViolation
                    ? 'border-destructive/70 bg-destructive/10'
                    : isSelected
                      ? 'border-primary/70 bg-primary/10'
                      : isActiveAtPlayhead
                        ? 'border-border bg-background/80'
                        : 'border-border/50 bg-background/40'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1">
                  <Checkbox
                    checked={entry.op.enabled}
                    aria-label={t('cam.ops.toggleAria', { name: opLabel })}
                    data-cam-op-toggle={entry.op.id}
                    onCheckedChange={() => commitOperations((prev) => toggleCamOperation(prev, entry.op.id))}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-6 min-w-[72px] flex-1 justify-start gap-1.5 px-1 text-left text-[11px] font-medium"
                    data-cam-op-select={entry.op.id}
                    onClick={() => jumpToOperation(entry.op.id)}
                  >
                    <span className={`size-2 shrink-0 rounded-full ${color.dot} ${entry.op.enabled ? '' : 'opacity-35'}`} aria-hidden="true" />
                    <span className={entry.op.enabled ? 'whitespace-nowrap text-foreground' : 'whitespace-nowrap text-muted-foreground line-through'}>
                      {opLabel}
                    </span>
                  </Button>
                  <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    <span className="mr-1 font-mono text-[10px] text-muted-foreground">
                      {entry.op.enabled
                        ? `−${entry.removedVolumeMm3.toFixed(0)} mm³`
                        : t('cam.ops.disabled')}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-5 w-5 px-0 text-[10px]"
                      aria-label={t('cam.ops.moveUpAria', { name: opLabel })}
                      disabled={idx === 0}
                      data-cam-op-up={entry.op.id}
                      onClick={() => commitOperations((prev) => moveCamOperation(prev, entry.op.id, 'up'))}
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-5 w-5 px-0 text-[10px]"
                      aria-label={t('cam.ops.moveDownAria', { name: opLabel })}
                      disabled={idx === opPipeline.operations.length - 1}
                      data-cam-op-down={entry.op.id}
                      onClick={() => commitOperations((prev) => moveCamOperation(prev, entry.op.id, 'down'))}
                    >
                      ↓
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-5 w-5 px-0 text-[10px] text-muted-foreground hover:text-destructive"
                      aria-label={t('cam.ops.deleteAria', { name: opLabel })}
                      data-cam-op-delete={entry.op.id}
                      onClick={() => commitOperations((prev) => removeCamOperation(prev, entry.op.id))}
                    >
                      ×
                    </Button>
                  </div>
                </div>
                {isSelected && (
                  <div className="flex flex-col gap-1.5 border-t border-border/50 pt-1.5" data-cam-op-editor={entry.op.id}>
                    {(() => {
                      const activeLibTool = libraryTools.find((lt) => lt.id === entry.op.toolId);
                      const activeToolTitle = activeLibTool
                        ? `T${activeLibTool.number} · ${activeLibTool.name}`
                        : undefined;
                      return (
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] text-muted-foreground">{t('cam.ops.toolLabel')}</span>
                          <Select
                            value={entry.op.toolId}
                            onValueChange={(toolId) =>
                              commitOperations((prev) => updateCamOperation(prev, entry.op.id, { toolId }, customTools))
                            }
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={t('cam.ops.toolAria', { name: opLabel })}
                              title={activeToolTitle}
                              className="h-7 w-full min-w-0 text-[11px]"
                              data-cam-op-tool-select={entry.op.id}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {libraryTools.map((libTool) => (
                                <SelectItem key={libTool.id} value={libTool.id} className="text-[11px]">
                                  T{libTool.number} · {libTool.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      );
                    })()}
                    <div className="flex items-center justify-end">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="h-5 px-1.5 text-[10.5px] font-medium text-[var(--studio-accent-text)] hover:text-foreground"
                        data-cam-custom-tool-toggle="true"
                        onClick={() => {
                          setToolEditorOpen((v) => {
                            const next = !v;
                            if (next) {
                              const freeNum = nextFreeCamToolNumber(libraryTools);
                              setToolDraftNumber(freeNum);
                              setToolDraftNumberText(String(freeNum));
                              setToolDraftError(null);
                            }
                            return next;
                          });
                        }}
                      >
                        {toolEditorOpen ? t('cam.tools.closeToggle') : t('cam.tools.addToggle')}
                      </Button>
                    </div>
                    {toolEditorOpen && (
                      <div
                        className="flex flex-col gap-1.5 rounded border border-border/60 bg-background/70 p-1.5"
                        data-cam-custom-tool-editor="true"
                      >
                        <div className="grid grid-cols-3 gap-1">
                          <label className="col-span-2 flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.name')}</span>
                            <Input
                              type="text"
                              value={toolDraftName}
                              onChange={(e) => setToolDraftName(e.target.value)}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 text-[10.5px]"
                              data-cam-tool-draft-name="true"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.number')}</span>
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={toolDraftNumberText}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setToolDraftNumberText(raw);
                                setToolDraftError(null);
                                const n = Number(raw);
                                if (Number.isFinite(n)) setToolDraftNumber(Math.round(n));
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-number="true"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.kind')}</span>
                            <Select
                              value={toolDraftKind}
                              onValueChange={(v) => setToolDraftKind(v as CamLibraryToolKind)}
                            >
                              <SelectTrigger
                                aria-label={t('cam.tools.kind')}
                                size="sm"
                                className="h-6 text-[10px]"
                                data-cam-tool-draft-kind="true"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {CUSTOM_TOOL_KINDS.map((k) => (
                                  <SelectItem key={k} value={k}>
                                    {t(`cam.tools.kind.${k}`)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.diameter')}</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={toolDraftDiaText}
                              onChange={(e) => {
                                setToolDraftDiaText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-dia="true"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.flutes')}</span>
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={toolDraftFlutesText}
                              onChange={(e) => {
                                setToolDraftFlutesText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-flutes="true"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.fluteLength')}</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={toolDraftFluteLenText}
                              onChange={(e) => {
                                setToolDraftFluteLenText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-flute-len="true"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.overhang')}</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={toolDraftOverhangText}
                              onChange={(e) => {
                                setToolDraftOverhangText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-overhang="true"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.shankDia')}</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={toolDraftShankDiaText}
                              onChange={(e) => {
                                setToolDraftShankDiaText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-shank="true"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.holderDia')}</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={toolDraftHolderDiaText}
                              onChange={(e) => {
                                setToolDraftHolderDiaText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-holder-dia="true"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                            <span>{t('cam.tools.holderLen')}</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={toolDraftHolderLenText}
                              onChange={(e) => {
                                setToolDraftHolderLenText(e.target.value);
                                setToolDraftError(null);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                              className="h-6 px-1.5 font-mono text-[10.5px]"
                              data-cam-tool-draft-holder-len="true"
                            />
                          </label>
                        </div>
                        {toolDraftError && (
                          <div role="alert" data-cam-tool-draft-error="true" className="rounded border border-destructive/40 bg-destructive/10 px-1.5 py-1 text-[10.5px] leading-snug text-destructive">
                            {toolDraftError}
                          </div>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          className="w-full text-[10.5px]"
                          data-cam-tool-draft-save="true"
                          onClick={() => {
                            const draft = {
                              name: toolDraftName,
                              number: Number(toolDraftNumberText.trim()),
                              kind: toolDraftKind,
                              diameterMM: Number(toolDraftDiaText.trim()),
                              flutes: Number(toolDraftFlutesText.trim()),
                              fluteLengthMM: Number(toolDraftFluteLenText.trim()),
                              overhangMM: Number(toolDraftOverhangText.trim()),
                              shankDiameterMM: Number(toolDraftShankDiaText.trim()),
                              holderOuterDiameterMM: toolDraftHolderDiaText.trim() === '' ? undefined : Number(toolDraftHolderDiaText.trim()),
                              holderLengthMM: toolDraftHolderLenText.trim() === '' ? undefined : Number(toolDraftHolderLenText.trim()),
                            };
                            const validation = validateCustomCamToolDraft(draft, libraryTools);
                            if (!validation.ok) {
                              const errorKeyMap: Record<CustomCamToolValidationCode, string> = {
                                number_range: 'cam.tools.err.numberRange',
                                number_duplicate: 'cam.tools.err.numberDuplicate',
                                diameter_range: 'cam.tools.err.diameterRange',
                                flutes_range: 'cam.tools.err.flutesRange',
                                flute_len_range: 'cam.tools.err.fluteLenRange',
                                overhang_range: 'cam.tools.err.overhangRange',
                                flute_gt_overhang: 'cam.tools.err.fluteGtOverhang',
                                shank_range: 'cam.tools.err.shankRange',
                                holder_lt_shank: 'cam.tools.err.holderLtShank',
                                holder_len_range: 'cam.tools.err.holderLenRange',
                              };
                              const code = validation.code!;
                              setToolDraftError(t(errorKeyMap[code] as Parameters<typeof t>[0], {
                                num: Number.isFinite(draft.number) ? draft.number : toolDraftNumber,
                                suggested: validation.suggestedNumber ?? nextFreeCamToolNumber(libraryTools),
                              }));
                              return;
                            }
                            const created = createCustomCamToolEntry(draft, libraryTools);
                            const nextTools = upsertCustomCamTool(customTools, created);
                            const nextOps = updateCamOperation(operations, entry.op.id, { toolId: created.id }, nextTools);
                            if (onSaveCustomToolAndAssign) {
                              onSaveCustomToolAndAssign(nextTools, nextOps);
                            } else {
                              commitCustomTools(nextTools);
                              commitOperations(nextOps);
                            }
                            const nextNum = nextFreeCamToolNumber([...libraryTools, created]);
                            setToolDraftNumber(nextNum);
                            setToolDraftNumberText(String(nextNum));
                            setToolDraftError(null);
                            setToolEditorOpen(false);
                          }}
                        >
                          {t('cam.tools.saveBtn')}
                        </Button>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-1">
                      <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                        <span>{t('cam.ops.depthLabel')}</span>
                        <CamBoundedNumberInput
                          value={entry.op.depthMm}
                          range={CAM_OP_PARAM_LIMITS.depthMm}
                          step={0.5}
                          fallback={entry.op.depthMm}
                          ariaLabel={t('cam.ops.depthLabel')}
                          dataAttr={{ 'data-cam-op-depth': entry.op.id }}
                          onValueChange={(n) =>
                            commitOperations((prev) => updateCamOperation(prev, entry.op.id, { depthMm: n }, customTools))
                          }
                          className="h-6 px-1.5 font-mono text-[10.5px]"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                        <span>{t('cam.ops.stepoverLabel')}</span>
                        <CamBoundedNumberInput
                          value={entry.op.stepoverMm}
                          range={CAM_OP_PARAM_LIMITS.stepoverMm}
                          step={0.2}
                          fallback={entry.op.stepoverMm}
                          ariaLabel={t('cam.ops.stepoverLabel')}
                          dataAttr={{ 'data-cam-op-stepover': entry.op.id }}
                          onValueChange={(n) =>
                            commitOperations((prev) => updateCamOperation(prev, entry.op.id, { stepoverMm: n }, customTools))
                          }
                          className="h-6 px-1.5 font-mono text-[10.5px]"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                        <span>{t('cam.ops.stepdownLabel')}</span>
                        <CamBoundedNumberInput
                          value={entry.op.stepdownMm}
                          range={CAM_OP_PARAM_LIMITS.stepdownMm}
                          step={0.2}
                          fallback={entry.op.stepdownMm}
                          ariaLabel={t('cam.ops.stepdownLabel')}
                          dataAttr={{ 'data-cam-op-stepdown': entry.op.id }}
                          onValueChange={(n) =>
                            commitOperations((prev) => updateCamOperation(prev, entry.op.id, { stepdownMm: n }, customTools))
                          }
                          className="h-6 px-1.5 font-mono text-[10.5px]"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
    <div className="flex flex-col gap-1.5" data-cam-playback-controls="true">
      <div className="flex items-center gap-1.5"><label className="flex flex-1 items-center gap-1.5 text-[12px]"><span className="shrink-0">{t('cam.progress')}</span> <Slider className="flex-1 min-w-0" aria-label={t('cam.aria.progress')} min={0} max={Math.max(1, count)} step={0.05} value={Math.min(options.progress, count)} disabled={playbackBlocked}
        onValueChange={next => { stopPlayback(); progressRef.current = next; onOptions({ progress: next }); }} /></label>
        <Button variant="outline" size="xs" aria-label={t('cam.aria.progressEnd')} disabled={playbackBlocked} onClick={() => { stopPlayback(); const next = jumpCamPlayback(playbackState, 'end'); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>{t('cam.end')}</Button></div>
      {opPipeline.segments.length > 0 && (
        <div className="flex flex-col gap-1" data-cam-op-timeline="true">
          <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
            <span>{t('cam.ops.timelineLabel')}</span>
            {activeOpSegment && (
              <span className="font-mono text-[10.5px] text-foreground" data-cam-op-active-label="true">
                {displayOpName(activeOpSegment)} · {Math.round(activeOpSegment.startFraction * 100)}–{Math.round(activeOpSegment.endFraction * 100)}%
              </span>
            )}
          </div>
          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded bg-muted/40 p-0.5" role="group" aria-label={t('cam.ops.timelineLabel')}>
            {opPipeline.segments.map((seg) => {
              const spanPct = Math.max(4, (seg.endFraction - seg.startFraction) * 100);
              const isSelected = inspectedOpEval?.op.id === seg.opId;
              const segColor = OP_KIND_COLOR[seg.kind].segment;
              const segLabel = displayOpName(seg);
              return (
                <Button
                  key={seg.opId}
                  type="button"
                  variant="ghost"
                  size="xs"
                  data-cam-op-segment={seg.opId}
                  aria-label={t('cam.ops.timelineJumpAria', {
                    name: segLabel,
                    pct: Math.round((seg.endFraction - seg.startFraction) * 100),
                  })}
                  title={`${segLabel} (${seg.estimatedTimeS.toFixed(1)} s)`}
                  className={`h-full min-w-0 rounded-xs p-0 ${segColor} ${isSelected ? 'ring-1 ring-foreground' : ''}`}
                  style={{ width: `${spanPct.toFixed(2)}%` }}
                  onClick={() => jumpToOperation(seg.opId)}
                />
              );
            })}
          </div>
          {inspectedOpEval && (
            <div
              className="grid grid-cols-3 gap-1 rounded border border-border/60 bg-background/50 px-1.5 py-1 text-[10.5px]"
              data-cam-op-stock-summary="true"
              data-cam-op-stock-op={inspectedOpEval.op.id}
            >
              <div className="flex flex-col">
                <span className="text-[9.5px] text-muted-foreground">{t('cam.ops.stockRemaining')}</span>
                <span className="font-mono text-foreground">
                  {t('cam.ops.stockMm3', { vol: inspectedOpEval.stockVolumeAfterMm3.toFixed(0) })}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[9.5px] text-muted-foreground">{t('cam.ops.stockRemovedByOp')}</span>
                <span className="font-mono text-foreground">
                  {t('cam.ops.stockMm3', { vol: inspectedOpEval.removedVolumeMm3.toFixed(0) })}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[9.5px] text-muted-foreground">{t('cam.ops.stockCumulative')}</span>
                <span className="font-mono text-primary">
                  {(inspectedOpEval.removalRatio * 100).toFixed(1)}%
                </span>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        <Button type="button" variant="outline" size="xs" data-cam-jump-start="true" aria-label={t('cam.playback.start')} disabled={playbackBlocked || playbackSnapshot.atStart}
          onClick={() => { stopPlayback(); const next = jumpCamPlayback(playbackState, 'start'); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>|&lt;</Button>
        <Button type="button" variant="outline" size="xs" data-cam-step-prev="true" aria-label={t('cam.playback.prevStep')} disabled={playbackBlocked || playbackSnapshot.atStart}
          onClick={() => { stopPlayback(); const next = stepCamPlayback(playbackState, -1); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>-1</Button>
        <Button type="button" variant={playbackSnapshot.playing ? 'default' : 'outline'} size="xs" data-cam-play-toggle="true" aria-pressed={playbackSnapshot.playing} disabled={playbackBlocked}
          onClick={() => {
            if (playbackSnapshot.playing) {
              stopPlayback();
              return;
            }
            if (playbackSnapshot.atEnd) {
              const reset = jumpCamPlayback(playbackState, 'start');
              progressRef.current = reset.currentIndex;
              onOptions({ progress: reset.currentIndex });
            }
            playingRef.current = true;
            setPlaying(true);
          }}>{playbackSnapshot.playing ? t('cam.playback.pause') : t('cam.playback.play')}</Button>
        <Button type="button" variant="outline" size="xs" data-cam-step-next="true" aria-label={t('cam.playback.nextStep')} disabled={playbackBlocked || playbackSnapshot.atEnd}
          onClick={() => { stopPlayback(); const next = stepCamPlayback(playbackState, 1); progressRef.current = next.currentIndex; onOptions({ progress: next.currentIndex }); }}>+1</Button>
        <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground ml-1">
          <span className="shrink-0 whitespace-nowrap">{t('cam.playback.speed')}</span>
          <Select value={String(speed)} disabled={playbackBlocked} onValueChange={v => setSpeed(Number(v) as CamPlaybackSpeed)}>
            <SelectTrigger size="sm" className="w-[62px]" aria-label={t('cam.playback.speed')}><SelectValue /></SelectTrigger>
            <SelectContent>
              {CAM_PLAYBACK_SPEEDS.map(s => <SelectItem key={s} value={String(s)}>{s}×</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground ml-1 cursor-pointer select-none">
          <Checkbox checked={loop} disabled={playbackBlocked}
            onCheckedChange={checked => setLoop(checked)} />
          <span>{t('cam.playback.loop')}</span>
        </label>
      </div>
      {!reason && pkg && !hasValidStock && (
        <div
          className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
          data-cam-playback-blocked="no-stock"
        >
          {t('cam.playback.blockedNoStock')}
        </div>
      )}
      {d && hasValidStock && (
        <div
          className="flex flex-col gap-1 rounded border border-border/70 bg-background/50 px-2 py-1.5 text-[11.5px]"
          data-cam-removal-metrics="true"
          data-cam-removed-mm3={removedVolume.toFixed(1)}
          data-cam-remaining-pct={remainingPct.toFixed(1)}
        >
          <span className="font-mono text-[11px] text-foreground">
            {t('cam.removal.liveMetrics', {
              vol: removedVolume.toFixed(1),
              cutPct: cutPct.toFixed(1),
              remPct: remainingPct.toFixed(1),
            })}
          </span>
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-amber-500/35" aria-hidden="true">
            <div
              className="h-full bg-cyan-400 transition-[width] duration-75"
              style={{ width: `${cutPct.toFixed(2)}%` }}
            />
          </div>
        </div>
      )}
      {telemetry && <CamPlaybackTelemetryBar telemetry={telemetry} />}
      {readout && (
        <div
          className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-[11px]"
          data-cam-readout="true"
          data-cam-readout-block={`${readout.moveNumber}/${readout.totalMoves}`}
          data-cam-readout-kind={readout.moveKind}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 break-keep">
            <span className="shrink-0 font-semibold text-foreground">{t('cam.readout.title')}</span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-[var(--studio-accent-text)]" data-cam-readout-block-label="true">
              {t('cam.readout.blockValue', { current: readout.moveNumber, total: readout.totalMoves })} · {t(`cam.readout.kind.${readout.moveKind}`)}
            </span>
          </div>
          {opPipeline.enabledCount > 0 && (
            <div
              className="rounded border border-border/40 bg-background/40 px-1.5 py-0.5 text-[10.5px] leading-snug text-muted-foreground"
              data-cam-readout-pipeline-note="true"
            >
              {t('cam.readout.basePreviewNote', {
                total: readout.totalMoves,
                ops: opPipeline.enabledCount,
              })}
            </div>
          )}
          {readout.blockLabel && (
            <div
              className="truncate rounded border border-border/50 bg-background/80 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground"
              data-cam-readout-gcode="true"
            >
              {readout.blockLabel}
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="flex flex-col gap-0.5 rounded border border-border/50 bg-background/50 px-1.5 py-1" data-cam-readout-position="true">
              <span className="text-[10px] text-muted-foreground">{t('cam.readout.position')}</span>
              <span className="font-mono text-[11px] text-foreground">X {formatCamCoord(readout.position.x)}</span>
              <span className="font-mono text-[11px] text-foreground">Y {formatCamCoord(readout.position.y)}</span>
              <span className="font-mono text-[11px] text-foreground">Z {formatCamCoord(readout.position.z)}</span>
            </div>
            <div className="flex flex-col gap-0.5 rounded border border-border/50 bg-background/50 px-1.5 py-1" data-cam-readout-dtg="true">
              <span className="text-[10px] text-muted-foreground">{t('cam.readout.dtg')}</span>
              <span className="font-mono text-[11px] text-foreground">ΔX {formatCamSignedDelta(readout.dtg.dx)}</span>
              <span className="font-mono text-[11px] text-foreground">ΔY {formatCamSignedDelta(readout.dtg.dy)}</span>
              <span className="font-mono text-[11px] text-foreground">ΔZ {formatCamSignedDelta(readout.dtg.dz)}</span>
              <span className="font-mono text-[10.5px] text-muted-foreground">DTG {formatCamCoord(readout.dtg.total)} mm</span>
            </div>
          </div>
          {readout.rotaryPose && (
            <div
              className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded border border-border/50 bg-background/50 px-1.5 py-1 font-mono text-[10.5px] text-foreground"
              data-cam-readout-rotary="true"
            >
              <span className="font-sans text-[10px] text-muted-foreground">{t('cam.readout.rotary')}</span>
              {readout.rotaryPose.a !== null && <span>A {formatCamCoord(readout.rotaryPose.a, 2)}°</span>}
              {readout.rotaryPose.b !== null && <span>B {formatCamCoord(readout.rotaryPose.b, 2)}°</span>}
              {readout.rotaryPose.c !== null && <span>C {formatCamCoord(readout.rotaryPose.c, 2)}°</span>}
              {readout.rotaryPose.i !== null && <span>I {formatCamCoord(readout.rotaryPose.i, 4)}</span>}
              {readout.rotaryPose.j !== null && <span>J {formatCamCoord(readout.rotaryPose.j, 4)}</span>}
              {readout.rotaryPose.k !== null && <span>K {formatCamCoord(readout.rotaryPose.k, 4)}</span>}
            </div>
          )}
          <div className="flex flex-col gap-1" data-cam-readout-modal="true">
            <span className="text-[10px] font-medium text-muted-foreground">{t('cam.readout.modal')}</span>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['motion', t('cam.readout.motion'), readout.modal.motionMode],
                ['plane', t('cam.readout.plane'), readout.modal.plane],
                ['distance', t('cam.readout.distance'), readout.modal.distanceMode],
                ['wcs', t('cam.readout.wcs'), readout.modal.wcs],
                ['lengthComp', t('cam.readout.lengthComp'), readout.modal.lengthComp],
                ['diameterComp', t('cam.readout.diameterComp'), readout.modal.diameterComp],
              ] as const).map(([key, label, val]) => (
                <div
                  key={key}
                  className="flex flex-col rounded border border-border/40 bg-background/40 px-1.5 py-0.5"
                  data-cam-readout-modal-field={key}
                >
                  <span className="text-[9.5px] text-muted-foreground">{label}</span>
                  <span className={val ? 'font-mono text-[11px] font-medium text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                    {val ?? t('cam.readout.undeclared')}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1" data-cam-readout-machine="true">
            <span className="text-[10px] font-medium text-muted-foreground">{t('cam.readout.machine')}</span>
            <div className="grid grid-cols-2 gap-1">
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="feed">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.feed')}</span>
                <span className={readout.machine.feedRate !== null ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {readout.machine.feedRate !== null ? `${+readout.machine.feedRate.toFixed(1)} mm/min` : t('cam.readout.none')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="spindle">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.spindle')}</span>
                <span className={readout.machine.spindleRpm !== null ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {readout.machine.spindleRpm !== null ? `${Math.round(readout.machine.spindleRpm)} RPM` : t('cam.readout.none')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="tool">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.tool')}</span>
                <span className={toolCode ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {toolCode ?? t('cam.readout.none')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 rounded border border-border/40 bg-background/40 px-1.5 py-0.5" data-cam-readout-machine-field="offsets">
                <span className="text-[10px] text-muted-foreground">{t('cam.readout.offsets')}</span>
                <span className={offsetLabel ? 'font-mono text-[11px] text-foreground' : 'text-[10.5px] text-muted-foreground'}>
                  {offsetLabel ?? t('cam.readout.none')}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    <label className="flex items-center gap-1.5 text-[12px]">{t('cam.grid')} <Input aria-label={t('cam.aria.gridPitch')} type="number" min="0.05" step="0.1" value={options.cellPitch} className="w-16 px-1.5 font-mono"
      onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n > 0) onOptions({ cellPitch: n }); }} /> mm</label>
    <div className="flex flex-col gap-1.5">
      <label htmlFor="cam-set-tool-checkbox" className="flex items-center gap-2 cursor-pointer select-none text-[12px]">
        <Checkbox
          id="cam-set-tool-checkbox"
          data-cam-set-tool="true"
          aria-label={t('cam.aria.setTool')}
          checked={!!tool}
          onCheckedChange={checked => setTool(checked ? { kind: pkg?.tool.kind ?? 'flat', diameter: pkg?.tool.diameter ?? 6 } : null)}
        />
        <span>{t('cam.setTool')}</span>
      </label>
      {tool && <div className="flex flex-wrap items-center gap-1.5 pl-5 text-[12px]" data-cam-tool-controls="true">
        <Select value={tool.kind ?? 'flat'} onValueChange={v => setTool({ kind: v as ToolShape['kind'], cornerRadius: undefined })}>
          <SelectTrigger className="w-28" aria-label={t('cam.aria.toolShape')}><SelectValue /></SelectTrigger>
          <SelectContent>
            {KINDS.map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input aria-label={t('cam.aria.toolDiameter')} type="number" min="0.1" step="0.5" value={tool.diameter ?? pkg?.tool.diameter ?? 6} className="w-14 px-1.5 font-mono"
          onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n > 0) setTool({ diameter: n }); }} /> Ø mm
        {tool.kind === 'bull' && <><Input aria-label={t('cam.aria.toolCornerRadius')} type="number" min="0.05" step="0.25" value={tool.cornerRadius ?? (tool.diameter ?? 6) / 4} className="w-14 px-1.5 font-mono"
          onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n > 0) setTool({ cornerRadius: n }); }} /> r mm</>}
      </div>}
    </div>
    {d && <div role={d.removal.overcutCells ? 'alert' : undefined}>{d.removal.overcutCells
      ? t('cam.overcut.alert', { cells: d.removal.overcutCells, vol: d.removal.overcutVolume.toFixed(1) })
      : omissions.hasActiveOmissions
        ? t('cam.overcut.noneSkipped')
        : t('cam.overcut.none')}</div>}
    {d && (d.removal.buriedCells ?? 0) > 0 && (
      <div
        role="alert"
        data-cam-buried-warning="true"
        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11.5px] leading-snug text-foreground"
      >
        {t(d.removal.limitWarningKey ?? (d.removal.buriedCells === 1 ? 'cam.warn.buriedCellOne' : 'cam.warn.buriedCellsMany'), { count: d.removal.buriedCells ?? 0 })}
      </div>
    )}
    {/* (G12c: compact — the colours as chips; the tool, the removal's terms and the limits behind Details.) */}
    <div className="legend-chips"><span className="legend-chip"><i style={{ background: '#e0a030' }} />{t('cam.legend.stockLeft')}</span><span className="legend-chip"><i style={{ background: '#22c7e0' }} />{t('cam.legend.machined')}</span><span className="legend-chip"><i style={{ background: '#f02120' }} />{t('cam.legend.overcut')}</span><span className="legend-chip"><i style={{ background: '#9aa0a8' }} />{t('cam.legend.part')}</span></div>
    <details className="panel-details"><summary>{t('cam.details')}</summary>
    {pkg && <div>Tool {pkg.tool.kind} Ø{+pkg.tool.diameter.toFixed(3)} · corner {+pkg.tool.cornerRadius.toFixed(3)} · flute {+pkg.tool.fluteLength.toFixed(3)} · shank Ø{+pkg.tool.shankDiameter.toFixed(3)} ({pkg.tool.basis.shape === 'given' ? 'given' : 'estimated'}; shank shown as one diameter, estimated; no holder)</div>}
    {d && <div>Removed {d.removal.removedVolume.toFixed(1)} mm³ (grid estimate) · grid {d.removal.nx} × {d.removal.ny} at {mm(d.removal.cellPitch)} · samples every {mm(d.removal.sampleSpacing)} · ±{mm(d.removal.lateralUncertainty)} across
      {'kind' in pkg!.stock && <> · stock {pkg!.stock.kind}</>} · safe Z {mm(d.setup.safeZ.value, 2)} (estimated)</div>}
    {omissions.allRefusals.length > 0 && <div className="cam-details-list" data-cam-refusals-detail>
      <div>Refused operations ({omissions.allRefusals.length})</div>
      <ul>{omissions.allRefusals.map((r, i) => <li key={`${r.setup}:${r.feature}:${r.code}:${i}`}>{formatCamRefusal(r)}</li>)}</ul>
    </div>}
    {omissions.skipped.length > 0 && <div className="cam-details-list" data-cam-skipped-detail>
      <div>Features not machined ({omissions.skipped.length})</div>
      <ul>{omissions.skipped.map((s, i) => <li key={`${s.feature}:${i}`}>{s.feature}: {s.why}</li>)}</ul>
    </div>}
    {d && (d.removal.buriedCells ?? 0) > 0 && <div className="cam-details-list" data-cam-limit-detail><div>{t('cam.detail.displayLimit')}</div><div>{t(d.removal.limitWarningKey ?? (d.removal.buriedCells === 1 ? 'cam.warn.buriedCellOne' : 'cam.warn.buriedCellsMany'), { count: d.removal.buriedCells ?? 0 })}</div></div>}
    {omissions.setupNotes.length > 0 && <div className="cam-details-list" data-cam-notes-detail>
      <div>Setup notes ({omissions.setupNotes.length})</div>
      <ul>{omissions.setupNotes.map((note, i) => <li key={i}>{note}</li>)}</ul>
    </div>}
    <div className="muted" style={{ fontSize: 11 }}>{t('cam.ops.detailsLimitation', { sectors: CAM_TOOL_SECTORS, rings: CAM_TOOL_NOSE_RINGS })}</div>
    </details>
  </div>;
}
