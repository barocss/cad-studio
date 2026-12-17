export function formatAssemblyDofBadge(options: {
  isGrounded: boolean;
  hasConflict: boolean;
  remainingDof: number;
}): string {
  if (options.hasConflict) return '(!)';
  if (options.isGrounded) return '(f)';
  const dof = Math.max(0, Math.floor(options.remainingDof));
  return dof === 0 ? '(0)' : `(-${dof})`;
}

export function shouldShowCaptureRevertBanner(
  hasUnsavedDragTransform: boolean,
): boolean {
  return hasUnsavedDragTransform;
}
