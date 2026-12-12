/**
 * 3D-Printable Thread Radial Clearance Presets (`@barocss/cad` / `@barocss/cad-model` `face-thread`)
 * and structured `FACETED_MESH_FACE` recovery-hint detector for 1-click `"Convert Mesh to CAD"` CTA.
 */
import type { StudioNotice } from '../app/studioNotice';

export interface ThreadClearancePreset {
  readonly id: 'exact' | 'tight' | 'standard' | 'loose';
  readonly label: string;
  readonly mm: number;
  readonly hint: string;
}

export const THREAD_CLEARANCE_PRESETS: readonly ThreadClearancePreset[] = Object.freeze([
  Object.freeze({ id: 'exact', label: 'Exact 0', mm: 0, hint: 'Zero radial clearance (machined / exact nominal)' }),
  Object.freeze({ id: 'tight', label: 'Tight 0.10', mm: 0.1, hint: '0.10 mm radial clearance (SLA / fine resin 3D print)' }),
  Object.freeze({ id: 'standard', label: 'Standard 0.15', mm: 0.15, hint: '0.15 mm radial clearance (calibrated FDM 3D print)' }),
  Object.freeze({ id: 'loose', label: 'Loose 0.25', mm: 0.25, hint: '0.25 mm radial clearance (draft FDM / easy hand-spin)' }),
]);

/** Returns true when a Command HUD field controls Thread radial clearance (`clear` / `clearance`). */
export function isThreadClearanceField(commandId: string, fieldKey: string): boolean {
  return (commandId === 'face-thread' || commandId === 'thread')
    && (fieldKey === 'clear' || fieldKey === 'clearance');
}

const FACETED_MESH_PATTERNS: readonly RegExp[] = Object.freeze([
  /FACETED_MESH_FACE/i,
  /convert-mesh-to-cad/i,
  /faceted\s+mesh\s+face/i,
  /mesh\s+body.*convert\s+to\s+b-?rep/i,
  /imported\s+stl\s+mesh.*exact\s+b-?rep/i,
]);

/**
 * Detects whether a Studio error/refusal notice originated from a `FACETED_MESH_FACE`
 * kernel diagnostic so `StudioNoticeStack` can surface a 1-click `"Convert Mesh to CAD"` CTA.
 */
export function isFacetedMeshDiagnostic(notice: StudioNotice | null | undefined): boolean {
  if (!notice) return false;
  const combined = `${notice.title ?? ''}\n${notice.hint ?? ''}\n${notice.detail ?? ''}`;
  return FACETED_MESH_PATTERNS.some(re => re.test(combined));
}
