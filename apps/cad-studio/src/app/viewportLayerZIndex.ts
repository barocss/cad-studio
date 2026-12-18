export const VIEWPORT_LAYER_Z_INDEX = {
  viewportCanvas: 0,
  floatingActionBar: 30,
  commandDialog: 40,
  statusPopover: 55,
  historyEditOverlay: 60,
  toast: 80,
} as const;

export function isPopoverAboveFloatingBar(): boolean {
  return (
    VIEWPORT_LAYER_Z_INDEX.statusPopover > VIEWPORT_LAYER_Z_INDEX.floatingActionBar &&
    VIEWPORT_LAYER_Z_INDEX.statusPopover > VIEWPORT_LAYER_Z_INDEX.commandDialog
  );
}
