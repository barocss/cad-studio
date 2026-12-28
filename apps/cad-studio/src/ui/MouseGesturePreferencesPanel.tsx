import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Icon, Kbd } from './atoms';
import {
  DEFAULT_REPEAT_SHORTCUT,
  captureShortcutFromKeyEvent,
  formatShortcutBinding,
  formatShortcutKbd,
  type RepeatShortcutPreferenceState,
} from '../app/repeatCommand';
import {
  activeGestureSlots,
  describeActiveGestureTrigger,
  describeAnnularWedgePath,
  gestureCatalogForContext,
  gestureCommandDescriptorOf,
  gestureSectorDirections,
  sectorAngleBounds,
  sectorCenterPoint,
  type GestureActionId,
  type GestureCommandDescriptor,
  type GestureContextMode,
  type GestureTriggerMode,
  type MouseGesturePreferencesState,
} from '../viewport/mouseGestureRing';
import { presetDefinitionOf, type NavigationPreferencesState } from '../viewport/navigationPreferences';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface MouseGesturePreferencesPanelProps {
  readonly mouseGestures: MouseGesturePreferencesState;
  readonly navigation: NavigationPreferencesState;
  readonly repeatShortcut?: RepeatShortcutPreferenceState;
}

const TRIGGER_OPTIONS: readonly { value: GestureTriggerMode; labelKey: StudioI18nKey }[] = Object.freeze([
  { value: 'auto', labelKey: 'gestures.trigger.auto' },
  { value: 'right-drag', labelKey: 'gestures.trigger.rightDrag' },
  { value: 'alt-right-drag', labelKey: 'gestures.trigger.altRightDrag' },
  { value: 'shift-right-drag', labelKey: 'gestures.trigger.shiftRightDrag' },
  { value: 'alt-left-drag', labelKey: 'gestures.trigger.altLeftDrag' },
]);

const DIRECTION_LABEL_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  N: 'gestures.dir.N',
  NE: 'gestures.dir.NE',
  E: 'gestures.dir.E',
  SE: 'gestures.dir.SE',
  S: 'gestures.dir.S',
  SW: 'gestures.dir.SW',
  W: 'gestures.dir.W',
  NW: 'gestures.dir.NW',
});

function groupCatalogByCategory(items: readonly GestureCommandDescriptor[]): [string, GestureCommandDescriptor[]][] {
  const groups = new Map<string, GestureCommandDescriptor[]>();
  for (const item of items) {
    const list = groups.get(item.category);
    if (list) list.push(item);
    else groups.set(item.category, [item]);
  }
  return [...groups.entries()];
}

export function MouseGesturePreferencesPanel({
  mouseGestures,
  navigation,
  repeatShortcut,
}: MouseGesturePreferencesPanelProps) {
  const t = useStudioT();
  const { preferences } = mouseGestures;
  const [contextTab, setContextTab] = useState<GestureContextMode>('model');
  const [focusedSector, setFocusedSector] = useState<number>(0);
  const [capturingShortcut, setCapturingShortcut] = useState(false);

  const slots = activeGestureSlots(preferences, contextTab);
  const directions = gestureSectorDirections(preferences.sectorCount);
  const catalog = useMemo(() => gestureCatalogForContext(contextTab), [contextTab]);
  const groupedCatalog = useMemo(() => groupCatalogByCategory(catalog), [catalog]);
  const triggerSummary = describeActiveGestureTrigger(preferences, navigation.preferences);
  const navPresetDef = presetDefinitionOf(navigation.preferences.preset);
  const navPresetLabel = t(`navPrefs.preset.${navPresetDef.id}.label` as StudioI18nKey);

  const localizedActiveTrigger = !preferences.enabled
    ? t('gestures.active.disabled')
    : triggerSummary.activeLabel === 'Right-drag'
      ? t('gestures.active.rightDrag')
      : triggerSummary.activeLabel === 'Alt + Right-drag'
        ? t('gestures.active.altRightDrag')
        : triggerSummary.activeLabel === 'Shift + Right-drag'
          ? t('gestures.active.shiftRightDrag')
          : triggerSummary.activeLabel === 'Option / Alt + Left-drag'
            ? t('gestures.active.altLeftDrag')
            : triggerSummary.activeLabel;

  useEffect(() => {
    if (focusedSector >= preferences.sectorCount) setFocusedSector(0);
  }, [focusedSector, preferences.sectorCount]);

  useEffect(() => {
    if (!capturingShortcut || !repeatShortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        setCapturingShortcut(false);
        return;
      }
      const captured = captureShortcutFromKeyEvent(event);
      if (captured) {
        repeatShortcut.setShortcut(captured);
        setCapturingShortcut(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingShortcut, repeatShortcut]);

  const previewSize = 188;
  const previewCenter = previewSize / 2;
  const previewInnerR = 24;
  const previewOuterR = 84;
  const previewLabelR = 54;

  return (
    <div className="nav-prefs-body gesture-prefs-body" role="tabpanel" aria-label={t('navPrefs.tabGestures')}>
      <section className="nav-prefs-section nav-prefs-two-col" aria-label={t('gestures.sectionAria')}>
        <div className="nav-prefs-panel">
          <h4>{t('gestures.ringTitle')}</h4>
          <label className="nav-check-row">
            <Checkbox
              aria-label={t('gestures.enableLabel')}
              checked={preferences.enabled}
              onCheckedChange={checked => mouseGestures.setEnabled(checked)}
            />
            <span>
              <b>{t('gestures.enableLabel')}</b>
              <small className="muted">{t('gestures.enableDesc')}</small>
            </span>
          </label>

          <div className="gesture-field-row">
            <span className="muted small">{t('gestures.sectorsLabel')}</span>
            <div className="nav-segmented" role="radiogroup" aria-label={t('gestures.sectorsAria')}>
              {([4, 8] as const).map(count => (
                <button
                  key={count}
                  type="button"
                  role="radio"
                  aria-label={t('gestures.sectorCount', { count })}
                  aria-checked={preferences.sectorCount === count}
                  className={preferences.sectorCount === count ? 'chip on' : 'chip'}
                  onClick={() => mouseGestures.setSectorCount(count)}
                >
                  {t('gestures.sectorCount', { count })}
                </button>
              ))}
            </div>
          </div>

          <div className="gesture-field-row">
            <label htmlFor="gesture-trigger-select" className="muted small shrink-0 whitespace-nowrap">{t('gestures.triggerLabel')}</label>
            <Select
              value={preferences.trigger}
              onValueChange={v => mouseGestures.setTrigger(v as GestureTriggerMode)}
            >
              <SelectTrigger
                id="gesture-trigger-select"
                className="nav-action-select gesture-trigger-select"
                aria-label={t('gestures.triggerAria')}
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TRIGGER_OPTIONS.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>{t(opt.labelKey)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!mouseGestures.persistent && (
            <p className="muted small">{t('gestures.sessionOnly')}</p>
          )}
        </div>

        <div className="nav-prefs-panel">
          <h4>{t('gestures.compatTitle', { preset: navPresetLabel })}</h4>
          <div className="gesture-compat-status" role="status">
            <span className="muted small">{t('gestures.activeTriggerLabel')}</span>
            <strong className="mono">{localizedActiveTrigger}</strong>
          </div>
          {triggerSummary.conflictNote ? (
            <p className="muted small gesture-compat-note">
              {preferences.trigger === 'auto' && triggerSummary.rightDragBoundByNav && triggerSummary.activeLabel === 'Alt + Right-drag'
                ? t('gestures.autoFallbackNote')
                : triggerSummary.conflictNote}
            </p>
          ) : (
            <p className="muted small gesture-compat-note">
              {preferences.trigger === 'alt-left-drag'
                ? t('gestures.altLeftCompatNote')
                : t('gestures.defaultCompatNote')}
            </p>
          )}
          {preferences.enabled && preferences.trigger === 'auto' && triggerSummary.rightDragBoundByNav && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => navigation.setButtonOverride({ button: 'right', action: 'nothing' })}
            >
              {t('gestures.useRightDragBtn')}
            </Button>
          )}

          {repeatShortcut && (
            <div className="gesture-shortcut-box" aria-label={t('gestures.repeatAria')}>
              <div className="nav-prefs-head">
                <h4>{t('gestures.repeatTitle')}</h4>
                <Kbd>{formatShortcutKbd(repeatShortcut.shortcut)}</Kbd>
              </div>
              <div className="gesture-shortcut-controls">
                <Button
                  variant={capturingShortcut ? 'default' : 'outline'}
                  size="xs"
                  aria-pressed={capturingShortcut}
                  onClick={() => setCapturingShortcut(v => !v)}
                >
                  {capturingShortcut
                    ? t('gestures.pressKeys')
                    : t('gestures.rebind', { shortcut: formatShortcutBinding(repeatShortcut.shortcut) })}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={repeatShortcut.shortcut === DEFAULT_REPEAT_SHORTCUT}
                  onClick={() => {
                    setCapturingShortcut(false);
                    repeatShortcut.resetShortcut();
                  }}
                >
                  {t('gestures.resetShortcut', { shortcut: DEFAULT_REPEAT_SHORTCUT })}
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="nav-prefs-section" aria-label={t('gestures.customizerAria')}>
        <div className="nav-prefs-head">
          <div className="nav-segmented" role="tablist" aria-label={t('gestures.contextAria')}>
            <button
              type="button"
              role="tab"
              aria-label={t('gestures.modelRing')}
              aria-selected={contextTab === 'model'}
              className={contextTab === 'model' ? 'chip on' : 'chip'}
              onClick={() => setContextTab('model')}
            >
              {t('gestures.modelRing')}
            </button>
            <button
              type="button"
              role="tab"
              aria-label={t('gestures.sketchRing')}
              aria-selected={contextTab === 'sketch'}
              className={contextTab === 'sketch' ? 'chip on' : 'chip'}
              onClick={() => setContextTab('sketch')}
            >
              {t('gestures.sketchRing')}
            </button>
          </div>
          <Button variant="ghost" size="xs" onClick={mouseGestures.resetDefaults}>
            {t('gestures.resetDefaults')}
          </Button>
        </div>

        <div className="gesture-customizer-grid">
          <div className="gesture-preview-card" aria-label={t('gestures.previewAria')}>
            <div className="gesture-preview-wrap" style={{ width: previewSize, height: previewSize }}>
              <svg width={previewSize} height={previewSize} viewBox={`0 0 ${previewSize} ${previewSize}`}>
                {slots.map((actionId, idx) => {
                  const { startDeg, endDeg } = sectorAngleBounds(idx, preferences.sectorCount);
                  const path = describeAnnularWedgePath(
                    previewCenter,
                    previewCenter,
                    previewInnerR,
                    previewOuterR,
                    startDeg,
                    endDeg,
                  );
                  return (
                    <path
                      key={`${contextTab}-preview-${idx}`}
                      d={path}
                      className={'gesture-preview-wedge' + (focusedSector === idx ? ' active' : '')}
                      onClick={() => setFocusedSector(idx)}
                    />
                  );
                })}
                <circle cx={previewCenter} cy={previewCenter} r={previewInnerR - 3} className="gesture-preview-hub" />
              </svg>
              {slots.map((actionId, idx) => {
                const desc = gestureCommandDescriptorOf(actionId);
                if (!desc) return null;
                const pt = sectorCenterPoint(idx, preferences.sectorCount, previewLabelR);
                const dirLabel = DIRECTION_LABEL_KEY[directions[idx].compass]
                  ? t(DIRECTION_LABEL_KEY[directions[idx].compass])
                  : directions[idx].label;
                return (
                  <button
                    key={`${contextTab}-pin-${idx}`}
                    type="button"
                    className={'gesture-preview-pin' + (focusedSector === idx ? ' active' : '')}
                    style={{ left: `${previewCenter + pt.x}px`, top: `${previewCenter + pt.y}px` }}
                    title={`${dirLabel}: ${desc.label}`}
                    onClick={() => setFocusedSector(idx)}
                  >
                    <Icon name={desc.icon} small />
                    <span>{desc.shortLabel}</span>
                  </button>
                );
              })}
            </div>
            <span className="muted small">
              {contextTab === 'model' ? t('gestures.modelSectors') : t('gestures.sketchSectors')}
            </span>
          </div>

          <div className="gesture-slots-list" role="list" aria-label={t('gestures.slotsAria')}>
            {directions.map(dir => {
              const boundId = slots[dir.index];
              const boundDesc = gestureCommandDescriptorOf(boundId);
              const isFocused = focusedSector === dir.index;
              const dirLabel = DIRECTION_LABEL_KEY[dir.compass] ? t(DIRECTION_LABEL_KEY[dir.compass]) : dir.label;
              return (
                <div
                  key={`${contextTab}-slot-${dir.index}`}
                  role="listitem"
                  className={'gesture-slot-row' + (isFocused ? ' active' : '')}
                  onFocus={() => setFocusedSector(dir.index)}
                  onClick={() => setFocusedSector(dir.index)}
                >
                  <span className="gesture-dir-badge mono">{dir.compass}</span>
                  <span className="gesture-dir-label">{dirLabel}</span>
                  {boundDesc && <Icon name={boundDesc.icon} small />}
                  <Select
                    value={boundId}
                    onValueChange={v => mouseGestures.setSlot(contextTab, dir.index, v as GestureActionId)}
                  >
                    <SelectTrigger
                      className="nav-action-select gesture-slot-select"
                      aria-label={`${dirLabel} (${contextTab}) command`}
                      size="sm"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {groupedCatalog.map(([category, entries]) => (
                        <SelectGroup key={category}>
                          <SelectLabel>{category}</SelectLabel>
                          {entries.map(entry => (
                            <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
