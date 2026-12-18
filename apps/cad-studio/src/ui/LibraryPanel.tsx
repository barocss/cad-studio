// The part libraries (LIB4, D64): built-in, team and user, each with its licence (or "unlicensed — private use only"),
// how many of its values are estimates, and whether an agent wrote it (confirmed or not). A part is inserted into the
// part, or as a new placed part; a user library is added from a file, and shared with the team only when it is
// licensed, confirmed if an agent wrote it, and passes its check (run again by the server).
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createLibraryFileReader } from '../state/libraryFileReader';
import { insertDisplayedLibraryPart } from '../state/librarySelection';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import { confirmDocLibrary, libraries, libraryEntry, registerDocLibraries, registerLibrary, shareRefusal, type LibraryEntry, type LibrarySource } from '@barocss/cad-model/library/libraries';
import { UNLICENSED } from '@barocss/cad-model/library/sharing';
import { CASTING_PROCESSES, type CastingProcess } from '@barocss/cad-model/casting/report';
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
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD, ROW } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  advanceInsertFlow,
  nextRepeatInsertPosition,
  startInsertFlow,
  type InsertFlowState,
} from '../assembly/insertPlacementFlow';

const SOURCES: { source: LibrarySource; title: string }[] = [{ source: 'built-in', title: 'BUILT-IN' }, { source: 'team', title: 'TEAM' }, { source: 'user', title: 'YOURS' }];

const PULLS: readonly { id: string; v: [number, number, number] }[] = [{ id: '+Z', v: [0, 0, 1] }, { id: '−Z', v: [0, 0, -1] }, { id: '+Y', v: [0, 1, 0] }, { id: '−Y', v: [0, -1, 0] }, { id: '+X', v: [1, 0, 0] }, { id: '−X', v: [-1, 0, 0] }];

function hasTeamLibraryEndpoint(): boolean {
  if (typeof window === 'undefined') return false;
  const configured = (import.meta.env as Record<string, string | undefined>).VITE_CHAT_API_URL;
  if (configured && configured.trim().length > 0) return true;
  return Boolean(import.meta.env.DEV) && isLocalTaskRunHost(window.location.hostname);
}

/** Deduplicate parts within a manifest by normalized name/id while preserving first occurrence. */
function dedupeLibraryParts<T extends { id: string; name: string }>(parts: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const part of parts) {
    const key = part.name.trim().toLowerCase() || part.id.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(part);
  }
  return result;
}

/** The document with its mould settings changed (a field undefined: cleared; none left: no mould block). */
function withMould(doc: StudioDoc, patch: { pull?: [number, number, number]; finish?: string }): StudioDoc {
  const m = { version: 1 as const, ...doc.mould, ...patch };
  if (!m.pull) delete m.pull; if (!m.finish) delete m.finish;
  const next = { ...doc };
  if (m.pull || m.finish) next.mould = m; else delete next.mould;
  return next;
}

export function LibraryPanel({ doc, documentSession, customPrinters = [], onCommit, onFitTableCommit, onError, onClose, onQuote, onOpenMate }: { doc: StudioDoc; /** Accepted whole-document boundary; ordinary edits keep the session. */ documentSession: number; customPrinters?: readonly PrinterProfile[]; onCommit(next: StudioDoc): void; onFitTableCommit(next: StudioDoc): void; onError(title: string, message: string): void; onClose(): void; /** Writes the injection-moulding quote package (IM6). */ onQuote?(): void; /** Optional callback to jump straight into mate creation after placement. */ onOpenMate?(): void }) {
  const [, setTick] = useState(0), refresh = () => setTick(t => t + 1);
  const t = useStudioT();
  const [variant, setVariant] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [openSources, setOpenSources] = useState<Partial<Record<LibrarySource, boolean>>>({ 'built-in': true });
  const [insertFlow, setInsertFlow] = useState<InsertFlowState | null>(null);
  const [lastPlacedRef, setLastPlacedRef] = useState<{
    readonly entry: LibraryEntry;
    readonly part: string;
    readonly selectedVariant: string | undefined;
  } | null>(null);
  // Only this panel/session's newest local-file read may change the shared registry.
  // Do not remount the whole panel: team loading and catalogue drafts have their own lifetimes.
  const fileReader = useMemo(() => createLibraryFileReader(), [documentSession]);
  useLayoutEffect(() => () => fileReader.cancel(), [fileReader]);
  // The document's own libraries, and the team's from the sharing server when it has one.
  useEffect(() => { registerDocLibraries(doc); refresh(); }, [doc.libraries]);
  useEffect(() => {
    if (!hasTeamLibraryEndpoint()) return;
    let live = true;
    fetch('/api/chat/libraries').then(r => r.ok ? r.json() : null).then((j: { libraries?: { library: unknown; check?: unknown }[] } | null) => {
      if (!live || !j?.libraries) return;
      for (const item of j.libraries) { try { registerLibrary(item.library, 'team'); } catch { /* a team file that does not load is not listed */ } }
      refresh();
    }).catch(() => { /* no sharing server: no team libraries */ });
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
        const insertedId = nextInstances[nextInstances.length - 1]?.id ?? part;
        setInsertFlow(startInsertFlow(insertedId, existingCount, [0, 0, 0]));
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
      const insertedId = nextInstances[nextInstances.length - 1]?.id ?? lastPlacedRef.part;
      const nextPos = nextRepeatInsertPosition(insertFlow.position, 40, 20);
      setInsertFlow(advanceInsertFlow(insertFlow, 'repeat-insert', insertedId, nextPos));
      onCommit(result.doc);
    } catch (cause) {
      onError(t('library.errInsertTitle'), cause instanceof Error ? cause.message : String(cause));
    }
  };
  const addFile = (file: File) => fileReader.read(file, parsed => {
    registerLibrary(parsed, 'user'); refresh();
  }, cause => {
    onError(t('library.errAddTitle'), cause instanceof Error ? cause.message : String(cause));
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
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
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
  const totalMatchedEntries = useMemo(() => {
    if (!isSearching) return all.length;
    return all.filter(entry => {
      const m = entry.library.manifest;
      if (m.name.toLowerCase().includes(normalizedQuery) || m.id.toLowerCase().includes(normalizedQuery)) return true;
      return m.parts.some(p =>
        p.name.toLowerCase().includes(normalizedQuery) ||
        p.id.toLowerCase().includes(normalizedQuery) ||
        (p.description ?? '').toLowerCase().includes(normalizedQuery),
      );
    }).length;
  }, [all, isSearching, normalizedQuery]);

  return <aside className="card props library-panel" aria-label="Library panel">
    <div className="card-title">{t('inspector.library')} <Button variant="ghost" size="xs" aria-label={t('library.closeAria')} onClick={onClose}><Icon name="close" small /></Button></div>

    <div className="mb-2">
      <Input
        type="search"
        value={searchQuery}
        onChange={e => setSearchQuery(e.target.value)}
        placeholder={t('library.searchPlaceholder')}
        aria-label={t('library.searchAria')}
        data-testid="library-search-input"
        className="h-7 text-xs"
        onKeyDown={e => e.stopPropagation()}
      />
    </div>

    {insertFlow && insertFlow.step !== 'done' && (
      <div
        className="mb-1.5 flex flex-col gap-1.5 rounded border border-border/70 bg-muted/30 p-2 text-[11px]"
        role="status"
        data-insert-flow-step={insertFlow.step}
      >
        <div>
          {insertFlow.step === 'ground-prompt'
            ? t('library.insertFlow.groundPrompt', { id: insertFlow.insertedInstanceId })
            : t('library.insertFlow.matePrompt', { id: insertFlow.insertedInstanceId, count: insertFlow.repeatCount })}
        </div>
        <div className="flex flex-wrap gap-1">
          {insertFlow.step === 'ground-prompt' ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setInsertFlow(advanceInsertFlow(insertFlow, 'confirm-ground'))}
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

    <Collapsible className="mb-1.5 rounded border border-border/50 px-2 py-1" defaultOpen={false}>
      <CollapsibleTrigger
        type="button"
        className="flex w-full cursor-pointer select-none items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {t('library.section.manufacturing')}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1.5 space-y-1">
        {/* The process the part is made by: its rules' thresholds for the parts' checks (R6b.7). */}
        <label className={FIELD}><span>{t('library.process')}</span><NativeSelect className={CONTROL} aria-label="Process" value={doc.process ?? ''} onChange={ev => { const next = { ...doc }; if (ev.target.value) next.process = ev.target.value; else delete next.process; if (next.printer && printerProfile(next.printer, customPrinters)?.process !== next.process) delete next.printer; onCommit(next); }}>
          <option value="">{t('library.processUnset')}</option>{MATERIALS_DATA.profiles.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</NativeSelect></label>
        {/* The printer (AM1): its build volume; choosing one sets its process. */}
        {processProfile(doc.process)?.additive && <label className={FIELD}><span>{t('library.printer')}</span><NativeSelect className={CONTROL} aria-label="Printer" value={doc.printer ?? ''} onChange={ev => { const next = { ...doc }; if (ev.target.value) next.printer = ev.target.value; else delete next.printer; onCommit(next); }}>
          <option value="">{t('library.printerUnset')}</option>{allPrinterProfiles(customPrinters, doc.process).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</NativeSelect></label>}
        {/* (IM1, O77: moulding — the pull, along which the mould opens, and the finish, which sets the least draft.) */}
        {/* (IM8a, O106: casting's mould opens along a pull too; it has no finishes.) */}
        {(processProfile(doc.process)?.finishes || CASTING_PROCESSES.includes(doc.process as CastingProcess)) && <label className={FIELD}><span>{t('library.pull')}</span><NativeSelect className={CONTROL} aria-label="Pull direction" value={doc.mould?.pull ? PULLS.find(p => p.v.every((x, k) => x === doc.mould!.pull![k]))?.id ?? '' : ''} onChange={ev => onCommit(withMould(doc, { pull: PULLS.find(p => p.id === ev.target.value)?.v }))}>
            <option value="">{t('library.pullUnset')}</option>{PULLS.map(p => <option key={p.id} value={p.id}>{p.id}</option>)}</NativeSelect></label>}
        {processProfile(doc.process)?.finishes && <>
          <label className={FIELD}><span>{t('library.finish')}</span><NativeSelect className={CONTROL} aria-label="Mould finish" value={doc.mould?.finish ?? ''} onChange={ev => onCommit(withMould(doc, { finish: ev.target.value || undefined }))}>
            <option value="">{t('library.pullUnset')}</option>{processProfile(doc.process)!.finishes!.map(f => <option key={f.id} value={f.id}>{f.label} · ≥ {f.draftMin}°</option>)}</NativeSelect></label>
          {onQuote && <div className="flex flex-wrap gap-1"><Button variant="ghost" aria-label="Quote package" title={t('library.quotePackageTip')} onClick={onQuote}>{t('library.quotePackage')}</Button></div>}
        </>}
      </CollapsibleContent>
    </Collapsible>

    <Collapsible className="mb-1.5 rounded border border-border/50 px-2 py-1" defaultOpen={false}>
      <CollapsibleTrigger
        type="button"
        className="flex w-full cursor-pointer select-none items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {t('library.section.standardTables')}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1.5 space-y-1">
        <FastenerSizes doc={doc} onCommit={onCommit} onError={onError} />
        <FrameSections doc={doc} onCommit={onCommit} onError={onError} />
        <FitTables doc={doc} onCommit={onFitTableCommit} onError={onError} />
        <BearingRows doc={doc} onCommit={onCommit} onError={onError} />
        <ORingRows doc={doc} onCommit={onCommit} onError={onError} />
        <DriveRows doc={doc} onCommit={onCommit} onError={onError} />
        <ConnectorRows doc={doc} onCommit={onCommit} onError={onError} />
        <RingRows doc={doc} onCommit={onCommit} onError={onError} />
      </CollapsibleContent>
    </Collapsible>

    {isSearching && totalMatchedEntries === 0 && (
      <div className="empty my-2" role="status">{t('library.noMatches')}</div>
    )}

    {SOURCES.map(({ source, title }) => {
      const sourceEntries = all.filter(e => e.source === source);
      const list = isSearching
        ? sourceEntries.filter(entry => {
            const m = entry.library.manifest;
            if (m.name.toLowerCase().includes(normalizedQuery) || m.id.toLowerCase().includes(normalizedQuery)) return true;
            return m.parts.some(p =>
              p.name.toLowerCase().includes(normalizedQuery) ||
              p.id.toLowerCase().includes(normalizedQuery) ||
              (p.description ?? '').toLowerCase().includes(normalizedQuery),
            );
          })
        : sourceEntries;
      if (isSearching && list.length === 0) return null;
      const sourceLabel = t(`library.source.${source}` as const);
      const isSourceOpen = isSearching || Boolean(openSources[source]);
      return (
        <Collapsible
          key={source}
          className="mb-1.5 rounded border border-border/50 px-2 py-1"
          open={isSourceOpen}
          onOpenChange={open => setOpenSources(prev => ({ ...prev, [source]: open }))}
        >
          <CollapsibleTrigger
            type="button"
            className="flex w-full cursor-pointer select-none items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
            aria-label={`${title} libraries`}
          >
            {sourceLabel} ({list.length})
          </CollapsibleTrigger>
          <CollapsibleContent>
            <section className="mt-1" aria-label={`${title} libraries`}>
            {!list.length && <div className="empty">{source === 'team' ? t('library.noTeam') : source === 'user' ? t('library.noUser') : ''}</div>}
            {list.map(e => {
              const m = e.library.manifest, agent = e.authoredBy === 'agent';
              const uniqueParts = dedupeLibraryParts(m.parts);
              const visibleParts = isSearching
                ? uniqueParts.filter(p =>
                    m.name.toLowerCase().includes(normalizedQuery) ||
                    p.name.toLowerCase().includes(normalizedQuery) ||
                    p.id.toLowerCase().includes(normalizedQuery) ||
                    (p.description ?? '').toLowerCase().includes(normalizedQuery),
                  )
                : uniqueParts;
              return <div key={m.id} className="library" aria-label={`Library ${m.id}`}>
                <div className={ROW}><b>{m.name}</b><span className="muted small">{m.libraryVersion}</span></div>
                <div className="muted small" aria-label={`Licence of ${m.id}`}>{e.license ?? UNLICENSED} · {t('library.estimates', { count: e.estimates })}</div>
                {agent && <div className={ROW + ' small'}><span className={e.confirmed ? 'muted' : 'warn'}>{e.confirmed ? t('library.agentConfirmed') : t('library.agentUnconfirmed')}</span>
                  {!e.confirmed && <Button variant="ghost" aria-label={`Confirm ${m.id}`} onClick={() => { onCommit(confirmDocLibrary(doc, m.id)); refresh(); }}>{t('library.confirm')}</Button>}</div>}
                {visibleParts.map(p => {
                  const variantKey = `${m.id}/${p.id}`;
                  const selectedVariant = p.variants?.find(v => v.id === variant[variantKey])?.id ?? p.variants?.[0]?.id;
                  return <div key={p.id} className={ROW} aria-label={`Part ${p.id}`}>
                    <span title={p.description ?? ''}>{p.name}</span>
                    {!!p.variants?.length && <NativeSelect className={CONTROL} aria-label={`Variant of ${p.id}`} value={selectedVariant} onChange={ev => setVariant(v => ({ ...v, [variantKey]: ev.target.value }))}>
                      {p.variants.map(v => <option key={v.id} value={v.id}>{v.name ?? v.id}</option>)}</NativeSelect>}
                    <Button variant="ghost" aria-label={`Insert ${p.id}`} data-tip={t('library.insert')} data-tip-desc={t('library.insertDesc')} onClick={() => insert(e, p.id, selectedVariant, false)}>{t('library.insert')}</Button>
                    <Button variant="ghost" aria-label={`Place ${p.id}`} data-tip={t('library.place')} data-tip-desc={t('library.placeDesc')} onClick={() => insert(e, p.id, selectedVariant, true)}>{t('library.place')}</Button>
                  </div>;
                })}
                {source === 'user' && <Button variant="ghost" aria-label={`Share ${m.id}`} disabled={busy === m.id} onClick={() => void share(m.id)}>{t('library.shareTeam')}</Button>}
              </div>;
            })}
            </section>
          </CollapsibleContent>
        </Collapsible>
      );
    })}

    <Collapsible className="mb-1.5 rounded border border-border/50 px-2 py-1" defaultOpen={false}>
      <CollapsibleTrigger
        type="button"
        className="flex w-full cursor-pointer select-none items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {t('library.section.extensions')}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1.5">
        <PluginNodeCatalogSection />
      </CollapsibleContent>
    </Collapsible>

    <Collapsible className="mb-1.5 rounded border border-border/50 px-2 py-1" defaultOpen={false}>
      <CollapsibleTrigger
        type="button"
        className="flex w-full cursor-pointer select-none items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
      >
        {t('library.section.suppliers')}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1.5">
        <SupplierCatalogBrowser onInsertAtMateConnector={handleInsertSupplierPart} />
      </CollapsibleContent>
    </Collapsible>

    <Button variant="ghost" asChild><label className="file-button">{t('library.addFile')}<input type="file" accept="application/json,.json" aria-label="Library file" hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
  </aside>;
}
