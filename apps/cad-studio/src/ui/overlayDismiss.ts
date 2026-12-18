import { useEffect, type RefObject } from 'react';

export function shouldDismissOverlayOnKey(key: string): boolean {
  return key === 'Escape';
}

export function shouldDismissOverlayOnPointerTarget(
  container: Node | null,
  target: EventTarget | null,
): boolean {
  if (!container || !target) return false;
  if (typeof Node !== 'undefined' && target instanceof Node) {
    return !container.contains(target);
  }
  return false;
}

export interface UseOverlayDismissOptions {
  readonly open: boolean;
  readonly containerRef: RefObject<HTMLElement | null>;
  readonly onDismiss: () => void;
  readonly restoreFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Shared Escape + outside-pointer dismiss hook with optional trigger focus restoration
 * for floating popovers and dialogs (#1043).
 */
export function useOverlayDismiss({
  open,
  containerRef,
  onDismiss,
  restoreFocusRef,
}: UseOverlayDismissOptions): void {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onPointerDown = (event: PointerEvent) => {
      if (shouldDismissOverlayOnPointerTarget(containerRef.current, event.target)) {
        onDismiss();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (shouldDismissOverlayOnKey(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
        restoreFocusRef?.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, containerRef, onDismiss, restoreFocusRef]);
}
