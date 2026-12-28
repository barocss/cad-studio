import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { NumericDraftInput, type NumericDraftRule } from './NumericDraftInput';
import { MouseGesturePreferencesPanel } from './MouseGesturePreferencesPanel';
import { KeymapPreferencesPanel } from './KeymapPreferencesPanel';
import type { KeymapPreferencesState } from '../app/commands/useKeymapPreferences';
import type { RepeatShortcutPreferenceState } from '../app/repeatCommand';
import type { MouseGesturePreferencesState } from '../viewport/mouseGestureRing';
import {
  DEFAULT_SIX_DOF_PREFERENCES,
  NAVIGATION_PRESETS,
  buttonRuleKey,
  formatButtonRuleCombo,
  isValidOpenAxisUrl,
  normalizeButtonRule,
  presetDefinitionOf,
  resolveEffectiveBindings,
  type ButtonMappingRule,
  type MouseButtonName,
  type NavigationAction,
  type NavigationPreferencesState,
  type OrbitAroundMode,
  type SixDofPreferences,
  type SixDofTransport,
  type ViewAngleLock,
} from '../viewport/navigationPreferences';
import {
  requestSixDofWebHidPairing,
  useSixDofRuntimeStatus,
} from '../viewport/sixDofStatusStore';


export type PreferencesDialogTab = 'navigation' | 'gestures' | 'keymap';

export interface NavigationPreferencesDialogProps {
  open: boolean;
  onClose(): void;
  navigation: NavigationPreferencesState;
  reverseWheelZoom?: boolean;
  onReverseWheelZoomChange?: (reverse: boolean) => void;
  mouseGestures?: MouseGesturePreferencesState;
  repeatShortcut?: RepeatShortcutPreferenceState;
  keymap?: KeymapPreferencesState;
  initialTab?: PreferencesDialogTab;
}

const ACTION_OPTIONS: ReadonlyArray<{ value: NavigationAction; labelKey: StudioI18nKey }> = Object.freeze([
  { value: 'orbit', labelKey: 'navPrefs.action.orbit' },
  { value: 'pan', labelKey: 'navPrefs.action.pan' },
  { value: 'zoom', labelKey: 'navPrefs.action.zoom' },
  { value: 'nothing', labelKey: 'navPrefs.action.nothing' },
]);

const ORBIT_AROUND_OPTIONS: ReadonlyArray<{ value: OrbitAroundMode; labelKey: StudioI18nKey; hintKey: StudioI18nKey }> = Object.freeze([
  { value: 'view-center', labelKey: 'navPrefs.orbitAround.viewCenter', hintKey: 'navPrefs.orbitAround.viewCenterHint' },
  { value: 'cursor-point', labelKey: 'navPrefs.orbitAround.cursorPoint', hintKey: 'navPrefs.orbitAround.cursorPointHint' },
  { value: 'origin', labelKey: 'navPrefs.orbitAround.origin', hintKey: 'navPrefs.orbitAround.originHint' },
]);

const VIEW_LOCK_AXES: ReadonlyArray<{ axis: keyof ViewAngleLock; labelKey: StudioI18nKey }> = Object.freeze([
  { axis: 'yaw', labelKey: 'navPrefs.axis.yaw' },
  { axis: 'pitch', labelKey: 'navPrefs.axis.pitch' },
  { axis: 'roll', labelKey: 'navPrefs.axis.roll' },
]);

const STANDARD_BUTTON_COMBOS: readonly Pick<ButtonMappingRule, 'button' | 'shift' | 'ctrl' | 'alt'>[] = [
  { button: 'left', alt: true },
  { button: 'left', shift: true, alt: true },
  { button: 'middle' },
  { button: 'middle', shift: true },
  { button: 'middle', ctrl: true },
  { button: 'middle', alt: true },
  { button: 'right' },
  { button: 'right', shift: true },
  { button: 'right', alt: true },
];

export interface NavigationPreferencesPanelProps {
  navigation: NavigationPreferencesState;
  reverseWheelZoom?: boolean;
  onReverseWheelZoomChange?: (reverse: boolean) => void;
}

const SIX_DOF_TRANSPORTS: ReadonlyArray<readonly [SixDofTransport, StudioI18nKey]> = Object.freeze([
  ['auto', 'v0524.nav.sixDofTransport.auto'],
  ['webhid', 'v0524.nav.sixDofTransport.webhid'],
  ['openaxis', 'v0524.nav.sixDofTransport.openaxis'],
]);

const RULE_SIX_DOF_SENS: NumericDraftRule = Object.freeze({ min: 0.1, max: 5, step: 0.1 });
const RULE_SIX_DOF_DEADZONE: NumericDraftRule = Object.freeze({ min: 0, max: 0.45, step: 0.02 });
const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

export function NavigationPreferencesPanel({
  navigation,
  reverseWheelZoom,
  onReverseWheelZoomChange,
}: NavigationPreferencesPanelProps) {
  const t = useStudioT();
  const { preferences } = navigation;
  const sixDof = preferences.sixDof ?? DEFAULT_SIX_DOF_PREFERENCES;
  const [draftButton, setDraftButton] = useState<MouseButtonName>('middle');
  const [draftShift, setDraftShift] = useState(false);
  const [draftCtrl, setDraftCtrl] = useState(false);
  const [draftAlt, setDraftAlt] = useState(false);
  const [draftAction, setDraftAction] = useState<NavigationAction>('pan');
  const [openAxisDraft, setOpenAxisDraft] = useState(sixDof.openAxisUrl);
  useEffect(() => {
    setOpenAxisDraft(sixDof.openAxisUrl);
  }, [sixDof.openAxisUrl]);

  const webHidAvailable = typeof navigator !== 'undefined' && 'hid' in navigator;
  const sixDofStatus = useSixDofRuntimeStatus();
  const openAxisValid = isValidOpenAxisUrl(openAxisDraft);
  const updateTracedPivot = (v: boolean) =>
    navigation.setTracedPivot ? navigation.setTracedPivot(v) : navigation.setPreferences(prev => ({ ...prev, tracedPivot: v }));
  const updateStopZoom = (v: boolean) =>
    navigation.setStopZoomAtModel ? navigation.setStopZoomAtModel(v) : navigation.setPreferences(prev => ({ ...prev, stopZoomAtModel: v }));
  const updateKeepHorizon = (v: boolean) =>
    navigation.setKeepHorizonLevel ? navigation.setKeepHorizonLevel(v) : navigation.setPreferences(prev => ({ ...prev, keepHorizonLevel: v }));
  const updateSixDof = (patch: Partial<SixDofPreferences>) =>
    navigation.setSixDof
      ? navigation.setSixDof(patch)
      : navigation.setPreferences(prev => ({ ...prev, sixDof: { ...(prev.sixDof ?? DEFAULT_SIX_DOF_PREFERENCES), ...patch } }));

  const presetDef = presetDefinitionOf(preferences.preset);
  const overrideMap = new Map<string, ButtonMappingRule>(
    preferences.overrides.map(o => [buttonRuleKey(normalizeButtonRule(o)), normalizeButtonRule(o)]),
  );

  // Merge active preset bindings, custom overrides, and common CAD combos into one deduplicated table.
  const rowMap = new Map<string, ButtonMappingRule>();
  for (const combo of STANDARD_BUTTON_COMBOS) {
    const norm = normalizeButtonRule({ ...combo, action: 'nothing' });
    rowMap.set(buttonRuleKey(norm), norm);
  }
  for (const rule of resolveEffectiveBindings(preferences)) {
    const norm = normalizeButtonRule(rule);
    rowMap.set(buttonRuleKey(norm), norm);
  }
  const rows = [...rowMap.values()];

  return (
    <div className="nav-prefs-body">
      <section className="nav-prefs-section" aria-label={t('navPrefs.presetSection')}>
        <div className="nav-prefs-head">
          <h4>{t('navPrefs.presetSection')}</h4>
          <span className="muted small">
            {t(`navPrefs.preset.${presetDef.id}.label` as StudioI18nKey)}{preferences.overrides.length > 0 ? ` (${t('navPrefs.customCount', { count: preferences.overrides.length })})` : ''}
          </span>
        </div>
        <div className="nav-preset-grid" role="radiogroup" aria-label={t('navPrefs.presetsAria')}>
          {NAVIGATION_PRESETS.map(p => {
            const active = preferences.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-label={t(`navPrefs.preset.${p.id}.label` as StudioI18nKey)}
                aria-checked={active}
                className={active ? 'nav-preset-card on' : 'nav-preset-card'}
                onClick={() => navigation.setPreset(p.id)}
              >
                <span className="nav-preset-name">{t(`navPrefs.preset.${p.id}.label` as StudioI18nKey)}</span>
                <span className="nav-preset-summary">{t(`navPrefs.preset.${p.id}.summary` as StudioI18nKey)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="nav-prefs-section nav-prefs-two-col" aria-label={t('navPrefs.orbitPanSection')}>
        <div className="nav-prefs-panel">
          <h4>{t('navPrefs.orbitPanSection')}</h4>
          <label className="nav-check-row">
            <Checkbox
              checked={preferences.freeOrbit}
              onCheckedChange={checked => navigation.setFreeOrbit(checked)}
            />
            <span>
              <b>{t('navPrefs.freeOrbit')}</b>
              <small className="muted">{t('navPrefs.freeOrbitDesc')}</small>
            </span>
          </label>
          <label className="nav-check-row">
            <Checkbox
              checked={preferences.spaceToPan}
              onCheckedChange={checked => navigation.setSpaceToPan(checked)}
            />
            <span>
              <b>{t('navPrefs.spaceToPan')}</b>
              <small className="muted">{t('navPrefs.spaceToPanDesc')}</small>
            </span>
          </label>
          <label className="nav-check-row">
            <Checkbox
              aria-label={t('navPrefs.autoLookAtSketch')}
              checked={preferences.autoLookAtSketch}
              onCheckedChange={checked => navigation.setAutoLookAtSketch(checked)}
            />
            <span>
              <b>{t('navPrefs.autoLookAtSketch')}</b>
              <small className="muted">{t('navPrefs.autoLookAtSketchDesc')}</small>
            </span>
          </label>
          {onReverseWheelZoomChange && (
            <label className="nav-check-row">
              <Checkbox
                checked={Boolean(reverseWheelZoom)}
                onCheckedChange={checked => onReverseWheelZoomChange(checked)}
              />
              <span>
                <b>{t('navPrefs.reverseWheelZoom')}</b>
                <small className="muted">{t('navPrefs.reverseWheelZoomDesc')}</small>
              </span>
            </label>
          )}
          {!navigation.persistent && (
            <p className="muted small">{t('navPrefs.sessionOnly')}</p>
          )}
        </div>

        <div className="nav-prefs-panel">
          <h4>{t('navPrefs.orbitAround')}</h4>
          <div className="nav-segmented" role="radiogroup" aria-label={t('navPrefs.orbitAround')}>
            {ORBIT_AROUND_OPTIONS.map(opt => {
              const active = preferences.orbitAround === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={active ? 'chip on' : 'chip'}
                  title={t(opt.hintKey)}
                  onClick={() => navigation.setOrbitAround(opt.value)}
                >
                  {t(opt.labelKey)}
                </button>
              );
            })}
          </div>

          <h4 style={{ marginTop: 10 }}>{t('navPrefs.viewAngleLock')}</h4>
          <div className="nav-lock-row" role="group" aria-label={t('navPrefs.viewAngleLock')}>
            {VIEW_LOCK_AXES.map(item => (
              <label key={item.axis} className="nav-lock-pill">
                <Checkbox
                  checked={preferences.viewAngleLock[item.axis]}
                  onCheckedChange={checked => navigation.setViewAngleLock(item.axis, checked)}
                />
                <span>{t(item.labelKey)}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

      <section className="nav-prefs-section nav-prefs-two-col" aria-label={t('v0524.nav.surfaceSection')} data-nav-v0524-section="true">
        <div className="nav-prefs-panel" data-nav-surface-panel="true">
          <h4>{t('v0524.nav.surfaceSection')}</h4>
          <label className="nav-check-row">
            <Checkbox
              aria-label={t('v0524.nav.tracedPivot')}
              data-nav-traced-pivot="true"
              checked={preferences.tracedPivot ?? true}
              onCheckedChange={checked => updateTracedPivot(Boolean(checked))}
            />
            <span>
              <b>{t('v0524.nav.tracedPivot')}</b>
              <small className="muted">{t('v0524.nav.tracedPivotDesc')}</small>
            </span>
          </label>
          <label className="nav-check-row">
            <Checkbox
              aria-label={t('v0524.nav.stopZoomAtModel')}
              data-nav-stop-zoom="true"
              checked={preferences.stopZoomAtModel ?? true}
              onCheckedChange={checked => updateStopZoom(Boolean(checked))}
            />
            <span>
              <b>{t('v0524.nav.stopZoomAtModel')}</b>
              <small className="muted">{t('v0524.nav.stopZoomAtModelDesc')}</small>
            </span>
          </label>
          <label className="nav-check-row">
            <Checkbox
              aria-label={t('v0524.nav.keepHorizonLevel')}
              data-nav-keep-horizon="true"
              checked={preferences.keepHorizonLevel ?? true}
              onCheckedChange={checked => updateKeepHorizon(Boolean(checked))}
            />
            <span>
              <b>{t('v0524.nav.keepHorizonLevel')}</b>
              <small className="muted">{t('v0524.nav.keepHorizonLevelDesc')}</small>
            </span>
          </label>
        </div>

        <div className="nav-prefs-panel" data-nav-six-dof-panel="true">
          <h4>{t('v0524.nav.sixDofTitle')}</h4>
          <label className="nav-check-row">
            <Checkbox
              aria-label={t('v0524.nav.sixDofEnable')}
              data-six-dof-enabled="true"
              checked={sixDof.enabled}
              onCheckedChange={checked => updateSixDof({ enabled: Boolean(checked) })}
            />
            <span>
              <b>{t('v0524.nav.sixDofEnable')}</b>
              <small className="muted">{t('v0524.nav.sixDofEnableDesc')}</small>
            </span>
          </label>
          <p className="muted small" data-six-dof-webhid-status={webHidAvailable ? 'ready' : 'unavailable'}>
            {webHidAvailable ? t('v0524.nav.sixDofWebHidReady') : t('v0524.nav.sixDofWebHidUnavailable')}
          </p>
          {sixDof.enabled && (
            <div className="flex items-center justify-between gap-2 pt-0.5" data-six-dof-live-status={sixDofStatus.connectionState}>
              <span className="text-[11.5px] font-medium text-foreground">
                {sixDofStatus.connectionState === 'connected'
                  ? t('v0524.nav.sixDofStatusConnected', { name: sixDofStatus.activeDeviceName ?? '6-DoF' })
                  : sixDofStatus.connectionState === 'connecting'
                    ? t('v0524.nav.sixDofStatusConnecting')
                    : sixDofStatus.connectionState === 'error'
                      ? t('v0524.nav.sixDofStatusError')
                      : t('v0524.nav.sixDofStatusWaiting')}
              </span>
              {webHidAvailable && sixDof.transport !== 'openaxis' && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-six-dof-pair-webhid="true"
                  className="h-6 shrink-0 px-2 text-[11px]"
                  onClick={() => void requestSixDofWebHidPairing()}
                >
                  {t('v0524.nav.sixDofPairWebHid')}
                </Button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[12px] font-medium text-muted-foreground">{t('v0524.nav.sixDofTransport')}</span>
            <div
              className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
              role="group"
              aria-label={t('v0524.nav.sixDofTransport')}
            >
              {SIX_DOF_TRANSPORTS.map(([tr, key]) => (
                <Button
                  key={tr}
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-pressed={sixDof.transport === tr}
                  data-six-dof-transport={tr}
                  className={`h-6 rounded px-2 text-[11.5px] ${sixDof.transport === tr ? SEG_ACTIVE : SEG_IDLE}`}
                  onClick={() => updateSixDof({ transport: tr })}
                >
                  {t(key)}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
              <span>{t('v0524.nav.sixDofTransSens')}</span>
              <NumericDraftInput
                key="six-dof-trans"
                commitOnChange
                ariaLabel={t('v0524.nav.sixDofTransSens')}
                dataAttr={{ 'data-six-dof-trans-sens': 'true' }}
                value={sixDof.translationSensitivity}
                rule={RULE_SIX_DOF_SENS}
                className="h-7 px-1.5 text-right font-mono text-[12px]"
                onCommit={v => updateSixDof({ translationSensitivity: v })}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
              <span>{t('v0524.nav.sixDofRotSens')}</span>
              <NumericDraftInput
                key="six-dof-rot"
                commitOnChange
                ariaLabel={t('v0524.nav.sixDofRotSens')}
                dataAttr={{ 'data-six-dof-rot-sens': 'true' }}
                value={sixDof.rotationSensitivity}
                rule={RULE_SIX_DOF_SENS}
                className="h-7 px-1.5 text-right font-mono text-[12px]"
                onCommit={v => updateSixDof({ rotationSensitivity: v })}
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[11.5px] text-muted-foreground">
              <span>{t('v0524.nav.sixDofDeadzone')}</span>
              <NumericDraftInput
                key="six-dof-deadzone"
                commitOnChange
                ariaLabel={t('v0524.nav.sixDofDeadzone')}
                dataAttr={{ 'data-six-dof-deadzone': 'true' }}
                value={sixDof.deadzone}
                rule={RULE_SIX_DOF_DEADZONE}
                className="h-7 px-1.5 text-right font-mono text-[12px]"
                onCommit={v => updateSixDof({ deadzone: v })}
              />
            </label>
          </div>

          <label className="nav-check-row pt-1">
            <Checkbox
              aria-label={t('v0524.nav.sixDofInvertZoom')}
              data-six-dof-invert-zoom="true"
              checked={sixDof.invertZoom}
              onCheckedChange={checked => updateSixDof({ invertZoom: Boolean(checked) })}
            />
            <span>
              <b>{t('v0524.nav.sixDofInvertZoom')}</b>
            </span>
          </label>

          {sixDof.transport !== 'webhid' && (
            <label className="flex flex-col gap-1 pt-1 text-[11.5px] text-muted-foreground">
              <span>{t('v0524.nav.sixDofOpenAxisUrl')}</span>
              <Input
                type="text"
                aria-label={t('v0524.nav.sixDofOpenAxisUrl')}
                data-six-dof-openaxis-url="true"
                value={openAxisDraft}
                className="h-7 px-2 font-mono text-[12px]"
                onChange={e => {
                  const next = e.target.value;
                  setOpenAxisDraft(next);
                  if (isValidOpenAxisUrl(next)) updateSixDof({ openAxisUrl: next.trim() });
                }}
              />
              {!openAxisValid && (
                <span role="alert" className="text-[11px] text-destructive">
                  {t('v0524.nav.sixDofInvalidUrl')}
                </span>
              )}
            </label>
          )}
        </div>
      </section>

      <section className="nav-prefs-section" aria-label={t('navPrefs.mappingsSection')}>
        <div className="nav-prefs-head">
          <h4>{t('navPrefs.mappingsSection')}</h4>
          {preferences.overrides.length > 0 && (
            <Button variant="ghost" size="xs" onClick={navigation.resetOverrides}>
              {t('navPrefs.resetOverrides')}
            </Button>
          )}
        </div>

        <div className="nav-bindings-list pb-6">
          {rows.map(rule => {
            const key = buttonRuleKey(rule);
            const overridden = overrideMap.has(key);
            const comboLabel = formatButtonRuleCombo(rule);
            return (
              <div key={key} className={overridden ? 'nav-binding-row overridden' : 'nav-binding-row'}>
                <span className="mono nav-binding-combo">
                  {comboLabel}
                  {overridden && <em className="nav-override-tag">{t('navPrefs.customBadge')}</em>}
                </span>
                <Select
                  value={rule.action}
                  onValueChange={v => navigation.setButtonOverride({
                    ...rule,
                    action: v as NavigationAction,
                  })}
                >
                  <SelectTrigger className="nav-action-select" aria-label={`Action for ${comboLabel}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTION_OPTIONS.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{t(opt.labelKey)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline" size="xs"
                  disabled={!overridden}
                  onClick={() => navigation.clearButtonOverride(rule)}
                  title={t('navPrefs.revertTip')}
                >
                  {t('navPrefs.reset')}
                </Button>
              </div>
            );
          })}
        </div>

        <div className="nav-override-builder" aria-label={t('navPrefs.applyOverride')}>
          <Select
            value={draftButton}
            onValueChange={v => setDraftButton(v as MouseButtonName)}
          >
            <SelectTrigger aria-label={t('navPrefs.overrideButtonAria')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="left">{t('navPrefs.button.left')}</SelectItem>
              <SelectItem value="middle">{t('navPrefs.button.middle')}</SelectItem>
              <SelectItem value="right">{t('navPrefs.button.right')}</SelectItem>
            </SelectContent>
          </Select>
          <label className="nav-mod-check">
            <Checkbox checked={draftShift} onCheckedChange={checked => setDraftShift(checked)} />
            <span>Shift</span>
          </label>
          <label className="nav-mod-check">
            <Checkbox checked={draftCtrl} onCheckedChange={checked => setDraftCtrl(checked)} />
            <span>Ctrl</span>
          </label>
          <label className="nav-mod-check">
            <Checkbox checked={draftAlt} onCheckedChange={checked => setDraftAlt(checked)} />
            <span>Alt</span>
          </label>
          <Select
            value={draftAction}
            onValueChange={v => setDraftAction(v as NavigationAction)}
          >
            <SelectTrigger aria-label={t('navPrefs.overrideActionAria')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACTION_OPTIONS.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>{t(opt.labelKey)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="xs"
            onClick={() => navigation.setButtonOverride({
              button: draftButton,
              shift: draftShift,
              ctrl: draftCtrl,
              alt: draftAlt,
              action: draftAction,
            })}
          >
            {t('navPrefs.applyOverride')}
          </Button>
        </div>
      </section>
    </div>
  );
}

export function NavigationPreferencesDialog({
  open,
  onClose,
  navigation,
  reverseWheelZoom,
  onReverseWheelZoomChange,
  mouseGestures,
  repeatShortcut,
  keymap,
  initialTab = 'navigation',
}: NavigationPreferencesDialogProps) {
  const t = useStudioT();
  const [activeTab, setActiveTab] = useState<PreferencesDialogTab>(initialTab);
  useEffect(() => {
    if (!open) return;
    if (initialTab === 'keymap' && keymap) setActiveTab('keymap');
    else if (initialTab === 'gestures' && mouseGestures) setActiveTab('gestures');
    else setActiveTab('navigation');
  }, [open, initialTab, mouseGestures, keymap]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.code === 'Escape' || event.key === 'Escape') && !event.defaultPrevented) {
        if (document.querySelector('[data-slot="select-content"][data-state="open"], [data-slot="popover-content"][data-state="open"], [role="listbox"]')) {
          return;
        }
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const showGestures = Boolean(mouseGestures) && activeTab === 'gestures';
  const showKeymap = Boolean(keymap) && activeTab === 'keymap';

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent
        role="dialog"
        aria-modal="true"
        className="card help nav-prefs-dialog"
        aria-label={t('navPrefs.title')}
        overlayClassName="help-scrim bg-black/35"
        onEscapeKeyDown={event => {
          if (document.querySelector('[data-slot="select-content"][data-state="open"], [data-slot="popover-content"][data-state="open"], [role="listbox"]')) {
            event.preventDefault();
          }
        }}
      >
        <div className="card-title">
          <DialogTitle className="text-[16px] font-semibold tracking-tight text-foreground">
            {showKeymap ? t('navPrefs.titleKeymap') : showGestures ? t('navPrefs.titleGestures') : t('navPrefs.title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('navPrefs.dialogDescription')}
          </DialogDescription>
          <Button
            variant="ghost"
            size="xs"
            onClick={onClose}
            aria-label={t('navPrefs.closeAria')}
            title={t('navPrefs.closeTip')}
          >
            <Icon name="close" small />
          </Button>
        </div>
        {(mouseGestures || keymap) && (
          <div className="nav-segmented prefs-dialog-tabs" role="tablist" aria-label={t('navPrefs.tabsAria')}>
            <Button
              type="button"
              variant={activeTab === 'navigation' ? 'secondary' : 'ghost'}
              size="xs"
              role="tab"
              aria-selected={activeTab === 'navigation'}
              className={activeTab === 'navigation' ? 'chip on h-[30px] border border-primary/50 bg-primary/15 px-3 text-[13px] font-semibold text-foreground' : 'chip h-[30px] px-3 text-[13px] font-medium text-[var(--text-2)]'}
              onClick={() => setActiveTab('navigation')}
            >
              {t('navPrefs.tabNavigation')}
            </Button>
            {mouseGestures && (
              <Button
                type="button"
                variant={activeTab === 'gestures' ? 'secondary' : 'ghost'}
                size="xs"
                role="tab"
                aria-selected={activeTab === 'gestures'}
                className={activeTab === 'gestures' ? 'chip on h-[30px] border border-primary/50 bg-primary/15 px-3 text-[13px] font-semibold text-foreground' : 'chip h-[30px] px-3 text-[13px] font-medium text-[var(--text-2)]'}
                onClick={() => setActiveTab('gestures')}
              >
                {t('navPrefs.tabGestures')}
              </Button>
            )}
            {keymap && (
              <Button
                type="button"
                variant={activeTab === 'keymap' ? 'secondary' : 'ghost'}
                size="xs"
                role="tab"
                aria-selected={activeTab === 'keymap'}
                className={activeTab === 'keymap' ? 'chip on h-[30px] border border-primary/50 bg-primary/15 px-3 text-[13px] font-semibold text-foreground' : 'chip h-[30px] px-3 text-[13px] font-medium text-[var(--text-2)]'}
                onClick={() => setActiveTab('keymap')}
              >
                {t('navPrefs.tabKeymap')}
              </Button>
            )}
          </div>
        )}
        {showKeymap && keymap ? (
          <KeymapPreferencesPanel keymap={keymap} />
        ) : showGestures && mouseGestures ? (
          <MouseGesturePreferencesPanel
            mouseGestures={mouseGestures}
            navigation={navigation}
            repeatShortcut={repeatShortcut}
          />
        ) : (
          <NavigationPreferencesPanel
            navigation={navigation}
            reverseWheelZoom={reverseWheelZoom}
            onReverseWheelZoomChange={onReverseWheelZoomChange}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
