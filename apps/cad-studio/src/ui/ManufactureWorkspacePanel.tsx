import { useState, type ComponentProps } from 'react';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { classifyCommandPrereq } from '../app/commandPrereq';
import { studioCommandAvailability } from '../app/starterCatalogs';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { commands, type Command, type Ctx, type Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { ThreeMfObjectsMode } from '@barocss/cad-model/mfg';
import { Button } from '@/components/ui/button';
import { CheckboxField, FieldRow } from '@/components/ui/fields';
import { PanelCard, PanelHeader, StatusBanner } from '@/components/ui/panel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MANUFACTURE_TABS, type ManufactureTab } from '../app/workspaceIa';
import {
  SLICER_PRESETS,
  buildSlicerHandoffUri,
  type SlicerHandoffConfig,
  type SlicerHandoffRecord,
  type SlicerId,
  type SlicerHandoffFormat,
} from '../files/slicerHandoff';
import { detectStockThroughCutViolations } from '../cam/camCutParamValidation';
import { readDocCamOperations, readDocCostQuote, readDocStockHeightMm, type DocCam25dConfig } from '../cam/camDocSetup';
import { CamPanel } from '../viewport/CamPanel';
import { PrintPanel } from '../viewport/PrintPanel';
import { TpmsLatticePanel } from './TpmsLatticePanel';
import { MultiPlate3mfCard } from './MultiPlate3mfCard';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import type { MapKind } from '../viewport/scalarMaps';
import { Icon } from './atoms';
import { commandIconName } from './commandIcons';
import { localizedCommandTooltipLabel } from './commandI18n';
import {
  DEFAULT_MANUFACTURE_COST_QUOTE,
  ManufactureCostDfmPanel,
  type ManufactureCostQuoteState,
} from './ManufactureCostDfmPanel';
import { ManufactureCamAdvancedPanel } from './ManufactureCamAdvancedPanel';
import { CamToolpath25dSection } from './CamToolpath25dSection';
import { FrameStandardCatalogSection } from './FrameStandardCatalogSection';
import { VCarvePlannerCard } from './VCarvePlannerCard';

export interface ManufactureWorkspacePanelProps {
  tab: ManufactureTab;
  onTab(tab: ManufactureTab): void;
  doc: StudioDoc;
  bodies: readonly BodyResult[];
  ctx: Ctx;
  onStartCommand(command: Command): void;
  onOpenDesign?(): void;
  onOpenAssemble?(): void;
  print: ComponentProps<typeof PrintPanel>;
  cam: ComponentProps<typeof CamPanel>;
  exports: {
    threeMf(): void;
    stl(): void;
    threeMfObjectsMode?: ThreeMfObjectsMode;
    onThreeMfObjectsMode?(mode: ThreeMfObjectsMode): void;
    threeMfEmbedThumbnail?: boolean;
    onThreeMfEmbedThumbnail?(embed: boolean): void;
    slicer?: {
      config: SlicerHandoffConfig;
      busy: boolean;
      lastHandoff: SlicerHandoffRecord | null;
      fileName: string;
      onConfig(patch: Partial<SlicerHandoffConfig>): void;
      onSend(): void;
    };
  };
  sheet: {
    openFlatPattern(): void;
    hasSheetBody: boolean;
  };
  frame: {
    openCutList(): void;
    hasFrameBody: boolean;
  };
  mould: {
    mapKind: MapKind | 'parting' | 'halves' | null;
    onMapKind(kind: MapKind | 'parting' | 'halves' | null): void;
    hasPull: boolean;
    pull?: readonly [number, number, number] | null;
    onSetPull?: (pull: [number, number, number] | null) => void;
  };
  onFocusFinding?: (
    selection: Selection,
    bounds?: { readonly min: [number, number, number]; readonly max: [number, number, number] },
  ) => void;
  onCommitCam25d?: (next: DocCam25dConfig) => void;
  onCommitCostQuote?: (next: ManufactureCostQuoteState) => void;
}

const SHEET_METAL_RULES = Object.freeze([
  Object.freeze({ id: 'al5052-20', label: 'AL5052 · 2.0 mm', thicknessMm: 2.0, kFactor: 0.44, bendRadiusMm: 2.0 }),
  Object.freeze({ id: 'spcc-15', label: 'SPCC Steel · 1.5 mm', thicknessMm: 1.5, kFactor: 0.40, bendRadiusMm: 1.5 }),
  Object.freeze({ id: 'sus304-12', label: 'SUS304 · 1.2 mm', thicknessMm: 1.2, kFactor: 0.45, bendRadiusMm: 1.8 }),
  Object.freeze({ id: 'al6061-30', label: 'AL6061 · 3.0 mm', thicknessMm: 3.0, kFactor: 0.42, bendRadiusMm: 4.5 }),
] as const);

const SHEET_SECONDARY_IDS = Object.freeze([
  'sheet-flange', 'sheet-bend', 'sheet-hem', 'sheet-jog', 'sheet-path-flange', 'sheet-lofted-flange',
  'sheet-gusset', 'sheet-bead', 'sheet-louver', 'sheet-bridge-lance', 'sheet-extruded-hole',
  'sheet-knockout', 'sheet-card-guide', 'sheet-half-shear', 'sheet-lance-tab', 'sheet-flat-cut',
  'sheet-dimple', 'sheet-perforate', 'sheet-corner-relief', 'tab-and-slot', 'finger-joint', 'dogbone',
] as const);

function SheetMetalManufactureSection({
  ctx,
  sheet,
  onStartCommand,
}: {
  readonly ctx: Ctx;
  readonly sheet: { openFlatPattern(): void; hasSheetBody: boolean };
  readonly onStartCommand: (command: Command) => void;
}) {
  const t = useStudioT();
  const [ruleId, setRuleId] = useState<string>(SHEET_METAL_RULES[0].id);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);
  const activeRule = SHEET_METAL_RULES.find(r => r.id === ruleId) ?? SHEET_METAL_RULES[0];
  const convertCmd = findCmd('sheet-convert');
  const plateCmd = findCmd('sheet-plate');
  const profileCmd = findCmd('sheet-profile');
  const convertAvail = convertCmd ? convertCmd.available(ctx) : { ok: false, reason: 'Unavailable' };
  const plateAvail = plateCmd ? plateCmd.available(ctx) : { ok: false, reason: 'Unavailable' };

  return (
    <div className="mfg-section" role="tabpanel" aria-label={t('mfg.sheet.panelAria')}>
      <PanelCard className="flex flex-col gap-1.5" data-sheet-metal-rule-bar="true" aria-label={t('mfg.sheet.ruleTitle')}>
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-foreground">
            {t('mfg.sheet.ruleTitle')}
          </span>
          <Select
            value={ruleId}
            onValueChange={v => setRuleId(v)}
          >
            <SelectTrigger
              aria-label={t('mfg.sheet.ruleAria')}
              className="h-6 max-w-[155px] text-[10.5px]"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SHEET_METAL_RULES.map(rule => (
                <SelectItem key={rule.id} value={rule.id} className="text-[11px]">{rule.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded border border-border/60 bg-background/60 px-2 py-1 font-mono text-[10px]">
          <span>t = {activeRule.thicknessMm.toFixed(1)} mm</span>
          <span className="text-center">K = {activeRule.kFactor.toFixed(2)}</span>
          <span className="text-right">R = {activeRule.bendRadiusMm.toFixed(1)} mm</span>
        </div>
      </PanelCard>

      {sheet.hasSheetBody ? (
        <>
          <div className="mfg-actions-row">
            <Button size="sm" variant="default" onClick={sheet.openFlatPattern}>
              <Icon name="square_foot" small /> {t('mfg.sheet.flatPattern')}
            </Button>
          </div>
          <QuickCommandButtons
            ids={['sheet-plate', 'sheet-profile', 'sheet-convert', ...SHEET_SECONDARY_IDS]}
            ctx={ctx}
            onStart={onStartCommand}
          />
        </>
      ) : (
        <PanelCard className="flex flex-col gap-2" data-sheet-metal-onboarding="true" aria-label={t('mfg.sheet.onboardingTitle')}>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-foreground">
              {t('mfg.sheet.onboardingTitle')}
            </span>
            <span className="text-[11px] leading-snug text-muted-foreground">
              {t('mfg.sheet.onboardingBody')}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {convertCmd && (
              <Button
                type="button"
                size="sm"
                variant="default"
                data-sheet-cta-convert="true"
                disabled={!convertAvail.ok}
                title={convertAvail.ok ? convertCmd.hint ?? t('mfg.sheet.convertHint') : convertAvail.reason}
                onClick={() => onStartCommand(convertCmd)}
              >
                {t('mfg.sheet.convertCta')}
              </Button>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              {plateCmd && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-sheet-cta-plate="true"
                  disabled={!plateAvail.ok}
                  title={plateAvail.ok ? plateCmd.hint ?? t('mfg.sheet.newPlateHint') : plateAvail.reason}
                  onClick={() => onStartCommand(plateCmd)}
                >
                  {t('mfg.sheet.newPlateCta')}
                </Button>
              )}
              {profileCmd && (
                <Button
                  type="button"
                  size="sm"
                  variant={!convertAvail.ok && !plateAvail.ok ? 'default' : 'outline'}
                  disabled={!profileCmd.available(ctx).ok}
                  onClick={() => onStartCommand(profileCmd)}
                >
                  {t('mfg.sheet.profileCta')}
                </Button>
              )}
            </div>
          </div>
          <div className="border-t border-border/50 pt-1.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-auto w-full min-w-0 justify-between gap-1.5 whitespace-normal py-1 text-left text-[10.5px] text-muted-foreground"
              aria-expanded={showAdvancedTools}
              onClick={() => setShowAdvancedTools(v => !v)}
            >
              <span className="min-w-0 flex-1 break-words">{t('mfg.sheet.opsToggle', { count: SHEET_SECONDARY_IDS.length })}</span>
              <span className="shrink-0 whitespace-nowrap">{showAdvancedTools ? t('mfg.sheet.hide') : t('mfg.sheet.show')}</span>
            </Button>
            {showAdvancedTools && (
              <div className="mt-1.5">
                <QuickCommandButtons ids={SHEET_SECONDARY_IDS} ctx={ctx} onStart={onStartCommand} />
              </div>
            )}
          </div>
        </PanelCard>
      )}
    </div>
  );
}

const findCmd = (id: string) => commands.find(c => c.id === id);

function QuickCommandButtons({
  ids,
  ctx,
  onStart,
}: {
  ids: readonly string[];
  ctx: Ctx;
  onStart(command: Command): void;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  return (
    <div className="mfg-cmd-grid">
      {ids.map(id => {
        const cmd = findCmd(id);
        if (!cmd) return null;
        const avail = studioCommandAvailability(cmd, ctx);
        const label = localizedCommandTooltipLabel(cmd, t);
        const prereq = !avail.ok && (avail.prereq || avail.reason) ? classifyCommandPrereq(avail.prereq ?? avail.reason, locale) : null;
        return (
          <Button
            key={id}
            size="sm"
            variant="outline"
            disabled={!avail.ok}
            title={avail.ok ? cmd.hint ?? label : (prereq ? prereq.reason : avail.reason)}
            className="mfg-cmd-btn"
            onClick={() => onStart(cmd)}
          >
            <Icon name={commandIconName(cmd.id, cmd.icon)} small />
            <span>{label}</span>
          </Button>
        );
      })}
    </div>
  );
}

/**
 * Single-purpose Manufacture Workspace Inspector (#934):
 * Consolidates 3D Print / 3MF / Hollow / Lattice / Bed-Split, Sheet Metal Flat Pattern,
 * Frame Cut-List, Mould/Casting, and CAM (badged Beta Preview · Not for Production).
 */
const MFG_TAB_I18N_KEY: Readonly<Record<ManufactureTab, StudioI18nKey>> = Object.freeze({
  print: 'mfg.tab.print',
  sheet: 'mfg.tab.sheet',
  frame: 'mfg.tab.frame',
  mould: 'mfg.tab.mould',
  cam: 'mfg.tab.cam',
  cost: 'mfg.tab.cost',
});

export function ManufactureWorkspacePanel({
  tab,
  onTab,
  doc,
  bodies,
  ctx,
  onStartCommand,
  onOpenDesign,
  onOpenAssemble,
  print,
  cam,
  exports,
  sheet,
  frame,
  mould,
  onFocusFinding,
  onCommitCam25d,
  onCommitCostQuote,
}: ManufactureWorkspacePanelProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [localCostQuote, setLocalCostQuote] = useState<ManufactureCostQuoteState>(DEFAULT_MANUFACTURE_COST_QUOTE);
  const costQuote = readDocCostQuote(doc) ?? localCostQuote;
  const handleCostQuoteChange = (patch: Partial<ManufactureCostQuoteState>) => {
    const next: ManufactureCostQuoteState = { ...costQuote, ...patch };
    if (onCommitCostQuote) {
      onCommitCostQuote(next);
    } else {
      setLocalCostQuote(next);
    }
  };
  const [showAllDomains, setShowAllDomains] = useState(false);
  const [showAdvancedCam, setShowAdvancedCam] = useState(false);
  const [showTpmsLattice, setShowTpmsLattice] = useState(false);

  const visibleTabs = MANUFACTURE_TABS.filter(item => {
    if (showAllDomains || tab === item.id) return true;
    if (item.id === 'sheet') return sheet.hasSheetBody;
    if (item.id === 'frame') return frame.hasFrameBody;
    if (item.id === 'mould') return mould.hasPull;
    return true;
  });
  const hiddenDomainCount = MANUFACTURE_TABS.length - visibleTabs.length;
  const tabCols = Math.min(3, Math.max(1, visibleTabs.length));

  return (
    <aside className="card props mfg-panel" aria-label={t('mfg.panel.title')} data-manufacture-panel>
      <div className="card-title">
        <span>{t('mfg.panel.title')}</span>
        {tab === 'cam' && <span className="mfg-beta-pill">Beta</span>}
      </div>

      <div
        className="mfg-tabs"
        role="tablist"
        aria-label={t('mfg.panel.title')}
        style={{ display: 'grid', gridTemplateColumns: `repeat(${tabCols}, minmax(0, 1fr))`, gap: 4 }}
      >
        {visibleTabs.map(item => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-label={t(MFG_TAB_I18N_KEY[item.id])}
              aria-selected={active}
              className={'mfg-tab' + (active ? ' on' : '')}
              onClick={() => onTab(item.id)}
            >
              <span>{t(MFG_TAB_I18N_KEY[item.id])}</span>
              {item.badge && <span className="mfg-beta-pill">{item.badge}</span>}
            </button>
          );
        })}
      </div>
      {(hiddenDomainCount > 0 || showAllDomains) && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="mt-1 w-full justify-between text-[10.5px] text-muted-foreground"
          data-mfg-more-domains="true"
          aria-expanded={showAllDomains}
          onClick={() => setShowAllDomains(prev => !prev)}
        >
          <span>
            {showAllDomains
              ? t('mfg.domains.hide')
              : t('mfg.domains.more', { count: hiddenDomainCount })}
          </span>
          <span>{showAllDomains ? t('mfg.sheet.hide') : t('mfg.sheet.show')}</span>
        </Button>
      )}
      {Boolean(doc.instances?.some(i => !i.hidden)) && (
        <PanelCard className="mt-1.5 flex flex-col gap-1.5" data-mfg-assembly-context="true">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-foreground">
              {t('mfg.assemblyContextTitle', { count: doc.instances?.filter(i => !i.hidden).length ?? 0 })}
            </span>
          </div>
          <p className="text-[11.5px] leading-snug text-muted-foreground">
            {t('mfg.assemblyContextDesc')}
          </p>
          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            {onOpenDesign && (
              <Button type="button" size="xs" variant="default" data-mfg-open-design="true" onClick={onOpenDesign}>
                {t('mfg.openPartStudioCta')}
              </Button>
            )}
            {onOpenAssemble && (
              <Button type="button" size="xs" variant="outline" data-mfg-open-assemble="true" onClick={onOpenAssemble}>
                {t('mfg.returnAssembleCta')}
              </Button>
            )}
          </div>
        </PanelCard>
      )}

      {tab === 'print' && (
        <div className="mfg-section" role="tabpanel" aria-label={t('mfg.tab.print')}>
          <QuickCommandButtons ids={['hollow', 'lattice', 'split-bed']} ctx={ctx} onStart={onStartCommand} />
          <div className="mfg-actions-row">
            <Button size="sm" variant="default" onClick={exports.threeMf}>
              <Icon name="download" small /> {t('mfg.print.export3mf')}
            </Button>
            <Button size="sm" variant="outline" onClick={exports.stl}>
              <Icon name="download" small /> STL
            </Button>
          </div>
          {(exports.onThreeMfObjectsMode || exports.onThreeMfEmbedThumbnail) && (
            <PanelCard aria-label="3MF options">
              {exports.onThreeMfObjectsMode && (
                <FieldRow label={t('mfg.print.threeMfObjects')}>
                  <Select
                    value={exports.threeMfObjectsMode ?? 'body'}
                    onValueChange={v => exports.onThreeMfObjectsMode!(v as ThreeMfObjectsMode)}
                  >
                    <SelectTrigger
                      className="w-full min-w-0"
                      aria-label={t('mfg.print.threeMfObjects')}
                      size="sm"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="body">{t('mfg.print.perBody')}</SelectItem>
                      <SelectItem value="component">{t('mfg.print.componentMultiMat')}</SelectItem>
                    </SelectContent>
                  </Select>
                </FieldRow>
              )}
              {exports.onThreeMfEmbedThumbnail && (
                <CheckboxField
                  label={t('mfg.print.threeMfThumb')}
                  aria-label={t('mfg.print.threeMfThumb')}
                  checked={exports.threeMfEmbedThumbnail ?? true}
                  onChange={e => exports.onThreeMfEmbedThumbnail!(e.target.checked)}
                />
              )}
            </PanelCard>
          )}
          {exports.slicer && (() => {
            const { config, busy: slicerBusy, lastHandoff, fileName, onConfig, onSend } = exports.slicer!;
            const uriPreview = buildSlicerHandoffUri(config, `${fileName}.${config.format}`);
            return (
              <PanelCard aria-label={t('mfg.print.sendToSlicer')}>
                <PanelHeader title={t('mfg.print.sendToSlicer')} />
                <FieldRow label={t('mfg.print.slicerApp')}>
                  <Select
                    value={config.slicer}
                    disabled={slicerBusy}
                    onValueChange={value => onConfig({ slicer: value as SlicerId })}
                  >
                    <SelectTrigger className="w-full min-w-0" aria-label={t('mfg.print.slicerApp')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SLICER_PRESETS.map(preset => (
                        <SelectItem key={preset.id} value={preset.id}>{preset.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FieldRow>
                <FieldRow label={t('mfg.print.package')}>
                  <Select
                    value={config.format}
                    disabled={slicerBusy}
                    onValueChange={value => onConfig({ format: value as SlicerHandoffFormat })}
                  >
                    <SelectTrigger
                      className="w-full min-w-0"
                      aria-label={t('mfg.print.package')}
                      title={t('mfg.print.packageTip')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="3mf">{t('mfg.print.package3mf')}</SelectItem>
                      <SelectItem value="stl">{t('mfg.print.packageStl')}</SelectItem>
                    </SelectContent>
                  </Select>
                </FieldRow>
                <CheckboxField
                  label={t('mfg.print.autoLaunchUri')}
                  title="Attempt custom protocol URI launch in addition to downloading the oriented file"
                  aria-label={t('mfg.print.autoLaunchUri')}
                  checked={config.autoLaunchUri}
                  disabled={slicerBusy}
                  onChange={e => onConfig({ autoLaunchUri: e.target.checked })}
                />
                <details className="text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer select-none hover:text-foreground">
                    {t('mfg.print.uriDetails')}
                  </summary>
                  <div className="mt-1 break-all font-mono text-[10.5px]" aria-label="Slicer URI preview" title={uriPreview}>
                    {uriPreview}
                  </div>
                </details>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="default" disabled={slicerBusy} onClick={onSend}>
                    <Icon name="print" small /> {slicerBusy ? t('mfg.print.preparing') : t('mfg.print.sendToSlicer')}
                  </Button>
                </div>
                {lastHandoff && (
                  <StatusBanner tone="ok" aria-label="Last slicer handoff">
                    {t(lastHandoff.orientedToBed ? 'mfg.print.slicerPreparedBed' : 'mfg.print.slicerPrepared', {
                      fileName: lastHandoff.fileName,
                      slicer: lastHandoff.slicerLabel,
                    })}
                  </StatusBanner>
                )}
              </PanelCard>
            );
          })()}
          <PrintPanel {...print} />
          <MultiPlate3mfCard
            doc={doc}
            bodies={bodies}
            fileName={exports.slicer?.fileName ?? 'model'}
            printerId={print.printerControls?.printerId}
            printers={print.printerControls?.printers}
            objectsMode={exports.threeMfObjectsMode ?? print.printerControls?.objectsMode ?? 'body'}
          />
          <div className="mt-2 flex flex-col gap-2">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="w-full justify-between border border-border/60 text-[12px] text-muted-foreground"
              data-mfg-tpms-lattice-toggle="true"
              aria-expanded={showTpmsLattice}
              onClick={() => setShowTpmsLattice(prev => !prev)}
            >
              <span>{t('tpmsLattice.mfgToggleLabel')}</span>
              <span>{showTpmsLattice ? t('tpmsLattice.mfgToggleHide') : t('tpmsLattice.mfgToggleShow')}</span>
            </Button>
            {showTpmsLattice && (
              <PanelCard aria-label={t('tpmsLattice.title')}>
                <TpmsLatticePanel
                  doc={doc}
                  selectedBodyBounds={bodies[0]?.mesh.bounds ?? null}
                  selectedBodyName={(() => {
                    const b = bodies[0];
                    if (!b) return null;
                    return formatStudioBodyName(doc, b, bodies, locale);
                  })()}
                />
              </PanelCard>
            )}
          </div>
        </div>
      )}

      {tab === 'cam' && (() => {
        const stockHeightMm = readDocStockHeightMm(doc);
        const camOps = cam.operations ?? readDocCamOperations(doc);
        const throughCutBlocks = detectStockThroughCutViolations(camOps, stockHeightMm).map((v) =>
          t('cam.limit.throughCutWarning', {
            op: v.opName,
            depth: v.depthMm.toFixed(1),
            stock: v.stockHeightMm.toFixed(1),
            excess: v.excessMm.toFixed(1),
          }),
        );
        const noMachinableFeatures = Boolean(
          cam.state.error && /^No machinable CNC features found for this part\.?$/i.test(cam.state.error.trim()),
        );
        const camExternalBlockReasons = [
          ...(noMachinableFeatures ? [t('cam.error.noMachinableFeaturesGate')] : []),
          ...throughCutBlocks,
        ];
        return (
          <div className="mfg-section break-keep" role="tabpanel" aria-label="CAM">
            <div className="mfg-beta-banner" role="note">
              <span className="nfp-chip">{t('mfg.cam.betaPreviewChip')}</span>
              <span className="muted">{t(cam.hasGeneratedGcode ? 'cam.displayEstimateWithGcode' : 'mfg.cam.displaySimOnly')}</span>
            </div>
            <CamPanel {...cam} hideProductionNote />
            <div className="mt-2">
              <CamToolpath25dSection
                doc={doc}
                stockHeightMm={stockHeightMm}
                externalBlockReasons={camExternalBlockReasons}
                onCam25dChange={onCommitCam25d}
              />
            </div>
            <VCarvePlannerCard doc={doc} />
            <div className="mt-2.5 flex flex-col gap-2">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="w-full justify-between border border-border/60 text-[10.5px] text-muted-foreground"
                data-mfg-cam-advanced-toggle="true"
                aria-expanded={showAdvancedCam}
                onClick={() => setShowAdvancedCam(prev => !prev)}
              >
                <span>{t('mfg.cam.advanced.toggle')}</span>
                <span>{showAdvancedCam ? t('mfg.cam.advanced.hide') : t('mfg.cam.advanced.show')}</span>
              </Button>
              {showAdvancedCam && <ManufactureCamAdvancedPanel bodies={bodies} />}
            </div>
          </div>
        );
      })()}

      {tab === 'cost' && (
        <ManufactureCostDfmPanel
          doc={doc}
          bodies={bodies}
          quote={costQuote}
          onQuoteChange={handleCostQuoteChange}
          onFocusFinding={onFocusFinding}
        />
      )}

      {tab === 'sheet' && (
        <SheetMetalManufactureSection ctx={ctx} sheet={sheet} onStartCommand={onStartCommand} />
      )}

      {tab === 'frame' && (
        <div className="mfg-section" role="tabpanel" aria-label={t('mfg.frame.panelAria')}>
          <div className="mfg-actions-row">
            <Button size="sm" variant="default" disabled={!frame.hasFrameBody} onClick={frame.openCutList}>
              <Icon name="list" small /> {t('mfg.frame.cutList')}
            </Button>
          </div>
          <QuickCommandButtons
            ids={['frame', 'frame-member', 'frame-miter', 'gusset', 'end-cap', 'weld-bead']}
            ctx={ctx}
            onStart={onStartCommand}
          />
          <FrameStandardCatalogSection
            doc={doc}
            bodies={bodies}
            onInsertStructuralMember={() => {
              const cmd = findCmd('frame') ?? findCmd('frame-member');
              if (cmd) onStartCommand(cmd);
            }}
          />
        </div>
      )}

      {tab === 'mould' && (
        <div className="mfg-section" role="tabpanel" aria-label={t('mfg.mould.panelAria')}>
          {!mould.hasPull && (
            <div
              className="mb-2 flex flex-col gap-2 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-2 text-[12px] text-foreground"
              role="status"
              data-mfg-mould-pull-hint="true"
            >
              <span>{t('mfg.mould.pullRequiredHint')}</span>
              {mould.onSetPull && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="default"
                    data-mfg-mould-auto-pull="true"
                    onClick={() => mould.onSetPull!([0, 0, 1])}
                  >
                    {t('mfg.mould.autoSetPullZ')}
                  </Button>
                </div>
              )}
            </div>
          )}
          {mould.hasPull && mould.onSetPull && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-border/70 bg-muted/30 px-2 py-1.5 text-[12px]" data-mfg-mould-pull-bar="true">
              <span className="text-muted-foreground">{t('mfg.mould.pullDirectionLabel')}</span>
              <div className="flex flex-wrap items-center gap-1">
                {([
                  ['+Z', [0, 0, 1]],
                  ['-Z', [0, 0, -1]],
                  ['+Y', [0, 1, 0]],
                  ['-Y', [0, -1, 0]],
                  ['+X', [1, 0, 0]],
                  ['-X', [-1, 0, 0]],
                ] as readonly [string, [number, number, number]][]).map(([label, vec]) => {
                  const isActive = Boolean(mould.pull && mould.pull[0] === vec[0] && mould.pull[1] === vec[1] && mould.pull[2] === vec[2]);
                  return (
                    <Button
                      key={label}
                      size="xs"
                      variant={isActive ? 'default' : 'outline'}
                      className={isActive ? 'h-6 px-1.5 text-[11px] border-primary' : 'h-6 px-1.5 text-[11px]'}
                      onClick={() => mould.onSetPull!(vec)}
                    >
                      {label}
                    </Button>
                  );
                })}
                <Button
                  size="xs"
                  variant="ghost"
                  className="h-6 px-1.5 text-[11px]"
                  onClick={() => {
                    if (mould.mapKind === 'draft' || mould.mapKind === 'parting' || mould.mapKind === 'halves') {
                      mould.onMapKind(null);
                    }
                    mould.onSetPull!(null);
                  }}
                >
                  {t('mfg.mould.clearPull')}
                </Button>
              </div>
            </div>
          )}
          <div className="mfg-actions-row">
            <Button
              size="sm"
              variant={mould.mapKind === 'draft' ? 'default' : 'outline'}
              disabled={!mould.hasPull}
              title={!mould.hasPull ? t('mfg.mould.pullRequiredHint') : undefined}
              onClick={() => mould.onMapKind(mould.mapKind === 'draft' ? null : 'draft')}
            >
              {t('mfg.mould.draftMap')}
            </Button>
            <Button
              size="sm"
              variant={mould.mapKind === 'parting' ? 'default' : 'outline'}
              disabled={!mould.hasPull}
              title={!mould.hasPull ? t('mfg.mould.pullRequiredHint') : undefined}
              onClick={() => mould.onMapKind(mould.mapKind === 'parting' ? null : 'parting')}
            >
              {t('mfg.mould.parting')}
            </Button>
            <Button
              size="sm"
              variant={mould.mapKind === 'halves' ? 'default' : 'outline'}
              disabled={!mould.hasPull}
              title={!mould.hasPull ? t('mfg.mould.pullRequiredHint') : undefined}
              onClick={() => mould.onMapKind(mould.mapKind === 'halves' ? null : 'halves')}
            >
              {t('mfg.mould.halves')}
            </Button>
          </div>
          <QuickCommandButtons ids={['draft']} ctx={ctx} onStart={onStartCommand} />
        </div>
      )}
    </aside>
  );
}
