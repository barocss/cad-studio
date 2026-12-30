import { useStudioT } from '../../../i18n/StudioLocaleContext';
import type { SmartDirectHandleSpec, SmartEdgePrimaryMode, SmartFacePrimaryMode } from '../../../viewport/smartDirectManipulator';
import { Button } from '@/components/ui/button';

export interface SmartDirectBannerProps {
  readonly specs: readonly SmartDirectHandleSpec[];
  readonly smartEdgeMode: SmartEdgePrimaryMode;
  readonly setSmartEdgeMode: (mode: SmartEdgePrimaryMode) => void;
  readonly smartFaceMode: SmartFacePrimaryMode;
  readonly setSmartFaceMode: (mode: SmartFacePrimaryMode) => void;
  readonly inactive?: boolean;
}

export function SmartDirectBanner({
  specs,
  smartEdgeMode,
  setSmartEdgeMode,
  smartFaceMode,
  setSmartFaceMode,
  inactive = false,
}: SmartDirectBannerProps) {
  const t = useStudioT();
  const primary = specs[0];
  if (!primary) return null;
  const hasEdgeBisector = specs.some(s => s.kind === 'edge-fillet' || s.kind === 'edge-chamfer');
  const hasEdgeSlide = specs.some(s => s.kind === 'edge-slide-face');
  const hasFaceModeToggle = Boolean((primary.kind === 'face-extrude' || primary.kind === 'face-push-pull') && primary.shiftCommandId);
  const hasModeToggle = hasEdgeBisector || hasFaceModeToggle;
  return (
    <div
      className={'smart-direct-pill z-20 flex items-center gap-1.5 rounded-full border border-[var(--line-soft)] bg-[var(--studio-surface)]/92 px-2.5 py-1 text-[12px] shadow-md backdrop-blur-md ' + (inactive ? 'pointer-events-none' : 'pointer-events-auto')}
      data-smart-direct-pill
      data-smart-direct-kind={primary.kind}
      data-has-mode-toggle={hasModeToggle ? 'true' : 'false'}
      data-inactive={inactive ? 'true' : 'false'}
      aria-hidden={inactive ? true : undefined}
      role="toolbar"
      aria-label={t('smartDirect.banner.toolbarAria')}
    >
      {hasEdgeBisector ? (
        <>
          <span className="font-semibold text-[var(--fg)]">{t('smartDirect.banner.smartEdge')}</span>
          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-soft)] p-0.5" role="group" aria-label={t('smartDirect.banner.edgeModeAria')}>
            <Button
              type="button"
              size="xs"
              variant={smartEdgeMode === 'fillet' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartEdgeMode === 'fillet' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-edge-mode="fillet"
              aria-pressed={smartEdgeMode === 'fillet'}
              onClick={() => setSmartEdgeMode('fillet')}
            >
              {t('smartDirect.banner.fillet')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={smartEdgeMode === 'chamfer' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartEdgeMode === 'chamfer' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-edge-mode="chamfer"
              aria-pressed={smartEdgeMode === 'chamfer'}
              onClick={() => setSmartEdgeMode('chamfer')}
            >
              {t('smartDirect.banner.chamfer')}
            </Button>
          </span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">
            {hasEdgeSlide ? t('smartDirect.banner.dragGreenArrowWithSlide') : t('smartDirect.banner.dragGreenArrow')}
          </span>
        </>
      ) : primary.kind === 'cylinder-resize' ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.resizeDiameter')}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{primary.hint}</span>
        </>
      ) : primary.kind === 'fillet-radius' || primary.kind === 'revolve-angle' || primary.kind === 'sweep-resize' ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{primary.label}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{primary.hint}</span>
        </>
      ) : (primary.kind === 'face-extrude' || primary.kind === 'face-push-pull') && primary.shiftCommandId ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.smartFace')}</span>
          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-soft)] p-0.5" role="group" aria-label={t('smartDirect.banner.faceModeAria')}>
            <Button
              type="button"
              size="xs"
              variant={smartFaceMode === 'extrude' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartFaceMode === 'extrude' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-face-mode="extrude"
              aria-pressed={smartFaceMode === 'extrude'}
              onClick={() => setSmartFaceMode('extrude')}
            >
              {t('smartDirect.banner.extrude')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={smartFaceMode === 'offset' ? 'secondary' : 'ghost'}
              className={'h-6 rounded-full px-2.5 text-[12px] ' + (smartFaceMode === 'offset' ? 'border border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : '')}
              data-smart-face-mode="offset"
              aria-pressed={smartFaceMode === 'offset'}
              onClick={() => setSmartFaceMode('offset')}
            >
              {t('smartDirect.banner.offset')}
            </Button>
          </span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">
            {smartFaceMode === 'extrude'
              ? t('smartDirect.banner.faceExtrudeHint')
              : t('smartDirect.banner.faceOffsetHint')}
          </span>
        </>
      ) : primary.kind === 'face-extrude' ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.extrudeCutTitle')}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{t('smartDirect.banner.extrudeCutHint')}</span>
        </>
      ) : (
        <>
          <span className="shrink-0 font-semibold text-[var(--fg)]">{t('smartDirect.banner.offsetFaceTitle')}</span>
          <span className="smart-direct-pill-hint min-w-0 truncate text-[var(--muted)]">{t('smartDirect.banner.offsetFaceHint')}</span>
        </>
      )}
    </div>
  );
}
