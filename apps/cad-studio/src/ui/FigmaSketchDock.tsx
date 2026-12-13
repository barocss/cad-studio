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
} from '../sketch/figmaSketchUi3';

export interface FigmaSketchDockProps {
  readonly sketch: SketchState;
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly snapStep: number;
  readonly symmetryAxis: SymmetryAxis;
  readonly canFlatten: boolean;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly onChangeSymmetryAxis: (next: SymmetryAxis) => void;
  readonly onTriggerTraceImage: () => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onFlatten: () => void;
  readonly onApplyFloatingConstraint?: (action: FloatingConstraintAction) => void;
}

const SHAPE_SHORT_LABELS: Partial<Record<SketchTool, string>> = {
  rectangle: 'Rect',
  circle: 'Circle',
  arc: 'Arc',
  carc: 'Ctr Arc',
  slot: 'Slot',
  polygon: 'Polygon',
  text: 'Text',
};

function nextSymmetryAxis(cur: SymmetryAxis): SymmetryAxis {
  if (cur === 'off') return 'y';
  if (cur === 'y') return 'x';
  return 'off';
}

/**
 * Bottom-Center 7-Slot Figma UI3 Floating Tool Dock + Shapr3D Multi-Selection Floating Constraint Pill (#94, #95, #101).
 *
 * Strictly ONE tool slot is highlighted at a time. Includes 1-click Trace Image entry and
 * Live Symmetry Axis mirror toggle (`Off` / `Y` left-right / `X` top-bottom) for complex organic tracing.
 */
export function FigmaSketchDock({
  sketch,
  activeCanvasMode,
  snapStep,
  symmetryAxis,
  canFlatten,
  onSelectSketchTool,
  onChangeCanvasMode,
  onChangeSymmetryAxis,
  onTriggerTraceImage,
  onToggleConstruction,
  onClearProfile,
  onCycleSnapStep,
  onFlatten,
  onApplyFloatingConstraint,
}: FigmaSketchDockProps) {
  const [openFlyout, setOpenFlyout] = useState<'shapes' | 'modify' | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const activeSlot = resolveActiveSketchDockSlot(sketch.tool, activeCanvasMode);
  const inspectorCtx = classifySketchInspectorContext(sketch);
  const multiConstraints = inspectorCtx.kind === 'multi'
    ? resolveValidConstraintsForSelection(sketch)
    : [];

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

  const activeShapeLabel = activeSlot === 'shapes'
    ? (SHAPE_SHORT_LABELS[sketch.tool] ?? 'Shapes')
    : 'Shapes';

  return (
    <div
      ref={dockRef}
      className="figma-sketch-dock-wrap pointer-events-none flex flex-col items-center gap-2"
      data-figma-sketch-dock-wrap="true"
    >
      {/* Shapr3D-Style Floating Constraint Pill (multi-entity selection only — cleared above bottom Views bar, #94, #113) */}
      {multiConstraints.length > 0 && (
        <div
          className="figma-floating-constraint-pill pointer-events-auto flex items-center gap-1 rounded-full border border-border/90 bg-popover/95 px-2 py-1 shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label="Valid geometric constraints for selection"
          data-floating-constraint-pill="true"
        >
          <span className="px-1.5 text-[10px] font-medium text-muted-foreground">
            {inspectorCtx.picked.length} selected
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

      {/* 7-Slot Figma UI3 Floating Tool Dock */}
      <div
        className="figma-sketch-dock pointer-events-auto relative flex items-center gap-1 rounded-2xl border border-border/90 bg-popover/95 px-2 py-1.5 shadow-2xl backdrop-blur-md"
        role="toolbar"
        aria-label="Figma UI3 Sketch Tools"
        data-figma-sketch-dock="true"
        data-active-slot={activeSlot}
      >
        {/* Slot 1: Select / Handles & Corners (V) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'select' ? 'default' : 'ghost'}
          className="h-8 rounded-xl px-2.5 text-xs font-medium"
          data-sketch-dock-tool="select"
          data-canvas-vn-tool="select"
          aria-pressed={activeSlot === 'select'}
          title="Select, drag vertices, double-click vertex for Smooth ↔ Sharp, ⌘+Click curve to split (V)"
          onClick={() => {
            setOpenFlyout(null);
            onSelectSketchTool('select');
            onChangeCanvasMode(activeCanvasMode === 'select' ? null : 'select');
          }}
        >
          Select <span className="ml-1 text-[10px] opacity-65">V</span>
        </Button>

        {/* Slot 2: Pen (P) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'pen' ? 'default' : 'ghost'}
          className="h-8 rounded-xl px-2.5 text-xs font-medium"
          data-sketch-dock-tool="pen"
          data-canvas-vn-tool="pen"
          aria-pressed={activeSlot === 'pen'}
          title="Pen tool: click for corners, click+drag for Cubic Bézier handles, Space+drag to pan mid-chain (P)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'pen' ? null : 'pen');
          }}
        >
          Pen <span className="ml-1 text-[10px] opacity-65">P</span>
        </Button>

        {/* Slot 3: Shapes Flyout (R / O / A + Trace Image) */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={activeSlot === 'shapes' ? 'default' : 'ghost'}
            className="h-8 rounded-xl px-2.5 text-xs font-medium"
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
                  className="w-full justify-between px-2.5 text-xs"
                  data-sketch-shape-item={item.tool}
                  onClick={() => {
                    setOpenFlyout(null);
                    onChangeCanvasMode(null);
                    onSelectSketchTool(item.tool);
                  }}
                >
                  <span>{item.label}</span>
                  {item.shortcut && <span className="font-mono text-[10px] text-muted-foreground">{item.shortcut}</span>}
                </Button>
              ))}
              <div className="my-1 border-t border-border/60" />
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="w-full justify-between px-2.5 text-xs text-sky-400"
                data-sketch-trace-image-menu="true"
                onClick={() => {
                  setOpenFlyout(null);
                  onTriggerTraceImage();
                }}
              >
                <span>Trace Image…</span>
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
          className="h-8 rounded-xl px-2.5 text-xs font-medium"
          data-sketch-dock-tool="bend"
          data-canvas-vn-tool="bend"
          aria-pressed={activeSlot === 'bend'}
          title="Bend any edge into an exact Circular Arc (⌘+Drag) or Cubic Bézier (⌥+⌘+Drag)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'bend' ? null : 'bend');
          }}
        >
          Bend <span className="ml-1 text-[10px] opacity-65">⌘</span>
        </Button>

        {/* Slot 5: Paint Bucket (B) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'paint-bucket' ? 'default' : 'ghost'}
          className="h-8 rounded-xl px-2.5 text-xs font-medium"
          data-sketch-dock-tool="paint-bucket"
          data-canvas-vn-tool="paint-bucket"
          aria-pressed={activeSlot === 'paint-bucket'}
          title="Toggle enclosed cells between Active Solid Profile & Hole / Excluded; Shift+Click merges regions (B)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'paint-bucket' ? null : 'paint-bucket');
          }}
        >
          Bucket <span className="ml-1 text-[10px] opacity-65">B</span>
        </Button>

        {/* Slot 6: Dimension (D) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'dimension' ? 'default' : 'ghost'}
          className="h-8 rounded-xl px-2.5 text-xs font-medium"
          data-sketch-dock-tool="dimension"
          aria-pressed={activeSlot === 'dimension'}
          title="Click any segment for inline numeric or formula (=Width/2) driving dimension (D)"
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(null);
            onSelectSketchTool('dimension');
          }}
        >
          Dim <span className="ml-1 text-[10px] opacity-65">D</span>
        </Button>

        {/* Slot 7: Modify Flyout (T / F / X) */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={activeSlot === 'modify' ? 'default' : 'ghost'}
            className="h-8 rounded-xl px-2.5 text-xs font-medium"
            data-sketch-dock-tool="modify"
            aria-pressed={activeSlot === 'modify'}
            aria-expanded={openFlyout === 'modify'}
            title="Trim (T), Extend, Split, Fillet/Corner (F), Offset, Mirror, Construction (X)"
            onClick={() => setOpenFlyout(cur => (cur === 'modify' ? null : 'modify'))}
          >
            Modify <span className="ml-0.5 text-[10px] opacity-75">▾</span>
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
                  className="w-full justify-between px-2.5 text-xs"
                  data-sketch-modify-item={item.id}
                  onClick={() => {
                    setOpenFlyout(null);
                    if (item.id === 'construction') {
                      onToggleConstruction();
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
                  <span>{item.label}</span>
                  {item.shortcut && <span className="font-mono text-[10px] text-muted-foreground">{item.shortcut}</span>}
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
          className="h-7 rounded-lg px-2 text-[11px] font-medium"
          data-sketch-trace-image-btn="true"
          title="Place a reference tracing photo (PNG / JPG / WebP / SVG) on the active sketch plane, or press ⌘V"
          onClick={onTriggerTraceImage}
        >
          Trace
        </Button>

        {/* Live Symmetry Mirror Axis Toggle (Off | Y | X — #101) */}
        <Button
          type="button"
          size="xs"
          variant={symmetryAxis !== 'off' ? 'secondary' : 'ghost'}
          className="h-7 rounded-lg px-2 font-mono text-[10.5px]"
          data-sketch-symmetry-toggle="true"
          data-symmetry-axis={symmetryAxis}
          aria-pressed={symmetryAxis !== 'off'}
          title="Live mirror symmetry for Pen tracing: Off → Mirror Y (Left/Right) → Mirror X (Top/Bottom)"
          onClick={() => onChangeSymmetryAxis(nextSymmetryAxis(symmetryAxis))}
        >
          Sym {symmetryAxis === 'off' ? 'Off' : symmetryAxis.toUpperCase()}
        </Button>

        {/* Compact Snap Step Toggle */}
        <Button
          type="button"
          size="xs"
          variant={snapStep > 0 ? 'secondary' : 'ghost'}
          className="h-7 rounded-lg px-2 font-mono text-[10.5px]"
          data-sketch-dock-snap="true"
          title="Cycle sketch grid snap step"
          onClick={onCycleSnapStep}
        >
          Snap {snapStep > 0 ? `${snapStep}mm` : 'Off'}
        </Button>

        {/* Conditional 1-click Flatten when 2+ closed regions exist */}
        {canFlatten && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-7 rounded-lg px-2 text-[11px] font-medium"
            data-canvas-vn-flatten="true"
            title="Flatten overlapping closed profiles into clean Vector Network contours"
            onClick={onFlatten}
          >
            Flatten
          </Button>
        )}
      </div>
    </div>
  );
}
