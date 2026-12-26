import type { ParametricSketchProfileKind, SketchState, SketchTool } from '@barocss/cad-model/sketch';
import {
  PillToolButton,
  ToolbarPopoverMenu,
  ToolbarPopoverSection,
  ToolbarPopoverDivider,
  ToolbarPopoverItem,
} from '@/components/ui/toolbar-pill';
import { Icon } from '../atoms';
import type { CanvasVectorTool } from '../../sketch/canvasVectorNetwork';
import type { ModifyInlinePillKind } from '../../sketch/sketchToolDockModel';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import { SketchFlyoutIcon } from '../sketchFlyoutIcons';
import type { SketchDockFlyoutId } from './sketchDockHelpers';

export interface SketchDockDrawToolsProps {
  readonly sketch: SketchState;
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly activeModifyPill: ModifyInlinePillKind;
  readonly activeSlot: string;
  readonly openFlyout: SketchDockFlyoutId;
  readonly setOpenFlyout: (next: SketchDockFlyoutId | ((cur: SketchDockFlyoutId) => SketchDockFlyoutId)) => void;
  readonly setActiveModifyPill: (next: ModifyInlinePillKind | ((cur: ModifyInlinePillKind) => ModifyInlinePillKind)) => void;
  readonly setConstraintHintText: (next: string | null) => void;
  readonly centerRectangleMode: boolean;
  readonly onChangeCenterRectangleMode?: (next: boolean) => void;
  readonly onInsertRegularPolygon?: (sides?: number) => void;
  readonly onOpenParametricProfile?: (kind: ParametricSketchProfileKind) => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly onCancelPendingConstraint?: () => void;
}

export function SketchDockDrawTools({
  sketch,
  activeCanvasMode,
  activeModifyPill,
  activeSlot,
  openFlyout,
  setOpenFlyout,
  setActiveModifyPill,
  setConstraintHintText,
  centerRectangleMode,
  onChangeCenterRectangleMode,
  onInsertRegularPolygon,
  onOpenParametricProfile,
  onSelectSketchTool,
  onChangeCanvasMode,
  onCancelPendingConstraint,
}: SketchDockDrawToolsProps) {
  const t = useStudioT();

  const isLineCurveGroupActive =
    activeModifyPill === null
    && (activeCanvasMode === 'pen'
      || activeCanvasMode === 'pencil'
      || activeCanvasMode === 'bend'
      || (!activeCanvasMode
        && (sketch.tool === 'polygon'
          || sketch.tool === 'spline'
          || sketch.tool === 'equation-curve'
          || sketch.tool === 'band')));

  const lineCurveGroupLabel =
    activeCanvasMode === 'pen'
      ? t('sketch.dock.pen')
      : activeCanvasMode === 'pencil'
        ? t('sketch.dock.pencil')
        : activeCanvasMode === 'bend'
          ? t('sketch.dock.bend')
          : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'
            ? t('sketch.tool.splineShort')
            : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'equation-curve'
              ? t('sketch.shape.equationCurveShort')
              : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'band'
                ? t('sketch.shape.bandShort')
                : t('sketch.tool.line');

  const lineCurveGroupIcon =
    activeCanvasMode === 'pen'
      ? <Icon name="cad-sk-pen" />
      : activeCanvasMode === 'pencil'
        ? <SketchFlyoutIcon id="pencil" />
        : activeCanvasMode === 'bend'
          ? <Icon name="cad-sk-bezier" />
          : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'
            ? <Icon name="cad-sk-spline" />
            : <Icon name="cad-sk-line" />;

  return (
    <>
      {/* 1. Select / Transform / Scale Split Tool (V / K / B) — Default main click enters clean CAD Entity & Constraint Select */}
      <div className="relative">
        <PillToolButton
          icon={<Icon name="cad-sk-select" />}
          label={
            activeCanvasMode === 'scale'
              ? t('sketch.dock.scale')
              : activeCanvasMode === 'select'
                ? t('sketch.dock.transformBoxShort')
                : t('sketch.dock.select')
          }
          active={activeSlot === 'select'}
          hasMenu
          menuOpen={openFlyout === 'select'}
          menuAriaLabel={t('sketch.dock.select')}
          onMenuToggle={() => setOpenFlyout(cur => (cur === 'select' ? null : 'select'))}
          data-sketch-dock-tool="select"
          data-canvas-vn-tool={
            activeCanvasMode === 'scale'
              ? 'scale'
              : activeCanvasMode === 'select'
                ? 'transform'
                : 'select'
          }
          title={t('sketch.dock.selectTip')}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            setConstraintHintText(null);
            onCancelPendingConstraint?.();
            onSelectSketchTool('select');
            onChangeCanvasMode(null);
          }}
        />
        {openFlyout === 'select' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] left-0 z-50 w-[312px]"
            aria-label={t('sketch.dock.select')}
            data-sketch-dock-flyout="select"
          >
            <ToolbarPopoverSection>{t('sketch.dock.select')}</ToolbarPopoverSection>
            <ToolbarPopoverItem
              icon={<Icon name="cad-sk-select" small />}
              shortcut="V"
              description={t('sketch.dock.selectEntitiesDesc')}
              active={activeCanvasMode === null && activeModifyPill === null && sketch.tool === 'select'}
              checked={activeCanvasMode === null && activeModifyPill === null && sketch.tool === 'select'}
              data-sketch-select-mode="entities"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                setConstraintHintText(null);
                onCancelPendingConstraint?.();
                onSelectSketchTool('select');
                onChangeCanvasMode(null);
              }}
            >
              {t('sketch.dock.selectEntities')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="scale" />}
              description={t('sketch.dock.transformBoxDesc')}
              active={activeCanvasMode === 'select' && activeModifyPill === null}
              checked={activeCanvasMode === 'select' && activeModifyPill === null}
              data-sketch-select-mode="transform"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onSelectSketchTool('select');
                onChangeCanvasMode('select');
              }}
            >
              {t('sketch.dock.transformBox')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="scale" />}
              shortcut="K"
              description={t('sketch.dock.scaleDesc')}
              active={activeCanvasMode === 'scale'}
              checked={activeCanvasMode === 'scale'}
              data-sketch-select-mode="scale"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onSelectSketchTool('select');
                onChangeCanvasMode('scale');
              }}
            >
              {t('sketch.modify.scale')}
            </ToolbarPopoverItem>
            <ToolbarPopoverDivider />
            <ToolbarPopoverItem
              icon={<Icon name="cad-sk-band" small />}
              shortcut="B"
              description={t('sketch.dock.bucketDesc')}
              active={activeCanvasMode === 'paint-bucket'}
              checked={activeCanvasMode === 'paint-bucket'}
              data-sketch-select-mode="paint-bucket"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onSelectSketchTool('select');
                onChangeCanvasMode(activeCanvasMode === 'paint-bucket' ? null : 'paint-bucket');
              }}
            >
              {t('sketch.dock.bucket')}
            </ToolbarPopoverItem>
          </ToolbarPopoverMenu>
        )}
      </div>

      {/* 2. Line & Curves Split Tool (L / ⇧S / P / ⇧P / ⌘ / U / ⇧M) — 1D open/closed paths & curves */}
      <div className="relative">
        <PillToolButton
          icon={lineCurveGroupIcon}
          label={lineCurveGroupLabel}
          active={isLineCurveGroupActive}
          hasMenu
          menuOpen={openFlyout === 'line'}
          menuAriaLabel={t('sketch.flyout.linesCurves')}
          onMenuToggle={() => setOpenFlyout(cur => (cur === 'line' ? null : 'line'))}
          data-sketch-quick-tool="polygon"
          title={`${t('sketch.flyout.linesCurves')} (L)`}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            if (activeCanvasMode === 'pen' || activeCanvasMode === 'pencil' || activeCanvasMode === 'bend') {
              return;
            }
            onChangeCanvasMode(null);
            const keepCurveTool =
              sketch.tool === 'spline' || sketch.tool === 'equation-curve' || sketch.tool === 'band'
                ? sketch.tool
                : 'polygon';
            onSelectSketchTool(keepCurveTool);
          }}
        />
        {openFlyout === 'line' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] left-0 z-50 w-[256px]"
            aria-label={t('sketch.flyout.linesCurves')}
            data-sketch-dock-flyout="line"
          >
            <ToolbarPopoverSection>{t('sketch.flyout.linesCurves')}</ToolbarPopoverSection>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="polygon" />}
              shortcut="L"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'polygon'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'polygon'}
              data-sketch-line-mode="polygon"
              data-sketch-shape-item="polygon"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('polygon');
              }}
            >
              {t('sketch.shape.polygon')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="spline" />}
              shortcut="⇧S"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'}
              data-sketch-line-mode="spline"
              data-sketch-shape-item="spline"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('spline');
              }}
            >
              {t('sketch.shape.spline')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<Icon name="cad-sk-pen" small />}
              shortcut="P"
              active={activeCanvasMode === 'pen'}
              checked={activeCanvasMode === 'pen'}
              data-sketch-dock-tool="pen"
              data-canvas-vn-tool="pen"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onSelectSketchTool('select');
                onChangeCanvasMode(activeCanvasMode === 'pen' ? null : 'pen');
              }}
            >
              {t('sketch.dock.pen')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="pencil" />}
              shortcut="⇧P"
              active={activeCanvasMode === 'pencil'}
              checked={activeCanvasMode === 'pencil'}
              data-sketch-shape-item="pencil"
              data-canvas-vn-tool="pencil"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onSelectSketchTool('select');
                onChangeCanvasMode(activeCanvasMode === 'pencil' ? null : 'pencil');
              }}
            >
              {t('sketch.dock.pencil')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<Icon name="cad-sk-bezier" small />}
              shortcut="⌘"
              active={activeCanvasMode === 'bend'}
              checked={activeCanvasMode === 'bend'}
              data-sketch-dock-tool="bend"
              data-canvas-vn-tool="bend"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onSelectSketchTool('select');
                onChangeCanvasMode(activeCanvasMode === 'bend' ? null : 'bend');
              }}
            >
              {t('sketch.dock.bend')}
            </ToolbarPopoverItem>
            <ToolbarPopoverDivider />
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="equation-curve" />}
              shortcut="U"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'equation-curve'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'equation-curve'}
              data-sketch-line-mode="equation-curve"
              data-sketch-shape-item="equation-curve"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('equation-curve');
              }}
            >
              {t('sketch.shape.equationCurve')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="band" />}
              shortcut="⇧M"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'band'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'band'}
              data-sketch-line-mode="band"
              data-sketch-shape-item="band"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('band');
              }}
            >
              {t('sketch.shape.band')}
            </ToolbarPopoverItem>
          </ToolbarPopoverMenu>
        )}
      </div>

      {/* 3. Rectangle, Slot & Regular Polygon Split Tool (R / ⇧O) */}
      <div className="relative">
        <PillToolButton
          icon={
            activeCanvasMode === 'regular-polygon'
              ? <SketchFlyoutIcon id="polygon" />
              : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'slot'
                ? <SketchFlyoutIcon id="slot" />
                : <Icon name="cad-sk-rect" />
          }
          label={
            activeCanvasMode === 'regular-polygon'
              ? t('sketch.shape.regularPolygonShort')
              : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'slot'
                ? t('sketch.shape.slot')
                : centerRectangleMode
                  ? t('sketch.tool.rectCenterShort')
                  : t('sketch.tool.rectShort')
          }
          active={
            activeModifyPill === null
            && (activeCanvasMode === 'regular-polygon'
              || (!activeCanvasMode && (sketch.tool === 'rectangle' || sketch.tool === 'slot')))
          }
          hasMenu
          menuOpen={openFlyout === 'rect'}
          menuAriaLabel={t('sketch.flyout.rectSlots')}
          onMenuToggle={() => setOpenFlyout(cur => (cur === 'rect' ? null : 'rect'))}
          data-sketch-quick-tool="rectangle"
          data-sketch-rect-center={centerRectangleMode ? 'true' : 'false'}
          title={`${centerRectangleMode ? t('sketch.tool.rectCenter') : t('sketch.tool.rectCorner')} (R)`}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            if (activeCanvasMode === 'regular-polygon') {
              return;
            }
            onChangeCanvasMode(null);
            onSelectSketchTool(sketch.tool === 'slot' ? 'slot' : 'rectangle');
          }}
        />
        {openFlyout === 'rect' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] left-0 z-50 w-[248px]"
            aria-label={t('sketch.flyout.rectSlots')}
            data-sketch-dock-flyout="rect"
          >
            <ToolbarPopoverSection>{t('sketch.flyout.rectSlots')}</ToolbarPopoverSection>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="rectangle" />}
              shortcut="R"
              active={!activeCanvasMode && sketch.tool === 'rectangle' && !centerRectangleMode}
              checked={!activeCanvasMode && sketch.tool === 'rectangle' && !centerRectangleMode}
              data-sketch-rect-mode="corner"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCenterRectangleMode?.(false);
                onChangeCanvasMode(null);
                onSelectSketchTool('rectangle');
              }}
            >
              {t('sketch.tool.rectCorner')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="rectangle" />}
              active={!activeCanvasMode && sketch.tool === 'rectangle' && centerRectangleMode}
              checked={!activeCanvasMode && sketch.tool === 'rectangle' && centerRectangleMode}
              data-sketch-rect-mode="center"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCenterRectangleMode?.(true);
                onChangeCanvasMode(null);
                onSelectSketchTool('rectangle');
              }}
            >
              {t('sketch.tool.rectCenter')}
            </ToolbarPopoverItem>
            <ToolbarPopoverDivider />
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="slot" />}
              shortcut="⇧O"
              active={!activeCanvasMode && sketch.tool === 'slot'}
              checked={!activeCanvasMode && sketch.tool === 'slot'}
              data-sketch-rect-mode="slot"
              data-sketch-shape-item="slot"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('slot');
              }}
            >
              {t('sketch.shape.slot')}
            </ToolbarPopoverItem>
            {onInsertRegularPolygon && (
              <>
                <ToolbarPopoverDivider />
                <ToolbarPopoverItem
                  icon={<SketchFlyoutIcon id="polygon" />}
                  active={activeCanvasMode === 'regular-polygon'}
                  checked={activeCanvasMode === 'regular-polygon'}
                  data-sketch-rect-mode="regular-polygon"
                  data-sketch-shape-item="regular-polygon"
                  onClick={() => {
                    setOpenFlyout(null);
                    setActiveModifyPill(null);
                    onSelectSketchTool('select');
                    onChangeCanvasMode('regular-polygon');
                  }}
                >
                  {t('sketch.shape.regularPolygon')}
                </ToolbarPopoverItem>
              </>
            )}
            {onOpenParametricProfile && (
              <>
                <ToolbarPopoverDivider />
                <ToolbarPopoverSection>{t('sketch.parametricProfile.sectionTitle')}</ToolbarPopoverSection>
                {([
                  { kind: 'involute-gear', icon: 'parametric-involute-gear', labelKey: 'sketch.parametricProfile.kind.involute-gear' },
                  { kind: 'bolt-circle', icon: 'parametric-bolt-circle', labelKey: 'sketch.parametricProfile.kind.bolt-circle' },
                  { kind: 'keyway-shaft', icon: 'parametric-keyway-shaft', labelKey: 'sketch.parametricProfile.kind.keyway-shaft' },
                  { kind: 'hex-nut', icon: 'parametric-hex-nut', labelKey: 'sketch.parametricProfile.kind.hex-nut' },
                ] as const).map(item => (
                  <ToolbarPopoverItem
                    key={item.kind}
                    icon={<SketchFlyoutIcon id={item.icon} />}
                    data-sketch-shape-item={`parametric-${item.kind}`}
                    data-sketch-parametric-item={item.kind}
                    onClick={() => {
                      setOpenFlyout(null);
                      setActiveModifyPill(null);
                      onChangeCanvasMode(null);
                      onSelectSketchTool('select');
                      onOpenParametricProfile(item.kind);
                    }}
                  >
                    {t(item.labelKey)}
                  </ToolbarPopoverItem>
                ))}
              </>
            )}
          </ToolbarPopoverMenu>
        )}
      </div>

      {/* 4. Circle & Ellipse Split Tool (C / I) — Closed Conics */}
      <div className="relative">
        <PillToolButton
          icon={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse' ? <SketchFlyoutIcon id="ellipse" /> : <Icon name="cad-sk-circle" />}
          label={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse' ? t('sketch.shape.ellipse') : t('sketch.tool.circle')}
          active={!activeCanvasMode && activeModifyPill === null && (sketch.tool === 'circle' || sketch.tool === 'ellipse')}
          hasMenu
          menuOpen={openFlyout === 'circle'}
          menuAriaLabel={t('sketch.flyout.circlesEllipses')}
          onMenuToggle={() => setOpenFlyout(cur => (cur === 'circle' ? null : 'circle'))}
          data-sketch-quick-tool="circle"
          title={`${t('sketch.flyout.circlesEllipses')} (C)`}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            onChangeCanvasMode(null);
            onSelectSketchTool(sketch.tool === 'ellipse' ? 'ellipse' : 'circle');
          }}
        />
        {openFlyout === 'circle' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] left-0 z-50 w-[248px]"
            aria-label={t('sketch.flyout.circlesEllipses')}
            data-sketch-dock-flyout="circle"
          >
            <ToolbarPopoverSection>{t('sketch.flyout.circlesEllipses')}</ToolbarPopoverSection>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="circle" />}
              shortcut="C"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'circle'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'circle'}
              data-sketch-circle-mode="circle"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('circle');
              }}
            >
              {t('sketch.shape.circle')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="ellipse" />}
              shortcut="I"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse'}
              data-sketch-circle-mode="ellipse"
              data-sketch-shape-item="ellipse"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('ellipse');
              }}
            >
              {t('sketch.shape.ellipse')}
            </ToolbarPopoverItem>
          </ToolbarPopoverMenu>
        )}
      </div>

      {/* 5. Circular Arc Split Tool (A / Q) — 3-Point Arc & Center Arc */}
      <div className="relative">
        <PillToolButton
          icon={<Icon name="cad-sk-arc" />}
          label={!activeCanvasMode && sketch.tool === 'carc' ? t('sketch.shape.carcShort') : t('sketch.tool.arc')}
          active={!activeCanvasMode && activeModifyPill === null && (sketch.tool === 'arc' || sketch.tool === 'carc')}
          hasMenu
          menuOpen={openFlyout === 'arc'}
          menuAriaLabel={t('sketch.flyout.arcs')}
          onMenuToggle={() => setOpenFlyout(cur => (cur === 'arc' ? null : 'arc'))}
          data-sketch-quick-tool="arc"
          title={`${t('sketch.flyout.arcs')} (A)`}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            onChangeCanvasMode(null);
            onSelectSketchTool(sketch.tool === 'carc' ? 'carc' : 'arc');
          }}
        />
        {openFlyout === 'arc' && (
          <ToolbarPopoverMenu
            className="absolute top-[calc(100%+8px)] right-0 z-50 w-[248px]"
            aria-label={t('sketch.flyout.arcs')}
            data-sketch-dock-flyout="arc"
          >
            <ToolbarPopoverSection>{t('sketch.flyout.arcs')}</ToolbarPopoverSection>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="arc" />}
              shortcut="A"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'arc'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'arc'}
              data-sketch-arc-mode="arc"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('arc');
              }}
            >
              {t('sketch.shape.arc')}
            </ToolbarPopoverItem>
            <ToolbarPopoverItem
              icon={<SketchFlyoutIcon id="carc" />}
              shortcut="Q"
              active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'carc'}
              checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'carc'}
              data-sketch-arc-mode="carc"
              onClick={() => {
                setOpenFlyout(null);
                setActiveModifyPill(null);
                onChangeCanvasMode(null);
                onSelectSketchTool('carc');
              }}
            >
              {t('sketch.shape.carc')}
            </ToolbarPopoverItem>
          </ToolbarPopoverMenu>
        )}
      </div>

      {/* 6. Text Tool (G) — Direct Annotation / Engraved Text (zero catch-all "Shapes" menu) */}
      <PillToolButton
        icon={<SketchFlyoutIcon id="text" />}
        label={t('sketch.shape.text')}
        active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'text'}
        data-sketch-quick-tool="text"
        data-sketch-shape-item="text"
        title={`${t('sketch.shape.text')} (G)`}
        onClick={() => {
          setOpenFlyout(null);
          setActiveModifyPill(null);
          onChangeCanvasMode(null);
          onSelectSketchTool('text');
        }}
      />
    </>
  );
}
