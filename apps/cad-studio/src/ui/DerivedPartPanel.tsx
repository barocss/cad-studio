import { useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  InspectorDisclosure,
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
import type { StudioNotice } from '../app/studioNotice';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  applyMasterConfigToDerivedDoc,
  DERIVED_MIRROR_OPTIONS,
  DERIVED_SCALE_PRESETS,
  formatDerivedPartError,
  readDerivedLinkStatuses,
  resolveMasterDocsForDerivedLinks,
  runBreakDerivedLink,
  runDeriveFromMaster,
  runSyncDerivedLink,
  summarizeDerivedLinkTransform,
  type DerivedMirrorOptionValue,
  type WorkspacePartTabLike,
} from './derivedPartPanelModel';
import { readUnifiedConfigurationRows } from './designTablePanelModel';

const MIRROR_LABEL_KEYS: Readonly<Record<DerivedMirrorOptionValue, StudioI18nKey>> = {
  none: 'derivedPart.mirror.none',
  yz: 'derivedPart.mirror.yz',
  xz: 'derivedPart.mirror.xz',
  xy: 'derivedPart.mirror.xy',
};

export interface DerivedPartPanelProps {
  readonly doc: StudioDoc;
  readonly busy?: boolean;
  readonly workspacePartTabs?: readonly WorkspacePartTabLike[];
  readonly onCreateDerivedTab?: (derivedDoc: StudioDoc, title?: string) => boolean;
  readonly onApplyDoc: (next: StudioDoc) => void;
  readonly onNotice?: (notice: StudioNotice) => void;
}

export function DerivedPartPanel({
  doc,
  busy = false,
  workspacePartTabs,
  onCreateDerivedTab,
  onApplyDoc,
  onNotice,
}: DerivedPartPanelProps) {
  const t = useStudioT();
  const [panelOpen, setPanelOpen] = useState(false);
  const [mirror, setMirror] = useState<DerivedMirrorOptionValue>('yz');
  const [scaleText, setScaleText] = useState('1');
  const [offsetXText, setOffsetXText] = useState('0');
  const [includeParams, setIncludeParams] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [selectedConfigByLink, setSelectedConfigByLink] = useState<Record<string, string>>({});
  const masterSnapshotsRef = useRef<Record<string, StudioDoc>>({});
  const seqRef = useRef(1);

  const links = doc.derivedLinks ?? [];
  const resolvedMasters = useMemo(
    () => resolveMasterDocsForDerivedLinks(doc, masterSnapshotsRef.current, workspacePartTabs),
    [doc, workspacePartTabs],
  );
  const statuses = useMemo(
    () => readDerivedLinkStatuses(doc, resolvedMasters),
    [doc, resolvedMasters],
  );
  const statusById = useMemo(
    () => new Map(statuses.map((s) => [s.linkId, s])),
    [statuses],
  );

  const handleDerive = (insertIntoCurrent: boolean) => {
    setErrorText(null);
    try {
      const activeTab = workspacePartTabs?.find((tab) => tab.isActive);
      const masterId = !insertIntoCurrent && activeTab
        ? activeTab.tabId
        : `master_${seqRef.current++}`;
      const masterLabel = activeTab?.title || t('derivedPart.activeMasterLabel');
      masterSnapshotsRef.current = {
        ...masterSnapshotsRef.current,
        [masterId]: doc,
      };
      const res = runDeriveFromMaster(doc, {
        masterId,
        masterLabel,
        mirror,
        scale: Number(scaleText),
        translateX: Number(offsetXText) || 0,
        includeParameters: includeParams,
        insertIntoCurrent,
      });
      if (!insertIntoCurrent && onCreateDerivedTab) {
        const created = onCreateDerivedTab(res.doc);
        if (!created) {
          onApplyDoc(res.doc);
        }
      } else {
        onApplyDoc(res.doc);
      }
      onNotice?.({
        title: insertIntoCurrent ? t('derivedPart.insertedTitle') : t('derivedPart.createdTitle'),
        hint: summarizeDerivedLinkTransform(res.link, t),
        detail: '',
      });
    } catch (err) {
      setErrorText(formatDerivedPartError(err, t));
    }
  };

  const handleSync = (linkId: string, masterId: string) => {
    setErrorText(null);
    const masterDoc = resolvedMasters[masterId];
    if (!masterDoc) {
      setErrorText(t('derivedPart.masterNotLoadedError'));
      return;
    }
    try {
      const res = runSyncDerivedLink(doc, masterDoc, linkId);
      onApplyDoc(res.doc);
      onNotice?.({
        title: res.changed ? t('derivedPart.syncedTitle') : t('derivedPart.upToDateTitle'),
        hint: linkId,
        detail: '',
      });
    } catch (err) {
      setErrorText(formatDerivedPartError(err, t));
    }
  };

  const handleBreak = (linkId: string) => {
    setErrorText(null);
    const next = runBreakDerivedLink(doc, linkId);
    onApplyDoc(next);
    onNotice?.({
      title: t('derivedPart.brokenTitle'),
      hint: t('derivedPart.brokenHint'),
      detail: '',
    });
  };

  const handleSelectMasterConfig = (linkId: string, masterId: string, configName: string) => {
    setErrorText(null);
    const masterDoc = resolvedMasters[masterId];
    if (!masterDoc) {
      setErrorText(t('derivedPart.masterNotLoadedError'));
      return;
    }
    const masterRows = readUnifiedConfigurationRows(masterDoc);
    const targetRow = masterRows.find((r) => r.name === configName);
    if (!targetRow) return;
    try {
      const res = applyMasterConfigToDerivedDoc(doc, masterDoc, linkId, targetRow);
      masterSnapshotsRef.current = {
        ...masterSnapshotsRef.current,
        [masterId]: res.nextMasterDoc,
      };
      setSelectedConfigByLink((prev) => ({ ...prev, [linkId]: configName }));
      onApplyDoc(res.doc);
      onNotice?.({
        title: t('derivedPart.masterConfigAppliedTitle'),
        hint: configName,
        detail: '',
      });
    } catch (err) {
      setErrorText(formatDerivedPartError(err, t));
    }
  };

  const formatLinkStatus = (status: string | undefined): string => {
    if (status === 'up-to-date') return t('derivedPart.statusUpToDate');
    if (status === 'out-of-date') return t('derivedPart.statusOutOfDate');
    return t('derivedPart.statusLinked');
  };

  const summaryBadge = (
    <Badge variant={links.length > 0 ? 'secondary' : 'outline'} className="font-mono text-[10px]">
      {links.length > 0
        ? t('derivedPart.badgeLinked', { count: links.length })
        : t('derivedPart.badgeMaster')}
    </Badge>
  );

  return (
    <div
      data-cad-panel="derived-part"
      className="min-w-0"
    >
      <InspectorDisclosure
        title={t('derivedPart.head')}
        summaryValue={summaryBadge}
        open={panelOpen}
        onToggle={() => setPanelOpen((v) => !v)}
        toggleDataAttr={{ 'data-cad-toggle': 'derived-part' }}
      >
        <div className="flex min-w-0 flex-col gap-2">
          <p className="m-0 text-xs leading-snug text-muted-foreground">
            {t('derivedPart.desc')}
          </p>

          <InspectorSection title={t('derivedPart.sectionDerive')}>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              <span>{t('derivedPart.mirrorPlaneLabel')}</span>
              <Select
                value={mirror}
                onValueChange={(value) => setMirror(value as DerivedMirrorOptionValue)}
              >
                <SelectTrigger className="h-7 w-full text-xs" data-cad-field="derived-mirror">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DERIVED_MIRROR_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {t(MIRROR_LABEL_KEYS[opt.value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                <span className="truncate">{t('derivedPart.scaleFactorLabel')}</span>
                <Input
                  type="number"
                  step="0.02"
                  min="0.05"
                  value={scaleText}
                  onChange={(e) => setScaleText(e.target.value)}
                  className="h-7 px-2 font-mono text-xs"
                  data-cad-field="derived-scale"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                <span className="truncate">{t('derivedPart.offsetXLabel')}</span>
                <Input
                  type="number"
                  step="5"
                  value={offsetXText}
                  onChange={(e) => setOffsetXText(e.target.value)}
                  className="h-7 px-2 font-mono text-xs"
                  data-cad-field="derived-offset-x"
                />
              </label>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {DERIVED_SCALE_PRESETS.map((s) => {
                const isSelected = Number(scaleText) === s;
                return (
                  <Button
                    key={s}
                    type="button"
                    size="xs"
                    variant="outline"
                    className={
                      isSelected
                        ? 'border-primary bg-primary/15 font-semibold text-foreground'
                        : 'text-muted-foreground'
                    }
                    onClick={() => setScaleText(String(s))}
                  >
                    {s}×
                  </Button>
                );
              })}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground/85">
              <Checkbox
                checked={includeParams}
                onCheckedChange={(checked) => setIncludeParams(checked === true)}
              />
              <span>{t('derivedPart.linkMasterParams')}</span>
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="default"
                className="w-full truncate"
                disabled={busy}
                onClick={() => handleDerive(false)}
                data-cad-action="derived-create-child"
              >
                {t('derivedPart.deriveChildBtn')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="w-full truncate"
                disabled={busy}
                onClick={() => handleDerive(true)}
                data-cad-action="derived-insert-copy"
              >
                {t('derivedPart.insertCopyBtn')}
              </Button>
            </div>
          </InspectorSection>

          {errorText && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
            >
              {errorText}
            </div>
          )}

          {links.length > 0 && (
            <InspectorSection title={t('derivedPart.activeLinksTitle')}>
              <div className="flex flex-col gap-1.5">
                {links.map((link) => {
                  const st = statusById.get(link.id);
                  const masterDoc = resolvedMasters[link.masterId];
                  const hasMaster = Boolean(masterDoc);
                  const masterConfigRows = masterDoc && (masterDoc.designTable?.rows?.length || Object.keys(masterDoc.configurations ?? {}).length > 0)
                    ? readUnifiedConfigurationRows(masterDoc)
                    : [];
                  const activeConfigId = doc.designTable?.activeConfigurationId;
                  const activeConfigName =
                    selectedConfigByLink[link.id]
                    ?? (activeConfigId
                      ? doc.designTable?.rows?.find((r) => r.rowId === activeConfigId || r.id === activeConfigId)?.name
                      : undefined)
                    ?? masterConfigRows[0]?.name
                    ?? '';
                  return (
                    <div
                      key={link.id}
                      data-cad-derived-link={link.id}
                      className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-background/60 p-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-medium text-foreground">
                          {link.masterLabel ?? link.masterId}
                        </span>
                        <Badge
                          variant={st?.status === 'up-to-date' ? 'secondary' : 'outline'}
                          className="shrink-0 font-mono text-[9.5px]"
                        >
                          {formatLinkStatus(st?.status)}
                        </Badge>
                      </div>
                      <MetricGrid>
                        <MetricCard
                          label={t('derivedPart.transformLabel')}
                          value={summarizeDerivedLinkTransform(link, t)}
                          wide
                        />
                        <MetricCard label={t('derivedPart.bodiesLabel')} value={link.bodies.length} />
                        <MetricCard label={t('derivedPart.paramsLabel')} value={link.parameters.length} />
                      </MetricGrid>
                      {masterConfigRows.length > 1 && (
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          <span>{t('derivedPart.masterConfigLabel')}</span>
                          <Select
                            value={activeConfigName}
                            onValueChange={(value) => handleSelectMasterConfig(link.id, link.masterId, value)}
                          >
                            <SelectTrigger className="h-7 w-full text-xs" data-cad-derived-master-config={link.id}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {masterConfigRows.map((cfg) => (
                                <SelectItem key={cfg.name} value={cfg.name}>
                                  {cfg.name === 'Baseline' ? t('designTable.baselineName') : cfg.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </label>
                      )}
                      <div className="flex items-center gap-1.5">
                        {hasMaster && (
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => handleSync(link.id, link.masterId)}
                            data-cad-sync-link={link.id}
                          >
                            {t('derivedPart.syncBtn')}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleBreak(link.id)}
                          data-cad-break-link={link.id}
                        >
                          {t('derivedPart.breakLinkBtn')}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </InspectorSection>
          )}
        </div>
      </InspectorDisclosure>
    </div>
  );
}
