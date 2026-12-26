/**
 * 3D-Printable Thread Radial Clearance Presets (`@barocss/cad` / `@barocss/cad-model` `face-thread`)
 * and structured `FACETED_MESH_FACE` recovery-hint detector for 1-click `"Convert Mesh to CAD"` CTA.
 */
import type { StudioNotice } from '../app/studioNotice';

export interface ThreadClearancePreset {
  readonly id: 'exact' | 'tight' | 'standard' | 'loose';
  readonly label: string;
  readonly labelKey: 'hud.threadClearance.exact' | 'hud.threadClearance.tight' | 'hud.threadClearance.standard' | 'hud.threadClearance.loose';
  readonly mm: number;
  readonly hint: string;
  readonly hintKey: 'hud.threadClearance.exactHint' | 'hud.threadClearance.tightHint' | 'hud.threadClearance.standardHint' | 'hud.threadClearance.looseHint';
}

export const THREAD_CLEARANCE_PRESETS: readonly ThreadClearancePreset[] = Object.freeze([
  Object.freeze({ id: 'exact', label: 'Exact 0', labelKey: 'hud.threadClearance.exact', mm: 0, hint: 'Zero radial clearance (machined / exact nominal)', hintKey: 'hud.threadClearance.exactHint' }),
  Object.freeze({ id: 'tight', label: 'Tight 0.10', labelKey: 'hud.threadClearance.tight', mm: 0.1, hint: '0.10 mm radial clearance (SLA / fine resin 3D print)', hintKey: 'hud.threadClearance.tightHint' }),
  Object.freeze({ id: 'standard', label: 'Standard 0.15', labelKey: 'hud.threadClearance.standard', mm: 0.15, hint: '0.15 mm radial clearance (calibrated FDM 3D print)', hintKey: 'hud.threadClearance.standardHint' }),
  Object.freeze({ id: 'loose', label: 'Loose 0.25', labelKey: 'hud.threadClearance.loose', mm: 0.25, hint: '0.25 mm radial clearance (draft FDM / easy hand-spin)', hintKey: 'hud.threadClearance.looseHint' }),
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

export interface WaveADiagnosticSummary {
  readonly kind: 'import-budget' | 'rail-intersection';
  readonly code: string;
  readonly badge: string;
  readonly actionHint: string;
}

const BUDGET_CODE_RE = /\b(STEP|IGES|DXF|STL|THREEMF)_BUDGET_EXCEEDED\b/i;
const RAIL_CODE_RE = /\b(SELF_INTERSECTING_RAIL|CROSSING_GUIDE_RAILS)\b/i;

/**
 * Parses `v0.3.1` Wave A structured `KernelDiagnostic` codes (`*_BUDGET_EXCEEDED` with measured/limit
 * and `SELF_INTERSECTING_RAIL` / `CROSSING_GUIDE_RAILS`) for enhanced Studio notice badges.
 */
export function parseWaveADiagnosticSummary(notice: StudioNotice | null | undefined): WaveADiagnosticSummary | null {
  if (!notice) return null;
  const combined = `${notice.title ?? ''}\n${notice.hint ?? ''}\n${notice.detail ?? ''}`;
  const budgetMatch = BUDGET_CODE_RE.exec(combined);
  if (budgetMatch) {
    const code = budgetMatch[0].toUpperCase();
    const measuredMatch = /measured[:=\s]+([\d,._]+)\s*([a-zA-Z]+)?/i.exec(combined);
    const limitMatch = /limit[:=\s]+([\d,._]+)\s*([a-zA-Z]+)?/i.exec(combined);
    const ratio = measuredMatch && limitMatch
      ? `${measuredMatch[1]} / ${limitMatch[1]}${limitMatch[2] ? ` ${limitMatch[2]}` : ''}`
      : 'Import safety limit reached';
    return {
      kind: 'import-budget',
      code,
      badge: `${code} · ${ratio}`,
      actionHint: 'Raise import limit (maxBytes / maxEntities) in import options or simplify the input file.',
    };
  }
  const railMatch = RAIL_CODE_RE.exec(combined);
  if (railMatch) {
    const code = railMatch[0].toUpperCase();
    const locMatch = /\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/.exec(combined);
    return {
      kind: 'rail-intersection',
      code,
      badge: locMatch ? `${code} @ (${locMatch[1]}, ${locMatch[2]}, ${locMatch[3]}) mm` : code,
      actionHint: 'Adjust sweep path or loft guide rail control points so rails do not cross or self-intersect.',
    };
  }
  return null;
}
