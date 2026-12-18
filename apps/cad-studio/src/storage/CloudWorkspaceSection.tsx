import { useCallback, useEffect, useMemo, useState } from 'react';
import { ensureNodePluginsLoaded, findMissingPluginNodes, readStudioDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  buildPublicReviewShareUrl,
  CloudApiError,
  createCloudClient,
  DEFAULT_CLOUD_API_BASE_URL,
  loadCloudWorkspaceSettings,
  saveCloudWorkspaceSettings,
  type CloudProject,
  type CloudRevisionSummary,
  type CloudWorkspaceSettings,
} from '@barocss/studio-ui/cloud-client';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { useStudioT } from '../i18n/StudioLocaleContext';

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

const ENV_CLOUD_BASE_URL: string | undefined = (() => {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_BAROCSS_CLOUD_URL?.trim() || undefined;
  } catch {
    return undefined;
  }
})();

export interface CloudWorkspaceSectionProps {
  readonly doc: StudioDoc;
  readonly onOpen: (next: StudioDoc) => void;
  readonly suggestedName?: string;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to manual copy notice.
  }
  return false;
}

function defaultProjectName(doc: StudioDoc, fallback: string, suggestedName?: string): string {
  const fromProp = suggestedName?.replace(/\.bcad$/i, '').trim();
  if (fromProp) return fromProp;
  const firstBodyName = doc.bodies
    ? Object.values(doc.bodies).find(entry => typeof entry?.name === 'string' && entry.name.trim())?.name?.trim()
    : undefined;
  if (firstBodyName) return firstBodyName;
  return fallback;
}

export function CloudWorkspaceSection({ doc, onOpen, suggestedName }: CloudWorkspaceSectionProps) {
  const t = useStudioT();
  const [settings, setSettings] = useState<CloudWorkspaceSettings>(() =>
    loadCloudWorkspaceSettings(ENV_CLOUD_BASE_URL),
  );
  const [draftBaseUrl, setDraftBaseUrl] = useState(settings.baseUrl);
  const [draftApiKey, setDraftApiKey] = useState(settings.apiKey);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [projects, setProjects] = useState<readonly CloudProject[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [activeProject, setActiveProject] = useState<CloudProject | null>(null);
  const [revisions, setRevisions] = useState<readonly CloudRevisionSummary[]>([]);

  const fallbackName = t('cloud.defaultPartName');
  const [projectName, setProjectName] = useState(() => defaultProjectName(doc, fallbackName, suggestedName));
  const [revisionMessage, setRevisionMessage] = useState('');
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const formatCloudError = useCallback((error: unknown): string => {
    if (error instanceof CloudApiError) {
      if (error.status === 401) return t('cloud.errUnauthorized');
      if (error.status === 429) return t('cloud.errRateLimit', { message: error.message });
      return error.message;
    }
    return error instanceof Error ? error.message : String(error);
  }, [t]);

  useEffect(() => {
    if (!activeProject && !projectName.trim()) {
      setProjectName(defaultProjectName(doc, fallbackName, suggestedName));
    }
  }, [activeProject, doc, fallbackName, projectName, suggestedName]);

  const client = useMemo(() => {
    try {
      return createCloudClient({
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
      });
    } catch {
      return null;
    }
  }, [settings.baseUrl, settings.apiKey]);

  const clearNotices = useCallback(() => {
    setErrorMessage(null);
    setStatusMessage(null);
  }, []);

  const refreshProjects = useCallback(async (overrideSettings?: CloudWorkspaceSettings) => {
    const activeSettings = overrideSettings ?? settings;
    setBusyAction('list');
    setErrorMessage(null);
    try {
      const api = createCloudClient({
        baseUrl: activeSettings.baseUrl,
        apiKey: activeSettings.apiKey,
      });
      const res = await api.listProjects();
      setProjects(res.projects);
      setProjectsLoaded(true);
      setStatusMessage(t('cloud.statusConnected', { count: res.projects.length }));
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [formatCloudError, settings, t]);

  const handleSaveSettings = useCallback(async () => {
    clearNotices();
    try {
      const saved = saveCloudWorkspaceSettings({
        baseUrl: draftBaseUrl,
        apiKey: draftApiKey,
      });
      setSettings(saved);
      setDraftBaseUrl(saved.baseUrl);
      setDraftApiKey(saved.apiKey);
      setSettingsOpen(false);
      await refreshProjects(saved);
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    }
  }, [clearNotices, draftApiKey, draftBaseUrl, formatCloudError, refreshProjects]);

  const handleSaveNewProject = useCallback(async () => {
    if (!client) {
      setErrorMessage(t('cloud.errInvalidUrl'));
      return;
    }
    const cleanName = projectName.trim() || defaultProjectName(doc, fallbackName, suggestedName);
    setBusyAction('create');
    clearNotices();
    try {
      const created = await client.createProject({
        name: cleanName,
        document: doc as unknown as Readonly<Record<string, unknown>>,
        message: revisionMessage.trim() || t('cloud.initialRevision'),
      });
      setActiveProject(created.project);
      setRevisions([created.revision]);
      setRevisionMessage('');
      setShareUrl(null);
      setShareCopied(false);
      setProjects(prev => [created.project, ...prev.filter(p => p.id !== created.project.id)]);
      setProjectsLoaded(true);
      setStatusMessage(t('cloud.statusSaved', {
        name: created.project.name,
        rev: created.revision.revisionNumber,
        hash: created.revision.contentHash.slice(0, 8),
      }));
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [clearNotices, client, doc, fallbackName, formatCloudError, projectName, revisionMessage, suggestedName, t]);

  const handleCommitRevision = useCallback(async () => {
    if (!client || !activeProject) return;
    setBusyAction('commit');
    clearNotices();
    try {
      const appended = await client.createRevision(activeProject.id, {
        document: doc as unknown as Readonly<Record<string, unknown>>,
        ...(revisionMessage.trim() ? { message: revisionMessage.trim() } : {}),
      });
      setActiveProject(appended.project);
      setRevisions(prev => [appended.revision, ...prev.filter(r => r.id !== appended.revision.id)]);
      setProjects(prev => prev.map(p => (p.id === appended.project.id ? appended.project : p)));
      setRevisionMessage('');
      setStatusMessage(t('cloud.statusCommitted', {
        rev: appended.revision.revisionNumber,
        hash: appended.revision.contentHash.slice(0, 8),
      }));
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [activeProject, clearNotices, client, doc, formatCloudError, revisionMessage, t]);

  const handleLoadProject = useCallback(async (projectId: string) => {
    if (!client) return;
    setBusyAction(`load:${projectId}`);
    clearNotices();
    try {
      const loaded = await client.getProject(projectId);
      const parsed = readStudioDoc(JSON.stringify(loaded.document));
      if ('error' in parsed) {
        throw new Error(t('cloud.errInvalidDoc', { error: parsed.error }));
      }
      if (findMissingPluginNodes(parsed.doc).length > 0) {
        const { resolveStudioPluginNode } = await import('../plugins/studioPluginHostV3');
        await ensureNodePluginsLoaded(parsed.doc, resolveStudioPluginNode);
      }
      onOpen(parsed.doc);
      setActiveProject(loaded.project);
      setProjectName(loaded.project.name);
      setShareUrl(null);
      setShareCopied(false);
      const revList = await client.listRevisions(projectId).catch(() => null);
      setRevisions(revList ? revList.revisions : [loaded.revision]);
      setStatusMessage(t('cloud.statusLoaded', {
        name: loaded.project.name,
        rev: loaded.revision.revisionNumber,
      }));
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [clearNotices, client, formatCloudError, onOpen, t]);

  const handleCreateShareLink = useCallback(async () => {
    if (!client || !activeProject) return;
    setBusyAction('share');
    clearNotices();
    setShareCopied(false);
    try {
      const created = await client.createShareLink(activeProject.id);
      const reviewUrl = buildPublicReviewShareUrl({
        shareToken: created.shareToken,
        cloudBaseUrl: settings.baseUrl,
      });
      setShareUrl(reviewUrl);
      const copied = await copyTextToClipboard(reviewUrl);
      setShareCopied(copied);
      setStatusMessage(copied ? t('cloud.statusLinkCopied') : t('cloud.statusLinkReady'));
    } catch (error) {
      setErrorMessage(formatCloudError(error));
    } finally {
      setBusyAction(null);
    }
  }, [activeProject, clearNotices, client, formatCloudError, settings.baseUrl, t]);

  const handleCopyExistingShare = useCallback(async () => {
    if (!shareUrl) return;
    const copied = await copyTextToClipboard(shareUrl);
    setShareCopied(copied);
    setStatusMessage(copied ? t('cloud.statusCopied') : t('cloud.statusCopyManual'));
  }, [shareUrl, t]);

  const isBusy = busyAction !== null;
  const endpointLabel = settings.baseUrl === DEFAULT_CLOUD_API_BASE_URL
    ? t('cloud.defaultEndpoint')
    : settings.baseUrl.replace(/^https?:\/\//i, '');

  return (
    <section
      className="mt-2 space-y-1.5 rounded-md border border-[var(--line)] bg-[var(--panel-2)]/40 p-2 text-[11px]"
      aria-label={t('cloud.ariaLabel')}
      data-cloud-workspace="ready"
      data-cloud-project-id={activeProject?.id ?? ''}
      data-cloud-share-url={shareUrl ?? ''}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('cloud.title')}
          </div>
          <div className="truncate font-mono text-[9px] text-muted-foreground" title={settings.baseUrl}>
            {endpointLabel}{settings.apiKey ? ` · ${t('cloud.keySet')}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('cloud.settingsAria')}
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(open => !open)}
          >
            {t('cloud.settings')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('cloud.syncAria')}
            disabled={isBusy}
            onClick={() => void refreshProjects()}
          >
            {busyAction === 'list' ? '…' : t('cloud.sync')}
          </Button>
        </div>
      </div>

      {settingsOpen && (
        <form
          className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--panel)] p-1.5"
          aria-label={t('cloud.settingsAria')}
          onSubmit={event => {
            event.preventDefault();
            void handleSaveSettings();
          }}
        >
          <TextInput
            aria-label={t('cloud.apiUrlAria')}
            placeholder={DEFAULT_CLOUD_API_BASE_URL}
            value={draftBaseUrl}
            onChange={event => setDraftBaseUrl(event.target.value)}
            onKeyDown={stop}
          />
          <TextInput
            aria-label={t('cloud.apiKeyAria')}
            type="password"
            placeholder={t('cloud.apiKeyPlaceholder')}
            value={draftApiKey}
            onChange={event => setDraftApiKey(event.target.value)}
            onKeyDown={stop}
          />
          <div className="flex flex-wrap items-center gap-1">
            <Button type="submit" variant="default" size="xs" disabled={isBusy} aria-label={t('cloud.saveSettingsAria')}>
              {t('cloud.saveAndConnect')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                setDraftBaseUrl(settings.baseUrl);
                setDraftApiKey(settings.apiKey);
                setSettingsOpen(false);
              }}
            >
              {t('cloud.cancel')}
            </Button>
          </div>
        </form>
      )}

      {!activeProject ? (
        <form
          className="space-y-1"
          aria-label={t('cloud.saveFormAria')}
          onSubmit={event => {
            event.preventDefault();
            void handleSaveNewProject();
          }}
        >
          <TextInput
            aria-label={t('cloud.projectNameAria')}
            placeholder={t('cloud.projectNamePlaceholder')}
            value={projectName}
            onChange={event => setProjectName(event.target.value)}
            onKeyDown={stop}
          />
          <TextInput
            aria-label={t('cloud.revisionMsgAria')}
            placeholder={t('cloud.revisionMsgPlaceholder')}
            value={revisionMessage}
            onChange={event => setRevisionMessage(event.target.value)}
            onKeyDown={stop}
          />
          <Button
            type="submit"
            variant="default"
            size="xs"
            className="w-full"
            disabled={isBusy}
            aria-label={t('cloud.saveToCloud')}
          >
            {busyAction === 'create' ? t('cloud.saving') : t('cloud.saveToCloud')}
          </Button>
        </form>
      ) : (
        <div className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--panel)] p-1.5" aria-label={t('cloud.ariaLabel')}>
          <div className="flex items-center justify-between gap-1">
            <div className="min-w-0">
              <div className="truncate font-medium" title={activeProject.name}>{activeProject.name}</div>
              <div className="font-mono text-[9px] text-muted-foreground">
                Rev {activeProject.latestRevisionNumber} · {activeProject.id.slice(0, 8)}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('cloud.detachAria')}
              onClick={() => {
                setActiveProject(null);
                setRevisions([]);
                setShareUrl(null);
                setShareCopied(false);
              }}
            >
              {t('cloud.new')}
            </Button>
          </div>

          <form
            className="space-y-1"
            onSubmit={event => {
              event.preventDefault();
              void handleCommitRevision();
            }}
          >
            <TextInput
              aria-label={t('cloud.revisionMsgAria')}
              placeholder={t('cloud.commitNotePlaceholder')}
              value={revisionMessage}
              onChange={event => setRevisionMessage(event.target.value)}
              onKeyDown={stop}
            />
            <div className="flex flex-wrap gap-1">
              <Button
                type="submit"
                variant="default"
                size="xs"
                className="flex-1"
                disabled={isBusy}
                aria-label={t('cloud.commitRevision')}
              >
                {busyAction === 'commit' ? t('cloud.committing') : t('cloud.commitRevision')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="flex-1"
                disabled={isBusy}
                aria-label={t('cloud.copyShareLink')}
                onClick={() => void handleCreateShareLink()}
              >
                {busyAction === 'share' ? t('cloud.minting') : t('cloud.copyShareLink')}
              </Button>
            </div>
          </form>

          {shareUrl && (
            <div
              className="space-y-1 rounded border border-primary/40 bg-primary/10 p-1.5 text-[10px]"
              aria-label={t('cloud.reviewShareLink')}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-medium text-foreground">
                  {shareCopied ? t('cloud.copiedReviewLink') : t('cloud.reviewShareLink')}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t('cloud.copy')}
                    onClick={() => void handleCopyExistingShare()}
                  >
                    {t('cloud.copy')}
                  </Button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-foreground underline"
                    aria-label={t('cloud.open')}
                  >
                    {t('cloud.open')}
                  </a>
                </div>
              </div>
              <div className="truncate font-mono text-[9px]" title={shareUrl}>{shareUrl}</div>
            </div>
          )}

          {revisions.length > 0 && (
            <div className="space-y-0.5 pt-0.5" aria-label={t('cloud.revisions', { count: revisions.length })}>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t('cloud.revisions', { count: revisions.length })}
              </div>
              <ul className="m-0 list-none space-y-0.5 pl-0">
                {revisions.slice(0, 5).map(rev => (
                  <li key={rev.id} className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="truncate">
                      <span className="font-mono font-semibold">r{rev.revisionNumber}</span>
                      {rev.message ? ` · ${rev.message}` : ''}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-muted-foreground">
                      {rev.contentHash.slice(0, 7)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {projectsLoaded && (
        <div className="space-y-1 pt-0.5" aria-label={t('cloud.projects')}>
          <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
            <span>{t('cloud.projects')}</span>
            <span>{projects.length}</span>
          </div>
          {projects.length === 0 ? (
            <div className="text-[10px] text-muted-foreground">{t('cloud.noProjects')}</div>
          ) : (
            <ul className="m-0 list-none space-y-1 pl-0">
              {projects.map(project => {
                const isActive = activeProject?.id === project.id;
                return (
                  <li
                    key={project.id}
                    className="flex items-center justify-between gap-1 rounded border border-[var(--line)]/60 bg-[var(--panel)]/60 px-1.5 py-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate text-[10px] ${isActive ? 'font-semibold' : ''}`} title={project.name}>
                        {project.name}
                      </div>
                      <div className="font-mono text-[9px] text-muted-foreground">
                        r{project.latestRevisionNumber}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant={isActive ? 'secondary' : 'ghost'}
                      size="xs"
                      disabled={isBusy}
                      aria-label={`${t('cloud.load')} ${project.name}`}
                      onClick={() => void handleLoadProject(project.id)}
                    >
                      {busyAction === `load:${project.id}` ? '…' : t('cloud.load')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {statusMessage && (
        <div className="text-[10px] text-muted-foreground" role="status" aria-label={t('cloud.title')}>
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="rounded border border-red-500/40 bg-red-500/10 px-1.5 py-1 text-[10px] text-red-400" role="alert">
          {errorMessage}
        </div>
      )}
    </section>
  );
}
