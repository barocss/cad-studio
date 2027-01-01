import { featureLabel, fmt, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { detect2DLinearPatternPair, parsePatternSkipIndices } from '../app/mcadAxisUnconstrainedCommands';
import { resolveHollowFeatureLabel } from '../features/mesh/meshConversionAndHollowGuards';

export interface HistoryChipSummary {
  /** Short feature title (e.g. "Extrude 26 mm" or "Hole"). */
  label: string;
  /** Step position badge, e.g. "Step 3 / 8". */
  stepTag: string;
  /** Compact key-dimension / parameter summary, e.g. "height = hub_height (26 mm)". */
  dims: string | null;
  /** Status tags such as "suppressed", "rolled back", "held". */
  status: string | null;
  /** Full accessible tooltip combining all details. */
  tooltip: string;
  /** Secondary hint line for data-tip-desc. */
  desc: string;
}

function formatDimValue(raw: unknown, params: Record<string, number> | undefined): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return `${fmt(raw)} mm`;
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.parameter === 'string') {
      const val = params?.[rec.parameter];
      return val !== undefined ? `${rec.parameter} (${fmt(val)} mm)` : rec.parameter;
    }
    if (typeof rec.expr === 'string') return rec.expr;
  }
  return null;
}

const DIM_FIELDS: readonly [string, string][] = [
  ['height', 'H'],
  ['depth', 'D'],
  ['radius', 'R'],
  ['thickness', 'T'],
  ['distance', 'Dist'],
  ['angle', 'Angle'],
  ['count', 'Count'],
  ['size', 'Size'],
];

/** Extracts up to 2 key dimensions or parameter bindings from a ModelNode for rich hover tooltips. */
export function extractNodeDimSummary(node: ModelNode, doc: StudioDoc): string | null {
  const rec = node as unknown as Record<string, unknown>;
  const parts: string[] = [];
  for (const [key, short] of DIM_FIELDS) {
    if (parts.length >= 2) break;
    if (!(key in rec)) continue;
    const raw = rec[key];
    if (key === 'size' && Array.isArray(raw)) {
      const vals = raw.map(v => formatDimValue(v, doc.parameters)).filter(Boolean);
      if (vals.length) parts.push(vals.join(' × '));
      continue;
    }
    if (key === 'count' && typeof raw === 'number') {
      parts.push(`${short}: ${raw}×`);
      continue;
    }
    if (key === 'angle' && typeof raw === 'number') {
      parts.push(`${short}: ${fmt(raw)}°`);
      continue;
    }
    const formatted = formatDimValue(raw, doc.parameters);
    if (formatted) parts.push(`${short}: ${formatted}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

/** Builds a rich, human-readable hover summary for a feature chip in FeatureHistoryBar (#1801, #635). */
export function buildHistoryChipSummary(
  doc: StudioDoc,
  nodeIndex: number,
  markerAt: number,
  locale: StudioLocale = loadStudioLocale(),
  visiblePosition?: { readonly index: number; readonly total: number },
): HistoryChipSummary {
  const node = doc.nodes[nodeIndex];
  const pair2d = detect2DLinearPatternPair(doc.nodes, nodeIndex);
  const madeLinear = node?.kind === 'union' && node.made?.command === 'linear-pattern' ? node.made : null;
  let label = resolveHollowFeatureLabel(doc.nodes, nodeIndex, locale)
    ?? formatTreeFeatureLabel(featureLabel(node, nodeIndex, doc.nodes), locale, doc.parameters);
  if (node?.kind === 'pulley' && typeof node.grooves === 'number' && node.grooves > 1 && !/\bgrooves?\b|홈/.test(label)) {
    label = `${label} · ${studioT(locale, 'parts.body.pulleyGrooves', { count: node.grooves })}`;
  }
  if (node?.kind === 'chamfer' && node.distance2 !== undefined) {
    const d2Text = formatDimValue(node.distance2, doc.parameters)?.replace(/ mm$/, '');
    if (d2Text && !label.includes('×')) {
      label = `${label} × ${d2Text}`;
    }
  }
  if (pair2d && pair2d.secondary === nodeIndex) {
    const p1 = doc.nodes[pair2d.primary] as Extract<ModelNode, { kind: 'linear-pattern' }>;
    const p2 = doc.nodes[pair2d.secondary] as Extract<ModelNode, { kind: 'linear-pattern' }>;
    label = studioT(locale, 'pattern.label.linear2d', { c1: p1.count, c2: p2.count });
  } else if (madeLinear?.values) {
    const c1 = Number(madeLinear.values.count ?? 2);
    const c2 = Math.max(1, Math.round(Number(madeLinear.values.count2 ?? 1)));
    const skipped = parsePatternSkipIndices(madeLinear.values.skipIndices, c1 * c2).length;
    const grid = c2 > 1 ? `${c1}×${c2}` : `${c1}×`;
    label = skipped > 0
      ? studioT(locale, 'pattern.label.linearSkipped', { grid, skipped })
      : c2 > 1
        ? studioT(locale, 'pattern.label.linear2d', { c1, c2 })
        : formatTreeFeatureLabel(`Linear pattern ${c1}×`, locale);
  }
  const stepTag = visiblePosition && visiblePosition.total > 0
    ? studioT(locale, 'historyBar.stepTag', { current: visiblePosition.index + 1, total: visiblePosition.total })
    : studioT(locale, 'historyBar.stepTag', { current: nodeIndex + 1, total: doc.nodes.length });
  const dims = extractNodeDimSummary(node, doc);

  const statuses: string[] = [];
  if (nodeIndex >= markerAt) statuses.push('rolled back');
  if (node.held) statuses.push(`held: ${node.held}`);
  else if (node.suppressed) statuses.push('suppressed');
  if (node.rematched) {
    statuses.push(`rematched: ${Object.entries(node.rematched).map(([now, was]) => `${was} → ${now}`).join(', ')}`);
  }
  const status = statuses.length ? statuses.join(' · ') : null;

  const isSketch = node.kind === 'sketch' || node.kind === 'driven-sketch';
  const actionHint = isSketch
    ? studioT(locale, 'history.chip.hintSketch')
    : studioT(locale, 'history.chip.hintFeature');

  const descParts = [stepTag, dims, status, actionHint].filter(Boolean);
  const desc = descParts.join(' · ');
  const tooltip = `${label} (${stepTag})${dims ? ` · ${dims}` : ''}${status ? ` · [${status}]` : ''} · ${actionHint}`;

  return { label, stepTag, dims, status, tooltip, desc };
}
