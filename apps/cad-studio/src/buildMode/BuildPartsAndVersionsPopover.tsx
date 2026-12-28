import { useMemo, useState } from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type {
  BarocadFlexPipeSpec,
  BarocadGearInstanceSpec,
  BarocadInstanceSpec,
  BarocadMateSpec,
  BarocadStudySpec,
} from './barocadCompiler';
import {
  BUILD_PART_MATERIAL_PRESET_OPTIONS,
  resolvePartAppearanceInfo,
  type BuildPartMaterialPresetId,
} from './buildLookPresets';
import type { BuildLookPreset, BuildVersionSnapshot } from './buildModeTypes';

export const MAX_BUILD_VERSION_SNAPSHOTS = 25;

export interface BuildVersionSnapshotSeedInput {
  readonly doc: StudioDoc;
  readonly render: RenderSettings;
  readonly bodyCount: number;
  readonly label: string;
  readonly barocadSource?: string | null;
  readonly lookPreset?: BuildLookPreset;
  readonly mates?: readonly BarocadMateSpec[];
  readonly studies?: readonly BarocadStudySpec[];
  readonly gears?: readonly BarocadGearInstanceSpec[];
  readonly flexPipes?: readonly BarocadFlexPipeSpec[];
  readonly instances?: readonly BarocadInstanceSpec[];
  readonly timestamp?: number;
}

export function createInitialVersionSnapshot(
  input: BuildVersionSnapshotSeedInput,
): BuildVersionSnapshot {
  const ts = input.timestamp ?? Date.now();
  return {
    id: `v1-${ts}`,
    versionNumber: 1,
    label: input.label.trim() || 'Initial model',
    timestamp: ts,
    doc: input.doc,
    render: input.render,
    barocadSource: input.barocadSource ?? null,
    bodyCount: Math.max(0, input.bodyCount),
    ...(input.lookPreset ? { lookPreset: input.lookPreset } : {}),
    ...(input.mates ? { mates: input.mates } : {}),
    ...(input.studies ? { studies: input.studies } : {}),
    ...(input.gears ? { gears: input.gears } : {}),
    ...(input.flexPipes ? { flexPipes: input.flexPipes } : {}),
    ...(input.instances ? { instances: input.instances } : {}),
  };
}

export function summarizeVersionLabel(rawLabel: string, fallback = 'Update'): string {
  const singleLine = rawLabel.replace(/\s+/g, ' ').trim();
  if (!singleLine) return fallback;
  return singleLine.length > 36 ? `${singleLine.slice(0, 35)}…` : singleLine;
}

export function appendVersionSnapshot(
  snapshots: readonly BuildVersionSnapshot[],
  input: BuildVersionSnapshotSeedInput,
): readonly BuildVersionSnapshot[] {
  const prevMax = snapshots.reduce((max, s) => Math.max(max, s.versionNumber), 0);
  const nextVersion = prevMax + 1;
  const ts = input.timestamp ?? Date.now();
  const nextSnap: BuildVersionSnapshot = {
    id: `v${nextVersion}-${ts}-${Math.random().toString(36).slice(2, 6)}`,
    versionNumber: nextVersion,
    label: summarizeVersionLabel(input.label),
    timestamp: ts,
    doc: input.doc,
    render: input.render,
    barocadSource: input.barocadSource ?? null,
    bodyCount: Math.max(0, input.bodyCount),
    ...(input.lookPreset ? { lookPreset: input.lookPreset } : {}),
    ...(input.mates ? { mates: input.mates } : {}),
    ...(input.studies ? { studies: input.studies } : {}),
    ...(input.gears ? { gears: input.gears } : {}),
    ...(input.flexPipes ? { flexPipes: input.flexPipes } : {}),
    ...(input.instances ? { instances: input.instances } : {}),
  };
  const combined = [...snapshots, nextSnap];
  return combined.length > MAX_BUILD_VERSION_SNAPSHOTS
    ? combined.slice(combined.length - MAX_BUILD_VERSION_SNAPSHOTS)
    : combined;
}

export function findVersionSnapshotById(
  snapshots: readonly BuildVersionSnapshot[],
  snapshotId: string,
): BuildVersionSnapshot | null {
  return snapshots.find(s => s.id === snapshotId) ?? null;
}

export interface BuildPartSummaryItem {
  readonly index: number;
  readonly key: string;
  readonly name: string;
  readonly dimsMm: readonly [number, number, number];
  readonly dimsLabel: string;
  readonly colorHex: string;
  readonly materialPresetId: BuildPartMaterialPresetId;
  readonly hidden: boolean;
  readonly isolated: boolean;
}

export function computePartDimensionsMm(
  body: Pick<BodyResult, 'mesh'>,
): readonly [number, number, number] {
  const bounds = body.mesh?.bounds;
  if (
    bounds
    && Number.isFinite(bounds.min[0]) && Number.isFinite(bounds.max[0])
    && Number.isFinite(bounds.min[1]) && Number.isFinite(bounds.max[1])
    && Number.isFinite(bounds.min[2]) && Number.isFinite(bounds.max[2])
  ) {
    const w = Math.max(0, Math.round((bounds.max[0] - bounds.min[0]) * 10) / 10);
    const d = Math.max(0, Math.round((bounds.max[1] - bounds.min[1]) * 10) / 10);
    const h = Math.max(0, Math.round((bounds.max[2] - bounds.min[2]) * 10) / 10);
    return [w, d, h];
  }
  const pos = body.mesh?.positions;
  if (!pos || pos.length < 3) return [0, 0, 0];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) return [0, 0, 0];
  return [
    Math.max(0, Math.round((maxX - minX) * 10) / 10),
    Math.max(0, Math.round((maxY - minY) * 10) / 10),
    Math.max(0, Math.round((maxZ - minZ) * 10) / 10),
  ];
}

export function buildPartSummaryItems(
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  hiddenBodyKeys: ReadonlySet<string>,
  isolatedBodyKeys: ReadonlySet<string>,
  fallbackPartLabel: (oneBasedIndex: number) => string,
  render?: RenderSettings,
): readonly BuildPartSummaryItem[] {
  return bodies.map((body, idx) => {
    const docBodyName = doc.bodies?.[body.key]?.name?.trim();
    const rawBodyName = (body as { readonly name?: string }).name?.trim();
    const name = docBodyName || rawBodyName || fallbackPartLabel(idx + 1);
    const dimsMm = computePartDimensionsMm(body);
    const { colorHex, materialPresetId } = resolvePartAppearanceInfo(render, doc, body.key);
    return {
      index: idx,
      key: body.key,
      name,
      dimsMm,
      dimsLabel: `${dimsMm[0]}×${dimsMm[1]}×${dimsMm[2]} mm`,
      colorHex,
      materialPresetId,
      hidden: hiddenBodyKeys.has(body.key),
      isolated: isolatedBodyKeys.has(body.key),
    };
  });
}

export function togglePartHiddenKey(
  hiddenKeys: ReadonlySet<string>,
  isolatedKeys: ReadonlySet<string>,
  bodyKey: string,
): { readonly hiddenKeys: Set<string>; readonly isolatedKeys: Set<string> } {
  const nextHidden = new Set(hiddenKeys);
  const nextIsolated = new Set(isolatedKeys);
  if (nextHidden.has(bodyKey)) {
    nextHidden.delete(bodyKey);
  } else {
    nextHidden.add(bodyKey);
    nextIsolated.delete(bodyKey);
  }
  return { hiddenKeys: nextHidden, isolatedKeys: nextIsolated };
}

export function togglePartIsolatedKey(
  hiddenKeys: ReadonlySet<string>,
  isolatedKeys: ReadonlySet<string>,
  bodyKey: string,
): { readonly hiddenKeys: Set<string>; readonly isolatedKeys: Set<string> } {
  const nextHidden = new Set(hiddenKeys);
  const nextIsolated = new Set(isolatedKeys);
  if (nextIsolated.has(bodyKey)) {
    nextIsolated.delete(bodyKey);
  } else {
    nextIsolated.clear();
    nextIsolated.add(bodyKey);
    nextHidden.delete(bodyKey);
  }
  return { hiddenKeys: nextHidden, isolatedKeys: nextIsolated };
}

export function resolveViewportBodyFilterIndices(
  bodies: readonly Pick<BodyResult, 'key'>[],
  hiddenBodyKeys: ReadonlySet<string>,
  isolatedBodyKeys: ReadonlySet<string>,
): {
  readonly hiddenIndices: Set<number>;
  readonly isolatedIndices: Set<number> | undefined;
} {
  const hiddenIndices = new Set<number>();
  const isolatedSet = new Set<number>();
  bodies.forEach((b, idx) => {
    if (hiddenBodyKeys.has(b.key)) hiddenIndices.add(idx);
    if (isolatedBodyKeys.has(b.key) && !hiddenBodyKeys.has(b.key)) isolatedSet.add(idx);
  });
  return {
    hiddenIndices,
    isolatedIndices: isolatedSet.size > 0 ? isolatedSet : undefined,
  };
}

export interface BuildVersionHistoryMenuProps {
  readonly snapshots: readonly BuildVersionSnapshot[];
  readonly activeVersionId: string | null;
  readonly onRestoreVersion: (snapshotId: string) => void;
  readonly onClose: () => void;
}

export function BuildVersionHistoryMenu({
  snapshots,
  activeVersionId,
  onRestoreVersion,
  onClose,
}: BuildVersionHistoryMenuProps) {
  const t = useStudioT();
  const ordered = [...snapshots].reverse();

  return (
    <div
      className="absolute left-0 top-full z-40 mt-1.5 w-80 rounded-xl border border-[#2a3142] bg-[#151821]/98 p-2.5 shadow-2xl backdrop-blur-md"
      data-build-version-menu="true"
      onClick={event => event.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-[12px] font-semibold text-[#f1f5f9]">
          {t('buildMode.version.menuTitle', { count: snapshots.length })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="size-6 p-0 text-[#94a3b8] hover:text-white"
          onClick={onClose}
        >
          <Icon name="close" small />
        </Button>
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
        {ordered.map(snap => {
          const isActive = snap.id === activeVersionId;
          return (
            <div
              key={snap.id}
              className={
                isActive
                  ? 'flex items-center justify-between gap-2 rounded-lg border border-primary/60 bg-primary/15 px-2.5 py-2 text-[12px]'
                  : 'flex items-center justify-between gap-2 rounded-lg border border-[#232836] bg-[#1b202d] px-2.5 py-2 text-[12px]'
              }
              data-build-version-item={snap.versionNumber}
              data-build-version-active={isActive ? 'true' : undefined}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 font-mono text-[12px] font-semibold text-[#7db4ff]">
                    {t('buildMode.versionPill', { version: snap.versionNumber })}
                  </span>
                  <span className="truncate font-medium text-[#f1f5f9]" title={snap.label}>
                    {snap.label}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[#94a3b8]">
                  {t('buildMode.version.bodyCount', { count: snap.bodyCount })}
                </div>
              </div>

              {isActive ? (
                <span className="shrink-0 rounded-md border border-primary bg-primary/20 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {t('buildMode.version.activeBadge')}
                </span>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 shrink-0 border-[#2a3142] bg-[#151821] px-2.5 text-[12px] font-medium text-[#e2e8f0] hover:border-primary hover:bg-primary/20 hover:text-white"
                  onClick={() => {
                    onRestoreVersion(snap.id);
                    onClose();
                  }}
                  data-build-version-restore={snap.versionNumber}
                >
                  {t('buildMode.version.restore')}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface BuildPartSummaryGroup {
  readonly groupKey: string;
  readonly label: string;
  readonly count: number;
  readonly items: readonly BuildPartSummaryItem[];
  readonly allHidden: boolean;
  readonly allIsolated: boolean;
  readonly anyIsolated: boolean;
  readonly colorHex: string;
  readonly commonMaterialPresetId: BuildPartMaterialPresetId;
  readonly dimsLabel: string;
}

const INSTANCE_TOKEN_RE =
  /(?:_(?:fl|fr|rl|rr)|_(?:left|right|front|rear|port|stbd|top|bottom|upper|lower|east|west)|_(?:l|r)\d*|_\d+)$/i;

function normalizeInstanceRoot(rawRoot: string): string {
  const trimmed = rawRoot.trim();
  const stripped = trimmed.replace(INSTANCE_TOKEN_RE, '');
  return stripped.length >= 2 ? stripped : trimmed;
}

interface LeafInstanceMatch {
  readonly templateName: string;
  readonly subPart: string;
  readonly depth: number;
  readonly size: number;
}

function buildLeafInstanceMap(
  instances?: readonly BarocadInstanceSpec[],
): ReadonlyMap<string, LeafInstanceMatch> {
  const map = new Map<string, LeafInstanceMatch>();
  if (!instances || instances.length === 0) return map;
  for (const inst of instances) {
    const templateName = inst.templateName.trim();
    const instanceName = inst.instanceName.trim();
    if (!templateName || !instanceName) continue;
    const depth = instanceName.split('.').length;
    const size = inst.bodyIds.length;
    for (const rawBodyId of inst.bodyIds) {
      const bodyId = rawBodyId.trim();
      if (!bodyId) continue;
      let subPart = '';
      if (bodyId.startsWith(`${instanceName}.`)) {
        subPart = bodyId.slice(instanceName.length + 1);
      } else if (bodyId.startsWith(`${instanceName}_`)) {
        subPart = bodyId.slice(instanceName.length + 1);
      } else if (size > 1) {
        subPart = bodyId;
      }
      const prev = map.get(bodyId);
      if (!prev || size < prev.size || (size === prev.size && depth > prev.depth)) {
        map.set(bodyId, { templateName, subPart, depth, size });
      }
    }
  }
  return map;
}

/**
 * Groups repeated placed instances using compiler-authoritative `res.instances` metadata first
 * (preferring the innermost leaf template for nested subassemblies), and falls back to the prefix
 * heuristic (`wheel_fl/fr/rl/rr.*`, `airwing_jet_1..4.*`, `base_bolt_1..6`) when no instance entry matches.
 */
export function groupBuildPartSummaryItems(
  items: readonly BuildPartSummaryItem[],
  instances?: readonly BarocadInstanceSpec[],
): readonly BuildPartSummaryGroup[] {
  const leafByBodyId = buildLeafInstanceMap(instances);
  const bucketMap = new Map<string, { readonly label: string; readonly items: BuildPartSummaryItem[] }>();
  const order: string[] = [];

  for (const item of items) {
    const matched = leafByBodyId.get(item.name);
    let groupKey: string;
    let label: string;
    if (matched) {
      groupKey = `inst::${matched.templateName}::${matched.subPart}`;
      label = matched.subPart ? `${matched.templateName} · ${matched.subPart}` : matched.templateName;
    } else {
      const dotIdx = item.name.indexOf('.');
      if (dotIdx > 0) {
        const rawRoot = item.name.slice(0, dotIdx);
        const rest = item.name.slice(dotIdx + 1);
        const canonicalRoot = normalizeInstanceRoot(rawRoot);
        groupKey = `${canonicalRoot}::${rest}`;
        label = `${canonicalRoot} · ${rest}`;
      } else {
        const canonicalRoot = normalizeInstanceRoot(item.name);
        groupKey = `flat::${canonicalRoot}::${item.dimsLabel}`;
        label = canonicalRoot;
      }
    }

    const existing = bucketMap.get(groupKey);
    if (existing) {
      existing.items.push(item);
    } else {
      bucketMap.set(groupKey, { label, items: [item] });
      order.push(groupKey);
    }
  }

  return order.map(groupKey => {
    const bucket = bucketMap.get(groupKey)!;
    const members = bucket.items;
    const first = members[0]!;
    const allSameMat = members.every(m => m.materialPresetId === first.materialPresetId);
    const allSameDims = members.every(m => m.dimsLabel === first.dimsLabel);
    return {
      groupKey,
      label: members.length > 1 ? bucket.label : first.name,
      count: members.length,
      items: members,
      allHidden: members.every(m => m.hidden),
      allIsolated: members.every(m => m.isolated),
      anyIsolated: members.some(m => m.isolated),
      colorHex: first.colorHex,
      commonMaterialPresetId: allSameMat ? first.materialPresetId : 'original',
      dimsLabel: allSameDims ? first.dimsLabel : first.dimsLabel,
    };
  });
}

export interface BuildPartsPopoverProps {
  readonly items: readonly BuildPartSummaryItem[];
  readonly instances?: readonly BarocadInstanceSpec[];
  readonly hasActiveFilter: boolean;
  readonly onToggleIsolate: (bodyKey: string) => void;
  readonly onToggleHidden: (bodyKey: string) => void;
  readonly onToggleGroupIsolate?: (bodyKeys: readonly string[]) => void;
  readonly onToggleGroupHidden?: (bodyKeys: readonly string[]) => void;
  readonly onChangePartMaterial?: (
    bodyKey: string,
    presetId: BuildPartMaterialPresetId,
  ) => void;
  readonly onChangePartGroupMaterial?: (
    bodyKeys: readonly string[],
    presetId: BuildPartMaterialPresetId,
    groupLabel: string,
  ) => void;
  readonly onShowAll: () => void;
  readonly onClose: () => void;
}

export function BuildPartsPopover({
  items,
  instances,
  hasActiveFilter,
  onToggleIsolate,
  onToggleHidden,
  onToggleGroupIsolate,
  onToggleGroupHidden,
  onChangePartMaterial,
  onChangePartGroupMaterial,
  onShowAll,
  onClose,
}: BuildPartsPopoverProps) {
  const t = useStudioT();
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const groups = useMemo(() => groupBuildPartSummaryItems(items, instances), [instances, items]);

  const toggleExpanded = (groupKey: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const renderSinglePartRow = (part: BuildPartSummaryItem, indented: boolean) => (
    <div
      key={part.key}
      className={
        part.isolated
          ? `flex items-center justify-between gap-2 rounded-xl border border-primary/60 bg-primary/15 px-2.5 py-2${indented ? ' ml-5' : ''}`
          : part.hidden
            ? `flex items-center justify-between gap-2 rounded-xl border border-[#232836] bg-[#141822]/75 px-2.5 py-2 opacity-70${indented ? ' ml-5' : ''}`
            : `flex items-center justify-between gap-2 rounded-xl border border-[#232836] bg-[#1b202d] px-2.5 py-2${indented ? ' ml-5' : ''}`
      }
      data-build-part-row={part.key}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          className="shrink-0"
          aria-hidden="true"
          data-build-part-swatch={part.key}
        >
          <circle
            cx="6"
            cy="6"
            r="5"
            fill={part.colorHex}
            stroke="#64748b"
            strokeWidth="1"
          />
        </svg>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-medium text-[#f1f5f9]" title={part.name}>
            {part.name}
          </div>
          <div className="font-mono text-[11px] text-[#94a3b8]">{part.dimsLabel}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {onChangePartMaterial && (
          <Select
            value={part.materialPresetId}
            onValueChange={v =>
              onChangePartMaterial(
                part.key,
                v as BuildPartMaterialPresetId,
              )
            }
          >
            <SelectTrigger
              aria-label={t('buildMode.parts.materialAria', { part: part.name })}
              data-build-part-material={part.key}
              className="h-7 w-[116px] shrink-0 rounded-lg border-[#2a3142] bg-[#151821] pl-2 pr-2 text-[12px] text-[#e2e8f0]"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BUILD_PART_MATERIAL_PRESET_OPTIONS.map(opt => (
                <SelectItem key={opt.id} value={opt.id} className="text-[12px]">
                  {t(opt.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Button
          type="button"
          variant="outline"
          size="xs"
          aria-pressed={part.isolated}
          onClick={() => onToggleIsolate(part.key)}
          data-build-part-isolate={part.key}
          className={
            part.isolated
              ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
              : 'h-7 border-[#2a3142] bg-[#151821] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
          }
        >
          {part.isolated ? t('buildMode.parts.isolated') : t('buildMode.parts.isolate')}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="xs"
          aria-pressed={!part.hidden}
          onClick={() => onToggleHidden(part.key)}
          data-build-part-visibility={part.key}
          className={
            part.hidden
              ? 'h-7 gap-1 border-[#2a3142] bg-[#151821] px-2 text-[12px] font-medium text-[#94a3b8] hover:text-white'
              : 'h-7 gap-1 border-[#2a3142] bg-[#151821] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
          }
        >
          <Icon name={part.hidden ? 'visibility_off' : 'visibility'} small />
          <span>{part.hidden ? t('buildMode.parts.show') : t('buildMode.parts.hide')}</span>
        </Button>
      </div>
    </div>
  );

  return (
    <div
      className="pointer-events-auto absolute bottom-16 left-1/2 z-30 w-[500px] max-w-[94vw] -translate-x-1/2 rounded-2xl border border-[#2a3142] bg-[#151821]/95 p-3 shadow-2xl backdrop-blur-md"
      data-build-parts-popover="true"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[#f1f5f9]">
          {t('buildMode.parts.title', { count: items.length })}
        </span>
        <div className="flex items-center gap-1">
          {hasActiveFilter && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-6 border-primary/50 bg-primary/15 px-2 text-[11px] font-semibold text-[#7db4ff] hover:bg-primary/25 hover:text-white"
              onClick={onShowAll}
              data-build-parts-show-all="true"
            >
              {t('buildMode.parts.showAll')}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="size-6 p-0 text-[#94a3b8] hover:text-white"
            onClick={onClose}
          >
            <Icon name="close" small />
          </Button>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="py-2 text-[12px] text-[#94a3b8]">{t('buildMode.parts.empty')}</p>
      ) : (
        <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
          {groups.map(group => {
            if (group.count === 1) {
              return renderSinglePartRow(group.items[0]!, false);
            }
            const expanded = expandedGroups.has(group.groupKey);
            const memberKeys = group.items.map(m => m.key);
            return (
              <div key={group.groupKey} className="space-y-1" data-build-part-group={group.groupKey}>
                <div
                  className={
                    group.allIsolated
                      ? 'flex items-center justify-between gap-1.5 rounded-xl border border-primary/60 bg-primary/15 px-2 py-2'
                      : group.allHidden
                        ? 'flex items-center justify-between gap-1.5 rounded-xl border border-[#232836] bg-[#141822]/75 px-2 py-2 opacity-70'
                        : 'flex items-center justify-between gap-1.5 rounded-xl border border-[#2a3142] bg-[#1b202d] px-2 py-2'
                  }
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-expanded={expanded}
                      aria-label={
                        expanded
                          ? t('buildMode.parts.collapseGroupAria', { part: group.label, count: group.count })
                          : t('buildMode.parts.expandGroupAria', { part: group.label, count: group.count })
                      }
                      onClick={() => toggleExpanded(group.groupKey)}
                      data-build-part-group-toggle={group.groupKey}
                      className="size-6 shrink-0 p-0 text-[#94a3b8] hover:text-white"
                    >
                      <Icon name={expanded ? 'expand_more' : 'chevron_right'} small />
                    </Button>
                    <svg width="12" height="12" viewBox="0 0 12 12" className="shrink-0" aria-hidden="true">
                      <circle cx="6" cy="6" r="5" fill={group.colorHex} stroke="#64748b" strokeWidth="1" />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold text-[#f1f5f9]" title={group.label}>
                          {group.label}
                        </span>
                        <span
                          className="shrink-0 rounded-md border border-primary/40 bg-primary/15 px-1.5 py-0 font-mono text-[11px] font-semibold text-[#7db4ff]"
                          data-build-part-group-count={group.count}
                        >
                          {t('buildMode.parts.groupCountBadge', { count: group.count })}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#94a3b8]">{group.dimsLabel}</div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {(onChangePartGroupMaterial || onChangePartMaterial) && (
                      <Select
                        value={group.commonMaterialPresetId}
                        onValueChange={v => {
                          const nextMat = v as BuildPartMaterialPresetId;
                          if (onChangePartGroupMaterial) {
                            onChangePartGroupMaterial(memberKeys, nextMat, group.label);
                          } else {
                            onChangePartMaterial?.(memberKeys[0]!, nextMat);
                          }
                        }}
                      >
                        <SelectTrigger
                          aria-label={t('buildMode.parts.groupMaterialAria', { part: group.label, count: group.count })}
                          data-build-part-group-material={group.groupKey}
                          className="h-7 w-[112px] shrink-0 rounded-lg border-[#2a3142] bg-[#151821] pl-2 pr-2 text-[12px] text-[#e2e8f0]"
                          size="sm"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {BUILD_PART_MATERIAL_PRESET_OPTIONS.map(opt => (
                            <SelectItem key={opt.id} value={opt.id} className="text-[12px]">
                              {t(opt.labelKey)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      aria-pressed={group.allIsolated}
                      onClick={() => {
                        if (onToggleGroupIsolate) onToggleGroupIsolate(memberKeys);
                        else onToggleIsolate(memberKeys[0]!);
                      }}
                      data-build-part-group-isolate={group.groupKey}
                      className={
                        group.allIsolated
                          ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-white'
                          : 'h-7 border-[#2a3142] bg-[#151821] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                      }
                    >
                      {group.allIsolated ? t('buildMode.parts.isolated') : t('buildMode.parts.isolate')}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      aria-pressed={!group.allHidden}
                      onClick={() => {
                        if (onToggleGroupHidden) onToggleGroupHidden(memberKeys);
                        else onToggleHidden(memberKeys[0]!);
                      }}
                      data-build-part-group-visibility={group.groupKey}
                      className={
                        group.allHidden
                          ? 'h-7 gap-1 border-[#2a3142] bg-[#151821] px-2 text-[12px] font-medium text-[#94a3b8] hover:text-white'
                          : 'h-7 gap-1 border-[#2a3142] bg-[#151821] px-2 text-[12px] font-medium text-[#cbd5e1] hover:text-white'
                      }
                    >
                      <Icon name={group.allHidden ? 'visibility_off' : 'visibility'} small />
                      <span>{group.allHidden ? t('buildMode.parts.groupShowAll') : t('buildMode.parts.groupHideAll')}</span>
                    </Button>
                  </div>
                </div>
                {expanded && (
                  <div className="space-y-1">
                    {group.items.map(member => renderSinglePartRow(member, true))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
