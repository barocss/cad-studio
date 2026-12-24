import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import {
  loadQuadViewportState,
  saveQuadViewportState,
  type QuadViewportState,
} from '../viewport/quadViewportLayout';
import {
  loadSpatialReviewPins,
  parseCollabRoomFromUrl,
  saveSpatialReviewPins,
  type CollaboratorCameraState,
  type SpatialReviewPin,
} from '../collab/spatialReviewPins';
import type { ViewportHandle } from '../viewport/Viewport';

export interface UseAppQuadAndReviewPinsOptions {
  readonly fileName: string;
  readonly sketchActive: boolean;
  readonly drawingActive: boolean;
  readonly renderingActive: boolean;
  readonly bodiesCount: number;
  readonly viewport: RefObject<ViewportHandle | null>;
  readonly setToast: (notice: { title: string; hint: string; detail: string } | null) => void;
}

export function useAppQuadAndReviewPins({
  fileName,
  sketchActive,
  drawingActive,
  renderingActive,
  bodiesCount,
  viewport,
  setToast,
}: UseAppQuadAndReviewPinsOptions) {
  const docStorageKey = fileName || 'untitled';
  const [quadViewportState, setQuadViewportState] = useState<QuadViewportState>(() =>
    loadQuadViewportState(docStorageKey),
  );
  useEffect(() => {
    setQuadViewportState(loadQuadViewportState(docStorageKey));
  }, [docStorageKey]);
  const handleQuadViewportChange = useCallback(
    (next: QuadViewportState) => {
      setQuadViewportState(next);
      saveQuadViewportState(docStorageKey, next);
    },
    [docStorageKey],
  );
  const quadViewportProp = useMemo(
    () =>
      !sketchActive && !drawingActive && !renderingActive
        ? {
            state: quadViewportState,
            geometryBufferCount: bodiesCount,
            onChangeState: handleQuadViewportChange,
          }
        : null,
    [bodiesCount, drawingActive, handleQuadViewportChange, quadViewportState, renderingActive, sketchActive],
  );

  const reviewPinStorageKey = useMemo(() => {
    if (typeof window !== 'undefined') {
      const room = parseCollabRoomFromUrl(window.location.search)?.roomId;
      if (room) return room;
    }
    return docStorageKey;
  }, [docStorageKey]);
  const [reviewPins, setReviewPins] = useState<SpatialReviewPin[]>(() =>
    loadSpatialReviewPins(reviewPinStorageKey),
  );
  useEffect(() => {
    setReviewPins(loadSpatialReviewPins(reviewPinStorageKey));
  }, [reviewPinStorageKey]);
  const handleChangeReviewPins = useCallback(
    (updater: (prev: SpatialReviewPin[]) => SpatialReviewPin[]) => {
      setReviewPins((prev) => {
        const next = updater(prev);
        saveSpatialReviewPins(reviewPinStorageKey, next);
        return next;
      });
    },
    [reviewPinStorageKey],
  );
  const handleJumpToPinCamera = useCallback(
    (cam: CollaboratorCameraState) => {
      const dx = cam.eye[0] - cam.target[0];
      const dy = cam.eye[1] - cam.target[1];
      const dz = cam.eye[2] - cam.target[2];
      const distance = Math.max(10, Math.hypot(dx, dy, dz));
      const yaw = Math.atan2(dy, dx);
      const pitch = Math.asin(Math.max(-0.999, Math.min(0.999, dz / distance)));
      const cur = viewport.current?.getCamera();
      viewport.current?.setCamera({
        target: [cam.target[0], cam.target[1], cam.target[2]],
        distance,
        yaw,
        pitch,
        fovY: cur?.fovY ?? (32 * Math.PI) / 180,
        ortho: cam.ortho ?? false,
      });
      setToast({
        title: 'Restored review pin camera view',
        hint: `Eye (${cam.eye.map((v: number) => v.toFixed(1)).join(', ')})`,
        detail: '',
      });
    },
    [setToast, viewport],
  );
  const handleSelectViewportReviewPin = useCallback(
    (pin: SpatialReviewPin) => {
      if (pin.cameraView) {
        handleJumpToPinCamera(pin.cameraView);
      } else {
        setToast({
          title: `Review Pin #${pin.number} (${pin.status})`,
          hint: pin.body,
          detail: '',
        });
      }
    },
    [handleJumpToPinCamera, setToast],
  );

  return {
    quadViewportProp,
    reviewPins,
    handleChangeReviewPins,
    handleJumpToPinCamera,
    handleSelectViewportReviewPin,
  };
}
