export function formatAssemblyDofBadge(options: {
  isGrounded: boolean;
  hasConflict: boolean;
  remainingDof: number;
}): string {
  if (options.hasConflict) return '(!)';
  if (options.isGrounded) return '(f)';
  const dof = options.remainingDof;
  if (!Number.isFinite(dof) || !Number.isInteger(dof) || dof < 0) {
    throw new RangeError(
      `remainingDof must be a non-negative finite integer, got ${String(dof)}`,
    );
  }
  return dof === 0 ? '(0)' : `(-${dof})`;
}

export function shouldShowCaptureRevertBanner(
  hasUnsavedDragTransform: boolean,
): boolean {
  return hasUnsavedDragTransform;
}
