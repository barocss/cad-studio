import { useEffect } from 'react';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { defaultDrawing } from '@barocss/cad-model/drawing';
import type { EngineClient } from '../engine/client';
import { useDrawingSheet } from '../ui/useDrawingSheet';

export interface PmiSheetSnapshot {
  readonly busy: boolean;
  readonly error: string | null;
  readonly annotations: ReturnType<typeof useDrawingSheet>['annotations'];
}

export interface PmiSheetBridgeProps {
  readonly engine: EngineClient;
  readonly doc: StudioDoc;
  readonly bodies: BodyResult[];
  readonly fileName: string;
  readonly onSnapshot: (snapshot: PmiSheetSnapshot) => void;
}

/**
 * Lazy-mounted bridge that keeps `useDrawingSheet` (and `@barocss/cad-projection` +
 * `@barocss/cad-model/drawing/sheet`) completely out of the cold-boot main chunk
 * until the user actually turns on 3D PMI annotations (#168).
 */
export function PmiSheetBridge({ engine, doc, bodies, fileName, onSnapshot }: PmiSheetBridgeProps) {
  const sheet = useDrawingSheet(true, {
    engine,
    doc,
    bodies,
    settings: doc.drawing ?? defaultDrawing(),
    fileName,
    annotations: true,
  });

  useEffect(() => {
    onSnapshot({
      busy: sheet.busy,
      error: sheet.error,
      annotations: sheet.annotations,
    });
  }, [sheet.busy, sheet.error, sheet.annotations, onSnapshot]);

  return null;
}
