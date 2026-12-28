// CG6 S2/S3 (DA-5): the Project & versions card — the project open (a folder on disk, or one kept in this browser), its
// documents, the open document's versions (make, restore, compare with the working document) and branches (make,
// switch, merge with the conflicts answered one by one). Compare lists what changed (versions/compare.ts) and asks the
// App to show the geometry's difference in the viewport (the proposal overlay, G12).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { Evaluate } from '@barocss/cad-model/chat';
import { changesOf, type DocChanges } from '@barocss/cad-model/versions';
import { headOf, isLinearSavedSequence, readVersion, snapshotKeyOf, versionsOf } from '@barocss/cad-model/versions';
import type { Conflict, Resolutions, Side } from '@barocss/cad-model/versions';
import { canKeepInBrowser, canPickFolder, suggestCopyProjectName, validateProjectName } from './access';
import type { ProjectActions } from './useProject';
import { resolveVersionChatStatus } from './versionChatContext';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { currentComparisonVersion, type VersionComparison } from './useWorkingVersionComparison';
import { linkedPath } from './linked';
import { DockSection } from '../layout/DockSection';
import { ROW } from '../ui/panelStyles';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApprovedRequirementChecks, CheckpointApprovalChecks, type AttachApprovalEvidence } from './ApprovedRequirementChecks';
import type { CheckpointReview } from '../files/taskCheckpoint';
import type { CandidateReview } from '../files/taskCandidateReview';
import type { TaskRunDecision } from '../chat/taskRunOffer';
import { CandidateReviewSection } from './CandidateReviewSection';
import { approvedRequirementComparison } from '@barocss/cad-model/versions/approvedRequirements';
import type { PrepareFaceRepair } from './SavedFaceReferenceRepair';
import { MergeConflictChoices } from './MergeConflictChoices';
import { DrawingDimensionComparison } from './DrawingDimensionComparison';
import { InfoTip } from '../ui/InfoTip';
import { cadContractAttrs } from '../ui/cadContract';
import {
  applyManualParameterOverrides,
  buildConflictPreviewDocs,
  resolveMergeBranchDocs,
  type ConflictOverlayMode,
  type ConflictPreviewDocs,
} from './mergeConflictPreview';
import {
  createLocalCloudDemoStore,
  type CloudProjectStore,
  type CloudSharePayload,
  type TeamLibrary,
} from './cloudStore';
import { LiveCollabRoomSection } from '../ui/LiveCollabRoomSection';
import { PlmVaultPanel } from '../ui/PlmVaultPanel';
import { CloudWorkspaceSection } from './CloudWorkspaceSection';
import { LocalVersionSnapshotsCard } from './LocalVersionSnapshotsCard';
import { migrateLocalSnapshotsScope } from './localVersionSnapshots';

const isCloudStore = (store: ProjectActions['view']['store']): store is CloudProjectStore =>
  Boolean(store && store.kind === 'cloud' && 'createShareUrl' in store && 'teamLibraries' in store);

const KIND_I18N = {
  folder: 'versions.kind.folder',
  browser: 'versions.kind.browser',
  memory: 'versions.kind.memory',
  cloud: 'versions.kind.cloud',
} as const;
const when = (at: string) => new Date(at).toLocaleString();
const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
/** One line per change, as a person reads it. */
export function changeLines(c: DocChanges): string[] {
  const out: string[] = [];
  for (const f of c.features) out.push(`${f.kind} ${f.feature} ${f.id}${f.fields?.length ? `: ${f.fields.map(x => x.path).join(', ')}` : ''}`);
  for (const p of c.parameters) out.push(`parameter ${p.name} ${p.kind}${p.kind === 'edited' ? ` ${String(p.from)} → ${String(p.to)}` : ''}`);
  for (const p of c.configurations) out.push(`configuration ${p.name} ${p.kind}`);
  for (const m of c.mates) out.push(`mate ${m.id} ${m.kind}`);
  for (const i of c.instances) out.push(`placed part ${i.id} ${i.kind}${i.fields?.length ? `: ${i.fields.map(x => x.path).join(', ')}` : ''}`);
  for (const f of c.fields) out.push(`${f} changed`);
  return out;
}

export function VersionsPanel({ project, doc, fileName, onMakeVersion, onOpen, onCompare, comparing, onInsert, projectOpenFocus, evaluate, checkpointReview, candidate, onCollapse, onAttachApprovalEvidence, onPrepareFaceRepair, onExportReleaseBundle, onNotice }: {
  project: ProjectActions; doc: StudioDoc; fileName?: string;
  onMakeVersion(name?: string): Promise<boolean>;
  /** A document to work on: restored, switched to or merged. */
  onOpen(next: StudioDoc): void;
  /** Compare a saved version with the working document or another version, or stop (null). */
  onCompare(base: VersionComparison | null): void;
  comparing: VersionComparison | null;
  /** A document of the project placed in this one, linked by its path. */
  onInsert(path: string): void;
  projectOpenFocus?: {
    remember(event: React.PointerEvent<HTMLButtonElement>): void;
    take(event: React.MouseEvent<HTMLButtonElement>): HTMLElement | null;
  };
  evaluate: Evaluate;
  checkpointReview?: CheckpointReview | null;
  candidate?: { review: CandidateReview; shown: boolean; available: boolean; toggle(): void; decide?(decision: TaskRunDecision): Promise<void> };
  onCollapse?(): void;
  onAttachApprovalEvidence?: AttachApprovalEvidence;
  onPrepareFaceRepair?: PrepareFaceRepair;
  /** One-click Release Evidence Pack export (.zip with BCAD, STEP, 2D SVG/PDF, BOM CSV & SHA-256 certificate). */
  onExportReleaseBundle?: (context?: { branch?: string; versionId?: string; versionName?: string; baselineDoc?: StudioDoc }) => Promise<void> | void;
  onNotice?: (notice: { title: string; hint: string; detail: string; autoDismissMs?: number }) => void;
}) {
  const t = useStudioT();
  const { view } = project, log = view.log;
  const normalizedFileName = fileName?.trim() || '';
  const defaultProjectName = t('versions.defaultProjectName');
  const snapshotScopeKey = normalizedFileName || 'local-session';
  const prevSnapshotScopeRef = useRef(snapshotScopeKey);
  const prevFileNameRef = useRef(normalizedFileName || defaultProjectName);
  // Migrate local snapshots synchronously before LocalVersionSnapshotsCard reads the new scopeKey
  // so renaming a document never drops local snapshots 1 -> 0 (#1861).
  if (prevSnapshotScopeRef.current !== snapshotScopeKey) {
    migrateLocalSnapshotsScope(prevSnapshotScopeRef.current, snapshotScopeKey);
    prevSnapshotScopeRef.current = snapshotScopeKey;
  }
  const [browserName, setBrowserName] = useState(() => normalizedFileName || defaultProjectName);
  useEffect(() => {
    const nextDefault = normalizedFileName || defaultProjectName;
    const prevDefault = prevFileNameRef.current;
    if (nextDefault !== prevDefault) {
      prevFileNameRef.current = nextDefault;
      setBrowserName(cur => (!cur.trim() || cur.trim() === prevDefault || cur.trim() === 'My project' || cur.trim() === defaultProjectName ? nextDefault : cur));
    }
  }, [normalizedFileName, defaultProjectName]);
  const [confirmDeleteBrowser, setConfirmDeleteBrowser] = useState<string | null>(null);
  const [browserLifecycleAction, setBrowserLifecycleAction] = useState<{
    readonly mode: 'copy' | 'rename';
    readonly source: string;
    readonly value: string;
    readonly error: string | null;
    readonly busy: boolean;
  } | null>(null);
  const [browserLifecycleNotice, setBrowserLifecycleNotice] = useState<string | null>(null);
  const [cloudFormOpen, setCloudFormOpen] = useState(false);
  const [cloudBaseUrl, setCloudBaseUrl] = useState('http://127.0.0.1:52022/api/v1');
  const [cloudProjectId, setCloudProjectId] = useState('hardware-team-demo');
  const [cloudToken, setCloudToken] = useState('');
  const [cloudShare, setCloudShare] = useState<CloudSharePayload | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<string | null>(null);
  const [teamLibs, setTeamLibs] = useState<TeamLibrary[] | null>(null);
  const [versionName, setVersionName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [mergeFrom, setMergeFrom] = useState('');
  const list = useMemo(() => log ? versionsOf(log) : [], [log]);
  const head = log ? headOf(log).id : null;
  const version = currentComparisonVersion(view, comparing, list);
  const selected = version ? comparing : null;
  const target = selected?.target;
  const targetVersion = target ? list.find(item => item.id === target.id && item.snapshot === target.snapshot) : undefined;
  const comparedFrom = selected?.doc;
  const comparedTo = target ? (targetVersion ? target.doc : null) : doc;
  const compared = useMemo(() => comparedFrom && comparedTo ? changesOf(comparedFrom, comparedTo) : null, [comparedFrom, comparedTo]);
  const approval = useMemo(() => comparedFrom && comparedTo ? approvedRequirementComparison(comparedFrom, comparedTo) : null, [comparedFrom, comparedTo]);
  const { store, part: projectDocument } = view;
  const savedPair = useMemo(() => {
    if (!store || !projectDocument || !log || !version || !targetVersion || !approval?.nested) return;
    if ([version, targetVersion].some(pin => log.versions.some(item => item.name === pin.id && item.id !== pin.id))) return;
    if (snapshotKeyOf(approval.before) !== version.snapshot || snapshotKeyOf(approval.after) !== targetVersion.snapshot) return;
    return { store, document: projectDocument, from: version, to: targetVersion };
  }, [store, projectDocument, log, version, targetVersion, approval]);
  const followUp = useMemo(() => {
    if (!log || !savedPair) return;
    const { from, to } = savedPair;
    // The current branch is listed newest first. Only the next saved child can qualify.
    const successor = list[list.indexOf(to) - 1];
    if (!successor || !isLinearSavedSequence(log, from, to, successor)) return;
    if (log.versions.some(item => item.name === successor.id && item.id !== successor.id)) return;
    return { log, version: successor, newer: list.slice(0, list.indexOf(successor)) };
  }, [log, list, savedPair]);
  const others = log ? log.branches.filter(b => b.name !== log.current) : [];
  const linkedCount = useMemo(() => new Set((doc.instances ?? []).flatMap(i => linkedPath(i.part?.source) !== null ? [i.part!.id] : [])).size, [doc.instances]);
  const mergeSource = others.find(branch => branch.name === mergeFrom)?.name ?? others[0]?.name ?? '';
  const sourceHead = others.find(branch => branch.name === mergeSource)?.head;
  // Answers belong to these exact working/source revisions, not a reusable
  // conflict key such as bodies:b1 on a different branch or document.
  const mergeOwner = useMemo(() => ({}), [store, projectDocument, doc, log?.current, head, mergeSource, sourceHead]);
  const mergeBranchDocs = useMemo(() => resolveMergeBranchDocs(log, mergeSource), [log, mergeSource]);
  const [mergeState, setMergeState] = useState<{
    owner: object;
    conflicts: Conflict[] | null;
    answers: Record<string, Side>;
    preview: ConflictPreviewDocs | null;
    showDims: boolean;
    manualValues: Record<string, string>;
    manualError: string | null;
  }>({ owner: mergeOwner, conflicts: null, answers: {}, preview: null, showDims: false, manualValues: {}, manualError: null });
  const owned = mergeState.owner === mergeOwner;
  if (!owned) {
    setMergeState({ owner: mergeOwner, conflicts: null, answers: {}, preview: null, showDims: false, manualValues: {}, manualError: null });
  }
  const conflicts = owned ? mergeState.conflicts : null;
  const answers = owned ? mergeState.answers : {};
  const conflictPreview = owned ? mergeState.preview : null;
  const showMergeDims = owned ? mergeState.showDims : false;
  const manualValues = owned ? mergeState.manualValues : {};
  const manualError = owned ? mergeState.manualError : null;

  const setConflictOverlay = (conflict: Conflict, mode: ConflictOverlayMode) => {
    if (!owned || !conflicts || !mergeBranchDocs || !view.store || !view.part) return;
    if (mode === 'none') {
      setMergeState({ owner: mergeOwner, conflicts, answers, preview: null, showDims: showMergeDims, manualValues, manualError });
      if (comparing?.conflictPreview) onCompare(null);
      return;
    }
    const nextPreview = buildConflictPreviewDocs(
      mergeBranchDocs,
      conflicts,
      conflict,
      mode,
      answers,
      { ours: log?.current, theirs: mergeSource },
    );
    setMergeState({ owner: mergeOwner, conflicts, answers, preview: nextPreview, showDims: showMergeDims, manualValues, manualError });
    onCompare({
      id: mergeBranchDocs.oursHead,
      doc: nextPreview.beforeDoc,
      store: view.store,
      path: view.part,
      snapshot: log?.versions.find(v => v.id === mergeBranchDocs.oursHead)?.snapshot ?? '',
      conflictPreview: nextPreview,
    });
  };

  const merge = async (resolve?: Resolutions) => {
    if (resolve && !owned) return;
    const r = await project.merge(mergeSource, doc, resolve);
    if (!r) return;
    if ('conflicts' in r) {
      setMergeState(previous => previous.owner === mergeOwner
        ? { owner: mergeOwner, conflicts: r.conflicts, answers: {}, preview: null, showDims: false, manualValues: {}, manualError: null }
        : previous);
      return;
    }
    let nextDoc = r.doc;
    if (resolve && conflicts && Object.values(manualValues).some(v => v.trim() !== '')) {
      const manual = applyManualParameterOverrides(r.doc, manualValues, conflicts);
      if ('error' in manual) {
        setMergeState({ owner: mergeOwner, conflicts, answers, preview: conflictPreview, showDims: showMergeDims, manualValues, manualError: manual.error });
        return;
      }
      nextDoc = manual.doc;
    }
    if (comparing?.conflictPreview) onCompare(null);
    setMergeState({ owner: mergeOwner, conflicts: null, answers: {}, preview: null, showDims: false, manualValues: {}, manualError: null });
    onOpen(nextDoc);
  };

  const cloudStore = isCloudStore(view.store) ? view.store : null;
  const knownBrowserProjects = useMemo(() => {
    const names = new Set(project.browserProjects ?? []);
    if (view.store?.kind === 'browser') names.add(view.store.name);
    return [...names];
  }, [project.browserProjects, view.store]);

  const startBrowserLifecycle = (mode: 'copy' | 'rename', source: string) => {
    setConfirmDeleteBrowser(null);
    setBrowserLifecycleNotice(null);
    const initialValue = mode === 'copy'
      ? suggestCopyProjectName(source, knownBrowserProjects)
      : source;
    setBrowserLifecycleAction({ mode, source, value: initialValue, error: null, busy: false });
  };

  const submitBrowserLifecycle = async () => {
    if (!browserLifecycleAction || browserLifecycleAction.busy) return;
    const { mode, source, value } = browserLifecycleAction;
    const check = validateProjectName(
      value,
      knownBrowserProjects,
      mode === 'rename' ? { allowSameAs: source } : undefined,
    );
    if (!check.ok) {
      setBrowserLifecycleAction(prev => (prev ? { ...prev, error: check.error } : null));
      return;
    }
    setBrowserLifecycleAction(prev => (prev ? { ...prev, busy: true, error: null } : null));
    const res = mode === 'copy'
      ? await project.duplicateBrowserProject?.(source, check.name)
      : await project.renameBrowserProject?.(source, check.name);
    if (!res) {
      setBrowserLifecycleAction(null);
      return;
    }
    if (!res.ok) {
      setBrowserLifecycleAction(prev => (prev ? { ...prev, busy: false, error: res.error } : null));
      return;
    }
    setBrowserLifecycleAction(null);
    setBrowserLifecycleNotice(
      mode === 'copy'
        ? t('versions.lifecycle.copiedNotice', { name: res.name, source })
        : t('versions.lifecycle.renamedNotice', { source, name: res.name }),
    );
  };

  const renderBrowserLifecycleForm = (source: string) => {
    if (!browserLifecycleAction || browserLifecycleAction.source !== source) return null;
    const isCopy = browserLifecycleAction.mode === 'copy';
    return (
      <form
        className="mt-1 space-y-1.5 rounded-md border border-[var(--line)] bg-[var(--panel)] p-2 text-[11px]"
        aria-label={isCopy ? t('versions.lifecycle.copyTitle', { name: source }) : t('versions.lifecycle.renameTitle', { name: source })}
        data-project-lifecycle-form={browserLifecycleAction.mode}
        onSubmit={e => {
          e.preventDefault();
          void submitBrowserLifecycle();
        }}
      >
        <div className="flex items-center justify-between gap-1 font-medium break-keep">
          <span>{isCopy ? t('versions.lifecycle.copyTitle', { name: source }) : t('versions.lifecycle.renameTitle', { name: source })}</span>
        </div>
        <div className="text-[10px] text-muted-foreground break-keep">
          {isCopy
            ? t('versions.lifecycle.copyDesc')
            : t('versions.lifecycle.renameDesc')}
        </div>
        <TextInput
          aria-label={isCopy ? t('versions.lifecycle.copyNameAria') : t('versions.lifecycle.newNameAria')}
          data-project-lifecycle-input
          value={browserLifecycleAction.value}
          onChange={e => {
            const nextVal = e.target.value;
            setBrowserLifecycleAction(prev => (prev ? { ...prev, value: nextVal, error: null } : null));
          }}
          onKeyDown={stop}
          disabled={browserLifecycleAction.busy}
          autoFocus
        />
        {browserLifecycleAction.error && (
          <div
            className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[10.5px] text-destructive break-keep"
            role="alert"
            data-project-lifecycle-error
          >
            {browserLifecycleAction.error}
          </div>
        )}
        <div className="flex flex-wrap gap-1">
          <Button
            type="submit"
            variant="default"
            size="xs"
            data-project-lifecycle-submit
            disabled={browserLifecycleAction.busy}
          >
            {isCopy ? t('versions.lifecycle.copyBtn') : t('versions.lifecycle.renameBtn')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setBrowserLifecycleAction(null)}
            disabled={browserLifecycleAction.busy}
          >
            {t('versions.lifecycle.cancelBtn')}
          </Button>
        </div>
      </form>
    );
  };

  const checkpoint = checkpointReview ? <CheckpointApprovalChecks review={checkpointReview} /> : null;
  const candidateSection = candidate ? <CandidateReviewSection key={candidate.review.attemptId + ':' + candidate.review.candidateDigest} {...candidate} /> : null;
  if (!view.store) return <aside className="card props" aria-label={t('verPanel.asideAria')}><DockSection id="versions" title={t('versions.panelTitle')} summary={t('versions.noProjectSummary')} onCollapse={onCollapse} expandOn={candidate?.review.localRun ?? checkpointReview?.localRun}>
    {candidateSection}
    {checkpoint}
    <LocalVersionSnapshotsCard
      doc={doc}
      scopeKey={snapshotScopeKey}
      onOpen={onOpen}
      onSaved={(snap, totalCount) => onNotice?.({
        title: t('versions.snapshotSavedTitle', { name: snap.name }),
        hint: t('versions.snapshotSavedHint', { count: totalCount }),
        detail: '',
        autoDismissMs: 4000,
      })}
    />
    <div className="empty cad-scope-row" role="status" {...cadContractAttrs({ status: 'empty' })}>
      <span>{t('versions.openFolderHint')}</span>
      <InfoTip title={t('versions.projectFolderTipTitle')} desc={t('versions.projectFolderTipDesc')} auditId="versions-project-help" />
    </div>
    <div className="flex flex-wrap gap-1 py-1">
      {canPickFolder() && <Button variant="default" aria-label={t('verPanel.openFolderAria')} onClick={() => void project.openFolder()}>{t('versions.openFolderBtn')}</Button>}
      {canPickFolder() && project.recent && <Button variant="ghost" aria-label={t('verPanel.reopenAria', { name: project.recent })} onClick={() => void project.reopen()}>{t('versions.reopenBtn', { name: project.recent })}</Button>}
    </div>
    {cloudFormOpen && typeof project.openCloud === 'function' && <form className="mt-1 space-y-1 rounded-md border border-[var(--line)] p-2 text-[11px]" aria-label={t('verPanel.cloudFormAria')} onSubmit={e => {
      e.preventDefault();
      if (cloudBaseUrl.trim() && cloudProjectId.trim()) {
        void project.openCloud({
          baseUrl: cloudBaseUrl.trim(),
          projectId: cloudProjectId.trim(),
          name: cloudProjectId.trim(),
          ...(cloudToken.trim() ? { token: cloudToken.trim() } : {}),
        });
        setCloudFormOpen(false);
      }
    }}>
      <div className="font-medium">{t('verPanel.cloudTitle')}</div>
      <TextInput aria-label={t('verPanel.cloudServerUrlAria')} placeholder="http://127.0.0.1:52022/api/v1" value={cloudBaseUrl} onChange={e => setCloudBaseUrl(e.target.value)} onKeyDown={stop} />
      <TextInput aria-label={t('verPanel.cloudProjectIdAria')} placeholder={t('verPanel.cloudProjectIdPlaceholder')} value={cloudProjectId} onChange={e => setCloudProjectId(e.target.value)} onKeyDown={stop} />
      <TextInput aria-label={t('verPanel.cloudTokenAria')} type="password" placeholder={t('verPanel.cloudTokenPlaceholder')} value={cloudToken} onChange={e => setCloudToken(e.target.value)} onKeyDown={stop} />
      <div className="flex flex-wrap gap-1">
        <Button type="submit" variant="default" size="xs" aria-label={t('verPanel.openCloudAria')}>{t('verPanel.connectBtn')}</Button>
        <Button type="button" variant="ghost" size="xs" aria-label={t('verPanel.localSandboxAria')} onClick={() => {
          void project.openCloud(createLocalCloudDemoStore(cloudProjectId.trim() || 'hardware-team-demo'));
          setCloudFormOpen(false);
        }}>{t('verPanel.localSandboxBtn')}</Button>
        <Button type="button" variant="ghost" size="xs" onClick={() => setCloudFormOpen(false)}>{t('verPanel.cancelBtn')}</Button>
      </div>
    </form>}
    {canKeepInBrowser() && (project.browserProjects?.length ?? 0) > 0 && (
      <div className="mt-1 space-y-1 rounded-md border border-[var(--line)] bg-[var(--panel-2)]/40 p-2" aria-label={t('verPanel.savedProjectsAria')}>
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <span>{t('versions.savedInBrowser')}</span>
          <span>{project.browserProjects.length}</span>
        </div>
        <ul className="m-0 list-none space-y-1.5 pl-0">
          {project.browserProjects.map(name => {
            const isRecent = project.lastBrowserProject === name;
            const confirming = confirmDeleteBrowser === name;
            return (
              <li
                key={name}
                className="space-y-1 rounded-md border border-[var(--line)]/70 bg-[var(--panel)]/45 p-1.5"
                data-browser-project-item={name}
              >
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  className="w-full min-w-0 justify-start truncate"
                  aria-label={t('verPanel.openBrowserProjectAria', { name })}
                  onClick={() => {
                    setConfirmDeleteBrowser(null);
                    setBrowserLifecycleAction(null);
                    void project.openInBrowser(name);
                  }}
                >
                  <span className="truncate">{name}</span>
                  {isRecent && <span className="ml-auto shrink-0 text-[9px] font-semibold uppercase text-[var(--studio-accent-text)]">{t('versions.recentBadge')}</span>}
                </Button>
                <div className="flex items-center justify-between gap-1">
                  {!confirming && (
                    <div className="flex items-center gap-1">
                      {typeof project.duplicateBrowserProject === 'function' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="h-5 px-1.5 text-[10px] text-muted-foreground"
                          aria-label={t('verPanel.copyBrowserProjectAria', { name })}
                          title={t('verPanel.copyTip')}
                          data-project-copy={name}
                          onClick={() => startBrowserLifecycle('copy', name)}
                        >
                          {t('versions.makeCopyBtn')}
                        </Button>
                      )}
                      {typeof project.renameBrowserProject === 'function' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="h-5 px-1.5 text-[10px] text-muted-foreground"
                          aria-label={t('verPanel.renameBrowserProjectAria', { name })}
                          title={t('versions.renameBtn')}
                          data-project-rename={name}
                          onClick={() => startBrowserLifecycle('rename', name)}
                        >
                          {t('versions.renameBtn')}
                        </Button>
                      )}
                    </div>
                  )}
                  {typeof project.deleteBrowserProject === 'function' && (
                    confirming ? (
                      <div className="flex w-full items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          aria-label={t('verPanel.confirmDeleteAria', { name })}
                          onClick={() => {
                            setConfirmDeleteBrowser(null);
                            void project.deleteBrowserProject(name);
                          }}
                        >
                          {t('verPanel.deleteBtn')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-label={t('verPanel.cancelDeleteAria', { name })}
                          onClick={() => setConfirmDeleteBrowser(null)}
                        >
                          {t('verPanel.cancelBtn')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-5 px-1.5 text-[10px] text-muted-foreground"
                        aria-label={t('verPanel.deleteBrowserProjectAria', { name })}
                        onClick={() => {
                          setBrowserLifecycleAction(null);
                          setConfirmDeleteBrowser(name);
                        }}
                      >
                        ×
                      </Button>
                    )
                  )}
                </div>
                {renderBrowserLifecycleForm(name)}
              </li>
            );
          })}
        </ul>
        {browserLifecycleNotice && (
          <div className="break-keep text-[10px] text-[var(--ok,var(--accent))]" role="status" data-project-lifecycle-notice>
            {browserLifecycleNotice}
          </div>
        )}
      </div>
    )}
    {canKeepInBrowser() && <form className={ROW} onSubmit={e => { e.preventDefault(); if (browserName.trim()) void project.openInBrowser(browserName.trim()); }}>
      <TextInput aria-label={t('versions.browserProjectNameAria')} placeholder={t('versions.browserProjectNamePlaceholder')} value={browserName} onChange={e => setBrowserName(e.target.value)} onKeyDown={stop} />
      <Button type="submit" variant="ghost" aria-label={t('versions.keepInBrowserBtn')}>{t('versions.keepInBrowserBtn')}</Button>
    </form>}
    <CloudWorkspaceSection doc={doc} onOpen={onOpen} suggestedName={fileName} />
  </DockSection></aside>;

  const activeVersionMeta = head ? list.find(v => v.id === head) : undefined;

  return <aside className="card props" aria-label={t('verPanel.asideAria')}><DockSection id="versions" title={t('versions.panelTitle')} summary={log ? log.current : view.store.name} onCollapse={onCollapse} expandOn={candidate?.review.localRun ?? checkpointReview?.localRun}>
    {candidateSection}
    {checkpoint}
    <div className={ROW} aria-label={t('verPanel.projectAria')}>
      <span title={view.store.name}><b>{view.store.name}</b> <span className="text-muted-foreground">· {t(KIND_I18N[view.store.kind])}</span></span>
      <div className="flex items-center gap-1">
        {view.store.kind === 'browser' && typeof project.duplicateBrowserProject === 'function' && (
          <Button
            variant="ghost"
            size="xs"
            aria-label={t('verPanel.copyOpenAria', { name: view.store.name })}
            data-open-project-copy
            onClick={() => startBrowserLifecycle('copy', view.store!.name)}
          >
            {t('versions.makeCopyBtn')}
          </Button>
        )}
        {view.store.kind === 'browser' && typeof project.renameBrowserProject === 'function' && (
          <Button
            variant="ghost"
            size="xs"
            aria-label={t('verPanel.renameOpenAria', { name: view.store.name })}
            data-open-project-rename
            onClick={() => startBrowserLifecycle('rename', view.store!.name)}
          >
            {t('versions.renameBtn')}
          </Button>
        )}
        <Button variant="ghost" size="xs" aria-label={t('verPanel.closeProjectAria')} onClick={() => { onCompare(null); setCloudShare(null); setCloudSyncStatus(null); setTeamLibs(null); setBrowserLifecycleAction(null); setBrowserLifecycleNotice(null); project.close(); }}>{t('versions.closeBtn')}</Button>
      </div>
    </div>
    {view.store.kind === 'browser' && renderBrowserLifecycleForm(view.store.name)}
    {view.store.kind === 'browser' && browserLifecycleNotice && (
      <div className="mt-1 text-[10px] text-[var(--ok,var(--accent))]" role="status" data-project-lifecycle-notice>
        {browserLifecycleNotice}
      </div>
    )}
    {cloudStore && <div className="mt-1 space-y-1 rounded-md border border-[var(--line)] bg-[var(--panel-2)]/40 p-1.5 text-[11px]" aria-label={t('verPanel.cloudCollabAria')}>
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="xs" aria-label={t('verPanel.createShareAria')} onClick={async () => {
          try {
            const shared = await cloudStore.createShareUrl({ part: view.part ?? undefined, branch: log?.current, versionId: head ?? undefined, access: 'comment' });
            setCloudShare(shared);
          } catch { setCloudSyncStatus('Could not create share link.'); }
        }}>{t('verPanel.shareUrlBtn')}</Button>
        {log && view.part && <Button variant="ghost" size="xs" aria-label={t('verPanel.syncBranchAria')} onClick={async () => {
          try {
            const res = await cloudStore.syncBranch(view.part!, log);
            setCloudSyncStatus(`Branch ${res.branch}: ${res.status}`);
          } catch (e) { setCloudSyncStatus(e instanceof Error ? e.message : String(e)); }
        }}>{t('verPanel.syncBranchBtn')}</Button>}
        <Button variant="ghost" size="xs" aria-label={t('verPanel.browseLibsAria')} onClick={async () => {
          try { setTeamLibs(await cloudStore.teamLibraries.list()); }
          catch { setTeamLibs([]); }
        }}>{t('verPanel.teamLibsBtn')}</Button>
        <Button variant="ghost" size="xs" aria-label={t('verPanel.publishPartAria')} onClick={async () => {
          try {
            const rawName = (view.part ?? 'studio-part').replace(/\.bcad$/i, '');
            const partId = rawName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'studio-part';
            const pub = await cloudStore.teamLibraries.publishPart('hardware-standard', {
              id: partId,
              name: rawName,
              category: 'Team Published',
              version: head ? `rev-${head.slice(0, 6)}` : '1.0.0',
            }, doc);
            setCloudSyncStatus(`Published ${pub.part.name} (${pub.sha256.slice(0, 8)})`);
            setTeamLibs(await cloudStore.teamLibraries.list());
          } catch (e) { setCloudSyncStatus(e instanceof Error ? e.message : String(e)); }
        }}>{t('verPanel.publishPartBtn')}</Button>
      </div>
      {cloudShare && <div className="rounded border border-[var(--line)] bg-[var(--panel)] px-1.5 py-1 text-[10px]" aria-label={t('verPanel.shareLinkAria')}>
        <div className="text-muted-foreground">{t('verPanel.shareableUrl', { access: cloudShare.access })}</div>
        <div className="truncate font-mono" title={cloudShare.url}>{cloudShare.url}</div>
      </div>}
      {cloudSyncStatus && <div className="text-[10px] text-muted-foreground" role="status" aria-label={t('verPanel.syncStatusAria')}>{cloudSyncStatus}</div>}
      {teamLibs && <div className="space-y-1 pt-0.5" aria-label={t('verPanel.teamLibsAria')}>
        <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t('verPanel.teamLibsHeading', { count: teamLibs.length })}</div>
        {teamLibs.length === 0 && <div className="text-[10px] text-muted-foreground">{t('verPanel.noTeamLibs')}</div>}
        {teamLibs.map(lib => <div key={lib.id} className="space-y-0.5">
          <div className="font-medium">{lib.name}</div>
          {lib.parts.map(part => <div key={part.id} className={ROW}>
            <span className="truncate" title={`${part.category} · v${part.version} · ${part.sha256.slice(0, 10)}`}>{part.name} <span className="text-muted-foreground">v{part.version}</span></span>
            <span className="font-mono text-[9px] text-muted-foreground">{part.sha256.slice(0, 8)}</span>
          </div>)}
        </div>)}
      </div>}
      {/^https?:\/\//i.test(cloudStore.baseUrl) && (
        <>
          <LiveCollabRoomSection
            baseUrl={cloudStore.baseUrl}
            roomId={cloudStore.projectId}
            doc={doc}
            onApplyDoc={onOpen}
          />
          <PlmVaultPanel
            baseUrl={cloudStore.baseUrl}
            doc={doc}
            activePartName={view.part ?? undefined}
            versionLog={log ?? null}
          />
        </>
      )}
    </div>}
    <div className="card-title" style={{ marginTop: 6 }}>{t('versions.documentsHeading')} · {view.parts.length}</div>
    <ul className="m-0 list-none p-0" aria-label={t('verPanel.projectDocsAria')}>{view.parts.map(p => <li key={p.path} className={ROW} data-active={p.path === view.part || undefined}>
      <span className={p.path === view.part ? 'font-semibold' : ''}>{p.path}</span>
      {p.path !== view.part && <Button variant="ghost" size="xs" aria-label={t('verPanel.insertDocAria', { path: p.path })} title={t('versions.insertPartTip')} onClick={() => onInsert(p.path)}>{t('versions.insertBtn')}</Button>}
      {p.path !== view.part && <Button variant="ghost" size="xs" aria-label={t('verPanel.openDocAria', { path: p.path })} onPointerDown={projectOpenFocus?.remember}
        onClick={event => void project.openPart(p.path, projectOpenFocus?.take(event))}>{t('versions.openBtn')}</Button>}
    </li>)}</ul>
    {linkedCount > 0 && <div className={ROW}><span className="text-muted-foreground">{t(linkedCount === 1 ? 'verPanel.linkedPartsOne' : 'verPanel.linkedPartsOther', { count: linkedCount })}</span>
      <Button variant="ghost" size="xs" aria-label={t('verPanel.checkLinkedAria')} onClick={() => void project.checkLinked(doc)}>{t('verPanel.checkBtn')}</Button></div>}
    {view.offered && <div className="mt-1 rounded-md border px-2 py-1.5 text-[11px]" role="status" aria-label={t('versions.recoveryAria')}>
      {t('versions.recoveryBanner', { part: view.part ?? '' })}{' '}
      <Button variant="ghost" size="xs" aria-label={t('versions.recoveryRestoreAria')} onClick={async () => { const d = await project.settleOffered(true); if (d) onOpen(d); }}>{t('versions.recoveryRestore')}</Button>
      <Button variant="ghost" size="xs" aria-label={t('versions.recoveryDiscardAria')} onClick={() => void project.settleOffered(false)}>{t('versions.recoveryDiscard')}</Button>
    </div>}

    <div className="card-title" style={{ marginTop: 8 }}>{t('versions.versionsHeading')}{log ? ` · ${log.current}` : ''}</div>
    <form className={ROW} onSubmit={async e => { e.preventDefault(); if (await onMakeVersion(versionName.trim() || undefined)) setVersionName(''); }}>
      <TextInput aria-label={t('verPanel.versionNameAria')} placeholder={t('versions.versionNamePlaceholder')} value={versionName} onChange={e => setVersionName(e.target.value)} onKeyDown={stop} />
      <Button type="submit" variant="default" aria-label={t('verPanel.makeVersionAria')}>{t('versions.makeVersionBtn')}</Button>
    </form>
    {list.length > 0 && (
      <div
        className="mt-1 flex items-center justify-between gap-1.5 rounded border border-border/60 bg-muted/20 px-2 py-1 text-[11px]"
        data-version-chat-restore-mode={view.chatRestoreMode ?? 'restore'}
      >
        <span className="truncate text-muted-foreground">{t('versionChat.modeLabel')}</span>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="xs"
            variant={(view.chatRestoreMode ?? 'restore') === 'restore' ? 'secondary' : 'outline'}
            className={(view.chatRestoreMode ?? 'restore') === 'restore' ? 'border border-primary/60 text-[var(--studio-accent-text)]' : ''}
            data-version-chat-mode-btn="restore"
            aria-pressed={(view.chatRestoreMode ?? 'restore') === 'restore'}
            onClick={() => project.setChatRestoreMode('restore')}
          >
            {t('versionChat.modeRestore')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={view.chatRestoreMode === 'branch' ? 'secondary' : 'outline'}
            className={view.chatRestoreMode === 'branch' ? 'border border-primary/60 text-[var(--studio-accent-text)]' : ''}
            data-version-chat-mode-btn="branch"
            aria-pressed={view.chatRestoreMode === 'branch'}
            onClick={() => project.setChatRestoreMode('branch')}
          >
            {t('versionChat.modeBranch')}
          </Button>
        </div>
      </div>
    )}
    {!log && <div className="cad-scope-row py-0.5 text-[11px] text-muted-foreground" role="status" {...cadContractAttrs({ status: 'empty' })}><span>{t('versions.noVersionsYet')}</span><InfoTip title={t('versions.makeVersionBtn')} desc={t('versions.makeVersionDesc')} auditId="versions-empty-help" /></div>}
    <ul className="m-0 list-none p-0" aria-label={t('verPanel.versionsAria')}>{list.map(v => {
      const chatStatus = resolveVersionChatStatus(v.id, view.chatContexts);
      const chatEntry = view.chatContexts?.[v.id];
      const chatStatusText =
        chatStatus === 'saved'
          ? t('versionChat.statusSaved', { count: Math.max(1, chatEntry?.turnCount ?? 1) })
          : chatStatus === 'empty'
            ? t('versionChat.statusEmpty')
            : chatStatus === 'save-failed'
              ? t('versionChat.statusFailed')
              : t('versionChat.statusLegacy');
      return <li key={v.id} className="flex flex-col gap-1 border-b border-[var(--line)]/50 py-1.5 last:border-b-0" aria-label={t('verPanel.versionItemAria', { label: v.name ?? v.id })}>
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <span className="min-w-0 break-words font-medium" title={`${v.id} · ${when(v.at)}${v.note ? ` · ${v.note}` : ''}`}>{v.name ?? <span className="text-muted-foreground">{v.parents.length > 1 ? v.note ?? 'merge' : when(v.at)}</span>}{v.name && v.parents.length > 1 && <span className="text-muted-foreground"> · merge</span>}</span>
        <div className="flex shrink-0 items-center gap-1">
          <span
            data-version-chat-status={chatStatus}
            className={
              'rounded border px-1.5 text-[10px] leading-4 ' +
              (chatStatus === 'save-failed'
                ? 'border-amber-600/50 dark:border-amber-400/60 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-border/70 bg-muted/30 text-muted-foreground')
            }
          >
            {chatStatusText}
          </span>
          {v.id === head && <span className="shrink-0 rounded-full border border-primary px-1.5 text-[10px] leading-4 text-[var(--studio-accent-text)]">{t('versions.latestBadge')}</span>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="xs" aria-label={t('verPanel.compareItemAria', { label: v.name ?? v.id })} onClick={() => {
          if (selected?.id === v.id) { onCompare(null); return; }
          if (!log || !view.store || !view.part) return;
          try { onCompare({ id: v.id, doc: readVersion(log, v.id), store: view.store, path: view.part, snapshot: v.snapshot }); }
          catch { onCompare(null); }
        }}>{selected?.id === v.id ? t('versions.hideBtn') : t('versions.compareBtn')}</Button>
        <Button variant="ghost" size="xs" aria-label={t('verPanel.restoreItemAria', { label: v.name ?? v.id })} onClick={async () => { const d = await project.restore(v.id); if (d) onOpen(d); }}>{t('versions.restoreBtn')}</Button>
        <Button variant="ghost" size="xs" aria-label={t('verPanel.branchChatItemAria', { label: v.name ?? v.id })} data-version-restore-branch={v.id} onClick={async () => { const d = await project.restore(v.id, 'branch'); if (d) onOpen(d); }}>{t('versionChat.branchRestoreBtn')}</Button>
      </div>
    </li>;
    })}</ul>
    {selected && (list.length > 1 || target) && <label className={ROW}>{t('verPanel.compareToLabel')}
      <Select
        value={target?.id ?? '__working__'}
        onValueChange={val => {
          const id = val === '__working__' ? '' : val;
          if (!id) { onCompare({ ...selected, target: undefined }); return; }
          const next = list.find(item => item.id === id && item.id !== selected.id);
          if (!log || !next) return;
          try { onCompare({ ...selected, target: { id, snapshot: next.snapshot, doc: readVersion(log, id) } }); }
          catch { onCompare(null); }
        }}
      >
        <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('verPanel.compareToAria')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__working__">{t('verPanel.workingDocOption')}</SelectItem>
          {list.filter(item => item.id !== selected.id).map(item => <SelectItem key={item.id} value={item.id}>{item.name ?? item.id}</SelectItem>)}
          {target && !targetVersion && <SelectItem value={target.id} disabled>{t('verPanel.versionUnavailableOption')}</SelectItem>}
        </SelectContent>
      </Select>
    </label>}
    {compared && <div className="mt-1 text-[11px]" role="status" aria-label={t('verPanel.comparedChangesAria')}>
      <div className="text-muted-foreground">{targetVersion ? t('verPanel.savedVersionsDiff', { from: version?.name ?? version?.id ?? '', to: targetVersion.name ?? targetVersion.id })
        : t('verPanel.workingDocDiff')}{compared.same ? t('verPanel.sameSuffix') : ''}</div>
      <ul className="m-0 list-disc pl-4">{changeLines(compared).map((l, k) => <li key={k}>{l}</li>)}</ul>
      {!target && comparedFrom && comparedTo && <DrawingDimensionComparison before={comparedFrom} after={comparedTo} />}
    </div>}
    {approval && <ApprovedRequirementChecks key={`${version?.id}:${targetVersion?.id ?? 'working'}:${approval.proposal}:${approval.revisions.before}:${approval.revisions.after}`}
      comparison={approval} evaluate={evaluate} historical={!!targetVersion} followUp={followUp} savedPair={savedPair} onAttach={onAttachApprovalEvidence}
      faceRepair={onPrepareFaceRepair ? { doc, prepare: onPrepareFaceRepair } : undefined} />}

    {log && <>
      <div className="card-title" style={{ marginTop: 8 }}>{t('versions.branchesHeading')} · {log.branches.length}</div>
      <label className={ROW}><span>{t('versions.workingOnLabel')}</span>
        <Select value={log.current} onValueChange={async val => { const d = await project.switchBranch(val, doc); if (d) onOpen(d); }}>
          <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('verPanel.branchAria')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {log.branches.map(b => <SelectItem key={b.name} value={b.name}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select></label>
      <form className={ROW} onSubmit={async e => { e.preventDefault(); if (branchName.trim() && await project.makeBranch(branchName.trim())) setBranchName(''); }}>
        <TextInput aria-label={t('verPanel.branchNameAria')} placeholder={t('versions.branchNamePlaceholder')} value={branchName} onChange={e => setBranchName(e.target.value)} onKeyDown={stop} />
        <Button type="submit" variant="ghost" aria-label={t('verPanel.makeBranchAria')} disabled={!branchName.trim()}>{t('versions.branchBtn')}</Button>
      </form>
      {!!others.length && <div className={ROW}>
        <Select value={mergeSource} onValueChange={val => setMergeFrom(val)}>
          <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('verPanel.mergeFromAria')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {others.map(b => <SelectItem key={b.name} value={b.name}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="ghost" aria-label={t('verPanel.mergeAria')} onClick={() => void merge()}>{t('versions.mergeIntoBtn', { target: log.current })}</Button>
      </div>}
      {conflicts && <div className="mt-1 space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-[11px]" role="alert" aria-label={t('verPanel.conflictsAria')}>
        <div className="flex items-center justify-between gap-1">
          <div className="warn font-medium">{t(conflicts.length === 1 ? 'verPanel.conflictsOne' : 'verPanel.conflictsOther', { count: conflicts.length })}</div>
          {mergeBranchDocs && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('verPanel.toggleMergeDimsAria')}
              aria-pressed={showMergeDims}
              onClick={() => setMergeState({ owner: mergeOwner, conflicts, answers, preview: conflictPreview, showDims: !showMergeDims, manualValues, manualError })}
            >{showMergeDims ? t('verPanel.hide2dDiffs') : t('verPanel.show2dDiffs')}</Button>
          )}
        </div>
        {conflictPreview && <div className="flex items-center justify-between gap-1 rounded border border-primary/40 bg-primary/10 px-1.5 py-1 text-[10px]" role="status" aria-label={t('verPanel.activeConflictOverlayAria')}>
          <span className="truncate font-medium">{conflictPreview.label}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('verPanel.hideConflictOverlayAria')}
            onClick={() => {
              setMergeState({ owner: mergeOwner, conflicts, answers, preview: null, showDims: showMergeDims, manualValues, manualError });
              if (comparing?.conflictPreview) onCompare(null);
            }}
          >{t('verPanel.hide3dBtn')}</Button>
        </div>}
        {conflicts.map(c => <MergeConflictChoices
          key={c.where}
          conflict={c}
          ours={log.current}
          theirs={mergeSource}
          answer={answers[c.where]}
          previewMode={conflictPreview?.where === c.where ? conflictPreview.mode : 'none'}
          onPreviewMode={mergeBranchDocs ? mode => setConflictOverlay(c, mode) : undefined}
          manualValue={manualValues[c.where]}
          onManualValue={c.where.startsWith('parameter:') ? value => setMergeState(prev => prev.owner === mergeOwner ? {
            ...prev,
            answers: value.trim() && !prev.answers[c.where] ? { ...prev.answers, [c.where]: 'ours' } : prev.answers,
            manualValues: { ...prev.manualValues, [c.where]: value },
            manualError: null,
          } : prev) : undefined}
          onAnswer={side => setMergeState(prev => prev.owner === mergeOwner ? {
            ...prev,
            answers: { ...prev.answers, [c.where]: side },
            manualError: null,
          } : prev)}
        />)}
        {manualError && <div className="text-[10px] text-red-500" role="alert">{manualError}</div>}
        {showMergeDims && mergeBranchDocs && (
          <div className="rounded border border-[var(--line)] bg-[var(--panel)] p-1.5" aria-label={t('verPanel.mergeDimsAria')}>
            <DrawingDimensionComparison before={mergeBranchDocs.oursDoc} after={mergeBranchDocs.theirsDoc} />
          </div>
        )}
        <Button variant="default" aria-label={t('verPanel.mergeWithAnswersAria')} disabled={conflicts.some(c => !answers[c.where])} onClick={() => void merge({ ...answers })}>{t('verPanel.mergeWithAnswersBtn')}</Button>
      </div>}
    </>}
    <CloudWorkspaceSection doc={doc} onOpen={onOpen} suggestedName={view.part ?? fileName} />
    {onExportReleaseBundle && <div className="mt-2 border-t border-[var(--line)] pt-2" aria-label={t('verPanel.releaseBundleAria')}>
      <div className="card-title cad-scope-row"><span>{t('versions.releaseHeading')}</span><InfoTip title={t('versions.releaseTipTitle')} desc={t('versions.releaseTipDesc')} auditId="release-bundle-help" /></div>
      <Button
        type="button"
        variant="default"
        size="sm"
        className="mt-1 w-full"
        aria-label={t('verPanel.exportReleaseAria')}
        onClick={() => void onExportReleaseBundle({
          branch: log?.current,
          versionId: activeVersionMeta?.id,
          versionName: activeVersionMeta?.name,
          baselineDoc: comparedFrom,
        })}
      >{t('versions.exportReleaseBtn')}</Button>
    </div>}
  </DockSection></aside>;
}
