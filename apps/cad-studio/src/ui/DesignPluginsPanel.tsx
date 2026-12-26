import { useEffect, useMemo, useState } from 'react';
import { withLook } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  CONVERGENT_BOUNDS,
  CONVERGENT_DEFAULTS,
  CONVERGENT_OPS,
  MOLD_PARTING_MODES,
  MOLD_SPLIT_BOUNDS,
  MOLD_SPLIT_DEFAULTS,
  PULL_AXES,
  VCARVE_BOUNDS,
  VCARVE_DEFAULTS,
  VCARVE_MODES,
  appendBrepSolidToDoc,
  appendMeshPayloadToDoc,
  appendMoldToolingToDoc,
  clampConvergentParams,
  findConvergentOutOfRangeIssues,
  clampMoldSplitParams,
  computeMoldSourceSignature,
  isMoldToolingBodyName,
  runConvergentMeshWorkflow,
  runMoldToolingSplitWorkflow,
  runVCarveTextWorkflow,
  stripDuplicateMeshPrefix,
  validateMoldSplitDraftInputs,
  type ConvergentOpKind,
  type ConvergentParams,
  type DesignPluginDisabledReason,
  type DesignPluginTab,
  type MoldPartingMode,
  type MoldSplitParams,
  type PullAxisId,
  type VCarveMode,
  type VCarveParams,
  type VCarveWorkflowResult,
} from './designPluginsModel';

export interface DesignPluginsPanelProps {
  readonly doc: StudioDoc;
  readonly initialTab?: DesignPluginTab;
  readonly activeTab?: DesignPluginTab;
  readonly onChangeTab?: (tab: DesignPluginTab) => void;
  readonly selectedBody?: BodyResult | null;
  readonly selectedBodyName?: string | null;
  readonly onCommitDoc?: (nextDoc: StudioDoc) => boolean;
  readonly onNotify?: (title: string, hint?: string) => void;
  readonly onClose?: () => void;
}

const TABS: readonly DesignPluginTab[] = Object.freeze(['convergent', 'mold', 'vcarve']);

const TAB_I18N: Readonly<Record<DesignPluginTab, StudioI18nKey>> = Object.freeze({
  convergent: 'designPlugins.tab.convergent',
  mold: 'designPlugins.tab.mold',
  vcarve: 'designPlugins.tab.vcarve',
});

const CONVERGENT_OP_I18N: Readonly<Record<ConvergentOpKind, StudioI18nKey>> = Object.freeze({
  'mesh-to-brep': 'designPlugins.convergent.op.meshToBrep',
  'cylindrical-hole': 'designPlugins.convergent.op.cylindricalHole',
  'mounting-boss': 'designPlugins.convergent.op.mountingBoss',
  'datum-plane-cut': 'designPlugins.convergent.op.datumPlaneCut',
});

const PARTING_MODE_I18N: Readonly<Record<MoldPartingMode, StudioI18nKey>> = Object.freeze({
  radiated: 'designPlugins.mold.partingMode.radiated',
  ruled: 'designPlugins.mold.partingMode.ruled',
});

const VCARVE_MODE_I18N: Readonly<Record<VCarveMode, StudioI18nKey>> = Object.freeze({
  vcarve: 'designPlugins.vcarve.mode.vcarve',
  extrude: 'designPlugins.vcarve.mode.extrude',
});

const DISABLED_REASON_I18N: Readonly<Record<DesignPluginDisabledReason, StudioI18nKey>> = Object.freeze({
  noBody: 'designPlugins.disabled.noBody',
  noSolid: 'designPlugins.disabled.noSolid',
  emptyText: 'designPlugins.disabled.emptyText',
});

function VCarveContourPreview({ result }: { readonly result: VCarveWorkflowResult }) {
  const { viewBox, paths, spinePoints } = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const ring of result.contours2D) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (!Number.isFinite(minX)) {
      return { viewBox: '0 0 100 30', paths: [] as string[], spinePoints: [] as readonly [number, number][] };
    }
    const pad = Math.max(2, (maxY - minY) * 0.14);
    const w = Math.max(10, maxX - minX + pad * 2);
    const h = Math.max(10, maxY - minY + pad * 2);
    const flipY = (y: number) => maxY + pad - (y - minY);
    const contourPaths = result.contours2D.map(ring => {
      if (ring.length === 0) return '';
      const head = `M ${(ring[0][0] - minX + pad).toFixed(2)} ${flipY(ring[0][1]).toFixed(2)}`;
      const rest = ring
        .slice(1)
        .map(([x, y]) => `L ${(x - minX + pad).toFixed(2)} ${flipY(y).toFixed(2)}`)
        .join(' ');
      return `${head} ${rest} Z`;
    });
    const pts: [number, number][] = result.medialSpine.map(node => [
      +(node.point2D[0] - minX + pad).toFixed(2),
      +flipY(node.point2D[1]).toFixed(2),
    ]);
    return {
      viewBox: `0 0 ${w.toFixed(2)} ${h.toFixed(2)}`,
      paths: contourPaths,
      spinePoints: pts,
    };
  }, [result.contours2D, result.medialSpine]);

  return (
    <svg
      viewBox={viewBox}
      className="h-24 w-full rounded border border-border/70 bg-muted/30"
      data-vcarve-preview="true"
      aria-hidden="true"
    >
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          className="fill-primary/10 stroke-foreground"
          strokeWidth={0.45}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {spinePoints.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={0.55}
          className="fill-primary"
        />
      ))}
    </svg>
  );
}

export function DesignPluginsPanel({
  doc,
  initialTab = 'convergent',
  activeTab: controlledTab,
  onChangeTab,
  selectedBody = null,
  selectedBodyName = null,
  onCommitDoc,
  onNotify,
  onClose,
}: DesignPluginsPanelProps) {
  const t = useStudioT();
  const [uncontrolledTab, setUncontrolledTab] = useState<DesignPluginTab>(initialTab);
  const tab = controlledTab ?? uncontrolledTab;

  const selectTab = (next: DesignPluginTab) => {
    setStatusMessage(null);
    if (controlledTab === undefined) setUncontrolledTab(next);
    onChangeTab?.(next);
  };

  const [convDraft, setConvDraft] = useState<ConvergentParams>(CONVERGENT_DEFAULTS);
  const [convCommitted, setConvCommitted] = useState<ConvergentParams>(CONVERGENT_DEFAULTS);
  const [convRangeWarning, setConvRangeWarning] = useState<string | null>(null);

  const [moldDraft, setMoldDraft] = useState<MoldSplitParams>(MOLD_SPLIT_DEFAULTS);
  const [moldCommitted, setMoldCommitted] = useState<MoldSplitParams>(MOLD_SPLIT_DEFAULTS);
  const [moldInputs, setMoldInputs] = useState<{ minDraft: string; padding: string; partingOffset: string }>(() => ({
    minDraft: String(MOLD_SPLIT_DEFAULTS.minDraftAngleDeg),
    padding: String(MOLD_SPLIT_DEFAULTS.moldBlockPaddingMM),
    partingOffset: String(MOLD_SPLIT_DEFAULTS.partingOffsetMM),
  }));
  const [lastInsertedMold, setLastInsertedMold] = useState<{ readonly bodyKey: string; readonly sig: string; readonly names: readonly string[] } | null>(null);

  const selectedTopZ = selectedBody?.mesh?.bounds?.max[2] ?? 0;
  const [vcarveDraft, setVcarveDraft] = useState<VCarveParams>(() => ({
    ...VCARVE_DEFAULTS,
    zOffsetMM: Number.isFinite(selectedTopZ) ? +selectedTopZ.toFixed(2) : 0,
  }));
  const [vcarveCommitted, setVcarveCommitted] = useState<VCarveParams>(() => ({
    ...VCARVE_DEFAULTS,
    zOffsetMM: Number.isFinite(selectedTopZ) ? +selectedTopZ.toFixed(2) : 0,
  }));

  useEffect(() => {
    const maxZ = selectedBody?.mesh?.bounds?.max[2];
    if (typeof maxZ === 'number' && Number.isFinite(maxZ)) {
      const z = +maxZ.toFixed(2);
      setVcarveDraft(prev => (prev.zOffsetMM === z ? prev : { ...prev, zOffsetMM: z }));
    }
  }, [selectedBody]);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const convResult = useMemo(
    () => (tab === 'convergent' ? runConvergentMeshWorkflow(selectedBody, convCommitted) : null),
    [tab, selectedBody, convCommitted],
  );

  const moldResult = useMemo(
    () => (tab === 'mold' ? runMoldToolingSplitWorkflow(doc, selectedBody, moldCommitted) : null),
    [tab, doc, selectedBody, moldCommitted],
  );

  const vcarveResult = useMemo(
    () => (tab === 'vcarve' ? runVCarveTextWorkflow(vcarveCommitted) : null),
    [tab, vcarveCommitted],
  );

  const handleAddConvergent = () => {
    if (!onCommitDoc || !convResult?.valid) return;
    const rawBase = selectedBodyName?.trim() || selectedBody?.key || 'Body';
    const base = stripDuplicateMeshPrefix(rawBase);
    const name = `${base} (${t(CONVERGENT_OP_I18N[convResult.params.op])})`;
    // Auto-hide the replaced source mesh body so adding the Convergent result never causes Z-fighting (#1553).
    const baseDoc = selectedBody ? withLook(doc, selectedBody, { hidden: true }) : doc;
    if (convResult.params.op === 'mesh-to-brep' && convResult.meshToBrepResult?.brep) {
      const brep = convResult.meshToBrepResult.brep;
      const nextDoc = appendBrepSolidToDoc(baseDoc, brep, name);
      if (onCommitDoc(nextDoc)) {
        const hint = t('designPlugins.convergent.addedSolidHint', {
          name,
          faces: brep.faces.length.toLocaleString('en-US'),
        });
        setStatusMessage(hint);
        onNotify?.(t('designPlugins.convergent.addedSolidTitle'), hint);
      }
      return;
    }
    if (!convResult.outputMesh) return;
    const nextDoc = appendMeshPayloadToDoc(baseDoc, convResult.outputMesh, name);
    if (onCommitDoc(nextDoc)) {
      const hint = t('designPlugins.convergent.addedHint', {
        name,
        triangles: convResult.outputMesh.triangleCount.toLocaleString('en-US'),
      });
      setStatusMessage(hint);
      onNotify?.(t('designPlugins.convergent.addedTitle'), hint);
    }
  };

  const currentMoldSourceSig = useMemo(
    () => computeMoldSourceSignature(selectedBody),
    [selectedBody],
  );
  const moldIsStale = Boolean(
    lastInsertedMold
    && selectedBody
    && lastInsertedMold.bodyKey === selectedBody.key
    && currentMoldSourceSig
    && lastInsertedMold.sig !== currentMoldSourceSig,
  );

  // Clear mold insertion status message immediately when Undo removes the inserted core/cavity nodes (#1975, #1966).
  useEffect(() => {
    if (!lastInsertedMold) return;
    const stillPresent = lastInsertedMold.names.some(nm => doc.nodes.some(n => n.kind === 'mesh' && n.name === nm));
    if (!stillPresent) {
      setStatusMessage(null);
      setLastInsertedMold(null);
    }
  }, [doc.nodes, lastInsertedMold]);

  const moldValidation = useMemo(
    () =>
      validateMoldSplitDraftInputs(moldInputs, {
        basePartingZ: moldResult?.basePartingZ ?? null,
        pullRangeMM: moldResult?.pullRangeMM ?? null,
      }),
    [moldInputs, moldResult?.basePartingZ, moldResult?.pullRangeMM],
  );
  const moldErrorMessages = useMemo(() => {
    const msgs: string[] = [];
    if (moldValidation.issues.minDraft === 'invalid') msgs.push(t('designPlugins.mold.validation.invalidNumber'));
    else if (moldValidation.issues.minDraft === 'range') {
      msgs.push(t('designPlugins.mold.validation.draftRange', {
        min: MOLD_SPLIT_BOUNDS.minDraftAngleDeg.min,
        max: MOLD_SPLIT_BOUNDS.minDraftAngleDeg.max,
      }));
    }
    if (moldValidation.issues.padding === 'invalid') msgs.push(t('designPlugins.mold.validation.invalidNumber'));
    else if (moldValidation.issues.padding === 'range') {
      msgs.push(t('designPlugins.mold.validation.paddingRange', {
        min: MOLD_SPLIT_BOUNDS.moldBlockPaddingMM.min,
        max: MOLD_SPLIT_BOUNDS.moldBlockPaddingMM.max,
      }));
    }
    if (moldValidation.issues.partingOffset === 'invalid') msgs.push(t('designPlugins.mold.validation.invalidNumber'));
    else if (moldValidation.issues.partingOffset === 'range') {
      msgs.push(t('designPlugins.mold.validation.partingOffsetRange', {
        min: MOLD_SPLIT_BOUNDS.partingOffsetMM.min,
        max: MOLD_SPLIT_BOUNDS.partingOffsetMM.max,
      }));
    } else if (moldValidation.issues.partingOffset === 'outsidePart' && moldResult?.pullRangeMM) {
      msgs.push(t('designPlugins.mold.validation.partingOutsidePart', {
        z: (moldValidation.issues.computedPartingZ ?? 0).toFixed(1),
        min: moldResult.pullRangeMM[0].toFixed(1),
        max: moldResult.pullRangeMM[1].toFixed(1),
      }));
    }
    return msgs;
  }, [moldValidation.issues, moldResult?.pullRangeMM, t]);
  const selectedIsMoldToolingMesh = isMoldToolingBodyName(selectedBodyName);

  const commitMoldDraft = (inputs = moldInputs, baseDraft = moldDraft) => {
    const check = validateMoldSplitDraftInputs(inputs, {
      basePartingZ: moldResult?.basePartingZ ?? null,
      pullRangeMM: moldResult?.pullRangeMM ?? null,
    });
    if (check.hasError || !check.parsed) {
      return;
    }
    const next: MoldSplitParams = {
      ...baseDraft,
      minDraftAngleDeg: check.parsed.minDraftAngleDeg,
      moldBlockPaddingMM: check.parsed.moldBlockPaddingMM,
      partingOffsetMM: check.parsed.partingOffsetMM,
    };
    const clamped = clampMoldSplitParams(next);
    setMoldDraft(clamped);
    setMoldCommitted(clamped);
  };

  const handleAddMold = () => {
    if (!onCommitDoc || !moldResult?.valid || moldValidation.hasError || moldResult.partingOffsetOutOfBounds || !moldResult.cavityMesh || !moldResult.coreMesh) return;
    const base = selectedBodyName?.trim() || selectedBody?.key || 'Mold';
    const cavitySuffix = t('designPlugins.mold.cavitySuffix');
    const coreSuffix = t('designPlugins.mold.coreSuffix');
    const cavityName = `${base} · ${cavitySuffix}`;
    const coreName = `${base} · ${coreSuffix}`;
    const alreadyExists = doc.nodes.some((n) => n.kind === 'mesh' && (n.name === cavityName || n.name === coreName));
    // Auto-hide the source solid body so inserted core/cavity halves do not overlap/Z-fight with it (#1779).
    const baseDoc = selectedBody ? withLook(doc, selectedBody, { hidden: true }) : doc;
    const nextDoc = appendMoldToolingToDoc(baseDoc, moldResult.cavityMesh, moldResult.coreMesh, base, {
      cavity: cavitySuffix,
      core: coreSuffix,
    });
    if (onCommitDoc(nextDoc)) {
      if (selectedBody && currentMoldSourceSig) {
        setLastInsertedMold({ bodyKey: selectedBody.key, sig: currentMoldSourceSig, names: [cavityName, coreName] });
      }
      const totalTris = moldResult.cavityMesh.triangleCount + moldResult.coreMesh.triangleCount;
      const hint = t(alreadyExists ? 'designPlugins.mold.updatedHint' : 'designPlugins.mold.addedHint', {
        name: base,
        triangles: totalTris.toLocaleString('en-US'),
      });
      setStatusMessage(hint);
      onNotify?.(t('designPlugins.mold.addedTitle'), hint);
    }
  };

  const handleAddVCarve = () => {
    if (!onCommitDoc || !vcarveResult?.valid || !vcarveResult.outputMesh) return;
    const label = vcarveResult.params.text.trim() || 'Text';
    const name =
      vcarveResult.params.mode === 'vcarve'
        ? `V-Carve "${label}"`
        : `3D Text "${label}"`;
    const nextDoc = appendMeshPayloadToDoc(doc, vcarveResult.outputMesh, name);
    if (onCommitDoc(nextDoc)) {
      const hint = t('designPlugins.vcarve.addedHint', {
        name,
        triangles: vcarveResult.outputMesh.triangleCount.toLocaleString('en-US'),
      });
      setStatusMessage(hint);
      onNotify?.(t('designPlugins.vcarve.addedTitle'), hint);
    }
  };

  const targetDisplay = selectedBody
    ? t('designPlugins.targetSelected', {
        name: selectedBodyName?.trim() || selectedBody.key,
      })
    : t('designPlugins.targetNone');

  return (
    <div
      className="flex flex-col gap-2.5 p-2.5 text-[12px]"
      data-design-plugins-panel="true"
      data-design-plugins-tab={tab}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-[13px] text-foreground">
            <Icon name="cad-solid" small />
            <span className="truncate">{t('designPlugins.title')}</span>
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
            {t('designPlugins.subtitle')}
          </p>
        </div>
        {onClose && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('designPlugins.closeAria')}
            onClick={onClose}
          >
            <Icon name="close" small />
          </Button>
        )}
      </div>

      <div
        className="grid grid-cols-3 gap-1 rounded-md border border-border/70 bg-muted/30 p-1"
        role="tablist"
        aria-label={t('designPlugins.title')}
      >
        {TABS.map(item => {
          const active = tab === item;
          return (
            <Button
              key={item}
              type="button"
              role="tab"
              aria-selected={active}
              size="xs"
              variant="outline"
              data-design-plugin-tab={item}
              className={
                active
                  ? 'h-7 border-primary bg-primary/15 text-[12px] font-semibold text-foreground'
                  : 'h-7 border-transparent bg-transparent text-[12px] text-muted-foreground hover:text-foreground'
              }
              onClick={() => selectTab(item)}
            >
              {t(TAB_I18N[item])}
            </Button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-1.5 rounded-md border border-border/70 bg-muted/30 px-2 py-1.5">
        <span className="truncate text-[12px] font-medium text-foreground">
          {targetDisplay}
        </span>
        <Badge variant="outline" className="font-mono text-[11px]">
          {t(TAB_I18N[tab])}
        </Badge>
      </div>

      {tab === 'convergent' && convResult && (
        <>
          {convResult.disabledReason && (
            <div
              className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[12px] text-muted-foreground"
              role="note"
              data-design-plugin-disabled={convResult.disabledReason}
            >
              {t(DISABLED_REASON_I18N[convResult.disabledReason])}
            </div>
          )}

          <InspectorSection title={t('designPlugins.convergent.sectionParams')}>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                <span>{t('designPlugins.convergent.opLabel')}</span>
                <Select
                  value={convDraft.op}
                  onValueChange={val => setConvDraft(prev => ({ ...prev, op: val as ConvergentOpKind }))}
                >
                  <SelectTrigger
                    className="h-7 text-[12px]"
                    aria-label={t('designPlugins.convergent.opLabel')}
                    data-convergent-field="op"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONVERGENT_OPS.map(op => (
                      <SelectItem key={op} value={op}>
                        {t(CONVERGENT_OP_I18N[op])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              {convDraft.op === 'mesh-to-brep' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                    <span>{t('designPlugins.convergent.toleranceLabel')}</span>
                    <Input
                      type="number"
                      min={CONVERGENT_BOUNDS.distanceToleranceMM.min}
                      max={CONVERGENT_BOUNDS.distanceToleranceMM.max}
                      step={0.01}
                      value={convDraft.distanceToleranceMM}
                      onChange={e => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setConvRangeWarning(null);
                          setConvDraft(prev => ({ ...prev, distanceToleranceMM: v }));
                        }
                      }}
                      className="h-7 px-2 font-mono text-[12px]"
                      data-convergent-field="tolerance"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                    <span>{t('designPlugins.convergent.normalAngleLabel')}</span>
                    <Input
                      type="number"
                      min={CONVERGENT_BOUNDS.normalAngleDeg.min}
                      max={CONVERGENT_BOUNDS.normalAngleDeg.max}
                      step={2}
                      value={convDraft.normalAngleDeg}
                      onChange={e => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setConvRangeWarning(null);
                          setConvDraft(prev => ({ ...prev, normalAngleDeg: v }));
                        }
                      }}
                      className="h-7 px-2 font-mono text-[12px]"
                      data-convergent-field="normal-angle"
                    />
                  </label>
                </div>
              )}

              {(convDraft.op === 'cylindrical-hole' || convDraft.op === 'mounting-boss') && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                    <span>{t('designPlugins.convergent.radiusLabel')}</span>
                    <Input
                      type="number"
                      min={CONVERGENT_BOUNDS.featureRadiusMM.min}
                      max={CONVERGENT_BOUNDS.featureRadiusMM.max}
                      step={0.5}
                      value={convDraft.featureRadiusMM}
                      onChange={e => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setConvRangeWarning(null);
                          setConvDraft(prev => ({ ...prev, featureRadiusMM: v }));
                        }
                      }}
                      className="h-7 px-2 font-mono text-[12px]"
                      data-convergent-field="radius"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                    <span>{t('designPlugins.convergent.depthHeightLabel')}</span>
                    <Input
                      type="number"
                      min={CONVERGENT_BOUNDS.featureDepthOrHeightMM.min}
                      max={CONVERGENT_BOUNDS.featureDepthOrHeightMM.max}
                      step={1}
                      value={convDraft.featureDepthOrHeightMM}
                      onChange={e => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          setConvRangeWarning(null);
                          setConvDraft(prev => ({ ...prev, featureDepthOrHeightMM: v }));
                        }
                      }}
                      className="h-7 px-2 font-mono text-[12px]"
                      data-convergent-field="depth-height"
                    />
                  </label>
                </div>
              )}

              {convDraft.op === 'datum-plane-cut' && (
                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.convergent.cutOffsetLabel')}</span>
                  <Input
                    type="number"
                    min={CONVERGENT_BOUNDS.cutOffsetZMM.min}
                    max={CONVERGENT_BOUNDS.cutOffsetZMM.max}
                    step={1}
                    value={convDraft.cutOffsetZMM}
                    onChange={e => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        setConvRangeWarning(null);
                        setConvDraft(prev => ({ ...prev, cutOffsetZMM: v }));
                      }
                    }}
                    className="h-7 px-2 font-mono text-[12px]"
                    data-convergent-field="cut-offset"
                  />
                </label>
              )}

              {convRangeWarning && (
                <div
                  className="rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-[12px] text-amber-800 dark:text-amber-300"
                  role="alert"
                  data-convergent-range-warning="true"
                >
                  {convRangeWarning}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={Boolean(convResult.disabledReason)}
                  data-tip={convResult.disabledReason ? t(DISABLED_REASON_I18N[convResult.disabledReason]) : undefined}
                  data-convergent-action="run"
                  onClick={() => {
                    setStatusMessage(null);
                    const issues = findConvergentOutOfRangeIssues(convDraft);
                    const clamped = clampConvergentParams(convDraft);
                    if (issues.length > 0) {
                      const first = issues[0]!;
                      const fieldLabelKey: Record<typeof first.field, StudioI18nKey> = {
                        distanceToleranceMM: 'designPlugins.convergent.toleranceLabel',
                        normalAngleDeg: 'designPlugins.convergent.normalAngleLabel',
                        featureRadiusMM: 'designPlugins.convergent.radiusLabel',
                        featureDepthOrHeightMM: 'designPlugins.convergent.depthHeightLabel',
                        cutOffsetZMM: 'designPlugins.convergent.cutOffsetLabel',
                      };
                      const warningMsg = t('designPlugins.convergent.rangeClampedWarning', {
                        field: t(fieldLabelKey[first.field]),
                        min: String(first.min),
                        max: String(first.max),
                        clamped: String(first.clamped),
                      });
                      setConvRangeWarning(warningMsg);
                      setConvDraft(clamped);
                      onNotify?.(t('designPlugins.convergent.rangeClampedTitle'), warningMsg);
                    } else {
                      setConvRangeWarning(null);
                    }
                    setConvCommitted(clamped);
                  }}
                >
                  {t('designPlugins.convergent.runBtn')}
                </Button>
                {onCommitDoc && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!convResult.valid || (!convResult.outputMesh && !convResult.meshToBrepResult?.brep)}
                    data-tip={convResult.disabledReason ? t(DISABLED_REASON_I18N[convResult.disabledReason]) : undefined}
                    data-convergent-action="add-to-scene"
                    onClick={handleAddConvergent}
                  >
                    {t('designPlugins.convergent.addToSceneBtn')}
                  </Button>
                )}
              </div>
            </div>
          </InspectorSection>

          {convResult.error && (
            selectedIsMoldToolingMesh ? (
              <div
                className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[12px] text-muted-foreground"
                role="note"
                data-mold-mesh-readonly="true"
              >
                {t('designPlugins.mold.meshReadOnlyNotice')}
              </div>
            ) : (
              <div className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-2 text-[12px] text-foreground" role="alert">
                {t('designPlugins.errorFallback')}
              </div>
            )
          )}

          {convResult.valid && convResult.meshToBrepResult && (
            <InspectorSection
              title={t('designPlugins.convergent.metricsTitle')}
              meta={
                <Badge
                  variant={convResult.meshToBrepResult.strictCheck.valid ? 'secondary' : 'outline'}
                  className="text-[11px]"
                >
                  {convResult.meshToBrepResult.strictCheck.valid
                    ? t('designPlugins.convergent.badge.strictValid')
                    : t('designPlugins.convergent.badge.needsReview')}
                </Badge>
              }
            >
              <MetricGrid>
                <MetricCard
                  label={t('designPlugins.convergent.metric.regions')}
                  value={String(convResult.meshToBrepResult.regions.length)}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.features')}
                  value={String(convResult.meshToBrepResult.synthesizedFeatures.length)}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.rmsDev')}
                  value={`${convResult.meshToBrepResult.overallRmsDeviationMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.maxDev')}
                  value={`${convResult.meshToBrepResult.maxDeviationMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.watertight')}
                  value={convResult.meshToBrepResult.strictCheck.valid ? t('designPlugins.yes') : t('designPlugins.no')}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.triangles')}
                  value={convResult.outputMesh ? convResult.outputMesh.triangleCount.toLocaleString('en-US') : '0'}
                />
              </MetricGrid>
            </InspectorSection>
          )}

          {convResult.valid && convResult.featureResult && convResult.outputMesh && (
            <InspectorSection
              title={t('designPlugins.convergent.metricsTitle')}
              meta={
                <Badge
                  variant={convResult.featureResult.watertight ? 'secondary' : 'outline'}
                  className="text-[11px]"
                >
                  {convResult.featureResult.watertight
                    ? t('designPlugins.convergent.badge.watertight')
                    : t('designPlugins.convergent.badge.open')}
                </Badge>
              }
            >
              <MetricGrid>
                <MetricCard
                  label={t('designPlugins.convergent.metric.watertight')}
                  value={convResult.featureResult.watertight ? t('designPlugins.yes') : t('designPlugins.no')}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.openEdges')}
                  value={String(convResult.featureResult.openBoundaryEdgeCount)}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.faceGroups')}
                  value={String(convResult.featureResult.analyticFaceGroupCount)}
                />
                <MetricCard
                  label={t('designPlugins.convergent.metric.triangles')}
                  value={convResult.outputMesh.triangleCount.toLocaleString('en-US')}
                />
              </MetricGrid>
            </InspectorSection>
          )}
        </>
      )}

      {tab === 'mold' && moldResult && (
        <>
          {moldResult.disabledReason && (
            <div
              className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[12px] text-muted-foreground"
              role="note"
              data-design-plugin-disabled={moldResult.disabledReason}
            >
              {t(DISABLED_REASON_I18N[moldResult.disabledReason])}
            </div>
          )}

          <InspectorSection title={t('designPlugins.mold.sectionParams')}>
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.mold.pullAxisLabel')}</span>
                  <Select
                    value={moldDraft.pullAxis}
                    onValueChange={val => setMoldDraft(prev => ({ ...prev, pullAxis: val as PullAxisId }))}
                  >
                    <SelectTrigger
                      className="h-7 text-[12px]"
                      aria-label={t('designPlugins.mold.pullAxisLabel')}
                      data-mold-field="pull-axis"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PULL_AXES.map(axis => (
                        <SelectItem key={axis} value={axis}>
                          {axis}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>

                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.mold.partingModeLabel')}</span>
                  <Select
                    value={moldDraft.partingMode}
                    onValueChange={val => setMoldDraft(prev => ({ ...prev, partingMode: val as MoldPartingMode }))}
                  >
                    <SelectTrigger
                      className="h-7 text-[12px]"
                      aria-label={t('designPlugins.mold.partingModeLabel')}
                      data-mold-field="parting-mode"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MOLD_PARTING_MODES.map(mode => (
                        <SelectItem key={mode} value={mode}>
                          {t(PARTING_MODE_I18N[mode])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              </div>

              <div className="grid grid-cols-3 items-end gap-1.5">
                <label className="flex flex-col gap-1 text-[12px] leading-tight text-muted-foreground">
                  <span>{t('designPlugins.mold.minDraftLabel')}</span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    aria-label={t('designPlugins.mold.minDraftLabel')}
                    aria-invalid={Boolean(moldValidation.issues.minDraft)}
                    value={moldInputs.minDraft}
                    onChange={e => {
                      const text = e.target.value;
                      setMoldInputs(prev => ({ ...prev, minDraft: text }));
                    }}
                    onBlur={() => commitMoldDraft()}
                    className="h-7 px-1.5 font-mono text-[12px]"
                    data-mold-field="min-draft"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[12px] leading-tight text-muted-foreground">
                  <span>{t('designPlugins.mold.paddingLabel')}</span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    aria-label={t('designPlugins.mold.paddingLabel')}
                    aria-invalid={Boolean(moldValidation.issues.padding)}
                    value={moldInputs.padding}
                    onChange={e => {
                      const text = e.target.value;
                      setMoldInputs(prev => ({ ...prev, padding: text }));
                    }}
                    onBlur={() => commitMoldDraft()}
                    className="h-7 px-1.5 font-mono text-[12px]"
                    data-mold-field="padding"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[12px] leading-tight text-muted-foreground">
                  <span>{t('designPlugins.mold.partingOffsetLabel')}</span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    aria-label={t('designPlugins.mold.partingOffsetLabel')}
                    aria-invalid={Boolean(moldValidation.issues.partingOffset)}
                    value={moldInputs.partingOffset}
                    onChange={e => {
                      const text = e.target.value;
                      setMoldInputs(prev => ({ ...prev, partingOffset: text }));
                    }}
                    onBlur={() => commitMoldDraft()}
                    className="h-7 px-1.5 font-mono text-[12px]"
                    data-mold-field="parting-offset"
                  />
                </label>
              </div>

              {moldErrorMessages.length > 0 && (
                <div
                  role="alert"
                  data-mold-validation-error="true"
                  className="flex flex-col gap-0.5 rounded-md border border-destructive/50 bg-destructive/10 px-2 py-1.5 text-[11px] leading-snug text-foreground"
                >
                  {moldErrorMessages.map((msg, i) => (
                    <span key={i}>{msg}</span>
                  ))}
                </div>
              )}

              {moldResult.partingOffsetOutOfBounds && moldValidation.issues.partingOffset !== 'outsidePart' && moldResult.split && moldResult.pullRangeMM && (
                <div
                  role="status"
                  data-mold-parting-oob="true"
                  className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-foreground"
                >
                  {t('designPlugins.mold.partingOutOfBounds', {
                    z: moldResult.split.partingLine.partingZ.toFixed(1),
                    min: moldResult.pullRangeMM[0].toFixed(1),
                    max: moldResult.pullRangeMM[1].toFixed(1),
                  })}
                </div>
              )}

              {moldIsStale && (
                <div
                  role="status"
                  data-mold-stale-notice="true"
                  className="flex items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-foreground"
                >
                  <span>{t('designPlugins.mold.staleNotice')}</span>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    {t('designPlugins.mold.badge.stale')}
                  </Badge>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={Boolean(moldResult.disabledReason) || moldValidation.hasError}
                  data-tip={moldResult.disabledReason ? t(DISABLED_REASON_I18N[moldResult.disabledReason]) : undefined}
                  data-mold-action="run"
                  onClick={() => {
                    setStatusMessage(null);
                    commitMoldDraft();
                  }}
                >
                  {t('designPlugins.mold.runBtn')}
                </Button>
                {onCommitDoc && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!moldResult.valid || moldValidation.hasError || Boolean(moldResult.partingOffsetOutOfBounds) || !moldResult.cavityMesh || !moldResult.coreMesh}
                    data-tip={moldResult.disabledReason ? t(DISABLED_REASON_I18N[moldResult.disabledReason]) : undefined}
                    data-mold-action="add-to-scene"
                    onClick={handleAddMold}
                  >
                    {t('designPlugins.mold.addToSceneBtn')}
                  </Button>
                )}
              </div>
            </div>
          </InspectorSection>

          {moldResult.error && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-2 text-[12px] text-foreground" role="alert">
              {t('designPlugins.errorFallback')}
            </div>
          )}

          {moldResult.valid && moldResult.split && moldResult.faceCounts && (
            <InspectorSection
              title={t('designPlugins.mold.metricsTitle')}
              meta={
                <Badge
                  variant={moldResult.split.strictValid.cavity && moldResult.split.strictValid.core && !moldValidation.hasError && !moldResult.partingOffsetOutOfBounds ? 'secondary' : 'outline'}
                  className="text-[11px]"
                >
                  {moldResult.split.strictValid.cavity && moldResult.split.strictValid.core && !moldValidation.hasError && !moldResult.partingOffsetOutOfBounds
                    ? t('designPlugins.mold.badge.valid')
                    : t('designPlugins.mold.badge.check')}
                </Badge>
              }
            >
              <div className="flex flex-col gap-2">
                <MetricGrid>
                  <MetricCard
                    label={t('designPlugins.mold.metric.cavityVol')}
                    value={`${Math.round(moldResult.split.volumesMM3.cavitySolid).toLocaleString('en-US')} mm³`}
                  />
                  <MetricCard
                    label={t('designPlugins.mold.metric.coreVol')}
                    value={`${Math.round(moldResult.split.volumesMM3.coreSolid).toLocaleString('en-US')} mm³`}
                  />
                  <MetricCard
                    label={t('designPlugins.mold.metric.partingZ')}
                    value={`${moldResult.split.partingLine.partingZ.toFixed(1)} mm`}
                  />
                  <MetricCard
                    label={t('designPlugins.mold.metric.shutOffs')}
                    value={String(moldResult.split.shutOffs.length)}
                  />
                </MetricGrid>
                <p className="text-[12px] text-muted-foreground">
                  {t('designPlugins.mold.facesSummary', {
                    cavity: moldResult.faceCounts.cavity,
                    core: moldResult.faceCounts.core,
                    vertical: moldResult.faceCounts.vertical,
                    undercut: moldResult.faceCounts.undercut,
                  })}
                </p>
              </div>
            </InspectorSection>
          )}
        </>
      )}

      {tab === 'vcarve' && vcarveResult && (
        <>
          {vcarveResult.disabledReason && (
            <div
              className="rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[12px] text-muted-foreground"
              role="note"
              data-design-plugin-disabled={vcarveResult.disabledReason}
            >
              {t(DISABLED_REASON_I18N[vcarveResult.disabledReason])}
            </div>
          )}

          <InspectorSection title={t('designPlugins.vcarve.sectionParams')}>
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.vcarve.modeLabel')}</span>
                  <Select
                    value={vcarveDraft.mode}
                    onValueChange={val => setVcarveDraft(prev => ({ ...prev, mode: val as VCarveMode }))}
                  >
                    <SelectTrigger
                      className="h-7 text-[12px]"
                      aria-label={t('designPlugins.vcarve.modeLabel')}
                      data-vcarve-field="mode"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VCARVE_MODES.map(mode => (
                        <SelectItem key={mode} value={mode}>
                          {t(VCARVE_MODE_I18N[mode])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>

                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.vcarve.textLabel')}</span>
                  <Input
                    type="text"
                    maxLength={24}
                    value={vcarveDraft.text}
                    onChange={e => setVcarveDraft(prev => ({ ...prev, text: e.target.value }))}
                    className="h-7 px-2 font-mono text-[12px]"
                    data-vcarve-field="text"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.vcarve.heightLabel')}</span>
                  <Input
                    type="number"
                    min={VCARVE_BOUNDS.heightMM.min}
                    max={VCARVE_BOUNDS.heightMM.max}
                    step={2}
                    value={vcarveDraft.heightMM}
                    onChange={e =>
                      setVcarveDraft(prev => ({
                        ...prev,
                        heightMM: Number(e.target.value) || prev.heightMM,
                      }))
                    }
                    className="h-7 px-1.5 font-mono text-[12px]"
                    data-vcarve-field="height"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.vcarve.vBitAngleLabel')}</span>
                  <Input
                    type="number"
                    min={VCARVE_BOUNDS.vBitAngleDeg.min}
                    max={VCARVE_BOUNDS.vBitAngleDeg.max}
                    step={15}
                    disabled={vcarveDraft.mode !== 'vcarve'}
                    value={vcarveDraft.vBitAngleDeg}
                    onChange={e =>
                      setVcarveDraft(prev => ({
                        ...prev,
                        vBitAngleDeg: Number(e.target.value) || prev.vBitAngleDeg,
                      }))
                    }
                    className="h-7 px-1.5 font-mono text-[12px]"
                    data-vcarve-field="vbit-angle"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
                  <span>{t('designPlugins.vcarve.maxDepthLabel')}</span>
                  <Input
                    type="number"
                    min={VCARVE_BOUNDS.maxDepthMM.min}
                    max={VCARVE_BOUNDS.maxDepthMM.max}
                    step={0.5}
                    value={vcarveDraft.maxDepthMM}
                    onChange={e =>
                      setVcarveDraft(prev => ({
                        ...prev,
                        maxDepthMM: Number(e.target.value) || prev.maxDepthMM,
                      }))
                    }
                    className="h-7 px-1.5 font-mono text-[12px]"
                    data-vcarve-field="max-depth"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={vcarveDraft.text.trim().length === 0}
                  data-tip={vcarveDraft.text.trim().length === 0 ? t('designPlugins.disabled.emptyText') : undefined}
                  data-vcarve-action="run"
                  onClick={() => {
                    setStatusMessage(null);
                    setVcarveCommitted({ ...vcarveDraft });
                  }}
                >
                  {t('designPlugins.vcarve.runBtn')}
                </Button>
                {onCommitDoc && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!vcarveResult.valid || !vcarveResult.outputMesh}
                    data-tip={vcarveResult.disabledReason ? t(DISABLED_REASON_I18N[vcarveResult.disabledReason]) : undefined}
                    data-vcarve-action="add-to-scene"
                    onClick={handleAddVCarve}
                  >
                    {t('designPlugins.vcarve.addToSceneBtn')}
                  </Button>
                )}
              </div>
            </div>
          </InspectorSection>

          {vcarveResult.error && (
            <div className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-2 text-[12px] text-foreground" role="alert">
              {t('designPlugins.errorFallback')}
            </div>
          )}

          {vcarveResult.valid && vcarveResult.outputMesh && (
            <>
              <InspectorSection title={t('designPlugins.vcarve.previewTitle')}>
                <VCarveContourPreview result={vcarveResult} />
              </InspectorSection>

              <InspectorSection
                title={t('designPlugins.vcarve.metricsTitle')}
                meta={
                  <Badge variant={vcarveResult.strictValid ? 'secondary' : 'outline'} className="text-[11px]">
                    {vcarveResult.strictValid
                      ? t('designPlugins.vcarve.badge.valid')
                      : t('designPlugins.vcarve.badge.check')}
                  </Badge>
                }
              >
                {vcarveResult.params.mode === 'vcarve' ? (
                  <MetricGrid>
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.medialNodes')}
                      value={String(vcarveResult.medialSpine.length)}
                    />
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.sharpCorners')}
                      value={String(vcarveResult.sharpCornerCount)}
                    />
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.maxDepth')}
                      value={`${vcarveResult.maxCarveDepthMM.toFixed(2)} mm`}
                    />
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.triangles')}
                      value={vcarveResult.outputMesh.triangleCount.toLocaleString('en-US')}
                    />
                  </MetricGrid>
                ) : (
                  <MetricGrid>
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.components')}
                      value={String(vcarveResult.componentCount)}
                    />
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.curves')}
                      value={String(vcarveResult.cubicCurveCount)}
                    />
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.maxDepth')}
                      value={`${vcarveResult.maxCarveDepthMM.toFixed(1)} mm`}
                    />
                    <MetricCard
                      label={t('designPlugins.vcarve.metric.triangles')}
                      value={vcarveResult.outputMesh.triangleCount.toLocaleString('en-US')}
                    />
                  </MetricGrid>
                )}
              </InspectorSection>
            </>
          )}
        </>
      )}

      {statusMessage && (
        <div
          className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[12px] text-foreground"
          role="status"
          data-design-plugins-status="true"
        >
          {statusMessage}
        </div>
      )}
    </div>
  );
}
