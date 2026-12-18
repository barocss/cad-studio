import type { SketchShape, SketchTool } from '@barocss/cad-model/sketch';
import type { CanvasVectorNetwork, CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import { canSliceSketchShapes } from '../sketch/vectorNetworkSketch';
import { Button } from '@/components/ui/button';
import { ShortcutKeys } from '@/components/ui/kbd';
export interface CanvasVnContextMenuItemsProps {
  activeMode: CanvasVectorTool | null;
  onChangeMode: (next: CanvasVectorTool | null) => void;
  onSelectSketchTool: (tool: SketchTool) => void;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  network: CanvasVectorNetwork;
  setContextMenu: import("react").Dispatch<import("react").SetStateAction<{ readonly x: number; readonly y: number; } | null>>;
  clipboardRef: import("react").RefObject<readonly SketchShape[]>;
  shapes: readonly SketchShape[];
  validSelectedIndices: number[];
  isPathEditing: boolean;
  enterPathEditMode: (index: number) => void;
  exitPathEditMode: () => void;
  handleCopySelected: () => void;
  handlePasteClipboard: () => void;
  handleDuplicateSelected: () => void;
  handleFlipSelected: (axis: "horizontal" | "vertical") => void;
  handleToggleSelectedConstruction: () => void;
  handleJoinSelection: (smooth?: boolean) => void;
  handleOutlineStrokeSelected: () => void;
  handleSliceSelected: () => void;
  handleHealDeleteSelectedVertices: () => boolean;
  handleDeleteSelected: () => void;
}
export function CanvasVnContextMenuItems(props: CanvasVnContextMenuItemsProps) {
  const { activeMode, onChangeMode, onSelectSketchTool, t, network, setContextMenu, clipboardRef, shapes, validSelectedIndices, isPathEditing, enterPathEditMode, exitPathEditMode, handleCopySelected, handlePasteClipboard, handleDuplicateSelected, handleFlipSelected, handleToggleSelectedConstruction, handleJoinSelection, handleOutlineStrokeSelected, handleSliceSelected, handleHealDeleteSelectedVertices, handleDeleteSelected } = props;
  return (
    <>
          {(isPathEditing || validSelectedIndices.length === 1) && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
              data-sketch-ctx-action={isPathEditing ? 'exit-path' : 'edit-path'}
              onClick={() => {
                if (isPathEditing) exitPathEditMode();
                else enterPathEditMode(validSelectedIndices[0]);
              }}
            >
              <span>{isPathEditing ? t('sketch.ctx.exitPath') : t('sketch.ctx.editPath')}</span>
              <ShortcutKeys keys={isPathEditing ? 'Esc' : 'Enter'} />
            </Button>
          )}
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="join"
            onClick={() => { setContextMenu(null); handleJoinSelection(false); }}
          >
            <span>{t('sketch.ctx.join')}</span>
            <ShortcutKeys keys="⌘J" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="smooth-join"
            onClick={() => { setContextMenu(null); handleJoinSelection(true); }}
          >
            <span>{t('sketch.ctx.smoothJoin')}</span>
            <ShortcutKeys keys="⇧⌘J" />
          </Button>
          {isPathEditing && network.selectedVertexIds.length > 0 && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
              data-sketch-ctx-action="heal-delete-vertex"
              onClick={() => { setContextMenu(null); handleHealDeleteSelectedVertices(); }}
            >
              <span>{t('sketch.ctx.healDeleteVertex')}</span>
              <ShortcutKeys keys="⇧⌫" />
            </Button>
          )}
          <div className="my-0.5 h-px bg-border/60" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="duplicate"
            onClick={() => { setContextMenu(null); handleDuplicateSelected(); }}
          >
            <span>{t('sketch.ctx.duplicate')}</span>
            <ShortcutKeys keys="⌘D" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="copy"
            onClick={() => { setContextMenu(null); handleCopySelected(); }}
          >
            <span>{t('sketch.ctx.copy')}</span>
            <ShortcutKeys keys="⌘C" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={clipboardRef.current.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="paste"
            onClick={() => { setContextMenu(null); handlePasteClipboard(); }}
          >
            <span>{t('sketch.ctx.paste')}</span>
            <ShortcutKeys keys="⌘V" />
          </Button>
          <div className="my-0.5 h-px bg-border/60" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="flip-h"
            onClick={() => { setContextMenu(null); handleFlipSelected('horizontal'); }}
          >
            <span>{t('sketch.ctx.flipH')}</span>
            <ShortcutKeys keys="⇧H" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="flip-v"
            onClick={() => { setContextMenu(null); handleFlipSelected('vertical'); }}
          >
            <span>{t('sketch.ctx.flipV')}</span>
            <ShortcutKeys keys="⇧V" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="outline-stroke"
            onClick={() => { setContextMenu(null); handleOutlineStrokeSelected(); }}
          >
            <span>{t('sketch.ctx.outlineStroke')}</span>
            <ShortcutKeys keys="⇧⌘O" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={!canSliceSketchShapes(shapes, validSelectedIndices) && !canSliceSketchShapes(shapes)}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="slice"
            onClick={() => { setContextMenu(null); handleSliceSelected(); }}
          >
            <span>{t('sketch.ctx.slice')}</span>
            <ShortcutKeys keys="⇧⌘X" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="scale"
            onClick={() => {
              setContextMenu(null);
              onSelectSketchTool('select');
              onChangeMode(activeMode === 'scale' ? 'select' : 'scale');
            }}
          >
            <span>{t('sketch.ctx.scale')}</span>
            <ShortcutKeys keys="K" />
          </Button>
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal"
            data-sketch-ctx-action="toggle-construction"
            onClick={() => { setContextMenu(null); handleToggleSelectedConstruction(); }}
          >
            <span>{t('sketch.ctx.toggleConstruction')}</span>
            <ShortcutKeys keys="X" />
          </Button>
          <div className="my-0.5 h-px bg-border/60" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            disabled={validSelectedIndices.length === 0}
            className="h-[32px] w-full justify-between px-3 py-1.5 text-[13px] font-normal text-destructive hover:text-destructive"
            data-sketch-ctx-action="delete"
            onClick={() => { setContextMenu(null); handleDeleteSelected(); }}
          >
            <span>{t('sketch.ctx.delete')}</span>
            <ShortcutKeys keys="⌫" />
          </Button>
    </>
  );
}
