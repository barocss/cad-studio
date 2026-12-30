import { assertValidPipeDiameterMm } from '../modeling/pipeValidationAndTerminology';
import { memo, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  assessSweepLawCompatibility,
  type OpenPathProfileKind,
  type OpenPathSweepMeta,
  type OpenPathSweepOptions,
  type OpenPathSweepSectionPatch,
  type SweepFrameLawMode,
} from '../sketch/openPathSweepBridge';

function PipeSweepIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4 shrink-0">
      <circle cx="5.2" cy="14.2" r="2.8" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M5.2 14.2C8.5 14.2 8.5 5.8 14.8 5.8"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeOpacity="0.28"
        strokeLinecap="round"
      />
      <path
        d="M5.2 14.2C8.5 14.2 8.5 5.8 14.8 5.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

const FRAME_LAW_OPTIONS: readonly { readonly id: SweepFrameLawMode; readonly labelKey: 'sketch.sweepBridge.frameAuto' | 'sketch.sweepBridge.frameFrenet' | 'sketch.sweepBridge.frameBinormal' | 'sketch.sweepBridge.frameFixed' }[] = Object.freeze([
  Object.freeze({ id: 'auto', labelKey: 'sketch.sweepBridge.frameAuto' }),
  Object.freeze({ id: 'frenet', labelKey: 'sketch.sweepBridge.frameFrenet' }),
  Object.freeze({ id: 'binormal', labelKey: 'sketch.sweepBridge.frameBinormal' }),
  Object.freeze({ id: 'fixed', labelKey: 'sketch.sweepBridge.frameFixed' }),
]);

export interface ClosedProfileChoice {
  readonly index: number;
  readonly label: string;
  readonly squareSideMm?: number;
}

export interface OpenPathSweepCardProps {
  readonly mode: 'sketch-draft' | 'sketch-node' | 'live-edit';
  readonly initialMeta?: OpenPathSweepMeta | null;
  readonly defaultProfileKind?: 'circle' | 'rectangle';
  readonly isPathClosed?: boolean;
  readonly closedProfileOptions?: readonly ClosedProfileChoice[];
  readonly onCreateSweep?: (opts: OpenPathSweepOptions) => void;
  readonly onUpdateSection?: (patch: OpenPathSweepSectionPatch) => void;
  readonly onEditPathSketch?: () => void;
  readonly onEditSectionSketch?: () => void;
  readonly onDetachPath?: () => void;
  readonly onLiftTo3DPath?: () => void;
}

/**
 * Unified 3D Sweep & Pipe Properties Card (#143, #151, #153):
 * - Cross-section: Pipe Ø (+ hollow Wall), Rect W×H, Existing Closed Sketch, and Edit Section Sketch.
 * - Sweep Laws & Frame (`live-edit`): Twist (°), End Scale / Taper (×), and Frame Law (Auto / Frenet / Binormal / Fixed Z).
 * - Path ownership: Standalone Embedded Path (`패스 편집`) or Optional Linked Sketch with 1-click Detach (`독립 패스로 분리`).
 */
export const OpenPathSweepCard = memo(function OpenPathSweepCard({
  mode,
  initialMeta,
  defaultProfileKind = 'circle',
  isPathClosed = false,
  closedProfileOptions = [],
  onCreateSweep,
  onUpdateSection,
  onEditPathSketch,
  onEditSectionSketch,
  onDetachPath,
  onLiftTo3DPath,
}: OpenPathSweepCardProps) {
  const t = useStudioT();
  const [profileKind, setProfileKind] = useState<OpenPathProfileKind>(
    initialMeta?.profileKind ?? defaultProfileKind,
  );
  const [diameterDraft, setDiameterDraft] = useState(String(initialMeta?.diameterMm ?? 8));
  const [wallDraft, setWallDraft] = useState(String(initialMeta?.wallMm ?? 0));
  const [cornerRadiusDraft, setCornerRadiusDraft] = useState(String(initialMeta?.cornerRadiusMm ?? 0));
  const [lastHollowWallMm, setLastHollowWallMm] = useState<number>(
    initialMeta?.wallMm && initialMeta.wallMm > 0 ? initialMeta.wallMm : 1.5,
  );
  const [widthDraft, setWidthDraft] = useState(String(initialMeta?.widthMm ?? 8));
  const [heightDraft, setHeightDraft] = useState(String(initialMeta?.heightMm ?? 6));
  const [twistDraft, setTwistDraft] = useState(String(initialMeta?.twistDeg ?? 0));
  const [scaleDraft, setScaleDraft] = useState(String(initialMeta?.scaleFactor ?? 1));
  const [frameLawMode, setFrameLawMode] = useState<SweepFrameLawMode>(
    !isPathClosed && initialMeta?.frameLawMode && initialMeta.frameLawMode !== 'auto'
      ? 'auto'
      : (initialMeta?.frameLawMode ?? 'auto'),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<'diameter' | 'wall' | 'cornerRadius' | 'width' | 'height' | 'twist' | 'scale' | null>(null);
  const [pickedSketchIdx, setPickedSketchIdx] = useState<number | null>(
    initialMeta?.profileKind === 'existing-sketch'
      ? initialMeta.sectionSketch
      : (closedProfileOptions[0]?.index ?? null),
  );

  // Issue #157: Sync local draft inputs cleanly when underlying sweep metadata changes (Apply, Path Edit, Cmd+Z Undo)
  // while keeping OpenPathSweepCard stably mounted (zero unmount/remount flicker or scroll jump).
  const metaProfileKind = initialMeta?.profileKind;
  const metaDiameterMm = initialMeta?.diameterMm;
  const metaWallMm = initialMeta?.wallMm;
  const metaCornerRadiusMm = initialMeta?.cornerRadiusMm;
  const metaWidthMm = initialMeta?.widthMm;
  const metaHeightMm = initialMeta?.heightMm;
  const metaTwistDeg = initialMeta?.twistDeg;
  const metaScaleFactor = initialMeta?.scaleFactor;
  const metaFrameLawMode = initialMeta?.frameLawMode;
  const metaSectionSketch = initialMeta?.sectionSketch;
  useEffect(() => {
    if (!metaProfileKind) return;
    setProfileKind(metaProfileKind);
    if (metaDiameterMm !== undefined) setDiameterDraft(String(metaDiameterMm));
    if (metaWallMm !== undefined) {
      setWallDraft(String(metaWallMm));
      if (metaWallMm > 0) setLastHollowWallMm(metaWallMm);
    }
    if (metaCornerRadiusMm !== undefined) setCornerRadiusDraft(String(metaCornerRadiusMm));
    if (metaWidthMm !== undefined) setWidthDraft(String(metaWidthMm));
    if (metaHeightMm !== undefined) setHeightDraft(String(metaHeightMm));
    if (metaTwistDeg !== undefined) setTwistDraft(String(metaTwistDeg));
    if (metaScaleFactor !== undefined) setScaleDraft(String(metaScaleFactor));
    if (metaFrameLawMode !== undefined) {
      setFrameLawMode(!isPathClosed && metaFrameLawMode !== 'auto' ? 'auto' : metaFrameLawMode);
    }
    if (metaProfileKind === 'existing-sketch' && metaSectionSketch !== undefined) {
      setPickedSketchIdx(metaSectionSketch);
    }
  }, [
    isPathClosed,
    metaProfileKind,
    metaDiameterMm,
    metaWallMm,
    metaCornerRadiusMm,
    metaWidthMm,
    metaHeightMm,
    metaTwistDeg,
    metaScaleFactor,
    metaFrameLawMode,
    metaSectionSketch,
  ]);

  const allowExistingSketchTab = (mode === 'sketch-node' || mode === 'live-edit') && closedProfileOptions.length > 0;
  const activeKind: OpenPathProfileKind =
    profileKind === 'existing-sketch' && !allowExistingSketchTab ? 'circle' : profileKind;

  const cleanNumeric = (raw: string): number => Number(raw.trim().replace(/(?:mm|°|×|x)$/i, '').trim());
  const parsePositive = (raw: string, fallback: number): number => {
    const n = cleanNumeric(raw);
    return Number.isFinite(n) && n >= 0.4 ? Math.round(n * 100) / 100 : fallback;
  };
  const parseNonNegative = (raw: string): number => {
    const n = cleanNumeric(raw);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };

  const parsedWidth = parsePositive(widthDraft, 8);
  const parsedHeight = parsePositive(heightDraft, 6);
  const parsedWall = parseNonNegative(wallDraft);
  const rawTwist = twistDraft.trim() === '' ? 0 : cleanNumeric(twistDraft);
  const rawScale = scaleDraft.trim() === '' ? 1 : cleanNumeric(scaleDraft);
  const selectedClosedOpt = closedProfileOptions.find(
    opt => opt.index === (pickedSketchIdx ?? closedProfileOptions[0]?.index),
  );

  const showSweepLaws = true;
  const lawCompat = assessSweepLawCompatibility({
    isClosedPath: isPathClosed,
    profileKind: activeKind,
    widthMm: parsedWidth,
    heightMm: parsedHeight,
    wallMm: parsedWall,
    twistDeg: rawTwist,
    scaleFactor: rawScale,
    frameLawMode,
    existingSketchSquareSideMm: selectedClosedOpt?.squareSideMm ?? null,
  });

  const handleRestoreSafeValues = () => {
    setDiameterDraft(String(initialMeta?.diameterMm ?? 8));
    setWallDraft(String(initialMeta?.wallMm ?? 0));
    setCornerRadiusDraft(String(initialMeta?.cornerRadiusMm ?? 0));
    setWidthDraft(String(initialMeta?.widthMm ?? 8));
    setHeightDraft(String(initialMeta?.heightMm ?? 6));
    setTwistDraft(String(initialMeta?.twistDeg ?? 0));
    setScaleDraft(String(initialMeta?.scaleFactor ?? 1));
    setValidationError(null);
    setInvalidField(null);
  };

  const handleSubmit = () => {
    const fallbackDiameter = initialMeta?.diameterMm ?? 8;
    let diameterMm = fallbackDiameter;
    if (activeKind === 'circle') {
      const requestedDiameter = cleanNumeric(diameterDraft);
      try {
        diameterMm = assertValidPipeDiameterMm(requestedDiameter);
      } catch {
        setValidationError(t('pipe.validation.invalidDiameter'));
        setInvalidField('diameter');
        return;
      }
      const rawWall = cleanNumeric(wallDraft);
      if (wallDraft.trim() !== '' && (!Number.isFinite(rawWall) || rawWall < 0)) {
        setValidationError(t('sketch.sweepBridge.wallExceedsHalfSpan', { wall: wallDraft.trim(), max: String(Math.round((diameterMm / 2) * 100) / 100) }));
        setInvalidField('wall');
        return;
      }
      const radiusMm = diameterMm / 2;
      if (Number.isFinite(rawWall) && rawWall >= radiusMm) {
        setValidationError(t('sketch.sweepBridge.wallExceedsHalfSpan', { wall: String(rawWall), max: String(Math.round(radiusMm * 100) / 100) }));
        setInvalidField('wall');
        return;
      }
    } else if (activeKind === 'rectangle') {
      const rawW = cleanNumeric(widthDraft);
      const rawH = cleanNumeric(heightDraft);
      if (!Number.isFinite(rawW) || rawW <= 0) {
        setValidationError(t('pipe.validation.invalidDiameter'));
        setInvalidField('width');
        return;
      }
      if (!Number.isFinite(rawH) || rawH <= 0) {
        setValidationError(t('pipe.validation.invalidDiameter'));
        setInvalidField('height');
        return;
      }
    }
    // Pre-commit Safe Limit validation for Twist & Scale (#1494):
    // Reject out-of-range values (e.g. scale <= 0 like 0/-1, or |twist| > 180 like 3600°)
    // before committing so we never silently clamp, show a false success toast, or pollute the Undo stack.
    const requestedTwist = twistDraft.trim() === '' ? 0 : cleanNumeric(twistDraft);
    if (!Number.isFinite(requestedTwist) || Math.abs(requestedTwist) > 180) {
      setValidationError(t('sketch.reason.sweepTwistRange'));
      setInvalidField('twist');
      return;
    }
    const requestedScale = scaleDraft.trim() === '' ? 1 : cleanNumeric(scaleDraft);
    if (!Number.isFinite(requestedScale) || requestedScale < 0.1 || requestedScale > 5) {
      setValidationError(t('sketch.reason.sweepScaleRange'));
      setInvalidField('scale');
      return;
    }
    const requestedCornerRadius = cornerRadiusDraft.trim() === '' ? 0 : cleanNumeric(cornerRadiusDraft);
    if (!Number.isFinite(requestedCornerRadius) || requestedCornerRadius < 0) {
      setValidationError(t('sketch.sweepBridge.invalidElbowRadius'));
      setInvalidField('cornerRadius');
      return;
    }

    setValidationError(null);
    setInvalidField(null);
    const wallMm = parseNonNegative(wallDraft);
    const cornerRadiusMm = Math.round(requestedCornerRadius * 100) / 100;
    const widthMm = parsePositive(widthDraft, 8);
    const heightMm = parsePositive(heightDraft, 6);
    const twistDeg = Math.round(requestedTwist * 100) / 100;
    const scaleFactor = Math.round(requestedScale * 100) / 100;

    if (mode === 'live-edit') {
      onUpdateSection?.({
        profileKind: activeKind,
        diameterMm,
        wallMm,
        cornerRadiusMm,
        widthMm,
        heightMm,
        existingProfileSketchIndex: pickedSketchIdx ?? closedProfileOptions[0]?.index,
        twistDeg,
        scaleFactor,
        frameLawMode,
      });
      return;
    }

    onCreateSweep?.({
      profileKind: activeKind,
      diameterMm,
      wallMm,
      cornerRadiusMm,
      widthMm,
      heightMm,
      existingProfileSketchIndex: pickedSketchIdx ?? closedProfileOptions[0]?.index,
      twistDeg,
      scaleFactor,
      frameLawMode,
    });
  };

  const handleMatchSquare = () => {
    const rawCircle = Number(diameterDraft);
    const side = activeKind === 'circle'
      ? (Number.isFinite(rawCircle) && rawCircle > 0 ? rawCircle : 0)
      : parsedWidth;
    if (activeKind === 'circle' && side <= 0) return;
    setProfileKind('rectangle');
    setWidthDraft(String(side));
    setHeightDraft(String(side));
  };

  const stopKeys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSubmit();
    }
  };

  const is3DPath = initialMeta != null && initialMeta.pathSkeleton !== null && initialMeta.pathSkeleton !== undefined;
  const isLinkedSketch = !is3DPath && initialMeta != null && initialMeta.pathSketch !== null;
  const badgeText =
    mode === 'live-edit' && initialMeta
      ? is3DPath
        ? t('sketch.sweepBridge.badge3dPath')
        : isLinkedSketch
          ? t('sketch.sweepBridge.badgeLinked')
          : t('sketch.sweepBridge.badgeEmbedded')
      : t('sketch.sweepBridge.badge');

  return (
    <section
      className="card props mb-2 flex flex-col gap-2"
      aria-label={t('sketch.sweepBridge.title')}
      data-open-path-sweep-card={mode}
    >
      <div className="card-title flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <PipeSweepIcon />
          <span>{mode === 'live-edit' || initialMeta ? t('sketch.sweepBridge.liveTitle') : t('sketch.sweepBridge.title')}</span>
        </span>
        <Badge
          variant="secondary"
          className="text-[11px] pointer-events-none select-none"
          data-open-path-sweep-ownership={is3DPath ? 'skeleton-3d' : isLinkedSketch ? 'linked' : 'embedded'}
        >
          {badgeText}
        </Badge>
      </div>

      {/* Segmented cross-section selector */}
      <div
        className={`grid gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5 ${
          allowExistingSketchTab ? 'grid-cols-3' : 'grid-cols-2'
        }`}
        role="radiogroup"
        aria-label={t('sketch.sweepBridge.title')}
      >
        <Button
          type="button"
          size="xs"
          role="radio"
          aria-checked={activeKind === 'circle'}
          variant="ghost"
          className={`h-[28px] rounded px-1.5 text-[12px] ${
            activeKind === 'circle'
              ? 'border border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
              : 'border border-transparent text-muted-foreground hover:text-foreground'
          }`}
          data-open-path-sweep-mode="circle"
          onClick={() => { setValidationError(null); setProfileKind('circle'); }}
        >
          {t('sketch.sweepBridge.modePipe')}
        </Button>
        <Button
          type="button"
          size="xs"
          role="radio"
          aria-checked={activeKind === 'rectangle'}
          variant="ghost"
          className={`h-[28px] rounded px-1.5 text-[12px] ${
            activeKind === 'rectangle'
              ? 'border border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
              : 'border border-transparent text-muted-foreground hover:text-foreground'
          }`}
          data-open-path-sweep-mode="rectangle"
          onClick={() => { setValidationError(null); setProfileKind('rectangle'); }}
        >
          {t('sketch.sweepBridge.modeRect')}
        </Button>
        {allowExistingSketchTab && (
          <Button
            type="button"
            size="xs"
            role="radio"
            aria-checked={activeKind === 'existing-sketch'}
            variant="ghost"
            className={`h-[28px] rounded px-1.5 text-[12px] ${
              activeKind === 'existing-sketch'
                ? 'border border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                : 'border border-transparent text-muted-foreground hover:text-foreground'
            }`}
            data-open-path-sweep-mode="existing-sketch"
            onClick={() => setProfileKind('existing-sketch')}
          >
            {t('sketch.sweepBridge.modeSketch')}
          </Button>
        )}
      </div>

      {activeKind === 'circle' && (
        <div className="flex flex-col gap-1.5">
          <div
            className="grid grid-cols-2 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
            role="radiogroup"
            aria-label={t('sketch.sweepBridge.wall')}
            data-open-path-sweep-hollow-group="true"
          >
            <Button
              type="button"
              size="xs"
              role="radio"
              aria-checked={parsedWall <= 0}
              variant="ghost"
              className={`h-[26px] rounded px-1.5 text-[12px] ${
                parsedWall <= 0
                  ? 'border border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                  : 'border border-transparent text-muted-foreground hover:text-foreground'
              }`}
              data-open-path-sweep-hollow-toggle="solid"
              onClick={() => {
                if (parsedWall > 0) setLastHollowWallMm(parsedWall);
                setWallDraft('0');
                if (validationError) { setValidationError(null); setInvalidField(null); }
              }}
            >
              {t('sketch.sweepBridge.solidMode')}
            </Button>
            <Button
              type="button"
              size="xs"
              role="radio"
              aria-checked={parsedWall > 0}
              variant="ghost"
              className={`h-[26px] rounded px-1.5 text-[12px] ${
                parsedWall > 0
                  ? 'border border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                  : 'border border-transparent text-muted-foreground hover:text-foreground'
              }`}
              data-open-path-sweep-hollow-toggle="hollow"
              onClick={() => {
                const dia = cleanNumeric(diameterDraft);
                const maxSafeWall = Number.isFinite(dia) && dia > 0.8 ? Math.round((dia * 0.5 - 0.3) * 10) / 10 : 1.5;
                const nextWall = Math.max(0.4, Math.min(maxSafeWall, lastHollowWallMm || 1.5));
                setWallDraft(String(nextWall));
                if (parseNonNegative(cornerRadiusDraft) === 0 && Number.isFinite(dia) && dia > 0) {
                  setCornerRadiusDraft(String(Math.round(Math.max(0.5, dia * 0.55) * 10) / 10));
                }
                if (validationError) { setValidationError(null); setInvalidField(null); }
              }}
            >
              {t('sketch.sweepBridge.hollowMode')}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
              <span className="shrink-0 text-muted-foreground">Ø</span>
              <span className="flex min-w-0 items-center gap-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('sketch.sweepBridge.diameter')}
                  aria-invalid={invalidField === 'diameter' || undefined}
                  value={diameterDraft}
                  data-open-path-sweep-diameter="true"
                  className="h-6 w-12 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                  onChange={e => { setDiameterDraft(e.target.value); if (validationError) { setValidationError(null); setInvalidField(null); } }}
                  onKeyDown={stopKeys}
                />
                <span className="text-[11px] text-muted-foreground">mm</span>
              </span>
            </label>
            <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
              <span className="shrink-0 text-muted-foreground">{t('sketch.sweepBridge.wall')}</span>
              <span className="flex min-w-0 items-center gap-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('sketch.sweepBridge.wall')}
                  aria-invalid={invalidField === 'wall' || undefined}
                  placeholder="0"
                  value={wallDraft}
                  data-open-path-sweep-wall="true"
                  className="h-6 w-10 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                  onChange={e => {
                    setWallDraft(e.target.value);
                    const n = cleanNumeric(e.target.value);
                    if (Number.isFinite(n) && n > 0) setLastHollowWallMm(n);
                    if (validationError) { setValidationError(null); setInvalidField(null); }
                  }}
                  onKeyDown={stopKeys}
                />
                <span className="text-[11px] text-muted-foreground">mm</span>
              </span>
            </label>
          </div>
          <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
            <span className="shrink-0 text-muted-foreground">{t('sketch.sweepBridge.elbowRadius')}</span>
            <span className="flex min-w-0 items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('sketch.sweepBridge.elbowRadius')}
                aria-invalid={invalidField === 'cornerRadius' || undefined}
                placeholder={t('sketch.sweepBridge.elbowRadiusMiter')}
                value={cornerRadiusDraft}
                data-open-path-sweep-corner-radius="true"
                className="h-6 w-14 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                onChange={e => { setCornerRadiusDraft(e.target.value); if (validationError) { setValidationError(null); setInvalidField(null); } }}
                onKeyDown={stopKeys}
              />
              <span className="text-[11px] text-muted-foreground">mm</span>
            </span>
          </label>
        </div>
      )}

      {activeKind === 'rectangle' && (
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
            <span className="shrink-0 text-muted-foreground">W</span>
            <span className="flex min-w-0 items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('sketch.sweepBridge.width')}
                value={widthDraft}
                data-open-path-sweep-width="true"
                className="h-6 w-12 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                onChange={e => setWidthDraft(e.target.value)}
                onKeyDown={stopKeys}
              />
              <span className="text-[11px] text-muted-foreground">mm</span>
            </span>
          </label>
          <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
            <span className="shrink-0 text-muted-foreground">H</span>
            <span className="flex min-w-0 items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('sketch.sweepBridge.height')}
                value={heightDraft}
                data-open-path-sweep-height="true"
                className="h-6 w-12 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                onChange={e => setHeightDraft(e.target.value)}
                onKeyDown={stopKeys}
              />
              <span className="text-[11px] text-muted-foreground">mm</span>
            </span>
          </label>
        </div>
      )}

      {activeKind === 'existing-sketch' && (
        <div className="flex flex-col gap-1" data-open-path-sweep-profile-list="true">
          <span className="text-[12px] text-muted-foreground">{t('sketch.sweepBridge.chooseProfile')}</span>
          <div className="grid grid-cols-2 gap-1">
            {closedProfileOptions.map(opt => {
              const selected = (pickedSketchIdx ?? closedProfileOptions[0]?.index) === opt.index;
              return (
                <Button
                  key={opt.index}
                  type="button"
                  size="xs"
                  variant={selected ? 'secondary' : 'outline'}
                  className={`h-[28px] justify-start truncate px-2 text-[12px] ${
                    selected ? 'border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)]' : ''
                  }`}
                  data-open-path-sweep-profile-option={String(opt.index)}
                  onClick={() => setPickedSketchIdx(opt.index)}
                >
                  {opt.label}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {/* Sweep Own-Properties: Twist, End Scale / Taper, Frame Law (#153 Scope 3) */}
      {showSweepLaws && (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2" data-open-path-sweep-laws="true">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('sketch.sweepBridge.lawsHeader')}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
              <span className="shrink-0 text-muted-foreground">{t('sketch.sweepBridge.twist')}</span>
              <span className="flex min-w-0 items-center gap-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('sketch.sweepBridge.twist')}
                  aria-invalid={invalidField === 'twist' || undefined}
                  value={twistDraft}
                  data-open-path-sweep-twist="true"
                  className="h-6 w-11 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                  onChange={e => { setTwistDraft(e.target.value); if (validationError) { setValidationError(null); setInvalidField(null); } }}
                  onKeyDown={stopKeys}
                />
                <span className="text-[11px] text-muted-foreground">°</span>
              </span>
            </label>
            <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
              <span className="shrink-0 text-muted-foreground">{t('sketch.sweepBridge.scale')}</span>
              <span className="flex min-w-0 items-center gap-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  aria-label={t('sketch.sweepBridge.scale')}
                  aria-invalid={invalidField === 'scale' || undefined}
                  value={scaleDraft}
                  data-open-path-sweep-scale="true"
                  className="h-6 w-11 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                  onChange={e => { setScaleDraft(e.target.value); if (validationError) { setValidationError(null); setInvalidField(null); } }}
                  onKeyDown={stopKeys}
                />
                <span className="text-[11px] text-muted-foreground">×</span>
              </span>
            </label>
          </div>

          <div
            className="grid grid-cols-4 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
            role="radiogroup"
            aria-label={t('sketch.sweepBridge.frameLabel')}
          >
            {FRAME_LAW_OPTIONS.map(opt => {
              const active = frameLawMode === opt.id;
              return (
                <Button
                  key={opt.id}
                  type="button"
                  size="xs"
                  role="radio"
                  aria-checked={active}
                  variant="ghost"
                  className={`h-[26px] rounded px-1 text-[11.5px] ${
                    active
                      ? 'border border-primary/60 bg-primary/20 font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                      : 'border border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                  data-open-path-sweep-frame={opt.id}
                  onClick={() => setFrameLawMode(opt.id)}
                >
                  {t(opt.labelKey)}
                </Button>
              );
            })}
          </div>

          {!lawCompat.ok && (
            <div className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[12px] text-amber-700 dark:text-amber-200">
              <span>
                {lawCompat.code === 'frame-needs-closed'
                  ? t('sketch.sweepBridge.frameClosedHint')
                  : lawCompat.code === 'law-needs-square'
                    ? t('sketch.sweepBridge.lawSquareHint')
                    : lawCompat.reason}
              </span>
              {lawCompat.code === 'law-needs-square' && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  className="h-[26px] w-full text-[12px]"
                  data-open-path-sweep-match-square="true"
                  onClick={handleMatchSquare}
                >
                  {t('sketch.sweepBridge.matchSquare')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          data-open-path-sweep-error="true"
          className="flex flex-col gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[12px] text-destructive"
        >
          <span>{validationError}</span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[26px] w-full text-[12px]"
            data-open-path-sweep-restore-safe="true"
            onClick={handleRestoreSafeValues}
          >
            {t('sketch.sweepBridge.restoreSafeValue')}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="default"
          disabled={!lawCompat.ok || Boolean(validationError)}
          className="h-[34px] w-full gap-1.5 rounded-md text-[13px] font-medium"
          data-open-path-sweep-submit="true"
          onClick={handleSubmit}
        >
          <PipeSweepIcon />
          <span>
            {mode === 'live-edit' || initialMeta
              ? t('sketch.sweepBridge.update')
              : activeKind === 'circle'
                ? t('sketch.sweepBridge.createPipe')
                : t('sketch.sweepBridge.createSweep')}
          </span>
        </Button>

        {(onEditPathSketch || onEditSectionSketch) && (
          <div className={`grid gap-1.5 ${onEditPathSketch && onEditSectionSketch ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {onEditPathSketch && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-[30px] w-full rounded-md px-2 text-[12.5px]"
                data-open-path-sweep-edit-path="true"
                onClick={onEditPathSketch}
              >
                {t('sketch.sweepBridge.editPath')}
              </Button>
            )}
            {onEditSectionSketch && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-[30px] w-full rounded-md px-2 text-[12.5px]"
                data-open-path-sweep-edit-section="true"
                onClick={onEditSectionSketch}
              >
                {t('sketch.sweepBridge.editSection')}
              </Button>
            )}
          </div>
        )}

        {mode === 'live-edit' && !is3DPath && onLiftTo3DPath && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[28px] w-full rounded-md text-[12px] font-medium"
            data-open-path-sweep-lift-3d="true"
            onClick={onLiftTo3DPath}
          >
            {t('sketch.sweepBridge.liftTo3d')}
          </Button>
        )}

        {mode === 'live-edit' && isLinkedSketch && onDetachPath && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[26px] w-full rounded-md text-[12px] text-muted-foreground hover:text-foreground"
            data-open-path-sweep-detach="true"
            onClick={onDetachPath}
          >
            {t('sketch.sweepBridge.detachPath')}
          </Button>
        )}
      </div>
    </section>
  );
});
