// The part libraries (LIB4, D64): built-in, team and user, each with its licence (or "unlicensed — private use only"),
// how many of its values are estimates, and whether an agent wrote it (confirmed or not). A part is inserted into the
// part, or as a new placed part; a user library is added from a file, and shared with the team only when it is
// licensed, confirmed if an agent wrote it, and passes its check (run again by the server).
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createLibraryFileReader } from '../state/libraryFileReader';
import { insertDisplayedLibraryPart } from '../state/librarySelection';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { confirmDocLibrary, libraries, registerDocLibraries, registerLibrary, shareRefusal, type LibrarySource } from '@barocss/cad-model/library/libraries';
import { libraryEntry, type LibraryEntry } from '@barocss/cad-model/app';
import { UNLICENSED } from '@barocss/cad-model/library/sharing';
import { CASTING_PROCESSES, type CastingProcess } from '@barocss/cad-model/mfg';
import {
  MATERIALS_DATA,
  allPrinterProfiles,
  printerProfile,
  processProfile,
  type PrinterProfile,
} from '@barocss/cad-model/mfg';
import { Icon } from './atoms';
import { BearingRows } from './BearingRows';
import { RingRows } from './RingRows';
import { ORingRows } from './ORingRows';
import { DriveRows } from './DriveRows';
import { ConnectorRows } from './ConnectorRows';
import { FitTables } from './FitTables';
import { FrameSections } from './FrameSections';
import { FastenerSizes } from './FastenerSizes';
import { SupplierCatalogBrowser } from './SupplierCatalogBrowser';
import { PluginNodeCatalogSection } from './PluginNodeCatalogSection';
import {
  insertSupplierPartIntoDoc,
  type MateConnectorInsertPayload,
} from '../catalog/supplierPartCatalogBridge';
import { isLocalTaskRunHost } from '../chat/taskRunOffer';
import { loadAllStarterCatalogs, missingStarterCatalogKinds } from '../app/starterCatalogs';
import {
  ensureEnclosureHardwareCatalogRegistered,
  matchesLibraryPartQuery,
} from '../catalog/enclosureHardwareCatalog';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD, ROW } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  advanceInsertFlow,
  commitValidatedAssemblyInsert,
  groundInsertedInstanceInDoc,
  nextRepeatInsertPosition,
  startInsertFlow,
  validateInsertedPartInstances,
  type InsertFlowState,
} from '../assembly/insertPlacementFlow';
import {
  cleanInstanceBaseName,
  humanizeRawAssemblyEntityId,
  resolveInsertedInstanceOrdinal,
} from '../assembly/instanceDisplayLabels';
import { freshPartId, revisionOf } from '@barocss/cad-model/assembly';
import { nextInstanceId } from '@barocss/cad-model/assembly/takenIds';
import type { PartInstance } from '@barocss/cad-model/doc';
import { computeNonOverlappingInsertPosition } from '../app/studioPartInsertion';
import {
  buildSingleBodyPartInstance,
  buildSplitBodyPartInstances,
  listPartStudioBodies,
} from '../assembly/convertBodiesToInstances';
import { materializeDesignRow, seedDesignTableRows } from './designTablePanelModel';
import { formatWorkspacePartSource } from '../assembly/workspacePartSync';
import type { StudioWorkspace } from '../app/workspaceIa';

export interface WorkspacePartTabEntry {
  readonly tabId: string;
  readonly title: string;
  readonly doc: StudioDoc;
  readonly isActive: boolean;
}

/** Builds a clean PartInstance from a Part Studio document's geometry into `targetAssemblyDoc` (#1464, #1499, #1707). */
export function buildActivePartInstance(
  doc: StudioDoc,
  partName: string,
  configName?: string,
  targetAssemblyDoc: StudioDoc = doc,
  sourceTabId?: string,
): PartInstance | null {
  if (!doc.nodes || doc.nodes.length === 0) return null;
  let partDoc: StudioDoc = {
    ...doc,
    instances: undefined,
    mates: undefined,
    assemblyCuts: undefined,
    instancePatterns: undefined,
    render: undefined,
    direct: undefined,
  };
  if (configName) {
    const rows = seedDesignTableRows(doc);
    const matched = rows.find(r => r.name === configName);
    if (matched) {
      partDoc = materializeDesignRow(partDoc, matched);
    }
  }
  const placement = computeNonOverlappingInsertPosition({
    rootBodies: [],
    instanceBodies: new Map(),
    existingInstances: targetAssemblyDoc.instances ?? [],
  });
  const baseName = partName.trim() || 'Part 1';
  const instanceName = configName ? `${baseName} (${configName})` : baseName;
  return {
    id: nextInstanceId(targetAssemblyDoc, 'inst'),
    name: instanceName,
    doc: partDoc,
    position: placement,
    rotation: [0, 0, 0],
    part: {
      id: freshPartId(targetAssemblyDoc),
      rev: revisionOf(partDoc),
      source: formatWorkspacePartSource(baseName, {
        ...(sourceTabId && sourceTabId !== '__active__' ? { tabId: sourceTabId } : {}),
        ...(configName ? { pinnedConfig: configName } : {}),
      }),
    },
  };
}

/** Strips internal developer/legal review memos (e.g. `(written for BaroCSS; legal review before release)`) from public library licence labels (#966). */
export function formatPublicLibraryLicense(raw: string | null | undefined, unlicensedLabel: string = UNLICENSED): string {
  if (!raw) return unlicensedLabel;
  const cleaned = raw.replace(/\s*\([^)]*(?:legal review|written for BaroCSS)[^)]*\)/gi, '').trim();
  if (!cleaned || cleaned === UNLICENSED) return unlicensedLabel;
  return cleaned;
}

const SOURCES: { source: LibrarySource; title: string }[] = [{ source: 'built-in', title: 'BUILT-IN' }, { source: 'team', title: 'TEAM' }, { source: 'user', title: 'YOURS' }];

const PULLS: readonly { id: string; v: [number, number, number] }[] = [{ id: '+Z', v: [0, 0, 1] }, { id: '−Z', v: [0, 0, -1] }, { id: '+Y', v: [0, 1, 0] }, { id: '−Y', v: [0, -1, 0] }, { id: '+X', v: [1, 0, 0] }, { id: '−X', v: [-1, 0, 0] }];

function hasTeamLibraryEndpoint(): boolean {
  if (typeof window === 'undefined') return false;
  const configured = (import.meta.env as Record<string, string | undefined>).VITE_CHAT_API_URL;
  if (configured && configured.trim().length > 0) return true;
  return Boolean(import.meta.env.DEV) && isLocalTaskRunHost(window.location.hostname);
}
/** The document with its mould settings changed (a field undefined: cleared; none left: no mould block). */
function withMould(doc: StudioDoc, patch: { pull?: [number, number, number]; finish?: string }): StudioDoc {
  const m = { version: 1 as const, ...doc.mould, ...patch };
  if (!m.pull) delete m.pull; if (!m.finish) delete m.finish;
  const next = { ...doc };
  if (m.pull || m.finish) next.mould = m; else delete next.mould;
  return next;
}
export function LibraryPanel({ doc, documentSession, customPrinters = [], workspace, activePartName, workspacePartTabs, onCommit, onFitTableCommit, onError, onClose, onQuote, onOpenMate, onInsertPartFile }: { doc: StudioDoc; /** Accepted whole-document boundary; ordinary edits keep the session. */ documentSession: number; customPrinters?: readonly PrinterProfile[]; workspace?: StudioWorkspace; activePartName?: string; /** All open Part Studio tabs in the current workspace with modelable geometry (#1499). */ workspacePartTabs?: readonly WorkspacePartTabEntry[]; onCommit(next: StudioDoc): void; onFitTableCommit(next: StudioDoc): void; onError(title: string, message: string): void; onClose(): void; /** Writes the injection-moulding quote package (IM6). */ onQuote?(): void; /** Optional callback to jump straight into mate creation after placement. */ onOpenMate?(): void; /** Optional callback to place a local `.bcad` / `.json` part file into the assembly (#620). */ onInsertPartFile?(file: File): void }) {
  const [, setTick] = useState(0), refresh = () => setTick(t => t + 1);
  const t = useStudioT();
  const [variant, setVariant] = useState<Record<string, string>>({});
  const [partConfigByTab, setPartConfigByTab] = useState<Record<string, string>>({});
  const [collapsedBodyTabs, setCollapsedBodyTabs] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [insertFlow, setInsertFlow] = useState<InsertFlowState | null>(null);
  const [insertFlowSeenInDoc, setInsertFlowSeenInDoc] = useState<string | null>(null);
  useEffect(() => {
    if (!insertFlow || insertFlow.step === 'done') {
      if (insertFlowSeenInDoc !== null) setInsertFlowSeenInDoc(null);
      return;
    }
    const existsInDoc = Boolean(doc.instances?.some(i => i.id === insertFlow.insertedInstanceId));
    if (existsInDoc) {
      if (insertFlowSeenInDoc !== insertFlow.insertedInstanceId) {
        setInsertFlowSeenInDoc(insertFlow.insertedInstanceId);
      }
    } else if (insertFlowSeenInDoc === insertFlow.insertedInstanceId) {
      // Undo removed the placed instance; dismiss the stale placement prompt so raw IDs never linger.
      setInsertFlow(null);
      setInsertFlowSeenInDoc(null);
    }
  }, [doc.instances, insertFlow, insertFlowSeenInDoc]);
  const [lastPlacedRef, setLastPlacedRef] = useState<{
    readonly entry: LibraryEntry;
    readonly part: string;
    readonly selectedVariant: string | undefined;
  } | null>(null);
  // Only this panel/session's newest local-file read may change the shared registry.
  // Do not remount the whole panel: team loading and catalogue drafts have their own lifetimes.
  const fileReader = useMemo(() => createLibraryFileReader(), [documentSession]);
  useLayoutEffect(() => () => fileReader.cancel(), [fileReader]);
  // The document's own libraries, and the team's from the chat server's folder when it has one.
  useEffect(() => {
    ensureEnclosureHardwareCatalogRegistered();
    registerDocLibraries(doc);
    refresh();
  }, [doc.libraries]);
  useEffect(() => {
    if (!hasTeamLibraryEndpoint()) return;
    let live = true;
    fetch('/api/chat/libraries').then(r => r.ok ? r.json() : null).then((j: { libraries?: { library: unknown; check?: unknown }[] } | null) => {
      if (!live || !j?.libraries) return;
      for (const t of j.libraries) { try { registerLibrary(t.library, 'team'); } catch { /* a team file that does not load is not listed */ } }
      refresh();
    }).catch(() => { /* no chat server: no team libraries */ });
    return () => { live = false; };
  }, []);
  const insert = (entry: LibraryEntry, part: string, selectedVariant: string | undefined, asInstance: boolean) => {
    try {
      const result = insertDisplayedLibraryPart(doc, entry, part, selectedVariant, asInstance);
      if (!result.ok) {
        refresh();
        onError(t('library.errInsertTitle'), t('library.errInsertStale'));
        return;
      }
      if (asInstance) {
        const existingCount = doc.instances?.length ?? 0;
        const nextInstances = result.doc.instances ?? [];
        const inserted = nextInstances[nextInstances.length - 1];
        if (inserted) {
          const check = validateInsertedPartInstances([inserted]);
          if (!check.ok) {
            onError(t('library.errInsertTitle'), check.message);
            return;
          }
        }
        const insertedId = inserted?.id ?? part;
        const resolvedInserted = inserted
          ? resolveInsertedInstanceOrdinal(nextInstances, inserted, t('assemble.instance.unnamedPart'))
          : { baseName: humanizeRawAssemblyEntityId(part, t('assemble.instance.unnamedPart')), ordinal: nextInstances.length || 1 };
        setInsertFlow(startInsertFlow(insertedId, existingCount, [0, 0, 0], {
          insertedInstanceName: resolvedInserted.baseName,
          placementOrdinal: resolvedInserted.ordinal,
        }));
        setLastPlacedRef({ entry, part, selectedVariant });
      }
      onCommit(result.doc);
    } catch (cause) { onError(t('library.errInsertTitle'), cause instanceof Error ? cause.message.replace(/^library: /, '') : String(cause)); }
  };
  const handleRepeatPlace = () => {
    if (!insertFlow || !lastPlacedRef) return;
    try {
      const result = insertDisplayedLibraryPart(
        doc,
        lastPlacedRef.entry,
        lastPlacedRef.part,
        lastPlacedRef.selectedVariant,
        true,
      );
      if (!result.ok) {
        refresh();
        onError(t('library.errInsertTitle'), t('library.errInsertStale'));
        return;
      }
      const nextInstances = result.doc.instances ?? [];
      const inserted = nextInstances[nextInstances.length - 1];
      if (inserted) {
        const check = validateInsertedPartInstances([inserted]);
        if (!check.ok) {
          onError(t('library.errInsertTitle'), check.message);
          return;
        }
      }
      const insertedId = inserted?.id ?? lastPlacedRef.part;
      const resolvedInserted = inserted
        ? resolveInsertedInstanceOrdinal(nextInstances, inserted, t('assemble.instance.unnamedPart'))
        : undefined;
      const nextPos = nextRepeatInsertPosition(insertFlow.position, 40, 20);
      const nextFlow = advanceInsertFlow(
        insertFlow,
        'repeat-insert',
        insertedId,
        nextPos,
        resolvedInserted?.baseName,
      );
      setInsertFlow(
        resolvedInserted
          ? { ...nextFlow, repeatCount: resolvedInserted.ordinal }
          : nextFlow,
      );
      onCommit(result.doc);
    } catch (cause) {
      onError(t('library.errInsertTitle'), cause instanceof Error ? cause.message.replace(/^library: /, '') : String(cause));
    }
  };
  const addFile = (file: File) => fileReader.read(file, parsed => {
    registerLibrary(parsed, 'user'); refresh();
  }, cause => {
    onError(t('library.errAddTitle'), cause instanceof Error ? cause.message.replace(/^library: /, '') : String(cause));
  });
  const share = async (id: string) => {
    const why = shareRefusal(id); refresh();
    if (why) { onError(t('library.errShareTitle'), why); return; }
    const e = libraryEntry(id)!; setBusy(id);
    try {
      const r = await fetch('/api/chat/libraries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ library: e.library.manifest, authoredBy: e.authoredBy, confirmed: e.confirmed }) });
      const j = await r.json() as { error?: string };
      if (!r.ok) onError(t('library.errShareTitle'), j.error ?? `the team folder answered ${r.status}`); else { registerLibrary(e.library.manifest, 'team', { authoredBy: e.authoredBy, confirmed: e.confirmed }); refresh(); }
    } catch { onError(t('library.errShareTitle'), t('library.errShareNoServer')); }
    finally { setBusy(null); }
  };
  const all = libraries();
  const missingStarter = missingStarterCatalogKinds(doc);
  const handleLoadAllStarter = () => {
    const res = loadAllStarterCatalogs(doc);
    if ('error' in res) onError(t('library.errStarterTitle'), res.error);
    else if (res.loaded.length) onCommit(res.doc);
  };
  const handleInsertSupplierPart = (payload: MateConnectorInsertPayload) => {
    try {
      const next = insertSupplierPartIntoDoc(doc, payload);
      onCommit(next);
    } catch (cause) {
      onError(t('library.errSupplierTitle'), cause instanceof Error ? cause.message : String(cause));
    }
  };
  return <aside className="card props library-panel" aria-label="Library panel" data-library-panel="true">
    <div className="card-title">{t('inspector.library')} <Button variant="ghost" size="xs" aria-label={t('library.closeAria')} onClick={onClose}><Icon name="close" small /></Button></div>
    {(() => {
      const displayPartName = activePartName?.trim() || t('library.activePartDefaultName');
      const rawTabs: readonly WorkspacePartTabEntry[] = workspacePartTabs && workspacePartTabs.length > 0
        ? workspacePartTabs.filter(tab => tab.doc.nodes.length > 0)
        : doc.nodes.length > 0
          ? [{ tabId: '__active__', title: displayPartName, doc, isActive: true }]
          : [];
      const q = searchQuery.trim().toLowerCase();
      const matchingTabs = q
        ? rawTabs.filter(tab => tab.title.toLowerCase().includes(q))
        : rawTabs;
      if (matchingTabs.length === 0) return null;
      return (
        <div className="mb-2 flex flex-col gap-1.5 rounded border border-primary/40 bg-primary/5 p-2" data-library-insert-active-part="true">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-foreground">
            <span className="truncate">
              {matchingTabs.length === 1 && matchingTabs[0]!.isActive
                ? t('library.insertActivePartTitle', { name: matchingTabs[0]!.title })
                : t('library.workspacePartTabsTitle', { count: matchingTabs.length })}
            </span>
          </div>
          {matchingTabs.map(tab => {
            const partConfigs = seedDesignTableRows(tab.doc);
            const selectedCfg = partConfigByTab[tab.tabId] ?? '';
            const configuredTabDoc = selectedCfg
              ? (() => {
                  const matched = partConfigs.find(r => r.name === selectedCfg);
                  return matched ? materializeDesignRow(tab.doc, matched) : tab.doc;
                })()
              : tab.doc;
            const partBodies = listPartStudioBodies(configuredTabDoc, tab.title);
            const isMultiBody = partBodies.length >= 2;
            const bodiesExpanded = isMultiBody && !collapsedBodyTabs[tab.tabId];
            return (
              <div
                key={tab.tabId}
                className="flex flex-col gap-1 rounded border border-primary/25 bg-background/50 p-1.5"
                data-library-workspace-part-tab={tab.tabId}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1">
                    {isMultiBody && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 w-6 shrink-0 px-0"
                        aria-label={t('library.expandPartBodiesAria', { name: tab.title })}
                        aria-expanded={bodiesExpanded}
                        data-library-expand-part-bodies={tab.tabId}
                        onClick={() => setCollapsedBodyTabs(prev => ({ ...prev, [tab.tabId]: !prev[tab.tabId] }))}
                      >
                        <Icon name={bodiesExpanded ? 'expand_more' : 'chevron_right'} small />
                      </Button>
                    )}
                    <span className="min-w-0 truncate text-[12px] font-medium text-foreground">{tab.title}</span>
                    {isMultiBody && (
                      <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        {t('library.workspacePartBodiesCount', { count: partBodies.length })}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isMultiBody && (
                      <Button
                        type="button"
                        variant="default"
                        size="xs"
                        className="h-7 shrink-0 gap-1 px-2"
                        title={t('library.insertBodiesSeparatelyTip')}
                        data-library-insert-workspace-tab-split={tab.tabId}
                        onClick={() => {
                          const splitInstances = buildSplitBodyPartInstances(configuredTabDoc, tab.title, partBodies, doc);
                          commitValidatedAssemblyInsert({
                            doc,
                            instances: splitInstances,
                            onCommit,
                            onError,
                            onSuccess: setInsertFlow,
                            errorTitle: t('library.errInsertTitle'),
                          });
                        }}
                      >
                        <span>{t('library.insertBodiesSeparatelyCta')}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      className="h-7 shrink-0 gap-1 border border-primary/50 px-2"
                      data-library-insert-workspace-tab={tab.tabId}
                      data-library-insert-active-part-btn={tab.isActive ? 'true' : undefined}
                      onClick={() => {
                        const inst = buildActivePartInstance(tab.doc, tab.title, selectedCfg || undefined, doc, tab.tabId);
                        if (!inst) return;
                        commitValidatedAssemblyInsert({
                          doc,
                          instances: [inst],
                          onCommit,
                          onError,
                          onSuccess: setInsertFlow,
                          errorTitle: t('library.errInsertTitle'),
                        });
                      }}
                    >
                      <Icon name="add_box" small />
                      <span>{tab.isActive && matchingTabs.length === 1 ? t('library.insertActivePartCta') : t('library.insertWorkspacePartCta')}</span>
                    </Button>
                  </div>
                </div>
                {bodiesExpanded && (
                  <div
                    className="flex flex-col gap-1 border-t border-border/50 pt-1 pl-2"
                    data-library-workspace-part-bodies={tab.tabId}
                  >
                    {partBodies.map(body => (
                      <div
                        key={body.bodyKey}
                        className="flex items-center justify-between gap-1.5 rounded px-1 py-0.5 hover:bg-muted/40"
                      >
                        <span className="min-w-0 truncate text-[11px] text-muted-foreground">{body.label}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="h-6 shrink-0 gap-1 px-1.5 text-[11px]"
                          data-library-insert-workspace-body={`${tab.tabId}:${body.bodyKey}`}
                          onClick={() => {
                            const inst = buildSingleBodyPartInstance(tab.doc, tab.title, body, doc);
                            if (!inst) return;
                            commitValidatedAssemblyInsert({
                              doc,
                              instances: [inst],
                              onCommit,
                              onError,
                              onSuccess: setInsertFlow,
                              errorTitle: t('library.errInsertTitle'),
                            });
                          }}
                        >
                          <Icon name="add_box" small />
                          <span>{t('library.insertSingleBodyCta')}</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {partConfigs.length > 1 && (
                  <Select
                    value={selectedCfg || '__current__'}
                    onValueChange={nextVal => {
                      const nextCfg = nextVal === '__current__' ? '' : nextVal;
                      setPartConfigByTab(prev => ({ ...prev, [tab.tabId]: nextCfg }));
                    }}
                  >
                    <SelectTrigger
                      aria-label={`${tab.title} ${t('library.activePartConfigAria')}`}
                      data-library-part-config-select={tab.tabId}
                      className="h-7 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__current__">{t('library.activePartCurrentState')}</SelectItem>
                      {partConfigs.map(cfg => (
                        <SelectItem key={cfg.name} value={cfg.name}>{cfg.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            );
          })}
        </div>
      );
    })()}
    {onInsertPartFile && (
      <div className="mb-2 flex flex-col gap-1 rounded border border-border/70 bg-muted/25 p-2" data-library-insert-file-box="true">
        <Button variant="default" size="sm" className="w-full" asChild>
          <label className="file-button cursor-pointer justify-center">
            <Icon name="add_box" small />
            <span>{t('library.insertPartFileCta')}</span>
            <input
              type="file"
              accept=".bcad,.json"
              aria-label={t('library.insertPartFileCta')}
              data-library-insert-part-input="true"
              hidden
              onChange={ev => {
                const f = ev.currentTarget.files?.[0];
                if (f) onInsertPartFile(f);
                ev.currentTarget.value = '';
              }}
            />
          </label>
        </Button>
        <span className="text-[11px] leading-snug text-muted-foreground">{t('library.insertPartFileHint')}</span>
      </div>
    )}
    <div className="mb-1.5 flex items-center gap-1">
      <Input
        type="search"
        data-library-search="true"
        aria-label={t('library.searchAria')}
        placeholder={t('library.searchPlaceholder')}
        value={searchQuery}
        onChange={e => setSearchQuery(e.target.value)}
        className="h-7 text-xs"
      />
      {searchQuery.trim().length > 0 && (
        <Button type="button" variant="ghost" size="xs" onClick={() => setSearchQuery('')}>
          {t('library.pluginCatalog.clear')}
        </Button>
      )}
    </div>
    {insertFlow && insertFlow.step !== 'done' && (
      <div
        className="mb-1.5 flex flex-col gap-1.5 rounded border border-border/70 bg-muted/30 p-2 text-[11px]"
        role="status"
        data-insert-flow-step={insertFlow.step}
      >
        <div>
          {(() => {
            const matchedInst = doc.instances?.find(i => i.id === insertFlow.insertedInstanceId);
            const fallbackWord = t('assemble.instance.unnamedPart');
            const instName = matchedInst
              ? cleanInstanceBaseName(matchedInst, fallbackWord)
              : (insertFlow.insertedInstanceName || humanizeRawAssemblyEntityId(insertFlow.insertedInstanceId, fallbackWord));
            const ordinal = matchedInst
              ? resolveInsertedInstanceOrdinal(doc.instances, matchedInst, fallbackWord).ordinal
              : insertFlow.repeatCount;
            return insertFlow.step === 'ground-prompt'
              ? t('library.insertFlow.groundPrompt', { id: instName })
              : t('library.insertFlow.matePrompt', { id: instName, count: ordinal });
          })()}
        </div>
        <div className="flex flex-wrap gap-1">
          {insertFlow.step === 'ground-prompt' ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  const groundedDoc = groundInsertedInstanceInDoc(doc, insertFlow.insertedInstanceId);
                  if (groundedDoc !== doc) onCommit(groundedDoc);
                  setInsertFlow(advanceInsertFlow(insertFlow, 'confirm-ground'));
                }}
              >
                {t('library.insertFlow.confirmGround')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setInsertFlow(advanceInsertFlow(insertFlow, 'skip-ground'))}
              >
                {t('library.insertFlow.skip')}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  setInsertFlow(advanceInsertFlow(insertFlow, 'start-mate'));
                  onOpenMate?.();
                }}
              >
                {t('library.insertFlow.addMate')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleRepeatPlace}
              >
                {t('library.insertFlow.repeatPlace')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setInsertFlow(advanceInsertFlow(insertFlow, 'skip-mate'))}
              >
                {t('library.insertFlow.skip')}
              </Button>
            </>
          )}
        </div>
      </div>
    )}
    {missingStarter.length > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-border/60 bg-muted/30 px-2 py-1.5 mb-1.5">
        <span className="muted small">{t('library.starterEmpty', { count: missingStarter.length })}</span>
        <Button
          variant="secondary"
          size="xs"
          data-testid="load-all-starter-catalogs"
          aria-label={t('library.loadAllStarter')}
          title={t('library.loadAllStarterTip')}
          onClick={handleLoadAllStarter}
        >
          {t('library.loadAllStarter')}
        </Button>
      </div>
    )}
    {/* The process the part is made by: its rules' thresholds for the parts' checks (R6b.7). */}
    <div className={FIELD}><span>{t('library.process')}</span>
      <Select
        value={doc.process || '__unset__'}
        onValueChange={raw => {
          const val = raw === '__unset__' ? '' : raw;
          const next = { ...doc };
          if (val) next.process = val;
          else delete next.process;
          if (next.printer && printerProfile(next.printer, customPrinters)?.process !== next.process) delete next.printer;
          onCommit(next);
        }}
      >
        <SelectTrigger size="sm" className={CONTROL} aria-label={t('library.process')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__unset__">{t('library.processUnset')}</SelectItem>
          {MATERIALS_DATA.profiles.map(p => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    {/* The printer (AM1): its build volume; choosing one sets its process. */}
    {processProfile(doc.process)?.additive && <div className={FIELD}><span>{t('library.printer')}</span>
      <Select
        value={doc.printer || '__unset__'}
        onValueChange={raw => {
          const val = raw === '__unset__' ? '' : raw;
          const next = { ...doc };
          if (val) next.printer = val;
          else delete next.printer;
          onCommit(next);
        }}
      >
        <SelectTrigger size="sm" className={CONTROL} aria-label={t('library.printer')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__unset__">{t('library.printerUnset')}</SelectItem>
          {allPrinterProfiles(customPrinters, doc.process).map(p => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>}
    {/* (IM1, O77: moulding — the pull, along which the mould opens, and the finish, which sets the least draft.) */}
    {/* (IM8a, O106: casting's mould opens along a pull too; it has no finishes.) */}
    {(processProfile(doc.process)?.finishes || CASTING_PROCESSES.includes(doc.process as CastingProcess)) && <div className={FIELD}><span>{t('library.pull')}</span>
      <Select
        value={(doc.mould?.pull ? PULLS.find(p => p.v.every((x, k) => x === doc.mould!.pull![k]))?.id : '') || '__unset__'}
        onValueChange={raw => {
          const val = raw === '__unset__' ? '' : raw;
          onCommit(withMould(doc, { pull: PULLS.find(p => p.id === val)?.v }));
        }}
      >
        <SelectTrigger size="sm" className={CONTROL} aria-label={t('library.pull')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__unset__">{t('library.pullUnset')}</SelectItem>
          {PULLS.map(p => <SelectItem key={p.id} value={p.id}>{p.id}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>}
    {processProfile(doc.process)?.finishes && <>
      <div className={FIELD}><span>{t('library.finish')}</span>
        <Select
          value={doc.mould?.finish || '__unset__'}
          onValueChange={raw => onCommit(withMould(doc, { finish: raw === '__unset__' ? undefined : raw }))}
        >
          <SelectTrigger size="sm" className={CONTROL} aria-label={t('library.finish')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__unset__">{t('library.pullUnset')}</SelectItem>
            {processProfile(doc.process)!.finishes!.map(f => <SelectItem key={f.id} value={f.id}>{f.label} · ≥ {f.draftMin}°</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {onQuote && <div className="flex flex-wrap gap-1"><Button variant="ghost" aria-label="Quote package" title={t('library.quotePackageTip')} onClick={onQuote}>{t('library.quotePackage')}</Button></div>}
    </>}
    <details className="my-1.5 rounded border border-border/60 bg-muted/15 px-2 py-1.5" data-library-shop-accordion="true">
      <summary className="cursor-pointer select-none text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {t('library.shopTablesSection')}
      </summary>
      <div className="mt-1.5 flex flex-col gap-1.5">
        {/* (O7e: the person's fastener sizes — their file or the shipped sample; fasteners and tapped holes need them.) */}
        <FastenerSizes doc={doc} onCommit={onCommit} onError={onError} />
        {/* (FRc, O117: the person's own frame sections.) */}
        <FrameSections doc={doc} onCommit={onCommit} onError={onError} />
        {/* (R12c.2, D155: the person's own fit tables.) */}
        <FitTables doc={doc} onCommit={onFitTableCommit} onError={onError} />
        {/* (R12c.4, D158: the person's own bearing rows.) */}
        <BearingRows doc={doc} onCommit={onCommit} onError={onError} />
        {/* (R12c.5, D159: the person's own O-ring rows.) */}
        <ORingRows doc={doc} onCommit={onCommit} onError={onError} />
        <DriveRows doc={doc} onCommit={onCommit} onError={onError} />
        <ConnectorRows doc={doc} onCommit={onCommit} onError={onError} />
        {/* (O139: the person's own retaining-ring rows.) */}
        <RingRows doc={doc} onCommit={onCommit} onError={onError} />
      </div>
    </details>
    {SOURCES.map(({ source, title }) => {
      const normalizedQuery = searchQuery.trim().toLowerCase();
      const list = all.filter(e => e.source === source);
      const sourceLabel = t(`library.source.${source}` as const);
      return <section key={source} aria-label={`${title} libraries`}>
        <div className="card-title" style={{ marginTop: 8 }}>{sourceLabel}</div>
        {!list.length && <div className="empty">{source === 'team' ? t('library.noTeam') : source === 'user' ? t('library.noUser') : ''}</div>}
        {list.map(e => {
          const m = e.library.manifest, agent = e.authoredBy === 'agent';
          const visibleParts = normalizedQuery
            ? m.parts.filter(p => matchesLibraryPartQuery(p, m.name, normalizedQuery))
            : m.parts;
          if (normalizedQuery && visibleParts.length === 0) return null;
          return <div key={m.id} className="library" aria-label={`Library ${m.id}`}>
            <div className={ROW}><b>{m.name}</b><span className="muted small">{m.libraryVersion}</span></div>
            <div className="muted small" aria-label={`Licence of ${m.id}`}>{formatPublicLibraryLicense(e.license, t('library.unlicensed'))} · {t('library.estimates', { count: e.estimates })}</div>
            {agent && <div className={ROW + ' small'}><span className={e.confirmed ? 'muted' : 'warn'}>{e.confirmed ? t('library.agentConfirmed') : t('library.agentUnconfirmed')}</span>
              {!e.confirmed && <Button variant="ghost" aria-label={`Confirm ${m.id}`} onClick={() => { onCommit(confirmDocLibrary(doc, m.id)); refresh(); }}>{t('library.confirm')}</Button>}</div>}
            {visibleParts.map(p => {
              const variantKey = `${m.id}/${p.id}`;
              const selectedVariant = p.variants?.find(v => v.id === variant[variantKey])?.id ?? p.variants?.[0]?.id;
              return <div key={p.id} className="flex flex-wrap items-center gap-1 py-1" aria-label={`Part ${p.id}`}>
                <span className="min-w-0 flex-1 basis-[120px] line-clamp-2 break-words leading-snug" title={p.description ? `${p.name} — ${p.description}` : p.name}>{p.name}</span>
                {!!p.variants?.length && (
                  <Select
                    value={selectedVariant ?? p.variants[0].id}
                    onValueChange={val => setVariant(v => ({ ...v, [variantKey]: val }))}
                  >
                    <SelectTrigger size="sm" className={CONTROL} aria-label={`Variant of ${p.id}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {p.variants.map(v => <SelectItem key={v.id} value={v.id}>{v.name ?? v.id}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
                {workspace === 'Assemble' ? (
                  <div className="flex shrink-0 items-center gap-1 ml-auto">
                    <Button variant="secondary" size="xs" className="whitespace-nowrap shrink-0" aria-label={`Place ${p.id}`} data-library-primary-place="true" data-tip={t('library.place')} data-tip-desc={t('library.placeDesc')} onClick={() => insert(e, p.id, selectedVariant, true)}>{t('library.place')}</Button>
                    <Button variant="ghost" size="xs" className="whitespace-nowrap shrink-0" aria-label={`Insert ${p.id}`} data-tip={t('library.mergeIntoPart')} data-tip-desc={t('library.insertDesc')} onClick={() => insert(e, p.id, selectedVariant, false)}>{t('library.mergeIntoPart')}</Button>
                  </div>
                ) : (
                  <>
                    <Button variant="ghost" className="whitespace-nowrap shrink-0" aria-label={`Insert ${p.id}`} data-tip={t('library.insert')} data-tip-desc={t('library.insertDesc')} onClick={() => insert(e, p.id, selectedVariant, false)}>{t('library.insert')}</Button>
                    <Button variant="ghost" className="whitespace-nowrap shrink-0" aria-label={`Place ${p.id}`} data-tip={t('library.place')} data-tip-desc={t('library.placeDesc')} onClick={() => insert(e, p.id, selectedVariant, true)}>{t('library.place')}</Button>
                  </>
                )}
              </div>;
            })}
            {source === 'user' && <Button variant="ghost" aria-label={`Share ${m.id}`} disabled={busy === m.id} onClick={() => void share(m.id)}>{t('library.shareTeam')}</Button>}
          </div>;
        })}
      </section>;
    })}
    <PluginNodeCatalogSection />
    <SupplierCatalogBrowser onInsertAtMateConnector={handleInsertSupplierPart} />
    <Button variant="ghost" asChild><label className="file-button">{t('library.addFile')}<input type="file" accept="application/json,.json" aria-label="Library file" hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
  </aside>;
}
