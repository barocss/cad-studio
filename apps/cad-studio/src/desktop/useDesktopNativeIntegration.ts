import { useEffect, useRef } from 'react';
import {
  isTauriDesktop,
  listenDesktopFileOpenViaTauri,
  listenDesktopMenuActionViaTauri,
  pickOpenableCadFileViaTauri,
  readLocalCadFileViaTauri,
  setDocumentDirtyViaTauri,
  takePendingOpenFilesViaTauri,
  type DesktopMenuAction,
} from './tauriBridge';

export interface DesktopNativeIntegrationHandlers {
  openFile: (file: File) => void | Promise<void>;
  newPart: () => void | Promise<void>;
  save: () => void | Promise<void>;
  saveAs: () => void | Promise<void>;
  exportStep: () => void | Promise<void>;
  exportStl: () => void | Promise<void>;
  undo: () => void;
  redo: () => void;
  fitView: () => void;
  openCommandPalette: () => void;
  toggleInspector: () => void;
  toggleChat: () => void;
  openPlugins: () => void;
  openMcpSetup: () => void;
  documentDirty?: { dirty: boolean; fileName: string };
  onError?: (message: string) => void;
}

/**
 * Connects Tauri v2 OS-level file-open events (macOS `RunEvent::Opened`, Windows/Linux `argv`),
 * native OS Menu Bar actions (`File / Edit / View / Help`), and unsaved-changes close protection
 * to Studio shell handlers. No-ops cleanly in browser environments.
 */
export function useDesktopNativeIntegration(handlers: DesktopNativeIntegrationHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const dirtyFlag = handlers.documentDirty?.dirty;
  const dirtyFileName = handlers.documentDirty?.fileName;

  useEffect(() => {
    if (!isTauriDesktop() || dirtyFlag === undefined) return;
    void setDocumentDirtyViaTauri(dirtyFlag, dirtyFileName ?? 'Untitled').catch(() => {
      // Native window title / close-guard sync is best-effort.
    });
  }, [dirtyFlag, dirtyFileName]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let disposed = false;
    let unlistenOpen: (() => void) | null = null;
    let unlistenMenu: (() => void) | null = null;

    const openPaths = async (paths: readonly string[]) => {
      for (const path of paths) {
        if (disposed) return;
        try {
          const file = await readLocalCadFileViaTauri(path);
          if (file && !disposed) {
            await handlersRef.current.openFile(file);
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          handlersRef.current.onError?.(`Failed to open '${path}': ${detail}`);
        }
      }
    };

    const handleMenuAction = async (action: DesktopMenuAction) => {
      if (disposed) return;
      const h = handlersRef.current;
      try {
        switch (action) {
          case 'file.new':
            await h.newPart();
            break;
          case 'file.open': {
            const file = await pickOpenableCadFileViaTauri();
            if (file && !disposed) await h.openFile(file);
            break;
          }
          case 'file.save':
            await h.save();
            break;
          case 'file.save_as':
            await h.saveAs();
            break;
          case 'file.export_step':
            await h.exportStep();
            break;
          case 'file.export_stl':
            await h.exportStl();
            break;
          case 'edit.undo':
            h.undo();
            break;
          case 'edit.redo':
            h.redo();
            break;
          case 'view.fit':
            h.fitView();
            break;
          case 'view.command_palette':
            h.openCommandPalette();
            break;
          case 'view.toggle_inspector':
            h.toggleInspector();
            break;
          case 'view.toggle_chat':
            h.toggleChat();
            break;
          case 'help.plugins':
            h.openPlugins();
            break;
          case 'help.mcp_setup':
            h.openMcpSetup();
            break;
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        h.onError?.(detail);
      }
    };

    void (async () => {
      unlistenOpen = await listenDesktopFileOpenViaTauri(paths => {
        void openPaths(paths);
      });
      if (disposed) {
        unlistenOpen?.();
        return;
      }

      unlistenMenu = await listenDesktopMenuActionViaTauri(action => {
        void handleMenuAction(action);
      });
      if (disposed) {
        unlistenMenu?.();
        return;
      }

      // Drain any cold-start OS file-open paths queued before WebView mounted.
      const pending = await takePendingOpenFilesViaTauri();
      if (!disposed && pending.length > 0) {
        await openPaths(pending);
      }
    })();

    return () => {
      disposed = true;
      unlistenOpen?.();
      unlistenMenu?.();
    };
  }, []);
}
