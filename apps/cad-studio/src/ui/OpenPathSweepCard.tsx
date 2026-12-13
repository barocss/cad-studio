import { memo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type {
  OpenPathProfileKind,
  OpenPathSweepMeta,
  OpenPathSweepOptions,
  OpenPathSweepSectionPatch,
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

export interface ClosedProfileChoice {
  readonly index: number;
  readonly label: string;
}

export interface OpenPathSweepCardProps {
  readonly mode: 'sketch-draft' | 'sketch-node' | 'live-edit';
  readonly initialMeta?: OpenPathSweepMeta | null;
  readonly closedProfileOptions?: readonly ClosedProfileChoice[];
  readonly onCreateSweep?: (opts: OpenPathSweepOptions) => void;
  readonly onUpdateSection?: (patch: OpenPathSweepSectionPatch) => void;
  readonly onEditPathSketch?: () => void;
}

/**
 * Direct Open 2D Sketch Path -> 3D Sweep / Pipe Card (#143):
 * - In 2D Sketch mode: 1-click Pipe Ø (solid or hollow Wall) or Rect W×H straight into 3D.
 * - In 3D Model mode (open path sketch selected): Pipe Ø, Rect W×H, or pick any existing closed sketch profile.
 * - In 3D Model mode (open-path sweep selected): live interactive section resize + 1-click Edit Path Sketch.
 */
export const OpenPathSweepCard = memo(function OpenPathSweepCard({
  mode,
  initialMeta,
  closedProfileOptions = [],
  onCreateSweep,
  onUpdateSection,
  onEditPathSketch,
}: OpenPathSweepCardProps) {
  const t = useStudioT();
  const [profileKind, setProfileKind] = useState<OpenPathProfileKind>(
    initialMeta?.profileKind === 'rectangle' ? 'rectangle' : 'circle',
  );
  const [diameterDraft, setDiameterDraft] = useState(String(initialMeta?.diameterMm ?? 8));
  const [wallDraft, setWallDraft] = useState(String(initialMeta?.wallMm ?? 0));
  const [widthDraft, setWidthDraft] = useState(String(initialMeta?.widthMm ?? 8));
  const [heightDraft, setHeightDraft] = useState(String(initialMeta?.heightMm ?? 6));
  const [pickedSketchIdx, setPickedSketchIdx] = useState<number | null>(
    closedProfileOptions[0]?.index ?? null,
  );

  const allowExistingSketchTab = mode === 'sketch-node' && closedProfileOptions.length > 0;
  const activeKind: OpenPathProfileKind =
    profileKind === 'existing-sketch' && !allowExistingSketchTab ? 'circle' : profileKind;

  const parsePositive = (raw: string, fallback: number): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0.4 ? Math.round(n * 100) / 100 : fallback;
  };
  const parseNonNegative = (raw: string): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };

  const handleSubmit = () => {
    const diameterMm = parsePositive(diameterDraft, 8);
    const wallMm = parseNonNegative(wallDraft);
    const widthMm = parsePositive(widthDraft, 8);
    const heightMm = parsePositive(heightDraft, 6);

    if (mode === 'live-edit') {
      onUpdateSection?.({
        profileKind: activeKind === 'rectangle' ? 'rectangle' : 'circle',
        diameterMm,
        wallMm,
        widthMm,
        heightMm,
      });
      return;
    }

    onCreateSweep?.({
      profileKind: activeKind,
      diameterMm,
      wallMm,
      widthMm,
      heightMm,
      existingProfileSketchIndex: pickedSketchIdx ?? closedProfileOptions[0]?.index,
    });
  };

  const stopKeys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSubmit();
    }
  };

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
        <Badge variant="secondary" className="text-[11px]">
          {t('sketch.sweepBridge.badge')}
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
              ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
              : 'border border-transparent text-muted-foreground hover:text-foreground'
          }`}
          data-open-path-sweep-mode="circle"
          onClick={() => setProfileKind('circle')}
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
              ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
              : 'border border-transparent text-muted-foreground hover:text-foreground'
          }`}
          data-open-path-sweep-mode="rectangle"
          onClick={() => setProfileKind('rectangle')}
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
                ? 'border border-primary/60 bg-primary/20 font-semibold text-sky-300 hover:bg-primary/25 hover:text-sky-200'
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
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex h-[32px] items-center justify-between gap-1 rounded-md border border-border/70 bg-background/80 px-2 text-[12px]">
            <span className="shrink-0 text-muted-foreground">Ø</span>
            <span className="flex min-w-0 items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                aria-label={t('sketch.sweepBridge.diameter')}
                value={diameterDraft}
                data-open-path-sweep-diameter="true"
                className="h-6 w-12 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                onChange={e => setDiameterDraft(e.target.value)}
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
                placeholder="0"
                value={wallDraft}
                data-open-path-sweep-wall="true"
                className="h-6 w-10 border-0 bg-transparent px-0 text-right font-mono text-[13px] shadow-none focus-visible:ring-0"
                onChange={e => setWallDraft(e.target.value)}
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
          <span className="text-[11.5px] text-muted-foreground">{t('sketch.sweepBridge.chooseProfile')}</span>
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
                    selected ? 'border-primary/60 bg-primary/20 font-semibold text-sky-300' : ''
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

      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="default"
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

        {onEditPathSketch && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-[30px] w-full rounded-md text-[12.5px]"
            data-open-path-sweep-edit-path="true"
            onClick={onEditPathSketch}
          >
            {t('sketch.sweepBridge.editPath')}
          </Button>
        )}
      </div>
    </section>
  );
});
