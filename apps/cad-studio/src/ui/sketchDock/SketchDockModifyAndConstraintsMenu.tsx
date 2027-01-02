import type { SketchState, SketchTool } from '@barocss/cad-model/sketch';
import { ShortcutKeys } from '@/components/ui/kbd';
import {
  PillToolButton,
  ToolbarPopoverMenu,
  ToolbarPopoverSection,
  ToolbarPopoverDivider,
  ToolbarPopoverItem,
} from '@/components/ui/toolbar-pill';
import { Icon } from '../atoms';
import type { CanvasVectorTool } from '../../sketch/canvasVectorNetwork';
import {
  MODIFY_FLYOUT_SECTIONS,
  MODIFY_FLYOUT_TOOLS,
  type FloatingConstraintAction,
  type ModifyInlinePillKind,
} from '../../sketch/sketchToolDockModel';
import type {
  AdaptiveConstraintId,
  AdaptiveConstraintItem,
} from '../../sketch/constraintContextBar';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../../i18n/studioI18n';
import { formatOsShortcut } from '../../state/studioHistoryControls';
import { requestSketchScaleInputFocus } from '../../sketch/sketchScalePreviewState';
import { SketchFlyoutIcon, type SketchFlyoutIconId } from '../sketchFlyoutIcons';
import {
  DEFAULT_CONSTRAINT_REASON_KEYS,
  GEOMETRIC_CONSTRAINT_SPECS,
  MODIFY_MENU_KEYS,
  resolveConstraintItemClickAction,
  type SketchDockFlyoutId,
} from './sketchDockHelpers';

export interface SketchDockModifyAndConstraintsMenuProps {
  readonly sketch: SketchState;
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly activeModifyPill: ModifyInlinePillKind;
  readonly activeSlot: string;
  readonly modifyDockLabel: string;
  readonly modifyDockIconId: SketchFlyoutIconId;
  readonly openFlyout: SketchDockFlyoutId;
  readonly setOpenFlyout: (next: SketchDockFlyoutId | ((cur: SketchDockFlyoutId) => SketchDockFlyoutId)) => void;
  readonly setActiveModifyPill: (next: ModifyInlinePillKind | ((cur: ModifyInlinePillKind) => ModifyInlinePillKind)) => void;
  readonly setConstraintHintText: (next: string | null) => void;
  readonly snapStep: number;
  readonly canFlatten: boolean;
  readonly toolLocked: boolean;
  readonly onToggleToolLocked?: () => void;
  readonly regionShadeEnabled: boolean;
  readonly onToggleRegionShade?: () => void;
  readonly cornerBlendKind: 'fillet' | 'chamfer';
  readonly onChangeCornerBlendKind?: (kind: 'fillet' | 'chamfer') => void;
  readonly onRequestFilletPathEdit?: (kind?: 'fillet' | 'chamfer') => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly onTriggerTraceImage: () => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onFlatten: () => void;
  readonly onJoinSelection?: (smooth?: boolean) => void;
  readonly onSliceSelection?: () => void;
  readonly onExportCleanDxf?: () => void;
  readonly adaptiveById: ReadonlyMap<AdaptiveConstraintId, AdaptiveConstraintItem>;
  readonly pendingConstraintId: AdaptiveConstraintId | null;
  readonly onApplyAdaptiveConstraint?: (constraintId: AdaptiveConstraintId) => void;
  readonly onApplyFloatingConstraint?: (action: FloatingConstraintAction) => void;
  readonly onArmConstraintTool?: (constraintId: AdaptiveConstraintId) => void;
  readonly onCancelPendingConstraint?: () => void;
}

export function SketchDockModifyAndConstraintsMenu({
  sketch,
  activeCanvasMode,
  activeModifyPill,
  activeSlot,
  modifyDockLabel,
  modifyDockIconId,
  openFlyout,
  setOpenFlyout,
  setActiveModifyPill,
  setConstraintHintText,
  snapStep,
  canFlatten,
  toolLocked,
  onToggleToolLocked,
  regionShadeEnabled,
  onToggleRegionShade,
  cornerBlendKind,
  onChangeCornerBlendKind,
  onRequestFilletPathEdit,
  onSelectSketchTool,
  onChangeCanvasMode,
  onTriggerTraceImage,
  onToggleConstruction,
  onClearProfile,
  onCycleSnapStep,
  onFlatten,
  onJoinSelection,
  onSliceSelection,
  onExportCleanDxf,
  adaptiveById,
  pendingConstraintId,
  onApplyAdaptiveConstraint,
  onApplyFloatingConstraint,
  onArmConstraintTool,
  onCancelPendingConstraint,
}: SketchDockModifyAndConstraintsMenuProps) {
  const t = useStudioT();

  return (
    <>
      {/* 7. Modify Flyout (Trim, Extend, Split, 2D Fillet, Offset, Mirror, 2D Pattern, Project 3D, 2D Loft, Outline, Trace Image, Snap, Lock) */}
      <div className="relative">
        <PillToolButton
          icon={modifyDockIconId === 'trim' ? <Icon name="cad-sk-trim" /> : <SketchFlyoutIcon id={modifyDockIconId} />}
          label={modifyDockLabel}
          active={activeSlot === 'modify'}
          hasMenu
          menuOpen={openFlyout === 'modify'}
          menuAriaLabel={t('sketch.modify.toolsAria')}
          onMenuToggle={e => {
            e.stopPropagation();
            setOpenFlyout(cur => (cur === 'modify' ? null : 'modify'));
          }}
          data-sketch-dock-tool="modify"
          title={t('sketch.dock.modifyTip').replace('⌘J', formatOsShortcut('⌘J'))}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            onChangeCanvasMode(null);
            onSelectSketchTool('trim');
          }}
        />
        {openFlyout === 'modify' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] right-0 z-50 max-h-[min(76vh,560px)] w-[300px] overflow-y-auto"
            aria-label={t('sketch.modify.toolsAria')}
            data-sketch-dock-flyout="modify"
          >
            <div data-sketch-modify-section="constraints">
              <ToolbarPopoverItem
                icon={<Icon name="cad-sk-constraint" small />}
                shortcut="▸"
                description={t('sketch.modify.constraintsDesc')}
                data-sketch-modify-item="constraints"
                onClick={() => setOpenFlyout('constraints')}
              >
                {t('sketch.constraints.menuTitle')}
              </ToolbarPopoverItem>
              <ToolbarPopoverDivider />
            </div>
            {MODIFY_FLYOUT_SECTIONS.map((section, sectionIdx) => {
              const sectionItems = MODIFY_FLYOUT_TOOLS.filter(it => it.section === section.id);
              return (
                <div key={section.id} data-sketch-modify-section={section.id}>
                  {sectionIdx > 0 && <ToolbarPopoverDivider />}
                  <ToolbarPopoverSection>{t(section.titleKey as StudioMessageKey)}</ToolbarPopoverSection>
                  {sectionItems.map(item => {
                    const isActiveItem =
                      (item.id === 'construction' && Boolean(sketch.construct))
                      || (item.id === 'fillet' && activeCanvasMode === 'fillet' && cornerBlendKind === 'fillet')
                      || (item.id === 'chamfer' && activeCanvasMode === 'fillet' && cornerBlendKind === 'chamfer')
                      || (item.id === 'scale' && activeCanvasMode === 'scale')
                      || (item.id === 'offset' && activeModifyPill === 'offset')
                      || (item.id === 'mirror' && activeModifyPill === 'mirror')
                      || (item.id === 'pattern' && activeModifyPill === 'pattern')
                      || (item.id === 'project-3d' && activeModifyPill === 'project-3d')
                      || (item.id === 'blend' && activeModifyPill === 'blend')
                      || (item.id === 'outline-stroke' && activeModifyPill === 'outline-stroke')
                      || ((item.id === 'trim' || item.id === 'extend' || item.id === 'split') && !activeCanvasMode && activeModifyPill === null && sketch.tool === item.id);
                    return (
                      <div key={item.id}>
                        {item.destructive && <ToolbarPopoverDivider />}
                        <ToolbarPopoverItem
                          icon={
                            <SketchFlyoutIcon
                              id={item.id}
                              className={item.destructive ? 'text-destructive' : ''}
                            />
                          }
                          shortcut={item.shortcut ? <ShortcutKeys keys={item.shortcut} /> : undefined}
                          active={isActiveItem}
                          checked={isActiveItem}
                          className={item.destructive ? 'text-destructive hover:bg-destructive/10' : ''}
                          data-sketch-modify-item={item.id}
                          onClick={() => {
                            setOpenFlyout(null);
                            if (item.id === 'construction') {
                              setActiveModifyPill(null);
                              onToggleConstruction();
                              return;
                            }
                            if (item.id === 'export-clean-dxf') {
                              setActiveModifyPill(null);
                              onExportCleanDxf?.();
                              return;
                            }
                            if (item.id === 'join') {
                              setActiveModifyPill(null);
                              onJoinSelection?.(false);
                              return;
                            }
                            if (item.id === 'outline-stroke') {
                              onSelectSketchTool('select');
                              onChangeCanvasMode('select');
                              setActiveModifyPill(cur => (cur === 'outline-stroke' ? null : 'outline-stroke'));
                              return;
                            }
                            if (item.id === 'pattern') {
                              onSelectSketchTool('select');
                              onChangeCanvasMode('select');
                              setActiveModifyPill(cur => (cur === 'pattern' ? null : 'pattern'));
                              return;
                            }
                            if (item.id === 'project-3d') {
                              onSelectSketchTool('select');
                              onChangeCanvasMode('select');
                              setActiveModifyPill(cur => (cur === 'project-3d' ? null : 'project-3d'));
                              return;
                            }
                            if (item.id === 'blend') {
                              onSelectSketchTool('select');
                              onChangeCanvasMode('select');
                              setActiveModifyPill(cur => (cur === 'blend' ? null : 'blend'));
                              return;
                            }
                            if (item.id === 'slice') {
                              setActiveModifyPill(null);
                              onSliceSelection?.();
                              return;
                            }
                            if (item.id === 'scale') {
                              setActiveModifyPill(null);
                              onSelectSketchTool('select');
                              const nextMode = activeCanvasMode === 'scale' ? 'select' : 'scale';
                              onChangeCanvasMode(nextMode);
                              if (nextMode === 'scale') requestSketchScaleInputFocus();
                              return;
                            }
                            if (item.id === 'clear') {
                              setActiveModifyPill(null);
                              onChangeCanvasMode(null);
                              onClearProfile();
                              return;
                            }
                            if (item.id === 'fillet' || item.id === 'chamfer') {
                              const nextKind = item.id === 'chamfer' ? 'chamfer' : 'fillet';
                              setActiveModifyPill(null);
                              onChangeCornerBlendKind?.(nextKind);
                              if (onRequestFilletPathEdit) {
                                onRequestFilletPathEdit(nextKind);
                              } else {
                                onSelectSketchTool('select');
                                onChangeCanvasMode('select');
                              }
                              return;
                            }
                            if (item.id === 'offset') {
                              onSelectSketchTool('select');
                              onChangeCanvasMode('select');
                              setActiveModifyPill(cur => (cur === 'offset' ? null : 'offset'));
                              return;
                            }
                            if (item.id === 'mirror') {
                              onSelectSketchTool('select');
                              onChangeCanvasMode('select');
                              setActiveModifyPill(cur => (cur === 'mirror' ? null : 'mirror'));
                              return;
                            }
                            setActiveModifyPill(null);
                            onChangeCanvasMode(null);
                            onSelectSketchTool(item.id);
                          }}
                        >
                          {MODIFY_MENU_KEYS[item.id] ? t(MODIFY_MENU_KEYS[item.id]!) : item.label}
                        </ToolbarPopoverItem>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <ToolbarPopoverDivider />
            <ToolbarPopoverSection>{t('sketch.flyout.sketchOptions')}</ToolbarPopoverSection>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="trace-image" />}
              shortcut={<ShortcutKeys keys="⌘V" />}
              data-sketch-trace-image-menu="true"
              onClick={() => {
                setOpenFlyout(null);
                onTriggerTraceImage();
              }}
            >
              {t('sketch.shape.traceImage')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              shortcut={snapStep > 0 ? `${snapStep} mm` : t('sketch.dock.off')}
              active={snapStep > 0}
              data-sketch-dock-snap="true"
              onClick={() => onCycleSnapStep()}
            >
              {t('sketch.dock.snap')}
            </ToolbarPopoverItem>
            {onToggleRegionShade && (
              <ToolbarPopoverItem
                active={Boolean(regionShadeEnabled)}
                checked={Boolean(regionShadeEnabled)}
                className={
                  regionShadeEnabled
                    ? 'border border-primary/70 bg-primary/15 font-medium text-[var(--studio-accent-text)]'
                    : ''
                }
                data-sketch-region-shade-toggle="true"
                data-region-shade-enabled={regionShadeEnabled ? 'true' : 'false'}
                onClick={() => onToggleRegionShade()}
              >
                {t('sketch.regionShade.toggleLabel')}
              </ToolbarPopoverItem>
            )}
            {onToggleToolLocked && (
              <ToolbarPopoverItem
                active={Boolean(toolLocked)}
                checked={Boolean(toolLocked)}
                data-sketch-tool-lock="true"
                onClick={() => onToggleToolLocked()}
              >
                {t('sketch.dock.lockTool')}
              </ToolbarPopoverItem>
            )}
            {canFlatten && (
              <ToolbarPopoverItem
                data-canvas-vn-flatten="true"
                onClick={() => {
                  setOpenFlyout(null);
                  onFlatten();
                }}
              >
                {t('sketch.dock.flatten')}
              </ToolbarPopoverItem>
            )}
          </ToolbarPopoverMenu>
        )}
      </div>

      {/* 8. Geometric Constraints Flyout (All 11 constraints — Mockups #05 & #12) */}
      <div className="relative">
        <PillToolButton
          icon={<Icon name="cad-sk-constraint" />}
          label={t('sketch.dock.constShort')}
          active={openFlyout === 'constraints' || pendingConstraintId !== null}
          hasMenu
          menuOnly
          menuOpen={openFlyout === 'constraints'}
          onMenuToggle={() => setOpenFlyout(cur => (cur === 'constraints' ? null : 'constraints'))}
          data-sketch-dock-tool="constraints"
          title={t('sketch.dock.constraintsTip')}
        />
        {openFlyout === 'constraints' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] right-0 z-50 max-h-[min(74vh,520px)] w-[296px] overflow-y-auto"
            aria-label={t('sketch.constraints.menuTitle')}
            data-sketch-dock-flyout="constraints"
          >
            <ToolbarPopoverSection>{t('sketch.constraints.menuTitle')}</ToolbarPopoverSection>
            {GEOMETRIC_CONSTRAINT_SPECS.map(spec => {
              const evaluatedItem = adaptiveById.get(spec.id);
              const canApply = Boolean(evaluatedItem?.enabled);
              const reasonKey = evaluatedItem?.disabledReasonKey ?? DEFAULT_CONSTRAINT_REASON_KEYS[spec.id];
              const reasonText = t(reasonKey);
              return (
                <ToolbarPopoverItem
                  key={spec.id}
                  icon={
                    <span className="inline-flex w-4 justify-center font-mono text-[12.5px] text-[var(--studio-accent-text,#2563EB)]" aria-hidden="true">
                      {spec.glyph}
                    </span>
                  }
                  description={!canApply ? reasonText : undefined}
                  active={Boolean(evaluatedItem?.alreadyApplied) || pendingConstraintId === spec.id}
                  checked={Boolean(evaluatedItem?.alreadyApplied)}
                  data-sketch-constraint-menu-item={spec.id}
                  data-constraint-ready={canApply ? 'true' : 'false'}
                  onClick={() => {
                    setOpenFlyout(null);
                    const clickAction = resolveConstraintItemClickAction(spec.id, pendingConstraintId, canApply);
                    if (clickAction === 'apply') {
                      setConstraintHintText(
                        t('sketch.constraint.appliedTitle', { name: `${spec.glyph} ${t(spec.labelKey)}` }),
                      );
                      if (onApplyAdaptiveConstraint) {
                        onApplyAdaptiveConstraint(spec.id);
                      } else {
                        onApplyFloatingConstraint?.({
                          id: spec.id as FloatingConstraintAction['id'],
                          label: t(spec.labelKey),
                          shortLabel: t(spec.shortLabelKey),
                          glyph: spec.glyph,
                          hint: t(spec.labelKey),
                        });
                      }
                      return;
                    }
                    if (clickAction === 'cancel') {
                      setConstraintHintText(null);
                      onCancelPendingConstraint?.();
                      return;
                    }
                    if (onArmConstraintTool) {
                      setConstraintHintText(null);
                      onArmConstraintTool(spec.id);
                      return;
                    }
                    onCancelPendingConstraint?.();
                    onChangeCanvasMode(null);
                    onSelectSketchTool('select');
                    setConstraintHintText(
                      t('sketch.constraints.selectPrompt', {
                        label: `${spec.glyph} ${t(spec.labelKey)}`,
                        reason: reasonText,
                      }),
                    );
                  }}
                >
                  {t(spec.labelKey)}
                </ToolbarPopoverItem>
              );
            })}
          </ToolbarPopoverMenu>
        )}
      </div>
    </>
  );
}
