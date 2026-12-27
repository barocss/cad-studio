import { useEffect, useMemo, useState } from 'react';
import {
  DIRECT_MODELING_STAGES,
  buildDirectModelingStudioDoc,
  getDirectModelingStageSummary,
  runDirectModelingStressSuite,
  type DirectModelingStageId,
  type DirectModelingStressReport,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DockTab,
  DockTabs,
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import {
  PUSH_PULL_STEP_PRESETS,
  findPromotableDirectNodes,
  humanizePromotableParamLabel,
  formatDirectBridgeError,
  listDocumentOutputKeys,
  listOutputFaceOptions,
  runDirectPushPull,
  runFreezeHistory,
  runPromoteDirectNode,
} from './directHistoryBridgePanelModel';
import { FacetCsgClearanceSection } from './FacetCsgClearanceSection';
import { RectangularReliefSection } from './RectangularReliefSection';

export interface DirectModelingLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

type DirectLabTab = 'hybrid-bridge' | 'relief' | 'auto-reblend' | 'facet-csg';

export function DirectModelingLabPanel({ doc, onCommit }: DirectModelingLabPanelProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [tab, setTab] = useState<DirectLabTab>('hybrid-bridge');

  // Hybrid Direct-to-History Bridge state
  const outputKeys = useMemo(() => listDocumentOutputKeys(doc), [doc]);
  const [outputKey, setOutputKey] = useState<string>(() => outputKeys[0] ?? '');
  const faceOptions = useMemo(() => {
    try {
      return listOutputFaceOptions(doc, outputKey, t);
    } catch {
      return [];
    }
  }, [doc, outputKey, t]);
  const [faceName, setFaceName] = useState<string>(() => faceOptions[0]?.nativeName ?? '');
  const [distanceText, setDistanceText] = useState('2');
  const [paramNameText, setParamNameText] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const promotableNodes = useMemo(() => findPromotableDirectNodes(doc), [doc]);

  useEffect(() => {
    if (outputKeys.length === 0) {
      setOutputKey('');
    } else if (!outputKeys.includes(outputKey)) {
      setOutputKey(outputKeys[0]);
    }
  }, [outputKeys, outputKey]);

  useEffect(() => {
    if (faceOptions.length === 0) {
      setFaceName('');
    } else if (!faceOptions.some((f) => f.nativeName === faceName)) {
      setFaceName(faceOptions[0].nativeName);
    }
  }, [faceOptions, faceName]);

  // Clear stale error/status notices whenever the document changes (e.g. Undo/Redo, #1970).
  useEffect(() => {
    setErrorText(null);
    setStatusNote(null);
  }, [doc]);

  // Existing G1/G2 Auto-Reblend suite state
  const [stageId, setStageId] = useState<DirectModelingStageId>('top-g1-g2-reblend');
  const [report, setReport] = useState<DirectModelingStressReport | null>(null);
  const stageState = useMemo(() => {
    if (tab !== 'auto-reblend') {
      return { stage: null, error: null as string | null };
    }
    try {
      return { stage: getDirectModelingStageSummary(stageId), error: null as string | null };
    } catch (err) {
      return { stage: null, error: formatDirectBridgeError(err, locale) };
    }
  }, [tab, stageId, locale]);
  const stage = stageState.stage;

  const handlePushPull = (overrideDistance?: number) => {
    setErrorText(null);
    setStatusNote(null);
    try {
      const dist = overrideDistance ?? Number(distanceText);
      const res = runDirectPushPull(doc, {
        outputKey,
        faceName,
        distance: dist,
        parameterName: paramNameText,
      });
      onCommit(res.doc);
      setStatusNote(
        res.outcome === 'coalesced'
          ? t('directBridge.status.coalesced', { param: res.parameterName ?? t('directBridge.status.numeric') })
          : res.outcome === 'cancelled-noop'
            ? t('directBridge.status.cancelledNoop')
            : res.parameterName
              ? t('directBridge.status.appendedBound', { param: res.parameterName })
              : t('directBridge.status.appended'),
      );
    } catch (err) {
      setErrorText(formatDirectBridgeError(err, locale));
    }
  };

  const handlePromote = (nodeIndex: number, defaultParam: string) => {
    setErrorText(null);
    setStatusNote(null);
    try {
      const next = runPromoteDirectNode(doc, nodeIndex, defaultParam);
      onCommit(next);
      setStatusNote(t('directMain.statusPromotedParam', { param: defaultParam }));
    } catch (err) {
      setErrorText(formatDirectBridgeError(err, locale));
    }
  };

  const handleFreezeHistory = () => {
    setErrorText(null);
    setStatusNote(null);
    try {
      const res = runFreezeHistory(doc, outputKey);
      onCommit(res.doc);
      setStatusNote(t('directMain.statusFrozen', { count: res.collapsedNodeCount }));
    } catch (err) {
      setErrorText(formatDirectBridgeError(err, locale));
    }
  };

  const loadStage = (nextId: DirectModelingStageId) => {
    setErrorText(null);
    setStageId(nextId);
    try {
      onCommit(buildDirectModelingStudioDoc(nextId), true);
    } catch (err) {
      setErrorText(formatDirectBridgeError(err, locale));
    }
  };

  const runSuite = () => {
    setErrorText(null);
    try {
      onCommit(buildDirectModelingStudioDoc(stageId), true);
      setReport(runDirectModelingStressSuite());
    } catch (err) {
      setErrorText(formatDirectBridgeError(err, locale));
    }
  };

  return (
    <div className="flex flex-col gap-2.5" data-direct-modeling-lab-panel="true">
      <DockTabs>
        <DockTab
          active={tab === 'hybrid-bridge'}
          onClick={() => setTab('hybrid-bridge')}
          cadTabId="direct-hybrid-bridge"
        >
          {t('labs.direct.tabHybrid')}
        </DockTab>
        <DockTab
          active={tab === 'relief'}
          onClick={() => setTab('relief')}
          cadTabId="direct-relief"
        >
          {t('labs.direct.tabRelief')}
        </DockTab>
        <DockTab
          active={tab === 'auto-reblend'}
          onClick={() => setTab('auto-reblend')}
          cadTabId="direct-auto-reblend"
        >
          {t('labs.direct.tabReblend')}
        </DockTab>
        <DockTab
          active={tab === 'facet-csg'}
          onClick={() => setTab('facet-csg')}
          cadTabId="direct-facet-csg"
        >
          {t('labs.direct.tabMeshCsg')}
        </DockTab>
      </DockTabs>

      {tab === 'facet-csg' ? (
        <FacetCsgClearanceSection onCommit={onCommit} />
      ) : tab === 'hybrid-bridge' ? (
        <div className="flex flex-col gap-2.5">
          <InspectorSection
            title={t('labs.direct.liveModelHistory')}
            meta={
              <Badge variant="outline" className="font-mono text-[10px]">
                {t('labs.direct.nodesCount', { count: doc.nodes.length })}
              </Badge>
            }
          >
            <MetricGrid>
              <MetricCard label={t('labs.direct.outputs')} value={outputKeys.length} />
              <MetricCard label={t('labs.direct.parameters')} value={Object.keys(doc.parameters).length} />
            </MetricGrid>
          </InspectorSection>

          <InspectorSection title={t('labs.direct.pushPullTitle')}>
            {outputKeys.length > 1 && (
              <div className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('labs.direct.outputBody')}</span>
                <Select value={outputKey} onValueChange={setOutputKey}>
                  <SelectTrigger size="sm" aria-label={t('labs.direct.outputBody')} className="h-7 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {outputKeys.map((k) => (
                      <SelectItem key={k} value={k}>
                        {k}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('labs.direct.targetPlanarFace')}</span>
              <Select value={faceName} onValueChange={setFaceName} disabled={faceOptions.length === 0}>
                <SelectTrigger
                  size="sm"
                  aria-label={t('labs.direct.targetPlanarFace')}
                  data-cad-field="direct-bridge-face"
                  className="h-7 text-[11px]"
                >
                  <SelectValue placeholder={t('labs.direct.selectFacePlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {faceOptions.map((f) => (
                    <SelectItem key={f.nativeName} value={f.nativeName}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('labs.direct.offsetMm')}</span>
                <Input
                  type="number"
                  step="0.5"
                  value={distanceText}
                  onChange={(e) => setDistanceText(e.target.value)}
                  className="h-6 px-2 font-mono text-[11px]"
                  data-cad-field="direct-bridge-distance"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('labs.direct.bindParamOpt')}</span>
                <Input
                  type="text"
                  placeholder={t('labs.direct.bindParamPlaceholder')}
                  value={paramNameText}
                  onChange={(e) => setParamNameText(e.target.value)}
                  className="h-6 px-2 font-mono text-[11px]"
                  data-cad-field="direct-bridge-param"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="default"
                disabled={!faceName}
                onClick={() => handlePushPull()}
                data-cad-action="direct-bridge-push-pull"
              >
                {t('labs.direct.applyPushPull')}
              </Button>
              {PUSH_PULL_STEP_PRESETS.map((step) => (
                <Button
                  key={step}
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!faceName}
                  onClick={() => handlePushPull(step)}
                >
                  {step > 0 ? `+${step}` : step} mm
                </Button>
              ))}
            </div>
          </InspectorSection>

          {promotableNodes.length > 0 && (
            <InspectorSection title={t('directMain.promoteDirectHeading')}>
              <div className="flex flex-col gap-1">
                {promotableNodes.map((item) => (
                  <div
                    key={item.index}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-[var(--studio-field)] px-2 py-1"
                  >
                    <span className="truncate text-[11px] text-foreground">{item.label}</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      onClick={() => handlePromote(item.index, item.defaultParamName)}
                      data-cad-promote-node={item.index}
                    >
                      {t('directMain.promoteAction', { param: humanizePromotableParamLabel(item.defaultParamName, locale) })}
                    </Button>
                  </div>
                ))}
              </div>
            </InspectorSection>
          )}

          <InspectorSection title={t('directMain.freezeHeading')}>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!outputKey || doc.nodes.length <= 1}
              onClick={handleFreezeHistory}
              data-cad-action="direct-bridge-freeze"
            >
              {t('directMain.freezeBtn')}
            </Button>
          </InspectorSection>

          {statusNote && (
            <div className="rounded-md border border-border/60 bg-[var(--studio-field)] px-2 py-1.5 text-[11px] text-foreground">
              {statusNote}
            </div>
          )}

          {errorText && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
            >
              {errorText}
            </div>
          )}
        </div>
      ) : tab === 'relief' ? (
        <RectangularReliefSection doc={doc} outputKey={outputKey} onCommit={onCommit} />
      ) : (
        <div className="flex flex-col gap-2">
          <InspectorSection title={t('labs.direct.reblendTitle')}>
            {stage ? (
              <MetricGrid>
                <MetricCard label={t('labs.direct.activeStage')} value={`${stage.label} (${t(stage.valid ? 'labs.direct.valid' : 'labs.direct.invalid')})`} wide />
                <MetricCard label={t('labs.direct.faces')} value={stage.faceCount} />
                <MetricCard label={t('labs.direct.volume')} value={`${stage.volumeMM3.toLocaleString()} mm³`} />
                <MetricCard
                  label={t('labs.direct.aagFeatures')}
                  value={t('labs.direct.aagValue', {
                    g1: stage.g1FilletCount,
                    g2: stage.g2FilletCount,
                    bores: stage.recognition.counts.throughHoles,
                  })}
                  wide
                />
              </MetricGrid>
            ) : stageState.error ? (
              <div
                role="alert"
                data-direct-modeling-stage-error="true"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
              >
                {stageState.error}
              </div>
            ) : null}

            {stage && stage.restoredContinuities.length > 0 && (
              <MetricCard
                label={t('labs.direct.autoReblend')}
                value={t('labs.direct.restoredValue', { list: stage.restoredContinuities.join(' + ') })}
                wide
              />
            )}

            {errorText && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
              >
                {errorText}
              </div>
            )}

            <div className="flex flex-wrap gap-1">
              {DIRECT_MODELING_STAGES.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  size="xs"
                  variant={stageId === s.id ? 'secondary' : 'outline'}
                  onClick={() => loadStage(s.id)}
                >
                  {s.label}
                </Button>
              ))}
              <Button type="button" size="xs" variant="default" onClick={runSuite}>
                {t('labs.direct.runSuite')}
              </Button>
            </div>

            {report && (
              <div data-direct-modeling-lab-report="true">
                <MetricCard
                  label={t('labs.direct.healingAudit')}
                  value={`${t(report.qualified ? 'labs.direct.qualified' : 'labs.direct.failed')} · ${report.summary}`}
                  wide
                />
              </div>
            )}
          </InspectorSection>
        </div>
      )}
    </div>
  );
}
