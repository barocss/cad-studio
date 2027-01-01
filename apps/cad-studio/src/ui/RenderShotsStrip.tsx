import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { RenderShotsController } from '../state/useRenderShots';
import { exportShotFilename, formatShotMetaSummary, formatShotTimestamp } from '../state/renderShots';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import './renderCompare.css';

export interface RenderShotsStripProps {
  controller: Pick<
    RenderShotsController,
    | 'shots'
    | 'maxShots'
    | 'selectedShotId'
    | 'selectedShot'
    | 'compare'
    | 'capturing'
    | 'copiedShotId'
    | 'captureLiveShot'
    | 'selectShot'
    | 'deleteShot'
    | 'exportShot'
    | 'copyShot'
    | 'applyShotCamera'
    | 'toggleCompare'
    | 'compareShotVsLive'
    | 'setCompareShotA'
    | 'setCompareTargetB'
    | 'swapCompareSides'
    | 'resetCompareSplit'
  >;
  available: boolean;
  geometryReady: boolean;
  fileName?: string;
  collapsed?: boolean;
  onCollapsedChange?(collapsed: boolean): void;
  onBottomChange?(bottomPx: number): void;
}

/**
 * Compact session render history strip (up to 8 FIFO shots) and Compare controls
 * positioned cleanly at the top-left of the Render workspace stage.
 */
export function RenderShotsStrip({
  controller,
  available,
  geometryReady,
  fileName = 'render',
  collapsed: controlledCollapsed,
  onCollapsedChange,
  onBottomChange,
}: RenderShotsStripProps) {
  const stripRef = useRef<HTMLElement | null>(null);
  const t = useStudioT();
  const [uncontrolledCollapsed, setUncontrolledCollapsed] = useState(false);
  const [shotFeedback, setShotFeedback] = useState<string | null>(null);
  const feedbackTimer = useRef<number | null>(null);
  const prevShotCount = useRef(controller.shots.length);
  const showFeedback = (msg: string) => {
    setShotFeedback(msg);
    if (feedbackTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(feedbackTimer.current);
    if (typeof window !== 'undefined') {
      feedbackTimer.current = window.setTimeout(() => { setShotFeedback(null); feedbackTimer.current = null; }, 4500);
    }
  };
  useEffect(() => () => {
    if (feedbackTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(feedbackTimer.current);
  }, []);
  const formatShotLabel = (shot: { index: number; label: string }) =>
    /^Shot\s+\d+$/i.test(shot.label) ? t('render.shots.shotLabel', { index: shot.index }) : shot.label;
  const formatMaterialPreset = (raw: string) => {
    const trimmed = raw.trim();
    const overrideSuffixMatch = /^(.+?)(\s*\(\+\d+\))$/.exec(trimmed);
    const core = overrideSuffixMatch ? overrideSuffixMatch[1]!.trim() : trimmed;
    const suffix = overrideSuffixMatch ? overrideSuffixMatch[2]! : '';
    const customMatch = /^Custom\s+(.+)$/i.exec(core);
    if (customMatch) return `${t('render.shots.customMaterial', { color: customMatch[1] })}${suffix}`;
    const SWATCH_KEY_BY_LABEL: Readonly<Record<string, Parameters<typeof t>[0]>> = {
      'brushed al': 'render.swatch.brushed-aluminum',
      'black anodized': 'render.swatch.black-anodized',
      'stainless': 'render.swatch.stainless-steel',
      'titanium': 'render.swatch.titanium',
      'matte abs': 'render.swatch.matte-abs',
      'clear acrylic': 'render.swatch.clear-acrylic',
    };
    const swatchKey = SWATCH_KEY_BY_LABEL[core.toLowerCase()];
    if (swatchKey) return `${t(swatchKey)}${suffix}`;
    return raw;
  };
  useEffect(() => {
    if (controller.shots.length > prevShotCount.current) {
      const latest = controller.shots[controller.shots.length - 1];
      if (latest) {
        showFeedback(t('render.shots.capturedFeedback', {
          label: formatShotLabel(latest),
          width: latest.metadata.width,
          height: latest.metadata.height,
        }));
      }
    }
    prevShotCount.current = controller.shots.length;
  }, [controller.shots, t]);
  const collapsed = controlledCollapsed ?? uncontrolledCollapsed;
  const setCollapsed = (next: boolean) => {
    setUncontrolledCollapsed(next);
    onCollapsedChange?.(next);
  };

  useEffect(() => {
    const el = stripRef.current;
    if (!el || !onBottomChange) return;
    const report = () => {
      onBottomChange(el.offsetTop + el.offsetHeight);
    };
    report();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onBottomChange]);

  const {
    shots,
    maxShots,
    selectedShotId,
    selectedShot,
    compare,
    capturing,
    copiedShotId,
    captureLiveShot,
    selectShot,
    deleteShot,
    exportShot,
    copyShot,
    applyShotCamera,
    toggleCompare,
    compareShotVsLive,
    setCompareShotA,
    setCompareTargetB,
    swapCompareSides,
    resetCompareSplit,
  } = controller;

  const canCapture = available && geometryReady && !capturing;
  const splitPct = Math.round(compare.split * 100);
  const targetBValue = compare.targetB.kind === 'live' ? 'live' : `shot:${compare.targetB.shotId}`;
  const canSwap = compare.targetB.kind === 'shot' && compare.shotAId !== null && compare.targetB.shotId !== compare.shotAId;


  return (
    <section
      ref={stripRef}
      className="render-shots-strip"
      role="region"
      aria-label={t('render.shots.historyAria')}
      data-shots-count={shots.length}
      data-compare-active={compare.active ? 'true' : 'false'}
    >
      <div className="render-shots-bar">
        <Button
          size="xs"
          variant="default"
          aria-label={t('render.shots.capture')}
          title={!available ? t('render.unavailable') : t('render.shots.captureTitle')}
          disabled={!canCapture}
          onClick={() => { void captureLiveShot(); }}
        >
          <Icon name="photo_camera" small />
          <span>{capturing ? t('render.shots.capturing') : t('render.shots.capture')}</span>
        </Button>

        <Button
          size="xs"
          variant={compare.active ? 'default' : 'outline'}
          aria-label={t('render.shots.compareAria')}
          aria-pressed={compare.active}
          title={shots.length ? t('render.shots.compareTitle') : t('render.shots.compareEmptyTitle')}
          disabled={shots.length === 0 && !compare.active}
          onClick={() => toggleCompare()}
        >
          <Icon name="compare" small />
          <span>{t('render.shots.compare')}</span>
        </Button>

        <span className="render-shots-count" aria-label={t('render.shots.countAria')}>
          {shots.length}/{maxShots}
        </span>

        {compare.active ? (
          <>
            <span className="render-shots-sep" aria-hidden="true" />
            <div className="render-compare-controls" role="group" aria-label={t('render.shots.compareTargetsAria')}>
              <label className="render-compare-slot">
                <span className="render-compare-badge-dot slot-a" aria-hidden="true">A</span>
                <Select
                  value={compare.shotAId || undefined}
                  onValueChange={v => { if (v) setCompareShotA(v); }}
                >
                  <SelectTrigger
                    className="render-compare-select"
                    aria-label={t('render.shots.compareSourceAAria')}
                    size="sm"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {shots.map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {formatShotLabel(s)} ({formatMaterialPreset(s.metadata.materialPreset)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.swapAria')}
                title={canSwap ? t('render.shots.swapTitle') : t('render.shots.swapDisabledTitle')}
                disabled={!canSwap}
                onClick={swapCompareSides}
              >
                <Icon name="swap_horiz" small />
              </Button>

              <label className="render-compare-slot">
                <span className="render-compare-badge-dot slot-b" aria-hidden="true">B</span>
                <Select
                  value={targetBValue}
                  onValueChange={v => {
                    if (v === 'live') setCompareTargetB({ kind: 'live' });
                    else if (v.startsWith('shot:')) setCompareTargetB({ kind: 'shot', shotId: v.slice(5) });
                  }}
                >
                  <SelectTrigger
                    className="render-compare-select"
                    aria-label={t('render.shots.compareTargetBAria')}
                    size="sm"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="live">{t('render.shots.liveViewport')}</SelectItem>
                    {shots.map(s => (
                      <SelectItem key={s.id} value={`shot:${s.id}`}>
                        {formatShotLabel(s)} ({formatMaterialPreset(s.metadata.materialPreset)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.resetSplitAria')}
                title={t('render.shots.resetSplitTitle')}
                onClick={resetCompareSplit}
              >
                {splitPct}%
              </Button>

              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.exitCompareAria')}
                title={t('render.shots.exitCompareTitle')}
                onClick={() => toggleCompare(false)}
              >
                <Icon name="close" small />
                <span>{t('render.shots.exit')}</span>
              </Button>
            </div>
          </>
        ) : selectedShot ? (
          <>
            <span className="render-shots-sep" aria-hidden="true" />
            <span
              className="render-shots-meta"
              data-render-shot-meta
              title={`${formatShotLabel(selectedShot)} · ${formatShotTimestamp(selectedShot.timestamp)} · ${formatShotMetaSummary(selectedShot.metadata)} · ${selectedShot.metadata.width}×${selectedShot.metadata.height}`}
            >
              {formatShotLabel(selectedShot)} · {formatMaterialPreset(selectedShot.metadata.materialPreset)} · {selectedShot.metadata.width}×{selectedShot.metadata.height}
            </span>
            {shotFeedback && (
              <span
                role="status"
                data-render-shot-feedback
                className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                {shotFeedback}
              </span>
            )}
            <div className="render-shots-actions" role="group" aria-label={t('render.shots.selectedActionsAria')}>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.vsLiveAria')}
                title={t('render.shots.vsLiveTitle')}
                onClick={() => compareShotVsLive(selectedShot.id)}
              >
                <Icon name="compare" small />
                <span>{t('render.shots.vsLive')}</span>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.applyCameraAria')}
                title={t('render.shots.applyCameraTitle')}
                onClick={() => applyShotCamera(selectedShot.id)}
              >
                <Icon name="filter_center_focus" small />
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.exportAria')}
                title={t('render.shots.exportTitle', {
                  filename: exportShotFilename(fileName, selectedShot),
                  width: selectedShot.metadata.width,
                  height: selectedShot.metadata.height,
                })}
                onClick={() => {
                  const downloadName = exportShotFilename(fileName, selectedShot);
                  void exportShot(selectedShot.id);
                  showFeedback(t('render.shots.savedFeedback', {
                    filename: downloadName,
                    width: selectedShot.metadata.width,
                    height: selectedShot.metadata.height,
                  }));
                }}
              >
                <Icon name="download" small />
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.copyAria')}
                title={t('render.shots.copyTitle', { label: formatShotLabel(selectedShot) })}
                onClick={() => { void copyShot(selectedShot.id); }}
              >
                <Icon name={copiedShotId === selectedShot.id ? 'check' : 'file_copy'} small />
                {copiedShotId === selectedShot.id && <span>{t('render.shots.copied')}</span>}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('render.shots.deleteSelectedAria')}
                title={t('render.shots.deleteItemAria', { label: formatShotLabel(selectedShot) })}
                onClick={() => deleteShot(selectedShot.id)}
              >
                <Icon name="delete" small />
              </Button>
            </div>
          </>
        ) : (
          <span className="render-shots-meta">{t('render.shots.compareHint')}</span>
        )}

        {shots.length > 0 && (
          <Button
            size="xs"
            variant="ghost"
            aria-label={collapsed ? t('render.shots.expandAria') : t('render.shots.collapseAria')}
            title={collapsed ? t('render.shots.expandTitle') : t('render.shots.collapseTitle')}
            onClick={() => setCollapsed(!collapsed)}
          >
            <Icon name={collapsed ? 'expand_more' : 'expand_less'} small />
          </Button>
        )}
      </div>

      {shots.length > 0 && !collapsed && (
        <div className="render-shots-row" role="list" aria-label={t('render.shots.listAria')}>
          {shots.map(shot => {
            const isSelected = shot.id === selectedShotId;
            const role = compare.active
              ? (compare.shotAId === shot.id ? 'A' : compare.targetB.kind === 'shot' && compare.targetB.shotId === shot.id ? 'B' : undefined)
              : undefined;
            const timeLabel = formatShotTimestamp(shot.timestamp);
            const localizedShotLabel = formatShotLabel(shot);
            const localizedPreset = formatMaterialPreset(shot.metadata.materialPreset);
            const tip = `${localizedShotLabel} · ${timeLabel} · ${localizedPreset} (${shot.metadata.width}×${shot.metadata.height})`;
            return (
              <div
                key={shot.id}
                role="listitem"
                className="render-shot-card"
                data-shot-id={shot.id}
                data-shot-index={shot.index}
                data-selected={isSelected ? 'true' : undefined}
                data-compare-role={role}
              >
                <button
                  type="button"
                  className="render-shot-thumb-btn"
                  aria-label={`${localizedShotLabel}, ${localizedPreset}, ${timeLabel}`}
                  aria-pressed={isSelected}
                  title={tip}
                  onClick={() => selectShot(shot.id)}
                >
                  <div className="render-shot-thumb-wrap">
                    <img
                      className="render-shot-thumb-img"
                      src={shot.thumbnailUrl || shot.imageUrl}
                      alt={formatShotLabel(shot)}
                      draggable={false}
                      onError={e => {
                        if (shot.imageUrl && e.currentTarget.src !== shot.imageUrl) {
                          e.currentTarget.src = shot.imageUrl;
                        }
                      }}
                    />
                    <span className="render-shot-index">#{shot.index}</span>
                    {role && <span className={`render-shot-role role-${role.toLowerCase()}`}>{role}</span>}
                  </div>
                  <div className="render-shot-foot">
                    <span className="render-shot-method">
                      {shot.metadata.method === 'path-tracing' ? `${shot.metadata.samples ?? ''}spp` : t('render.shots.rasterShort')}
                    </span>
                    <span>{timeLabel.slice(0, 5)}</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="render-shot-delete"
                  aria-label={t('render.shots.deleteItemAria', { label: localizedShotLabel })}
                  title={t('render.shots.deleteItemAria', { label: localizedShotLabel })}
                  onClick={e => {
                    e.stopPropagation();
                    deleteShot(shot.id);
                  }}
                >
                  <Icon name="close" small />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
