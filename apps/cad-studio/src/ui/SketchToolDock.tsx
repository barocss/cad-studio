import { useEffect, useRef, useState } from 'react';
import type { SketchState, SketchTool } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import type { CanvasVectorTool, SymmetryAxis } from '../sketch/canvasVectorNetwork';
import {
  classifySketchInspectorContext,
  MODIFY_FLYOUT_TOOLS,
  resolveActiveSketchDockSlot,
  resolveValidConstraintsForSelection,
  SHAPE_FLYOUT_TOOLS,
  type FloatingConstraintAction,
} from '../sketch/sketchToolDockModel';
import { resolveSketchContextHintKey } from '../sketch/sketchUxV2';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export interface SketchToolDockProps {
  readonly sketch: SketchState;
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly snapStep: number;
  readonly symmetryAxis: SymmetryAxis;
  readonly canFlatten: boolean;
  readonly selectedCount?: number;
  readonly isPathEditing?: boolean;
  readonly toolLocked?: boolean;
  readonly onToggleToolLocked?: () => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly onChangeSymmetryAxis: (next: SymmetryAxis) => void;
  readonly onTriggerTraceImage: () => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onFlatten: () => void;
  readonly onJoinSelection?: (smooth?: boolean) => void;
  readonly onOutlineStroke?: () => void;
  readonly onApplyFloatingConstraint?: (action: FloatingConstraintAction) => void;
}

const SHAPE_SHORT_KEYS: Partial<Record<SketchTool, StudioMessageKey>> = Object.freeze({
  rectangle: 'sketch.shape.rectShort',
  circle: 'sketch.shape.circle',
  arc: 'sketch.shape.arcShort',
  carc: 'sketch.shape.carcShort',
  slot: 'sketch.shape.slot',
  polygon: 'sketch.shape.polygonShort',
  text: 'sketch.shape.text',
});

const SHAPE_MENU_KEYS: Partial<Record<SketchTool, StudioMessageKey>> = Object.freeze({
  rectangle: 'sketch.shape.rectangle',
  circle: 'sketch.shape.circle',
  arc: 'sketch.shape.arc',
  carc: 'sketch.shape.carc',
  slot: 'sketch.shape.slot',
  polygon: 'sketch.shape.polygon',
  text: 'sketch.shape.text',
});

const MODIFY_MENU_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  trim: 'sketch.modify.trim',
  extend: 'sketch.modify.extend',
  split: 'sketch.modify.split',
  fillet: 'sketch.modify.fillet',
  offset: 'sketch.modify.offset',
  mirror: 'sketch.modify.mirror',
  join: 'sketch.modify.join',
  'outline-stroke': 'sketch.modify.outlineStroke',
  scale: 'sketch.modify.scale',
  construction: 'sketch.modify.construction',
  clear: 'sketch.modify.clear',
});

function nextSymmetryAxis(cur: SymmetryAxis): SymmetryAxis {
  if (cur === 'off') return 'y';
  if (cur === 'y') return 'x';
  return 'off';
}

/**
 * Bottom-Center 7-Slot 2D Sketch Tool Dock + Multi-Selection Floating Constraint Pill (#94, #95, #101).
 *
 * Strictly ONE tool slot is highlighted at a time. Includes 1-click Trace Image entry and
 * Live Symmetry Axis mirror toggle (`Off` / `Y` left-right / `X` top-bottom) for complex organic tracing.
 */
export function SketchToolDock({
  sketch,
  activeCanvasMode,
  snapStep,
  symmetryAxis,
  canFlatten,
  selectedCount = 0,
  isPathEditing = false,
  toolLocked = false,
  onToggleToolLocked,
  onSelectSketchTool,
  onChangeCanvasMode,
  onChangeSymmetryAxis,
  onTriggerTraceImage,
  onToggleConstruction,
  onClearProfile,
  onCycleSnapStep,
  onFlatten,
  onJoinSelection,
  onOutlineStroke,
  onApplyFloatingConstraint,
}: SketchToolDockProps) {
  const t = useStudioT();
  const [openFlyout, setOpenFlyout] = useState<'shapes' | 'modify' | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const activeSlot = resolveActiveSketchDockSlot(sketch.tool, activeCanvasMode);
  const inspectorCtx = classifySketchInspectorContext(sketch);
  const multiConstraints = inspectorCtx.kind === 'multi'
    ? resolveValidConstraintsForSelection(sketch)
    : [];
  const contextHint = t(resolveSketchContextHintKey({
    tool: sketch.tool,
    canvasVectorMode: activeCanvasMode,
    selectedCount,
    isPathEditing,
  }));

  useEffect(() => {
    if (!openFlyout) return;
    const onPointerDown = (event: PointerEvent) => {
      if (dockRef.current && event.target instanceof Node && dockRef.current.contains(event.target)) {
        return;
      }
      setOpenFlyout(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenFlyout(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openFlyout]);

  const shapeShortKey = activeSlot === 'shapes' ? SHAPE_SHORT_KEYS[sketch.tool] : undefined;
  const activeShapeLabel = shapeShortKey ? t(shapeShortKey) : t('sketch.dock.shapes');

  return (
    <div
      ref={dockRef}
      className="sketch-tool-dock-wrap pointer-events-none flex w-full flex-col items-center gap-1 px-2"
      data-sketch-tool-dock-wrap="true"
    >
      {/* Cursor-Adjacent Floating Constraint Pill (multi-entity selection only — cleared above bottom Views bar, #94, #113) */}
      {multiConstraints.length > 0 && (
        <div
          className="sketch-floating-constraint-pill pointer-events-auto flex items-center gap-1 rounded-full border border-border/90 bg-popover/95 px-2 py-1 shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label="Valid geometric constraints for selection"
          data-floating-constraint-pill="true"
        >
          <span className="px-1.5 text-[10px] font-medium text-muted-foreground">
            {t('sketch.dock.selectedCount', { count: inspectorCtx.picked.length })}
          </span>
          {multiConstraints.map(action => (
            <Button
              key={action.id}
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 gap-1 rounded-full px-2 text-[11px]"
              title={action.hint}
              data-floating-constraint={action.id}
              onClick={() => onApplyFloatingConstraint?.(action)}
            >
              <span aria-hidden="true">{action.glyph}</span>
              <span>{action.shortLabel}</span>
            </Button>
          ))}
        </div>
      )}

      {/* Whisper-Quiet 1-Line Live Contextual Action-Hint Strip (#117, #375 — crisp 12px) */}
      <div
        className="pointer-events-none max-w-full truncate rounded-full border border-border/55 bg-popover/82 px-3.5 py-1 text-[12px] font-normal tracking-tight text-muted-foreground shadow-sm backdrop-blur-md"
        role="status"
        aria-live="polite"
        data-sketch-hint-bar="true"
      >
        {contextHint}
      </div>

      {/* 7-Slot 2D Sketch Tool Dock (#375 — crisp 13px labels & 32px buttons, single row fits 1280px stage with both sidebars) */}
      <div
        className="sketch-tool-dock pointer-events-auto relative flex flex-nowrap items-center gap-0.5 rounded-2xl border border-border/90 bg-popover/95 px-1.5 py-1 shadow-2xl backdrop-blur-md"
        role="toolbar"
        aria-label="2D Sketch Tools"
        data-sketch-tool-dock="true"
        data-active-slot={activeSlot}
      >
        {/* Slot 1: Select / Scale (V / K) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'select' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="select"
          data-canvas-vn-tool={activeCanvasMode === 'scale' ? 'scale' : 'select'}
          aria-pressed={activeSlot === 'select'}
          title="Select, drag vertices, double-click vertex for Smooth ↔ Sharp, ⌘+Click curve to split (V) · Scale (K)"
          onClick={() => {
            setOpenFlyout(null);
            onSelectSketchTool('select');
            onChangeCanvasMode(activeCanvasMode === 'select' ? null : 'select');
          }}
        >
          {activeCanvasMode === 'scale' ? (
            <>
              {t('sketch.dock.scale')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">K</span>
            </>
          ) : (
            <>
              {t('sketch.dock.select')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">V</span>
            </>
          )}
        </Button>

        {/* Slot 2: Pen (P) / Freehand Pencil (⇧P) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'pen' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="pen"
          data-canvas-vn-tool={activeCanvasMode === 'pencil' ? 'pencil' : 'pen'}
          aria-pressed={activeSlot === 'pen'}
          title="Pen tool (P): click for corners, click+drag for Cubic Bézier handles · Freehand Pencil (⇧P)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'pen' ? null : 'pen');
          }}
        >
          {activeCanvasMode === 'pencil' ? (
            <>
              {t('sketch.dock.pencil')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">⇧P</span>
            </>
          ) : (
            <>
              {t('sketch.dock.pen')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">P</span>
            </>
          )}
        </Button>

        {/* Slot 3: Shapes Flyout (R / O / A + Trace Image) */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={activeSlot === 'shapes' ? 'default' : 'ghost'}
            className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
            data-sketch-dock-tool="shapes"
            aria-pressed={activeSlot === 'shapes'}
            aria-expanded={openFlyout === 'shapes'}
            title="Exact parametric shapes: Rectangle (R), Circle (O), Arc (A), Slot, Polygon, Text & Trace Image"
            onClick={() => setOpenFlyout(cur => (cur === 'shapes' ? null : 'shapes'))}
          >
            {activeShapeLabel} <span className="ml-0.5 text-[10px] opacity-75">▾</span>
          </Button>
          {openFlyout === 'shapes' && (
            <div
              className="absolute bottom-11 left-0 z-50 w-48 rounded-xl border border-border bg-popover p-1 shadow-2xl space-y-0.5"
              role="menu"
              aria-label="Sketch shapes"
              data-sketch-dock-flyout="shapes"
            >
              {SHAPE_FLYOUT_TOOLS.map(item => (
                <Button
                  key={item.tool}
                  type="button"
                  size="xs"
                  variant={activeSlot === 'shapes' && sketch.tool === item.tool ? 'secondary' : 'ghost'}
                  className="w-full justify-between px-3 py-1.5 h-[32px] text-[13px]"
                  data-sketch-shape-item={item.tool}
                  onClick={() => {
                    setOpenFlyout(null);
                    onChangeCanvasMode(null);
                    onSelectSketchTool(item.tool);
                  }}
                >
                  <span>{SHAPE_MENU_KEYS[item.tool] ? t(SHAPE_MENU_KEYS[item.tool]!) : item.label}</span>
                  {item.shortcut && <span className="font-mono text-[12px] text-muted-foreground">{item.shortcut}</span>}
                </Button>
              ))}
              <div className="my-1 border-t border-border/60" />
              <Button
                type="button"
                size="xs"
                variant={activeCanvasMode === 'pencil' ? 'secondary' : 'ghost'}
                className="w-full justify-between px-3 py-1.5 h-[32px] text-[13px]"
                data-sketch-shape-item="pencil"
                data-canvas-vn-tool="pencil"
                onClick={() => {
                  setOpenFlyout(null);
                  onChangeCanvasMode(activeCanvasMode === 'pencil' ? null : 'pencil');
                }}
              >
                <span>{t('sketch.dock.pencil')}</span>
                <span className="font-mono text-[12px] text-muted-foreground">⇧P</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="w-full justify-between px-3 py-1.5 h-[32px] text-[13px] text-sky-400"
                data-sketch-trace-image-menu="true"
                onClick={() => {
                  setOpenFlyout(null);
                  onTriggerTraceImage();
                }}
              >
                <span>{t('sketch.shape.traceImage')}</span>
                <span className="font-mono text-[10px] opacity-75">⌘V</span>
              </Button>
            </div>
          )}
        </div>

        {/* Slot 4: Bend (⌘+Drag) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'bend' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="bend"
          data-canvas-vn-tool="bend"
          aria-pressed={activeSlot === 'bend'}
          title="Bend any edge into an exact Circular Arc (⌘+Drag) or Cubic Bézier (⌥+⌘+Drag)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'bend' ? null : 'bend');
          }}
        >
          {t('sketch.dock.bend')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">⌘</span>
        </Button>

        {/* Slot 5: Paint Bucket (B) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'paint-bucket' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="paint-bucket"
          data-canvas-vn-tool="paint-bucket"
          aria-pressed={activeSlot === 'paint-bucket'}
          title="Toggle enclosed cells between Active Solid Profile & Hole / Excluded; Shift+Click merges regions (B)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'paint-bucket' ? null : 'paint-bucket');
          }}
        >
          {t('sketch.dock.bucket')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">B</span>
        </Button>

        {/* Slot 6: Dimension (D) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'dimension' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="dimension"
          aria-pressed={activeSlot === 'dimension'}
          title="Click any segment for inline numeric or formula (=Width/2) driving dimension (D)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(null);
            onSelectSketchTool('dimension');
          }}
        >
          {t('sketch.dock.dim')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">D</span>
        </Button>

        {/* Slot 7: Modify Flyout (T / F / X) */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={activeSlot === 'modify' ? 'default' : 'ghost'}
            className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
            data-sketch-dock-tool="modify"
            aria-pressed={activeSlot === 'modify'}
            aria-expanded={openFlyout === 'modify'}
            title="Trim (T), Extend, Split, Fillet/Corner (F), Offset, Mirror, Construction (X)"
            onClick={() => setOpenFlyout(cur => (cur === 'modify' ? null : 'modify'))}
          >
            {t('sketch.dock.modify')} <span className="ml-0.5 text-[10px] opacity-75">▾</span>
          </Button>
          {openFlyout === 'modify' && (
            <div
              className="absolute bottom-11 right-0 z-50 w-44 rounded-xl border border-border bg-popover p-1 shadow-2xl space-y-0.5"
              role="menu"
              aria-label="Sketch modify tools"
              data-sketch-dock-flyout="modify"
            >
              {MODIFY_FLYOUT_TOOLS.map(item => (
                <Button
                  key={item.id}
                  type="button"
                  size="xs"
                  variant={item.id === 'construction' && sketch.construct ? 'secondary' : 'ghost'}
                  className="w-full justify-between px-3 py-1.5 h-[32px] text-[13px]"
                  data-sketch-modify-item={item.id}
                  onClick={() => {
                    setOpenFlyout(null);
                    if (item.id === 'construction') {
                      onToggleConstruction();
                      return;
                    }
                    if (item.id === 'join') {
                      onJoinSelection?.(false);
                      return;
                    }
                    if (item.id === 'outline-stroke') {
                      onOutlineStroke?.();
                      return;
                    }
                    if (item.id === 'scale') {
                      onSelectSketchTool('select');
                      onChangeCanvasMode(activeCanvasMode === 'scale' ? 'select' : 'scale');
                      return;
                    }
                    if (item.id === 'clear') {
                      onChangeCanvasMode(null);
                      onClearProfile();
                      return;
                    }
                    if (item.id === 'fillet') {
                      onSelectSketchTool('select');
                      onChangeCanvasMode('select');
                      return;
                    }
                    if (item.id === 'offset' || item.id === 'mirror') {
                      onSelectSketchTool('select');
                      onChangeCanvasMode(null);
                      return;
                    }
                    onChangeCanvasMode(null);
                    onSelectSketchTool(item.id);
                  }}
                >
                  <span>{MODIFY_MENU_KEYS[item.id] ? t(MODIFY_MENU_KEYS[item.id]) : item.label}</span>
                  {item.shortcut && <span className="font-mono text-[12px] text-muted-foreground">{item.shortcut}</span>}
                </Button>
              ))}
            </div>
          )}
        </div>

        <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden="true" />

        {/* 1-Click Trace Image Underlay (#101) */}
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-[32px] rounded-lg px-1.5 text-[12.5px] font-medium"
          data-sketch-trace-image-btn="true"
          title="Place a reference tracing photo (PNG / JPG / WebP / SVG) on the active sketch plane, or press ⌘V"
          onClick={onTriggerTraceImage}
        >
          {t('sketch.dock.trace')}
        </Button>

        {/* Live Symmetry Mirror Axis Toggle (Off | Y | X — #101) */}
        <Button
          type="button"
          size="xs"
          variant={symmetryAxis !== 'off' ? 'secondary' : 'ghost'}
          className="h-[32px] rounded-lg px-1.5 font-mono text-[12.5px]"
          data-sketch-symmetry-toggle="true"
          data-symmetry-axis={symmetryAxis}
          aria-pressed={symmetryAxis !== 'off'}
          title="Live mirror symmetry for Pen tracing: Off → Mirror Y (Left/Right) → Mirror X (Top/Bottom)"
          onClick={() => onChangeSymmetryAxis(nextSymmetryAxis(symmetryAxis))}
        >
          {t('sketch.dock.sym')} {symmetryAxis === 'off' ? t('sketch.dock.off') : symmetryAxis.toUpperCase()}
        </Button>

        {/* Compact Lock-Tool Toggle for Continuous Primitive Drawing (#117) */}
        {onToggleToolLocked && (
          <Button
            type="button"
            size="xs"
            variant={toolLocked ? 'secondary' : 'ghost'}
            className="h-[32px] rounded-lg px-1.5 text-[12.5px] font-medium"
            data-sketch-tool-lock="true"
            aria-pressed={toolLocked}
            title={t('sketch.dock.lockToolTip')}
            onClick={onToggleToolLocked}
          >
            {toolLocked ? '🔒' : '🔓'} {t('sketch.dock.lockTool')}
          </Button>
        )}

        {/* Compact Snap Step Toggle */}
        <Button
          type="button"
          size="xs"
          variant={snapStep > 0 ? 'secondary' : 'ghost'}
          className="h-[32px] rounded-lg px-1.5 font-mono text-[12.5px]"
          data-sketch-dock-snap="true"
          title="Cycle sketch grid snap step"
          onClick={onCycleSnapStep}
        >
          {t('sketch.dock.snap')} {snapStep > 0 ? `${snapStep}mm` : t('sketch.dock.off')}
        </Button>

        {/* Conditional 1-click Flatten when 2+ closed regions exist */}
        {canFlatten && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[32px] rounded-lg px-1.5 text-[12.5px] font-medium"
            data-canvas-vn-flatten="true"
            title="Flatten overlapping closed profiles into clean Vector Network contours"
            onClick={onFlatten}
          >
            {t('sketch.dock.flatten')}
          </Button>
        )}
      </div>
    </div>
  );
}
